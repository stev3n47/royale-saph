// Code-driven animation for the Pokémon games' skeletons, which most Pokémon 3D API models carry without
// any clips. Bones are found by the games' names (Hips, Spine1, Neck, Head, Tail1..n, LThigh/LLeg,
// LArm, LEar1, LWing1; some rigs end them in J or N, exporters add _12) and turned about the model's
// own axes (x to its left, y up, z forward), whatever way each bone's axes point, so one set of motions fits
// every rig: breathing, a look around, a swaying tail, twitching ears, a walk with bending knees and
// swinging arms, a slither for Pokémon without legs, and flapping wings for those that fly.
import { Quaternion, Vector3 } from 'three';

const DEG = Math.PI / 180;

const KINDS = {
  hips: /^(hips?|waist|rotn)$/,
  spine: /^(spine\d*|bustn?|chest)$/,
  neck: /^neck\d*$/,
  head: /^head[nj]?$/,
  tail: /^tail[a-z]?\d*$/,
  ear: /^[lr]_?ear[a-z]?\d*$/,
  thigh: /^[lr]_?thigh[nj]?$/,
  leg: /^[lr]_?leg[nj]?$/,
  knee: /^[lr]_?knee[nj]?$/,
  arm: /^[lr]_?arm[nj]?$/,
  wing: /^[lr]_?wing[a-z]?\d*$/,
};

/** A bone's name without an exporter's _12 suffix, in lower case. */
const plain = (name) => name.replace(/_\d+$/, '').toLowerCase();

/** The kind of a bone, or null. */
export function boneKind(name) {
  const key = plain(name);
  for (const [kind, pattern] of Object.entries(KINDS)) if (pattern.test(key)) return kind;
  return null;
}

const ARM_DROP = 65 * DEG;

/** Lowers an upper arm held out sideways, as in a T-pose, by turning it toward the ground. */
function relaxArm(bone, toParent, toModel) {
  const child = bone.children.find((node) => node.isBone);
  if (!child) return;
  const from = bone.getWorldPosition(new Vector3()).applyMatrix4(toModel);
  const dir = child.getWorldPosition(new Vector3()).applyMatrix4(toModel).sub(from).normalize();
  if (Math.abs(dir.y) > 0.45 || Math.abs(dir.x) < 0.6) return; // already down, or a front leg reaching forward
  const axis = new Vector3().crossVectors(dir, new Vector3(0, -1, 0)).normalize().applyQuaternion(toParent);
  bone.quaternion.premultiply(new Quaternion().setFromAxisAngle(axis, ARM_DROP));
  bone.updateMatrixWorld(true);
}

/**
 * The bones of `root` (a glTF scene in its rest pose) that move, by kind. Arms held out in a T-pose are
 * lowered first. Each is
 * { bone, rest, x, y, z, side, depth }: its rest rotation, the model's axes in its parent's space, which side of
 * the model it is on (+1 left, -1 right, 0 middle) and how deep it sits in its chain. Ears, wings and tails
 * keep only what their chains need: the first ear and wing bones, every tail bone.
 */
export function findRig(root) {
  root.updateWorldMatrix(true, true);
  const toModel = root.matrixWorld.clone().invert();
  const fromWorld = root.getWorldQuaternion(new Quaternion()).invert();
  const rig = Object.fromEntries(Object.keys(KINDS).map((kind) => [kind, []]));
  root.traverse((bone) => {
    if (!bone.isBone || !bone.parent) return;
    const kind = boneKind(bone.name);
    if (!kind) return;
    if ((kind === 'ear' || kind === 'wing') && boneKind(bone.parent.name) === kind) return; // chain roots only
    const toParent = bone.parent.getWorldQuaternion(new Quaternion()).premultiply(fromWorld).invert();
    if (kind === 'arm') relaxArm(bone, toParent, toModel);
    const x = bone.getWorldPosition(new Vector3()).applyMatrix4(toModel).x;
    let depth = 0;
    for (let node = bone.parent; node && boneKind(node.name) === kind; node = node.parent) depth++;
    rig[kind].push({
      bone,
      rest: bone.quaternion.clone(),
      x: new Vector3(1, 0, 0).applyQuaternion(toParent),
      y: new Vector3(0, 1, 0).applyQuaternion(toParent),
      z: new Vector3(0, 0, 1).applyQuaternion(toParent),
      side: Math.abs(x) < 1e-4 ? 0 : Math.sign(x),
      depth,
    });
  });
  for (const chain of [rig.tail, rig.spine, rig.neck]) chain.sort((a, b) => a.depth - b.depth);
  return rig;
}

const qx = new Quaternion();
const qy = new Quaternion();
const qz = new Quaternion();

