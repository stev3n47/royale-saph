// Pokémon and trainer models from Cobblemon's asset repository (https://gitlab.com/cable-mc/cobblemon-assets,
// CC BY-NC 3.0, by the Cobblemon team): Bedrock geometry, animations and pixel-art textures at a pinned commit.
//
// Built sites carry a bundle made by scripts/fetch-cobblemon.mjs under cobblemon/, with an index of every
// species. Without it, the game falls back to GitLab's file API, which serves files with CORS but throttles
// bursts, so the fallback offers only the starters and the trainers. Models load in the background and never
// hold up the game; whatever fails to arrive is simply left out.
import { createRng } from '../core/rng.js';
import { describeSpecies } from './cobblemonCatalog.js';
import { parseAnimations } from '../engine/bedrock/animation.js';
import { bbmodelAnimations, bbmodelGeometry } from '../engine/bedrock/bbmodel.js';

export const COBBLEMON = {
  project: 31589656, // cable-mc/cobblemon-assets
  commit: 'e8d71a5c0132fead873b3c87c61913db7625eba4',
  repository: 'https://gitlab.com/cable-mc/cobblemon-assets',
  license: 'https://creativecommons.org/licenses/by-nc/3.0/',
};

/**
 * Budget per request, counted from when it starts, not while it waits its turn: a match asks for dozens of
 * models at once, and on a slow device the last ones start well after the first.
 */
export const REQUEST_MS = 15000;
/** Requests in flight at once to GitLab, which throttles bursts of unauthenticated requests from one address. */
export const MAX_REQUESTS = 4;
const BUNDLE_REQUESTS = 8;

/**
 * Trainer models, kept in the repository only as Blockbench projects. The four body types get skins painted
 * by assets/trainerSkins.js; Red keeps Cobblemon's texture. The projects also hold a "hasty" variant of each
 * animation, under the same short names, so only one set is kept.
 */
export const TRAINER_MODELS = {
  trainer: { bbmodel: 'blockbench/npcs/trainer.bbmodel', animationPrefix: 'animation.trainer_generic.' },
  trainertall: { bbmodel: 'blockbench/npcs/trainertall.bbmodel', animationPrefix: 'animation.trainer_generic.' },
  trainershort: { bbmodel: 'blockbench/npcs/trainershort.bbmodel', animationPrefix: 'animation.trainer_generic.' },
  trainertiny: { bbmodel: 'blockbench/npcs/trainertiny.bbmodel', animationPrefix: 'animation.trainer_generic.' },
  red: { bbmodel: 'blockbench/npcs/red/red.bbmodel', texture: 'blockbench/npcs/red/red.png' },
};

const GEN1 = 'blockbench/pokemon/gen1/';
/** The starters (assets/library.js STARTERS), for when there is no bundle. */
export const STARTER_MODELS = {
  bulbasaur: { id: 'bulbasaur', dex: 1, dir: `${GEN1}0001_bulbasaur/`, geo: 'bulbasaur_male.geo.json', animation: 'bulbasaur.animation.json', texture: 'bulbasaur.png' },
  charmander: {
    id: 'charmander',
    dex: 4,
    dir: `${GEN1}0004_charmander/`,
    geo: 'charmander.geo.json',
    animation: 'charmander.animation.json',
    texture: 'charmander.png',
    layers: [{ frames: ['charmander_flame1.png', 'charmander_flame2.png', 'charmander_flame3.png', 'charmander_flame4.png'], fps: 8, emissive: true }],
  },
  squirtle: { id: 'squirtle', dex: 7, dir: `${GEN1}0007_squirtle/`, geo: 'squirtle.geo.json', animation: 'squirtle.animation.json', texture: 'squirtle.png' },
  pikachu: { id: 'pikachu', dex: 25, dir: `${GEN1}0025_pikachu/`, geo: 'pikachu_male.geo.json', animation: 'pikachu.animation.json', texture: 'pikachu.png' },
};

/** Parts Cobblemon shows only in some poses, which the game leaves out. */
const HIDE = { bulbasaur: ['vines'] };

/** The file at `path` in the repository, at the pinned commit, from GitLab. */
export function cobblemonUrl(path) {
  return `https://gitlab.com/api/v4/projects/${COBBLEMON.project}/repository/files/${encodeURIComponent(path)}/raw?ref=${COBBLEMON.commit}`;
}

