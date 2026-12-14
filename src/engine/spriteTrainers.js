// Gen 4 overworld trainers (assets/arenaAssets.js) as lit cards (spriteCard.js), with the trainer view interface
// that engine/actorViews.js drives: update(x, y, dt, { speed, rolling, facingYaw }),
// sendOut(), lose(), win() and fallenFor. Their sheets have only standing and walking in eight facings, so the
// rest is done here: a roll spins them through their facings, a send-out throws a Poké Ball, a loss spins them
// round and down, a win hops.
import { CanvasTexture, Group } from 'three';
import { REQUEST_MS, limitConcurrency, withTimeout } from '../assets/remote.js';
import { configurePixelTexture } from '../assets/pixelTexture.js';
import { GEN4_TRAINERS, TRAINER_ROLES, trainerDir } from '../assets/arenaAssets.js';
import { createSheetLoader } from '../assets/spriteSheets.js';
import { createSpriteCard, sheetTexture } from './spriteCard.js';
import { pmdColumn, pmdRow } from './spriteAnim.js';
import { facingFor } from './spritePokemon.js';

const WALK_REFERENCE = 3.2; // speed at which the walk sheet plays at its own pace
const MOVING_SPEED = 0.2;
const THROW_SECONDS = 0.55;
const BALL_SECONDS = 0.45;
const SPIN_SECONDS = 0.7; // a loss: spun round before going down
const MAX_REQUESTS = 6;

/** Facings in the order a clockwise spin shows them (down, down-left, left, ...), as pmd8 indices. */
const SPIN = [0, 7, 6, 5, 4, 3, 2, 1];

/** A Poké Ball, 8 x 8 pixels, drawn once. */
let ballTexture = null;
function pokeBallTexture() {
  if (ballTexture) return ballTexture;
  const canvas = document.createElement('canvas');
  canvas.width = 8;
  canvas.height = 8;
  const ctx = canvas.getContext('2d');
  const rows = ['..kkkk..', '.krrrrk.', 'krrrrrrk', 'kkkwwkkk', 'kkwkkwkk', 'kwwwwwwk', '.kwwwwk.', '..kkkk..'];
  const colours = { k: '#1c1820', r: '#e0403a', w: '#f4f0ea' };
  rows.forEach((row, y) =>
    [...row].forEach((c, x) => {
      if (c === '.') return;
      ctx.fillStyle = colours[c];
      ctx.fillRect(x, y, 1, 1);
    }),
  );
  ballTexture = configurePixelTexture(new CanvasTexture(canvas));
  return ballTexture;
}

/** The sheet's 8 x 8 ball as a sheet, for spriteCard. */
const BALL_SHEET = { frameWidth: 8, frameHeight: 8, rows: 1, image: { width: 8, height: 8 } };

/** Loads trainers' sheets, `ids` from GEN4_TRAINERS; resolves to the kinds that arrived, keyed by id (never rejects). */
export async function loadSpriteTrainers(ids = GEN4_TRAINERS.map((t) => t.id), { load, budgetMs = REQUEST_MS } = {}) {
  const gate = limitConcurrency((fn, url) => withTimeout(fn(url), budgetMs), MAX_REQUESTS);
  const loader = createSheetLoader({ load, gate });
  const kinds = {};
  await Promise.all(
    ids.map((id) =>
      loader.open(trainerDir(id), TRAINER_ROLES, { first: ['idle', 'walk'] }).then(
        ({ sheets, body }) => (kinds[id] = createSpriteTrainerKind(id, sheets, body)),
        (err) => console.warn(`[trainers] Trainer ${id} unavailable: ${err.message}`),
      ),
    ),
  );
  // In GEN4_TRAINERS order, whichever arrived.
  return Object.fromEntries(ids.filter((id) => kinds[id]).map((id) => [id, kinds[id]]));
}

/** One trainer class: its sheets' textures, shared by everyone drawn with it. */
export function createSpriteTrainerKind(id, sheets, body) {
  const meta = GEN4_TRAINERS.find((t) => t.id === id);
  const textures = new Map();
  const kind = {
    id,
    style: 'sprite',
    name: meta?.name ?? 'Trainer',
    sheets,
    body,
    textureOf(sheet) {
      if (!textures.has(sheet.image)) textures.set(sheet.image, sheetTexture(sheet.image));
      return textures.get(sheet.image);
    },
    createView: (look, options) => createSpriteTrainerView(kind, options),
    dispose() {
      for (const texture of textures.values()) texture.dispose();
      textures.clear();
    },
  };
  return kind;
}

