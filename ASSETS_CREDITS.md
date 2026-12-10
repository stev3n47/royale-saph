# Asset Credits — royale-saph HD-2D Pack (manifest 1.0.0)

**Non-commercial, unofficial fan project.** All Pokémon characters, sprites,
cries, tiles and item art are © Nintendo / Game Freak / Creatures Inc. Used
here for a free fan remake; no commercial use, no affiliation, no endorsement.
If you are a rights holder and want any asset removed, please open an issue.

---

## Pokémon sprites (referenced by URL, not committed)

- **Source:** PMDCollab **SpriteCollab**
  - Repo: <https://github.com/PMDCollab/SpriteCollab>
  - Browser: <https://sprites.pmdcollab.org/>
  - **Pinned commit SHA:** `ca26ed565df2e591af54a6722c49903966b4d27d` (`master`, fetched via GitHub API)
  - URL pattern: `https://raw.githubusercontent.com/PMDCollab/SpriteCollab/ca26ed565df2e591af54a6722c49903966b4d27d/sprite/<dex4>/<Anim>-Anim.png`
  - **License:** CC BY-NC 4.0
  - Per-species `credit.authors` in `manifest.json` were resolved from the repo's
    `credits.txt` / `credit_names.txt` at the pinned SHA. Contributors include:
    CHUNSOFT, bwappi, Emboarger, JFain, Grimlin, Top_Kec, Emmuffin, dmDash,
    Ginnie, SethY, Deeshura.
  - `pmd8` row order verified visually on Pikachu (#0025 `Walk-Anim.png`):
    row 0 = down … row 4 = up … row 7 = downLeft — matches
    `["down","downRight","right","upRight","up","upLeft","left","downLeft"]`.

## Pokémon cries (referenced by URL, not committed)

- **Source:** PokeAPI **cries**
  - `https://raw.githubusercontent.com/PokeAPI/cries/main/cries/pokemon/latest/<dex>.ogg`
  - Official Game Freak cry audio — non-commercial fan use.

## Overworld trainer sheets (committed)

- **Source:** Eevee Expo — **"ULTIMATE Gen 4 Overworlds Pack"** by PurpleZaffre
  - <https://eeveeexpo.com/resources/609/> (direct download zip, fetched 2025-12-10)
  - Authentic HGSS/DPPt-style rips © Game Freak/Nintendo — non-commercial fan use.
  - Sheets are RMXP 200%-scale (64×64 frames, 256×256 sheet); downscaled 50%
    with `Image.NEAREST` to native 32×32 frames, rows `down,left,right,up`.
  - **Authors:** PurpleZaffre (pack); original art © Game Freak.
  - `bird_keeper` sheet from the pack's `Zaffre's Overworlds` folder.

## Trainer portraits (referenced by URL, not committed)

- **Source:** Pokémon Showdown trainer sprite directory
  - `https://play.pokemonshowdown.com/sprites/trainers/<name>.png` (Gen 4 names preferred: `-gen4`)
  - Authentic sprites © Game Freak/Nintendo — unedited, referenced by URL only.

## Environment tiles & cutouts (committed)

- **Source:** `pret/pokefirered` — `data/tilesets/primary/general/{tiles.png,metatiles.bin,palettes/*.pal}`
  - <https://github.com/pret/pokefirered> (fetched 2025-12-10, `master`)
  - Authentic FireRed/LeafGreen metatiles © Game Freak/Nintendo — non-commercial fan use.
  - **Note:** Primary Gen 4 (HGSS) tilesets were unreachable — spriters-resource.com
    hard-blocks automated access (HTTP 403) and pret/pokeheartgold stores maps as
    3D NARC models with no 2D tile PNGs. The spec's documented FRLG fallback was used.
  - `kind:"tile"` entries are seamless 32×32 = 2×2 of one authentic 16×16 metatile
    (NEAREST; no resampling of colours). `kind:"cutout"` entries are the metatile
    top layer (tall grass) or full render with the baked grass fill keyed out from
    the borders (tree), upscaled ×2 NEAREST to keep pixel scale at PPU 32.
  - Metatile indices: grass 1, path 220, water 425, cliff 120, wall 93,
    roof_red 73, roof_blue 50, tall_grass 250+251, tree 18+34.

## Item icons (committed)

- **Source:** PokeAPI **sprites**
  - `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/items/<slug>.png` (fetched 2025-12-10)
  - Authentic item art © Game Freak/Nintendo — non-commercial fan use.
  - `linking-cord` fetched from the same repo (128×128 Legends-era sprite).

## Game data (committed)

- **Source:** Pokémon Showdown data feeds
  - `https://play.pokemonshowdown.com/data/{pokedex,moves,learnsets}.json` (fetched 2025-12-10)
  - `https://raw.githubusercontent.com/smogon/pokemon-showdown/master/data/typechart.ts` (MIT; fetched 2025-12-10)
  - Trimmed to the 34-species roster: pokedex.json (num/name/types/baseStats/abilities),
    moves.json (≤4 damaging + 1 status move per species from real learnsets),
    typechart.json (18×18 multiplier table, Showdown codes 0/1/2/3 → ×1/×2/×0.5/×0),
    loot_table.json (weights reference only `manifest.items` slugs).

## VFX particles (committed)

- **Source:** Kenney **Particle Pack**
  - <https://kenney.nl/assets/particle-pack> (zip downloaded via kenney.nl download-link API, 2025-12-10)
  - **License:** CC0 — <https://kenney.nl/support>
  - **Author:** Kenney (<https://kenney.nl>)
  - 8 textures (`spark_05`, `light_01`, `circle_01`, `smoke_01`, `slash_01`,
    `star_05`, `magic_01`, `twirl_01`) downscaled 512→128 px preserving alpha.

## Tooling

- `tools/assets/` — Python pipeline (Pillow/requests/jsonschema):
  `render_frlg_atlas.py`, `build_pokemon.py`, `clean_sprites.py` (+`trainer_map.json`),
  `build_env.py`, `build_data.py`, `build_manifest.py`, `validate_manifest.py`,
  `make_preview.py`. No sprites are generated — all art is sliced/composed from
  the authentic sources above.
