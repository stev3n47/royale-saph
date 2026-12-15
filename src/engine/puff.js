// Puffing a flat sprite into a volume, for the sprite-stacking preview (?look=stack): each opaque pixel gets a
// thickness, deepest in the middle of the body and thin at its edges, like a pillow, so a sprite frame can be
// drawn as a stack of slices (engine/stackCard.js). Each pixel also gets the colour of the body around it, with
// outlines and thin detail lines left out, for the inside of the volume: lines stay on its skin and do not smear
// over its top. Pure: no three.js.

/** How the puff is shaped: the deepest point's share of the widest body, its cap in pixels, the edge's slope. */
export const PUFF = Object.freeze({ share: 0.55, max: 9, slope: 1.25 });

/**
 * Distance from each opaque pixel of the frame at (`x0`, `y0`), `fw` x `fh`, of an RGBA image `width` wide to
 * the nearest transparent pixel or the frame's edge, in pixels (a 3-4 chamfer: within a few per cent of true
 * distance). 0 where transparent. Returned frame-sized, row by row from the top.
 */
export function distanceField(rgba, width, x0, y0, fw, fh) {
  const INF = 1e9;
  const d = new Float64Array(fw * fh);
  for (let y = 0; y < fh; y++) {
    for (let x = 0; x < fw; x++) d[y * fw + x] = rgba[((y0 + y) * width + x0 + x) * 4 + 3] >= 128 ? INF : 0;
  }
  const at = (x, y) => (x < 0 || y < 0 || x >= fw || y >= fh ? 0 : d[y * fw + x]);
  for (let y = 0; y < fh; y++) {
    for (let x = 0; x < fw; x++) {
      const i = y * fw + x;
      if (!d[i]) continue;
      d[i] = Math.min(d[i], at(x - 1, y) + 3, at(x, y - 1) + 3, at(x - 1, y - 1) + 4, at(x + 1, y - 1) + 4);
    }
  }
  for (let y = fh - 1; y >= 0; y--) {
    for (let x = fw - 1; x >= 0; x--) {
      const i = y * fw + x;
      if (!d[i]) continue;
      d[i] = Math.min(d[i], at(x + 1, y) + 3, at(x, y + 1) + 3, at(x + 1, y + 1) + 4, at(x - 1, y + 1) + 4);
    }
  }
  const out = new Float32Array(fw * fh);
  for (let i = 0; i < d.length; i++) out[i] = d[i] / 3;
  return out;
}

/**
 * Half the depth of a pixel `distance` pixels in from the edge, for a body whose deepest point is `radius`: a
 * round pillow, its slope near the edge capped so thin parts (arms, ears, tails) stay slim. At least 1.
 */
export function thicknessAt(distance, radius) {
  if (distance <= 0) return 0;
  const k = 1 - Math.min(distance, radius) / radius;
  return Math.max(1, Math.min(radius * Math.sqrt(1 - k * k), PUFF.slope * distance));
}

/** Flags: the pixel is an outline open only above, or only below (or both), not to its sides. */
export const OPEN_UP = 1;
export const OPEN_DOWN = 2;

/**
 * Puffs every `fw` x `fh` frame of an RGBA sheet `width` x `height`. Returns { data, thickness }: `data` is RGBA
 * per pixel, with rows from the bottom of the image up (a sprite texture's flipY order), holding the colour just
 * inside an outline pixel (its own colour elsewhere) and, in alpha, the pixel's half-depth in quarter pixels
 * (0-63) plus 64 x its OPEN_ flags; `thickness` is the deepest half-depth of the sheet.
 */
