import { Scene } from 'three';
import { describe, expect, it, vi } from 'vitest';
import {
  COBBLEMON,
  MAX_REQUESTS,
  STARTER_MODELS,
  TRAINER_MODELS,
  bundleUrl,
  choosePokemon,
  cobblemonUrl,
  limitConcurrency,
  loadPartnerModels,
  openCobblemon,
} from '../../src/assets/cobblemon.js';
import { STARTERS } from '../../src/assets/library.js';
import { LOSE_SECONDS } from '../../src/engine/actorViews.js';
import { parseAnimations } from '../../src/engine/bedrock/animation.js';
import { FOLLOW_DISTANCE, PARTNER_MAX_PIXELS, createPartners } from '../../src/engine/partners.js';
import { createSpeciesCache, scaleFor } from '../../src/engine/pokemonModels.js';
import { createTrail } from '../../src/engine/trail.js';

const GEO = {
  format_version: '1.12.0',
  'minecraft:geometry': [{ description: { texture_width: 16, texture_height: 16 }, bones: [{ name: 'body', pivot: [0, 0, 0], cubes: [{ origin: [-2, 0, -2], size: [4, 4, 4], uv: [0, 0] }] }] }],
};
const ANIMS = {
  animations: {
    'animation.mon.ground_idle': { loop: true, animation_length: 1, bones: { body: { position: [0, 'math.sin(q.anim_time*360)', 0] } } },
    'animation.mon.ground_walk': { loop: true, animation_length: 1, bones: { body: { rotation: [10, 0, 0] } } },
    'animation.mon.blink': { animation_length: 0.2, bones: { body: { scale: [1, 0.9, 1] } } },
    'animation.mon.ride_ground_walk': { loop: true, bones: { body: { rotation: ['q.r.velocity_y', 0, 0] } } },
  },
};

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

const IMAGE = { width: 16, height: 16 };
const offline = () => Promise.reject(new Error('HTTP 404'));

/** Fetchers for openCobblemon() that serve GEO and ANIMS for every species, and fail for paths matching `fail`. */
function fakeLoad({ index = null, fail = /$^/ } = {}) {
  const requested = [];
  return {
    requested,
    load: {
      json: async (url) => {
        requested.push(url);
        if (url.endsWith('index.json')) return index ? index : offline();
        if (fail.test(url)) throw new Error('HTTP 429');
        return url.includes('.geo.json') ? GEO : ANIMS;
      },
      image: async (url) => {
        requested.push(url);
        if (fail.test(url)) throw new Error('HTTP 429');
        return IMAGE;
      },
    },
  };
}

