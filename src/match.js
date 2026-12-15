// One match: island, simulation, bots, and everything that draws them.
import { Plane, Raycaster, Scene, Vector2, Vector3 } from 'three';
import { STARTERS, assignAppearances } from './assets/library.js';
import { choosePokemon, loadPartnerModels } from './assets/roster.js';
import { matchSounds } from './audio/soundMap.js';
import { STEP, createFixedLoop } from './core/loop.js';
import { createActorViews } from './engine/actorViews.js';
import { createBallViews } from './engine/ballViews.js';
import { createBattleViews } from './engine/battleViews.js';
import { createFollowCamera } from './engine/camera.js';
import { createLighting } from './engine/lighting.js';
import { createMotes } from './engine/motes.js';
import { createLootViews } from './engine/lootViews.js';
import { createPartners } from './engine/partners.js';
import { createSpeciesCache } from './engine/species.js';
import { createPost } from './engine/post.js';
import { TIERS } from './engine/renderer.js';
import { createVfx } from './engine/vfx/vfx.js';
import { WILD_COUNT, createWildPokemon } from './engine/wildPokemon.js';
import { createBots, updateBots } from './gameplay/ai.js';
import { evolutionsOf } from './gameplay/evolutions.js';
import { ITEMS } from './gameplay/items.js';
import { MOVE_INFO, partnerFor } from './gameplay/moves.js';
import { applyPlayerInput } from './gameplay/player.js';
import { ACTOR_COUNT, createSim, drainEvents } from './gameplay/sim.js';
import { cycleWatch, successor } from './gameplay/spectate.js';
import { bestBall, catchTarget, healthOf } from './gameplay/wild.js';
import { generateMap } from './world/mapGen.js';
import { buildWorld } from './world/mapBuild.js';
import { createStormView } from './world/stormView.js';

/** Seconds from a trainer's throw to its partner coming out, as the ball opens. */
const SEND_OUT_SECONDS = 1;
/** Seconds the evolution effect (vfx/catalog.js: pixelfx's mana burst) gathers before it flashes. */
const EVOLVE_FLASH_LEAD = 0.22;
/** Rivals' evolutions and specials within this many units of the player are told of over them. */
const EVOLVE_NOTICE_RANGE = 14;
/** Specials that come ready within this many units of the player have their effect baked then. */
const SPECIAL_FX_RANGE = 20;
/** How near a hurt wild Pokémon is for its health bar to show. */
const WILD_BAR_RANGE = 14;
/** Once you are out, the camera stays this many seconds where the one it follows fell before moving on. */
const WATCH_HOLD = 1.4;

/** National Dex numbers by species id, from a source's roster; the starters when there is none. */
export function dexBySpecies(roster) {
  const out = new Map(STARTERS.map((entry) => [entry.id, entry.dex]));
  for (const entry of roster) if (entry.dex) out.set(entry.id, entry.dex);
  return out;
}

/**
 * @param {object} options
 * @param {import('three').WebGLRenderer} options.renderer
 * @param {object} options.library - from buildSpriteLibrary()
 * @param {number} options.seed
 * @param {number} options.playerTrainerIndex
 * @param {'high'|'med'|'low'} options.tier
 * @param {boolean} [options.storm] - false leaves the island safe for good (?storm=off)
 * @param {{ read(): { mx: number, my: number, roll: boolean, heal: boolean, mega: boolean, special: boolean, attack: boolean, ball: boolean, aim: { x: number, y: number } | null } }} options.input
 * @param {{ width: number, height: number, pixelRatio: number }} options.viewport
 * @param {string} [options.starterId] - the player's partner; bots get theirs from the seed
 * @param {object} [options.pokemon] - where partner and wild Pokémon come from: openSpritePokemon()
 * @param {object} [options.audio] - what plays the match's sounds: createAudio()
 */
