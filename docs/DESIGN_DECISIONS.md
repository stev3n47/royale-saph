# Design decisions (Phases 1–3)

The decisions Steve and Claude locked in during the planning sessions of 2026-12-08 and 2026-12-09.
This is the input for `docs/GAME_DESIGN.md` and `docs/ARCHITECTURE.md`. Those two docs get
written when Steve says **"ready"**. Until then there is **no game code**; only asset tooling and
docs change.

- **Q-numbers** are the planning questions, kept so the reasoning can be traced.
- **"Steve"** marks a call he made himself. Everything else is Claude's proposal, which he accepted
  as offered.
- **Numbers are starting values** for playtests unless marked fixed.

Related docs:
- [`ASSET_FIXES.md`](ASSET_FIXES.md): Claude ↔ Devin asset task board.
- [`ANIMATION_PLAN.md`](ANIMATION_PLAN.md): where every animation comes from.
- [`research/phase3-bot-ai-and-performance.md`](research/phase3-bot-ai-and-performance.md):
  sourced research behind the bot and performance decisions.
- [`prompts/devin-asset-extraction.md`](prompts/devin-asset-extraction.md): Devin's current
  prompt for Tasks 8–10.

---

## 1. Platform, audience and stack

| | Decision |
|---|---|
| Stack | Keep **three.js (r187) + Vite + TypeScript**. The assets are already glTF, and Babylon would add nothing we can't bring in. |
| Platforms (Q3, Steve) | Desktop (keyboard and mouse), **mobile** and **gamepad**. **Mobile sets the performance budget.** |
| Audience (Q3, Steve) | **Private**, for Steve and friends. No public URL: the models are rips owned by Nintendo/Game Freak, and private play keeps that risk low. |
| iOS app (Q3, Steve) | Sideloadable iOS app later, wrapping the web build (Capacitor/WKWebView). It gives no speed gain over Safari, and WKWebView caps at 60 fps. What it does give: full screen, offline assets, a home-screen icon and haptics. **Build for the browser first and wrap it last.** "Add to Home Screen" is the fallback. |
| Orientation (Q12, Steve) | **Force landscape.** The iOS app locks it in its config, and Android locks it after entering full screen. Safari on iPhone shows a "rotate your phone" screen. |
| Aim assist | Every input gets aim assist, since thumbs and sticks can't aim like a mouse. |
| Inspiration | *Pokémon Rivals Royale* (Steve's systems report, a PDF not in the repo). We borrow mechanics, not its Kanto map, NPC names, UI or look. |

## 2. Core loop (Topic 1)

| | Decision |
|---|---|
| Control (Q1, Steve) | **Legends: Arceus style.** You move the trainer, and your active Pokémon follows close behind. When you aim a move, the Pokémon runs to it and uses it. |
| Camera (Q2) | Build **three switchable cameras** early: high top-down, a Legends-style over-the-shoulder view and one in between. **Steve picks the default by playing.** More views can come later. |
| Your "life" (Q5, Steve) | The **trainer has an HP bar and a dodge roll** (brief invulnerability). **Trainer KO = eliminated.** If all your Pokémon faint you're still in, but defenceless: run, hide or catch something. |
| Trainer actions (Q7) | Trainers **can't attack**. They throw Poké Balls at wild Pokémon and use items. Pokémon are the only source of damage. |
| Mode (Q10, Steve) | **Free-for-all, no revives.** A knocked-out trainer is gone for good. The game logic should allow squads of 2–4 later. |
| Later option (Q6) | A "tag in" button to steer your Pokémon directly for a few seconds while the trainer stands still and exposed. |

## 3. Drop and the first minutes

| | Decision |
|---|---|
| Starters (Q8, Steve) | Pick from a **short starter list** before each match. **More starters unlock as your trainer levels up** across matches. The starter is a first-stage Pokémon at a low level and evolves during the match. |
| The bus (Q9, Steve; F3) | A **Lugia ferry** flies straight across the island from a random direction, and you jump off when you choose. **Later: a Corviknight flying taxi** (needs a cab model). |
| The fall (Q9, Steve) | You **free-fall**, then **glide**. At a set height a small flyer (**Pidgeotto**, the `carry` marker) grabs you, floats you down, and flies away once you land. Everyone can glide. |

## 4. Combat, catching and progression (Topic 2)

**Party and switching** (from the Rivals Royale report)
- **4-Pokémon party.** With a full party, you release one to keep a new catch.
- **Switching:** keys 1–4. Sending out takes about 0.5 s and can be interrupted, so it can't be spammed.
- **Recall:** blocks attacks and regenerates HP, but only after about 5 s without taking damage, so it can't be used to stall.
- **Pokémon Centers don't heal.** Ruined Centers are loot spots and cover.

**Aiming and moves**
- **Aiming (Q11, Steve):** soft lock-on by default.
  - It targets the nearest **enemy Pokémon** in front of you. If no enemy Pokémon is out, it locks onto the **trainer**.
  - While a Pokémon is out, hitting its trainer takes a manually aimed shot or an area attack. This fixes the "everyone rushes the trainer" problem the Rivals report names.
  - Shift or the left trigger cycles targets or holds the lock.
- **Move shapes:** targeted, aimed line or cone, placed circle with a ground telegraph, or self-buff. On mobile, tap fires at the locked target and drag aims manually.
- **Moves (Q12):** **4 per Pokémon, on cooldowns** (no PP). New moves come from level-ups (one-tap "replace" prompt) or TMs found as loot.

**Levels and evolution (Q13)**
- **Levels reset every match:** start at 5, cap about 50.
- **XP** comes from wild KOs, catches, trainer eliminations and boss damage.
- **Evolution thresholds are compressed** so a starter reaches its final form in about 10–12 minutes of decent play.
  - Pseudo-legendary lines (Dratini, Gible, Larvitar, Beldum) evolve later: high-risk picks that pay off late.
  - Rare Candy and stones speed things up.
  - Link Cable covers trade evolutions (Kadabra, Graveler, Haunter); Metal Coat covers Scyther.

**Catching (Q14, Steve)**
- Poké Balls are **loot you pick up**, and you **throw them in an aimed arc**.
- **Catch chance** rises with:
  - lower target HP;
  - a status effect;
  - a better ball;
  - a smaller level gap;
  - catching it **unaware** (from behind, asleep or while crouching).
- **The shake** is animated using the balls' separate top and bottom halves. A failed catch breaks out and attacks you.
- You **can't catch other trainers' Pokémon**.
- **Sneaking** up on sleeping high-level wild Pokémon is a comeback route.

**Legendaries (Steve):** catchable **only with a Master Ball** (super rare). Other balls can't catch them.

**Items and healing (Q15, Q16)**
- **Ball pouch:** stacked by type, with a cap per type.
- **5 quick slots** for everything else: potions, revives, berries, evolution items, TMs and smoke.
- **Trainers heal only with items:**
  - a fast berry for a small heal;
  - a sandwich for a bigger heal, about 3 s to use.
- **Pokémon heal** through recall regen and Potions.
- **Fainted Pokémon** only come back with a **rare Revive**.
- **Knocked-out trainers drop their loot.**

**Type chart (Q17):** all 18 types, softened, to be tested:
- super effective **×1.5**;
- resisted **×0.67**;
- immune **×0.25** instead of 0, so no hit is wasted entirely.

**Status effects as crowd control (Q18)**

| Status | Effect |
|---|---|
| Paralysis | 30% slow (no random full paralysis) |
| Sleep | Stun up to 2 s; breaks when you take damage |
| Freeze | 1.5 s root |
| Burn, poison | Damage over time |
| Confusion | Moves drift slightly off aim |

Trainers only ever get the **slows, roots and damage over time**, never sleep or confusion, because losing control of your own character feels terrible.

## 5. Flying (planned in from the start, Steve)

| | Decision |
|---|---|
| F1 (Steve) | **Stamina-limited powered flight.** **Everyone can glide** (always losing height). Stamina drains faster when climbing and only refills on the ground. |
| F2 (Steve) | **No moves while flying.** It's for travel, scouting and escape: you dive in and fight on the ground. |
| F3 (Steve) | Add the extra flying lines (below). The bus is a Lugia ferry now and a Corviknight taxi later. |
| F4 (Steve) | **Flying turns off only in the very last circle.** Gliding still works there. |
| Mounting | About 1 s and interruptible. Blocked for 3 s after taking damage. |
| Ceiling | A height cap that **lowers with every storm circle**. |
| Shooting flyers down | Soft lock targets the mount, since it's the Pokémon that's out. Nearly every mount is Flying-type, so Electric, Ice and Rock moves hurt it and Ground moves can't touch it. |
| Mount faints mid-air | You drop into a slow, exposed glide. Risky, but not instant death. |
| Visibility | Flyers above a set height show on everyone's minimap. |
| Controls | While flying, the move buttons become Climb and Dive: Space/C on keyboard, A/B on a controller. |
| Mounts | Charizard, Dragonite, Togekiss, Pidgeot (the everyday mount), Corviknight, Salamence, Altaria, Noivern, Talonflame. Legendary mounts: Articuno, Zapdos, Moltres, Lugia and Rayquaza, the best in the game and the Master Ball prize. |
| Roster added for flight | Pidgey→Pidgeotto→Pidgeot, Rookidee→Corviknight, Bagon→Salamence, Swablu→Altaria, Noibat→Noivern, Fletchling→Talonflame. All delivered in Task 5, giving 155 species. |
| Tech consequences | Long view distance means terrain LOD, far-prop impostors and height-scaled fog. Hit detection uses a 2D circle plus a height band. Bots get flight goals. Riding needs saddle markers and a rig map (Tasks 5 and 7). |

## 6. Map and match pacing (Topic 3)

**Map size (Q19, Steve):** a setting from 1.2 to 1.6 km, **starting at 1.4 km**. Storm circles scale with it. Rough crossing times: about 3.5 min on foot at 6 m/s, about 80 s on a mount at 15 m/s.

**Biomes (Q20, Steve)**

| Biome | Types |
|---|---|
| Forest | Grass, Bug |
| Lake, river and coast | Water |
| Volcano | Fire, Rock |
| Snowy peak | Ice, Dragon; highest point, Dratini nests, a flyer takeoff spot |
| Plains and power plant | Electric, Normal; little cover |
| Haunted ruins | Ghost, Dark, Psychic |

**Landmarks (Q20, Steve)**
- **Centre landmark:** where the legendary event happens.
- **Ruined Pokémon Center:** a hot drop full of healing items. Its machines are broken and don't heal.
- **Ruined stadium:** an arena, and an alternate spot for the legendary or an Alpha.
- **Villain hideout:** a locked vault of rare loot (Ultra Balls, TMs, stones). Which villain team is still open.

**Storm (Q21):** about 14 minutes in total.

| Phase | Time | Circle after | Damage |
|---|---|---|---|
| Bus and drop | 0:00–1:15 | — | — |
| Circle 1 | shrinks 3:00–4:00 | 800 m | low |
| Circle 2 | 5:00–6:00 | 500 m | ↑ |
| Circle 3 | 7:00–8:00 | 300 m | ↑ |
| Circle 4 | 9:00–10:00 | 160 m | ↑ |
| Circle 5 | 11:00–12:00 | 70 m | high |
| Final | 12:30–14:00 | closes fully | flying off (F4) |

- The storm damages the **trainer and the active Pokémon** by **% of max HP**, so it's fair at any level.
- **Theme:** a purple "distortion fog" leaking from Giratina's world. This is flavour and easy to change.
- **Wild Pokémon get stronger** as the storm closes.
- **Match length:** about 15 min, tuned in playtests (Steve).

**World events (Q22)**
- **Alphas:** a bigger, tougher, higher-level Pokémon in each biome, guarding a loot cache.
- **Legendary event:** one per match, at about 6:00, at the centre or another landmark inside the circle. It's announced on the minimap 60 s ahead.
  - It hits everyone nearby, which invites third parties.
  - Once weakened, it's catchable with a Master Ball for a short window. Otherwise it flees and leaves a rare cache.
- **Master Balls (Steve):** **1–2 per match.** When there are two, they spawn on **opposite halves** of the island, in golden chests at rare spots such as the hideout vault or the stadium.

## 7. Multiplayer and progression (Topic 4)

**Order (Q23, Steve):** solo against bots first, online once the game is fun. The code is **built for online from day one**:
- The simulation is plain TypeScript with a fixed tick and **no three.js imports**.
- The renderer only draws and interpolates the sim state.

**Server (Q24, Steve):** Steve's spare **OptiPlex**.
- Friends reach it through **Cloudflare Tunnel or Tailscale Funnel**, so no ports open on the office network, and both give the HTTPS the iOS app needs.
- The same box can serve the game files.

**Netcode:** Colyseus 0.18, with the server as referee (authoritative).
- **Your own trainer:** client prediction with reconciliation.
- **Remote players:** interpolated about 100 ms in the past.
- **Moves:** clients send intents ("move 2, aimed here") and the server resolves hits.
- **Interest management:** each player receives only what's nearby, plus minimap dots.
- **Transport:** WebSockets (WebTransport later if ever needed).
- **Browser and iOS app** play together automatically.

**Players (Q25, Steve):** up to **8 humans** per match, with **bots filling to 24**. Joining uses a private room code.

**Progress (Q26, Steve)**
- **Saved:** trainer level, XP and starter unlocks, stored on the OptiPlex. A simple **name + PIN** login syncs it across the iPhone app and browsers. Offline solo progress syncs later.
- **Reset every match:** the starter you picked, Pokémon levels, evolutions and items.

## 8. Bots, graphics and trainers (Phase 3 follow-ups)

| | Decision |
|---|---|
| Bot labels (P1, Steve) | Bots are **not labelled** as bots, but show a **difficulty indicator**. |
| Bot difficulty (P1, Steve) | **Adaptive dynamic difficulty:** a hidden rating per human sets the tier mix (Easy/Normal/Hard). |
| Trainer look (P2, Steve) | **Real trainer rips** instead of KayKit. Devin's 20 models are in (Task 6). Smash Red and Leaf are **dropped**, and GO Willow becomes a **lobby NPC**. That leaves **17 playable trainers on two skeleton families**. Bot skins come from Pokémon Sun and BDSP trainer classes (Task 10). |
| Graphics (P3, Steve) | **Automatic quality** by default, plus a manual **Low/Med/High** override. |
| Bot AI | A utility goal picker at 5 Hz, a small state machine per goal, and a reflex layer every tick. Navigation uses navcat with a baked navmesh and an 8 m coarse grid for storm, danger and flight routing. AI LOD by distance from humans. Full findings: [`research/phase3-bot-ai-and-performance.md`](research/phase3-bot-ai-and-performance.md). |
| Renderer | **Milestone 0** includes a one-week test scene: WebGPURenderer vs WebGLRenderer, measured on Steve's iPhone and an Android phone. Custom shaders stay few (fire, ghost gas, storm wall, water), so switching stays cheap. |
| Phone budget (est.) | ≤150 draw calls, ≤400k triangles, ≤40 visible skinned creatures (≤12 at full animation rate), ≤200 MB textures, pixel ratio ≤1.5 with dynamic resolution. |
| Asset consequences | **KTX2 textures** in 1024/512/256 tiers (phones default to 512). **Meshopt** compression. **Merge** each Pokémon and trainer to 1–2 draw calls. Shrink world-prop textures. 8-direction **billboards** for distant Pokémon. |

## 9. Animation (decided 2026-12-08/09)

Full plan in [`ANIMATION_PLAN.md`](ANIMATION_PLAN.md).
- **Trainers:** the CC0 **Mesh2Motion** human library, retargeted offline in Blender. **KayKit is dropped.**
- **Pokémon, Tier 1 (Steve: go):** real game clips extracted from Steve's own copies, with his own keys. Order: Violet + v4.0.0 + DLC first, then Scarlet, Legends: Arceus and Legends: Z-A.
- **Pokémon, Tier 2:** Mesh2Motion body-plan sets (kaiju, fox, horse, bird, dragon, snake, shark, spider) retargeted through the rig map.
- **Pokémon, Tier 3:** procedural layers in game code (breathing, head look, tail springs, hover).
- **Action vocabulary:** the game asks for action names (`idle`, `run`, `throw`, `faint`…), never source clip names.
- **Rejected:** KayKit, Mixamo (no redistribution of raw files), paid store packs, AI auto-riggers, runtime retargeting.

## 10. Data and content pipeline

- `manifest.json` only lists files. Add a build-time **`species.json`** (Dex number, types, stats, evolution lines, habitats) and **`moves.json`**, generated from PokeAPI.
- **Bundle Pokémon cries at build time** instead of fetching them from GitHub at runtime.
- Asset work is done by **Devin on Steve's PC** (raw rips and Blender) and **reviewed by Claude**:
  - Commits use `[claude→devin]` / `[devin→claude]` prefixes; PR #1 comments also carry messages.
  - [`ASSET_FIXES.md`](ASSET_FIXES.md) is the board.
  - **Game files, keys, `oo2core` and raw extracts are never committed.**

## 11. Still open

| Topic | Notes |
|---|---|
| Default camera | Pick after playing the three test cameras. |
| Renderer | WebGPU vs WebGL, decided by the Milestone 0 measurements. |
| Swimmable water | Not decided. Trainer `swim` clips exist (Mesh2Motion), so it's cheap to add if wanted. |
| Megas and Hisuian forms | Not in the design. Devin extracts them to the raw library (not committed) so they're ready. |
| Villain team | Picked when we do world art. |
| Squads | FFA first; squads of 2–4 later as a separate mode. |
| Art direction | Unify mixed sources (Masters HD trainers, 3DS bot trainers, SV Pokémon, KayKit/Quaternius/Kenney props) under one look, possibly a light cel shade. Decide whether the 32 px pixel-art VFX strips stay. |
| World assets | Missing: terrain, water, cliffs, buildings, and props for snow, volcano and coast. Also tall grass that reads as an encounter zone. |
| Audio | Music is 42 MB (re-encode and stream), and 7 of 15 tracks are dark-fantasy boss themes that may clash with the tone. Missing: hit, whoosh, footstep, move and ball sounds. |
| Size curve | Pokédex heights run from 0.1 m (Joltik) to 7 m (Rayquaza). Gameplay needs a compressed visual size curve, with hitboxes set separately. |
| Balance numbers | Everything marked "about" above is tuned in playtests and headless bot runs. |

## Next

When Steve says **"ready"**, Claude writes:
- `docs/GAME_DESIGN.md` from sections 1–8 and 11;
- `docs/ARCHITECTURE.md` from sections 1, 7, 8 and 10 and the research notes, with the milestone plan **Milestone 0 (tech tests) → MVP (solo vs bots) → Polish → Multiplayer**.
