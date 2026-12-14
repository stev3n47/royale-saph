// Marks on the ground where moves land, by the move's type: a scorch for fire, a star for lightning, cracks for rock,
// ground, fighting and steel, a wet splash for water, frost for ice, scattered leaves for grass and bugs, a
// puddle of goo or shadow for the rest. They are drawn in whole texels on the ground's own texel grid, so they
// read as part of the pixel-art floor, and dither away after a while.
//
// One set of instances, two layers: `multiply` darkens the ground under it (scorch, cracks, wet earth), so the
// ground's own texture, light and shadows show through; `cover` lays colour on it (embers, frost, leaves, goo).
// The two never draw on the same texel. View only: the simulation knows nothing of them.
import {
  DoubleSide,
  DynamicDrawUsage,
  Float32BufferAttribute,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  MultiplyBlending,
  ShaderMaterial,
} from 'three';
import { tileAt } from '../world/mapGen.js';
import { NOISE_GLSL } from '../world/shaderNoise.js';
import { TILE, isSolidTile } from '../world/tiles.js';
import { PPU, snapToTexel } from './spriteAnim.js';

/** Most marks on the ground at once; a new one past that replaces the oldest. */
export const MAX_MARKS = 48;
/** Seconds a mark stays, the last part of it dithering away. */
export const MARK_SECONDS = 10;
/** How far through its life a mark starts to dither away. */
const FADE_FROM = 0.6;
/** Height over the ground, under everything that stands on it. */
const MARK_HEIGHT = 0.035;

export const MARK_KINDS = Object.freeze({ scorch: 0, crack: 1, splash: 2, frost: 3, leaves: 4, stain: 5, scuff: 6, zap: 7 });

/** Each type's mark, and its colour: embers, glints, frost, leaves or goo. */
export const TYPE_MARKS = Object.freeze({
  normal: { kind: 'scuff', colour: '#8a7656' },
  fighting: { kind: 'crack', colour: '#b09070' },
  flying: { kind: 'scuff', colour: '#9a8c74' },
  poison: { kind: 'stain', colour: '#9c46c4' },
  ground: { kind: 'crack', colour: '#b08850' },
  rock: { kind: 'crack', colour: '#9a8a70' },
  bug: { kind: 'leaves', colour: '#a8c838' },
  ghost: { kind: 'stain', colour: '#5a4a98' },
  steel: { kind: 'crack', colour: '#b8c8d8' },
  fire: { kind: 'scorch', colour: '#ff8a2a' },
  water: { kind: 'splash', colour: '#bfe6ff' },
  grass: { kind: 'leaves', colour: '#58b83c' },
  electric: { kind: 'zap', colour: '#ffe04a' },
  psychic: { kind: 'stain', colour: '#f070b0' },
  ice: { kind: 'frost', colour: '#e8f8ff' },
  dragon: { kind: 'crack', colour: '#7a60e0' },
  dark: { kind: 'stain', colour: '#3a2e40' },
  fairy: { kind: 'stain', colour: '#ffb8dc' },
});

const markOf = (type) => TYPE_MARKS[type] ?? TYPE_MARKS.normal;

/** Whether a mark can lie at (x, y): on open ground or a room's floor, not on water, walls or trees. */
export function canMark(map, x, y) {
  if (!map) return true;
  const tile = tileAt(map, Math.floor(x), Math.floor(y));
  return tile !== TILE.WATER && !isSolidTile(tile);
}

const VERTEX = /* glsl */ `
attribute vec4 aMark; // centre x, centre z, radius, angle
attribute vec4 aData; // kind, seed, age (0 to 1), strength
attribute vec3 aColour;
varying vec2 vWorld;
varying vec4 vMark;
varying vec4 vData;
varying vec3 vColour;
void main() {
  // A flat quad over the mark, a little wider than its radius for cracks that run out past the rim.
  vec3 p = vec3(aMark.x + position.x * aMark.z * 2.6, ${MARK_HEIGHT.toFixed(3)}, aMark.y + position.y * aMark.z * 2.6);
  vWorld = p.xz;
  vMark = aMark;
  vData = aData;
  vColour = aColour;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;

const FRAGMENT = /* glsl */ `
uniform float time;
uniform float light;
varying vec2 vWorld;
varying vec4 vMark;
varying vec4 vData;
varying vec3 vColour;
${NOISE_GLSL}

