// Bot brains: wander between waypoints, steer around solid tiles by probing the
// tile grid, keep a little distance from other actors, and unstick when they
// make no progress for 2 s. THREE-free and deterministic for a given seed.
import { tileAt } from '../world/mapGen.js';
import { isWalkableTile } from '../world/tiles.js';
import { overlapsSolid } from './collision.js';
import { ACTOR_RADIUS } from './sim.js';

const STUCK_TIME = 2.0; // seconds without progress before unsticking
const STUCK_PROGRESS = 0.5; // units of progress that count
const PROBES = [0.7, 1.4]; // look-ahead distances
const ANGLES = [0, 0.45, -0.45, 0.9, -0.9, 1.35, -1.35, 1.8, -1.8, 2.4, -2.4, Math.PI];
const SEPARATION_RANGE = 1.2;

function clearAhead(map, x, y, dx, dy) {
  for (const d of PROBES) {
    if (overlapsSolid(map, x + dx * d, y + dy * d, ACTOR_RADIUS + 0.05)) return false;
  }
  return true;
}

function pickWaypoint(sim, actor, brain, rng) {
  const { map } = sim;
  brain.bestDist = Infinity;
  brain.progressTimer = 0;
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
    if (!isWalkableTile(tileAt(map, tx, ty))) continue;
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
    };
    brains.set(actor.id, brain);
  }
  return { rng, brains };
}

const nearby = [];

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

    const dx = brain.wpX - a.x;
    const dy = brain.wpY - a.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 0.6) {
      brain.pause = rng.range(0.4, 2.2);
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

    // Steer: the first direction near the goal whose look-ahead is clear.
    const ux = dx / dist;
    const uy = dy / dist;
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
