// Short tips in your first matches, each shown once, when it is of use: how to move and battle, where the loot is,
// that the special is ready, how to heal, how to catch, the storm. Which ones you have seen is kept in localStorage,
// and the How to play screen can bring them back.

const STORAGE_KEY = 'royale-saph.tips';
/** Seconds a tip shows, and the least time between two. */
export const TIP_SECONDS = 7;
export const TIP_GAP = 10;

const hasPotion = (bag) => Boolean(bag?.potion || bag?.superPotion);

/**
 * The tips, in the order they are offered: { id, when(state, seconds), text(mobile) }, where `state` is the HUD's
 * (player, storm, catchable) and `seconds` how long the match has run. Text may hold <kbd> and <b>.
 */
export const TIPS = [
  {
    id: 'move',
    when: (s, seconds) => seconds >= 2,
    text: (mobile) =>
      mobile
        ? 'Move with the stick. The big button uses your partner’s move: it aims itself at the nearest rival.'
        : 'Move with <kbd>WASD</kbd>. <kbd>J</kbd> or a click uses your partner’s move: it aims itself at the nearest rival.',
  },
  {
    id: 'loot',
    when: (s, seconds) => seconds >= 14,
    text: () => 'Houses with a <b>gold gem</b> over the door hold Potions and Poké Balls. Walk over an item to take it.',
  },
  {
    id: 'roll',
    when: (s) => s.player.hp <= 85,
    text: (mobile) => (mobile ? 'Tap <b>ROLL</b> to dodge through moves unharmed.' : 'Press <kbd>Space</kbd> to roll through moves unharmed.'),
  },
  {
    id: 'heal',
    when: (s) => s.player.hp <= 60 && hasPotion(s.player.bag),
    text: (mobile) => (mobile ? 'Tap <b>HEAL</b> to drink a potion.' : 'Press <kbd>Q</kbd> to drink a potion.'),
  },
  {
    id: 'special',
    when: (s) => s.player.charge >= 1,
    text: (mobile) => (mobile ? 'Your <b>SPECIAL</b> is ready: tap it.' : 'Your special is ready: <kbd>K</kbd> or right-click.'),
  },
  {
    id: 'catch',
    when: (s) => Boolean(s.catchable),
    text: () => 'Weaken a wild Pokémon with your move first: the weaker it is, the better the catch. A catch becomes your partner.',
  },
  {
    id: 'storm',
    when: (s) => Boolean(s.storm?.enabled && s.storm.stage === 'shrink'),
    text: () => 'The storm is closing. Stay inside the <b>white ring</b> on the minimap: the storm drains your health.',
  },
];

/** The ids of the tips seen so far, from `storage` (localStorage by default); none if it can't be read. */
export function seenTips(storage = globalThis.localStorage) {
  try {
    const list = JSON.parse(storage?.getItem(STORAGE_KEY) ?? '[]');
    return new Set(Array.isArray(list) ? list : []);
  } catch {
    return new Set();
  }
}

/**
 * The tips for a match: `next(state, dt)` gives a tip ({ id, html }) when one is due, at most one each TIP_SECONDS +
 * TIP_GAP, and remembers it as seen; `reset()` forgets them all.
 */
export function createTips({ mobile = false, storage = globalThis.localStorage } = {}) {
  let seen = seenTips(storage);
  let seconds = 0;
  let wait = 0;
  const save = () => {
    try {
      storage?.setItem(STORAGE_KEY, JSON.stringify([...seen]));
    } catch {
      // Private browsing or storage off: tips come back next time.
    }
  };
  return {
    /** A new match: its clock starts again. */
    start() {
      seconds = 0;
      wait = 0;
    },
    next(state, dt) {
      seconds += dt;
      wait = Math.max(0, wait - dt);
      if (wait > 0 || !state.player?.alive) return null;
      const tip = TIPS.find((t) => !seen.has(t.id) && t.when(state, seconds));
      if (!tip) return null;
      seen.add(tip.id);
      save();
      wait = TIP_SECONDS + TIP_GAP;
      return { id: tip.id, html: tip.text(mobile) };
    },
    /** Whether every tip has been seen. */
    get done() {
      return TIPS.every((t) => seen.has(t.id));
    },
    reset() {
      seen = new Set();
      save();
    },
  };
}
