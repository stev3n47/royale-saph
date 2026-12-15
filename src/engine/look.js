// Which way the world is drawn. The HD-2D look of flat lit cards is the game's look; `?look=stack` swaps in a
// preview of sprite stacking (2.5D slice stacking): trees and tall grass built from voxels and drawn as stacks
// of horizontal slices, and trainers, Pokémon and balls puffed out of their sprite frames into the same kind of
// stack. Set once by main.js before anything is built; read by the builders that draw either way.

/** The look in use: `stacked` is true for the sprite-stacking preview. */
export const LOOK = { stacked: false };

/** The look a page address asks for: 'stack' for `?look=stack`, else 'card'. */
export function lookFromSearch(search = '') {
  return new URLSearchParams(search).get('look') === 'stack' ? 'stack' : 'card';
}
