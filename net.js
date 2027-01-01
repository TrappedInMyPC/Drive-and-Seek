// Lobbies and presence. Everything on the wire is absolute state in room presence
// (last write wins, intermediate values may be skipped), never an event.
//
// Lobby presence keys (one JSON object per peer, <= 4 KiB):
//   j join stamp   h heartbeat   z 1 = tab hidden   n name   y style   d driver   r ready
//   l id of the map this peer has loaded
//   c [seq, carNet]              x extra (match.js: pending tag reports)
//   host only: t host term   m lobby meta   s host state   b [seq, [botIndex, carNet], ...]
// Main room keys: n name, lob advert | absent, h heartbeat.
import { DEFAULT_SETTINGS, CAR_MAX, DRIVERS } from './config.js?v=mydat5n5';

export const MAX_BOTS = 8;
export const MAX_PLAYERS = 12;
export const MAPS = ['city', 'speedway', 'fernandina', 'highway'];
const SEEK_DEFAULT = { city: DEFAULT_SETTINGS.seekTime, speedway: 180, fernandina: DEFAULT_SETTINGS.seekTime, highway: 300 };
const HIDE_DEFAULT = { highway: 10 }, hideDefault = (map) => HIDE_DEFAULT[map] ?? DEFAULT_SETTINGS.hideTime;   // on the highway the head start is ten seconds
const cleanDecals = (v) => (typeof v === 'string' && /^[\w.-]{0,32}$/.test(v) ? v : '');
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'; // no 0 O 1 I L
const CODE_RE = new RegExp(`^[${ALPHABET}]{5}$`);
const TERMINAL = new Set(['revoked', 'not_granted', 'capability_disabled', 'capability_removed']);
const BYTE_LIMIT = 4096;
const BYTE_TARGET = 4000;
const SEND_MS = 67;            // <= 15 presence writes a second in the lobby
const TICK_MS = 250;
const BEAT_MS = 1000;
const STALE_MS = 6000;         // a host silent this long is treated as absent
const GONE_MS = 1000;          // a peer missing this long has left
const HIDDEN_MS = 1500;        // a hidden host hands over a running round after this
const SETTLE_MS = 2500;        // after we slept or reconnected, trust nothing about others' silence
const ADVERT_STALE_MS = 45000;
const MAX_TERM = 2e9;

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isInt = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const intOr = (v, lo, hi, d) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : d);
const enc = new TextEncoder();
export const byteLength = (v) => enc.encode(typeof v === 'string' ? v : JSON.stringify(v)).length;
const fail = (code, message) => Object.assign(new Error(message || code), { code });

export function cleanName(v, max = 16, fallback = 'Driver') {
  if (typeof v !== 'string') return fallback;
  const s = v.slice(0, 200).replace(/\s+/gu, ' ').replace(/\p{C}/gu, '').trim();
  return [...s].slice(0, max).join('').trim() || fallback;
}
export function cleanCode(v) {
  const s = typeof v === 'string' ? v.toUpperCase().replace(/[^0-9A-Z]/g, '') : '';
  return CODE_RE.test(s) ? s : null;
}
// Fields that are missing or unusable come from base. Picking another map brings that map's
// default round length along, unless a length is given or was changed before.
export function cleanSettings(v, base = DEFAULT_SETTINGS) {
  const s = isObj(v) ? v : {};
  const from = MAPS.includes(base.map) ? base.map : 'city';
  const map = MAPS.includes(s.map) ? s.map : from;
  const seekTime = map !== from && base.seekTime === SEEK_DEFAULT[from] ? SEEK_DEFAULT[map] : base.seekTime;
  const hideTime = map !== from && base.hideTime === hideDefault(from) ? hideDefault(map) : base.hideTime;
  return {
    map,
    hideTime: intOr(s.hideTime, 5, 120, hideTime),
    seekTime: intOr(s.seekTime, 30, 900, seekTime),
    seekers: intOr(s.seekers, 0, 8, base.seekers),
    mode: s.mode === 'classic' || s.mode === 'infection' ? s.mode : base.mode,
    bots: intOr(s.bots, 0, MAX_BOTS, base.bots),
    rounds: intOr(s.rounds, 1, 10, base.rounds),
    pulse: typeof s.pulse === 'boolean' ? s.pulse : base.pulse,
  };
}
// A car array may hold finite numbers, booleans, nulls, short strings and nested arrays, nothing else.
export function validCar(v) {
  let left = 120;
  const ok = (a, depth) => {
    if (!Array.isArray(a) || a.length > 64) return false;
    for (const e of a) {
      if (--left < 0) return false;
      if (typeof e === 'number') { if (!(Math.abs(e) < 1e9)) return false; }
      else if (typeof e === 'string') { if (e.length > 200) return false; }
      else if (Array.isArray(e)) { if (depth >= 3 || !ok(e, depth + 1)) return false; }
      else if (e !== null && typeof e !== 'boolean') return false;
    }
    return true;
  };
  return ok(v, 0) && v.length >= 3 && [0, 1, 2].every((i) => typeof v[i] === 'number');
}
export const defaultsFor = (map) => cleanSettings({ map });
function readMeta(v) {
  if (!isObj(v)) return null;
  return {
    name: cleanName(v.n, 24, 'Lobby'), isPublic: v.p === 1,
    max: intOr(v.x, 2, MAX_PLAYERS, MAX_PLAYERS), settings: unpackSettings(v.s),
  };
}
const packSettings = (s) => [s.hideTime, s.seekTime, s.seekers, s.mode === 'classic' ? 1 : 0, s.bots, s.rounds, s.pulse ? 1 : 0, MAPS.indexOf(s.map)];
function unpackSettings(a) {
  if (!Array.isArray(a)) return cleanSettings(null);
  return cleanSettings({
    hideTime: a[0], seekTime: a[1], seekers: a[2], mode: a[3] === 1 ? 'classic' : 'infection',
    bots: a[4], rounds: a[5], pulse: a[6] === 1, map: MAPS[a[7]] || 'city', // older peers send no map
  });
}
const packMeta = (m) => ({ n: m.name, p: m.isPublic ? 1 : 0, x: m.max, s: packSettings(m.settings) });

