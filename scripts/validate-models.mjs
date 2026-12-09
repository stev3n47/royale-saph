// Sanity checks for the Pokémon GLBs, computed from the glTF JSON only (no rendering).
// Catches most of the failure modes found in the Dec 2026 audits: models lying down / standing
// on end, parts collapsed to a point or line, flattened slivers, stray geometry that shrinks the
// model when it is normalized to Pokédex height, origins away from the hips, move props left
// visible, feet off the ground in the rest pose, material/vertex-colour contract breaks, and
// missing mount data (saddle/carry markers, rig-map bones), and clips that hold no motion.
// Models with a moving `idle` clip are measured posed at idle frame 0 (what the game shows),
// the rest on their rest pose. It does NOT catch missing geometry (Absol), wrong textures or a
// wrong-looking pose: the render audit does (npm run assets:audit -- --anim idle).
//
//   node scripts/validate-models.mjs            # all of public/assets/models/pokemon
//   node scripts/validate-models.mjs pikachu raichu
//   node scripts/validate-models.mjs --json > report.json
//
// Exit code 1 if any ERROR. WARN lines are worth a look in the render audit
// (node scripts/audit-models.mjs) but are not failures on their own.
// This is a heuristic gate, not a proof: always eyeball the contact sheet too.
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readGlb, primitiveBounds, isEffectName, isFireName, mul, trs, identity, worldMatrices } from './lib/glb.mjs';
import { clipStats, posedBounds } from './lib/anim.mjs';

const DIR = fileURLToPath(new URL('../public/assets/models/pokemon/', import.meta.url));
const args = process.argv.slice(2);
const asJson = args.includes('--json');
const only = args.filter(a => !a.startsWith('--'));

// Species whose Pokédex "height" is really body length (serpents, fish): they lie along Z.
const LONG_BODIED = new Set(['dratini', 'dragonair', 'milotic', 'rayquaza', 'gyarados', 'feebas', 'magikarp']);
// Mesh names of move props ("tuta" is Japanese for vine). Not "feeler": that is real anatomy on some species.
const PROP_RE = /vine|tuta|whip|arrow|jet/i;
// Mount markers required per species (docs/ASSET_FIXES.md 5b) and the procedural-animation rig map.
const MARKERS = Object.fromEntries([
  ...['charizard', 'dragonite', 'togekiss', 'articuno', 'zapdos', 'moltres', 'lugia', 'rayquaza',
      'pidgeot', 'salamence', 'altaria', 'noivern', 'talonflame'].map(s => [s, ['saddle']]),
  ['corviknight', ['saddle', 'carry']], ['pidgeotto', ['carry']],
]);
const RIG_FILE = fileURLToPath(new URL('../public/assets/rig-map.json', import.meta.url));
const RIG = Object.fromEntries(Object.entries(existsSync(RIG_FILE) ? JSON.parse(readFileSync(RIG_FILE, 'utf8')) : {}).filter(([k]) => !k.startsWith('_')));

/** Union bounds of a set of primitiveBounds() records. */
function boundsOf(prims) {
  const min = [0, 1, 2].map(k => Math.min(...prims.map(p => p.min[k]))), max = [0, 1, 2].map(k => Math.max(...prims.map(p => p.max[k])));
  return { prims, min, max, size: max.map((v, k) => v - min[k]) };
}

/** World position of the first hips-like joint (waist/hips/pelvis) in the rest pose, or null. */
function hipsWorld(g) {
  const joints = new Set(g.skins?.flatMap(s => s.joints) ?? []);
  const isHips = n => /^(waist|hips?|pelvis)(_\d+)?$/i.test(n ?? '');
  let found = null;
  const visit = (ni, parent) => {
    if (found) return;
    const m = mul(parent, trs(g.nodes[ni]));
    if (joints.has(ni) && isHips(g.nodes[ni].name)) { found = [m[12], m[13], m[14]]; return; }
    (g.nodes[ni].children ?? []).forEach(c => visit(c, m));
  };
  (g.scenes[g.scene ?? 0].nodes ?? []).forEach(n => visit(n, identity()));
  return found;
}

