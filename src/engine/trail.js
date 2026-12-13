// A breadcrumb trail of where someone walked, for followers: the point a given distance back along the
// path is always somewhere they could stand, so a follower never cuts through a tree or a wall.

/**
 * @param {number} [maxPoints] - breadcrumbs kept; with `minStep` this bounds how far back the trail reaches
 * @param {number} [minStep] - distance between breadcrumbs, in world units
 */
export function createTrail(maxPoints = 96, minStep = 0.05) {
  const xs = new Float64Array(maxPoints);
  const ys = new Float64Array(maxPoints);
  let start = 0; // index of the oldest breadcrumb
  let count = 0;
  let headX = 0;
  let headY = 0;

  const at = (k) => (start + k) % maxPoints; // k = 0 is the oldest

  return {
    get length() {
      return count;
    },
    /** Forgets the past: the trail is just (x, y). */
    reset(x, y) {
      start = 0;
      count = 1;
      xs[0] = headX = x;
      ys[0] = headY = y;
    },
    /** The walker is now at (x, y). */
    push(x, y) {
      if (count === 0) return this.reset(x, y);
      headX = x;
      headY = y;
      const last = at(count - 1);
      if (Math.hypot(x - xs[last], y - ys[last]) < minStep) return;
      if (count < maxPoints) count++;
      else start = (start + 1) % maxPoints;
      xs[at(count - 1)] = x;
      ys[at(count - 1)] = y;
    },
    /** The point `distance` back along the path from the walker, or the oldest one if the trail is shorter. */
    behind(distance, out = [0, 0]) {
      let x = headX;
      let y = headY;
      let left = distance;
      for (let k = count - 1; k >= 0; k--) {
        const i = at(k);
        const step = Math.hypot(xs[i] - x, ys[i] - y);
        if (step >= left && step > 0) {
          const f = left / step;
          out[0] = x + (xs[i] - x) * f;
          out[1] = y + (ys[i] - y) * f;
          return out;
        }
        left -= step;
        x = xs[i];
        y = ys[i];
      }
      out[0] = x;
      out[1] = y;
      return out;
    },
  };
}