const realClock = {
  now: () => performance.now(),
  stamp: () => Date.now(),
  setTimeout: (f, ms) => setTimeout(f, ms),
  clearTimeout: (t) => clearTimeout(t),
  setInterval: (f, ms) => setInterval(f, ms),
  clearInterval: (t) => clearInterval(t),
};

export class Net extends EventTarget {
  // opts are for tests: { claude, clock, doc, storage }
  constructor(opts = {}) {
    super();
    this.clock = opts.clock || realClock;
    this._claude = 'claude' in opts ? opts.claude : globalThis.claude;
    this._doc = 'doc' in opts ? opts.doc : globalThis.document;
    try { this._storage = 'storage' in opts ? opts.storage : globalThis.localStorage; } catch { this._storage = null; }
    this.status = 'offline';
    this.reason = 'connecting';       // why offline: connecting | unavailable | reconnecting | <terminal code>
    this.lobbies = [];
    this.lobby = null;
    this.hostState = null;
    this.lastCars = new Map();        // id -> latest car array, own car and bots included
    this.tracksMaps = false;          // true once setSelf({loaded}) has been used
    this.midRound = false;            // set by Match: a hidden host hands over only while true
    this._main = null;
    this._mainRecs = new Map();
    this._ses = null;                 // current lobby session
    this._op = 0;
    this._sid = 0;
    this._leaving = Promise.resolve();
    let stored = null;
    try { stored = this._storage?.getItem('hs-name'); } catch { /* storage blocked */ }
    this.name = cleanName(stored, 16, `Driver ${100 + Math.floor(Math.random() * 900)}`);
    this._self = { style: 0, driver: 0, decals: '', ready: false, loaded: null };
    this._hidden = () => !!this._doc?.hidden;
    this._lastTick = this.clock.now();
    this._timer = this.clock.setInterval(() => this._tick(), TICK_MS);
    this._doc?.addEventListener?.('visibilitychange', () => { this._put({ z: this._hidden() ? 1 : null }); this._tick(); });
  }

