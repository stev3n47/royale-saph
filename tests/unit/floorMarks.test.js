import { Scene } from 'three';
import { describe, expect, it } from 'vitest';
import { MARK_KINDS, MARK_SECONDS, MAX_MARKS, TYPE_MARKS, canMark, createFloorMarks } from '../../src/engine/floorMarks.js';
import { PPU } from '../../src/engine/spriteAnim.js';
import { TYPES } from '../../src/gameplay/types.js';
import { TILE } from '../../src/world/tiles.js';

/** A 10x10 meadow with a pond in its top-left corner and a tree at (5, 5). */
function meadow() {
  const size = 10;
  const tiles = new Uint8Array(size * size).fill(TILE.GRASS);
  for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) tiles[y * size + x] = TILE.WATER;
  tiles[5 * size + 5] = TILE.TREE;
  return { size, tiles };
}

describe('floor marks', () => {
  it('has a mark for every type', () => {
    for (const type of TYPES) expect(MARK_KINDS[TYPE_MARKS[type].kind], type).toBeTypeOf('number');
    expect(TYPE_MARKS.fire.kind).toBe('scorch');
    expect(TYPE_MARKS.electric.kind).toBe('zap');
    expect(TYPE_MARKS.water.kind).toBe('splash');
    expect(TYPE_MARKS.ice.kind).toBe('frost');
  });

  it('lie on open ground and floors, never on water, walls or trees', () => {
    const map = meadow();
    expect(canMark(map, 1.5, 1.5)).toBe(false);
    expect(canMark(map, 5.5, 5.5)).toBe(false);
    expect(canMark(map, 7.5, 7.5)).toBe(true);
    const scene = new Scene();
    const marks = createFloorMarks(scene, { map, seed: 3 });
    expect(marks.add(1.5, 1.5, 'fire')).toBe(false);
    expect(marks.add(7.31, 7.62, 'fire', 1.5)).toBe(true);
    const [mark] = marks.marks;
    // Snapped to the ground's texel grid, and bigger for a stronger hit.
    expect(mark.x * PPU).toBeCloseTo(Math.round(7.31 * PPU));
    expect(mark.y * PPU).toBeCloseTo(Math.round(7.62 * PPU));
    marks.add(6.5, 7.5, 'fire', 0.6);
    expect(marks.marks[1].radius).toBeLessThan(mark.radius);
    marks.update(1 / 60);
    expect(marks.meshes[0].geometry.instanceCount).toBe(2);
    marks.dispose();
    expect(scene.children).toHaveLength(0);
  });

  it('keep the newest when there are too many, and fade away in time', () => {
    const scene = new Scene();
    const marks = createFloorMarks(scene, { seed: 1 });
    for (let i = 0; i < MAX_MARKS + 5; i++) marks.add(i * 0.5, 0, TYPES[i % TYPES.length]);
    expect(marks.marks).toHaveLength(MAX_MARKS);
    expect(marks.marks[0].x).toBe(2.5); // the five oldest made way
    marks.update(MARK_SECONDS / 2);
    expect(marks.marks).toHaveLength(MAX_MARKS);
    marks.add(0, 0, 'water');
    marks.update(MARK_SECONDS / 2 + 0.01);
    expect(marks.marks).toHaveLength(1); // only the new one is left
    expect(marks.meshes[1].geometry.instanceCount).toBe(1);
    marks.update(MARK_SECONDS);
    expect(marks.marks).toHaveLength(0);
    marks.dispose();
  });

  it('darken the ground in one layer and lay colour on it in the other', () => {
    const marks = createFloorMarks(new Scene());
    const [cover, multiply] = marks.meshes;
    expect('MULTIPLY' in multiply.material.defines).toBe(true);
    expect(multiply.material.premultipliedAlpha).toBe(true);
    expect(multiply.material.transparent).toBe(true);
    expect(cover.material.transparent).toBe(false);
    // Only the colour laid on the ground is converted for the screen; a multiplier is a plain number.
    expect(cover.material.fragmentShader).toContain('#include <colorspace_fragment>');
    marks.dispose();
  });
});
