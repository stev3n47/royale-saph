// Bedrock geometry (format 1.12+, as Blockbench and Cobblemon write it) as three.js: every cube of a model
// goes into one BufferGeometry, rigidly skinned to its bone, so a whole Pokémon is one draw call however
// many bones its animations move. Units stay Bedrock pixels; the caller scales the mesh.
//
// Bedrock's x axis runs the other way to three's. As Blockbench does on import, x is mirrored, and with
// it the sense of rotations about x and y. Box UVs follow Blockbench's layout, corner for corner.
import { Bone, BufferGeometry, Euler, Float32BufferAttribute, Matrix4, Skeleton, SkinnedMesh, Uint16BufferAttribute, Vector3 } from 'three';

const DEG = Math.PI / 180;
export const ROTATION_ORDER = 'ZYX';

/** Bedrock point or pivot in three's axes. */
export const toThreePoint = (p = [0, 0, 0]) => [-p[0], p[1], p[2]];
/** Bedrock rotation (degrees) in three's axes, radians, for Euler order ZYX. */
export const toThreeRotation = (r = [0, 0, 0]) => [-r[0] * DEG, -r[1] * DEG, r[2] * DEG];

const FACES = ['east', 'west', 'up', 'down', 'south', 'north'];

/**
 * Box-UV rectangles [x1, y1, x2, y2] in texture pixels for a cube of Bedrock `size` with its UV corner at
 * `uv`, as Blockbench lays them out. x1 > x2 or y1 > y2 means that face is drawn flipped.
 */
export function boxUv([u, v], [w, h, d], mirror = false) {
  const faces = {
    east: { from: [0, d], size: [d, h] },
    west: { from: [d + w, d], size: [d, h] },
    up: { from: [d + w, d], size: [-w, -d] },
    down: { from: [d + 2 * w, 0], size: [-w, d] },
    south: { from: [2 * d + w, d], size: [w, h] },
    north: { from: [d, d], size: [w, h] },
  };
  if (mirror) {
    for (const face of Object.values(faces)) {
      face.from[0] += face.size[0];
      face.size[0] *= -1;
    }
    [faces.east, faces.west] = [faces.west, faces.east];
  }
  const out = {};
  for (const name of FACES) {
    const { from, size } = faces[name];
    out[name] = [u + from[0], v + from[1], u + from[0] + size[0], v + from[1] + size[1]];
  }
  return out;
}

/** Per-face UVs ({ north: { uv, uv_size }, ... }) as rectangles; faces it leaves out are not drawn. */
function faceUv(uv) {
  const out = {};
  for (const name of FACES) {
    const face = uv[name];
    if (face?.uv) out[name] = [face.uv[0], face.uv[1], face.uv[0] + (face.uv_size?.[0] ?? 0), face.uv[1] + (face.uv_size?.[1] ?? 0)];
  }
  return out;
}

/**
 * Corners of each face of the box [x0..x1] x [y0..y1] x [z0..z1], in the order three's BoxGeometry uses:
 * top-left, top-right, bottom-left, bottom-right seen from outside. Blockbench maps a UV rectangle's
 * corners onto them in the same order.
 */
function faceCorners(name, [x0, y0, z0], [x1, y1, z1]) {
  switch (name) {
    case 'east': return [[x1, y1, z1], [x1, y1, z0], [x1, y0, z1], [x1, y0, z0]];
    case 'west': return [[x0, y1, z0], [x0, y1, z1], [x0, y0, z0], [x0, y0, z1]];
    case 'up': return [[x0, y1, z0], [x1, y1, z0], [x0, y1, z1], [x1, y1, z1]];
    case 'down': return [[x0, y0, z1], [x1, y0, z1], [x0, y0, z0], [x1, y0, z0]];
    case 'south': return [[x0, y1, z1], [x1, y1, z1], [x0, y0, z1], [x1, y0, z1]];
    default: return [[x1, y1, z0], [x0, y1, z0], [x1, y0, z0], [x0, y0, z0]]; // north
  }
}

const NORMALS = { east: [1, 0, 0], west: [-1, 0, 0], up: [0, 1, 0], down: [0, -1, 0], south: [0, 0, 1], north: [0, 0, -1] };

/** The first geometry in a .geo.json. Throws if there is none. */
export function geometryOf(json) {
  const geo = json?.['minecraft:geometry']?.[0];
  if (!geo?.bones) throw new Error('not a Bedrock 1.12+ geometry file');
  return geo;
}

/**
 * Builds the shared parts of a model: geometry, bone layout and inverse bind matrices.
 * Returns { geometry, bones: [{ name, parent, position, rotation }], boneInverses, height }.
 * Bone 0 is an added root at the origin. `height` is the top of the model, in pixels.
 * Cubes of bones named in `hide`, and of their children, are left out (parts a game shows only in
 * some poses, such as Bulbasaur's vines).
 */
