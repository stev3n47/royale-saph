// Loot on the floors of the houses you can enter (sim.loot), and a gem floating at the door of each house that
// still holds some. Items are made in code: Poké Balls in their colours and spray bottles for the potions and
// the X Speed. They show only while their room is open (its house's shell has faded), bobbing and turning on
// a soft glow; the gem shows only while the room is closed. One instanced mesh per item, one for the glows
// and one for the gems.
import {
  AdditiveBlending,
  BoxGeometry,
  BufferAttribute,
  CircleGeometry,
  CylinderGeometry,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  MeshLambertMaterial,
  OctahedronGeometry,
  Quaternion,
  SphereGeometry,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ITEM_IDS } from '../gameplay/items.js';

const ITEM_LIFT = 0.2; // the middle of an item above the floor
const BOB = 0.05;
const GEM_HEIGHT = 2.3;

const lin = (hex) => [1, 3, 5].map((i) => Math.pow(parseInt(hex.slice(i, i + 2), 16) / 255, 2.2));

/** Gives a geometry one vertex colour and the attributes every part shares. */
function paint(geometry, hex) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  if (g !== geometry) geometry.dispose();
  g.deleteAttribute('uv');
  const rgb = lin(hex);
  const colours = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < colours.length; i += 3) colours.set(rgb, i);
  g.setAttribute('color', new BufferAttribute(colours, 3));
  return g;
}

/** A Poké Ball of radius r: `top` colour over white, a dark band and button, and `marks` on the top's sides. */
function ballGeometry(top, marks = null, r = 0.15) {
  const parts = [
    paint(new SphereGeometry(r, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), top),
    paint(new SphereGeometry(r, 16, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), '#f4f4f4'),
    paint(new CylinderGeometry(r * 1.03, r * 1.03, r * 0.18, 16, 1), '#26262c'),
    paint(new SphereGeometry(r * 0.32, 10, 6).scale(1, 1, 0.45).translate(0, 0, r * 1.02), '#26262c'),
    paint(new SphereGeometry(r * 0.22, 10, 6).scale(1, 1, 0.45).translate(0, 0, r * 1.1), '#f4f4f4'),
  ];
  if (marks) {
    for (const s of [-1, 1]) parts.push(paint(new SphereGeometry(r * 0.3, 8, 5).scale(0.5, 0.8, 1).translate(s * r * 0.82, r * 0.45, 0), marks));
  }
  return mergeGeometries(parts);
}

/** A spray bottle: a coloured body, a white shoulder and nozzle, and a label band if `label`. */
function bottleGeometry(body, label = null) {
  const parts = [
    paint(new CylinderGeometry(0.085, 0.09, 0.2, 14).translate(0, -0.06, 0), body),
    paint(new SphereGeometry(0.085, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.6, 1).translate(0, 0.04, 0), body),
    paint(new CylinderGeometry(0.035, 0.045, 0.07, 10).translate(0, 0.1, 0), '#f4f4f4'),
    paint(new BoxGeometry(0.05, 0.045, 0.09).translate(0, 0.145, 0.025), '#f4f4f4'),
  ];
  if (label) parts.push(paint(new CylinderGeometry(0.092, 0.092, 0.07, 14).translate(0, -0.06, 0), label));
  return mergeGeometries(parts);
}

/** The model of every item, by id. */
export function itemGeometries() {
  return {
    pokeBall: ballGeometry('#e23b35'),
    greatBall: ballGeometry('#3b7be2', '#e23b35'),
    ultraBall: ballGeometry('#2b2b30', '#f2c230'),
    potion: bottleGeometry('#9b5fd6'),
    superPotion: bottleGeometry('#f08a2c'),
    xSpeed: bottleGeometry('#3fb4e8', '#f4f4f4'),
  };
}

/**
 * @param {import('three').Scene} scene
 * @param {object} sim - from createSim(): its loot, rooms (sim.map.rooms) and lootByRoom
 * @returns {{ update(elapsed: number, openness: (id: number) => number): void, handle(events: object[], openness: (id: number) => number): void, dispose(): void }}
 */
