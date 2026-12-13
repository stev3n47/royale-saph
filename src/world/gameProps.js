// Plants and rocks for the game-style look, modelled in code: rounded broadleaf trees, pines in soft tiers,
// bushes, boulders and clumps of tall grass. Each is one vertex-coloured geometry with smooth normals, keyed
// like the Polyfork models (props.js PROP_MODELS), so the same instanced forest builder places them.
import { BufferAttribute, BufferGeometry, CylinderGeometry, Float32BufferAttribute, LatheGeometry, SphereGeometry, Vector2, Vector3 } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../core/rng.js';
import { PROP_MODELS } from './props.js';

const srgb = (h) => [1, 3, 5].map((i) => Math.pow(parseInt(h.slice(i, i + 2), 16) / 255, 2.2));
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

/** A smooth 3D value noise from a seed, for wobbling surfaces. */
function noise3(seed) {
  const rng = mulberry32(seed);
  const table = Float32Array.from({ length: 512 }, () => rng());
  const h = (x, y, z) => table[(Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) & 511];
  const ease = (t) => t * t * (3 - 2 * t);
  return (x, y, z) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const zi = Math.floor(z);
    const fx = ease(x - xi);
    const fy = ease(y - yi);
    const fz = ease(z - zi);
    const l = (a, b, t) => a + (b - a) * t;
    const c = (dy, dz) => l(h(xi, yi + dy, zi + dz), h(xi + 1, yi + dy, zi + dz), fx);
    return l(l(c(0, 0), c(1, 0), fy), l(c(0, 1), c(1, 1), fy), fz);
  };
}

/** Keeps position, normal and colour, the attributes every prop shares. */
function finish(geometry, colourAt) {
  geometry.deleteAttribute('uv');
  const p = geometry.attributes.position;
  const n = geometry.attributes.normal;
  const colours = new Float32Array(p.count * 3);
  const v = new Vector3();
  const normal = new Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    normal.fromBufferAttribute(n, i);
    colours.set(colourAt(v, normal), i * 3);
  }
  geometry.setAttribute('color', new Float32BufferAttribute(colours, 3));
  return geometry;
}

/**
 * A soft canopy: overlapping lumpy spheres whose normals lean out from the canopy's centre, so light falls
 * across the whole crown as one rounded shape instead of a cluster of balls.
 */
function canopy(blobs, centre, { seed, light, dark, wobble = 0.12 }) {
  const n = noise3(seed);
  const parts = blobs.map(([x, y, z, r], k) => {
    const g = new SphereGeometry(r, 18, 12);
    const p = g.attributes.position;
    const nr = g.attributes.normal;
    const v = new Vector3();
    const out = new Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      const bump = 1 + (n(v.x * 5 + k * 7, v.y * 5, v.z * 5) - 0.5) * wobble * 2;
      v.multiplyScalar(bump).add(new Vector3(x, y, z));
      p.setXYZ(i, v.x, v.y, v.z);
      out.copy(v).sub(centre).normalize();
      const own = new Vector3().fromBufferAttribute(nr, i);
      own.lerp(out, 0.65).normalize();
      nr.setXYZ(i, own.x, own.y, own.z);
    }
    return g;
  });
  const top = Math.max(...blobs.map(([, y, , r]) => y + r));
  const bottom = Math.min(...blobs.map(([, y, , r]) => y - r));
  const tone = noise3(seed + 1);
  return parts.map((g) =>
    finish(g, (v, normal) => {
      // Darker underneath and inside, sunlit on top, with patches of lighter leaves.
      const height = (v.y - bottom) / Math.max(1e-6, top - bottom);
      const up = normal.y * 0.5 + 0.5;
      const patch = tone(v.x * 3, v.y * 3, v.z * 3);
      return mix(dark, light, Math.min(1, height * 0.55 + up * 0.35 + patch * 0.25));
    }),
  );
}

function trunk(height, radius, { bark = srgb('#7a5535'), seed = 1 } = {}) {
  const g = new CylinderGeometry(radius * 0.7, radius, height, 10, 4);
  g.translate(0, height / 2, 0);
  // Flare the roots a little.
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    const k = 1 + Math.max(0, 0.25 - y) * 2.2;
    p.setXYZ(i, p.getX(i) * k, y, p.getZ(i) * k);
  }
  g.computeVertexNormals();
  const n = noise3(seed);
  return finish(g, (v) => bark.map((c) => c * (0.75 + n(v.x * 20, v.y * 6, v.z * 20) * 0.4)));
}

