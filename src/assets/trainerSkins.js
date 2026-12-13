// Original skins for Cobblemon's trainer models, painted pixel by pixel from the model itself: every cube's
// box-UV faces are found in its geometry and filled by what the cube is (head, torso, arm, leg, an outer
// layer, the Poké Ball) and where on it the pixel sits. Cobblemon's own trainer texture is not used.
// A "look" is plain data, drawn from a seed. THREE-free and DOM-free: skins are RGBA buffers.
import { hashString, mulberry32 } from '../core/rng.js';

const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

export const SKIN_TONES = ['#f7d7bd', '#efc3a1', '#dda47e', '#c08159', '#93603f', '#64402a'].map(hex);
export const HAIR_COLOURS = ['#2a2220', '#47301f', '#7a4b27', '#b5793a', '#e2c06a', '#a8402a', '#d9d9e2', '#3c5bb8', '#cf5f92', '#6c42a3', '#2f8d6d'].map(hex);
export const EYE_COLOURS = ['#2c2119', '#2a4a8c', '#2b6a3d', '#5b3a24', '#4a2a6a'].map(hex);
export const CLOTH = {
  red: '#d4403a',
  orange: '#e3812b',
  yellow: '#e6c33b',
  green: '#4aa64e',
  teal: '#2a9a8c',
  sky: '#4aa3e0',
  blue: '#3a68d0',
  navy: '#2b3b6e',
  purple: '#7b55c0',
  pink: '#e2739a',
  white: '#ebebeb',
  black: '#2a2a31',
  grey: '#878d97',
  brown: '#87583a',
  khaki: '#c7ae78',
  denim: '#3d5c8c',
};
const CLOTH_RGB = Object.fromEntries(Object.entries(CLOTH).map(([k, v]) => [k, hex(v)]));
const TOPS = ['red', 'orange', 'yellow', 'green', 'teal', 'sky', 'blue', 'purple', 'pink', 'white', 'black', 'grey'];
const BOTTOMS = ['denim', 'navy', 'black', 'khaki', 'brown', 'grey', 'denim', 'navy'];
const SHOES = ['red', 'black', 'white', 'brown', 'blue', 'grey'];

/** Body types: Cobblemon's four trainer models. */
export const BODIES = ['trainer', 'trainertall', 'trainershort', 'trainertiny'];

/**
 * A random look from `seed` (a string or number). `overrides` fixes any part of it.
 * { body, skin, hair, hairStyle, eyes, hat, top, sleeves, jacket, emblem, bag, bottom, shoes, socks, gloves }
 */
export function trainerLook(seed, overrides = {}) {
  const rng = mulberry32(typeof seed === 'number' ? seed : hashString(String(seed)));
  const pick = (list) => list[Math.floor(rng() * list.length)];
  const chance = (p) => rng() < p;
  const top = pick(TOPS);
  let jacket = chance(0.35) ? pick(TOPS.filter((c) => c !== top)) : null;
  const bottomKind = pick(['pants', 'pants', 'pants', 'shorts', 'shorts', 'skirt']);
  const look = {
    body: pick(['trainer', 'trainer', 'trainer', 'trainertall', 'trainershort', 'trainershort', 'trainertiny']),
    skin: pick(SKIN_TONES),
    hair: pick(HAIR_COLOURS),
    hairStyle: pick(['short', 'short', 'long', 'long', 'spiky', 'buzz']),
    eyes: pick(EYE_COLOURS),
    hat: chance(0.45) ? { kind: pick(['cap', 'cap', 'beanie', 'band']), colour: CLOTH_RGB[pick(TOPS)], accent: CLOTH_RGB[pick(['white', 'black', 'red', 'yellow'])] } : null,
    top: CLOTH_RGB[top],
    sleeves: chance(0.5) ? 'long' : 'short',
    jacket: jacket && CLOTH_RGB[jacket],
    emblem: chance(0.3),
    bag: chance(0.35) ? CLOTH_RGB[pick(['brown', 'red', 'yellow', 'green', 'black', 'blue'])] : null,
    bottom: { kind: bottomKind, colour: CLOTH_RGB[pick(BOTTOMS)] },
    shoes: CLOTH_RGB[pick(SHOES)],
    socks: chance(0.5) ? CLOTH_RGB.white : null,
    gloves: chance(0.15) ? CLOTH_RGB[pick(['black', 'white', 'brown'])] : null,
  };
  if (look.hat && look.hairStyle === 'spiky') look.hairStyle = 'short';
  return { ...look, ...overrides };
}

