// Pedestrians: a cast of vinyl-toy grown-ups who stroll fixed loops as a pure function of the shared clock.
// A city-wide population exists on paper; each client draws the ones nearest its camera, so everyone meets the same
// people in the same places. Leaping aside, being bowled over and getting up again are local and need no network traffic.
//
// One skinned mesh holds a figure with a whole wardrobe; every instance shows its own pick. Joints are posed on the CPU
// (planted feet by two-bone IK) and handed to the vertex shader in a small float texture.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GROUPS, clamp, lerp, rng } from './config.js?v=mycf5zzp';

const COUNT = { low: 24, med: 40, high: 60 };
const BODIES = { low: 6, med: 10, high: 14 };
const RANGE = { low: 95, med: 140, high: 190 };
const WALK = 0, DODGE = 1, DOWN = 2, AWAY = 3, RISE = 4, LOST = 5;
const PI = Math.PI, TAU = PI * 2;

/* ------------------------------------------------------------------ colours */

const SKIN = [0xf2c9a6, 0xdca37a, 0xb97d53, 0x9a6844, 0x7d523a, 0xe8b591];
const HAIR = [0x231a16, 0x452c1e, 0x6e4a2c, 0xa87c48, 0x9a958c, 0xd8d2c6, 0x7a3b22];
// outfits: top, legs, accent. Muted, so the cars stay the loudest things in town
const OUTFITS = [
  [0x59707a, 0x2c313a, 0xd9b04a], [0x8d7a5c, 0x3a3f4b, 0x4f6b62], [0x47584c, 0x6d6250, 0xc98f4e], [0xc9bda2, 0x39424f, 0x7d4d3e],
  [0x39434f, 0x59606a, 0xd8cdb4], [0xb98a45, 0x2f3540, 0xe6dcc6], [0x7a5a4a, 0x2e2f35, 0x8fa39a], [0x9aa79c, 0x4a4238, 0xb87848],
  [0x5e5068, 0x2f3038, 0xcabf9f], [0xd8cfba, 0x5b6657, 0x55707e], [0x6d7f8e, 0x40382f, 0xc6a060], [0x4c4a46, 0x77695a, 0x9c5a44],
];

/* ------------------------------------------------------------------ skeleton */

// joint pivots in the standing figure (metres, facing -Z, left = -X)
const HIP = 0.82, KNEE = 0.45, ANKLE = 0.08, THIGH = HIP - KNEE, SHIN = KNEE - ANKLE;
const B = { pelvis: 0, chest: 1, head: 2, armL: 3, foreL: 4, armR: 5, foreR: 6, thighL: 7, shinL: 8, footL: 9, thighR: 10, shinR: 11, footR: 12, hemF: 13, hemB: 14 };
const NB = 15;
const PIVOT = [[0, HIP, 0], [0, 0.95, 0], [0, 1.335, 0.005], [-0.176, 1.235, 0], [-0.176, 0.99, 0], [0.176, 1.235, 0], [0.176, 0.99, 0],
  [-0.082, HIP, 0], [-0.082, KNEE, 0], [-0.082, ANKLE, 0], [0.082, HIP, 0], [0.082, KNEE, 0], [0.082, ANKLE, 0], [0, 0.86, 0], [0, 0.86, 0]];
const PARENT = [-1, 0, 1, 1, 3, 1, 5, 0, 7, 8, 0, 10, 11, 0, 0];
// a pose = 3 angles per joint (joint 0 = pelvis lean, turn, sway) + pelvis shift x, y, z
const NP = NB * 3 + 3, PX = NB * 3, PY = PX + 1, PZ = PX + 2;

/* ------------------------------------------------------------------ figure */

const PAINT = { skin: 0, top: 1, legs: 2, hair: 3, shoe: 4, accent: 5, ink: 6, cream: 7 };
// wardrobe slots: 1 hair, 2 hat, 3 garment, 4 carried, 5 face, 6 neck. 0 = always worn
const FREE = [0, 0];