  _emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }
  _wait(ms) { return new Promise((r) => this.clock.setTimeout(r, ms)); }
  _timeout(p, ms, code) {
    return new Promise((res, rej) => {
      const t = this.clock.setTimeout(() => rej(fail(code)), ms);
      p.then((v) => { this.clock.clearTimeout(t); res(v); }, (e) => { this.clock.clearTimeout(t); rej(e); });
    });
  }

  // ---- connection -----------------------------------------------------------------
  init() { return (this._init ||= this._doInit()); }

  async _doInit() {
    let ready;
    if (typeof this._claude?.use === 'function') {
      ready = (async () => {
        const room = await this._claude.use('room');
        if (!room) { this._setStatus('offline', 'unavailable'); return; }
        await this._attachMain(room, 'online');
      })();
    } else if (typeof BroadcastChannel === 'function') {
      ready = this._attachMain(new ChannelRoom('main', newPeerId()), 'local');
    } else {
      this._setStatus('offline', 'unavailable');
      return this.status;
    }
    ready = ready.catch((e) => this._setStatus('offline', e?.code || 'unavailable'));
    await Promise.race([ready, this._wait(5800)]);
    return this.status;
  }

  async _attachMain(room, live) {
    this._live = live;
    this._main = room;
    const onError = (e) => { if (TERMINAL.has(e?.code)) this._terminal(e.code); };
    const isUp = () => { try { return room.connected ? !!room.connected() : true; } catch { return false; } };
    try {
      room.onPeers(() => this._readMain(), onError);
      room.onConnection?.((up) => this._mainUp(up), onError);
    } catch (e) { onError(e); }
    this._advertise(true);
    for (let i = 0; i < 50 && this._main === room && !isUp(); i++) await this._wait(100);
    if (this._main === room && isUp()) { this._mainUp(true); this._readMain(); }
  }

  _mainUp(up) {
    if (!this._main) return;
    this.clock.clearTimeout(this._downTimer);
    if (up) {
      this._setStatus(this._live, null);
      this._advertise(true);
    } else {
      this._downTimer = this.clock.setTimeout(() => this._setStatus('offline', 'reconnecting'), 2000);
    }
  }

  _setStatus(status, reason) {
    if (this.status === status && this.reason === reason) return;
    this.status = status;
    this.reason = reason;
    this._emit('status', { status, reason });
  }

  _terminal(code) {
    if (!this._main) return;
    this._main = null;
    this.clock.clearTimeout(this._downTimer);
    this.lobbies = [];
    this._setStatus('offline', code);
    this._emit('lobbies', this.lobbies);
    if (this._ses?.room) this._drop(code);
  }

  // ---- main room: lobby browser -----------------------------------------------------
  _advertise(force = false) {
    if (!this._main) return;
    const l = this.lobby;
    const lob = l && !l.solo && l.isHost && l.isPublic && l.players.size
      ? { code: l.code, name: l.name, host: this.name, count: l.players.size, max: l.max, state: this._lobState || 'lobby', mode: l.settings.mode, map: l.settings.map }
      : null;
    const now = this.clock.now();
    if (lob) this._lobAt = now; // a withdrawn advert is repeated as withdrawn for a minute
    const text = JSON.stringify([this.name, lob]);
    const due = now - (this._advertAt ?? -1e9) > (this._advertEcho > 0 ? 500 : now - this._lobAt < 60000 ? 5000 : 1e12);
    if (!force && text === this._advertText && !due) return;
    if (!force && now - (this._advertAt ?? -1e9) < 500) return; // the next tick picks it up
    this._advertAt = now;
    this._advertEcho = text === this._advertText ? this._advertEcho - 1 : 2;
    this._advertText = text;
    this._mainBeat = ((this._mainBeat || 0) + 1) % 1e6;
    Promise.resolve(this._main.presence({ n: this.name, lob, h: this._mainBeat }))
      .catch((e) => { this._advertText = null; if (TERMINAL.has(e?.code)) this._terminal(e.code); });
  }

  _readMain() {
    if (!this._main) return;
    let peers;
    try { peers = this._main.peers(); } catch { return; }
    if (!Array.isArray(peers)) return;
    const now = this.clock.now();
    const seen = new Set();
    for (const p of peers) {
      if (!p || typeof p.peer !== 'string' || p.kind === 'agent' || p.sameTab) continue;
      seen.add(p.peer);
      let rec = this._mainRecs.get(p.peer);
      if (rec?.obj === p) continue;
      const pr = isObj(p.presence) ? p.presence : {};
      if (!rec) this._mainRecs.set(p.peer, rec = { at: now });
      if (rec.beat !== pr.h) { rec.beat = pr.h; rec.at = now; }
      rec.obj = p;
      const l = isObj(pr.lob) ? pr.lob : null;
      const code = l && cleanCode(l.code);
      rec.lob = code ? {
        code, name: cleanName(l.name, 24, 'Lobby'), host: cleanName(l.host),
        count: intOr(l.count, 1, MAX_PLAYERS, 1), max: intOr(l.max, 2, MAX_PLAYERS, MAX_PLAYERS),
        state: l.state === 'playing' ? 'playing' : 'lobby', mode: l.map === 'speedway' ? 'blowout' : l.mode === 'classic' ? 'classic' : 'infection',
        map: MAPS.includes(l.map) ? l.map : 'city',
      } : null;
    }
    for (const id of this._mainRecs.keys()) if (!seen.has(id)) this._mainRecs.delete(id);
    const best = new Map(); // two hosts may advertise one code during a migration: newest wins
    for (const rec of this._mainRecs.values()) {
      if (!rec.lob || now - rec.at > ADVERT_STALE_MS) continue;
      const o = best.get(rec.lob.code);
      if (!o || rec.at > o.at) best.set(rec.lob.code, rec);
    }
    const list = [...best.values()].map((r) => r.lob).sort((a, b) => (a.code < b.code ? -1 : 1));
    const text = JSON.stringify(list);
    if (text === JSON.stringify(this.lobbies)) return;
    this.lobbies = list;
    this._emit('lobbies', list);
  }

  // ---- entering and leaving -----------------------------------------------------------
  setName(s) {
    this.name = cleanName(s, 16, this.name);
    try { this._storage?.setItem('hs-name', this.name); } catch { /* storage blocked */ }
    this._put({ n: this.name });
    this._advertise();
    this._refresh();
  }

  async createLobby({ name, isPublic = true, max = 8, settings } = {}) {
    const op = await this._begin();
    for (let tries = 0; tries < 4; tries++) {
      let code = '';
      for (let i = 0; i < 5; i++) code += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
      const room = await this._joinRoom(code, op);
      if (this._members(room).length) { this._quit(room); continue; } // code already in use
      const ses = this._open(room, code, {
        name: cleanName(name, 24, `${[...this.name].slice(0, 16).join('')}'s lobby`), isPublic: !!isPublic,
        max: intOr(max, 2, MAX_PLAYERS, 8), settings: cleanSettings(settings),
      }, this.clock.stamp());
      this._claim(ses);
      this._tick();
      return this.lobby;
    }
    throw fail('unavailable');
  }

  async joinLobby(input) {
    const code = cleanCode(input);
    if (!code) throw fail('not_found');
    if (this._ses?.room && this._ses.code === code) return this.lobby;
    const op = await this._begin();
    const room = await this._joinRoom(code, op);
    const bail = (c) => { this._quit(room); throw fail(c); };
    // Wait for a member with lobby data; the clock starts once the room is connected.
    let members = [], waited = 0;
    for (let total = 0; total < 8000; total += 100) {
      members = this._members(room);
      if (members.some((m) => m.term && m.meta)) break;
      if (waited >= 2500) break;
      if (!room.connected || room.connected()) waited += 100;
      await this._wait(100);
      if (op !== this._op) bail('cancelled');
    }
    if (!members.length) bail('not_found');
    await this._wait(500); // the first roster delivery is partial
    if (op !== this._op) bail('cancelled');
    members = this._members(room);
    if (!members.length) bail('not_found');
    const host = members.filter((m) => m.term).sort(byClaim)[0];
    const meta = host?.meta || members.find((m) => m.meta)?.meta
      || { name: 'Lobby', isPublic: false, max: MAX_PLAYERS, settings: cleanSettings(null) };
    if (members.length >= meta.max) bail('full');
    const stamp = Math.max(this.clock.stamp(), ...members.map((m) => m.stamp + 1)); // always sorts after who was here
    const ses = this._open(room, code, meta, stamp);
    // Someone else may have taken the last place in the same moment.
    for (let i = 0; i < 5; i++) {
      await this._wait(120);
      if (this._ses !== ses) throw fail(ses.reason === 'full' ? 'full' : 'cancelled');
    }
    return this.lobby;
  }

  createSolo(settings) {
    this._op++;
    if (this._ses) this._drop('replaced');
    const s = cleanSettings(settings, { ...DEFAULT_SETTINGS, bots: 5 });
    s.bots = Math.max(1, s.bots);
    this._open(null, '', { name: 'Solo', isPublic: false, max: 1, settings: s }, 0);
    return this.lobby;
  }

  async leaveLobby() {
    this._op++;
    if (this._ses) this._drop('left');
    await this._leaving;
  }

  // Host only. Extra to the spec: edit the open lobby.
  updateLobby({ name, isPublic, max, settings } = {}) {
    const ses = this._ses;
    if (!ses || !this.lobby.isHost) return false;
    const m = ses.meta;
    if (isObj(settings) && MAPS.includes(settings.map) && settings.map !== m.settings.map
      && settings.seekTime === m.settings.seekTime && settings.seekTime === SEEK_DEFAULT[m.settings.map]) {
      settings = { ...settings, seekTime: undefined }; // a whole form sent back with only the map changed
    }
    ses.meta = {
      name: name === undefined ? m.name : cleanName(name, 24, m.name),
      isPublic: isPublic === undefined ? m.isPublic : !!isPublic && !!ses.room,
      max: ses.room ? Math.max(this.lobby.players.size, intOr(max, 2, MAX_PLAYERS, m.max)) : 1,
      settings: cleanSettings(settings, m.settings),
    };
    if (!ses.room) ses.meta.settings.bots = Math.max(1, ses.meta.settings.bots);
    this._put({ m: packMeta(ses.meta) });
    this._refresh();
    this._advertise();
    return true;
  }

  async _begin() {
    if (!this._main || this.status === 'offline') throw fail('unavailable');
    const op = ++this._op;
    if (this._ses) this._drop('replaced');
    await this._leaving;
    if (op !== this._op) throw fail('cancelled');
    return op;
  }

  async _joinRoom(code, op) {
    let room, late = false;
    try {
      const p = Promise.resolve(this._main.join(`hs-${code.toLowerCase()}`));
      p.then((r) => { if (late) this._quit(r); }, () => {});
      room = await this._timeout(p, 8000, 'unavailable');
    } catch (e) {
      late = true;
      if (TERMINAL.has(e?.code)) this._terminal(e.code);
      throw fail('unavailable', e?.message);
    }
    if (op !== this._op) { this._quit(room); throw fail('cancelled'); }
    return room;
  }

  _quit(room) {
    this._leaving = Promise.race([
      Promise.resolve().then(() => room.leave()).catch(() => {}), this._wait(2000),
    ]);
  }

  _members(room) {
    let peers = [];
    try { peers = room.peers(); } catch { /* not ready */ }
    const out = [];
    for (const p of peers || []) {
      if (!p || p.sameTab || p.kind === 'agent' || typeof p.peer !== 'string') continue;
      const m = readMember(p);
      if (m.stamp) out.push(m);
    }
    return out;
  }

  _open(room, code, meta, stamp) {
    const now = this.clock.now();
    const ses = this._ses = {
      sid: ++this._sid, room, code, meta, stamp, recs: new Map(), term: 0, topTerm: 0, hostId: null,
      mine: {}, dirty: {}, sentAt: -1e9, beat: 0, beatAt: now, carSeq: 0, calmUntil: 0, upAt: now, me: 'solo', unsub: [],
    };
    this.hostState = null;
    this.lastCars.clear();
    this._lobState = 'lobby';
    if (room) {
      ses.me = this._myId(room);
      ses.calmUntil = now + 800;
      this._put({ j: stamp, h: 0, n: this.name, y: this._self.style, d: this._self.driver, k: this._self.decals || null, r: this._self.ready ? 1 : null, l: this._self.loaded, z: this._hidden() ? 1 : null });
      const onError = (e) => { if (this._ses === ses && TERMINAL.has(e?.code)) this._terminal(e.code); };
      try {
        ses.unsub.push(room.onPeers(() => { if (this._ses === ses) this._ingest(); }, onError));
        ses.unsub.push(room.onConnection?.((up) => { if (up) ses.calmUntil = this.clock.now() + SETTLE_MS; }, onError));
      } catch (e) { onError(e); }
      this._ingest();
    } else {
      ses.hostId = 'solo';
      this._refresh();
    }
    return ses;
  }

  _myId(room) {
    for (const r of [room, this._main]) {
      try { const p = r?.peers().find((q) => q.sameTab); if (p) return p.peer; } catch { /* not ready */ }
    }
    return null;
  }

  _drop(reason) {
    const ses = this._ses;
    if (!ses) return;
    ses.reason = reason;
    this._ses = null;
    this.clock.clearTimeout(ses.timer);
    for (const u of ses.unsub) { try { u?.(); } catch { /* already gone */ } }
    if (ses.room) this._quit(ses.room);
    this.lobby = null;
    this.hostState = null;
    this.lastCars.clear();
    this._self.ready = false;
    this._advertise(true);
    this._emit('left', { reason, code: ses.code });
    this._emit('lobby', null);
    this._emit('players', new Map());
  }

  // ---- outgoing presence -----------------------------------------------------------
  // loaded: id of the map in memory, or null while switching. It outlives the lobby, so it can be set at any time.
  setSelf({ style, driver, decals, ready, loaded } = {}) {
    if (decals !== undefined) this._self.decals = cleanDecals(decals);
    if (style !== undefined) this._self.style = intOr(style, 0, CAR_MAX - 1, 0);
    if (driver !== undefined) this._self.driver = intOr(driver, 0, DRIVERS.length - 1, 0);
    if (ready !== undefined) this._self.ready = !!ready;
    if (loaded !== undefined) { this._self.loaded = MAPS.includes(loaded) ? loaded : null; this.tracksMaps = true; }
    this._put({ y: this._self.style, d: this._self.driver, k: this._self.decals || null, r: this._self.ready ? 1 : null, l: this._self.loaded });
    this._refresh();
  }
  setChat(v) { this._put({ g: v ?? null }); }   // [[seq, line], ...] newest last
  setExtra(v) { this._put({ x: v ?? null }); }
  setHostState(obj) {
    if (!this.lobby?.isHost) return;
    this.hostState = obj ?? null;
    this._put({ s: this.hostState });
  }
  setLobbyState(state) { this._lobState = state; this._advertise(); }

  // True when a new car snapshot would go out now; lets the caller skip getNet() on other frames.
  get carsDue() {
    const ses = this._ses;
    return !!ses && this.clock.now() - (ses.carAt ?? -1e9) >= SEND_MS - 4;
  }
  sendCars(car, bots) {
    const ses = this._ses;
    if (!ses || !this.carsDue) return;
    ses.carAt = this.clock.now();
    ses.carSeq = (ses.carSeq + 1) % 1e6;
    const patch = { c: null };
    if (validCar(car)) { this.lastCars.set(ses.me, car); patch.c = [ses.carSeq, car]; }
    if (this.lobby.isHost) {
      const list = [];
      for (const b of Array.isArray(bots) ? bots : []) {
        const i = botIndex(b?.id);
        if (i < 0 || !validCar(b.net)) continue;
        this.lastCars.set(b.id, b.net);
        list.push([i, b.net]);
      }
      patch.b = list.length ? [ses.carSeq, ...list] : null;
    }
    this._put(patch);
  }

  _put(patch) {
    const ses = this._ses;
    if (!ses?.room) return;
    let any = false;
    for (const k in patch) {
      const v = patch[k];
      if (v === null ? !(k in ses.mine) : JSON.stringify(v) === JSON.stringify(ses.mine[k])) continue;
      if (v === null) delete ses.mine[k]; else ses.mine[k] = v;
      ses.dirty[k] = v;
      any = true;
      if (k !== 'c' && k !== 'b' && k !== 'h') ses.echo = 2; // say it again soon, in case this one is lost
    }
    if (any) this._schedule(ses);
  }

  _schedule(ses) {
    if (ses.timer) return;
    const wait = Math.max(0, ses.sentAt + SEND_MS - this.clock.now());
    // Even an immediate send waits for a macrotask, so one logical change goes out whole.
    ses.timer = this.clock.setTimeout(() => { ses.timer = 0; if (this._ses === ses) this._flush(ses); }, wait);
  }

  _flush(ses) {
    // Bot cars are the only bulky optional part: shed them if names or states ever ran long.
    while (ses.mine.b && byteLength(ses.mine) > BYTE_TARGET) {
      ses.mine.b = ses.mine.b.length > 2 ? ses.mine.b.slice(0, -1) : undefined;
      if (!ses.mine.b) delete ses.mine.b;
      ses.dirty.b = ses.mine.b ?? null;
    }
    const patch = ses.dirty;
    ses.dirty = {};
    if (!Object.keys(patch).length) return;
    ses.sentAt = this.clock.now();
    Promise.resolve().then(() => ses.room.presence(patch)).catch((e) => {
      if (this._ses !== ses) return;
      if (TERMINAL.has(e?.code)) { this._terminal(e.code); return; }
      // Not applied: put the keys back unless something newer replaced them. The heartbeat resends.
      for (const k in patch) if (!(k in ses.dirty)) ses.dirty[k] = ses.mine[k] ?? null;
    });
  }

  // ---- incoming presence --------------------------------------------------------------
  _ingest() {
    const ses = this._ses;
    if (!ses?.room) return;
    let peers;
    try { peers = ses.room.peers(); } catch { return; }
    if (!Array.isArray(peers)) return;
    const now = this.clock.now();
    if (!ses.me) ses.me = this._myId(ses.room);
    const seen = new Set();
    const fresh = [];
    for (const p of peers) {
      if (!p || typeof p.peer !== 'string' || p.sameTab || p.peer === ses.me || p.kind === 'agent') continue;
      seen.add(p.peer);
      let rec = ses.recs.get(p.peer);
      if (rec) rec.missing = 0;
      if (rec?.obj === p) continue;
      const m = readMember(p);
      if (!rec) ses.recs.set(p.peer, rec = { at: now, hiddenAt: 0, missing: 0, botSeq: null, carSeq: null });
      if (rec.sig !== m.sig) { rec.sig = m.sig; rec.at = now; }
      rec.hiddenAt = m.hidden ? rec.hiddenAt || now : 0;
      rec.obj = p;
      rec.m = m;
      fresh.push(rec);
    }
    const calm = this._calm(ses, now);
    for (const [id, rec] of ses.recs) {
      if (seen.has(id)) continue;
      rec.missing ||= now;
      if (calm) rec.missing = now;
      else if (now - rec.missing >= GONE_MS) { ses.recs.delete(id); this.lastCars.delete(id); }
    }
    this._refresh();
    if (this._ses !== ses) return;
    // Cars last, so that listeners already see the right roster and host.
    for (const { m, ...rec } of fresh) {
      if (this._ses !== ses) return;
      const live = ses.recs.get(m.id);
      if (!live || !this.lobby.players.has(m.id)) continue;
      const c = m.raw.c;
      if (Array.isArray(c) && c[0] !== rec.carSeq && validCar(c[1])) {
        live.carSeq = c[0];
        this.lastCars.set(m.id, c[1]);
        this._emit('cars', { id: m.id, net: c[1] });
      }
      const b = m.raw.b;
      if (m.id === this.lobby.hostId && Array.isArray(b) && b[0] !== rec.botSeq) {
        live.botSeq = b[0];
        for (const e of b.slice(1, MAX_BOTS + 1)) {
          if (!Array.isArray(e) || !isInt(e[0], 0, MAX_BOTS - 1) || !validCar(e[1])) continue;
          this.lastCars.set(`bot${e[0]}`, e[1]);
          this._emit('cars', { id: `bot${e[0]}`, net: e[1] });
        }
      }
    }
  }

  _calm(ses, now) {
    let up = true;
    try { up = ses.room.connected ? !!ses.room.connected() : true; } catch { up = false; }
    if (up) ses.upAt = now; else ses.calmUntil = Math.max(ses.calmUntil, now + SETTLE_MS);
    return now < ses.calmUntil;
  }

  _all(ses) {
    const list = [];
    for (const [id, rec] of ses.recs) if (rec.m.stamp) list.push({ ...rec.m, id, rec });
    if (ses.me) list.push({ id: ses.me, stamp: ses.stamp, term: ses.term, hidden: this._hidden(), name: this.name, ...this._self, rec: null });
    return list;
  }

  _tick() {
    const now = this.clock.now();
    const gap = now - this._lastTick;
    this._lastTick = now;
    this._readMain();
    this._advertise();
    const ses = this._ses;
    if (!ses?.room) return;
    if (gap > 3000) { // we were asleep: others' silence is our own
      ses.calmUntil = now + SETTLE_MS;
      for (const r of ses.recs.values()) { r.at = now; if (r.hiddenAt) r.hiddenAt = now; }
    }
    this._ingest();
    if (this._ses !== ses) return;
    const calm = this._calm(ses, now);
    if (calm) for (const r of ses.recs.values()) r.at = Math.max(r.at, now - STALE_MS + 1500);
    if (now - ses.upAt > 30000) { this._drop('connection'); return; }
    if (ses.echo > 0 || now - ses.beatAt >= BEAT_MS - 50) {
      ses.echo = Math.max(0, (ses.echo || 0) - 1);
      ses.beatAt = now;
      ses.beat = (ses.beat + 1) % 1e6;
      if (ses.beat % 5 === 0) Object.assign(ses.dirty, ses.mine); // heal anything that got lost
      this._put({ h: ses.beat });
    }
    if (!calm) this._elect(ses, now);
  }

  // Claims carry a term. The highest term rules; equal terms go to the earliest join stamp.
  // A host that slept or lost its connection therefore yields to whoever took over.
  _elect(ses, now) {
    if (!ses.me) return;
    const all = this._all(ses);
    const live = all.filter((m) => !m.rec || (!m.rec.missing && now - m.rec.at < STALE_MS));
    live.sort((a, b) => (a.hidden ? 1 : 0) - (b.hidden ? 1 : 0) || byStamp(a, b));
    if (live[0]?.id !== ses.me) { ses.wantAt = 0; return; }
    const host = all.find((m) => m.id === ses.hostId);
    if (host?.id === ses.me) return;
    const absent = !host || !live.includes(host);
    const handOver = host && this.midRound && host.rec.hiddenAt && now - host.rec.hiddenAt > HIDDEN_MS && !this._hidden();
    // Between games the earliest member takes the lobby back, e.g. its creator returning from another app.
    const earlier = host && !this.midRound && !this._hidden() && byStamp({ id: ses.me, stamp: ses.stamp }, host) < 0;
    if (earlier && !absent) {
      ses.wantAt ||= now;
      if (now - ses.wantAt < 1500) return;
    } else if (!absent && !handOver) return;
    ses.wantAt = 0;
    this._claim(ses);
  }

  _claim(ses) {
    ses.term = Math.min(MAX_TERM, ses.topTerm + 1);
    ses.topTerm = ses.term;
    this._put({ t: ses.term, m: packMeta(ses.meta), s: this.hostState });
    this._refresh();
  }

  // Rebuild lobby and players from what is known; emit only what changed.
  _refresh() {
    const ses = this._ses;
    if (!ses) return;
    let all, host;
    if (ses.room) {
      all = this._all(ses);
      for (const m of all) ses.topTerm = Math.max(ses.topTerm, m.term);
      host = all.filter((m) => m.term).sort(byClaim)[0] || null;
      if (ses.term && host?.id !== ses.me) { // outranked
        ses.term = 0;
        this._put({ t: null, m: null, s: null, b: null });
      }
      if (host?.rec) {
        if (host.meta) ses.meta = host.meta;
        const raw = host.raw.s;
        // Keep the old object while the content is the same: its arrival time dates the state.
        if (raw !== undefined && raw !== this.hostState && JSON.stringify(raw) !== JSON.stringify(this.hostState)) {
          this.hostState = raw;
          ses.newState = true;
        }
      }
      all.sort((a, b) => (b === host) - (a === host) || byStamp(a, b));
      if (all.findIndex((m) => m.id === ses.me) >= ses.meta.max && host) { this._drop('full'); return; }
      all = all.slice(0, ses.meta.max);
    } else {
      all = [{ id: 'solo', name: this.name, ...this._self }];
      host = all[0];
    }
    ses.hostId = host?.id ?? null;
    const players = new Map();
    for (const m of all) {
      players.set(m.id, {
        id: m.id, name: m.name, style: m.style, driver: m.driver, decals: m.decals, ready: m.ready, loaded: m.loaded, isHost: m.id === ses.hostId, isMe: m.id === ses.me,
        away: !!m.hidden, extra: m.raw?.x ?? null, chat: m.raw?.g ?? null,
      });
    }
    const view = [...players.values()].map(({ extra, chat, ...p }) => p);
    const playersText = JSON.stringify(view);
    const head = [ses.sid, ses.code, ses.hostId, ses.me, ses.meta];
    const headText = JSON.stringify(head);
    const newPlayers = playersText !== ses.playersText;
    const newLobby = headText !== ses.headText;
    ses.playersText = playersText;
    ses.headText = headText;
    const newState = ses.newState;
    ses.newState = false;
    this.lobby = {
      sid: ses.sid, code: ses.code, name: ses.meta.name, isPublic: ses.meta.isPublic, max: ses.meta.max,
      solo: !ses.room, isHost: !!ses.me && ses.hostId === ses.me, hostId: ses.hostId, settings: { ...ses.meta.settings }, me: ses.me, players,
    };
    if (newLobby) this._emit('lobby', this.lobby);
    if (this._ses !== ses) return;
    if (newPlayers) { this._emit('players', players); this._advertise(); }
    if (this._ses !== ses) return;
    if (newState) this._emit('state', this.hostState);
  }

  dispose() {
    this._op++;
    if (this._ses) this._drop('left');
    this.clock.clearInterval(this._timer);
  }
}

