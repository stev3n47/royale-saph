// Bootstrap and state machine: menu -> select -> match <-> pause, then over (the result screen) -> match or menu.
import './style.css';
import { Timer } from 'three';
import { makeGameEnv } from './assets/gameTextures.js';
import { buildGameLibrary, buildLibrary, buildSpriteLibrary } from './assets/library.js';
import { SPRITE_CAST } from './assets/arenaAssets.js';
import { TRAINER_MODELS, openCobblemon } from './assets/cobblemon.js';
import { loadAssets } from './assets/manifest.js';
import { playCry } from './audio/cries.js';
import { parseSeed } from './core/rng.js';
import { createQualityController, createRenderer, initialTier, isCoarsePointer, pixelRatioFor } from './engine/renderer.js';
import { createGameTrainerKinds } from './engine/gameTrainers.js';
import { openPokemon3d } from './engine/pokemon3dModels.js';
import { releasePortraitRenderer, renderPokemonPortrait } from './engine/pokemonPortraits.js';
import { openSpritePokemon } from './engine/spritePokemon.js';
import { loadSpriteTrainers } from './engine/spriteTrainers.js';
import { renderGamePortraits } from './engine/trainerPortraits.js';
import { createTrainerKinds } from './engine/trainerModels.js';
import { createInput } from './input/input.js';
import { createMatch } from './match.js';
import { createHud } from './ui/hud.js';
import { createMenu } from './ui/menu.js';
import { loadHouseModels } from './world/polyforkHouses.js';
import { loadHgssEnv } from './assets/hgssEnv.js';
import { loadHgssHouses } from './world/hgssHouses.js';
import { loadPropModels } from './world/props.js';

const params = new URLSearchParams(location.search);
const fixedSeed = params.has('seed');
const debug = params.get('debug') === '1';
const stormOn = params.get('storm') !== 'off';
const mobile = isCoarsePointer();
const startTier = initialTier(location.search, mobile);

const canvas = document.getElementById('game');
const ui = document.getElementById('ui');

/** Read-only view of the game for tests and debugging. */
const game = {
  state: 'boot',
  alive: 0,
  tick: 0,
  seed: parseSeed(location.search),
  fps: 0,
  assetReport: null,
  tier: startTier.tier,
  drawCalls: 0,
  selection: null,
  props: null, // { status: 'ok'|'partial'|'failed', loaded, failed }
  houses: null, // the game-style look's Polyfork houses, as `props`
  hgss: null, // the sprite look's island: { island: 'ok'|'failed', buildings: { status, loaded, failed } }
  vfx: null, // { pixelfx: { baked, active, failed }, effekseer: { status, runtime, loaded, failed } }
  cobblemon: null, // { source: 'loading'|'bundle'|'gitlab', pokemon, trainers }: what Cobblemon models can load
  trainers: null, // the sprite look's: { style: 'sprites'|'fallback', kinds: [...] }
  pokemonModels: null, // per match: 'sprites', 'pokemon3d' or 'cobblemon', the look's Pokémon model set
  look: null, // per match: 'sprites' (the default), 'game' (smooth island and trainers) or 'hd2d' (Cobblemon's)
  partners: null, // per match: { status: 'loading'|'ok'|'partial'|'failed', loaded, failed, skipped, active, wild }
  loot: null, // per match: { rooms, items, left, open, bag, boost }: houses you can enter, their loot, the player's bag
  hp: 0, // per match: the player's health, 0-100
  storm: null, // per match: { enabled, phase, stage, timeLeft, x, y, radius }
  result: null, // per match, once it is over for the player: { won, place, of, seconds }
};
window.__GAME__ = game;

const renderer = createRenderer(canvas);
const input = createInput({ mobile });
let libraries = null; // a library per look, keyed by model set
let match = null;
let quality = null;
let lastAlpha = 1;

