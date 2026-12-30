// The people (loosely speaking) behind the wheel. All original characters, built from soft primitives.
// One draw call each: eight rigid parts share a geometry and are posed by a small matrix array in the vertex shader.
// Local space: origin at the hip, +Y up, -Z forwards, about 1 unit tall.
import * as THREE from 'three';
import { Builder, shapeOf } from './vehicle-body.js?v=myaafm5p';
import { COM_H } from './vehicle-styles.js?v=myaafm5p';

const BODY = 0, HEAD = 1, ARM_L = 2, ARM_R = 3, GAG_A = 4, GAG_B = 5, LIDS = 6, MOUTH = 7, N = 8;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), lerp = (a, b, t) => a + (b - a) * t;
const m = (r, g, b, rough = 0.6, metal = 0) => ({ c: [r, g, b], p: 0, r: rough, m: metal });
const INK = m(0.012, 0.011, 0.014, 0.25), WHITE = m(0.78, 0.77, 0.72, 0.3), GLINT = m(1, 1, 1, 0.2), STEEL = m(0.42, 0.44, 0.46, 0.3, 0.7), MAW = m(0.09, 0.018, 0.022, 0.6), CREAM = m(0.70, 0.60, 0.42);

/** Sculpting helpers bound to one part. q scales the segment counts. */
function clay(q) {
  const parts = Array.from({ length: N }, () => new Builder()); let uid = 0;
  const seg = (n, lo) => Math.max(lo, Math.round(n * q));
  const api = {
    parts,
    /** Ellipsoid. o: box 0..1 squarer, rot [x,y,z], bend(p) free warp, d detail */
    ball(part, c, r, mat, o = {}) {
      const d = o.d || 1, nu = seg(14 * d, 5), nv = seg(9 * d, 3), e = 1 - (o.box || 0) * 0.72, pw = (t) => Math.sign(t) * Math.pow(Math.abs(t), e), rad = typeof r === 'number' ? [r, r, r] : r;
      const E = new THREE.Euler(...(o.rot || [0, 0, 0])), v = new THREE.Vector3();
      parts[part].patch((u, w) => { const a = u * Math.PI * 2, b = w * Math.PI, s = pw(Math.sin(b)); v.set(pw(Math.cos(a)) * s * rad[0], pw(Math.cos(b)) * rad[1], pw(Math.sin(a)) * s * rad[2]); if (o.bend) o.bend(v); v.applyEuler(E); return [c[0] + v.x, c[1] + v.y, c[2] + v.z]; }, nu, nv, mat, { group: 's' + uid++, solid: true });
      return api;
    },
    /** Tube through points with a radius per point; round ends. */
    tube(part, pts, rs, mat, o = {}) {
      const crv = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), !!o.loop), nu = seg(o.n || pts.length * 3, 3), nv = seg(o.sides || 8, 4), fr = crv.computeFrenetFrames(nu, !!o.loop), P = [];
      for (let i = 0; i <= nu; i++) P.push(crv.getPointAt(i / nu));
      const R = (t) => { if (typeof rs === 'number') return rs; const k = t * (rs.length - 1), i = Math.min(rs.length - 2, Math.floor(k)); return lerp(rs[i], rs[i + 1], k - i); };
      const us = Array.from({ length: nu + 1 }, (_, i) => i), rows = o.loop ? us : [-1, ...us, nu + 1];
      parts[part].patch((i, v) => { const j = clamp(i, 0, nu), a = v * Math.PI * 2, r = i < 0 || i > nu ? 0.001 : R(j / nu), p = P[j], n = fr.normals[j], b = fr.binormals[j], fl = o.flat || 1; return [p.x + (n.x * Math.cos(a) + b.x * Math.sin(a) * fl) * r, p.y + (n.y * Math.cos(a) + b.y * Math.sin(a) * fl) * r, p.z + (n.z * Math.cos(a) + b.z * Math.sin(a) * fl) * r]; }, rows, nv, mat, { group: 't' + uid++, solid: true });
      return api;
    },
    ring(part, c, R, r, mat, o = {}) { const E = new THREE.Euler(...(o.rot || [Math.PI / 2, 0, 0])), k = 10, sy = o.sy || 1; return api.tube(part, Array.from({ length: k }, (_, i) => { const a = i / k * Math.PI * 2, v = new THREE.Vector3(Math.cos(a) * R, Math.sin(a) * R * sy, 0).applyEuler(E); return [c[0] + v.x, c[1] + v.y, c[2] + v.z]; }), r, mat, { loop: true, n: o.n || 14, sides: o.sides || 6 }); },
    /** A pair of eyes. gaze = pupil offset; lid material hides behind the eye until a blink. */
    eyes(y, z, dx, r, lid, o = {}) {
      for (const s of [-1, 1]) { const rr = r * (s < 0 && o.odd ? o.odd : 1); if (o.only && s !== o.only) continue;
        api.ball(HEAD, [s * dx, y, z], [rr, rr * 1.08, rr * 0.8], WHITE, { d: 0.75 }); const px = s * dx * (1 - (o.cross ?? 0.12)), pz = z - rr * 0.60;
        api.ball(HEAD, [px, y + (o.up || 0), pz], [rr * (o.pupil || 0.46), rr * (o.pupil || 0.46) * 1.15, rr * 0.30], INK, { d: 0.55 }); if (q > 0.5) api.ball(HEAD, [px + rr * 0.16, y + rr * 0.24 + (o.up || 0), pz - rr * 0.25], rr * 0.12, GLINT, { d: 0.35 });
        api.ball(LIDS, [s * dx, y, z + rr * 0.9], [rr * 1.12, rr * 1.18, rr * 1.0], lid, { d: 0.6 }); if (o.half) api.ball(HEAD, [s * dx, y + rr * 0.50, z - rr * 0.10], [rr * 1.12, rr * 0.72, rr * 0.92], lid, { d: 0.6 }); }
      return api;
    },
    mouth(y, z, w, h) { return api.ball(MOUTH, [0, y, z], [w, h, 0.03], MAW, { d: 0.6 }); },
    /** Arms reach from the shoulder to the wheel rim. */
    arms(sh, rig, sleeve, hand, r = 0.05, o = {}) {
      for (const s of [-1, 1]) { const S = [s * sh[0], sh[1], sh[2]], G = [s * rig.grip, rig.wheel[1] + 0.02, rig.wheel[2] + 0.02], P = s < 0 ? ARM_L : ARM_R; rig.shoulder[s < 0 ? 0 : 1] = S;
        api.tube(P, [S, [lerp(S[0], G[0], 0.45) + s * 0.07, lerp(S[1], G[1], 0.5) - 0.09, lerp(S[2], G[2], 0.45)], G], [r * 1.25, r, r * 0.85], sleeve, { n: 7 });
        if (o.claw) { api.ball(P, [G[0], G[1] + 0.02, G[2]], [0.085, 0.10, 0.07], hand, { d: 0.8 }); for (const k of [-1, 1]) api.tube(P, [[G[0] + k * 0.05, G[1] + 0.07, G[2]], [G[0] + k * 0.085, G[1] + 0.15, G[2] - 0.01], [G[0] + k * 0.018, G[1] + (k * s > 0 ? 0.23 : 0.20), G[2] - 0.02]], [0.045, 0.040, 0.008], hand, { n: 5, sides: 6 }); }
        else { api.ball(P, G, [r * 1.45, r * 1.35, r * 1.4], hand, { d: 0.7 }); if (q > 0.5) api.ball(P, [G[0] - s * r * 0.9, G[1] + r * 0.9, G[2] + r * 0.2], r * 0.55, hand, { d: 0.4 }); } }
      return api;
    },
  };
  return api;
}

