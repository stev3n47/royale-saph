// Bedrock animation files (format 1.8.0, as Blockbench and Cobblemon write them): per bone, rotation
// (degrees), position (pixels) and scale channels, each either one value or keyframes with linear,
// catmullrom or step interpolation and optional pre/post values. Values may be Molang. No three.js here:
// sampling returns plain numbers in Bedrock's own axes, and the model converts them.
import { compileMolang, evaluate } from './molang.js';

const CHANNELS = ['rotation', 'position', 'scale'];

/** Compiles one component; one that doesn't compile is reported and reads as 0. */
function component(value, onError) {
  try {
    return compileMolang(value ?? 0);
  } catch (err) {
    onError(err);
    return 0;
  }
}

function vector(value, onError) {
  if (Array.isArray(value)) return [0, 1, 2].map((i) => component(value[i], onError));
  const v = component(value, onError);
  return [v, v, v];
}

function parseChannel(raw, onError) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return { value: vector(raw, onError) };
  if ('vector' in raw) return { value: vector(raw.vector, onError) };
  const keys = Object.entries(raw)
    .map(([time, k]) => {
      const flat = Array.isArray(k) || typeof k !== 'object' || k === null;
      const post = vector(flat ? k : (k.post ?? k.pre ?? k.vector), onError);
      const pre = flat ? post : vector(k.pre ?? k.post ?? k.vector, onError);
      return { t: Number(time), pre, post, lerp: (flat ? null : k.lerp_mode) ?? 'linear' };
    })
    .filter((k) => Number.isFinite(k.t))
    .sort((a, b) => a.t - b.t);
  return keys.length ? { keys } : { value: [0, 0, 0] };
}

/**
 * Parses an animation file. Returns Map<name, { loop, length, bones: { [bone]: { rotation?, position?, scale? } } }>,
 * keyed by the short name: "animation.squirtle.ground_walk" becomes "ground_walk".
 * Values that don't compile read as 0 and are listed in `skipped`.
 */
export function parseAnimations(json, skipped = []) {
  const out = new Map();
  for (const [fullName, anim] of Object.entries(json?.animations ?? {})) {
    const name = fullName.split('.').pop();
    const bones = {};
    let last = 0;
    for (const [bone, channels] of Object.entries(anim.bones ?? {})) {
      for (const channel of CHANNELS) {
        if (!(channel in channels)) continue;
        const parsed = parseChannel(channels[channel], (err) => skipped.push(`${name}/${bone}/${channel}: ${err.message}`));
        (bones[bone] ??= {})[channel] = parsed;
        if (parsed.keys) last = Math.max(last, parsed.keys[parsed.keys.length - 1].t);
      }
    }
    out.set(name, { loop: anim.loop ?? false, length: anim.animation_length ?? last, bones });
  }
  return out;
}

/** Animation-local time for `t` seconds since it started: wraps when it loops, holds the end otherwise. */
export function localTime(anim, t) {
  if (anim.loop === true) return anim.length > 0 ? t % anim.length : t; // no length: Molang reads the running time
  return Math.min(t, anim.length);
}

/** Whether a one-shot animation has played to its end. */
export function finished(anim, t) {
  return anim.loop !== true && t >= anim.length;
}

function catmullRom(t, p0, p1, p2, p3) {
  const v0 = (p2 - p0) * 0.5;
  const v1 = (p3 - p1) * 0.5;
  const t2 = t * t;
  return (2 * p1 - 2 * p2 + v0 + v1) * t * t2 + (-3 * p1 + 3 * p2 - 2 * v0 - v1) * t2 + v0 * t + p1;
}

/** Samples a channel at animation time `time` into `out` ([x, y, z]). `ctx` feeds Molang. */
export function sampleChannel(channel, time, ctx, out = [0, 0, 0]) {
  if (channel.value) {
    for (let i = 0; i < 3; i++) out[i] = evaluate(channel.value[i], ctx);
    return out;
  }
  const { keys } = channel;
  if (time <= keys[0].t) return fill(out, keys[0].pre, ctx);
  const lastKey = keys[keys.length - 1];
  if (time >= lastKey.t) return fill(out, lastKey.post, ctx);
  let i = 0;
  while (keys[i + 1].t <= time) i++;
  const before = keys[i];
  const after = keys[i + 1];
  if (before.lerp === 'step') return fill(out, before.post, ctx);
  const alpha = (time - before.t) / (after.t - before.t);
  // Like Blockbench's preview: a segment curves if either end asks for catmullrom.
  const smooth = before.lerp === 'catmullrom' || after.lerp === 'catmullrom';
  const prev = keys[i - 1] ?? before;
  const next = keys[i + 2] ?? after;
  for (let a = 0; a < 3; a++) {
    const p1 = evaluate(before.post[a], ctx);
    const p2 = evaluate(after.pre[a], ctx);
    out[a] = smooth ? catmullRom(alpha, evaluate(prev.post[a], ctx), p1, p2, evaluate(next.pre[a], ctx)) : p1 + (p2 - p1) * alpha;
  }
  return out;
}

function fill(out, values, ctx) {
  for (let i = 0; i < 3; i++) out[i] = evaluate(values[i], ctx);
  return out;
}
