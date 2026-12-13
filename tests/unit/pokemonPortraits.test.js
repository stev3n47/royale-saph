import { Box3, PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { finishPixelSprite, frameBox } from '../../src/engine/pokemonPortraits.js';

describe('frameBox', () => {
  it('centres a box and fills most of the frame with it', () => {
    const camera = new PerspectiveCamera(24, 1, 0.01, 100);
    const box = new Box3(new Vector3(-0.5, 0, -0.3), new Vector3(0.5, 2, 0.3));
    frameBox(camera, box);
    const points = [];
    for (let i = 0; i < 8; i++) {
      points.push(new Vector3(i & 1 ? 0.5 : -0.5, i & 2 ? 2 : 0, i & 4 ? 0.3 : -0.3).project(camera));
    }
    const xs = points.map((p) => p.x);
    const ys = points.map((p) => p.y);
    // The taller side spans 80% of the frame, and the box sits in the middle.
    expect((Math.max(...ys) - Math.min(...ys)) / 2).toBeCloseTo(0.8, 2);
    expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(Math.max(...ys) - Math.min(...ys));
    expect((Math.max(...xs) + Math.min(...xs)) / 2).toBeCloseTo(0, 2);
    expect((Math.max(...ys) + Math.min(...ys)) / 2).toBeCloseTo(0, 2);
    // From in front and a little above.
    expect(camera.position.z).toBeGreaterThan(0);
    expect(camera.position.y).toBeGreaterThan(1);
  });
});

describe('finishPixelSprite', () => {
  const pixel = (data, width, x, y) => [...data.slice((y * width + x) * 4, (y * width + x) * 4 + 4)];

  it('snaps alpha, outlines the sprite and lays a shadow beneath it', () => {
    const width = 7;
    const height = 7;
    const data = new Uint8ClampedArray(width * height * 4);
    data.set([200, 100, 50, 200], (3 * width + 3) * 4); // the sprite: one pixel, mostly opaque
    data.set([90, 90, 90, 100], (0 * width + 0) * 4); // a faint edge pixel, dropped
    finishPixelSprite(data, width, height, { x: 3.5, y: 6.2, rx: 3, ry: 0.6 });
    expect(pixel(data, width, 3, 3)).toEqual([200, 100, 50, 255]);
    expect(pixel(data, width, 0, 0)[3]).toBe(0);
    // Its four neighbours are outline, opaque; a diagonal one is not.
    for (const [x, y] of [[2, 3], [4, 3], [3, 2], [3, 4]]) expect(pixel(data, width, x, y)[3]).toBe(255);
    expect(pixel(data, width, 2, 2)[3]).toBe(0);
    // The shadow: dark in the middle, lighter at the rim, nothing outside.
    const middle = pixel(data, width, 3, 6);
    const rim = pixel(data, width, 1, 6);
    expect(middle[3]).toBeGreaterThan(rim[3]);
    expect(rim[3]).toBeGreaterThan(0);
    expect(pixel(data, width, 0, 6)[3]).toBe(0);
    expect(pixel(data, width, 3, 5)[3]).toBe(0);
  });
});
