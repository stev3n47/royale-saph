// Crisp pixel-art placeholders drawn on canvases. Used whenever the manifest or
// an individual entry is missing, so the game always has something to show.
import { createRng, deriveSeed, hashString } from '../core/rng.js';
import { pixelsToCanvas } from './gameTextures.js';
import { grassPixelArt, pathPixelArt, rockPixelArt, roofPixelArt, sandPixelArt, tallGrassPixelArt, wallPixelArt } from './pixelEnv.js';

export const PLACEHOLDER_TRAINER = Object.freeze({
  frameWidth: 32,
  frameHeight: 32,
  cols: 3,
  rows: 4,
  walkCycle: [1, 0, 2, 0],
  idleColumn: 0,
  fps: 7,
});
export const ENV_KEYS = ['grass', 'tall_grass', 'path', 'water', 'cliff', 'wall', 'roof_red', 'roof_blue', 'tree'];
export const CUTOUT_KEYS = new Set(['tall_grass', 'tree']);

const TYPE_COLOURS = {
  normal: '#b8b08d', fire: '#f08a3c', water: '#4a8fe0', electric: '#f5d23c', grass: '#6abf5a',
  ice: '#8fd8e0', fighting: '#c0504a', poison: '#a05cb8', ground: '#d8b867', flying: '#a3a8f0',
  psychic: '#f0628a', bug: '#a8b83a', rock: '#b8a35c', ghost: '#6f5a9c', dragon: '#6f4cf0',
  dark: '#6f5a4c', steel: '#b8b8d0', fairy: '#f0a8c8',
};
const ITEM_COLOURS = {
  ball: '#e0443c', heal: '#b05cd8', revive: '#f0c83c', stone: '#5cb8e0',
  tm: '#5c8ce0', held: '#e09c3c', evo: '#68c86a', xp: '#f0e070',
};

function canvas2d(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  return { canvas, ctx };
}

const hsl = (h, s, l) => `hsl(${Math.round(h) % 360}, ${s}%, ${l}%)`;

/** A well-spread hue per id (the raw FNV hash clusters for ids that differ in one character). */
export function hueForId(id) {
  return deriveSeed(hashString(String(id)), 'hue') % 360;
}

/** Paints a canvas pixel by pixel. `fn(x, y)` returns [r, g, b] or [r, g, b, a]. */
function paint(width, height, fn) {
  const { canvas, ctx } = canvas2d(width, height);
  const image = ctx.createImageData(width, height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b, a = 255] = fn(x, y);
      const i = (y * width + x) * 4;
      image.data[i] = r;
      image.data[i + 1] = g;
      image.data[i + 2] = b;
      image.data[i + 3] = a;
    }
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

// ---------------------------------------------------------------- trainers

function trainerPalette(id) {
  const h = hueForId(id);
  return {
    outline: '#1c1a2a', skin: '#f4c9a0', skinShade: '#d69f78', eye: '#1c1a2a', white: '#ffffff',
    hair: hsl(h + 190, 30, 26), cap: hsl(h, 72, 50), capShade: hsl(h, 72, 36),
    shirt: hsl(h + 35, 58, 58), shirtShade: hsl(h + 35, 58, 44), pants: '#36405f', shoes: '#2b2531',
  };
}

/** Rectangles [x, y, w, h, colour] for one 32x32 frame. `dir` is down, up or left. */
function trainerParts(dir, step, pal) {
  const parts = [];
  const add = (x, y, w, h, c) => parts.push([x, y, w, h, c]);
  const swing = step === 1 ? 1 : step === 2 ? -1 : 0;
  if (dir === 'left') {
    add(15 - swing * 2, 23, 3, 6, pal.pants);
    add(14 - swing * 2, 29, 4, 2, pal.shoes);
    add(14 + swing * 2, 23, 3, 6, pal.pants);
    add(13 + swing * 2, 29, 4, 2, pal.shoes);
    add(11, 16, 10, 7, pal.shirt);
    add(11, 21, 10, 2, pal.shirtShade);
    add(14 + swing, 17, 3, 4, pal.shirtShade);
    add(14 + swing, 21, 3, 2, pal.skin);
    add(10, 8, 11, 8, pal.skin);
    add(17, 9, 4, 6, pal.hair);
    add(16, 11, 1, 2, pal.skinShade);
    add(12, 11, 2, 3, pal.eye);
    add(10, 5, 11, 4, pal.cap);
    add(11, 4, 9, 1, pal.cap);
    add(6, 9, 7, 1, pal.capShade);
    return parts;
  }
  const liftLeft = step === 2 ? 1 : 0;
  const liftRight = step === 1 ? 1 : 0;
  add(12, 23, 3, 6 - liftLeft, pal.pants);
  add(12, 29 - liftLeft, 3, 2, pal.shoes);
  add(17, 23, 3, 6 - liftRight, pal.pants);
  add(17, 29 - liftRight, 3, 2, pal.shoes);
  add(10, 16, 12, 7, pal.shirt);
  add(10, 21, 12, 2, pal.shirtShade);
  add(8, 17 - swing, 2, 4, pal.shirtShade);
  add(8, 21 - swing, 2, 2, pal.skin);
  add(22, 17 + swing, 2, 4, pal.shirtShade);
  add(22, 21 + swing, 2, 2, pal.skin);
  if (dir === 'up') {
    add(10, 8, 12, 8, pal.hair);
    add(13, 15, 6, 1, pal.skinShade);
    add(9, 5, 14, 5, pal.cap);
    add(10, 4, 12, 1, pal.cap);
  } else {
    add(10, 8, 12, 8, pal.skin);
    add(10, 9, 2, 5, pal.hair);
    add(20, 9, 2, 5, pal.hair);
    add(13, 11, 2, 3, pal.eye);
    add(17, 11, 2, 3, pal.eye);
    add(13, 11, 1, 1, pal.white);
    add(17, 11, 1, 1, pal.white);
    add(15, 14, 2, 1, pal.skinShade);
    add(9, 5, 14, 4, pal.cap);
    add(10, 4, 12, 1, pal.cap);
    add(9, 9, 14, 1, pal.capShade);
    add(15, 6, 2, 2, pal.white);
  }
  return parts;
}

