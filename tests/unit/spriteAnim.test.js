import { describe, expect, it } from 'vitest';
import { keyOutPixels } from '../../src/assets/keyout.js';
import { tryStartRoll, ROLL_COOLDOWN, ROLL_DURATION } from '../../src/gameplay/player.js';
import {
  DIRECTION_ORDERS,
  facing8Index,
  frameOffset,
  frameSize,
  pmdColumn,
  pmdRow,
  snapToTexel,
  trainerColumn,
  trainerRow,
} from '../../src/engine/spriteAnim.js';

const trainer = { walkCycle: [1, 0, 2, 0], idleColumn: 0, fps: 8 };

describe('sprite UV helper', () => {
  it('maps rowIndex 0 ("down") to the top row of the sheet', () => {
    expect(trainerRow('down')).toBe(0);
    expect(frameOffset(0, 0, 3, 4)).toEqual({ x: 0, y: 3 / 4 });
    expect(frameOffset(2, 3, 3, 4)).toEqual({ x: 2 / 3, y: 0 });
    for (const rows of [1, 4, 8]) expect(frameOffset(0, 0, 4, rows).y).toBe((rows - 1) / rows);
  });

  it('follows the trainer4 and pmd8 direction orders', () => {
    expect(DIRECTION_ORDERS.trainer4.map(trainerRow)).toEqual([0, 1, 2, 3]);
    expect(facing8Index(0, 1)).toBe(0); // down
    expect(facing8Index(1, 1)).toBe(1); // downRight
    expect(facing8Index(1, 0)).toBe(2); // right
    expect(facing8Index(1, -1)).toBe(3); // upRight
    expect(facing8Index(0, -1)).toBe(4); // up
    expect(facing8Index(-1, -1)).toBe(5); // upLeft
    expect(facing8Index(-1, 0)).toBe(6); // left
    expect(facing8Index(-1, 1)).toBe(7); // downLeft
    expect(pmdRow(1, 5)).toBe(0); // one-row anims serve every facing
    expect(pmdRow(8, 5)).toBe(5);
  });

  it('snaps to idleColumn when idle, whatever the animation time', () => {
    for (const time of [0, 0.13, 7.77]) expect(trainerColumn(trainer, false, time)).toBe(trainer.idleColumn);
    expect(trainerColumn({ ...trainer, idleColumn: 2 }, false, 1.3)).toBe(2);
  });

  it('steps through walkCycle at fps while moving', () => {
    const frames = [0, 0.125, 0.25, 0.375, 0.5].map((t) => trainerColumn(trainer, true, t));
    expect(frames).toEqual([1, 0, 2, 0, 1]);
  });

  it('plays PMD durations in 1/60 s ticks', () => {
    expect([0, 3, 4, 9, 10, 12].map((t) => pmdColumn([4, 6, 2], t))).toEqual([0, 0, 1, 1, 2, 0]);
  });

  it('sizes quads at 32 texels per unit and snaps to texels', () => {
    expect(frameSize(32, 64)).toEqual({ width: 1, height: 2 });
    expect(snapToTexel(1.01)).toBe(1);
    expect(snapToTexel(1.02)).toBe(1 + 1 / 32);
  });
});

describe('dodge roll', () => {
  it('dashes for 0.35 s and then waits out a 1 s cooldown', () => {
    const actor = { facing: 'left', rollTime: 0, rollCooldown: 0, intent: { mx: 0, my: 0 } };
    expect(ROLL_DURATION).toBe(0.35);
    expect(ROLL_COOLDOWN).toBe(1);
    expect(tryStartRoll(actor)).toBe(true);
    expect([actor.rollDirX, actor.rollDirY]).toEqual([-1, 0]);
    expect(tryStartRoll(actor)).toBe(false);
  });
});

describe('colour key', () => {
  it('keys out an opaque background taken from the corners', () => {
    const w = 3;
    const h = 3;
    const data = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) data.set([255, 0, 255, 255], i * 4);
    data.set([10, 200, 30, 255], 4 * 4); // centre pixel
    expect(keyOutPixels(data, w, h)).toBe(true);
    expect(data[3]).toBe(0);
    expect(data[4 * 4 + 3]).toBe(255);
  });

  it('leaves sheets that already have transparency alone', () => {
    const data = new Uint8ClampedArray(4 * 4 * 4);
    expect(keyOutPixels(data, 4, 4)).toBe(false);
  });
});