// Cobblemon's models: the site's bundle, or GitLab. Trainers are part of the boot; Pokémon load per match.
const cobblemon = openCobblemon();
game.cobblemon = cobblemon.info;
// Looks, each a Pokémon model set with an island and trainers to match: SpriteCollab's Pokémon with Gen 4
// trainers on the pixel-art island (the default), or the Pokémon 3D API's game models on a smooth island with
// smooth trainers. Chosen on the select screen or with ?pokemon=, and remembered. Cobblemon's blocky models on the
// HD-2D island are kept for comparison, with ?pokemon=cobblemon only.
const MODEL_SETS = [
  { id: 'sprites', name: 'Sprites', note: 'PMD Pokémon, Gen 4 trainers' },
  { id: 'pokemon3d', name: 'Pokémon 3D API', note: 'game models, smooth island' },
];
const HIDDEN_SETS = [{ id: 'cobblemon', name: 'Cobblemon', note: 'blocky models, HD-2D island' }];
// A new key with the sprite look: earlier choices do not carry over, so everyone starts on it.
const MODEL_SET_KEY = 'royale-saph.look.v2';
const sources = { cobblemon };
function pokemonSource(id) {
  if (id === 'pokemon3d') sources.pokemon3d ??= openPokemon3d({ cobblemon });
  if (id === 'sprites') sources.sprites ??= openSpritePokemon();
  return sources[id] ?? cobblemon;
}
const urlSet = params.get('pokemon');
const hiddenSet = HIDDEN_SETS.find((set) => set.id === urlSet) ?? null;
function initialModelSet() {
  if (hiddenSet) return hiddenSet.id;
  const wanted = urlSet ?? (() => {
    try {
      return localStorage.getItem(MODEL_SET_KEY);
    } catch {
      return null;
    }
  })();
  return MODEL_SETS.some((set) => set.id === wanted) ? wanted : MODEL_SETS[0].id;
}

/** How long the select screen waits for trainer models before falling back to sprites. */
const TRAINER_BUDGET_MS = 8000;

async function loadTrainerKinds() {
  const models = {};
  const all = cobblemon.ready.then(() =>
    Promise.allSettled(
      Object.keys(TRAINER_MODELS).map((id) =>
        cobblemon.trainer(id).then(
          (model) => (models[id] = model),
          (err) => console.warn(`[cobblemon] Trainer ${id} unavailable: ${err.message}`),
        ),
      ),
    ),
  );
  await Promise.race([all, new Promise((resolve) => setTimeout(resolve, TRAINER_BUDGET_MS))]);
  try {
    // In TRAINER_MODELS order, whichever arrived first.
    return createTrainerKinds(Object.fromEntries(Object.keys(TRAINER_MODELS).flatMap((id) => (models[id] ? [[id, models[id]]] : []))));
  } catch (err) {
    console.warn('[cobblemon] Trainer models could not be built; using sprites.', err);
    return {};
  }
}

/** The sprite look's trainers: the cast first, then every other class for the bots, within the same budget. */
async function loadSpriteTrainerKinds() {
  const kinds = {};
  const cast = SPRITE_CAST.map(([, id]) => id);
  const all = loadSpriteTrainers().then((loaded) => Object.assign(kinds, loaded));
  await Promise.race([all, new Promise((resolve) => setTimeout(resolve, TRAINER_BUDGET_MS))]);
  // Whatever arrived in time; the cast's classes lead, so the select screen keeps its order.
  return Object.fromEntries([...cast, ...Object.keys(kinds)].filter((id, i, list) => kinds[id] && list.indexOf(id) === i).map((id) => [id, kinds[id]]));
}

const EMPTY_LOAD = { report: { manifest: 'missing', loaded: 0, fallbacks: [] }, manifest: null, rootUrl: '', trainers: [], env: {}, pokemon: [] };
// The manifest, the 3D props, the houses and the trainers load side by side, each inside its own budget.
// Cobblemon's trainers load only for its look.
const assetsReady = Promise.all([
  loadAssets().catch((err) => {
    console.warn('[assets] Loader failed; using procedural art.', err);
    return EMPTY_LOAD;
  }),
  loadPropModels(),
  loadHouseModels(),
  hiddenSet?.id === 'cobblemon' ? loadTrainerKinds() : {},
  loadSpriteTrainerKinds(),
  loadHgssEnv(),
  loadHgssHouses(),
]).then(([loaded, props, houses, trainerKinds, spriteKinds, hgss, hgssHouses]) => {
  const hd2d = buildLibrary(loaded, { trainerKinds });
  hd2d.props = props;
  // The game-style look's trainers, textures and plants are made in code; its houses are Polyfork's.
  const gameLook = buildGameLibrary(hd2d, { trainerKinds: createGameTrainerKinds(), env: makeGameEnv(), houses });
  renderGamePortraits(gameLook.trainers);
  const sprites = buildSpriteLibrary(hd2d, { trainerKinds: spriteKinds, hgss, hgssHouses });
  libraries = { sprites, pokemon3d: gameLook, cobblemon: hd2d };
  game.assetReport = hd2d.report;
  game.props = props.report;
  game.houses = houses.report;
  game.hgss = { island: hgss ? 'ok' : 'failed', buildings: hgssHouses.report };
  game.trainers = { style: sprites.spriteTrainers ? 'sprites' : 'fallback', kinds: Object.keys(spriteKinds) };
  // Cobblemon's 3D trainers, loaded only for its look.
  if (hiddenSet?.id === 'cobblemon') game.trainers.cobblemon = Object.keys(trainerKinds);
  return libraries;
});

