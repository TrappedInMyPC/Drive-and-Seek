// Keyboard, mouse, gamepad and multitouch, merged into one control state per frame.
//
// poll() returns one reused object:
//   throttle, steer, pitch, roll   -1..1   (pitch + = front tilt, roll + = roll right; both 0 on the ground)
//   drift, boost, honk             held booleans
//   repair, recover, camera, lights, pause   true for the one poll after a press
//   back                           held: glance behind
//   lookX, lookY                   -1..1 held offset (+x = look right, +y = look up); eases to 0 on release
//
// Any element inside uiRoot with data-act="repair|recover|camera|lights|pause|honk" also works as a button.

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

const KEYS = {
  KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down',
  KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
  ShiftLeft: 'boost', ShiftRight: 'boost', Space: 'drift',
  KeyQ: 'rollL', KeyE: 'rollR', KeyH: 'honk',
  KeyF: 'repair', KeyR: 'recover', KeyC: 'camera', KeyB: 'back', KeyL: 'lights', Escape: 'pause',
};
const EDGE = new Set(['repair', 'recover', 'camera', 'lights', 'pause']);
const AIR_DELAY = 0.16;   // s off the ground before controls turn into tilt, so kerbs don't flip the car
const AIR_RAMP = 0.2;     // s to blend tilt in
const STICK_R = 50;       // px of thumb travel for full lock
const SLOP = 10;          // px around each pedal; between two pedals one thumb presses both

const svg = (body, box = '0 0 24 24') => `<svg viewBox="${box}" aria-hidden="true">${body}</svg>`;
const ICON = {
  left: svg('<path d="M15 4 7 12l8 8"/>'),
  right: svg('<path d="m9 4 8 8-8 8"/>'),
  front: svg('<path d="M4 9c5-5 11-5 15 1M19 4v6h-6"/><path d="M5 16l13 3"/>'),
  back: svg('<path d="M20 9C15 4 9 4 5 10M5 4v6h6"/><path d="M19 16 6 19"/>'),
  horn: svg('<path d="M4 10v4h4l7 4V6l-7 4zM18.5 9.5a4 4 0 0 1 0 5"/>'),
  recover: svg('<path d="M5 9a8 8 0 1 1-1 5M4 4v5h5"/>'),
  camera: svg('<path d="M3 7h12v10H3zM15 11l6-3v8l-6-3z"/>'),
  lights: svg('<path d="M12 5h-1a7 7 0 0 0 0 14h1zM16 7h5M16 12h5M16 17h5"/>'),
};

// id, label, icon, how the on-screen control behaves
const PADS = [
  ['throttle', 'Gas'], ['brake', 'Brake'], ['drift', 'Drift'], ['boost', 'Boost'],
  ['honk', 'Horn', 'horn'], ['recover', 'Flip upright', 'recover'],
  ['camera', 'Change camera', 'camera'], ['lights', 'Headlights', 'lights'],
  ['left', 'Steer left', 'left'], ['right', 'Steer right', 'right'],
  ['front', 'Front tilt', 'front'], ['back', 'Back tilt', 'back'],
];
const ICON_ONLY = new Set(['honk', 'recover', 'camera', 'lights', 'left', 'right', 'front', 'back']);

export class Input {
  constructor(canvas, uiRoot) {
    this.canvas = canvas;
    this.root = uiRoot || document.body;
    this.options = { touchSteer: 'stick', invertPitch: false };
    this.enabled = true;
    this.isTouch = false;
    this.lastDevice = 'keyboard'; // 'keyboard' | 'touch' | 'gamepad'
    this.keys = new Set();
    this.acts = new Map();        // pointerId -> held data-act (HUD buttons)
    this.pressed = new Set();     // edge actions waiting for the next poll
    this.touches = new Map();     // pointerId -> {kind:'stick'|'look'|'pads', ...}
    this.held = new Set();        // pads under a finger
    this.mouse = null;
    this.look = { x: 0, y: 0, tx: 0, ty: 0, active: false };
    this.free = { yaw: 0, pitch: 0, idle: 9 };   // mouse look, radians away from the car's own view
    this.locked = false; this.unlocking = false;
    this.airborne = false; this.airFor = 0; this.airOn = false;
    this.padPrev = {}; this.last = 0;
    this.out = {
      throttle: 0, steer: 0, drift: false, boost: false, pitch: 0, roll: 0, repair: false, recover: false,
      honk: false, back: false, lookX: 0, lookY: 0, camera: false, lights: false, pause: false,
    };
    this.ac = new AbortController();
    this._buildTouch();
    this._listen();
    let coarse = false;
    try { coarse = matchMedia('(pointer: coarse)').matches; } catch { /* old browser */ }
    this._device(coarse ? 'touch' : 'keyboard');
  }