void main() {
  // Every decision is made once per ground texel, at its centre.
  vec2 texel = floor(vWorld * ${PPU.toFixed(1)}) + 0.5;
  vec2 d = texel / ${PPU.toFixed(1)} - vMark.xy;
  float c = cos(vMark.w);
  float s = sin(vMark.w);
  d = vec2(c * d.x - s * d.y, s * d.x + c * d.y);
  float radius = vMark.z;
  float r = length(d) / radius;
  float a = atan(d.y, d.x);
  float kind = vData.x;
  float seed = vData.y;
  float age = vData.z;
  float strength = vData.w;
  float h = worldHash(texel + seed * 97.0);
  float dither = bayer4(texel);
  // A wobbly rim, by angle; the angle wraps, so the noise runs round a circle.
  float rim = worldNoise(vec2(cos(a), sin(a)) * 1.7 + seed * 23.0);
  // Old marks dither away a texel at a time.
  if (dither < clamp((age - ${FADE_FROM.toFixed(2)}) / ${(1 - FADE_FROM).toFixed(2)}, 0.0, 1.0)) discard;

  vec3 mul = vec3(1.0);
  bool darkens = false;
  vec3 cover = vec3(0.0);
  bool covers = false;

  if (kind < 0.5 || kind > 6.5) {
    // Scorch: a burnt blotch in three tones, its rim dithered; embers glow in it while it is fresh. Lightning's
    // (zap) is a star.
    float star = kind > 6.5 ? 0.55 + 0.45 * pow(abs(cos(a * 2.5 + seed * 6.0)), 3.0) : 1.0;
    float edge = (0.62 + 0.38 * rim) * star;
    if (r < edge && !(r > edge - 0.2 && dither > 0.55)) {
      float tone = floor(r / edge * 3.0) / 3.0;
      mul = mix(vec3(0.2, 0.18, 0.17), vec3(0.62, 0.56, 0.52), tone);
      darkens = true;
      if (h > 0.9 && r < edge * 0.85 && age < 0.3 && worldHash(texel + floor(time * 8.0)) > 0.35) {
        cover = vColour * 1.6;
        covers = true;
      }
    }
  } else if (kind < 1.5) {
    // A crater: a broken dent, dark in the middle, with rubble round its lip and a few short, jagged cracks
    // that taper as they run out.
    float lip = 0.3 + 0.12 * rim;
    float rays = 4.0 + floor(seed * 3.0);
    float q = a / 6.2832 * rays + seed * 5.0;
    float k = floor(q + 0.5);
    // Zigzags: the crack's line jumps sideways every few texels along its length.
    float step = floor(r * radius * ${PPU.toFixed(1)} / 3.0);
    float off = (q - k) * 6.2832 / rays + (worldHash(vec2(k * 7.0 + step, seed * 13.0)) - 0.5) * 0.22;
    float reach = (0.6 + 0.35 * worldHash(vec2(k, seed * 31.0))) * (0.75 + strength * 0.2);
    float across = abs(off) * r * radius * ${PPU.toFixed(1)}; // in texels
    float width = mix(1.6, 0.6, clamp((r - lip) / max(0.01, reach - lip), 0.0, 1.0));
    if (r < lip) {
      mul = vec3(r < lip * 0.55 ? 0.38 : 0.55);
      darkens = true;
    } else if (r < lip + 0.12 && h > 0.55) {
      cover = vColour * (h > 0.85 ? 1.0 : 0.75);
      covers = true;
    } else if (across < width && r < reach) {
      mul = vec3(0.42);
      darkens = true;
    } else if (r < reach * 0.9 && h > 0.985) {
      cover = vColour * 0.8;
      covers = true;
    }
  } else if (kind < 2.5) {
    // A splash: wet, darker earth with drops round it, and glints while it is fresh.
    float edge = 0.55 + 0.3 * rim;
    if (r < edge && !(r > edge - 0.15 && dither > 0.6)) {
      mul = vec3(0.66, 0.72, 0.8);
      darkens = true;
      if (h > 0.965 && age < 0.4) {
        cover = vColour * 1.3;
        covers = true;
      }
    } else if (r < 1.05 && h > 0.93) {
      mul = vec3(0.72, 0.78, 0.86);
      darkens = true;
    }
  } else if (kind < 3.5) {
    // Frost: the ground goes cold, crystals thick in the middle and thinning out, a few catching the light.
    float edge = 0.5 + 0.38 * rim;
    if (r < edge) {
      if (h > r * 0.95) {
        cover = vColour * (h > 0.96 ? 1.35 : 0.92);
        covers = true;
      } else {
        mul = vec3(0.9, 0.98, 1.12);
        darkens = true;
      }
    } else if (r < 1.0 && h > 0.95) {
      cover = vColour * 0.85;
      covers = true;
    }
  } else if (kind < 4.5) {
    // Leaves: small leaves scattered over trampled ground, each three texels on a diagonal in a cell of four,
    // its middle texel shaded; thick in the middle and thinning out.
    vec2 cell = floor(texel / 4.0);
    vec2 inCell = texel - cell * 4.0 - 0.5;
    float pick = worldHash(cell + seed * 41.0);
    float rc = length((cell * 4.0 + 2.0) / ${PPU.toFixed(1)} - vMark.xy) / radius;
    float flip = fract(pick * 7.0) > 0.5 ? 1.0 : 0.0;
    float lx = mix(inCell.x, 3.0 - inCell.x, flip);
    bool tip = (lx == 1.0 && inCell.y == 1.0) || (lx == 3.0 && inCell.y == 3.0);
    bool middle = lx == 2.0 && inCell.y == 2.0;
    if (pick > 0.35 + rc * 0.45 && rc < 1.05 && (tip || middle)) {
      cover = vColour * (middle ? 0.7 : 1.0) * (0.85 + 0.3 * fract(pick * 13.0));
      covers = true;
    } else if (r < 0.5 && dither > 0.55) {
      mul = vec3(0.84, 0.82, 0.78);
      darkens = true;
    }
  } else if (kind < 5.5) {
    // A puddle: goo, or shadow, with a darker rim and a highlight.
    float edge = 0.48 + 0.36 * rim;
    if (r < edge) {
      float shade = r > edge - 0.14 ? 0.55 : 0.85;
      vec2 shine = d / radius - vec2(-0.16, 0.14);
      if (length(shine) < 0.1) shade = 1.25;
      cover = vColour * shade;
      covers = true;
    } else if (r < 1.0 && h > 0.96) {
      cover = vColour * 0.7;
      covers = true;
    }
  } else {
    // A scuff: a ring of scraped earth where something struck, with a few pebbles kicked out.
    if (r > 0.3 && r < 0.62 + 0.2 * rim && dither > 0.35) {
      mul = vec3(0.8, 0.76, 0.72);
      darkens = true;
    } else if (r < 1.0 && h > 0.97) {
      cover = vColour * 0.7;
      covers = true;
    }
  }

#ifdef MULTIPLY
  if (!darkens || covers) discard;
  gl_FragColor = vec4(mul, 1.0);
#else
  if (!covers) discard;
  gl_FragColor = vec4(cover * light, 1.0);
  #include <colorspace_fragment>
#endif
}
`;

/** sRGB hex to linear floats. */
function toLinear(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
}

/**
 * @param {import('three').Object3D} parent - where the marks go in the scene
 * @param {{ map?: object, seed?: number, capacity?: number }} [options] - `map` keeps marks off water and walls
 */
export function createFloorMarks(parent, { map = null, seed = 1, capacity = MAX_MARKS } = {}) {
  const group = new Group();
  group.name = 'floor-marks';
  parent.add(group);

  const geometry = new InstancedBufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
  geometry.setIndex([0, 2, 1, 0, 3, 2]);
  const attribute = (name, size) => {
    const a = new InstancedBufferAttribute(new Float32Array(capacity * size), size);
    a.setUsage(DynamicDrawUsage);
    geometry.setAttribute(name, a);
    return a;
  };
  const marksAttr = attribute('aMark', 4);
  const dataAttr = attribute('aData', 4);
  const colourAttr = attribute('aColour', 3);
  geometry.instanceCount = 0;

  const uniforms = { time: { value: 0 }, light: { value: 0.95 } };
  const shared = { vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 };
  // Darkening: the ground times the mark, so its texture and shadows show through.
  const multiply = new ShaderMaterial({ ...shared, defines: { MULTIPLY: '' }, transparent: true, depthWrite: false, blending: MultiplyBlending, premultipliedAlpha: true });
  // Colour laid on the ground, cut out texel by texel.
  const cover = new ShaderMaterial({ ...shared, transparent: false, depthWrite: true });
  const meshes = [new Mesh(geometry, cover), new Mesh(geometry, multiply)];
  meshes[0].name = 'floor-marks-cover';
  meshes[1].name = 'floor-marks-multiply';
  meshes[1].renderOrder = 1;
  for (const mesh of meshes) {
    mesh.frustumCulled = false;
    group.add(mesh);
  }

  const marks = []; // { x, y, radius, angle, kind, seed, age, strength, colour }
  let random = seed >>> 0 || 1;
  const rand = () => (random = (Math.imul(random, 1664525) + 1013904223) >>> 0) / 4294967296;
  let time = 0;
  let dirty = false;

  function write() {
    marks.forEach((m, i) => {
      marksAttr.setXYZW(i, m.x, m.y, m.radius, m.angle);
      dataAttr.setXYZW(i, m.kind, m.seed, m.age / MARK_SECONDS, m.strength);
      colourAttr.setXYZ(i, m.colour[0], m.colour[1], m.colour[2]);
    });
    geometry.instanceCount = marks.length;
    for (const a of [marksAttr, dataAttr, colourAttr]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, marks.length * a.itemSize);
      a.needsUpdate = true;
    }
  }

  return {
    group,
    meshes,
    /** The marks on the ground, oldest first: { x, y, radius, kind, age, ... }. */
    get marks() {
      return marks;
    },
    /**
     * Leaves the mark of a `type` move at (x, y), `strength` 1 for a hit, more for a strong one, less for a move
     * that fizzles. Returns false where nothing can be marked (water, walls, trees).
     */
    add(x, y, type, strength = 1) {
      if (!canMark(map, x, y)) return false;
      const look = markOf(type);
      if (marks.length >= capacity) marks.shift();
      marks.push({
        x: snapToTexel(x),
        y: snapToTexel(y),
        radius: (0.34 + rand() * 0.1) * Math.min(1.6, 0.55 + strength * 0.45),
        angle: rand() * Math.PI * 2,
        kind: MARK_KINDS[look.kind],
        seed: rand(),
        age: 0,
        strength,
        colour: toLinear(look.colour),
      });
      dirty = true;
      return true;
    },
    update(dt) {
      time += dt;
      uniforms.time.value = time;
      if (!marks.length && !dirty) return;
      let keep = 0;
      for (const m of marks) {
        m.age += dt;
        if (m.age < MARK_SECONDS) marks[keep++] = m;
      }
      marks.length = keep;
      write();
      dirty = false;
    },
    dispose() {
      parent.remove(group);
      geometry.dispose();
      multiply.dispose();
      cover.dispose();
    },
  };
}
