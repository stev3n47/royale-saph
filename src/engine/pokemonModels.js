// Cobblemon Pokémon in the scene, shared by partners and wild Pokémon. A species is built once (geometry,
// material, textures); each Pokémon is a posable instance of it that picks its animation from how fast it
// moves. Cobblemon animates some species' walks in code rather than in their files: for those, legs and
// arms swing here, by bone name, and Pokémon without legs hop.
//
// Partners and wild Pokémon see only the species interface: { id, height (model pixels), update(dt),
// dispose(), view({ scale, seed, yaw }) }, where a view is { root, height, cry(), faint(), attack(melee),
// hurt(), update(dt, { speed, heading, run }), dispose() }. engine/pokemon3dModels.js builds the same from glTF.
import { DoubleSide, Group, MeshLambertMaterial, Texture } from 'three';
import { canvasPixelTexture, configurePixelTexture } from '../assets/pixelTexture.js';
import { createAnimator } from './bedrock/animator.js';
import { buildBedrockTemplate, instantiateBedrock } from './bedrock/model.js';
import { MODEL_SCALE } from './trainerModels.js';

const DEG = Math.PI / 180;
const IDLE_SPEED = 0.25; // units per second
const WALK_REFERENCE = 2.6; // speed at which walk animations play at their own pace
const TURN_RATE = 10; // radians per second
const HOVER = 0.55; // world units above the ground for Pokémon that only fly

/** Draws `layer` over `base` (both images of the same size) into a new canvas. */
function composite(base, layer) {
  const canvas = document.createElement('canvas');
  canvas.width = base.width;
  canvas.height = base.height;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(base, 0, 0);
  if (layer) ctx.drawImage(layer, 0, 0);
  return canvas;
}

/** Everything Pokémon of one species share. `model` comes from openCobblemon().species(). */
export function createSpecies(model) {
  const template = buildBedrockTemplate(model.geo, { hide: model.hide });
  const material = new MeshLambertMaterial({ alphaTest: 0.5, side: DoubleSide });
  const layer = model.layers?.[0];
  const textures = [];
  let frames = null;
  if (layer) {
    // One base texture per layer frame, plus the layer alone as the glow.
    frames = layer.frames.map((image) => {
      const map = canvasPixelTexture(composite(model.image, image));
      const emissiveMap = layer.emissive ? configurePixelTexture(new Texture(image)) : null;
      textures.push(map, emissiveMap);
      return { map, emissiveMap };
    });
    material.map = frames[0].map;
    if (layer.emissive) {
      material.emissiveMap = frames[0].emissiveMap;
      material.emissive.setRGB(1, 1, 1);
    }
  } else {
    material.map = configurePixelTexture(new Texture(model.image));
    textures.push(material.map);
  }
  let time = 0;
  let shown = 0;
  const species = {
    id: model.id,
    meta: model.meta,
    template,
    material,
    animations: model.animations,
    /** Model height in pixels, from the geometry. */
    height: template.height,
    update(dt) {
      if (!frames) return;
      time += dt;
      const index = Math.floor(time * layer.fps) % frames.length;
      if (index === shown) return;
      shown = index;
      material.map = frames[index].map;
      if (frames[index].emissiveMap) material.emissiveMap = frames[index].emissiveMap;
    },
    /** One Pokémon of this species: see createPokemonView(). */
    view: (options) => createPokemonView(species, options),
    dispose() {
      template.geometry.dispose();
      material.dispose();
      for (const texture of textures) texture?.dispose();
    },
  };
  return species;
}

/**
 * Species built on first use and kept for the match; their flame frames advance together. `build` turns a
 * loaded model into a species: createSpecies for Cobblemon's, or another model set's own.
 */
export function createSpeciesCache({ build = createSpecies } = {}) {
  const species = new Map();
  return {
    has: (id) => species.has(id),
    get: (id) => species.get(id),
    /** Builds the species for `model` unless it exists; returns it, or null if it can't be built. */
    add(model) {
      if (!species.has(model.id)) {
        try {
          species.set(model.id, build(model));
        } catch (err) {
          console.warn(`[pokemon] ${model.id} could not be built:`, err);
          return null;
        }
      }
      return species.get(model.id);
    },
    update(dt) {
      for (const kind of species.values()) kind.update(dt);
    },
    dispose() {
      for (const kind of species.values()) kind.dispose();
      species.clear();
    },
  };
}

/** Cobblemon's limb bones: leg_left, leg_front_right, leg_back_left, arm_right, ... Their children follow them. */
const LIMB = /^(leg|arm)_(?:(front|back|hind)_)?(left|right)$/;

/** Bones that swing when Cobblemon leaves a species' walk to code: legs, and arms against them. */
function swingBones(instance) {
  const out = [];
  for (const [name, index] of instance.byName) {
    const match = LIMB.exec(name.toLowerCase());
    if (!match) continue;
    const [, limb, end, side] = match;
    // Diagonal pairs move together; arms swing against the leg on their side.
    const sign = (side === 'left' ? 1 : -1) * (end === 'back' || end === 'hind' ? -1 : 1) * (limb === 'arm' ? -1 : 1);
    out.push({ index, sign, amplitude: limb === 'arm' ? 0.6 : 1 });
  }
  return out;
}

