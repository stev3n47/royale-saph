// Houses for the game-style look, from Polyfork (https://polyfork.dev, free models; mesh files CC BY 4.0).
// Each building on the map gets the model whose shape best fits its plot, scaled to the plot with its front
// door facing south (+z, toward the camera) and its roof repainted in the plot's red or blue, and the whole
// town is baked into one mesh. If no house model arrives in time, the island builds its houses in code.
import { Color, Matrix4, Mesh, MeshLambertMaterial } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createRng } from '../core/rng.js';
import { loadPropModels, mergeModel } from './props.js';

/**
 * House models. Every one faces +z with its front door on that side. `roof` is the colour (or colours) its
 * roof is built in and `palette` every other colour it uses: the defaults in the model's params file
 * (https://polyfork.dev/cdn/<id>-params.json). Faces nearest a roof colour get repainted.
 */
export const HOUSE_MODELS = {
  twoStoryHouse: { id: 'two-story-house-40f6dc', title: 'Two-Story House', kit: 'Medieval Village Kit', roof: ['#9a3b32'], palette: ['#333b45', '#3c4550', '#4c5866', '#6f4e37', '#8c6a4a', '#b89b72', '#e8dcc0'] },
  villageTavern: { id: 'village-tavern-4e94e3', title: 'Village Tavern', kit: 'Medieval Village Kit', roof: ['#9a3b32'], palette: ['#363f4a', '#3c4550', '#6f4e37', '#8c6a4a', '#b89b72', '#e8dcc0'] },
  gabledFarmhouse: { id: 'gabled-farmhouse-c7534f', title: 'Gabled Farmhouse', kit: 'Cozy Farm', roof: ['#b8562b'], palette: ['#422d25', '#475936', '#593c2a', '#764f35', '#8b8473', '#b28e6e', '#cea772'] },
  smallDetachedHouse: { id: 'small-detached-house-36b4fa', title: 'Small Detached House', kit: 'Generic World City and Countryside', roof: ['#ae714f'], palette: ['#5a6c38', '#788c8e', '#989087', '#9f553e', '#b59f6f', '#f0eee7', '#f8f3ec'] },
  largerDetachedHouse: { id: 'larger-detached-house-006295', title: 'Larger Detached House', kit: 'Generic World City and Countryside', roof: ['#ae714f'], palette: ['#788c8e', '#87827b', '#afaca4', '#e3ded9', '#f8f3ec'] },
  porchFrontCottage: { id: 'porch-front-cottage-620c29', title: 'Porch-Front Cottage', kit: 'Neighborhood Pathways kit', roof: ['#3e4a52'], palette: ['#2e3338', '#55636d', '#6e5238', '#9c7a4f', '#d9c9a8', '#e7eaea'] },
  familyHouse: { id: 'two-storey-family-house-c63c4a', title: 'Two-Storey Family House', kit: 'Neighborhood Pathways kit', roof: ['#4a3927'], palette: ['#2a4a6b', '#3d6b92', '#3e4a52', '#55636d', '#7b8a93', '#8e3a2e', '#c7a87c', '#e8b85c', '#f8f6ee'] },
  ranchHouse: { id: 'single-storey-ranch-house-3880ea', title: 'Single-Storey Ranch House', kit: 'Neighborhood Pathways kit', roof: ['#4a3927'], palette: ['#2e3338', '#55636d', '#6e5238', '#8e3a2e', '#9c7a4f', '#d9c9a8', '#e7eaea'] },
  splitLevelHouse: { id: 'split-level-house-40fe1a', title: 'Split-Level House', kit: 'Neighborhood Pathways kit', roof: ['#4a3927'], palette: ['#2e3338', '#3e4a52', '#55636d', '#7b8a93', '#8e3a2e', '#d8dddf', '#d9c9a8', '#e7eaea', '#f2f1ee', '#f8f6ee'] },
  keepersCottage: { id: 'crossing-keeper-s-cottage-de49a4', title: "Crossing Keeper's Cottage", kit: 'Countryside Railway', roof: ['#6f8ca0'], palette: ['#2d2925', '#3f4140', '#4f1e19', '#55493f', '#573e25', '#662c24', '#8b6036', '#ae9f8a', '#c37a5f', '#d7c495', '#dfddd8'] },
  logCabin: { id: 'log-cabin-4fac3b', title: 'Log Cabin', kit: 'Nature & Forest Kit', roof: ['#a5855e', '#c2a479'], palette: ['#3f4d55', '#4a3527', '#5d4430', '#75563b', '#87847c', '#8c6a47', '#e0d2b4'] },
  farmhouse: { id: 'farmhouse-0c3d8a', title: 'Farmhouse', kit: 'Generic World City and Countryside', roof: ['#87827b'], palette: ['#788c8e', '#9f553e', '#afaca4', '#b59f6f', '#e3ded9', '#f8f3ec'] },
};