describe('Cobblemon models', () => {
  it('has a model for every starter and every trainer body, read at a pinned commit', () => {
    expect(Object.keys(STARTER_MODELS).sort()).toEqual(STARTERS.map((s) => s.id).sort());
    expect(Object.keys(TRAINER_MODELS)).toEqual(['trainer', 'trainertall', 'trainershort', 'trainertiny', 'red']);
    expect(COBBLEMON.commit).toMatch(/^[0-9a-f]{40}$/);
    expect(cobblemonUrl('blockbench/pokemon/a b.png')).toBe(
      `https://gitlab.com/api/v4/projects/31589656/repository/files/blockbench%2Fpokemon%2Fa%20b.png/raw?ref=${COBBLEMON.commit}`,
    );
    expect(bundleUrl('index.json')).toBe('/cobblemon/index.json');
  });

  it('never has more than a few requests in flight', async () => {
    let running = 0;
    let most = 0;
    const slow = limitConcurrency(async (n) => {
      running++;
      most = Math.max(most, running);
      await new Promise((resolve) => setTimeout(resolve, 2));
      running--;
      return n * 2;
    }, MAX_REQUESTS);
    expect(await Promise.all([...Array(20).keys()].map(slow))).toEqual([...Array(20).keys()].map((n) => n * 2));
    expect(most).toBe(MAX_REQUESTS);
  });

  it('falls back to GitLab and the starters without a bundle', async () => {
    const { load, requested } = fakeLoad();
    const source = openCobblemon({ load });
    expect(source.info.source).toBe('loading');
    await source.ready;
    expect(source.info).toEqual({ source: 'gitlab', pokemon: 4, trainers: 5 });
    expect(source.roster().map((e) => e.id)).toEqual(Object.keys(STARTER_MODELS));
    const model = await source.species('bulbasaur');
    expect(requested).toContain(cobblemonUrl('blockbench/pokemon/gen1/0001_bulbasaur/bulbasaur_male.geo.json'));
    // Without the bundle's index, what the species can do is worked out from its files.
    expect(model.meta).toMatchObject({ mode: 'ground', idle: 'ground_idle', walk: 'ground_walk', blink: 'blink', height: 4 });
    expect(model.hide).toEqual(['vines']);
    expect(source.species('bulbasaur')).toBe(source.species('bulbasaur')); // one load per species
    await expect(source.species('mew')).rejects.toThrow('no model for mew');
  });

  it('uses the bundle when it is for the pinned commit', async () => {
    const entry = { id: 'mew', dex: 151, dir: 'blockbench/pokemon/gen1/0151_mew/', geo: 'mew.geo.json', animation: 'mew.animation.json', texture: 'mew.png', mode: 'air', height: 20, idle: 'air_idle' };
    const index = { commit: COBBLEMON.commit, pokemon: [entry], trainers: [{ id: 'trainer', geo: 'converted/npcs/trainer.geo.json', animation: 'converted/npcs/trainer.animation.json' }] };
    const { load, requested } = fakeLoad({ index });
    const source = openCobblemon({ load });
    await source.ready;
    expect(source.info).toEqual({ source: 'bundle', pokemon: 1, trainers: 1 });
    const model = await source.species('mew');
    expect(requested).toContain(bundleUrl('blockbench/pokemon/gen1/0151_mew/mew.geo.json'));
    expect(model.meta).toBe(entry); // the index already describes it
    const trainer = await source.trainer('trainer');
    expect(trainer.image).toBeNull(); // painted at run time
    expect(requested).toContain(bundleUrl('converted/npcs/trainer.geo.json'));

    const stale = fakeLoad({ index: { ...index, commit: '0'.repeat(40) } });
    const other = openCobblemon({ load: stale.load });
    await other.ready;
    expect(other.info.source).toBe('gitlab');
  });

  it('loads what it can, reports the rest and never rejects', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const source = openCobblemon({ load: fakeLoad({ fail: /squirtle/ }).load });
    const heard = [];
    const { report, done } = loadPartnerModels(source, ['bulbasaur', 'charmander', 'squirtle', 'bulbasaur'], { onModel: (m) => heard.push(m.id) });
    expect(report.status).toBe('loading');
    const { models } = await done;
    warn.mockRestore();
    expect(report).toMatchObject({ status: 'partial', loaded: 2, failed: ['squirtle'] });
    expect(heard.sort()).toEqual(['bulbasaur', 'charmander']);
    expect([...models.bulbasaur.animations.keys()]).toEqual(['ground_idle', 'ground_walk', 'blink']); // riding left out
    expect(report.skipped).toBe(0);
    expect(models.charmander.layers[0].frames).toHaveLength(4);
  });

  it('times each request from when it starts, not while it waits its turn', async () => {
    const { load } = fakeLoad();
    const slowly = (fn) => async (url) => (await new Promise((resolve) => setTimeout(resolve, 15)), fn(url));
    const source = openCobblemon({ load: { json: slowly(load.json), image: slowly(load.image) }, budgetMs: 40 });
    // 4 species of 3+ files, 4 at a time at 15 ms each: the last start long after 40 ms, yet none times out.
    const { report, done } = loadPartnerModels(source, Object.keys(STARTER_MODELS));
    await done;
    expect(report).toMatchObject({ status: 'ok', loaded: 4 });
    const hung = openCobblemon({ load: { json: () => new Promise(() => {}), image: load.image }, budgetMs: 20 });
    await hung.ready; // a bundle index that never comes is given up on
    expect(hung.info.source).toBe('gitlab');
    await expect(hung.species('pikachu')).rejects.toThrow('timed out');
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
    expect(empty.partnerChoices.every((id) => id in STARTER_MODELS)).toBe(true);
  });
});

describe('partners', () => {
  const META = { mode: 'ground', idle: 'ground_idle', walk: 'ground_walk', blink: 'blink' };
  const model = (id) => ({ id, meta: META, geo: GEO, animations: parseAnimations(ANIMS), image: IMAGE, layers: [], hide: [] });
  const actor = (id, x, y) => ({ id, x, y, px: x, py: y, facing: 'down', alive: true });

  function setup({ sendOut = 0 } = {}) {
    const scene = new Scene();
    const actors = [actor(0, 10, 10), actor(1, 20, 20)];
    const appeared = [];
    const thrown = [];
    const partners = createPartners(scene, {
      actors,
      choices: ['squirtle', 'pikachu'],
      species: createSpeciesCache(),
      onSendOut: (i) => (thrown.push(i), sendOut),
      onAppear: (x, y) => appeared.push([x, y]),
    });
    return { scene, actors, partners, appeared, thrown };
  }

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
    const species = createSpeciesCache();
    const kind = species.add(model('squirtle'));
    expect(kind.height).toBe(4);
    expect(scaleFor(kind, PARTNER_MAX_PIXELS)).toBe(1 / 32);
    expect(scaleFor({ height: PARTNER_MAX_PIXELS * 2 }, PARTNER_MAX_PIXELS)).toBe(1 / 64);
  });
});
