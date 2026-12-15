import { describe, expect, it } from 'vitest';
import { LOOK, lookFromSearch } from '../../src/engine/look.js';
import { OPEN_DOWN, OPEN_UP, decodePuff, distanceField, frameSpans, puffSheet, thicknessAt } from '../../src/engine/puff.js';
import { stackSlices } from '../../src/engine/stackCard.js';
import { PPU } from '../../src/engine/spriteAnim.js';
import { CARD_STRETCH, cardFrame } from '../../src/engine/spriteCard.js';
import { stackGeometry } from '../../src/world/stacks.js';
import {
  FALLBACK_TREE,
  TREE_SIZE,
  TUFT_SIZE,
  buildTree,
  buildTuft,
  countFilled,
  createGrid,
  filled,
  grassPalette,
  hexRgb,
  layerBounds,
  setVoxel,
  treePalette,
  voxelIndex,
} from '../../src/world/voxels.js';

/** An RGBA image `width` x `height` with the pixels `paint(x, y)` gives ([r, g, b] or null) opaque. */
function image(width, height, paint) {
  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const c = paint(x, y);
      if (!c) continue;
      rgba.set([...c, 255], (y * width + x) * 4);
    }
  }
  return rgba;
}

/** The puff at image pixel (x, y) of puffSheet()'s bottom-up data. */
function puffAt(data, width, height, x, y) {
  const i = ((height - 1 - y) * width + x) * 4;
  return { colour: [data[i], data[i + 1], data[i + 2]], ...decodePuff(data[i + 3]) };
}

describe('look', () => {
  it('turns on the sprite-stacking preview only for ?look=stack', () => {
    expect(lookFromSearch('?look=stack')).toBe('stack');
    expect(lookFromSearch('?seed=4&look=stack&debug=1')).toBe('stack');
    expect(lookFromSearch('?look=cards')).toBe('card');
    expect(lookFromSearch('')).toBe('card');
    expect(LOOK.stacked).toBe(false);
  });
});

describe('voxel models', () => {
  it('stores voxels layer by layer from the ground, each layer row by row from the back', () => {
    const grid = createGrid(3, 2, 4);
    setVoxel(grid, 2, 1, 1, [10, 20, 30]);
    expect(voxelIndex(grid, 2, 1, 1)).toBe(((1 * 2 + 1) * 3 + 2) * 4);
    expect([...grid.data.slice(voxelIndex(grid, 2, 1, 1), voxelIndex(grid, 2, 1, 1) + 4)]).toEqual([10, 20, 30, 255]);
    expect(filled(grid, 2, 1, 1)).toBe(true);
    expect(filled(grid, 1, 1, 1)).toBe(false);
    expect(filled(grid, -1, 0, 0)).toBe(false);
    expect(countFilled(grid)).toBe(1);
  });

  it("takes a tree's greens and browns from its art, darkest first, or falls back", () => {
    const art = image(8, 8, (x, y) => (y < 5 ? [20 + x * 25, 90 + x * 20 + y * 5, 30 + x * 6] : x > 2 && x < 5 ? [80 + y * 10, 50 + y * 6, 30] : null));
    const palette = treePalette(art);
    expect(palette.leaves).toHaveLength(4);
    expect(palette.bark).toHaveLength(3);
    for (const c of palette.leaves) expect(c[1]).toBeGreaterThan(c[0]);
    for (const c of palette.bark) expect(c[0]).toBeGreaterThan(c[2]);
    const luma = ([r, g, b]) => 0.299 * r + 0.587 * g + 0.114 * b;
    for (let i = 1; i < 4; i++) expect(luma(palette.leaves[i])).toBeGreaterThanOrEqual(luma(palette.leaves[i - 1]));
    expect(treePalette(null)).toEqual({ leaves: FALLBACK_TREE.leaves.map(hexRgb), bark: FALLBACK_TREE.bark.map(hexRgb) });
    expect(grassPalette(new Uint8Array(16)).leaves).toHaveLength(4);
  });

  it('builds trees the same way from the same seed, a trunk at the foot and boughs above, all in its colours', () => {
    const palette = treePalette(null);
    const a = buildTree(5, palette);
    expect(buildTree(5, palette).data).toEqual(a.data);
    expect(buildTree(6, palette).data).not.toEqual(a.data);
    expect([a.width, a.depth, a.height]).toEqual([TREE_SIZE.width, TREE_SIZE.depth, TREE_SIZE.height]);
    const cx = TREE_SIZE.width / 2;
    const at = (x, y, z) => [...a.data.slice(voxelIndex(a, x, y, z), voxelIndex(a, x, y, z) + 3)];
    // The trunk stands in the middle at the ground, in bark; the boughs spread wide above it, in leaves.
    expect(filled(a, cx, 0, cx)).toBe(true);
    expect(palette.bark).toContainEqual(at(cx, 0, cx));
    expect(filled(a, 2, 0, 2)).toBe(false);
    const leaves = new Set(palette.leaves.map(String));
    const bark = new Set(palette.bark.map(String));
    let wide = 0;
    for (let z = 0; z < a.depth; z++) {
      for (let x = 0; x < a.width; x++) {
        if (filled(a, x, 16, z) && Math.hypot(x + 0.5 - cx, z + 0.5 - cx) > 12) wide++;
      }
    }
    expect(wide).toBeGreaterThan(50);
    for (let i = 0; i < a.data.length; i += 4) {
      if (!a.data[i + 3]) continue;
      const c = String([a.data[i], a.data[i + 1], a.data[i + 2]]);
      expect(leaves.has(c) || bark.has(c)).toBe(true);
    }
    // Its top tier narrows to a tip.
    const bounds = layerBounds(a);
    expect(bounds[0].x1 - bounds[0].x0).toBeLessThan(10);
    expect(bounds.at(-1).y).toBe(0);
  });

  it('builds tufts of blades that rise from the ground and stay in the grid', () => {
    const tuft = buildTuft(3, grassPalette(null));
    expect([tuft.width, tuft.depth, tuft.height]).toEqual([TUFT_SIZE.width, TUFT_SIZE.depth, TUFT_SIZE.height]);
    expect(countFilled(tuft)).toBeGreaterThan(200);
    const bounds = layerBounds(tuft);
    // Wide at the roots, thinning towards the tips.
    const ground = bounds.find((b) => b.y === 0);
    expect(ground.x1 - ground.x0).toBeGreaterThan(TUFT_SIZE.width * 0.7);
    let low = 0;
    let high = 0;
    for (let z = 0; z < tuft.depth; z++) {
      for (let x = 0; x < tuft.width; x++) {
        if (filled(tuft, x, 1, z)) low++;
        if (filled(tuft, x, 9, z)) high++;
      }
    }
    expect(low).toBeGreaterThan(high);
  });

  it('lists each layer that has voxels, top first, cut to them', () => {
    const grid = createGrid(6, 5, 4);
    setVoxel(grid, 1, 0, 1, [1, 1, 1]);
    setVoxel(grid, 4, 0, 3, [1, 1, 1]);
    setVoxel(grid, 2, 2, 2, [1, 1, 1]);
    expect(layerBounds(grid)).toEqual([
      { y: 2, x0: 2, x1: 3, z0: 2, z1: 3 },
      { y: 0, x0: 1, x1: 5, z0: 1, z1: 4 },
    ]);
  });
});

