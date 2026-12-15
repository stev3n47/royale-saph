import { describe, expect, it } from 'vitest';
import { STEP } from '../../src/core/loop.js';
import { findCuts } from '../../src/gameplay/battle.js';
import { MAX_RANGE, MOVES, MOVE_INFO, SPECIALS, partnerFor, specialFor } from '../../src/gameplay/moves.js';
import { createSim, drainEvents } from '../../src/gameplay/sim.js';
import { CHARGE_DEALT, CHARGE_SECONDS, addCharge } from '../../src/gameplay/specials.js';
import { TYPES } from '../../src/gameplay/types.js';
import { generateMap, tileAt } from '../../src/world/mapGen.js';
import { isOutdoorTile } from '../../src/world/tiles.js';

const map = generateMap(1234);

/** The first row of `length` open tiles outside, with open rows above and below. */
function openStrip(length) {
  for (let y = 10; y < map.size - 10; y++) {
    for (let x = 10; x < map.size - length - 10; x++) {
      let ok = true;
      for (let dx = 0; dx < length && ok; dx++) {
        for (let dy = -2; dy <= 2 && ok; dy++) ok = isOutdoorTile(tileAt(map, x + dx, y + dy));
      }
      if (ok) return { x: x + 0.5, y: y + 0.5 };
    }
  }
  throw new Error('no open strip');
}

/** A sim with trainers at `offsets` (units along a row from the first), partners as given, and no storm. */
function line(partners, offsets) {
  const sim = createSim({ map, seed: 1234, actorCount: partners.length, storm: { enabled: false }, partners, canEvolveTo: () => false });
  const lo = Math.min(...offsets);
  const start = openStrip(Math.ceil(Math.max(...offsets) - lo) + 4);
  sim.actors.forEach((a, i) => {
    a.x = a.px = start.x + 1 + offsets[i] - lo;
    a.y = a.py = start.y;
    a.facing = 'right';
    sim.grid.updateDynamic(a.id, a.x, a.y, 0.3);
  });
  return sim;
}

function run(sim, seconds, done = () => false) {
  const all = [];
  for (let t = 0; t < seconds / STEP; t++) {
    sim.step(STEP);
    all.push(...drainEvents(sim));
    if (done(all)) break;
  }
  return all;
}

/** The first trainer uses its special with a full meter, aimed as given (0, 0: at whoever is nearest). */
function useSpecial(sim, aimX = 0, aimY = 0) {
  const a = sim.actors[0];
  a.charge = 1;
  Object.assign(a.intent, { special: true, aimX, aimY });
}

const rattata = partnerFor(19); // normal: Hyper Beam
const sandshrew = partnerFor(27); // ground: Earthquake
const pikachu = partnerFor(25); // electric: Thunder
const machop = partnerFor(66); // fighting: Close Combat
const charmander = partnerFor(4); // fire: Fire Blast

