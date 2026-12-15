// The sound settings: a volume slider each for everything, the music and the effects (in the pause menu), a
// button that mutes and unmutes (on the menus), and who made what you hear.
import './sound.css';

const SLIDERS = [
  ['master', 'Volume'],
  ['music', 'Music'],
  ['effects', 'Effects'],
];

/** Who made the music and the sounds, for the pause menu and the README. */
export const SOUND_CREDITS = [
  'Original music by Marllon Silva (xDeviruchi)',
  'sounds from Pokémon Emerald (ripped by iteachvader), HeartGold/SoulSilver (ripped by spaceemotion) and Pokémon Mystery Dungeon (via PMD Origins)',
  'cries from PokéAPI',
];

/**
 * @param {{ volumes: { master: number, music: number, effects: number }, setVolume(kind: string, value: number): void, ui(sound: string): void }} audio
 * @returns {HTMLElement} the sliders and the credits
 */
export function createSoundPanel(audio) {
  const el = document.createElement('div');
  el.className = 'sound-panel';
  for (const [kind, label] of SLIDERS) {
    const row = document.createElement('label');
    row.className = 'sound-row';
    const name = document.createElement('span');
    name.textContent = label;
    const slider = document.createElement('input');
    slider.type = 'range';
    slider.min = '0';
    slider.max = '100';
    slider.step = '5';
    slider.dataset.volume = kind;
    const value = document.createElement('output');
    const show = () => {
      value.textContent = `${slider.value}%`;
    };
    slider.addEventListener('input', () => {
      audio.setVolume(kind, slider.value / 100);
      show();
    });
    // A tick at the new level, once the slider is let go.
    slider.addEventListener('change', () => audio.ui('select'));
    row.append(name, slider, value);
    el.append(row);
    // The sliders show the volumes as they are each time the panel opens.
    el.addEventListener('refresh', () => {
      slider.value = String(Math.round(audio.volumes[kind] * 100));
      show();
    });
  }
  const credit = document.createElement('p');
  credit.className = 'sound-credit';
  const music = document.createElement('a');
  music.href = 'https://www.youtube.com/xdeviruchi';
  music.target = '_blank';
  music.rel = 'noopener';
  music.textContent = SOUND_CREDITS[0];
  credit.append(music, `; ${SOUND_CREDITS[1]}; ${SOUND_CREDITS[2]}.`);
  el.append(credit);
  el.dispatchEvent(new Event('refresh'));
  return el;
}

/** Shows the volumes as they are now on a panel from createSoundPanel(). */
export const refreshSoundPanel = (panel) => panel?.dispatchEvent(new Event('refresh'));

/**
 * A button that mutes everything and brings it back at the volume it had.
 * @returns {HTMLButtonElement}
 */
export function createMuteButton(audio) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'sound-toggle';
  let before = audio.volumes.master || 0.8;
  const draw = () => {
    const muted = audio.volumes.master === 0;
    button.textContent = muted ? 'Sound off' : 'Sound on';
    button.setAttribute('aria-pressed', String(!muted));
  };
  button.addEventListener('click', () => {
    if (audio.volumes.master === 0) audio.setVolume('master', before);
    else {
      before = audio.volumes.master;
      audio.setVolume('master', 0);
    }
    draw();
  });
  button.addEventListener('refresh', draw);
  draw();
  return button;
}
