// Real recordings (./sounds, credited in manifest.json) with synthesised extras. Every call is safe before unlock,
// without WebAudio, with files missing, and with odd arguments.
//
// unlock() builds the graph from a gesture. Files load on demand: your car first, then the shared sounds, then each
// new car as it comes near. Until a car's loops are in, a synthesised engine stands in.
// Continuous sounds sit on fixed gain nodes that glide; one-shots build a few nodes that disconnect when they end.
//
// play(name, {pos:[x,y,z]|{x,y,z}, power:0..1}) names:
//   smash collapse {kind:'shop'|'brick'|'concrete'|'wood'}  launch
//   crossing_bell train_horn trick explode splat thud bridge_bell
//   impact glass detach land boost repair click back beep start go caught tag win lose join

const HAZ = 4, REACH = { bus: 90, ball: 70, bridge: 150, train: 190, fan: 85, crossing: 95 }; // m
const VOICES = 4, HORNS = 4, MAX_SHOTS = 22;
const SKIP = 0.06;           // s cut from each end of a loop: mp3 encoder padding
const LOUD = 0.1;            // level every loop is matched to, measured with the deep bass taken out
// Where a car has no recording near its redline, a real recording of the same kind of engine covers the top.
// rpm is where that recording has the same firing rate (a three fires 1.5 times a turn, a four twice).
const TOP_END = { 6: { file: 'f4_rev.mp3', rpm: 5472 }, 9: { file: 'i4_rev.mp3', rpm: 3032 }, 11: { file: 'i6t_rev.mp3', rpm: 3530 } };
const TURBO = new Set([7, 8]), CRACKLE = new Set([0, 3, 4, 5, 7, 8]);
const TRIM = [1.15, 1.45, 1.05, 1.15, 0.9, 0.78, 0.95, 0.82, 0.86, 1.12, 0.87, 0.95]; // evens the cars out, from rendered drives
const TUNE = [1, 1.06, 1, 0.94, 1.1, 1.03, 1.18, 0.97, 1.05, 1.24, 0.9, 0.86]; // horn pitch per car
const num = (v, d = 0) => (Number.isFinite(v) ? v : d);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const xyz = p => {
  if (!p) return null;
  const a = Array.isArray(p) ? p : [p.x, p.y, p.z];
  return a.every(Number.isFinite) && a.length >= 3 ? a : null;
};

export class Audio2 {
  constructor({ context = null } = {}) {
    this.ctx = null; this.ready = false; this.volume = 0.8; this.heartbeat = true;
    this.shots = 0; this.lastPlay = {}; this.beatAt = 0; this._given = context;
    this.manifest = null; this.files = new Map(); this.bufs = new Map(); this.first = 0; this.queue = []; this.busy = 0;
    this._first = e => { this.unlock(); if (e.type === 'pointerup' && e.target?.closest?.('.ui .stage button:not(:disabled)')) this.play(e.target.closest('.back') ? 'back' : 'click', { power: 0.8 }); };
    try {
      for (const t of ['pointerup', 'touchend', 'keydown']) addEventListener(t, this._first, { passive: true });
      document.addEventListener('visibilitychange', () => {
        if (!this.ctx) return;
        const p = document.hidden ? this.ctx.suspend?.() : this.ctx.resume?.();
        p?.catch?.(() => {});
      });
    } catch { /* no window */ }
  }

  // Call from a gesture. Safe to call again: it also wakes audio that a phone call or tab switch stopped.
  unlock() {
    try {
      if (!this.ctx) {
        const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
        if (!this._given && !AC) return false;
        this.ctx = this._given || new AC({ latencyHint: 'interactive' });
        this._build();
        this.ready = true;
        this._startLoading();
      }
      if (this.ctx.state !== 'running' && this.ctx.resume) this.ctx.resume()?.catch?.(() => {});
      return true;
    } catch { this.ready = false; return false; }
  }

  // Load this car's engine ahead of the rest.
  preload(style) { this.first = num(style) | 0; if (this.manifest) this._engine(this.first, true); }

  // ---- recordings ----
  async _startLoading() {
    try {
      const r = await fetch(new URL('./sounds/manifest.json', import.meta.url)); if (!r.ok) return;
      const m = await r.json(); if (!Array.isArray(m.styles)) return;
      this.manifest = m; this.engines = [];
    } catch { return; } // the synthesised sounds carry on
    this._engine(this.first, true);
    const s = this.manifest.shared || {};
    for (const k of ['siren_wail', 'siren_yelp']) if (s[k]) this._file(s[k], { loop: true, cycle: 0.35 });
    for (const k of ['skid', 'crash_light_1', 'crash_heavy', 'horn_hold', 'horn_big', 'road', 'crash_light_2', 'crash_glass', 'smash_brick_1', 'smash_wood', 'explosion_1', 'explosion_2', 'scrape', 'glass_break_1', 'smash_brick_2', 'rubble', 'collapse', 'collapse_house', 'glass_break_2']) {
      if (s[k]) this._file(s[k], ['skid', 'horn_hold', 'horn_big', 'road'].includes(k) ? { loop: true, cycle: 0.12 } : { start: k === 'collapse' || k === 'collapse_house' || k === 'rubble' ? 0.12 : 0.4 });
    }
  }
  // Fetch and decode two at a time; the result lands in this.bufs under the file name.
  _file(file, how, front = false) {
    if (this.files.has(file)) { if (front) { const i = this.queue.findIndex(q => q[0] === file); if (i > 0) this.queue.unshift(...this.queue.splice(i, 1)); } return; }
    this.files.set(file, 'wait'); this.queue[front ? 'unshift' : 'push']([file, how]); this._pump();
  }
  async _pump() {
    if (this.busy >= 2 || !this.queue.length) return;
    this.busy++; const [file, how] = this.queue.shift();
    try {
      const r = await fetch(new URL('./sounds/' + file, import.meta.url)); if (!r.ok) throw 0;
      const raw = await r.arrayBuffer(), buf = await new Promise((ok, no) => { const p = this.ctx.decodeAudioData(raw, ok, no); p?.then?.(ok, no); }); // old Safari only has the callbacks
      this.bufs.set(file, how.loop ? makeLoop(this.ctx, buf, how.cycle) : trimHit(this.ctx, buf, how.start)); this.files.set(file, 'ok');
    } catch { this.files.set(file, 'failed'); }
    this.busy--; this._pump();
  }
  _shared(k) { return this.bufs.get(this.manifest?.shared?.[k]) || null; }
  // The loops of one car as [{buf, gain, rpm}] sorted by rpm, or null until all of them are ready.
  _engine(style, front = false) {
    const m = this.manifest, S = m?.styles[style]; if (!S || !Array.isArray(S.layers)) return null;
    if (this.engines[style]) return this.engines[style];
    const list = [];
    for (const l of [...S.layers, ...(TOP_END[style] ? [TOP_END[style]] : [])].filter(l => l?.file && l.rpm > 0).sort((a, b) => a.rpm - b.rpm)) {
      if (list.length && l.rpm / list[list.length - 1].rpm < 1.35) list.pop(); // two takes of the same speed add nothing
      list.push(l);
    }
    for (const l of [...list].reverse()) this._file(l.file, { loop: true, cycle: 120 / l.rpm }, front);
    const got = list.filter(l => this.bufs.has(l.file));
    if (!got.length || list.some(l => this.files.get(l.file) === 'wait')) return null;
    return (this.engines[style] = { idle: num(S.idleRpm, 850), red: num(S.redline, 6500), big: S.horn === 'big', layers: got.map(l => ({ ...this.bufs.get(l.file), rpm: l.rpm })) });
  }

