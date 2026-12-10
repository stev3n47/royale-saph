import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { loadAssets, manifestLocation, pickAnim, resolveSrc, validateManifest } from '../../src/assets/manifest.js';

const FIXTURES = fileURLToPath(new URL('../fixtures/', import.meta.url));
const BASE = '/royale-saph/';
const FIXTURE_ENV = { BASE_URL: BASE, VITE_ASSETS_FIXTURE: '1' };
const PLAIN_ENV = { BASE_URL: BASE };
const quiet = () => {};

/** Serves tests/fixtures/ at <base>__fixtures__/ like the Vite fixture plugin does. */
function fixtureFile(url) {
  const prefix = `${BASE}__fixtures__/`;
  if (!url.startsWith(prefix)) return null;
  const file = FIXTURES + url.slice(prefix.length);
  return existsSync(file) ? file : null;
}

function response(status, body = '', type = 'application/json') {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name) => (name.toLowerCase() === 'content-type' ? type : null) },
    text: async () => body,
  };
}

const fixtureFetch = async (url) => {
  const file = fixtureFile(url);
  return file ? response(200, readFileSync(file, 'utf8')) : response(404, 'not found', 'text/plain');
};

/** Stand-in for TextureLoader: reads the PNG header for its size, fails on missing files. */
const fixtureTexture = async (url) => {
  const file = fixtureFile(url);
  if (!file) throw new Error(`404 ${url}`);
  const bytes = readFileSync(file);
  if (bytes.toString('latin1', 1, 4) !== 'PNG') throw new Error(`not a PNG: ${url}`);
  return { image: { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) }, url };
};

describe('manifest location', () => {
  it('fetches <base>assets/manifest.json without a leading slash of its own', () => {
    expect(manifestLocation(PLAIN_ENV)).toEqual({ manifestUrl: '/royale-saph/assets/manifest.json', rootUrl: '/royale-saph/' });
  });

  it('resolves local paths under the asset root and leaves https URLs alone', () => {
    expect(resolveSrc('trainers/red.png', BASE, 'assets/')).toBe('/royale-saph/assets/trainers/red.png');
    expect(resolveSrc('https://cdn.example.com/a.png', BASE, 'assets/')).toBe('https://cdn.example.com/a.png');
  });
});

describe('loadAssets', () => {
  it('reports a missing manifest and falls back to procedural art', async () => {
    const result = await loadAssets({ env: PLAIN_ENV, fetchImpl: async () => response(404, 'nope', 'text/plain'), loadTexture: fixtureTexture, warn: quiet });
    expect(result.report).toEqual({ manifest: 'missing', loaded: 0, fallbacks: [] });
    expect(result.manifest).toBeNull();
  });

  it('treats an HTML page served for the manifest (SPA fallback) as missing', async () => {
    const result = await loadAssets({ env: PLAIN_ENV, fetchImpl: async () => response(200, '<!doctype html>', 'text/html'), warn: quiet });
    expect(result.report.manifest).toBe('missing');
  });

  it('treats a network error as missing', async () => {
    const result = await loadAssets({ env: PLAIN_ENV, fetchImpl: async () => { throw new Error('offline'); }, warn: quiet });
    expect(result.report.manifest).toBe('missing');
  });

  it('reports invalid JSON as invalid', async () => {
    const result = await loadAssets({ env: PLAIN_ENV, fetchImpl: async () => response(200, '{ not json'), warn: quiet });
    expect(result.report).toEqual({ manifest: 'invalid', loaded: 0, fallbacks: [] });
  });

  it('reports a manifest that fails the schema as invalid', async () => {
    const body = readFileSync(`${FIXTURES}manifest.invalid.json`, 'utf8');
    expect(validateManifest(JSON.parse(body)).ok).toBe(false);
    const result = await loadAssets({ env: PLAIN_ENV, fetchImpl: async () => response(200, body), warn: quiet });
    expect(result.report.manifest).toBe('invalid');
    expect(result.manifest).toBeNull();
  });

  it('rejects a manifest whose major version is not 1', async () => {
    const data = JSON.parse(readFileSync(`${FIXTURES}manifest.partial.json`, 'utf8'));
    data.schemaVersion = '2.0.0';
    const result = await loadAssets({ env: PLAIN_ENV, fetchImpl: async () => response(200, JSON.stringify(data)), warn: quiet });
    expect(result.report.manifest).toBe('invalid');
  });

  it('loads a partial manifest entry by entry, with a placeholder for the missing path', async () => {
    const data = JSON.parse(readFileSync(`${FIXTURES}manifest.partial.json`, 'utf8'));
    expect(validateManifest(data)).toEqual({ ok: true, errors: [] });
    expect(Object.keys(data.env)).toHaveLength(9);

    const result = await loadAssets({ env: FIXTURE_ENV, fetchImpl: fixtureFetch, loadTexture: fixtureTexture, warn: quiet });
    expect(result.report.manifest).toBe('ok');
    expect(result.report.fallbacks).toEqual(['env:tree']);
    expect(result.report.loaded).toBe(9); // 1 trainer + 8 env tiles
    expect(result.trainers[0].texture.image).toEqual({ width: 4, height: 4 });
    expect(result.trainers[0].texture.url).toBe('/royale-saph/__fixtures__/assets/trainers/fixture_trainer.png');
    expect(result.env.tree.texture).toBeNull();
    expect(result.env.grass.texture).not.toBeNull();
  });

  it('never waits past the time budget for slow entries', async () => {
    const started = Date.now();
    const result = await loadAssets({ env: FIXTURE_ENV, fetchImpl: fixtureFetch, loadTexture: () => new Promise(() => {}), budgetMs: 300, warn: quiet });
    expect(Date.now() - started).toBeLessThan(1500);
    expect(result.report.manifest).toBe('ok');
    expect(result.report.loaded).toBe(0);
    expect(result.report.fallbacks).toHaveLength(10);
  });
});

describe('pickAnim', () => {
  const walk = { anim: { rows: 8 }, texture: 'walk' };
  const idle = { anim: { rows: 1 }, texture: 'idle' };

  it('falls back from the wanted anim to Walk, then Idle, then nothing', () => {
    expect(pickAnim({ Attack: walk }, 'Attack').name).toBe('Attack');
    expect(pickAnim({ Walk: walk, Idle: idle }, 'Hurt').name).toBe('Walk');
    expect(pickAnim({ Idle: idle }, 'Hurt').name).toBe('Idle');
    expect(pickAnim({}, 'Hurt')).toBeNull();
    expect(pickAnim(undefined, 'Idle')).toBeNull();
  });
});
