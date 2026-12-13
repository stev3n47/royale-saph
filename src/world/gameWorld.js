// The island in the game-style look, beside the Pokémon 3D API models: smooth textures with mipmaps, a
// coast drawn as an outline through the tiles (terrain.js) that falls to the sea as sandy beaches and rock
// faces, paths that blend into the grass with an uneven edge, a sea that is turquoise over the sand and deep
// blue further out (water.js), Polyfork's houses (polyforkHouses.js; houses made in houses.js when those
// don't load), rounded trees and swaying clumps of tall grass. The houses you can enter are drawn on their
// own, so each can fade away over its room (interiors.js) as the player walks in. Same map, same footprint
// and roughly the same draw calls as the HD-2D island (mapBuild.js).
import {
  BufferAttribute,
  CylinderGeometry,
  DoubleSide,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshLambertMaterial,
  Quaternion,
  SphereGeometry,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createRng } from '../core/rng.js';
import { WATER_LEVEL } from './dimensions.js';
import { gamePropGeometries, grassClumpGeometry } from './gameProps.js';
import { buildHouses } from './houses.js';
import { buildRooms } from './interiors.js';
import { buildPolyforkHouses } from './polyforkHouses.js';
import { buildProps } from './props.js';
import { NOISE_GLSL } from './shaderNoise.js';
import { GROUND_REPEAT, buildGround, buildShore, shoreField } from './terrain.js';
import { TILE } from './tiles.js';
import { createWater } from './water.js';

/** World units one repeat of the rock and sand on the shore spans. */
const SHORE_REPEAT = 2;

const srgb = (h) => [1, 3, 5].map((i) => Math.pow(parseInt(h.slice(i, i + 2), 16) / 255, 2.2));

/**
 * Grass where the path and sand weights are 0; sand, then dirt, where they rise past one half, along an
 * uneven, slightly worn edge. Broad patches of sunnier and lusher grass break up the green.
 */
function groundMaterial(grass, path, sand) {
  const material = new MeshLambertMaterial({ map: grass, vertexColors: true });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.pathMap = { value: path };
    shader.uniforms.sandMap = { value: sand };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float pathWeight;\nattribute float sandWeight;\nvarying float vPathWeight;\nvarying float vSandWeight;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvPathWeight = pathWeight;\nvSandWeight = sandWeight;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform sampler2D pathMap;
uniform sampler2D sandMap;
varying float vPathWeight;
varying float vSandWeight;
${NOISE_GLSL}`)
      .replace(
        '#include <map_fragment>',
        `{
vec2 groundUv = vMapUv * ${GROUND_REPEAT.toFixed(1)};
float wobble = (worldNoise(groundUv * 2.3) - 0.5) * 0.36 + (worldNoise(groundUv * 7.1) - 0.5) * 0.14;
float edge = vPathWeight + wobble;
float pathMix = smoothstep(0.44, 0.56, edge);
float sandEdge = vSandWeight + wobble * 0.8 + (worldNoise(groundUv * 0.8) - 0.5) * 0.3;
float sandMix = smoothstep(0.42, 0.58, sandEdge);
vec4 grassTexel = texture2D(map, vMapUv);
float patches = worldNoise(groundUv * 0.11) * 0.65 + worldNoise(groundUv * 0.37) * 0.35;
grassTexel.rgb *= mix(vec3(1.07, 1.04, 0.8), vec3(0.86, 1.0, 0.93), smoothstep(0.32, 0.68, patches));
grassTexel.rgb *= 1.0 - smoothstep(0.2, 0.46, max(edge, sandEdge)) * 0.2;
vec4 ground = mix(grassTexel, texture2D(sandMap, vMapUv), sandMix);
ground = mix(ground, texture2D(pathMap, vMapUv), pathMix);
diffuseColor *= ground;
}`,
      );
  };
  material.customProgramCacheKey = () => 'game-ground';
  return material;
}

/** The fall to the sea: sand where it is a beach, rock where it is a cliff, both darker where wet. */
function shoreMaterial(rock, sand) {
  const material = new MeshLambertMaterial({ map: rock });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.sandMap = { value: sand };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float rock;\nvarying float vRock;\nvarying float vShoreY;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRock = rock;\nvShoreY = transformed.y;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform sampler2D sandMap;
varying float vRock;
varying float vShoreY;
${NOISE_GLSL}`)
      .replace(
        '#include <map_fragment>',
        `{
float rockMix = smoothstep(0.35, 0.65, vRock + (worldNoise(vMapUv * 7.0) - 0.5) * 0.3);
vec4 sandTexel = texture2D(sandMap, vMapUv * ${(SHORE_REPEAT / GROUND_REPEAT).toFixed(4)});
vec4 shore = mix(sandTexel, texture2D(map, vMapUv), rockMix);
shore.rgb *= mix(1.0, 0.6, smoothstep(${(WATER_LEVEL + 0.14).toFixed(2)}, ${(WATER_LEVEL - 0.04).toFixed(2)}, vShoreY));
diffuseColor *= shore;
}`,
      );
  };
  material.customProgramCacheKey = () => 'game-shore';
  return material;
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

  const sand = env.sand?.texture ?? env.path.texture;
  const ground = buildGround(map);
  add(new Mesh(ground.geometry, groundMaterial(env.grass.texture, env.path.texture, sand))).name = 'ground';
  const rockTexture = own(env.cliff.texture);
  rockTexture.repeat.set(1 / SHORE_REPEAT, 1 / SHORE_REPEAT);
  add(new Mesh(buildShore(map, ground), shoreMaterial(rockTexture, sand))).name = 'shore';
  const field = shoreField(map);
  owned.push(field);
  const sea = createWater(map, field);
  group.add(sea.mesh);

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
      sea.update(elapsed);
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
