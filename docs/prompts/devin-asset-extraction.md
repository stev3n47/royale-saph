# Prompt for Devin: asset extraction (Tasks 8–10)

The prompt Steve pastes into a Devin session on his PC. Last updated 2026-12-09: STEP 0 added (Devin
sessions can start in a different folder), then the pilot review round (Job A step 2).

- **Where tasks are tracked:** the tasks themselves live in [`../ASSET_FIXES.md`](../ASSET_FIXES.md),
  which is the source of truth. If this prompt and the task board disagree, the board wins.
- **How to update it:** Claude updates this file when the tasks change. Copy everything inside the
  block below.

```text
You're working on royale-saph (3D Pokémon battle royale, three.js).

STEP 0: WORKSPACE (do this first; your session may have started in a different folder)
- The project lives in ONE checkout on this PC: C:\Users\steve\projects\royale-saph
  That folder holds raw-assets/, staging/ and the Blender tool chain, and the existing tools/*.py
  scripts hard-code it. Work ONLY there:
  - cd into it before every command (or use absolute paths), and run npm/git/blender from its root.
  - Do NOT clone the repo again or work in another folder or worktree; a second clone has no
    raw-assets/ and the scripts would write into the real one anyway.
  - If you can't access that folder from this session, STOP and tell me.
- Verify it: `git -C C:\Users\steve\projects\royale-saph remote get-url origin` should name
  stev3n47/royale-saph, and raw-assets\ should exist there.
- Run `git status`. If there are uncommitted changes from an earlier session, tell me and don't
  stash, reset or discard anything.
- Branch:
  - If PR #1 (https://github.com/stev3n47/royale-saph/pull/1) is merged: `git checkout main && git pull`.
  - Otherwise: `git fetch origin && git checkout claude/bold-noether-a4pfp9 && git pull`.
  Commit and push to that same branch.
- Machine-specific paths go in tools/local_paths.json (gitignored), e.g.
  {"repo": "...", "blender": "...", "keys": "...", "dumps": {"violet": "...", "violet_update": "...",
  "violet_dlc": "...", "scarlet": "...", "legends_arceus": "...", "legends_za": "...", "sun": "...",
  "bdsp": "..."}, "oo2core": "...", "collada2gltf": "..."}.
  Ask me for the dump and key locations and fill it in.
- Any NEW script computes paths from the repo root (Python: ROOT = Path(__file__).resolve().parents[1])
  and reads machine paths from tools/local_paths.json. Never add new C:\Users\... literals.
  When you touch an existing script, switch its hard-coded paths to the same scheme.

Then read: docs/ASSET_FIXES.md (status board, output contract, Tasks 6, 9, 10),
docs/ANIMATION_PLAN.md and tools/README.md.

You'll extract assets from my own copies of these games, using my own keys:
- Pokémon Violet + v4.0.0 update + Teal Mask / Indigo Disk DLC (Switch). This is the main
  Pokémon source.
- Pokémon Scarlet (Switch), only for species Violet doesn't have.
- Pokémon Legends: Arceus and Legends: Z-A (Switch): missing species, plus Hisuian forms and Megas.
- Pokémon Sun (3DS): battle trainer models.
- Pokémon Brilliant Diamond / Shining Pearl (Switch, Unity): battle trainer models.

HARD RULES
- Never commit or upload game files (NSP/XCI/3DS/CIA, RomFS, .trpfs/.trpfd, Unity bundles),
  keys, oo2core_*.dll, tools/local_paths.json or raw extracts. Everything raw lives under the
  checkout's raw-assets/ (gitignored; .gitignore also blocks keys and game images). Only commit
  final GLBs in public/assets/, tool scripts in tools/ and docs.
- Every new job starts with a PILOT. Commit it, then STOP and wait for Claude's review before
  batching.
- Commit subjects start with [devin→claude]; update the ASSET_FIXES status board in the same commit.

TOOLS (record versions in tools/README.md; put their paths in tools/local_paths.json)
- Switch: hactoolnet or NxFileViewer (RomFS with my keys).
- Scarlet/Violet, Legends: Arceus, Z-A:
  - gftool / Trinity File Explorer (github.com/pkZukan/gftool) + the PokeDocs hash list
    (github.com/pkZukan/PokeDocs) + oo2core_8_win64.dll (take it from a PC game install I own;
    never commit it).
  - ChicoEevee's Pokémon Switch V2 importer for Blender 5.0
    (github.com/ChicoEevee/Pokemon-Switch-V2-Model-Importer-Blender).
  - PKHeX's species table to map internal pm IDs to National Dex numbers.
- 3DS (Sun): a decrypted RomFS of my cartridge dump, then SPICA (github.com/gdkchan/SPICA) or
  Ohana3DS to open the GARCs and export DAE/FBX with animations.
- BDSP: AssetStudio (AssetStudioMod fork) on the RomFS Unity bundles, exporting FBX with
  animations.

JOB A: Pokémon clips (Task 9)
1. Extract into raw-assets/romfs/<game>/. Violet: base with the v4.0.0 update applied, plus the
   DLC. Unpack with gftool. Scarlet, LA and Z-A only when needed.
2. PILOT: pikachu (pm0025) and charizard (pm0006).
   a. Import the .trmdl and all of its .tranm clips into Blender.
   b. Try the clips on today's public/assets/models/pokemon/<name>.glb skeleton first (same bone
      names). Our pipeline baked the Pokédex scale into the bones and clips key absolute bone
      translations, so if they don't line up, export the species FRESH from the game files.
      Keep the Pokédex scale as an object/root scale and never apply it to the armature.
   c. Up to 15 clips, renamed to our action names (in place; strip XZ root motion on `origin`,
      keep vertical motion):
      idle=defaultwait01_loop, idle_battle=battlewait01_loop, walk=walk01_loop, run=run01_loop,
      attack=attack01, attack_range=rangeattack01 (or rangeattack02_start/loop/end),
      roar=roar01, hit=damage01, faint=down01_start (+down01_loop), stun=stun01_*,
      sleep=sleep01_*, notice=notice01, eat=eat01_*, happy=glad01, jump/land where present.
   d. Ground and centre on the FIRST FRAME OF idle: feet at y=0, origin XZ under the waist bone,
      height = Pokédex height (tools/heights.json) measured on body meshes.
   e. Output contract (ASSET_FIXES.md):
      - Y-up, facing +Z.
      - Move props in scene extras "props".
      - Charizard's saddle in scene extras "markers" (Task 7a format:
        {"saddle": {"bone": ..., "position": [x,y,z]}}), placed on the back surface.
      - One LOD.
      - Textures must look like today's.
      - Then `npx gltf-transform optimize --compress draco --texture-compress webp`, and check
        that every clip survives it.
   f. QA (from the repo root):
      - npm run assets:clips -- staging/gameclips/<name>.glb   (right after the Blender export,
        and again on the final file: every clip must say "ok", none "STILL")
      - npm run assets:fix && npm run assets:manifest && npm run assets:validate
      - npm run assets:audit -- --only pikachu,charizard --anim all --at 0.3 --pairs
      - npm run assets:audit -- --only pikachu,charizard --anim walk --frames 4
   g. Commit "[devin→claude] Task 9 pilot: pikachu + charizard with game clips". In the body:
      each file's size, its clip list (action ← source clip), and whether the existing skeleton or
      the fresh export was used. Push, then STOP for review.
   CURRENT ROUND (2026-12-09): the first pilot was not accepted: its clips hold no motion.
   Do ASSET_FIXES Task 9, items 9a-9g, then re-submit the same two pilots and STOP again.
3. AFTER REVIEW: BATCH all 120 species marked "SV" in tools/mon_sources.json.
   - A species whose clips don't move (npm run assets:clips exits 1) fails the batch.
   - Script it with the Blender CLI (tools/extract_game_clips.py + a jobs file; repo-relative
     paths, machine paths from local_paths.json).
   - Build Task 7a (saddle/carry markers for the 15 mounts) and Task 7d (rig-map.json for ALL
     species, plus armL/armR and a "gait" field) into this export.
   - Note whether each flyer's idle/walk clips are airborne.
4. OTHER SPECIES: look in Violet (incl. DLC), then Scarlet, then Legends: Arceus, then Z-A for:
   - SMD: abra beldum clefable clefairy dusclops duskull electabuzz feebas galvantula geodude
     graveler joltik kadabra lapras magmar metang milotic pidgeot pidgeotto pidgey rhyhorn
     togekiss togepi togetic
   - UNITE substitutes: absol ceruledge machamp metagross tinkaton
   - MDX: alakazam butterfree golem rhydon
   - SwSh: caterpie metapod
   Replace any found with the game version plus its clips (base forms, no costumes) and update
   tools/mon_sources.json. List the ones still missing; those go to Tier 2 (Mesh2Motion
   body-plan retarget, ANIMATION_PLAN section 3).
5. RAW LIBRARY (not committed): while the tools are set up, also export every other species,
   Hisuian form and Mega in Violet, LA and Z-A to raw-assets/library/<game>/, with clips. Do it
   with the same batch script. Write raw-assets/library/INDEX.md (species, form, game, clip
   count). Nothing from it enters the game until Steve and Claude pick it for the roster.

JOB B: trainer models for the bots (Task 10). Can run alongside Job A.
1. Pokémon Sun: battle trainer models for Ace Trainer, Veteran, Hiker, Youngster, Ranger,
   Team Skull grunts, Red, Blue and Cynthia. Export with SPICA/Ohana3DS with their animations.
2. BDSP: the full-scale BATTLE trainer models (not the chibi overworld ones): Lucas, Dawn,
   Cynthia, the Gym Leaders and the trainer classes. Export with AssetStudio with their animations.
3. Trainer contract (ASSET_FIXES Task 6):
   - Y-up, facing +Z, feet at y=0, 1.55–1.80 m.
   - ≤ 12k tris; join meshes to one per material (≤ 2–3 draw calls); textures ≤ 1024.
   - Files are public/assets/models/trainers/trainer-<class-or-name>.glb (e.g.
     trainer-ace-trainer-f.glb, trainer-cynthia-bdsp.glb).
4. Skeletons: report each source's bone names.
   - Sun trainers are probably the same 3DS-era family as bea/may/tierno (Origin, Waist,
     Spine1–3, LArm…). If so, clips-swsh.glb drives them.
   - BDSP is a new family and gets its own clip library (clips-bdsp.glb) when we do Task 8a.
5. Keep their original battle clips (ball throw, idle, victory, etc.) in raw-assets/ and list
   them per family in the commit body. Some may replace Mesh2Motion clips for those actions.
6. PILOT: 2 Sun trainers + 2 BDSP trainers. Run npm run assets:manifest &&
   npm run assets:audit -- trainers --pairs, then commit "[devin→claude] Task 10 pilot", push,
   and STOP for review.

ALSO OPEN (order in the ASSET_FIXES status board): Task 8 trainer fixes. Do these alongside the
pilots:
- 8b: korrina and willow upside down.
- 8c: drop the Smash red/leaf; move willow to npcs/.
- 8d: join meshes.
- 8e: Sketchfab credits.
- 8a: Mesh2Motion trainer clips.
```
