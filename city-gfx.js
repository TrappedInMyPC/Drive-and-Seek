// Geometry builder (visuals + colliders from the same calls), the shared city material, sky and baked top-down light map.
import * as THREE from 'three';
import { GROUPS } from './config.js?v=mydat5n5';
import { L, TILE, ROUGH, LAYERS } from './city-tex.js?v=mydat5n5';

const CELL = 64;
const lin = v => { v /= 255; return Math.round(255 * (v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)); };
const tintCache = new Map();
const tintOf = h => { let t = tintCache.get(h); if (!t) tintCache.set(h, t = [lin(h >> 16 & 255), lin(h >> 8 & 255), lin(h & 255)]); return t; };

class Buf {
  constructor() { this.cap = 1024; this.icap = 1536; this.n = 0; this.ni = 0; this.p = new Float32Array(3072); this.u = new Float32Array(2048); this.nn = new Int8Array(4096); this.c = new Uint8Array(4096); this.d = new Uint8Array(4096); this.i = new Uint32Array(1536); }
  room(v, i) {
    const g = (a, len) => { const b = new a.constructor(len); b.set(a); return b; };
    if (this.n + v > this.cap) { this.cap = Math.max(this.cap * 2, this.n + v); const c = this.cap; this.p = g(this.p, c * 3); this.u = g(this.u, c * 2); this.nn = g(this.nn, c * 4); this.c = g(this.c, c * 4); this.d = g(this.d, c * 4); }
    if (this.ni + i > this.icap) { this.icap = Math.max(this.icap * 2, this.ni + i); this.i = g(this.i, this.icap); }
  }
  vert(x, y, z, u, v, nx, ny, nz, t, lay, seed, sky, lamp) {
    const n = this.n++, a = n * 3, b = n * 2, c = n * 4;
    this.p[a] = x; this.p[a + 1] = y; this.p[a + 2] = z; this.u[b] = u; this.u[b + 1] = v; this.nn[c] = nx * 127; this.nn[c + 1] = ny * 127; this.nn[c + 2] = nz * 127;
    this.c[c] = t[0]; this.c[c + 1] = t[1]; this.c[c + 2] = t[2]; this.c[c + 3] = 255; this.d[c] = lay; this.d[c + 1] = seed; this.d[c + 2] = sky; this.d[c + 3] = lamp; return n;
  }
  tri(a, b, c) { this.i[this.ni++] = a; this.i[this.ni++] = b; this.i[this.ni++] = c; }
  geometry() {
    const g = new THREE.BufferGeometry(), n = this.n;
    g.setAttribute('position', new THREE.BufferAttribute(this.p.slice(0, n * 3), 3)); g.setAttribute('normal', new THREE.BufferAttribute(this.nn.slice(0, n * 4), 4, true));
    g.setAttribute('uv', new THREE.BufferAttribute(this.u.slice(0, n * 2), 2)); g.setAttribute('aC', new THREE.BufferAttribute(this.c.slice(0, n * 4), 4, true)); g.setAttribute('aD', new THREE.BufferAttribute(this.d.slice(0, n * 4), 4));
    g.setIndex(new THREE.BufferAttribute(n < 65536 ? new Uint16Array(this.i.subarray(0, this.ni)) : this.i.slice(0, this.ni), 1)); g.computeBoundingSphere(); return g;
  }
}