// Each maker returns the pivots its parts turn about, and how its two gags move.
const CAST = [
  (k, rig) => { // Bolt: anxious enamel toaster, home-knitted scarf, bread that jumps when he does
    const EN = m(0.36, 0.52, 0.40, 0.28), BAND = m(0.62, 0.55, 0.38, 0.35), KNIT = m(0.60, 0.33, 0.03, 0.9), TOAST = m(0.55, 0.32, 0.12, 0.85), CRUST = m(0.22, 0.09, 0.025, 0.9), CARD = m(0.16, 0.18, 0.17);
    k.ball(BODY, [0, 0.17, 0.02], [0.17, 0.21, 0.14], CARD, { box: 0.35 }); k.ring(BODY, [0, 0.385, 0.01], 0.125, 0.052, KNIT); k.arms([0.17, 0.30, 0], rig, CARD, CREAM, 0.040);
    k.ball(HEAD, [0, 0.65, 0.01], [0.275, 0.20, 0.185], EN, { box: 0.62, d: 1.25 }); k.ball(HEAD, [0, 0.475, 0.01], [0.262, 0.035, 0.175], BAND, { box: 0.62 }); for (const z of [-0.055, 0.075]) k.ball(HEAD, [0, 0.845, z], [0.205, 0.012, 0.036], INK, { box: 0.6, d: 0.7 });
    for (const [z, t] of [[-0.055, -0.05], [0.075, 0.07]]) { k.ball(GAG_A, [t * 0.3, 0.855, z], [0.172, 0.115, 0.028], CRUST, { box: 0.55, rot: [0, 0, t], d: 0.9 }); for (const s of [-1, 1]) k.ball(GAG_A, [t * 0.3, 0.858, z + s * 0.0185], [0.146, 0.092, 0.014], TOAST, { box: 0.55, rot: [0, 0, t], d: 0.7 }); }
    k.eyes(0.70, -0.165, 0.112, 0.074, EN, { pupil: 0.36, cross: 0.10, odd: 1.12 }); for (const s of [-1, 1]) k.tube(HEAD, [[s * 0.185, 0.775, -0.19], [s * 0.12, 0.812, -0.205], [s * 0.05, 0.838, -0.20]], [0.008, 0.017, 0.012], INK, { n: 4, sides: 5 });
    k.ball(HEAD, [0, 0.628, -0.195], [0.030, 0.030, 0.026], INK, { d: 0.6 }); k.mouth(0.545, -0.178, 0.055, 0.032); k.ball(HEAD, [0.295, 0.70, 0.0], [0.030, 0.022, 0.05], BAND, { d: 0.6 }); k.ball(HEAD, [0.278, 0.67, 0.0], [0.006, 0.10, 0.012], INK, { box: 0.5, d: 0.5 });
    k.tube(HEAD, [[-0.16, 0.52, 0.185], [-0.10, 0.60, 0.215], [0.02, 0.56, 0.22], [0.12, 0.63, 0.20]], 0.013, INK, { n: 8, sides: 5 });
    k.tube(GAG_B, [[0.07, 0.41, 0.10], [0.13, 0.43, 0.22], [0.17, 0.36, 0.33], [0.19, 0.30, 0.42]], [0.045, 0.055, 0.060, 0.055], KNIT, { n: 7, flat: 0.45 });
    return { neck: [0, 0.44, 0.01], a: { at: [0, 0.80, 0], pop: 0.95, wob: 0.10 }, b: { at: [0.07, 0.41, 0.08], of: BODY, wind: [0.10, 0.5, 0.35] }, nerves: 1 };
  },
  (k, rig) => { // Dolores: pigeon, curlers in, judging your parking
    const GREY = m(0.20, 0.23, 0.28, 0.7), PALE = m(0.36, 0.39, 0.43, 0.7), SHEEN = m(0.06, 0.24, 0.20, 0.35, 0.3), PLUM = m(0.24, 0.08, 0.22, 0.4, 0.2), ROLL = m(0.66, 0.24, 0.40, 0.5), PIN = m(0.75, 0.62, 0.16, 0.4), BEAK = m(0.52, 0.34, 0.12, 0.45), SPEC = m(0.02, 0.33, 0.30, 0.25), BAR = m(0.045, 0.05, 0.065, 0.7);
    k.ball(BODY, [0, 0.19, 0.0], [0.235, 0.25, 0.20], PALE, { d: 1.1 }); k.ball(BODY, [0, 0.40, 0.0], [0.155, 0.13, 0.145], SHEEN); k.ball(BODY, [0, 0.335, -0.03], [0.185, 0.09, 0.165], PLUM); k.arms([0.20, 0.30, 0.02], rig, GREY, GREY, 0.060); for (const [P, s] of [[ARM_L, -1], [ARM_R, 1]]) k.ball(P, [s * 0.235, 0.27, -0.04], [0.045, 0.10, 0.085], BAR, { d: 0.6, rot: [0.5, 0, s * 0.3] });
    k.ball(HEAD, [0, 0.64, 0], [0.205, 0.195, 0.20], GREY, { d: 1.2 }); k.tube(HEAD, [[0, 0.615, -0.17], [0, 0.602, -0.25], [0, 0.565, -0.295]], [0.050, 0.034, 0.008], BEAK, { n: 4, sides: 7 }); k.ball(HEAD, [0, 0.645, -0.205], [0.044, 0.026, 0.030], WHITE, { d: 0.55 }); k.mouth(0.555, -0.185, 0.026, 0.020);
    k.eyes(0.685, -0.150, 0.098, 0.060, GREY, { pupil: 0.44 }); for (const s of [-1, 1]) { k.ring(HEAD, [s * 0.100, 0.685, -0.207], 0.070, 0.0125, SPEC, { rot: [0, -s * 0.22, s * 0.18], sy: 0.80, n: 12, sides: 5 }); k.tube(HEAD, [[s * 0.145, 0.725, -0.205], [s * 0.215, 0.785, -0.170]], [0.017, 0.006], SPEC, { n: 2, sides: 5 }); k.tube(HEAD, [[s * 0.168, 0.70, -0.19], [s * 0.212, 0.69, -0.02]], 0.007, SPEC, { n: 2, sides: 4 }); } k.tube(HEAD, [[-0.032, 0.692, -0.222], [0.032, 0.692, -0.222]], 0.009, SPEC, { n: 2, sides: 4 });
    const roll = (x, y, z, l, rz, rx = 0) => { const E = new THREE.Euler(rx, 0, rz), a = new THREE.Vector3(l, 0, 0).applyEuler(E); k.tube(GAG_A, [[x - a.x, y - a.y, z - a.z], [x + a.x, y + a.y, z + a.z]], 0.052, ROLL, { n: 2, sides: 9 }); for (const s of [-1, 1]) k.ball(GAG_A, [x + a.x * s * 1.05, y + a.y * s * 1.05, z + a.z * s * 1.05], [0.030, 0.030, 0.030], PIN, { d: 0.5 }); };
    roll(0, 0.842, -0.075, 0.082, 0); roll(0, 0.862, 0.040, 0.095, 0); roll(0, 0.798, 0.140, 0.090, 0); roll(0, 0.695, 0.195, 0.082, 0); roll(-0.152, 0.79, 0.025, 0.060, 0.9, 0.1); roll(0.152, 0.79, 0.025, 0.060, -0.9, 0.1);
    k.tube(GAG_B, [[0, 0.09, 0.17], [0, 0.10, 0.28], [0, 0.17, 0.36]], [0.09, 0.10, 0.08], BAR, { n: 4, flat: 0.3 });
    return { neck: [0, 0.46, 0], a: { at: [0, 0.76, 0.03], pop: 0.18, wob: 0.30 }, b: { at: [0, 0.10, 0.17], of: BODY, wind: [0.04, 0.2, 0.2] }, bob: 1 };
  },
  (k, rig) => { // Sir Crumb: a croissant sworn to a kitchen order of chivalry
    const BAKE = m(0.56, 0.27, 0.065, 0.55), DARK = m(0.34, 0.125, 0.026, 0.55), TASH = m(0.075, 0.028, 0.012, 0.6), TAB = m(0.56, 0.52, 0.40, 0.85), OLIVE = m(0.10, 0.17, 0.09, 0.8);
    k.ball(BODY, [0, 0.17, 0.02], [0.18, 0.22, 0.14], TAB, { box: 0.2 }); k.ball(BODY, [0, 0.20, -0.105], [0.045, 0.13, 0.035], OLIVE, { box: 0.4, d: 0.6 }); k.ball(BODY, [0, 0.235, -0.108], [0.11, 0.038, 0.034], OLIVE, { box: 0.4, d: 0.6 }); for (const s of [-1, 1]) k.ball(BODY, [s * 0.18, 0.325, 0.02], [0.078, 0.055, 0.080], STEEL, { d: 0.7 }); k.ball(BODY, [0, 0.42, 0.005], [0.105, 0.11, 0.095], DARK, { d: 0.7 }); k.arms([0.18, 0.30, 0.01], rig, TAB, STEEL, 0.042);
    for (let i = -3; i <= 3; i++) { const t = i / 3, a = t * 1.12, r = 0.215 - 0.048 * Math.abs(i); k.ball(HEAD, [Math.sin(a) * 0.245, 0.435 + Math.cos(a) * 0.215, 0.005 - Math.abs(t) * 0.03], [0.088 - Math.abs(i) * 0.012, r * 0.94, r * 0.92], i % 2 ? DARK : BAKE, { rot: [0, 0, -a], d: 0.85 }); }
    k.eyes(0.685, -0.155, 0.075, 0.050, BAKE, { pupil: 0.5 }); for (const s of [-1, 1]) k.tube(HEAD, [[s * 0.028, 0.752, -0.205], [s * 0.085, 0.772, -0.195], [s * 0.145, 0.748, -0.165]], [0.012, 0.019, 0.008], TASH, { n: 4, sides: 5 });
    k.mouth(0.535, -0.178, 0.040, 0.022); for (const s of [-1, 1]) k.tube(GAG_B, [[0, 0.605, -0.215], [s * 0.075, 0.578, -0.240], [s * 0.165, 0.590, -0.215], [s * 0.205, 0.650, -0.185], [s * 0.170, 0.678, -0.185]], [0.030, 0.038, 0.027, 0.014, 0.006], TASH, { n: 9, sides: 6 }); k.ball(HEAD, [0, 0.632, -0.210], [0.030, 0.027, 0.032], DARK, { d: 0.6 });
    // the helmet: colander, handles, feet on top
    k.ball(GAG_A, [0, 0.765, 0.02], [0.232, 0.185, 0.218], STEEL, { d: 1.2, bend: (v) => { if (v.y < 0) v.y *= 0.12; } }); k.ring(GAG_A, [0, 0.758, 0.02], 0.234, 0.016, STEEL, { n: 18, sides: 5 }); for (const s of [-1, 1]) k.tube(GAG_A, [[s * 0.225, 0.775, -0.04], [s * 0.295, 0.785, -0.03], [s * 0.295, 0.785, 0.07], [s * 0.225, 0.775, 0.08]], 0.013, STEEL, { n: 6, sides: 5 });
    const holes = rig.q > 0.5 ? 20 : 9; for (let i = 0; i < holes; i++) { const row = i % 2, a = i / holes * Math.PI * 2, e = row ? 0.92 : 0.42; k.ball(GAG_A, [Math.cos(a) * Math.cos(e) * 0.230, 0.768 + Math.sin(e) * 0.183, 0.02 + Math.sin(a) * Math.cos(e) * 0.216], 0.019, INK, { d: 0.35 }); } k.ring(GAG_A, [0, 0.950, 0.02], 0.062, 0.014, STEEL, { n: 9, sides: 5 });
    return { neck: [0, 0.40, 0], a: { at: [0, 0.76, 0.02], pop: 0.34, wob: 0.22, tilt: 0.10 }, b: { at: [0, 0.60, -0.21], of: HEAD, wob: 0.35, flap: 0.10 }, proud: 1 };
  },
  (k, rig) => { // Moss: a pond that learned to drive, mostly asleep
    const GOO = m(0.155, 0.215, 0.050, 0.28), SPOT = m(0.30, 0.34, 0.10, 0.4), DEEP = m(0.065, 0.10, 0.028, 0.4), TUBE = m(0.62, 0.30, 0.02, 0.4), RUB = m(0.03, 0.03, 0.035, 0.6), PAD = m(0.05, 0.20, 0.10, 0.5), PET = m(0.68, 0.38, 0.48, 0.6);
    k.ball(BODY, [0, 0.16, 0.02], [0.295, 0.23, 0.215], GOO, { d: 1.1 }); k.ball(HEAD, [0, 0.53, 0.0], [0.275, 0.34, 0.225], GOO, { d: 1.4, bend: (v) => { const t = v.y / 0.34; v.x *= 1 - 0.18 * t; v.z *= 1 - 0.12 * t; v.x += 0.012 * Math.sin(v.y * 22); } }); k.arms([0.25, 0.27, 0], rig, GOO, GOO, 0.058);
    for (const [x, y, z, r] of [[0.17, 0.44, 0.165, 0.045], [-0.12, 0.60, 0.185, 0.055], [0.07, 0.70, 0.165, 0.034], [-0.21, 0.40, 0.09, 0.040], [0.225, 0.60, 0.03, 0.040], [-0.02, 0.41, 0.215, 0.036]]) k.ball(HEAD, [x, y, z], [r, r, r * 0.6], SPOT, { d: 0.5 });
    for (const [x, l] of [[-0.20, 0.10], [-0.07, 0.15], [0.10, 0.11], [0.21, 0.13]]) k.tube(HEAD, [[x * 0.95, 0.40, 0.19 - Math.abs(x) * 0.35], [x, 0.40 - l, 0.22 - Math.abs(x) * 0.3]], [0.030, 0.014], DEEP, { n: 2, sides: 5 });
    k.eyes(0.655, -0.165, 0.095, 0.070, DEEP, { half: 1, pupil: 0.46, up: -0.022, odd: 0.86 }); k.mouth(0.485, -0.212, 0.085, 0.022); for (const s of [-1, 1]) k.ball(HEAD, [s * 0.155, 0.545, -0.178], [0.040, 0.024, 0.020], SPOT, { d: 0.45 });
    k.tube(GAG_A, [[0.055, 0.485, -0.225], [0.17, 0.465, -0.225], [0.285, 0.53, -0.12], [0.300, 0.74, -0.06], [0.290, 0.93, -0.03], [0.275, 0.985, 0.03]], [0.026, 0.028, 0.030, 0.030, 0.030, 0.034], TUBE, { n: 13, sides: 7 }); k.ring(GAG_A, [0.294, 0.86, -0.04], 0.032, 0.013, RUB, { n: 8, sides: 5 }); k.ring(GAG_A, [0.298, 0.70, -0.065], 0.032, 0.013, RUB, { n: 8, sides: 5 });
    k.ball(GAG_B, [-0.05, 0.865, 0.02], [0.150, 0.016, 0.140], PAD, { d: 0.9, rot: [0.08, 0, 0.12] }); for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2; k.ball(GAG_B, [-0.08 + Math.cos(a) * 0.034, 0.900, 0.03 + Math.sin(a) * 0.034], [0.028, 0.022, 0.028], PET, { d: 0.42 }); } k.ball(GAG_B, [-0.08, 0.915, 0.03], 0.021, TUBE, { d: 0.42 });
    return { neck: [0, 0.28, 0], a: { at: [0.10, 0.49, -0.20], pop: 0.05, wob: 0.26 }, b: { at: [-0.05, 0.86, 0.02], pop: 0.30, wob: 0.20 }, goo: 1 };
  },
  (k, rig) => { // Biscuit: raccoon with an official vest and no official job
    const FUR = m(0.20, 0.185, 0.17, 0.85), DARK = m(0.030, 0.027, 0.028, 0.8), PALE = m(0.62, 0.58, 0.50, 0.85), VIS = m(0.50, 0.68, 0.02, 0.55), TAPE = m(0.68, 0.70, 0.70, 0.25, 0.2), PINK = m(0.42, 0.20, 0.17, 0.8);
    k.ball(BODY, [0, 0.17, 0.01], [0.215, 0.235, 0.18], VIS, { d: 1.1 }); k.ball(BODY, [0, 0.24, -0.14], [0.052, 0.17, 0.060], PALE, { d: 0.6 }); k.ring(BODY, [0, 0.13, 0.01], 0.212, 0.020, TAPE, { sy: 0.84, n: 16, sides: 5 }); for (const s of [-1, 1]) k.tube(BODY, [[s * 0.115, 0.10, 0.175], [s * 0.125, 0.27, 0.165], [s * 0.115, 0.385, 0.07], [s * 0.12, 0.33, -0.12], [s * 0.12, 0.12, -0.165]], 0.019, TAPE, { n: 9, sides: 4 }); k.ball(BODY, [0, 0.43, 0.01], [0.12, 0.11, 0.11], FUR, { d: 0.7 }); k.arms([0.18, 0.30, 0.01], rig, FUR, DARK, 0.048);
    k.ball(HEAD, [0, 0.64, 0.01], [0.265, 0.195, 0.19], FUR, { d: 1.3 }); for (const s of [-1, 1]) { k.tube(HEAD, [[s * 0.19, 0.60, 0], [s * 0.28, 0.565, 0.01], [s * 0.325, 0.51, 0.02]], [0.095, 0.060, 0.008], PALE, { n: 4, sides: 6 }); k.ball(HEAD, [s * 0.115, 0.665, -0.135], [0.098, 0.066, 0.062], DARK, { rot: [0, 0, -s * 0.30], d: 0.8 }); k.ball(HEAD, [s * 0.105, 0.742, -0.132], [0.085, 0.024, 0.040], PALE, { rot: [0, 0, -s * 0.22], d: 0.6 }); }
    k.ball(HEAD, [0, 0.585, -0.175], [0.095, 0.062, 0.095], PALE, { d: 0.8 }); k.ball(HEAD, [0, 0.622, -0.262], [0.036, 0.027, 0.024], INK, { d: 0.6 }); k.mouth(0.548, -0.228, 0.036, 0.020); k.eyes(0.668, -0.165, 0.100, 0.044, DARK, { pupil: 0.58 }); k.tube(HEAD, [[0, 0.70, -0.185], [0, 0.80, -0.09], [0, 0.83, 0.03]], [0.020, 0.034, 0.012], DARK, { n: 4, sides: 5 });
    for (const s of [-1, 1]) { k.ball(GAG_A, [s * 0.180, 0.825, 0.015], [0.068, 0.078, 0.036], FUR, { rot: [0, 0, -s * 0.35], d: 0.75 }); k.ball(GAG_A, [s * 0.181, 0.822, -0.010], [0.044, 0.053, 0.026], PINK, { rot: [0, 0, -s * 0.35], d: 0.55 }); }
    for (let i = 0; i < 6; i++) { const t = i / 5; k.ball(GAG_B, [0.245 + 0.02 * Math.sin(t * 5), 0.15 + t * 0.50, 0.245 + Math.sin(t * 2.6) * 0.07], [0.082 + 0.024 * Math.sin(t * 3) - t * 0.03, 0.068, 0.078 + 0.02 * Math.sin(t * 3) - t * 0.03], i % 2 ? DARK : PALE, { d: 0.62 }); }
    return { neck: [0, 0.44, 0.01], a: { at: [0, 0.77, 0.01], pop: 0.05, wob: 0.16 }, b: { at: [0.22, 0.12, 0.22], of: BODY, wob: 0.30, wind: [0.04, 0.05, 0.12] } };
  },
  (k, rig) => { // Captain Kelp: retired from the sea, not from shouting
    const SH = m(0.62, 0.30, 0.035, 0.38), DK = m(0.36, 0.135, 0.018, 0.42), BELLY = m(0.70, 0.50, 0.22, 0.55), NAVY = m(0.018, 0.030, 0.050, 0.7), GOLD = m(0.62, 0.42, 0.08, 0.3, 0.6);
    for (let i = 0; i < 4; i++) k.ball(BODY, [0, 0.03 + i * 0.105, 0.01], [0.205 - i * 0.012, 0.078, 0.165 - i * 0.008], i % 2 ? DK : SH, { d: 0.95 }); k.ball(BODY, [0, 0.20, -0.105], [0.11, 0.19, 0.075], BELLY, { d: 0.7 }); k.arms([0.19, 0.31, 0], rig, DK, SH, 0.040, { claw: true });
    k.ball(HEAD, [0, 0.62, 0.02], [0.195, 0.235, 0.20], SH, { d: 1.3, bend: (v) => { const t = v.y / 0.235; v.x *= 1 + 0.12 * t; v.z += t > 0 ? -0.03 * t : 0; } }); k.ball(HEAD, [0, 0.70, 0.105], [0.155, 0.15, 0.125], DK, { d: 0.9 }); for (const y of [0.56, 0.64]) k.tube(HEAD, [[-0.17, y, 0.13], [0, y - 0.02, 0.232], [0.17, y, 0.13]], 0.014, DK, { n: 6, sides: 4 });
    k.eyes(0.69, -0.150, 0.092, 0.062, SH, { only: 1, pupil: 0.44, up: -0.004 }); k.ball(HEAD, [-0.092, 0.69, -0.168], [0.070, 0.062, 0.030], INK, { d: 0.75, box: 0.2 }); k.tube(HEAD, [[-0.13, 0.735, -0.155], [0.02, 0.80, -0.175], [0.19, 0.835, -0.03]], 0.009, INK, { n: 5, sides: 4 }); k.tube(HEAD, [[-0.15, 0.70, -0.135], [-0.225, 0.71, 0.02], [-0.13, 0.76, 0.20], [0.08, 0.82, 0.19], [0.20, 0.835, 0.02]], 0.009, INK, { n: 8, sides: 4 });
    k.tube(HEAD, [[0.035, 0.772, -0.205], [0.095, 0.792, -0.200], [0.150, 0.770, -0.165]], [0.012, 0.018, 0.008], DK, { n: 3, sides: 5 }); k.mouth(0.565, -0.182, 0.060, 0.030); for (const s of [-1, 1]) for (const j of [0, 1]) k.tube(HEAD, [[s * (0.035 + j * 0.05), 0.595, -0.185], [s * (0.06 + j * 0.075), 0.560, -0.232], [s * (0.05 + j * 0.085), 0.490 + j * 0.02, -0.215]], [0.023, 0.019, 0.007], j ? DK : BELLY, { n: 4, sides: 5 });
    for (const s of [-1, 1]) k.tube(GAG_A, rig.open ? [[s * 0.06, 0.79, -0.165], [s * 0.15, 0.93, -0.20], [s * 0.28, 1.00, -0.06], [s * 0.40, 0.97, 0.16], [s * 0.46, 0.87, 0.34]] : [[s * 0.06, 0.79, -0.165], [s * 0.13, 0.89, -0.19], [s * 0.21, 0.92, -0.05], [s * 0.26, 0.88, 0.14], [s * 0.27, 0.78, 0.32]], [0.017, 0.013, 0.010, 0.008, 0.005], DK, { n: 10, sides: 5 });
    k.ball(GAG_B, [0.02, 0.890, 0.03], [0.105, 0.050, 0.100], CREAM, { d: 0.85, rot: [0, 0, -0.14] }); k.ring(GAG_B, [0.018, 0.862, 0.03], 0.083, 0.020, NAVY, { rot: [Math.PI / 2, -0.14, 0], n: 12, sides: 5 }); k.ball(GAG_B, [0.012, 0.852, -0.066], [0.075, 0.010, 0.050], INK, { d: 0.6, rot: [0.25, 0, -0.14] }); k.ball(GAG_B, [0.018, 0.884, -0.070], [0.021, 0.021, 0.012], GOLD, { d: 0.45 });
    return { neck: [0, 0.42, 0.01], a: { at: [0, 0.79, -0.15], pop: 0.02, wob: 0.34, wind: [0.05, 0.05, 0.05] }, b: { at: [0.02, 0.85, 0.03], pop: 0.42, wob: 0.22 }, proud: 1 };
  },
  (k, rig) => { // Nana Turbo: sees over the wheel, just; hair rated for 200
    const SKIN = m(0.52, 0.29, 0.18, 0.6), HAIR = m(0.40, 0.33, 0.54, 0.8), HI = m(0.54, 0.47, 0.66, 0.8), BAND = m(0.72, 0.70, 0.64, 0.6), CARDI = m(0.035, 0.19, 0.165, 0.9), PEARL = m(0.74, 0.70, 0.62, 0.2), BLUSH = m(0.62, 0.24, 0.20, 0.7), WIRE = m(0.55, 0.40, 0.10, 0.3, 0.6);
    k.ball(BODY, [0, 0.15, 0.01], [0.20, 0.21, 0.16], CARDI, { d: 1 }); k.ball(BODY, [0, 0.24, -0.125], [0.050, 0.11, 0.040], CREAM, { d: 0.55 }); for (let i = 0; i < (rig.q > 0.5 ? 9 : 5); i++) { const a = lerp(-1.15, 1.15, i / (rig.q > 0.5 ? 8 : 4)); k.ball(BODY, [Math.sin(a) * 0.135, 0.335 - Math.cos(a) * 0.035, -0.02 - Math.cos(a) * 0.125], 0.023, PEARL, { d: 0.45 }); } k.arms([0.17, 0.27, 0], rig, CARDI, SKIN, 0.042);
    k.ball(HEAD, [0, 0.535, -0.075], [0.150, 0.150, 0.130], SKIN, { d: 1.1 }); k.ball(HEAD, [0, 0.515, -0.215], [0.032, 0.028, 0.030], BLUSH, { d: 0.55 }); for (const s of [-1, 1]) { k.ball(HEAD, [s * 0.098, 0.488, -0.158], [0.040, 0.032, 0.028], BLUSH, { d: 0.5 }); k.ring(HEAD, [s * 0.066, 0.560, -0.208], 0.050, 0.008, WIRE, { rot: [0, -s * 0.18, 0], n: 11, sides: 4 }); k.tube(HEAD, [[s * 0.03, 0.635, -0.195], [s * 0.075, 0.642, -0.188], [s * 0.115, 0.618, -0.165]], [0.008, 0.013, 0.006], HAIR, { n: 3, sides: 4 }); }
    k.eyes(0.560, -0.172, 0.066, 0.040, SKIN, { pupil: 0.55 }); k.mouth(0.455, -0.182, 0.050, 0.022);
    k.ball(GAG_A, [0, 0.700, 0.045], [0.300, 0.255, 0.265], HAIR, { d: 1.2 }); const n = rig.q > 0.5 ? 15 : 8; for (let i = 0; i < n; i++) { const t = (i + 0.5) / n, e = Math.asin(1 - 1.55 * t), a = i * 2.39996; const x = Math.cos(a) * Math.cos(e), z = Math.sin(a) * Math.cos(e); if (z < -0.55 && e < 0.35) continue; if (Math.abs(x) < 0.30 && e > 0.2) continue; k.ball(GAG_A, [x * 0.270, 0.705 + Math.sin(e) * 0.225, 0.045 + z * 0.235], [0.092, 0.084, 0.088], i % 2 ? HI : HAIR, { d: 0.62 }); }
    k.tube(GAG_A, [[0, 0.80, -0.225], [0, 0.935, -0.09], [0, 0.965, 0.06], [0, 0.885, 0.24], [0, 0.72, 0.318], [0, 0.55, 0.285]], [0.040, 0.050, 0.052, 0.052, 0.050, 0.030], BAND, { n: 12, sides: 6, flat: 1 });
    k.ball(GAG_B, [0.18, 0.30, 0.13], [0.001, 0.001, 0.001], CARDI, { d: 0.3 });
    return { neck: [0, 0.38, -0.03], a: { at: [0, 0.56, 0.02], pop: 0.10, wob: 0.20, jelly: 1 }, b: { at: [0, 0.3, 0], of: BODY }, small: 1 };
  },
  (k, rig) => { // Gherkin: has been in one accident already and expects another
    const SKN = m(0.215, 0.300, 0.055, 0.35), LT = m(0.36, 0.43, 0.12, 0.4), FOAM = m(0.70, 0.64, 0.52, 0.85), STRAP = m(0.10, 0.042, 0.018, 0.8), BRASS = m(0.52, 0.34, 0.08, 0.3, 0.7), LENS = m(0.10, 0.26, 0.28, 0.08, 0.2), LEAF = m(0.10, 0.17, 0.03, 0.6), SWEAT = m(0.45, 0.66, 0.74, 0.1), JKT = m(0.15, 0.085, 0.045, 0.7);
    k.ball(BODY, [0, 0.16, 0.01], [0.180, 0.23, 0.155], JKT, { d: 1 }); k.ball(BODY, [0, 0.27, -0.115], [0.060, 0.12, 0.045], LT, { d: 0.55 }); k.ball(BODY, [0, 0.405, 0.0], [0.195, 0.070, 0.180], FOAM, { box: 0.45, d: 1.0 }); k.ball(BODY, [0, 0.405, 0.172], [0.055, 0.045, 0.018], STRAP, { box: 0.5, d: 0.5 }); k.arms([0.16, 0.29, 0], rig, JKT, SKN, 0.040);
    const lean = (v) => { v.x += 0.045 * (v.y / 0.28) ** 2; }; k.ball(HEAD, [0, 0.69, 0], [0.175, 0.285, 0.170], SKN, { d: 1.4, bend: lean }); const bumps = rig.q > 0.5 ? 16 : 8; for (let i = 0; i < bumps; i++) { const a = i * 2.4 + 0.5, y = -0.20 + 0.42 * i / bumps, s = Math.sqrt(1 - (y / 0.285) ** 2), x = Math.cos(a) * s * 0.172, z = Math.sin(a) * s * 0.166; if (z < -0.08) continue; k.ball(HEAD, [x + 0.045 * (y / 0.28) ** 2, 0.69 + y, z], 0.026, LT, { d: 0.42 }); }
    k.eyes(0.690, -0.142, 0.068, 0.066, SKN, { pupil: 0.32, cross: 0.22, odd: 1.10 }); for (const s of [-1, 1]) k.tube(HEAD, [[s * 0.025, 0.788, -0.165], [s * 0.075, 0.778, -0.168], [s * 0.125, 0.748, -0.140]], [0.012, 0.012, 0.007], LEAF, { n: 3, sides: 4 }); k.mouth(0.560, -0.150, 0.052, 0.020); k.ball(HEAD, [0.155, 0.785, -0.085], [0.016, 0.028, 0.014], SWEAT, { d: 0.45 }); k.ball(HEAD, [-0.160, 0.735, -0.080], [0.013, 0.022, 0.012], SWEAT, { d: 0.45 });
    for (const s of [-1, 1]) { k.ball(GAG_A, [0.022 + s * 0.070, 0.862, -0.128], [0.064, 0.054, 0.030], BRASS, { d: 0.8 }); k.ball(GAG_A, [0.022 + s * 0.070, 0.862, -0.147], [0.049, 0.041, 0.022], LENS, { d: 0.65 }); } k.ring(GAG_A, [0.022, 0.862, 0.0], 0.142, 0.020, STRAP, { n: 14, sides: 5, sy: 0.97 });
    k.tube(GAG_B, [[0.045, 0.955, 0], [0.055, 0.985, 0.01], [0.09, 1.005, 0.03]], [0.022, 0.016, 0.010], LEAF, { n: 3, sides: 5 }); k.ball(GAG_B, [0.115, 0.995, 0.06], [0.050, 0.012, 0.030], LEAF, { d: 0.5, rot: [0.2, 0.5, -0.3] });
    return { neck: [0, 0.44, 0], a: { at: [0.02, 0.862, 0], pop: 0.0, drop: 0.175, wob: 0.04 }, b: { at: [0.045, 0.955, 0], wob: 0.5, wind: [0, 0.05, 0.1] }, nerves: 1.6, stiff: 1 };
  },
];

