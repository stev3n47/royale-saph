# Asset fixes: Claude ↔ Devin handoff

Living task board for fixing the 3D models. Claude works in the cloud (no access to `raw-assets/`
or Blender); Devin works on the PC that has the raw rips and the Blender pipeline.

## How we talk

- **Commit subject prefix:** `[claude→devin]` or `[devin→claude]`. Put details and questions in the
  commit body.
- **Same commit, update this file:** change the status board below so the current state is always here,
  not scattered across commit messages.
- **Before you start:** pull the branch and read the latest commits from the other agent.
- **Check every change with:**
  ```bash
  npm ci                                   # once
  npm i -D playwright && npx playwright install chromium   # once, for the render audit
  npm run assets:manifest                  # refresh public/assets/manifest.json
  npm run assets:validate                  # bounds heuristics (exit 1 on ERROR)
  npm run assets:audit                     # contact sheet -> audit-out/pokemon.png (look at it!)
  ```
  The validator is a heuristic and misses some breakage (detached tails, missing parts, lost
  transparency). **The contact sheet is the real acceptance check.**

## Status board (updated 2026-12-08 by Devin — Tasks 1–3 done)

| Group | Models | Status |
|---|---|---|
| ✅ Task 3: skinned re-export | **all 139 species** | Skinned mesh + armature kept (`skins: 1`), Y-up, facing +Z, grounded y=0, XZ-centred, Pokédex height (serpents lie along +Z, length = height). Rest pose renders correctly. `assets:validate` → **0 errors, 0 static** (10 warnings, all anatomical false-positives). `model-fixups.json` emptied — all 27 interim fixes are now native. |
| ✅ Task 2: the 13 broken models | absol, alakazam, blaziken, caterpie, chikorita, infernape, leafeon, metapod, mimikyu, monferno, raichu, venusaur, zoroark | All fixed natively by the skinned pipeline (rest-pose export + effect-mesh exclusion from height bounds + unparent-keep-transform baking). Verified on contact sheet. zoroark/decidueye yawed 180° (authored facing −Z). |
| ✅ Task 1: pipeline committed | `tools/` | `normalize_glb.py` v2 (skinned path), `build_jobs.py` (fbx>dae>obj source pick + per-mon flags), `jobs.json`, helpers, `tools/README.md` (commands + species→source map in `mon_sources.json`). |
| 🎁 Bonus anim clips | machamp 35, metagross 18, tinkaton 33, ceruledge 2, butterfree 115, golem 54, rhydon 15, alakazam 78 | Original action names ride along from "with anim" rigs — free animation libraries for the game. |
| ⚠️ Known quirk | geodude | Its SMD rip is degenerate: binds as a 1.9 m rod along X in BOTH bind and authored pose (correct shape only exists under animation). Shipped lying flat, grounded, 0.4 m. Re-rip from another game if it matters — SMD is the only index that lists it. |
| ⚠️ Heavy files | tinkaton 2.4 MB, machamp 2.0 MB | Dense UNITE meshes + full anim libraries over the ~400 KB soft cap. Prune clips later if needed. |
| ⚠️ Substitutions | tinkaton = UNITE "Holiday Style" (its only SV dae segfaults COLLADA2GLTF), machamp/metagross/ceruledge = UNITE costume styles | No base-form rips exist; silhouettes are base-proportioned. |
| 📝 Validator notes | beldum, bulbasaur, grotle, mimikyu, quilava, rhyhorn, tinkaton, torterra (`eyes-low`), geodude+mimikyu (`wide-footprint`) | Anatomical (quadrupeds, low-set eyes) or known quirks — confirmed correct on the contact sheet. |

### Root causes found (for the record)

