// Loads a SpriteCollab-style sprite folder (AnimData.xml and <Anim>-Anim.png sheets): PMDCollab's Pokémon, and
// the Gen 4 trainers cut into the same layout in the pokemon-arena project. THREE-free; the browser's Image and
// canvas are used only through the loaders, which tests replace.
import { firstAnim, parseAnimData } from './animData.js';

/** Alpha above which a pixel counts as part of the body when measuring it. */
const SOLID = 40;

async function fetchText(url) {
  const response = await fetch(url);
  if (!response.ok) throw Object.assign(new Error(`HTTP ${response.status}`), { missing: response.status === 404 });
  return response.text();
}

async function loadImage(url) {
  const image = new Image();
  image.crossOrigin = 'anonymous';
  image.src = url;
  await image.decode();
  return image;
}

/**
 * The body in a sheet's first frame (column 0, row 0: facing down): { top, bottom } in pixels from the frame's top
 * edge, bottom exclusive; null if it cannot be read.
 */
function measureImage(image, frameWidth, frameHeight) {
  try {
    const canvas = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(frameWidth, frameHeight) : Object.assign(document.createElement('canvas'), { width: frameWidth, height: frameHeight });
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(image, 0, 0, frameWidth, frameHeight, 0, 0, frameWidth, frameHeight);
    return bodyRows(ctx.getImageData(0, 0, frameWidth, frameHeight).data, frameWidth, frameHeight);
  } catch {
    return null;
  }
}

/** The first and last rows (bottom exclusive) holding a solid pixel in RGBA `data`, or null if none do. */
export function bodyRows(data, width, height) {
  let top = -1;
  let bottom = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] > SOLID) {
        if (top < 0) top = y;
        bottom = y + 1;
        break;
      }
    }
  }
  return top < 0 ? null : { top, bottom };
}

/**
 * Where a sprite stands and how tall it is, from `rows` = bodyRows() of its standing frame: `foot` is how far below
 * the frame's centre its feet are, and `height` its height, both in pixels. Frames are drawn centred on the
 * creature, so every animation shares the same foot. Without a measurement, a guess from the frame size.
 */
export function bodyOf(rows, frameHeight) {
  const top = rows?.top ?? Math.round(frameHeight * 0.25);
  const bottom = rows?.bottom ?? Math.round(frameHeight * 0.7);
  return { foot: bottom - frameHeight / 2, height: Math.max(4, bottom - top) };
}

/**
 * Opens a loader for sprite folders. `load` replaces { text, image, measure } for tests: text(url) and image(url)
 * return promises; measure(image, frameWidth, frameHeight) returns bodyRows() or null. `gate` wraps each request,
 * to limit how many run at once.
 */
export function createSheetLoader({ load = {}, gate = (fn, url) => fn(url) } = {}) {
  const loaders = { text: fetchText, image: loadImage, measure: measureImage, ...load };

  /** A sheet: { name, file, image, frameWidth, frameHeight, durations, rows, hitFrame }; null if missing or broken. */
  async function sheet(dir, anim) {
    if (!anim) return null;
    try {
      const image = await gate(loaders.image, `${dir}${anim.file}-Anim.png`);
      const rows = Math.max(1, Math.round((image.naturalHeight || image.height) / anim.frameHeight));
      return { ...anim, image, rows };
    } catch {
      return null;
    }
  }

  return {
    /**
     * Loads a folder: AnimData.xml, then the sheets for `roles`, each a list of animation names, best first.
     * Sheets in `first` arrive before the promise resolves; the rest load after, into `sheets` as they come, and
     * `rest` resolves once they have. Returns { data, sheets: { [role]: sheet|null }, body, rest }. Rejects if
     * none of `first` loads.
     */
    async open(dir, roles, { first = Object.keys(roles) } = {}) {
      const data = parseAnimData(await gate(loaders.text, `${dir}AnimData.xml`));
      const anims = Object.fromEntries(Object.entries(roles).map(([role, names]) => [role, firstAnim(data, names)]));
      // Roles that share a sheet load it once.
      const byFile = new Map();
      const sheetFor = (role) => {
        const anim = anims[role];
        if (!anim) return Promise.resolve(null);
        if (!byFile.has(anim.file)) byFile.set(anim.file, sheet(dir, anim));
        return byFile.get(anim.file).then((s) => s && { ...s, name: anim.name, durations: anim.durations, hitFrame: anim.hitFrame });
      };
      const sheets = Object.fromEntries(Object.keys(roles).map((role) => [role, null]));
      await Promise.all(first.map(async (role) => (sheets[role] = await sheetFor(role))));
      const standing = first.map((role) => sheets[role]).find(Boolean);
      if (!standing) throw new Error(`no sheets in ${dir}`);
      const body = bodyOf(loaders.measure(standing.image, standing.frameWidth, standing.frameHeight), standing.frameHeight);
      const rest = Promise.all(
        Object.keys(roles)
          .filter((role) => !first.includes(role))
          .map(async (role) => (sheets[role] = await sheetFor(role))),
      ).then(() => sheets);
      return { data, sheets, body, rest };
    },
  };
}