const cache = new Map();
function template(index, quality, style) {
  const key = index + quality + style; if (cache.has(key)) return cache.get(key);
  const g = shapeOf(style), seat = g.seat3, q = quality === 'low' ? 0.40 : quality === 'med' ? 0.56 : 0.70, K = seat.k;
  const w = [0, (seat.wheel[1] - seat.y) / K, (seat.wheel[2] - seat.z) / K], rig = { q, wheel: w, grip: 0.158 / K, shoulder: [], open: !!g.open };
  const k = clay(q), spec = CAST[index](k, rig);
  const T = k.parts.map((b) => b.finish(0)), n = T.reduce((a, t) => a + t.count, 0);
  const pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3), col = new Float32Array(n * 3), mat = new Float32Array(n * 3), idx = []; let o = 0;
  T.forEach((t, part) => { pos.set(t.pos, o * 3); nrm.set(t.nrm, o * 3); col.set(t.col, o * 3); for (let i = 0; i < t.count; i++) { mat[(o + i) * 3] = part; mat[(o + i) * 3 + 1] = t.mat[i * 4 + 1]; mat[(o + i) * 3 + 2] = t.mat[i * 4 + 2]; } for (const i of t.index) idx.push(i + o); o += t.count; });
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3)); geo.setAttribute('color', new THREE.BufferAttribute(col, 3)); geo.setAttribute('aPart', new THREE.BufferAttribute(mat, 3)); geo.setIndex(n > 65535 ? idx : new THREE.BufferAttribute(new Uint16Array(idx), 1)); geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.5, 0), 1.3);
  const t = { geo, spec, rig, seat, open: !!g.open, tris: idx.length / 3 }; cache.set(key, t); return t;
}

