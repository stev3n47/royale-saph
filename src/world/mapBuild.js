// Builds three.js meshes for a generated map in the HD-2D look: pixel-art textures in a lit 3D scene. The
// ground is one mesh over the island (terrain.js) whose grass, dirt and sand meet along edges that step in
// whole texels; the coast falls to the sea as sandy beaches and rock faces; the sea is shaded in texels too
// (water.js); houses (houses.js) and instanced crossed quads for trees and tall grass stand on it. Roughly ten
// draw calls for the whole island, plus a few for each house you can enter: it is drawn on its own, so it can
// fade away over its room (interiors.js) as the player walks in.
import {
  DoubleSide,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshDepthMaterial,
  MeshLambertMaterial,
  Quaternion,
  RGBADepthPacking,
  Vector3,
} from 'three';
import { createRng } from '../core/rng.js';
import { configurePixelTexture } from '../assets/pixelTexture.js';
import { CARD_STRETCH } from '../engine/spriteCard.js';
import { PPU } from '../engine/spriteAnim.js';
import { WALL_HEIGHT, WATER_LEVEL } from './dimensions.js';
import { buildGameWorld } from './gameWorld.js';
import { GeometryBuilder } from './geometryBuilder.js';
import { buildHgssHouses } from './hgssHouses.js';
import { buildHouses } from './houses.js';
import { buildRooms } from './interiors.js';
import { buildProps } from './props.js';
import { addSeeThrough, seeThroughFocus } from './seeThrough.js';
import { addWind, windDepthMaterial } from './wind.js';
import { NOISE_GLSL } from './shaderNoise.js';
import { buildGround, buildShore, groundMask, groundWeights, shoreField } from './terrain.js';
import { TILE } from './tiles.js';
import { createWater } from './water.js';

export { WATER_LEVEL };

const P = PPU.toFixed(1);

/** World units an env texture spans at PPU. */
const span = (entry) => (entry.width ?? entry.texture.image?.width ?? PPU) / PPU;

/**
 * The ground in whole texels: each fragment looks up the path and sand around it (groundMask()) at the centre
 * of its texel, so the edges step like hand-placed pixels, wander with a little noise, and grass darkens in a
 * rim a texel or two wide along them. Broad patches of sunnier and lusher grass meet in a dithered seam.
 */
function pixelGroundMaterial(env, textures, mask, maskSize) {
  const material = new MeshLambertMaterial({ map: textures.grass, vertexColors: true });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      pathMap: { value: textures.path },
      sandMap: { value: textures.sand },
      groundMask: { value: mask },
      maskSize: { value: maskSize },
      spans: { value: new Vector3(span(env.grass), span(env.path), span(env.sand)) },
    });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vGroundXZ;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvGroundXZ = (modelMatrix * vec4(transformed, 1.0)).xz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform sampler2D pathMap;