export function createLootViews(scene, sim, { onPickup = null } = {}) {
  const { loot, lootByRoom } = sim;
  const rooms = sim.map.rooms;
  const geometries = itemGeometries();
  const material = new MeshLambertMaterial({ vertexColors: true });
  const slots = new Map(); // item id -> { mesh, index }
  const meshes = {};
  for (const id of ITEM_IDS) {
    const mine = loot.filter((l) => l.item === id);
    if (!mine.length) {
      geometries[id].dispose();
      continue;
    }
    const mesh = new InstancedMesh(geometries[id], material, mine.length);
    mesh.name = `loot-${id}`;
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    mine.forEach((l, index) => slots.set(l.id, { mesh, index }));
    meshes[id] = mesh;
    scene.add(mesh);
  }

  const glowMaterial = new MeshBasicMaterial({ color: 0xfff1a8, transparent: true, opacity: 0.55, blending: AdditiveBlending, depthWrite: false });
  const glow = new InstancedMesh(new CircleGeometry(0.3, 20).rotateX(-Math.PI / 2), glowMaterial, Math.max(1, loot.length));
  glow.name = 'loot-glow';
  glow.count = loot.length;
  glow.frustumCulled = false;
  glow.renderOrder = 1;
  scene.add(glow);

  const gemMaterial = new MeshLambertMaterial({ color: 0xffd21f, emissive: 0x8a5a00 });
  const gems = new InstancedMesh(new OctahedronGeometry(0.16).scale(1, 1.6, 1), gemMaterial, Math.max(1, rooms.length));
  gems.name = 'loot-gems';
  gems.count = rooms.length;
  gems.castShadow = true;
  gems.frustumCulled = false;
  scene.add(gems);

  const m = new Matrix4();
  const q = new Quaternion();
  const p = new Vector3();
  const s = new Vector3();
  const up = new Vector3(0, 1, 0);
  const hidden = new Matrix4().makeScale(0, 0, 0);
  const hasLoot = (room) => lootByRoom[room].some((l) => l.takenBy < 0);

  return {
    update(elapsed, openness) {
      for (const l of loot) {
        const slot = slots.get(l.id);
        const k = l.takenBy < 0 ? openness(l.room) : 0;
        if (k <= 0.01) {
          slot.mesh.setMatrixAt(slot.index, hidden);
          glow.setMatrixAt(l.id, hidden);
          continue;
        }
        const phase = l.id * 1.7;
        const pop = Math.min(1, k * 1.2);
        q.setFromAxisAngle(up, elapsed * 1.6 + phase);
        p.set(l.x, ITEM_LIFT + Math.sin(elapsed * 2.4 + phase) * BOB, l.y);
        s.setScalar(pop * 1.15);
        slot.mesh.setMatrixAt(slot.index, m.compose(p, q, s));
        const pulse = 0.85 + Math.sin(elapsed * 3 + phase) * 0.15;
        p.set(l.x, 0.03, l.y);
        s.set(pop * pulse, 1, pop * pulse);
        glow.setMatrixAt(l.id, m.compose(p, q.identity(), s));
      }
      for (const mesh of Object.values(meshes)) mesh.instanceMatrix.needsUpdate = true;
      glow.instanceMatrix.needsUpdate = true;
      rooms.forEach((room, i) => {
        const k = hasLoot(room.id) ? 1 - openness(room.id) : 0;
        if (k <= 0.01) {
          gems.setMatrixAt(i, hidden);
          return;
        }
        q.setFromAxisAngle(up, elapsed * 1.2 + i);
        p.set(room.door.x, GEM_HEIGHT + Math.sin(elapsed * 2 + i) * 0.1, room.door.y + 0.35);
        s.setScalar(k);
        gems.setMatrixAt(i, m.compose(p, q, s));
      });
      gems.instanceMatrix.needsUpdate = true;
    },
    /** Pickups in rooms that are open play `onPickup(x, y, item)`; inside a closed house they go unseen. */
    handle(events, openness) {
      for (const e of events) {
        if (e.type !== 'pickup') continue;
        if (openness(loot[e.loot].room) > 0.01) onPickup?.(e.x, e.y, e.item);
      }
    },
    dispose() {
      for (const mesh of [...Object.values(meshes), glow, gems]) {
        scene.remove(mesh);
        mesh.geometry.dispose();
        mesh.dispose();
      }
      material.dispose();
      glowMaterial.dispose();
      gemMaterial.dispose();
    },
  };
}
