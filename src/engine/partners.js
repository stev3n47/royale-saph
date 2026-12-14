// Partner Pokémon walking behind their trainers, as in HeartGold and SoulSilver: SpriteCollab's sprites as lit
// cards (engine/spritePokemon.js), shadowed like the rest of the scene. View only: the simulation knows nothing of them.
// Each follows its trainer's trail and faces where it walks. When its model arrives, its trainer throws a
// Poké Ball and it comes out a moment later; when its trainer is beaten, it faints and leaves with them.
// In battle it steps out in front of its trainer, toward the rival, turns to face them and lunges with each
// move; a while after the last one it falls back in behind.
import { Group } from 'three';
import { facingVector } from '../gameplay/player.js';
import { LOSE_SECONDS } from './actorViews.js';
import { createSpeciesCache, scaleFor } from './species.js';
import { createTrail } from './trail.js';

/** How far behind its trainer a partner walks, along the trainer's path. */
export const FOLLOW_DISTANCE = 0.95;
/** Partners taller than this many pixels are drawn smaller, so they don't hide their trainers. */
export const PARTNER_MAX_PIXELS = 36;
const RUN_SPEED = 6; // units per second; faster than walking, as when the trainer rolls
/** Seconds a partner stays out in front after its trainer's last move. */
export const STANCE_SECONDS = 1.4;
/** How far in front of its trainer a partner stands in battle, and how far it lunges with a move. */
const STANCE_DISTANCE = 0.8;
const LUNGE = 0.32;
const LUNGE_SECONDS = 0.26;

/**
 * @param {import('three').Scene} scene
 * @param {object} options
 * @param {object[]} options.actors - sim actors; partner i follows actor i
 * @param {string[]} options.choices - species id per actor
 * @param {ReturnType<typeof createSpeciesCache>} [options.species] - shared with other Pokémon in the match; its
 *   owner calls its update(dt) each frame
 * @param {(i: number) => number} [options.onSendOut] - actor i's model arrived; returns seconds until it appears
 * @param {(x: number, y: number) => void} [options.onAppear] - called where each partner first appears
 */
export function createPartners(scene, { actors, choices, species = createSpeciesCache(), onSendOut, onAppear }) {
  const group = new Group();
  group.name = 'partners';
  scene.add(group);
  // Each trail starts with a step behind its trainer, so partners start behind them, not on top.
  const trails = actors.map((actor) => {
    const trail = createTrail();
    const [fx, fy] = facingVector(actor.facing);
    trail.reset(actor.x - fx * FOLLOW_DISTANCE * 1.5, actor.y - fy * FOLLOW_DISTANCE * 1.5);
    trail.push(actor.x, actor.y);
    return trail;
  });
  const views = new Array(actors.length).fill(null);
  const pending = new Map(); // actor index -> seconds until its partner appears
  const report = { active: 0 };
  const point = [0, 0];

  function spawn(i) {
    const kind = species.get(choices[i]);
    trails[i].behind(FOLLOW_DISTANCE, point);
    const [fx, fy] = facingVector(actors[i].facing);
    const pokemon = kind.view({ scale: scaleFor(kind, PARTNER_MAX_PIXELS), seed: i * 7919 + 1, yaw: Math.atan2(-fx, -fy) });
    pokemon.root.name = `partner-${actors[i].id}`;
    pokemon.root.position.set(point[0], 0, point[1]);
    group.add(pokemon.root);
    views[i] = { pokemon, x: point[0], y: point[1], speed: 0, heading: pokemon.root.rotation.y, downFor: null, stance: 0, out: 0, lunge: 0, aimX: 0, aimY: 1 };
    report.active++;
    pokemon.cry();
    onAppear?.(point[0], point[1]);
  }

  return {
    group,
    report,
    species,
    /** Adds the species in `model` (from openSpritePokemon().species()); its partners come out. */
    add(model) {
      if (!species.add(model)) return;
      choices.forEach((id, i) => {
        if (id !== model.id || views[i] || pending.has(i) || !actors[i].alive) return;
        pending.set(i, onSendOut?.(i) ?? 0);
      });
    },
    /** Actor i used its move toward (dirX, dirY): its partner steps out, faces the rival and lunges. */
    attack(i, dirX, dirY, melee = false) {
      const view = views[i];
      if (!view || view.downFor !== null) return;
      view.stance = STANCE_SECONDS;
      view.lunge = LUNGE_SECONDS;
      view.aimX = dirX;
      view.aimY = dirY;
      view.pokemon.attack?.(melee);
    },
    /** Actor i was hit: its partner reacts. */
    hurt(i) {
      const view = views[i];
      if (view && view.downFor === null) view.pokemon.hurt?.();
    },
    /** Where actor i's partner stands, as [x, y], or null if it isn't out. */
    positionOf(i) {
      const view = views[i];
      return view && view.pokemon.root.visible ? [view.x, view.y] : null;
    },
    update(alpha, dt) {
      for (const [i, left] of pending) {
        if (!actors[i].alive) pending.delete(i);
        else if (left - dt > 0) pending.set(i, left - dt);
        else {
          pending.delete(i);
          spawn(i);
        }
      }
      actors.forEach((actor, i) => {
        const trail = trails[i];
        trail.push(actor.px + (actor.x - actor.px) * alpha, actor.py + (actor.y - actor.py) * alpha);
        const view = views[i];
        if (!view) return;
        if (!actor.alive && view.downFor === null) {
          view.downFor = 0;
          view.pokemon.faint();
        }
        if (view.downFor !== null) view.downFor += dt;
        view.pokemon.root.visible = view.downFor === null || view.downFor < LOSE_SECONDS;
        if (!view.pokemon.root.visible) return;
        trail.behind(FOLLOW_DISTANCE, point);
        // In battle: out in front of the trainer toward the rival, eased there and back.
        view.stance = Math.max(0, view.stance - dt);
        view.lunge = Math.max(0, view.lunge - dt);
        const fighting = view.stance > 0 && actor.alive;
        view.out += ((fighting ? 1 : 0) - view.out) * Math.min(1, dt * (fighting ? 10 : 4));
        const tx = actor.px + (actor.x - actor.px) * alpha;
        const ty = actor.py + (actor.y - actor.py) * alpha;
        const reach = STANCE_DISTANCE + Math.sin((view.lunge / LUNGE_SECONDS) * Math.PI) * LUNGE;
        const x = point[0] + (tx + view.aimX * reach - point[0]) * view.out;
        const y = point[1] + (ty + view.aimY * reach - point[1]) * view.out;
        const dx = x - view.x;
        const dy = y - view.y;
        const moved = Math.hypot(dx, dy);
        if (dt > 0) view.speed = moved / dt;
        if (fighting) view.heading = Math.atan2(-view.aimX, -view.aimY);
        else if (moved > 1e-4) view.heading = Math.atan2(-dx, -dy); // model fronts face -z
        view.x = x;
        view.y = y;
        view.pokemon.root.position.set(view.x, 0, view.y);
        // Lunging isn't walking: the feet stay still for it.
        const walking = fighting && view.lunge > 0 ? 0 : view.speed;
        view.pokemon.update(dt, { speed: walking, heading: view.heading, run: view.speed > RUN_SPEED, turn: fighting });
      });
    },
    dispose() {
      scene.remove(group);
      for (const view of views) view?.pokemon.dispose();
    },
  };
}
