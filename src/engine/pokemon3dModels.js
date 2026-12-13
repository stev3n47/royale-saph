// Pokémon 3D API models in the scene (assets/pokemon3d.js), behind the same species interface as Cobblemon's
// (engine/pokemonModels.js), so partners and wild Pokémon can show either set. Most of these models have no
// animations and many no skeleton. Where a skeleton has the games' LThigh/RThigh and LArm/RArm bones, legs
// and arms swing in code; everything else hops as it moves and breathes as it stands.
import { AnimationMixer, Box3, Group, LoopOnce, Quaternion, Vector3 } from 'three';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneScene } from 'three/addons/utils/SkeletonUtils.js';
import { REQUEST_MS, limitConcurrency, withTimeout } from '../assets/cobblemon.js';
import { pokemon3dRoster, pokemon3dUrl } from '../assets/pokemon3d.js';

const MAX_REQUESTS = 6;
const IDLE_SPEED = 0.25; // units per second
const WALK_REFERENCE = 2.6; // speed at which walk clips play at their own pace
const TURN_RATE = 10; // radians per second
const HOVER = 0.55; // world units above the ground for Pokémon that only fly
const FAINT_SECONDS = 0.35;
const DEG = Math.PI / 180;

/** Clip roles by name: the games' own (pm0001_00_00_walk01_loop) and the uploaders' (001walk, bd_wait00). */
const ROLES = {
  idle: [/defaultwait\d*_loop/, /defaultidle/, /idle/, /idol/, /wait\d*(_loop)?$/, /^base layer$/],
  walk: [/walk\d*_loop/, /walk/],
  run: [/run\d*_loop/, /run/],
  faint: [/down\d*_start/, /(^|[^a-z])ko\d*$/, /faint/],
};

/** Names that exporters give a lone clip, after the "Armature|" prefix. */
const GENERIC = /^(\w*action(\.\d+)?|animation|take \d+)$/;

/**
 * The clips that play each role, by name. A lone clip with no role's name shows the model as its uploader
 * meant, where the rest pose is often tipped over or T-posed: one with an exporter's name (ArmatureAction,
 * Take 001) loops as idle, and one named for something else (Impactrueno, a Thunderbolt) holds its first
 * frame as a `pose`.
 */
export function clipRoles(clips) {
  const names = clips.map((clip) => clip.name.toLowerCase().replace(/^.*\|/, ''));
  const roles = {};
  for (const [role, patterns] of Object.entries(ROLES)) {
    for (const pattern of patterns) {
      const index = names.findIndex((name) => pattern.test(name));
      if (index >= 0) {
        roles[role] = clips[index];
        break;
      }
    }
  }
  if (clips.length === 1 && !Object.keys(roles).length) roles[GENERIC.test(names[0]) ? 'idle' : 'pose'] = clips[0];
  return roles;
}

const LIMB = /^(L|R)_?(Thigh|Leg|Arm)(?:_\d+)?$/;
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
 * Bones to swing in code: thighs (or legs, if there are no thighs) and arms, which are lowered first if they
 * are held out in a T-pose. Each swings about the model's side-to-side axis (x of `root`), whatever way its
 * own axes point, so `axis` is that axis in its parent's space.
 */
export function limbSwings(root) {
  root.updateWorldMatrix(true, true);
  const toModel = root.matrixWorld.clone().invert();
  const fromWorld = root.getWorldQuaternion(new Quaternion()).invert();
  const found = { Thigh: [], Leg: [], Arm: [] };
  root.traverse((node) => {
    const match = node.isBone && LIMB.exec(node.name);
    if (match) found[match[2]].push({ bone: node, left: match[1] === 'L' });
  });
  const legs = found.Thigh.length ? found.Thigh : found.Leg;
  return [...legs.map((l) => ({ ...l, arm: false })), ...found.Arm.map((a) => ({ ...a, arm: true }))].map(({ bone, left, arm }) => {
    // The parent's orientation in the model's frame, inverted: model directions to the parent's.
    const toParent = bone.parent.getWorldQuaternion(new Quaternion()).premultiply(fromWorld).invert();
    if (arm) relaxArm(bone, toParent, toModel);
    return {
      bone,
      rest: bone.quaternion.clone(),
      axis: new Vector3(1, 0, 0).applyQuaternion(toParent),
      sign: (left ? 1 : -1) * (arm ? -1 : 1),
      amplitude: arm ? 20 * DEG : 30 * DEG,
    };
  });
}

