// Art from the pokemon-arena project (https://github.com/stev3n47/pokemon-arena), loaded at runtime from GitHub at
// a pinned commit and never stored in this repository: Gen 4 overworld trainers, cut into SpriteCollab's layout
// (8 facings, Walk and Idle). Ripped from Pokémon HeartGold/SoulSilver and Platinum (Game Freak, Nintendo, Creatures)
// by Dragoon and spaceemotion, from The Spriters Resource. THREE-free.

export const ARENA = {
  repository: 'https://github.com/stev3n47/pokemon-arena',
  commit: '74cc3fda3d75253369d42f947e4fd653d5cd1cd1',
};

/** A file in pokemon-arena at the pinned commit. */
export function arenaUrl(path) {
  return `https://raw.githubusercontent.com/stev3n47/pokemon-arena/${ARENA.commit}/${path}`;
}

/** A trainer's sprite folder, ending in '/'. */
export const trainerDir = (id) => arenaUrl(`trainers/sprite/${id}/`);

/** The trainers' animations: standing and walking, nothing else. */
export const TRAINER_ROLES = { idle: ['Idle', 'Walk'], walk: ['Walk', 'Idle'] };

/**
 * Every trainer class, by pokemon-arena's id: [id, class, game]. HGSS sprites are HeartGold/SoulSilver's, the
 * rest Platinum's.
 */
export const GEN4_TRAINERS = Object.freeze([
  ['30001', 'Youngster', 'hgss'],
  ['30002', 'Lass', 'pt'],
  ['30003', 'Bug Catcher', 'hgss'],
  ['30004', 'Hiker', 'pt'],
  ['30005', 'Fisherman', 'pt'],
  ['30006', 'Camper', 'pt'],
  ['30007', 'Picnicker', 'pt'],
  ['30008', 'Black Belt', 'pt'],
  ['30009', 'Swimmer', 'hgss'],
  ['30010', 'Swimmer', 'pt'],
  ['30011', 'Beauty', 'hgss'],
  ['30012', 'Gentleman', 'pt'],
  ['30013', 'Hex Maniac', 'hgss'],
  ['30014', 'Ace Trainer', 'hgss'],
  ['30015', 'Ace Trainer', 'hgss'],
  ['30016', 'Psychic', 'pt'],
  ['30017', 'Sailor', 'pt'],
  ['30018', 'Rich Boy', 'pt'],
  ['30019', 'Pokéfan', 'pt'],
  ['30020', 'Pokéfan', 'pt'],
  ['30021', 'Ruin Maniac', 'pt'],
  ['30022', 'School Kid', 'pt'],
  ['30023', 'Ninja Boy', 'pt'],
  ['30024', 'Tuber', 'pt'],
  ['30025', 'Artist', 'pt'],
  ['30026', 'Cameraman', 'pt'],
].map(([id, name, game]) => Object.freeze({ id, name, game })));

/** The selectable cast: a name and a trainer class each. The rest of the classes are the bots'. */
export const SPRITE_CAST = Object.freeze([
  ['Kai', '30001'],
  ['Mira', '30002'],
  ['Theo', '30014'],
  ['Juno', '30015'],
  ['Rex', '30008'],
  ['Lumi', '30011'],
  ['Pip', '30003'],
  ['Sora', '30007'],
  ['Hex', '30013'],
]);
