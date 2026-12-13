// The island in the game-style look, beside the Pokémon 3D API models: smooth textures with mipmaps, paths
// that blend into the grass with an uneven edge, rock cliffs with surf at their feet, Polyfork's houses
// (polyforkHouses.js; plastered houses with shingled roofs, made here, when those don't load), rounded trees
// and swaying clumps of tall grass. The houses you can enter are drawn on their own, so each can fade away
// over its room (interiors.js) as the player walks in. Same map, same footprint and roughly the same draw
// calls as the HD-2D island (mapBuild.js).
import {
  BufferAttribute,
  BufferGeometry,
  ClampToEdgeWrapping,
  CylinderGeometry,
  DoubleSide,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  MeshPhongMaterial,
  PlaneGeometry,
  Quaternion,
  SphereGeometry,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createRng } from '../core/rng.js';
import { tileNoise } from '../assets/gameTextures.js';
import { CLIFF_DEPTH, ROOF_OVERHANG, ROOF_RISE, WALL_HEIGHT, WATER_LEVEL } from './dimensions.js';
import { gamePropGeometries, grassClumpGeometry } from './gameProps.js';
import { GeometryBuilder } from './geometryBuilder.js';
import { buildRooms } from './interiors.js';
import { buildPolyforkHouses } from './polyforkHouses.js';
import { buildProps } from './props.js';
import { TILE } from './tiles.js';

/** World units one repeat of the ground textures spans. */
const GROUND_REPEAT = 3;
const FOAM_WIDTH = 0.45;

const srgb = (h) => [1, 3, 5].map((i) => Math.pow(parseInt(h.slice(i, i + 2), 16) / 255, 2.2));
const scale = (rgb, k) => rgb.map((v) => v * k);

/**
 * The ground: one mesh on a half-tile grid, so path edges can round off and blend. Each vertex carries how
 * much of the path is around it (`pathWeight`) and a colour that darkens tall grass, the ground under trees
 * and around houses, and shifts gently across the island.
 */
export function buildBlendedGround(map, { seed = map.seed } = {}) {
  const { size, tiles } = map;
  const n = size * 2 + 1;
  const tileAt = (x, y) => (x < 0 || y < 0 || x >= size || y >= size ? TILE.WATER : tiles[y * size + x]);
  const broad = tileNoise(12, `ground-${seed}`);
  const index = new Int32Array(n * n).fill(-1);
  const position = [];
  const uv = [];
  const colour = [];
  const pathWeight = [];
  const vertex = (i, j) => {
    const k = j * n + i;
    if (index[k] >= 0) return index[k];
    // The tiles that touch this vertex: four at a tile corner, two on an edge, one in the middle.
    const xs = i % 2 ? [(i - 1) / 2] : [i / 2 - 1, i / 2];
    const ys = j % 2 ? [(j - 1) / 2] : [j / 2 - 1, j / 2];
    let land = 0;
    let path = 0;
    let tall = 0;
    let tree = 0;
    let house = 0;
    for (const ty of ys) {
      for (const tx of xs) {
        const t = tileAt(tx, ty);
        if (t === TILE.WATER) continue;
        land++;
        path += t === TILE.PATH ? 1 : 0;
        tall += t === TILE.TALL_GRASS ? 1 : 0;
        tree += t === TILE.TREE ? 1 : 0;
        house += t === TILE.BUILDING || t === TILE.FLOOR ? 1 : 0;
      }
    }
    land = Math.max(1, land);
    const x = i / 2;
    const z = j / 2;
    const shift = 0.9 + broad(x / size, z / size) * 0.2;
    const k2 = shift * (1 - (tree / land) * 0.2) * (1 - (house / land) * 0.3);
    const tallness = tall / land;
    colour.push(k2 * (1 - tallness * 0.3), k2 * (1 - tallness * 0.18), k2 * (1 - tallness * 0.32));
    pathWeight.push(path / land);
    position.push(x, 0, z);
    uv.push(x / GROUND_REPEAT, -z / GROUND_REPEAT);
    index[k] = position.length / 3 - 1;
    return index[k];
  };
  const triangles = [];
  for (let cj = 0; cj < n - 1; cj++) {
    for (let ci = 0; ci < n - 1; ci++) {
      if (tileAt(ci >> 1, cj >> 1) === TILE.WATER) continue;
      const a = vertex(ci, cj);
      const b = vertex(ci, cj + 1);
      const c = vertex(ci + 1, cj + 1);
      const d = vertex(ci + 1, cj);
      triangles.push(a, b, c, a, c, d);
    }
  }
  const count = position.length / 3;
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(count * 3).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(colour), 3));
  geometry.setAttribute('pathWeight', new BufferAttribute(new Float32Array(pathWeight), 1));
  geometry.setIndex(new BufferAttribute(count > 65535 ? new Uint32Array(triangles) : new Uint16Array(triangles), 1));
  geometry.computeBoundingSphere();
  return geometry;
}

