// Pokémon-town houses on building footprints, for both looks: plastered walls on a stone footing, shingled
// roofs with a ridge cap, timber corner posts, a door with a frame and a step, windows with flower boxes, and
// on some a brick chimney. Walls take one texture over their height (v 0 at the ground, 1 at the eaves) and
// u in world units; roofs take u and v in world units. Details are vertex-coloured.
import { createRng } from '../core/rng.js';
import { ROOF_OVERHANG, ROOF_RISE, WALL_HEIGHT } from './dimensions.js';
import { GeometryBuilder } from './geometryBuilder.js';

const srgb = (h) => [1, 3, 5].map((i) => Math.pow(parseInt(h.slice(i, i + 2), 16) / 255, 2.2));
const scale = (rgb, k) => rgb.map((v) => v * k);

/** Adds the visible faces of an axis-aligned box (all but the bottom); the top is lit a little lighter. */
function box(builder, [x0, y0, z0], [x1, y1, z1], rgb) {
  const side = rgb;
  const lit = scale(rgb, 1.08);
  const uv = [[0, 1], [0, 0], [1, 0], [1, 1]];
  builder.quad([[x0, y1, z1], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1]], uv, [0, 0, 1], side);
  builder.quad([[x1, y1, z0], [x1, y0, z0], [x0, y0, z0], [x0, y1, z0]], uv, [0, 0, -1], side);
  builder.quad([[x1, y1, z1], [x1, y0, z1], [x1, y0, z0], [x1, y1, z0]], uv, [1, 0, 0], scale(side, 0.92));
  builder.quad([[x0, y1, z0], [x0, y0, z0], [x0, y0, z1], [x0, y1, z1]], uv, [-1, 0, 0], scale(side, 0.92));
  builder.quad([[x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]], uv, [0, 1, 0], lit);
}

const WOOD = srgb('#6b4529');
const FRAME = srgb('#f4efe4');
const DOOR = srgb('#8a5634');
const GLASS_TOP = srgb('#cfeefc');
const GLASS_BOTTOM = srgb('#6fa9cf');
const STONE = srgb('#a9a39a');
const BRICK = srgb('#9a5a46');
const ROOF_TRIM = { red: srgb('#8f2c27'), blue: srgb('#284a8c') };