export function createMatch({ renderer, library, seed, playerTrainerIndex, tier, storm: stormOn = true, input, viewport, starterId, pokemon: source, audio = null }) {
  let disposed = false;
  const map = generateMap(seed);
  // Pokémon first: the player's starter, a partner for every bot and wild ones, from whatever the source
  // offers. Each partner's types decide its trainer's move and how hard others' moves hit them.
  const roster = source?.roster() ?? [];
  const { partnerChoices, wildChoices } = choosePokemon(roster, { seed, count: ACTOR_COUNT, starterId, wild: WILD_COUNT[tier] });
  const dex = dexBySpecies(roster);
  // Partners evolve only into species the source can draw.
  const entryByDex = new Map(roster.filter((entry) => entry.dex).map((entry) => [entry.dex, entry]));
  const sim = createSim({
    map,
    seed,
    storm: { enabled: stormOn },
    partners: partnerChoices.map((id) => partnerFor(dex.get(id) ?? 0)),
    canEvolveTo: roster.length ? (to) => entryByDex.has(to) : null,
    // Mega Evolution only into forms the source has art of: a sprite, or at least a portrait.
    canMegaTo: roster.length ? (d, form) => Boolean(source?.megaId?.(d, form)) : null,
    wild: wildChoices.map((id) => dex.get(id) ?? 0),
  });
  // Which species each partner and wild Pokémon is now: they change with evolutions and catches. Mega forms aside.
  const partnerSpecies = [...partnerChoices];
  const wildSpecies = sim.wild.map((w) => wildChoices[w.id]);
  const bots = createBots(sim);

  const scene = new Scene();
  const world = buildWorld(scene, map, library);
  const storm = createStormView(scene, sim.storm, { centre: [map.size / 2, map.size / 2] });
  const lighting = createLighting(scene, { shadowMapSize: TIERS[tier].shadowMapSize });
  const motes = createMotes(scene, { seed });
  const cam = createFollowCamera({ aspect: viewport.width / viewport.height });
  const appearances = assignAppearances(library, sim.actors.length, playerTrainerIndex, seed);
  // The low tier skips Effekseer's download; pixelfx effects play on every tier.
  const vfx = createVfx({ renderer, scene, camera: cam.camera, effekseer: TIERS[tier].post });
  const actors = createActorViews(scene, sim.actors, appearances, {
    blobShadows: TIERS[tier].blobShadows,
    trainerKinds: library.trainerKinds,
    onVanish: (x, y) => vfx.play('poof', x, y),
  });

  /** The trainer the camera follows once you are out (spectate.js), or -1 for you; and how long it has held. */
  let watchId = -1;
  let watchHold = 0;
  /** Who the camera follows: you, or once you are out, the trainer you watch. */
  const followed = () => (watchId >= 0 && !sim.player.alive ? sim.actors[watchId] : sim.player);
  /** Once you are out and the one the camera follows is too, it holds where they fell a moment, then moves on. */
  function updateWatch(dt) {
    const current = followed();
    if (sim.player.alive || current.alive) return;
    watchHold += dt;
    if (watchHold < WATCH_HOLD) return;
    watchHold = 0;
    const next = successor(sim, current);
    if (next >= 0) watchId = next;
  }

  /** The sounds of these events, heard from where the player is, or once you are out, the trainer you watch. */
  function sounds(events) {
    if (!audio) return;
    const at = followed();
    audio.listen(at.id, at.x, at.y);
    audio.handle(events);
  }
  // The sounds this match's trainers will need, before they need them.
  audio?.preload(matchSounds(sim.actors));

  const species = createSpeciesCache({ build: source?.build });
  const partners = createPartners(scene, {
    actors: sim.actors,
    choices: partnerChoices,
    species,
    // The trainer throws its Poké Ball; the partner comes out as the ball opens, with its cry.
    onSendOut: (i) => {
      const delay = actors.sendOut(i) ? SEND_OUT_SECONDS : 0;
      const a = sim.actors[i];
      sounds([{ type: 'sendOut', id: i, dex: a.dex, x: a.x, y: a.y, delay }]);
      return delay;
    },
    onAppear: (x, y) => vfx.play('poof', x, y),
    // The new form shows in a burst of light: it gathers first, and flashes as the new form appears.
    onEvolved: (i, x, y, changed, mega) => vfx.play(mega ? 'mega' : 'evolve', x, y),
    revealLead: EVOLVE_FLASH_LEAD,
    // A partner let go for a new catch goes back in a puff.
    onRecall: (i, x, y) => {
      vfx.play('poof', x, y);
      sounds([{ type: 'recall', id: i, x, y }]);
    },
  });
  const wild = createWildPokemon(scene, {
    wild: sim.wild,
    speciesOf: (i) => wildSpecies[i] ?? null,
    seed,
    species,
    // A fainted wild Pokémon goes in a puff.
    onVanish: (x, y) => vfx.play('poof', x, y),
  });
  const battle = createBattleViews(scene, sim, { camera: cam.camera, partners, actors, wild, vfx, seed });
  const balls = createBallViews(scene, sim);
  const pokemon = loadPartnerModels(source ?? { species: () => Promise.reject(new Error('no Pokémon source')) }, [...partnerChoices, ...wildChoices], {
    onModel(model) {
      if (disposed) return;
      partners.add(model);
      wild.add(model);
    },
  });
  const report = pokemon.report;
  Object.assign(report, { active: 0, wild: 0 });

  // The species partners can evolve into load once the match's own have, so an evolution rarely waits for them;
  // each evolution then fetches the stage after it.
  const requested = new Set([...partnerChoices, ...wildChoices]);
  const evolutionIds = (from) => evolutionsOf(from).map((to) => entryByDex.get(to)?.id).filter(Boolean);
  function fetchSpecies(ids) {
    const fresh = [...new Set(ids)].filter((id) => !requested.has(id));
    if (!fresh.length || !source) return;
    for (const id of fresh) requested.add(id);
    loadPartnerModels(source, fresh, { onModel: (model) => !disposed && partners.add(model) });
  }
  pokemon.done.then(() => !disposed && fetchSpecies(sim.actors.flatMap((a) => evolutionIds(a.dex))));
  /** A trainer's partner evolves: its new species is fetched if it isn't here yet, and the stage after it. */
  function evolve(e) {
    const id = e.to ? entryByDex.get(e.to)?.id ?? null : null;
    if (id) {
      fetchSpecies([id, ...evolutionIds(e.to)]);
      partnerSpecies[e.id] = id;
    }
    partners.evolve(e.id, id);
  }
  /**
   * A trainer caught a wild Pokémon: it becomes their partner, and their old partner (in its base form) takes its
   * place on the island. What the new one evolves into is fetched.
   */
  function caught(e) {
    const caughtId = wildSpecies[e.wild] ?? entryByDex.get(e.dex)?.id ?? null;
    const releasedId = entryByDex.get(e.released)?.id ?? partnerSpecies[e.id];
    wildSpecies[e.wild] = releasedId;
    if (caughtId) partnerSpecies[e.id] = caughtId;
    fetchSpecies([releasedId, ...evolutionIds(e.dex)].filter(Boolean));
    if (caughtId) partners.swap(e.id, caughtId);
  }
  const speciesOf = (dexNumber) => entryByDex.get(dexNumber) ?? null;
  /** The id and entry of species `dexNumber`'s Mega form `form`, if the source has one. */
  const megaOf = (dexNumber, form) => {
    const id = form ? source?.megaId?.(dexNumber, form) ?? null : null;
    return { id, entry: id ? source.entry?.(id) ?? null : null };
  };
  /** A trainer's partner Mega Evolves: into its form's sprite, or a stand-in (its own sprite in Mega colours). */
  function megaEvolve(e) {
    const { id } = megaOf(e.dex, e.form);
    if (id) fetchSpecies([id]);
    partners.evolve(e.id, id, { mega: true });
  }

  // Loot in the houses you can enter, and what the player has picked up.
  const loot = createLootViews(scene, sim, { onPickup: (x, y) => vfx.play('pickup', x, y) });
  const lootReport = { rooms: map.rooms.length, items: sim.loot.length, left: sim.lootLeft, open: -1, bag: sim.player.bag, boost: 0 };
  /**
   * What the HUD tells of since it last asked, oldest first: { kind: 'pickup' | 'heal', item, amount },
   * { kind: 'eliminated', id, name, place, you, cause, by, byName, byYou }, { kind: 'winner', id, name, you },
   * { kind: 'storm', stage, phase }, { kind: 'hit', dealt, target, damage, effect, move, x, y } for hits you deal or
   * take, { kind: 'dodge', x, y } when you roll through a shot, { kind: 'cut', x, y } when your strike cuts down a
   * shot, { kind: 'blocked', x, y } when a strike cuts down yours, { kind: 'clash', x, y } when your strike
   * meets another, and { kind: 'evolve', id, you, name, from, to, fromName, toName, stage, heal, x, y } when your
   * partner or a rival's nearby evolves (`to` and `toName` null for a power-up; from and to are species ids),
   * { kind: 'megaReady', form, from, toName } when your partner can Mega Evolve, { kind: 'mega', id, you, name,
   * from, to, fromName, toName, form, heal, x, y } when your partner or a rival's nearby Mega Evolves,
   * { kind: 'specialReady', move, moveName } when your special meter fills, { kind: 'special', id, you, name,
   * move, moveName, moveType, x, y } when you or a rival nearby uses a special, { kind: 'caught', id, you, name,
   * from, to, fromName, toName, item, x, y } when you or a rival nearby catches a wild Pokémon (`from` is the partner
   * let go, `to` the one caught), { kind: 'breakOut', name, wobbles, x, y } when one breaks out of your ball,
   * { kind: 'hit', dealt: true, wild: true, ... } for your hits on wild Pokémon, { kind: 'wildFaint', name, x, y }
   * when one you hit faints, { kind: 'ballMiss', name, x, y } when your ball falls empty, and { kind: 'noCatch',
   * reason: 'noBall' | 'noWild' } when you try to throw a ball and can't, and { kind: 'wildAngry', name, x, y }
   * when a wild Pokémon turns on you. An elimination by a wild Pokémon has cause 'wild' and its `wildName`.
   */
  let notices = [];
  /** How your match ended, once it has: { won, place, of, seconds, kos, cause, byName, wildName }. */
  let result = null;
  const nameOf = (id) => appearances[id]?.name ?? `Trainer ${id}`;
  function notice(e) {
    const player = sim.player;
    const you = e.id === player.id;
    if (e.type === 'pickup' && you) notices.push({ kind: 'pickup', item: e.item });
    else if (e.type === 'heal' && you) notices.push({ kind: 'heal', item: e.item, amount: e.amount });
    else if (e.type === 'hit' && (you || e.by === player.id)) {
      notices.push({ kind: 'hit', dealt: !you, target: e.id, damage: e.damage, effect: e.effect, move: e.move, x: e.x, y: e.y });
    } else if (e.type === 'dodge' && you) notices.push({ kind: 'dodge', x: e.x, y: e.y });
    else if (e.type === 'shotEnd' && e.reason === 'cut' && (e.by === player.id || you)) {
      notices.push({ kind: e.by === player.id ? 'cut' : 'blocked', x: e.x, y: e.y });
    } else if (e.type === 'shotEnd' && e.reason === 'clash' && you) {
      // Both strikes end in a clash: tell of it once, on yours.
      notices.push({ kind: 'clash', x: e.x, y: e.y });
    } else if (e.type === 'evolve' && (you || Math.hypot(e.x - player.x, e.y - player.y) <= EVOLVE_NOTICE_RANGE)) {
      const from = speciesOf(e.from);
      const to = e.to ? speciesOf(e.to) : null;
      notices.push({
        kind: 'evolve',
        id: e.id,
        you,
        name: nameOf(e.id),
        from: from?.id ?? null,
        to: to?.id ?? null,
        fromName: from?.name ?? null,
        toName: to?.name ?? null,
        stage: e.stage,
        heal: e.heal,
        x: e.x,
        y: e.y,
      });
    } else if (e.type === 'megaReady' && you) {
      notices.push({ kind: 'megaReady', form: e.form, from: speciesOf(e.dex)?.id ?? null, toName: megaOf(e.dex, e.form).entry?.name ?? null });
    } else if (e.type === 'mega' && (you || Math.hypot(e.x - player.x, e.y - player.y) <= EVOLVE_NOTICE_RANGE)) {
      const from = speciesOf(e.dex);
      const mega = megaOf(e.dex, e.form);
      notices.push({
        kind: 'mega',
        id: e.id,
        you,
        name: nameOf(e.id),
        from: from?.id ?? null,
        to: mega.id,
        fromName: from?.name ?? null,
        toName: mega.entry?.name ?? null,
        form: e.form,
        heal: e.heal,
        x: e.x,
        y: e.y,
      });
    } else if (e.type === 'specialReady' && you) {
      notices.push({ kind: 'specialReady', move: e.move, moveName: MOVE_INFO[e.move]?.name ?? null });
    } else if (e.type === 'special' && (you || Math.hypot(e.x - player.x, e.y - player.y) <= EVOLVE_NOTICE_RANGE)) {
      const move = MOVE_INFO[e.move];
      notices.push({ kind: 'special', id: e.id, you, name: nameOf(e.id), move: e.move, moveName: move?.name ?? '', moveType: move?.type ?? 'normal', x: e.x, y: e.y });
    } else if (e.type === 'caught' && (you || Math.hypot(e.x - player.x, e.y - player.y) <= EVOLVE_NOTICE_RANGE)) {
      const from = speciesOf(e.released);
      const to = speciesOf(e.dex);
      notices.push({
        kind: 'caught',
        id: e.id,
        you,
        name: nameOf(e.id),
        from: from?.id ?? null,
        to: to?.id ?? null,
        fromName: from?.name ?? null,
        toName: to?.name ?? null,
        item: e.item,
        x: e.x,
        y: e.y,
      });
    } else if (e.type === 'breakOut' && you) {
      notices.push({ kind: 'breakOut', name: speciesOf(e.dex)?.name ?? null, wobbles: e.wobbles, x: e.x, y: e.y });
    } else if (e.type === 'ballMiss' && you) {
      notices.push({ kind: 'ballMiss', name: speciesOf(sim.wild[e.wild]?.dex)?.name ?? null, x: e.x, y: e.y });
    } else if (e.type === 'wildHit' && e.by === player.id) {
      notices.push({ kind: 'hit', dealt: true, wild: true, target: `wild:${e.wild}`, damage: e.damage, effect: e.effect, move: e.move, x: e.x, y: e.y });
    } else if (e.type === 'wildAngry' && e.at === player.id) {
      notices.push({ kind: 'wildAngry', name: speciesOf(e.dex)?.name ?? null, x: e.x, y: e.y });
    } else if (e.type === 'wildFaint' && e.by === player.id) {
      notices.push({ kind: 'wildFaint', name: speciesOf(e.dex)?.name ?? null, x: e.x, y: e.y });
    } else if (e.type === 'eliminated') {
      const by = e.by >= 0 ? { by: e.by, byName: nameOf(e.by), byYou: e.by === player.id } : { by: -1, byName: null, byYou: false };
      const wildName = e.cause === 'wild' ? speciesOf(e.dex)?.name ?? null : null;
      notices.push({ kind: 'eliminated', id: e.id, name: nameOf(e.id), place: e.place, you, cause: e.cause, wildName, ...by });
    } else if (e.type === 'winner') notices.push({ kind: 'winner', id: e.id, name: nameOf(e.id), you });
    else if (e.type === 'storm') notices.push({ kind: 'storm', stage: e.stage, phase: e.phase });
    if (you && !result && (e.type === 'eliminated' || e.type === 'winner')) {
      const won = e.type === 'winner';
      result = {
        won,
        place: won ? 1 : e.place,
        of: sim.actors.length,
        seconds: sim.tick * STEP,
        kos: player.kos,
        cause: won ? null : e.cause,
        byName: !won && e.by >= 0 ? nameOf(e.by) : null,
        wildName: !won && e.cause === 'wild' ? speciesOf(e.dex)?.name ?? null : null,
      };
    }
  }

  /** A ball press that can't throw says why: no ball in the bag, or no wild Pokémon in reach. */
  function checkThrow() {
    const p = sim.player;
    if (!p.alive || sim.winner >= 0 || p.evolveTime > 0 || p.throwCooldown > 0) return;
    if (sim.balls.some((b) => b.owner === p.id) || catchTarget(sim, p)) return;
    notices.push({ kind: 'noCatch', reason: bestBall(p.bag) ? 'noWild' : 'noBall' });
  }

  // The mouse aims at a point on the ground.
  const raycaster = new Raycaster();
  const ground = new Plane(new Vector3(0, 1, 0), 0);
  const pointer = new Vector2();
  const aimPoint = new Vector3();
  function aimAt(screen) {
    pointer.set(screen.x, screen.y);
    raycaster.setFromCamera(pointer, cam.camera);
    if (!raycaster.ray.intersectPlane(ground, aimPoint)) return null;
    return { x: aimPoint.x - sim.player.x, y: aimPoint.z - sim.player.y };
  }

  const loop = createFixedLoop({
    update(dt) {
      const read = input.read();
      const aim = (read.attack || read.special) && read.aim ? aimAt(read.aim) : null;
      if (read.ball) checkThrow();
      applyPlayerInput(sim.player, { ...read, aimX: aim?.x ?? 0, aimY: aim?.y ?? 0 });
      updateBots(sim, bots, dt);
      sim.step(dt);
    },
  });

  // Your own special's effect, baked now, so its first use doesn't stall a frame.
  const ownFx = MOVE_INFO[sim.player.specialMove]?.fx;
  if (ownFx) vfx.prepare(ownFx);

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
  const projected = new Vector3();
  const focus = { x: 0, z: 0 };

  function setTier(name) {
    currentTier = name;
    const settings = TIERS[name];
    lighting.setShadowMapSize(settings.shadowMapSize);
    actors.setBlobShadows(settings.blobShadows);
    if (settings.post && !post) {
      post = createPost(renderer, scene, cam.camera, size, { scenePasses: vfx.pass ? [vfx.pass] : [] });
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
    balls,
    battle,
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
        sounds(events);
        vfx.handle(events);
        battle.handle(events);
        balls.handle(events);
        loot.handle(events, world.openness);
        for (const e of events) {
          if (e.type === 'evolve') evolve(e);
          else if (e.type === 'mega') megaEvolve(e);
          else if (e.type === 'caught') caught(e);
          else if (e.type === 'ballThrow') actors.throwBall(e.id, e.tx - e.x, e.ty - e.y);
          else if (e.type === 'wildReturn') vfx.play('poof', e.x, e.y);
          else if (e.type === 'megaReady') fetchSpecies([megaOf(e.dex, e.form).id].filter(Boolean));
          // A special ready near the player: its effect is baked now, so using it doesn't stall a frame.
          else if (e.type === 'specialReady' && Math.hypot(e.x - sim.player.x, e.y - sim.player.y) <= SPECIAL_FX_RANGE) {
            const fx = MOVE_INFO[e.move]?.fx;
            if (fx) vfx.prepare(fx);
          }
          notice(e);
        }
      }
      updateWatch(dt);
      return result;
    },
    /**
     * What a Poké Ball would be thrown at now: { name, ball, ballName, chance, x, y } for the nearest wild Pokémon in
     * your reach, or null when there is none or you hold no ball.
     */
    get catchable() {
      const target = catchTarget(sim, sim.player);
      if (!target) return null;
      const { wild: w, ball, chance } = target;
      return { name: speciesOf(w.dex)?.name ?? null, ball, ballName: ITEMS[ball].name, chance, x: w.x, y: w.y };
    },
    /**
     * Health bars for the hurt wild Pokémon near you (or the trainer you watch), and any fighting you: { id, x, y, height, health, angry }
     * each, where they are drawn, how tall, how much health they have left (0 to 1), and whether it fights you.
     */
    get wildBars() {
      const p = followed();
      const bars = [];
      for (const w of sim.wild) {
        if (w.state !== 'free' || (w.hp >= w.maxHp && w.angryAt !== p.id) || Math.hypot(w.x - p.x, w.y - p.y) > WILD_BAR_RANGE) continue;
        const at = wild.positionOf(w.id);
        if (at) bars.push({ id: w.id, x: at[0], y: at[1], height: wild.heightOf(w.id), health: healthOf(w), angry: w.angryAt === p.id });
      }
      return bars;
    },
    /** { rooms, items, left, open, bag, boost }: the houses you can enter, their loot, and the player's bag. */
    loot: lootReport,
    /** How your match ended ({ won, place, of, seconds }), or null while you are still in it. */
    get result() {
      return result;
    },
    /**
     * Once you are out: the trainer the camera follows, { id, name, hp, kos, partner, left, won }, with their partner's
     * species, how many trainers are left and whether they won; id -1 while it holds where you fell. Null while you
     * are in the match.
     */
    get spectating() {
      if (sim.player.alive) return null;
      const w = followed();
      const watching = w !== sim.player;
      return {
        id: watching ? w.id : -1,
        name: watching ? nameOf(w.id) : null,
        hp: watching ? Math.ceil(w.hp) : 0,
        kos: watching ? w.kos : 0,
        partner: watching ? partners.shownAs(w.id) : null,
        left: sim.alive,
        won: watching && sim.winner === w.id,
      };
    },
    /** Once you are out, follows the next trainer still in (`step` 1) or the one before (-1). */
    spectate(step) {
      if (sim.player.alive) return;
      const next = cycleWatch(sim, watchId, step);
      if (next < 0) return;
      watchId = next;
      watchHold = 0;
    },
    /** Returns what happened since the last call that the HUD tells of, oldest first (see `notices`). */
    takeNotices() {
      const out = notices;
      notices = [];
      return out;
    },
    /** Where sim point (x, y), `height` units up, is on screen in CSS pixels: { x, y }, or null if behind. */
    project(x, y, height = 0) {
      projected.set(x, height, y).project(cam.camera);
      if (projected.z > 1) return null;
      return { x: ((projected.x + 1) / 2) * size.width, y: ((1 - projected.y) / 2) * size.height };
    },
    render(dt, alpha) {
      elapsed += dt;
      const p = followed();
      const px = p.px + (p.x - p.px) * alpha;
      const pz = p.py + (p.y - p.py) * alpha;
      cam.follow(px, pz, dt);
      lighting.follow(cam.target.x, cam.target.z);
      actors.update(alpha, dt, cam.yaw, elapsed);
      species.update(dt);
      partners.update(alpha, dt);
      wild.update(alpha, dt);
      balls.update(dt, cam.yaw);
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
      battle.update(dt, alpha);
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
      battle.dispose();
      balls.dispose();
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
