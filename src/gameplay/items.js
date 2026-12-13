// Loot: what lies inside the houses you can enter. Poké Balls and potions go in the bag; an X Speed is used
// on the spot. THREE-free.

/** Walking speed while an X Speed lasts, times the usual. */
export const X_SPEED_BOOST = 1.3;

/**
 * Every item, by id. `weight` is how often it turns up, against the others; `boost` is how many seconds an
 * item that works at once lasts. `colour` is for the HUD.
 */
export const ITEMS = Object.freeze({
  pokeBall: { name: 'Poké Ball', weight: 30, colour: '#e23b35' },
  greatBall: { name: 'Great Ball', weight: 14, colour: '#3b7be2' },
  ultraBall: { name: 'Ultra Ball', weight: 5, colour: '#f2c230' },
  potion: { name: 'Potion', weight: 22, colour: '#9b5fd6' },
  superPotion: { name: 'Super Potion', weight: 10, colour: '#f08a2c' },
  xSpeed: { name: 'X Speed', weight: 12, colour: '#3fb4e8', boost: 12 },
});

export const ITEM_IDS = Object.freeze(Object.keys(ITEMS));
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
