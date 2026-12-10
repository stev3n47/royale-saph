// Deterministic island generator. THREE-free: it returns plain data that the
// simulation, the minimap and the mesh builder all read.
import { createRng } from '../core/rng.js';
import { MAP_SIZE, TILE, isSolidTile } from './tiles.js';

const BORDER = 6; // tiles of guaranteed open water around the island
const ZONE_NAMES = [
  'Maple Town', 'Coral Bay', 'Granite Pass', 'Violet Grove',
  'Ember Ridge', 'Lumen Lake', 'Old Harbor', 'Willow Fields',
];

/** Smooth value noise on a lattice with the given cell size, in [0, 1]. */
function valueNoise(rng, size, cell) {
  const n = Math.ceil(size / cell) + 2;
  const lattice = new Float32Array(n * n);
  for (let i = 0; i < lattice.length; i++) lattice[i] = rng.next();
  return (x, y) => {
    const gx = x / cell;
    const gy = y / cell;
    const x0 = Math.floor(gx);
    const y0 = Math.floor(gy);
    const fx = gx - x0;
    const fy = gy - y0;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const a = lattice[y0 * n + x0];
    const b = lattice[y0 * n + x0 + 1];
    const c = lattice[(y0 + 1) * n + x0];
    const d = lattice[(y0 + 1) * n + x0 + 1];
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  };
}

function fbm(rng, size, cells) {
  const octaves = cells.map((cell) => valueNoise(rng, size, cell));
  return (x, y) => {
    let sum = 0;
    let weight = 1;
    let total = 0;
    for (const octave of octaves) {
      sum += octave(x, y) * weight;
      total += weight;
      weight *= 0.5;
    }
    return sum / total;
  };
}