function figure(low) {
  const parts = [], seg = low ? 7 : 11;
  const finish = (g, paint, kit, weigh, girth = 0) => {
    const p = g.attributes.position, n = p.count, skin = new Float32Array(n * 4), k = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const w = weigh(p.getX(i), p.getY(i), p.getZ(i));
      skin[i * 4] = w[0]; skin[i * 4 + 1] = w[1] ?? w[0]; skin[i * 4 + 2] = w[2] ?? 0; skin[i * 4 + 3] = paint;
      k[i * 3] = kit[0]; k[i * 3 + 1] = kit[1]; k[i * 3 + 2] = girth;
    }
    g.setAttribute('aSkin', new THREE.BufferAttribute(skin, 4)); g.setAttribute('aKit', new THREE.BufferAttribute(k, 3));
    g.deleteAttribute('uv');
    parts.push(g);
  };
  /** Smooth tube through rings [y, rx, rz, cx = 0, cz = 0]; both ends close to a point when their radius is 0. */
  const loft = (rings, n = seg) => {
    const pos = [], idx = [];
    for (const [y, rx, rz, cx = 0, cz = 0] of rings) for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU; pos.push(cx + Math.sin(a) * rx, y, cz + Math.cos(a) * rz);
    }
    const down = rings[0][0] > rings[rings.length - 1][0];
    for (let r = 0; r < rings.length - 1; r++) for (let i = 0; i < n; i++) {
      const a = r * n + i, b = r * n + ((i + 1) % n), c = a + n, d = b + n;
      if (down) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
    return smooth(g);
  };
  const smooth = (g) => { // drop slivers, then share normals between vertices at the same place
    g.deleteAttribute('normal'); g.computeVertexNormals();
    const p = g.attributes.position, N = g.attributes.normal, sum = new Map(), key = (i) => `${Math.round(p.getX(i) * 2e4)},${Math.round(p.getY(i) * 2e4)},${Math.round(p.getZ(i) * 2e4)}`;
    for (let i = 0; i < p.count; i++) { const k = key(i), s = sum.get(k) || [0, 0, 0]; s[0] += N.getX(i); s[1] += N.getY(i); s[2] += N.getZ(i); sum.set(k, s); }
    for (let i = 0; i < p.count; i++) { const s = sum.get(key(i)), l = Math.hypot(...s) || 1; N.setXYZ(i, s[0] / l, s[1] / l, s[2] / l); }
    return g;
  };
  const blob = (x, y, z, rx, ry, rz, n = seg, m = low ? 4 : 6) => {
    const g = new THREE.SphereGeometry(1, n, m); g.scale(rx, ry, rz); g.translate(x, y, z); return g;
  };
  /** Open shell over the head: hair and hats. lean tips the hairline up at the front; the rim curls in. */
  const shell = (rx, ry, rz, reach, lean, cy = 1.475, cz = 0.006, m = low ? 5 : 7) => {
    const g = new THREE.SphereGeometry(1, seg, m, 0, TAU, 0, reach * m / (m - 1)), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { // last ring: straight in from the edge, for a clean thick lip
      if (Math.floor(i / (seg + 1)) === m) p.setXYZ(i, p.getX(i - seg - 1) * 0.86, p.getY(i - seg - 1) * 0.86, p.getZ(i - seg - 1) * 0.86);
    }
    g.rotateX(lean); g.scale(rx, ry, rz); g.translate(0, cy, cz);
    return smooth(g);
  };
  const on = (b) => () => [b];
  const s01 = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
  const spine = (x, y) => [B.pelvis, B.chest, s01((y - 0.86) / 0.2)];
  // skirts and coat tails: the front hangs over the leading thigh, the back over the trailing one
  const hem = (x, y, z) => [B.pelvis, z < 0 ? B.hemF : B.hemB, s01((0.92 - y) / 0.26) * Math.min(1, Math.abs(z) / 0.10)];

  // trunk: hips in trousers, one smooth jumper from hem to collar
  finish(loft([[0.70, 0, 0], [0.705, 0.085, 0.07], [0.74, 0.135, 0.105], [0.80, 0.152, 0.12], [0.86, 0.146, 0.116]]), PAINT.legs, FREE, on(B.pelvis), 1);
  finish(loft([[0.835, 0.140, 0.108], [0.81, 0.160, 0.126], [0.83, 0.164, 0.130], [0.90, 0.158, 0.127], [0.99, 0.158, 0.127], [1.08, 0.167, 0.130], [1.17, 0.178, 0.130],
    [1.235, 0.172, 0.120], [1.28, 0.138, 0.100], [1.315, 0.088, 0.078], [1.335, 0.066, 0.066], [1.33, 0.05, 0.05]].reverse()), PAINT.top, FREE, spine, 1);
  // head: slightly big, softly squared, narrower at the chin
  const headG = blob(0, 0, 0, 1, 1, 1, low ? 9 : 15, low ? 7 : 10);
  { const p = headG.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i), k = (1 - 0.13 * s01((-y - 0.1) / 0.9) ** 1.2) * (1 - 0.045 * s01((y - 0.3) / 0.35)); p.setXYZ(i, p.getX(i) * 0.150 * k, 1.478 + y * (0.176 - 0.008 * s01((y - 0.3) / 0.35)), 0.004 + p.getZ(i) * 0.156 * k); } }
  finish(smooth(headG), PAINT.skin, FREE, on(B.head));
  finish(loft([[1.28, 0.052, 0.052], [1.36, 0.050, 0.050]]), PAINT.skin, FREE, (x, y) => [B.chest, B.head, y > 1.33 ? 0.6 : 0]);
  finish(blob(0, 1.452, -0.158, 0.021, 0.024, 0.024, low ? 6 : 8, low ? 4 : 6), PAINT.skin, FREE, on(B.head));
  for (const s of [-1, 1]) {
    finish(blob(s * 0.149, 1.462, 0.012, 0.017, 0.032, 0.025, 6, 4), PAINT.skin, FREE, on(B.head));
    finish(blob(s * 0.056, 1.487, -0.1475, 0.0145, 0.023, 0.009, low ? 6 : 9, low ? 4 : 6), PAINT.ink, FREE, on(B.head));
    finish(blob(s * 0.056 - 0.005, 1.497, -0.1560, 0.0042, 0.0055, 0.003, 4, 3), PAINT.cream, FREE, on(B.head));
    const brow = blob(0, 0, 0, 0.026, 0.0065, 0.008, 6, 4); brow.rotateZ(s * -0.12); brow.translate(s * 0.057, 1.527, -0.1475);
    finish(brow, PAINT.hair, FREE, on(B.head));

    // arms: one sleeve from inside the shoulder to the cuff, mitten hand with a thumb
    const ax = s * 0.176, aU = s < 0 ? B.armL : B.armR, aF = aU + 1, tU = s < 0 ? B.thighL : B.thighR, tS = tU + 1, tF = tU + 2;
    finish(loft([[1.292, 0, 0, ax * 0.93], [1.282, 0.032, 0.036, ax * 0.94], [1.25, 0.054, 0.060, ax * 0.97], [1.20, 0.058, 0.062, ax], [1.12, 0.053, 0.056, ax], [1.05, 0.049, 0.051, ax], [0.99, 0.047, 0.049, ax],
      [0.93, 0.046, 0.047, ax], [0.85, 0.043, 0.044, ax], [0.795, 0.044, 0.045, ax], [0.788, 0.030, 0.030, ax]]), PAINT.top, FREE, (x, y) => [aU, aF, s01((1.055 - y) / 0.13)]);
    finish(blob(ax, 0.752, -0.004, 0.034, 0.050, 0.040, low ? 6 : 9, low ? 5 : 7), PAINT.skin, FREE, on(aF));
    if (!low) finish(blob(ax - s * 0.012, 0.768, -0.038, 0.014, 0.027, 0.016, 6, 5), PAINT.skin, FREE, on(aF));
    // legs: trouser leg with a soft knee, rounded shoe with a flat sole
    const lx = s * 0.082;
    finish(loft([[0.84, 0.060, 0.070, lx], [0.78, 0.079, 0.090, lx], [0.70, 0.077, 0.086, lx], [0.60, 0.069, 0.076, lx], [0.52, 0.062, 0.067, lx], [0.45, 0.058, 0.062, lx], [0.38, 0.055, 0.059, lx],
      [0.28, 0.052, 0.056, lx], [0.17, 0.050, 0.055, lx], [0.10, 0.052, 0.060, lx], [0.092, 0.038, 0.044, lx]]), PAINT.legs, FREE, (x, y) => [tU, tS, s01((0.53 - y) / 0.16)]);
    const shoe = blob(0, 0, 0, 1, 1, 1, low ? 8 : 12, low ? 6 : 8), q = shoe.attributes.position;
    for (let i = 0; i < q.count; i++) { const z = q.getZ(i), front = z < 0 ? 1 : 0.8; q.setXYZ(i, lx + s * 0.004 + q.getX(i) * (0.056 + (z < 0 ? 0.006 : 0)), Math.max(0, 0.045 + q.getY(i) * (z < 0 ? 0.052 : 0.066)), -0.012 + z * 0.128 * front); }
    finish(smooth(shoe), PAINT.shoe, FREE, on(tF));
  }

  // ---- slot 1: hair
  const H = on(B.head);
  finish(shell(0.166, 0.192, 0.174, PI * 0.485, 0.50), PAINT.hair, [1, 1], H);                                                       // crop
  finish(shell(0.174, 0.194, 0.178, PI * 0.49, 0.52), PAINT.hair, [1, 2], H);                                                       // bob
  finish(loft([[1.53, 0.158, 0.120, 0, 0.055], [1.45, 0.176, 0.125, 0, 0.062], [1.37, 0.172, 0.118, 0, 0.066], [1.335, 0.135, 0.085, 0, 0.066]]), PAINT.hair, [1, 2], H);
  finish(shell(0.164, 0.190, 0.172, PI * 0.485, 0.50), PAINT.hair, [1, 3], H);                                                       // bun
  finish(blob(0, 1.655, 0.085, 0.066, 0.060, 0.064), PAINT.hair, [1, 3], H);
  { const g = blob(0, 0, 0, 1, 1, 1, low ? 8 : 13, low ? 6 : 9), p = g.attributes.position;                                         // curls
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 1 + 0.045 * Math.sin(x * 9 + 1) * Math.sin(y * 8) * Math.sin(z * 9 + 2), cut = z < -0.35 && y < 0.42 ? 0.55 : 1; p.setXYZ(i, x * 0.212 * k * (cut < 1 ? 0.8 : 1), 1.525 + y * 0.192 * k, 0.040 + z * 0.196 * k * cut); }
    finish(smooth(g), PAINT.hair, [1, 4], H); }
  finish(shell(0.170, 0.193, 0.177, PI * 0.49, 0.52), PAINT.hair, [1, 5], H);                                                       // long
  finish(loft([[1.55, 0.150, 0.085, 0, 0.090], [1.42, 0.168, 0.075, 0, 0.115], [1.28, 0.158, 0.056, 0, 0.140], [1.15, 0.120, 0.040, 0, 0.152], [1.10, 0.05, 0.02, 0, 0.150]]), PAINT.hair, [1, 5], (x, y) => [B.head, B.chest, s01((1.42 - y) / 0.2)]);
  // ---- slot 2: hats
  finish(shell(0.178, 0.210, 0.187, PI * 0.46, 0.34, 1.488), PAINT.accent, [2, 1], H);                                              // beanie
  { const r = new THREE.TorusGeometry(1, 0.13, low ? 5 : 7, seg); r.rotateX(PI / 2 + 0.34); r.scale(0.174, 0.190, 0.182); r.translate(0, 1.512, 0.008); finish(smooth(r), PAINT.accent, [2, 1], H); }
  const tip = (g, a) => { g.translate(0, -1.55, 0); g.rotateX(a); g.translate(0, 1.568, 0.006); return smooth(g); };
  finish(tip(loft([[1.545, 0.174, 0.182], [1.60, 0.164, 0.172], [1.70, 0.140, 0.150], [1.722, 0.118, 0.130], [1.715, 0, 0]].reverse()), 0.16), PAINT.accent, [2, 2], H);   // brimmed hat
  finish(tip(loft([[1.548, 0.150, 0.158], [1.556, 0.245, 0.262], [1.546, 0.262, 0.280], [1.538, 0.245, 0.262], [1.540, 0.150, 0.158]].reverse()), 0.16), PAINT.accent, [2, 2], H);
  finish(shell(0.177, 0.200, 0.186, PI * 0.45, 0.24, 1.490), PAINT.accent, [2, 3], H);                                              // peaked cap
  { const v = blob(0, 0, 0, 0.112, 0.011, 0.090, seg, 5); v.rotateX(-0.16); v.translate(0, 1.566, -0.205); finish(v, PAINT.accent, [2, 3], H); }
  // ---- slot 3: garments
  finish(loft([[0.93, 0.165, 0.134], [0.84, 0.178, 0.146], [0.72, 0.192, 0.166], [0.60, 0.206, 0.182], [0.50, 0.215, 0.192], [0.495, 0.200, 0.178]].reverse()), PAINT.top, [3, 1], hem, 1);    // long coat
  finish(loft([[0.90, 0.163, 0.131], [0.82, 0.176, 0.146], [0.70, 0.204, 0.178], [0.585, 0.226, 0.200], [0.58, 0.210, 0.186]].reverse()), PAINT.accent, [3, 2], hem, 1);                       // skirt
  finish(blob(0, 1.300, 0.092, 0.108, 0.070, 0.066), PAINT.top, [3, 3], on(B.chest));                                              // hood
  finish(loft([[1.245, 0.120, 0.05, 0, -0.085], [1.15, 0.130, 0.05, 0, -0.095], [0.95, 0.120, 0.05, 0, -0.095], [0.72, 0.120, 0.055, 0, -0.095], [0.62, 0.115, 0.05, 0, -0.098], [0.615, 0.02, 0.02, 0, -0.095]].reverse(), low ? 8 : 12), PAINT.cream, [3, 4], (x, y, z) => (y > 0.92 ? spine(x, y) : hem(x, y, z)), 1); // apron
  // ---- slot 4: things carried
  { const g = blob(0, 1.09, 0.185, 0.125, 0.165, 0.080, low ? 8 : 12, low ? 6 : 8); finish(g, PAINT.accent, [4, 1], on(B.chest)); if (!low) finish(blob(0, 1.03, 0.250, 0.080, 0.070, 0.030, 8, 6), PAINT.accent, [4, 1], on(B.chest)); }
  finish(blob(0.232, 0.84, 0.02, 0.040, 0.095, 0.115, low ? 8 : 12, low ? 5 : 7), PAINT.accent, [4, 2], on(B.pelvis), 0);       // shoulder bag and strap
  { const c = []; for (let i = 0; i <= (low ? 5 : 9); i++) { const t = i / (low ? 5 : 9); c.push(new THREE.Vector3(lerp(-0.115, 0.215, t), lerp(1.295, 0.92, t), -0.075 - 0.072 * Math.sin(t * PI))); } finish(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(c), low ? 5 : 10, 0.011, 4), PAINT.accent, [4, 2], spine, 1); }
  { // umbrella, modelled so that it stands upright when the forearm is raised to hold it
    const a = -HOLD, put = (g) => { g.rotateX(a); g.translate(0.176, 0.752, -0.012); return g; };
    finish(put(loft([[-0.06, 0.010, 0.010], [0.92, 0.008, 0.008]].reverse(), 5)), PAINT.ink, [4, 3], on(B.foreR));
    const n = 8, dome = loft([[0.93, 0, 0], [0.915, 0.12, 0.12], [0.86, 0.30, 0.30], [0.76, 0.46, 0.46], [0.66, 0.54, 0.54], [0.668, 0.52, 0.52], [0.76, 0.435, 0.435], [0.895, 0, 0]], n);
    finish(put(dome), PAINT.accent, [4, 3], on(B.foreR));
  }
  finish(blob(-0.176, 0.60, 0, 0.040, 0.105, 0.150, 4, 4), PAINT.accent, [4, 4], on(B.foreL));                                      // satchel in the left hand
  { const g = loft([[-0.055, 0, 0], [-0.055, 0.030, 0.030], [0.050, 0.038, 0.038], [0.052, 0.041, 0.041], [0.064, 0.040, 0.040], [0.066, 0, 0]].reverse(), low ? 6 : 9);      // coffee
    g.rotateX(-1.5); g.translate(0.176, 0.735, -0.050); finish(g, PAINT.cream, [4, 5], on(B.foreR)); }
  // ---- slot 5: faces
  finish(shell(0.146, 0.120, 0.150, PI * 0.5, PI - 0.42, 1.435, -0.006), PAINT.hair, [5, 1], H);                                   // beard
  for (const s of [-1, 1]) { const m = blob(0, 0, 0, 0.034, 0.013, 0.014, 7, 5); m.rotateZ(s * -0.28); m.translate(s * 0.029, 1.418, -0.153); finish(m, PAINT.hair, [5, 2], H);          // moustache
    const r = new THREE.TorusGeometry(0.036, 0.0052, 4, low ? 8 : 14); r.translate(s * 0.056, 1.487, -0.163); finish(r, PAINT.ink, [5, 3], H); }                                 // glasses
  finish(blob(0, 1.493, -0.166, 0.020, 0.005, 0.005, 5, 4), PAINT.ink, [5, 3], H);
  // ---- slot 6: scarf
  { const r = new THREE.TorusGeometry(1, 0.36, low ? 5 : 8, seg); r.rotateX(PI / 2 - 0.12); r.scale(0.086, 0.090, 0.088); r.translate(0, 1.322, -0.002); finish(smooth(r), PAINT.accent, [6, 1], on(B.chest));
    finish(blob(0.052, 1.215, -0.132, 0.034, 0.105, 0.020, 7, 6), PAINT.accent, [6, 1], on(B.chest), 1); }
  return mergeGeometries(parts.map((g) => (g.index ? g : g)));
}
const HOLD = 2.02;                      // upper arm + elbow angle of someone holding an umbrella

