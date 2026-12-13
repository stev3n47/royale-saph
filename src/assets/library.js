// Turns raw load results into what the game draws: every trainer, env key and
// starter has a texture, from the manifest or from a procedural placeholder. When Cobblemon's trainer
// models are loaded, trainers are 3D instead: original looks on Cobblemon's bodies, and Red.
// That is the HD-2D look. The game-style look (buildGameLibrary()) has the same cast as smooth 3D trainers
// and its own smooth textures.
import { trainerPortrait } from '../engine/trainerModels.js';
import { createRng } from '../core/rng.js';
import { pickAnim } from './manifest.js';
import { canvasPixelTexture } from './pixelTexture.js';
import { keyOutTexture } from './keyout.js';
import { CUTOUT_KEYS, ENV_KEYS, PLACEHOLDER_TRAINER, hueForId, makeEnvTile, makePokemonPlaceholder, makeTrainerSheet } from './procedural.js';
import { BODIES, trainerLook } from './trainerSkins.js';

export const STARTERS = [
  { dex: 1, id: 'bulbasaur', name: 'Bulbasaur', types: ['grass', 'poison'] },
  { dex: 4, id: 'charmander', name: 'Charmander', types: ['fire'] },
  { dex: 7, id: 'squirtle', name: 'Squirtle', types: ['water'] },
  { dex: 25, id: 'pikachu', name: 'Pikachu', types: ['electric'] },
];
const PLACEHOLDER_TRAINER_CHOICES = 8;

/** Names for the other trainers in a match: original, and none of the selectable cast's. */
export const BOT_NAMES = Object.freeze([
  'Ari', 'Bea', 'Cal', 'Dev', 'Eli', 'Fay', 'Gus', 'Hana', 'Ivo', 'Jin', 'Kit', 'Lou', 'Max', 'Nia', 'Oli', 'Pia',
  'Quin', 'Rae', 'Sam', 'Tess', 'Uma', 'Vic', 'Wes', 'Yui', 'Zed', 'Ada', 'Bo', 'Cleo', 'Dax', 'Effie', 'Finn', 'Gia',
]);

/** `count` distinct names from BOT_NAMES, shuffled by `seed`, leaving out `taken`. */
export function botNames(count, seed, taken = '') {
  const rng = createRng(seed).fork('names');
  const pool = BOT_NAMES.filter((name) => name !== taken);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return Array.from({ length: count }, (_, i) => pool[i % pool.length]);
}

export function placeholderTrainer(id, name = 'Trainer') {
  return {
    id,
    name,
    ...PLACEHOLDER_TRAINER,
    texture: canvasPixelTexture(makeTrainerSheet(id)),
    portraitUrl: null,
    procedural: true,
    tint: null,
  };
}

function trainerFromManifest({ def, texture, portraitUrl }) {
  if (!texture) return { ...placeholderTrainer(def.id, def.name), portraitUrl };
  return {
    id: def.id,
    name: def.name,
    frameWidth: def.frameWidth,
    frameHeight: def.frameHeight,
    cols: def.cols,
    rows: def.rows,
    walkCycle: def.walkCycle,
    idleColumn: def.idleColumn,
    fps: def.fps,
    texture: keyOutTexture(texture),
    portraitUrl,
    procedural: false,
    tint: null,
  };
}

function envEntry(key, loaded) {
  if (loaded?.texture) {
    const kind = loaded.def.kind;
    const texture = kind === 'cutout' ? keyOutTexture(loaded.texture) : loaded.texture;
    return { texture, kind, width: texture.image.width, height: texture.image.height, procedural: false };
  }
  const canvas = makeEnvTile(key);
  return {
    texture: canvasPixelTexture(canvas),
    kind: CUTOUT_KEYS.has(key) ? 'cutout' : 'tile',
    width: canvas.width,
    height: canvas.height,
    procedural: true,
  };
}

function starterEntry(starter, loaded) {
  const anim = pickAnim(loaded?.anims, 'Idle');
  if (anim) {
    return {
      ...starter,
      name: loaded.def.name,
      sprite: {
        texture: keyOutTexture(anim.texture),
        frameWidth: anim.anim.frameWidth,
        frameHeight: anim.anim.frameHeight,
        rows: anim.anim.rows,
        durations: anim.anim.durations,
        anim: anim.name,
      },
      cry: loaded.cry,
    };
  }
  const canvas = makePokemonPlaceholder(starter.types);
  return {
    ...starter,
    sprite: { texture: canvasPixelTexture(canvas), frameWidth: 40, frameHeight: 40, rows: 1, durations: [1], anim: null },
    cry: loaded?.cry ?? null,
  };
}

/** The selectable Cobblemon trainers: a name and body each; the look follows from the name. */
const COBBLEMON_CAST = [
  ['Kai', 'trainer'],
  ['Mira', 'trainershort'],
  ['Theo', 'trainertall'],
  ['Juno', 'trainer'],
  ['Rex', 'trainertall'],
  ['Lumi', 'trainershort'],
  ['Pip', 'trainertiny'],
  ['Sora', 'trainer'],
];

