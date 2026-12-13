import { describe, expect, it } from 'vitest';
import { describeSpecies, geometryExtent, pickSpeciesFiles, pngSize } from '../../src/assets/cobblemonCatalog.js';
import { assignAppearances } from '../../src/assets/library.js';
import { BODIES, cubePart, frontSprite, paintTrainerSkin, skinCubes, skinSize, trainerLook } from '../../src/assets/trainerSkins.js';
import { parseAnimations } from '../../src/engine/bedrock/animation.js';
import { bbmodelAnimations, bbmodelGeometry } from '../../src/engine/bedrock/bbmodel.js';
import { buildBedrockTemplate } from '../../src/engine/bedrock/model.js';

/** A small trainer as Blockbench 4.10+ saves it: group settings in `groups`, the outliner holding only uuids. */
const PROJECT = {
  meta: { format_version: '5.0', model_format: 'bedrock', box_uv: true },
  resolution: { width: 64, height: 64 },
  elements: [
    { name: 'head', uuid: 'e-head', from: [-4, 24, -4], to: [4, 32, 4], uv_offset: [0, 0] },
    { name: 'hat', uuid: 'e-hat', from: [-4, 24, -4], to: [4, 32, 4], inflate: 0.5, uv_offset: [32, 0] },
    { name: 'body', uuid: 'e-body', from: [-4, 12, -2], to: [4, 24, 2], uv_offset: [16, 16] },
    { name: 'arm', uuid: 'e-arm', from: [4, 12, -2], to: [8, 24, 2], uv_offset: [40, 16], origin: [5, 22, 0], rotation: [0, 0, 10] },
    { name: 'pebble', uuid: 'e-loose', from: [0, 0, 0], to: [1, 1, 1], uv_offset: [0, 60] },
    { name: 'hand', uuid: 'e-locator', type: 'locator' },
  ],
  groups: [
    { uuid: 'g-torso', name: 'torso', origin: [0, 24, 0] },
    { uuid: 'g-head', name: 'head', origin: [0, 24, 0], rotation: [5, 10, 15] },
    { uuid: 'g-arm', name: 'arm_right', origin: [5, 22, 0], mirror_uv: true },
  ],
  outliner: ['e-loose', { uuid: 'g-torso', children: ['e-body', { uuid: 'g-head', children: ['e-head', 'e-hat'] }, { uuid: 'g-arm', children: ['e-arm', 'e-locator'] }] }],
  animations: [
    {
      name: 'animation.trainer_generic.idle',
      loop: 'loop',
      length: 0,
      animators: {
        'g-head': {
          name: 'head',
          type: 'bone',
          keyframes: [
            { channel: 'rotation', time: 1, data_points: [{ x: 1, y: 2, z: 3 }, { x: '4', y: 5, z: 6 }] },
            { channel: 'rotation', time: 0, data_points: [{ x: 'math.sin(q.anim_time*90)', y: '', z: '5' }] },
            { channel: 'position', time: 0.5, interpolation: 'step', data_points: [{ x: 0, y: 1, z: 0 }] },
          ],
        },
        effects: { name: 'Effects', type: 'effect', keyframes: [{ channel: 'sound', time: 0, data_points: [{ effect: 'x' }] }] },
      },
    },
    { name: 'animation.trainer_generic.lose', loop: 'hold', length: 2.5, animators: {} },
  ],
};

