import { describe, expect, it } from 'vitest';
import { createSim } from '../../src/gameplay/sim.js';
import { cycleWatch, successor, watchable } from '../../src/gameplay/spectate.js';
import { generateMap } from '../../src/world/mapGen.js';

const map = generateMap(1234);

/** A sim with six trainers standing in a row, 10 units apart, the player first. */
function setup() {
  const sim = createSim({ map, seed: 1234, actorCount: 6, storm: { enabled: false } });
  sim.actors.forEach((a, i) => {
    a.x = 20 + i * 10;
    a.y = 40;
  });
  return sim;
}

/** Knocks `a` out, as sim.js does, by `by` (-1: the storm). */
function knockOut(sim, a, by = -1) {
  a.alive = false;
  a.hp = 0;
  a.by = by;
}

describe('spectating once you are out', () => {
  it('watches whoever knocked you out', () => {
    const sim = setup();
    knockOut(sim, sim.player, 4);
    expect(watchable(sim).map((a) => a.id)).toEqual([1, 2, 3, 4, 5]);
    expect(successor(sim, sim.player)).toBe(4);
  });

  it('watches the trainer still in nearest where you fell when the storm or a gone trainer took you', () => {
    const sim = setup();
    knockOut(sim, sim.player);
    expect(successor(sim, sim.player)).toBe(1);
    const sim2 = setup();
    knockOut(sim2, sim2.actors[1]);
    knockOut(sim2, sim2.player, 1);
    expect(successor(sim2, sim2.player)).toBe(2);
  });

  it('moves on to whoever knocks out the one you watch, then the winner', () => {
    const sim = setup();
    knockOut(sim, sim.player, 3);
    knockOut(sim, sim.actors[3], 5);
    expect(successor(sim, sim.actors[3])).toBe(5);
    sim.winner = 2;
    expect(successor(sim, sim.actors[5])).toBe(2);
  });

  it('steps through the trainers left, both ways, wrapping round', () => {
    const sim = setup();
    knockOut(sim, sim.player, 2);
    knockOut(sim, sim.actors[3], 2);
    expect(cycleWatch(sim, 2, 1)).toBe(4);
    expect(cycleWatch(sim, 4, 1)).toBe(5);
    expect(cycleWatch(sim, 5, 1)).toBe(1);
    expect(cycleWatch(sim, 1, -1)).toBe(5);
    expect(cycleWatch(sim, 2, -3)).toBe(4);
    // From no one, or someone already out: the first or the last.
    expect(cycleWatch(sim, -1, 1)).toBe(1);
    expect(cycleWatch(sim, 3, -1)).toBe(5);
  });

  it('has no one to watch when no trainer is left', () => {
    const sim = setup();
    for (const a of sim.actors) knockOut(sim, a);
    expect(successor(sim, sim.player)).toBe(-1);
    expect(cycleWatch(sim, -1, 1)).toBe(-1);
  });
});
