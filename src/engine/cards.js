// The card a trainer, Pokémon or ball is drawn on, in the look in use: a flat lit card (spriteCard.js), or a
// sprite-stacked one in the ?look=stack preview (stackCard.js). Both have the same API.
import { LOOK } from './look.js';
import { createSpriteCard } from './spriteCard.js';
import { createStackCard } from './stackCard.js';

/** A new card for the look in use. */
export function createCard(options) {
  return LOOK.stacked ? createStackCard(options) : createSpriteCard(options);
}
