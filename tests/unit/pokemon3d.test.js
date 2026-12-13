import { AnimationClip, Bone, Box3, BoxGeometry, Group, Mesh, MeshStandardMaterial, Vector3, VectorKeyframeTrack } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_HEIGHT, POKEMON_3D, POKEMON_3D_DEX, parseRanges, pokemon3dRoster, pokemon3dUrl } from '../../src/assets/pokemon3d.js';
import { clipRoles, createGltfSpecies, limbSwings, openPokemon3d } from '../../src/engine/pokemon3dModels.js';
import { createSpeciesCache } from '../../src/engine/pokemonModels.js';

describe('Pokémon 3D API set', () => {
  it('parses dex ranges', () => {
    expect(parseRanges('1-3,7,9-10')).toEqual([1, 2, 3, 7, 9, 10]);
  });

  it('lists the models at the pinned commit, without the heavy ones', () => {
    expect(POKEMON_3D_DEX).toHaveLength(932);
    expect(new Set(POKEMON_3D_DEX).size).toBe(932);
    for (const dex of [1, 4, 7, 25, 1025]) expect(POKEMON_3D_DEX).toContain(dex);
    for (const dex of [149, 160, 249]) expect(POKEMON_3D_DEX).not.toContain(dex); // over 2 MB
    expect(POKEMON_3D.commit).toMatch(/^[0-9a-f]{40}$/);
  });

  it('loads models from GitHub at the pinned commit, with the male file where there is no plain one', () => {
    expect(pokemon3dUrl(25)).toBe(`https://raw.githubusercontent.com/Pokemon-3D-api/assets/${POKEMON_3D.commit}/models/opt/regular/25.glb`);
    expect(pokemon3dUrl(668)).toMatch(/\/668-M\.glb$/);
  });

  it('names and sizes the roster after Cobblemon, and falls back where Cobblemon has no species', () => {
    const roster = pokemon3dRoster([
      { id: 'bulbasaur', dex: 1, height: 20, mode: 'ground' },
      { id: 'zubat', dex: 41, height: 18, mode: 'air' },
    ]);
    expect(roster).toHaveLength(932);
    expect(roster[0]).toEqual({ id: 'bulbasaur', dex: 1, height: 20, mode: 'ground' });
    expect(roster.find((entry) => entry.dex === 41).mode).toBe('air');
    expect(roster.find((entry) => entry.dex === 2)).toEqual({ id: 'dex-2', dex: 2, height: DEFAULT_HEIGHT, mode: 'ground' });
  });
});

const clip = (name, track) => new AnimationClip(name, 1, track ? [track] : []);

describe('clip roles', () => {
  it("recognises the games' clip names and the uploaders'", () => {
    const clips = [
      clip('pm0001_00_00_defaultwait01_loop'),
      clip('model_skeleton|001Walk'),
      clip('pm0001_00_00_run01_loop'),
      clip('001ko'),
    ];
    const roles = clipRoles(clips);
    expect(roles.idle).toBe(clips[0]);
    expect(roles.walk).toBe(clips[1]);
    expect(roles.run).toBe(clips[2]);
    expect(roles.faint).toBe(clips[3]);
  });

  it('takes a lone "Base Layer" as idle and leaves missing roles out', () => {
    const roles = clipRoles([clip('Base Layer'), clip('pm0004_00_00_down01_start')]);
    expect(roles.idle.name).toBe('Base Layer');
    expect(roles.faint.name).toBe('pm0004_00_00_down01_start');
    expect(roles.walk).toBeUndefined();
    expect(clipRoles([clip('tokko'), clip('bd_wait00')]).faint).toBeUndefined(); // "ko" counts only after a number or alone
    expect(clipRoles([clip('bd_walk'), clip('bd_wait00')]).idle.name).toBe('bd_wait00');
  });

  it("loops a lone clip with an exporter's name as idle, and holds a lone clip of another name as a pose", () => {
    for (const name of ['Armature|ArmatureAction', 'ArmatureAction.001', 'Take 001', 'Animation']) {
      expect(Object.keys(clipRoles([clip(name)]))).toEqual(['idle']);
    }
    for (const name of ['Impactrueno', 'Dancing']) expect(Object.keys(clipRoles([clip(name)]))).toEqual(['pose']);
    expect(Object.keys(clipRoles([clip('Impactrueno'), clip('Dancing')]))).toEqual([]);
  });
});

