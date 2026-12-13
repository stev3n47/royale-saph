import { describe, expect, it, vi } from 'vitest';
import { Group, Mesh, MeshLambertMaterial, BoxGeometry, Scene } from 'three';
import { createLootViews } from '../../src/engine/lootViews.js';
import { ITEM_IDS } from '../../src/gameplay/items.js';
import { createSim } from '../../src/gameplay/sim.js';
import { pickupText } from '../../src/ui/hud.js';
import { FADE_SECONDS, atRoom, buildRooms, interiorGeometry } from '../../src/world/interiors.js';
import { generateMap } from '../../src/world/mapGen.js';

const shellFor = (room) => {
  const shell = new Group();
  const mesh = new Mesh(new BoxGeometry(room.w, 3, room.d), new MeshLambertMaterial());
  mesh.castShadow = true;
  shell.add(mesh);
  return shell;
};

describe('rooms', () => {
  it('builds a room inside its house, up to the back wall height', () => {
    const map = generateMap(1234);
    for (const room of map.rooms) {
      const g = interiorGeometry(map, room);
      g.computeBoundingBox();
      const { min, max } = g.boundingBox;
      expect(min.x).toBeGreaterThanOrEqual(room.x - 1e-6);
      expect(max.x).toBeLessThanOrEqual(room.x + room.w + 1e-6);
      expect(min.z).toBeGreaterThanOrEqual(room.y - 1e-6);
      expect(max.z).toBeLessThanOrEqual(room.y + room.d + 1e-6);
      expect(min.y).toBeGreaterThanOrEqual(0);
      expect(max.y).toBeLessThanOrEqual(1.75);
      expect(g.attributes.color).toBeDefined();
    }
  });

  it('opens a room when the player is at its door or inside, and only that one', () => {
    const map = generateMap(1234);
    const [room, other] = map.rooms;
    expect(atRoom(room, room.door.x, room.door.y + 1)).toBe(true);
    expect(atRoom(room, room.x + room.w / 2, room.y + room.d / 2)).toBe(true);
    expect(atRoom(room, room.door.x + 1.5, room.door.y + 1)).toBe(false);
    expect(atRoom(room, room.door.x, room.door.y + 2)).toBe(false);
    expect(atRoom(other, room.door.x, room.door.y + 1)).toBe(false);
  });

  it("fades the house's shell away over its room, and back when the player leaves", () => {
    const map = generateMap(1234);
    const shells = map.rooms.map(shellFor);
    const rooms = buildRooms(map, shells);
    const room = map.rooms[0];
    const interior = rooms.group.getObjectByName(`room-${room.id}`);
    const mesh = shells[room.id].children[0];
    expect(interior.visible).toBe(false);
    rooms.update(room.door.x, room.door.y + 1, FADE_SECONDS / 2);
    expect(rooms.open).toBe(room.id);
    expect(rooms.openness(room.id)).toBeCloseTo(0.5, 5);
    expect(interior.visible).toBe(true);
    expect(mesh.material.transparent).toBe(true);
    expect(mesh.material.opacity).toBeCloseTo(0.5, 5);
    expect(mesh.castShadow).toBe(false);
    rooms.update(room.door.x, room.door.y - 1, FADE_SECONDS);
    expect(rooms.openness(room.id)).toBe(1);
    expect(mesh.visible).toBe(false);
    for (const other of map.rooms.slice(1)) expect(rooms.openness(other.id)).toBe(0);
    // Out and away: it closes.
    rooms.update(room.door.x, room.door.y + 5, FADE_SECONDS * 2);
    expect(rooms.open).toBe(-1);
    expect(rooms.openness(room.id)).toBe(0);
    expect(interior.visible).toBe(false);
    expect(mesh.visible).toBe(true);
    expect(mesh.material.transparent).toBe(false);
    expect(mesh.material.depthWrite).toBe(true);
    expect(mesh.castShadow).toBe(true);
  });
});

describe('loot views', () => {
  const scale = (mesh, i) => {
    const e = mesh.instanceMatrix.array;
    return Math.hypot(e[i * 16], e[i * 16 + 1], e[i * 16 + 2]);
  };

  it('shows items only in open rooms, and a gem at the door of closed rooms with loot', () => {
    const map = generateMap(1234);
    const sim = createSim({ map, seed: 1234 });
    const scene = new Scene();
    const views = createLootViews(scene, sim);
    const names = scene.children.map((o) => o.name);
    expect(names).toContain('loot-gems');
    expect(names).toContain('loot-glow');
    for (const id of new Set(sim.loot.map((l) => l.item))) expect(names).toContain(`loot-${id}`);
    const open = 0;
    views.update(1, (id) => (id === open ? 1 : 0));
    const gems = scene.getObjectByName('loot-gems');
    expect(scale(gems, open)).toBe(0);
    expect(scale(gems, 1)).toBeGreaterThan(0.9);
    const glow = scene.getObjectByName('loot-glow');
    for (const l of sim.loot) expect(scale(glow, l.id) > 0).toBe(l.room === open);
    // Once a room is emptied its gem goes.
    for (const l of sim.lootByRoom[1]) l.takenBy = 0;
    views.update(2, () => 0);
    expect(scale(gems, 1)).toBe(0);
    views.dispose();
  });

  it('plays a pickup only where the player can see it', () => {
    const map = generateMap(1234);
    const sim = createSim({ map, seed: 1234 });
    const onPickup = vi.fn();
    const views = createLootViews(new Scene(), sim, { onPickup });
    const [a, b] = [sim.lootByRoom[0][0], sim.lootByRoom[1][0]];
    const events = [a, b].map((l) => ({ type: 'pickup', id: 3, item: l.item, loot: l.id, x: l.x, y: l.y }));
    views.handle(events, (id) => (id === 0 ? 1 : 0));
    expect(onPickup.mock.calls).toEqual([[a.x, a.y, a.item]]);
    views.dispose();
  });

  it('says what was picked up', () => {
    expect(pickupText('potion')).toBe('Got a Potion!');
    expect(pickupText('xSpeed')).toBe('X Speed! Faster for 12 s');
    for (const id of ITEM_IDS) expect(pickupText(id)).not.toBe('');
  });
});
