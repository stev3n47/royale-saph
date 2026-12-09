# Animation plan

Decided 2026-12-08, after research on trainer clip libraries, Pokémon game-file animations and
AI/procedural creature animation. Replaces the earlier "retarget KayKit" plan.

**In one line:** trainers get the CC0 **Mesh2Motion** human library (retargeted once in Blender).
Pokémon get their **real game clips** where we can extract them. Species without them get
**Mesh2Motion body-plan clips** retargeted through the rig map. The game adds light procedural
layers on top.

## 1. What the game needs

The game code asks for **actions**, never source clip names. Each model's clips are renamed to
these action names on export, so the game doesn't care where a clip came from.

### Trainers

| Group | Actions | When |
|---|---|---|
| Locomotion | `idle`, `walk`, `run`, `sprint`, `strafe_l`, `strafe_r`, `walk_back`, `crouch_idle`, `crouch_walk` | MVP |
| Evade | `roll`, `dodge_l`, `dodge_r`, `dodge_back`, `jump_start`, `jump_air`, `jump_land` | MVP |
| Drop and air | `freefall`, `glide`, `land_hard`, `hang` (carried by Pidgeotto/Corviknight) | MVP, `hang` Polish |
| Mounts | `ride` (astride), `ride_fly` (lean forward), `mount`, `dismount` | MVP `ride`, rest Polish |
| Balls and commands | `aim`, `throw`, `throw_under` (send-out), `command` (point; also recall) | MVP |
| Items | `eat_quick` (berry), `eat_long` (sandwich ~3 s), `use_item` (potion/revive on a Pokémon), `pick_up`, `open_chest`, `interact` | MVP |
| Damage and status | `hit_front`, `hit_back`, `knockdown`, `get_up`, `ko`, `dizzy`, `frozen` | MVP `hit_front`/`ko`, rest Polish |
| Water | `swim`, `swim_idle` | When swimmable water is decided |
| Social | `wave`, `cheer`, `victory`, `emote_dance`, `emote_taunt`, `idle_lobby` | Polish |

### Pokémon (per species, by body plan)

| Group | Actions | Procedural fallback OK? |
|---|---|---|
| Base | `idle`, `walk`, `run` | `idle` yes; gaits look far better as real clips |
| Combat | `attack` (physical), `attack_range` (special), `buff` (roar/status), `hit`, `faint` | `hit`/`faint` yes; attacks want clips |
| Status (crowd control) | `stun` (paralysis/freeze), `sleep` | yes |
| Wild AI | `notice` ("!"), `eat`, `happy` | yes |
| Flyers | `takeoff`, `fly`, `glide`, `hover`, `land` | `fly`/`glide`/`hover` yes |
| Swimmers | `swim` | yes (wave along the spine) |
| Alphas / legendaries | `roar` | wants a clip |
| Floaters | `idle` as a float bob | yes |

Budget: **≤ 15 clips per Pokémon**, resampled and quantised with gltf-transform. Trainer clips
live in shared clip-only GLBs, not inside each model.

## 2. Trainers: Mesh2Motion human library

