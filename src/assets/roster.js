// Which Pokémon a match has, and loading them: the player's starter, a partner for each bot and wild ones, from
// a Pokémon source (engine/spritePokemon.js openSpritePokemon(): { roster(), species(id) }). THREE-free.
import { createRng } from '../core/rng.js';

/** The starters' ids, for when a source has no roster. */
const STARTER_IDS = ['bulbasaur', 'charmander', 'squirtle', 'pikachu'];

/**
 * Species for a match from `roster` (a source's roster()): the player's starter, a random partner for each bot,
 * and `wild` distinct wild species as far as the roster allows. Seeded: same seed, same Pokémon.
 */
export function choosePokemon(roster, { seed, count, starterId, wild }) {
  const rng = createRng(seed).fork('pokemon');
  const ids = roster.length ? roster.map((entry) => entry.id) : STARTER_IDS;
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

/**
 * Loads the models for `ids` from a Pokémon source. Returns { report, done } at once: `report` fills in as models
 * arrive ({ status: 'loading'|'ok'|'partial'|'failed', loaded, failed, skipped }), `onModel(model)` hears of each,
 * and `done` resolves, never rejects, to { report, models: { [id]: model } }.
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
          report.skipped += model.skipped?.length ?? 0;
          onModel?.(model);
        },
        (err) => {
          report.failed.push(id);
          console.warn(`[pokemon] ${id} unavailable: ${err.message}`);
        },
      ),
    ),
  ).then(() => {
    report.status = report.failed.length === 0 ? 'ok' : report.loaded ? 'partial' : 'failed';
    return { report, models };
  });
  return { report, done };
}