function drawTrainerFrame(ctx, ox, oy, dir, step, pal) {
  const mirror = dir === 'right';
  const parts = trainerParts(mirror ? 'left' : dir, step, pal);
  const px = (x, w) => (mirror ? 32 - x - w : x);
  ctx.fillStyle = pal.outline;
  for (const [x, y, w, h] of parts) ctx.fillRect(ox + px(x, w) - 1, oy + y - 1, w + 2, h + 2);
  for (const [x, y, w, h, c] of parts) {
    ctx.fillStyle = c;
    ctx.fillRect(ox + px(x, w), oy + y, w, h);
  }
}

/** A colour-coded 4-direction trainer sheet (rows: down, left, right, up). */
export function makeTrainerSheet(id) {
  const { frameWidth: fw, frameHeight: fh, cols, rows } = PLACEHOLDER_TRAINER;
  const { canvas, ctx } = canvas2d(fw * cols, fh * rows);
  const pal = trainerPalette(id);
  ['down', 'left', 'right', 'up'].forEach((dir, row) => {
    for (let col = 0; col < cols; col++) drawTrainerFrame(ctx, col * fw, row * fh, dir, col, pal);
  });
  return canvas;
}

// ---------------------------------------------------------------- environment

function waterTile(rng) {
  return paint(32, 32, (x, y) => {
    const wave = (y + Math.round(2 * Math.sin((x / 32) * Math.PI * 2))) % 8 === 0;
    if (wave) return [150, 204, 244];
    return rng.next() < 0.06 ? [54, 124, 200] : [66, 142, 216];
  });
}

function treeCutout(rng) {
  const blobs = [[16, 20, 12], [9, 28, 8], [23, 28, 8], [16, 11, 8]];
  const inside = (x, y) => blobs.some(([cx, cy, r]) => (x - cx) ** 2 + (y - cy) ** 2 <= r * r);
  return paint(32, 64, (x, y) => {
    if (inside(x, y)) {
      const edge = !inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1) || !inside(x, y + 1);
      if (edge) return [30, 72, 38];
      const s = (x - 8) * 0.45 + (y - 6) * 0.75 + (rng.next() - 0.5) * 6;
      if (s < 8) return [104, 184, 86];
      if (s > 24) return [40, 102, 50];
      return [62, 142, 62];
    }
    if (y >= 34 && x >= 13 && x <= 18) return x === 13 || x === 18 ? [78, 50, 32] : [112, 76, 48];
    if (y >= 60 && x >= 11 && x <= 20) return [78, 50, 32];
    return [0, 0, 0, 0];
  });
}

/**
 * A pixel-art texture for one of the nine env keys, or 'sand' (drawn in code only): ground textures span four
 * tiles (pixelEnv.js), rock two, a wall a tile wide and a house tall, the rest a tile (the tree 1 x 2).
 */
export function makeEnvTile(key) {
  const rng = createRng(hashString(key));
  switch (key) {
    case 'grass': return pixelsToCanvas(grassPixelArt());
    case 'tall_grass': return pixelsToCanvas(tallGrassPixelArt());
    case 'path': return pixelsToCanvas(pathPixelArt());
    case 'sand': return pixelsToCanvas(sandPixelArt());
    case 'water': return waterTile(rng);
    case 'cliff': return pixelsToCanvas(rockPixelArt());
    case 'wall': return pixelsToCanvas(wallPixelArt());
    case 'roof_red': return pixelsToCanvas(roofPixelArt([206, 74, 60]));
    case 'roof_blue': return pixelsToCanvas(roofPixelArt([70, 112, 204]));
    case 'tree': return treeCutout(rng);
    default: return pixelsToCanvas(grassPixelArt());
  }
}

// ---------------------------------------------------------------- items and Pokémon

/** A 32x32 item icon coloured by category. */
export function makeItemIcon(category) {
  const colour = ITEM_COLOURS[category] ?? '#cccccc';
  const { canvas, ctx } = canvas2d(32, 32);
  ctx.fillStyle = '#1c1a2a';
  ctx.beginPath();
  ctx.arc(16, 16, 12, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = colour;
  ctx.beginPath();
  ctx.arc(16, 16, 11, 0, Math.PI * 2);
  ctx.fill();
  if (category === 'ball') {
    ctx.fillStyle = '#f4f4f4';
    ctx.fillRect(5, 17, 22, 9);
    ctx.fillStyle = '#1c1a2a';
    ctx.fillRect(5, 15, 22, 2);
  }
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(10, 9, 3, 3);
  return canvas;
}

/** A static 40x40 blob coloured by the Pokémon's first type. */
export function makePokemonPlaceholder(types = ['normal']) {
  const fill = TYPE_COLOURS[types[0]] ?? TYPE_COLOURS.normal;
  const { canvas, ctx } = canvas2d(40, 40);
  ctx.fillStyle = '#1c1a2a';
  ctx.beginPath();
  ctx.ellipse(20, 25, 14, 13, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.ellipse(20, 25, 13, 12, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
  ctx.fillRect(14, 28, 12, 6);
  ctx.fillStyle = '#1c1a2a';
  ctx.fillRect(14, 20, 3, 4);
  ctx.fillRect(23, 20, 3, 4);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(14, 20, 1, 1);
  ctx.fillRect(23, 20, 1, 1);
  return canvas;
}
