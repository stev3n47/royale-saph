// The move each partner uses in battle: one per type, after the partner's first type. Every move is a shot
// the simulation flies until it hits a trainer, a wall or a tree, or runs out of range; a close-range move
// (`melee`) is a short, quick one. THREE-free.
//
// `speed` in units a second, `range` in units, `damage` in health a hit before the type matchup, `cooldown`
// in seconds between uses, `radius` in units around the shot that count as a hit. `shots` fan out `spread`
// radians apart. `look` tells the view how to draw the shot and its hit.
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

/** The id (a key of MOVES) of the move a partner of `types`, primary first, uses. */
export function moveFor(types) {
  return types[0] in MOVES ? types[0] : 'normal';
}

/** The longest any move reaches. */
export const MAX_RANGE = Math.max(...Object.values(MOVES).map((m) => m.range));

/** What a trainer brings to battle with the partner of National Dex number `dex`: { dex, types, move }. */
export function partnerFor(dex) {
  const types = typesOf(dex);
  return { dex, types, move: moveFor(types) };
}
