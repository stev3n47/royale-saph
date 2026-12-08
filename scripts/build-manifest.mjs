// Builds public/assets/manifest.json — the contract between this repo and game code.
// Run: node scripts/build-manifest.mjs
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PUB = join(ROOT, 'public', 'assets');
const OUT = join(PUB, 'manifest.json');

// --- minimal mat4 ---
const I = () => [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1];
function mul(a, b) { // a*b column-major
  const o = new Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    let s = 0;
    for (let k = 0; k < 4; k++) s += a[k*4+r] * b[c*4+k];
    o[c*4+r] = s;
  }
  return o;
}
function trs(n) {
  if (n.matrix) return n.matrix;
  const [tx,ty,tz] = n.translation ?? [0,0,0];
  const [qx,qy,qz,qw] = n.rotation ?? [0,0,0,1];
  const [sx,sy,sz] = n.scale ?? [1,1,1];
  const x2=qx+qx, y2=qy+qy, z2=qz+qz;
  const xx=qx*x2, xy=qx*y2, xz=qx*z2, yy=qy*y2, yz=qy*z2, zz=qz*z2, wx=qw*x2, wy=qw*y2, wz=qw*z2;
  return [
    (1-(yy+zz))*sx, (xy+wz)*sx, (xz-wy)*sx, 0,
    (xy-wz)*sy, (1-(xx+zz))*sy, (yz+wx)*sy, 0,
    (xz+wy)*sz, (yz-wx)*sz, (1-(xx+yy))*sz, 0,
    tx, ty, tz, 1];
}
const xform = (m, [x,y,z]) => [
  m[0]*x+m[4]*y+m[8]*z+m[12], m[1]*x+m[5]*y+m[9]*z+m[13], m[2]*x+m[6]*y+m[10]*z+m[14]];

function gltfJson(file) {
  const b = readFileSync(file);
  const len = b.readUInt32LE(12);
  return JSON.parse(b.subarray(20, 20+len).toString('utf8'));
}

function bounds(g) {
  const scene = g.scenes[g.scene ?? 0];
  let lo = [1e30,1e30,1e30], hi = [-1e30,-1e30,-1e30];
  const visit = (ni, parent) => {
    const n = g.nodes[ni];
    const m = mul(parent, trs(n));
    if (n.mesh != null) {
      for (const p of g.meshes[n.mesh].primitives) {
        const a = g.accessors?.[p.attributes?.POSITION];
        if (!a?.min || !a?.max) continue;
        for (let i = 0; i < 8; i++) {
          const c = xform(m, [a.min[0]*(i&1?0:1)+a.max[0]*(i&1?1:0),
                              a.min[1]*(i&2?0:1)+a.max[1]*(i&2?1:0),
                              a.min[2]*(i&4?0:1)+a.max[2]*(i&4?1:0)]);
          for (let k = 0; k < 3; k++) { lo[k]=Math.min(lo[k],c[k]); hi[k]=Math.max(hi[k],c[k]); }
        }
      }
    }
    (n.children ?? []).forEach(c => visit(c, m));
  };
  (scene.nodes ?? []).forEach(n => visit(n, I()));
  if (lo[0] > hi[0]) return null;
  const r = v => Math.round(v * 1000) / 1000;
  return { width: r(hi[0]-lo[0]), height: r(hi[1]-lo[1]), depth: r(hi[2]-lo[2]),
           min: lo.map(r), max: hi.map(r) };
}

const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap(e =>
  e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]);

const manifest = { generated: new Date().toISOString(), categories: {}, cdn: {
  cries: "https://raw.githubusercontent.com/PokeAPI/cries/main/cries/pokemon/latest/{id}.ogg  (id = national dex number, e.g. 25 for pikachu)",
  itemIcons: "https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/items/{name}.png  (e.g. potion, rare-candy)",
  notes: "Fetch-and-cache at runtime; not bundled."
}};

const CATMAP = [
  ['pokemon',   'models/pokemon'],
  ['trainers',  'models/trainers'],
  ['pokeballs', 'models/pokeballs'],
  ['world',     'models/world'],
  ['vfx',       'vfx'],
  ['music',     'audio/music'],
  ['sfx',       'audio/sfx'],
];

for (const [cat, sub] of CATMAP) {
  const dir = join(PUB, sub);
  const entries = [];
  for (const f of walk(dir)) {
    const rel = '/' + relative(PUB, f).replaceAll('\\', '/');
    const kb = Math.max(1, Math.round(statSync(f).size / 1024));
    const e = { path: rel, fileSizeKB: kb };
    if (f.endsWith('.glb')) {
      const g = gltfJson(f);
      e.animations = (g.animations ?? []).map(a => a.name ?? 'unnamed');
      e.bounds = bounds(g);
    }
    if (f.endsWith('.png') && cat === 'vfx') e.kind = 'spritesheet';
    entries.push(e);
  }
  entries.sort((a, b) => a.path.localeCompare(b.path));
  manifest.categories[cat] = entries;
}

writeFileSync(OUT, JSON.stringify(manifest, null, 2));
const counts = Object.fromEntries(Object.entries(manifest.categories).map(([k,v]) => [k, v.length]));
console.log('manifest.json written:', counts);
