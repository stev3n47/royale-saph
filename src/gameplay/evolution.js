// Evolving mid-match, as a comeback: a trainer earns EXP for the damage their move deals and, at half the
// rate, for the damage rivals' moves deal them, plus a little for each knockout. Each time the EXP fills,
// their partner evolves into the next species of its line (evolutions.js, from PokeAPI). Evolving heals 30%
// of full health, makes the partner's moves hit harder, and keeps shots off them for a moment while it
// happens, though their move can't be used then either. A partner with nothing to evolve into powers up
// instead, with the same heal and strength, so no pick is worse off. Two evolutions at most. THREE-free and
// deterministic: which branch an Eevee takes comes from the stream the caller passes.
import { evolutionsOf } from './evolutions.js';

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
/** The share of full health evolving restores. */
export const EVOLVE_HEAL = 0.3;
/** How much harder a partner's moves hit after each evolution: 15% the first, 30% the second. */
export const POWER_PER_STAGE = 0.15;
/** Seconds an evolution takes: shots pass through the trainer, and their move waits. */
export const EVOLVE_SECONDS = 1;

/** The damage factor of a partner `stage` evolutions in. */
export function powerOf(stage) {
  return 1 + POWER_PER_STAGE * Math.min(stage, MAX_STAGE);
}

/** EXP the next evolution takes, from stage `stage`; Infinity once there are no more. */
export function expToEvolve(stage) {
  return EVOLVE_EXP[stage] ?? Infinity;
}

/**
 * Adds `amount` EXP to `actor` ({ exp, stage, alive }). None once they are out or fully evolved. Returns
 * whether they are ready to evolve.
 */
export function gainExp(actor, amount) {
  if (!actor?.alive || actor.stage >= MAX_STAGE || !(amount > 0)) return false;
  actor.exp += amount;
  return actor.exp >= expToEvolve(actor.stage);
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
