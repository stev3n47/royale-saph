import { describe, expect, it } from 'vitest';
import { createRng } from '../../src/core/rng.js';
import { WILD_POWER, autoAim, damageOf, fireMove } from '../../src/gameplay/battle.js';
import { EXP_WILD, EXP_WILD_FAINT, stageOf } from '../../src/gameplay/evolution.js';
import { MOVES, MOVE_INFO, partnerFor } from '../../src/gameplay/moves.js';
import { createSim, drainEvents } from '../../src/gameplay/sim.js';
import {
  BALL_CATCH,
  FLEE_RADIUS,
  STAGE_CATCH,
  THROW_RANGE,
  WEAKEN_CATCH,
  WILD_ANGER_SECONDS,
  WILD_FLEE_HEALTH,
  WILD_HP,
  WILD_RETURN_SECONDS,
  WOBBLES,
  WOBBLE_SECONDS,
  bestBall,
  catchChance,
  catchTarget,
  clearPath,
  createWild,
  healthOf,
  stepWild,
  wildSpots,
} from '../../src/gameplay/wild.js';
import { generateMap } from '../../src/world/mapGen.js';
import { TILE } from '../../src/world/tiles.js';

const DT = 1 / 60;

/** A 30x30 meadow ringed by water, with a wall of trees down x = 15 from y = 5 to y = 24. */
function meadow() {
  const size = 30;
  const tiles = new Uint8Array(size * size).fill(TILE.GRASS);
  for (let i = 0; i < size; i++) {
    for (const [x, y] of [[i, 0], [i, size - 1], [0, i], [size - 1, i]]) tiles[y * size + x] = TILE.WATER;
  }
  for (let y = 5; y < 25; y++) tiles[y * size + 15] = TILE.TREE;
  return { size, tiles };
}

/** A real island with two trainers (Bulbasaur and Charmander) and a few wild Pokémon, everyone else far off. */
function island({ wild = [16, 25, 6] } = {}) {
  const map = generateMap(1234);
  const sim = createSim({ map, seed: 1234, actorCount: 4, storm: { enabled: false }, wild, partners: [{ dex: 1, types: ['grass', 'poison'], move: 'grass' }, { dex: 4, types: ['fire'], move: 'fire' }] });
  for (const a of sim.actors.slice(1)) Object.assign(a, { kind: 'puppet', x: 5 + a.id, y: 5, px: 5 + a.id, py: 5 });
  return sim;
}

/** Puts wild Pokémon `w` `d` units east of trainer `a`, standing still, with nothing in the way. */
function placeNear(sim, a, w, d) {
  // Somewhere open with room around it.
  for (const spot of wildSpots(sim.map, 40, createRng(5))) {
    if (!clearPath(sim.map, spot.x - 1, spot.y, spot.x + d + 1, spot.y)) continue;
    Object.assign(a, { x: spot.x, y: spot.y, px: spot.x, py: spot.y });
    Object.assign(w, { x: spot.x + d, y: spot.y, px: spot.x + d, py: spot.y, home: { x: spot.x + d, y: spot.y }, target: null, wait: 99 });
    return;
  }
  throw new Error('no open spot');
}

const run = (sim, seconds) => {
  const events = [];
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    sim.step(DT);
    events.push(...drainEvents(sim));
  }
  return events;
};

