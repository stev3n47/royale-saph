// Renders contact sheets of the GLB models in headless Chromium so broken assets are visible
// at a glance. Tiles are tagged with scripts/validate-models.mjs results (Pokémon only).
//
//   node scripts/audit-models.mjs                       # pokemon -> audit-out/pokemon.png
//   node scripts/audit-models.mjs world trainers         # other categories from manifest.json
//   node scripts/audit-models.mjs pokemon --only pikachu,raichu --pairs   # front + side views
//   node scripts/audit-models.mjs pokemon --only charizard --anim walk --frames 4   # clip frames
//   node scripts/audit-models.mjs pokemon --only charizard --anim all --at 0.5      # every clip
//     --anim <action|all>  pose each model with that clip (action names, docs/ANIMATION_PLAN.md)
//     --at <0..1>          where in the clip (fraction of its duration; default 0)
//     --frames <n>         n tiles per clip at 0, 1/n, 2/n ... (overrides --at)
//     --bones              draw the skeleton on top (SkeletonHelper)
//     --rest               show the rest (bind) pose. Default: models with an "idle" clip are
//                          shown at idle frame 0, the pose the game shows (as validate-models does)
//   Each tile prints the skinned body bounds (lowest y, height) to the console as well.
//
// Needs Playwright + Chromium once:  npm i -D playwright && npx playwright install chromium
// (or set AUDIT_CHROMIUM to an installed Chromium/Chrome executable)
// (Output folder audit-out/ is gitignored.) Uses software WebGL (SwiftShader) for stable results.
import http from 'node:http';
import { readFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PUB = join(ROOT, 'public');
const OUT = join(ROOT, 'audit-out');
const args = process.argv.slice(2);
const flag = n => args.includes(n);
const opt = n => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
const VALUED = ['--only', '--anim', '--at', '--frames'];
const cats = args.filter((a, i) => !a.startsWith('--') && !VALUED.includes(args[i - 1]));
const only = opt('--only')?.split(',');
const pairs = flag('--pairs');
const anim = opt('--anim'), at = Number(opt('--at') ?? 0), frames = Number(opt('--frames') ?? 0), bones = flag('--bones'), rest = flag('--rest');

let chromium;
try { ({ chromium } = createRequire(import.meta.url)('playwright')); }
catch { console.error('Playwright not found. Run: npm i -D playwright && npx playwright install chromium'); process.exit(1); }

const manifest = JSON.parse(readFileSync(join(PUB, 'assets/manifest.json'), 'utf8'));
let tags = {};
try {
  const rep = JSON.parse(execFileSync(process.execPath, [join(ROOT, 'scripts/validate-models.mjs'), '--json'], { encoding: 'utf8' }));
  for (const r of rep) {
    const lv = r.issues.some(i => i.level === 'ERROR') ? 'ERROR' : r.issues.some(i => i.level === 'WARN') ? 'WARN' : '';
    if (lv) tags[r.name] = { level: lv, codes: [...new Set(r.issues.filter(i => i.level !== 'INFO').map(i => i.code))].join(' ') };
  }
} catch { /* validator errors exit 1 but still print JSON; ignore if unavailable */ }

// Clip names straight from the GLB's JSON chunk (no decoding needed).
function clipNames(path) {
  const b = readFileSync(join(PUB, 'assets', path)), len = b.readUInt32LE(12);
  return (JSON.parse(b.subarray(20, 20 + len).toString('utf8')).animations ?? []).map(a => a.name);
}

const PAGE = `<!doctype html><html><head><meta charset="utf-8"><style>
body{margin:0;background:#2b2f36;font:11px sans-serif;color:#fff}#wrap{position:relative}
.lbl{position:absolute;text-align:center;text-shadow:0 0 3px #000}.t{display:inline-block;padding:0 3px;border-radius:3px;margin-left:3px;font-weight:bold}
.ERROR{background:#c0392b}.WARN{background:#c98a00}</style>
<script type="importmap">{"imports":{"three":"/three/build/three.module.js","three/addons/":"/three/examples/jsm/"}}</script></head>
<body><div id="hdr" style="padding:6px 10px;font-size:13px"></div><div id="wrap"></div><script type="module">
import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {DRACOLoader} from 'three/addons/loaders/DRACOLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
const job = await (await fetch('/job.json')).json();
document.getElementById('hdr').textContent = job.title;
const T = job.tile, COLS = job.cols, items = job.items, rows = Math.ceil(items.length / COLS);
const r = new THREE.WebGLRenderer({antialias:true, preserveDrawingBuffer:true}); r.setSize(COLS*T, rows*T); r.setScissorTest(true); r.setClearColor(0x2b2f36);
document.getElementById('wrap').appendChild(r.domElement);
const gl = new GLTFLoader().setDRACOLoader(new DRACOLoader().setDecoderPath('/draco/gltf/'));
const cache = {};
for (let i = 0; i < items.length; i++) {
  const it = items[i]; const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 2.2)); const d = new THREE.DirectionalLight(0xffffff, 1.5); d.position.set(2,4,3); scene.add(d);
  let note = '';
  try {
    if (!cache[it.path]) {
      // Mark move props (scenes[0].extras.props, see docs/ASSET_FIXES.md) so they render hidden, as in the game.
      const gltf = await gl.loadAsync('/assets' + it.path), J = gltf.parser.json;
      const props = new Set(J.scenes?.[J.scene ?? 0]?.extras?.props ?? []);
      gltf.scene.traverse(o => { const a = gltf.parser.associations.get(o); if (o.isMesh && a?.meshes != null && props.has(J.meshes[a.meshes].name)) o.userData.prop = true; });
      cache[it.path] = gltf;
    }
    // SkeletonUtils.clone rebinds skinned meshes to the cloned bones (plain clone() keeps the originals).
    const obj = SkeletonUtils.clone(cache[it.path].scene); scene.add(obj);
    obj.traverse(o => { if (o.userData.prop) o.visible = false; });
    let clipNote = '';
    if (it.anim) {
      const clip = THREE.AnimationClip.findByName(cache[it.path].animations, it.anim);
      if (!clip) { clipNote = ' · no "' + it.anim + '"'; it.tag = {level: 'WARN', codes: 'no-clip'}; }
      else {
        const mixer = new THREE.AnimationMixer(obj); mixer.clipAction(clip).play();
        mixer.setTime(Math.min(it.at, 0.9999) * clip.duration);
        clipNote = ' · ' + clip.duration.toFixed(2) + 's';
      }
    }
    // Mount markers: magenta = saddle (rider's hips), cyan = carry (talons).
    for (const [n, col] of [['saddle', 0xff33cc], ['carry', 0x33ddff]]) {
      const m = obj.getObjectByName(n); if (!m) continue;
      const dot = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), new THREE.MeshBasicMaterial({color: col, depthTest: false}));
      dot.renderOrder = 999; dot.userData.marker = true; m.add(dot);
    }
    obj.updateMatrixWorld(true);
    // Skinned meshes: bounds of the posed vertices (computeBoundingBox applies the bones).
    obj.traverse(o => { if (o.isSkinnedMesh) o.computeBoundingBox(); });
    const box = new THREE.Box3(); obj.traverseVisible(o => { if (o.isMesh && !o.userData.marker) box.expandByObject(o); });
    if (job.bones) { const h = new THREE.SkeletonHelper(obj); h.material.depthTest = false; h.renderOrder = 998; scene.add(h); }
    const s = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
    obj.traverse(o => { if (o.userData.marker) { o.scale.setScalar(Math.max(s.x, s.y, s.z) * 0.035); o.scale.divide(o.parent.getWorldScale(new THREE.Vector3())); } });
    const rad = Math.max(s.x, s.y, s.z) * 0.75 + 0.05, k = Math.max(rad, 0.4);
    const grid = new THREE.GridHelper(4, 8, 0x556070, 0x3a404a); grid.scale.setScalar(k); scene.add(grid);
    scene.add(new THREE.ArrowHelper(new THREE.Vector3(0,0,1), new THREE.Vector3(0,0.01,0), k, 0x44ff44)); // green = +Z (front)
    const cam = new THREE.PerspectiveCamera(35, 1, 0.01, 500);
    if (it.view === 'side') cam.position.set(c.x + rad*2.9, c.y + rad*0.6, c.z);
    else if (it.view === 'front') cam.position.set(c.x, c.y + rad*0.6, c.z + rad*2.9);
    else cam.position.set(c.x + rad*1.6, c.y + rad*1.2, c.z + rad*2.4);
    cam.lookAt(c);
    const x = (i % COLS) * T, y = (rows - 1 - Math.floor(i / COLS)) * T;
    r.setViewport(x, y, T, T); r.setScissor(x, y, T, T); r.render(scene, cam);
    note = s.x.toFixed(2) + '×' + s.y.toFixed(2) + '×' + s.z.toFixed(2) + ' y0=' + box.min.y.toFixed(2) + clipNote;
    console.log('BOUNDS ' + JSON.stringify({name: it.label, anim: it.anim ?? 'rest', at: it.at ?? 0, minY: +box.min.y.toFixed(3), size: [s.x, s.y, s.z].map(v => +v.toFixed(3)), center: [c.x, c.z].map(v => +v.toFixed(3))}));
  } catch (e) { note = 'LOAD ERROR'; it.tag = {level:'ERROR', codes:'load'}; }
  const l = document.createElement('div'); l.className = 'lbl';
  Object.assign(l.style, {left: (i % COLS) * T + 'px', top: Math.floor(i / COLS) * T + 2 + 'px', width: T + 'px'});
  l.innerHTML = it.label + (it.anim ? ' ' + it.anim + '@' + (+it.at).toFixed(2) : '') + (it.view ? ' (' + it.view + ')' : '') + (it.tag ? '<span class="t ' + it.tag.level + '" title="' + it.tag.codes + '">' + it.tag.codes + '</span>' : '') + '<br><span style="opacity:.7">' + note + '</span>';
  document.getElementById('wrap').appendChild(l);
}
document.title = 'DONE';
</script></body></html>`;

const MIME = { '.js': 'text/javascript', '.json': 'application/json', '.wasm': 'application/wasm', '.html': 'text/html' };
let job = null;
const server = http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  if (url === '/') { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end(PAGE); }
  if (url === '/job.json') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify(job)); }
  const file = url.startsWith('/three/') ? join(ROOT, 'node_modules/three', url.slice(7)) : join(PUB, url);
  if (!file.startsWith(ROOT) || !existsSync(file)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': MIME[extname(file)] ?? 'application/octet-stream' }); res.end(readFileSync(file));
});
await new Promise(ok => server.listen(0, ok));
const port = server.address().port;
mkdirSync(OUT, { recursive: true });
// AUDIT_CHROMIUM=/path/to/chrome uses an existing Chromium when Playwright's own build isn't installed.
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'], executablePath: process.env.AUDIT_CHROMIUM || undefined });

