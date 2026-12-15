// Keyboard (WASD / arrows, Space = roll, J = your partner's move, K = its special, Q or H = potion, R or M = Mega
// Evolve, E = throw a Poké Ball at a wild Pokémon, Esc = pause), the mouse (hold the left button on the game to use
// the move toward the pointer, click the right one for the special there) and touch (virtual joystick, move,
// special, roll, potion, ball and Mega buttons, shown on coarse-pointer devices).

const MOVE_KEYS = {
  KeyW: 'up', ArrowUp: 'up',
  KeyS: 'down', ArrowDown: 'down',
  KeyA: 'left', ArrowLeft: 'left',
  KeyD: 'right', ArrowRight: 'right',
};
const DEAD_ZONE = 0.12;
const ATTACK_KEYS = new Set(['KeyJ']);
const SPECIAL_KEYS = new Set(['KeyK']);
const MEGA_KEYS = new Set(['KeyR', 'KeyM']);
const BALL_KEYS = new Set(['KeyE']);

/** Taps closer together than this are a double tap, which iOS Safari would zoom on. */
const DOUBLE_TAP_MS = 350;

/**
 * Keeps the page from zooming: iOS Safari zooms on a double tap and a pinch whatever the viewport says, so the
 * second tap of a quick pair is kept from it (sliders and text fields aside), and so is Safari's pinch gesture.
 * Keeping it from zooming also keeps the browser from clicking, so a quick second tap on a button (stepping through
 * trainers to watch, say) clicks it here. The touch controls work on pointer events and need no click.
 */
export function preventZoom(target = document) {
  let lastTap = -Infinity;
  target.addEventListener(
    'touchend',
    (event) => {
      const quick = event.timeStamp - lastTap < DOUBLE_TAP_MS;
      lastTap = event.timeStamp;
      const el = event.target?.closest ? event.target : event.target?.parentElement;
      if (!quick || el?.closest('input, textarea, select')) return;
      event.preventDefault();
      const button = el?.closest('button, a[href]');
      if (button && !button.disabled && !button.closest('.touch-controls')) button.click();
    },
    { passive: false },
  );
  for (const type of ['gesturestart', 'gesturechange', 'dblclick']) target.addEventListener(type, (event) => event.preventDefault(), { passive: false });
}

