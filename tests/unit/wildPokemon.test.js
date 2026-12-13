import { Scene } from 'three';
import { describe, expect, it } from 'vitest';
import { createRng } from '../../src/core/rng.js';
import { parseAnimations } from '../../src/engine/bedrock/animation.js';
import { createSpeciesCache } from '../../src/engine/pokemonModels.js';
import { clearPath, createWildPokemon, wildSpots } from '../../src/engine/wildPokemon.js';
import { TILE } from '../../src/world/tiles.js';

/** A 30x30 meadow ringed by water, with a wall of trees down x = 15 from y = 5 to y = 24. */
function meadow() {
  const size = 30;
  const tiles = new Uint8Array(size * size).fill(TILE.GRASS);
  for (let i = 0; i < size; i++) {
    for (const [x, y] of [[i, 0], [i, size - 1], [0, i], [size - 1, i]]) tiles[y * size + x] = TILE.WATER;
  }
  for (let y = 5; y < 25; y++) tiles[y * size + 15] = TILE.TREE;
  return { size, tiles };
}

const GEO = {
  'minecraft:geometry': [{ description: { texture_width: 16, texture_height: 16 }, bones: [{ name: 'body', pivot: [0, 0, 0], cubes: [{ origin: [-2, 0, -2], size: [4, 6, 4], uv: [0, 0] }] }] }],
};
const ANIMS = { animations: { 'animation.mon.ground_idle': { loop: true, animation_length: 1, bones: { body: { rotation: [0, 0, 0] } } } } };
const model = (id) => ({ id, meta: { mode: 'ground', idle: 'ground_idle' }, geo: GEO, animations: parseAnimations(ANIMS), image: { width: 16, height: 16 }, layers: [], hide: [] });

describe('wild Pokémon', () => {
  it('stroll only where the ground is open', () => {
    const map = meadow();
    expect(clearPath(map, 5.5, 10.5, 12.5, 10.5)).toBe(true);
    expect(clearPath(map, 12.5, 10.5, 18.5, 10.5)).toBe(false); // through the trees
    expect(clearPath(map, 12.5, 2.5, 18.5, 2.5)).toBe(true); // around them
    expect(clearPath(map, 2.5, 2.5, -1, 2.5)).toBe(false); // into the sea
  });

  it('live on open ground, spread apart', () => {
    const map = meadow();
    const spots = wildSpots(map, 12, createRng(3));
    expect(spots.length).toBeGreaterThan(6);
    for (const { x, y } of spots) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) expect(map.tiles[(Math.floor(y) + dy) * map.size + Math.floor(x) + dx]).not.toBe(TILE.TREE);
      }
    }
    for (const a of spots) for (const b of spots) if (a !== b) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(5);
    expect(wildSpots(map, 12, createRng(3))).toEqual(spots); // seeded
  });

  it('appear when their species arrives, wander, and run from trainers', () => {
    const scene = new Scene();
    const map = meadow();
    const actors = [{ x: 100, y: 100, alive: true }];
    const wild = createWildPokemon(scene, { map, actors, choices: ['oddish', 'oddish', 'zubat'], seed: 9, species: createSpeciesCache() });
    expect(wild.report).toEqual({ active: 0, species: 2 });
    wild.add(model('oddish'));
    expect(wild.report.active).toBe(2);
    const root = scene.getObjectByName('wild-oddish-0');
    const start = root.position.clone();
    for (let i = 0; i < 60 * 8; i++) wild.update(1 / 60);
    expect(root.position.distanceTo(start)).toBeGreaterThan(0.1); // it went for a stroll
    expect(clearPath(map, root.position.x, root.position.z, root.position.x, root.position.z)).toBe(true);

    // A trainer walks up to it: it runs.
    actors[0].x = root.position.x + 1;
    actors[0].y = root.position.z;
    const before = root.position.x;
    for (let i = 0; i < 30; i++) wild.update(1 / 60);
    expect(root.position.x).toBeLessThan(before - 0.5);
    wild.dispose();
    expect(scene.getObjectByName('wild-pokemon')).toBeUndefined();
  });
});
