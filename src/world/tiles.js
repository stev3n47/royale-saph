// Tile ids shared by map generation, simulation and rendering. THREE-free.
// 1 tile = 1 world unit = 32 texels (PPU = 32).

export const MAP_SIZE = 160;

export const TILE = Object.freeze({
  WATER: 0,
  GRASS: 1,
  PATH: 2,
  TALL_GRASS: 3,
  BUILDING: 4,
  TREE: 5,
});

const SOLID = new Uint8Array(8);
SOLID[TILE.WATER] = 1;
SOLID[TILE.BUILDING] = 1;
SOLID[TILE.TREE] = 1;

export function isSolidTile(tile) {
  return SOLID[tile] === 1;
}

export function isWalkableTile(tile) {
  return SOLID[tile] === 0;
}