describe('Blockbench projects', () => {
  it('convert to Bedrock geometry the way Blockbench exports it', () => {
    const geo = bbmodelGeometry(PROJECT, 'trainer')['minecraft:geometry'][0];
    expect(geo.description).toEqual({ identifier: 'geometry.trainer', texture_width: 64, texture_height: 64 });
    expect(geo.bones.map((b) => b.name)).toEqual(['bb_main', 'torso', 'head', 'arm_right']); // loose cubes first
    const [main, torso, head, arm] = geo.bones;
    expect(main.cubes).toEqual([{ origin: [-1, 0, 0], size: [1, 1, 1], name: 'pebble', uv: [0, 60] }]);
    expect(torso).toEqual({ name: 'torso', pivot: [0, 24, 0], cubes: [{ origin: [-4, 12, -2], size: [8, 12, 4], name: 'body', uv: [16, 16] }] });
    // Blockbench's x runs the other way, and x and y rotations with it.
    expect(head).toMatchObject({ parent: 'torso', pivot: [0, 24, 0], rotation: [-5, -10, 15] });
    expect(head.cubes[1]).toEqual({ origin: [-4, 24, -4], size: [8, 8, 8], name: 'hat', inflate: 0.5, uv: [32, 0] });
    expect(arm).toMatchObject({ parent: 'torso', pivot: [-5, 22, 0], mirror: true });
    expect(arm.cubes).toEqual([{ origin: [-8, 12, -2], size: [4, 12, 4], name: 'arm', pivot: [-5, 22, 0], rotation: [0, 0, 10], uv: [40, 16], mirror: false }]);
    expect(buildBedrockTemplate({ 'minecraft:geometry': [geo] }).height).toBe(32.5); // the hat stands out by 0.5
  });

  it('refuse projects in other formats', () => {
    expect(() => bbmodelGeometry({ meta: { model_format: 'java_block' }, elements: [], outliner: [] })).toThrow(/Bedrock-format/);
    expect(() => bbmodelGeometry({})).toThrow(/Bedrock-format/);
  });

  it('turn saved animations into Bedrock animation files', () => {
    const { animations } = bbmodelAnimations(PROJECT);
    expect(animations['animation.trainer_generic.idle']).toEqual({
      loop: true,
      bones: {
        head: {
          rotation: { 0: ['math.sin(q.anim_time*90)', 0, 5], 1: { pre: [1, 2, 3], post: [4, 5, 6] } },
          position: { 0.5: { post: [0, 1, 0], lerp_mode: 'step' } },
        },
      },
    });
    expect(animations['animation.trainer_generic.lose']).toEqual({ loop: 'hold_on_last_frame', animation_length: 2.5, bones: {} });
    const parsed = parseAnimations({ animations });
    expect([...parsed.keys()]).toEqual(['idle', 'lose']);
  });
});

describe('trainer skins', () => {
  const geo = bbmodelGeometry(PROJECT, 'trainer')['minecraft:geometry'][0];

  it('find each cube’s faces in the box UV layout, and what part of the trainer it is', () => {
    const cubes = skinCubes(geo);
    const head = cubes.find((c) => c.name === 'head');
    expect(head.faces).toMatchObject({ up: [8, 0, 8, 8], north: [8, 8, 8, 8], south: [24, 8, 8, 8] });
    expect(cubes.map(cubePart)).toEqual(['body', 'body', 'head', 'hat', 'arm']);
    expect(cubePart({ bone: 'eyelid_left', name: '', inflate: 0, size: [2, 1, 1] })).toBe('eyelid');
    expect(cubePart({ bone: 'pokeball', name: 'top1', inflate: 0, size: [4, 2, 4] })).toBe('ballTop');
    expect(cubePart({ bone: 'leg_left', name: 'pants layer', inflate: 0, size: [4, 12, 4] })).toBe('legLayer');
  });

  it('size the texture to the layout, in multiples of 16', () => {
    expect(skinSize(skinCubes(geo))).toEqual([64, 64]);
    const ball = { bones: [{ name: 'pokeball', cubes: [{ origin: [0, 0, 0], size: [4, 4, 4], uv: [112, 0] }] }] };
    expect(skinSize(skinCubes(ball))).toEqual([128, 64]);
  });

  it('give every name its own look, the same each time', () => {
    expect(trainerLook('Kai')).toEqual(trainerLook('Kai'));
    expect(trainerLook('Kai')).not.toEqual(trainerLook('Mira'));
    expect(trainerLook('Kai', { body: 'trainertiny' }).body).toBe('trainertiny');
    expect(BODIES).toContain(trainerLook('anyone').body);
  });

  it('paint a skin and flatten it into a front-view portrait', () => {
    const skin = paintTrainerSkin(geo, trainerLook('Kai'));
    expect([skin.width, skin.height]).toEqual([64, 64]);
    expect(skin.data).toHaveLength(64 * 64 * 4);
    const alpha = (x, y) => skin.data[(y * skin.width + x) * 4 + 3];
    expect(alpha(12, 12)).toBe(255); // the face
    expect(alpha(63, 0)).toBe(0); // outside every face
    const sprite = frontSprite(geo, skin);
    expect([sprite.width, sprite.height]).toEqual([12, 32]);
    expect(sprite.data[(4 * sprite.width + 6) * 4 + 3]).toBe(255); // the head, centred on the body
  });
});

