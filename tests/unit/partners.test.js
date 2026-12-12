import { Scene } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { COBBLEMON, MAX_REQUESTS, PARTNER_MODELS, cobblemonUrl, limitConcurrency, loadPartnerModels } from '../../src/assets/cobblemon.js';
import { STARTERS } from '../../src/assets/library.js';
import { createRng } from '../../src/core/rng.js';
import { FOLLOW_DISTANCE, createPartners } from '../../src/engine/partners.js';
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

describe('Cobblemon models', () => {
  it('has a model for every starter, read at a pinned commit', () => {
    expect(Object.keys(PARTNER_MODELS).sort()).toEqual(STARTERS.map((s) => s.id).sort());
    expect(COBBLEMON.commit).toMatch(/^[0-9a-f]{40}$/);
    expect(cobblemonUrl('blockbench/pokemon/a b.png')).toBe(
      `https://gitlab.com/api/v4/projects/31589656/repository/files/blockbench%2Fpokemon%2Fa%20b.png/raw?ref=${COBBLEMON.commit}`,
    );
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

  it('loads what it can, reports the rest and never rejects', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const load = {
      url: (path) => path,
      json: async (path) => {
        if (path.includes('squirtle')) throw new Error('HTTP 429');
        return path.endsWith('.geo.json') ? GEO : ANIMS;
      },
      image: async () => ({ width: 16, height: 16 }),
    };
    const { report, done } = loadPartnerModels({ species: ['bulbasaur', 'charmander', 'squirtle'], load });
    expect(report.status).toBe('loading');
    const { models } = await done;
    warn.mockRestore();
    expect(report).toMatchObject({ status: 'partial', loaded: 2, failed: ['squirtle'] });
    expect(Object.keys(models).sort()).toEqual(['bulbasaur', 'charmander']);
    expect([...models.bulbasaur.animations.keys()]).toContain('ground_walk');
    expect(models.bulbasaur.hide).toEqual(['vines']);
    expect(models.charmander.layers[0].frames).toHaveLength(4);
  });
});

describe('partners', () => {
  const model = { geo: GEO, animations: null, image: { width: 16, height: 16 }, layers: [], hide: [] };
  const actor = (id, x, y) => ({ id, x, y, px: x, py: y, facing: 'down', alive: true });

  async function setup() {
    const { parseAnimations } = await import('../../src/engine/bedrock/animation.js');
    const scene = new Scene();
    const actors = [actor(0, 10, 10), actor(1, 20, 20)];
    const appeared = [];
    const partners = createPartners(scene, {
      actors,
      choices: ['squirtle', 'pikachu'],
      rng: createRng(1),
      onAppear: (x, y) => appeared.push([x, y]),
    });
    return { scene, actors, partners, appeared, models: { squirtle: { ...model, animations: parseAnimations(ANIMS) } } };
  }

  it('appear behind their trainers once their species arrives', async () => {
    const { scene, partners, appeared, models } = await setup();
    partners.update(1, 1 / 60);
    expect(partners.report.active).toBe(0);
    partners.add(models);
    expect(partners.report.active).toBe(1); // no pikachu model yet
    const root = scene.getObjectByName('partner-0');
    // The trainer faces down (+y), so the partner starts above it, facing down too.
    expect(root.position.x).toBeCloseTo(10);
    expect(root.position.z).toBeCloseTo(10 - FOLLOW_DISTANCE);
    expect(Math.cos(root.rotation.y)).toBeCloseTo(-1);
    expect(appeared).toEqual([[root.position.x, root.position.z]]);
  });

  it('walk the trainer’s path at a distance and stand still when it stops', async () => {
    const { scene, actors, partners, models } = await setup();
    partners.add(models);
    const trainer = actors[0];
    for (let i = 0; i < 60; i++) {
      trainer.px = trainer.x;
      trainer.x += 0.07; // walking east
      partners.update(1, 1 / 60);
    }
    const root = scene.getObjectByName('partner-0');
    expect(Math.hypot(root.position.x - trainer.x, root.position.z - trainer.y)).toBeCloseTo(FOLLOW_DISTANCE, 1);
    expect(root.position.z).toBeCloseTo(10); // on the path, not cutting the corner
    expect(Math.sin(root.rotation.y)).toBeCloseTo(-1); // its -z front turned east
    const settled = root.position.clone();
    for (let i = 0; i < 30; i++) partners.update(1, 1 / 60);
    expect(root.position.distanceTo(settled)).toBe(0);
  });

  it('hide with a trainer that is out, and clean up', async () => {
    const { scene, actors, partners, models } = await setup();
    partners.add(models);
    actors[0].alive = false;
    partners.update(1, 1 / 60);
    expect(scene.getObjectByName('partner-0').visible).toBe(false);
    partners.dispose();
    expect(scene.getObjectByName('partners')).toBeUndefined();
  });
});
