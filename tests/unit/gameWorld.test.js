import { Scene, Texture } from 'three';
import { describe, expect, it } from 'vitest';
import { foamPixels, paintPixels, roofPixels, tileFbm, tileNoise, wallPixels } from '../../src/assets/gameTextures.js';
import { buildBlendedGround } from '../../src/world/gameWorld.js';
import { gamePropGeometries, grassClumpGeometry } from '../../src/world/gameProps.js';
import { buildWorld } from '../../src/world/mapBuild.js';
import { generateMap } from '../../src/world/mapGen.js';
import { PROP_MODELS } from '../../src/world/props.js';
import { TILE } from '../../src/world/tiles.js';

/** A 4x4 island: grass, with a path down column 1 and water in the last row. */
function tinyMap() {
  const T = TILE;
  // prettier-ignore
  const tiles = Uint8Array.from([
    T.GRASS, T.PATH, T.GRASS, T.TALL_GRASS,
    T.GRASS, T.PATH, T.GRASS, T.TALL_GRASS,
    T.GRASS, T.PATH, T.GRASS, T.GRASS,
    T.WATER, T.WATER, T.WATER, T.WATER,
  ]);
  return { size: 4, tiles, seed: 1, buildings: [], trees: [] };
}

/** pathWeight of the ground vertex at world (x, z), or undefined if there is none. */
function weightAt(geometry, x, z) {
  const p = geometry.attributes.position;
  for (let i = 0; i < p.count; i++) if (p.getX(i) === x && p.getZ(i) === z) return geometry.attributes.pathWeight.getX(i);
  return undefined;
}

describe('game-style ground', () => {
  const ground = buildBlendedGround(tinyMap());

  it('is a half-tile grid over the land only', () => {
    const p = ground.attributes.position;
    const zs = new Set(Array.from({ length: p.count }, (_, i) => p.getZ(i)));
    expect(Math.max(...zs)).toBe(3); // the water row has no ground
    expect(ground.index.count).toBe(3 * 4 * 4 * 6); // 3 rows x 4 tiles, 4 quads each
  });

  it('weighs each vertex by the path around it, so the edge falls on the tile border', () => {
    expect(weightAt(ground, 1.5, 1.5)).toBe(1); // path tile centre
    expect(weightAt(ground, 0.5, 1.5)).toBe(0); // grass tile centre
    expect(weightAt(ground, 1, 1.5)).toBe(0.5); // edge between them
    expect(weightAt(ground, 1, 1)).toBe(0.5); // corner of two path and two grass tiles
    // At the coast, only land counts: the corner by the water sees one path and one grass tile.
    expect(weightAt(ground, 1, 3)).toBe(0.5);
  });

  it('darkens tall grass', () => {
    const p = ground.attributes.position;
    const colour = ground.attributes.color;
    const at = (x, z) => {
      for (let i = 0; i < p.count; i++) if (p.getX(i) === x && p.getZ(i) === z) return colour.getY(i);
    };
    expect(at(3.5, 0.5)).toBeLessThan(at(2.5, 2.5) * 0.9);
  });
});

describe('game-style plants and rocks', () => {
  it('has a smooth, vertex-coloured stand-in for every Polyfork model, at its size', () => {
    const geometries = gamePropGeometries();
    expect(Object.keys(geometries).sort()).toEqual(Object.keys(PROP_MODELS).sort());
    for (const [name, geometry] of Object.entries(geometries)) {
      const { min, max } = geometry.boundingBox;
      expect(min.y).toBeCloseTo(0);
      expect(max.y).toBeLessThanOrEqual(PROP_MODELS[name].height + 1e-6);
      expect(Math.max(max.x - min.x, max.z - min.z)).toBeLessThanOrEqual(PROP_MODELS[name].width + 1e-6);
      expect(Object.keys(geometry.attributes).sort()).toEqual(['color', 'normal', 'position']);
    }
    expect(gamePropGeometries()).toBe(geometries); // built once
  });

  it('makes clumps of tall grass rooted at the ground, two-sided, dark at the root', () => {
    const clump = grassClumpGeometry({ blades: 10 });
    const p = clump.attributes.position;
    const ys = Array.from({ length: p.count }, (_, i) => p.getY(i));
    expect(Math.min(...ys)).toBe(0);
    expect(Math.max(...ys)).toBeLessThan(0.7);
    expect(clump.index.count).toBe(10 * 4 * 12); // 4 rows a blade, both windings
    const colour = clump.attributes.color;
    const root = ys.indexOf(0);
    const tip = ys.indexOf(Math.max(...ys));
    expect(colour.getY(tip)).toBeGreaterThan(colour.getY(root) * 2);
  });
});

