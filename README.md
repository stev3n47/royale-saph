# royale-saph

An unofficial, non-commercial Pokémon battle-royale fan remake in an HD-2D (2.5D) look: Pokémon Mystery Dungeon-style Pokémon, Gen 4 trainers and a HeartGold/SoulSilver island as pixel art in a lit 3D scene. It is built with [three.js](https://threejs.org/) and [Vite](https://vite.dev/) and served from GitHub Pages at <https://stev3n47.github.io/royale-saph/>.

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
npm run test:smoke         # Playwright smoke test (run `npx playwright install chromium` once)
```

If Playwright's own Chromium is not installed, point it at another one with `PW_CHROMIUM_PATH=/path/to/chrome npm run test:smoke`.

### Controls

- Move: WASD or arrow keys. On touch screens, a virtual joystick.
- Dodge roll: Space, or the ROLL button on touch screens.
- Pause: Esc, or the pause button on touch screens.
- Use your partner's move: J, or hold the left mouse button on the game to aim at the pointer. On touch screens, the big button named after the move. Hold to keep using it.
- Use your partner's special once its meter is full: K, or right-click on the game to aim it at the pointer. On touch screens, the SPECIAL button, which fills as the meter does.
- Mega Evolve once your partner can: R or M, or the MEGA button on touch screens.
- Throw a Poké Ball at a wild Pokémon in reach: E, or the BALL button on touch screens, greyed out while you hold no ball. With nothing in reach, or no ball, a message says so.
- Drink a potion: Q or H, or the HEAL button on touch screens.
- Pick up loot: walk over it.
- Once you are out: Spectate on the result screen. The arrow keys, A and D, or the ‹ › buttons step through the trainers left; Esc or Results goes back to the result screen.
- Sound: the volume, music and effects sliders are in the pause menu; the menus have a Sound on/off button.
- On phones and tablets, quick repeated taps and pinches don't zoom the page.

### Houses and loot

About four houses in ten can be entered, and at least one in every town. A gold gem floats over the door of each one that still holds loot, a doormat lies in front of its doorway, and the minimap marks its door in gold. Walk up to the door and the house fades away to show the room inside: a cutaway with its back wall standing, its side walls sloping down to a low front wall, floorboards, a rug, a shelf of books, a potted plant and in bigger rooms a table. Walls and furniture are solid; the doorway is the only way in or out.

Each room holds two or three items, rolled from the seed: a Poké Ball, Great Ball, Ultra Ball, Potion, Super Potion or X Speed. Walking over one picks it up. Balls and potions go in the bag at the bottom of the screen, kept for later; an X Speed works at once, making you 30% faster for 12 s. Bots go looting too, so the loot thins out over the first minutes of a match. The rooms, their furniture and the loot are part of the seeded map and simulation (`src/world/mapGen.js`, `src/gameplay/sim.js`, `src/gameplay/items.js`); the rooms are drawn by `src/world/interiors.js` and the items by `src/engine/lootViews.js`. `window.__GAME__.loot` shows how many rooms and items the match has, how many are left, which room is open and what is in your bag.

### The storm

A storm closes on the island in six phases. Each phase marks a smaller circle inside the last, waits, then shrinks to it. The first shrink starts a minute in, and after about six and a half minutes the circle is gone. The timer under the ALIVE counter counts down the wait or the shrink. On the minimap the storm is purple, the next circle is a dashed white ring, and when you are outside it a gold line points to its nearest edge.

Outside the circle you lose health: 1 HP a second in the first phase, 14 in the last and 20 once the circle has gone. The bar at the bottom of the screen shows it, and the edge of the screen glows purple while you stand in the storm. At 0 HP you are out of the match, and the feed at the top right tells who went out and in what place. The last trainer standing wins.

A Potion gives back 25 HP and a Super Potion 60. Q (or H) drinks the smallest one that makes up what you have lost, at most one a second. Bots notice each new circle within 2 to 18 seconds (a careless few only after half a minute or more), head inside it, and drink their potions when they are hurt.

When your match ends, won or lost, the world plays on behind a result screen with your place and time, and Play again starts a new match with the same trainer and partner. Once you are out you can watch the rest of the match (see Spectating). The storm is part of the seeded simulation (`src/gameplay/storm.js`). `src/world/stormView.js` draws it in whole texels: a wall of violet energy at the circle, bright where it meets the ground, and a swirling tint over the land and sea outside it. `window.__GAME__.hp`, `window.__GAME__.storm` and `window.__GAME__.result` show your health, the storm and how your match ended.

### Spectating

Once you are out, the camera holds a moment where you fell, then follows whoever knocked you out, or the trainer still in nearest you if the storm or a wild Pokémon did. When that trainer goes out, it moves on the same way to whoever knocked them out, and at the end to the winner. Spectate on the result screen puts the match in its place, with a bar at the bottom naming the trainer you watch, with their partner's portrait, health, knockouts and how many are left. The ‹ › buttons, the arrow keys or A and D step through the trainers left; Results or Esc brings the result screen back. The minimap marks the one you watch in blue, the wild Pokémon health bars are theirs, and sounds are heard from where they stand. Whom to watch is worked out in `src/gameplay/spectate.js`; `window.__GAME__.spectating` shows the id of the trainer followed, -1 while the camera holds.

### How to play and tips

How to play on the main menu explains the goal, the controls for the device (keys and mouse, or touch), battling, loot, evolving, catching, the storm and spectating (`src/ui/howToPlay.js`). In your first matches a short tip shows under the minimap when it is of use, at most one every 17 seconds: how to move and battle, where the loot is, rolling the first time you are hurt, drinking a potion when low, the special when it is ready, weakening a wild Pokémon before throwing a ball, and the storm when it first closes. Each shows once; the browser keeps which ones you have seen (localStorage), and Show tips again on the How to play screen brings them back (`src/ui/tips.js`).

### Battles

Battles are real-time, in the open, like the rest of a battle royale: there is no separate battle screen, and the match never stops for one. Every trainer's partner has one move, chosen by its first type, so Bulbasaur uses Razor Leaf, Charmander Ember and Squirtle Water Gun. The species' types come from PokeAPI's data (`src/gameplay/speciesTypes.js`, generated by `scripts/build-species-types.mjs`), and there is a move for each of the 18 types (`src/gameplay/moves.js`): most are shots that fly up to 5.5 to 7 tiles, Razor Leaf throws two leaves at once, and Tackle, Karate Chop, Bug Bite, Metal Claw and Bite are close-range strikes. Each move has its own speed, reach, damage and cooldown.

A move aims itself at the nearest rival in reach that it can hit, ringed on the ground in the move's colour; with no rival in reach, at the nearest wild Pokémon (see Catching); with neither, it goes toward the mouse pointer when you click, or the way you face. Houses, walls, furniture and trees stop moves; water does not. Damage follows the games' type chart (`src/gameplay/types.js`), softened so no matchup decides a fight on its own: super effective deals 1.5 times as much, not very effective 0.7 times and no effect 0.35 times. A dodge roll goes through moves unharmed. Numbers rise over whoever is hit, with "Super effective!" or "Not very effective…" under the ones you deal; hits that land together add up in one number, and the screen's edge flashes red when you are hit. At 0 HP a trainer is knocked out, and the one who landed the last hit gets the KO: the feed tells who knocked out whom, the counter beside ALIVE counts yours, and the result screen says who knocked you out.

A close-range strike also cuts down moves. When a strike touches a rival's shot, the shot breaks apart where they meet and the strike carries on, so a partner with Tackle or Metal Claw can swat an Ember out of the air instead of rolling away from it: "Cut!" rises over the spot when you do it, "Blocked" when a rival does it to your shot. Two strikes that meet clash and both stop, with "Clash!" over the spot. Either way a spark of the strike's type and a parry flash mark the spot, and nothing is left on the ground.

Bots keep the peace until the storm first starts to close, battling only rivals who come within a few steps. After that they see further and pick fights more readily as the circle shrinks. A bot that sees a rival in reach, or is hit, battles: it keeps to its move's range, circles its rival, aims ahead of a moving target, sometimes rolls out of the way of a move or, with a close-range strike, strikes it down, and backs off when it is hurt with no potion left; it goes after whoever hit it for a few seconds. Three bots in ten never start a battle at a distance. The storm comes first: a bot heading for the safe circle only fights on the way. Across eight seeded test matches, the first knockouts came about a minute in, half of all knockouts by just under three minutes, and a match lasted just under six minutes.

The battle is part of the seeded simulation (`src/gameplay/battle.js`). `src/engine/battleViews.js` draws the moves in whole texels, as glowing shapes in each type's colours (a leaf, a bolt, a shard, a swirl of wind, a rock...) with trails, bursts where they land and the lock-on ring; partners step forward and lunge to use their move, and trainers and partners flinch when hit, flashing white twice. Where a move lands it leaves a mark on the ground for ten seconds, drawn in whole texels on the ground's own grid and dithered away at the end (`src/engine/floorMarks.js`): a scorch with glowing embers for fire, a black star for lightning, a crater with rubble and cracks for rock, ground, fighting, steel and dragon, wet earth for water, frost for ice, scattered leaves for grass and bugs, a puddle of goo or shadow for poison, ghost, psychic, dark and fairy, and a scuff for normal and flying moves. Scorches, cracks and wet earth darken the ground under them, so its texture and shadows show through; nothing is marked on water, walls or trees. `window.__GAME__.battle` shows your move, your types, your knockouts, the moves you have cut down, your move's cooldown, how many moves are in flight and how many marks are on the ground.

### Evolving

Partners evolve mid-match, and losing a fight is a way there: a trainer earns 1 EXP for each point of damage their move deals, half an EXP for each point a rival's move deals them, and 20 more for a knockout. When the EXP fills, 90 for the first evolution and 150 for the second, their partner evolves into the next species of its line: Bulbasaur into Ivysaur, then Venusaur. Evolving heals 30% of full health, makes the partner's moves hit 15% harder each time, and takes a second, in which shots pass through the trainer and their move waits. A new species keeps its line's first type, and so its move, except where it changes (an Eevee that becomes a Vaporeon swaps Tackle for Water Gun). Lines that branch take one of their branches at random, from the match's seed. A partner with nothing left to evolve into, or none that SpriteCollab has sprites for, powers up instead, with the same heal and strength, so no pick is worse off; two evolutions or power-ups is the most. Across eight seeded test matches there were about 27 evolutions and power-ups a match, the first within half a minute of the start; trainers had a median of 38 HP as they evolved, and only 12 of 218 were knocked out in the next ten seconds.

It plays as in the games. The partner steps out in front of its trainer and turns white; its old and new shapes swap faster and faster, and light gathers on it. Then it flashes, pixelfx's mana burst in white and blue, and the new form shows as the white fades. A banner with the partner's portrait says "What? Bulbasaur is evolving!", turns to "Bulbasaur evolved into Ivysaur!" with the new portrait, and the move card takes the new face. A rival evolving nearby gets "Evolved!" or "Powered up!" over them, with the health it gained. The EVO meter under your health bar fills toward the next evolution, with a pip for each one so far, and turns gold when there are no more. Which species evolve into which comes from PokeAPI's data (`src/gameplay/evolutions.js`, generated by `scripts/build-evolutions.mjs`); the rules are in `src/gameplay/evolution.js`, and the evolution scene in `src/engine/partners.js`. The species a match's partners can evolve into load once the match's own have. `window.__GAME__.battle` also shows your partner's National Dex number, the species it is shown as, its EXP, how many times it has evolved, and how hard its moves hit.

### Specials

Each partner has a special as well as its move, chosen by the same first type: Bulbasaur's is Leaf Storm, Charmander's Fire Blast, Squirtle's Hydro Pump and Pikachu's Thunder (`SPECIALS` in `src/gameplay/moves.js`). A special is one of five kinds. A beam is one big shot that goes through everyone in its way, a barrage fans out many shots, a nova sends shots out all around its trainer, a rain brings strikes down one after another on the spot it aims at, and a dash throws its trainer forward behind a strike that goes through everyone in its way. Specials can't be cut down, and they cut down any shot their strike meets.

The special meter on the SPECIAL card fills by itself over 45 seconds, and faster with each point of damage dealt or taken. Using the special empties it, and the move waits a moment after. When yours is ready the card glows and a chime sounds; using it shows a cut-in with your partner's portrait and the special's name, and plays its effect: a ring of fire, a wave crashing, thorns, lightning, meteors and so on (`src/engine/vfx/catalog.js`). Bots use theirs on a rival in its reach, aiming ahead of one on the move. The rules are in `src/gameplay/specials.js`. `window.__GAME__.battle` shows your special and how full its meter is.

### Mega Evolution

Once a partner has evolved or powered up twice, a species with a Mega or Primal form fills its EXP once more, 120 EXP, and its trainer can then Mega Evolve it whenever they choose: "MEGA EVOLVE" shows by your move card, and R, M or the MEGA button uses it. Mega Evolving heals half of full health, makes the partner's moves hit 25% harder, makes its trainer take 15% less from rivals' moves, and takes 1.6 seconds, in which shots pass through. It works once a match. Species with two Megas, like Charizard, take one of them from the match's seed. The form shows with its SpriteCollab sprite, or with its own sprite in Mega colours where SpriteCollab has only a portrait; only forms SpriteCollab has some art of are offered. A cut-in and a banner announce yours, and a rival's nearby gets "Mega Evolved!" over them. Bots Mega Evolve in a battle once they are hurt, or wherever they are when badly hurt. The rules are in `src/gameplay/evolution.js`; `window.__GAME__.battle` shows whether your partner has a Mega, whether it is ready and which form it took.

### Catching

The wild Pokémon wander the island on open ground and run from trainers who come within 2.5 tiles. Hold a Poké Ball and walk within 6 tiles of one with nothing in the way, and a prompt shows which ball you would throw, at what, and your chance: "E Throw Great Ball at Slowpoke 70%". You throw your best ball first. The chance is the ball's (50% for a Poké Ball, 70% for a Great Ball, 90% for an Ultra Ball) times the wild Pokémon's stage: full for a first stage, 75% for a middle one and 55% for a final one.

Wild Pokémon can be battled first, as in the games. Your move aims at the nearest one when no rival is in reach, and moves that miss a rival can hit one in the way. Each has health by its stage (40, 60 or 80) and its species' types, so the type chart counts, and a health bar shows over a hurt one while you are near. A hit makes it flinch and flash. While it has more than a third of its health it fights back: a red "!" rises over it, it cries out, its health bar is outlined in red, and it comes at you to its move's reach and uses its species' move on you, a little over half as hard as a partner's and less often. It keeps at it for 7 seconds after its last hit, or until you get well out of its reach; weakened, it runs from you instead. A wild Pokémon can knock a trainer out, which the feed and the result screen tell as "Knocked out by a wild Slowpoke". Wild Pokémon never hit each other. The weaker it is, the better your chance: a Poké Ball at a first-stage Pokémon with no health left would catch 87.5% of the time, not 50%, and the prompt shows the chance as it is now. At no health it faints, "The wild Slowpoke fainted!" shows, and it goes in a puff; 30 seconds later it comes back, healed, at least 12 tiles from every trainer. Hitting one earns half an EXP for each point of damage and 8 more for a faint, and fills the special meter at half the rate a rival does. A ball still in the air when its Pokémon faints falls empty and is lost.

The ball flies, takes the Pokémon in and wobbles up to three times. If it holds, "Gotcha!" shows with the Pokémon's portrait: it becomes your partner, with its own move and special, the stage it was caught at and a chance of its own to Mega Evolve, and its EXP starts again. Your old partner goes back into the wild and runs off. If it breaks free, it runs, and the ball is gone either way. Bots catch too, out of a fight, when a wild Pokémon is at least as evolved as their own partner: they weaken a strong one with their move first, then throw, and fight back at one that turns on them. Across eight seeded test matches with 36 wild Pokémon, wild ones turned on a trainer about four times a match and landed about three hits; matches ran as long as before. The wild Pokémon and the balls are part of the seeded simulation (`src/gameplay/wild.js`); `src/engine/wildPokemon.js` and `src/engine/ballViews.js` draw them. `window.__GAME__.battle` shows how many balls are out and what one would be thrown at now.

### Sound

Music plays from the first tap or key, as browsers require: the town theme on the menus, a battle theme in a match that turns decisive when six trainers are left and to the final theme for the last two, and a victory or defeat jingle at the end. Each track loops at its composer's loop points, tracks crossfade, and the music plays quieter under the pause menu and dips under your cut-ins and fanfares.

Every move and special has its Pokémon Mystery Dungeon sound, and hits sound super effective, neutral or not very effective. Dodges, cuts and clashes, a rain's strikes and knockouts have sounds too. The Poké Balls use Pokémon Emerald's sounds for the throw, each wobble, the click of a catch, a breakout, and a partner sent out or called back. Picking up an item plays HeartGold/SoulSilver's item jingle, and your evolutions and catches get a fanfare. Pokémon cry when they come out of their ball, evolve, Mega Evolve (lower) or break free, and when you pick a starter. A roll, a meter filling, the Mega chord and the storm's alarm are synthesized. Rivals' sounds come from where they are, quieter with distance and panned left or right, and are not played beyond 22 tiles. The menus' buttons click.

The pause menu has volume, music and effects sliders, kept between visits, and the menus a Sound on/off button. Each file downloads the first time it is wanted; a match's move sounds download as it starts, and a file that fails to load stays silent. What plays when is in `src/audio/soundMap.js` and the mixer in `src/audio/audio.js`. `window.__GAME__.audio` shows whether sound is on, the music playing, and how many files loaded, failed and played.

### URL options

- `?seed=1234`: replay the same island and spawns. Without it, each match gets a new seed.
- `?debug=1`: FPS, draw calls, seed, quality tier and asset report overlay. In a match, V plays the next effect from the effect gallery at the player.
- `?quality=high|med|low`: fix the quality tier. Without it, the game starts on `high` (desktop) or `med` (touch) and drops a tier when the frame rate stays low.
- `?storm=off`: no storm. The island stays safe and the match never ends.
- `?look=stack`: the sprite-stacking preview (see below). Without it, the game uses its usual look of flat cards.

### Assets

The game runs without any asset pack: everything missing is drawn procedurally. When `public/assets/manifest.json` exists, it is validated against `schema/manifest.schema.json` and each entry loads on its own, so one broken file only replaces that entry with a placeholder. `window.__GAME__.assetReport` shows what loaded.

`VITE_ASSETS_FIXTURE=1` serves `tests/fixtures/manifest.partial.json` instead, for tests.

### Effects

- **Pixel effects** come from [pixelfx](https://github.com/patch-gg/pixelfx), installed from a pinned commit. Each effect is drawn by code, baked once into a sprite-sheet atlas in the browser and played as an upright quad at the same 32 texels per unit as the sprites. A dodge roll kicks up dust and a cut or clash plays its parry flash; the list of effects is in `src/engine/vfx/catalog.js`.
- **Glow effects** use the [Effekseer](https://effekseer.github.io/) WebGL runtime 1.80.8, vendored in `public/vendor/effekseer/`. It loads in the background after a match starts and draws over the scene before tilt-shift and bloom. Its sample effects load from a pinned commit of EffekseerForWebGL. The low tier skips it.

`window.__GAME__.vfx` shows what loaded. Every remote extra has a fallback, so the game also runs offline.

### The look

Everything is pixel art in a lit 3D scene, under a tilted camera with tilt-shift: the HD-2D island (`src/world/mapBuild.js`) in HeartGold/SoulSilver's art, with Pokémon Mystery Dungeon-style Pokémon and Gen 4 trainers drawn as pixel-art cards standing in it. Each card turns its sprite to one of eight facings as it moves, catches the light and casts a shadow, and is stretched upward by √2 so it reads at its true height under the 45° camera. Sprites are drawn at one texel per pixel, as the games do, shrinking only partners over 36 pixels and wild Pokémon over 64. Everything loads at run time from GitHub at pinned commits (credited below); none of it is copied into this repository or the site.

- **Pokémon** (`src/engine/spritePokemon.js`) are [PMDCollab's SpriteCollab](https://github.com/PMDCollab/SpriteCollab) sprites, 964 species (`src/assets/spriteCollabIndex.js`, made by `scripts/build-sprite-collab.mjs`). Each one reads its `AnimData.xml` (`src/assets/animData.js`) and its sheets (`src/assets/spriteSheets.js`): it stands with its idle animation and walks with its walk, faster when it runs; it uses its move with its attack, strike or shoot animation (or hops, if it has none), flinches with its hurt animation, and faints with its faint animation, then shrinks away. Its feet are found from its first frame, so it stands on the ground. The select screen's partner cards show SpriteCollab's portrait of each starter, with its artists named under the cards; in a match, your partner's portrait sits beside its move on the HUD, and the pause screen and the move card's tooltip credit its artists.
- **Trainers** (`src/engine/spriteTrainers.js`) are Gen 4 overworld sprites from HeartGold/SoulSilver and Platinum, 26 trainer classes cut into SpriteCollab's layout by pokemon-arena (`src/assets/arenaAssets.js`). Nine are on the select screen, the bots wear the others, and the select-screen cards show their standing frame. They walk and stand facing where they go, spin through their facings and hop for the dodge roll, throw a Poké Ball when their partner comes out, spin and drop when they lose, and hop when they win.
- **The island** uses HeartGold/SoulSilver's ground tiles for grass, paths, sand and rock, its trees as upright cards, its tall grass in two rows of swaying cards a tile, and its flowers and grass tufts scattered on the grass, more of them by paths and buildings (`src/assets/hgssEnv.js`). The buildings are HeartGold/SoulSilver's and Black/White's map models (`src/world/hgssHouses.js`): Kurt's house, Mr. Pokémon's house, an Accumula Town house, one Pokémon Center, one Poké Mart and the eight Johto Gyms. Each plot gets the model whose footprint best matches its shape, fitted to the plot, and the town is merged into one mesh per material, apart from the houses you can enter, which fade on their own.
- **Partner Pokémon** follow their trainer along the trainer's own path, as in HeartGold and SoulSilver. Your partner is the starter you picked; each bot gets a seeded one from the whole roster (`src/assets/roster.js`). A partner comes out of its trainer's Poké Ball once its sprite arrives, and faints when its trainer is beaten.
- **Wild Pokémon** (36 on the high tier, 28 on medium, 18 on low) wander the island on open ground and run from trainers who come close. They can be battled and caught (see Catching).
- **Without the art**: without SpriteCollab, no Pokémon come out; without the trainers' sheets, the trainers are sprites made in code. Without HeartGold/SoulSilver's art, the island is painted in code at 32 texels a tile (`src/assets/pixelEnv.js`): grass in clustered tones with tufts, a dirt path with pebbles and cracks, sand with wind ripples and shells, layered rock, and trees as cards, in small palettes with ordered dithering. Without the buildings, houses are built in code (`src/world/houses.js`): plastered walls on a stone footing, shingled roofs with a ridge cap, timber corners, framed doors with a step, windows with flower boxes and, on some, a brick chimney. A manifest's own tiles replace the textures painted in code.

The island stands on land shaped from the map (`src/world/terrain.js`). The map is a grid of tiles, but the coast is drawn as an outline through it: each convex corner is cut and each concave one filled at 45 degrees, so a staircase of tiles reads as a diagonal shore. Along it the land falls to the sea as sandy beaches or rock faces, stretch by stretch, and sand runs up the shore where it is a beach. Grass, dirt and sand meet along edges that step in whole texels. The sea (`src/world/water.js`) is shaded in whole texels from each point's distance to the coast: clear turquoise over the sand, deep blue further out, in bands of colour with dithered edges, caustics in the shallows, dithered surf that runs in and breaks along the shore, and single-pixel sparkles. After bloom, a colour grade (`src/engine/lighting.js`, `src/engine/post.js`) tints shadows cool and highlights warm under a warm sun, adds a little colour and contrast, and darkens the corners. Motes of dust and pollen drift in the light around the player (`src/engine/motes.js`). Trees and tall grass sway in one breeze that rolls across the island, a whole texel at a time, their shadows with them (`src/world/wind.js`). Trees standing between the camera and the player dissolve in a dither, as house shells do, so the player is never lost in a forest; their shadows stay (`src/world/seeThrough.js`).

`window.__GAME__.pokemon` shows the Pokémon source and how many species it offers, `window.__GAME__.partners` what loaded in the current match and how many partners and wild Pokémon are out, `window.__GAME__.trainers` whether the Gen 4 trainers loaded, and `window.__GAME__.hgss` the island's art and buildings.

### Sprite-stacking preview

`?look=stack` swaps in a preview of sprite stacking, also called voxel stacking or 2.5D slice stacking: models drawn as a stack of flat horizontal slices, one per layer, which line up under the tilted camera into solid little voxel models. It is a preview to compare with the usual look and is off by default.

- **Trees and tall grass** are voxel models built in code (`src/world/voxels.js`) in the colours of the island's own tree and grass art. Trees are HeartGold/SoulSilver-style conifers: a short trunk under tiers of pointed, scalloped boughs, each lit on its sunny side and dark under the tier above. Tufts of tall grass are rows of leaning blades, dark at their roots and light at their tips. Each model is a stack of slices, one quad per layer cut to that layer's voxels, read from one texture of all its layers (`src/world/stacks.js`). A few of each are built once and placed many times, turned a little and scaled, as instanced meshes. They sway in the wind, cast true shadows, and trees in the camera's way dissolve as the cards do.
- **Trainers, Pokémon and Poké Balls** keep their sprites and animations, puffed out into volumes (`src/engine/puff.js`). Each pixel gets a thickness, deepest in the middle of the body and thin at its edges, from its distance to the sprite's edge. Each frame is drawn as a stack of slices, one per row of pixels (`src/engine/stackCard.js`), and the shader keeps only the voxels within each pixel's thickness. The sprite's own pixels show on the volume's skin. Inside it, each pixel shows the body's colour there, with outlines and thin lines left out, so lines do not smear across the top. The rounded sides take the sun.
- **Houses, the ground, flowers, effects and the HUD** are as in the usual look.

Sprite stacking draws many slices on top of each other, so it costs more fill rate than flat cards. On phones it may run slower than the usual look. `window.__GAME__.look` says which look is in use.

### Retired looks

Two earlier looks were retired and their code removed; they are no longer maintained:

- **Cobblemon**: [Cobblemon](https://gitlab.com/cable-mc/cobblemon-assets)'s 3D pixel-art Pokémon and trainers on the HD-2D island, behind `?pokemon=cobblemon`.
- **Game-style**: the [Pokémon 3D API](https://github.com/Pokemon-3D-api/assets)'s models of the official games' Pokémon on a smooth island, with trainers modelled in code and [Polyfork](https://polyfork.dev/)'s houses.

The last version with both is commit `9b13735` on `main`, the merge of pull request #8; the commit after it, "Retire the Cobblemon and game-style looks", removed them. To see them again, check that version out; its README explains both looks and credits their assets:

```sh
git switch -c retired-looks 9b13735
npm install
npm run cobblemon   # optional: the Cobblemon bundle
npm run dev         # choose the look on the select screen, or add ?pokemon=cobblemon
```

To bring either back into the game, revert the retirement commit (`git log --grep "Retire the Cobblemon"` finds it) and take out again what is not wanted.

## Repository layout

- `schema/manifest.schema.json`: the asset manifest contract (JSON Schema Draft 2020-12).
- `public/assets/`: game assets and `manifest.json`.
- `tools/assets/`: the asset pipeline.
- `src/core/`, `src/gameplay/`: the fixed-step simulation, the storm (`storm.js`), battles (`battle.js`, with moves and specials in `moves.js`, the type chart in `types.js` and each species' types in `speciesTypes.js`), specials (`specials.js`), evolving and Mega Evolution (`evolution.js`, with each species' evolutions in `evolutions.js`), the wild Pokémon, battling and catching them (`wild.js`), whom to watch once you are out (`spectate.js`) and the bots (`ai.js`) included. It never imports three.js.
- `src/world/`: island generation (`mapGen.js`, plain data, rooms included); the land, coast and sea (`terrain.js`, `water.js`); its meshes (`mapBuild.js`), with HeartGold/SoulSilver's buildings (`hgssHouses.js`, loaded by `glbModels.js`) or the houses built in code (`houses.js`); the wind and see-through trees (`wind.js`, `seeThrough.js`); the sprite-stacking preview's voxel trees and grass and their slices (`voxels.js`, `stacks.js`); the rooms inside the houses you can enter (`interiors.js`); and the storm's wall and tint (`stormView.js`).
- `src/engine/`: renderer, camera, lighting, billboards, drifting motes and post-processing; `src/engine/vfx/` for effects; `spriteCard.js` (a lit pixel-art card), `look.js`, `cards.js`, `puff.js` and `stackCard.js` (the sprite-stacking preview's puffed, stacked cards), `spritePokemon.js` and `spriteTrainers.js` for Pokémon and trainers; `actorViews.js` for the trainers in a match; `species.js`, `partners.js`, `trail.js` and `wildPokemon.js` for the Pokémon in a match; `lootViews.js` for the items on the floors; `battleViews.js` for moves in flight and where they land; `ballSprites.js` and `ballViews.js` for thrown Poké Balls.
- `public/vendor/`: third-party runtime files and their licences. Engine-owned, unlike `public/assets/`.
- `src/assets/`: manifest loading, procedural placeholders, colour keying, loading from other sites (`remote.js`), which Pokémon a match has (`roster.js`), the sprite sources (`spriteCollab.js` with `spriteCollabIndex.js`, `animData.js` and `spriteSheets.js` for SpriteCollab; `arenaAssets.js` and `hgssEnv.js` for pokemon-arena's trainers and island art) and the pixel art painted in code (`pixelEnv.js`, with `noise.js`).
- `scripts/`: build and check scripts, including `build-species-types.mjs` and `build-evolutions.mjs` (regenerate `src/gameplay/speciesTypes.js` and `src/gameplay/evolutions.js` from PokeAPI's data) and `build-sprite-collab.mjs` (regenerates `src/assets/spriteCollabIndex.js` and `docs/SPRITE_CREDITS.md` from SpriteCollab's tracker and credits).
- `docs/`: `SPRITE_CREDITS.md`, everyone credited on the SpriteCollab sprites and portraits the game shows.
- `src/ui/`, `src/input/`: menus, How to play (`howToPlay.js`), HUD, first-match tips (`tips.js`) and the sound settings (`soundPanel.js`), keyboard and touch.
- `src/audio/`: what plays when (`soundMap.js`) and the Web Audio mixer (`audio.js`).
- `tests/unit/`, `tests/smoke/`, `tests/fixtures/`: Vitest, Playwright and test data.

Contributors and agents follow the rules in [`AGENTS.md`](AGENTS.md).

## Credits

Game art and audio from the asset pack are credited in `ASSETS_CREDITS.md`. The engine also uses:

- **pixelfx**, Copyright (c) 2026 Patch and Hugo Duprez, MIT License. Some of its effects adapt Sprite Fusion's pixel-art VFX (Copyright (c) 2026 Hugo Duprez, MIT) and Hollow Crown (Copyright (c) 2026 rehan-remade, MIT). See `public/vendor/pixelfx/`. The Patch Pixel font is not used.
- **Effekseer for WebGL** 1.80.8 and its sample effects (`Light`, `ToonWater`, `ToonHit`, `Blow1`, `Cure1`, `Arrow1`), Copyright (c) 2011 Effekseer Project, MIT License. See `public/vendor/effekseer/LICENSE`.
- **SpriteCollab** Pokémon sprites and portraits by [PMDCollab](https://github.com/PMDCollab/SpriteCollab), loaded at run time from GitHub at commit `92ea6d78`; not redistributed. Sprites and portraits credited to CHUNSOFT are from *Pokémon Mystery Dungeon* (Spike Chunsoft, The Pokémon Company, Nintendo); the rest are the community's work under [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/). The game names each partner's artists on the select screen and in the match, and [`docs/SPRITE_CREDITS.md`](docs/SPRITE_CREDITS.md) lists everyone credited on the 964 species it can show. Changes: the sprites are drawn as lit cards, stretched for the camera's angle.
- **Gen 4 trainers**, the island's ground tiles, trees, tall grass, rocks and flowers, and the buildings, loaded at run time from [pokemon-arena](https://github.com/stev3n47/pokemon-arena) at commit `74cc3fda`; not redistributed. They are official game art, © Nintendo, Creatures Inc. and GAME FREAK inc., which no licence covers:
  - trainer overworld sprites from Pokémon HeartGold/SoulSilver (sheet ripped by Dragoon) and Pokémon Platinum (sheet ripped by spaceemotion), from [The Spriters Resource](https://www.spriters-resource.com), cut into SpriteCollab's layout by pokemon-arena;
  - map textures from HeartGold/SoulSilver's Route 29, New Bark Town and Olivine City, ripped by Kuramapika1, from [The Models Resource](https://www.models-resource.com), packed into pokemon-arena's `assets/arena.png`;
  - HeartGold/SoulSilver and Black/White map models (the Pokémon Center, Poké Mart, the Johto Gyms, Kurt's and Mr. Pokémon's houses and an Accumula Town house), ripped by Cheesy Mac n Cheese, from [The Models Resource](https://www.models-resource.com).
- The coast, sea, motes and battle effects, the pixel-art ground, rock, tree and house textures and the trainers painted in code, the houses built in code, and the rooms and items inside the houses you can enter, are original, modelled and painted in code for this project. The items' names are the Pokémon games' own.
- **Music**: eight tracks from xDeviruchi's [16-Bit Fantasy & Adventure](https://xdeviruchi.itch.io/16-bit-fantasy-adventure-music-pack) pack, cut at the composer's loop points by pokemon-arena and loaded at run time from it at commit `74cc3fda`; not redistributed. Original music by Marllon Silva (xDeviruchi), [youtube.com/xdeviruchi](https://www.youtube.com/xdeviruchi). The pack's licence lets games use it with this credit. The pause menu gives the credit too.
- **Sound effects** loaded at run time from pokemon-arena at commit `74cc3fda`; not redistributed: Pokémon Emerald's (ripped by iteachvader) and HeartGold/SoulSilver's item jingle (ripped by spaceemotion), from [The Sounds Resource](https://www.sounds-resource.com). Official game audio, © Nintendo, Creatures Inc. and GAME FREAK inc., which no licence covers.
- **Move, hit, menu and fanfare sounds** from *Pokémon Mystery Dungeon* (Spike Chunsoft, The Pokémon Company, Nintendo), loaded at run time from PMD Origins' asset archive [audinowho/DumpAsset](https://github.com/audinowho/DumpAsset) at commit `a1dae7b1`; not redistributed. Official game audio, which no licence covers.
- **Pokémon cries** loaded at run time from [PokéAPI's cries](https://github.com/PokeAPI/cries) at commit `b3a9044b`; not redistributed. Official game audio, which no licence covers.
- **PokeAPI** data: each species' types and evolutions, from `data/v2/csv/` of <https://github.com/PokeAPI/pokeapi> at commit `8ad64654`, BSD 3-Clause License, Copyright (c) 2013–2023 Paul Hallett and PokéAPI contributors. Only each species' types and what it evolves into are kept, in `src/gameplay/speciesTypes.js` and `src/gameplay/evolutions.js`. The type chart and the moves' names are the Pokémon games' own; their numbers are tuned for this game.
- **three.js**, MIT License, and **Vite**, MIT License.

## Disclaimer

This is an unofficial fan game, made for free and for non-commercial purposes only. It is not affiliated with, endorsed, sponsored or approved by Nintendo, Game Freak, Creatures Inc. or The Pokémon Company. Pokémon and all related names, characters and images are trademarks of their respective owners.

The project ships no ROMs. Sprites, textures, models and sounds from the official games are not stored in this repository or on the site: they load at run time from the repositories credited above. Every asset is credited in `ASSETS_CREDITS.md` and under Credits above.
