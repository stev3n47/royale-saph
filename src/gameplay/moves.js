// The moves each partner uses in battle, after the partner's first type: its move, used as often as it likes,
// and its special (SPECIALS), once its trainer's special meter is full. Every move is a shot the simulation flies
// until it hits a trainer, a wall or a tree, or runs out of range; a close-range move (`melee`) is a short, quick
// one. THREE-free.
//
// `speed` in units a second, `range` in units, `damage` in health a hit before the type matchup, `cooldown`
// in seconds between uses, `radius` in units around the shot that count as a hit. `shots` fan out `spread`
// radians apart. `look` tells the view how to draw the shot and its hit.
//
// A special is one of five kinds. A `beam` is one big shot that goes through everyone in its way (`pierce`). A
// `barrage` fans out many shots. A `nova` sends shots out all around its trainer. A `rain` brings `strikes` down
// on the spot it aims at, one after another, each hitting everyone within `radius` of it: the first `delay`
// seconds after it is called, the rest `every` seconds apart. A `dash` throws its trainer forward for `dash`
// seconds behind a strike that goes through everyone in its way. Specials can't be cut down, and cut down any shot
// their strike meets. `fx` names the effect (engine/vfx/catalog.js) the view plays with it, at its trainer or, for
// a rain, where it falls.
import { typesOf } from './speciesTypes.js';

const shot = (name, type, look, stats = {}) =>
  Object.freeze({ name, type, look, speed: 12, range: 7, damage: 10, cooldown: 0.8, radius: 0.32, shots: 1, spread: 0, melee: false, ...stats });
const melee = (name, type, look, stats = {}) => shot(name, type, look, { speed: 14, range: 2.6, damage: 13, cooldown: 0.7, radius: 0.45, melee: true, ...stats });

export const MOVES = Object.freeze({
  normal: melee('Tackle', 'normal', 'slash'),
  fighting: melee('Karate Chop', 'fighting', 'slash'),
  flying: shot('Gust', 'flying', 'gust', { speed: 10, range: 6.5, radius: 0.48 }),
  poison: shot('Poison Sting', 'poison', 'sting', { speed: 14, damage: 9 }),
  ground: shot('Mud Shot', 'ground', 'mud', { speed: 10.5 }),
  rock: shot('Rock Throw', 'rock', 'rock', { speed: 9.5, range: 6.5, damage: 13, cooldown: 1, radius: 0.42 }),
  bug: melee('Bug Bite', 'bug', 'bite'),
  ghost: shot('Shadow Sneak', 'ghost', 'orb', { speed: 15, range: 5.5, damage: 10 }),
  steel: melee('Metal Claw', 'steel', 'slash'),
  fire: shot('Ember', 'fire', 'orb', { speed: 11 }),
  water: shot('Water Gun', 'water', 'orb', { speed: 12.5 }),
  grass: shot('Razor Leaf', 'grass', 'leaf', { damage: 6, shots: 2, spread: 0.16, cooldown: 0.85 }),
  electric: shot('Thunder Shock', 'electric', 'bolt', { speed: 17, range: 6.5, damage: 9, cooldown: 0.7 }),
  psychic: shot('Confusion', 'psychic', 'orb', { speed: 10, damage: 11, cooldown: 0.9, radius: 0.4 }),
  ice: shot('Ice Shard', 'ice', 'shard', { speed: 15, damage: 9 }),
  dragon: shot('Dragon Breath', 'dragon', 'orb', { speed: 10, range: 6, damage: 11, radius: 0.48 }),
  dark: melee('Bite', 'dark', 'bite'),
  fairy: shot('Fairy Wind', 'fairy', 'gust', { speed: 10, range: 6.5, radius: 0.48 }),
});

/** Each kind of special's stats, before its own. */
const KINDS = {
  beam: { speed: 16, range: 8.5, damage: 26, radius: 0.62, pierce: true },
  barrage: { speed: 12, range: 7.5, damage: 9, radius: 0.38, shots: 5, spread: 0.2 },
  nova: { speed: 9, range: 3.8, damage: 14, radius: 0.46, shots: 12, spread: (Math.PI * 2) / 12 },
  rain: { speed: 0, range: 7, damage: 15, radius: 1.1, strikes: 3, delay: 0.55, every: 0.28 },
  dash: { speed: 15, range: 4.4, damage: 26, radius: 0.62, melee: true, pierce: true, dash: 0.3 },
};
const special = (name, type, kind, look, fx, stats = {}) => Object.freeze({ ...shot(name, type, look, KINDS[kind]), kind, fx, special: true, cooldown: 0, ...stats });

export const SPECIALS = Object.freeze({
  normal: special('Hyper Beam', 'normal', 'beam', 'orb', 'implosion'),
  fighting: special('Close Combat', 'fighting', 'dash', 'slash', 'uppercut'),
  flying: special('Brave Bird', 'flying', 'dash', 'gust', 'featherBurst'),
  poison: special('Sludge Wave', 'poison', 'nova', 'mud', 'acidSplash'),
  ground: special('Earthquake', 'ground', 'nova', 'rock', 'quake'),
  rock: special('Rock Slide', 'rock', 'rain', 'rock', 'earthSpike'),
  bug: special('X-Scissor', 'bug', 'dash', 'slash', 'doubleSlash'),
  ghost: special('Shadow Ball', 'ghost', 'beam', 'orb', 'shadowTendrils'),
  steel: special('Flash Cannon', 'steel', 'beam', 'orb', 'implosion'),
  fire: special('Fire Blast', 'fire', 'barrage', 'orb', 'fireRing'),
  water: special('Hydro Pump', 'water', 'beam', 'orb', 'waveCrash'),
  grass: special('Leaf Storm', 'grass', 'barrage', 'leaf', 'thorns', { shots: 7, spread: 0.16, damage: 7 }),
  electric: special('Thunder', 'electric', 'rain', 'bolt', 'lightningStrike'),
  psychic: special('Future Sight', 'psychic', 'rain', 'orb', 'starFall', { delay: 0.9 }),
  ice: special('Blizzard', 'ice', 'nova', 'shard', 'frostNova'),
  dragon: special('Draco Meteor', 'dragon', 'rain', 'orb', 'meteor', { strikes: 4, damage: 13 }),
  dark: special('Dark Pulse', 'dark', 'nova', 'orb', 'darkExplosion'),
  fairy: special('Moonblast', 'fairy', 'beam', 'orb', 'implosion'),
});

/** The id (a key of MOVES) of the move a partner of `types`, primary first, uses. */
export function moveFor(types) {
  return types[0] in MOVES ? types[0] : 'normal';
}

/** The id ('special:fire', a key of MOVE_INFO) of the special a partner of `types`, primary first, uses. */
export function specialFor(types) {
  return `special:${types[0] in SPECIALS ? types[0] : 'normal'}`;
}

/** Every move and special by id: MOVES' keys, and 'special:<type>' for SPECIALS. */
export const MOVE_INFO = Object.freeze({
  ...MOVES,
  ...Object.fromEntries(Object.entries(SPECIALS).map(([type, move]) => [`special:${type}`, move])),
});

/** The longest any move reaches (not specials). */
export const MAX_RANGE = Math.max(...Object.values(MOVES).map((m) => m.range));

/** What a trainer brings to battle with the partner of National Dex number `dex`: { dex, types, move, specialMove }. */
export function partnerFor(dex) {
  const types = typesOf(dex);
  return { dex, types, move: moveFor(types), specialMove: specialFor(types) };
}
