// Poké Balls as 8 x 8 pixel sprites, each kind drawn once in code: the ball a trainer sends their partner out with
// (spriteTrainers.js) and the balls thrown at wild Pokémon (ballViews.js).
import { CanvasTexture } from 'three';
import { configurePixelTexture } from '../assets/pixelTexture.js';

/** The pixels, top row first: k outline, t the top's colour, m its marks, w white. */
const ROWS = ['..kkkk..', '.kttttk.', 'kmttttmk', 'kkkwwkkk', 'kkwkkwkk', 'kwwwwwwk', '.kwwwwk.', '..kkkk..'];
/** Each kind's top and marks. */
const KINDS = {
  pokeBall: { t: '#e0403a', m: '#e0403a' },
  greatBall: { t: '#3b7be2', m: '#e0403a' },
  ultraBall: { t: '#3a3a44', m: '#f2c230' },
};

/** The sprite sheet of one ball, for spriteCard. */
export const BALL_SHEET = Object.freeze({ frameWidth: 8, frameHeight: 8, rows: 1, image: { width: 8, height: 8 } });

const textures = new Map();

/** The texture of ball `item` ('pokeBall', 'greatBall' or 'ultraBall'; a Poké Ball for anything else), drawn once. */
export function ballTexture(item = 'pokeBall') {
  const kind = KINDS[item] ? item : 'pokeBall';
  if (textures.has(kind)) return textures.get(kind);
  const canvas = document.createElement('canvas');
  canvas.width = 8;
  canvas.height = 8;
  const ctx = canvas.getContext('2d');
  const colours = { k: '#1c1820', w: '#f4f0ea', ...KINDS[kind] };
  ROWS.forEach((row, y) =>
    [...row].forEach((c, x) => {
      if (c === '.') return;
      ctx.fillStyle = colours[c];
      ctx.fillRect(x, y, 1, 1);
    }),
  );
  const texture = configurePixelTexture(new CanvasTexture(canvas));
  textures.set(kind, texture);
  return texture;
}
