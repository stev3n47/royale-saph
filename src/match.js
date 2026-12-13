// One match: island, simulation, bots, and everything that draws them.
import { Scene, Vector3 } from 'three';
import { assignAppearances } from './assets/library.js';
import { choosePokemon, loadPartnerModels } from './assets/cobblemon.js';
import { createFixedLoop } from './core/loop.js';
import { createActorViews } from './engine/actorViews.js';
import { createFollowCamera } from './engine/camera.js';
import { createLighting } from './engine/lighting.js';
import { createMotes } from './engine/motes.js';
import { createLootViews } from './engine/lootViews.js';
import { createPartners } from './engine/partners.js';
import { createSpeciesCache } from './engine/pokemonModels.js';
import { createPost } from './engine/post.js';
import { TIERS } from './engine/renderer.js';
import { createVfx } from './engine/vfx/vfx.js';
import { WILD_COUNT, createWildPokemon } from './engine/wildPokemon.js';
import { createBots, updateBots } from './gameplay/ai.js';
import { applyPlayerInput } from './gameplay/player.js';
import { createSim, drainEvents } from './gameplay/sim.js';
import { generateMap } from './world/mapGen.js';
import { buildWorld } from './world/mapBuild.js';
import { createStormPreview } from './world/stormPreview.js';

/** Seconds from a trainer's throw to its partner coming out: Cobblemon's send_out opens the ball at about 1 s. */
const SEND_OUT_SECONDS = 1;

/**
 * @param {object} options
 * @param {import('three').WebGLRenderer} options.renderer
 * @param {object} options.library - from buildLibrary() (HD-2D) or buildGameLibrary() (the game-style look)
 * @param {number} options.seed
 * @param {number} options.playerTrainerIndex
 * @param {'high'|'med'|'low'} options.tier
 * @param {boolean} options.stormPreview
 * @param {{ read(): { mx: number, my: number, roll: boolean } }} options.input
 * @param {{ width: number, height: number, pixelRatio: number }} options.viewport
 * @param {string} [options.starterId] - the player's partner; bots get theirs from the seed
 * @param {object} [options.pokemon] - where partner and wild Pokémon come from: openCobblemon() or openPokemon3d()
 */
