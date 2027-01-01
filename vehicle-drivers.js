// The people (loosely speaking) behind the wheel. All original characters, built from soft primitives.
// One draw call each: twenty parts share a geometry and are posed by a small matrix array in the vertex shader, so eyes can pop, guts can
// wobble and every character has two props of their own that react to crashes, boost, air, horn, drifts and being caught. The left elbow rests
// on the window sill and has opinions about the car behind. Shared bad habits: wind (green), burps, raspberries and a speech bubble of #@$%!.
// Local space: origin at the hip, +Y up, -Z forwards, about 1 unit tall.
import * as THREE from 'three';
import { Builder, shapeOf } from './vehicle-body.js?v=mydat5n5';
import { COM_H } from './vehicle-styles.js?v=mydat5n5';

const BODY = 0, HEAD = 1, ARM_L = 2, ARM_R = 3, GAG_A = 4, GAG_B = 5, LIDS = 6, MOUTH = 7, EYE_L = 8, EYE_R = 9, PUP_L = 10, PUP_R = 11, BROW_L = 12, BROW_R = 13, FART = 14, BURP = 15, SAY = 16, FORE = 17, LICK = 18, GUT = 19, N = 20;
const brow = (s) => (s < 0 ? BROW_L : BROW_R);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), lerp = (a, b, t) => a + (b - a) * t;
const m = (r, g, b, rough = 0.6, metal = 0) => ({ c: [r, g, b], p: 0, r: rough, m: metal });
const INK = m(0.012, 0.011, 0.014, 0.25), WHITE = m(0.78, 0.77, 0.72, 0.3), GLINT = m(1, 1, 1, 0.2), STEEL = m(0.42, 0.44, 0.46, 0.3, 0.7), MAW = m(0.09, 0.018, 0.022, 0.6), CREAM = m(0.70, 0.60, 0.42), TONGUE = m(0.62, 0.17, 0.20, 0.45), GOLD = m(0.72, 0.46, 0.07, 0.22, 0.6), COTTON = m(0.66, 0.64, 0.57, 0.9), EYEBALL = m(0.80, 0.69, 0.62, 0.3), VEIN = m(0.60, 0.07, 0.05, 0.5), GAS = m(0.13, 0.30, 0.03, 0.95), GAS2 = m(0.24, 0.42, 0.05, 0.95), INKBLUE = m(0.012, 0.045, 0.11, 0.6), EMBER = m(1.0, 0.22, 0.02, 0.4), HAIRY = m(0.045, 0.026, 0.016, 0.9);
const F = [-1, 0, 0], B = [1, 0, 0], U = [0, 1, 0];                                        // lettering directions: read from the front, read from behind, up
/** Letters and cartoon swearing as strokes [x0, y0, x1, y1] in a unit box. */
const GLYPH = { M: [[0, 0, 0, 1], [0, 1, .5, .35], [.5, .35, 1, 1], [1, 1, 1, 0]], U: [[0, 1, 0, 0], [0, 0, 1, 0], [1, 0, 1, 1]], K: [[0, 0, 0, 1], [0, .45, .9, 1], [.25, .6, .95, 0]], I: [[.5, 0, .5, 1]], C: [[1, 1, 0, 1], [0, 1, 0, 0], [0, 0, 1, 0]], E: [[1, 1, 0, 1], [0, 1, 0, 0], [0, 0, 1, 0], [0, .5, .8, .5]], O: [[0, 0, 0, 1], [0, 1, 1, 1], [1, 1, 1, 0], [1, 0, 0, 0]], X: [[0, 0, 1, 1], [0, 1, 1, 0]], B: [[0, 0, 0, 1], [0, 1, .85, .9], [.85, .9, .85, .55], [0, .52, .9, .52], [1, .5, 1, .05], [1, 0, 0, 0]], A: [[0, 0, .5, 1], [.5, 1, 1, 0], [.2, .38, .8, .38]], D: [[0, 0, 0, 1], [0, 1, .8, .85], [.95, .85, .95, .15], [.8, .1, 0, 0]], N: [[0, 0, 0, 1], [0, 1, 1, 0], [1, 0, 1, 1]], G: [[1, 1, 0, 1], [0, 1, 0, 0], [0, 0, 1, 0], [1, 0, 1, .5], [1, .5, .55, .5]], J: [[1, 1, 1, 0], [1, 0, 0, 0], [0, 0, 0, .35]], R: [[0, 0, 0, 1], [0, 1, 1, .9], [1, .9, 1, .5], [1, .48, 0, .48], [.4, .48, 1, 0]],
  '/': [[0, 0, 1, 1]], '#': [[.28, 0, .42, 1], [.62, 0, .76, 1], [0, .33, 1, .33], [0, .68, 1, .68]], '!': [[.5, .32, .5, 1.05], [.5, 0, .5, .14]], '@': [[0, 0, 0, 1], [0, 1, 1, 1], [1, 1, 1, .3], [1, .3, .4, .3], [.4, .3, .4, .68], [.4, .68, .7, .68], [.7, .68, .7, .3], [0, 0, 1, 0]], '%': [[0, 0, 1, 1], [.1, .75, .34, .95], [.68, .05, .92, .25]], '&': [[.5, 0, .5, 1], [.15, .8, .85, .4], [.85, .8, .15, .4]],
  $: [[.5, 1.05, .5, 0], [.3, .82, .7, .82], [0, .35, .5, 0], [.5, 0, 1, .35], [0, .35, 0, .2], [1, .35, 1, .2]] };   // the dollar sign is our anchor


