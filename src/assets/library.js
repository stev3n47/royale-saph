// Turns raw load results into what the game draws: every trainer, env key and
// starter has a texture, from the manifest or from a procedural placeholder.
import { pickAnim } from './manifest.js';
import { canvasPixelTexture } from './pixelTexture.js';
import { keyOutTexture } from './keyout.js';
import { CUTOUT_KEYS, ENV_KEYS, PLACEHOLDER_TRAINER, hueForId, makeEnvTile, makePokemonPlaceholder, makeTrainerSheet } from './procedural.js';

export const STARTERS = [
  { dex: 1, id: 'bulbasaur', name: 'Bulbasaur', types: ['grass', 'poison'] },
  { dex: 4, id: 'charmander', name: 'Charmander', types: ['fire'] },
  { dex: 7, id: 'squirtle', name: 'Squirtle', types: ['water'] },
  { dex: 25, id: 'pikachu', name: 'Pikachu', types: ['electric'] },
];
const PLACEHOLDER_TRAINER_CHOICES = 8;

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

/** @param {Awaited<ReturnType<import('./manifest.js').loadAssets>>} loaded */
export function buildLibrary(loaded) {
  const fromManifest = loaded.trainers.length > 0;
  const trainers = fromManifest
    ? loaded.trainers.map(trainerFromManifest)
    : Array.from({ length: PLACEHOLDER_TRAINER_CHOICES }, (_, i) => placeholderTrainer(`trainer-${i + 1}`, `Trainer ${i + 1}`));
  const env = Object.fromEntries(ENV_KEYS.map((key) => [key, envEntry(key, loaded.env[key])]));
  const starters = STARTERS.map((s) => starterEntry(s, loaded.pokemon.find((p) => p.def.dex === s.dex)));
  return { report: loaded.report, trainersFromManifest: fromManifest, trainers, env, starters };
}

/**
 * Picks an appearance for each of `count` actors; actor 0 is the player.
 * - 24 or more manifest trainers: everyone is distinct.
 * - Fewer: the list cycles, and repeats get a hue tint.
 * - None: colour-coded placeholders, one colour per actor.
 */
export function assignAppearances(library, count, playerIndex) {
  const player = library.trainers[playerIndex] ?? library.trainers[0];
  if (!library.trainersFromManifest) {
    return Array.from({ length: count }, (_, i) => (i === 0 ? player : placeholderTrainer(`bot-${i}`, `Bot ${i}`)));
  }
  const order = [playerIndex, ...library.trainers.keys()].filter((v, i, list) => list.indexOf(v) === i);
  return Array.from({ length: count }, (_, i) => {
    const trainer = library.trainers[order[i % order.length]];
    const lap = Math.floor(i / order.length);
    if (lap === 0) return trainer;
    return { ...trainer, tint: { h: (hueForId(`${trainer.id}-${lap}`) % 360) / 360, s: 0.55, l: 0.78 } };
  });
}
