# Phase 3 research: bot AI and rendering performance

Research done on 2026-12-08 by two research agents plus Claude's own measurements. It is input for
`docs/GAME_DESIGN.md` and `docs/ARCHITECTURE.md`. The decisions taken from it are in
[`../DESIGN_DECISIONS.md`](../DESIGN_DECISIONS.md) (section 8).

Both research agents could not reach gdcvault, gamedeveloper.com, navcat.dev, threejs.org, the three.js forum, webkit.org or developer.chrome.com. Claims from those sites come from search snippets. "(est.)" marks engineering estimates with no source.

## Bot AI
- **No battle royale publishes its bot architecture.** Public facts:
  - Fortnite: bots since S11, non-competitive modes, fewer as skill rises. https://www.pcgamer.com/fortnite-is-getting-skill-based-matchmaking-and-bots
  - PUBG: bots since 2020, reduced in high-skill lobbies, later nerfed. https://techraptor.net/gaming/news/pubg-update-71-adds-bots-to-lower-skill-gap-between-veterans-and-newbies , https://www.pcgamer.com/pubgs-terrifying-bots-have-been-toned-back-down
  - Apex: Bot Royale since S22; 2026 tests add a few bots only to lower-skill unranked lobbies. https://esports.gg/news/apex-legends/apex-adds-bot-royale-mode-in-season-22 , https://forums.ea.com/blog/apex-legends-game-info-hub-en/apex-legends-matchmaking-tests-update/13469846
  - Halo Infinite bots (GDC 2022): utility-like scoring, from the abstract. https://gdcvault.com/play/1028055/Thinking-Like-Players-How-Halo
  - PUBG Ally: fast behaviour-tree layer plus slow LLM layer. https://developer.nvidia.com/blog/how-krafton-built-pubg-ally-a-co-playable-character-powered-by-nvidia-ace/
  - UF study: PUBG players played about 50% more with bots and couldn't tell bots from humans. https://news.ufl.edu/2026/07/ai-game-opponents/
- **Architecture:** 3 layers, no GOAP/HTN.
  1. Utility selector over about 9 goals (LOOT_AND_FARM, HUNT_WILD, ENGAGE_RIVAL, THIRD_PARTY, RETREAT_AND_HEAL, FLEE_STORM, CONTEST_BOSS, INVESTIGATE, TRAVEL_AIR) at 5 Hz.
  2. Small state machine per goal (≤5 states).
  3. Reflex layer every sim tick.
- **Anti-dithering (est.):**
  - Current goal gets ×1.2 inertia.
  - Minimum commitment 2–4 s, unless an interrupt fires (damage spike, storm margin below 0, HP below 25%).
  - Retreat when HP is under 35%; stay retreating until it's over 70%.
  - Switch target only at 1.3× the current target's score.
  - Personality weights fixed at spawn.
- **Navigation:**
  - navcat (pure JS Recast/Detour by isaac-mason). 0.4.1 is stable (May 2026), canary builds up to 2026-12-02. Supports tiled navmesh, crowd, off-mesh links, JS query filters, no manual memory freeing.
    - Benchmark on an M1: 0.018 ms per path vs 0.008 ms for recast-navigation-js, whose WASM init takes about 40 ms. https://github.com/isaac-mason/navcat , https://github.com/isaac-mason/navcat-vs-recast-navigation-js-bench
  - recast-navigation-js 0.44.0 (2026-10-30) is the fallback; works on web and Node. https://github.com/isaac-mason/recast-navigation-js
  - Yuka has been unmaintained since 2022/23; don't use it.
  - Plan: bake a tiled navmesh offline (cells 0.3–0.5 m, tiles about 40 m) and ship it as data, used by both the worker and Node. Add a coarse 8 m grid (200×200 at 1.6 km) for the storm/danger fields and flight routing.
  - Flying bots: 2D A* on the coarse grid. A cell is blocked if terrain plus clearance is above the ceiling. Hold altitude at the max terrain over the next 2–3 s plus 15–25 m. Plan glide legs.
- **Storm:**
  - The storm is fully deterministic. https://dev.to/pedr0fontoura/battle-royale-technical-breakdown-safezones-3n0i
  - Run one Dijkstra field from each new circle over the coarse grid (Dijkstra-map technique). https://roguebasin.com/index.php/Dijkstra
  - Leave when margin = time until storm reaches the bot − k·travel time, with k = 1.2–1.5 by tier.
  - Sample 8–16 entry points: edge players aim 10–30 m inside, centre players within half the radius.
  - Score on travel, danger (influence map), height and cover, minus a crowding penalty from a shared entry board. Add a seeded angle bias.
  - "Storm surfing" is allowed in circles 1–2 with high HP.
