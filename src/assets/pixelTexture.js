// Every pixel-art texture goes through here: nearest filtering, no mipmaps, sRGB.
import { CanvasTexture, DataTexture, NearestFilter, RepeatWrapping, SRGBColorSpace } from 'three';

export function configurePixelTexture(texture, { repeat = false } = {}) {
  texture.colorSpace = SRGBColorSpace;
  texture.magFilter = NearestFilter;
  texture.minFilter = NearestFilter;
  texture.generateMipmaps = false;
  texture.flipY = true; // sprite rows are indexed top-to-bottom with this setting
  if (repeat) {
    texture.wrapS = RepeatWrapping;
    texture.wrapT = RepeatWrapping;
  }
  texture.needsUpdate = true;
  return texture;
}

export function canvasPixelTexture(canvas, options) {
  return configurePixelTexture(new CanvasTexture(canvas), options);
}

/**
 * A pixel-art texture of raw RGBA bytes, `width` x `height`, rows from the bottom up (v = 0 is the first row): no
 * flipY, as data needs none. Sprite stacks' slices and puffs are made this way.
 */
export function dataPixelTexture(data, width, height) {
  const texture = new DataTexture(data, width, height);
  texture.colorSpace = SRGBColorSpace;
  texture.magFilter = NearestFilter;
  texture.minFilter = NearestFilter;
  texture.generateMipmaps = false;
  texture.flipY = false;
  texture.needsUpdate = true;
  return texture;
}

/**
 * The RGBA bytes of an image, canvas or bitmap, top row first, or null where they cannot be read (no DOM, or an
 * image from another origin served without CORS).
 */
export function imagePixels(image) {
  try {
    const width = image?.naturalWidth || image?.width;
    const height = image?.naturalHeight || image?.height;
    if (!width || !height || typeof document === 'undefined') return null;
    // Always a canvas of its own: reading back from one that is also drawn on slows both.
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(image, 0, 0);
    return ctx.getImageData(0, 0, width, height).data;
  } catch {
    return null;
  }
}
