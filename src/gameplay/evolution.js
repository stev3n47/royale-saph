// Evolving mid-match, as a comeback: a trainer earns EXP for the damage their move deals and, at half the
// rate, for the damage rivals' moves deal them, plus a little for each knockout. Each time the EXP fills,
// their partner evolves into the next species of its line (evolutions.js, from PokeAPI). Evolving heals 30%
// of full health, makes the partner's moves hit harder, and keeps shots off them for a moment while it
// happens, though their move can't be used then either. A partner with nothing to evolve into powers up
// instead, with the same heal and strength, so no pick is worse off. Two evolutions at most.
//
// Mega Evolution, for the late fight: once a partner has evolved (or powered up) twice, a species with a Mega or
// Primal form fills its EXP once more, and its trainer then holds the Mega until they choose to use it. Mega
// Evolving heals half of full health, makes the partner's moves hit harder still and its trainer take less from
// rivals' moves, and keeps shots off them while it happens. Once a match. THREE-free and deterministic: which
// branch an Eevee takes, or which of Charizard's Megas, comes from the stream the caller passes.
import { evolutionsOf } from './evolutions.js';
import { megaFormsOf } from './speciesTypes.js';

/** EXP for the first evolution, then the second. */
export const EVOLVE_EXP = Object.freeze([90, 150]);
/** The most times a partner evolves or powers up in a match. */
export const MAX_STAGE = EVOLVE_EXP.length;
/** EXP for each point of health a trainer's move takes from a rival. */
export const EXP_DEALT = 1;
/** EXP for each point of health a rival's move takes from them: what keeps a losing trainer in the fight. */
export const EXP_TAKEN = 0.5;
/** EXP for knocking a rival out. */
export const EXP_KO = 20;
/** EXP for each point of health a trainer's move takes from a wild Pokémon, and for one that faints. */
export const EXP_WILD = 0.5;
export const EXP_WILD_FAINT = 8;
/** The share of full health evolving restores. */
export const EVOLVE_HEAL = 0.3;
/** How much harder a partner's moves hit after each evolution: 15% the first, 30% the second. */
export const POWER_PER_STAGE = 0.15;
/** Seconds an evolution takes: shots pass through the trainer, and their move waits. */
export const EVOLVE_SECONDS = 1;

/** EXP for Mega Evolution, after the second evolution. */
export const MEGA_EXP = 120;
/** The share of full health Mega Evolving restores. */
export const MEGA_HEAL = 0.5;
/** How much harder a Mega's moves hit than its evolved form's. */
export const MEGA_POWER = 1.25;
/** What a Mega's trainer takes of a rival move's damage. */
export const MEGA_GUARD = 0.85;
/** Seconds Mega Evolving takes: shots pass through the trainer, and their move waits. */
export const MEGA_SECONDS = 1.6;

/** The damage factor of a partner `stage` evolutions in, and Mega Evolved if `mega`. */
export function powerOf(stage, mega = false) {
  return (1 + POWER_PER_STAGE * Math.min(stage, MAX_STAGE)) * (mega ? MEGA_POWER : 1);
}

/** EXP the next evolution takes, from stage `stage`; Infinity once there are no more. */
export function expToEvolve(stage) {
  return EVOLVE_EXP[stage] ?? Infinity;
}

/**
 * EXP the next step takes for `actor` ({ stage, canMega, megaReady, mega }): its next evolution, or its Mega
 * Evolution once it has evolved twice, if its species has a Mega; Infinity once there is nothing left to earn.
 */
export function expNeeded(actor) {
  if (actor.stage < MAX_STAGE) return expToEvolve(actor.stage);
  return actor.canMega && !actor.megaReady && !actor.mega ? MEGA_EXP : Infinity;
}

/**
 * Adds `amount` EXP to `actor` ({ exp, stage, alive, canMega, megaReady, mega }). None once they are out or there is
 * nothing left to earn. Returns whether they are ready for the next step.
 */
export function gainExp(actor, amount) {
  if (!actor?.alive || !(amount > 0)) return false;
  const needed = expNeeded(actor);
  if (!Number.isFinite(needed)) return false;
  actor.exp += amount;
  return actor.exp >= needed;
}

/**
 * The Mega or Primal forms species `dex` may take: those `allowed(dex, form)` accepts (every one, without it).
 */
export function megaOptions(dex, allowed = null) {
  return megaFormsOf(dex).filter((m) => !allowed || allowed(dex, m.form));
}

/** Which of species `dex`'s allowed Megas it takes, picked by `rng` when there are two; '' for none. */
export function pickMega(dex, rng, allowed = null) {
  const options = megaOptions(dex, allowed);
  if (!options.length) return '';
  return options.length === 1 ? options[0].form : options[Math.floor(rng.next() * options.length)].form;
}

/** dex -> the species it evolves from, filled on first use. */
let previous = null;

/** How far along its line species `dex` is: 0 for a first stage (or a species with no line), 1 or 2 after that. */
export function stageOf(dex) {
  if (!previous) {
    previous = new Map();
    for (let d = 1; d <= 1025; d++) for (const to of evolutionsOf(d)) previous.set(to, d);
  }
  let stage = 0;
  for (let d = Math.round(dex); previous.has(d) && stage < MAX_STAGE; stage++) d = previous.get(d);
  return stage;
}

/**
 * What the partner of National Dex number `dex` evolves into: one of its evolutions that `allowed(dex)`
 * accepts (every one, without it), picked by `rng` when there are several; 0 when there is none, and it
 * powers up instead.
 */
export function nextSpecies(dex, rng, allowed = null) {
  const options = evolutionsOf(dex).filter((to) => !allowed || allowed(to));
  if (!options.length) return 0;
  return options.length === 1 ? options[0] : options[Math.floor(rng.next() * options.length)];
}