/** 4-neighbour breadth-first distance from every tile matching `isSource`, capped at `cap`. */
function distanceField(tiles, size, isSource, cap = 255) {
  const dist = new Uint8Array(size * size).fill(cap);
  const queue = new Int32Array(size * size);
  let head = 0;
  let tail = 0;
  for (let i = 0; i < tiles.length; i++) {
    if (isSource(tiles[i])) {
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
    if (x > 0 && dist[i - 1] > d) { dist[i - 1] = d; queue[tail++] = i - 1; }
    if (x < size - 1 && dist[i + 1] > d) { dist[i + 1] = d; queue[tail++] = i + 1; }
    if (y > 0 && dist[i - size] > d) { dist[i - size] = d; queue[tail++] = i - size; }
    if (y < size - 1 && dist[i + size] > d) { dist[i + size] = d; queue[tail++] = i + size; }
  }
  return dist;
}

/** Labels 4-connected components of tiles matching `match`. Returns [labels, sizes]. */
function components(tiles, size, match) {
  const labels = new Int32Array(size * size).fill(-1);
  const sizes = [];
  const queue = new Int32Array(size * size);
  for (let start = 0; start < tiles.length; start++) {
    if (labels[start] !== -1 || !match(tiles[start])) continue;
    const label = sizes.length;
    let head = 0;
    let tail = 0;
    queue[tail++] = start;
    labels[start] = label;
    while (head < tail) {
      const i = queue[head++];
      const x = i % size;
      const neighbours = [x > 0 ? i - 1 : -1, x < size - 1 ? i + 1 : -1, i - size, i + size];
      for (const j of neighbours) {
        if (j < 0 || j >= tiles.length || labels[j] !== -1 || !match(tiles[j])) continue;
        labels[j] = label;
        queue[tail++] = j;
      }
    }
    sizes.push(tail);
  }
  return [labels, sizes];
}

function shapeIsland(tiles, size, rng) {
  const shape = fbm(rng, size, [32, 16, 8]);
  const half = size / 2;
  for (let y = BORDER; y < size - BORDER; y++) {
    for (let x = BORDER; x < size - BORDER; x++) {
      const dx = Math.abs((x + 0.5 - half) / (half - BORDER));
      const dy = Math.abs((y + 0.5 - half) / (half - BORDER));
      const d = Math.pow(dx ** 2.6 + dy ** 2.6, 1 / 2.6); // superellipse: chunkier than a circle
      if (1 - d + (shape(x, y) - 0.5) * 0.55 > 0.16) tiles[y * size + x] = TILE.GRASS;
    }
  }
  // Keep only the largest landmass, so every spawn can reach every other.
  const [land, landSizes] = components(tiles, size, (t) => t !== TILE.WATER);
  const biggest = landSizes.indexOf(Math.max(...landSizes));
  for (let i = 0; i < tiles.length; i++) if (land[i] !== biggest) tiles[i] = TILE.WATER;
  // Fill tiny inland ponds; keep bigger lakes as natural obstacles.
  const [water, waterSizes] = components(tiles, size, (t) => t === TILE.WATER);
  const sea = water[0];
  for (let i = 0; i < tiles.length; i++) {
    if (water[i] >= 0 && water[i] !== sea && waterSizes[water[i]] < 24) tiles[i] = TILE.GRASS;
  }
}

function placeZones(tiles, size, rng) {
  const toWater = distanceField(tiles, size, (t) => t === TILE.WATER, 32);
  const count = rng.int(6, 8);
  const zones = [];
  for (let tries = 0; zones.length < count && tries < 6000; tries++) {
    const x = rng.int(BORDER, size - BORDER - 1);
    const y = rng.int(BORDER, size - BORDER - 1);
    if (toWater[y * size + x] < 10) continue;
    const minDist = tries < 3000 ? 30 : 20;
    if (zones.some((z) => (z.x - x) ** 2 + (z.y - y) ** 2 < minDist * minDist)) continue;
    zones.push({ x, y });
  }
  const names = [...ZONE_NAMES];
  for (let i = names.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    [names[i], names[j]] = [names[j], names[i]];
  }
  const c = size / 2;
  zones.sort((a, b) => (a.x - c) ** 2 + (a.y - c) ** 2 - ((b.x - c) ** 2 + (b.y - c) ** 2));
  return zones.map((z, i) => ({ name: names[i], x: z.x, y: z.y }));
}

function carveRoads(tiles, size, zones, rng) {
  const setPath = (x, y) => {
    for (let oy = 0; oy < 2; oy++) {
      for (let ox = 0; ox < 2; ox++) {
        const i = (y + oy) * size + x + ox;
        if (tiles[i] !== TILE.WATER) tiles[i] = TILE.PATH;
      }
    }
  };
  const lPath = (a, b, horizontalFirst) => {
    const points = [];
    const corner = horizontalFirst ? { x: b.x, y: a.y } : { x: a.x, y: b.y };
    for (const [from, to] of [[a, corner], [corner, b]]) {
      const steps = Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y));
      for (let s = 0; s <= steps; s++) {
        points.push({
          x: from.x + Math.sign(to.x - from.x) * Math.min(s, Math.abs(to.x - from.x)),
          y: from.y + Math.sign(to.y - from.y) * Math.min(s, Math.abs(to.y - from.y)),
        });
      }
    }
    return points;
  };
  // Minimum spanning tree over the zones (Prim), each edge an L-shaped road.
  const connected = [0];
  while (connected.length < zones.length) {
    let best = null;
    for (const a of connected) {
      for (let b = 0; b < zones.length; b++) {
        if (connected.includes(b)) continue;
        const d = (zones[a].x - zones[b].x) ** 2 + (zones[a].y - zones[b].y) ** 2;
        if (!best || d < best.d) best = { a, b, d };
      }
    }
    connected.push(best.b);
    const options = [lPath(zones[best.a], zones[best.b], true), lPath(zones[best.a], zones[best.b], false)];
    const wet = options.map((pts) => pts.filter((p) => tiles[p.y * size + p.x] === TILE.WATER).length);
    const choice = wet[0] === wet[1] ? options[rng.int(0, 1)] : options[wet[0] < wet[1] ? 0 : 1];
    for (const p of choice) setPath(p.x, p.y);
  }
  // A small plaza at the heart of each zone.
  for (const z of zones) {
    for (let y = z.y - 3; y <= z.y + 2; y++) {
      for (let x = z.x - 3; x <= z.x + 2; x++) {
        if (tiles[y * size + x] !== TILE.WATER) tiles[y * size + x] = TILE.PATH;
      }
    }
  }
}

