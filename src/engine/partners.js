// Partner Pokémon walking behind their trainers, as in HeartGold and SoulSilver: SpriteCollab's sprites as lit
// cards (engine/spritePokemon.js), shadowed like the rest of the scene. View only: the simulation knows nothing of them.
// Each follows its trainer's trail and faces where it walks. When its model arrives, its trainer throws a
// Poké Ball and it comes out a moment later; when its trainer is beaten, it faints and leaves with them.
// In battle it steps out in front of its trainer, toward the rival, turns to face them and lunges with each
// move; a while after the last one it falls back in behind. When its trainer's EXP fills it evolves as in the
// games: it turns white, its old and new shapes swap faster and faster, and the new one shows as the white fades.
// Mega Evolution plays the same way, a little longer. When its trainer catches a new partner, it goes back (to be
// let go as a wild Pokémon, drawn by wildPokemon.js) and the trainer sends the new one out.
import { Group } from 'three';
import { EVOLVE_SECONDS, MEGA_SECONDS } from '../gameplay/evolution.js';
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
/** Seconds an evolving partner takes to turn white, and for the white to fade off its new form. */
const WHITEN_SECONDS = 0.2;
const FADE_SECONDS = 0.36;
/** How many times the old and new shapes swap while it evolves, faster and faster. */
const SWAPS = 9;
/** Longest an evolution waits past its time for the new species to load, before the old one shows again. */
const EVOLVE_WAIT = 3;
/** Seconds an evolved partner stays out in front, facing the camera, once the white has faded. */
const SHOW_SECONDS = 0.8;

/** `level` in whole quarters, so white comes and goes in steps, as pixel art does. */
const stepped = (level) => Math.round(Math.min(1, Math.max(0, level)) * 4) / 4;

/**
 * @param {import('three').Scene} scene
 * @param {object} options
 * @param {object[]} options.actors - sim actors; partner i follows actor i
 * @param {string[]} options.choices - species id per actor
 * @param {ReturnType<typeof createSpeciesCache>} [options.species] - shared with other Pokémon in the match; its
 *   owner calls its update(dt) each frame
 * @param {(i: number) => number} [options.onSendOut] - actor i's model arrived; returns seconds until it appears
 * @param {(x: number, y: number) => void} [options.onAppear] - called where each partner first appears
 * @param {(i: number, x: number, y: number, changed: boolean, mega: boolean) => void} [options.onEvolved] - actor i's
 *   partner shows its new form at (x, y) `revealLead` seconds from now; `changed` is false for a power-up, or when
 *   the new species never loaded; `mega` is true for a Mega Evolution
 * @param {number} [options.revealLead] - how long before the new form shows onEvolved() is called, so an effect's
 *   flash can land on it
 * @param {(i: number, x: number, y: number) => void} [options.onRecall] - actor i's partner went back, from (x, y)
 */
