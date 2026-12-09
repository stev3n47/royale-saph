// Minimal GLB read/write + bounds helpers shared by the asset scripts.
// Works on the JSON chunk only, so Draco/WebP payloads are never re-encoded (lossless).
import { readFileSync, writeFileSync } from 'node:fs';

export function readGlb(file) {
  const buf = readFileSync(file);
  if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error(`${file}: not a GLB`);
  const jsonLen = buf.readUInt32LE(12);
  const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  const rest = buf.subarray(20 + jsonLen); // BIN chunk header + data, untouched
  return { json, rest, bin: rest.length >= 8 ? rest.subarray(8) : Buffer.alloc(0) };
}

export function writeGlb(file, { json, rest }) {
  let text = JSON.stringify(json);
  while (Buffer.byteLength(text) % 4) text += ' ';
  const jsonBuf = Buffer.from(text, 'utf8');
  const head = Buffer.alloc(20);
  head.writeUInt32LE(0x46546c67, 0); // 'glTF'
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(20 + jsonBuf.length + rest.length, 8);
  head.writeUInt32LE(jsonBuf.length, 12);
  head.writeUInt32LE(0x4e4f534a, 16); // 'JSON'
  writeFileSync(file, Buffer.concat([head, jsonBuf, rest]));
}

/**
 * Effect meshes/materials (flames, smoke, auras): the only ones allowed to be BLEND, and the ones the
 * game swaps to additive/ghost shaders. Same rule as is_eff_mesh() in tools/normalize_glb.py.
 */
export const isEffectName = s =>
  /fire|smoke|eff|flame|fireball|projection/i.test(s) && !/eye|body|head|vine|leaf|wing|tail/i.test(s);

/** Fire effect materials: their COLOR_0 red channel is the flame mask/colour, so it is kept. */
export const isFireName = s => isEffectName(s) && /fire|flame/i.test(s);

/**
 * Remove a vertex attribute (e.g. COLOR_0) from every primitive (or those `keep` doesn't protect),
 * then drop accessors nothing uses. JSON-only: Draco payloads keep their bytes, but the decoder is no
 * longer asked for the attribute. Returns the number of primitives changed.
 */
export function dropAttribute(g, attr, keep = () => false) {
  let n = 0;
  for (const mesh of g.meshes ?? []) for (const p of mesh.primitives) {
    if (p.attributes?.[attr] === undefined || keep(p)) continue;
    delete p.attributes[attr];
    delete p.extensions?.KHR_draco_mesh_compression?.attributes?.[attr];
    n++;
  }
  if (n) compactAccessors(g);
  return n;
}

/** Drop unreferenced accessors and renumber every accessor reference (core glTF 2.0 + GPU instancing). */
function compactAccessors(g) {
  const refs = [];
  const ref = (o, k) => { if (o?.[k] !== undefined) refs.push([o, k]); };
  for (const mesh of g.meshes ?? []) for (const p of mesh.primitives) {
    for (const k of Object.keys(p.attributes ?? {})) ref(p.attributes, k);
    ref(p, 'indices');
    for (const t of p.targets ?? []) for (const k of Object.keys(t)) ref(t, k);
  }
  for (const s of g.skins ?? []) ref(s, 'inverseBindMatrices');
  for (const a of g.animations ?? []) for (const s of a.samplers ?? []) { ref(s, 'input'); ref(s, 'output'); }
  for (const node of g.nodes ?? []) {
    const inst = node.extensions?.EXT_mesh_gpu_instancing?.attributes;
    for (const k of Object.keys(inst ?? {})) ref(inst, k);
  }
  const used = [...new Set(refs.map(([o, k]) => o[k]))].sort((a, b) => a - b);
  if (used.length === (g.accessors ?? []).length) return;
  const remap = new Map(used.map((old, i) => [old, i]));
  g.accessors = used.map(i => g.accessors[i]);
  for (const [o, k] of refs) o[k] = remap.get(o[k]);
}

// --- column-major mat4 ---
export const identity = () => [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1];
export function mul(a, b) {
  const o = new Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    let s = 0; for (let k = 0; k < 4; k++) s += a[k*4+r] * b[c*4+k]; o[c*4+r] = s;
  }
  return o;
}
export function trs(n) {
  if (n.matrix) return n.matrix;
  const [tx,ty,tz] = n.translation ?? [0,0,0];
  const [qx,qy,qz,qw] = n.rotation ?? [0,0,0,1];
  const [sx,sy,sz] = n.scale ?? [1,1,1];
  const x2=qx+qx, y2=qy+qy, z2=qz+qz;
  const xx=qx*x2, xy=qx*y2, xz=qx*z2, yy=qy*y2, yz=qy*z2, zz=qz*z2, wx=qw*x2, wy=qw*y2, wz=qw*z2;
  return [(1-(yy+zz))*sx,(xy+wz)*sx,(xz-wy)*sx,0, (xy-wz)*sy,(1-(xx+zz))*sy,(yz+wx)*sy,0,
          (xz+wy)*sz,(yz-wx)*sz,(1-(xx+yy))*sz,0, tx,ty,tz,1];
}
export const xform = (m, [x,y,z]) =>
  [m[0]*x+m[4]*y+m[8]*z+m[12], m[1]*x+m[5]*y+m[9]*z+m[13], m[2]*x+m[6]*y+m[10]*z+m[14]];