/** The file at `path` in this site's bundle. */
export function bundleUrl(path) {
  return `${import.meta.env?.BASE_URL ?? '/'}cobblemon/${path}`;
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

export function withTimeout(promise, ms) {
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

/** An animation file without its riding animations, which the game never plays. */
function withoutRiding(json) {
  if (!json?.animations) return json;
  return { ...json, animations: Object.fromEntries(Object.entries(json.animations).filter(([name]) => !/\.ride_/.test(name))) };
}

const imageSize = (image) => [image.naturalWidth ?? image.width, image.naturalHeight ?? image.height];

/**
 * Opens the Cobblemon models: the bundle if this site has one, GitLab otherwise. Returns at once:
 * - `ready` resolves once the roster is known (never rejects);
 * - `info` = { source: 'loading'|'bundle'|'gitlab', pokemon, trainers }, counts of what can be loaded;
 * - `roster()` lists species entries; `species(id)` and `trainer(id)` load models (cached promises).
 * `load` replaces the { json, image } fetchers, for tests.
 */
export function openCobblemon({ load = {}, budgetMs = REQUEST_MS } = {}) {
  const fetchers = { json: fetchJson, image: loadImage, ...load };
  const info = { source: 'loading', pokemon: 0, trainers: 0 };
  let url = cobblemonUrl;
  const timed = (fn, u) => withTimeout(fn(u), budgetMs);
  let gate = limitConcurrency(timed, MAX_REQUESTS);
  let pokemon = new Map(Object.entries(STARTER_MODELS));
  let trainers = new Map(Object.entries(TRAINER_MODELS).map(([id, def]) => [id, { id, ...def }]));
  const json = (path) => gate(fetchers.json, url(path));
  const image = (path) => gate(fetchers.image, url(path));

  const ready = withTimeout(fetchers.json(bundleUrl('index.json')), budgetMs)
    .then((index) => {
      if (index?.commit !== COBBLEMON.commit || !Array.isArray(index.pokemon)) throw new Error('bundle is for another commit');
      url = bundleUrl;
      gate = limitConcurrency(timed, BUNDLE_REQUESTS);
      pokemon = new Map(index.pokemon.map((entry) => [entry.id, entry]));
      trainers = new Map(index.trainers.map((entry) => [entry.id, entry]));
      info.source = 'bundle';
    })
    .catch(() => {
      info.source = 'gitlab';
    })
    .then(() => {
      info.pokemon = pokemon.size;
      info.trainers = trainers.size;
    });

  const speciesCache = new Map();
  const trainerCache = new Map();

  async function loadSpecies(id) {
    await ready;
    const entry = pokemon.get(id);
    if (!entry) throw new Error(`no model for ${id}`);
    const file = (name) => entry.dir + name;
    const [geoJson, animationJson, base, layers] = await Promise.all([
      json(file(entry.geo)),
      json(file(entry.animation)),
      image(file(entry.texture)),
      Promise.all((entry.layers ?? []).map(async (layer) => ({ ...layer, frames: await Promise.all(layer.frames.map((f) => image(file(f)))) }))),
    ]);
    const geo = geoJson?.['minecraft:geometry']?.[0];
    if (!geo?.bones) throw new Error('not a Bedrock 1.12+ geometry file');
    const skipped = [];
    const animations = parseAnimations(withoutRiding(animationJson), skipped);
    // The bundle's index already says this; from GitLab, work it out here.
    const meta = entry.mode ? entry : { ...entry, ...describeSpecies(geo, animations, imageSize(base)) };
    return { id, meta, geo: geoJson, animations, image: base, layers, skipped, hide: HIDE[id] ?? [] };
  }

  async function loadTrainer(id) {
    await ready;
    const entry = trainers.get(id);
    if (!entry) throw new Error(`no trainer model ${id}`);
    let geo;
    let animationJson;
    if (entry.geo) {
      [geo, animationJson] = await Promise.all([json(entry.geo), json(entry.animation)]);
    } else {
      const project = await json(entry.bbmodel);
      geo = bbmodelGeometry(project, id);
      animationJson = bbmodelAnimations(project);
      if (entry.animationPrefix) {
        animationJson.animations = Object.fromEntries(Object.entries(animationJson.animations).filter(([name]) => name.startsWith(entry.animationPrefix)));
      }
    }
    const texture = entry.texture ? await image(entry.texture) : null;
    return { id, geo, animations: parseAnimations(animationJson), image: texture };
  }

  const cached = (cache, loader) => (id) => {
    if (!cache.has(id)) cache.set(id, loader(id));
    return cache.get(id);
  };

  return {
    ready,
    info,
    roster: () => [...pokemon.values()],
    species: cached(speciesCache, loadSpecies),
    trainer: cached(trainerCache, loadTrainer),
  };
}

/**
 * Loads the models for `ids` from an openCobblemon() source. Returns { report, done } at once: `report` fills in
 * as models arrive ({ status: 'loading'|'ok'|'partial'|'failed', loaded, failed, skipped }), `onModel(model)`
 * hears of each, and `done` resolves, never rejects, to { report, models: { [id]: model } }.
 */
export function loadPartnerModels(source, ids, { onModel } = {}) {
  const report = { status: 'loading', loaded: 0, failed: [], skipped: 0 };
  const models = {};
  const done = Promise.allSettled(
    [...new Set(ids)].map((id) =>
      source.species(id).then(
        (model) => {
          models[id] = model;
          report.loaded++;
          report.skipped += model.skipped.length;
          onModel?.(model);
        },
        (err) => {
          report.failed.push(id);
          console.warn(`[cobblemon] ${id} unavailable: ${err.message}`);
        },
      ),
    ),
  ).then(() => {
    report.status = report.failed.length === 0 ? 'ok' : report.loaded ? 'partial' : 'failed';
    return { report, models };
  });
  return { report, done };
}

/**
 * Species for a match from `roster` (openCobblemon().roster()): the player's starter, a random partner for each
 * bot, and `wild` distinct wild species as far as the roster allows. Seeded: same seed, same Pokémon.
 */
export function choosePokemon(roster, { seed, count, starterId, wild }) {
  const rng = createRng(seed).fork('pokemon');
  const ids = roster.length ? roster.map((entry) => entry.id) : Object.keys(STARTER_MODELS);
  const partnerChoices = Array.from({ length: count }, (_, i) => (i === 0 && starterId ? starterId : rng.pick(ids)));
  // A shuffled pass over the roster, so wild species repeat only when there are fewer than asked for.
  const deck = [...ids];
  for (let i = deck.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  const wildChoices = Array.from({ length: roster.length ? wild : 0 }, (_, i) => deck[i % deck.length]);
  return { partnerChoices, wildChoices };
}
