// Sprite-sheet frame maths, kept THREE-free so it can be unit-tested in Node.
// Sheets are indexed with row 0 at the TOP. Textures keep flipY = true, so in UV
// space row 0 starts at offset.y = (rows - 1) / rows.

export const PPU = 32; // texels per world unit; 1 unit = 1 tile

export const DIRECTION_ORDERS = Object.freeze({
  trainer4: Object.freeze(['down', 'left', 'right', 'up']),
  pmd8: Object.freeze(['down', 'downRight', 'right', 'upRight', 'up', 'upLeft', 'left', 'downLeft']),
});

/** UV offset of a frame. Use with repeat = (1 / cols, 1 / rows). */
export function frameOffset(column, rowIndex, cols, rows) {
  return { x: column / cols, y: (rows - 1 - rowIndex) / rows };
}

/** Sheet row for a four-way facing in the trainer4 order. */
export function trainerRow(facing) {
  const row = DIRECTION_ORDERS.trainer4.indexOf(facing);
  return row < 0 ? 0 : row;
}

/**
 * Column to show for a trainer: walkCycle frames at `fps` while moving,
 * and exactly `idleColumn` when standing still.
 */
export function trainerColumn(trainer, moving, animTime) {
  if (!moving) return trainer.idleColumn;
  const cycle = trainer.walkCycle;
  const frame = Math.floor(Math.max(0, animTime) * trainer.fps) % cycle.length;
  return cycle[frame];
}

/** Eight-way index in the pmd8 order (0 = down) for a velocity with y pointing south. */
export function facing8Index(vx, vy) {
  if (Math.abs(vx) < 1e-6 && Math.abs(vy) < 1e-6) return 0;
  const octant = Math.round(Math.atan2(vx, vy) / (Math.PI / 4));
  return ((octant % 8) + 8) % 8;
}

/** Sheet row for a pmd8 anim; one-row anims use their only row for every facing. */
export function pmdRow(rows, dir8) {
  return rows === 1 ? 0 : dir8;
}

/** Column of a PMD-style anim after `ticks` 1/60 s ticks, looping over `durations`. */
export function pmdColumn(durations, ticks) {
  const total = durations.reduce((sum, d) => sum + d, 0);
  let t = ((Math.floor(ticks) % total) + total) % total;
  for (let i = 0; i < durations.length; i++) {
    if (t < durations[i]) return i;
    t -= durations[i];
  }
  return durations.length - 1;
}

/** World-space quad size for a frame of the given pixel size. */
export function frameSize(frameWidth, frameHeight) {
  return { width: frameWidth / PPU, height: frameHeight / PPU };
}

/** Snaps a world coordinate to the texel grid so sprites never shimmer between texels. */
export function snapToTexel(value) {
  return Math.round(value * PPU) / PPU;
}
