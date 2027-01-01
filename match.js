// Round rules. The host runs the state machine and publishes the whole truth; every client,
// host included, derives phase, roster, feed and events from that one state, so joining late,
// skipping updates or inheriting the host role all work the same way.
//
// Host state on the wire: [4, seq, phase, round, rounds, uid, msLeft, seconds, mode, winner, baseMs, roster, broken]
//   baseMs: age of the round when this phase began. Phase lobby with seconds > 0 = waiting for maps to load.
//   roster: entries joined by ";", each  key role spawn by seekCount score "." survived ["-" respawns]  (base 36)
//   broken: walls broken this round, two characters each, in the order the host learned of them.
// Reports in a player's own presence (net.setExtra): [uid, victimKey, ..., "!" + byKey, "#" + wall ids]
//   victimKey: I touched that car.  "!": my own car is wrecked, byKey (may be empty) hit it last.
//
// On the speedway every round is played as mode 'blowout': no hiding time, and a blue car that is
// touched by a red one or wrecked blows up and comes back red in the garage.
import { cleanSettings, botIndex, MAX_BOTS } from './net.js?v=mycf5zzp';
import { DEFAULT_SETTINGS, CAR_COUNT, DRIVERS } from './config.js?v=mycf5zzp';

export const PHASES = ['lobby', 'hide', 'seek', 'over'];
export const TAG_RANGE = 9;
export const OVER_TIME = 10;
export const PULSE_EVERY = 40, PULSE_ROAD = 20;   // seconds; the highway and the racetrack are fast, so horns sound twice as often
export const LOAD_WAIT = 6;     // seconds a start waits for everybody's map
const MODES = ['infection', 'classic', 'blowout'];
const TOWNS = ['city', 'fernandina', 'highway'];  // maps played by the hide and seek rules
const GARAGE = 14;              // spawns of each side on the speedway
export const MAX_BREAKS = 320;  // walls broken per round; later ones do not count for anybody
export const BREAK_IDS = 4000;  // wall ids are 0 .. BREAK_IDS - 1
const BREAK_ROOM = 20;         // guests stop this far short, so reports that cross on the way still fit
const BREAK_SEND = 40;         // ids in one report; the rest follow as these are confirmed
const PULSE_LENGTH = 1.2;
const BOT_NAMES = ['Rusty', 'Dent', 'Pebble', 'Skidmark', 'Clutch', 'Bumper', 'Gasket', 'Diesel'];
const TEAMS = ['blue', 'red', 'grey'];
const TAG_KEEP_MS = 2500;      // a report stands this long, then the seeker must touch again
const TAG_RETRY_MS = 8000;     // reports this recent are repeated to a new host
const LEAVE_MS = 3000;         // short reconnects do not cost you your place
const PUBLISH_MS = 1000;
const START_GRACE = 3;         // s: cars may still be shown where the last round left them
const RED_GRACE = 2;           // s: a car that just blew up is not a seeker yet
const ENTRY = /^(~[0-7]|[0-9a-z]{6})([0-9a-n])([0-9a-z])([0-9a-z_])([0-9a-z])([0-9a-z]{1,5})\.([0-9a-z]{1,3})(?:-([0-9a-z]))?$/;

// Peer ids can be long; six base-36 digits name a player well enough inside one lobby.
export function keyOf(id) {
  const b = botIndex(id);
  if (b >= 0) return `~${b}`;
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < id.length; i++) {
    const c = id.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  return ((h1 >>> 0) % 36 ** 6).toString(36).padStart(6, '0');
}
const b36 = (n, max) => Math.max(0, Math.min(max, Math.floor(n))).toString(36);

