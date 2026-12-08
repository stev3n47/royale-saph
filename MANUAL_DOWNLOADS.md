# Manual Downloads Required

Assets that could not be fetched automatically, with the intended staging folder.

| Asset | URL | Intended folder | Why blocked |
|---|---|---|---|
| Quaternius Ultimate Stylized Nature Pack (glTF dir) | https://drive.google.com/drive/folders/1IV3bXHzkNvuNWFHPi4KPx-G4ghuxIuT- → `glTF/` subfolder | `raw-assets/quaternius-ultimate-nature/gltf/` | Google Drive quota-limit on popular shared files ("too many users have viewed this file", ~24h cooldown). Covered already by `quaternius-stylized-nature-megakit` + `150-lowpoly-nature-models` from itch.io — low priority. |

## Notes / substitutions

- **Pokémon UNITE models** (`models.spriters-resource.com/mobile/pokemonunite/`) mostly distribute Holowear costume variants. Roster primarily sourced from **Pokémon Scarlet/Violet** (`/nintendo_switch/pokemonscarletviolet/`, ~470 assets). Four species have no SV rip and come from UNITE instead: `absol` (base form), `machamp` (Adept Style), `metagross` (Neo Guardian Style), `ceruledge` (Noble Style) — all retain base-proportioned silhouettes.
- Roster expansion (139 total) also pulled from **Super Mystery Dungeon** (`/nintendo_3ds/pokemonsupermysterydungeon/` — 21 species incl. Geodude/Rhyhorn/Abra/Duskull/Togepi/Clefairy lines, Lapras, Magmar, Electabuzz, Milotic), **Mystery Dungeon DX** (Alakazam, Butterfree, Golem, Rhydon) and **Sword/Shield** (Caterpie, Metapod).
- Skinned source models are baked to static posed geometry during normalization (armature rest pose); UNITE zips additionally ship `anim.fbx` rigs kept in `raw-assets/` for a future animation pass.
- **Poké Balls** sourced from the Sword/Shield 3D model rip (`asset/315467/`), converted DAE→GLB.
- If `raw-assets/` is repopulated, re-run: `python tools/build_jobs.py` → `blender -b --python tools/normalize_glb.py -- tools/jobs.json` → `npx gltf-transform optimize <in> <out> --compress draco --texture-compress webp` → `node scripts/build-manifest.mjs`.
