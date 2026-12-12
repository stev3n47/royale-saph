// Partner Pokémon walking behind their trainers, as in HeartGold and SoulSilver: Cobblemon's 3D pixel-art
// models (assets/cobblemon.js), lit and shadowed like the rest of the scene. View only: the simulation
// knows nothing of them. Each follows its trainer's trail, faces where it walks and cross-fades between
// its idle, walk and run animations, blinking now and then.
import { DoubleSide, Group, MeshLambertMaterial, Texture } from 'three';
import { canvasPixelTexture, configurePixelTexture } from '../assets/pixelTexture.js';
import { facingVector } from '../gameplay/player.js';
import { createAnimator } from './bedrock/animator.js';
import { buildBedrockTemplate, instantiateBedrock } from './bedrock/model.js';
import { createTrail } from './trail.js';

/** World units per model pixel. Our sprites are 32 texels per unit; partners are drawn a little larger. */
export const PARTNER_SCALE = 1.25 / 32;
/** How far behind its trainer a partner walks, along the trainer's path. */
export const FOLLOW_DISTANCE = 0.95;
const RUN_SPEED = 6; // units per second; faster than walking, as when the trainer rolls
const IDLE_SPEED = 0.25;
const WALK_REFERENCE = 2.6; // speed at which walk animations play at their own pace
const TURN_RATE = 10; // radians per second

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

/** Everything partners of one species share: geometry, material, textures, parsed animations. */
function createSpecies(model) {
  const template = buildBedrockTemplate(model.geo, { hide: model.hide });
  const material = new MeshLambertMaterial({ alphaTest: 0.5, side: DoubleSide });
  const layer = model.layers?.[0];
  const textures = [];
  let frames;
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
  return {
    template,
    material,
    animations: model.animations,
    update(dt) {
      if (!frames) return;
      time += dt;
      const index = Math.floor(time * layer.fps) % frames.length;
      if (index === shown) return;
      shown = index;
      material.map = frames[index].map;
      if (frames[index].emissiveMap) material.emissiveMap = frames[index].emissiveMap;
    },
    dispose() {
      template.geometry.dispose();
      material.dispose();
      for (const texture of textures) texture?.dispose();
    },
  };
}

const angleTo = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/**
 * @param {import('three').Scene} scene
 * @param {object} options
 * @param {object[]} options.actors - sim actors; partner i follows actor i
 * @param {string[]} options.choices - species id per actor
 * @param {{ range(min: number, max: number): number }} options.rng - for blink timing (view only)
 * @param {(x: number, y: number) => void} [options.onAppear] - called where each partner first appears
 */
export function createPartners(scene, { actors, choices, rng, onAppear }) {
  const group = new Group();
  group.name = 'partners';
  scene.add(group);
  const species = new Map();
  // Each trail starts with a step behind its trainer, so partners start behind them, not on top.
  const trails = actors.map((actor) => {
    const trail = createTrail();
    const [fx, fy] = facingVector(actor.facing);
    trail.reset(actor.x - fx * FOLLOW_DISTANCE * 1.5, actor.y - fy * FOLLOW_DISTANCE * 1.5);
    trail.push(actor.x, actor.y);
    return trail;
  });
  const views = new Array(actors.length).fill(null);
  const report = { active: 0 };
  const point = [0, 0];

  function spawn(i, kind) {
    const instance = instantiateBedrock(kind.template, kind.material);
    instance.mesh.castShadow = true;
    instance.mesh.receiveShadow = true;
    instance.mesh.scale.setScalar(PARTNER_SCALE);
    const root = new Group();
    root.name = `partner-${actors[i].id}`;
    root.add(instance.mesh);
    const animator = createAnimator(instance, kind.animations);
    animator.play('ground_idle', { fade: 0 });
    trails[i].behind(FOLLOW_DISTANCE, point);
    root.position.set(point[0], 0, point[1]);
    // Model fronts face -z; start facing the way the trainer does.
    const [fx, fy] = facingVector(actors[i].facing);
    const yaw = Math.atan2(-fx, -fy);
    root.rotation.y = yaw;
    group.add(root);
    views[i] = { root, mesh: instance.mesh, animator, x: point[0], y: point[1], yaw, speed: 0, blinkIn: rng.range(1, 5) };
    report.active++;
    onAppear?.(point[0], point[1]);
  }

  return {
    group,
    report,
    /** Adds partners for the species in `models` (from loadPartnerModels); safe to call again with more. */
    add(models) {
      for (const [id, model] of Object.entries(models)) {
        if (species.has(id)) continue;
        try {
          species.set(id, createSpecies(model));
        } catch (err) {
          console.warn(`[partners] ${id} could not be built:`, err);
        }
      }
      choices.forEach((id, i) => {
        if (!views[i] && species.has(id)) spawn(i, species.get(id));
      });
    },
    update(alpha, dt) {
      for (const kind of species.values()) kind.update(dt);
      actors.forEach((actor, i) => {
        const trail = trails[i];
        trail.push(actor.px + (actor.x - actor.px) * alpha, actor.py + (actor.y - actor.py) * alpha);
        const view = views[i];
        if (!view) return;
        view.root.visible = actor.alive;
        trail.behind(FOLLOW_DISTANCE, point);
        const dx = point[0] - view.x;
        const dy = point[1] - view.y;
        const moved = Math.hypot(dx, dy);
        if (dt > 0) view.speed += (moved / dt - view.speed) * Math.min(1, dt * 12);
        if (moved > 1e-4) {
          // Model fronts face -z; turn that toward where it walks.
          const target = Math.atan2(-dx, -dy);
          const turn = angleTo(view.yaw, target);
          view.yaw += Math.sign(turn) * Math.min(Math.abs(turn), TURN_RATE * dt);
        }
        view.x = point[0];
        view.y = point[1];
        view.root.position.set(view.x, 0, view.y);
        view.root.rotation.y = view.yaw;

        const { animator } = view;
        if (view.speed < IDLE_SPEED) animator.play('ground_idle');
        else if (view.speed > RUN_SPEED && animator.has('ground_run')) animator.play('ground_run');
        else animator.play('ground_walk', { speed: Math.min(2, Math.max(0.8, view.speed / WALK_REFERENCE)) });
        view.blinkIn -= dt;
        if (view.blinkIn <= 0) {
          animator.overlay('blink');
          view.blinkIn = rng.range(2.5, 6);
        }
        if (view.root.visible) animator.update(dt);
      });
    },
    dispose() {
      scene.remove(group);
      for (const view of views) view?.mesh.skeleton.dispose();
      for (const kind of species.values()) kind.dispose();
      species.clear();
    },
  };
}
