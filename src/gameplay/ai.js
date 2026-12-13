// Bot brains: wander between waypoints, steer around solid tiles by probing the
// tile grid, keep a little distance from other actors, and unstick when they
// make no progress for 2 s. Now and then a bot goes into a nearby house that
// still holds loot: up to its door, through the doorway, from item to item, and
// out again. Each bot notices a new storm circle after a while of its own (some
// are careless) and heads inside it, at once if the storm hurts; hurt bots drink
// potions. THREE-free and deterministic for a given seed.
import { roomAt, tileAt } from '../world/mapGen.js';
import { isOutdoorTile } from '../world/tiles.js';
import { overlapsSolid } from './collision.js';
import { POTIONS } from './items.js';
import { ACTOR_RADIUS } from './sim.js';
import { inStorm, safeCircle } from './storm.js';

const STUCK_TIME = 2.0; // seconds without progress before unsticking
const STUCK_PROGRESS = 0.5; // units of progress that count
const PROBES = [0.7, 1.4]; // look-ahead distances
const ANGLES = [0, 0.45, -0.45, 0.9, -0.9, 1.35, -1.35, 1.8, -1.8, 2.4, -2.4, Math.PI];
const SEPARATION_RANGE = 1.2;
const LOOT_CHANCE = 0.05; // of a new waypoint being a house with loot, when one is near
const LOOT_RANGE = 20; // how far a bot will walk to a house's door for loot
const ROUTE_REACH = 0.3; // how close counts as at a point of a route
const OUTSIDE = 0.85; // how far in front of a doorway a bot lines up
const INSIDE = 0.7; // how far inside it a bot steps
const HEAL_BELOW = 55; // health under which a bot drinks a potion
const CARELESS = 0.35; // of bots, the share slow to notice the storm
const SAFE_MARGIN = 0.85; // of the safe circle's radius, where a bot that has noticed it keeps to
const SAFE_REACH = 0.7; // of the safe circle's radius, how far from its centre a bot heads for

/** True if the room still holds an item nobody has picked up. */
const hasLoot = (sim, room) => sim.lootByRoom[room.id].some((item) => item.takenBy < 0);

/** Route points out of `room`: just inside the doorway, then in front of it. */
const exitRoute = (room) => [
  { x: room.door.x, y: room.door.y - INSIDE, direct: true },
  { x: room.door.x, y: room.door.y + OUTSIDE + 0.4, direct: true },
];

function clearAhead(map, x, y, dx, dy) {
  for (const d of PROBES) {
    if (overlapsSolid(map, x + dx * d, y + dy * d, ACTOR_RADIUS + 0.05)) return false;
  }
  return true;
}

/**
 * A route into a house with loot near the bot: in front of its doorway, through it, from item to item, and
 * out. Points marked `direct` are walked in a straight line: the doorway and the room are clear between them.
 */
function lootRoute(sim, actor, rng) {
  const near = [];
  for (const room of sim.map.rooms) {
    const d = Math.hypot(room.door.x - actor.x, room.door.y - actor.y);
    if (d < LOOT_RANGE && hasLoot(sim, room)) near.push({ room, d });
  }
  if (!near.length) return null;
  near.sort((a, b) => a.d - b.d || a.room.id - b.room.id);
  const { room } = near[rng.int(0, Math.min(1, near.length - 1))];
  const route = [
    { x: room.door.x, y: room.door.y + OUTSIDE, direct: false },
    { x: room.door.x, y: room.door.y - INSIDE, direct: true },
  ];
  // Item to item, nearest first.
  let at = route[1];
  const items = sim.lootByRoom[room.id].filter((item) => item.takenBy < 0);
  while (items.length) {
    let best = 0;
    for (let i = 1; i < items.length; i++) {
      if (Math.hypot(items[i].x - at.x, items[i].y - at.y) < Math.hypot(items[best].x - at.x, items[best].y - at.y)) best = i;
    }
    at = items.splice(best, 1)[0];
    route.push({ x: at.x, y: at.y, direct: true });
  }
  route.push(...exitRoute(room));
  return route;
}

/** True if (x, y) is well inside the circle the storm closes to next. */
function safe(sim, x, y) {
  const c = safeCircle(sim.storm);
  return (x - c.x) ** 2 + (y - c.y) ** 2 <= (c.radius * SAFE_MARGIN) ** 2;
}

