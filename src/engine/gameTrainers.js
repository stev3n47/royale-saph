// Trainers for the game-style look: original characters modelled in code from rounded parts, smooth-shaded
// to sit beside the Pokémon 3D API models. Each trainer wears a look from assets/trainerSkins.js (the same
// seeded outfits as the Cobblemon cast), on one of four body shapes. A trainer is one SkinnedMesh: every
// part is bound whole to one bone, joints are hidden by spheres, and every motion is computed here: run,
// idle, dodge roll, Poké Ball throw, lose, win and blinks.
import {
  Bone,
  CapsuleGeometry,
  Color,
  CylinderGeometry,
  Float32BufferAttribute,
  Group,
  LatheGeometry,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  SRGBColorSpace,
  Skeleton,
  SkinnedMesh,
  Sphere,
  SphereGeometry,
  TorusGeometry,
  Uint16BufferAttribute,
  Vector2,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BODIES } from '../assets/trainerSkins.js';
import { wander } from './rigMotion.js';

/**
 * Proportions per body: total height in world units (1 = a tile, as tall as Cobblemon's trainer model),
 * height in heads, the legs' share of what is below the head, and a width factor.
 */
export const BODY_SHAPES = {
  trainer: { height: 1.0, heads: 3.3, legs: 0.53, build: 1 },
  trainertall: { height: 1.08, heads: 3.7, legs: 0.55, build: 1.02 },
  trainershort: { height: 0.94, heads: 3.1, legs: 0.51, build: 1 },
  trainertiny: { height: 0.84, heads: 2.75, legs: 0.48, build: 0.95 },
};

/** Bones, in skeleton order. */
export const BONES = ['root', 'hips', 'spine', 'head', 'eyes', 'armL', 'foreL', 'armR', 'foreR', 'ball', 'thighL', 'shinL', 'thighR', 'shinR'];
const B = Object.fromEntries(BONES.map((name, i) => [name, i]));

const TURN_RATE = 12; // radians per second, as Cobblemon's trainers
const THROW_SECONDS = 0.9;
const RELEASE_AT = 0.4; // seconds into the throw when the ball leaves the hand
const BALL_FLIGHT = 0.45;
const SKIN_SEGMENTS = { round: [16, 11], small: [9, 6] };

const toLinear = (rgb) => new Color().setRGB(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255, SRGBColorSpace);
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const shade = (rgb, k) => rgb.map((v) => Math.max(0, Math.min(255, Math.round(v * k))));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const angleTo = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/** Gives a geometry one colour and binds it whole to one bone; drops its UVs so every part merges alike. */
function paint(geometry, rgb, bone) {
  const g = geometry.index ? geometry : geometry.toNonIndexed();
  g.deleteAttribute('uv');
  const count = g.attributes.position.count;
  const colour = toLinear(rgb);
  const colours = new Float32Array(count * 3);
  const index = new Uint16Array(count * 4);
  const weight = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    colours.set([colour.r, colour.g, colour.b], i * 3);
    index[i * 4] = bone;
    weight[i * 4] = 1;
  }
  g.setAttribute('color', new Float32BufferAttribute(colours, 3));
  g.setAttribute('skinIndex', new Uint16BufferAttribute(index, 4));
  g.setAttribute('skinWeight', new Float32BufferAttribute(weight, 4));
  return g;
}

const ball = (radius, [w, h] = SKIN_SEGMENTS.small) => new SphereGeometry(radius, w, h);
const capsule = (radius, length) => new CapsuleGeometry(radius, Math.max(0.001, length), 3, 9);

/** A box with rounded edges: a sphere pushed out toward its bounding box. */
function roundedBlock(w, h, d, squareness = 0.45) {
  const g = new SphereGeometry(1, 16, 12);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const v = [p.getX(i), p.getY(i), p.getZ(i)].map((c) => Math.sign(c) * Math.pow(Math.abs(c), squareness));
    p.setXYZ(i, (v[0] * w) / 2, (v[1] * h) / 2, (v[2] * d) / 2);
  }
  g.computeVertexNormals();
  return g;
}

