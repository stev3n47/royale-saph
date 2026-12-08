// Post-export fixes for the Pokémon GLBs, in place. Run after every export (tools/README.md step 4).
// Lossless: only the glTF JSON chunk is edited; Draco/WebP buffers are copied byte-for-byte.
// Idempotent: running it twice changes nothing the second time.
//
// 1. Contract rules, applied to EVERY model (see "Output contract" in docs/ASSET_FIXES.md):
//    - metallicFactor 0. The rips import as metal = 1, which renders near-black without an env map
//      (golem, leafeon).
//    - alphaMode BLEND only on effect materials (isEffectName). Body textures store other data in
//      alpha, and BLEND bodies cost sorting and overdraw.
//    - No COLOR_0 except on fire materials. Vertex colours in these rips are masks, not colour:
//      they tint gastly's smoke red and Lucario cyan. On flames the red mask is what makes them
//      red (charmander, moltres) and the game's fire shader will read it, so it stays there.
// 2. Per-species entries from scripts/model-fixups.json: material fields (alphaMode,
//    baseColorFactor) and, for legacy static models only, a "fixup_root" rotation wrapper.
// 3. Mount markers: rebuilds the `saddle`/`carry` nodes listed in scenes[0].extras.markers as
//    joint children (optimize prunes the empties Blender exports).
//
//   node scripts/fix-models.mjs            # apply
//   node scripts/fix-models.mjs --dry-run  # print what would change
//   node scripts/build-manifest.mjs        # then refresh manifest bounds
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readGlb, writeGlb, primitiveBounds, quatFromEulerDeg, trs, mul, invert, decompose, worldMatrices, isEffectName, isFireName, dropAttribute } from './lib/glb.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DIR = join(ROOT, 'public/assets/models/pokemon');
const dry = process.argv.includes('--dry-run');
const fixups = JSON.parse(readFileSync(join(ROOT, 'scripts/model-fixups.json'), 'utf8')).pokemon;

const files = readdirSync(DIR).filter(f => f.endsWith('.glb')).sort();
for (const name of Object.keys(fixups)) if (!files.includes(`${name}.glb`)) console.warn(`model-fixups.json: ${name}.glb is missing`);

const r3 = v => Math.round(v * 1000) / 1000;
let changed = 0;
for (const f of files) {
  const name = f.replace(/\.glb$/, '');
  const fx = fixups[name] ?? {};
  const glb = readGlb(join(DIR, f));
  const g = glb.json;
  const notes = [];

  // --- 1. contract rules ---
  let metal = 0, blend = 0;
  for (const m of g.materials ?? []) {
    if ((m.pbrMetallicRoughness?.metallicFactor ?? 1) !== 0) { (m.pbrMetallicRoughness ??= {}).metallicFactor = 0; metal++; }
    if (m.alphaMode === 'BLEND' && !isEffectName(m.name)) { delete m.alphaMode; delete m.alphaCutoff; blend++; }
  }
  const colors = dropAttribute(g, 'COLOR_0', p => isFireName(g.materials?.[p.material]?.name ?? ''));
  if (metal) notes.push(`metallic→0 ×${metal}`);
  if (blend) notes.push(`BLEND→OPAQUE ×${blend}`);
  if (colors) notes.push(`COLOR_0 dropped ×${colors}`);

  // --- 2. per-species fixups ---
  if (fx.rotate) {
    if (g.skins?.length) {
      // Skinned exports must come out correctly oriented on their own: never re-rotate them.
      notes.push('SKIPPED rotate: model is skinned. Delete this entry from model-fixups.json');
    } else if (!g.nodes.some(n => n.name === 'fixup_root')) {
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
  for (const [mat, fields] of Object.entries(fx.materials ?? {})) {
    const m = g.materials?.find(x => x.name === mat);
    if (!m) { notes.push(`WARNING material ${mat} not found`); continue; }
    const patch = {};
    if (fields.alphaMode && (m.alphaMode ?? 'OPAQUE') !== fields.alphaMode) patch.alphaMode = fields.alphaMode;
    if (fields.baseColorFactor && JSON.stringify(m.pbrMetallicRoughness?.baseColorFactor) !== JSON.stringify(fields.baseColorFactor)) patch.baseColorFactor = fields.baseColorFactor;
    if (!Object.keys(patch).length) continue;
    if (patch.alphaMode) m.alphaMode = patch.alphaMode;
    if (patch.baseColorFactor) (m.pbrMetallicRoughness ??= {}).baseColorFactor = patch.baseColorFactor;
    notes.push(`${mat} ${JSON.stringify(patch)}`);
  }

  // --- 3. mount markers ---
  // `gltf-transform optimize` prunes empty leaf nodes, so Blender's saddle/carry empties never
  // reach the GLB. The pipeline lists them in scene extras instead (contract item 10), and this
  // rebuilds each one as a child node of its joint, so it follows animation and the game can find
  // it with getObjectByName('saddle'). The node is oriented so its world axes in the rest pose are
  // the model's (Y up, facing +Z) whatever the bone's own axes are.
  const markers = g.scenes?.[g.scene ?? 0]?.extras?.markers ?? {};
  if (Object.keys(markers).length) {
    const world = worldMatrices(g);
    for (const [mk, spec] of Object.entries(markers)) {
      const bi = g.nodes.findIndex(n => n.name === spec?.bone);
      if (bi < 0 || !world.has(bi) || spec.position?.length !== 3) { notes.push(`WARNING marker ${mk}: bone "${spec?.bone}" not found or no position`); continue; }
      const local = decompose(mul(invert(world.get(bi)), trs({ translation: spec.position })));
      const node = { name: mk, translation: local.translation.map(v => +v.toFixed(5)), rotation: local.rotation.map(v => +v.toFixed(6)), scale: local.scale.map(v => +v.toFixed(5)) };
      const at = g.nodes.findIndex(n => n.name === mk);
      if (at < 0) {
        g.nodes.push(node);
        (g.nodes[bi].children ??= []).push(g.nodes.length - 1);
        notes.push(`marker ${mk} under ${spec.bone}`);
      } else if ((g.nodes[bi].children ?? []).includes(at) && JSON.stringify({ ...g.nodes[at], extras: undefined }) === JSON.stringify(node)) {
        continue; // already in place
      } else {
        for (const n of g.nodes) if (n.children?.includes(at)) { n.children = n.children.filter(c => c !== at); if (!n.children.length) delete n.children; }
        for (const s of g.scenes) if (s.nodes?.includes(at)) s.nodes = s.nodes.filter(c => c !== at);
        g.nodes[at] = node;
        (g.nodes[bi].children ??= []).push(at);
        notes.push(`marker ${mk} moved under ${spec.bone}`);
      }
    }
  }

  const willWrite = notes.some(n => !/SKIPPED|WARNING/.test(n));
  if (willWrite) { changed++; if (!dry) writeGlb(join(DIR, f), glb); }
  if (notes.length) console.log(`${dry ? '[dry] ' : ''}${name.padEnd(11)} ${notes.join('; ')}`);
}
console.log(`\n${dry ? 'would change' : 'changed'} ${changed} of ${files.length} file(s).${changed && !dry ? ' Next: npm run assets:manifest' : ''}`);
