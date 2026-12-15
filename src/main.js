// Bootstrap and state machine: menu -> select -> match <-> pause, then over (the result screen) -> match or menu.
import './style.css';
import { Timer } from 'three';
import { buildLibrary, buildSpriteLibrary } from './assets/library.js';
import { SPRITE_CAST } from './assets/arenaAssets.js';
import { loadAssets } from './assets/manifest.js';
import { loadImage } from './assets/remote.js';
import { createAudio } from './audio/audio.js';
import { DECISIVE_AT, FINAL_AT, trackFor } from './audio/soundMap.js';
import { parseSeed } from './core/rng.js';
import { createQualityController, createRenderer, initialTier, isCoarsePointer, pixelRatioFor } from './engine/renderer.js';
import { LOOK, lookFromSearch } from './engine/look.js';
import { openSpritePokemon } from './engine/spritePokemon.js';
import { loadSpriteTrainers } from './engine/spriteTrainers.js';
import { createInput, preventZoom } from './input/input.js';
import { createMatch } from './match.js';
import { createHud } from './ui/hud.js';
import { createMenu } from './ui/menu.js';
import { createTips } from './ui/tips.js';
import { createMuteButton, createSoundPanel } from './ui/soundPanel.js';
import { loadHgssEnv } from './assets/hgssEnv.js';
import { loadHgssHouses } from './world/hgssHouses.js';

const params = new URLSearchParams(location.search);
const fixedSeed = params.has('seed');
const debug = params.get('debug') === '1';
const stormOn = params.get('storm') !== 'off';
const mobile = isCoarsePointer();
const startTier = initialTier(location.search, mobile);
// ?look=stack: the sprite-stacking preview, before anything is built.
LOOK.stacked = lookFromSearch(location.search) === 'stack';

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
  look: LOOK.stacked ? 'stack' : 'card', // ?look=stack draws the sprite-stacking preview
  drawCalls: 0,
  selection: null,
  hgss: null, // the island's art: { island: 'ok'|'failed', buildings: { status: 'ok'|'partial'|'failed', loaded, failed } }
  vfx: null, // { pixelfx: { baked, active, failed }, effekseer: { status, runtime, loaded, failed } }
  pokemon: null, // { source: 'spritecollab', pokemon }: how many species SpriteCollab offers
  trainers: null, // { style: 'sprites'|'fallback', kinds: [...] }: the Gen 4 trainer classes that loaded
  partners: null, // per match: { status: 'loading'|'ok'|'partial'|'failed', loaded, failed, skipped, active, wild }
  loot: null, // per match: { rooms, items, left, open, bag, boost }: houses you can enter, their loot, the player's bag
  hp: 0, // per match: the player's health, 0-100
  storm: null, // per match: { enabled, phase, stage, timeLeft, x, y, radius }
  result: null, // per match, once it is over for the player: { won, place, of, seconds }
  spectating: -1, // per match, once you are out: the id of the trainer the camera follows (-1 while it holds)
  audio: null, // { state, music, loaded, failed, played, voices }: the sound, once a tap or key has turned it on
};
window.__GAME__ = game;

const renderer = createRenderer(canvas);
const input = createInput({ mobile });
// A quick pair of taps on a button must not zoom the page.
preventZoom();
// Music, effects and cries: silent until the first tap or key, as browsers require.
const audio = createAudio();
game.audio = audio.report;
// On the menus: sound on or off.
const muteButton = createMuteButton(audio);
ui.append(muteButton);
let match = null;
let quality = null;
let lastAlpha = 1;

// SpriteCollab's Pokémon: the roster is built in, and each species' sprites load when a match needs them.
const sprites = openSpritePokemon();
game.pokemon = sprites.info;

/** How long the select screen waits for the trainers' sprites before falling back to ones drawn in code. */
const TRAINER_BUDGET_MS = 8000;

/** The Gen 4 trainers: the cast first, then every other class for the bots, within TRAINER_BUDGET_MS. */
async function loadSpriteTrainerKinds() {
  const kinds = {};
  const cast = SPRITE_CAST.map(([, id]) => id);
  const all = loadSpriteTrainers().then((loaded) => Object.assign(kinds, loaded));
  await Promise.race([all, new Promise((resolve) => setTimeout(resolve, TRAINER_BUDGET_MS))]);
  // Whatever arrived in time; the cast's classes lead, so the select screen keeps its order.
  return Object.fromEntries([...cast, ...Object.keys(kinds)].filter((id, i, list) => kinds[id] && list.indexOf(id) === i).map((id) => [id, kinds[id]]));
}

