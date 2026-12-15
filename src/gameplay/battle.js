// Battles: every trainer's partner has one move (gameplay/moves.js). Using it sends shots out toward the
// trainer's aim, or else the nearest rival in reach, or else the way they face. Shots fly over water and
// tall grass but stop at walls, trees and furniture; one that reaches a trainer hurts them, by how the
// move's type fares against their partner's types, and knocks them back a little. A trainer who is rolling
// can't be hit: shots pass through them, as they do through one whose partner is evolving. A close-range strike
// cuts through any rival's shot it meets and carries on; two strikes that meet cancel each other out. A special's
// shots can't be cut down, and some go through everyone in their way (moves.js). Moves hit harder as a partner
// evolves, and a Mega's trainer takes less from them (evolution.js). Shots hit free wild Pokémon too (wild.js), and
// a move with no rival in reach aims at the nearest one. THREE-free and deterministic.
import { tileAt } from '../world/mapGen.js';
import { TILE, isSolidTile } from '../world/tiles.js';
import { MEGA_GUARD } from './evolution.js';
import { MOVES, MOVE_INFO } from './moves.js';
import { DAMAGE_FACTOR, effectLabel, effectiveness } from './types.js';

/** How far shots move between checks, so a fast one can't skip over a trainer or a wall. */
const SUBSTEP = 0.2;
/** How far a hit pushes its target, in units. */
export const KNOCKBACK = 0.3;
/** Seconds a hit trainer flinches for: the view flashes them. */
export const HURT_SECONDS = 0.25;
/** A shot leaves this far in front of its trainer. */
export const MUZZLE = 0.45;
/** A trainer's body, as far as shots are concerned: a touch wider than they stand. */
export const ACTOR_REACH = 0.34;
/** Auto-aim looks this much past a move's range, as a target moving in would be in reach by then. */
export const AIM_SLACK = 1.15;
/** A wild Pokémon's body, as far as shots are concerned. */
export const WILD_REACH = 0.4;
/** How hard a wild Pokémon's move hits, against a partner's at its first stage. */
export const WILD_POWER = 0.6;
const WILD_ATTACKER = Object.freeze({ power: WILD_POWER });

/** Who a shot's damage comes from: its trainer, or for a wild Pokémon's (`shot.wild` its id), one as strong as they are. */
export const attackerOf = (sim, shot) => (shot.wild >= 0 ? WILD_ATTACKER : sim.actors[shot.owner]);

/** True if a shot can't pass the point (x, y): a building, a tree, a room's wall or furniture. Not water. */
export function blocksShot(map, x, y) {
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  const tile = tileAt(map, tx, ty);
  if (tile === TILE.WATER) return false;
  if (isSolidTile(tile)) return true;
  if (tile !== TILE.FLOOR) return false;
  for (const b of map.rooms[map.roomIndex[ty * map.size + tx]].solids) {
    if (x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3]) return true;
  }
  return false;
}

/** True if nothing blocks a shot between (x0, y0) and (x1, y1). */
export function clearShot(map, x0, y0, x1, y1) {
  const d = Math.hypot(x1 - x0, y1 - y0);
  const n = Math.ceil(d / SUBSTEP);
  for (let i = 1; i < n; i++) {
    const t = i / n;
    if (blocksShot(map, x0 + (x1 - x0) * t, y0 + (y1 - y0) * t)) return false;
  }
  return true;
}

/**
 * The nearest living rival of `actor` within `range` that a shot could reach, or null. Rivals in front of
 * them count as a little nearer, so aim keeps to whoever they face when two are about as close.
 */
export function findTarget(sim, actor, range) {
  let best = null;
  let bestScore = Infinity;
  const [fx, fy] = facingDir(actor);
  for (const other of sim.actors) {
    if (other === actor || !other.alive) continue;
    const dx = other.x - actor.x;
    const dy = other.y - actor.y;
    const d = Math.hypot(dx, dy);
    if (d > range || d < 1e-6) continue;
    const ahead = (dx * fx + dy * fy) / d; // -1 behind to 1 ahead
    const score = d * (1.15 - ahead * 0.15);
    if (score >= bestScore || !clearShot(sim.map, actor.x, actor.y, other.x, other.y)) continue;
    best = other;
    bestScore = score;
  }
  return best;
}

/**
 * The nearest free wild Pokémon within `range` of `actor` that a shot could reach, or null: what a move aims at
 * when no rival is in reach.
 */
export function findWildTarget(sim, actor, range) {
  let best = null;
  let bestDist = range * range;
  for (const w of sim.wild ?? []) {
    if (w.state !== 'free') continue;
    const d = (w.x - actor.x) ** 2 + (w.y - actor.y) ** 2;
    if (d > bestDist || !clearShot(sim.map, actor.x, actor.y, w.x, w.y)) continue;
    best = w;
    bestDist = d;
  }
  return best;
}