  setVolume(v) {
    this.volume = clamp(num(v, 0.8), 0, 1);
    if (this.ready) this._to(this.master.gain, this.volume * this.volume, 0.03);
  }

  setMap(id) { this.map = id === 'speedway' ? id : 'city'; if (this.ready) this._ambience(1.5); }
  _ambience(tau) { const s = this.map === 'speedway'; this._to(this.cityG.gain, s ? 0.07 : 0.16, tau); this._to(this.crowd.gain, s ? 0.075 : 0, tau); }

  // hazards: the map's live list [{kind:'bus'|'ball'|'bridge'|'train'|'fan'|..., position, velocity, radius}]
  //   train: silent unless moving (or radius > 0); tail = its far end, as a point or as a number along the way it runs
  //   crossing {position, on} and fan {position, power 0..1 or radius 0 when off} only make a sound
  // spots: optional second list of the same, for things bots need not avoid
  update(dt, me, vehicles, camera, hazards, spots) {
    if (!this.ready || this.ctx.state !== 'running') return;
    try { this._update(num(dt, 0.016), me || null, vehicles || [], camera, hazards, spots); } catch { /* sound must never stop the game */ }
  }

  play(name, { pos = null, power = 1, kind = '' } = {}) {
    if (!this.ready || this.ctx.state !== 'running') return;
    const make = SHOTS[name], now = this.ctx.currentTime;
    if (!make || this.shots >= MAX_SHOTS || now - (this.lastPlay[name] ?? -1) < (GAP[name] || 0.03)) return;
    this.lastPlay[name] = now;
    try { make(new Shot(this, xyz(pos)), clamp(num(power, 1), 0, 1.5), kind); } catch { /* skip this one */ }
  }

  dispose() {
    try { for (const t of ['pointerup', 'touchend', 'keydown']) removeEventListener(t, this._first); this.ctx?.close?.()?.catch?.(() => {}); } catch { /* already closed */ }
    this.ready = false;
  }

  // ---- graph ----
  _to(param, v, tau = 0.06) { param.setTargetAtTime(num(v), this.ctx.currentTime, tau); }
  _gain(v, to) { const g = this.ctx.createGain(); g.gain.value = v; if (to) g.connect(to); return g; }
  _filter(type, f, q, to) { const n = this.ctx.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = q; if (to) n.connect(to); return n; }
  _loop(buffer, to, rate = 1) {
    const s = this.ctx.createBufferSource(); s.buffer = buffer; s.loop = true; s.playbackRate.value = rate;
    s.connect(to); s.start(0, Math.random() * buffer.duration); return s;
  }
  _panner(ref, rolloff, to, model = 'equalpower') {
    const p = this.ctx.createPanner(); p.panningModel = model; p.distanceModel = 'inverse';
    p.refDistance = ref; p.rolloffFactor = rolloff; p.maxDistance = 600; p.connect(to); return p;
  }
  _place(p, x, y, z, tau = 0.03) {
    if (p.positionX) { this._to(p.positionX, x, tau); this._to(p.positionY, y, tau); this._to(p.positionZ, z, tau); } else p.setPosition(num(x), num(y), num(z));
  }

  _build() {
    const c = this.ctx;
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 5; comp.attack.value = 0.004; comp.release.value = 0.18;
    comp.connect(c.destination);
    this.master = this._gain(this.volume * this.volume, comp);
    this.sfx = this._gain(0.9, this.master);
    this.noise = noiseBuffer(c, 2.7);
    this.engineBuf = engineBuffer(c); this.synth = { buf: this.engineBuf, gain: 0.8, rpm: 1500, synth: true };
    this.squealBuf = squealBuffer(c);

    this.voices = Array.from({ length: VOICES }, () => {
      const pan = this._panner(7, 1.3, this.master);
      const engine = this._gain(0, pan), cut = this._gain(1, engine), tone = this._filter('lowpass', 900, 0.6, cut);
      const squeal = this._gain(0, pan), sq = this._loop(this.squealBuf, squeal);
      const boost = this._gain(0, pan), bf = this._filter('bandpass', 520, 0.6, boost); this._loop(this.noise, bf, 0.8);
      return { pan, engine, cut, tone, squeal, sq, boost, bf, live: new Map(), v: null, rpm: 0, gear: 1, load: 0 };
    });
    this.horns = Array.from({ length: HORNS }, () => {
      const pan = this._panner(16, 0.9, this.master, 'HRTF');
      const g = this._gain(0, pan), f = this._filter('lowpass', 5200, 0.5, g);
      return { pan, g, f, src: null, v: null, until: 0 };
    });
    this.sirens = Array.from({ length: 3 }, () => {
      const pan = this._panner(20, 1.15, this.master), g = this._gain(0, pan), f = this._filter('lowpass', 6000, 0.5, g);
      return { pan, g, f, wail: this._gain(1, f), yelp: this._gain(0, f), src: null, v: null, until: 0, vr: 0, last: 0 };
    });
    this.road = this._gain(0, this.master); this.roadSrc = null;
    // wind and the far city
    this.wind = this._gain(0, this.master); this.windF = this._filter('bandpass', 500, 0.5, this.wind); this._loop(this.noise, this.windF);
    this.cityG = this._gain(0, this.master); this._loop(this.noise, this._filter('lowpass', 210, 0.4, this.cityG), 0.6);
    // grandstands: a voice-band murmur that slowly swells
    this.crowd = this._gain(0, this.master); const swell = this._gain(0.8, this.crowd), lfo = c.createOscillator(), depth = this._gain(0.25, swell.gain); lfo.frequency.value = 0.11; lfo.connect(depth); lfo.start();
    this._loop(this.noise, this._filter('bandpass', 620, 0.9, swell), 0.7); this._loop(this.noise, this._filter('bandpass', 1350, 1.4, this._gain(0.4, swell)), 0.9);
    this._ambience(1.5);
    // buses, wrecking ball, drawbridge: a motor, moving air and a groan, mixed per kind
    this.hazV = Array.from({ length: HAZ }, () => {
      const pan = this._panner(11, 1.2, this.master);
      const motor = this._gain(0, pan), mf = this._filter('lowpass', 420, 0.7, motor), ms = this._loop(this.engineBuf, mf, 0.4);
      const air = this._gain(0, pan), af = this._filter('bandpass', 300, 0.8, air); this._loop(this.noise, af, 0.7);
      const groan = this._gain(0, pan), gf = this._filter('lowpass', 900, 1.2, groan), gs = this._loop(this.squealBuf, gf, 0.2);
      return { pan, motor, mf, ms, air, af, groan, gf, gs, h: null, freeAt: 0 };
    });
  }

