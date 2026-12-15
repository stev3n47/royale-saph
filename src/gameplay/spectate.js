// Who the camera follows once you are out of the match: whoever knocked you out, then whoever knocks them out, and
// so on, or else the nearest trainer still in. You can step through the trainers left yourself.

/** The trainers still in the match other than the player, in id order. */
export function watchable(sim) {
  return sim.actors.filter((a) => a.alive && a.id !== sim.player.id);
}

/**
 * Whom to watch once `fallen` is out: the winner once there is one; else whoever knocked them out, if still in; else
 * the trainer still in nearest where they fell. -1 if no one is left to watch.
 */
export function successor(sim, fallen) {
  if (sim.winner >= 0 && sim.winner !== sim.player.id) return sim.winner;
  const by = fallen.by >= 0 ? sim.actors[fallen.by] : null;
  if (by?.alive && by.id !== sim.player.id) return by.id;
  let best = -1;
  let bestDistance = Infinity;
  for (const a of watchable(sim)) {
    const d = Math.hypot(a.x - fallen.x, a.y - fallen.y);
    if (d < bestDistance) {
      bestDistance = d;
      best = a.id;
    }
  }
  return best;
}

/**
 * The trainer `step` places after `current` among those still in (1 the next, -1 the one before), wrapping round. One
 * not among them steps to the first or the last. -1 if no one is left to watch.
 */
export function cycleWatch(sim, current, step) {
  const list = watchable(sim);
  if (!list.length) return -1;
  const i = list.findIndex((a) => a.id === current);
  if (i < 0) return step < 0 ? list[list.length - 1].id : list[0].id;
  return list[(((i + step) % list.length) + list.length) % list.length].id;
}
