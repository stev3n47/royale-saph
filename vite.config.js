import { defineConfig } from 'vite';
import { cpSync, createReadStream, existsSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve, sep } from 'node:path';

const MIME = { '.json': 'application/json', '.png': 'image/png', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4' };

/** Serves `dir` under <base>`urlDir` in dev and copies it into the build there, when `enabled()` says so. */
function serveDirPlugin({ name, dir, urlDir, enabled }) {
  let root;
  let outDir;
  let base;

  const middleware = (req, res, next) => {
    const prefix = `${base}${urlDir}`;
    const url = (req.url || '').split('?')[0];
    if (!url.startsWith(prefix)) return next();
    const file = normalize(join(root, decodeURIComponent(url.slice(prefix.length))));
    if (!file.startsWith(root + sep) || !existsSync(file) || !statSync(file).isFile()) {
      res.statusCode = 404;
      return res.end('not found');
    }
    res.setHeader('Content-Type', MIME[extname(file)] || 'application/octet-stream');
    createReadStream(file).pipe(res);
  };

  return {
    name,
    apply: enabled,
    configResolved(config) {
      root = resolve(config.root, dir);
      outDir = resolve(config.root, config.build.outDir);
      base = config.base;
    },
    configureServer(server) {
      server.middlewares.use(middleware);
    },
    closeBundle() {
      cpSync(root, join(outDir, urlDir), { recursive: true });
    },
  };
}

// Test fixtures from tests/fixtures/ are served under <base>__fixtures__/ only when
// VITE_ASSETS_FIXTURE=1. Production builds never contain them.
const fixtures = serveDirPlugin({
  name: 'royale-saph-fixtures',
  dir: 'tests/fixtures',
  urlDir: '__fixtures__/',
  enabled: () => process.env.VITE_ASSETS_FIXTURE === '1',
});

// The Cobblemon bundle made by `npm run cobblemon` (scripts/fetch-cobblemon.mjs), under <base>cobblemon/.
// Without it, the game loads a few models from GitLab instead. VITE_COBBLEMON=0 leaves it out.
const cobblemon = serveDirPlugin({
  name: 'royale-saph-cobblemon',
  dir: '.cache/cobblemon/site',
  urlDir: 'cobblemon/',
  enabled: () => process.env.VITE_COBBLEMON !== '0' && existsSync('.cache/cobblemon/site/index.json'),
});

export default defineConfig({
  base: process.env.VITE_BASE || '/',
  // 'mpa' turns off the SPA fallback, so a missing manifest is a real 404, as on GitHub Pages.
  appType: 'mpa',
  plugins: [fixtures, cobblemon],
  // The Cobblemon cache holds thousands of files that are served, never imported.
  server: { watch: { ignored: ['**/.cache/**'] } },
  build: {
    target: 'es2022',
    // Keep bundles out of dist/assets/, which public/assets/ (the asset pack) owns.
    assetsDir: 'bundle',
    chunkSizeWarningLimit: 1200,
    // three.js in a chunk of its own: it changes far less often than the game, so it stays cached between deploys.
    rolldownOptions: {
      output: { codeSplitting: { groups: [{ name: 'three', test: /node_modules[\\/]three[\\/]/ }] } },
    },
  },
  test: {
    include: ['tests/unit/**/*.test.js'],
    environment: 'node',
  },
});