  _update(dt, me, cars, camera, hazards, spots) {
    const L = this.ctx.listener, e = camera?.matrixWorld?.elements;
    let ear = me?.position;
    if (e && Number.isFinite(e[12])) {
      ear = { x: e[12], y: e[13], z: e[14] };
      if (L.positionX) {
        for (const [p, v] of [[L.positionX, e[12]], [L.positionY, e[13]], [L.positionZ, e[14]], [L.forwardX, -e[8]], [L.forwardY, -e[9]], [L.forwardZ, -e[10]], [L.upX, e[4]], [L.upY, e[5]], [L.upZ, e[6]]]) this._to(p, v, 0.02);
      } else { L.setPosition(e[12], e[13], e[14]); L.setOrientation(-e[8], -e[9], -e[10], e[4], e[5], e[6]); }
    }
    const d2 = v => {
      const p = v?.position; if (!p || !ear) return 1e9;
      return (p.x - ear.x) ** 2 + (p.y - ear.y) ** 2 + (p.z - ear.z) ** 2;
    };

    // engines: the nearest cars, each keeping its voice while it stays near
    const near = cars.filter(v => v && v.position && Number.isFinite(v.position.x)).map(v => [v === me ? -1 : d2(v), v]).filter(a => a[0] < 140 * 140)
      .sort((a, b) => a[0] - b[0]).slice(0, VOICES).map(a => a[1]);
    for (const s of this.voices) if (s.v && !near.includes(s.v)) {
      s.v = null; for (const l of s.live.values()) l.off ||= this.ctx.currentTime; for (const g of [s.engine, s.squeal, s.boost]) this._to(g.gain, 0, 0.05); s.freeAt = this.ctx.currentTime + 0.2;
    }
    for (const v of near) {
      let s = this.voices.find(o => o.v === v);
      if (!s) {
        s = this.voices.find(o => !o.v && !(o.freeAt > this.ctx.currentTime)); if (!s) continue; // faded out first, so no click
        s.v = v; s.fresh = true; this._place(s.pan, v.position.x, v.position.y, v.position.z, 0.001);
      }
      this._voice(s, v, v === me, dt, me, ear);
    }
    for (const s of this.voices) this._reap(s);

    // horns: any distance matters, this is how seekers find hiders
    const now = this.ctx.currentTime;
    for (const h of this.horns) {
      if (h.v && !(h.v.honk && cars.includes(h.v))) { this._to(h.g.gain, 0, 0.02); h.v = null; h.until = now + 0.15; }
      if (!h.v && h.src && now > h.until) { h.src.stop(); h.src.disconnect(); h.src = null; }
      if (h.v) this._place(h.pan, h.v.position.x, h.v.position.y, h.v.position.z);
    }
    for (const v of cars) {
      if (!v?.honk || !xyz(v.position) || this.horns.some(h => h.v === v)) continue;
      const h = this.horns.find(o => !o.v && o.until < now); if (!h) break;
      h.v = v; const st = num(v.style) | 0, big = this.manifest?.styles[st]?.horn === 'big', rec = this._shared(big ? 'horn_big' : 'horn_hold');
      if (h.src) { h.src.stop(); h.src.disconnect(); }
      if (rec) h.src = this._loop(rec.buf, h.f, TUNE[st] || 1); else { h.src = this.ctx.createOscillator(); h.src.type = 'sawtooth'; h.src.frequency.value = 392 * (TUNE[st] || 1); h.src.connect(h.f); h.src.start(); }
      this._place(h.pan, v.position.x, v.position.y, v.position.z, 0.001);
      this._to(h.g.gain, rec ? rec.gain * 0.75 : 0.3, 0.012);
    }

    this._sirens(cars, me, ear, now, dt);
    this._hazards([...(Array.isArray(hazards) ? hazards : []), ...(Array.isArray(spots) ? spots : [])], ear, now);

    const sp = Math.abs(num(me?.speed)), air = num(me?.airTime) > 0.25;
    this._to(this.wind.gain, clamp((sp - 14) / 45, 0, 1) ** 1.5 * 0.34 + (air ? clamp(sp / 40, 0, 1) * 0.1 : 0), 0.15);
    this._to(this.windF.frequency, 380 + sp * 16, 0.15);
    const road = this._shared('road');
    if (road && !this.roadSrc) this.roadSrc = this._loop(road.buf, this.road);
    if (this.roadSrc) { this._to(this.road.gain, me?.grounded === false || me?.wrecked ? 0 : clamp(sp / 45, 0, 1) * road.gain * 0.3, 0.1); this._to(this.roadSrc.playbackRate, 0.8 + clamp(sp / 55, 0, 1) * 0.6, 0.15); }

    // heartbeat: faster as the other team gets close
    if (this.heartbeat && me && (me.team === 'blue' || me.team === 'red')) {
      const reach = me.team === 'blue' ? 55 : 28;
      let best = 1e9;
      for (const v of cars) if (v && v !== me && v.position && v.team !== me.team && (v.team === 'blue' || v.team === 'red')) {
        const p = v.position, q = me.position; best = Math.min(best, Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z));
      }
      const k = clamp(1 - best / reach, 0, 1);
      if (k > 0 && now >= this.beatAt) { this.beatAt = now + 1.05 - k * 0.6; this._beat(0.25 + k * 0.5); }
    }
  }

  // Police sirens, from recordings of a real one: the slow wail, and the quick yelp while boosting. Pitch bends with the
  // speed at which the car nears or leaves the listener, and distance takes the edge off.
  _sirens(cars, me, ear, now, dt) {
    const W = this._shared('siren_wail'), Y = this._shared('siren_yelp');
    const at = (v) => (v === me ? 0 : Math.hypot(v.position.x - ear.x, v.position.y - ear.y, v.position.z - ear.z));
    const want = ear && W && Y ? cars.filter(v => v?.siren && xyz(v.position)).map(v => [at(v), v]).filter(a => a[0] < 420).sort((a, b) => a[0] - b[0]).slice(0, this.sirens.length).map(a => a[1]) : [];
    for (const s of this.sirens) {
      if (s.v && !want.includes(s.v)) { this._to(s.g.gain, 0, 0.12); s.v = null; s.until = now + 0.7; }
      if (!s.v && s.src && now > s.until) { s.src.forEach(o => { o.stop(); o.disconnect(); }); s.src = null; }
    }
    for (const v of want) {
      let s = this.sirens.find(o => o.v === v);
      if (!s) {
        s = this.sirens.find(o => !o.v && o.until < now); if (!s) continue;
        s.v = v; s.vr = 0; s.last = at(v); s.src ||= [this._loop(W.buf, s.wail), this._loop(Y.buf, s.yelp)];
        this._place(s.pan, v.position.x, v.position.y, v.position.z, 0.001);
      }
      const d = at(v), raw = dt > 0 ? clamp((d - s.last) / dt, -90, 90) : 0; s.last = d; s.vr += (raw - s.vr) * Math.min(1, dt * 6);
      const own = v === me, bend = own ? 1 : 340 / (340 + s.vr);
      for (const o of s.src) this._to(o.playbackRate, bend * (1 + ((num(v.style) % 5) - 2) * 0.012), 0.05); // no two units sound quite the same
      this._to(s.wail.gain, v.boosting ? 0 : W.gain, 0.03); this._to(s.yelp.gain, v.boosting ? Y.gain : 0, 0.03);
      this._to(s.f.frequency, own ? 3200 : 1400 + 6500 * Math.exp(-d / 110), 0.1);
      this._place(s.pan, v.position.x, v.position.y, v.position.z);
      this._to(s.g.gain, own ? 0.28 : 2.1, 0.15);        // your own is there, but never in the way of the engine
    }
  }

  _hazards(list, ear, now) {
    if (!ear) return;
    const live = [], bells = [], wagons = [], far = p => Math.hypot(p.x - ear.x, p.y - ear.y, p.z - ear.z);
    for (const h of list) {
      if (!h || !xyz(h.position)) continue;
      const p = h.position, d = far(p);
      // a map may list a train as one thing with a tail, or wagon by wagon with the engine as a 'bus' on a train's body
      if (h.kind === 'train' || h.body?.userData?.hazard === 'train') { if (h.moving ?? (h.radius > 0 && Math.hypot(num(h.velocity?.x), num(h.velocity?.z)) > 0.5)) wagons.push(h); } else if (h.kind === 'crossing') bells.push({ p, d, on: !!h.on });
      else if (h.kind === 'bridge' && h.radius === 0 && typeof h.bell === 'boolean') bells.push({ p, d, on: !!h.bell }); // a level crossing listed as a bridge that never moves
      else if (d < (REACH[h.kind] || 60) && (h.kind !== 'fan' || fanPower(h))) live.push({ h, p, d });
    }
    if (wagons.length) {
      const t = this._train(wagons), p = alongTrain(t, ear), d = far(p);
      if (d < REACH.train) live.push({ h: t, p, d });
      this._trainHorn(t, bells, now);
    }
    live.sort((x, y) => x.d - y.d); live.length = Math.min(live.length, HAZ);
    this._bell(bells, now);

    for (const s of this.hazV) if (s.h && !live.some(l => l.h === s.h)) this._freeHaz(s, now);
    for (const { h, p, d } of live) {
      const v = h.velocity, speed = v ? Math.min(60, Math.hypot(num(v.x), num(v.y), num(v.z))) : 0;
      const file = h.kind === 'bus' ? 'd4b_idle.mp3' : h.kind === 'train' ? 'd8_idle.mp3' : null, real = file && this.bufs.get(file);
      if (file && !real && this.manifest) this._file(file, { loop: true, cycle: file[1] === '4' ? 120 / 649 : 120 / 602 });
      const mbuf = real ? real.buf : this.engineBuf, gbuf = h.kind === 'train' ? (this.clatterBuf ||= clatterBuffer(this.ctx)) : this.squealBuf;
      let s = this.hazV.find(o => o.h === h);
      if (s && s.ms.buffer !== mbuf) { this._freeHaz(s, now); continue; } // its recording just arrived: fade out, then start again on it
      if (!s) {
        s = this.hazV.find(o => !o.h && o.freeAt < now); if (!s) continue;
        s.h = h; this._place(s.pan, p.x, p.y, p.z, 0.001); s.pan.refDistance = h.kind === 'train' ? 16 : 11; s.gf.frequency.value = h.kind === 'train' ? 3600 : 900;
        // silent here, so sources can change without a click
        if (s.ms.buffer !== mbuf) { s.ms.stop(); s.ms.disconnect(); s.ms = this._loop(mbuf, s.mf); }
        if (s.gs.buffer !== gbuf) { s.gs.stop(); s.gs.disconnect(); s.gs = this._loop(gbuf, s.gf); }
      }
      this._place(s.pan, p.x, p.y, p.z, h.kind === 'train' ? 0.08 : 0.03);
      let motor = 0, rate = 0.4, tone = 420, air = 0, hiss = 300, groan = 0, pitch = 0.2, slow = 0.12;
      if (h.kind === 'bus') {
        if (real) { motor = 0.7 + speed * 0.03; rate = 0.95 + speed * 0.09; tone = 900 + speed * 90; } else { motor = 0.34 + speed * 0.012; rate = 0.32 + speed * 0.026; tone = 320 + speed * 26; }
        air = speed * 0.006;
      } else if (h.kind === 'train') { // diesel at the front, rolling weight and wheel clatter from the nearest wagon
        const front = Math.hypot(h.position.x - ear.x, h.position.z - ear.z) - d;
        motor = (real ? 1.5 : 0.8) / (1 + Math.max(0, front) / 22); rate = real ? 0.62 + speed * 0.012 : 0.3; tone = 620;
        air = clamp(speed / 11, 0, 1.4) * 1.5; hiss = 105 + speed * 4; groan = clamp(speed / 11, 0, 1.3) * 0.75; pitch = clamp(speed / 11, 0.2, 2);
      } else if (h.kind === 'fan') { // a wall of air with the blades beating in it
        const k = fanPower(h); air = k * 1.5; hiss = 210 + k * 230; motor = k * 0.45; rate = 0.2 + k * 0.22; tone = 260; slow = 0.32;
      } else if (h.kind === 'ball') {
        air = clamp((speed - 2) / 12, 0, 1) ** 1.4 * 0.9; hiss = 130 + speed * 22; groan = clamp(1 - speed / 7, 0, 1) * 0.1; pitch = 0.13 + speed * 0.012; // the chain creaks at the ends of the swing
      } else if (h.kind === 'bridge') {
        const moving = h.moving ?? speed > 0.03;
        if (moving) { motor = 0.5; rate = 0.95; tone = 700; groan = 0.07; pitch = 0.16; }
        if ((h.bell ?? moving) && now > (this.bellAt || 0)) { this.bellAt = now + 0.62; this.play('bridge_bell', { pos: p }); }
      } else { air = clamp(speed / 14, 0, 1) * 0.5; hiss = 180 + speed * 18; motor = speed > 0.5 ? 0.16 : 0; rate = 0.7; }
      // the last stretch before out of range fades to nothing, so nothing pops in or out
      const edge = clamp((1 - d / (REACH[h.kind] || 60)) * 4, 0, 1), at = Math.max(slow, h.kind === 'train' ? 0.25 : 0);
      this._to(s.motor.gain, motor * edge, at); this._to(s.ms.playbackRate, rate, 0.15); this._to(s.mf.frequency, tone, 0.15);
      this._to(s.air.gain, air * edge, h.kind === 'ball' ? 0.06 : at); this._to(s.af.frequency, hiss, h.kind === 'fan' ? 0.4 : 0.06); this._to(s.groan.gain, groan * edge, at); this._to(s.gs.playbackRate, pitch, 0.12);
    }
    const t = this.hornShot; if (t) { if (now > t.end) this.hornShot = null; else { const p = t.h.position; this._place(t.pan, p.x, p.y, p.z, 0.08); } }
  }
  // One train out of its wagons: the front end, the back end, and one lasting identity so it keeps its voice.
  _train(wagons) {
    const t = this.train ||= { kind: 'train', position: { x: 0, y: 0, z: 0 }, velocity: { x: 0, y: 0, z: 0 }, tail: null }, v = wagons[0].velocity, vx = num(v?.x), vz = num(v?.z), way = p => p.x * vx + p.z * vz;
    let front = wagons[0].position, back = front;
    for (const w of wagons) for (const e of [w.position, typeof w.tail === 'number' ? (Math.abs(vx) >= Math.abs(vz) ? { x: w.tail, y: w.position.y, z: w.position.z } : { x: w.position.x, y: w.position.y, z: w.tail }) : w.tail]) if (e && Number.isFinite(e.x) && Number.isFinite(e.z)) { if (way(e) > way(front)) front = e; if (way(e) < way(back)) back = e; }
    Object.assign(t.position, { x: front.x, y: front.y, z: front.z }); Object.assign(t.velocity, { x: vx, y: 0, z: vz }); t.tail = { x: back.x, y: back.y, z: back.z }; return t;
  }
  _freeHaz(s, now) { // a fan runs down, a train rolls away; the rest just stops
    const tau = s.h.kind === 'fan' ? 0.4 : s.h.kind === 'train' ? 0.2 : 0.07;
    s.h = null; s.freeAt = now + tau * 7; for (const g of [s.motor, s.air, s.groan]) this._to(g.gain, 0, tau);
  }
  // Two long blasts from the engine as it comes up to a crossing; once as it sets off if the map lists none.
  _trainHorn(h, crossings, now) {
    let m = this.trainRun; if (!m || now - m.seen > 2) m = this.trainRun = { done: new Set(), last: -99, seen: now, hello: false }; m.seen = now;
    const v = h.velocity, sp = Math.hypot(v.x, v.z); if (sp < 1) return;
    let blow = false;
    for (const c of crossings) {
      const ahead = ((c.p.x - h.position.x) * v.x + (c.p.z - h.position.z) * v.z) / sp, key = Math.round(c.p.x) + ',' + Math.round(c.p.z);
      if (ahead > 6 && ahead < sp * 4 && !m.done.has(key)) { m.done.add(key); blow = true; }
    }
    if (!crossings.length && !m.hello) { m.hello = true; blow = true; }
    if (!blow || now - m.last < 8 || this.shots >= MAX_SHOTS) return;
    m.last = now; const s = new Shot(this, xyz(h.position)); if (s.pan) { s.pan.refDistance = 26; s.pan.rolloffFactor = 1.25; } SHOTS.train_horn(s, 1); this.hornShot = { h, pan: s.pan, end: now + 3.6 };
  }
  // The nearest crossing with its lights going rings a steady gong, timed on the audio clock so frames don't shake it.
  _bell(list, now) {
    const c = list.filter(c => c.on && c.d < REACH.crossing).sort((a, b) => a.d - b.d)[0]; if (!c) return;
    if (!(this.gongAt > now - 0.1)) this.gongAt = now + 0.02;
    if (this.gongAt > now + 0.05 || this.shots >= MAX_SHOTS) return;
    const s = new Shot(this, xyz(c.p)); s.t = Math.max(this.gongAt, now + 0.004); SHOTS.crossing_bell(s, clamp((1 - c.d / REACH.crossing) * 4, 0.05, 1)); this.gongAt += 0.36;
  }

  // One car. At most two loops sound at once: the ones recorded nearest below and above the present engine speed.
  _voice(s, v, mine, dt, me, ear) {
    const p = v.position, now = this.ctx.currentTime, style = num(v.style) | 0, E = this._engine(style, mine), dead = v.wrecked || v.hidden;
    this._place(s.pan, p.x, p.y, p.z);
    const speed = Math.abs(num(v.speed)), x = clamp(num(v.rpm, 0.12), 0, 1.05), gear = num(v.gear, 1);
    if (s.fresh) { s.fresh = false; s.rpm = x; s.gear = gear; s.speed = speed; s.load = 0.3; s.shift = 0; }
    // other people's pedals are not sent, so read the load from how the speed changes
    const push = v.mode === 'remote' ? clamp(0.35 + (speed - s.speed) / Math.max(dt, 0.001) * 0.09, 0, 1) : v.boosting ? 1 : clamp(Math.abs(num(v.input?.throttle, 0.4)), 0, 1);
    s.speed = speed;
    const was = s.load; s.load += (push - s.load) * (1 - Math.exp(-dt * 11));
    s.rpm += (x - s.rpm) * (1 - Math.exp(-dt * 24)); // the car already eases it; this only hides network steps
    if (gear > s.gear && s.gear > 0 && speed > 4) { // upshift: the power really drops out for a moment
      s.shift = now + 0.1; const g = s.cut.gain; g.cancelScheduledValues(now); g.setTargetAtTime(0.22, now, 0.012); g.setTargetAtTime(1, now + 0.1, 0.035);
      if (mine && TURBO.has(style) && s.load > 0.5) this._puff(p);
    } else if (mine && was > 0.55 && push < 0.2 && s.rpm > 0.45 && now - (s.lift || 0) > 0.6) { s.lift = now; if (TURBO.has(style)) this._puff(p); }
    if (mine && CRACKLE.has(style) && push < 0.15 && s.rpm > 0.5 && speed > 12 && Math.random() < dt * 9) this._pop(p);
    s.gear = gear;

    const idle = E ? E.idle : 900, red = E ? E.red : 6500, rpm = idle + s.rpm * (red - idle), layers = E ? E.layers : [this.synth];
    let hi = layers.findIndex(l => l.rpm > rpm); if (hi < 0) hi = layers.length;
    const lo = Math.max(0, hi - 1); let mix = 0; // 0 = all lower loop, 1 = all upper
    if (hi > 0 && hi < layers.length) { const mid = Math.log(Math.sqrt(layers[lo].rpm * layers[hi].rpm)), k = clamp((Math.log(rpm) - mid) / 0.3 + 0.5, 0, 1); mix = k * k * (3 - 2 * k); }
    // relative motion bends the pitch a little
    let dop = 1;
    if (!mine && ear && v.velocity) { const dx = ear.x - p.x, dy = ear.y - p.y, dz = ear.z - p.z, d = Math.hypot(dx, dy, dz) || 1, w = me?.velocity, r = ((num(v.velocity.x) - num(w?.x)) * dx + (num(v.velocity.y) - num(w?.y)) * dy + (num(v.velocity.z) - num(w?.z)) * dz) / d; dop = clamp(340 / (340 - clamp(r, -120, 120)), 0.84, 1.2); }
    const want = new Map(); if (!dead) { if (mix < 1) want.set(layers[lo], Math.cos(mix * Math.PI / 2)); if (mix > 0) want.set(layers[hi], Math.sin(mix * Math.PI / 2)); }
    for (const [l, w] of want) {
      let n = s.live.get(l); const rate = clamp(rpm / l.rpm, 0.38, 2.7) * dop;
      if (!n) { const g = this._gain(0, s.tone); n = { g, src: this._loop(l.buf, g, rate), off: 0 }; s.live.set(l, n); }
      n.off = 0; this._to(n.src.playbackRate, rate, 0.025); this._to(n.g.gain, w * l.gain, 0.04);
    }
    for (const [l, n] of s.live) if (!want.has(l) && !n.off) { n.off = now; this._to(n.g.gain, 0, 0.04); }

    const far = ear ? Math.hypot(p.x - ear.x, p.y - ear.y, p.z - ear.z) : 0;
    this._to(s.tone.frequency, Math.min(14000, (900 + s.rpm * 2200 + s.load * s.load * 8500) / (1 + (mine ? 0 : far / 70))), 0.05);
    this._to(s.engine.gain, dead ? 0 : (0.5 + s.rpm * 0.32 + s.load * 0.42) * (E ? TRIM[style] || 1 : 1) * (mine ? 0.85 : 1.35), 0.05);

    const skid = this._shared('skid');
    if (skid && !s.realSkid) { s.realSkid = true; const old = s.sq; s.squeal.gain.cancelScheduledValues(now); s.sq = this._loop(skid.buf, s.squeal); s.skidGain = skid.gain; old.stop(); old.disconnect(); }
    const slip = dead || v.grounded === false ? 0 : clamp((num(v.slip) - 0.25) / 0.6, 0, 1) * clamp(speed / 9, 0, 1);
    this._to(s.squeal.gain, slip * (s.realSkid ? s.skidGain * 0.85 : 0.2), 0.05); this._to(s.sq.playbackRate, (0.84 + slip * 0.12 + clamp(speed / 50, 0, 1) * 0.2) * dop, 0.08);
    this._to(s.boost.gain, v.boosting && !dead ? 0.4 : 0, v.boosting ? 0.05 : 0.12); this._to(s.bf.frequency, v.boosting ? 760 + speed * 8 : 420, 0.2);
  }
  _reap(s) { const now = this.ctx.currentTime; for (const [l, n] of s.live) if (n.off && now - n.off > 0.35) { n.src.stop(); n.src.disconnect(); n.g.disconnect(); s.live.delete(l); } }
  _puff(p) { if (this.shots < MAX_SHOTS) new Shot(this, xyz(p)).hiss('bandpass', 3800, 1500, 1.1, 0.26, 0.1, 0, 0.012); }
  _pop(p) { if (this.shots < MAX_SHOTS) { const s = new Shot(this, xyz(p)); s.hiss('bandpass', r(500, 900), 260, 1.2, 0.05, r(0.12, 0.34)); s.tone('sine', 150, 70, 0.05, 0.15); } }
  _beat(power) {
    if (this.shots >= MAX_SHOTS) return;
    const s = new Shot(this, null);
    s.tone('sine', 62, 40, 0.16, power); s.tone('sine', 54, 36, 0.18, power * 0.7, 0.17);
  }
}

