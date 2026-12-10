import { describe, expect, it } from 'vitest';
import { STEP } from '../../src/core/loop.js';
import { createBots, updateBots } from '../../src/gameplay/ai.js';
import { overlapsSolid } from '../../src/gameplay/collision.js';
import { applyPlayerInput } from '../../src/gameplay/player.js';
import { ACTOR_COUNT, ACTOR_RADIUS, createSim } from '../../src/gameplay/sim.js';
import { generateMap } from '../../src/world/mapGen.js';

function play(seed, ticks, playerInput = () => ({ mx: 0, my: 0, roll: false })) {
  const map = generateMap(seed);
  const sim = createSim({ map, seed });
  const bots = createBots(sim);
  const start = sim.actors.map((a) => ({ x: a.x, y: a.y }));
  const overlapsSeen = [];
  for (let t = 0; t < ticks; t++) {
    applyPlayerInput(sim.player, playerInput(t));
    updateBots(sim, bots, STEP);
    sim.step(STEP);
    for (const a of sim.actors) {
      if (overlapsSolid(map, a.x, a.y, ACTOR_RADIUS)) overlapsSeen.push({ tick: t, id: a.id, x: a.x, y: a.y });
    }
  }
  return { sim, start, overlapsSeen };
}

describe('bots', () => {
  for (const seed of [1234, 42, 7]) {
    it(`never overlap static obstacles over 3,000 ticks (seed ${seed})`, () => {
      const { sim, start, overlapsSeen } = play(seed, 3000);
      expect(sim.actors).toHaveLength(ACTOR_COUNT);
      expect(sim.tick).toBe(3000);
      expect(overlapsSeen).toEqual([]);
      // They really wander: most bots end far from where they started.
      const moved = sim.actors.slice(1).filter((a, i) => Math.hypot(a.x - start[i + 1].x, a.y - start[i + 1].y) > 5);
      expect(moved.length).toBeGreaterThan(15);
    });
  }

  it('replays identically for the same seed', () => {
    const a = play(99, 600).sim.actors.map((x) => [x.x, x.y]);
    const b = play(99, 600).sim.actors.map((x) => [x.x, x.y]);
    expect(b).toEqual(a);
  });

  it('keeps a player who runs and rolls into walls outside them', () => {
    const input = (t) => ({ mx: Math.cos(t / 90), my: Math.sin(t / 70), roll: t % 45 === 0 });
    expect(play(1234, 3000, input).overlapsSeen).toEqual([]);
  });
});