/**
 * Height, centre and lowest point of a glTF scene, in its own units: in the first frame of `clip` if given
 * (some models' rest poses are tipped over or scaled away from the pose their clip shows), then back in its
 * rest pose.
 */
function measure(scene, clip) {
  const rest = [];
  scene.traverse((node) => rest.push([node, node.position.clone(), node.quaternion.clone(), node.scale.clone()]));
  const mixer = clip && new AnimationMixer(scene);
  if (mixer) {
    mixer.clipAction(clip).play();
    mixer.update(0);
  }
  scene.updateMatrixWorld(true);
  scene.traverse((node) => {
    if (!node.isSkinnedMesh) return;
    node.skeleton.update();
    node.computeBoundingBox(); // three keeps a skinned mesh's box until it is recomputed
  });
  const box = new Box3().setFromObject(scene);
  scene.traverse((node) => node.isSkinnedMesh && (node.boundingBox = null)); // the rest pose's, when next asked
  const centre = box.getCenter(new Vector3());
  if (mixer) {
    mixer.stopAllAction();
    mixer.uncacheRoot(scene);
    for (const [node, position, quaternion, scale] of rest) {
      node.position.copy(position);
      node.quaternion.copy(quaternion);
      node.scale.copy(scale);
    }
    scene.updateMatrixWorld(true);
  }
  return { height: Math.max(1e-6, box.max.y - box.min.y), offset: new Vector3(-centre.x, -box.min.y, -centre.z) };
}

function disposeMaterial(material) {
  for (const value of Object.values(material)) if (value?.isTexture) value.dispose();
  material.dispose();
}

/** A species from a model loaded by openPokemon3d(): { id, meta: roster entry, gltf }. */
export function createGltfSpecies(model) {
  const { scene, animations } = model.gltf;
  const roles = clipRoles(animations);
  const fit = measure(scene, roles.idle ?? roles.pose);
  scene.traverse((node) => {
    if (!node.isMesh) return;
    // There is no environment map to reflect, so metal would render black.
    for (const material of [node.material].flat()) if (material.metalness !== undefined) material.metalness = 0;
  });
  const species = {
    id: model.id,
    meta: model.meta,
    /** In Cobblemon model pixels, after the Cobblemon species of the same number, so both sets match in size. */
    height: model.meta.height,
    update() {},
    view: (options) => createGltfView(species, scene, animations, roles, fit, options),
    dispose() {
      scene.traverse((node) => {
        if (!node.isMesh) return;
        node.geometry.dispose();
        for (const material of [node.material].flat()) disposeMaterial(material);
      });
    },
  };
  return species;
}

