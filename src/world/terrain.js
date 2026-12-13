// The island's land, shared by both looks. The map is a grid of tiles, but the coast is drawn as an outline
// through it: marching squares over the tile centres cut each convex corner and fill each concave one at 45
// degrees, so a staircase of tiles reads as a diagonal shore. Along that outline the land falls to the sea,
// as a sandy beach or a rock face as a slow noise ('rockiness') says. The ground carries, at each vertex of a
// half-tile grid, how much path and sand are around it; a field of distances to the outline shades the water.
import { BufferAttribute, BufferGeometry, ClampToEdgeWrapping, DataTexture, LinearFilter, RedFormat, RGBAFormat, UnsignedByteType } from 'three';
import { tileFbm, tileNoise } from '../assets/gameTextures.js';
import { WATER_LEVEL } from './dimensions.js';
import { TILE } from './tiles.js';

/** World units one repeat of the ground's uv spans (the game-style look's ground textures). */
export const GROUND_REPEAT = 3;
/** Shore field samples per tile, and the distance (world units) at which it stops counting. */
export const SHORE_RES = 4;
export const SHORE_MAX = 8;

// The fall to the sea, from the edge of the land outwards: [offset, height] of two rings below the edge, for a
// beach (rockiness 0) and a rock face (1). A beach meets the water about 0.35 out, under half a tile.
const BEACH = [[0.36, WATER_LEVEL + 0.05], [0.62, -0.95]];
const ROCK = [[0.04, WATER_LEVEL - 0.05], [0.1, -1.0]];

const smoothstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

const isLand = (map, tx, ty) => tx >= 0 && ty >= 0 && tx < map.size && ty < map.size && map.tiles[ty * map.size + tx] !== TILE.WATER;

/**
 * Whether world (x, z) is inside the coast outline. A tile's quarter towards a corner is cut away when both
 * tiles beside it there are water, and a water tile's quarter is filled when the other three are land.
 */
export function coastTest(map) {
  return (x, z) => {
    const tx = Math.floor(x);
    const ty = Math.floor(z);
    const fx = x - tx;
    const fy = z - ty;
    const sx = fx >= 0.5 ? 1 : -1;
    const sy = fy >= 0.5 ? 1 : -1;
    const a = isLand(map, tx + sx, ty);
    const b = isLand(map, tx, ty + sy);
    // How far into the quarter, towards its outer corner: 0 on the tile's centre lines, 0.5 at its edges.
    const reach = Math.abs(fx - 0.5) + Math.abs(fy - 0.5);
    if (isLand(map, tx, ty)) return a || b || reach < 0.5;
    return a && b && isLand(map, tx + sx, ty + sy) && reach > 0.5;
  };
}

/** Rockiness in [0, 1] at world (x, z): 0 a sandy beach, 1 a rock face. Stretches of each run a dozen tiles or more. */
export function rockiness(map) {
  const field = tileFbm(`coast-${map.seed}`, 5, 2);
  return (x, z) => smoothstep(0.47, 0.6, field(x / map.size, z / map.size));
}

/** Chebyshev distance from each tile to the nearest water tile (0 for water), capped at `cap`. */
function distanceToWater(map, cap) {
  const { size, tiles } = map;
  const dist = new Uint8Array(size * size).fill(cap);
  const queue = new Int32Array(size * size);
  let head = 0;
  let tail = 0;
  for (let i = 0; i < tiles.length; i++) {
    if (tiles[i] === TILE.WATER) {
      dist[i] = 0;
      queue[tail++] = i;
    }
  }
  while (head < tail) {
    const i = queue[head++];
    const d = dist[i] + 1;
    if (d >= cap) continue;
    const x = i % size;
    const y = (i - x) / size;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
        const j = ny * size + nx;
        if (dist[j] > d) {
          dist[j] = d;
          queue[tail++] = j;
        }
      }
    }
  }
  return dist;
}

/**
 * Per-vertex values on the half-tile grid ((2 * size + 1) squared vertices, vertex (i, j) at world (i/2, j/2)),
 * from the land tiles that touch each vertex: four at a tile corner, two on an edge, one in the middle.
 * `path` and `sand` are 0 to 1; `colour` darkens tall grass, the ground under trees and around houses, and
 * shifts gently across the island.
 */