/** Where everything goes for one body shape: joint heights, lengths and radii, in world units. */
export function bodyLayout(shape) {
  const { height, heads, legs, build } = shape;
  const r = height / heads / 2 / 0.95; // head radius
  const headY = height - r * 0.95;
  const chinY = headY - r * 0.95;
  const below = chinY - r * 0.02;
  const legLen = below * legs;
  const torso = below - legLen;
  const foot = legLen * 0.13;
  const thigh = (legLen - foot) * 0.5;
  const w = r * build;
  return {
    height,
    r,
    headY,
    neckY: chinY + r * 0.2,
    hipY: legLen,
    torso,
    thigh,
    shin: legLen - foot - thigh,
    foot,
    upperArm: torso * 0.55,
    foreArm: torso * 0.48,
    armR: r * 0.25,
    legR: r * 0.3,
    shoulderW: w * 0.86,
    chestW: w * 0.8,
    waistW: w * 0.7,
    hipW: w * 0.74,
    depth: 0.68,
    shoulderX: w * 0.84,
    shoulderY: legLen + torso * 0.86,
    hipX: w * 0.37,
    eyeY: headY - r * 0.14,
  };
}

/** Bones at their rest positions; arms hang straight down. Returns [bones by index, root]. */
function buildSkeleton(L) {
  const bones = BONES.map((name) => Object.assign(new Bone(), { name }));
  const at = (name, parent, x, y, z = 0) => {
    bones[B[name]].position.set(x, y, z);
    if (parent) bones[B[parent]].add(bones[B[name]]);
  };
  at('root', null, 0, 0);
  at('hips', 'root', 0, L.hipY);
  at('spine', 'hips', 0, 0);
  at('head', 'spine', 0, L.neckY - L.hipY);
  at('eyes', 'head', 0, L.eyeY - L.neckY);
  for (const [side, s] of [['L', -1], ['R', 1]]) {
    at(`arm${side}`, 'spine', s * L.shoulderX, L.shoulderY - L.hipY);
    at(`fore${side}`, `arm${side}`, 0, -L.upperArm);
    at(`thigh${side}`, 'hips', s * L.hipX, 0);
    at(`shin${side}`, `thigh${side}`, 0, -L.thigh);
  }
  at('ball', 'foreR', 0, -L.foreArm - L.armR * 0.6, -L.armR * 0.4);
  return bones;
}

/** The parts of a Poké Ball of `radius`, centred on the origin, bound to `bone`. */
function pokeBallParts(radius, bone) {
  const top = new SphereGeometry(radius, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2);
  const bottom = new SphereGeometry(radius, 14, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2);
  const band = new CylinderGeometry(radius * 1.04, radius * 1.04, radius * 0.18, 14, 1);
  const button = ball(radius * 0.3).scale(1, 1, 0.5).translate(0, 0, -radius * 1.02);
  return [paint(top, hex('#e23b35'), bone), paint(bottom, hex('#f4f4f4'), bone), paint(band, hex('#26262c'), bone), paint(button, hex('#f4f4f4'), bone)];
}

