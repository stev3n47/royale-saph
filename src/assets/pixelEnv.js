// Pixel-art ground, rock and house textures for the HD-2D look, painted in code at PPU (32 texels a tile):
// grass in clustered tones with tufts and a few flowers, a dirt path with pebbles and cracks, sand with wind
// ripples and shells, layered rock, a plastered wall on a stone footing under a timber beam, and shingled
// roofs. Each tiles seamlessly; the ground textures span four tiles, so they repeat less often. Tones step
// through small palettes with ordered dithering, as hand-made tiles do. DOM-free: each returns
// { width, height, data } RGBA pixels (pixelsToCanvas() makes a canvas of them).
import { hashString, mulberry32 } from '../core/rng.js';
import { tileFbm, tileNoise } from './gameTextures.js';

/** Texels a ground texture spans: four tiles. */
export const GROUND_TEXELS = 128;

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
/** Ordered-dither threshold at pixel (x, y), in (0, 1). */
export const bayer = (x, y) => (BAYER[(((y % 4) + 4) % 4) * 4 + (((x % 4) + 4) % 4)] + 0.5) / 16;

class Pixels {
  constructor(width, height) {
    this.width = width;
    this.height = height;
    this.data = new Uint8ClampedArray(width * height * 4);
  }

  index(x, y) {
    const px = ((Math.round(x) % this.width) + this.width) % this.width;
    const py = ((Math.round(y) % this.height) + this.height) % this.height;
    return (py * this.width + px) * 4;
  }

  /** Sets a pixel, wrapping around the edges so strokes tile. */
  set(x, y, [r, g, b], a = 255) {
    const i = this.index(x, y);
    this.data[i] = r;
    this.data[i + 1] = g;
    this.data[i + 2] = b;
    this.data[i + 3] = a;
  }

  get(x, y) {
    const i = this.index(x, y);
    return [this.data[i], this.data[i + 1], this.data[i + 2], this.data[i + 3]];
  }

  fill(fn) {
    for (let y = 0; y < this.height; y++) for (let x = 0; x < this.width; x++) this.set(x, y, fn(x, y, x / this.width, y / this.height));
    return this;
  }

  pixels() {
    return { width: this.width, height: this.height, data: this.data };
  }
}

/** One of `tones`, picked by `t` in [0, 1] with ordered dithering `spread` wide. */
function dithered(tones, t, x, y, spread = 0.8) {
  const k = Math.floor(t * tones.length + (bayer(x, y) - 0.5) * spread);
  return tones[Math.max(0, Math.min(tones.length - 1, k))];
}

const shade = (rgb, k) => rgb.map((c) => Math.max(0, Math.min(255, Math.round(c * k))));
const clamp01 = (t) => Math.max(0, Math.min(1, t));

const GRASS = { dark: [50, 100, 52], low: [68, 126, 60], base: [86, 148, 68], high: [108, 170, 80], tip: [144, 198, 100] };

export function grassPixelArt(size = GROUND_TEXELS) {
  const broad = tileFbm('px-grass', 4, 3);
  const mid = tileNoise(16, 'px-grass-mid');
  const p = new Pixels(size, size).fill((x, y, u, v) => {
    const t = clamp01((broad(u, v) * 0.65 + mid(u, v) * 0.35 - 0.28) * 2.3);
    return dithered([GRASS.low, GRASS.base, GRASS.high], t, x, y, 1.1);
  });
  const rng = mulberry32(hashString('px-grass-tufts'));
  const r = (n) => Math.floor(rng() * n);
  // Tufts of two or three blades, standing up (north is up the texture, as the camera sees it).
  for (let n = 0; n < (size * size) / 44; n++) {
    const x = r(size);
    const y = r(size);
    const blades = 2 + r(2);
    for (let b = 0; b < blades; b++) {
      const bx = x + b * 2 - blades + 1;
      const h = 2 + r(2);
      const lean = rng() < 0.3 ? -1 : rng() < 0.45 ? 1 : 0;
      p.set(bx, y + 1, GRASS.dark);
      for (let k = 0; k < h; k++) p.set(bx + (k === h - 1 ? lean : 0), y - k, k === 0 ? GRASS.low : k === h - 1 ? GRASS.tip : GRASS.high);
    }
  }
  // A rare small flower (the HD-2D ground scatters more per tile, so they do not repeat with the texture).
  const petals = [[250, 250, 242], [246, 150, 178], [176, 204, 252], [252, 226, 96]];
  for (let n = 0; n < Math.round((size * size) / 8000); n++) {
    const x = r(size);
    const y = r(size);
    const petal = petals[r(petals.length)];
    p.set(x + 1, y + 2, GRASS.dark);
    p.set(x, y + 2, GRASS.dark);
    for (const [dx, dy] of [[0, -1], [-1, 0], [1, 0], [0, 1]]) p.set(x + dx, y + dy, petal);
    p.set(x, y, petal === petals[3] ? [236, 136, 52] : [252, 210, 70]);
  }
  return p.pixels();
}