const shade = (rgb, k) => rgb.map((v) => Math.max(0, Math.min(255, Math.round(v * k))));

/** The cubes of a geometry with the face rectangles of their box UVs, in texture pixels. */
export function skinCubes(geo) {
  const out = [];
  for (const bone of geo.bones ?? []) {
    for (const cube of bone.cubes ?? []) {
      if (!Array.isArray(cube.uv ?? [0, 0])) continue; // per-face UVs: not a skin layout
      const [u, v] = cube.uv ?? [0, 0];
      const [w, h, d] = (cube.size ?? [0, 0, 0]).map((s) => Math.max(0, Math.round(s)));
      const faces = {
        up: [u + d, v, w, d],
        down: [u + d + w, v, w, d],
        east: [u, v + d, d, h],
        north: [u + d, v + d, w, h],
        west: [u + d + w, v + d, d, h],
        south: [u + 2 * d + w, v + d, w, h],
      };
      out.push({ bone: bone.name, name: cube.name ?? '', size: [w, h, d], inflate: cube.inflate ?? 0, origin: cube.origin ?? [0, 0, 0], faces });
    }
  }
  return out;
}

/** What a cube is, from its bone and name: 'head', 'hat', 'body', 'jacket', 'arm', 'sleeve', 'leg', 'legLayer', ... */
export function cubePart(cube) {
  const layer = cube.inflate >= 0.2 || /layer/i.test(cube.name);
  const bone = cube.bone;
  if (bone === 'head') return layer ? 'hat' : 'head';
  if (bone === 'torso' || bone === 'body') return layer ? 'jacket' : 'body';
  if (bone.startsWith('arm_')) return layer ? 'sleeve' : 'arm';
  if (bone.startsWith('leg_')) return layer ? 'legLayer' : 'leg';
  if (bone.startsWith('eyelid')) return 'eyelid';
  if (bone === 'mouth') return 'mouth';
  if (bone.startsWith('pokeball')) {
    if (/top/i.test(cube.name)) return 'ballTop';
    if (/bottom/i.test(cube.name)) return 'ballBottom';
    return cube.size[0] <= 1 ? 'ballButton' : 'ballRing';
  }
  return 'body';
}

/** Size of the texture the skin needs: the cubes' rectangles, in multiples of 16 and at least 64x64. */
export function skinSize(cubes) {
  let width = 64;
  let height = 64;
  for (const cube of cubes) {
    for (const [x, y, w, h] of Object.values(cube.faces)) {
      width = Math.max(width, x + w);
      height = Math.max(height, y + h);
    }
  }
  return [Math.ceil(width / 16) * 16, Math.ceil(height / 16) * 16];
}

/**
 * The colour of one pixel, or null for transparent. `x`, `y` count from the face's top left as drawn in the
 * texture; `w`, `h` are its size. Side faces have their top at y = 0. On up and down faces, y = 0 is the back.
 * On east faces x = 0 is the back; on west faces it is the front.
 */