/** Sets `joint` to its rest rotation turned by pitch (about the model's x), yaw (y) and roll (z). */
function pose(joint, pitch = 0, yaw = 0, roll = 0) {
  qy.setFromAxisAngle(joint.y, yaw);
  qx.setFromAxisAngle(joint.x, pitch);
  qz.setFromAxisAngle(joint.z, roll);
  joint.bone.quaternion.copy(qy).multiply(qx).multiply(qz).multiply(joint.rest);
}

/** A smooth wander in [-1, 1] that never quite repeats. */
export const wander = (t, seed) => Math.sin(t * 0.41 + seed) * 0.6 + Math.sin(t * 0.23 + seed * 1.7) * 0.4;

/**
 * Animates the skeleton under `root`, or returns null if it has no bones to move. `update(dt, { time, phase,
 * walk, fly })` poses it: `phase` is the walk cycle in radians (one step per half turn), `walk` how far into
 * the walk it is (0 standing, 1 walking), `fly` whether it is hovering. `legs` says whether it walks on legs.
 */
export function createRigMotion(root, { seed = 1 } = {}) {
  const rig = findRig(root);
  const legs = rig.thigh.length ? rig.thigh : rig.leg;
  const knees = rig.thigh.length ? rig.leg : rig.knee;
  const moving = legs.length + rig.arm.length + rig.spine.length + rig.neck.length + rig.head.length + rig.tail.length;
  if (!moving && !rig.ear.length && !rig.wing.length) return null;
  const ears = rig.ear.map((joint, i) => ({ joint, next: 1 + ((seed * 7 + i * 3) % 5), left: 0 }));
  const s = seed % 97;

  return {
    legs: legs.length > 0,
    rig,
    update(dt, { time = 0, phase = 0, walk = 0, fly = false } = {}) {
      const still = 1 - walk;
      // Legs: alternate sides; a leg swings forward (toward +z) and bends its knee while it is in the air.
      for (const joint of legs) {
        const p = phase + (joint.side < 0 ? Math.PI : 0);
        pose(joint, -Math.sin(p) * 28 * DEG * walk);
      }
      for (const joint of knees) {
        const p = phase + (joint.side < 0 ? Math.PI : 0);
        pose(joint, Math.max(0, Math.cos(p)) * 35 * DEG * walk);
      }
      // Arms (or front legs) swing against the leg on their side, and sway a little at rest.
      for (const joint of rig.arm) {
        const p = phase + (joint.side < 0 ? 0 : Math.PI);
        pose(joint, -Math.sin(p) * 22 * DEG * walk + Math.sin(time * 1.3 + joint.side) * 2 * DEG * still);
      }
      // Hips roll and turn with the stride; the spine breathes, and turns against the hips.
      for (const joint of rig.hips) pose(joint, 0, Math.sin(phase) * 4 * DEG * walk, Math.sin(phase) * 3 * DEG * walk);
      const breath = Math.sin(time * 2.1 + s) * 1.6 * DEG * still;
      const slither = legs.length ? 0 : walk;
      rig.spine.forEach((joint, i) => pose(joint, -breath, -Math.sin(phase) * 3 * DEG * walk * (legs.length ? 1 : 0) + Math.sin(phase * 2 - i * 0.8) * 10 * DEG * slither));
      // Neck and head look around at rest and nod with each step.
      const lookYaw = wander(time, s) * 16 * DEG * still;
      const lookPitch = (wander(time * 0.7, s + 3) * 5 * DEG + breath * 0.5) * still + Math.sin(phase * 2) * 3 * DEG * walk;
      const lookers = [...rig.neck, ...rig.head];
      for (const joint of lookers) pose(joint, lookPitch / lookers.length, lookYaw / lookers.length);
      // Tails sway in a wave that runs to the tip, faster when walking.
      const tailRate = 2 + 5 * walk;
      rig.tail.forEach((joint, i) => {
        const wag = (7 + 6 * walk) * DEG * Math.sin(time * tailRate - i * 0.7 + s);
        const sw = Math.sin(phase * 2 - (rig.spine.length + i) * 0.8) * 10 * DEG * slither;
        pose(joint, 0, wag + sw);
      });
      // Ears twitch now and then.
      for (const ear of ears) {
        ear.next -= dt;
        if (ear.next <= 0) {
          ear.left = 0.18;
          ear.next = 2 + ((ear.next * -13 + time * 7 + s) % 4);
        }
        ear.left = Math.max(0, ear.left - dt);
        pose(ear.joint, 0, 0, Math.sin((ear.left / 0.18) * Math.PI) * 14 * DEG * (ear.joint.side || 1));
      }
      // Wings beat when flying and rest, slightly raised, on the ground.
      for (const joint of rig.wing) {
        const beat = fly ? Math.sin(time * 10) * 32 * DEG : Math.sin(time * 1.5 + s) * 4 * DEG;
        pose(joint, 0, 0, beat * (joint.side || 1));
      }
    },
  };
}