// Bots of one lobby all differ in car and driver. The lobby code decides, so every client, late or not, sees the same.
export function botLook(bot, seed) {
  return { style: (bot * 5 + seed) % CAR_COUNT, driver: (bot * 3 + (seed >> 4)) % DRIVERS.length };
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
export const encodeBreaks = (ids) => ids.map((n) => B64[n >> 6] + B64[n & 63]).join('');
export function decodeBreaks(text, max = MAX_BREAKS) { // null unless every id is sane
  if (typeof text !== 'string' || text.length % 2 || text.length > max * 2) return null;
  const ids = new Set();
  for (let i = 0; i < text.length; i += 2) {
    const a = B64.indexOf(text[i]), b = B64.indexOf(text[i + 1]);
    if (a < 0 || b < 0 || a * 64 + b >= BREAK_IDS) return null;
    ids.add(a * 64 + b);
  }
  return [...ids];
}

export function encodeState(m, msLeft) {
  const index = new Map([...m.entries.keys()].map((k, i) => [k, i]));
  const roster = [...m.entries.values()].map((e) => {
    const role = TEAMS.indexOf(e.team) + (e.alive ? 3 : 0) + (e.start === 'red' ? 6 : 0) + (e.wreck ? 12 : 0);
    const by = e.by !== null && index.has(e.by) ? b36(index.get(e.by), 35) : '_';
    return `${e.key}${b36(role, 23)}${b36(e.spawn, 35)}${by}${b36(e.seeks, 35)}${b36(e.score, 36 ** 5 - 1)}.${b36(e.survived, 36 ** 3 - 1)}${e.respawns ? `-${b36(e.respawns, 35)}` : ''}`;
  }).join(';');
  return [5, m.seq, PHASES.indexOf(m.phase), m.round, m.rounds, m.uid, Math.round(msLeft), m.length, MODES.indexOf(m.mode) + 3 * Math.max(0, TOWNS.indexOf(m.map)),
    m.winner === 'red' ? 1 : m.winner === 'blue' ? 2 : 0, Math.round(m.base), roster, encodeBreaks(m.broken)];
}
// Returns null for anything that is not a complete, sane state.
export function decodeState(a) {
  if (!Array.isArray(a) || a.length !== 13 || a[0] !== 5 || typeof a[11] !== 'string' || a[11].length > 1200) return null;
  const n = a.slice(1, 11);
  if (!n.every((v) => Number.isInteger(v) && v >= 0 && v <= 2 ** 40)) return null;
  const [seq, phase, round, rounds, uid, msLeft, length, mode, winner, base] = n;
  if (phase > 3 || round > 99 || rounds > 99 || length > 3600 || msLeft > 3600e3 || mode >= 3 * TOWNS.length || winner > 2 || base > 7200e3) return null;
  const broken = decodeBreaks(a[12]);
  if (!broken) return null;
  const entries = new Map();
  const bys = [];
  for (const text of a[11] ? a[11].split(';') : []) {
    const x = ENTRY.exec(text);
    if (!x || entries.has(x[1]) || entries.size >= 32) return null;
    const role = parseInt(x[2], 36);
    entries.set(x[1], {
      key: x[1], team: TEAMS[role % 3], alive: Math.floor(role / 3) % 2 === 1, start: role % 12 >= 6 ? 'red' : 'blue',
      spawn: parseInt(x[3], 36), by: null, seeks: parseInt(x[5], 36), score: parseInt(x[6], 36), survived: parseInt(x[7], 36),
      wreck: role >= 12, respawns: x[8] ? parseInt(x[8], 36) : 0,
    });
    bys.push(x[4]);
  }
  const keys = [...entries.keys()];
  bys.forEach((b, i) => { if (b !== '_') entries.get(keys[i]).by = keys[parseInt(b, 36)] ?? null; });
  return {
    seq, phase: PHASES[phase], round, rounds, uid, msLeft, length, mode: MODES[mode % 3], map: mode % 3 === 2 ? 'speedway' : TOWNS[mode / 3 | 0],
    winner: [null, 'red', 'blue'][winner], base, entries, broken,
  };
}

const shuffle = (a) => {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
};
const blankModel = () => ({
  seq: 0, phase: 'lobby', round: 0, rounds: 0, uid: 1 + Math.floor(Math.random() * 1e6), length: 0, mode: 'infection', map: 'city', winner: null, base: 0, entries: new Map(), broken: [],
});

export class Match extends EventTarget {
  constructor(net) {
    super();
    this.net = net;
    // Where a car is, for judging tags. Solo and the host's own cars need no entry here.
    // Vehicle.getNet() starts [time, x, y, z, ...] with centimetres.
    this.positionOf = (id) => { const c = net.lastCars.get(id); return c && c.length > 3 && typeof c[3] === 'number' ? [c[1] / 100, c[2] / 100, c[3] / 100] : null; };
    this.paused = false;            // solo only: stops the clock
    this._reset();
    net.addEventListener('lobby', () => this._onNet());
    net.addEventListener('players', () => this._onNet());
    net.addEventListener('state', () => this._onNet());
    // Rounds go on while nothing calls update(), as in a hidden tab.
    this._timer = net.clock.setInterval(() => {
      if (this.net.lobby && !this.net.lobby.solo && net.clock.now() - this._updatedAt > 700) this._run();
    }, 500);
  }

  _reset() {
    this._m = blankModel();
    this._sid = this.net.lobby?.sid ?? 0;
    this._looks = this.net.lobby?.code ? parseInt(keyOf(this.net.lobby.code), 36) >>> 1 : Math.floor(Math.random() * 1e6);
    this._wasHost = false;
    this._hostId = null;
    this._raw = null;
    this._soloNow = 0;
    this._deadline = 0;
    this._publishedAt = -1e9;
    this._dirty = false;
    this._updatedAt = this.net.clock.now();
    this._gone = new Map();         // key -> when the host first missed that player
    this._known = new Map();        // key -> { id, name, style, driver }, also of those who just left
    this._tags = new Map();         // my own standing reports: victimKey -> { at, seeker }
    this._wreck = null;             // my own standing wreck report: { uid, by }
    this._breaks = new Set();       // walls I know are broken and the host has not confirmed
    this._breakBy = new Map();      // wall -> car id, where known
    this._heard = new Set();        // walls already announced this round
    this._clockTop = 0;
    this._clockUid = null;
    this._shown = null;             // what the last events were based on
    this._feed = [];
    this._feedId = 0;
    this._rosterText = '';
    this._pulses = 0;
    this.pulseActive = false;
    this.state = { phase: 'lobby', timeLeft: 0, round: 0, rounds: 0, uid: this._m.uid, final: false, winner: null, roster: [], feed: [], starting: 0, waitingFor: [], broken: [], settings: cleanSettings(null) };
  }

  _emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }
  _now() { return this.net.lobby?.solo ? this._soloNow : this.net.clock.now(); }
  _elapsed() { const m = this._m; return Math.max(0, Math.min(m.length, m.length - (this._deadline - this._now()) / 1000)); }

  get _starting() { return this._m.phase === 'lobby' && this._m.length > 0; }
  _age() { const m = this._m; return Math.max(0, m.base / 1000 + m.length - (this._deadline - this._now()) / 1000); }
  _notLoaded() { // nobody waits on a page that does not report maps at all
    const l = this.net.lobby;
    return this.net.tracksMaps ? [...l.players.values()].filter((p) => p.loaded !== l.settings.map).map((p) => p.id) : [];
  }

  // ---- public ---------------------------------------------------------------------
  get canStart() {
    const l = this.net.lobby;
    return !!l?.isHost && (this._m.phase === 'lobby' || this._m.phase === 'over') && !this._starting && l.players.size + l.settings.bots >= 2;
  }
  // Seconds since the round began, through all its phases; 0 in the lobby. Never runs backwards within a round.
  get clock() {
    if (!this.net.lobby || this._m.phase === 'lobby') return 0;
    if (this._clockUid !== this._m.uid) { this._clockUid = this._m.uid; this._clockTop = 0; }
    return (this._clockTop = Math.max(this._clockTop, this._age()));
  }
  // Host: start a game, or skip the scoreboard. After the last round it starts a new game.
  // Players still loading the map get up to LOAD_WAIT seconds in the lobby first (state.starting).
  start() {
    if (this.net.lobby?.isHost && this._starting) return true;
    if (!this.canStart) return false;
    const m = this._m;
    if (m.phase === 'over' && m.round < m.rounds) this._beginRound(m.round + 1);
    else if (this._notLoaded().length) { m.winner = null; this._phase('lobby', LOAD_WAIT); }
    else this._beginGame();
    this._commit();
    return true;
  }
  // Host: throw this game away and begin again from round one, with the lobby's current players and rules.
  restart() {
    if (!this.net.lobby?.isHost || this._m.phase === 'lobby') return false;
    this._beginGame();
    this._commit();
    return true;
  }
  // Host: end the game for everyone and return to the lobby screen.
  stop() {
    if (!this.net.lobby?.isHost || (this._m.phase === 'lobby' && !this._starting)) return false;
    this._toLobby();
    this._commit();
    return true;
  }
  // Host, between games.
  setSettings(settings) {
    if (!this.net.lobby?.isHost || this._m.phase !== 'lobby' || this._starting) return false;
    return this.net.updateLobby({ settings });
  }
  // Call on contact, as often as you like. The seeker must be you or, on the host, a bot.
  reportTag(seekerId, victimId) {
    const l = this.net.lobby;
    if (!l || this._m.phase !== 'seek' || typeof seekerId !== 'string' || typeof victimId !== 'string') return false;
    const seeker = keyOf(seekerId), victim = keyOf(victimId);
    if (!this._validPair(seeker, victim)) return false;
    if (l.isHost && (seekerId === l.me || botIndex(seekerId) >= 0)) {
      if (!this._near(seekerId, victimId, true)) return false;
      this._catch(seeker, victim);
      this._afterRules();
      return true;
    }
    if (seekerId !== l.me) return false;
    this._tags.set(victim, { at: this.net.clock.now(), first: this.net.clock.now() });
    this._sendTags();
    return true;
  }
  // Speedway: this blue car took too much damage. Your own car or, on the host, a bot; byId = the red car
  // that hit it in the last seconds, if any. Stands until the host has answered, so once is enough.
  reportWreck(id, byId = null) {
    const l = this.net.lobby;
    if (!l || typeof id !== 'string' || this._m.phase !== 'seek' || this._m.mode !== 'blowout') return false;
    const key = keyOf(id), by = typeof byId === 'string' ? keyOf(byId) : null;
    if (!this._isBlue(key)) return false;
    if (l.isHost && (id === l.me || botIndex(id) >= 0)) {
      this._catch(this._isRed(by) ? by : null, key, true);
      this._afterRules();
      return true;
    }
    if (id !== l.me) return false;
    if (!this._wreck) { this._wreck = { uid: this._m.uid, by }; this._sendTags(); }
    return true;
  }
  // A wall was broken by your car or, on the host, by a bot (pass its id as carId). False = does not count, so
  // leave the wall standing. Stands until the host has it. True for walls that are broken already.
  reportBreak(id, carId = this.net.lobby?.me ?? null) {
    const l = this.net.lobby, m = this._m;
    if (!l || m.phase === 'lobby' || !Number.isInteger(id) || id < 0 || id >= BREAK_IDS) return false;
    if (m.broken.includes(id) || this._breaks.has(id)) return true;
    const full = m.broken.length + this._breaks.size >= MAX_BREAKS - (l.isHost ? 0 : BREAK_ROOM);
    if (full || (!l.isHost && carId !== l.me)) return false;
    this._breakBy.set(id, carId);
    if (l.isHost) { m.broken.push(id); this._dirty = true; } // goes out with the next update()
    else { this._breaks.add(id); this._sendTags(); }
    return true;
  }
  get results() { return [...this.state.roster].sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1)); }

  update(dt) {
    if (!this.net.lobby) return;
    if (this.net.lobby.solo && !this.paused) this._soloNow += Math.max(0, Math.min(0.5, +dt || 0)) * 1000;
    this._run();
  }
  dispose() { this.net.clock.clearInterval(this._timer); }

  // ---- following the host -----------------------------------------------------------
  _onNet() {
    const l = this.net.lobby;
    if ((l?.sid ?? 0) !== this._sid) {
      const from = this._shown?.phase ?? 'lobby';
      this._reset();
      if (!l) {
        this.net.midRound = false;
        if (from !== 'lobby') this._emit('phase', { phase: 'lobby', prev: from, round: 0, uid: this._m.uid, final: false });
        this._emit('roster', this.state.roster);
        return;
      }
    }
    if (!l) return;
    for (const p of l.players.values()) this._known.set(keyOf(p.id), { id: p.id, name: p.name, style: p.style, driver: p.driver, decals: p.decals });
    if (l.hostId !== this._hostId) {
      this._hostId = l.hostId;
      const now = this.net.clock.now();
      for (const t of this._tags.values()) if (now - t.first < TAG_RETRY_MS) t.at = now; // the old host may have died with it
    }
    if (l.isHost) {
      if (!this._wasHost) {
        this._wasHost = true;
        this._adopt(this.net.hostState); // pick up exactly where the last host stopped
        this._gone.clear();
        this._commit();
        return;
      }
    } else {
      this._wasHost = false;
      this._adopt(this.net.hostState);
    }
    this._show();
  }

  _adopt(raw) {
    if (raw === this._raw) return;
    this._raw = raw;
    const s = decodeState(raw);
    if (!s) return;
    const m = this._m;
    const deadline = this._now() + s.msLeft;
    // Delay only ever makes the time left look longer, so the earliest deadline is the true one.
    const same = m.uid === s.uid && m.phase === s.phase;
    if (!same || deadline < this._deadline || deadline > this._deadline + 1500) this._deadline = deadline;
    // A new host may have missed walls the last one had already told me about.
    if (m.uid === s.uid && s.phase !== 'lobby') for (const id of m.broken) if (!s.broken.includes(id)) this._breaks.add(id);
    const { msLeft: _, ...model } = s;
    this._m = model;
  }

  // ---- host rules ---------------------------------------------------------------------
  _run() {
    const l = this.net.lobby;
    if (!l) return;
    this._updatedAt = this.net.clock.now();
    if (l.isHost && this._wasHost) this._rules(l);
    if (!this.net.lobby) return;
    this._expireTags();
    this._show();
    this._pulse();
  }

  _rules(l) {
    const m = this._m, now = this.net.clock.now();
    if (m.phase !== 'lobby') {
      const here = new Set();
      for (const p of l.players.values()) {
        const key = keyOf(p.id);
        here.add(key);
        this._gone.delete(key);
        if (!m.entries.has(key)) this._addLate(key);
      }
      for (const key of m.entries.keys()) {
        if (key[0] === '~' || here.has(key)) continue;
        if (!this._gone.has(key)) this._gone.set(key, now);
        else if (now - this._gone.get(key) >= LEAVE_MS) {
          m.entries.delete(key);
          for (const e of m.entries.values()) if (e.by === key) e.by = null;
          this._gone.delete(key);
          this._dirty = true;
        }
      }
      if (m.phase === 'seek') this._judge(l);
      this._gatherBreaks(l);
    }
    this._afterRules();
  }

  _afterRules() {
    const m = this._m;
    if (m.phase === 'hide' || m.phase === 'seek') {
      const live = [...m.entries.values()].filter((e) => e.alive);
      const red = live.some((e) => e.team === 'red'), blue = live.some((e) => e.team === 'blue');
      if (!blue) this._endRound('red');
      else if (!red) this._endRound('blue');
      else if (this._now() >= this._deadline) {
        if (m.phase === 'hide') this._phase('seek', cleanSettings(this.net.lobby.settings).seekTime);
        else this._endRound('blue');
      }
    } else if (this._starting) {
      const l = this.net.lobby;
      if (l.players.size + l.settings.bots < 2) this._toLobby();
      else if (!this._notLoaded().length || this._now() >= this._deadline) this._beginGame();
    } else if (m.phase === 'over' && this._now() >= this._deadline) {
      if (m.round < m.rounds && this.net.lobby.players.size + this.net.lobby.settings.bots >= 2) this._beginRound(m.round + 1);
      else this._toLobby();
    }
    if (this._dirty || ((m.phase !== 'lobby' || m.length > 0) && this.net.clock.now() - this._publishedAt >= PUBLISH_MS)) this._commit();
  }

  _phase(phase, seconds, fresh = phase === 'lobby') {
    this._m.base = fresh ? 0 : this._age() * 1000;
    this._m.phase = phase;
    this._m.length = seconds;
    this._deadline = this._now() + seconds * 1000;
    this._dirty = true;
  }

  _beginGame() {
    for (const e of this._m.entries.values()) e.score = 0;
    this._beginRound(1);
  }

  _beginRound(round) {
    const l = this.net.lobby, m = this._m, s = cleanSettings(l.settings);
    const old = m.entries;
    // One game stays on one map, whatever the lobby has been set to since.
    const race = round > 1 ? m.mode === 'blowout' : s.map === 'speedway';
    const places = race ? GARAGE : 16;
    const keys = [...l.players.keys()].map(keyOf);
    for (let i = 0; i < Math.min(s.bots, MAX_BOTS); i++) keys.push(`~${i}`);
    const total = keys.length;
    let reds = s.seekers || Math.max(total > 4 ? 2 : 1, Math.floor(total / 4));
    reds = Math.min(Math.max(reds, total - places), total - 1); // hider spawns are limited
    // Whoever has sought least goes first; ties are drawn by lot.
    const order = shuffle([...keys]).sort((a, b) => (old.get(a)?.seeks ?? 0) - (old.get(b)?.seeks ?? 0));
    const seekers = new Set(order.slice(0, reds));
    const spots = shuffle([...Array(places).keys()]);
    let r = 0, b = 0;
    m.entries = new Map(keys.map((key) => {
      const red = seekers.has(key), e = old.get(key);
      return [key, {
        key, team: red ? 'red' : 'blue', start: red ? 'red' : 'blue', alive: true, spawn: red ? r++ : spots[b++], by: null,
        seeks: Math.min(35, (e?.seeks ?? 0) + (red ? 1 : 0)), score: e?.score ?? 0, survived: 0,
        wreck: false, respawns: 0,
      }];
    }));
    m.round = round;
    m.rounds = s.rounds;
    if (round === 1 || m.map === 'speedway' !== race) m.map = race ? 'speedway' : TOWNS.includes(s.map) ? s.map : 'city';
    m.mode = race ? 'blowout' : s.mode;
    m.winner = null;
    m.broken = [];
    this._breaks.clear();
    m.uid = (m.uid + 1 + Math.floor(Math.random() * 1000)) % 1e9; // never reused, so old tag reports are void
    this._gone.clear();
    if (race) this._phase('seek', s.seekTime, true); else this._phase('hide', s.hideTime, true);
  }

  _addLate(key) {
    const m = this._m;
    const join = m.mode !== 'classic' && m.phase !== 'over';
    m.entries.set(key, {
      key, team: join ? 'red' : 'grey', start: 'red', alive: join, spawn: this._redSpawn(), by: null, seeks: join ? 1 : 0, score: 0, survived: 0,
      wreck: false, respawns: 0,
    });
    this._dirty = true;
  }

  // A free place in the seekers' list. When the garage is full, reuse from the front: those left first.
  _redSpawn() {
    const m = this._m, used = [...m.entries.values()].filter((e) => this._spawnTeam(e) === 'red').map((e) => e.spawn);
    let spawn = 0;
    while (used.includes(spawn)) spawn++;
    return m.mode === 'blowout' && spawn >= GARAGE ? used.length % GARAGE : spawn;
  }
  _spawnTeam(e) { return this._m.mode === 'blowout' && e.team === 'red' ? 'red' : e.start; }
  _isRed(key) { const e = this._m.entries.get(key); return !!e && e.team === 'red' && e.alive; }
  _isBlue(key) { const e = this._m.entries.get(key); return !!e && e.team === 'blue' && e.alive; }
  _validPair(seeker, victim) {
    if (!this._isRed(seeker) || !this._isBlue(victim)) return false;
    if (this._m.mode !== 'blowout') return true;
    const s = this._m.entries.get(seeker), t = this._elapsed();
    return t >= START_GRACE && (s.start === 'red' || t - s.survived >= RED_GRACE);
  }
  _near(seekerId, victimId, trusted) {
    const a = this.positionOf(seekerId), b = this.positionOf(victimId);
    if (!a || !b) return trusted; // the host's own cars may not have been sent anywhere, e.g. in solo
    // At racing speed a car is many metres on by the time its position gets here.
    const slack = this._m.mode === 'blowout' ? Math.min(20, 0.3 * Math.max(this._speedOf(seekerId), this._speedOf(victimId))) : 0;
    return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < TAG_RANGE + slack;
  }
  _speedOf(id) { // Vehicle.getNet() has velocity at 8..10 in 1/20 m/s
    const c = this.net.lastCars.get(id);
    const v = c ? Math.hypot(c[8], c[9], c[10]) / 20 : 0;
    return Number.isFinite(v) ? v : 0;
  }
  // Reports stand in presence for a while and are weighed on every tick, so none is lost and
  // none counts twice: a caught car is no longer a valid victim.
  _judge(l) {
    const judge = (seekerId, victims) => {
      for (const v of victims) {
        if (typeof v !== 'string') continue;
        const id = this._known.get(v)?.id ?? (v[0] === '~' ? `bot${v[1]}` : null);
        if (id && this._validPair(keyOf(seekerId), v) && this._near(seekerId, id, false)) this._catch(keyOf(seekerId), v);
      }
    };
    for (const p of l.players.values()) {
      if (!p.isMe && Array.isArray(p.extra) && p.extra[0] === this._m.uid) judge(p.id, p.extra.slice(1, 9));
    }
    if (this._tags.size) judge(l.me, this._tags.keys()); // reported before I became host
    if (this._m.mode !== 'blowout') return;
    // Wrecks after touches: when both arrive together the red car gets the catch.
    const wreck = (key, by) => { if (this._isBlue(key)) this._catch(this._isRed(by) ? by : null, key, true); };
    for (const p of l.players.values()) {
      if (p.isMe || !Array.isArray(p.extra) || p.extra[0] !== this._m.uid) continue;
      const w = p.extra.slice(1, 10).find((x) => typeof x === 'string' && x[0] === '!');
      if (w) wreck(keyOf(p.id), w.slice(1));
    }
    if (this._wreck?.uid === this._m.uid) wreck(keyOf(l.me), this._wreck.by);
  }
  _gatherBreaks(l) {
    const m = this._m, have = new Set(m.broken);
    const take = (ids, by) => {
      for (const id of ids) {
        if (have.has(id) || m.broken.length >= MAX_BREAKS) continue;
        have.add(id);
        m.broken.push(id);
        if (by && !this._breakBy.has(id)) this._breakBy.set(id, by);
        this._dirty = true;
      }
    };
    if (this._breaks.size) { // from before I became host
      take(this._breaks, null);
      this._breaks.clear();
      this._sendTags();
    }
    for (const p of l.players.values()) {
      if (!p.isMe) take(this._breaksOf(p), p.id);
    }
  }
  _breaksOf(p) {
    if (!Array.isArray(p.extra) || p.extra[0] !== this._m.uid) return [];
    const x = p.extra.slice(1, 11).find((t) => typeof t === 'string' && t[0] === '#');
    return x ? decodeBreaks(x.slice(1), BREAK_SEND) ?? [] : [];
  }
  _catch(seeker, victim, wreck = false) {
    const m = this._m, v = m.entries.get(victim), s = m.entries.get(seeker);
    v.survived = Math.floor(this._elapsed());
    v.score += v.survived;
    v.by = seeker;
    v.wreck = wreck;
    if (m.mode === 'blowout') { v.spawn = this._redSpawn(); v.respawns++; }
    if (m.mode === 'classic') v.alive = false; else v.team = 'red';
    if (s) s.score += 100;
    this._dirty = true;
  }
  _endRound(winner) {
    const m = this._m, t = m.phase === 'seek' ? Math.floor(this._elapsed()) : 0;
    for (const e of m.entries.values()) {
      if (e.team !== 'blue' || !e.alive) continue;
      e.survived = t;
      e.score += t + 150;
    }
    m.winner = winner;
    this._phase('over', OVER_TIME);
  }
  _toLobby() { this._phase('lobby', 0); this._m.winner = null; this._m.broken = []; }

  _commit() {
    const l = this.net.lobby;
    if (!l?.isHost) return;
    this._dirty = false;
    this._m.seq++;
    this._publishedAt = this.net.clock.now();
    this._raw = encodeState(this._m, Math.max(0, this._deadline - this._now()));
    this.net.setHostState(this._raw);
    this._show();
  }

  // ---- my own tag reports -------------------------------------------------------------
  _expireTags() {
    let gone = false;
    if (this._wreck && (this._wreck.uid !== this._m.uid || this._m.phase !== 'seek' || !this._isBlue(keyOf(this.net.lobby.me)))) {
      this._wreck = null;
      gone = true;
    }
    if (this._breaks.size) {
      const m = this._m, full = m.broken.length >= MAX_BREAKS, before = this._breaks.size;
      for (const id of this._breaks) if (full || m.phase === 'lobby' || m.broken.includes(id)) this._breaks.delete(id);
      if (this._breaks.size !== before) gone = true;
      this._sendTags();
    }
    if (!this._tags.size && !gone) return;
    const now = this.net.clock.now();
    for (const [v, t] of this._tags) {
      if (this._m.phase === 'seek' && this._validPair(keyOf(this.net.lobby.me), v) && now - t.at < TAG_KEEP_MS) continue;
      // Keep unanswered ones quietly for a while in case the host turns out to be gone.
      if (this._m.phase === 'seek' && this._validPair(keyOf(this.net.lobby.me), v) && now - t.first < TAG_RETRY_MS) { gone = true; continue; }
      this._tags.delete(v);
      gone = true;
    }
    if (gone) this._sendTags();
  }
  _sendTags() {
    const now = this.net.clock.now();
    const list = [...this._tags].filter(([, t]) => now - t.at < TAG_KEEP_MS).sort((a, b) => b[1].at - a[1].at).slice(0, 8).map(([v]) => v).sort();
    if (this._wreck) list.push(`!${this._wreck.by ?? ''}`);
    if (this._breaks.size) list.push(`#${encodeBreaks([...this._breaks].slice(0, BREAK_SEND))}`);
    this.net.setExtra(list.length ? [this._m.uid, ...list] : null);
  }

  // ---- what the page sees ----------------------------------------------------------------
  _row(e, l) {
    const bot = e.key[0] === '~' ? +e.key[1] : -1;
    const who = bot >= 0 ? { id: `bot${bot}`, name: BOT_NAMES[bot], ...botLook(bot, this._looks) } : this._known.get(e.key);
    if (!who) return null; // their presence has not arrived yet
    return {
      id: who.id, name: who.name, team: e.team, alive: e.alive, isBot: bot >= 0, isMe: who.id === l.me, style: who.style, driver: who.driver, decals: who.decals,
      score: e.score, spawn: e.spawn, startTeam: e.start, survived: e.survived, by: e.by === null ? null : this._idOf(e.by),
      spawnTeam: this._spawnTeam(e), respawns: e.respawns,
    };
  }
  _idOf(key) { return key[0] === '~' ? `bot${key[1]}` : this._known.get(key)?.id ?? null; }
  _nameOf(key) { return key[0] === '~' ? BOT_NAMES[+key[1]] : this._known.get(key)?.name ?? 'Driver'; }

  _say(kind, text, more = {}) {
    const item = { id: ++this._feedId, at: this.net.clock.now(), kind, text, ...more };
    this._feed = [...this._feed, item].slice(-6);
    return item;
  }

  _show() {
    const l = this.net.lobby, m = this._m;
    if (!l) return;
    const inLobby = m.phase === 'lobby', race = m.mode === 'blowout';
    const events = [];
    const prev = this._shown;
    const map = new Map();
    for (const e of m.entries.values()) map.set(e.key, { team: e.team, alive: e.alive });
    this._shown = { phase: m.phase, uid: m.uid, map };

    const phaseChanged = !prev ? !inLobby : prev.phase !== m.phase || (prev.uid !== m.uid && !inLobby);
    const feed = [];
    // Walls: a new round (or joining one) starts from state.broken; events tell only of later ones.
    const newRound = !prev || prev.uid !== m.uid;
    if (newRound) {
      if (prev) this._breaks.clear();
      this._heard = new Set(m.broken);
      this._breakBy.clear();
    } else {
      const news = new Map();
      for (const id of m.broken) {
        if (this._heard.has(id)) continue;
        this._heard.add(id);
        const by = this._breakBy.get(id) ?? [...l.players.values()].find((p) => !p.isMe && this._breaksOf(p).includes(id))?.id ?? null;
        if (!news.has(by)) news.set(by, []);
        news.get(by).push(id);
      }
      for (const [by, ids] of news) events.push(['break', { ids, by }]);
    }
    if (phaseChanged) {
      if (!prev || prev.uid !== m.uid) { this._feed = []; this._pulses = 0; this._tags.clear(); }
    }
    if (prev && prev.uid === m.uid && !inLobby) {
      for (const [key, was] of prev.map) {
        const e = m.entries.get(key);
        if (!e) feed.push(this._say('left', `${this._nameOf(key)} left`, { who: this._idOf(key) }));
        else if (was.team === 'blue' && was.alive && (e.team !== 'blue' || !e.alive)) {
          const by = e.by === null ? null : this._idOf(e.by);
          const cause = e.wreck ? 'wreck' : 'tag', who = this._nameOf(key), red = e.by === null ? null : this._nameOf(e.by);
          const text = race
            ? red === null ? `${who} ${e.wreck ? 'wrecked out' : 'blew up'}` : `${red} ${e.wreck ? 'wrecked' : 'blew up'} ${who}`
            : red === null ? `${who} was caught` : `${red} caught ${who}`;
          events.push(['caught', { victim: this._idOf(key), by, cause, blowout: race }]);
          feed.push(this._say('caught', text, { victim: this._idOf(key), by, cause }));
        }
      }
      for (const key of m.entries.keys()) if (!prev.map.has(key)) feed.push(this._say('joined', `${this._nameOf(key)} joined`, { who: this._idOf(key) }));
    }
    if (phaseChanged) { // after the catch that ended the round
      events.push(['phase', { phase: m.phase, prev: prev?.phase ?? null, round: m.round, uid: m.uid, final: m.round >= m.rounds }]);
      if (m.phase === 'seek') feed.push(this._say('phase', race ? 'Garage doors are open' : 'Seekers released'));
      if (m.phase === 'over') {
        feed.push(this._say('phase', m.winner === 'red' ? (race ? 'Every blue car is out' : 'Everyone was caught') : (race ? 'Blue survived' : 'The hiders got away')));
      }
    }

    let roster;
    if (inLobby) {
      roster = [...l.players.values()].map((p, i) => ({
        id: p.id, name: p.name, team: 'grey', alive: true, isBot: false, isMe: p.isMe, style: p.style, driver: p.driver, decals: p.decals, score: 0, spawn: i,
        startTeam: 'blue', survived: 0, by: null, spawnTeam: 'blue', respawns: 0,
      }));
    } else roster = [...m.entries.values()].map((e) => this._row(e, l)).filter(Boolean);
    const text = JSON.stringify([m.uid, roster]);
    const rosterChanged = text !== this._rosterText;
    this._rosterText = text;

    const s = this.state;
    if (rosterChanged) { s.roster = roster; this._base = roster.map((r) => r.score); }
    if (s.broken.length !== m.broken.length || s.broken.some((id, i) => id !== m.broken[i])) s.broken = [...m.broken];
    s.phase = m.phase;
    s.round = m.round;
    s.rounds = m.rounds || l.settings.rounds;
    s.uid = m.uid;
    s.final = m.phase === 'over' && m.round >= m.rounds;
    s.winner = m.winner;
    s.feed = this._feed;
    s.starting = this._starting ? Math.max(0, (this._deadline - this._now()) / 1000) : 0;
    s.waitingFor = this._starting ? this._notLoaded() : [];
    // A running round keeps its own map and mode whatever the lobby says.
    s.settings = inLobby ? { ...l.settings } : {
      ...l.settings, map: race ? 'speedway' : m.map, mode: m.mode, ...(m.phase === 'seek' ? { seekTime: m.length } : {}),
      ...(race ? { hideTime: 0 } : {}),
    };
    s.timeLeft = inLobby ? 0 : Math.max(0, (this._deadline - this._now()) / 1000);
    if (m.phase === 'seek') { // hiders' points tick up on screen; the host books them when caught or at the end
      const t = Math.floor(this._elapsed());
      s.roster.forEach((r, i) => { if (r.team === 'blue' && r.alive) { r.survived = t; r.score = this._base[i] + t; } });
    }
    this.net.midRound = !inLobby;
    if (this._lobSid !== l.sid || this._lobPhase !== inLobby) {
      this._lobSid = l.sid;
      this._lobPhase = inLobby;
      this.net.setLobbyState(inLobby ? 'lobby' : 'playing');
    }

    // Listeners may leave the lobby or start a round: everything above is settled before they run.
    const sid = this._sid;
    // Order: break, caught, roster, phase, feed, so a car can blow up before it is repainted or the scoreboard opens.
    if (rosterChanged) events.splice(events.filter(([t]) => t === 'caught' || t === 'break').length, 0, ['roster', roster]);
    for (const f of feed) events.push(['feed', f]);
    for (const [type, detail] of events) {
      if (this._sid !== sid) return;
      this._emit(type, detail);
    }
  }

  _every() { const m = this.state.settings.map; return m === 'highway' || m === 'speedway' ? PULSE_ROAD : PULSE_EVERY; }
  /** Seconds until every hider has to honk, null when horns are off or the round ends first. */
  get honkIn() {
    const s = this.state;
    if (s.phase !== 'seek' || !s.settings.pulse) return null;
    const every = this._every(), left = every - (this._elapsed() % every);
    return left < s.timeLeft ? left : null;
  }
  _pulse() {
    const s = this.state;
    if (s.phase !== 'seek' || !s.settings.pulse) { this.pulseActive = false; return; }
    const every = this._every(), t = this._elapsed(), n = Math.floor(t / every);
    this.pulseActive = n >= 1 && t - n * every < PULSE_LENGTH;
    if (n > this._pulses && this.pulseActive) this._emit('pulse', { n });
    this._pulses = Math.max(this._pulses, n);
  }
}