const LOOK = NB * 3, ROW = LOOK + 7;     // texels per person: joints, then skin, top, legs, hair, accent, wardrobe, fade & build
const SKINNING = /* glsl */`
  #define LOOK ${LOOK}
  uniform highp sampler2D uBones;
  attribute vec4 aSkin;                   // joint a, joint b, share of b, paint
  attribute vec3 aKit;                    // wardrobe slot, item, stoutness
  attribute float iRow;                   // whose row of the texture
  vec4 pedLook(int k) { return texelFetch(uBones, ivec2(LOOK + k, int(iRow + 0.5)), 0); }
  vec3 pedRow(int bone, int row) { return vec3(0.0); }
  mat4 pedBone(float b) {
    int x = int(b + 0.5) * 3;
    vec4 r0 = texelFetch(uBones, ivec2(x, int(iRow + 0.5)), 0), r1 = texelFetch(uBones, ivec2(x + 1, int(iRow + 0.5)), 0), r2 = texelFetch(uBones, ivec2(x + 2, int(iRow + 0.5)), 0);
    return transpose(mat4(r0, r1, r2, vec4(0.0, 0.0, 0.0, 1.0)));
  }
  bool pedWorn() {
    float s = aKit.x, k = aKit.y;
    if (s < 0.5) return true;
    vec4 iKit = pedLook(5), iFx = pedLook(6);
    float has = s < 1.5 ? iKit.x : s < 2.5 ? iKit.y : s < 3.5 ? iKit.z : s < 4.5 ? iKit.w : s < 5.5 ? iFx.z : iFx.w;
    return abs(has - k) < 0.5;
  }`.replace(/ {2}vec3 pedRow.*\n/, '');

function patch(mat, colour, bones) {
  mat.onBeforeCompile = (s) => {
    s.uniforms.uBones = bones;
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
      ${SKINNING}
      varying vec3 vPed; varying float vFade;`)
      .replace('#include <begin_vertex>', `mat4 pedM = pedBone(aSkin.x) * (1.0 - aSkin.z) + pedBone(aSkin.y) * aSkin.z;
      vec4 iFx = pedLook(6);
      vec3 pedP = position; pedP.xz *= 1.0 + iFx.y * aKit.z;
      vec3 transformed = pedWorn() && iFx.x > 0.0 ? (pedM * vec4(pedP, 1.0)).xyz : vec3(0.0, -900.0, 0.0);
      vFade = iFx.x;
      float pt = aSkin.w;
      vPed = pt < 3.5 ? pedLook(int(pt + 0.5)).rgb : pt < 4.5 ? pedLook(2).rgb * 0.35 + 0.012 : pt < 5.5 ? pedLook(4).rgb : pt < 6.5 ? vec3(0.012) : vec3(0.62, 0.56, 0.45);`);
    if (colour) s.vertexShader = s.vertexShader.replace('#include <beginnormal_vertex>', 'vec3 objectNormal = normalize(mat3(pedBone(aSkin.x) * (1.0 - aSkin.z) + pedBone(aSkin.y) * aSkin.z) * normal);');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vPed; varying float vFade;')
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
      if (vFade < 0.99 && fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715)))) >= vFade) discard;`);
    if (colour) s.fragmentShader = s.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = vPed;');
  };
  mat.customProgramCacheKey = () => `ped3-${colour ? 1 : 0}`;
  return mat;
}

/* ------------------------------------------------------------------ poses */

const ease = (x) => { x = x < 0 ? 0 : x > 1 ? 1 : x; return x * x * (3 - 2 * x); };
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const DUTY = 0.62, BALL = 0.088, HEEL = 0.052;
const leg = { f: 0, h: 0, r: 0 };

/** Where the ankle is at point u of its cycle (0 = heel strike), relative to the hip line; r = shoe pitch, + = toes up. */
function footPath(u, reach, k) {
  let f, lift = 0, r;
  if (u < DUTY) { // on the ground: moves back exactly as fast as the body moves on
    const s = u / DUTY;
    f = reach * (1 - 2 * s);
    r = 0.34 * k * (1 - ease(s / 0.2)) - 0.78 * k * ease((s - 0.60) / 0.40) ** 1.3;
  } else {
    const q = (u - DUTY) / (1 - DUTY), m = -2 * reach * (1 - DUTY) / DUTY, q2 = q * q, q3 = q2 * q;
    f = -reach * (2 * q3 - 3 * q2 + 1) + m * (q3 - 2 * q2 + q) + reach * (3 * q2 - 2 * q3) + m * (q3 - q2);
    lift = Math.sin(PI * q) * (0.035 + 0.045 * k) * k;
    r = lerp(-0.78, 0.34, ease(q * 1.12)) * k;
  }
  // the shoe rolls over its heel and the ball of the foot, never through the ground
  const c = Math.cos(r), s = Math.sin(r), e = r >= 0 ? -HEEL : BALL;
  leg.f = f + e - (e * c + ANKLE * s); leg.h = -(e * s - ANKLE * c) + lift; leg.r = r;
  return leg;
}

/** Bend a leg so its ankle sits f in front of the hip at height h above the ground, pelvis at height hip and lean. */
function plant(P, right, f, h, r, hip, lean, out) {
  const o = (right ? B.thighR : B.thighL) * 3, down = hip - h;
  let d = Math.hypot(f, down); const max = THIGH + SHIN - 0.003;
  if (d > max) d = max; else if (d < 0.2) d = 0.2;
  const bend = PI - Math.acos(clamp((THIGH * THIGH + SHIN * SHIN - d * d) / (2 * THIGH * SHIN), -1, 1));
  const a = Math.atan2(f, down) + Math.acos(clamp((THIGH * THIGH + d * d - SHIN * SHIN) / (2 * THIGH * d), -1, 1));
  P[o] = a - lean; P[o + 2] = out; P[o + 3] = -bend; P[o + 6] = r - (a - bend); P[o + 8] = -out;
}

