// Low-poly 3D trees, bushes and rocks from Polyfork (https://polyfork.dev, free models; mesh files CC BY 4.0),
// standing on the tree tiles in place of flat cut-outs. Each model is one vertex-coloured mesh, so a whole
// forest chunk of one model is one instanced draw. If the models don't arrive within the asset budget, the
// world falls back to the cut-out sprites.
import { Float32BufferAttribute, Group, InstancedMesh, Matrix4, MeshLambertMaterial, Quaternion, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { LOAD_BUDGET_MS } from '../assets/manifest.js';
import { addSeeThrough } from './seeThrough.js';
import { addWind, windDepthMaterial } from './wind.js';

export const POLYFORK_CDN = 'https://polyfork.dev/cdn/';

/**
 * Models for tree tiles. `height` and `width` (the most the footprint may span) are in world units,
 * 1 = one tile; the model is scaled to whichever limit it reaches first. `weight` is how often it's picked.
 */
export const PROP_MODELS = {
  oak: { id: 'broadleaf-oak-997c22', title: 'Broadleaf Oak', height: 1.9, width: 1.5, weight: 5 },
  pine: { id: 'tall-pine-tree-ab4108', title: 'Tall Pine Tree', height: 2.3, width: 1.3, weight: 3 },
  youngPine: { id: 'young-pine-0d7695', title: 'Young Pine', height: 1.35, width: 1.0, weight: 2 },
  bush: { id: 'round-bush-cd2ac0', title: 'Round Bush', height: 0.8, width: 1.0, weight: 1 },
  boulder: { id: 'large-boulder-a29b99', title: 'Large Boulder', height: 0.8, width: 1.0, weight: 1, rigid: true },
};

/** How far plants sway: tops move this much per unit of height squared, at the strongest gust. */
const SWAY = 0.016;

/** Forest chunk size in tiles: offscreen chunks are culled whole. */
export const CHUNK = 40;

/**
 * Merges every mesh under `root` into one non-indexed geometry with POSITION, NORMAL and COLOR (RGB floats;
 * white where a part has none), stood on y = 0 and centred on x/z, at the model's own size.
 * Returns null if there is nothing to merge.
 */
export function mergeModel(root) {
  root.updateMatrixWorld(true);
  const parts = [];
  root.traverse((object) => {
    if (!object.isMesh) return;
    let g = object.geometry.clone().applyMatrix4(object.matrixWorld);
    if (g.index) g = g.toNonIndexed();
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'color'].includes(name)) g.deleteAttribute(name);
    if (!g.attributes.normal) g.computeVertexNormals();
    const color = g.attributes.color;
    if (!color || color.itemSize !== 3 || color.normalized) {
      // white where a part has no colours; RGB only, as floats, so every part merges alike
      const rgb = new Float32Array(g.attributes.position.count * 3).fill(1);
      if (color) for (let i = 0; i < color.count; i++) rgb.set([color.getX(i), color.getY(i), color.getZ(i)], i * 3);
      g.setAttribute('color', new Float32BufferAttribute(rgb, 3));
    }
    parts.push(g);
  });
  if (!parts.length) return null;
  const geometry = parts.length === 1 ? parts[0] : mergeGeometries(parts);
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox;
  geometry.translate(-(min.x + max.x) / 2, -min.y, -(min.z + max.z) / 2);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

/**
 * mergeModel(), then scaled uniformly to `height`, or less if its footprint would pass `width`.
 * Returns null if there is nothing to merge.
 */