/** Houses on `buildings`: { walls, red, blue, trim } geometries (red and blue roofs). */
export function buildHouses(map, buildings) {
  const walls = new GeometryBuilder();
  const roofs = { red: new GeometryBuilder(), blue: new GeometryBuilder() };
  const trim = new GeometryBuilder(true);
  const H = WALL_HEIGHT;
  const o = ROOF_OVERHANG;
  for (const b of buildings) {
    const rng = createRng(map.seed).fork(`house-${b.x}-${b.y}`);
    const x0 = b.x;
    const x1 = b.x + b.w;
    const z0 = b.y;
    const z1 = b.y + b.d;
    const zm = (z0 + z1) / 2;
    // One texture spans the wall's height: v = 0 at the ground, 1 at the eaves.
    const wallUv = (len) => [[0, 1], [0, 0], [len, 0], [len, 1]];
    walls.quad([[x0, H, z1], [x0, 0, z1], [x1, 0, z1], [x1, H, z1]], wallUv(b.w));
    walls.quad([[x1, H, z1], [x1, 0, z1], [x1, 0, z0], [x1, H, z0]], wallUv(b.d));
    walls.quad([[x0, H, z0], [x0, 0, z0], [x0, 0, z1], [x0, H, z1]], wallUv(b.d));
    walls.quad([[x1, H, z0], [x1, 0, z0], [x0, 0, z0], [x0, H, z0]], wallUv(b.w));
    const ridge = H + ROOF_RISE;
    const eave = H - 0.15;
    // Gables in plain plaster.
    const gableUv = [[0, 0.55], [b.d, 0.55], [b.d / 2, 0.85]];
    walls.triangle([[x1, H, z1], [x1, H, z0], [x1, ridge - 0.05, zm]], gableUv);
    walls.triangle([[x0, H, z0], [x0, H, z1], [x0, ridge - 0.05, zm]], gableUv);
    const slope = Math.hypot(b.d / 2 + o, ridge - eave);
    const width = b.w + o * 2;
    const roofUv = [[0, slope], [0, 0], [width, 0], [width, slope]];
    const colour = b.roof === 'blue' ? 'blue' : 'red';
    roofs[colour].quad([[x0 - o, ridge, zm], [x0 - o, eave, z1 + o], [x1 + o, eave, z1 + o], [x1 + o, ridge, zm]], roofUv);
    roofs[colour].quad([[x1 + o, ridge, zm], [x1 + o, eave, z0 - o], [x0 - o, eave, z0 - o], [x0 - o, ridge, zm]], roofUv);
    const roofTrim = ROOF_TRIM[colour];
    // Ridge cap and fascia boards along the eaves.
    box(trim, [x0 - o - 0.02, ridge - 0.06, zm - 0.09], [x1 + o + 0.02, ridge + 0.07, zm + 0.09], roofTrim);
    trim.quad([[x0 - o, eave, z1 + o], [x0 - o, eave - 0.12, z1 + o], [x1 + o, eave - 0.12, z1 + o], [x1 + o, eave, z1 + o]], [[0, 1], [0, 0], [1, 0], [1, 1]], [0, 0, 1], scale(roofTrim, 0.85));
    // Timber corner posts.
    for (const [cx, cz] of [[x0, z1], [x1, z1], [x0, z0], [x1, z0]]) {
      box(trim, [cx - 0.08, 0.18, cz - 0.08], [cx + 0.08, H, cz + 0.08], WOOD);
    }
    // Door: frame, door with a lighter panel, knob and a stone step.
    const z = z1 + 0.012;
    const n = [0, 0, 1];
    const plain = [[0, 1], [0, 0], [1, 0], [1, 1]];
    const dx0 = b.doorX + 0.16;
    const dx1 = b.doorX + 0.84;
    trim.quad([[dx0 - 0.07, 1.42, z], [dx0 - 0.07, 0, z], [dx1 + 0.07, 0, z], [dx1 + 0.07, 1.42, z]], plain, n, FRAME);
    trim.quad([[dx0, 1.34, z + 0.004], [dx0, 0, z + 0.004], [dx1, 0, z + 0.004], [dx1, 1.34, z + 0.004]], plain, n, [scale(DOOR, 1.1), DOOR, DOOR, scale(DOOR, 1.1)]);
    trim.quad([[dx0 + 0.1, 1.18, z + 0.008], [dx0 + 0.1, 0.72, z + 0.008], [dx1 - 0.1, 0.72, z + 0.008], [dx1 - 0.1, 1.18, z + 0.008]], plain, n, scale(DOOR, 1.25));
    box(trim, [dx1 - 0.16, 0.62, z + 0.004], [dx1 - 0.09, 0.69, z + 0.05], srgb('#e8c25a'));
    box(trim, [dx0 - 0.12, 0, z1], [dx1 + 0.12, 0.08, z1 + 0.32], STONE);
    // Windows with white frames, cross bars and a sky reflection.
    const windows = [];
    if (b.w >= 4) windows.push(x0 + 0.45, x1 - 1.15);
    else windows.push(b.doorX + 0.5 < (x0 + x1) / 2 ? x1 - 1.0 : x0 + 0.3);
    for (const wx of windows) {
      if (Math.abs(wx + 0.35 - (b.doorX + 0.5)) < 0.9) continue;
      trim.quad([[wx - 0.07, 1.68, z], [wx - 0.07, 0.92, z], [wx + 0.77, 0.92, z], [wx + 0.77, 1.68, z]], plain, n, FRAME);
      trim.quad([[wx, 1.6, z + 0.004], [wx, 1.0, z + 0.004], [wx + 0.7, 1.0, z + 0.004], [wx + 0.7, 1.6, z + 0.004]], plain, n, [GLASS_TOP, GLASS_BOTTOM, GLASS_BOTTOM, GLASS_TOP]);
      trim.quad([[wx + 0.325, 1.6, z + 0.008], [wx + 0.325, 1.0, z + 0.008], [wx + 0.375, 1.0, z + 0.008], [wx + 0.375, 1.6, z + 0.008]], plain, n, FRAME);
      trim.quad([[wx, 1.325, z + 0.008], [wx, 1.275, z + 0.008], [wx + 0.7, 1.275, z + 0.008], [wx + 0.7, 1.325, z + 0.008]], plain, n, FRAME);
      // A flower box under the window.
      box(trim, [wx - 0.05, 0.84, z1], [wx + 0.75, 0.94, z1 + 0.16], WOOD);
      for (let f = 0; f < 5; f++) {
        const fx = wx + 0.05 + f * 0.15;
        box(trim, [fx - 0.045, 0.94, z1 + 0.04], [fx + 0.045, 1.02, z1 + 0.12], f % 2 ? srgb('#f06a8a') : srgb('#ffd34d'));
      }
    }
    // Some houses have a brick chimney on the back slope.
    if (rng.chance(0.6)) {
      const cx = x0 + b.w * rng.range(0.25, 0.75);
      const cz = zm - (b.d / 2) * 0.45;
      box(trim, [cx - 0.18, H + 0.4, cz - 0.18], [cx + 0.18, ridge + 0.45, cz + 0.18], BRICK);
      box(trim, [cx - 0.22, ridge + 0.45, cz - 0.22], [cx + 0.22, ridge + 0.55, cz + 0.22], scale(BRICK, 0.8));
    }
  }
  return { walls: walls.build(), red: roofs.red.build(), blue: roofs.blue.build(), trim: trim.build() };
}
