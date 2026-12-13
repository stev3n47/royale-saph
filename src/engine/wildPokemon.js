// Wild Pokémon wandering the island: Cobblemon's models, view only, like the partners. Each strolls to a spot
// nearby, waits, and strolls again; when a trainer comes close it runs away. They stay on open ground: a stroll
// is only taken if the straight line to it crosses no water, tree or building.
import { Group } from 'three';
import { createRng } from '../core/rng.js';
import { isWalkableTile } from '../world/tiles.js';
import { tileAt } from '../world/mapGen.js';
import { createPokemonView, createSpeciesCache, scaleFor } from './pokemonModels.js';

/** Wild Pokémon per match, by quality tier. */
export const WILD_COUNT = { high: 36, med: 28, low: 18 };
/** Wild Pokémon taller than this many model pixels are drawn smaller. */
export const WILD_MAX_PIXELS = 64;
const WANDER_RADIUS = 4;
const WALK_SPEED = 1.1; // units per second
const FLEE_SPEED = 3.4;
const FLEE_RADIUS = 2.5;
const FLEE_DISTANCE = 3.5;
const PAUSE = [1.5, 5]; // seconds between strolls
const CLEARANCE = 1; // tiles of open ground around a spawn

const openAt = (map, x, y) => isWalkableTile(tileAt(map, Math.floor(x), Math.floor(y)));

/** True if the straight line from (x0, y0) to (x1, y1) stays on walkable tiles. */
export function clearPath(map, x0, y0, x1, y1) {
  const steps = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 0.25);
  for (let s = 1; s <= steps; s++) {
    const f = s / steps;
    if (!openAt(map, x0 + (x1 - x0) * f, y0 + (y1 - y0) * f)) return false;
  }
  return true;
}

/** `count` spots on open ground, spread over the island, from `rng`. */
export function wildSpots(map, count, rng) {
  const spots = [];
  const minDist = 5;
  for (let tries = 0; spots.length < count && tries < count * 400; tries++) {
    const tx = rng.int(0, map.size - 1);
    const ty = rng.int(0, map.size - 1);
    let open = true;
    for (let dy = -CLEARANCE; dy <= CLEARANCE && open; dy++) {
      for (let dx = -CLEARANCE; dx <= CLEARANCE && open; dx++) open = isWalkableTile(tileAt(map, tx + dx, ty + dy));
    }
    if (!open) continue;
    const x = tx + 0.5;
    const y = ty + 0.5;
    if (spots.some((s) => (s.x - x) ** 2 + (s.y - y) ** 2 < minDist * minDist)) continue;
    spots.push({ x, y });
  }
  return spots;
}

/**
 * @param {import('three').Scene} scene
 * @param {object} options
 * @param {object} options.map - from generateMap()
 * @param {object[]} options.actors - sim actors, whom wild Pokémon run from
 * @param {string[]} options.choices - species id per wild Pokémon
 * @param {number} options.seed
 * @param {ReturnType<typeof createSpeciesCache>} [options.species] - shared with other Pokémon in the match
 */
export function createWildPokemon(scene, { map, actors, choices, seed, species = createSpeciesCache() }) {
  const group = new Group();
  group.name = 'wild-pokemon';
  scene.add(group);
  const rng = createRng(seed).fork('wild');
  const spots = wildSpots(map, choices.length, rng);
  const wild = spots.map((spot, i) => ({ id: choices[i], x: spot.x, y: spot.y, home: spot, view: null, wait: rng.range(...PAUSE), target: null, speed: 0, fleeing: false }));
  const report = { active: 0, species: new Set(choices).size };

  function spawn(w, i) {
    const kind = species.get(w.id);
    w.view = createPokemonView(kind, { scale: scaleFor(kind, WILD_MAX_PIXELS), seed: seed + i * 104729, yaw: rng.range(-Math.PI, Math.PI) });
    w.view.root.name = `wild-${w.id}-${i}`;
    w.view.root.position.set(w.x, 0, w.y);
    group.add(w.view.root);
    report.active++;
  }

  /** A stroll target within `radius` of (cx, cy), reachable in a straight line from where `w` is, or null. */
  function pickTarget(w, cx, cy, radius) {
    for (let tries = 0; tries < 6; tries++) {
      const angle = rng.range(-Math.PI, Math.PI);
      const r = rng.range(radius * 0.4, radius);
      const x = cx + Math.cos(angle) * r;
      const y = cy + Math.sin(angle) * r;
      if (clearPath(map, w.x, w.y, x, y)) return { x, y };
    }
    return null;
  }

  function nearestTrainer(w) {
    let best = null;
    let bestDist = FLEE_RADIUS * FLEE_RADIUS;
    for (const actor of actors) {
      if (!actor.alive) continue;
      const d = (actor.x - w.x) ** 2 + (actor.y - w.y) ** 2;
      if (d < bestDist) {
        best = actor;
        bestDist = d;
      }
    }
    return best;
  }

  function think(w, dt) {
    const threat = nearestTrainer(w);
    if (threat && !w.fleeing) {
      // Run directly away, or as near to that as the ground allows.
      const away = Math.atan2(w.y - threat.y, w.x - threat.x);
      for (const turn of [0, 0.5, -0.5, 1, -1]) {
        const x = w.x + Math.cos(away + turn) * FLEE_DISTANCE;
        const y = w.y + Math.sin(away + turn) * FLEE_DISTANCE;
        if (!clearPath(map, w.x, w.y, x, y)) continue;
        w.target = { x, y };
        w.fleeing = true;
        break;
      }
    }
    if (!w.target) {
      w.wait -= dt;
      if (w.wait > 0) return;
      w.wait = rng.range(...PAUSE);
      // Mostly around where it lives, so the island stays evenly dotted with Pokémon.
      const fromHome = Math.hypot(w.x - w.home.x, w.y - w.home.y) > WANDER_RADIUS * 1.5;
      w.target = pickTarget(w, fromHome ? w.home.x : w.x, fromHome ? w.home.y : w.y, WANDER_RADIUS);
    }
  }

  return {
    group,
    report,
    species,
    /** The wild Pokémon of the species in `model` (from openCobblemon().species()) appear. */
    add(model) {
      if (!species.add(model)) return;
      wild.forEach((w, i) => {
        if (w.id === model.id && !w.view) spawn(w, i);
      });
    },
    update(dt) {
      for (const w of wild) {
        if (!w.view) continue;
        think(w, dt);
        let moved = 0;
        let heading;
        if (w.target) {
          const dx = w.target.x - w.x;
          const dy = w.target.y - w.y;
          const dist = Math.hypot(dx, dy);
          const step = Math.min(dist, (w.fleeing ? FLEE_SPEED : WALK_SPEED) * dt);
          if (dist > 1e-3) {
            w.x += (dx / dist) * step;
            w.y += (dy / dist) * step;
            heading = Math.atan2(-dx, -dy); // model fronts face -z
            moved = step;
          }
          if (dist - step < 0.05) {
            w.target = null;
            w.fleeing = false;
          }
        }
        if (dt > 0) w.speed = moved / dt;
        w.view.root.position.set(w.x, 0, w.y);
        w.view.update(dt, { speed: w.speed, heading, run: w.fleeing });
      }
    },
    dispose() {
      scene.remove(group);
      for (const w of wild) w.view?.dispose();
    },
  };
}
