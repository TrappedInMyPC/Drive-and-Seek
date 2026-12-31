// The land under and beside the Ten Lane Highway, and every slip road and track, as plain numbers (no three.js).
// Land height is a grid in road coordinates: rows every 10 m along the road, columns at the offsets US. The main road itself is not in it.
import * as M from './hwy-map.js?v=myau8ht3';
const { LEN, wrap, gap, frame, roadY, profile, EDGE, TUNNEL } = M;

export const PL = -66, PR = 23.2;                        // the graded platform: opposite carriageway, median and our road
export const DECKS = [[760, 2290], [2420, 2460]];         // here the road stands on legs and the land runs on beneath it
export const WATER = { y: -3.6, s0: 1570, s1: 2250 };
export const US = [-420, -300, -220, -170, -142, -122, -106, -92, -80, -70, PL, -45, -23.5, 0, PR, 27, 31, 36, 42, 50, 60, 72, 86, 100, 116, 134, 155, 180, 220, 300, 420], ROW = 10, ROWS = LEN / ROW;
const JL = US.indexOf(PL), JR = US.indexOf(PR), cl = (v, a = 0, b = 1) => v < a ? a : v > b ? b : v, sm = (a, b, v) => { const t = cl((v - a) / (b - a)); return t * t * (3 - 2 * t); }, mix = (a, b, t) => a + (b - a) * t;
export const onDeck = (s) => { s = wrap(s); return DECKS.some(([a, b]) => s >= a && s <= b); };
const h2 = (i, j) => { let n = Math.imul(i, 374761393) + Math.imul(j, 668265263) | 0; n = Math.imul(n ^ n >>> 13, 1274126177); return ((n ^ n >>> 16) >>> 0) / 4294967296; };
export const noise = (x, z) => { const i = Math.floor(x), j = Math.floor(z), f = x - i, g = z - j, u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g); return mix(mix(h2(i, j), h2(i + 1, j), u), mix(h2(i, j + 1), h2(i + 1, j + 1), u), v); };
const GK = [[0, 0], [1500, 0], [1600, -9], [2220, -9], [2300, 0], [3700, 0], [4300, 4], [4700, 6], [5380, 21], [5540, 22], [6300, 4], [6600, 0]];
const keys = (s) => { let i = 0; while (i < GK.length - 2 && s >= GK[i + 1][0]) i++; const [a, y0] = GK[i], [b, y1] = GK[i + 1], t = (s - a) / (b - a); return y0 + (y1 - y0) * t * t * (3 - 2 * t); };
const F = {};
function natural(s, u, side) { // height of the open land; side: which side of a sudden step (tunnel mouths) we are on
  frame(s, F); const x = F.x + F.rx * u, z = F.z + F.rz * u, a = Math.abs(u), n = noise(x / 46, z / 46) * .65 + noise(x / 17 + 9, z / 17) * .35, big = noise(x / 150 + 3, z / 150 + 7); let y = keys(s);
  const inT = side > 0 ? s >= TUNNEL.s0 && s < TUNNEL.s1 : s > TUNNEL.s0 && s <= TUNNEL.s1; if (inT) return profile(s) + 17 + 44 * sm(0, 170, s - TUNNEL.s0) * sm(0, 150, TUNNEL.s1 - s) * (.6 + .7 * big) + n * 9 + Math.max(0, a - 60) * .12;
  const mouth = Math.max(1 - Math.abs(gap(TUNNEL.s0, s)) / 170, 1 - Math.abs(gap(TUNNEL.s1, s)) / 120); if (mouth > 0) y = Math.max(y, profile(s) + (Math.min(44, Math.max(0, a - (u < 0 ? 68 : 29)) * 1.5 * mouth) + n * 6 * sm(30, 60, a)) * (mouth > .3 ? 1 : mouth / .3));
  if (s > 4700 && s < 5560) { const e = sm(4700, 4860, s); y = mix(y, profile(s) + (u > 0 ? sm(32, 160, u) * (7 + 13 * big) + (n - .4) * 5 * sm(44, 80, u) : sm(72, 80, a) * (6 + 9 * big) + sm(150, 300, a) * 30), e) + 0; y = Math.max(y, mouth > 0 ? profile(s) + Math.min(44, Math.max(0, a - (u < 0 ? 68 : 29)) * 1.5 * mouth) : -99); }
  else if (s >= 3700 && s < 4700) y += (n - .5) * 2.4 * sm(60, 150, a) + sm(155, 300, a) * 14 * big; else if (s > 6260) y += (n - .4) * 5 * sm(46, 120, a) * (1 - sm(6400, 6460, s)) + sm(155, 300, a) * 46 * big; else y += sm(155, 260, a) * (s > 1500 && s < 2300 ? 0 : 12 * big);
  return y;
}