- **Source:** https://github.com/Mesh2Motion/mesh2motion-app, `static/assets/human/animations/*.glb`
  (one clip per file) plus `skeleton.glb`. The art is **CC0** (`LICENSE-CC0.MD`: "All 3d models,
  blend files, rigs, animations"). Claude checked the repo on 2026-12-08; last commit 2026-11-29.
- **Why not KayKit:**
  - It has no roll, skydive, glide, hang or swim.
  - Its chibi proportions sit badly on realistic trainers.
  - Mesh2Motion is also CC0, has about 280 clips, and rests in a **T-pose like our trainers**.
- **Skeleton:** Unreal-mannequin names: `root pelvis spine_01 spine_02 spine_03 neck_01 head`,
  `clavicle/upperarm/lowerarm/hand_l/r` (+ 5 fingers), `thigh/calf/foot/ball_l/r`.

### Action → Mesh2Motion clip

| Action | Clip | Action | Clip |
|---|---|---|---|
| `idle` / `idle_lobby` | `idle-a` / `idle-subtle` | `throw` | `throw-ball` (alt `overhandthrow`) |
| `walk` / `run` / `sprint` | `walk` / `jog` / `sprint` | `throw_under` | `grenade-throw` if it's underhand, else gap |
| `strafe_l` / `strafe_r` / `walk_back` | `strafe-left` / `strafe-right` / `walk-backwards` | `command` | `spell-simple-shoot` |
| `crouch_idle` / `crouch_walk` | `crouch-idle` / `crouch-walk` | `eat_quick` / `eat_long` | `consume` / `consume-powerup` |
| `roll` | `roll` (in-place; not `roll-rm`) | `pick_up` / `open_chest` / `interact` | `pick-up` / `chest-open` / `interact` |
| `dodge_l` / `dodge_r` / `dodge_back` | `dodge-left` / `dodge-right` / `dodge-back` | `hit_front` | `hit-chest` |
| `jump_start` / `jump_air` / `jump_land` | `jump-start` / `jump-air` / `jump-land` | `knockdown` / `get_up` | `hit-knockback` / `laytoidle` |
| `freefall` / `glide` | `freefall` / `glide` | `ko` | `death-a` |
| `land_hard` | `land-three-point` | `dizzy` / `frozen` | `dizzy` / `shiver` |
| `hang` | `rope-hang` | `swim` / `swim_idle` | `swim-fwd` / `swim-idle` |
| `ride` | `mount-idle` | `wave` / `cheer` / `victory` | `greeting` / `cheer-two-arms` / `victory` |
| | | `emote_dance` / `emote_taunt` | `dance-simple` / `insult` |

Look at `freefall`, `glide` and `mount-idle` before baking. We haven't watched them yet: the
freefall should be belly-down, the glide arms-out, and the ride astride.

**Gaps:** `ride_fly`, `mount`, `dismount`, `aim`, `use_item`, `hit_back`, and maybe `throw_under`.
- **Poses** (`ride_fly` lean, `aim` ball raised): hand-key them in Blender; they're one or two keys each.
- **Short motions** (`mount`, `dismount`, `use_item` spray, `hit_back`): hand-key them, or use
  Rokoko Create (text-to-motion; free plan, 5 FBX exports a month, output usable commercially).
- **Optional, for nicer pointing and waving:** the Bandai Namco Research motion dataset ("guide",
  "bye" styles). It's CC BY-NC 4.0, so it's fine for this non-commercial game but needs a credit line.

### Retargeting (Devin, Blender 5.0)

- Use the free **"Retarget"** extension (extensions.blender.org/add-ons/retarget, GPL, Blender
  5.0+, has an Unreal preset and batch "include similar actions"). Fallback: Auto-Rig Pro Remap
  ($25–50) if bone-roll differences fight the free tool.
- Bake once per **skeleton family** onto one representative (ash for Masters, bea for SwSh-style).
  Export clip-only GLBs, renamed to the action names above:
  `public/assets/models/trainers/rigs/clips-masters.glb` and `clips-swsh.glb`.
- **Clips stay in place.** Strip forward root motion; vertical hip bob stays. Always use the
  in-place variant (no `-rm` suffix).
- **Don't retarget at runtime:** three.js `SkeletonUtils.retargetClip` fails silently on name
  mismatches and twists limbs without per-bone rest offsets.

Bone map (Mesh2Motion → Masters / SwSh-style; `.l` side shown, `_r`/`R…` likewise). Unlisted
bones stay at rest:

| Mesh2Motion | Masters | SwSh-style (bea, brock, may, tierno) |
|---|---|---|
| `root` | `Origin` | `Origin` |
| `pelvis` | `Hips` | `Waist` (parent of `Spine1` and `Hips`; leave that `Hips` at rest) |
| `spine_01` / `spine_02` / `spine_03` | `Spine0` / – / `Spine1` | `Spine1` / `Spine2` / `Spine3` |
| `neck_01` / `head` | `Neck` / `Head` | `Neck` / `Head` |
| `clavicle_l` / `upperarm_l` / `lowerarm_l` / `hand_l` | `LShoulder` / `LArm` / `LForeArm` / `LHand` | same (may/tierno: `LArmA` for `LArm`) |
| `thumb/index/middle/ring/pinky_0[1-3]_l` | `LFingerA/B/C/D/E 0–2` (check the order on one hand) | same, if present |
| `thigh_l` / `calf_l` / `foot_l` / `ball_l` | `LThigh` / `LLeg` / `LFoot` / `LToe` | same |

## 3. Pokémon

Three tiers, best first. Every species ends up with the same action names.

### Tier 1: real game clips (the 120 Scarlet/Violet species, and more if possible)

Every SV species ships with a full clip set: a median of 49 per species, all on the same bone names
our SV rips already use. Current community tools import them:

- **Input:** a RomFS dump of **Steve's own** copy of Scarlet/Violet (`data.trpfd`/`data.trpfs`, plus
  update/DLC). Optionally the same for Legends: Arceus and Legends: Z-A.