  // ---- public ----
  setOptions(o = {}) {
    if (o.touchSteer === 'stick' || o.touchSteer === 'buttons') this.options.touchSteer = o.touchSteer;
    if (typeof o.invertPitch === 'boolean') this.options.invertPitch = o.invertPitch;
    if (Number.isFinite(o.lookSpeed)) this.options.lookSpeed = clamp(o.lookSpeed, 0.2, 4);
    if (typeof o.invertLook === 'boolean') this.options.invertLook = o.invertLook;
    if (this.layer.dataset.steer !== this.options.touchSteer) {
      this.releaseAll();
      this.layer.dataset.steer = this.options.touchSteer;
    }
  }
  setEnabled(b) { this.enabled = !!b; this.layer.hidden = !this.enabled; if (!b) this.releaseAll(); }
  setAirborne(b) { this.airborne = !!b; }

  releaseAll() {
    this.keys.clear(); this.acts.clear(); this.pressed.clear(); this.touches.clear();
    this.free.yaw = this.free.pitch = 0; this.look.active = false; this.look.tx = this.look.ty = 0;
    this._syncPads(); this._drawStick(null);
  }

  poll() {
    const now = performance.now();
    const dt = clamp((now - this.last) / 1000, 0, 0.1); this.last = now;
    const o = this.out, on = this._active();
    // `options` may be assigned directly, so keep the layer in step
    if (this.layer.dataset.steer !== this.options.touchSteer) this.setOptions({ ...this.options });

    this.airFor = this.airborne ? this.airFor + dt : 0;
    const air = this.airFor > AIR_DELAY;
    const tilt = air ? clamp((this.airFor - AIR_DELAY) / AIR_RAMP, 0.15, 1) : 0;
    if (air !== this.airOn) { this.airOn = air; this.layer.classList.toggle('tilting', air); this.stickLabel.textContent = air ? 'Tilt' : 'Steer'; }

    let throttle = 0, steer = 0, pitch = 0, roll = 0, drift = false, boost = false, honk = false, back = false, gx = 0, gy = 0;
    if (on) {
      const k = this.keys, p = this.held;
      const y = (k.has('up') ? 1 : 0) - (k.has('down') ? 1 : 0);
      throttle = y + (p.has('throttle') ? 1 : 0) - (p.has('brake') ? 1 : 0);
      steer = (k.has('right') ? 1 : 0) - (k.has('left') ? 1 : 0);
      pitch = y; roll = (k.has('rollR') ? 1 : 0) - (k.has('rollL') ? 1 : 0);
      drift = k.has('drift') || p.has('drift');
      boost = k.has('boost') || p.has('boost');
      honk = k.has('honk') || p.has('honk') || [...this.acts.values()].includes('honk');

      back = k.has('back');
      const side = (p.has('right') ? 1 : 0) - (p.has('left') ? 1 : 0);
      if (air) { roll += side; pitch += (p.has('front') ? 1 : 0) - (p.has('back') ? 1 : 0); } else steer += side;
      for (const t of this.touches.values()) {
        if (t.kind !== 'stick') continue;
        if (air) { roll += curve(t.x); pitch += curve(-t.y); } else steer += curve(t.x);
      }

      const g = this._gamepad();
      if (g) {
        const ax = i => dead(g.axes[i] || 0), bt = i => g.buttons[i]?.value || (g.buttons[i]?.pressed ? 1 : 0);
        const lx = ax(0), ly = ax(1);
        steer += lx; pitch += -ly; throttle += bt(7) - bt(6);
        roll += bt(5) - bt(4);
        boost ||= bt(0) > 0.5; drift ||= bt(2) > 0.5; honk ||= bt(10) > 0.5; back ||= bt(13) > 0.5;
        this._padEdge(g, 3, 'repair'); this._padEdge(g, 1, 'recover'); this._padEdge(g, 11, 'camera');
        this._padEdge(g, 12, 'lights'); this._padEdge(g, 9, 'pause');
        gx = ax(2); gy = -ax(3);
        if (lx || ly || gx || gy || g.buttons.some(b => b.pressed)) this._device('gamepad');
      }
    }
    o.throttle = clamp(throttle, -1, 1); o.steer = clamp(steer, -1, 1);
    o.pitch = clamp(pitch, -1, 1) * tilt * (this.options.invertPitch ? -1 : 1) || 0;
    o.roll = clamp(roll, -1, 1) * tilt || 0;
    o.lean = air ? 0 : clamp(roll, -1, 1) || 0;   // leaning on the wheels, for launching off barriers and kerbs
    o.drift = drift; o.boost = boost; o.honk = honk; o.back = back;

    const l = this.look, ease = 1 - Math.exp(-(l.active || gx || gy ? 22 : 6) * dt);
    l.x += ((l.active ? l.tx : gx) - l.x) * ease; l.y += ((l.active ? l.ty : gy) - l.y) * ease;
    if (Math.abs(l.x) < 1e-3) l.x = 0; if (Math.abs(l.y) < 1e-3) l.y = 0;
    o.lookX = l.x; o.lookY = l.y;
    this._freeLook(dt, Math.abs(o.throttle) > 0.1);
    o.freeYaw = this.free.yaw; o.freePitch = this.free.pitch;

    for (const a of EDGE) o[a] = on && this.pressed.has(a);
    this.pressed.clear();
    return o;
  }