uniform sampler2D sandMap;
uniform sampler2D groundMask;
uniform float maskSize;
uniform vec3 spans;
varying vec2 vGroundXZ;
${NOISE_GLSL}`)
      .replace(
        '#include <map_fragment>',
        `{
vec2 cell = floor(vGroundXZ * ${P});
vec2 texel = (cell + 0.5) / ${P};
vec4 weights = texture2D(groundMask, (texel * 2.0 + 0.5) / maskSize);
float wobble = (worldNoise(texel * 1.9) - 0.5) * 0.34 + (worldNoise(texel * 6.1) - 0.5) * 0.14;
float pathEdge = weights.r + wobble;
float sandEdge = weights.g + wobble * 0.8 + (worldNoise(texel * 0.8) - 0.5) * 0.3;
vec2 flipZ = vec2(1.0, -1.0);
vec4 ground = texture2D(map, texel * flipZ / spans.x);
float patches = worldNoise(texel * 0.11) * 0.65 + worldNoise(texel * 0.37) * 0.35;
ground.rgb *= mix(vec3(1.06, 1.04, 0.84), vec3(0.88, 1.0, 0.94), step(0.5, patches + (bayer4(cell) - 0.5) * 0.08));
// A small flower on some tiles, each at a spot of its own, so they never repeat with the texture.
vec2 tile = floor(texel);
float pick = worldHash(tile * 1.37 + 0.5);
if (pick < 0.14) {
  vec2 spot = tile * ${P} + 4.0 + floor(vec2(worldHash(tile + 3.1), worldHash(tile + 7.9)) * 24.0);
  vec2 d = cell - spot;
  vec3 petal = pick < 0.05 ? vec3(0.95) : pick < 0.08 ? vec3(0.92, 0.3, 0.45) : pick < 0.11 ? vec3(0.43, 0.6, 0.97) : vec3(0.97, 0.76, 0.12);
  float petals = step(abs(d.x) + abs(d.y), 1.0) * (1.0 - step(abs(d.x) + abs(d.y), 0.0));
  if (d == vec2(0.0)) ground.rgb = pick < 0.11 ? vec3(0.97, 0.64, 0.06) : vec3(0.84, 0.25, 0.03);
  else if (petals > 0.5) ground.rgb = petal;
  else if (d.y == 2.0 && (d.x == 0.0 || d.x == 1.0)) ground.rgb *= 0.55;
}
ground.rgb *= 1.0 - step(0.41, max(pathEdge, sandEdge)) * 0.22;
ground = mix(ground, texture2D(sandMap, texel * flipZ / spans.z), step(0.5, sandEdge));
ground = mix(ground, texture2D(pathMap, texel * flipZ / spans.y), step(0.5, pathEdge));
diffuseColor *= ground;
}`,
      );
  };
  material.customProgramCacheKey = () => 'pixel-ground';
  return material;
}

/** The fall to the sea in whole texels: sand on beaches, rock on cliffs with a lip of grass, a darker wet band. */
function pixelShoreMaterial(env, textures) {
  const material = new MeshLambertMaterial({ map: textures.rock });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      sandMap: { value: textures.sand },
      grassMap: { value: textures.grass },
      spans: { value: new Vector3(span(env.cliff), span(env.sand), span(env.grass)) },
    });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float rock;\nvarying float vRock;\nvarying float vShoreY;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRock = rock;\nvShoreY = transformed.y;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform sampler2D sandMap;
uniform sampler2D grassMap;
uniform vec3 spans;
varying float vRock;
varying float vShoreY;
${NOISE_GLSL}`)
      .replace(
        '#include <map_fragment>',
        `{
vec2 cell = floor(vMapUv * ${P});
vec2 texel = (cell + 0.5) / ${P};
vec2 flipV = vec2(1.0, -1.0);
float rockMix = step(0.5, vRock + (worldNoise(texel * 3.0) - 0.5) * 0.35);
vec4 shore = mix(texture2D(sandMap, texel * flipV / spans.y), texture2D(map, texel * flipV / spans.x), rockMix);
float lip = step(texel.y, 0.07 + worldNoise(vec2(texel.x * 4.0, 0.0)) * 0.07) * rockMix;
shore = mix(shore, texture2D(grassMap, texel * flipV / spans.z) * vec4(0.82, 0.86, 0.8, 1.0), lip);
shore.rgb *= 1.0 - step(vShoreY, ${(WATER_LEVEL + 0.07).toFixed(2)}) * 0.3;
diffuseColor *= shore;
}`,
      );
  };
  material.customProgramCacheKey = () => 'pixel-shore';
  return material;
}

/** Two quads crossed at +/-45 degrees, so both face the fixed camera. */
function crossedQuads(width, height) {
  const builder = new GeometryBuilder();
  const n = new Vector3(0, 0.85, 0.53).normalize().toArray();
  for (const angle of [Math.PI / 4, -Math.PI / 4]) {
    const dx = (Math.cos(angle) * width) / 2;
    const dz = (-Math.sin(angle) * width) / 2;
    builder.quad(
      [[-dx, height, -dz], [-dx, 0, -dz], [dx, 0, dz], [dx, height, dz]],
      [[0, 1], [0, 0], [1, 0], [1, 1]],
      n,
    );
  }
  return builder.build();
}

