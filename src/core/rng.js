// Seeded randomness. Everything that must replay identically (map, spawns, bots)
// draws from an rng built here, never from Math.random().

/** mulberry32: a fast 32-bit PRNG. Returns floats in [0, 1). */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** FNV-1a 32-bit hash of a string. */
export function hashString(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Mix a seed with a salt so independent systems get independent streams. */
export function deriveSeed(seed, salt) {
  let h = (seed ^ hashString(String(salt))) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return (h ^ (h >>> 16)) >>> 0;
}

export function createRng(seed) {
  const next = mulberry32(seed);
  return {
    seed: seed >>> 0,
    next,
    range: (min, max) => min + (max - min) * next(),
    int: (min, maxInclusive) => min + Math.floor(next() * (maxInclusive - min + 1)),
    pick: (list) => list[Math.floor(next() * list.length)],
    chance: (p) => next() < p,
    fork: (salt) => createRng(deriveSeed(seed, salt)),
  };
}

/**
 * Reads ?seed= from a query string. Digits are used as-is; any other text is hashed.
 * Without a seed the current time is used, so each match differs.
 */
export function parseSeed(search, now = Date.now()) {
  const raw = new URLSearchParams(search).get('seed');
  if (raw === null || raw.trim() === '') return now >>> 0;
  if (/^\d+$/.test(raw.trim())) return Number(raw.trim()) >>> 0;
  return hashString(raw.trim());
}
