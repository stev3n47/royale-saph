// Main menu and trainer/starter select. DOM only; the game state machine lives in main.js.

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
    // A 3D trainer, drawn whole: Cobblemon's flattened texel by texel, the game-style ones rendered smooth.
    trainer.portrait.className = trainer.portraitStyle === 'smooth' ? 'portrait full smooth' : 'portrait full';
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
 * @param {{ id: string, name: string, note: string }[]} [options.modelSets] - looks to choose from: each a
 *   Pokémon model set with its own island and trainers
 * @param {string} [options.modelSet] - the one chosen to begin with
 * @param {(modelSet: string, starter: object) => Promise<HTMLCanvasElement|null>} [options.starterPortrait] - a
 *   starter drawn from a look's own models; its card shows the placeholder until then, or if it is null
 * @param {(modelSet: string, starter: object) => string|null} [options.starterCredit] - who drew a starter in a
 *   look, shown under the partners for the one picked
 */
export function createMenu(root, { onQuickMatch, onBack, onStart, onStarterPicked, starterPortrait, starterCredit, modelSets = [], modelSet = modelSets[0]?.id }) {
  const el = document.createElement('div');
  el.className = 'menu';
  el.innerHTML = `
    <section class="menu-screen menu-main" data-screen="main">
      <h1 class="logo">ROYALE<span>SAPH</span></h1>
      <p class="tagline">24 trainers. One island. Last one standing.</p>
      <nav class="menu-buttons">
        <button id="btn-quick-match" class="btn primary" type="button">Quick Match</button>
        <button class="btn" type="button" disabled>Rooms <small>coming soon</small></button>
        <button class="btn" type="button" disabled>Story <small>coming soon</small></button>
        <button class="btn" type="button" disabled>Ranked <small>coming soon</small></button>
      </nav>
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
      <h2 class="model-heading">Look</h2>
      <div class="model-row" role="radiogroup" aria-label="Look"></div>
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
  const modelRow = el.querySelector('.model-row');
  const creditEl = el.querySelector('.starter-credit');
  let selection = { trainerIndex: 0, starterId: null, modelSet };
  let libraries = {};
  for (const set of modelSets) {
    const note = document.createElement('span');
    note.className = 'model-note';
    note.textContent = set.note;
    const button = choiceButton(set.name, note, set.id === selection.modelSet);
    button.dataset.models = set.id;
    button.addEventListener('click', () => {
      selection.modelSet = set.id;
      select(modelRow, button);
      showTrainers();
      showStarters();
    });
    modelRow.append(button);
  }
  el.querySelector('.model-heading').hidden = modelSets.length < 2;
  modelRow.hidden = modelSets.length < 2;

  const show = (name) => {
    el.hidden = false;
    for (const screen of screens) screen.hidden = screen.dataset.screen !== name;
  };

  el.querySelector('#btn-quick-match').addEventListener('click', () => onQuickMatch());
  el.querySelector('[data-action="back"]').addEventListener('click', () => onBack());
  el.querySelector('#btn-start').addEventListener('click', () => onStart({ ...selection }));

  function select(container, button) {
    for (const other of container.children) other.setAttribute('aria-checked', String(other === button));
  }

  /** The library of the chosen look, or the first there is. */
  const currentLibrary = () => libraries[selection.modelSet] ?? Object.values(libraries)[0];

  /** The chosen look's cast; the same place in the grid stays picked across looks. */
  function showTrainers() {
    const library = currentLibrary();
    if (!library) return;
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

  /** Who drew the picked starter in the chosen look, where the look says. */
  function showCredit() {
    const starter = currentLibrary()?.starters.find((s) => s.id === selection.starterId);
    const text = starter ? starterCredit?.(selection.modelSet, starter) : null;
    creditEl.hidden = !text;
    creditEl.textContent = text ?? '';
  }

  /** The starters, each in the chosen look's models once they are drawn. */
  function showStarters() {
    const library = currentLibrary();
    if (!library) return;
    const look = selection.modelSet;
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
      starterPortrait?.(look, starter).then((portrait) => {
        sprite.classList.remove('waiting');
        // Too late if the look changed or the screen was rebuilt meanwhile.
        if (portrait && sprite.isConnected && selection.modelSet === look) sprite.replaceWith(portrait);
      });
    }
  }

  return {
    showMain() {
      show('main');
      el.querySelector('#btn-quick-match').focus();
    },
    showLoading() {
      show('loading');
    },
    /** @param {Record<string, object>} looks - a library (buildLibrary(), buildGameLibrary()) per model set id */
    showSelect(looks) {
      libraries = looks;
      const library = currentLibrary();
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