export function groundWeights(map, { seed = map.seed } = {}) {
  const { size } = map;
  const n = size * 2 + 1;
  const toWater = distanceToWater(map, 4);
  const rock = rockiness(map);
  const broad = tileNoise(12, `ground-${seed}`);
  const path = new Float32Array(n * n);
  const sand = new Float32Array(n * n);
  const colour = new Float32Array(n * n * 3);
  for (let j = 0; j < n; j++) {
    const ys = j % 2 ? [(j - 1) / 2] : [j / 2 - 1, j / 2];
    for (let i = 0; i < n; i++) {
      const xs = i % 2 ? [(i - 1) / 2] : [i / 2 - 1, i / 2];
      let land = 0;
      let paths = 0;
      let shore = 0;
      let tall = 0;
      let tree = 0;
      let house = 0;
      for (const ty of ys) {
        for (const tx of xs) {
          if (!isLand(map, tx, ty)) continue;
          const k = ty * size + tx;
          const t = map.tiles[k];
          land++;
          paths += t === TILE.PATH ? 1 : 0;
          shore += toWater[k] === 1 ? 1 : toWater[k] === 2 ? 0.3 : 0;
          tall += t === TILE.TALL_GRASS ? 1 : 0;
          tree += t === TILE.TREE ? 1 : 0;
          house += t === TILE.BUILDING || t === TILE.FLOOR ? 1 : 0;
        }
      }
      land = Math.max(1, land);
      const x = i / 2;
      const z = j / 2;
      const k = j * n + i;
      path[k] = paths / land;
      sand[k] = (shore / land) * (1 - rock(x, z));
      const shift = 0.9 + broad(x / size, z / size) * 0.2;
      const shade = shift * (1 - (tree / land) * 0.2) * (1 - (house / land) * 0.3);
      const tallness = tall / land;
      colour[k * 3] = shade * (1 - tallness * 0.3);
      colour[k * 3 + 1] = shade * (1 - tallness * 0.18);
      colour[k * 3 + 2] = shade * (1 - tallness * 0.32);
    }
  }
  return { n, path, sand, colour };
}

/**
 * The ground: one mesh on the half-tile grid over the land inside the coast outline (coastTest()), with
 * `pathWeight` and `sandWeight` per vertex and a colour (groundWeights()). Its uv is world (x, -z) over
 * GROUND_REPEAT. Returns the geometry and the outline: `edges`, pairs of vertex indices with the land on
 * their left as seen from above, and `next`, each outline vertex's following one.
 */
