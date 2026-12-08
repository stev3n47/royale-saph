// Geometry sanity checks for the Pokémon GLBs, computed from glTF bounds only (no rendering).
// Catches most of the failure modes found in the Dec 2026 audit: models lying down / standing
// on end, parts collapsed to a point or line, flattened slivers, and stray geometry that shrinks
// the model when it is normalized to Pokédex height. It does NOT reliably catch detached parts
// (Raichu's tail), missing geometry (Absol) or lost transparency (Gastly): the render audit does.
//
//   node scripts/validate-models.mjs            # all of public/assets/models/pokemon
//   node scripts/validate-models.mjs pikachu raichu
//   node scripts/validate-models.mjs --json > report.json
//
// Exit code 1 if any ERROR. WARN lines are worth a look in the render audit
// (node scripts/audit-models.mjs) but are not failures on their own.
// This is a heuristic gate, not a proof: always eyeball the contact sheet too.
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readGlb, primitiveBounds } from './lib/glb.mjs';

const DIR = fileURLToPath(new URL('../public/assets/models/pokemon/', import.meta.url));
const args = process.argv.slice(2);
const asJson = args.includes('--json');
const only = args.filter(a => !a.startsWith('--'));

// Species whose Pokédex "height" is really body length (serpents, fish): they lie along Z.
const LONG_BODIED = new Set(['dratini', 'dragonair', 'milotic', 'rayquaza', 'gyarados', 'feebas', 'magikarp']);

const report = [];
for (const f of readdirSync(DIR).filter(f => f.endsWith('.glb')).sort()) {
  const name = f.replace(/\.glb$/, '');
  if (only.length && !only.includes(name)) continue;
  const { json: g } = readGlb(join(DIR, f));
  const b = primitiveBounds(g);
  const [w, h, d] = b.size;
  const issues = [];
  const add = (level, code, msg) => issues.push({ level, code, msg });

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

  // (A "main body off-centre" check was tried and dropped: SV splits bodies into body_a/body_b,
  //  so the largest part is often a wing or tail and it flagged healthy models. Detached parts
  //  such as Raichu's tail are caught by the render audit instead.)

  // 5. Eyes (SV models ship a separate eye mesh): should be in the upper half, toward +Z.
  const eyes = b.prims.filter(p => /eye/i.test(p.mesh + ' ' + p.material));
  if (eyes.length) {
    const ec = [0, 1, 2].map(k => eyes.reduce((s, p) => s + (p.min[k] + p.max[k]) / 2, 0) / eyes.length);
    const ry = (ec[1] - b.min[1]) / (h || 1), rz = (ec[2] - b.min[2]) / (d || 1);
    if (ry < 0.3 && !LONG_BODIED.has(name)) add('WARN', 'eyes-low', `eyes at ${(ry * 100).toFixed(0)}% of height: lying down or face-down?`);
    if (rz < 0.3) add('WARN', 'eyes-back', `eyes at ${(rz * 100).toFixed(0)}% of depth: facing -Z (backwards) or broken?`);
  }

  // 6. Info: grounding / centring / skeleton.
  if (Math.abs(b.min[1]) > 0.01 * h) add('WARN', 'not-grounded', `lowest point is y=${b.min[1].toFixed(3)}, expected 0`);
  if (!g.skins?.length) add('INFO', 'static', 'no skeleton (static mesh)');

  report.push({ name, size: b.size.map(v => +v.toFixed(3)), issues });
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
