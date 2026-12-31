// Everything solid and static on the speedway: racing surface, walls, jump ramps, pits, garage, infield, stands, navigation.
import { L } from './city-tex.js?v=myaveyj1';
import { Builder, freeBuf } from './city-gfx.js?v=myaveyj1';
import { kit, LampEnv, decompose } from './city-kit.js?v=myaveyj1';
import * as T from './track-geom.js?v=myaveyj1';

const { R, LS, LAP, UI, UW, S_T1, S_BACK, S_T3, onTrack, frame, rise, headingYaw } = T, PI = Math.PI;
const lin = (v) => { v /= 255; return Math.round(255 * (v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)); };
export const col3 = (h, k = 1) => [lin(h >> 16 & 255), lin(h >> 8 & 255), lin(h & 255)].map((v) => Math.min(255, v * k));

export class TrackBuilder extends Builder { // larger chunks than the city: fewer draw calls on open ground
  buf(x, z) { if (this.force) return this.force; const k = Math.floor((x + 400) / 200) * 1000 + Math.floor((z + 300) / 150); let b = this.chunks.get(k); if (!b) this.chunks.set(k, b = freeBuf()); return b; }
}

export class Mesh3 { // indexed triangles for one physics mesh
  constructor() { this.v = []; this.i = []; }
  quad(a, b, c, d) { const k = this.v.length / 3; this.v.push(...a, ...b, ...c, ...d); this.i.push(k, k + 1, k + 2, k, k + 2, k + 3); }
  desc(RAPIER) { return RAPIER.ColliderDesc.trimesh(new Float32Array(this.v), new Uint32Array(this.i), RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES); }
}

// Smooth grid surface. P(a,b) -> point; rows as, columns bs; written in pieces so each lands in its own chunk.
function sheet(B, as, bs, P, o) {
  const { lay, uv, tint, phys, flip = false, vis = true, seg = 14 } = o, V = as.map((a) => bs.map((b) => P(a, b)));
  const nrm = (a, b) => { const e = .05, p = P(a - e, b), q = P(a + e, b), r = P(a, b - e), s = P(a, b + e), x = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], y = [s[0] - r[0], s[1] - r[1], s[2] - r[2]]; let n = [y[1] * x[2] - y[2] * x[1], y[2] * x[0] - y[0] * x[2], y[0] * x[1] - y[1] * x[0]]; const l = Math.hypot(...n) * (flip ? -1 : 1) || 1; return n.map((v) => v / l); };
  const W = bs.length;
  if (phys) for (let i = 0; i + 1 < as.length; i++) for (let j = 0; j + 1 < W; j++) flip ? phys.quad(V[i][j], V[i + 1][j], V[i + 1][j + 1], V[i][j + 1]) : phys.quad(V[i][j], V[i][j + 1], V[i + 1][j + 1], V[i + 1][j]);
  if (!vis) return;
  for (let i0 = 0; i0 + 1 < as.length; i0 += seg) {
    const i1 = Math.min(as.length - 1, i0 + seg), m = V[(i0 + i1) >> 1][W >> 1], b = B.buf(m[0], m[2]); b.room((i1 - i0 + 1) * W, (i1 - i0) * (W - 1) * 6); const k0 = b.n;
    for (let i = i0; i <= i1; i++) for (let j = 0; j < W; j++) { const p = V[i][j], n = nrm(as[i], bs[j]), q = uv(as[i], bs[j]), e = o.env ? o.env.at(...p, ...n) : [o.sky ?? 1, 0]; b.vert(p[0], p[1], p[2], q[0], q[1], n[0], n[1], n[2], tint(as[i], bs[j]), lay, 0, Math.min(255, e[0] * 255), Math.min(255, e[1] * 128)); }
    for (let i = 0; i < i1 - i0; i++) for (let j = 0; j + 1 < W; j++) { const a = k0 + i * W + j, c = a + W; if (flip) { b.tri(a, c, c + 1); b.tri(a, c + 1, a + 1); } else { b.tri(a, a + 1, c + 1); b.tri(a, c + 1, c); } }
  }
}
const range = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => a + (b - a) * i / n);

export class Flat { // plain textured quads (boards, fence, crowd rows)
  constructor() { this.p = []; this.n = []; this.u = []; this.i = []; }
  quad(a, b, c, d, uv) { // corners anticlockwise from the front, uv [u0,v0,u1,v1]
    const x = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], y = [d[0] - a[0], d[1] - a[1], d[2] - a[2]], n = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]], l = Math.hypot(...n) || 1, k = this.p.length / 3;
    this.p.push(...a, ...b, ...c, ...d); for (let q = 0; q < 4; q++) this.n.push(n[0] / l, n[1] / l, n[2] / l); this.u.push(uv[0], uv[1], uv[2], uv[1], uv[2], uv[3], uv[0], uv[3]); this.i.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
}

