import { describe, expect, it } from 'vitest';
import { STEP, createFixedLoop } from '../../src/core/loop.js';

function run(frameTimes) {
  let steps = 0;
  const loop = createFixedLoop({ update: () => steps++ });
  let alpha = 0;
  for (const dt of frameTimes) alpha = loop.advance(dt).alpha;
  return { steps, alpha, loop };
}

describe('fixed-step loop', () => {
  it('runs exactly 60 steps per simulated second at any frame rate', () => {
    for (const hz of [30, 60, 75, 120, 144, 240]) {
      expect(run(Array(hz).fill(1 / hz)).steps).toBe(60);
    }
  });

  it('runs 600 steps over 10 s of uneven frames', () => {
    const frames = [];
    let total = 0;
    let i = 0;
    while (total < 10 - 1e-9) {
      const dt = Math.min([0.004, 0.0167, 0.031, 0.009, 0.022][i++ % 5], 10 - total);
      frames.push(dt);
      total += dt;
    }
    expect(run(frames).steps).toBe(600);
  });

  it('carries the remainder as an interpolation alpha', () => {
    const { steps, alpha } = run([STEP * 2.5]);
    expect(steps).toBe(2);
    expect(alpha).toBeCloseTo(0.5, 6);
  });

  it('clamps long frames to avoid a spiral of death', () => {
    expect(run([2]).steps).toBe(15); // 0.25 s cap at 60 Hz
  });

  it('ignores zero and negative frame times', () => {
    expect(run([0, -1, Number.NaN]).steps).toBe(0);
  });
});
