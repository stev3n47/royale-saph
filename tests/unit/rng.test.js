import { describe, expect, it } from 'vitest';
import { createRng, mulberry32, parseSeed } from '../../src/core/rng.js';
import { generateMap, mapHash } from '../../src/world/mapGen.js';
import { MAP_SIZE, TILE } from '../../src/world/tiles.js';

describe('seeded rng', () => {
  it('mulberry32 repeats exactly for the same seed', () => {
    const a = mulberry32(1234);
    const b = mulberry32(1234);
    const c = mulberry32(1235);
    const seqA = Array.from({ length: 100 }, a);
    expect(Array.from({ length: 100 }, b)).toEqual(seqA);
    expect(Array.from({ length: 100 }, c)).not.toEqual(seqA);
    expect(seqA.every((v) => v >= 0 && v < 1)).toBe(true);
  });

  it('forks are independent of how much the parent stream was used', () => {
    const fresh = createRng(7).fork('ai').next();
    const used = createRng(7);
    used.next();
    used.next();
    expect(used.fork('ai').next()).toBe(fresh);
  });

  it('reads ?seed= as a number or hashes text, and falls back to the clock', () => {
    expect(parseSeed('?seed=42')).toBe(42);
    expect(parseSeed('?seed=hello')).toBe(parseSeed('?seed=hello'));
    expect(parseSeed('?seed=hello')).not.toBe(parseSeed('?seed=world'));
    expect(parseSeed('', 99)).toBe(99);
  });
});

describe('map generation', () => {
  it('builds an identical map (same hash) from the same seed', () => {
    const a = generateMap(1234);
    const b = generateMap(1234);
    expect(a.hash).toBe(b.hash);
    expect(mapHash(b)).toBe(a.hash);
    expect(a.zones).toEqual(b.zones);
    expect(a.buildings).toEqual(b.buildings);
  });

  it('builds different maps from different seeds', () => {
    expect(generateMap(1).hash).not.toBe(generateMap(2).hash);
  });

  it('makes a 160x160 island with a water border, 6-8 named zones, roads, buildings, trees and tall grass', () => {
    const map = generateMap(1234);
    expect(map.size).toBe(MAP_SIZE);
    expect(map.tiles).toHaveLength(MAP_SIZE * MAP_SIZE);
    for (let i = 0; i < MAP_SIZE; i++) {
      expect(map.tiles[i]).toBe(TILE.WATER);
      expect(map.tiles[i * MAP_SIZE]).toBe(TILE.WATER);
    }
    expect(map.zones.length).toBeGreaterThanOrEqual(6);
    expect(map.zones.length).toBeLessThanOrEqual(8);
    expect(new Set(map.zones.map((z) => z.name)).size).toBe(map.zones.length);
    const count = (tile) => map.tiles.filter((t) => t === tile).length;
    expect(count(TILE.PATH)).toBeGreaterThan(200);
    expect(map.buildings.length).toBeGreaterThan(6);
    expect(count(TILE.TREE)).toBe(map.trees.length);
    expect(count(TILE.TALL_GRASS)).toBeGreaterThan(100);
  });
});
