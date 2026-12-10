// Keyboard (WASD / arrows, Space = roll, Esc = pause, F2 = storm preview) and
// touch (virtual joystick + roll button, shown on coarse-pointer devices).

const MOVE_KEYS = {
  KeyW: 'up', ArrowUp: 'up',
  KeyS: 'down', ArrowDown: 'down',
  KeyA: 'left', ArrowLeft: 'left',
  KeyD: 'right', ArrowRight: 'right',
};
const DEAD_ZONE = 0.12;

export function createInput({ mobile = false, root = document.body } = {}) {
  const held = new Set();
  const handlers = { pause: [], storm: [] };
  const joystick = { x: 0, y: 0, pointer: null };
  let rollQueued = false;
  let active = false;

  const emit = (name) => handlers[name].forEach((fn) => fn());

  window.addEventListener('keydown', (event) => {
    if (event.code === 'Escape') {
      if (!event.repeat) emit('pause');
      return;
    }
    if (event.code === 'F2') {
      event.preventDefault();
      if (!event.repeat) emit('storm');
      return;
    }
    if (!active) return;
    if (event.code in MOVE_KEYS) {
      held.add(MOVE_KEYS[event.code]);
      event.preventDefault();
    } else if (event.code === 'Space') {
      if (!event.repeat) rollQueued = true;
      event.preventDefault();
    }
  });
  window.addEventListener('keyup', (event) => {
    if (event.code in MOVE_KEYS) held.delete(MOVE_KEYS[event.code]);
  });
  window.addEventListener('blur', () => held.clear());

  let touchRoot = null;
  if (mobile) {
    touchRoot = document.createElement('div');
    touchRoot.className = 'touch-controls';
    touchRoot.hidden = true;
    touchRoot.innerHTML = `
      <div class="joystick" aria-hidden="true"><div class="joystick-knob"></div></div>
      <button class="roll-button" type="button" aria-label="Dodge roll">ROLL</button>`;
    root.append(touchRoot);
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
  }

  return {
    on(name, fn) {
      handlers[name].push(fn);
    },
    /** Turns gameplay keys on or off; Esc and F2 always work. */
    setActive(on) {
      active = on;
      held.clear();
      rollQueued = false;
      if (touchRoot) touchRoot.hidden = !on;
    },
    /** One snapshot per simulation step. A roll press is consumed by the first read. */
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
      rollQueued = false;
      return { mx, my, roll };
    },
  };
}
