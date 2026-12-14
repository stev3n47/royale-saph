// Pokémon from PMDCollab's SpriteCollab (https://github.com/PMDCollab/SpriteCollab): Pokémon Mystery Dungeon's
// sprites and portraits, and the community's for every species since, at a pinned commit. They load at runtime
// from GitHub and are never stored in this repository. Sprites credited to CHUNSOFT are the games' own; the rest
// are CC BY-NC 4.0, credited to their artists (assets/spriteCollabIndex.js, docs/SPRITE_CREDITS.md). THREE-free.
import { REQUEST_MS, limitConcurrency, withTimeout } from './cobblemon.js';
import { SPRITE_COLLAB_COMMIT, SPRITE_COLLAB_SPECIES } from './spriteCollabIndex.js';
import { createSheetLoader } from './spriteSheets.js';

export const SPRITE_COLLAB = {
  repository: 'https://github.com/PMDCollab/SpriteCollab',
  commit: SPRITE_COLLAB_COMMIT,
  license: 'https://creativecommons.org/licenses/by-nc/4.0/',
};

/** Requests in flight at once: GitHub serves these fast, but a match asks for a few hundred. */
const MAX_REQUESTS = 8;

/** Animations each Pokémon uses, best first: walking and standing come first, the rest a moment later. */
export const POKEMON_ROLES = {
  idle: ['Idle', 'Walk'],
  walk: ['Walk', 'Idle'],
  melee: ['Attack', 'Strike', 'Shoot'],
  ranged: ['Shoot', 'Charge', 'Attack'],
  hurt: ['Hurt'],
  faint: ['Faint', 'Hurt'],
};
const FIRST = ['idle', 'walk'];

const pad4 = (dex) => String(dex).padStart(4, '0');

/** An artist's name as the credits show it: the official sprites are Pokémon Mystery Dungeon's. */
const artist = (name) => (name === 'CHUNSOFT' ? 'Spike Chunsoft (Pokémon Mystery Dungeon)' : name);

/** Who drew a species' sprite and portrait, in a line: { spriteBy, portraitBy } from the index. */
export function creditLine({ spriteBy, portraitBy }) {
  const line = spriteBy === portraitBy ? `Sprite and portrait by ${artist(spriteBy)}` : `Sprite by ${artist(spriteBy)}, portrait by ${artist(portraitBy)}`;
  return `${line}, via PMDCollab's SpriteCollab`;
}

/** A file in SpriteCollab at the pinned commit. */
export function spriteCollabUrl(path) {
  return `https://raw.githubusercontent.com/PMDCollab/SpriteCollab/${SPRITE_COLLAB_COMMIT}/${path}`;
}

/** A species' sprite folder, ending in '/'. */
export const spriteDir = (dex) => spriteCollabUrl(`sprite/${pad4(dex)}/`);

/** A species' portrait: 40 x 40 pixels, facing right, its normal expression. */
export const portraitUrl = (dex) => spriteCollabUrl(`portrait/${pad4(dex)}/Normal.png`);

/**
 * The SpriteCollab Pokémon, as a source like openCobblemon()'s: { ready, info, roster(), species(id) }. A species
 * loads as { id, dex, name, credit: { sprite, portrait }, sheets: { idle, walk, melee, ranged, hurt, faint }, body,
 * rest, skipped }: standing and walking sheets first, the rest into `sheets` once `rest` resolves. `load` replaces
 * the sheet loader's { text, image, measure }, for tests.
 */
export function openSpriteCollab({ load, budgetMs = REQUEST_MS, roster = SPRITE_COLLAB_SPECIES } = {}) {
  const gate = limitConcurrency((fn, url) => withTimeout(fn(url), budgetMs), MAX_REQUESTS);
  const loader = createSheetLoader({ load, gate });
  const byId = new Map(roster.map((entry) => [entry.id, entry]));
  const cache = new Map();

  async function loadSpecies(id) {
    const entry = byId.get(id);
    if (!entry) throw new Error(`no SpriteCollab sprite for ${id}`);
    const { sheets, body, rest } = await loader.open(spriteDir(entry.dex), POKEMON_ROLES, { first: FIRST });
    return {
      id,
      dex: entry.dex,
      name: entry.name,
      credit: { sprite: entry.spriteBy, portrait: entry.portraitBy },
      sheets,
      body,
      rest,
      skipped: [],
    };
  }

  return {
    ready: Promise.resolve(),
    info: { source: 'spritecollab', pokemon: byId.size },
    roster: () => roster,
    species(id) {
      if (!cache.has(id)) {
        const promise = loadSpecies(id);
        cache.set(id, promise);
        promise.catch(() => cache.delete(id)); // a failure is tried again next match
      }
      return cache.get(id);
    },
    /** The species' entry: { dex, id, name, spriteBy, portraitBy }, or null. */
    entry: (id) => byId.get(id) ?? null,
    portraitUrl: (id) => (byId.has(id) ? portraitUrl(byId.get(id).dex) : null),
    /** Who drew the species, in a line for the screen, or null. */
    credit: (id) => (byId.has(id) ? creditLine(byId.get(id)) : null),
  };
}
