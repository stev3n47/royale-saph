# royale-saph

An unofficial, non-commercial Pokémon battle-royale fan remake with an HD-2D (2.5D) look: pixel-art sprites and tiles in a lit 3D scene. It is built with [three.js](https://threejs.org/) and [Vite](https://vite.dev/) and served from GitHub Pages at <https://stev3n47.github.io/royale-saph/>.

## Development

You need Node.js and npm.

```sh
npm install       # install dependencies
npm run dev       # start the dev server
npm run build     # build the site into dist/
npm run preview   # serve the built site locally
```

## Repository layout

- `schema/manifest.schema.json`: the asset manifest contract (JSON Schema Draft 2020-12).
- `public/assets/`: game assets and `manifest.json`.
- `tools/assets/`: the asset pipeline.
- `src/`: engine and game code.

Contributors and agents follow the rules in [`AGENTS.md`](AGENTS.md).

## Disclaimer

This is an unofficial fan game, made for free and for non-commercial purposes only. It is not affiliated with, endorsed, sponsored or approved by Nintendo, Game Freak, Creatures Inc. or The Pokémon Company. Pokémon and all related names, characters and images are trademarks of their respective owners.

The project ships no ROMs. Every asset is credited in `ASSETS_CREDITS.md`.