export function normalizeModel(root, height, width = Infinity) {
  const geometry = mergeModel(root);
  if (!geometry) return null;
  const { min, max } = geometry.boundingBox;
  const scale = Math.min(height / Math.max(1e-6, max.y - min.y), width / Math.max(1e-6, max.x - min.x, max.z - min.z));
  geometry.scale(scale, scale, scale);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

/**
 * Loads `models` (PROP_MODELS by default) from Polyfork's CDN within `budgetMs`, turning each into a
 * geometry with `prepare(gltf, spec)`. Never rejects. `fallback` says, in the warning, what stands in for
 * the models that don't arrive. `url(spec)` and `source` load from elsewhere (world/hgssHouses.js).
 * Returns { report: { status: 'ok'|'partial'|'failed', loaded, failed }, geometries: { name: BufferGeometry } }.
 */
export async function loadPropModels({
  models = PROP_MODELS,
  budgetMs = LOAD_BUDGET_MS,
  load,
  prepare = (gltf, spec) => normalizeModel(gltf.scene, spec.height, spec.width),
  fallback = 'using sprites where needed',
  url = (spec) => `${POLYFORK_CDN}${spec.id}.glb`,
  source = 'Polyfork',
} = {}) {
  const loader = load ?? ((url) => new GLTFLoader().setCrossOrigin('anonymous').loadAsync(url));
  const names = Object.keys(models);
  const jobs = names.map((name) => {
    let timer;
    return Promise.race([
      Promise.resolve()
        .then(() => loader(url(models[name])))
        .then((gltf) => prepare(gltf, models[name])),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), budgetMs);
      }),
    ]).finally(() => clearTimeout(timer));
  });
  const results = await Promise.allSettled(jobs);
  const geometries = {};
  const failed = [];
  results.forEach((result, i) => {
    if (result.status === 'fulfilled' && result.value) geometries[names[i]] = result.value;
    else failed.push(names[i]);
  });
  const loaded = names.length - failed.length;
  const status = failed.length === 0 ? 'ok' : loaded ? 'partial' : 'failed';
  if (failed.length) console.warn(`[props] ${source} models unavailable (${failed.join(', ')}); ${fallback}.`);
  return { report: { status, loaded, failed }, geometries };
}

/** Picks a model per tree tile by weight. Returns { name: [[x, y], ...] } for the models that loaded. */
export function assignProps(spots, geometries, rng, models = PROP_MODELS) {
  const names = Object.keys(geometries).filter((name) => models[name]);
  const total = names.reduce((sum, name) => sum + models[name].weight, 0);
  const out = Object.fromEntries(names.map((name) => [name, []]));
  if (!total) return out;
  for (const spot of spots) {
    let pick = rng.next() * total;
    let name = names[names.length - 1];
    for (const candidate of names) {
      pick -= models[candidate].weight;
      if (pick < 0) {
        name = candidate;
        break;
      }
    }
    out[name].push(spot);
  }
  return out;
}

/**
 * Instanced forest: one InstancedMesh per (chunk, model). Returns a Group. With `time` (a { value } uniform in
 * seconds), everything but the rocks sways in the wind, shadows and all; with `focus` (seeThroughFocus()),
 * the plants between the camera and the player dissolve.
 */
export function buildProps(spots, geometries, rng, { time = null, focus = null } = {}) {
  const group = new Group();
  group.name = 'props';
  const material = new MeshLambertMaterial({ vertexColors: true });
  const wind = { strength: SWAY, key: 'props' };
  let plants = material;
  if (time || focus) {
    plants = new MeshLambertMaterial({ vertexColors: true });
    if (time) addWind(plants, time, wind);
    if (focus) addSeeThrough(plants, focus);
  }
  const plantDepth = time && windDepthMaterial(time, wind);
  const m = new Matrix4();
  const q = new Quaternion();
  const p = new Vector3();
  const s = new Vector3();
  const up = new Vector3(0, 1, 0);
  for (const [name, list] of Object.entries(assignProps(spots, geometries, rng))) {
    const chunks = new Map();
    for (const spot of list) {
      const key = `${Math.floor(spot[0] / CHUNK)},${Math.floor(spot[1] / CHUNK)}`;
      if (!chunks.has(key)) chunks.set(key, []);
      chunks.get(key).push(spot);
    }
    for (const chunk of chunks.values()) {
      const plant = !PROP_MODELS[name]?.rigid;
      const mesh = new InstancedMesh(geometries[name], plant ? plants : material, chunk.length);
      if (plant && plantDepth) mesh.customDepthMaterial = plantDepth;
      chunk.forEach(([x, y], i) => {
        const k = rng.range(0.85, 1.15);
        p.set(x + rng.range(-0.15, 0.15), 0, y + rng.range(-0.15, 0.15));
        q.setFromAxisAngle(up, rng.range(0, Math.PI * 2));
        s.set(k, k * rng.range(0.92, 1.08), k);
        mesh.setMatrixAt(i, m.compose(p, q, s));
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.name = `props:${name}`;
      mesh.userData.sharedGeometry = true; // the library's; world.dispose() leaves it for the next match
      group.add(mesh);
    }
  }
  return group;
}
