// Pure 2D simulation state. Positions are (x, y) in world units, with y pointing
// south; the renderer maps (x, y) to three.js (x, 0, y). No three.js here.
import { createRng } from '../core/rng.js';
import { SpatialGrid } from '../world/spatialGrid.js';
import { tileAt } from '../world/mapGen.js';
import { isWalkableTile } from '../world/tiles.js';
import { moveCircle, overlapsSolid, resolveCircle } from './collision.js';
import { ROLL_SPEED, WALK_SPEED, facingFromVelocity, tryStartRoll } from './player.js';

export const ACTOR_RADIUS = 0.3;
export const ACTOR_COUNT = 24;

function makeActor(id, kind, x, y) {
  return {
    id,
    kind, // 'player' | 'bot'
    x,
    y,
    px: x, // position at the start of the last step, for render interpolation
    py: y,
    vx: 0,
    vy: 0,
    facing: 'down',
    state: 'idle', // 'idle' | 'walk' | 'roll'
    alive: true,
    rollTime: 0,
    rollCooldown: 0,
    rollDirX: 0,
    rollDirY: 1,
    intent: { mx: 0, my: 0, roll: false },
  };
}

/** A tile whose 3x3 neighbourhood is walkable, so a spawn never starts against a wall. */
function isOpenSpot(map, x, y) {
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (!isWalkableTile(tileAt(map, x + dx, y + dy))) return false;
    }
  }
  return true;
}

/** Spawn points: the player near the central zone, everyone else spread over the island. */
export function findSpawns(map, count, rng) {
  const centre = map.zones[0] ?? { x: map.size >> 1, y: map.size >> 1 };
  const spawns = [];
  for (let r = 0; r < 40 && spawns.length === 0; r++) {
    for (let dy = -r; dy <= r && spawns.length === 0; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        if (isOpenSpot(map, centre.x + dx, centre.y + dy)) {
          spawns.push({ x: centre.x + dx + 0.5, y: centre.y + dy + 0.5 });
          break;
        }
      }
    }
  }
  let minDist = 12;
  for (let tries = 1; spawns.length < count && tries < 40000; tries++) {
    if (tries % 5000 === 0) minDist *= 0.7;
    const x = rng.int(1, map.size - 2);
    const y = rng.int(1, map.size - 2);
    if (!isOpenSpot(map, x, y)) continue;
    const cx = x + 0.5;
    const cy = y + 0.5;
    if (spawns.some((s) => (s.x - cx) ** 2 + (s.y - cy) ** 2 < minDist * minDist)) continue;
    spawns.push({ x: cx, y: cy });
  }
  return spawns;
}

export function createSim({ map, seed, actorCount = ACTOR_COUNT }) {
  const rng = createRng(seed).fork('sim');
  const grid = new SpatialGrid(map.size, map.size, 4);
  for (const b of map.buildings) {
    grid.insertStatic({ kind: 'building', minX: b.x, minY: b.y, maxX: b.x + b.w, maxY: b.y + b.d });
  }
  for (const t of map.trees) {
    grid.insertStatic({ kind: 'tree', minX: t.x, minY: t.y, maxX: t.x + 1, maxY: t.y + 1 });
  }
  const actors = findSpawns(map, actorCount, rng).map((s, i) => makeActor(i, i === 0 ? 'player' : 'bot', s.x, s.y));
  for (const a of actors) grid.updateDynamic(a.id, a.x, a.y, ACTOR_RADIUS, a);

  const sim = {
    map,
    grid,
    actors,
    rng,
    tick: 0,
    player: actors[0],
    /** Things that happened, oldest first, for the view to react to. Drain with drainEvents(). */
    events: [],
    get alive() {
      let n = 0;
      for (const a of actors) if (a.alive) n++;
      return n;
    },
    step: (dt) => stepSim(sim, dt),
  };
  return sim;
}

function shift(map, actor, dx, dy) {
  const ox = actor.x;
  const oy = actor.y;
  actor.x += dx;
  actor.y += dy;
  resolveCircle(map, actor, ACTOR_RADIUS);
  if (overlapsSolid(map, actor.x, actor.y, ACTOR_RADIUS)) {
    actor.x = ox;
    actor.y = oy;
  }
}

const nearby = [];

/** Most events kept when nobody drains them (e.g. headless tests); the oldest go first. */
export const MAX_EVENTS = 256;

function emit(sim, event) {
  event.tick = sim.tick;
  sim.events.push(event);
  if (sim.events.length > MAX_EVENTS) sim.events.splice(0, sim.events.length - MAX_EVENTS);
}

/** Returns the events since the last drain and clears the queue. */
export function drainEvents(sim) {
  const out = sim.events;
  sim.events = [];
  return out;
}

/** Advances the simulation by one fixed step. */
export function stepSim(sim, dt) {
  const { map, grid, actors } = sim;

  for (const a of actors) {
    a.px = a.x;
    a.py = a.y;
    if (!a.alive) continue;
    a.rollCooldown = Math.max(0, a.rollCooldown - dt);
    if (a.intent.roll) {
      if (tryStartRoll(a)) emit(sim, { type: 'roll', id: a.id, x: a.x, y: a.y, dirX: a.rollDirX, dirY: a.rollDirY });
      a.intent.roll = false;
    }
    const rolling = a.rollTime > 0;
    const vx = rolling ? a.rollDirX * ROLL_SPEED : a.intent.mx * WALK_SPEED;
    const vy = rolling ? a.rollDirY * ROLL_SPEED : a.intent.my * WALK_SPEED;
    if (rolling) a.rollTime = Math.max(0, a.rollTime - dt);
    moveCircle(map, a, vx * dt, vy * dt, ACTOR_RADIUS);
    a.vx = (a.x - a.px) / dt;
    a.vy = (a.y - a.py) / dt;
    a.facing = facingFromVelocity(vx, vy, a.facing);
    a.state = rolling ? 'roll' : Math.hypot(a.vx, a.vy) > 0.2 ? 'walk' : 'idle';
  }

  // Keep actors from standing inside each other: push overlapping pairs apart.
  const minDist = ACTOR_RADIUS * 2;
  for (const a of actors) {
    if (!a.alive) continue;
    nearby.length = 0;
    grid.query(a.x - minDist, a.y - minDist, a.x + minDist, a.y + minDist, 'dynamic', nearby);
    for (const entry of nearby) {
      const b = entry.data;
      if (b.id <= a.id || !b.alive) continue;
      let dx = b.x - a.x;
      let dy = b.y - a.y;
      let d = Math.hypot(dx, dy);
      if (d >= minDist) continue;
      if (d < 1e-6) {
        dx = 1;
        dy = 0;
        d = 1e-6;
      }
      const push = (minDist - d) / 2;
      shift(map, a, (-dx / d) * push, (-dy / d) * push);
      shift(map, b, (dx / d) * push, (dy / d) * push);
    }
  }

  for (const a of actors) grid.updateDynamic(a.id, a.x, a.y, ACTOR_RADIUS);
  sim.tick++;
}
