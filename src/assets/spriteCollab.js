// Pokémon from PMDCollab's SpriteCollab (https://github.com/PMDCollab/SpriteCollab): Pokémon Mystery Dungeon's
// sprites and portraits, and the community's for every species since, at a pinned commit. They load at runtime
// from GitHub and are never stored in this repository. Sprites credited to CHUNSOFT are the games' own; the rest
// are CC BY-NC 4.0, credited to their artists (assets/spriteCollabIndex.js, docs/SPRITE_CREDITS.md). THREE-free.
import { REQUEST_MS, limitConcurrency, withTimeout } from './remote.js';
import { SPRITE_COLLAB_COMMIT, SPRITE_COLLAB_MEGAS, SPRITE_COLLAB_SPECIES } from './spriteCollabIndex.js';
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

/** A species' sprite folder, or that of its form in sub-folder `folder`, ending in '/'. */
export const spriteDir = (dex, folder = '') => spriteCollabUrl(`sprite/${pad4(dex)}/${folder ? `${folder}/` : ''}`);

/** A species' portrait, or its form's: 40 x 40 pixels, facing right, its normal expression. */
export const portraitUrl = (dex, folder = '') => spriteCollabUrl(`portrait/${pad4(dex)}/${folder ? `${folder}/` : ''}Normal.png`);

/** Who drew a Mega form ({ name, spriteBy, portraitBy } of it, and its species'), in a line. */
function megaCreditLine(mega, base) {
  if (mega.spriteBy) return creditLine(mega);
  return `Portrait by ${artist(mega.portraitBy)}; drawn with ${base.name}'s sprite by ${artist(base.spriteBy)}, via PMDCollab's SpriteCollab`;
}

/**
 * The SpriteCollab Pokémon, as a source: { ready, info, roster(), species(id), megasOf(dex), ... }. A species
 * loads as { id, dex, name, credit: { sprite, portrait }, sheets: { idle, walk, melee, ranged, hurt, faint }, body,
 * rest, skipped, mega, standIn }: standing and walking sheets first, the rest into `sheets` once `rest` resolves.
 * Mega and Primal forms load by their own ids ('charizard-mega-x'), with `mega` their form; one SpriteCollab draws
 * only a portrait of comes with its species' sprites and `standIn` true. `load` replaces the sheet loader's
 * { text, image, measure }, for tests.
 */
export function openSpriteCollab({ load, budgetMs = REQUEST_MS, roster = SPRITE_COLLAB_SPECIES, megas = SPRITE_COLLAB_MEGAS } = {}) {
  const gate = limitConcurrency((fn, url) => withTimeout(fn(url), budgetMs), MAX_REQUESTS);
  const loader = createSheetLoader({ load, gate });
  const byId = new Map(roster.map((entry) => [entry.id, entry]));
  const megaById = new Map(megas.filter((m) => byId.has(m.base)).map((m) => [m.id, m]));
  const megasByDex = new Map();
  for (const mega of megaById.values()) {
    if (!megasByDex.has(mega.dex)) megasByDex.set(mega.dex, []);
    megasByDex.get(mega.dex).push(mega);
  }
  const cache = new Map();

  async function loadSpecies(id) {
    const mega = megaById.get(id);
    const entry = mega ? byId.get(mega.base) : byId.get(id);
    if (!entry) throw new Error(`no SpriteCollab sprite for ${id}`);
    const standIn = Boolean(mega && !mega.spriteBy);
    const dir = mega && !standIn ? spriteDir(mega.dex, mega.folder) : spriteDir(entry.dex);
    const { sheets, body, rest } = await loader.open(dir, POKEMON_ROLES, { first: FIRST });
    const drawn = mega ?? entry;
    return {
      id,
      dex: entry.dex,
      name: drawn.name,
      credit: { sprite: standIn ? entry.spriteBy : drawn.spriteBy, portrait: drawn.portraitBy },
      sheets,
      body,
      rest,
      skipped: [],
      mega: mega?.form ?? null,
      standIn,
    };
  }

  /** The entry for `id`, a species or a Mega form. */
  const anyEntry = (id) => byId.get(id) ?? megaById.get(id) ?? null;

  return {
    ready: Promise.resolve(),
    info: { source: 'spritecollab', pokemon: byId.size, megas: megaById.size },
    roster: () => roster,
    species(id) {
      if (!cache.has(id)) {
        const promise = loadSpecies(id);
        cache.set(id, promise);
        promise.catch(() => cache.delete(id)); // a failure is tried again next match
      }
      return cache.get(id);
    },
    /**
     * The entry of a species ({ dex, id, name, spriteBy, portraitBy }) or of a Mega form (the same, with form,
     * folder and base, and spriteBy null when it borrows its species' sprites), or null.
     */
    entry: anyEntry,
    /** The Mega and Primal forms SpriteCollab draws of species `dex`, as entries; empty for none. */
    megasOf: (dex) => megasByDex.get(dex) ?? [],
    /** The id of species `dex`'s form `form` ('charizard-mega-x'), or null if SpriteCollab draws none. */
    megaId: (dex, form) => megasByDex.get(dex)?.find((m) => m.form === form)?.id ?? null,
    portraitUrl(id) {
      const mega = megaById.get(id);
      if (mega) return portraitUrl(mega.dex, mega.folder);
      return byId.has(id) ? portraitUrl(byId.get(id).dex) : null;
    },
    /** Who drew the species or form, in a line for the screen, or null. */
    credit(id) {
      const mega = megaById.get(id);
      if (mega) return megaCreditLine(mega, byId.get(mega.base));
      return byId.has(id) ? creditLine(byId.get(id)) : null;
    },
  };
}
