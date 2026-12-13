// Every effect the game can play, by name. Credits: README.md, "Credits".
//
// pixelfx: pixel-art effects written as code (MIT, Patch and Hugo Duprez), baked to atlases at runtime.
// Effekseer: HD glow effects from the Effekseer project's MIT sample set, loaded from a pinned commit.
import * as heavyLanding from 'pixelfx/fx/impacts/heavy-landing';
import * as hitSpark from 'pixelfx/fx/impacts/hit-spark';
import * as fireball from 'pixelfx/fx/fire/fireball';
import * as zapHit from 'pixelfx/fx/lightning/zap-hit';
import * as healingBloom from 'pixelfx/fx/nature/healing-bloom';
import * as sporeBurst from 'pixelfx/fx/nature/spore-burst';
import * as vineWhip from 'pixelfx/fx/nature/vine-whip';
import * as collectBurst from 'pixelfx/fx/pickups/collect-burst';
import * as lootBeam from 'pixelfx/fx/pickups/loot-beam';
import * as poof from 'pixelfx/fx/spawn/poof';
import * as splash from 'pixelfx/fx/water/splash';

// Pale grey-white so the puff reads on both the sandy paths and the grass.
const DUST = ['#6b6670', '#9a96a0', '#c4c1c8', '#e6e4ea', '#ffffff'];

/**
 * Pixel effects. `options` go to the effect; a fixed seed keeps every bake identical. `fps` lowers the
 * bake rate for long or big effects to keep their atlas small. Effects drawn on pixelfx's stand-in character
 * (meta.onBody: outlines, recolours, shut eyes) are left out: they would not line up with our trainers.
 */
export const PIXEL_EFFECTS = {
  rollDust: { mod: heavyLanding, options: { seed: 5, palette: DUST, stone: '#6e6252' } },
  dropIn: { mod: collectBurst, options: { seed: 3 } },
  pickup: { mod: collectBurst, options: { seed: 11 } },
  hitSpark: { mod: hitSpark, options: { seed: 9 } },
  poof: { mod: poof, options: { seed: 21 } },
  fireball: { mod: fireball, options: { seed: 4 } },
  splash: { mod: splash, options: { seed: 6 }, fps: 20 },
  zap: { mod: zapHit, options: { seed: 8 } },
  vineWhip: { mod: vineWhip, options: { seed: 2 }, fps: 20 },
  heal: { mod: healingBloom, options: { seed: 1 }, fps: 15 },
  spore: { mod: sporeBurst, options: { seed: 1 }, fps: 12 },
  lootBeam: { mod: lootBeam, options: { seed: 1 } },
};

/** Baked when a match starts, so the first roll or pickup doesn't stall a frame. */
export const PREBAKED = ['rollDust', 'dropIn', 'pickup'];

/** EffekseerForWebGL's sample effects (MIT), at a pinned commit so they can't change under us. */
export const EFFEKSEER_BASE =
  'https://raw.githubusercontent.com/effekseer/EffekseerForWebGL/accb827e32e60d3986fe9924237ebe81d98b55f0/tests/Resources/';

/** HD effects. `scale` converts the sample's units to ours: 1 unit = 1 tile. */
export const EFFEKSEER_EFFECTS = {
  aura: { src: 'Light.efkefc', scale: 0.25 },
  waterBlast: { src: 'ToonWater.efkefc', scale: 0.12 },
  impact: { src: 'ToonHit.efkefc', scale: 0.25 },
  blow: { src: 'Blow1.efkefc', scale: 0.25 },
  cure: { src: 'Cure1.efkefc', scale: 0.25 },
  arrow: { src: 'Arrow1.efkefc', scale: 0.25 },
};

/** Order of the ?debug=1 gallery (V plays the next one at the player). */
export const GALLERY = [...Object.keys(PIXEL_EFFECTS), ...Object.keys(EFFEKSEER_EFFECTS)];
