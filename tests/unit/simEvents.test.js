import { describe, expect, it } from 'vitest';
import { STEP } from '../../src/core/loop.js';
import { createBots, updateBots } from '../../src/gameplay/ai.js';
import { MAX_EVENTS, createSim, drainEvents } from '../../src/gameplay/sim.js';
import { generateMap } from '../../src/world/mapGen.js';

function newSim(seed = 1234) {
  return createSim({ map: generateMap(seed), seed });
}

describe('simulation events', () => {
  it('reports a roll once, where and which way it started', () => {
    const sim = newSim();
    const p = sim.player;
    p.intent.mx = 1;
    p.intent.roll = true;
    const [x, y] = [p.x, p.y];
    sim.step(STEP);
    const events = drainEvents(sim);
    expect(events).toEqual([{ type: 'roll', id: p.id, x, y, dirX: 1, dirY: 0, tick: 0 }]);
    expect(sim.events).toEqual([]);
    // Still on cooldown: asking again starts nothing and reports nothing.
    p.intent.roll = true;
    sim.step(STEP);
    expect(drainEvents(sim)).toEqual([]);
  });

  it(`keeps only the newest ${MAX_EVENTS} when nobody drains them`, () => {
    const sim = newSim();
    for (let t = 0; t < 1200; t++) {
      for (const a of sim.actors) a.intent.roll = true;
      sim.step(STEP);
    }
    expect(sim.events).toHaveLength(MAX_EVENTS);
    expect(sim.events[0].tick).toBeGreaterThan(0);
    for (let i = 1; i < sim.events.length; i++) expect(sim.events[i].tick).toBeGreaterThanOrEqual(sim.events[i - 1].tick);
  });

  it('replays the same events for the same seed', () => {
    const run = () => {
      const sim = newSim(77);
      const bots = createBots(sim);
      const seen = [];
      for (let t = 0; t < 900; t++) {
        updateBots(sim, bots, STEP);
        sim.step(STEP);
        seen.push(...drainEvents(sim));
      }
      return seen;
    };
    const first = run();
    expect(run()).toEqual(first);
  });
});
