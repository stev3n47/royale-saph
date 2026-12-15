import { Group, Scene } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { STARTERS } from '../../src/assets/library.js';
import { limitConcurrency, withTimeout } from '../../src/assets/remote.js';
import { choosePokemon, loadPartnerModels } from '../../src/assets/roster.js';
import { LOSE_SECONDS } from '../../src/engine/actorViews.js';
import { FOLLOW_DISTANCE, PARTNER_MAX_PIXELS, createPartners } from '../../src/engine/partners.js';
import { EVOLVE_SECONDS, MEGA_SECONDS } from '../../src/gameplay/evolution.js';
import { createSpeciesCache, scaleFor } from '../../src/engine/species.js';
import { createTrail } from '../../src/engine/trail.js';

describe('trail', () => {
  it('finds the point a distance back along an L-shaped path', () => {
    const trail = createTrail();
    trail.reset(0, 0);
    for (let x = 0.1; x <= 2.001; x += 0.1) trail.push(x, 0);
    for (let y = 0.1; y <= 1.001; y += 0.1) trail.push(2, y);
    const [x, y] = trail.behind(1.5);
    expect(x).toBeCloseTo(1.5);
    expect(y).toBeCloseTo(0);
  });

  it('stops at the oldest point and forgets the oldest past its capacity', () => {
    const trail = createTrail(4, 0.5);
    trail.reset(0, 0);
    for (let x = 1; x <= 10; x++) trail.push(x, 0);
    expect(trail.length).toBe(4);
    expect(trail.behind(100)).toEqual([7, 0]);
    trail.push(10.1, 0); // too close to the last breadcrumb to add one
    expect(trail.length).toBe(4);
    expect(trail.behind(0)).toEqual([10.1, 0]);
  });
});

/** A loaded model as openSpriteCollab().species() gives it, over fake images. */
const sheet = (name, w, h, durations) => ({ name, file: name, frameWidth: w, frameHeight: h, durations, rows: 8, hitFrame: null, image: { width: w * durations.length, height: h * 8 } });
const spriteModel = (id, height = 21) => ({
  id,
  dex: 1,
  name: id,
  credit: { sprite: 'CHUNSOFT', portrait: 'CHUNSOFT' },
  sheets: { idle: sheet('Idle', 32, 40, [40, 2]), walk: sheet('Walk', 40, 40, [6, 6, 6, 6]), melee: null, ranged: null, hurt: null, faint: null },
  body: { foot: 7, height },
  skipped: [],
});

/** A source as openSpritePokemon() gives it, serving every id but those matching `fail`. */
function fakeSource({ fail = /$^/, delay = 0 } = {}) {
  return {
    roster: () => STARTERS.map(({ id }) => ({ id })),
    species: async (id) => {
      if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
      if (fail.test(id)) throw new Error('HTTP 429');
      return spriteModel(id);
    },
  };
}

describe('Pokémon roster', () => {
  it('never has more than a few requests in flight', async () => {
    let running = 0;
    let most = 0;
    const slow = limitConcurrency(async (n) => {
      running++;
      most = Math.max(most, running);
      await new Promise((resolve) => setTimeout(resolve, 2));
      running--;
      return n * 2;
    }, 4);
    expect(await Promise.all([...Array(20).keys()].map(slow))).toEqual([...Array(20).keys()].map((n) => n * 2));
    expect(most).toBe(4);
  });

  it('gives up on a request that never answers', async () => {
    await expect(withTimeout(new Promise(() => {}), 10)).rejects.toThrow('timed out after 10 ms');
    expect(await withTimeout(Promise.resolve(3), 10)).toBe(3);
  });

  it('loads what it can, reports the rest and never rejects', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const heard = [];
    const { report, done } = loadPartnerModels(fakeSource({ fail: /squirtle/, delay: 1 }), ['bulbasaur', 'charmander', 'squirtle', 'bulbasaur'], {
      onModel: (m) => heard.push(m.id),
    });
    expect(report.status).toBe('loading');
    const { models } = await done;
    warn.mockRestore();
    expect(report).toMatchObject({ status: 'partial', loaded: 2, failed: ['squirtle'], skipped: 0 });
    expect(heard.sort()).toEqual(['bulbasaur', 'charmander']);
    expect(Object.keys(models).sort()).toEqual(['bulbasaur', 'charmander']);
    const none = await loadPartnerModels(fakeSource({ fail: /./ }), ['pikachu']).done;
    expect(none.report.status).toBe('failed');
  });

  it('chooses the same Pokémon for the same seed: the starter, partners and distinct wild ones', () => {
    const roster = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => ({ id }));
    const pick = (seed) => choosePokemon(roster, { seed, count: 5, starterId: 'charmander', wild: 4 });
    const { partnerChoices, wildChoices } = pick(7);
    expect(pick(7)).toEqual({ partnerChoices, wildChoices });
    expect(partnerChoices[0]).toBe('charmander');
    expect(partnerChoices.slice(1).every((id) => roster.some((e) => e.id === id))).toBe(true);
    expect(new Set(wildChoices).size).toBe(4);
    // A short roster repeats; an empty one gives starters to partners and no wild Pokémon.
    expect(choosePokemon(roster.slice(0, 2), { seed: 1, count: 1, wild: 5 }).wildChoices).toHaveLength(5);
    const empty = choosePokemon([], { seed: 1, count: 3, wild: 5 });
    expect(empty.wildChoices).toEqual([]);
    expect(empty.partnerChoices.every((id) => STARTERS.some((s) => s.id === id))).toBe(true);
  });
});

