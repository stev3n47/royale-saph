import { describe, expect, it } from 'vitest';
import { STEP } from '../../src/core/loop.js';
import { createBots, updateBots } from '../../src/gameplay/ai.js';
import { moveCircle, overlapsSolid } from '../../src/gameplay/collision.js';
import { ITEMS, ITEM_IDS, X_SPEED_BOOST, rollItem } from '../../src/gameplay/items.js';
import { WALK_SPEED } from '../../src/gameplay/player.js';
import { ACTOR_RADIUS, createSim, drainEvents } from '../../src/gameplay/sim.js';
import { createRng } from '../../src/core/rng.js';
import { DOOR_WIDTH, ROOM_WALL, generateMap, roomAt } from '../../src/world/mapGen.js';
import { TILE } from '../../src/world/tiles.js';

const R = ACTOR_RADIUS;

/** Walks a circle from (x, y) by (dx, dy) per step for `steps` steps. */
function walk(map, x, y, dx, dy, steps) {
  const pos = { x, y };
  for (let i = 0; i < steps; i++) moveCircle(map, pos, dx, dy, R);
  return pos;
}

describe('houses you can enter', () => {
  for (const seed of [1234, 42, 7]) {
    it(`opens some houses in every zone, with floor tiles, walls, furniture and loot spots (seed ${seed})`, () => {
      const map = generateMap(seed);
      expect(map.rooms.length).toBeGreaterThanOrEqual(map.zones.length);
      expect(map.rooms.length).toBeLessThan(map.buildings.length);
      for (const zone of map.zones) {
        const houses = map.buildings.filter((b) => b.zone === zone.name);
        if (houses.length) expect(houses.some((b) => b.room >= 0)).toBe(true);
      }
      for (const room of map.rooms) {
        const b = map.buildings[room.building];
        expect(b.room).toBe(room.id);
        for (let y = b.y; y < b.y + b.d; y++) {
          for (let x = b.x; x < b.x + b.w; x++) {
            expect(map.tiles[y * map.size + x]).toBe(TILE.FLOOR);
            expect(map.roomIndex[y * map.size + x]).toBe(room.id);
          }
        }
        expect(room.furniture[0].kind).toBe('shelf');
        expect(room.spots.length).toBeGreaterThanOrEqual(2);
        for (const s of room.spots) {
          expect(roomAt(map, s.x, s.y)).toBe(room);
          expect(overlapsSolid(map, s.x, s.y, R)).toBe(false);
        }
      }
      // Closed houses keep solid tiles.
      const closed = map.buildings.find((b) => b.room < 0);
      expect(map.tiles[closed.y * map.size + closed.x]).toBe(TILE.BUILDING);
    });
  }

  it('builds the same rooms for the same seed', () => {
    const strip = (map) => map.rooms.map(({ walls, furniture, spots, style }) => ({ walls, furniture, spots, style }));
    expect(strip(generateMap(99))).toEqual(strip(generateMap(99)));
    expect(generateMap(99).hash).toBe(generateMap(99).hash);
  });

  it('lets you in through the doorway and nowhere else', () => {
    const map = generateMap(1234);
    for (const room of map.rooms) {
      const { door } = room;
      // Straight in through the doorway, from in front of the house to past the front wall.
      const inside = walk(map, door.x, door.y + 0.65, 0, -0.05, 25);
      expect(inside.y).toBeCloseTo(door.y - 0.6, 5);
      expect(roomAt(map, inside.x, inside.y)).toBe(room);
      // And out again.
      const out = walk(map, inside.x, inside.y, 0, 0.05, 25);
      expect(out.y).toBeCloseTo(door.y + 0.65, 5);
      // Beside the doorway, the front wall stops you outside.
      const side = door.x - DOOR_WIDTH / 2 - R - 0.1 >= room.x + R ? door.x - DOOR_WIDTH / 2 - R - 0.1 : door.x + DOOR_WIDTH / 2 + R + 0.1;
      const blocked = walk(map, side, door.y + 0.65, 0, -0.05, 25);
      expect(blocked.y).toBeGreaterThanOrEqual(door.y + R);
      // Inside, the back wall stops you before the back of the house.
      const back = walk(map, inside.x, inside.y, 0, -0.05, 120);
      expect(back.y).toBeGreaterThanOrEqual(room.y + ROOM_WALL + R - 1e-6);
      expect(roomAt(map, back.x, back.y)).toBe(room);
    }
  });
});

