// Defensive colour key: if a sprite sheet arrives with an opaque background, the
// background colour (taken from the corners) is made transparent.
import { canvasPixelTexture } from './pixelTexture.js';

/** Returns the background [r, g, b] if the image looks like it has an opaque one, else null. */
export function findKeyColour(data, width, height, tolerance = 6) {
  const corners = [0, width - 1, (height - 1) * width, height * width - 1].map((p) => p * 4);
  if (corners.some((i) => data[i + 3] !== 255)) return null;
  for (const i of corners) {
    const matches = corners.filter((j) =>
      Math.abs(data[i] - data[j]) + Math.abs(data[i + 1] - data[j + 1]) + Math.abs(data[i + 2] - data[j + 2]) <= tolerance,
    ).length;
    if (matches >= 3) return [data[i], data[i + 1], data[i + 2]];
  }
  return null;
}

/** Makes pixels close to the key colour transparent. Mutates `data`. Returns true if keyed. */
export function keyOutPixels(data, width, height, tolerance = 10) {
  const key = findKeyColour(data, width, height);
  if (!key) return false;
  for (let i = 0; i < data.length; i += 4) {
    const diff = Math.abs(data[i] - key[0]) + Math.abs(data[i + 1] - key[1]) + Math.abs(data[i + 2] - key[2]);
    if (diff <= tolerance) data[i + 3] = 0;
  }
  return true;
}

/**
 * Returns a keyed copy of a loaded texture, or the texture itself when it already
 * has transparency or cannot be read (a cross-origin image without CORS headers).
 */
export function keyOutTexture(texture) {
  const image = texture?.image;
  if (!image || !image.width || typeof document === 'undefined') return texture;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(image, 0, 0);
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
    if (!keyOutPixels(pixels.data, canvas.width, canvas.height)) return texture;
    ctx.putImageData(pixels, 0, 0);
    console.info(`[assets] keyed out an opaque background in ${image.src || 'a sprite sheet'}`);
    return canvasPixelTexture(canvas);
  } catch {
    return texture;
  }
}