describe('wild Pokémon', () => {
  it('stroll only where the ground is open, and live spread apart', () => {
    const map = meadow();
    expect(clearPath(map, 5.5, 10.5, 12.5, 10.5)).toBe(true);
    expect(clearPath(map, 12.5, 10.5, 18.5, 10.5)).toBe(false); // through the trees
    expect(clearPath(map, 12.5, 2.5, 18.5, 2.5)).toBe(true); // around them
    expect(clearPath(map, 2.5, 2.5, -1, 2.5)).toBe(false); // into the sea
    const spots = wildSpots(map, 12, createRng(3));
    expect(spots.length).toBeGreaterThan(6);
    for (const a of spots) for (const b of spots) if (a !== b) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(5);
    expect(wildSpots(map, 12, createRng(3))).toEqual(spots); // seeded
  });

  it('wander near home and run from trainers', () => {
    const map = meadow();
    const { wild, rng } = createWild(map, [43, 43, 41], 9);
    expect(wild.map((w) => w.dex)).toEqual([43, 43, 41]);
    const actors = [{ x: 100, y: 100, alive: true }];
    const sim = { map, wild, wildRng: rng, actors };
    const start = { x: wild[0].x, y: wild[0].y };
    for (let i = 0; i < 60 * 8; i++) stepWild(sim, DT);
    expect(Math.hypot(wild[0].x - start.x, wild[0].y - start.y)).toBeGreaterThan(0.1); // it went for a stroll
    expect(clearPath(map, wild[0].x, wild[0].y, wild[0].x, wild[0].y)).toBe(true);
    // A trainer walks up to it: it runs.
    Object.assign(actors[0], { x: wild[0].x + 1, y: wild[0].y });
    const before = wild[0].x;
    for (let i = 0; i < 30; i++) stepWild(sim, DT);
    expect(wild[0].fleeing || wild[0].x < before - 1).toBe(true);
    expect(wild[0].x).toBeLessThan(before - 0.5);
    expect(Math.hypot(wild[0].x - actors[0].x, wild[0].y - actors[0].y)).toBeGreaterThan(FLEE_RADIUS - 1);
    // Same seed, same strolls.
    const again = createWild(map, [43, 43, 41], 9);
    expect(again.wild.map((w) => [w.x, w.y])).toEqual(createWild(map, [43, 43, 41], 9).wild.map((w) => [w.x, w.y]));
  });

  it('are harder to catch evolved, and easier with a better ball', () => {
    expect([stageOf(16), stageOf(17), stageOf(18), stageOf(128), stageOf(133), stageOf(136)]).toEqual([0, 1, 2, 0, 0, 1]);
    expect(catchChance('pokeBall', 16)).toBe(BALL_CATCH.pokeBall);
    expect(catchChance('ultraBall', 18)).toBeCloseTo(BALL_CATCH.ultraBall * STAGE_CATCH[2]);
    expect(catchChance('greatBall', 17)).toBeGreaterThan(catchChance('pokeBall', 17));
    expect(bestBall({ pokeBall: 2, greatBall: 1 })).toBe('greatBall');
    expect(bestBall({ potion: 1 })).toBe(null);
  });

  it('only take a ball thrown from close enough, with nothing in the way', () => {
    const sim = island();
    const a = sim.player;
    const w = sim.wild[0];
    placeNear(sim, a, w, 3);
    expect(catchTarget(sim, a)).toBe(null); // no ball
    a.bag.pokeBall = 1;
    expect(catchTarget(sim, a)).toMatchObject({ wild: w, ball: 'pokeBall', chance: BALL_CATCH.pokeBall });
    Object.assign(w, { x: a.x + THROW_RANGE + 1, px: a.x + THROW_RANGE + 1 });
    for (const other of sim.wild.slice(1)) Object.assign(other, { x: 1, y: 1 });
    expect(catchTarget(sim, a)).toBe(null); // out of reach
  });

  it('wobble and click: the partner becomes the caught Pokémon, and the old one goes free', () => {
    const sim = island();
    const a = sim.player;
    const w = sim.wild[0]; // a Pidgey
    placeNear(sim, a, w, 3);
    Object.assign(a, { bag: { ultraBall: 1, pokeBall: 1 }, stage: 1, exp: 40, power: 1.15 });
    sim.catchRng = { next: () => 0, int: () => 0 }; // every ball holds
    a.intent.ball = true;
    const events = run(sim, 0.4);
    const thrown = events.find((e) => e.type === 'ballThrow');
    expect(thrown).toMatchObject({ id: a.id, item: 'ultraBall', wild: w.id, dex: 16 });
    expect(a.bag).toEqual({ ultraBall: 0, pokeBall: 1 });
    expect(events.some((e) => e.type === 'ballLand')).toBe(true);
    expect(w.state).toBe('held');
    const rest = run(sim, WOBBLE_SECONDS * (WOBBLES + 1) + 0.1);
    expect(rest.filter((e) => e.type === 'ballWobble').map((e) => e.wobble)).toEqual([1, 2, 3]);
    const caught = rest.find((e) => e.type === 'caught');
    expect(caught).toMatchObject({ id: a.id, dex: 16, released: 1, stage: 0 });
    // The trainer's partner is a Pidgey now: its moves, no EXP, its stage.
    expect(a).toMatchObject({ ...partnerFor(16), stage: 0, exp: 0, power: 1, mega: '', megaReady: false });
    // Their Bulbasaur is wild now, next to them, and running.
    expect(w).toMatchObject({ dex: 1, state: 'free' });
    expect(Math.hypot(caught.rx - a.x, caught.ry - a.y)).toBeLessThan(2);
    expect(sim.balls).toEqual([]);
  });

  it('break out after a few wobbles, and run; a knocked-out thrower\'s ball opens', () => {
    const sim = island();
    const a = sim.player;
    const w = sim.wild[0];
    placeNear(sim, a, w, 3);
    a.bag = { pokeBall: 2 };
    sim.catchRng = { next: () => 0.99, int: () => 1 }; // it breaks out after one wobble
    a.intent.ball = true;
    const events = run(sim, 0.4 + WOBBLE_SECONDS * 3);
    expect(events.filter((e) => e.type === 'ballWobble')).toHaveLength(1);
    expect(events.find((e) => e.type === 'breakOut')).toMatchObject({ id: a.id, wild: w.id, dex: 16, wobbles: 1 });
    expect(w.state).toBe('free');
    expect(a.dex).toBe(1);
    expect(sim.balls).toEqual([]);

    // Again, but the thrower is knocked out while it wobbles.
    sim.catchRng = { next: () => 0, int: () => 0 };
    placeNear(sim, a, w, 3);
    a.throwCooldown = 0;
    a.intent.ball = true;
    run(sim, 0.5);
    expect(w.state).toBe('held');
    a.alive = false;
    const after = run(sim, 0.1);
    expect(after.some((e) => e.type === 'breakOut')).toBe(true);
    expect(w.state).toBe('free');
  });

  it('are deterministic for a seed', () => {
    const play = () => {
      const sim = island();
      sim.player.bag.greatBall = 3;
      placeNear(sim, sim.player, sim.wild[1], 2.5);
      const out = [];
      for (let i = 0; i < 6; i++) {
        sim.player.intent.ball = true;
        out.push(...run(sim, 1.2).filter((e) => e.type !== 'specialReady').map((e) => `${e.type}:${e.tick}`));
      }
      return { out, wild: sim.wild.map((w) => [w.dex, w.x.toFixed(4), w.y.toFixed(4)]) };
    };
    expect(play()).toEqual(play());
  });
});

