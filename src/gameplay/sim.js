// Pure 2D simulation state. Positions are (x, y) in world units, with y pointing
// south; the renderer maps (x, y) to three.js (x, 0, y). No three.js here.
import { createRng } from '../core/rng.js';
import { SpatialGrid } from '../world/spatialGrid.js';
import { tileAt } from '../world/mapGen.js';
import { isOutdoorTile } from '../world/tiles.js';
import { moveCircle, overlapsSolid, resolveCircle } from './collision.js';
import { ITEMS, X_SPEED_BOOST, choosePotion, rollItem } from './items.js';
import { ROLL_SPEED, WALK_SPEED, facingFromVelocity, tryStartRoll } from './player.js';
import { createStorm, inStorm, stepStorm } from './storm.js';

export const ACTOR_RADIUS = 0.3;
export const ACTOR_COUNT = 24;
/** An actor picks up loot whose centre comes this close to theirs. */
export const PICKUP_RADIUS = 0.55;
export const MAX_HP = 100;
/** Seconds between potions. */
export const HEAL_COOLDOWN = 1;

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
    intent: { mx: 0, my: 0, roll: false, heal: false },
    bag: {}, // item id -> count
    boostTime: 0, // seconds of X Speed left
    hp: MAX_HP,
    healCooldown: 0,
    place: 0, // where they finished, 1 for the winner, once known
  };
}

/** A tile whose 3x3 neighbourhood is open ground outside, so a spawn never starts against a wall or indoors. */
function isOpenSpot(map, x, y) {
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (!isOutdoorTile(tileAt(map, x + dx, y + dy))) return false;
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

/**
 * @param {object} options
 * @param {object} options.map - from generateMap()
 * @param {number} options.seed
 * @param {number} [options.actorCount]
 * @param {object} [options.storm] - createStorm() options: { enabled, phases }
 */
export function createSim({ map, seed, actorCount = ACTOR_COUNT, storm: stormOptions = {} }) {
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

  // Loot on every spot in every room, from a stream of its own so spawns stay as they were.
  const lootRng = createRng(seed).fork('loot');
  const loot = [];
  const lootByRoom = map.rooms.map((room) =>
    room.spots.map((s) => {
      const item = { id: loot.length, item: rollItem(lootRng), x: s.x, y: s.y, room: room.id, takenBy: -1 };
      loot.push(item);
      return item;
    }),
  );

  // The storm's circles, from a stream of their own.
  const stormRng = createRng(seed).fork('storm');
  const sim = {
    map,
    grid,
    actors,
    rng,
    tick: 0,
    player: actors[0],
    storm: createStorm(map, stormRng, stormOptions),
    stormRng,
    /** The id of the last one standing, once there is one; -1 until then. */
    winner: -1,
    /** Every item lying in the rooms; `takenBy` is the id of whoever picked it up, or -1. */
    loot,
    /** The same items, by room id. */
    lootByRoom,
    /** Items not picked up yet. */
    get lootLeft() {
      let n = 0;
      for (const item of loot) if (item.takenBy < 0) n++;
      return n;
    },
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
    const walk = a.boostTime > 0 ? WALK_SPEED * X_SPEED_BOOST : WALK_SPEED;
    a.boostTime = Math.max(0, a.boostTime - dt);
    const vx = rolling ? a.rollDirX * ROLL_SPEED : a.intent.mx * walk;
    const vy = rolling ? a.rollDirY * ROLL_SPEED : a.intent.my * walk;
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
  pickUpLoot(sim);
  usePotions(sim, dt);
  const change = stepStorm(sim.storm, map, sim.stormRng, dt);
  if (change) emit(sim, change);
  if (sim.winner < 0) stormDamage(sim, dt);
  sim.tick++;
}

/** Whoever asked to heal and can drinks the potion that suits their wounds best. */
function usePotions(sim, dt) {
  for (const a of sim.actors) {
    a.healCooldown = Math.max(0, a.healCooldown - dt);
    if (!a.intent.heal) continue;
    a.intent.heal = false;
    if (!a.alive || a.healCooldown > 0) continue;
    const item = choosePotion(a.bag, MAX_HP - a.hp);
    if (!item) continue;
    a.bag[item]--;
    const before = a.hp;
    a.hp = Math.min(MAX_HP, a.hp + ITEMS[item].heal);
    a.healCooldown = HEAL_COOLDOWN;
    emit(sim, { type: 'heal', id: a.id, item, amount: a.hp - before, x: a.x, y: a.y });
  }
}

/**
 * Health lost outside the circle; who runs out is out of the match, placed by how many were left. A step
 * never takes the last ones all at once: of those it would, the one with the most health left holds on.
 */
function stormDamage(sim, dt) {
  const { actors, storm } = sim;
  if (!storm.enabled) return;
  const falling = [];
  let alive = 0;
  for (const a of actors) {
    if (!a.alive) continue;
    alive++;
    if (!inStorm(storm, a.x, a.y)) continue;
    a.hp -= storm.damage * dt;
    if (a.hp <= 0) falling.push(a);
  }
  if (!falling.length) return;
  if (falling.length === alive) {
    // Most health left, then the lowest id: deterministic.
    const spared = falling.reduce((best, a) => (a.hp > best.hp ? a : best));
    spared.hp = Math.max(spared.hp, 0.01);
    falling.splice(falling.indexOf(spared), 1);
  }
  for (const a of falling) {
    a.hp = 0;
    a.place = alive--;
    a.alive = false;
    a.state = 'idle';
    a.intent.mx = a.intent.my = 0;
    emit(sim, { type: 'eliminated', id: a.id, cause: 'storm', place: a.place, x: a.x, y: a.y });
  }
  if (alive === 1) {
    const winner = actors.find((a) => a.alive);
    winner.place = 1;
    sim.winner = winner.id;
    emit(sim, { type: 'winner', id: winner.id, x: winner.x, y: winner.y });
  }
}

/** Whoever stands on an item picks it up, lowest id first: a Poké Ball or potion goes in the bag, an X Speed works at once. */
function pickUpLoot(sim) {
  const { map, actors, lootByRoom } = sim;
  if (!lootByRoom.length) return;
  for (const a of actors) {
    if (!a.alive) continue;
    const tx = Math.floor(a.x);
    const ty = Math.floor(a.y);
    if (tx < 0 || ty < 0 || tx >= map.size || ty >= map.size) continue;
    const room = map.roomIndex[ty * map.size + tx];
    if (room < 0) continue;
    for (const item of lootByRoom[room]) {
      if (item.takenBy >= 0 || (item.x - a.x) ** 2 + (item.y - a.y) ** 2 > PICKUP_RADIUS * PICKUP_RADIUS) continue;
      item.takenBy = a.id;
      const boost = ITEMS[item.item].boost;
      if (boost) a.boostTime = boost;
      else a.bag[item.item] = (a.bag[item.item] ?? 0) + 1;
      emit(sim, { type: 'pickup', id: a.id, item: item.item, loot: item.id, x: item.x, y: item.y });
    }
  }
}