function pixel(look, part, face, x, y, w, h) {
  const { skin, hair } = look;
  const side = face === 'east' || face === 'west' || face === 'north' || face === 'south';
  const fromBack = face === 'east' ? x : face === 'west' ? w - 1 - x : face === 'south' ? 0 : w;
  const BLACK = CLOTH_RGB.black;
  switch (part) {
    case 'head': {
      if (face === 'up') return hair;
      if (face === 'down') return shade(skin, 0.9);
      const fringe = look.hairStyle === 'buzz' ? 1 : 2;
      if (face === 'south') return y < (look.hairStyle === 'long' ? h : look.hairStyle === 'buzz' ? 3 : 6) ? hair : skin;
      if (face === 'north') {
        if (y < fringe) return hair;
        if (look.hairStyle === 'spiky' && y === fringe && x % 2 === 0) return hair;
        if (look.hairStyle === 'long' && (x === 0 || x === w - 1)) return hair;
        if (y === 3 && (x === 1 || x === 2 || x === w - 2 || x === w - 3)) return shade(hair, 0.75); // brows
        if (y === 4 && (x === 1 || x === w - 2)) return CLOTH_RGB.white;
        if (y === 4 && (x === 2 || x === w - 3)) return look.eyes;
        if (y === 5 && (x === 1 || x === w - 2)) return shade(skin, 0.94);
        if (y === 6 && (x === w / 2 - 1 || x === w / 2)) return shade(skin, 0.72); // mouth
        return skin;
      }
      // Sides: hair over the top and down the back; an ear in the middle.
      const hairDown = look.hairStyle === 'long' ? h : look.hairStyle === 'buzz' ? 2 : 5;
      if (y < fringe + 1 || (fromBack < 3 && y < hairDown) || (look.hairStyle === 'long' && fromBack < 5 && y < h - 1)) return hair;
      if (y === 4 && fromBack === 4) return shade(skin, 0.85);
      return skin;
    }
    case 'hat': {
      const hat = look.hat;
      if (hat?.kind === 'cap') {
        if (face === 'up') return y >= h - 2 ? shade(hat.colour, 0.85) : hat.colour;
        if (face === 'down') return null;
        if (y < 2) return face === 'north' && y === 1 && (x === w / 2 - 1 || x === w / 2) ? hat.accent : hat.colour;
        if (y === 2 && face === 'north') return shade(hat.colour, 0.7); // brim
        return null;
      }
      if (hat?.kind === 'beanie') {
        if (face === 'up') return hat.colour;
        if (face === 'down') return null;
        if (y < 3) return (x + y) % 3 === 0 ? shade(hat.colour, 0.9) : hat.colour;
        return y === 3 ? hat.accent : null;
      }
      if (hat?.kind === 'band') return side && (y === 1 || y === 2) ? (y === 1 ? hat.colour : shade(hat.colour, 0.8)) : null;
      // Long hair stands a little off the head.
      if (look.hairStyle === 'long' && side && face !== 'north' && (face === 'south' || fromBack < 4) && y > 0) return shade(hair, 0.92);
      return null;
    }
    case 'body': {
      const top = look.top;
      if (face === 'up') return top;
      if (face === 'down') return look.bottom.colour;
      if (y >= h - 1) return look.bottom.colour; // waistband
      if (y === h - 2) return shade(top, 0.82); // hem
      if (face === 'north') {
        if (y === 0 && (x === w / 2 - 1 || x === w / 2)) return skin; // neckline
        if (look.emblem && (y === 3 || y === 4) && (x === w / 2 - 1 || x === w / 2)) return y === 3 ? CLOTH_RGB.red : CLOTH_RGB.white;
        if (look.bag && (x === 1 || x === w - 2) && y < h - 3) return shade(look.bag, 0.85); // straps
      }
      return top;
    }
    case 'jacket': {
      const bag = look.bag;
      if (bag && face === 'south' && y >= 1 && y <= Math.min(h - 3, 8) && x >= 1 && x <= w - 2) {
        return y === 1 || x === 1 || x === w - 2 ? shade(bag, 0.75) : y === 4 ? shade(bag, 0.6) : bag;
      }
      const jacket = look.jacket;
      if (!jacket || face === 'down' || face === 'up' || y >= h - 1) return null;
      if (face === 'north' && x >= w / 2 - 1 && x <= w / 2) return null; // open front
      if (face === 'north' && (x === w / 2 - 2 || x === w / 2 + 1)) return shade(jacket, 0.82);
      return y === h - 2 ? shade(jacket, 0.82) : jacket;
    }
    case 'arm': {
      if (face === 'down') return look.gloves ?? skin;
      const sleeve = look.sleeves === 'long' && !look.jacket ? h - 2 : Math.max(2, Math.round(h * 0.33));
      if (face === 'up' || y < sleeve) return y === sleeve - 1 ? shade(look.top, 0.85) : look.top;
      if (look.gloves && y >= h - 2) return look.gloves;
      return skin;
    }
    case 'sleeve': {
      if (!look.jacket || face === 'down') return null;
      if (face === 'up') return look.jacket;
      return y < h - 2 ? (y === h - 3 ? shade(look.jacket, 0.82) : look.jacket) : null;
    }
    case 'leg': {
      const { kind, colour } = look.bottom;
      if (face === 'down') return shade(look.shoes, 0.6);
      const shoeTop = h - 2;
      if (y >= shoeTop) return y === h - 1 ? shade(look.shoes, 0.75) : look.shoes;
      if (look.socks && y >= shoeTop - 2 && kind !== 'pants') return look.socks;
      if (face === 'up') return colour;
      const legTop = kind === 'pants' ? shoeTop : kind === 'shorts' ? Math.round(h * 0.42) : 0;
      if (y < legTop) return y === legTop - 1 && kind === 'shorts' ? shade(colour, 0.85) : colour;
      return skin;
    }
    case 'legLayer': {
      if (look.bottom.kind !== 'skirt' || face === 'down' || face === 'up') return null;
      const length = Math.round(h * 0.45);
      return y < length ? (y === length - 1 ? shade(look.bottom.colour, 0.8) : look.bottom.colour) : null;
    }
    case 'eyelid':
      return shade(skin, 0.9);
    case 'mouth':
      return [92, 38, 40];
    case 'ballTop':
      return side && y === h - 1 ? BLACK : face === 'down' ? BLACK : CLOTH_RGB.red;
    case 'ballBottom':
      return side && y === 0 ? BLACK : face === 'up' ? BLACK : CLOTH_RGB.white;
    case 'ballButton':
      return CLOTH_RGB.white;
    case 'ballRing':
      return BLACK;
    default:
      return look.top;
  }
}