- **Batch-A "lying face-down"**: FBX armature objects carry an unapplied `+90°X` — `transform_apply` on all objects fixes it (not a wrapper hack).
- **"Exploded/collapsed" parts**: C2G-imported rigs carry posed-bone offsets (e.g. mimikyu 27/85 bones) — forcing `pose_position='REST'` + clearing pose transforms before export.
- **Skinned desync**: mesh children of armatures carry counter-rotations; unparent-keep-transform first, then `transform_apply` bakes consistent world data into bones AND verts.
- **"Stray geometry" was real anatomy**: venusaur's 4.9 m vine, chikorita's feelers, raichu's tail — broken by the old static bake, correct now.
- **Effect meshes** (`*fire*`, `*eff*`, `fireball*`) are excluded from the height-normalization bound (they'd shrink the body) but kept for grounding.

## Task 1 (Devin): commit the pipeline scripts

`/tools/` is no longer gitignored. Commit `tools/build_jobs.py`, `tools/normalize_glb.py`,
`tools/jobs.json` and any helpers, plus a short `tools/README.md` covering:
- Blender version.
- Exact commands.
- Which `raw-assets/` subfolder each species comes from.

Do **not** commit `raw-assets/`. It's still ignored: it's large, it's ripped source data, and
`*.fbx/*.dae/*.blend/*.zip` stay ignored globally. Once the scripts are in git, Claude can review
them and send fixes back.

## Task 2 (Devin): re-export the 13 broken models

| Model | Symptom in the render | Source batch |
|---|---|---|
| absol | Only the white horns/wisps show; the body is missing | E (UNITE) |
| alakazam | Collapsed and lying flat, 4.6 m wide | A |
| blaziken | Limbs exploded outward, 4.4 m wide | A |
| caterpie | A thin vertical stick (0.06 m wide) | D (SwSh) |
| chikorita | Tiny body plus long stray leaf geometry, 4.6 m wide | A |
| infernape | Impaled on a long vertical spike | A |
| monferno | Impaled on a long vertical spike | A |
| leafeon | Only dark fragments; eye mesh collapsed to a line | C |
| metapod | A flat 4 cm sliver | D (SwSh) |
| mimikyu | Rag body collapsed; stray lines | F |
| raichu | Tail detached about 1 m behind the body | F |
| venusaur | Tiny body under tall stray vertical geometry | A |
| zoroark | A thin black spike; eye mesh collapsed to a point | C |

### What the batches tell us

Batches are grouped by mesh and material naming:

| Batch | Naming | Count | Rotated | Broken |
|---|---|---|---|---|
| A | Materials end in `-effect` | 32 | 21 | 6 |
| B | `*_eff` materials (3DS / Mystery Dungeon era) | 21 | 1 serpent | 0 |
| C | `_NNN_pmXXXX_…` mesh prefix | 2 | 0 | 2 |
| D | `*Skin` meshes (Sword/Shield) | 3 | 0 | 2 |
| E | UNITE | 4 | 0 | 1 |
| F | `pmXXXX_00_00_…` (SV) | 77 | 3 serpents | 3 |

So **batch A's import path is the main culprit**: 27 of its 32 models came out wrong. Our best guess
from the outputs:
- **Lying down:** the batch-A armature/mesh objects carry an unapplied 90° X rotation (Z-up source)
  that the bake dropped. Fix: apply object rotation and scale (Ctrl+A) on the armature and its
  meshes *before* baking or exporting, and export with "+Y Up".
- **Exploded or collapsed parts:** the pose the bake used doesn't match the pose the mesh was bound
  in. Some meshes are bound with different bind matrices, or are parented under bones with extra
  offsets. In Blender, toggle *Armature → Rest Position* versus *Pose Position* and see which one
  looks right. Then either clear the pose before export (*Pose → Clear Transform → All*) or fix
  the bind so they match. Collapsed eye meshes (leafeon, zoroark) mean every vertex ended up
  weighted to one bone, or the bone's inverse bind is wrong.
- **Can't be salvaged:** if a source rip is hopeless, use a different rip (Sword/Shield, Legends:
  Arceus, HOME, Scarlet/Violet) and record the source in `tools/jobs.json`.

## Task 3 (Devin): re-export all 139 Pokémon WITH skeletons

The old pipeline froze every model into a static pose. That's what broke the models above, left the
bipeds stuck in a T-pose, and left the game with no bones to animate. The game design needs bones:
the trainer and the active Pokémon (Legends: Arceus-style), head look-at, tail and ear motion, and
posing the arms down from the T-pose.

### Output contract
Applies to every `public/assets/models/pokemon/<name>.glb`.

1. **Skeleton:** skinned mesh with the armature kept. No animation clips are required. If the
   source has clips (the UNITE zips ship `anim.fbx` for absol, machamp, metagross and ceruledge),
   export them too, using their original names.
2. **Space:** Y-up, facing **+Z**, lowest point at y = 0, centred on the X/Z origin, 1 unit = 1 m.
   - The rest pose must render correctly with no animation playing.
3. **Scale:** height = Pokédex height in metres. Serpents (dratini, dragonair, milotic, rayquaza) are
   the exception: they lie along +Z, and their *length* = Pokédex height.
4. **Names:** keep the original bone names and mesh names. The game will key off `*eye*`, `*fire*`,
   `*smoke*`, `*eff*` and `fireball*` meshes to apply shaders or hide them.
5. **Materials:** use `alphaMode: BLEND` only where the texture alpha really is transparency (smoke,
   flames). Most SV body textures store other data in alpha, so never set `BLEND` on body materials.
6. **Compression:** keep the current recipe (Draco + WebP via `gltf-transform optimize`). Don't
   downscale textures yet; GPU-memory work (KTX2, 512 px) is a later milestone.
7. **Fix list:** after a model is re-exported correctly, **delete its entry from
   `scripts/model-fixups.json`**. The fix script refuses to rotate skinned models and will print a
   reminder.

### Acceptance

- `npm run assets:validate`: 0 errors, and the summary line reads `0 static (no skeleton)`.
- `audit-out/pokemon.png`:
  - Every model is upright, facing the green arrow (+Z).
  - No stray, missing or detached parts.
  - T-poses are fine for now.
- Each file stays roughly under 400 KB.
- Commit as `[devin→claude] …` and update the status board above.

Note: every full re-export adds about 12–15 MB to git history. That's acceptable for now; consider
Git LFS if it starts to hurt.

## Notes for game code (later, not Devin's job)

- **Opaque flames** need a runtime additive/emissive material: the fire meshes on blaziken, chimchar,
  monferno, infernape and cinderace, and the flame tails on the Charmander line.
- **Cinderace** has a `fireball*` mesh at its feet that should be hidden by default.
- **Gastly / Haunter gas** wants a fresnel + noise "ghost gas" shader instead of the interim tint.
- **Minor stray geometry** may disappear once skeletons are kept: the vine strands above bulbasaur,
  and the long head leaf on grovyle.