describe('battling wild Pokémon', () => {
  /** The player uses their move with no aim of their own, as a tap of MOVE does. */
  const attack = (sim, seconds = 0.8) => {
    Object.assign(sim.player, { attackCooldown: 0 });
    Object.assign(sim.player.intent, { attack: true, aimX: 0, aimY: 0 });
    return run(sim, seconds);
  };

  it('have health by their stage, and are easier to catch the weaker they are', () => {
    const { wild } = createWild(meadow(), [16, 17, 18], 4);
    expect(wild.map((w) => [w.hp, w.maxHp, w.state])).toEqual(WILD_HP.map((hp) => [hp, hp, 'free']));
    expect(wild[0].types).toEqual(['normal', 'flying']);
    expect(catchChance('pokeBall', 16, 1)).toBe(BALL_CATCH.pokeBall);
    expect(catchChance('pokeBall', 16, 0)).toBeCloseTo(BALL_CATCH.pokeBall + (1 - BALL_CATCH.pokeBall) * WEAKEN_CATCH);
    expect(catchChance('pokeBall', 16, 0.5)).toBeGreaterThan(catchChance('pokeBall', 16, 1));
    expect(catchChance('pokeBall', 16, 0.5)).toBeLessThan(catchChance('pokeBall', 16, 0));
    expect(catchChance('ultraBall', 18, 0)).toBeLessThan(1);
    expect(healthOf({ hp: 15, maxHp: 60 })).toBe(0.25);
  });

  it('are what a move aims at with no rival in reach, and take hits by the type chart', () => {
    const sim = island();
    const a = sim.player; // Bulbasaur, a grass move
    const w = sim.wild[0]; // a Pidgey: flying, so grass does little
    placeNear(sim, a, w, 3);
    a.bag.pokeBall = 1;
    const chanceBefore = catchTarget(sim, a).chance;
    const expBefore = a.exp;
    const events = attack(sim);
    expect(events.find((e) => e.type === 'attack')).toMatchObject({ id: a.id, target: -1, wildTarget: w.id });
    // Razor Leaf: two leaves, each a hit.
    const hits = events.filter((e) => e.type === 'wildHit');
    const expected = damageOf(MOVE_INFO[a.move], a, w);
    expect(hits).toHaveLength(MOVE_INFO[a.move].shots);
    for (const hit of hits) expect(hit).toMatchObject({ wild: w.id, dex: 16, by: a.id, damage: expected.damage, effect: 'weak', maxHp: w.maxHp });
    const dealt = expected.damage * hits.length;
    expect(w.hp).toBe(w.maxHp - dealt);
    expect(hits.at(-1).hp).toBe(w.hp);
    expect(w.state).toBe('free');
    expect(w.angryAt).toBe(a.id); // it has plenty of health left, so it turns on the player
    expect(events.find((e) => e.type === 'wildAngry')).toMatchObject({ wild: w.id, dex: 16, at: a.id });
    expect(a.exp).toBeCloseTo(expBefore + dealt * EXP_WILD);
    expect(catchTarget(sim, a)?.chance ?? chanceBefore).toBeGreaterThanOrEqual(chanceBefore);
    expect(catchChance('pokeBall', 16, healthOf(w))).toBeGreaterThan(chanceBefore);
  });

  it('aim at a rival in reach before a wild Pokémon', () => {
    const sim = island();
    const a = sim.player;
    const w = sim.wild[0];
    placeNear(sim, a, w, 2);
    const rival = sim.actors[1];
    Object.assign(rival, { x: a.x - 3, y: a.y, px: a.x - 3, py: a.y });
    expect(autoAim(sim, a, 6)).toMatchObject({ target: rival.id, wild: -1 });
    rival.alive = false;
    expect(autoAim(sim, a, 6)).toMatchObject({ target: -1, wild: w.id });
    w.state = 'held';
    expect(autoAim(sim, a, 6)?.wild ?? -1).not.toBe(w.id);
  });

  it('faint at no health, and come back later, away from the trainers and as good as new', () => {
    const sim = island();
    const a = sim.player;
    const w = sim.wild[0];
    placeNear(sim, a, w, 3);
    w.hp = 1;
    const expBefore = a.exp;
    const events = attack(sim);
    expect(events.find((e) => e.type === 'wildFaint')).toMatchObject({ wild: w.id, dex: 16, by: a.id });
    expect(w).toMatchObject({ state: 'fainted', hp: 0 });
    expect(a.exp).toBeCloseTo(expBefore + EXP_WILD + EXP_WILD_FAINT);
    // Fainted: no ball, and no move, goes at it.
    a.bag.pokeBall = 1;
    expect(catchTarget(sim, a)?.wild).not.toBe(w);
    expect(autoAim(sim, a, 6)?.wild ?? -1).not.toBe(w.id);

    const later = run(sim, WILD_RETURN_SECONDS + 0.1);
    const back = later.find((e) => e.type === 'wildReturn');
    expect(back).toMatchObject({ wild: w.id, dex: 16 });
    expect(w).toMatchObject({ state: 'free', hp: w.maxHp });
    expect([w.x, w.y]).toEqual([back.x, back.y]);
    for (const t of sim.actors.filter((t) => t.alive)) expect(Math.hypot(t.x - w.x, t.y - w.y)).toBeGreaterThanOrEqual(12);
  });

  it('leave a ball to fall empty when they faint before it lands', () => {
    const sim = island();
    const a = sim.player;
    const w = sim.wild[0];
    placeNear(sim, a, w, 5);
    a.bag = { pokeBall: 1 };
    a.intent.ball = true;
    run(sim, DT * 2);
    expect(sim.balls).toHaveLength(1);
    Object.assign(w, { state: 'fainted', hp: 0, returnTime: WILD_RETURN_SECONDS });
    const events = run(sim, 0.6);
    expect(events.find((e) => e.type === 'ballMiss')).toMatchObject({ id: a.id, wild: w.id, item: 'pokeBall' });
    expect(events.some((e) => e.type === 'ballLand')).toBe(false);
    expect(sim.balls).toEqual([]);
    expect(a.bag.pokeBall).toBe(0);
  });

  it('are deterministic for a seed', () => {
    const play = () => {
      const sim = island();
      placeNear(sim, sim.player, sim.wild[2], 3);
      const out = [];
      for (let i = 0; i < 8; i++) out.push(...attack(sim, 0.9).filter((e) => e.type.startsWith('wild')).map((e) => `${e.type}:${e.tick}:${e.damage ?? ''}`));
      out.push(...run(sim, WILD_RETURN_SECONDS + 1).filter((e) => e.type === 'wildReturn').map((e) => `${e.x.toFixed(4)},${e.y.toFixed(4)}`));
      return { out, wild: sim.wild.map((w) => [w.hp, w.state, w.x.toFixed(4), w.y.toFixed(4)]) };
    };
    const first = play();
    expect(first.out.some((e) => e.startsWith('wildHit'))).toBe(true);
    expect(play()).toEqual(first);
  });
});

