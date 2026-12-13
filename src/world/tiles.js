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
  // Inside a house you can enter: walkable, but the room's walls and furniture are solid (map.rooms).
  FLOOR: 6,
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

/** Open ground outside: walkable and not inside a house. */
export function isOutdoorTile(tile) {
  return SOLID[tile] === 0 && tile !== TILE.FLOOR;
}