export function buildGround(map, weights = groundWeights(map)) {
  const { size } = map;
  const { n } = weights;
  const index = new Int32Array(n * n).fill(-1);
  const position = [];
  const uv = [];
  const colour = [];
  const pathWeight = [];
  const sandWeight = [];
  const vertex = (i, j) => {
    const k = j * n + i;
    if (index[k] >= 0) return index[k];
    const x = i / 2;
    const z = j / 2;
    position.push(x, 0, z);
    uv.push(x / GROUND_REPEAT, -z / GROUND_REPEAT);
    colour.push(weights.colour[k * 3], weights.colour[k * 3 + 1], weights.colour[k * 3 + 2]);
    pathWeight.push(weights.path[k]);
    sandWeight.push(weights.sand[k]);
    index[k] = position.length / 3 - 1;
    return index[k];
  };
  const triangles = [];
  // Wound so that the face points up (+y).
  const tri = (a, b, c) => {
    const [ax, az] = [position[a * 3], position[a * 3 + 2]];
    const cross = (position[b * 3 + 2] - az) * (position[c * 3] - ax) - (position[b * 3] - ax) * (position[c * 3 + 2] - az);
    if (cross > 0) triangles.push(a, b, c);
    else triangles.push(a, c, b);
  };
  for (let ty = 0; ty < size; ty++) {
    for (let tx = 0; tx < size; tx++) {
      const land = isLand(map, tx, ty);
      for (const qy of [0, 1]) {
        for (const qx of [0, 1]) {
          const sx = qx ? 1 : -1;
          const sy = qy ? 1 : -1;
          const a = isLand(map, tx + sx, ty);
          const b = isLand(map, tx, ty + sy);
          // The quarter's corners on the half-tile grid: the tile's centre, the middles of its two edges on
          // this side, and the tile's corner.
          const centre = () => vertex(2 * tx + 1, 2 * ty + 1);
          const edgeX = () => vertex(2 * tx + 2 * qx, 2 * ty + 1);
          const edgeY = () => vertex(2 * tx + 1, 2 * ty + 2 * qy);
          const corner = () => vertex(2 * tx + 2 * qx, 2 * ty + 2 * qy);
          if (land) {
            if (!a && !b) {
              tri(centre(), edgeX(), edgeY());
            } else {
              tri(centre(), edgeX(), corner());
              tri(centre(), corner(), edgeY());
            }
          } else if (a && b && isLand(map, tx + sx, ty + sy)) {
            tri(corner(), edgeX(), edgeY());
          }
        }
      }
    }
  }
  // The outline: edges used by one triangle only. In an up-facing triangle (a, b, c) the land lies to the
  // left of a -> b as seen from above.
  const uses = new Map();
  for (let t = 0; t < triangles.length; t += 3) {
    for (let e = 0; e < 3; e++) {
      const a = triangles[t + e];
      const b = triangles[t + ((e + 1) % 3)];
      const key = Math.min(a, b) * 0x100000 + Math.max(a, b);
      const seen = uses.get(key);
      uses.set(key, seen ? null : [a, b]);
    }
  }
  const edges = [...uses.values()].filter(Boolean);
  const next = new Map(edges.map(([a, b]) => [a, b]));

  const count = position.length / 3;
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(count * 3).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(colour), 3));
  geometry.setAttribute('pathWeight', new BufferAttribute(new Float32Array(pathWeight), 1));
  geometry.setAttribute('sandWeight', new BufferAttribute(new Float32Array(sandWeight), 1));
  geometry.setIndex(new BufferAttribute(count > 65535 ? new Uint32Array(triangles) : new Uint16Array(triangles), 1));
  geometry.computeBoundingSphere();
  return { geometry, edges, next };
}

/** Outward unit normal (x, z) of the outline edge a -> b, whose land lies on its left. */
function outward(position, a, b) {
  const dx = position.getX(b) - position.getX(a);
  const dz = position.getZ(b) - position.getZ(a);
  const len = Math.hypot(dx, dz) || 1;
  return [-dz / len, dx / len];
}

/**
 * The fall from the edge of the land to below the sea: two rings of quads along the outline, sloping gently
 * as a beach or dropping steeply as rock (rockiness()). Attributes: uv (distance along the coast, depth below
 * the ground, both in world units) and `rock` (0 sand, 1 rock).
 */
export function buildShore(map, ground) {
  const position = ground.geometry.attributes.position;
  const rock = rockiness(map);
  const incoming = new Map(ground.edges.map(([a, b]) => [b, a]));
  // Distance along the coast at each outline vertex, walking each loop.
  const along = new Map();
  for (const [start] of ground.edges) {
    if (along.has(start)) continue;
    let v = start;
    let s = 0;
    while (v !== undefined && !along.has(v)) {
      along.set(v, s);
      const w = ground.next.get(v);
      if (w === undefined) break;
      s += Math.hypot(position.getX(w) - position.getX(v), position.getZ(w) - position.getZ(v));
      v = w;
    }
  }
  const out = [];
  const uvs = [];
  const rocks = [];
  const triangles = [];
  const ring = new Map(); // outline vertex -> index of its first vertex in `out` (three in a column)
  const column = (v) => {
    if (ring.has(v)) return ring.get(v);
    const x = position.getX(v);
    const z = position.getZ(v);
    const before = incoming.get(v);
    const after = ground.next.get(v);
    const n1 = before !== undefined ? outward(position, before, v) : null;
    const n2 = after !== undefined ? outward(position, v, after) : null;
    let [nx, nz] = n1 && n2 ? [n1[0] + n2[0], n1[1] + n2[1]] : (n1 ?? n2);
    const len = Math.hypot(nx, nz);
    if (len < 1e-3) [nx, nz] = n2 ?? n1;
    else [nx, nz] = [nx / len, nz / len];
    const miter = 1 / Math.max(0.6, nx * (n2 ?? n1)[0] + nz * (n2 ?? n1)[1]);
    const r = rock(x, z);
    const s = along.get(v) ?? 0;
    const first = out.length / 3;
    out.push(x, 0, z);
    uvs.push(s, 0);
    for (let k = 0; k < 2; k++) {
      const off = (BEACH[k][0] + (ROCK[k][0] - BEACH[k][0]) * r) * miter;
      const y = BEACH[k][1] + (ROCK[k][1] - BEACH[k][1]) * r;
      out.push(x + nx * off, y, z + nz * off);
      uvs.push(s, -y);
    }
    rocks.push(r, r, r);
    ring.set(v, first);
    return first;
  };
  for (const [a, b] of ground.edges) {
    const ca = column(a);
    const cb = column(b);
    // Seen from the sea, a is on the left and b on the right: counter-clockwise from there faces outwards.
    for (let k = 0; k < 2; k++) triangles.push(ca + k + 1, cb + k + 1, cb + k, ca + k + 1, cb + k, ca + k);
  }
  const geometry = new BufferGeometry();
  const count = out.length / 3;
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(out), 3));
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2));
  geometry.setAttribute('rock', new BufferAttribute(new Float32Array(rocks), 1));
  geometry.setIndex(new BufferAttribute(count > 65535 ? new Uint32Array(triangles) : new Uint16Array(triangles), 1));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

