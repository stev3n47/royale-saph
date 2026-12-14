// The sprite look's island in HeartGold/SoulSilver's colours: ground, tree and flower art cut at runtime from the
// HGSS strip of pokemon-arena's atlas (assets/arena.png, at the pinned commit; HGSS map textures ripped by
// Kuramapika1 from The Models Resource). Nothing of it is stored in this repository. Tall grass is made here from
// HGSS's tall-grass texture, with blades cut along its top.
import { ARENA, arenaUrl } from './arenaAssets.js';
import { withTimeout } from './cobblemon.js';
import { canvasPixelTexture } from './pixelTexture.js';

export const HGSS_ATLAS = 'assets/arena.png';

/** Where each piece is in the atlas: [x, y, width, height] in pixels. */
export const HGSS_RECTS = Object.freeze({
  grass: [108, 250, 32, 32],
  grassLight: [336, 250, 16, 16],
  tall: [353, 250, 16, 16],
  path: [141, 250, 32, 32],
  beach: [174, 250, 32, 32],
  rock: [207, 250, 32, 32],
  town: [0, 250, 64, 64],
  sea: [240, 250, 32, 32],
  tree: [65, 250, 42, 43],
  boulder: [273, 250, 30, 30],
  tuft: [370, 250, 13, 11],
  flowerRed: [304, 250, 15, 16],
  flowerWhite: [320, 250, 15, 16],
});

/** The tall-grass card's size in pixels: a tile wide, and tall enough to hide a trainer's legs. */
export const TALL_GRASS_SIZE = [32, 20];

/** Rows above the top of each column of tall grass: pointed blades four pixels apart, alternately taller. */
export function bladeTop(x) {
  return [3, 1, 0, 2][x % 4] + ((x >> 2) % 2 ? 2 : 0);
}

function canvas(width, height) {
  return Object.assign(document.createElement('canvas'), { width, height });
}

function crop(image, [x, y, w, h]) {
  const out = canvas(w, h);
  out.getContext('2d').drawImage(image, x, y, w, h, 0, 0, w, h);
  return out;
}

/** Tall grass: the HGSS texture tiled, its top cut into blades with a dark rim, its foot a shade darker. */
function tallGrass(tall) {
  const [w, h] = TALL_GRASS_SIZE;
  const out = canvas(w, h);
  const ctx = out.getContext('2d');
  for (let y = 0; y < h; y += tall.height) for (let x = 0; x < w; x += tall.width) ctx.drawImage(tall, x, y);
  const image = ctx.getImageData(0, 0, w, h);
  const d = image.data;
  for (let x = 0; x < w; x++) {
    const top = bladeTop(x);
    for (let y = 0; y < h; y++) {
      const i = (y * w + x) * 4;
      if (y < top) d[i + 3] = 0;
      else if (y === top) [d[i], d[i + 1], d[i + 2]] = [41, 123, 90];
      else if (y >= h - 3) for (let c = 0; c < 3; c++) d[i + c] = Math.round(d[i + c] * 0.82);
    }
  }
  ctx.putImageData(image, 0, 0);
  return out;
}

const entry = (source, kind) => ({ texture: canvasPixelTexture(source), kind, width: source.width, height: source.height, procedural: false });

async function loadImage(url) {
  const image = new Image();
  image.crossOrigin = 'anonymous';
  image.src = url;
  await image.decode();
  return image;
}

/**
 * Loads the atlas and cuts the island's art from it: env entries (as library.js makes them) for grass, path,
 * sand, cliff, tree and tall_grass, and `decor`: flowers and tufts to scatter on the grass. Resolves to null if the
 * atlas does not arrive within `budgetMs`.
 */
export async function loadHgssEnv({ budgetMs = 8000, load = loadImage } = {}) {
  try {
    const image = await withTimeout(load(arenaUrl(HGSS_ATLAS)), budgetMs);
    const piece = (name) => crop(image, HGSS_RECTS[name]);
    return {
      commit: ARENA.commit,
      env: {
        grass: entry(piece('grass'), 'tile'),
        path: entry(piece('path'), 'tile'),
        sand: entry(piece('beach'), 'tile'),
        cliff: entry(piece('rock'), 'tile'),
        tree: entry(piece('tree'), 'cutout'),
        tall_grass: entry(tallGrass(piece('tall')), 'cutout'),
      },
      decor: {
        flowerRed: entry(piece('flowerRed'), 'cutout'),
        flowerWhite: entry(piece('flowerWhite'), 'cutout'),
        tuft: entry(piece('tuft'), 'cutout'),
        boulder: entry(piece('boulder'), 'cutout'),
      },
    };
  } catch (err) {
    console.warn(`[hgss] Island art unavailable (${err.message}); using the pixel-art island.`);
    return null;
  }
}
