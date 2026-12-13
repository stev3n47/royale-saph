// In-match HUD: the "24 ALIVE" counter, storm timer and elimination feed; the minimap with the storm's
// circles on it; health, the bag and toasts; a purple edge to the screen while you stand in the storm; the
// result screen at the end; the pause menu and the ?debug=1 overlay.
import './hud.css';
import { ITEMS, ITEM_IDS, POTIONS } from '../gameplay/items.js';
import { inStorm, safeCircle } from '../gameplay/storm.js';
import { TILE } from '../world/tiles.js';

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
/** Seconds the health bar shows it is falling after the last loss. */
const HURT_SECONDS = 0.35;
const ROOF_COLOURS = { red: '#c8463c', blue: '#3f6fc8' };
const MINIMAP_HZ = 15;
const DEBUG_HZ = 4;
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
  return '';
}

/** A line of the elimination feed, as HTML, or '' for notices it does not tell of. */
export function feedLine(n) {
  const who = n.you ? '<b>You</b>' : `<b>${escape(n.name)}</b>`;
  if (n.kind === 'eliminated') return `<span class="place">#${n.place}</span> ${who} ${n.you ? 'were' : 'was'} caught by the storm`;
  if (n.kind === 'winner') return `${who} ${n.you ? 'are' : 'is'} the last one standing!`;
  return '';
}

/** The health bar's colour band: Pokémon green, yellow below half, red below a fifth. */
export function healthLevel(hp, max = 100) {
  const f = hp / max;
  return f > 0.5 ? 'high' : f > 0.2 ? 'mid' : 'low';
}

export function createHud(root, { debug = false, mobile = false, onPause, onResume, onQuit, onPlayAgain }) {
  const el = document.createElement('div');
  el.className = 'hud';
  el.hidden = true;
  el.innerHTML = `
    <div class="hud-vignette" aria-hidden="true"></div>
    <div class="hud-corner">
      <div class="hud-alive" data-testid="alive-counter"><span class="hud-alive-count">24</span> ALIVE</div>
      <div class="hud-storm" data-testid="storm-timer" hidden><i aria-hidden="true"></i><span class="hud-storm-label"></span> <b class="hud-storm-time"></b></div>
      <ol class="hud-feed" aria-label="Eliminations" aria-live="polite"></ol>
    </div>
    <canvas class="hud-minimap" aria-label="Minimap"></canvas>
    <div class="hud-toast" role="status" aria-live="polite" hidden></div>
    <div class="hud-dock">
      <div class="hud-bag" data-testid="bag" aria-label="Bag" hidden></div>
      <div class="hud-health" data-testid="health" data-level="high">
        <span class="hud-health-tag">HP</span>
        <span class="hud-health-bar"><i></i></span>
        <span class="hud-health-value">100</span>
        <span class="hud-health-hint" hidden></span>
      </div>
    </div>
    <button class="hud-pause-button" type="button" aria-label="Pause" ${mobile ? '' : 'hidden'}>II</button>
    <pre class="hud-debug" ${debug ? '' : 'hidden'}></pre>
    <div class="pause-menu" role="dialog" aria-modal="true" aria-label="Paused" hidden>
      <div class="pause-panel">
        <h2>Paused</h2>
        <button class="btn primary" type="button" data-action="resume">Resume</button>
        <button class="btn" type="button" data-action="quit">Quit to menu</button>
        <p class="hint">${mobile ? '' : 'Press Esc to resume'}</p>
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
  const resultEl = $('.hud-result');
  const pauseButton = $('.hud-pause-button');
  pauseButton.addEventListener('click', () => onPause?.());
  $('[data-action="resume"]').addEventListener('click', () => onResume?.());
  $('[data-action="quit"]').addEventListener('click', () => onQuit?.());
  $('[data-action="again"]').addEventListener('click', () => onPlayAgain?.());
  $('[data-action="menu"]').addEventListener('click', () => onQuit?.());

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
    for (const a of state.actors) {
      if (!a.alive || a.kind === 'player') continue;
      mctx.fillStyle = '#1c1a2a';
      mctx.fillRect(Math.round(a.x) - 2, Math.round(a.y) - 2, 4, 4);
      mctx.fillStyle = '#ffffff';
      mctx.fillRect(Math.round(a.x) - 1, Math.round(a.y) - 1, 2, 2);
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

  function toast(text) {
    toastEl.textContent = text;
    toastEl.hidden = false;
    // Restart the pop-in animation.
    toastEl.classList.remove('show');
    void toastEl.offsetWidth;
    toastEl.classList.add('show');
    toastTime = TOAST_SECONDS;
  }

  function revealResult() {
    const { won, place, of, seconds } = result;
    result = null;
    resultEl.dataset.won = String(won);
    $('.result-kicker').textContent = won ? 'Last one standing' : 'Caught by the storm';
    $('.result-title').textContent = won ? 'WINNER!' : `#${place}`;
    $('.result-detail').textContent = won ? `You outlasted ${of - 1} trainers in ${clockText(seconds)}` : `of ${of} trainers · survived ${clockText(seconds)}`;
    resultEl.hidden = false;
    pauseButton.hidden = true;
    $('[data-action="again"]').focus();
  }

  return {
    /** Shows the HUD for a new match on `map`. */
    start(map) {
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
      pauseButton.hidden = !mobile;
      vignette.classList.remove('on');
      drawBag(null);
      el.hidden = false;
    },
    hide() {
      el.hidden = true;
      pauseMenu.hidden = true;
      resultEl.hidden = true;
    },
    showPause(on) {
      pauseMenu.hidden = !on;
      if (on) pauseMenu.querySelector('[data-action="resume"]').focus();
    },
    /** Shows the result screen ({ won, place, of, seconds }) once the end has had a moment to play out. */
    showResult(outcome) {
      result = outcome;
      resultDelay = RESULT_DELAY;
    },
    /** state: { actors, alive, storm, fps, drawCalls, seed, tier, tick, report, player, lootByRoom, notices } */
    update(state, dt) {
      if (state.alive !== lastAlive) {
        lastAlive = state.alive;
        aliveCount.textContent = String(state.alive);
      }
      drawBag(state.player);
      drawHealth(state.player, dt);
      drawStormTimer(state.storm);
      const p = state.player;
      vignette.classList.toggle('on', Boolean(p?.alive && inStorm(state.storm, p.x, p.y)));
      let text = '';
      for (const n of state.notices ?? []) {
        text = noticeText(n) || text;
        const line = feedLine(n);
        if (line) addFeed(line);
      }
      if (text) toast(text);
      if (toastTime > 0) {
        toastTime -= dt;
        if (toastTime <= 0) toastEl.hidden = true;
      }
      ageFeed(dt);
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
          `tick ${state.tick}  hp ${Math.ceil(p?.hp ?? 0)}`,
          s?.enabled ? `storm ${s.phase} ${s.stage} ${s.timeLeft.toFixed(1)} s  r ${s.radius.toFixed(1)}` : 'storm off',
          `assets ${r?.manifest ?? '-'}  loaded ${r?.loaded ?? 0}  fallbacks ${r?.fallbacks.length ?? 0}`,
        ].join('\n');
      }
    },
  };
}
