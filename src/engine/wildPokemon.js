// Wild Pokémon wandering the island (gameplay/wild.js): SpriteCollab's sprites, drawn where the simulation puts them
// once their species has loaded, like the partners. One is hidden while it is inside a Poké Ball; when its species
// changes, as when a trainer lets their old partner go in its place, it is drawn anew as the new one.
import { Group } from 'three';
import { createSpeciesCache, scaleFor } from './species.js';

/** Wild Pokémon per match, by quality tier. */
export const WILD_COUNT = { high: 36, med: 28, low: 18 };
/** Wild Pokémon taller than this many pixels are drawn smaller. */
export const WILD_MAX_PIXELS = 64;

/**
 * @param {import('three').Scene} scene
 * @param {object} options
 * @param {object[]} options.wild - sim.wild: { id, x, y, px, py, state, fleeing }
 * @param {(i: number) => string | null} options.speciesOf - the species id wild Pokémon i is now
 * @param {number} options.seed
 * @param {ReturnType<typeof createSpeciesCache>} [options.species] - shared with other Pokémon in the match
 */
export function createWildPokemon(scene, { wild, speciesOf, seed, species = createSpeciesCache() }) {
  const group = new Group();
  group.name = 'wild-pokemon';
  scene.add(group);
  const views = wild.map(() => null);
  const report = { active: 0, species: new Set(wild.map((w, i) => speciesOf(i)).filter(Boolean)).size };

  function build(w, i, id) {
    const kind = species.get(id);
    // Which way each first faces, from its seed.
    const yaw = ((((seed + i * 2654435761) >>> 0) % 6283) / 1000) - Math.PI;
    const pokemon = kind.view({ scale: scaleFor(kind, WILD_MAX_PIXELS), seed: seed + i * 104729, yaw });
    pokemon.root.name = `wild-${id}-${i}`;
    pokemon.root.position.set(w.x, 0, w.y);
    group.add(pokemon.root);
    return { id, pokemon, x: w.x, y: w.y, heading: yaw, speed: 0, hidden: false };
  }

  function drop(i) {
    const view = views[i];
    if (!view) return;
    group.remove(view.pokemon.root);
    view.pokemon.dispose();
    views[i] = null;
  }

  return {
    group,
    report,
    species,
    /** The species in `model` (from openSpritePokemon().species()) can be drawn: its wild Pokémon appear. */
    add(model) {
      species.add(model);
    },
    /** Where wild Pokémon i is drawn, as [x, y], or null while it isn't. */
    positionOf(i) {
      const view = views[i];
      return view && view.pokemon.root.visible ? [view.x, view.y] : null;
    },
    /**
     * @param {number} alpha - interpolation between the previous and current sim step
     * @param {number} dt - frame time, for animation
     */
    update(alpha, dt) {
      let active = 0;
      wild.forEach((w, i) => {
        const id = speciesOf(i);
        if (views[i] && views[i].id !== id) drop(i);
        if (!views[i] && id && species.has(id)) views[i] = build(w, i, id);
        const view = views[i];
        if (!view) return;
        const free = w.state === 'free';
        view.pokemon.root.visible = free;
        if (!free) {
          view.hidden = true;
          return;
        }
        active++;
        const x = w.px + (w.x - w.px) * alpha;
        const y = w.py + (w.y - w.py) * alpha;
        // Out of a ball, or let go somewhere new: it is there at once.
        if (view.hidden) {
          view.hidden = false;
          view.x = x;
          view.y = y;
        }
        const dx = x - view.x;
        const dy = y - view.y;
        const moved = Math.hypot(dx, dy);
        if (moved > 1e-4) view.heading = Math.atan2(-dx, -dy); // model fronts face -z
        if (dt > 0) view.speed = moved / dt;
        view.x = x;
        view.y = y;
        view.pokemon.root.position.set(x, 0, y);
        view.pokemon.update(dt, { speed: view.speed, heading: view.heading, run: w.fleeing });
      });
      report.active = active;
    },
    dispose() {
      scene.remove(group);
      views.forEach((view, i) => view && drop(i));
    },
  };
}
