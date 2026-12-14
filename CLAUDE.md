# Agent contract

Rules for every contributor and agent working in this repo. `AGENTS.md` and `CLAUDE.md` are identical copies: change both together, in the same commit.

The project is a non-commercial Pokémon battle-royale fan remake in two looks: an HD-2D (2.5D) sprite look (the default), with pixel-art sprites and tiles in a lit 3D scene, and a smooth game-style 3D look. It is built with three.js and Vite and served from GitHub Pages at `/royale-saph/`.

## Contract

- `public/assets/manifest.json` validates against `schema/manifest.schema.json` (JSON Schema Draft 2020-12, manifest `schemaVersion` 1.x).
- Never edit the schema on a feature branch. Propose schema changes in the PR description.

## Ownership

These rules apply after the initial wipe PR.

- **Asset branches** touch only `public/assets/**`, `tools/assets/**` and `ASSETS_CREDITS.md`.
- **Engine branches** touch everything else, except those paths and the schema.

## Paths

- Local fetches use `${import.meta.env.BASE_URL}${manifest.assetsRoot}${src}`. Never start a path with `/`.
- Remote `https://` URLs load directly, with `crossOrigin = 'anonymous'`.

## Validation

- Validate against Draft 2020-12 with `import Ajv2020 from 'ajv/dist/2020'`.
- Plain Node ESM scripts must write `'ajv/dist/2020.js'`: Ajv has no `exports` map, so Node cannot resolve the extensionless path. Vite and Vitest accept both.
- Keep Ajv on its default settings. `strict: true` rejects the schema (`strictRequired` on `env`).

## three.js

- Pinned at `0.187.0`.
- Use `PCFShadowMap`. `PCFSoftShadowMap` was removed in r186.
- Use `Timer`, not `Clock`.
- Use ESM imports from `'three'` and `'three/addons/...'`.

## Pixel art (the HD-2D look)

- Textures use `NearestFilter`, `generateMipmaps = false` and `SRGBColorSpace`.
- Cutouts use `alphaTest: 0.5`.
- `PPU = 32`: 1 world unit = 32 texels = 1 tile.
- Sprite sheet rows index top to bottom: `offset.y = (rows - 1 - rowIndex) / rows`.

## Smooth textures (the game-style look)

- Textures use `LinearFilter`, mipmaps and `SRGBColorSpace`, through `smoothTexture()` in `src/assets/gameTextures.js`.
- Pixel-art textures stay nearest-filtered in either look.

## Simulation

- Simulation code (`src/core`, `src/gameplay`) never imports `three`.
- The simulation runs at a fixed 60 Hz step with a seeded RNG.
- A 2D simulation position `(x, y)` renders at `(x, 0, y)`.

## Legal

- The project is non-commercial.
- Credit every asset.
- No ROMs.
- Show the unofficial fan-game notice in the UI and in the README.
