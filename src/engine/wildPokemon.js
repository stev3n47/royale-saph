// Wild Pokémon wandering the island (gameplay/wild.js): SpriteCollab's sprites, drawn where the simulation puts them
// once their species has loaded, like the partners. One is hidden while it is inside a Poké Ball; when its species
// changes, as when a trainer lets their old partner go in its place, it is drawn anew as the new one. A hit makes
// it flinch and flash; a faint plays out and it goes in a puff, and when it comes back it is drawn anew.
import { Group } from 'three';
import { createSpeciesCache, scaleFor } from './species.js';

/** Wild Pokémon per match, by quality tier. */
export const WILD_COUNT = { high: 36, med: 28, low: 18 };
/** Wild Pokémon taller than this many pixels are drawn smaller. */
export const WILD_MAX_PIXELS = 64;
/** Seconds a fainted wild Pokémon stays down before it goes. */
const FAINT_SECONDS = 1.3;
/** Seconds a wild Pokémon keeps facing where it used its move, whichever way it steps. */
const FACE_SECONDS = 0.6;

/**
 * @param {import('three').Scene} scene
 * @param {object} options
 * @param {object[]} options.wild - sim.wild: { id, x, y, px, py, state, fleeing }
 * @param {(i: number) => string | null} options.speciesOf - the species id wild Pokémon i is now
 * @param {number} options.seed
 * @param {ReturnType<typeof createSpeciesCache>} [options.species] - shared with other Pokémon in the match
 * @param {(x: number, y: number) => void} [options.onVanish] - a fainted one goes, here
 */
export function createWildPokemon(scene, { wild, speciesOf, seed, species = createSpeciesCache(), onVanish }) {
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
    return { id, pokemon, x: w.x, y: w.y, heading: yaw, speed: 0, hidden: false, downFor: null, faceFor: 0 };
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
    /** How tall wild Pokémon i is drawn, in world units, or 0 while it isn't. */
    heightOf(i) {
      const view = views[i];
      return view && view.pokemon.root.visible ? view.pokemon.height : 0;
    },
    /** Wild Pokémon i was hit: it flinches and flashes. */
    hurt(i) {
      views[i]?.pokemon.hurt();
    },
    /** Wild Pokémon i uses its move along (dirX, dirY): it turns that way and plays its attack. */
    attack(i, dirX, dirY, melee = false) {
      const view = views[i];
      if (!view) return;
      view.heading = Math.atan2(-dirX, -dirY);
      view.faceFor = FACE_SECONDS;
      view.pokemon.attack(melee);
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
        let view = views[i];
        if (!view) return;
        if (w.state === 'fainted') {
          // Down a moment where it fainted, then gone in a puff.
          if (view.downFor === null) {
            view.downFor = 0;
            view.pokemon.faint();
          }
          const was = view.downFor;
          view.downFor += dt;
          view.hidden = true;
          view.pokemon.root.visible = view.downFor < FAINT_SECONDS;
          if (view.pokemon.root.visible) view.pokemon.update(dt, { speed: 0 });
          else if (was < FAINT_SECONDS) onVanish?.(view.x, view.y);
          return;
        }
        if (view.downFor !== null) {
          // Back from a faint: drawn anew, standing.
          drop(i);
          view = views[i] = build(w, i, id);
        }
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
        view.faceFor = Math.max(0, view.faceFor - dt);
        if (moved > 1e-4 && view.faceFor <= 0) view.heading = Math.atan2(-dx, -dy); // model fronts face -z
        if (dt > 0) view.speed = moved / dt;
        view.x = x;
        view.y = y;
        view.pokemon.root.position.set(x, 0, y);
        view.pokemon.update(dt, { speed: view.speed, heading: view.heading, run: w.fleeing, turn: view.faceFor > 0 });
      });
      report.active = active;
    },
    dispose() {
      scene.remove(group);
      views.forEach((view, i) => view && drop(i));
    },
  };
}