/**
 * One upright quad facing the camera, taller by CARD_STRETCH so the 45-degree camera sees its texels square: the
 * sprite look's trees and grass, drawn as the sprites they are.
 */
function cardQuad(width, height) {
  const builder = new GeometryBuilder();
  const h = height * CARD_STRETCH;
  builder.quad([[-width / 2, h, 0], [-width / 2, 0, 0], [width / 2, 0, 0], [width / 2, h, 0]], [[0, 1], [0, 0], [1, 0], [1, 1]], new Vector3(0, 0.85, 0.53).normalize().toArray());
  return builder.build();
}

/** Flat quads on the ground, facing up: flowers and tufts. */
function decalQuad(width, depth) {
  const builder = new GeometryBuilder();
  builder.quad([[-width / 2, 0, -depth / 2], [-width / 2, 0, depth / 2], [width / 2, 0, depth / 2], [width / 2, 0, -depth / 2]], [[0, 1], [0, 0], [1, 0], [1, 1]], [0, 1, 0]);
  return builder.build();
}

/**
 * Crossed quads of a cut-out at each position, or camera-facing cards with `cards`. `wind` ({ time, strength,
 * key }) makes them sway, their tops stepping a whole texel at a time. Cards don't turn.
 */
function cutoutMesh(entry, positions, rng, { scale, castShadow, jitter = 0.08, wind = null, focus = null, cards = false }) {
  const geometry = (cards ? cardQuad : crossedQuads)(entry.width / PPU, entry.height / PPU);
  const material = new MeshLambertMaterial({ map: entry.texture, alphaTest: 0.5, transparent: false });
  material.shadowSide = DoubleSide;
  const mesh = new InstancedMesh(geometry, material, Math.max(1, positions.length));
  mesh.count = positions.length;
  const depth = { map: entry.texture, alphaTest: 0.5, side: DoubleSide };
  if (wind) {
    const options = { strength: wind.strength, step: 1 / PPU, key: wind.key };
    addWind(material, wind.time, options);
    mesh.customDepthMaterial = windDepthMaterial(wind.time, options, depth);
  } else {
    mesh.customDepthMaterial = new MeshDepthMaterial({ depthPacking: RGBADepthPacking, ...depth });
  }
  if (focus) addSeeThrough(material, focus);
  const m = new Matrix4();
  const q = new Quaternion();
  const s = new Vector3();
  const p = new Vector3();
  const up = new Vector3(0, 1, 0);
  positions.forEach(([x, y], i) => {
    const [sx, sy] = scale(rng);
    p.set(x + rng.range(-jitter, jitter), 0, y + rng.range(-jitter, jitter));
    q.setFromAxisAngle(up, cards ? 0 : rng.range(-0.15, 0.15));
    s.set(sx, sy, sx);
    mesh.setMatrixAt(i, m.compose(p, q, s));
  });
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingSphere();
  mesh.castShadow = castShadow;
  mesh.receiveShadow = true;
  return mesh;
}

/** Share of open grass tiles that get a patch of flowers or a tuft, in the sprite look. */
const DECOR_SHARE = 0.05;

/**
 * Flowers and tufts lying on the grass, HGSS-style: one instanced mesh per kind, on a few grass tiles, more of them
 * near paths and houses, where HGSS plants its flower beds.
 */