/** Walking and standing in one: speed blends between them. phase counts whole cycles (two steps). */
function walkPose(P, p, phase, speed, t) {
  P.fill(0);
  const go = ease(speed / 0.35), k = clamp(speed / 1.05, 0, 1.25) * go, reach = 0.5 * DUTY * stride(speed) / p.tall * go;
  const uL = phase - Math.floor(phase), uR = (uL + 0.5) % 1, c = Math.cos(TAU * uL), s2 = Math.cos(2 * TAU * (uL - DUTY / 2));
  const still = 1 - go, breath = Math.sin(t * 1.7 + p.sway), shift = Math.sin(t * 0.55 + p.sway * 2);
  // pelvis: falls into each step, rises over the planted foot, rides towards it
  const lean = -0.035 * k * p.lean;
  P[PY] = -0.012 - 0.016 * k + s2 * (0.010 + 0.006 * p.bounce) * k - still * 0.004;
  P[PX] = -Math.sin(TAU * (uL + 0.02)) * 0.024 * k + shift * 0.022 * still;
  P[0] = lean; P[1] = -0.10 * k * c; P[2] = -Math.sin(TAU * uL) * 0.035 * k * p.bounce - shift * 0.03 * still;
  const hip = HIP + P[PY], out = -P[PX] / 0.74 - P[2];
  const turnStep = p.turning * still;                   // shuffling round on the spot
  const twist = 0.082 * Math.sin(P[1]);                 // the hips turn, the planted foot does not
  let g = footPath(uL, reach, k); plant(P, false, g.f + twist + 0.012 * still, g.h + turnStep * Math.max(0, Math.sin(TAU * uL)) * 0.05, g.r, hip, lean, out - 0.035 * still);
  g = footPath(uR, reach, k); plant(P, true, g.f - twist - 0.012 * still, g.h + turnStep * Math.max(0, Math.sin(TAU * uR)) * 0.05, g.r, hip, lean, out + 0.035 * still);
  P[B.thighL * 3 + 1] = P[B.thighR * 3 + 1] = -P[1];      // legs keep to the line of travel while the hips swing
  P[B.footL * 3 + 1] = 0.10; P[B.footR * 3 + 1] = -0.10;
  // chest answers the hips, head stays level and looks about
  const C = B.chest * 3, D = B.head * 3;
  P[C] = -0.03 + breath * 0.012 - 0.02 * k; P[C + 1] = 0.20 * k * c * p.swing; P[C + 2] = -P[2] * 1.4;
  const look = still * 0.75 * glance(t * 0.42 + p.sway) + (1 - still) * 0.22 * glance(t * 0.23 + p.sway * 3);
  P[D] = 0.03 - P[C] * 0.6 + still * 0.05 * glance(t * 0.31 + p.sway * 5); P[D + 1] = -P[1] - P[C + 1] + look + p.headLead; P[D + 2] = -P[2] - P[C + 2] + 0.035 * Math.sin(TAU * uL + 0.6) * k * p.bounce;
  // arms swing against the legs, a beat late, elbows folding on the way forward
  const w = Math.cos(TAU * (uL - 0.04)), sw = 0.46 * k * p.swing;
  const L = B.armL * 3, R = B.armR * 3;
  P[L] = -sw * w + 0.03; P[L + 2] = -0.13 - 0.02 * breath * still; P[L + 3] = 0.20 + 0.10 * k + 0.26 * k * Math.max(0, -w);
  P[R] = sw * w + 0.03; P[R + 2] = 0.13 + 0.02 * breath * still; P[R + 3] = 0.20 + 0.10 * k + 0.26 * k * Math.max(0, w);
  if (p.carry === 3) { P[R] = 0.38 - lean - P[C] + 0.02 * s2 * k; P[R + 1] = -P[1] - P[C + 1]; P[R + 2] = 0.10 - P[2] - P[C + 2]; P[R + 3] = HOLD - 0.38; }     // umbrella
  else if (p.carry === 5) { const sip = still * ease(3 * Math.sin(t * 0.6 + p.sway) - 1.6); P[R] = 0.30 + 0.45 * sip + sw * w * 0.15; P[R + 2] = 0.08; P[R + 3] = 1.22 + 0.72 * sip; P[D] += 0.12 * sip; }
  else if (p.carry === 4) { P[L] *= 0.35; P[L + 2] = -0.17; P[L + 3] = 0.06; }
  else if (still > 0 && p.habit === 1) { const q = still; P[L] = lerp(P[L], 0.62, q); P[L + 1] = lerp(P[L + 1], -0.25, q); P[L + 3] = lerp(P[L + 3], 1.62, q); P[D] -= 0.30 * q; P[D + 1] *= 1 - 0.75 * q; }   // reads a phone
  else if (still > 0 && p.habit === 2) { const q = still; P[L] = lerp(P[L], -0.42, q); P[L + 2] = lerp(P[L + 2], -0.72, q); P[L + 3] = lerp(P[L + 3], 1.35, q); P[L + 1] = lerp(P[L + 1], -0.9, q); }    // hand on hip
}
const stride = (v) => clamp(0.44 + 0.40 * v, 0.44, 0.98);
/** Holds a direction, then moves on: -1..1, no jitter. */
function glance(x) {
  const i = Math.floor(x), h = (n) => { const s = Math.sin(n * 91.7) * 4373.13; return (s - Math.floor(s)) * 2 - 1; };
  return lerp(h(i), h(i + 1), ease((x - i) * 3.2 - 1.6));
}

/** Leap aside: k 0..1 through the air, then land and recover (a seconds since landing). */
function leapPose(P, p, k, a, t) {
  P.fill(0);
  const L = B.armL * 3, R = B.armR * 3, C = B.chest * 3, D = B.head * 3;
  if (k < 1) {
    const up = Math.sin(PI * k);
    P[0] = -0.18; P[C] = -0.10 + 0.25 * up; P[D] = 0.10; P[D + 1] = -0.5;
    P[L] = 0.35 + 0.25 * up; P[L + 2] = -0.35 - 1.75 * up; P[L + 3] = 0.55;
    P[R] = 0.35 + 0.45 * up; P[R + 2] = 0.35 + 1.55 * up; P[R + 3] = 0.7;
    P[B.thighL * 3] = 0.25 + 0.75 * up; P[B.thighL * 3 + 3] = -0.5 - 0.85 * up; P[B.footL * 3] = -0.25 * up;
    P[B.thighR * 3] = 0.10 - 0.55 * up; P[B.thighR * 3 + 3] = -0.35 - 0.55 * up; P[B.footR * 3] = -0.45 * up;
    P[B.thighL * 3 + 2] = -0.12; P[B.thighR * 3 + 2] = 0.12; P[PY] = -0.03;
    return;
  }
  // knees take the landing, a wobble, then a look at where the car went
  const squash = Math.exp(-a * 5.5) * Math.cos(a * 7), phew = ease((a - 0.35) / 0.4), lean = -0.10 - 0.30 * Math.max(0, squash) - 0.16 * phew;
  P[PY] = -0.045 - 0.24 * Math.max(0, squash) - 0.03 * phew; P[0] = lean;
  plant(P, false, 0.09, ANKLE, 0, HIP + P[PY], lean, -0.10); plant(P, true, -0.07, ANKLE, 0, HIP + P[PY], lean, 0.10);
  const pant = Math.sin(t * 7) * 0.03 * phew;
  P[C] = -0.12 - 0.18 * phew + pant; P[D] = 0.18 + 0.12 * phew; P[D + 1] = 0.55 * Math.sin(Math.min(a, 1.6) * 2.4) * (1 - phew * 0.4);
  P[L] = 0.35 * (1 - phew) + 0.62 * phew; P[L + 2] = -0.75 * (1 - phew) - 0.12; P[L + 3] = 0.6 - 0.25 * phew;
  P[R] = 0.35 * (1 - phew) + 0.62 * phew; P[R + 2] = 0.75 * (1 - phew) + 0.12; P[R + 3] = 0.6 - 0.25 * phew;
}

/** Limp but in one piece: limbs trail while tumbling (go 1), lie loosely at rest (go 0). face: +1 on the back, -1 on the front. */
function limpPose(P, p, go, t, face) {
  P.fill(0);
  const L = B.armL * 3, R = B.armR * 3, wob = (n) => Math.sin(t * (3.1 + n * 0.7) + p.sway + n * 1.9) * go, rest = 1 - go, m = p.sway > PI ? 1 : -1;
  P[B.chest * 3] = 0.22 * go * wob(1); P[B.chest * 3 + 2] = 0.10 * rest * m;
  P[B.head * 3] = 0.30 * wob(2); P[B.head * 3 + 1] = 0.75 * rest * m; P[B.head * 3 + 2] = 0.10 * rest * m;
  P[L] = 0.9 * go + 0.45 * wob(3); P[L + 2] = -(1.05 + 0.3 * wob(4) + 0.35 * rest * (m > 0 ? 1.4 : -0.6)); P[L + 3] = 0.55 * go + 0.12 * rest;
  P[R] = 0.8 * go + 0.45 * wob(5); P[R + 2] = 1.05 + 0.3 * wob(6) + 0.35 * rest * (m > 0 ? -0.6 : 1.4); P[R + 3] = 0.6 * go + 0.12 * rest;
  const kneeUp = rest * (face > 0 ? 0.55 : 0);
  const a = m > 0 ? B.thighL : B.thighR, b = m > 0 ? B.thighR : B.thighL, sa = m > 0 ? -1 : 1;
  P[a * 3] = 0.45 * go + 0.35 * wob(7) + kneeUp; P[a * 3 + 2] = sa * (0.16 + 0.16 * rest); P[a * 3 + 3] = -0.7 * go - 1.75 * kneeUp - 0.15 * wob(8) * 0.5; P[a * 3 + 6] = -0.3 * go - 0.2 * rest + 0.55 * kneeUp;
  P[b * 3] = -0.10 * go + 0.35 * wob(9); P[b * 3 + 2] = -sa * (0.12 + 0.10 * rest); P[b * 3 + 3] = -0.55 * go - 0.05; P[b * 3 + 6] = -0.3 * go - 0.35 * rest;
}