const report = [];
for (const f of readdirSync(DIR).filter(f => f.endsWith('.glb')).sort()) {
  const name = f.replace(/\.glb$/, '');
  if (only.length && !only.includes(name)) continue;
  const glb = readGlb(join(DIR, f)), g = glb.json;
  const issues = [];
  const add = (level, code, msg) => issues.push({ level, code, msg });

  // 0. Clips must move. A broken export still writes a 2-key track per bone, so the file "has"
  //    clips that only hold the rest pose (all 15 pilot clips and every bonus clip, Dec 2026).
  const clips = g.animations?.length ? await clipStats(glb) : [];
  const still = clips.filter(c => !c.moving);
  if (still.length) add('ERROR', 'static-clips', `${still.length} of ${clips.length} clips hold no motion (${still.slice(0, 6).map(c => c.name).join(', ')}${still.length > 6 ? ', ...' : ''}): the export lost the keyframes (npm run assets:clips)`);
  // With a moving idle, measure the pose the game shows (idle frame 0), not the bind pose.
  const idle = clips.find(c => c.name === 'idle' && c.moving);
  const posed = idle ? await posedBounds(join(DIR, f), 'idle', 0) : null;
  const pose = posed ? 'idle pose' : 'rest pose';
  const all = posed ? { prims: posed.prims } : primitiveBounds(g);
  // Measure the BODY: effects and listed move props may dip below the floor or stick out by design
  // (contract items 2, 3 and 8 in docs/ASSET_FIXES.md).
  const listed = new Set(g.scenes?.[g.scene ?? 0]?.extras?.props ?? []);
  const bodyPrims = all.prims.filter(p => !listed.has(p.mesh) && !isEffectName(`${p.mesh} ${p.material}`));
  const b = bodyPrims.length ? boundsOf(bodyPrims) : all;
  const [w, h, d] = b.size;

  // 1. Parts collapsed to a point/line (bad bind pose -> all verts on one bone).
  for (const p of b.prims) {
    const ext = p.max.map((v, k) => v - p.min[k]);
    const tiny = ext.filter(e => e < 0.004 * h).length;
    if (p.verts > 12 && tiny >= 2) add('ERROR', 'collapsed-part', `${p.mesh} (${p.material}) is collapsed to a ${tiny === 3 ? 'point' : 'line'}`);
  }

  // 2. Whole model flattened to a sliver.
  const minAxis = Math.min(w, h, d), maxAxis = Math.max(w, h, d);
  if (minAxis / maxAxis < 0.05) add('ERROR', 'sliver', `model is a flat sliver (${w.toFixed(2)}×${h.toFixed(2)}×${d.toFixed(2)})`);

  // 3. Orientation: standing on end / lying down.
  const footprint = Math.max(w, d);
  if (LONG_BODIED.has(name)) {
    if (h > 1.5 * d) add('ERROR', 'on-end', `long-bodied species is standing on end (h ${h.toFixed(2)} > depth ${d.toFixed(2)}); should lie along +Z`);
  } else if (footprint / h < 0.3) {
    add('WARN', 'tall-thin', `very tall and thin (footprint/height ${(footprint / h).toFixed(2)}): standing on end or collapsed?`);
  }

  // 4. Stray geometry: footprint far larger than height usually means a detached/exploded part.
  if (!LONG_BODIED.has(name) && footprint / h > 3.5) add('WARN', 'wide-footprint', `footprint ${footprint.toFixed(2)} is ${(footprint / h).toFixed(1)}× the height: stray or exploded geometry?`);

  // 4b. Origin: the turning pivot and collision centre must sit under the hips/waist bone (contract
  //     item 2), not at the middle of a box stretched by a straight tail or a move prop. Without a
  //     recognisable hips bone, fall back to the centre of the body-named meshes. SV mesh names are
  //     "<id>_<part>_mesh_shape_<material>": test the part, since a tail mesh can carry a body_b
  //     material suffix (raichu).
  const hips = posed ? [...posed.nodeWorld].find(([n]) => /^(waist|hips?|pelvis)(_\d+)?$/i.test(n))?.[1] ?? null : hipsWorld(g);
  if (hips) {
    const off = Math.hypot(hips[0], hips[2]);
    if (off > Math.max(0.05, 0.1 * Math.max(w, d))) add('WARN', 'off-centre', `origin is ${off.toFixed(2)} m from the hips bone: should sit under it`);
  } else {
    const part = m => m.replace(/^pm\d+_\d+_\d+_/, '').split('_mesh')[0];
    const body = bodyPrims.filter(p => /body/i.test(part(p.mesh)));
    if (body.length) {
      const lo = [0, 2].map(k => Math.min(...body.map(p => p.min[k]))), hi = [0, 2].map(k => Math.max(...body.map(p => p.max[k])));
      const off = Math.hypot((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2), span = Math.max(hi[0] - lo[0], hi[1] - lo[1]);
      if (off > 0.25 * span && off > 0.05) add('WARN', 'off-centre', `no hips bone; body centre is ${off.toFixed(2)} m from the origin (${Math.round(off / span * 100)}% of its footprint)`);
    }
  }

  // 4c. Move props (Vine Whip vines, Spirit Shackle arrows): hidden by the source game's animations,
  //     so in a rest-pose export they stick out and skew height/centring. Listed in scene extras
  //     "props" once the pipeline excludes them from bounds (docs/ASSET_FIXES.md, Task 4).
  const props = [...new Set(all.prims.map(p => p.mesh).filter(m => PROP_RE.test(m) && !listed.has(m)))];
  if (props.length) add('WARN', 'move-prop', `${props.join(', ')}: move prop? list it in scene extras "props" and exclude it from bounds`);

  // 4d. Material/vertex contract (fixed losslessly by npm run assets:fix).
  for (const m of g.materials ?? []) {
    const metal = m.pbrMetallicRoughness?.metallicFactor ?? 1;
    if (metal > 0) add('ERROR', 'metallic', `material ${m.name} has metallicFactor ${+metal.toFixed(2)}: renders near-black (npm run assets:fix)`);
    if (m.alphaMode === 'BLEND' && !isEffectName(m.name)) add('ERROR', 'blend-body', `material ${m.name} is BLEND but not an effect: body alpha is not transparency (npm run assets:fix)`);
  }
  const tinted = [...new Set(g.meshes.flatMap(m => m.primitives.filter(p => p.attributes.COLOR_0 !== undefined).map(p => g.materials?.[p.material]?.name ?? '')))].filter(n => !isFireName(n));
  if (tinted.length) add('ERROR', 'vertex-colors', `COLOR_0 on ${tinted.join(', ')}: masks that tint the model (npm run assets:fix)`);

  // 5. Eyes (SV models ship a separate eye mesh): should be in the upper half, toward +Z.
  const eyes = b.prims.filter(p => /eye/i.test(p.mesh + ' ' + p.material));
  if (eyes.length) {
    const ec = [0, 1, 2].map(k => eyes.reduce((s, p) => s + (p.min[k] + p.max[k]) / 2, 0) / eyes.length);
    const ry = (ec[1] - b.min[1]) / (h || 1), rz = (ec[2] - b.min[2]) / (d || 1);
    if (ry < 0.3 && !LONG_BODIED.has(name)) add('WARN', 'eyes-low', `eyes at ${(ry * 100).toFixed(0)}% of height: lying down or face-down?`);
    if (rz < 0.3) add('WARN', 'eyes-back', `eyes at ${(rz * 100).toFixed(0)}% of depth: facing -Z (backwards) or broken?`);
  }

  // 6. Info: grounding (lowest BODY point; effects/props may dip below) / skeleton.
  if (Math.abs(b.min[1]) > 0.01 * h) add('WARN', 'not-grounded', `lowest body point in the ${pose} is y=${b.min[1].toFixed(3)}, expected 0`);
  if (!g.skins?.length) add('INFO', 'static', 'no skeleton (static mesh)');

  // 6b. Feet: species without clips are animated procedurally from the rest pose, so that pose IS
  //     the standing pose; species with clips stand in idle frame 0. Either way the feet must be what
  //     touches the ground (leafeon stood on its tail tip; the SV bind pose stands on the tail).
  const world = worldMatrices(g), joints = new Set(g.skins?.flatMap(s => s.joints) ?? []);
  const isFoot = n => /foot|toe|ankle|paw|talon/i.test(n ?? '') && !/_sub|^eff/i.test(n);
  const feetY = posed
    ? [...joints].map(j => g.nodes[j].name).filter(isFoot).map(n => posed.nodeWorld.get(n)?.[1]).filter(v => v !== undefined)
    : [...joints].filter(j => isFoot(g.nodes[j].name)).map(j => world.get(j)?.[13]).filter(v => v !== undefined);
  if (feetY.length && Math.min(...feetY) > 0.25 * h) add('WARN', 'feet-off-ground', `lowest foot bone in the ${pose} is at y=${Math.min(...feetY).toFixed(2)} (${Math.round(Math.min(...feetY) / h * 100)}% of height): standing on a tail/prop?`);

  // 7. Mount data (contract item 10): rig-map chains must name real bones; mounts need their markers.
  const names = new Set(g.nodes.map(n => n.name));
  for (const [role, v] of Object.entries(RIG[name] ?? {})) for (const bone of [v].flat()) if (!names.has(bone)) add('ERROR', 'rig-map', `rig-map.json ${role} bone "${bone}" is not in the model`);
  const inExtras = g.scenes?.[g.scene ?? 0]?.extras?.markers ?? {};
  for (const mk of MARKERS[name] ?? []) if (!names.has(mk)) add('ERROR', 'no-marker', inExtras[mk] ? `${mk} is in scene extras but not built yet (npm run assets:fix)` : `mount has no ${mk} marker (scenes[0].extras.markers.${mk})`);

  if (posed) add('INFO', 'posed', 'measured in idle frame 0');
  report.push({ name, size: b.size.map(v => +v.toFixed(3)), pose, clips: clips.length, issues });
}

if (asJson) {
  console.log(JSON.stringify(report, null, 2));
} else {
  let errors = 0, warns = 0, statics = 0;
  for (const r of report) {
    const shown = r.issues.filter(i => i.level !== 'INFO');
    statics += r.issues.some(i => i.code === 'static') ? 1 : 0;
    errors += shown.filter(i => i.level === 'ERROR').length ? 1 : 0;
    warns += shown.length && !shown.some(i => i.level === 'ERROR') ? 1 : 0;
    for (const i of shown) console.log(`${i.level.padEnd(5)} ${r.name.padEnd(12)} ${i.code.padEnd(15)} ${i.msg}`);
  }
  console.log(`\n${report.length} models: ${errors} with errors, ${warns} with warnings only, ${statics} static (no skeleton).`);
  process.exitCode = errors ? 1 : 0;
}