// One-shot: every source is stopped, and the whole chain is dropped when the last one ends.
class Shot {
  constructor(a, pos) {
    this.a = a; this.t = a.ctx.currentTime + 0.004; this.live = 0; this.nodes = [];
    this.out = a._gain(1);
    if (pos) { const p = a._panner(9, 1.1, a.sfx); a._place(p, ...pos, 0.0001); if (p.positionX) { p.positionX.value = pos[0]; p.positionY.value = pos[1]; p.positionZ.value = pos[2]; } this.out.connect(p); this.nodes.push(p); this.pan = p; } else this.out.connect(a.sfx);
    this.nodes.push(this.out); a.shots++;
    this._done = () => { if (--this.live) return; for (const n of this.nodes) { try { n.disconnect(); } catch { /* gone */ } } this.nodes.length = 0; a.shots--; };
  }
  _env(peak, at, len, attack) {
    const g = this.a._gain(0, this.out), p = g.gain;
    p.setValueAtTime(0, at); p.linearRampToValueAtTime(peak, at + attack);
    p.exponentialRampToValueAtTime(Math.max(peak * 0.001, 1e-5), at + len); p.linearRampToValueAtTime(0, at + len + 0.01);
    this.nodes.push(g); return g;
  }
  _run(src, at, len) {
    this.live++; this.nodes.push(src);
    src.onended = this._done;
    if (src.buffer) src.start(at, Math.random() * 2); else src.start(at);
    src.stop(at + len + 0.03);
  }
  tone(type, f0, f1, len, peak, delay = 0, attack = 0.004) {
    const at = this.t + delay, o = this.a.ctx.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f0, at); o.frequency.exponentialRampToValueAtTime(Math.max(f1, 1), at + len);
    o.connect(this._env(peak, at, len, attack)); this._run(o, at, len); return this;
  }
  // a recording; level is what its loudest moment comes out at
  clip(b, level, rate = 1, delay = 0, from = 0, len = b.buf.duration) {
    const at = this.t + delay, s = this.a.ctx.createBufferSource(), g = this.a._gain(level, this.out); s.buffer = b.buf; s.playbackRate.value = rate; s.connect(g); this.nodes.push(g);
    const wall = Math.min(len, b.buf.duration - from) / rate; if (from) { g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(level, at + 0.008); }
    if (from || len < b.buf.duration) { g.gain.setValueAtTime(level, at + wall * 0.6); g.gain.linearRampToValueAtTime(0, at + wall); }
    this.live++; this.nodes.push(s); s.onended = this._done; s.start(at, from); s.stop(at + wall + 0.03); return this;
  }
  hold(type, f, len, peak, delay = 0) { // a steady note with soft ends and a slight sag, for air horns
    const at = this.t + delay, o = this.a.ctx.createOscillator(), lp = this.a._filter('lowpass', 1900, 0.6), g = this.a._gain(0, this.out); o.type = type; lp.connect(g); o.connect(lp); this.nodes.push(lp, g);
    o.frequency.setValueAtTime(f * 0.965, at); o.frequency.linearRampToValueAtTime(f, at + 0.12); o.frequency.setValueAtTime(f, at + len - 0.12); o.frequency.linearRampToValueAtTime(f * 0.97, at + len);
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(peak, at + 0.07); g.gain.setValueAtTime(peak, at + len - 0.14); g.gain.linearRampToValueAtTime(0, at + len); this._run(o, at, len); return this;
  }
  hiss(type, f0, f1, q, len, peak, delay = 0, attack = 0.002) {
    const at = this.t + delay, s = this.a.ctx.createBufferSource(); s.buffer = this.a.noise; s.loop = true;
    const f = this.a._filter(type, f0, q, this._env(peak, at, len, attack)); f.frequency.setValueAtTime(f0, at);
    f.frequency.exponentialRampToValueAtTime(Math.max(f1, 10), at + len); this.nodes.push(f);
    s.connect(f); this._run(s, at, len); return this;
  }
}

