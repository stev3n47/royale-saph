// In-match HUD: "24 ALIVE" counter, minimap, pause menu and the ?debug=1 overlay.
import './hud.css';
import { TILE } from '../world/tiles.js';

const TILE_COLOURS = {
  [TILE.WATER]: [47, 111, 184],
  [TILE.GRASS]: [92, 168, 64],
  [TILE.PATH]: [217, 192, 138],
  [TILE.TALL_GRASS]: [63, 127, 44],
  [TILE.BUILDING]: [150, 150, 150],
  [TILE.TREE]: [38, 88, 36],
};
const ROOF_COLOURS = { red: '#c8463c', blue: '#3f6fc8' };
const MINIMAP_HZ = 15;
const DEBUG_HZ = 4;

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
  return canvas;
}

export function createHud(root, { debug = false, mobile = false, onPause, onResume, onQuit }) {
  const el = document.createElement('div');
  el.className = 'hud';
  el.hidden = true;
  el.innerHTML = `
    <div class="hud-alive" data-testid="alive-counter"><span class="hud-alive-count">24</span> ALIVE</div>
    <canvas class="hud-minimap" aria-label="Minimap"></canvas>
    <button class="hud-pause-button" type="button" aria-label="Pause" ${mobile ? '' : 'hidden'}>II</button>
    <pre class="hud-debug" ${debug ? '' : 'hidden'}></pre>
    <div class="pause-menu" role="dialog" aria-modal="true" aria-label="Paused" hidden>
      <div class="pause-panel">
        <h2>Paused</h2>
        <button class="btn primary" type="button" data-action="resume">Resume</button>
        <button class="btn" type="button" data-action="quit">Quit to menu</button>
        <p class="hint">${mobile ? '' : 'Press Esc to resume'}</p>
        <p class="notice">Unofficial fan game — not affiliated with Nintendo, Game Freak or The Pokémon Company</p>
      </div>
    </div>`;
  root.append(el);

  const aliveCount = el.querySelector('.hud-alive-count');
  const minimap = el.querySelector('.hud-minimap');
  const mctx = minimap.getContext('2d');
  const debugEl = el.querySelector('.hud-debug');
  const pauseMenu = el.querySelector('.pause-menu');
  el.querySelector('.hud-pause-button').addEventListener('click', () => onPause?.());
  el.querySelector('[data-action="resume"]').addEventListener('click', () => onResume?.());
  el.querySelector('[data-action="quit"]').addEventListener('click', () => onQuit?.());

  let base = null;
  let lastAlive = -1;
  let minimapClock = 0;
  let debugClock = 0;

  function drawMinimap(state) {
    mctx.drawImage(base, 0, 0);
    if (state.storm?.visible) {
      const c = state.storm.circle;
      mctx.strokeStyle = '#b48cff';
      mctx.lineWidth = 2;
      mctx.beginPath();
      mctx.arc(c.x, c.y, c.radius, 0, Math.PI * 2);
      mctx.stroke();
    }
    for (const a of state.actors) {
      if (!a.alive || a.kind === 'player') continue;
      mctx.fillStyle = '#1c1a2a';
      mctx.fillRect(Math.round(a.x) - 2, Math.round(a.y) - 2, 4, 4);
      mctx.fillStyle = '#ffffff';
      mctx.fillRect(Math.round(a.x) - 1, Math.round(a.y) - 1, 2, 2);
    }
    const p = state.actors.find((a) => a.kind === 'player');
    if (p) {
      mctx.fillStyle = '#1c1a2a';
      mctx.fillRect(Math.round(p.x) - 3, Math.round(p.y) - 3, 6, 6);
      mctx.fillStyle = '#ffd21f';
      mctx.fillRect(Math.round(p.x) - 2, Math.round(p.y) - 2, 4, 4);
    }
  }

  return {
    /** Shows the HUD for a new match on `map`. */
    start(map) {
      base = renderBaseMinimap(map);
      minimap.width = map.size;
      minimap.height = map.size;
      lastAlive = -1;
      el.hidden = false;
    },
    hide() {
      el.hidden = true;
      pauseMenu.hidden = true;
    },
    showPause(on) {
      pauseMenu.hidden = !on;
      if (on) pauseMenu.querySelector('[data-action="resume"]').focus();
    },
    /** state: { actors, alive, storm, fps, drawCalls, seed, tier, tick, report } */
    update(state, dt) {
      if (state.alive !== lastAlive) {
        lastAlive = state.alive;
        aliveCount.textContent = String(state.alive);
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
        debugEl.textContent = [
          `FPS ${state.fps}  calls ${state.drawCalls}`,
          `seed ${state.seed}  tier ${state.tier}`,
          `tick ${state.tick}`,
          `assets ${r?.manifest ?? '-'}  loaded ${r?.loaded ?? 0}  fallbacks ${r?.fallbacks.length ?? 0}`,
        ].join('\n');
      }
    },
  };
}
