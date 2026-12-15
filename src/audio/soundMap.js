// What the game sounds like: the sound each thing that happens in a match makes, the music for each moment, and
// how loud and how far left or right a sound is for the player hearing it. Data and arithmetic only: audio.js
// plays it. No three, no Web Audio, so it is tested in Node.
//
// Every file loads at runtime from GitHub at a pinned commit, and none is stored in this repository:
// - Music, from pokemon-arena (assets/music/): eight tracks of xDeviruchi's 16-Bit Fantasy & Adventure pack, cut
//   at the composer's loop points. Original music by Marllon Silva (xDeviruchi), https://www.youtube.com/xdeviruchi.
// - Poké Ball, item, level-up and faint sounds, from pokemon-arena (assets/sfx/): Pokémon Emerald's, ripped by
//   iteachvader, and HeartGold/SoulSilver's item jingle, ripped by spaceemotion (The Sounds Resource).
// - Move, hit, menu and fanfare sounds: Pokémon Mystery Dungeon's, from PMD Origins' asset archive
//   (audinowho/DumpAsset).
// - Cries, from PokéAPI (PokeAPI/cries).
// A few sounds no file has (a roll, a meter filling, the storm's alarm) are synthesized by audio.js.
import { arenaUrl } from '../assets/arenaAssets.js';

export const DUMP_ASSET = Object.freeze({
  repository: 'https://github.com/audinowho/DumpAsset',
  commit: 'a1dae7b13ef170583006bbe8f264340215c18af9',
});

export const POKEAPI_CRIES = Object.freeze({
  repository: 'https://github.com/PokeAPI/cries',
  commit: 'b3a9044bb839b5e3152aaa536c7b463a0fcf0140',
});

/** A sound in PMD Origins' archive: `path` under Content/Sound, without '.ogg'. */
export const dumpUrl = (path) =>
  `https://raw.githubusercontent.com/audinowho/DumpAsset/${DUMP_ASSET.commit}/Content/Sound/${path.split('/').map(encodeURIComponent).join('/')}.ogg`;

/** The cry of the Pokémon with National Dex number `dex`, or null for none. */
export const cryUrl = (dex) =>
  Number.isInteger(dex) && dex > 0 && dex <= 1025 ? `https://raw.githubusercontent.com/PokeAPI/cries/${POKEAPI_CRIES.commit}/cries/pokemon/latest/${dex}.ogg` : null;

const arena = (file, gain = 1) => Object.freeze({ url: arenaUrl(`assets/sfx/${file}.wav`), gain });
const pmd = (path, gain = 1) => Object.freeze({ url: dumpUrl(path), gain });
const battle = (name, gain = 1) => pmd(`Battle/DUN_${name}`, gain);
const synth = (name, gain = 1) => Object.freeze({ synth: name, gain });

/** Each move's sound, by MOVE_INFO id (gameplay/moves.js): short ones for the moves used again and again. */
const MOVE_SOUNDS = {
  normal: 'Tackle',
  fighting: 'Karate_Chop',
  flying: 'Wing_Attack',
  poison: 'Sludge',
  ground: 'Mud_Bomb',
  rock: 'Rock_Throw',
  bug: 'Bug_Bite',
  ghost: 'Shadow_Sneak',
  steel: 'Slash',
  fire: 'Ember',
  water: 'Water_Gun',
  grass: 'Razor_Leaf',
  electric: 'Thunder_Shock',
  psychic: 'Confusion',
  ice: 'Ice_Shard',
  dragon: 'Flamethrower',
  dark: 'Bite',
  fairy: 'Swift',
  'special:normal': 'Hyper_Beam',
  'special:fighting': 'Close_Combat',
  'special:flying': 'Brave_Bird',
  'special:poison': 'Gunk_Shot',
  'special:ground': 'Earth_Power',
  'special:rock': 'Rock_Slide',
  'special:bug': 'X-Scissor',
  'special:ghost': 'Shadow_Ball',
  'special:steel': 'Flash_Cannon',
  'special:fire': 'Fire_Blast',
  'special:water': 'Hydro_Pump',
  'special:grass': 'Leaf_Storm',
  'special:electric': 'Discharge',
  'special:psychic': 'Psycho_Boost',
  'special:ice': 'Icy_Wind',
  'special:dragon': 'Draco_Meteor',
  'special:dark': 'Dark_Pulse',
  'special:fairy': 'Aurora_Beam',
};