/** Crouch on the way back to the feet: pelvis at height hip, hands off the knees as it rises. */
function crouchPose(P, hip, t) {
  P.fill(0);
  const low = clamp((HIP - 0.03 - hip) / 0.42, 0, 1), lean = -0.10 - 0.62 * low;
  P[0] = lean;
  plant(P, false, 0.05, ANKLE, 0, hip, lean, -0.13); plant(P, true, -0.05, ANKLE, 0, hip, lean, 0.13);
  P[B.chest * 3] = -0.05 - 0.28 * low; P[B.head * 3] = 0.12 + 0.55 * low; P[B.head * 3 + 1] = 0.25 * Math.sin(t * 5) * (1 - low);
  const L = B.armL * 3, R = B.armR * 3;
  P[L] = 0.15 + 0.85 * low; P[L + 2] = -0.18 - 0.22 * low; P[L + 3] = 0.3 + 0.15 * low;
  P[R] = 0.15 + 0.85 * low; P[R + 2] = 0.18 + 0.22 * low; P[R + 3] = 0.3 + 0.15 * low;
}

/* ------------------------------------------------------------------ crowd */

const m4 = new THREE.Matrix4(), q0 = new THREE.Quaternion(), q1 = new THREE.Quaternion(), qUp = new THREE.Quaternion(), v0 = new THREE.Vector3(), tint = new THREE.Color();
const Y = new THREE.Vector3(0, 1, 0), sph = new THREE.Sphere(new THREE.Vector3(), 1.6), frustum = new THREE.Frustum();
const spot = { x: 0, y: 0, z: 0, dx: 0, dz: -1 };
const W = Array.from({ length: NB }, () => new Float32Array(12));        // joint frames of the figure being posed
const target = new Float32Array(NP);