/**
 * Paints a skin for `geo` (a trainer geometry, box UV) in `look`. Returns { width, height, data }, RGBA.
 * The geometry's own texture size may be too small for its UVs; use the returned size instead.
 */
export function paintTrainerSkin(geo, look) {
  const cubes = skinCubes(geo);
  const [width, height] = skinSize(cubes);
  const data = new Uint8ClampedArray(width * height * 4);
  const noise = mulberry32(hashString(JSON.stringify(look)));
  for (const cube of cubes) {
    const part = cubePart(cube);
    for (const [face, [fx, fy, w, h]] of Object.entries(cube.faces)) {
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const rgb = pixel(look, part, face, x, y, w, h);
          if (!rgb) continue;
          // A little grain, as hand-drawn skins have.
          const k = 1 + (noise() - 0.5) * 0.08;
          const i = ((fy + y) * width + fx + x) * 4;
          data[i] = Math.min(255, rgb[0] * k);
          data[i + 1] = Math.min(255, rgb[1] * k);
          data[i + 2] = Math.min(255, rgb[2] * k);
          data[i + 3] = 255;
        }
      }
    }
  }
  return { width, height, data };
}

/**
 * A flat front view of a model in its rest pose, one texel per pixel: each cube's north face where it
 * stands, outer layers over the rest. For portraits. `skin` is { width, height, data } as painted, or the
 * pixels of a texture. Parts that hide inside the head until animated (eyelids, mouth, Poké Ball) are left out.
 */
export function frontSprite(geo, skin) {
  const cubes = skinCubes(geo).filter((cube) => !['eyelid', 'mouth', 'ballTop', 'ballBottom', 'ballButton', 'ballRing'].includes(cubePart(cube)) && cube.size[0] > 0 && cube.size[1] > 0);
  // Bedrock x runs the other way: a cube spans three-x [-(ox + w), -ox]; the viewer's left is +x.
  const left = (c) => -c.origin[0];
  const top = (c) => c.origin[1] + c.size[1];
  const maxX = Math.max(...cubes.map(left));
  const minX = Math.min(...cubes.map((c) => left(c) - c.size[0]));
  const maxY = Math.max(...cubes.map(top));
  const minY = Math.min(...cubes.map((c) => c.origin[1]));
  const width = Math.round(maxX - minX);
  const height = Math.round(maxY - minY);
  const data = new Uint8ClampedArray(width * height * 4);
  const layered = [...cubes].sort((a, b) => a.inflate - b.inflate || b.origin[2] - a.origin[2]);
  for (const cube of layered) {
    const [fx, fy, w, h] = cube.faces.north;
    const sx = Math.round(maxX - left(cube));
    const sy = Math.round(maxY - top(cube));
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const src = ((fy + y) * skin.width + fx + x) * 4;
        if (fx + x >= skin.width || fy + y >= skin.height || skin.data[src + 3] < 128) continue;
        const px = sx + x;
        const py = sy + y;
        if (px < 0 || py < 0 || px >= width || py >= height) continue;
        data.set(skin.data.subarray(src, src + 4), (py * width + px) * 4);
      }
    }
  }
  return { width, height, data };
}