describe('specials', () => {
  it('gives every type a special of its own kind, after the partner’s first type', () => {
    for (const type of TYPES) {
      const move = SPECIALS[type];
      expect(move.type).toBe(type);
      expect(move.special).toBe(true);
      expect(['beam', 'barrage', 'nova', 'rain', 'dash']).toContain(move.kind);
      expect(MOVE_INFO[`special:${type}`]).toBe(move);
      expect(move.fx).toBeTruthy();
    }
    expect(MOVE_INFO.fire).toBe(MOVES.fire);
    expect(specialFor(['fire', 'flying'])).toBe('special:fire');
    expect(specialFor(['nothing'])).toBe('special:normal');
    expect(charmander).toEqual({ dex: 4, types: ['fire'], move: 'fire', specialMove: 'special:fire' });
    expect(SPECIALS.electric.name).toBe('Thunder');
    expect(MAX_RANGE).toBe(Math.max(...Object.values(MOVES).map((m) => m.range)));
  });

  it('fills the meter over time and with damage, and tells once when it is full', () => {
    const sim = line([rattata, charmander], [0, 30]);
    const a = sim.actors[0];
    const events = run(sim, CHARGE_SECONDS / 2);
    expect(a.charge).toBeCloseTo(0.5, 1);
    expect(events.some((e) => e.type === 'specialReady')).toBe(false);
    expect(addCharge(a, 60 * CHARGE_DEALT)).toBe(true);
    expect(addCharge(a, 1)).toBe(false); // already full
    a.charge = 0.999;
    const more = run(sim, 0.5);
    expect(more.filter((e) => e.type === 'specialReady')).toEqual([expect.objectContaining({ id: 0, move: 'special:normal' })]);
    expect(a.charge).toBe(1);
  });

  it('waits for a full meter', () => {
    const sim = line([rattata, charmander], [0, 4]);
    sim.actors[0].charge = 0.5;
    sim.actors[0].intent.special = true;
    const events = run(sim, 0.2);
    expect(events.some((e) => e.type === 'special')).toBe(false);
    expect(sim.shots).toHaveLength(0);
  });

  it('fires a beam through everyone in its way', () => {
    const sim = line([rattata, charmander, charmander], [0, 3, 6]);
    useSpecial(sim);
    const events = run(sim, STEP);
    expect(sim.actors[0].charge).toBe(0);
    events.push(...run(sim, 1.2));
    const special = events.find((e) => e.type === 'special');
    expect(special).toMatchObject({ id: 0, move: 'special:normal', kind: 'beam', target: 1 });
    const hits = events.filter((e) => e.type === 'hit');
    expect(hits.map((e) => e.id)).toEqual([1, 2]);
    expect(new Set(hits.map((e) => e.shot)).size).toBe(1); // one shot, both hit
    expect(hits[0].damage).toBeGreaterThan(MOVES.normal.damage * 1.5);
  });

  it('sends a nova out all around', () => {
    const sim = line([charmander, sandshrew, charmander], [-2.5, 0, 2.5]);
    // The middle one, Sandshrew, uses Earthquake.
    [sim.actors[0], sim.actors[1]] = [sim.actors[1], sim.actors[0]];
    sim.actors.forEach((a, i) => (a.id = i));
    sim.player = sim.actors[0];
    useSpecial(sim);
    const events = run(sim, 1);
    expect(events.find((e) => e.type === 'special')?.kind).toBe('nova');
    expect(new Set(events.filter((e) => e.type === 'hit').map((e) => e.id))).toEqual(new Set([1, 2]));
  });

  it('brings a rain down where it aims, strike after strike, missing whoever rolls', () => {
    const sim = line([pikachu, charmander], [0, 5]);
    useSpecial(sim);
    const events = run(sim, 2);
    const special = events.find((e) => e.type === 'special');
    expect(special).toMatchObject({ kind: 'rain', target: 1 });
    expect(special.tx).toBeCloseTo(sim.actors[1].x, 0);
    const strikes = events.filter((e) => e.type === 'strike');
    expect(strikes).toHaveLength(SPECIALS.electric.strikes);
    const first = strikes[0].tick - special.tick;
    expect(first * STEP).toBeCloseTo(SPECIALS.electric.delay, 1);
    expect(events.filter((e) => e.type === 'hit' && e.id === 1).length).toBeGreaterThanOrEqual(1);
    expect(sim.strikes).toHaveLength(0);

    // Aimed at a point: it comes down there, no further than its range.
    const far = line([pikachu, charmander], [0, 30]);
    useSpecial(far, 20, 0);
    const at = run(far, 0.1).find((e) => e.type === 'special');
    expect(at.tx - far.actors[0].x).toBeCloseTo(SPECIALS.electric.range, 5);

    // A roll as it lands: a dodge, no hit.
    const dodger = line([pikachu, charmander], [0, 5]);
    useSpecial(dodger);
    const rolled = run(dodger, SPECIALS.electric.delay - 0.1);
    dodger.actors[1].rollTime = 1;
    rolled.push(...run(dodger, 0.2));
    expect(rolled.some((e) => e.type === 'dodge' && e.id === 1)).toBe(true);
    expect(rolled.some((e) => e.type === 'hit')).toBe(false);
  });

  it('throws a dash forward behind its strike', () => {
    const sim = line([machop, charmander], [0, 3]);
    const a = sim.actors[0];
    const x0 = a.x;
    useSpecial(sim);
    const events = run(sim, 0.6);
    expect(events.find((e) => e.type === 'special')?.kind).toBe('dash');
    expect(a.x - x0).toBeGreaterThan(2);
    expect(events.some((e) => e.type === 'hit' && e.id === 1)).toBe(true);
  });

  it('can’t be cut down, and cuts down any strike it meets', () => {
    const at = (owner, move, x, dx) => ({ id: owner, owner, move, x, y: 0, dx, dy: 0, left: 5 });
    const blast = at(0, 'special:fire', 0, 1);
    const chop = at(1, 'fighting', 1, -1);
    expect(findCuts([blast, chop], STEP).has(blast)).toBe(false);
    const combat = at(0, 'special:fighting', 0, 1);
    const cuts = findCuts([combat, chop], STEP);
    expect(cuts.get(chop)).toMatchObject({ reason: 'cut', by: combat });
    expect(cuts.has(combat)).toBe(false);
  });

  it('changes with a Mega Evolution’s types', () => {
    const sim = line([partnerFor(6), charmander], [0, 30]);
    const a = sim.actors[0];
    Object.assign(a, { stage: 2, megaReady: true, megaForm: 'mega-x' });
    a.intent.mega = true;
    run(sim, 0.1);
    expect(a.types).toEqual(['fire', 'dragon']);
    expect(a.specialMove).toBe('special:fire');
    Object.assign(a, { mega: '', megaReady: true, megaForm: 'mega', dex: 181, evolveTime: 0 }); // Ampharos: electric/dragon
    a.intent.mega = true;
    run(sim, 0.1);
    expect(a.specialMove).toBe('special:electric');
  });
});