/** Every sound by name: a file ({ url, gain }) or one audio.js synthesizes ({ synth, gain }). */
export const SOUNDS = Object.freeze({
  // Poké Balls: thrown, taking a Pokémon in, each wobble, the click of a catch, one breaking free, and a partner
  // sent out or called back.
  throw: arena('throw', 0.8),
  ballIn: arena('recall', 0.8),
  wobble: arena('wobble'),
  caught: arena('caught'),
  breakOut: arena('swap'),
  sendOut: arena('swap', 0.7),
  recall: arena('recall', 0.7),
  // Items and growth.
  pickup: arena('item', 0.8),
  heal: arena('use'),
  evolve: arena('lvl', 0.8),
  // Battle.
  hit: battle('Hit_Neutral'),
  hitSuper: battle('Hit_Super_Effective'),
  hitWeak: battle('Hit_NVE'),
  dodge: battle('Miss'),
  cut: battle('Screen_Hit'),
  strike: arena('heavy', 0.5),
  ko: arena('ko'),
  transform: battle('Transform'),
  // Fanfares for your own big moments.
  levelUp: pmd('Fanfare/LevelUp', 0.8),
  joinTeam: pmd('Fanfare/JoinTeam', 0.8),
  // Menus.
  confirm: pmd('Menu/Confirm', 0.7),
  cancel: pmd('Menu/Cancel', 0.7),
  select: pmd('Menu/Select', 0.8),
  // Synthesized.
  roll: synth('whoosh', 0.5),
  cutIn: synth('swish', 0.6),
  specialReady: synth('ready', 0.5),
  megaReady: synth('megaReady', 0.5),
  mega: synth('megaChord', 0.5),
  storm: synth('alarm', 0.35),
  ...Object.fromEntries(Object.entries(MOVE_SOUNDS).map(([id, name]) => [`move:${id}`, battle(name, id.startsWith('special:') ? 1 : 0.7)])),
});

/** The sound of move `id` (a MOVE_INFO key), or null if it has none. */
export const moveSound = (id) => (SOUNDS[`move:${id}`] ? `move:${id}` : null);

/**
 * The music, by name: pokemon-arena's files, with each loop's start and length in samples at 44.1 kHz (`ls`, `ll`),
 * or the length of a jingle that plays once (`n`), and a gain (`g`).
 */
export const MUSIC = Object.freeze({
  town: { ls: 1018967, ll: 3284690 },
  battle1: { ls: 474525, ll: 2761026 },
  battle2: { ls: 27783, ll: 2790582 },
  decisive1: { ls: 7348, ll: 4740840 },
  decisive2: { ls: 610622, ll: 3629774 },
  final: { ls: 1605932, ll: 4083681 },
  victory: { ls: 374894, ll: 1411200, g: 1.2 },
  defeat: { n: 347277, g: 1.4 },
});
/** The music's level before the player's own volume. */
export const MUSIC_LEVEL = 0.3;
const RATE = 44100;
/** Each looping track's file runs this many samples of its loop start past the loop's end, clear of the encoder's end. */
const TAIL = 4410;
/** The MP3 encoder's leading silence, which a browser that ignores its gapless header leaves in. */
const ENCODER_DELAY = 1105;

export const musicUrl = (name) => (MUSIC[name] ? arenaUrl(`assets/music/${name}.mp3`) : null);

/**
 * Where track `name` starts and loops, in seconds into a decoded buffer `duration` seconds long: { offset, loop,
 * loopStart, loopEnd, gain }. A buffer longer than the track's samples kept the encoder's leading silence, which
 * is skipped.
 */