function decorMesh(map, decor, rng) {
  const group = new Group();
  group.name = 'decor';
  const kinds = [
    ['flowerRed', 3],
    ['flowerWhite', 3],
    ['tuft', 4],
  ].filter(([name]) => decor[name]);
  const total = kinds.reduce((sum, [, w]) => sum + w, 0);
  const spots = Object.fromEntries(kinds.map(([name]) => [name, []]));
  const near = (x, y, tile) => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => map.tiles[(y + dy) * map.size + x + dx] === tile);
  for (let y = 1; y < map.size - 1; y++) {
    for (let x = 1; x < map.size - 1; x++) {
      if (map.tiles[y * map.size + x] !== TILE.GRASS) continue;
      const share = DECOR_SHARE * (near(x, y, TILE.PATH) || near(x, y, TILE.BUILDING) ? 4 : 1);
      if (rng.next() >= share) continue;
      let pick = rng.next() * total;
      const [name] = kinds.find(([, w]) => (pick -= w) < 0) ?? kinds[0];
      spots[name].push([x + rng.range(0.25, 0.75), y + rng.range(0.25, 0.75)]);
    }
  }
  const m = new Matrix4();
  for (const [name] of kinds) {
    const entry = decor[name];
    const list = spots[name];
    if (!list.length) continue;
    const material = new MeshLambertMaterial({ map: entry.texture, alphaTest: 0.5 });
    const mesh = new InstancedMesh(decalQuad(entry.width / PPU, entry.height / PPU), material, list.length);
    list.forEach(([x, y], i) => mesh.setMatrixAt(i, m.makeTranslation(x, 0.012, y)));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    mesh.receiveShadow = true;
    mesh.name = `decor-${name}`;
    group.add(mesh);
  }
  return group;
}

/**
 * Adds the island to `scene`. Returns { group, rooms, openness(id), update(elapsed, player), dispose() }:
 * `player`, their { x, z }, opens the room they are in or at the door of and clears the trees between them
 * and the camera; openness(id) says how far that room's house has faded away, 0 to 1.
 */
