// Voxel models for the sprite-stacking preview (?look=stack): trees and tufts of tall grass built in code as grids
// of coloured voxels, shaded as pixel art (a few tones, an ordered dither, light from the sun's side), in colours
// taken from the island's own tree and grass art. world/stacks.js draws a grid as a stack of horizontal slices.
// Pure: no three.js, so tests can build and check the models.
import { createRng } from '../core/rng.js';

/** A tree's grid: voxels across (x), deep (z, back to front) and high (y). One voxel is one texel. */
export const TREE_SIZE = Object.freeze({ width: 40, depth: 40, height: 56 });
/** A tuft of tall grass: a tile across, under half a tile deep. */
export const TUFT_SIZE = Object.freeze({ width: 32, depth: 14, height: 17 });

/** Where the sun shines from in a grid (x right, y up, z towards the camera): the lighting's sun, normalised. */
const SUN = normalise([-0.45, 0.78, 0.45]);

/** A 4 x 4 ordered dither, 0 to 1. */
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);

/** The island's tree colours when its art cannot be read: HeartGold/SoulSilver-like greens and bark. */
export const FALLBACK_TREE = Object.freeze({
  leaves: ['#1d4628', '#2e7438', '#4da048', '#8ccc66'],
  bark: ['#4a2e1e', '#74502e', '#a27846'],
});
/** Tall grass's colours when its art cannot be read. */
export const FALLBACK_GRASS = Object.freeze({ leaves: ['#2a6630', '#3e8c3a', '#5eb04a', '#9ad86a'] });

function normalise([x, y, z]) {
  const length = Math.hypot(x, y, z) || 1;
  return [x / length, y / length, z / length];
}

/** An empty grid: RGBA per voxel, layer by layer from the ground up, each layer row by row from the back. */
export function createGrid(width, depth, height) {
  return { width, depth, height, data: new Uint8Array(width * depth * height * 4) };
}

/** Index of voxel (x, y, z)'s red byte. */
export function voxelIndex(grid, x, y, z) {
  return ((y * grid.depth + z) * grid.width + x) * 4;
}

/** Whether voxel (x, y, z) is filled; false outside the grid. */
export function filled(grid, x, y, z) {
  if (x < 0 || y < 0 || z < 0 || x >= grid.width || y >= grid.height || z >= grid.depth) return false;
  return grid.data[voxelIndex(grid, x, y, z) + 3] > 0;
}

/** Fills voxel (x, y, z) with `colour` ([r, g, b], 0-255). */
export function setVoxel(grid, x, y, z, [r, g, b]) {
  const i = voxelIndex(grid, x, y, z);
  grid.data[i] = r;
  grid.data[i + 1] = g;
  grid.data[i + 2] = b;
  grid.data[i + 3] = 255;
}

/** How many voxels are filled. */
export function countFilled(grid) {
  let n = 0;
  for (let i = 3; i < grid.data.length; i += 4) if (grid.data[i]) n++;
  return n;
}

/** '#rrggbb' to [r, g, b]. */
export function hexRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const luma = ([r, g, b]) => 0.299 * r + 0.587 * g + 0.114 * b;

/** `count` colours spread from the darkest to the lightest of `colours`, by brightness. */
function tonesOf(colours, shares) {
  const sorted = [...colours].sort((a, b) => luma(a) - luma(b));
  return shares.map((share) => sorted[Math.min(sorted.length - 1, Math.floor(share * sorted.length))]);
}

/**
 * Leaf and bark tones from a tree sprite's RGBA pixels: four greens and three browns, darkest first, each as
 * [r, g, b]. Falls back to FALLBACK_TREE's for either when the art has too few of them.
 */
export function treePalette(rgba) {
  const greens = [];
  const browns = [];
  for (let i = 0; i < (rgba?.length ?? 0); i += 4) {
    if (rgba[i + 3] < 128) continue;
    const c = [rgba[i], rgba[i + 1], rgba[i + 2]];
    const [r, g, b] = c;
    if (g > r * 1.04 && g >= b) greens.push(c);
    else if (r > b * 1.15 && r >= g && luma(c) > 24) browns.push(c);
  }
  return {
    leaves: greens.length >= 16 ? tonesOf(greens, [0.08, 0.34, 0.64, 0.93]) : FALLBACK_TREE.leaves.map(hexRgb),
    bark: browns.length >= 8 ? tonesOf(browns, [0.15, 0.5, 0.85]) : FALLBACK_TREE.bark.map(hexRgb),
  };
}

