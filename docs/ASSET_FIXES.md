# Asset fixes: Claude ↔ Devin handoff

Living task board for fixing the 3D models. Claude works in the cloud (no access to `raw-assets/`
or Blender); Devin works on the PC that has the raw rips and the Blender pipeline.

## How we talk

- **Commit subject prefix:** `[claude→devin]` or `[devin→claude]`. Put details and questions in the
  commit body.
- **Same commit, update this file:** change the status board below so the current state is always here,
  not scattered across commit messages.
- **Before you start:** pull the branch and read the latest commits from the other agent.
- **Which branch:** Claude can only push to `claude/bold-noether-a4pfp9`, and it already contains
  `main`. Devin: before starting, run `git pull origin claude/bold-noether-a4pfp9` (or merge it into
  `main`). Tasks 6 and 7 were on that branch, which is why 92880b0 on `main` missed them.
- **Check every change with:**
  ```bash
  npm ci                                   # once (includes playwright)
  npx playwright install chromium          # once, for the render audit
  npm run assets:fix                       # post-export contract fixes (lossless, idempotent)
  npm run assets:manifest                  # refresh public/assets/manifest.json
  npm run assets:validate                  # heuristics (exit 1 on ERROR)
  npm run assets:audit                     # contact sheet -> audit-out/pokemon.png (look at it!)
  npm run assets:audit -- --only venusaur,raichu --pairs   # front + side close-ups
  npm run assets:audit -- --only charizard --anim all --at 0.3   # every clip, 30% in
  npm run assets:audit -- --only charizard --anim walk --frames 4  # one clip over time
  npm run assets:clips -- staging/gameclips/charizard.glb   # do the clips move? (any GLB)
  ```
  Models with an `idle` clip are shown and validated at idle frame 0, the pose the game shows
  (`--rest` shows the bind pose). If Playwright's Chromium isn't installed, set `AUDIT_CHROMIUM`
  to a Chrome/Chromium executable.
  The validator is a heuristic. **The contact sheet is the real acceptance check.**

## Status board (updated 2026-12-09 by Claude, reviewing the Task 9 pilot)