/** Inverse of an affine column-major mat4 (3x3 inverse + translation). */
export function invert(m) {
  const [a,b,c, d,e,f, g,h,i] = [m[0],m[1],m[2], m[4],m[5],m[6], m[8],m[9],m[10]];
  const A = e*i - f*h, B = f*g - d*i, C = d*h - e*g, det = a*A + b*B + c*C;
  const r = [A, c*h - b*i, b*f - c*e, B, a*i - c*g, c*d - a*f, C, b*g - a*h, a*e - b*d].map(v => v / det);
  const t = [m[12], m[13], m[14]];
  return [r[0],r[1],r[2],0, r[3],r[4],r[5],0, r[6],r[7],r[8],0,
          -(r[0]*t[0] + r[3]*t[1] + r[6]*t[2]), -(r[1]*t[0] + r[4]*t[1] + r[7]*t[2]), -(r[2]*t[0] + r[5]*t[1] + r[8]*t[2]), 1];
}

/** Column-major mat4 -> { translation, rotation [x,y,z,w], scale } (no shear). */
export function decompose(m) {
  const len = k => Math.hypot(m[k], m[k+1], m[k+2]);
  const s = [len(0), len(4), len(8)];
  const det = m[0]*(m[5]*m[10] - m[6]*m[9]) - m[4]*(m[1]*m[10] - m[2]*m[9]) + m[8]*(m[1]*m[6] - m[2]*m[5]);
  if (det < 0) s[0] = -s[0];
  const [m00,m10,m20, m01,m11,m21, m02,m12,m22] = [m[0]/s[0],m[1]/s[0],m[2]/s[0], m[4]/s[1],m[5]/s[1],m[6]/s[1], m[8]/s[2],m[9]/s[2],m[10]/s[2]];
  const tr = m00 + m11 + m22; let q;
  if (tr > 0) { const k = 0.5 / Math.sqrt(tr + 1); q = [(m21 - m12)*k, (m02 - m20)*k, (m10 - m01)*k, 0.25 / k]; }
  else if (m00 > m11 && m00 > m22) { const k = 2 * Math.sqrt(1 + m00 - m11 - m22); q = [0.25*k, (m01 + m10)/k, (m02 + m20)/k, (m21 - m12)/k]; }
  else if (m11 > m22) { const k = 2 * Math.sqrt(1 + m11 - m00 - m22); q = [(m01 + m10)/k, 0.25*k, (m12 + m21)/k, (m02 - m20)/k]; }
  else { const k = 2 * Math.sqrt(1 + m22 - m00 - m11); q = [(m02 + m20)/k, (m12 + m21)/k, 0.25*k, (m10 - m01)/k]; }
  return { translation: [m[12], m[13], m[14]], rotation: q, scale: s };
}

/** World matrix of every node reachable from the default scene, by node index. */
export function worldMatrices(g) {
  const out = new Map();
  const visit = (ni, parent) => { const w = mul(parent, trs(g.nodes[ni])); out.set(ni, w); (g.nodes[ni].children ?? []).forEach(c => visit(c, w)); };
  (g.scenes[g.scene ?? 0].nodes ?? []).forEach(n => visit(n, identity()));
  return out;
}

/** Euler degrees (applied X, then Y, then Z) -> quaternion [x,y,z,w]. */
export function quatFromEulerDeg([ax, ay, az]) {
  const h = Math.PI / 360;
  const [cx, sx, cy, sy, cz, sz] = [Math.cos(ax*h), Math.sin(ax*h), Math.cos(ay*h), Math.sin(ay*h), Math.cos(az*h), Math.sin(az*h)];
  // q = qz * qy * qx
  return [sx*cy*cz - cx*sy*sz, cx*sy*cz + sx*cy*sz, cx*cy*sz - sx*sy*cz, cx*cy*cz + sx*sy*sz];
}

/**
 * World-space AABB of every primitive (from accessor min/max corners), plus the overall AABB.
 * `root` optionally pre-multiplies everything (used to preview a fix before writing it).
 */
export function primitiveBounds(g, root = identity()) {
  const scene = g.scenes[g.scene ?? 0];
  const prims = [];
  const visit = (ni, parent) => {
    const n = g.nodes[ni];
    const m = mul(parent, trs(n));
    if (n.mesh != null) {
      const mesh = g.meshes[n.mesh];
      // glTF spec (and three.js): a skinned mesh node's own transform is ignored; the joints place
      // it. In the rest pose joint world x inverse bind = identity, so its raw bounds are what renders.
      const mm = n.skin != null ? root : m;
      mesh.primitives.forEach((p, pi) => {
        const a = g.accessors[p.attributes?.POSITION];
        if (!a?.min || !a?.max) return;
        const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
        for (let i = 0; i < 8; i++) {
          const c = xform(mm, [i&1 ? a.max[0] : a.min[0], i&2 ? a.max[1] : a.min[1], i&4 ? a.max[2] : a.min[2]]);
          for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], c[k]); hi[k] = Math.max(hi[k], c[k]); }
        }
        prims.push({ mesh: mesh.name ?? `mesh${n.mesh}`, prim: pi, verts: a.count,
          material: g.materials?.[p.material]?.name ?? '', min: lo, max: hi });
      });
    }
    (n.children ?? []).forEach(c => visit(c, m));
  };
  (scene.nodes ?? []).forEach(n => visit(n, root));
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const p of prims) for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], p.min[k]); max[k] = Math.max(max[k], p.max[k]); }
  return { prims, min, max, size: max.map((v, k) => v - min[k]) };
}