const FACES = 'nsewtb';
export class Builder {
  constructor(lvl) { this.lvl = lvl; this.cell = lvl ? CELL : 88; this.chunks = new Map(); this.cols = []; this.tops = []; this.env = null; this.stack = []; this.m = null; this.seed = 0; this.force = null; this.noCol = false; this.recs = []; }
  // remember which vertices (and colliders) a piece of drawing code makes, so it can be broken off later
  record(fn) { const m = new Map(), c = this.cols.length; this.recs.push(m); fn(); this.recs.splice(this.recs.indexOf(m), 1); return { rec: [...m].map(([b, s]) => ({ b, s, e: b.n })).filter(r => r.e > r.s), cols: this.cols.slice(c) }; }
  mark(b) { for (const m of this.recs) if (!m.has(b)) m.set(b, b.n); return b; }
  push(x, y, z, yaw = 0) { this.stack.push(this.m); const c = Math.cos(yaw), s = Math.sin(yaw), o = this.m; if (!o) this.m = { c, s, x, y, z, yaw }; else { const p = this.X(x, y, z); this.m = { c: Math.cos(o.yaw + yaw), s: Math.sin(o.yaw + yaw), x: p[0], y: p[1], z: p[2], yaw: o.yaw + yaw }; } }
  pop() { this.m = this.stack.pop(); }
  X(x, y, z) { const m = this.m; return m ? [m.x + x * m.c + z * m.s, m.y + y, m.z - x * m.s + z * m.c] : [x, y, z]; }
  buf(x, z) {
    if (this.force) return this.recs.length ? this.mark(this.force) : this.force;
    const k = Math.floor(x / this.cell) * 1000 + Math.floor(z / this.cell); let b = this.chunks.get(k); if (!b) this.chunks.set(k, b = new Buf()); return this.recs.length ? this.mark(b) : b;
  }
  // corners anticlockwise seen from the front: bottom-left, bottom-right, top-right, top-left. uv = [u0,v0,u1,v1]
  quad(a, b, c, d, lay, uv, o = {}) {
    if ((o.lvl || 0) > this.lvl) return;
    a = this.X(...a); b = this.X(...b); c = this.X(...c); d = this.X(...d);
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
    const lu = Math.hypot(ux, uy, uz), lv = Math.hypot(vx, vy, vz); if (lu < 1e-4 || lv < 1e-4) return;
    const E = o.env !== undefined ? o.env : this.env, t = tintOf(o.t === undefined ? 0xffffff : o.t), seed = o.seed === undefined ? this.seed : o.seed;
    const st = E ? (E.step || 3) * (this.lvl ? 1 : 1.5) : 1e9, nu = Math.min(24, Math.max(1, Math.ceil(lu / st - .01))), nv = Math.min(24, Math.max(1, Math.ceil(lv / st - .01)));
    const B = this.buf((a[0] + c[0]) / 2, (a[2] + c[2]) / 2); B.room((nu + 1) * (nv + 1), nu * nv * 6); const base = B.n;
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const s = i / nu, r = j / nv, p = [0, 1, 2].map(k => (a[k] * (1 - s) + b[k] * s) * (1 - r) + (d[k] * (1 - s) + c[k] * s) * r);
      let sky = 255, lamp = 0; if (E) { const e = E.at(p[0], p[1], p[2], nx, ny, nz); sky = Math.min(255, Math.max(0, e[0] * 255)); lamp = Math.min(255, Math.max(0, e[1] * 128)); }
      if (o.sky !== undefined) sky = o.sky * 255; if (o.lamp !== undefined) lamp = o.lamp * 128;
      B.vert(p[0], p[1], p[2], uv[0] + (uv[2] - uv[0]) * s, uv[1] + (uv[3] - uv[1]) * r, nx, ny, nz, t, lay, seed, sky, lamp);
    }
    const w = nu + 1; for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const k = base + j * w + i; B.tri(k, k + 1, k + w + 1); B.tri(k, k + w + 1, k + w); }
  }
  face(f, x0, y0, z0, x1, y1, z1, s, o) {
    const l = s.L === undefined ? o.L : s.L, T = TILE[l]; let q, w, h, u0, v0 = y0;
    if (f === 'n') { q = [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]]; w = x1 - x0; h = y1 - y0; u0 = -x1; }
    else if (f === 's') { q = [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]; w = x1 - x0; h = y1 - y0; u0 = x0; }
    else if (f === 'e') { q = [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]]; w = z1 - z0; h = y1 - y0; u0 = -z1; }
    else if (f === 'w') { q = [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]]; w = z1 - z0; h = y1 - y0; u0 = z0; }
    else if (f === 't') { q = [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]]; w = x1 - x0; h = z1 - z0; u0 = x0; v0 = -z1; }
    else { q = [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]]; w = x1 - x0; h = z1 - z0; u0 = x0; v0 = z0; }
    const fit = s.fit || (s.fit === undefined && o.fit && f !== 't' && f !== 'b' ? o.fit : null);
    const uv = fit ? [0, 0, Math.max(1, Math.round(w / fit[0])), Math.max(1, Math.round(h / fit[1]))] : s.uv ? s.uv : [u0 / T[0], v0 / T[1], (u0 + w) / T[0], (v0 + h) / T[1]];
    this.quad(q[0], q[1], q[2], q[3], l, uv, { t: s.t === undefined ? o.t : s.t, seed: o.seed, sky: s.sky === undefined ? o.sky : s.sky, lamp: s.lamp === undefined ? o.lamp : s.lamp, env: s.env === undefined ? o.env : s.env });
  }
  // axis-aligned (in the current frame) box. o: {L,t,fit,f:{n:{...}|0},solid,vis,lvl,skip:'b'}
  box(x0, y0, z0, x1, y1, z1, o = {}) {
    if (o.L === undefined) o.L = L.concrete;
    if (o.vis !== false && (o.lvl || 0) <= this.lvl) for (const f of FACES) { if (o.skip !== undefined ? o.skip.includes(f) : f === 'b' && y0 < .2) continue; const s = o.f && o.f[f]; if (s === 0) continue; this.face(f, x0, y0, z0, x1, y1, z1, s || {}, o); }
    if (o.solid !== false) this.colBox(x0, y0, z0, x1, y1, z1, o.top !== false);
  }
  colBox(x0, y0, z0, x1, y1, z1, top = true) {
    const c = this.X((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), yaw = this.m ? this.m.yaw : 0;
    this.cols.push({ k: 'box', c, h: [(x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2], yaw });
    if (top) this.tops.push([this.X(x0, y1, z1), this.X(x1, y1, z1), this.X(x1, y1, z0), this.X(x0, y1, z0)]);
  }
  // convex prism from 4 top corners (anticlockwise from above). bot: absolute y, or {th}. o.skip any of 't','b','0'..'3' (side after corner i)
  wedge(t, bot, o = {}) {
    let turn = 0; for (let i = 0; i < 4; i++) { const p = t[i], q = t[(i + 1) % 4]; turn += p[0] * q[2] - q[0] * p[2]; }
    if (turn > 0) { t = [...t].reverse(); if (o.skip) o = { ...o, skip: o.skip.replace(/[02]/g, c => (c === '0' ? '2' : '0')) }; } // corners given the other way round would face inwards
    if (o.L === undefined) o.L = L.concrete; const lo = t.map(p => [p[0], typeof bot === 'number' ? bot : p[1] - bot.th, p[2]]), T = TILE[o.L], sk = o.skip || '';
    if (o.vis !== false && (o.lvl || 0) <= this.lvl) {
      if (!sk.includes('t')) this.topQuad(t, o.L, o);
      const SL = o.sL === undefined ? o.L : o.sL, S = TILE[SL], so = { ...o, t: o.sT === undefined ? o.t : o.sT };
      for (let i = 0; i < 4; i++) { if (sk.includes(String(i))) continue; const a = i, b = (i + 1) % 4, len = Math.hypot(t[b][0] - t[a][0], t[b][2] - t[a][2]), u = Math.abs(t[b][0] - t[a][0]) > Math.abs(t[b][2] - t[a][2]) ? t[a][0] : t[a][2]; if (Math.max(t[a][1] - lo[a][1], t[b][1] - lo[b][1]) < .02) continue; this.quadV(lo[a], lo[b], t[b], t[a], SL, u / S[0], len / S[0], S[1], so); }
      if (typeof bot !== 'number' && !sk.includes('b')) this.topQuad([lo[3], lo[2], lo[1], lo[0]], SL, so);
    }
    if (o.solid !== false) { this.cols.push({ k: 'hull', p: [...t, ...lo].map(p => this.X(...p)) }); this.tops.push(t.map(p => this.X(...p))); }
  }
  topQuad(t, lay, o) { // world-aligned planar uv, arbitrary slope
    if ((o.lvl || 0) > this.lvl) return; const T = TILE[lay]; this.poly(t, t.map(p => [p[0] / T[0], -p[2] / T[1]]), lay, o);
  }
  quadV(a, b, c, d, lay, u, du, tv, o) { this.poly([a, b, c, d], [[u, a[1] / tv], [u + du, b[1] / tv], [u + du, c[1] / tv], [u, d[1] / tv]], lay, o); }
  poly(pts, uvs, lay, o = {}) { // convex polygon fan, subdivided once along the long side when lit from inside
    if ((o.lvl || 0) > this.lvl) return;
    const P = pts.map(p => this.X(...p)); let nx = 0, ny = 0, nz = 0;
    for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length]; nx += (a[1] - b[1]) * (a[2] + b[2]); ny += (a[2] - b[2]) * (a[0] + b[0]); nz += (a[0] - b[0]) * (a[1] + b[1]); }
    const n = Math.hypot(nx, ny, nz); if (n < 1e-6) return; nx /= n; ny /= n; nz /= n;
    const t = tintOf(o.t === undefined ? 0xffffff : o.t), seed = o.seed === undefined ? this.seed : o.seed, E = o.env !== undefined ? o.env : this.env;
    let cx = 0, cz = 0; for (const p of P) { cx += p[0]; cz += p[2]; }
    const B = this.buf(cx / P.length, cz / P.length);
    const emit = (Q, U) => {
      B.room(Q.length, (Q.length - 2) * 3); const base = B.n;
      Q.forEach((p, i) => { let sky = 1, lamp = 0; if (E) [sky, lamp] = E.at(p[0], p[1], p[2], nx, ny, nz); if (o.sky !== undefined) sky = o.sky; if (o.lamp !== undefined) lamp = o.lamp; B.vert(p[0], p[1], p[2], U[i][0], U[i][1], nx, ny, nz, t, lay, seed, Math.min(255, sky * 255), Math.min(255, lamp * 128)); });
      for (let i = 2; i < Q.length; i++) B.tri(base, base + i - 1, base + i);
    };
    if (E && P.length === 4) {
      const len = Math.max(Math.hypot(P[1][0] - P[0][0], P[1][2] - P[0][2]), Math.hypot(P[2][0] - P[3][0], P[2][2] - P[3][2])), l2 = Math.hypot(P[3][0] - P[0][0], P[3][1] - P[0][1], P[3][2] - P[0][2]), st = (E.step || 3) * (this.lvl ? 1 : 1.5), nu = Math.min(20, Math.ceil(len / st)) || 1, nv = Math.min(20, Math.ceil(l2 / st)) || 1;
      const mix = (A, s, r) => A[0].map((_, k) => (A[0][k] * (1 - s) + A[1][k] * s) * (1 - r) + (A[3][k] * (1 - s) + A[2][k] * s) * r);
      for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const c = [[i / nu, j / nv], [(i + 1) / nu, j / nv], [(i + 1) / nu, (j + 1) / nv], [i / nu, (j + 1) / nv]]; emit(c.map(q => mix(P, ...q)), c.map(q => mix(uvs, ...q))); }
    } else emit(P, uvs);
  }
  // straight ramp with eased toe and crest. dir: unit [dx,dz]; starts at (x,z) height y0. Returns centreline points for the graph.
  ramp(x, z, dir, len, w, y0, y1, o = {}) {
    const e0 = o.e0 ?? 4, e1 = o.e1 ?? 4, m = (y1 - y0) / (len - e0 / 2 - e1 / 2), [dx, dz] = dir, rx = -dz, rz = dx;
    const Y = s => s < e0 ? y0 + m * s * s / (2 * e0) : s > len - e1 ? y1 - m * (len - s) ** 2 / (2 * e1) : y0 + m * (s - e0 / 2);
    const st = [0]; const n0 = Math.max(1, Math.ceil(e0 / 1.1)), n1 = Math.max(1, Math.ceil(e1 / 1.1)); if (e0) for (let i = 1; i <= n0; i++) st.push(e0 * i / n0);
    const mid = len - e0 - e1, nm = Math.max(1, Math.round(mid / (o.seg || 12))); for (let i = 1; i <= nm; i++) st.push(e0 + mid * i / nm); if (e1) for (let i = 1; i <= n1; i++) st.push(len - e1 + e1 * i / n1);
    const P = (s, l, dy = 0) => [x + dx * s + rx * l, Y(s) + dy, z + dz * s + rz * l], h = w / 2, th = o.th || .6;
    for (let i = 0; i + 1 < st.length; i++) {
      const a = st[i], b = st[i + 1], solid = o.base !== undefined && Math.min(Y(a), Y(b)) < (o.openAbove ?? 1e9);
      // inner joints need no wall, except where a solid piece meets an open one: there the drop is in plain sight
      const isSolid = (k) => o.base !== undefined && Math.min(Y(st[k]), Y(st[k + 1])) < (o.openAbove ?? 1e9);
      const end = (i === 0 || (solid && !isSolid(i - 1)) ? '' : '0') + (i + 2 === st.length || (solid && !isSolid(i + 1)) ? '' : '2');
      this.wedge([P(a, -h), P(a, h), P(b, h), P(b, -h)], solid ? o.base : { th }, { L: o.L ?? L.asphalt, sL: o.sL ?? L.concrete, t: o.t, sT: o.sT, skip: (o.skip || '') + (solid ? end + 'b' : end), env: o.env });
      if (!solid && o.joists !== false && (this.lvl || b - a > 1.6)) { // girders and cross ties, so a ramp seen from below is a structure and not a sheet
        const jt = { L: o.sL === L.wood ? L.wood : L.metal, t: o.sL === L.wood ? 0x9c8b72 : 0x87908b, env: o.env }, D = th + .13, sec = Math.max(1, Math.round((b - a) / 3)); for (const l of w > 9 ? [-h + .7, 0, h - .7] : [-h + .7, h - .7]) this.beam(P(a, l, -D), P(b, l, -D), .22, .3, jt);
        for (let k = i ? 1 : 0; k <= sec; k++) { const s = a + (b - a) * k / sec; this.beam(P(s, -h + .05, -th - .07), P(s, h - .05, -th - .07), .14, .16, { ...jt, ends: 1 }); }
      }
      if (o.rail) for (const sd of o.rail === 'l' ? [-1] : o.rail === 'r' ? [1] : [-1, 1]) {
        if (o.railFrom !== undefined && a < o.railFrom) continue; if (o.railTo !== undefined && b > o.railTo + .01) continue;
        const p = P(a, sd * (h - .3)), q = P(b, sd * (h - .3)), first = i === 0 || (o.railFrom !== undefined && st[i - 1] < o.railFrom), last = i + 2 === st.length || (o.railTo !== undefined && st[i + 2] > o.railTo + .01); this.jersey(p[0], p[1], p[2], q[0], q[1], q[2], { t: o.rT, ends: (first ? 1 : 0) | (last ? 2 : 0) });
      }
    }
    const pts = []; for (let s = 0; s <= len + .01; s += len / Math.max(2, Math.round(len / 8))) pts.push([x + dx * s, z + dz * s, Y(Math.min(s, len))]); return pts;
  }
  // Jersey barrier between two points: low, wide foot, sloped faces. ends: 0..3 bit mask of caps to draw
  jersey(ax, ay, az, bx, by, bz, o = {}) {
    const l = Math.hypot(bx - ax, bz - az), rx = -(bz - az) / l, rz = (bx - ax) / l, H = o.h ?? .55, k = H / .55, ends = o.ends ?? 3, t = o.t ?? 0xd2ccbf;
    const P = (e, w, y) => e ? [bx + rx * w, by + y, bz + rz * w] : [ax + rx * w, ay + y, az + rz * w], n = l / 3;
    for (const [w0, y0, w1, y1] of [[.30, -.12, .16, .24 * k], [.16, .24 * k, .10, H]]) {
      const top = [P(0, -w1, y1), P(0, w1, y1), P(1, w1, y1), P(1, -w1, y1)], bot = [P(0, -w0, y0), P(0, w0, y0), P(1, w0, y0), P(1, -w0, y0)], q = { t, env: o.env };
      this.poly([bot[1], bot[2], top[2], top[1]], [[0, y0 / 3], [n, y0 / 3], [n, y1 / 3], [0, y1 / 3]], L.plain, q); this.poly([bot[3], bot[0], top[0], top[3]], [[0, y0 / 3], [n, y0 / 3], [n, y1 / 3], [0, y1 / 3]], L.plain, q);
      if (ends & 1) this.poly([bot[0], bot[1], top[1], top[0]], [[0, 0], [.2, 0], [.2, .2], [0, .2]], L.plain, q); if (ends & 2) this.poly([bot[2], bot[3], top[3], top[2]], [[0, 0], [.2, 0], [.2, .2], [0, .2]], L.plain, q);
      if (y1 === H) { this.poly(top, [[0, 0], [.1, 0], [.1, n], [0, n]], L.plain, { t: 0xe4dfd2, env: o.env }); this.tops.push(top.map(p => this.X(...p))); }
      if (o.solid !== false) this.cols.push({ k: 'hull', nop: y1 !== H, p: [...top, ...bot].map(p => this.X(...p)) });
    }
  }
  // raised pavement with rounded corners and a crisp kerb: an upright face with a small worn edge
  pad(x0, z0, x1, z1, o = {}) {
    const h = o.h ?? .14, r = Math.min(o.r ?? 3, (x1 - x0) / 2 - .4, (z1 - z0) / 2 - .4), c = .05, lay = o.L ?? L.pavers, T = TILE[lay], S = r > .6 ? 4 : 1;
    // corners go anticlockwise from above
    const pts = ins => { const out = []; const R = Math.max(.01, r - ins); for (const [cx, cz, a0] of [[x1 - r, z1 - r, -Math.PI / 2], [x1 - r, z0 + r, 0], [x0 + r, z0 + r, Math.PI / 2], [x0 + r, z1 - r, Math.PI]]) for (let i = 0; i <= S; i++) { const a = a0 + i / S * Math.PI / 2; out.push([cx + Math.cos(a) * R, cz - Math.sin(a) * R]); } return out; };
    const lo = pts(0), hi = pts(c), top = hi.map(p => [p[0], h, p[1]]);
    if (!o.noTop) this.poly(top, hi.map(p => [p[0] / T[0], -p[1] / T[1]]), lay, { t: o.t });
    const kc = pts(c + .22); // flat kerb stone strip, then bevel
    for (let i = 0; i < lo.length; i++) {
      const j = (i + 1) % lo.length, len = Math.hypot(lo[j][0] - lo[i][0], lo[j][1] - lo[i][1]); if (len < .02) continue; const n = Math.max(1, Math.round(len / 1.2));
      const q = (P, i, y) => [P[i][0], y, P[i][1]];
      this.quad(q(lo, i, 0), q(lo, j, 0), q(hi, j, h), q(hi, i, h), L.plain, [0, 0, n, .12], { t: 0xc9c6be });
      if (this.lvl) this.quad(q(hi, i, h + .004), q(hi, j, h + .004), q(kc, j, h + .004), q(kc, i, h + .004), L.plain, [0, 0, n, .1], { t: 0xc4c1b8 });
    }
    const P = []; for (const p of lo) P.push(this.X(p[0], 0, p[1]), this.X(p[0], -.3, p[1])); for (const p of hi) P.push(this.X(p[0], h, p[1])); this.cols.push({ k: 'hull', p: P, pad: 1 });
  }
  cyl(x, y0, z, r, h, seg, o = {}) {
    const r1 = o.r1 ?? r, lay = o.L ?? L.concrete, T = TILE[lay];
    if ((o.lvl || 0) <= this.lvl && o.vis !== false) {
      const c = this.X(x, y0, z), B = this.buf(c[0], c[2]), t = tintOf(o.t ?? 0xffffff), E = this.env; B.room((seg + 1) * 2 + seg * 2, seg * 12); const b = B.n, sl = (r - r1) / h, nl = Math.hypot(1, sl);
      const nu = Math.max(1, Math.round(2 * Math.PI * r / T[0]));
      for (let i = 0; i <= seg; i++) { const a = i / seg * Math.PI * 2, s = Math.sin(a), k = Math.cos(a); for (const [R, y] of [[r, 0], [r1, h]]) { const px = c[0] + s * R, pz = c[2] + k * R, e = E ? E.at(px, c[1] + y, pz, s, 0, k) : [1, 0]; B.vert(px, c[1] + y, pz, i / seg * nu, y / T[1], s / nl, sl / nl, k / nl, t, lay, this.seed, o.sky !== undefined ? o.sky * 255 : e[0] * 255, Math.min(255, (o.lamp ?? e[1]) * 128)); } }
      for (let i = 0; i < seg; i++) { const k = b + i * 2; B.tri(k, k + 2, k + 3); B.tri(k, k + 3, k + 1); }
      if (!o.noCap) { const k = B.n; for (let i = 0; i < seg; i++) { const a = i / seg * Math.PI * 2; B.vert(c[0] + Math.sin(a) * r1, c[1] + h, c[2] + Math.cos(a) * r1, Math.sin(a) * r1 / T[0], Math.cos(a) * r1 / T[1], 0, 1, 0, t, o.capL ?? lay, 0, 255, 0); } for (let i = 2; i < seg; i++) B.tri(k, k + i - 1, k + i); }
    }
    if (y0 > .6 && r > .16 && !o.noBot && (o.lvl || 0) <= this.lvl && o.vis !== false) this.poly(Array.from({ length: seg }, (_, i) => { const a = -i / seg * Math.PI * 2; return [x + Math.sin(a) * r, y0, z + Math.cos(a) * r]; }), Array.from({ length: seg }, (_, i) => [Math.sin(i / seg * 6.2832) * r / T[0], Math.cos(i / seg * 6.2832) * r / T[1]]), lay, { t: o.t, sky: o.sky });
    if (o.solid !== false) { this.cols.push({ k: 'cyl', c: this.X(x, y0 + h / 2, z), r: Math.max(r, r1) * .97, hh: h / 2 }); const q = this.X(x, y0 + h, z), s = r1 * .8; if (h > .5) this.tops.push([[q[0] - s, q[1], q[2] + s], [q[0] + s, q[1], q[2] + s], [q[0] + s, q[1], q[2] - s], [q[0] - s, q[1], q[2] - s]]); }
  }
  // thin box between two points; visual only unless solid
  beam(a, b, w, h, o = {}) {
    if ((o.lvl || 0) <= this.lvl) {
      const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), len = d.length(); d.normalize(); const up = Math.abs(d.y) > .95 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0), r = new THREE.Vector3().crossVectors(d, up).normalize().multiplyScalar(w / 2), u = new THREE.Vector3().crossVectors(r, d).normalize().multiplyScalar(h / 2);
      const P = (p, i, j) => [p[0] + r.x * i + u.x * j, p[1] + r.y * i + u.y * j, p[2] + r.z * i + u.z * j], k = o.L ?? L.metal, q = { t: o.t, sky: o.sky, lamp: o.lamp, env: o.env }, T = TILE[k], v = [0, 0, len / T[0], Math.max(w, h) / T[1]];
      this.quad(P(a, 1, -1), P(b, 1, -1), P(b, 1, 1), P(a, 1, 1), k, v, q); this.quad(P(b, -1, -1), P(a, -1, -1), P(a, -1, 1), P(b, -1, 1), k, v, q);
      this.quad(P(a, -1, 1), P(a, 1, 1), P(b, 1, 1), P(b, -1, 1), k, v, q); this.quad(P(a, 1, -1), P(a, -1, -1), P(b, -1, -1), P(b, 1, -1), k, v, q);
      if (o.ends) { this.quad(P(a, -1, -1), P(a, 1, -1), P(a, 1, 1), P(a, -1, 1), k, v, q); this.quad(P(b, 1, -1), P(b, -1, -1), P(b, -1, 1), P(b, 1, 1), k, v, q); }
    }
    if (o.solid) { const A = this.X(...a), Bp = this.X(...b), d = new THREE.Vector3(Bp[0] - A[0], Bp[1] - A[1], Bp[2] - A[2]), len = d.length(); d.normalize(); const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), d); this.cols.push({ k: 'obox', c: [(A[0] + Bp[0]) / 2, (A[1] + Bp[1]) / 2, (A[2] + Bp[2]) / 2], h: [len / 2, h / 2, w / 2], q: [q.x, q.y, q.z, q.w] }); }
  }
  // smooth terrain patch from a height function; skip(x,z) removes cells
  terrain(x0, z0, x1, z1, st, H, o = {}) {
    const nx = Math.round((x1 - x0) / st), nz = Math.round((z1 - z0) / st), V = [], I = [], id = (i, j) => j * (nx + 1) + i, lay = o.L ?? L.grass, T = TILE[lay], t = tintOf(o.t ?? 0xffffff);
    const B = this.buf((x0 + x1) / 2, (z0 + z1) / 2); B.room((nx + 1) * (nz + 1), nx * nz * 6); const b = B.n;
    for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
      const x = x0 + (x1 - x0) * i / nx, z = z0 + (z1 - z0) * j / nz, y = H(x, z), e = .3, gx = (H(x + e, z) - H(x - e, z)) / (2 * e), gz = (H(x, z + e) - H(x, z - e)) / (2 * e), n = Math.hypot(gx, 1, gz);
      V.push(x, y, z); B.vert(x, y, z, x / T[0], -z / T[1], -gx / n, 1 / n, -gz / n, o.tintAt ? t.map((v, i) => v * o.tintAt(x, z)[i]) : t, o.layAt ? o.layAt(x, z) : lay, 0, 255, 0);
    }
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const cx = x0 + (x1 - x0) * (i + .5) / nx, cz = z0 + (z1 - z0) * (j + .5) / nz; if (o.skip && o.skip(cx, cz)) continue;
      const a = id(i, j), c = id(i + 1, j + 1), p = id(i + 1, j), q = id(i, j + 1); I.push(a, q, c, a, c, p); B.tri(b + a, b + q, b + c); B.tri(b + a, b + c, b + p);
      const P = k => [V[k * 3], V[k * 3 + 1], V[k * 3 + 2]]; this.tops.push([P(q), P(c), P(p), P(a)]);
    }
    this.cols.push({ k: 'mesh', v: new Float32Array(V), i: new Uint32Array(I) });
  }
  meshes(mat, cast) { const out = []; for (const b of this.chunks.values()) { const m = b.mesh = new THREE.Mesh(b.geometry(), mat); m.castShadow = cast; m.receiveShadow = true; m.matrixAutoUpdate = false; out.push(m); } return out; }
  colliders(RAPIER, world, out) {
    const D = RAPIER.ColliderDesc;
    for (const c of this.cols) {
      let d;
      if (c.k === 'box') { d = D.cuboid(...c.h).setTranslation(...c.c); if (c.yaw) d.setRotation({ x: 0, y: Math.sin(c.yaw / 2), z: 0, w: Math.cos(c.yaw / 2) }); }
      else if (c.k === 'obox') d = D.cuboid(...c.h).setTranslation(...c.c).setRotation({ x: c.q[0], y: c.q[1], z: c.q[2], w: c.q[3] });
      else if (c.k === 'hull') d = D.convexHull(new Float32Array(c.p.flat()));
      else if (c.k === 'cyl') d = D.cylinder(c.hh, c.r).setTranslation(...c.c);
      else d = D.trimesh(c.v, c.i, RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES);
      if (!d) { console.warn('bad collider', c.k); continue; }
      out.push(c.ref = world.createCollider(d.setFriction(1).setRestitution(.05).setCollisionGroups(GROUPS.world)));
    }
  }
  // one coarse mesh with the shape of all colliders: the shadow caster on phones
  proxy() {
    const p = [], ix = [], BI = [0, 1, 2, 0, 2, 3, 4, 7, 6, 4, 6, 5, 0, 4, 5, 0, 5, 1, 1, 5, 6, 1, 6, 2, 2, 6, 7, 2, 7, 3, 3, 7, 4, 3, 4, 0];
    const eight = P => { const b = p.length / 3; for (const q of P) p.push(...q); for (const k of BI) ix.push(b + k); };
    const v = new THREE.Vector3(), Q = new THREE.Quaternion();
    for (const c of this.cols) {
      if (c.pad || (c.nop && !this.lvl)) continue;
      if (c.k === 'box' || c.k === 'obox' || c.k === 'cyl') {
        const h = c.k === 'cyl' ? [c.r * .8, c.hh, c.r * .8] : c.h; if (c.c[1] + h[1] < (this.lvl ? .3 : .9) || c.under || (!this.lvl && Math.max(h[0], h[2]) < .32)) continue; if (c.k === 'obox') Q.set(...c.q); else Q.set(0, Math.sin((c.yaw || 0) / 2), 0, Math.cos((c.yaw || 0) / 2));
        c.pv = p.length / 3; eight([[-1, 1, 1], [1, 1, 1], [1, 1, -1], [-1, 1, -1], [-1, -1, 1], [1, -1, 1], [1, -1, -1], [-1, -1, -1]].map(s => { v.set(s[0] * h[0], s[1] * h[1], s[2] * h[2]).applyQuaternion(Q); return [v.x + c.c[0], v.y + c.c[1], v.z + c.c[2]]; }));
      } else if (c.k === 'hull' && c.p.length === 8) { if (Math.max(...c.p.map(q => q[1])) > .3) { c.pv = p.length / 3; eight(c.p); } }
      else if (c.k === 'mesh') { const b = p.length / 3; for (const q of c.v) p.push(q); for (const k of c.i) ix.push(b + k); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(ix); g.computeBoundingSphere(); return g;
  }
}
export const freeBuf = () => new Buf();

// Baked top-down map: R = sun-shadow ceiling height, G = sky occlusion 0..1, B = lamp pools.
// c: world centre of the baked square
export function bakeMap(tops, sunDir, lamps, HW, N, c = [0, 0]) {
  if (c[0] || c[1]) { tops = tops.map(q => q.map(p => [p[0] - c[0], p[1], p[2] - c[1]])); lamps = lamps.map(l => [l[0] - c[0], l[1] - c[1], l[2], l[3]]); }
  const H = new Float32Array(N * N), sc = N / (2 * HW), cl = v => v < 0 ? 0 : v > N - 1 ? N - 1 : v;
  const tri = (a, b, c) => {
    const ax = (a[0] + HW) * sc - .5, az = (a[2] + HW) * sc - .5, bx = (b[0] + HW) * sc - .5, bz = (b[2] + HW) * sc - .5, cx = (c[0] + HW) * sc - .5, cz = (c[2] + HW) * sc - .5, D = (bx - ax) * (cz - az) - (cx - ax) * (bz - az); if (Math.abs(D) < 1e-9) return;
    const x0 = cl(Math.ceil(Math.min(ax, bx, cx) - .5)), x1 = cl(Math.floor(Math.max(ax, bx, cx) + .5)), z0 = cl(Math.ceil(Math.min(az, bz, cz) - .5)), z1 = cl(Math.floor(Math.max(az, bz, cz) + .5));
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) { const u = ((x - ax) * (cz - az) - (cx - ax) * (z - az)) / D, v = ((bx - ax) * (z - az) - (x - ax) * (bz - az)) / D; if (u < -.02 || v < -.02 || u + v > 1.02) continue; const y = a[1] + u * (b[1] - a[1]) + v * (c[1] - a[1]), k = z * N + x; if (y > H[k]) H[k] = y; }
  };
  for (const q of tops) { if (Math.max(q[0][1], q[1][1], q[2][1], q[3][1]) < .3) continue; tri(q[0], q[1], q[2]); tri(q[0], q[2], q[3]); }
  // sweep away from the sun along x
  const S = new Float32Array(N * N), sg = Math.sign(sunDir.x) || 1, slopeZ = sunDir.z / Math.abs(sunDir.x), drop = sunDir.y / Math.abs(sunDir.x) / sc;
  for (let i = 1; i < N; i++) { const x = sg > 0 ? N - 1 - i : i, X = x + sg; for (let z = 0; z < N; z++) { const f = z + slopeZ, z0 = Math.floor(f), t = f - z0; if (z0 < 0 || z0 >= N - 1) continue; const a = z0 * N + X, b = a + N, h = Math.max(H[a], S[a]) * (1 - t) + Math.max(H[b], S[b]) * t - drop; S[z * N + x] = h > 0 ? h : 0; } }
  const blur = (src, r) => { const t = new Float32Array(N * N), o = new Float32Array(N * N), w = 1 / (2 * r + 1); for (let z = 0; z < N; z++) { let s = 0; for (let k = -r; k <= r; k++) s += src[z * N + cl(k)]; for (let x = 0; x < N; x++) { t[z * N + x] = s * w; s += src[z * N + cl(x + r + 1)] - src[z * N + cl(x - r)]; } } for (let x = 0; x < N; x++) { let s = 0; for (let k = -r; k <= r; k++) s += t[cl(k) * N + x]; for (let z = 0; z < N; z++) { o[z * N + x] = s * w; s += t[cl(z + r + 1) * N + x] - t[cl(z - r) * N + x]; } } return o; };
  const O = new Float32Array(N * N); for (let i = 0; i < O.length; i++) O[i] = Math.min(1, H[i] / 9);
  const a = blur(blur(O, Math.round(1.1 * sc)), Math.round(1.1 * sc)), b = blur(blur(O, Math.round(4 * sc)), Math.round(3 * sc)), out = new Uint16Array(N * N * 4), F = THREE.DataUtils.toHalfFloat, P = new Float32Array(N * N);
  for (const [lx, lz, r, k] of lamps) { const x0 = cl(((lx - r + HW) * sc) | 0), x1 = cl(((lx + r + HW) * sc) | 0), z0 = cl(((lz - r + HW) * sc) | 0), z1 = cl(((lz + r + HW) * sc) | 0); for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) { const d = Math.hypot((x + .5) / sc - HW - lx, (z + .5) / sc - HW - lz) / r; if (d < 1) P[z * N + x] += k * (1 - d * d) ** 2; } }
  for (let i = 0; i < N * N; i++) { out[i * 4] = F(S[i]); out[i * 4 + 1] = F(a[i] * .5 + b[i] * .5); out[i * 4 + 2] = F(P[i]); out[i * 4 + 3] = F(H[i]); }
  const t = new THREE.DataTexture(out, N, N, THREE.RGBAFormat, THREE.HalfFloatType); t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return { tex: t, H, N, HW, c };
}

