import { OWN_SIDE } from './vehicle-body.js?v=myarc0hm';
// Noses, tails and extras of styles 4-11. Each fascia is tiled into cells over (a: -1..1 across, v: 0..1 up).
const wing = ({ B, M, low }, y, z, w, ch, posts, mat, drop = 0.0) => { // aerofoil on two posts, part of the boot
  B.patch((a, k) => { const t = k * Math.PI * 2, c = Math.cos(t), s = Math.sin(t); return [a * w, y + s * 0.018 * (0.6 + 0.4 * c) + (c + 1) * 0.5 * 0.0 - (1 - c) * 0.012 - drop * a * a, z - c * ch]; }, Array.from({ length: (low ? 4 : 8) + 1 }, (_, i, N = low ? 4 : 8) => i / N * 2 - 1), low ? 6 : 10, mat, { panel: 3, group: 'wing', solid: true });
  for (const s of [1, -1]) { B.box(s * (w + 0.006), y - 0.02 - drop, z, 0.006, 0.05, ch + 0.015, M.gloss, { panel: 3 }); B.box(s * posts[0], (y + posts[1]) / 2, z, 0.012, (y - posts[1]) / 2, 0.055, M.black, { panel: 3 }); }
};

export const FACES = {
  4: (K) => { // Supercar
    const { B, g, F, R, f, r, FB, RB, strip, eye, lampAt, plate, M, low, n, span, lerp, kt, sm } = K;
    f('paint', -1, 1, 0, 0.10, { ...FB, mat: M.black }); f('paint', -0.36, 0.36, 0.10, 0.44, { ...FB, s0: 0.06, s1: -0.06 }); f('grille', 0.36, 0.80, 0.10, 0.44, { ...FB, s0: -0.06, s1: 0.06, d: 0.10, rows: 3, slat: M.gloss }); f('paint', 0.80, 1, 0.10, 0.44, { ...FB, s0: 0.06, fl: 'r' }); f('paint', -1, 1, 0.44, 0.492, { ...FB, fl: 't' });
    f('paint', -0.44, 0.44, 0.50, 0.86, { s0: 0.0, s1: 0.0 }); f('lamp', 0.44, 0.84, 0.56, 0.74, { d: 0.04, back: M.gloss, s0: 0.10, s1: 0.02, fine: 1.5 }); f('paint', 0.44, 0.84, 0.50, 0.56); f('paint', 0.44, 0.84, 0.74, 0.86); f('paint', 0.44, 0.54, 0.56, 0.74, { s1: 0 , s0: 0 }); f('paint', 0.84, 1, 0.50, 0.86); f('paint', -1, 1, 0.86, 1);
    strip(F, 0.57, 0.83, 0.675, 0.715, 0.012, M.head); if (!low) for (const a of [0.60, 0.68, 0.76]) strip(F, a, a + 0.035, 0.585, 0.65, 0.016, M.head); lampAt(F, 0.68, 0.66, -1, 0);
    r('paint', -1, 1, 0, 0.26, { ...RB, mat: M.black }); r('paint', -1, 1, 0.26, 0.372, { ...RB, fl: 'tlr' }); r('grille', -0.90, 0.90, 0.38, 0.70, { d: 0.06, rows: 5, cols: low ? 0 : 9, slat: M.gloss }); r('paint', 0.90, 1, 0.38, 0.70); r('paint', -1, 1, 0.70, 1);
    for (const [v0, v1, m] of [[0.62, 0.655, M.tail], [0.56, 0.59, M.brake]]) strip(R, 0.46, 0.89, v0, v1, -0.004, m); strip(R, 0.78, 0.88, 0.48, 0.52, -0.004, M.rev); lampAt(R, 0.66, 0.61, 1, 1); lampAt(R, 0.80, 0.5, 1, 2); plate(R, 0.312, 1, 1);
    for (let i = -3; i <= 3; i++) B.box(i * 0.14, 0.24, g.zTail - 0.22, 0.007, 0.075, 0.17, M.black, { panel: 1 });
    // louvred engine cover on the lower half of the rear glass
    for (let i = 0; i < (low ? 3 : 5); i++) { const t = 0.05 + i * (low ? 0.17 : 0.10); B.patch((a, k) => { const p = g.back(a * 0.80, t + k * 0.075); return [p[0], p[1] + 0.012 + k * 0.022, p[2] + 0.006]; }, span(-1, 1, n(6, 3)), [0, 1], M.black, { group: 'lou' + i }); }
    // side intakes behind the doors, cut in black with a painted blade
    B.patch((u, k) => { const z = lerp(0.44, 0.90, u), v = lerp(lerp(0.52, 0.40, u), lerp(0.60, 0.98, u), k), p = g.side(z, v); return [p[0] + 0.004, p[1], p[2]]; }, n(5, 3), n(6, 3), M.void, { mirror: true, group: 'inl' });
    B.patch((u, k) => { const z = lerp(0.58, 0.92, u), v = lerp(0.60, 0.72, u) + (k - 0.5) * 0.10, p = g.side(z, v); return [p[0] + 0.016 * Math.sin(u * Math.PI * 0.5) + 0.004, p[1], p[2]]; }, n(5, 3), 2, M.paint, { mirror: true, group: 'inb' });
    wing(K, 1.045, g.zTail - 0.16, 0.76, 0.12, [0.46, 0.88], M.gloss, 0.02);
  },
  5: (K) => { // Roadster
    const { B, g, F, R, f, r, FB, RB, strip, eye, lampAt, plate, M, low, n, lerp } = K;
    f('paint', -1, 1, 0, 0.09, { ...FB, mat: M.black }); f('grille', -0.40, 0.40, 0.12, 0.40, { ...FB, s0: 0.0, s1: -0.07, d: 0.08, rows: 5, cols: low ? 0 : 10, slat: M.steel }); f('paint', -0.40, 0.40, 0.09, 0.12, FB); f('paint', 0.40, 0.60, 0.09, 0.40, { ...FB }); f('grille', 0.60, 0.80, 0.14, 0.30, { ...FB, d: 0.05, rows: 2 }); f('paint', 0.60, 0.80, 0.09, 0.14, FB); f('paint', 0.60, 0.80, 0.30, 0.40, FB); f('paint', 0.33, 0.40, 0.12, 0.40, { ...FB, s1: 0, s0: 0 }); f('paint', 0.80, 1, 0.09, 0.40, { ...FB, fl: 'r' }); f('paint', -1, 1, 0.40, 0.492, { ...FB, fl: 't' });
    f('paint', -0.48, 0.48, 0.50, 0.84); f('lamp', 0.48, 0.76, 0.53, 0.84, { d: 0.06, back: M.bowl, s0: 0.02, s1: 0.05, fine: 1.5 }); f('paint', 0.48, 0.76, 0.50, 0.53); f('paint', 0.76, 1, 0.50, 0.84); f('paint', 0.48, 0.53, 0.53, 0.84, { s0: 0, s1: 0 }); f('paint', -1, 1, 0.84, 1);
    eye(F, 0.63, 0.655, 0.058, 0.02, -1, M.head, M.chrome, 0); strip(F, 0.56, 0.78, 0.785, 0.81, 0.012, M.head); { const p = F(0, 0.72, 0.004); B.lathe(p, 'z', [[0, -0.008], [0.026, -0.006], [0.032, 0.004]], 12, M.chrome, { group: 'bdg', inward: true }); }
    r('paint', -1, 1, 0, 0.22, { ...RB, mat: M.black }); r('paint', -1, 1, 0.22, 0.462, { ...RB, fl: 'tlr' }); r('paint', -0.50, 0.50, 0.47, 0.82); r('lamp', 0.50, 0.88, 0.56, 0.76, { d: 0.03, back: M.tailDark, fine: 1.5 }); r('paint', 0.50, 0.88, 0.47, 0.56); r('paint', 0.50, 0.88, 0.76, 0.82); r('paint', 0.88, 1, 0.47, 0.82); r('paint', -1, 1, 0.82, 1);
    strip(R, 0.53, 0.86, 0.59, 0.625, 0.010, M.tail); strip(R, 0.53, 0.86, 0.70, 0.735, 0.010, M.tail); strip(R, 0.62, 0.84, 0.64, 0.685, 0.010, M.brake); strip(R, 0.53, 0.59, 0.64, 0.685, 0.012, M.rev); lampAt(R, 0.70, 0.66, 1, 1); lampAt(R, 0.56, 0.66, 1, 2); plate(R, 0.36, 1, 1);
    // roll hoops and their fairings
    const hz = g.zD + 0.07, hx = g.seat3.x; for (const s of [1, -1]) {
      B.patch((u, k) => { const a = u * Math.PI, b = k * Math.PI * 2, rr = 0.026, x = -Math.cos(a) * 0.17, y = Math.sin(a) ** 0.55 * 0.33, l = 1; return [s * hx + x * (1 + Math.cos(b) * rr / 0.17 * l), 0.875 + y + Math.cos(b) * rr * Math.sin(a), hz + Math.sin(b) * rr]; }, n(12, 8), low ? 5 : 8, M.chrome, { group: 'hoop' + s, solid: true });
      B.patch((u, v) => { const t = u, w = 0.15 * (1 - 0.35 * t), a = (v - 0.5) * Math.PI, z = hz + 0.02 + t * 0.55; return [s * hx + Math.sin(a) * w, g.topY(s * hx, z) - 0.012 + Math.cos(a) * 0.15 * (1 - t) ** 0.8, z]; }, n(7, 4), n(8, 4), M.paint, { group: 'fair' + s, away: [s * hx, 0.6, hz + 0.3] });
      B.patch((v, k) => { const a = (v - 0.5) * Math.PI; return [s * hx + Math.sin(a) * 0.15 * k, g.topY(s * hx, hz + 0.02) - 0.012 + Math.cos(a) * 0.15 * k, hz + 0.018]; }, n(8, 4), [0, 1], M.black, { group: 'fairf' + s, away: [0, 0.8, 5] });
    }
  },
  6: (K) => { // Bubble
    const { B, g, F, R, f, r, FB, RB, strip, eye, lampAt, plate, M, low, n, span, lerp } = K;
    f('paint', -1, 1, 0, 0.12, { mat: M.black }); f('paint', -1, 1, 0.12, 1); r('paint', -1, 1, 0, 0.12, { mat: M.black }); r('paint', -1, 1, 0.12, 1);
    for (const [Fn, e, v] of [[F, -1, 0.17], [R, 1, 0.17]]) { // chrome blade bumpers on brackets
      const pn = e < 0 ? 0 : 1; B.patch((a, k) => { const t = (k - 0.5) * 2, p = Fn(a * 0.96, v + t * 0.085, 0.075 - t * t * 0.03); return p; }, span(-1, 1, n(18, 8)), n(4, 2), M.chrome, { panel: pn, group: 'blade' + e }); B.patch((a, k) => Fn(a * 0.95, v + (k - 0.5) * 0.16, 0.03), span(-1, 1, n(12, 6)), [0, 1], M.black, { panel: pn, group: 'bladeb' + e, inward: true });
      for (const s of [1, -1]) { const p = Fn(s * 0.34, v, 0.09); B.box(p[0], p[1] + 0.01, p[2], 0.020, 0.075, 0.020, M.chrome, { panel: pn, taper: 0.7 }); }
    }
    // headlamps in their own pods on the wings
    for (const s of [1, -1]) { const p = F(0.70 * s, 0.62, 0), z = p[2] - 0.055, y = p[1] + 0.03, x = p[0] * 0.95;
      B.lathe([x, y, z], 'z', [[0.100, 0], [0.108, 0.06], [0.085, 0.24]], low ? 9 : 16, M.paint, { group: 'pod' + s }); B.lathe([x, y, z], 'z', [[0.084, -0.004], [0.100, -0.012], [0.103, 0.012]], low ? 9 : 16, M.chrome, { group: 'podr' + s }); B.patch((u, k) => { const a = u * Math.PI * 2, q = k * 0.086; return [x + Math.cos(a) * q, y + Math.sin(a) * q, z - 0.028 * (1 - k * k)]; }, low ? 9 : 16, [0, 0.5, 1], M.head, { group: 'podl' + s, away: [x, y, z + 1] }); K.lamps.push({ p: [x, y - 0.46, z - 0.05], d: [0, 0, -1], k: 0 }); }
    strip(F, 0.80, 0.88, 0.40, 0.46, -0.004, M.amber); if (!low) for (let i = 0; i < 4; i++) strip(F, -0.13, 0.13, 0.34 + i * 0.045, 0.355 + i * 0.045, -0.003, M.black);
    eye(R, 0.72, 0.50, 0.060, -0.012, 1, M.tail, M.chrome, 1); { const p = R(0.72, 0.50, 0); void p; } eye(R, 0.54, 0.46, 0.035, -0.008, 1, M.brake, M.chrome); strip(R, 0.60, 0.65, 0.33, 0.37, -0.004, M.rev); lampAt(R, 0.6, 0.38, 1, 2); plate(R, 0.42, 1, -1);
    // cooling louvres in the engine lid, running boards
    for (let i = 0; i < (low ? 3 : 6); i++) for (const s of [1, -1]) B.patch((u, k) => { const x = s * lerp(0.07, 0.34, u), z = 1.40 + i * (low ? 0.10 : 0.05) + k * 0.018; return [x, g.topY(x, z) + 0.005, z]; }, 3, [0, 1], M.void, { panel: 3, group: 'lv' + i + s });
    B.patch((z, k) => [g.W(z) * 0.93 + [0, 0.13, 0.135, 0][k], [0.285, 0.275, 0.255, 0.235][k], z], span(g.zf + g.Ra + 0.02, g.zr - g.Ra - 0.02, n(4, 2)), [0, 1, 2, 3], M.black, { mirror: true, group: 'run', away: [0.7, 0.2, 0] }); B.box(0.86, 0.268, 0, 0.006, 0.012, 0.68, M.chrome, { mirror: true });
  },
  7: (K) => { // Rally
    const { B, g, F, R, f, r, FB, RB, strip, eye, lampAt, plate, M, low, n, span, lerp, hood, bwg } = K;
    f('paint', -1, 1, 0, 0.08, { ...FB, mat: M.black }); f('grille', -0.36, 0.36, 0.09, 0.32, { ...FB, d: 0.08, rows: 4, cols: low ? 0 : 7 }); f('paint', -0.36, 0.36, 0.08, 0.09, FB); f('paint', 0.36, 0.42, 0.08, 0.32, FB); f('grille', 0.42, 0.76, 0.10, 0.32, { ...FB, d: 0.03, rows: 1, back: M.black }); f('paint', 0.42, 0.76, 0.08, 0.10, FB); f('paint', 0.76, 1, 0.08, 0.32, { ...FB, fl: 'r' }); f('paint', -1, 1, 0.32, 0.432, { ...FB, fl: 't' });
    f('grille', -0.34, 0.34, 0.47, 0.72, { d: 0.05, rows: 4, slat: M.gloss }); f('paint', -0.34, 0.34, 0.44, 0.47); f('paint', -0.34, 0.34, 0.72, 0.80); f('paint', 0.34, 0.39, 0.44, 0.80); f('lamp', 0.39, 0.83, 0.47, 0.76, { d: 0.05, back: M.gloss, s1: -0.03, fine: 1.4 }); f('paint', 0.39, 0.83, 0.44, 0.47); f('paint', 0.39, 0.83, 0.76, 0.80); f('paint', 0.80, 1, 0.44, 0.80); f('paint', -1, 1, 0.80, 1);
    eye(F, 0.49, 0.615, 0.060, 0.012, -1, M.head, M.bowl); eye(F, 0.65, 0.615, 0.060, 0.014, -1, M.head, M.bowl, 0); strip(F, 0.76, 0.795, 0.50, 0.73, 0.014, M.amber);
    eye(F, 0.55, 0.21, 0.080, -0.01, -1, M.head, M.black); // rally fogs
    r('paint', -1, 1, 0, 0.17, { ...RB, mat: M.black }); r('paint', -1, 1, 0.17, 0.452, { ...RB, fl: 'tlr' }); r('paint', -0.46, 0.46, 0.46, 0.82); r('lamp', 0.46, 0.92, 0.49, 0.78, { d: 0.03, back: M.tailDark, fine: 1.4 }); r('paint', 0.46, 0.92, 0.46, 0.49); r('paint', 0.46, 0.92, 0.78, 0.82); r('paint', 0.92, 1, 0.46, 0.82); r('paint', -1, 1, 0.82, 1);
    strip(R, 0.66, 0.90, 0.52, 0.75, 0.010, M.tail); strip(R, 0.56, 0.645, 0.52, 0.75, 0.010, M.brake); strip(R, 0.48, 0.545, 0.52, 0.63, 0.010, M.rev); strip(R, 0.48, 0.545, 0.65, 0.75, 0.010, M.amber); lampAt(R, 0.68, 0.64, 1, 1); lampAt(R, 0.51, 0.57, 1, 2); plate(R, 0.64, 1, -1);
    wing(K, g.topY(0, g.zTail - 0.2) + 0.30, g.zTail - 0.17, 0.70, 0.15, [0.50, g.topY(0.5, g.zTail - 0.2) - 0.01], M.paint);
    // bonnet scoop, roof scoop, flaps
    const sc = (x0, w, z0, z1, h, y, panel, id) => { B.patch((a, b) => { const x = a * w, z = lerp(z0, z1, b); return [x, y(x, z) + h * (1 - b * b) * (1 - Math.abs(a) ** 6) + 0.002, z]; }, span(-1, 1, n(8, 4)), n(4, 2), M.paint, { panel, group: 'sc' + id, away: [0, 0, 0], decal: id === 'h' ? K.DB : K.DR }); B.patch((a, k) => { const x = a * w * 0.93; return [x, y(x, z0) + k * h * 0.90 * (1 - Math.abs(a) ** 6), z0 + 0.004]; }, span(-1, 1, 6), [0, 1], M.void, { panel, group: 'scv' + id, away: [0, 1, 0] }); };
    sc(0, 0.27, -1.42, -1.08, 0.065, (x, z) => g.topY(x, z) + 0.016, 2, 'h'); sc(0, 0.17, -0.16, 0.26, 0.085, (x) => g.roof(x / 0.6, 0.3)[1] - 0.004, -1, 'r');
    for (const z of [g.zf + g.Ra + 0.03, g.zr + g.Ra + 0.03]) B.box(g.W(z) - 0.07, 0.24, z, 0.11, 0.115, 0.008, M.black, { mirror: true });
    B.patch((z, k) => { const p = g.side(z, 0.30 + k * 0.10 * (z + 0.86) / 1.66); return [p[0] + 0.0025, p[1], p[2]]; }, span(-0.85, 0.80, n(10, 5)), [0, 1], M.white, { mirror: true, group: 'dec', decal: OWN_SIDE });
  },
  8: (K) => { // Tuner
    const { B, g, F, R, f, r, FB, RB, strip, eye, lampAt, plate, M, low, n, span, lerp } = K;
    f('paint', -1, 1, 0, 0.07, { ...FB, mat: M.black }); f('grille', -0.52, 0.52, 0.08, 0.37, { ...FB, d: 0.09, rows: 4, cols: low ? 0 : 5, s0: 0.0, s1: -0.10, slat: M.steel }); f('paint', -0.52, 0.52, 0.07, 0.08, FB); f('paint', 0.42, 0.52, 0.08, 0.37, { ...FB, s0: 0, s1: 0 }); f('grille', 0.62, 0.82, 0.10, 0.34, { ...FB, d: 0.06, rows: 3, s1: 0.03 }); f('paint', 0.52, 0.62, 0.07, 0.37, FB); f('paint', 0.62, 0.85, 0.07, 0.10, FB); f('paint', 0.62, 0.85, 0.34, 0.37, FB); f('paint', 0.82, 1, 0.07, 0.37, { ...FB, fl: 'r' }); f('paint', -1, 1, 0.37, 0.502, { ...FB, fl: 't' });
    f('paint', -0.42, 0.42, 0.51, 0.84); f('lamp', 0.42, 0.82, 0.58, 0.80, { d: 0.05, back: M.gloss, s0: 0.10, s1: 0.03, fine: 1.5 }); f('paint', 0.42, 0.55, 0.58, 0.80); f('paint', 0.42, 0.82, 0.51, 0.58); f('paint', 0.42, 0.82, 0.80, 0.84); f('paint', 0.82, 1, 0.51, 0.84); f('paint', -1, 1, 0.84, 1);
    eye(F, 0.64, 0.68, 0.040, 0.012, -1, M.head, M.chrome, 0); eye(F, 0.74, 0.695, 0.036, 0.016, -1, M.head, M.chrome); strip(F, 0.58, 0.83, 0.60, 0.62, 0.012, M.head);
    r('paint', -1, 1, 0, 0.20, { ...RB, mat: M.black }); r('paint', -1, 1, 0.20, 0.492, { ...RB, fl: 'tlr' }); r('paint', -1, 1, 0.50, 0.55); r('lamp', -0.90, 0.90, 0.55, 0.79, { d: 0.03, back: M.gloss, fine: 1.3 }); r('paint', 0.90, 1, 0.55, 0.79); r('paint', -1, 1, 0.79, 1);
    // tail: a stack of slanted blades each side
    for (let i = 0; i < 4; i++) B.patch((u, k) => R(0.44 + i * 0.105 + k * 0.05 + u * 0.05, 0.575 + u * 0.19, -0.010), [0, 1], [0, 1], i === 1 || i === 2 ? M.brake : M.tail, { mirror: true, group: 'bl' + i }); strip(R, 0.33, 0.41, 0.58, 0.63, 0.012, M.rev); lampAt(R, 0.66, 0.67, 1, 1); lampAt(R, 0.37, 0.6, 1, 2); plate(R, 0.34, 1, 1);
    wing(K, g.topY(0, g.zTail - 0.2) + 0.19, g.zTail - 0.17, 0.74, 0.115, [0.60, g.topY(0.6, g.zTail - 0.2) - 0.02], M.paint, 0.05);
    if (!low) for (const s of [1, -1]) for (let i = 0; i < 3; i++) B.patch((u, k) => { const x = s * lerp(0.22, 0.40, u), z = -1.36 + i * 0.075 + k * 0.03; return [x, g.topY(x, z) + 0.026, z]; }, 3, [0, 1], M.void, { panel: 2, group: 'vent' + i + s });
    for (let i = -2; i <= 2; i++) B.box(i * 0.15, 0.245, g.zTail - 0.18, 0.007, 0.05, 0.13, M.black, { panel: 1 });
    B.patch((z, k) => { const p = g.side(z, 0); return [p[0] + 0.022 - k * 0.05, p[1] + 0.02 - k * 0.028, z]; }, span(g.zf + g.Ra, g.zr - g.Ra, 4), [0, 1], M.black, { mirror: true, group: 'skirt2', away: [0.8, 0.5, 0] });
  },
  9: (K) => { // Micro
    const { B, g, F, R, f, r, FB, RB, strip, eye, lampAt, plate, M, low, n, span, lerp } = K;
    f('paint', -1, 1, 0, 0.22, { ...FB, mat: M.black }); f('grille', -0.50, 0.50, 0.22, 0.34, { ...FB, d: 0.04, rows: 3 }); f('paint', 0.50, 1, 0.22, 0.34, { ...FB, fl: 'r' }); f('paint', -1, 1, 0.34, 0.412, { ...FB, fl: 't' }); f('paint', -1, 1, 0.42, 1);
    eye(F, 0.50, 0.63, 0.082, -0.016, -1, M.head, M.black, 0); eye(F, 0.50, 0.44, 0.036, -0.010, -1, M.amber, M.black); strip(F, -0.22, 0.22, 0.60, 0.645, -0.004, M.black);
    r('paint', -1, 1, 0, 0.24, { ...RB, mat: M.black }); r('paint', -1, 1, 0.24, 0.412, { ...RB, fl: 'tlr' }); r('paint', -0.70, 0.70, 0.42, 1, { fl: 'lr' }); r('lamp', 0.71, 0.92, 0.46, 0.92, { d: 0.02, back: M.tailDark, fine: 2 }); r('paint', 0.71, 0.92, 0.42, 0.46); r('paint', 0.71, 0.92, 0.92, 1); r('paint', 0.92, 1, 0.42, 1);
    for (const [v0, v1, m] of [[0.49, 0.58, M.rev], [0.60, 0.74, M.brake], [0.76, 0.89, M.tail]]) strip(R, 0.73, 0.90, v0, v1, 0.006, m); lampAt(R, 0.82, 0.70, 1, 1); lampAt(R, 0.82, 0.53, 1, 2); plate(R, 0.60, 1, -1);
    for (const s of [1, -1]) B.box(s * 0.40, g.roof(0.7, 0.5)[1] + 0.085, 0.24, 0.014, 0.012, 0.44, M.black); for (const s of [1, -1]) for (const z of [-0.14, 0.62]) B.box(s * 0.40, g.roof(0.7, 0.5)[1] + 0.045, z, 0.012, 0.04, 0.03, M.black);
    B.patch((z, k) => { const p = g.side(z, 0.24 + k * 0.10); return [p[0] + 0.010, p[1], p[2]]; }, span(-0.60, 0.60, n(6, 3)), [0, 1], M.black, { mirror: true, group: 'rub', panel: -1 });
  },
  10: (K) => { // Van
    const { B, g, F, R, f, r, FB, RB, strip, eye, lampAt, plate, M, low, n, span, lerp } = K;
    f('paint', -1, 1, 0, 0.452, { ...FB, mat: M.black, fl: 't' }); f('grille', -0.56, 0.56, 0.50, 0.74, { d: 0.05, rows: 4, slat: M.gloss }); f('paint', -0.56, 0.56, 0.46, 0.50); f('paint', -0.56, 0.56, 0.74, 0.88); f('paint', 0.56, 0.60, 0.46, 0.88); f('lamp', 0.60, 0.88, 0.48, 0.86, { d: 0.05, back: M.gloss, fine: 1.5 }); f('paint', 0.60, 0.88, 0.46, 0.48); f('paint', 0.60, 0.88, 0.86, 0.88); f('paint', 0.88, 1, 0.46, 0.88); f('paint', -1, 1, 0.88, 1);
    eye(F, 0.71, 0.62, 0.075, 0.014, -1, M.head, M.bowl, 0); strip(F, 0.63, 0.86, 0.77, 0.82, 0.012, M.amber); f('grille', -0.45, 0.45, 0.16, 0.30, { ...FB, d: -0.012, rows: 3, wall: M.black }); strip(F, 0.60, 0.76, 0.20, 0.27, -0.004, M.head, { panel: 0 });
    r('paint', -1, 1, 0, 0.262, { ...RB, mat: M.black, fl: 't' }); r('paint', -0.80, 0.80, 0.27, 0.995, { panel: 3, fl: 'lrbt' }); B.patch((x, v) => { const p = R(0, v, 0.003); return [x * 0.006, p[1], p[2]]; }, [-1, 1], [0.275, 0.6, 0.99], M.void, { panel: 3, group: 'split' }); r('lamp', 0.815, 0.965, 0.42, 0.92, { d: 0.02, back: M.tailDark, fine: 2 }); r('paint', 0.815, 0.965, 0.27, 0.42); r('paint', 0.815, 0.965, 0.92, 1); r('paint', 0.965, 1, 0.27, 1);
    for (const [v0, v1, m] of [[0.45, 0.55, M.rev], [0.57, 0.73, M.brake], [0.75, 0.89, M.tail]]) strip(R, 0.83, 0.95, v0, v1, 0.006, m); lampAt(R, 0.89, 0.70, 1, 1); lampAt(R, 0.89, 0.5, 1, 2); plate(R, 0.40, 1, 3); { const p = R(0, 0.62, 0.012); B.box(0.10, p[1], p[2], 0.012, 0.075, 0.014, M.black, { panel: 3 }); }
    for (const s of [1, -1]) for (const y of [1.35, 1.95]) if (!low) B.box(s * (g.bR - 0.02 - (y - 1.1) * 0.08), y, g.zTail - 0.055, 0.014, 0.035, 0.02, M.black);
    // rubbing strip, sliding door rail, roof ribs
    B.patch((z, k) => { const p = g.side(z, 0.27 + k * 0.11); return [p[0] + 0.014, p[1], p[2]]; }, span(-1.10, 0.98, n(10, 4)), [0, 1], M.black, { mirror: true, group: 'rub' }); B.patch((s, k) => { const p = g.flank(s, 0.13 + k * 0.035); return [p[0] + 0.006, p[1], p[2]]; }, span(0.54, 0.95, 4), [0, 1], M.black, { mirror: true, group: 'rail' });
    for (let i = 0; i < 5; i++) B.box(0, g.roof(0, 0.24 + i * 0.16)[1] + 0.002, lerp(g.zB, g.zC, 0.24 + i * 0.16), 0.62, 0.010, 0.05, M.paintDark, { taper: 0.9, decal: K.DR });
    B.box(0, 0.44, g.zTail + 0.03, 0.62, 0.014, 0.07, M.steel, { panel: 1 });
  },
  11: (K) => { // Offroader
    const { B, g, S, F, R, f, r, FB, RB, strip, eye, lampAt, plate, M, low, n, span, lerp } = K;
    f('paint', -1, 1, 0, 0.332, { ...FB, mat: M.black, fl: 't' }); f('grille', -0.36, 0.36, 0.42, 0.78, { d: 0.05, rows: 4, slat: M.paintDark, back: M.void }); f('paint', -0.36, 0.36, 0.34, 0.42); f('paint', -0.36, 0.36, 0.78, 1); f('paint', 0.36, 1, 0.34, 1);
    eye(F, 0.52, 0.62, 0.090, -0.018, -1, M.head, M.black, 0); eye(F, 0.52, 0.40, 0.036, -0.012, -1, M.amber, M.black); B.box(0, 0.635, g.zNose - 0.05, 0.86, 0.075, 0.07, M.black, { panel: 0 }); for (const s of [1, -1]) B.box(s * 0.42, 0.60, g.zNose - 0.125, 0.022, 0.05, 0.02, M.steel, { panel: 0 }); B.box(0, 0.735, g.zNose - 0.05, 0.20, 0.045, 0.06, M.steel, { panel: 0 }); B.lathe([0, 0.735, g.zNose - 0.05], 'x', [[0.05, -0.19], [0.05, 0.19]], 8, M.metal, { panel: 0, group: 'winch' });
    B.patch((u, k) => { const a = u * Math.PI, x = -Math.cos(a) * 0.40, y = 0.70 + Math.sin(a) ** 0.5 * 0.30, b = k * Math.PI * 2; return [x * (1 + Math.cos(b) * 0.06), y + Math.cos(b) * 0.024 * Math.sin(a), g.zNose - 0.09 + Math.sin(b) * 0.024]; }, n(10, 6), low ? 4 : 6, M.black, { panel: 0, group: 'bull', solid: true });
    r('paint', -1, 1, 0, 0.262, { ...RB, mat: M.black, fl: 't' }); r('paint', -0.76, 0.76, 0.27, 0.995, { panel: 3, fl: 'lrbt' }); r('paint', 0.775, 1, 0.27, 1); B.box(0, 0.60, g.zTail + 0.03, 0.82, 0.06, 0.05, M.black, { panel: 1 });
    for (const [v, m, k] of [[0.42, M.rev, 2], [0.56, M.brake, 1], [0.70, M.tail]]) { const p = R(0.87, v, 0); B.box(p[0], p[1], p[2] + 0.012, 0.036, 0.036, 0.014, m, { mirror: true }); if (k) lampAt(R, 0.87, v, 1, k); } plate(R, 0.17, 1, 1);
    { const x = 0.06, y = 0.98, z = g.zTail + 0.135, rr = S.r * 0.98, sg = low ? 14 : 22; // spare
      B.lathe([x, y, z], 'z', [[rr * 0.58, 0.10], [rr * 0.90, 0.125], [rr * 0.98, 0.09], [rr, 0], [rr * 0.98, -0.09], [rr * 0.80, -0.115]], sg, M.rubber, { panel: 3, group: 'spare' }); B.lathe([x, y, z + 0.07], 'z', [[0, 0.018], [rr * 0.30, 0.018]], sg, M.rimDark, { panel: 3, group: 'spc', inward: false }); B.lathe([x, y, z + 0.06], 'z', [[rr * 0.30, 0.028], [rr * 0.36, 0.0], [rr * 0.60, 0.03]], sg, M.rimDark, { panel: 3, group: 'spd' }); B.patch((u, k) => { const a = u * Math.PI * 2, q = lerp(rr * 0.28, rr * 0.62, k); return [x + Math.cos(a) * q, y + Math.sin(a) * q, z + 0.055 + (k - 0.5) ** 2 * 0.10]; }, sg, [0, 0.5, 1], M.rimDark, { panel: 3, group: 'spe', away: [x, y, z - 2] }); }
    // roof rack, snorkel, side steps
    const ry = g.roof(0, 0.5)[1] + 0.075; for (const s of [1, -1]) B.box(s * 0.60, ry, 0.66, 0.018, 0.018, 1.08, M.black); for (const z of low ? [-0.40, 1.72] : [-0.40, 0.02, 0.45, 0.87, 1.30, 1.72]) B.box(0, ry, z, 0.61, 0.013, 0.018, M.black); for (const s of [1, -1]) for (const z of [-0.3, 0.66, 1.6]) B.box(s * 0.60, ry - 0.045, z, 0.014, 0.04, 0.014, M.black); B.box(0, ry + 0.01, -0.45, 0.50, 0.035, 0.03, M.black); B.box(0, ry + 0.01, -0.484, 0.47, 0.022, 0.006, M.head);
    { const x = g.W(-0.85) + 0.02; B.box(x, 1.10, -0.95, 0.035, 0.035, 0.14, M.black); B.patch((u, k) => { const t = u, b = k * Math.PI * 2; return [lerp(x, 0.79, t) + Math.cos(b) * 0.03, lerp(1.08, 1.90, t), lerp(-0.84, -0.64, t) + Math.sin(b) * 0.03]; }, 3, 6, M.black, { group: 'snk', solid: true }); B.box(0.79, 1.92, -0.67, 0.045, 0.045, 0.065, M.black); }
    B.box(g.W(0) + 0.01, 0.37, 0, 0.075, 0.018, 0.68, M.black, { mirror: true });
  },
};