/**
 * A stand-in species that turns its root to the heading it is given, as a model with a front would, so the
 * partners' path following can be read off the scene.
 */
const turningSpecies = (model) => ({
  id: model.id,
  height: model.body.height,
  update() {},
  dispose() {},
  view({ yaw = 0 } = {}) {
    const root = new Group();
    root.rotation.y = yaw;
    const noop = () => {};
    return {
      root,
      height: 1,
      cry: noop,
      faint: noop,
      attack: noop,
      hurt: noop,
      // How white it is held, for the evolution tests.
      glow(level) {
        root.userData.glow = level;
      },
      update: (dt, { heading } = {}) => {
        if (heading !== undefined) root.rotation.y = heading;
      },
      dispose: noop,
    };
  },
});

describe('partners', () => {
  const model = (id) => spriteModel(id, 4);
  const actor = (id, x, y) => ({ id, x, y, px: x, py: y, facing: 'down', alive: true });

  function setup({ sendOut = 0, revealLead = 0 } = {}) {
    const scene = new Scene();
    const actors = [actor(0, 10, 10), actor(1, 20, 20)];
    const appeared = [];
    const thrown = [];
    const evolved = [];
    const partners = createPartners(scene, {
      actors,
      choices: ['squirtle', 'pikachu'],
      species: createSpeciesCache({ build: turningSpecies }),
      onSendOut: (i) => (thrown.push(i), sendOut),
      onAppear: (x, y) => appeared.push([x, y]),
      onEvolved: (i, x, y, changed, mega) => evolved.push({ i, changed, at: time, ...(mega ? { mega } : {}) }),
      revealLead,
    });
    // Seconds of updates so far, so tests can tell when things happened.
    let time = 0;
    const step = (seconds, dt = 1 / 60) => {
      for (let t = 0; t < seconds - 1e-9; t += dt) {
        time += dt;
        partners.update(1, dt);
      }
    };
    return { scene, actors, partners, appeared, thrown, evolved, step };
  }

  /** The roots in the scene named for actor i's partner: one, except while an evolution swaps two. */
  const rootsOf = (scene, i) => {
    const out = [];
    scene.traverse((o) => o.name === `partner-${i}` && out.push(o));
    return out;
  };

  it('come out behind their trainers once their species arrives and the ball is thrown', () => {
    const { scene, partners, appeared, thrown } = setup({ sendOut: 0.5 });
    partners.update(1, 1 / 60);
    partners.add(model('squirtle'));
    expect(thrown).toEqual([0]); // no pikachu model yet
    partners.update(1, 0.4);
    expect(partners.report.active).toBe(0); // the ball is still in the air
    partners.update(1, 0.2);
    expect(partners.report.active).toBe(1);
    const root = scene.getObjectByName('partner-0');
    // The trainer faces down (+y), so the partner starts above it, facing down too.
    expect(root.position.x).toBeCloseTo(10);
    expect(root.position.z).toBeCloseTo(10 - FOLLOW_DISTANCE);
    expect(Math.cos(root.rotation.y)).toBeCloseTo(-1);
    expect(appeared).toEqual([[root.position.x, root.position.z]]);
    partners.add(model('squirtle')); // again: nothing new
    expect(thrown).toEqual([0]);
  });

  it('walk the trainer’s path at a distance and stand still when it stops', () => {
    const { scene, actors, partners } = setup();
    partners.add(model('squirtle'));
    partners.update(1, 0);
    const trainer = actors[0];
    for (let i = 0; i < 60; i++) {
      trainer.px = trainer.x;
      trainer.x += 0.07; // walking east
      partners.update(1, 1 / 60);
    }
    const root = scene.getObjectByName('partner-0');
    expect(Math.hypot(root.position.x - trainer.x, root.position.z - trainer.y)).toBeCloseTo(FOLLOW_DISTANCE, 1);
    expect(root.position.z).toBeCloseTo(10); // on the path, not cutting the corner
    expect(Math.sin(root.rotation.y)).toBeCloseTo(-1, 1); // its -z front turned east
    const settled = root.position.clone();
    for (let i = 0; i < 30; i++) partners.update(1, 1 / 60);
    expect(root.position.distanceTo(settled)).toBe(0);
  });

  it('leave with a trainer that is out, and clean up', () => {
    const { scene, actors, partners } = setup();
    partners.add(model('squirtle'));
    partners.update(1, 0);
    actors[0].alive = false;
    partners.update(1, 1 / 60);
    expect(scene.getObjectByName('partner-0').visible).toBe(true); // fainting beside its trainer
    partners.update(1, LOSE_SECONDS);
    expect(scene.getObjectByName('partner-0').visible).toBe(false);
    partners.dispose();
    expect(scene.getObjectByName('partners')).toBeUndefined();
  });

  it('draw big species smaller', () => {
    const species = createSpeciesCache(); // sprite species, by default
    const kind = species.add(model('squirtle'));
    expect(kind.height).toBe(4);
    expect(kind.view().root.children[0].name).toBe('squirtle');
    expect(scaleFor(kind, PARTNER_MAX_PIXELS)).toBe(1 / 32);
    expect(scaleFor({ height: PARTNER_MAX_PIXELS * 2 }, PARTNER_MAX_PIXELS)).toBe(1 / 64);
  });

  it('evolve as in the games: white, the shapes swapping, then the new one as the white fades', () => {
    const { scene, partners, evolved, step } = setup({ revealLead: 0.2 });
    partners.add(model('squirtle'));
    partners.add(model('wartortle'));
    step(0.1);
    expect(partners.shownAs(0)).toBe('squirtle');
    partners.evolve(0, 'wartortle');
    expect(partners.evolving(0)).toBe(true);
    step(0.3);
    const [old, next] = rootsOf(scene, 0);
    expect(old.userData.glow).toBe(1);
    expect(next.userData.glow).toBe(1);
    // Over the evolution each shape shows in turn.
    const seen = new Set();
    for (let t = 0; t < 0.4; t += 1 / 60) {
      step(1 / 60);
      seen.add(old.visible ? 'old' : next.visible ? 'new' : 'none');
    }
    expect([...seen].sort()).toEqual(['new', 'old']);
    expect(evolved).toEqual([]);
    step(EVOLVE_SECONDS - 0.2 - 0.7);
    // The effect starts a little before the new form shows, so its flash lands on it.
    expect(evolved).toEqual([{ i: 0, changed: true, at: expect.closeTo(0.1 + EVOLVE_SECONDS - 0.2, 5) }]);
    expect(partners.shownAs(0)).toBe('squirtle');
    step(0.25);
    expect(partners.shownAs(0)).toBe('wartortle');
    expect(rootsOf(scene, 0)).toEqual([next]);
    expect(next.visible).toBe(true);
    step(1);
    expect(next.userData.glow).toBe(0);
    expect(partners.evolving(0)).toBe(false);
  });

  it('wait a moment for a species still loading, and power up in place without one', () => {
    const { scene, partners, evolved, step } = setup();
    partners.add(model('squirtle'));
    partners.add(model('pikachu'));
    step(0.1);
    partners.evolve(0, 'wartortle');
    partners.evolve(1, null);
    step(EVOLVE_SECONDS + 0.1);
    expect(evolved.map((e) => [e.i, e.changed])).toEqual([[1, false]]); // the power-up shows on time
    expect(partners.shownAs(0)).toBe('squirtle'); // still white, waiting
    partners.add(model('wartortle'));
    step(0.1);
    expect(partners.shownAs(0)).toBe('wartortle');
    expect(rootsOf(scene, 0)).toHaveLength(1);
    expect(evolved.map((e) => [e.i, e.changed])).toEqual([[1, false], [0, true]]);
  });

  it('Mega Evolve the same way, a little longer, into the Mega form', () => {
    const { partners, evolved, step } = setup();
    partners.add(model('squirtle'));
    partners.add(model('blastoise-mega'));
    step(0.1);
    partners.evolve(0, 'blastoise-mega', { mega: true });
    step(EVOLVE_SECONDS + 0.05);
    expect(evolved).toEqual([]); // an evolution would have shown by now
    step(MEGA_SECONDS - EVOLVE_SECONDS);
    expect(evolved).toEqual([{ i: 0, changed: true, mega: true, at: expect.closeTo(0.1 + MEGA_SECONDS, 1) }]);
    expect(partners.shownAs(0)).toBe('blastoise-mega');
  });

  it('come out as the new species if their trainer evolved before they were out', () => {
    const { partners, step } = setup();
    partners.evolve(0, 'wartortle');
    partners.add(model('squirtle')); // the old species: not what it is now
    step(0.1);
    expect(partners.report.active).toBe(0);
    partners.add(model('wartortle'));
    step(0.1);
    expect(partners.shownAs(0)).toBe('wartortle');
  });
});
