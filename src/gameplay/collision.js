// Circle-versus-tile collision for actors. Solid tiles (water, buildings, trees)
// are unit squares [tx, tx + 1] x [ty, ty + 1]. THREE-free.
import { isSolidAt } from '../world/mapGen.js';

const SKIN = 1e-4; // actors rest this far outside walls, so they never count as overlapping

/** Penetration depth of a circle into one solid tile, or 0. */
function penetration(x, y, r, tx, ty) {
  const cx = Math.min(Math.max(x, tx), tx + 1);
  const cy = Math.min(Math.max(y, ty), ty + 1);
  const dx = x - cx;
  const dy = y - cy;
  const d2 = dx * dx + dy * dy;
  if (d2 >= r * r) return 0;
  return r - Math.sqrt(d2);
}

/** True if a circle at (x, y) overlaps any solid tile by more than `tolerance`. */
export function overlapsSolid(map, x, y, r, tolerance = 1e-6) {
  const tx0 = Math.floor(x - r);
  const tx1 = Math.floor(x + r);
  const ty0 = Math.floor(y - r);
  const ty1 = Math.floor(y + r);
  for (let ty = ty0; ty <= ty1; ty++) {
    for (let tx = tx0; tx <= tx1; tx++) {
      if (isSolidAt(map, tx, ty) && penetration(x, y, r, tx, ty) > tolerance) return true;
    }
  }
  return false;
}

/** Pushes a circle out of nearby solid tiles. Mutates and returns `pos`. */
export function resolveCircle(map, pos, r) {
  for (let iteration = 0; iteration < 4; iteration++) {
    let moved = false;
    const tx0 = Math.floor(pos.x - r);
    const tx1 = Math.floor(pos.x + r);
    const ty0 = Math.floor(pos.y - r);
    const ty1 = Math.floor(pos.y + r);
    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        if (!isSolidAt(map, tx, ty)) continue;
        const cx = Math.min(Math.max(pos.x, tx), tx + 1);
        const cy = Math.min(Math.max(pos.y, ty), ty + 1);
        const dx = pos.x - cx;
        const dy = pos.y - cy;
        const d2 = dx * dx + dy * dy;
        if (d2 >= r * r) continue;
        if (d2 > 1e-12) {
          const d = Math.sqrt(d2);
          const push = r - d + SKIN;
          pos.x += (dx / d) * push;
          pos.y += (dy / d) * push;
        } else {
          // Centre inside the tile: leave through the nearest edge.
          const exits = [
            [pos.x - tx, -1, 0], [tx + 1 - pos.x, 1, 0],
            [pos.y - ty, 0, -1], [ty + 1 - pos.y, 0, 1],
          ].sort((a, b) => a[0] - b[0]);
          const [dist, ex, ey] = exits[0];
          pos.x += ex * (dist + r + SKIN);
          pos.y += ey * (dist + r + SKIN);
        }
        moved = true;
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
