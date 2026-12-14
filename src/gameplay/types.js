// The eighteen types and how they fare against each other, as in the main series since generation 6.
// In a battle royale a matchup should sway a fight, not settle it, so the multipliers are gentler than the
// games' (see DAMAGE_FACTOR). THREE-free.

/** In PokeAPI's order, which scripts/build-species-types.mjs relies on. */
export const TYPES = Object.freeze([
  'normal', 'fighting', 'flying', 'poison', 'ground', 'rock', 'bug', 'ghost', 'steel',
  'fire', 'water', 'grass', 'electric', 'psychic', 'ice', 'dragon', 'dark', 'fairy',
]);

/** Per attacking type: the types it is super effective against, not very effective against, and can't touch. */
const CHART = {
  normal: { super: [], weak: ['rock', 'steel'], none: ['ghost'] },
  fighting: { super: ['normal', 'rock', 'steel', 'ice', 'dark'], weak: ['flying', 'poison', 'bug', 'psychic', 'fairy'], none: ['ghost'] },
  flying: { super: ['fighting', 'bug', 'grass'], weak: ['rock', 'steel', 'electric'], none: [] },
  poison: { super: ['grass', 'fairy'], weak: ['poison', 'ground', 'rock', 'ghost'], none: ['steel'] },
  ground: { super: ['poison', 'rock', 'steel', 'fire', 'electric'], weak: ['bug', 'grass'], none: ['flying'] },
  rock: { super: ['flying', 'bug', 'fire', 'ice'], weak: ['fighting', 'ground', 'steel'], none: [] },
  bug: { super: ['grass', 'psychic', 'dark'], weak: ['fighting', 'flying', 'poison', 'ghost', 'steel', 'fire', 'fairy'], none: [] },
  ghost: { super: ['ghost', 'psychic'], weak: ['dark'], none: ['normal'] },
  steel: { super: ['rock', 'ice', 'fairy'], weak: ['steel', 'fire', 'water', 'electric'], none: [] },
  fire: { super: ['bug', 'steel', 'grass', 'ice'], weak: ['rock', 'fire', 'water', 'dragon'], none: [] },
  water: { super: ['ground', 'rock', 'fire'], weak: ['water', 'grass', 'dragon'], none: [] },
  grass: { super: ['ground', 'rock', 'water'], weak: ['flying', 'poison', 'bug', 'steel', 'fire', 'grass', 'dragon'], none: [] },
  electric: { super: ['flying', 'water'], weak: ['grass', 'electric', 'dragon'], none: ['ground'] },
  psychic: { super: ['fighting', 'poison'], weak: ['steel', 'psychic'], none: ['dark'] },
  ice: { super: ['flying', 'ground', 'grass', 'dragon'], weak: ['steel', 'fire', 'water', 'ice'], none: [] },
  dragon: { super: ['dragon'], weak: ['steel'], none: ['fairy'] },
  dark: { super: ['ghost', 'psychic'], weak: ['fighting', 'dark', 'fairy'], none: [] },
  fairy: { super: ['fighting', 'dragon', 'dark'], weak: ['poison', 'steel', 'fire'], none: [] },
};

/** The games' multiplier for a move of type `attack` against a Pokémon of the types `defend`: 0 to 4. */
export function effectiveness(attack, defend) {
  const row = CHART[attack];
  if (!row) return 1;
  let product = 1;
  for (const type of defend) {
    if (row.none.includes(type)) product *= 0;
    else if (row.super.includes(type)) product *= 2;
    else if (row.weak.includes(type)) product *= 0.5;
  }
  return product;
}

/** Damage multiplier by the games' one. Nothing is immune here: a fight never stalls. */
export const DAMAGE_FACTOR = Object.freeze({ 0: 0.35, 0.25: 0.5, 0.5: 0.7, 1: 1, 2: 1.5, 4: 1.8 });

/** 'super', 'weak' or 'normal': what the HUD says about a hit. */
export function effectLabel(multiplier) {
  return multiplier > 1 ? 'super' : multiplier < 1 ? 'weak' : 'normal';
}

/** The colours the series uses for each type, for the HUD and the moves' effects. */
export const TYPE_COLOURS = Object.freeze({
  normal: '#a8a77a', fighting: '#c22e28', flying: '#a98ff3', poison: '#a33ea1', ground: '#e2bf65', rock: '#b6a136',
  bug: '#a6b91a', ghost: '#735797', steel: '#b7b7ce', fire: '#ee8130', water: '#6390f0', grass: '#7ac74c',
  electric: '#f7d02c', psychic: '#f95587', ice: '#96d9d6', dragon: '#6f35fc', dark: '#705746', fairy: '#d685ad',
});
