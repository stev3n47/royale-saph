# royale-saph

An unofficial, non-commercial Pokémon battle-royale fan remake in two looks: a smooth 3D look with the official games' Pokémon models (the default), and an HD-2D (2.5D) look with pixel-art models, sprites and tiles in a lit 3D scene. It is built with [three.js](https://threejs.org/) and [Vite](https://vite.dev/) and served from GitHub Pages at <https://stev3n47.github.io/royale-saph/>.

## Development

You need Node.js 22.12 or newer and npm.

```sh
npm install                # install dependencies
npm run dev                # start the dev server
npm run build              # build the site into dist/ (set VITE_BASE=/royale-saph/ for Pages)
npm run preview            # serve the built site locally
npm run lint               # ESLint
npm test                   # unit tests (Vitest)
npm run validate-manifest  # check public/assets/manifest.json against the schema
npm run cobblemon          # fetch Cobblemon's models into .cache/cobblemon/ (see below; --force to rebuild)
npm run test:smoke         # Playwright smoke test (run `npx playwright install chromium` once)
```

If Playwright's own Chromium is not installed, point it at another one with `PW_CHROMIUM_PATH=/path/to/chrome npm run test:smoke`.

### Controls

- Move: WASD or arrow keys. On touch screens, a virtual joystick.
- Dodge roll: Space, or the ROLL button on touch screens.
- Pause: Esc, or the pause button on touch screens.
- Use your partner's move: J or K, or hold the left mouse button on the game to aim at the pointer. On touch screens, the big button named after the move. Hold to keep using it.
- Drink a potion: Q or H, or the HEAL button on touch screens.
- Pick up loot: walk over it.

### Houses and loot

About four houses in ten can be entered, and at least one in every town. A gold gem floats over the door of each one that still holds loot, a doormat lies in front of its doorway, and the minimap marks its door in gold. Walk up to the door and the house fades away to show the room inside: a cutaway with its back wall standing, its side walls sloping down to a low front wall, floorboards, a rug, a shelf of books, a potted plant and in bigger rooms a table. Walls and furniture are solid; the doorway is the only way in or out.

Each room holds two or three items, rolled from the seed: a Poké Ball, Great Ball, Ultra Ball, Potion, Super Potion or X Speed. Walking over one picks it up. Balls and potions go in the bag at the bottom of the screen, kept for later; an X Speed works at once, making you 30% faster for 12 s. Bots go looting too, so the loot thins out over the first minutes of a match. The rooms, their furniture and the loot are part of the seeded map and simulation (`src/world/mapGen.js`, `src/gameplay/sim.js`, `src/gameplay/items.js`); the rooms are drawn by `src/world/interiors.js` and the items by `src/engine/lootViews.js`. `window.__GAME__.loot` shows how many rooms and items the match has, how many are left, which room is open and what is in your bag.

### The storm

A storm closes on the island in six phases. Each phase marks a smaller circle inside the last, waits, then shrinks to it. The first shrink starts a minute in, and after about six and a half minutes the circle is gone. The timer under the ALIVE counter counts down the wait or the shrink. On the minimap the storm is purple, the next circle is a dashed white ring, and when you are outside it a gold line points to its nearest edge.

Outside the circle you lose health: 1 HP a second in the first phase, 14 in the last and 20 once the circle has gone. The bar at the bottom of the screen shows it, and the edge of the screen glows purple while you stand in the storm. At 0 HP you are out of the match, and the feed at the top right tells who went out and in what place. The last trainer standing wins.

A Potion gives back 25 HP and a Super Potion 60. Q (or H) drinks the smallest one that makes up what you have lost, at most one a second. Bots notice each new circle within 2 to 18 seconds (a careless few only after half a minute or more), head inside it, and drink their potions when they are hurt.

When your match ends, won or lost, the world plays on behind a result screen with your place and time, and Play again starts a new match with the same trainer, partner and look. The storm is part of the seeded simulation (`src/gameplay/storm.js`). `src/world/stormView.js` draws it in both looks: a wall of violet energy at the circle, bright where it meets the ground, and a swirling tint over the land and sea outside it, in whole texels in the HD-2D look. `window.__GAME__.hp`, `window.__GAME__.storm` and `window.__GAME__.result` show your health, the storm and how your match ended.

### Battles