describe('stacks', () => {
  it("draws a quad on top of each layer, a voxel apart, centred and cut to the layer's voxels", () => {
    const grid = createGrid(4, 4, 3);
    setVoxel(grid, 0, 0, 0, [9, 9, 9]);
    setVoxel(grid, 3, 0, 3, [9, 9, 9]);
    setVoxel(grid, 1, 2, 2, [9, 9, 9]);
    const geometry = stackGeometry(grid);
    const position = geometry.attributes.position;
    const uv = geometry.attributes.uv;
    expect(position.count).toBe(8); // two layers have voxels
    // Top layer first: the top of layer 2, over voxel (1, 2).
    expect(position.getY(0)).toBeCloseTo(3 / PPU);
    expect(position.getX(0)).toBeCloseTo((1 - 2) / PPU);
    expect(position.getZ(0)).toBeCloseTo((2 - 2) / PPU);
    expect(position.getX(2)).toBeCloseTo((2 - 2) / PPU);
    expect(position.getZ(2)).toBeCloseTo((3 - 2) / PPU);
    // Its UVs read layer 2's rows of the texture: 4 rows a layer, 12 in all.
    expect(uv.getY(0)).toBeGreaterThan(10 / 12);
    expect(uv.getY(1)).toBeLessThan(11 / 12);
    // Then the ground layer, across the whole grid; faces up.
    expect(position.getY(4)).toBeCloseTo(1 / PPU);
    expect(position.getX(4)).toBeCloseTo(-2 / PPU);
    expect(position.getX(6)).toBeCloseTo(2 / PPU);
    expect(geometry.attributes.normal.getY(0)).toBeGreaterThan(0.8);
    expect(geometry.index.count).toBe(12);
  });
});

