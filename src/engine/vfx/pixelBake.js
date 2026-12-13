// Bakes a pixelfx effect (https://github.com/patch-gg/pixelfx, MIT) into one sprite-sheet atlas.
// No three.js here, so it runs, and is tested, in Node.
//
// Each pixel is stored premultiplied, with the effect's glow added on top:
//   rgb = color.rgb * color.a + light.rgb,   a = color.a
// (pixelfx has already scaled light by the effect's `light` option while painting.)
// Drawn with blend (ONE, ONE_MINUS_SRC_ALPHA), solid pixels cover what is behind them and glow
// adds light without hiding it. Plain alpha-tested cut-outs would throw the glow away.
import { clearFrame, createFrame, createFx } from 'pixelfx';

/** Largest atlas side in texels; WebGL2 guarantees at least 4096. */
export const MAX_ATLAS = 4096;

/** Columns that keep the atlas roughly square and inside MAX_ATLAS. */
export function atlasLayout(frames, width, height) {
  let cols = Math.max(1, Math.min(frames, Math.round(Math.sqrt((frames * height) / width))));
  cols = Math.min(cols, Math.floor(MAX_ATLAS / width));
  const rows = Math.ceil(frames / cols);
  if (cols < 1 || rows * height > MAX_ATLAS) {
    throw new Error(`pixelfx atlas would exceed ${MAX_ATLAS}px (${frames} frames of ${width}x${height})`);
  }
  return { cols, rows };
}

/**
 * @param {{ meta: object, create?: Function }} mod - a pixelfx effect module (import * as mod from 'pixelfx/fx/...')
 * @param {object} [options] - the effect's own options: seed, palette, ...
 * @param {{ fps?: number }} [settings]
 */
export function bakePixelFx(mod, options = {}, { fps } = {}) {
  const meta = mod.meta ?? {};
  if (!Array.isArray(meta.size)) throw new Error('pixelfx effect has no meta.size');
  const [width, height] = meta.size;
  const [originX, originY] = meta.origin ?? [width / 2, height];
  const rate = fps ?? meta.fps ?? 30;
  const duration = meta.duration ?? 1;
  const loop = !!meta.loop;
  const frames = Math.max(1, Math.round(duration * rate) + (loop ? 0 : 1));
  const { cols, rows } = atlasLayout(frames, width, height);
  const atlasWidth = cols * width;
  const atlasHeight = rows * height;
  const data = new Uint8Array(atlasWidth * atlasHeight * 4);

  const frame = createFrame(width, height);
  const fx = createFx(mod, { ...options, x: originX, y: originY });
  for (let i = 0; i < frames; i++) {
    if (i > 0) fx.update(1 / rate);
    clearFrame(frame);
    fx.draw(frame);
    const cellX = (i % cols) * width;
    const cellY = Math.floor(i / cols) * height;
    for (let y = 0; y < height; y++) {
      // Rows go bottom-up, as WebGL samples them: frame row 0 of cell row 0 is the atlas's top line.
      let dst = ((atlasHeight - 1 - (cellY + y)) * atlasWidth + cellX) * 4;
      let src = y * width;
      for (let x = 0; x < width; x++, src++, dst += 4) {
        const c = frame.color[src];
        const l = frame.light[src];
        const a = c >>> 24;
        const k = a / 255;
        data[dst] = Math.min(255, (c & 255) * k + (l & 255));
        data[dst + 1] = Math.min(255, ((c >>> 8) & 255) * k + ((l >>> 8) & 255));
        data[dst + 2] = Math.min(255, ((c >>> 16) & 255) * k + ((l >>> 16) & 255));
        data[dst + 3] = a;
      }
    }
  }

  return { name: meta.name ?? 'effect', width, height, originX, originY, fps: rate, frames, cols, rows, loop, duration, atlasWidth, atlasHeight, data };
}
