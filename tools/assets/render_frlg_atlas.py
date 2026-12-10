#!/usr/bin/env python3
"""Render a FRLG tileset's metatiles to an atlas PNG for inspection, and dump
individual metatiles as RGBA PNGs.

Usage: python render_frlg_atlas.py <tileset_dir> <out_prefix>
Expects <tileset_dir>/{tiles.png,metatiles.bin,palettes/*.pal}.
Metatile = 16 bytes = 8 u16 (bottom layer 4, top layer 4), 2x2 of 8x8px tiles.
u16: bits 0-9 tile index, bit10 hflip, bit11 vflip, bits 12-15 palette.
"""
import struct
import sys
from pathlib import Path

from PIL import Image


def load_pal(path):
    lines = Path(path).read_text().strip().splitlines()
    assert lines[0] == "JASC-PAL"
    return [tuple(map(int, l.split()[:3])) for l in lines[3:3 + 16]]


def load_tiles(path):
    im = Image.open(path)
    w, h = im.size
    tiles = []  # per-tile 8x8 list of 64 4bpp indices
    idx = im.load()
    for ty in range(h // 8):
        for tx in range(w // 8):
            px = [idx[tx * 8 + x, ty * 8 + y] & 0xF for y in range(8) for x in range(8)]
            tiles.append(px)
    return tiles


def render_metatile(tiles, pals, entry, double=True):
    """entry = 8 u16. Returns 16x16 RGBA image (or 32x32 if double=True via
    composing the same metatile's four neighbours)."""
    img = Image.new("RGBA", (16, 16), (0, 0, 0, 0))
    # layers: u16[0:4] bottom, u16[4:8] top
    for layer in (0, 4):
        for i in range(4):
            v = entry[layer + i]
            tnum = v & 0x3FF
            pal = (v >> 12) & 0xF
            hf, vf = bool(v & 0x400), bool(v & 0x800)
            if tnum >= len(tiles):
                continue
            px = tiles[tnum][:]
            out = [(0, 0, 0, 0)] * 64
            for j in range(64):
                c = px[j]
                if layer == 4 and c == 0:
                    continue  # top layer colour 0 = transparent
                y, x = divmod(j, 8)
                if hf:
                    x = 7 - x
                if vf:
                    y = 7 - y
                r, g, b = pals[pal][c]
                out[y * 8 + x] = (r, g, b, 255)
            tile_img = Image.new("RGBA", (8, 8))
            tile_img.putdata(out)
            img.paste(tile_img, ((i % 2) * 8, (i // 2) * 8), tile_img)
    return img


def main():
    tdir = Path(sys.argv[1])
    out_prefix = Path(sys.argv[2])
    tiles = load_tiles(tdir / "tiles.png")
    pals = [load_pal(p) for p in sorted((tdir / "palettes").glob("*.pal"))]
    data = (tdir / "metatiles.bin").read_bytes()
    n = len(data) // 16
    metas = [struct.unpack("<8H", data[i * 16:(i + 1) * 16]) for i in range(n)]

    cols = 32
    rows = (n + cols - 1) // cols
    atlas = Image.new("RGBA", (cols * 16, rows * 16), (128, 0, 128, 255))
    for i, m in enumerate(metas):
        atlas.paste(render_metatile(tiles, pals, m), ((i % cols) * 16, (i // cols) * 16))
    atlas.resize((atlas.width * 2, atlas.height * 2), Image.NEAREST).save(str(out_prefix) + "_atlas.png")
    print(f"{tdir.name}: {n} metatiles -> {out_prefix}_atlas.png")
    # dump individual metatiles for the picker script
    dump = out_prefix.parent / (out_prefix.name + "_metas")
    dump.mkdir(parents=True, exist_ok=True)
    for i, m in enumerate(metas):
        render_metatile(tiles, pals, m).save(dump / f"{i:04d}.png")


if __name__ == "__main__":
    main()
