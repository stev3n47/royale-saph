#!/usr/bin/env python3
"""Validate public/assets/manifest.json and the assets it references.

Checks:
  (a) manifest validates against schema/manifest.schema.json (Draft 2020-12)
  (b) every local src exists under public/assets/ (no leading '/' or '..')
  (c) every remote https:// src returns HTTP 200 to HEAD (3 retries, 1 s backoff,
      cached in tools/assets/.cache/)
  (d) local PNG rules:
      - trainers, items, vfx, env kind == "cutout": RGBA, 4 corners alpha == 0
      - env kind == "tile": RGBA 32x32, every pixel alpha == 255
      - trainers: sheet == cols*frameWidth x rows*frameHeight and every cell
        has >= 40 opaque pixels
  (e) public/assets total <= 15 MB; each PNG <= 256 KB

Exit code 0 on success, 1 on any failure.
"""
import hashlib
import json
import os
import sys
import time
from pathlib import Path

import requests
from jsonschema import Draft202012Validator
from PIL import Image

REPO = Path(__file__).resolve().parents[2]
MANIFEST = REPO / "public" / "assets" / "manifest.json"
SCHEMA = REPO / "schema" / "manifest.schema.json"
ASSETS_DIR = REPO / "public" / "assets"
CACHE_DIR = Path(__file__).resolve().parent / ".cache"
TOTAL_BUDGET = 15 * 1024 * 1024
PNG_BUDGET = 256 * 1024
HEAD_CACHE_TTL = 24 * 3600

errors = []
warnings = []
rows = []


def fail(msg):
    errors.append(msg)


def check(name, ok, detail=""):
    rows.append((name, "PASS" if ok else "FAIL", detail))
    if not ok:
        fail(f"{name}: {detail}")


def local_src_ok(src):
    return isinstance(src, str) and not src.startswith("/") and ".." not in src


def iter_srcs(node, out):
    """Collect (src, context) pairs: src values plus data.* values."""
    if isinstance(node, dict):
        for k, v in node.items():
            if k in ("src", "ogg", "m4a") and isinstance(v, str):
                out.append((v, k))
            else:
                iter_srcs(v, out)
    elif isinstance(node, list):
        for v in node:
            iter_srcs(v, out)


def head_ok(url, session):
    """HTTP 200 to HEAD, 3 retries, 1 s backoff, cached on disk for 24 h."""
    key = hashlib.sha256(url.encode()).hexdigest()[:24]
    cache_file = CACHE_DIR / f"{key}.json"
    if cache_file.exists():
        cached = json.loads(cache_file.read_text())
        if time.time() - cached["ts"] < HEAD_CACHE_TTL:
            return cached["status"] == 200, f"cached {cached['status']}"
    status = None
    for attempt in range(3):
        try:
            r = session.head(url, timeout=15, allow_redirects=True)
            status = r.status_code
            if status in (405, 501):
                r = session.get(url, timeout=15, stream=True)
                status = r.status_code
                r.close()
            if status == 200:
                break
        except requests.RequestException as e:
            status = -1
            detail = str(e)
        if attempt < 2:
            time.sleep(1)
    if status == 200:
        cache_file.write_text(json.dumps({"url": url, "status": status, "ts": time.time()}))
        return True, "HTTP 200"
    return False, f"HTTP {status}"


def corners_transparent(img):
    w, h = img.size
    px = img.load()
    return all(px[x, y][3] == 0 for x, y in ((0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1)))


def check_png(path, ctx):
    """Returns (ok, detail). ctx carries manifest metadata."""
    if not path.exists():
        return False, "file missing"
    size_kb = path.stat().st_size / 1024
    if path.stat().st_size > PNG_BUDGET:
        return False, f"{size_kb:.0f} KB > 256 KB budget"
    try:
        img = Image.open(path)
    except Exception as e:
        return False, f"unreadable PNG: {e}"
    if img.mode != "RGBA":
        return False, f"mode {img.mode} != RGBA"
    w, h = img.size
    kind = ctx.get("kind")
    group = ctx.get("group")
    if group == "env" and kind == "tile":
        alpha = img.getchannel("A")
        lo, hi = alpha.getextrema()
        if (w, h) != (32, 32):
            return False, f"tile is {w}x{h}, must be 32x32"
        if lo < 255:
            return False, f"tile not fully opaque (min alpha {lo})"
        return True, f"{w}x{h} opaque, {size_kb:.1f} KB"
    if not corners_transparent(img):
        return False, "corner alpha != 0"
    if group == "trainers":
        fw, fh = ctx["frameWidth"], ctx["frameHeight"]
        cols, nrows = ctx["cols"], ctx["rows"]
        if (w, h) != (cols * fw, nrows * fh):
            return False, f"sheet {w}x{h} != {cols}x{fw} x {nrows}x{fh}"
        alpha = img.getchannel("A")
        for r in range(nrows):
            for c in range(cols):
                cell = alpha.crop((c * fw, r * fh, (c + 1) * fw, (r + 1) * fh))
                opaque = sum(1 for v in cell.getdata() if v > 0)
                if opaque < 40:
                    return False, f"cell r{r}c{c} has {opaque} opaque px (<40)"
    return True, f"{w}x{h} RGBA, {size_kb:.1f} KB"


