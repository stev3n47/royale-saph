import { PerspectiveCamera, Scene } from 'three';
import { describe, expect, it } from 'vitest';
import { STEP } from '../../src/core/loop.js';
import { SHAPES, TYPE_LOOK, createBattleViews } from '../../src/engine/battleViews.js';
import { MARK_KINDS } from '../../src/engine/floorMarks.js';
import { MOVES, MOVE_INFO, SPECIALS, partnerFor } from '../../src/gameplay/moves.js';
import { createSim, drainEvents, stepSim } from '../../src/gameplay/sim.js';
import { TYPES } from '../../src/gameplay/types.js';
import { EVOLVE_EXP, MAX_STAGE, MEGA_EXP } from '../../src/gameplay/evolution.js';
import { catchText, evoLevel, evolveText, effectText, feedLine, noticeText, resultText } from '../../src/ui/hud.js';
import { generateMap, tileAt } from '../../src/world/mapGen.js';
import { isOutdoorTile } from '../../src/world/tiles.js';

const map = generateMap(1234);

/** Two trainers four tiles apart on open ground: Charmander (fire) left of Bulbasaur (grass), or those of `given`. */
function duel(given = null) {
  const sim = given ?? createSim({ map, seed: 1234, actorCount: 2, storm: { enabled: false }, partners: [partnerFor(4), partnerFor(1)] });
  for (let y = 10; y < map.size - 10; y++) {
    for (let x = 10; x < map.size - 16; x++) {
      let open = true;
      for (let dx = 0; dx < 6 && open; dx++) for (let dy = -1; dy <= 1 && open; dy++) open = isOutdoorTile(tileAt(map, x + dx, y + dy));
      if (!open) continue;
      sim.actors.forEach((a, i) => {
        a.x = a.px = x + 0.5 + i * 4;
        a.y = a.py = y + 0.5;
        sim.grid.updateDynamic(a.id, a.x, a.y, 0.3);
      });
      return sim;
    }
  }
  throw new Error('no open ground');
}

/** A battle view with recording stand-ins for the partners, trainers and effects it drives. */
function views(sim) {
  const calls = [];
  const record = (what) => (...args) => calls.push([what, ...args]);
  const camera = new PerspectiveCamera(40, 16 / 9, 0.1, 200);
  camera.position.set(sim.player.x, 12, sim.player.y + 12);
  camera.lookAt(sim.player.x, 0, sim.player.y);
  const scene = new Scene();
  const view = createBattleViews(scene, sim, {
    camera,
    partners: { positionOf: () => null, attack: record('partner.attack'), hurt: record('partner.hurt') },
    actors: { hurt: record('actor.hurt'), aim: record('actor.aim') },
    vfx: { play: (name) => (calls.push(['vfx', name]), true) },
  });
  return { scene, view, calls };
}