const DIRT = { dark: [154, 116, 78], low: [190, 152, 104], base: [202, 166, 116], high: [214, 180, 130], light: [232, 208, 160] };

export function pathPixelArt(size = GROUND_TEXELS) {
  const broad = tileFbm('px-path', 4, 3);
  const mid = tileNoise(24, 'px-path-mid');
  const p = new Pixels(size, size).fill((x, y, u, v) => {
    const t = clamp01((broad(u, v) * 0.45 + mid(u, v) * 0.55 - 0.3) * 2.0);
    return dithered([DIRT.low, DIRT.base, DIRT.high], t, x, y, 1.3);
  });
  const rng = mulberry32(hashString('px-path-stones'));
  const r = (n) => Math.floor(rng() * n);
  // Cracks: short wandering lines.
  for (let n = 0; n < size / 16; n++) {
    let x = r(size);
    let y = r(size);
    for (let k = 0; k < 4 + r(5); k++) {
      p.set(x, y, k % 3 ? DIRT.low : DIRT.dark);
      x += r(3) - 1;
      y += rng() < 0.6 ? 1 : 0;
    }
  }
  // Pebbles, lit from above with a shadow underneath.
  const stones = [[170, 156, 136], [150, 138, 122], [188, 170, 146]];
  for (let n = 0; n < (size * size) / 340; n++) {
    const x = r(size);
    const y = r(size);
    const w = 2 + (rng() < 0.4 ? 1 : 0);
    const h = rng() < 0.3 ? 1 : 2;
    const stone = stones[r(stones.length)];
    for (let dx = 0; dx < w; dx++) {
      for (let dy = 0; dy < h; dy++) p.set(x + dx, y + dy, stone);
      p.set(x + dx, y + h, DIRT.dark);
    }
    p.set(x, y, shade(stone, 1.25));
  }
  return p.pixels();
}

const SAND = { grit: [196, 168, 114], low: [220, 194, 140], base: [234, 212, 162], high: [244, 228, 184], light: [252, 242, 212] };

export function sandPixelArt(size = GROUND_TEXELS) {
  const broad = tileFbm('px-sand', 4, 3);
  const wander = tileNoise(6, 'px-sand-ripples');
  const ripple = (x, y) => Math.sin(((y / size) * 9 + (x / size) * 2 + wander(x / size, y / size) * 2) * Math.PI * 2);
  const p = new Pixels(size, size).fill((x, y, u, v) => dithered([SAND.low, SAND.base, SAND.high], clamp01((broad(u, v) - 0.28) * 2.2), x, y, 1.0));
  // Wind ripples: a line of shadow with a lit crest above it.
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (ripple(x, y) > 0.9 && ripple(x, y - 1) <= 0.9) {
        p.set(x, y, SAND.low);
        p.set(x, y - 1, SAND.light);
      }
    }
  }
  const rng = mulberry32(hashString('px-sand-specks'));
  const r = (n) => Math.floor(rng() * n);
  for (let n = 0; n < (size * size) / 220; n++) p.set(r(size), r(size), SAND.grit);
  const shells = [[252, 248, 238], [242, 198, 186], [236, 222, 196]];
  for (let n = 0; n < (size * size) / 900; n++) {
    const x = r(size);
    const y = r(size);
    const shell = shells[r(shells.length)];
    p.set(x, y, shell);
    p.set(x + 1, y, shell);
    p.set(x, y + 1, SAND.grit);
    p.set(x + 1, y + 1, SAND.grit);
  }
  return p.pixels();
}

const ROCK = { crevice: [60, 54, 52], low: [90, 82, 76], base: [114, 104, 94], high: [140, 128, 114], lit: [170, 158, 140] };

/** A rock face 64 texels square (two tiles), in ledges a dozen texels tall with cracks running down them. */
export function rockPixelArt(size = 64) {
  const wobble = tileNoise(8, 'px-rock-wobble');
  const tone = tileFbm('px-rock', 4, 3);
  const tops = [0, 13, 27, 40, 52].map((y) => (y / 64) * size);
  const rng = mulberry32(hashString('px-rock-cracks'));
  const cracks = tops.map(() => [Math.floor(rng() * size), Math.floor(rng() * size)]);
  const ledge = (x, k) => tops[k] + Math.round((wobble(x / size, k / tops.length) - 0.5) * 6);
  return new Pixels(size, size)
    .fill((x, y, u, v) => {
      // The ledge this pixel is on: the last whose top is at or above it, wrapping round.
      let k = tops.length - 1;
      let top = ledge(x, k) - size;
      for (let i = 0; i < tops.length; i++) {
        const t = ledge(x, i);
        if (t <= y) {
          k = i;
          top = t;
        }
      }
      const next = k + 1 < tops.length ? ledge(x, k + 1) : ledge(x, 0) + size;
      const dy = y - top;
      if (dy === 0) return ROCK.lit;
      if (y === next - 1) return ROCK.crevice;
      if (y === next - 2) return ROCK.low;
      if (cracks[k].some((cx) => Math.abs(cx - x) < 1 && dy > 1)) return ROCK.crevice;
      if (cracks[k].some((cx) => cx + 1 === x && dy > 1)) return ROCK.high;
      const t = clamp01((tone(u, v) - 0.3) * 2.2 + (k % 2 ? 0.12 : -0.08));
      return dithered([ROCK.low, ROCK.base, ROCK.high], t, x, y, 1.0);
    })
    .pixels();
}

