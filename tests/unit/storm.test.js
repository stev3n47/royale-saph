import { describe, expect, it } from 'vitest';
import { STEP } from '../../src/core/loop.js';
import { createRng } from '../../src/core/rng.js';
import { createBots, updateBots } from '../../src/gameplay/ai.js';
import { ITEMS, choosePotion } from '../../src/gameplay/items.js';
import { applyPlayerInput } from '../../src/gameplay/player.js';
import { HEAL_COOLDOWN, MAX_HP, createSim, drainEvents } from '../../src/gameplay/sim.js';
import { FINAL_DAMAGE, STORM_PHASES, createStorm, inStorm, innerCircle, stepStorm } from '../../src/gameplay/storm.js';
import { generateMap } from '../../src/world/mapGen.js';

const TOTAL = STORM_PHASES.reduce((sum, p) => sum + p.wait + p.shrink, 0);
const map = generateMap(1234);

describe('storm circles', () => {
  it('starts around the whole island and closes first to the map circle', () => {
    const storm = createStorm(map, createRng(1));
    for (const [x, y] of [[0, 0], [map.size, 0], [0, map.size], [map.size, map.size]]) expect(inStorm(storm, x, y)).toBe(false);
    expect(storm.next).toEqual({ x: map.storm.x, y: map.storm.y, radius: map.storm.radius });
    expect(storm).toMatchObject({ phase: 0, stage: 'wait', timeLeft: STORM_PHASES[0].wait, damage: STORM_PHASES[0].damage });
  });

  it('waits, shrinks, and draws every circle inside the last until none is left', () => {
    const storm = createStorm(map, createRng(1));
    const rng = createRng(2);
    const events = [];
    let last = { x: storm.x, y: storm.y, radius: storm.radius };
    let next = storm.next;
    for (let t = 0; t < (TOTAL + 5) / STEP; t++) {
      const event = stepStorm(storm, map, rng, STEP);
      if (!event) continue;
      events.push(`${event.stage}:${event.phase}`);
      if (event.stage === 'wait') {
        // The circle has reached the one it was closing to; the new one lies wholly inside it.
        expect(storm.radius).toBeCloseTo(next.radius, 6);
        expect(Math.hypot(storm.next.x - storm.x, storm.next.y - storm.y) + storm.next.radius).toBeLessThanOrEqual(storm.radius + 1e-6);
        expect(storm.next.radius).toBe(STORM_PHASES[event.phase].radius);
        last = { x: storm.x, y: storm.y, radius: storm.radius };
        next = storm.next;
      }
      if (event.stage === 'shrink') expect(storm.radius).toBeCloseTo(last.radius, 6);
    }
    expect(events).toEqual(STORM_PHASES.flatMap((_, i) => [`shrink:${i}`, i + 1 < STORM_PHASES.length ? `wait:${i + 1}` : `closed:${i + 1}`]));
    expect(storm).toMatchObject({ stage: 'closed', radius: 0, next: null, damage: FINAL_DAMAGE });
  });

  it('puts a new circle on open ground when it can', () => {
    const rng = createRng(5);
    for (let i = 0; i < 20; i++) {
      const c = innerCircle(map, { x: map.storm.x, y: map.storm.y, radius: map.storm.radius }, 20, rng);
      expect(Math.hypot(c.x - map.storm.x, c.y - map.storm.y)).toBeLessThanOrEqual(map.storm.radius - 20 + 1e-9);
    }
  });
});

describe('storm damage', () => {
  /** A sim whose storm has already closed to a small circle at the player. */
  function closedOn(actorCount = 3) {
    const sim = createSim({ map, seed: 1234, actorCount });
    Object.assign(sim.storm, { x: sim.player.x, y: sim.player.y, radius: 2, damage: 10 });
    return sim;
  }

  it('hurts those outside the circle only, and places them as they fall', () => {
    const sim = closedOn();
    const [player, a, b] = sim.actors;
    b.hp = 5;
    sim.step(STEP);
    expect(player.hp).toBe(MAX_HP);
    expect(a.hp).toBeCloseTo(MAX_HP - 10 * STEP);
    for (let t = 0; t < 60; t++) sim.step(STEP);
    expect(b.alive).toBe(false);
    expect(b.place).toBe(3);
    expect(drainEvents(sim).filter((e) => e.type === 'eliminated')).toEqual([expect.objectContaining({ id: b.id, place: 3, cause: 'storm' })]);
  });

  it('names the last one standing the winner, and then hurts nobody', () => {
    const sim = closedOn();
    for (let t = 0; t < 12 / STEP && sim.winner < 0; t++) sim.step(STEP);
    expect(sim.winner).toBe(sim.player.id);
    expect(sim.player.place).toBe(1);
    expect(sim.alive).toBe(1);
    const events = drainEvents(sim);
    expect(events.at(-1)).toMatchObject({ type: 'winner', id: sim.player.id });
    const hp = sim.player.hp;
    Object.assign(sim.storm, { radius: 0 });
    for (let t = 0; t < 120; t++) sim.step(STEP);
    expect(sim.player.hp).toBe(hp);
  });

  it('never takes the last ones in the same step: the healthiest holds on', () => {
    const sim = closedOn(2);
    Object.assign(sim.storm, { radius: 0 });
    sim.actors[0].hp = 0.05;
    sim.actors[1].hp = 0.1;
    sim.step(STEP);
    expect(sim.winner).toBe(1);
    expect(sim.actors.map((a) => [a.alive, a.place])).toEqual([[false, 2], [true, 1]]);
  });

  it('is off with storm: { enabled: false }', () => {
    const sim = createSim({ map, seed: 1234, actorCount: 2, storm: { enabled: false } });
    Object.assign(sim.storm, { radius: 0 });
    for (let t = 0; t < 600; t++) sim.step(STEP);
    expect(sim.actors.every((a) => a.hp === MAX_HP && a.alive)).toBe(true);
  });
});

