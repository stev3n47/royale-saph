import { describe, expect, it } from 'vitest';
import { STEP } from '../../src/core/loop.js';
import { createRng } from '../../src/core/rng.js';
import { createBots, updateBots } from '../../src/gameplay/ai.js';
import { SPECIALS, partnerFor } from '../../src/gameplay/moves.js';
import { createSim, drainEvents } from '../../src/gameplay/sim.js';
import { generateMap, tileAt } from '../../src/world/mapGen.js';
import { isOutdoorTile } from '../../src/world/tiles.js';

const map = generateMap(77);

function openSpot(length) {
  for (let y = 12; y < map.size - 12; y++) {
    for (let x = 12; x < map.size - length - 12; x++) {
      let ok = true;
      for (let dx = -2; dx < length + 2 && ok; dx++) for (let dy = -3; dy <= 3 && ok; dy++) ok = isOutdoorTile(tileAt(map, x + dx, y + dy));
      if (ok) return { x: x + 0.5, y: y + 0.5 };
    }
  }
  throw new Error('no open ground');
}

/** Two bots `gap` apart on open ground, with the storm at `phase` and far away. */
function pair(gap, phase, partners = [partnerFor(25), partnerFor(4), partnerFor(7)]) {
  const sim = createSim({ map, seed: 77, actorCount: 3, partners });
  const at = openSpot(Math.ceil(gap) + 1);
  sim.actors.forEach((a, i) => {
    a.kind = 'bot';
    a.x = a.px = at.x + i * gap;
    a.y = a.py = at.y;
  });
  // The third is out of the way, far from both.
  Object.assign(sim.actors[2], { x: 5.5, y: 5.5, px: 5.5, py: 5.5, alive: false });
  // A storm frozen at `phase`, whose next circle holds everyone.
  Object.assign(sim.storm, { phase, stage: 'wait', timeLeft: 1e9, x: at.x, y: at.y, radius: 1000, next: { x: at.x, y: at.y, radius: 900 } });
  const bots = createBots(sim);
  for (const brain of bots.brains.values()) Object.assign(brain, { timid: false, sight: 11, reaction: 1e9 });
  return { sim, bots };
}

function play(sim, bots, seconds) {
  const events = [];
  for (let t = 0; t < seconds / STEP; t++) {
    updateBots(sim, bots, STEP);
    sim.step(STEP);
    events.push(...drainEvents(sim));
  }
  return events;
}