describe('battle views', () => {
  it('has a look for every type and a shape for every move', () => {
    for (const type of TYPES) {
      expect(TYPE_LOOK[type], type).toBeDefined();
      expect(TYPE_LOOK[type].core).toMatch(/^#[0-9a-f]{6}$/i);
      expect(TYPE_LOOK[type].glow).toMatch(/^#[0-9a-f]{6}$/i);
    }
    for (const [key, move] of Object.entries(MOVE_INFO)) expect(SHAPES[move.look], key).toBeTypeOf('number');
    expect(Object.keys(MOVE_INFO)).toHaveLength(Object.keys(MOVES).length + Object.keys(SPECIALS).length);
  });

  it('marks where a rain will land, tightening, then lands it with its effect', () => {
    // Pikachu's Thunder at Charmander.
    const sim = createSim({ map, seed: 1234, actorCount: 2, storm: { enabled: false }, partners: [partnerFor(25), partnerFor(4)] });
    duel(sim);
    const { view, calls } = views(sim);
    const rings = () => view.group.children.filter((c) => c.isMesh && c.geometry.type === 'RingGeometry' && c.visible);
    Object.assign(sim.player, { charge: 1 });
    sim.player.intent.special = true;
    stepSim(sim, STEP);
    view.handle(drainEvents(sim));
    view.update(STEP, 1);
    expect(calls).toContainEqual(['vfx', 'lightningStrike']); // where it comes down
    expect(calls.some((c) => c[0] === 'partner.attack')).toBe(true);
    expect(rings()).toHaveLength(SPECIALS.electric.strikes);
    const first = rings()[0].scale.x;
    for (let i = 0; i < 20; i++) {
      stepSim(sim, STEP);
      view.handle(drainEvents(sim));
      view.update(STEP, 1);
    }
    expect(rings()[0].scale.x).toBeLessThan(first);
    for (let i = 0; i < 120; i++) {
      stepSim(sim, STEP);
      view.handle(drainEvents(sim));
      view.update(STEP, 1);
    }
    expect(rings()).toHaveLength(0);
    expect(calls).toContainEqual(['vfx', 'zap']);
    expect(view.marks.marks.length).toBeGreaterThanOrEqual(SPECIALS.electric.strikes);
    view.dispose();
  });

  it('draws a fight: the partner lunges, the move flies, the hit lands on the right trainer', () => {
    const sim = duel();
    const { scene, view, calls } = views(sim);
    const [you, rival] = sim.actors;
    you.intent.attack = true;
    let hit = null;
    for (let t = 0; t < 90 && !hit; t++) {
      stepSim(sim, STEP);
      you.intent.attack = false;
      const events = drainEvents(sim);
      view.handle(events);
      view.update(STEP, 1);
      hit ??= events.find((e) => e.type === 'hit');
      if (t === 2) expect(view.count).toBeGreaterThan(0); // the move in flight, and its puff
    }
    expect(hit).toMatchObject({ id: rival.id, by: you.id, move: 'fire', effect: 'super' });
    const attack = calls.find((c) => c[0] === 'partner.attack');
    expect(attack.slice(1, 3)).toEqual([you.id, 1]); // straight at the rival, to the right
    expect(attack[4]).toBe(false); // Ember is a ranged move
    expect(calls).toContainEqual(['actor.aim', you.id, 1, 0]);
    expect(calls).toContainEqual(['vfx', 'hit:fire']);
    expect(calls).toContainEqual(['vfx', 'impact']); // super effective
    expect(calls).toContainEqual(['actor.hurt', rival.id]);
    expect(calls).toContainEqual(['partner.hurt', rival.id]);
    // Ember leaves a scorch at the rival's feet.
    expect(view.marks.marks).toHaveLength(1);
    expect(view.marks.marks[0]).toMatchObject({ kind: MARK_KINDS.scorch, strength: 1.5 });
    expect(Math.hypot(view.marks.marks[0].x - hit.x, view.marks.marks[0].y - hit.y)).toBeLessThan(0.05);
    view.dispose();
    expect(scene.children).toHaveLength(0);
  });

  it('rings the rival your move would aim at, and no one out of reach', () => {
    const sim = duel();
    const { view } = views(sim);
    const lock = view.group.children.find((c) => c.type === 'Group');
    view.update(STEP, 1);
    expect(lock.visible).toBe(true);
    expect(lock.position.x).toBeCloseTo(sim.actors[1].x);
    sim.actors[1].x = sim.actors[1].px = sim.actors[1].x + 40;
    view.update(STEP, 1);
    expect(lock.visible).toBe(false);
  });

  it('draws in whole texels', () => {
    const { view } = views(duel());
    const { material } = view.group.children.find((c) => c.isMesh && c.material.isShaderMaterial);
    expect(material.fragmentShader).toContain('#include <colorspace_fragment>');
    expect(material.fragmentShader).not.toContain('PIXEL');
  });
});

describe('battle HUD text', () => {
  it('says how effective a hit was', () => {
    expect(effectText('super')).toBe('Super effective!');
    expect(effectText('weak')).toBe('Not very effective…');
    expect(effectText('normal')).toBe('');
  });

  it('feeds knockouts with names escaped, and toasts yours', () => {
    const ko = { kind: 'eliminated', id: 4, name: '<Ivo>', place: 21, you: false, cause: 'battle', by: 2, byName: 'Sam', byYou: false };
    expect(feedLine(ko)).toBe('<span class="place">#21</span> <b>Sam</b> knocked out <b>&#60;Ivo&#62;</b>');
    expect(feedLine({ ...ko, by: 0, byName: 'Kai', byYou: true })).toContain('<b class="you">You</b> knocked out');
    expect(feedLine({ ...ko, id: 0, name: 'Kai', you: true })).toContain('<b>Sam</b> knocked out <b>you</b>');
    expect(noticeText({ ...ko, name: 'Ivo', byYou: true })).toBe('You knocked out Ivo!');
    expect(noticeText(ko)).toBe('');
  });

  it('says who knocked you out and counts your knockouts', () => {
    expect(resultText({ won: false, place: 9, of: 24, seconds: 200, kos: 1, cause: 'battle', byName: 'Tess' })).toEqual({
      kicker: 'Knocked out by Tess',
      title: '#9',
      detail: 'of 24 trainers · 1 KO · survived 3:20',
    });
    expect(resultText({ won: false, place: 3, of: 24, seconds: 61, kos: 0, cause: 'storm' }).kicker).toBe('Caught by the storm');
    expect(resultText({ won: false, place: 14, of: 24, seconds: 90, cause: 'wild', wildName: 'Gyarados' }).kicker).toBe('Knocked out by a wild Gyarados');
    expect(feedLine({ kind: 'eliminated', id: 4, name: 'Sam', place: 14, cause: 'wild', wildName: 'Gyarados', by: -1 })).toBe('<span class="place">#14</span> A wild <b>Gyarados</b> knocked out <b>Sam</b>');
    expect(feedLine({ kind: 'eliminated', id: 0, name: 'Kai', you: true, place: 14, cause: 'wild', wildName: null, by: -1 })).toContain('A wild <b>Pokémon</b> knocked out <b>you</b>');
    expect(resultText({ won: true, place: 1, of: 24, seconds: 400, kos: 5 }).detail).toBe('You outlasted 23 trainers in 6:40 · 5 KOs');
  });

  it('tells of your partner evolving or powering up, and fills the EVO meter', () => {
    expect(evolveText({ you: true, fromName: 'Bulbasaur', toName: 'Ivysaur' })).toEqual({
      during: 'What? Bulbasaur is evolving!',
      after: 'Bulbasaur evolved into Ivysaur!',
    });
    expect(evolveText({ you: true, fromName: 'Charizard', toName: null }).after).toBe('Charizard powered up!');
    expect(evolveText({ you: false, fromName: 'Eevee', toName: 'Umbreon' })).toBeNull();
    expect(evoLevel({ exp: EVOLVE_EXP[0] / 2, stage: 0 })).toEqual({ fill: 0.5, stage: 0, max: false, mega: null });
    expect(evoLevel({ exp: EVOLVE_EXP[1] * 2, stage: 1 }).fill).toBe(1);
    expect(evoLevel({ exp: 0, stage: MAX_STAGE })).toEqual({ fill: 1, stage: MAX_STAGE, max: true, mega: null });
  });

  it('charges the meter again toward a Mega Evolution, and tells of it', () => {
    expect(evoLevel({ exp: MEGA_EXP / 4, stage: MAX_STAGE, canMega: true })).toEqual({ fill: 0.25, stage: MAX_STAGE, max: true, mega: 'charging' });
    expect(evoLevel({ exp: MEGA_EXP, stage: MAX_STAGE, canMega: true, megaReady: true }).mega).toBe('ready');
    expect(evoLevel({ exp: 0, stage: MAX_STAGE, canMega: true, mega: 'mega-x' })).toEqual({ fill: 1, stage: MAX_STAGE, max: true, mega: 'done' });
    expect(evolveText({ you: true, kind: 'mega', fromName: 'Charizard', toName: 'Mega Charizard X' })).toEqual({
      during: 'Charizard is reacting to your Key Stone!',
      after: 'Charizard Mega Evolved into Mega Charizard X!',
    });
    expect(evolveText({ you: true, kind: 'mega', fromName: 'Venusaur', toName: null }).after).toBe('Venusaur Mega Evolved!');
    expect(noticeText({ kind: 'megaReady', form: 'mega' })).toBe('Mega Evolution is ready!');
    expect(noticeText({ kind: 'specialReady', move: 'special:electric', moveName: 'Thunder' })).toBe('Thunder is ready!');
    // Catching: the banner's words, and a toast when one breaks out of your ball.
    expect(catchText({ fromName: 'Bulbasaur', toName: 'Pidgey' })).toEqual({ during: 'Gotcha! Pidgey was caught!', after: 'Go, Pidgey! Bulbasaur is free.' });
    expect(catchText({ fromName: null, toName: null })).toEqual({ during: 'Gotcha! The Pokémon was caught!', after: 'Your new partner is out!' });
    expect(noticeText({ kind: 'breakOut', name: 'Pidgey', wobbles: 2 })).toBe('Oh no! Pidgey broke free!');
    expect(noticeText({ kind: 'wildFaint', name: 'Pidgey' })).toBe('The wild Pidgey fainted!');
    expect(noticeText({ kind: 'noCatch', reason: 'noWild' })).toBe('No wild Pokémon in reach. Get closer!');
    expect(noticeText({ kind: 'noCatch', reason: 'noBall' })).toBe('No Poké Balls! Look for them in houses');
    expect(noticeText({ kind: 'ballMiss', name: 'Pidgey' })).toBe('Your Poké Ball missed!');
    expect(noticeText({ kind: 'caught', you: true, toName: 'Pidgey' })).toBe('');
  });
});