function placeBuildings(tiles, size, zones, rng) {
  const buildings = [];
  const at = (x, y) => (x < 0 || y < 0 || x >= size || y >= size ? TILE.WATER : tiles[y * size + x]);
  const fits = (bx, by, w, d) => {
    for (let y = by - 1; y <= by + d; y++) {
      for (let x = bx - 1; x <= bx + w; x++) {
        const t = at(x, y);
        const inside = x >= bx && x < bx + w && y >= by && y < by + d;
        if (inside ? t !== TILE.GRASS : t === TILE.WATER || t === TILE.BUILDING) return false;
      }
    }
    return at(bx + Math.floor(w / 2), by + d) !== TILE.WATER;
  };
  for (const zone of zones) {
    const target = rng.int(2, 4);
    let placed = 0;
    for (let tries = 0; tries < 120 && placed < target; tries++) {
      const w = rng.int(3, 5);
      const d = rng.int(3, 4);
      const bx = zone.x + rng.int(-11, 11 - w);
      const by = zone.y + rng.int(-11, 11 - d);
      if (!fits(bx, by, w, d)) continue;
      for (let y = by; y < by + d; y++) for (let x = bx; x < bx + w; x++) tiles[y * size + x] = TILE.BUILDING;
      const doorX = bx + Math.floor(w / 2);
      buildings.push({ x: bx, y: by, w, d, doorX, roof: rng.chance(0.5) ? 'red' : 'blue', zone: zone.name });
      // A short footpath from the door to the nearest road.
      for (let y = by + d; y < by + d + 6; y++) {
        const t = at(doorX, y);
        if (t !== TILE.GRASS) break;
        tiles[y * size + doorX] = TILE.PATH;
      }
      placed++;
    }
  }
  return buildings;
}

function plantVegetation(tiles, size, zones, rng) {
  const forest = fbm(rng, size, [24, 12]);
  const meadow = fbm(rng, size, [16, 8]);
  const clearance = distanceField(tiles, size, (t) => t === TILE.PATH || t === TILE.BUILDING, 4);
  const trees = [];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      if (tiles[i] !== TILE.GRASS) continue;
      const nearZone = zones.some((z) => (z.x - x) ** 2 + (z.y - y) ** 2 < 81);
      const f = forest(x, y);
      if (clearance[i] > 2 && !nearZone && ((f > 0.58 && rng.chance(0.6)) || rng.chance(0.012))) {
        tiles[i] = TILE.TREE;
        trees.push({ x, y });
      } else if (meadow(x, y) > 0.6 && clearance[i] > 0) {
        tiles[i] = TILE.TALL_GRASS;
      }
    }
  }
  return trees;
}

/** FNV-1a over the tile grid and building list: equal hashes mean equal maps. */
export function mapHash(map) {
  let h = 0x811c9dc5;
  const mix = (v) => {
    h ^= v & 0xff;
    h = Math.imul(h, 0x01000193);
  };
  for (const t of map.tiles) mix(t);
  for (const b of map.buildings) [b.x, b.y, b.w, b.d, b.roof === 'red' ? 1 : 2].forEach(mix);
  return h >>> 0;
}

export function tileAt(map, x, y) {
  if (x < 0 || y < 0 || x >= map.size || y >= map.size) return TILE.WATER;
  return map.tiles[y * map.size + x];
}

export function isSolidAt(map, x, y) {
  return isSolidTile(tileAt(map, x, y));
}

/** Builds the island for a seed. Same seed, same island. */
export function generateMap(seed, size = MAP_SIZE) {
  const rng = createRng(seed).fork('map');
  const tiles = new Uint8Array(size * size); // all WATER
  shapeIsland(tiles, size, rng);
  const zones = placeZones(tiles, size, rng);
  carveRoads(tiles, size, zones, rng);
  const buildings = placeBuildings(tiles, size, zones, rng);
  const trees = plantVegetation(tiles, size, zones, rng);
  const storm = {
    x: size / 2 + rng.range(-10, 10),
    y: size / 2 + rng.range(-10, 10),
    radius: 58,
  };
  const map = { seed: seed >>> 0, size, tiles, zones, buildings, trees, storm, hash: 0 };
  map.hash = mapHash(map);
  return map;
}