/**
 * Where `actor`'s move or special aims by itself within `range`: the nearest rival in reach ({ x, y, target }), else
 * the nearest wild Pokémon ({ x, y, wild }), else null.
 */
export function autoAim(sim, actor, range) {
  const other = findTarget(sim, actor, range);
  if (other) return { x: other.x, y: other.y, target: other.id, wild: -1 };
  const w = findWildTarget(sim, actor, range);
  return w ? { x: w.x, y: w.y, target: -1, wild: w.id } : null;
}

/** The way `actor` faces, as a unit vector. */
export function facingDir(actor) {
  switch (actor.facing) {
    case 'up': return [0, -1];
    case 'left': return [-1, 0];
    case 'right': return [1, 0];
    default: return [0, 1];
  }
}

/**
 * Uses the actor's move if they asked to and can: not while rolling or evolving, between uses or once the match is
 * won. Returns the 'attack' event, or null.
 */
export function tryAttack(sim, actor) {
  if (!actor.alive || actor.attackCooldown > 0 || actor.rollTime > 0 || actor.evolveTime > 0 || sim.winner >= 0) return null;
  const move = MOVES[actor.move];
  let dx = actor.intent.aimX;
  let dy = actor.intent.aimY;
  let target = -1;
  let wildTarget = -1;
  if (Math.hypot(dx, dy) < 1e-3) {
    const aim = autoAim(sim, actor, move.range * AIM_SLACK);
    if (aim) {
      dx = aim.x - actor.x;
      dy = aim.y - actor.y;
      target = aim.target;
      wildTarget = aim.wild;
    } else [dx, dy] = facingDir(actor);
  }
  const len = Math.hypot(dx, dy);
  dx /= len;
  dy /= len;
  actor.attackCooldown = move.cooldown;
  actor.aimX = dx;
  actor.aimY = dy;
  fireMove(sim, actor.move, actor.x, actor.y, dx, dy, actor.id);
  return { type: 'attack', id: actor.id, move: actor.move, x: actor.x, y: actor.y, dirX: dx, dirY: dy, target, wildTarget };
}

/**
 * Sends move `moveId`'s shots out from (x, y) along the unit direction (dx, dy), fanned out as the move does:
 * trainer `owner`'s, or with `wild` a wild Pokémon's (its id; `owner` is then -1, so they can hit any trainer).
 */
export function fireMove(sim, moveId, x, y, dx, dy, owner, wild = -1) {
  const move = MOVES[moveId];
  for (let i = 0; i < move.shots; i++) {
    const angle = (i - (move.shots - 1) / 2) * move.spread;
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const sx = dx * c - dy * s;
    const sy = dx * s + dy * c;
    const sx0 = x + sx * MUZZLE;
    const sy0 = y + sy * MUZZLE;
    const shot = { id: sim.nextShot++, owner, move: moveId, x: sx0, y: sy0, px: sx0, py: sy0, dx: sx, dy: sy, left: move.range - MUZZLE, dodged: [] };
    if (wild >= 0) shot.wild = wild;
    sim.shots.push(shot);
  }
}

/**
 * The first moment, as a fraction 0 to 1 of a step, that a point at (px, py) moving by (vx, vy) over the step
 * comes within `reach` of the origin, or null if it doesn't.
 */
export function firstTouch(px, py, vx, vy, reach) {
  const c = px * px + py * py - reach * reach;
  if (c <= 0) return 0;
  const a = vx * vx + vy * vy;
  const b = px * vx + py * vy;
  if (a < 1e-12 || b >= 0) return null; // not closing in
  const disc = b * b - a * c;
  if (disc < 0) return null;
  const t = (-b - Math.sqrt(disc)) / a;
  return t <= 1 ? t : null;
}

/**
 * Where close-range strikes meet rivals' shots in the next `dt`, all moving straight: a Map from each shot that
 * is stopped to { at, by, reason }, `at` the fraction of the step it gets to, `by` the shot that stopped it, and
 * `reason` 'cut' (a strike through a shot) or 'clash' (two strikes, both stopped). The earliest meeting counts.
 * A special's shots are never stopped, and a special's strike cuts down any strike it meets.
 */
export function findCuts(shots, dt) {
  const cuts = new Map();
  const record = (shot, at, by, reason) => {
    const known = cuts.get(shot);
    if (!known || at < known.at) cuts.set(shot, { at, by, reason });
  };
  for (const strike of shots) {
    const sm = MOVE_INFO[strike.move];
    if (!sm.melee) continue;
    const st = Math.min(sm.speed * dt, strike.left);
    for (const other of shots) {
      if (other === strike || other.owner === strike.owner) continue;
      const om = MOVE_INFO[other.move];
      if (om.special) continue;
      const ot = Math.min(om.speed * dt, other.left);
      // When they first touch over the step: where `other` is, relative to the strike, at the start, and how
      // that changes by the end.
      const px = other.x - strike.x;
      const py = other.y - strike.y;
      const vx = other.dx * ot - strike.dx * st;
      const vy = other.dy * ot - strike.dy * st;
      const at = firstTouch(px, py, vx, vy, sm.radius + om.radius);
      if (at === null) continue;
      if (om.melee && !sm.special) {
        record(other, at, strike, 'clash');
        record(strike, at, other, 'clash');
      } else record(other, at, strike, 'cut');
    }
  }
  return cuts;
}

