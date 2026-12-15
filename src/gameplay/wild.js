// Wild Pokémon on the island, and catching them with Poké Balls. Each wild Pokémon strolls to a spot near where it
// lives, waits, and strolls again; when a trainer comes close it runs away. They stay on open ground: a stroll is only
// taken if the straight line to it crosses no water, tree or house, and they never go indoors.
//
// A trainer holding a ball throws their best one at the nearest wild Pokémon in reach with nothing in the way. The
// ball flies to it and the Pokémon goes inside; the ball wobbles up to three times, then clicks shut or the Pokémon
// breaks out and runs. A better ball catches more often, an evolved species less often, and a weakened one more
// often. A catch swaps partners: the trainer's partner becomes the caught Pokémon, at its stage of its line, with its
// types, move and special and no EXP or Mega; the old partner is let go next to its trainer, as a wild Pokémon, and
// runs off. A ball whose thrower is knocked out opens.
//
// Moves hit wild Pokémon too (battle.js), by the type chart: each has health by its stage and flinches when hit. While
// it has a fair share of its health left it turns on whoever hit it and fights back with its species' move, which
// hits softer than a partner's, until they get away or it calms down; weakened, it runs from them instead. At no
// health it faints, and comes back a while later somewhere away from the trainers, as good as new. THREE-free and
// deterministic for a given seed.
import { createRng } from '../core/rng.js';
import { tileAt } from '../world/mapGen.js';
import { isOutdoorTile } from '../world/tiles.js';
import { clearShot, fireMove } from './battle.js';
import { megaOptions, powerOf, stageOf } from './evolution.js';
import { MOVES, moveFor, partnerFor } from './moves.js';
import { typesOf } from './speciesTypes.js';

const WANDER_RADIUS = 4;
/** Units a second a wild Pokémon strolls, and runs from a trainer. */
export const WILD_WALK = 1.1;
export const WILD_RUN = 3.4;
/** How near a trainer comes before a wild Pokémon runs, and how far it runs. */
export const FLEE_RADIUS = 2.5;
const FLEE_DISTANCE = 3.5;
const PAUSE = [1.5, 5]; // seconds between strolls
const CLEARANCE = 1; // tiles of open ground around a spawn
const SPOT_SPACING = 5;

/** How far a trainer throws a Poké Ball. */
export const THROW_RANGE = 6;
/** Units a second a ball flies, and the least time a throw takes. */
export const BALL_SPEED = 11;
const MIN_FLIGHT = 0.22;
/** Seconds each wobble of a ball takes, and before the first. */
export const WOBBLE_SECONDS = 0.55;
/** How many wobbles a catch takes; a break-out comes after none to as many. */
export const WOBBLES = 3;
/** Seconds between a trainer's throws. */
export const THROW_COOLDOWN = 1;
/** The balls a trainer may hold, best first, and how likely each catches a first-stage species. */
export const BALLS = Object.freeze(['ultraBall', 'greatBall', 'pokeBall']);
export const BALL_CATCH = Object.freeze({ pokeBall: 0.5, greatBall: 0.7, ultraBall: 0.9 });
/** The share of a ball's chance left for a species one or two stages along its line. */
export const STAGE_CATCH = Object.freeze([1, 0.75, 0.55]);
/** How much of the rest of the chance weakening a wild Pokémon wins: all its health gone would add this share. */
export const WEAKEN_CATCH = 0.75;

/** A wild Pokémon's health, by its stage. */
export const WILD_HP = Object.freeze([40, 60, 80]);
/** How far a hit pushes a wild Pokémon, and how long it flinches. */
const WILD_KNOCKBACK = 0.35;
export const WILD_HURT_SECONDS = 0.25;
/** Seconds before a fainted wild Pokémon comes back, and how far from every trainer it does. */
export const WILD_RETURN_SECONDS = 30;
const RETURN_AWAY = 12;

/** Below this share of its health a wild Pokémon that is hit runs; above it, it fights back. */
export const WILD_FLEE_HEALTH = 0.35;
/** Seconds a wild Pokémon stays angry after its last hit, and before its first move back. */
export const WILD_ANGER_SECONDS = 7;
export const WILD_WINDUP = 0.6;
/** Its move waits this many times as long between uses as a partner's. */
export const WILD_COOLDOWN = 1.6;
/** Units a second an angry wild Pokémon closes in at, and how far past its move's reach a trainer gets away. */
const WILD_CHASE = 2.2;
const WILD_LEASH = 4;
/** A wild Pokémon that is not angry at anyone. */
const CALM = Object.freeze({ angryAt: -1, angryTime: 0, attackCooldown: 0 });