function setState(state) {
  game.state = state;
  document.body.dataset.state = state;
}

function viewport() {
  const tier = match ? match.tier : startTier.tier;
  return { width: window.innerWidth, height: window.innerHeight, pixelRatio: pixelRatioFor(tier) };
}

function applyViewport() {
  const { width, height, pixelRatio } = viewport();
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(width, height, false);
  match?.resize(width, height, pixelRatio);
}
window.addEventListener('resize', applyViewport);

const hud = createHud(ui, {
  debug,
  mobile,
  attackButton: input.attackButton,
  onPause: () => pause(),
  onResume: () => resume(),
  onQuit: () => quitToMenu(),
  onPlayAgain: () => playAgain(),
});

/** A SpriteCollab portrait (40 x 40 pixels) for a card. */
async function spritePortrait(url) {
  if (!url) return null;
  const image = new Image();
  image.crossOrigin = 'anonymous';
  image.src = url;
  await image.decode();
  image.className = 'starter-sprite pmd';
  image.alt = '';
  return image;
}

/** Starter portraits per look, each drawn once from that look's models while the select screen shows. */
const starterPortraits = new Map();
function starterPortrait(modelSet, starter) {
  const key = `${modelSet}/${starter.id}`;
  if (!starterPortraits.has(key)) {
    const source = pokemonSource(modelSet);
    // SpriteCollab draws its own portraits.
    const portrait = source.portraitUrl ? spritePortrait(source.portraitUrl(starter.id)) : source.species(starter.id).then((model) =>
      // A model that arrives after Start waits for the next visit to the select screen.
      game.state === 'select' ? renderPokemonPortrait(model, { build: source.build, pixel: modelSet === 'cobblemon' }) : null,
    );
    starterPortraits.set(key, portrait);
    // Missing or failed portraits are tried again the next time the select screen shows.
    portrait.then(
      (canvas) => canvas || starterPortraits.delete(key),
      (err) => {
        starterPortraits.delete(key);
        console.warn(`[menu] No ${modelSet} portrait of ${starter.id}: ${err.message}`);
      },
    );
  }
  return starterPortraits.get(key).catch(() => null);
}

const menu = createMenu(ui, {
  modelSets: hiddenSet ? [...MODEL_SETS, hiddenSet] : MODEL_SETS,
  starterPortrait,
  starterCredit: (modelSet, starter) => pokemonSource(modelSet).credit?.(starter.id) ?? null,
  modelSet: initialModelSet(),
  async onQuickMatch() {
    setState('select');
    if (!libraries) menu.showLoading();
    menu.showSelect(await assetsReady);
  },
  onBack() {
    setState('menu');
    menu.showMain();
  },
  onStarterPicked: (starter) => playCry(starter.cry),
  onStart: ({ trainerIndex, starterId, modelSet }) => startMatch(trainerIndex, starterId, modelSet),
});

let matchesStarted = 0;

let starting = false;
/** The last match's choices, for Play again. */
let lastStart = null;