const EMPTY_LOAD = { report: { manifest: 'missing', loaded: 0, fallbacks: [] }, manifest: null, rootUrl: '', trainers: [], env: {}, pokemon: [] };
// The manifest, the trainers and the island's art and buildings load side by side, each inside its own budget.
let library = null;
const assetsReady = Promise.all([
  loadAssets().catch((err) => {
    console.warn('[assets] Loader failed; using procedural art.', err);
    return EMPTY_LOAD;
  }),
  loadSpriteTrainerKinds(),
  loadHgssEnv(),
  loadHgssHouses(),
]).then(([loaded, trainerKinds, hgss, hgssHouses]) => {
  library = buildSpriteLibrary(buildLibrary(loaded), { trainerKinds, hgss, hgssHouses });
  game.assetReport = library.report;
  game.hgss = { island: hgss ? 'ok' : 'failed', buildings: hgssHouses.report };
  game.trainers = { style: library.spriteTrainers ? 'sprites' : 'fallback', kinds: Object.keys(trainerKinds) };
  return library;
});

function setState(state) {
  game.state = state;
  document.body.dataset.state = state;
  updateMusic();
  // The volume may have changed in the pause menu.
  if (state === 'menu') muteButton.dispatchEvent(new Event('refresh'));
}

/** The music for the moment: the town theme on the menus, a battle theme that grows as trainers fall, a jingle at the end. */
function updateMusic() {
  audio.music(trackFor({ screen: game.state, alive: match?.sim.alive ?? 0, won: Boolean(match?.result?.won), seed: game.seed }));
}

/** Downloads the music a match will turn to next, as it nears: the decisive and final themes. */
function preloadMusic(alive) {
  const next = [];
  if (alive <= DECISIVE_AT + 4) next.push(trackFor({ screen: 'match', alive: DECISIVE_AT, seed: game.seed }));
  if (alive <= FINAL_AT + 3) next.push('final');
  audio.preload(next);
}
/** The victory and defeat jingles download 8 seconds into a match, so the end never waits for them. */
const JINGLES_AFTER = 8 * 60;
let jinglesFetched = false;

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
  megaButton: input.megaButton,
  specialButton: input.specialButton,
  ballButton: input.ballButton,
  soundPanel: createSoundPanel(audio),
  onPause: () => pause(),
  onResume: () => resume(),
  onQuit: () => quitToMenu(),
  onPlayAgain: () => playAgain(),
  onSpectate: (step) => match?.spectate(step),
});

/** A SpriteCollab portrait (40 x 40 pixels) for a card. */
async function spritePortrait(url) {
  const image = await loadImage(url);
  image.className = 'starter-sprite pmd';
  image.alt = '';
  return image;
}

/** Starter portraits, each loaded once; one that fails is tried again the next time the select screen shows. */
const starterPortraits = new Map();
function starterPortrait(starter) {
  if (!starterPortraits.has(starter.id)) {
    const portrait = spritePortrait(sprites.portraitUrl(starter.id));
    starterPortraits.set(starter.id, portrait);
    portrait.catch((err) => {
      starterPortraits.delete(starter.id);
      console.warn(`[menu] No portrait of ${starter.id}: ${err.message}`);
    });
  }
  return starterPortraits.get(starter.id).catch(() => null);
}

// Tips in your first matches, each shown once.
const tips = createTips({ mobile });

const menu = createMenu(ui, {
  mobile,
  onResetTips: () => tips.reset(),
  starterPortrait,
  starterCredit: (starter) => sprites.credit(starter.id),
  async onQuickMatch() {
    setState('select');
    if (!library) menu.showLoading();
    menu.showSelect(await assetsReady);
  },
  onBack() {
    setState('menu');
    menu.showMain();
  },
  onStarterPicked: (starter) => audio.cry(starter.dex),
  onStart: ({ trainerIndex, starterId }) => startMatch(trainerIndex, starterId),
});

let matchesStarted = 0;

let starting = false;
/** The last match's choices, for Play again. */
let lastStart = null;

