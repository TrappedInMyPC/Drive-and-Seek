// Ten Lane Highway: where everything is. No three.js in here, so it can be used anywhere.
// The road is one real closed loop, LEN metres round, driven anticlockwise seen from above (north = -z): the inside of the loop, with the opposite carriageway, is on the LEFT.
// Everything is placed in road coordinates: s = metres along the road (0..LEN, wraps), u = metres to the RIGHT of the centreline.
export const LEN = 6600, LANES = 10, LANE_W = 3.7, SHOULDER = 4, HALF_ROAD = LANES * LANE_W / 2, EDGE = HALF_ROAD + SHOULDER; // 18.5 and 22.5; barriers stand at +-(EDGE + .35)
export const laneU = (i) => (i - (LANES - 1) / 2) * LANE_W;                       // 0 = leftmost, fastest ... 9 = rightmost
export const wrap = (s) => ((s % LEN) + LEN) % LEN;
export const gap = (a, b) => { const d = wrap(b - a); return d > LEN / 2 ? d - LEN : d; }; // signed metres from a forward to b
export const TUNNEL = { s0: 5560, s1: 6260, half: 23.4, h: 8.2 };                 // walls at u = +-half, crown h above the road
export const zones = [ // the last zone runs on over the join into the first
  { s0: 0, s1: 560, id: 'service', name: 'Halfway Services' }, { s0: 560, s1: 1480, id: 'city', name: 'Downtown Viaduct' }, { s0: 1480, s1: 2300, id: 'bridge', name: 'Long Water Bridge' }, { s0: 2300, s1: 3000, id: 'suburb', name: 'Maple Heights' }, { s0: 3000, s1: 3700, id: 'works', name: 'Roadworks' },
  { s0: 3700, s1: 4400, id: 'farm', name: 'Dry Creek Farms' }, { s0: 4400, s1: 4700, id: 'toll', name: 'Toll Plaza' }, { s0: 4700, s1: 5560, id: 'forest', name: 'Black Pine Pass' }, { s0: 5560, s1: 6260, id: 'tunnel', name: 'Long Mountain Tunnel' }, { s0: 6260, s1: 6600, id: 'valley', name: 'Valley Mouth' },
];
// How far from the road players may go. Each area: from s0 to s1 along the road (s0 may be below 0), out to u1 metres right of the centre line.
// fence: drawn along its outer edge, and across its ends where the land is open. Anywhere else the limit is just outside the barrier.
export const AREAS = [
  { s0: -234, s1: 356, u1: 106, fence: 'wood', ends: [44, 56] }, { s0: 356, s1: 480, u1: 56 },
  { s0: 772, s1: 1476, u1: 92, fence: 'concrete', ends: [27.4, 27.4], under: 27.2 },
  { s0: 2330, s1: 2472, u1: 64, under: 26.6 }, { s0: 2472, s1: 2824, u1: 98.6, fence: 'wood', ends: [66, 66] }, { s0: 2824, s1: 2930, u1: 62 },
  { s0: 3090, s1: 3662, u1: 93, fence: 'corr', ends: [24.6, 24.6] },
  { s0: 3756, s1: 3842, u1: 54 }, { s0: 3842, s1: 3930, u1: 104, fence: 'wood', ends: [54, 0] }, { s0: 3930, s1: 4112, u1: 128, fence: 'wood', ends: [104, 106] }, { s0: 4112, s1: 4296, u1: 104, fence: 'wood', ends: [0, 46] }, { s0: 4296, s1: 4350, u1: 46 },
  { s0: 4594, s1: 4692, u1: 71, fence: 'wood', ends: [26, 26] },
  { s0: 4756, s1: 4818, u1: 46 }, { s0: 4818, s1: 5326, u1: 113, fence: 'wood', ends: [44, 48] }, { s0: 5326, s1: 5390, u1: 48 },
];
export const LOOKOUT = { s0: 5040, s1: 5212, u0: -117 };                               // the one stretch of land open on the far side, by bridge
const areaAt = (s) => AREAS.find((a) => wrap(s - a.s0) <= a.s1 - a.s0);
export function inBounds(s, u, h) { // h: height above the road surface there
  s = wrap(s); if (s > TUNNEL.s0 + 2 && s < TUNNEL.s1 - 2) return u < 36.2 && u > -30 && h < 12 && h > -3;
  if (h < -2.5 && u < 26 && u > -72) return false;                                      // underneath
  if (u < -EDGE - 2.2) return s > LOOKOUT.s0 && s < LOOKOUT.s1 && u > LOOKOUT.u0 && (h > 2.6 || u < -70) || (h > 2.6 && u > -70);
  const a = areaAt(s); return a ? u <= a.u1 + 1.5 : u <= 34;
}
export const zoneAt = (s) => { s = wrap(s); return zones.find((z) => s < z.s1); };
// off = where the slip leaves the right-hand lane, on = where it has joined again (both along the main road)
export const exits = [
  { id: 'services', name: 'Halfway Services', off: 6330, on: 530 }, { id: 'undercroft', name: 'Undercroft', off: 850, on: 1450 }, { id: 'maple', name: 'Maple Heights', off: 2330, on: 2960 }, { id: 'farm', name: 'Dry Creek', off: 3760, on: 4380 }, { id: 'spiral', name: 'Pine Pass Overlook', off: 4760, on: 5380 },
];
// Roadworks: these lanes are coned off. Traffic must be out of them by s0 and may come back after s1; the taper before s0 closes them one by one from the right.
export const WORKS = { s0: 3160, s1: 3600, taper: 150, lanes: [7, 8, 9] };
export function closedLanes(s, ahead = 0) { // lane numbers a scheduled vehicle must not be in at s. ahead: metres of extra warning
  s = wrap(s); const out = []; for (let n = 0; n < WORKS.lanes.length; n++) { const from = WORKS.s0 - WORKS.taper * (n + 1) / WORKS.lanes.length - ahead; if (s > from && s < WORKS.s1 + 20) out.push(WORKS.lanes[n]); } return out;
}
// Toll plaza: solid islands at these offsets between lanes; no lane changes while inside lockRanges
export const TOLL = { s0: 4535, s1: 4565, islands: [-22.2, -14.8, -7.4, 0, 7.4, 14.8, 22.2], width: .72 };
export const lockRanges = [[4470, 4590]];
export const laneLocked = (s) => { s = wrap(s); return lockRanges.some(([a, b]) => s > a && s < b); };

