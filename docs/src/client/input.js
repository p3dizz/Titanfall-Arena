const MOVEMENT = ['forward', 'back', 'left', 'right'];
const ACTIONS = ['jump', 'sprint', 'roll', 'attack', 'block', 'interact', 'grapple', 'reload', 'bomb', 'skill', 'secondary'];
const clamp = (n, a, b) => Math.max(a, Math.min(b, n));

export function createInput(canvas, { settings, allowed, onPointer, onMenu } = {}) {
  const held = new Set(), tapped = new Set();
  const listeners = new AbortController();
  const listen = (target, name, fn) => target.addEventListener(name, fn, { signal: listeners.signal });
  let yaw = 0, pitch = 0.23, drag = false, fallback = false;
  const clear = () => { held.clear(); tapped.clear(); drag = false; };
  const pointer = () => document.pointerLockElement === canvas;
  const updateLook = (x, y) => {
    const sensitivity = (settings().sensitivity ?? 1) * 0.0025;
    yaw = ((yaw - x * sensitivity + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    pitch = clamp(pitch - y * sensitivity, -1.15, 1.3);
  };
  listen(window, 'keydown', event => {
    if (event.defaultPrevented || event.ctrlKey && ['KeyL', 'KeyT', 'KeyW'].includes(event.code)) return;
    if (allowed() && (event.code === 'Escape' || event.code === 'Tab')) {
      onMenu?.(event.code, event);
      if (event.defaultPrevented) return;
    }
    if (!allowed() || event.target.closest?.('dialog,input,select,textarea')) return;
    if ([...MOVEMENT, ...ACTIONS].some(action => settings().bindings[action] === event.code)) {
      event.preventDefault();
      if (!held.has(event.code)) tapped.add(event.code);
      held.add(event.code);
    }
  });
  listen(window, 'keyup', event => held.delete(event.code));
  listen(window, 'blur', clear);
  listen(document, 'pointerlockchange', () => {
    if (!pointer()) clear();
    onPointer?.(pointer());
  });
  listen(document, 'pointerlockerror', () => { fallback = true; onPointer?.(false); });
  listen(canvas, 'contextmenu', event => event.preventDefault());
  listen(canvas, 'mousedown', event => {
    if (!allowed()) return;
    event.preventDefault();
    canvas.focus({ preventScroll: true });
    drag = true;
    if (!pointer() && !fallback && canvas.requestPointerLock) {
      try { canvas.requestPointerLock()?.catch(() => { fallback = true; }); } catch { fallback = true; }
      return;
    }
    const key = `Mouse${event.button}`;
    held.add(key);
    tapped.add(key);
  });
  listen(window, 'mouseup', event => { held.delete(`Mouse${event.button}`); drag = false; });
  listen(document, 'mousemove', event => {
    if (allowed() && (pointer() || (drag && fallback))) updateLook(event.movementX || 0, event.movementY || 0);
  });
  return {
    get yaw() { return yaw; }, get pitch() { return pitch; }, get locked() { return pointer(); },
    aim(nextYaw, nextPitch) { yaw = nextYaw; pitch = nextPitch; },
    read(disabled = false) {
      const bindings = settings().bindings;
      const active = key => !disabled && (held.has(bindings[key]) || tapped.has(bindings[key]));
      const c = Math.cos(pitch);
      const result = {
        yaw, look: [-Math.sin(yaw) * c, Math.sin(pitch), -Math.cos(yaw) * c],
        move: [Number(active('right')) - Number(active('left')), Number(active('forward')) - Number(active('back'))],
        buttons: Object.fromEntries(ACTIONS.map(key => [key, active(key)])),
      };
      tapped.clear();
      return result;
    },
    release() { if (pointer()) document.exitPointerLock(); clear(); },
    dispose() { this.release(); listeners.abort(); },
  };
}
