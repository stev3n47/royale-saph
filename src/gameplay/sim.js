// Pure 2D simulation state. Positions are (x, y) in world units, with y pointing
// south; the renderer maps (x, y) to three.js (x, 0, y). No three.js here.
import { createRng } from '../core/rng.js';
import { SpatialGrid } from '../world/spatialGrid.js';
import { tileAt } from '../world/mapGen.js';
import { isOutdoorTile } from '../world/tiles.js';
import { HURT_SECONDS, KNOCKBACK, stepShots, tryAttack } from './battle.js';
import { moveCircle, overlapsSolid, resolveCircle } from './collision.js';
import {
  EVOLVE_HEAL,
  EVOLVE_SECONDS,
  EXP_DEALT,
  EXP_KO,
  EXP_TAKEN,
  EXP_WILD,
  EXP_WILD_FAINT,
  MEGA_EXP,
  MEGA_HEAL,
  MEGA_SECONDS,
  MAX_STAGE,
  expNeeded,
  gainExp,
  megaOptions,
  nextSpecies,
  pickMega,
  powerOf,
} from './evolution.js';
import { ITEMS, X_SPEED_BOOST, choosePotion, rollItem } from './items.js';
import { moveFor, partnerFor, specialFor } from './moves.js';
import { ROLL_SPEED, WALK_SPEED, facingFromVelocity, tryStartRoll } from './player.js';
import { CHARGE_DEALT, CHARGE_SECONDS, CHARGE_TAKEN, addCharge, stepStrikes, trySpecial } from './specials.js';
import { megaTypes } from './speciesTypes.js';
import { createStorm, inStorm, stepStorm } from './storm.js';
import { createWild, hurtWild, stepBalls, stepWild, tryThrow } from './wild.js';

export const ACTOR_RADIUS = 0.3;
export const ACTOR_COUNT = 24;
/** An actor picks up loot whose centre comes this close to theirs. */
export const PICKUP_RADIUS = 0.55;
export const MAX_HP = 100;
/** Seconds between potions. */
export const HEAL_COOLDOWN = 1;

function makeActor(id, kind, x, y, partner) {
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
    // `aimX`, `aimY`: which way to use the move or special (for a rain, the point it comes down at, from them);
    // (0, 0) aims at the nearest rival in reach. `special`: use the special now. `mega`: Mega Evolve now. `ball`:
    // throw a Poké Ball at the nearest wild Pokémon in reach (wild.js).
    intent: { mx: 0, my: 0, roll: false, heal: false, attack: false, special: false, aimX: 0, aimY: 0, mega: false, ball: false },
    bag: {}, // item id -> count
    boostTime: 0, // seconds of X Speed left
    hp: MAX_HP,
    healCooldown: 0,
    place: 0, // where they finished, 1 for the winner, once known
    dex: partner?.dex ?? 0, // their partner's National Dex number, 0 if unknown
    types: partner?.types ?? ['normal'], // their partner's, which decide how hard moves hit them
    move: partner?.move ?? 'normal', // their partner's move, a key of MOVES
    specialMove: partner?.specialMove ?? specialFor(partner?.types ?? ['normal']), // its special, a key of MOVE_INFO
    charge: 0, // their special meter, 0 to 1: full, the special can be used
    exp: 0, // EXP toward their partner's next evolution (evolution.js)
    stage: 0, // how many times their partner has evolved or powered up
    power: 1, // how hard their partner's moves hit, from its stage
    evolveTime: 0, // seconds of evolving or Mega Evolving left: shots pass through them and their move waits
    canMega: false, // whether their partner's species has a Mega the match allows
    megaReady: false, // their EXP is full for Mega Evolution: they hold it until they use it
    megaForm: '', // which Mega it will be, once ready: 'mega', 'mega-x', 'mega-y', 'mega-z' or 'primal'
    mega: '', // the Mega form their partner has taken, '' until then
    attackCooldown: 0,
    throwCooldown: 0, // seconds before they can throw another Poké Ball
    aimX: 0, // which way they last used their move
    aimY: 1,
    hurtTime: 0, // seconds of flinch left after a hit
    kos: 0, // rivals they knocked out
    cuts: 0, // rivals' shots they cut down with a strike
    by: -1, // who knocked them out, if a rival did
    lastHitBy: -1, // who hit them last, and on which tick
    lastHitTick: -1,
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
 * @param {{ dex?: number, types: string[], move: string }[]} [options.partners] - each actor's partner (moves.js
 *   partnerFor()); a Normal type using Tackle for any not given
 * @param {(dex: number) => boolean} [options.canEvolveTo] - which species partners may evolve into, such as those
 *   the view can draw; any, without it
 * @param {(dex: number, form: string) => boolean} [options.canMegaTo] - which Mega and Primal forms partners may
 *   take, such as those the view can draw; any, without it
 * @param {number[]} [options.wild] - the National Dex number of each wild Pokémon on the island (wild.js)
 */