// ---- the centreline --------------------------------------------------------------------------------------------------
const PI2 = Math.PI * 2, ST = 2, N = LEN / ST;
const RR = (a) => 1 + .118 * Math.cos(3 * a + .6) + .10 * Math.cos(2 * a - .4) + .012 * Math.cos(5 * a + 1.1);
const HK = [[0, 0], [560, 0], [800, 9.5], [1450, 9.5], [1880, 15], [2300, 8.5], [2660, 0], [3700, 0], [4300, 4], [4700, 6], [5380, 21], [5540, 22], [6300, 4], [6600, 0]]; // height keys, eased between
export const profile = (s) => { s = wrap(s); let i = 0; while (i < HK.length - 2 && s >= HK[i + 1][0]) i++; const [a, ya] = HK[i], [b, yb] = HK[i + 1], t = (s - a) / (b - a); return ya + (yb - ya) * t * t * (3 - 2 * t); };
const X = new Float64Array(N + 1), Z = new Float64Array(N + 1), TX = new Float64Array(N + 1), TZ = new Float64Array(N + 1), K = new Float64Array(N + 1), AN = new Float64Array(N + 1);
{ const M = 40000, l = new Float64Array(M + 1), px = (i) => { const a = i / M * PI2; return [RR(a) * Math.cos(a), -RR(a) * Math.sin(a)]; }; let p = px(0); for (let i = 1; i <= M; i++) { const q = px(i); l[i] = l[i - 1] + Math.hypot(q[0] - p[0], q[1] - p[1]); p = q; }
  const R = LEN / l[M]; let j = 0; for (let i = 0; i <= N; i++) { const t = Math.min(l[M], i / N * l[M]); while (j < M - 1 && l[j + 1] < t) j++; const f = (t - l[j]) / (l[j + 1] - l[j]), q = px(j + f); X[i] = q[0] * R; Z[i] = q[1] * R; AN[i] = (j + f) / M * PI2; }
  for (let i = 0; i <= N; i++) { const a = (i + N - 1) % N, b = (i + 1) % N, h = Math.hypot(X[b] - X[a], Z[b] - Z[a]); TX[i] = (X[b] - X[a]) / h; TZ[i] = (Z[b] - Z[a]) / h; }
  for (let i = 0; i <= N; i++) { const a = (i + N - 4) % N, b = (i + 4) % N; K[i] = -(TX[a] * TZ[b] - TZ[a] * TX[b]) / (8 * ST); } }
