#!/usr/bin/env node
// Builds the two sites the Playwright smoke test runs against:
//   dist/smoke/default  - no asset pack, so the game must be fully procedural
//   dist/smoke/fixture  - VITE_ASSETS_FIXTURE=1, serving tests/fixtures/manifest.partial.json
import { build } from 'vite';

const BASE = '/royale-saph/';

for (const [name, fixture] of [['default', false], ['fixture', true]]) {
  process.env.VITE_BASE = BASE;
  if (fixture) process.env.VITE_ASSETS_FIXTURE = '1';
  else delete process.env.VITE_ASSETS_FIXTURE;
  await build({ logLevel: 'warn', build: { outDir: `dist/smoke/${name}`, emptyOutDir: true } });
  console.log(`built dist/smoke/${name} (base ${BASE}${fixture ? ', fixture manifest' : ''})`);
}
