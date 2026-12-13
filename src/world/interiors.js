// The insides of the houses you can enter (map.rooms), the same in both looks: a cutaway room under each such
// house's shell, made in code. The back wall stands, the side walls slope down to a low front wall so the
// room shows from the fixed camera, and the floorboards, rug, shelf of books, potted plant and table sit where
// mapGen put their solid boxes. A doormat marks each doorway. When the player comes to a doorway or steps
// inside, that house's shell fades away and its room shows; it closes again once they leave.
import { BufferAttribute, Group, Mesh, MeshLambertMaterial, SphereGeometry } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createRng } from '../core/rng.js';
import { GeometryBuilder } from './geometryBuilder.js';
import { DOOR_WIDTH, ROOM_WALL } from './mapGen.js';

/** Height of a room's back wall; the side walls slope from it down to the front wall's. */
export const BACK_HEIGHT = 1.7;
export const FRONT_HEIGHT = 0.3;
/** Seconds a shell takes to fade away, or back. */
export const FADE_SECONDS = 0.3;
const SKIRT = 0.3; // the darker band at the foot of the walls

/** Hex colour as linear RGB, as vertex colours are. */
const lin = (hex) => [1, 3, 5].map((i) => Math.pow(parseInt(hex.slice(i, i + 2), 16) / 255, 2.2));
const mul = (rgb, k) => rgb.map((v) => v * k);

/** Wallpaper, the band below it, floorboards and rug, by room.style. */
const STYLES = [
  { wall: '#f3e6c8', skirt: '#b98d5a', floor: '#b07a48', rug: '#c8463c', rugEdge: '#f0d27a' },
  { wall: '#d4ead6', skirt: '#6f9c7b', floor: '#a8764a', rug: '#3f6fc8', rugEdge: '#e8eef8' },
  { wall: '#dbe4f4', skirt: '#8094b8', floor: '#9c6b43', rug: '#e0a23a', rugEdge: '#7a4a24' },
  { wall: '#f6d9cb', skirt: '#c4866d', floor: '#b5834f', rug: '#5f9e57', rugEdge: '#f3e6c8' },
].map((s) => Object.fromEntries(Object.entries(s).map(([k, v]) => [k, lin(v)])));
const CAP = lin('#3b2f2a'); // the cut tops of the walls
const WOOD = lin('#7a4f2e');
const WOOD_LIGHT = lin('#a46d3d');
const RECESS = lin('#3a2617');
const POT = lin('#c06a3d');
const SOIL = lin('#4a3324');
const LEAVES = ['#4f9a3c', '#3f8531', '#62ad48'].map(lin);
const BOOKS = ['#c8463c', '#3f6fc8', '#e0a23a', '#5f9e57', '#8e5cd6', '#e8dcc0', '#2f6e6a'].map(lin);
const MAT = lin('#8a5a32');
const MAT_INNER = lin('#c58b4e');

/**
 * A box from (x0, base, z0) to (x1, top, z1), all faces but the bottom. The top may slope along z, from
 * `hBack` at z0 to `hFront` at z1. `top` colours the top face.
 */
function slab(b, [x0, z0, x1, z1], base, hBack, hFront, rgb, top = rgb) {
  const uv = [[0, 1], [0, 0], [1, 0], [1, 1]];
  b.quad([[x0, hFront, z1], [x0, base, z1], [x1, base, z1], [x1, hFront, z1]], uv, [0, 0, 1], rgb);
  b.quad([[x1, hBack, z0], [x1, base, z0], [x0, base, z0], [x0, hBack, z0]], uv, [0, 0, -1], mul(rgb, 0.8));
  b.quad([[x1, hFront, z1], [x1, base, z1], [x1, base, z0], [x1, hBack, z0]], uv, [1, 0, 0], mul(rgb, 0.9));
  b.quad([[x0, hBack, z0], [x0, base, z0], [x0, base, z1], [x0, hFront, z1]], uv, [-1, 0, 0], mul(rgb, 0.9));
  b.quad([[x0, hBack, z0], [x0, hFront, z1], [x1, hFront, z1], [x1, hBack, z0]], uv, null, top);
}

/** A flat rectangle on the floor at height y. */
function flat(b, [x0, z0, x1, z1], y, rgb) {
  b.quad([[x0, y, z0], [x0, y, z1], [x1, y, z1], [x1, y, z0]], [[0, 1], [0, 0], [1, 0], [1, 1]], [0, 1, 0], rgb);
}