/**
 * Distance from each point of the sea to the coast outline, SHORE_RES samples per tile, in a red channel
 * that runs from 0 at the coast to 255 at SHORE_MAX world units or more. Sample it at world (x, z) / size.
 */
export function shoreField(map) {
  const res = map.size * SHORE_RES;
  const inside = coastTest(map);
  const big = 1e9;
  const d = new Float64Array(res * res);
  for (let j = 0; j < res; j++) {
    for (let i = 0; i < res; i++) d[j * res + i] = inside((i + 0.5) / SHORE_RES, (j + 0.5) / SHORE_RES) ? 0 : big;
  }
  // Two-pass chamfer distance (steps of 1 and 1.414), in samples.
  const D = Math.SQRT2;
  for (let j = 0; j < res; j++) {
    for (let i = 0; i < res; i++) {
      const k = j * res + i;
      let v = d[k];
      if (i > 0) v = Math.min(v, d[k - 1] + 1);
      if (j > 0) {
        v = Math.min(v, d[k - res] + 1);
        if (i > 0) v = Math.min(v, d[k - res - 1] + D);
        if (i < res - 1) v = Math.min(v, d[k - res + 1] + D);
      }
      d[k] = v;
    }
  }
  for (let j = res - 1; j >= 0; j--) {
    for (let i = res - 1; i >= 0; i--) {
      const k = j * res + i;
      let v = d[k];
      if (i < res - 1) v = Math.min(v, d[k + 1] + 1);
      if (j < res - 1) {
        v = Math.min(v, d[k + res] + 1);
        if (i < res - 1) v = Math.min(v, d[k + res + 1] + D);
        if (i > 0) v = Math.min(v, d[k + res - 1] + D);
      }
      d[k] = v;
    }
  }
  const data = new Uint8Array(res * res);
  for (let k = 0; k < data.length; k++) data[k] = Math.min(255, Math.round((d[k] / SHORE_RES / SHORE_MAX) * 255));
  return dataTexture(data, res, RedFormat);
}

/** The ground weights as a texture, one texel per half-tile vertex: red path, green sand. */
export function groundMask(weights) {
  const { n } = weights;
  const data = new Uint8Array(n * n * 4);
  for (let k = 0; k < n * n; k++) {
    data[k * 4] = Math.round(weights.path[k] * 255);
    data[k * 4 + 1] = Math.round(weights.sand[k] * 255);
    data[k * 4 + 3] = 255;
  }
  return dataTexture(data, n, RGBAFormat);
}

function dataTexture(data, size, format) {
  const texture = new DataTexture(data, size, size, format, UnsignedByteType);
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearFilter;
  texture.generateMipmaps = false;
  texture.wrapS = ClampToEdgeWrapping;
  texture.wrapT = ClampToEdgeWrapping;
  texture.needsUpdate = true;
  return texture;
}
