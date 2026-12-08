// Rescale a glb's root node so its world height = target meters. Keeps skinned anims intact.
// Run: node tools/rescale_glb.mjs <in.glb> <out.glb> <height>
import { NodeIO } from '@gltf-transform/core';
import { getBounds } from '@gltf-transform/core';
const [inF, outF, hS] = process.argv.slice(2);
const io = new NodeIO();
const doc = await io.read(inF);
const scene = doc.getRoot().getDefaultScene() ?? doc.getRoot().listScenes()[0];
const b = getBounds(scene);
const h = b.max[1] - b.min[1];
const f = parseFloat(hS) / h;
for (const n of scene.listChildren()) {
  const s = n.getScale();
  n.setScale([s[0]*f, s[1]*f, s[2]*f]);
  // also lift base to y=0
  const t = n.getTranslation();
  t[1] -= b.min[1] * f;
  n.setTranslation(t);
}
await io.write(outF, doc);
console.log(`scaled ${inF} h=${h.toFixed(2)} -> ${hS}`);
