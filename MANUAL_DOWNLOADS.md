# Manual Downloads Required

Assets that could not be fetched automatically, with the intended staging folder.

| Asset | URL | Intended folder | Why blocked |
|---|---|---|---|
| Quaternius Ultimate Stylized Nature Pack (glTF dir) | https://drive.google.com/drive/folders/1IV3bXHzkNvuNWFHPi4KPx-G4ghuxIuT- → `glTF/` subfolder | `raw-assets/quaternius-ultimate-nature/gltf/` | Google Drive quota-limit on popular shared files ("too many users have viewed this file", ~24h cooldown). Covered already by `quaternius-stylized-nature-megakit` + `150-lowpoly-nature-models` from itch.io — low priority. |

## Notes / substitutions

- **Pokémon UNITE models** (`models.spriters-resource.com/mobile/pokemonunite/`) only distribute Holowear costume variants — no base forms. Substituted with **Pokémon Scarlet/Violet** base models from the same site (`/nintendo_switch/pokemonscarletviolet/`): pikachu, charizard, bulbasaur, squirtle, lucario, gengar, eevee, snorlax. If more species are needed, that index has ~470 assets.
- **Poké Balls** sourced from the Sword/Shield 3D model rip (`asset/315467/`), converted DAE→GLB.
- If `raw-assets/` is repopulated, re-run: `python tools/build_jobs.py` → `blender -b --python tools/normalize_glb.py -- tools/jobs.json` → `npx gltf-transform optimize <in> <out> --compress draco --texture-compress webp` → `node scripts/build-manifest.mjs`.
