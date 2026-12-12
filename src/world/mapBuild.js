// Builds three.js meshes for a generated map: one merged mesh per ground
// texture, cliff faces, a water plane, merged buildings, and instanced crossed
// quads for trees and tall grass. Roughly ten draw calls for the whole island.
import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshDepthMaterial,
  MeshLambertMaterial,
  PlaneGeometry,
  Quaternion,
  RGBADepthPacking,
  Vector3,
} from 'three';
import { createRng } from '../core/rng.js';
import { configurePixelTexture } from '../assets/pixelTexture.js';
import { PPU } from '../engine/spriteAnim.js';
import { buildProps } from './props.js';
import { TILE } from './tiles.js';

export const WATER_LEVEL = -0.45;
const CLIFF_DEPTH = 1.0;
const WALL_HEIGHT = 2.0;
const ROOF_RISE = 1.1;
const ROOF_OVERHANG = 0.3;

/** Collects quads and triangles into one indexed BufferGeometry. */
class GeometryBuilder {
  constructor(withColour = false) {
    this.position = [];
    this.normal = [];
    this.uv = [];
    this.colour = withColour ? [] : null;
    this.index = [];
  }

  /** Corners go top-left, bottom-left, bottom-right, top-right as seen from the front. */
  quad(corners, uvs, normal = null, colour = [1, 1, 1]) {
    this.polygon(corners, uvs, normal, colour, [0, 1, 2, 0, 2, 3]);
  }

  triangle(corners, uvs, normal = null, colour = [1, 1, 1]) {
    this.polygon(corners, uvs, normal, colour, [0, 1, 2]);
  }

  polygon(corners, uvs, normal, colour, order) {
    const base = this.position.length / 3;
    const n = normal ?? faceNormal(corners);
    corners.forEach((p, i) => {
      this.position.push(p[0], p[1], p[2]);
      this.normal.push(n[0], n[1], n[2]);
      this.uv.push(uvs[i][0], uvs[i][1]);
      if (this.colour) this.colour.push(colour[0], colour[1], colour[2]);
    });
    for (const i of order) this.index.push(base + i);
  }

  build() {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(this.position), 3));
    geometry.setAttribute('normal', new BufferAttribute(new Float32Array(this.normal), 3));
    geometry.setAttribute('uv', new BufferAttribute(new Float32Array(this.uv), 2));
    if (this.colour) geometry.setAttribute('color', new BufferAttribute(new Float32Array(this.colour), 3));
    const vertexCount = this.position.length / 3;
    geometry.setIndex(new BufferAttribute(vertexCount > 65535 ? new Uint32Array(this.index) : new Uint16Array(this.index), 1));
    geometry.computeBoundingSphere();
    return geometry;
  }
}

function faceNormal([a, b, c]) {
  const ab = new Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const ac = new Vector3(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
  return ab.cross(ac).normalize().toArray();
}

const repeating = (texture) => configurePixelTexture(texture.clone(), { repeat: true });

function buildGround(map, rng) {
  const grass = new GeometryBuilder(true);
  const path = new GeometryBuilder(true);
  const cliffs = new GeometryBuilder();
  const { size, tiles } = map;
  const isWater = (x, y) => x < 0 || y < 0 || x >= size || y >= size || tiles[y * size + x] === TILE.WATER;
  const D = -CLIFF_DEPTH;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const tile = tiles[y * size + x];
      if (tile === TILE.WATER) continue;
      if (tile !== TILE.BUILDING) {
        const flip = rng.chance(0.5);
        const u0 = flip ? 1 : 0;
        const u1 = flip ? 0 : 1;
        const shade = (tile === TILE.TALL_GRASS ? 0.86 : 1) * (0.95 + rng.next() * 0.08);
        const target = tile === TILE.PATH ? path : grass;
        target.quad(
          [[x, 0, y], [x, 0, y + 1], [x + 1, 0, y + 1], [x + 1, 0, y]],
          [[u0, 1], [u0, 0], [u1, 0], [u1, 1]],
          [0, 1, 0],
          [shade, shade, shade],
        );
      }
      const faceUv = [[0, 1], [0, 0], [1, 0], [1, 1]];
      // Cliff faces where land meets water. North faces never face the camera, so they are skipped.
      if (isWater(x, y + 1)) cliffs.quad([[x, 0, y + 1], [x, D, y + 1], [x + 1, D, y + 1], [x + 1, 0, y + 1]], faceUv, [0, 0, 1]);
      if (isWater(x + 1, y)) cliffs.quad([[x + 1, 0, y + 1], [x + 1, D, y + 1], [x + 1, D, y], [x + 1, 0, y]], faceUv, [1, 0, 0]);
      if (isWater(x - 1, y)) cliffs.quad([[x, 0, y], [x, D, y], [x, D, y + 1], [x, 0, y + 1]], faceUv, [-1, 0, 0]);
    }
  }
  return { grass: grass.build(), path: path.build(), cliffs: cliffs.build() };
}

