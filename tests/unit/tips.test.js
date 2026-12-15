import { describe, expect, it } from 'vitest';
import { HOW_TO_PLAY, howToPlayHtml } from '../../src/ui/howToPlay.js';
import { TIPS, TIP_GAP, TIP_SECONDS, createTips, seenTips } from '../../src/ui/tips.js';

/** A Storage stand-in. */
function memoryStorage() {
  const data = new Map();
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)) };
}

const state = (player = {}, extra = {}) => ({ player: { alive: true, hp: 100, charge: 0, bag: {}, ...player }, storm: { enabled: true, stage: 'wait' }, catchable: null, ...extra });

/** Runs `tips` for `seconds` in steps of a tenth, returning the ids shown. */
function run(tips, seconds, s = state()) {
  const shown = [];
  for (let t = 0; t < seconds; t += 0.1) {
    const tip = tips.next(s, 0.1);
    if (tip) shown.push(tip.id);
  }
  return shown;
}

describe('first-match tips', () => {
  it('shows each tip once, when it is of use, one at a time', () => {
    const storage = memoryStorage();
    const tips = createTips({ storage });
    tips.start();
    expect(run(tips, 1.5)).toEqual([]);
    expect(run(tips, 1)).toEqual(['move']);
    // The loot tip is due at 14 s, but waits for the gap after the last.
    const gap = TIP_SECONDS + TIP_GAP;
    expect(run(tips, gap - 1)).toEqual([]);
    expect(run(tips, 2)).toEqual(['loot']);
    expect(run(tips, gap + 1, state({ charge: 1 }))).toEqual(['special']);
    expect(run(tips, gap + 1, state({ hp: 50, bag: { potion: 1 } }))).toEqual(['roll']);
    expect(run(tips, gap + 1, state({ hp: 50, bag: { potion: 1 } }))).toEqual(['heal']);
    expect(run(tips, gap + 1, state({}, { catchable: { name: 'Pidgey' } }))).toEqual(['catch']);
    expect(tips.done).toBe(false);
    expect(run(tips, gap + 1, state({}, { storm: { enabled: true, stage: 'shrink' } }))).toEqual(['storm']);
    expect(tips.done).toBe(true);
    expect(run(tips, 100, state({ hp: 10, charge: 1, bag: { potion: 1 } }, { catchable: {}, storm: { enabled: true, stage: 'shrink' } }))).toEqual([]);
  });

  it('remembers what was seen across matches, until reset', () => {
    const storage = memoryStorage();
    const first = createTips({ storage });
    first.start();
    run(first, 3);
    expect([...seenTips(storage)]).toEqual(['move']);
    const second = createTips({ storage });
    second.start();
    expect(run(second, 15)).toEqual(['loot']);
    second.reset();
    expect(seenTips(storage).size).toBe(0);
    second.start();
    expect(run(second, 3)).toEqual(['move']);
  });

  it('says nothing once you are out, and copes without storage', () => {
    const tips = createTips({ storage: null });
    tips.start();
    expect(run(tips, 5, state({ alive: false }))).toEqual([]);
    expect(run(tips, 1)).toEqual(['move']);
    const broken = { getItem: () => '{not json', setItem: () => { throw new Error('full'); } };
    expect(seenTips(broken).size).toBe(0);
    const tips2 = createTips({ storage: broken });
    expect(run(tips2, 3)).toEqual(['move']);
  });

  it('names the keys on a computer and the buttons on a touch screen', () => {
    for (const tip of TIPS) {
      expect(tip.text(false).length).toBeGreaterThan(20);
      expect(tip.text(true)).not.toContain('<kbd>');
    }
    expect(TIPS.find((t) => t.id === 'heal').text(false)).toContain('<kbd>Q</kbd>');
    expect(TIPS.find((t) => t.id === 'heal').text(true)).toContain('HEAL');
  });
});

describe('How to play', () => {
  it('has a card for each part of the game and the controls for the device', () => {
    const keys = howToPlayHtml(false);
    const touch = howToPlayHtml(true);
    expect(keys.match(/class="howto-card/g)).toHaveLength(HOW_TO_PLAY.length + 1);
    expect(keys).toContain('<kbd>J</kbd>');
    expect(keys).not.toContain('the stick');
    expect(touch).toContain('the stick');
    expect(touch).not.toContain('<kbd>');
    for (const [title] of HOW_TO_PLAY) expect(keys).toContain(`<h3>${title}</h3>`);
  });
});