  dispose() { this.ac.abort(); this.layer.remove(); }

  // ---- internals ----
  _active() { const s = this.root.dataset?.screen; return this.enabled && (!s || s === 'game'); }

  _device(d) {
    if (this.lastDevice === d && this._deviceSet) return;
    this._deviceSet = true; this.lastDevice = d; this.isTouch = d === 'touch';
    this.root.classList.toggle('is-touch', this.isTouch);
    this.root.classList.toggle('is-pad', d === 'gamepad');
  }

  _listen() {
    const opt = { signal: this.ac.signal }, hard = { signal: this.ac.signal, passive: false };
    const typing = e => { const t = e.target; return !!t?.closest?.('input,textarea,select,[contenteditable]'); };
    addEventListener('keydown', e => {
      const a = KEYS[e.code];
      if (!a || !this._active() || typing(e) || e.ctrlKey || e.metaKey || e.altKey) return;
      e.preventDefault();
      if (e.repeat) return;
      this._device('keyboard');
      if (EDGE.has(a)) this.pressed.add(a); else this.keys.add(e.code), this.keys.add(a);
    }, opt);
    addEventListener('keyup', e => {
      const a = KEYS[e.code];
      if (!a) return;
      if (this._active() && !typing(e)) e.preventDefault(); // Space must not click a focused HUD button
      this.keys.delete(e.code);
      // W and Up share an action: only let go when neither is down
      if (!Object.keys(KEYS).some(c => KEYS[c] === a && this.keys.has(c))) this.keys.delete(a);
    }, opt);
    const drop = () => this.releaseAll();
    addEventListener('blur', drop, opt);
    addEventListener('pagehide', drop, opt);
    document.addEventListener('visibilitychange', () => { if (document.hidden) drop(); }, opt);
    addEventListener('pointerdown', e => { if (e.pointerType === 'touch') this._device('touch'); }, { ...opt, capture: true });

    // HUD buttons, wherever ui.js puts them
    this.root.addEventListener('pointerdown', e => {
      const b = e.target.closest?.('[data-act]');
      if (!b || !this._active()) return;
      const a = b.dataset.act;
      if (EDGE.has(a)) this.pressed.add(a); else this.acts.set(e.pointerId, a);
      if (e.pointerType !== 'mouse') e.preventDefault();
    }, opt);

    // moving the mouse looks around; a click hides the pointer so it can turn without end, Esc brings it back
    this.canvas?.addEventListener('click', e => { if (e.pointerType !== 'touch') this.lockMouse(); }, opt);
    addEventListener('pointermove', e => {
      if (e.pointerType !== 'mouse' || !this._active()) return;
      const s = 0.0024 * (this.options.lookSpeed || 1), f = this.free;
      const mx = clamp(e.movementX || 0, -220, 220), my = clamp(e.movementY || 0, -220, 220);
      if (!mx && !my) return;
      f.yaw += mx * s; f.pitch = clamp(f.pitch - my * s * (this.options.invertLook ? -1 : 1), -1, 0.7); f.idle = 0;
      if (f.yaw > Math.PI) f.yaw -= Math.PI * 2; else if (f.yaw < -Math.PI) f.yaw += Math.PI * 2;
    }, opt);
    document.addEventListener('pointerlockchange', () => {
      const on = !!document.pointerLockElement;
      if (!on && this.locked && !this.unlocking && this._active()) this.pressed.add('pause'); // Esc is swallowed by the browser while locked
      this.locked = on; this.unlocking = false;
    }, opt);
    const end = e => {
      this.acts.delete(e.pointerId);
      if (this.touches.has(e.pointerId)) this._touchEnd(e);
    };
    addEventListener('pointerup', end, opt);
    addEventListener('pointercancel', end, opt);

    // the on-screen controls
    const L = this.layer;
    L.addEventListener('pointerdown', e => this._touchStart(e), opt);
    L.addEventListener('pointermove', e => this._touchMove(e), opt);
    L.addEventListener('contextmenu', e => e.preventDefault(), opt);
    for (const t of ['touchstart', 'touchmove']) L.addEventListener(t, e => { if (e.cancelable) e.preventDefault(); }, hard);
    // iOS pinch
    for (const t of ['gesturestart', 'gesturechange']) document.addEventListener(t, e => e.preventDefault(), hard);
  }

