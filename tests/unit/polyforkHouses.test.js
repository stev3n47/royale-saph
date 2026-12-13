import { BoxGeometry, BufferAttribute, Color, Group, Mesh, MeshBasicMaterial, Scene, Texture } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { createRng } from '../../src/core/rng.js';
import { buildWorld } from '../../src/world/mapBuild.js';
import { generateMap } from '../../src/world/mapGen.js';
import { HOUSE_MODELS, ROOF_PAINT, buildPolyforkHouses, fitHouse, loadHouseModels, paintRoof, placeHouses, prepareHouse } from '../../src/world/polyforkHouses.js';
import { POLYFORK_CDN } from '../../src/world/props.js';

const SPEC = { roof: ['#9a3b32'], palette: ['#e8dcc0', '#3c4550'] };

/** A box in one colour (linear, as glTF vertex colours are), scaled by `tone`. */
function part(hex, [w, h, d], [x, y, z], tone = 1) {
  const geometry = new BoxGeometry(w, h, d).toNonIndexed();
  const c = new Color(hex).multiplyScalar(tone);
  const colours = new Float32Array(geometry.attributes.position.count * 3);
  for (let i = 0; i < colours.length; i += 3) colours.set([c.r, c.g, c.b], i);
  geometry.setAttribute('color', new BufferAttribute(colours, 3));
  const mesh = new Mesh(geometry, new MeshBasicMaterial());
  mesh.position.set(x, y, z);
  return mesh;
}

/** A house like a Polyfork GLB: 8 m x 6 m x 8 m, plaster walls, a window, and a roof in two tones. */
function fakeHouse() {
  const root = new Group();
  root.add(part('#e8dcc0', [8, 4, 8], [0, 2, 0]));
  root.add(part('#3c4550', [1, 1, 0.1], [2, 2, 4.05]));
  root.add(part('#9a3b32', [8, 1, 4], [0, 4.5, -2]));
  root.add(part('#9a3b32', [8, 1, 4], [0, 5.5, 2], 0.8));
  return root;
}

const colours = (geometry) => {
  const c = geometry.attributes.color;
  return new Set(Array.from({ length: c.count }, (_, i) => [c.getX(i), c.getY(i), c.getZ(i)].map((v) => v.toFixed(3)).join()));
};
const rgb = (hex, k = 1) => new Color(hex).multiplyScalar(k).toArray().map((v) => v.toFixed(3)).join();

describe('Polyfork house models', () => {
  it('lists models with their roof colours apart from the rest of their palette', () => {
    const ids = Object.values(HOUSE_MODELS).map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const model of Object.values(HOUSE_MODELS)) {
      expect(model.roof.length).toBeGreaterThan(0);
      for (const hex of model.roof) expect(model.palette).not.toContain(hex);
    }
  });

  it('repaints the roof, keeping its tones, and leaves walls and windows alone', () => {
    const geometry = fakeHouse().children.map((m) => m.geometry.clone().translate(m.position.x, m.position.y, m.position.z));
    const merged = geometry.reduce((a, b) => {
      const out = a.clone();
      for (const name of ['position', 'normal', 'color']) {
        const arr = new Float32Array(a.attributes[name].array.length + b.attributes[name].array.length);
        arr.set(a.attributes[name].array);
        arr.set(b.attributes[name].array, a.attributes[name].array.length);
        out.setAttribute(name, new BufferAttribute(arr, a.attributes[name].itemSize));
      }
      return out;
    });
    for (const name of Object.keys(merged.attributes)) if (!['position', 'normal', 'color'].includes(name)) merged.deleteAttribute(name);
    const before = colours(merged);
    const blue = paintRoof(merged, SPEC, ROOF_PAINT.blue);
    expect(colours(merged)).toEqual(before); // the source is untouched
    expect([...colours(blue)].sort()).toEqual([rgb('#e8dcc0'), rgb('#3c4550'), rgb(ROOF_PAINT.blue), rgb(ROOF_PAINT.blue, 0.8)].sort());
  });

  it('prepares a model at its own size, once per roof colour', () => {
    const house = prepareHouse(fakeHouse(), SPEC);
    expect(house.size.map((v) => +v.toFixed(3))).toEqual([8, 6, 8.1]); // the window stands out 0.1 m
    expect(colours(house.red)).toContain(rgb(ROOF_PAINT.red));
    expect(colours(house.blue)).toContain(rgb(ROOF_PAINT.blue));
    expect(colours(house.red)).not.toContain(rgb('#9a3b32'));
    expect(prepareHouse(new Group(), SPEC)).toBeNull();
  });
});