Battles are real-time, in the open, like the rest of a battle royale: there is no separate battle screen, and the match never stops for one. Every trainer's partner has one move, chosen by its first type, so Bulbasaur uses Razor Leaf, Charmander Ember and Squirtle Water Gun. The species' types come from PokeAPI's data (`src/gameplay/speciesTypes.js`, generated by `scripts/build-species-types.mjs`), and there is a move for each of the 18 types (`src/gameplay/moves.js`): most are shots that fly up to 5.5 to 7 tiles, Razor Leaf throws two leaves at once, and Tackle, Karate Chop, Bug Bite, Metal Claw and Bite are close-range strikes. Each move has its own speed, reach, damage and cooldown.

A move aims itself at the nearest rival in reach that it can hit, ringed on the ground in the move's colour; with no one in reach, it goes toward the mouse pointer when you click, or the way you face. Houses, walls, furniture and trees stop moves; water does not. Damage follows the games' type chart (`src/gameplay/types.js`), softened so no matchup decides a fight on its own: super effective deals 1.5 times as much, not very effective 0.7 times and no effect 0.35 times. A dodge roll goes through moves unharmed. Numbers rise over whoever is hit, with "Super effective!" or "Not very effective…" under the ones you deal; hits that land together add up in one number, and the screen's edge flashes red when you are hit. At 0 HP a trainer is knocked out, and the one who landed the last hit gets the KO: the feed tells who knocked out whom, the counter beside ALIVE counts yours, and the result screen says who knocked you out.

Bots keep the peace until the storm first starts to close, battling only rivals who come within a few steps. After that they see further and pick fights more readily as the circle shrinks. A bot that sees a rival in reach, or is hit, battles: it keeps to its move's range, circles its rival, aims ahead of a moving target, sometimes rolls out of the way of a move, and backs off when it is hurt with no potion left; it goes after whoever hit it for a few seconds. Three bots in ten never start a battle at a distance. The storm comes first: a bot heading for the safe circle only fights on the way. Across eight seeded test matches, the first knockouts came about a minute in, half of all knockouts by two and a half minutes, and a match lasted just under six minutes.

The battle is part of the seeded simulation (`src/gameplay/battle.js`). `src/engine/battleViews.js` draws the moves in both looks, as glowing shapes in each type's colours (a leaf, a bolt, a shard, a swirl of wind, a rock...) with trails, bursts where they land and the lock-on ring, in whole texels in the HD-2D look; partners step forward and lunge to use their move, and trainers and partners flinch when hit. `window.__GAME__.battle` shows your move, your types, your knockouts, your move's cooldown and how many moves are in flight.

### URL options