export function loopPoints(name, duration) {
  const track = MUSIC[name];
  if (!track) return null;
  const samples = track.n ?? track.ls + track.ll + TAIL;
  const extra = duration - samples / RATE;
  const offset = extra > 0.01 ? Math.min(extra, ENCODER_DELAY / RATE) : 0;
  if (track.n) return { offset, loop: false, loopStart: 0, loopEnd: 0, gain: track.g ?? 1 };
  return { offset, loop: true, loopStart: offset + track.ls / RATE, loopEnd: offset + (track.ls + track.ll) / RATE, gain: track.g ?? 1 };
}

/** Fewer trainers than this left in a match, and the music turns decisive; this few, and it is the final. */
export const DECISIVE_AT = 6;
export const FINAL_AT = 2;

/**
 * The music for a moment: `screen` is main.js's state ('menu', 'select', 'match', 'pause', 'over'), `alive` how
 * many trainers are left, `won` whether you won (once it's over), `seed` the match's, which picks between a pair
 * of tracks. null for silence.
 */
export function trackFor({ screen, alive = 0, won = false, seed = 0 }) {
  if (screen === 'menu' || screen === 'select') return 'town';
  if (screen === 'over') return won ? 'victory' : 'defeat';
  if (screen !== 'match' && screen !== 'pause') return null;
  const pick = (seed >>> 0) % 2 ? 2 : 1;
  if (alive <= FINAL_AT) return 'final';
  if (alive <= DECISIVE_AT) return `decisive${pick}`;
  return `battle${pick}`;
}

/** Sounds farther than this from the player are not played. */
export const HEAR_RANGE = 22;
/** At this distance a sound is half as loud. */
const HALF_DISTANCE = 6;
/** This far to the side, a sound is as far left or right as it goes. */
const PAN_DISTANCE = 12;
const MAX_PAN = 0.7;

/**
 * How a sound `dx`, `dy` units from the player is heard: { gain, pan }, with pan from -1 (left) to 1 (right), or
 * null when it is out of earshot. The camera never turns and looks north, so +x is to the right on screen.
 */
export function placement(dx, dy) {
  const d = Math.hypot(dx, dy);
  if (!(d <= HEAR_RANGE)) return null;
  const gain = 1 / (1 + (d / HALF_DISTANCE) ** 2);
  const pan = Math.max(-1, Math.min(1, dx / PAN_DISTANCE)) * MAX_PAN;
  return { gain, pan };
}

/** Seconds from an evolution or a Mega Evolution starting to the new form showing (match.js's flash lead). */
export const REVEAL_SECONDS = 0.35;
/** A Mega Evolved Pokémon's cry is its own played lower. */
export const MEGA_CRY_RATE = 0.85;
/** A wild Pokémon's faint: its knockout sound this much quieter than a trainer's, and its cry this much lower. */
const WILD_KO_GAIN = 0.6;
const FAINT_CRY_RATE = 0.8;
/** A wild Pokémon turning on a trainer cries out a little higher. */
const ANGRY_CRY_RATE = 1.1;
/** A partner's cry follows its ball opening by this much. */
const CRY_AFTER_OPEN = 0.12;

/**
 * The sounds event `e` (a sim event, or match.js's { type: 'sendOut', id, dex, x, y, delay } as a trainer throws
 * a partner's ball, the partner coming out `delay` seconds later, and { type: 'recall', id, x, y }) makes for a player
 * with id `playerId` at `px`, `py`: a list of cues, each { sound } (a key of SOUNDS) or { cry } (a National Dex
 * number), with { gain, pan, delay, rate }, or { duck } (seconds to lower the music for). Your own events play at
 * full volume in the middle; everyone else's are placed around you.
 */
