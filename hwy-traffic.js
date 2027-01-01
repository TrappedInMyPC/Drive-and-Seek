// Ten lanes of traffic for the highway. Where a vehicle belongs is a pure function of (its number, the shared clock), so everybody
// sees the same road without a single message. Only near cars gets a body; what a crash does to it is local, short-lived and mended out of sight.
//   Plan     the timetable: who drives where, lane changes, merging for the roadworks
//   shapes   every model at every distance lives in one data texture, so all the traffic takes a handful of draw calls
//   Traffic  bodies, dodging, crashes, near misses, drawing
import * as THREE from 'three';
import { rng, clamp, TEAM_COLOR } from './config.js?v=mycf5zzp';
import { STYLES, COM_H } from './vehicle-styles.js?v=mycf5zzp';
import { Builder, M, shapeOf, buildBody } from './vehicle-body.js?v=mycf5zzp';
import { buildWheel } from './vehicle-wheels.js?v=mycf5zzp';

const ss = (t) => { t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); }, dss = (t) => (t <= 0 || t >= 1 ? 0 : 6 * t * (1 - t));
const hash = (a, b, c = 0) => { let h = Math.imul(a + 1013, 374761393) ^ Math.imul(b + 77, 668265263) ^ Math.imul(c + 5, 1274126177); h = Math.imul(h ^ (h >>> 13), 1103515245); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

// ---------------------------------------------------------------------------------------------------- who is on the road
// solid: too heavy to be knocked about, and something you can drive on. mass in kg.
const HEAVY = [
  { id: 'box', L: 8.4, W: 2.46, H: 3.5, mass: 7000 },
  { id: 'artic', L: 15.6, W: 2.52, H: 4.0, mass: 26000, solid: true },
  { id: 'tanker', L: 14.8, W: 2.46, H: 3.5, mass: 28000, solid: true },
  { id: 'coach', L: 11.8, W: 2.5, H: 3.4, mass: 13000 },
  { id: 'transporter', L: 17.4, W: 2.8, H: 3.7, mass: 24000, solid: true },   // ramp down: up, over the cab and away
  { id: 'dropback', L: 18.2, W: 2.7, H: 3.8, mass: 22000, solid: true },      // open box trailer with its ramp down: drive in and ride along
  { id: 'wedge', L: 10.6, W: 2.7, H: 2.0, mass: 14000, solid: true },         // tilt-bed recovery truck: a smaller jump
];
const KIND = STYLES.map((S, i) => ({ id: S.name, style: i, L: S.L, W: S.W, H: S.H, mass: [1200, 1150, 1900, 1550, 1350, 1150, 980, 1350, 1400, 950, 2100, 1850][i], car: true })).concat(HEAVY);
const K_OF = Object.fromEntries(KIND.map((k, i) => [k.id, i]));
const PAINTS = [0xe9e9e4, 0xdfe1e0, 0xb4b8bb, 0x9a9fa3, 0x6d7277, 0x3b3f44, 0x17191c, 0x17191c, 0x232a3a, 0x5b1f27, 0x2f4a3b, 0x8a7a5e, 0xc9b27a, 0x4f6f7c, 0xb0672c, 0xd9c23a];
const TRUCK_PAINTS = [0xe4e2da, 0x2c5a4c, 0xc9862b, 0x5a6b78, 0x8c2f39, 0x1f3550, 0xd8d3c2, 0x6d4f7a];

// ---------------------------------------------------------------------------------------------------- the timetable
const WIN = 48, LC = 4.2;                       // lane-change planning window and the time one change takes, seconds
export class Plan {
  constructor(road, seed = 7, density = 1) {
    this.road = road; this.LEN = road.LEN; const n = this.lanes = road.LANES, R = rng(seed * 6151 + 19);
    // Lanes that the roadworks close share the pace of the lane they merge into, so the two streams stay interleaved like a zip for ever.
    const closed = new Set(); let w0 = 1e9, w1 = -1e9; for (let s = 0; s < this.LEN; s += 5) for (const l of road.closedLanes(s)) { closed.add(l); if (s < w0) w0 = s; if (s > w1) w1 = s; }
    this.shift = 0; this.into = new Int8Array(n); this.into.fill(-1);
    if (closed.size) { const right = [...closed].reduce((a, b) => a + b, 0) / closed.size > (n - 1) / 2, k = closed.size; this.shift = right ? -k : k; for (const l of closed) this.into[l] = l + this.shift; }
    this.work = closed.size ? { s0: w0, s1: w1, a: w0 - 700, b: w1 + 820 } : null;       // a..b: the stretch in which they move over and back
    const speeds = [34, 32.4, 30.9, 29.6, 28.2, 26, 24, 24, 24, 24]; this.pace = new Float64Array(n); let j = 0; for (let l = 0; l < n; l++) if (this.into[l] < 0) this.pace[l] = speeds[Math.min(9, j++)]; for (let l = 0; l < n; l++) if (this.into[l] >= 0) this.pace[l] = this.pace[this.into[l]];
    const groups = []; for (let l = 0; l < n; l++) if (this.into[l] < 0) groups.push([l, ...[...closed].filter((c) => this.into[c] === l)]);
    const V = []; let slow = 0;
    for (const g of groups) {
      const two = g.length > 1, avg = (two ? 60 : 102) / density, count = Math.round(this.LEN / avg), least = two ? 32 : 37, list = []; let run = 0, last = -1;
      for (let i = 0; i < count; i++) {
        let lane = g[0]; if (two) { lane = R() < .5 ? g[0] : g[1]; run = lane === last ? run + 1 : 1; if (run > 2) { lane = lane === g[0] ? g[1] : g[0]; run = 1; } last = lane; }
        list.push({ lane, kind: this.pick(R, lane, this.pace[lane], slow++) });
      }
      const L = (i) => KIND[list[(i + count) % count].kind].L, need = list.map((_, i) => least + (L(i) + L(i + 1)) / 2 - 4.5), free = this.LEN - need.reduce((a, b) => a + b, 0), wts = list.map(() => .15 + R() ** 1.7); const sum = wts.reduce((a, b) => a + b, 0);
      let s = R() * this.LEN; list.forEach((v, i) => { v.s0 = s % this.LEN; s += need[i] + wts[i] / sum * free; V.push(v); });
    }
    const N = this.N = V.length, F = (f) => Float64Array.from(V, f); this.lane = Int8Array.from(V, (v) => v.lane); this.kind = Uint8Array.from(V, (v) => v.kind); this.s0 = F((v) => v.s0); this.v = F((v) => this.pace[v.lane]);
    this.L = F((v) => KIND[v.kind].L); this.W = F((v) => KIND[v.kind].W); this.amp = F((v) => (KIND[v.kind].car ? 1 + R() * 2.4 : .5)); this.om = F(() => .06 + R() * .09); this.ph = F(() => R() * 6.283); this.lean = F(() => (R() - .5) * .36);
    this.team = Uint8Array.from(V, (v) => (KIND[v.kind].car && R() < .29 ? 1 : 0)); this.paint = Array.from(V, (v, i) => new THREE.Color(this.team[i] ? TEAM_COLOR.blue : KIND[v.kind].car ? PAINTS[R() * PAINTS.length | 0] : TRUCK_PAINTS[R() * TRUCK_PAINTS.length | 0]));
    this.inLane = Array.from({ length: n }, (_, l) => { const o = []; for (let i = 0; i < N; i++) if (this.lane[i] === l) o.push(i); return o; });
    this.merges = new Map(); this.wins = new Map(); this.busy = null;
  }
  pick(R, lane, pace, n) {
    const car = () => { const r = R(); return r < .17 ? 7 : r < .33 ? 1 : r < .44 ? 11 : r < .54 ? 2 : r < .64 ? 10 : r < .71 ? 0 : r < .78 ? 8 : r < .84 ? 9 : r < .89 ? 3 : r < .93 ? 6 : r < .97 ? 5 : 4; };
    if (pace > 28.5) return car();
    const r = R(), slow = pace < 24.6; // things you drive on keep to the slowest lanes
    if (slow) return r < .085 ? K_OF.transporter : r < .16 ? K_OF.dropback : r < .22 ? K_OF.wedge : r < .30 ? K_OF.artic : r < .34 ? K_OF.tanker : r < .40 ? K_OF.box : car();
    if (pace < 27) return r < .09 ? K_OF.artic : r < .13 ? K_OF.tanker : r < .20 ? K_OF.box : r < .26 ? K_OF.coach : car();
    return r < .05 ? K_OF.box : r < .10 ? K_OF.coach : r < .12 ? K_OF.artic : car();
  }
  /** Metres driven since clock 0; wrap for the place on the lap. */
  run(i, t) { return this.s0[i] + this.v[i] * t + this.amp[i] * Math.sin(this.om[i] * t + this.ph[i]); }
  gap(a, b) { const L = this.LEN; let d = (b - a) % L; if (d < 0) d += L; return d > L / 2 ? d - L : d; }
  _inWork(s, pad = 0) { const w = this.work; if (!w) return false; let x = (s - w.a + pad) % this.LEN; if (x < 0) x += this.LEN; return x < w.b - w.a + pad * 2; }
  _locked(s, pad) { for (const [a, b] of this.road.lockRanges || []) { let x = (s - a + pad) % this.LEN; if (x < 0) x += this.LEN; if (x < b - a + pad * 2) return true; } return false; }

  // ---- roadworks: when does vehicle i move over on this pass, and when back
  _over(x, m) { return ss((x - m.out) / m.D) - ss((x - m.back) / m.E); }
  _merge(i, x, t) {
    const pass = Math.floor((this.run(i, t) - this.work.a) / this.LEN), key = i * 4096 + ((pass % 4096) + 4096) % 4096; let m = this.merges.get(key);
    if (!m) { if (this.merges.size > 700) this.merges.clear(); m = this._planMerge(i, pass); this.merges.set(key, m); } return m;
  }
  _planMerge(i, pass) {
    const w = this.work, v = this.v[i], half = this.L[i] / 2, start = w.a + pass * this.LEN, tAt = (x) => (start + x - this.s0[i]) / v, len = w.s0 - w.a, m = { D: 1, E: 1, out: 0, back: 0 };
    const lane = this.lane[i], to = this.into[lane], dir = Math.sign(to - lane), cross = [to]; for (let l = lane + dir; l !== to; l += dir) if (this.into[l] < 0) cross.push(l);
    const early = []; for (let l = lane + dir; l >= 0 && l < this.lanes && this.into[l] >= 0; l += dir) early.push(l); // these have made their plans already: mind them the whole way
    const search = (lo, hi, back) => { // where, and how briskly, to cross so that nobody is in the way
      const ta = tAt(lo - 60), tb = tAt(hi + 60), ia = this.run(i, ta), ib = this.run(i, tb), meet = (ls) => ls.flatMap((l) => this.inLane[l].filter((j) => { const g = this.gap(ia, this.run(j, ta)), h = g + (this.run(j, tb) - this.run(j, ta)) - (ib - ia); return Math.min(Math.abs(g), Math.abs(h)) < 75 || g * h < 0; })), crossV = meet(cross), earlyV = meet(early); // only those we could meet
      let best = lo, bestD = v * 7, most = -1e9; const n = 52;
      for (const secs of [7.6, 6, 10.5, 14, 5, 18]) for (let k = 0; k <= n && most <= 3; k++) {
        const D = v * secs, end = back ? hi - D : hi - D, a = lo + (end - lo) * (((k * 11 + (i % 53)) % (n + 1)) / n); if (end < lo) break; let room = 1e9; const Q = Math.round(secs * 2.6);
        for (let q = 0; q <= Q && room > most; q++) {
          const f = q / Q, x = a + f * D, t = tAt(x), e = ss(f), u = lane + (to - lane) * (back ? 1 - e : e), si = this.run(i, t);
          for (const j of crossV) { const d = Math.abs(this.gap(si, this.run(j, t))) - half - this.L[j] / 2; if (d > 40) continue; if (Math.abs(this.lat(j, t, true) - u) < .86) room = Math.min(room, d - 8); }
        }
        const u0 = back ? to : lane, u1 = back ? lane : to; if (earlyV.length) for (let x = lo - 60; x < hi + 60 && room > most; x += 13) { const t = tAt(x), si = this.run(i, t), u = u0 + (u1 - u0) * ss((x - a) / D); for (const j of earlyV) { const d = Math.abs(this.gap(si, this.run(j, t))) - half - this.L[j] / 2; if (d < 40 && Math.abs(this.lat(j, t, true) - u) < .86) room = Math.min(room, d - 8); } }
        if (room > most) { most = room; best = a; bestD = D; }
      }
      return [best, bestD];
    };
    [m.out, m.D] = search(20, len - half - 14, false); [m.back, m.E] = search(w.s1 - w.a + half + 8, w.b - w.a - 15, true); return m;
  }

  // ---- lane changes for their own sake: planned window by window, every client the same
  window(n) { let w = this.wins.get(n); if (!w) { w = this._start(n); while (!this._more(w, 1e9)); this._keep(w); } return w; }
  _keep(w) { this.wins.set(w.n, w); if (this.wins.size > 5) for (const k of this.wins.keys()) if (Math.abs(k - w.n) > 2) this.wins.delete(k); }
  _start(n) { return { n, i: 0, list: [], by: new Map() }; }
  _more(w, count) {
    const T0 = w.n * WIN;
    for (; w.i < this.N && count > 0; w.i++) {
      const i = w.i; if (hash(i, w.n) > .42 || !KIND[this.kind[i]].car && hash(i, w.n, 9) > .3) continue; count--;
      const lane = this.lane[i], to = lane + (hash(i, w.n, 1) < .55 ? -1 : 1); if (to < 0 || to >= this.lanes) continue;
      const stay = 7 + hash(i, w.n, 2) * 15, t0 = T0 + .5 + hash(i, w.n, 3) * (WIN - stay - LC * 2 - 1), t1 = t0 + LC + stay, end = t1 + LC, e = { i, to, t0, t1, end };
      let ok = true; const half = this.L[i] / 2;
      for (let t = t0; t <= end && ok; t += 1.5) { const s = this.run(i, t); if (this._locked(s, 90) || this._inWork(s, 60) && (Math.max(lane, to) >= this.lanes - 1 - 5 && this.shift < 0 || Math.min(lane, to) <= 5 && this.shift > 0)) ok = false; }
      if (!ok) continue;
      const s0 = this.run(i, t0), s1 = this.run(i, end);
      for (const j of this.inLane[to]) { const a = this.gap(s0, this.run(j, t0)), b = a + (this.run(j, end) - this.run(j, t0)) - (s1 - s0), need = half + this.L[j] / 2 + 13; if (a * b <= 0 || Math.min(Math.abs(a), Math.abs(b)) < need) { ok = false; break; } }
      if (!ok) continue;
      for (const o of w.list) { if (Math.abs(o.i === i ? 9 : this.lane[o.i] - lane) > 2) continue; const lo = Math.max(t0, o.t0), hi = Math.min(end, o.end); for (let t = lo; t <= hi && ok; t += .8) { if (Math.abs(this.gap(this.run(i, t), this.run(o.i, t))) < half + this.L[o.i] / 2 + 11 && Math.abs(this._trip(e, t) + lane - this._trip(o, t) - this.lane[o.i]) < .85) ok = false; } if (!ok) break; }
      if (ok) { w.list.push(e); w.by.set(i, e); }
    }
    return w.i >= this.N;
  }
  /** Work on the next window a little at a time, so it never shows. */
  ahead(t) {
    if (this.work) { const all = this._cl ||= this.inLane.flatMap((x, l) => (this.into[l] >= 0 ? x : [])), i = all[this._ci = ((this._ci ?? -1) + 1) % all.length]; let x = (this.run(i, t) - this.work.a) % this.LEN; if (x < 0) x += this.LEN; if (x > this.LEN - 420) this._merge(i, 0, t + 440 / this.v[i]); }
    const n = Math.floor(t / WIN) + 1; if (this.wins.has(n)) return; if (!this.busy || this.busy.n !== n) this.busy = this._start(n); if (this._more(this.busy, 5)) { this._keep(this.busy); this.busy = null; } }
  _trip(e, t) { return (e.to - this.lane[e.i]) * (ss((t - e.t0) / LC) - ss((t - e.t1) / LC)); }

  /** Lane (a fraction while changing) of vehicle i. o, if given, gets .rate (lanes per second) and .blink (-1, 0, 1). */
  lat(i, t, plain, o) {
    const lane = this.lane[i]; let l = lane, rate = 0, blink = 0;
    if (this.into[lane] >= 0) { const s = this.run(i, t); let x = (s - this.work.a) % this.LEN; if (x < 0) x += this.LEN; if (x < this.work.b - this.work.a) { const m = this._merge(i, x, t), k = this.into[lane] - lane; l += k * this._over(x, m); if (o) { const a = (x - m.out) / m.D, b = (x - m.back) / m.E, v = this.v[i]; rate = k * (dss(a) / m.D - dss(b) / m.E) * v; blink = a > -.35 && a < .9 ? Math.sign(k) : b > -.35 && b < .9 ? -Math.sign(k) : 0; } } }
    if (!plain && t >= 0) { const e = this.window(Math.floor(t / WIN)).by.get(i); if (e) { l += this._trip(e, t); if (o) { const d = e.to - lane, a = t - e.t0, b = t - e.t1; rate += d * (dss(a / LC) - dss(b / LC)) / LC; if (a > -1.8 && a < LC * .85) blink = d; else if (b > -1.8 && b < LC * .85) blink = -d; } } }
    if (o) { o.rate = rate; o.blink = blink; } return l;
  }
}

// ---------------------------------------------------------------------------------------------------- shapes
const LAMP = { c: [.55, .55, .5], p: 0, r: .2, m: 0, e: 1 }, TAIL = { c: [.13, .006, .006], p: 0, r: .2, m: 0, e: 2 }, AMBER = { c: [.35, .1, .01], p: 0, r: .2, m: 0, e: 5 }, MARK = { c: [.4, .16, .03], p: 0, r: .3, m: 0, e: 7 }, WARM = { c: [.10, .085, .06], p: 0, r: .25, m: 0, e: 8 };
const DARK = { c: [.02, .021, .022], p: 0, r: .75, m: 0 }, STEEL = { c: [.16, .165, .17], p: 0, r: .5, m: .6 }, DECK = { c: [.075, .078, .082], p: 0, r: .62, m: .5 }, WHITE = { c: [.52, .52, .49], p: 0, r: .5, m: 0 }, HAZ = { c: [.62, .40, .02], p: 0, r: .5, m: 0 }, PANEL = { c: [.42, .42, .40], p: 0, r: .55, m: .1 }, GLASS = { c: [.012, .015, .018], p: 0, r: .07, m: 0 }, PAINT = { c: [.8, .8, .8], p: 1, r: .36, m: .15 }, WOOD = { c: [.16, .105, .06], p: 0, r: .85, m: 0 };
const box = (B, x0, y0, z0, x1, y1, z1, m, o) => B.box((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, (x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2, m, o);
let quadN = 0;
const quad = (B, a, b, c, d, m, away) => B.patch((u, v) => [0, 1, 2].map((k) => (u ? (v ? c[k] : b[k]) : (v ? d[k] : a[k]))), [0, 1], [0, 1], m, { group: 'q' + quadN++, away });
const rect = (B, x, y, z, w, h, m, e) => quad(B, [x - w / 2, y - h / 2, z], [x + w / 2, y - h / 2, z], [x + w / 2, y + h / 2, z], [x - w / 2, y + h / 2, z], m, [x, y, z - e]);   // faces along e*z
function tyre(B, x, z, r, w, n, dbl) { for (const s of [1, -1]) { const xo = s * x, xi = s * (x - w); B.lathe([0, r, z], 'x', [[r * .9, xi], [r, xi + s * .03], [r, xo - s * .03], [r * .9, xo]], n, M.rubber, { group: 'ty' + s + z }); B.lathe([0, r, z], 'x', [[0, xo - s * .02], [r * .62, xo - s * .015], [r * .9, xo]], n, M.steel, { group: 'tf' + s + z, inward: s < 0 }); if (dbl) B.lathe([0, r, z], 'x', [[0, xo - s * .012], [r * .55, xo - s * .008]], n, PANEL, { group: 'th' + s + z, inward: s < 0 }); } }

/** A car from its own surface curves with few triangles. k = 1 middle distance, 0 far. */
function carShape(style, k, lamps) {
  const g = shapeOf(style), S = g.S, B = new Builder(), span = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => a + (b - a) * i / n), P = M.paint, V = k ? [0, .4, .72, 1] : [0, .72, 1], G = g.bed || g.bbox || style === 11;
  B.patch((z, v) => g.side(z, v), span(g.zFs, g.zRs, k ? 9 : 4), V, P, { mirror: true, group: 'skin' });
  for (const [F, e] of [[g.front, -1], [g.rear, 1]]) { B.patch((a, v) => F(a, v), span(-1, 1, k ? 6 : 4), k ? [0, .14, .4, .72, 1] : [0, .5, 1], P, { group: 'skin' }); if (k) B.patch((a, v) => F(a, v, .012), span(-.6, .6, 3), e < 0 ? [.1, .36] : [0, .18], M.black, { group: 'gr' + e }); }
  const top = (z0, z1, m, F, dy = 0) => B.patch((a, t) => { const x0 = a * g.side(F ? F.zs : z0, 1)[0], ez = F ? F.edge(x0) : z0, z = ez + (z1 - ez) * t, x = a * g.side(clamp(z, g.zFs, g.zRs), 1)[0] * (F && t === 0 ? 1 : 1); return [x, g.topY(x, z) + dy, z]; }, k ? [-1, -.5, .5, 1] : [-1, 1], k && F ? [0, .5, 1] : [0, 1], m, { group: 'skin', away: [0, -3, (z0 + z1) / 2] });
  top(0, g.zA + .12, P, g.front); if (g.bed) { const [b0, b1] = g.bed; top(b0, b1, M.black, null, -.02); top(0, b1, P, g.rear); } else if (g.zD < g.zTail - .16) top(0, g.zD - .1, P, g.rear); if (g.open) top(g.zA, g.zD, M.seat, null, -.05);
  const a3 = k ? [-1, -.6, 0, .6, 1] : [-1, 1], t2 = [0, 1];
  B.patch((a, t) => g.screen(a, t * .97), a3, t2, M.gloss, { group: 'sc' });
  if (!g.open) { B.patch((a, t) => g.back(a, t * .97), a3, t2, M.gloss, { group: 'bk' }); B.patch((s, t) => g.flank(s, t), k ? span(0, 1, 3) : t2, t2, g.bbox ? P : M.gloss, { mirror: true, group: 'fl' }); if (g.bbox) B.patch((s, t) => { const p = g.flank(s, t); return [p[0] + .01, p[1], p[2]]; }, [.02, g.win[0][2] ?? .2], [.12, .85], M.gloss, { mirror: true, group: 'vw' });
    else if (k) for (const w of g.win) B.patch((s, t) => { const p = g.flank(s, t); return [p[0] + .008, p[1], p[2]]; }, [Math.min(w[2], .97), Math.min(w[2] + .035, 1)], t2, P, { mirror: true, group: 'pl' + w[0] });
    B.patch(g.roof, k ? [-1, -.86, 0, .86, 1] : [-1, 0, 1], k ? [0, .1, .9, 1] : [0, 1], P, { group: 'rf', away: [0, 0, .3] }); }
  if (k) for (const z of [g.zf, g.zr]) { const x = S.track / 2 + S.tw / 2, xw = g.X(z, S.r + .1) + .004; for (const s of [1, -1]) { B.lathe([0, S.r, z], 'x', [[0, s * xw], [g.Ra * .98, s * xw]], 9, M.void, { group: 'ar' + z + s, inward: s < 0 }); const xo = Math.max(x, xw + .012) * s; B.lathe([0, S.r, z], 'x', [[0, xo], [S.r * .66, xo]], 9, M.rim, { group: 'wh' + z + s, inward: s < 0 }); B.lathe([0, S.r, z], 'x', [[S.r * .66, xo], [S.r, xo - s * .015], [S.r, xo - s * .12]], 9, M.rubber, { group: 'wt' + z + s }); } }
  else for (const z of [g.zf, g.zr]) for (const s of [1, -1]) { const x = s * (g.X(z, .4) + .02); quad(B, [x, 0, z - S.r], [x, 0, z + S.r], [x, S.r * 2, z + S.r * .7], [x, S.r * 2, z - S.r * .7], M.rubber, [0, .3, z]); }
  for (const l of lamps) if (l.k < 2 && Math.abs(l.p[0]) > .2) rect(B, l.p[0], l.p[1] + COM_H, l.p[2] + (l.k ? .025 : -.025), k ? .24 : .32, k ? .10 : .14, l.k ? TAIL : LAMP, l.k ? 1 : -1);
  if (k) for (const s of [1, -1]) { const f = g.front(.86 * s, .6, .02), r = g.rear(.86 * s, .6, .02); rect(B, f[0], f[1], f[2] - .01, .1, .07, AMBER, -1); rect(B, r[0], r[1], r[2] + .01, .1, .07, AMBER, 1); }
  return B;
}

/** Whoever is at the wheel: head and shoulders, no more than a shape behind the glass. */
function driver(style) { const { x, y, z, k } = shapeOf(style).seat3, B = new Builder(), m = { c: [.03, .028, .028], p: 0, r: .9, m: 0 }, ring = (p) => p.map(([a, b]) => [a * k, b * k]); B.lathe([-x, y, z + .04], 'y', ring([[.17, 0], [.21, .32], [.205, .43], [.09, .52], [.06, .6]]), 8, m, { group: 'body' }); B.lathe([-x, y, z], 'y', ring([[0, .55], [.085, .58], [.12, .69], [.105, .80], [0, .87]]), 8, m, { group: 'head' }); return B; }

/** Lorries and the coach: origin on the road under the middle, nose at -z. Gives the body, wheel places and lamp places. */
function truckShape(id, k, wheelsIn) {
  const kd = KIND[K_OF[id]], B = new Builder(), h = kd.W / 2, f = -kd.L / 2, r = kd.L / 2, wh = [], lamps = [], near = k > 1;
  const wheels = (z, x = 1.2, w = .3, R = .5) => { wh.push([x, z, R]); if (wheelsIn) tyre(B, x, z, R, w, near ? 14 : 8, near); };
  const lights = (yh, yt, zt = r, x = h - .3) => { for (const s of [1, -1]) { rect(B, s * (h - .36), yh, f - .012, .42, .2, LAMP, -1); rect(B, s * (h - .1), yh, f - .012, .1, .16, AMBER, -1); rect(B, s * x, yt, zt + .012, .34, .16, TAIL, 1); rect(B, s * (x - .26), yt, zt + .012, .12, .14, AMBER, 1); lamps.push([s * (h - .36), yh, f - .05, 0], [s * x, yt, zt + .05, 1]); } };
  const cab = (len, top, hb = .42) => { // tractor
    const b = f + len; box(B, -h, hb, f + .1, h, 1.75, b, PAINT); box(B, -h, 1.75, f + .02, h, 2.62, b, PAINT, { taper: .98 }); box(B, -h + .04, 2.62, f + .3, h - .04, top, b, PAINT, { taper: .86 });
    box(B, -h + .02, hb - .1, f, h - .02, 1.0, f + .3, M.black); quad(B, [-h + .1, 1.62, f + .005], [h - .1, 1.62, f + .005], [h - .14, 2.52, f + .005], [-h + .14, 2.52, f + .005], GLASS, [0, 2, f + 1]); quad(B, [-.85, 1.06, f + .09], [.85, 1.06, f + .09], [.85, 1.52, f + .09], [-.85, 1.52, f + .09], M.black, [0, 1.3, f + 1]);
    for (const s of [1, -1]) { quad(B, [s * (h + .006), 1.6, f + .25], [s * (h + .006), 1.6, f + 1.3], [s * (h + .001), 2.45, f + 1.3], [s * (h + .001), 2.45, f + .4], GLASS, [0, 2, f + .8]); if (near) { box(B, s * (h + .16) - .05, 1.65, f + .12, s * (h + .16) + .05, 2.4, f + .3, M.black); box(B, s * h - .16, 2.3, f + .18, s * h + .16, 2.34, f + .22, M.black); box(B, s * h - .1, .55, f + 1.35, s * h + .02, 1.05, b + (len > 2 ? .9 : .1), STEEL); } }
    for (const x of [-.8, -.27, .27, .8]) rect(B, x, top - .08, f + .285, .16, .07, MARK, -1); if (near) for (let i = 0; i < 3; i++) box(B, -.8, 1.12 + i * .14, f + .06, .8, 1.17 + i * .14, f + .1, M.chrome);
  };
  const frame = (z0, z1, y = .95) => { box(B, -.45, y - .28, z0, .45, y, z1, DARK); };
  const marks = (z0, z1, y, n) => { for (let i = 0; i < n; i++) for (const s of [1, -1]) { const z = z0 + (z1 - z0) * (i + .5) / n, x = s * (h + .006); quad(B, [x, y - .05, z - .09], [x, y - .05, z + .09], [x, y + .05, z + .09], [x, y + .05, z - .09], MARK, [0, y, z]); } };
  const under = (z0, z1) => { for (const s of [1, -1]) box(B, s * h - .04, .5, z0, s * h + .02, .92, z1, PANEL); };
  if (id === 'box') {
    cab(1.9, 2.75); frame(f + .5, r); box(B, -h, .98, f + 2.05, h, 3.5, r, WHITE); quad(B, [h + .006, 1.5, -1], [h + .006, 1.5, 3], [h + .006, 2.9, 3], [h + .006, 2.9, -.4], PAINT, [0, 2, 1]); quad(B, [-h - .006, 1.5, -1], [-h - .006, 1.5, 3], [-h - .006, 2.9, 3], [-h - .006, 2.9, -.4], PAINT, [0, 2, 1]); if (near) { box(B, -.03, 1.05, r, .03, 3.4, r + .02, DARK); for (const s of [1, -1]) box(B, s * .3 - .02, 1.05, r, s * .3 + .02, 3.4, r + .035, STEEL); }
    marks(f + 2.2, r, 1.04, 4); wheels(f + 1.1); wheels(r - 1.9); lights(.72, .8);
  } else if (id === 'artic') {
    cab(2.35, 3.55); frame(f + .5, r - .4); box(B, -h, 1.05, f + 2.85, h, 4, r, WHITE); for (const s of [1, -1]) { const x = s * (h + .006); quad(B, [x, 1.35, f + 3.4], [x, 1.35, r - 2.2], [x, 2.0, r - .8], [x, 2.0, f + 3.4], PAINT, [0, 2, 0]); quad(B, [x, 2.15, f + 3.4], [x, 2.15, r - .5], [x, 2.35, r - .1], [x, 2.35, f + 3.4], PAINT, [0, 2, 0]); }
    if (near) { for (const x of [-.75, -.4, .4, .75]) box(B, x - .02, 1.1, r, x + .02, 3.9, r + .03, STEEL); box(B, -.02, 1.1, r, .02, 3.9, r + .02, DARK); } under(-2.2, 2.6); marks(f + 3, r, 1.12, 6); wheels(f + 1.3); wheels(f + 4.6); wheels(r - 1.6); wheels(r - 2.75); lights(.72, .85);
  } else if (id === 'tanker') {
    cab(2.35, 3.0); frame(f + .5, r - .2, 1.15); const c = 2.12, R = 1.15, z0 = f + 2.95, z1 = r - .1; B.lathe([0, c, 0], 'z', [[0, z0 - .12], [R * .7, z0 - .06], [R, z0 + .25], [R, z1 - .25], [R * .7, z1 - .04], [0, z1 + .02]], near ? 18 : 10, { c: [.42, .43, .44], p: 0, r: .24, m: .85 }, { group: 'tank' }); for (const z of [.24, .42, .6, .78]) B.lathe([0, c, z0 + (z1 - z0) * z], 'z', [[R + .02, -.06], [R + .02, .06]], near ? 18 : 10, PAINT, { group: 'band' + z });
    box(B, -.3, c + R - .05, z0 + 1, .3, c + R + .12, z1 - 1, STEEL); under(-1.8, 2.4); marks(f + 3, r, 1.0, 5); wheels(f + 1.3); wheels(f + 4.4); wheels(r - 1.5); wheels(r - 2.65); lights(.72, .85, r, h - .4); box(B, -h, .6, r - .15, h, 1.0, r, HAZ);
  } else if (id === 'coach') {
    box(B, -h, .38, f, h, 1.55, r, PAINT); box(B, -h + .03, 1.55, f + .06, h - .03, 2.75, r - .03, WARM); box(B, -h, 2.75, f + .1, h, 3.3, r, PAINT, { taper: .95 }); box(B, -.8, 3.28, -1.4, .8, 3.45, 1.2, WHITE); quad(B, [-h + .08, 1.2, f - .008], [h - .08, 1.2, f - .008], [h - .12, 2.85, f + .05], [-h + .12, 2.85, f + .05], GLASS, [0, 2, 0]);
    for (const s of [1, -1]) { for (let i = 0; i <= 8; i++) { const z = f + .1 + (kd.L - .2) * i / 8; box(B, s * h - .025, 1.5, z - .06, s * h + .004, 2.8, z + .06, DARK); } quad(B, [s * (h + .006), .75, f + .1], [s * (h + .006), .75, r - .1], [s * (h + .006), .92, r - .1], [s * (h + .006), .92, f + .1], WHITE, [0, .8, 0]); }
    rect(B, 0, 3.05, f + .085, 1.5, .24, MARK, -1); rect(B, 0, 1.2, r + .008, 1.8, .5, M.black, 1); wheels(f + 2.6, 1.23); wheels(r - 2.9, 1.23); lights(.72, .95);
  } else if (id === 'transporter') { // one long slope from the road, over the cab
    const [a, b, c] = RAMP.transporter; cab(2.3, 3.05); frame(f + .5, r - 5, .8);
    B.patch((x, i) => [x * h, [a, b, c][i][1], [a, b, c][i][0]], [-1, 1], [0, 1, 2], DECK, { group: 'deck', away: [0, -9, 0] }); B.patch((x, i) => [x * h, [a, b, c][i][1] - [.05, .16, .16][i], [a, b, c][i][0]], [-1, 1], [0, 1, 2], DARK, { group: 'deckb', away: [0, 19, 0] });
    const at = (z) => (z > b[0] ? a[1] + (b[1] - a[1]) * (z - a[0]) / (b[0] - a[0]) : b[1] + (c[1] - b[1]) * (z - b[0]) / (c[0] - b[0]));
    for (const s of [1, -1]) { for (const [p, q] of [[a, b], [b, c]]) { const x = s * (h - .04); for (const [xx, aw] of [[x + s * .04, 0], [x - s * .05, 3 * s]]) quad(B, [xx, p[1] - .16, p[0]], [xx, q[1] - .16, q[0]], [xx, q[1] + .16, q[0]], [xx, p[1] + .16, p[0]], HAZ, [aw, 1, 0]); quad(B, [x - s * .05, p[1] + .16, p[0]], [x - s * .05, q[1] + .16, q[0]], [x + s * .04, q[1] + .16, q[0]], [x + s * .04, p[1] + .16, p[0]], HAZ, [x, -9, 0]); }
      for (const z of [-5.4, -2.6, .2, 2.8]) box(B, s * (h - .1) - .05, .7, z - .07, s * (h - .1) + .05, at(z) - .1, z + .07, PAINT); for (let i = 0; i < (near ? 9 : 4); i++) { const n = near ? 9 : 4, z = a[0] + (c[0] - a[0]) * (i + .5) / n; box(B, s * (h - .02) - .04, at(z) + .1, z - .06, s * (h - .02) + .04, at(z) + .24, z + .06, MARK); } }
    box(B, -h + .1, .62, -6, h - .1, .8, 3.4, DARK); for (let i = 1; i < (near ? 16 : 5); i++) { const n = near ? 16 : 5, z = a[0] + (b[0] - a[0]) * i / n; quad(B, [-h + .1, at(z) + .008, z - .05], [h - .1, at(z) + .008, z - .05], [h - .1, at(z) + .03, z + .05 * 0], [-h + .1, at(z) + .03, z], STEEL, [0, -9, z]); }
    if (k) { B.cargo = [[7, 0, .8, -3.3, 0x8f9a3a]]; } wheels(f + 1.25, 1.24); wheels(2.0, 1.24, .3, .42); wheels(3.0, 1.24, .3, .42); lights(.72, .56, r - 4.2, h - .3); box(B, -h + .1, .4, r - 4.5, h - .1, .7, r - 4.2, DARK);
  } else if (id === 'dropback') { // ride inside
    const [a, b] = RAMP.dropback, z0 = f + 2.9; cab(2.35, 3.3); frame(f + .5, b[0], .62); box(B, -h, .52, z0, h, .75, b[0], DECK); for (const s of [1, -1]) { box(B, s * h - (s > 0 ? .08 : 0), .75, z0, s * h + (s > 0 ? 0 : .08), 3.7, b[0], PAINT); for (let i = 1; i < 6; i++) if (near) { const z = z0 + (b[0] - z0) * i / 6; box(B, s * (h - .1) - .025, .75, z - .04, s * (h - .1) + .025, 3.6, z + .04, STEEL); } const x = s * (h + .006); quad(B, [x, 1.7, z0 + .5], [x, 1.7, b[0] - .5], [x, 2.4, b[0] - .9], [x, 2.4, z0 + .9], WHITE, [0, 2, 0]); }
    box(B, -h, 3.7, z0, h, 3.8, b[0], PANEL); box(B, -h, .75, z0, h, 3.7, z0 + .1, WOOD); quad(B, [-h + .1, .765, z0 + .1], [h - .1, .765, z0 + .1], [h - .1, .765, b[0]], [-h + .1, .765, b[0]], WOOD, [0, -5, 0]); for (let i = 0; i < 3; i++) { const z = z0 + 1.6 + i * 3.2; box(B, -.6, 3.62, z - .07, .6, 3.69, z + .07, WARM); }
    quad(B, [-h + .1, b[1], b[0]], [h - .1, b[1], b[0]], [h - .1, a[1], a[0]], [-h + .1, a[1], a[0]], DECK, [0, -9, b[0]]); quad(B, [-h + .1, b[1] - .1, b[0]], [h - .1, b[1] - .1, b[0]], [h - .1, a[1] - .05, a[0]], [-h + .1, a[1] - .05, a[0]], DARK, [0, 19, b[0]]); for (const s of [1, -1]) for (let i = 0; i < 5; i++) { const t = (i + .5) / 5, z = b[0] + (a[0] - b[0]) * t, y = b[1] + (a[1] - b[1]) * t; quad(B, [s * (h - .28) - .13, y + .015, z - .25], [s * (h - .28) + .13, y + .015, z - .25], [s * (h - .28) + .13, y - .06, z + .2], [s * (h - .28) - .13, y - .06, z + .2], i % 2 ? HAZ : DARK, [0, -9, z]); box(B, s * (h - .05) - .03, y, z - .05, s * (h - .05) + .03, y + .12, z + .05, MARK); }
    marks(z0, b[0], .64, 6); for (const s of [1, -1]) rect(B, s * (h - .3), 3.74, b[0] + .012, .3, .08, TAIL, 1); wheels(f + 1.3); wheels(f + 4.6); wheels(b[0] - 1.6, 1.22, .3, .42); wheels(b[0] - 2.7, 1.22, .3, .42); lights(.72, .6, b[0], h - .06); B.cargo = null;
  } else if (id === 'wedge') {
    const [a, b, c] = RAMP.wedge; cab(2.1, 2.55); frame(f + .5, r - 2.6, .62); B.patch((x, i) => [x * h, [a, b, c][i][1], [a, b, c][i][0]], [-1, 1], [0, 1, 2], DECK, { group: 'deck', away: [0, -9, 0] }); B.patch((x, i) => [x * h, [a, b, c][i][1] - [.04, .15, .15][i], [a, b, c][i][0]], [-1, 1], [0, 1, 2], DARK, { group: 'deckb', away: [0, 19, 0] });
    for (const s of [1, -1]) { for (const [p, q] of [[a, b], [b, c]]) { const x = s * h; quad(B, [x, p[1] - .14, p[0]], [x, q[1] - .14, q[0]], [x, q[1] + .1, q[0]], [x, p[1] + .1, p[0]], HAZ, [0, 1, 0]); quad(B, [x, q[1] + .1, q[0]], [x, p[1] + .1, p[0]], [x - s * .07, p[1] + .1, p[0]], [x - s * .07, q[1] + .1, q[0]], HAZ, [x, -9, 0]); quad(B, [x - s * .07, p[1] - .02, p[0]], [x - s * .07, q[1] - .02, q[0]], [x - s * .07, q[1] + .1, q[0]], [x - s * .07, p[1] + .1, p[0]], HAZ, [3 * s, 1, 0]); } box(B, s * (h - .3) - .06, .6, -1.6, s * (h - .3) + .06, 1.6, -1.45, STEEL); }
    box(B, -.9, 2.55, f + .7, .9, 2.68, f + 1.0, MARK); wheels(f + 1.1); wheels(1.2, 1.22, .3, .45); lights(.72, .5, r - 2.5, h - .3); box(B, -h + .1, .36, r - 2.8, h - .1, .64, r - 2.5, DARK);
  }
  return { B, wheels: wh, lamps };
}
// driving surfaces, rear to front, [z, y]
const RAMP = { transporter: [[8.7, .05], [-5.7, 3.42], [-8.5, 3.62]], dropback: [[9.1, .05], [5.0, .75]], wedge: [[5.3, .05], [-2.6, 1.78], [-3.4, 1.9]] };
function farTruck(id) { const { B } = truckShape(id, 0, false); void B; const kd = KIND[K_OF[id]], C = new Builder(), h = kd.W / 2, f = -kd.L / 2, r = kd.L / 2; const cl = id === 'coach' ? kd.L : 2.3;
  box(C, -h, .45, f, h, id === 'coach' ? 1.5 : 2.9, f + cl, PAINT); if (id === 'coach') { box(C, -h + .02, 1.5, f + .05, h - .02, 2.75, r, WARM); box(C, -h, 2.75, f, h, 3.35, r, PAINT); } else quad(C, [-h + .1, 1.6, f - .01], [h - .1, 1.6, f - .01], [h - .1, 2.5, f - .01], [-h + .1, 2.5, f - .01], GLASS, [0, 2, 0]);
  if (id === 'box' || id === 'artic') box(C, -h, 1, f + 2.6, h, kd.H, r, WHITE); if (id === 'tanker') box(C, -1.05, 1, f + 2.9, 1.05, 3.25, r, { c: [.42, .43, .44], p: 0, r: .3, m: .8 }); if (id === 'dropback') { box(C, -h, .55, f + 2.9, h, 3.8, 4.95, PAINT); rect(C, 0, 2.25, 4.97, h * 2 - .2, 2.8, WARM, 1); quad(C, [-h, .75, 5], [h, .75, 5], [h, .05, 9.1], [-h, .05, 9.1], DECK, [0, -9, 5]); }
  if (RAMP[id]?.length > 2) { const R = RAMP[id]; C.patch((x, i) => [x * h, R[i][1], R[i][0]], [-1, 1], [0, 1, 2], DECK, { group: 'd', away: [0, -9, 0] }); C.patch((x, i) => [x * h, R[i][1] - .15, R[i][0]], [-1, 1], [0, 1, 2], DARK, { group: 'e', away: [0, 19, 0] }); for (const s of [1, -1]) quad(C, [s * h, R[0][1] - .1, R[0][0]], [s * h, R[1][1] - .15, R[1][0]], [s * h, R[1][1] + .16, R[1][0]], [s * h, R[0][1] + .16, R[0][0]], HAZ, [0, 1, 0]); }
  if (id !== 'coach') box(C, -1.1, .15, f + .6, 1.1, 1, r - (RAMP[id] ? 5 : .4), DARK); return C; }

const TW = 1024;
/** All shapes in one float texture, two texels per corner: position + packed normal, packed colour + packed finish. */
class Shapes {
  constructor(quality) {
    this.parts = []; this.n = 0; this.car = []; this.truck = {}; const q = quality === 'low' ? 'low' : 'med';
    STYLES.forEach((S, i) => {
      const t = buildBody(i, q), full = this.add([this.from(t.solid, COM_H), this.from(driver(i).finish(0), 0)]), glass = this.add([this.from(t.glass, COM_H, true)]), w = buildWheel(i, 'low'), g = w.attributes;
      const wheel = this.add([{ pos: g.position.array, nrm: g.normal.array, col: g.color.array, mat: g.aMat.array, index: w.index.array, dy: 0 }]); w.dispose();
      const lm = t.lamps.filter((l) => l.k < 2), pickL = (k, s) => { const c = lm.filter((l) => l.k === k && l.p[0] * s > .02); if (!c.length) return null; let x = 0, y = 0, z = 0; for (const l of c) { x += l.p[0]; y += l.p[1] + COM_H; z += l.p[2]; } return [x / c.length, y / c.length, z / c.length, k]; };
      this.car.push({ full, glass, wheel, mid: this.add([this.from(carShape(i, 1, t.lamps).finish(0), 0)]), far: this.add([this.from(carShape(i, 0, t.lamps).finish(0), 0)]), lamps: [pickL(0, 1), pickL(0, -1), pickL(1, 1), pickL(1, -1)].filter(Boolean), wheels: [0, 1, 2, 3].map((k) => [(k & 1 ? 1 : -1) * S.track / 2, k < 2 ? S.zf : S.zf + S.wb, S.r]) });
    });
    for (const { id } of HEAVY) {
      const n = truckShape(id, 2, false), m = truckShape(id, 1, true), cargo = (B) => (B.cargo || []).map(([st, x, y, z, col]) => { const c = this.from(carShape(st, 1, []).finish(0), y); c.dz = z; c.fix = new THREE.Color(col); return c; });
      this.truck[id] = { full: this.add([this.from(n.B.finish(0), 0), ...cargo(n.B)]), mid: this.add([this.from(m.B.finish(0), 0), ...cargo(m.B)]), far: this.add([this.from(farTruck(id).finish(0), 0)]), lamps: n.lamps, wheels: n.wheels.flatMap(([x, z, r]) => [[x - .15, z, r], [-x + .15, z, r]]) };
    }
    { const B = new Builder(); tyre(B, .15, 0, 1, .3, 14, true); const t = B.finish(-1), p = t.pos, ix = []; for (let i = 0; i < t.index.length; i += 3) { const a = t.index[i], b = t.index[i + 1], c = t.index[i + 2]; if (p[a * 3] + p[b * 3] + p[c * 3] > -.05 || true) ix.push(a, b, c); } for (let i = 0; i < p.length; i += 3) { p[i + 1] *= .5; p[i + 2] *= .5; } this.big = this.add([{ pos: p, nrm: t.nrm, col: t.col, mat: t.mat, index: ix, dy: 0 }]); }
    this.pack();
  }
  from(t, dy, glass) { return { pos: t.pos, nrm: t.nrm, col: t.col, mat: t.mat, index: t.index, dy, glass }; }
  add(list) { const at = this.n; let c = 0; for (const p of list) { if (p.glass) { const k = []; for (let i = 0; i < p.index.length; i += 3) if (Math.round(p.mat[p.index[i] * 4 + 3] * 10) !== 9) k.push(p.index[i], p.index[i + 1], p.index[i + 2]); p.index = k; } p.at = this.n; this.parts.push(p); this.n += p.index.length; c += p.index.length; } return { at, n: c }; }
  pack() {
    const rows = Math.ceil(this.n * 2 / TW), D = this.data = new Float32Array(rows * TW * 4);
    for (const p of this.parts) for (let k = 0; k < p.index.length; k++) {
      const i = p.index[k], o = (p.at + k) * 8; D[o] = p.pos[i * 3]; D[o + 1] = p.pos[i * 3 + 1] + p.dy; D[o + 2] = p.pos[i * 3 + 2] + (p.dz || 0);
      let x = p.nrm[i * 3], y = p.nrm[i * 3 + 1], z = p.nrm[i * 3 + 2]; const l = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1; x /= l; y /= l; z /= l; if (y < 0) { const a = (1 - Math.abs(z)) * (x >= 0 ? 1 : -1), b = (1 - Math.abs(x)) * (z >= 0 ? 1 : -1); x = a; z = b; }
      D[o + 3] = Math.round((x * .5 + .5) * 4095) + Math.round((z * .5 + .5) * 4095) * 4096;
      const paint = p.mat[i * 4] >= .5, fix = p.fix && paint, c = (j) => Math.round(255 * Math.sqrt(clamp(p.col[i * 3 + j] * (fix ? [p.fix.r, p.fix.g, p.fix.b][j] : 1), 0, 1)));
      D[o + 4] = c(0) + c(1) * 256 + c(2) * 65536; D[o + 5] = (paint && !fix ? 1 : 0) + Math.round(clamp(p.mat[i * 4 + 1], 0, 1) * 63) * 2 + Math.round(clamp(p.mat[i * 4 + 2], 0, 1) * 63) * 128 + Math.round(p.mat[i * 4 + 3] * 10) * 8192;
    }
    this.parts = null; const t = this.tex = new THREE.DataTexture(D, TW, rows, THREE.RGBAFormat, THREE.FloatType); t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true;
    this.data = null;
  }
}

const PULL = `attribute vec4 iA, iX, iY, iZ, iP, iS, iD; uniform highp sampler2D uGeo;
vec3 tPos, tNrm; vec4 tB;
void pull() { float vi = position.x; tPos = vec3(0.); tNrm = vec3(0., 1., 0.); tB = vec4(0.);
  if (vi < iA.y) { int o = int(iA.x + vi + .5) * 2; vec4 a = texelFetch(uGeo, ivec2(o % ${TW}, o / ${TW}), 0); tB = texelFetch(uGeo, ivec2((o + 1) % ${TW}, o / ${TW}), 0); tPos = a.xyz;
    vec2 e = vec2(mod(a.w, 4096.), floor(a.w / 4096.)) / 4095. * 2. - 1.; vec3 n = vec3(e.x, 1. - abs(e.x) - abs(e.y), e.y); if (n.y < 0.) n.xz = (1. - abs(n.zx)) * vec2(n.x >= 0. ? 1. : -1., n.z >= 0. ? 1. : -1.); tNrm = normalize(n);
    if (iD.w > .001) { vec3 d = tPos - iD.xyz; float f = exp(-dot(d, d) * .55), r = fract(sin(dot(floor(tPos * 5.), vec3(12.99, 78.23, 37.72))) * 43758.5); vec3 q = normalize(vec3(0., .55, 0.) - iD.xyz); tPos += q * iD.w * f * (.65 + .7 * r) + (vec3(r, fract(r * 7.), fract(r * 13.)) - .5) * iD.w * (.10 + .35 * f); tNrm = normalize(tNrm + (vec3(r, fract(r * 5.), fract(r * 11.)) - .5) * min(1., iD.w * 2.) * (.2 + f)); } }
  tPos = iX.xyz * tPos.x + iY.xyz * tPos.y + iZ.xyz * tPos.z + vec3(iX.w, iY.w, iZ.w); tNrm = iX.xyz * tNrm.x + iY.xyz * tNrm.y + iZ.xyz * tNrm.z; }`;
function trafficMaterial(tex, glass) {
  const m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 1 }), u = m.userData.u = { uGeo: { value: tex } };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${PULL}\nvarying vec3 vC; varying vec4 vF, vL; varying float vFade;`).replace('#include <beginnormal_vertex>', 'pull(); vec3 objectNormal = tNrm;')
      .replace('#include <begin_vertex>', `vec3 transformed = tPos; { vec3 c = vec3(mod(tB.x, 256.), mod(floor(tB.x / 256.), 256.), floor(tB.x / 65536.)) / 255.; c *= c; float f = tB.y, p = mod(f, 2.); vC = mix(c, c * iP.rgb, p);
  vF = vec4(mod(floor(f / 2.), 64.) / 63., mod(floor(f / 128.), 64.) / 63., floor(f / 8192.), p); vL = vec4(iS.x, iS.y, dot(tPos - vec3(iX.w, iY.w, iZ.w), iX.xyz) > 0. ? iS.w : iS.z, iD.w); vFade = iA.z; }`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vC; varying vec4 vF, vL; varying float vFade;')
      .replace('#include <color_fragment>', `if (vFade < .995) { float d = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(.06711056, .00583715)))); if (d > vFade) discard; }\ndiffuseColor.rgb = vC * (1. - min(.45, vL.w * .8) * vF.w);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(vF.x + vL.w * .3 * vF.w, .05, 1.);').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vF.y;')
      .replace('#include <emissivemap_fragment>', `{ float id = floor(vF.z + .5);
  if (id == 1.) totalEmissiveRadiance += vec3(1., .92, .78) * vL.x * 6.; else if (id == 2.) totalEmissiveRadiance += vec3(1., .02, .012) * (vL.x * .8 + vL.y * 2.2); else if (id == 3.) totalEmissiveRadiance += vec3(1., .02, .012) * vL.y * 2.6;
  else if (id == 5.) totalEmissiveRadiance += vec3(1., .36, .03) * vL.z * 3.5; else if (id == 7.) totalEmissiveRadiance += vec3(1., .42, .06) * 1.5 * vL.x; else if (id == 8.) totalEmissiveRadiance += vec3(1., .66, .34) * .2 * vL.x; }`);
  };
  if (glass) { m.transparent = true; m.depthWrite = false; const f = m.onBeforeCompile; m.onBeforeCompile = (s) => { f(s); s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', 'diffuseColor.a = .2 + .6 * pow(1. - clamp(abs(dot(normalize(vViewPosition), normal)), 0., 1.), 4.);\n#include <opaque_fragment>'); }; }
  m.customProgramCacheKey = () => (glass ? 'hwy-traffic-glass' : 'hwy-traffic'); return m;
}
const STRIDE = 28;
class Pull {
  constructor(cap, verts, index, mat, depth) {
    this.cap = cap; this.verts = verts; this.n = 0; this.a = new Float32Array(cap * STRIDE); const g = this.g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', index); g.setDrawRange(0, verts); g.instanceCount = 0; g.boundingSphere = new THREE.Sphere(V3(), 1e6);
    this.buf = new THREE.InstancedInterleavedBuffer(this.a, STRIDE, 1).setUsage(THREE.DynamicDrawUsage); ['iA', 'iX', 'iY', 'iZ', 'iP', 'iS', 'iD'].forEach((n, i) => g.setAttribute(n, new THREE.InterleavedBufferAttribute(this.buf, 4, i * 4)));
    const m = this.mesh = new THREE.Mesh(g, mat); m.frustumCulled = false; m.matrixAutoUpdate = false; m.receiveShadow = true; if (depth) { m.castShadow = true; m.customDepthMaterial = depth; }
  }
  begin() { this.n = 0; }
  put(geo, X, Y, Z, x, y, z, paint, fade, st, dent) {
    if (this.n >= this.cap) return; const a = this.a; let o = this.n++ * STRIDE; a[o] = geo.at; a[o + 1] = geo.n; a[o + 2] = fade; a[o + 3] = 0; a[o + 4] = X.x; a[o + 5] = X.y; a[o + 6] = X.z; a[o + 7] = x; a[o + 8] = Y.x; a[o + 9] = Y.y; a[o + 10] = Y.z; a[o + 11] = y; a[o + 12] = Z.x; a[o + 13] = Z.y; a[o + 14] = Z.z; a[o + 15] = z;
    a[o + 16] = paint.r; a[o + 17] = paint.g; a[o + 18] = paint.b; a[o + 19] = 0; a[o + 20] = st[0]; a[o + 21] = st[1]; a[o + 22] = st[2]; a[o + 23] = st[3]; if (dent) { a[o + 24] = dent[0]; a[o + 25] = dent[1]; a[o + 26] = dent[2]; a[o + 27] = dent[3]; } else a[o + 24] = a[o + 25] = a[o + 26] = a[o + 27] = 0;
  }
  end() { this.g.instanceCount = this.n; this.mesh.visible = this.n > 0; if (this.n) { this.buf.clearUpdateRanges(); this.buf.addUpdateRange(0, this.n * STRIDE); this.buf.needsUpdate = true; } }
}

// ---------------------------------------------------------------------------------------------------- the traffic itself
const G_DRIVEN = ((4 << 16) | 2 | 32) >>> 0, G_CALM = ((4 << 16) | 2) >>> 0, G_WRECK = (((4 | 32) << 16) | 1 | 2 | 4 | 32) >>> 0, G_SPENT = ((4 << 16) | 1 | 2 | 4) >>> 0, G_FADE = ((16 << 16) | 1) >>> 0, G_SOLID = ((1 << 16) | 0xffff) >>> 0;   // member PROP: cars and wheels meet it, the camera and the line of sight do not. 32 marks a wreck: vehicles still driving never touch each other, only wrecks
const ON = 0, SHAKEN = 1, WRECK = 2, FADE = 3, GONE = 4;
const NEAR = 58, FAR = 78, SEE = 330;           // metres along the road: gets a body, loses it, is watched at all
const WRECK_AT = 4.6;                           // speed change in m/s that ends a vehicle's working day
const LANE = 3.7;
const V3 = () => new THREE.Vector3(), _x = V3(), _y = V3(), _z = V3(), _p = V3(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), ZERO = { x: 0, y: 0, z: 0 }, PARK = { x: 0, y: -900, z: 0 };

export class Traffic {
  constructor(ctx, root, road, { quality = ctx.quality || 'med', seed = 7, density = 1, tune = null } = {}) {
    this.ctx = ctx; this.root = root; this.road = road; this.quality = quality; this.clock = 0; this.alpha = 1; this.live = []; this.near = new Set(); this.crash = new Set(); this.wheelsOff = [];
    const P = this.plan = new Plan(road, seed, density), N = this.N = P.N;
    this.st = new Uint8Array(N); this.os = new Float64Array(N); this.ov = new Float64Array(N); this.ou = new Float64Array(N); this.oul = new Float64Array(N); this.k = new Int8Array(N); this.hold = new Float64Array(N); this.yaw = new Float64Array(N);
    this.pos0 = new Float64Array(N); this.pou = new Float64Array(N); this.pos1 = new Float64Array(N); // offsets one step earlier, for smooth drawing
    this.brake = new Float32Array(N); this.hitAt = new Float64Array(N).fill(-99); this.body = new Array(N).fill(null); this.wr = new Map(); this.moved = new Uint8Array(N);
    this.sNow = new Float64Array(N); this.uNow = new Float64Array(N); this.act = []; this.bodied = []; this.seen = new Uint8Array(N); this.pool = new Map(); this.recs = new WeakMap(); this.players = []; this.lat = { rate: 0, blink: 0 }; this.f = {}; this.calm = false; this.count = 0;
    this.stats = { vehicles: N, bodies: 0, wrecks: 0, dodges: 0, crashes: 0, nearMisses: 0 };
    this.visual = !!(ctx.scene && root && !ctx.headless); if (this.visual) this._visuals(tune);
  }
  onNearMiss(cb) { (this._nm ||= new Set()).add(cb); return () => this._nm.delete(cb); }
  onCrash(cb) { (this._cr ||= new Set()).add(cb); return () => this._cr.delete(cb); }
  _emit(set, e) { if (set) for (const f of [...set]) f(e); }

  // ---- places
  /** Pose of vehicle i on the road at s, u: position into p, axes into X Y Z (Z points backwards). */
  _pose(s, u, yaw, p, X, Y, Z) {
    const f = this.road.frame(s, this.f), b = f.bank || 0; p.set(f.x + f.rx * u, f.y + b * u, f.z + f.rz * u);
    X.set(f.rx, b, f.rz); X.normalize(); Z.set(-f.tx, -f.ty, -f.tz); if (yaw) { const c = Math.cos(yaw), n = Math.sin(yaw); _t.copy(X); X.multiplyScalar(c).addScaledVector(Z, n); Z.multiplyScalar(c).addScaledVector(_t, -n); } Y.crossVectors(Z, X).normalize(); X.crossVectors(Y, Z).normalize(); // yaw > 0 turns right
  }
  _toll(i, s, lane) { const T = this.road.TOLL; if (!T) return 0; const d = this.plan.gap(T.s0, s); if (d < -75 || d > 115) return 0; const w = ss((d + 75) / 60) * (1 - ss((d - (T.s1 - T.s0) - 12) / 60)); return (Math.round(lane) % 2 ? 1 : -1) * .32 * w; } // keep clear of the islands
  _place(i, t, o) { // scheduled place plus what has happened to it since
    const P = this.plan, l = P.lat(i, t, false, this.lat), s = this.road.wrap(P.run(i, t)); o.s = s; o.u = this.road.laneU(l) + P.lean[i]; o.rate = this.lat.rate * LANE; o.blink = this.lat.blink; o.u += this._toll(i, s + this.os[i], l + Math.round(this.ou[i] / LANE)) - 0; return o;
  }

  // ---- bodies
  _make(i) {
    const { physics, RAPIER } = this.ctx, kd = KIND[this.plan.kind[i]], key = this.plan.kind[i], free = this.pool.get(key)?.pop(); if (free) { free.body.setEnabled(true); return free; }
    const D = RAPIER.ColliderDesc, cols = [], hull = (pts) => cols.push(D.convexHull(new Float32Array(pts))), cub = (x0, y0, z0, x1, y1, z1) => cols.push(D.cuboid((x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2).setTranslation((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)), h = kd.W / 2, f = -kd.L / 2, r = kd.L / 2;
    if (kd.car) {
      const S = STYLES[kd.style], a = [], push = (x, y, z) => a.push(x, y, z, -x, y, z); for (const e of [-1, 1]) { push(h - .22, .03, e * (r - .55)); push(h - .02, .28, e * (r - .4)); push(h - .28, S.hull[1], e * r); push(h - .26, S.hull[2] - .1, e * (r - .03)); push(h - .05, S.hull[2], e * (r - .5)); } hull(a);
      const c = [], cz = S.cab; for (const [x, y, z] of [[h - .12, S.hull[2] - .05, cz[0]], [h - .12, S.hull[2] - .05, cz[3]], [h - .34, S.H, cz[1]], [h - .34, S.H, cz[2]]]) c.push(x, y, z, -x, y, z); hull(c);
    } else if (kd.id === 'transporter' || kd.id === 'wedge') {
      const R = RAMP[kd.id], cabL = kd.id === 'wedge' ? 2.1 : 2.3; cub(-h + .15, .3, f, h - .15, kd.id === 'wedge' ? 2.55 : 2.9, f + cabL);
      for (let k = 0; k < R.length - 1; k++) { const [p, q] = [R[k], R[k + 1]], d = k ? .3 : 0; hull([-h, p[1], p[0], h, p[1], p[0], -h, q[1], q[0], h, q[1], q[0], -h, Math.max(.02, p[1] - .06 - d), p[0], h, Math.max(.02, p[1] - .06 - d), p[0], -h, q[1] - .4, q[0], h, q[1] - .4, q[0]]); for (const s of [1, -1]) hull([p, q].flatMap(([z, y]) => [[h, -.1], [h, kd.id === 'wedge' ? .1 : .16], [h - .07, -.1], [h - .07, kd.id === 'wedge' ? .1 : .16]].flatMap(([x, dy]) => [s * x, y + dy, z]))); }
      cub(-h + .12, .3, f + cabL, h - .12, .8, R[0][0] - (kd.id === 'wedge' ? 3 : 4.4));
    } else if (kd.id === 'dropback') {
      const [p, q] = RAMP.dropback, z0 = f + 2.9; cub(-h, .3, f, h, 3.3, f + 2.35); cub(-h, .35, f + 2.3, h, .75, q[0]); cub(-h, .75, z0, -h + .1, 3.8, q[0]); cub(h - .1, .75, z0, h, 3.8, q[0]); cub(-h, 3.68, z0, h, 3.8, q[0]); cub(-h, .75, z0, h, 3.8, z0 + .12); hull([-h, p[1], p[0], h, p[1], p[0], -h, q[1], q[0], h, q[1], q[0], -h, .01, p[0], h, .01, p[0], -h, q[1] - .4, q[0], h, q[1] - .4, q[0]]);
    } else cub(-h, .3, f, h, kd.H, r);
    const d = kd.solid ? RAPIER.RigidBodyDesc.kinematicPositionBased() : RAPIER.RigidBodyDesc.dynamic(); const c = clamp(kd.H * .36, .42, 1.2), m = kd.mass * (kd.car ? 1.75 : 1.2);   // laden family cars: hitting one has to hurt
    if (!kd.solid) d.setAdditionalMassProperties(m, { x: 0, y: c, z: 0 }, { x: m / 12 * (kd.L ** 2 + kd.H ** 2) * .8, y: m / 12 * (kd.L ** 2 + kd.W ** 2) * .8, z: m / 12 * (kd.W ** 2 + kd.H ** 2) * 1.1 }, { x: 0, y: 0, z: 0, w: 1 }).setGravityScale(0).setAngularDamping(.25).setCanSleep(false);
    const body = physics.createRigidBody(d); body.truck = !kd.car; const list = cols.map((x) => { x.setFriction(kd.solid ? .9 : .42).setRestitution(.02).setCollisionGroups(kd.solid ? G_SOLID : G_DRIVEN); if (!kd.solid) x.setDensity(0).setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min); return physics.createCollider(x, body); });
    return { body, list, kd, key, solid: !!kd.solid, com: c, fresh: true, p: V3(), v: V3(), q: new THREE.Quaternion(), p0: V3(), q0: new THREE.Quaternion(), g: kd.solid ? G_SOLID : G_DRIVEN };
  }
  _give(i) { if (this.body[i]) return this.body[i]; const b = this._make(i); b.fresh = true; b.i = i; this.body[i] = b; this.stats.bodies++; return b; }
  _take(i) { const b = this.body[i]; if (!b) return; this.body[i] = null; this.stats.bodies--; if (!b.solid) { b.body.setGravityScale(0, false); b.body.setLinvel(ZERO, false); b.body.setAngvel(ZERO, false); } this._groups(b, 0); b.body.setTranslation(PARK, false); b.body.setEnabled(false); /* a disabled body still blocks cars and answers queries: no groups, and far below */ if (!this.pool.has(b.key)) this.pool.set(b.key, []); this.pool.get(b.key).push(b); }
  _groups(b, g) { if (b.g === g) return; b.g = g; for (const c of b.list) c.setCollisionGroups(g); }

  reset() { for (let i = 0; i < this.N; i++) this._mend(i); this.crash.clear(); this.wr.clear(); this.wheelsOff.length = 0; this.live.length = 0; }
  _mend(i) { this._take(i); this.st[i] = ON; this.os[i] = this.ov[i] = this.ou[i] = this.oul[i] = this.yaw[i] = this.pos0[i] = this.pou[i] = 0; this.k[i] = 0; this.hold[i] = 0; this.brake[i] = 0; this.moved[i] = 0; this.hitAt[i] = -99; this.wr.delete(i); this.crash.delete(i); }

  // ---- before the physics step
  preStep(H, clock, cars) {
    if (Math.abs(clock - this.clock - H) > .6) this.reset(); // the round has jumped in time
    this.last = this.clock; this.clock = clock; const P = this.plan, t = clock, N = this.N, L = P.LEN, R = this.road; P.ahead(t); this.count++;
    // players
    const pl = this.players; pl.length = 0; for (const v of cars || this.ctx.cars?.() || []) { if (!v || v.disposed || v.hidden || v.ghost) continue; let r = this.recs.get(v); if (!r) this.recs.set(v, r = { pass: new Map() }); const q = v.position, o = R.locate(q.x, q.z, r.x !== undefined && Math.abs(q.x - r.x) + Math.abs(q.z - r.z) < 40 ? r.s : undefined), f = R.frame(o.s, this.f), vv = v.velocity; r.v = v; r.x = q.x; r.z = q.z; r.s = o.s; r.u = o.u; r.vs = vv.x * f.tx + vv.y * f.ty + vv.z * f.tz; r.vu = vv.x * f.rx + vv.z * f.rz; r.h = q.y - (f.y + (f.bank || 0) * o.u); r.L = (v.half?.[2] || 2.2) * 2; r.W = (v.half?.[0] || .95) * 2; const cr = v.forward ? Math.abs(v.forward.x * f.rx + v.forward.z * f.rz) : 0; r.We = r.W + (r.L - r.W) * cr * .9; r.on = Math.abs(o.u) < 27 && r.h > -2 && r.h < 9; pl.push(r); }
    // everything that is in the way
    const O = this.obs ||= []; let on = 0; const put = (id, s, u, v, vu, Lo, W) => { const o = O[on] ||= {}; on++; o.id = id; o.s = s; o.u = u; o.v = v; o.vu = vu; o.L = Lo; o.W = W; o.toll = P._locked(s, 30); };
    for (const r of pl) if (r.on && r.h < 2.2) put(-1, r.s, r.u, r.vs, r.vu, r.L, r.We);
    for (const i of this.crash) { const w = this.wr.get(i); if (w && this.st[i] === WRECK) put(i, w.s, w.u, w.vs, w.vu, P.L[i], P.W[i] + 1.2); }
    for (const i of this.act) if (this.st[i] <= SHAKEN && this.ov[i] < -2.5) put(i, this.sNow[i], this.uNow[i], P.v[i] + this.ov[i], 0, P.L[i], P.W[i]);
    this.act.length = 0; const act = this.act, pp = this._pp ||= { s: 0, u: 0, rate: 0, blink: 0 };
    for (let i = 0; i < N; i++) {
      let s = (P.s0[i] + P.v[i] * t) % L, close = 1e9, body = 1e9; if (s < 0) s += L; const so = s + this.os[i];
      for (let k = 0; k < pl.length; k++) { let d = Math.abs(pl[k].s - so); if (d > L) d %= L; if (d > L / 2) d = L - d; if (d < close) close = d; if (pl[k].on && d < body) body = d; }
      if (this.st[i] === GONE) { if (close > 270) this._mend(i); continue; }
      if (this.st[i] >= WRECK) continue;
      if (close > SEE) { this.seen[i] = 0; if (this.moved[i]) this._mend(i); else if (this.body[i]) this._take(i); continue; }
      act.push(i); if (close > 150 && !this.moved[i] && !this.body[i] && this.seen[i] === 1 && (i + this.count) % 4) { this.sNow[i] = R.wrap(P.run(i, t)); continue; } this.seen[i] = 1; this._place(i, t, pp); this.sNow[i] = R.wrap(pp.s + this.os[i]); this._home = pp.u; this.uNow[i] = pp.u + this.ou[i]; this.rateNow ||= new Float64Array(N); this.rateNow[i] = pp.rate; (this.homeU ||= new Float64Array(N))[i] = pp.u;
      if (body < NEAR) this._give(i); else if (body > FAR && this.body[i] && this.st[i] === ON) this._take(i);
    }
    for (const i of act) if (this.moved[i] || on && (i + this.count) % 3 === 0) this._drive(i, t, H, O, on); // the undisturbed look up twenty times a second
    let hot = 0; for (const i of this.crash) if (this.st[i] === WRECK) hot++; const crowd = hot >= 3; if (crowd !== this.calm) { this.calm = crowd; } // enough is enough: from here on wrecks pass between the rest
    this.bodied.length = 0; for (const i of act) { const b = this.body[i]; if (b) { this.bodied.push(i); this._steer(i, b, H); } }
    for (const i of this.crash) this._wreck(i, H, t);
  }

  /** The driver: keep out of the way of what is slower or coming at us, then go back to the timetable. */
  _drive(i, t, H, O, on) {
    const P = this.plan, s = this.sNow[i], home = this.homeU[i], v = P.v[i] + this.ov[i], Li = P.L[i], Wi = P.W[i], want = home + this.k[i] * LANE; let danger = null, first = 1e9, gapTo = 0;
    this.pos0[i] = this.os[i]; this.pou[i] = this.ou[i];
    const test = (o, u) => { if (o.id === i) return 1e9; const g0 = P.gap(s, o.s), g = g0 - (Li + o.L) / 2; if (g0 < 0 || g > 300) return 1e9; const c = v - o.v, tau = g / Math.max(c, .4); if (g > 9 && (c < 1 || tau > (o.toll ? 6.5 : 3.6))) return 1e9; const uo = o.u + clamp(o.vu * Math.min(tau, .9), -2.2, 2.2); return Math.abs(uo - u) < (Wi + o.W) / 2 + .5 ? Math.max(0, tau) : 1e9; };
    for (let k = 0; k < on; k++) { const q = test(O[k], want); if (q < first) { first = q; danger = O[k]; gapTo = P.gap(s, O[k].s) - (Li + O[k].L) / 2; } }
    if (!danger && !this.moved[i]) return; this.moved[i] = 1;
    const locked = P._locked(s, 25), room = (k) => { // may we be k lanes from home?
      const u = home + k * LANE; if (Math.abs(u) > 17.2) return false; const l = Math.round(u / LANE + (P.lanes - 1) / 2); for (const c of this.road.closedLanes(s, 60)) if (c === l) return false;
      if (this.road.closedLanes(s + 130).includes(l)) return false; for (let q = 0; q < on; q++) { const o = O[q]; if (test(o, u) < 1e8) return false; if (o.id !== i && Math.abs(P.gap(s, o.s)) < (Li + o.L) / 2 + 2.5 && Math.abs(o.u - u) < (Wi + o.W) / 2 + .4) return false; }
      const lo = Math.min(u, this.uNow[i]) - 2.7, hi = Math.max(u, this.uNow[i]) + 2.7; for (const j of this.act) { if (j === i || this.st[j] > SHAKEN) continue; const uj = this.uNow[j]; if (uj < lo || uj > hi || Math.abs(uj - this.uNow[i]) < 1.2 && k !== 0) continue; const d = P.gap(s, this.sNow[j]), vj = P.v[j] + this.ov[j], c = (Li + P.L[j]) / 2, m = k ? 6 : 3; if (d > -c - m - Math.max(0, vj - v) * 1.6 && d < c + m + Math.max(0, v - vj) * 1.6) return false; }
      return true; };
    let slow = 0, stop = false;
    if (danger && !locked) {
      const side = danger.u + danger.vu * .4 > want ? -1 : 1, c = this.k[i]; let to = null; for (const k of [c + side, c - side, c + 2 * side, c - 2 * side]) if (Math.abs(k) < 4 && room(k)) { to = k; break; }
      if (to !== null) { this.k[i] = to; this.hold[i] = t + 1.1; slow = 3; this.stats.dodges++; } else stop = true;
    } else if (danger) stop = true;
    else if (this.k[i] && t > this.hold[i] && !locked && this.count % 4 === i % 4) { if (room(0)) this.k[i] = 0; else if (Math.abs(this.k[i]) > 1 && room(this.k[i] - Math.sign(this.k[i]))) this.k[i] -= Math.sign(this.k[i]); }
    // sideways
    const goal = this.k[i] * LANE, e = goal - this.ou[i], urgent = first < 2.4 || t < this.hold[i], most = Math.min(urgent ? 5.4 : 2.1, .06 + Math.max(0, v) * .26), vl = clamp(e * 2.6, -most, most); this.oul[i] += clamp(vl - this.oul[i], -16 * H, 16 * H); this.ou[i] += this.oul[i] * H;
    // along: at most a firm brake, never a jam; catching up is unhurried
    let dv = clamp(-this.os[i] * .14, -4, 5); if (slow) dv = Math.min(dv, -slow); if (stop) dv = Math.min(dv, Math.max(danger.v, 0) - P.v[i] + clamp((gapTo - 5) * .55, -6, 40));
    if (this.k[i] || dv > this.ov[i] || Math.abs(this.os[i]) > 1 || this.ov[i] < -.5) { // keep a distance; a guest in somebody else's lane is the one to make room
      let push = 0; for (const j of this.act) {
        if (j === i || this.st[j] > SHAKEN || Math.abs(this.uNow[j] - this.uNow[i]) > (Wi + P.W[j]) / 2 + .4) continue; const d = P.gap(s, this.sNow[j]), g = Math.abs(d) - (Li + P.L[j]) / 2; if (g > 40) continue; const vj = P.v[j] + this.ov[j];
        if (d >= 0) { if (g > -2 || this.k[i]) dv = Math.min(dv, vj - P.v[i] + (g - 9) * .45); } else if (this.k[i] && !this.k[j] && g < 11 && !stop) push = Math.max(push, vj - P.v[i] + (11 - g) * .4);
      }
      if (push > 0 && push > dv && !slow) dv = Math.min(push, 7);
    }
    dv = Math.max(dv, -P.v[i]); const a = clamp(dv - this.ov[i], -9.5 * H, 3.2 * H); this.ov[i] += a; this.os[i] += this.ov[i] * H; this.brake[i] = a < -4 * H ? .35 : Math.max(0, this.brake[i] - H); this.yaw[i] *= 1 - 2.2 * H;
    this.jam ||= new Float32Array(this.N); this.jam[i] = P.v[i] + this.ov[i] < 5 ? this.jam[i] + H : 0; if (this.jam[i] > 1.6 || this.os[i] < -150) { this.jam[i] = 0; this._retire(i); return; }   // boxed in: it bows out rather than hold up the road
    if (!danger && !this.k[i] && Math.abs(this.os[i]) < .02 && Math.abs(this.ou[i]) < .02 && Math.abs(this.ov[i]) < .03 && Math.abs(this.yaw[i]) < .004 && this.st[i] === ON) { this.os[i] = this.ov[i] = this.ou[i] = this.oul[i] = this.yaw[i] = this.pos0[i] = this.pou[i] = 0; this.moved[i] = 0; }
  }

  _retire(i) { const b = this.body[i]; this.st[i] = b ? FADE : GONE; if (this.st[i] === GONE) { this._take(i); return; } this._groups(b, G_FADE); if (!b.solid) b.body.setGravityScale(1, true); this.crash.add(i); this.wr.set(i, { t: 5, calm: 0, fade: 1, s: this.sNow[i], u: this.uNow[i], vs: 0, vu: 0, dir: 1, dent: null, pv: V3().copy(b.v), off: -1, again: 9, quiet: true }); }

  /** Move a vehicle's body along: exactly when all is well, gently when it has just been bumped. */
  _steer(i, b, H) { // also gives a body fresh from the pool its groups back
    const P = this.plan, s = this.road.wrap(P.run(i, this.clock) + this.os[i]), u = this.homeU[i] + this.ou[i], v = Math.max(4, P.v[i] + this.ov[i]), yaw = clamp((this.rateNow[i] + this.oul[i]) / v, -.3, .3) + this.yaw[i];
    this._pose(s, u, yaw, _p, _x, _y, _z); _q.setFromRotationMatrix(_m.makeBasis(_x, _y, _z)); b.p0.copy(b.p); b.q0.copy(b.q); const f = this.f, B = b.body;
    if (b.solid) { this._groups(b, G_SOLID); if (b.fresh) { B.setTranslation(_p, true); B.setRotation(_q, true); b.fresh = false; b.p0.copy(_p); b.q0.copy(_q); } B.setNextKinematicTranslation(_p); B.setNextKinematicRotation(_q); b.v.copy(_p).sub(b.p0).divideScalar(H); b.p.copy(_p); b.q.copy(_q); return; }
    if (b.fresh) { b.fresh = false; b.v.set(f.tx, f.ty, f.tz).multiplyScalar(v); b.p.copy(_p).addScaledVector(b.v, -H); b.p0.copy(b.p); b.q0.copy(_q); b.q.copy(_q); B.setGravityScale(0, false); B.setTranslation(b.p, true); B.setRotation(_q, true); }
    this._groups(b, this.calm ? G_CALM : G_DRIVEN);
    if (this.st[i] === ON) { b.v.copy(_p).sub(b.p).divideScalar(H); B.setLinvel(b.v, true); B.setRotation(_q, false); B.setAngvel(ZERO, false); b.tq = (b.tq || new THREE.Quaternion()).copy(_q); return; }
    // shaken: a hand on the wheel
    b.shake -= H; const cur = B.linvel(), w = B.angvel(); _p.sub(b.p); _t.set(f.tx, f.ty, f.tz).multiplyScalar(v).addScaledVector(_p, 1.6); const k = .05; b.v.set(cur.x + (_t.x - cur.x) * k, _t.y + _p.y * 9, cur.z + (_t.z - cur.z) * k);
    _q2.copy(b.q).invert().premultiply(_q); if (_q2.w < 0) _q2.set(-_q2.x, -_q2.y, -_q2.z, -_q2.w); b.w = { x: _q2.x * 24, y: w.y + (_q2.y * 7 - w.y) * .09, z: _q2.z * 24 }; B.setLinvel(b.v, true); B.setAngvel(b.w, true);
    if (b.shake <= 0) { // back to the timetable, from where it has ended up
      const o = this.road.locate(b.p.x, b.p.z, s), z = _z.set(0, 0, -1).applyQuaternion(b.q), fr = this.road.frame(o.s, this.f); this.os[i] += P.gap(s, o.s); this.ov[i] = clamp(b.v.x * fr.tx + b.v.z * fr.tz - P.v[i], -12, 8); this.ou[i] += o.u - u; this.oul[i] = clamp(b.v.x * fr.rx + b.v.z * fr.rz, -3, 3); this.yaw[i] = clamp(Math.atan2(z.x * fr.rx + z.z * fr.rz, z.x * fr.tx + z.z * fr.tz), -.5, .5) - clamp(this.oul[i] / v, -.3, .3); this.pos0[i] = this.os[i]; this.pou[i] = this.ou[i]; this.moved[i] = 1; this.st[i] = ON; }
  }

  // ---- after the physics step
  postStep(H) {
    const P = this.plan, t = this.clock; this.live.length = 0;
    for (const i of this.bodied) {
      const b = this.body[i]; if (!b) continue;
      if (!b.solid) {
        const v = b.body.linvel(), dx = v.x - b.v.x, dy = v.y - b.v.y, dz = v.z - b.v.z, d = Math.hypot(dx, dy, dz);
        if (!Number.isFinite(d)) { this._mend(i); this.st[i] = GONE; continue; }
        if (d < .3 && this.st[i] === ON) b.p.addScaledVector(b.v, H), b.tq && b.q.copy(b.tq);
        else { const p = b.body.translation(), q = b.body.rotation(); b.p.set(p.x, p.y, p.z); b.q.set(q.x, q.y, q.z, q.w); }
        if (d >= .3) { this.moved[i] = 1; const quiet = this.st[i] === ON; b.sum = (quiet ? 0 : b.sum || 0) + d; this.hitAt[i] = t; if (b.sum > WRECK_AT || d > WRECK_AT) { this._crash(i, b, v, dx, dy, dz, Math.max(d, b.sum)); continue; } this.st[i] = SHAKEN; b.shake = .55; b.v.set(v.x, v.y, v.z); }
        else if (this.st[i] === SHAKEN) b.sum = Math.max(0, b.sum - H * 5);
      }
      const l = b.live ||= { kind: 'traffic', position: V3(), velocity: V3(), radius: 0 }; l.id = i; l.position.copy(b.p); l.position.y += .7; l.velocity.copy(b.v); l.radius = b.kd.car ? 1.9 : 2.3 + b.kd.L * .1; l.length = b.kd.L; l.truck = !b.kd.car; l.solid = b.solid; l.model = b.kd.id; l.braking = this.brake[i] > 0; l.s = this.sNow[i]; l.u = this.uNow[i]; l.body = b.body; this.live.push(l);
    }
    for (const i of this.crash) this._after(i, H);
    for (const w of this.wheelsOff) { w.t += H; w.v.y -= 13.5 * H; w.p.addScaledVector(w.v, H); w.a += w.v.length() / .33 * H; const o = this.road.locate(w.p.x, w.p.z, w.s), y = (w.s = o.s, this.road.roadY ? this.road.roadY(o.s, clamp(o.u, -23, 23)) : 0) + .33; if (w.p.y < y && w.v.y < 0) { w.p.y = y; w.v.y *= -.45; w.v.x *= .97; w.v.z *= .97; if (w.v.y < .5) w.v.y = 0; } }
    if (this.wheelsOff.length && this.wheelsOff[0].t > 4) this.wheelsOff.shift();
    this._passes(t); this.stats.wrecks = this.crash.size;
  }

  _crash(i, b, v, dx, dy, dz, hit) {
    const R = this.road, P = this.plan, B = b.body, kd = b.kd, seed = (n) => hash(i, this.stats.crashes, n) - .5; this.st[i] = WRECK; this.crash.add(i); this.stats.crashes++; this._groups(b, G_WRECK); B.setGravityScale(1.3, true);
    const d = Math.hypot(dx, dz) || 1, f = _z.set(0, 0, -1).applyQuaternion(b.q), r = _x.set(1, 0, 0).applyQuaternion(b.q), ax = (dx * r.x + dz * r.z) / d, az = -(dx * f.x + dz * f.z) / d; // push direction in its own axes
    const k = Math.min(1 / Math.max(Math.abs(ax) / (kd.W / 2), Math.abs(az) / (kd.L / 2), .01), 9), lp = [-ax * k, .62, -az * k]; const e = clamp(hit / 14, .2, 1.2), light = Math.min(1, 1500 / kd.mass);
    // thrown about: a spin to the side it was not hit square on, a hop, and a roll when it goes sideways
    const w = B.angvel(), side = Math.sign(w.y || seed(1)) || 1, yaw = (.5 + 1.7 * e + seed(2) * .8) * side * light, big = clamp((hit - 13) / 9, 0, 1), roll = (Math.abs(ax) * (.5 + 2 * big) + big * Math.max(0, seed(3) + .3)) * light * -Math.sign(ax || seed(4)), flip = big > .35 && seed(7) > .05, hop = (.25 + 2.4 * big + (flip ? 2.2 : 0)) * light;   // weight: most cars stay on their wheels and slide, only a huge hit gets one off the ground
    B.setLinvel({ x: v.x, y: Math.min(6, Math.max(v.y, 0) * .5 + hop), z: v.z }, true); const tumble = flip ? (4.5 + 3 * e) * Math.sign(seed(9) || 1) * light : 0; B.setAngvel({ x: w.x + f.x * (roll + tumble) + r.x * e * -.35 * light * az, y: clamp(w.y + yaw, -5.5, 5.5), z: w.z + f.z * (roll + tumble) + r.z * e * -.35 * light * az }, true);
    const o = R.locate(b.p.x, b.p.z, this.sNow[i]); this.wr.set(i, { t: 0, calm: 0, fade: 1, s: o.s, u: o.u, vs: P.v[i], vu: 0, dir: o.u + seed(6) * 3 >= 0 ? 1 : -1, dent: [lp[0], lp[1], lp[2], clamp(hit * .035, .12, .62)], pv: V3().set(v.x, v.y, v.z), off: -1, again: 0 }); b.v.set(v.x, v.y, v.z);
    const c = _p.set(lp[0], lp[1], lp[2]).applyQuaternion(b.q).add(b.p), point = [c.x, c.y, c.z]; if (kd.car && hit > 8 && this.visual) { const wn = (hash(i, this.stats.crashes, 8) * 4) | 0, S = STYLES[kd.style]; this.wr.get(i).off = wn; const p = V3().set((wn & 1 ? 1 : -1) * S.track / 2, S.r, wn < 2 ? S.zf : S.zf + S.wb).applyQuaternion(b.q).add(b.p); this.wheelsOff.push({ p, v: V3().set(v.x * .9 + r.x * (wn & 1 ? 4 : -4), 4.5 + 3 * e, v.z * .9 + r.z * (wn & 1 ? 4 : -4)), a: 0, t: 0, style: kd.style, q: b.q.clone(), s: o.s }); }
    this._emit(this._cr, { point, power: clamp(hit / 15, .2, 1), pos: point, vehicle: i, mass: kd.mass });
  }

  /** While it slides: ease it off the lanes, and take it away as soon as it lies still. */
  _wreck(i, H) {
    const w = this.wr.get(i), b = this.body[i]; if (!w || !b) { this.st[i] = GONE; this.crash.delete(i); return; } b.p0.copy(b.p); b.q0.copy(b.q); w.t += H; const B = b.body, v = B.linvel(), f = this.road.frame(w.s, this.f), g = b.p.y - (f.y + (f.bank || 0) * w.u), sp = Math.hypot(v.x, v.z); w.vs = v.x * f.tx + v.z * f.tz; w.vu = v.x * f.rx + v.z * f.rz;
    if (this.st[i] === WRECK) {
      if (w.t > 1.4) this._groups(b, G_SPENT); // only the first moments can take another vehicle along: no pile-ups
      const lane = Math.abs(w.u) < 19.2; if (lane && g < 1.6 && w.t > .25 && sp > 1.5) { const lim = Math.min(5.5, sp * .7), a = clamp(w.dir * lim - w.vu, -10 * H, 10 * H); B.setLinvel({ x: v.x + f.rx * a, y: v.y, z: v.z + f.rz * a }, true); }
      w.calm = sp < 3 ? w.calm + H : 0; const near = [...this.crash].filter((j) => this.st[j] === WRECK).length; if (w.calm > (lane ? .15 : 1.1) || w.t > 5.2 || near > 6 && this.crash.values().next().value === i || g < -7) { this.st[i] = FADE; this._groups(b, G_FADE); }
    } else { w.fade -= H / .9; if (w.fade <= 0) { this._take(i); this.st[i] = GONE; this.crash.delete(i); this.wr.delete(i); this.moved[i] = 1; } }
  }
  _after(i) {
    const w = this.wr.get(i), b = this.body[i]; if (!w || !b) return; const p = b.body.translation(), q = b.body.rotation(), v = b.body.linvel(); if (!Number.isFinite(p.x + p.y + p.z + q.w + v.x + v.y + v.z)) { this._take(i); this.st[i] = GONE; this.crash.delete(i); this.wr.delete(i); return; }
    b.p.set(p.x, p.y, p.z); b.q.set(q.x, q.y, q.z, q.w); const o = this.road.locate(p.x, p.z, w.s); w.s = o.s; w.u = o.u; const d = Math.hypot(v.x - w.pv.x, v.y - w.pv.y, v.z - w.pv.z); if (d > 5 && w.again < 2 && w.t > .3 && this.st[i] === WRECK) { w.again++; this._emit(this._cr, { point: [p.x, p.y + .5, p.z], power: clamp(d / 22, .2, .6), pos: [p.x, p.y + .5, p.z], vehicle: i, mass: b.kd.mass }); }
    w.pv.set(v.x, v.y, v.z); b.v.copy(w.pv); if (v.y > 9) b.body.setLinvel({ x: v.x, y: 9, z: v.z }, true); if (this.st[i] === WRECK) { const l = b.live ||= { kind: 'traffic', position: V3(), velocity: V3(), radius: 0 }; l.id = i; l.position.copy(b.p); l.position.y += .6; l.velocity.copy(b.v); l.radius = b.kd.car ? 2.6 : 4; l.length = b.kd.L; l.truck = !b.kd.car; l.solid = false; l.model = b.kd.id; l.wreck = true; l.s = w.s; l.u = w.u; l.body = b.body; this.live.push(l); }
  }

  /** Shaved past without touching? */
  _passes(t) {
    const P = this.plan; for (const r of this.players) {
      if (!r.on || r.h > 2.4) { r.pass.clear(); continue; } const q = r.v.position, f = this.road.frame(r.s, this.f), v = r.v.velocity, vs = v.x * f.tx + v.y * f.ty + v.z * f.tz; const o = this.road.locate(q.x, q.z, r.s);
      for (const i of this.bodied) { const d = Math.abs(P.gap(o.s, this.sNow[i])); if (d > 40) continue; const reach = (r.L + P.L[i]) / 2; let e = r.pass.get(i); if (d < reach) { const g = Math.abs(o.u - this.uNow[i]) - (r.We + P.W[i]) / 2; if (!e) r.pass.set(i, e = { g: 9, rel: 0, bad: false }); if (g < e.g) { e.g = g; e.rel = Math.abs(vs - P.v[i] - this.ov[i]); } if (g < .03 || t - this.hitAt[i] < .3 || (r.v._crashT ?? 9) < .1) e.bad = true; }
        else if (e) { r.pass.delete(i); if (!e.bad && e.g < 1.1 && e.rel > 12 && this.st[i] <= SHAKEN && t - this.hitAt[i] > .5) { this.stats.nearMisses++; this._emit(this._nm, { vehicle: r.v, gap: e.g, rel: e.rel, id: i, model: KIND[P.kind[i]].id }); } } }
      if (r.pass.size > 12) r.pass.clear();
    }
  }

  // ---- drawing
  _visuals(tune) {
    const q = this.quality, low = q === 'low', S = this.shapes = new Shapes(q), g = new THREE.Group(); g.name = 'traffic'; g.matrixAutoUpdate = false; this.group = g; this.root.add(g);
    const max = (f) => Math.max(...f), cars = S.car, tr = Object.values(S.truck), nFull = max(cars.map((c) => c.full.n)), nMid = max(cars.map((c) => c.mid.n)), nTr = max(tr.flatMap((c) => [c.full.n, c.mid.n])), nFar = max([...cars, ...tr].map((c) => c.far.n)), nWh = max([...cars.map((c) => c.wheel.n), S.big.n]);
    const idx = new Float32Array(max([nFull, nMid, nTr, nFar, nWh])); for (let i = 0; i < idx.length; i++) idx[i] = i; const index = new THREE.BufferAttribute(idx, 1); const mat = this.mat = trafficMaterial(S.tex), gmat = this.gmat = trafficMaterial(S.tex, true); tune?.(mat); tune?.(gmat); const nGl = max(cars.map((c) => c.glass.n));
    let depth = null; if (!low) { depth = this.depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }); depth.onBeforeCompile = (s) => { s.uniforms.uGeo = { value: S.tex }; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + PULL).replace('#include <begin_vertex>', 'pull(); vec3 transformed = tPos;'); }; depth.customProgramCacheKey = () => 'hwy-traffic-depth'; }
    this.R = low ? { full: 24, mid: 105, far: 430, light: 620 } : q === 'med' ? { full: 40, mid: 150, far: 620, light: 760 } : { full: 60, mid: 230, far: 760, light: 860 };
    const mk = (cap, n, d) => { const p = new Pull(cap, n, index, mat, d); g.add(p.mesh); return p; }; this.sets = { full: mk(low ? 6 : 14, nFull, depth), mid: mk(low ? 30 : 70, nMid, null), truck: mk(low ? 10 : 24, nTr, depth), far: mk(low ? 70 : 130, nFar, null), wheel: mk(low ? 60 : 130, nWh, null), glass: new Pull(low ? 6 : 14, nGl, index, gmat, null) }; g.add(this.sets.glass.mesh); this.sets.glass.mesh.renderOrder = 2; this.tris = { full: nFull / 3, mid: nMid / 3, truck: nTr / 3, far: nFar / 3, wheel: nWh / 3, glass: nGl / 3 };
    { // lamps, seen from far off
      const cap = this.lampCap = low ? 420 : 760, geo = new THREE.BufferGeometry(); this.lp = new THREE.BufferAttribute(new Float32Array(cap * 3), 3).setUsage(THREE.DynamicDrawUsage); this.lc = new THREE.BufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage); geo.setAttribute('position', this.lp); geo.setAttribute('aC', this.lc); geo.boundingSphere = new THREE.Sphere(V3(), 1e6);
      this.glowMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uPx: { value: 900 }, uFog: { value: .0016 } }, vertexShader: `attribute vec4 aC; uniform float uPx, uFog; varying vec3 vC; void main() { vec4 mv = modelViewMatrix * vec4(position, 1.); float d = length(mv.xyz); mv.xyz *= max(.3, 1. - .6 / d); gl_Position = projectionMatrix * mv; float f = uFog * d * .62; vC = aC.rgb * exp(-f * f); float s = uPx * aC.w / d; gl_PointSize = clamp(s, 2.2, 190.); vC *= clamp(s / 2.2, .25, 1.); }`,
        fragmentShader: `varying vec3 vC; void main() { vec2 p = gl_PointCoord * 2. - 1.; float d = length(p); if (d > 1.) discard; float g = pow(max(0., 1. - d), 3.) * .7 + pow(max(0., 1. - d * 2.6), 2.); gl_FragColor = vec4(vC * g, 1.);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}` });
      const p = this.glow = new THREE.Points(geo, this.glowMat); p.frustumCulled = false; p.matrixAutoUpdate = false; p.renderOrder = 6; g.add(p); const sz = new THREE.Vector2(); p.onBeforeRender = (r) => { this.glowMat.uniforms.uPx.value = r.getDrawingBufferSize(sz).y; };
    }
    { // on the road: contact shade under a vehicle and the pool of its headlamps, one draw for both
      const cap = this.poolCap = low ? 60 : 130, geo = new THREE.InstancedBufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1]), 3)); geo.setIndex([0, 2, 1, 0, 3, 2]); geo.boundingSphere = new THREE.Sphere(V3(), 1e6); this.pl = new Float32Array(cap * 12); this.pb = new THREE.InstancedInterleavedBuffer(this.pl, 12, 1).setUsage(THREE.DynamicDrawUsage); ['iC', 'iU', 'iV'].forEach((n, i) => geo.setAttribute(n, new THREE.InterleavedBufferAttribute(this.pb, 4, i * 4)));
      this.poolMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, uniforms: { uFog: { value: .0016 } },
        vertexShader: `attribute vec4 iC, iU, iV; uniform float uFog; varying vec2 vU; varying vec2 vK; void main() { vU = position.xz; vec4 mv = viewMatrix * vec4(iC.xyz + iU.xyz * position.x + iV.xyz * position.z, 1.); gl_Position = projectionMatrix * mv; float f = uFog * length(mv.xyz); vK = vec2(iC.w, iU.w * exp(-f * f)); }`,
        fragmentShader: `varying vec2 vU; varying vec2 vK; void main() { if (vK.x < .5) { vec2 q = max(abs(vU) - vec2(.62, .82), 0.) / vec2(.38, .18); float a = (1. - smoothstep(0., 1., length(q))); gl_FragColor = vec4(0., 0., 0., a * a * .7 * vK.y); } else { float y = clamp((1. - vU.y) * .5, 0., 1.);   // edges can be sampled just outside the quad, and pow() of a negative is not a number\n float w = .30 + y * .55, x = abs(vU.x) / w; float a = exp(-x * x * 3.2) * (1. - smoothstep(.75, 1., abs(vU.x))) * smoothstep(0., .22, y) * pow(1. - y, 2.2); vec3 c = vec3(1., .80, .52) * a * .085 * vK.y; gl_FragColor = vec4(c, 0.);\n#include <colorspace_fragment>\ngl_FragColor.rgb *= smoothstep(0., .06, a); gl_FragColor.a = 0.; } }` });
      const m = this.pools = new THREE.Mesh(geo, this.poolMat); m.frustumCulled = false; m.matrixAutoUpdate = false; m.renderOrder = 1; g.add(m);
    }
  }
  sync(alpha) { this.alpha = Number.isFinite(alpha) ? clamp(alpha, 0, 1) : 1; }
  update(dt, focus, camera) {
    if (!this.visual || !focus) return; const P = this.plan, L = P.LEN, R = this.road, al = this.alpha, t = this.last === undefined ? this.clock : this.last + (this.clock - this.last) * al, S = this.shapes, C = this.sets, Q = this.R; camera ||= this.ctx.camera; const cam = camera?.position || focus; const fw = camera ? _f.set(0, 0, -1).applyQuaternion(camera.quaternion) : null, fd = this.ctx.scene.fog?.density ?? .0016; this.glowMat.uniforms.uFog.value = this.poolMat.uniforms.uFog.value = fd;
    for (const k in C) C[k].begin(); let nl = 0, np = 0; const lp = this.lp.array, lc = this.lc.array, pl = this.pl, blinkOn = (t * 1.5) % 1 < .55; this.cs = R.locate(cam.x, cam.z, this.cx !== undefined && Math.abs(cam.x - this.cx) + Math.abs(cam.z - this.cz) < 60 ? this.cs : undefined).s; this.cx = cam.x; this.cz = cam.z; const st = this._st ||= [1, 0, 0, 0], pp = this._pq ||= {}; this.shown = 0;
    const lamp = (l, x, y, z, r, g, b, size) => { if (nl >= this.lampCap) return; const o = nl++; lp[o * 3] = x + _x.x * l[0] + _y.x * l[1] + _z.x * l[2]; lp[o * 3 + 1] = y + _x.y * l[0] + _y.y * l[1] + _z.y * l[2]; lp[o * 3 + 2] = z + _x.z * l[0] + _y.z * l[1] + _z.z * l[2]; lc[o * 4] = r; lc[o * 4 + 1] = g; lc[o * 4 + 2] = b; lc[o * 4 + 3] = size; };
    for (let i = 0; i < P.N; i++) {
      const state = this.st[i]; if (state === GONE) continue; let d = (P.s0[i] + P.v[i] * t) % L, dent = null, fade = 1, off = -1; d = Math.abs(d + (d < 0 ? L : 0) - this.cs); if (d > L / 2) d = L - d; if (state < WRECK && d > Q.light * 1.12 + 60) continue;
      const b = this.body[i], phys = state >= SHAKEN && b;
      if (phys) { _p.lerpVectors(b.p0, b.p, al); _q.slerpQuaternions(b.q0, b.q, al); _m.makeRotationFromQuaternion(_q).extractBasis(_x, _y, _z); const w = this.wr.get(i); if (w) { dent = w.dent; fade = w.fade; off = w.off; } }
      const dx = phys ? _p.x - cam.x : 0;
      if (!phys) { this._place(i, t, pp); const os = this.pos0[i] + (this.os[i] - this.pos0[i]) * al, ou = this.pou[i] + (this.ou[i] - this.pou[i]) * al, v = Math.max(4, P.v[i] + this.ov[i]); this._pose(pp.s + os, pp.u + ou, clamp((pp.rate + this.oul[i]) / v, -.3, .3) + this.yaw[i], _p, _x, _y, _z); } else { pp.blink = 0; }
      void dx; const ex = _p.x - cam.x, ey = _p.y - cam.y, ez = _p.z - cam.z, dist = Math.hypot(ex, ey, ez); if (dist > Q.light) continue; const ahead = fw ? ex * fw.x + ey * fw.y + ez * fw.z : 1; if (ahead < -14 - dist * .12 && dist > 9) { if (dist > 40 || ahead < -26) continue; }
      const kd = KIND[P.kind[i]], sh = kd.car ? S.car[kd.style] : S.truck[kd.id], wrecked = state >= WRECK, on = wrecked ? .25 * fade : 1, br = this.brake[i] > 0 || state === SHAKEN ? 1 : 0, bl = wrecked ? (blinkOn ? 1 : 0) : 0; const bk = this.k[i] && Math.abs(this.k[i] * LANE - this.ou[i]) > .6 ? Math.sign(this.k[i] * LANE - this.ou[i]) : pp.blink; st[0] = on; st[1] = br; st[2] = blinkOn && bk < 0 ? 1 : bl; st[3] = blinkOn && bk > 0 ? 1 : bl; const c = P.paint[i], x = _p.x, y = _p.y, z = _p.z; this.shown++;
      const edge = dist - kd.L * .35;
      if (edge < Q.full && (kd.car ? C.full : C.truck).n < (kd.car ? C.full : C.truck).cap) { // close: the real thing, wheels turning
        (kd.car ? C.full : C.truck).put(sh.full, _x, _y, _z, x, y, z, c, fade, st, dent); if (kd.car) C.glass.put(sh.glass, _x, _y, _z, x, y, z, c, fade, st, dent); const roll = (P.run(i, t) + this.os[i]); sh.wheels.forEach(([wx, wz, r], w) => { if (w === off) return; const a = wrecked ? w : -roll / r, ca = Math.cos(a), sa = Math.sin(a), right = wx > 0 || !kd.car, k = kd.car ? 1 : r / .5; _a.copy(_x).multiplyScalar(right && wx > 0 ? 1 : -1); _b.copy(_y).multiplyScalar(ca * k).addScaledVector(_z, sa * k); _c.copy(_z).multiplyScalar(ca * k).addScaledVector(_y, -sa * k); if (wx < 0) _c.multiplyScalar(-1); // still a proper rotation
          C.wheel.put(kd.car ? sh.wheel : S.big, _a, _b, _c, x + _x.x * wx + _y.x * r + _z.x * wz, y + _x.y * wx + _y.y * r + _z.y * wz, z + _x.z * wx + _y.z * r + _z.z * wz, c, fade, OFF); });
      } else if (edge < Q.mid) (kd.car ? C.mid : C.truck).put(sh.mid, _x, _y, _z, x, y, z, c, fade, st, dent); else if (dist < Q.far) C.far.put(sh.far, _x, _y, _z, x, y, z, c, fade, st, dent);
      // lamps: whichever end faces the camera
      const back = -(ex * -_z.x + ey * -_z.y + ez * -_z.z) / dist; // + when the camera is ahead of it
      for (const l of sh.lamps) { const head = l[3] === 0; if (head ? back < .08 : back > -.05) continue; const face = Math.min(1, Math.abs(back) * 1.6); if (head) lamp(l, x, y, z, 1.0 * face * on, .86 * face * on, .64 * face * on, .95); else { const p = (br ? 1.4 : .62) * face * on; lamp(l, x, y, z, p, p * .045, p * .02, br ? .85 : .62); } }
      if (dist < 260 && (st[2] || st[3])) for (const l of sh.lamps) { const sd = l[0] > 0 ? st[3] : st[2]; if (sd && (l[3] === 0 ? back > 0 : back <= 0)) { _t.set(l[0] * 1.18, l[1], l[2]); lamp([_t.x, _t.y, _t.z], x, y, z, .95 * fade, .34 * fade, .02, .55); } }
      if (dist < Q.mid * 1.1 && !(wrecked && Math.abs(_y.y) < .8)) { const add = (kind, k, cx, cz, w, l, lift) => { if (np >= this.poolCap) return; const o = np++ * 12; pl[o] = x + _x.x * cx + _z.x * cz + _y.x * lift; pl[o + 1] = y + _x.y * cx + _z.y * cz + _y.y * lift; pl[o + 2] = z + _x.z * cx + _z.z * cz + _y.z * lift; pl[o + 3] = kind; pl[o + 4] = _x.x * w; pl[o + 5] = _x.y * w; pl[o + 6] = _x.z * w; pl[o + 7] = k; pl[o + 8] = _z.x * l; pl[o + 9] = _z.y * l; pl[o + 10] = _z.z * l; pl[o + 11] = 0; };
        const ramp = RAMP[kd.id] ? 3.6 : 0; add(0, fade * (kd.solid ? 1 : .95), 0, ramp ? -ramp / 2 : 0, kd.W / 2 + .4, (kd.L - ramp) / 2 + .35, .015); if (!wrecked) add(1, 1, 0, -kd.L / 2 - 7.6, 3.2, 8.2, .03); }
    }
    for (const w of this.wheelsOff) { const a = -w.a, ca = Math.cos(a), sa = Math.sin(a); _m.makeRotationFromQuaternion(w.q).extractBasis(_x, _y, _z); _b.copy(_y).multiplyScalar(ca).addScaledVector(_z, sa); _c.copy(_z).multiplyScalar(ca).addScaledVector(_y, -sa); C.wheel.put(S.car[w.style].wheel, _x, _b, _c, w.p.x, w.p.y, w.p.z, WHITE_C, clamp(4 - w.t, 0, 1), OFF); }
    for (const k in C) C[k].end(); this.lp.clearUpdateRanges(); this.lc.clearUpdateRanges(); this.lp.addUpdateRange(0, nl * 3); this.lc.addUpdateRange(0, nl * 4); this.lp.needsUpdate = this.lc.needsUpdate = true; this.glow.geometry.setDrawRange(0, nl); this.glow.visible = nl > 0; this.pb.clearUpdateRanges(); this.pb.addUpdateRange(0, np * 12); this.pb.needsUpdate = true; this.pools.geometry.instanceCount = np; this.pools.visible = np > 0;
  }
  dispose() {
    for (let i = 0; i < this.N; i++) this._take(i); for (const l of this.pool.values()) for (const b of l) this.ctx.physics.removeRigidBody(b.body); this.pool.clear(); this.live.length = 0; this._nm?.clear(); this._cr?.clear();
    if (this.visual) { this.root.remove(this.group); for (const k in this.sets) this.sets[k].g.dispose(); this.glow.geometry.dispose(); this.pools.geometry.dispose(); this.glowMat.dispose(); this.poolMat.dispose(); this.mat.dispose(); this.gmat.dispose(); this.depth?.dispose(); this.shapes.tex.dispose(); this.visual = false; }
  }
}
const _t = V3(), _a = V3(), _b = V3(), _c = V3(), _f = V3(), OFF = [0, 0, 0, 0], WHITE_C = new THREE.Color(1, 1, 1);
