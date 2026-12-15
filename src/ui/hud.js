// In-match HUD: the "24 ALIVE" and KO counters, storm timer and elimination feed; the minimap with the
// storm's circles on it; health, your partner's move, the bag and toasts; damage numbers over whoever you
// hit or who hits you; a purple edge to the screen while you stand in the storm and a red flash when you're
// hit; your partner's EXP toward its next evolution, and a banner when it evolves; its Mega Evolution charging,
// the MEGA prompt once it is ready and a cut-in when you use it; its special charging, and a cut-in when you use
// that; which wild Pokémon a Poké Ball would be thrown at and how likely it is to hold, and a banner when one is
// caught; the result screen at the end; the pause menu and the ?debug=1 overlay.
import './hud.css';
import { EVOLVE_SECONDS, MAX_STAGE, MEGA_EXP, MEGA_SECONDS, expToEvolve } from '../gameplay/evolution.js';
import { ITEMS, ITEM_IDS, POTIONS } from '../gameplay/items.js';
import { MOVES, MOVE_INFO } from '../gameplay/moves.js';
import { inStorm, safeCircle } from '../gameplay/storm.js';
import { TYPE_COLOURS } from '../gameplay/types.js';
import { bestBall } from '../gameplay/wild.js';
import { TILE } from '../world/tiles.js';
import { TIP_SECONDS } from './tips.js';

const TILE_COLOURS = {
  [TILE.WATER]: [47, 111, 184],
  [TILE.GRASS]: [92, 168, 64],
  [TILE.PATH]: [217, 192, 138],
  [TILE.TALL_GRASS]: [63, 127, 44],
  [TILE.BUILDING]: [150, 150, 150],
  [TILE.TREE]: [38, 88, 36],
  [TILE.FLOOR]: [150, 150, 150],
};
const TOAST_SECONDS = 2.2;
const FEED_SECONDS = 7;
const FEED_LINES = 4;
/** Seconds between the end of your match and the result screen, to watch it happen. */
const RESULT_DELAY = 1.6;
/** A tip fades out over its last this many seconds. */
const TIP_FADE = 0.4;
/** Seconds the health bar shows it is falling after the last loss. */
const HURT_SECONDS = 0.35;
const ROOF_COLOURS = { red: '#c8463c', blue: '#3f6fc8' };
const MINIMAP_HZ = 15;
const DEBUG_HZ = 4;
/** Seconds a damage number floats for, and the most on screen at once. */
const NUMBER_SECONDS = 0.9;
const MAX_NUMBERS = 24;
/** How high over a trainer's feet a damage number starts, in world units. */
const NUMBER_HEIGHT = 1.5;
/** Units over the top of a wild Pokémon that its health bar sits. */
const WILD_BAR_LIFT = 0.2;
/**
 * Hits on the same trainer within NUMBER_MERGE seconds add up in one number (Razor Leaf's pair, a crowd's
 * volley); a new number near others younger than NUMBER_CROWD stacks NUMBER_STACK pixels above them.
 */
const NUMBER_MERGE = 0.35;
const NUMBER_CROWD = 0.6;
const NUMBER_STACK = 26;
/** Seconds the screen's edge flashes red after a rival's hit. */
const HIT_FLASH = 0.28;
/** Seconds the evolution banner stays after the new form shows, to read who it became. */
const BANNER_AFTER = 1.8;
/** Seconds a cut-in sweeps across the screen: your Mega Evolution's, and your special's. */
export const CUTIN_SECONDS = 1.25;
export const SPECIAL_CUTIN_SECONDS = 0.95;
const DISCLAIMER = 'Unofficial fan game — not affiliated with Nintendo, Game Freak or The Pokémon Company';

function renderBaseMinimap(map) {
  const canvas = document.createElement('canvas');
  canvas.width = map.size;
  canvas.height = map.size;
  const ctx = canvas.getContext('2d');
  const image = ctx.createImageData(map.size, map.size);
  map.tiles.forEach((tile, i) => {
    const [r, g, b] = TILE_COLOURS[tile] ?? [0, 0, 0];
    image.data.set([r, g, b, 255], i * 4);
  });
  ctx.putImageData(image, 0, 0);
  for (const b of map.buildings) {
    ctx.fillStyle = ROOF_COLOURS[b.roof] ?? ROOF_COLOURS.red;
    ctx.fillRect(b.x, b.y, b.w, b.d);
  }
  // A light doorway on the houses you can enter.
  ctx.fillStyle = '#f4efe4';
  for (const room of map.rooms ?? []) ctx.fillRect(Math.floor(room.door.x), room.door.y - 1, 1, 1);
  return canvas;
}

const escape = (text) => String(text).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** What a pickup says: the item's name, or what an X Speed does. */
export function pickupText(item) {
  const info = ITEMS[item];
  if (!info) return '';
  return info.boost ? `${info.name}! Faster for ${info.boost} s` : `Got a ${info.name}!`;
}