export function createInput({ mobile = false, root = document.body } = {}) {
  const held = new Set();
  const handlers = { pause: [] };
  const joystick = { x: 0, y: 0, pointer: null };
  let rollQueued = false;
  let healQueued = false;
  let megaQueued = false;
  let ballQueued = false;
  let specialQueued = false;
  let specialAim = null; // where the right mouse button asked for the special, -1 to 1 across the view
  let attackQueued = false; // a press, kept until a read even if released before it
  let attackKeys = 0; // attack keys held
  let attackTouch = false;
  const mouse = { held: false, queued: false, x: 0, y: 0 }; // x, y: where the pointer is, -1 to 1 across the view
  let active = false;

  const emit = (name) => handlers[name].forEach((fn) => fn());

  window.addEventListener('keydown', (event) => {
    if (event.code === 'Escape') {
      if (!event.repeat) emit('pause');
      return;
    }
    if (!active) return;
    if (event.code in MOVE_KEYS) {
      held.add(MOVE_KEYS[event.code]);
      event.preventDefault();
    } else if (event.code === 'Space') {
      if (!event.repeat) rollQueued = true;
      event.preventDefault();
    } else if (event.code === 'KeyQ' || event.code === 'KeyH') {
      if (!event.repeat) healQueued = true;
    } else if (MEGA_KEYS.has(event.code)) {
      if (!event.repeat) megaQueued = true;
    } else if (BALL_KEYS.has(event.code)) {
      if (!event.repeat) ballQueued = true;
    } else if (SPECIAL_KEYS.has(event.code)) {
      if (!event.repeat) {
        specialQueued = true;
        specialAim = null;
      }
    } else if (ATTACK_KEYS.has(event.code)) {
      if (!event.repeat) {
        attackQueued = true;
        attackKeys++;
      }
      event.preventDefault();
    }
  });
  window.addEventListener('keyup', (event) => {
    if (event.code in MOVE_KEYS) held.delete(MOVE_KEYS[event.code]);
    else if (ATTACK_KEYS.has(event.code)) attackKeys = Math.max(0, attackKeys - 1);
  });
  const releaseAll = () => {
    held.clear();
    attackKeys = 0;
    attackTouch = false;
    mouse.held = false;
  };
  window.addEventListener('blur', releaseAll);

  // The mouse aims: hold the left button on the game itself (not on a button over it).
  const pointAt = (event) => {
    mouse.x = (event.clientX / window.innerWidth) * 2 - 1;
    mouse.y = -((event.clientY / window.innerHeight) * 2 - 1);
  };
  window.addEventListener('pointerdown', (event) => {
    if (!active || event.pointerType !== 'mouse' || event.target?.tagName !== 'CANVAS') return;
    pointAt(event);
    if (event.button === 2) {
      specialQueued = true;
      specialAim = { x: mouse.x, y: mouse.y };
      return;
    }
    if (event.button !== 0) return;
    mouse.held = true;
    mouse.queued = true;
  });
  // The right button is the special's, not the browser's menu, over the game.
  window.addEventListener('contextmenu', (event) => {
    if (active && event.target?.tagName === 'CANVAS') event.preventDefault();
  });
  window.addEventListener('pointermove', (event) => {
    if (event.pointerType === 'mouse') pointAt(event);
  });
  window.addEventListener('pointerup', (event) => {
    if (event.pointerType === 'mouse' && event.button === 0) mouse.held = false;
  });

  let touchRoot = null;
  if (mobile) {
    touchRoot = document.createElement('div');
    touchRoot.className = 'touch-controls';
    touchRoot.hidden = true;
    touchRoot.innerHTML = `
      <div class="joystick" aria-hidden="true"><div class="joystick-knob"></div></div>
      <button class="attack-button" type="button" aria-label="Use your partner's move"><span class="attack-name">MOVE</span><i class="attack-cooldown" aria-hidden="true"></i></button>
      <button class="special-button" type="button" aria-label="Use your partner's special"><span class="special-name">SPECIAL</span><i class="special-charge" aria-hidden="true"></i></button>
      <button class="roll-button" type="button" aria-label="Dodge roll">ROLL</button>
      <button class="heal-button" type="button" aria-label="Use a potion">HEAL</button>
      <button class="mega-button" type="button" aria-label="Mega Evolve" hidden>MEGA</button>
      <button class="ball-button" type="button" aria-label="Throw a Poké Ball" hidden><i class="ball-icon" aria-hidden="true"></i>BALL</button>`;
    root.append(touchRoot);
    // The touch controls work on pointer events alone, which browsers send before touch events: no touch on them may
    // zoom the page, select text, show a callout or turn into a click. Cancelling the touch from its start is what
    // stops iOS Safari's double-tap zoom for sure; touch-action alone did not.
    const cancel = (event) => event.cancelable && event.preventDefault();
    for (const type of ['touchstart', 'touchend']) touchRoot.addEventListener(type, cancel, { passive: false });
    const base = touchRoot.querySelector('.joystick');
    const knob = touchRoot.querySelector('.joystick-knob');
    const release = () => {
      joystick.pointer = null;
      joystick.x = 0;
      joystick.y = 0;
      knob.style.transform = '';
    };
    const move = (event) => {
      if (event.pointerId !== joystick.pointer) return;
      const rect = base.getBoundingClientRect();
      const radius = rect.width / 2;
      let dx = (event.clientX - (rect.left + radius)) / radius;
      let dy = (event.clientY - (rect.top + radius)) / radius;
      const len = Math.hypot(dx, dy);
      if (len > 1) {
        dx /= len;
        dy /= len;
      }
      const dead = len < DEAD_ZONE;
      joystick.x = dead ? 0 : dx;
      joystick.y = dead ? 0 : dy;
      knob.style.transform = `translate(${dx * radius * 0.6}px, ${dy * radius * 0.6}px)`;
    };
    base.addEventListener('pointerdown', (event) => {
      joystick.pointer = event.pointerId;
      base.setPointerCapture(event.pointerId);
      move(event);
    });
    base.addEventListener('pointermove', move);
    base.addEventListener('pointerup', release);
    base.addEventListener('pointercancel', release);
    touchRoot.querySelector('.roll-button').addEventListener('pointerdown', (event) => {
      event.preventDefault();
      rollQueued = true;
    });
    touchRoot.querySelector('.heal-button').addEventListener('pointerdown', (event) => {
      event.preventDefault();
      healQueued = true;
    });
    touchRoot.querySelector('.mega-button').addEventListener('pointerdown', (event) => {
      event.preventDefault();
      megaQueued = true;
    });
    touchRoot.querySelector('.ball-button').addEventListener('pointerdown', (event) => {
      event.preventDefault();
      ballQueued = true;
    });
    touchRoot.querySelector('.special-button').addEventListener('pointerdown', (event) => {
      event.preventDefault();
      specialQueued = true;
      specialAim = null;
    });
    const attackButton = touchRoot.querySelector('.attack-button');
    attackButton.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      attackButton.setPointerCapture?.(event.pointerId);
      attackQueued = true;
      attackTouch = true;
    });
    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) attackButton.addEventListener(name, () => (attackTouch = false));
  }

  return {
    on(name, fn) {
      handlers[name].push(fn);
    },
    /** Turns gameplay keys on or off; Esc always works. */
    setActive(on) {
      active = on;
      releaseAll();
      rollQueued = false;
      healQueued = false;
      megaQueued = false;
      ballQueued = false;
      specialQueued = false;
      specialAim = null;
      attackQueued = false;
      mouse.queued = false;
      if (touchRoot) touchRoot.hidden = !on;
    },
    /** The touch move button, for the HUD to label with your partner's move; null without touch controls. */
    attackButton: touchRoot?.querySelector('.attack-button') ?? null,
    /** The touch Mega button, which the HUD shows while your partner's Mega Evolution is ready; null without touch. */
    megaButton: touchRoot?.querySelector('.mega-button') ?? null,
    /** The touch ball button, which the HUD greys out while you hold no Poké Ball and lights with a wild Pokémon in reach. */
    ballButton: touchRoot?.querySelector('.ball-button') ?? null,
    /** The touch special button, for the HUD to label with your partner's special and fill as it charges. */
    specialButton: touchRoot?.querySelector('.special-button') ?? null,
    /**
     * One snapshot per simulation step. A roll, potion, Mega, ball, special or move press is consumed by the first read; a
     * held move key, button or mouse button asks for the move every step. `aim` is where the mouse points, -1 to 1
     * across the view (y up), when the mouse asked for the special or the move; null when it should aim itself.
     */
    read() {
      let mx = 0;
      let my = 0;
      if (active) {
        if (held.has('left')) mx -= 1;
        if (held.has('right')) mx += 1;
        if (held.has('up')) my -= 1;
        if (held.has('down')) my += 1;
        mx += joystick.x;
        my += joystick.y;
      }
      const len = Math.hypot(mx, my);
      if (len > 1) {
        mx /= len;
        my /= len;
      }
      const roll = active && rollQueued;
      const heal = active && healQueued;
      const mega = active && megaQueued;
      const ball = active && ballQueued;
      const special = active && specialQueued;
      const byMouse = mouse.held || mouse.queued;
      const attack = active && (attackQueued || attackKeys > 0 || attackTouch || byMouse);
      let aim = attack && byMouse && !(attackQueued || attackKeys > 0 || attackTouch) ? { x: mouse.x, y: mouse.y } : null;
      if (special) aim = specialAim;
      rollQueued = false;
      healQueued = false;
      megaQueued = false;
      ballQueued = false;
      specialQueued = false;
      specialAim = null;
      attackQueued = false;
      mouse.queued = false;
      return { mx, my, roll, heal, mega, ball, special, attack, aim };
    },
  };
}
