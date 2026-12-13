// Smooth, tileable textures for the game-style look, painted in code: grass, dirt path, rock, water, surf,
// plaster walls and roof shingles. Unlike the pixel-art tiles (procedural.js), these are drawn at a higher
// resolution and filtered smoothly, with mipmaps, so they sit beside the Pokémon 3D API models.
import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, SRGBColorSpace } from 'three';
import { hashString, mulberry32 } from '../core/rng.js';

const SIZE = 256;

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

const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)));
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

/** RGBA pixels from `fn(u, v, x, y)` returning [r, g, b] or [r, g, b, a]. DOM-free. */
export function paintPixels(width, height, fn) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b, a = 255] = fn(x / width, y / height, x, y);
      const i = (y * width + x) * 4;
      data[i] = clamp(r);
      data[i + 1] = clamp(g);
      data[i + 2] = clamp(b);
      data[i + 3] = clamp(a);
    }
  }
  return { width, height, data };
}

/** Stamps soft-edged strokes onto `pixels` with wrap-around, so they tile too. */
function stamp(pixels, x, y, radius, rgb, strength) {
  const { width, height, data } = pixels;
  const r = Math.ceil(radius);
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      const d = Math.hypot(dx, dy) / radius;
      if (d >= 1) continue;
      const px = (((Math.round(x) + dx) % width) + width) % width;
      const py = (((Math.round(y) + dy) % height) + height) % height;
      const i = (py * width + px) * 4;
      const k = strength * (1 - d * d);
      for (let c = 0; c < 3; c++) data[i + c] = clamp(data[i + c] + (rgb[c] - data[i + c]) * k);
    }
  }
}

export function grassPixels() {
  const broad = tileFbm('grass', 3, 4);
  const fine = tileNoise(64, 'grass-fine');
  const dark = hex('#3f8a35');
  const light = hex('#77c25a');
  const pixels = paintPixels(SIZE, SIZE, (u, v) => {
    const t = broad(u, v) * 0.75 + fine(u, v) * 0.25;
    return mix(dark, light, Math.min(1, Math.max(0, (t - 0.25) * 1.6)));
  });
  // Blades: short strokes leaning one way, darker at the root, lighter at the tip.
  const rng = mulberry32(hashString('blades'));
  for (let n = 0; n < 2600; n++) {
    const x = rng() * SIZE;
    const y = rng() * SIZE;
    const len = 3 + rng() * 5;
    const lean = (rng() - 0.5) * 0.8;
    const tone = rng();
    for (let s = 0; s <= len; s++) {
      const k = s / len;
      const rgb = tone < 0.5 ? mix(hex('#2f6f2a'), hex('#4e9a3c'), k) : mix(hex('#5aa548'), hex('#a3d877'), k);
      stamp(pixels, x + lean * s, y - s, 0.9, rgb, 0.55);
    }
  }
  return pixels;
}

export function pathPixels() {
  const broad = tileFbm('path', 4, 4);
  const fine = tileNoise(96, 'path-fine');
  const pixels = paintPixels(SIZE, SIZE, (u, v) => {
    const t = broad(u, v) * 0.7 + fine(u, v) * 0.3;
    return mix(hex('#bf9a62'), hex('#e3c890'), t);
  });
  // Pebbles: small rounded stones with a lit top edge.
  const rng = mulberry32(hashString('pebbles'));
  for (let n = 0; n < 260; n++) {
    const x = rng() * SIZE;
    const y = rng() * SIZE;
    const r = 1.2 + rng() * 2.2;
    const tone = mix(hex('#9c8560'), hex('#d8ccb4'), rng());
    stamp(pixels, x, y + r * 0.35, r, mix(tone, [70, 55, 40], 0.45), 0.5);
    stamp(pixels, x, y, r, tone, 0.85);
    stamp(pixels, x - r * 0.25, y - r * 0.3, r * 0.45, mix(tone, [255, 250, 235], 0.5), 0.6);
  }
  return pixels;
}

export function cliffPixels() {
  const broad = tileFbm('cliff', 3, 4);
  const strata = tileNoise(8, 'strata');
  return paintPixels(SIZE, SIZE, (u, v) => {
    const band = Math.sin((v * 10 + strata(u, v) * 1.4) * Math.PI * 2) * 0.5 + 0.5;
    const t = broad(u, v) * 0.65 + band * 0.35;
    const crack = Math.abs(Math.sin((v * 10 + strata(u, v) * 1.4) * Math.PI)) < 0.06 ? 0.65 : 1;
    return mix(hex('#6d6155'), hex('#b4a690'), t).map((c) => c * crack);
  });
}

