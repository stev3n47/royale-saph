// Plays Bedrock animations on an instantiated model. One looping base animation at a time, cross-faded
// when it changes (idle -> walk), plus one-shots added on top (a blink). Bedrock animations are offsets
// from the rest pose: rotations and positions add, scales multiply. `variables` feeds the Molang
// variables an animation reads (v.limb_swing and the like); the caller keeps them up to date.
import { finished, localTime, sampleChannel } from './animation.js';

const DEG = Math.PI / 180;

/**
 * @param {{ bones: import('three').Bone[], byName: Map<string, number>, rest: { position: number[], rotation: number[] }[] }} instance
 * @param {Map<string, object>} animations - from parseAnimations()
 */
export function createAnimator(instance, animations) {
  const { bones, byName, rest } = instance;
  const trackCache = new Map();
  const sample = [0, 0, 0];
  const variables = {};
  const ctx = { animTime: 0, lifeTime: 0, variables };
  const states = []; // base animations: { anim, tracks, time, weight, target, speed }
  const overlays = []; // one-shots: { anim, tracks, time, hold }
  let lifeTime = 0;
  let current = null;

  /** The animation's channels for bones this model has. */
  function tracks(name) {
    if (!trackCache.has(name)) {
      const anim = animations.get(name);
      const list = [];
      for (const [bone, channels] of Object.entries(anim.bones)) {
        const index = byName.get(bone);
        if (index !== undefined) list.push({ index, ...channels });
      }
      trackCache.set(name, list);
    }
    return trackCache.get(name);
  }

  function apply(state, weight) {
    ctx.animTime = localTime(state.anim, state.time);
    ctx.lifeTime = lifeTime;
    for (const track of state.tracks) {
      const bone = bones[track.index];
      if (track.rotation) {
        sampleChannel(track.rotation, ctx.animTime, ctx, sample);
        bone.rotation.x -= sample[0] * DEG * weight;
        bone.rotation.y -= sample[1] * DEG * weight;
        bone.rotation.z += sample[2] * DEG * weight;
      }
      if (track.position) {
        sampleChannel(track.position, ctx.animTime, ctx, sample);
        bone.position.x -= sample[0] * weight;
        bone.position.y += sample[1] * weight;
        bone.position.z += sample[2] * weight;
      }
      if (track.scale) {
        sampleChannel(track.scale, ctx.animTime, ctx, sample);
        bone.scale.x *= 1 + (sample[0] - 1) * weight;
        bone.scale.y *= 1 + (sample[1] - 1) * weight;
        bone.scale.z *= 1 + (sample[2] - 1) * weight;
      }
    }
  }

  return {
    variables,
    has: (name) => animations.has(name),
    get current() {
      return current;
    },
    /** Cross-fades to the looping animation `name` over `fade` seconds; `speed` scales its clock. */
    play(name, { fade = 0.25, speed = 1 } = {}) {
      if (!animations.has(name)) return false;
      if (current === name) {
        states[states.length - 1].speed = speed;
        return true;
      }
      current = name;
      for (const state of states) state.target = 0;
      const first = states.length === 0;
      states.push({ anim: animations.get(name), tracks: tracks(name), time: 0, weight: first || fade <= 0 ? 1 : 0, target: 1, speed, fade });
      return true;
    },
    /** Plays `name` once on top of the base animation; with `hold`, keeps its last pose until clearOverlays(). */
    overlay(name, { hold = false } = {}) {
      if (!animations.has(name)) return false;
      overlays.push({ anim: animations.get(name), tracks: tracks(name), time: 0, hold });
      return true;
    },
    clearOverlays() {
      overlays.length = 0;
    },
    update(dt) {
      lifeTime += dt;
      for (let i = 0; i < bones.length; i++) {
        const bone = bones[i];
        bone.position.fromArray(rest[i].position);
        bone.rotation.set(rest[i].rotation[0], rest[i].rotation[1], rest[i].rotation[2]);
        bone.scale.set(1, 1, 1);
      }
      for (let i = states.length - 1; i >= 0; i--) {
        const state = states[i];
        state.time += dt * state.speed;
        const step = state.fade > 0 ? dt / state.fade : 1;
        if (state.weight < state.target) state.weight = Math.min(state.target, state.weight + step);
        else if (state.weight > state.target) state.weight = Math.max(state.target, state.weight - step);
        if (state.weight === 0 && state.target === 0) states.splice(i, 1);
      }
      for (const state of states) apply(state, state.weight);
      for (let i = overlays.length - 1; i >= 0; i--) {
        const overlay = overlays[i];
        overlay.time += dt;
        if (!finished(overlay.anim, overlay.time)) apply(overlay, 1);
        else if (overlay.hold) apply(overlay, 1); // time is past the end: the last pose
        else overlays.splice(i, 1);
      }
    },
  };
}