/**
 * One Pokémon of a species. `update(dt, { speed, heading })` animates it: speed in units per second,
 * heading as a yaw. The caller places `root`. `scale` is world units per model pixel.
 */
export function createPokemonView(species, { scale = MODEL_SCALE, seed = 1, yaw = 0 } = {}) {
  const meta = species.meta ?? {};
  const instance = instantiateBedrock(species.template, species.material);
  const { mesh } = instance;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.scale.setScalar(scale);
  const root = new Group();
  root.add(mesh);
  root.rotation.y = yaw;
  const animator = createAnimator(instance, species.animations);
  const idle = meta.idle && animator.has(meta.idle) ? meta.idle : null;
  const walk = meta.walk && animator.has(meta.walk) ? meta.walk : null;
  const run = meta.run && animator.has(meta.run) ? meta.run : null;
  if (idle) animator.play(idle, { fade: 0 });
  const swing = walk ? [] : swingBones(instance);
  const hover = meta.mode === 'air' ? HOVER : 0;
  let random = seed >>> 0 || 1;
  const next = () => ((random = (Math.imul(random, 1664525) + 1013904223) >>> 0) / 4294967296);
  let blinkIn = 1 + next() * 4;
  let phase = next() * Math.PI * 2;
  let current = yaw;
  let smoothed = 0;
  let fainted = false;
  let time = next() * 10;
  let hopFor = 0; // seconds left of a hop, for a move without an animation
  let flinchFor = 0; // seconds left of a flinch, for a hit without one

  return {
    root,
    mesh,
    animator,
    /** Height in world units. */
    height: species.height * scale,
    /** Plays Cobblemon's cry animation, if the species has one. */
    cry() {
      if (meta.cry) animator.overlay(meta.cry);
    },
    faint() {
      if (fainted) return;
      fainted = true;
      animator.clearOverlays();
      if (meta.faint) animator.overlay(meta.faint, { hold: true });
    },
    /** Its move: Cobblemon's attack animation for close or ranged moves where the species has one, else a hop. */
    attack(melee = false) {
      if (fainted) return;
      const name = (melee ? ATTACK_CLOSE : ATTACK_RANGED).find((n) => animator.has(n));
      if (name) animator.overlay(name);
      else hopFor = HOP_SECONDS;
    },
    /** A hit: Cobblemon's recoil where the species has one, else a flinch. */
    hurt() {
      if (fainted) return;
      if (!animator.overlay('recoil')) flinchFor = HOP_SECONDS;
    },
    update(dt, { speed = 0, heading = current, run: running = false, turn = false } = {}) {
      time += dt;
      smoothed += (speed - smoothed) * Math.min(1, dt * 12);
      if (smoothed > IDLE_SPEED || turn) {
        const delta = Math.atan2(Math.sin(heading - current), Math.cos(heading - current));
        current += Math.sign(delta) * Math.min(Math.abs(delta), TURN_RATE * dt);
      }
      root.rotation.y = current;
      const moving = smoothed > IDLE_SPEED && !fainted;
      if (!fainted) {
        if (!moving) {
          if (idle) animator.play(idle);
        } else if (running && run) animator.play(run);
        else if (walk) animator.play(walk, { speed: Math.min(2, Math.max(0.8, smoothed / WALK_REFERENCE)) });
        else if (idle) animator.play(idle);
      }
      blinkIn -= dt;
      if (blinkIn <= 0 && !fainted) {
        if (meta.blink) animator.overlay(meta.blink);
        blinkIn = 2.5 + next() * 3.5;
      }
      if (root.visible) animator.update(dt);
      // Code-driven walk: legs swing with distance covered; legless Pokémon hop.
      phase += moving ? smoothed * dt * 5 : 0;
      const amount = moving && !walk ? Math.min(1, smoothed / WALK_REFERENCE) : 0;
      for (const { index, sign, amplitude } of swing) instance.bones[index].rotation.x += Math.sin(phase) * sign * amplitude * 35 * DEG * amount;
      const hop = !swing.length && !walk && amount > 0 ? Math.abs(Math.sin(phase)) * 0.12 * amount : 0;
      hopFor = Math.max(0, hopFor - dt);
      flinchFor = Math.max(0, flinchFor - dt);
      const jump = Math.sin((hopFor / HOP_SECONDS) * Math.PI) * 0.18;
      mesh.position.y = (hover ? hover + Math.sin(time * 2.2) * 0.06 : hop) + jump;
      mesh.rotation.x = -Math.sin((flinchFor / HOP_SECONDS) * Math.PI) * 0.35;
    },
    dispose() {
      mesh.skeleton.dispose();
    },
  };
}

/** Cobblemon's animations for a move, best first: close moves are physical, the rest special. */
const ATTACK_CLOSE = ['physical', 'special', 'status'];
const ATTACK_RANGED = ['special', 'physical', 'status'];
const HOP_SECONDS = 0.28;

/** World units per model pixel for a species drawn at most `maxPixels` tall. */
export function scaleFor(species, maxPixels) {
  return MODEL_SCALE * Math.min(1, maxPixels / Math.max(1, species.height));
}