/** A rig like the games': hips turned a quarter, legs straight down, arms held out in a T-pose. */
function rig() {
  const root = new Group();
  const hips = new Bone();
  hips.name = 'Hips';
  hips.rotation.y = Math.PI / 2; // the hips' own x points along the model's z
  root.add(hips);
  const limb = (name, from, to) => {
    const bone = new Bone();
    bone.name = name;
    bone.position.copy(from);
    const end = new Bone();
    end.name = `${name}End`;
    end.position.copy(to);
    bone.add(end);
    hips.add(bone);
    return bone;
  };
  // Positions are in the hips' space, whose z is the model's x.
  return {
    root,
    lThigh: limb('LThigh', new Vector3(0, 0, -0.2), new Vector3(0, -1, 0)),
    rThigh: limb('RThigh', new Vector3(0, 0, 0.2), new Vector3(0, -1, 0)),
    lArm: limb('L_Arm', new Vector3(0, 1, -0.3), new Vector3(0, 0, -1)), // straight out to the model's -x
    rArm: limb('R_Arm', new Vector3(0, 1, 0.3), new Vector3(0, 0, 1)),
  };
}

const endOf = (bone) => {
  bone.parent.updateMatrixWorld(true);
  return bone.children[0].getWorldPosition(new Vector3()).sub(bone.getWorldPosition(new Vector3()));
};

describe('limb swings', () => {
  it('finds thighs and arms, with opposite signs on each side and arms against legs', () => {
    const { root, lThigh, rThigh, lArm, rArm } = rig();
    const swings = limbSwings(root);
    const sign = (bone) => swings.find((s) => s.bone === bone).sign;
    expect(swings).toHaveLength(4);
    expect([sign(lThigh), sign(rThigh), sign(lArm), sign(rArm)]).toEqual([1, -1, -1, 1]);
  });

  it('lowers arms held out in a T-pose and leaves legs alone', () => {
    const { root, lThigh, lArm, rArm } = rig();
    limbSwings(root);
    expect(endOf(lArm).y).toBeLessThan(-0.8);
    expect(endOf(rArm).y).toBeLessThan(-0.8);
    expect(endOf(lThigh).y).toBeCloseTo(-1);
  });

  it("swings about the model's side-to-side axis, whatever way the parent bone faces", () => {
    const { root, lThigh } = rig();
    const swing = limbSwings(root).find((s) => s.bone === lThigh);
    lThigh.quaternion.setFromAxisAngle(swing.axis, 0.5).multiply(swing.rest);
    const end = endOf(lThigh);
    expect(end.x).toBeCloseTo(0); // not sideways
    expect(Math.abs(end.z)).toBeCloseTo(Math.sin(0.5));
    expect(end.y).toBeCloseTo(-Math.cos(0.5));
  });
});

/** A glTF scene: one box 1 x 2 x 1, floating 5 above the origin and off centre. */
function fakeGltf(animations = []) {
  const scene = new Group();
  const box = new Mesh(new BoxGeometry(1, 2, 1), new MeshStandardMaterial({ metalness: 1 }));
  box.name = 'box';
  box.position.set(3, 6, -1);
  scene.add(box);
  return { scene, animations };
}

const model = (gltf, meta = { id: 'bulbasaur', dex: 1, height: 20, mode: 'ground' }) => ({ id: meta.id, meta, gltf, skipped: [] });
const boundsOf = (object) => {
  object.updateMatrixWorld(true);
  return new Box3().setFromObject(object);
};