/** A waypoint on open ground well inside the circle the storm closes to next, or its centre. */
function safeWaypoint(sim, brain, rng) {
  const c = safeCircle(sim.storm);
  for (let i = 0; i < 24; i++) {
    const angle = rng.range(0, Math.PI * 2);
    const r = c.radius * SAFE_REACH * Math.sqrt(rng.next());
    const tx = Math.floor(c.x + Math.cos(angle) * r);
    const ty = Math.floor(c.y + Math.sin(angle) * r);
    if (!isOutdoorTile(tileAt(sim.map, tx, ty))) continue;
    brain.wpX = tx + 0.5;
    brain.wpY = ty + 0.5;
    return;
  }
  brain.wpX = c.x;
  brain.wpY = c.y;
}

function pickWaypoint(sim, actor, brain, rng) {
  const { map } = sim;
  brain.bestDist = Infinity;
  brain.progressTimer = 0;
  brain.route = null;
  // Indoors, the only way on is out through the doorway.
  const room = roomAt(map, actor.x, actor.y);
  if (room) {
    brain.route = exitRoute(room);
    return;
  }
  if (brain.fleeing) {
    safeWaypoint(sim, brain, rng);
    return;
  }
  if (map.rooms.length && rng.chance(LOOT_CHANCE)) {
    brain.route = lootRoute(sim, actor, rng);
    // A bot that has noticed the storm leaves loot outside the next circle alone.
    if (brain.route && (!brain.aware || safe(sim, brain.route[0].x, brain.route[0].y))) return;
    brain.route = null;
  }
  for (let i = 0; i < 24; i++) {
    let x;
    let y;
    if (map.zones.length && rng.chance(0.2)) {
      const zone = rng.pick(map.zones);
      x = zone.x + rng.range(-4, 4);
      y = zone.y + rng.range(-4, 4);
    } else {
      const angle = rng.range(0, Math.PI * 2);
      const r = rng.range(6, 22);
      x = actor.x + Math.cos(angle) * r;
      y = actor.y + Math.sin(angle) * r;
    }
    const tx = Math.floor(x);
    const ty = Math.floor(y);
    if (!isOutdoorTile(tileAt(map, tx, ty))) continue;
    if (brain.aware && sim.storm.enabled && !safe(sim, tx + 0.5, ty + 0.5)) continue;
    brain.wpX = tx + 0.5;
    brain.wpY = ty + 0.5;
    return;
  }
  brain.wpX = actor.x;
  brain.wpY = actor.y;
}

function unstick(sim, actor, brain, rng) {
  brain.side = -brain.side;
  for (let i = 0; i < 12; i++) {
    const angle = rng.range(0, Math.PI * 2);
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    if (clearAhead(sim.map, actor.x, actor.y, dx, dy)) {
      brain.escX = dx;
      brain.escY = dy;
      break;
    }
  }
  brain.escape = 0.6;
  pickWaypoint(sim, actor, brain, rng);
}

export function createBots(sim) {
  const rng = sim.rng.fork('ai');
  // Reaction times from a stream of their own, so the rest of the bots' choices draw as before.
  const stormRng = rng.fork('storm');
  const brains = new Map();
  for (const actor of sim.actors) {
    if (actor.kind !== 'bot') continue;
    const brain = {
      wpX: actor.x,
      wpY: actor.y,
      pause: rng.range(0, 1.2),
      progressTimer: 0,
      bestDist: Infinity,
      escape: 0,
      escX: 0,
      escY: 0,
      side: rng.chance(0.5) ? 1 : -1,
      speed: rng.range(0.7, 1),
      route: null, // [{ x, y, direct }], the points still ahead, when going into a house
      reaction: stormRng.chance(CARELESS) ? stormRng.range(30, 70) : stormRng.range(2, 18), // seconds to notice a circle
      stormPhase: -1, // the storm phase whose circle the bot knows of
      noticeIn: 0, // seconds until it notices this phase's circle
      aware: false, // knows where the next circle is
      fleeing: false, // heading inside it
    };
    brains.set(actor.id, brain);
  }
  return { rng, brains };
}

const nearby = [];

/**
 * Keeps a bot's sense of the storm up to date: it notices each new circle after its reaction time, or at once
 * when the storm hurts it, and from then on keeps inside the circle. Returns true when it must set off for
 * safety now.
 */