export function soundsFor(e, { playerId, px, py }) {
  const you = e.id === playerId;
  const involved = you || e.by === playerId || (e.type.startsWith('wild') && e.at === playerId);
  const where = involved || e.x === undefined ? { gain: 1, pan: 0 } : placement(e.x - px, e.y - py);
  if (!where) return [];
  const cue = (sound, extra = {}) => ({ sound, gain: where.gain, pan: where.pan, delay: 0, rate: 1, ...extra });
  const cry = (dex, extra = {}) => (cryUrl(dex) ? [{ cry: dex, gain: where.gain, pan: where.pan, delay: 0, rate: 1, ...extra }] : []);
  switch (e.type) {
    case 'attack':
      return moveSound(e.move) ? [cue(moveSound(e.move))] : [];
    case 'special':
      return [...(moveSound(e.move) ? [cue(moveSound(e.move))] : []), ...(you ? [cue('cutIn'), { duck: 1.2 }] : [])];
    case 'strike':
      return [cue('strike')];
    case 'hit':
    case 'wildHit':
      return [cue(e.effect === 'super' ? 'hitSuper' : e.effect === 'weak' ? 'hitWeak' : 'hit')];
    case 'wildAttack':
      return moveSound(e.move) ? [cue(moveSound(e.move))] : [];
    case 'wildAngry':
      // It cries out as it turns on someone.
      return cry(e.dex, { rate: ANGRY_CRY_RATE });
    case 'wildFaint':
      // A wild Pokémon faints with its cry, lower, as in the games.
      return [cue('ko', { gain: where.gain * WILD_KO_GAIN }), ...cry(e.dex, { delay: 0.05, rate: FAINT_CRY_RATE })];
    case 'dodge':
      return [cue('dodge')];
    case 'shotEnd':
      return e.reason === 'cut' || e.reason === 'clash' ? [cue('cut')] : [];
    case 'roll':
      return [cue('roll')];
    case 'pickup':
      return you ? [cue('pickup')] : [];
    case 'heal':
      return you ? [cue('heal')] : [];
    case 'evolve':
      return [cue(you ? 'levelUp' : 'evolve'), ...(you ? [{ duck: 1.8 }] : []), ...cry(e.to, { delay: REVEAL_SECONDS })];
    case 'specialReady':
      return you ? [cue('specialReady')] : [];
    case 'megaReady':
      return you ? [cue('megaReady')] : [];
    case 'mega':
      return [cue('mega'), cue('transform'), ...(you ? [{ duck: 1.6 }] : []), ...cry(e.dex, { delay: REVEAL_SECONDS, rate: MEGA_CRY_RATE })];
    case 'ballThrow':
      return [cue('throw')];
    case 'ballLand':
      return [cue('ballIn')];
    case 'ballMiss':
      return [cue('wobble')];
    case 'ballWobble':
      return [cue('wobble')];
    case 'caught':
      return [cue('caught'), ...(you ? [cue('joinTeam', { delay: 0.25 }), { duck: 1.8 }] : [])];
    case 'breakOut':
      return [cue('breakOut'), ...cry(e.dex, { delay: 0.1 })];
    case 'sendOut':
      return [...(e.delay ? [cue('throw')] : []), cue('sendOut', { delay: e.delay ?? 0 }), ...cry(e.dex, { delay: (e.delay ?? 0) + CRY_AFTER_OPEN })];
    case 'recall':
      return [cue('recall')];
    case 'eliminated':
      return [cue('ko')];
    case 'storm':
      return e.stage === 'shrink' ? [{ sound: 'storm', gain: 1, pan: 0, delay: 0, rate: 1 }] : [];
    default:
      return [];
  }
}

/** The sounds a match with these trainers will need first: their moves, specials and the common effects. */
export function matchSounds(actors) {
  const moves = new Set();
  for (const a of actors) {
    if (moveSound(a.move)) moves.add(moveSound(a.move));
    if (moveSound(a.specialMove)) moves.add(moveSound(a.specialMove));
  }
  const common = ['hit', 'hitSuper', 'hitWeak', 'dodge', 'cut', 'ko', 'throw', 'sendOut', 'recall', 'ballIn', 'wobble', 'caught', 'breakOut', 'pickup', 'heal', 'evolve', 'strike'];
  return [...common, ...moves];
}