/** Grass where pathWeight is 0, dirt where it is 1, meeting along an uneven, slightly worn edge. */
function groundMaterial(grass, path) {
  const material = new MeshLambertMaterial({ map: grass, vertexColors: true });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.pathMap = { value: path };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float pathWeight;\nvarying float vPathWeight;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvPathWeight = pathWeight;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform sampler2D pathMap;
varying float vPathWeight;
float groundHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float groundNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(groundHash(i), groundHash(i + vec2(1.0, 0.0)), f.x), mix(groundHash(i + vec2(0.0, 1.0)), groundHash(i + vec2(1.0, 1.0)), f.x), f.y);
}`,
      )
      .replace(
        '#include <map_fragment>',
        `vec2 groundUv = vMapUv * ${GROUND_REPEAT.toFixed(1)};
float wobble = (groundNoise(groundUv * 2.3) - 0.5) * 0.36 + (groundNoise(groundUv * 7.1) - 0.5) * 0.14;
float edge = vPathWeight + wobble;
float pathMix = smoothstep(0.44, 0.56, edge);
vec4 grassTexel = texture2D(map, vMapUv);
grassTexel.rgb *= 1.0 - smoothstep(0.2, 0.46, edge) * (1.0 - pathMix) * 0.22;
vec4 pathTexel = texture2D(pathMap, vMapUv);
diffuseColor *= mix(grassTexel, pathTexel, pathMix);`,
      );
  };
  material.customProgramCacheKey = () => 'game-ground';
  return material;
}

/** Rock faces where the land drops to the sea, darker toward the water, and a strip of surf at their feet. */
function buildShore(map) {
  const cliffs = new GeometryBuilder(true);
  const foam = new GeometryBuilder();
  const { size, tiles } = map;
  const isWater = (x, y) => x < 0 || y < 0 || x >= size || y >= size || tiles[y * size + x] === TILE.WATER;
  const D = -CLIFF_DEPTH;
  const W = WATER_LEVEL + 0.012;
  const F = FOAM_WIDTH;
  const top = [1, 1, 1];
  const wet = [0.42, 0.42, 0.45];
  const cliffColours = [top, wet, wet, top];
  const v = CLIFF_DEPTH / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (isWater(x, y)) continue;
      // North faces never face the camera, so they are skipped; their surf still shows.
      if (isWater(x, y + 1)) {
        cliffs.quad([[x, 0, y + 1], [x, D, y + 1], [x + 1, D, y + 1], [x + 1, 0, y + 1]], [[x / 2, v], [x / 2, 0], [(x + 1) / 2, 0], [(x + 1) / 2, v]], [0, 0, 1], cliffColours);
        foam.quad([[x, W, y + 1], [x, W, y + 1 + F], [x + 1, W, y + 1 + F], [x + 1, W, y + 1]], [[x / 4, 0], [x / 4, 1], [(x + 1) / 4, 1], [(x + 1) / 4, 0]], [0, 1, 0]);
      }
      if (isWater(x + 1, y)) {
        cliffs.quad([[x + 1, 0, y + 1], [x + 1, D, y + 1], [x + 1, D, y], [x + 1, 0, y]], [[y / 2, v], [y / 2, 0], [(y + 1) / 2, 0], [(y + 1) / 2, v]], [1, 0, 0], cliffColours);
        foam.quad([[x + 1, W, y], [x + 1, W, y + 1], [x + 1 + F, W, y + 1], [x + 1 + F, W, y]], [[y / 4, 0], [(y + 1) / 4, 0], [(y + 1) / 4, 1], [y / 4, 1]], [0, 1, 0]);
      }
      if (isWater(x - 1, y)) {
        cliffs.quad([[x, 0, y], [x, D, y], [x, D, y + 1], [x, 0, y + 1]], [[y / 2, v], [y / 2, 0], [(y + 1) / 2, 0], [(y + 1) / 2, v]], [-1, 0, 0], cliffColours);
        foam.quad([[x - F, W, y], [x - F, W, y + 1], [x, W, y + 1], [x, W, y]], [[y / 4, 1], [(y + 1) / 4, 1], [(y + 1) / 4, 0], [y / 4, 0]], [0, 1, 0]);
      }
      if (isWater(x, y - 1)) {
        foam.quad([[x, W, y - F], [x, W, y], [x + 1, W, y], [x + 1, W, y - F]], [[x / 4, 1], [x / 4, 0], [(x + 1) / 4, 0], [(x + 1) / 4, 1]], [0, 1, 0]);
      }
    }
  }
  return { cliffs: cliffs.build(), foam: foam.build() };
}

/** Adds the visible faces of an axis-aligned box (all but the bottom); the top is lit a little lighter. */
function box(builder, [x0, y0, z0], [x1, y1, z1], rgb) {
  const side = rgb;
  const lit = scale(rgb, 1.08);
  const uv = [[0, 1], [0, 0], [1, 0], [1, 1]];
  builder.quad([[x0, y1, z1], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1]], uv, [0, 0, 1], side);
  builder.quad([[x1, y1, z0], [x1, y0, z0], [x0, y0, z0], [x0, y1, z0]], uv, [0, 0, -1], side);
  builder.quad([[x1, y1, z1], [x1, y0, z1], [x1, y0, z0], [x1, y1, z0]], uv, [1, 0, 0], scale(side, 0.92));
  builder.quad([[x0, y1, z0], [x0, y0, z0], [x0, y0, z1], [x0, y1, z1]], uv, [-1, 0, 0], scale(side, 0.92));
  builder.quad([[x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]], uv, [0, 1, 0], lit);
}

const WOOD = srgb('#6b4529');
const FRAME = srgb('#f4efe4');
const DOOR = srgb('#8a5634');
const GLASS_TOP = srgb('#cfeefc');
const GLASS_BOTTOM = srgb('#6fa9cf');
const STONE = srgb('#a9a39a');
const BRICK = srgb('#9a5a46');
const ROOF_TRIM = { red: srgb('#8f2c27'), blue: srgb('#284a8c') };

/** Pokémon-town houses on building footprints: walls, shingled roofs and wooden details. */
function buildHouses(map, buildings) {
  const walls = new GeometryBuilder();
  const roofs = { red: new GeometryBuilder(), blue: new GeometryBuilder() };
  const trim = new GeometryBuilder(true);
  const H = WALL_HEIGHT;
  const o = ROOF_OVERHANG;
  for (const b of buildings) {
    const rng = createRng(map.seed).fork(`house-${b.x}-${b.y}`);
    const x0 = b.x;
    const x1 = b.x + b.w;
    const z0 = b.y;
    const z1 = b.y + b.d;
    const zm = (z0 + z1) / 2;
    // One texture spans the wall's height: v = 0 at the ground, 1 at the eaves.
    const wallUv = (len) => [[0, 1], [0, 0], [len, 0], [len, 1]];
    walls.quad([[x0, H, z1], [x0, 0, z1], [x1, 0, z1], [x1, H, z1]], wallUv(b.w));
    walls.quad([[x1, H, z1], [x1, 0, z1], [x1, 0, z0], [x1, H, z0]], wallUv(b.d));
    walls.quad([[x0, H, z0], [x0, 0, z0], [x0, 0, z1], [x0, H, z1]], wallUv(b.d));
    walls.quad([[x1, H, z0], [x1, 0, z0], [x0, 0, z0], [x0, H, z0]], wallUv(b.w));
    const ridge = H + ROOF_RISE;
    const eave = H - 0.15;
    // Gables in plain plaster.
    const gableUv = [[0, 0.55], [b.d, 0.55], [b.d / 2, 0.85]];
    walls.triangle([[x1, H, z1], [x1, H, z0], [x1, ridge - 0.05, zm]], gableUv);
    walls.triangle([[x0, H, z0], [x0, H, z1], [x0, ridge - 0.05, zm]], gableUv);
    const slope = Math.hypot(b.d / 2 + o, ridge - eave);
    const width = b.w + o * 2;
    const roofUv = [[0, slope], [0, 0], [width, 0], [width, slope]];
    const colour = b.roof === 'blue' ? 'blue' : 'red';
    roofs[colour].quad([[x0 - o, ridge, zm], [x0 - o, eave, z1 + o], [x1 + o, eave, z1 + o], [x1 + o, ridge, zm]], roofUv);
    roofs[colour].quad([[x1 + o, ridge, zm], [x1 + o, eave, z0 - o], [x0 - o, eave, z0 - o], [x0 - o, ridge, zm]], roofUv);
    const roofTrim = ROOF_TRIM[colour];
    // Ridge cap and fascia boards along the eaves.
    box(trim, [x0 - o - 0.02, ridge - 0.06, zm - 0.09], [x1 + o + 0.02, ridge + 0.07, zm + 0.09], roofTrim);
    trim.quad([[x0 - o, eave, z1 + o], [x0 - o, eave - 0.12, z1 + o], [x1 + o, eave - 0.12, z1 + o], [x1 + o, eave, z1 + o]], [[0, 1], [0, 0], [1, 0], [1, 1]], [0, 0, 1], scale(roofTrim, 0.85));
    // Timber corner posts.
    for (const [cx, cz] of [[x0, z1], [x1, z1], [x0, z0], [x1, z0]]) {
      box(trim, [cx - 0.08, 0.18, cz - 0.08], [cx + 0.08, H, cz + 0.08], WOOD);
    }
    // Door: frame, door with a lighter panel, knob and a stone step.
    const z = z1 + 0.012;
    const n = [0, 0, 1];
    const plain = [[0, 1], [0, 0], [1, 0], [1, 1]];
    const dx0 = b.doorX + 0.16;
    const dx1 = b.doorX + 0.84;
    trim.quad([[dx0 - 0.07, 1.42, z], [dx0 - 0.07, 0, z], [dx1 + 0.07, 0, z], [dx1 + 0.07, 1.42, z]], plain, n, FRAME);
    trim.quad([[dx0, 1.34, z + 0.004], [dx0, 0, z + 0.004], [dx1, 0, z + 0.004], [dx1, 1.34, z + 0.004]], plain, n, [scale(DOOR, 1.1), DOOR, DOOR, scale(DOOR, 1.1)]);
    trim.quad([[dx0 + 0.1, 1.18, z + 0.008], [dx0 + 0.1, 0.72, z + 0.008], [dx1 - 0.1, 0.72, z + 0.008], [dx1 - 0.1, 1.18, z + 0.008]], plain, n, scale(DOOR, 1.25));
    box(trim, [dx1 - 0.16, 0.62, z + 0.004], [dx1 - 0.09, 0.69, z + 0.05], srgb('#e8c25a'));
    box(trim, [dx0 - 0.12, 0, z1], [dx1 + 0.12, 0.08, z1 + 0.32], STONE);
    // Windows with white frames, cross bars and a sky reflection.
    const windows = [];
    if (b.w >= 4) windows.push(x0 + 0.45, x1 - 1.15);
    else windows.push(b.doorX + 0.5 < (x0 + x1) / 2 ? x1 - 1.0 : x0 + 0.3);
    for (const wx of windows) {
      if (Math.abs(wx + 0.35 - (b.doorX + 0.5)) < 0.9) continue;
      trim.quad([[wx - 0.07, 1.68, z], [wx - 0.07, 0.92, z], [wx + 0.77, 0.92, z], [wx + 0.77, 1.68, z]], plain, n, FRAME);
      trim.quad([[wx, 1.6, z + 0.004], [wx, 1.0, z + 0.004], [wx + 0.7, 1.0, z + 0.004], [wx + 0.7, 1.6, z + 0.004]], plain, n, [GLASS_TOP, GLASS_BOTTOM, GLASS_BOTTOM, GLASS_TOP]);
      trim.quad([[wx + 0.325, 1.6, z + 0.008], [wx + 0.325, 1.0, z + 0.008], [wx + 0.375, 1.0, z + 0.008], [wx + 0.375, 1.6, z + 0.008]], plain, n, FRAME);
      trim.quad([[wx, 1.325, z + 0.008], [wx, 1.275, z + 0.008], [wx + 0.7, 1.275, z + 0.008], [wx + 0.7, 1.325, z + 0.008]], plain, n, FRAME);
      // A flower box under the window.
      box(trim, [wx - 0.05, 0.84, z1], [wx + 0.75, 0.94, z1 + 0.16], WOOD);
      for (let f = 0; f < 5; f++) {
        const fx = wx + 0.05 + f * 0.15;
        box(trim, [fx - 0.045, 0.94, z1 + 0.04], [fx + 0.045, 1.02, z1 + 0.12], f % 2 ? srgb('#f06a8a') : srgb('#ffd34d'));
      }
    }
    // Some houses have a brick chimney on the back slope.
    if (rng.chance(0.6)) {
      const cx = x0 + b.w * rng.range(0.25, 0.75);
      const cz = zm - (b.d / 2) * 0.45;
      box(trim, [cx - 0.18, H + 0.4, cz - 0.18], [cx + 0.18, ridge + 0.45, cz + 0.18], BRICK);
      box(trim, [cx - 0.22, ridge + 0.45, cz - 0.22], [cx + 0.22, ridge + 0.55, cz + 0.22], scale(BRICK, 0.8));
    }
  }
  return { walls: walls.build(), red: roofs.red.build(), blue: roofs.blue.build(), trim: trim.build() };
}

/** Clumps of tall grass, one per tile, swaying in the wind. */
function tallGrass(map, rng, time) {
  const spots = [];
  for (let i = 0; i < map.tiles.length; i++) {
    if (map.tiles[i] === TILE.TALL_GRASS) spots.push([(i % map.size) + 0.5, Math.floor(i / map.size) + 0.5]);
  }
  const material = new MeshLambertMaterial({ vertexColors: true });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.time = time;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nuniform float time;').replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
#ifdef USE_INSTANCING
vec2 clumpAt = instanceMatrix[3].xz;
#else
vec2 clumpAt = vec2(0.0);
#endif
float gust = sin(time * 1.6 + clumpAt.x * 0.45 + clumpAt.y * 0.3) * 0.5 + sin(time * 2.7 + clumpAt.x * 1.3) * 0.25;
float bend = transformed.y * transformed.y * 0.35;
transformed.x += gust * bend;
transformed.z += gust * bend * 0.4;`,
    );
  };
  material.customProgramCacheKey = () => 'game-tall-grass';
  const geometry = grassClumpGeometry();
  const mesh = new InstancedMesh(geometry, material, Math.max(1, spots.length));
  mesh.count = spots.length;
  const m = new Matrix4();
  const q = new Quaternion();
  const s = new Vector3();
  const p = new Vector3();
  const up = new Vector3(0, 1, 0);
  spots.forEach(([x, y], i) => {
    p.set(x + rng.range(-0.12, 0.12), 0, y + rng.range(-0.12, 0.12));
    q.setFromAxisAngle(up, rng.range(0, Math.PI * 2));
    const k = rng.range(0.95, 1.25);
    s.set(k, k * rng.range(0.85, 1.15), k);
    mesh.setMatrixAt(i, m.compose(p, q, s));
  });
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingSphere();
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  mesh.name = 'tall-grass';
  return mesh;
}

