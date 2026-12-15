// The How to play screen's cards: the goal, the controls (keys and mouse, or touch), battling, loot, growing,
// catching, the storm and what happens once you are out.

const KEYS = [
  ['Move', '<kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> or arrows'],
  ['Your partner’s move', '<kbd>J</kbd> or hold the left mouse button'],
  ['Special, once full', '<kbd>K</kbd> or right-click'],
  ['Dodge roll', '<kbd>Space</kbd>'],
  ['Drink a potion', '<kbd>Q</kbd>'],
  ['Throw a Poké Ball', '<kbd>E</kbd>'],
  ['Mega Evolve', '<kbd>R</kbd>'],
  ['Pause', '<kbd>Esc</kbd>'],
];

const TOUCH = [
  ['Move', 'the stick, bottom left'],
  ['Your partner’s move', 'the big button named after it; hold to keep using it'],
  ['Special, once full', '<b>SPECIAL</b>'],
  ['Dodge roll', '<b>ROLL</b>'],
  ['Drink a potion', '<b>HEAL</b>'],
  ['Throw a Poké Ball', '<b>BALL</b>'],
  ['Mega Evolve', '<b>MEGA</b>, when it shows'],
  ['Pause', 'the pause button, top'],
];

/** What each card says: [title, html]. */
export const HOW_TO_PLAY = [
  ['The goal', '24 trainers land on the island, each with a partner Pokémon. Battle, loot and outlast the storm: the last trainer standing wins.'],
  ['Battling', 'Your partner’s move aims itself at the nearest rival in reach. Types count: super effective hits deal half as much again. Roll through moves unharmed, and a close-range strike cuts shots out of the air.'],
  ['Loot', 'Houses with a <b>gold gem</b> over the door hold loot: Potions, Poké Balls and X Speed. Walk over an item to take it.'],
  ['Growing stronger', 'Dealing and taking damage earns EXP, and your partner evolves mid-fight, healing and hitting harder. The special meter fills by itself and faster in battle. Some partners can Mega Evolve once a match.'],
  ['Catching', 'Weaken a wild Pokémon with your move, then throw a ball: the weaker it is, the better the chance, and a catch becomes your partner. A healthy one fights back.'],
  ['The storm', 'The storm closes in six phases and drains the health of anyone outside the circle. On the minimap the next circle is a white ring, and a gold line points to it when you are outside.'],
  ['Knocked out?', 'Watch the match go on: Spectate follows whoever knocked you out, and the arrows step through the trainers left. Or play again.'],
];

/** The screen's cards as HTML, with the controls for touch (`mobile`) or for keys and mouse. */
export function howToPlayHtml(mobile) {
  const controls = (mobile ? TOUCH : KEYS).map(([what, how]) => `<dt>${what}</dt><dd>${how}</dd>`).join('');
  const cards = HOW_TO_PLAY.map(([title, text]) => `<article class="howto-card"><h3>${title}</h3><p>${text}</p></article>`);
  cards.splice(1, 0, `<article class="howto-card howto-controls"><h3>Controls</h3><dl>${controls}</dl></article>`);
  return cards.join('');
}