/** Hair, and a hat if the look has one: parts bound to the head. */
function hairParts(look, L, part) {
  const { r, headY } = L;
  const hair = look.hair;
  const dark = shade(hair, 0.82);
  const H = B.head;
  // The cap of hair over the skull, open over the face, and the back down to the nape.
  // Tipped back, so the forehead shows under the bangs.
  part(new SphereGeometry(r * 1.07, 20, 10, 0, Math.PI * 2, 0, Math.PI * 0.5).rotateX(0.32).translate(0, headY, 0), hair, H);
  part(new SphereGeometry(r * 1.06, 20, 8, 0, Math.PI, Math.PI * 0.45, Math.PI * 0.35).translate(0, headY, 0.01), dark, H);
  // Sideburns down to the ears.
  for (const s of [-1, 1]) part(ball(r * 0.32).scale(0.55, 1.2, 0.9).translate(s * r * 0.9, headY - r * 0.05, -r * 0.05), hair, H);
  if (look.hairStyle !== 'buzz') {
    // Bangs: locks over the forehead, stopping above the eyes.
    // Under a hat they peek out below its rim.
    const locks = look.hairStyle === 'spiky' ? 5 : 4;
    const hatted = look.hat && look.hat.kind !== 'band';
    for (let i = 0; i < locks; i++) {
      const t = locks === 1 ? 0 : i / (locks - 1) - 0.5;
      const g = ball(r * (hatted ? 0.27 : 0.34)).scale(0.9, hatted ? 1 : 1.25, 0.55);
      if (look.hairStyle === 'spiky') g.rotateZ(-t * 0.9);
      else g.rotateZ(-t * 0.6);
      const ax = t * 1.15;
      const y = hatted ? 0.2 : 0.42;
      const out = hatted ? 0.96 : 0.86;
      part(g.translate(Math.sin(ax) * r * out, headY + r * y, -Math.cos(ax) * r * out), i % 2 ? dark : hair, H);
    }
  }
  if (look.hairStyle === 'long') {
    part(ball(r, SKIN_SEGMENTS.round).scale(1.02, 1.45, 0.62).translate(0, headY - r * 0.7, r * 0.5), hair, H);
    for (const s of [-1, 1]) part(capsule(r * 0.2, r * 0.9).translate(s * r * 0.86, headY - r * 0.55, -r * 0.18), hair, H);
  }
  if (look.hairStyle === 'spiky' && !look.hat) {
    const spikes = [
      [0, 1, 0.3],
      [0.5, 0.8, 0.6],
      [-0.5, 0.8, 0.6],
      [0.9, 0.35, 0.5],
      [-0.9, 0.35, 0.5],
      [0, 0.55, 1],
      [0.45, 0.2, 0.95],
      [-0.45, 0.2, 0.95],
    ];
    const up = new Vector3(0, 1, 0);
    for (const [x, y, z] of spikes) {
      const dir = new Vector3(x, y, z).normalize();
      // A cone standing on the skull, tip pointing away from the head.
      const g = new CylinderGeometry(0, r * 0.3, r * 0.8, 8, 1).translate(0, r * 0.4, 0);
      g.applyQuaternion(new Quaternion().setFromUnitVectors(up, dir));
      part(g.translate(dir.x * r * 0.82, headY + dir.y * r * 0.82, dir.z * r * 0.82), hair, H);
    }
  }
  const hat = look.hat;
  if (!hat) return;
  if (hat.kind === 'band') {
    part(new TorusGeometry(r * 1.06, r * 0.08, 8, 28).rotateX(Math.PI / 2 - 0.25).translate(0, headY + r * 0.3, 0), hat.colour, H);
    return;
  }
  const crown = new SphereGeometry(r * 1.12, 22, 10, 0, Math.PI * 2, 0, Math.PI * 0.52);
  if (hat.kind === 'beanie') {
    part(crown.scale(1, 1.05, 1).translate(0, headY + r * 0.3, 0), hat.colour, H);
    part(new CylinderGeometry(r * 1.13, r * 1.15, r * 0.26, 22, 1, true).translate(0, headY + r * 0.32, 0), hat.accent, H);
    part(ball(r * 0.24).translate(0, headY + r * 1.45, 0), hat.accent, H);
    return;
  }
  // A cap: crown, a brim out front and a button on top.
  part(crown.scale(1, 0.92, 1).translate(0, headY + r * 0.24, 0), hat.colour, H);
  part(new CylinderGeometry(r * 0.78, r * 0.78, r * 0.08, 20, 1).scale(1, 1, 0.95).rotateX(-0.12).translate(0, headY + r * 0.28, -r * 1.02), hat.accent, H);
  part(ball(r * 0.12).translate(0, headY + r * 1.27, 0), hat.accent, H);
  part(ball(r * 0.3).scale(1, 1, 0.3).translate(0, headY + r * 0.75, -r * 0.88), hat.accent, H);
}

/** Head, face and neck. */
function headParts(look, L, part) {
  const { r, headY, eyeY } = L;
  const skin = look.skin;
  part(ball(r, SKIN_SEGMENTS.round).scale(1, 0.95, 0.95).translate(0, headY, 0), skin, B.head);
  const neckBase = L.hipY + L.torso * 0.9;
  part(capsule(r * 0.28, L.neckY - neckBase).translate(0, (L.neckY + neckBase) / 2, 0), shade(skin, 0.93), B.spine);
  for (const s of [-1, 1]) part(ball(r * 0.17).scale(0.6, 1, 0.9).translate(s * r * 0.96, headY - r * 0.12, 0), shade(skin, 0.95), B.head);
  // Eyes: tall ovals with a glint, on their own bone so they can blink.
  const iris = shade(look.eyes, 0.7);
  for (const s of [-1, 1]) {
    const x = s * r * 0.36;
    const dy = eyeY - headY;
    const z = -Math.sqrt(Math.max(0, 1 - (x / r) ** 2 - (dy / (r * 0.95)) ** 2)) * r * 0.95 + r * 0.02;
    part(ball(r * 0.17).scale(0.7, 1.32, 0.35).rotateY(-s * 0.35).translate(x, eyeY, z), iris, B.eyes);
    part(ball(r * 0.05).translate(x + s * r * 0.035, eyeY + r * 0.07, z - r * 0.045), hex('#ffffff'), B.eyes);
  }
  // A small smile.
  const mouth = new TorusGeometry(r * 0.1, r * 0.022, 5, 10, Math.PI * 0.7).rotateZ(Math.PI + Math.PI * 0.15);
  part(mouth.translate(0, headY - r * 0.42, -r * 0.88), hex('#8a3b32'), B.head);
  // A touch of blush.
  const blush = skin.map((v, i) => Math.round(lerp(v, [236, 120, 130][i], 0.35)));
  for (const s of [-1, 1]) part(ball(r * 0.1).scale(1.3, 0.7, 0.3).translate(s * r * 0.55, headY - r * 0.3, -r * 0.76), blush, B.head);
}