describe('wild Pokémon fighting back', () => {
  const hitBy = (sim, a, w) => {
    Object.assign(a, { attackCooldown: 0 });
    Object.assign(a.intent, { attack: true, aimX: w.x - a.x, aimY: w.y - a.y });
  };

  it('turn on whoever hit them, close in and use their own move, softer than a partner\'s', () => {
    const sim = island();
    const a = sim.player;
    const w = sim.wild[0]; // a Pidgey: Tackle, a close-range strike
    expect(w.move).toBe('normal');
    placeNear(sim, a, w, 3.5);
    hitBy(sim, a, w);
    const events = run(sim, 2.5);
    expect(w.angryAt).toBe(a.id);
    // It closed in: Tackle only reaches so far.
    expect(Math.hypot(w.x - a.x, w.y - a.y)).toBeLessThan(MOVES.normal.range + 0.5);
    const attacks = events.filter((e) => e.type === 'wildAttack');
    expect(attacks.length).toBeGreaterThan(0);
    expect(attacks[0]).toMatchObject({ wild: w.id, dex: 16, move: 'normal', at: a.id });
    const hit = events.find((e) => e.type === 'hit' && e.wild === w.id);
    expect(hit).toMatchObject({ id: a.id, by: -1, dex: 16, damage: damageOf(MOVES.normal, { power: WILD_POWER }, a).damage });
    expect(a.hp).toBeLessThan(100);
    expect(a.kos).toBe(0);
    // Nobody earns from a wild Pokémon's hit but the one it hit, who earns as from any hit taken.
    expect(sim.actors.slice(1).every((t) => t.exp === 0)).toBe(true);
  });

  it('run instead once weakened, and calm down when their foe gets away', () => {
    const sim = island();
    const a = sim.player;
    const w = sim.wild[0];
    placeNear(sim, a, w, 3.5);
    w.hp = Math.floor(w.maxHp * WILD_FLEE_HEALTH);
    hitBy(sim, a, w);
    const events = run(sim, 0.6);
    expect(events.some((e) => e.type === 'wildHit')).toBe(true);
    expect(events.some((e) => e.type === 'wildAngry')).toBe(false);
    expect(w).toMatchObject({ angryAt: -1, state: 'free' });

    // Healthy again and angry: it lets the player go once they are well out of its reach.
    const other = island();
    const b = other.player;
    const v = other.wild[0];
    placeNear(other, b, v, 3.5);
    hitBy(other, b, v);
    run(other, 0.5);
    expect(v.angryAt).toBe(b.id);
    Object.assign(b, { x: v.x - 20, px: v.x - 20 });
    run(other, DT * 2);
    expect(v.angryAt).toBe(-1);
    // Left alone long enough, it calms down by itself too.
    placeNear(other, b, v, 3.5);
    hitBy(other, b, v);
    run(other, 0.5);
    expect(v.angryAt).toBe(b.id);
    Object.assign(b, { alive: false });
    run(other, DT * 2);
    expect(v.angryAt).toBe(-1);
    expect(WILD_ANGER_SECONDS).toBeGreaterThan(3);
  });

  it('can knock a trainer out, as a cause of its own', () => {
    const sim = island();
    const a = sim.player;
    const w = sim.wild[0];
    placeNear(sim, a, w, 3.5);
    hitBy(sim, a, w);
    run(sim, 0.5);
    a.hp = 1;
    const events = run(sim, 3);
    const out = events.find((e) => e.type === 'eliminated' && e.id === a.id);
    expect(out).toMatchObject({ cause: 'wild', by: -1, wild: w.id, dex: 16 });
    expect(a.alive).toBe(false);
    expect(w.angryAt).toBe(-1);
  });

  it('never hit each other', () => {
    const sim = island();
    const [w, v] = sim.wild;
    placeNear(sim, sim.player, w, 2);
    Object.assign(sim.player, { x: 1, y: 1, px: 1, py: 1 });
    Object.assign(v, { x: w.x + 2, y: w.y, px: w.x + 2, py: w.y, target: null, wait: 99 });
    fireMove(sim, w.move, w.x, w.y, 1, 0, -1, w.id);
    const events = run(sim, 1);
    expect(events.some((e) => e.type === 'wildHit')).toBe(false);
    expect(v.hp).toBe(v.maxHp);
  });
});