function buildBuildings(map) {
  const walls = new GeometryBuilder();
  const roofs = { red: new GeometryBuilder(), blue: new GeometryBuilder() };
  const details = new GeometryBuilder(true);
  const H = WALL_HEIGHT;
  const o = ROOF_OVERHANG;
  for (const b of map.buildings) {
    const x0 = b.x;
    const x1 = b.x + b.w;
    const z0 = b.y;
    const z1 = b.y + b.d;
    const zm = (z0 + z1) / 2;
    const wallUv = (len) => [[0, H], [0, 0], [len, 0], [len, H]];
    walls.quad([[x0, H, z1], [x0, 0, z1], [x1, 0, z1], [x1, H, z1]], wallUv(b.w)); // south
    walls.quad([[x1, H, z1], [x1, 0, z1], [x1, 0, z0], [x1, H, z0]], wallUv(b.d)); // east
    walls.quad([[x0, H, z0], [x0, 0, z0], [x0, 0, z1], [x0, H, z1]], wallUv(b.d)); // west
    walls.quad([[x1, H, z0], [x1, 0, z0], [x0, 0, z0], [x0, H, z0]], wallUv(b.w)); // north
    const ridge = H + ROOF_RISE;
    const eave = H - 0.15;
    walls.triangle([[x1, H, z1], [x1, H, z0], [x1, ridge - 0.05, zm]], [[0, H], [b.d, H], [b.d / 2, ridge]]);
    walls.triangle([[x0, H, z0], [x0, H, z1], [x0, ridge - 0.05, zm]], [[0, H], [b.d, H], [b.d / 2, ridge]]);
    const slope = Math.hypot(b.d / 2 + o, ridge - eave);
    const width = b.w + o * 2;
    const roofUv = [[0, slope], [0, 0], [width, 0], [width, slope]];
    const roof = roofs[b.roof] ?? roofs.red;
    roof.quad([[x0 - o, ridge, zm], [x0 - o, eave, z1 + o], [x1 + o, eave, z1 + o], [x1 + o, ridge, zm]], roofUv);
    roof.quad([[x1 + o, ridge, zm], [x1 + o, eave, z0 - o], [x0 - o, eave, z0 - o], [x0 - o, ridge, zm]], roofUv);
    // Door and windows on the south wall.
    const z = z1 + 0.01;
    const n = [0, 0, 1];
    const plain = [[0, 1], [0, 0], [1, 0], [1, 1]];
    const door = [0.36, 0.23, 0.16];
    details.quad([[b.doorX + 0.18, 1.3, z], [b.doorX + 0.18, 0, z], [b.doorX + 0.82, 0, z], [b.doorX + 0.82, 1.3, z]], plain, n, door);
    if (b.w >= 4) {
      for (const wx of [x0 + 0.45, x1 - 1.15]) {
        if (Math.abs(wx + 0.35 - (b.doorX + 0.5)) < 0.9) continue;
        details.quad([[wx - 0.06, 1.66, z], [wx - 0.06, 0.94, z], [wx + 0.76, 0.94, z], [wx + 0.76, 1.66, z]], plain, n, [0.3, 0.22, 0.18]);
        details.quad([[wx, 1.6, z + 0.005], [wx, 1.0, z + 0.005], [wx + 0.7, 1.0, z + 0.005], [wx + 0.7, 1.6, z + 0.005]], plain, n, [0.62, 0.84, 0.96]);
      }
    }
  }
  return { walls: walls.build(), red: roofs.red.build(), blue: roofs.blue.build(), details: details.build() };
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

function cutoutMesh(entry, positions, rng, { scale, castShadow, jitter = 0.08 }) {
  const geometry = crossedQuads(entry.width / PPU, entry.height / PPU);
  const material = new MeshLambertMaterial({ map: entry.texture, alphaTest: 0.5, transparent: false });
  material.shadowSide = DoubleSide;
  const mesh = new InstancedMesh(geometry, material, Math.max(1, positions.length));
  mesh.count = positions.length;
  mesh.customDepthMaterial = new MeshDepthMaterial({ depthPacking: RGBADepthPacking, map: entry.texture, alphaTest: 0.5, side: DoubleSide });
  const m = new Matrix4();
  const q = new Quaternion();
  const s = new Vector3();
  const p = new Vector3();
  const up = new Vector3(0, 1, 0);
  positions.forEach(([x, y], i) => {
    const [sx, sy] = scale(rng);
    p.set(x + rng.range(-jitter, jitter), 0, y + rng.range(-jitter, jitter));
    q.setFromAxisAngle(up, rng.range(-0.15, 0.15));
    s.set(sx, sy, sx);
    mesh.setMatrixAt(i, m.compose(p, q, s));
  });
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingSphere();
  mesh.castShadow = castShadow;
  mesh.receiveShadow = true;
  return mesh;
}

/** Adds the island to `scene`. Returns { group, update(elapsed), dispose() }. */
export function buildWorld(scene, map, library) {
  const rng = createRng(map.seed).fork('mapBuild');
  const env = library.env;
  const group = new Group();
  group.name = 'world';
  const owned = []; // textures cloned here, disposed with the world

  const ground = buildGround(map, rng);
  const lambert = (texture, extra = {}) => new MeshLambertMaterial({ map: texture, ...extra });
  const add = (mesh, { cast = false, receive = true } = {}) => {
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    group.add(mesh);
    return mesh;
  };
  add(new Mesh(ground.grass, lambert(env.grass.texture, { vertexColors: true })));
  add(new Mesh(ground.path, lambert(env.path.texture, { vertexColors: true })));
  add(new Mesh(ground.cliffs, lambert(env.cliff.texture)), { receive: false });

  const waterTexture = repeating(env.water.texture);
  waterTexture.repeat.set(260, 260);
  owned.push(waterTexture);
  const water = new Mesh(new PlaneGeometry(260, 260), lambert(waterTexture));
  water.rotation.x = -Math.PI / 2;
  water.position.set(map.size / 2, WATER_LEVEL, map.size / 2);
  add(water, { receive: false });

  const houses = buildBuildings(map);
  const wallTexture = repeating(env.wall.texture);
  const redTexture = repeating(env.roof_red.texture);
  const blueTexture = repeating(env.roof_blue.texture);
  owned.push(wallTexture, redTexture, blueTexture);
  for (const [geometry, material] of [
    [houses.walls, lambert(wallTexture)],
    [houses.red, lambert(redTexture)],
    [houses.blue, lambert(blueTexture)],
    [houses.details, new MeshLambertMaterial({ vertexColors: true })],
  ]) {
    material.shadowSide = DoubleSide;
    add(new Mesh(geometry, material), { cast: geometry !== houses.details });
  }

  const treeSpots = map.trees.map((t) => [t.x + 0.5, t.y + 0.5]);
  const props = library.props?.geometries ?? {};
  if (Object.keys(props).length) {
    group.add(buildProps(treeSpots, props, rng.fork('props')));
  } else {
    group.add(cutoutMesh(env.tree, treeSpots, rng, { scale: (r) => [r.range(0.9, 1.15), r.range(0.9, 1.15)], castShadow: true }));
  }
  const grassSpots = [];
  for (let i = 0; i < map.tiles.length; i++) {
    if (map.tiles[i] === TILE.TALL_GRASS) grassSpots.push([(i % map.size) + 0.5, Math.floor(i / map.size) + 0.5]);
  }
  group.add(cutoutMesh(env.tall_grass, grassSpots, rng, { scale: (r) => [r.range(0.95, 1.25), r.range(0.45, 0.7)], castShadow: false, jitter: 0.22 }));

  scene.add(group);
  return {
    group,
    update(elapsed) {
      waterTexture.offset.set((elapsed * 0.04) % 1, (elapsed * 0.025) % 1);
    },
    dispose() {
      scene.remove(group);
      group.traverse((object) => {
        // Prop geometry belongs to the library and is reused by the next match.
        if (!object.userData.sharedGeometry) object.geometry?.dispose();
        if (object.isInstancedMesh) object.dispose(); // frees the per-instance buffers
        object.material?.dispose();
        object.customDepthMaterial?.dispose();
      });
      for (const texture of owned) texture.dispose();
    },
  };
}