  _buildTouch() {
    const L = this.layer = document.createElement('div');
    L.className = 'touch'; L.dataset.steer = this.options.touchSteer; L.setAttribute('aria-hidden', 'true');
    this.stick = document.createElement('div'); this.stick.className = 'stick';
    this.knob = document.createElement('div'); this.knob.className = 'knob';
    this.stickLabel = document.createElement('span'); this.stickLabel.textContent = 'Steer';
    this.knob.append(this.stickLabel); this.stick.append(this.knob); L.append(this.stick);
    this.pads = {};
    for (const [id, label, icon] of PADS) {
      const b = document.createElement('div');
      b.className = 'pad pad-' + id; b.dataset.pad = id; b.title = label;
      if (ICON_ONLY.has(id)) b.innerHTML = ICON[icon]; else { const s = document.createElement('span'); s.textContent = label; b.append(s); }
      this.pads[id] = b; L.append(b);
    }
    this.root.append(L);
  }

  _hit(x, y) { // every pad within reach of the finger
    const out = [];
    for (const id in this.pads) {
      const r = this.rects[id];
      if (r && x > r.left - SLOP && x < r.right + SLOP && y > r.top - SLOP && y < r.bottom + SLOP) out.push(id);
    }
    return out;
  }
  _measure() {
    this.rects = {};
    for (const id in this.pads) { const r = this.pads[id].getBoundingClientRect(); if (r.width) this.rects[id] = r; }
  }

