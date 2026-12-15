// Main menu, How to play and trainer/starter select. DOM only; the game state machine lives in main.js.

import { howToPlayHtml } from './howToPlay.js';

const DISCLAIMER = 'Unofficial fan game — not affiliated with Nintendo, Game Freak or The Pokémon Company';

/** A canvas showing one frame of a sheet; `row` 0 is the top row. */
function frameCanvas(texture, frameWidth, frameHeight, column, row) {
  const canvas = document.createElement('canvas');
  canvas.width = frameWidth;
  canvas.height = frameHeight;
  const image = texture?.image;
  if (image?.width) {
    try {
      canvas.getContext('2d').drawImage(image, column * frameWidth, row * frameHeight, frameWidth, frameHeight, 0, 0, frameWidth, frameHeight);
    } catch {
      // A sheet that cannot be drawn leaves an empty frame.
    }
  }
  return canvas;
}

function trainerFallbackPortrait(trainer) {
  const canvas = frameCanvas(trainer.texture, trainer.frameWidth, trainer.frameHeight, trainer.idleColumn, 0);
  canvas.className = 'portrait';
  return canvas;
}

function trainerPortrait(trainer) {
  if (trainer.portrait) {
    // A Gen 4 trainer's standing frame, drawn whole.
    trainer.portrait.className = 'portrait full';
    return trainer.portrait;
  }
  if (!trainer.portraitUrl) return trainerFallbackPortrait(trainer);
  const img = document.createElement('img');
  img.className = 'portrait';
  img.alt = '';
  img.decoding = 'async';
  if (/^https:\/\//.test(trainer.portraitUrl)) img.crossOrigin = 'anonymous';
  img.addEventListener('error', () => img.replaceWith(trainerFallbackPortrait(trainer)), { once: true });
  img.src = trainer.portraitUrl;
  return img;
}

function choiceButton(label, media, selected) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'card';
  button.setAttribute('role', 'radio');
  button.setAttribute('aria-checked', String(selected));
  const name = document.createElement('span');
  name.className = 'card-name';
  name.textContent = label;
  button.append(media, name);
  return button;
}

/**
 * @param {object} options
 * @param {(starter: object) => Promise<HTMLElement|null>} [options.starterPortrait] - a starter's SpriteCollab
 *   portrait; its card shows the placeholder until then, or if it is null
 * @param {(starter: object) => string|null} [options.starterCredit] - who drew a starter, shown under the partners
 *   for the one picked
 */
