// Pokémon species in the scene, shared by partners and wild Pokémon. A species is built once from a loaded
// model (engine/spritePokemon.js createSpriteSpecies()); each Pokémon is a view of it.
//
// Partners and wild Pokémon see only the species interface: { id, height (pixels), update(dt), dispose(),
// view({ scale, seed, yaw }) }, where a view is { root, height, cry(), faint(), attack(melee), hurt(), glow(level),
// update(dt, { speed, heading, run, turn }), dispose() }.
import { PPU } from './spriteAnim.js';
import { createSpriteSpecies } from './spritePokemon.js';

/** World units per sprite pixel: one texel each, as the tiles are drawn. */
export const MODEL_SCALE = 1 / PPU;

/** Species built on first use and kept for the match. `build` turns a loaded model into a species. */
export function createSpeciesCache({ build = createSpriteSpecies } = {}) {
  const species = new Map();
  return {
    has: (id) => species.has(id),
    get: (id) => species.get(id),
    /** Builds the species for `model` unless it exists; returns it, or null if it can't be built. */
    add(model) {
      if (!species.has(model.id)) {
        try {
          species.set(model.id, build(model));
        } catch (err) {
          console.warn(`[pokemon] ${model.id} could not be built:`, err);
          return null;
        }
      }
      return species.get(model.id);
    },
    update(dt) {
      for (const kind of species.values()) kind.update(dt);
    },
    dispose() {
      for (const kind of species.values()) kind.dispose();
      species.clear();
    },
  };
}

/** World units per pixel for a species drawn at most `maxPixels` tall. */
export function scaleFor(species, maxPixels) {
  return MODEL_SCALE * Math.min(1, maxPixels / Math.max(1, species.height));
}
