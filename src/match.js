// One match: island, simulation, bots, and everything that draws them.
import { Scene, Vector3 } from 'three';
import { assignAppearances } from './assets/library.js';
import { createFixedLoop } from './core/loop.js';
import { createActorViews } from './engine/actorViews.js';
import { createFollowCamera } from './engine/camera.js';
import { createLighting } from './engine/lighting.js';
import { createPost } from './engine/post.js';
import { TIERS } from './engine/renderer.js';
import { createBots, updateBots } from './gameplay/ai.js';
import { applyPlayerInput } from './gameplay/player.js';
import { createSim } from './gameplay/sim.js';
import { generateMap } from './world/mapGen.js';
import { buildWorld } from './world/mapBuild.js';
import { createStormPreview } from './world/stormPreview.js';

/**
 * @param {object} options
 * @param {import('three').WebGLRenderer} options.renderer
 * @param {object} options.library - from buildLibrary()
 * @param {number} options.seed
 * @param {number} options.playerTrainerIndex
 * @param {'high'|'med'|'low'} options.tier
 * @param {boolean} options.stormPreview
 * @param {{ read(): { mx: number, my: number, roll: boolean } }} options.input
 * @param {{ width: number, height: number, pixelRatio: number }} options.viewport
 */
export function createMatch({ renderer, library, seed, playerTrainerIndex, tier, stormPreview, input, viewport }) {
  const map = generateMap(seed);
  const sim = createSim({ map, seed });
  const bots = createBots(sim);

  const scene = new Scene();
  const world = buildWorld(scene, map, library);
  const storm = createStormPreview(scene, map.storm);
  storm.setVisible(stormPreview);
  const lighting = createLighting(scene, { shadowMapSize: TIERS[tier].shadowMapSize });
  const cam = createFollowCamera({ aspect: viewport.width / viewport.height });
  const appearances = assignAppearances(library, sim.actors.length, playerTrainerIndex);
  const actors = createActorViews(scene, sim.actors, appearances, { blobShadows: TIERS[tier].blobShadows });

  const loop = createFixedLoop({
    update(dt) {
      applyPlayerInput(sim.player, input.read());
      updateBots(sim, bots, dt);
      sim.step(dt);
    },
  });

  cam.snapTo(sim.player.x, sim.player.y);
  lighting.follow(sim.player.x, sim.player.y);

  let currentTier = tier;
  let size = { ...viewport };
  let post = null;
  let elapsed = 0;
  const focusPoint = new Vector3();

  function setTier(name) {
    currentTier = name;
    const settings = TIERS[name];
    lighting.setShadowMapSize(settings.shadowMapSize);
    actors.setBlobShadows(settings.blobShadows);
    if (settings.post && !post) {
      post = createPost(renderer, scene, cam.camera, size);
    } else if (!settings.post && post) {
      post.dispose();
      post = null;
    }
  }
  setTier(tier);

  return {
    map,
    sim,
    storm,
    get tier() {
      return currentTier;
    },
    setTier,
    /** Runs as many fixed steps as `dt` covers. */
    advance(dt) {
      return loop.advance(dt);
    },
    render(dt, alpha) {
      elapsed += dt;
      const p = sim.player;
      const px = p.px + (p.x - p.px) * alpha;
      const pz = p.py + (p.y - p.py) * alpha;
      cam.follow(px, pz, dt);
      lighting.follow(cam.target.x, cam.target.z);
      actors.update(alpha, dt, cam.yaw, elapsed);
      world.update(elapsed);
      storm.update(elapsed);
      renderer.info.reset();
      if (post) {
        focusPoint.set(px, 0.5, pz).project(cam.camera);
        post.setFocus((focusPoint.y + 1) / 2);
        post.render(dt);
      } else {
        renderer.render(scene, cam.camera);
      }
    },
    resize(width, height, pixelRatio) {
      size = { width, height, pixelRatio };
      cam.setAspect(width / height);
      post?.setSize(width, height, pixelRatio);
    },
    dispose() {
      post?.dispose();
      actors.dispose();
      storm.dispose();
      world.dispose();
      lighting.sun.shadow.map?.dispose();
      scene.clear();
    },
  };
}
