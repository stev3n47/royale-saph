import { describe, expect, it } from 'vitest';
import { GROUND_TEXELS, bayer, grassPixelArt, pathPixelArt, rockPixelArt, roofPixelArt, sandPixelArt, tallGrassPixelArt, wallPixelArt } from '../../src/assets/pixelEnv.js';
import { LOOKS } from '../../src/engine/post.js';

const pixel = ({ width, data }, x, y) => Array.from(data.slice((y * width + x) * 4, (y * width + x) * 4 + 4));
const average = ({ data }) => {
  const sum = [0, 0, 0];
  for (let i = 0; i < data.length; i += 4) for (let c = 0; c < 3; c++) sum[c] += data[i + c];
  return sum.map((v) => v / (data.length / 4));
};

describe('HD-2D pixel art', () => {
  it('spans four tiles for the ground, in the right colours, and opaque', () => {
    const grass = grassPixelArt();
    const path = pathPixelArt();
    const sand = sandPixelArt();
    for (const texture of [grass, path, sand]) {
      expect(texture.width).toBe(GROUND_TEXELS);
      for (let i = 3; i < texture.data.length; i += 4) expect(texture.data[i]).toBe(255);
    }
    const [gr, gg, gb] = average(grass);
    expect(gg).toBeGreaterThan(gr * 1.3);
    expect(gg).toBeGreaterThan(gb * 1.3);
    const [pr, , pb] = average(path);
    expect(pr).toBeGreaterThan(pb * 1.3);
    expect(average(sand)[0]).toBeGreaterThan(average(path)[0]);
  });

  it('uses a handful of tones, as pixel art does', () => {
    const tones = new Set();
    const grass = grassPixelArt();
    for (let i = 0; i < grass.data.length; i += 4) tones.add(grass.data.slice(i, i + 3).join());
    expect(tones.size).toBeLessThan(16);
  });

  it('lays the wall out as the game-style wall: beam on top, plaster, stone footing at the bottom', () => {
    const wall = wallPixelArt();
    expect([wall.width, wall.height]).toEqual([32, 64]);
    expect(pixel(wall, 10, 1)[0]).toBeLessThan(130); // timber
    expect(pixel(wall, 10, 32)[0]).toBeGreaterThan(220); // plaster
    const stone = pixel(wall, 10, 62);
    expect(Math.abs(stone[0] - stone[2])).toBeLessThan(30); // grey
  });

  it('shades roofs in their own colour and rock in ledges', () => {
    const red = average(roofPixelArt([206, 74, 60]));
    expect(red[0]).toBeGreaterThan(red[2] * 2);
    const rock = rockPixelArt();
    expect(rock.width).toBe(64);
    const [r, g, b] = average(rock);
    expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeLessThan(30);
  });

  it('roots tall grass on the bottom row of a cutout', () => {
    const grass = tallGrassPixelArt();
    const bottom = Array.from({ length: 32 }, (_, x) => pixel(grass, x, 31)[3]).filter((a) => a === 255).length;
    const top = Array.from({ length: 32 }, (_, x) => pixel(grass, x, 0)[3]).filter((a) => a === 255).length;
    expect(bottom).toBeGreaterThan(8);
    expect(top).toBe(0);
  });

  it('dithers with every threshold of a 4x4 Bayer matrix', () => {
    const values = new Set();
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) values.add(bayer(x, y));
    expect(values.size).toBe(16);
    expect(bayer(5, 6)).toBe(bayer(1, 2));
  });
});

describe('post-processing looks', () => {
  it('grades the HD-2D diorama more strongly than the game-style look', () => {
    expect(Object.keys(LOOKS).sort()).toEqual(['game', 'hd2d']);
    expect(LOOKS.hd2d.grade.vignette).toBeGreaterThan(LOOKS.game.grade.vignette);
    expect(LOOKS.hd2d.bloom[0]).toBeGreaterThan(LOOKS.game.bloom[0]);
  });
});