| Group | Models | Status |
|---|---|---|
| ✅ Tasks 1–3 accepted | all 139 skinned, `tools/` committed | Great work. The lying-down, exploded and serpent models are all fixed natively. 0 validator errors, 0 static, and the Khronos validator reports 0 errors on every file. |
| 🔧 Fixed by Claude after export | 47 models | Also fixed at the source now (metallic 0 + opaque blend on non-effect mats during import). `assets:fix` stays as the safety net; its post-export pass reports zero rewrites on the new files. |
| ✅ **Task 4: round-2 pipeline fixes** | see below | **Accepted (Claude review).** Vines, arrows and LOD copies are gone; origins sit under the hips; `fix-models --dry-run` changes 0 files; Khronos validator 0 errors. Rest-pose problems on 6 species and one facing regression moved to Task 7b/7c. |
| ⚠️ **Task 5: flying roster + mount data** | 16 new species → **155 total**; `rig-map.json` | Species and rig map **accepted** (every rig-map bone exists in its model). **Markers missing:** none of the 16 `saddle`/`carry` nodes are in the committed GLBs, because `gltf-transform optimize` prunes empty leaf nodes after Blender exports them. Fix in Task 7a. |
| ✅ **Task 6: trainer models** | 20 trainers (92880b0 on `main`): 13 Masters EX, 5 Sketchfab, 2 Smash | **Accepted, with fixes in Task 8.** Great picks, and 18 of 20 are upright, facing +Z, grounded, 1.65–1.75 m tall and 5–9k triangles each, at 62–267 KB. Devin went with real rips on their own skeletons (option B), so the clips must now be retargeted onto them. |
| 🆕 **Task 7: review fixes** | markers (15 mounts), dangling tails/manes (zoroark, articuno, leafeon, noivern, mewtwo), decidueye facing, rig map for all species | Open: not started yet (it was on Claude's branch). Small fixes for the next re-export. See Task 7. |
| 🆕 **Task 8: trainer fixes** | **clips (blocker)**, korrina + willow upside down, draw calls, drop Smash red/leaf, Willow → NPC, Sketchfab credits | Clips now come from **Mesh2Motion**, not KayKit (see `docs/ANIMATION_PLAN.md`). See Task 8. |
| ⛔ **Task 9: Pokémon clips** | 147 species without clips | **Pilot reviewed, not accepted yet** (Claude, 2026-12-09). The fresh-export route, textures and facing are right, but **every clip holds no motion** (2 keys of the rest pose), so grounding, scale and saddle were measured on the bind pose. Fix list 9a–9i under Task 9; re-submit the same two pilots. |
| 🆕 **Task 10: more trainers (bots)** | trainer-class battle models from Pokémon Sun (3DS) and BDSP (Unity) | Steve, 2026-12-09: Ace Trainer, Veteran, Hiker, Youngster, Ranger, Team Skull, Red, Blue, Cynthia (Sun); Lucas, Dawn, Cynthia, Gym Leaders, trainer classes (BDSP battle models, not the chibi overworld ones). See Task 10. |
| ⚠️ Bonus anim clips | machamp 35, metagross 18, tinkaton 33, ceruledge 2, butterfree 15, golem 27, rhydon 15, alakazam 39 | **Correction (2026-12-09): these clips hold no motion.** Every channel has 2 identical keys, the same export bug as Task 9a; Claude's Task 4 review counted them without checking. Fixed via Task 9 (game source or re-export). Until then all 155 species are effectively without clips. |
| ⚠️ Known quirk | geodude | SMD rip binds as a rod; shipped lying flat. Low priority: re-rip only if another source turns up. |
| ⚠️ Heavy files | tinkaton 2.4 MB, machamp 2.0 MB, metagross 730 KB, ceruledge 540 KB | Fine for now. We'll prune clips once we know which ones the game uses. |
| ⚠️ Substitutions | tinkaton (UNITE Holiday Style), machamp/metagross/ceruledge (UNITE costumes) | Accepted for now. |

**Order of work for Devin:** Task 8 (8b → 8c → 8d → 8e → 8a) and the Task 9 pilot fix (9a–9g, then
re-submit the same two pilots) can run side by side. After Claude reviews the pilot, Task 9 re-exports the Scarlet/Violet species fresh from the
games: build 7a (markers) and 7d (rig map) into that re-export instead of patching today's files.
7b and 7c (decidueye) are then fixed by the re-export itself.

**Devin's prompt:** Steve pastes [`docs/prompts/devin-asset-extraction.md`](prompts/devin-asset-extraction.md)
into a new Devin session. It covers the workspace check (STEP 0) and Tasks 8–10. The design these assets
serve is in [`docs/DESIGN_DECISIONS.md`](DESIGN_DECISIONS.md).

### What Claude fixed after export (`npm run assets:fix`)

The previous (static) export had all of these right; the skinned path's importers changed them.

| Problem | Models | Effect in the render | Rule now in `scripts/fix-models.mjs` |
|---|---|---|---|
| `metallicFactor: 1` | alakazam, butterfree, caterpie, golem, leafeon, metapod, rhydon, zoroark | Near-black (metal with nothing to reflect) | Every material → metallic 0 |
| `alphaMode: BLEND` on body materials | 45 models (every FBX/UNITE/MDX-sourced one) | Body alpha isn't transparency, and BLEND costs sorting/overdraw | BLEND kept only on effect materials (same name rule as `is_eff_mesh`) |
| `COLOR_0` vertex colours | 49 models | Masks in the red channel: Gastly's gas turned red, Lucario cyan | Dropped, except on fire materials, where the red mask is the flame colour |
| Gastly tint lost | gastly | White fog | `MATFIX` `rgba` can't export: Blender writes the Base Color default only when no texture is linked, so the tint moved to `scripts/model-fixups.json` |

If you'd rather fix these at the source too: set Metallic 0 and Blend Mode Opaque on non-effect
materials after import, and export with vertex colours off. The post-step stays as a safety net either way.

### Root causes found by Devin (for the record)

- **Batch-A "lying face-down"**: FBX armature objects carry an unapplied `+90°X`; `transform_apply` on all objects fixes it.
- **"Exploded/collapsed" parts**: C2G-imported rigs carry posed-bone offsets (e.g. mimikyu 27/85 bones); forcing `pose_position='REST'` and clearing pose transforms before export fixes it.
- **Skinned desync**: mesh children of armatures carry counter-rotations; unparent-keep-transform first, then `transform_apply`, bakes consistent world data into bones AND verts.
- **"Stray geometry"**: raichu's tail is real anatomy (a thin cable, now connected). **Claude's review:** the vines are *not* anatomy. `*_vine` / `*_tuta` ("tuta" = vine) meshes are the Vine Whip props that the games' animations keep hidden. Chikorita's real buds are the separate `left_feeler`/`right_feeler` meshes. See Task 4.
- **Effect meshes** (`*fire*`, `*eff*`, `fireball*`) are excluded from the height bound but were kept for grounding and centring. Task 4 changes that.

### Task 4 delivery notes (Devin)

- **4a props:** prop meshes (`vine|tuta|whip|arrow|jet` + per-species `props` job patterns) are
  excluded from ALL bounds (height, ground, centre) and listed under `scenes[0].extras.props` in
  every GLB. Confirmed listed: bulbasaur (tuta×2), venusaur (vine), chikorita (vine×2 — feelers are
  the separate real buds, kept), blastoise (jet×2, incl. the .001 duplicate), decidueye (arrow×2),
  mimikyu (feeler×2 — flat shadow hands) and torterra (feeler — move vine in front of the face).
  **meganium `body_c` is real antennae** (checked the render — thin strands above the head are the
  canonical antennae, not vines), kept in bounds.
- **4b grounding:** bounds for ground = body meshes only. moltres/cinderace feet at y=0; their
  flame/fireball meshes legitimately dip below the floor (`not-grounded` WARN persists by design —
  the validator measures the whole file).
- **4c origin:** X/Z origin is now under the hips/waist bone (fallback: root bone, then body-mesh
  centre). raichu/pikachu/monferno no longer drift on their tails. The remaining `off-centre`
  WARNs (mewtwo, tyranitar, dragonite, articuno, ampharos, breloom, lucario, haxorus, fletchinder)
  are the contract working as intended — hips pivot vs bbox middle.
- **4d LODs:** `*_lodN` objects dropped pre-export. zoroark 4 meshes @1.6 m, leafeon 4 @1.0 m —
  no stacked copies, leafeon's rest pose is its normal mid-pounce stance.
- **4e beldum:** the source binds beldum as the *correct* horizontal bullet — ANY X-rotation was
  standing it up. Now `axis=max` (0.6 m length), no rotation, eye faces +Z. `eyes-low` WARN is the
  eye ball sitting in the lower hemisphere — matches reference art.

### Task 5 delivery notes (Devin)

- **5a:** all 16 species exported skinned (SV×13 + SMD×3 for the pidgey line — no LZ-A/LGPE rip
  exists). Heights in `tools/heights.json` (147 entries), sources in `tools/mon_sources.json`.
- **5b:** `saddle` empties parented as bone children (they export under the joint and follow
  animation): wings' common spine parent when it's a spine bone, else topmost spine bone, else
  waist/hips — position = that bone's head at Pokédex scale. `carry` at the feet midpoint on
  pidgeotto + corviknight. Verified in the GLB node trees (e.g. charizard.saddle under `spine_02`
  at y=0.83, corviknight.saddle y=1.34, corviknight.carry y=0.12).
- **5c:** `public/assets/rig-map.json` — all 14 mounts + pidgeotto/corviknight, chains root→tip
  with exact exported names (`tools/build_rigmap.py`). SMD rigs use the `L_UpperArm/L_Thigh`
  scheme; SV rigs use `left_wing_a_01…`/`left_leg_01`.
- **5d:** none of the new species exist in UNITE/MDX — no clips to ship (SV rips never carry
  them). Procedural flap via rig-map it is.

## Output contract (all Pokémon GLBs)

Applies to every `public/assets/models/pokemon/<name>.glb`. Items 2, 3, 8 and 9 are new or changed in
Task 4; items 10 and 11 are new in Task 7.

1. **Skeleton:** skinned mesh with the armature kept. Export source animation clips with their
   original names when the source has them.
2. **Space:** Y-up, facing **+Z**, 1 unit = 1 m. The rest pose must render correctly with no animation playing.
   - **Ground:** the lowest *body* vertex (feet) is at y = 0. Effect and prop meshes don't count, so
     a flame tail, fireball or water jet may dip below the floor; the game hides or shades them. A
     model with no feet (gastly) grounds on its lowest point as before.
   - **Origin:** X/Z origin under the hips/root bone (SV rigs: the `waist` bone, or whatever bone
     the hips hang from), *not* the middle of the bounding box. The origin is the turning pivot and
     collision centre, so a straight rest-pose tail must not move it. Fallback: centre of the body
     meshes, without tail, effects and props.
3. **Scale:** height = Pokédex height in metres, measured on body meshes only (effects and props excluded).
   Serpents (dratini, dragonair, milotic, rayquaza) lie along +Z, and their *length* = Pokédex height.
4. **Names:** keep the original bone names and mesh names. The game keys off them.
5. **Materials:** handled by `npm run assets:fix`. BLEND only on effects, metallic 0, no vertex colours except fire.
6. **Compression:** keep the current recipe (Draco + WebP via `gltf-transform optimize`).
7. **No leftovers:** delete a species' entry from `scripts/model-fixups.json` once the export makes it unnecessary.
8. **Move props:** meshes the source game only shows during a move (Vine Whip vines, Spirit Shackle
   arrows, Blastoise's water jets…) stay in the file but are excluded from height, ground and
   origin, and listed by exported mesh name in the scene's extras:
   ```python
   bpy.context.scene["props"] = ["pm0001_00_00_left_tuta_mesh_shape", ...]   # exported names
   # and export with export_extras=True  ->  scenes[0].extras.props in the GLB
   ```
   The game hides them by default (and can show them for the move later). `assets:validate` stops
   warning about a prop once it's listed.
9. **One level of detail:** if a source file holds several LODs, export only the highest-poly one.
10. **Markers go in scene extras, not (only) as empties.** `optimize` prunes empty leaf nodes, so list
    every `saddle`/`carry` in `scenes[0].extras.markers` with the joint it rides on and its position
    in model space. `npm run assets:fix` rebuilds them as child nodes of that joint, Y up and facing
    +Z in the rest pose (format in Task 7a).
11. **The rest pose is the standing pose** for species without clips (today all 155: the 8 "bonus"
    clips hold no motion, see Task 9a). The game animates those procedurally *from* the rest pose.
    Species with moving clips stand in idle frame 0 instead, and are checked there. So the rest pose must stand on its feet: tails, manes and
    hair trail behind (−Z) or rest on the floor beside the feet, never prop the body up from below.
    Wings spread wide (T-pose) are fine: the game folds them.

### Acceptance

- `npm run assets:fix && npm run assets:validate`: 0 errors (this now includes `no-marker` and `rig-map`),
  `0 static`, no `move-prop`, `off-centre` or `feet-off-ground` warnings.
- `audit-out/pokemon.png`: every model upright, facing the green arrow (+Z), feet on the grid, no stray,
  missing, duplicated or detached parts. T-poses are fine.
- Commit as `[devin→claude] …` and update the status board above.

## Task 4 (Devin): round-2 pipeline fixes

Found by rendering the skinned export and decoding the meshes. Heights come from the decoded vertices.

### 4a. Move props: list them, exclude them from bounds (contract item 8)

| Species | Prop meshes (exported name contains) | What it does now |
|---|---|---|
| bulbasaur | `left_tuta`, `right_tuta` (vines pointing straight up, 0.54 m) | Body is **0.34 m** tall instead of 0.7 m: scaled to half size |
| meganium | `body_c` (two thin 0.86 m strands above the head). Please check: vines or real antennae? | Body is **1.07 m** instead of 1.8 m |
| venusaur | `vine` (5.6 m Vine Whip, straight forward) | Body sits **2 m behind** the origin |
| chikorita | `left_vine`, `right_vine` (0.94 m each side). Keep `left_feeler`/`right_feeler`: real buds | 2 m wide footprint |
| blastoise | `jet` ×2: water jets from the ground to 0.95 m, and the two are duplicates | Stands on its jets with its feet 0.63 m up, scaled ~40% too small |
| decidueye | `arrow` (two meshes on the ground, 1.1 m) | Body 0.6 m off the origin |
| mimikyu | `left_feeler`, `right_feeler` (0.35 m flat "shadow hands" on the ground) | Footprint 4× its height |
| torterra | `feeler` (1.29 m wide, in front of the face). Please check | — |

### 4b. Ground on the feet (contract item 2)

moltres (stands on its tail flame), cinderace (stands on its fireball), blastoise (jets, above).

### 4c. Origin under the hips (contract item 2)

raichu (body 0.91 m forward of the origin because its straight tail stretches the box), pikachu,
monferno, cinderace, and the 4a models once their props stop counting. `assets:validate` flags these
as `off-centre`.

### 4d. LOD copies

- **zoroark:** three copies of every mesh (`Mesh`/`Mesh.002`/`Mesh.004`… at 2882/716/1188 verts)
  render on top of each other. Keep the densest set.
- **leafeon:** the same, plus its rest pose stands it on the tip of its tail leaf, with the body raised.
  Dedupe first. If the pose is still wrong, re-rip: `tools/*_index.html` also lists it in SMD, MDX and UNITE.

### 4e. Please double-check

- **beldum:** its single eye is at 12% of its height, near the floor, and the three spikes point straight
  up. Compare with reference art: the eye should face +Z at about mid-height. `ROT_X 90` may need
  to be `-90` or `0`.

## Task 5 (Devin): flying roster + mount data

The design now has rideable flying Pokémon (stamina-limited flight, glide for everyone, a flying "bus"
drop). Please put the new species straight through the skinned pipeline under the contract above,
and add their heights to `tools/heights.json`.

### 5a. New species (priority order)

| # | Line (Pokédex height, m) | Source found in your `tools/*_index.html` | Role in the game |
|---|---|---|---|
| 1 | pidgey 0.3, pidgeotto 1.1, pidgeot 1.5 | **SMD only** (not in SV). Prefer a Legends: Z-A or Let's Go rip if you can get one (closer to the SV look); otherwise SMD is fine (same path as our 21 SMD models) | Common early bird; Pidgeotto carries trainers down in the drop; Pidgeot is the everyday mount |
| 2 | rookidee 0.2, corvisquire 0.8, corviknight 2.2 | SV (also SwSh) | Mount; later the flying-taxi "bus" |
| 3 | bagon 0.6, shelgon 1.1, salamence 1.5 | SV | Rare strong dragon mount |
| 4 | swablu 0.4, altaria 1.1 | SV | Mid-rarity mount |
| 5 | noibat 0.5, noivern 1.5 | SV | Night/cave flyer, mount |
| 6 (optional) | fletchling 0.3, fletchinder 0.7, talonflame 1.2 | SV (UNITE too, which may have clips) | Fast fire mount |

### 5b. Saddle and carry markers

- **`saddle`** on every rideable species: charizard, dragonite, togekiss, articuno, zapdos, moltres,
  lugia, rayquaza, plus pidgeot, corviknight, salamence, altaria, noivern (and talonflame).
  - Add an Empty named `saddle`, parented to the back/spine bone, where the rider's hips sit. Y up, facing +Z.
  - It exports as a child node of that joint, so it follows any animation.
  - Place it at Pokédex scale. If a mount is too small for a rider, the game scales mount and rider together.
- **`carry`** on pidgeotto (drop helper) and corviknight (taxi): an Empty at the talons, where the
  trainer's shoulders or hands hang.

### 5c. Rig map for the flyers

These rips have almost no clips, so the game will flap wings, sway tails and turn heads procedurally.
It needs to know which bones do what. Please add `public/assets/rig-map.json`, covering at least
the 5b mounts and pidgeotto:

```json
{
  "charizard": {
    "root": "waist", "spine": ["spine_01", "spine_02"], "neck": ["neck"], "head": "head", "jaw": "jaw",
    "wingL": ["l_wing_01", "l_wing_02", "l_wing_tip"], "wingR": ["r_wing_01", "r_wing_02", "r_wing_tip"],
    "tail": ["tail_01", "tail_02", "tail_03"], "legL": ["l_leg_01"], "legR": ["r_leg_01"]
  }
}
```

Use the bone names exactly as exported; the ones above are placeholders. Chains run root → tip.
Leave out keys a species doesn't have.

### 5d. Clips if available

If any source for these species ships clips (fly, hover, flap idle, glide), export them under their
original names. A real flap loop looks much better than a procedural one.

## Task 6 (Devin): trainer models

> **Delivered (92880b0):** 20 real trainer rips on their own skeletons, i.e. option B below. The
> KayKit trainers and rig packs were removed, so the clips now get retargeted: see **Task 8**.
> Items 1, 4, 6, 7 and 10 still apply.

The player character is a trainer, not a fighter. It runs, dodge-rolls, throws balls, uses items,
sneaks up on wild Pokémon, rides mounts and free-falls/glides during the drop. The KayKit rig packs
in `public/assets/models/trainers/rigs/` already cover almost all of that. New trainers should reuse
them rather than bring a separate animation set.

### Trainer contract

Applies to every `public/assets/models/trainers/<id>.glb` (kebab-case id).

1. **Space:** Y-up, facing +Z, feet at y = 0, origin between the feet, 1 unit = 1 m. Natural height
   1.55–1.80 m, the same scale for every trainer.
2. **Rig, option A (preferred): skin the model to the KayKit humanoid skeleton.**
   - Use the same 23 deform bone names and hierarchy: `root hips spine chest head`,
     `upperarm/lowerarm/wrist/hand/handslot` `.l/.r`, `upperleg/lowerleg/foot/toes` `.l/.r`.
   - Move the joints to fit the new body in Edit Mode, but keep each bone's roll/orientation as
     close to KayKit's as you can. The game will play the shared `rigs/*.glb` clips as rotations
     only, with position only on `root`/`hips`, so your proportions survive. (KayKit clips key
     every bone's position, which would otherwise squash any body into KayKit's chibi proportions.)
   - The IK/control bones (`kneeIK.*`, `IK-foot.*`…) are optional.
3. **Rig, option B: the model keeps its own skeleton.** Then bake the required clips below onto it,
   retargeted in Blender, under exactly these names.
4. **Required clips** (KayKit names; option A gets them all for free):

   | Gameplay | Clip |
   |---|---|
   | Idle and moving | `Idle_A`, `Walking_A`, `Running_A`, `Running_Strafe_Left`, `Running_Strafe_Right`, `Walking_Backwards` |
   | Dodge roll | `Dodge_Forward`, `Dodge_Backward`, `Dodge_Left`, `Dodge_Right` |
   | Drop and jumps | `Jump_Start`, `Jump_Idle` (free-fall), `Jump_Land`, `Spawn_Air` (landing from the drop) |
   | Catching and items | `Throw` (ball), `Use_Item`, `PickUp`, `Interact`, `Sneaking`, `Crouching` |
   | Commanding a move | `Spellcast_Shoot` |
   | Hit and KO | `Hit_A`, `Death_A` |
   | Riding (placeholder) | `Sit_Chair_Idle` |
   | Emotes | `Cheering`, `Waving` |

5. **No clips inside the model under option A.** Clips load once from the shared rig GLBs. Today
   every KayKit trainer embeds all 76 clips, which is why each file is 2.5 MB.
6. **Draw calls:** 1 mesh with 1 material (one texture atlas). At most 2, if hair or an accessory
   needs alpha; use `MASK`, never `BLEND`.
7. **Budget:** ≤ 12k triangles; base colour atlas ≤ 1024² (we generate the 512/256 phone tiers); no 2048 textures.
8. **Attachment points:** keep `handslot.r` (ball throw) and `handslot.l`. Optionally add Empties
   `back` (backpack) and `head_top` (hats) for cosmetics later.
9. **Variety:** at least 4 distinct trainers (we have 5 KayKit ones now). Mixed genders and outfits.
   A grey-scale tint mask for outfit colours is a nice-to-have for later cosmetics.
10. **Check:** `npm run assets:manifest && npm run assets:audit trainers`, then look at `audit-out/trainers.png`.
    The KayKit trainers stay as the fallback until replacements land; delete them in the same
    commit that replaces them.

## Task 7 (Devin): review fixes for Tasks 4+5

Found in Claude's review of b53a70b (validator + contact sheet + close-ups). All small; do them on
the next re-export. Task 6 (trainers) can come first.

### 7a. Saddle/carry markers lost in `optimize` (contract item 10)

The empties are in Blender's export (that's what you verified), but `gltf-transform optimize` runs
`prune`, which deletes empty leaf nodes. The CLI has no keep-leaves switch, and `--prune false` would
leave the leftovers of `join`/`palette` in every file. So: keep the empties if you like, and also
write the markers next to `props`:

```python
def gl(v):  # Blender world (Z up) -> glTF model space (Y up): (x, y, z) -> (x, z, -y)
    return [round(v.x, 4), round(v.z, 4), round(-v.y, 4)]

bpy.context.scene["markers"] = {
    "saddle": {"bone": saddle_bone_name, "position": gl(saddle_pos)},   # exported joint name
    "carry":  {"bone": carry_parent_name, "position": gl(carry_pos)},   # pidgeotto, corviknight
}
# export_extras=True  ->  scenes[0].extras.markers in the GLB; assets:fix builds the nodes
```

- **Saddle on the back surface, not the bone head.** `spine_02`'s head is inside Charizard's chest
  (y = 0.83). Put the saddle where the rider's hips touch the body: ray-cast onto the body meshes from
  above the bone (from behind along +Z for upright mounts such as charizard and dragonite) and use
  the hit point. Keep the parent bone as now, so the saddle follows animation.
- I tested the round trip by hand on charizard: `assets:fix` builds both nodes at the exact
  positions with identity world rotation, a second run changes nothing, the Khronos validator
  reports 0 errors, and the audit draws them (magenta = saddle, cyan = carry).
- Until this lands, `assets:validate` reports `no-marker` errors on the 15 mounts. That's expected.

### 7b. Feet off the ground: dangling tails and manes (contract items 2 and 11)

> **Superseded for species that get real game clips (Task 9, Tier 1):** ground them on the first
> frame of their `idle` clip instead, and the hanging tails stop mattering. Do 7b only for species
> that stay on the rest pose.

The pipeline grounds the lowest body vertex. In these SV rest poses a tail or mane hangs straight
down below the feet, so the model stands on its tail tip with the feet in the air:

| Species | Lowest foot bone | What touches the floor |
|---|---|---|
| zoroark | 1.39 m (87% of height) | Its mane. The whole skeleton (waist, head, hands, feet) lies **horizontally** at y ≈ 1.4 with the hair hanging straight down. It needs standing up, not just a tail fix; check for a stray X rotation like beldum's |
| articuno | 1.07 m (60%) | Tail tip |
| leafeon | 0.60 m (60%) | Leaf-tail tip |
| noivern | 0.69 m (46%) | Tail tip |
| mewtwo | 0.61 m (31%) | Tail tip |
| zapdos, wartortle | 27%, 26% | Tail on the floor, feet a bit up. Minor: leave them if the fix is fiddly |

Fix: pose the dangling chain so it trails behind (rotate its root bone about X until the tip is no
lower than the feet), **apply the pose as the rest pose** (your existing `pose_as_rest` path, so the
bind pose and the accessor bounds match), then ground on the feet. Doing it as a generic rule ("a tail/hair chain whose tip is below
the lowest foot bone gets swung back") should catch any future cases. `assets:validate` now warns
`feet-off-ground` when the lowest foot bone is above 25% of the height.

### 7c. Decidueye faces backwards

Beak (z −0.26…−0.14), eyes (z −0.21) and the chest ivy (z −0.27…−0.15) are all on the −Z side, and the
hood drapes over +Z; the "front" tile shows its back (`eyes-back` warning). `ROT_Y = {"decidueye": 180}`
in `tools/build_jobs.py` probably double-flips it now that v3 orients sources natively. Zoroark's
head is toward +Z, so its entry looks right; re-check it after 7b.

### 7d. Rig map for every species (lowest priority)

Species without clips (today all of them, see Task 9a) are animated procedurally: idle breathing,
head look-at, tail sway, leg gait, wing flap. That needs `rig-map.json` for all 155, not just the
mounts. Please run `build_rigmap.py` over every job with the same schema, plus:

- `armL` / `armR`: arms, or the front legs of quadrupeds (`legL`/`legR` stay the hind legs).
- `gait`: one of `"biped"`, `"quadruped"`, `"serpent"`, `"float"`, `"fly"`, `"hop"`. Your best guess
  is fine; the game uses it to pick the procedural walk.
- Leave out any role a species doesn't have.

`assets:validate` already checks that every bone named in the rig map exists in the model
(`rig-map` error).

## Task 8 (Devin): trainer fixes

From Claude's review of 92880b0: render audit (`npm run assets:audit -- trainers --pairs`), plus
skeleton, draw-call, triangle and texture counts per file.

### 8a. Clips (blocker): use Mesh2Motion, not KayKit

> **Decided 2026-12-08: see [`docs/ANIMATION_PLAN.md`](ANIMATION_PLAN.md), section 2.** Trainers use
> the CC0 **Mesh2Motion** human library (about 280 clips, T-pose, Unreal-mannequin bone names). It
> covers roll, freefall, glide, three-point landing, rope hang, ride, ball throw, eat, chest open,
> swim and more, which KayKit lacks. Don't restore the KayKit rigs.

The 20 trainers use four skeletons, but 17 of them share two closely related Game Freak rigs:

| Family | Trainers | Core bones (no `_NN` suffix) |
|---|---|---|
| **Masters** | ash, elesa, hau, hex-maniac, hilbert, hilda, iris, james, korrina, lyra, red-masters, rosa, serena | `Origin Hips Spine0 Spine1 Neck Head`, `L/R Shoulder Arm ForeArm Hand`, `L/R Thigh Leg Foot Toe` |
| **SwSh-style** (Sketchfab) | bea, brock, may, tierno | `Origin Waist Spine1 Spine2 Spine3 Neck Head Hips`, arms as Masters (may/tierno: `LArmA`+`LArmB` instead of `LArm`), legs as Masters |
| Smash | red, leaf | dropped (8c) |
| Pokémon GO | willow | NPC, own rig (8c) |

Steps:

1. Get the clips from https://github.com/Mesh2Motion/mesh2motion-app
   (`static/assets/human/animations/*.glb` + `skeleton.glb`). Watch `freefall`, `glide` and
   `mount-idle` first (they should be belly-down, arms-out and astride).
2. **Strip the Sketchfab wrappers:** remove the `_NN` suffixes from bone names and drop the
   `GLTF_created_0_rootJoint` / `tr0012_00`-style wrapper nodes, so all four SwSh models have
   identical joint names.
3. Retarget with the free Blender **Retarget** extension (Unreal preset). Use the bone map in
   ANIMATION_PLAN section 2: `pelvis→Hips` (SwSh: `Waist`), `spine_01→Spine0`, `spine_03→Spine1`,
   `clavicle→LShoulder`, `upperarm→LArm`, `lowerarm→LForeArm`, `hand→LHand`, `thigh→LThigh`,
   `calf→LLeg`, `foot→LFoot`, `ball→LToe`, fingers → `LFingerA–E`.
4. Bake onto one representative per family (ash, bea). Keep the clips **in place** (use the
   non-`-rm` variants and strip forward root drift). **Rename each clip to the action names** in
   the ANIMATION_PLAN table (`idle`, `run`, `roll`, `freefall`, `throw`…).
5. Export clip-only GLBs (armature + actions, no mesh):
   `public/assets/models/trainers/rigs/clips-masters.glb` and `clips-swsh.glb`.
6. Gaps (`ride_fly`, `aim`, `mount`, `dismount`, `use_item`, `hit_back`): hand-key the two poses
   (`ride_fly`, `aim`). The motions can wait for Polish, or come from Rokoko Create (free, 5 FBX a
   month).
7. **Check:** play run, roll, throw and glide on ash and bea in Blender (or ping Claude for clip
   previews in the audit). The feet shouldn't slide and the arms shouldn't clip the body.

### 8b. Korrina and Willow are upside down

Head at the bottom, feet at the top (the trainer contact sheet shows it clearly). The commit notes
say brock needs −90° on X and "the rest +90°". These two most likely need −90° as well
(`TR_ROT_X` in `tools/build_jobs.py`). Afterwards check that they face +Z.

### 8c. The three off-family rigs

| Model | Problem | Suggestion |
|---|---|---|
| trainer-red (Smash) | 23k tris, 36 draw calls, 5 textures; unique rig; duplicate of `trainer-red-masters` | Drop it; red-masters covers Red |
| trainer-leaf (Smash) | 22k tris, 40 draw calls, 6 textures; unique rig | Replace with a Masters EX Leaf rip if one exists, otherwise drop it for now |
| trainer-willow (GO) | Unity humanoid rig (a third clip library); upside down (8b) | Keep it out of the playable pool; could be a lobby/tutorial NPC later |

That leaves **17 playable trainers on two skeletons**.

**Decided by Steve (2026-12-08):** drop trainer-red (Smash) and trainer-leaf (Smash). Keep
trainer-willow as a non-playable NPC (lobby/tutorial professor): move it to
`public/assets/models/npcs/willow.glb` once 8b is fixed. It needs only an idle and a wave, and
those can come later.

### 8d. Draw calls

Most Masters models have 2 materials but 4–13 primitives; bea has 18 primitives. With 24 players
on screen, that's 100–300 draws for trainers alone. Before export, **join each trainer's mesh
objects into one mesh** (they share one armature). That leaves one primitive per material: 2 draws
for Masters, up to 4 for the SwSh ones. Keep shape keys if a model has them.

### 8e. Credits for the Sketchfab models

`tools/fetch_sketchfab.py` records the five model UIDs, but not the author or licence. Please add
the URL (`https://sketchfab.com/3d-models/<uid>`), author and licence for may, bea, tierno, brock and
willow to `MANUAL_DOWNLOADS.md`; CC-BY needs an in-game credit. Claude tried the Sketchfab API from
the cloud box, but the network blocks it.

### 8f. Optional

- An `extras.markers.handslot` on `RHand` (same format as Pokémon markers, Task 7a), placed in the
  palm where a Poké Ball sits. Otherwise the game attaches the ball to `RHand` with an offset.
- Commit as `[devin→claude] …` and update the status board.

## Task 9 (Devin): Pokémon clips

> **Status (2026-12-09): pilot committed, STOPPED for review.**
>
> Both pilot species were exported **fresh** from the game files (Violet v4.0.0
> `pokemon/data/pm0025`, `pm0006`) — the clip skeleton matches today's bone names, but
> fresh export was the cleaner path since clips key absolute bone translations.
> Pokédex height is a root/object scale (not applied to the armature).
>
> Pipeline: `tools/extract_game_clips.py` (Blender 5.0 + ChicoEevee importer, headless,
> jobs-json driven) → `tools/graft_textures.mjs` (copies today's base-color textures by
> material name, strips `KHR_texture_transform` + emissive/extras junk) →
> `gltf-transform optimize` → `assets:fix` → manifest/validate/audit.
>
> Clip map (action ← source `.tranm`), 15 each:
> `idle=defaultwait01_loop`, `idle_battle=battlewait01_loop` (pikachu: `defaultidle01` —
> no battlewait in its bank), `walk=walk01_loop`, `run=run01_loop`, `attack=attack01`,
> `attack_range=rangeattack01`, `roar=roar01`, `hit=damage01`, `faint=down01_start`,
> `stun=stun01_start`, `sleep=sleep01_start`, `notice=notice01`, `eat=eat01_start`,
> `happy=glad01`, `jump=jump01`. `origin` XZ root motion stripped, vertical kept.
> Charizard carries `scene.extras.markers.saddle` (bone `spine_02`, ray-cast onto the
> back surface).
>
> **Known WARNs for review:**
> - `feet-off-ground` on both — we ground on idle frame 1 per contract, but the
>   validator measures the **rest pose**, whose foot bones sit high. Decide: keep
>   contract grounding, or also lower the rest pose.
> - `not-grounded` −0.029 on charizard — the idle pose dips slightly below 0.
>
> trpfs/trpfd extraction: a .NET harness driving Trinity's `GFTool.Core.dll` (needs
> `oo2core_8_win64.dll` next to it — never commit). Extracted 2,681 files under
> `raw-assets/romfs/` (gitignored). *(Claude: the PC paths that were here now belong in
> `tools/local_paths.json`, per the STEP 0 rule; see 9g.)*

### Claude's review of the pilot (2026-12-09): not accepted yet, one blocker

**Good:**
- The fresh-export route is right.
- The texture graft looks like today's models.
- Both face +Z.
- The Pokédex scale is a root scale, never applied.
- LOD copies are gone.
- The saddle arrives through scene extras and `assets:fix` builds it.
- The scripts are committed, and you stopped for review.

**The blocker:** the clips hold no motion. Every grounding/scale WARN above follows from it.

**9a. Clips hold no motion (blocker).** On both files, every clip writes 2 STEP keys per bone, and
both keys are the rest pose.
- Run `npm run assets:clips -- public/assets/models/pokemon/charizard.glb` to see it: 15 of 15
  clips are STILL, 0 of 381 channels move.
- The audit (`npm run assets:audit -- --only charizard --anim all --at 0.3`) shows every clip
  identical to the bind pose.
- **The 8 "bonus" species are the same**: machamp, metagross, tinkaton, ceruledge, butterfree,
  golem, rhydon and alakazam. Their clips never had motion either. Claude counted them in the
  Task 4 review without checking that they move, so that row of the board was wrong.
- The validator now flags all 10 as `static-clips` ERRORs.

Find where the motion is lost:
1. **In Blender**, after `import_clips()` and before export, check that an action moves the armature:
   ```python
   act = bpy.data.actions["walk"]; ad = arm.animation_data; ad.action = act
   if getattr(act, "slots", None): ad.action_slot = act.slots[0]      # Blender 4.4+/5.0 slotted actions
   pose = lambda: [pb.matrix.copy() for pb in arm.pose.bones]
   s = bpy.context.scene; f0, f1 = act.frame_range
   s.frame_set(int(f0)); a = pose(); s.frame_set(int((f0 + f1) / 2)); b = pose()
   moved = sum((m.translation - n.translation).length > 1e-4 or
               m.to_quaternion().rotation_difference(n.to_quaternion()).angle > 1e-3 for m, n in zip(a, b))
   print(act.name, "bones moved:", moved, "fcurves:", len(fcurves_of(act)))
   ```
2. **Nothing moves in Blender:** the importer didn't key this armature.
   - Make the armature selected and active before `import_scene.gfbanm`.
   - Check that the fcurves' `pose.bones["…"]` names exist and have more than 2 keys.
   - Assign the action's slot.
3. **It moves in Blender but not in the GLB:** it's the export.
   - Each action already sits on its own NLA track, so export with
     `export_animation_mode='NLA_TRACKS'`.
   - Give every strip its slot (`strip.action_slot = act.slots[0]`).
   - Run `npm run assets:clips -- staging/gameclips/<name>.glb` right after the Blender export, and
     again after `optimize`.
4. **Gate:** the batch fails any species where `assets:clips` exits 1.
5. **After the pilot works:** the 8 bonus species are covered by Job A step 4 (look for them in
   Violet/Scarlet/LA/Z-A). Any that stay on their old source get re-exported with the same fix.

**9b. Ground, centre AND scale on idle frame 1.**
- `run()` measures the height in REST (`rest-pose body height -> root scale`).
- The SV bind pose stands on the tail with the body lifted (see the audit), so the height, ground
  and centre all came from that pose.
- Measure all three on idle frame 1 once `idle` moves.
- Expected result: the `origin` bone near y=0 and the feet on the ground.
- The validator and the audit now measure models that have a moving `idle` at idle frame 0. The
  `feet-off-ground` and `not-grounded` WARNs should clear by themselves.

**9c. Saddle in the idle pose.** `assets:fix` expects the marker position in REST model space.
Ray-cast the back in idle frame 1, then convert:
```python
pb = arm.pose.bones[b]                                   # scene at idle frame 1
M_idle = arm.matrix_world @ pb.matrix
M_rest = arm.matrix_world @ arm.data.bones[b].matrix_local
P_rest = M_rest @ M_idle.inverted() @ P_idle             # P_idle = hit point on the posed back
```
Write `P_rest` (in glTF axes) to `extras.markers.saddle.position`. The marker then sits on the back
whenever idle plays.

**9d. Keep the flame's material.**
- `graft_textures.mjs` rewrites every material the same way, so Charizard's `fire` came out
  identical to `l_eye`, and `optimize` merged them. The flame now uses the eye material.
- `COLOR_0` is gone, and the game reads that red mask for flames.
- Leave effect materials and meshes alone (the same name rule as `is_eff_mesh`): keep their
  material, texture, BLEND and `COLOR_0`.
- Check: a `fire` material exists, and the fire mesh uses it.

**9e. Clip picks.**
- **`jump`:** it is `jumpup01_start`, which is 0.10 s (3 frames), and `jump` isn't in our
  vocabulary. Drop it, or join start + loop + end into one clip if the bank has them.
- **Charizard is a mount:** use the free slot or slots for the flight actions `takeoff`, `fly`,
  `glide`, `hover` and `land` (ANIMATION_PLAN section 1) where its bank has them. Flyers may go up
  to 20 clips.
- **Bank names:** commit the bank's clip *names* (text only, no game data) per pilot species, e.g.
  `tools/gameclips_banks/pm0006.txt`, so Claude can check the mapping.
- **Doc vs jobs mismatch:** the board and commit say `stun/sleep/eat = *_start` and
  `jump = jump01`, but `gameclips_jobs.json` uses the `*_loop` clips (those are right) and
  `jumpup01_start`. Make the record match the jobs file.
- **`buff`:** no clip needed. The game falls back to `roar`.

**9f. File size.**
- 583 KB and 759 KB, of which about 600 KB is JSON: 15 clips × 381 two-key channels, including
  constant scale tracks.
- Export only the channels that move: Blender's *Optimize Animation Size* on, and *Force keeping
  channels for bones* off.
- Report the sizes with the real clips. Claude will compare Draco and meshopt on them (meshopt also
  compresses keyframes).

**9g. Paths (STEP 0 rule).**
- `extract_game_clips.py` hard-codes `C:\Users\steve\AppData\…\scripts\modules`.
- `gameclips_jobs.json` uses `D:/poke_rips/...` folders.
- Move both into `tools/local_paths.json` (e.g. `blender_modules`, `sv_extract_root`), and make the
  job folders relative to the extract root.
- The extracted folder names look like flattened file paths
  (`pokemondatapm0025pm0025_00_00…damage01.traef`). If the extractor can write real paths from the
  hash list (`pokemon/data/pm0025/…`), the 120-species job builder can find each pack by its
  `pmXXXX` id.

**9h. Branch.** This commit went to `main` while PR #1 is still open. Claude merged `main` into
`claude/bold-noether-a4pfp9`, so nothing is lost. Until Steve merges PR #1, push to that branch
(STEP 0).

**9i. (Low) Eyes.** SV eyes render plain white, in today's models and in the new ones, because the
eye material has no texture. If the SV eye texture is easy to carry over in the batch, do.

**Re-submit:** the same two pilots, with 9a–9g done. It's accepted when:
- `npm run assets:clips` shows every clip moving;
- `npm run assets:validate` has no `static-clips` error and no grounding warning on them;
- `npm run assets:audit -- --only pikachu,charizard --anim all --at 0.3 --pairs` and
  `-- --anim walk --frames 4` look right.

Full plan in [`docs/ANIMATION_PLAN.md`](ANIMATION_PLAN.md), section 3. Short version:

- **Tier 1: go.** Steve's own games, his own keys: Scarlet/Violet (base + v4.0.0 + DLC), Legends: Arceus,
  Legends: Z-A. **Never commit game files, RomFS, keys, `oo2core_*.dll` or extracted raw assets**:
  everything raw stays in `raw-assets/` (gitignored). Only the final GLBs, tool scripts and docs are committed.
  1. Unpack with gftool, then import `.trmdl` + `.tranm` with ChicoEevee's Blender importer.
  2. **Pilot on pikachu and charizard.** Try the clips on today's GLBs first. If they don't bind
     cleanly (we bake the Pokédex scale into the bones), re-export those species fresh with the
     scale kept as a root/object scale.
  Use **Violet** (+ v4.0.0 + DLC) first and Scarlet only for a species Violet lacks; then
  Legends: Arceus and Z-A for missing species. Hisuian forms and Megas go into a raw library
  (not committed) until the design calls for them.
  3. Keep ≤ 15 clips each, renamed to the action names (`idle`, `walk`, `run`, `attack`,
     `attack_range`, `buff`, `hit`, `faint`, `stun`, `sleep`, `notice`, `eat`, `happy`, `roar`),
     in place.
  4. Ground on the first frame of `idle`.
  5. Then batch all 120 SV species. Check SV DLC, Legends: Arceus and Z-A for the SMD, Sword/Shield
     and Absol species.
- **Tier 2 for everything else** (or for all species if there's no dump): retarget the CC0
  Mesh2Motion animal/monster sets (`human`, `kaiju`, `fox`, `horse`, `bird`, `dragon`, `snake`,
  `shark`, `spider`) per body plan. Build the chain map from `rig-map.json` (Task 7d; add a
  `gait`/body-plan field).
- **The 8 species with "bonus" clips:** those clips hold no motion (Task 9a). Replace them from the
  game sources (Job A step 4) or re-export them with the fix, then rename to the action names.
- **Check:** the contact sheet with clips playing (Claude will add an `--anim idle` option to the
  audit), plus a few close-ups per body plan.

## Task 10 (Devin): more trainers from Sun and BDSP

Goal: enough distinct trainers for 23 bots. The named Masters characters stay the player picks;
trainer classes make good bot skins.

- **Sources** (Steve's own copies):
  - **Pokémon Sun (3DS):** the battle trainer models. Export with animations via SPICA
    (github.com/gdkchan/SPICA, revived Oct 2026) or Ohana3DS. Their skeleton is very likely the
    same 3DS-era Game Freak family as bea/may/tierno (`Origin Waist Spine1–3 … LArm …`); confirm it.
  - **Brilliant Diamond / Shining Pearl (Unity):** the full-scale *battle* trainer models, not the
    chibi overworld ones. Export with AssetStudio (AssetStudioMod fork) to FBX with animations.
    This is a new skeleton family, so it needs a third clip library (`clips-bdsp.glb`).
- **Contract:** the trainer contract (Task 6) applies:
  - Y-up, facing +Z, feet at 0, 1.55–1.80 m.
  - ≤ 12k tris, meshes joined to one per material (≤ 2–3 draws), textures ≤ 1024.
  - Name files `trainer-<class-or-name>.glb`; if a name already exists, use `trainer-cynthia-bdsp.glb`, etc.
- **Keep the source battle clips in raw-assets/** and list them per family in the commit body.
  Their ball throws, idles and victory poses may replace Mesh2Motion's for those actions.
- **Pilot:** 2 Sun trainers + 2 BDSP trainers, then stop for Claude's review (skeleton family,
  look next to the Masters trainers, texture resolution).

## Notes for game code (later, not Devin's job)

- **Animation by action name:** the game asks for `run`, `throw`, `faint` and so on, and never for
  source clip names. A species missing an action falls back to the procedural layer. See
  `docs/ANIMATION_PLAN.md`.

- **Trainer texture memory:** each Masters trainer has two 1024² textures (~11 MB each as RGBA with
  mips). Use KTX2 plus the 512 tier on phones, and cap the distinct trainer models loaded per match
  (bots reuse a few skins).

- **Procedural animation:** species without moving clips (all 155 until Task 9 lands). Animate from the rest pose using
  `rig-map.json` chains. Clips, where present, override.
- **Mount markers:** `getObjectByName('saddle')` / `('carry')`; Y up and facing +Z in the rest pose,
  parented to a bone so they follow the animation.

- **Trainer clips:** play the shared Mesh2Motion clip libraries rotation-only, keeping position
  tracks only on the root/hips bone. Map clips to actions as in `docs/ANIMATION_PLAN.md` section 2.

- **Hide props by default:** meshes listed in `scene.extras.props`.
- **Flames:** use an additive/emissive material that reads the `COLOR_0` red mask. Applies to the fire
  meshes on blaziken, chimchar, monferno, infernape, cinderace, magmar, moltres and the Charmander line.
- **Cinderace:** the `fireball*` mesh at its feet is hidden by default.
- **Gastly / Haunter gas:** wants a fresnel + noise "ghost gas" shader instead of the interim tint.
- **Lugia ferry (drop bus):** no asset work; the game scales Lugia up. The Corviknight taxi cab prop is a later request.
