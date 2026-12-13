// Loot: what lies inside the houses you can enter. Poké Balls and potions go in the bag, and potions heal when
// used; an X Speed is used on the spot. THREE-free.

/** Walking speed while an X Speed lasts, times the usual. */
export const X_SPEED_BOOST = 1.3;

/**
 * Every item, by id. `weight` is how often it turns up, against the others; `boost` is how many seconds an
 * item that works at once lasts; `heal` is how much health a potion gives back. `colour` is for the HUD.
 */
export const ITEMS = Object.freeze({
  pokeBall: { name: 'Poké Ball', weight: 30, colour: '#e23b35' },
  greatBall: { name: 'Great Ball', weight: 14, colour: '#3b7be2' },
  ultraBall: { name: 'Ultra Ball', weight: 5, colour: '#f2c230' },
  potion: { name: 'Potion', weight: 22, colour: '#9b5fd6', heal: 25 },
  superPotion: { name: 'Super Potion', weight: 10, colour: '#f08a2c', heal: 60 },
  xSpeed: { name: 'X Speed', weight: 12, colour: '#3fb4e8', boost: 12 },
});

export const ITEM_IDS = Object.freeze(Object.keys(ITEMS));
/** The potions, smallest first. */
export const POTIONS = Object.freeze(ITEM_IDS.filter((id) => ITEMS[id].heal).sort((a, b) => ITEMS[a].heal - ITEMS[b].heal));

/**
 * The potion to use from `bag` when `missing` health short: the smallest that makes up all of it, else the
 * biggest there is. Null with none in the bag or nothing to heal.
 */
export function choosePotion(bag, missing) {
  if (missing <= 0) return null;
  const held = POTIONS.filter((id) => bag[id] > 0);
  return held.find((id) => ITEMS[id].heal >= missing) ?? held[held.length - 1] ?? null;
}
const TOTAL_WEIGHT = ITEM_IDS.reduce((sum, id) => sum + ITEMS[id].weight, 0);

/** An item id drawn by weight from `rng`. */
export function rollItem(rng) {
  let roll = rng.next() * TOTAL_WEIGHT;
  for (const id of ITEM_IDS) {
    roll -= ITEMS[id].weight;
    if (roll < 0) return id;
  }
  return ITEM_IDS[ITEM_IDS.length - 1];
}
