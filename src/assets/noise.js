// Tileable value noise for textures and terrain painted in code (pixelEnv.js, procedural.js, world/terrain.js),
// and a canvas from raw pixels. THREE-free.
import { hashString, mulberry32 } from '../core/rng.js';

/** Value noise on a `cells` x `cells` lattice that wraps, so the texture tiles. Returns f(u, v) in [0, 1]. */
export function tileNoise(cells, seed) {
  const rng = mulberry32(typeof seed === 'number' ? seed : hashString(seed));
  const lattice = Float32Array.from({ length: cells * cells }, () => rng());
  const at = (x, y) => lattice[(((y % cells) + cells) % cells) * cells + (((x % cells) + cells) % cells)];
  const ease = (t) => t * t * (3 - 2 * t);
  return (u, v) => {
    const x = u * cells;
    const y = v * cells;
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const fx = ease(x - x0);
    const fy = ease(y - y0);
    const top = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * fx;
    const bottom = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * fx;
    return top + (bottom - top) * fy;
  };
}

/** Several octaves of tileNoise, in [0, 1]. */
export function tileFbm(seed, base = 4, octaves = 4) {
  const layers = Array.from({ length: octaves }, (_, i) => tileNoise(base << i, `${seed}:${i}`));
  return (u, v) => {
    let sum = 0;
    let weight = 0;
    let amp = 1;
    for (const layer of layers) {
      sum += layer(u, v) * amp;
      weight += amp;
      amp *= 0.5;
    }
    return sum / weight;
  };
}

/** A canvas from RGBA pixels: { width, height, data }. */
export function pixelsToCanvas({ width, height, data }) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.getContext('2d').putImageData(new ImageData(data, width, height), 0, 0);
  return canvas;
}
