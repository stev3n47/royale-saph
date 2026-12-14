// Every effect the game can play, by name. Credits: README.md, "Credits".
//
// pixelfx: pixel-art effects written as code (MIT, Patch and Hugo Duprez), baked to atlases at runtime.
// Effekseer: HD glow effects from the Effekseer project's MIT sample set, loaded from a pinned commit.
import * as heavyLanding from 'pixelfx/fx/impacts/heavy-landing';
import * as hitSpark from 'pixelfx/fx/impacts/hit-spark';
import * as parry from 'pixelfx/fx/impacts/parry';
import * as manaBurst from 'pixelfx/fx/arcane/mana-burst';
import * as fireball from 'pixelfx/fx/fire/fireball';
import * as zapHit from 'pixelfx/fx/lightning/zap-hit';
import * as healingBloom from 'pixelfx/fx/nature/healing-bloom';
import * as sporeBurst from 'pixelfx/fx/nature/spore-burst';
import * as vineWhip from 'pixelfx/fx/nature/vine-whip';
import * as collectBurst from 'pixelfx/fx/pickups/collect-burst';
import * as lootBeam from 'pixelfx/fx/pickups/loot-beam';
import * as poof from 'pixelfx/fx/spawn/poof';
import * as splash from 'pixelfx/fx/water/splash';
// Specials (gameplay/moves.js SPECIALS: `fx`).
import * as implosion from 'pixelfx/fx/explosions/implosion';
import * as uppercut from 'pixelfx/fx/melee/uppercut';
import * as doubleSlash from 'pixelfx/fx/melee/double-slash';
import * as featherBurst from 'pixelfx/fx/holy/feather-burst';
import * as acidSplash from 'pixelfx/fx/nature/acid-splash';
import * as quake from 'pixelfx/fx/nature/quake';
import * as earthSpike from 'pixelfx/fx/nature/earth-spike';
import * as thorns from 'pixelfx/fx/nature/thorns';
import * as shadowTendrils from 'pixelfx/fx/shadow/shadow-tendrils';
import * as darkExplosion from 'pixelfx/fx/shadow/dark-explosion';
import * as fireRing from 'pixelfx/fx/fire/fire-ring';
import * as meteor from 'pixelfx/fx/fire/meteor';
import * as waveCrash from 'pixelfx/fx/water/wave-crash';
import * as lightningStrike from 'pixelfx/fx/lightning/lightning-strike';
import * as starFall from 'pixelfx/fx/arcane/star-fall';
import * as frostNova from 'pixelfx/fx/ice/frost-nova';

// Pale grey-white so the puff reads on both the sandy paths and the grass.
const DUST = ['#6b6670', '#9a96a0', '#c4c1c8', '#e6e4ea', '#ffffff'];
/** An evolution's light: white, with the blue of the games' evolution screen. */
const EVOLUTION_LIGHT = ['#0c1a33', '#16386a', '#2462a8', '#3f91d8', '#74c2f2', '#ade3ff', '#e2f6ff', '#ffffff'];
/** Mega Evolution's light: the magenta, orange and gold of a Key Stone's glow, to white. */
const MEGA_LIGHT = ['#1e0a26', '#4a1256', '#8e1f86', '#d63fa8', '#ff7a5a', '#ffb53a', '#ffe58a', '#ffffff'];
/** pixelfx's soot and outline colours: the dent and cracks a landing paints into the floor, and edging. */
const SOOT = ['#0d0a12', '#1a1422'];

/**
 * Pixel effects. `options` go to the effect; a fixed seed keeps every bake identical. `fps` lowers the
 * bake rate for long or big effects to keep their atlas small; `drop` leaves colours out (pixelBake.js). Effects drawn on pixelfx's stand-in character
 * (meta.onBody: outlines, recolours, shut eyes) are left out: they would not line up with our trainers.
 */