export function puffSheet(rgba, width, height, fw, fh) {
  const data = new Uint8Array(width * height * 4);
  const columns = Math.max(1, Math.floor(width / fw));
  const rows = Math.max(1, Math.floor(height / fh));
  const fields = [];
  let deepest = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < columns; c++) {
      const field = distanceField(rgba, width, c * fw, r * fh, fw, fh);
      for (const v of field) if (v > deepest) deepest = v;
      fields.push(field);
    }
  }
  const radius = Math.max(1, Math.min(PUFF.max, deepest * PUFF.share));
  let thickness = 0;
  const opaque = (x, y) => rgba[(y * width + x) * 4 + 3] >= 128;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < columns; c++) {
      const field = fields[r * columns + c];
      const x0 = c * fw;
      const y0 = r * fh;
      const inFrame = (x, y) => x >= 0 && y >= 0 && x < fw && y < fh;
      const open = (x, y) => !inFrame(x, y) || !opaque(x0 + x, y0 + y);
      // The body's colour at each pixel inside the outline: the commonest colour of the 3 x 3 around it, which
      // leaves out lines a pixel or two wide. Each outline pixel then takes it from the nearest such pixel.
      const inside = new Uint8Array(fw * fh);
      for (let y = 0; y < fh; y++) {
        for (let x = 0; x < fw; x++) {
          if (field[y * fw + x] && !open(x - 1, y) && !open(x + 1, y) && !open(x, y - 1) && !open(x, y + 1)) inside[y * fw + x] = 1;
        }
      }
      const source = new Int32Array(fw * fh).fill(-1);
      let queue = [];
      const votes = new Map();
      for (let y = 0; y < fh; y++) {
        for (let x = 0; x < fw; x++) {
          if (!inside[y * fw + x]) continue;
          votes.clear();
          let pick = (y0 + y) * width + x0 + x;
          let most = 0;
          for (let ny = y - 1; ny <= y + 1; ny++) {
            for (let nx = x - 1; nx <= x + 1; nx++) {
              if (!inFrame(nx, ny) || !inside[ny * fw + nx]) continue;
              const at = (y0 + ny) * width + x0 + nx;
              const colour = (rgba[at * 4] << 16) | (rgba[at * 4 + 1] << 8) | rgba[at * 4 + 2];
              const n = (votes.get(colour) ?? 0) + 1;
              votes.set(colour, n);
              // A tie keeps the pixel's own colour, which is counted first only when it is the centre.
              if (n > most || (n === most && nx === x && ny === y)) {
                most = n;
                pick = at;
              }
            }
          }
          source[y * fw + x] = pick;
          queue.push(y * fw + x);
        }
      }
      while (queue.length) {
        const next = [];
        for (const i of queue) {
          const x = i % fw;
          const y = (i - x) / fw;
          for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
            if (!inFrame(nx, ny)) continue;
            const j = ny * fw + nx;
            if (!field[j] || source[j] >= 0) continue;
            source[j] = source[i];
            next.push(j);
          }
        }
        queue = next;
      }
      for (let y = 0; y < fh; y++) {
        for (let x = 0; x < fw; x++) {
          const i = y * fw + x;
          if (!field[i]) continue;
          const t = thicknessAt(field[i], radius);
          if (t > thickness) thickness = t;
          const sideOpen = open(x - 1, y) || open(x + 1, y);
          const flags = sideOpen ? 0 : (open(x, y - 1) ? OPEN_UP : 0) | (open(x, y + 1) ? OPEN_DOWN : 0);
          const from = (source[i] >= 0 ? source[i] : (y0 + y) * width + x0 + x) * 4;
          const out = ((height - 1 - (y0 + y)) * width + x0 + x) * 4;
          data[out] = rgba[from];
          data[out + 1] = rgba[from + 1];
          data[out + 2] = rgba[from + 2];
          data[out + 3] = Math.min(63, Math.round(t * 4)) + flags * 64;
        }
      }
    }
  }
  return { data, thickness };
}

/** A pixel's half-depth and flags from puffSheet()'s alpha byte. */
export function decodePuff(alpha) {
  return { thickness: (alpha % 64) / 4, flags: Math.floor(alpha / 64) };
}

/**
 * The opaque span of each row of a frame, from puffSheet()'s `data` (bottom-up rows) of a sheet `width` x
 * `height`: per row from the frame's top, [first column, one past the last, deepest half-depth], or null.
 */
export function frameSpans(data, width, height, x0, y0, fw, fh) {
  const spans = [];
  for (let y = 0; y < fh; y++) {
    const row = height - 1 - (y0 + y);
    let first = -1;
    let last = -1;
    let deepest = 0;
    for (let x = 0; x < fw; x++) {
      const alpha = data[(row * width + x0 + x) * 4 + 3];
      if (!alpha) continue;
      if (first < 0) first = x;
      last = x;
      const t = (alpha % 64) / 4;
      if (t > deepest) deepest = t;
    }
    spans.push(first < 0 ? null : [first, last + 1, deepest]);
  }
  return spans;
}
