import { describe, expect, it } from 'vitest';
import { generateMap } from '../../src/world/mapGen.js';
import { SHORE_MAX, SHORE_RES, buildGround, buildShore, coastTest, groundWeights, rockiness, shoreField } from '../../src/world/terrain.js';
import { TILE } from '../../src/world/tiles.js';

/** A map from rows of characters: '.' water, 'g' grass, 'p' path. */
function mapOf(rows, seed = 1) {
  const size = rows.length;
  const codes = { '.': TILE.WATER, g: TILE.GRASS, p: TILE.PATH, t: TILE.TALL_GRASS };
  const tiles = Uint8Array.from(rows.join('').split('').map((c) => codes[c]));
  return { size, tiles, seed, buildings: [], trees: [] };
}

const island = mapOf(['......', '.gpgg.', '.gpgg.', '.gpgt.', '..pg..', '......']);

describe('the coast outline', () => {
  const inside = coastTest(island);

  it('follows the tiles where the coast is straight', () => {
    expect(inside(1.5, 2.5)).toBe(true);
    expect(inside(0.9, 2.5)).toBe(false);
    expect(inside(1.1, 2.5)).toBe(true);
  });

  it('cuts convex corners and fills concave ones at 45 degrees', () => {
    // The island's top-left corner tile (1, 1): its outer quarter keeps only the half towards its centre.
    expect(inside(1.2, 1.2)).toBe(false);
    expect(inside(1.4, 1.4)).toBe(true);
    // The water tile (1, 4) under the island: its quarter in the corner of land at (1, 3), (2, 3), (2, 4) is half filled.
    expect(inside(1.9, 4.1)).toBe(true);
    expect(inside(1.6, 4.4)).toBe(false);
  });
});

describe('the ground', () => {
  const weights = groundWeights(island);
  const ground = buildGround(island, weights);
  const p = ground.geometry.attributes.position;
  const vertex = (x, z) => {
    for (let i = 0; i < p.count; i++) if (p.getX(i) === x && p.getZ(i) === z) return i;
    return -1;
  };

  it('faces up and covers the land inside the outline only', () => {
    const index = ground.geometry.index;
    let area = 0;
    for (let t = 0; t < index.count; t += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => index.getX(t + k));
      const cross = (p.getZ(b) - p.getZ(a)) * (p.getX(c) - p.getX(a)) - (p.getX(b) - p.getX(a)) * (p.getZ(c) - p.getZ(a));
      expect(cross).toBeGreaterThan(0);
      area += cross / 2;
      const inside = coastTest(island);
      expect(inside((p.getX(a) + p.getX(b) + p.getX(c)) / 3, (p.getZ(a) + p.getZ(b) + p.getZ(c)) / 3)).toBe(true);
    }
    // 14 land tiles; six convex corners cut (1/8 of a tile each), two concave corners filled (1/8 each).
    expect(area).toBeCloseTo(14 - 6 / 8 + 2 / 8);
  });

  it('weighs each vertex by the path around it, so the edge falls on the tile border', () => {
    const path = ground.geometry.attributes.pathWeight;
    expect(path.getX(vertex(2.5, 2.5))).toBe(1); // path tile centre
    expect(path.getX(vertex(1.5, 2.5))).toBe(0); // grass tile centre
    expect(path.getX(vertex(2, 2.5))).toBe(0.5); // edge between them
    expect(path.getX(vertex(2, 2))).toBe(0.5); // corner of two path and two grass tiles
  });

  it('lays sand along the coast where it is a beach, and darkens tall grass', () => {
    const rock = rockiness(island);
    const sand = ground.geometry.attributes.sandWeight;
    expect(sand.getX(vertex(1.5, 2.5))).toBeCloseTo(1 - rock(1.5, 2.5)); // next to the sea
    const colour = ground.geometry.attributes.color;
    expect(colour.getY(vertex(4.5, 3.5))).toBeLessThan(colour.getY(vertex(3.5, 2.5)) * 0.9);
  });

  it('has a closed outline with the land on its left', () => {
    expect(ground.edges.length).toBeGreaterThan(8);
    const inside = coastTest(island);
    for (const [a, b] of ground.edges) {
      expect(ground.next.get(a)).toBe(b);
      const [mx, mz] = [(p.getX(a) + p.getX(b)) / 2, (p.getZ(a) + p.getZ(b)) / 2];
      const [dx, dz] = [p.getX(b) - p.getX(a), p.getZ(b) - p.getZ(a)];
      const len = Math.hypot(dx, dz);
      // Outwards is (-dz, dx).
      expect(inside(mx - (dz / len) * 0.05, mz + (dx / len) * 0.05)).toBe(false);
      expect(inside(mx + (dz / len) * 0.05, mz - (dx / len) * 0.05)).toBe(true);
    }
    // Every outline vertex starts one edge and ends one: the loop closes.
    const ends = new Set(ground.edges.map(([, b]) => b));
    for (const [a] of ground.edges) expect(ends.has(a)).toBe(true);
  });

  it('falls to below the sea all round, facing outwards', () => {
    const shore = buildShore(island, ground);
    const sp = shore.attributes.position;
    const sn = shore.attributes.normal;
    const ys = Array.from({ length: sp.count }, (_, i) => sp.getY(i));
    expect(Math.max(...ys)).toBe(0);
    expect(Math.min(...ys)).toBeLessThan(-0.9);
    const cx = island.size / 2;
    for (let i = 0; i < sp.count; i++) {
      if (sp.getY(i) === 0) continue;
      // Away from the island's middle, and not facing down.
      expect(sn.getX(i) * (sp.getX(i) - cx) + sn.getZ(i) * (sp.getZ(i) - cx)).toBeGreaterThan(0);
      expect(sn.getY(i)).toBeGreaterThan(-0.05);
    }
    const rock = shore.attributes.rock;
    for (let i = 0; i < rock.count; i++) expect(rock.getX(i)).toBeGreaterThanOrEqual(0);
  });
});

describe('the shore field', () => {
  it('is zero on land and counts the distance out to sea', () => {
    const field = shoreField(island);
    const res = island.size * SHORE_RES;
    expect(field.image.width).toBe(res);
    const at = (x, z) => (field.image.data[Math.floor(z * SHORE_RES) * res + Math.floor(x * SHORE_RES)] / 255) * SHORE_MAX;
    expect(at(2.5, 2.5)).toBe(0);
    expect(at(0.5, 2.5)).toBeCloseTo(0.5, 0);
    expect(at(0.1, 0.1)).toBeGreaterThan(at(0.5, 2.5));
  });

  it('builds for a generated island quickly', () => {
    const map = generateMap(1234);
    const start = performance.now();
    const ground = buildGround(map);
    buildShore(map, ground);
    shoreField(map);
    expect(performance.now() - start).toBeLessThan(3000);
    expect(ground.edges.length).toBeGreaterThan(100);
  });
});