export function createPartners(scene, { actors, choices, species = createSpeciesCache(), onSendOut, onAppear, onEvolved, revealLead = 0, onRecall }) {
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
  // What each partner first was: what comes out if its trainer evolves before the new species has loaded.
  const firstChoices = [...choices];
  const pending = new Map(); // actor index -> seconds until its partner appears
  const report = { active: 0 };
  const point = [0, 0];

  function spawn(i) {
    const id = species.has(choices[i]) ? choices[i] : firstChoices[i];
    const kind = species.get(id);
    trails[i].behind(FOLLOW_DISTANCE, point);
    const [fx, fy] = facingVector(actors[i].facing);
    const pokemon = kind.view({ scale: scaleFor(kind, PARTNER_MAX_PIXELS), seed: i * 7919 + 1, yaw: Math.atan2(-fx, -fy) });
    pokemon.root.name = `partner-${actors[i].id}`;
    pokemon.root.position.set(point[0], 0, point[1]);
    group.add(pokemon.root);
    views[i] = { id, pokemon, x: point[0], y: point[1], speed: 0, heading: pokemon.root.rotation.y, downFor: null, stance: 0, out: 0, lunge: 0, aimX: 0, aimY: 1, evo: null };
    report.active++;
    pokemon.cry();
    onAppear?.(point[0], point[1]);
  }

  /** The new form shows: it takes the old one's place, still white, and the white fades. */
  function reveal(view, i) {
    const evo = view.evo;
    if (evo.announced < 0) onEvolved?.(i, view.x, view.y, Boolean(evo.next), evo.mega);
    if (evo.next) {
      group.remove(view.pokemon.root);
      view.pokemon.dispose();
      view.pokemon = evo.next;
      view.id = evo.id;
      evo.next = null;
    }
    view.pokemon.root.visible = true;
    view.pokemon.glow?.(1);
    view.pokemon.cry();
    evo.fade = 0;
  }

  /** One frame of an evolution: white, the shapes swapping, then the new one showing as the white fades. */
  function stepEvolution(view, i, dt) {
    const evo = view.evo;
    evo.t += dt;
    if (evo.fade >= 0) {
      evo.fade += dt;
      view.pokemon.glow?.(stepped(1 - evo.fade / FADE_SECONDS));
      if (evo.fade >= FADE_SECONDS) view.evo = null;
      return;
    }
    if (evo.id && !evo.next && species.has(evo.id)) {
      const kind = species.get(evo.id);
      evo.next = kind.view({ scale: scaleFor(kind, PARTNER_MAX_PIXELS), seed: i * 7919 + 1, yaw: view.heading });
      evo.next.root.name = view.pokemon.root.name;
      evo.next.root.position.copy(view.pokemon.root.position);
      evo.next.root.visible = false;
      group.add(evo.next.root);
    }
    // Once the new form can show, it does `revealLead` seconds after it is announced, and not before its time.
    const ready = !evo.id || evo.next || evo.t >= evo.seconds + EVOLVE_WAIT - revealLead;
    if (ready && evo.announced < 0 && evo.t >= evo.seconds - revealLead) {
      evo.announced = evo.t;
      onEvolved?.(i, view.x, view.y, Boolean(evo.next), evo.mega);
    }
    if ((evo.announced >= 0 && evo.t >= Math.max(evo.seconds, evo.announced + revealLead)) || !actors[i].alive) {
      reveal(view, i);
      return;
    }
    // Waiting on the new species: the white pulses.
    const white = evo.t > evo.seconds ? 0.75 + 0.25 * (Math.floor(evo.t * 8) % 2) : stepped(evo.t / WHITEN_SECONDS);
    let showNew = false;
    if (evo.next && evo.t > WHITEN_SECONDS) {
      const u = Math.min(1, (evo.t - WHITEN_SECONDS) / (evo.seconds - WHITEN_SECONDS));
      showNew = Math.floor(u * u * SWAPS) % 2 === 1;
    }
    view.pokemon.glow?.(white);
    view.pokemon.root.visible = !showNew;
    if (evo.next) {
      evo.next.glow?.(white);
      evo.next.root.visible = showNew;
    }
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
    /**
     * Actor i's partner evolves into species `id` (loaded into the species cache when it arrives), or powers up
     * when `id` is null; with `mega`, it Mega Evolves into form `id`. If it isn't out yet, it comes out as the new
     * species.
     */
    evolve(i, id = null, { mega = false } = {}) {
      if (id) choices[i] = id;
      const view = views[i];
      if (!view) {
        if (id && species.has(id) && !pending.has(i) && actors[i].alive) pending.set(i, onSendOut?.(i) ?? 0);
        return;
      }
      // A second evolution before the first has finished: the first jumps to its end.
      if (view.evo) {
        if (view.evo.fade < 0) reveal(view, i);
        view.pokemon.glow?.(0);
      }
      const seconds = mega ? MEGA_SECONDS : EVOLVE_SECONDS;
      view.evo = { t: 0, id, next: null, fade: -1, announced: -1, seconds, mega };
      // It steps out in front of its trainer and turns to the camera, to be seen evolving.
      view.stance = seconds + FADE_SECONDS + SHOW_SECONDS;
      view.lunge = 0;
      view.aimX = 0;
      view.aimY = 1;
    },
    /**
     * Actor i caught a new partner of species `id`: the one out goes back, and its trainer sends the new one out
     * once its species has loaded.
     */
    swap(i, id) {
      choices[i] = id;
      if (species.has(id)) firstChoices[i] = id;
      const view = views[i];
      if (view) {
        onRecall?.(i, view.x, view.y);
        group.remove(view.pokemon.root);
        view.pokemon.dispose();
        if (view.evo?.next) {
          group.remove(view.evo.next.root);
          view.evo.next.dispose();
        }
        views[i] = null;
        report.active--;
      }
      pending.delete(i);
      if (species.has(id) && actors[i].alive) pending.set(i, onSendOut?.(i) ?? 0);
    },
    /** Whether actor i's partner is evolving, this frame. */
    evolving(i) {
      return Boolean(views[i]?.evo);
    },
    /** The species actor i's partner is shown as, or null if it isn't out. */
    shownAs(i) {
      return views[i]?.id ?? null;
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
        if (view.evo) stepEvolution(view, i, dt);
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
        const motion = { speed: walking, heading: view.heading, run: view.speed > RUN_SPEED, turn: fighting };
        view.pokemon.update(dt, motion);
        // The new form, while the shapes swap: in the same place, doing the same.
        const next = view.evo?.next;
        if (next) {
          next.root.position.set(view.x, 0, view.y);
          next.update(dt, motion);
        }
      });
    },
    dispose() {
      scene.remove(group);
      for (const view of views) {
        view?.pokemon.dispose();
        view?.evo?.next?.dispose();
      }
    },
  };
}