function watchStorm(sim, a, brain, dt) {
  const storm = sim.storm;
  if (!storm.enabled || sim.winner >= 0) return false;
  if (brain.stormPhase !== storm.phase) {
    brain.stormPhase = storm.phase;
    brain.noticeIn = brain.reaction;
    brain.aware = false;
  }
  if (!brain.aware) {
    brain.noticeIn -= dt;
    brain.aware = brain.noticeIn <= 0 || inStorm(storm, a.x, a.y);
  }
  const outside = brain.aware && !safe(sim, a.x, a.y);
  const start = outside && !brain.fleeing;
  brain.fleeing = outside;
  if (start) {
    brain.pause = 0;
    brain.escape = 0;
  }
  return start;
}

/** Writes each bot's intent for the next simulation step. */
export function updateBots(sim, bots, dt) {
  const { map, grid } = sim;
  const { rng } = bots;
  for (const a of sim.actors) {
    if (a.kind !== 'bot' || !a.alive) continue;
    const brain = bots.brains.get(a.id);
    const intent = a.intent;
    intent.mx = 0;
    intent.my = 0;
    if (a.hp < HEAL_BELOW && POTIONS.some((id) => a.bag[id] > 0)) intent.heal = true;
    if (watchStorm(sim, a, brain, dt)) pickWaypoint(sim, a, brain, rng);

    if (brain.pause > 0) {
      brain.pause -= dt;
      if (brain.pause <= 0) pickWaypoint(sim, a, brain, rng);
      continue;
    }
    if (brain.escape > 0) {
      brain.escape -= dt;
      intent.mx = brain.escX * brain.speed;
      intent.my = brain.escY * brain.speed;
      continue;
    }

    const route = brain.route;
    const goal = route ? route[0] : null;
    const dx = (goal ? goal.x : brain.wpX) - a.x;
    const dy = (goal ? goal.y : brain.wpY) - a.y;
    const dist = Math.hypot(dx, dy);
    if (goal && dist < ROUTE_REACH) {
      route.shift();
      brain.bestDist = Infinity;
      brain.progressTimer = 0;
      if (!route.length) {
        brain.route = null;
        brain.pause = rng.range(0.4, 1.4);
      }
      continue;
    }
    if (!goal && dist < 0.6) {
      // Still short of safety: straight on to another point inside.
      if (brain.fleeing) pickWaypoint(sim, a, brain, rng);
      else brain.pause = rng.range(0.4, 2.2);
      continue;
    }
    brain.progressTimer += dt;
    if (dist < brain.bestDist - STUCK_PROGRESS) {
      brain.bestDist = dist;
      brain.progressTimer = 0;
    } else if (brain.progressTimer > STUCK_TIME) {
      unstick(sim, a, brain, rng);
      continue;
    }

    const ux = dx / dist;
    const uy = dy / dist;
    if (goal?.direct) {
      // Through a doorway or across a room: straight there, sliding along anything in the way.
      intent.mx = ux * brain.speed;
      intent.my = uy * brain.speed;
      continue;
    }

    // Steer: the first direction near the goal whose look-ahead is clear.
    let sx = 0;
    let sy = 0;
    let found = false;
    for (const angle of ANGLES) {
      const s = angle * brain.side;
      const c = Math.cos(s);
      const n = Math.sin(s);
      sx = ux * c - uy * n;
      sy = ux * n + uy * c;
      if (clearAhead(map, a.x, a.y, sx, sy)) {
        found = true;
        break;
      }
    }
    if (!found) {
      brain.progressTimer = STUCK_TIME + 1;
      continue;
    }

    // Separation from nearby actors.
    nearby.length = 0;
    grid.query(a.x - SEPARATION_RANGE, a.y - SEPARATION_RANGE, a.x + SEPARATION_RANGE, a.y + SEPARATION_RANGE, 'dynamic', nearby);
    for (const entry of nearby) {
      const other = entry.data;
      if (other === a || !other.alive) continue;
      const ox = a.x - other.x;
      const oy = a.y - other.y;
      const d = Math.hypot(ox, oy);
      if (d > 1e-6 && d < SEPARATION_RANGE) {
        const w = (SEPARATION_RANGE - d) / SEPARATION_RANGE;
        sx += (ox / d) * w * 0.8;
        sy += (oy / d) * w * 0.8;
      }
    }
    const len = Math.hypot(sx, sy) || 1;
    intent.mx = (sx / len) * brain.speed;
    intent.my = (sy / len) * brain.speed;
    if (rng.chance(dt * 0.06)) intent.roll = true;
  }
}