def main():
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    if not MANIFEST.exists():
        print(f"manifest not found: {MANIFEST}")
        return 1

    # (a) schema
    schema = json.loads(SCHEMA.read_text())
    manifest = json.loads(MANIFEST.read_text())
    v = Draft202012Validator(schema)
    schema_errors = sorted(v.iter_errors(manifest), key=lambda e: list(e.path))
    check("schema", not schema_errors,
          "; ".join(f"/{'/'.join(map(str, e.path))}: {e.message}" for e in schema_errors[:8]))

    # (b) + (c) every src
    srcs = []
    iter_srcs(manifest, srcs)
    for k, val in (manifest.get("data") or {}).items():
        if isinstance(val, str):
            srcs.append((val, f"data.{k}"))

    session = requests.Session()
    session.headers["User-Agent"] = "royale-saph-asset-validator/1.0"
    remote_checked = {}
    for src, ctx in srcs:
        if src.startswith("https://"):
            if src not in remote_checked:
                ok, detail = head_ok(src, session)
                remote_checked[src] = ok
                check(f"remote {ctx}", ok, f"{src} -> {detail}")
        else:
            ok = local_src_ok(src) and (ASSETS_DIR / src).exists()
            check(f"local {ctx}", ok, src)

    # (d) PNG pixel rules
    for t in manifest.get("trainers", []):
        p = ASSETS_DIR / t["src"]
        ok, detail = check_png(p, {"group": "trainers", **t})
        check(f"trainer {t['id']}", ok, detail)

    for key, tile in manifest.get("env", {}).items():
        p = ASSETS_DIR / tile["src"]
        ok, detail = check_png(p, {"group": "env", **tile})
        check(f"env {key}", ok, detail)

    for slug, item in manifest.get("items", {}).items():
        p = ASSETS_DIR / item["src"]
        ok, detail = check_png(p, {"group": "items", **item})
        check(f"item {slug}", ok, detail)

    for name, fx in manifest.get("vfx", {}).items():
        p = ASSETS_DIR / fx["src"]
        ok, detail = check_png(p, {"group": "vfx", **fx})
        check(f"vfx {name}", ok, detail)

    # (e) budgets
    total = 0
    big = []
    for f in ASSETS_DIR.rglob("*"):
        if f.is_file():
            total += f.stat().st_size
            if f.suffix.lower() == ".png" and f.stat().st_size > PNG_BUDGET:
                big.append(f)
    check("total size", total <= TOTAL_BUDGET, f"{total / 1024 / 1024:.2f} MB <= 15 MB")
    check("png budget", not big, ", ".join(str(f.relative_to(ASSETS_DIR)) for f in big))

    # summary table
    width = max((len(r[0]) for r in rows), default=10)
    n_pass = sum(1 for r in rows if r[1] == "PASS")
    print(f"\n{'CHECK'.ljust(width)}  RESULT  DETAIL")
    print("-" * (width + 16))
    for name, res, detail in rows:
        if res == "FAIL":
            print(f"{name.ljust(width)}  {res}    {detail}")
    print("-" * (width + 16))
    print(f"{n_pass}/{len(rows)} checks passed "
          f"({len(manifest.get('trainers', []))} trainers, "
          f"{len(manifest.get('pokemon', []))} pokemon, "
          f"{len(manifest.get('env', {}))} env, "
          f"{len(manifest.get('items', {}))} items, "
          f"{len(manifest.get('vfx', {}))} vfx), "
          f"{total / 1024 / 1024:.2f} MB total")
    for w in warnings:
        print(f"warn: {w}")
    if errors:
        print(f"\n{len(errors)} FAILURES:")
        for e in errors:
            print(f"  x {e}")
        return 1
    print("OK")
    return 0


if __name__ == "__main__":
    sys.exit(main())
