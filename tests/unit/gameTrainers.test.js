import { Box3, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { assignAppearances, buildGameLibrary } from '../../src/assets/library.js';
import { BODIES, trainerLook } from '../../src/assets/trainerSkins.js';
import { BODY_SHAPES, BONES, buildTrainerModel, createGameTrainerKinds, createGameTrainerView, sampleKeys, trainerMaterial } from '../../src/engine/gameTrainers.js';

/** Runs a view for `seconds` at 60 fps. */
function run(view, seconds, state = {}) {
  for (let t = 0; t < seconds; t += 1 / 60) view.update(0, 0, 1 / 60, { facingYaw: 0, ...state });
}

/** World position of a bone after the last update. */
function boneAt(view, name) {
  view.root.updateMatrixWorld(true);
  return new Vector3().setFromMatrixPosition(view.bones[name].matrixWorld);
}

describe('game-style trainers', () => {
  it('builds every body as one skinned mesh as tall as its shape, standing on the ground', () => {
    for (const body of BODIES) {
      const { mesh, bones, height } = buildTrainerModel(trainerLook('Kai', { body }), trainerMaterial());
      expect(bones.map((b) => b.name)).toEqual(BONES);
      expect(mesh.isSkinnedMesh).toBe(true);
      expect(height).toBe(BODY_SHAPES[body].height);
      const { attributes } = mesh.geometry;
      expect(Object.keys(attributes).sort()).toEqual(['color', 'normal', 'position', 'skinIndex', 'skinWeight']);
      expect(Math.max(...attributes.skinIndex.array)).toBeLessThan(BONES.length);
      const box = new Box3().setFromBufferAttribute(attributes.position);
      expect(box.min.y).toBeGreaterThan(-0.03);
      expect(box.min.y).toBeLessThan(0.02);
      // The top of the head, plus a little hair or a hat.
      expect(box.max.y).toBeGreaterThan(height * 0.97);
      expect(box.max.y).toBeLessThan(height * 1.25);
    }
  });

  it('builds every hair style, hat, bottom and extra a look can have', () => {
    const seen = new Set();
    for (let i = 0; i < 80; i++) {
      const look = trainerLook(`look-${i}`);
      seen.add(look.hairStyle).add(look.hat?.kind ?? 'no hat').add(look.bottom.kind);
      if (look.bag) seen.add('bag');
      if (look.jacket) seen.add('jacket');
      const { mesh } = buildTrainerModel(look, trainerMaterial());
      expect(mesh.geometry.attributes.position.count).toBeGreaterThan(1000);
    }
    for (const part of ['short', 'long', 'spiky', 'buzz', 'cap', 'beanie', 'band', 'no hat', 'pants', 'shorts', 'skirt', 'bag', 'jacket']) expect(seen).toContain(part);
  });

  it('stands at its simulation position and turns toward its heading', () => {
    const view = createGameTrainerView(trainerLook('Mira'), { seed: 1 });
    view.update(3, 7, 1 / 60, { facingYaw: 1 });
    expect(view.root.position.toArray()).toEqual([3, 0, 7]);
    expect(view.root.rotation.y).toBeCloseTo(1);
    view.update(3, 7, 0.05, { facingYaw: -1 });
    expect(view.root.rotation.y).toBeCloseTo(1 - 12 * 0.05); // turns at 12 rad/s
  });

  it('runs with legs and arms swinging in opposition, and stands still with arms relaxed', () => {
    const view = createGameTrainerView(trainerLook('Theo'), { seed: 2 });
    run(view, 1);
    expect(Math.abs(view.pose.thighLX)).toBeLessThan(0.05);
    expect(view.pose.armRZ).toBeGreaterThan(0.08); // out from the side
    expect(view.pose.armLZ).toBeLessThan(-0.08);
    let opposite = 0;
    for (let i = 0; i < 40; i++) {
      run(view, 1 / 60, { speed: 4.2 });
      if (Math.abs(view.pose.thighLX) > 0.3) {
        expect(Math.sign(view.pose.thighLX)).toBe(-Math.sign(view.pose.thighRX));
        expect(Math.sign(view.pose.armLX)).toBe(-Math.sign(view.pose.thighLX));
        opposite++;
      }
    }
    expect(opposite).toBeGreaterThan(10);
    expect(view.pose.spineX).toBeLessThan(-0.1); // leaning into the run
  });

  it('throws a Poké Ball: in the hand on the wind-up, flying after the release, then gone', () => {
    const view = createGameTrainerView(trainerLook('Juno'), { seed: 3 });
    const thrown = view.root.children.find((c) => c.isMesh);
    run(view, 0.2);
    expect(view.bones.ball.scale.x).toBeLessThan(0.01);
    view.sendOut();
    run(view, 0.25);
    expect(view.bones.ball.scale.x).toBe(1);
    expect(view.pose.armRX).toBeLessThan(-1.5); // wound up behind
    expect(thrown.visible).toBe(false);
    run(view, 0.25);
    expect(view.bones.ball.scale.x).toBeLessThan(0.01);
    expect(thrown.visible).toBe(true);
    expect(thrown.position.z).toBeLessThan(0); // out in front (fronts face -z)
    run(view, 0.6);
    expect(thrown.visible).toBe(false);
    expect(Math.abs(view.pose.armRX)).toBeLessThan(0.1);
  });

  it('kneels when it loses, and closes its eyes', () => {
    const view = createGameTrainerView(trainerLook('Rex', { body: 'trainertall' }), { seed: 4 });
    run(view, 0.2);
    const standing = boneAt(view, 'hips').y;
    view.lose();
    run(view, 1);
    expect(view.fallenFor).toBeGreaterThan(0.9);
    const knee = boneAt(view, 'shinL');
    expect(knee.y).toBeLessThan(0.08); // knees on the ground
    expect(boneAt(view, 'hips').y).toBeLessThan(standing * 0.75);
    expect(view.bones.eyes.scale.y).toBeLessThan(0.2);
    view.win(); // too late to win
    expect(view.pose.armRX).toBeLessThan(1);
  });

  it('cheers with both arms up when it wins', () => {
    const view = createGameTrainerView(trainerLook('Lumi'), { seed: 5 });
    view.win();
    run(view, 0.8);
    expect(view.pose.armLX).toBeGreaterThan(2);
    expect(view.pose.armRX).toBeGreaterThan(2);
    expect(boneAt(view, 'ball').y).toBeGreaterThan(boneAt(view, 'eyes').y); // hands above the head
  });

  it('tucks and turns over in a dodge roll, then stands up again', () => {
    const view = createGameTrainerView(trainerLook('Pip'), { seed: 6 });
    run(view, 0.2, { speed: 4.2 });
    view.update(0, 0, 1 / 60, { speed: 10.5, rolling: 0.5, facingYaw: 0 });
    const pivot = view.mesh.parent;
    expect(pivot.rotation.x).toBeCloseTo(-Math.PI);
    expect(view.pose.thighLX).toBeGreaterThan(1.2);
    run(view, 0.5);
    expect(pivot.rotation.x).toBe(0);
    expect(view.pose.thighLX).toBeLessThan(0.1);
  });

  it('blinks now and then', () => {
    const view = createGameTrainerView(trainerLook('Sora'), { seed: 7 });
    let closed = 0;
    for (let i = 0; i < 60 * 12; i++) {
      run(view, 1 / 60);
      if (view.bones.eyes.scale.y < 0.5) closed++;
    }
    expect(closed).toBeGreaterThan(2);
    expect(closed).toBeLessThan(60);
  });

  it('offers a kind per body that makes views on that body', () => {
    const kinds = createGameTrainerKinds();
    expect(Object.keys(kinds)).toEqual(BODIES);
    const view = kinds.trainertiny.createView(trainerLook('Pip', { body: 'trainer' }), { seed: 1 });
    expect(view.height).toBe(BODY_SHAPES.trainertiny.height);
    view.dispose();
  });

  it('samples keyframes with easing and holds the ends', () => {
    const keys = [[0, 0], [1, 10], [2, 4]];
    expect(sampleKeys(keys, -1)).toBe(0);
    expect(sampleKeys(keys, 0.5)).toBeCloseTo(5);
    expect(sampleKeys(keys, 0.25)).toBeLessThan(2.5); // eased in
    expect(sampleKeys(keys, 2)).toBe(4);
    expect(sampleKeys(keys, 9)).toBe(4);
  });
});

describe('the game-style library', () => {
  const base = { report: { manifest: 'missing' }, starters: [{ id: 'bulbasaur' }] };
  const library = buildGameLibrary(base, { trainerKinds: createGameTrainerKinds(), env: {} });

  it('has the Cobblemon cast in the same outfits, as game-style trainers', () => {
    expect(library.style).toBe('game');
    expect(library.trainersAre3d).toBe(true);
    expect(library.trainers.map((t) => t.name)).toEqual(['Kai', 'Mira', 'Theo', 'Juno', 'Rex', 'Lumi', 'Pip', 'Sora']);
    for (const trainer of library.trainers) {
      expect(trainer.model.look).toEqual(trainerLook(trainer.name, { body: trainer.model.kind }));
      expect(library.trainerKinds[trainer.model.kind]).toBeDefined();
    }
    expect(library.starters).toBe(base.starters);
  });

  it('gives every bot its own look, and no rival from Cobblemon', () => {
    const appearances = assignAppearances(library, 24, 2, 9);
    expect(appearances[0]).toBe(library.trainers[2]);
    expect(appearances.some((a) => a.id === 'red')).toBe(false);
    expect(new Set(appearances.map((a) => JSON.stringify(a.model.look))).size).toBe(24);
    for (const a of appearances) expect(library.trainerKinds[a.model.kind]).toBeDefined();
  });
});