/** Torso, pelvis, clothes and bag. */
function bodyParts(look, L, part) {
  const { torso, hipY, r } = L;
  const top = look.jacket ?? look.top;
  const profile = [
    [0.001, -0.02],
    [L.hipW * 0.96, 0],
    [L.waistW, torso * 0.38],
    [L.chestW, torso * 0.7],
    [L.shoulderW, torso * 0.88],
    [L.shoulderW * 0.72, torso * 0.98],
    [r * 0.3, torso],
    [0.001, torso],
  ].map(([x, y]) => new Vector2(x, y));
  part(new LatheGeometry(profile, 18).scale(1, 1, L.depth).translate(0, hipY, 0), top, B.spine);
  const front = -L.chestW * L.depth;
  if (look.jacket) {
    // The shirt showing down the open front of the jacket.
    part(roundedBlock(L.chestW * 0.55, torso * 0.5, 0.02).translate(0, hipY + torso * 0.66, front + 0.004), look.top, B.spine);
  }
  if (look.emblem) {
    const emblem = look.jacket ? look.jacket : look.top;
    const light = emblem.reduce((a, b) => a + b, 0) > 380;
    part(new CylinderGeometry(r * 0.16, r * 0.16, 0.012, 14).rotateX(Math.PI / 2).translate(-L.chestW * 0.42, hipY + torso * 0.68, front - 0.006), light ? hex('#2a2a31') : hex('#f2f2f2'), B.spine);
  }
  // Pelvis, in the bottoms' colour, and the belt line.
  const bottom = look.bottom.colour;
  part(ball(1, SKIN_SEGMENTS.round).scale(L.hipW * 1.04, torso * 0.24, L.hipW * L.depth * 1.08).translate(0, hipY + torso * 0.02, 0), bottom, B.hips);
  if (look.bottom.kind === 'skirt') {
    const skirt = [
      [L.hipW * 1.05, torso * 0.12],
      [L.hipW * 1.25, -L.thigh * 0.2],
      [L.hipW * 1.42, -L.thigh * 0.72],
      [L.hipW * 1.32, -L.thigh * 0.76],
    ].map(([x, y]) => new Vector2(x, y));
    part(new LatheGeometry(skirt, 18).scale(1, 1, 0.8).translate(0, hipY, 0), bottom, B.hips);
  }
  if (look.bag) {
    part(roundedBlock(L.chestW * 1.55, torso * 0.62, r * 0.55).translate(0, hipY + torso * 0.52, L.chestW * L.depth + r * 0.2), look.bag, B.spine);
    part(roundedBlock(L.chestW * 1.1, torso * 0.2, r * 0.2).translate(0, hipY + torso * 0.35, L.chestW * L.depth + r * 0.5), shade(look.bag, 0.82), B.spine);
    for (const s of [-1, 1]) {
      part(roundedBlock(r * 0.14, torso * 0.38, 0.016, 0.6).translate(s * L.chestW * 0.55, hipY + torso * 0.69, -L.chestW * L.depth * 0.96), shade(look.bag, 0.75), B.spine);
    }
  }
}

