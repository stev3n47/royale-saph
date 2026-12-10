// WebGLRenderer setup and quality tiers, with an adaptive tier drop when the
// two-second average frame rate falls below target.
import { NeutralToneMapping, PCFShadowMap, SRGBColorSpace, WebGLRenderer } from 'three';

export const TIERS = Object.freeze({
  high: Object.freeze({ name: 'high', dprMax: 2, shadowMapSize: 2048, post: true, blobShadows: false }),
  med: Object.freeze({ name: 'med', dprMax: 1.5, shadowMapSize: 1024, post: true, blobShadows: false }),
  low: Object.freeze({ name: 'low', dprMax: 1, shadowMapSize: 0, post: false, blobShadows: true }),
});
const ORDER = ['high', 'med', 'low'];

export function createRenderer(canvas) {
  const renderer = new WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = NeutralToneMapping;
  renderer.toneMappingExposure = 1;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.info.autoReset = false; // reset once per frame, so post passes are counted too
  return renderer;
}

export function isCoarsePointer() {
  return typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
}

/** Starting tier: ?quality=high|med|low wins; otherwise high on desktop, med on touch devices. */
export function initialTier(search, mobile) {
  const forced = new URLSearchParams(search).get('quality');
  if (forced && TIERS[forced]) return { tier: forced, locked: true };
  return { tier: mobile ? 'med' : 'high', locked: false };
}

export function pixelRatioFor(tier) {
  const device = typeof devicePixelRatio === 'number' ? devicePixelRatio : 1;
  return Math.min(device, TIERS[tier].dprMax);
}

/**
 * Watches frame times and steps the tier down when the 2-second average FPS is
 * below 50 (desktop) or 28 (mobile). It never steps back up within a match.
 */
export function createQualityController({ tier, locked, mobile, onChange }) {
  const threshold = mobile ? 28 : 50;
  const window2s = [];
  let sum = 0;
  let current = tier;
  let sinceChange = 0;
  return {
    get tier() {
      return current;
    },
    /** Average FPS over the last 2 s. */
    get averageFps() {
      return window2s.length ? window2s.length / Math.max(sum, 1e-6) : 0;
    },
    sample(dt) {
      if (!(dt > 0) || dt > 0.5) return; // skip pauses and tab switches
      window2s.push(dt);
      sum += dt;
      while (sum > 2 && window2s.length > 1) sum -= window2s.shift();
      sinceChange += dt;
      if (locked || current === 'low' || sinceChange < 3 || sum < 1.9) return;
      if (this.averageFps < threshold) {
        current = ORDER[ORDER.indexOf(current) + 1];
        sinceChange = 0;
        window2s.length = 0;
        sum = 0;
        onChange(current);
      }
    },
  };
}