const openAt = (map, x, y) => isOutdoorTile(tileAt(map, Math.floor(x), Math.floor(y)));

/** True if the straight line from (x0, y0) to (x1, y1) stays on open ground outside. */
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
  for (let tries = 0; spots.length < count && tries < count * 400; tries++) {
    const tx = rng.int(0, map.size - 1);
    const ty = rng.int(0, map.size - 1);
    let open = true;
    for (let dy = -CLEARANCE; dy <= CLEARANCE && open; dy++) {
      for (let dx = -CLEARANCE; dx <= CLEARANCE && open; dx++) open = isOutdoorTile(tileAt(map, tx + dx, ty + dy));
    }
    if (!open) continue;
    const x = tx + 0.5;
    const y = ty + 0.5;
    if (spots.some((s) => (s.x - x) ** 2 + (s.y - y) ** 2 < SPOT_SPACING * SPOT_SPACING)) continue;
    spots.push({ x, y });
  }
  return spots;
}

/** Species `dex`'s types, move and full health, for a wild Pokémon: { types, move, hp, maxHp }. */
export function wildStats(dex) {
  const maxHp = WILD_HP[Math.min(stageOf(dex), WILD_HP.length - 1)];
  const types = typesOf(dex);
  return { types, move: moveFor(types), hp: maxHp, maxHp };
}

/**
 * The wild Pokémon of a match, one per species in `dexes` (National Dex numbers) that finds a spot, and the stream
 * their strolls draw from. Each is { id, dex, types, move, hp, maxHp, x, y, px, py, home, wait, target, fleeing,
 * state, ball, hurtTime, returnTime, angryAt, angryTime, attackCooldown }: `state` is 'free', 'held' while inside a
 * ball (`ball` is that ball's id), or 'fainted' until it comes back (`returnTime` seconds on); `angryAt` is the id
 * of the trainer it is fighting, or -1.
 */
export function createWild(map, dexes, seed) {
  const rng = createRng(seed).fork('wild');
  const spots = wildSpots(map, dexes.length, rng);
  const wild = spots.map((spot, i) => ({
    id: i,
    dex: dexes[i],
    ...wildStats(dexes[i]),
    x: spot.x,
    y: spot.y,
    px: spot.x,
    py: spot.y,
    home: { ...spot },
    wait: rng.range(...PAUSE),
    target: null,
    fleeing: false,
    state: 'free',
    ball: -1,
    hurtTime: 0,
    returnTime: 0,
    ...CALM,
  }));
  return { wild, rng };
}

/** A stroll target within `radius` of (cx, cy), reachable in a straight line from where `w` is, or null. */
function pickTarget(map, w, cx, cy, radius, rng) {
  for (let tries = 0; tries < 6; tries++) {
    const angle = rng.range(-Math.PI, Math.PI);
    const r = rng.range(radius * 0.4, radius);
    const x = cx + Math.cos(angle) * r;
    const y = cy + Math.sin(angle) * r;
    if (clearPath(map, w.x, w.y, x, y)) return { x, y };
  }
  return null;
}