describe('glTF species', () => {
  it("stands on the ground, centred, as tall as Cobblemon's species", () => {
    const gltf = fakeGltf();
    const species = createGltfSpecies(model(gltf));
    expect(species.height).toBe(20);
    expect(gltf.scene.children[0].material.metalness).toBe(0);
    const view = species.view({ scale: 0.05 });
    expect(view.height).toBeCloseTo(1);
    view.update(0, {});
    const box = boundsOf(view.root);
    expect(box.max.y - box.min.y).toBeCloseTo(1, 1); // breathing changes it by under 2 %
    expect(box.min.y).toBeCloseTo(0);
    expect((box.min.x + box.max.x) / 2).toBeCloseTo(0);
    expect((box.min.z + box.max.z) / 2).toBeCloseTo(0);
    view.dispose();
    species.dispose();
  });

  it('hops on a cry and tips over when it faints, if it has no clips for them', () => {
    const view = createGltfSpecies(model(fakeGltf())).view({ scale: 0.05 });
    const body = view.root.children[0];
    view.cry();
    view.update(0.15, {});
    expect(body.position.y).toBeCloseTo(0.15);
    view.update(0.3, {});
    expect(body.position.y).toBeCloseTo(0);
    view.faint();
    view.update(0.5, {});
    expect(body.rotation.z).toBeCloseTo(Math.PI / 2);
  });

  it('turns toward its heading as it moves, and hops if it has no legs to swing', () => {
    const view = createGltfSpecies(model(fakeGltf())).view({ scale: 0.05 });
    let highest = 0;
    for (let i = 0; i < 60; i++) {
      view.update(1 / 60, { speed: 3, heading: 1 });
      highest = Math.max(highest, view.root.children[0].position.y);
    }
    expect(view.root.rotation.y).toBeCloseTo(1);
    expect(highest).toBeGreaterThan(0.05);
  });

  it('floats above the ground if it only flies', () => {
    const meta = { id: 'zubat', dex: 41, height: 18, mode: 'air' };
    const view = createGltfSpecies(model(fakeGltf(), meta)).view({ scale: 0.05 });
    view.update(0.1, {});
    expect(view.root.children[0].position.y).toBeGreaterThan(0.4);
  });

  it('plays its idle clip and its own faint clip in place of the code-driven ones', () => {
    const rise = new VectorKeyframeTrack('box.position', [0, 1], [3, 6, -1, 3, 8, -1]);
    const gltf = fakeGltf([clip('pm0001_00_00_defaultwait01_loop', rise), clip('pm0001_00_00_down01_start')]);
    const view = createGltfSpecies(model(gltf)).view({ scale: 0.05 });
    const box = view.root.getObjectByName('box');
    view.update(0.5, {});
    expect(box.position.y).toBeCloseTo(7);
    view.faint();
    view.update(1, {});
    expect(view.root.children[0].rotation.z).toBe(0);
    view.dispose();
  });

  it('measures its size in the first frame of its idle clip, not in its rest pose', () => {
    const grow = new VectorKeyframeTrack('box.scale', [0, 1], [1, 2, 1, 1, 2, 1]);
    const view = createGltfSpecies(model(fakeGltf([clip('Armature|ArmatureAction', grow)]))).view({ scale: 0.05 });
    view.update(0.5, {});
    const box = boundsOf(view.root);
    expect(box.max.y - box.min.y).toBeCloseTo(1);
    expect(box.min.y).toBeCloseTo(0);
  });

  it('holds a lone clip named for something else at its first frame', () => {
    const leap = new VectorKeyframeTrack('box.position', [0, 1], [3, 6, -1, 3, 9, -1]);
    const view = createGltfSpecies(model(fakeGltf([clip('Impactrueno', leap)]))).view({ scale: 0.05 });
    view.update(0.5, {});
    view.update(0.5, { speed: 3 });
    expect(view.root.getObjectByName('box').position.y).toBeCloseTo(6);
    expect(boundsOf(view.root).min.y).toBeGreaterThan(-0.01);
  });

  it('builds through the species cache', () => {
    const cache = createSpeciesCache({ build: createGltfSpecies });
    const species = cache.add(model(fakeGltf()));
    expect(species.view({ scale: 0.05 }).root).toBeInstanceOf(Group);
    expect(cache.get('bulbasaur')).toBe(species);
    cache.dispose();
  });
});

describe('openPokemon3d', () => {
  const cobblemon = { ready: Promise.resolve(), roster: () => [{ id: 'bulbasaur', dex: 1, height: 20, mode: 'ground' }] };

  it("takes its roster from Cobblemon's once that is ready, and loads each model once", async () => {
    const gltf = fakeGltf();
    const load = vi.fn(async () => gltf);
    const source = openPokemon3d({ cobblemon, load });
    expect(source.info.source).toBe('loading');
    await source.ready;
    expect(source.info).toEqual({ source: 'pokemon3d', pokemon: 932 });
    expect(source.roster()[0].id).toBe('bulbasaur');
    const loaded = await source.species('bulbasaur');
    expect(loaded).toMatchObject({ id: 'bulbasaur', meta: { dex: 1, height: 20 }, gltf, skipped: [] });
    expect(await source.species('bulbasaur')).toBe(loaded);
    expect(load).toHaveBeenCalledTimes(1);
    expect(load.mock.calls[0][0]).toBe(pokemon3dUrl(1));
    expect(source.build).toBe(createGltfSpecies);
  });

  it('rejects species it has no model for, failed loads and loads that take too long', async () => {
    const failing = openPokemon3d({ cobblemon, load: async () => Promise.reject(new Error('HTTP 404')) });
    await expect(failing.species('missingno')).rejects.toThrow('no model for missingno');
    await expect(failing.species('bulbasaur')).rejects.toThrow('HTTP 404');
    const stalled = openPokemon3d({ cobblemon, load: () => new Promise(() => {}), budgetMs: 10 });
    await expect(stalled.species('bulbasaur')).rejects.toThrow('timed out');
  });

  it('still lists every model without Cobblemon', async () => {
    const source = openPokemon3d({ load: async () => fakeGltf() });
    await source.ready;
    expect(source.roster()[0]).toEqual({ id: 'dex-1', dex: 1, height: DEFAULT_HEIGHT, mode: 'ground' });
  });
});
