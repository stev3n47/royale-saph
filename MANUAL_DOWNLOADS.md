# Manual Downloads Required

Assets that could not be fetched automatically, with the intended staging folder.

| Asset | URL | Intended folder | Why blocked |
|---|---|---|---|
| Quaternius Ultimate Stylized Nature Pack (glTF dir) | https://drive.google.com/drive/folders/1IV3bXHzkNvuNWFHPi4KPx-G4ghuxIuT- → `glTF/` subfolder | `raw-assets/quaternius-ultimate-nature/gltf/` | Google Drive quota-limit on popular shared files ("too many users have viewed this file", ~24h cooldown). Covered already by `quaternius-stylized-nature-megakit` + `150-lowpoly-nature-models` from itch.io — low priority. |

## Notes / substitutions

- **Pokémon UNITE models** (`models.spriters-resource.com/mobile/pokemonunite/`) mostly distribute Holowear costume variants. Roster primarily sourced from **Pokémon Scarlet/Violet** (`/nintendo_switch/pokemonscarletviolet/`, ~470 assets). Five species have no (usable) SV rip and come from UNITE instead: `absol` (base form), `machamp` (Adept Style), `metagross` (Neo Guardian Style), `ceruledge` (Noble Style) — all retain base-proportioned silhouettes — and `tinkaton` (Holiday Style; its only SV `.dae` segfaults COLLADA2GLTF).
- Roster expansion (139 total) also pulled from **Super Mystery Dungeon** (`/nintendo_3ds/pokemonsupermysterydungeon/` — 21 species incl. Geodude/Rhyhorn/Abra/Duskull/Togepi/Clefairy lines, Lapras, Magmar, Electabuzz, Milotic), **Mystery Dungeon DX** (Alakazam, Butterfree, Golem, Rhydon) and **Sword/Shield** (Caterpie, Metapod).
- Flying roster (155 total): 13 SV rips (rookidee/corvisquire/corviknight, bagon/shelgon/salamence, swablu/altaria, noibat/noivern, fletchling/fletchinder/talonflame) + 3 SMD (pidgey/pidgeotto/pidgeot — no SV/LZ-A/LGPE rip exists). Mounts carry `saddle` empties, pidgeotto/corviknight also `carry`; bone chains in `public/assets/rig-map.json`.
- Models are exported **skinned** (armature + rest pose kept — see `tools/README.md`); UNITE/MDX `anim.fbx` clips ride along into the GLBs (machamp 35, metagross 18, tinkaton 33, ceruledge 2, butterfree 115, golem 54, rhydon 15, alakazam 78). Known quirk: `geodude`'s SMD rip binds as a rod (degenerate bind, shipped lying flat).
- `machamp.glb` (~2.4MB) and `tinkaton.glb` (~2.0MB) exceed the ~400KB soft cap — dense UNITE meshes + full anim libraries. Prune clips if size becomes an issue.
- **Poké Balls** sourced from the Sword/Shield 3D model rip (`asset/315467/`), converted DAE→GLB.
- If `raw-assets/` is repopulated, re-run: `python tools/build_jobs.py` → `blender -b --python tools/normalize_glb.py -- tools/jobs.json` → `npx gltf-transform optimize <in> <out> --compress draco --texture-compress webp` → `node scripts/build-manifest.mjs`.

## Trainers (20 real Pokémon trainer models — replaced KayKit Adventurers)

- **Smash Ultimate** (`/nintendo_switch/supersmashbrosultimate/asset/313097/`): `ptrainer.fbx` → `trainer-red`, `ptrainer_female.fbx` → `trainer-leaf` (one rip, both models).
- **Pokémon Masters EX** (`/mobile/pokemonmasters/`): ash 342958, serena 342956, iris 342957 (fbx), hilbert 319829, hilda 347973, hau 319824, elesa 347974, rosa 318284, james 355028, korrina 343214, lyra 347978, hex-maniac 347605, red 347972 → `trainer-red-masters` (dae → COLLADA2GLTF).
- **Sketchfab** (login required; `tools/fetch_sketchfab.py` uses a persistent `~/.nd-profile` session + `/i/archives/latest?archiveType=gltf`): may, bea, tierno, brock, willow.
- Dropped: **morty** (bind pose parks the body ~1.7m behind the bones; authored pose explodes — degenerate rip) and **skyla** (.dae segfaults COLLADA2GLTF).
- Spriters-resource downloads go through `tools/fetch_models.py <want.json> <outdir>` — Cloudflare now requires `tab.cf_verify()`; the warmed/logged-in `.nd-profile` session passes it reliably.
- Orientation fixes live in `TR_ROT_X`/`TR_ROT`/`TR_SKIP` in `tools/build_jobs.py` (most Masters + Smash + 2 Sketchfab rips are authored lying flat — brock needs −90°, the rest +90°).