/** The roof colours of the plots, as on the code-made houses and the minimap. */
export const ROOF_PAINT = { red: '#d4473d', blue: '#3d6fc9' };

/** World units per metre a house is drawn at, ideally: its door then stands about a trainer tall. */
const IDEAL_SCALE = 0.5;
/** How far a model may be stretched along one axis to fill its plot. */
const MAX_STRETCH = 1.18;
/** Models whose fit scores within this of the best are all fair picks. */
const PICK_SLACK = 0.3;
/** How far (in sRGB) a face may be from its nearest palette colour and still be repainted. */
const PAINT_REACH = 0.2;
/** Houses taller than this (world units) hide more of the ground behind them, so they score worse. */
const TALL = 4;

const toSrgb = (hex) => {
  const c = new Color(hex);
  return c.convertLinearToSRGB();
};
const luminance = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/**
 * A copy of `geometry` with its roof repainted in `paint`. A vertex is roof if its colour is nearest one of
 * `roof` among `roof` and `palette`, within PAINT_REACH; it keeps its brightness relative to that colour,
 * so the roof's shading and tile variation survive. Colours are linear, as in the geometry.
 */
export function paintRoof(geometry, { roof, palette }, paint) {
  const out = geometry.clone();
  const colour = out.attributes.color;
  const swatches = [...roof.map((hex) => ({ hex, roof: true })), ...palette.map((hex) => ({ hex, roof: false }))].map((s) => {
    const linear = new Color(s.hex);
    const srgb = toSrgb(s.hex);
    return { ...s, linear, srgb, lum: luminance(linear.r, linear.g, linear.b) };
  });
  const target = new Color(paint);
  const seen = new Map();
  const c = new Color();
  for (let i = 0; i < colour.count; i++) {
    const r = colour.getX(i);
    const g = colour.getY(i);
    const b = colour.getZ(i);
    const key = `${r},${g},${b}`;
    let scale = seen.get(key);
    if (scale === undefined) {
      c.setRGB(r, g, b).convertLinearToSRGB();
      let best = null;
      let bestDistance = Infinity;
      for (const s of swatches) {
        const d = Math.hypot(c.r - s.srgb.r, c.g - s.srgb.g, c.b - s.srgb.b);
        if (d < bestDistance) {
          bestDistance = d;
          best = s;
        }
      }
      scale = best?.roof && bestDistance <= PAINT_REACH ? luminance(r, g, b) / Math.max(1e-4, best.lum) : null;
      seen.set(key, scale);
    }
    if (scale !== null) colour.setXYZ(i, target.r * scale, target.g * scale, target.b * scale);
  }
  colour.needsUpdate = true;
  return out;
}

/** A loaded house: its merged geometry at its own size, in metres, once per roof colour. */
export function prepareHouse(root, spec) {
  const geometry = mergeModel(root);
  if (!geometry) return null;
  const { max } = geometry.boundingBox;
  const size = [max.x * 2, max.y, max.z * 2];
  return { size, red: paintRoof(geometry, spec, ROOF_PAINT.red), blue: paintRoof(geometry, spec, ROOF_PAINT.blue) };
}

