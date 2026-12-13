// Partner Pokémon walking behind their trainers, as in HeartGold and SoulSilver: Cobblemon's 3D pixel-art
// models, lit and shadowed like the rest of the scene. View only: the simulation knows nothing of them.
// Each follows its trainer's trail and faces where it walks. When its model arrives, its trainer throws a
// Poké Ball and it comes out a moment later; when its trainer is beaten, it faints and leaves with them.
import { Group } from 'three';
import { facingVector } from '../gameplay/player.js';
import { LOSE_SECONDS } from './actorViews.js';
import { createPokemonView, createSpeciesCache, scaleFor } from './pokemonModels.js';
import { createTrail } from './trail.js';

/** How far behind its trainer a partner walks, along the trainer's path. */
export const FOLLOW_DISTANCE = 0.95;
/** Partners taller than this many model pixels are drawn smaller, so they don't hide their trainers. */
export const PARTNER_MAX_PIXELS = 36;
const RUN_SPEED = 6; // units per second; faster than walking, as when the trainer rolls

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
    const pokemon = createPokemonView(kind, { scale: scaleFor(kind, PARTNER_MAX_PIXELS), seed: i * 7919 + 1, yaw: Math.atan2(-fx, -fy) });
    pokemon.root.name = `partner-${actors[i].id}`;
    pokemon.root.position.set(point[0], 0, point[1]);
    group.add(pokemon.root);
    views[i] = { pokemon, x: point[0], y: point[1], speed: 0, heading: pokemon.root.rotation.y, downFor: null };
    report.active++;
    pokemon.cry();
    onAppear?.(point[0], point[1]);
  }

  return {
    group,
    report,
    species,
    /** Adds the species in `model` (from openCobblemon().species()); its partners come out. */
    add(model) {
      if (!species.add(model)) return;
      choices.forEach((id, i) => {
        if (id !== model.id || views[i] || pending.has(i) || !actors[i].alive) return;
        pending.set(i, onSendOut?.(i) ?? 0);
      });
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
        const dx = point[0] - view.x;
        const dy = point[1] - view.y;
        const moved = Math.hypot(dx, dy);
        if (dt > 0) view.speed = moved / dt;
        if (moved > 1e-4) view.heading = Math.atan2(-dx, -dy); // model fronts face -z
        view.x = point[0];
        view.y = point[1];
        view.pokemon.root.position.set(view.x, 0, view.y);
        view.pokemon.update(dt, { speed: view.speed, heading: view.heading, run: view.speed > RUN_SPEED });
      });
    },
    dispose() {
      scene.remove(group);
      for (const view of views) view?.pokemon.dispose();
    },
  };
}