/** Seconds as m:ss, rounded up so 0:00 shows only when the time is up. */
export function clockText(seconds) {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** What the storm timer says: { label, time } (time empty when there is none to count), or null with the storm off. */
export function stormText(storm) {
  if (!storm?.enabled) return null;
  if (storm.stage === 'closed') return { label: 'The storm is everywhere', time: '' };
  return { label: storm.stage === 'shrink' ? 'Storm closing' : 'Storm closes in', time: clockText(storm.timeLeft) };
}

/** What a toast says about a notice from the match (see match.js), or '' for none. */
export function noticeText(n) {
  if (n.kind === 'pickup') return pickupText(n.item);
  if (n.kind === 'heal') return `${ITEMS[n.item]?.name ?? 'Potion'}! +${Math.round(n.amount)} HP`;
  if (n.kind === 'storm' && n.stage === 'shrink') return 'The storm is closing in!';
  if (n.kind === 'storm' && n.stage === 'wait') return 'A new safe zone is marked';
  if (n.kind === 'storm' && n.stage === 'closed') return 'The storm covers the island!';
  if (n.kind === 'eliminated' && n.byYou) return `You knocked out ${n.name}!`;
  if (n.kind === 'megaReady') return 'Mega Evolution is ready!';
  if (n.kind === 'specialReady') return `${n.moveName ?? 'Your special'} is ready!`;
  if (n.kind === 'breakOut') return `Oh no! ${n.name ?? 'The Pokémon'} broke free!`;
  if (n.kind === 'wildFaint') return `The wild ${n.name ?? 'Pokémon'} fainted!`;
  if (n.kind === 'ballMiss') return 'Your Poké Ball missed!';
  if (n.kind === 'noCatch' && n.reason === 'noBall') return 'No Poké Balls! Look for them in houses';
  if (n.kind === 'noCatch') return 'No wild Pokémon in reach. Get closer!';
  return '';
}

/** A line of the elimination feed, as HTML, or '' for notices it does not tell of. */
export function feedLine(n) {
  const who = n.you ? '<b>You</b>' : `<b>${escape(n.name)}</b>`;
  const place = `<span class="place">#${n.place}</span>`;
  if (n.kind === 'eliminated' && n.cause === 'battle' && n.byName) {
    const by = n.byYou ? '<b class="you">You</b>' : `<b>${escape(n.byName)}</b>`;
    return `${place} ${by} knocked out ${n.you ? '<b>you</b>' : `<b>${escape(n.name)}</b>`}`;
  }
  if (n.kind === 'eliminated' && n.cause === 'wild') return `${place} A wild <b>${escape(n.wildName ?? 'Pokémon')}</b> knocked out ${n.you ? '<b>you</b>' : `<b>${escape(n.name)}</b>`}`;
  if (n.kind === 'eliminated') return `${place} ${who} ${n.you ? 'were' : 'was'} caught by the storm`;
  if (n.kind === 'winner') return `${who} ${n.you ? 'are' : 'is'} the last one standing!`;
  return '';
}

/** Words that rise over a strike that cuts down a shot, one cut down, or two strikes that meet. */
const WORDS = { cut: 'Cut!', blocked: 'Blocked', clash: 'Clash!', wildFaint: 'Fainted!', ballMiss: 'Missed!', wildAngry: '!' };

/**
 * The evolution banner's words ({ you, name, fromName, toName }), while it evolves and once it has: null for a
 * rival's.
 */
export function evolveText({ you, kind = 'evolve', fromName, toName }) {
  if (!you) return null;
  const from = fromName ?? 'Your partner';
  if (kind === 'mega') {
    return { during: `${from} is reacting to your Key Stone!`, after: toName ? `${from} Mega Evolved into ${toName}!` : `${from} Mega Evolved!` };
  }
  if (!toName) return { during: `${from} is powering up!`, after: `${from} powered up!` };
  return { during: `What? ${from} is evolving!`, after: `${from} evolved into ${toName}!` };
}

/**
 * The EVO meter, from a trainer's { exp, stage, canMega, megaReady, mega }: how full, 0 to 1, the stage, whether it
 * is fully evolved, and where its Mega Evolution is: null (it has none), 'charging', 'ready' or 'done'.
 */
export function evoLevel({ exp = 0, stage = 0, canMega = false, megaReady = false, mega = '' } = {}) {
  if (stage < MAX_STAGE) return { fill: Math.min(1, exp / expToEvolve(stage)), stage, max: false, mega: null };
  const full = { fill: 1, stage: MAX_STAGE, max: true };
  if (mega) return { ...full, mega: 'done' };
  if (megaReady) return { ...full, mega: 'ready' };
  if (canMega) return { ...full, fill: Math.min(1, exp / MEGA_EXP), mega: 'charging' };
  return { ...full, mega: null };
}

/** Seconds the catch banner says "Gotcha!" before your new partner comes out. */
export const CATCH_SECONDS = 1;

/** The catch banner's words ({ fromName, toName }), as the ball clicks and once the new partner is out. */
export function catchText({ fromName, toName }) {
  const free = fromName ? ` ${fromName} is free.` : '';
  return { during: `Gotcha! ${toName ?? 'The Pokémon'} was caught!`, after: `${toName ? `Go, ${toName}!` : 'Your new partner is out!'}${free}` };
}

/** What a hit you dealt says under its number: '' for an ordinary one. */
export function effectText(effect) {
  if (effect === 'super') return 'Super effective!';
  if (effect === 'weak') return 'Not very effective…';
  return '';
}

/** The result screen's words for how your match ended ({ won, place, of, seconds, kos, cause, byName, wildName }). */
export function resultText({ won, place, of, seconds, kos = 0, cause, byName, wildName = null }) {
  const knocked = `${kos} KO${kos === 1 ? '' : 's'}`;
  if (won) return { kicker: 'Last one standing', title: 'WINNER!', detail: `You outlasted ${of - 1} trainers in ${clockText(seconds)} · ${knocked}` };
  const kicker = cause === 'battle' && byName ? `Knocked out by ${byName}` : cause === 'wild' ? `Knocked out by a wild ${wildName ?? 'Pokémon'}` : 'Caught by the storm';
  return { kicker, title: `#${place}`, detail: `of ${of} trainers · ${knocked} · survived ${clockText(seconds)}` };
}

/** The health bar's colour band: Pokémon green, yellow below half, red below a fifth. */
export function healthLevel(hp, max = 100) {
  const f = hp / max;
  return f > 0.5 ? 'high' : f > 0.2 ? 'mid' : 'low';
}

/**
 * @param {HTMLElement} root
 * @param {object} options
 * @param {HTMLElement | null} [options.attackButton] - the touch move button (input.js), labelled with your move
 * @param {HTMLElement | null} [options.megaButton] - the touch Mega button (input.js), shown while Mega is ready
 * @param {HTMLElement | null} [options.specialButton] - the touch special button (input.js), filled as it charges
 * @param {HTMLElement | null} [options.ballButton] - the touch ball button (input.js), greyed out while you hold no ball
 * @param {HTMLElement | null} [options.soundPanel] - the volume sliders (soundPanel.js), shown in the pause menu
 */
export function createHud(root, { debug = false, mobile = false, attackButton = null, megaButton = null, specialButton = null, ballButton = null, soundPanel = null, onPause, onResume, onQuit, onPlayAgain, onSpectate }) {
  const el = document.createElement('div');
  el.className = 'hud';
  el.hidden = true;
  el.innerHTML = `
    <div class="hud-vignette" aria-hidden="true"></div>
    <div class="hud-flash" aria-hidden="true"></div>
    <div class="hud-wild-bars" aria-hidden="true"></div>
    <div class="hud-numbers" aria-hidden="true"></div>
    <div class="hud-corner">
      <div class="hud-counts">
        <div class="hud-alive" data-testid="alive-counter"><span class="hud-alive-count">24</span> ALIVE</div>
        <div class="hud-kos" data-testid="kos"><span class="hud-kos-count">0</span> KO</div>
      </div>
      <div class="hud-storm" data-testid="storm-timer" hidden><i aria-hidden="true"></i><span class="hud-storm-label"></span> <b class="hud-storm-time"></b></div>
      <ol class="hud-feed" aria-label="Eliminations" aria-live="polite"></ol>
    </div>
    <canvas class="hud-minimap" aria-label="Minimap"></canvas>
    <div class="hud-toast" role="status" aria-live="polite" hidden></div>
    <div class="hud-tip" data-testid="tip" role="status" aria-live="polite" hidden><span class="hud-tip-tag">TIP</span><p class="hud-tip-text"></p></div>
    <div class="hud-cutin" data-testid="cutin" aria-hidden="true" hidden>
      <div class="hud-cutin-band">
        <img class="hud-cutin-portrait" alt="">
        <p class="hud-cutin-words"><small class="hud-cutin-kicker"></small><b class="hud-cutin-title"></b></p>
      </div>
    </div>
    <div class="hud-evolve" data-testid="evolve-banner" role="status" aria-live="polite" hidden>
      <img class="hud-evolve-from" alt="">
      <span class="hud-evolve-arrow" aria-hidden="true"></span>
      <span class="hud-evolve-to"><img alt=""></span>
      <p class="hud-evolve-text"></p>
    </div>
    <div class="hud-dock">
      <p class="hud-catch" data-testid="catch-prompt" hidden><kbd>${mobile ? 'BALL' : 'E'}</kbd> Throw <b class="hud-catch-ball"></b> at <b class="hud-catch-name"></b><span class="hud-catch-chance"></span></p>
      <div class="hud-bag" data-testid="bag" aria-label="Bag" hidden></div>
      <div class="hud-dock-row">
        <div class="hud-health" data-testid="health" data-level="high">
          <span class="hud-health-tag">HP</span>
          <span class="hud-health-bar"><i></i></span>
          <span class="hud-health-value">100</span>
          <span class="hud-health-hint" hidden></span>
          <span class="hud-evo-tag">EVO</span>
          <span class="hud-evo-bar" data-testid="evo"><i></i></span>
          <span class="hud-evo-pips" aria-hidden="true"><b></b><b></b></span>
        </div>
        <div class="hud-move" data-testid="move" ${mobile ? 'hidden' : ''}>
          <img class="hud-move-portrait" alt="" hidden>
          <span class="hud-move-type"></span>
          <span class="hud-move-name"></span>
          <span class="hud-move-keys"><kbd>J</kbd> or click</span>
          <i class="hud-move-cooldown" aria-hidden="true"></i>
        </div>
        <div class="hud-special" data-testid="special" ${mobile ? 'hidden' : ''}>
          <span class="hud-special-tag">SPECIAL</span>
          <span class="hud-special-name"></span>
          <span class="hud-special-bar"><i></i></span>
          <span class="hud-move-keys"><kbd>K</kbd> or right-click</span>
        </div>
        <div class="hud-mega" data-testid="mega-prompt" hidden><kbd>R</kbd> MEGA EVOLVE</div>
      </div>
    </div>
    <div class="hud-spectate" data-testid="spectate" hidden>
      <button class="hud-spectate-step" type="button" data-action="watch-prev" aria-label="Watch the trainer before">‹</button>
      <img class="hud-spectate-portrait" alt="" hidden>
      <p class="hud-spectate-who" aria-live="polite">
        <small class="hud-spectate-kicker">Spectating</small>
        <b class="hud-spectate-name"></b>
        <span class="hud-spectate-detail"></span>
      </p>
      <button class="hud-spectate-step" type="button" data-action="watch-next" aria-label="Watch the next trainer">›</button>
      <button class="btn hud-spectate-results" type="button" data-action="results">Results${mobile ? '' : ' <kbd>Esc</kbd>'}</button>
    </div>
    <button class="hud-pause-button" type="button" aria-label="Pause" ${mobile ? '' : 'hidden'}>II</button>
    <pre class="hud-debug" ${debug ? '' : 'hidden'}></pre>
    <div class="pause-menu" role="dialog" aria-modal="true" aria-label="Paused" hidden>
      <div class="pause-panel">
        <h2>Paused</h2>
        <button class="btn primary" type="button" data-action="resume">Resume</button>
        <button class="btn" type="button" data-action="quit">Quit to menu</button>
        <p class="hint">${mobile ? '' : 'Press Esc to resume'}</p>
        <p class="pause-credit" hidden></p>
        <p class="notice">${DISCLAIMER}</p>
      </div>
    </div>
    <div class="hud-result" role="dialog" aria-modal="true" aria-label="Match over" data-testid="result" hidden>
      <div class="result-panel">
        <p class="result-kicker"></p>
        <h2 class="result-title"></h2>
        <p class="result-detail"></p>
        <div class="result-actions">
          <button class="btn primary" type="button" data-action="again">Play again</button>
          <button class="btn" type="button" data-action="watch" hidden>Spectate</button>
          <button class="btn" type="button" data-action="menu">Main menu</button>
        </div>
        <p class="notice">${DISCLAIMER}</p>
      </div>
    </div>`;
  root.append(el);

  const $ = (selector) => el.querySelector(selector);
  const aliveCount = $('.hud-alive-count');
  const minimap = $('.hud-minimap');
  const mctx = minimap.getContext('2d');
  const debugEl = $('.hud-debug');
  const pauseMenu = $('.pause-menu');
  const bagEl = $('.hud-bag');
  const toastEl = $('.hud-toast');
  const stormEl = $('.hud-storm');
  const stormLabel = $('.hud-storm-label');
  const stormTime = $('.hud-storm-time');
  const feedEl = $('.hud-feed');
  const healthEl = $('.hud-health');
  const healthFill = $('.hud-health-bar i');
  const healthValue = $('.hud-health-value');
  const healthHint = $('.hud-health-hint');
  const vignette = $('.hud-vignette');
  const flash = $('.hud-flash');
  const numbersEl = $('.hud-numbers');
  const wildBarsEl = $('.hud-wild-bars');
  const kosCount = $('.hud-kos-count');
  const kosEl = $('.hud-kos');
  const moveEl = $('.hud-move');
  const moveType = $('.hud-move-type');
  const moveName = $('.hud-move-name');
  const moveCooldown = $('.hud-move-cooldown');
  const movePortrait = $('.hud-move-portrait');
  const pauseCredit = $('.pause-credit');
  if (soundPanel) $('.pause-panel .hint').before(soundPanel);
  const evoBar = $('.hud-evo-bar');
  const evoTag = $('.hud-evo-tag');
  const megaPrompt = $('.hud-mega');
  const catchPrompt = $('.hud-catch');
  const catchBall = $('.hud-catch-ball');
  const catchName = $('.hud-catch-name');
  const catchChance = $('.hud-catch-chance');
  const cutin = $('.hud-cutin');
  const cutinPortrait = $('.hud-cutin-portrait');
  const cutinKicker = $('.hud-cutin-kicker');
  const cutinTitle = $('.hud-cutin-title');
  const specialEl = $('.hud-special');
  const specialName = $('.hud-special-name');
  const specialFill = $('.hud-special-bar i');
  const specialButtonName = specialButton?.querySelector('.special-name');
  const evoFill = $('.hud-evo-bar i');
  const evoPips = [...el.querySelectorAll('.hud-evo-pips b')];
  const banner = $('.hud-evolve');
  const bannerFrom = $('.hud-evolve-from');
  const bannerTo = $('.hud-evolve-to img');
  const bannerText = $('.hud-evolve-text');
  for (const img of [bannerFrom, bannerTo, cutinPortrait]) {
    img.crossOrigin = 'anonymous';
    img.addEventListener('error', () => img.classList.add('missing'));
    img.addEventListener('load', () => img.classList.remove('missing'));
  }
  movePortrait.addEventListener('error', () => (movePortrait.hidden = true));
  const attackName = attackButton?.querySelector('.attack-name');
  const attackCooldown = attackButton?.querySelector('.attack-cooldown');
  const resultEl = $('.hud-result');
  const pauseButton = $('.hud-pause-button');
  pauseButton.addEventListener('click', () => onPause?.());
  $('[data-action="resume"]').addEventListener('click', () => onResume?.());
  $('[data-action="quit"]').addEventListener('click', () => onQuit?.());
  $('[data-action="again"]').addEventListener('click', () => onPlayAgain?.());
  $('[data-action="menu"]').addEventListener('click', () => onQuit?.());
  const tipEl = $('.hud-tip');
  const tipText = $('.hud-tip-text');
  const spectateEl = $('.hud-spectate');
  const watchButton = $('[data-action="watch"]');
  const watchSteps = [...el.querySelectorAll('.hud-spectate-step')];
  const watchKicker = $('.hud-spectate-kicker');
  const watchName = $('.hud-spectate-name');
  const watchDetail = $('.hud-spectate-detail');
  const watchPortrait = $('.hud-spectate-portrait');
  watchPortrait.crossOrigin = 'anonymous';
  watchPortrait.addEventListener('error', () => (watchPortrait.hidden = true));
  watchButton.addEventListener('click', () => setWatching(true));
  $('[data-action="results"]').addEventListener('click', () => setWatching(false));
  $('[data-action="watch-prev"]').addEventListener('click', () => onSpectate?.(-1));
  $('[data-action="watch-next"]').addEventListener('click', () => onSpectate?.(1));

  let base = null;
  let rooms = [];
  let lastAlive = -1;
  let lastBag = '';
  let lastHealth = '';
  let lastHp = 0;
  let hurtTime = 0;
  let lastStorm = '';
  let toastTime = 0;
  let minimapClock = 0;
  let debugClock = 0;
  let feed = []; // { li, time }
  let result = null; // { won, place, of, seconds } while it waits to show
  let resultDelay = 0;
  /** Seconds left of the tip showing. */
  let tipTime = 0;
  /** Whether the result screen has made way for the spectate bar, and what the bar last showed. */
  let watching = false;
  let lastWatch = '';
  let lastWatchPartner = '';
  let lastKos = -1;
  let lastMove = '';
  let lastCooldown = -1;
  let flashTime = 0;
  let lastEvo = '';
  /** The evolution banner while it shows: { time, seconds, text, to, revealed }. */
  let evolving = null;
  /** Seconds left of the cut-in, while it shows. */
  let cutinTime = 0;
  let lastSpecial = '';
  let lastCatch = '';
  /** Your partner as the HUD last heard of it: { name, portraitUrl, credit }, or null. */
  let partnerInfo = null;
  /** What the HUD knows of a species by id: { name, portraitUrl, credit }, or null. */
  let about = () => null;
  const numbers = []; // { el, x, y, time, live }
  const wildBars = []; // { el, fill, level }

  function drawStorm(storm, player) {
    if (!storm?.enabled) return;
    const size = minimap.width;
    // Purple over everything outside the circle.
    mctx.fillStyle = 'rgba(118, 58, 214, 0.42)';
    mctx.beginPath();
    mctx.rect(0, 0, size, size);
    if (storm.radius > 0) mctx.arc(storm.x, storm.y, storm.radius, 0, Math.PI * 2, true);
    mctx.fill('evenodd');
    if (storm.radius > 0) {
      mctx.strokeStyle = '#d9bcff';
      mctx.lineWidth = 1.5;
      mctx.beginPath();
      mctx.arc(storm.x, storm.y, storm.radius, 0, Math.PI * 2);
      mctx.stroke();
    }
    // The circle it closes to next, dashed, and a line from you to the nearest edge of it when you are outside.
    const safe = safeCircle(storm);
    mctx.setLineDash([4, 3]);
    mctx.strokeStyle = '#ffffff';
    mctx.lineWidth = 1.6;
    if (storm.next && storm.next.radius > 0) {
      mctx.beginPath();
      mctx.arc(storm.next.x, storm.next.y, storm.next.radius, 0, Math.PI * 2);
      mctx.stroke();
    }
    if (player?.alive) {
      const dx = player.x - safe.x;
      const dy = player.y - safe.y;
      const d = Math.hypot(dx, dy);
      if (d > safe.radius && d > 0) {
        mctx.strokeStyle = '#ffd21f';
        mctx.lineWidth = 1.5;
        mctx.beginPath();
        mctx.moveTo(player.x, player.y);
        mctx.lineTo(safe.x + (dx / d) * safe.radius, safe.y + (dy / d) * safe.radius);
        mctx.stroke();
      }
    }
    mctx.setLineDash([]);
  }

  function drawMinimap(state) {
    mctx.drawImage(base, 0, 0);
    drawStorm(state.storm, state.player);
    // Gold at the doorway of each house that still holds loot.
    if (state.lootByRoom) {
      for (const room of rooms) {
        if (!state.lootByRoom[room.id]?.some((l) => l.takenBy < 0)) continue;
        const x = Math.floor(room.door.x);
        mctx.fillStyle = '#1c1a2a';
        mctx.fillRect(x - 2, room.door.y - 2, 5, 5);
        mctx.fillStyle = '#ffd21f';
        mctx.fillRect(x - 1, room.door.y - 1, 3, 3);
      }
    }
    // The trainers still in, the one you watch once you are out larger and blue.
    const watched = state.spectating?.id ?? -1;
    for (const a of state.actors) {
      if (!a.alive || a.kind === 'player') continue;
      const r = a.id === watched ? 3 : 2;
      mctx.fillStyle = '#1c1a2a';
      mctx.fillRect(Math.round(a.x) - r, Math.round(a.y) - r, r * 2, r * 2);
      mctx.fillStyle = a.id === watched ? '#5fd4ff' : '#ffffff';
      mctx.fillRect(Math.round(a.x) - r + 1, Math.round(a.y) - r + 1, r * 2 - 2, r * 2 - 2);
    }
    const p = state.player;
    if (p?.alive) {
      mctx.fillStyle = '#1c1a2a';
      mctx.fillRect(Math.round(p.x) - 3, Math.round(p.y) - 3, 6, 6);
      mctx.fillStyle = '#ffd21f';
      mctx.fillRect(Math.round(p.x) - 2, Math.round(p.y) - 2, 4, 4);
    }
  }

  /** The bag: a chip per item held, and the X Speed's seconds while it lasts. Redrawn only when it changes. */
  function drawBag(player) {
    const bag = player?.bag ?? {};
    const boost = Math.ceil(player?.boostTime ?? 0);
    const held = ITEM_IDS.filter((id) => bag[id] > 0);
    const key = `${held.map((id) => `${id}:${bag[id]}`).join(',')}|${boost}`;
    if (key === lastBag) return;
    lastBag = key;
    const chips = held.map((id) => {
      const info = ITEMS[id];
      return `<span class="hud-chip" data-item="${id}"><i style="background:${info.colour}"></i>${escape(info.name)} <b>×${bag[id]}</b></span>`;
    });
    if (boost > 0) chips.push(`<span class="hud-chip hud-boost" data-item="xSpeed"><i style="background:${ITEMS.xSpeed.colour}"></i>${escape(ITEMS.xSpeed.name)} <b>${boost} s</b></span>`);
    bagEl.innerHTML = chips.join('');
    bagEl.hidden = !chips.length;
  }

  /** Health, Pokémon style, with how many potions you hold and the key that drinks one. */
  function drawHealth(player, dt) {
    if (!player) return;
    const hp = Math.max(0, player.hp);
    if (hp < lastHp - 1e-6) hurtTime = HURT_SECONDS;
    else hurtTime = Math.max(0, hurtTime - dt);
    lastHp = hp;
    const potions = POTIONS.reduce((n, id) => n + (player.bag[id] ?? 0), 0);
    const shown = Math.ceil(hp);
    const key = `${shown}|${potions}|${hurtTime > 0}`;
    if (key === lastHealth) return;
    lastHealth = key;
    healthFill.style.width = `${hp}%`;
    healthValue.textContent = String(shown);
    healthEl.dataset.level = healthLevel(hp);
    healthEl.classList.toggle('hurt', hurtTime > 0);
    healthHint.hidden = !potions || !player.alive;
    healthHint.innerHTML = mobile ? `Potions <b>×${potions}</b>` : `<kbd>Q</kbd> Potion <b>×${potions}</b>`;
  }

  function drawStormTimer(storm) {
    const text = stormText(storm);
    const key = text ? `${storm.stage}|${text.label}|${text.time}` : '';
    if (key === lastStorm) return;
    lastStorm = key;
    stormEl.hidden = !text;
    if (!text) return;
    stormEl.dataset.stage = storm.stage;
    stormLabel.textContent = text.label;
    stormTime.textContent = text.time;
  }

  function addFeed(html) {
    const li = document.createElement('li');
    li.innerHTML = html;
    feedEl.append(li);
    feed.push({ li, time: FEED_SECONDS });
    while (feed.length > FEED_LINES) feed.shift().li.remove();
  }

  function ageFeed(dt) {
    for (const line of feed) {
      line.time -= dt;
      if (line.time < 1) line.li.classList.add('leaving');
    }
    while (feed.length && feed[0].time <= 0) feed.shift().li.remove();
  }

  /** Your partner's move, its type and how soon it can be used again, in the dock or on the touch button. */
  function drawMove(player) {
    const move = MOVES[player?.move];
    if (!move) return;
    if (player.move !== lastMove) {
      lastMove = player.move;
      const colour = TYPE_COLOURS[move.type];
      moveType.textContent = move.type.toUpperCase();
      moveName.textContent = move.name;
      moveEl.style.setProperty('--type', colour);
      if (attackButton) {
        attackName.textContent = move.name;
        attackButton.style.setProperty('--type', colour);
        attackButton.setAttribute('aria-label', `Use ${move.name}`);
      }
    }
    const left = Math.round((player.attackCooldown / move.cooldown) * 20) / 20;
    if (left === lastCooldown) return;
    lastCooldown = left;
    moveCooldown.style.transform = `scaleX(${left})`;
    moveEl.classList.toggle('ready', left === 0);
    if (attackCooldown) attackCooldown.style.setProperty('--left', String(left));
  }

  /** Your partner's face on the move card and who drew it on the pause screen: { name, portraitUrl, credit }. */
  function setPartner(partner) {
    partnerInfo = partner ?? null;
    movePortrait.hidden = !partner?.portraitUrl;
    if (partner?.portraitUrl) {
      movePortrait.crossOrigin = 'anonymous';
      movePortrait.src = partner.portraitUrl;
      movePortrait.alt = partner.name ?? '';
    }
    moveEl.title = partner?.credit ? `${partner.name}: ${partner.credit}` : '';
    pauseCredit.hidden = !partner?.credit;
    pauseCredit.textContent = partner?.credit ? `Your ${partner.name}: ${partner.credit}.` : '';
  }

  /** The EVO meter under your health: EXP toward the next evolution, and a pip for each one so far. */
  function drawEvo(player) {
    if (!player) return;
    const { fill, stage, max, mega } = evoLevel(player);
    const ready = mega === 'ready' && player.alive;
    const key = `${Math.round(fill * 100)}|${stage}|${player.evolveTime > 0}|${mega}|${ready}`;
    if (key === lastEvo) return;
    lastEvo = key;
    evoFill.style.width = `${fill * 100}%`;
    evoBar.classList.toggle('max', max && !mega);
    evoBar.classList.toggle('ready', !max && fill >= 1);
    evoBar.dataset.mega = mega ?? '';
    evoTag.textContent = mega ? 'MEGA' : 'EVO';
    evoTag.classList.toggle('mega', Boolean(mega));
    healthEl.classList.toggle('evolving', player.evolveTime > 0);
    evoPips.forEach((pip, i) => pip.classList.toggle('on', i < stage));
    // Mega Evolution ready: the prompt by the move card, or the touch button.
    megaPrompt.hidden = mobile || !ready;
    if (megaButton) megaButton.hidden = !ready;
  }

  /**
   * A cut-in sweeps across the screen for `seconds`: `portraitUrl`'s face, with a kicker and a title, in `kind`'s
   * colours ('mega', or 'special' in the type colour `colour`).
   */
  function cutIn({ portraitUrl = '', kicker = '', title = '', kind = 'mega', colour = '', seconds = CUTIN_SECONDS }) {
    cutinPortrait.src = portraitUrl;
    cutinPortrait.hidden = !portraitUrl;
    cutinKicker.textContent = kicker;
    cutinTitle.textContent = title;
    cutin.dataset.kind = kind;
    cutin.style.setProperty('--type', colour || null);
    cutin.style.setProperty('--cutin', `${seconds}s`);
    cutin.hidden = false;
    cutin.classList.remove('show');
    void cutin.offsetWidth;
    cutin.classList.add('show');
    cutinTime = seconds;
  }

  /** Your partner's special: its name, type and how full its meter is, in the dock or on the touch button. */
  function drawSpecial(player) {
    const move = MOVE_INFO[player?.specialMove];
    if (!move) return;
    const fill = Math.round(Math.min(1, player.charge ?? 0) * 40) / 40;
    const ready = fill >= 1 && player.alive;
    const key = `${player.specialMove}|${fill}|${ready}`;
    if (key === lastSpecial) return;
    lastSpecial = key;
    const colour = TYPE_COLOURS[move.type];
    specialName.textContent = move.name;
    specialEl.style.setProperty('--type', colour);
    specialFill.style.width = `${fill * 100}%`;
    specialEl.classList.toggle('ready', ready);
    if (specialButton) {
      specialButtonName.textContent = move.name;
      specialButton.style.setProperty('--type', colour);
      specialButton.style.setProperty('--charge', String(fill));
      specialButton.classList.toggle('ready', ready);
      specialButton.setAttribute('aria-label', `Use ${move.name}`);
    }
  }

  /**
   * Which wild Pokémon a ball would be thrown at (`target` from match.js's catchable: { name, ball, ballName, chance }),
   * by the dock, or on the touch button: always there while you are in, greyed out while you hold no ball.
   */
  function drawCatch(target, player) {
    const holding = player?.alive ? bestBall(player.bag) : null;
    const key = target ? `${target.name}|${target.ball}|${Math.round(target.chance * 100)}` : `-|${holding}|${Boolean(player?.alive)}`;
    if (key === lastCatch) return;
    lastCatch = key;
    const ball = target?.ball ?? holding;
    const colour = ball ? ITEMS[ball].colour : '';
    catchPrompt.hidden = !target;
    if (target) {
      catchBall.textContent = target.ballName;
      catchName.textContent = target.name ?? 'the Pokémon';
      catchChance.textContent = `${Math.round(target.chance * 100)}%`;
      catchPrompt.style.setProperty('--ball', colour);
    }
    if (ballButton) {
      ballButton.hidden = !player?.alive;
      ballButton.classList.toggle('ready', Boolean(target));
      ballButton.classList.toggle('empty', !holding);
      ballButton.style.setProperty('--ball', colour || null);
      ballButton.setAttribute('aria-label', target ? `Throw a ${target.ballName} at ${target.name ?? 'the Pokémon'}` : holding ? 'Throw a Poké Ball' : 'Throw a Poké Ball (you have none)');
    }
  }

  /** You caught a wild Pokémon: the banner comes in, from your old partner to it, and turns as it comes out. */
  function showCatch(n) {
    const text = catchText(n);
    const from = about(n.from);
    const to = n.to ? about(n.to) : null;
    bannerFrom.src = from?.portraitUrl ?? '';
    bannerFrom.alt = n.fromName ?? '';
    bannerTo.src = to?.portraitUrl ?? '';
    bannerTo.alt = n.toName ?? '';
    banner.dataset.kind = 'catch';
    banner.dataset.phase = 'during';
    bannerText.textContent = text.during;
    banner.hidden = false;
    banner.classList.remove('show', 'leaving');
    void banner.offsetWidth;
    banner.classList.add('show');
    evolving = { time: 0, seconds: CATCH_SECONDS, text, to, revealed: false };
  }

  /** Your partner evolves: the banner comes in, and turns to its new form once that shows. */
  function showEvolution(n) {
    const text = evolveText(n);
    if (!text) return;
    const from = about(n.from);
    const to = n.to ? about(n.to) : null;
    bannerFrom.src = from?.portraitUrl ?? '';
    bannerFrom.alt = n.fromName ?? '';
    bannerTo.src = to?.portraitUrl ?? '';
    bannerTo.alt = n.toName ?? '';
    const mega = n.kind === 'mega';
    banner.dataset.kind = mega ? 'mega' : n.to ? 'evolve' : 'power';
    banner.dataset.phase = 'during';
    bannerText.textContent = text.during;
    banner.hidden = false;
    banner.classList.remove('show', 'leaving');
    void banner.offsetWidth;
    banner.classList.add('show');
    const seconds = mega ? MEGA_SECONDS : EVOLVE_SECONDS;
    evolving = { time: 0, seconds, text, to, revealed: false };
    // Your Mega Evolution: its face sweeps across the screen first.
    if (mega) {
      cutIn({
        portraitUrl: to?.portraitUrl ?? from?.portraitUrl ?? '',
        kicker: 'MEGA EVOLUTION',
        title: n.toName ?? (n.fromName ? `Mega ${n.fromName}` : 'Mega Evolution'),
        kind: 'mega',
      });
    }
  }

  function ageCutin(dt) {
    if (cutinTime <= 0) return;
    cutinTime -= dt;
    if (cutinTime <= 0) cutin.hidden = true;
  }

  function ageBanner(dt) {
    if (!evolving) return;
    evolving.time += dt;
    if (!evolving.revealed && evolving.time >= evolving.seconds) {
      evolving.revealed = true;
      banner.dataset.phase = 'after';
      bannerText.textContent = evolving.text.after;
      if (evolving.to) setPartner(evolving.to);
    }
    const until = evolving.seconds + BANNER_AFTER;
    banner.classList.toggle('leaving', evolving.time >= until - 0.3);
    if (evolving.time >= until) {
      evolving = null;
      banner.hidden = true;
    }
  }

  function drawNumber(number, kind, text, label) {
    number.el.className = `hud-number ${kind}`;
    number.el.innerHTML = `${escape(text)}${label ? `<small>${escape(label)}</small>` : ''}`;
    number.el.hidden = false;
  }

  /**
   * A number over sim point (x, y) that floats up and fades: damage, or a word such as "Dodge!". Damage
   * with a `key` (who was hit, and whether you dealt it) adds to a young number with the same key.
   */
  function addNumber(text, x, y, kind, label = '', key = null, value = 0) {
    if (key !== null) {
      const same = numbers.find((n) => n.live && n.key === key && n.time < NUMBER_MERGE);
      if (same) {
        same.value += value;
        same.time = 0;
        drawNumber(same, kind, String(same.value), label);
        return;
      }
    }
    let lift = 0;
    for (const n of numbers) {
      if (n.live && n.time < NUMBER_CROWD && Math.hypot(n.x - x, n.y - y) < 1.2) lift = Math.max(lift, n.lift + 1);
    }
    let number = numbers.find((n) => !n.live);
    if (!number) {
      if (numbers.length >= MAX_NUMBERS) number = numbers.reduce((a, b) => (a.time > b.time ? a : b));
      else {
        number = { el: document.createElement('span') };
        numbersEl.append(number.el);
        numbers.push(number);
      }
    }
    Object.assign(number, { x, y, time: 0, live: true, key, value, lift: Math.min(lift, 3), drift: (Math.random() - 0.5) * 24 });
    drawNumber(number, kind, text, label);
  }

  function moveNumbers(project, dt) {
    for (const n of numbers) {
      if (!n.live) continue;
      n.time += dt;
      const at = project?.(n.x, n.y, NUMBER_HEIGHT);
      if (n.time >= NUMBER_SECONDS || !at) {
        n.live = false;
        n.el.hidden = true;
        continue;
      }
      const t = n.time / NUMBER_SECONDS;
      const rise = 46 * (1 - (1 - t) * (1 - t));
      const pop = t < 0.12 ? 0.6 + (t / 0.12) * 0.55 : 1.15 - Math.min(1, (t - 0.12) / 0.2) * 0.15;
      const y = at.y - rise - n.lift * NUMBER_STACK;
      n.el.style.transform = `translate(${at.x + n.drift * t}px, ${y}px) translate(-50%, -50%) scale(${pop})`;
      n.el.style.opacity = String(t > 0.7 ? 1 - (t - 0.7) / 0.3 : 1);
    }
  }

  /**
   * Health bars over the hurt wild Pokémon near you (`bars` from match.js's wildBars: { x, y, height, health,
   * angry }), put on screen by `project`; one fighting you is outlined in red.
   */
  function drawWildBars(bars, project) {
    let used = 0;
    for (const bar of bars ?? []) {
      const at = project?.(bar.x, bar.y, bar.height + WILD_BAR_LIFT);
      if (!at) continue;
      let view = wildBars[used];
      if (!view) {
        const el = document.createElement('span');
        el.className = 'hud-wild-bar';
        el.innerHTML = '<i></i>';
        wildBarsEl.append(el);
        view = wildBars[used] = { el, fill: el.firstChild, level: '', width: -1, angry: false };
      }
      used++;
      view.el.hidden = false;
      view.el.style.transform = `translate(${at.x}px, ${at.y}px) translate(-50%, -100%)`;
      const width = Math.round(bar.health * 100);
      if (width !== view.width) {
        view.width = width;
        view.fill.style.width = `${width}%`;
      }
      const level = bar.health > 0.5 ? 'high' : bar.health > 0.2 ? 'mid' : 'low';
      if (level !== view.level) view.el.dataset.level = view.level = level;
      if (Boolean(bar.angry) !== view.angry) view.el.classList.toggle('angry', (view.angry = Boolean(bar.angry)));
    }
    for (let i = used; i < wildBars.length; i++) wildBars[i].el.hidden = true;
  }

  function toast(text) {
    toastEl.textContent = text;
    toastEl.hidden = false;
    // Restart the pop-in animation.
    toastEl.classList.remove('show');
    void toastEl.offsetWidth;
    toastEl.classList.add('show');
    toastTime = TOAST_SECONDS;
  }

  /** Out of the match: the result screen (false) or the match behind it, following a trainer still in (true). */
  function setWatching(on) {
    watching = on;
    el.classList.toggle('spectating', on);
    spectateEl.hidden = !on;
    resultEl.hidden = on;
    lastWatch = '';
    if (on) spectateEl.querySelector('[data-action="watch-next"]').focus({ preventScroll: true });
    else $('[data-action="again"]').focus();
  }

  /**
   * The spectate bar: the trainer followed (match.js's `spectating`: { id, name, hp, kos, partner, left, won }), their
   * partner's face, and the buttons to step through those left. The result screen offers it once there is someone.
   */
  function drawSpectate(spec) {
    watchButton.hidden = !spec || spec.left < 1;
    if (!watching) return;
    if (!spec) return setWatching(false);
    const key = `${spec.id}|${spec.hp}|${spec.kos}|${spec.left}|${spec.won}|${spec.partner}`;
    if (key === lastWatch) return;
    lastWatch = key;
    watchKicker.textContent = spec.won ? 'Winner' : spec.id < 0 ? 'Out' : 'Spectating';
    watchName.textContent = spec.id < 0 ? 'Finding a trainer…' : spec.name;
    const kos = `${spec.kos} KO`;
    watchDetail.textContent = spec.id < 0 ? `${spec.left} left` : spec.won ? `${spec.hp} HP · ${kos}` : `${spec.hp} HP · ${kos} · ${spec.left} left`;
    spectateEl.dataset.won = String(spec.won);
    for (const b of watchSteps) b.hidden = spec.left < 2;
    const partner = spec.partner ?? '';
    if (partner !== lastWatchPartner) {
      lastWatchPartner = partner;
      const url = partner ? about(partner)?.portraitUrl : '';
      watchPortrait.hidden = !url;
      if (url) watchPortrait.src = url;
    }
  }

  function revealResult() {
    const text = resultText(result);
    resultEl.dataset.won = String(result.won);
    result = null;
    $('.result-kicker').textContent = text.kicker;
    $('.result-title').textContent = text.title;
    $('.result-detail').textContent = text.detail;
    resultEl.hidden = false;
    pauseButton.hidden = true;
    $('[data-action="again"]').focus();
  }

  return {
    /**
     * Shows the HUD for a new match on `map`. `partner` ({ name, portraitUrl, credit }), where the look has
     * portraits, puts your partner's face on the move card and who drew it on the pause screen;
     * `aboutSpecies(id)` gives the same for the species it may evolve into.
     */
    start(map, partner = null, aboutSpecies = null) {
      about = aboutSpecies ?? (() => null);
      setPartner(partner);
      base = renderBaseMinimap(map);
      rooms = map.rooms ?? [];
      minimap.width = map.size;
      minimap.height = map.size;
      lastAlive = -1;
      lastBag = null;
      lastHealth = '';
      lastHp = 100;
      hurtTime = 0;
      lastStorm = null;
      toastTime = 0;
      toastEl.hidden = true;
      feed = [];
      feedEl.replaceChildren();
      result = null;
      resultEl.hidden = true;
      tipTime = 0;
      tipEl.hidden = true;
      watching = false;
      el.classList.remove('spectating');
      spectateEl.hidden = true;
      watchButton.hidden = true;
      lastWatch = '';
      lastWatchPartner = '';
      pauseButton.hidden = !mobile;
      vignette.classList.remove('on');
      flash.classList.remove('on');
      flashTime = 0;
      lastKos = -1;
      lastMove = '';
      lastCooldown = -1;
      lastEvo = '';
      evolving = null;
      banner.hidden = true;
      cutinTime = 0;
      cutin.hidden = true;
      lastSpecial = '';
      lastCatch = '';
      catchPrompt.hidden = true;
      if (ballButton) ballButton.hidden = true;
      megaPrompt.hidden = true;
      if (megaButton) megaButton.hidden = true;
      for (const n of numbers) {
        n.live = false;
        n.el.hidden = true;
      }
      drawWildBars(null);
      drawBag(null);
      el.hidden = false;
    },
    hide() {
      el.hidden = true;
      pauseMenu.hidden = true;
      resultEl.hidden = true;
      spectateEl.hidden = true;
    },
    /** Shows a tip (tips.js; HTML of our own) under the minimap for `seconds`. */
    showTip(html, seconds = TIP_SECONDS) {
      tipText.innerHTML = html;
      tipEl.classList.remove('leaving');
      tipEl.hidden = false;
      tipTime = seconds;
    },
    /** Whether you are out and watching the match rather than the result screen. */
    get watching() {
      return watching;
    },
    /** Out of the match: shows the match behind the result screen, following a trainer still in (true), or back. */
    setWatching(on) {
      if (on ? watchButton.hidden || resultEl.hidden : !watching) return;
      setWatching(on);
    },
    showPause(on) {
      pauseMenu.hidden = !on;
      if (on) soundPanel?.dispatchEvent(new Event('refresh'));
      if (on) pauseMenu.querySelector('[data-action="resume"]').focus();
    },
    /** Shows the result screen ({ won, place, of, seconds }) once the end has had a moment to play out. */
    showResult(outcome) {
      result = outcome;
      resultDelay = RESULT_DELAY;
    },
    /**
     * state: { actors, alive, storm, fps, drawCalls, seed, tier, tick, report, player, lootByRoom, notices,
     * project, catchable, wildBars, spectating }, where project(x, y, height) puts a sim point on screen, catchable is
     * what a ball would be thrown at, wildBars the health of the hurt wild Pokémon near you and spectating the
     * trainer followed once you are out (match.js).
     */
    update(state, dt) {
      if (state.alive !== lastAlive) {
        lastAlive = state.alive;
        aliveCount.textContent = String(state.alive);
      }
      const p = state.player;
      if (p && p.kos !== lastKos) {
        lastKos = p.kos;
        kosCount.textContent = String(p.kos);
        kosEl.classList.toggle('some', p.kos > 0);
      }
      drawBag(p);
      drawHealth(p, dt);
      drawEvo(p);
      drawMove(p);
      drawSpecial(p);
      drawCatch(state.catchable ?? null, p);
      drawWildBars(state.wildBars, state.project);
      drawSpectate(state.spectating ?? null);
      drawStormTimer(state.storm);
      vignette.classList.toggle('on', Boolean(p?.alive && inStorm(state.storm, p.x, p.y)));
      let text = '';
      for (const n of state.notices ?? []) {
        text = noticeText(n) || text;
        const line = feedLine(n);
        if (line) addFeed(line);
        if (n.kind === 'hit') {
          const kind = `${n.dealt ? 'dealt' : 'taken'} ${n.effect}`;
          const key = `${n.dealt ? 'dealt' : 'taken'}:${n.target ?? -1}`;
          addNumber(String(n.damage), n.x, n.y, kind, n.dealt ? effectText(n.effect) : '', key, n.damage);
          if (!n.dealt) flashTime = HIT_FLASH;
        } else if (n.kind === 'dodge') addNumber('Dodge!', n.x, n.y, 'dodge');
        else if (n.kind in WORDS) addNumber(WORDS[n.kind], n.x, n.y, n.kind);
        else if (n.kind === 'evolve' || n.kind === 'mega') {
          // Yours gets the banner (and a Mega, the cut-in); a rival's nearby, words over them.
          const heal = n.heal > 0 ? `+${Math.round(n.heal)} HP` : '';
          if (n.you) showEvolution(n);
          else if (n.kind === 'mega') addNumber('Mega Evolved!', n.x, n.y, 'mega', heal);
          else addNumber(n.to ? 'Evolved!' : 'Powered up!', n.x, n.y, 'evolve', heal);
        } else if (n.kind === 'special') {
          // Yours sweeps a cut-in across the screen; a rival's nearby, its name over them.
          if (n.you) {
            cutIn({
              portraitUrl: partnerInfo?.portraitUrl ?? '',
              kicker: (partnerInfo?.name ?? 'Your partner').toUpperCase(),
              title: `${n.moveName}!`,
              kind: 'special',
              colour: TYPE_COLOURS[n.moveType] ?? '',
              seconds: SPECIAL_CUTIN_SECONDS,
            });
          } else addNumber(`${n.moveName}!`, n.x, n.y, 'special');
        } else if (n.kind === 'caught') {
          // Yours gets the banner; a rival's nearby, words over the ball.
          if (n.you) showCatch(n);
          else addNumber('Caught!', n.x, n.y, 'catch', n.toName ?? '');
        } else if (n.kind === 'breakOut') addNumber('Broke free!', n.x, n.y, 'escape');
      }
      ageBanner(dt);
      ageCutin(dt);
      if (text) toast(text);
      flashTime = Math.max(0, flashTime - dt);
      flash.classList.toggle('on', flashTime > 0);
      moveNumbers(state.project, dt);
      if (toastTime > 0) {
        toastTime -= dt;
        if (toastTime <= 0) toastEl.hidden = true;
      }
      ageFeed(dt);
      if (tipTime > 0) {
        tipTime -= dt;
        // Gone with you, or faded out at the end.
        if (tipTime <= 0 || !p?.alive) {
          tipTime = 0;
          tipEl.hidden = true;
        } else if (tipTime < TIP_FADE) tipEl.classList.add('leaving');
      }
      if (result) {
        resultDelay -= dt;
        if (resultDelay <= 0) revealResult();
      }
      minimapClock += dt;
      if (base && (minimapClock >= 1 / MINIMAP_HZ || dt === 0)) {
        minimapClock = 0;
        drawMinimap(state);
      }
      debugClock += dt;
      if (debug && debugClock >= 1 / DEBUG_HZ) {
        debugClock = 0;
        const r = state.report;
        const s = state.storm;
        debugEl.textContent = [
          `FPS ${state.fps}  calls ${state.drawCalls}`,
          `seed ${state.seed}  tier ${state.tier}`,
          `tick ${state.tick}  hp ${Math.ceil(p?.hp ?? 0)}  kos ${p?.kos ?? 0}  move ${p?.move ?? '-'}  special ${Math.floor((p?.charge ?? 0) * 100)}%  evo ${p?.stage ?? 0}:${Math.floor(p?.exp ?? 0)}${p?.mega ? ` ${p.mega}` : p?.megaReady ? ' mega ready' : ''}`,
          s?.enabled ? `storm ${s.phase} ${s.stage} ${s.timeLeft.toFixed(1)} s  r ${s.radius.toFixed(1)}` : 'storm off',
          `assets ${r?.manifest ?? '-'}  loaded ${r?.loaded ?? 0}  fallbacks ${r?.fallbacks.length ?? 0}`,
        ].join('\n');
      }
    },
  };
}
