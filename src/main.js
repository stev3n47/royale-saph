// Bootstrap and state machine: menu -> select -> match <-> pause.
import './style.css';
import { Timer } from 'three';
import { buildLibrary } from './assets/library.js';
import { loadPartnerModels } from './assets/cobblemon.js';
import { loadAssets } from './assets/manifest.js';
import { playCry } from './audio/cries.js';
import { parseSeed } from './core/rng.js';
import { createQualityController, createRenderer, initialTier, isCoarsePointer, pixelRatioFor } from './engine/renderer.js';
import { createInput } from './input/input.js';
import { createMatch } from './match.js';
import { createHud } from './ui/hud.js';
import { createMenu } from './ui/menu.js';
import { loadPropModels } from './world/props.js';

const params = new URLSearchParams(location.search);
const fixedSeed = params.has('seed');
const debug = params.get('debug') === '1';
const stormPreview = params.get('storm') === 'preview';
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
  vfx: null, // { pixelfx: { baked, active, failed }, effekseer: { status, runtime, loaded, failed } }
  partners: null, // { status: 'loading'|'ok'|'partial'|'failed', loaded, failed, skipped, active }
};
window.__GAME__ = game;

const renderer = createRenderer(canvas);
const input = createInput({ mobile });
let library = null;
let match = null;
let quality = null;
let lastAlpha = 1;

const EMPTY_LOAD = { report: { manifest: 'missing', loaded: 0, fallbacks: [] }, manifest: null, rootUrl: '', trainers: [], env: {}, pokemon: [] };
// The manifest and the 3D props load side by side, each inside the same 5 s budget.
const assetsReady = Promise.all([
  loadAssets().catch((err) => {
    console.warn('[assets] Loader failed; using procedural art.', err);
    return EMPTY_LOAD;
  }),
  loadPropModels(),
]).then(([loaded, props]) => {
  library = buildLibrary(loaded);
  library.props = props;
  game.assetReport = library.report;
  game.props = props.report;
  return library;
});

// Partner Pokémon models load in the background from the start; matches add them as they arrive.
const partnerLoad = loadPartnerModels();
game.partners = partnerLoad.report;
game.partners.active = 0;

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
  onPause: () => pause(),
  onResume: () => resume(),
  onQuit: () => quitToMenu(),
});

const menu = createMenu(ui, {
  async onQuickMatch() {
    setState('select');
    if (!library) menu.showLoading();
    menu.showSelect(await assetsReady);
  },
  onBack() {
    setState('menu');
    menu.showMain();
  },
  onStarterPicked: (starter) => playCry(starter.cry),
  onStart: ({ trainerIndex, starterId }) => startMatch(trainerIndex, starterId),
});

let matchesStarted = 0;

function startMatch(trainerIndex, starterId) {
  // Without ?seed=, every match after the first gets a fresh island.
  if (!fixedSeed && matchesStarted > 0) game.seed = Date.now() >>> 0;
  matchesStarted++;
  game.selection = { trainerId: library.trainers[trainerIndex]?.id ?? null, starterId };
  menu.hide();
  match = createMatch({
    renderer,
    library,
    seed: game.seed,
    playerTrainerIndex: trainerIndex,
    tier: startTier.tier,
    stormPreview,
    input,
    viewport: viewport(),
    starterId,
    partnerModels: partnerLoad.done,
  });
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
  if (debug) game.match = match; // ?debug=1 only: live access for inspection in the console
  hud.start(match.map);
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

function quitToMenu() {
  hud.hide();
  input.setActive(false);
  canvas.classList.remove('active');
  match?.dispose();
  match = null;
  delete game.match;
  quality = null;
  game.partners.active = 0;
  game.alive = 0;
  setState('menu');
  menu.showMain();
}

input.on('pause', () => (game.state === 'match' ? pause() : resume()));
input.on('storm', () => match?.storm.toggle());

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
  const running = game.state === 'match';
  if (running) {
    lastAlpha = match.advance(dt).alpha;
    quality.sample(dt);
  }
  match.render(running ? dt : 0, lastAlpha);
  game.alive = match.sim.alive;
  game.tick = match.sim.tick;
  game.tier = match.tier;
  game.partners.active = match.partners.report.active;
  game.drawCalls = renderer.info.render.calls;
  hud.update(
    {
      actors: match.sim.actors,
      alive: game.alive,
      storm: match.storm,
      fps: game.fps,
      drawCalls: game.drawCalls,
      seed: game.seed,
      tier: game.tier,
      tick: game.tick,
      report: game.assetReport,
    },
    running ? dt : 0,
  );
});

applyViewport();
setState('menu');
menu.showMain();
