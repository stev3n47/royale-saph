// Graft base-color textures from an existing GLB onto a fresh export by material name.
// Usage: node tools/graft_textures.mjs <old.glb> <new.glb> <out.glb>
import { NodeIO } from '@gltf-transform/core';
import { KHRONOS_EXTENSIONS, EXTTextureWebP } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';

const [oldPath, newPath, outPath] = process.argv.slice(2);
const io = new NodeIO()
  .registerExtensions([...KHRONOS_EXTENSIONS, EXTTextureWebP])
  .registerDependencies({ 'draco3d.decoder': await draco3d.createDecoderModule() });

const oldDoc = await io.read(oldPath);
const newDoc = await io.read(newPath);

const oldByName = new Map();
for (const m of oldDoc.getRoot().listMaterials()) oldByName.set(m.getName(), m);

let grafted = 0;
for (const m of newDoc.getRoot().listMaterials()) {
  // SV shader junk: full-white emissive washes everything out; template extras
  // (vrm/mmd/blenderkit) are dead weight. Normalize to the old material shape.
  m.setEmissiveFactor([0, 0, 0]).setEmissiveTexture(null).setExtras({});
  m.setMetallicFactor(0).setAlphaMode('OPAQUE');
  const src = oldByName.get(m.getName());
  const tex = src?.getBaseColorTexture();
  if (!tex) { m.setBaseColorTexture(null); continue; }   // old mat has no texture (e.g. eyes)
  const img = tex.getImage();               // Uint8Array
  const mime = tex.getMimeType();
  const newTex = newDoc.createTexture(tex.getName() || m.getName())
    .setImage(img).setMimeType(mime)
    .setURI(tex.getURI() ?? undefined);
  m.setBaseColorTexture(newTex);
  // drop the SV shader's atlas tiling transform so the texture samples normally
  for (const ext of m.getBaseColorTextureInfo().listExtensions()) ext.dispose();
  grafted++;
  console.log(`  ${m.getName()} <- ${mime} ${img.length}B`);
}
await io.write(outPath, newDoc);
console.log(`grafted ${grafted} textures -> ${outPath}`);