const GAP = { crossing_bell: 0.2, train_horn: 3, trick: 0.3, smash: 0.06, collapse: 0.6, launch: 0.2, explode: 0.12, splat: 0.1, thud: 0.08, bridge_bell: 0.3, impact: 0.07, glass: 0.12, detach: 0.1, land: 0.15, boost: 0.25, repair: 0.4, caught: 0.3 };
const r = (a, b) => a + Math.random() * (b - a);
const SHOTS = {
  crossing_bell(s, p) { s.tone('sine', 868, 866, 0.55, 0.34 * p, 0, 0.002); s.tone('sine', 2215, 2208, 0.26, 0.17 * p, 0, 0.001); s.tone('triangle', 1390, 1386, 0.16, 0.08 * p, 0, 0.001); },
  train_horn(s, p) { for (const [at, len] of [[0, 1.05], [1.4, 1.75]]) { for (const f of [277, 349, 415, 523]) s.hold('sawtooth', f, len, 0.17 * p, at); s.hiss('bandpass', 1500, 1300, 0.7, len, 0.06 * p, at, 0.06); } },
  trick(s, p) { [659, 880, 1319].forEach((f, i) => { s.tone('triangle', f, f, i === 2 ? 0.34 : 0.1, 0.2 * p, i * 0.065); s.tone('sine', f * 2, f * 2, 0.12, 0.05 * p, i * 0.065); }); },
  smash(s, p, kind) { // a wall giving way: the break itself, glass or timber on top, then bits landing
    const a = s.a, q = 0.45 + p * 0.45, wood = kind === 'wood', shop = kind === 'shop';
    const main = wood ? a._shared('smash_wood') : a._shared(Math.random() < 0.5 ? 'smash_brick_1' : 'smash_brick_2') || a._shared('smash_brick_1');
    if (main) s.clip(main, q * (shop ? 1.1 : 1.6), r(0.88, 1.1) * (kind === 'concrete' ? 0.78 : 1)); else { s.hiss('lowpass', wood ? 2600 : 1500, 160, 0.7, 0.4, 0.9 * q); }
    s.tone('sine', wood ? 110 : 82, 30, 0.26, (wood ? 0.6 : 0.95) * q);
    if (shop) { const g = a._shared(Math.random() < 0.5 ? 'glass_break_1' : 'glass_break_2') || a._shared('crash_glass'); if (g) s.clip(g, 1.1 * q, r(0.92, 1.12), 0.01); }
    const bits = a._shared('rubble'); if (bits && !wood) s.clip(bits, 0.75 * q, r(0.9, 1.15), 0.09, r(0, 2.5), 1.6); else if (!bits) s.hiss('bandpass', 700, 260, 0.8, 0.8, 0.25 * q, 0.12, 0.05);
  },
  collapse(s, p, kind) { // the fall, a deep rumble under it, then rubble settling
    const a = s.a, b = a._shared(kind === 'wood' || kind === 'brick' ? 'collapse_house' : 'collapse') || a._shared('collapse') || a._shared('collapse_house'), q = 0.6 + p * 0.35;
    if (b) s.clip(b, 0.9 * q, r(0.9, 1.05)); else s.hiss('lowpass', 900, 70, 0.6, 3, 0.9 * q, 0, 0.25);
    s.tone('sine', 58, 24, 2.4, 0.7 * q, 0.1, 0.35); const bits = a._shared('rubble'); if (bits) s.clip(bits, 0.4 * q, r(0.85, 1), 2.1, 0.4, 3.6);
  },
  launch(s, p) { s.tone('sine', 120, 46, 0.14, 0.6 * p + 0.25); s.hiss('bandpass', 420, 1500, 0.7, 0.45, 0.45 + p * 0.35, 0.02, 0.09); },
  explode(s, p) { // a real blast over a synthesised boom, or crack, boom, rolling tail and falling bits
    const b = s.a._shared(Math.random() < 0.5 ? 'explosion_1' : 'explosion_2') || s.a._shared('explosion_1'), a = s.a;
    if (a.map === 'speedway') { const g = a.crowd.gain, t = a.ctx.currentTime; g.setTargetAtTime(0.19, t + 0.15, 0.15); g.setTargetAtTime(0.075, t + 1.4, 1); } // the stands react
    if (b) { s.clip(b, 0.95 * p, r(0.9, 1.08), 0, 0, 5); s.tone('sine', 95, 26, 0.7, 0.55 * p); return; }
    s.hiss('highpass', 1800, 700, 0.5, 0.09, 0.6 * p); s.tone('sine', 120, 24, 0.75, 1.0 * p); s.hiss('lowpass', 2600, 90, 0.6, 1.5, 0.85 * p); s.hiss('lowpass', 420, 60, 0.5, 2.3, 0.6 * p, 0.12, 0.08);
    for (let i = 0; i < 4; i++) { const f = r(500, 1600); s.tone('triangle', f, f * 0.9, 0.1, 0.09 * p, r(0.4, 1.2)); }
  },
  splat(s, p) { s.tone('sine', 130, 48, 0.13, 0.8 * p); s.hiss('lowpass', 1500, 260, 2.2, 0.17, 0.75 * p); s.hiss('bandpass', 900, 420, 3, 0.12, 0.35 * p, 0.05); },
  thud(s, p) { s.tone('sine', 105, 42, 0.17, 0.85 * p); s.hiss('lowpass', 480, 140, 0.7, 0.1, 0.5 * p); },
  bridge_bell(s, p) { s.tone('sine', 1180, 1178, 0.5, 0.3 * p); s.tone('sine', 2790, 2786, 0.22, 0.13 * p); s.tone('triangle', 590, 589, 0.3, 0.1 * p); },
  impact(s, p) { // real crash by strength; otherwise body thud, crumpling panel, a little metal ring
    const a = s.a, hard = p > 0.6 && a._shared('crash_heavy'), b = hard || a._shared(Math.random() < 0.5 ? 'crash_light_1' : 'crash_light_2');
    if (b) {
      s.clip(b, (hard ? 0.55 : 0.3) + p * 0.45, r(0.88, 1.14) * (hard ? 1 : 1.12 - p * 0.2)); s.tone('sine', r(85, 105), 34, 0.18, 0.4 * p);
      if (p > 0.85 && a._shared('crash_glass')) s.clip(a._shared('crash_glass'), 0.3 * p, r(0.95, 1.15), 0.05);
      else if (p > 0.25 && p <= 0.6 && a._shared('scrape')) s.clip(a._shared('scrape'), 0.2 * p, r(0.9, 1.2), 0.04, r(0.8, 5.5), 0.45);
      return;
    }
    s.tone('sine', r(95, 120), 34, 0.16 + p * 0.16, 0.85 * p);
    s.hiss('lowpass', 1200 + p * 2600, 180, 0.7, 0.14 + p * 0.3, 0.9 * p);
    if (p > 0.25) for (const f of [r(410, 520), r(930, 1180), r(1700, 2300)]) s.tone('triangle', f, f * 0.93, r(0.12, 0.35), 0.09 * p, r(0, 0.02));
    if (p > 0.6) s.hiss('bandpass', 700, 240, 1.4, 0.35, 0.5 * p, 0.06);
  },
  glass(s, p) { const b = s.a._shared('crash_glass'); if (b) { s.clip(b, 0.6 * p, r(0.92, 1.15)); return; } s.hiss('highpass', 3200, 5200, 0.7, 0.22, 0.35 * p); for (let i = 0; i < 7; i++) { const f = r(2300, 6200); s.tone('sine', f, f * 0.985, r(0.05, 0.22), 0.07 * p, r(0, 0.26)); } },
  detach(s, p) { const b = s.a._shared('crash_light_2'); if (b) { s.clip(b, 0.45 * p, r(1.15, 1.4)); return; } for (let i = 0; i < 3; i++) { const f = r(260, 700); s.tone('triangle', f, f * 0.8, 0.14, 0.2 * p, i * r(0.07, 0.12)); s.hiss('bandpass', f * 3, f * 2, 2, 0.09, 0.3 * p, i * 0.1); } },
  land(s, p) { s.tone('sine', 78, 28, 0.26, 1.0 * p); s.hiss('lowpass', 520, 90, 0.6, 0.2, 0.7 * p); s.tone('square', 170, 90, 0.05, 0.06 * p, 0.05); },
  boost(s, p) { s.hiss('bandpass', 260, 1900, 0.8, 0.42, 0.7 * p, 0, 0.05); s.tone('sine', 60, 130, 0.3, 0.4 * p, 0, 0.03); },
  repair(s, p) { for (let i = 0; i < 9; i++) { s.hiss('bandpass', 2600, 1900, 5, 0.035, 0.5 * p, i * 0.085); s.tone('square', 210 + i * 14, 160, 0.025, 0.08 * p, i * 0.085); } s.tone('triangle', 880, 875, 0.35, 0.16 * p, 0.95); s.hiss('lowpass', 900, 200, 0.7, 0.1, 0.5 * p, 0.95); },
  click(s, p) { s.tone('triangle', 520, 330, 0.05, 0.22 * p); s.hiss('highpass', 2500, 2500, 0.5, 0.012, 0.12 * p); },
  back(s, p) { s.tone('triangle', 340, 210, 0.06, 0.22 * p); },
  beep(s, p) { s.tone('triangle', 660, 658, 0.13, 0.32 * p); },
  start(s, p) { s.tone('triangle', 392, 390, 0.16, 0.3 * p); s.tone('triangle', 587, 584, 0.34, 0.32 * p, 0.15); },
  go(s, p) { s.tone('triangle', 990, 985, 0.42, 0.34 * p); s.tone('sine', 495, 492, 0.42, 0.25 * p); },
  caught(s, p) { s.tone('sawtooth', 294, 290, 0.14, 0.17 * p); s.tone('sawtooth', 208, 196, 0.42, 0.2 * p, 0.13); s.tone('sine', 90, 45, 0.4, 0.6 * p, 0.13); },
  tag(s, p) { s.tone('triangle', 440, 438, 0.09, 0.3 * p); s.tone('triangle', 660, 657, 0.24, 0.32 * p, 0.09); s.hiss('highpass', 4000, 7000, 0.5, 0.12, 0.12 * p, 0.09); },
  win(s, p) { [392, 494, 587, 784].forEach((f, i) => { s.tone('triangle', f, f, i === 3 ? 0.9 : 0.22, 0.26 * p, i * 0.13); s.tone('sine', f / 2, f / 2, 0.25, 0.16 * p, i * 0.13); }); },
  lose(s, p) { [392, 349, 294].forEach((f, i) => s.tone('triangle', f, f * 0.99, i === 2 ? 0.8 : 0.24, 0.24 * p, i * 0.18)); },
  join(s, p) { s.tone('sine', 523, 523, 0.1, 0.2 * p); s.tone('sine', 784, 784, 0.18, 0.2 * p, 0.09); },
};