export function createSim({ map, seed, actorCount = ACTOR_COUNT, storm: stormOptions = {}, partners = [], canEvolveTo = null, canMegaTo = null, wild: wildDexes = [] }) {
  const rng = createRng(seed).fork('sim');
  const grid = new SpatialGrid(map.size, map.size, 4);
  for (const b of map.buildings) {
    grid.insertStatic({ kind: 'building', minX: b.x, minY: b.y, maxX: b.x + b.w, maxY: b.y + b.d });
  }
  for (const t of map.trees) {
    grid.insertStatic({ kind: 'tree', minX: t.x, minY: t.y, maxX: t.x + 1, maxY: t.y + 1 });
  }
  const actors = findSpawns(map, actorCount, rng).map((s, i) => makeActor(i, i === 0 ? 'player' : 'bot', s.x, s.y, partners[i]));
  for (const a of actors) {
    a.canMega = megaOptions(a.dex, canMegaTo).length > 0;
    grid.updateDynamic(a.id, a.x, a.y, ACTOR_RADIUS, a);
  }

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

  // The storm's circles, and which way a branching line evolves, from streams of their own.
  const stormRng = createRng(seed).fork('storm');
  const evolveRng = createRng(seed).fork('evolve');
  const megaRng = createRng(seed).fork('mega');
  // Wild Pokémon stroll, and balls catch or don't, from streams of their own too.
  const { wild, rng: wildRng } = createWild(map, wildDexes, seed);
  const catchRng = createRng(seed).fork('catch');
  const sim = {
    map,
    grid,
    actors,
    rng,
    tick: 0,
    player: actors[0],
    storm: createStorm(map, stormRng, stormOptions),
    stormRng,
    evolveRng,
    megaRng,
    canEvolveTo,
    canMegaTo,
    /** The id of the last one standing, once there is one; -1 until then. */
    winner: -1,
    /** Moves in flight: { id, owner, move, x, y, px, py, dx, dy, left, dodged, hits }. */
    shots: [],
    /** Rain strikes on their way down (specials.js): { id, owner, move, x, y, delay, total }. */
    strikes: [],
    nextShot: 0,
    /** Wild Pokémon (wild.js): { id, dex, types, move, hp, maxHp, x, y, state, angryAt, ... }. */
    wild,
    wildRng,
    /** Poké Balls on their way or wobbling (wild.js): { id, owner, wild, item, x, y, t, flight, landed, ... }. */
    balls: [],
    nextBall: 0,
    catchRng,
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
  wildEvents.length = 0;
  stepWild(sim, dt, wildEvents);
  for (const e of wildEvents) emit(sim, e);
  megaEvolve(sim);
  battle(sim, dt);
  catchWild(sim, dt);
  evolve(sim);
  pickUpLoot(sim);
  usePotions(sim, dt);
  const change = stepStorm(sim.storm, map, sim.stormRng, dt);
  if (change) emit(sim, change);
  if (sim.winner < 0) stormDamage(sim, dt);
  sim.tick++;
}

const outcomes = [];
const wildEvents = [];
/** A wild Pokémon's health fills a trainer's special meter at this share of a rival's. */
const WILD_CHARGE = 0.5;

/** Fills `a`'s special meter by `amount`, and tells when it is full. */
function charge(sim, a, amount) {
  if (addCharge(a, amount)) emit(sim, { type: 'specialReady', id: a.id, move: a.specialMove, x: a.x, y: a.y });
}

/**
 * Moves and specials used this step, every shot on its way and every rain strike coming down: who they hit, who
 * rolls through them, where they stop. Special meters fill as time passes.
 */
function battle(sim, dt) {
  const { map, actors } = sim;
  for (const a of actors) {
    a.attackCooldown = Math.max(0, a.attackCooldown - dt);
    a.hurtTime = Math.max(0, a.hurtTime - dt);
    a.evolveTime = Math.max(0, a.evolveTime - dt);
    if (a.alive && sim.winner < 0) charge(sim, a, dt / CHARGE_SECONDS);
    // A special first: the move waits a moment after it.
    if (a.intent.special) {
      a.intent.special = false;
      const event = trySpecial(sim, a);
      if (event) {
        a.facing = facingFromVelocity(event.dirX, event.dirY, a.facing);
        emit(sim, event);
      }
    }
    if (!a.intent.attack) continue;
    a.intent.attack = false;
    const event = tryAttack(sim, a);
    if (!event) continue;
    a.facing = facingFromVelocity(event.dirX, event.dirY, a.facing);
    emit(sim, event);
  }
  if (!sim.shots.length && !sim.strikes.length) return;
  outcomes.length = 0;
  stepShots(sim, dt, outcomes);
  stepStrikes(sim, dt, outcomes);
  for (const o of outcomes) {
    const { shot } = o;
    if (o.type === 'strike') {
      emit(sim, { type: 'strike', shot: shot.id, id: shot.owner, move: shot.move, x: shot.x, y: shot.y });
      continue;
    }
    if (o.type === 'shotEnd') {
      const event = { type: 'shotEnd', shot: shot.id, id: shot.owner, move: shot.move, reason: o.reason, x: shot.x, y: shot.y };
      // Cut by a strike, or clashed with one: who struck, with what.
      if (o.by) Object.assign(event, { by: o.by.owner, byMove: o.by.move });
      if (o.reason === 'cut' && actors[o.by.owner]) actors[o.by.owner].cuts++;
      emit(sim, event);
      continue;
    }
    if (o.type === 'dodge') {
      emit(sim, { type: 'dodge', shot: shot.id, id: o.target.id, by: shot.owner, move: shot.move, x: o.target.x, y: o.target.y });
      continue;
    }
    if (o.type === 'wildHit') {
      // A wild Pokémon: it flinches and runs, or faints, and the trainer who hit it earns a little.
      const w = o.wild;
      if (w.state !== 'free' || sim.winner >= 0) continue;
      const owner = actors[shot.owner];
      const was = w.angryAt;
      const lost = hurtWild(sim, w, owner?.alive ? owner : null, o.damage, o.dirX, o.dirY);
      const fainted = w.state === 'fainted';
      emit(sim, { type: 'wildHit', shot: shot.id, wild: w.id, dex: w.dex, by: shot.owner, move: shot.move, damage: o.damage, effect: o.effect, hp: w.hp, maxHp: w.maxHp, x: w.x, y: w.y, dirX: o.dirX, dirY: o.dirY });
      if (w.angryAt >= 0 && w.angryAt !== was) emit(sim, { type: 'wildAngry', wild: w.id, dex: w.dex, at: w.angryAt, x: w.x, y: w.y });
      if (owner?.alive) {
        gainExp(owner, lost * EXP_WILD + (fainted ? EXP_WILD_FAINT : 0));
        charge(sim, owner, lost * CHARGE_DEALT * WILD_CHARGE);
      }
      if (fainted) emit(sim, { type: 'wildFaint', wild: w.id, dex: w.dex, by: shot.owner, x: w.x, y: w.y });
      continue;
    }
    const target = o.target;
    // A shot already in flight when the match was won lands harmlessly.
    if (!target.alive || sim.winner >= 0) continue;
    // A wild Pokémon's shot has no trainer behind it: no one earns from it, and a knockout is the wild one's.
    const wild = shot.wild >= 0 ? sim.wild[shot.wild] : null;
    const owner = wild ? null : actors[shot.owner];
    const lost = Math.min(target.hp, o.damage);
    target.hp = Math.max(0, target.hp - o.damage);
    target.hurtTime = HURT_SECONDS;
    target.lastHitBy = shot.owner;
    target.lastHitTick = sim.tick;
    shift(map, target, o.dirX * KNOCKBACK, o.dirY * KNOCKBACK);
    sim.grid.updateDynamic(target.id, target.x, target.y, ACTOR_RADIUS);
    emit(sim, {
      type: 'hit',
      shot: shot.id,
      id: target.id,
      by: shot.owner,
      move: shot.move,
      ...(wild ? { wild: wild.id, dex: wild.dex } : {}),
      damage: o.damage,
      effect: o.effect,
      hp: target.hp,
      x: target.x,
      y: target.y,
      dirX: o.dirX,
      dirY: o.dirY,
    });
    // EXP and special charge for the damage done, to both sides: less for taking it.
    gainExp(owner, lost * EXP_DEALT);
    charge(sim, owner, lost * CHARGE_DEALT);
    if (target.hp > 0) {
      gainExp(target, lost * EXP_TAKEN);
      charge(sim, target, lost * CHARGE_TAKEN);
    } else {
      if (owner) owner.kos++;
      gainExp(owner, EXP_KO);
      if (wild) eliminate(sim, target, 'wild', -1, { wild: wild.id, dex: wild.dex });
      else eliminate(sim, target, 'battle', shot.owner);
    }
  }
}

/**
 * Partners whose EXP is full evolve, lowest id first: into the next species of their line if the match allows
 * one, or else they power up. Either way the trainer heals and their moves hit harder. Once a partner has evolved
 * twice, a full EXP bar readies its Mega instead, which its trainer holds until they use it.
 */
function evolve(sim) {
  if (sim.winner >= 0) return;
  for (const a of sim.actors) {
    if (!a.alive || a.exp < expNeeded(a)) continue;
    if (a.stage >= MAX_STAGE) {
      // The Mega is ready; the bar stays full until it is used.
      a.megaReady = true;
      a.megaForm = pickMega(a.dex, sim.megaRng, sim.canMegaTo);
      a.exp = MEGA_EXP;
      emit(sim, { type: 'megaReady', id: a.id, dex: a.dex, form: a.megaForm, x: a.x, y: a.y });
      continue;
    }
    a.exp -= expNeeded(a);
    a.stage++;
    a.power = powerOf(a.stage);
    const from = a.dex;
    const to = from ? nextSpecies(from, sim.evolveRng, sim.canEvolveTo) : 0;
    if (to) Object.assign(a, partnerFor(to));
    a.canMega = megaOptions(a.dex, sim.canMegaTo).length > 0;
    const before = a.hp;
    a.hp = Math.min(MAX_HP, a.hp + MAX_HP * EVOLVE_HEAL);
    a.evolveTime = EVOLVE_SECONDS;
    // A full EXP bar stays full once there's nothing left to earn; EXP past the last evolution goes to the Mega.
    if (!Number.isFinite(expNeeded(a))) a.exp = 0;
    emit(sim, { type: 'evolve', id: a.id, from, to, stage: a.stage, heal: a.hp - before, move: a.move, x: a.x, y: a.y });
  }
}

/**
 * Trainers who asked to Mega Evolve and can, lowest id first: their partner takes its Mega form, with that form's
 * types and the move that goes with them; it heals them, its moves hit harder and theirs hurt them less. Not while
 * evolving, or once the match is won.
 */
function megaEvolve(sim) {
  for (const a of sim.actors) {
    if (!a.intent.mega) continue;
    a.intent.mega = false;
    if (!a.alive || !a.megaReady || a.evolveTime > 0 || sim.winner >= 0) continue;
    a.megaReady = false;
    a.mega = a.megaForm;
    a.exp = 0;
    const types = megaTypes(a.dex, a.mega);
    if (types) {
      a.types = types;
      a.move = moveFor(types);
      a.specialMove = specialFor(types);
    }
    a.power = powerOf(a.stage, true);
    const before = a.hp;
    a.hp = Math.min(MAX_HP, a.hp + MAX_HP * MEGA_HEAL);
    a.evolveTime = MEGA_SECONDS;
    emit(sim, { type: 'mega', id: a.id, dex: a.dex, form: a.mega, heal: a.hp - before, move: a.move, x: a.x, y: a.y });
  }
}

const caught = [];

/** Poké Balls thrown this step, and every ball on its way or wobbling: what it lands on, and whether it holds. */
function catchWild(sim, dt) {
  for (const a of sim.actors) {
    a.throwCooldown = Math.max(0, a.throwCooldown - dt);
    if (!a.intent.ball) continue;
    a.intent.ball = false;
    const event = tryThrow(sim, a);
    if (!event) continue;
    a.facing = facingFromVelocity(event.tx - event.x, event.ty - event.y, a.facing);
    emit(sim, event);
  }
  if (!sim.balls.length) return;
  caught.length = 0;
  stepBalls(sim, dt, caught);
  for (const event of caught) emit(sim, event);
}

/**
 * Takes `a` out of the match, placed by how many were left, and crowns the last one standing. `cause` is 'battle',
 * 'storm' or 'wild'; `by` is the rival who knocked them out, or -1; `extra` goes on the event ({ wild, dex } for
 * the wild Pokémon that did).
 */
function eliminate(sim, a, cause, by = -1, extra = null) {
  const place = sim.alive;
  a.hp = 0;
  a.place = place;
  a.alive = false;
  a.by = by;
  a.state = 'idle';
  a.intent.mx = a.intent.my = 0;
  emit(sim, { type: 'eliminated', id: a.id, cause, by, place, x: a.x, y: a.y, ...extra });
  if (place - 1 === 1) {
    const winner = sim.actors.find((other) => other.alive);
    winner.place = 1;
    sim.winner = winner.id;
    sim.shots.length = 0;
    sim.strikes.length = 0;
    emit(sim, { type: 'winner', id: winner.id, x: winner.x, y: winner.y });
  }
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
  for (const a of falling) eliminate(sim, a, 'storm');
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