export const HALF = Math.ceil((Math.max(...X.map(Math.abs), ...Z.map(Math.abs)) + 260) / 10) * 10;                  // half the size of the square that holds it all
export const bankAt = (k) => Math.max(-.032, Math.min(.032, k * 15));              // rise per metre to the right: bends lean inwards
// k: curvature, + = the road bends left. (rx,rz) points right. bank: slope of the surface across, y = y + bank * u
export function frame(s, o = {}) {
  s = wrap(s); const f = s / ST, i = Math.floor(f), t = f - i, j = i + 1; o.s = s; o.x = X[i] + (X[j] - X[i]) * t; o.z = Z[i] + (Z[j] - Z[i]) * t; let tx = TX[i] + (TX[j] - TX[i]) * t, tz = TZ[i] + (TZ[j] - TZ[i]) * t; const h = Math.hypot(tx, tz); tx /= h; tz /= h;
  const g = (profile(s + 1) - profile(s - 1)) / 2, c = 1 / Math.hypot(1, g); o.y = profile(s); o.hx = tx; o.hz = tz; o.grade = g; o.tx = tx * c; o.ty = g * c; o.tz = tz * c; o.rx = -tz; o.rz = tx; o.k = K[i] + (K[j] - K[i]) * t; o.bank = bankAt(o.k); o.yaw = Math.atan2(-tx, -tz); return o;
}
const F = {};
export const pos = (s, u, h = 0) => { frame(s, F); return [F.x + F.rx * u, F.y + F.bank * u + h, F.z + F.rz * u]; };        // world point on the road surface
export const roadY = (s, u = 0) => { frame(s, F); return F.y + F.bank * u; };
const G = {};
export function locate(x, z, hint) { // nearest place on the centreline: {s, u}. hint: last known s (optional, only makes it surer far from the road)
  let s; if (hint !== undefined && hint !== null) s = wrap(hint); else { let a = Math.atan2(-z, x); if (a < 0) a += PI2; let lo = 0, hi = N; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (AN[m] <= a) lo = m; else hi = m; } s = lo * ST; }
  let u = 0; for (let n = 0; n < 9; n++) { frame(s, G); const dx = x - G.x, dz = z - G.z, d = dx * G.hx + dz * G.hz; u = dx * G.rx + dz * G.rz; const q = Math.max(.35, 1 + G.k * u); s = wrap(s + Math.max(-300, Math.min(300, d / q))); if (Math.abs(d) < .003) break; }
  frame(s, G); return { s, u: (x - G.x) * G.rx + (z - G.z) * G.rz };
}
export const minRadius = 1 / Math.max(...K.map(Math.abs));
export const areaName = (x, z) => { const { s, u } = locate(x, z), z0 = zoneAt(s); return `${z0.name}, mile ${Math.floor(s / 660) + 1}`; void u; };
