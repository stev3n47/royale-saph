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
- `?debug=1`: FPS, draw calls, seed, quality tier and asset report overlay.
- `?quality=high|med|low`: fix the quality tier. Without it, the game starts on `high` (desktop) or `med` (touch) and drops a tier when the frame rate stays low.
- `?storm=preview`: start with the storm preview on.

### Assets

The game runs without any asset pack: everything missing is drawn procedurally. When `public/assets/manifest.json` exists, it is validated against `schema/manifest.schema.json` and each entry loads on its own, so one broken file only replaces that entry with a placeholder. `window.__GAME__.assetReport` shows what loaded.

`VITE_ASSETS_FIXTURE=1` serves `tests/fixtures/manifest.partial.json` instead, for tests.

## Repository layout

- `schema/manifest.schema.json`: the asset manifest contract (JSON Schema Draft 2020-12).
- `public/assets/`: game assets and `manifest.json`.
- `tools/assets/`: the asset pipeline.
- `src/core/`, `src/gameplay/`: the fixed-step simulation. It never imports three.js.
- `src/world/`: island generation (`mapGen.js`, plain data) and its meshes (`mapBuild.js`).
- `src/engine/`: renderer, camera, lighting, billboards and post-processing.
- `src/assets/`: manifest loading, procedural placeholders and colour keying.
- `src/ui/`, `src/input/`, `src/audio/`: menus and HUD, keyboard and touch, the cry stub.
- `tests/unit/`, `tests/smoke/`, `tests/fixtures/`: Vitest, Playwright and test data.

Contributors and agents follow the rules in [`AGENTS.md`](AGENTS.md).

## Disclaimer

This is an unofficial fan game, made for free and for non-commercial purposes only. It is not affiliated with, endorsed, sponsored or approved by Nintendo, Game Freak, Creatures Inc. or The Pokémon Company. Pokémon and all related names, characters and images are trademarks of their respective owners.

The project ships no ROMs. Every asset is credited in `ASSETS_CREDITS.md`.
