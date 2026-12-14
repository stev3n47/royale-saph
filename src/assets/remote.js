// Loading from other sites (GitHub's raw files): images with CORS, a time limit per request and a cap on
// requests in flight. THREE-free.

/**
 * Budget per request, counted from when it starts, not while it waits its turn: a match asks for dozens of
 * sprites at once, and on a slow device the last ones start well after the first.
 */
export const REQUEST_MS = 15000;

/** An image from `url`, decoded, with CORS so it can be drawn into textures and canvases. */
export async function loadImage(url) {
  const image = new Image();
  image.crossOrigin = 'anonymous';
  image.src = url;
  await image.decode();
  return image;
}

/** `promise`, or a rejection after `ms`. */
export function withTimeout(promise, ms) {
  let timer;
  return Promise.race([promise, new Promise((_, reject) => (timer = setTimeout(() => reject(new Error(`timed out after ${ms} ms`)), ms)))]).finally(() =>
    clearTimeout(timer),
  );
}

/** Wraps `fn` so that at most `limit` calls run at a time. */
export function limitConcurrency(fn, limit) {
  let running = 0;
  const queue = [];
  const next = () => {
    if (running >= limit || !queue.length) return;
    running++;
    const { args, resolve, reject } = queue.shift();
    Promise.resolve()
      .then(() => fn(...args))
      .then(resolve, reject)
      .finally(() => {
        running--;
        next();
      });
  };
  return (...args) =>
    new Promise((resolve, reject) => {
      queue.push({ args, resolve, reject });
      next();
    });
}