export const PIXEL_EFFECTS = {
  // A roll kicks up dust: the landing's dent and cracks would float as a black streak on an upright quad.
  rollDust: { mod: heavyLanding, options: { seed: 5, palette: DUST, stone: '#6e6252' }, drop: SOOT },
  dropIn: { mod: collectBurst, options: { seed: 3 } },
  pickup: { mod: collectBurst, options: { seed: 11 } },
  hitSpark: { mod: hitSpark, options: { seed: 9 } },
  // A strike cutting down a shot, or two strikes meeting: edges flashing in an X, a star and a fan of sparks.
  cut: { mod: parry, options: { seed: 11, height: 18 }, fps: 20 },
  poof: { mod: poof, options: { seed: 21 } },
  // A partner's new form showing: light rushes in and blows out in a white flash, rings and sparks.
  evolve: { mod: manaBurst, options: { seed: 9, palette: EVOLUTION_LIGHT }, fps: 15 },
  // A Mega Evolution showing: the same burst, in Mega colours. Baked once a Mega is ready, before it is used.
  mega: { mod: manaBurst, options: { seed: 14, palette: MEGA_LIGHT }, fps: 15 },
  fireball: { mod: fireball, options: { seed: 4 } },
  splash: { mod: splash, options: { seed: 6 }, fps: 20 },
  zap: { mod: zapHit, options: { seed: 8 } },
  vineWhip: { mod: vineWhip, options: { seed: 2 }, fps: 20 },
  heal: { mod: healingBloom, options: { seed: 1 }, fps: 15 },
  spore: { mod: sporeBurst, options: { seed: 1 }, fps: 12 },
  lootBeam: { mod: lootBeam, options: { seed: 1 } },
  // Specials: played with each at its trainer, or where a rain comes down. Big and long, so baked at low rates, and
  // only once a special near the player is ready (match.js).
  implosion: { mod: implosion, options: { seed: 3 }, fps: 20 },
  uppercut: { mod: uppercut, options: { seed: 3 } },
  doubleSlash: { mod: doubleSlash, options: { seed: 3 } },
  featherBurst: { mod: featherBurst, options: { seed: 3 }, fps: 15 },
  acidSplash: { mod: acidSplash, options: { seed: 3 }, fps: 15 },
  quake: { mod: quake, options: { seed: 3 }, fps: 15, drop: SOOT },
  earthSpike: { mod: earthSpike, options: { seed: 3 }, fps: 12, drop: SOOT },
  thorns: { mod: thorns, options: { seed: 3 }, fps: 15 },
  shadowTendrils: { mod: shadowTendrils, options: { seed: 3 }, fps: 15 },
  darkExplosion: { mod: darkExplosion, options: { seed: 3 }, fps: 12 },
  fireRing: { mod: fireRing, options: { seed: 3 }, fps: 12 },
  meteor: { mod: meteor, options: { seed: 3 }, fps: 10, drop: SOOT },
  waveCrash: { mod: waveCrash, options: { seed: 3 }, fps: 15 },
  lightningStrike: { mod: lightningStrike, options: { seed: 3 }, fps: 12 },
  starFall: { mod: starFall, options: { seed: 3 }, fps: 15 },
  frostNova: { mod: frostNova, options: { seed: 3 }, fps: 12 },
};

/** Baked when a match starts, so the first roll, pickup, cut or evolution doesn't stall a frame. */
export const PREBAKED = ['rollDust', 'dropIn', 'pickup', 'cut', 'evolve'];

/** Seven shades of `hex`, from near black to white, as pixelfx's hit spark wants its palette. */
export function shades(hex) {
  const n = parseInt(hex.slice(1), 16);
  const rgb = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  const mix = (to, k) => `#${rgb.map((c) => Math.round(c + (to - c) * k).toString(16).padStart(2, '0')).join('')}`;
  return [mix(0, 0.72), mix(0, 0.4), mix(0, 0), mix(255, 0.28), mix(255, 0.52), mix(255, 0.76), '#ffffff'];
}

/**
 * The pixel effect called `name`: one of PIXEL_EFFECTS, or 'hit:<type>', a hit spark in a type's colour
 * (`colours` maps each type to its colour), baked the first time a move of that type lands. Null if unknown.
 */
export function pixelEffect(name, colours = {}) {
  if (name in PIXEL_EFFECTS) return PIXEL_EFFECTS[name];
  const type = name.startsWith('hit:') ? name.slice(4) : null;
  if (!type || !colours[type]) return null;
  return { mod: hitSpark, options: { seed: 9, palette: shades(colours[type]), height: 16 }, fps: 20 };
}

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