- **Human feel:**
  - Reaction time: AI 0.2–0.4 s (Game AI Pro 2, Rabin); human median about 273 ms (Human Benchmark, second-hand).
  - Model reaction delay explicitly, not via tick timing (The Magic Circle added about 0.3 s just from round-robin updates).
  - Tiers (est.):

    | Tier | Reaction | Aim error σ | Uses type chart | Dodges telegraphs |
    |---|---|---|---|---|
    | Easy | 0.6–0.9 s | 10° | 50% | 20% |
    | Normal | 0.35–0.5 s | 5° | 80% | 50% |
    | Hard | 0.25–0.35 s | 2.5° | 100% | 75% |

    Aim error converges over 0.5–1 s of tracking.
  - Perception: 140° view cone plus 8 m all-round awareness. Line of sight by heightmap steps every 4 m plus building boxes in a spatial hash, capped per tick and cached 250–500 ms. Hearing has a radius and position error. Memory of last-seen enemies decays over 8–15 s, which triggers INVESTIGATE.
  - Bots get only information humans have.
  - Solo: a hidden human rating sets the tier mix; attack tokens cap bots on the human (≤2) at once.
- **Performance:**
  - Sim 25 Hz. Decisions 5 Hz in 5 buckets. Reflexes only for bots in combat. Line-of-sight budget per tick. Path searches spread over ticks.
  - AI LOD:
    - L0: within 150 m of a human (leave at 200 m).
    - L1: 150–400 m, 2 Hz.
    - L2: waypoints, loot rate, probabilistic catches; bot-vs-bot fights resolved by a logistic model fitted on headless runs.
  - Wild creatures dormant beyond 200 m.
  - Budget (est.): phone worker AI ≤3 ms average / 8 ms peak per 40 ms tick; Node ≤5 ms per tick.
  - Colyseus 0.18.12 (2026-11-07): patchRate 50 ms; setSimulationInterval renamed setTimestep. https://docs.colyseus.io/migrating/0.18
  - iOS Low Power Mode caps rAF at 30 fps. https://bugs.webkit.org/show_bug.cgi?id=215745
- **Wild creatures and bosses:**
  - Temperaments from Legends: Arceus: docile, skittish, aggressive; Alphas always aggressive. https://bulbapedia.bulbagarden.net/wiki/Alpha_Pokémon
  - State flow: IDLE → WANDER → NOTICE ("!" for 0.5–1 s) → FLEE / AGGRO / IGNORE → LEASH_RETURN (after 8–12 s without damage; regenerates).
  - Threat table: switch target at 110% threat.
  - Boss: telegraph → attack → recover sequencer; phases at 60%/30% HP; weighted non-repeating attack picks; arena leash; attack tokens.
- **Tuning:**
  - Seeded headless batches in Node worker_threads.
  - JSONL telemetry like PUBG's: https://documentation.pubg.com/en/telemetry.html
  - CI bands: match 13–16 min, storm deaths <5% (est.).

## Rendering performance
- **Renderer:**
  - three r187 (2026-10-30): WebGPURenderer falls back to WebGL2 automatically.
  - OPEN issue #30560: per-object CPU overhead. Pixel 8a stress test: WebGPURenderer's WebGL2 fallback 19 fps vs WebGLRenderer 57 fps. https://github.com/mrdoob/three.js/issues/30560
  - Render bundles: 8k meshes went 23.7 → 15.9 ms.
  - TSL is required for custom shaders, and TSL doesn't run on WebGLRenderer, so the choice is hard to reverse.
  - sRGB output uses a half-float intermediate plus an extra output pass; try outputBufferType UnsignedByteType on phones.
- **Availability:**
  - iOS 26: WebGPU on by default. WKWebView same as Safari per MDN BCD (untested in Capacitor).
  - iOS 26.0–26.3 crash/flicker bugs, fixed in 26.4 (WebKit 302711 / 301627).
  - Android: Chrome 121+, Android 12+ ARM/Qualcomm; no Samsung Xclipse.
  - https://github.com/gpuweb/gpuweb/wiki/Implementation-Status
