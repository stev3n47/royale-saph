// One entry point for effects: names from catalog.js go to pixelfx sprites or to Effekseer.
import { SHOT_HEIGHT, TYPE_LOOK } from '../battleViews.js';
import { EFFEKSEER_BASE, EFFEKSEER_EFFECTS, GALLERY, PREBAKED, pixelEffect } from './catalog.js';
import { EffekseerPass, createEffekseerLayer } from './effekseer.js';
import { bakePixelFx } from './pixelBake.js';
import { createSpriteFxLayer } from './spriteFx.js';

/**
 * @param {object} options
 * @param {import('three').WebGLRenderer} options.renderer
 * @param {import('three').Scene} options.scene
 * @param {import('three').Camera} options.camera
 * @param {boolean} options.effekseer - false skips the 1.6 MB runtime download (low tier)
 */
export function createVfx({ renderer, scene, camera, effekseer = true, createLayer = createEffekseerLayer }) {
  const sprites = createSpriteFxLayer(scene);
  const efk = effekseer ? createLayer(renderer, { effects: EFFEKSEER_EFFECTS, effectBase: EFFEKSEER_BASE }) : null;
  const report = {
    pixelfx: { baked: 0, active: 0, failed: [] },
    effekseer: efk ? efk.report : { status: 'off', runtime: 'off', loaded: 0, failed: [] },
  };
  let galleryIndex = 0;

  const typeColours = Object.fromEntries(Object.entries(TYPE_LOOK).map(([type, look]) => [type, look.glow]));

  function bake(name) {
    if (sprites.has(name)) return true;
    const def = pixelEffect(name, typeColours);
    if (!def || report.pixelfx.failed.includes(name)) return false;
    try {
      sprites.register(name, bakePixelFx(def.mod, def.options, { fps: def.fps, drop: def.drop }));
      report.pixelfx.baked++;
      return true;
    } catch (err) {
      report.pixelfx.failed.push(name);
      console.warn(`[vfx] pixelfx effect ${name} could not be baked:`, err);
      return false;
    }
  }

  /**
   * Plays `name` at sim (x, y). With `ifBaked`, a pixel effect plays only if it is baked already, so one far from
   * the player never stalls a frame. Returns whether anything started.
   */
  function play(name, x, y, options = {}) {
    if (name in EFFEKSEER_EFFECTS) return !!efk?.play(name, x, options.height ?? 0, y, options);
    if (options.ifBaked && !sprites.has(name)) return false;
    return bake(name) && sprites.play(name, x, y, options);
  }

  for (const name of PREBAKED) bake(name);

  return {
    report,
    /** EffectComposer pass for Effekseer, or null when it is off. */
    pass: efk ? new EffekseerPass(efk, camera) : null,
    ready: efk ? efk.ready : Promise.resolve(),
    play,
    /** Bakes pixel effect `name` now, if it isn't already, so it plays without a stall when it is needed. */
    prepare: (name) => bake(name),
    /** Reacts to simulation events (gameplay/sim.js). */
    handle(events) {
      for (const event of events) {
        if (event.type === 'roll') play('rollDust', event.x, event.y, { flip: event.dirX < 0 });
        else if (event.type === 'heal') play('heal', event.x, event.y);
        else if (event.type === 'megaReady') bake('mega');
        else if (event.type === 'mega') play('aura', event.x, event.y);
        // A Pokémon goes into a ball in a puff, and comes out of one the same way; a catch clicks shut in stars,
        // and the partner let go for it appears in a puff of its own.
        else if (event.type === 'ballLand' || event.type === 'breakOut') play('poof', event.x, event.y);
        else if (event.type === 'caught') {
          play('pickup', event.x, event.y);
          play('poof', event.rx, event.ry);
        }
        else if (event.type === 'eliminated') {
          play('zap', event.x, event.y);
          // A knockout in battle lands with the full HD impact.
          if (event.cause === 'battle') play('impact', event.x, event.y, { height: SHOT_HEIGHT });
        } else if (event.type === 'winner') {
          play('lootBeam', event.x, event.y);
          play('aura', event.x, event.y);
        }
      }
    },
    /** ?debug=1: plays the next gallery effect. Returns { name, ok }. */
    playNext(x, y) {
      const name = GALLERY[galleryIndex++ % GALLERY.length];
      return { name, ok: play(name, x, y) };
    },
    update(dt, yaw) {
      sprites.update(dt, yaw);
      efk?.update(dt);
      report.pixelfx.active = sprites.activeCount;
    },
    /** The low tier has no composer: Effekseer draws straight onto the canvas after the scene. */
    drawDirect() {
      efk?.draw(camera, null);
    },
    dispose() {
      sprites.dispose();
      efk?.dispose();
    },
  };
}