export class Pedestrians {
  constructor(ctx, map) {
    this.ctx = ctx; this.map = map; this.enabled = true;
    this.listeners = new Map(); this.clock = 0; this.bodies = 0; this.t = 0; this.shown = null;
    const q = COUNT[ctx.quality] ? ctx.quality : 'med';
    this.maxBodies = BODIES[q]; this.range = RANGE[q];
    this.ray = new ctx.RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 });
    this.walks = (map.walks || []).map(preparePath).filter((w) => w.len > 6);
    let total = 0;
    for (const w of this.walks) { total += w.len; w.upto = total; }
    const all = this.walks.length ? clamp(Math.round(total / 13), COUNT.high, 380) : 0, n = Math.min(all, COUNT[q]);
    this.people = [];
    for (let i = 0; i < all; i++) this.people.push(this.makePerson(i, total));
    this.list = this.people.slice(0, n);                 // the ones that are out and about right now, one per drawing slot
    this.list.forEach((p, i) => { p.slot = i; });
    this.order = this.people.slice(); this.pickAt = 0;
    this.mesh = null;
    if (n && ctx.scene && !ctx.headless) this.build(n, q);
  }

  makePerson(i, total) {
    const r = rng(9001 + i * 131), pick = (a) => a[(r() * a.length) | 0], odds = (...w) => { let x = r(); for (let k = 0; k < w.length; k++) { if (x < w[k]) return k; x -= w[k]; } return 0; };
    const at = r() * total, walk = this.walks.find((w) => w.upto >= at) || this.walks[0], fit = pick(OUTFITS);
    const hat = odds(0.56, 0.17, 0.14, 0.13), garment = odds(0.36, 0.24, 0.17, 0.15, 0.08);
    let hair = odds(0.07, 0.34, 0.17, 0.13, 0.14, 0.15);
    if (hat && (hair === 3 || hair === 4)) hair = 1;     // no bun or curls through a hat
    const face = odds(0.52, 0.17, 0.11, 0.20), carry = odds(0.40, 0.16, 0.15, 0.10, 0.09, 0.10);
    return {
      i, walk, fit, hat, garment, hair, face, carry, scarf: r() < 0.2 ? 1 : 0,
      start: r() * walk.len, pace: 0.82 + r() * 0.36, way: r() < 0.5 ? 1 : -1, side: (r() - 0.5) * 0.6, sway: r() * TAU, offset: r() * 60, stroll: 24 + r() * 26, rest: 3.5 + r() * 4,
      tall: 0.97 + r() * 0.11, girth: r() * r() * 0.26 - 0.05, alert: 0.3 + r() * 0.6, swing: 0.7 + r() * 0.6, lean: 0.4 + r() * 1.4, bounce: 0.6 + r() * 0.9, habit: (r() * 3) | 0,
      skin: pick(SKIN), hairTint: pick(HAIR), top: fit[0], leg: fit[1], acc: fit[2],
      // live state
      slot: -1, rank: 0, state: WALK, seg: 0, x: 0, y: 0, z: 0, gx: 0, gy: 0, gz: 0, dx: 0, dz: -1, moving: 1, since: 0, asked: 0, loose: false,
      vx: 0, vz: 0, speed: 0, yaw: 0, yawV: 0, phase: r(), turning: 0, headLead: 0, fade: 1, body: null, hop: 0, fresh: true,
      ax: 0, az: 0, tx: 0, tz: 0, yawTo: 0, hard: 0, face_: 1, roll: 0, go: 0, quiet: 0, base: 0,
      p0: new THREE.Vector3(), q0: new THREE.Quaternion(), p1: new THREE.Vector3(), q1: new THREE.Quaternion(), v1: new THREE.Vector3(),
      pose: new Float32Array(NP), from: new Float32Array(NP), mix: 1, poseV: null,
    };
  }

  build(n, q) {
    const f = figure(q === 'low'), g = new THREE.InstancedBufferGeometry();
    g.index = f.index; for (const k in f.attributes) g.setAttribute(k, f.attributes[k]);
    g.instanceCount = n;
    this.iRow = new THREE.InstancedBufferAttribute(new Float32Array(n), 1).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('iRow', this.iRow);
    this.boneData = new Float32Array(ROW * n * 4);
    const tex = this.boneTex = new THREE.DataTexture(this.boneData, ROW, n, THREE.RGBAFormat, THREE.FloatType);
    tex.needsUpdate = true;
    const u = { value: tex };
    const mat = patch(new THREE.MeshStandardMaterial({ roughness: 0.62, metalness: 0, side: THREE.DoubleSide }), true, u);
    const m = this.mesh = new THREE.Mesh(g, mat);
    m.customDepthMaterial = patch(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide }), false, u);
    m.frustumCulled = false; m.castShadow = true; m.receiveShadow = true; m.name = 'pedestrians'; m.matrixAutoUpdate = false;
    this.ctx.scene.add(m);
    for (const p of this.list) this.wear(p);
  }
  wear(p) {
    if (!this.mesh) return;
    const D = this.boneData; let o = (p.slot * ROW + LOOK) * 4;
    for (const hex of [p.skin, p.top, p.leg, p.hairTint, p.acc]) { tint.setHex(hex); D[o++] = tint.r; D[o++] = tint.g; D[o++] = tint.b; D[o++] = 1; }
    D[o++] = p.hair; D[o++] = p.hat; D[o++] = p.garment; D[o++] = p.carry;
    D[o++] = 0; D[o++] = p.girth; D[o++] = p.face; D[o] = p.scarf;
  }

  /** Now and then hand the drawing slots to whoever is closest to the camera. */
  choose(cam, now) {
    const n = this.list.length;
    if (n === this.people.length) return;
    for (const p of this.order) {
      if (p.slot < 0) { this.place(p, now); p.x = p.gx; p.z = p.gz; }
      const busy = p.state === DOWN || p.state === RISE || p.state === LOST || p.state === DODGE, dx = p.x - cam.x, dz = p.z - cam.z;
      p.rank = busy && p.slot >= 0 ? -1 : (dx * dx + dz * dz) * (p.slot >= 0 ? 0.72 : 1);
    }
    this.order.sort((a, b) => a.rank - b.rank);
    let free = n;                                         // walk the losers and hand their slots over
    for (let i = 0; i < n; i++) {
      const p = this.order[i];
      if (p.slot >= 0) continue;
      while (free < this.order.length && this.order[free].slot < 0) free++;
      const old = this.order[free];
      if (!old) break;
      p.slot = old.slot; old.slot = -1;
      if (old.state !== AWAY) this.reset(old);
      this.list[p.slot] = p;
      if (p.state === AWAY) p.since += 5; else { this.reset(p); p.fade = 0; }
      this.wear(p);
    }
  }

  on(type, fn) { if (!this.listeners.has(type)) this.listeners.set(type, new Set()); this.listeners.get(type).add(fn); return () => this.listeners.get(type).delete(fn); }
  emit(type, d) { const s = this.listeners.get(type); if (s) for (const f of s) f(d); }

  setEnabled(on) {
    this.enabled = !!on;
    if (this.mesh) this.mesh.visible = this.enabled;
    if (!on) for (const p of this.list) this.reset(p);
  }
  reset(p) { this.drop(p); p.state = WALK; p.loose = false; p.hop = 0; p.fade = 1; p.fresh = true; p.mix = 1; p.since = 0; }
  drop(p) { if (p.body) { this.ctx.physics.removeRigidBody(p.body); p.body = null; this.bodies--; } }
  /** Change what somebody is doing: the new pose takes over from the present one, never in one frame. */
  turnTo(p, state, blend = 0.2) { p.state = state; p.since = 0; p.from.set(p.pose); p.mix = 0; p.blend = blend; }

  /* -------------------------------------------------- where the walk puts people */

  preStep(H, clock) {
    if (Number.isFinite(clock)) this.clock = this.map.clock = clock;      // bots read map.clock too
  }

  /** Place on the pavement at a given time: strolls with a pause now and then; there-and-back walks pause at the ends. */
  place(p, clock) {
    const w = p.walk, v = p.pace, t = clock + p.offset, R = 0.9;                // R = seconds to get going or stop
    const run = w.loop ? p.stroll : w.len / v + R, cycle = run + p.rest, n = Math.floor(t / cycle), u = t - n * cycle;
    const x = u < R ? (u * u) / (2 * R) : u < run - R ? u - R / 2 : u < run ? run - R - ((run - u) * (run - u)) / (2 * R) : run - R;
    p.moving = u < R ? u / R : u < run - R ? 1 : u < run ? (run - u) / R : 0;
    let s, way;
    if (w.loop) { way = p.way; s = p.start + way * v * (n * (run - R) + x); s = ((s % w.len) + w.len) % w.len; }
    else { // turn round half way through the pause
      const out = (n & 1) === 0; s = out ? v * x : w.len - v * x; way = out !== (u > run + p.rest * 0.45) ? 1 : -1;
    }
    along(w, s, p, spot);
    p.dx = spot.dx * way; p.dz = spot.dz * way;
    const k = p.side * (w.loop ? way : 1);
    p.gx = spot.x - spot.dz * k; p.gy = spot.y; p.gz = spot.z + spot.dx * k;
  }

  /* -------------------------------------------------- meeting cars, once per physics step */

  postStep(H, cars) {
    if (!this.enabled) return;
    this.t += H;
    for (const p of this.list) {
      if (p.state === DOWN) { this.fall(p, H); continue; }
      if (p.state === AWAY || p.fresh || p.fade < 0.3) continue;
      for (let i = 0; i < cars.length; i++) {
        const v = cars[i].vehicle, c = v.position, rx = p.x - c.x, rz = p.z - c.z;
        if (rx > 34 || rx < -34 || rz > 34 || rz < -34 || v.ghost) continue;
        const ry = p.y - c.y;
        if (ry > 2.2 || ry < -3) continue;
        const vel = v.velocity, sp2 = vel.x * vel.x + vel.z * vel.z;
        if (rx * rx + rz * rz < 14 && this.touch(p, cars[i], rx, rz, sp2)) { if (p.state === DOWN) break; }
        else if (p.state === WALK && sp2 > 40 && this.t > p.asked) this.look(p, rx, rz, vel, Math.sqrt(sp2));
      }
    }
  }

  touch(p, car, rx, rz, sp2) {
    const v = car.vehicle, q = v.quaternion, half = v.half || BOX;
    const fx = -2 * (q.x * q.z + q.w * q.y), fz = -(1 - 2 * (q.x * q.x + q.y * q.y)), fl = Math.hypot(fx, fz) || 1;
    const f = (rx * fx + rz * fz) / fl, r = (-rx * fz + rz * fx) / fl;
    const px = half[0] + 0.24 - Math.abs(r), pz = half[2] + 0.22 - Math.abs(f);
    if (px <= 0 || pz <= 0) return false;
    if (sp2 > 7.5) { this.knock(p, car, Math.sqrt(sp2)); return true; }
    if (p.state === DODGE && p.since < LEAP) return true;
    // slow or parked: step round it, a little at a time
    const g = 0.16, k = px < pz ? px * (Math.sign(r) || 1) * g : 0, j = px < pz ? 0 : pz * (Math.sign(f) || 1) * g;
    p.x += (-fz * k + fx * j) / fl; p.z += (fx * k + fz * j) / fl; p.loose = true;
    return true;
  }

  look(p, rx, rz, vel, sp) {
    const ux = vel.x / sp, uz = vel.z / sp, ahead = rx * ux + rz * uz;
    if (ahead < 1 || ahead > sp * 1.15) return;
    const miss = -rx * uz + rz * ux;                      // + = I stand to the right of its line
    if (Math.abs(miss) > 1.9) return;
    p.asked = this.t + 1.5;
    if (Math.random() > p.alert) return;                  // did not notice
    const s = (Math.sign(miss) || 1) * (2.6 - Math.abs(miss));
    for (const k of [s, -Math.sign(s) * (2.6 + Math.abs(miss))]) {
      const dx = -uz * k, dz = ux * k, l = Math.hypot(dx, dz), r = this.ray;
      if (l > 3.4) continue;
      r.origin.x = p.x; r.origin.y = p.y + 0.8; r.origin.z = p.z; r.dir.x = dx / l; r.dir.y = 0; r.dir.z = dz / l;
      if (this.ctx.physics.castRay(r, l + 0.4, true, undefined, GROUPS.rayWorld)) continue;
      p.ax = p.x; p.az = p.z; p.tx = p.x + dx; p.tz = p.z + dz;
      p.yawTo = p.yaw + clamp(wrap(Math.atan2(-dx, -dz) - p.yaw), -1.3, 1.3);
      this.turnTo(p, DODGE, 0.12); p.landed = false;
      return;
    }
  }

  knock(p, car, speed) {
    const v = car.vehicle, vel = v.velocity, { physics, RAPIER } = this.ctx, power = clamp(speed / 28, 0.12, 1);
    if (this.bodies >= this.maxBodies) { // reuse the oldest one
      let old = null;
      for (const o of this.list) if (o.body && (!old || o.since > old.since)) old = o;
      if (old) { this.drop(old); old.state = AWAY; old.since = 0; old.fade = 0; }
    }
    this.turnTo(p, DOWN, 0.14); p.hard = power; p.fade = 1; p.go = 1; p.quiet = 0; p.roll = 0; p.check = 0;
    const y = p.y + p.hop + BODY * p.tall, side = (Math.random() - 0.5) * speed * 0.3, ux = vel.x / speed, uz = vel.z / speed, k = Math.min(speed, 34);
    const d = RAPIER.RigidBodyDesc.dynamic().setTranslation(p.x, y + 0.04, p.z).setRotation(q0.setFromAxisAngle(Y, p.yaw))
      .setLinvel(ux * k * 0.84 - uz * side, 2.4 + k * 0.17, uz * k * 0.84 + ux * side)
      .setAngvel({ x: uz * k * 0.36 + (Math.random() - 0.5) * 3, y: (Math.random() - 0.5) * 5, z: -ux * k * 0.36 + (Math.random() - 0.5) * 3 })
      .setLinearDamping(0.12).setAngularDamping(0.9).setCcdEnabled(true);
    p.body = physics.createRigidBody(d); this.bodies++;
    physics.createCollider(RAPIER.ColliderDesc.capsule(0.60 * p.tall, RAD).setMass(75).setFriction(0.95).setRestitution(0.16).setCollisionGroups(GROUPS.debris), p.body);
    p.p0.set(p.x, y, p.z); p.p1.copy(p.p0); p.q0.setFromAxisAngle(Y, p.yaw); p.q1.copy(p.q0); p.v1.set(ux * k * 0.84, 2.4, uz * k * 0.84);
    if (v.mode !== 'remote' && v.body && !v.wrecked) v.body.applyImpulse({ x: -vel.x * 38, y: 0, z: -vel.z * 38 }, true);
    const at = [p.x, p.y + 1, p.z], dir = [ux, 0.35, uz];
    this.ctx.fx?.burst('splash', at, dir, power);          // follows fx.gore
    this.emit('hit', { id: car.id, isMe: !!car.isMe, point: at, dir, speed, power });
  }

  fall(p, H) {
    p.since += H;
    if (!p.body) return;
    const t = p.body.translation(), r = p.body.rotation(), v = p.body.linvel(), w = p.body.angvel();
    if (!Number.isFinite(t.x + t.y + t.z + r.w) || t.y < (this.map.killY ?? -60)) { this.drop(p); p.state = AWAY; p.since = 0; p.fade = 0; return; }
    p.p1.set(t.x, t.y, t.z); p.q1.set(r.x, r.y, r.z, r.w); p.v1.set(v.x, v.y, v.z);
    const calm = Math.abs(v.y) < 1.2 && p.since > 0.5;                       // down on the ground: grip it, do not roll like a log
    p.calm = calm ? (p.calm || 0) + H : 0;
    if (p.calm > 0.12) { p.body.setAngularDamping(5); p.body.setLinearDamping(1.6); } else { p.body.setAngularDamping(0.9); p.body.setLinearDamping(0.12); }
    const go = clamp((Math.hypot(v.x, v.y, v.z) + Math.hypot(w.x, w.y, w.z) - 0.5) / 7, 0, 1);
    p.go += (go - p.go) * (1 - Math.exp(-(go > p.go ? 12 : 5) * H));
    p.quiet = go < 0.06 ? p.quiet + H : 0;
  }

  /* -------------------------------------------------- moving and drawing, once per frame */

  update(dt, camera, clock) {
    if (!this.enabled) return;
    // physics steps arrive in lumps; people move on a clock of their own that follows them smoothly
    const c = Number.isFinite(clock) ? clock : this.clock;
    if (this.shown === null || Math.abs(c - this.shown - dt) > 0.25) this.shown = c;
    else this.shown = Math.max(this.shown, this.shown + dt + (c - this.shown - dt) * Math.min(1, dt * 3));
    const now = this.shown, cam = camera.position, far = this.range;
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(m4.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    this.pickAt -= dt;
    if (this.pickAt <= 0) { this.pickAt = 0.4; this.choose(cam, now); }
    this.drawn = 0;
    for (const p of this.list) this.live(p, dt, now, cam, far);
    if (this.mesh) {
      this.mesh.geometry.instanceCount = this.drawn; this.mesh.visible = this.drawn > 0;
      this.boneTex.needsUpdate = true; this.iRow.needsUpdate = true;
    }
  }

  live(p, dt, now, cam, far) {
    this.place(p, now);
    if (p.state === AWAY) { // come back only where nobody is looking
      p.since += dt;
      sph.center.set(p.gx, p.gy + 0.9, p.gz);
      const d = sph.center.distanceTo(cam);
      if (p.since > 9 && (d > 90 || (d > 18 && !frustum.intersectsSphere(sph)))) this.reset(p); else { this.show(p, 0); return; }
    }
    if (p.fresh) { // take the place the walk gives, already in stride
      p.x = p.gx; p.y = p.gy; p.z = p.gz; p.yaw = Math.atan2(-p.dx, -p.dz); p.yawV = 0; p.speed = p.pace * p.moving; p.fresh = false; p.headLead = 0;
    }
    if (p.fade < 1 && (p.state === WALK || p.state === DODGE)) p.fade = Math.min(1, p.fade + dt * 1.6);
    if (p.state === WALK) this.stroll(p, dt, now);
    else if (p.state === DODGE) this.dodge(p, dt, now);
    else if (p.state === DOWN) this.tumble(p, dt);
    else if (p.state === RISE) this.rise(p, dt, now);
    else { this.wait(p, dt, now); if (p.quiet < 0 && (p.fade -= dt / FADE) <= 0) { p.state = AWAY; p.since = 0; } }
    if (!this.mesh) return;
    const dx = p.x - cam.x, dz = p.z - cam.z;
    if (dx * dx + dz * dz > far * far) { this.show(p, 0); return; }
    if (p.mix < 1) { // cross-fade from whatever the body was doing
      p.mix = Math.min(1, p.mix + dt / p.blend);
      const k = ease(p.mix), P = p.pose, F = p.from;
      for (let i = 0; i < NP; i++) P[i] = F[i] + (target[i] - F[i]) * k;
    } else p.pose.set(target);
    this.show(p, p.fade);
  }
  show(p, fade) {
    if (!this.mesh) return;
    if (fade <= 0) return;
    // only people in the picture, or close enough to throw a shadow into it, are worth drawing
    sph.center.set(p.x, p.y + 0.9, p.z); sph.radius = 9;
    const seen = frustum.intersectsSphere(sph); sph.radius = 1.6;
    if (!seen) return;
    this.boneData[(p.slot * ROW + LOOK + 6) * 4] = fade;
    this.iRow.setX(this.drawn++, p.slot);
    this.pose(p);
  }

  stroll(p, dt, now) {
    let nx = p.gx, nz = p.gz;
    const ex = p.gx - p.x, ez = p.gz - p.z, e = Math.hypot(ex, ez);
    if (p.loose && e > 2 && (p.check = (p.check || 0) - dt) <= 0) { p.check = 0.6; if (!this.clearTo(p)) { this.turnTo(p, LOST, 0.3); return walkPose(target, p, p.phase, 0, now); } }
    if (e > (p.loose ? 45 : 9)) { p.x = nx; p.z = nz; p.loose = false; p.yaw = Math.atan2(-p.dx, -p.dz); }          // round restarted, or a clock jump
    else if (p.loose || e > p.pace * dt * 3 + 0.12) { // off the line: walk back to it, a little quicker than everyone else
      p.loose = e > 0.006;
      const base = p.pace * p.moving, k = Math.min(1, dt * 7), pull = Math.min(0.85, e * 2) / (e || 1);
      p.vx += (p.dx * base + ex * pull - p.vx) * k; p.vz += (p.dz * base + ez * pull - p.vz) * k;
      nx = p.x + p.vx * dt; nz = p.z + p.vz * dt;
    }
    const mx = nx - p.x, mz = nz - p.z, moved = Math.min(Math.hypot(mx, mz), 0.3), v = dt > 1e-5 ? Math.min(2.2, moved / dt) : p.speed;
    p.speed += (v - p.speed) * (1 - Math.exp(-14 * dt));
    if (!p.loose && dt > 1e-5) { p.vx = mx / dt; p.vz = mz / dt; }
    p.x = nx; p.z = nz; p.y += (p.gy - p.y) * (1 - Math.exp(-12 * dt)); p.hop = 0;
    // facing: a damped spring, head first
    const want = p.loose && p.speed > 0.3 ? Math.atan2(-p.vx, -p.vz) : Math.atan2(-p.dx, -p.dz);
    this.steer(p, want, dt);
    const S = stride(p.speed);
    p.phase += moved / S + Math.abs(p.yawV) * dt * 0.42 * (1 - ease(p.speed / 0.35));
    if (p.phase > 1e3) p.phase -= 1e3;
    walkPose(target, p, p.phase, p.speed, now);
  }
  steer(p, want, dt) {
    const e = wrap(want - p.yaw), w = 5.2;
    p.yawV += (w * w * e - 2 * w * p.yawV) * Math.min(dt, 0.05); p.yawV = clamp(p.yawV, -3.4, 3.4);
    p.yaw = wrap(p.yaw + p.yawV * dt);
    p.headLead += (clamp(e * 0.55, -0.6, 0.6) - p.headLead) * (1 - Math.exp(-8 * dt));
    p.turning = clamp(Math.abs(p.yawV) * 0.8, 0, 1);
  }

  dodge(p, dt, now) {
    p.since += dt;
    const k = clamp(p.since / LEAP, 0, 1), a = p.since - LEAP;
    p.x = lerp(p.ax, p.tx, k); p.z = lerp(p.az, p.tz, k); p.y = p.gy; p.hop = 4 * 0.40 * k * (1 - k);
    p.speed = 0; p.vx = p.vz = 0;
    this.steer(p, p.yawTo, dt); p.headLead = 0;
    leapPose(target, p, k, Math.max(0, a), now);
    if (a >= 0 && !p.landed) { p.landed = true; p.from.set(p.pose); p.mix = 0; p.blend = 0.11; }
    if (a > 1.35) { this.turnTo(p, WALK, 0.3); p.loose = true; p.hop = 0; }
  }

  tumble(p, dt) {
    if (p.body) { // follow the body between physics steps
      p.p0.addScaledVector(p.v1, dt * Math.min(1, p.go * 3)).lerp(p.p1, 1 - Math.exp(-22 * dt)); p.q0.slerp(p.q1, 1 - Math.exp(-26 * dt));
    }
    // lie down on the back or the front, not on edge
    q1.copy(p.q0).invert(); v0.copy(Y).applyQuaternion(q1);
    const flat = 1 - Math.min(1, Math.abs(v0.y) * 1.6), settle = ease(1 - p.go * 3) * flat;
    if (p.go > 0.25) p.face_ = v0.z < 0 ? 1 : -1;                              // belly (-Z) up = on the back
    const off = wrap(Math.atan2(v0.x, v0.z) - (p.face_ > 0 ? PI : 0));
    p.roll += (off * settle - p.roll) * (1 - Math.exp(-7 * dt));
    p.sink = (p.sink || 0) + (settle * (RAD - 0.128) - (p.sink || 0)) * (1 - Math.exp(-7 * dt));
    p.x = p.p0.x; p.z = p.p0.z;
    limpPose(target, p, p.go, this.t, p.face_);
    if (p.quiet > 1.1 && p.since > 2.2) {
      const g = this.floor(p.p0);
      if (p.hard < 0.86 && flat > 0.7 && g !== null) { // shaken, not beaten
        p.base = g; p.up = 0; p.rootY = 0.36; this.drop(p); this.turnTo(p, RISE, 0.25);
        v0.set(0, 1, 0).applyQuaternion(p.q0); p.yawTo = p.face_ > 0 ? Math.atan2(v0.x, v0.z) : Math.atan2(-v0.x, -v0.z);
      }
    }
    if (p.since > DOWN_TIME) { p.fade = clamp(1 - (p.since - DOWN_TIME) / FADE, 0, 1); if (p.fade <= 0) { this.drop(p); p.state = AWAY; p.since = 0; } }
  }
  floor(at) {
    const r = this.ray; r.origin.x = at.x; r.origin.y = at.y + 0.4; r.origin.z = at.z; r.dir.x = 0; r.dir.y = -1; r.dir.z = 0;
    const h = this.ctx.physics.castRay(r, 1.6, true, undefined, GROUPS.rayWorld);
    return h ? at.y + 0.4 - h.timeOfImpact : null;
  }

  rise(p, dt, now) {
    p.since += dt;
    const g = p.since / 1.7;
    p.yaw = p.yawTo; p.yawV = 0; p.y = p.base; p.speed = 0; p.hop = 0;
    if (g < 1) {
      // lying -> gathered up in a crouch -> on the feet
      const k = ease(g / 0.5), hip = p.rootY = lerp(0.36, HIP - 0.03, ease((g - 0.42) / 0.5));
      p.up = k;
      if (k < 1) { limpPose(low, p, 0, this.t, p.face_); crouchPose(target, hip, now); for (let i = 0; i < NP; i++) target[i] = low[i] + (target[i] - low[i]) * k; }
      else crouchPose(target, hip, now);
    } else { // dusts off, shakes the head, and goes on with the day
      p.up = 1; p.rootY = HIP - 0.03;
      const a = (g - 1) * 1.7, k = Math.sin(clamp(a / 1.3, 0, 1) * PI);
      crouchPose(target, HIP - 0.03, now);
      const L = B.armL * 3, R = B.armR * 3;
      target[L] = lerp(target[L], 0.35 + 0.22 * Math.sin(a * 13), k); target[L + 3] = lerp(target[L + 3], 0.55, k); target[R] = lerp(target[R], 0.35 - 0.22 * Math.sin(a * 13), k); target[R + 3] = lerp(target[R + 3], 0.55, k);
      target[B.head * 3 + 1] = 0.38 * Math.sin(a * 9) * k; target[B.chest * 3] -= 0.16 * k;
      if (a > 1.3) this.turnTo(p, LOST, 0.35);
    }
  }
  /** Standing about until there is a free way back to the walk; slips off once nobody is looking. */
  wait(p, dt, now) {
    p.since += dt; p.speed = 0; p.vx = p.vz = 0; p.hop = 0;
    this.steer(p, Math.atan2(-(p.gx - p.x), -(p.gz - p.z)), dt);
    p.phase += Math.abs(p.yawV) * dt * 0.42;
    walkPose(target, p, p.phase, 0, now);
    if ((p.check = (p.check || 0) - dt) > 0) return;
    p.check = 0.5;
    if (Math.hypot(p.gx - p.x, p.gz - p.z) < 32 && this.clearTo(p)) { this.turnTo(p, WALK, 0.3); p.loose = true; return; }
    sph.center.set(p.x, p.y + 0.9, p.z);
    if (p.since > 2 && !frustum.intersectsSphere(sph)) { p.state = AWAY; p.since = 0; }
    else if (p.since > 25) p.quiet = -1;
  }
  clearTo(p) {
    const r = this.ray, dx = p.gx - p.x, dz = p.gz - p.z, l = Math.hypot(dx, dz) || 1;
    r.origin.x = p.x; r.origin.y = p.y + 0.8; r.origin.z = p.z; r.dir.x = dx / l; r.dir.y = 0; r.dir.z = dz / l;
    return Math.abs(p.gy - p.y) < 0.5 && !this.ctx.physics.castRay(r, l, true, undefined, GROUPS.rayWorld);
  }

  /** Pelvis position and orientation, then every joint down the chain, into this person's row of the texture. */
  pose(p) {
    const P = p.pose, k = p.tall, R = W[0];
    let x = p.x, y = p.y + p.hop + HIP * k, z = p.z;
    if (p.state === DOWN) {
      q0.setFromAxisAngle(Y, p.roll); q0.premultiply(p.q0);
      v0.set(0, (HIP - BODY) * k, 0).applyQuaternion(p.q0); x = p.p0.x + v0.x; y = p.p0.y + v0.y - (p.sink || 0); z = p.p0.z + v0.z;
    } else {
      q0.setFromAxisAngle(Y, p.yaw);
      if (p.state === RISE) {
        const e = p.up;
        v0.set(0, (HIP - BODY) * k, 0).applyQuaternion(p.q0);
        const lx = p.p0.x + v0.x, lz = p.p0.z + v0.z, ly = p.p0.y + v0.y - (p.sink || 0);
        if (e < 1) { q1.setFromAxisAngle(Y, p.roll); q1.premultiply(p.q0); q0.slerpQuaternions(q1, qUp.copy(q0), e); }
        x = lx; z = lz; y = lerp(ly, p.base + p.rootY * k, e);
        p.x = lx; p.z = lz;
      }
    }
    // pelvis frame = place * facing * lean, scaled to the person's height
    const X = q0.x, Yq = q0.y, Z = q0.z, Q = q0.w;
    const a0 = 1 - 2 * (Yq * Yq + Z * Z), a1 = 2 * (X * Yq - Q * Z), a2 = 2 * (X * Z + Q * Yq), a4 = 2 * (X * Yq + Q * Z), a5 = 1 - 2 * (X * X + Z * Z), a6 = 2 * (Yq * Z - Q * X), a8 = 2 * (X * Z - Q * Yq), a9 = 2 * (Yq * Z + Q * X), a10 = 1 - 2 * (X * X + Yq * Yq);
    const sx = P[PX], sy = P[PY], sz = P[PZ];
    T0[0] = a0 * k; T0[1] = a1 * k; T0[2] = a2 * k; T0[3] = x + (a0 * sx + a1 * sy + a2 * sz) * k;
    T0[4] = a4 * k; T0[5] = a5 * k; T0[6] = a6 * k; T0[7] = y + (a4 * sx + a5 * sy + a6 * sz) * k;
    T0[8] = a8 * k; T0[9] = a9 * k; T0[10] = a10 * k; T0[11] = z + (a8 * sx + a9 * sy + a10 * sz) * k;
    { // cloth follows the thighs without being a leg itself
      const l = P[B.thighL * 3], r = P[B.thighR * 3], hi = Math.max(l, r), lo = Math.min(l, r);
      P[B.hemF * 3] = clamp(hi * 0.92 + 0.02, 0, 1.45); P[B.hemB * 3] = clamp(lo * 0.9, -0.75, 0.5);
    }
    turn(T0, 0, 0, 0, P[0], P[1], P[2], R);
    for (let b = 1; b < NB; b++) {
      const q = PARENT[b], c = PIVOT[b], d = PIVOT[q], o = b * 3;
      turn(W[q], c[0] - d[0], c[1] - d[1], c[2] - d[2], P[o], P[o + 1], P[o + 2], W[b]);
    }
    const D = this.boneData; let o = p.slot * ROW * 4;
    for (let b = 0; b < NB; b++) { // move the pivot of the standing figure to where the joint is now
      const M = W[b], c = PIVOT[b];
      for (let r = 0; r < 12; r += 4) {
        const m0 = M[r], m1 = M[r + 1], m2 = M[r + 2];
        D[o++] = m0; D[o++] = m1; D[o++] = m2; D[o++] = M[r + 3] - m0 * c[0] - m1 * c[1] - m2 * c[2];
      }
    }
  }

  dispose() {
    for (const p of this.list) this.drop(p);
    this.list.length = this.people.length = this.order.length = 0; this.listeners.clear(); this.enabled = false;
    if (this.mesh) { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); this.mesh.material.dispose(); this.mesh.customDepthMaterial.dispose(); this.boneTex.dispose(); this.mesh = null; }
  }
}
const BOX = [0.92, 0.65, 2.25];
const BODY = 0.86, RAD = 0.17;                            // centre of the tumbling capsule above the feet, and its radius
const DOWN_TIME = 6, FADE = 0.8, LEAP = 0.46;
const low = new Float32Array(NP), T0 = new Float32Array(12);