- **Budgets (no vendor publishes phone budgets):**
  - PlayCanvas: 100–200 draw calls on low-end mobile.
  - Quest 3: <200 draws / 1.5M triangles.
  - Unreal: ≤75 bones per section on mobile.
  - three.js forum: more than about 200 skinned meshes drops below 60 fps (CPU).
  - RAM: iPhone 13 has 4 GB, 14 has 6 GB, 15 Pro / 16 have 8 GB. Safari kills texture-heavy pages (WebKit 300782); ~512 MB per tab on 4 GB devices is unverified.
- **Creatures:**
  - gltf-transform join() skips skinned nodes and palette() only handles untextured materials, so we need a CUSTOM merge + atlas step: 1–2 draws per creature.
  - BatchedMesh has no skinning in r187.
  - InstancedMesh2 (agargaro) supports per-instance bones; worth it for herds of one species.
  - Skinned bounding sphere is rest-pose only; enlarge it rather than recompute.
  - Plan: 2 mesh LODs; animation at 60/30/10 Hz by distance, frozen off-screen; 8-direction billboards beyond about 100 m.
- **Textures:**
  - gltf-transform etc1s/uastc needs KTX-Software ≥4.4.
  - KTX2Loader: 4 workers. UASTC → ASTC 4×4; ETC1S → ETC1/ETC2 → BC7.
  - Per 1024² texture with mips: RGBA8 5.6 MB, ASTC/BC7 1.4 MB, ETC1 0.7 MB. Our 1.2 GB becomes 125–250 MB, and a quarter of that at 512.
  - WebGPU info.memory.texturesSize reports bytes.
  - Plan: ETC1S for colour, UASTC for normals and UI; tiers 1024/512/256 (phone defaults to 512); LRU eviction with a byte cap.
- **Terrain and world:**
  - No mature terrain-LOD library; build our own: 100 m chunks, 4 LODs with skirts, in one BatchedMesh using setGeometryIdAt (1 draw).
  - Vegetation: InstancedMesh2 with BVH culling. Indirect-draw GPU culling only on WebGPU. Octahedral impostors are WIP.
  - Avoid logarithmicDepthBuffer. near ≥0.5 m, far about 3 km, altitude fog.
  - Shadows: CSM = 3 extra passes. Phone: one 1024 shadow map near the player plus blob shadows. Desktop: CSM 3×2048.
- **Threads:**
  - SharedArrayBuffer needs COOP + COEP require-corp (Safari 15.2+). Capacitor iOS can't set those headers, so use transferable ArrayBuffer snapshots.
  - OffscreenCanvas: WebGL2 in Safari 17+, WebGPU in Safari 26. v1 renders on the main thread.
  - Meshopt decodes about 1 GB/s, about 10× Draco.
  - Pre-compile shaders with compileAsync.
- **Phones:**
  - Throttling: iPhone 16 Pro Max at 54.7% after 20 min (Tom's Guide).
  - Pixel-ratio cap 1.5 renders 25% of the pixels.
  - Compute Pressure API exists only in desktop Chrome, so drive dynamic resolution from frame time.
  - Debug the app via Capacitor ios.webContentsDebuggingEnabled.
- **Budget table (est.):**

  | | Phone | Desktop |
  |---|---|---|
  | Draw calls | ≤150 (+≤40 shadow) | ≤1000 |
  | Triangles | ≤400k | ≤3M |
  | Visible skinned creatures | ≤40 (≤12 at full animation rate) | 60 |
  | Texture memory | ≤200 MB | ≤1 GB |
  | Render scale | pixel ratio ≤1.5, dynamic 0.6–1.0 | ≤2 with MSAA 4× |

## Our measured assets (2026-12-08, before Tasks 4–6)

Measured with a one-off script that is not in the repo.
- Pokémon (the 139 measured; there are 155 since Task 5): draws median 4 / p90 8 / max 17; triangles median 5.3k / max 19.9k (tinkaton); bones median 50 / p90 108 / max 185.
  - Textures 10.7 MB each as RGBA8 with mips, 1.2 GB total.
  - 116 models use 1024² textures. 21.7 MB on disk.
- Trainers (KayKit, 5): 10 draws each, 6.2k triangles, 41 bones, 2.5 MB each on disk.
  - **Superseded:** KayKit was replaced by 20 real trainer rips (Task 6). They have 5–9k triangles, 62–267 KB each and 4–18 draws each before the Task 8d merge. Masters trainers have two 1024² textures each.
- World (64): 557 MB of textures as RGBA8. 9 props use 2048² textures (pine-1 alone is 64 MB).