/** A sphere with one vertex colour, to merge with a GeometryBuilder's output. */
function blob(radius, [x, y, z], rgb, squash = 1) {
  const g = new SphereGeometry(radius, 10, 7).scale(1, squash, 1).translate(x, y, z);
  const colours = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < colours.length; i += 3) colours.set(rgb, i);
  g.setAttribute('color', new BufferAttribute(colours, 3));
  return g;
}

function shelf(b, box, rng) {
  const [x0, , x1, z1] = box;
  const H = 1.2;
  slab(b, box, 0, H, H, WOOD, WOOD_LIGHT);
  // Two open compartments on the front, with books standing in them.
  const z = z1 + 0.003;
  for (const [y0, y1] of [[0.12, 0.56], [0.66, 1.1]]) {
    b.quad([[x0 + 0.06, y1, z], [x0 + 0.06, y0, z], [x1 - 0.06, y0, z], [x1 - 0.06, y1, z]], [[0, 1], [0, 0], [1, 0], [1, 1]], [0, 0, 1], RECESS);
    let x = x0 + 0.08 + rng.range(0, 0.1);
    while (x < x1 - 0.16) {
      const w = rng.range(0.05, 0.09);
      if (rng.chance(0.85)) slab(b, [x, z1 - 0.03, x + w, z1 + 0.03], y0, y0 + rng.range(0.24, 0.38), y0 + rng.range(0.24, 0.38), rng.pick(BOOKS));
      x += w + rng.range(0.005, 0.03);
    }
  }
}

function plant(b, box, extra) {
  const [x0, z0, x1, z1] = box;
  const cx = (x0 + x1) / 2;
  const cz = (z0 + z1) / 2;
  slab(b, [cx - 0.13, cz - 0.13, cx + 0.13, cz + 0.13], 0, 0.3, 0.3, POT, SOIL);
  extra.push(blob(0.2, [cx, 0.52, cz], LEAVES[0]));
  extra.push(blob(0.15, [cx - 0.09, 0.7, cz + 0.03], LEAVES[1]));
  extra.push(blob(0.13, [cx + 0.1, 0.66, cz - 0.04], LEAVES[2]));
}

function table(b, box) {
  const [x0, z0, x1, z1] = box;
  slab(b, box, 0.5, 0.58, 0.58, WOOD_LIGHT);
  for (const [lx, lz] of [[x0 + 0.06, z0 + 0.06], [x1 - 0.12, z0 + 0.06], [x0 + 0.06, z1 - 0.12], [x1 - 0.12, z1 - 0.12]]) {
    slab(b, [lx, lz, lx + 0.06, lz + 0.06], 0, 0.5, 0.5, WOOD);
  }
}

/** One room's geometry: floor, walls, rug and furniture, in vertex colours. */
export function interiorGeometry(map, room) {
  const rng = createRng(map.seed).fork(`room-${room.id}`);
  const style = STYLES[room.style % STYLES.length];
  const b = new GeometryBuilder(true);
  const extra = [];
  const x0 = room.x;
  const x1 = room.x + room.w;
  const z0 = room.y;
  const z1 = room.y + room.d;
  const W = ROOM_WALL;

  // Floorboards in rows across the room, each a slightly different tone.
  for (let z = z0; z < z1 - 1e-6; z += 0.25) {
    flat(b, [x0, z, x1, Math.min(z1, z + 0.25)], 0.01, mul(style.floor, rng.range(0.86, 1.04)));
  }
  flat(b, [room.door.x - DOOR_WIDTH / 2, z1 - W, room.door.x + DOOR_WIDTH / 2, z1], 0.012, mul(style.floor, 0.7)); // threshold
  // The rug, with a border.
  const [rx0, rz0, rx1, rz1] = room.rug;
  if (rx1 - rx0 > 0.4 && rz1 - rz0 > 0.4) {
    flat(b, room.rug, 0.015, style.rugEdge);
    flat(b, [rx0 + 0.08, rz0 + 0.08, rx1 - 0.08, rz1 - 0.08], 0.017, style.rug);
  }

  // Walls: a band at the foot, wallpaper above, the back standing tall, the sides sloping to a low front.
  const slope = (z) => BACK_HEIGHT + ((FRONT_HEIGHT - BACK_HEIGHT) * (z - z0)) / room.d;
  const [back, west, east, ...front] = room.walls;
  for (const wall of [back, west, east]) slab(b, wall, 0, SKIRT, SKIRT, style.skirt);
  slab(b, back, SKIRT, BACK_HEIGHT, BACK_HEIGHT, style.wall, CAP);
  for (const wall of [west, east]) slab(b, wall, SKIRT, slope(wall[1]), slope(wall[3]), style.wall, CAP);
  for (const wall of front) slab(b, wall, 0, FRONT_HEIGHT, FRONT_HEIGHT, style.skirt, CAP);
  // Stripes on the back wallpaper.
  const zs = z0 + W + 0.002;
  for (let x = x0 + W, i = 0; x < x1 - W - 1e-6; x += 0.2, i++) {
    if (i % 2) continue;
    const xe = Math.min(x1 - W, x + 0.1);
    b.quad([[x, BACK_HEIGHT - 0.02, zs], [x, SKIRT + 0.02, zs], [xe, SKIRT + 0.02, zs], [xe, BACK_HEIGHT - 0.02, zs]], [[0, 1], [0, 0], [1, 0], [1, 1]], [0, 0, 1], mul(style.wall, 0.93));
  }

  for (const piece of room.furniture) {
    if (piece.kind === 'shelf') shelf(b, piece.box, rng);
    else if (piece.kind === 'plant') plant(b, piece.box, extra);
    else if (piece.kind === 'table') table(b, piece.box);
  }

  const built = b.build();
  if (!extra.length) return built;
  const geometry = mergeGeometries([built, ...extra]);
  built.dispose();
  for (const g of extra) g.dispose();
  return geometry;
}