describe('loot', () => {
  it('rolls every item by weight', () => {
    const rng = createRng(5);
    const counts = Object.fromEntries(ITEM_IDS.map((id) => [id, 0]));
    for (let i = 0; i < 4000; i++) counts[rollItem(rng)]++;
    for (const id of ITEM_IDS) expect(counts[id]).toBeGreaterThan(0);
    expect(counts.pokeBall).toBeGreaterThan(counts.ultraBall * 3);
  });

  it('puts an item on every spot, the same for the same seed', () => {
    const map = generateMap(1234);
    const a = createSim({ map, seed: 1234 });
    expect(a.loot.length).toBe(map.rooms.reduce((n, r) => n + r.spots.length, 0));
    expect(a.lootLeft).toBe(a.loot.length);
    const b = createSim({ map: generateMap(1234), seed: 1234 });
    expect(b.loot.map((l) => l.item)).toEqual(a.loot.map((l) => l.item));
  });

  it('is picked up by walking over it: balls and potions into the bag, an X Speed at once', () => {
    const map = generateMap(1234);
    const sim = createSim({ map, seed: 1234 });
    const p = sim.player;
    for (const item of sim.loot) {
      p.x = item.x;
      p.y = item.y;
      sim.step(STEP);
      expect(item.takenBy).toBe(p.id);
      const events = drainEvents(sim).filter((e) => e.type === 'pickup');
      expect(events).toEqual([{ type: 'pickup', id: p.id, item: item.item, loot: item.id, x: item.x, y: item.y, tick: sim.tick - 1 }]);
    }
    expect(sim.lootLeft).toBe(0);
    const bagged = sim.loot.filter((l) => !ITEMS[l.item].boost).length;
    expect(Object.values(p.bag).reduce((a, b) => a + b, 0)).toBe(bagged);
    // Nothing left to pick up twice.
    sim.step(STEP);
    expect(drainEvents(sim).filter((e) => e.type === 'pickup')).toEqual([]);
  });

  it('makes an X Speed walk faster for a while', () => {
    const map = generateMap(1234);
    const sim = createSim({ map, seed: 1234 });
    const p = sim.player;
    const speed = () => {
      const x = p.x;
      p.intent.mx = 1;
      p.intent.my = 0;
      sim.step(STEP);
      const v = (p.x - x) / STEP;
      p.x = x; // stay put, away from walls
      return v;
    };
    expect(speed()).toBeCloseTo(WALK_SPEED, 5);
    p.boostTime = ITEMS.xSpeed.boost;
    expect(speed()).toBeCloseTo(WALK_SPEED * X_SPEED_BOOST, 5);
    p.boostTime = STEP / 2;
    speed();
    expect(p.boostTime).toBe(0);
    expect(speed()).toBeCloseTo(WALK_SPEED, 5);
  });

  it('is gone after bots go in for it, and bots replay the same', () => {
    const run = () => {
      const map = generateMap(42);
      const sim = createSim({ map, seed: 42 });
      const bots = createBots(sim);
      const inside = new Set();
      for (let t = 0; t < 60 * 120; t++) {
        updateBots(sim, bots, STEP);
        sim.step(STEP);
        for (const a of sim.actors) if (a.kind === 'bot' && roomAt(map, a.x, a.y)) inside.add(a.id);
      }
      return { sim, inside };
    };
    const { sim, inside } = run();
    expect(sim.lootLeft).toBeLessThan(sim.loot.length * 0.75);
    expect(inside.size).toBeGreaterThan(3);
    const bagged = sim.actors.filter((a) => Object.keys(a.bag).length || a.boostTime > 0);
    expect(bagged.length).toBeGreaterThan(1);
    expect(run().sim.loot.map((l) => l.takenBy)).toEqual(sim.loot.map((l) => l.takenBy));
  });
});