function driverMaterial(u) {
  const mt = new THREE.MeshStandardMaterial({ vertexColors: true });
  mt.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', 'attribute vec3 aPart; uniform mat4 uBone[8]; varying vec2 vRM;\n#include <common>')
      .replace('#include <beginnormal_vertex>', 'mat4 bone = uBone[int(aPart.x + .5)]; vRM = aPart.yz;\nvec3 objectNormal = mat3(bone) * normal;')
      .replace('#include <begin_vertex>', 'vec3 transformed = (bone * vec4(position, 1.)).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vRM;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vRM.x;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vRM.y;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * .20;');   // cabin fill, so the driver reads through the glass
  };
  mt.customProgramCacheKey = () => 'hs-driver'; return mt;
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

export class Driver {
  constructor(index, quality, style) {
    this.index = CAST[index] ? index | 0 : 0; const t = this.t = template(this.index, quality, style), S = t.seat;
    this.bones = Array.from({ length: N }, () => new THREE.Matrix4()); this.mat = driverMaterial({ uBone: { value: this.bones } });
    this.geo = new THREE.BufferGeometry(); for (const k of ['position', 'normal', 'color', 'aPart']) { const a = t.geo.attributes[k]; this.geo.setAttribute(k, new THREE.BufferAttribute(a.array, a.itemSize)); } this.geo.setIndex(new THREE.BufferAttribute(t.geo.index.array, 1)); this.geo.boundingSphere = t.geo.boundingSphere;
    const M = this.mesh = new THREE.Mesh(this.geo, this.mat); M.name = 'driver'; M.position.set(-S.x, S.y - COM_H, S.z + 0.02); M.scale.setScalar(S.k); M.castShadow = t.open; M.receiveShadow = t.open;
    this.t0 = index * 1.7; this.time = 0; this.blink = 1.5 + index * 0.3; this.last = 0;
    Object.assign(this, { lean: 0, leanV: 0, nod: 0, nodV: 0, sq: 0, sqV: 0, ga: 0, gaV: 0, gb: 0, gbV: 0, look: 0, wave: 0, open: 0, shock: 0, steer: 0 });
    this.update(0, null);
  }
  /** A knock, 0..1. */
  jolt(p) { p = clamp(p, 0, 1); this.gaV += 3 + p * 9; this.gbV += (Math.random() < 0.5 ? -1 : 1) * (2 + p * 9); this.sqV -= p * 5; this.shock = Math.max(this.shock, 0.35 + p * 0.9); }
  /** st: { accel: {x right, y up, z back}, steer (rad, + right), air (s), speed, boost } */
  update(dt, st) {
    const { spec: c, rig } = this.t, B = this.bones, A = st?.accel, ax = A ? clamp(A.x, -30, 30) : 0, ay = A ? clamp(A.y, -60, 60) : 0, az = A ? clamp(A.z, -40, 40) : 0, air = st?.air || 0, sp = Math.abs(st?.speed || 0);
    dt = Math.min(dt, 0.05); this.time += dt; const t = this.time + this.t0, stiff = c.stiff ? 0.45 : 1, wild = air > 0.3;
    const mag = Math.hypot(ax, ay * 0.7, az); if (dt > 0 && mag > 26 && mag > this.last * 1.4 && this.time - (this.jt || -1) > 0.25) { this.jt = this.time; this.jolt((mag - 20) / 30); } this.last = mag;
    if (dt > 0) for (let i = 0, h = dt / 2; i < 2; i++) { spring(this, 0, 'lean', 'leanV', clamp(ax * 0.017, -0.34, 0.34) * (c.stiff ? 0.7 : 1), 95, 11, h); spring(this, 0, 'nod', 'nodV', clamp(-az * 0.014, -0.30, 0.26), 95, 11, h); spring(this, 0, 'sq', 'sqV', clamp(-ay * 0.007, -0.24, 0.10), 170, 13, h); spring(this, 0, 'ga', 'gaV', 0, 120, 7, h); spring(this, 0, 'gb', 'gbV', -this.leanV * 0.12, 90, 5.5, h); }
    const E = (n, v, k) => { this[n] += (v - this[n]) * (dt > 0 ? 1 - Math.exp(-dt * k) : 1); };
    this.shock = Math.max(0, this.shock - dt * 1.1); E('steer', clamp(st?.steer || 0, -0.62, 0.62), 14); E('look', -this.steer * 1.15, 8); E('wave', wild && !c.stiff ? 1 : 0, 9); E('open', wild || this.shock > 0.05 || st?.boost ? 1 : 0, 14);
    const wob = (f, p = 0) => Math.sin(t * f + p), sq = clamp(this.sq, -0.30, 0.16), goo = c.goo ? 1.5 : 1, sy = 1 + sq * goo + 0.008 * wob(2.1), sx = 1 - sq * 0.55 * goo;
    const nerves = c.nerves ? c.nerves * (0.004 + 0.006 * Math.min(1, sp / 30)) * wob(47) : 0;
    joint(B[BODY], null, [0, 0, 0], this.nod * 0.6, 0, this.lean * 0.75, nerves, 0, 0, sx, sy, sx);
    const cruise = wob(6.3) * 0.012 * Math.min(1, sp / 12), peck = c.bob ? Math.max(0, wob(5.2)) ** 4 * 0.045 * Math.min(1, sp / 6) : 0, idle = sp < 1 ? wob(0.55) * 0.22 * (c.stiff ? 0.3 : 1) : 0;
    joint(B[HEAD], B[BODY], c.neck, (this.nod * 0.9 + cruise + (wild ? 0.10 : 0) - (c.proud ? -0.05 : 0)) * stiff, (this.look + idle) * (c.stiff ? 0.35 : 1), (this.lean * 0.55 + this.gb * 0.03) * stiff, 0, cruise * 0.5, -peck, 1, 1 + this.open * 0.035 + sq * 0.5, 1);
    // hands stay on the rim and follow it round; one lets go to wave in the air
    const sw = this.steer * 1.5, dy = -Math.sin(sw) * rig.grip / 0.46, L = rig.shoulder;
    joint(B[ARM_L], B[BODY], L[0], -dy * -0.95 - this.nod * 0.5, 0, -this.lean * 0.6); joint(B[ARM_R], B[BODY], L[1], -dy * 0.95 * (1 - this.wave) - this.nod * 0.5 + this.wave * 1.75, this.wave * -0.15, -this.lean * 0.6 * (1 - this.wave) + this.wave * (-0.25 + 0.38 * wob(13)));
    const gag = (out, G, v, vel) => { if (!G) return joint(out, B[HEAD], [0, 0, 0], 0, 0, 0); const wd = G.wind, gust = Math.min(1, sp / 25), up = Math.min(this.t.open ? 0.5 : 0.085, Math.max(0, v) * (G.pop || 0) * 0.62),   // under a roof there is only so much room
       fall = G.drop ? clamp(Math.abs(v) * 1.4 + (wild ? 1 : 0) * 0 + (this.shock > 0.05 ? 1 : 0), 0, 1) * G.drop : 0, j = G.jelly ? 1 + clamp(v, -1, 1) * 0.10 : 1;
      joint(out, B[G.of ?? HEAD], G.at, (wd ? wd[1] * gust * (0.35 + 0.5 * wob(11)) * 0.5 - wd[1] * gust * 0.3 : 0) + v * (G.wob || 0) * 0.25 + (G.wob || 0) * cruise * 2, wd ? wd[2] * gust * wob(8.3, 1) : 0, (G.wob || 0) * (vel * 0.55 - this.lean * 0.5) + (G.tilt || 0) + (G.flap || 0) * wob(17) * gust, 0, up - fall, G.drop ? -fall * 0.05 : 0, 2 - j, j, 2 - j); };
    gag(B[GAG_A], c.a, this.ga + (wild ? 0.10 + 0.05 * wob(9) : 0), this.gb); gag(B[GAG_B], c.b, this.ga * 0.7, this.gb);
    this.blink -= dt; if (this.blink < -0.13) this.blink = 1.2 + ((this.time * 7.3) % 1) * 3.2 * (c.nerves ? 0.45 : 1); const shut = this.blink < 0 && !this.shock ? 1 : 0;
    joint(B[LIDS], B[HEAD], [0, 0, 0], 0, 0, 0, 0, 0, shut ? -0.095 : 0); if (!shut) B[LIDS].scale(_s.set(0.0001, 0.0001, 0.0001));
    joint(B[MOUTH], B[HEAD], this._mouthAt(), 0, 0, 0, 0, -this.open * 0.012, 0, 1 - this.open * 0.15, 0.32 + this.open * 1.15 + (wild ? 0.15 * wob(19) : 0), 1);
  }
  _mouthAt() { if (this.mAt) return this.mAt; const p = this.t.geo.attributes.position, q = this.t.geo.attributes.aPart; let n = 0, c = [0, 0, 0]; for (let i = 0; i < p.count; i++) if (q.getX(i) === MOUTH) { c[0] += p.getX(i); c[1] += p.getY(i); c[2] += p.getZ(i); n++; } return (this.mAt = c.map((v) => v / (n || 1))); }
  setGhost(on) { this.mat.transparent = on; this.mat.opacity = on ? 0.32 : 1; this.mat.needsUpdate = true; }
  dispose() { this.mesh.parent?.remove(this.mesh); this.geo.dispose(); this.mat.dispose(); }
}
/** One posed character for a cabin style. Add `.mesh` to the car group and call `.update(dt, state)`. */
export function buildDriver(index, quality = 'med', { style = 0 } = {}) { return new Driver(clamp(index | 0, 0, CAST.length - 1), quality, style); }