export function waterPixels() {
  const a = tileFbm('water-a', 3, 3);
  const b = tileNoise(12, 'water-b');
  return paintPixels(SIZE, SIZE, (u, v) => {
    // Soft caustic lines where two noise fields cross mid-grey.
    const ridge = 1 - Math.min(1, Math.abs(b(u, v) - a(u, v)) * 9);
    const base = mix(hex('#2c86c7'), hex('#46a8de'), a(u, v));
    return mix(base, hex('#bfe9fb'), Math.pow(ridge, 4) * 0.32);
  });
}

/** Surf along the shore: white at the cliff (v = 0), fading out with a frothy edge. */
export function foamPixels() {
  const n = tileNoise(16, 'foam');
  const fine = tileNoise(48, 'foam-fine');
  return paintPixels(SIZE, 64, (u, v) => {
    const edge = 0.55 + (n(u, v * 0.25) - 0.5) * 0.5;
    const froth = fine(u, v * 0.25);
    const alpha = Math.max(0, 1 - v / edge) * (0.55 + froth * 0.45);
    return [255, 255, 255, alpha * 235];
  });
}

/**
 * A wall from the ground (v = 1, the bottom row) to the eaves (v = 0): a stone footing, cream plaster,
 * and a wooden beam under the roof. One texture spans the whole height of a wall.
 */
export function wallPixels() {
  const plaster = tileFbm('plaster', 4, 4);
  const stone = tileNoise(10, 'stone');
  return paintPixels(SIZE, SIZE * 2, (u, v, x, y) => {
    const fromBottom = 1 - v;
    if (fromBottom < 0.13) {
      // Footing: rounded stones in courses.
      const courses = fromBottom / (0.13 / 3);
      const row = Math.floor(courses);
      const course = courses - row;
      const across = (u * 4 + row * 0.5) % 1;
      const mortar = course < 0.1 || across < 0.05 ? 0.62 : 1;
      return mix(hex('#8f8a80'), hex('#bdb7aa'), stone(u, v)).map((c) => c * mortar);
    }
    if (fromBottom > 0.93) {
      const grain = Math.sin(y * 0.9 + Math.sin(x * 0.05) * 3) * 0.5 + 0.5;
      return mix(hex('#6b4529'), hex('#8a5c37'), grain);
    }
    const t = plaster(u, v);
    const shadeUnderBeam = fromBottom > 0.88 ? 0.86 + (0.93 - fromBottom) * 2.8 : 1;
    return mix(hex('#e9dcc2'), hex('#fbf3e2'), t).map((c) => c * shadeUnderBeam);
  });
}

/** Shingles in rows, each a rounded tile with a shadow under its lower edge. `tint` is the roof colour. */
export function roofPixels(tint) {
  const base = hex(tint);
  const n = tileNoise(16, `roof-${tint}`);
  const rows = 4;
  const cols = 4;
  return paintPixels(SIZE, SIZE, (u, v) => {
    const rv = v * rows;
    const row = Math.floor(rv);
    const fy = rv - row;
    const fx = (u * cols + (row % 2) * 0.5) % 1;
    // Rounded lower edge: each shingle's bottom bulges down in the middle.
    const curve = 0.82 + Math.sin(fx * Math.PI) * 0.14;
    const gap = fx < 0.03 || fx > 0.97;
    let k = 0.78 + fy * 0.32;
    if (fy > curve) k = 0.55;
    if (gap) k *= 0.7;
    const variation = 0.92 + n(u, v) * 0.16;
    return base.map((c) => c * k * variation);
  });
}

/** A canvas from RGBA pixels. */
export function pixelsToCanvas({ width, height, data }) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.getContext('2d').putImageData(new ImageData(data, width, height), 0, 0);
  return canvas;
}

/** A smoothly filtered, repeating texture with mipmaps: the game-style counterpart of configurePixelTexture(). */
export function smoothTexture(pixels, { anisotropy = 8 } = {}) {
  const texture = new CanvasTexture(pixelsToCanvas(pixels));
  texture.colorSpace = SRGBColorSpace;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = anisotropy;
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.needsUpdate = true;
  return texture;
}

/** Every texture the game-style world uses, keyed like the HD-2D env entries where they overlap. */
export function makeGameEnv() {
  const env = {
    grass: grassPixels(),
    path: pathPixels(),
    cliff: cliffPixels(),
    water: waterPixels(),
    foam: foamPixels(),
    wall: wallPixels(),
    roof_red: roofPixels('#d4473d'),
    roof_blue: roofPixels('#3d6fc9'),
  };
  return Object.fromEntries(Object.entries(env).map(([key, pixels]) => [key, { texture: smoothTexture(pixels), width: pixels.width, height: pixels.height, procedural: true }]));
}
