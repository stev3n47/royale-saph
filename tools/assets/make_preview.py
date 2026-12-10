#!/usr/bin/env python3
"""Render tools/assets/out/preview.png: every trainer sheet over a checkerboard,
env tiles tiled 3x3, items, and vfx. Output is for PR review only - never commit
tools/assets/out/."""
import json
import sys
from pathlib import Path

from PIL import Image

REPO = Path(__file__).resolve().parents[2]
MANIFEST = REPO / "public" / "assets" / "manifest.json"
ASSETS = REPO / "public" / "assets"
OUT = Path(__file__).resolve().parent / "out" / "preview.png"
SCALE = 2
CHECK = 8  # checkerboard cell size in px (pre-scale)


def checkerboard(w, h):
    img = Image.new("RGBA", (w, h))
    dark = (40, 40, 48, 255)
    light = (96, 96, 110, 255)
    px = img.load()
    for y in range(h):
        for x in range(w):
            px[x, y] = light if (x // CHECK + y // CHECK) % 2 == 0 else dark
    return img


def paste_row(canvas, imgs, x, y, cell_w, cell_h, label_w=0):
    for i, im in enumerate(imgs):
        if im is None:
            continue
        cx = x + label_w + i * cell_w + (cell_w - im.width) // 2
        cy = y + (cell_h - im.height) // 2
        canvas.alpha_composite(im, (cx, cy))


def main():
    manifest = json.loads(MANIFEST.read_text())
    label_w = 110 * SCALE

    # --- layout math -----------------------------------------------------
    train_cell_w = 4 * 64 * SCALE // 2  # 4 cols of up to 32px frames at 2x => 256
    train_cell_w = 4 * 32 * SCALE       # 256
    train_rows_h = 4 * 32 * SCALE + 8   # 4 direction rows + padding
    n_train_rows = max(1, (len(manifest["trainers"]) + 2) // 3)
    train_w = label_w + 3 * train_cell_w + 16
    train_h = n_train_rows * train_rows_h + 8

    env_tile_px = 32 * SCALE * 3        # 3x3 tiling
    env_cols = 5
    env_rows = (len(manifest["env"]) + env_cols - 1) // env_cols
    env_cell = env_tile_px + 24
    env_w = env_cols * env_cell + 16
    env_h = env_rows * env_cell + 8

    item_cell = 48 * SCALE
    item_cols = 12
    item_rows = (len(manifest["items"]) + item_cols - 1) // item_cols
    items_w = item_cols * item_cell + 16
    items_h = item_rows * item_cell + 8

    vfx_cell = 136 * SCALE
    vfx_cols = 10
    vfx_rows = (len(manifest["vfx"]) + vfx_cols - 1) // vfx_cols
    vfx_w = vfx_cols * vfx_cell + 16
    vfx_h = vfx_rows * vfx_cell + 8

    W = max(train_w, env_w + items_w, vfx_w) + 16
    H = train_h + max(env_h, items_h) + vfx_h + 24

    canvas = checkerboard(W, H)
    y = 4
    # --- trainers: 3 sheets per preview row, all 4 direction rows --------
    for i, t in enumerate(manifest["trainers"]):
        sheet = Image.open(ASSETS / t["src"]).convert("RGBA")
        if SCALE != 1:
            sheet = sheet.resize((sheet.width * SCALE, sheet.height * SCALE), Image.NEAREST)
        block = i % 3
        row = i // 3
        x = 8 + block * train_cell_w + (train_cell_w - sheet.width) // 2
        canvas.alpha_composite(sheet, (x, y + row * train_rows_h))
    y += train_h

    # --- env tiles 3x3 tiling -------------------------------------------
    for i, (key, tile) in enumerate(manifest["env"].items()):
        im = Image.open(ASSETS / tile["src"]).convert("RGBA")
        if tile["kind"] == "tile":
            tiled = Image.new("RGBA", (96, 96))
            for ty in range(3):
                for tx in range(3):
                    tiled.paste(im, (tx * 32, ty * 32))
            im = tiled
        im = im.resize((im.width * SCALE, im.height * SCALE), Image.NEAREST)
        cx = 8 + (i % env_cols) * env_cell + (env_cell - im.width) // 2
        cy = y + (i // env_cols) * env_cell + (env_cell - im.height) // 2
        canvas.alpha_composite(im, (cx, cy))
    # --- items ------------------------------------------------------------
    items_x0 = 8 + env_w
    for i, (slug, item) in enumerate(manifest["items"].items()):
        im = Image.open(ASSETS / item["src"]).convert("RGBA")
        im = im.resize((im.width * SCALE, im.height * SCALE), Image.NEAREST)
        cx = items_x0 + (i % item_cols) * item_cell + (item_cell - im.width) // 2
        cy = y + (i // item_cols) * item_cell + (item_cell - im.height) // 2
        canvas.alpha_composite(im, (cx, cy))
    y += max(env_h, items_h)

    # --- vfx ---------------------------------------------------------------
    for i, (name, fx) in enumerate(manifest["vfx"].items()):
        im = Image.open(ASSETS / fx["src"]).convert("RGBA")
        im = im.resize((im.width * SCALE, im.height * SCALE), Image.NEAREST)
        cx = 8 + (i % vfx_cols) * vfx_cell + (vfx_cell - im.width) // 2
        cy = y + (i // vfx_cols) * vfx_cell + (vfx_cell - im.height) // 2
        canvas.alpha_composite(im, (cx, cy))

    OUT.parent.mkdir(parents=True, exist_ok=True)
    canvas.save(OUT)
    print(f"wrote {OUT} ({W}x{H})")


if __name__ == "__main__":
    sys.exit(main())