// ---- slip roads and tracks ----------------------------------------------------------------------------------------------
// pts: [s, u, y, w?]. y: 'R' = level with the main road, 'G' = on the land, or a number (metres above sea). up: carried on legs, does not move the land.
const S = LEN;
export const PATHS = [
  { id: 'svcOff', w: 7.4, pts: [[6330, 20.2, 'R'], [6370, 22.4, 'R'], [6410, 28.5, 'R'], [6460, 36, 'R'], [6500, 41, 'R'], [6545, 43, 'R']] },
  { id: 'svcOn', w: 9, pts: [[352, 42.6, 0, 18], [385, 40.5, 0, 14], [420, 34, 0, 9], [465, 27, 'R'], [500, 22, 'R'], [545, 19.6, 'R']] },
  { id: 'cityOff', w: 7.2, up: 1, pts: [[846, 20.4, 'R'], [880, 22.3, 'R'], [915, 28, 9.3], [955, 34, 7.4], [1000, 37, 4.2], [1040, 38, 1.3], [1062, 38, .12]] },
  { id: 'cityOn', w: 7.2, up: 1, pts: [[1212, 38, .12], [1234, 38, 1.2], [1275, 37, 4], [1325, 34, 7.6], [1370, 29, 9.5], [1410, 23, 'R'], [1452, 20.2, 'R']] },
  { id: 'mapleOff', w: 7, pts: [[2330, 20.2, 'R'], [2362, 22.5, 'R'], [2395, 29.6, 5.8], [2418, 36, 4.2], [2462, 46, 1.4], [2500, 58, .2], [2520, 66, .12]] },
  { id: 'mapleOn', w: 7, pts: [[2800, 60, .12], [2835, 48, .1], [2875, 35, .1], [2915, 25.5, 'R'], [2965, 19.8, 'R']] },
  { id: 'farmOff', w: 7, pts: [[3756, 20.2, 'R'], [3790, 23, 'R'], [3825, 31, 'G'], [3855, 43, 'G'], [3880, 58, 'G']] },
  { id: 'farmTrack', w: 6.5, dirt: 1, pts: [[3880, 58, 'G'], [3905, 76, 'G'], [3945, 92, 'G'], [4000, 98, 'G'], [4070, 94, 'G'], [4130, 98, 'G'], [4185, 92, 'G'], [4225, 72, 'G'], [4258, 54, 'G']] },
  { id: 'farmOn', w: 7, pts: [[4258, 54, 'G'], [4290, 38, 'G'], [4330, 26, 'R'], [4384, 19.8, 'R']] },
  { id: 'pineOff', w: 7, pts: [[4756, 20.2, 'R'], [4790, 23, 'R'], [4830, 33, 'G'], [4880, 52, 'G+1'], [4935, 78, 'G+1'], [4990, 100, 21], [5030, 101, 23.4], [5053, 88, 24.2], [5060, 70, 24.4]] },
  { id: 'overbridge', w: 8.5, up: 1, pts: [[5060, 72, 24.4], [5060, 48, 24.4], [5060, 0, 24.4], [5060, -40, 24.4], [5060, -76, 24.4]] },
  { id: 'overlook', w: 8.5, pts: [[5060, -74, 24.4], [5068, -92, 24.8], [5090, -106, 25.6], [5125, -110, 26.4], [5160, -106, 27], [5182, -92, 27.3], [5190, -74, 27.4]] },
  { id: 'backbridge', w: 8.5, up: 1, pts: [[5190, -76, 27.4], [5190, -40, 27.4], [5190, 0, 27.4], [5190, 48, 27.4], [5190, 66, 27.3]] },
  { id: 'pineOn', w: 7, pts: [[5190, 64, 27.3], [5197, 80, 26.8], [5220, 88, 25.6], [5250, 78, 24.2], [5280, 58, 22.6], [5310, 40, 21.2], [5342, 26, 'R'], [5386, 19.8, 'R']] },
];
const cat = (a, b, c, d, t) => .5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
export function sample(P, step = 5) { // -> [{s,u,x,y,z,rx,rz,w,d}] evenly along the curve
  const q = P.pts.map(([s, u, y, w]) => { if (s > P.pts[0][0] + LEN / 2) s -= LEN; const Y = y === 'R' ? roadY(s, u) : typeof y === 'string' ? natural(wrap(s), u, 1) + (+y.slice(1) || 0) : y; return [s, u, Y, w ?? P.w, y === 'R' ? 1 : 0]; }), out = [];
  for (let i = 0; i + 1 < q.length; i++) { const a = q[i - 1] || q[i].map((v, k) => 2 * v - q[i + 1][k]), b = q[i], c = q[i + 1], d = q[i + 2] || c.map((v, k) => 2 * v - b[k]), n = Math.max(1, Math.round(Math.hypot(c[0] - b[0], c[1] - b[1]) / step)); for (let k = 0; k < n + (i + 2 === q.length ? 1 : 0); k++) { const t = k / n, v = [0, 1, 2, 3].map((e) => e > 1 ? mix(b[e], c[e], t * t * (3 - 2 * t) * .5 + t * .5) : cat(a[e], b[e], c[e], d[e], t)); const p = M.pos(v[0], v[1]); if (b[4] && c[4]) v[2] = roadY(v[0], v[1]); out.push({ s: wrap(v[0]), u: v[1], x: p[0], y: v[2], z: p[2], w: v[3] }); } }
  let d = 0; out.forEach((p, i) => { const a = out[Math.max(0, i - 1)], b = out[Math.min(out.length - 1, i + 1)], dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1; p.rx = -dz / l; p.rz = dx / l; if (i) d += Math.hypot(p.x - out[i - 1].x, p.z - out[i - 1].z); p.d = d; }); return out;
}