- **Unpack:** gftool / Trinity File Explorer (github.com/pkZukan/gftool, Windows, needs
  `oo2core_8_win64.dll` and the PokeDocs hash list).
- **Import:** ChicoEevee's Pokémon Switch V2 importer for Blender 4.x/5.x
  (github.com/ChicoEevee/Pokemon-Switch-V2-Model-Importer-Blender): `.trmdl`, then several
  `.tranm` at once ("push to NLA", "Ignore Origin Location"). Gen 9 internal IDs (pm0xxx–pm1134)
  differ from the National Dex, so map them with PKHeX's species table.
- **Re-export the SV species fresh**, mesh and clips together, rather than forcing clips onto
  today's GLBs. The pipeline bakes the Pokédex scale into the bones, but clips key absolute bone
  translations, so they only line up if the scale stays as a **root/object scale** instead. Do the
  pilot below first, though: if clips bind cleanly to the existing rips, that's less work.
- **Ground and measure on the first frame of `idle`**, not the rest pose. With a real idle, the
  rest-pose problems from Task 7b (tails and manes hanging below the feet) stop mattering for these
  species.

Action → SV clip (pick up to ~15):

| Action | SV clip | Action | SV clip |
|---|---|---|---|
| `idle` | `defaultwait01_loop` (`battlewait01_loop` when in combat) | `faint` | `down01_start` (+ `_loop`) |
| `walk` / `run` | `walk01_loop` / `run01_loop` | `stun` | `stun01_*` |
| `attack` | `attack01` | `sleep` | `sleep01_*` |
| `attack_range` | `rangeattack01` (or `rangeattack02_start/loop/end` for beams) | `notice` / `happy` / `eat` | `notice01` / `glad01` / `eat01_*` |
| `buff` / `roar` | `roar01` | `takeoff` / `land` | jump up/down + `land02` where present |
| `hit` | `damage01` | | |

- **Flyers:** SV has no separate "fly" clip. Check whether a flyer's wait/walk clips are
  airborne. If not, `fly`/`glide`/`hover` come from Tier 2 (bird/dragon) or the procedural flap.
- **Root motion:** some clips move `origin`. Strip it so every clip plays in place.
- **Eye/mouth overlay clips** (8000-range) and effect loops (8200-range) are optional extras for later.

**Other species from the same tools:** before falling back to Tier 2, check whether the 24 SMD, 2
Sword/Shield and Absol (UNITE) species exist in SV (including DLC), Legends: Arceus or Legends: Z-A.
Those use the same importer and give clips plus a model that matches the SV look. (Z-A also has
real-time-combat clips such as `attack01_start/loop/end`.)

**The 8 species that "ship clips"** (alakazam, butterfree, ceruledge, golem, machamp, metagross,
rhydon, tinkaton) **don't really**: their clips hold no motion (found 2026-12-09, the same export bug
as the first Tier 1 pilot). They get real clips from the game sources, or a fixed re-export, and
then their clips are renamed to the action names.

### Tier 2: Mesh2Motion body-plan clips (no game files needed)

The same CC0 repo has animal and monster sets on generic skeletons. Retarget them per species with
a chain map generated from `rig-map.json` (Task 7d). They cover whatever Tier 1 can't, and **all**
species if no game dump is available.