/** Doormats in front of every doorway, in one mesh. */
export function doormatGeometry(map) {
  const b = new GeometryBuilder(true);
  for (const room of map.rooms) {
    const { x, y } = room.door;
    flat(b, [x - 0.42, y + 0.06, x + 0.42, y + 0.58], 0.02, MAT);
    flat(b, [x - 0.34, y + 0.13, x + 0.34, y + 0.51], 0.022, MAT_INNER);
  }
  return b.build();
}

/** True when a player at (x, z) is in the room, or at its doorway about to go in. */
export function atRoom(room, x, z) {
  if (x >= room.x && x <= room.x + room.w && z >= room.y && z <= room.y + room.d) return true;
  return Math.abs(x - room.door.x) < 0.8 && z > room.door.y && z < room.door.y + 1.4;
}

/**
 * The rooms of a map, and the fading of their houses' shells.
 * @param {object} map - from generateMap()
 * @param {import('three').Object3D[]} shells - the house drawn over each room, by room id; each mesh in one
 *   needs a material of its own, as it fades on its own
 * @returns {{ group: Group, openness(id: number): number, update(x: number, z: number, dt: number): void, open: number }}
 */
export function buildRooms(map, shells) {
  const group = new Group();
  group.name = 'rooms';
  const material = new MeshLambertMaterial({ vertexColors: true });
  const interiors = map.rooms.map((room) => {
    const mesh = new Mesh(interiorGeometry(map, room), material);
    mesh.name = `room-${room.id}`;
    mesh.visible = false;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  });
  if (map.rooms.length) {
    const mats = new Mesh(doormatGeometry(map), material);
    mats.name = 'doormats';
    mats.receiveShadow = true;
    group.add(mats);
  }
  const shellMeshes = map.rooms.map((room) => {
    const list = [];
    shells[room.id]?.traverse((o) => {
      if (!o.isMesh) return;
      o.userData.castsShadow = o.castShadow;
      list.push(o);
    });
    return list;
  });
  const open = new Float32Array(map.rooms.length);

  function show(id, k) {
    interiors[id].visible = k > 0;
    const fading = k > 0;
    for (const mesh of shellMeshes[id]) {
      const m = mesh.material;
      if (m.transparent !== fading) {
        m.transparent = fading;
        m.depthWrite = !fading;
        m.needsUpdate = true;
      }
      m.opacity = 1 - k;
      mesh.visible = k < 1;
      mesh.castShadow = !fading && mesh.userData.castsShadow;
    }
  }

  const rooms = {
    group,
    /** The room the player is in or at the door of, or -1. */
    open: -1,
    /** 0 while a room's house stands closed, 1 once its shell has faded away. */
    openness: (id) => open[id] ?? 0,
    /** Opens the room at (x, z), if any, and closes the rest, over FADE_SECONDS. */
    update(x, z, dt) {
      rooms.open = -1;
      for (const room of map.rooms) {
        const target = atRoom(room, x, z) ? 1 : 0;
        if (target) rooms.open = room.id;
        const was = open[room.id];
        if (was === target) continue;
        const step = dt / FADE_SECONDS;
        open[room.id] = target > was ? Math.min(1, was + step) : Math.max(0, was - step);
        show(room.id, open[room.id]);
      }
    },
  };
  return rooms;
}
