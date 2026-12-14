// Buildings for the sprite look: HeartGold/SoulSilver's houses, Pokémon Center, Poké Mart and gyms (and a house
// from Black and White), as 3D models from the pokemon-arena project at its pinned commit (ripped by Cheesy Mac n
// Cheese from The Models Resource; loaded at runtime, never stored here). Each building on the map gets the model
// that fits its plot best, stretched to cover the plot, front door facing south (+z, toward the camera). The
// buildings you cannot enter are merged into one mesh per texture; each one you can enter is a shell of its own,
// with materials of its own, so it can fade over its room. Textures stay pixel-sharp.
import { DoubleSide, Group, Matrix4, Mesh, MeshLambertMaterial, NearestFilter, SRGBColorSpace } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { arenaUrl } from '../assets/arenaAssets.js';
import { createRng } from '../core/rng.js';
import { PPU } from '../engine/spriteAnim.js';
import { loadPropModels } from './props.js';

/** The models, by name. `most` caps how many of one a map gets: one Pokémon Center is enough. */
export const HGSS_HOUSE_MODELS = {
  kurt: { file: 'house_kurt.glb', title: "Kurt's House" },
  mrPokemon: { file: 'house_mr_pokemon.glb', title: "Mr. Pokémon's House" },
  accumula: { file: 'house_accumula.glb', title: 'Accumula Town house (Black and White)' },
  center: { file: 'center.glb', title: 'Pokémon Center', most: 1 },
  mart: { file: 'mart.glb', title: 'Poké Mart', most: 1 },
  gymViolet: { file: 'gym_violet.glb', title: 'Violet City Gym', most: 1 },
  gymAzalea: { file: 'gym_azalea.glb', title: 'Azalea Town Gym', most: 1 },
  gymGoldenrod: { file: 'gym_goldenrod.glb', title: 'Goldenrod City Gym', most: 1 },
  gymEcruteak: { file: 'gym_ecruteak.glb', title: 'Ecruteak City Gym', most: 1 },
  gymCianwood: { file: 'gym_cianwood.glb', title: 'Cianwood City Gym', most: 1 },
  gymOlivine: { file: 'gym_olivine.glb', title: 'Olivine City Gym', most: 1 },
  gymMahogany: { file: 'gym_mahogany.glb', title: 'Mahogany Town Gym', most: 1 },
  gymBlackthorn: { file: 'gym_blackthorn.glb', title: 'Blackthorn City Gym', most: 1 },
};

/** Model units per world unit: the models are in the DS's pixels, 16 to a tile, and the island has 32 texels a unit. */
const MODEL_PIXELS = PPU;
/** How tall a model is drawn, ideally, against its own size: walls then stand about three trainers tall. */
const IDEAL_SCALE = 1.25;
const PICK_SLACK = 0.25;
const TALL = 5;