async function startMatch(trainerIndex, starterId) {
  if (match || starting) return; // a second click on Start
  starting = true;
  lastStart = [trainerIndex, starterId];
  await sprites.ready;
  starting = false;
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
    storm: stormOn,
    input,
    viewport: viewport(),
    starterId,
    pokemon: sprites,
    audio,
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
  game.partners = match.pokemon;
  if (debug) game.match = match; // ?debug=1 only: live access for inspection in the console
  // Your partner's SpriteCollab portrait and credit, and those of what it may evolve into.
  const about = (id) => {
    const entry = id && sprites.entry(id);
    return entry ? { name: entry.name, portraitUrl: sprites.portraitUrl(id), credit: sprites.credit(id) } : null;
  };
  hud.start(match.map, about(starterId), about);
  tips.start();
  canvas.classList.add('active');
  input.setActive(true);
  applyViewport();
  setState('match');
}

function pause() {
  if (game.state !== 'match') return;
  setState('pause');
  input.setActive(false);
  audio.setPaused(true);
  hud.showPause(true);
}

function resume() {
  if (game.state !== 'pause') return;
  hud.showPause(false);
  input.setActive(true);
  audio.setPaused(false);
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
  audio.setPaused(false);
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
  game.spectating = -1;
  game.battle = null;
}

function quitToMenu() {
  endMatch();
  setState('menu');
  menu.showMain();
}

/** Another match with the same trainer and partner. */
function playAgain() {
  if (!lastStart) return quitToMenu();
  endMatch();
  setState('select');
  startMatch(...lastStart);
}

input.on('pause', () => (game.state === 'match' ? pause() : resume()));

// Out of the match: arrows (or A and D) step through the trainers left to watch, and Esc goes back to the result.
window.addEventListener('keydown', (event) => {
  if (game.state !== 'over' || !hud.watching || event.repeat) return;
  const step = { ArrowLeft: -1, KeyA: -1, ArrowRight: 1, KeyD: 1 }[event.code];
  if (step) {
    event.preventDefault();
    match?.spectate(step);
  } else if (event.code === 'Escape') hud.setWatching(false);
});

// A click for each button in the menus and the HUD (not the touch controls, which play the game's own sounds).
ui.addEventListener('click', (event) => {
  const button = event.target.closest?.('button');
  if (!button || button.disabled || button.closest('.touch-controls')) return;
  const back = ['back', 'quit', 'menu'].includes(button.dataset.action);
  audio.ui(button.classList.contains('card') ? 'select' : back ? 'cancel' : 'confirm');
});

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
  if (match.sim.alive !== game.alive) {
    game.alive = match.sim.alive;
    updateMusic();
    preloadMusic(game.alive);
  }
  if (!jinglesFetched && match.sim.tick >= JINGLES_AFTER) {
    jinglesFetched = true;
    audio.preload(['victory', 'defeat']);
  }
  game.tick = match.sim.tick;
  const spectating = match.spectating;
  game.spectating = spectating?.id ?? -1;
  game.tier = match.tier;
  game.drawCalls = renderer.info.render.calls;
  game.loot = match.loot;
  const { player, storm } = match.sim;
  game.hp = Math.ceil(player.hp);
  game.storm = { enabled: storm.enabled, phase: storm.phase, stage: storm.stage, timeLeft: storm.timeLeft, x: storm.x, y: storm.y, radius: storm.radius };
  game.battle = {
    move: player.move,
    types: player.types,
    kos: player.kos,
    cuts: player.cuts,
    cooldown: player.attackCooldown,
    shots: match.sim.shots.length,
    marks: match.battle.marks.marks.length,
    // Your partner: its National Dex number, the species shown, its EXP and how many times it has evolved.
    dex: player.dex,
    partner: match.partners.shownAs(0),
    exp: player.exp,
    stage: player.stage,
    power: player.power,
    // Its special and how full its meter is, 0 to 1.
    special: player.specialMove,
    charge: player.charge,
    // Its Mega Evolution: whether it has one, whether it is ready, and the form once used.
    canMega: player.canMega,
    megaReady: player.megaReady,
    mega: player.mega,
    // Poké Balls on their way or wobbling, and the wild Pokémon a ball would be thrown at now.
    balls: match.sim.balls.length,
    catchable: match.catchable,
  };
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
      catchable: game.battle.catchable,
      wildBars: match.wildBars,
      spectating,
    },
    running ? dt : 0,
  );
  if (game.state === 'match') {
    const tip = tips.next({ player, storm, catchable: game.battle.catchable }, dt);
    if (tip) hud.showTip(tip.html);
  }
  if (game.state === 'match' && match.result) finish();
});

applyViewport();
setState('menu');
menu.showMain();