const byStamp = (a, b) => a.stamp - b.stamp || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const byClaim = (a, b) => b.term - a.term || byStamp(a, b);
export function botIndex(id) {
  const m = typeof id === 'string' && /^bot([0-7])$/.exec(id);
  return m ? +m[1] : -1;
}

function readMember(p) {
  const raw = isObj(p.presence) ? p.presence : {};
  const beat = typeof raw.h === 'number' ? raw.h : 0;
  const carSeq = Array.isArray(raw.c) && typeof raw.c[0] === 'number' ? raw.c[0] : 0;
  return {
    id: p.peer, raw, sig: `${beat}|${carSeq}`,
    stamp: typeof raw.j === 'number' && raw.j > 1e12 && raw.j < 4e12 ? raw.j : 0,
    term: isInt(raw.t, 1, MAX_TERM) ? raw.t : 0,
    hidden: raw.z === 1, name: cleanName(raw.n), style: intOr(raw.y, 0, CAR_MAX - 1, 0), driver: intOr(raw.d, 0, DRIVERS.length - 1, 0), decals: cleanDecals(raw.k), ready: raw.r === 1, loaded: MAPS.includes(raw.l) ? raw.l : null, meta: readMeta(raw.m),
  };
}

// ---- BroadcastChannel stand-in for the room capability (development, two tabs) ---------
function newPeerId() {
  return `tab-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}
export class ChannelRoom {
  constructor(name, id) {
    this.name = name;
    this._id = id;
    this._peers = new Map([[id, this._peer(id, {})]]);
    this._subs = new Set();
    this._last = new Map();
    this._open();
    this._timer = setInterval(() => {
      this._send();
      for (const [k, t] of this._last) if (Date.now() - t > 70000) this._remove(k); // hidden tabs may tick once a minute
    }, 2000);
    this._hide = () => this._ch.postMessage({ t: 'bye', id });
    this._show = (e) => { if (e.persisted) this._ch.postMessage({ t: 'hi', id }); this._send(); };
    globalThis.addEventListener?.('pagehide', this._hide);
    globalThis.addEventListener?.('pageshow', this._show);
  }
  _open() {
    this._ch = new BroadcastChannel(`hide-and-skid:${this.name}`);
    this._ch.onmessage = ({ data: d }) => {
      if (!isObj(d) || typeof d.id !== 'string' || d.id === this._id) return;
      if (d.t === 'bye') { this._remove(d.id); return; }
      if (d.t === 'hi') { this._send(); return; }
      if (d.t !== 'p' || !isObj(d.p)) return;
      this._last.set(d.id, Date.now());
      const old = this._peers.get(d.id);
      if (old && JSON.stringify(old.presence) === JSON.stringify(d.p)) return;
      this._peers.set(d.id, this._peer(d.id, d.p));
      this._changed();
    };
    this._ch.postMessage({ t: 'hi', id: this._id });
    this._send();
  }
  _peer(id, presence) {
    return Object.freeze({ peer: id, by: null, isMe: true, sameTab: id === this._id, kind: 'viewer', guest: false, presence: Object.freeze(presence), updatedAt: Date.now() });
  }
  _remove(id) { this._last.delete(id); if (this._peers.delete(id)) this._changed(); }
  _changed() {
    if (this._note) return;
    this._note = setTimeout(() => { this._note = 0; for (const f of this._subs) f({ peers: this.peers(), joined: [], left: [], updated: [] }); }, 16);
  }
  _send() {
    if (this._out || this._closed) return;
    this._out = setTimeout(() => {
      this._out = 0;
      if (!this._closed) this._ch.postMessage({ t: 'p', id: this._id, p: this._peers.get(this._id).presence });
    }, 33);
  }
  async presence(patch) {
    if (this._closed) throw fail('unavailable');
    const next = { ...this._peers.get(this._id).presence };
    for (const k in patch) if (patch[k] === null) delete next[k]; else next[k] = patch[k];
    const text = JSON.stringify(next);
    if (byteLength(text) > BYTE_LIMIT) throw fail('invalid_argument');
    this._peers.set(this._id, this._peer(this._id, JSON.parse(text)));
    this._changed();
    this._send();
  }
  peers() { return Object.freeze([...this._peers.values()]); }
  onPeers(fn) { this._subs.add(fn); this._changed(); return () => this._subs.delete(fn); }
  connected() { return !this._closed; }
  onConnection() { return () => {}; }
  async join(name) { return new ChannelRoom(name, this._id); }
  async leave() {
    if (this._closed) return;
    this._closed = true;
    clearInterval(this._timer);
    clearTimeout(this._out);
    globalThis.removeEventListener?.('pagehide', this._hide);
    globalThis.removeEventListener?.('pageshow', this._show);
    this._ch.postMessage({ t: 'bye', id: this._id });
    this._ch.close();
  }
}