// ---- recordings ----
// Level of a loop as a small speaker or an ear hears it: rms after a gentle cut below 150 Hz, capped by its peak.
function loopGain(d, sr) {
  const k = 1 - Math.exp(-6.283 * 150 / sr); let low = 0, e = 0, full = 0, peak = 0;
  for (let i = 0; i < d.length; i++) { low += (d[i] - low) * k; const h = d[i] - low * 0.8; e += h * h; full += d[i] * d[i]; peak = Math.max(peak, Math.abs(d[i])); }
  const heard = Math.sqrt(e / d.length), rms = Math.sqrt(full / d.length);
  return Math.min(LOUD / Math.max(heard, 1e-4), LOUD * 3.2 / Math.max(rms, 1e-4), 0.95 / Math.max(peak, 1e-4));
}
// Cuts the padding off, finds the loop length whose ends match best (a whole number of engine cycles), then
// blends the end into the start, so the seam has no click and no missed beat.
function makeLoop(c, src, cycle) {
  const sr = src.sampleRate, x = src.getChannelData(0), a = Math.floor(SKIP * sr), n = x.length - 2 * a, f = Math.floor(Math.min(0.2 * sr, n * 0.22)), max = n - f;
  if (n < sr * 0.1) return { buf: src, gain: loopGain(x, sr) };
  const score = (L, step) => { let xy = 0, xx = 0, yy = 0; for (let i = 0; i < f; i += step) { const p = x[a + i], q = x[a + L + i]; xy += p * q; xx += p * p; yy += q * q; } return xy / Math.sqrt(xx * yy + 1e-12); };
  let best = max, top = -2; const span = Math.min(Math.floor(cycle * 2.2 * sr), max >> 1);
  for (let L = max; L > max - span; L -= 6) { const s = score(L, 12); if (s > top) { top = s; best = L; } }
  const near = best; for (let L = Math.max(1, near - 6); L <= Math.min(max, near + 6); L++) { const s = score(L, 2); if (s > top) { top = s; best = L; } }
  const rho = Math.max(0, score(best, 1)), buf = c.createBuffer(1, best, sr), d = buf.getChannelData(0);
  for (let i = 0; i < best; i++) {
    if (i >= f) { d[i] = x[a + i]; continue; }
    const t = i / f, u = 1 - t; d[i] = (x[a + i] * t + x[a + best + i] * u) / Math.sqrt(t * t + u * u + 2 * rho * t * u); // keeps the level steady through the blend
  }
  return { buf, gain: loopGain(d, sr), match: rho };
}
// One-shots start 12 ms before the hit itself, scaled so the loudest moment is 1.
function trimHit(c, src, start = 0.4) { // long falls keep their build-up: start is the share of the peak that counts as the beginning
  const sr = src.sampleRate, x = src.getChannelData(0); let peak = 0, at = 0;
  for (let i = 0; i < x.length; i++) peak = Math.max(peak, Math.abs(x[i]));
  while (at < x.length && Math.abs(x[at]) < peak * start) at++;
  const from = Math.max(0, at - Math.floor(0.012 * sr)), n = x.length - from, buf = c.createBuffer(1, n, sr), d = buf.getChannelData(0), fade = 0.004 * sr, tail = Math.min(n / 2, 0.06 * sr);
  for (let i = 0; i < n; i++) d[i] = x[from + i] / (peak || 1) * Math.min(1, i / fade) * Math.min(1, (n - 1 - i) / tail);
  return { buf, gain: 1 };
}

