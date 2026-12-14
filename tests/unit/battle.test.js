import { describe, expect, it } from 'vitest';
import { STEP } from '../../src/core/loop.js';
import { AIM_SLACK, blocksShot, clearShot, findCuts, findTarget, firstTouch } from '../../src/gameplay/battle.js';
import { MAX_RANGE, MOVES, moveFor, partnerFor } from '../../src/gameplay/moves.js';
import {
  EVOLVE_EXP,
  EVOLVE_SECONDS,
  EXP_TAKEN,
  MAX_STAGE,
  MEGA_EXP,
  MEGA_SECONDS,
  expNeeded,
  gainExp,
  nextSpecies,
  pickMega,
  powerOf,
} from '../../src/gameplay/evolution.js';
import { EVOLUTION_COUNT, evolutionsOf } from '../../src/gameplay/evolutions.js';
import { tryStartRoll } from '../../src/gameplay/player.js';
import { MAX_HP, createSim, drainEvents } from '../../src/gameplay/sim.js';
import { createRng } from '../../src/core/rng.js';
import { LAST_DEX, MEGA_COUNT, megaFormsOf, megaTypes, typesOf } from '../../src/gameplay/speciesTypes.js';
import { DAMAGE_FACTOR, TYPES, TYPE_COLOURS, effectLabel, effectiveness } from '../../src/gameplay/types.js';
import { generateMap, tileAt } from '../../src/world/mapGen.js';
import { TILE, isOutdoorTile } from '../../src/world/tiles.js';

const map = generateMap(1234);

/** The first row of `length` open tiles outside, with open rows above and below: room for a duel. */
function openStrip(length) {
  for (let y = 10; y < map.size - 10; y++) {
    for (let x = 10; x < map.size - length - 10; x++) {
      let ok = true;
      for (let dx = 0; dx < length && ok; dx++) {
        for (let dy = -1; dy <= 1 && ok; dy++) ok = isOutdoorTile(tileAt(map, x + dx, y + dy));
      }
      if (ok) return { x: x + 0.5, y: y + 0.5 };
    }
  }
  throw new Error('no open strip');
}

/** A sim with `count` trainers in a row `gap` apart, partners as given, and no storm. */
function duel(partners, gap = 4, options = {}) {
  const sim = createSim({ map, seed: 1234, actorCount: partners.length, storm: { enabled: false }, partners, ...options });
  const start = openStrip(Math.ceil(gap * (partners.length - 1)) + 2);
  sim.actors.forEach((a, i) => {
    a.x = a.px = start.x + i * gap;
    a.y = a.py = start.y;
    a.facing = 'right';
    sim.grid.updateDynamic(a.id, a.x, a.y, 0.3);
  });
  return sim;
}

const fire = partnerFor(4); // Charmander
const water = partnerFor(7); // Squirtle
const grass = partnerFor(1); // Bulbasaur
const electric = partnerFor(25); // Pikachu

/** Steps until `done(events)` or `seconds` pass; returns every event. */
function run(sim, seconds, done = () => false) {
  const all = [];
  for (let t = 0; t < seconds / STEP; t++) {
    sim.step(STEP);
    all.push(...drainEvents(sim));
    if (done(all)) break;
  }
  return all;
}