| Body plan | Mesh2Motion set | Clips | Example species |
|---|---|---|---|
| Humanoid | `human` | the trainer library | lucario, gardevoir, blaziken, infernape, mewtwo, cinderace, greninja, scizor |
| Biped monster | `kaiju` | idle, walk, attack, tail-attack, roar, hit, death, swim | tyranitar, garchomp, typhlosion, blastoise, charizard (on foot), haxorus |
| Small quadruped | `fox` | idle, idle-alert, walk, trot, run, jump, sneak, sleep, sit, bite, bark, howl, death, fall, swim, shake-off | eevee line, growlithe, houndour, shinx line, absol, zorua, riolu (on all fours) |
| Big quadruped | `horse` | idle, walk, trot, run, rear, kick, headbutt, eating, sleep, death, turn | arcanine, rhyhorn, torterra, ground mounts |
| Bird | `bird` | idle, walk, hop, take-off, flap, glide, land, death | pidgey line, rookidee line, fletchling line, swablu/altaria, legendary birds |
| Dragon / winged | `dragon` | idle, walk, take-off, fly-flap, fly-glide, land, roar, attack, fire-breath, hurt, death | charizard (flying), dragonite, salamence, noivern, lugia |
| Serpent | `snake` | idle, sidewinding, coiled, bite, hit, death | dratini, dragonair, (rayquaza on the ground) |
| Fish | `shark` | idle, swim-horizontal, swim-vertical, bite, hit, dead-floating | magikarp, gyarados, feebas |
| Bug / many legs | `spider` | idle, walk, attack, bite, jump, threat-display, hit, death | galvantula, joltik |

Quality varies with how close the proportions are. Check every species on the audit sheet, and
let Tier 3 cover anything that looks wrong.

### Tier 3: procedural (game code, not Devin)

These run on top of the clips, or instead of them:
- breathing as an additive layer;
- clamped head look-at;
- spring chains for tails, ears and antennae;
- hover bob for floaters (gastly, haunter, duskull, beldum, metang);
- procedural wing flap/glide from the rig map;
- an extra wobble on `hit`, and a fallback `faint` topple.

These layers run only on creatures near the camera. Mixers run at 30 Hz near the camera and
10–15 Hz far away, and pause off-screen.

### Optional later: hand polish

**Cascadeur** (Indie about $8–19/month; glTF export; quadruped AutoPosing and creature IK in
2026.3) can polish the ~15 mounts' gaits and a few headline species if Tier 1/2 look stiff. Not
needed for the MVP.

## 4. Rejected

| Option | Why not |
|---|---|
| KayKit | No roll, skydive, glide, hang or swim; chibi proportions |
| Mixamo | Its terms bar redistributing raw animation files, and clip GLBs served to browsers are exactly that |
| ActorCore, Synty, Unity/Fab store packs | Licences require that players can't extract the raw assets; plain GLB on the web fails that |
| Meshy, Tripo, Anything World | They re-rig the model (throwing away our skeletons and skin weights), have thin non-humanoid preset lists, and uploading rips likely breaks their terms |
| Runtime retargeting in three.js | Unreliable (see section 2); bake offline instead |
| Public "animated Pokémon" GLB repos | Idle only, or wrong skeletons |

## 5. Credits

- **Mesh2Motion:** CC0, no credit required. Add one anyway in the credits screen.
- **Bandai Namco Research motion dataset**, if used: CC BY-NC 4.0, credit required.
- **Rokoko Create** output, if used: record which clips came from it.
- **Game rips** (models and clips): fan-game use, the same as the existing models.

## 6. Game-file dump: decided (Steve, 2026-12-09)

**Yes.** Steve owns the games and uses his own keys. Tier 1 is go, in this order:
1. Violet + v4.0.0 + DLC.
2. Scarlet, only for species Violet lacks.
3. Legends: Arceus and Legends: Z-A.

Tier 2 covers whatever is still missing. Trainer battle models and clips also come from Pokémon Sun
and BDSP (ASSET_FIXES Task 10). Devin's working prompt is
[`prompts/devin-asset-extraction.md`](prompts/devin-asset-extraction.md).
