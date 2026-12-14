import { describe, expect, it } from 'vitest';
import { createRng } from '../../src/core/rng.js';
import { stageOf } from '../../src/gameplay/evolution.js';
import { partnerFor } from '../../src/gameplay/moves.js';
import { createSim, drainEvents } from '../../src/gameplay/sim.js';
import {
  BALL_CATCH,
  FLEE_RADIUS,
  STAGE_CATCH,
  THROW_RANGE,
  WOBBLES,
  WOBBLE_SECONDS,
  bestBall,
  catchChance,
  catchTarget,
  clearPath,
  createWild,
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