function pixelMap(texture) {
  if (!texture) return null;
  texture.magFilter = NearestFilter;
  texture.minFilter = NearestFilter;
  texture.generateMipmaps = false;
  texture.colorSpace = SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/**
 * A loaded model as one geometry per material (position, normal, uv), stood on y = 0 and centred on x/z, in world
 * units at its own size. Returns { size: [x, y, z], parts: [{ geometry, material }] }, or null if it is empty.
 */
export function prepareHgssHouse(root) {
  root.updateMatrixWorld(true);
  const byMaterial = new Map();
  root.traverse((object) => {
    if (!object.isMesh) return;
    let g = object.geometry.clone().applyMatrix4(object.matrixWorld);
    if (g.index) g = g.toNonIndexed();
    for (const name of Object.keys(g.attributes)) if (!['position', 'uv'].includes(name)) g.deleteAttribute(name);
    if (!g.attributes.uv) return;
    g.computeVertexNormals();
    const source = Array.isArray(object.material) ? object.material[0] : object.material;
    if (!byMaterial.has(source)) byMaterial.set(source, []);
    byMaterial.get(source).push(g);
  });
  if (!byMaterial.size) return null;
  const parts = [...byMaterial].map(([source, list]) => {
    const material = new MeshLambertMaterial({ map: pixelMap(source.map), alphaTest: 0.5, side: DoubleSide });
    material.shadowSide = DoubleSide;
    return { geometry: list.length === 1 ? list[0] : mergeGeometries(list), material };
  });
  let min = [Infinity, Infinity, Infinity];
  let max = [-Infinity, -Infinity, -Infinity];
  for (const { geometry } of parts) {
    geometry.computeBoundingBox();
    const b = geometry.boundingBox;
    min = [Math.min(min[0], b.min.x), Math.min(min[1], b.min.y), Math.min(min[2], b.min.z)];
    max = [Math.max(max[0], b.max.x), Math.max(max[1], b.max.y), Math.max(max[2], b.max.z)];
  }
  const k = 1 / MODEL_PIXELS;
  for (const { geometry } of parts) {
    geometry.translate(-(min[0] + max[0]) / 2, -min[1], -(min[2] + max[2]) / 2);
    geometry.scale(k, k, k);
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
  }
  return { size: [(max[0] - min[0]) * k, (max[1] - min[1]) * k, (max[2] - min[2]) * k], parts };
}

/** Loads HGSS_HOUSE_MODELS within the asset budget. Never rejects. Returns { report, geometries: { name: house } }. */
export function loadHgssHouses(options = {}) {
  return loadPropModels({
    models: HGSS_HOUSE_MODELS,
    url: (spec) => arenaUrl(`assets/models/${spec.file}`),
    source: 'HGSS',
    prepare: (gltf) => prepareHgssHouse(gltf.scene),
    fallback: 'the sprite look builds its own houses',
    ...options,
  });
}

/**
 * How `size` ([x, y, z] world units) covers a `w` x `d` plot: stretched to it along x and z, and as tall as the
 * lesser of those stretches, so the front keeps its shape as far as it can. `score` is lower for a better fit: the
 * two stretches alike, a scale near IDEAL_SCALE, and no taller than TALL.
 */
export function fitHgssHouse(size, w, d) {
  const kx = w / size[0];
  const kz = d / size[2];
  const ky = Math.min(kx, kz);
  const height = size[1] * ky;
  const score = Math.abs(Math.log(kx / kz)) * 2 + Math.abs(Math.log(ky / IDEAL_SCALE)) * 0.6 + Math.max(0, height - TALL);
  return { scale: [kx, ky, kz], height, score };
}

/**
 * Picks a model for every building: one of the best fits for its plot, no more of one than its `most`, avoiding
 * repeats in a zone where it can. Returns [{ building, name, scale }] in map order; empty if none loaded.
 */
export function placeHgssHouses(buildings, houses, rng, models = HGSS_HOUSE_MODELS) {
  const names = Object.keys(houses).filter((name) => houses[name]);
  if (!names.length) return [];
  const count = new Map();
  const usedIn = new Map();
  return buildings.map((building) => {
    const used = usedIn.get(building.zone) ?? new Set();
    usedIn.set(building.zone, used);
    const open = names.filter((name) => (count.get(name) ?? 0) < (models[name]?.most ?? Infinity));
    const fits = (open.length ? open : names).map((name) => ({ name, ...fitHgssHouse(houses[name].size, building.w, building.d) }));
    for (const fit of fits) if (used.has(fit.name)) fit.score += PICK_SLACK;
    const best = Math.min(...fits.map((f) => f.score));
    const fair = fits.filter((f) => f.score <= best + PICK_SLACK);
    const pick = fair[Math.min(fair.length - 1, Math.floor(rng.next() * fair.length))];
    used.add(pick.name);
    count.set(pick.name, (count.get(pick.name) ?? 0) + 1);
    return { building, name: pick.name, scale: pick.scale };
  });
}

/**
 * Builds the town: `town`, a group of the buildings you cannot enter, merged per material (null if every one
 * opens), and `shells[roomId]`, a group per building you can enter, with its own materials. Null if none loaded.
 */
export function buildHgssHouses(map, houses) {
  const placements = placeHgssHouses(map.buildings, houses, createRng(map.seed).fork('hgssHouses'));
  if (!placements.length) return null;
  const m = new Matrix4();
  const closed = new Map(); // material -> geometries
  const shells = [];
  for (const { building: b, name, scale } of placements) {
    m.makeScale(...scale).setPosition(b.x + b.w / 2, 0, b.y + b.d / 2);
    const shell = b.room >= 0 ? new Group() : null;
    for (const { geometry, material } of houses[name].parts) {
      const part = geometry.clone().applyMatrix4(m);
      if (!shell) {
        if (!closed.has(material)) closed.set(material, []);
        closed.get(material).push(part);
        continue;
      }
      part.computeBoundingSphere();
      const mesh = new Mesh(part, material.clone());
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      shell.add(mesh);
    }
    if (shell) {
      shell.name = `house-${b.room}`;
      shells[b.room] = shell;
    }
  }
  let town = null;
  if (closed.size) {
    town = new Group();
    town.name = 'houses';
    for (const [material, list] of closed) {
      const geometry = mergeGeometries(list);
      for (const part of list) part.dispose();
      geometry.computeBoundingSphere();
      const mesh = new Mesh(geometry, material);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData.sharedMaterial = true; // the library's, reused by the next match
      town.add(mesh);
    }
  }
  const placed = placements.map(({ building, name }) => ({ x: building.x, y: building.y, name }));
  return { town, shells, placements: placed };
}
