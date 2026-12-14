// Poké Balls thrown at wild Pokémon (gameplay/wild.js), as pixel sprites (ballSprites.js) on lit cards: each arcs
// from its trainer's hand to its Pokémon, spinning, then rests on the ground and rocks with each wobble. A catch
// holds still a moment after the click and shrinks away; a break-out pops it at once. One card per ball in play.
import { Group } from 'three';
import { WOBBLE_SECONDS } from '../gameplay/wild.js';
import { BALL_SHEET, ballTexture } from './ballSprites.js';
import { createSpriteCard } from './spriteCard.js';

/** How much bigger than its 8 pixels a thrown ball is drawn, to be seen at a distance. */
const BALL_SCALE = 1.75;
/** Height a ball leaves the hand at, and how much higher it arcs, plus a share of how far it goes. */
const HAND = 0.55;
const ARC = 0.45;
const ARC_PER_UNIT = 0.08;
/** Turns a second a ball in flight spins through. */
const SPIN = 2.2;
/** Of each wobble's time, the share it rocks for, and how far it tips, in radians. */
const ROCK_SHARE = 0.5;
const TIP = 0.5;
/** Seconds a caught ball stays after the click, and of those, the last it shrinks in. */
export const CAUGHT_LINGER = 0.8;
const SHRINK = 0.25;

/**
 * @param {import('three').Scene} scene
 * @param {object} sim - its `balls` (wild.js) are drawn
 */
export function createBallViews(scene, sim) {
  const group = new Group();
  group.name = 'balls';
  scene.add(group);
  /** Ball id -> { card, item, x, y, linger }: `linger` counts down once a caught ball has left the sim. */
  const views = new Map();

  function viewFor(ball) {
    let view = views.get(ball.id);
    if (!view) {
      const card = createSpriteCard();
      card.show(ballTexture(ball.item), BALL_SHEET, 0, 0, { scale: BALL_SCALE, foot: BALL_SHEET.frameHeight / 2 }); // standing on its bottom row
      card.mesh.name = `ball-${ball.id}`;
      group.add(card.mesh);
      view = { card, item: ball.item, x: ball.x, y: ball.y, linger: -1 };
      views.set(ball.id, view);
    }
    return view;
  }

  function drop(id) {
    const view = views.get(id);
    if (!view) return;
    group.remove(view.card.mesh);
    view.card.dispose();
    views.delete(id);
  }

  const live = new Set();

  return {
    group,
    /** How many balls are drawn. */
    get count() {
      return views.size;
    },
    /** A catch lingers a moment after the click; a break-out goes at once. */
    handle(events) {
      for (const e of events) {
        if (e.type === 'caught') {
          const view = views.get(e.ball);
          if (view) view.linger = CAUGHT_LINGER;
        } else if (e.type === 'breakOut' || e.type === 'ballMiss') drop(e.ball);
      }
    },
    /** @param {number} dt - frame time; @param {number} yaw - camera yaw, which the cards face */
    update(dt, yaw = 0) {
      live.clear();
      for (const ball of sim.balls) {
        live.add(ball.id);
        const view = viewFor(ball);
        const mesh = view.card.mesh;
        view.x = ball.x;
        view.y = ball.y;
        mesh.rotation.set(0, yaw, 0);
        if (!ball.landed) {
          // In flight: an arc from the hand, spinning end over end.
          const f = Math.min(1, ball.t / ball.flight);
          const reach = Math.hypot(ball.x - ball.fromX, ball.y - ball.fromY) / Math.max(f, 1e-3);
          const height = HAND * (1 - f) + Math.sin(f * Math.PI) * (ARC + reach * ARC_PER_UNIT);
          mesh.position.set(ball.x, height, ball.y);
          mesh.rotation.z = -ball.t * SPIN * Math.PI * 2;
        } else {
          // Down: it rocks at the start of each wobble, side to side.
          mesh.position.set(ball.x, 0, ball.y);
          const u = ball.t / WOBBLE_SECONDS;
          const k = Math.floor(u);
          const into = (u - k) / ROCK_SHARE;
          const wobbling = k >= 1 && k <= ball.wobbles && into < 1;
          mesh.rotation.z = wobbling ? Math.sin(into * Math.PI * 2) * TIP : 0;
        }
      }
      for (const [id, view] of views) {
        if (live.has(id)) continue;
        // Caught: still a moment, then it shrinks away. Anything else that left the sim goes.
        if (view.linger < 0) {
          drop(id);
          continue;
        }
        view.linger -= dt;
        const mesh = view.card.mesh;
        mesh.position.set(view.x, 0, view.y);
        mesh.rotation.set(0, yaw, 0);
        mesh.scale.setScalar(Math.min(1, Math.max(0, view.linger / SHRINK)));
        if (view.linger <= 0) drop(id);
      }
    },
    dispose() {
      scene.remove(group);
      for (const id of [...views.keys()]) drop(id);
    },
  };
}
