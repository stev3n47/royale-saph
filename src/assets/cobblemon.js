// Partner Pokémon models from Cobblemon's asset repository (https://gitlab.com/cable-mc/cobblemon-assets,
// CC BY-NC 3.0, by the Cobblemon team): Bedrock geometry, animations and pixel-art textures, read at a
// pinned commit through GitLab's file API, which serves them with CORS. They load in the background and
// never hold up the game; if they don't arrive, the match simply has no partners.
import { parseAnimations } from '../engine/bedrock/animation.js';
import { geometryOf } from '../engine/bedrock/model.js';

export const COBBLEMON = {
  project: 31589656, // cable-mc/cobblemon-assets
  commit: 'e8d71a5c0132fead873b3c87c61913db7625eba4',
  repository: 'https://gitlab.com/cable-mc/cobblemon-assets',
  license: 'https://creativecommons.org/licenses/by-nc/3.0/',
};

/** Background budget per species: they arrive after the match has started at the latest. */
export const PARTNER_LOAD_MS = 20000;
/** Requests in flight at once. GitLab throttles bursts of unauthenticated requests from one address. */
export const MAX_REQUESTS = 4;

const GEN1 = 'blockbench/pokemon/gen1/';

/**
 * Models for the starters (assets/library.js STARTERS). `layers` are animated texture layers that
 * Cobblemon draws over the base, such as Charmander's tail flame; `emissive` ones glow.
 */
export const PARTNER_MODELS = {
  // Cobblemon shows the vines only in battle poses.
  bulbasaur: { dir: `${GEN1}0001_bulbasaur/`, geo: 'bulbasaur_male.geo.json', animation: 'bulbasaur.animation.json', texture: 'bulbasaur.png', hide: ['vines'] },
  charmander: {
    dir: `${GEN1}0004_charmander/`,
    geo: 'charmander.geo.json',
    animation: 'charmander.animation.json',
    texture: 'charmander.png',
    layers: [{ frames: ['charmander_flame1.png', 'charmander_flame2.png', 'charmander_flame3.png', 'charmander_flame4.png'], fps: 8, emissive: true }],
  },
  squirtle: { dir: `${GEN1}0007_squirtle/`, geo: 'squirtle.geo.json', animation: 'squirtle.animation.json', texture: 'squirtle.png' },
  pikachu: { dir: `${GEN1}0025_pikachu/`, geo: 'pikachu_male.geo.json', animation: 'pikachu.animation.json', texture: 'pikachu.png' },
};

/** The file at `path` in the repository, at the pinned commit. */
export function cobblemonUrl(path) {
  return `https://gitlab.com/api/v4/projects/${COBBLEMON.project}/repository/files/${encodeURIComponent(path)}/raw?ref=${COBBLEMON.commit}`;
}

async function fetchJson(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

async function loadImage(url) {
  const image = new Image();
  image.crossOrigin = 'anonymous';
  image.src = url;
  await image.decode();
  return image;
}

function withTimeout(promise, ms) {
  let timer;
  return Promise.race([promise, new Promise((_, reject) => (timer = setTimeout(() => reject(new Error(`timed out after ${ms} ms`)), ms)))]).finally(() =>
    clearTimeout(timer),
  );
}

/** Wraps `fn` so that at most `limit` calls run at a time. */
export function limitConcurrency(fn, limit) {
  let running = 0;
  const queue = [];
  const next = () => {
    if (running >= limit || !queue.length) return;
    running++;
    const { args, resolve, reject } = queue.shift();
    Promise.resolve()
      .then(() => fn(...args))
      .then(resolve, reject)
      .finally(() => {
        running--;
        next();
      });
  };
  return (...args) =>
    new Promise((resolve, reject) => {
      queue.push({ args, resolve, reject });
      next();
    });
}

async function loadOne(def, load) {
  const url = (file) => load.url(`${def.dir}${file}`);
  const [geo, animationJson, image, layers] = await Promise.all([
    load.json(url(def.geo)),
    load.json(url(def.animation)),
    load.image(url(def.texture)),
    Promise.all((def.layers ?? []).map(async (layer) => ({ ...layer, frames: await Promise.all(layer.frames.map((file) => load.image(url(file)))) }))),
  ]);
  geometryOf(geo); // throws early on a file that isn't Bedrock geometry
  const skipped = [];
  const animations = parseAnimations(animationJson, skipped);
  return { geo, animations, image, layers, skipped, hide: def.hide ?? [] };
}

/**
 * Starts loading partner models for `species` (ids in PARTNER_MODELS). Returns { report, done } at once:
 * `report` fills in as models arrive ({ status: 'loading'|'ok'|'partial'|'failed', loaded, failed, skipped }),
 * and `done` resolves, never rejects, to { report, models: { [id]: { geo, animations, image, layers } } }.
 */
export function loadPartnerModels({ species = Object.keys(PARTNER_MODELS), budgetMs = PARTNER_LOAD_MS, load = {} } = {}) {
  const given = { url: cobblemonUrl, json: fetchJson, image: loadImage, ...load };
  const gate = limitConcurrency((fn, url) => fn(url), MAX_REQUESTS); // one queue for every request
  const loaders = { url: given.url, json: (url) => gate(given.json, url), image: (url) => gate(given.image, url) };
  const report = { status: 'loading', loaded: 0, failed: [], skipped: 0 };
  const models = {};
  const done = Promise.allSettled(
    species.map((id) =>
      withTimeout(loadOne(PARTNER_MODELS[id], loaders), budgetMs).then(
        (model) => {
          models[id] = model;
          report.loaded++;
          report.skipped += model.skipped.length;
        },
        (err) => {
          report.failed.push(id);
          console.warn(`[partners] ${id} unavailable: ${err.message}`);
        },
      ),
    ),
  ).then(() => {
    report.status = report.failed.length === 0 ? 'ok' : report.loaded ? 'partial' : 'failed';
    return { report, models };
  });
  return { report, done };
}