  _touchStart(e) {
    if (!this._active()) return;
    if (e.pointerType === 'mouse' && e.button) return;
    try { this.layer.setPointerCapture(e.pointerId); } catch { /* synthetic or ended pointer */ }
    if (!this.touches.size) this._measure();
    const x = e.clientX, y = e.clientY, hit = this._hit(x, y);
    let t;
    if (hit.length) t = { kind: 'pads', on: hit };
    else if (this.options.touchSteer === 'stick' && x < innerWidth * 0.46 && ![...this.touches.values()].some(v => v.kind === 'stick')) {
      t = { kind: 'stick', ox: x, oy: y, x: 0, y: 0 };
    } else if (![...this.touches.values()].some(v => v.kind === 'look')) t = { kind: 'look', ox: x, oy: y };
    else t = { kind: 'pads', on: [] };
    this.touches.set(e.pointerId, t);
    if (t.kind === 'pads') {
      for (const id of t.on) if (EDGE.has(id)) this.pressed.add(id);
      this._syncPads();
    }
    if (t.kind === 'stick') this._drawStick(t);
  }
  _touchMove(e) {
    const t = this.touches.get(e.pointerId);
    if (!t) return;
    const dx = e.clientX - t.ox, dy = e.clientY - t.oy;
    if (t.kind === 'look') this._setLook(dx, dy, 170);
    else if (t.kind === 'stick') {
      // the base follows a thumb that wanders past the rim, so steering back responds at once
      const d = Math.hypot(dx, dy), over = d - STICK_R * 1.25;
      if (over > 0) { t.ox += dx / d * over; t.oy += dy / d * over; }
      t.x = clamp((e.clientX - t.ox) / STICK_R, -1, 1); t.y = clamp((e.clientY - t.oy) / STICK_R, -1, 1);
      this._drawStick(t);
    } else { // sliding a thumb from pedal to pedal; one-shot buttons need a fresh tap
      const on = this._hit(e.clientX, e.clientY).filter(id => !EDGE.has(id) || t.on.includes(id));
      if (on.join() !== t.on.join()) { t.on = on; this._syncPads(); }
    }
  }
  _touchEnd(e) {
    const t = this.touches.get(e.pointerId);
    this.touches.delete(e.pointerId);
    if (t.kind === 'look') this.look.active = false;
    else if (t.kind === 'stick') this._drawStick(null);
    else this._syncPads();
  }
  _syncPads() {
    this.held.clear();
    for (const t of this.touches.values()) if (t.kind === 'pads') for (const id of t.on) this.held.add(id);
    for (const id in this.pads) this.pads[id].classList.toggle('on', this.held.has(id));
  }
  _drawStick(t) {
    const s = this.stick.style, k = this.knob.style;
    this.stick.classList.toggle('on', !!t);
    if (!t) { s.transform = ''; k.transform = ''; this.home = null; return; }
    if (!this.home) { // rest position, read once per grab
      s.transform = ''; const r = this.stick.getBoundingClientRect();
      this.home = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }
    s.transform = `translate(${t.ox - this.home.x}px,${t.oy - this.home.y}px)`;
    k.transform = `translate(${t.x * 38}px,${t.y * 38}px)`;
  }
  /** Hide the pointer and take endless mouse movement. Call from a click. */
  lockMouse() {
    if (!this._active() || this.locked || !matchMedia('(any-pointer: fine)').matches) return;
    try { this.canvas?.requestPointerLock?.()?.catch?.(() => {}); } catch { /* not allowed here: the mouse still looks around */ }
  }
  freeMouse() {
    if (!document.pointerLockElement) return;
    this.unlocking = true;
    try { document.exitPointerLock(); } catch { /* already free */ }
  }
  _freeLook(dt, driving) { // swings back behind the car once the mouse has rested for a moment
    const f = this.free;
    f.idle += dt;
    if (f.idle > 1.6 && driving) { const k = Math.exp(-3 * dt); f.yaw *= k; f.pitch *= k; }
  }
  _setLook(dx, dy, range) {
    const l = this.look; l.active = true;
    l.tx = clamp(dx / range, -1, 1); l.ty = clamp(-dy / range, -1, 1);
  }
  _gamepad() {
    try { for (const g of navigator.getGamepads?.() || []) if (g && g.connected && g.axes.length >= 2) return g; } catch { /* blocked by the frame */ }
    return null;
  }
  _padEdge(g, i, act) {
    const d = !!g.buttons[i]?.pressed;
    if (d && !this.padPrev[i]) this.pressed.add(act);
    this.padPrev[i] = d;
  }
}

const dead = v => (Math.abs(v) < 0.14 ? 0 : (v - Math.sign(v) * 0.14) / 0.86);
const curve = v => { const a = Math.abs(v); return a < 0.06 ? 0 : Math.sign(v) * Math.pow((a - 0.06) / 0.94, 1.25); };