function nearestTrainer(actors, w) {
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

/** Sends `w` running directly away from (fromX, fromY), or as near to that as the ground allows. */
function runFrom(map, w, fromX, fromY) {
  const away = Math.atan2(w.y - fromY, w.x - fromX);
  for (const turn of [0, 0.5, -0.5, 1, -1, 1.6, -1.6]) {
    const x = w.x + Math.cos(away + turn) * FLEE_DISTANCE;
    const y = w.y + Math.sin(away + turn) * FLEE_DISTANCE;
    if (!clearPath(map, w.x, w.y, x, y)) continue;
    w.target = { x, y };
    w.fleeing = true;
    return;
  }
}

/**
 * Wild Pokémon `w` takes `damage` from trainer `by`'s move, pushed along (dirX, dirY): it flinches, and turns on
 * them while it has health to spare, runs from them once weakened, or faints at no health left. Returns the health
 * it lost.
 */
export function hurtWild(sim, w, by, damage, dirX, dirY) {
  const lost = Math.min(w.hp, damage);
  w.hp -= lost;
  w.hurtTime = WILD_HURT_SECONDS;
  const x = w.x + dirX * WILD_KNOCKBACK;
  const y = w.y + dirY * WILD_KNOCKBACK;
  if (clearPath(sim.map, w.x, w.y, x, y)) {
    w.x = x;
    w.y = y;
  }
  if (w.hp <= 0) {
    w.hp = 0;
    w.state = 'fainted';
    w.returnTime = WILD_RETURN_SECONDS;
    w.target = null;
    w.fleeing = false;
    Object.assign(w, CALM);
  } else if (by && healthOf(w) >= WILD_FLEE_HEALTH) {
    // It fights back, a moment after the first hit.
    if (w.angryAt !== by.id) w.attackCooldown = Math.max(w.attackCooldown, WILD_WINDUP);
    w.angryAt = by.id;
    w.angryTime = WILD_ANGER_SECONDS;
    w.target = null;
    w.fleeing = false;
  } else if (by) {
    Object.assign(w, CALM);
    runFrom(sim.map, w, by.x, by.y);
  }
  return lost;
}

/**
 * One step of angry wild Pokémon `w` against trainer `foe`: it closes in to its move's reach, or backs off to it,
 * and uses its move on them whenever it can, pushing a 'wildAttack' event to `out`.
 */
function fightBack(sim, w, foe, dt, out) {
  const move = MOVES[w.move];
  const dx = foe.x - w.x;
  const dy = foe.y - w.y;
  const d = Math.hypot(dx, dy) || 1e-6;
  const ux = dx / d;
  const uy = dy / d;
  w.target = null;
  w.fleeing = false;
  const want = move.melee ? 0.9 : move.range * 0.7;
  const go = d > want + 0.25 ? 1 : d < want - 1 ? -0.6 : 0;
  if (go) {
    const x = w.x + ux * go * WILD_CHASE * dt;
    const y = w.y + uy * go * WILD_CHASE * dt;
    if (openAt(sim.map, x, y)) {
      w.x = x;
      w.y = y;
    }
  }
  if (w.attackCooldown > 0 || w.hurtTime > 0 || d > move.range * (move.melee ? 1 : 0.95) || !clearShot(sim.map, w.x, w.y, foe.x, foe.y)) return;
  w.attackCooldown = move.cooldown * WILD_COOLDOWN;
  fireMove(sim, w.move, w.x, w.y, ux, uy, -1, w.id);
  out.push({ type: 'wildAttack', wild: w.id, dex: w.dex, move: w.move, at: foe.id, x: w.x, y: w.y, dirX: ux, dirY: uy });
}

/** A spot for a fainted wild Pokémon to come back at: open ground away from every trainer, else where it lived. */
function returnSpot(sim, w, rng) {
  for (let tries = 0; tries < 60; tries++) {
    const [spot] = wildSpots(sim.map, 1, rng);
    if (!spot) break;
    if (sim.actors.every((a) => !a.alive || Math.hypot(a.x - spot.x, a.y - spot.y) >= RETURN_AWAY)) return spot;
  }
  return { ...w.home };
}

/**
 * One step of every wild Pokémon: a free one fights back at whoever angered it, else runs from trainers close by,
 * else strolls near home; a fainted one counts down to coming back. Pushes { type: 'wildAttack', wild, dex, move,
 * at, x, y, dirX, dirY } to `out` for each move it uses and { type: 'wildReturn', wild, dex, x, y } for each that
 * comes back.
 */
export function stepWild(sim, dt, out = []) {
  const { map, wild, wildRng: rng } = sim;
  for (const w of wild) {
    w.px = w.x;
    w.py = w.y;
    w.hurtTime = Math.max(0, w.hurtTime - dt);
    if (w.state === 'fainted') {
      w.returnTime -= dt;
      if (w.returnTime > 0) continue;
      const spot = returnSpot(sim, w, rng);
      Object.assign(w, { ...wildStats(w.dex), ...CALM, x: spot.x, y: spot.y, px: spot.x, py: spot.y, home: { ...spot }, state: 'free', target: null, fleeing: false, wait: rng.range(...PAUSE), returnTime: 0 });
      out.push({ type: 'wildReturn', wild: w.id, dex: w.dex, x: w.x, y: w.y });
      continue;
    }
    if (w.state !== 'free') continue;
    w.attackCooldown = Math.max(0, w.attackCooldown - dt);
    if (w.angryAt >= 0) {
      // Fighting back, until its foe is out, gets away, or it calms down.
      const foe = sim.actors[w.angryAt];
      w.angryTime -= dt;
      const away = foe ? Math.hypot(foe.x - w.x, foe.y - w.y) > MOVES[w.move].range + WILD_LEASH : true;
      if (!foe?.alive || away || w.angryTime <= 0 || sim.winner >= 0) Object.assign(w, CALM);
      else {
        fightBack(sim, w, foe, dt, out);
        continue;
      }
    }
    const threat = nearestTrainer(sim.actors, w);
    if (threat && !w.fleeing) runFrom(map, w, threat.x, threat.y);
    if (!w.target) {
      w.wait -= dt;
      if (w.wait > 0) continue;
      w.wait = rng.range(...PAUSE);
      // Mostly around where it lives, so the island stays evenly dotted with Pokémon.
      const fromHome = Math.hypot(w.x - w.home.x, w.y - w.home.y) > WANDER_RADIUS * 1.5;
      w.target = pickTarget(map, w, fromHome ? w.home.x : w.x, fromHome ? w.home.y : w.y, WANDER_RADIUS, rng);
      if (!w.target) continue;
    }
    const dx = w.target.x - w.x;
    const dy = w.target.y - w.y;
    const dist = Math.hypot(dx, dy);
    const step = Math.min(dist, (w.fleeing ? WILD_RUN : WILD_WALK) * dt);
    if (dist > 1e-3) {
      w.x += (dx / dist) * step;
      w.y += (dy / dist) * step;
    }
    if (dist - step < 0.05) {
      w.target = null;
      w.fleeing = false;
    }
  }
}

/** The best ball in `bag`, or null with none. */
export function bestBall(bag) {
  return BALLS.find((id) => bag[id] > 0) ?? null;
}

/** How likely `ball` catches species `dex` with `health` (0 to 1) of its health left. */
export function catchChance(ball, dex, health = 1) {
  const base = (BALL_CATCH[ball] ?? 0) * STAGE_CATCH[Math.min(stageOf(dex), STAGE_CATCH.length - 1)];
  const weakened = 1 - Math.max(0, Math.min(1, health));
  return base + (1 - base) * WEAKEN_CATCH * weakened;
}

/** How much of its health wild Pokémon `w` has left, 0 to 1. */
export const healthOf = (w) => (w.maxHp > 0 ? w.hp / w.maxHp : 1);

/**
 * What trainer `a` would throw at, if they threw now: { wild, ball, chance } for the nearest free wild Pokémon in
 * reach with nothing in the way and their best ball, or null when there is none, they hold no ball or can't throw.
 */
export function catchTarget(sim, a) {
  if (!a.alive || a.evolveTime > 0 || sim.winner >= 0) return null;
  const ball = bestBall(a.bag);
  if (!ball || sim.balls.some((b) => b.owner === a.id)) return null;
  let best = null;
  let bestDist = THROW_RANGE * THROW_RANGE;
  for (const w of sim.wild) {
    if (w.state !== 'free') continue;
    const d = (w.x - a.x) ** 2 + (w.y - a.y) ** 2;
    if (d > bestDist || !clearShot(sim.map, a.x, a.y, w.x, w.y)) continue;
    best = w;
    bestDist = d;
  }
  return best ? { wild: best, ball, chance: catchChance(ball, best.dex, healthOf(best)) } : null;
}

/**
 * Trainer `a` throws their best ball at the wild Pokémon catchTarget() picks, if any and their last throw was a
 * while ago. Returns the 'ballThrow' event, or null.
 */
export function tryThrow(sim, a) {
  if (a.throwCooldown > 0) return null;
  const target = catchTarget(sim, a);
  if (!target) return null;
  const { wild: w, ball: item } = target;
  a.bag[item]--;
  a.throwCooldown = THROW_COOLDOWN;
  const flight = Math.max(MIN_FLIGHT, Math.hypot(w.x - a.x, w.y - a.y) / BALL_SPEED);
  const ball = { id: sim.nextBall++, owner: a.id, wild: w.id, item, fromX: a.x, fromY: a.y, x: a.x, y: a.y, t: 0, flight, landed: false, wobbles: 0, caught: false };
  sim.balls.push(ball);
  return { type: 'ballThrow', id: a.id, ball: ball.id, item, wild: w.id, dex: w.dex, x: a.x, y: a.y, tx: w.x, ty: w.y, flight };
}

/** Where a trainer lets their old partner go: just behind them on open ground, else where the ball caught. */
function releaseSpot(map, a, ball) {
  const dx = a.x - ball.x;
  const dy = a.y - ball.y;
  const d = Math.hypot(dx, dy) || 1;
  const x = a.x + (dx / d) * 0.8;
  const y = a.y + (dy / d) * 0.8;
  return openAt(map, x, y) && openAt(map, a.x, a.y) ? { x, y } : { x: ball.x, y: ball.y };
}

/**
 * Trainer `a`'s partner becomes wild Pokémon `w`'s species, and their old partner takes its place as a wild
 * Pokémon, let go next to them. Returns the old partner's dex.
 */
function swapPartner(sim, a, w, ball) {
  const old = a.dex;
  Object.assign(a, partnerFor(w.dex));
  a.stage = stageOf(a.dex);
  a.power = powerOf(a.stage);
  a.exp = 0;
  a.mega = '';
  a.megaReady = false;
  a.megaForm = '';
  a.canMega = megaOptions(a.dex, sim.canMegaTo).length > 0;
  const spot = releaseSpot(sim.map, a, ball);
  Object.assign(w, { dex: old, ...wildStats(old), ...CALM, x: spot.x, y: spot.y, px: spot.x, py: spot.y, home: { ...spot }, target: null, fleeing: false, state: 'free', ball: -1, wait: 0, hurtTime: 0 });
  runFrom(sim.map, w, a.x, a.y);
  return old;
}

/**
 * One step of every ball on its way or wobbling, pushing what happened to `out` as events: 'ballLand' when it
 * reaches its Pokémon, 'ballWobble' for each wobble, then 'caught' or 'breakOut'; or 'ballMiss' when its Pokémon is
 * gone by the time it gets there.
 */
export function stepBalls(sim, dt, out) {
  const { balls } = sim;
  for (let i = 0; i < balls.length; i++) {
    const ball = balls[i];
    const owner = sim.actors[ball.owner];
    const w = sim.wild[ball.wild];
    ball.t += dt;
    let done = false;
    if (!ball.landed) {
      // It homes in on its Pokémon as it runs.
      const f = Math.min(1, ball.t / ball.flight);
      ball.x = ball.fromX + (w.x - ball.fromX) * f;
      ball.y = ball.fromY + (w.y - ball.fromY) * f;
      if (f >= 1 && w.state !== 'free') {
        // Its Pokémon fainted, or another ball got it first: this one falls empty, and is lost.
        out.push({ type: 'ballMiss', id: ball.owner, ball: ball.id, item: ball.item, wild: w.id, x: ball.x, y: ball.y });
        done = true;
      } else if (f >= 1) {
        ball.landed = true;
        ball.t = 0;
        w.state = 'held';
        w.ball = ball.id;
        w.target = null;
        w.fleeing = false;
        Object.assign(w, CALM);
        // Decided as it lands: a catch takes every wobble, a break-out comes after none to all of them.
        ball.caught = sim.catchRng.next() < catchChance(ball.item, w.dex, healthOf(w));
        ball.breakAfter = ball.caught ? WOBBLES : sim.catchRng.int(0, WOBBLES);
        out.push({ type: 'ballLand', id: ball.owner, ball: ball.id, item: ball.item, wild: w.id, dex: w.dex, x: ball.x, y: ball.y });
      }
    } else {
      const wobble = Math.floor(ball.t / WOBBLE_SECONDS);
      const failed = !owner.alive;
      while (ball.wobbles < Math.min(wobble, ball.breakAfter) && !failed) {
        ball.wobbles++;
        out.push({ type: 'ballWobble', id: ball.owner, ball: ball.id, item: ball.item, wobble: ball.wobbles, x: ball.x, y: ball.y });
      }
      if (failed || (!ball.caught && wobble > ball.breakAfter)) {
        w.state = 'free';
        w.ball = -1;
        runFrom(sim.map, w, owner.x, owner.y);
        out.push({ type: 'breakOut', id: ball.owner, ball: ball.id, item: ball.item, wild: w.id, dex: w.dex, wobbles: ball.wobbles, x: ball.x, y: ball.y });
        done = true;
      } else if (ball.caught && wobble > WOBBLES) {
        const dex = w.dex;
        const released = swapPartner(sim, owner, w, ball);
        out.push({ type: 'caught', id: ball.owner, ball: ball.id, item: ball.item, wild: w.id, dex, released, stage: owner.stage, move: owner.move, x: ball.x, y: ball.y, rx: w.x, ry: w.y });
        done = true;
      }
    }
    if (done) balls.splice(i--, 1);
  }
}
