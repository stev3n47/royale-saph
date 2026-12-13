// Battles: every trainer's partner has one move (gameplay/moves.js). Using it sends shots out toward the
// trainer's aim, or else the nearest rival in reach, or else the way they face. Shots fly over water and
// tall grass but stop at walls, trees and furniture; one that reaches a trainer hurts them, by how the
// move's type fares against their partner's types, and knocks them back a little. A trainer who is rolling
// can't be hit: shots pass through them. THREE-free and deterministic.
import { tileAt } from '../world/mapGen.js';
import { TILE, isSolidTile } from '../world/tiles.js';
import { MOVES } from './moves.js';
import { DAMAGE_FACTOR, effectLabel, effectiveness } from './types.js';

/** How far shots move between checks, so a fast one can't skip over a trainer or a wall. */
const SUBSTEP = 0.2;
/** How far a hit pushes its target, in units. */
export const KNOCKBACK = 0.3;
/** Seconds a hit trainer flinches for: the view flashes them. */
export const HURT_SECONDS = 0.25;
/** A shot leaves this far in front of its trainer. */
const MUZZLE = 0.45;
/** A trainer's body, as far as shots are concerned: a touch wider than they stand. */
const ACTOR_REACH = 0.34;
/** Auto-aim looks this much past a move's range, as a target moving in would be in reach by then. */
export const AIM_SLACK = 1.15;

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

function facingDir(actor) {
  switch (actor.facing) {
    case 'up': return [0, -1];
    case 'left': return [-1, 0];
    case 'right': return [1, 0];
    default: return [0, 1];
  }
}

/**
 * Uses the actor's move if they asked to and can: not while rolling, between uses or once the match is won.
 * Returns the 'attack' event, or null.
 */
export function tryAttack(sim, actor) {
  if (!actor.alive || actor.attackCooldown > 0 || actor.rollTime > 0 || sim.winner >= 0) return null;
  const move = MOVES[actor.move];
  let dx = actor.intent.aimX;
  let dy = actor.intent.aimY;
  let target = -1;
  if (Math.hypot(dx, dy) < 1e-3) {
    const other = findTarget(sim, actor, move.range * AIM_SLACK);
    if (other) {
      dx = other.x - actor.x;
      dy = other.y - actor.y;
      target = other.id;
    } else [dx, dy] = facingDir(actor);
  }
  const len = Math.hypot(dx, dy);
  dx /= len;
  dy /= len;
  actor.attackCooldown = move.cooldown;
  actor.aimX = dx;
  actor.aimY = dy;
  for (let i = 0; i < move.shots; i++) {
    const angle = (i - (move.shots - 1) / 2) * move.spread;
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const sx = dx * c - dy * s;
    const sy = dx * s + dy * c;
    const x = actor.x + sx * MUZZLE;
    const y = actor.y + sy * MUZZLE;
    sim.shots.push({ id: sim.nextShot++, owner: actor.id, move: actor.move, x, y, px: x, py: y, dx: sx, dy: sy, left: move.range - MUZZLE, dodged: [] });
  }
  return { type: 'attack', id: actor.id, move: actor.move, x: actor.x, y: actor.y, dirX: dx, dirY: dy, target };
}

/**
 * Moves every shot on by `dt`. Returns what happened, in order: { type: 'hit', shot, target, damage, effect,
 * multiplier }, { type: 'dodge', shot, target } and { type: 'shotEnd', shot, reason: 'wall' | 'range' }. The
 * caller applies hits: health, knockback, who is out.
 */
export function stepShots(sim, dt, out = []) {
  const { map, actors, shots } = sim;
  let keep = 0;
  for (const shot of shots) {
    shot.px = shot.x;
    shot.py = shot.y;
    const move = MOVES[shot.move];
    let travel = Math.min(move.speed * dt, shot.left);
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
        if (!a.alive || a.id === shot.owner) continue;
        const d = Math.hypot(a.x - shot.x, a.y - shot.y);
        if (d > move.radius + ACTOR_REACH || d >= hitD) continue;
        if (a.rollTime > 0) {
          if (!shot.dodged.includes(a.id)) {
            shot.dodged.push(a.id);
            out.push({ type: 'dodge', shot, target: a });
          }
          continue;
        }
        hit = a;
        hitD = d;
      }
      if (hit) {
        const multiplier = DAMAGE_FACTOR[effectiveness(move.type, hit.types)] ?? 1;
        out.push({ type: 'hit', shot, target: hit, damage: Math.max(1, Math.round(move.damage * multiplier)), effect: effectLabel(multiplier), multiplier });
        ended = 'hit';
      } else if (shot.left <= 1e-9) ended = 'range';
    }
    if (ended && ended !== 'hit') out.push({ type: 'shotEnd', shot, reason: ended });
    if (!ended) shots[keep++] = shot;
  }
  shots.length = keep;
  return out;
}
