// Applies scripts/model-fixups.json to the Pokémon GLBs in place.
// Lossless: wraps the scene in one "fixup_root" node (rotation, uniform scale, re-grounding)
// and patches material fields (alphaMode, baseColorFactor). Geometry/texture buffers are copied byte-for-byte.
// Idempotent: a model that already has a fixup_root is skipped.
//
//   node scripts/fix-models.mjs            # apply all
//   node scripts/fix-models.mjs --dry-run  # print what would change
//   node scripts/build-manifest.mjs        # then refresh manifest bounds
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readGlb, writeGlb, primitiveBounds, quatFromEulerDeg, trs } from './lib/glb.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DIR = join(ROOT, 'public/assets/models/pokemon');
const dry = process.argv.includes('--dry-run');
const fixups = JSON.parse(readFileSync(join(ROOT, 'scripts/model-fixups.json'), 'utf8')).pokemon;

const r3 = v => Math.round(v * 1000) / 1000;
let changed = 0;
for (const [name, fx] of Object.entries(fixups)) {
  const file = join(DIR, `${name}.glb`);
  if (!existsSync(file)) { console.warn(`skip ${name}: file missing`); continue; }
  const glb = readGlb(file);
  const g = glb.json;
  const notes = [];

  if (fx.rotate) {
    if (g.skins?.length) {
      // v2 (skinned) exports must come out correctly oriented on their own: never re-rotate them.
      notes.push('SKIPPED rotate: model is skinned (v2 export). Delete this entry from model-fixups.json');
    } else if (g.nodes.some(n => n.name === 'fixup_root')) {
      notes.push('orientation already fixed');
    } else {
      const before = primitiveBounds(g);
      const rotation = quatFromEulerDeg(fx.rotate);
      const rotated = primitiveBounds(g, trs({ rotation }));
      const s = fx.height === 'preserve' ? before.size[1] / rotated.size[1] : 1;
      // Final transform = T * R * S; bounds scale uniformly, so ground and centre after scaling.
      const translation = [-(rotated.min[0] + rotated.max[0]) / 2 * s, -rotated.min[1] * s, -(rotated.min[2] + rotated.max[2]) / 2 * s];
      const scene = g.scenes[g.scene ?? 0];
      g.nodes.push({
        name: 'fixup_root',
        rotation: rotation.map(v => +v.toFixed(7)),
        scale: [s, s, s].map(v => +v.toFixed(5)),
        translation: translation.map(v => +v.toFixed(5)),
        children: scene.nodes,
        extras: { fixup: { rotateDeg: fx.rotate, height: fx.height, why: fx.why, by: 'scripts/fix-models.mjs' } },
      });
      scene.nodes = [g.nodes.length - 1];
      const after = primitiveBounds(g);
      notes.push(`rotate ${JSON.stringify(fx.rotate)} scale ${s.toFixed(3)} -> ${after.size.map(r3).join('×')} (was ${before.size.map(r3).join('×')})`);
    }
  }

  if (fx.materials) {
    for (const [mat, fields] of Object.entries(fx.materials)) {
      const m = g.materials.find(x => x.name === mat);
      if (!m) { notes.push(`material ${mat} not found`); continue; }
      const patch = {};
      if (fields.alphaMode && m.alphaMode !== fields.alphaMode) patch.alphaMode = fields.alphaMode;
      if (fields.baseColorFactor && JSON.stringify(m.pbrMetallicRoughness?.baseColorFactor) !== JSON.stringify(fields.baseColorFactor)) patch.baseColorFactor = fields.baseColorFactor;
      if (!Object.keys(patch).length) { notes.push(`${mat} already patched`); continue; }
      if (patch.alphaMode) m.alphaMode = patch.alphaMode;
      if (patch.baseColorFactor) (m.pbrMetallicRoughness ??= {}).baseColorFactor = patch.baseColorFactor;
      notes.push(`${mat} -> ${JSON.stringify(patch)}`);
    }
  }

  const willWrite = notes.some(n => !/already|not found|SKIPPED/.test(n));
  if (willWrite) { changed++; if (!dry) writeGlb(file, glb); }
  console.log(`${dry ? '[dry] ' : ''}${name.padEnd(11)} ${notes.join('; ')}`);
}
console.log(`\n${dry ? 'would change' : 'changed'} ${changed} file(s).${changed && !dry ? ' Next: node scripts/build-manifest.mjs' : ''}`);
