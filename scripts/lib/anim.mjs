// Animation helpers for the asset QA scripts.
//
// clipStats(): async; reads a GLB's clips straight from its JSON and binary chunks, no decoding, and
//   reports, per clip, whether anything actually moves. An exporter that loses the motion still
//   writes one 2-key track per bone: the file "has clips", but they only hold the rest pose.
// posedBounds(): poses a model at one moment of a clip and returns the skinned bounds of each
//   primitive plus the world position of every node. This matches what three.js renders. It needs
//   gltf-transform (and draco3dgltf for Draco meshes), so it is async and only used when needed.
import { mul, trs, identity, readGlb } from './glb.mjs';

const COMPONENTS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
const NORM = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 };
const ARRAY = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };

/** Bytes of a bufferView (meshopt-compressed views decoded) and their stride. */
function viewBytes(json, bin, i, cache) {
  if (cache.has(i)) return cache.get(i);
  const bv = json.bufferViews[i], mo = bv.extensions?.EXT_meshopt_compression;
  let r;
  if (mo) {
    if (!MeshoptDecoder) throw new Error('meshopt-compressed GLB: call animReady() first');
    const target = new Uint8Array(mo.count * mo.byteStride), off = mo.byteOffset ?? 0;
    MeshoptDecoder.decodeGltfBuffer(target, mo.count, mo.byteStride, bin.subarray(off, off + mo.byteLength), mo.mode, mo.filter ?? 'NONE');
    r = { bytes: target, stride: mo.byteStride };
  } else {
    const off = bv.byteOffset ?? 0;
    r = { bytes: bin.subarray(off, off + bv.byteLength), stride: bv.byteStride ?? 0 };
  }
  cache.set(i, r);
  return r;
}

let MeshoptDecoder = null;
/** Load the meshopt decoder (needed for EXT_meshopt_compression files). Safe to call repeatedly. */
export async function animReady() {
  if (MeshoptDecoder) return;
  ({ MeshoptDecoder } = await import('meshoptimizer'));
  await MeshoptDecoder.ready;
}

/** An accessor as a flat Float32Array (normalised ints decoded; no bufferView = zeros; no sparse). */
export function readAccessor(json, bin, index, cache = new Map()) {
  const a = json.accessors[index], n = COMPONENTS[a.type], count = a.count * n;
  if (a.bufferView === undefined) return new Float32Array(count);
  const { bytes, stride } = viewBytes(json, bin, a.bufferView, cache);
  const T = ARRAY[a.componentType], size = T.BYTES_PER_ELEMENT, step = stride && stride !== n * size ? stride : n * size;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), out = new Float32Array(count);
  const get = { 5120: 'getInt8', 5121: 'getUint8', 5122: 'getInt16', 5123: 'getUint16', 5125: 'getUint32', 5126: 'getFloat32' }[a.componentType];
  for (let e = 0; e < a.count; e++) {
    const base = (a.byteOffset ?? 0) + e * step;
    for (let c = 0; c < n; c++) {
      let v = view[get](base + c * size, true);
      if (a.normalized && NORM[a.componentType]) v = Math.max(v / NORM[a.componentType], -1);
      out[e * n + c] = v;
    }
  }
  return out;
}

/**
 * Per clip: { name, duration, channels, keys (max per channel), moving (channels whose value
 * changes), top: [[ "node.path", maxDelta ]...] }. A real clip always has moving > 0.
 */
export async function clipStats(fileOrGlb) {
  const { json, bin } = typeof fileOrGlb === 'string' ? readGlb(fileOrGlb) : fileOrGlb;
  if (json.extensionsUsed?.includes('EXT_meshopt_compression')) await animReady();
  const cache = new Map();
  return (json.animations ?? []).map(an => {
    let moving = 0, keys = 0, duration = 0; const top = [];
    for (const ch of an.channels) {
      const s = an.samplers[ch.sampler], input = json.accessors[s.input];
      keys = Math.max(keys, input.count); duration = Math.max(duration, input.max?.[0] ?? 0);
      const out = readAccessor(json, bin, s.output, cache), n = out.length / input.count;
      // CUBICSPLINE stores [inTangent, value, outTangent] per key: compare the values only.
      const cubic = s.interpolation === 'CUBICSPLINE', stepK = cubic ? 3 * n : n, off = cubic ? n : 0;
      let d = 0;
      for (let k = 1; k < input.count; k++) for (let c = 0; c < n; c++) d = Math.max(d, Math.abs(out[k * stepK + off + c] - out[off + c]));
      if (d > 1e-4) { moving++; top.push([`${json.nodes[ch.target.node]?.name}.${ch.target.path}`, d]); }
    }
    top.sort((a, b) => b[1] - a[1]);
    return { name: an.name, duration, channels: an.channels.length, keys, moving, top: top.slice(0, 3) };
  });
}