describe('bots in battle', () => {
  it('leave each other be at a distance before the first circle closes, and battle later on', () => {
    const early = pair(6, 0);
    expect(play(early.sim, early.bots, 3).some((e) => e.type === 'attack')).toBe(false);
    const later = pair(6, 3);
    const events = play(later.sim, later.bots, 3);
    expect(events.some((e) => e.type === 'attack' && e.id === 0)).toBe(true);
    expect(events.some((e) => e.type === 'attack' && e.id === 1)).toBe(true);
  });

  it('battle a rival who comes close, even early on', () => {
    const { sim, bots } = pair(2, 0);
    expect(play(sim, bots, 2).some((e) => e.type === 'attack')).toBe(true);
  });

  it('go after whoever hits them', () => {
    const { sim, bots } = pair(6, 0);
    // A hit from afar, which the sim records.
    sim.actors[0].lastHitBy = 1;
    sim.actors[0].lastHitTick = sim.tick;
    play(sim, bots, 0.5);
    expect(bots.brains.get(0).foe).toBe(1);
  });

  it('with a close-range strike, cut down shots coming at them', () => {
    // Rattata (Tackle) against Charmander (Ember), five tiles apart: Charmander keeps its distance and shoots.
    const { sim, bots } = pair(5, 3, [partnerFor(19), partnerFor(4), partnerFor(7)]);
    bots.brains.get(0).skill = 1;
    const events = play(sim, bots, 12);
    const cuts = events.filter((e) => e.type === 'shotEnd' && e.reason === 'cut');
    expect(cuts.length).toBeGreaterThan(0);
    expect(cuts.every((e) => e.by === 0 && e.id === 1)).toBe(true);
    expect(sim.actors[0].cuts).toBe(cuts.length);
  });

  it('Mega Evolve in a battle once hurt, and at once when badly hurt', () => {
    const ready = (a, hp) => Object.assign(a, { stage: 2, megaReady: true, megaForm: 'mega-x', hp });
    // In a battle, still healthy: not at once, but soon enough.
    const { sim, bots } = pair(4, 3, [partnerFor(6), partnerFor(7), partnerFor(4)]);
    ready(sim.actors[0], 100);
    const events = play(sim, bots, 0.1);
    expect(events.some((e) => e.type === 'mega')).toBe(false);
    sim.actors[0].hp = 60;
    expect(play(sim, bots, 0.5).find((e) => e.type === 'mega')).toMatchObject({ id: 0, form: 'mega-x' });
    // Badly hurt, with nobody near: at once.
    const alone = pair(40, 0, [partnerFor(6), partnerFor(7), partnerFor(4)]);
    ready(alone.sim.actors[0], 30);
    expect(play(alone.sim, alone.bots, 0.1).some((e) => e.type === 'mega' && e.id === 0)).toBe(true);
  });

  it('use a full special on a rival in reach, and roll out from under a rain', () => {
    // Pikachu's Thunder at Charmander four tiles off.
    const { sim, bots } = pair(4, 3);
    sim.actors[0].charge = 1;
    for (const brain of bots.brains.values()) brain.skill = 1;
    const events = play(sim, bots, 2);
    const special = events.find((e) => e.type === 'special');
    expect(special).toMatchObject({ id: 0, kind: 'rain' });
    // Aimed at the rival, a little ahead of where it is going.
    const reach = Math.hypot(special.tx - special.x, special.ty - special.y);
    expect(reach).toBeGreaterThan(2);
    expect(reach).toBeLessThanOrEqual(SPECIALS.electric.range + 1e-9);
    // Charmander, under it, rolls away from at least one strike.
    expect(events.some((e) => e.type === 'roll' && e.id === 1 && e.tick > special.tick)).toBe(true);
    // Not when the meter isn't full.
    const empty = pair(4, 3);
    expect(play(empty.sim, empty.bots, 2).some((e) => e.type === 'special')).toBe(false);
  });

  it('throw a Poké Ball at a wild Pokémon worth catching, out of battle only', () => {
    // One bot on its own (the other far off and out), with a Pidgeotto standing near it.
    const lone = (stage) => {
      const sim = createSim({ map, seed: 77, actorCount: 3, partners: [partnerFor(1), partnerFor(4), partnerFor(7)], wild: [17] });
      const at = openSpot(6);
      Object.assign(sim.actors[0], { kind: 'bot', x: at.x, y: at.y, px: at.x, py: at.y, stage, bag: { greatBall: 1 } });
      for (const a of sim.actors.slice(1)) Object.assign(a, { kind: 'bot', x: 5.5, y: 5.5, px: 5.5, py: 5.5, alive: false });
      Object.assign(sim.wild[0], { x: at.x + 3, y: at.y, px: at.x + 3, py: at.y, home: { x: at.x + 3, y: at.y }, wait: 1e9 });
      Object.assign(sim.storm, { phase: 0, stage: 'wait', timeLeft: 1e9, x: at.x, y: at.y, radius: 1000, next: { x: at.x, y: at.y, radius: 900 } });
      const bots = createBots(sim);
      for (const brain of bots.brains.values()) Object.assign(brain, { pause: 1e9 });
      return { sim, bots };
    };
    const keen = lone(1);
    const events = play(keen.sim, keen.bots, 6);
    expect(events.find((e) => e.type === 'ballThrow')).toMatchObject({ id: 0, item: 'greatBall', dex: 17 });
    // Its partner has evolved twice: a Pidgeotto isn't worth the ball.
    const proud = lone(2);
    expect(play(proud.sim, proud.bots, 6).some((e) => e.type === 'ballThrow')).toBe(false);
  });

  it('knock each other out over a whole match, the same way each time', () => {
    const run = () => {
      const m = generateMap(5);
      const rng = createRng(5).fork('partners');
      const sim = createSim({ map: m, seed: 5, partners: Array.from({ length: 24 }, () => partnerFor(rng.int(1, 1025))) });
      sim.player.kind = 'bot';
      const bots = createBots(sim);
      const log = [];
      for (let t = 0; t < 60 * 60 * 8 && sim.winner < 0; t++) {
        updateBots(sim, bots, STEP);
        sim.step(STEP);
        for (const e of drainEvents(sim)) if (e.type === 'eliminated') log.push(`${e.tick}:${e.id}:${e.cause}:${e.by}`);
      }
      return { sim, log };
    };
    const { sim, log } = run();
    expect(sim.winner).toBeGreaterThanOrEqual(0);
    const battles = log.filter((l) => l.includes(':battle:'));
    expect(battles.length).toBeGreaterThan(8);
    // Nobody is out of a battle in the first quarter minute.
    expect(Math.min(...battles.map((l) => Number(l.split(':')[0])))).toBeGreaterThan(15 * 60);
    expect(sim.actors.reduce((n, a) => n + a.kos, 0)).toBe(battles.length);
    expect(run().log).toEqual(log);
  });
});
