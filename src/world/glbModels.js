// Loads glTF models from other sites, each within a time budget (world/hgssHouses.js). Never rejects: whatever
// does not arrive is reported and left out.
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { LOAD_BUDGET_MS } from '../assets/manifest.js';

/**
 * Loads `models` ({ name: spec }) from `url(spec)` within `budgetMs` each, turning each into what the caller keeps
 * with `prepare(gltf, spec)`. `source` names them in the warning, and `fallback` says what stands in for the
 * models that don't arrive. Returns { report: { status: 'ok'|'partial'|'failed', loaded, failed }, geometries:
 * { name: prepared } }. `load(url)` replaces the GLTFLoader, for tests.
 */
export async function loadModels({ models, url, prepare, source, fallback, budgetMs = LOAD_BUDGET_MS, load }) {
  const loader = load ?? ((u) => new GLTFLoader().setCrossOrigin('anonymous').loadAsync(u));
  const names = Object.keys(models);
  const jobs = names.map((name) => {
    let timer;
    return Promise.race([
      Promise.resolve()
        .then(() => loader(url(models[name])))
        .then((gltf) => prepare(gltf, models[name])),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), budgetMs);
      }),
    ]).finally(() => clearTimeout(timer));
  });
  const results = await Promise.allSettled(jobs);
  const geometries = {};
  const failed = [];
  results.forEach((result, i) => {
    if (result.status === 'fulfilled' && result.value) geometries[names[i]] = result.value;
    else failed.push(names[i]);
  });
  const loaded = names.length - failed.length;
  const status = failed.length === 0 ? 'ok' : loaded ? 'partial' : 'failed';
  if (failed.length) console.warn(`[models] ${source} models unavailable (${failed.join(', ')}); ${fallback}.`);
  return { report: { status, loaded, failed }, geometries };
}