/** Sculpting helpers bound to one part. q scales the segment counts. */
function clay(q) {
  const parts = Array.from({ length: N }, () => new Builder()); let uid = 0;
  const seg = (n, lo) => Math.max(lo, Math.round(n * q));
  const api = {
    parts, sockets: [null, null], lick: null, fine: q > 0.5,
    /** Flat card spanned by ex, ey. */
    card(part, c, ex, ey, w, h, mat) { const n = [ex[1] * ey[2] - ex[2] * ey[1], ex[2] * ey[0] - ex[0] * ey[2], ex[0] * ey[1] - ex[1] * ey[0]]; parts[part].patch((u, v) => [0, 1, 2].map((i) => c[i] + ex[i] * (u - 0.5) * w + ey[i] * (v - 0.5) * h), 1, 1, mat, { group: 'c' + uid++, away: [0, 1, 2].map((i) => c[i] - n[i]) }); return api; },
    /** Lettering, h high, centred on c. */
    ink(part, str, c, ex, ey, h, mat, wd = h * 0.2) { const cw = h * 0.62, step = h * 0.92, x0 = -((str.length - 1) * step + cw) / 2; [...str].forEach((ch, i) => { for (const [a, b, d, e] of GLYPH[ch] || []) { const ax = x0 + i * step + a * cw, ay = (b - 0.5) * h, bx = x0 + i * step + d * cw, by = (e - 0.5) * h, l = Math.hypot(bx - ax, by - ay) || 1, tx = (bx - ax) / l, ty = (by - ay) / l, X = [0, 1, 2].map((k) => ex[k] * tx + ey[k] * ty), Y = [0, 1, 2].map((k) => ey[k] * tx - ex[k] * ty); api.card(part, [0, 1, 2].map((k) => c[k] + ex[k] * (ax + bx) / 2 + ey[k] * (ay + by) / 2), X, Y, l + wd * 0.8, wd, mat); } }); return api; },
    /** A flat shape from a radius (or point) function. */
    fan(part, c, ex, ey, fn, n, mat) { const nn = [ex[1] * ey[2] - ex[2] * ey[1], ex[2] * ey[0] - ex[0] * ey[2], ex[0] * ey[1] - ex[1] * ey[0]]; parts[part].patch((u, v) => { const p = fn(u); return [0, 1, 2].map((i) => c[i] + (ex[i] * p[0] + ey[i] * p[1]) * v); }, n, 1, mat, { group: 'n' + uid++, away: [0, 1, 2].map((i) => c[i] - nn[i]) }); return api; },
    heart(part, c, ex, ey, s, mat) { return api.fan(part, c, ex, ey, (u) => { const a = u * Math.PI * 2; return [s * 0.5 * Math.sin(a) ** 3 * 1.05, s * 0.034 * (13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a))]; }, q > 0.5 ? 14 : 10, mat); },
    fly(part, c, r) { api.ball(part, c, [r * 0.8, r * 0.8, r * 1.2], INK, { d: 0.35 }); for (const s of [-1, 1]) { api.card(part, [c[0] + s * r * 1.1, c[1] + r * 0.9, c[2] + r * 0.4], [s * 0.9, 0.4, 0], [0, 0.3, 0.95], r * 1.9, r * 1.2, GLINT); api.card(part, [c[0] + s * r * 1.1, c[1] + r * 0.88, c[2] + r * 0.4], [-s * 0.9, -0.4, 0], [0, 0.3, 0.95], r * 1.9, r * 1.2, GLINT); } return api; },
    /** A beer gut in a string vest. net: actual string. */
    vest(skin, w, net) {
      api.ball(BODY, [0, 0.215, 0.012], [w * 0.92, 0.205, 0.160], skin, { d: 0.95 }); api.ball(BODY, [0, 0.140, 0.015], [w * 0.98, 0.185, 0.176], COTTON, { d: 0.95 }); api.ball(GUT, [0, 0.135, -0.075], [w * 0.84, 0.168, 0.150], COTTON, { d: 0.95 }); api.ball(GUT, [0, -0.020, -0.105], [w * 0.62, 0.050, 0.105], skin, { d: 0.6 });
      for (const s of [-1, 1]) api.tube(BODY, [[s * 0.095, 0.21, -0.165], [s * 0.115, 0.36, -0.120], [s * 0.115, 0.415, 0.01], [s * 0.115, 0.34, 0.140], [s * 0.09, 0.22, 0.170]], 0.022, COTTON, { n: 7, sides: 4 });
      if (net && q > 0.5) for (const s of [-1, 1]) for (const x of [-0.10, -0.035, 0.03, 0.095]) for (const j of [0, 1]) { const at = (t) => { const X = x + s * 0.08 * t, y = 0.245 - 0.185 * t, e = Math.min(0.97, (X / (w * 0.84)) ** 2 + ((y - 0.135) / 0.168) ** 2); return [X, y, -0.080 - 0.150 * Math.sqrt(1 - e)]; }, A = at(j / 2), C = at((j + 1) / 2), l = Math.hypot(C[0] - A[0], C[1] - A[1], C[2] - A[2]), d = [0, 1, 2].map((i) => (C[i] - A[i]) / l), n = Math.hypot(d[0], d[1]); api.card(GUT, [0, 1, 2].map((i) => (A[i] + C[i]) / 2 - (i === 2 ? 0.006 : 0)), d, [d[1] / n, -d[0] / n, 0], l, 0.008, skin); } return api; },
    chest(y, z, mat = HAIRY) { for (const [x, dy, a] of [[-0.045, 0.006, -0.5], [-0.022, -0.012, -0.25], [0, 0.004, 0.05], [0.022, -0.012, 0.3], [0.045, 0.006, 0.5], [-0.012, -0.040, 0.2], [0.014, -0.042, -0.2]]) api.card(BODY, [x, y + dy, z - 0.012], [-Math.cos(a), Math.sin(a), 0], [Math.sin(a), Math.cos(a), -0.35], 0.011, 0.052, mat); return api; },
    chain(y, r) { api.ring(BODY, [0, y - 0.055, -0.030], r, 0.011, GOLD, { rot: [1.05, 0, 0], n: 12, sides: 4 }); return api.ball(BODY, [0, y - 0.135, -0.185], [0.038, 0.038, 0.014], GOLD, { d: 0.6 }); },
    /** Cigarette, or a fat cigar. */
    cig(part, p, d, fat) { if (CLEAN) return api; const e = (t) => p.map((v, i) => v + d[i] * t); if (fat) { api.tube(part, [p, e(1)], 0.021, m(0.16, 0.062, 0.022, 0.8), { n: 1, sides: 6 }); api.tube(part, [e(0.3), e(0.42)], 0.0225, GOLD, { n: 1, sides: 6 }); return api.tube(part, [e(1), e(1.12)], 0.019, EMBER, { n: 1, sides: 6 }); }
      api.tube(part, [p, e(0.3)], 0.0125, m(0.60, 0.30, 0.08, 0.8), { n: 1, sides: 5 }); api.tube(part, [e(0.3), e(0.95)], 0.0120, WHITE, { n: 1, sides: 5 }); return api.tube(part, [e(0.95), e(1.1)], 0.0125, EMBER, { n: 1, sides: 5 }); },
    tongueAt(p) { api.lick = p; return api; },
    /** Ellipsoid. o: box 0..1 squarer, rot [x,y,z], bend(p) free warp, d detail */
    ball(part, c, r, mat, o = {}) {
      const d = o.d || 1, crude = q < 0.5 && d < 0.62, nu = seg(14 * d, crude ? 4 : 5), nv = seg(9 * d, crude ? 2 : 3), e = 1 - (o.box || 0) * 0.72, pw = (t) => Math.sign(t) * Math.pow(Math.abs(t), e), rad = typeof r === 'number' ? [r, r, r] : r;
      const E = new THREE.Euler(...(o.rot || [0, 0, 0])), v = new THREE.Vector3();
      parts[part].patch((u, w) => { const a = u * Math.PI * 2, b = w * Math.PI, s = pw(Math.sin(b)); v.set(pw(Math.cos(a)) * s * rad[0], pw(Math.cos(b)) * rad[1], pw(Math.sin(a)) * s * rad[2]); if (o.bend) o.bend(v); v.applyEuler(E); return [c[0] + v.x, c[1] + v.y, c[2] + v.z]; }, nu, nv, mat, { group: 's' + uid++, solid: true });
      return api;
    },
    /** Tube through points with a radius per point; round ends. */
    tube(part, pts, rs, mat, o = {}) {
      const crv = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), !!o.loop), nu = seg(o.n || pts.length * 3, o.n < 3 ? 1 : q < 0.5 && o.n < 6 ? 2 : 3), nv = seg(o.sides || 8, q < 0.5 && (o.sides || 8) < 6 ? 3 : 4), fr = crv.computeFrenetFrames(nu, !!o.loop), P = [];
      for (let i = 0; i <= nu; i++) P.push(crv.getPointAt(i / nu));
      const R = (t) => { if (typeof rs === 'number') return rs; const k = t * (rs.length - 1), i = Math.min(rs.length - 2, Math.floor(k)); return lerp(rs[i], rs[i + 1], k - i); };
      const us = Array.from({ length: nu + 1 }, (_, i) => i), rows = o.loop ? us : [-1, ...us, nu + 1];
      parts[part].patch((i, v) => { const j = clamp(i, 0, nu), a = v * Math.PI * 2, r = i < 0 || i > nu ? 0.001 : R(j / nu), p = P[j], n = fr.normals[j], b = fr.binormals[j], fl = o.flat || 1; return [p.x + (n.x * Math.cos(a) + b.x * Math.sin(a) * fl) * r, p.y + (n.y * Math.cos(a) + b.y * Math.sin(a) * fl) * r, p.z + (n.z * Math.cos(a) + b.z * Math.sin(a) * fl) * r]; }, rows, nv, mat, { group: 't' + uid++, solid: true });
      return api;
    },
    ring(part, c, R, r, mat, o = {}) { const E = new THREE.Euler(...(o.rot || [Math.PI / 2, 0, 0])), k = 10, sy = o.sy || 1; return api.tube(part, Array.from({ length: k }, (_, i) => { const a = i / k * Math.PI * 2, v = new THREE.Vector3(Math.cos(a) * R, Math.sin(a) * R * sy, 0).applyEuler(E); return [c[0] + v.x, c[1] + v.y, c[2] + v.z]; }), r, mat, { loop: true, n: o.n || 14, sides: o.sides || 6 }); },
    /** A pair of eyes. gaze = pupil offset; lid material hides behind the eye until a blink. */
    eyes(y, z, dx, r, lid, o = {}) {
      r *= o.big ?? 1.2;
      for (const s of [-1, 1]) { const rr = r * (s < 0 && o.odd ? o.odd : 1), E = s < 0 ? EYE_L : EYE_R, P = s < 0 ? PUP_L : PUP_R; if (o.only && s !== o.only) continue;
        api.sockets[s < 0 ? 0 : 1] = [s * dx, y, z, rr];
        api.ball(E, [s * dx, y, z], [rr, rr * 1.12, rr * 0.8], EYEBALL, { d: 0.75 }); const px = s * dx * (1 - (o.cross ?? 0.12)), pz = z - rr * 0.60;
        api.ball(P, [px, y + (o.up || 0), pz], [rr * (o.pupil || 0.46), rr * (o.pupil || 0.46) * 1.15, rr * 0.30], INK, { d: 0.55 }); if (q > 0.5) api.ball(P, [px + rr * 0.16, y + rr * 0.24 + (o.up || 0), pz - rr * 0.25], rr * 0.13, GLINT, { d: 0.35 });
        const L = s > 0 && o.lidR || lid; if (q > 0.5) api.ball(LIDS, [s * dx, y, z + rr * 0.9], [rr * 1.12, rr * 1.18, rr * 1.0], L, { d: 0.6 });
        // the heavy lid belongs to the brow, so a proper fright can lift it; o.half tilts it inwards
        if (o.half !== undefined) { api.ball(brow(s), [s * dx, y + rr * 0.66, z - rr * 0.06], [rr * 1.13, rr * 0.66, rr * 0.92], L, { d: 0.62, rot: [0, 0, s * o.half] }); const bx = rr * 1.05, t = o.half; api.tube(brow(s), [[s * (dx - bx * 0.9), y + rr * (1.02 - t * 1.3), z - rr * 0.72], [s * dx, y + rr * 1.16, z - rr * 0.86], [s * (dx + bx), y + rr * (0.92 + t * 1.2), z - rr * 0.35]], [(o.browR || 0.015) * 0.8, (o.browR || 0.015) * 1.2, 0.006], o.browMat || INK, { n: 3, sides: 5 }); }
        if (o.bag && q > 0.5) api.tube(HEAD, [[s * (dx - rr * 0.85), y - rr * 0.78, z - rr * 0.42], [s * dx, y - rr * 1.18, z - rr * 0.50], [s * (dx + rr * 0.95), y - rr * 0.70, z - rr * 0.15]], [0.006, rr * 0.20, 0.005], o.bag, { n: 4, sides: 5 });
        if (q > 0.5) for (const g of [-1, 1]) api.card(E, [s * dx + g * rr * 0.66, y - rr * 0.10, z - rr * 0.625], F, U, rr * 0.34, rr * 0.055, VEIN); }
      return api;
    },
    /** A mouth made to open wide: throat, tongue and a row of teeth. The bone squeezes it shut. */
    mouth(y, z, w, h, o = {}) {
      w *= 1.3; h = Math.max(h * 1.9, w * 0.62);
      api.ball(MOUTH, [0, y, z], [w, h, 0.030], MAW, { d: 0.75 }); api.ball(MOUTH, [0, y - h * 0.52, z - 0.014], [w * 0.62, h * 0.40, 0.022], TONGUE, { d: 0.5 });
      if (o.gold) api.ball(MOUTH, [w * 0.30, y + h * 0.46, z - 0.020], [w * 0.17, h * 0.26, 0.022], GOLD, { d: 0.45, box: 0.6 }); api.lick ||= [0, y - h * 0.25, z - 0.02];
      if (o.teeth !== 0) api.ball(MOUTH, [0, y + h * 0.60, z - 0.012], [w * (o.teeth || 0.62), h * 0.24, 0.022], WHITE, { d: 0.5, box: 0.5 }); return api;
    },
    /** The arm that still steers. */
    arm(s, rig, sleeve, hand, r = 0.05, o = {}) {
      const S = [s * 0.185, 0.29, 0.01], G = [s * rig.grip, rig.wheel[1] + 0.02, rig.wheel[2] + 0.02], P = ARM_R; rig.shoulder[1] = S;
      api.tube(P, [S, [lerp(S[0], G[0], 0.45) + s * 0.07, lerp(S[1], G[1], 0.5) - 0.09, lerp(S[2], G[2], 0.45)], G], [r * 1.25, r, r * 0.85], sleeve, { n: 5 }); if (o.claw) api.claw(P, G, 1, o.claw); else api.ball(P, G, [r * 1.45, r * 1.35, r * 1.4], hand, { d: 0.7 }); return api; },
    claw(P, G, k, [c, tip]) { api.ball(P, [G[0], G[1] + 0.02, G[2]], [0.080 * k, 0.09 * k, 0.065 * k], c, { d: 0.7 }); for (const s of [-1, 1]) api.tube(P, [[G[0], G[1] + 0.06 * k, G[2] + s * 0.045 * k], [G[0], G[1] + 0.14 * k, G[2] + s * 0.085 * k], [G[0], G[1] + (s > 0 ? 0.23 : 0.19) * k, G[2] + s * 0.015 * k]], [0.045 * k, 0.040 * k, 0.008], tip, { n: 4, sides: 6 }); return api; },
    /** The arm that does not: elbow out of the window. The forearm is modelled straight up and swings about the elbow. */
    fore(rig, sleeve, hand, r, o = {}) {
      const S = [-0.185, 0.29, 0.02], E = rig.elbow, T = [E[0], E[1] + 0.25, E[2]], skin = o.bare || sleeve; rig.shoulder[0] = S;
      api.tube(ARM_L, [S, [lerp(S[0], E[0], 0.5), Math.max(E[1] + 0.02, lerp(S[1], E[1], 0.7)), 0.02], E], [r * 1.25, r * 1.1, r * 1.05], sleeve, { n: 5 });
      api.tube(FORE, [[E[0], E[1] - r * 0.4, E[2]], [E[0], E[1] + 0.10, E[2]], T], [r * 0.95, r * 1.18, r * 0.80], skin, { n: 4 });
      if (o.claw) api.claw(FORE, T, 1.15, o.claw); else { api.ball(FORE, [T[0], T[1] + r * 0.7, T[2]], [r * 1.30, r * 1.15, r * 1.20], hand, { d: 0.75, box: 0.25 }); if (q > 0.5) api.tube(FORE, [[T[0] - r * 0.7, T[1] + r * 0.3, T[2] - r * 0.95], [T[0] + r * 0.5, T[1] + r * 0.9, T[2] - r * 1.15]], r * 0.36, hand, { n: 1, sides: 5 }); }
      const h = T[1] + r * 0.7, x = E[0] - r * 1.18 - 0.004;
      if (o.tat && !(CLEAN && /[#!@]/.test(o.tat))) api.ink(FORE, o.tat, [x, E[1] + 0.120, E[2]], [0, -1, 0], [0, 0, 1], o.tat.length > 3 ? 0.045 : o.tat.length > 1 ? 0.060 : 0.082, o.ink || INKBLUE, o.tat.length > 1 ? 0.011 : 0.014);
      if (o.can && !CLEAN) { api.tube(FORE, [[T[0], h, T[2] - 0.065], [T[0], h, T[2] + 0.085]], r * 1.05, o.can, { n: 1, sides: 8 }); api.tube(FORE, [[T[0], h, T[2] + 0.085], [T[0], h, T[2] + 0.095]], r * 0.95, STEEL, { n: 1, sides: 8 }); }
      if (o.mug && !CLEAN) { api.tube(FORE, [[T[0] - 0.07, h, T[2] - 0.07], [T[0] - 0.07, h, T[2] + 0.10]], 0.070, m(0.80, 0.42, 0.03, 0.15), { n: 1, sides: 9 }); api.ball(FORE, [T[0] - 0.07, h, T[2] + 0.115], [0.078, 0.078, 0.036], m(0.86, 0.81, 0.68, 0.9), { d: 0.7 }); }
      if (o.roll) { api.tube(FORE, [[T[0] - 0.10, h, T[2]], [T[0] + 0.05, h, T[2]]], 0.080, o.roll, { n: 1, sides: 16 }); api.ball(FORE, [T[0] - 0.103, h, T[2]], [0.006, 0.030, 0.030], HAIRY, { d: 0.5 }); }
      if (o.cig) api.cig(FORE, [T[0] - r * 0.6, h + r * 0.4, T[2] + r * 0.4], [-0.055, 0.070, 0.075], o.cig === 2);
      if (o.spike) { api.ring(FORE, [E[0], T[1] - 0.045, E[2]], r * 0.98, 0.022, INK, { n: 8, sides: 4 }); for (let i = 0; i < 4; i++) { const a = i / 4 * 6.283 + 0.6, c = Math.cos(a), z = Math.sin(a); api.tube(FORE, [[E[0] + c * r, T[1] - 0.045, E[2] + z * r], [E[0] + c * r * 1.75, T[1] - 0.045, E[2] + z * r * 1.75]], [0.018, 0.002], STEEL, { n: 1, sides: 4 }); } }
      if (o.spots) for (const [c, y] of [[-1, 0.06], [-0.7, 0.16], [0.5, 0.11]]) api.ball(FORE, [E[0] + c * r * 1.05, E[1] + y, E[2] + Math.sqrt(1 - c * c) * r], [0.024, 0.030, 0.026], o.spots, { d: 0.35 });
      if (o.spine) for (const [y, z] of [[0.03, 0.8], [0.12, -0.8], [0.20, 0.7]]) api.tube(FORE, [[E[0] - r * 0.6, E[1] + y, E[2] + z * r], [E[0] - r * 1.1, E[1] + y + 0.01, E[2] + z * r * 1.9]], [0.008, 0.002], o.spine, { n: 1, sides: 4 });
      if (o.bands) o.bands.forEach((c, i) => api.ring(FORE, [E[0], E[1] + 0.07 + i * 0.055, E[2]], r * 1.08, 0.014, c, { n: 9, sides: 4 }));
      if (o.bangle) for (const y of [0.19, 0.16]) api.ring(FORE, [E[0], E[1] + y, E[2]], r * 1.08, 0.009, o.bangle, { n: 8, sides: 4 });
      return api; },
    /** What leaves the driver: two sorts of cloud and one sort of language. Modelled about the origin. */
    fumes() {
      for (const [x, y, z, r, c] of [[0, 0, 0, 0.15, GAS], [0.11, 0.07, 0.10, 0.12, GAS2], [-0.10, 0.05, 0.11, 0.13, GAS], [0.02, 0.13, 0.20, 0.09, GAS2]]) api.ball(FART, [x, y, z], r, c, { d: 0.74 });
      for (const [x, y, r, c] of [[0, 0, 0.055, GAS2], [-0.07, 0.03, 0.075, GAS2], [-0.15, 0.02, 0.060, GAS]]) api.ball(BURP, [x, y, 0], r, c, { d: 0.55 });
      const X = [1, 0, 0], R = (u) => { const a = u * 6.28319, k = Math.round(u * 26) % 2 ? 1 : 0.80; return [Math.cos(a) * 0.56 * k, Math.sin(a) * 0.33 * k]; };
      api.fan(SAY, [0.22, 0.42, -0.012], X, U, (u) => R(u).map((v) => v * 1.09), 26, INK); api.fan(SAY, [0.22, 0.42, 0], X, U, R, 26, WHITE);
      parts[SAY].patch((u, v) => [lerp(0.02, lerp(0.02, 0.26, v), u), lerp(-0.02, 0.22, u), 0.001], 1, 1, WHITE, { group: 'tail', away: [0, 0, -1] }); parts[SAY].patch((u, v) => [lerp(-0.005, lerp(-0.03, 0.31, v), u), lerp(-0.07, 0.21, u), -0.011], 1, 1, INK, { group: 'tail2', away: [0, 0, -1] });
      api.ink(SAY, '#@$%!'.replace('$', '&'), [0.22, 0.42, 0.014], X, U, 0.185, m(0.55, 0.02, 0.015, 0.6), 0.034);
      const l = api.lick || [0, 0.55, -0.2]; api.tube(LICK, [l, [l[0], l[1] - 0.015, l[2] - 0.07], [l[0], l[1] - 0.06, l[2] - 0.125], [l[0], l[1] - 0.12, l[2] - 0.135]], [0.022, 0.036, 0.042, 0.022], TONGUE, { n: 5, sides: 6, flat: 1 });
      return api; },
  };
  return api;
}

// Each maker returns the pivots its parts turn about, and how its two gags move.
const CAST = [
  (k, rig) => { // Stag Do Steve: toaster, tie round his head since Thursday, sign on his back he does not know about
    const EN = m(0.36, 0.52, 0.40, 0.28), STUB = m(0.20, 0.27, 0.21, 0.6), RED = m(0.55, 0.05, 0.04, 0.6), YEL = m(0.74, 0.50, 0.08, 0.6), TOAST = m(0.20, 0.09, 0.035, 0.9), CRUST = m(0.05, 0.028, 0.018, 0.95), SKIN = m(0.42, 0.50, 0.43, 0.6), BAG = m(0.17, 0.12, 0.20, 0.7);
    k.vest(SKIN, 0.215); k.chest(0.315, -0.150); k.arm(1, rig, SKIN, SKIN, 0.048); k.fore(rig, SKIN, SKIN, 0.050, { can: RED, tat: 'OI' });
    k.ball(HEAD, [0, 0.65, 0.01], [0.275, 0.20, 0.185], EN, { box: 0.62, d: 1.2 }); k.ball(HEAD, [0, 0.527, 0.008], [0.279, 0.080, 0.190], STUB, { box: 0.5, d: 1.1 }); k.ball(HEAD, [0, 0.790, 0.01], [0.279, 0.036, 0.191], RED, { box: 0.6, d: 1.1 });
    if (rig.fine) for (const x of [-0.17, 0, 0.17]) k.ink(HEAD, '/', [x, 0.790, -0.186], F, U, 0.055, YEL, 0.02);
    for (const [z, t] of [[-0.055, -0.07], [0.075, 0.10]]) { k.ball(GAG_A, [t * 0.3, 0.862, z], [0.172, 0.115, 0.028], CRUST, { box: 0.55, rot: [0, 0, t], d: 0.8 }); k.ball(GAG_A, [t * 0.3, 0.866, z + 0.012], [0.140, 0.088, 0.022], TOAST, { box: 0.55, rot: [0, 0, t], d: 0.6 }); }
    k.eyes(0.685, -0.170, 0.108, 0.070, EN, { pupil: 0.36, odd: 1.12, half: 0.08, bag: BAG }); k.ball(HEAD, [0, 0.622, -0.195], [0.034, 0.030, 0.030], m(0.55, 0.12, 0.09, 0.5), { d: 0.6 }); k.mouth(0.535, -0.188, 0.055, 0.032); k.cig(HEAD, [0.05, 0.535, -0.195], [0.10, -0.02, -0.10]);
    k.ball(HEAD, [0.295, 0.66, 0.0], [0.030, 0.022, 0.05], INK, { d: 0.6 });
    k.card(HEAD, [0.01, 0.660, 0.204], [0.99, 0.10, 0], [-0.10, 0.99, 0], 0.30, 0.185, WHITE); k.ink(HEAD, 'KICK', [0.004, 0.700, 0.208], [0.99, 0.10, 0], [-0.10, 0.99, 0], 0.062, INK, 0.014); k.ink(HEAD, 'ME', [0.012, 0.620, 0.208], [0.99, 0.10, 0], [-0.10, 0.99, 0], 0.062, INK, 0.014);
    k.ball(GAG_B, [0.255, 0.790, 0.10], [0.036, 0.036, 0.036], RED, { d: 0.6 }); k.tube(GAG_B, [[0.255, 0.785, 0.11], [0.285, 0.74, 0.22], [0.290, 0.66, 0.32], [0.285, 0.60, 0.37]], [0.022, 0.044, 0.060, 0.012], RED, { n: 5, flat: 0.3, sides: 6 });
    return { neck: [0, 0.44, 0.01], a: { at: [0, 0.80, 0], pop: 0.95, wob: 0.10, on: { crash: 1.1, air: 0.5, honk: 0.9, caught: 1 } }, b: { at: [0.255, 0.79, 0.08], wind: [0.10, 0.6, 0.35], wob: 0.3 }, chug: 1 };
  },
  (k, rig) => { // Dirty Dolly: pigeon, curlers, leopard print, forty a day
    const GREY = m(0.17, 0.20, 0.25, 0.7), SHEEN = m(0.06, 0.24, 0.20, 0.35, 0.3), LEO = m(0.62, 0.36, 0.09, 0.85), SPOT = m(0.09, 0.035, 0.012, 0.85), ROLL = m(0.70, 0.13, 0.28, 0.5), BEAK = m(0.60, 0.32, 0.05, 0.45), LIP = m(0.55, 0.02, 0.09, 0.3), TEAL = m(0.04, 0.30, 0.36, 0.5), BAG = m(0.09, 0.06, 0.12, 0.7);
    k.ball(BODY, [0, 0.19, 0.0], [0.235, 0.24, 0.20], LEO, { d: 1.0 }); k.ball(BODY, [0, 0.42, 0.0], [0.150, 0.13, 0.140], SHEEN, { d: 0.8 }); k.ring(BODY, [0, 0.375, 0], 0.160, 0.058, LEO, { n: 11, sides: 6 });
    const sp = rig.fine ? 9 : 5; for (let i = 0; i < sp; i++) { const a = i * 2.4 + 1.2, y = 0.16 + 0.16 * (i % 3) / 2; k.ball(BODY, [Math.cos(a) * 0.222, y, Math.sin(a) * 0.190], [0.032, 0.036, 0.032], SPOT, { d: 0.35 }); } k.arm(1, rig, LEO, GREY, 0.058); k.fore(rig, LEO, GREY, 0.058, { cig: 1, spots: SPOT });
    k.ball(HEAD, [0, 0.64, 0], [0.205, 0.195, 0.20], GREY, { d: 1.15 }); k.tube(HEAD, [[0, 0.620, -0.17], [0, 0.605, -0.25], [0, 0.565, -0.295]], [0.050, 0.036, 0.008], BEAK, { n: 4, sides: 7 }); k.ball(HEAD, [0, 0.575, -0.215], [0.060, 0.020, 0.050], LIP, { d: 0.6 }); k.mouth(0.548, -0.185, 0.030, 0.022, { teeth: 0 }); k.cig(HEAD, [-0.045, 0.565, -0.225], [-0.10, -0.03, -0.10]);
    k.eyes(0.685, -0.150, 0.098, 0.062, TEAL, { pupil: 0.42, half: 0.22, bag: BAG }); for (const s of [-1, 1]) for (const j of [0, 1]) k.tube(brow(s), [[s * (0.140 + j * 0.018), 0.722 - j * 0.024, -0.205], [s * (0.200 + j * 0.016), 0.765 - j * 0.045, -0.225]], [0.010, 0.004], INK, { n: 2, sides: 4 });
    const roll = (x, y, z, l, rz) => { const a = [Math.cos(rz) * l, Math.sin(rz) * l]; k.tube(GAG_A, [[x - a[0], y - a[1], z], [x + a[0], y + a[1], z]], 0.054, ROLL, { n: 2, sides: 9 }); };
    roll(0, 0.846, -0.080, 0.082, 0); roll(0, 0.868, 0.035, 0.100, 0); roll(0, 0.800, 0.140, 0.100, 0); roll(0, 0.690, 0.195, 0.090, 0); roll(-0.155, 0.79, 0.025, 0.055, 0.9); roll(0.155, 0.79, 0.025, 0.055, -0.9);
    for (const s of [-1, 1]) { k.ring(HEAD, [s * 0.200, 0.535, 0], 0.040, 0.009, GOLD, { rot: [0, 0.4, 0], n: 8, sides: 4 }); } k.tube(GAG_B, [[0, 0.44, 0.13], [0.03, 0.47, 0.24], [-0.02, 0.44, 0.34]], [0.030, 0.065, 0.075], ROLL, { n: 5, flat: 0.25, sides: 6 });
    return { neck: [0, 0.46, 0], a: { at: [0, 0.76, 0.03], pop: 0.35, wob: 0.55, grow: 0.16, on: { crash: 1, air: 0.7, honk: 0.5, caught: 0.8 } }, b: { at: [0, 0.44, 0.13], of: BODY, wind: [0.06, 0.6, 0.3] }, bob: 1.6 };
  },
  (k, rig) => { // Sir Crumbum: a croissant who drank his way out of an order of chivalry
    const BAKE = m(0.56, 0.27, 0.065, 0.55), DARK = m(0.34, 0.125, 0.026, 0.55), TASH = m(0.075, 0.028, 0.012, 0.6), TAB = m(0.42, 0.40, 0.31, 0.85), BRUISE = m(0.13, 0.045, 0.18, 0.6), RED = m(0.62, 0.07, 0.05, 0.35), FOAM = m(0.82, 0.78, 0.66, 0.9);
    k.ball(BODY, [0, 0.17, 0.02], [0.18, 0.22, 0.14], TAB, { box: 0.2 }); k.ball(GUT, [0, 0.155, -0.065], [0.165, 0.150, 0.130], TAB, { d: 0.9 }); k.ink(GUT, 'X', [0, 0.190, -0.200], F, U, 0.13, RED, 0.03); for (const s of [-1, 1]) k.ball(BODY, [s * 0.18, 0.325, 0.02], [0.078, 0.055, 0.080], STEEL, { d: 0.6 }); k.ball(BODY, [0, 0.42, 0.005], [0.105, 0.11, 0.095], DARK, { d: 0.6 }); k.arm(1, rig, TAB, STEEL, 0.042); k.fore(rig, STEEL, BAKE, 0.046, { mug: 1 });
    for (let i = -3; i <= 3; i++) { const t = i / 3, a = t * 1.12, r = 0.215 - 0.048 * Math.abs(i); k.ball(HEAD, [Math.sin(a) * 0.245, 0.435 + Math.cos(a) * 0.215, 0.005 - Math.abs(t) * 0.03], [0.088 - Math.abs(i) * 0.012, r * 0.94, r * 0.92], i % 2 ? DARK : BAKE, { rot: [0, 0, -a], d: i ? 0.7 : 0.9 }); }
    k.ball(HEAD, [0.080, 0.678, -0.150], [0.082, 0.082, 0.046], BRUISE, { d: 0.7 }); k.eyes(0.685, -0.160, 0.076, 0.050, BAKE, { pupil: 0.46, half: 0.10, odd: 1.2, lidR: BRUISE }); k.mouth(0.525, -0.178, 0.046, 0.026); k.ball(HEAD, [0, 0.630, -0.222], [0.046, 0.042, 0.042], RED, { d: 0.7 });
    for (const s of [-1, 1]) { k.tube(GAG_B, [[0, 0.598, -0.225], [s * 0.080, 0.572, -0.245], [s * 0.170, 0.585, -0.215], [s * 0.215, 0.655, -0.180]], [0.034, 0.042, 0.028, 0.006], TASH, { n: 6, sides: 6 }); k.ball(GAG_B, [s * 0.070, 0.550, -0.250], [0.062, 0.022, 0.026], FOAM, { d: 0.5 }); }
    k.ball(GAG_A, [0, 0.765, 0.02], [0.232, 0.185, 0.218], STEEL, { d: 1.1, bend: (v) => { if (v.y < 0) v.y *= 0.12; } }); k.ring(GAG_A, [0, 0.758, 0.02], 0.236, 0.018, STEEL, { n: 14, sides: 5 }); for (const s of [-1, 1]) k.tube(GAG_A, [[s * 0.225, 0.775, -0.04], [s * 0.30, 0.785, -0.02], [s * 0.30, 0.785, 0.06], [s * 0.225, 0.775, 0.08]], 0.014, STEEL, { n: 5, sides: 4 });
    const holes = rig.fine ? 14 : 7; for (let i = 0; i < holes; i++) { const e = i % 2 ? 0.92 : 0.42, a = i / holes * Math.PI * 2; k.ball(GAG_A, [Math.cos(a) * Math.cos(e) * 0.230, 0.768 + Math.sin(e) * 0.183, 0.02 + Math.sin(a) * Math.cos(e) * 0.216], 0.021, INK, { d: 0.3 }); }
    return { neck: [0, 0.40, 0], a: { at: [0, 0.76, 0.02], pop: 0.5, wob: 0.30, tilt: 0.15, twirl: 3.1, on: { crash: 1, air: 0.45, caught: 1 } }, b: { at: [0, 0.60, -0.21], wob: 0.6, flap: 0.22, grow: 0.30, on: { honk: 1, boost: 0.5, crash: 0.6 } }, chug: 1, tipsy: 1 };
  },
  (k, rig) => { // Swampgas Moss: everything you have heard is true, and it lingers
    const GOO = m(0.155, 0.215, 0.050, 0.28), SPOT = m(0.075, 0.115, 0.028, 0.4), DEEP = m(0.085, 0.13, 0.032, 0.4), CAN = m(0.10, 0.20, 0.50, 0.3, 0.3), TOOTH = m(0.70, 0.62, 0.26, 0.5), WART = m(0.34, 0.38, 0.09, 0.4);
    k.ball(BODY, [0, 0.16, 0.02], [0.290, 0.23, 0.205], GOO, { d: 1 }); k.ball(GUT, [0, 0.150, -0.075], [0.235, 0.175, 0.170], GOO, { d: 1 }); k.ball(GUT, [0, 0.110, -0.240], [0.020, 0.024, 0.012], SPOT, { d: 0.4 }); k.ball(HEAD, [0, 0.53, 0.0], [0.275, 0.34, 0.225], GOO, { d: 1.35, bend: (v) => { const t = v.y / 0.34; v.x *= 1 - 0.18 * t; v.z *= 1 - 0.12 * t; v.x += 0.012 * Math.sin(v.y * 22); } }); k.arm(1, rig, GOO, GOO, 0.058); k.fore(rig, GOO, GOO, 0.062, { tat: '#!' });
    for (const [x, y, z, r, c] of [[0.17, 0.44, 0.165, 0.045, SPOT], [-0.12, 0.60, 0.185, 0.055, SPOT], [-0.21, 0.40, 0.09, 0.040, SPOT], [0.10, 0.72, 0.150, 0.026, WART], [0.190, 0.545, -0.120, 0.024, WART], [-0.02, 0.41, 0.215, 0.036, SPOT]]) k.ball(HEAD, [x, y, z], [r, r, r * 0.7], c, { d: 0.45 });
    k.eyes(0.655, -0.165, 0.095, 0.072, DEEP, { half: 0.02, pupil: 0.44, odd: 0.86, bag: DEEP }); k.mouth(0.470, -0.205, 0.100, 0.040, { teeth: 0 }); for (const x of [-0.085, 0.030, 0.075]) k.tube(MOUTH, [[x, 0.525, -0.222], [x + 0.006, 0.480, -0.232]], [0.020, 0.003], TOOTH, { n: 2, sides: 4 });
    k.tube(GAG_A, [[0.045, 0.840, 0.03], [0.065, 0.965, 0.035]], 0.054, CAN, { n: 2, sides: 9 }); k.ring(GAG_A, [0.056, 0.905, 0.033], 0.053, 0.011, WHITE, { rot: [Math.PI / 2, 0.16, 0], n: 8, sides: 4 }); k.ball(GAG_A, [0.066, 0.970, 0.035], [0.050, 0.008, 0.050], STEEL, { d: 0.6 });
    for (let i = 0; i < 4; i++) { const a = i * 1.7, y = 0.78 + 0.07 * (i % 3); k.fly(GAG_B, [Math.cos(a) * 0.31, y, Math.sin(a) * 0.29], 0.020); }
    return { neck: [0, 0.28, 0], a: { at: [0.05, 0.84, 0.03], pop: 0.55, wob: 0.35, twirl: 4, tilt: 0.1, on: { crash: 1, air: 0.8, honk: 0.4 } }, b: { at: [0, 0.80, 0], orbit: 3.2, bobble: 0.03, grow: 0.25, on: { crash: 1, boost: 0.6, caught: 1 } }, goo: 1, gas: 1.35 };
  },
  (k, rig) => { // Bin Juice Barry: raccoon, beer hat, mullet, no fixed employer
    const FUR = m(0.20, 0.185, 0.17, 0.85), DARK = m(0.030, 0.027, 0.028, 0.8), PALE = m(0.62, 0.58, 0.50, 0.85), HAT = m(0.72, 0.42, 0.02, 0.3), RED = m(0.55, 0.045, 0.03, 0.3, 0.2), MUL = m(0.115, 0.048, 0.020, 0.9), BRUISE = m(0.15, 0.06, 0.20, 0.7);
    k.vest(FUR, 0.225); k.chest(0.325, -0.150, PALE); k.arm(1, rig, FUR, DARK, 0.048); k.fore(rig, FUR, DARK, 0.052, { cig: 1, bare: m(0.42, 0.26, 0.20, 0.8), tat: 'BIN' });
    k.ball(HEAD, [0, 0.64, 0.01], [0.265, 0.195, 0.19], FUR, { d: 1.2 }); for (const s of [-1, 1]) { k.tube(HEAD, [[s * 0.19, 0.60, 0], [s * 0.28, 0.565, 0.01], [s * 0.325, 0.51, 0.02]], [0.095, 0.060, 0.008], PALE, { n: 4, sides: 6 }); k.ball(HEAD, [s * 0.115, 0.665, -0.135], [0.098, 0.070, 0.062], s > 0 ? BRUISE : DARK, { rot: [0, 0, -s * 0.30], d: 0.7 }); }
    for (const x of [-0.13, -0.045, 0.045, 0.13]) k.tube(HEAD, [[x, 0.72, 0.170], [x * 1.15, 0.56, 0.235], [x * 1.3, 0.42, 0.215], [x * 1.35, 0.33, 0.265]], [0.060, 0.062, 0.050, 0.008], MUL, { n: 5, sides: 6 });
    k.ball(HEAD, [0, 0.585, -0.175], [0.095, 0.062, 0.095], PALE, { d: 0.75 }); k.ball(HEAD, [0, 0.622, -0.262], [0.036, 0.027, 0.024], INK, { d: 0.55 }); k.mouth(0.545, -0.232, 0.046, 0.028, { gold: 1 }); k.eyes(0.672, -0.165, 0.100, 0.050, DARK, { pupil: 0.46, half: 0.18, lidR: BRUISE });
    k.ball(GAG_A, [0, 0.770, 0.015], [0.225, 0.165, 0.205], HAT, { d: 1.0, bend: (v) => { if (v.y < 0) v.y *= 0.08; } }); k.ball(GAG_A, [0, 0.768, -0.01], [0.250, 0.013, 0.255], HAT, { d: 0.9 });
    for (const s of [-1, 1]) { k.tube(GAG_A, [[s * 0.265, 0.760, 0.02], [s * 0.265, 0.915, 0.02]], 0.055, RED, { n: 2, sides: 8 }); k.ring(GAG_A, [s * 0.265, 0.838, 0.02], 0.053, 0.014, WHITE, { n: 8, sides: 4 }); k.ball(GAG_A, [s * 0.265, 0.918, 0.02], [0.050, 0.008, 0.050], STEEL, { d: 0.5 }); k.tube(GAG_A, [[s * 0.265, 0.915, 0.0], [s * 0.285, 0.93, -0.12], [s * 0.235, 0.72, -0.235], [s * 0.055, 0.560, -0.275]], 0.010, WHITE, { n: 6, sides: 4 }); }
    for (let i = 0; i < 4; i++) { const t = i / 3; k.ball(GAG_B, [0.245, 0.15 + t * 0.42, 0.275 + Math.sin(t * 2.6) * 0.06], [0.085 - t * 0.025, 0.085, 0.082 - t * 0.025], i % 2 ? DARK : PALE, { d: 0.55 }); }
    return { neck: [0, 0.44, 0.01], a: { at: [0, 0.77, 0.01], pop: 0.45, wob: 0.25, twirl: 1.6, on: { crash: 1, air: 0.6, caught: 1 } }, b: { at: [0.22, 0.12, 0.24], of: BODY, wob: 0.45, wind: [0.04, 0.05, 0.12], puff: 0.75, on: { crash: 1, honk: 0.6, caught: 0.8 } } };
  },
  (k, rig) => { // Captain Scurvy: lobster, barred from every port, covered in things that itch
    const SH = m(0.110, 0.075, 0.190, 0.34), DK = m(0.045, 0.030, 0.090, 0.42), BELLY = m(0.46, 0.33, 0.36, 0.6), TIP = m(0.62, 0.20, 0.13, 0.4), BARN = m(0.56, 0.54, 0.46, 0.9), RASH = m(0.52, 0.10, 0.12, 0.6), HAT = m(0.050, 0.026, 0.016, 0.85), TRIM = m(0.60, 0.42, 0.10, 0.5), BONE = m(0.70, 0.66, 0.56, 0.6), PATCH = m(0.30, 0.10, 0.045, 0.8);
    for (let i = 0; i < 4; i++) k.ball(BODY, [0, 0.03 + i * 0.105, 0.01], [0.205 - i * 0.012, 0.078, 0.165 - i * 0.008], i % 2 ? DK : SH, { d: 0.85 }); k.ball(GUT, [0, 0.165, -0.085], [0.150, 0.150, 0.105], BELLY, { d: 0.8 }); for (const [x, y] of [[-0.06, 0.20], [0.03, 0.23], [0.07, 0.14], [-0.02, 0.12]]) k.ball(GUT, [x, y, -0.185 + Math.abs(x) * 0.3], [0.016, 0.016, 0.010], RASH, { d: 0.35 }); k.arm(1, rig, DK, SH, 0.040, { claw: [SH, TIP] }); k.fore(rig, SH, SH, 0.058, { claw: [SH, TIP], tat: 'NO', ink: BONE });
    k.ball(HEAD, [0, 0.62, 0.02], [0.195, 0.225, 0.20], SH, { d: 1.2, bend: (v) => { const t = v.y / 0.225; v.x *= 1 + 0.12 * t; v.z += t > 0 ? -0.03 * t : 0; } }); for (const [y, w] of [[0.60, 0.200], [0.50, 0.170]]) k.tube(HEAD, [[-w * 0.9, y, 0.11], [0, y - 0.02, 0.222], [w * 0.9, y, 0.11]], 0.020, DK, { n: 6, sides: 4 });
    for (const [x, y, z, r] of [[0.150, 0.555, 0.135, 0.042], [0.105, 0.520, 0.180, 0.030], [-0.135, 0.690, 0.150, 0.038], [-0.185, 0.590, 0.02, 0.032]]) { k.tube(HEAD, [[x * 0.92, y, z * 0.92], [x * 1.08, y + 0.004, z * 1.08 + r * 0.7]], [r * 1.15, r * 0.55], BARN, { n: 1, sides: 6 }); }
    k.eyes(0.665, -0.150, 0.092, 0.070, DK, { only: -1, pupil: 0.40, half: 0.25, bag: RASH }); k.ball(HEAD, [0.092, 0.665, -0.172], [0.074, 0.066, 0.030], PATCH, { d: 0.75, box: 0.5 }); for (const [x, y] of [[0.045, 0.705], [0.140, 0.700], [0.050, 0.630], [0.135, 0.625]]) k.ink(HEAD, 'X', [x, y, -0.206], F, U, 0.028, BONE, 0.007); k.tube(HEAD, [[0.14, 0.705, -0.165], [-0.02, 0.765, -0.185], [-0.20, 0.780, -0.02], [-0.10, 0.770, 0.19], [0.13, 0.730, 0.19], [0.222, 0.690, 0.0], [0.150, 0.675, -0.135]], 0.010, INK, { n: 9, sides: 4 });
    k.mouth(0.525, -0.182, 0.080, 0.044, { teeth: 0, gold: 1 }); k.ball(MOUTH, [-0.050, 0.548, -0.205], [0.016, 0.022, 0.012], BONE, { d: 0.4, box: 0.5 }); k.tube(HEAD, [[0.045, 0.510, -0.195], [0.150, 0.485, -0.270]], 0.006, BONE, { n: 1, sides: 4 }); for (const t of [0.5, 0.7, 0.9]) k.card(HEAD, [0.045 + 0.105 * t, 0.510 - 0.025 * t, -0.195 - 0.075 * t - 0.007], [-0.25, 0.97, 0], [0.97, 0.25, 0], 0.050 * (1.2 - t * 0.6), 0.009, BONE);
    for (const s of [-1, 1]) k.tube(GAG_A, rig.open ? [[s * 0.06, 0.755, -0.165], [s * 0.17, 0.84, -0.26], [s * 0.36, 0.90, -0.10], [s * 0.50, 0.80, 0.26]] : [[s * 0.06, 0.755, -0.165], [s * 0.15, 0.81, -0.24], [s * 0.25, 0.80, -0.04], [s * 0.28, 0.70, 0.28]], [0.019, 0.014, 0.010, 0.005], TIP, { n: 7, sides: 5 });
    // a tricorn that has been slept in: three turned-up brims round a low crown
    k.ball(GAG_B, [0, 0.830, 0.02], [0.165, 0.100, 0.160], HAT, { d: 0.9 }); for (const [a, l] of [[0, 0.235], [2.094, 0.225], [4.189, 0.225]]) { const at = (t, h, r) => { const b = a + 0.0 + t; return [Math.sin(b) * r, h, 0.02 + Math.cos(b) * r]; }; k.tube(GAG_B, [at(-1.047, 0.800, l + 0.035), at(-0.5, 0.855, 0.185), at(0, 0.875, 0.165), at(0.5, 0.855, 0.185), at(1.047, 0.800, l + 0.035)], [0.018, 0.062, 0.078, 0.062, 0.018], HAT, { n: 6, sides: 5, flat: 0.5 }); k.tube(GAG_B, [at(-1.0, 0.822, l + 0.02), at(-0.5, 0.905, 0.200), at(0, 0.940, 0.180), at(0.5, 0.905, 0.200), at(1.0, 0.822, l + 0.02)], 0.009, TRIM, { n: 6, sides: 4 }); }
    return { neck: [0, 0.42, 0.01], a: { at: [0, 0.755, -0.15], pop: 0.02, wob: 0.6, wind: [0.05, 0.12, 0.08] }, b: { at: [0, 0.80, 0.02], pop: 0.5, wob: 0.22, tilt: 0.09, twirl: 6.28, on: { crash: 1, air: 0.7, honk: 0.5, caught: 1 } } };
  },
  (k, rig) => { // Nana Nitrous: perm, cigar, biker leathers, somebody else's teeth
    const SKIN = m(0.52, 0.29, 0.18, 0.6), FOLD = m(0.34, 0.16, 0.10, 0.7), HAIR = m(0.33, 0.21, 0.58, 0.8), HI = m(0.48, 0.35, 0.72, 0.8), LEA = m(0.022, 0.022, 0.027, 0.32), LIP = m(0.55, 0.02, 0.07, 0.35), SHADOW = m(0.05, 0.24, 0.36, 0.5);
    k.ball(BODY, [0, 0.16, 0.01], [0.215, 0.225, 0.165], LEA, { d: 0.95 }); k.ball(GUT, [0, 0.230, -0.105], [0.095, 0.115, 0.075], SKIN, { d: 0.7 }); k.ink(BODY, 'BAD', [0, 0.27, 0.186], B, U, 0.085, WHITE, 0.018); const st = rig.fine ? 8 : 4; for (let i = 0; i < st; i++) { const s = i % 2 ? 1 : -1, j = i >> 1; k.ball(BODY, [s * (0.120 + j * 0.026), 0.365 - j * 0.014, -0.075 + j * 0.030], 0.016, STEEL, { d: 0.35 }); } k.arm(1, rig, SKIN, SKIN, 0.042); k.fore(rig, SKIN, SKIN, 0.046, { cig: 2, tat: 'BINGO' });
    k.ball(HEAD, [0, 0.545, -0.075], [0.160, 0.160, 0.135], SKIN, { d: 1.05 }); k.ball(HEAD, [0, 0.522, -0.222], [0.036, 0.034, 0.034], m(0.62, 0.24, 0.17, 0.6), { d: 0.55 }); k.ball(HEAD, [0.075, 0.470, -0.185], [0.012, 0.012, 0.012], FOLD, { d: 0.35 }); for (const s of [-1, 1]) { k.ring(HEAD, [s * 0.072, 0.572, -0.220], 0.060, 0.012, INK, { rot: [0, -s * 0.18, 0], n: 10, sides: 4 }); k.tube(HEAD, [[s * 0.050, 0.500, -0.205], [s * 0.085, 0.465, -0.185], [s * 0.080, 0.435, -0.165]], 0.006, FOLD, { n: 3, sides: 4 }); }
    k.eyes(0.572, -0.176, 0.070, 0.044, SHADOW, { pupil: 0.48, half: 0.28 }); k.ball(HEAD, [0, 0.450, -0.180], [0.078, 0.030, 0.026], LIP, { d: 0.7 }); k.mouth(0.450, -0.196, 0.052, 0.026, { teeth: 0 });
    k.ball(GAG_A, [0, 0.710, 0.045], [0.300, 0.255, 0.265], HAIR, { d: 1.1 }); const n = rig.fine ? 13 : 7; for (let i = 0; i < n; i++) { const t = (i + 0.5) / n, e = Math.asin(1 - 1.55 * t), a = i * 2.39996, x = Math.cos(a) * Math.cos(e), z = Math.sin(a) * Math.cos(e); if (z < -0.55 && e < 0.35) continue; k.ball(GAG_A, [x * 0.270, 0.715 + Math.sin(e) * 0.225, 0.045 + z * 0.235], [0.098, 0.088, 0.092], i % 2 ? HI : HAIR, { d: 0.6 }); }
    k.ball(GAG_B, [0, 0.468, -0.155], [0.062, 0.020, 0.044], WHITE, { box: 0.4, d: 0.6 }); k.ball(GAG_B, [0, 0.430, -0.155], [0.059, 0.018, 0.044], WHITE, { box: 0.4, d: 0.6 }); k.ball(GAG_B, [0, 0.449, -0.143], [0.068, 0.048, 0.036], TONGUE, { d: 0.6 });
    return { neck: [0, 0.38, -0.03], a: { at: [0, 0.56, 0.02], pop: 0.10, wob: 0.34, jelly: 2.2, puff: 0.16, on: { boost: 1, crash: 0.8, air: 0.6 } }, b: { at: [0, 0.449, -0.14], out: [0.05, -0.05, -0.24], twirl: 1.2, grow: 0.5, on: { crash: 1, honk: 0.8, caught: 1 } }, small: 1, lead: 0.05 };
  },
  (k, rig) => { // Pickled Pete: gherkin, drunk since the jar, wearing his own boxers as a crash helmet
    const SKN = m(0.215, 0.300, 0.055, 0.35), LT = m(0.36, 0.43, 0.12, 0.4), PANT = m(0.76, 0.73, 0.66, 0.85), RED = m(0.60, 0.05, 0.06, 0.7), HEART = m(0.72, 0.08, 0.14, 0.7), NOSE = m(0.60, 0.10, 0.07, 0.4);
    k.vest(SKN, 0.200); k.chest(0.325, -0.150); k.arm(1, rig, SKN, SKN, 0.042); k.fore(rig, SKN, SKN, 0.046, { can: m(0.60, 0.40, 0.05, 0.3, 0.3), tat: 'JAR' });
    const lean = (v) => { v.x += 0.045 * (v.y / 0.28) ** 2; }; k.ball(HEAD, [0, 0.67, 0], [0.175, 0.270, 0.170], SKN, { d: 1.2, bend: lean }); const bumps = rig.fine ? 10 : 5; for (let i = 0; i < bumps; i++) { const a = i * 2.4 + 0.5, y = -0.20 + 0.22 * i / bumps, s = Math.sqrt(1 - (y / 0.27) ** 2), x = Math.cos(a) * s * 0.172, z = Math.sin(a) * s * 0.166; if (z < -0.08) continue; k.ball(HEAD, [x + 0.02, 0.67 + y, z], 0.026, LT, { d: 0.38 }); }
    k.eyes(0.665, -0.146, 0.070, 0.064, SKN, { pupil: 0.34, cross: 0.34, odd: 1.12, half: 0.10, bag: LT }); k.ball(HEAD, [0.004, 0.600, -0.180], [0.042, 0.038, 0.038], NOSE, { d: 0.6 }); k.mouth(0.530, -0.152, 0.062, 0.030, { gold: 1 });
    k.ball(GAG_A, [0.022, 0.800, 0], [0.215, 0.165, 0.205], PANT, { d: 1.05, bend: (v) => { if (v.y < 0) v.y *= 0.2; } }); k.ring(GAG_A, [0.015, 0.785, 0], 0.200, 0.030, RED, { sy: 0.96, n: 13, sides: 6 });
    k.heart(GAG_A, [-0.050, 0.868, -0.186], F, U, 0.070, HEART); k.heart(GAG_A, [0.110, 0.860, -0.180], F, U, 0.070, HEART); k.heart(GAG_A, [-0.040, 0.875, 0.190], B, U, 0.090, HEART); k.heart(GAG_A, [0.105, 0.850, 0.192], B, U, 0.080, HEART); k.heart(GAG_A, [-0.200, 0.850, 0.01], [0, 0, 1], U, 0.080, HEART); k.heart(GAG_A, [0.245, 0.850, 0.01], [0, 0, -1], U, 0.080, HEART);
    for (const s of [-1, 1]) { const X = 0.022 + s * 0.100, w = rig.open ? 1 : 0.45, at = (t) => [X + s * 0.085 * w * t * t, 0.890 + 0.230 * w * t, 0.05 * w * t]; k.tube(GAG_B, [at(0), at(0.5), at(1)], [0.090, 0.082, 0.098], PANT, { n: 3, sides: 9 }); k.tube(GAG_B, [at(0.82), at(1.02)], 0.103, RED, { n: 1, sides: 9 }); k.ball(GAG_B, at(1.03), [0.082, 0.010, 0.082], HAIRY, { d: 0.6, rot: [0.15, 0, -s * 0.5] }); }
    return { neck: [0, 0.44, 0], a: { at: [0.02, 0.80, 0], pop: 0.10, wob: 0.15, jelly: 1.2, on: { crash: 1, air: 0.7, boost: 0.6 } }, b: { at: [0.02, 0.90, 0], wob: 0.7, wind: [0, 0.35, 0.12], stretch: 0.35, on: { boost: 1, air: 1, crash: 0.8 } }, chug: 1, tipsy: 1 };
  },
  (k, rig) => { // Toe Rag: a gym sock, six weeks past its wash
    const WOOL = m(0.50, 0.52, 0.53, 0.95), SHADE = m(0.33, 0.35, 0.37, 0.95), RED = m(0.55, 0.045, 0.040, 0.9), BLUE = m(0.040, 0.115, 0.42, 0.9), CHECK = m(0.60, 0.36, 0.05, 0.9), TOE = m(0.62, 0.32, 0.20, 0.55), NAIL = m(0.80, 0.60, 0.05, 0.35), STINK = m(0.20, 0.34, 0.03, 0.9), HOLE = m(0.018, 0.018, 0.022, 0.9);
    // the leg: loose, wrinkled, with a baggy ribbed cuff round the bottom
    k.tube(BODY, [[0, 0.02, 0.02], [0.015, 0.16, 0.03], [-0.015, 0.30, 0.035], [0.01, 0.46, 0.04]], [0.200, 0.165, 0.150, 0.150], WOOL, { n: 6, sides: 12 }); k.ring(BODY, [0, 0.030, 0.02], 0.205, 0.045, SHADE, { n: 13, sides: 6 }); for (const [y, r, c, w] of [[0.165, 0.172, RED, 0.026], [0.235, 0.160, BLUE, 0.026], [0.355, 0.152, SHADE, 0.022]]) k.ring(BODY, [0, y, 0.032], r, w, c, { n: 12, sides: 5 }); k.arm(1, rig, WOOL, SHADE, 0.044); k.fore(rig, WOOL, SHADE, 0.056, { cig: 1, bands: [RED, BLUE] });
    // the foot: long and flat like any sock puppet, red over the toes, blue at the heel
    k.ball(HEAD, [0, 0.745, -0.02], [0.255, 0.130, 0.250], WOOL, { d: 1.2, box: 0.35 }); k.ball(HEAD, [0, 0.745, -0.165], [0.235, 0.112, 0.118], SHADE, { d: 1.0, box: 0.35 }); k.ball(HEAD, [0, 0.700, 0.165], [0.175, 0.135, 0.105], BLUE, { d: 0.9 }); k.ball(HEAD, [0, 0.625, -0.02], [0.225, 0.035, 0.210], MAW, { d: 0.8, box: 0.2 }); k.tube(HEAD, [[0, 0.44, 0.05], [0, 0.57, 0.08], [0, 0.68, 0.07]], [0.145, 0.150, 0.13], WOOL, { n: 4, sides: 9 });
    for (const e of [1, -1]) { const x = e * 0.262, X = [0, 0, e], z0 = e > 0 ? 0.085 : 0.02; k.card(HEAD, [x, 0.750, z0], [0, 0, -e], U, 0.150, 0.125, CHECK); for (const [y, z] of [[0.812, 0], [0.688, 0], [0.750, 0.075], [0.750, -0.075]]) k.card(HEAD, [x + e * 0.003, y, z0 + z], [0, 0, -e], U, z ? 0.045 : 0.010, z ? 0.010 : 0.045, HOLE); void X; }
    for (const [z, c] of [[0.045, RED], [0.100, BLUE]]) k.tube(HEAD, [[-0.215, 0.835, z], [-0.10, 0.876, z], [0.10, 0.876, z], [0.215, 0.835, z]], 0.017, c, { n: 5, sides: 4 });
    for (const [x, y, z, r] of [[0.170, 0.800, 0.140, 0.040], [-0.215, 0.735, 0.105, 0.034]]) { k.ball(HEAD, [x, y, z], [r, r, r], HOLE, { d: 0.5 }); } k.ball(BODY, [0.095, 0.100, 0.165], [0.036, 0.044, 0.020], HOLE, { d: 0.5 });
    for (const [x, c] of [[-0.135, WHITE], [0.010, GOLD], [0.125, WHITE]]) k.ball(HEAD, [x, 0.600, -0.195 + Math.abs(x) * 0.3], [0.032, 0.034, 0.020], c, { box: 0.6, d: 0.45 });
    k.ball(GAG_A, [0, 0.545, -0.04], [0.240, 0.058, 0.225], WOOL, { d: 1.0, box: 0.3 }); k.ball(GAG_A, [0, 0.545, -0.165], [0.220, 0.050, 0.110], SHADE, { d: 0.8, box: 0.3 }); k.ball(GAG_A, [0, 0.588, -0.04], [0.205, 0.030, 0.190], MAW, { d: 0.7 }); k.ball(GAG_A, [0, 0.610, -0.105], [0.100, 0.022, 0.120], TONGUE, { d: 0.7 });
    k.eyes(0.850, -0.150, 0.095, 0.064, WOOL, { pupil: 0.40, half: 0.26, odd: 1.18, bag: SHADE });
    // one toe out through a hole in the side
    k.ring(HEAD, [0.235, 0.735, -0.110], 0.062, 0.018, SHADE, { rot: [0, 1.35, 0], n: 9, sides: 4 }); k.tube(GAG_B, [[0.215, 0.735, -0.110], [0.285, 0.745, -0.130], [0.335, 0.765, -0.145]], [0.052, 0.058, 0.044], TOE, { n: 4, sides: 8 }); k.ball(GAG_B, [0.335, 0.798, -0.150], [0.042, 0.018, 0.038], NAIL, { d: 0.6, box: 0.5, rot: [0, 0.3, 0.25] });
    for (const [x, z] of [[-0.15, 0.10], [0.0, 0.14], [0.15, 0.08]]) { const h = rig.open ? 1 : 0.55, w = (t) => [x + 0.030 * Math.sin(t * 9 + x * 9), 0.890 + 0.20 * h * t, z]; k.tube(HEAD, [w(0), w(0.25), w(0.5), w(0.75), w(1)], [0.004, 0.012, 0.013, 0.012, 0.004], STINK, { n: 6, sides: 4 }); }
    return { neck: [0, 0.44, 0.04], a: { at: [0, 0.605, 0.15], hinge: -0.62, chat: 0.20, on: { crash: 1, honk: 1.15, air: 0.8, boost: 0.6, drift: 0.5, caught: 0.9 } }, b: { at: [0.225, 0.735, -0.11], wob: 1.1, grow: 0.25, flap: 0.25, on: { crash: 1, honk: 0.8, caught: 1, air: 0.7 } }, bob: 0.6, gas: 1.2 };
  },
  (k, rig) => { // Prickly Kev: cactus, cowboy hat, horseshoe moustache, thinks he is hard
    const CAC = m(0.085, 0.300, 0.115, 0.6), RIB = m(0.035, 0.145, 0.055, 0.6), SPINE = m(0.76, 0.68, 0.44, 0.5), HAT = m(0.34, 0.150, 0.045, 0.75), CROWN = m(0.24, 0.095, 0.028, 0.75), RED = m(0.55, 0.05, 0.04, 0.6), TASH = m(0.045, 0.020, 0.010, 0.85);
    k.vest(CAC, 0.225); for (const [x, y] of [[-0.05, 0.33], [0, 0.345], [0.05, 0.33], [-0.025, 0.29], [0.025, 0.29]]) k.tube(BODY, [[x, y, -0.145], [x * 1.4, y - 0.012, -0.205]], [0.008, 0.002], SPINE, { n: 1, sides: 4 }); k.chain(0.40, 0.125); k.arm(1, rig, CAC, CAC, 0.056); k.fore(rig, CAC, CAC, 0.066, { tat: 'MUM', spine: SPINE });
    k.ball(HEAD, [0, 0.630, 0], [0.205, 0.260, 0.185], CAC, { d: 1.3, bend: (v) => { const a = Math.atan2(v.z, v.x), f = v.z < -0.09 ? 0.25 : 1, g = 1 + 0.05 * f * Math.cos(a * 9); v.x *= g; v.z *= g; } });
    const n = rig.fine ? 14 : 6; for (let i = 0; i < n; i++) { const a = 0.35 + (i * 2.4) % 5.2 - 1.2, y = -0.18 + 0.32 * i / n, c = Math.sqrt(1 - (y / 0.27) ** 2), x = Math.cos(a) * c * 0.212, z = Math.abs(Math.sin(a)) * c * 0.190 - 0.04; k.tube(HEAD, [[x, 0.63 + y, z], [x * 1.26, 0.637 + y, z * 1.26 + 0.005]], [0.009, 0.002], SPINE, { n: 1, sides: 4 }); }
    k.eyes(0.690, -0.150, 0.082, 0.060, CAC, { pupil: 0.40, half: 0.34, bag: RIB }); k.ball(HEAD, [0, 0.615, -0.200], [0.036, 0.030, 0.034], RIB, { d: 0.5 }); k.mouth(0.510, -0.160, 0.056, 0.032, { gold: 1 }); k.tube(HEAD, [[-0.03, 0.510, -0.180], [-0.150, 0.490, -0.270]], 0.006, SPINE, { n: 1, sides: 4 });
    for (const s of [-1, 1]) k.tube(GAG_B, [[0, 0.578, -0.205], [s * 0.070, 0.575, -0.210], [s * 0.115, 0.520, -0.185], [s * 0.112, 0.430, -0.165], [s * 0.104, 0.370, -0.165]], [0.030, 0.042, 0.038, 0.036, 0.022], TASH, { n: 7, sides: 6 });
    const w = rig.open ? 1 : 0.80; k.ball(GAG_A, [0, 0.800, 0], [0.390 * w, 0.020, 0.330 * w], HAT, { d: 1.25, bend: (v) => { v.y += 0.55 * v.x * v.x - 0.30 * v.z * v.z; } }); k.ball(GAG_A, [0, 0.860, 0.005], [0.170, 0.125, 0.180], CROWN, { d: 1.05, bend: (v) => { if (v.y > 0) v.y -= 0.045 * Math.exp(-((v.x / 0.05) ** 2)); } }); k.ring(GAG_A, [0, 0.825, 0.005], 0.166, 0.020, RED, { sy: 1.05, n: 12, sides: 4 });
    return { neck: [0, 0.42, 0], a: { at: [0, 0.80, 0], pop: 0.75, wob: 0.25, twirl: 2.2, tilt: 0.08, wind: [0, 0.06, 0.05], on: { crash: 1, air: 0.9, caught: 1 } }, b: { at: [0, 0.578, -0.20], wob: 0.4, flap: 0.16, grow: 0.25, on: { honk: 1, boost: 0.7 } } };
  },
  (k, rig) => { // Admiral Blotto: jellyfish, diving helmet, topped up with lager
    const BRASS = m(0.50, 0.265, 0.055, 0.28, 0.75), DEEP = m(0.012, 0.030, 0.042, 0.12), LAGER = rig.clean ? m(0.05, 0.36, 0.42, 0.12) : m(0.80, 0.42, 0.020, 0.12), FOAM = m(0.86, 0.81, 0.68, 0.9), JEL = m(0.66, 0.24, 0.45, 0.22), PALE = m(0.76, 0.48, 0.64, 0.25), RED = m(0.66, 0.05, 0.04, 0.3), BOT = rig.clean ? m(0.42, 0.44, 0.46, 0.3, 0.7) : m(0.10, 0.055, 0.018, 0.15), LAB = m(0.70, 0.64, 0.48, 0.8);
    k.ball(BODY, [0, 0.335, 0.01], [0.245, 0.085, 0.205], BRASS, { box: 0.45, d: 1.0 }); for (const a of [-1.05, -0.35, 0.35, 1.05]) k.ball(BODY, [Math.sin(a) * 0.200, 0.350, 0.01 - Math.cos(a) * 0.195], 0.024, GOLD, { d: 0.4 }); k.ball(BODY, [0, 0.18, 0.02], [0.175, 0.15, 0.14], JEL, { d: 0.8 }); k.arm(1, rig, JEL, PALE, 0.044); k.fore(rig, JEL, PALE, 0.050, { can: m(0.72, 0.70, 0.62, 0.3, 0.3), tat: '$' });
    k.ball(HEAD, [0, 0.665, 0.02], [0.285, 0.275, 0.265], BRASS, { d: 1.45, bend: (v) => { if (v.z < -0.165) v.z = -0.165 + (v.z + 0.165) * 0.1; } }); k.ball(HEAD, [0, 0.665, -0.150], [0.200, 0.200, 0.020], DEEP, { d: 0.9 }); k.ball(HEAD, [0, 0.655, -0.156], [0.196, 0.190, 0.020], LAGER, { d: 1.0, bend: (v) => { if (v.y > 0.075) v.y = 0.075; } }); k.ring(HEAD, [0, 0.665, -0.172], 0.202, 0.030, GOLD, { rot: [0, 0, 0], n: 17, sides: 5 });
    for (const s of [-1, 1]) k.ball(HEAD, [s * 0.290, 0.665, 0.03], [0.036, 0.080, 0.080], GOLD, { d: 0.7 }); k.tube(HEAD, [[0, 0.90, 0.03], [0, 0.965, 0.03]], [0.066, 0.058], GOLD, { n: 2, sides: 8 });
    k.ball(HEAD, [0, 0.655, -0.165], [0.150, 0.115, 0.045], JEL, { d: 0.9 }); for (let i = -2; i <= 2; i++) k.ball(HEAD, [i * 0.058, 0.560 + Math.abs(i) * 0.006, -0.172], [0.036, 0.034, 0.030], i % 2 ? PALE : JEL, { d: 0.45 });
    k.eyes(0.675, -0.196, 0.064, 0.046, JEL, { pupil: 0.44, big: 1.12, half: 0.10, odd: 1.15 }); k.ball(HEAD, [0, 0.632, -0.215], [0.028, 0.026, 0.024], RED, { d: 0.55 }); k.mouth(0.588, -0.205, 0.036, 0.024, { teeth: 0 });
    for (const [x, r] of [[-0.140, 0.040], [-0.070, 0.050], [0.005, 0.044], [0.075, 0.052], [0.142, 0.038]]) k.ball(GAG_A, [x, 0.745 + r * 0.15, -0.178], [r, r * 0.75, 0.030], FOAM, { d: 0.55 });
    k.tube(BODY, [[0.03, 0.18, 0.255], [0.03, 0.45, 0.255], [0.03, 0.56, 0.255], [0.03, 0.66, 0.255]], [0.092, 0.092, 0.040, 0.034], BOT, { n: 5, sides: 9 }); if (!rig.clean) k.card(BODY, [0.03, 0.34, 0.352], B, U, 0.150, 0.110, LAB); if (!rig.clean) k.ink(BODY, 'XXX', [0.03, 0.34, 0.356], B, U, 0.060, INK, 0.013); k.tube(BODY, [[0.03, 0.66, 0.255], [0.10, 0.74, 0.27], [0.23, 0.70, 0.16]], 0.016, RED, { n: 5, sides: 5 });
    for (const [x, y, z, r] of [[0, 0.955, 0.03, 0.048], [0.044, 0.935, 0.05, 0.032], [-0.042, 0.935, 0.01, 0.036]]) k.ball(GAG_B, [x, y, z], r, FOAM, { d: 0.6 });
    return { neck: [0, 0.38, 0.01], a: { at: [0, 0.735, -0.178], wob: 1.0, slosh: 1, grow: 0.25, on: { crash: 1, boost: 0.5, air: 1, caught: 0.6 } }, b: { at: [0, 0.93, 0.03], pop: 0.75, grow: 0.6, wob: 0.4, on: { crash: 1, honk: 1, boost: 0.7, caught: 1, air: 0.5 } }, goo: 0.6, tipsy: 1, chug: 1 };
  },
  (k, rig) => { // Methane Morag: highland cow, punk, borrowed a traffic cone
    const FUR = m(0.44, 0.165, 0.030, 0.9), LITE = m(0.60, 0.270, 0.065, 0.9), DARK = m(0.24, 0.075, 0.016, 0.9), HORN = m(0.68, 0.58, 0.40, 0.4), MUZ = m(0.64, 0.36, 0.26, 0.6), HOOF = m(0.05, 0.035, 0.03, 0.5), LEA = m(0.022, 0.022, 0.027, 0.32), CONE = m(0.86, 0.16, 0.02, 0.5);
    k.ball(BODY, [0, 0.175, 0.01], [0.250, 0.245, 0.200], LEA, { d: 1.0 }); k.ball(GUT, [0, 0.200, -0.120], [0.115, 0.170, 0.105], LITE, { d: 0.8 }); k.ink(BODY, 'MOO', [0, 0.27, 0.212], B, U, 0.095, WHITE, 0.02); const sp = rig.fine ? 6 : 4; for (let i = 0; i < sp; i++) { const s = i % 2 ? 1 : -1, j = i >> 1; k.tube(BODY, [[s * (0.150 + j * 0.030), 0.370 - j * 0.020, 0.01], [s * (0.170 + j * 0.036), 0.440 - j * 0.024, 0.01]], [0.024, 0.002], STEEL, { n: 1, sides: 5 }); } k.arm(1, rig, LEA, HOOF, 0.060); k.fore(rig, FUR, HOOF, 0.064, { spike: 1 });
    k.ball(HEAD, [0, 0.650, 0.01], [0.210, 0.195, 0.195], FUR, { d: 1.1 }); k.ball(HEAD, [0, 0.545, -0.150], [0.150, 0.100, 0.125], MUZ, { d: 0.9 });
    for (const s of [-1, 1]) { k.ball(HEAD, [s * 0.062, 0.580, -0.262], [0.026, 0.032, 0.018], HOOF, { d: 0.5 }); k.tube(HEAD, [[s * 0.17, 0.690, 0.02], [s * 0.27, 0.665, 0.03], [s * 0.335, 0.590, 0.03]], [0.050, 0.060, 0.012], DARK, { n: 4, sides: 5 });
      k.tube(HEAD, rig.open ? [[s * 0.12, 0.780, 0.02], [s * 0.27, 0.815, 0.0], [s * 0.40, 0.90, -0.03], [s * 0.43, 1.06, -0.05]] : [[s * 0.12, 0.780, 0.02], [s * 0.225, 0.800, 0.0], [s * 0.300, 0.840, -0.03], [s * 0.315, 0.930, -0.05]], [0.050, 0.044, 0.032, 0.007], HORN, { n: 6, sides: 7 }); }
    k.ring(HEAD, [0, 0.522, -0.275], 0.042, 0.011, GOLD, { rot: [0.2, 0, 0], n: 10, sides: 5 }); k.mouth(0.472, -0.232, 0.066, 0.034); k.eyes(0.700, -0.150, 0.090, 0.066, DARK, { pupil: 0.36, half: 0.38 });
    const n = rig.fine ? 8 : 6; for (let i = 0; i < n; i++) { const t = i / (n - 1) * 2 - 1, x = t * 0.165, l = 0.660 + 0.03 * ((i * 7) % 3) - 0.03 * (1 - t * t); k.tube(GAG_A, [[x * 0.55, 0.858, 0.05], [x * 0.95, 0.845, -0.100 + 0.05 * t * t], [x * 1.15, 0.765, -0.235 + 0.09 * t * t], [x * 1.12, l, -0.248 + 0.10 * t * t]], [0.046, 0.058, 0.044, 0.008], i % 2 ? LITE : FUR, { n: 5, sides: 5 }); }
    const cx = rig.open ? 0.43 : 0.31, cy = rig.open ? 0.96 : 0.83, cz = -0.045, h = rig.open ? 0.30 : 0.20; k.tube(GAG_B, [[cx, cy, cz], [cx + h * 0.10, cy + h, cz]], [0.085, 0.018], CONE, { n: 2, sides: 9 }); k.tube(GAG_B, [[cx + h * 0.045, cy + h * 0.45, cz], [cx + h * 0.065, cy + h * 0.65, cz]], [0.060, 0.047], WHITE, { n: 1, sides: 9 }); k.ball(GAG_B, [cx, cy, cz], [0.115, 0.014, 0.115], CONE, { box: 0.8, d: 0.6 });
    return { neck: [0, 0.42, 0.01], a: { at: [0, 0.850, -0.02], hinge: 1.45, wob: 0.25, blow: 0.18, on: { crash: 1.1, air: 0.95, honk: 0.55, caught: 0.85, drift: 0.4 } }, b: { at: [cx, cy, cz], pop: 0.35, wob: 0.6, twirl: 3, on: { crash: 1, air: 0.8, caught: 1 } }, bob: 0.4, gas: 1.6 };
  },
  (k, rig) => { // Grotty Harold: eighty-four, string vest, toupee on approval
    const SKIN = m(0.60, 0.325, 0.205, 0.55), FOLD = m(0.40, 0.180, 0.110, 0.7), HAIR = m(0.72, 0.71, 0.68, 0.8), RUG = m(0.22, 0.075, 0.018, 0.75), RUG2 = m(0.36, 0.140, 0.040, 0.75), NOSE = m(0.62, 0.20, 0.13, 0.5);
    k.vest(SKIN, 0.230, 1); k.chest(0.330, -0.150, HAIR); k.chain(0.405, 0.125); k.arm(1, rig, SKIN, SKIN, 0.046); k.fore(rig, SKIN, SKIN, 0.050, { cig: 2, tat: '$' });
    k.ball(HEAD, [0, 0.640, -0.010], [0.185, 0.240, 0.180], SKIN, { d: 1.25, bend: (v) => { if (v.y < 0) v.x *= 1 + 0.16 * (-v.y / 0.24); } }); for (const s of [-1, 1]) { k.ball(HEAD, [s * 0.115, 0.500, -0.110], [0.080, 0.075, 0.070], SKIN, { d: 0.65 }); k.ball(HEAD, [s * 0.215, 0.640, 0.02], [0.034, 0.078, 0.056], SKIN, { d: 0.7 }); for (const j of [-1, 0, 1]) k.tube(HEAD, [[s * 0.235, 0.645 + j * 0.018, 0.0], [s * 0.310, 0.655 + j * 0.045, -0.015]], [0.008, 0.002], HAIR, { n: 1, sides: 4 }); k.tube(HEAD, [[s * 0.060, 0.590, -0.195], [s * 0.115, 0.550, -0.180], [s * 0.120, 0.490, -0.175]], 0.007, FOLD, { n: 3, sides: 4 }); }
    for (const [y, w] of [[0.792, 0.075], [0.765, 0.100]]) k.tube(HEAD, [[-w, y - 0.012, -0.148], [0, y, -0.172], [w, y - 0.012, -0.148]], [0.003, 0.008, 0.003], FOLD, { n: 4, sides: 4 }); k.ball(HEAD, [-0.110, 0.780, -0.110], [0.018, 0.014, 0.012], FOLD, { d: 0.35 }); k.ball(HEAD, [0.06, 0.72, 0.165], [0.024, 0.020, 0.012], FOLD, { d: 0.35 }); k.tube(HEAD, [[-0.17, 0.60, 0.09], [0, 0.565, 0.175], [0.17, 0.60, 0.09]], [0.030, 0.038, 0.030], HAIR, { n: 6, sides: 5 });
    k.eyes(0.680, -0.160, 0.078, 0.054, SKIN, { pupil: 0.42, half: 0.12, bag: FOLD, browMat: HAIR, browR: 0.026 }); k.ball(HEAD, [0, 0.605, -0.225], [0.054, 0.058, 0.056], NOSE, { d: 0.8 }); k.mouth(0.500, -0.186, 0.066, 0.036, { teeth: 0 });
    k.ball(GAG_A, [0.020, 0.860, 0.005], [0.200, 0.070, 0.190], RUG, { d: 1.0, rot: [0, 0, -0.16], bend: (v) => { if (v.y < 0) v.y *= 0.3; } }); for (const [x, z, a] of [[-0.09, -0.15, 0.4], [0.02, -0.175, 0], [0.13, -0.14, -0.4]]) k.tube(GAG_A, [[x * 0.4, 0.915, 0.05], [x, 0.905, -0.10], [x * 1.3, 0.850, z - 0.03]], [0.040, 0.052, 0.012], RUG2, { n: 4, sides: 5 }); k.tube(GAG_A, [[0.03, 0.90, 0.12], [0.07, 0.945, 0.19], [0.05, 0.915, 0.26]], [0.050, 0.035, 0.006], RUG2, { n: 4, sides: 5 });
    k.ball(GAG_B, [0, 0.522, -0.180], [0.070, 0.020, 0.036], WHITE, { box: 0.4, d: 0.6 }); k.ball(GAG_B, [0, 0.482, -0.180], [0.066, 0.018, 0.036], WHITE, { box: 0.4, d: 0.6 }); k.ball(GAG_B, [0, 0.502, -0.166], [0.076, 0.050, 0.032], TONGUE, { d: 0.6 });
    return { neck: [0, 0.40, 0], a: { at: [0.02, 0.850, 0.12], pop: 0.7, hinge: 0.5, twirl: 2.5, blow: -0.25, wob: 0.2, on: { crash: 1, boost: 0.8, air: 1, caught: 1 } }, b: { at: [0, 0.502, -0.17], out: [0.05, -0.08, -0.30], twirl: 2, grow: 0.45, on: { crash: 1, honk: 0.85, caught: 1 } }, bob: 0.3, gas: 1 };
  },
  (k, rig) => { // Windbag Wayne: accordion, lounge act, two residencies, both revoked
    const WOOD = m(0.225, 0.030, 0.045, 0.28), PLEAT = m(0.62, 0.50, 0.30, 0.8), FOLD = m(0.30, 0.055, 0.065, 0.7), HAIR = m(0.016, 0.016, 0.022, 0.18), SHINE = m(0.10, 0.11, 0.15, 0.2), SHIRT = m(0.70, 0.17, 0.035, 0.7), FLO = m(0.80, 0.58, 0.16, 0.7), CHEST = m(0.60, 0.42, 0.26, 0.6), SHAD = m(0.14, 0.24, 0.46, 0.5);
    k.ball(BODY, [0, 0.140, 0.01], [0.250, 0.170, 0.180], SHIRT, { box: 0.3, d: 0.95 }); k.ball(GUT, [0, 0.150, -0.100], [0.095, 0.125, 0.100], CHEST, { d: 0.75 }); k.chest(0.215, -0.198); for (const [x, y, z] of [[-0.17, 0.13, -0.145], [0.18, 0.20, -0.12], [0.12, 0.17, 0.165], [-0.11, 0.12, 0.170], [0.0, 0.23, 0.165]]) k.ball(BODY, [x, y, z], [0.036, 0.036, 0.020], FLO, { d: 0.45 }); k.arm(1, rig, SHIRT, CHEST, 0.050); k.fore(rig, SHIRT, CHEST, 0.054, { cig: 2, spots: FLO });
    const n = 5; for (let i = 0; i < n; i++) { const y = 0.300 + i * 0.105; k.ball(HEAD, [0, y, 0.01], [0.238, 0.046, 0.172], PLEAT, { box: 0.55, d: 0.9 }); if (i < n - 1) k.ball(HEAD, [0, y + 0.052, 0.01], [0.206, 0.024, 0.146], FOLD, { box: 0.6, d: 0.7 }); }
    k.ball(HEAD, [0, 0.830, 0.01], [0.245, 0.060, 0.175], WOOD, { box: 0.75, d: 0.9 }); k.ball(HEAD, [0, 0.790, 0.01], [0.250, 0.014, 0.180], GOLD, { box: 0.72, d: 0.7 }); for (const s of [-1, 1]) k.ball(HEAD, [s * 0.232, 0.645, -0.03], [0.022, 0.135, 0.060], HAIR, { box: 0.3, d: 0.7 });
    k.eyes(0.665, -0.165, 0.094, 0.070, SHAD, { pupil: 0.38, half: 0.06, bag: FOLD }); k.ball(HEAD, [0, 0.592, -0.192], [0.040, 0.036, 0.040], GOLD, { d: 0.6 }); k.tube(HEAD, [[-0.085, 0.535, -0.185], [0, 0.550, -0.200], [0.085, 0.535, -0.185]], [0.004, 0.016, 0.004], HAIR, { n: 4, sides: 5 }); k.mouth(0.460, -0.170, 0.078, 0.046, { gold: 1 });
    k.ball(GAG_A, [0, 0.885, 0.03], [0.235, 0.070, 0.190], HAIR, { d: 1.0, bend: (v) => { if (v.y < 0) v.y *= 0.3; } }); k.tube(GAG_A, [[-0.15, 0.905, -0.10], [0.0, 0.945, -0.165], [0.15, 0.915, -0.13]], [0.050, 0.080, 0.046], HAIR, { n: 6, sides: 8 }); k.tube(GAG_A, [[-0.10, 0.965, -0.135], [0.0, 1.005, -0.165], [0.08, 0.985, -0.14]], [0.004, 0.018, 0.004], SHINE, { n: 4, sides: 4 }); k.tube(GAG_A, [[0, 0.90, 0.17], [0, 0.84, 0.225], [0, 0.76, 0.225]], [0.080, 0.070, 0.020], HAIR, { n: 4, sides: 7 });
    k.ring(GAG_B, [0, 0.245, -0.110], 0.105, 0.010, GOLD, { rot: [1.05, 0, 0], n: 12, sides: 4 }); k.ball(GAG_B, [0, 0.155, -0.215], [0.036, 0.036, 0.012], GOLD, { d: 0.6 });
    return { neck: [0, 0.255, 0.01], a: { at: [0, 0.870, 0.20], hinge: 0.85, wob: 0.15, blow: -0.10, on: { boost: 0.9, crash: 1, air: 0.7, caught: 0.6 } }, b: { at: [0, 0.29, -0.06], of: BODY, wob: 0.9, wind: [0, 0.1, 0.2], twirl: 0.4, on: { crash: 1, honk: 0.5 } }, bellows: 1 };
  },
  (k, rig) => { // Mount Arsuvius: had the chilli, regrets the chilli, came prepared
    const ROCK = m(0.205, 0.095, 0.065, 0.85), LIGHT = m(0.330, 0.160, 0.105, 0.85), LAVA = m(0.95, 0.24, 0.010, 0.35), HOT = m(1.0, 0.66, 0.10, 0.3), SHIRT = m(0.030, 0.290, 0.320, 0.8), FLO = m(0.80, 0.62, 0.22, 0.8), PAPER = m(0.84, 0.83, 0.79, 0.95), SWEAT = m(0.45, 0.70, 0.80, 0.08), BAG = m(0.075, 0.032, 0.025, 0.8);
    k.ball(BODY, [0, 0.150, 0.01], [0.245, 0.215, 0.190], SHIRT, { d: 0.95 }); k.ball(GUT, [0, 0.140, -0.080], [0.175, 0.155, 0.140], SHIRT, { d: 0.9 }); for (const [p, x, y, z] of [[GUT, -0.09, 0.18, -0.185], [GUT, 0.08, 0.10, -0.195], [BODY, 0.15, 0.24, 0.135], [BODY, -0.13, 0.18, 0.165], [BODY, 0.02, 0.27, 0.165]]) k.ball(p, [x, y, z], [0.038, 0.038, 0.022], FLO, { d: 0.45 }); k.arm(1, rig, SHIRT, ROCK, 0.054); k.fore(rig, ROCK, ROCK, 0.060, { roll: PAPER, tat: '#@!' });
    k.tube(HEAD, [[0, 0.365, 0], [0, 0.45, 0], [0, 0.58, 0], [0, 0.72, 0], [0, 0.855, 0]], [0.235, 0.275, 0.225, 0.165, 0.125], ROCK, { n: 7, sides: 13 }); for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2 + 0.5; if (Math.sin(a) < -0.65) continue; k.tube(HEAD, [[Math.cos(a) * 0.125, 0.830, Math.sin(a) * 0.125], [Math.cos(a) * 0.195, 0.640, Math.sin(a) * 0.195], [Math.cos(a) * 0.272, 0.450, Math.sin(a) * 0.272]], [0.020, 0.034, 0.012], LIGHT, { n: 3, sides: 5 }); }
    k.ring(HEAD, [0, 0.862, 0], 0.108, 0.034, LIGHT, { n: 12, sides: 5 }); k.ball(HEAD, [0, 0.868, 0], [0.100, 0.022, 0.100], HOT, { d: 0.7 }); for (const [a, l] of [[-1.9, 0.10], [-1.15, 0.06], [-0.3, 0.14], [0.8, 0.10], [2.2, 0.16], [3.3, 0.09]]) { const c = Math.cos(a), z = Math.sin(a); k.tube(HEAD, [[c * 0.095, 0.885, z * 0.095], [c * 0.146, 0.862, z * 0.146], [c * 0.172, 0.862 - l, z * 0.172]], [0.026, 0.030, 0.026], LAVA, { n: 3, sides: 5 }); }
    k.eyes(0.615, -0.185, 0.082, 0.060, ROCK, { pupil: 0.34, half: 0.42, bag: BAG }); k.ball(HEAD, [0, 0.545, -0.245], [0.044, 0.038, 0.040], m(0.52, 0.12, 0.07, 0.5), { d: 0.6 }); k.mouth(0.455, -0.262, 0.072, 0.040, { teeth: 0.92 }); for (const [x, y, z] of [[-0.185, 0.64, -0.10], [0.200, 0.56, -0.13], [0.150, 0.70, -0.08]]) k.ball(HEAD, [x, y, z], [0.016, 0.028, 0.014], SWEAT, { d: 0.4 });
    for (const [x, y, z, r, c] of [[0, 0.880, 0, 0.060, HOT], [0.050, 0.868, 0.02, 0.042, LAVA], [-0.048, 0.868, 0.03, 0.044, LAVA], [0.018, 0.866, -0.050, 0.038, LAVA]]) k.ball(GAG_A, [x, y, z], r, c, { d: 0.6 });
    k.tube(GAG_B, [[0.10, 0.30, 0.17], [0.13, 0.38, 0.30], [0.08, 0.36, 0.42], [0.14, 0.44, 0.55], [0.10, 0.42, 0.66]], [0.050, 0.055, 0.055, 0.055, 0.050], PAPER, { n: 9, flat: 0.12, sides: 5 });
    return { neck: [0, 0.38, 0], a: { at: [0, 0.86, 0], pop: 1.1, grow: 0.5, stretch: 0.9, wob: 0.3, on: { crash: 1.2, boost: 0.7, honk: 0.9, caught: 1.2 } }, b: { at: [0.10, 0.30, 0.17], of: BODY, wind: [0.1, 0.45, 0.35], wob: 0.4, stretch: 0.2, on: { boost: 1 } }, rumble: 1, gas: 1.5 };
  },
  (k, rig) => { // Hungover Pris: ostrich, ice pack, last night's make-up
    const BOA = m(0.56, 0.07, 0.24, 0.95), BOA2 = m(0.76, 0.22, 0.42, 0.95), SKN = m(0.56, 0.37, 0.245, 0.7), BILL = m(0.62, 0.245, 0.045, 0.45), LIP = m(0.55, 0.02, 0.09, 0.35), HAIR = m(0.030, 0.024, 0.024, 0.8), WING = m(0.085, 0.070, 0.075, 0.9), ICE = m(0.25, 0.58, 0.72, 0.25), SHAD = m(0.24, 0.13, 0.48, 0.5), BAG = m(0.26, 0.12, 0.12, 0.7);
    k.ball(BODY, [0, 0.125, 0.02], [0.235, 0.185, 0.200], WING, { d: 0.95 }); k.arm(1, rig, WING, WING, 0.054); k.fore(rig, WING, SKN, 0.058, { cig: 1, bangle: GOLD });
    const n = rig.fine ? 12 : 8; for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2, r = i % 2 ? 0.180 : 0.155; k.ball(GAG_A, [Math.cos(a) * r, 0.300 + (i % 2) * 0.040, 0.015 + Math.sin(a) * r * 0.88], [0.086, 0.074, 0.080], i % 2 ? BOA2 : BOA, { d: 0.65 }); } k.tube(GAG_A, [[0.10, 0.33, 0.15], [0.14, 0.40, 0.28], [0.10, 0.34, 0.42]], [0.070, 0.080, 0.050], BOA, { n: 5, sides: 6 });
    k.tube(HEAD, [[0, 0.24, 0.03], [0.045, 0.40, 0.045], [-0.030, 0.53, 0.03], [0, 0.68, 0.0]], [0.070, 0.060, 0.056, 0.070], SKN, { n: 7, sides: 8 }); k.ball(HEAD, [0, 0.755, -0.015], [0.185, 0.140, 0.160], SKN, { d: 1.05 });
    k.eyes(0.780, -0.125, 0.105, 0.078, SHAD, { pupil: 0.40, big: 1.15, half: 0.16, bag: BAG }); for (const s of [-1, 1]) { for (const j of [0, 1, 2]) { const a = 0.45 + j * 0.42; k.tube(brow(s), [[s * (0.105 + Math.cos(a) * 0.080), 0.780 + Math.sin(a) * 0.092, -0.165], [s * (0.105 + Math.cos(a) * 0.130), 0.780 + Math.sin(a) * 0.140, -0.200]], [0.010, 0.004], HAIR, { n: 1, sides: 4 }); } for (const j of [0, 1]) k.tube(HEAD, [[s * (0.085 + j * 0.055), 0.715, -0.178 + j * 0.02], [s * (0.088 + j * 0.060), 0.655 - j * 0.02, -0.150 + j * 0.03]], [0.010, 0.004], HAIR, { n: 2, sides: 4 }); k.ring(HEAD, [s * 0.195, 0.660, 0.01], 0.050, 0.010, GOLD, { rot: [0, 0.5, 0], n: 9, sides: 4 }); }
    k.ball(HEAD, [0, 0.690, -0.180], [0.150, 0.036, 0.120], BILL, { d: 0.95, bend: (v) => { v.y -= 0.9 * v.z * v.z; } }); for (const s of [-1, 1]) k.ball(HEAD, [s * 0.030, 0.722, -0.215], [0.012, 0.006, 0.014], HAIR, { d: 0.35 }); k.cig(HEAD, [-0.080, 0.664, -0.250], [-0.09, -0.03, -0.10]);
    k.ball(MOUTH, [0, 0.655, -0.165], [0.128, 0.034, 0.108], LIP, { d: 0.75 }); k.ball(MOUTH, [0, 0.676, -0.170], [0.100, 0.018, 0.088], MAW, { d: 0.5 }); k.tongueAt([0, 0.670, -0.250]);
    k.ball(GAG_B, [0.010, 0.895, 0.0], [0.150, 0.070, 0.135], ICE, { d: 0.95, rot: [0, 0, -0.10] }); k.tube(GAG_B, [[0.015, 0.955, 0], [0.020, 0.985, 0]], [0.052, 0.050], WHITE, { n: 1, sides: 8 }); k.ring(HEAD, [0, 0.835, -0.005], 0.158, 0.012, WHITE, { rot: [Math.PI / 2 + 0.05, 0, 0], sy: 0.9, n: 12, sides: 4 });
    return { neck: [0, 0.30, 0.03], a: { at: [0, 0.29, 0.015], of: BODY, wob: 0.3, puff: 0.34, pop: 0.18, wind: [0, 0.1, 0.06], on: { crash: 1.1, caught: 1.1, honk: 0.4 } }, b: { at: [0, 0.85, 0], pop: 0.45, wob: 0.5, jelly: 2.5, on: { crash: 1, air: 0.8, caught: 0.8 } }, hide: 0.33, beak: 1, bob: 1 };
  },
  (k, rig) => { // Big Shit Sid: exactly what it looks like, in shades and a gold chain
    const T = m(0.190, 0.085, 0.030, 0.38), T2 = m(0.130, 0.056, 0.020, 0.42), CORN = m(0.74, 0.50, 0.08, 0.4), BAG = m(0.08, 0.035, 0.02, 0.7), SHADE = m(0.015, 0.014, 0.020, 0.08, 0.3);
    k.ball(BODY, [0, 0.13, 0.01], [0.285, 0.155, 0.235], T, { d: 1 }); k.ball(BODY, [0, 0.325, 0.01], [0.225, 0.125, 0.190], T2, { d: 1 }); k.ring(BODY, [0, 0.235, 0.01], 0.235, 0.035, T2, { n: 12, sides: 5 }); k.chain(0.40, 0.165);
    k.arm(1, rig, T, T2, 0.050); k.fore(rig, T, T2, 0.054, { cig: 2, tat: '#@&!', ink: CORN, bangle: GOLD });
    k.ball(HEAD, [0, 0.545, 0], [0.205, 0.130, 0.180], T, { d: 1.05 }); k.ball(HEAD, [0.01, 0.690, 0], [0.150, 0.110, 0.135], T2, { d: 0.95 }); k.tube(HEAD, [[0.01, 0.76, 0], [0.0, 0.85, 0.005], [0.045, 0.92, 0.0], [0.115, 0.945, -0.01]], [0.095, 0.060, 0.034, 0.006], T, { n: 6, sides: 7 });
    for (const [x, y, z] of [[0.155, 0.50, -0.125], [-0.10, 0.46, -0.165], [-0.125, 0.72, -0.075]]) k.ball(HEAD, [x, y, z], [0.022, 0.017, 0.018], CORN, { d: 0.4 }); k.ball(BODY, [0.17, 0.16, -0.18], [0.024, 0.019, 0.02], CORN, { d: 0.4 });
    k.eyes(0.595, -0.160, 0.078, 0.052, T2, { pupil: 0.42, half: 0.10, bag: BAG }); k.mouth(0.470, -0.172, 0.068, 0.034, { gold: 1 });
    for (const s of [-1, 1]) k.ball(GAG_B, [s * 0.082, 0.690, -0.135], [0.070, 0.042, 0.020], SHADE, { d: 0.7, box: 0.5 }); k.tube(GAG_B, [[-0.16, 0.705, -0.10], [0, 0.710, -0.150], [0.16, 0.705, -0.10]], 0.010, GOLD, { n: 4, sides: 4 });
    for (const [x, y, z] of [[0.24, 0.80, 0.05], [-0.22, 0.88, -0.05], [0.05, 1.02, 0.10]]) k.fly(GAG_A, [x, y, z], 0.018);
    return { neck: [0, 0.42, 0], a: { at: [0, 0.85, 0], wob: 0.9, pop: 0.4, grow: 0.3, on: { crash: 1, honk: 0.7, caught: 1 } }, b: { at: [0, 0.69, -0.10], pop: 0.35, wob: 0.15, on: { crash: 1, air: 0.5, caught: 1 } }, gas: 1.6, rumble: 1, jelly: 1 };
  },
  (k, rig) => { // Bastard Goose: eyebrows, a tattoo and no off switch
    const W = m(0.74, 0.73, 0.68, 0.8), W2 = m(0.58, 0.57, 0.53, 0.85), BILL = m(0.72, 0.27, 0.030, 0.4), BILL2 = m(0.52, 0.17, 0.020, 0.45), LEA = m(0.030, 0.028, 0.034, 0.35), BAG = m(0.34, 0.10, 0.10, 0.7), LIDW = m(0.55, 0.50, 0.44, 0.7);
    k.ball(BODY, [0, 0.155, 0.02], [0.250, 0.215, 0.215], W, { d: 1.05 }); for (const s of [-1, 1]) { k.ball(BODY, [s * 0.150, 0.215, 0.0], [0.125, 0.170, 0.190], LEA, { d: 0.9 }); k.card(BODY, [s * 0.055, 0.335, -0.185], [0.8, s * 0.5, 0], [-s * 0.5, 0.8, 0.1], 0.06, 0.13, LEA); } k.chain(0.36, 0.125);
    k.arm(1, rig, LEA, W, 0.056); k.fore(rig, LEA, W, 0.058, { bare: W, tat: 'MUM', spike: 1, can: m(0.05, 0.28, 0.10, 0.3, 0.4) });
    k.tube(HEAD, [[0, 0.27, 0.04], [0, 0.41, 0.065], [0, 0.54, 0.035], [0, 0.66, 0.0]], [0.088, 0.068, 0.064, 0.080], W, { n: 7, sides: 9 }); k.ball(HEAD, [0, 0.725, -0.015], [0.140, 0.120, 0.165], W, { d: 1.05 });
    k.ball(HEAD, [0, 0.722, -0.215], [0.072, 0.045, 0.125], BILL, { d: 0.95, bend: (v) => { v.y += v.z < 0 ? v.z * 0.16 : 0; } }); for (const s of [-1, 1]) k.ball(HEAD, [s * 0.026, 0.752, -0.235], [0.009, 0.006, 0.014], INK, { d: 0.35 }); k.ball(MOUTH, [0, 0.672, -0.200], [0.062, 0.022, 0.108], BILL2, { d: 0.8 }); k.ball(MOUTH, [0, 0.690, -0.195], [0.052, 0.014, 0.095], MAW, { d: 0.5 });
    if (rig.fine) for (let i = 0; i < 5; i++) for (const s of [-1, 1]) k.tube(HEAD, [[s * (0.060 - i * 0.004), 0.700, -0.16 - i * 0.032], [s * (0.056 - i * 0.004), 0.682, -0.16 - i * 0.032]], [0.008, 0.002], WHITE, { n: 1, sides: 4 });
    k.eyes(0.770, -0.095, 0.092, 0.050, LIDW, { pupil: 0.34, half: 0.62, browR: 0.026, bag: BAG }); k.tongueAt([0, 0.690, -0.27]); k.cig(HEAD, [0.055, 0.690, -0.270], [0.09, -0.02, -0.10]);
    for (const [x, a] of [[-0.03, -0.3], [0, 0], [0.03, 0.35]]) k.tube(GAG_A, [[x, 0.83, 0.02], [x + a * 0.09, 0.93, 0.05], [x + a * 0.19, 0.985, 0.10]], [0.024, 0.017, 0.004], W2, { n: 3, sides: 5 }); k.tube(HEAD, [[-0.115, 0.79, -0.085], [-0.128, 0.72, -0.090]], [0.005, 0.005], BAG, { n: 1, sides: 4 });
    for (const s of [-1, 1]) k.ball(GAG_B, [s * 0.05, 0.16, 0.245], [0.055, 0.035, 0.115], W2, { d: 0.7, rot: [0.5, s * 0.3, 0] });
    return { neck: [0, 0.32, 0.05], a: { at: [0, 0.83, 0.02], wob: 0.5, wind: [0.25, 0.05, 0.12], on: { crash: 1, caught: 1 } }, b: { at: [0, 0.16, 0.21], of: BODY, wob: 0.7, on: { honk: 1, boost: 0.6 } }, beak: 1, bob: 1, gas: 0.8 };
  },
  (k, rig) => { // Knobhead Keith: a cone, hi-vis, half a pint down him
    const O = m(0.80, 0.165, 0.020, 0.45), O2 = m(0.60, 0.11, 0.015, 0.5), REF = m(0.74, 0.76, 0.76, 0.22), VIS = m(0.56, 0.72, 0.03, 0.6), SKN = m(0.60, 0.30, 0.20, 0.65), BAG = m(0.38, 0.05, 0.05, 0.7), MUD = m(0.10, 0.06, 0.035, 0.9);
    k.vest(SKN, 0.205); k.chest(0.315, -0.150); for (const s of [-1, 1]) { k.ball(BODY, [s * 0.125, 0.21, 0.005], [0.115, 0.205, 0.188], VIS, { d: 0.95 }); k.tube(BODY, [[s * 0.125, 0.40, -0.06], [s * 0.145, 0.22, -0.185], [s * 0.140, 0.08, -0.185]], 0.022, REF, { n: 5, sides: 4 }); }
    k.arm(1, rig, SKN, SKN, 0.050); k.fore(rig, SKN, SKN, 0.052, { mug: 1, tat: 'OI' });
    k.ball(HEAD, [0, 0.455, 0], [0.265, 0.030, 0.235], O2, { box: 0.75, d: 1.0 }); k.tube(HEAD, [[0, 0.465, 0], [0, 0.62, 0], [0, 0.80, 0], [0, 0.985, 0]], [0.205, 0.160, 0.108, 0.050], O, { n: 7, sides: 13 }); k.tube(HEAD, [[0, 0.755, 0], [0, 0.845, 0]], [0.130, 0.103], REF, { n: 2, sides: 13 }); k.tube(HEAD, [[0, 0.505, 0], [0, 0.535, 0]], [0.203, 0.194], REF, { n: 1, sides: 13 });
    k.eyes(0.665, -0.140, 0.070, 0.056, O2, { pupil: 0.38, odd: 1.25, half: 0.05, cross: 0.34, bag: BAG }); k.ball(HEAD, [0, 0.615, -0.190], [0.040, 0.035, 0.036], m(0.62, 0.08, 0.05, 0.4), { d: 0.65 }); k.mouth(0.555, -0.188, 0.060, 0.034, { teeth: 0.34 }); k.cig(HEAD, [-0.05, 0.555, -0.195], [-0.09, -0.03, -0.10]);
    k.ball(HEAD, [0.10, 0.60, 0.135], [0.060, 0.040, 0.03], MUD, { d: 0.5 }); k.tube(GAG_A, [[0, 0.985, 0], [0.01, 1.03, 0.01]], [0.046, 0.040], O2, { n: 1, sides: 9 }); k.ball(GAG_A, [0.01, 1.065, 0.01], [0.050, 0.045, 0.050], EMBER, { d: 0.7 });
    k.tube(GAG_B, [[0.19, 0.465, 0.12], [0.25, 0.43, 0.26], [0.22, 0.47, 0.40], [0.27, 0.43, 0.52]], [0.030, 0.034, 0.034, 0.022], REF, { n: 7, flat: 0.12, sides: 5 });
    return { neck: [0, 0.43, 0], a: { at: [0, 0.99, 0], pop: 0.6, wob: 0.3, grow: 0.3, on: { crash: 1, honk: 0.7, caught: 1, boost: 0.5 } }, b: { at: [0.19, 0.465, 0.12], wind: [0.1, 0.5, 0.35], wob: 0.3 }, chug: 1 };
  },
];