export function layout({ B, Rd, Tk, D, R: rnd, data, atlas }) {
  const K = kit(B, D, rnd, data), low = B.lvl === 0, phys = { track: new Mesh3(), wall: new Mesh3(), tunnel: new Mesh3() };
  const boards = data.boards = new Flat(), fence = data.fence = new Flat(), crowd = data.crowd = new Flat(); data.seats = [];
  const WHITE = 0xe4dfd2, YEL = 0xf0b429, CONC = 0xcfc9bd, STEEL = 0x4a5052;
  const at = atlas.uv;                                                         // name -> [u0,v0,u1,v1]
  // on-track point helpers for decals
  const P = (s, u, up = .02) => onTrack(s, u, up);

  // ---- racing surface ------------------------------------------------------------------------------
  const ST = []; for (const [a, b, n] of [[0, S_T1, 100], [S_T1, S_BACK, 126], [S_BACK, S_T3, 100], [S_T3, LAP, 126]]) for (let i = 0; i < n; i++) ST.push(a + (b - a) * i / n); ST.push(LAP);
  const hash = (a, b) => { const v = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return v - Math.floor(v); };
  const surf = (s, u) => onTrack(s, u);
  sheet(Tk, ST, [-20, -18.5, -17, -15.5, -14, -13], surf, { lay: L.concrete, sky: .984, uv: (s, u) => [s / 5, u / 5], tint: (s, u) => col3(0xa3a096, .82 + .1 * hash(Math.round(s / 24), 3)) });
  const groove = (s, u) => { let k = 1; for (const [c, w, d] of [[-7.6, 2.6, .42], [-1.2, 2.2, .28], [6.4, 2.2, .24]]) k -= d * Math.exp(-(((u - c) / w) ** 2)); return k * (.94 + .12 * hash(Math.round(s / 34), u > 0 ? 1 : 2)); };
  const cols = low ? [-13, -11.4, -9.8, -8.2, -6.4, -4.4, -2.4, -.4, 1.8, 4.2, 6.6, 9, 11.4, 13.5] : range(-13, 13.5, 22);
  sheet(Tk, ST, cols, surf, { lay: L.asphalt, sky: .984, uv: (s, u) => [s / 6, u / 6], tint: (s, u) => col3(0xbfc1c0, groove(s, u)) });
  sheet(null, ST, [-20, -18.5, -17, -15.5, -14, -13, -12, -11, -10, -4, 4, 13.5, 14.2], surf, { phys: phys.track, vis: false });
  // painted lines: double yellow at the apron, white by the wall, dashes, start line, grid
  const ribbon = (s0, s1, u, w, t, ds = 4) => { const n = Math.max(1, Math.ceil((s1 - s0) / ds)); for (let i = 0; i < n; i++) { const a = s0 + (s1 - s0) * i / n, b = s0 + (s1 - s0) * (i + 1) / n; D.poly([P(a, u - w / 2), P(a, u + w / 2), P(b, u + w / 2), P(b, u - w / 2)], [[0, 0], [1, 0], [1, 1], [0, 1]], L.paint, { t }); } };
  ribbon(0, LAP, -12.95, .22, YEL, low ? 5 : 4); ribbon(0, LAP, -12.45, .22, YEL, low ? 5 : 4); ribbon(0, LAP, 12.2, .25, WHITE, low ? 5 : 4);
  for (let s = 0; s < LAP; s += 14) ribbon(s, s + 4, -3.8, .16, WHITE), ribbon(s + 7, s + 11, 4.2, .16, WHITE);
  const quadST = (s0, s1, u0, u1, t) => D.poly([P(s0, u0), P(s0, u1), P(s1, u1), P(s1, u0)], [[0, 0], [1, 0], [1, 1], [0, 1]], L.paint, { t });
  for (let j = 0; j < 26; j++) for (let i = 0; i < 3; i++) quadST(200 + i, 201 + i, -13 + j, -12 + j, (i + j) % 2 ? 0xf0ece0 : 0x1d1e20);

  // ---- outer wall, catch fence, embankment -----------------------------------------------------------
  const WT = 1.15, wallP = (s, h) => onTrack(s, UW, h), S2 = ST.filter((_, i) => i % 2 === 0 || i === ST.length - 1), WS = low ? S2 : ST;
  sheet(B, WS, [-.3, 0, .32, WT], wallP, { lay: L.concrete, uv: (s, h) => [s / 5, h / 5 + .3], tint: (s, h) => col3(h < .2 ? 0x8a857a : 0xe6e0d2) });
  sheet(B, WS, [0, .55], (s, b) => { const p = onTrack(s, UW, WT), f = frame(s); return [p[0] + f.ox * b, p[1], p[2] + f.oz * b]; }, { lay: L.paint, uv: (s, b) => [s / 3, b], tint: () => col3(YEL) });
  sheet(B, S2, [-3, WT], (s, h) => { const p = wallP(s, h), f = frame(s); return [p[0] + f.ox * .55, p[1], p[2] + f.oz * .55]; }, { lay: L.concrete, flip: true, uv: (s, h) => [s / 5, h / 5], tint: () => col3(0xb9b3a6) });
  sheet(null, ST, [-2, 17], wallP, { phys: phys.wall, vis: false });             // what the cars actually hit
  const yardS = (s) => { const f = frame(s); return f.z < 0 && Math.abs(f.x) < T.YARD.x + 4 && s > S_BACK && s < S_T3; };
  { // grass bank behind the wall; a retaining wall along the overflow car park instead
    const bankP = (s, b) => { const f = frame(s), h = rise(s, UW), d = UW + .55 + b * (h * 1.7 + .5); return [f.x + f.ox * d, h * (1 - b) - .02, f.z + f.oz * d]; }, x = T.YARD.x + 4;
    for (const [a, b] of [[0, S_BACK + LS - x], [S_BACK + LS + x, LAP]]) sheet(B, range(a, b, Math.round((b - a) / 9)), [0, .5, 1], bankP, { lay: L.grass, uv: (s, b) => [s / 5, b * 3], tint: () => col3(0xffffff) });
    B.box(-x, -.2, -155.4, x, 4, -154.05, { L: L.concrete, t: 0xb4aea2, skip: 'sb' });
  }
  const FH = 4.6, lean = 1.1; // chain link on posts that lean in over the track
  const fp = (s, h) => { const p = wallP(s, h), f = frame(s), k = h > 3.6 ? (h - 3.6) / (FH - 3.6) * lean : 0; return [p[0] + f.ox * (.3 - k), p[1], p[2] + f.oz * (.3 - k)]; };
  for (let i = 0; i + 1 < WS.length; i++) { const a = WS[i], b = WS[i + 1]; fence.quad(fp(b, WT), fp(a, WT), fp(a, 3.6), fp(b, 3.6), [b / 2, 0, a / 2, 1.2]); fence.quad(fp(b, 3.6), fp(a, 3.6), fp(a, FH), fp(b, FH), [b / 2, 1.2, a / 2, 1.9]); }
  const nPost = Math.round(LAP / (low ? 11 : 7)); for (let i = 0; i < nPost; i++) { const s = i * LAP / nPost; B.beam(fp(s, WT - .1), fp(s, 3.6), .1, .1, { L: L.metal, t: STEEL }); B.beam(fp(s, 3.6), fp(s, FH), .08, .08, { L: L.metal, t: STEEL }); }
  for (const h of low ? [3.6] : [2.4, 3.6, FH]) for (let i = 0; i + 1 < S2.length; i++) B.beam(fp(S2[i], h), fp(S2[i + 1], h), .05, .05, { L: L.metal, t: 0x6b7072 });
  // sponsor boards painted along the wall
  { let n = 0; const seg = 8.6; for (let s = 6; s + seg < LAP - 4; s += seg + .5) { const k = Math.floor(s / 62); if (k % 4 === 3) continue; const uv = at['ad' + ((k * 3 + (n++ & 1)) % 8)], m = s + seg / 2, bp = (q, h) => { const p = onTrack(q, UW - .03, h); return p; };
    const u = (uv[0] + uv[2]) / 2; boards.quad(bp(m, .2), bp(s, .2), bp(s, 1.06), bp(m, 1.06), [u, uv[1], uv[2], uv[3]].map((v, i) => i === 0 ? u : v)); boards.quad(bp(s + seg, .2), bp(m, .2), bp(m, 1.06), bp(s + seg, 1.06), [uv[0], uv[1], u, uv[3]]); } }

  // ---- ground ---------------------------------------------------------------------------------------
  const holes = T.TUN.xs.map((x) => [x - T.TUN.hw, T.TUN.z3, x + T.TUN.hw, T.TUN.z0]);
  for (const r of decompose([-T.HALF, -246, T.HALF, 176], holes)) B.colBox(r[0], -1.2, r[1], r[2], 0, r[3], false);
  const grass = (x0, z0, x1, z1, t) => B.quad([x0, 0, z1], [x1, 0, z1], [x1, 0, z0], [x0, 0, z0], L.grass, [x0 / 5, -z1 / 5, x1 / 5, -z0 / 5], { t });
  for (let x = -320, i = 0; x < 320; x += 20, i++) for (const r of decompose([x, -120, x + 20, 120], holes)) grass(r[0], r[1], r[2], r[3], i % 2 ? 0xffffff : 0xe2e4cf);   // mown stripes
  for (const [a, b, c, d] of [[-T.HALF, 153, T.HALF, 200], [-T.HALF, -200, -124, -153], [124, -200, T.HALF, -153], [-T.HALF, -153, -320, 153], [320, -153, T.HALF, 153]]) grass(a, b, c, d, 0xffffff);
  for (const x of [-320, 200]) for (const z of [-153, 119]) B.quad([x, -.06, z + 34], [x + 120, -.06, z + 34], [x + 120, -.06, z], [x, -.06, z], L.grass, [x / 5, -(z + 34) / 5, (x + 120) / 5, -z / 5]);
  { const F = data.far; const q = (x0, z0, x1, z1) => { F.room(4, 6); const k = F.n; for (const [x, z] of [[x0, z1], [x1, z1], [x1, z0], [x0, z0]]) F.vert(x, -.05, z, x / 9, -z / 9, 0, 1, 0, col3(0xf2ecd8), L.grass, 0, 255, 0); F.tri(k, k + 1, k + 2); F.tri(k, k + 2, k + 3); };
    q(-900, -900, 900, -240); q(-900, 200, 900, 900); q(-900, -240, -T.HALF, 200); q(T.HALF, -240, 900, 200); q(-T.HALF, -240, -122, -200); q(122, -240, T.HALF, -200);
    const N = 72, ring = (r0, r1, h, w, t, ph) => { F.room((N + 1) * 3, N * 12); const k = F.n; for (let i = 0; i <= N; i++) { const a = i / N * 2 * PI, hh = h * (.55 + .45 * Math.sin(a * w + ph) * Math.sin(a * (w * 2 + 1) + ph * 2)); [[r0, -1], [(r0 + r1) / 2, hh], [r1 + 30, hh * .7]].forEach(([d, y]) => { const c = Math.cos(a), s = Math.sin(a); F.vert(c * d * 1.12, y, s * d, a * 60, d / 9, -c * .5, .85, -s * .5, col3(t), L.grass, 0, 255, 0); }); } for (let i = 0; i < N; i++) for (let j = 0; j < 2; j++) { const a = k + i * 3 + j; F.tri(a, a + 4, a + 1); F.tri(a, a + 3, a + 4); } };
    ring(400, 560, 26, 3, 0xb9b98c, .7); ring(560, 740, 58, 2, 0x8f9a86, 2.1); }
  for (const [x, z, r, h] of T.HILLS) { const ph = phys['hill' + x] = new Mesh3(), n = 18; sheet(B, range(-r, r, n), range(-r, r, n), (a, b) => [x + a, .015 + h * (() => { const d = Math.hypot(a, b) / r; return d < 1 ? .5 + .5 * Math.cos(PI * d) : 0; })(), z + b], { lay: L.grass, phys: ph, uv: (a, b) => [(x + a) / 5, -(z + b) / 5], tint: () => col3(0xf4f0dc), seg: 99 }); }

  // ---- jump ramps -----------------------------------------------------------------------------------
  const wallQ = (ph, a, b, c, d, lay, t) => { const l = Math.hypot(b[0] - a[0], b[2] - a[2]) / 4, y = Math.max(d[1], c[1]); B.poly([a, b, c, d], [[0, a[1] / 4], [l, b[1] / 4], [l, c[1] / 4], [0, d[1] / 4]], lay, { t }); ph.quad(a, b, c, d); return y; };
  // steelwork under an open deck: main girders, purlins, wind bracing, a striped lip and warm work lamps. S(t,l) = point on the soffit
  const under = (S, a, b, hw, leg0, legStep) => {
    const st = { L: L.metal, t: 0x8b948f }, dn = (p, d) => [p[0], p[1] - d, p[2]], n = Math.max(3, Math.round((b - a) / (low ? 4.2 : 2.8))), T1 = (i) => a + .25 + (b - a - .5) * i / n, G = [-hw + .8, 0, hw - .8];
    for (let i = 0; i < n; i++) for (const l of G) B.beam(dn(S(T1(i), l), .24), dn(S(T1(i + 1), l), .24), .3, .48, { ...st, ends: i === 0 || i === n - 1 });
    for (let i = 0; i <= n; i++) B.beam(dn(S(T1(i), -hw + .1), .12), dn(S(T1(i), hw - .1), .12), .16, .24, { ...st, t: 0xa09a86, ends: 1 });
    for (let i = 0; i + 1 <= n; i++) for (const [p, q] of [[0, 1], [1, 2]]) { const f = i % 2 ? 1 : 0; B.beam(dn(S(T1(i), G[f ? p : q]), .3), dn(S(T1(i + 1), G[f ? q : p]), .3), .09, .09, { ...st, t: 0x767d79 }); if (!low) B.beam(dn(S(T1(i), G[f ? q : p]), .36), dn(S(T1(i + 1), G[f ? p : q]), .36), .09, .09, { ...st, t: 0x767d79 }); }
    if (legStep < 50) for (let t = leg0; t < b - .5; t += legStep) { const y = S(t, 0)[1]; for (const s of [-1, 1]) if (y > 2.6) B.beam([S(t, s * (hw - .8))[0], y * .55, S(t, s * (hw - .8))[2]], dn(S(t, s * (hw - 3.6)), .4), .2, .2, st); }
    const m = 12; for (let i = 0; i < m; i++) { const l0 = -hw + 2 * hw * i / m, l1 = -hw + 2 * hw * (i + 1) / m, p = (t, l) => dn(S(t, l), .015); B.poly([p(b - 1, l1), p(b - 1, l0), p(b, l0), p(b, l1)], [[0, 0], [1, 0], [1, 1], [0, 1]], L.paint, { t: i % 2 ? 0x26292b : YEL }); }
    for (const l of [-hw * .45, hw * .45]) for (const t of [a + (b - a) * .35, a + (b - a) * .75]) { const p = dn(S(t, l), .3); B.box(p[0] - .5, p[1] - .16, p[2] - .16, p[0] + .5, p[1], p[2] + .16, { L: L.lamp, t: 0xffcf96, lamp: 1.4, solid: false, skip: '' }); data.lamps.push([p[0], p[2], 9, .55]); }
  };
  for (const r of T.RUNWAYS) {
    const n = Math.round(r.len / 2.2), ts = range(0, r.len, n), hw = r.w / 2, Q = (t, l, y) => [r.x + r.dx * t - r.dz * l, y, r.z + r.dz * t + r.dx * l], top = (t) => Math.max(.012, r.h(t)), ph = phys['ramp' + T.RUNWAYS.indexOf(r)] = new Mesh3(), side = (...a) => wallQ(ph, ...a);
    const si = ts.reduce((k, t, i) => Math.abs(t - r.solid) < Math.abs(ts[k] - r.solid) ? i : k, 0); ts[si] = r.solid;
    sheet(B, ts, [-hw, 0, hw], (t, l) => Q(t, l, top(t)), { lay: L.asphalt, phys: ph, uv: (t, l) => [t / 6, l / 6], tint: (t, l) => col3(0xb2b2b0), seg: 99 });
    for (let i = 0; i + 1 < ts.length; i++) { const a = ts[i], b = ts[i + 1], s = i >= si, A = s ? r.h(a) - .8 : 0, C = s ? r.h(b) - .8 : 0, lay = s ? L.metal : L.concrete, t = s ? 0x8a8d8c : 0xc4bdb0;
      side(Q(a, hw, A), Q(b, hw, C), Q(b, hw, top(b)), Q(a, hw, top(a)), lay, t); side(Q(b, -hw, C), Q(a, -hw, A), Q(a, -hw, top(a)), Q(b, -hw, top(b)), lay, t);
      if (!s) ph.quad(Q(a, hw, 0), Q(a, -hw, 0), Q(b, -hw, 0), Q(b, hw, 0));
      if (s) { const q = [Q(a, hw, A), Q(a, -hw, A), Q(b, -hw, C), Q(b, hw, C)]; B.poly(q, q.map((p) => [p[0] / 5, p[2] / 5]), L.corr, { t: 0xb4b2a8 }); ph.quad(...q); } }
    under((t, l) => Q(t, l, r.h(t) - .8), r.solid, r.len, hw, r.solid + (r.len - r.solid) * .5, (r.len - r.solid) * .42);
    side(Q(r.solid, hw, 0), Q(r.solid, -hw, 0), Q(r.solid, -hw, r.h(r.solid) - .8), Q(r.solid, hw, r.h(r.solid) - .8), L.concrete, 0xb4ada0);
    ph.quad(Q(0, -hw, 0), Q(0, hw, 0), Q(0, hw, .012), Q(0, -hw, .012));
    side(Q(r.len, hw, r.hMax - .8), Q(r.len, -hw, r.hMax - .8), Q(r.len, -hw, r.hMax), Q(r.len, hw, r.hMax), L.paint, YEL);
    // legs, cross ties and edge stripes
    for (let t = r.solid + (r.len - r.solid) * .5; t < r.len; t += (r.len - r.solid) * .42) for (const l of [-hw + .8, hw - .8]) { const p = Q(t, l, 0); B.push(p[0], 0, p[2], headingYaw(r.dx, r.dz)); B.box(-.35, 0, -.35, .35, r.h(t) - .7, .35, { L: L.concrete, t: 0xaaa498 }); B.pop(); }
    const E = (t, l) => Q(t, l, r.h(t) + .025), dq = (a, b, l0, l1, c) => D.poly([E(a, l0), E(a, l1), E(b, l1), E(b, l0)], [[0, 0], [1, 0], [1, 1], [0, 1]], L.paint, { t: c });
    for (let i = 0; i + 1 < ts.length; i++) for (const l of [-hw + .1, hw - .5]) dq(ts[i], ts[i + 1], l, l + .4, i % 2 ? YEL : 0x232425);
    for (let k = 0; k < 4; k++) { const t = r.len * (.3 + k * .16), w = 2.4, h = 1.5; for (const sg of [-1, 1]) { const a = E(t, 0), b = E(t - h * 1.4, sg * w), c = E(t - h * 1.4 - 1.1, sg * w), d = E(t - 1.1, 0); D.poly(sg > 0 ? [d, c, b, a] : [a, b, c, d], [[0, 0], [1, 0], [1, 1], [0, 1]], L.paint, { t: YEL }); } }   // chevrons point at the lip
  }
  { // table in the middle of the big leap: deck on legs, sloped ends
    const DX = T.BIG.dx, DZ = T.BIG.dz, hw = T.TABLE.w / 2, Q = (t, l, y) => [DX * t - DZ * l, y, DZ * t + DX * l], TT = T.TABLE, e = TT.d + TT.run, ph = phys.table = new Mesh3(), side = (...a) => wallQ(ph, ...a);
    for (const sg of [-1, 1]) { const ts = range(TT.d, e, 8); sheet(B, ts, [-hw, 0, hw], (t, l) => Q(sg * t, sg * l, Math.max(.012, T.tableH(t))), { lay: L.asphalt, phys: ph, uv: (t, l) => [t / 6, l / 6], tint: () => col3(0xb2b2b0), seg: 99 });
      for (let i = 0; i + 1 < ts.length; i++) { const a = ts[i], b = ts[i + 1], f = (t, l, y) => Q(sg * t, sg * l, y); const tp = (t) => Math.max(.012, T.tableH(t)); side(f(a, hw, 0), f(b, hw, 0), f(b, hw, tp(b)), f(a, hw, tp(a)), L.concrete, 0xc4bdb0); side(f(b, -hw, 0), f(a, -hw, 0), f(a, -hw, tp(a)), f(b, -hw, tp(b)), L.concrete, 0xc4bdb0); ph.quad(f(a, hw, 0), f(a, -hw, 0), f(b, -hw, 0), f(b, hw, 0)); }
      side(Q(sg * TT.d, -sg * hw, 0), Q(sg * TT.d, sg * hw, 0), Q(sg * TT.d, sg * hw, TT.h - TT.th), Q(sg * TT.d, -sg * hw, TT.h - TT.th), L.concrete, 0xb4ada0); }
    const top = [Q(-TT.d, -hw, TT.h), Q(-TT.d, hw, TT.h), Q(TT.d, hw, TT.h), Q(TT.d, -hw, TT.h)], bot = [Q(-TT.d, hw, TT.h - TT.th), Q(-TT.d, -hw, TT.h - TT.th), Q(TT.d, -hw, TT.h - TT.th), Q(TT.d, hw, TT.h - TT.th)], uv = (q) => q.map((p) => [p[0] / 6, -p[2] / 6]);
    B.poly(top, uv(top), L.asphalt, { t: 0xb2b2b0 }); ph.quad(...top); B.poly(bot, uv(bot), L.corr, { t: 0xb4b2a8 }); ph.quad(...bot); under((t, l) => Q(t, l, TT.h - TT.th), -TT.d, TT.d, hw, 0, 99);
    side(Q(-TT.d, hw, TT.h - TT.th), Q(TT.d, hw, TT.h - TT.th), Q(TT.d, hw, TT.h), Q(-TT.d, hw, TT.h), L.paint, YEL); side(Q(TT.d, -hw, TT.h - TT.th), Q(-TT.d, -hw, TT.h - TT.th), Q(-TT.d, -hw, TT.h), Q(TT.d, -hw, TT.h), L.paint, YEL);
    B.tops.push(top);
  }
  for (const r of T.RUNWAYS) { const hw = r.w / 2, Q = (t, l) => [r.x + r.dx * t - r.dz * l, r.h(t), r.z + r.dz * t + r.dx * l]; for (let i = 0; i < 6; i++) { const a = r.len * i / 6, b = r.len * (i + 1) / 6; B.tops.push([Q(a, -hw), Q(a, hw), Q(b, hw), Q(b, -hw)]); } }
  for (const k of T.KICKERS) { // humps on the racing surface
    const ph = phys['kick' + k.s] = new Mesh3(), e = k.w / 2 + T.KSIDE, H = (a, b) => onTrack(k.s + a, k.u + b, T.kickH(k, a, b) + .012); sheet(B, [0, 2.5, 5, 7, 9, 11, k.len * .9, k.len, ...range(k.len, k.len + k.back, 5).slice(1)], [-e, -k.w / 2, 0, k.w / 2, e], H, { lay: L.wood, phys: ph, uv: (a, b) => [b / 2, a / 2], tint: (a, b) => a > k.len - .1 && a < k.len + .1 ? col3(YEL) : col3(0xb8ac98), seg: 99 });
    for (let i = 0; i < 3; i++) for (const sg of [-1, 1]) { const a = 5 + i * 3.4, q = [[a + 1.6, 0], [a, sg * 2], [a - .8, sg * 2], [a + .8, 0]].map(([x, y]) => { const p = H(x, y); p[1] += .03; return p; }); D.poly(sg > 0 ? q.reverse() : q, [[0, 0], [1, 0], [1, 1], [0, 1]], L.paint, { t: YEL }); }
  }

  // ---- infield roads --------------------------------------------------------------------------------
  const ROADT = 0xb4b3af, rq = (pts, lay = L.asphalt, t = ROADT) => Rd.poly(pts, pts.map((p) => [p[0] / 6, -p[2] / 6]), lay, { t });
  for (let t = -200; t < 200; t += 20) { const h = T.BIG.w / 2 + 1, q = (a, l) => [T.BIG.dx * a - T.BIG.dz * l, .02, T.BIG.dz * a + T.BIG.dx * l]; rq([q(t, -h), q(t, h), q(t + 20, h), q(t + 20, -h)]); }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const C = T.CUT, cx = sx * (C.x - C.R), cz = sz * 58, h = C.w / 2 + .5, a0 = range(0, PI / 2, 14); for (let i = 0; i < 14; i++) { const q = (a, r) => [cx + sx * Math.sin(a) * r, .02, cz + sz * Math.cos(a) * r], v = [q(a0[i], C.R - h), q(a0[i], C.R + h), q(a0[i + 1], C.R + h), q(a0[i + 1], C.R - h)]; rq(sx * sz > 0 ? v : v.reverse()); } }
  for (const sx of [-1, 1]) { const x = sx * T.CUT.x, h = T.CUT.w / 2 + .5; for (let z = -58; z < 58; z += 29) rq([[x - h, .02, z + 29], [x + h, .02, z + 29], [x + h, .02, z], [x - h, .02, z]]); }
  const pad = (x0, z0, x1, z1, lay, t) => rq([[x0, .02, z1], [x1, .02, z1], [x1, .02, z0], [x0, .02, z0]], lay, t);
  for (const r of decompose([-108, -80, -24, -22], [])) pad(...r, L.gravel, 0xc6c4b8); pad(24, 22, 78, 76, L.gravel, 0xc6c4b8); pad(134, 2, 204, 66, L.gravel, 0xc4c1b2); pad(-204, -66, -134, -2, L.gravel, 0xc4c1b2); pad(-46, -118, 46, -66, L.asphalt, 0xcac4ba);
  for (let x = -160; x < 160; x += 40) pad(x, 101, x + 40, 120, L.asphalt, 0xb0aeaa); pad(-57, 97, 57, 101, L.concrete, 0xb4b0a6);

  // ---- tunnels under the back straight -----------------------------------------------------------------
  const TU = T.TUN; for (const cx of TU.xs) {
    const lamps = []; for (let z = TU.z1 - 4; z > TU.z2; z -= 8) lamps.push([cx, -1.2, z, 12, 2.6]);
    const env = new LampEnv(lamps, (x, y, z) => { const d = z > TU.z1 ? 0 : z < TU.z2 ? 0 : Math.min(TU.z1 - z, z - TU.z2); return d <= 0 ? .985 : .1 + .8 * Math.exp(-d / 5); }, 3);
    for (const [a, b] of [[TU.z0, TU.z1], [TU.z1, TU.z2], [TU.z2, TU.z3]]) sheet(B, range(a, b, 14), [-TU.hw, 0, TU.hw], (z, x) => [cx + x, T.tunnelY(z), z], { lay: L.concrete, phys: phys.tunnel, uv: (z, x) => [z / 6, x / 6], tint: () => col3(0xa8a49a), env, seg: 99 });
    for (const s of [-1, 1]) { const x = cx + s * TU.hw, x0 = Math.min(x, x + s * .6), x1 = Math.max(x, x + s * .6), f = s < 0 ? 'e' : 'w';
      for (const [a, b, top] of [[TU.z1, TU.z0 + .5, .95], [TU.z2, TU.z1, -.02], [TU.z3 - .5, TU.z2, .95]]) for (let z = a; z < b - .1; z += (b - a) / 3) B.box(x0, -6.2, z, x1, top, z + (b - a) / 3, { L: L.concrete, t: 0xc6c0b4, env, f: { [f]: { L: L.tile, t: 0xd8d0bd }, t: { L: L.paint, t: 0xd9d3c6, env: null } }, skip: top < 0 ? 'nstb' : 'b' });
    }
    B.box(cx - TU.hw - .6, -.85, TU.z2, cx + TU.hw + .6, -.01, TU.z1, { L: L.concrete, t: 0xb4aea2, env, skip: '', f: { t: { L: L.concrete, t: 0x9b968c, env: null } } });
    for (const z of [TU.z1, TU.z2]) { const o = z === TU.z1 ? 1 : -1; B.box(cx - TU.hw - .6, -.9, Math.min(z, z + o * .4), cx + TU.hw + .6, .9, Math.max(z, z + o * .4), { L: L.concrete, t: 0xd6cfc0, skip: '' }); const q = (x, y) => [x, y, z + o * .42], w = 3.6; o > 0 ? boards.quad(q(cx - w, -.8), q(cx + w, -.8), q(cx + w, .1), q(cx - w, .1), at.low) : boards.quad(q(cx + w, -.8), q(cx - w, -.8), q(cx - w, .1), q(cx + w, .1), at.low); }
    for (const l of lamps) K.lampBox(cx, -.86, l[2], .4, 2.2, 1.4);
  }

  // ---- overflow car park outside ------------------------------------------------------------------------
  const Y = T.YARD; for (const r of decompose([-Y.x, Y.z1, Y.x, Y.z0], holes)) { B.quad([r[0], 0, r[3]], [r[2], 0, r[3]], [r[2], 0, r[1]], [r[0], 0, r[1]], L.asphalt, [r[0] / 6, -r[3] / 6, r[2] / 6, -r[1] / 6], { t: 0xbdb7ad }); }
  for (const [a, b, c, d] of [[-Y.x - .5, Y.z1 - .5, Y.x + .5, Y.z1], [-Y.x - .5, Y.z1, -Y.x, Y.z0], [Y.x, Y.z1, Y.x + .5, Y.z0]]) { const lg = c - a > d - b, n = Math.ceil((lg ? c - a : d - b) / 30); for (let i = 0; i < n; i++) lg ? B.box(a + (c - a) * i / n, 0, b, a + (c - a) * (i + 1) / n, 3, d, { L: L.hoard, t: 0x8d9684 }) : B.box(a, 0, b + (d - b) * i / n, c, 3, b + (d - b) * (i + 1) / n, { L: L.hoard, t: 0x8d9684 }); B.colBox(a - 1, 0, b - 1, c + 1, 16, d + 1, false); }
  for (let i = 0; i < 17; i++) for (const [z0, z1] of [[-222, -216.5], [-210, -204.5]]) { const x = -112 + i * 4; if (x < 100) K.mark(x, z0, x + .12, z1), K.mark(-x, z0, -x + .12, z1); }
  K.bus(-104, -168, 0, 0xb5ab90); K.bus(-98, -168, 0, 0xa7a99b); K.van(-28, -222, PI, 0xb0a992); K.van(-20, -222, PI, 0xc9c3b2); K.van(12, -220, 0, 0x8b938c); K.van(34, -207, PI, 0xbdb39a); K.van(-44, -207, 0, 0x9d9a8e); K.bus(30, -165, PI / 2, 0xc2b795); K.bus(104, -190, 0, 0xb3b0a0); K.bus(98, -205, 0, 0x9ea693); for (const [x, z, t] of [[-108, -219, 0xb9b2a0], [-100, -219, 0x7d857f], [-84, -207, 0xa99f88], [48, -219, 0xc3bcab], [56, -207, 0x89908a], [84, -207, 0xb7a98a]]) K.van(x + 2, z, x % 3 ? 0 : PI, t);
  K.container(-104, 0, -230, 'x'); K.container(-90, 0, -233, 'x'); K.container(-104, 2.6, -230, 'x'); K.container(60, 0, -232, 'x'); K.container(74, 0, -226, 'z'); K.container(0, 0, -178, 'x'); K.container(0, 0, -184, 'x'); K.container(3, 2.6, -178, 'x');
  for (const [x, z] of [[-60, -236], [-20, -236], [24, -236], [90, -236], [-116, -200], [116, -170]]) K.tree(x, z, 1.25, 0);

  // ---- garage and pits ------------------------------------------------------------------------------------
  const GX = 56, GZ0 = 77, GZ1 = 97, GH = 6.2, bay = 7, wt = { L: L.concrete, t: 0xd2cabb };
  { const lamps = []; for (let i = 0; i < 16; i++) { const x = -GX + bay * (i + .5); lamps.push([x, 5, 91, 11, 1.6], [x, 5, 82, 11, 1.4]); K.lampBox(x, GH - .06, 91, .35, 3, 1.5); K.lampBox(x, GH - .06, 82, .35, 3, 1.5); }
    const env = new LampEnv(lamps, (x, y, z) => .14 + .76 * Math.exp(-Math.max(0, GZ1 - z) / 5), 5);
    B.quad([-GX, .03, GZ1 + 1], [GX, .03, GZ1 + 1], [GX, .03, GZ0], [-GX, .03, GZ0], L.floor, [0, 0, 18, 3.4], { t: 0xaaa69d, env }); B.quad([-GX, GH - .02, GZ0], [GX, GH - .02, GZ0], [GX, GH - .02, GZ1], [-GX, GH - .02, GZ1], L.corr, [0, 0, 50, 10], { t: 0xb8b5aa, env });
    const inn = (o) => ({ L: L.wallBlank, t: 0xcfc7b6, env, ...o }), ext = { L: L.corr, t: 0x8b9184, env: null };
    const rear = [[-GX, -45], [-39, -3], [3, 39], [45, GX]]; for (const [a, b] of rear) B.box(a, 0, GZ0 - .4, b, GH, GZ0, { f: { n: ext, s: inn(), e: inn(), w: inn() }, skip: 'tb' }); for (const x of [-42, 0, 42]) B.box(x - 3, 4.4, GZ0 - .4, x + 3, GH, GZ0, { f: { n: ext, s: inn() }, L: L.concrete, env, skip: 't' });
    for (const s of [-1, 1]) B.box(s > 0 ? GX : -GX - .4, 0, GZ0 - .4, s > 0 ? GX + .4 : -GX, GH, GZ1, { f: { [s > 0 ? 'e' : 'w']: ext, [s > 0 ? 'w' : 'e']: inn(), n: ext, s: ext }, L: L.concrete, skip: 'tb' });
    for (let i = 0; i <= 16; i++) { const x = -GX + bay * i; B.box(x - .4, 0, GZ1 - .8, x + .4, 4.5, GZ1, { ...wt, f: { n: { env } } }); B.box(x - .42, 0, GZ1 - .82, x + .42, 1.1, GZ1 + .02, { L: L.paint, t: i % 2 ? YEL : 0x2a2c2e, solid: false }); if (i && i < 16) { B.box(x - .08, 0, GZ0, x + .08, 2.4, GZ0 + 3.4, inn({ L: L.corr, t: 0x9fa399 })); if (i % 3 !== 1) { B.box(x + .5, 0, GZ0 + .05, x + 2.2, 1.05, GZ0 + .75, { L: L.metal, t: i % 2 ? 0x6d7a70 : 0xb59a52, env }); if (i % 2) for (let k = 0; k < 3; k++) B.cyl(x + 2.9, k * .28, GZ0 + .6, .34, .26, 10, { L: L.asphalt, t: 0x55565a, solid: k === 2 }); } } }
    B.box(-GX - .4, 4.5, GZ1 - .8, GX + .4, GH + 1.1, GZ1, { ...wt, t: 0xd9d1c0, f: { n: { L: L.concrete, env } }, skip: '' }); B.box(-GX - .4, GH, GZ0 - .4, GX + .4, GH + .3, GZ1 - .8, { L: L.gravel, t: 0xffffff, skip: 'b' });
    B.box(-GX - .5, 4.2, GZ1, GX + .5, 4.42, GZ1 + 2.6, { L: L.metal, t: 0x767c78, skip: '' });   // canopy
    for (let i = 0; i < 16; i++) { const x = -GX + bay * (i + .5), uv = at['n' + i]; boards.quad([x - 1, 5, GZ1 + .03], [x + 1, 5, GZ1 + .03], [x + 1, 6.6, GZ1 + .03], [x - 1, 6.6, GZ1 + .03], uv); K.mark(x - 2.6, GZ1 + 5, x + 2.6, GZ1 + 5.15, .02, YEL); K.mark(x - 2.6, GZ1 + 5, x - 2.45, GZ1 + 10.5, .02, YEL); K.mark(x + 2.45, GZ1 + 5, x + 2.6, GZ1 + 10.5, .02, YEL); }
    B.box(-22, GH + .3, GZ0 + 3, 22, GH + 4.4, GZ1 - 3, { L: L.glassA, t: 0xffffff, fit: [3.4, 4], f: { t: { L: L.gravel, fit: null } }, solid: false }); B.box(-23.5, GH + 4.4, GZ0 + 1.5, 23.5, GH + 4.8, GZ1 - .5, { L: L.metal, t: 0xb9b5aa, skip: '', solid: false });
    boards.quad([-15, GH + 4.9, GZ1 - .6], [15, GH + 4.9, GZ1 - .6], [15, GH + 7.6, GZ1 - .6], [-15, GH + 7.6, GZ1 - .6], at.title); for (const x of [-14, 0, 14]) B.beam([x, GH + 4.8, GZ1 - 1], [x, GH + 7.4, GZ1 - .75], .12, .12, { L: L.metal, t: STEEL });
    data.lamps.push(...Array.from({ length: 8 }, (_, i) => [-49 + i * 14, GZ1 + 3, 9, .5])); B.colBox(-GX, GH, GZ0, GX, GH + 4, GZ1); }
  for (const s of [-1, 1]) for (let i = 0; i < 4; i++) { const a = 66 + i * 18, b = a + 18, q = [Math.min(s * a, s * b), Math.max(s * a, s * b)]; B.jersey(q[0], 0, 119.45, q[1], 0, 119.45, { t: 0xe0dacb }); if (i % 2) { const x = s * (a + 9); B.box(x - 2.4, 1, 118.3, x + 2.4, 1.15, 119.1, { L: L.metal, t: 0x767c78, skip: '', solid: false }); for (const k of [-2.3, 2.3]) B.box(x + k - .05, 0, 118.35, x + k + .05, 3.2, 118.45, { L: L.metal, t: STEEL, solid: false }); B.box(x - 2.6, 3.2, 117.9, x + 2.6, 3.32, 120.2, { L: L.plaster, t: 0xcbbf9e, skip: '', solid: false }); } }

  // ---- grandstands ------------------------------------------------------------------------------------------
  const stand = (x, z, yaw, len, rows, y0) => {
    B.push(x, 0, z, yaw); const n0 = B.X(0, 0, 0), tr = .92, ri = .52, dep = rows * tr, yT = y0 + rows * ri, c = { L: L.concrete, t: 0xbdb6a8, solid: false }, h = len / 2, parts = Math.round(len / 18), pw = len / parts;
    B.box(-h, 0, -.35, h, y0 + 1, 0, { ...c, t: 0xcfc8b8, skip: 'b' });
    for (let r = 0; r < rows; r++) { const y = y0 + r * ri, z0 = r * tr; B.quad([-h, y, z0 + tr], [h, y, z0 + tr], [h, y, z0], [-h, y, z0], L.concrete, [0, 0, len / 5, .2], { t: r % 2 ? 0xa9a294 : 0x9c968a, sky: .8 }); B.quad([h, y, z0 + tr], [-h, y, z0 + tr], [-h, y + ri, z0 + tr], [h, y + ri, z0 + tr], L.plaster, [0, 0, len / 6, .1], { t: 0x8a8f80, sky: .8 });
      for (let p = 0; p < parts; p++) { const a = -h + p * pw + .8, b = a + pw - 1.6, k = hash(r, p + len) * 7 | 0, q = (x, y, z) => B.X(x, y, z), w = (b - a) / 20; crowd.quad(q(b, y - .02, z0 + .62), q(a, y - .02, z0 + .62), q(a, y + 1.36, z0 + .72), q(b, y + 1.36, z0 + .72), [k / 7 + w, (r % 2) / 2, k / 7, (r % 2) / 2 + .5]);
        for (let i = 0; i < 5; i++) { const sx = a + rnd() * (b - a), P0 = q(sx, y, z0 + .42); data.seats.push([...P0, yaw, rnd()]); } } }
    for (let p = 0; p <= parts; p++) { const x = -h + p * pw, xa = Math.max(-h, x - .5), xb = Math.min(h, x + .5); B.quad([xb, y0 + .03, .1], [xa, y0 + .03, .1], [xa, yT + .03, dep], [xb, yT + .03, dep], L.concrete, [0, 0, .2, 3], { t: 0xe2dac6, sky: .8 });
      B.beam([x, 0, dep + .4], [x, yT + 6.6, dep + .4], .5, .5, { L: L.metal, t: 0x7c817d }); B.beam([x, yT + 6.4, dep + .4], [x, yT + 8.2, -2.2], .3, .5, { L: L.metal, t: 0x7c817d }); B.beam([x, yT + 2.4, dep + .4], [x, yT + 7, dep * .45], .18, .18, { L: L.metal, t: 0x7c817d }); }
    B.box(-h - .3, 0, dep, h + .3, yT + 2.6, dep + .3, { L: L.corr, t: 0x99998c, solid: false }); for (const s of [-1, 1]) { const q = [[s * h, 0, 0], [s * h, 0, dep], [s * h, yT, dep], [s * h, y0 + 1, 0]]; B.poly(s < 0 ? q : q.reverse(), q.map((p) => [p[2] / 5, p[1] / 5]), L.concrete, { t: 0xb5ae9f }); }
    B.wedge([[-h - 1, yT + 8.7, -3], [-h - 1, yT + 6.8, dep + 1.4], [h + 1, yT + 6.8, dep + 1.4], [h + 1, yT + 8.7, -3]], { th: .3 }, { L: L.corr, t: 0xc9c2b0, sL: L.corr, sT: 0x8f8d84, solid: false });
    { const nb = Math.max(1, Math.round(len / 34)), w = len / nb; for (let i = 0; i < nb; i++) { const a = -h + i * w + 3, b = a + w - 6; B.box(a - .2, yT + 7.2, -3.25, b + .2, yT + 9.5, -3.05, { L: L.metal, t: 0x2f3436, solid: false, skip: '' }); boards.quad(B.X(b, yT + 7.4, -3.3), B.X(a, yT + 7.4, -3.3), B.X(a, yT + 9.3, -3.3), B.X(b, yT + 9.3, -3.3), at.title); } }
    for (let p = 0; p <= parts; p += 2) { const x = -h + p * pw, t = [0xe8b43c, 0xd8d0bc, 0x6f7f72][p / 2 % 3]; B.beam([x, yT + 8, -2.6], [x, yT + 13, -2.6], .09, .09, { L: L.metal, t: 0xb8b8b2 }); for (const f of [0, 1]) { const q = [[x, yT + 11.4, -2.6], [x + 2.6, yT + 11.2, -2.3], [x + 2.6, yT + 12.7, -2.3], [x, yT + 12.9, -2.6]]; B.poly(f ? q : q.reverse(), [[0, 0], [1, 0], [1, 1], [0, 1]], L.plaster, { t }); } }
    B.colBox(-h, yT + 6.8, -3, h, yT + 8.7, dep, false); B.colBox(-h, 0, 0, h, (y0 + yT) / 2, dep, false); B.pop(); return n0;
  };
  const F0 = 154.9; stand(-86, F0, 0, 126, 14, 5.2); stand(86, F0, 0, 126, 14, 5.2);
  { const s = S_T1 + ARCM(.5), f = frame(s); stand(f.x + f.ox * 19.5, f.z + f.oz * 19.5, f.phi, 54, 10, 14.6); const s2 = S_T3 + ARCM(.42), g = frame(s2); stand(g.x + g.ox * 19.5, g.z + g.oz * 19.5, g.phi, 54, 10, 14.6); }
  function ARCM(k) { return T.ARC * k; }
  B.box(-22, 0, F0 + 1, 22, 16, F0 + 13, { L: L.winRibbon, t: 0xcfc6b4, fit: [3.4, 3.2], solid: true, top: false, f: { t: { L: L.gravel, fit: null }, n: { L: L.glassA, t: 0xffffff, fit: [3.2, 3.2] } } }); B.box(-23, 16, F0 - 1, 23, 16.5, F0 + 14, { L: L.metal, t: 0xb9b5aa, skip: '', solid: false }); boards.quad([12, 12.2, F0 + .7], [-12, 12.2, F0 + .7], [-12, 15.2, F0 + .7], [12, 15.2, F0 + .7], at.title);

  // ---- start gantry, tower, masts --------------------------------------------------------------------------------
  { const y = 13.2, m = { L: L.metal, t: 0x8a8f8c }, z0 = 118.4, z1 = 155.6; for (const [z, b] of [[z0, 0], [z1, 0]]) { for (const x of [-1, 1]) B.beam([x, b, z], [x, y + 2.6, z], .28, .28, m); for (let k = 0; k < 7; k++) B.beam([k % 2 ? -1 : 1, b + k * 2, z], [k % 2 ? 1 : -1, b + k * 2 + 2, z], .1, .1, m); } B.colBox(-1.2, 0, z0 - .3, 1.2, 6, z0 + .3, false);
    for (const x of [-1, 1]) for (const h of [y, y + 2.6]) B.beam([x, h, z0], [x, h, z1], .2, .2, m); for (let i = 0; i < 18; i++) { const a = z0 + (z1 - z0) * i / 18, b = z0 + (z1 - z0) * (i + 1) / 18; for (const x of [-1, 1]) B.beam([x, i % 2 ? y : y + 2.6, a], [x, i % 2 ? y + 2.6 : y, b], .09, .09, m); }
    for (const s of [-1, 1]) { const q = (z, h) => [s * 1.2, h, z], a = 125, b = 149; s > 0 ? boards.quad(q(b, y - .3), q(a, y - .3), q(a, y + 2.9), q(b, y + 2.9), at.start) : boards.quad(q(a, y - .3), q(b, y - .3), q(b, y + 2.9), q(a, y + 2.9), at.start); }
    for (let i = 0; i < 5; i++) for (const s of [-1, 1]) B.box(s * 1.3 - .1, y - 1, 133 + i * 2, s * 1.3 + .1, y - .5, 133.9 + i * 2, { L: L.lamp, t: 0xffd27a, lamp: i < 3 ? 1.6 : .3, solid: false, skip: '' }); }
  { const x = 76, z = 92; B.box(x - 2.4, 0, z - 2.4, x + 2.4, 3, z + 2.4, { L: L.concrete, t: 0xc6bfb0 }); B.box(x - 2.1, 3, z - 2.1, x + 2.1, 33, z + 2.1, { L: L.metal, t: 0x2c3134, solid: false }); B.colBox(x - 2, 3, z - 2, x + 2, 33, z + 2); const e = 2.14, y0 = 4, y1 = 31;   // position tower
    boards.quad([x - 1.9, y0, z + e], [x + 1.9, y0, z + e], [x + 1.9, y1, z + e], [x - 1.9, y1, z + e], at.tower); boards.quad([x + 1.9, y0, z - e], [x - 1.9, y0, z - e], [x - 1.9, y1, z - e], [x + 1.9, y1, z - e], at.tower); boards.quad([x + e, y0, z + 1.9], [x + e, y0, z - 1.9], [x + e, y1, z - 1.9], [x + e, y1, z + 1.9], at.tower); boards.quad([x - e, y0, z - 1.9], [x - e, y0, z + 1.9], [x - e, y1, z + 1.9], [x - e, y1, z - 1.9], at.tower); B.box(x - 2.6, 33, z - 2.6, x + 2.6, 33.8, z + 2.6, { L: L.metal, t: YEL, skip: '', solid: false }); }
  const mast = (x, z, ang, solid) => { const H = 30; B.cyl(x, 0, z, .42, H, 8, { L: L.metal, t: 0x9ba09c, r1: .2, solid, noCap: 1 }); B.push(x, H, z, ang); B.box(-2.8, -.4, -.25, 2.8, 2.8, .1, { L: L.metal, t: 0x4a5052, solid: false, skip: '' }); for (let i = 0; i < 5; i++) for (let j = 0; j < 3; j++) B.box(-2.5 + i * 1.04, -.2 + j, -.42, -1.75 + i * 1.04, .5 + j, -.26, { L: L.lamp, t: 0xffe2b0, lamp: 1.7, solid: false, skip: 's' }); B.pop(); };
  for (const s of [70, 340, 480, 760, 905, 1190, 1320, 1600]) { const f = frame(s), d = 19.5, x = f.x + f.ox * d, z = f.z + f.oz * d; if (z < -154 && Math.abs(x) < Y.x) mast(x, z - 1, PI, true); else mast(f.x + f.ox * 32, f.z + f.oz * 32, f.phi, false); }
  mast(-100, 98, 0, true); mast(120, -92, 0, true);

  // ---- infield dressing: cover to hide behind -----------------------------------------------------------------------
  const truck = (x, z, yaw, t) => { B.push(x, 0, z, yaw); B.box(-1.3, 1.1, -3.2, 1.3, 4, 7.6, { L: L.container, t, fit: [10.8, 2.9], solid: false, skip: '' }); B.box(-1.2, .5, -6, 1.2, 3.1, -3.7, { L: L.metal, t, solid: false, skip: '' }); B.box(-1.1, 1.7, -6.04, 1.1, 2.8, -6, { L: L.glassA, solid: false, f: { n: { uv: [0, .35, .5, .95] } } }); for (const s of [-1, 1]) B.box(s > 0 ? 1.2 : -1.23, 1.7, -5.7, s > 0 ? 1.23 : -1.2, 2.7, -4.6, { L: L.glassA, solid: false, f: { e: { uv: [0, .35, .5, .95] }, w: { uv: [0, .35, .5, .95] } } }); B.box(-1, .5, -3.7, 1, 1.1, 7.4, { L: L.metal, t: 0x3a3e40, solid: false, skip: '' });
    for (const z0 of [-4.9, -2.4, 5, 6.2]) for (const s of [-1, 1]) B.beam([s * 1.25, .5, z0], [s * .9, .5, z0], .85, .85, { L: L.asphalt, t: 0x4a4a4c, ends: 1 }); B.colBox(-1.3, .2, -6, 1.3, 4, 7.6); for (const s of [-1, 1]) { const q = (z, y) => B.X(s * 1.32, y, z); s > 0 ? boards.quad(q(6.6, 2), q(-2.2, 2), q(-2.2, 3.1), q(6.6, 3.1), at['ad' + ((x * 7 + z) % 8 + 8 | 0) % 8]) : boards.quad(q(-2.2, 2), q(6.6, 2), q(6.6, 3.1), q(-2.2, 3.1), at['ad' + ((x * 5 + z) % 8 + 8 | 0) % 8]); } B.pop(); };
  const tent = (x, z, w, d, t) => { for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) B.box(x + a * w / 2 - .08, 0, z + b * d / 2 - .08, x + a * w / 2 + .08, 3.3, z + b * d / 2 + .08, { L: L.metal, t: 0xb9b8b2 }); const c = [x, 5, z], q = [[x - w / 2 - .3, 3.2, z + d / 2 + .3], [x + w / 2 + .3, 3.2, z + d / 2 + .3], [x + w / 2 + .3, 3.2, z - d / 2 - .3], [x - w / 2 - .3, 3.2, z - d / 2 - .3]]; for (let i = 0; i < 4; i++) { const a = q[i], b = q[(i + 1) % 4], l = (p) => [p[0], p[1] - .5, p[2]]; B.poly([a, b, c], [[0, 0], [1, 0], [.5, 1]], L.plaster, { t }); B.poly([b, a, c], [[0, 0], [1, 0], [.5, 1]], L.plaster, { t: 0x8b8574, sky: .6 }); B.poly([l(a), l(b), b, a], [[0, 0], [1, 0], [1, .1], [0, .1]], L.plaster, { t: i % 2 ? YEL : t }); } B.colBox(x - w / 2, 3.2, z - d / 2, x + w / 2, 4, z + d / 2, false); B.tops.push([q[0], q[1], q[2], q[3]]); };
  const tyreWall = (ax, az, bx, bz) => { const n = Math.round(Math.hypot(bx - ax, bz - az) / .84); for (let i = 0; i <= n; i++) { const x = ax + (bx - ax) * i / n, z = az + (bz - az) * i / n; for (let k = 0; k < 2; k++) { B.cyl(x, k * .56, z, .41, .28, low ? 7 : 10, { L: L.asphalt, t: k ? 0x6a6a6c : 0x505052, r1: .44, noCap: 1, solid: false }); B.cyl(x, k * .56 + .28, z, .44, .28, low ? 7 : 10, { L: L.asphalt, t: i % 4 === 0 ? 0xcfc8b6 : 0x58585a, r1: .39, noCap: k === 0, solid: false }); } } const yaw = Math.atan2(-(bz - az), bx - ax), l = Math.hypot(bx - ax, bz - az); B.push((ax + bx) / 2, 0, (az + bz) / 2, yaw); B.colBox(-l / 2 - .42, 0, -.42, l / 2 + .42, 1.12, .42); B.pop(); };
  // team paddock, north-west
  truck(-98, -46, 0, 0x8e8a78); truck(-90, -46, 0, 0xb8a988); truck(-82, -46, 0, 0x6f7a72); truck(-58, -44, PI, 0x9c8f7a); truck(-50, -44, PI, 0xa9a596); truck(-42, -44, PI, 0x7b827c); tent(-70, -34, 8, 6, 0xd8d0ba); tent(-34, -34, 6, 6, 0xcabf9f); truck(-66, -72, PI / 2, 0xaaa08a); truck(-44, -72, PI / 2, 0x84897c);
  // centre north: hospitality
  tent(-26, -88, 7, 7, 0xd8d0ba); tent(-16, -88, 7, 7, 0xc3b894); K.bus(8, -92, PI / 2, 0xb5ab90); K.van(24, -88, .3, 0xc9c3b2); tent(30, -104, 9, 6, 0xd8d0ba); K.container(-2, 0, -76, 'x'); K.container(14, 0, -74, 'x');
  // south-east: service yard behind the garage
  K.van(32, 66, PI / 2, 0xc2bcae); K.container(46, 0, 34, 'z'); K.container(52, 0, 40, 'z'); K.container(46, 2.6, 35, 'z'); tent(66, 40, 8, 6, 0xcabf9f); truck(66, 60, PI / 2, 0x93907f); truck(34, 48, 0, 0x7f867c);
  // stunt yards east and west: container lanes, tyre walls, timber kickers
  for (const s of [-1, 1]) { const c = (x, z, a, y = 0) => K.container(s * x, y, s * z, a); c(146, 14, 'x'); c(146, 24, 'x'); c(146, 24, 'x', 2.6); c(160, 38, 'z'); c(166, 38, 'z'); c(178, 12, 'z'); c(192, 48, 'x'); c(192, 54, 'x', 0); c(192, 51, 'x', 2.6); tyreWall(s * 172, s * 60, s * 184, s * 60); tyreWall(s * 142, s * 46, s * 142, s * 58); K.kicker(s * 196, s * 16, [0, s], 11, 5, 2); K.kicker(s * 178, s * 30, [-s, 0], 9, 5, 1.7);
    truck(s * 172, s * -34, s > 0 ? .5 : .5 + PI, 0x9b927c); truck(s * 186, s * -52, s > 0 ? -.7 : PI - .7, 0x7f8a80); tent(s * 200, s * -30, 7, 7, 0xd8d0ba); tyreWall(s * 150, s * -44, s * 162, s * -56); }
  for (const s of [-1, 1]) { tyreWall(s * 262, s * -44, s * 274, s * -44); tyreWall(s * 262, s * 44, s * 274, s * 44); K.container(s * 296, 0, s * 26, 'z'); K.container(s * 296, 0, s * -26, 'z'); }
  for (const [x, z] of [[-196, 88], [-206, 78], [196, -88], [206, -78], [-116, -96], [-130, -90], [-20, 36], [20, -36], [252, 74], [262, 64], [-252, -74], [-262, -64], [284, 48], [-284, -48], [290, -52], [-290, 52], [114, 70], [128, 76], [-36, 52]]) K.tree(x, z, 1.1 + rnd() * .35, 0);
  boards.quad([88, .05, 97], [140, .05, 97], [140, .05, 84], [88, .05, 84], at.grass);   // painted on the infield grass, read from the stand

  // ---- things in the way on the track -------------------------------------------------------------------------------
  const jersey = (s, u, len, turn = 0) => { const f = frame(s), p = onTrack(s, u), t = bankTilt(s); B.push(p[0], p[1], p[2], headingYaw(f.hx, f.hz) + turn); const d = .5 + Math.abs(Math.sin(turn)) * len / 2 * t; B.wedge([[-.16, 1.05, len / 2], [.16, 1.05, len / 2], [.16, 1.05, -len / 2], [-.16, 1.05, -len / 2]], .42, { L: L.concrete, t: 0xded8c9 }); B.wedge([[-.42, .42, len / 2], [.42, .42, len / 2], [.42, .42, -len / 2], [-.42, .42, -len / 2]], -d, { L: L.concrete, t: 0xc9c2b2 }); for (const q of [-1, 1]) { const v = (z, y) => B.X(q * .2, y, z); q > 0 ? boards.quad(v(len / 2, .5), v(-len / 2, .5), v(-len / 2, .98), v(len / 2, .98), at.chev) : boards.quad(v(-len / 2, .5), v(len / 2, .5), v(len / 2, .98), v(-len / 2, .98), at.chev); } B.pop(); };
  function bankTilt(s) { return T.bank(s); }
  jersey(92, 4.6, 5, .9); jersey(97.5, 5.4, 6); jersey(103, 4.6, 5, -.9); jersey(120, -8, 6); jersey(522, 3.6, 6); jersey(529, 3.6, 6); jersey(706, -2.2, 6); jersey(713, -2.2, 6); jersey(1240, 5, 6); jersey(1356, 2.8, 6); jersey(1363, 2.8, 6); jersey(1528, -1.6, 6); jersey(1535, -1.6, 6);

  // ---- trees outside ------------------------------------------------------------------------------------------------
  const nT = 48; for (let i = 0; i < nT; i++) { const s = (i + .5) / nT * LAP + (rnd() - .5) * 14, f = frame(s), d = 50 + rnd() * 34, x = f.x + f.ox * d, z = f.z + f.oz * d; if (z > 152 || (z < -140 && Math.abs(x) < Y.x + 8)) continue; K.tree(x, z, 1.9 + rnd() * 1.1, 0); }
  for (let i = 0; i < 9; i++) { const x = -112 + i * 28 + rnd() * 8; K.tree(x, -250 - rnd() * 14, 2 + rnd(), 0); }

  // ---- spawns and hiding places ----------------------------------------------------------------------------------------
  const seekers = Array.from({ length: 16 }, (_, i) => { const k = (i % 2 ? -1 : 1) * Math.ceil(i / 2), b = 8 + (i % 2 ? k : k) - (i === 0 ? 0 : 0); return { pos: [-GX + bay * ((b + 16) % 16 + .5), 0, 89.5], yaw: PI }; });
  const hiders = Array.from({ length: 16 }, (_, i) => { const row = i >> 1, s = S_BACK + LS - 26 + (7 - row) * 9 + (i % 2 ? -4.5 : 0), u = i % 2 ? 4.4 : -3.6, p = onTrack(s, u), f = frame(s); return { pos: p, yaw: headingYaw(f.hx, f.hz) }; });
  for (const h of hiders) { const { s, u } = T.locate(h.pos[0], h.pos[2]); quadST(s + 2.8, s + 3, u - 1.5, u + 1.5, WHITE); quadST(s + 1, s + 3, u - 1.6, u - 1.45, WHITE); quadST(s + 1, s + 3, u + 1.45, u + 1.6, WHITE); }
  const { dx, dz } = T.BIG, big = (t, l) => [dx * t - dz * l, 0, dz * t + dx * l], hd = headingYaw(dx, dz);
  data.hides = [
    { pos: big(-45, 3), yaw: hd + PI / 2, name: 'Under the south ramp' }, { pos: big(45, -3), yaw: hd - PI / 2, name: 'Under the north ramp' }, { pos: big(0, 0), yaw: hd + PI / 2, name: 'Beneath the table' },
    { pos: [225, 0, 27], yaw: PI / 2, name: 'Under the east cut' }, { pos: [-225, 0, -27], yaw: -PI / 2, name: 'Under the west cut' },
    { pos: [-70, -5.6, -137], yaw: 0, name: 'West tunnel' }, { pos: [70, -5.6, -137], yaw: PI, name: 'East tunnel' },
    { pos: [-86, 0, -46], yaw: 0, name: 'Between the transporters' }, { pos: [-46, 0, -44], yaw: PI, name: 'Transporter row' }, { pos: [6, 0, -84], yaw: PI / 2, name: 'Behind the hospitality bus' },
    { pos: [49, 0, 34], yaw: 0, name: 'Service yard containers' }, { pos: [20, 0, 72], yaw: PI / 2, name: 'Behind the garage' }, { pos: [146, 0, 19], yaw: PI / 2, name: 'East container lane' }, { pos: [163, 0, 38], yaw: 0, name: 'East stack' }, { pos: [-146, 0, -19], yaw: -PI / 2, name: 'West container lane' }, { pos: [-163, 0, -38], yaw: PI, name: 'West stack' },
    { pos: [-101, 0, -168], yaw: 0, name: 'Coach park' }, { pos: [0, 0, -181], yaw: PI / 2, name: 'Car park containers' }, { pos: [-24, 0, -222], yaw: PI, name: 'Van row' }, { pos: [68, 0, -229], yaw: PI / 2, name: 'Car park corner' }, { pos: [292, 0, 26], yaw: 0, name: 'Turn one hill' }, { pos: [-292, 0, -26], yaw: PI, name: 'Turn three hill' },
  ];
  data.spawns = { seekers, hiders, menu: { pos: onTrack(182, -5.5), yaw: headingYaw(1, 0) } };
  return { phys, K };
}