export function createMatch({ renderer, library, seed, playerTrainerIndex, tier, stormPreview, input, viewport, starterId, pokemon: source }) {
  let disposed = false;
  const map = generateMap(seed);
  const sim = createSim({ map, seed });
  const bots = createBots(sim);

  const scene = new Scene();
  const world = buildWorld(scene, map, library);
  const storm = createStormPreview(scene, map.storm);
  storm.setVisible(stormPreview);
  const lighting = createLighting(scene, { shadowMapSize: TIERS[tier].shadowMapSize, style: library.style ?? 'hd2d' });
  const motes = createMotes(scene, { pixel: library.style !== 'game', seed });
  const cam = createFollowCamera({ aspect: viewport.width / viewport.height });
  const appearances = assignAppearances(library, sim.actors.length, playerTrainerIndex, seed);
  // The low tier skips Effekseer's download; pixelfx effects play on every tier.
  const vfx = createVfx({ renderer, scene, camera: cam.camera, effekseer: TIERS[tier].post });
  const actors = createActorViews(scene, sim.actors, appearances, {
    blobShadows: TIERS[tier].blobShadows,
    trainerKinds: library.trainerKinds,
    onVanish: (x, y) => vfx.play('poof', x, y),
  });

  // Pokémon: the player's starter, a partner for every bot and wild ones, from whatever the source offers.
  const species = createSpeciesCache({ build: source?.build });
  const { partnerChoices, wildChoices } = choosePokemon(source?.roster() ?? [], { seed, count: sim.actors.length, starterId, wild: WILD_COUNT[tier] });
  const partners = createPartners(scene, {
    actors: sim.actors,
    choices: partnerChoices,
    species,
    // The trainer throws its Poké Ball; the partner comes out as the ball opens.
    onSendOut: (i) => (actors.sendOut(i) ? SEND_OUT_SECONDS : 0),
    onAppear: (x, y) => vfx.play('poof', x, y),
  });
  const wild = createWildPokemon(scene, { map, actors: sim.actors, choices: wildChoices, seed, species });
  const pokemon = loadPartnerModels(source ?? { species: () => Promise.reject(new Error('no Pokémon source')) }, [...partnerChoices, ...wildChoices], {
    onModel(model) {
      if (disposed) return;
      partners.add(model);
      wild.add(model);
    },
  });
  const report = pokemon.report;
  Object.assign(report, { active: 0, wild: 0 });

  // Loot in the houses you can enter, and what the player has picked up.
  const loot = createLootViews(scene, sim, { onPickup: (x, y) => vfx.play('pickup', x, y) });
  const lootReport = { rooms: map.rooms.length, items: sim.loot.length, left: sim.lootLeft, open: -1, bag: sim.player.bag, boost: 0 };
  /** The player's pickups since the HUD last asked: [{ item }]. */
  let notices = [];

  const loop = createFixedLoop({
    update(dt) {
      applyPlayerInput(sim.player, input.read());
      updateBots(sim, bots, dt);
      sim.step(dt);
    },
  });

  cam.snapTo(sim.player.x, sim.player.y);
  lighting.follow(sim.player.x, sim.player.y);
  vfx.play('dropIn', sim.player.x, sim.player.y);
  // Effekseer arrives a moment later; greet the player with its glow if the match has only just begun.
  vfx.ready.then(() => {
    if (!disposed && sim.tick < 8 * 60) vfx.play('aura', sim.player.x, sim.player.y);
  });

  let currentTier = tier;
  let size = { ...viewport };
  let post = null;
  let elapsed = 0;
  const focusPoint = new Vector3();
  const focus = { x: 0, z: 0 };

  function setTier(name) {
    currentTier = name;
    const settings = TIERS[name];
    lighting.setShadowMapSize(settings.shadowMapSize);
    actors.setBlobShadows(settings.blobShadows);
    if (settings.post && !post) {
      post = createPost(renderer, scene, cam.camera, size, { scenePasses: vfx.pass ? [vfx.pass] : [], style: library.style ?? 'hd2d' });
    } else if (!settings.post && post) {
      post.dispose();
      post = null;
    }
  }
  setTier(tier);

  return {
    map,
    sim,
    scene,
    storm,
    vfx,
    partners,
    wild,
    /** { status, loaded, failed, skipped } of the Pokémon models, and how many partners and wild ones are out. */
    pokemon: report,
    get tier() {
      return currentTier;
    },
    setTier,
    /** Runs as many fixed steps as `dt` covers. */
    advance(dt) {
      const result = loop.advance(dt);
      if (sim.events.length) {
        const events = drainEvents(sim);
        vfx.handle(events);
        loot.handle(events, world.openness);
        for (const e of events) if (e.type === 'pickup' && e.id === sim.player.id) notices.push({ item: e.item });
      }
      return result;
    },
    /** { rooms, items, left, open, bag, boost }: the houses you can enter, their loot, and the player's bag. */
    loot: lootReport,
    /** Returns the player's pickups since the last call, oldest first. */
    takeNotices() {
      const out = notices;
      notices = [];
      return out;
    },
    render(dt, alpha) {
      elapsed += dt;
      const p = sim.player;
      const px = p.px + (p.x - p.px) * alpha;
      const pz = p.py + (p.y - p.py) * alpha;
      cam.follow(px, pz, dt);
      lighting.follow(cam.target.x, cam.target.z);
      actors.update(alpha, dt, cam.yaw, elapsed);
      species.update(dt);
      partners.update(alpha, dt);
      wild.update(dt);
      report.active = partners.report.active;
      report.wild = wild.report.active;
      focus.x = px;
      focus.z = pz;
      world.update(elapsed, focus);
      loot.update(elapsed, world.openness);
      lootReport.left = sim.lootLeft;
      lootReport.open = world.rooms.open;
      lootReport.boost = sim.player.boostTime;
      storm.update(elapsed);
      motes.update(elapsed, cam.target.x, cam.target.z, size.pixelRatio);
      vfx.update(dt, cam.yaw);
      renderer.info.reset();
      if (post) {
        focusPoint.set(px, 0.5, pz).project(cam.camera);
        post.setFocus((focusPoint.y + 1) / 2);
        post.render(dt);
      } else {
        renderer.render(scene, cam.camera);
        vfx.drawDirect();
      }
    },
    resize(width, height, pixelRatio) {
      size = { width, height, pixelRatio };
      cam.setAspect(width / height);
      post?.setSize(width, height, pixelRatio);
    },
    dispose() {
      disposed = true;
      vfx.dispose();
      loot.dispose();
      partners.dispose();
      wild.dispose();
      species.dispose();
      post?.dispose();
      actors.dispose();
      storm.dispose();
      motes.dispose();
      world.dispose();
      lighting.sun.shadow.map?.dispose();
      scene.clear();
    },
  };
}