let CLEAN = false;
/** The polite version for everybody on this screen: no smoking, drinking, clouds, language or fists. Cars already built change at their next update. */
export function setCleanDrivers(on) { CLEAN = !!on; }
const cache = new Map(), TINY = 0.004;
function template(index, quality, style) {
  const key = index + quality + style + (CLEAN ? 'c' : ''); if (cache.has(key)) return cache.get(key);
  const g = shapeOf(style), seat = g.seat3, q = quality === 'low' ? 0.36 : quality === 'med' ? 0.52 : 0.62, K = seat.k;
  const w = [0, (seat.wheel[1] - seat.y) / K, (seat.wheel[2] - seat.z) / K], rig = { q, wheel: w, grip: 0.158 / K, shoulder: [], open: !!g.open, fine: q > 0.5, clean: CLEAN, elbow: [-((g.W(0) - seat.x) / K + 0.012), (g.yT(0) - seat.y) / K + 0.050, 0.02] };
  const k = clay(q), spec = CAST[index](k, rig); k.fumes();
  for (const s of [-1, 1]) for (const p of [brow(s), s < 0 ? EYE_L : EYE_R, s < 0 ? PUP_L : PUP_R]) if (!k.parts[p].parts.at(-1).pos.length) k.ball(p, [0, 0.5, 0], 0.0005, INK, { d: 0.2 });
  for (const p of [LIDS, MOUTH]) if (!k.parts[p].parts.at(-1).pos.length) k.ball(p, [0, 0.5, 0], 0.0005, INK, { d: 0.2 });
  const T = k.parts.map((b) => b.finish(0)), n = T.reduce((a, t) => a + t.count, 0);
  for (const p of [FART, BURP, SAY]) { const a = T[p].pos; for (let i = 0; i < a.length; i++) a[i] *= TINY; }   // asleep they are specks (shadows do not know about bones)
  const pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3), col = new Float32Array(n * 3), mat = new Float32Array(n * 3), idx = []; let o = 0;
  T.forEach((t, part) => { pos.set(t.pos, o * 3); nrm.set(t.nrm, o * 3); col.set(t.col, o * 3); for (let i = 0; i < t.count; i++) { mat[(o + i) * 3] = part; mat[(o + i) * 3 + 1] = t.mat[i * 4 + 1]; mat[(o + i) * 3 + 2] = t.mat[i * 4 + 2]; } for (const i of t.index) idx.push(i + o); o += t.count; });
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3)); geo.setAttribute('color', new THREE.BufferAttribute(col, 3)); geo.setAttribute('aPart', new THREE.BufferAttribute(mat, 3)); geo.setIndex(n > 65535 ? idx : new THREE.BufferAttribute(new Uint16Array(idx), 1)); geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.6, 0), 1.9);
  const t = { geo, spec, rig, seat, sockets: k.sockets, lick: k.lick || [0, 0.55, -0.2], open: !!g.open, tris: idx.length / 3 }; cache.set(key, t); return t;
}

