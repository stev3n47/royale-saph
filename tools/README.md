# Asset pipeline (`tools/`)

Local-only pipeline that turns ripped models in `raw-assets/` into the shipped
`public/assets/models/**/*.glb`. Nothing here runs at game time.

## Requirements

- **Blender 5.0.1** (`C:\Program Files\Blender Foundation\Blender 5.0\blender.exe`) — headless.
  NOTE: Blender 5.0 dropped the Collada importer, so `.dae` sources go through COLLADA2GLTF first.
- **COLLADA2GLTF** binary at `C:\Users\steve\AppData\Local\Temp\c2g\COLLADA2GLTF-bin.exe`
  (path hardcoded in `build_jobs.py` — adjust if moved).
- Node deps: `gltf-transform` (optimize), `playwright`+chromium (render audit).

## The pipeline (pokemon)

```bash
# 1. Build jobs.json: raw-assets/extracted/<species>/ -> job list
#    (rig source preference: .fbx > .dae via COLLADA2GLTF > .obj)
python tools/build_jobs.py

# 2. Normalize every job -> staging/ (Blender headless; ~5 min for all 195)
#    Append species names to run a subset.
"C:\Program Files\Blender Foundation\Blender 5.0\blender.exe" -b --python tools/normalize_glb.py -- tools/jobs.json [name ...]

# 3. Optimize -> public/assets/models/pokemon/
for f in staging/pokemon/*.glb; do
  npx gltf-transform optimize "$f" "public/assets/models/pokemon/$(basename $f)" \
    --compress draco --texture-compress webp
done

# 3b. Mount rig map -> public/assets/rig-map.json
python tools/build_rigmap.py

# 4. Post-export fixes + manifest + QA
npm run assets:fix           # contract rules (metallic 0, BLEND only on effects, no COLOR_0
                             # except fire) + scripts/model-fixups.json; lossless, idempotent
npm run assets:manifest
npm run assets:validate      # heuristics; expect 0 errors / 0 static
npm run assets:audit         # render contact sheet -> audit-out/pokemon.png (the real check)
```

## What normalize_glb.py does (skinned path)

Import -> strip CAMERA/LIGHT/`Icosphere` (COLLADA2GLTF injects a 1.902x2x2m placeholder
icosphere that wrecks bounds) -> **unparent all objects keeping world transforms**
(child local rotations, e.g. FBX -90degX counter-rotations, otherwise desync
bones vs verts on export) -> force `pose_position='REST'` + clear pose-bone
transforms (optional `pose_as_rest`: bake authored pose as bind) -> `transform_apply`
-> `dedupe_lods` (`*_lodN` meshes dropped) -> drop childless empties -> non-effect
materials set opaque + metallic 0 -> `matfix` -> `add_anims` -> `scale_and_ground`
(rotations -> scale to Pokedex height -> ground y=0 + centre XZ under the
hips/waist bone, all baked via `transform_apply`) -> list move-prop meshes in
`scene.extras.props` -> `saddle`/`carry` empties parented to bones -> glTF export
with skins + actions + extras.

Note: step 3's `optimize` prunes empty leaf nodes, so the `saddle`/`carry` empties don't survive
it. List them in `scene.extras.markers` too; step 4's `assets:fix` rebuilds them as joint children
(docs/ASSET_FIXES.md, contract item 10 and Task 7a).

Bounds for height and ground use BODY meshes only: effect meshes
(`fire|smoke|eff|effect|fireball|projection`) and move-prop meshes
(`vine|tuta|whip|arrow|jet` + job `props` patterns) never count — they may
legitimately dip below the floor. Origin = hips bone XZ, not bbox centre.

Job flags (set in `build_jobs.py` tables): `skinned`, `height`, `axis:"max"`
(scale by longest axis — long-body/float mons), `lay_flat` (serpents lie along
+Z, conditional on being vertical), `rotate_x`/`rotate_y`, `rot` (generic
`[axis,deg]` list), `matfix` (per-material BLEND/rgba for effect mats),
`anims`, `pose_as_rest` (degenerate binds), `props` (extra prop regexes),
`saddle`, `carry`.

Do NOT normalize skinned models via root-object transforms alone: Blender's
exporter bakes the armature-object transform into the joint IBMs, so it cancels
out of the skinning and the model exports un-normalized.

## Species -> source map

`tools/mon_sources.json` is the generated map: 155 species -> game rip.

| Source | Count | Notes |
|---|---|---|
| SV (`pokemonscarletviolet`) | 120 | `.dae` (+ some `.fbx`), via C2G |
| SMD (`pokemonsupermysterydungeon`) | 24 | `Model.dae` via C2G; **geodude binds as a rod** (degenerate rip, shipped lying flat) |
| UNITE (`pokemonunite`) | 5 | `.fbx` w/ anim clips; costume variants: machamp Adept, metagross Neo Guardian, ceruledge Noble, tinkaton Holiday (its only SV dae segfaults C2G); absol is a real base form |
| MDX (`pokemonmysterydungeonrescueteamdx`) | 4 | alakazam, butterfree, golem, rhydon — `.dae` via C2G, anims ride along |
| SwSh (`pokemonswordshield`) | 2 | caterpie, metapod |

Raw dirs: `raw-assets/extracted/<species>/` (`tinkaton` -> `tinkaton-unite/`).
`raw-assets/` is gitignored; re-fetch with `tools/fetch_models.py` + `tools/sv_want.json`.

## Helpers

- `probe_scene.py` — dump a Blender scene (objects, dims, vgroups, posed bones) for any src.
- `posed_bounds.py` — true posed (skinned) bounds of a GLB via jointWorld x IBM x verts.
- `build_rigmap.py` — writes `public/assets/rig-map.json` (mount bone chains, root->tip).
- `inv_rigs.py` — inventory rig-carrying sources per species.
- `fetch_models.py` — nodriver (CF-bypass) downloader for models.spriters-resource.com.