const FOG = `
#ifdef USE_FOG
  vec3 vdw = normalize(vWP - cameraPosition); float sa = pow(max(dot(vdw, uSun), 0.), 5.);
  float ff = 1. - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
  gl_FragColor.rgb = mix(gl_FragColor.rgb, mix(fogColor, uFogWarm, sa), ff);
#endif`;

export function makeMaterial(tex, bake, U, quality, { decal = false, foliage = false, glass = false } = {}) {
  const m = new THREE.MeshStandardMaterial({ roughness: .8, metalness: 0 });
  if (decal) { m.transparent = true; m.depthWrite = false; m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -4; }
  if (foliage) { m.alphaTest = .45; m.side = THREE.DoubleSide; }
  else if (!decal) { m.side = THREE.DoubleSide; m.shadowSide = THREE.BackSide; } // nothing in the world is see-through from behind
  const B = !!tex.B, hi = quality !== 'low';
  m.defines = { ...(m.defines || {}), CITY: 1 };
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, U, { uA: { value: tex.A }, uB: { value: tex.B }, uN: { value: tex.N }, uMap: { value: bake.tex }, uHW: { value: bake.HW }, uMC: { value: new THREE.Vector2(...(bake.c || [0, 0])) }, uRough: { value: ROUGH } });
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
      attribute vec4 aC; attribute vec4 aD; varying vec2 vU; varying vec3 vT; varying vec3 vWP; varying vec3 vWN; varying vec2 vE; flat varying vec2 vL;`)
      .replace('#include <fog_vertex>', `#include <fog_vertex>
      vU = uv; vT = aC.rgb;
      #ifdef USE_INSTANCING_COLOR
        if (min(aC.r, min(aC.g, aC.b)) > .99) vT *= instanceColor;
      #endif
      vE = aD.zw / vec2(255., 128.); vL = aD.xy;
      vec4 wpc = vec4(transformed, 1.); vec3 wnc = objectNormal;
      #ifdef USE_INSTANCING
        wpc = instanceMatrix * wpc; wnc = mat3(instanceMatrix) * wnc;
      #endif
      vWP = (modelMatrix * wpc).xyz; vWN = mat3(modelMatrix) * wnc;`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      precision highp sampler2DArray;
      uniform sampler2DArray uA; ${B ? 'uniform sampler2DArray uB;' : ''} uniform sampler2D uN; uniform sampler2D uMap; uniform float uHW; uniform vec2 uMC; uniform vec3 uSun; uniform vec3 uFogWarm; uniform vec4 uFocus; uniform float uRough[${LAYERS.length}];
      varying vec2 vU; varying vec3 vT; varying vec3 vWP; varying vec3 vWN; varying vec2 vE; flat varying vec2 vL;
      float hh(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
      vec3 cN, cTn; float cRough, cGlass, cPud, cAO, cShine, cRef; vec3 cEm; vec4 cMap;`)
      .replace('#include <map_fragment>', `
      int lay = int(vL.x + .5); cN = normalize(vWN) * (gl_FrontFacing ? 1. : -1.); cEm = vec3(0.); cPud = 0.; cShine = 0.; cRef = 1.;
      bool pane = lay == ${L.glassA} || lay == ${L.shopA} || lay == ${L.shopB} || lay == ${L.factory} || (lay >= ${L.winBrick} && lay <= ${L.winStucco});
      vec2 fw0 = fwidth(vU); vec4 tx = texture(uA, vec3(vU, float(lay)), pane ? .6 + 2.2 * smoothstep(.10, .34, max(fw0.x, fw0.y)) : 0.); // glazing bars thinner than a pixel melt into the glass instead of crawling
      cMap = texture2D(uMap, (vWP.xz - uMC + cN.xz * .7 + uHW) / (2. * uHW));
      float mini = pane ? smoothstep(.015, .06, max(fw0.x, fw0.y)) : 0.; // small on screen: straight blend, a hard mask edge would flip pane by pane
      cGlass = mix(smoothstep(.72, .94, tx.a), clamp(tx.a * 1.7 - .7, 0., 1.), mini); float tw = 1. - smoothstep(.2, mix(.42, .9, mini), tx.a);
      vec3 alb = tx.rgb * mix(vec3(1.), vT, tw);
      if (lay == ${L.pavers}) alb *= .72; if (lay == ${L.brick} || lay == ${L.winBrick} || lay == ${L.factory} || lay == ${L.wallBlank}) alb = mix(alb, vec3(dot(alb, vec3(.36, .44, .2))), .3 * tw); if (lay == ${L.grass}) alb = mix(alb, vec3(dot(alb, vec3(.33))) * vec3(1.02, 1., .82), .38);
      cRough = uRough[lay];
      ${foliage ? `diffuseColor.a = texture2D(uN, vU).b; alb = vT * (.75 + .5 * texture2D(uN, vU * 3.).r); cGlass = 0.; cRough = .9;` : ''}
      bool ground = cN.y > .96 && vE.x > .99;
      #ifndef FOLI
      if (ground) {
        vec2 nn = texture2D(uN, vWP.xz * .021).rg; float fine = texture2D(uN, vWP.xz * .13).g;
        float big = texture2D(uN, vWP.xz * .0057 + .3).r; alb *= .72 + .56 * big;
        bool wetable = lay == ${L.asphalt} || lay == ${L.cobble} || lay == ${L.pavers} || lay == ${L.concrete} || lay == ${L.floor} || lay == ${L.gravel} || lay == ${L.dirt};
        if (wetable) { cPud = smoothstep(.575, .64, nn.r * .84 + fine * .16 + (lay == ${L.asphalt} ? .014 : lay == ${L.cobble} ? -.005 : -.06)) * .92; float damp = smoothstep(.38, .56, nn.r); alb *= mix(1., .62, damp); cRough *= mix(1., .66, damp); }
      } else if (abs(cN.y) < .3 && vE.x > .99) {
        float gr = texture2D(uN, vec2(vWP.x + vWP.z, vWP.y * .6) * .06).g; alb *= mix(1., .62 + gr * .5, (1. - smoothstep(0., 2.6, vWP.y)) * (1. - cGlass)); alb *= .86 + .28 * texture2D(uN, vec2(vWP.x + vWP.z, vWP.y * .35) * .017).r;
      }
      #endif
      ${decal ? `diffuseColor.a = smoothstep(.36, .5, texture2D(uN, vWP.xz * .37).g + .16) * .8;` : ''}
      if (lay == ${L.lamp}) { cEm = vT * vE.y * 1.9; alb = vT * .6; }
      if (cGlass > .02) {
        vec2 cell = floor(vU + 1e-4); float sd = floor(vL.y + .5), h = hh(cell + sd * 7.), h2 = hh(cell.yx + sd * 3. + 11.);
        bool shop = lay == ${L.shopA} || lay == ${L.shopB}; bool lit = shop ? h > .12 : h > (lay == ${L.glassA} ? .80 : .74);
        vec2 f = fract(vU); vec3 wc = mix(vec3(1., .56, .24), vec3(1., .76, .5), h2); vec3 rm;
        ${hi ? `vec3 T = normalize(cross(vec3(0., 1., 0.), cN) + vec3(1e-5)); vec3 vd = normalize(vWP - cameraPosition);
        vec3 dl = vec3(dot(vd, T) / 3.2, vd.y / 3.5, max(-dot(vd, cN), .02) / (shop ? 6. : 4.));
        vec3 td = vec3(((dl.x > 0. ? 1. : 0.) - f.x) / (abs(dl.x) < 1e-4 ? 1e-4 : dl.x), ((dl.y > 0. ? 1. : 0.) - f.y) / (abs(dl.y) < 1e-4 ? 1e-4 : dl.y), 1. / dl.z);
        float t = min(td.x, min(td.y, td.z)); vec3 hp = vec3(f, 0.) + dl * t;
        vec3 wall = mix(vec3(.62, .54, .44), vec3(.42, .46, .46), step(.5, h2));
        bool bk = td.z <= td.x && td.z <= td.y, ud = !bk && td.y <= td.x;
        if (ud) rm = dl.y > 0. ? vec3(.9) * (1. + .6 * smoothstep(.30, .46, hp.z) * smoothstep(.70, .54, hp.z)) : vec3(.3, .22, .15);
        else { float hx = bk ? hp.x : hp.z * 1.7 + 3.; float kn = 2. + floor(h * 4.), kx = hx * kn + h2; vec2 fh = vec2(bk ? fw0.x * 1.6 : fw0.x * 1.7 * dl.z / max(abs(dl.x), .03), fw0.y * 1.6); float kw = clamp(fh.x * kn * 1.6, .02, .5); // soft-edged stripes, gone before they get finer than a pixel
          rm = wall * (bk ? .75 + .25 * mix(smoothstep(.5 - kw, .5 + kw, abs(fract(kx) - .5) * 2.), .5, smoothstep(.25, .6, kw)) : .7);
          if (shop) { vec2 sc = vec2(hx * 11., hp.y * 5.); float gd = hh(floor(sc) + floor(h * 50.)), sh = step(.14, fract(sc.y)) * step(fract(sc.y), .45 + .5 * gd) * step(.08, fract(sc.x)); vec3 goods = mix(wall * .5, mix(vec3(.75, .60, .38), vec3(.36, .44, .42), hh(floor(sc.yx) + 3.)) * (.4 + .9 * gd), sh * step(hp.y, .82)); vec2 sw = fh * vec2(11., 5.); rm = mix(goods, vec3(.44, .39, .30), smoothstep(.10, .34, max(sw.x, sw.y))); } }
        rm *= 1. - .5 * hp.z;` : `rm = vec3(.42) * (.6 + .6 * f.y); if (shop) { vec2 sc = f * vec2(12., 9.); float gd = hh(floor(sc) + floor(h * 50.)); vec2 sw = fwidth(vU) * vec2(12., 9.); rm = mix(mix(vec3(.24, .21, .17), mix(vec3(.60, .48, .31), vec3(.30, .37, .35), hh(floor(sc.yx) + 3.)) * (.4 + .9 * gd), step(.14, fract(sc.y)) * step(fract(sc.y), .45 + .5 * gd) * step(.08, fract(sc.x)) * step(f.y, .68)), vec3(.37, .32, .25), smoothstep(.10, .34, max(sw.x, sw.y))); }`}
        float blind = shop ? 0. : step(1. - h2 * h2 * .62, f.y / .84); rm = mix(rm, vec3(.62, .57, .48) * (.9 + .1 * sin(f.y * 160.) * (1. - smoothstep(.004, .012, fwidth(vU.y)))), blind * step(.35, h));
        // windows only a few pixels wide keep one steady colour: fine detail there would blink as the camera moves
        vec2 fw = fwidth(vU); float px = max(fw.x, fw.y), far = clamp(px * 3. - .2, 0., 1.);
        rm = mix(rm, shop ? vec3(.44, .39, .30) : vec3(.46), smoothstep(.02, .075, px)); rm = min(rm, vec3(.95));
        cEm += cGlass * rm * wc * mix(lit ? (shop ? .80 : .46 + .34 * hh(cell * 1.7 + sd + 5.)) : 0., shop ? .66 : .17, far * .8);
        cShine = smoothstep(.02, .14, px);
        { // the street opposite, mirrored: a soft skyline that slides over the glass as you pass (low mip, so it never sparkles)
          vec3 rd = reflect(normalize(vWP - cameraPosition), cN); float az = atan(rd.z, rd.x) * .32 + dot(vWP.xz, vec2(.0021, .0017)), el = rd.y / max(length(rd.xz), .05) + vWP.y * .006;
          float roofs = .06 + .85 * max(textureLod(uN, vec2(az, .31), 2.).r - .28, 0.) + .22 * textureLod(uN, vec2(az * 3.1, .77), 2.).g; cRef = smoothstep(roofs - .05, roofs + .05, el);
          cEm += cGlass * (1. - cRef) * vec3(.040, .034, .030) * (lit ? .3 : 1.);
        }
        alb = mix(alb, lit ? alb * .3 : alb * .3 + rm * .10, cGlass);
      }
      cEm += alb * mix(vec3(1., .66, .36), vec3(1., .80, .56), step(vE.x, .98)) * (vE.y * (lay == ${L.lamp} ? 0. : 1.05) + cMap.b * (1. - smoothstep(1.5, 5.5, vWP.y)) * step(-.5, vWP.y) * step(.99, vE.x));
      if (cN.y < -.12) { // soffits are lit by sunlight and sky thrown back off the ground
        float open = vE.x > .99 ? 1. - .45 * clamp(cMap.g, 0., 1.) : vE.x * vE.x * .7; cEm += alb * mix(vec3(.30, .27, .25), vec3(.46, .36, .26), open) * open * smoothstep(.12, .75, -cN.y);
      }
      alb *= mix(1., .5, cPud);
      diffuseColor.rgb = alb;`)
      .replace('#include <color_fragment>', '')
      .replace('#include <roughnessmap_fragment>', `
      cAO = 1.; ${B && !foliage ? `vec4 bx = texture(uB, vec3(vU, float(lay))); cRough = mix(bx.b, cRough, ground ? .45 : .1); cAO = .55 + .45 * smoothstep(.1, .5, bx.a);` : ''}
      float roughnessFactor = mix(mix(cRough, mix(.14, .42, cShine), cGlass), .035, cPud);`)
      .replace('#include <metalnessmap_fragment>', `float metalnessFactor = lay == ${L.metal} || lay == ${L.corr} ? .35 : 0.;`)
      .replace('#include <normal_fragment_maps>', `
      ${foliage ? 'normal = normalize((viewMatrix * vec4(cN, 0.)).xyz);' : B ? `{ vec3 T2 = abs(cN.y) > .7 ? vec3(1., 0., 0.) : normalize(cross(vec3(0., 1., 0.), cN)); vec3 Bt = cross(cN, T2); vec2 d = (bx.xy * 2. - 1.) * (1. - cPud) * (lay == ${L.asphalt} ? .3 : lay == ${L.cobble} ? .7 : 1.) * mix(1., .25, cGlass) * (1. - clamp(length(fwidth(vU)) * 9. - .15, 0., .85));
        ${hi ? 'if (cGlass > .5) d += (hh(floor(vU * 2.) + floor(vL.y + .5)) - .5) * vec2(.018, .012) * (1. - cShine);' : ''}
        normal = normalize((viewMatrix * vec4(normalize(cN + T2 * d.x + Bt * d.y), 0.)).xyz); }` : ''}`)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += cEm;')
      .replace('#include <aomap_fragment>', `{
        float outd = step(.99, vE.x);
        float ao = outd > .5 ? 1. - .78 * clamp(cMap.g * 1.15, 0., 1.) * (1. - smoothstep(0., 9., vWP.y)) * (vWP.y < -.4 ? .55 : 1.) : vE.x;
        #ifdef USE_INSTANCING
          ao = max(ao, .62);
        #endif
        reflectedLight.indirectDiffuse *= ao * cAO; reflectedLight.indirectSpecular *= mix(ao, ao * ao, .5) * cAO;
        if (cGlass > .3) { reflectedLight.indirectSpecular *= mix(.30, 1.1, cRef); reflectedLight.directSpecular = min(reflectedLight.directSpecular, vec3(.7)); }
        float w = smoothstep(uFocus.z * .78, uFocus.z * .96, distance(vWP, vec3(uFocus.x, uFocus.w, uFocus.y)));
        float sh = outd > .5 ? (cMap.r < .06 ? 1. : smoothstep(-.35, .5, max(vWP.y, 0.) + max(cN.y, 0.) * .25 - cMap.r)) : smoothstep(.25, .6, vE.x);
        float k = outd > .5 ? mix(1., sh, w) : sh;
        reflectedLight.directDiffuse *= k; reflectedLight.directSpecular *= k;
      }`)
      .replace('#include <fog_fragment>', FOG);
    if (foliage) s.fragmentShader = '#define FOLI\n' + s.fragmentShader;
  };
  m.customProgramCacheKey = () => 'city' + [quality, decal, foliage, glass].join();
  return m;
}