export function buildWorld(scene, map, library) {
  if (library.style === 'game') return buildGameWorld(scene, map, library);
  const rng = createRng(map.seed).fork('mapBuild');
  const env = library.env;
  const group = new Group();
  group.name = 'world';
  const owned = []; // textures cloned here, disposed with the world

  const add = (mesh, { cast = false, receive = true } = {}) => {
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    group.add(mesh);
    return mesh;
  };
  // Env textures are shared by every match: clone the ones this world repeats or rescales.
  const own = (entry, repeatX = 1, repeatY = repeatX) => {
    const texture = configurePixelTexture(entry.texture.clone(), { repeat: true });
    texture.repeat.set(repeatX, repeatY);
    owned.push(texture);
    return texture;
  };
  const sandEntry = env.sand ?? env.path;
  const textures = { grass: own(env.grass), path: own(env.path), sand: own(sandEntry), rock: own(env.cliff) };

  const weights = groundWeights(map);
  const ground = buildGround(map, weights);
  const mask = groundMask(weights);
  owned.push(mask);
  add(new Mesh(ground.geometry, pixelGroundMaterial({ ...env, sand: sandEntry }, textures, mask, weights.n))).name = 'ground';
  add(new Mesh(buildShore(map, ground), pixelShoreMaterial({ ...env, sand: sandEntry }, textures))).name = 'shore';
  const field = shoreField(map);
  owned.push(field);
  const sea = createWater(map, field, { pixel: true });
  group.add(sea.mesh);

  // Walls take v from 0 at the ground to 1 at the eaves and u in world units; roofs both in world units.
  const wallTexture = own(env.wall, 1 / span(env.wall), (WALL_HEIGHT * PPU) / (env.wall.height ?? PPU));
  const redTexture = own(env.roof_red, 1 / span(env.roof_red), 1 / span(env.roof_red));
  const blueTexture = own(env.roof_blue, 1 / span(env.roof_blue), 1 / span(env.roof_blue));
  // The sprite look's HGSS buildings where they loaded; else houses made here.
  const hgss = library.hgssHouses ? buildHgssHouses(map, library.hgssHouses.geometries) : null;
  // The houses you cannot enter in four meshes; each you can in meshes of its own, a shell over its room.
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
  let shells;
  if (hgss) {
    if (hgss.town) group.add(hgss.town);
    shells = map.rooms.map((room) => hgss.shells[room.id] ?? new Group());
    for (const shell of shells) group.add(shell);
  } else {
    for (const mesh of meshesOf(buildHouses(map, map.buildings.filter((b) => b.room < 0)))) group.add(mesh);
    shells = map.rooms.map((room) => {
      const shell = new Group();
      shell.name = `house-${room.id}`;
      for (const mesh of meshesOf(buildHouses(map, [map.buildings[room.building]]))) shell.add(mesh);
      group.add(shell);
      return shell;
    });
  }
  const rooms = buildRooms(map, shells);
  group.add(rooms.group);

  const time = { value: 0 };
  const focus = seeThroughFocus();
  const treeSpots = map.trees.map((t) => [t.x + 0.5, t.y + 0.5]);
  const props = library.props?.geometries ?? {};
  // The sprite look draws trees and grass as the sprites they are: cards facing the camera, at their own size.
  const cards = library.style === 'sprites';
  if (Object.keys(props).length) {
    group.add(buildProps(treeSpots, props, rng.fork('props'), { time, focus }));
  } else if (cards) {
    const wind = { time, strength: 0.008, key: 'tree-card' };
    // Back rows first, so a forest's cards stack like the sprites they are.
    treeSpots.sort((a, b) => a[1] - b[1]);
    group.add(cutoutMesh(env.tree, treeSpots, rng, { scale: (r) => { const k = r.range(1.2, 1.4); return [k, k]; }, castShadow: true, jitter: 0.12, wind, focus, cards }));
  } else {
    const wind = { time, strength: 0.012, key: 'tree-cutout' };
    group.add(cutoutMesh(env.tree, treeSpots, rng, { scale: (r) => [r.range(0.9, 1.15), r.range(0.9, 1.15)], castShadow: true, wind, focus }));
  }
  const grassSpots = [];
  for (let i = 0; i < map.tiles.length; i++) {
    if (map.tiles[i] === TILE.TALL_GRASS) grassSpots.push([(i % map.size) + 0.5, Math.floor(i / map.size) + 0.5]);
  }
  if (cards) {
    // A row of tufts per tile, half a tile apart, so the field reads as HGSS's tall grass.
    const rows = grassSpots.flatMap(([x, y]) => [[x, y - 0.25], [x, y + 0.25]]);
    const grassWind = { time, strength: 0.05, key: 'tall-grass-card' };
    group.add(cutoutMesh(env.tall_grass, rows, rng, { scale: (r) => [r.range(1.0, 1.1), r.range(0.8, 1.0)], castShadow: false, jitter: 0.04, wind: grassWind, cards }));
    if (library.decor) group.add(decorMesh(map, library.decor, rng.fork('decor')));
  } else {
    const grassWind = { time, strength: 0.09, key: 'tall-grass-cutout' };
    group.add(cutoutMesh(env.tall_grass, grassSpots, rng, { scale: (r) => [r.range(0.95, 1.25), r.range(0.45, 0.7)], castShadow: false, jitter: 0.22, wind: grassWind }));
  }

  scene.add(group);
  let last = 0;
  return {
    group,
    rooms,
    openness: rooms.openness,
    update(elapsed, player) {
      if (player) {
        rooms.update(player.x, player.z, Math.max(0, elapsed - last));
        focus.value.set(player.x, player.z);
      }
      last = elapsed;
      time.value = elapsed;
      sea.update(elapsed);
    },
    dispose() {
      scene.remove(group);
      group.traverse((object) => {
        // Prop geometry belongs to the library and is reused by the next match.
        if (!object.userData.sharedGeometry) object.geometry?.dispose();
        if (object.isInstancedMesh) object.dispose(); // frees the per-instance buffers
        if (!object.userData.sharedMaterial) object.material?.dispose();
        object.customDepthMaterial?.dispose();
      });
      for (const texture of owned) texture.dispose();
    },
  };
}
