// Bot brains: wander between waypoints, steer around solid tiles by probing the
// tile grid, keep a little distance from other actors, and unstick when they
// make no progress for 2 s. Now and then a bot goes into a nearby house that
// still holds loot: up to its door, through the doorway, from item to item, and
// out again. Each bot notices a new storm circle after a while of its own (some
// are careless) and heads inside it, at once if the storm hurts; hurt bots drink
// potions. A bot that sees a rival in its sight, or is hit, battles: it keeps to
// its move's range, circles, aims ahead of a moving rival, rolls out of the way
// of shots, and backs off when hurt with nothing to heal. The storm comes first:
// a bot heading for safety fights only on the way. A bot with its special meter
// full uses its special on a rival in its reach, and rolls out from where a
// rival's rain is about to land. A bot holding a Mega uses it in a battle once it
// is hurt, or at once when it is badly hurt. Out of battle, a bot holding a Poké
// Ball now and then goes for a wild Pokémon in reach that is at least as far
// along its line as its own partner: it weakens a strong one with its move first,
// then throws. It fights back at any wild Pokémon that turns on it. THREE-free
// and deterministic for a given seed.
import { STEP } from '../core/loop.js';
import { roomAt, tileAt } from '../world/mapGen.js';
import { isOutdoorTile } from '../world/tiles.js';
import { clearShot, findTarget } from './battle.js';
import { overlapsSolid } from './collision.js';
import { stageOf } from './evolution.js';
import { POTIONS } from './items.js';
import { MOVES, MOVE_INFO } from './moves.js';
import { ACTOR_RADIUS } from './sim.js';
import { inStorm, safeCircle } from './storm.js';
import { catchTarget, healthOf } from './wild.js';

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
const SCAN_EVERY = 0.25; // seconds between a bot's looks around for rivals
const SIGHT = [6, 11]; // how far a bot notices a rival, from the least eager to the most
const STICK = 1.35; // times its sight, how far a rival can get before a bot lets them go
const GRUDGE = 3; // seconds a bot goes after whoever hit it, seen or not
const DODGE_RANGE = 2.8; // how close a shot comes before a bot may roll out of its way
const CUT_REACH = 0.85; // how far into a strike's reach a shot comes before a bot may strike at it
const CUT_CHANCE = 0.55; // times the bot's skill: how likely it strikes at a shot it sees coming
const STRAFE = 0.75; // how hard a bot circles its rival, against closing in or backing off
const BLIND = 2; // seconds a bot keeps after a rival it can't see before giving up
const CLOSE = 3.5; // how near a rival has to come before a timid bot battles
const PEACE = 2.5; // before the first circle starts to close, how near a rival has to come for any battle
const CHASE = 3; // seconds a bot follows a rival out of its move's reach before letting them go
const TIMID = 0.3; // of bots, the share that never start a battle at a distance
const BOLD_AFTER = 300; // seconds into a match without the storm by which bots are at their boldest
const MEGA_HURT = 70; // health under which a bot in a battle Mega Evolves
const MEGA_DESPERATE = 35; // health under which it Mega Evolves wherever it is
const MEGA_EAGER = 0.5; // chance a second that a bot in a battle Mega Evolves anyway
const SPECIAL_EAGER = 2.5; // chance a second, times its skill, that a bot with a rival in reach uses its special
const SPECIAL_REACH = 0.85; // of a special's range, how near a rival must be for a bot to use it on them
const RAIN_WARNING = 0.45; // seconds before a rain strike lands that a bot under it may roll away
const CATCH_EAGER = 0.8; // chance a second that a bot out of battle throws a ball at a wild Pokémon worth catching
const WEAKEN_ABOVE = 0.6; // share of its health above which a bot weakens a wild Pokémon before throwing a ball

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

/**
 * Writes a move toward (ux, uy), a unit vector, into the actor's intent: the first direction near it whose
 * look-ahead is clear, pushed away from actors close by. Returns false when every direction is blocked.
 */