describe('potions', () => {
  it('picks the smallest potion that makes up the loss, else the biggest', () => {
    expect(choosePotion({ potion: 1, superPotion: 1 }, 20)).toBe('potion');
    expect(choosePotion({ potion: 1, superPotion: 1 }, 40)).toBe('superPotion');
    expect(choosePotion({ potion: 2 }, 80)).toBe('potion');
    expect(choosePotion({ potion: 0 }, 50)).toBeNull();
    expect(choosePotion({ potion: 1 }, 0)).toBeNull();
  });

  it('heals on request, one at a time', () => {
    const sim = createSim({ map, seed: 1234, actorCount: 1, storm: { enabled: false } });
    const p = sim.player;
    p.hp = 30;
    p.bag = { potion: 2 };
    applyPlayerInput(p, { mx: 0, my: 0, roll: false, heal: true });
    sim.step(STEP);
    expect(p.hp).toBe(30 + ITEMS.potion.heal);
    expect(p.bag.potion).toBe(1);
    expect(drainEvents(sim)).toEqual([expect.objectContaining({ type: 'heal', id: p.id, item: 'potion', amount: ITEMS.potion.heal })]);
    // Too soon for another.
    applyPlayerInput(p, { mx: 0, my: 0, roll: false, heal: true });
    sim.step(STEP);
    expect(p.bag.potion).toBe(1);
    for (let t = 0; t < HEAL_COOLDOWN / STEP; t++) sim.step(STEP);
    applyPlayerInput(p, { mx: 0, my: 0, roll: false, heal: true });
    sim.step(STEP);
    expect(p.hp).toBe(30 + 2 * ITEMS.potion.heal);
    expect(p.bag.potion).toBe(0);
  });
});

describe('a whole match', () => {
  function playOut(seed) {
    const m = generateMap(seed);
    const sim = createSim({ map: m, seed });
    const bots = createBots(sim);
    const order = [];
    const healed = new Set();
    for (let t = 0; t < (TOTAL + 60) / STEP && sim.winner < 0; t++) {
      applyPlayerInput(sim.player, { mx: 0, my: 0, roll: false }); // the player stands still
      updateBots(sim, bots, STEP);
      sim.step(STEP);
      for (const e of drainEvents(sim)) {
        if (e.type === 'eliminated') order.push([e.id, e.place, Math.round(sim.tick * STEP)]);
        if (e.type === 'heal') healed.add(e.id);
      }
    }
    return { sim, order, healed };
  }

  it('ends with one winner, everyone else placed in turn, over the whole storm', () => {
    const { sim, order, healed } = playOut(1234);
    expect(sim.winner).toBeGreaterThanOrEqual(0);
    expect(sim.alive).toBe(1);
    expect(order.map(([, place]) => place)).toEqual(Array.from({ length: 23 }, (_, i) => 24 - i));
    expect(sim.actors.map((a) => a.place).sort((a, b) => a - b)).toEqual(Array.from({ length: 24 }, (_, i) => i + 1));
    // Eliminations spread over the match rather than all at the end; bots that found potions drank them.
    const times = order.map(([, , time]) => time);
    expect(times[11]).toBeLessThan(times[22]);
    expect(new Set(times.map((t) => Math.floor(t / 30))).size).toBeGreaterThanOrEqual(3);
    expect(healed.size).toBeGreaterThan(0);
    // The player stood still at spawn near the middle; most bots outlasted them or not, but bots walked in.
    expect(sim.actors.filter((a) => a.kind === 'bot' && a.place <= 12).length).toBeGreaterThanOrEqual(10);
  }, 60000);

  it('replays the same for the same seed', () => {
    const a = playOut(77);
    const b = playOut(77);
    expect(b.order).toEqual(a.order);
    expect(b.sim.winner).toBe(a.sim.winner);
  }, 60000);
});
