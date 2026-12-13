import { Scene, Texture } from 'three';
import { describe, expect, it } from 'vitest';
import { paintPixels, roofPixels, sandPixels, tileFbm, tileNoise, wallPixels } from '../../src/assets/gameTextures.js';
import { gamePropGeometries, grassClumpGeometry } from '../../src/world/gameProps.js';
import { buildWorld } from '../../src/world/mapBuild.js';
import { generateMap } from '../../src/world/mapGen.js';
import { PROP_MODELS } from '../../src/world/props.js';
import { TILE } from '../../src/world/tiles.js';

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

  it('paints roofs in the colour asked for, and warm, light sand', () => {
    const red = roofPixels('#d4473d').data;
    const blue = roofPixels('#3d6fc9').data;
    expect(red[0]).toBeGreaterThan(red[2]);
    expect(blue[2]).toBeGreaterThan(blue[0]);
    const sand = sandPixels().data;
    let r = 0;
    let b = 0;
    for (let i = 0; i < sand.length; i += 4) {
      r += sand[i];
      b += sand[i + 2];
    }
    expect(r / (sand.length / 4)).toBeGreaterThan(190);
    expect(r).toBeGreaterThan(b * 1.2);
  });
});

describe('the islands', () => {
  it('builds for a generated map in a bounded number of meshes, and disposes', () => {
    const map = generateMap(1234);
    const env = Object.fromEntries(['grass', 'path', 'sand', 'cliff', 'wall', 'roof_red', 'roof_blue'].map((key) => [key, { texture: new Texture() }]));
    const scene = new Scene();
    const world = buildWorld(scene, map, { style: 'game', env });
    for (const name of ['ground', 'shore', 'sea']) expect(world.group.getObjectByName(name)).toBeTruthy();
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

  it('builds the HD-2D island on the same terrain, with detailed houses, and disposes', () => {
    const map = generateMap(1234);
    const entry = (width, height) => ({ texture: new Texture(), width, height });
    const env = {
      grass: entry(128, 128),
      path: entry(128, 128),
      sand: entry(128, 128),
      cliff: entry(64, 64),
      water: entry(32, 32),
      wall: entry(32, 64),
      roof_red: entry(32, 32),
      roof_blue: entry(32, 32),
      tree: entry(32, 64),
      tall_grass: entry(32, 32),
    };
    const scene = new Scene();
    const world = buildWorld(scene, map, { style: 'hd2d', env });
    for (const name of ['ground', 'shore', 'sea']) expect(world.group.getObjectByName(name)).toBeTruthy();
    // Walls span the wall's height once (v 0 to 1), so a 64-texel wall is drawn at PPU; roofs repeat per tile.
    const shell = world.group.getObjectByName(`house-${map.rooms[0].id}`);
    const textured = shell.children.filter((m) => m.material.map).map((m) => m.material.map.repeat.toArray());
    expect(textured).toContainEqual([1, 1]);
    expect(shell.children.some((m) => m.material.vertexColors)).toBe(true); // posts, frames, windows
    let meshes = 0;
    world.group.traverse((object) => {
      if (object.isMesh) meshes++;
    });
    expect(meshes).toBeLessThan(40 + map.rooms.length * 5);
    world.update(2, { x: 0, z: 0 });
    world.dispose();
    expect(scene.children).not.toContain(world.group);
  });
});