function steer(sim, a, brain, ux, uy) {
  let sx = 0;
  let sy = 0;
  let found = false;
  for (const angle of ANGLES) {
    const s = angle * brain.side;
    const c = Math.cos(s);
    const n = Math.sin(s);
    sx = ux * c - uy * n;
    sy = ux * n + uy * c;
    if (clearAhead(sim.map, a.x, a.y, sx, sy)) {
      found = true;
      break;
    }
  }
  if (!found) return false;
  nearby.length = 0;
  sim.grid.query(a.x - SEPARATION_RANGE, a.y - SEPARATION_RANGE, a.x + SEPARATION_RANGE, a.y + SEPARATION_RANGE, 'dynamic', nearby);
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
  a.intent.mx = (sx / len) * brain.speed;
  a.intent.my = (sy / len) * brain.speed;
  return true;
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
  // Reaction times and battle habits from streams of their own, so the rest of the bots' choices draw as before.
  const stormRng = rng.fork('storm');
  const battleRng = rng.fork('battle');
  const cutRng = rng.fork('cuts');
  const megaRng = rng.fork('mega');
  const specialRng = rng.fork('special');
  const catchRng = rng.fork('catch');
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
    // In battle: how eager and how good a bot is.
    const eager = battleRng.next();
    const skill = battleRng.range(0.25, 1);
    Object.assign(brain, {
      sight: SIGHT[0] + (SIGHT[1] - SIGHT[0]) * eager,
      timid: eager < TIMID,
      skill,
      keep: battleRng.range(0.5, 0.8), // of its move's range, how far from a rival it likes to stand
      retreatBelow: 22 + (1 - eager) * 30, // health under which it backs off, with nothing to heal
      foe: -1, // the rival it is battling, by id
      scanIn: battleRng.range(0, SCAN_EVERY),
      fireIn: 0, // seconds before it first uses its move on a new rival
      strafe: battleRng.chance(0.5) ? 1 : -1,
      strafeIn: battleRng.range(0.6, 1.6),
      seenShot: -1, // the last shot it decided about rolling away from
      seenCut: -1, // the last shot it decided about striking at
      seenStrike: -1, // the last rain strike it decided about rolling away from
      blindFor: 0, // seconds it hasn't seen its rival
      chaseFor: 0, // seconds its rival has been out of its move's reach
    });
    brains.set(actor.id, brain);
  }
  return { rng, battleRng, cutRng, megaRng, specialRng, catchRng, brains };
}

/**
 * What a bot out of battle does now about catching: goes for a wild Pokémon in reach that is at least as far along
 * its line as its partner, unless its partner has a Mega in hand or has taken one. Returns { hit: wild } to weaken
 * a strong one with its move first, { ball: true } to throw, or null.
 */
function catchPlan(sim, a, brain, rng, dt) {
  if (brain.foe >= 0 || a.megaReady || a.mega || a.throwCooldown > 0) return null;
  const target = catchTarget(sim, a);
  if (!target || stageOf(target.wild.dex) < a.stage || !rng.chance(dt * CATCH_EAGER)) return null;
  const w = target.wild;
  const reach = MOVES[a.move].range * 0.95;
  if (healthOf(w) > WEAKEN_ABOVE && a.attackCooldown <= 0 && Math.hypot(w.x - a.x, w.y - a.y) <= reach) return { hit: w };
  return { ball: true };
}

/** The nearest wild Pokémon fighting bot `a` that its move can reach, or null. */
function angryWild(sim, a) {
  const reach = MOVES[a.move].range * 0.95;
  let best = null;
  let bestDist = reach;
  for (const w of sim.wild) {
    if (w.state !== 'free' || w.angryAt !== a.id) continue;
    const d = Math.hypot(w.x - a.x, w.y - a.y);
    if (d > bestDist || !clearShot(sim.map, a.x, a.y, w.x, w.y)) continue;
    best = w;
    bestDist = d;
  }
  return best;
}