function driverMaterial(u) {
  const mt = new THREE.MeshStandardMaterial({ vertexColors: true });
  mt.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', 'attribute vec3 aPart; uniform mat4 uBone[20]; uniform float uRoof; varying vec2 vRM;\n#include <common>')
      .replace('#include <beginnormal_vertex>', 'mat4 bone = uBone[int(aPart.x + .5)]; vRM = aPart.yz;\nvec3 objectNormal = aPart.x > 15.5 && aPart.x < 16.5 ? vec3(0., 1., 0.) : mat3(bone) * normal;')
      .replace('#include <begin_vertex>', `vec3 transformed = (bone * vec4(position, 1.)).xyz;
      if (aPart.x > 15.5 && aPart.x < 16.5) transformed = bone[3].xyz + inverse(mat3(modelMatrix)) * (transpose(mat3(viewMatrix)) * (mat3(bone) * position));   // speech faces the reader
      else if (uRoof > .5 && (aPart.x < 13.5 || aPart.x > 17.5) && abs(aPart.x - 2.) > .5) { // nobody goes through the roof or the door glass: they squash against it
        float up = transformed.y - .965, out_ = -transformed.x - .25, high = smoothstep(.40, .55, transformed.y);
        if (up > 0.) transformed.y = .965 + .075 * (1. - exp(-up / .075));
        if (out_ > 0.) transformed.x = mix(transformed.x, -.25 - .075 * (1. - exp(-out_ / .075)), high);
      }`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vRM;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vRM.x;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vRM.y;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * .20;');   // cabin fill, so the driver reads through the glass
  };
  mt.customProgramCacheKey = () => 'hs-driver6'; return mt;
}

