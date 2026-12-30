// Wheels: axle along X, outer face at +X. Built once per style and drawn as four instances.
import { STYLES } from './vehicle-styles.js?v=myae73s4';
import { Builder, M } from './vehicle-body.js?v=myae73s4';

const RIMS = [
  { n: 10, w0: 0.026, w1: 0.020, dish: 0.03, mat: 'rim', pair: 0 },       // Coupe: fine ten spoke
  { n: 5, w0: 0.046, w1: 0.030, dish: 0.012, mat: 'rimDark', pair: 0.17 }, // Hatch: five twin spokes
  { n: 6, w0: 0.060, w1: 0.052, dish: 0.045, mat: 'rimDark', pair: 0 },    // Pickup: six chunky
  { n: 5, w0: 0.062, w1: 0.082, dish: 0.035, mat: 'rim', pair: 0 },        // Muscle: five flared
  { n: 5, w0: 0.036, w1: 0.018, dish: 0.028, mat: 'rimDark', pair: 0.24 }, // Supercar: thin split Y
  { n: 7, w0: 0.036, w1: 0.028, dish: 0.03, mat: 'rim', pair: 0 },        // Roadster: seven
  { n: 8, w0: 0.030, w1: 0.060, dish: 0.02, mat: 'chrome', pair: 0, ratio: 0.62 }, // Bubble: chrome fans
  { n: 6, w0: 0.040, w1: 0.034, dish: 0.02, mat: 'caliper', pair: 0, ratio: 0.68 }, // Rally: gold six
  { n: 6, w0: 0.030, w1: 0.024, dish: 0.05, mat: 'rim', pair: 0.13 },     // Tuner: deep twin six
  { n: 4, w0: 0.060, w1: 0.090, dish: 0.012, mat: 'rim', pair: 0, ratio: 0.66 },  // Micro: four petals
  { n: 9, w0: 0.045, w1: 0.052, dish: 0.0, mat: 'steel', pair: 0, ratio: 0.60 },  // Van: steel
  { n: 5, w0: 0.075, w1: 0.070, dish: 0.03, mat: 'rimDark', pair: 0, ratio: 0.58 }, // Offroader: heavy five
];

export function buildWheel(style, quality) {
  const S = STYLES[style], low = quality === 'low', B = new Builder(), h = S.tw / 2, R = S.r, rim = R * (style === 2 ? 0.63 : RIMS[style].ratio || 0.70), n = low ? 14 : quality === 'med' ? 24 : 32, spec = RIMS[style], mat = M[spec.mat];
  // tyre
  const tyre = low ? [[rim, -h * 0.92], [R * 0.95, -h], [R, -h * 0.72], [R, h * 0.72], [R * 0.95, h], [rim, h * 0.92]]
    : [[rim, -h * 0.90], [rim + 0.012, -h * 0.98], [R * 0.90, -h * 1.03], [R * 0.965, -h * 0.95], [R * 0.995, -h * 0.78], [R, -h * 0.42], [R * 0.984, -h * 0.40], [R * 0.984, -h * 0.32], [R, -h * 0.30], [R, h * 0.30], [R * 0.984, h * 0.32], [R * 0.984, h * 0.40], [R, h * 0.42], [R * 0.995, h * 0.78], [R * 0.965, h * 0.95], [R * 0.90, h * 1.03], [rim + 0.012, h * 0.98], [rim, h * 0.90]];
  B.lathe([0, 0, 0], 'x', tyre, n, M.rubber, { group: 'tyre' });
  // barrel and lip
  B.lathe([0, 0, 0], 'x', [[rim * 0.90, -h * 0.85], [rim * 0.90, h * 0.55]], n, M.rimDark, { group: 'barrel', inward: true });
  B.lathe([0, 0, 0], 'x', [[rim * 0.895, h * 0.60], [rim * 0.955, h * 0.86], [rim * 1.005, h * 0.93], [rim * 1.01, h * 0.86]], n, mat, { group: 'lip' });
  if (low) B.lathe([0, 0, 0], 'x', [[0, -h * 0.2], [rim * 0.92, -h * 0.2]], 12, M.void, { group: 'back' });
  // spokes
  const xo = h * 0.86, ro = rim * 0.93, count = low ? Math.min(6, spec.n) : spec.n;
  for (let i = 0; i < count; i++) for (const off of !low && spec.pair ? [-spec.pair, spec.pair] : [0]) {
    const a = i / count * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), wide = low && spec.n > 6 ? 1.7 : 1;
    const P = (r, w, x) => { const a2 = a + off * (r / ro), cc = Math.cos(a2), ss = Math.sin(a2); return [x, cc * r - ss * w, ss * r + cc * w]; };
    const rows = low ? [0, 1] : [0, 0.5, 1], at = (k) => { const r = rim * 0.13 + (ro - rim * 0.13) * k, w = (spec.w0 + (spec.w1 - spec.w0) * k) * wide * 0.5, x = xo - spec.dish * (1 - k) ** 1.6 - 0.004; return [r, w, x]; };
    B.patch((k, u) => { const [r, w, x] = at(k); return P(r, w * u, x - Math.abs(u) ** 3 * 0.008); }, rows, low ? [-1, 1] : [-1, -0.6, 0.6, 1], mat, { group: 'sp' + i + off, away: [-1, 0, 0] });
    if (!low) for (const e of [-1, 1]) B.patch((k, t) => { const [r, w, x] = at(k); return P(r, w * e, x - 0.008 - t * 0.032); }, rows, [0, 1], mat, { group: 'se' + i + off + e, away: [0, c * rim * 0.5, s * rim * 0.5] });
  }
  // hub and cap
  const hx = xo - spec.dish;
  B.lathe([0, 0, 0], 'x', [[rim * 0.24, hx - 0.03], [rim * 0.24, hx + 0.002], [rim * 0.15, hx + 0.008]], low ? 8 : 16, mat, { group: 'hub' }); B.lathe([0, 0, 0], 'x', [[0, hx + 0.012], [rim * 0.15, hx + 0.008]], low ? 8 : 16, M.gloss, { group: 'cap' });
  if (!low) for (let i = 0; i < 5; i++) { const a = (i + 0.5) / 5 * Math.PI * 2; B.box(hx + 0.004, Math.cos(a) * rim * 0.195, Math.sin(a) * rim * 0.195, 0.006, 0.007, 0.007, M.chrome); }
  return B.toGeometry();
}
/** Brake disc and caliper: steers with the wheel but does not spin. */
export function buildHub(style, quality) {
  const S = STYLES[style], B = new Builder(), h = S.tw / 2, rd = S.r * (style === 2 ? 0.46 : (RIMS[style].ratio || 0.7) * 0.74), n = quality === 'med' ? 18 : 28;
  B.lathe([h * 0.18, 0, 0], 'x', [[rd * 0.35, 0.012], [rd, 0.012], [rd, -0.012]], n, M.metal, { group: 'disc' });
  B.lathe([h * 0.10, 0, 0], 'x', [[0, 0.03], [rd * 0.42, 0.03], [rd * 0.42, 0]], 12, M.steel, { group: 'bell' });
  B.patch((u, k) => { const a = -0.55 + u * 1.1, r = [rd * 0.62, rd * 0.66, rd * 1.06, rd * 1.08][k], x = h * 0.18 + [0.018, 0.045, 0.045, 0.018][k]; return [x, Math.sin(a) * r, Math.cos(a) * r]; }, 6, [0, 1, 2, 3], M.caliper, { group: 'cal', away: [-1, 0, rd * 0.85] });
  return B.toGeometry();
}
