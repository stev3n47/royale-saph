// Fixed-step simulation loop. The renderer calls advance(dt) once per frame; the
// simulation always steps in exact 1/60 s increments and the leftover fraction
// (alpha) is used to interpolate render positions between the last two steps.

export const STEP_HZ = 60;
export const STEP = 1 / STEP_HZ;

// Tolerance so float error in the accumulator never drops a step.
const EPSILON = 1e-9;

/**
 * @param {object} options
 * @param {(dt: number) => void} options.update - one simulation step
 * @param {number} [options.step] - step length in seconds
 * @param {number} [options.maxFrame] - longest frame time accepted, to avoid a spiral of death
 */
export function createFixedLoop({ update, step = STEP, maxFrame = 0.25 }) {
  let accumulator = 0;
  let totalSteps = 0;

  return {
    /** Feeds one frame's elapsed time. Returns the steps run and the interpolation alpha. */
    advance(dt) {
      if (dt > 0) accumulator += Math.min(dt, maxFrame);
      let steps = 0;
      while (accumulator + EPSILON >= step) {
        update(step);
        accumulator -= step;
        steps++;
      }
      if (accumulator < 0) accumulator = 0;
      totalSteps += steps;
      return { steps, alpha: Math.min(accumulator / step, 1) };
    },
    reset() {
      accumulator = 0;
    },
    get totalSteps() {
      return totalSteps;
    },
  };
}