export function buildBedrockTemplate(json, { hide = [] } = {}) {
  const geo = geometryOf(json);
  const texW = geo.description?.texture_width ?? 64;
  const texH = geo.description?.texture_height ?? 64;
  const bones = [{ name: '', parent: -1, pivot: [0, 0, 0], rotation: [0, 0, 0], mirror: false }];
  const index = new Map();
  for (const bone of geo.bones) {
    index.set(bone.name, bones.length);
    bones.push({ name: bone.name, parentName: bone.parent, pivot: toThreePoint(bone.pivot), rotation: toThreeRotation(bone.rotation), mirror: !!bone.mirror, cubes: bone.cubes ?? [] });
  }
  for (const bone of bones.slice(1)) bone.parent = index.get(bone.parentName) ?? 0;
  const hidden = new Set(hide);
  for (const bone of bones.slice(1)) bone.hidden = hidden.has(bone.name);
  // Parents come before children in Bedrock files, but don't rely on it.
  for (let changed = true; changed; ) {
    changed = false;
    for (const bone of bones.slice(1)) {
      if (!bone.hidden && bones[bone.parent].hidden) changed = bone.hidden = true;
    }
  }

  const position = [];
  const normal = [];
  const uv = [];
  const skinIndex = [];
  const indices = [];
  const cubeMatrix = new Matrix4();
  const normalMatrix = new Matrix4();
  const p = new Vector3();
  let top = 0;
  bones.forEach((bone, boneIndex) => {
    if (bone.hidden) return;
    for (const cube of bone.cubes ?? []) {
      const [ox, oy, oz] = cube.origin ?? [0, 0, 0];
      const [sw, sh, sd] = cube.size ?? [0, 0, 0];
      const inflate = cube.inflate ?? 0;
      const from = [-(ox + sw) - inflate, oy - inflate, oz - inflate];
      const to = [-ox + inflate, oy + sh + inflate, oz + sd + inflate];
      top = Math.max(top, to[1]);
      const rects = Array.isArray(cube.uv) || cube.uv === undefined ? boxUv(cube.uv ?? [0, 0], [sw, sh, sd], cube.mirror ?? bone.mirror) : faceUv(cube.uv);
      // A cube may turn about its own pivot, on top of its bone.
      cubeMatrix.identity();
      if (cube.rotation) {
        const pivot = new Vector3(...toThreePoint(cube.pivot));
        cubeMatrix
          .makeTranslation(pivot.x, pivot.y, pivot.z)
          .multiply(new Matrix4().makeRotationFromEuler(new Euler(...toThreeRotation(cube.rotation), ROTATION_ORDER)))
          .multiply(new Matrix4().makeTranslation(-pivot.x, -pivot.y, -pivot.z));
      }
      normalMatrix.extractRotation(cubeMatrix);
      for (const name of FACES) {
        const rect = rects[name];
        if (!rect) continue;
        const base = position.length / 3;
        const corners = faceCorners(name, from, to);
        const uvs = [[rect[0], rect[1]], [rect[2], rect[1]], [rect[0], rect[3]], [rect[2], rect[3]]];
        const n = new Vector3(...NORMALS[name]).applyMatrix4(normalMatrix);
        for (let c = 0; c < 4; c++) {
          p.set(...corners[c]).applyMatrix4(cubeMatrix);
          position.push(p.x, p.y, p.z);
          normal.push(n.x, n.y, n.z);
          uv.push(uvs[c][0] / texW, 1 - uvs[c][1] / texH);
          skinIndex.push(boneIndex, 0, 0, 0);
        }
        indices.push(base, base + 2, base + 1, base + 2, base + 3, base + 1);
      }
    }
  });

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new Float32BufferAttribute(normal, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  geometry.setAttribute('skinIndex', new Uint16BufferAttribute(skinIndex, 4));
  const weights = new Float32Array((skinIndex.length / 4) * 4);
  for (let i = 0; i < weights.length; i += 4) weights[i] = 1;
  geometry.setAttribute('skinWeight', new Float32BufferAttribute(weights, 4));
  geometry.setIndex(indices);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  // Animations move parts beyond the rest pose; leave room so the mesh isn't culled early.
  geometry.boundingSphere.radius *= 1.6;

  // Vertices are in model space with every bone unrotated, so the bind pose is pure translation.
  const layout = bones.map((bone) => ({
    name: bone.name,
    parent: bone.parent,
    position: bone.parent < 0 ? [0, 0, 0] : bone.pivot.map((v, i) => v - bones[bone.parent].pivot[i]),
    rotation: bone.rotation,
  }));
  const boneInverses = bones.map((bone) => new Matrix4().makeTranslation(-bone.pivot[0], -bone.pivot[1], -bone.pivot[2]));
  return { geometry, bones: layout, boneInverses, height: top };
}

/**
 * A posable copy of a template: its own bones and skeleton, sharing geometry and `material`.
 * Returns { mesh, bones, byName, rest }; rest[i] holds bone i's rest position and rotation.
 */
export function instantiateBedrock(template, material) {
  const bones = template.bones.map((layout) => {
    const bone = new Bone();
    bone.name = layout.name;
    bone.position.set(...layout.position);
    bone.rotation.set(...layout.rotation, ROTATION_ORDER);
    return bone;
  });
  template.bones.forEach((layout, i) => {
    if (layout.parent >= 0) bones[layout.parent].add(bones[i]);
  });
  const mesh = new SkinnedMesh(template.geometry, material);
  mesh.add(bones[0]);
  mesh.bind(new Skeleton(bones, template.boneInverses), new Matrix4());
  const byName = new Map(bones.map((bone, i) => [bone.name, i]));
  const rest = template.bones.map((layout) => ({ position: layout.position, rotation: layout.rotation }));
  return { mesh, bones, byName, rest };
}
