// Movement rules shared by the player and bots, and the mapping from an input
// snapshot to the player's intent. THREE-free and DOM-free.

export const WALK_SPEED = 4.2; // units per second
export const ROLL_DURATION = 0.35; // seconds of dash
export const ROLL_COOLDOWN = 1.0; // seconds from roll start until the next roll
export const ROLL_SPEED = 10.5; // units per second while dashing

/**
 * Copies one frame of player input into the actor's intent.
 * @param {object} actor - the player's actor
 * @param {{ mx: number, my: number, roll: boolean, heal?: boolean, attack?: boolean, special?: boolean, aimX?: number, aimY?: number, mega?: boolean, ball?: boolean }} input -
 *   move vector (-1..1), a roll press, a heal press, a move or special to use toward (aimX, aimY), or at whoever
 *   is nearest when that is (0, 0), a Mega Evolution press and a Poké Ball throw
 */
export function applyPlayerInput(actor, input) {
  let mx = input.mx || 0;
  let my = input.my || 0;
  const len = Math.hypot(mx, my);
  if (len > 1) {
    mx /= len;
    my /= len;
  }
  actor.intent.mx = mx;
  actor.intent.my = my;
  if (input.roll) actor.intent.roll = true;
  if (input.heal) actor.intent.heal = true;
  if (input.mega) actor.intent.mega = true;
  if (input.ball) actor.intent.ball = true;
  if (input.attack || input.special) {
    actor.intent.attack = Boolean(input.attack);
    actor.intent.special = Boolean(input.special);
    actor.intent.aimX = input.aimX || 0;
    actor.intent.aimY = input.aimY || 0;
  }
}

/** Starts a roll if the actor may roll now. Returns true if it started. */
export function tryStartRoll(actor) {
  if (actor.rollTime > 0 || actor.rollCooldown > 0) return false;
  let dx = actor.intent.mx;
  let dy = actor.intent.my;
  const len = Math.hypot(dx, dy);
  if (len < 0.1) {
    [dx, dy] = facingVector(actor.facing);
  } else {
    dx /= len;
    dy /= len;
  }
  actor.rollDirX = dx;
  actor.rollDirY = dy;
  actor.rollTime = ROLL_DURATION;
  actor.rollCooldown = ROLL_COOLDOWN;
  return true;
}

export function facingVector(facing) {
  switch (facing) {
    case 'up': return [0, -1];
    case 'left': return [-1, 0];
    case 'right': return [1, 0];
    default: return [0, 1];
  }
}

/** Four-way facing from a velocity, keeping the current facing on diagonals. */
export function facingFromVelocity(vx, vy, current) {
  const ax = Math.abs(vx);
  const ay = Math.abs(vy);
  if (ax < 1e-3 && ay < 1e-3) return current;
  if (ax > ay * 1.15) return vx < 0 ? 'left' : 'right';
  if (ay > ax * 1.15) return vy < 0 ? 'up' : 'down';
  const horizontal = current === 'left' || current === 'right';
  if (horizontal) return vx < 0 ? 'left' : 'right';
  return vy < 0 ? 'up' : 'down';
}