/** Arms and hands; Poké Ball in the right hand. */
function armParts(look, L, part) {
  const { upperArm, foreArm, armR } = L;
  const sleeve = look.jacket ?? look.top;
  const longSleeves = look.sleeves === 'long' || look.jacket;
  const hand = look.gloves ?? look.skin;
  for (const [side, s] of [['L', -1], ['R', 1]]) {
    const arm = B[`arm${side}`];
    const fore = B[`fore${side}`];
    const sy = L.shoulderY;
    part(ball(armR * 1.25).translate(s * L.shoulderX, sy, 0), sleeve, arm);
    if (longSleeves) {
      part(capsule(armR * 1.05, upperArm).translate(s * L.shoulderX, sy - upperArm / 2, 0), sleeve, arm);
      part(capsule(armR, foreArm).translate(s * L.shoulderX, sy - upperArm - foreArm / 2, 0), sleeve, fore);
    } else {
      part(capsule(armR * 0.9, upperArm).translate(s * L.shoulderX, sy - upperArm / 2, 0), look.skin, arm);
      part(capsule(armR * 1.25, upperArm * 0.45).translate(s * L.shoulderX, sy - upperArm * 0.22, 0), sleeve, arm);
      part(capsule(armR * 0.88, foreArm).translate(s * L.shoulderX, sy - upperArm - foreArm / 2, 0), look.skin, fore);
    }
    part(ball(armR * 1.2).scale(1, 1.1, 1).translate(s * L.shoulderX, sy - upperArm - foreArm - armR * 0.5, 0), hand, fore);
  }
  const ballAt = [L.shoulderX, L.shoulderY - upperArm - foreArm - armR * 0.6, -armR * 0.4];
  for (const g of pokeBallParts(armR * 1.3, B.ball)) part(g.translate(...ballAt), null, B.ball, true);
}

/** Legs, socks and shoes. */
function legParts(look, L, part) {
  const { thigh, shin, foot, legR, hipY } = L;
  const kind = look.bottom.kind;
  const bottom = look.bottom.colour;
  const thighColour = kind === 'pants' ? bottom : look.skin;
  const shinColour = kind === 'pants' ? bottom : look.skin;
  for (const [side, s] of [['L', -1], ['R', 1]]) {
    const upper = B[`thigh${side}`];
    const lower = B[`shin${side}`];
    const x = s * L.hipX;
    part(capsule(legR, thigh).translate(x, hipY - thigh / 2, 0), thighColour, upper);
    if (kind === 'shorts') part(capsule(legR * 1.22, thigh * 0.55).translate(x, hipY - thigh * 0.3, 0), bottom, upper);
    part(ball(legR * 1.05).translate(x, hipY - thigh, 0), thighColour, lower);
    part(capsule(legR * 0.92, shin).translate(x, hipY - thigh - shin / 2, 0), shinColour, lower);
    const ankle = hipY - thigh - shin;
    if (look.socks) part(new CylinderGeometry(legR * 1.02, legR * 1.02, shin * 0.3, 12).translate(x, ankle + shin * 0.12, 0), look.socks, lower);
    part(ball(legR * 1.35, SKIN_SEGMENTS.round).scale(1, 0.72, 1.55).translate(x, foot * 0.62, -legR * 0.55), look.shoes, lower);
    part(ball(legR * 1.4).scale(1.02, 0.28, 1.6).translate(x, foot * 0.18, -legR * 0.55), hex('#f1efe8'), lower);
  }
}

/**
 * Builds one trainer: a SkinnedMesh with vertex colours in a shared material, and its bones.
 * `look` comes from trainerLook(); its `body` picks the proportions.
 */
export function buildTrainerModel(look, material) {
  const shape = BODY_SHAPES[look.body] ?? BODY_SHAPES.trainer;
  const L = bodyLayout(shape);
  const parts = [];
  const part = (geometry, rgb, bone, coloured = false) => parts.push(coloured ? geometry : paint(geometry, rgb, bone));
  headParts(look, L, part);
  hairParts(look, L, part);
  bodyParts(look, L, part);
  armParts(look, L, part);
  legParts(look, L, part);
  const geometry = mergeGeometries(parts);
  for (const g of parts) g.dispose();
  geometry.computeBoundingSphere();
  const bones = buildSkeleton(L);
  const mesh = new SkinnedMesh(geometry, material);
  mesh.add(bones[B.root]);
  mesh.updateMatrixWorld(true);
  mesh.bind(new Skeleton(bones));
  // Room for every pose: rolls, throws and raised arms reach past the bind pose's bounds.
  mesh.boundingSphere = new Sphere(new Vector3(0, shape.height / 2, 0), shape.height * 0.95);
  return { mesh, bones, layout: L, height: shape.height };
}

