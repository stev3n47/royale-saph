import { MeshBasicMaterial, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { finished, localTime, parseAnimations, sampleChannel } from '../../src/engine/bedrock/animation.js';
import { createAnimator } from '../../src/engine/bedrock/animator.js';
import { boxUv, buildBedrockTemplate, instantiateBedrock } from '../../src/engine/bedrock/model.js';

/** A body with a head on a neck bone, and a vine bone that is shown only in some poses. */
const GEO = {
  format_version: '1.12.0',
  'minecraft:geometry': [
    {
      description: { identifier: 'geometry.test', texture_width: 64, texture_height: 32 },
      bones: [
        { name: 'body', pivot: [0, 0, 0], cubes: [{ origin: [-2, 0, -3], size: [4, 4, 6], uv: [0, 0] }] },
        { name: 'neck', parent: 'body', pivot: [1, 4, -3], rotation: [10, 20, 30] },
        { name: 'head', parent: 'neck', pivot: [1, 4, -3], cubes: [{ origin: [0, 4, -5], size: [2, 2, 2], uv: [20, 0], mirror: true }] },
        { name: 'vines', parent: 'body', pivot: [0, 2, 0] },
        { name: 'vine_tip', parent: 'vines', pivot: [0, 2, 0], cubes: [{ origin: [0, 2, 0], size: [30, 0, 1], uv: [0, 20] }] },
      ],
    },
  ],
};

describe('Bedrock box UVs', () => {
  it('lays faces out like Blockbench', () => {
    const uv = boxUv([0, 0], [4, 4, 6]);
    expect(uv.north).toEqual([6, 6, 10, 10]);
    expect(uv.east).toEqual([0, 6, 6, 10]);
    expect(uv.west).toEqual([10, 6, 16, 10]);
    expect(uv.south).toEqual([16, 6, 20, 10]);
    expect(uv.up).toEqual([10, 6, 6, 0]); // drawn flipped
    expect(uv.down).toEqual([14, 0, 10, 6]);
  });

  it('mirrors by flipping every face and swapping east with west', () => {
    const plain = boxUv([20, 0], [2, 2, 2]);
    const mirrored = boxUv([20, 0], [2, 2, 2], true);
    expect(mirrored.north).toEqual([plain.north[2], plain.north[1], plain.north[0], plain.north[3]]);
    expect(mirrored.east).toEqual([plain.west[2], plain.west[1], plain.west[0], plain.west[3]]);
  });
});

describe('Bedrock geometry', () => {
  it('puts every cube in one skinned geometry, mirrored onto three’s x axis', () => {
    const template = buildBedrockTemplate(GEO);
    const { geometry, bones } = template;
    expect(bones.map((bone) => bone.name)).toEqual(['', 'body', 'neck', 'head', 'vines', 'vine_tip']);
    expect(geometry.attributes.position.count).toBe(3 * 24); // three cubes, 6 faces of 4 corners
    expect(geometry.index.count).toBe(3 * 36);
    // The body spans Bedrock x -2..2: the same after mirroring. The head spans 0..2 and moves to -2..0.
    const head = [...Array(24).keys()].map((i) => geometry.attributes.position.getX(24 + i));
    expect(Math.min(...head)).toBe(-2);
    expect(Math.max(...head)).toBe(0);
    expect(new Set([...Array(24).keys()].map((i) => geometry.attributes.skinIndex.getX(24 + i)))).toEqual(new Set([3]));
    // The body's north face starts at texel (6, 6) of the 64 x 32 texture.
    const north = 5 * 4; // east, west, up, down, south, north
    expect(geometry.attributes.uv.getX(north)).toBeCloseTo(6 / 64);
    expect(geometry.attributes.uv.getY(north)).toBeCloseTo(1 - 6 / 32);
    expect(template.height).toBe(6);
  });

  it('leaves out hidden bones and everything under them', () => {
    const { geometry } = buildBedrockTemplate(GEO, { hide: ['vines'] });
    expect(geometry.attributes.position.count).toBe(2 * 24);
  });

  it('poses with the rest rotation, x and y turned the other way for three', () => {
    const { bones, byName, mesh } = instantiateBedrock(buildBedrockTemplate(GEO), new MeshBasicMaterial());
    const neck = bones[byName.get('neck')];
    expect(neck.rotation.order).toBe('ZYX');
    expect(neck.rotation.x).toBeCloseTo((-10 * Math.PI) / 180);
    expect(neck.rotation.y).toBeCloseTo((-20 * Math.PI) / 180);
    expect(neck.rotation.z).toBeCloseTo((30 * Math.PI) / 180);
    expect(neck.position.toArray()).toEqual([-1, 4, -3]);
    expect(mesh.skeleton.bones).toHaveLength(6);
  });

  it('moves a cube with its bone', () => {
    const { bones, byName, mesh } = instantiateBedrock(buildBedrockTemplate(GEO), new MeshBasicMaterial());
    const body = bones[byName.get('body')];
    const vertex = 0; // a corner of the body
    const atRest = mesh.getVertexPosition(vertex, new Vector3());
    mesh.updateMatrixWorld(true);
    mesh.skeleton.update();
    const bound = mesh.getVertexPosition(vertex, new Vector3());
    expect(bound.distanceTo(atRest)).toBeLessThan(1e-6);
    body.position.y += 5;
    mesh.updateMatrixWorld(true);
    mesh.skeleton.update();
    const moved = mesh.getVertexPosition(vertex, new Vector3());
    expect(moved.y - bound.y).toBeCloseTo(5);
  });
});

const ANIMS = {
  format_version: '1.8.0',
  animations: {
    'animation.test.ground_idle': {
      loop: true,
      animation_length: 1,
      bones: {
        body: { position: [0, 'math.sin(q.anim_time*360)', 0] },
        head: {
          rotation: {
            '0.0': [0, 0, 0],
            '0.5': { post: [10, 0, 0], lerp_mode: 'catmullrom' },
            '1.0': { pre: [20, 0, 0], post: [0, 0, 0] },
          },
        },
      },
    },
    'animation.test.blink': { animation_length: 0.25, bones: { head: { scale: { '0.0': [1, 1, 1], '0.125': [1, 0.2, 1], '0.25': [1, 1, 1] } } } },
    'animation.test.ground_walk': { loop: true, bones: { neck: { rotation: { '0.0': [0, 0, 0], '0.5': [0, 40, 0] } }, missing_bone: { rotation: [1, 2, 3] } } },
    'animation.test.step': { bones: { body: { rotation: { '0': { post: [5, 0, 0], lerp_mode: 'step' }, '1': [9, 0, 0] } } } },
    'animation.test.broken': { bones: { body: { rotation: ['1+', 2, 3] } } },
  },
};

describe('Bedrock animations', () => {
  it('parses names, lengths and channels', () => {
    const skipped = [];
    const anims = parseAnimations(ANIMS, skipped);
    expect([...anims.keys()]).toEqual(['ground_idle', 'blink', 'ground_walk', 'step', 'broken']);
    expect(anims.get('ground_walk').length).toBe(0.5); // from its last keyframe
    expect(skipped).toHaveLength(1);
    // The broken component reads as 0; the rest of its channel still plays.
    expect(sampleChannel(anims.get('broken').bones.body.rotation, 0, {})).toEqual([0, 2, 3]);
  });

  it('interpolates keyframes, honouring step, pre and post', () => {
    const anims = parseAnimations(ANIMS);
    const head = anims.get('ground_idle').bones.head.rotation;
    expect(sampleChannel(head, 0, {})[0]).toBe(0);
    expect(sampleChannel(head, 0.5, {})[0]).toBe(10);
    expect(sampleChannel(head, 0.999999, {})[0]).toBeCloseTo(20, 3); // runs into 1.0's "pre"
    expect(sampleChannel(head, 1, {})[0]).toBe(0); // and leaves from its "post"
    const smooth = sampleChannel(head, 0.25, {})[0];
    expect(smooth).not.toBeCloseTo(5, 3); // catmullrom, not a straight line
    const step = anims.get('step').bones.body.rotation;
    expect(sampleChannel(step, 0.9, {})[0]).toBe(5);
  });

  it('evaluates Molang against the animation clock', () => {
    const anims = parseAnimations(ANIMS);
    const body = anims.get('ground_idle').bones.body.position;
    expect(sampleChannel(body, 0, { animTime: 0.25 })[1]).toBeCloseTo(1);
  });

  it('wraps looping animations and holds one-shots', () => {
    const anims = parseAnimations(ANIMS);
    expect(localTime(anims.get('ground_idle'), 2.25)).toBeCloseTo(0.25);
    expect(localTime(anims.get('blink'), 3)).toBe(0.25);
    expect(finished(anims.get('blink'), 0.3)).toBe(true);
    expect(finished(anims.get('ground_idle'), 99)).toBe(false);
  });
});

describe('Bedrock animator', () => {
  function setup() {
    const instance = instantiateBedrock(buildBedrockTemplate(GEO), new MeshBasicMaterial());
    const animator = createAnimator(instance, parseAnimations(ANIMS));
    const bone = (name) => instance.bones[instance.byName.get(name)];
    return { animator, bone };
  }

  it('adds animation offsets to the rest pose, converted to three’s axes', () => {
    const { animator, bone } = setup();
    animator.play('ground_idle');
    animator.update(0.5);
    expect(bone('head').rotation.x).toBeCloseTo((-10 * Math.PI) / 180); // Bedrock +x is three -x
    expect(bone('body').position.y).toBeCloseTo(Math.sin(Math.PI)); // rest 0 + sin(180°)
    // Still at full weight a few loops later.
    for (let i = 0; i < 3; i++) animator.update(1);
    expect(bone('head').rotation.x).toBeCloseTo((-10 * Math.PI) / 180);
  });

  it('cross-fades from one base animation to the next', () => {
    const { animator, bone } = setup();
    animator.play('ground_idle', { fade: 0 });
    animator.update(0.1);
    animator.play('ground_walk', { fade: 0.2 });
    animator.update(0.1);
    const halfway = bone('neck').rotation.y;
    animator.update(0.2);
    const full = bone('neck').rotation.y;
    const rest = (-20 * Math.PI) / 180;
    expect(Math.abs(halfway - rest)).toBeLessThan(Math.abs(full - rest));
    expect(animator.current).toBe('ground_walk');
  });

  it('plays one-shots on top and then lets them go', () => {
    const { animator, bone } = setup();
    animator.play('ground_idle');
    animator.overlay('blink');
    animator.update(0.125);
    expect(bone('head').scale.y).toBeCloseTo(0.2);
    animator.update(0.2);
    expect(bone('head').scale.y).toBe(1);
  });

  it('holds a one-shot’s last pose until told to let go', () => {
    const { animator, bone } = setup();
    animator.play('ground_idle');
    animator.overlay('step', { hold: true });
    animator.update(5);
    expect(bone('body').rotation.x).toBeCloseTo((-9 * Math.PI) / 180);
    animator.clearOverlays();
    animator.update(0.1);
    expect(bone('body').rotation.x).toBeCloseTo(0);
  });

  it('keeps counting time in a loop with no length, for Molang to read', () => {
    const anim = parseAnimations({ animations: { 'animation.t.idle': { loop: true, bones: { body: { rotation: ['q.anim_time', 0, 0] } } } } }).get('idle');
    expect(anim.length).toBe(0);
    expect(localTime(anim, 5)).toBe(5);
  });

  it('ignores animations it does not have and bones the model lacks', () => {
    const { animator } = setup();
    expect(animator.play('fly')).toBe(false);
    expect(animator.overlay('sneeze')).toBe(false);
    expect(animator.play('ground_walk')).toBe(true);
    expect(() => animator.update(0.1)).not.toThrow();
  });
});