/** The damage a move of `owner`'s does to `target`: { damage, effect, multiplier }. */
export function damageOf(move, owner, target) {
  const multiplier = DAMAGE_FACTOR[effectiveness(move.type, target.types)] ?? 1;
  const power = owner?.power ?? 1;
  const guard = target.mega ? MEGA_GUARD : 1;
  return { damage: Math.max(1, Math.round(move.damage * multiplier * power * guard)), effect: effectLabel(multiplier), multiplier };
}

/**
 * Moves every shot on by `dt`. Returns what happened, in order: { type: 'hit', shot, target, damage, effect,
 * multiplier, dirX, dirY }, { type: 'wildHit', shot, wild, damage, effect, multiplier, dirX, dirY } for a wild
 * Pokémon, { type: 'dodge', shot, target } and { type: 'shotEnd', shot, reason: 'wall' | 'range' | 'cut' | 'clash',
 * by }, `by` the strike that cut it or clashed with it. A shot that goes through trainers (a special's `pierce`) hits
 * each once and flies on. The caller applies hits: health, knockback, who is out.
 */
export function stepShots(sim, dt, out = []) {
  const { map, actors, shots } = sim;
  const cuts = findCuts(shots, dt);
  let keep = 0;
  for (const shot of shots) {
    shot.px = shot.x;
    shot.py = shot.y;
    const move = MOVE_INFO[shot.move];
    const cut = cuts.get(shot);
    // A shot that is cut goes only as far as the strike that meets it, unless it hits something first.
    let travel = Math.min(move.speed * dt, shot.left) * (cut ? cut.at : 1);
    let ended = null;
    while (travel > 1e-9 && !ended) {
      const step = Math.min(SUBSTEP, travel);
      travel -= step;
      shot.left -= step;
      shot.x += shot.dx * step;
      shot.y += shot.dy * step;
      if (blocksShot(map, shot.x, shot.y)) {
        ended = 'wall';
        break;
      }
      // The nearest trainer the shot touches, lowest id on a tie.
      let hit = null;
      let hitD = Infinity;
      for (const a of actors) {
        if (!a.alive || a.id === shot.owner || shot.hits?.includes(a.id)) continue;
        const d = Math.hypot(a.x - shot.x, a.y - shot.y);
        if (d > move.radius + ACTOR_REACH || d >= hitD) continue;
        // Rolling or evolving: the shot passes through. Only a roll is a dodge.
        if (a.rollTime > 0 || a.evolveTime > 0) {
          if (!shot.dodged.includes(a.id)) {
            shot.dodged.push(a.id);
            if (a.rollTime > 0) out.push({ type: 'dodge', shot, target: a });
          }
          continue;
        }
        hit = a;
        hitD = d;
      }
      // A wild Pokémon nearer than any trainer takes the shot instead; a wild Pokémon's own shots pass them by.
      let wildHit = null;
      for (const w of shot.wild >= 0 ? [] : sim.wild ?? []) {
        if (w.state !== 'free' || shot.wildHits?.includes(w.id)) continue;
        const d = Math.hypot(w.x - shot.x, w.y - shot.y);
        if (d > move.radius + WILD_REACH || d >= hitD) continue;
        wildHit = w;
        hitD = d;
      }
      if (wildHit) {
        out.push({ type: 'wildHit', shot, wild: wildHit, ...damageOf(move, attackerOf(sim, shot), wildHit), dirX: shot.dx, dirY: shot.dy });
        if (move.pierce) (shot.wildHits ??= []).push(wildHit.id);
        else ended = 'hit';
      } else if (hit) {
        out.push({ type: 'hit', shot, target: hit, ...damageOf(move, attackerOf(sim, shot), hit), dirX: shot.dx, dirY: shot.dy });
        if (move.pierce) (shot.hits ??= []).push(hit.id);
        else ended = 'hit';
      }
      if (!ended && shot.left <= 1e-9) ended = 'range';
    }
    if (!ended && cut) ended = cut.reason;
    if (ended && ended !== 'hit') out.push({ type: 'shotEnd', shot, reason: ended, by: cut && ended === cut.reason ? cut.by : null });
    if (!ended) shots[keep++] = shot;
  }
  shots.length = keep;
  return out;
}
