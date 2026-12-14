// Pokémon 3D API models in the scene (assets/pokemon3d.js), behind the same species interface as Cobblemon's
// (engine/pokemonModels.js), so partners and wild Pokémon can show either set. Most of these models have no
// animations: those with the games' skeletons are animated in code (engine/rigMotion.js), and those without
// one move as a whole: they waddle, lean into their steps, look around, breathe and now and then hop.
import { AnimationMixer, Box3, Group, LoopOnce, Vector3 } from 'three';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneScene } from 'three/addons/utils/SkeletonUtils.js';
import { REQUEST_MS, limitConcurrency, withTimeout } from '../assets/cobblemon.js';
import { pokemon3dRoster, pokemon3dUrl } from '../assets/pokemon3d.js';
import { createRigMotion, wander } from './rigMotion.js';

const MAX_REQUESTS = 6;
const IDLE_SPEED = 0.25; // units per second
const WALK_REFERENCE = 2.6; // speed at which walk clips play at their own pace
const TURN_RATE = 10; // radians per second
const HOVER = 0.55; // world units above the ground for Pokémon that only fly
const FAINT_SECONDS = 0.35;
const FLINCH_SECONDS = 0.28;
const STRIDE = 1.6; // distance covered in one walk cycle (two steps), in body heights
const MAX_CYCLES = 2.5; // walk cycles per second, at most
const DEG = Math.PI / 180;

/** Clip roles by name: the games' own (pm0001_00_00_walk01_loop) and the uploaders' (001walk, bd_wait00). */
const ROLES = {
  idle: [/defaultwait\d*_loop/, /defaultidle/, /idle/, /idol/, /wait[a-z]?\d*(_loop)?$/, /^base layer$/],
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
  // "Armature|pm0887_00_00_ba10_waitA01|Base Layer" -> "pm0887_00_00_ba10_waita01"
  const names = clips.map((clip) => clip.name.toLowerCase().replace(/(.)\|base layer$/, '$1').replace(/^.*\|/, ''));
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
  const motion = clips.length ? null : createRigMotion(model, { seed }); // clips own the bones they play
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
  const body = new Group(); // hops, waddles, tips over and breathes about the feet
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
  let flinchFor = 0; // seconds left of rocking back from a hit
  let gait = 0; // how far into its walk, eased: 0 standing, 1 walking
  const hover = species.meta?.mode === 'air' ? HOVER : 0;
  const height = scale * species.height;
  const whole = !mixer && !motion; // nothing to animate inside: the body moves as one piece
  const waddle = whole || (mixer && !roles.walk) ? 7 * DEG : 0;
  const bounce = { next: 3 + next() * 6, left: 0 }; // now and then, a whole body hops on the spot

  return {
    root,
    height,
    cry() {
      hopFor = 0.3;
    },
    /** Its move: a hop toward the rival (partners.js lunges it there). */
    attack() {
      if (fainted === null) hopFor = 0.3;
    },
    /** A hit: it rocks back. */
    hurt() {
      if (fainted === null) flinchFor = FLINCH_SECONDS;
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
    update(dt, { speed = 0, heading = current, run = false, turn = false } = {}) {
      time += dt;
      smoothed += (speed - smoothed) * Math.min(1, dt * 12);
      const moving = smoothed > IDLE_SPEED && fainted === null;
      if (moving || (turn && fainted === null)) {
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
      gait += ((walking ? Math.min(1, smoothed / WALK_REFERENCE) : 0) - gait) * Math.min(1, dt * 8);
      if (walking) phase += Math.min(MAX_CYCLES, smoothed / (STRIDE * height)) * 2 * Math.PI * dt;
      motion?.update(dt, { time, phase, walk: gait, fly: hover > 0 });

      const step = Math.abs(Math.sin(phase)); // 0 as a foot lands, 1 mid-step
      const lift = step * gait * (motion?.legs ? 0.035 : whole ? 0.09 : 0.06);
      hopFor = Math.max(0, hopFor - dt);
      bounce.next -= whole && !moving && fainted === null ? dt : 0;
      if (bounce.next <= 0) {
        bounce.left = 0.32;
        bounce.next = 3 + next() * 6;
      }
      bounce.left = Math.max(0, bounce.left - dt);
      const hops = Math.sin((hopFor / 0.3) * Math.PI) * 0.15 + Math.sin((bounce.left / 0.32) * Math.PI) * 0.07;
      body.position.y = (hover ? hover + Math.sin(time * 2.2) * 0.06 : 0) + (lift + hops) * height;
      // A whole body squashes as it lands and stretches mid-step, and breathes while it stands.
      const stretch = whole ? (step - 0.5) * 0.08 * gait + Math.sin(time * 2.4) * 0.02 * (1 - gait) : 0;
      body.scale.set(size * (1 - stretch / 2), size * (1 + stretch), size * (1 - stretch / 2));
      flinchFor = Math.max(0, flinchFor - dt);
      if (fainted === null) {
        body.rotation.z = Math.sin(phase) * waddle * gait;
        // Leans into its steps (a whole body), and rocks back when hit.
        body.rotation.x = (whole ? -5 * DEG * gait : 0) + Math.sin((flinchFor / FLINCH_SECONDS) * Math.PI) * 18 * DEG;
        body.rotation.y = whole ? wander(time, seed % 97) * 12 * DEG * (1 - gait) : 0; // looks around
      } else {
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