/**
 * A wall a tile wide and as tall as a house's walls (32 x 64 texels): a timber beam under the eaves (top 4
 * rows), cream plaster, and two courses of stone footing (bottom 8 rows), as the game-style wall is laid out.
 */
export function wallPixelArt() {
  const W = 32;
  const H = 64;
  const plaster = tileFbm('px-plaster', 4, 3);
  const rng = mulberry32(hashString('px-footing'));
  const stoneTone = Array.from({ length: 16 }, () => (rng() < 0.5 ? [168, 162, 150] : [184, 178, 164]));
  return new Pixels(W, H)
    .fill((x, y, u, v) => {
      if (y === 0) return [64, 40, 26];
      if (y < 3) return (x + y * 3) % 7 === 0 ? [92, 58, 36] : [114, 76, 46];
      if (y === 3) return [82, 52, 32];
      if (y === 4) return [204, 190, 164];
      if (y === 5) return [222, 208, 182];
      if (y >= H - 8) {
        const course = Math.floor((y - (H - 8)) / 4);
        const row = (y - (H - 8)) % 4;
        const sx = (x + course * 4) % 8;
        if (row === 0 || sx === 0) return [112, 106, 98];
        const stone = stoneTone[course * 4 + Math.floor(((x + course * 4) % W) / 8)];
        return row === 1 && sx === 1 ? shade(stone, 1.15) : row === 3 ? shade(stone, 0.88) : stone;
      }
      if (y === H - 9) return [216, 204, 178];
      return dithered([[228, 216, 190], [238, 228, 204], [246, 238, 218]], clamp01((plaster(u, v) - 0.3) * 2.2), x, y, 0.9);
    })
    .pixels();
}

/** Shingles in rows of 8 texels, offset by half a shingle each row, in `base` with lit tops and shadowed lower edges. */
export function roofPixelArt(base) {
  return new Pixels(32, 32)
    .fill((x, y) => {
      const row = Math.floor(y / 8);
      const fy = y % 8;
      const fx = (x + (row % 2) * 4) % 8;
      if (fy === 7) return shade(base, 0.58);
      if (fy === 6) return fx === 0 ? shade(base, 0.58) : shade(base, 0.76);
      if (fx === 0) return shade(base, 0.68);
      if (fy === 5 && (fx === 1 || fx === 7)) return shade(base, 0.8);
      // Each shingle a slightly different tone.
      const tone = 0.92 + (((Math.floor(((x + (row % 2) * 4) % 32) / 8) * 7 + row * 3) % 5) / 4) * 0.14;
      if (fy === 0) return shade(base, 1.22 * tone);
      if (fy === 1) return shade(base, 1.08 * tone);
      return bayer(x, y) < 0.18 ? shade(base, 0.94 * tone) : shade(base, tone);
    })
    .pixels();
}

/** A clump of tall grass blades on a transparent 32 x 32 cutout, rooted on the bottom row. */
export function tallGrassPixelArt() {
  const p = new Pixels(32, 32);
  const rng = mulberry32(hashString('px-tall-grass'));
  const tones = [[38, 92, 40], [58, 128, 52], [84, 160, 64], [124, 194, 84]];
  for (let n = 0; n < 30; n++) {
    const bx = 2 + Math.floor(rng() * 28);
    const height = 11 + Math.floor(rng() * 16);
    const lean = (rng() - 0.5) * 0.5;
    for (let k = 0; k <= height; k++) {
      const x = Math.round(bx + lean * k + lean * lean * k * k * 0.04 * Math.sign(lean));
      const t = k / height;
      p.set(x, 31 - k, tones[Math.min(3, Math.floor(t * 3.4))]);
      if (t < 0.35) p.set(x + 1, 31 - k, tones[0]);
    }
    if (rng() < 0.25) {
      const x = Math.round(bx + lean * height);
      p.set(x, 31 - height - 1, [214, 200, 128]);
      p.set(x, 31 - height - 2, [196, 180, 110]);
    }
  }
  return p.pixels();
}