// ---- navigation ------------------------------------------------------------------------------------------------------
export function buildGraph(B, data) {
  const C = 8, cells = new Map(), floorY = T.floorY;
  for (const c of B.cols) { let r, y0, y1, box = null; if (c.k === 'cyl') { r = [c.c[0] - c.r, c.c[2] - c.r, c.c[0] + c.r, c.c[2] + c.r]; y0 = c.c[1] - c.hh; y1 = c.c[1] + c.hh; } else if (c.k === 'box') { const ca = Math.abs(Math.cos(c.yaw || 0)), sa = Math.abs(Math.sin(c.yaw || 0)), hx = c.h[0] * ca + c.h[2] * sa, hz = c.h[0] * sa + c.h[2] * ca; r = [c.c[0] - hx, c.c[2] - hz, c.c[0] + hx, c.c[2] + hz]; y0 = c.c[1] - c.h[1]; y1 = c.c[1] + c.h[1]; box = c; } else if (c.k === 'hull') { const X = c.p.map((p) => p[0]), Yy = c.p.map((p) => p[1]), Z = c.p.map((p) => p[2]); r = [Math.min(...X), Math.min(...Z), Math.max(...X), Math.max(...Z)]; y0 = Math.min(...Yy); y1 = Math.max(...Yy); } else continue;
    if (y1 <= .05) continue; const o = { r, y0, y1, box }; for (let i = Math.floor((r[0] - 2) / C); i <= Math.floor((r[2] + 2) / C); i++) for (let j = Math.floor((r[1] - 2) / C); j <= Math.floor((r[3] + 2) / C); j++) { const k = i * 1000 + j; (cells.get(k) || cells.set(k, []).get(k)).push(o); } }
  const clear = (x, y, z, rad) => { const lu = T.locate(x, z).u, tilt = lu > -12 && lu < 14 ? 1.2 : 0; for (const o of cells.get(Math.floor(x / C) * 1000 + Math.floor(z / C)) || []) { if (o.y1 < Math.max(.3, y + .3 - tilt) && !(y < -.5 && o.y1 > y + .3) || o.y0 > y + 1.8 + tilt) continue; let dx, dz; if (o.box) { const b = o.box, c = Math.cos(b.yaw || 0), s = Math.sin(b.yaw || 0), X = x - b.c[0], Z = z - b.c[2]; dx = Math.max(0, Math.abs(X * c - Z * s) - b.h[0]); dz = Math.max(0, Math.abs(X * s + Z * c) - b.h[2]); } else { dx = Math.max(o.r[0] - x, 0, x - o.r[2]); dz = Math.max(o.r[1] - z, 0, z - o.r[3]); } if (dx * dx + dz * dz < rad * rad) return false; } return true; };
  const drivable = (A, Bn, rad = 1.5) => { const l = Math.hypot(Bn[0] - A[0], Bn[2] - A[2]), n = Math.max(1, Math.ceil(l / .8)); let y = A[1]; const ux = (Bn[0] - A[0]) / (l || 1), uz = (Bn[2] - A[2]) / (l || 1);
    for (let i = 0; i <= n; i++) { const x = A[0] + (Bn[0] - A[0]) * i / n, z = A[2] + (Bn[2] - A[2]) * i / n, q = floorY(x, z, y); if (Math.abs(q - y) > .42 * l / n + .06) return false; y = q; if (!clear(x, y, z, rad)) return false; for (const s of [-1, 1]) if (Math.abs(floorY(x - uz * s, z + ux * s, y) - y) > .62) return false; } return Math.abs(y - Bn[1]) < .5; };
  const nodes = [], edges = [], seen = new Set(), adj = [];
  const add = (x, z, h = 0) => { const y = floorY(x, z, h); nodes.push([x, y, z].map((v) => Math.round(v * 100) / 100)); adj.push(0); return nodes.length - 1; };
  const link = (a, b, rad) => { if (a === b || a < 0 || b < 0) return false; const k = a < b ? a * 65536 + b : b * 65536 + a; if (seen.has(k)) return true; if (!drivable(nodes[a], nodes[b], rad)) return false; seen.add(k); edges.push([a, b]); adj[a]++; adj[b]++; return true; };
  const line = (pts, rad = 1.4) => { let p = -1; return pts.map(([x, z, h]) => { const n = add(x, z, h); if (p >= 0) link(p, n, rad); p = n; return n; }); };
  const near = (n, max, k, set) => { const P = nodes[n], l = []; for (const m of set || nodes.keys()) { if (m === n) continue; const Q = nodes[m], d = Math.hypot(P[0] - Q[0], P[2] - Q[2]); if (d < .4) continue; if (d < max && Math.abs(P[1] - Q[1]) < d * .4 + .6) l.push([d, m]); } l.sort((a, b) => a[0] - b[0]); let c = 0; for (const [, m] of l) { if (c >= k) break; if (link(n, m, 1.35)) c++; } return c; };
  // racing lanes: the middle one weaves round whatever stands in the way
  const n = 80, ds = LAP / n, mid = [], blockedAt = (s, u) => { for (let d = -24; d <= 18; d += 3) { const p = onTrack(s + d, u); if (!clear(p[0], p[1], p[2], 2.5)) return true; for (const k of T.KICKERS) { const a = T.mod(s + d - k.s); if (a < k.len + k.back && Math.abs(u - k.u) < k.w / 2 + T.KSIDE + 1.2) return true; } } return false; };
  let prev = -3; for (let i = 0; i < n; i++) { let best = -3, bc = 1e9; for (let u = -10; u <= 10; u += 1) { if (blockedAt(i * ds, u)) continue; const c = Math.abs(u + 3) + .6 * Math.abs(u - prev); if (c < bc) { bc = c; best = u; } } mid.push(best); prev = best; }
  const lanes = [Array(n).fill(-9.6), mid, Array(n).fill(9.4)].map((us) => us.map((u, i) => { const p = onTrack(i * ds, u); return add(p[0], p[2]); }));
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; for (let a = 0; a < 3; a++) { link(lanes[a][i], lanes[a][j], 1.5); if (a < 2) { link(lanes[a][i], lanes[a + 1][j], 1.5); link(lanes[a + 1][i], lanes[a][j], 1.5); } } }
  const lapLine = lanes[1].map((i) => [...nodes[i]]);
  // open ground: a loose net over the infield and the outer car park
  const net = [], grid = (x0, z0, x1, z1, st, ok) => { const ids = new Map(); for (let j = 0, z = z0; z <= z1; z += st, j++) for (let i = 0, x = x0; x <= x1; x += st, i++) { if (!ok(x, z)) continue; let best = null; for (const [a, b] of [[0, 0], [5, 0], [-5, 0], [0, 5], [0, -5], [6, 6], [-6, -6]]) if (ok(x + a, z + b) && clear(x + a, 0, z + b, 3)) { best = [x + a, z + b]; break; } if (best) { const k = add(...best); ids.set(j * 100 + i, k); net.push(k); } } for (const [k, a] of ids) for (const d of [1, 100, 101, 99]) if (ids.has(k + d)) link(a, ids.get(k + d)); };
  const onRun = (x, z) => T.RUNWAYS.some((r) => { const { t, l } = T.runLocal(r, x, z); return t > -4 && t < r.len + 3 && Math.abs(l) < r.w / 2 + 3; }) || (() => { const t = x * T.BIG.dx + z * T.BIG.dz, l = -x * T.BIG.dz + z * T.BIG.dx; return Math.abs(t) < 24 && Math.abs(l) < 12; })();
  const cutNear = (x, z) => z < -78 && z > -197 && T.TUN.xs.some((c) => Math.abs(x - c) < 8);
  grid(-306, -108, 306, 98, 25.5, (x, z) => { const { u } = T.locate(x, z); return u < -23 && !onRun(x, z) && !cutNear(x, z) && !(Math.abs(x) < 60 && z > 73 && z < 101); });
  const inner = net.slice(); net.length = 0; grid(-110, -232, 110, -160, 24, (x, z) => !cutNear(x, z)); const outer = net.slice();
  for (const i of lanes[0]) near(i, 32, 2, inner);
  const ends = [];
  for (const s of [1, -1]) { const g = (t) => [s * t * T.BIG.dx, s * t * T.BIG.dz], a = [-186, -164, -140, -118, -99, -88, -76, -64, -50, -34].map((t) => [...g(t), T.floorY(...g(t), 99)]); ends.push(line(a)); }
  for (const sx of [1, -1]) for (const sz of [1, -1]) { const c = T.CUT, cx = sx * (c.x - c.R), a = [0, .4, .8, 1.2, PI / 2].map((q) => [cx + sx * Math.sin(q) * c.R, sz * (58 + Math.cos(q) * c.R)]); for (const z of [48, 39, 30, 23]) a.push([sx * c.x, sz * z, T.floorY(sx * c.x, sz * z, 99)]); ends.push(line(a)); }
  for (const l of ends) for (const k of l.slice(0, 5)) near(k, 30, 3);
  { const b = T.BIG, g = (t, l) => [b.dx * t - b.dz * l, b.dz * t + b.dx * l]; const u = line([g(0, -17), g(0, 0), g(0, 17)]); near(u[0], 34, 3, inner); near(u[2], 34, 3, inner); const d = line([[...g(-26.5, 0)], [...g(-14, 0), 99], [...g(0, 0), 99], [...g(14, 0), 99], [...g(26.5, 0)]]); for (const k of [d[0], d[4]]) for (const l of [-14, 14]) { const q = g(k === d[0] ? -26.5 : 26.5, l), m = add(...q); link(k, m); near(m, 34, 3, inner); } }
  for (const x of T.TUN.xs) { const t = line([[x, -77], [x, -90, -2], [x, -104, -4], [x, -118, -5.6], [x, -137, -5.6], [x, -157, -5.6], [x, -171, -4], [x, -184, -1], [x, -198]].map(([a, z]) => [a, z, z > -82 || z < -193 ? 0 : T.tunnelY(z)]), 1.4); near(t[0], 34, 3, inner); near(t[8], 34, 3, outer); }
  // pit lane, garage bays
  const pit = line(Array.from({ length: 23 }, (_, i) => [-154 + i * 14, 109.5])); for (const k of pit) near(k, 26, 1, lanes[0]); near(pit[0], 34, 3, inner); near(pit[22], 34, 3, inner);
  const bays = data.spawns.seekers.map((s) => { const l = line([[s.pos[0], 89.5], [s.pos[0], 102]]); near(l[1], 14, 2, pit); return l[0]; }); for (const x of [-42, 0, 42]) { const l = line([[x, 85], [x, 72]]); for (const b of bays) if (Math.abs(nodes[b][0] - x) < 8) link(l[0], b, 1.2); near(l[1], 34, 3, inner); }
  for (const h of data.hides) { if (nodes.some((p) => Math.hypot(p[0] - h.pos[0], p[1] - h.pos[1], p[2] - h.pos[2]) < 1)) continue; const a = add(h.pos[0], h.pos[2], h.pos[1]); if (!near(a, 6, 1)) { const f = [-Math.sin(h.yaw), -Math.cos(h.yaw)]; for (const s of [1, -1]) { let last = a; for (const d of [8, 15]) { const m = add(h.pos[0] + f[0] * s * d, h.pos[2] + f[1] * s * d, h.pos[1]); if (!link(last, m, 1.3)) break; last = m; if (near(m, 30, 2, nodes.keys())) break; } } } }
  // keep only what hangs together with the lap
  const par = nodes.map((_, i) => i), find = (a) => { while (par[a] !== a) a = par[a] = par[par[a]]; return a; }; for (const [a, b] of edges) par[find(a)] = find(b); const main = find(lanes[1][0]), map = new Map(), N2 = []; nodes.forEach((p, i) => { if (find(i) === main) { map.set(i, N2.length); N2.push(p); } });
  const E2 = edges.filter(([a]) => find(a) === main).map(([a, b]) => [map.get(a), map.get(b)]), lost = nodes.length - N2.length, m = (i) => map.get(i) ?? -1;
  // jumps are not graph edges (too slow a car drops in the gap): they are listed for drivers who mean it
  const leap = (name, a, b, minSpeed) => ({ name, from: m(a[a.length - 1]), to: m(b[b.length - 1]), lip: nodes[a[a.length - 1]], land: nodes[b[b.length - 1]], approach: a.map((i) => nodes[i]), exit: b.map((i) => nodes[i]).reverse(), minSpeed, maxSpeed: name === 'Big Leap' ? 56 : 46 });
  const leaps = [leap('Big Leap', ends[0], ends[1], 43), leap('Big Leap', ends[1], ends[0], 43), leap('East Cut', ends[2], ends[3], 33), leap('East Cut', ends[3], ends[2], 33), leap('West Cut', ends[5], ends[4], 33), leap('West Cut', ends[4], ends[5], 33)];
  return { graph: { nodes: N2, edges: E2 }, lapLine, leaps, lost, clear };
}
