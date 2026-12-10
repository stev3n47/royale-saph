#!/usr/bin/env python3
"""Slice the Eevee Expo "ULTIMATE Gen 4 Overworlds Pack" RMXP sheets into
uniform 4x4 (down,left,right/up) 32x32-frame RGBA trainer sheets.

Source sheets: 256x256 RGBA, 4x4 grid of 64x64 frames (200% RMXP scale).
Output:        128x128 RGBA, 4x4 grid of 32x32 frames (50% NEAREST downscale).

Also HEAD-checks the mapped Showdown portrait candidates (first that returns
200 wins) and records its dimensions via a range-less GET of the PNG header.

Writes public/assets/trainers/overworld/<slug>.png and
tools/assets/out/trainers_fragment.json.
"""
import io
import json
import struct
import urllib.request
from pathlib import Path

from PIL import Image

BASE = Path(__file__).parent
SRC = BASE / "raw" / "gen4_overworlds" / "Ultimate Gen 4 Overworlds Pack" / "All Official Overworlds"
OUT = BASE.parent.parent / "public" / "assets" / "trainers" / "overworld"
FRAG = BASE / "out" / "trainers_fragment.json"
PORTRAIT_URL = "https://play.pokemonshowdown.com/sprites/trainers/{}.png"


def png_size(data: bytes):
    w, h = struct.unpack(">II", data[16:24])
    return w, h


def main():
    tmap = json.loads((BASE / "trainer_map.json").read_text())
    OUT.mkdir(parents=True, exist_ok=True)
    frag = {}
    for slug, meta in tmap.items():
        if slug.startswith("_"):
            continue
        src = SRC.parent / meta.get("dir", SRC.name) / meta["file"]
        im = Image.open(src).convert("RGBA")
        assert im.size == (256, 256), f"{meta['file']}: {im.size} != 256x256"
        im = im.resize((128, 128), Image.NEAREST)
        # sanity: every 32x32 cell must contain sprite pixels
        for cy in range(4):
            for cx in range(4):
                n = sum(1 for y in range(cy * 32, cy * 32 + 32)
                        for x in range(cx * 32, cx * 32 + 32)
                        if im.getpixel((x, y))[3] > 0)
                assert n >= 40, f"{slug} cell({cx},{cy}) only {n} opaque px"
        corners = [im.getpixel(p)[3] for p in
                   [(0, 0), (127, 0), (0, 127), (127, 127)]]
        assert all(a == 0 for a in corners), f"{slug}: corners {corners}"
        im.save(OUT / f"{slug}.png")

        portrait = None
        for cand in meta["portrait"]:
            url = PORTRAIT_URL.format(cand)
            try:
                req = urllib.request.Request(url, headers={"User-Agent": "curl/8"})
                with urllib.request.urlopen(req, timeout=15) as r:
                    data = r.read(64 * 1024)
                w, h = png_size(data)
                portrait = {"src": url, "width": w, "height": h}
                break
            except Exception:
                continue
        frag[slug] = {"sheet": meta["file"], "portrait": portrait}
        print(f"{slug}: sheet ok, portrait={'%s %dx%d' % (portrait['src'], portrait['width'], portrait['height']) if portrait else 'NONE'}")

    FRAG.write_text(json.dumps(frag, indent=2))
    print(f"-> {len(frag)} trainers -> {OUT}")


if __name__ == "__main__":
    main()