/** Value of one sampler at time t (STEP/LINEAR/CUBICSPLINE value; quaternions nlerped). */
function sample(times, out, n, interp, t, isQuat) {
  const cubic = interp === 'CUBICSPLINE', stepK = cubic ? 3 * n : n, off = cubic ? n : 0;
  const at = k => Array.from(out.subarray(k * stepK + off, k * stepK + off + n));
  if (t <= times[0]) return at(0);
  const last = times.length - 1;
  if (t >= times[last]) return at(last);
  let k = 0; while (times[k + 1] < t) k++;
  if (interp === 'STEP') return at(k);
  const u = (t - times[k]) / (times[k + 1] - times[k]), a = at(k), b = at(k + 1);
  if (isQuat && a.reduce((s, v, i) => s + v * b[i], 0) < 0) b.forEach((v, i) => b[i] = -v);
  const r = a.map((v, i) => v + (b[i] - v) * u);
  if (isQuat) { const l = Math.hypot(...r) || 1; return r.map(v => v / l); }
  return r;
}

/**
 * Pose `file` at `time` seconds of clip `clipName` and skin every primitive on the CPU.
 * Returns { prims: [{ mesh, material, verts, min, max }], nodeWorld: Map(name -> [x,y,z]) },
 * in the same shape as primitiveBounds() so validate-models.mjs can use either.
 * Per the glTF spec (and three.js), a skinned mesh node's own transform is ignored.
 */
export async function posedBounds(file, clipName, time = 0) {
  const { NodeIO } = await import('@gltf-transform/core');
  const { ALL_EXTENSIONS } = await import('@gltf-transform/extensions');
  const draco3d = (await import('draco3dgltf')).default;
  await animReady();
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ 'draco3d.decoder': await draco3d.createDecoderModule(), 'meshopt.decoder': MeshoptDecoder });
  const doc = await io.read(file), root = doc.getRoot();
  const nodes = root.listNodes();
  const local = new Map(nodes.map(n => [n, { translation: n.getTranslation(), rotation: n.getRotation(), scale: n.getScale() }]));
  const clip = root.listAnimations().find(a => a.getName() === clipName);
  for (const ch of clip?.listChannels() ?? []) {
    const node = ch.getTargetNode(), path = ch.getTargetPath(), s = ch.getSampler();
    if (!node || !local.has(node) || !['translation', 'rotation', 'scale'].includes(path)) continue;
    const input = s.getInput(), output = s.getOutput(), n = output.getElementSize();
    const times = Array.from({ length: input.getCount() }, (_, i) => input.getScalar(i));
    const out = new Float32Array(output.getCount() * n);
    for (let i = 0; i < output.getCount(); i++) out.set(output.getElement(i, []), i * n);
    local.get(node)[path] = sample(times, out, n, s.getInterpolation(), time, path === 'rotation');
  }
  const world = new Map();
  const visit = (node, parent) => { const m = mul(parent, trs(local.get(node))); world.set(node, m); node.listChildren().forEach(c => visit(c, m)); };
  const scene = root.getDefaultScene() ?? root.listScenes()[0];
  scene.listChildren().forEach(n => visit(n, identity()));

  const prims = [];
  for (const node of nodes) {
    const mesh = node.getMesh(); if (!mesh || !world.has(node)) continue;
    const skin = node.getSkin();
    let jointMats = null;
    if (skin) {
      const ibm = skin.getInverseBindMatrices();
      jointMats = skin.listJoints().map((j, i) => mul(world.get(j) ?? identity(), ibm ? ibm.getElement(i, []) : identity()));
    }
    for (const p of mesh.listPrimitives()) {
      const pos = p.getAttribute('POSITION'); if (!pos) continue;
      const J = p.getAttribute('JOINTS_0'), W = p.getAttribute('WEIGHTS_0');
      const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
      const v = [], jv = [], wv = [], m = world.get(node);
      for (let i = 0; i < pos.getCount(); i++) {
        pos.getElement(i, v);
        let x = 0, y = 0, z = 0;
        if (jointMats && J && W) {
          J.getElement(i, jv); W.getElement(i, wv);
          for (let k = 0; k < 4; k++) {
            const w = wv[k]; if (!w) continue;
            const M = jointMats[jv[k]];
            x += w * (M[0] * v[0] + M[4] * v[1] + M[8] * v[2] + M[12]);
            y += w * (M[1] * v[0] + M[5] * v[1] + M[9] * v[2] + M[13]);
            z += w * (M[2] * v[0] + M[6] * v[1] + M[10] * v[2] + M[14]);
          }
        } else {
          x = m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12];
          y = m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13];
          z = m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14];
        }
        if (x < lo[0]) lo[0] = x; if (y < lo[1]) lo[1] = y; if (z < lo[2]) lo[2] = z;
        if (x > hi[0]) hi[0] = x; if (y > hi[1]) hi[1] = y; if (z > hi[2]) hi[2] = z;
      }
      prims.push({ mesh: mesh.getName(), material: p.getMaterial()?.getName() ?? '', verts: pos.getCount(), min: lo, max: hi });
    }
  }
  const nodeWorld = new Map();
  for (const [node, m] of world) if (!nodeWorld.has(node.getName())) nodeWorld.set(node.getName(), [m[12], m[13], m[14]]);
  return { prims, nodeWorld };
}
