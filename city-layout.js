// The map. Metres; +x east, +z south. Every solid visual here comes with its collider.
import { L } from './city-tex.js?v=myb1pwkb';
import { kit, decompose, LampEnv, CONT } from './city-kit.js?v=myb1pwkb';
import { extend } from './city-east.js?v=myb1pwkb';
import { buildFun, FUN_CUTS } from './city-fun.js?v=myb1pwkb';

export const HALF = 268; // the built area is [-192,268] x [-192,240]; river to the west, harbour to the south
export const WATER_Y = -4.5, RIVER_Y = -2.4;
const PI = Math.PI, E = -PI / 2, W = PI / 2, N = 0, S = PI;

export function layout(B, D, R, data) {
  const K = kit(B, D, R, data), { pick, rr } = K;
  const paths = [], P = (...p) => paths.push(p.map(q => [q[0], q[2] || 0, q[1]])), hide = (x, z, yaw, name, y = 0) => data.hides.push({ pos: [x, y, z], yaw, name });
  const U = -5.4, UB = -8, CB = -4.6; // underpass, base of the world, canal bed

  // ================= ground and everything cut into it ================================================
  const tunLamps = [], strip = (x, z, y, sx, sz, r = 10, k = 1.5) => { tunLamps.push([x, y - .3, z, r * 1.25, k * 1.55]); K.lampBox(x, y, z, sx, sz, 1.5); };
  const cuts = [ // [rect, kind(open|cover), thickness, wall layer, wall tint]
    { r: [-4.5, -62, 4.5, -28] }, { r: [-4.5, 28, 4.5, 62] }, { r: [-4.5, -28, 4.5, 28], c: .8 },
    { r: [-11.5, -15, -4.5, -5], c: .8 }, { r: [-11.5, 7, -4.5, 17], c: .8 }, { r: [4.5, 5, 11.5, 15], c: .8 },
    { r: [4.5, -26, 78, -18], c: .8 }, { r: [40, -18, 49, -12], c: .8 }, { r: [78, -58, 91, -14], c: .8 }, { r: [91, -36, 119, -28] },
    { r: [-192, 85.5, -146, 124.5], w: 1 }, { r: [-134, 85.5, -76, 124.5], w: 1 }, { r: [-64, 85.5, -12, 124.5], w: 1 }, { r: [12, 85.5, 64, 124.5], w: 1 },
    { r: [-146, 85.5, -134, 124.5], c: .7, w: 1 }, { r: [-76, 85.5, -64, 124.5], w: 1 }, { r: [-12, 85.5, 12, 124.5], c: .7, w: 1 },
    { r: [64, 100, 90, 110], c: .8, w: 1 }, { r: [90, 100, 122, 110], w: 1 }, { r: [72, 110, 82, 116], c: .8, w: 1 }, { r: [76, 208, 132, 238], w: 1 }, ...FUN_CUTS,
  ];
  const inTun = (x, z) => (Math.abs(x) < 12 && Math.abs(z) < 28) || (x > 4 && x < 79 && z > -27 && z < -11) || (x >= 77.9 && x < 91.1 && z > -59 && z < -13) || (x > 63.9 && x < 90 && z > 99 && z < 117);
  for (let z = -24; z <= 24; z += 8) for (const x of [-2.4, 2.4]) strip(x, z, U + 4.6, .35, 2.6, 9, 1.1);
  for (let x = 11; x < 78; x += 8) strip(x, -22, U + 4.6, 2.6, .35, 9.5, 1.5);
  strip(-8, -10, U + 4.6, .3, 1.4, 7, .8); strip(-8, 12, U + 4.6, .3, 1.4, 7, .8); strip(8, 10, U + 4.6, .3, 1.4, 7, .8); strip(44.5, -15, U + 4.6, 1.4, .3, 7, .8);
  for (const z of [-52, -42, -32, -21]) strip(84.5, z, U + 4.6, .35, 2.4, 10, 1.5);
  for (let x = 68; x < 90; x += 8) strip(x, 105, -.8, 2.2, .3, 10, 1.3); strip(77, 113, -.8, 1.2, .3, 7, .7);
  const mouth = [[0, -28], [0, 28], [91, -32], [64, 105], [90, 105]];
  const tunEnv = new LampEnv(tunLamps, (x, y, z) => { let m = 1e9; for (const [a, b] of mouth) m = Math.min(m, Math.hypot(x - a, z - b)); return .07 + .8 * Math.exp(-m / 6); }, 2.6);
  const envAt = { step: 2.6, at: (x, y, z, nx, ny, nz) => inTun(x + nx * .3, z + nz * .3) ? tunEnv.at(x, y, z, nx, ny, nz) : [1, 0] };
  data.tunEnv = tunEnv; data.inTun = inTun;

  for (const r of decompose([-192, -192, 268, 240], cuts.map(c => c.r))) { // solid ground
    B.colBox(r[0], UB, r[1], r[2], 0, r[3], false); data.floors.push([...r, 0]);
    for (let x = r[0]; x < r[2]; x += 64) for (let z = r[1]; z < r[3]; z += 64) { const X = Math.min(r[2], x + 64), Z = Math.min(r[3], z + 64); if (X - x > .01 && Z - z > .01) B.quad([x, 0, Z], [X, 0, Z], [X, 0, z], [x, 0, z], L.asphalt, [x / 6, -Z / 6, X / 6, -z / 6], { t: 0xc4c2c0 }); }
  }
  for (const c of cuts) if (c.c) { const r = c.r, dk = r[1] === 85.5; B.box(r[0], -c.c, r[1], r[2], 0, r[3], { L: L.concrete, t: 0xaaa79f, skip: dk ? 'ns' : '', env: dk ? null : envAt, f: { t: { L: L.asphalt, t: 0xc4c2c0, env: null } } }); data.floors.push([...r, 0]); }
  { // walls around the union of all cuts
    const xs = [...new Set(cuts.flatMap(c => [c.r[0], c.r[2]]))].sort((a, b) => a - b), zs = [...new Set(cuts.flatMap(c => [c.r[1], c.r[3]]))].sort((a, b) => a - b);
    const cell = (i, j) => { const x = (xs[i] + xs[i + 1]) / 2, z = (zs[j] + zs[j + 1]) / 2; return cuts.find(c => x > c.r[0] && x < c.r[2] && z > c.r[1] && z < c.r[3]); };
    const wall = (a, b, c) => { const canal = c.w, y0 = canal ? CB - .4 : U - .2, y1 = c.c ? -c.c : 0, o = { t: canal ? 0xb4b0a6 : 0xd6d2c4, env: envAt }, len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (canal) { B.quad([a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]], L.concrete, [0, y0 / 5, len / 5, y1 / 5], o); return; }
      const ym = U + 2.6; B.quad([a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], ym, b[1]], [a[0], ym, a[1]], L.tile, [0, y0 / 2, len / 2, ym / 2], o);
      if (y1 > ym) B.quad([a[0], ym, a[1]], [b[0], ym, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]], L.concrete, [0, ym / 5, len / 5, y1 / 5], { ...o, t: 0xa8a49a }); };
    for (let j = 0; j + 1 < zs.length; j++) for (let i = 0; i + 1 < xs.length; i++) {
      const c = cell(i, j); if (!c) continue; const x0 = xs[i], x1 = xs[i + 1], z0 = zs[j], z1 = zs[j + 1];
      if (!i || !cell(i - 1, j)) wall([x0, z1], [x0, z0], c); if (i + 2 >= xs.length || !cell(i + 1, j)) wall([x1, z0], [x1, z1], c);
      if (!j || !cell(i, j - 1)) wall([x0, z0], [x1, z0], c); if (j + 2 >= zs.length || !cell(i, j + 1)) wall([x1, z1], [x0, z1], c);
    }
  }
  const pit = (x0, z0, x1, z1, y, lay = L.asphalt, t = 0xaaa8a6) => { B.colBox(x0, UB, z0, x1, y, z1, false); data.floors.push([x0, z0, x1, z1, y]); B.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], lay, [x0 / 6, -z1 / 6, x1 / 6, -z0 / 6], { t, env: envAt }); };
  pit(-11.5, -28, 11.5, 28, U); pit(11.5, -26, 78, -12, U); pit(78, -58, 91, -14, U, L.floor, 0xa8a49b);
  pit(-192, 100, 90, 110, CB, L.concrete, 0x9f9b92); pit(72, 110, 82, 116, CB, L.concrete, 0x9f9b92);

  // underpass ramps, parapets, portals
  P(...B.ramp(0, -62, [0, 1], 34, 9, 0, U, { base: UB, e0: 6, e1: 6 })); P(...B.ramp(0, 62, [0, -1], 34, 9, 0, U, { base: UB, e0: 6, e1: 6 }));
  P([0, -28, U], [0, -22, U], [0, -10, U], [0, 10, U], [0, 28, U]); P([0, -22, U], [44.5, -22, U], [78, -22, U], [84.5, -22, U], [84.5, -32, U], [84.5, -50, U]); P([84.5, -32, U], [91, -32, U]);
  P([0, -10, U], [-8, -10, U]); P([0, 10, U], [-8, 12, U]); P([0, 10, U], [8, 10, U]); P([44.5, -22, U], [44.5, -15, U]);
  hide(-8.6, -10, E, 'Underpass lay-by west', U); hide(-8.6, 12, E, 'Underpass lay-by south', U); hide(8.6, 10, W, 'Underpass lay-by east', U); hide(44.5, -14.8, N, 'Service tunnel niche', U); hide(84.5, -54.5, S, 'Basement deep end', U); hide(80.6, -43, E, 'Basement bay', U);
  const par = { L: L.concrete, t: 0xd2cdc1 };
  for (const sz of [-1, 1]) {
    for (const s of [-1, 1]) B.jersey(s * 4.8, 0, sz > 0 ? 28 : -61, s * 4.8, 0, sz > 0 ? 61 : -28);
    B.jersey(-4.9, 0, sz * 27.7, 4.9, 0, sz * 27.7); B.box(-4.5, -.62, sz > 0 ? 28 : -28.06, 4.5, -.2, sz > 0 ? 28.06 : -28, { L: L.hoard, solid: false, skip: '', f: { n: { uv: [0, .72, 4, .9] }, s: { uv: [0, .72, 4, .9] } } });
  }
  K.dash(0, -27, 0, 27, .15, 3, 5, U, K.WH, envAt);
  for (const x of [-4.2, 4.2]) K.line(x, -28, x, 28, .14, U, K.YE, U, envAt);
  for (const z of [-25.7, -18.3]) K.line(11.5, z, 78, z, .14, U, K.YE, U, envAt);
  for (const z of [-54, -50, -46, -42, -38]) K.line(78.3, z, 82.6, z, .12, U, K.WH, U, envAt);
  for (const [x, z] of [[88.8, -45], [88.8, -26]]) B.box(x - .4, U, z - .4, x + .4, -.8, z + .4, { L: L.concrete, t: 0xb4b0a4, env: envAt, skip: 'tb', f: {} });

  // storm channel
  const midX = (-192 + 64) / 2, cw = 256;
  B.ramp(midX, 85.5, [0, 1], 14.5, cw, 0, CB, { base: UB, e0: 1.6, e1: 2.2, L: L.concrete, t: 0xb6b1a6, skip: '13' }); B.ramp(midX, 124.5, [0, -1], 14.5, cw, 0, CB, { base: UB, e0: 1.6, e1: 2.2, L: L.concrete, t: 0xb6b1a6, skip: '13' });
  P([-180, 105, CB], [-140, 105, CB], [-105, 105, CB], [-70, 105, CB], [-38, 105, CB], [0, 105, CB], [38, 105, CB], [64, 105, CB], [77, 105, CB], [90, 105, CB]);
  P([77, 105, CB], [77, 112, CB]); hide(77, 112.6, N, 'Storm drain side chamber', CB);
  P(...B.ramp(122, 105, [-1, 0], 32, 10, 0, CB, { base: UB, e0: 5, e1: 5, L: L.concrete, t: 0xa9a59b }));
  for (const s of [99.7, 110.3]) B.jersey(90, 0, s, 121, 0, s); B.jersey(89.7, 0, 99.6, 89.7, 0, 110.4);
  for (const [x, z0, s] of [[-105, 85.5, 1], [-38, 85.5, 1], [38, 85.5, 1], [-105, 124.5, -1], [38, 124.5, -1], [-160, 124.5, -1]]) P([x, z0, 0], [x, z0 + s * 1.6, -.3], [x, z0 + s * 12.3, CB + .4], [x, z0 + s * 14.5, CB], [x, 105, CB]); // bank ramps
  for (const [a, b] of [[-134, -76], [-64, -12], [12, 64]]) for (const z of [85.2, 124.8]) { const m = (a + b) / 2, g = 7; if (a === 12) { K.rail(13, z, 22.3, z); K.rail(29.7, z, 31, z); } else if (a === -134 && z < 100) { K.rail(-133, z, -126.5, z); K.rail(-116.5, z, -112, z); } else K.rail(a + 1, z, m - g, z); K.rail(m + g, z, b - 1, z); }
  for (const x of [-146, -134, -12, 12]) B.jersey(x, 0, 84.5, x, 0, 125.5);
  for (const x of [-140, -6, 6]) for (const z of [97.3, 112.7]) B.box(x - 2, CB - .3, z - .5, x + 2, -.7, z + .5, { L: L.concrete, t: 0xa39f95, skip: 'tb', top: false }); // bridge piers
  hide(-136.4, 93.6, E, 'Under West Bridge', -2.8); hide(-66.4, 93.6, W, 'Under the drawbridge', -2.8); hide(1.2, 116.4, E, 'Under Boulevard Bridge', -2.8); hide(-140, 105, W, 'Channel under West Bridge', CB);
  for (const [x, z] of [[-136.4, 93.6], [-66.4, 93.6], [1.2, 116.4]]) { const s = z < 105 ? 1 : -1, t = z < 105 ? 85.5 : 124.5; P([x, 105, CB], [x, t + s * 14.5, CB], [x, t + s * 12.4, CB + .36], [x, z, -2.7]); }
  B.box(-187, UB, 85, -186, 6, 125, { L: L.concrete, t: 0xa7a399 }); for (let i = 0; i < 3; i++) { const z = 91 + i * 10; B.box(-186, CB, z, -185.7, 1.5, z + 8, { L: L.rust, t: 0x8f8a80, solid: false }); for (let k = 0; k < 4; k++) B.box(-185.7, CB, z + 1 + k * 2, -185.45, 1.5, z + 1.2 + k * 2, { L: L.rust, t: 0x77706a, solid: false }); B.box(-186, 1.5, z - .4, -184.9, 2.1, z + 8.4, { L: L.concrete, t: 0xb8b3a7, solid: false, skip: '' }); }
  B.colBox(-186, CB, 90, -185.45, 1.5, 120, false);

  // ================= streets ==========================================================================
  const NSx = [-140, -70, 0, 70, 140], EWz = [-140, -70, 0, 70, 140], hw = x => x === 0 ? 12 : 6;
  for (const x of [-140, -70, 70, 140]) P(...EWz.map(z => [x, z]));
  for (const s of [-8.3, 8.3]) P([s, -140], [s, -120], [s, -105], [s, -90], [s, -70], [s, 0], [s, 70], [s, 105], [s, 140]);
  for (const z of [-140, -70, 0, 140]) P(...[-140, -70, -8.3, 0, 8.3, 70, 140].map(x => [x, z])); P([-174, 70], [-140, 70], [-70, 70], [-8.3, 70], [0, 70], [8.3, 70], [70, 70], [82, 70]);
  P([0, -70], [0, -62]); P([0, 70], [0, 62]);
  const inX = (x, z) => NSx.some(n => Math.abs(x - n) < hw(n) + 3) && EWz.some(n => Math.abs(z - n) < 9);
  for (const x of [-140, -70, 70, 140]) for (let i = 0; i < 4; i++) { const a = EWz[i] + 11, b = EWz[i + 1] - 11; if (x === -70 && i === 3) continue; K.dash(x, a, x, b); for (const s of [-1, 1]) K.line(x + s * 5.6, a, x + s * 5.6, b, .1, 0, K.WH); }
  for (const z of [-140, -70, 0, 70, 140]) for (let i = 0; i < 4; i++) { if (z === 70 && i === 3) continue; const a = NSx[i] + hw(NSx[i]) + 5, b = NSx[i + 1] - hw(NSx[i + 1]) - 5; K.dash(a, z, b, z, .16, 3, 4, 0, z === 0 ? K.YE : K.WH); for (const s of [-1, 1]) K.line(a, z + s * 5.6, b, z + s * 5.6, .1, 0, K.WH); }
  for (const s of [-8.3, 8.3]) for (let i = 0; i < 4; i++) K.dash(s, EWz[i] + 11, s, EWz[i + 1] - 11);
  for (const x of NSx) for (const z of EWz) for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    if (Math.abs(x + dx * 30) > 140 || Math.abs(z + dz * 30) > 140) continue; if (z === 70 && x === 70 && dx > 0) continue;
    if (dx) { K.zebra(x + dx * (hw(x) + 2.2), z, 10.6, 3, 'z'); K.mark(x + dx * (hw(x) + 4.6) - .2, z + (dx > 0 ? -5.4 : .3), x + dx * (hw(x) + 4.6) + .2, z + (dx > 0 ? -.3 : 5.4)); }
    else if (x) { K.zebra(x, z + dz * 8.2, 10.6, 3, 'x'); K.mark(x + (dz > 0 ? .3 : -5.4), z + dz * 10.6 - .2, x + (dz > 0 ? 5.4 : -.3), z + dz * 10.6 + .2); }
    else for (const s of [-8.3, 8.3]) K.zebra(s, z + dz * 8.2, 6.4, 3, 'x');
  }
  // boulevard median with trees where there is no underpass
  for (const [a, b] of [[-131, -108], [-104, -79], [126, 131]]) { B.pad(-1.7, a, 1.7, b, { r: 1.6, L: L.grass }); for (let z = a + 4; z < b - 2; z += 8) if (b - a > 10) K.tree(0, z, 1.15); }
  P([0, -106], [8.3, -105]); P([0, -106], [-8.3, -105]);

  // ================= block pavements ===================================================================
  const A = [-134, -76], Bx = [-64, -12], C = [12, 64], Dx = [76, 134], r1 = [-134, -76], r2 = [-64, -7], r3 = [7, 64];
  for (const [c, r] of [[Bx, r1], [C, r1], [Dx, r1], [A, r2], [Bx, r2], [C, r2]]) B.pad(c[0], r[0], c[1], r[1], { r: 4 });
  for (const c of [A, Bx]) B.pad(c[0], r3[0], c[1], r3[1], { r: 4, L: L.cobble, t: 0xb8b2a8 });
  for (const c of [A, Bx, C]) { B.pad(c[0], 76, c[1], 84.9, { r: 2.5 }); B.pad(c[0], 125.1, c[1], 134, { r: 2.5 }); }

  // ================= B1: mid-rise quarter, landing roof for the construction jump =======================
  K.bld(-62, -132, -34, -118, 18, 'brick', { shops: 'nw' }); K.bld(-62, -112, -34, -98, 5.4, 'stucco', { shops: 'w', gh: 4.2, clearRoof: 1, gaps: [['w', -112, -98], ['e', -110, -100]], roofL: L.gravel });
  K.bld(-62, -92, -34, -80, 13, 'brick', { shops: 'sw', cav: [{ r: [-52, -92, -46, -84] }] }); K.bld(-28, -132, -14, -80, 41, 'ribbon', { shops: 'nes' });
  for (const z of [-115, -95]) P([-70, z], [-49, z], [-31, z]); P([-31, -140], [-31, -115], [-31, -95], [-31, -70]); P([-49, -95], [-49, -89]);
  hide(-49, -87.4, S, 'Printworks garage'); hide(-31, -106, N, 'Tower back alley'); K.fireEscape(-40, -118, 0, 18); K.fireEscape(-40, -92, S, 13); K.wallLamp(-34, 3.6, -104, 1, 0); K.wallLamp(-50, 3.6, -118, 0, 1); K.wallLamp(-38, 3.6, -92, 0, -1); K.wallLamp(-28, 3.6, -90, -1, 0);

  // ================= C1: rooftop landing + exit ramp ====================================================
  K.bld(14, -132, 24, -80, 34, 'stone', { shops: 'nws' }); K.bld(30, -132, 62, -120, 16, 'brick', { shops: 'ne' });
  K.bld(30, -114, 62, -90, 6.4, 'factory', { shops: '', gh: 6.4, clearRoof: 1, gaps: [['e', -108, -94], ['s', 30, 38]], groundL: L.wallBlank });
  B.box(30, 5.6, -90, 38, 6.4, -81, { L: L.concrete, t: 0xb4afa4, f: { t: { L: L.gravel } } }); for (const [x, z] of [[30.4, -81.4], [37, -81.4]]) B.box(x, .1, z - .3, x + .5, 5.6, z + .2, { L: L.concrete, t: 0xb4afa4, top: false }); B.jersey(30, 6.4, -81.3, 38, 6.4, -81.3); B.jersey(30.3, 6.4, -90, 30.3, 6.4, -81.5);
  { const p = B.ramp(38, -85.5, [1, 0], 24.4, 8, 6.4, .12, { base: 0, openAbove: 3.4, th: .7, e0: 3.4, e1: 4, rail: 'r', railTo: 20 }); P([46, -102, 6.4], [34, -94, 6.4], [34, -86, 6.4], ...p, [70, -85.5]); }
  P([70, -117], [46, -117], [27, -117]); P([27, -140], [27, -117], [27, -97], [27, -85], [27, -70]); P([27, -85], [34, -85.5]); hide(34.2, -86, W, 'Under the roof ramp'); hide(27, -128, S, 'Stonecutters Alley'); K.fireEscape(46, -120, 0, 16); K.wallLamp(30, 3.8, -102, -1, 0); K.wallLamp(50, 3.6, -120, 0, 1); K.wallLamp(24, 3.6, -88, 1, 0);

  // ================= D1: bus depot under the landing roof ===============================================
  K.bld(80, -134 + 1.5, 130, -124, 13, 'stucco', { shops: 'n' });
  K.bld(80, -112, 130, -80, 9, 'factory', { shops: '', gh: 7.6, clearRoof: 1, groundL: L.wallBlank, noParapet: false, gaps: [['s', 112, 130], ['w', -108, -92], ['n', 118, 130]],
    cav: [{ r: [80, -100, 82, -90] }, { r: [128, -100, 130, -90] }, { r: [90, -82, 98, -80] }, { r: [82, -110, 128, -82], lampK: 1.2 }] });
  for (const x of [88.5, 100, 113]) for (const z of [-103.2, -87]) { const env = null; B.box(x - .35, .1, z - .35, x + .35, 7.6, z + .35, { L: L.concrete, t: 0x9d988c, env, sky: .3, lamp: .5, skip: 'tb', top: false }); }
  B.env = { step: 9, at: () => [.35, 1] }; K.bus(99.5, -106.3, E, 0xb9ae88, .12); K.bus(122, -106.3, E, 0x8f9d92, .12); K.bus(122, -85.2, W, 0xb9ae88, .12); B.env = null;
  P([70, -95], [80, -95], [94, -95], [105, -95], [130, -95], [140, -95]); P([94, -95], [94, -80], [94, -70]); P([110.5, -95], [110.5, -106]); P([105, -95], [105, -85.5]); hide(110.5, -107, S, 'Bus depot, between buses'); hide(107, -85.2, W, 'Bus depot corner');
  B.box(118, 8.3, -122, 130, 9, -112, { L: L.concrete, t: 0xb4afa4, f: { t: { L: L.gravel } } }); B.jersey(118, 9, -121.7, 130, 9, -121.7); B.jersey(129.7, 9, -121.5, 129.7, 9, -112); for (const [x, z] of [[129, -121.6], [118.4, -121.6]]) B.box(x, .1, z, x + .6, 8.3, z + .6, { L: L.concrete, t: 0xb4afa4, top: false });
  { const p = B.ramp(118, -117.9, [-1, 0], 38, 7.6, 9, .12, { base: 0, openAbove: 3.6, th: .7, e0: 4, e1: 4, rail: 1, railTo: 32 }); P([105, -96, 9], [124, -104, 9], [124, -114, 9], [120, -117.9, 9], ...p, [70, -117.9]); }
  hide(123, -117, W, 'Depot loading nook'); P([140, -117], [123, -117]);
  K.kicker(98, -100, [-1, 0], 18, 9, 1.7, 9); // launch west toward C1

  // ================= A1: construction site ==============================================================
  B.quad([-133.5, .02, -76.5], [-76.5, .02, -76.5], [-76.5, .02, -133.5], [-133.5, .02, -133.5], L.dirt, [0, 0, 9.5, 9.5], { t: 0xcfc6b8 });
  { const hb = { L: L.hoard, t: 0xb9b7a8 }, H = 2.4; const seg = (x0, z0, x1, z1) => K.wall(x0, z0, x1, z1, H, 'wood', 9, (a, b, c, d) => B.box(a, 0, b, c, H, d, { ...hb }), 0xb9b7a8);
    seg(-134, -134, -116, -133.8); seg(-108, -134, -76, -133.8); seg(-134, -76.2, -110.6, -76); seg(-92, -76.2, -76, -76); seg(-134, -133.8, -133.8, -76.2); seg(-76.2, -133.8, -76, -118); seg(-76.2, -92, -76, -76.2);
    const conc = { L: L.concrete, t: 0xb7b2a6 }, x0 = -124, x1 = -81, z0 = -125, z1 = -101; // half-built frame, two decks
    for (const y of [4.2, 8.2]) for (const r of decompose([x0, z0, x1, z1], y > 5 ? [[-109, -125, -84, -117]] : [])) B.box(r[0], y - .4, r[1], r[2], y, r[3], { ...conc, skip: '' });
    for (const x of [-123.5, -111, -96, -81.5]) for (const z of [-124.5, -113, -101.5]) {
      B.box(x - .35, 0, z - .35, x + .35, 3.8, z + .35, { ...conc, top: false }); if (z > -116 || x < -120 || x > -83) B.box(x - .35, 4.2, z - .35, x + .35, 7.8, z + .35, { ...conc, top: false });
      if (z > -102) for (const [a, b] of [[-.2, -.2], [.2, .2], [.2, -.2], [-.2, .2]]) B.beam([x + a, 8.2, z + b], [x + a * 1.3, 9.2 + a, z + b], .05, .05, { L: L.rust, t: 0x8a6a54 }); }
    P([-112, -140], [-112, -130], [-128.5, -130], [-128.5, -83.6], [-122.4, -83.6], [-116, -84.6], [-116, -90]); P([-96, -90], [-96, -76], [-96, -70]); P([-106, -70], [-106, -78]); P([-116, -90], [-116, -107], [-89, -107], [-89, -90], [-96, -90]); P([-89, -107], [-76, -107], [-70, -107]);
    P(...B.ramp(-106, -78, [0, -1], 23, 7.6, 0, 4.2, { base: -.1, L: L.dirt, sL: L.dirt, t: 0xc4baa8, sT: 0xaba08e, e0: 4, e1: 3 }), [-106, -108, 4.2], [-90, -109, 4.2], [-82.6, -114, 4.2], [-83.2, -120.6, 4.2], [-84, -121, 4.2]);
    P(...B.ramp(-84, -121, [-1, 0], 25, 7.6, 4.2, 8.2, { th: .5, L: L.wood, t: 0xb0a48e, sL: L.wood, sT: 0x8f7c62, e0: 3.5, e1: 3.5 }), [-116, -120, 8.2], [-118, -109, 8.2], [-104, -108, 8.2], [-92, -107, 8.2]);
    K.kicker(-90.5, -107, [1, 0], 9.3, 9, 1.5, 8.2);
    for (const [a, b, c, d] of [[-124, -125, -84, -125], [-124, -125, -124, -101], [-124, -101, -102.2, -101], [-96.4, -101, -84, -101]]) for (const h of [.5, 1]) B.beam([a, 8.2 + h, b], [c, 8.2 + h, d], .06, .06, { L: L.metal, t: 0xc9a13c }); // edge rail
    B.colBox(-124, 8.2, -125.05, -84, 9.25, -124.95, false); B.colBox(-124.05, 8.2, -125, -123.95, 9.25, -101, false); B.colBox(-124, 8.2, -101.05, -102.2, 9.25, -100.95, false); B.colBox(-96.4, 8.2, -101.05, -84, 9.25, -100.95, false);
    // box culvert sections: a tight drive-through
    for (let i = 0; i < 3; i++) { const z = -97 + i * 3.6, x = -122.4, c = { L: L.concrete, t: 0xc2bdb1, sky: .5, skip: '' }; B.box(x - 1.9, 0, z, x - 1.6, 3, z + 3.4, { ...c, f: { w: { sky: 1 } } }); B.box(x + 1.6, 0, z, x + 1.9, 3, z + 3.4, { ...c, f: { e: { sky: 1 } } }); B.box(x - 1.9, 3, z, x + 1.9, 3.3, z + 3.4, { ...c, f: { t: { sky: 1 }, e: { sky: 1 }, w: { sky: 1 } } }); }
    P([-122.4, -83.6], [-122.4, -92], [-122.4, -99.2], [-116, -99.2]); hide(-122.4, -91.6, N, 'Culvert sections'); hide(-119, -118.5, E, 'Under the concrete frame'); P([-116, -107], [-119, -115]);
    // tower crane
    const y = 0xc9a13c, cx = -80.5, cz = -96, m = { L: L.metal, t: y, solid: false, skip: '' }; B.box(cx - 2, 0, cz - 2, cx + 2, .9, cz + 2, { L: L.concrete, t: 0xa9a498 }); B.colBox(cx - .9, .9, cz - .9, cx + .9, 40, cz + .9);
    for (const a of [-.8, .8]) for (const b of [-.8, .8]) B.beam([cx + a, .9, cz + b], [cx + a, 40, cz + b], .16, .16, m); for (let h = .9, k = 0; h < 39; h += 2.4, k++) for (const s of [-1, 1]) { B.beam([cx - .8 * s, h, cz + .8 * s], [cx + .8 * s, h + 2.4, cz + .8 * s], .08, .08, { ...m, lvl: k > 5 ? 1 : 0 }); B.beam([cx + .8 * s, h, cz - .8 * s], [cx + .8 * s, h + 2.4, cz + .8 * s], .08, .08, { ...m, lvl: k > 5 ? 1 : 0 }); }
    const jib = (s, l0) => { for (const [dz, h] of [[-.7, 40], [.7, 40], [0, 41.4]]) B.beam([cx, h, cz + dz], [cx + s * l0, h, cz + dz], .14, .14, m); for (let i = 0; i < l0 / 2.5; i++) { const a = cx + s * i * 2.5; B.beam([a, 40, cz - .7], [a + s * 1.25, 41.4, cz], .07, .07, m); B.beam([a + s * 1.25, 41.4, cz], [a + s * 2.5, 40, cz + .7], .07, .07, m); } }; jib(-1, 38); jib(1, 13);
    B.beam([cx, 40, cz], [cx, 47, cz], .5, .5, m); B.beam([cx, 47, cz], [cx - 26, 41.4, cz], .06, .06, m); B.beam([cx, 47, cz], [cx + 12, 41.4, cz], .06, .06, m); B.box(cx + 9, 38, cz - 1, cx + 13, 40, cz + 1, { L: L.concrete, t: 0x9f9a90, solid: false, skip: '' }); B.box(cx - 2.6, 37.8, cz + .9, cx - .6, 39.9, cz + 2.4, { L: L.glassA, solid: false, skip: '' }); B.beam([cx - 24, 40, cz], [cx - 24, 17, cz], .05, .05, m); B.box(cx - 25.6, 16.2, cz - .4, cx - 22.4, 17, cz + .4, { L: L.rust, solid: false, skip: '' });
    B.box(-90, 0, -87, -78, 2.7, -84.4, { L: L.corr, t: 0xa8b0a8 }); B.box(-90, 2.7, -87, -78, 5.4, -84.4, { L: L.corr, t: 0xc2b89a }); for (const h of [.9, 3.6]) for (const a of [-88, -84.5, -81]) B.box(a, h, -84.42, a + 1.4, h + 1, -84.36, { L: L.glassA, solid: false, f: { s: { uv: [0, .35, .5, .95] } } }); // site cabins
    for (const [x, z, s] of [[-118, -78.9, 2.6], [-79, -129.5, 2.6]]) B.wedge([[x - s * .3, 1.7, z + s * .3], [x + s * .3, 1.7, z + s * .3], [x + s * .3, 1.7, z - s * .3], [x - s * .3, 1.7, z - s * .3]], 1.68, { L: L.dirt, t: 0xbdb2a0, vis: false, solid: false }), B.terrain(x - s, z - s, x + s, z + s, s / 3, (a, b) => { const d = Math.hypot(a - x, b - z) / s; return d < 1 ? 1.9 * (1 - d * d) ** 1.5 + .02 : .01; }, { L: L.dirt, t: 0xbdb2a0 });
  }

  // ================= A2: market square ==================================================================
  K.bld(-132, -64 + 1.6, -78, -51, 13, 'stone', { shops: 'ns', cav: [{ r: [-108, -62.4, -101, -51] }] }); K.bld(-132, -44, -119, -28, 10.6, 'stucco', { shops: 'e', noParapet: 1, clearRoof: 1, cav: [{ r: [-128, -39, -119, -33] }] }); K.gable(-132, -44, -119, -28, 10.6, 3.4, 'z');
  K.bld(-132, -22, -119, -9, 10.6, 'brick', { shops: 'es' }); K.bld(-87, -46, -78, -27, 14, 'stucco', { shops: 'wes', noParapet: 1, clearRoof: 1 }); K.gable(-87, -46, -78, -27, 14, 3.2, 'z');
  B.quad([-118.4, .152, -7.8], [-88, .152, -7.8], [-88, .152, -50.5], [-118.4, .152, -50.5], L.cobble, [0, 0, 13.8, 19.4], { t: 0xcac3b6 });
  { const x = -102, z = -21; B.cyl(x, .1, z, 3.2, .6, 20, { L: L.concrete, t: 0xc9c0ac }); B.cyl(x, .7, z, 2.8, .02, 20, { L: L.glassA, t: 0x9aa, solid: false, capL: L.glassA }); B.cyl(x, .7, z, .5, 1.6, 10, { L: L.concrete, t: 0xc9c0ac, r1: .35 }); B.cyl(x, 2.3, z, .3, .3, 14, { L: L.concrete, t: 0xc9c0ac, r1: 1.2 }); B.cyl(x, 2.6, z, .22, 1, 8, { L: L.concrete, t: 0xc9c0ac, r1: .1, solid: false }); } // fountain
  P([-104.5, -70], [-104.5, -57], [-104.5, -47.5], [-104.5, -36], [-109, -21], [-104.5, -11], [-104.5, 0]); P([-140, -47.5], [-126, -47.5], [-104.5, -47.5], [-90, -47.5], [-70, -47.5]); P([-104.5, -36], [-121, -36], [-125, -36]); P([-104.5, -36], [-94, -30], [-94, -21], [-94, -11], [-104.5, -11]); P([-94, -21], [-82, -20], [-70, -20]); P([-140, -25], [-126, -25], [-109, -25]);
  hide(-124, -36, E, 'Market garage'); hide(-104.5, -57, S, 'Market archway'); hide(-128, -25, E, 'Cooper Passage');
  for (const [x, z] of [[-117.2, -10.6], [-115, -44], [-90, -13]]) K.tree(x, z, 1.1); K.stringLights([-119, 5.4, -42], [-87, 5.8, -44], 1); K.stringLights([-119, 5.4, -30], [-87, 5.8, -30], 1); K.stringLights([-119, 5.4, -14], [-87, 5.8, -30], 1.1); K.wallLamp(-119, 3.7, -40.5, 1, 0); K.wallLamp(-119, 3.7, -31.5, 1, 0); K.wallLamp(-87, 3.8, -36, -1, 0);

  // ================= B2 + C2: downtown ==================================================================
  K.bld(-62, -62, -46, -36, 27, 'stone', { shops: 'nw' }); K.bld(-62, -30, -46, -9, 20, 'brick', { shops: 'ws', cav: [{ r: [-56, -22, -46, -16] }] }); K.bld(-40, -62, -14, -46, 34, 'ribbon', { shops: 'ne' });
  K.bld(-40, -40, -14, -9, 24, 'glass', { shops: 'es', clearRoof: 1, noParapet: 1, nofall: 1 }); K.bld(-37, -37, -17, -12, 58, 'glass', { y: 24, gh: 24, clearRoof: 1 }); B.box(-34, 58, -34, -20, 61, -15, { L: L.corr, t: 0x8c9296 }); B.box(-27.2, 61, -24.2, -26.8, 74, -23.8, { L: L.metal, t: 0x6d7275, solid: false });
  P([-43, -70], [-43, -43], [-43, -33], [-43, -19], [-43, 0]); P([-70, -33], [-43, -33]); P([-43, -43], [-27, -43], [-8.3, -43]); P([-43, -19], [-50, -19]);
  hide(-52, -19, E, 'Loading bay'); hide(-55, -33, E, 'Bank Lane'); hide(-22, -43, W, 'Tower service lane'); for (const [x, z, a, b] of [[-46, -50, 1, 0], [-40, -30, -1, 0], [-54, -36, 0, 1], [-30, -46, 0, 1], [-46, -12, 1, 0]]) K.wallLamp(x, 3.7, z, a, b); K.fireEscape(-46, -26, PI / 2, 20);
  K.bld(36, -62, 62, -34, 66, 'glass', { shops: '', clearRoof: 1, gh: 6, cav: [{ r: [36, -62, 62, -57.5] }, { r: [36, -38.5, 62, -34] }, { r: [36, -57.5, 43, -38.5], lampK: 1.4 }, { r: [55, -57.5, 62, -38.5], lampK: 1.4 }] });
  for (const x of [36.6, 44.8, 53, 61.4]) for (const z of [-61.4, -34.6]) B.cyl(x, .1, z, .5, 5.9, 12, { L: L.concrete, t: 0xc9c4b8, noCap: 1 }); for (const x of [36.6, 61.4]) for (const z of [-52.5, -43.5]) B.cyl(x, .1, z, .5, 5.9, 12, { L: L.concrete, t: 0xc9c4b8, noCap: 1 });
  B.box(40, 66, -58, 58, 70, -38, { L: L.corr, t: 0x8c9296 }); K.bld(14, -62, 30, -40, 30, 'stone', { shops: 'nws' });
  K.bld(50, -28, 62, -10, 6, 'ribbon', { shops: 'nws', clearRoof: 1, gh: 6 });
  P([33, -70], [33, -48], [33, -36], [33, -20], [33, 0]); P([33, -36], [8.3, -36]); P([33, -31], [57.2, -31], [70, -31]); P([57.2, -31], [57.2, -40], [58.5, -48], [58.5, -59.6], [40, -59.6], [33, -59.6]); P([33, -48], [39.6, -48]);
  hide(39.8, -48, E, 'Tower undercroft'); hide(58.5, -48, N, 'Tower colonnade'); hide(33, -52, S, 'Exchange Lane'); for (const [x, z, a, b] of [[30, -56, 1, 0], [30, -44, 1, 0]]) K.wallLamp(x, 3.8, z, a, b);
  for (const [x, z] of [[18, -30], [18, -20], [18, -11], [45, -9.5]]) K.tree(x, z, 1.05); for (const [x0, z0, x1, z1] of [[21, -26, 28, -24], [21, -16, 28, -14]]) { B.box(x0, .1, z0, x1, .75, z1, { L: L.concrete, t: 0xcac3b4 }); B.box(x0 + .25, .75, z0 + .25, x1 - .25, .95, z1 - .25, { L: L.grass, solid: false }); }
  { const m = { L: L.rust, t: 0x9a9088, solid: 1, skip: '', ends: 1 }; B.cyl(42, .1, -20, 2.4, .5, 20, { L: L.concrete, t: 0xb9b2a4 }); B.beam([40.6, .5, -20], [43.6, 5.6, -19], .7, .7, m); B.beam([43.4, .5, -20.6], [41, 4.4, -19.6], .6, .6, m); B.beam([40.4, 3.6, -20.4], [44, 3.9, -19.2], .5, .5, m); } // plaza sculpture

  // ================= D2: multi-storey car park ==========================================================
  for (const [a, b, c, d] of [[76, -64, 134, -59.2], [76, -12.8, 134, -7], [76, -58.8, 79.2, -13.2], [130.8, -58.8, 134, -13.2]]) B.pad(a, b, c, d, { r: 1.2 });
  {
    const X0 = 80, X1 = 130, Z0 = -58, Z1 = -14, F = [0, 3.8, 7.6, 11.4], th = .35, cc = { L: L.concrete, t: 0xc1bbae }, S1 = [91, -44, 119, -36], S2 = [91, -36, 119, -28];
    const mkEnv = y => { const ls = []; for (const x of [85, 98, 112, 125]) for (const z of [-51, -21]) ls.push([x, y + 3.2, z, 13, 2.2]); for (const x of [85, 125]) ls.push([x, y + 3.2, -36, 12, 2]); return new LampEnv(ls, (x, yy, z) => .2 + .6 * Math.exp(-Math.min(x - X0, X1 - x, z - Z0, Z1 - z) / 5), 3.4); };
    const envs = [0, 1, 2].map(i => mkEnv(F[i])); B.quad([X0, .015, Z1], [X1, .015, Z1], [X1, .015, -28], [X0, .015, -28], L.floor, [0, 0, 8.3, 2.8], { t: 0xa39f96, env: envs[0] }); B.quad([X0, .015, -36], [X1, .015, -36], [X1, .015, Z0], [X0, .015, Z0], L.floor, [0, 0, 8.3, 4.4], { t: 0xa39f96, env: envs[0] }); for (const [a, b] of [[X0, 91], [119, X1]]) B.quad([a, .015, -28], [b, .015, -28], [b, .015, -36], [a, .015, -36], L.floor, [0, 0, 1.8, 1.3], { t: 0xa39f96, env: envs[0] });
    for (let i = 1; i <= 3; i++) { const y = F[i], hole = i === 2 ? S2 : S1; for (const r of decompose([X0, Z0, X1, Z1], [hole])) B.box(r[0], y - th, r[1], r[2], y, r[3], { ...cc, skip: '', f: { b: { env: envs[i - 1], t: 0xb9b4a8 }, t: { L: L.floor, t: 0xa39f96, env: i < 3 ? envs[i] : null } } }); data.floors.push([X0, Z0, X1, Z1, y]);
      const e = i < 3 ? envs[i] : null, q = { L: L.concrete, t: 0xd0c9b9, env: e }; B.box(91, y, hole[1] - .25, 119, y + .95, hole[1], { ...q }); B.box(91, y, hole[3], 119, y + .95, hole[3] + .25, { ...q }); if (i === 2) B.box(119, y, hole[1] - .25, 119.25, y + .95, hole[3] + .25, { ...q }); else B.box(90.75, y, hole[1] - .25, 91, y + .95, hole[3] + .25, { ...q });
      // outer parapets with a shadow gap and accent band
      const gapN = i === 3 ? [[X0, 119.6], [129.6, X1]] : [[X0, X1]], w = { L: L.concrete, t: 0xd6cfbd };
      for (const [a, b] of gapN) B.box(a, y - .6, Z0 - .3, b, y + 1, Z0, { ...w, skip: '' }); B.box(X0, y - .6, Z1, X1, y + 1, Z1 + .3, { ...w, skip: '' }); B.box(X0 - .3, y - .6, Z0 - .3, X0, y + 1, Z1 + .3, { ...w, skip: '' }); B.box(X1, y - .6, Z0 - .3, X1 + .3, y + 1, Z1 + .3, { ...w, skip: '' });
      if (i === 3) B.box(119.6, y - .6, Z0 - .3, 129.6, y - .001, Z0, { ...w, skip: '' });
      for (const x of [84.5, 97.5, 112, 125]) for (const z of [-51, -21]) K.lampBox(x, y - th - .02, z, .3, 1.6, 1.4); for (const x of [84.5, 125]) K.lampBox(x, y - th - .02, -36, 1.6, .3, 1.4);
    }
    B.box(91, 0, -36.12, 119, .95, -36, { L: L.concrete, t: 0xd0c9b9, env: envs[0] }); B.box(91, 0, -28, 119, .95, -27.75, { L: L.concrete, t: 0xd0c9b9, env: envs[0] }); B.box(90.75, 0, -36, 91, .95, -27.75, { L: L.concrete, t: 0xd0c9b9, env: envs[0] });
    for (const x of [80.6, 90.3, 105, 119.7, 129.4]) for (const z of [-57.4, -44.6, -27.3, -14.6]) for (let i = 0; i < 3; i++) B.box(x - .28, F[i], z - .28, x + .28, F[i + 1] - th, z + .28, { L: L.concrete, t: 0xc6c0b2, env: envs[i], skip: 'tb', top: false });
    for (let k = 0; k < 24; k++) { const x = X0 + 1 + k * 2.08; for (const z of [Z0 - .42, Z1 + .3]) if (!(z < -40 && x > 118)) B.box(x, 3.1, z, x + .12, 12.2, z + .12, { L: L.metal, t: 0x8a8f8c, solid: false, skip: 'b', lvl: 1 }); } // screen fins
    const o = { th: .35, L: L.floor, sL: L.concrete, t: 0xa8a49a, e0: 4, e1: 4 };
    const p1 = B.ramp(91, -40, [1, 0], 28, 8, 0, F[1], { ...o, base: 0, openAbove: 2.7, env: envs[0] }), p2 = B.ramp(119, -32, [-1, 0], 28, 8, F[1], F[2], { ...o, base: F[1] - .02, openAbove: F[1] + 2.7, env: envs[1] }), p3 = B.ramp(91, -40, [1, 0], 28, 8, F[2], F[3], { ...o, base: F[2] - .02, openAbove: F[2] + 2.7, env: envs[2] }), p0 = B.ramp(119, -32, [-1, 0], 28, 8, 0, U, { base: UB, L: L.floor, t: 0xa8a49a, env: envAt, e0: 5, e1: 5 });
    P([85.5, -40, 0], ...p1, [124.5, -40, F[1]], [124.5, -32, F[1]], ...p2, [85.5, -32, F[2]], [85.5, -40, F[2]], ...p3, [124.5, -40, F[3]], [124.5, -46, F[3]]); P([124.5, -32, 0], ...p0);
    for (let i = 0; i < 4; i++) { const y = F[i]; P([85.5, -51, y], [98, -51, y], [111.5, -51, y], ...(i < 3 ? [[124.5, -51, y]] : [[122, -44, y]]), [124.5, -40, y], [124.5, -32, y], [124.5, -21, y], [98, -21, y], [85.5, -21, y], [85.5, -32, y], [85.5, -40, y], [85.5, -51, y]);
      const e = i < 3 ? envs[i] : null; for (let k = 0; k < 13; k++) { const x = 82 + k * 2.75; if (x > 118) continue; for (const [a, b] of [[Z0 + .3, Z0 + 4.6], [Z1 - 4.6, Z1 - .3]]) if (!(i === 0 && ((k < 4) || k > 11))) K.line(x, a, x, b, .1, y + (i ? 0 : .015), K.WH, y + (i ? 0 : .015), e); } }
    for (const [a, b, c, d] of [[X0, Z0, 81, -57], [90, Z0, X1 - 14, Z0 + .3], [90, Z1 - .3, X1 - 14, Z1], [X0, -46, X0 + .3, -26], [X1 - .3, -46, X1, -26]]) B.box(a, 0, b, c, 1, d, { L: L.concrete, t: 0xcbc4b4 });
    P([70, -51], [85.5, -51]); P([70, -21], [85.5, -21]); P([124.5, -51], [140, -51]); P([124.5, -21], [140, -21]); P([124.5, -21], [123, 0]); P([85.5, -21], [85.5, 0]); P([85.5, -51], [85.5, -70]);
    hide(103.5, -55, S, 'Car park ground bay'); hide(100.8, -17, N, 'Car park level 1', F[1]); hide(108.9, -55, S, 'Car park level 2', F[2]); hide(84, -36, S, 'Car park level 1 corner', F[1]); hide(98, -17, N, 'Car park roof', F[3]);
    B.env = { step: 9, at: () => [.6, .3] }; K.van(95.3, -55.2, 0, 0xb8b4a8, F[1]); K.van(114.3, -17, PI, 0x8d9389, F[2]); K.van(95.2, -55.2, 0, 0xc9c4b6, 0); B.env = null;
    K.kicker(124.6, -49.5, [0, -1], 8.2, 9, 1.5, F[3]);
    B.box(130.3, 0, -40, 133.6, 15.4, -33, { L: L.concrete, t: 0xb9b2a2, f: { e: { L: L.glassA, fit: [3.5, 3.6] } } }); for (const [x, s] of [[133.62, 'e'], [130.28, 'w']]) if (s === 'e') { B.box(133.6, 12.4, -38, 133.8, 14.9, -35.5, { L: L.paint, t: 0xe0a934, solid: false, skip: 'w' }); for (const [a, b, c, d] of [[-37.5, -37, 12.8, 14.5], [-37, -36, 14.1, 14.5], [-37, -36, 13.4, 13.8], [-36.4, -36, 13.4, 14.5]]) B.box(133.8, c, -73.5 - b, 133.84, d, -73.5 - a, { L: L.paint, t: 0x2c2f33, solid: false, skip: 'w' }); }
  }

  // ================= A3 + B3: old town ==================================================================
  { const st = ['brick', 'stucco', 'brick', 'stucco'], b = (x0, z0, x1, z1, h, k, o = {}) => { const g = o.gable; K.bld(x0, z0, x1, z1, h, st[k], { ...o, clearRoof: g ? 1 : 0, noParapet: g ? 1 : 0, groundL: k % 2 ? L.plaster : L.brick }); if (g) K.gable(x0, z0, x1, z1, h, Math.min(4.2, Math.min(x1 - x0, z1 - z0) * .3), g, pick([0x8d8a88, 0xa07f6c, 0x7e8488])); };
    // A3
    b(-133, 8.2, -117.8, 24, 12.4, 0, { shops: 'nw' }); b(-133, 29.8, -117.8, 45, 10.6, 1, { shops: 'w', gable: 'z', cav: [{ r: [-127, 34, -117.8, 40] }] }); b(-133, 50.6, -117.8, 62.8, 12.8, 2, { shops: 'ws' });
    b(-112, 8.2, -97.8, 19, 11, 3, { shops: 'n', gable: 'x' }); b(-112, 41, -97.8, 62.8, 13.6, 0, { shops: 's', cav: [{ r: [-112, 49, -97.8, 54.8] }] });
    b(-92, 8.2, -77.2, 29.6, 13.2, 2, { shops: 'ne' }); b(-92, 35.4, -77.2, 47.6, 9.8, 3, { shops: 'e', gable: 'x' }); b(-92, 53.4, -77.2, 62.8, 11.6, 1, { shops: 'es', gable: 'x' });
    P([-114.9, 0], [-114.9, 27], [-114.9, 30], [-114.9, 37], [-114.9, 47.8], [-114.9, 51.9], [-114.9, 70]); P([-94.9, 0], [-94.9, 24], [-94.9, 32.5], [-94.9, 50.5], [-94.9, 51.9], [-94.9, 70]); P([-140, 27], [-114.9, 27]); P([-140, 47.8], [-114.9, 47.8]); P([-114.9, 51.9], [-94.9, 51.9]); P([-94.9, 32.5], [-70, 32.5]); P([-94.9, 50.5], [-70, 50.5]); P([-114.9, 30], [-105, 30], [-94.9, 30]); P([-114.9, 37], [-124, 37]);
    hide(-123.6, 37, E, 'Old town workshop'); hide(-105, 51.9, E, 'Weavers Arch'); hide(-109, 36.6, N, 'Tannery Court'); hide(-124, 27, E, 'Lantern Alley'); hide(-84, 50.5, W, 'Mill Lane'); P([-105, 30], [-109, 34]);
    // B3
    b(-63, 8.2, -49, 20, 11.4, 1, { shops: 'nw', gable: 'z' }); b(-63, 25.8, -49, 44, 13, 0, { shops: 'w', cav: [{ r: [-58, 32, -49, 38] }] }); b(-63, 49.8, -49, 62.8, 10.8, 3, { shops: 'ws', gable: 'x' });
    b(-43.2, 8.2, -29.8, 27.6, 12.6, 2, { shops: 'n' }); b(-43.2, 46, -29.8, 62.8, 11.8, 1, { shops: 's', gable: 'z', cav: [{ r: [-39.5, 46, -33.5, 57] }] }); b(-24, 8.2, -13, 34, 13.4, 3, { shops: 'ne', gable: 'z' }); b(-24, 39.8, -13, 62.8, 12.2, 0, { shops: 'es' });
    P([-46.1, 0], [-46.1, 23], [-46.1, 35], [-46.1, 47], [-46.1, 70]); P([-26.9, 0], [-26.9, 33], [-26.9, 37], [-26.9, 70]); P([-70, 23], [-46.1, 23]); P([-70, 47], [-46.1, 47]); P([-26.9, 37], [-8.3, 37]); P([-46.1, 35], [-36.5, 36], [-26.9, 37]); P([-46.1, 35], [-53, 35]); P([-36.5, 36], [-36.5, 50]);
    hide(-54, 35, E, 'Coopers garage'); hide(-36.5, 52.6, N, 'Court coach house'); hide(-56, 23, E, 'Candle Alley'); hide(-33, 30.4, W, 'Brewers Court'); P([-36.5, 36], [-35, 30.6]); hide(-26.9, 55, N, 'Ropewalk');
    for (const [x0, z0, x1, z1] of [[-117.8, 14, -112, 19], [-97.8, 56, -92, 61], [-49, 12, -43.2, 17], [-29.8, 50, -24, 56]]) { for (const e of [x0, x1]) data.brk.loose.push({ x: e, z: (z0 + z1) / 2, bay: 0, keep: 1, rec: [] }); B.box(x0, 4.6, z0, x1, 8, z1, { L: L.winBrick, t: 0xa57c62, fit: [3, 3.4], skip: 'ew', f: { t: { L: L.slate, fit: null }, b: { L: L.wood, t: 0x8a745c, sky: .45, fit: null } } }); B.box(x0, 4.35, z0 - .1, x1, 4.6, z0 + .25, { L: L.concrete, t: 0xcdc2ae, solid: false, skip: '' }); B.box(x0, 4.35, z1 - .25, x1, 4.6, z1 + .1, { L: L.concrete, t: 0xcdc2ae, solid: false, skip: '' }); } // bridge rooms over the alleys
    for (const [x, z, a, c] of [[-117.8, 22, 1, 0], [-112, 45, -1, 0], [-117.8, 56, 1, 0], [-97.8, 14, 1, 0], [-92, 40, -1, 0], [-126, 24, 0, 1], [-126, 50.6, 0, -1], [-86, 35.4, 0, -1], [-86, 47.6, 0, 1], [-105, 19, 0, 1], [-49, 28.5, 1, 0], [-43.2, 55, -1, 0], [-29.8, 14, 1, 0], [-24, 44, -1, 0], [-56, 20, 0, 1], [-56, 49.8, 0, -1], [-36.5, 27.6, 0, 1], [-18, 34, 0, 1], [-43, 46, 0, -1]]) K.wallLamp(x, 3.5, z, a, c, 7, 1);
    for (const [x, z, y, h] of [[-117.8, 11, PI / 2, 12], [-97.8, 45.5, PI / 2, 13], [-92, 19, -PI / 2, 13], [-49, 41, PI / 2, 13], [-29.8, 22, PI / 2, 12], [-24, 58, -PI / 2, 12]]) K.fireEscape(x, z, y, h); for (const [x, z, h] of [[-117.7, 29.9, 10], [-112, 41, 13], [-97.7, 62.6, 13], [-91.9, 29.5, 13], [-49, 25.9, 13], [-43.2, 27.5, 12], [-24, 39.9, 12]]) K.drain(x, z, h);
    for (const [x, y, z, a, c] of [[-112, 6.4, 15, -1, 0], [-92, 6.6, 26, -1, 0], [-92, 9.8, 12, -1, 0], [-49, 6.4, 40, 1, 0], [-24, 6.6, 46, -1, 0], [-24, 6.6, 20, -1, 0]]) K.wallAC(x, y, z, a, c);
    K.stringLights([-112, 5, 24], [-97.8, 5.2, 36]); K.stringLights([-112, 5, 36], [-97.8, 5.2, 24]); K.stringLights([-43.2, 5, 30], [-29.8, 5.2, 44]); K.stringLights([-43.2, 5, 43], [-29.8, 5.2, 31]); K.tree(-101.4, 37.6, .8); K.tree(-40, 42.6, .75);
  }

  // ================= C3: hill park with a road tunnel ===================================================
  {
    const cx = 38, cz = 35.5, H = 6.7, ez = (d, run, e) => { const m = 1 / (run - e); d = Math.max(0, Math.min(run, d)); const v = d < e ? m * d * d / (2 * e) : d > run - e ? 1 - m * (run - d) ** 2 / (2 * e) : m * (d - e / 2); return 1 - v; };
    const hf = (x, z) => H * ez(Math.abs(x - cx) - 2, 22.5, 6) * ez(Math.abs(z - cz) - 6, 21.4, 6) + .0;
    const tr = (x, z) => Math.abs(z - cz) < 4 && Math.abs(x - cx) > 8, lay = (x, z) => L.grass;
    const HF = (x, z) => { const h = hf(x, z), ox = Math.min(x - 12, 64 - x), oz = Math.min(z - 7, 64 - z), o = Math.min(ox, oz); return o < .3 ? -.05 : Math.max(.12, h + .12) - (o < .7 ? .08 : 0); };
    B.terrain(12, 7.5, 64, 63.5, 2, HF, { L: L.grass, t: 0xd8d2b0, skip: tr }); data.hill = HF;
    // the trench edge row is finished with retaining walls that follow the slope
    for (const s of [-1, 1]) for (const [a, b] of [[12, 30], [46, 64]]) for (let x = a; x < b; x += 2) { const z = cz + s * 4, q = [z + (s > 0 ? -.35 : .35) * 1, z].sort((p, q) => p - q), y = v => HF(v, cz + s * 4.001) + .55; if (y(x) < .75 && y(x + 2) < .75) continue; B.wedge([[x, y(x), q[1]], [x + 2, y(x + 2), q[1]], [x + 2, y(x + 2), q[0]], [x, y(x), q[0]]], -.1, { L: L.concrete, t: 0xb7ae9c, skip: 'b' }); }
    const env = new LampEnv([[33, 4, cz, 9, 1.3], [43, 4, cz, 9, 1.3]], (x) => .12 + .75 * Math.exp(-(8 - Math.min(8, Math.abs(x - cx))) / 3), 2.5);
    for (const s of [-1, 1]) B.box(30, -.1, s < 0 ? cz - 4.6 : cz + 3.65, 46, 4.6, s < 0 ? cz - 3.65 : cz + 4.6, { L: L.tile, t: 0xd8d2c0, env, skip: 'tbew', top: false }); B.box(29.8, 4.4, cz - 4.6, 46.2, 5.1, cz + 4.6, { L: L.concrete, t: 0xb7ae9c, skip: 't', f: { b: { env } }, top: false });
    for (const x of [29.7, 45.9]) B.box(x, 4.4, cz - 4.6, x + .4, HF(30, cz) + .75, cz + 4.6, { L: L.concrete, t: 0xc6bca8, skip: '' }); K.lampBox(33, 4.4, cz, 1.8, .3); K.lampBox(43, 4.4, cz, 1.8, .3); K.lampBox(38, 4.4, cz, 1.8, .3);
    B.quad([12.3, .02, cz + 4], [30, .02, cz + 4], [30, .02, cz - 4], [12.3, .02, cz - 4], L.asphalt, [0, 0, 3, 1.3], { t: 0xc4c2c0 }); B.quad([46, .02, cz + 4], [63.7, .02, cz + 4], [63.7, .02, cz - 4], [46, .02, cz - 4], L.asphalt, [0, 0, 3, 1.3], { t: 0xc4c2c0 }); B.quad([30, .02, cz + 4], [46, .02, cz + 4], [46, .02, cz - 4], [30, .02, cz - 4], L.asphalt, [0, 0, 2.7, 1.3], { t: 0xb0aeac, env });
    K.dash(14, cz, 62, cz, .15, 2, 3, .015); P([8.3, 35.5], [24, 35.5], [38, 35.5], [52, 35.5], [70, 35.5]); hide(38, 34, E, 'Park hill tunnel');
    const pz = [[38, 0], [38, 9], [38, 13], [38, 17], [38, 21], [38, 25], [38, 29.5], [38, 35.5], [38, 41.5], [38, 46], [38, 50], [38, 54], [38, 58], [38, 62], [38, 70]]; P(...pz.map(([x, z]) => [x, z, z > 7 && z < 64 ? HF(x, z) : 0]));
    for (const [x, z, s] of [[16, 11, 1.2], [22, 14, 1], [16, 20, 1.1], [15, 29, 1], [16, 43, 1.1], [15.5, 53, 1.25], [22, 58, 1], [30, 60, 1.1], [47, 60, 1.2], [55, 57, 1], [60, 50, 1.15], [60, 43, 1], [61, 27, 1.1], [59, 18, 1.2], [53, 12, 1], [46, 10.5, 1.1], [29, 10.5, 1], [25, 22, .9], [51, 49, .9], [26, 50, .95], [50, 21, .95]]) K.tree(x, z, s, HF(x, z));
    P([24, 35.5], [24, 35.4]); P([8.3, 48.5], [19.5, 48.5, HF(19.5, 48.5)], [27, 55, HF(27, 55)], [38, 58, HF(38, 58)]); hide(18.8, 48.6, E, 'Park tree line', HF(18.8, 48.6));
    P([70, 14.5], [56, 15.5, HF(56, 15.5)], [47, 14.5, HF(47, 14.5)], [38, 13, HF(38, 13)]); hide(56.5, 23, S, 'Park thicket', HF(56.5, 23)); P([56, 15.5, HF(56, 15.5)], [56.5, 21.5, HF(56.5, 21.5)]);
  }

  // ================= D3 + D4: industrial yard ===========================================================
  {
    B.quad([76, .013, 134], [134, .013, 134], [134, .013, 116.2], [76, .013, 116.2], L.floor, [0, 0, 9.7, 3.6], { t: 0x9f9b92 }); B.quad([76, .013, 99.4], [134, .013, 99.4], [134, .013, 7], [76, .013, 7], L.floor, [0, 0, 9.7, 18.5], { t: 0x9f9b92 }); B.quad([122.3, .013, 116.2], [134, .013, 116.2], [134, .013, 99.4], [122.3, .013, 99.4], L.floor, [0, 0, 2, 2.8], { t: 0x9f9b92 }); B.quad([76, .013, 116.2], [122.3, .013, 116.2], [122.3, .013, 110.4], [76, .013, 110.4], L.floor, [0, 0, 7.7, 1], { t: 0x9f9b92 }); B.quad([76, .013, 110.4], [89.6, .013, 110.4], [89.6, .013, 99.4], [76, .013, 99.4], L.floor, [0, 0, 2.3, 1.8], { t: 0x9f9b92 });
    const wl = (x0, z0, x1, z1) => K.wall(x0, z0, x1, z1, 2.3, 'brick', 13, (a, b, c, d) => { B.box(a, 0, b, c, 2.3, d, { L: L.brick, t: 0x9d7560 }); B.box(a - .08, 2.3, b - .08, c + .08, 2.45, d + .08, { L: L.concrete, t: 0xb9ae9c, solid: false, skip: '' }); }, 0x9d7560);
    wl(76, 7, 100, 7.4); wl(110, 7, 134, 7.4); wl(76, 7.4, 76.4, 25); wl(76, 35, 76.4, 63); wl(76, 77, 76.4, 98); wl(76, 112, 76.4, 134); wl(133.6, 7.4, 134, 25); wl(133.6, 35, 134, 68); wl(133.6, 80, 134, 134); wl(76.4, 133.6, 98, 134); wl(108, 133.6, 133.6, 134);
    const G0 = 0; K.bld(82, 12, 130, 50, 10.4, 'factory', { shops: '', gh: 8.8, clearRoof: 1, groundL: L.wallBlank, cav: [{ r: [82, 26, 82.6, 34], top: 5 }, { r: [129.4, 26, 130, 34], top: 5 }, { r: [90, 49.4, 98, 50], top: 5 }, { r: [114, 49.4, 122, 50], top: 5 }, { r: [82.6, 12.6, 129.4, 49.4], lampK: 1.35 }] });
    for (let i = 0; i < 5; i++) { const x = 85 + i * 9; B.box(x, 10.4, 15, x + 4.5, 11.5, 47, { L: L.glassA, t: 0xffffff, f: { n: { L: L.metal }, s: { L: L.metal }, t: { fit: [2.2, 3.5] }, e: { fit: [3, 1.2] }, w: { fit: [3, 1.2] } } }); }
    const ie = B.cols && { sky: .3, lamp: .9 }; const rack = (x, z0, z1) => { for (let z = z0; z <= z1 + .1; z += (z1 - z0) / 3) for (const s of [-.7, .7]) B.box(x + s - .06, .1, z - .06, x + s + .06, 6.4, z + .06, { L: L.metal, t: 0x5a6f78, ...ie, solid: false }); for (const y of [.25, 2.4, 4.5]) { B.box(x - .8, y - .12, z0, x + .8, y, z1, { L: L.metal, t: 0x9a8a62, ...ie, solid: false, skip: '' }); for (let z = z0 + .8; z < z1 - .6; z += 1.7) if (R() < .8) { const h = rr(.8, 1.5), w = rr(.5, .7); B.box(x - w, y, z - .7, x + w, y + h, z + .7, { L: R() < .6 ? L.wood : L.plaster, t: pick([0xb0a896, 0x9d968a, 0x8d9489]), ...ie, solid: false, skip: 'b' }); } } B.colBox(x - .85, 0, z0, x + .85, 6.4, z1, false); };
    rack(88.5, 14, 24); rack(102, 14, 24); rack(108.5, 14, 24); rack(124.5, 14, 24); rack(103, 36, 47.5); rack(109, 36, 47.5); rack(126, 37, 47.5); B.env = { step: 9, at: () => [.3, .9] }; K.van(86, 41.5, N, 0xb7b3a6, .13); B.env = null;
    P([70, 30], [79, 30], [94, 30], [106, 30], [118, 30], [131.8, 30], [140, 30]); P([94, 30], [94, 44], [94, 53]); P([118, 30], [118, 44], [118, 53]); P([95.2, 30], [95.2, 18]); P([116.5, 30], [116.5, 18]); P([106, 30], [105.9, 41]); hide(95.2, 16.4, S, 'Warehouse racks west'); hide(116.5, 16.4, S, 'Warehouse racks east'); hide(106, 43, N, 'Warehouse aisle');
    P([105, 0], [105, 9.7]); P([79, 9.7], [105, 9.7], [131.8, 9.7]); P([79, 9.7], [79, 30], [79, 53], [79, 70], [79, 97]); P([131.8, 9.7], [131.8, 30], [131.8, 53], [128, 74], [128, 97], [128, 105]); P([79, 53], [94, 53], [118, 53], [131.8, 53]); P([128, 74], [140, 74]);
    // container maze and gantry
    const Cn = K.container; Cn(90, 0, 58.2, 'x'); Cn(90, 2.6, 58.2, 'x'); Cn(103.4, 0, 58.2, 'x'); Cn(90, 0, 65.4, 'x'); Cn(90, 5.2, 58.2, 'x'); Cn(88, 2.6, 65.4, 'x'); Cn(103.4, 0, 65.4, 'x'); for (const x of [87, 89.5]) Cn(x, 2.6 + 2.6 * 0, 61.8, 'z', undefined, 4.76); P([79, 61.8], [89, 61.8], [103, 61.8], [112.5, 61.8]); hide(88.6, 61.8, W, 'Covered container alley');
    Cn(121, 0, 58.2, 'x'); Cn(121, 2.6, 58.2, 'x'); Cn(121, 0, 66, 'x'); P([112.2, 53], [112.2, 61.8], [112.2, 74], [112.5, 86], [112.5, 91.5]); P([112.2, 61.8], [121, 62.1], [130.4, 62.1]); P([130.4, 62.1], [128, 74]); hide(121, 62.1, W, 'Between the stacks'); P([131.8, 53], [130.4, 62.1]);
    Cn(86.5, 0, 81.5, 'z'); Cn(86.5, 2.6, 81.5, 'z'); Cn(93.5, 0, 81.5, 'z'); Cn(100.2, 0, 81.5, 'z'); Cn(100.2, 2.6, 81.5, 'z'); Cn(107, 0, 81.5, 'z'); Cn(107, 2.6, 81.5, 'z'); Cn(107, 5.2, 81.5, 'z'); Cn(119.5, 0, 82, 'z'); Cn(119.5, 2.6, 82, 'z');
    P([79, 70], [90, 71.8], [96.8, 71.8], [103.6, 71.8], [112.5, 71.8]); P([79, 91.5], [90, 91.5], [96.8, 91.5], [103.6, 91.5], [112.5, 91.5]); P([90, 71.8], [90, 91.5]); P([96.8, 71.8], [96.8, 91.5]); P([103.6, 71.8], [103.6, 91.5]); hide(90, 83, N, 'Container row A'); hide(103.6, 80, S, 'Container row C'); P([128, 97], [122.9, 92], [112.5, 91.5]); P([122.9, 92], [122.8, 84]); hide(122.8, 82, N, 'Behind the crane stack'); P([128, 74], [128, 86], [128, 97]);
    const gy = { L: L.metal, t: 0xb9892f, skip: '' }; for (const x of [83, 125.4]) { for (const z of [75.5, 88.5]) B.box(x - .4, 0, z - .4, x + .4, 13, z + .4, { ...gy }); B.box(x - .5, .1, 75, x + .5, 1, 89, { ...gy, solid: true, top: false }); B.beam([x, 7, 75.5], [x, 12.6, 88.5], .25, .25, gy); } for (const z of [77.5, 86.5]) B.box(79, 13, z - .5, 129.4, 14.6, z + .5, { ...gy }); B.box(83 - .4, 12.4, 75.5, 83.4, 13, 88.5, { ...gy }); B.box(125, 12.4, 75.5, 125.8, 13, 88.5, { ...gy }); B.box(94, 14.6, 77, 99, 15.8, 87, { L: L.corr, t: 0x9a9c98 }); B.box(98, 11.2, 77.6, 100.4, 13, 80, { L: L.glassA, solid: false, skip: '' }); for (const [a, b] of [[95, 80], [95, 84], [98, 80], [98, 84]]) B.beam([a, 14, b], [a, 9, b], .05, .05, { L: L.metal, t: 0x333333 }); B.box(93.6, 8.6, 79.4, 99.4, 9, 84.6, { ...gy, solid: false });
    // works at the south end: garages, tanks, chimney
    K.bld(98.5, 119, 130, 132.4, 11, 'factory', { shops: '', gh: 5, t: 0x9a6f5a, clearRoof: 0, cav: [{ r: [102, 119, 108, 130] }, { r: [120, 119, 126, 130] }] }); hide(105, 126, N, 'Boiler house bay'); hide(123, 126, N, 'Works garage'); P([128, 105], [128, 115], [123, 115], [105, 115], [87, 115], [79, 115]); P([123, 115], [123, 123]); P([105, 115], [105, 123]); P([79, 97], [79, 105], [70, 105]); P([79, 105], [79, 115]); P([128, 105], [122, 105]);
    for (const [x, z, r, h] of [[82, 122, 3.2, 9], [90.5, 122, 3.6, 11]]) { B.cyl(x, 0, z, r, h, 20, { L: L.metal, t: 0xb8b2a2, capL: L.metal }); B.cyl(x, h, z, r, .8, 20, { L: L.metal, t: 0xa8a294, r1: .4, solid: false }); for (const y of [2.5, 5.5, 8.5]) if (y < h) B.cyl(x, y, z, r + .06, .16, 20, { L: L.metal, t: 0x7d7a70, solid: false, noCap: 1, lvl: 1 }); }
    B.cyl(94.5, 0, 129.2, 1.9, 32, 14, { L: L.brick, t: 0x9a6f5a, r1: 1.25 }); B.cyl(94.5, 31, 129.2, 1.5, 1.2, 14, { L: L.brick, t: 0x7c5a4a, r1: 1.6, solid: false }); K.kicker(94, 96.9, [1, 0], 9, 4.6, 1.8);
  }

  // ================= quays ==============================================================================
  for (const [a, b] of [[-134, -76], [-64, -12], [12, 64]]) { for (let x = a + 7; x < b - 4; x += 11) { if (Math.abs(x - (a + b) / 2) > 5) { K.tree(x, 78.4, rr(.9, 1.15)); K.tree(x, 131.6, rr(.9, 1.15)); } } const m = (a + b) / 2; P([m, 70], [m, 81]); P([m, 140], [m, 129]); if (a !== -64) P([m, 129], [m + (a < -100 ? 0 : 0), 124.5]); P([m, 81], [m, 85.5]); }
  P([-160, 124.5], [-160, 126.8], [-140, 126.8]);

  // ================= elevated highway ===================================================================
  {
    const Y = 7.5, hx = -174, hz = -174, dk = { L: L.concrete, t: 0xbdb7aa, f: { t: { L: L.asphalt, t: 0xb8b6b4 } }, skip: '' }, pr = { L: L.concrete, t: 0xcfc8b8, skip: 'b' };
    const wallY = Y + .55, glass = (x0, z0, x1, z1) => { const v = Math.abs(x1 - x0) < .5, n = Math.round((v ? z1 - z0 : x1 - x0) / 4); for (let i = 0; i < n; i++) { const a = i / n, b = (i + 1) / n, X = v ? x0 : x0 + (x1 - x0) * a, Z = v ? z0 + (z1 - z0) * a : z0, X1 = v ? x1 : x0 + (x1 - x0) * b, Z1 = v ? z0 + (z1 - z0) * b : z1; B.box(X, wallY, Z, v ? X1 : X + .14, Y + 3.4, v ? Z + .14 : Z1, { L: L.metal, t: 0x565c5e, solid: false, skip: 'b' }); data.glass.push([v ? (X + X1) / 2 : X, v ? Z : (Z + Z1) / 2, v ? (X + X1) / 2 : X1, v ? Z1 : (Z + Z1) / 2, wallY, Y + 3.3]); } B.colBox(x0, wallY, z0, x1, Y + 3.4, z1); };
    const pillar = (x, z, along) => { const a = along === 'z'; B.box(x - (a ? 1.5 : 1), 0, z - (a ? 1 : 1.5), x + (a ? 1.5 : 1), Y - 1.9, z + (a ? 1 : 1.5), { L: L.concrete, t: 0xb1ab9e, skip: 'tb', top: false }); const c = [[-5.6, -1.6], [5.6, 1.6]]; B.box(x - (a ? 5.6 : 1.2), Y - 1.9, z - (a ? 1.2 : 5.6), x + (a ? 5.6 : 1.2), Y - 1.05, z + (a ? 1.2 : 5.6), { L: L.concrete, t: 0xb1ab9e, skip: 't', top: false }); };
    // west run: ramp up from the end of the cross street, then north
    P([-174, 70], ...B.ramp(hx, 64, [0, -1], 46, 14, 0, Y, { base: -.05, openAbove: 3.4, th: 1.05, rail: 1, railFrom: 8, e0: 6, e1: 6 }), [hx, -20, Y], [hx, -60, Y], [hx, -108, Y], [hx, -146, Y]);
    B.box(hx - 7, Y - 1.05, -146, hx + 7, Y, 18, { ...dk }); B.jersey(hx - 6.8, Y, -146, hx - 6.8, Y, 18); glass(hx - 6.9, -146, hx - 6.7, 18); for (const [a, b] of [[-146, -120], [-98, 18]]) B.jersey(hx + 6.7, Y, a, hx + 6.7, Y, b);
    // corner
    const n = 9, c0 = [-146, -146], ro = 35, ri = 21, pt = (r, i) => { const a = i / n * Math.PI / 2; return [c0[0] - Math.cos(a) * r, Y, c0[1] - Math.sin(a) * r]; }; const pc = [];
    for (let i = 0; i < n; i++) { const seg = (r0, r1, top, th, o) => B.wedge([pt(r1, i), pt(r0, i), pt(r0, i + 1), pt(r1, i + 1)].map(p => [p[0], top, p[2]]), { th }, o); seg(ri, ro, Y, 1.05, { L: L.asphalt, t: 0xb8b6b4, sL: L.concrete, sT: 0xbdb7aa, skip: '02' }); for (const q of [ri + .3, ro - .2]) { const a = pt(q, i), b = pt(q, i + 1); B.jersey(a[0], Y, a[2], b[0], Y, b[2], { ends: 0 }); } seg(ro - .28, ro - .12, Y + 3.4, 2.85, { vis: false }); const a = pt(ro - .2, i), b = pt(ro - .2, i + 1); data.glass.push([a[0], a[2], b[0], b[2], wallY, Y + 3.3]); B.box(a[0] - .1, wallY, a[2] - .1, a[0] + .1, Y + 3.4, a[2] + .1, { L: L.metal, t: 0x565c5e, solid: false, skip: 'b' }); if (i % 2 === 0) pc.push(pt(28, i + .001)); const m0 = pt(28, i), m1 = pt(28, i + 1); K.line(m0[0], m0[2], m1[0], m1[2], .16, Y, K.YE); }
    P([hx, -146, Y], ...pc.slice(1).map(p => [p[0], p[2], Y]), [-146, hz, Y]);
    // north run
    B.box(-146, Y - 1.05, hz - 7, 100, Y, hz + 7, { ...dk }); B.jersey(-146, Y, hz - 6.8, 100, Y, hz - 6.8); glass(-146, hz - 6.9, 100, hz - 6.7); for (const [a, b] of [[-146, -12], [12, 100]]) B.jersey(a, Y, hz + 6.7, b, Y, hz + 6.7);
    P([-146, hz, Y], [-100, hz, Y], [-50, hz, Y], [0, hz, Y], [50, hz, Y], [100, hz, Y]); P(...B.ramp(146, hz, [-1, 0], 46, 14, 0, Y, { base: -.05, openAbove: 3.4, th: 1.05, rail: 1, railFrom: 8, e0: 6, e1: 6 }), [100, hz, Y]); P([146, hz], [156, -168], [158, -154], [150, -143], [140, -140]);
    // slip roads
    B.box(-167, Y - 1.05, -120, -159, Y, -100, { ...dk }); B.jersey(-159.3, Y, -120, -159.3, Y, -100); B.jersey(-167, Y, -119.8, -159.3, Y, -119.8); P([hx, -118, Y], [-166, -108, Y], [-163, -100, Y], ...B.ramp(-163, -46, [0, -1], 54, 8, 0, Y, { base: -.05, openAbove: 3.4, th: 1, rail: 1, railFrom: 6, railTo: 54 }).reverse(), [-163, -38], [-150, -34], [-140, -34]);
    B.box(-12, Y - 1.05, -167, 10, Y, -159, { ...dk }); B.jersey(-12, Y, -159.3, 10, Y, -159.3); B.jersey(-11.8, Y, -167, -11.8, Y, -159.3); P([-8, hz, Y], [2, -166, Y], [10, -163, Y], ...B.ramp(64, -163, [-1, 0], 54, 8, 0, Y, { base: -.05, openAbove: 3.4, th: 1, rail: 1, railFrom: 6, railTo: 54 }).reverse(), [70, -163], [70, -140]); P([70, -163], [100, -160], [130, -156], [150, -150], [150, -143]); P([70, -163], [70, -140]);
    { const g = { L: L.concrete, t: 0x958f83, solid: false, skip: 't', top: false }, y0 = Y - 1.5, y1 = Y - 1.04; for (const o of [-4.6, 0, 4.6]) { B.box(hx + o - .3, y0, -146, hx + o + .3, y1, 18, { ...g }); B.box(-146, y0, hz + o - .3, 100, y1, hz + o + .3, { ...g }); }
      for (let z = 12; z > -146; z -= 6.33) B.box(hx - 5.6, y0 + .1, z - .12, hx + 5.6, y1, z + .12, { ...g, lvl: 1 }); for (let x = -142; x < 100; x += 6.33) B.box(x - .12, y0 + .1, hz - 5.6, x + .12, y1, hz + 5.6, { ...g, lvl: 1 }); // girders and diaphragms
      for (const x of [-165.6, -160.4]) B.box(x - .2, y0 + .1, -120, x + .2, y1, -100, { ...g }); for (const z of [-165.6, -160.4]) B.box(-12, y0 + .1, z - .2, 10, y1, z + .2, { ...g }); }
    for (let z = 8; z > -146; z -= 19) pillar(hx, z, 'z'); for (let x = -138; x < 100; x += 19) pillar(x, hz, 'x'); for (const z of [-118, -102]) B.box(-160.6, 0, z - .5, -159.6, Y - 1.05, z + .5, { L: L.concrete, t: 0xb1ab9e, skip: 'tb', top: false }); for (const x of [-10, 8]) B.box(x - .5, 0, -160.6, x + .5, Y - 1.05, -159.6, { L: L.concrete, t: 0xb1ab9e, skip: 'tb', top: false });
    { const p = pt(28, 3), q = pt(28, 6); for (const [x, , z] of [p, q]) B.cyl(x, 0, z, 1.3, Y - 1.05, 14, { L: L.concrete, t: 0xb1ab9e, noCap: 1 }); }
    for (const s of [-6.2, 6.2]) { K.line(hx + s, 18, hx + s, -146, .12, Y); K.line(-146, hz + s, 100, hz + s, .12, Y); } K.dash(hx, 14, hx, -144, .16, 3, 4, Y); K.dash(-144, hz, 100, hz, .16, 3, 4, Y);
    // under the deck: lamps, parking, skate plaza
    for (let z = -2; z > -140; z -= 38) { K.lampBox(hx, Y - 1.06, z, .4, 1.6); data.lamps.push([hx, z, 13, 1]); } for (let x = -128; x < 96; x += 38) { K.lampBox(x, Y - 1.06, hz, 1.6, .4); data.lamps.push([x, hz, 13, 1]); }
    const lx = -170.2, lz = -170.2; P([-140, -10], [-155, -10], [lx, -10], [lx, -58.5], [lx, -107.5], [lx, -134], [-166, -150], [-157, -157], [-150, -166], [-140, lz], [-90.5, lz], [-33.5, lz], [4.5, lz], [42.5, lz], [80, lz], [88, -167], [100, -160]); P([lx, -10], [lx, 8], [-172, 17]); P([-150, -157], [-140, -140]); P([-157, -157], [-150, -157]); P([-105, -140], [-105, -157], [-109.5, lz]); 
    hide(hx, 21, S, 'Under the highway ramp'); P([-172, 17], [hx, 20]); hide(-178.6, -58.5, E, 'Highway pillars west'); hide(-52.5, -178.6, S, 'Highway pillars north'); hide(-163, -112, S, 'Under the slip road'); P([lx, -115.5], [-165, -113]); hide(80, -174, E, 'Under the east ramp'); hide(20, -163, W, 'Under the north slip'); P([4.5, lz], [14, -166.5], [20, -163.4]);
    K.van(-177.6, -30, E, 0xa9aca2); K.van(-177.6, -88, E, 0xc3bda9); K.van(-71, -177.6, S, 0x969c94); K.bus(23.5, -176, E, 0x9aa294);
    K.kicker(-104, -178.6, [1, 0], 9, 4.6, 1.7); K.kicker(-178.8, -132, [0, 1], 9, 4.6, 1.7); for (const [x, z] of [[-118, -179], [-114, -179]]) K.crate(x, 0, z, 1.6, .2);
  }

  // drawbridge machinery: the leaves and barrier arms themselves live in city-hazards.js
  data.floors.push([-76, 85.5, -64, 124.5, 0]);
  for (const x of [-80.2, -59.8]) for (const z of [80.4, 129.6]) { const w = 1.9; B.box(x - w, 0, z - w, x + w, 4.6, z + w, { L: L.brick, t: 0xa08c7c, skip: 'b' }); B.box(x - w - .2, 4.6, z - w - .2, x + w + .2, 4.9, z + w + .2, { L: L.plain, t: 0xcfc6b4, skip: '', solid: false }); if ((x < -70) === (z < 100)) { B.box(x - w + .2, 4.9, z - w + .2, x + w - .2, 7, z + w - .2, { L: L.glassA, fit: [1.8, 2.1], skip: 'b' }); B.box(x - w, 7, z - w, x + w, 7.25, z + w, { L: L.slate, t: 0x8a8f90, skip: '', solid: false }); } }
  for (const z of [80.1, 129.9]) for (const x of [-76.9, -63.1]) B.box(x - .16, 0, z - .16, x + .16, 3, z + .16, { L: L.metal, t: 0x3c4244 }); for (const [z, s] of [[85.5, 1], [124.5, -1]]) { for (let i = 0; i < 16; i++) K.mark(-75.7 + i * .72, z - s * 1.1 - .3, -75.34 + i * .72, z - s * 1.1 + .3, 0, i % 2 ? 0x2e3032 : K.YE); K.mark(s > 0 ? -75.7 : -69.7, z - s * 7.6 - .2, s > 0 ? -70.3 : -64.3, z - s * 7.6 + .2); }

  // ================= edges of the world =================================================================
  const base = { L: L.concrete, t: 0xb6b0a2 };
  for (const [a, b] of [[-192, 85], [125, 240]]) { B.box(-187, UB, a, -186, 6, b, { ...base }); B.box(-187.2, 6, a, -185.8, 6.3, b, { L: L.concrete, t: 0xd0c8b6, solid: false, skip: '' }); for (let z = a + 4; z < b; z += 9) B.box(-186, 0, z, -185.4, 5.2, z + .9, { ...base }); } // flood wall
  const ring = (list, mk) => { let s = 0; for (const [len, h, st, o] of list) { mk(s, s + len, h, st, o || {}); s += len; } };
  { const st = ['brick', 'factory', 'ribbon', 'stucco', 'stone'];
    let x = -187, i = 0; while (x < 291) { const l = Math.min(292 - x, [34, 27, 41, 30, 36][i % 5]); K.bld(x, -204, x + l, -185, [15, 21, 17, 25, 19][i % 5], st[(i * 3) % 5], { nb: 1, shops: i % 2 ? 's' : '' }); x += l; i++; }
    i = 0; let z = -185; while (z < 239.9) { const l = Math.min(240 - z, [35, 28, 40, 31][i % 4]); K.bld(262, z, 292, z + l, [19, 26, 16, 23, 29][i % 5], st[(i * 2) % 5], { nb: 1, shops: i % 3 ? '' : 'w' }); z += l; i++; }
    // inner terraces: thin rows with garages on the back lanes, broken by the roads out to the new districts
    let g = 0; for (const [a, b, h, k] of [[-185, -150, 17], [-150, -112, 22, 1], [-112, -74, 15], [-56, -26, 19, 1], [-26, 8, 14], [8, 40, 18, 1], [40, 73, 13], [87, 110, 16, 1], [110, 133, 20], [147, 188, 15]]) { const m = (a + b) / 2; K.bld(172, a, 188, b, h, st[(i++ * 2 + 1) % 5], { shops: a < 140 ? 'e' : '', cav: k ? [{ r: [172, m - 3, 183, m + 3] }] : [] }); if (k) { P([168.5, m], [177, m]); hide(178, m, W, 'Eastside garage ' + ++g); K.wallLamp(172, 3.9, m - 4.2, -1, 0); } }
    g = 0; for (const [a, b, h, k] of [[-186, -146.5, 14], [-133, -105, 18, 1], [-105, -75, 15], [-75, -43, 20, 1], [-43, -13.5, 16], [13.5, 45, 17, 1], [45, 75, 13], [75, 105, 21, 1], [105, 133, 16]]) { const m = (a + b) / 2; K.bld(a, 172, b, 188, h, st[(i++ * 2) % 5], { shops: 's', cav: k ? [{ r: [m - 3, 172, m + 3, 183] }] : [] }); if (k) { P([m, 168.5], [m, 177]); hide(m, 178, N, 'Southside garage ' + ++g); K.wallLamp(m - 4.2, 3.9, 172, 0, -1); } } }

  // east strip: terraces, filling station, passages
  B.pad(146.2, -132, 165, -70, { r: 3 }); B.pad(146.2, -6, 165, 74.5, { r: 3 }); B.pad(146.2, 85, 165, 134, { r: 3 }); B.pad(-134, 146.2, -12.5, 165, { r: 3 }); B.pad(12.5, 146.2, 134, 165, { r: 3 });
  K.bld(148, -130, 163, -108, 13, 'brick', { shops: 'wn' }); K.bld(148, -101.5, 163, -72, 16, 'stucco', { shops: 'ws' }); K.bld(148, -4, 163, 26, 14, 'stone', { shops: 'wn', cav: [{ r: [148, 9, 163, 15] }] }); K.bld(148, 32, 163, 50, 11, 'brick', { shops: 'w' }); K.bld(148, 56, 163, 72.5, 17, 'ribbon', { shops: 'ws' }); K.bld(148, 87, 163, 109, 12, 'stucco', { shops: 'wn' }); K.bld(148, 115, 163, 132, 15, 'brick', { shops: 'ws' });
  P([158, -154], [168.5, -140], [168.5, -104.8], [168.5, -60], [168.5, -38], [168.5, -10], [168.5, 12], [168.5, 29], [168.5, 53], [168.5, 80], [168.5, 112], [168.5, 140], [166, 160], [160, 168.5], [140, 168.5]);
  for (const z of [-104.8, 12, 29, 53, 80, 112]) P([140, z], [168.5, z]); P([140, -10], [168.5, -10]); P([140, 140], [168.5, 140]); P([140, -66], [155, -64], [168.5, -65]); hide(155, 12, E, 'Eastside arch'); hide(157, 53, W, 'Dyers Passage'); hide(156, -104.8, W, 'Kiln Passage');
  for (const [x, z, a, b] of [[156, -108, 0, 1], [156, 26, 0, 1], [156, 50, 0, 1], [156, 109, 0, 1], [163, 40, 1, 0], [163, -86, 1, 0], [163, 98, 1, 0]]) K.wallLamp(x, 3.6, z, a, b);
  { // filling station
    const x0 = 149, x1 = 160, z0 = -52, z1 = -24; B.box(x0, 5, z0, x1, 5.9, z1, { L: L.metal, t: 0xd9d2be, skip: '' }); B.box(x0 - .05, 5.25, z0 - .05, x1 + .05, 5.6, z1 + .05, { L: L.paint, t: 0x4e6a5c, solid: false, skip: 'tb' }); for (const z of [-46, -38, -30]) { B.box(154.2, 0, z - .3, 154.8, 5, z + .3, { L: L.metal, t: 0xb9b4a6, skip: 'tb', top: false }); B.box(153.6, 0, z - 2.6, 155.4, .22, z + 2.6, { L: L.concrete, t: 0xcfc8b8 }); for (const s of [-1.6, 1.6]) { B.box(154, .22, z + s - .45, 155, 1.95, z + s + .45, { L: L.metal, t: 0xd8d3c4 }); B.box(153.97, 1.2, z + s - .3, 155.03, 1.7, z + s + .3, { L: L.glassA, solid: false, lamp: .3 }); } K.lampBox(151.5, 5, z, .6, 2, 1.5); K.lampBox(157.8, 5, z, .6, 2, 1.5); data.lamps.push([151.5, z, 9, 1], [157.8, z, 9, 1]); }
    K.bld(160.5, -20, 166, -12.6, 4.4, 'ribbon', { shops: 'wn', gh: 4.4, clearRoof: 1 }); B.box(147.5, 0, -57.4, 148.3, 7, -56, { L: L.metal, t: 0x4e6a5c }); P([140, -38], [151, -38]); P([158.2, -38], [168.5, -38]); P([155, -64], [151.4, -55], [151, -38], [151, -21], [151, -10]); P([155, -64], [158.2, -55], [158.2, -38], [158.2, -23.5], [151, -21]); hide(162.5, -31, S, 'Behind the filling station'); P([168.5, -34], [163, -34]);
  }
  // south strip
  for (const [a, b, h, s, o] of [[-132, -108.2, 13, 'brick'], [-102, -72, 16, 'stone', { cav: [{ r: [-90, 148, -84, 163] }] }], [-66, -38, 12, 'stucco'], [-32, -13.5, 17, 'ribbon'], [13.5, 32, 14, 'brick'], [38, 72, 12, 'stone', { cav: [{ r: [52, 148, 58, 163] }] }], [78, 102, 15, 'stucco'], [108, 132, 13, 'brick']]) K.bld(a, 148, b, 163, h, s, { shops: 'n', ...(o || {}) });
  P([140, 168.5], [105, 168.5], [75, 168.5], [55, 168.5], [35, 168.5], [8.3, 168.5], [-8.3, 168.5], [-35, 168.5], [-69, 168.5], [-87, 168.5], [-105, 168.5], [-139, 168.5], [-160, 168.5]); for (const x of [105, 75, 55, 35, -35, -69, -87, -105, -139]) P([x, 140], [x, 168.5]); hide(75, 157, S, 'Glaziers Passage'); hide(-69, 157, S, 'Tanners Passage'); hide(55, 156, S, 'Southside arch'); hide(-35, 157, N, 'Ferry Passage');
  for (const x of [102, 72, 32, -13.5, -38, -72, -108.2]) K.wallLamp(x, 3.6, 155, 1, 0); for (const x of [90, 20, -52, -120]) K.wallLamp(x, 3.6, 163, 0, 1); for (const [x, h] of [[-120, 13], [20, 14], [120, 13]]) K.fireEscape(x + 5, 163, 0, h);
  // west strip
  K.bld(-160, 128 + 1, -146.4, 164, 7, 'factory', { shops: '', gh: 5, clearRoof: 1, cav: [{ r: [-147, 144, -146.4, 150], top: 4.2 }, { r: [-157, 163.4, -150, 164], top: 4.2 }, { r: [-159.4, 129.6, -147, 163.4], lampK: 1.2 }] }); P([-140, 147], [-153.4, 147], [-153.4, 160], [-153.4, 168.5]); P([-153.4, 147], [-155.5, 135]); hide(-155.8, 134.6, S, 'Boat house'); P([-160, 168.5], [-173, 160], [-173, 140], [-164, 127], [-160, 126.8]); hide(-181, 150, E, 'Flood wall yard'); P([-173, 150], [-179, 150]);
  B.box(-149.6, .1, 131, -147.6, 1.2, 139, { L: L.wood, t: 0xa58e70, sky: .3, lamp: .5 }); 
  B.pad(-157.5, -132, -146.2, -48, { r: 3 }); K.bld(-157, -130, -148, -112, 9, 'brick', { shops: 'e' }); K.bld(-157, -104, -148, -82, 6.4, 'stucco', { shops: 'e' }); for (const z of [-76, -67, -58]) K.tree(-151.8, z, 1.1); B.pad(-157.5, 6.5, -146.2, 62, { r: 3 }); K.bld(-157, 9, -148, 30, 8, 'stone', { shops: 'e' }); for (const z of [36, 45, 54]) K.tree(-151.8, z, 1.2); P([-140, -107.5], [-158, -107.5], [-166, -107.5], [-170.2, -107.5]);
  // north strip
  B.pad(-100, -157.5, -44, -146.2, { r: 3 }); K.bld(-98, -157, -74, -148.4, 7, 'stucco', { shops: 's', clearRoof: 1, gaps: [['w', -157, -148.4], ['e', -157, -148.4]] }); K.bld(-68, -157, -46, -148.4, 9, 'brick', { shops: 's', clearRoof: 1, gaps: [['w', -157, -148.4], ['e', -157, -148.4]] }); B.pad(-26, -157.5, 60, -146.2, { r: 3 }); K.bld(-24, -157, 0, -148.4, 7, 'brick', { shops: 's', clearRoof: 1, gaps: [['w', -157, -148.4], ['e', -157, -148.4]] }); K.bld(12, -157, 32, -148.4, 8, 'stone', { shops: 's', clearRoof: 1, gaps: [['w', -157, -148.4], ['e', -157, -148.4], ['s', 13.4, 32]] });
  B.pad(76, -157.5 + 6, 128, -146.2, { r: 2 }); for (let x = 82; x < 126; x += 9) K.tree(x, -148.6, 1.1); K.bld(150, -184, 171, -178, 5, 'factory', { shops: '', gh: 5, clearRoof: 1 }); K.kicker(-56, -136.6, [1, 0], 9, 4, 1.6);

  extend({ B, D, R, data, K, P, hide, par, CB, UB, env: envAt });

  // ================= far skyline (visual only, beyond the walls) ========================================
  for (let i = 0; i < 95; i++) { const a = rr(-PI, PI), d = rr(330, 540); let x = Math.cos(a) * d, z = Math.sin(a) * d; if (x < -188 && x > -360) x -= 150; if (z > 200 && z < 485) z = 485 + (z - 200) * .3; if (x > -190 && x < 310 && z > -230) x += x > 60 ? 260 : 0; if (x > -190 && x < 310 && z < 0 && z > -235) z -= 60; const w = rr(16, 34), e = rr(16, 30), h = x < -190 ? rr(10, 46) : rr(14, 70); B.seed = i + 3; const s = K.styles[pick(['brick', 'ribbon', 'stone', 'glass'])]; B.force = data.far; B.box(x - w / 2, -6, z - e / 2, x + w / 2, h, z + e / 2, { L: s.body, fit: s.fit, t: pick(s.tints), solid: false, f: { t: { L: L.gravel, fit: null } } }); B.force = null; }
  B.force = data.far; for (const [a, b, c, d] of [[292, -700, 800, 800], [-800, 470, 292, 800], [-188, -700, 292, -204], [-800, -700, -345, 700]]) B.quad([a, -.6, d], [c, -.6, d], [c, -.6, b], [a, -.6, b], L.gravel, [0, 0, 60, 60], { t: 0x77756f }); B.force = null;

  // kerbside: bus shelters and parked vans
  for (const [x, z, y] of [[-56, 8.9, 0], [40, -66.6, PI], [-63, -100, -PI / 2], [-100, 145.6 + 2.6, 0], [75 + 3, -100, -PI / 2]].slice(0, 5)) { // opening faces local -z
    data.shelters.push([x, z, y]); B.push(x, 0, z, y); const m = { L: L.metal, t: 0x3f4648, skip: '' }; for (const a of [-2.3, 2.3]) for (const b of [-.6, .62]) B.box(a - .05, .1, b - .05, a + .05, 2.5, b + .05, { ...m }); B.box(-2.5, 2.5, -.95, 2.5, 2.62, .8, { ...m }); B.box(-1.7, .5, .2, 1.7, .56, .5, { L: L.wood, t: 0xa8937a, skip: '', solid: false }); K.lampBox(0, 2.5, 0, 2.2, .16, 1.2); B.pop();
  }
  for (const [x, z, yaw, t] of [[-65.5, -105, N, 0xb7b1a2], [65.5, -46, S, 0xc4beb0], [-135.5, 18, N, 0x9aa09a], [-120, -65.5, W, 0xc0b8a4], [-52, -74.6, E, 0x949a96], [50, 74.5, W, 0xb3ac9b], [-46, 135.6, E, 0xa9a698], [-135.5, -56, S, 0xaaa392]]) K.van(x, z, yaw, t);

  buildFun({ B, D, R, data, K, P, hide, CB, UB });

  // ================= spawns =============================================================================
  data.spawns.seekers = []; for (const z of [-41, -14]) for (const [i, x] of [-114.4, -110.4, -99, -95].entries()) data.spawns.seekers.push({ pos: [x, .12, z === -41 ? (i % 2 ? -41 : -40) : -15], yaw: z === -41 ? S : S });
  data.spawns.hiders = [[-137, -95, S], [-43, -52, N], [33, -14, N], [168.5, -38, S], [-40, -137, E], [40, -137, W], [105, -73, W], [-30, 3, E], [168.5, 53, N], [-105, 168.5, E], [75, 168.5, W], [40, 67, W], [-46.1, 20, S], [233, 20, N], [-100, 137, E], [-20, 143, W], [50, 137, E], [128, 97, N], [226.5, -112, W], [-72, 206, S], [47, 214, S], [140, 222, N], [-114.9, 58, N], [105, 26, N], [-150, 212, S], [-94.9, 41, S]].map(([x, z, yaw]) => ({ pos: [x, 0, z], yaw }));
  data.spawns.menu = { pos: [-8.2, 0, 104], yaw: W - .5 };
  data.paths = paths; return data;
}