/** Loads HOUSE_MODELS within the asset budget. Never rejects. Returns { report, geometries: { name: house } }. */
export function loadHouseModels(options = {}) {
  return loadPropModels({
    models: HOUSE_MODELS,
    prepare: (gltf, spec) => prepareHouse(gltf.scene, spec),
    fallback: 'the game-style island builds its own houses',
    ...options,
  });
}

/**
 * How `size` ([x, y, z] metres) sits on a `w` x `d` plot: scaled uniformly until it touches the plot, then
 * stretched (up to MAX_STRETCH) along the other axis to fill it. `score` is lower for a better fit: little
 * stretch, little gap left, a scale near IDEAL_SCALE, so doors stay about a trainer tall, and no taller
 * than TALL.
 */
export function fitHouse(size, w, d) {
  const [sx, sy, sz] = size;
  const scale = Math.min(w / sx, d / sz);
  const kx = Math.min(MAX_STRETCH, w / (sx * scale));
  const kz = Math.min(MAX_STRETCH, d / (sz * scale));
  const gap = Math.log(w / (sx * scale * kx)) + Math.log(d / (sz * scale * kz));
  const score = Math.abs(Math.log(scale / IDEAL_SCALE)) * 1.5 + Math.log(kx * kz) + gap * 2 + Math.max(0, sy * scale - TALL);
  return { scale: [scale * kx, scale, scale * kz], height: sy * scale, score };
}

/**
 * Picks a model for every building: one of the best fits for its plot, avoiding repeats in a zone where it
 * can. Returns [{ building, name, scale: [x, y, z] }] in map order; empty if no model loaded.
 */
export function placeHouses(buildings, houses, rng) {
  const names = Object.keys(houses).filter((name) => houses[name]);
  if (!names.length) return [];
  const usedIn = new Map();
  return buildings.map((building) => {
    const used = usedIn.get(building.zone) ?? new Set();
    usedIn.set(building.zone, used);
    const fits = names.map((name) => ({ name, ...fitHouse(houses[name].size, building.w, building.d) }));
    for (const fit of fits) if (used.has(fit.name)) fit.score += PICK_SLACK;
    const best = Math.min(...fits.map((f) => f.score));
    const fair = fits.filter((f) => f.score <= best + PICK_SLACK);
    const pick = fair[Math.min(fair.length - 1, Math.floor(rng.next() * fair.length))];
    used.add(pick.name);
    return { building, name: pick.name, scale: pick.scale };
  });
}

/**
 * Bakes the town: the houses you cannot enter into one vertex-coloured mesh, `town` (null if every house
 * opens), and each house you can into a mesh of its own, `shells[roomId]`, with a material of its own so it
 * can fade over its room. Returns null if no house model loaded.
 */
export function buildPolyforkHouses(map, houses) {
  const placements = placeHouses(map.buildings, houses, createRng(map.seed).fork('polyforkHouses'));
  if (!placements.length) return null;
  const m = new Matrix4();
  const closed = [];
  const shells = [];
  for (const { building: b, name, scale } of placements) {
    const source = houses[name][b.roof === 'blue' ? 'blue' : 'red'];
    m.makeScale(...scale).setPosition(b.x + b.w / 2, 0, b.y + b.d / 2);
    const part = source.clone().applyMatrix4(m);
    if (!(b.room >= 0)) {
      closed.push(part);
      continue;
    }
    part.computeBoundingSphere();
    const shell = new Mesh(part, new MeshLambertMaterial({ vertexColors: true }));
    shell.name = `house-${b.room}`;
    shell.castShadow = true;
    shell.receiveShadow = true;
    shells[b.room] = shell;
  }
  let town = null;
  if (closed.length) {
    const geometry = mergeGeometries(closed);
    for (const part of closed) part.dispose();
    geometry.computeBoundingSphere();
    town = new Mesh(geometry, new MeshLambertMaterial({ vertexColors: true }));
    town.name = 'houses';
    town.castShadow = true;
    town.receiveShadow = true;
  }
  const placed = placements.map(({ building, name }) => ({ x: building.x, y: building.y, name }));
  if (town) town.userData.placements = placed;
  return { town, shells, placements: placed };
}