for (const cat of cats.length ? cats : ['pokemon']) {
  const entries = (manifest.categories[cat] ?? []).filter(e => e.path.endsWith('.glb'));
  if (!entries.length) { console.warn(`no GLBs in category "${cat}"`); continue; }
  const items = [];
  for (const e of entries) {
    const name = e.path.split('/').pop().replace(/\.glb$/, '');
    if (only && !only.includes(name)) continue;
    const base = { path: e.path, label: name, tag: cat === 'pokemon' ? tags[name] : undefined };
    const poses = [];
    if (!anim) poses.push(!rest && clipNames(e.path).includes('idle') ? { anim: 'idle', at: 0 } : {});
    else {
      const names = anim === 'all' ? clipNames(e.path) : [anim];
      const ats = frames > 0 ? [...Array(frames).keys()].map(k => k / frames) : [at];
      for (const a of names) for (const t of ats) poses.push({ anim: a, at: t });
    }
    for (const p of poses) {
      if (pairs) items.push({ ...base, ...p, view: 'front' }, { ...base, ...p, view: 'side' }); else items.push({ ...base, ...p });
    }
  }
  const cols = pairs ? 8 : 12, tile = pairs ? 220 : 160;
  job = { title: `${cat}: ${items.length} tiles, ${new Date().toISOString().slice(0, 10)}. Green arrow = +Z (front). Tags from validate-models.mjs.${anim ? ' Pose: ' + anim + (frames ? ' x' + frames : ' @' + at) + '.' : ''}`, items, cols, tile, bones };
  const page = await browser.newPage({ viewport: { width: cols * tile, height: 800 }, deviceScaleFactor: flag('--hidpi') ? 2 : 1 });
  page.on('pageerror', e => console.error('page error:', e.message));
  page.on('console', m => { if (m.text().startsWith('BOUNDS ')) console.log(m.text()); });
  await page.goto(`http://localhost:${port}/`);
  await page.waitForFunction(() => document.title === 'DONE', null, { timeout: 600_000 });
  const out = join(OUT, `${cat}${only ? '-subset' : ''}${pairs ? '-pairs' : ''}${anim ? '-' + anim + (frames ? 'x' + frames : '') : ''}.png`);
  await page.screenshot({ path: out, fullPage: true });
  await page.close();
  console.log('wrote', out);
}
await browser.close();
server.close();