/** out = parent * translate(x, y, z) * Ry(b) * Rz(c) * Rx(a); 3x4, row major. */
function turn(p, x, y, z, a, b, c, out) {
  const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b), cc = Math.cos(c), sc = Math.sin(c);
  const r0 = cb * cc, r1 = sb * sa - cb * sc * ca, r2 = cb * sc * sa + sb * ca, r3 = sc, r4 = cc * ca, r5 = -cc * sa, r6 = -sb * cc, r7 = sb * sc * ca + cb * sa, r8 = cb * ca - sb * sc * sa;
  for (let i = 0; i < 12; i += 4) {
    const m0 = p[i], m1 = p[i + 1], m2 = p[i + 2], m3 = p[i + 3];
    out[i] = m0 * r0 + m1 * r3 + m2 * r6; out[i + 1] = m0 * r1 + m1 * r4 + m2 * r7; out[i + 2] = m0 * r2 + m1 * r5 + m2 * r8; out[i + 3] = m0 * x + m1 * y + m2 * z + m3;
  }
}

/** Walk line with its corners rounded off, so nobody turns on a sixpence. */
function preparePath({ loop, pts }) {
  let p = pts.map((a) => [a[0], a[1], a[2]]).filter((a) => a.every(Number.isFinite));
  p = p.filter((a, i) => !i || Math.hypot(a[0] - p[i - 1][0], a[2] - p[i - 1][2]) > 0.05);
  loop = !!loop && p.length > 2;
  if (loop && Math.hypot(p[0][0] - p[p.length - 1][0], p[0][2] - p[p.length - 1][2]) < 0.05) p.pop();
  const n = p.length, out = [];
  for (let i = 0; i < n; i++) {
    const b = p[i], a = p[(i + n - 1) % n], c = p[(i + 1) % n];
    if (!loop && (i === 0 || i === n - 1)) { out.push(b); continue; }
    const la = Math.hypot(a[0] - b[0], a[2] - b[2]), lc = Math.hypot(c[0] - b[0], c[2] - b[2]), r = Math.min(0.9, la * 0.45, lc * 0.45);
    const A = b.map((v, k) => v + ((a[k] - v) * r) / la), C = b.map((v, k) => v + ((c[k] - v) * r) / lc);
    for (let j = 0; j <= 6; j++) { const t = j / 6, u = 1 - t; out.push(b.map((v, k) => u * u * A[k] + 2 * u * t * v + t * t * C[k])); }
  }
  if (loop) out.push(out[0]);
  const at = [0];
  for (let i = 1; i < out.length; i++) at.push(at[i - 1] + Math.hypot(out[i][0] - out[i - 1][0], out[i][2] - out[i - 1][2]));
  // heading at each point, shared by the legs on either side, so that direction changes without steps
  const m = out.length, dir = out.map((o, i) => {
    const a = out[i ? i - 1 : loop ? m - 2 : 0], b = out[i < m - 1 ? i + 1 : loop ? 1 : i], x = b[0] - a[0], z = b[2] - a[2], l = Math.hypot(x, z) || 1;
    return [x / l, z / l];
  });
  return { loop, p: out, dir, at, len: at[at.length - 1] || 0, upto: 0 };
}
/** Point and forward direction at distance s along a walk. */
function along(w, s, hint, out) {
  let i = hint.seg < w.p.length - 1 ? hint.seg : 0;
  while (i > 0 && s < w.at[i]) i--;
  while (i < w.p.length - 2 && s > w.at[i + 1]) i++;
  hint.seg = i;
  const a = w.p[i], b = w.p[i + 1], l = w.at[i + 1] - w.at[i] || 1, k = clamp((s - w.at[i]) / l, 0, 1);
  out.x = a[0] + (b[0] - a[0]) * k; out.y = a[1] + (b[1] - a[1]) * k; out.z = a[2] + (b[2] - a[2]) * k;
  const u = w.dir[i], v = w.dir[i + 1], x = u[0] + (v[0] - u[0]) * k, z = u[1] + (v[1] - u[1]) * k, n = Math.hypot(x, z) || 1;
  out.dx = x / n; out.dz = z / n;
  return out;
}
