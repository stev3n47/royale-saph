// Circle-versus-box collision for actors. Solid tiles (water, buildings, trees) are unit squares
// [tx, tx + 1] x [ty, ty + 1]; inside a house you can enter (FLOOR tiles), the room's walls and
// furniture are the boxes (map.rooms[id].solids). THREE-free.
import { tileAt } from '../world/mapGen.js';
import { TILE, isSolidTile } from '../world/tiles.js';

const SKIN = 1e-4; // actors rest this far outside walls, so they never count as overlapping

/** Penetration depth of a circle into the box [x0, x1] x [y0, y1], or 0. */
function penetration(x, y, r, x0, y0, x1, y1) {
  const cx = Math.min(Math.max(x, x0), x1);
  const cy = Math.min(Math.max(y, y0), y1);
  const dx = x - cx;
  const dy = y - cy;
  const d2 = dx * dx + dy * dy;
  if (d2 >= r * r) return 0;
  return r - Math.sqrt(d2);
}

/** Pushes `pos` out of one box. Returns true if it moved. */
function pushOut(pos, r, x0, y0, x1, y1) {
  const cx = Math.min(Math.max(pos.x, x0), x1);
  const cy = Math.min(Math.max(pos.y, y0), y1);
  const dx = pos.x - cx;
  const dy = pos.y - cy;
  const d2 = dx * dx + dy * dy;
  if (d2 >= r * r) return false;
  if (d2 > 1e-12) {
    const d = Math.sqrt(d2);
    const push = r - d + SKIN;
    pos.x += (dx / d) * push;
    pos.y += (dy / d) * push;
  } else {
    // Centre inside the box: leave through the nearest edge.
    let dist = pos.x - x0;
    let ex = -1;
    let ey = 0;
    if (x1 - pos.x < dist) [dist, ex, ey] = [x1 - pos.x, 1, 0];
    if (pos.y - y0 < dist) [dist, ex, ey] = [pos.y - y0, 0, -1];
    if (y1 - pos.y < dist) [dist, ex, ey] = [y1 - pos.y, 0, 1];
    pos.x += ex * (dist + r + SKIN);
    pos.y += ey * (dist + r + SKIN);
  }
  return true;
}

// Rooms already tested in the current query: a circle can touch a room's tiles more than once.
const seen = [];

/** True if a circle at (x, y) overlaps any solid tile, wall or piece of furniture by more than `tolerance`. */
export function overlapsSolid(map, x, y, r, tolerance = 1e-6) {
  const tx0 = Math.floor(x - r);
  const tx1 = Math.floor(x + r);
  const ty0 = Math.floor(y - r);
  const ty1 = Math.floor(y + r);
  seen.length = 0;
  for (let ty = ty0; ty <= ty1; ty++) {
    for (let tx = tx0; tx <= tx1; tx++) {
      const tile = tileAt(map, tx, ty);
      if (isSolidTile(tile)) {
        if (penetration(x, y, r, tx, ty, tx + 1, ty + 1) > tolerance) return true;
      } else if (tile === TILE.FLOOR) {
        const id = map.roomIndex[ty * map.size + tx];
        if (seen.includes(id)) continue;
        seen.push(id);
        for (const b of map.rooms[id].solids) {
          if (penetration(x, y, r, b[0], b[1], b[2], b[3]) > tolerance) return true;
        }
      }
    }
  }
  return false;
}

/** Pushes a circle out of nearby solid tiles, walls and furniture. Mutates and returns `pos`. */
export function resolveCircle(map, pos, r) {
  for (let iteration = 0; iteration < 4; iteration++) {
    let moved = false;
    const tx0 = Math.floor(pos.x - r);
    const tx1 = Math.floor(pos.x + r);
    const ty0 = Math.floor(pos.y - r);
    const ty1 = Math.floor(pos.y + r);
    seen.length = 0;
    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        const tile = tileAt(map, tx, ty);
        if (isSolidTile(tile)) {
          if (pushOut(pos, r, tx, ty, tx + 1, ty + 1)) moved = true;
        } else if (tile === TILE.FLOOR) {
          const id = map.roomIndex[ty * map.size + tx];
          if (seen.includes(id)) continue;
          seen.push(id);
          for (const b of map.rooms[id].solids) {
            if (pushOut(pos, r, b[0], b[1], b[2], b[3])) moved = true;
          }
        }
      }
    }
    if (!moved) break;
  }
  return pos;
}

/**
 * Moves a circle by (dx, dy), one axis at a time so it slides along walls.
 * If the result still overlaps a wall, the circle stays where it started.
 */
export function moveCircle(map, pos, dx, dy, r) {
  const startX = pos.x;
  const startY = pos.y;
  pos.x += dx;
  resolveCircle(map, pos, r);
  pos.y += dy;
  resolveCircle(map, pos, r);
  if (overlapsSolid(map, pos.x, pos.y, r)) {
    pos.x = startX;
    pos.y = startY;
  }
  return pos;
}