async function startMatch(trainerIndex, starterId, modelSet = MODEL_SETS[0].id) {
  if (match || starting) return; // a second click on Start
  starting = true;
  lastStart = [trainerIndex, starterId, modelSet];
  try {
    localStorage.setItem(MODEL_SET_KEY, modelSet);
  } catch {
    // Private browsing: the choice lasts until the page closes.
  }
  const pokemon = pokemonSource(modelSet);
  await pokemon.ready; // the roster, which Cobblemon's own already has by now
  starting = false;
  // Without ?seed=, every match after the first gets a fresh island.
  if (!fixedSeed && matchesStarted > 0) game.seed = Date.now() >>> 0;
  matchesStarted++;
  const library = libraries[modelSet] ?? libraries[MODEL_SETS[0].id];
  game.selection = { trainerId: library.trainers[trainerIndex]?.id ?? null, starterId, modelSet };
  menu.hide();
  releasePortraitRenderer();
  match = createMatch({
    renderer,
    library,
    seed: game.seed,
    playerTrainerIndex: trainerIndex,
    tier: startTier.tier,
    storm: stormOn,
    input,
    viewport: viewport(),
    starterId,
    pokemon,
  });
  game.pokemonModels = modelSet;
  game.look = library.style;
  quality = createQualityController({
    tier: startTier.tier,
    locked: startTier.locked,
    mobile,
    onChange(tier) {
      match.setTier(tier);
      applyViewport();
      console.info(`[quality] Dropped to the ${tier} tier.`);
    },
  });
  game.vfx = match.vfx.report;
  game.partners = match.pokemon;
  if (debug) game.match = match; // ?debug=1 only: live access for inspection in the console
  // SpriteCollab's portraits and credits, for the looks that have them.
  const entry = pokemon.entry?.(starterId);
  hud.start(match.map, entry ? { name: entry.name, portraitUrl: pokemon.portraitUrl(starterId), credit: pokemon.credit(starterId) } : null);
  canvas.classList.add('active');
  input.setActive(true);
  applyViewport();
  setState('match');
}

function pause() {
  if (game.state !== 'match') return;
  setState('pause');
  input.setActive(false);
  hud.showPause(true);
}

function resume() {
  if (game.state !== 'pause') return;
  hud.showPause(false);
  input.setActive(true);
  setState('match');
}

/** Your match is over, won or lost: the world plays on behind the result screen. */
function finish() {
  setState('over');
  input.setActive(false);
  game.result = match.result;
  hud.showResult(match.result);
}

function endMatch() {
  hud.hide();
  input.setActive(false);
  canvas.classList.remove('active');
  match?.dispose();
  match = null;
  delete game.match;
  quality = null;
  game.alive = 0;
  game.loot = null;
  game.hp = 0;
  game.storm = null;
  game.result = null;
  game.battle = null;
}

function quitToMenu() {
  endMatch();
  setState('menu');
  menu.showMain();
}

/** Another match with the same trainer, partner and look. */
function playAgain() {
  if (!lastStart) return quitToMenu();
  endMatch();
  setState('select');
  startMatch(...lastStart);
}

input.on('pause', () => (game.state === 'match' ? pause() : resume()));

if (debug) {
  // ?debug=1: V plays the next effect from the gallery at the player.
  window.addEventListener('keydown', (event) => {
    if (event.code !== 'KeyV' || game.state !== 'match') return;
    const { name, ok } = match.vfx.playNext(match.sim.player.x, match.sim.player.y);
    console.info(`[vfx] ${name}${ok ? '' : ' (not loaded yet)'}`);
  });
}

const timer = new Timer();
timer.connect(document);
let fpsTime = 0;
let fpsFrames = 0;

renderer.setAnimationLoop((time) => {
  timer.update(time);
  const dt = Math.min(timer.getDelta(), 0.25);
  fpsTime += dt;
  fpsFrames++;
  if (fpsTime >= 0.5) {
    game.fps = Math.round(fpsFrames / fpsTime);
    fpsTime = 0;
    fpsFrames = 0;
  }
  if (!match) return;
  const running = game.state === 'match' || game.state === 'over';
  if (running) {
    lastAlpha = match.advance(dt).alpha;
    quality.sample(dt);
  }
  match.render(running ? dt : 0, lastAlpha);
  game.alive = match.sim.alive;
  game.tick = match.sim.tick;
  game.tier = match.tier;
  game.drawCalls = renderer.info.render.calls;
  game.loot = match.loot;
  const { player, storm } = match.sim;
  game.hp = Math.ceil(player.hp);
  game.storm = { enabled: storm.enabled, phase: storm.phase, stage: storm.stage, timeLeft: storm.timeLeft, x: storm.x, y: storm.y, radius: storm.radius };
  game.battle = { move: player.move, types: player.types, kos: player.kos, cooldown: player.attackCooldown, shots: match.sim.shots.length };
  hud.update(
    {
      actors: match.sim.actors,
      alive: game.alive,
      storm,
      fps: game.fps,
      drawCalls: game.drawCalls,
      seed: game.seed,
      tier: game.tier,
      tick: game.tick,
      report: game.assetReport,
      player,
      lootByRoom: match.sim.lootByRoom,
      notices: match.takeNotices(),
      project: match.project,
    },
    running ? dt : 0,
  );
  if (game.state === 'match' && match.result) finish();
});

applyViewport();
setState('menu');
menu.showMain();
