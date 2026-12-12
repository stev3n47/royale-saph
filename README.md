# royale-saph

An unofficial, non-commercial Pokémon battle-royale fan remake with an HD-2D (2.5D) look: pixel-art sprites and tiles in a lit 3D scene. It is built with [three.js](https://threejs.org/) and [Vite](https://vite.dev/) and served from GitHub Pages at <https://stev3n47.github.io/royale-saph/>.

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
- Storm preview (visual only): F2.

### URL options

- `?seed=1234`: replay the same island and spawns. Without it, each match gets a new seed.
- `?debug=1`: FPS, draw calls, seed, quality tier and asset report overlay. In a match, V plays the next effect from the effect gallery at the player.
- `?quality=high|med|low`: fix the quality tier. Without it, the game starts on `high` (desktop) or `med` (touch) and drops a tier when the frame rate stays low.
- `?storm=preview`: start with the storm preview on.

### Assets

The game runs without any asset pack: everything missing is drawn procedurally. When `public/assets/manifest.json` exists, it is validated against `schema/manifest.schema.json` and each entry loads on its own, so one broken file only replaces that entry with a placeholder. `window.__GAME__.assetReport` shows what loaded.

`VITE_ASSETS_FIXTURE=1` serves `tests/fixtures/manifest.partial.json` instead, for tests.

### Effects and props

- **Pixel effects** come from [pixelfx](https://github.com/patch-gg/pixelfx), installed from a pinned commit. Each effect is drawn by code, baked once into a sprite-sheet atlas in the browser and played as an upright quad at the same 32 texels per unit as the sprites. A dodge roll kicks up dust; the list of effects is in `src/engine/vfx/catalog.js`.
- **Glow effects** use the [Effekseer](https://effekseer.github.io/) WebGL runtime 1.80.8, vendored in `public/vendor/effekseer/`. It loads in the background after a match starts and draws over the scene before tilt-shift and bloom. Its sample effects load from a pinned commit of EffekseerForWebGL. The low tier skips it.
- **Trees, bushes and rocks** are low-poly models from [Polyfork](https://polyfork.dev/), loaded from its CDN within the same 5 s budget as the asset pack and drawn as instanced meshes. Without them, the tree tiles use sprites.
- **Partner Pokémon** follow their trainer along the trainer's own path, as in HeartGold and SoulSilver. Your partner is the starter you picked; the other trainers get a seeded one. The models, textures and animations are [Cobblemon](https://gitlab.com/cable-mc/cobblemon-assets)'s Blockbench files for Bulbasaur, Charmander, Squirtle and Pikachu. They load in the background from GitLab's API at a pinned commit, up to 4 requests at a time and 20 s per species. Partners appear with a puff of smoke once their species arrives; a species that fails to load has no partner. `src/engine/bedrock/` turns the Bedrock geometry into one skinned mesh per partner and plays its animations, including the Molang expressions they use.

`window.__GAME__.vfx`, `window.__GAME__.props` and `window.__GAME__.partners` show what loaded. Every remote extra has a fallback, so the game also runs offline.

## Repository layout

- `schema/manifest.schema.json`: the asset manifest contract (JSON Schema Draft 2020-12).
- `public/assets/`: game assets and `manifest.json`.
- `tools/assets/`: the asset pipeline.
- `src/core/`, `src/gameplay/`: the fixed-step simulation. It never imports three.js.
- `src/world/`: island generation (`mapGen.js`, plain data), its meshes (`mapBuild.js`) and 3D props (`props.js`).
- `src/engine/`: renderer, camera, lighting, billboards and post-processing; `src/engine/vfx/` for effects; `partners.js` and `trail.js` for partner Pokémon, drawn with `src/engine/bedrock/` (Bedrock geometry, animation and Molang).
- `public/vendor/`: third-party runtime files and their licences. Engine-owned, unlike `public/assets/`.
- `src/assets/`: manifest loading, procedural placeholders, colour keying and the Cobblemon model loader (`cobblemon.js`).
- `src/ui/`, `src/input/`, `src/audio/`: menus and HUD, keyboard and touch, the cry stub.
- `tests/unit/`, `tests/smoke/`, `tests/fixtures/`: Vitest, Playwright and test data.

Contributors and agents follow the rules in [`AGENTS.md`](AGENTS.md).

## Credits

Game art and audio from the asset pack are credited in `ASSETS_CREDITS.md`. The engine also uses:

- **pixelfx**, Copyright (c) 2026 Patch and Hugo Duprez, MIT License. Some of its effects adapt Sprite Fusion's pixel-art VFX (Copyright (c) 2026 Hugo Duprez, MIT) and Hollow Crown (Copyright (c) 2026 rehan-remade, MIT). See `public/vendor/pixelfx/`. The Patch Pixel font is not used.
- **Effekseer for WebGL** 1.80.8 and its sample effects (`Light`, `ToonWater`, `ToonHit`, `Blow1`, `Cure1`, `Arrow1`), Copyright (c) 2011 Effekseer Project, MIT License. See `public/vendor/effekseer/LICENSE`.
- **Polyfork** models, CC BY 4.0, loaded from polyfork.dev, not redistributed: [Broadleaf Oak](https://polyfork.dev/asset/broadleaf-oak-997c22), [Tall Pine Tree](https://polyfork.dev/asset/tall-pine-tree-ab4108), [Young Pine](https://polyfork.dev/asset/young-pine-0d7695), [Round Bush](https://polyfork.dev/asset/round-bush-cd2ac0) and [Large Boulder](https://polyfork.dev/asset/large-boulder-a29b99), by Polyfork. Terms: <https://polyfork.dev/licensing>.
- **Cobblemon** models, textures and animations for Bulbasaur, Charmander, Squirtle and Pikachu, by the Cobblemon team, licensed under [CC BY-NC 3.0](https://creativecommons.org/licenses/by-nc/3.0/). Source: <https://gitlab.com/cable-mc/cobblemon-assets>, commit `e8d71a5c`. They are loaded from GitLab, not redistributed, and converted to three.js meshes in the browser; otherwise they are unmodified, except that Bulbasaur's battle vines are hidden.
- **three.js**, MIT License, and **Vite**, MIT License.

## Disclaimer

This is an unofficial fan game, made for free and for non-commercial purposes only. It is not affiliated with, endorsed, sponsored or approved by Nintendo, Game Freak, Creatures Inc. or The Pokémon Company. Pokémon and all related names, characters and images are trademarks of their respective owners.

The project ships no ROMs. Every asset is credited in `ASSETS_CREDITS.md` and under Credits above.