describe('types', () => {
  it('follows the series chart', () => {
    expect(effectiveness('fire', ['grass'])).toBe(2);
    expect(effectiveness('water', ['fire'])).toBe(2);
    expect(effectiveness('electric', ['ground'])).toBe(0);
    expect(effectiveness('ghost', ['normal'])).toBe(0);
    expect(effectiveness('fire', ['water', 'rock'])).toBe(0.25);
    expect(effectiveness('grass', ['water', 'ground'])).toBe(4);
    expect(effectiveness('fighting', ['normal', 'flying'])).toBe(1);
    expect(effectiveness('dragon', ['fairy'])).toBe(0);
    expect(effectiveness('poison', ['steel'])).toBe(0);
    expect(effectiveness('nothing', ['fire'])).toBe(1);
  });

  it('softens every multiplier so no matchup is hopeless', () => {
    const seen = new Set();
    for (const a of TYPES) for (const d of TYPES) for (const e of TYPES) seen.add(effectiveness(a, d === e ? [d] : [d, e]));
    for (const m of seen) expect(DAMAGE_FACTOR[m]).toBeGreaterThan(0);
    expect(DAMAGE_FACTOR[0]).toBeLessThan(DAMAGE_FACTOR[0.5]);
    expect(DAMAGE_FACTOR[4]).toBeGreaterThan(DAMAGE_FACTOR[2]);
    expect([effectLabel(1.5), effectLabel(0.7), effectLabel(1)]).toEqual(['super', 'weak', 'normal']);
    for (const type of TYPES) expect(TYPE_COLOURS[type]).toMatch(/^#[0-9a-f]{6}$/);
  });

  it('knows every species up to the newest', () => {
    expect(LAST_DEX).toBeGreaterThanOrEqual(1025);
    expect(typesOf(1)).toEqual(['grass', 'poison']);
    expect(typesOf(6)).toEqual(['fire', 'flying']);
    expect(typesOf(35)).toEqual(['fairy']);
    expect(typesOf(94)).toEqual(['ghost', 'poison']);
    expect(typesOf(1025)).toEqual(['poison', 'ghost']);
    expect(typesOf(0)).toEqual(['normal']);
    expect(typesOf(LAST_DEX + 1)).toEqual(['normal']);
    for (let dex = 1; dex <= LAST_DEX; dex++) for (const type of typesOf(dex)) expect(TYPES).toContain(type);
  });
});

describe('moves', () => {
  it('gives every type a move after the partner’s first type', () => {
    for (const type of TYPES) {
      expect(MOVES[type].type).toBe(type);
      expect(MOVES[type].damage * MOVES[type].shots).toBeGreaterThanOrEqual(9);
      expect(MOVES[type].range).toBeLessThanOrEqual(MAX_RANGE);
    }
    expect(fire).toEqual({ dex: 4, types: ['fire'], move: 'fire', specialMove: 'special:fire' });
    expect(MOVES[grass.move].name).toBe('Razor Leaf');
    expect(MOVES[electric.move].name).toBe('Thunder Shock');
    expect(moveFor(['unknown'])).toBe('normal');
  });
});

describe('battles', () => {
  it('lets shots pass over water but not through buildings or trees', () => {
    const find = (tile) => {
      for (let i = 0; i < map.tiles.length; i++) if (map.tiles[i] === tile) return { x: (i % map.size) + 0.5, y: Math.floor(i / map.size) + 0.5 };
      return null;
    };
    for (const [tile, blocked] of [[TILE.WATER, false], [TILE.BUILDING, true], [TILE.TREE, true], [TILE.GRASS, false]]) {
      const at = find(tile);
      expect(blocksShot(map, at.x, at.y)).toBe(blocked);
    }
    const start = openStrip(6);
    expect(clearShot(map, start.x, start.y, start.x + 5, start.y)).toBe(true);
  });

  it('aims at the nearest rival in reach and hurts them by type', () => {
    const sim = duel([water, fire, fire], 3);
    const [squirtle, near, far] = sim.actors;
    expect(findTarget(sim, squirtle, MOVES.water.range * AIM_SLACK)).toBe(near);
    squirtle.intent.attack = true;
    const events = run(sim, 1, (all) => all.some((e) => e.type === 'hit'));
    const attack = events.find((e) => e.type === 'attack');
    expect(attack).toMatchObject({ id: squirtle.id, move: 'water', target: near.id });
    expect(attack.dirX).toBeCloseTo(1, 6);
    const hit = events.find((e) => e.type === 'hit');
    // Water Gun on a Fire type: super effective.
    expect(hit).toMatchObject({ id: near.id, by: squirtle.id, move: 'water', damage: Math.round(MOVES.water.damage * 1.5), effect: 'super' });
    expect(near.hp).toBe(MAX_HP - hit.damage);
    expect(far.hp).toBe(MAX_HP);
    expect(near.x).toBeGreaterThan(squirtle.x + 3); // knocked back
    expect(near.hurtTime).toBeGreaterThan(0);
  });

  it('waits out a move’s cooldown between uses', () => {
    const sim = duel([fire, grass], 3);
    const [charmander] = sim.actors;
    let attacks = 0;
    for (let t = 0; t < 2 / STEP; t++) {
      charmander.intent.attack = true; // held down
      sim.step(STEP);
      attacks += drainEvents(sim).filter((e) => e.type === 'attack').length;
    }
    expect(attacks).toBe(Math.floor(2 / MOVES.fire.cooldown) + 1);
  });

  it('sends out every shot of a move that has several', () => {
    const sim = duel([grass, water], 3);
    sim.player.intent.attack = true;
    const events = run(sim, 1, (all) => all.filter((e) => e.type === 'hit' || e.type === 'shotEnd').length >= 2);
    const hits = events.filter((e) => e.type === 'hit');
    expect(hits.length).toBe(2);
    // Razor Leaf on a Water type: super effective, two leaves.
    expect(hits.every((h) => h.damage === Math.round(MOVES.grass.damage * 1.5) && h.effect === 'super')).toBe(true);
  });

  it('lets a rolling trainer slip through a shot', () => {
    const sim = duel([electric, water], 3.5);
    const [pikachu, target] = sim.actors;
    pikachu.intent.attack = true;
    sim.step(STEP);
    // Rolling straight at the shot, so it would hit them if the roll didn't carry them through.
    target.intent.mx = -1;
    target.intent.my = 0;
    expect(tryStartRoll(target)).toBe(true);
    const events = run(sim, 0.5, (all) => all.some((e) => e.type === 'shotEnd' || e.type === 'hit'));
    expect(events.some((e) => e.type === 'dodge' && e.id === target.id)).toBe(true);
    expect(events.some((e) => e.type === 'hit')).toBe(false);
    expect(target.hp).toBe(MAX_HP);
  });

  it('fires the way you face with nobody in reach, and the shot fades at its range', () => {
    const sim = duel([fire, fire], 12);
    sim.player.intent.attack = true;
    const events = run(sim, 2, (all) => all.some((e) => e.type === 'shotEnd'));
    expect(events.find((e) => e.type === 'attack')).toMatchObject({ target: -1, dirX: 1, dirY: 0 });
    const end = events.find((e) => e.type === 'shotEnd');
    expect(end.reason).toBe('range');
    expect(end.x - sim.player.x).toBeCloseTo(MOVES.fire.range, 1);
  });

  it('stops a shot at a wall', () => {
    const sim = duel([fire], 1);
    // Stand just south of a building and fire north into it.
    let spot = null;
    for (let i = 0; i < map.tiles.length && !spot; i++) {
      const x = i % map.size;
      const y = Math.floor(i / map.size);
      if (map.tiles[i] === TILE.BUILDING && isOutdoorTile(tileAt(map, x, y + 1)) && isOutdoorTile(tileAt(map, x, y + 2))) spot = { x: x + 0.5, y: y + 2.2 };
    }
    Object.assign(sim.player, { x: spot.x, y: spot.y, px: spot.x, py: spot.y, facing: 'up' });
    sim.player.intent.attack = true;
    const events = run(sim, 1, (all) => all.some((e) => e.type === 'shotEnd'));
    const end = events.find((e) => e.type === 'shotEnd');
    expect(end.reason).toBe('wall');
    expect(end.y).toBeLessThan(spot.y - 1);
    expect(end.y).toBeGreaterThan(spot.y - 2.5);
  });

  it('knocks a trainer out, credits the one who did it and crowns the last one standing', () => {
    const sim = duel([fire, grass], 3);
    const [charmander, bulbasaur] = sim.actors;
    bulbasaur.hp = 5;
    charmander.intent.attack = true;
    const events = run(sim, 1, (all) => all.some((e) => e.type === 'winner'));
    expect(events.find((e) => e.type === 'eliminated')).toMatchObject({ id: bulbasaur.id, cause: 'battle', by: charmander.id, place: 2 });
    expect(events.find((e) => e.type === 'winner')).toMatchObject({ id: charmander.id });
    expect(bulbasaur).toMatchObject({ alive: false, hp: 0, by: charmander.id, place: 2 });
    expect(charmander).toMatchObject({ kos: 1, place: 1 });
    expect(sim.winner).toBe(charmander.id);
    expect(sim.shots.length).toBe(0);
    // Nobody fights once the match is won.
    charmander.intent.attack = true;
    sim.step(STEP);
    expect(drainEvents(sim).some((e) => e.type === 'attack')).toBe(false);
  });

  it('plays out the same for the same inputs', () => {
    const log = () => {
      const sim = duel([fire, water, grass, electric], 2.5);
      const out = [];
      for (let t = 0; t < 6 / STEP; t++) {
        for (const a of sim.actors) a.intent.attack = (t + a.id * 7) % 20 === 0;
        sim.step(STEP);
        out.push(...drainEvents(sim).map((e) => `${e.tick}:${e.type}:${e.id}:${e.damage ?? ''}`));
      }
      return out;
    };
    const first = log();
    expect(first.some((e) => e.includes(':hit:'))).toBe(true);
    expect(log()).toEqual(first);
  });
});

const rattata = partnerFor(19); // Tackle: a close-range strike
const machop = partnerFor(66); // Karate Chop

describe('strikes and shots', () => {
  it('finds when two things moving straight first touch', () => {
    expect(firstTouch(0.5, 0, 1, 0, 1)).toBe(0); // already touching
    expect(firstTouch(3, 0, -4, 0, 1)).toBeCloseTo(0.5);
    expect(firstTouch(3, 0, -1, 0, 1)).toBeNull(); // not there by the end of the step
    expect(firstTouch(3, 0, 4, 0, 1)).toBeNull(); // moving apart
    expect(firstTouch(3, 2, -6, 0, 1)).toBeNull(); // passing wide
  });

  it('lets a strike cut through a rival’s shot and only a rival’s', () => {
    const at = (owner, move, x, dx) => ({ id: owner * 10, owner, move, x, y: 0, dx, dy: 0, left: MOVES[move].range });
    const strike = at(1, 'normal', 0, 1);
    const ember = at(2, 'fire', 1.0, -1); // they touch about halfway through the step
    const own = at(1, 'fire', 0.6, 1);
    const cuts = findCuts([strike, ember, own], STEP);
    expect(cuts.get(ember)).toMatchObject({ by: strike, reason: 'cut' });
    expect(cuts.has(strike)).toBe(false); // a strike carries on through
    expect(cuts.has(own)).toBe(false);
    // Shots don't cut shots.
    expect(findCuts([at(1, 'fire', 0, 1), at(2, 'water', 0.5, -1)], STEP).size).toBe(0);
  });

  it('cuts down a shot coming in, and the strike carries on', () => {
    const sim = duel([fire, rattata], 4);
    const [charmander, striker] = sim.actors;
    charmander.intent.attack = true;
    sim.step(STEP);
    charmander.intent.attack = false;
    Object.assign(striker.intent, { attack: true, aimX: -1, aimY: 0 });
    const events = run(sim, 1, (all) => all.filter((e) => e.type === 'shotEnd').length >= 2);
    const cut = events.find((e) => e.type === 'shotEnd' && e.reason === 'cut');
    expect(cut).toMatchObject({ id: charmander.id, move: 'fire', by: striker.id, byMove: 'normal' });
    expect(cut.x).toBeGreaterThan(charmander.x + 0.5);
    expect(cut.x).toBeLessThan(striker.x - 0.5);
    expect(events.some((e) => e.type === 'hit')).toBe(false);
    expect(striker.hp).toBe(MAX_HP);
    expect(striker.cuts).toBe(1);
    // The strike went on to the end of its reach.
    expect(events.find((e) => e.type === 'shotEnd' && e.id === striker.id).reason).toBe('range');
  });

  it('stops two strikes that meet', () => {
    const sim = duel([rattata, machop], 2.2);
    const [a, b] = sim.actors;
    Object.assign(a.intent, { attack: true, aimX: 1, aimY: 0 });
    Object.assign(b.intent, { attack: true, aimX: -1, aimY: 0 });
    const events = run(sim, 0.5, (all) => all.filter((e) => e.type === 'shotEnd').length >= 2);
    const ends = events.filter((e) => e.type === 'shotEnd');
    expect(ends.map((e) => [e.id, e.reason, e.by])).toEqual([
      [a.id, 'clash', b.id],
      [b.id, 'clash', a.id],
    ]);
    expect(events.some((e) => e.type === 'hit')).toBe(false);
    expect(a.cuts + b.cuts).toBe(0);
  });
});

describe('evolving', () => {
  /** Actor 0 uses its move at actor 1 once; returns every event over the next `seconds`. */
  function strike(sim, seconds = 1) {
    const [a, b] = sim.actors;
    Object.assign(a.intent, { attack: true, aimX: b.x - a.x, aimY: b.y - a.y });
    return run(sim, seconds);
  }

  it('knows every species’ evolutions', () => {
    expect(EVOLUTION_COUNT).toBeGreaterThan(450);
    expect(evolutionsOf(1)).toEqual([2]);
    expect(evolutionsOf(2)).toEqual([3]);
    expect(evolutionsOf(3)).toEqual([]);
    expect(evolutionsOf(172)).toEqual([25]); // Pichu, then Pikachu
    expect(evolutionsOf(133)).toEqual([134, 135, 136, 196, 197, 470, 471, 700]);
    expect(evolutionsOf(0)).toEqual([]);
  });

  it('picks an evolution the match allows, and powers up without one', () => {
    expect(nextSpecies(4, createRng(1))).toBe(5);
    expect(nextSpecies(6, createRng(1))).toBe(0);
    expect(nextSpecies(133, createRng(1), (dex) => dex === 197)).toBe(197);
    expect(nextSpecies(4, createRng(1), () => false)).toBe(0);
    const picks = new Set(Array.from({ length: 40 }, (_, i) => nextSpecies(133, createRng(i))));
    expect(picks.size).toBeGreaterThan(4);
    for (const dex of picks) expect(evolutionsOf(133)).toContain(dex);
  });

  it('gains EXP only while in the match and not fully evolved', () => {
    const a = { alive: true, exp: 0, stage: 0 };
    expect(gainExp(a, EVOLVE_EXP[0] - 1)).toBe(false);
    expect(gainExp(a, 1)).toBe(true);
    expect(gainExp({ alive: false, exp: 0, stage: 0 }, 500)).toBe(false);
    const done = { alive: true, exp: 0, stage: MAX_STAGE };
    expect(gainExp(done, 500)).toBe(false);
    expect(done.exp).toBe(0);
    expect([powerOf(0), powerOf(1), powerOf(2), powerOf(9)]).toEqual([1, 1.15, 1.3, 1.3]);
  });

  it('evolves a partner whose EXP fills: the next species, 30% health back and harder moves', () => {
    const sim = duel([fire, grass]);
    const [charmander, bulbasaur] = sim.actors;
    charmander.exp = EVOLVE_EXP[0] - 1;
    charmander.hp = 50;
    const events = strike(sim);
    const hit = events.find((e) => e.type === 'hit');
    expect(hit.damage).toBe(15); // Ember on grass: super effective
    expect(bulbasaur.exp).toBe(hit.damage * EXP_TAKEN);
    const evolve = events.find((e) => e.type === 'evolve');
    expect(evolve).toMatchObject({ id: 0, from: 4, to: 5, stage: 1, heal: 30, move: 'fire' });
    expect(evolve.tick).toBe(hit.tick);
    expect(charmander).toMatchObject({ dex: 5, types: ['fire'], move: 'fire', stage: 1, power: 1.15, hp: 80 });
    expect(charmander.exp).toBe(EVOLVE_EXP[0] - 1 + hit.damage - EVOLVE_EXP[0]);
    // The next Ember hits 15% harder: 10 x 1.5 x 1.15.
    run(sim, 1.5);
    expect(strike(sim).find((e) => e.type === 'hit').damage).toBe(17);
  });

  it('keeps shots off an evolving partner, and its move waits', () => {
    const sim = duel([fire, grass]);
    const [, bulbasaur] = sim.actors;
    bulbasaur.evolveTime = EVOLVE_SECONDS;
    bulbasaur.intent.attack = true;
    const events = strike(sim, 0.8);
    expect(events.filter((e) => e.type === 'attack').map((e) => e.id)).toEqual([0]);
    expect(events.some((e) => e.type === 'hit' || e.type === 'dodge')).toBe(false);
    expect(bulbasaur.hp).toBe(MAX_HP);
  });

  it('powers up a partner with nothing to evolve into, and stops after two', () => {
    const charizard = partnerFor(6);
    const sim = duel([charizard, partnerFor(19)], 4, { canMegaTo: () => false });
    const [a] = sim.actors;
    a.exp = EVOLVE_EXP[0] - 1;
    expect(strike(sim).find((e) => e.type === 'evolve')).toMatchObject({ from: 6, to: 0, stage: 1 });
    expect(a).toMatchObject({ dex: 6, types: ['fire', 'flying'], stage: 1, power: 1.15 });
    run(sim, 1.5);
    a.exp = EVOLVE_EXP[1] - 1;
    expect(strike(sim).find((e) => e.type === 'evolve')).toMatchObject({ to: 0, stage: 2 });
    expect(a).toMatchObject({ stage: MAX_STAGE, power: 1.3, exp: 0 });
    run(sim, 1.5);
    expect(strike(sim).some((e) => e.type === 'evolve')).toBe(false);
    expect(a.exp).toBe(0);
  });

  it('takes a branch the match allows, with the move of its new type', () => {
    const sim = duel([partnerFor(133), partnerFor(19)], 2, { canEvolveTo: (dex) => dex === 134 });
    const [eevee] = sim.actors;
    expect(eevee.move).toBe('normal');
    eevee.exp = EVOLVE_EXP[0] - 1;
    expect(strike(sim).find((e) => e.type === 'evolve')).toMatchObject({ from: 133, to: 134, move: 'water' });
    expect(eevee).toMatchObject({ dex: 134, types: ['water'], move: 'water' });
  });
});

describe('Mega Evolution', () => {
  /** Actor 0 uses its move at actor 1 once; returns every event over the next `seconds`. */
  function strike(sim, seconds = 1) {
    const [a, b] = sim.actors;
    Object.assign(a.intent, { attack: true, aimX: b.x - a.x, aimY: b.y - a.y });
    return run(sim, seconds);
  }
  /** Actor `a` as if its partner had evolved twice. */
  function evolved(a) {
    a.stage = MAX_STAGE;
    a.power = powerOf(MAX_STAGE);
  }

  it('knows every Mega and Primal form, with its types', () => {
    expect(MEGA_COUNT).toBeGreaterThan(90);
    expect(megaFormsOf(6).map((m) => m.form)).toEqual(['mega-x', 'mega-y']);
    expect(megaTypes(6, 'mega-x')).toEqual(['fire', 'dragon']);
    expect(megaTypes(6, 'mega-y')).toEqual(['fire', 'flying']);
    expect(megaTypes(382, 'primal')).toEqual(['water']);
    expect(megaTypes(181, 'mega')).toEqual(['electric', 'dragon']);
    expect(megaFormsOf(19)).toEqual([]);
    expect(megaTypes(19, 'mega')).toBe(null);
    expect(pickMega(6, createRng(1), (dex, form) => form === 'mega-y')).toBe('mega-y');
    expect(pickMega(6, createRng(1), () => false)).toBe('');
    const picks = new Set(Array.from({ length: 20 }, (_, i) => pickMega(6, createRng(i))));
    expect([...picks].sort()).toEqual(['mega-x', 'mega-y']);
  });

  it('asks for Mega EXP only of a twice-evolved partner whose species has a Mega', () => {
    expect(expNeeded({ stage: 0, canMega: true })).toBe(EVOLVE_EXP[0]);
    expect(expNeeded({ stage: MAX_STAGE, canMega: true })).toBe(MEGA_EXP);
    expect(expNeeded({ stage: MAX_STAGE, canMega: false })).toBe(Infinity);
    expect(expNeeded({ stage: MAX_STAGE, canMega: true, megaReady: true })).toBe(Infinity);
    expect(expNeeded({ stage: MAX_STAGE, canMega: true, mega: 'mega' })).toBe(Infinity);
    const raticate = duel([partnerFor(20), partnerFor(19)]).actors[0];
    expect(raticate.canMega).toBe(false);
    expect(duel([partnerFor(6), partnerFor(19)]).actors[0].canMega).toBe(true);
    expect(duel([partnerFor(6), partnerFor(19)], 4, { canMegaTo: () => false }).actors[0].canMega).toBe(false);
  });

  it('readies the Mega when the EXP fills, and holds it until the trainer uses it', () => {
    const sim = duel([partnerFor(6), partnerFor(1)], 4, { canMegaTo: (dex, form) => form === 'mega-x' });
    const [charizard] = sim.actors;
    evolved(charizard);
    charizard.exp = MEGA_EXP - 1;
    const events = strike(sim);
    expect(events.find((e) => e.type === 'megaReady')).toMatchObject({ id: 0, dex: 6, form: 'mega-x' });
    expect(events.some((e) => e.type === 'mega')).toBe(false);
    expect(charizard).toMatchObject({ megaReady: true, megaForm: 'mega-x', mega: '', exp: MEGA_EXP });
    // Held: more hits earn nothing, and nothing happens until it is asked for.
    run(sim, 1);
    strike(sim);
    expect(charizard).toMatchObject({ megaReady: true, mega: '', exp: MEGA_EXP });
    charizard.hp = 40;
    charizard.intent.mega = true;
    const mega = run(sim, 0.1).find((e) => e.type === 'mega');
    expect(mega).toMatchObject({ id: 0, dex: 6, form: 'mega-x', heal: 50, move: 'fire' });
    expect(charizard).toMatchObject({ mega: 'mega-x', megaReady: false, types: ['fire', 'dragon'], move: 'fire', hp: 90, exp: 0 });
    expect(charizard.power).toBeCloseTo(1.3 * 1.25);
    expect(charizard.evolveTime).toBeGreaterThan(MEGA_SECONDS - 0.2);
    // Once a match.
    charizard.intent.mega = true;
    expect(run(sim, 2).some((e) => e.type === 'mega')).toBe(false);
  });

  it('ignores the ask without a Mega ready', () => {
    const sim = duel([partnerFor(6), partnerFor(1)]);
    sim.actors[0].intent.mega = true;
    expect(run(sim, 0.2).some((e) => e.type === 'mega')).toBe(false);
    expect(sim.actors[0].mega).toBe('');
  });

  it('hits harder with a Mega, and its trainer takes less', () => {
    const sim = duel([partnerFor(6), partnerFor(3)], 4, { canMegaTo: (dex, form) => form !== 'mega-y' });
    const [charizard, venusaur] = sim.actors;
    // Ember on Venusaur, super effective: 10 x 1.5.
    expect(strike(sim).find((e) => e.type === 'hit').damage).toBe(15);
    run(sim, 1);
    // Venusaur Mega Evolved: it takes 85% of that.
    Object.assign(venusaur, { stage: MAX_STAGE, megaReady: true, megaForm: 'mega' });
    venusaur.intent.mega = true;
    run(sim, MEGA_SECONDS + 0.1);
    expect(venusaur.mega).toBe('mega');
    expect(strike(sim).find((e) => e.type === 'hit').damage).toBe(13);
    run(sim, 1);
    // Charizard Mega Evolved too, at its second stage: 10 x 1.5 x 1.3 x 1.25 x 0.85.
    Object.assign(charizard, { stage: MAX_STAGE, megaReady: true, megaForm: 'mega-x' });
    charizard.intent.mega = true;
    run(sim, MEGA_SECONDS + 0.1);
    expect(strike(sim).find((e) => e.type === 'hit').damage).toBe(21);
  });
});

