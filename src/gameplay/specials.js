// Specials: each partner's big move (moves.js SPECIALS), once its trainer's special meter is full. The meter
// fills slowly over time, and faster with damage dealt and taken; using the special empties it. A beam, a barrage,
// a nova or a dash goes out as shots (battle.js); a rain marks the spot it aims at and brings its strikes down
// there one after another, each hitting everyone near where it lands unless they roll out of the way. THREE-free
// and deterministic.
import { ACTOR_REACH, AIM_SLACK, MUZZLE, WILD_REACH, autoAim, damageOf, facingDir } from './battle.js';
import { MOVE_INFO } from './moves.js';

/** Seconds the special meter takes to fill on its own. */
export const CHARGE_SECONDS = 45;
/** Of a full meter: how much each point of damage dealt, and taken, adds. */
export const CHARGE_DEALT = 1 / 110;
export const CHARGE_TAKEN = 1 / 160;
/** Seconds after a special before its trainer's move can be used again. */
export const SPECIAL_RECOVER = 0.45;
/** How far from the spot a rain aims at its strikes after the first come down, in units. */
const RAIN_SCATTER = 0.8;
/** A rain with no one to aim at comes down this far in front of its trainer, of its range. */
const RAIN_AHEAD = 0.6;

/** Adds `amount` to `actor`'s special meter, up to full. Returns true if this filled it. */
export function addCharge(actor, amount) {
  if (!actor?.alive || actor.charge >= 1 || !(amount > 0)) return false;
  actor.charge = Math.min(1, actor.charge + amount);
  return actor.charge >= 1;
}

/**
 * Uses the actor's special if they asked to and can: with a full meter, not while rolling or evolving, or once the
 * match is won. It aims as a move does: at the trainer's aim, or the nearest rival in reach, or the way they face;
 * a rain comes down at the point aimed at, as far as its range. Returns the 'special' event, or null.
 */
export function trySpecial(sim, actor) {
  if (!actor.alive || actor.charge < 1 || actor.rollTime > 0 || actor.evolveTime > 0 || sim.winner >= 0) return null;
  const id = actor.specialMove;
  const move = MOVE_INFO[id];
  if (!move?.special) return null;
  let dx = actor.intent.aimX;
  let dy = actor.intent.aimY;
  let target = -1;
  let aimed = Math.hypot(dx, dy) >= 1e-3;
  if (!aimed) {
    const aim = autoAim(sim, actor, move.range * AIM_SLACK);
    if (aim) {
      dx = aim.x - actor.x;
      dy = aim.y - actor.y;
      target = aim.target;
      aimed = true;
    } else [dx, dy] = facingDir(actor);
  }
  const len = Math.hypot(dx, dy);
  const ux = dx / len;
  const uy = dy / len;
  actor.charge = 0;
  actor.attackCooldown = Math.max(actor.attackCooldown, SPECIAL_RECOVER);
  actor.aimX = ux;
  actor.aimY = uy;
  const event = { type: 'special', id: actor.id, move: id, kind: move.kind, x: actor.x, y: actor.y, dirX: ux, dirY: uy, tx: actor.x, ty: actor.y, target };

  if (move.kind === 'rain') {
    const reach = aimed ? Math.min(len, move.range) : move.range * RAIN_AHEAD;
    const tx = actor.x + ux * reach;
    const ty = actor.y + uy * reach;
    for (let k = 0; k < move.strikes; k++) {
      // The first on the spot, the rest scattered round it, turning by the golden angle.
      const angle = k * 2.39996;
      const r = k === 0 ? 0 : RAIN_SCATTER;
      const delay = move.delay + k * move.every;
      sim.strikes.push({ id: sim.nextShot++, owner: actor.id, move: id, x: tx + Math.cos(angle) * r, y: ty + Math.sin(angle) * r, delay, total: delay });
    }
    event.tx = tx;
    event.ty = ty;
    return event;
  }

  for (let i = 0; i < move.shots; i++) {
    const angle = (i - (move.shots - 1) / 2) * move.spread;
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const sx = ux * c - uy * s;
    const sy = ux * s + uy * c;
    const x = actor.x + sx * MUZZLE;
    const y = actor.y + sy * MUZZLE;
    sim.shots.push({ id: sim.nextShot++, owner: actor.id, move: id, x, y, px: x, py: y, dx: sx, dy: sy, left: move.range - MUZZLE, dodged: [], hits: [] });
  }
  if (move.dash) {
    // Thrown forward behind the strike, as in a roll: nothing hits them on the way.
    actor.rollTime = move.dash;
    actor.rollDirX = ux;
    actor.rollDirY = uy;
  }
  event.tx = actor.x + ux * move.range;
  event.ty = actor.y + uy * move.range;
  return event;
}

/**
 * Counts down every rain strike by `dt` and brings down those whose time has come. Returns what happened, in order:
 * { type: 'strike', shot: strike } as each lands, then { type: 'hit', shot: strike, target, damage, effect, multiplier,
 * dirX, dirY } for each trainer within its reach, or { type: 'dodge', shot: strike, target } for one rolling, and
 * { type: 'wildHit', shot: strike, wild, ... } for each wild Pokémon within it. Those evolving are passed over.
 */
export function stepStrikes(sim, dt, out = []) {
  const { actors, strikes } = sim;
  let keep = 0;
  for (const strike of strikes) {
    strike.delay -= dt;
    if (strike.delay > 0) {
      strikes[keep++] = strike;
      continue;
    }
    const move = MOVE_INFO[strike.move];
    out.push({ type: 'strike', shot: strike });
    for (const a of actors) {
      if (!a.alive || a.id === strike.owner) continue;
      const rx = a.x - strike.x;
      const ry = a.y - strike.y;
      const d = Math.hypot(rx, ry);
      if (d > move.radius + ACTOR_REACH) continue;
      if (a.rollTime > 0) out.push({ type: 'dodge', shot: strike, target: a });
      if (a.rollTime > 0 || a.evolveTime > 0) continue;
      const dirX = d > 1e-6 ? rx / d : 0;
      const dirY = d > 1e-6 ? ry / d : 0;
      out.push({ type: 'hit', shot: strike, target: a, ...damageOf(move, actors[strike.owner], a), dirX, dirY });
    }
    for (const w of sim.wild ?? []) {
      if (w.state !== 'free') continue;
      const rx = w.x - strike.x;
      const ry = w.y - strike.y;
      const d = Math.hypot(rx, ry);
      if (d > move.radius + WILD_REACH) continue;
      out.push({ type: 'wildHit', shot: strike, wild: w, ...damageOf(move, actors[strike.owner], w), dirX: d > 1e-6 ? rx / d : 0, dirY: d > 1e-6 ? ry / d : 0 });
    }
  }
  strikes.length = keep;
  return out;
}