export function makeSky(sunDir, low) {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, uniforms: { sun: { value: sunDir }, disc: { value: 1 } },
    vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `varying vec3 d; uniform vec3 sun; uniform float disc;
    float h(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
    float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
    float fb(vec2 p){ float a = .5, s = 0.; for (int i = 0; i < 6; i++) { s += a * n(p); p = p * 2.03 + vec2(3.1, 1.7); a *= .5; } return s; }
    void main(){ vec3 r = normalize(d); float y = r.y, s = max(dot(r, sun), 0.), az = max(dot(normalize(r.xz + 1e-5), normalize(sun.xz)), 0.);
      vec3 top = vec3(.07, .17, .36), mid = vec3(.30, .43, .57), hor = mix(vec3(.62, .52, .48), vec3(1.5, .72, .30), az * az);
      vec3 c = mix(mid, top, smoothstep(.12, .75, y)); c = mix(hor, c, smoothstep(-.02, .30 + .1 * az, y));
      c += vec3(1.3, .55, .16) * pow(s, 6.) * .45 + vec3(1.6, .8, .3) * pow(s, 60.) * .9;
      if (y > .01) { vec2 q = r.xz / (y + .16); float k = fb(q * vec2(1.1, 2.1) + 4.); float cl = smoothstep(.50, .74, k) * smoothstep(.02, .16, y); float e = fb(q * vec2(1.1, 2.1) + 4. + sun.xz * .16);
        vec3 cc = mix(vec3(.38, .36, .42), vec3(1.7, .95, .55), clamp((k - e) * 3.2 + .42 + .35 * az, 0., 1.)); c = mix(c, cc, cl * .82); }
      c = mix(c, vec3(.10, .092, .088) + vec3(.16, .08, .03) * az, smoothstep(.0, -.10, y));
      if (disc > .5) c = mix(c, mix(vec3(.60, .56, .55), vec3(1.05, .60, .32), pow(s, 5.)), smoothstep(.015, -.03, y));
      c += disc * (vec3(60., 34., 15.) * smoothstep(.99970, .99992, s) + vec3(2.2, 1.2, .5) * pow(s, 900.));
      gl_FragColor = vec4(c, 1.); }`,
  });
  return new THREE.Mesh(new THREE.SphereGeometry(10, 32, 24), mat);
}
