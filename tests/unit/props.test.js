import { BoxGeometry, BufferAttribute, Group, Mesh, MeshBasicMaterial } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { createRng } from '../../src/core/rng.js';
import { CHUNK, PROP_MODELS, assignProps, buildProps, loadPropModels, normalizeModel } from '../../src/world/props.js';

/** A two-part "tree": an indexed, uncoloured trunk and a coloured, offset canopy, like a Polyfork GLB. */
function fakeTree() {
  const root = new Group();
  const trunk = new Mesh(new BoxGeometry(0.4, 2, 0.4), new MeshBasicMaterial());
  trunk.geometry.setAttribute('uv2', trunk.geometry.attributes.uv.clone());
  const canopyGeometry = new BoxGeometry(3, 2, 2).toNonIndexed();
  const colours = new Uint8Array(canopyGeometry.attributes.position.count * 4).fill(200);
  canopyGeometry.setAttribute('color', new BufferAttribute(colours, 4, true));
  const canopy = new Mesh(canopyGeometry, new MeshBasicMaterial());
  canopy.position.set(5, 2, 0);
  root.add(trunk, canopy);
  root.position.set(10, 10, 10);
  root.scale.setScalar(3);
  return root;
}

describe('Polyfork props', () => {
  it('merges a model into one coloured mesh standing on the ground, centred and scaled to its height', () => {
    const geometry = normalizeModel(fakeTree(), 1.9);
    expect(Object.keys(geometry.attributes).sort()).toEqual(['color', 'normal', 'position']);
    expect(geometry.index).toBeNull();
    expect(geometry.attributes.color.itemSize).toBe(3);
    const { min, max } = geometry.boundingBox;
    expect(min.y).toBeCloseTo(0);
    expect(max.y).toBeCloseTo(1.9);
    expect(min.x + max.x).toBeCloseTo(0);
    expect(min.z + max.z).toBeCloseTo(0);
    // Uncoloured parts come out white; normalized byte colours come out as floats.
    const colour = geometry.attributes.color;
    const values = new Set(Array.from({ length: colour.count }, (_, i) => colour.getX(i).toFixed(3)));
    expect([...values].sort()).toEqual(['0.784', '1.000']);
  });

  it('shrinks a model whose footprint would pass its width', () => {
    const { min, max } = normalizeModel(fakeTree(), 1.9, 1).boundingBox;
    expect(Math.max(max.x - min.x, max.z - min.z)).toBeCloseTo(1);
    expect(max.y).toBeLessThan(1.9);
  });

  it('returns null when there is no mesh', () => {
    expect(normalizeModel(new Group(), 1)).toBeNull();
  });

  it('picks models by weight, only among those that loaded, the same way every time', () => {
    const spots = Array.from({ length: 2000 }, (_, i) => [i % 50, Math.floor(i / 50)]);
    const loaded = { oak: {}, pine: {}, bush: {} };
    const a = assignProps(spots, loaded, createRng(5));
    expect(Object.keys(a).sort()).toEqual(['bush', 'oak', 'pine']);
    expect(a.oak.length + a.pine.length + a.bush.length).toBe(spots.length);
    expect(a.oak.length).toBeGreaterThan(a.pine.length);
    expect(a.pine.length).toBeGreaterThan(a.bush.length);
    expect(assignProps(spots, loaded, createRng(5))).toEqual(a);
    expect(assignProps(spots, {}, createRng(5))).toEqual({});
  });

  it('builds one instanced mesh per chunk and model, holding every tile', () => {
    const geometry = normalizeModel(fakeTree(), 1.9);
    const spots = [
      [1, 1],
      [2, 3],
      [CHUNK + 5, 1],
      [CHUNK + 6, CHUNK + 6],
    ];
    const group = buildProps(spots, { oak: geometry }, createRng(9));
    expect(group.children.map((mesh) => mesh.name)).toEqual(['props:oak', 'props:oak', 'props:oak']);
    expect(group.children.reduce((n, mesh) => n + mesh.count, 0)).toBe(spots.length);
    for (const mesh of group.children) {
      expect(mesh.castShadow && mesh.receiveShadow).toBe(true);
      expect(mesh.geometry).toBe(geometry); // shared, not copied per chunk
      expect(mesh.userData.sharedGeometry).toBe(true);
    }
  });

  it('sways plants in the wind, with their shadows, but not rocks', () => {
    const geometry = normalizeModel(fakeTree(), 1.9);
    const time = { value: 0 };
    const group = buildProps([[2, 2], [3, 3], [4, 4], [5, 5]], { oak: geometry, boulder: geometry }, createRng(4), { time });
    const oaks = group.children.filter((mesh) => mesh.name === 'props:oak');
    const boulders = group.children.filter((mesh) => mesh.name === 'props:boulder');
    expect(oaks.length && boulders.length).toBeTruthy();
    for (const mesh of oaks) {
      expect(mesh.material.customProgramCacheKey()).toMatch(/^wind-/);
      expect(mesh.customDepthMaterial.customProgramCacheKey()).toMatch(/^wind-.*-depth/);
    }
    for (const mesh of boulders) {
      expect(mesh.material.customProgramCacheKey()).not.toMatch(/^wind-/);
      expect(mesh.customDepthMaterial).toBeUndefined();
    }
    // Without a clock, nothing sways.
    const still = buildProps([[2, 2]], { oak: geometry }, createRng(4));
    expect(still.children[0].material.customProgramCacheKey()).not.toMatch(/^wind-/);
  });

  it('reports models that fail or are too slow, and keeps the rest', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const models = { oak: PROP_MODELS.oak, pine: PROP_MODELS.pine, bush: PROP_MODELS.bush };
    const urls = [];
    const load = (url) => {
      urls.push(url);
      if (url.includes(PROP_MODELS.oak.id)) return Promise.resolve({ scene: fakeTree() });
      if (url.includes(PROP_MODELS.pine.id)) return Promise.reject(new Error('404'));
      return new Promise(() => {}); // never arrives
    };
    const { report, geometries } = await loadPropModels({ models, budgetMs: 50, load });
    warn.mockRestore();
    expect(report).toEqual({ status: 'partial', loaded: 1, failed: ['pine', 'bush'] });
    expect(Object.keys(geometries)).toEqual(['oak']);
    expect(urls[0]).toBe(`https://polyfork.dev/cdn/${PROP_MODELS.oak.id}.glb`);
  });
});