const _a = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
/** out = parent * translate(at + off) * rotate * scale * translate(-at) */
function joint(out, parent, at, rx, ry, rz, ox = 0, oy = 0, oz = 0, sx = 1, sy = 1, sz = 1) {
  _a.compose(_p.set(at[0] + ox, at[1] + oy, at[2] + oz), _q.setFromEuler(_e.set(rx, ry, rz)), _s.set(sx, sy, sz));
  out.copy(_a); const E = out.elements, x = -at[0], y = -at[1], z = -at[2];
  E[12] += E[0] * x + E[4] * y + E[8] * z; E[13] += E[1] * x + E[5] * y + E[9] * z; E[14] += E[2] * x + E[6] * y + E[10] * z;
  if (parent) out.premultiply(parent); return out;
}
const spring = (o, k, x, v, target, stiff, dampK, dt) => { o[v] += ((target - o[x]) * stiff - o[v] * dampK) * dt; o[x] += o[v] * dt; };

const wob0 = Math.sin;
const EVENTS = ['crash', 'boost', 'air', 'honk', 'drift', 'caught'];
export class Driver {
  constructor(index, quality, style) {
    this.index = CAST[index] ? index | 0 : 0; const t = this.t = template(this.index, quality, style), S = t.seat;
    this.bones = Array.from({ length: N }, () => new THREE.Matrix4()); this.mat = driverMaterial({ uBone: { value: this.bones }, uRoof: { value: t.open ? 0 : 1 } });
    this.geo = new THREE.BufferGeometry(); this.make = [quality, style]; this._wear(t);
    const M = this.mesh = new THREE.Mesh(this.geo, this.mat); M.name = 'driver'; M.position.set(-S.x, S.y - COM_H, S.z + 0.02); M.scale.setScalar(S.k); M.castShadow = t.open; M.receiveShadow = t.open;
    this.t0 = index * 1.7; this.time = 0; this.blink = 1.5 + index * 0.3; this.last = 0; this.spinA = 0; this.spinB = 0; this.dart = 0; this.dartAt = 1; this.hold = 0;
    this.is = { crash: 0, boost: 0, air: 0, honk: 0, drift: 0, caught: 0 };                      // how much of each reaction is going on, 0..1
    Object.assign(this, { lean: 0, leanV: 0, nod: 0, nodV: 0, sq: 0, sqV: 0, ga: 0, gaV: 0, gb: 0, gbV: 0, gc: 0, gcV: 0, pop: 0, popV: 0, look: 0, open: 0, shock: 0, steer: 0, gut: 0, gutV: 0, fx: -1.95, fxV: 0, fz: 0, fzV: 0, fartT: 0, burpT: 0, sayT: 0, sayAt: -9, fartAt: -9, chugT: 0, straight: 0, gestT: 0, wasBoost: 0, wasAir: 0, wasHonk: 0, belch: 5 + index % 5 * 1.7 });
    this.update(0, null);
  }
  _wear(t) { this.t = t; this.clean = CLEAN; this.mAt = null; this.geo.dispose(); for (const k of ['position', 'normal', 'color', 'aPart']) { const a = t.geo.attributes[k]; this.geo.setAttribute(k, new THREE.BufferAttribute(a.array, a.itemSize)); } this.geo.setIndex(new THREE.BufferAttribute(t.geo.index.array, 1)); this.geo.boundingSphere = t.geo.boundingSphere; }
  /** One for the road, one for the driver behind, one for the swear box. */
  toot(p = 1) { if (CLEAN || this.time - this.fartAt < 1.3) return; this.fartAt = this.time; this.fartT = 1.25; this.fartP = p * (this.t.spec.gas || 0.85); this.sqV += 2.2; this.leanV += 1.6; this.gutV += 5; }
  burp() { if (CLEAN || this.burpT > 0) return; this.burpT = 1.1; this.nodV -= 1.4; this.gutV += 6; this.honkT = Math.max(this.honkT || 0, 0.15); }
  swear() { if (CLEAN || this.time - this.sayAt < 3.2) return; this.sayAt = this.time; this.sayT = 1.6; }
  /** A knock, 0..1. */
  jolt(p) { p = clamp(p, 0, 1); this.gaV += 4 + p * 12; this.gcV += 3 + p * 9; this.gbV += (Math.random() < 0.5 ? -1 : 1) * (3 + p * 12); this.sqV -= 2 + p * 7; this.popV += 5 + p * 9; this.shock = Math.max(this.shock, 0.55 + p * 1.1); this.gutV += 6 + p * 8; this.fxV += 9 * p; if (p > 0.32) this.swear(); }
  /** One-off reactions from outside: 'caught' (tagged), 'honk', 'crash'. */
  react(kind, p = 1) { if (kind === 'crash') this.jolt(p); else if (kind === 'caught') { this.jolt(0.8); this.sayAt = -9; this.swear(); this.hold = 3.2; } else if (kind === 'honk') this.honkT = 0.45; }
  /** st: { accel: {x right, y up, z back}, steer (rad, + right), air (s), speed, boost, honk?, drift?, caught? } */
  update(dt, st) {
    if (this.clean !== CLEAN) { this._wear(template(this.index, ...this.make)); this.fartT = this.burpT = this.sayT = this.chugT = 0; }
    const { spec: c, rig, sockets, open: roofless } = this.t, B = this.bones, L = this.is, A = st?.accel, ax = A ? clamp(A.x, -30, 30) : 0, ay = A ? clamp(A.y, -60, 60) : 0, az = A ? clamp(A.z, -40, 40) : 0, air = st?.air || 0, sp = Math.abs(st?.speed || 0);
    dt = Math.min(dt, 0.05); this.time += dt; const t = this.time + this.t0, stiff = c.stiff ? 0.45 : 1, wild = air > 0.3, snap = !(dt > 0);
    const mag = Math.hypot(ax, ay * 0.7, az); if (dt > 0 && mag > 24 && mag > this.last * 1.4 && this.time - (this.jt || -1) > 0.25) { this.jt = this.time; this.jolt((mag - 18) / 28); } this.last = mag;
    const E = (o, n, v, k) => { o[n] += (v - o[n]) * (snap ? 1 : 1 - Math.exp(-dt * k)); };
    this.shock = Math.max(0, this.shock - dt * 1.05); this.hold = Math.max(0, this.hold - dt); this.honkT = Math.max(0, (this.honkT || 0) - dt);
    E(L, 'crash', this.shock > 0.05 ? Math.min(1, this.shock * 1.6) : 0, 20); E(L, 'boost', st?.boost ? 1 : 0, 9); E(L, 'air', wild ? 1 : 0, 9); E(L, 'honk', st?.honk || this.honkT > 0 ? 1 : 0, 22); E(L, 'drift', st?.drift ?? (sp > 8 && Math.abs(ax) > 11) ? 1 : 0, 6); E(L, 'caught', st?.caught || this.hold > 0 ? 1 : 0, 8);
    E(this, 'steer', clamp(st?.steer || 0, -0.62, 0.62), 14); E(this, 'look', -this.steer * 1.15 * (1 - L.caught), 8);
    E(this, 'open', clamp(Math.max(L.crash, L.air * 0.9, L.boost * 0.75, L.honk * 1.1, L.drift * 0.55, L.caught * 0.7), 0, 1.1), 18);
    // bad habits
    const boosting = !!st?.boost, tooting = L.honk > 0.6;
    if (dt > 0) {
      if (boosting && !this.wasBoost) { this.toot(1); if (this.time - (this.gestAt || -9) > 6) { this.gestAt = this.time; this.gestT = 1.1; } } this.wasBoost = boosting;
      if (this.wasAir > 0.55 && air === 0) this.toot(1.15); this.wasAir = air;
      if (tooting && !this.wasHonk && (this.time * 13.7) % 1 < 0.45) this.burp(); this.wasHonk = tooting;
      if ((this.belch -= dt) < 0) { this.belch = 11 + ((this.time * 5.3) % 1) * 14; if (c.chug || c.tipsy || c.gas) this.burp(); }
      this.straight = c.chug && !CLEAN && sp > 14 && Math.abs(st?.steer || 0) < 0.07 && !wild && L.crash < 0.1 && !boosting ? this.straight + dt : 0; if (this.straight > 3.2) { this.straight = -6; this.chugT = 2.1; }
      if (this.chugT > 0 && (this.chugT -= dt) <= 0) this.burp(); if (wild || L.crash > 0.3) this.chugT = 0;
      this.fartT = Math.max(0, this.fartT - dt); this.burpT = Math.max(0, this.burpT - dt); this.sayT = Math.max(0, this.sayT - dt); this.gestT = Math.max(0, this.gestT - dt);
    }
    const wants = (G) => { let v = 0; if (G?.on) for (const k of EVENTS) if (G.on[k]) { const x = G.on[k] * L[k]; if (Math.abs(x) > Math.abs(v)) v = x; } return v; }, wa = wants(c.a), wb = wants(c.b);
    if (dt > 0) for (let i = 0, h = dt / 3; i < 3; i++) {
      spring(this, 0, 'lean', 'leanV', clamp(ax * 0.026, -0.46, 0.46) * (c.stiff ? 0.6 : 1), 80, 7.5, h); spring(this, 0, 'nod', 'nodV', clamp(-az * 0.021, -0.42, 0.34), 80, 7.5, h);
      spring(this, 0, 'sq', 'sqV', clamp(-ay * 0.011 + L.boost * 0.05 + L.air * 0.11 - L.caught * 0.10, -0.36, 0.17), 150, 8.5, h); spring(this, 0, 'pop', 'popV', clamp(L.crash * 0.9 + L.air * 0.45 + L.honk * 0.35 + L.caught * 0.3, 0, 1), 210, 11, h);
      spring(this, 0, 'gut', 'gutV', clamp(ay * 0.010, -0.25, 0.25), 170, 5.2, h);
      const rude = CLEAN ? 0 : Math.max(L.honk, L.drift, L.caught, this.gestT > 0 ? 1 : 0), jerk = Math.max(0, wob0(t * 9.5)) ** 2, chug = this.chugT > 0 ? 1 : 0, flail = Math.max(L.air, CLEAN ? Math.max(L.honk, L.caught) : 0) * (1 - rude);   // the polite ones wave
      spring(this, 0, 'fx', 'fxV', chug ? -1.10 : rude > 0.4 ? 0.10 - 0.85 * jerk : lerp(-1.95 + 0.05 * wob0(t * 2.3), -0.35 + 0.6 * wob0(t * 11), flail), 120, 11, h);
      spring(this, 0, 'fz', 'fzV', chug ? -0.74 - 0.06 * wob0(t * 14) : rude > 0.4 ? 0.12 : lerp(0.10, 0.45 + 0.3 * wob0(t * 9), flail), 110, 12, h);
      spring(this, 0, 'ga', 'gaV', wa, 130, 7.5, h); spring(this, 0, 'gc', 'gcV', wb, 130, 7.5, h); spring(this, 0, 'gb', 'gbV', -this.leanV * 0.16, 90, 5, h); }
    if (c.a.spin) this.spinA += dt * c.a.spin * Math.max(0, this.ga); if (c.b.spin) this.spinB += dt * c.b.spin * Math.max(0, this.gc);
    const wob = (f, p = 0) => Math.sin(t * f + p), goo = c.goo ? 1 + 0.5 * c.goo : 1, sq = clamp(this.sq, -0.40, roofless ? 0.24 : 0.03), road = Math.min(1, sp / 12);
    const breath = 0.012 * wob(2.1) + 0.012 * road * wob(12.6), sy = 1 + sq * goo + breath, sx = 1 / Math.sqrt(Math.max(0.55, sy));
    const nerves = (c.nerves ? c.nerves * (0.004 + 0.006 * Math.min(1, sp / 30)) * wob(47) : 0) + L.crash * 0.006 * wob(71) + (c.rumble ? 0.004 * (1 + 4 * L.boost + 3 * L.honk) * wob(39) : 0);
    const pump = L.honk * Math.max(0, wob(19)), dizzy = L.caught;
    joint(B[BODY], null, [0, 0, 0], this.nod * 0.6 - pump * 0.10 - (c.lead || 0), 0, this.lean * 0.75 + dizzy * 0.06 * wob(4), nerves, 0, 0, sx, sy, sx);
    const cruise = wob(6.3) * 0.020 * road, peck = c.bob ? Math.max(0, wob(5.2)) ** 4 * 0.045 * c.bob * Math.min(1, 0.3 + sp / 6) : 0, idle = sp < 1 ? wob(0.55) * 0.24 * (c.stiff ? 0.3 : 1) : 0;
    const hide = c.hide ? c.hide * clamp(Math.max(L.crash, L.caught * (0.75 + 0.25 * wob(2.4))), 0, 1) : 0, bel = c.bellows ? 1 + clamp(sq * 0.7 + 0.035 * wob(3.1) - L.honk * 0.24 * (0.5 + 0.5 * wob(15)) + (roofless ? 0.10 : 0) * L.air - L.caught * 0.22, -0.42, roofless ? 0.2 : 0.03) : 1;
    joint(B[HEAD], B[BODY], c.neck, (this.nod * 1.25 + cruise + L.air * 0.12 - L.boost * -0.10 - L.honk * 0.10 - pump * 0.10 - L.caught * 0.16 * (1 - (c.stiff || 0)) + (c.proud ? 0.05 : 0)) * stiff, (this.look + idle + L.crash * 0.10 * wob(29)) * (c.stiff ? 0.35 : 1),
      (this.lean * 0.75 + this.gb * 0.05 + dizzy * 0.20 * wob(4, 0.8) + (c.tipsy ? 0.09 * wob(1.6) + 0.05 * wob(2.7) : 0)) * stiff, 0, cruise * 0.5 - hide, -peck, bel < 1 ? 1 + (1 - bel) * 0.5 : 1, (1 + this.open * (roofless ? 0.05 : 0.02) + Math.min(0, sq) * 0.6) * bel, 1);
    // hands stay on the rim and follow it round; one lets go to wave in the air, both go up when it is all over
    const sw = this.steer * 1.5, dy = -Math.sin(sw) * rig.grip / 0.46, S = rig.shoulder, wv = Math.max(L.air * (roofless ? 0.9 : 0.4), L.caught), up = roofless ? 1.95 : 1.35;
    joint(B[ARM_L], null, S[0], 0, 0, 0); joint(B[FORE], null, rig.elbow, this.fx, 0, this.fz + (c.clap ? 0 : 0));
    joint(B[ARM_R], B[BODY], S[1], -dy * 0.95 * (1 - wv) - this.nod * 0.5 + wv * up + L.honk * -0.10 * (1 + wob(19)), wv * -0.15, -this.lean * 0.6 * (1 - wv) + wv * (-0.25 + 0.42 * wob(13)));
    const gt = clamp(this.gut, -0.34, 0.34); joint(B[GUT], B[BODY], [0, 0.16, 0], gt * 0.25, 0, this.gb * 0.35 - this.lean * 0.25, 0, -Math.max(0, gt) * 0.05, 0, 1 + gt * 0.55, 1 - gt * 0.75, 1 + gt * 0.75);
    // clouds and language
    const none = (o) => o.makeScale(0.0001, 0.0001, 0.0001), puff = (life, full) => { const k = 1 - life / full; return Math.sin(Math.min(1, k * 2.6) * Math.PI / 2) * (k > 0.6 ? Math.max(0, 1 - (k - 0.6) / 0.4) : 1); };
    if (this.fartT > 0) { const k = 1 - this.fartT / 1.25, s = (0.60 + 0.80 * k) * puff(this.fartT, 1.25) * this.fartP / TINY + 1e-3, W = rig.elbow; _a.compose(_p.set(roofless ? -0.05 : W[0] - 0.10 - 0.10 * k, (roofless ? 0.42 : W[1] + 0.02) + 0.42 * k, (roofless ? 0.30 : 0.18) + 0.85 * k), _q.setFromEuler(_e.set(0.6 * k, 0.8 * k, 0.5 * k)), _s.set(s, s, s)); B[FART].copy(_a); } else none(B[FART]);
    if (this.burpT > 0) { const k = 1 - this.burpT / 1.1, s = (0.6 + 1.1 * k) * puff(this.burpT, 1.1) / TINY + 1e-3, l = this.t.lick; _a.compose(_p.set(l[0] - 0.06 - 0.50 * k, l[1] + 0.02 + 0.16 * k, l[2] - 0.08 + 0.12 * k), _q.setFromEuler(_e.set(0, 0.3 * k, -0.3 * k)), _s.set(s, s, s)); B[BURP].copy(_a); } else none(B[BURP]);
    if (this.sayT > 0) { const k = 1.6 - this.sayT, s = Math.min(1, k * 7) * (k < 0.35 ? 1 + 0.35 * Math.sin(k / 0.35 * Math.PI) : 1) * Math.min(1, this.sayT * 6) / TINY + 1e-3; _a.compose(_p.set(0.05, 1.20, 0), _q.setFromEuler(_e.set(0, 0, 0.05 * wob(31) * Math.max(0, 1 - k * 1.6))), _s.set(s, s, s)); B[SAY].copy(_a); } else none(B[SAY]);
    const room = roofless ? 0.5 : 0.085;                                                       // under a roof there is only so much of it
    const gag = (out, G, v, vel, turn) => {
      const wd = G.wind, gust = Math.min(1, sp / 25), rise = Math.min(room, Math.max(0, v) * (G.pop || 0) * 0.62), fall = G.drop ? clamp(Math.abs(v) * 1.4 + (L.crash > 0.1 ? 1 : 0) + L.air * 0.6, 0, 1) * G.drop : 0;
      const g = 1 + clamp(v, -1.5, 1.3) * (G.grow || 0) * (roofless ? 1 : 0.55), pf = 1 + clamp(v, 0, 1.3) * (G.puff || 0), j = G.jelly ? 1 + clamp(this.sq * -1.2 + vel * 0.012, -0.12, roofless ? 0.14 : 0.05) * G.jelly * 0.5 : 1, st_ = 1 + Math.max(0, v) * (G.stretch || 0) * (roofless ? 1 : 0.3), o = G.out, k = clamp(v, 0, 1.25), fl = G.squash ? 1 - clamp(v, 0, 1) * G.squash : 1;
      const parent = B[G.of ?? HEAD], X = [g * pf * (2 - j), g * Math.min(pf, roofless ? 9 : 1.08) * j * st_ * fl, g * pf * (2 - j)];
      joint(out, parent, G.at, (wd ? wd[1] * gust * (0.35 + 0.5 * wob(11)) * 0.5 - wd[1] * gust * 0.3 : 0) + v * (G.wob || 0) * 0.25 + (G.wob || 0) * cruise * 2 + (G.hinge || 0) * (v + (G.chat || 0) * Math.max(0, wob(9)) * Math.max(0, wob(1.3))) - (G.blow || 0) * gust * (1 + 0.5 * wob(13)) * (1 - clamp(v, 0, 1)),
        (wd ? wd[2] * gust * wob(8.3, 1) : 0) + (G.twirl || 0) * clamp(v, 0, 1.2) + (G.orbit || 0) * t, (G.wob || 0) * (this.gb * 0.55 - this.lean * 0.5) + (G.tilt || 0) + (G.slosh ? 0.55 * this.lean + 0.10 * wob(2.3) : 0) + (G.flap || 0) * wob(17) * Math.max(gust, L.honk) + turn,
        o ? o[0] * k * wob(9) : 0, rise - fall + (o ? o[1] * k : 0) + (G.bobble || 0) * wob(3.3) * 0.5, (G.drop ? -fall * 0.05 : 0) + (o ? o[2] * k : 0) + (G.suck || 0) * wob(5) * (1 - k), X[0], X[1], X[2]); };
    gag(B[GAG_A], c.a, this.ga, this.gaV, this.spinA); gag(B[GAG_B], c.b, this.gc, this.gcV, this.spinB);
    // eyes: pop out in fright, squint into the wind, roll when caught; the pupils look where the car is going
    this.blink -= dt; if (this.blink < -0.13) this.blink = 1.2 + ((this.time * 7.3) % 1) * 3.2 * (c.nerves ? 0.45 : 1); const shut = this.blink < 0 && L.crash < 0.2 && L.air < 0.3 ? 1 : 0;
    if ((this.dartAt -= dt) < 0) { this.dartAt = (c.nerves ? 0.35 : 0.9) + ((this.time * 3.7) % 1) * 1.6; this.dart = Math.sin(this.time * 91) * (c.nerves ? 0.30 : 0.18); }
    const pop = clamp(this.pop, -0.2, 1.35), squint = L.boost * (1 - pop) * 0.30 + L.drift * 0.12;
    for (let i = 0; i < 2; i++) {
      const k = sockets[i], e = B[EYE_L + i], u = B[PUP_L + i], s = i ? 1 : -1, b = B[BROW_L + i];
      if (!k) { joint(e, B[HEAD], [0, 0, 0], 0, 0, 0); joint(u, B[HEAD], [0, 0, 0], 0, 0, 0); }
      else {
        const r = k[3], big = 1 + pop * (i ? 0.42 : 0.34), roll = dizzy * (i ? 1 : -1), px = clamp(this.steer * 0.62 + this.dart * (1 - L.crash), -0.42, 0.42) * r * (1 - dizzy), pin = c.button ? 1 : 1 - 0.42 * L.crash + 0.10 * L.air;
        joint(e, B[HEAD], k, 0, 0, 0, 0, pop * r * 0.10, -pop * r * 0.45, big * (1 + squint * 0.10), big * (1 - squint), big);
        joint(u, e, k, 0, 0, c.button ? dizzy * t * 9 * s + this.steer * 2 : 0, c.button ? 0 : px + dizzy * r * 0.30 * Math.cos(t * 9 * roll), c.button ? 0 : dizzy * r * 0.30 * Math.sin(t * 9 * roll) + L.air * r * -0.12 + nerves * 2, 0, pin, pin, 1); }
      const q = k || [s * 0.09, 0.75, -0.15, 0.06], hot = L.boost * 0.42 + L.honk * 0.34 + L.drift * 0.20 - L.crash * 0.36 - L.air * 0.22 - L.caught * 0.45;
      joint(b, B[HEAD], [q[0], q[1] + q[3] * 1.3, q[2]], 0, 0, s * hot * 0.8, 0, q[3] * (pop * 0.75 + 0.10 * wob(1.7, i * 2) - hot * 0.35 * (hot > 0 ? 1 : 0)), -pop * q[3] * 0.25);
    }
    joint(B[LIDS], B[HEAD], [0, 0, 0], 0, 0, 0, 0, 0, shut ? -0.105 : 0); if (!shut) B[LIDS].scale(_s.set(0.0001, 0.0001, 0.0001));
    const talk = L.honk * 0.25 * wob(23) + L.air * 0.15 * wob(19), jaw = this.open + talk;
    const lk = clamp(Math.max(L.honk, L.air * 0.8, dizzy * 0.8), 0, 1); if (lk > 0.05) joint(B[LICK], B[HEAD], this.t.lick, -0.35 + 0.45 * wob(38), 0.15 * wob(9), 0, 0, 0, 0, 0.6 + 0.6 * lk, lk * (1 + 0.15 * wob(38)), lk); else none(B[LICK]);
    if (c.beak) joint(B[MOUTH], B[HEAD], [0, 0.690, -0.08], -0.75 * clamp(jaw, 0, 1.1), 0, 0);
    else joint(B[MOUTH], B[HEAD], this._mouthAt(), 0, 0, dizzy * 0.25 * wob(8), 0, -jaw * 0.012, 0, 1 - jaw * 0.12 + L.boost * 0.18, clamp(0.17 + jaw * 0.95, 0.12, 1.25), 1);
  }
  _mouthAt() { if (this.mAt) return this.mAt; const p = this.t.geo.attributes.position, q = this.t.geo.attributes.aPart; let n = 0, c = [0, 0, 0]; for (let i = 0; i < p.count; i++) if (q.getX(i) === MOUTH) { c[0] += p.getX(i); c[1] += p.getY(i); c[2] += p.getZ(i); n++; } return (this.mAt = c.map((v) => v / (n || 1))); }
  setGhost(on) { this.mat.transparent = on; this.mat.opacity = on ? 0.32 : 1; this.mat.needsUpdate = true; }
  dispose() { this.mesh.parent?.remove(this.mesh); this.geo.dispose(); this.mat.dispose(); }
}
/** One posed character for a cabin style. Add `.mesh` to the car group and call `.update(dt, state)`. */
export function buildDriver(index, quality = 'med', { style = 0 } = {}) { return new Driver(clamp(index | 0, 0, CAST.length - 1), quality, style); }