describe('game-style textures', () => {
  it('tiles: noise wraps around at the edges', () => {
    const noise = tileNoise(8, 'seed');
    const fbm = tileFbm('seed', 3, 3);
    for (const v of [0, 0.3, 0.71]) {
      expect(noise(0, v)).toBeCloseTo(noise(1, v));
      expect(fbm(v, 0)).toBeCloseTo(fbm(v, 1));
    }
  });

  it('paints RGBA pixels without a DOM', () => {
    const pixels = paintPixels(4, 2, (u, v) => [u * 255, v * 255, 300, -5]);
    expect(pixels.data.length).toBe(4 * 2 * 4);
    expect(Array.from(pixels.data.slice(4, 8))).toEqual([64, 0, 255, 0]);
  });

  it('paints walls with a stone footing at the bottom and a beam under the eaves', () => {
    const wall = wallPixels();
    const row = (y) => Array.from(wall.data.slice(y * wall.width * 4, y * wall.width * 4 + 3));
    const plaster = row(wall.height / 2);
    const beam = row(2);
    const footing = row(wall.height - 4);
    expect(plaster[0]).toBeGreaterThan(200); // cream
    expect(beam[0]).toBeLessThan(160); // wood
    expect(Math.abs(footing[0] - footing[2])).toBeLessThan(30); // grey stone
  });

  it('paints roofs in the colour asked for, and surf that fades out', () => {
    const red = roofPixels('#d4473d').data;
    const blue = roofPixels('#3d6fc9').data;
    expect(red[0]).toBeGreaterThan(red[2]);
    expect(blue[2]).toBeGreaterThan(blue[0]);
    const foam = foamPixels();
    const alpha = (y) => foam.data[(y * foam.width + 5) * 4 + 3];
    expect(alpha(0)).toBeGreaterThan(100);
    expect(alpha(foam.height - 1)).toBe(0);
  });
});

describe('the game-style island', () => {
  it('builds for a generated map in a bounded number of meshes, and disposes', () => {
    const map = generateMap(1234);
    const env = Object.fromEntries(['grass', 'path', 'cliff', 'water', 'foam', 'wall', 'roof_red', 'roof_blue'].map((key) => [key, { texture: new Texture() }]));
    const scene = new Scene();
    const world = buildWorld(scene, map, { style: 'game', env });
    let meshes = 0;
    world.group.traverse((object) => {
      if (object.isMesh) meshes++;
    });
    expect(meshes).toBeGreaterThan(8);
    // Ground, shore, water, houses, grass and flowers, plus the forest: a mesh per model per chunk, as HD-2D.
    // Each house you can enter adds its own shell (walls, roof, trim) and its room, shown only when open.
    expect(meshes).toBeLessThan(100 + map.rooms.length * 4);
    expect(world.group.getObjectByName('rooms').children.filter((o) => o.visible)).toHaveLength(1); // the doormats
    expect(world.group.getObjectByName('tall-grass').count).toBe(map.tiles.filter((t) => t === TILE.TALL_GRASS).length);
    world.update(2);
    world.dispose();
    expect(scene.children).not.toContain(world.group);
  });
});