describe('Cobblemon catalog', () => {
  it('picks a species’ base files, its male form when it has two, and its flame frames in order', () => {
    const files = ['charmander.geo.json', 'charmander.animation.json', 'charmander.png', 'charmander_shiny.png', 'charmander_flame10.png', 'charmander_flame2.png', 'charmander_flame1.png', 'variants/x.png'];
    expect(pickSpeciesFiles('gen1/0004_charmander/', files)).toEqual({
      id: 'charmander',
      dex: 4,
      dir: 'blockbench/pokemon/gen1/0004_charmander/',
      geo: 'charmander.geo.json',
      animation: 'charmander.animation.json',
      texture: 'charmander.png',
      layers: [{ frames: ['charmander_flame1.png', 'charmander_flame2.png', 'charmander_flame10.png'], fps: 8, emissive: true }],
    });
    const pikachu = pickSpeciesFiles('gen1/0025_pikachu', ['pikachu_female.geo.json', 'pikachu_male.geo.json', 'pikachu.animation.json', 'pikachu_shiny.png', 'pikachu_male.png']);
    expect(pikachu).toMatchObject({ geo: 'pikachu_male.geo.json', texture: 'pikachu_male.png' });
    expect(pikachu.layers).toBeUndefined();
    expect(pickSpeciesFiles('gen1/0151_mew', ['mew.geo.json', 'mew.png'])).toBeNull();
  });

  it('reads PNG sizes from the header', () => {
    const bytes = new Uint8Array(24);
    bytes.set([0x89, 0x50, 0x4e, 0x47], 0);
    bytes.set([0x49, 0x48, 0x44, 0x52], 12);
    new DataView(bytes.buffer).setUint32(16, 128);
    new DataView(bytes.buffer).setUint32(20, 64);
    expect(pngSize(bytes)).toEqual([128, 64]);
    expect(() => pngSize(new Uint8Array(24))).toThrow('not a PNG');
  });

  it('describes how a species moves and how tall it stands', () => {
    const geo = { description: { texture_width: 64, texture_height: 32 }, bones: [{ name: 'body', cubes: [{ origin: [0, 2, 0], size: [4, 10, 4], inflate: 0.5 }] }] };
    expect(geometryExtent(geo)).toEqual([1.5, 12.5]);
    const anims = (...names) => new Map(names.map((n) => [n, {}]));
    expect(describeSpecies(geo, anims('idle', 'walk', 'blink'), [128, 64])).toEqual({ height: 12.5, mode: 'ground', idle: 'idle', walk: 'walk', run: null, blink: 'blink', cry: null, faint: null });
    expect(describeSpecies(geo, anims('air_idle', 'air_fly'), [64, 32])).toMatchObject({ mode: 'air', idle: 'air_idle', walk: 'air_fly' });
    expect(describeSpecies(geo, anims(), [64, 32])).toMatchObject({ mode: 'ground', idle: null, walk: null }); // walked in code
    expect(() => describeSpecies(geo, anims('idle'), [64, 64])).toThrow(/texture is 64x64/);
    expect(() => describeSpecies({ bones: [] }, anims('idle'), [64, 64])).toThrow('empty geometry');
  });
});

describe('3D trainer appearances', () => {
  const kinds = Object.fromEntries([...BODIES, 'red'].map((id) => [id, { id }]));
  const library = {
    trainersAre3d: true,
    trainerKinds: kinds,
    trainers: [
      { id: 'cobblemon-kai', model: { kind: 'trainer', look: trainerLook('Kai') } },
      { id: 'red', model: { kind: 'red', look: null } },
    ],
  };

  it('give the player their pick, every bot its own look, and Red as a rival', () => {
    const appearances = assignAppearances(library, 24, 0, 5);
    expect(appearances[0].id).toBe('cobblemon-kai');
    expect(appearances.filter((a) => a.id === 'red')).toHaveLength(1);
    const bots = appearances.slice(1).filter((a) => a.id !== 'red');
    expect(bots.every((a) => BODIES.includes(a.model.kind) && a.model.look.body === a.model.kind)).toBe(true);
    expect(new Set(bots.map((a) => JSON.stringify(a.model.look))).size).toBe(bots.length);
    expect(assignAppearances(library, 24, 0, 5)).toEqual(appearances); // seeded
  });

  it('leave Red out of the bots when the player is Red', () => {
    const appearances = assignAppearances(library, 24, 1, 5);
    expect(appearances.map((a) => a.id).filter((id) => id === 'red')).toEqual(['red']);
    expect(appearances[0].id).toBe('red');
  });
});
