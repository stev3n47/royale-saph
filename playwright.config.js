import { defineConfig, devices } from '@playwright/test';

// The smoke test runs against two `vite preview` builds made by scripts/build-smoke.mjs:
//  - default: no public/assets, so the game must run fully procedural;
//  - fixture: VITE_ASSETS_FIXTURE=1, serving tests/fixtures/manifest.partial.json.
// PW_CHROMIUM_PATH points at a local Chromium when the bundled one is not installed.
const BASE = '/royale-saph/';
const server = (name, port) => ({
  // --bypass-lock: Vite 8 allows one preview per project by default; the smoke test needs two.
  command: `npx vite preview --outDir dist/smoke/${name} --port ${port} --strictPort --host 127.0.0.1 --bypass-lock`,
  url: `http://127.0.0.1:${port}${BASE}`,
  env: { VITE_BASE: BASE },
  reuseExistingServer: !process.env.CI,
  timeout: 60_000,
});

export default defineConfig({
  testDir: 'tests/smoke',
  timeout: 90_000,
  workers: 1,
  reporter: [['list']],
  use: {
    ...devices['Desktop Chrome'],
    viewport: { width: 1280, height: 720 },
    launchOptions: {
      executablePath: process.env.PW_CHROMIUM_PATH || undefined,
      args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
    },
  },
  projects: [
    { name: 'default', use: { baseURL: `http://127.0.0.1:4173${BASE}` } },
    { name: 'fixture', use: { baseURL: `http://127.0.0.1:4174${BASE}` } },
  ],
  webServer: [server('default', 4173), server('fixture', 4174)],
});