describe('puffed sprites', () => {
  it('measures how far in from the edge each pixel is', () => {
    const rgba = image(7, 7, (x, y) => (x >= 1 && x <= 5 && y >= 1 && y <= 5 ? [200, 0, 0] : null));
    const d = distanceField(rgba, 7, 0, 0, 7, 7);
    expect(d[0]).toBe(0);
    expect(d[1 * 7 + 1]).toBe(1);
    expect(d[2 * 7 + 2]).toBe(2);
    expect(d[3 * 7 + 3]).toBe(3);
    // The frame's own edge is an edge too.
    const full = image(3, 3, () => [1, 2, 3]);
    expect(distanceField(full, 3, 0, 0, 3, 3)[4]).toBe(2);
  });

  it('is deepest in the middle of the body and thin at its edges, and slim where it is narrow', () => {
    expect(thicknessAt(0, 6)).toBe(0);
    expect(thicknessAt(1, 6)).toBeGreaterThanOrEqual(1);
    expect(thicknessAt(6, 6)).toBeCloseTo(6);
    expect(thicknessAt(9, 6)).toBeCloseTo(6);
    for (let d = 1; d < 6; d++) expect(thicknessAt(d + 1, 6)).toBeGreaterThan(thicknessAt(d, 6));
    expect(thicknessAt(1, 6)).toBeLessThan(2);
  });

  it('wraps outlines round the edges and keeps thin lines off the inside of the body', () => {
    const dark = [20, 20, 20];
    const body = [200, 120, 60];
    // A 10 x 10 body with a dark outline, a dark line across its middle, and a second frame beside it.
    const rgba = image(24, 12, (x, y) => {
      const fx = x % 12;
      if (fx < 1 || fx > 10 || y < 1 || y > 10) return null;
      if (fx === 1 || fx === 10 || y === 1 || y === 10) return dark;
      if (y === 5) return dark;
      return body;
    });
    const { data, thickness } = puffSheet(rgba, 24, 12, 12, 12);
    expect(thickness).toBeGreaterThan(1);
    const top = puffAt(data, 24, 12, 5, 1);
    expect(top.colour).toEqual(body); // an outline pixel, coloured as the body inside it
    expect(top.flags).toBe(OPEN_UP);
    expect(puffAt(data, 24, 12, 5, 10).flags).toBe(OPEN_DOWN);
    expect(puffAt(data, 24, 12, 1, 5).flags).toBe(0); // open to the side: outlined all the way round
    expect(puffAt(data, 24, 12, 5, 5).colour).toEqual(body); // the line through the middle stays on the skin
    expect(puffAt(data, 24, 12, 0, 0).thickness).toBe(0);
    expect(puffAt(data, 24, 12, 5, 5).thickness).toBeGreaterThan(puffAt(data, 24, 12, 5, 2).thickness);
    // Rows run from the bottom of the image up, as the sheet's texture does: the bottom row is all clear.
    expect(data.slice(0, 24 * 4).every((v) => v === 0)).toBe(true);
    // Each row of a frame has a span; the clear ones none.
    const spans = frameSpans(data, 24, 12, 12, 0, 12, 12);
    expect(spans[0]).toBeNull();
    expect(spans[1].slice(0, 2)).toEqual([1, 11]);
    expect(spans[5][2]).toBeGreaterThan(spans[1][2]);
  });

  it("stacks a slice per row of the frame, its feet on the ground and as tall as the flat card's", () => {
    const sheet = { frameWidth: 4, frameHeight: 3, rows: 1, image: { width: 8, height: 3 } };
    const spans = [[1, 3, 1], null, [0, 4, 2.5]];
    const slices = stackSlices(sheet, spans, 1, 0, { scale: 2, foot: 0, width: 8, height: 3 });
    const flat = cardFrame(sheet, 1, 0, { scale: 2, foot: 0 });
    expect(slices.count).toBe(2);
    expect(slices.top).toBeCloseTo(flat.top);
    const texel = (2 / PPU);
    const step = (3 / PPU) * 2 * CARD_STRETCH / 3;
    const bottom = flat.positions[1];
    // The top row: two pixels wide, a pixel deep each way, half a row below the top.
    expect(slices.positions[1]).toBeCloseTo(bottom + 2.5 * step);
    expect(slices.positions[0]).toBeCloseTo(-2 * texel + texel);
    expect(slices.positions[6]).toBeCloseTo(-2 * texel + 3 * texel);
    expect(slices.positions[2]).toBeCloseTo(-texel);
    expect(slices.positions[5]).toBeCloseTo(texel);
    expect(slices.depths.slice(0, 4)).toEqual([-1, 1, 1, -1]);
    // The bottom row: the whole frame, three voxels deep each way, its UVs in frame 1 and on its row.
    expect(slices.positions[13]).toBeCloseTo(bottom + 0.5 * step);
    expect(slices.depths.slice(4)).toEqual([-3, 3, 3, -3]);
    expect(slices.uvs[8]).toBeGreaterThan(4 / 8);
    expect(slices.uvs[9]).toBeCloseTo(1 - 2.5 / 3);
  });
});
