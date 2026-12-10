#!/usr/bin/env python3
"""Build public/assets/env/*.png from the authentic FRLG general tileset
(pret/pokefirered, GPL-free assets; art (c) Game Freak).

kind:"tile"   -> render 16x16 metatile, tile it 2x2 -> 32x32 opaque PNG
kind:"cutout" -> render metatile TOP layer(s)      -> NEAREST x2 PNG

Tileset expected at tools/assets/raw/frlg/general/{tiles.png,metatiles.bin,
palettes/*.pal}. Writes tools/assets/out/env_manifest.json fragment.
"""
import json
import struct
from pathlib import Path

from PIL import Image

from render_frlg_atlas import load_pal, load_tiles, render_metatile

TDIR = Path(__file__).parent / "raw" / "frlg" / "general"
OUT = Path(__file__).parent.parent.parent / "public" / "assets" / "env"
FRAG = Path(__file__).parent / "out" / "env_fragment.json"

# metatile indices in the FRLG "general" primary tileset
TILES = {  # key -> metatile id (rendered, then 2x2-composed to 32x32)
    "grass": 1,
    "path": 220,
    "water": 425,
    "cliff": 120,
    "wall": 93,
    "roof_red": 73,
    "roof_blue": 50,
}
# key -> dict(rows=[...]) stacks metas vertically; dict(cols=[...]) side-by-side.
# layer "top" = top layer only (already transparent); layer "full" = both
# layers rendered then baked grass bg keyed out from the borders.
CUTOUTS = {
    "tall_grass": {"cols": [250, 251], "layer": "top"},  # wide grass clump
    "tree": {"rows": [18, 34], "layer": "full"},
}


def top_layer(tiles, pals, entry):
    img = Image.new("RGBA", (16, 16), (0, 0, 0, 0))
    for k in range(4):
        v = entry[4 + k]
        t, pal = v & 0x3FF, (v >> 12) & 0xF
        hf, vf = bool(v & 0x400), bool(v & 0x800)
        if t >= len(tiles):
            continue
        for j in range(64):
            c = tiles[t][j]
            if c == 0:
                continue
            y, x = divmod(j, 8)
            if hf:
                x = 7 - x
            if vf:
                y = 7 - y
            img.putpixel(((k % 2) * 8 + x, (k // 2) * 8 + y), (*pals[pal][c], 255))
    return img


def main():
    tiles = load_tiles(TDIR / "tiles.png")
    pals = [load_pal(p) for p in sorted((TDIR / "palettes").glob("*.pal"))]
    data = (TDIR / "metatiles.bin").read_bytes()

    def entry(i):
        return struct.unpack("<8H", data[i * 16:(i + 1) * 16])

    OUT.mkdir(parents=True, exist_ok=True)
    frag = {}

    for key, mid in TILES.items():
        m = render_metatile(tiles, pals, entry(mid))
        img = Image.new("RGBA", (32, 32))
        for y in range(2):
            for x in range(2):
                img.paste(m, (x * 16, y * 16))
        assert all(a == 255 for *_, a in img.getdata()), f"{key}: not opaque"
        img.save(OUT / f"{key}.png")
        frag[key] = {"kind": "tile", "px": 32, "width": 32, "height": 32,
                     "metatile": mid}
        print(f"{key}: 32x32 tile from metatile {mid}")

    # colours of the grass fills that FRLG bakes under tree/trunk tiles;
    # used to key baked background out of cutouts
    grass_colors = set()
    for gm in (1, 13, 16, 17):
        grass_colors |= {p[:3] for p in render_metatile(tiles, pals, entry(gm)).getdata() if p[3]}

    def key_grass(img):
        """Flood-fill alpha=0 from all borders through grass-coloured pixels."""
        w, h = img.size
        px = img.load()
        from collections import deque
        q = deque()
        for x in range(w):
            q += [(x, 0), (x, h - 1)]
        for y in range(h):
            q += [(0, y), (w - 1, y)]
        seen = set()
        while q:
            x, y = q.popleft()
            if (x, y) in seen or not (0 <= x < w and 0 <= y < h):
                continue
            seen.add((x, y))
            r, g, b, a = px[x, y]
            if a == 0 or (r, g, b) not in grass_colors:
                continue
            px[x, y] = (r, g, b, 0)
            q += [(x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)]

    for key, spec in CUTOUTS.items():
        mids = spec.get("rows") or spec["cols"]
        w = 16 * (len(mids) if "cols" in spec else 1)
        h = 16 * (len(mids) if "rows" in spec else 1)
        img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
        for i, mid in enumerate(mids):
            g = (top_layer(tiles, pals, entry(mid)) if spec["layer"] == "top"
                 else render_metatile(tiles, pals, entry(mid)))
            img.paste(g, (i * 16 if "cols" in spec else 0,
                          i * 16 if "rows" in spec else 0), g)
        if spec["layer"] == "full":
            key_grass(img)
        img = img.resize((img.width * 2, img.height * 2), Image.NEAREST)
        corners = [img.getpixel(p)[3] for p in
                   [(0, 0), (img.width - 1, 0), (0, img.height - 1),
                    (img.width - 1, img.height - 1)]]
        assert all(a == 0 for a in corners), f"{key}: corners not transparent {corners}"
        img.save(OUT / f"{key}.png")
        frag[key] = {"kind": "cutout", "px": 32, "width": img.width,
                     "height": img.height, "metatiles": mids}
        print(f"{key}: {img.width}x{img.height} cutout from metatiles {mids}")

    FRAG.write_text(json.dumps(frag, indent=2))
    print(f"-> {OUT} + {FRAG}")


if __name__ == "__main__":
    main()