/** Four greens for tall grass from its sprite's RGBA pixels, darkest first; FALLBACK_GRASS's if it has too few. */
export function grassPalette(rgba) {
  const greens = [];
  for (let i = 0; i < (rgba?.length ?? 0); i += 4) {
    if (rgba[i + 3] < 128) continue;
    const c = [rgba[i], rgba[i + 1], rgba[i + 2]];
    if (c[1] > c[0] * 1.04 && c[1] >= c[2]) greens.push(c);
  }
  return { leaves: greens.length >= 16 ? tonesOf(greens, [0.1, 0.4, 0.7, 0.95]) : FALLBACK_GRASS.leaves.map(hexRgb) };
}

/** A smooth noise, 0 to 1, from a lattice of hashed values. */
function valueNoise(x, y, z, seed) {
  const hash = (i, j, k) => {
    let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(k, 2246822519) ^ Math.imul(seed, 3266489917);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  const ease = (t) => t * t * (3 - 2 * t);
  const fx = ease(x - xi);
  const fy = ease(y - yi);
  const fz = ease(z - zi);
  const lerp = (a, b, t) => a + (b - a) * t;
  const plane = (k) =>
    lerp(lerp(hash(xi, yi, k), hash(xi + 1, yi, k), fx), lerp(hash(xi, yi + 1, k), hash(xi + 1, yi + 1, k), fx), fy);
  return lerp(plane(zi), plane(zi + 1), fz);
}

/** Tone `0..count-1` for a brightness of 0 to 1 at voxel (x, y, z), dithered where it falls between two. */
function toneAt(light, x, y, z, count, spread = 0.8) {
  const dither = (BAYER[(x & 3) + 4 * ((y + z) & 3)] - 0.5) * spread;
  return Math.max(0, Math.min(count - 1, Math.floor(light * count + dither)));
}

/**
 * A tree, as HGSS draws the island's: a short trunk under tiers of pointed, scalloped boughs that narrow to a
 * tip, each tier lit on its sunny side and dark in the shade of the tier above. `seed` picks the shape;
 * `palette` is treePalette()'s.
 */
export function buildTree(seed, palette) {
  const { width: W, depth: D, height: H } = TREE_SIZE;
  const rng = createRng(seed >>> 0 || 1);
  const grid = createGrid(W, D, H);
  const cx = W / 2 + rng.range(-0.5, 0.5);
  const cz = D / 2 + rng.range(-0.5, 0.5);
  const count = rng.int(3, 4);
  const top = rng.range(H - 4, H - 1);
  const foot = rng.range(10, 13);
  const tiers = [];
  for (let i = 0; i < count; i++) {
    // Bottom tier widest; each one up starts higher and narrower, the last ending at the tip.
    const f = i / count;
    const bottom = foot + (top - foot) * f * 0.78;
    const height = i === count - 1 ? top - bottom : (top - foot) * 0.42;
    tiers.push({ bottom, height, radius: (18.5 - 10 * f) * rng.range(0.94, 1.03), lobes: rng.int(6, 8), turn: rng.range(0, Math.PI * 2) });
  }
  /** How far inside tier `t` the point (dx, y, dz) from the trunk is, in voxels; negative outside. */
  const insideTier = (t, dx, y, dz, dist) => {
    const u = (y - t.bottom) / t.height;
    if (u < 0 || u > 1) return -Infinity;
    const round = Math.min(1, 0.72 + u * 4.5); // the tier's lower edge curls in
    const lobe = 1 + 0.11 * Math.cos(t.lobes * Math.atan2(dz, dx) + t.turn);
    return t.radius * Math.pow(1 - u, 0.85) * round * lobe - dist;
  };
  const noiseSeed = rng.int(1, 1 << 30);
  for (let y = 0; y < H; y++) {
    for (let z = 0; z < D; z++) {
      for (let x = 0; x < W; x++) {
        const px = x + 0.5;
        const py = y + 0.5;
        const pz = z + 0.5;
        const dx = px - cx;
        const dz = pz - cz;
        const dist = Math.hypot(dx, dz);
        let best = -Infinity;
        let tier = null;
        for (const t of tiers) {
          const inside = insideTier(t, dx, py, dz, dist);
          if (inside > best) {
            best = inside;
            tier = t;
          }
        }
        const bump = (valueNoise(px / 2.6, py / 2.6, pz / 2.6, noiseSeed) - 0.5) * 2.4;
        if (tier && best + bump > 0) {
          const u = (py - tier.bottom) / tier.height;
          const slope = (tier.radius * 0.85) / tier.height;
          const n = normalise([dx / (dist || 1), slope, dz / (dist || 1)]);
          const facing = n[0] * SUN[0] + n[1] * SUN[1] + n[2] * SUN[2];
          // In the shade of a tier above: the band under each overhang.
          const sheltered = tiers.some((t) => t !== tier && t.bottom > py && t.bottom - py < 5 && insideTier(t, dx, t.bottom + 0.6, dz, dist) > -1);
          let light = facing * 0.55 + 0.24 + u * 0.18 + bump * 0.06 - (sheltered ? 0.32 : 0);
          if (best + bump > 3) light *= 0.45; // deep inside: only seen through a gap
          setVoxel(grid, x, y, z, palette.leaves[toneAt(Math.min(1, Math.max(0, light)), x, y, z, 4)]);
          continue;
        }
        if (py > foot + 6) continue;
        const radius = 2.4 + Math.max(0, 3 - y) * 0.5;
        if (dist > radius) continue;
        const facing = (dx / (dist || 1)) * SUN[0] + (dz / (dist || 1)) * SUN[2];
        const grain = valueNoise(px * 1.3, py / 6, pz * 1.3, noiseSeed + 7) > 0.68 ? -0.3 : 0;
        const light = facing * 0.5 + 0.5 + grain - (py > foot - 2 ? 0.3 : 0);
        setVoxel(grid, x, y, z, palette.bark[toneAt(Math.min(1, Math.max(0, light)), x, y, z, 3, 0.6)]);
      }
    }
  }
  return grid;
}

/**
 * A tuft of tall grass: pointed blades along a row, leaning a little this way and that, dark at their roots and
 * light at their tips. `seed` picks the blades; `palette` is grassPalette()'s.
 */
export function buildTuft(seed, palette) {
  const { width: W, depth: D, height: H } = TUFT_SIZE;
  const rng = createRng(seed >>> 0 || 1);
  const grid = createGrid(W, D, H);
  const blades = [];
  for (let i = 0; i < 26; i++) {
    blades.push({
      x: rng.range(1.5, W - 1.5),
      z: rng.range(2, D - 2),
      tall: rng.range(8, H - 0.5),
      lean: rng.range(-0.28, 0.28),
      tilt: rng.range(-0.12, 0.08),
    });
  }
  // Back blades first, so front ones paint over them where they cross.
  blades.sort((a, b) => a.z - b.z);
  for (const blade of blades) {
    const front = blade.z / D; // nearer the camera: a touch lighter
    for (let y = 0; y < blade.tall; y++) {
      const up = y / blade.tall;
      const half = (1 - up) * 1.1 + 0.3;
      const bx = blade.x + blade.lean * y;
      const z = Math.round(blade.z + blade.tilt * y);
      if (z < 0 || z >= D) continue;
      for (let x = Math.round(bx - half); x <= Math.round(bx + half - 0.5); x++) {
        if (x < 0 || x >= W) continue;
        const light = up * 0.85 + front * 0.2 + (x < bx ? 0.08 : -0.04);
        setVoxel(grid, x, y, z, palette.leaves[toneAt(Math.min(1, light), x, y, z, 4, 0.7)]);
      }
    }
  }
  return grid;
}

/**
 * Each layer's filled bounds, top layer first: { y, x0, x1, z0, z1 } with x1 and z1 one past the last voxel.
 * Empty layers are left out: they draw nothing.
 */
export function layerBounds(grid) {
  const layers = [];
  for (let y = grid.height - 1; y >= 0; y--) {
    let x0 = Infinity;
    let x1 = -1;
    let z0 = Infinity;
    let z1 = -1;
    for (let z = 0; z < grid.depth; z++) {
      for (let x = 0; x < grid.width; x++) {
        if (!grid.data[voxelIndex(grid, x, y, z) + 3]) continue;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (z < z0) z0 = z;
        if (z > z1) z1 = z;
      }
    }
    if (x1 >= 0) layers.push({ y, x0, x1: x1 + 1, z0, z1: z1 + 1 });
  }
  return layers;
}