/** Whether a bot holding a Mega uses it now: in a battle once hurt (or now and then anyway), or when badly hurt. */
function wantsMega(a, brain, rng, dt) {
  if (a.hp < MEGA_DESPERATE) return true;
  return brain.foe >= 0 && (a.hp < MEGA_HURT || rng.chance(dt * MEGA_EAGER));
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

const hasPotion = (a) => POTIONS.some((id) => a.bag[id] > 0);

/**
 * A shot about to hit the bot that it decides to roll away from, as a direction to roll, or null. Each shot
 * is weighed once; the better the bot, the likelier it rolls.
 */
function dodge(sim, a, brain, rng) {
  if (a.rollCooldown > 0 || a.rollTime > 0) return null;
  for (const shot of sim.shots) {
    if (shot.owner === a.id || shot.id <= brain.seenShot) continue;
    const rx = a.x - shot.x;
    const ry = a.y - shot.y;
    const along = rx * shot.dx + ry * shot.dy;
    if (along <= 0 || along > DODGE_RANGE) continue;
    const across = rx * shot.dy - ry * shot.dx;
    if (Math.abs(across) > MOVE_INFO[shot.move].radius + 0.5) continue;
    brain.seenShot = shot.id;
    if (!rng.chance(brain.skill * 0.5)) continue;
    // Out of its path, to whichever side the bot already stands.
    const side = across >= 0 ? 1 : -1;
    return { x: shot.dy * side, y: -shot.dx * side };
  }
  // A rain strike about to land on it: out, away from where it lands.
  for (const strike of sim.strikes) {
    if (strike.owner === a.id || strike.id <= brain.seenStrike || strike.delay > RAIN_WARNING) continue;
    const rx = a.x - strike.x;
    const ry = a.y - strike.y;
    const d = Math.hypot(rx, ry);
    if (d > MOVE_INFO[strike.move].radius + 0.6) continue;
    brain.seenStrike = strike.id;
    if (!rng.chance(brain.skill * 0.6)) continue;
    return d > 1e-3 ? { x: rx / d, y: ry / d } : { x: 1, y: 0 };
  }
  return null;
}

/**
 * Whether a bot uses its special on its rival `d` units away now, and where to aim it: { x, y } from the bot (for a
 * rain, the spot to bring it down on, ahead of where the rival is going), or null.
 */
function aimSpecial(a, foe, d, brain, rng, dt) {
  if (a.charge < 1 || a.rollTime > 0) return null;
  const move = MOVE_INFO[a.specialMove];
  if (!move || d > move.range * SPECIAL_REACH || !rng.chance(dt * SPECIAL_EAGER * brain.skill)) return null;
  const lead = (move.kind === 'rain' ? move.delay : d / Math.max(1, move.speed)) * brain.skill;
  return { x: foe.x - a.x + foe.vx * lead, y: foe.y - a.y + foe.vy * lead };
}

/**
 * A rival's shot coming at a bot whose move is a close-range strike, that it decides to cut down: the way to
 * strike, straight at the shot, or null. Each shot is weighed once, once it is within reach of a strike; the better
 * the bot, the likelier it strikes.
 */
function cutDown(sim, a, brain, rng) {
  const move = MOVES[a.move];
  if (!move.melee || a.attackCooldown > 0 || a.rollTime > 0) return null;
  for (const shot of sim.shots) {
    if (shot.owner === a.id || shot.id <= brain.seenCut || MOVE_INFO[shot.move].special) continue;
    const rx = a.x - shot.x;
    const ry = a.y - shot.y;
    const along = rx * shot.dx + ry * shot.dy;
    if (along <= 0 || along > move.range * CUT_REACH) continue;
    const across = rx * shot.dy - ry * shot.dx;
    if (Math.abs(across) > MOVE_INFO[shot.move].radius + 0.5) continue;
    brain.seenCut = shot.id;
    if (!rng.chance(brain.skill * CUT_CHANCE)) continue;
    return { x: -rx, y: -ry };
  }
  return null;
}

/**
 * How far a bot looks for a battle now: little while the first circle is still far off, its full sight once
 * the storm has closed a few times (or some minutes in, without a storm). A timid bot only battles up close.
 */
function sightNow(sim, brain) {
  const p = progress(sim);
  if (p === 0) return PEACE;
  if (brain.timid) return CLOSE;
  return Math.max(CLOSE, brain.sight * (0.4 + 0.6 * p));
}

/** How far the match has come, 0 to 1: 0 until the first circle starts to close, 1 from the third on. */
function progress(sim) {
  const storm = sim.storm;
  if (!storm.enabled) return Math.min(1, (sim.tick * STEP) / BOLD_AFTER);
  return Math.min(1, (storm.phase + (storm.stage === 'wait' ? 0 : 0.5)) / 3);
}

/**
 * Battles: finds a rival, uses the move on them, and says where to go, as a direction, or null when the bot
 * isn't battling or the storm sends it elsewhere.
 */
function battle(sim, a, brain, rng, dt, cutRng = rng, specialRng = rng) {
  const move = MOVES[a.move];
  let foe = brain.foe >= 0 ? sim.actors[brain.foe] : null;
  if (foe && (!foe.alive || Math.hypot(foe.x - a.x, foe.y - a.y) > brain.sight * STICK)) foe = null;
  const hitBy = a.lastHitBy >= 0 && (sim.tick - a.lastHitTick) * STEP < GRUDGE ? sim.actors[a.lastHitBy] : null;
  const fresh = !foe;
  if (hitBy?.alive) foe = hitBy;
  brain.scanIn -= dt;
  if (!foe && brain.scanIn <= 0) {
    brain.scanIn = SCAN_EVERY;
    foe = findTarget(sim, a, sightNow(sim, brain));
  }
  if (foe && (fresh || foe.id !== brain.foe)) brain.fireIn = rng.range(0.15, 0.45) * (1.6 - brain.skill);
  brain.foe = foe ? foe.id : -1;
  if (!foe || sim.winner >= 0) return null;

  const dx = foe.x - a.x;
  const dy = foe.y - a.y;
  const d = Math.hypot(dx, dy) || 1e-6;
  const ux = dx / d;
  const uy = dy / d;
  const sees = clearShot(sim.map, a.x, a.y, foe.x, foe.y);
  brain.blindFor = sees ? 0 : brain.blindFor + dt;
  brain.chaseFor = d > move.range ? brain.chaseFor + dt : 0;
  if ((brain.blindFor > BLIND || brain.chaseFor > CHASE) && foe !== hitBy) {
    brain.foe = -1;
    brain.blindFor = 0;
    brain.chaseFor = 0;
    return null;
  }
  brain.fireIn -= dt;
  if (sees && brain.fireIn <= 0 && a.attackCooldown <= 0 && d <= move.range * (move.melee ? 1 : 0.95)) {
    // Ahead of where the rival is going, by how long the shot takes, as far as the bot's skill goes.
    const lead = (d / move.speed) * brain.skill;
    const ax = dx + foe.vx * lead;
    const ay = dy + foe.vy * lead;
    const miss = (1 - brain.skill) * 0.3 * rng.range(-1, 1);
    a.intent.attack = true;
    a.intent.aimX = ax * Math.cos(miss) - ay * Math.sin(miss);
    a.intent.aimY = ax * Math.sin(miss) + ay * Math.cos(miss);
  }
  // The special, once its meter is full and the rival is in its reach.
  const special = sees && brain.fireIn <= 0 ? aimSpecial(a, foe, d, brain, specialRng, dt) : null;
  if (special) {
    a.intent.special = true;
    a.intent.attack = false;
    a.intent.aimX = special.x;
    a.intent.aimY = special.y;
  }
  // A shot coming in: strike it down if the move can, else perhaps roll out of its way.
  const cut = special ? null : cutDown(sim, a, brain, cutRng);
  if (cut) {
    a.intent.attack = true;
    a.intent.aimX = cut.x;
    a.intent.aimY = cut.y;
  }
  const roll = cut ? null : dodge(sim, a, brain, rng);
  if (roll) {
    a.intent.roll = true;
    return roll;
  }
  if (brain.fleeing) return null;
  // Hurt with nothing to heal: away, still shooting back. Early on, bots have more to lose.
  if (a.hp < brain.retreatBelow + 25 * (1 - progress(sim)) && !hasPotion(a)) return { x: -ux, y: -uy };
  brain.strafeIn -= dt;
  if (brain.strafeIn <= 0) {
    brain.strafe = -brain.strafe;
    brain.strafeIn = rng.range(0.6, 1.6);
  }
  // Closer when it can't see the rival or is out of reach, back when too close, circling all the while.
  const want = move.melee ? 1.1 : move.range * brain.keep;
  const radial = sees ? Math.max(-1, Math.min(1, (d - want) / 1.5)) : 1;
  const strafe = sees ? STRAFE * brain.strafe : 0;
  return { x: ux * radial - uy * strafe, y: uy * radial + ux * strafe };
}

/** Writes each bot's intent for the next simulation step. */
export function updateBots(sim, bots, dt) {
  const { rng } = bots;
  for (const a of sim.actors) {
    if (a.kind !== 'bot' || !a.alive) continue;
    const brain = bots.brains.get(a.id);
    const intent = a.intent;
    intent.mx = 0;
    intent.my = 0;
    intent.aimX = 0;
    intent.aimY = 0;
    if (a.hp < HEAL_BELOW && hasPotion(a)) intent.heal = true;
    if (watchStorm(sim, a, brain, dt)) pickWaypoint(sim, a, brain, rng);

    const fight = battle(sim, a, brain, bots.battleRng, dt, bots.cutRng, bots.specialRng);
    if (a.megaReady && wantsMega(a, brain, bots.megaRng, dt)) intent.mega = true;
    if (!fight) {
      // A wild Pokémon fighting it gets its move back; one worth catching gets weakened, then a ball.
      const foe = a.attackCooldown <= 0 ? angryWild(sim, a) : null;
      const plan = foe ? { hit: foe } : catchPlan(sim, a, brain, bots.catchRng, dt);
      if (plan?.hit) {
        intent.attack = true;
        intent.aimX = plan.hit.x - a.x;
        intent.aimY = plan.hit.y - a.y;
      } else if (plan?.ball) intent.ball = true;
    }
    if (fight) {
      brain.fighting = true;
      brain.pause = 0;
      brain.escape = 0;
      const len = Math.hypot(fight.x, fight.y);
      if (len > 1e-3) steer(sim, a, brain, fight.x / len, fight.y / len);
      continue;
    }
    if (brain.fighting) {
      // Back to what it was doing, from wherever the battle left it.
      brain.fighting = false;
      pickWaypoint(sim, a, brain, rng);
    }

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
    if (!steer(sim, a, brain, ux, uy)) {
      brain.progressTimer = STUCK_TIME + 1;
      continue;
    }
    if (rng.chance(dt * 0.06)) intent.roll = true;
  }
}
