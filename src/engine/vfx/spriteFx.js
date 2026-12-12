// Plays baked pixelfx atlases as upright, camera-facing quads, at the same 32 texels per unit as the
// trainers, so effect pixels and sprite pixels are the same size on screen.
import {
  CustomBlending,
  DataTexture,
  Group,
  Mesh,
  MeshBasicMaterial,
  NearestFilter,
  OneFactor,
  OneMinusSrcAlphaFactor,
  PlaneGeometry,
  SRGBColorSpace,
} from 'three';
import { PPU, frameOffset, snapToTexel } from '../spriteAnim.js';

/** Most effects on screen at once; the oldest is cut short past this. */
export const MAX_ACTIVE = 48;

function atlasTexture(baked) {
  const texture = new DataTexture(baked.data, baked.atlasWidth, baked.atlasHeight);
  texture.colorSpace = SRGBColorSpace;
  texture.magFilter = NearestFilter;
  texture.minFilter = NearestFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

export function createSpriteFxLayer(scene) {
  const group = new Group();
  group.name = 'spriteFx';
  scene.add(group);
  const sheets = new Map();
  const active = [];
  let yaw = 0;

  function register(name, baked) {
    if (sheets.has(name)) return;
    const geometry = new PlaneGeometry(baked.width / PPU, baked.height / PPU);
    // The effect's origin, its ground point, goes to the mesh origin.
    geometry.translate((baked.width / 2 - baked.originX) / PPU, (baked.originY - baked.height / 2) / PPU, 0);
    // Pixels drawn below the origin (dust on the floor) would sink into the ground on an upright quad.
    // Lifting by that much and moving toward the camera by the same amount keeps the effect where it
    // was on screen, since the camera looks down at 45 degrees.
    const lift = Math.max(0, (baked.height - baked.originY) / PPU);
    sheets.set(name, { baked, texture: atlasTexture(baked), geometry, lift, pool: [] });
  }

  function setFrame(instance, index) {
    const { cols, rows } = instance.sheet.baked;
    const { x, y } = frameOffset(index % cols, Math.floor(index / cols), cols, rows);
    const map = instance.mesh.material.map;
    map.repeat.set((instance.flip ? -1 : 1) / cols, 1 / rows);
    map.offset.set(instance.flip ? x + 1 / cols : x, y);
  }

  function release(instance) {
    instance.mesh.visible = false;
    instance.sheet.pool.push(instance);
  }

  return {
    group,
    has: (name) => sheets.has(name),
    register,
    get activeCount() {
      return active.length;
    },
    /** Plays `name` with its ground point at sim (x, y). Returns false when it isn't registered. */
    play(name, x, y, { flip = false } = {}) {
      const sheet = sheets.get(name);
      if (!sheet) return false;
      let instance = sheet.pool.pop();
      if (!instance) {
        const map = sheet.texture.clone();
        const material = new MeshBasicMaterial({
          map,
          transparent: true,
          depthWrite: false,
          fog: false,
          blending: CustomBlending,
          blendSrc: OneFactor,
          blendDst: OneMinusSrcAlphaFactor,
          blendSrcAlpha: OneFactor,
          blendDstAlpha: OneMinusSrcAlphaFactor,
        });
        const mesh = new Mesh(sheet.geometry, material);
        mesh.renderOrder = 10;
        group.add(mesh);
        instance = { mesh, sheet };
      }
      if (active.length >= MAX_ACTIVE) release(active.shift());
      instance.t = 0;
      instance.flip = flip;
      instance.mesh.visible = true;
      instance.mesh.rotation.y = yaw;
      instance.mesh.position.set(snapToTexel(x), sheet.lift, snapToTexel(y) + sheet.lift);
      setFrame(instance, 0);
      active.push(instance);
      return true;
    },
    update(dt, cameraYaw = 0) {
      yaw = cameraYaw;
      for (let i = active.length - 1; i >= 0; i--) {
        const instance = active[i];
        const { baked } = instance.sheet;
        instance.t += dt;
        let index = Math.floor(instance.t * baked.fps);
        if (baked.loop) index %= baked.frames;
        else if (index >= baked.frames) {
          active.splice(i, 1);
          release(instance);
          continue;
        }
        instance.mesh.rotation.y = yaw;
        setFrame(instance, index);
      }
    },
    /** Ends looping effects such as a status icon. */
    stopAll() {
      while (active.length) release(active.pop());
    },
    dispose() {
      scene.remove(group);
      for (const sheet of sheets.values()) {
        for (const instance of sheet.pool) instance.mesh.material.map.dispose();
        sheet.texture.dispose();
        sheet.geometry.dispose();
      }
      for (const instance of active) instance.mesh.material.map.dispose();
      group.traverse((object) => object.material?.dispose());
      sheets.clear();
      active.length = 0;
    },
  };
}
