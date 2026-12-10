import { defineConfig } from 'vite';
import { cpSync, createReadStream, existsSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve, sep } from 'node:path';

// Test fixtures from tests/fixtures/ are served under <base>__fixtures__/ only when
// VITE_ASSETS_FIXTURE=1. Production builds never contain them.
const FIXTURE_URL_DIR = '__fixtures__/';
const MIME = { '.json': 'application/json', '.png': 'image/png', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4' };

function fixturesPlugin() {
  let fixtureDir;
  let outDir;
  let base;

  const middleware = (req, res, next) => {
    const prefix = `${base}${FIXTURE_URL_DIR}`;
    const url = (req.url || '').split('?')[0];
    if (!url.startsWith(prefix)) return next();
    const file = normalize(join(fixtureDir, decodeURIComponent(url.slice(prefix.length))));
    if (!file.startsWith(fixtureDir + sep) || !existsSync(file) || !statSync(file).isFile()) {
      res.statusCode = 404;
      return res.end('not found');
    }
    res.setHeader('Content-Type', MIME[extname(file)] || 'application/octet-stream');
    createReadStream(file).pipe(res);
  };

  return {
    name: 'royale-saph-fixtures',
    apply: () => process.env.VITE_ASSETS_FIXTURE === '1',
    configResolved(config) {
      fixtureDir = resolve(config.root, 'tests/fixtures');
      outDir = resolve(config.root, config.build.outDir);
      base = config.base;
    },
    configureServer(server) {
      server.middlewares.use(middleware);
    },
    closeBundle() {
      cpSync(fixtureDir, join(outDir, FIXTURE_URL_DIR), { recursive: true });
    },
  };
}

export default defineConfig({
  base: process.env.VITE_BASE || '/',
  // 'mpa' turns off the SPA fallback, so a missing manifest is a real 404, as on GitHub Pages.
  appType: 'mpa',
  plugins: [fixturesPlugin()],
  build: {
    target: 'es2022',
    // Keep bundles out of dist/assets/, which public/assets/ (the asset pack) owns.
    assetsDir: 'bundle',
    chunkSizeWarningLimit: 1200,
  },
  test: {
    include: ['tests/unit/**/*.test.js'],
    environment: 'node',
  },
});