function createGltfView(species, template, clips, roles, fit, { scale, seed = 1, yaw = 0 }) {
  const model = cloneScene(template);
  const swings = clips.length ? [] : limbSwings(model); // clips own the bones they play
  model.position.copy(fit.offset);
  model.traverse((node) => {
    if (!node.isMesh) return;
    node.castShadow = true;
    node.receiveShadow = true;
    if (node.isSkinnedMesh) node.frustumCulled = false; // its bounds are the rest pose's
  });
  const turn = new Group(); // glTF fronts face +z; the game's face -z
  turn.rotation.y = Math.PI;
  turn.add(model);
  const body = new Group(); // hops, tips over and breathes about the feet
  const size = (scale * species.height) / fit.height;
  body.scale.setScalar(size);
  body.add(turn);
  const root = new Group();
  root.add(body);
  root.rotation.y = yaw;

  const mixer = clips.length ? new AnimationMixer(model) : null;
  const action = (role) => roles[role] && mixer.clipAction(roles[role]);
  let base = null;
  const play = (next, timeScale = 1) => {
    if (!next) return;
    next.timeScale = timeScale;
    if (next === base) return;
    next.reset().fadeIn(base ? 0.2 : 0).play();
    base?.fadeOut(0.2);
    base = next;
  };
  if (mixer) play(action('idle'));
  if (mixer && roles.pose) play(action('pose'), 0); // held at its first frame

  let random = seed >>> 0 || 1;
  const next = () => (random = (Math.imul(random, 1664525) + 1013904223) >>> 0) / 4294967296;
  let time = next() * 10;
  let phase = 0;
  let current = yaw;
  let smoothed = 0;
  let fainted = null; // seconds since faint(), or null
  let hopFor = 0; // seconds left of a cry's hop
  const q = new Quaternion();
  const hover = species.meta?.mode === 'air' ? HOVER : 0;

  return {
    root,
    height: scale * species.height,
    cry() {
      hopFor = 0.3;
    },
    faint() {
      if (fainted !== null) return;
      fainted = 0;
      const down = mixer && action('faint');
      if (down) {
        down.setLoop(LoopOnce, 1).clampWhenFinished = true;
        play(down);
      }
    },
    update(dt, { speed = 0, heading = current, run = false } = {}) {
      time += dt;
      smoothed += (speed - smoothed) * Math.min(1, dt * 12);
      const moving = smoothed > IDLE_SPEED && fainted === null;
      if (moving) {
        const delta = Math.atan2(Math.sin(heading - current), Math.cos(heading - current));
        current += Math.sign(delta) * Math.min(Math.abs(delta), TURN_RATE * dt);
      }
      root.rotation.y = current;
      const pace = Math.min(2, Math.max(0.8, smoothed / WALK_REFERENCE));
      if (mixer && fainted === null) {
        if (!moving) play(action('idle'));
        else if (run && action('run')) play(action('run'));
        else play(action('walk') ?? action('run') ?? action('idle'), pace);
      }
      if (root.visible) mixer?.update(dt);

      // Code-driven motion for what the model's clips don't cover.
      const walking = moving && !roles.walk;
      phase += walking ? smoothed * dt * 5 : 0;
      const amount = walking ? Math.min(1, smoothed / WALK_REFERENCE) : 0;
      for (const limb of swings) {
        limb.bone.quaternion.copy(q.setFromAxisAngle(limb.axis, Math.sin(phase) * limb.sign * limb.amplitude * amount)).multiply(limb.rest);
      }
      hopFor = Math.max(0, hopFor - dt);
      const hop = (walking && !swings.length ? Math.abs(Math.sin(phase)) * 0.12 * amount : 0) + Math.sin((hopFor / 0.3) * Math.PI) * 0.15;
      body.position.y = (hover ? hover + Math.sin(time * 2.2) * 0.06 : 0) + hop;
      const still = !mixer && !moving && fainted === null;
      body.scale.set(size, size * (still ? 1 + Math.sin(time * 2.4) * 0.015 : 1), size);
      if (fainted !== null) {
        fainted += dt;
        if (!(mixer && roles.faint)) body.rotation.z = Math.min(1, fainted / FAINT_SECONDS) * (Math.PI / 2);
      }
    },
    dispose() {
      mixer?.stopAllAction();
      mixer?.uncacheRoot(model);
      model.traverse((node) => node.isSkinnedMesh && node.skeleton.dispose());
    },
  };
}

let loader = null;
function loadGltf(url) {
  if (!loader) {
    const draco = new DRACOLoader().setDecoderPath(`${import.meta.env?.BASE_URL ?? '/'}vendor/draco/`);
    loader = new GLTFLoader().setCrossOrigin('anonymous').setDRACOLoader(draco);
  }
  return loader.loadAsync(url);
}

/**
 * The Pokémon 3D API set, as a source like openCobblemon()'s: { ready, info, roster(), species(id), build }.
 * Its roster takes names, sizes and flyers from `cobblemon`'s (once that is ready). `load` replaces the
 * glTF loader, for tests.
 */
export function openPokemon3d({ cobblemon, load = loadGltf, budgetMs = REQUEST_MS } = {}) {
  const info = { source: 'loading', pokemon: 0 };
  let roster = [];
  let byId = new Map();
  const gate = limitConcurrency((url) => withTimeout(load(url), budgetMs), MAX_REQUESTS);
  const ready = Promise.resolve(cobblemon?.ready).then(() => {
    roster = pokemon3dRoster(cobblemon?.roster() ?? []);
    byId = new Map(roster.map((entry) => [entry.id, entry]));
    info.source = 'pokemon3d';
    info.pokemon = roster.length;
  });
  const cache = new Map();
  async function loadSpecies(id) {
    await ready;
    const entry = byId.get(id);
    if (!entry) throw new Error(`no model for ${id}`);
    return { id, meta: entry, gltf: await gate(pokemon3dUrl(entry.dex)), skipped: [] };
  }
  return {
    ready,
    info,
    roster: () => roster,
    species(id) {
      if (!cache.has(id)) cache.set(id, loadSpecies(id));
      return cache.get(id);
    },
    build: createGltfSpecies,
  };
}