describe('fitting houses to plots', () => {
  it('scales a model to touch its plot and stretches it a little to fill the rest', () => {
    const exact = fitHouse([8, 7, 8], 4, 4);
    expect(exact.scale).toEqual([0.5, 0.5, 0.5]);
    expect(exact.score).toBeCloseTo(0);
    const wide = fitHouse([8, 7, 8], 4.4, 4);
    expect(wide.scale[0]).toBeCloseTo(0.55);
    expect(wide.scale[2]).toBeCloseTo(0.5);
    // Never more than the plot, however far off the shape is.
    const long = fitHouse([4, 7, 8], 5, 4);
    expect(long.scale[0] * 4).toBeLessThanOrEqual(5 + 1e-9);
    expect(long.scale[2] * 8).toBeLessThanOrEqual(4 + 1e-9);
    expect(long.score).toBeGreaterThan(wide.score);
  });

  it('prefers models that keep doors about a trainer tall and roofs low', () => {
    expect(fitHouse([8, 7, 8], 3, 3).score).toBeGreaterThan(fitHouse([6, 5, 6], 3, 3).score);
    expect(fitHouse([8, 12, 8], 4, 4).score).toBeGreaterThan(fitHouse([8, 7, 8], 4, 4).score);
  });

  it('picks a fitting model per building, the same way every time, from those that loaded', () => {
    const map = generateMap(1234);
    const houses = { square: { size: [8, 7, 8] }, long: { size: [12, 6, 8] }, deep: { size: [6, 8, 8] }, missing: null };
    const a = placeHouses(map.buildings, houses, createRng(3));
    expect(a).toHaveLength(map.buildings.length);
    expect(a.every((p) => ['square', 'long', 'deep'].includes(p.name))).toBe(true);
    expect(new Set(a.map((p) => p.name)).size).toBeGreaterThan(1);
    expect(placeHouses(map.buildings, houses, createRng(3))).toEqual(a);
    for (const { building, name } of a) {
      const best = Math.min(...['square', 'long', 'deep'].map((n) => fitHouse(houses[n].size, building.w, building.d).score));
      expect(fitHouse(houses[name].size, building.w, building.d).score).toBeLessThanOrEqual(best + 0.6 + 1e-9);
    }
    expect(placeHouses(map.buildings, { none: null }, createRng(3))).toEqual([]);
  });

  it('bakes the houses you cannot enter into one mesh and each you can into its own, inside its plot with its roof in the plot colour', () => {
    const map = generateMap(1234);
    const houses = { cottage: prepareHouse(fakeHouse(), SPEC) };
    const { town, shells } = buildPolyforkHouses(map, houses);
    expect(town.name).toBe('houses');
    expect(town.castShadow).toBe(true);
    const closed = map.buildings.filter((b) => b.room < 0);
    const per = houses.cottage.red.attributes.position.count;
    expect(town.geometry.attributes.position.count).toBe(per * closed.length);
    expect(shells).toHaveLength(map.rooms.length);
    expect(new Set(shells.map((s) => s.material)).size).toBe(map.rooms.length); // each fades on its own
    const red = new Color(ROOF_PAINT.red);
    const blue = new Color(ROOF_PAINT.blue);
    const check = (b, geometry, from) => {
      const p = geometry.attributes.position;
      const c = geometry.attributes.color;
      let roof = null;
      for (let i = from; i < from + per; i++) {
        expect(p.getX(i)).toBeGreaterThanOrEqual(b.x - 1e-6);
        expect(p.getX(i)).toBeLessThanOrEqual(b.x + b.w + 1e-6);
        expect(p.getZ(i)).toBeGreaterThanOrEqual(b.y - 1e-6);
        expect(p.getZ(i)).toBeLessThanOrEqual(b.y + b.d + 1e-6);
        if (Math.abs(c.getX(i) - red.r) < 1e-4 && Math.abs(c.getZ(i) - red.b) < 1e-4) roof = 'red';
        if (Math.abs(c.getX(i) - blue.r) < 1e-4 && Math.abs(c.getZ(i) - blue.b) < 1e-4) roof = 'blue';
      }
      expect(roof).toBe(b.roof);
    };
    closed.forEach((b, k) => check(b, town.geometry, k * per));
    for (const room of map.rooms) check(map.buildings[room.building], shells[room.id].geometry, 0);
    expect(buildPolyforkHouses(map, {})).toBeNull();
  });
});

describe('loading houses', () => {
  it('loads every model from the CDN and reports the ones that did not arrive', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const urls = [];
    const load = async (url) => {
      urls.push(url);
      if (url.includes(HOUSE_MODELS.logCabin.id)) throw new Error('offline');
      return { scene: fakeHouse() };
    };
    const { report, geometries } = await loadHouseModels({ load, budgetMs: 1000 });
    expect(urls).toHaveLength(Object.keys(HOUSE_MODELS).length);
    expect(urls[0]).toBe(`${POLYFORK_CDN}${Object.values(HOUSE_MODELS)[0].id}.glb`);
    expect(report).toEqual({ status: 'partial', loaded: urls.length - 1, failed: ['logCabin'] });
    expect(geometries.logCabin).toBeUndefined();
    expect(geometries.twoStoryHouse.size).toHaveLength(3);
    expect(warn.mock.calls[0][0]).toMatch(/logCabin.*builds its own houses/);
    warn.mockRestore();
  });
});

describe('the game-style island with Polyfork houses', () => {
  const env = Object.fromEntries(['grass', 'path', 'cliff', 'water', 'foam', 'wall', 'roof_red', 'roof_blue'].map((key) => [key, { texture: new Texture() }]));
  const meshes = (world) => {
    let n = 0;
    world.group.traverse((o) => {
      if (o.isMesh) n++;
    });
    return n;
  };

  it('uses them when they loaded, in place of the houses made in code', () => {
    const map = generateMap(1234);
    const scene = new Scene();
    const own = buildWorld(scene, map, { style: 'game', env });
    const polyfork = buildWorld(scene, map, { style: 'game', env, houses: { geometries: { cottage: prepareHouse(fakeHouse(), SPEC) } } });
    expect(own.group.getObjectByName('houses')).toBeUndefined();
    expect(polyfork.group.getObjectByName('houses').isMesh).toBe(true);
    // One mesh for the four of the closed houses; one for the walls, roof and trim of each you can enter.
    expect(meshes(polyfork)).toBe(meshes(own) - 3 - 2 * map.rooms.length);
    // Without any house model, it builds its own.
    const none = buildWorld(scene, map, { style: 'game', env, houses: { geometries: {} } });
    expect(meshes(none)).toBe(meshes(own));
    for (const world of [own, polyfork, none]) world.dispose();
  });
});
