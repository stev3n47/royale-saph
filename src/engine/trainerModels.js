// Trainers as Cobblemon's 3D models (assets/cobblemon.js TRAINER_MODELS), in skins painted for each look
// (assets/trainerSkins.js), or Red in Cobblemon's own texture. A view walks with Cobblemon's trainer idle,
// which swings arms and legs from Minecraft-style limb variables, rolls, blinks, throws its Poké Ball when
// its partner comes out, and plays its lose and win animations.
import { DoubleSide, Group, MeshLambertMaterial, Texture } from 'three';
import { canvasPixelTexture, configurePixelTexture } from '../assets/pixelTexture.js';
import { frontSprite, paintTrainerSkin, skinCubes, skinSize } from '../assets/trainerSkins.js';
import { createAnimator } from './bedrock/animator.js';
import { buildBedrockTemplate, instantiateBedrock } from './bedrock/model.js';

/** One model pixel per texel: 32 per world unit, as for every sprite and tile (PPU). */
export const MODEL_SCALE = 1 / 32;
const TICKS = 20; // Minecraft ticks per second, the unit of Cobblemon's limb variables
const BLOCKS_PER_UNIT = 2; // a block is 16 model pixels, a world unit 32
const TURN_RATE = 12; // radians per second

/** A canvas holding RGBA pixels { width, height, data }. */
export function pixelsCanvas({ width, height, data }) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(data), width, height), 0, 0);
  return canvas;
}

function imagePixels(image) {
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth ?? image.width;
  canvas.height = image.naturalHeight ?? image.height;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(image, 0, 0);
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

/**
 * What all trainers of one model share. `models` maps ids to { geo, animations, image } from
 * openCobblemon().trainer(); models without an image get painted skins, so their geometry's texture size
 * is set to what the skin layout needs.
 */
export function createTrainerKinds(models) {
  const kinds = {};
  for (const [id, model] of Object.entries(models)) {
    const geo = model.geo['minecraft:geometry'][0];
    if (model.image) {
      kinds[id] = { id, geo, template: buildBedrockTemplate(model.geo), animations: model.animations, image: model.image };
      continue;
    }
    const [width, height] = skinSize(skinCubes(geo));
    const sized = { ...geo, description: { ...geo.description, texture_width: width, texture_height: height } };
    kinds[id] = { id, geo: sized, template: buildBedrockTemplate({ 'minecraft:geometry': [sized] }), animations: model.animations, image: null };
  }
  return kinds;
}

/** The pixels a trainer wears: its painted skin, or the kind's own texture. */
function skinPixels(kind, look) {
  return kind.image ? imagePixels(kind.image) : paintTrainerSkin(kind.geo, look);
}

/** A front-view portrait canvas for a trainer: the model flattened, one texel per pixel. */
export function trainerPortrait(kind, look) {
  return pixelsCanvas(frontSprite(kind.geo, skinPixels(kind, look)));
}

/** A texture for a trainer: a painted skin, or the kind's own texture. */
export function trainerTexture(kind, look) {
  if (kind.image) return configurePixelTexture(new Texture(kind.image));
  return canvasPixelTexture(pixelsCanvas(skinPixels(kind, look)));
}

const angleTo = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/**
 * One trainer in the scene. `update(x, y, dt, state)` places it at simulation position (x, y); `state` is
 * { moving speed in units per second, rolling progress 0..1 or null, facingYaw for when it stands still }.
 */
export function createTrainerView(kind, look, { seed = 1 } = {}) {
  const texture = trainerTexture(kind, look);
  const material = new MeshLambertMaterial({ map: texture, alphaTest: 0.5, side: DoubleSide });
  const instance = instantiateBedrock(kind.template, material);
  const { mesh } = instance;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  // Rolls turn about the middle of the body.
  const half = (kind.template.height * MODEL_SCALE) / 2;
  const pivot = new Group();
  pivot.position.y = half;
  mesh.position.y = -half;
  mesh.scale.setScalar(MODEL_SCALE);
  pivot.add(mesh);
  const root = new Group();
  root.add(pivot);

  const animator = createAnimator(instance, kind.animations);
  animator.play('idle', { fade: 0 });
  const vars = animator.variables;
  vars.limb_swing = 0;
  vars.limb_swing_amount = 0;
  vars.age_in_ticks = 0;
  let yaw = null;
  let random = seed >>> 0 || 1;
  const next = () => ((random = (Math.imul(random, 1664525) + 1013904223) >>> 0) / 4294967296);
  let blinkIn = 1 + next() * 4;
  let fallen = null; // seconds since the trainer lost
  let won = false;

  return {
    root,
    mesh,
    animator,
    height: kind.template.height * MODEL_SCALE,
    /** Throws the Poké Ball: the partner comes out about a second later. */
    sendOut() {
      animator.overlay('send_out');
    },
    lose() {
      if (fallen !== null) return;
      fallen = 0;
      animator.clearOverlays();
      animator.overlay('lose', { hold: true });
    },
    win() {
      if (won || fallen !== null) return;
      won = true;
      animator.clearOverlays();
      animator.overlay('win', { hold: true });
    },
    /** Seconds since lose(), or null. */
    get fallenFor() {
      return fallen;
    },
    update(x, y, dt, { speed = 0, rolling = null, facingYaw = 0 } = {}) {
      root.position.set(x, 0, y);
      if (yaw === null) yaw = facingYaw;
      // Model fronts face -z: turn toward where the trainer is heading.
      const turn = angleTo(yaw, facingYaw);
      yaw += Math.sign(turn) * Math.min(Math.abs(turn), TURN_RATE * dt);
      root.rotation.y = yaw;
      pivot.rotation.x = rolling === null ? 0 : -rolling * Math.PI * 2;

      // Minecraft's limb swing: the amount eases toward 4x the blocks moved per tick, capped at 1.
      const perTick = (speed * BLOCKS_PER_UNIT) / TICKS;
      const target = rolling === null && fallen === null ? Math.min(1, perTick * 4) : 0;
      vars.limb_swing_amount += (target - vars.limb_swing_amount) * (1 - Math.pow(0.6, dt * TICKS));
      vars.limb_swing += vars.limb_swing_amount * dt * TICKS;
      vars.age_in_ticks += dt * TICKS;
      if (fallen !== null) fallen += dt;

      blinkIn -= dt;
      if (blinkIn <= 0 && fallen === null) {
        animator.overlay('blink');
        blinkIn = 2 + next() * 4;
      }
      animator.update(dt);
    },
    dispose() {
      mesh.skeleton.dispose();
      material.dispose();
      texture.dispose();
    },
  };
}