function merged(parts) {
  const g = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

/** Scales a geometry standing on y = 0 to `height`, or less if its footprint would pass `width`. */
function fit(geometry, height, width) {
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox;
  const scale = Math.min(height / (max.y - min.y), width / Math.max(max.x - min.x, max.z - min.z));
  geometry.translate(-(min.x + max.x) / 2, -min.y, -(min.z + max.z) / 2);
  geometry.scale(scale, scale, scale);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

function oak() {
  const leaves = { seed: 11, light: srgb('#8fd060'), dark: srgb('#2f6e2c') };
  const blobs = [
    [0, 1.3, 0, 0.55],
    [0.38, 1.12, 0.12, 0.4],
    [-0.36, 1.15, -0.08, 0.42],
    [0.05, 1.12, 0.38, 0.4],
    [-0.08, 1.1, -0.38, 0.38],
    [0.12, 1.62, -0.05, 0.36],
  ];
  return merged([trunk(1.05, 0.12, { seed: 3 }), ...canopy(blobs, new Vector3(0, 1.25, 0), leaves)]);
}

/** A pine in rounded tiers. */
function pine(tiers = 4, seed = 21) {
  const parts = [trunk(0.7, 0.1, { seed })];
  const dark = srgb('#1f5a3a');
  const light = srgb('#5fa35b');
  for (let t = 0; t < tiers; t++) {
    const k = 1 - t / tiers;
    const radius = 0.25 + k * 0.42;
    const base = 0.45 + t * 0.42;
    const h = 0.75;
    // A tier's profile: a soft lip at the bottom, curving in to a rounded point.
    const profile = [
      [0.001, base - 0.04],
      [radius * 0.85, base - 0.02],
      [radius, base + 0.05],
      [radius * 0.7, base + h * 0.4],
      [radius * 0.35, base + h * 0.75],
      [0.001, base + h],
    ].map(([x, y]) => new Vector2(x, y));
    const g = new LatheGeometry(profile, 14);
    const n = noise3(seed + t);
    parts.push(
      finish(g, (v, normal) => {
        const up = normal.y * 0.5 + 0.5;
        return mix(dark, light, Math.min(1, ((v.y - base) / h) * 0.45 + up * 0.35 + n(v.x * 4, v.y * 4, v.z * 4) * 0.2));
      }),
    );
  }
  return merged(parts);
}

function bush() {
  const leaves = { seed: 31, light: srgb('#86c95a'), dark: srgb('#2e6a2a'), wobble: 0.15 };
  const blobs = [
    [0, 0.42, 0, 0.42],
    [0.36, 0.3, 0.1, 0.32],
    [-0.34, 0.3, -0.06, 0.33],
    [0.05, 0.28, 0.34, 0.3],
  ];
  return merged(canopy(blobs, new Vector3(0, 0.3, 0), leaves));
}

function boulder() {
  const g = new SphereGeometry(0.5, 20, 14);
  const n = noise3(41);
  const p = g.attributes.position;
  const v = new Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const k = 1 + (n(v.x * 3, v.y * 3, v.z * 3) - 0.5) * 0.45;
    p.setXYZ(i, v.x * k * 1.15, Math.max(-0.1, v.y * k * 0.8), v.z * k);
  }
  g.computeVertexNormals();
  const moss = srgb('#5c9a44');
  const rock = srgb('#8f8c86');
  const tone = noise3(42);
  return merged([
    finish(g, (pos, normal) => {
      const grey = rock.map((c) => c * (0.8 + tone(pos.x * 6, pos.y * 6, pos.z * 6) * 0.35));
      return mix(grey, moss, Math.max(0, normal.y - 0.55) * 1.8 * (tone(pos.x * 4, 0, pos.z * 4) > 0.45 ? 1 : 0.3));
    }),
  ]);
}

/** Smooth stand-ins for every Polyfork model, sized as PROP_MODELS says. Built once and shared by matches. */
let cache = null;
export function gamePropGeometries() {
  if (cache) return cache;
  const build = { oak, pine: () => pine(4, 21), youngPine: () => pine(3, 25), bush, boulder };
  cache = Object.fromEntries(Object.entries(build).map(([name, make]) => [name, fit(make(), PROP_MODELS[name].height, PROP_MODELS[name].width)]));
  return cache;
}

/**
 * A clump of tall grass filling about one tile: tapering blades leaning out from the middle, dark at the
 * root and bright at the tip. Each blade is two-sided (both windings), with normals leaning up, so it is lit
 * alike from either side. The `y` of every vertex, 0 at the root, drives the wind sway.
 */
export function grassClumpGeometry({ blades = 16, seed = 7 } = {}) {
  const rng = mulberry32(seed);
  const root = srgb('#245a22');
  const tip = srgb('#7cc552');
  const position = [];
  const normal = [];
  const colour = [];
  const index = [];
  for (let b = 0; b < blades; b++) {
    const angle = rng() * Math.PI * 2;
    const dist = Math.sqrt(rng()) * 0.34;
    const x0 = Math.cos(angle) * dist;
    const z0 = Math.sin(angle) * dist;
    const height = 0.38 + rng() * 0.26;
    const width = 0.06 + rng() * 0.035;
    const lean = 0.12 + rng() * 0.18;
    const facing = angle + Math.PI / 2 + (rng() - 0.5) * 0.8;
    const fx = Math.cos(facing);
    const fz = Math.sin(facing);
    const ox = Math.cos(angle);
    const oz = Math.sin(angle);
    const shade = 0.85 + rng() * 0.3;
    const rows = 4;
    const base = position.length / 3;
    for (let r = 0; r <= rows; r++) {
      const t = r / rows;
      const w = (width / 2) * (1 - t) ** 0.8;
      const out = lean * t * t * height;
      const cx = x0 + ox * out;
      const cz = z0 + oz * out;
      const y = height * t;
      position.push(cx - fx * w, y, cz - fz * w, cx + fx * w, y, cz + fz * w);
      const n = new Vector3(ox * 0.35, 1, oz * 0.35).normalize();
      normal.push(n.x, n.y, n.z, n.x, n.y, n.z);
      const c = mix(root, tip, Math.pow(t, 0.8)).map((v) => v * shade);
      colour.push(...c, ...c);
    }
    for (let r = 0; r < rows; r++) {
      const a = base + r * 2;
      index.push(a, a + 1, a + 3, a, a + 3, a + 2); // front
      index.push(a, a + 3, a + 1, a, a + 2, a + 3); // back
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(position, 3));
  g.setAttribute('normal', new Float32BufferAttribute(normal, 3));
  g.setAttribute('color', new Float32BufferAttribute(colour, 3));
  g.setIndex(new BufferAttribute(new Uint16Array(index), 1));
  g.computeBoundingSphere();
  return g;
}