/** A few flowers on a stem each; one geometry per petal colour. */
function flowerGeometry(petal, seed) {
  const r = createRng(seed);
  const parts = [];
  const add = (g, rgb) => {
    g.deleteAttribute('uv');
    const colours = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < colours.length; i += 3) colours.set(rgb, i);
    g.setAttribute('color', new BufferAttribute(colours, 3));
    parts.push(g);
  };
  for (let f = 0; f < 4; f++) {
    const x = r.range(-0.3, 0.3);
    const z = r.range(-0.3, 0.3);
    const h = r.range(0.12, 0.22);
    add(new CylinderGeometry(0.012, 0.015, h, 5).translate(x, h / 2, z), srgb('#3f7f2e'));
    add(new SphereGeometry(0.06, 10, 6).scale(1, 0.55, 1).translate(x, h, z), petal);
    add(new SphereGeometry(0.024, 6, 4).translate(x, h + 0.025, z), srgb('#f6c544'));
  }
  return mergeGeometries(parts);
}

function flowers(map, rng) {
  const group = new Group();
  const petals = [srgb('#ffffff'), srgb('#ff7a9c'), srgb('#ffd84a')];
  const spots = petals.map(() => []);
  for (let i = 0; i < map.tiles.length; i++) {
    if (map.tiles[i] === TILE.GRASS && rng.chance(0.06)) spots[rng.int(0, petals.length - 1)].push([(i % map.size) + 0.5, Math.floor(i / map.size) + 0.5]);
  }
  const material = new MeshLambertMaterial({ vertexColors: true });
  const m = new Matrix4();
  const q = new Quaternion();
  const up = new Vector3(0, 1, 0);
  petals.forEach((petal, k) => {
    if (!spots[k].length) return;
    const mesh = new InstancedMesh(flowerGeometry(petal, 90 + k), material, spots[k].length);
    spots[k].forEach(([x, y], i) => {
      q.setFromAxisAngle(up, rng.range(0, Math.PI * 2));
      mesh.setMatrixAt(i, m.compose(new Vector3(x + rng.range(-0.2, 0.2), 0, y + rng.range(-0.2, 0.2)), q, new Vector3(1, 1, 1)));
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    mesh.receiveShadow = true;
    mesh.name = 'flowers';
    group.add(mesh);
  });
  return group;
}

/** Adds the game-style island to `scene`. Returns { group, rooms, openness(id), update(elapsed, focus), dispose() }, as buildWorld(). */
export function buildGameWorld(scene, map, library) {
  const rng = createRng(map.seed).fork('gameWorld');
  const env = library.env;
  const group = new Group();
  group.name = 'world';
  const owned = [];
  const add = (mesh, { cast = false, receive = true } = {}) => {
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    group.add(mesh);
    return mesh;
  };
  const own = (texture) => {
    const copy = texture.clone();
    owned.push(copy);
    return copy;
  };

  add(new Mesh(buildBlendedGround(map), groundMaterial(env.grass.texture, env.path.texture)));

  const shore = buildShore(map);
  const cliffTexture = own(env.cliff.texture);
  add(new Mesh(shore.cliffs, new MeshLambertMaterial({ map: cliffTexture, vertexColors: true })), { receive: false });
  const foamTexture = own(env.foam.texture);
  foamTexture.wrapT = ClampToEdgeWrapping;
  const foamMaterial = new MeshBasicMaterial({ map: foamTexture, transparent: true, depthWrite: false, opacity: 0.85 });
  const foam = add(new Mesh(shore.foam, foamMaterial), { receive: false });
  foam.renderOrder = 1;

  const waterTexture = own(env.water.texture);
  waterTexture.repeat.set(260 / 4, 260 / 4);
  const water = new Mesh(new PlaneGeometry(260, 260), new MeshPhongMaterial({ map: waterTexture, specular: 0x5f7f99, shininess: 70 }));
  water.rotation.x = -Math.PI / 2;
  water.position.set(map.size / 2, WATER_LEVEL, map.size / 2);
  add(water, { receive: false });

  // Polyfork's houses where they loaded, else houses made here. Each house you can enter is a shell of its own.
  const polyfork = library.houses ? buildPolyforkHouses(map, library.houses.geometries) : null;
  let shells;
  if (polyfork) {
    if (polyfork.town) add(polyfork.town, { cast: true });
    shells = polyfork.shells;
  } else {
    const wallTexture = own(env.wall.texture);
    const redTexture = own(env.roof_red.texture);
    const blueTexture = own(env.roof_blue.texture);
    const meshesOf = (houses) => {
      const list = [];
      for (const [geometry, material] of [
        [houses.walls, new MeshLambertMaterial({ map: wallTexture })],
        [houses.red, new MeshLambertMaterial({ map: redTexture, side: DoubleSide })],
        [houses.blue, new MeshLambertMaterial({ map: blueTexture, side: DoubleSide })],
        [houses.trim, new MeshLambertMaterial({ vertexColors: true })],
      ]) {
        if (!geometry.index.count) {
          geometry.dispose();
          material.dispose();
          continue;
        }
        material.shadowSide = DoubleSide;
        const mesh = new Mesh(geometry, material);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        list.push(mesh);
      }
      return list;
    };
    for (const mesh of meshesOf(buildHouses(map, map.buildings.filter((b) => b.room < 0)))) group.add(mesh);
    shells = map.rooms.map((room) => {
      const shell = new Group();
      shell.name = `house-${room.id}`;
      for (const mesh of meshesOf(buildHouses(map, [map.buildings[room.building]]))) shell.add(mesh);
      return shell;
    });
  }
  for (const shell of shells) if (shell) group.add(shell);
  const rooms = buildRooms(map, shells);
  group.add(rooms.group);

  const treeSpots = map.trees.map((t) => [t.x + 0.5, t.y + 0.5]);
  group.add(buildProps(treeSpots, gamePropGeometries(), rng.fork('props')));
  const time = { value: 0 };
  group.add(tallGrass(map, rng.fork('grass'), time));
  group.add(flowers(map, rng.fork('flowers')));

  scene.add(group);
  let last = 0;
  return {
    group,
    rooms,
    /** How far each room's house has faded away, 0 to 1. */
    openness: rooms.openness,
    /** `focus`: the player's position { x, z }, which opens the room they are in or at the door of. */
    update(elapsed, focus) {
      if (focus) rooms.update(focus.x, focus.z, Math.max(0, elapsed - last));
      last = elapsed;
      time.value = elapsed;
      waterTexture.offset.set((elapsed * 0.012) % 1, (elapsed * 0.008) % 1);
      foamTexture.offset.x = (elapsed * 0.03) % 1;
      foamMaterial.opacity = 0.7 + Math.sin(elapsed * 1.3) * 0.15;
    },
    dispose() {
      scene.remove(group);
      group.traverse((object) => {
        // Prop geometry is shared by every match.
        if (!object.userData.sharedGeometry) object.geometry?.dispose();
        if (object.isInstancedMesh) object.dispose();
        object.material?.dispose();
      });
      for (const texture of owned) texture.dispose();
    },
  };
}
