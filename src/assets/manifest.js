// Fetches public/assets/manifest.json, validates it against the shared schema,
// and loads each entry independently. Anything that fails falls back on its
// own; nothing here can hold up game start by more than LOAD_BUDGET_MS.
import Ajv2020 from 'ajv/dist/2020';
import { TextureLoader } from 'three';
import schema from '../../schema/manifest.schema.json';
import { configurePixelTexture } from './pixelTexture.js';

export const LOAD_BUDGET_MS = 5000;
export const STARTER_DEX = [1, 4, 7, 25];
const POKEMON_ANIMS = ['Idle', 'Walk'];

let validator = null;

/** Validates manifest data with Ajv2020 on its default (non-strict) settings. */
export function validateManifest(data) {
  if (!validator) validator = new Ajv2020().compile(schema);
  const ok = validator(data);
  return { ok, errors: ok ? [] : validator.errors.map((e) => `${e.instancePath || '/'} ${e.message}`) };
}

/** Where to fetch the manifest, and the root that `assetsRoot` is relative to. */
export function manifestLocation(env = import.meta.env) {
  const base = env.BASE_URL || '/';
  if (env.VITE_ASSETS_FIXTURE === '1') {
    return { manifestUrl: `${base}__fixtures__/manifest.partial.json`, rootUrl: `${base}__fixtures__/` };
  }
  return { manifestUrl: `${base}assets/manifest.json`, rootUrl: base };
}

/** Local paths resolve under the asset root; remote https:// URLs load as-is. */
export function resolveSrc(src, rootUrl, assetsRoot) {
  return /^https:\/\//.test(src) ? src : `${rootUrl}${assetsRoot}${src}`;
}

/** Pokémon anim fallback order: the wanted anim, then Walk, then Idle; null means a static placeholder. */
export function pickAnim(loadedAnims, wanted) {
  for (const name of [wanted, 'Walk', 'Idle']) {
    if (loadedAnims?.[name]) return { name, ...loadedAnims[name] };
  }
  return null;
}

function withTimeout(promise, ms, label) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`timed out after ${Math.round(ms)} ms (${label})`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

let textureLoader = null;

/** Loads one image as a pixel-art texture. Remote URLs are requested with CORS. */
export function loadPixelTexture(url) {
  if (!textureLoader) textureLoader = new TextureLoader().setCrossOrigin('anonymous');
  return new Promise((resolve, reject) => {
    textureLoader.load(url, (texture) => resolve(configurePixelTexture(texture)), undefined, () => reject(new Error(`could not load ${url}`)));
  });
}

/**
 * @returns {Promise<{
 *   report: { manifest: 'ok'|'missing'|'invalid', loaded: number, fallbacks: string[] },
 *   manifest: object|null, rootUrl: string,
 *   trainers: { def: object, texture: object|null, portraitUrl: string|null }[],
 *   env: Record<string, { def: object, texture: object|null }>,
 *   pokemon: { def: object, anims: Record<string, { anim: object, texture: object }>, cry: object|null }[],
 * }>}
 */
export async function loadAssets({
  env = import.meta.env,
  fetchImpl = (...args) => fetch(...args),
  loadTexture = loadPixelTexture,
  budgetMs = LOAD_BUDGET_MS,
  now = () => performance.now(),
  warn = (...args) => console.warn(...args),
} = {}) {
  const started = now();
  const report = { manifest: 'missing', loaded: 0, fallbacks: [] };
  const { manifestUrl, rootUrl } = manifestLocation(env);
  const result = { report, manifest: null, rootUrl, trainers: [], env: {}, pokemon: [] };

  let data;
  try {
    const response = await withTimeout(
      fetchImpl(manifestUrl, { headers: { Accept: 'application/json' }, cache: 'no-cache' }),
      budgetMs,
      'manifest',
    );
    const type = response.headers?.get?.('content-type') ?? '';
    if (!response.ok || type.includes('text/html')) {
      warn(`[assets] No manifest at ${manifestUrl} (HTTP ${response.status}). Using procedural art.`);
      return result;
    }
    const text = await withTimeout(response.text(), Math.max(1, budgetMs - (now() - started)), 'manifest body');
    try {
      data = JSON.parse(text);
    } catch {
      report.manifest = 'invalid';
      warn(`[assets] ${manifestUrl} is not valid JSON. Using procedural art.`);
      return result;
    }
  } catch (err) {
    warn(`[assets] Manifest unavailable (${err.message}). Using procedural art.`);
    return result;
  }

  const major = typeof data?.schemaVersion === 'string' ? Number(data.schemaVersion.split('.')[0]) : NaN;
  if (major !== 1) {
    report.manifest = 'invalid';
    warn(`[assets] Manifest schemaVersion ${data?.schemaVersion} is not 1.x. Using procedural art.`);
    return result;
  }
  const { ok, errors } = validateManifest(data);
  if (!ok) {
    report.manifest = 'invalid';
    warn(`[assets] Manifest fails the schema (${errors.slice(0, 5).join('; ')}). Using procedural art.`);
    return result;
  }
  report.manifest = 'ok';
  result.manifest = data;

  const remaining = Math.max(250, budgetMs - (now() - started));
  const resolve = (src) => resolveSrc(src, rootUrl, data.assetsRoot);
  const failures = [];
  const jobs = [];
  const job = (id, src, assign) => {
    jobs.push(
      withTimeout(Promise.resolve().then(() => loadTexture(resolve(src))), remaining, id).then(
        (texture) => {
          report.loaded++;
          assign(texture);
        },
        (err) => {
          report.fallbacks.push(id);
          failures.push(`${id}: ${err.message}`);
        },
      ),
    );
  };

  result.trainers = data.trainers.map((def) => ({
    def,
    texture: null,
    portraitUrl: def.portrait?.src ? resolve(def.portrait.src) : null,
  }));
  for (const trainer of result.trainers) job(`trainer:${trainer.def.id}`, trainer.def.src, (t) => (trainer.texture = t));

  for (const [key, def] of Object.entries(data.env)) {
    const entry = (result.env[key] = { def, texture: null });
    job(`env:${key}`, def.src, (t) => (entry.texture = t));
  }

  for (const def of data.pokemon.filter((p) => STARTER_DEX.includes(p.dex))) {
    const cry = def.cry
      ? { ogg: def.cry.ogg ? resolve(def.cry.ogg) : null, m4a: def.cry.m4a ? resolve(def.cry.m4a) : null }
      : null;
    const entry = { def, anims: {}, cry };
    result.pokemon.push(entry);
    for (const name of POKEMON_ANIMS) {
      const anim = def.anims[name];
      if (anim) job(`pokemon:${def.id}:${name}`, anim.src, (t) => (entry.anims[name] = { anim, texture: t }));
    }
  }

  await Promise.allSettled(jobs);
  report.fallbacks.sort();
  if (failures.length) warn(`[assets] ${failures.length} entries use placeholders:\n  ${failures.join('\n  ')}`);
  return result;
}
