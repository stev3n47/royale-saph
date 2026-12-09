// Do a GLB's animation clips actually move? Works on any GLB, including staging exports before
// `gltf-transform optimize`, so you can find the step that loses the keyframes.
//
//   npm run assets:clips -- staging/gameclips/charizard.glb
//   npm run assets:clips -- public/assets/models/pokemon/pikachu.glb --all
//
// Per clip: keyframes, duration, how many channels change value, and the three biggest movers.
// A real clip always moves something. "STILL" means the clip only holds one pose: a broken
// export (Blender wrote a 2-key track per bone with the rest pose in both keys).
// Exit code 1 if any clip is still.
import { clipStats } from './lib/anim.mjs';

const args = process.argv.slice(2);
const files = args.filter(a => !a.startsWith('--'));
const showAll = args.includes('--all');
if (!files.length) { console.error('usage: node scripts/check-clips.mjs <file.glb> [...] [--all]'); process.exit(2); }

let bad = 0;
for (const f of files) {
  const stats = await clipStats(f);
  const still = stats.filter(c => !c.moving);
  bad += still.length;
  console.log(`${f}: ${stats.length} clips, ${stats.length - still.length} moving, ${still.length} still`);
  for (const c of stats) {
    if (!showAll && c.moving && stats.length > 20) continue;
    const top = c.top.map(([n, d]) => `${n} ${d.toFixed(3)}`).join(', ');
    console.log(`  ${c.moving ? 'ok   ' : 'STILL'} ${c.name.padEnd(16)} ${String(c.keys).padStart(4)} keys ${c.duration.toFixed(2).padStart(6)}s  ${String(c.moving).padStart(4)}/${c.channels} channels move${top ? '  (' + top + ')' : ''}`);
  }
}
process.exitCode = bad ? 1 : 0;