// ---- trains and fans ----
const fanPower = h => clamp(Number.isFinite(h.power) ? h.power : (h.radius ?? 1) > 0 ? 1 : 0, 0, 1);
// The point of a train nearest the ear. It runs along x or z; tail is a point, or a number on that axis.
function alongTrain(h, ear) {
  const p = h.position, v = h.velocity, t = h.tail, k = Math.abs(num(v?.x)) >= Math.abs(num(v?.z)) ? 'x' : 'z', end = typeof t === 'number' ? t : num(t?.[k], p[k]);
  if (!Number.isFinite(end)) return p;
  const q = { x: p.x, y: p.y, z: p.z }; q[k] = clamp(ear[k], Math.min(end, p[k]), Math.max(end, p[k])); return q;
}

// ---- sample building ----
// Wheels over rail joints at 11 m/s: da-dum, da-dum for each pair of wagon ends, never two alike. Wraps, so the loop is seamless.
function clatterBuffer(c) {
  const sr = c.sampleRate, beat = 1.18, n = Math.floor(sr * beat * 3), b = c.createBuffer(1, n, sr), d = b.getChannelData(0);
  for (let w = 0; w < 3; w++) for (const [at, a] of [[0, 1], [0.155, 0.82], [0.41, 0.72], [0.565, 0.9]]) {
    const i0 = Math.floor((w * beat + at + Math.random() * 0.012) * sr), g = a * (0.8 + Math.random() * 0.3), f = 390 + Math.random() * 90, ring = 1450 + Math.random() * 500; let low = 0;
    for (let i = 0; i < sr * 0.13; i++) {
      const t = i / sr, rise = Math.min(1, t / 0.0015); low += (Math.random() * 2 - 1 - low) * 0.3;
      d[(i0 + i) % n] += g * rise * (Math.exp(-t * 48) * Math.sin(6.283 * 88 * t) + 0.55 * Math.exp(-t * 70) * Math.sin(6.283 * f * t) + 0.16 * Math.exp(-t * 55) * Math.sin(6.283 * ring * t) + 0.9 * Math.exp(-t * 85) * low);
    }
  }
  return normalise(b, 0.8);
}
function noiseBuffer(c, secs) {
  const n = Math.floor(c.sampleRate * secs), b = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0), x = Math.floor(c.sampleRate * 0.05);
  for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
  for (let i = 0; i < x; i++) { const t = i / x; d[n - x + i] = d[n - x + i] * Math.sqrt(1 - t) + d[i] * Math.sqrt(t); }
  return b;
}
// Eight slightly uneven firing pulses, each a burst through an exhaust-like resonance. Wraps so the loop is seamless.
function engineBuffer(c) {
  const sr = c.sampleRate, cycle = 0.125, cycles = 6, fires = 8, n = Math.floor(sr * cycle * cycles), b = c.createBuffer(1, n, sr), d = b.getChannelData(0);
  const amp = [1, 0.78, 0.95, 0.7, 1.04, 0.82, 0.9, 0.74], len = Math.floor(sr * 0.045);
  for (let k = 0; k < fires * cycles; k++) {
    const at = Math.floor((k + (k % 2 ? 0.07 : 0)) / (fires * cycles) * n), a = amp[k % fires] * (0.93 + Math.random() * 0.14);
    let low = 0;
    for (let i = 0; i < len; i++) {
      const t = i / sr; low += (Math.random() * 2 - 1 - low) * 0.35;
      const rise = Math.min(1, i / (sr * 0.0008));
      d[(at + i) % n] += a * rise * (Math.exp(-t * 95) * Math.sin(6.283 * 92 * t) + 0.45 * Math.exp(-t * 150) * Math.sin(6.283 * 236 * t) + 0.35 * Math.exp(-t * 120) * low);
    }
  }
  return normalise(b, 0.8);
}
function squealBuffer(c) {
  const sr = c.sampleRate, secs = 2, n = Math.floor(sr * secs), b = c.createBuffer(1, n, sr), d = b.getChannelData(0);
  // whole numbers of cycles per loop keep the seam silent
  const parts = [[1010, 1], [1034, 0.8], [1522, 0.45], [2041, 0.3], [3060, 0.12]].map(([f, a]) => [Math.round(f * secs), a, Math.random() * 6.28]);
  for (let i = 0; i < n; i++) {
    const t = i / n, w = 0.9 * Math.sin(6.283185 * 9 * t) + 0.7 * Math.sin(6.283185 * 31 * t);
    let s = 0; for (const [k, a, ph] of parts) s += a * Math.sin(6.283185307 * k * t + ph + w);
    d[i] = s * (0.75 + 0.25 * Math.sin(6.283185 * 23 * t));
  }
  return normalise(b, 0.7);
}
function normalise(b, to) {
  const d = b.getChannelData(0); let m = 0, avg = 0;
  for (const v of d) avg += v; avg /= d.length;
  for (let i = 0; i < d.length; i++) { d[i] -= avg; m = Math.max(m, Math.abs(d[i])); }
  for (let i = 0; i < d.length; i++) d[i] *= to / m;
  return b;
}
