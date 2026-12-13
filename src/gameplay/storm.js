// The storm: a circle that closes on the island in phases, each a wait and then a shrink into a smaller
// circle drawn inside the last. Whoever stands outside it loses health, more in every phase. It starts wide
// enough to hold the whole island; the first circle it closes to is the map's own (map.storm). THREE-free and
// deterministic: the circles come from the sim's seed, on a stream of their own.
import { tileAt } from '../world/mapGen.js';
import { isOutdoorTile } from '../world/tiles.js';

/**
 * Each phase: seconds of `wait`, seconds to `shrink`, the `radius` it shrinks to (the first takes the map's)
 * and the health lost per second outside the circle from the start of its wait. About six and a half minutes
 * in all. The last shrink is slow, so the circle takes those left one by one as it passes them; then it is
 * gone, and everyone left loses health until one is standing.
 */
export const STORM_PHASES = Object.freeze([
  { wait: 60, shrink: 45, radius: null, damage: 1 },
  { wait: 40, shrink: 35, radius: 36, damage: 4 },
  { wait: 35, shrink: 30, radius: 22, damage: 7 },
  { wait: 30, shrink: 30, radius: 12, damage: 10 },
  { wait: 25, shrink: 30, radius: 5, damage: 12 },
  { wait: 15, shrink: 50, radius: 0, damage: 14 },
]);

/** Health lost per second outside the circle once the last phase has closed. */
export const FINAL_DAMAGE = 20;

/**
 * A circle of `radius` inside `outer` (it never crosses it), centred on open ground outdoors when one of a
 * few tries finds some.
 */
export function innerCircle(map, outer, radius, rng) {
  const room = Math.max(0, outer.radius - radius);
  for (let i = 0; i < 24; i++) {
    const angle = rng.range(0, Math.PI * 2);
    const r = room * Math.sqrt(rng.next());
    const x = outer.x + Math.cos(angle) * r;
    const y = outer.y + Math.sin(angle) * r;
    if (isOutdoorTile(tileAt(map, Math.floor(x), Math.floor(y)))) return { x, y, radius };
  }
  return { x: outer.x, y: outer.y, radius };
}

/**
 * The storm for a match on `map`. `enabled: false` leaves the whole island safe for good (?storm=off).
 * Fields: `phase` (index into `phases`), `stage` ('wait', 'shrink' or 'closed'), `timeLeft` in the stage,
 * the current circle (`x`, `y`, `radius`), the circle it closes to next (`next`, null once closed) and the
 * `damage` per second outside.
 */
export function createStorm(map, rng, { enabled = true, phases = STORM_PHASES } = {}) {
  const start = { x: map.size / 2, y: map.size / 2, radius: map.size * 0.75 };
  const first = phases[0];
  const next = first.radius === null ? { x: map.storm.x, y: map.storm.y, radius: map.storm.radius } : innerCircle(map, start, first.radius, rng);
  return {
    enabled,
    phases,
    phase: 0,
    stage: 'wait',
    timeLeft: first.wait,
    ...start,
    from: { ...start },
    next,
    damage: first.damage,
  };
}

/**
 * Advances the storm by `dt`. Returns an event when a stage begins ({ type: 'storm', stage, phase }), or null.
 * The circle eases in over the shrink, so it moves slowly at the start and the end of it.
 */
export function stepStorm(storm, map, rng, dt) {
  if (!storm.enabled || storm.stage === 'closed') return null;
  storm.timeLeft -= dt;
  const phase = storm.phases[storm.phase];
  if (storm.stage === 'shrink') {
    const t = Math.min(1, 1 - storm.timeLeft / phase.shrink);
    const k = t * t * (3 - 2 * t);
    storm.x = storm.from.x + (storm.next.x - storm.from.x) * k;
    storm.y = storm.from.y + (storm.next.y - storm.from.y) * k;
    storm.radius = storm.from.radius + (storm.next.radius - storm.from.radius) * k;
  }
  if (storm.timeLeft > 0) return null;
  if (storm.stage === 'wait') {
    storm.stage = 'shrink';
    storm.timeLeft += phase.shrink;
    storm.from = { x: storm.x, y: storm.y, radius: storm.radius };
    return { type: 'storm', stage: 'shrink', phase: storm.phase };
  }
  // A shrink ended: the next phase waits, with a new circle inside this one.
  Object.assign(storm, { x: storm.next.x, y: storm.next.y, radius: storm.next.radius });
  storm.phase++;
  const following = storm.phases[storm.phase];
  if (!following) {
    storm.stage = 'closed';
    storm.timeLeft = 0;
    storm.next = null;
    storm.damage = FINAL_DAMAGE;
    return { type: 'storm', stage: 'closed', phase: storm.phase };
  }
  storm.stage = 'wait';
  storm.timeLeft += following.wait;
  storm.next = innerCircle(map, storm, following.radius, rng);
  storm.damage = following.damage;
  return { type: 'storm', stage: 'wait', phase: storm.phase };
}

/** True if (x, y) is in the storm: outside its circle, or anywhere once it has closed. Nowhere, when it is off. */
export function inStorm(storm, x, y) {
  if (!storm?.enabled) return false;
  return storm.radius <= 0 || (x - storm.x) ** 2 + (y - storm.y) ** 2 > storm.radius * storm.radius;
}

/** The circle to be inside of before long: the next one, or the last once it has closed. */
export function safeCircle(storm) {
  return storm.next ?? { x: storm.x, y: storm.y, radius: storm.radius };
}
