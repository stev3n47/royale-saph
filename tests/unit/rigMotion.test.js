import { Bone, Group, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { boneKind, createRigMotion, findRig } from '../../src/engine/rigMotion.js';

function bone(name, parent, x, y, z) {
  const node = new Bone();
  node.name = name;
  node.position.set(x, y, z);
  parent.add(node);
  return node;
}

/**
 * A skeleton like the games', under a pelvis turned a quarter so that its own axes are not the model's: its z
 * is the model's x (the model's left), its x the model's -z (backward). Legs hang straight down, arms are held
 * out in a T-pose, the tail runs backward.
 */
function biped() {
  const root = new Group();
  const pelvis = bone('Pelvis', root, 0, 1, 0);
  pelvis.rotation.y = Math.PI / 2;
  const leg = (side, z) => {
    const thigh = bone(`${side}Thigh_4`, pelvis, 0, 0, z);
    const shin = bone(`${side}Leg_5`, thigh, 0, -0.5, 0);
    bone(`${side}Foot_6`, shin, 0, -0.5, 0);
    return [thigh, shin];
  };
  const [lThigh, lLeg] = leg('L', 0.2);
  const [rThigh, rLeg] = leg('R', -0.2);
  const spine = bone('Spine1', pelvis, 0, 0.3, 0);
  const head = bone('Head', spine, 0, 0.4, 0);
  const lEar = bone('LEar1', head, 0, 0.1, 0.1);
  bone('LEar2', lEar, 0, 0.1, 0);
  const lArm = bone('L_Arm', spine, 0, 0.2, 0.3);
  bone('LForeArm', lArm, 0, 0, 0.4);
  const rArm = bone('R_Arm', spine, 0, 0.2, -0.3);
  bone('RForeArm', rArm, 0, 0, -0.4);
  const tail1 = bone('Tail1', pelvis, 0.3, 0, 0);
  const tail2 = bone('Tail2', tail1, 0.3, 0, 0);
  bone('Tail2_end_9', tail2, 0.3, 0, 0);
  return { root, lThigh, lLeg, rThigh, rLeg, spine, head, lEar, lArm, rArm, tail1, tail2 };
}

/** A bone's first child, seen from the bone, in the model's space. */
const endOf = (node) => {
  node.parent.updateMatrixWorld(true);
  return node.children[0].getWorldPosition(new Vector3()).sub(node.getWorldPosition(new Vector3()));
};

describe('rig bones', () => {
  it("names the games' bones, with or without their suffixes", () => {
    const kinds = ['LThigh_23', 'L_Thigh', 'LLegJ', 'LKneeJ', 'HeadN', 'Waist_03', 'Spine2', 'Neck1', 'Tail2', 'LEar1_08', 'RWing1'].map(boneKind);
    expect(kinds).toEqual(['thigh', 'thigh', 'leg', 'knee', 'head', 'hips', 'spine', 'neck', 'tail', 'ear', 'wing']);
    for (const name of ['Tail2_end_052', 'LFoot', 'LForeArm', 'Pelvis', 'Eievui_01']) expect(boneKind(name)).toBeNull();
  });

  it('finds sides by where bones sit, keeps the roots of ear chains and orders tails root first', () => {
    const { root, lThigh, rThigh, lEar, tail1, tail2 } = biped();
    const rig = findRig(root);
    const side = (node) => rig.thigh.find((joint) => joint.bone === node).side;
    expect([side(lThigh), side(rThigh)]).toEqual([1, -1]);
    expect(rig.ear.map((joint) => joint.bone)).toEqual([lEar]);
    expect(rig.tail.map((joint) => joint.bone)).toEqual([tail1, tail2]);
  });

  it('lowers arms held out in a T-pose and leaves legs alone', () => {
    const { root, lArm, rArm, lThigh } = biped();
    findRig(root);
    expect(endOf(lArm).normalize().y).toBeLessThan(-0.8);
    expect(endOf(rArm).normalize().y).toBeLessThan(-0.8);
    expect(endOf(lThigh).y).toBeCloseTo(-0.5);
  });
});

describe('rig motion', () => {
  it("swings legs forward and back about the model's own side-to-side axis, one side against the other", () => {
    const { root, lThigh, rThigh } = biped();
    const motion = createRigMotion(root);
    motion.update(0, { phase: Math.PI / 2, walk: 1 });
    const left = endOf(lThigh);
    const right = endOf(rThigh);
    expect(left.x).toBeCloseTo(0); // not sideways, though the pelvis's own x points backward
    expect(left.z).toBeGreaterThan(0.2); // forward
    expect(right.z).toBeLessThan(-0.2); // back
  });

  it('bends a knee backward while its leg swings forward, and keeps the other straight', () => {
    const { root, lLeg, rLeg } = biped();
    const motion = createRigMotion(root);
    motion.update(0, { phase: 0, walk: 1 });
    expect(endOf(lLeg).z).toBeLessThan(-0.2);
    expect(endOf(rLeg).z).toBeCloseTo(0);
  });

  it('swings each arm against the leg on its side', () => {
    const { root, lArm, lThigh } = biped();
    const motion = createRigMotion(root);
    motion.update(0, { phase: Math.PI / 2, walk: 1 });
    expect(endOf(lThigh).z).toBeGreaterThan(0);
    expect(endOf(lArm).z).toBeLessThan(0);
  });

  it('stands with its legs at rest while its head looks around and its tail sways', () => {
    const { root, lThigh, head, tail2 } = biped();
    const motion = createRigMotion(root, { seed: 5 });
    const rest = lThigh.quaternion.clone();
    motion.update(0, { time: 0 });
    const look = head.quaternion.clone();
    motion.update(0.4, { time: 3 });
    expect(lThigh.quaternion.angleTo(rest)).toBeCloseTo(0);
    expect(head.quaternion.angleTo(look)).toBeGreaterThan(0.02);
    const tail = endOf(tail2);
    motion.update(0.4, { time: 3.8 }); // half a sway later
    expect(endOf(tail2).distanceTo(tail)).toBeGreaterThan(0.03);
  });

  it('twitches an ear now and then', () => {
    const { root, lEar } = biped();
    const motion = createRigMotion(root, { seed: 1 });
    let moved = 0;
    for (let t = 0; t < 8; t += 0.05) {
      motion.update(0.05, { time: t });
      moved = Math.max(moved, lEar.quaternion.angleTo(findRestOf(motion, lEar)));
    }
    expect(moved).toBeGreaterThan(0.1);
  });

  it('beats both wings up together when flying', () => {
    const root = new Group();
    const back = bone('Spine1', root, 0, 1, 0);
    for (const [name, x] of [
      ['LWing1', 0.2],
      ['RWing1', -0.2],
    ]) {
      const wing = bone(name, back, x, 0, 0);
      bone(`${name}End`, wing, Math.sign(x), 0, 0);
    }
    const motion = createRigMotion(root);
    motion.update(0, { time: Math.PI / 20, fly: true }); // the top of a beat
    const [left, right] = motion.rig.wing.map((joint) => endOf(joint.bone));
    expect(left.y).toBeGreaterThan(0.4);
    expect(right.y).toBeGreaterThan(0.4);
  });

  it('slithers along its spine and tail when it has no legs', () => {
    const root = new Group();
    const spine1 = bone('Spine1', root, 0, 0.2, 0);
    const spine2 = bone('Spine2', spine1, 0, 0, -0.3);
    const tail = bone('Tail1', spine2, 0, 0, -0.3);
    bone('Tail1End', tail, 0, 0, -0.3);
    const motion = createRigMotion(root);
    expect(motion.legs).toBe(false);
    motion.update(0, { phase: Math.PI / 4, walk: 1 });
    expect(Math.abs(endOf(spine2).x)).toBeGreaterThan(0.02);
  });

  it('has nothing to move without the games’ bones', () => {
    const root = new Group();
    bone('Root', root, 0, 0, 0);
    expect(createRigMotion(root)).toBeNull();
    expect(createRigMotion(biped().root).legs).toBe(true);
  });
});

/** The rest rotation the motion keeps for `node`. */
function findRestOf(motion, node) {
  return Object.values(motion.rig)
    .flat()
    .find((joint) => joint.bone === node).rest;
}
