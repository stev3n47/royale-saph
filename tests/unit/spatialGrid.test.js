import { describe, expect, it } from 'vitest';
import { createRng } from '../../src/core/rng.js';
import { SpatialGrid } from '../../src/world/spatialGrid.js';

const overlaps = (a, q) => !(a.maxX < q.minX || a.minX > q.maxX || a.maxY < q.minY || a.minY > q.maxY);

describe('SpatialGrid', () => {
  it('returns exactly the static boxes a brute-force scan finds', () => {
    const rng = createRng(99);
    const grid = new SpatialGrid(160, 160, 4);
    const items = Array.from({ length: 400 }, (_, id) => {
      const x = rng.range(0, 155);
      const y = rng.range(0, 155);
      return grid.insertStatic({ id, minX: x, minY: y, maxX: x + rng.range(0.2, 6), maxY: y + rng.range(0.2, 6) });
    });
    for (let i = 0; i < 300; i++) {
      const x = rng.range(-5, 160);
      const y = rng.range(-5, 160);
      const q = { minX: x, minY: y, maxX: x + rng.range(0, 12), maxY: y + rng.range(0, 12) };
      const found = grid.query(q.minX, q.minY, q.maxX, q.maxY, 'static').map((it) => it.id).sort((a, b) => a - b);
      const expected = items.filter((it) => overlaps(it, q)).map((it) => it.id).sort((a, b) => a - b);
      expect(found).toEqual(expected);
    }
  });

  it('tracks moving circles and never returns duplicates', () => {
    const rng = createRng(5);
    const grid = new SpatialGrid(160, 160, 4);
    const actors = Array.from({ length: 50 }, (_, id) => ({ id, x: rng.range(0, 160), y: rng.range(0, 160) }));
    for (let tick = 0; tick < 50; tick++) {
      for (const a of actors) {
        a.x = Math.min(159, Math.max(0, a.x + rng.range(-3, 3)));
        a.y = Math.min(159, Math.max(0, a.y + rng.range(-3, 3)));
        grid.updateDynamic(a.id, a.x, a.y, 0.3, a);
      }
      const q = { minX: rng.range(0, 150), minY: rng.range(0, 150) };
      q.maxX = q.minX + 10;
      q.maxY = q.minY + 10;
      const found = grid.query(q.minX, q.minY, q.maxX, q.maxY, 'dynamic').map((e) => e.id);
      expect(new Set(found).size).toBe(found.length);
      const expected = actors
        .filter((a) => overlaps({ minX: a.x - 0.3, minY: a.y - 0.3, maxX: a.x + 0.3, maxY: a.y + 0.3 }, q))
        .map((a) => a.id);
      expect(found.sort((a, b) => a - b)).toEqual(expected.sort((a, b) => a - b));
    }
  });

  it('forgets removed actors', () => {
    const grid = new SpatialGrid(16, 16, 4);
    grid.updateDynamic('a', 5, 5, 0.5);
    grid.removeDynamic('a');
    expect(grid.query(0, 0, 16, 16)).toEqual([]);
  });
});