/** The material trainers share: vertex colours, matte like the Pokémon 3D API models. */
export function trainerMaterial() {
  return new MeshStandardMaterial({ vertexColors: true, roughness: 0.68, metalness: 0 });
}

/** A loose Poké Ball for throwing. */
function flyingBall(radius, material) {
  const geometry = mergeGeometries(pokeBallParts(radius, 0));
  geometry.deleteAttribute('skinIndex');
  geometry.deleteAttribute('skinWeight');
  const mesh = new Mesh(geometry, material);
  mesh.castShadow = true;
  mesh.visible = false;
  return mesh;
}

/** A pose: one number per channel; bones not named stay at rest. */
const CHANNELS = [
  'hipsY', 'hipsRoll', 'hipsYaw', 'spineX', 'spineY', 'spineZ', 'headX', 'headY', 'headZ',
  'armLX', 'armLZ', 'foreLX', 'armRX', 'armRZ', 'foreRX', 'thighLX', 'thighLZ', 'shinLX', 'thighRX', 'thighRZ', 'shinRX',
];
const zeroPose = () => Object.fromEntries(CHANNELS.map((c) => [c, 0]));
function blendInto(pose, target, w) {
  if (w <= 0) return;
  for (const c of CHANNELS) pose[c] = lerp(pose[c], target[c] ?? 0, w);
}

/** Keyframes [[t, value], ...] sampled with smoothstep easing; holds the ends. */
export function sampleKeys(keys, t) {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    if (t <= keys[i][0]) {
      const [t0, v0] = keys[i - 1];
      const [t1, v1] = keys[i];
      return lerp(v0, v1, smooth((t - t0) / (t1 - t0)));
    }
  }
  return keys[keys.length - 1][1];
}

// The overhand throw, right arm: wind up behind, swing through over the shoulder, follow through.
const THROW = {
  armRX: [[0, 0], [0.3, -2.5], [0.42, 1.3], [0.55, 0.9], [0.9, 0]],
  armRZ: [[0, 0], [0.3, 0.35], [0.42, 0.1], [0.9, 0]],
  foreRX: [[0, 0], [0.3, 0.9], [0.42, 0.15], [0.9, 0]],
  armLX: [[0, 0], [0.3, 0.9], [0.45, -0.3], [0.9, 0]],
  spineY: [[0, 0], [0.3, -0.45], [0.42, 0.35], [0.9, 0]],
  spineX: [[0, 0], [0.3, 0.12], [0.42, -0.2], [0.9, 0]],
  headY: [[0, 0], [0.3, 0.35], [0.42, -0.25], [0.9, 0]],
  thighRX: [[0, 0], [0.3, -0.35], [0.45, 0.1], [0.9, 0]],
  thighLX: [[0, 0], [0.3, 0.3], [0.45, -0.1], [0.9, 0]],
  shinLX: [[0, 0], [0.3, -0.35], [0.9, 0]],
};

/**
 * One trainer in the scene, with the interface of Cobblemon's trainer views (trainerModels.js):
 * `update(x, y, dt, { speed, rolling, facingYaw })`, `sendOut()`, `lose()`, `win()` and `fallenFor`.
 */
