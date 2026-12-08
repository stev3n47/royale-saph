// Renders contact sheets of the GLB models in headless Chromium so broken assets are visible
// at a glance. Tiles are tagged with scripts/validate-models.mjs results (Pokémon only).
//
//   node scripts/audit-models.mjs                       # pokemon -> audit-out/pokemon.png
//   node scripts/audit-models.mjs world trainers         # other categories from manifest.json
//   node scripts/audit-models.mjs pokemon --only pikachu,raichu --pairs   # front + side views
//
// Needs Playwright + Chromium once:  npm i -D playwright && npx playwright install chromium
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
const cats = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--only');
const only = opt('--only')?.split(',');
const pairs = flag('--pairs');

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

const PAGE = `<!doctype html><html><head><meta charset="utf-8"><style>
body{margin:0;background:#2b2f36;font:11px sans-serif;color:#fff}#wrap{position:relative}
.lbl{position:absolute;text-align:center;text-shadow:0 0 3px #000}.t{display:inline-block;padding:0 3px;border-radius:3px;margin-left:3px;font-weight:bold}
.ERROR{background:#c0392b}.WARN{background:#c98a00}</style>
<script type="importmap">{"imports":{"three":"/three/build/three.module.js","three/addons/":"/three/examples/jsm/"}}</script></head>
<body><div id="hdr" style="padding:6px 10px;font-size:13px"></div><div id="wrap"></div><script type="module">
import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {DRACOLoader} from 'three/addons/loaders/DRACOLoader.js';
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
    const obj = cache[it.path].scene.clone(); scene.add(obj);
    obj.traverse(o => { if (o.userData.prop) o.visible = false; });
    // Mount markers: magenta = saddle (rider's hips), cyan = carry (talons).
    for (const [n, col] of [['saddle', 0xff33cc], ['carry', 0x33ddff]]) {
      const m = obj.getObjectByName(n); if (!m) continue;
      const dot = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), new THREE.MeshBasicMaterial({color: col, depthTest: false}));
      dot.renderOrder = 999; dot.userData.marker = true; m.add(dot);
    }
    obj.updateMatrixWorld(true);
    const box = new THREE.Box3(); obj.traverseVisible(o => { if (o.isMesh && !o.userData.marker) box.expandByObject(o); });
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
    note = s.x.toFixed(1) + '×' + s.y.toFixed(1) + '×' + s.z.toFixed(1);
  } catch (e) { note = 'LOAD ERROR'; it.tag = {level:'ERROR', codes:'load'}; }
  const l = document.createElement('div'); l.className = 'lbl';
  Object.assign(l.style, {left: (i % COLS) * T + 'px', top: Math.floor(i / COLS) * T + 2 + 'px', width: T + 'px'});
  l.innerHTML = it.label + (it.view ? ' (' + it.view + ')' : '') + (it.tag ? '<span class="t ' + it.tag.level + '" title="' + it.tag.codes + '">' + it.tag.codes + '</span>' : '') + '<br><span style="opacity:.7">' + note + '</span>';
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
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });

for (const cat of cats.length ? cats : ['pokemon']) {
  const entries = (manifest.categories[cat] ?? []).filter(e => e.path.endsWith('.glb'));
  if (!entries.length) { console.warn(`no GLBs in category "${cat}"`); continue; }
  const items = [];
  for (const e of entries) {
    const name = e.path.split('/').pop().replace(/\.glb$/, '');
    if (only && !only.includes(name)) continue;
    const base = { path: e.path, label: name, tag: cat === 'pokemon' ? tags[name] : undefined };
    if (pairs) items.push({ ...base, view: 'front' }, { ...base, view: 'side' }); else items.push(base);
  }
  const cols = pairs ? 8 : 12, tile = pairs ? 220 : 160;
  job = { title: `${cat}: ${items.length} tiles, ${new Date().toISOString().slice(0, 10)}. Green arrow = +Z (front). Tags from validate-models.mjs.`, items, cols, tile };
  const page = await browser.newPage({ viewport: { width: cols * tile, height: 800 }, deviceScaleFactor: flag('--hidpi') ? 2 : 1 });
  page.on('pageerror', e => console.error('page error:', e.message));
  await page.goto(`http://localhost:${port}/`);
  await page.waitForFunction(() => document.title === 'DONE', null, { timeout: 600_000 });
  const out = join(OUT, `${cat}${only ? '-subset' : ''}${pairs ? '-pairs' : ''}.png`);
  await page.screenshot({ path: out, fullPage: true });
  await page.close();
  console.log('wrote', out);
}
await browser.close();
server.close();