function cobblemonTrainer(kinds, id, name, body, look) {
  const kind = kinds[body] ? body : 'trainer';
  const fullLook = look && { ...look, body: kind };
  return { id, name, model: { kind, look: fullLook }, portrait: trainerPortrait(kinds[kind], fullLook), portraitUrl: null, procedural: false, tint: null };
}

/** Trainers for the select screen from Cobblemon's models (createTrainerKinds()), or [] without them. */
export function cobblemonTrainers(kinds) {
  if (!kinds?.trainer) return [];
  const cast = COBBLEMON_CAST.map(([name, body]) => cobblemonTrainer(kinds, `cobblemon-${name.toLowerCase()}`, name, body, trainerLook(name, { body })));
  if (kinds.red) cast.push(cobblemonTrainer(kinds, 'red', 'Red', 'red', null));
  return cast;
}

/**
 * The game-style look, beside the Pokémon 3D API models: the same cast in the same outfits, as smooth 3D
 * trainers (createGameTrainerKinds()), and a smooth island (makeGameEnv()) with Polyfork's houses where they
 * loaded (`houses`, from loadHouseModels()). Starters come from `base`. Portraits are drawn later, where
 * there is WebGL (renderGamePortraits()).
 */
export function buildGameLibrary(base, { trainerKinds, env, houses = null }) {
  const trainers = COBBLEMON_CAST.map(([name, body]) => ({
    id: `game-${name.toLowerCase()}`,
    name,
    model: { kind: body, look: trainerLook(name, { body }) },
    portrait: null,
    portraitStyle: 'smooth',
    portraitUrl: null,
    procedural: false,
    tint: null,
  }));
  return {
    style: 'game',
    report: base.report,
    trainersFromManifest: false,
    trainersAre3d: true,
    trainerKinds,
    trainers,
    env,
    starters: base.starters,
    props: null,
    houses,
  };
}

/**
 * @param {Awaited<ReturnType<import('./manifest.js').loadAssets>>} loaded
 * @param {object} [options]
 * @param {object} [options.trainerKinds] - Cobblemon trainer models (createTrainerKinds()); preferred to sprites
 */
export function buildLibrary(loaded, { trainerKinds = {} } = {}) {
  const fromManifest = loaded.trainers.length > 0;
  const cobblemon = cobblemonTrainers(trainerKinds);
  const trainers = cobblemon.length
    ? cobblemon
    : fromManifest
      ? loaded.trainers.map(trainerFromManifest)
      : Array.from({ length: PLACEHOLDER_TRAINER_CHOICES }, (_, i) => placeholderTrainer(`trainer-${i + 1}`, `Trainer ${i + 1}`));
  // Sand has no manifest key: the beaches are always drawn in code.
  const env = Object.fromEntries([...ENV_KEYS.map((key) => [key, envEntry(key, loaded.env[key])]), ['sand', envEntry('sand', null)]]);
  const starters = STARTERS.map((s) => starterEntry(s, loaded.pokemon.find((p) => p.def.dex === s.dex)));
  return {
    style: 'hd2d',
    report: loaded.report,
    trainersFromManifest: fromManifest && !cobblemon.length,
    trainersAre3d: cobblemon.length > 0,
    trainerKinds: cobblemon.length ? trainerKinds : {},
    trainers,
    env,
    starters,
  };
}

/**
 * Picks an appearance for each of `count` actors; actor 0 is the player.
 * - 3D trainers: every bot gets its own look from `seed`, and Red joins as a rival unless the player is Red.
 * - 24 or more manifest trainers: everyone is distinct.
 * - Fewer: the list cycles, and repeats get a hue tint.
 * - None: colour-coded placeholders, one colour per actor.
 */
export function assignAppearances(library, count, playerIndex, seed = 0) {
  const player = library.trainers[playerIndex] ?? library.trainers[0];
  const names = botNames(count, seed, player.name);
  if (library.trainersAre3d) {
    const rng = createRng(seed).fork('trainers');
    const red = library.trainers.find((t) => t.id === 'red');
    const rival = red && player.id !== 'red' && count > 1 ? rng.int(1, count - 1) : -1;
    return Array.from({ length: count }, (_, i) => {
      if (i === 0) return player;
      if (i === rival) return red;
      const look = trainerLook(`bot-${seed}-${i}`, { body: rng.pick(BODIES) });
      return { id: `bot-${i}`, name: names[i], model: { kind: library.trainerKinds[look.body] ? look.body : 'trainer', look }, procedural: false, tint: null };
    });
  }
  if (!library.trainersFromManifest) {
    return Array.from({ length: count }, (_, i) => (i === 0 ? player : placeholderTrainer(`bot-${i}`, names[i])));
  }
  const order = [playerIndex, ...library.trainers.keys()].filter((v, i, list) => list.indexOf(v) === i);
  return Array.from({ length: count }, (_, i) => {
    const trainer = library.trainers[order[i % order.length]];
    const lap = Math.floor(i / order.length);
    if (lap === 0) return trainer;
    return { ...trainer, tint: { h: (hueForId(`${trainer.id}-${lap}`) % 360) / 360, s: 0.55, l: 0.78 } };
  });
}