export function makeGround() {
  const W = US.length, Hm = [new Float32Array(ROWS * W), new Float32Array(ROWS * W)], lines = PATHS.map((p) => ({ ...p, line: sample(p) }));   // [0] height just before the row, [1] just after
  const bins = new Map(); for (const L of lines) for (const p of L.line) for (let k = -3; k <= 3; k++) { const i = (Math.floor(p.s / ROW) + k + ROWS) % ROWS; (bins.get(i) || bins.set(i, []).get(i)).push([p, L]); }
  for (let i = 0; i < ROWS; i++) for (let e = 0; e < 2; e++) { const s = i * ROW, deck = onDeck(s); for (let j = 0; j < W; j++) { const u = US[j]; let y = natural(s, u, e ? 1 : -1); const inT = e ? s >= TUNNEL.s0 && s < TUNNEL.s1 : s > TUNNEL.s0 && s <= TUNNEL.s1;
    if (!deck && !inT) { const edge = u >= PR ? u - PR : PL - u, ye = roadY(s, u > 0 ? Math.min(u, PR) : Math.max(u, PL)) - .04; if (edge <= 0) y = ye; else { const w = Math.max(9, Math.abs(y - ye) * 2.4); y = mix(ye, y, sm(0, w, edge)); } }
    if (!inT && bins.has(i)) { const f = M.pos(s, u); let best = 99, bl = null, cap = 1e9; for (const [p, L] of bins.get(i)) { const d = Math.hypot(p.x - f[0], p.z - f[2]) - p.w / 2; if (L.up) { if (d < 7) cap = Math.min(cap, p.y - (p.y > y + 1.2 ? 1.3 : .35)); } else if (d < best) { best = d; bl = p; } } if (bl && (u > PR + 2 || u < PL - 2 || deck)) { const k = 1 - sm(7, 19, best); y = mix(y, bl.y - .38, k); } if (cap < y) y = cap; }
    Hm[e][i * W + j] = y; } }
  const cellOK = (i, j) => !(j >= JL && j < JR) || inMountain(i) || (onDeck(i * ROW) && onDeck((i + 1) * ROW) && !(i * ROW < 2300 && (i + 1) * ROW > 2400));
  const at = (i, j, e) => Hm[e][((i + ROWS) % ROWS) * W + j];
  const height = (s, u) => { s = wrap(s); const i = Math.min(ROWS - 1, Math.floor(s / ROW)); let j = 0; while (j < W - 2 && u >= US[j + 1]) j++; if (!cellOK(i, j) || u < US[0] || u > US[W - 1]) return null; const f = s / ROW - i, g = (u - US[j]) / (US[j + 1] - US[j]), a = at(i, j, 1), b = at(i, j + 1, 1), c = at(i + 1, j + 1, 0), d = at(i + 1, j, 0); return f <= g ? a + (b - a) * g + (c - b) * f : a + (c - d) * g + (d - a) * f; };
  return { lines, at, cellOK, height, natural };
}
const edge0 = (u) => u >= PR || u <= PL;
export const inMountain = (i) => i * ROW >= TUNNEL.s0 && (i + 1) * ROW <= TUNNEL.s1;
