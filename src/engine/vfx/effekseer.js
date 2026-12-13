// Effekseer (https://effekseer.github.io, MIT) for the big, smooth glow effects drawn over the pixel art.
// The runtime (public/vendor/effekseer, v1.80.8) is a classic script plus WebAssembly. It loads in the
// background once a match is running, so it never holds up the menu or match start; until then, and if it
// fails, play() returns null and the caller carries on without the effect.
import { Pass } from 'three/addons/postprocessing/Pass.js';

export const RUNTIME_DIR = 'vendor/effekseer/';
export const LOAD_TIMEOUT_MS = 12000;

let runtimePromise = null;

function withTimeout(promise, ms, what) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${what} timed out after ${ms} ms`)), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

/** Loads the runtime once per page. Resolves to the global `effekseer` namespace. */
export function loadEffekseerRuntime({ base = import.meta.env.BASE_URL, timeoutMs = LOAD_TIMEOUT_MS } = {}) {
  if (runtimePromise) return runtimePromise;
  const loading = new Promise((resolve, reject) => {
    const init = () => {
      const efk = window.effekseer;
      if (!efk) return reject(new Error('effekseer.min.js did not define window.effekseer'));
      efk.initRuntime(`${base}${RUNTIME_DIR}effekseer.wasm`, () => resolve(efk), () => reject(new Error('effekseer.wasm failed to start')));
    };
    if (window.effekseer) return init();
    const script = document.createElement('script');
    script.src = `${base}${RUNTIME_DIR}effekseer.min.js`;
    script.async = true;
    script.onload = init;
    script.onerror = () => reject(new Error('effekseer.min.js failed to load'));
    document.head.append(script);
  });
  runtimePromise = withTimeout(loading, timeoutMs, 'Effekseer runtime');
  runtimePromise.catch(() => {
    runtimePromise = null; // let a later match try again
  });
  return runtimePromise;
}

/**
 * @param {import('three').WebGLRenderer} renderer
 * @param {object} options
 * @param {Record<string, { src: string, scale?: number }>} options.effects
 * @param {string} options.effectBase - URL prefix for `src`; resources resolve relative to each effect
 */
export function createEffekseerLayer(renderer, { effects, effectBase, timeoutMs = LOAD_TIMEOUT_MS, loadRuntime = loadEffekseerRuntime }) {
  // runtime: whether our vendored runtime started; status: whether any effect can play.
  const report = { status: 'loading', runtime: 'loading', loaded: 0, failed: [] };
  const loaded = new Map();
  let efk = null;
  let context = null;
  let disposed = false;

  const ready = loadRuntime({ timeoutMs })
    .then((runtime) => {
      if (disposed) return;
      efk = runtime;
      efk.setImageCrossOrigin?.('anonymous');
      context = efk.createContext();
      context.init(renderer.getContext(), { instanceMaxCount: 4000, squareMaxCount: 10000 });
      // We restore three's view of the GL state ourselves (resetState), which is faster.
      context.setRestorationOfStatesFlag(false);
      renderer.resetState();
      report.runtime = 'ok';
      const jobs = Object.entries(effects).map(([name, def]) =>
        withTimeout(
          new Promise((resolve, reject) => {
            const effect = context.loadEffect(
              `${effectBase}${def.src}`,
              def.scale ?? 1,
              () => resolve([name, effect]),
              (reason, path) => reject(new Error(`${reason}: ${path}`)),
            );
          }),
          timeoutMs,
          `effect ${name}`,
        ),
      );
      return Promise.allSettled(jobs);
    })
    .then((results) => {
      if (disposed || !results) return;
      results.forEach((result, i) => {
        const name = Object.keys(effects)[i];
        if (result.status === 'fulfilled') loaded.set(name, result.value[1]);
        else report.failed.push(name);
      });
      report.loaded = loaded.size;
      report.status = loaded.size ? 'ok' : 'failed';
      if (report.failed.length) console.warn(`[vfx] Effekseer effects unavailable: ${report.failed.join(', ')}`);
    })
    .catch((err) => {
      if (report.runtime === 'loading') report.runtime = 'failed';
      report.status = 'failed';
      console.warn('[vfx] Effekseer is off for this match:', err.message);
    });

  return {
    report,
    ready,
    has: (name) => loaded.has(name),
    /** Plays at world (x, y, z). Returns the handle, or null while loading or when unavailable. */
    play(name, x, y, z, { scale = 1, seed } = {}) {
      const effect = loaded.get(name);
      if (!context || !effect) return null;
      const handle = context.play(effect, x, y, z);
      if (seed !== undefined) handle.setRandomSeed(seed);
      if (scale !== 1) handle.setScale(scale, scale, scale);
      return handle;
    },
    /** Advances effects; Effekseer counts time in 60 fps frames. */
    update(dt) {
      if (context && dt > 0) context.update(dt * 60);
    },
    /**
     * Draws into `target`: the composer's read buffer, so effects are depth-tested against the scene and
     * go through tilt-shift and bloom, or null for the canvas on the low tier.
     */
    draw(camera, target = null) {
      if (!context) return;
      renderer.resetState(); // unbind three's vertex array and cached state before Effekseer touches GL
      renderer.setRenderTarget(target);
      context.setProjectionMatrix(camera.projectionMatrix.elements);
      context.setCameraMatrix(camera.matrixWorldInverse.elements);
      context.draw();
      renderer.resetState();
    },
    dispose() {
      disposed = true;
      if (!context) return;
      context.stopAll();
      for (const effect of loaded.values()) context.releaseEffect(effect);
      efk.releaseContext(context);
      renderer.resetState();
      context = null;
      loaded.clear();
    },
  };
}

/** EffectComposer pass that draws the Effekseer layer over the scene, before tilt-shift and bloom. */
export class EffekseerPass extends Pass {
  constructor(layer, camera) {
    super();
    this.layer = layer;
    this.camera = camera;
    this.needsSwap = false;
  }

  render(renderer, _writeBuffer, readBuffer) {
    this.layer.draw(this.camera, this.renderToScreen ? null : readBuffer);
  }
}