export function createMenu(root, { mobile = false, onQuickMatch, onBack, onStart, onStarterPicked, onResetTips, starterPortrait, starterCredit }) {
  const el = document.createElement('div');
  el.className = 'menu';
  el.innerHTML = `
    <section class="menu-screen menu-main" data-screen="main">
      <h1 class="logo">ROYALE<span>SAPH</span></h1>
      <p class="tagline">24 trainers. One island. Last one standing.</p>
      <nav class="menu-buttons">
        <button id="btn-quick-match" class="btn primary" type="button">Quick Match</button>
        <button id="btn-howto" class="btn" type="button">How to play</button>
        <button class="btn" type="button" disabled>Rooms <small>coming soon</small></button>
        <button class="btn" type="button" disabled>Story <small>coming soon</small></button>
        <button class="btn" type="button" disabled>Ranked <small>coming soon</small></button>
      </nav>
    </section>
    <section class="menu-screen menu-howto" data-screen="howto" aria-labelledby="howto-title" hidden>
      <h2 id="howto-title">How to play</h2>
      <div class="howto-cards">${howToPlayHtml(mobile)}</div>
      <div class="select-actions">
        <button class="btn" type="button" data-action="howto-back">Back</button>
        <button class="btn" type="button" data-action="tips-reset">Show tips again</button>
      </div>
    </section>
    <section class="menu-screen menu-loading" data-screen="loading" hidden>
      <p class="loading-text">Loading assets…</p>
    </section>
    <section class="menu-screen menu-select" data-screen="select" hidden>
      <h2>Choose your trainer</h2>
      <div class="trainer-grid" role="radiogroup" aria-label="Trainer"></div>
      <h2>Choose your partner</h2>
      <div class="starter-row" role="radiogroup" aria-label="Partner Pokémon"></div>
      <p class="starter-credit" hidden></p>
      <div class="select-actions">
        <button class="btn" type="button" data-action="back">Back</button>
        <button id="btn-start" class="btn primary" type="button">Start</button>
      </div>
    </section>
    <footer class="disclaimer">${DISCLAIMER}</footer>`;
  root.append(el);

  const screens = [...el.querySelectorAll('.menu-screen')];
  const trainerGrid = el.querySelector('.trainer-grid');
  const starterRow = el.querySelector('.starter-row');
  const creditEl = el.querySelector('.starter-credit');
  let selection = { trainerIndex: 0, starterId: null };
  let library = null;

  const show = (name) => {
    el.hidden = false;
    for (const screen of screens) screen.hidden = screen.dataset.screen !== name;
  };

  el.querySelector('#btn-quick-match').addEventListener('click', () => onQuickMatch());
  el.querySelector('#btn-howto').addEventListener('click', () => {
    show('howto');
    el.scrollTop = 0;
    el.querySelector('[data-action="howto-back"]').focus({ preventScroll: true });
  });
  el.querySelector('[data-action="howto-back"]').addEventListener('click', () => {
    show('main');
    el.querySelector('#btn-howto').focus();
  });
  const resetTips = el.querySelector('[data-action="tips-reset"]');
  resetTips.addEventListener('click', () => {
    onResetTips?.();
    resetTips.textContent = 'Tips will show again';
    resetTips.disabled = true;
  });
  el.querySelector('[data-action="back"]').addEventListener('click', () => onBack());
  el.querySelector('#btn-start').addEventListener('click', () => onStart({ ...selection }));

  function select(container, button) {
    for (const other of container.children) other.setAttribute('aria-checked', String(other === button));
  }

  /** The cast. */
  function showTrainers() {
    trainerGrid.replaceChildren();
    selection.trainerIndex = Math.min(selection.trainerIndex, library.trainers.length - 1);
    library.trainers.forEach((trainer, index) => {
      const button = choiceButton(trainer.name, trainerPortrait(trainer), index === selection.trainerIndex);
      button.dataset.trainerId = trainer.id;
      button.addEventListener('click', () => {
        selection.trainerIndex = index;
        select(trainerGrid, button);
      });
      trainerGrid.append(button);
    });
  }

  /** Who drew the picked starter. */
  function showCredit() {
    const starter = library?.starters.find((s) => s.id === selection.starterId);
    const text = starter ? starterCredit?.(starter) : null;
    creditEl.hidden = !text;
    creditEl.textContent = text ?? '';
  }

  /** The starters, each as its portrait once it arrives. */
  function showStarters() {
    showCredit();
    starterRow.replaceChildren();
    for (const starter of library.starters) {
      const sprite = frameCanvas(starter.sprite.texture, starter.sprite.frameWidth, starter.sprite.frameHeight, 0, 0);
      sprite.className = starterPortrait ? 'starter-sprite waiting' : 'starter-sprite';
      const button = choiceButton(starter.name, sprite, starter.id === selection.starterId);
      button.dataset.starterId = starter.id;
      button.addEventListener('click', () => {
        selection.starterId = starter.id;
        select(starterRow, button);
        showCredit();
        onStarterPicked?.(starter);
      });
      starterRow.append(button);
      starterPortrait?.(starter).then((portrait) => {
        sprite.classList.remove('waiting');
        // Too late if the screen was rebuilt meanwhile.
        if (portrait && sprite.isConnected) sprite.replaceWith(portrait);
      });
    }
  }

  return {
    showMain() {
      resetTips.textContent = 'Show tips again';
      resetTips.disabled = false;
      show('main');
      el.querySelector('#btn-quick-match').focus();
    },
    showLoading() {
      show('loading');
    },
    /** @param {object} chosen - the library from buildSpriteLibrary() */
    showSelect(chosen) {
      library = chosen;
      selection = { ...selection, starterId: selection.starterId ?? library.starters[0].id };
      showTrainers();
      showStarters();
      show('select');
      el.querySelector('#btn-start').focus();
    },
    hide() {
      el.hidden = true;
    },
  };
}