/** One trainer in the scene. */
export function createSpriteTrainerView(kind, { seed = 1 } = {}) {
  const card = createSpriteCard();
  const root = new Group();
  root.add(card.mesh);
  const ball = createSpriteCard();
  root.add(ball.mesh);
  ball.mesh.visible = false;
  let ticks = (seed % 97) * 3;
  let facing = -1;
  let heading = 0;
  let throwing = null; // seconds into a send-out
  let fallen = null; // seconds since losing
  let won = null; // seconds since winning

  function draw(role, column, row) {
    const sheet = kind.sheets[role] ?? kind.sheets.idle ?? kind.sheets.walk;
    if (!sheet) return;
    card.show(kind.textureOf(sheet), sheet, Math.min(column, sheet.durations.length - 1), pmdRow(sheet.rows, row), { foot: kind.body.foot });
  }

  const view = {
    root,
    mesh: card.mesh,
    get height() {
      return card.top;
    },
    sendOut() {
      if (fallen === null) throwing = 0;
    },
    lose() {
      if (fallen !== null) return;
      fallen = 0;
      throwing = null;
      won = null;
    },
    win() {
      if (won === null && fallen === null) won = 0;
    },
    /** Hit: a white flash. */
    hurt() {
      if (fallen === null) card.flash();
    },
    /** Whether it is flashing white from a hit, this frame. */
    get flashing() {
      return card.flashing;
    },
    /** Seconds since lose(), or null. */
    get fallenFor() {
      return fallen;
    },
    update(x, y, dt, { speed = 0, rolling = null, facingYaw = heading } = {}) {
      root.position.set(x, 0, y);
      heading = facingYaw;
      facing = facingFor(heading, facing);
      ticks += dt * 60;
      let hop = 0;
      let squash = 0;
      if (fallen !== null) {
        fallen += dt;
        // Spun round, slowing, then facing you; then down.
        const t = Math.min(1, fallen / SPIN_SECONDS);
        const turn = Math.floor((1 - (1 - t) * (1 - t)) * 16);
        draw('idle', 0, t < 1 ? SPIN[(SPIN.indexOf(facing) + turn) % 8] : 0);
        squash = Math.min(1, Math.max(0, (fallen - SPIN_SECONDS) / 0.5)) * 0.45;
      } else if (rolling !== null) {
        // The dodge roll: two turns through every facing, in a hop.
        const turn = Math.floor(rolling * 16);
        draw('walk', 1, SPIN[(SPIN.indexOf(facing) + turn) % 8]);
        hop = Math.sin(Math.min(1, rolling) * Math.PI) * 0.28;
        squash = 0.08;
      } else if (won !== null) {
        won += dt;
        draw('walk', Math.floor(won * 8) % 4, 0);
        hop = Math.abs(Math.sin(won * 7)) * 0.22;
      } else if (speed > MOVING_SPEED) {
        const sheet = kind.sheets.walk;
        draw('walk', sheet ? pmdColumn(sheet.durations, ticks * Math.min(2.2, speed / WALK_REFERENCE)) : 0, facing);
      } else {
        const sheet = kind.sheets.idle;
        draw('idle', sheet ? pmdColumn(sheet.durations, ticks) : 0, facing);
      }
      card.tick(dt);
      card.mesh.position.y = hop;
      card.mesh.scale.set(1 + squash * 0.4, 1 - squash, 1);
      // The send-out: a little hop as the ball leaves, and the ball arcing out ahead to where the partner appears.
      ball.mesh.visible = false;
      if (throwing !== null) {
        throwing += dt;
        if (throwing < 0.12) card.mesh.position.y += Math.sin((throwing / 0.12) * Math.PI) * 0.06;
        const flight = (throwing - 0.1) / BALL_SECONDS;
        if (flight >= 0 && flight < 1) {
          const fx = -Math.sin(heading);
          const fz = -Math.cos(heading);
          ball.show(pokeBallTexture(), BALL_SHEET, 0, 0, { scale: 1, foot: 0 });
          ball.mesh.position.set(fx * (0.2 + flight * 1.0), 0.55 + Math.sin(flight * Math.PI) * 0.55 - flight * 0.45, fz * (0.2 + flight * 1.0));
          ball.mesh.visible = true;
        }
        if (throwing >= THROW_SECONDS) throwing = null;
      }
    },
    dispose() {
      card.dispose();
      ball.dispose();
    },
  };
  draw('idle', 0, 0);
  return view;
}