- `?seed=1234`: replay the same island and spawns. Without it, each match gets a new seed.
- `?debug=1`: FPS, draw calls, seed, quality tier and asset report overlay. In a match, V plays the next effect from the effect gallery at the player.
- `?quality=high|med|low`: fix the quality tier. Without it, the game starts on `high` (desktop) or `med` (touch) and drops a tier when the frame rate stays low.
- `?storm=off`: no storm. The island stays safe and the match never ends.
- `?pokemon=pokemon3d|cobblemon`: choose the look by its Pokémon model set (see [Looks](#looks)), overriding the one last chosen.

### Assets

The game runs without any asset pack: everything missing is drawn procedurally. When `public/assets/manifest.json` exists, it is validated against `schema/manifest.schema.json` and each entry loads on its own, so one broken file only replaces that entry with a placeholder. `window.__GAME__.assetReport` shows what loaded.

`VITE_ASSETS_FIXTURE=1` serves `tests/fixtures/manifest.partial.json` instead, for tests.

### Effects and props

- **Pixel effects** come from [pixelfx](https://github.com/patch-gg/pixelfx), installed from a pinned commit. Each effect is drawn by code, baked once into a sprite-sheet atlas in the browser and played as an upright quad at the same 32 texels per unit as the sprites. A dodge roll kicks up dust; the list of effects is in `src/engine/vfx/catalog.js`.
- **Glow effects** use the [Effekseer](https://effekseer.github.io/) WebGL runtime 1.80.8, vendored in `public/vendor/effekseer/`. It loads in the background after a match starts and draws over the scene before tilt-shift and bloom. Its sample effects load from a pinned commit of EffekseerForWebGL. The low tier skips it.
- **Trees, bushes and rocks** in the HD-2D look are low-poly models from [Polyfork](https://polyfork.dev/), loaded from its CDN within the same 5 s budget as the asset pack and drawn as instanced meshes. Without them, the tree tiles use sprites. The game-style look models its own in code.
- **Houses** in the game-style look are Polyfork models too (`src/world/polyforkHouses.js`), loaded the same way. Without them, that look builds its own houses in code.
`window.__GAME__.vfx`, `window.__GAME__.props` and `window.__GAME__.houses` show what loaded. Every remote extra has a fallback, so the game also runs offline.

### Cobblemon trainers and Pokémon

In the HD-2D look, trainers and Pokémon are 3D pixel-art models from [Cobblemon](https://gitlab.com/cable-mc/cobblemon-assets)'s asset repository, read at a pinned commit. `src/engine/bedrock/` turns Bedrock geometry into one skinned mesh per model, plays its animations (including the Molang expressions they use) and converts Blockbench projects (`.bbmodel`) to Bedrock files.

- **Trainers** use Cobblemon's NPC trainer bodies (regular, tall, short and tiny) and their animations: a walk driven by distance covered, blinks, a Poké Ball throw when the partner comes out, and lose and win poses. Cobblemon's own trainer texture is a stand-in skin, so every trainer wears an original skin painted in the browser (`src/assets/trainerSkins.js`): 8 selectable trainers and a seeded look for each bot. Red uses Cobblemon's Red model and texture and turns up as a rival. Without the models, trainers fall back to sprites.
- **Partner Pokémon** follow their trainer along the trainer's own path, as in HeartGold and SoulSilver. Your partner is the starter you picked; each bot gets a seeded one from the whole roster. A partner comes out of its trainer's Poké Ball once its model arrives, and faints when its trainer is beaten.
- **Wild Pokémon** (36 on the high tier, 28 on medium, 18 on low) wander the island on open ground and run from trainers who come close. They are only scenery: the simulation knows nothing of them.

`npm run cobblemon` builds a bundle of all 897 species and the trainers (about 62 MB) in `.cache/cobblemon/site/`: a blobless git fetch of only the files needed, checked and indexed by `scripts/fetch-cobblemon.mjs`. Vite serves it under `cobblemon/` in development and copies it into the build; CI and the Pages deploy fetch it and cache it by the pinned commit. Without the bundle (or with `VITE_COBBLEMON=0`), the game reads the trainers and the four starters from GitLab's API instead, which throttles bursts, so partners and wild Pokémon are then drawn from the starters only. Requests run up to 8 at a time from the bundle (4 from GitLab), 15 s each; whatever fails to arrive is left out.

`window.__GAME__.cobblemon` shows the source (`bundle` or `gitlab`) and how many models it offers, `window.__GAME__.trainers` whether trainers are 3D, and `window.__GAME__.partners` what loaded in the current match and how many partners and wild Pokémon are out.

### Looks

The select screen offers two looks, each a set of Pokémon models with an island and trainers drawn to match; the choice is remembered in the browser. The partner cards show each starter in the chosen look's own models, rendered in a three-quarter view as they load (`src/engine/pokemonPortraits.js`): smooth for the Pokémon 3D API, and for Cobblemon drawn small with crisp pixel edges and an outline, to sit beside the pixel-art trainers. Both have the same island layout, the same partners, wild Pokémon and sizes (Cobblemon's height for each species), and the same cast of trainers in the same outfits. `window.__GAME__.look` shows the look in use (`game` or `hd2d`) and `window.__GAME__.pokemonModels` its model set.

Both islands stand on the same land (`src/world/terrain.js`). The map is a grid of tiles, but the coast is drawn as an outline through it: each convex corner is cut and each concave one filled at 45 degrees, so a staircase of tiles reads as a diagonal shore. Along it the land falls to the sea as sandy beaches or rock faces, stretch by stretch, and sand runs up the shore where it is a beach. The sea (`src/world/water.js`) is shaded from each point's distance to the coast: clear turquoise over the sand, deep blue further out, with caustics in the shallows, surf that runs in and breaks along the shore, and glints of sun. Each look has its own light and grade (`src/engine/lighting.js`, `src/engine/post.js`): after bloom, a colour grade tints shadows cool and highlights warm, adds a little colour and contrast, and darkens the corners, more strongly in the HD-2D diorama, whose sun is warmer. Motes of dust and pollen drift in the light around the player (`src/engine/motes.js`). Trees, bushes and tall grass sway in one breeze that rolls across the island, their shadows with them (`src/world/wind.js`); in the HD-2D look the tops move a whole texel at a time. Trees standing between the camera and the player dissolve in a dither, as house shells do, so the player is never lost in a forest; their shadows stay (`src/world/seeThrough.js`). Houses built in code (`src/world/houses.js`) have plastered walls on a stone footing, shingled roofs with a ridge cap, timber corners, framed doors with a step, windows with flower boxes and, on some, a brick chimney.

- **Pokémon 3D API** (the default): the official games' Pokémon models, below, on a smooth island with smooth trainers. Everything but the Pokémon and the houses is made in code:
  - **The island** (`src/world/gameWorld.js`, `src/world/gameProps.js`) uses textures painted in the browser at a higher resolution and filtered smoothly with mipmaps (`src/assets/gameTextures.js`). Paths blend into the grass along an uneven, worn edge, and broad patches of sunnier and lusher grass break up the meadows. Houses are low-poly models from Polyfork's village, farm, neighbourhood, railway and forest kits (`src/world/polyforkHouses.js`, credited below): each plot gets one of the models that best fits its shape, scaled so its door stands about a trainer tall, front door to the south, with its roof repainted in the plot's red or blue, and the town is baked into one mesh, apart from the houses you can enter, which fade on their own. If the models don't arrive within the 5 s budget, the houses are built in code instead. Trees are rounded broadleaves and pines in soft tiers, with bushes and mossy boulders; tall grass grows in clumps of blades that sway in the wind, and flowers dot the meadows. Edges are smoothed with SMAA, and there is no tilt-shift.
  - **Trainers** (`src/engine/gameTrainers.js`) are original characters built from rounded parts on one skinned mesh each, in the same seeded outfits as the Cobblemon cast (`src/assets/trainerSkins.js`) and on four body shapes. Every motion is computed in code: they run with swinging arms and legs, breathe and look around when they stand, tuck into a ball for the dodge roll, wind up and throw a Poké Ball that flies out ahead when their partner comes out, drop to their knees when they lose, cheer when they win, and blink. Select-screen portraits are rendered from the models (`src/engine/trainerPortraits.js`).
- **Cobblemon**: the HD-2D look, with Cobblemon's Pokémon and trainers above on the pixel-art island (`src/world/mapBuild.js`), tilt-shift included. Its ground, rock and house textures are pixel art painted in code at 32 texels a tile (`src/assets/pixelEnv.js`): grass in clustered tones with tufts, a dirt path with pebbles and cracks, sand with wind ripples and shells, layered rock, plaster walls and shingles, in small palettes with ordered dithering. The ground textures span four tiles, so they repeat less often, and flowers are scattered tile by tile. Grass, dirt and sand meet along edges that step in whole texels, with a darker rim of grass along them; the sea is shaded in whole texels too, in bands of colour with dithered edges, dithered surf and single-pixel sparkles. A manifest's own tiles replace any of these, except the sand and the sea, which are always drawn in code.

The Pokémon 3D API models are the official games' models, from the [Pokémon 3D API](https://github.com/Pokemon-3D-api/assets)'s asset repository at a pinned commit (`src/assets/pokemon3d.js`). They are glTF files with Draco-compressed meshes, decoded by the Draco decoder vendored in `public/vendor/draco/`, and load at run time from GitHub; none is copied into this repository or the site. 932 species are offered, leaving out the 39 files over 2 MB (among them Dragonite, Mewtwo, Lugia and Greninja). Most models have no animations, so they are animated in code. The 458 with the games' skeletons but no clips move bone by bone (`src/engine/rigMotion.js`, which finds the games' bone names such as `Hips`, `Spine1`, `Head`, `Tail1`, `LThigh`, `LLeg`, `LArm`, `LEar1` and `LWing1`): they breathe, look around, sway their tails and twitch their ears as they stand; they walk with swinging legs, bending knees and arms swinging against the legs; those without legs ripple along their spine and tail, and wings beat on Pokémon that fly. Arms held out in a T-pose are lowered first. The 382 without a skeleton move as a whole: they waddle and lean into their steps, squash and stretch, look around, breathe and now and then hop. The 134 models with clips play their idle, walk, run and faint clips; a lone clip with an exporter's name (`ArmatureAction`) loops as idle, and a lone clip named for something else holds its first frame as a pose, since many rest poses are tipped over. The models come from uploads by many people, so a few stand in odd poses or at odd sizes.

## Repository layout

- `schema/manifest.schema.json`: the asset manifest contract (JSON Schema Draft 2020-12).
- `public/assets/`: game assets and `manifest.json`.
- `tools/assets/`: the asset pipeline.
- `src/core/`, `src/gameplay/`: the fixed-step simulation, the storm (`storm.js`), battles (`battle.js`, with moves in `moves.js`, the type chart in `types.js` and each species' types in `speciesTypes.js`) and the bots (`ai.js`) included. It never imports three.js.
- `src/world/`: island generation (`mapGen.js`, plain data, rooms included); the land, coast and sea both looks share (`terrain.js`, `water.js`) the houses built in code (`houses.js`) and the wind and see-through trees on both (`wind.js`, `seeThrough.js`); its meshes in the HD-2D look (`mapBuild.js`, with 3D props from `props.js`) and in the game-style look (`gameWorld.js`, with plants and rocks from `gameProps.js` and houses from `polyforkHouses.js`); the rooms inside the houses you can enter in both (`interiors.js`); and the storm's wall and tint in both (`stormView.js`).
- `src/engine/`: renderer, camera, lighting, billboards, drifting motes and post-processing; `src/engine/vfx/` for effects; `trainerModels.js` for Cobblemon's trainers, `gameTrainers.js` and `trainerPortraits.js` for the game-style ones; `pokemonModels.js`, `partners.js`, `trail.js`, `wildPokemon.js` and `pokemonPortraits.js` (the select screen's partners) for Pokémon; `lootViews.js` for the items on the floors; `battleViews.js` for moves in flight and where they land. They are drawn with `src/engine/bedrock/` (Bedrock geometry, animation, Molang and the `.bbmodel` converter), or with `pokemon3dModels.js` and `rigMotion.js` for the Pokémon 3D API set.
- `public/vendor/`: third-party runtime files and their licences. Engine-owned, unlike `public/assets/`.
- `src/assets/`: manifest loading, procedural placeholders, colour keying, the Cobblemon model loader (`cobblemon.js`, `cobblemonCatalog.js`), the Pokémon 3D API model list (`pokemon3d.js`), trainer looks and skins (`trainerSkins.js`), the game-style look's textures (`gameTextures.js`) and the HD-2D look's pixel art (`pixelEnv.js`).
- `scripts/`: build and check scripts, including `fetch-cobblemon.mjs` and `build-species-types.mjs` (regenerates `src/gameplay/speciesTypes.js` from PokeAPI's data).
- `src/ui/`, `src/input/`, `src/audio/`: menus and HUD, keyboard and touch, the cry stub.
- `tests/unit/`, `tests/smoke/`, `tests/fixtures/`: Vitest, Playwright and test data.

Contributors and agents follow the rules in [`AGENTS.md`](AGENTS.md).

## Credits

Game art and audio from the asset pack are credited in `ASSETS_CREDITS.md`. The engine also uses:

- **pixelfx**, Copyright (c) 2026 Patch and Hugo Duprez, MIT License. Some of its effects adapt Sprite Fusion's pixel-art VFX (Copyright (c) 2026 Hugo Duprez, MIT) and Hollow Crown (Copyright (c) 2026 rehan-remade, MIT). See `public/vendor/pixelfx/`. The Patch Pixel font is not used.
- **Effekseer for WebGL** 1.80.8 and its sample effects (`Light`, `ToonWater`, `ToonHit`, `Blow1`, `Cure1`, `Arrow1`), Copyright (c) 2011 Effekseer Project, MIT License. See `public/vendor/effekseer/LICENSE`.
- **Polyfork** models, CC BY 4.0, loaded from polyfork.dev, not redistributed, by Polyfork. Terms: <https://polyfork.dev/licensing>.
  - In the HD-2D look: [Broadleaf Oak](https://polyfork.dev/asset/broadleaf-oak-997c22), [Tall Pine Tree](https://polyfork.dev/asset/tall-pine-tree-ab4108), [Young Pine](https://polyfork.dev/asset/young-pine-0d7695), [Round Bush](https://polyfork.dev/asset/round-bush-cd2ac0) and [Large Boulder](https://polyfork.dev/asset/large-boulder-a29b99).
  - In the game-style look, with their roofs repainted: [Two-Story House](https://polyfork.dev/asset/two-story-house-40f6dc) and [Village Tavern](https://polyfork.dev/asset/village-tavern-4e94e3) (Medieval Village Kit), [Gabled Farmhouse](https://polyfork.dev/asset/gabled-farmhouse-c7534f) (Cozy Farm), [Small Detached House](https://polyfork.dev/asset/small-detached-house-36b4fa), [Larger Detached House](https://polyfork.dev/asset/larger-detached-house-006295) and [Farmhouse](https://polyfork.dev/asset/farmhouse-0c3d8a) (Generic World City and Countryside), [Porch-Front Cottage](https://polyfork.dev/asset/porch-front-cottage-620c29), [Two-Storey Family House](https://polyfork.dev/asset/two-storey-family-house-c63c4a), [Single-Storey Ranch House](https://polyfork.dev/asset/single-storey-ranch-house-3880ea) and [Split-Level House](https://polyfork.dev/asset/split-level-house-40fe1a) (Neighborhood Pathways kit), [Crossing Keeper's Cottage](https://polyfork.dev/asset/crossing-keeper-s-cottage-de49a4) (Countryside Railway) and [Log Cabin](https://polyfork.dev/asset/log-cabin-4fac3b) (Nature & Forest Kit).
- **Cobblemon** Pokémon models, textures and animations (897 species), and the trainer, tall trainer, short trainer, tiny trainer and Red models with their animations and Red's texture, by the Cobblemon team, licensed under [CC BY-NC 3.0](https://creativecommons.org/licenses/by-nc/3.0/). Source: <https://gitlab.com/cable-mc/cobblemon-assets>, commit `e8d71a5c`. The deployed site serves copies of these files, with Cobblemon's licence, under `cobblemon/`; they are not committed to this repository. Changes: the trainer projects are converted from Blockbench to Bedrock format and keep only their generic animations; the trainers other than Red wear original skins instead of Cobblemon's texture; riding animations are left out; Bulbasaur's battle vines are hidden; models are converted to three.js meshes in the browser.
- **Pokémon 3D API** models (`models/opt/regular/`), loaded at run time from <https://github.com/Pokemon-3D-api/assets> at commit `429de128` when that look is chosen (the default); not redistributed: none is copied into this repository or the site. These are the official games' models, © Nintendo, Creatures Inc., GAME FREAK inc. and The Pokémon Company, as uploaded to Sketchfab by third parties and collected by the Pokémon 3D API project. That repository's MIT licence does not cover them.
- The game-style look's trainers, island textures and plants, both looks' coasts, sea, motes and battle effects, the HD-2D look's pixel-art ground, rock and house textures, the houses built in code, and the rooms and items inside the houses you can enter (in both looks), are original, modelled and painted in code for this project. The items' names are the Pokémon games' own.
- **PokeAPI** data: each species' types, from `data/v2/csv/` of <https://github.com/PokeAPI/pokeapi> at commit `8ad64654`, BSD 3-Clause License, Copyright (c) 2013–2023 Paul Hallett and PokéAPI contributors. Only the type of each species is kept, in `src/gameplay/speciesTypes.js`. The type chart and the moves' names are the Pokémon games' own; their numbers are tuned for this game.
- **Draco** 3D data compression decoder (glTF build, from three.js 0.187.0), Copyright The Draco Authors, Apache License 2.0. See `public/vendor/draco/LICENSE`.
- **three.js**, MIT License, and **Vite**, MIT License.

## Disclaimer

This is an unofficial fan game, made for free and for non-commercial purposes only. It is not affiliated with, endorsed, sponsored or approved by Nintendo, Game Freak, Creatures Inc. or The Pokémon Company. Pokémon and all related names, characters and images are trademarks of their respective owners.

The project ships no ROMs. Every asset is credited in `ASSETS_CREDITS.md` and under Credits above.
