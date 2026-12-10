// Every pixel-art texture goes through here: nearest filtering, no mipmaps, sRGB.
import { CanvasTexture, NearestFilter, RepeatWrapping, SRGBColorSpace } from 'three';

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