export function createGameTrainerView(look, { seed = 1 } = {}) {
  const material = trainerMaterial();
  const { mesh, bones, layout: L, height } = buildTrainerModel(look, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  // Rolls turn about the middle of the body.
  const pivot = new Group();
  pivot.position.y = height / 2;
  mesh.position.y = -height / 2;
  pivot.add(mesh);
  const root = new Group();
  root.add(pivot);
  const thrown = flyingBall(L.armR * 1.3, material);
  root.add(thrown);

  const bone = Object.fromEntries(BONES.map((name, i) => [name, bones[i]]));
  const rest = Object.fromEntries(BONES.map((name, i) => [name, bones[i].position.clone()]));
  let random = seed >>> 0 || 1;
  const next = () => (random = (Math.imul(random, 1664525) + 1013904223) >>> 0) / 4294967296;
  const s = next() * 100;
  let yaw = null;
  let time = next() * 10;
  let phase = 0;
  let gait = 0;
  let blinkIn = 1 + next() * 3;
  let blink = 0;
  let throwing = null; // seconds into the throw
  let fallen = null; // seconds since the trainer lost
  let won = null; // seconds since the trainer won
  let tuck = 0;
  const pose = zeroPose();
  // How far the hips drop for the knees to reach the ground when kneeling.
  const kneel = -(L.hipY - L.thigh * Math.cos(1.2) - L.legR * 1.1);

  function computePose(dt, rolling) {
    for (const c of CHANNELS) pose[c] = 0;
    const still = 1 - gait;
    // Idle: breathing, arms relaxed out from the sides, a slow look around and a weight shift.
    const breath = Math.sin(time * 2.2);
    pose.spineX = breath * 0.025 * still;
    pose.armLZ = -(0.14 + breath * 0.025) * still;
    pose.armRZ = (0.14 + breath * 0.025) * still;
    pose.foreLX = 0.12 * still;
    pose.foreRX = 0.12 * still;
    pose.headY = wander(time * 0.6, s) * 0.45 * still;
    pose.headX = (wander(time * 0.45, s + 2) * 0.08 + 0.03) * still;
    pose.hipsRoll = Math.sin(time * 0.8 + s) * 0.03 * still;
    pose.thighLZ = -0.04 * still;
    pose.thighRZ = 0.04 * still;
    // Running: legs and arms swing in opposition, knees fold on the way through, a lean and a bounce.
    const swing = Math.sin(phase);
    const fold = (p) => -(0.2 + 1.25 * Math.max(0, Math.cos(p))) * gait;
    pose.thighLX += swing * 0.8 * gait;
    pose.thighRX += -swing * 0.8 * gait;
    pose.shinLX += fold(phase);
    pose.shinRX += fold(phase + Math.PI);
    pose.armLX += -swing * 0.85 * gait;
    pose.armRX += swing * 0.85 * gait;
    pose.foreLX += 1.15 * gait;
    pose.foreRX += 1.15 * gait;
    pose.armLZ += -0.12 * gait;
    pose.armRZ += 0.12 * gait;
    pose.spineX += -0.2 * gait;
    pose.spineY += swing * 0.14 * gait;
    pose.headX += 0.12 * gait;
    pose.hipsYaw += -swing * 0.1 * gait;
    pose.hipsY += (0.5 + 0.5 * Math.cos(phase * 2)) * 0.035 * height * gait;

    if (throwing !== null) {
      // The throw takes the upper body; the legs keep running if the trainer is.
      const t = throwing;
      const w = smooth(t / 0.1) * smooth((THROW_SECONDS - t) / 0.2);
      for (const [c, keys] of Object.entries(THROW)) {
        const legs = c.startsWith('thigh') || c.startsWith('shin');
        pose[c] = lerp(pose[c], sampleKeys(keys, t), legs ? w * still : w);
      }
    }
    if (rolling !== null) {
      // Tucked into a ball for the dodge roll.
      tuck = Math.sin(Math.min(1, rolling) * Math.PI);
    } else tuck = Math.max(0, tuck - dt * 8);
    if (tuck > 0) {
      blendInto(pose, {
        thighLX: 1.7, thighRX: 1.7, shinLX: -2.1, shinRX: -2.1, spineX: -0.55, headX: -0.5,
        armLX: 1.1, armRX: 1.1, foreLX: 1.3, foreRX: 1.3, armLZ: -0.2, armRZ: 0.2, hipsY: 0,
      }, tuck);
    }
    if (won !== null) {
      // Both arms up, hopping.
      const w = smooth(won / 0.35);
      blendInto(pose, {
        armLX: 2.55, armRX: 2.55, armLZ: -0.45, armRZ: 0.45, foreLX: 0.25, foreRX: 0.25, headX: 0.25, spineX: 0.08,
        hipsY: Math.abs(Math.sin(won * 6.5)) * 0.12 * height, thighLX: 0.15, thighRX: 0.15, shinLX: -0.3, shinRX: -0.3,
      }, w);
    }
    if (fallen !== null) {
      // Down on the knees, slumped.
      const w = smooth(fallen / 0.5);
      blendInto(pose, {
        hipsY: kneel, thighLX: 1.2, thighRX: 1.2, shinLX: -2.75, shinRX: -2.75, thighLZ: -0.12, thighRZ: 0.12,
        spineX: -0.42, headX: -0.55, headY: 0, armLX: 0.45, armRX: 0.45, foreLX: 0.3, foreRX: 0.3, armLZ: -0.05, armRZ: 0.05,
      }, w);
    }
  }

  function applyPose() {
    bone.hips.position.set(rest.hips.x, rest.hips.y + pose.hipsY, rest.hips.z);
    bone.hips.rotation.set(0, pose.hipsYaw, pose.hipsRoll);
    bone.spine.rotation.set(pose.spineX, pose.spineY, pose.spineZ);
    bone.head.rotation.set(pose.headX - pose.spineX * 0.5, pose.headY, pose.headZ);
    bone.armL.rotation.set(pose.armLX, 0, pose.armLZ);
    bone.armR.rotation.set(pose.armRX, 0, pose.armRZ);
    bone.foreL.rotation.set(pose.foreLX, 0, 0);
    bone.foreR.rotation.set(pose.foreRX, 0, 0);
    bone.thighL.rotation.set(pose.thighLX, 0, pose.thighLZ);
    bone.thighR.rotation.set(pose.thighRX, 0, pose.thighRZ);
    bone.shinL.rotation.set(pose.shinLX, 0, 0);
    bone.shinR.rotation.set(pose.shinRX, 0, 0);
    bone.eyes.scale.set(1, blink > 0 || (fallen !== null && fallen > 0.4) ? 0.12 : 1, 1);
    const holding = throwing !== null && throwing < RELEASE_AT;
    bone.ball.scale.setScalar(holding ? 1 : 0.0001);
    const flight = throwing === null ? 1 : (throwing - RELEASE_AT) / BALL_FLIGHT;
    thrown.visible = flight >= 0 && flight < 1;
    if (thrown.visible) {
      // Up and out ahead of the trainer (fronts face -z), where the partner will pop out.
      thrown.position.set(L.shoulderX * (1 - flight), lerp(height * 0.85, 0.15, flight) + Math.sin(flight * Math.PI) * 0.7, -0.25 - flight * 1.1);
      thrown.rotation.x = -flight * 12;
    }
  }

  const view = {
    root,
    mesh,
    height,
    /** For tests and debugging: the channels applied on the last update. */
    pose,
    bones: bone,
    /** Throws the Poké Ball: the partner comes out about a second later. */
    sendOut() {
      if (fallen === null) throwing = 0;
    },
    lose() {
      if (fallen !== null) return;
      fallen = 0;
      throwing = null;
      won = null;
    },
    win() {
      if (won !== null || fallen !== null) return;
      won = 0;
    },
    /** Seconds since lose(), or null. */
    get fallenFor() {
      return fallen;
    },
    update(x, y, dt, { speed = 0, rolling = null, facingYaw = 0 } = {}) {
      root.position.set(x, 0, y);
      if (yaw === null) yaw = facingYaw;
      // Fronts face -z: turn toward where the trainer is heading.
      const turn = angleTo(yaw, facingYaw);
      yaw += Math.sign(turn) * Math.min(Math.abs(turn), TURN_RATE * dt);
      root.rotation.y = yaw;
      pivot.rotation.x = rolling === null ? 0 : -rolling * Math.PI * 2;

      time += dt;
      const moving = rolling === null && fallen === null && won === null ? Math.min(1, speed / 2.5) : 0;
      gait += (moving - gait) * (1 - Math.exp(-dt * 10));
      // About two strides a second at full speed, whatever the body's size.
      phase += Math.min(3.2, speed / (L.hipY * 5.5)) * Math.PI * 2 * dt * (rolling === null ? 1 : 0);
      if (throwing !== null) {
        throwing += dt;
        if (throwing >= RELEASE_AT + BALL_FLIGHT && throwing >= THROW_SECONDS) throwing = null;
      }
      if (fallen !== null) fallen += dt;
      if (won !== null) won += dt;
      blinkIn -= dt;
      blink = Math.max(0, blink - dt);
      if (blinkIn <= 0) {
        blink = 0.12;
        blinkIn = 2 + next() * 4;
      }
      computePose(dt, rolling);
      applyPose();
    },
    dispose() {
      mesh.skeleton.dispose();
      mesh.geometry.dispose();
      thrown.geometry.dispose();
      material.dispose();
    },
  };
  return view;
}

/**
 * Trainer kinds for the game-style look, one per body, keyed like Cobblemon's (createTrainerKinds()) so
 * appearances pick them the same way; each makes its own views.
 */
export function createGameTrainerKinds() {
  return Object.fromEntries(
    BODIES.map((body) => [body, { id: body, style: 'game', height: BODY_SHAPES[body].height, createView: (look, options) => createGameTrainerView({ ...look, body }, options) }]),
  );
}
