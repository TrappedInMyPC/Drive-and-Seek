// Loose and breakable street furniture: rapier bodies, asleep until something hits them, drawn instanced.
import * as THREE from 'three';
import { GROUPS } from './config.js?v=mycdwqey';
import { Builder, freeBuf } from './city-gfx.js?v=mycdwqey';
import { CLEAR } from './city-fun.js?v=mycdwqey';

const V = new THREE.Vector3(), V2 = new THREE.Vector3(), Q = new THREE.Quaternion(), Q2 = new THREE.Quaternion(), M = new THREE.Matrix4(), ONE = new THREE.Vector3(1, 1, 1);

// each kind: mass kg, brk (fixed until hit), col [[hx,hy,hz, cx,cy,cz]...] with origin at the foot, r = clear radius, h = height
function kinds(L) {
  const m = (t, o) => ({ L: L.metal, t, ...o }), w = (t, o) => ({ L: L.wood, t, ...o }), pl = (t, o) => ({ L: L.plaster, t, ...o });
  const wheels = (B, w, z) => { for (const s of [-1, 1]) B.beam([s * w - .03, .1, z], [s * w + .03, .1, z], .2, .2, { L: L.asphalt, t: 0x555555, ends: 1 }); };
  return {
    pipe: { mass: 240, r: 2.2, h: 1.1, cylx: [.55, 2.2], g(B) { const n = 12, R = .55, q = .42, p = (r, x, t) => [x, .55 + Math.cos(t) * r, Math.sin(t) * r]; for (let i = 0; i < n; i++) { const a = i / n * 6.2832, b = (i + 1) / n * 6.2832, U = [[0, a], [1, a], [1, b], [0, b]], t = 0xc2bcae; B.poly([p(R, 2.2, a), p(R, -2.2, a), p(R, -2.2, b), p(R, 2.2, b)], U, L.plain, { t }); B.poly([p(q, -2.2, a), p(q, 2.2, a), p(q, 2.2, b), p(q, -2.2, b)], U, L.plain, { t: 0x7d786e }); for (const e of [-2.2, 2.2]) { const f = [p(q, e, a), p(q, e, b), p(R, e, b), p(R, e, a)]; B.poly(e < 0 ? f : f.reverse(), U, L.plain, { t: 0xd6d0c2 }); } } } },
    globe: { mass: 520, r: 1.5, h: 3, ball: 1.45, g(B) { const n = 13, r = 1.45, p = (i, j) => { const a = i / (n * 2) * 6.2832, b = j / n * Math.PI; return [Math.sin(b) * Math.cos(a) * r, r + Math.cos(b) * r, -Math.sin(b) * Math.sin(a) * r]; }; for (let j = 0; j < n; j++) for (let i = 0; i < n * 2; i++) { const q = [p(i, j + 1), p(i + 1, j + 1), p(i + 1, j), p(i, j)], c = j === n - 1 ? [q[0], q[2], q[3]] : j === 0 ? q.slice(0, 3) : q; B.poly(c, c.map((_, k) => [k % 2 * .3, (k >> 1) * .3]), L.plain, { t: j === 6 ? 0xb0905a : 0xb7b2a8 }); } } },
    lamp: { mass: 75, brk: 1, r: .4, h: 6.5, col: [[.16, .45, .16, 0, .45, 0], [.07, 2.9, .07, 0, 3.7, 0]], g(B) { B.cyl(0, 0, 0, .2, .7, 8, m(0x3c4243)); B.cyl(0, .7, 0, .1, 5.6, 8, m(0x3c4243, { r1: .065 })); B.beam([0, 6.2, 0], [0, 6.65, -1.7], .09, .09, m(0x3c4243, { ends: 1 })); B.box(-.2, 6.56, -2.25, .2, 6.72, -1.35, m(0x34393b, { skip: '' })); B.box(-.15, 6.53, -2.15, .15, 6.56, -1.45, { L: L.lamp, t: 0xffc78c, lamp: 1.5, skip: '' }); } },
    signal: { mass: 90, brk: 1, r: .4, h: 4, col: [[.14, 1.9, .14, 0, 1.9, 0]], g(B) { B.cyl(0, 0, 0, .13, .5, 8, m(0x3c4243)); B.cyl(0, .5, 0, .075, 3.3, 8, m(0x3c4243)); B.box(-.18, 2.75, -.34, .18, 3.85, -.08, m(0x2b2f31, { skip: '' })); B.box(-.3, 2.65, -.09, .3, 3.95, -.05, m(0x2b2f31, { skip: '' })); for (const [y, c, l] of [[3.5, 0x8c5a4a, .3], [3.17, 0xffb43c, 1.4], [2.84, 0x5d7a64, .3]]) B.box(-.1, y, -.37, .1, y + .2, -.33, { L: L.lamp, t: c, lamp: l, skip: '' }); } },
    hydrant: { mass: 60, brk: 1, r: .4, h: .9, col: [[.18, .4, .18, 0, .4, 0]], g(B) { const t = 0xb99a4a; B.cyl(0, 0, 0, .2, .08, 10, m(t)); B.cyl(0, .08, 0, .13, .5, 10, m(t)); B.cyl(0, .58, 0, .17, .07, 10, m(t)); B.cyl(0, .65, 0, .13, .16, 10, m(t, { r1: .05 })); B.beam([-.24, .42, 0], [.24, .42, 0], .12, .12, m(0x8f8a7c, { ends: 1 })); B.beam([0, .4, -.22], [0, .4, 0], .15, .15, m(0x8f8a7c, { ends: 1 })); } },
    cone: { mass: 4, r: .3, h: .7, col: [[.2, .04, .2, 0, .04, 0], [.11, .3, .11, 0, .38, 0]], g(B) { B.box(-.22, 0, -.22, .22, .05, .22, { L: L.asphalt, t: 0x707070, skip: '' }); B.cyl(0, .05, 0, .155, .25, 10, pl(0xcf8a4a, { r1: .11, noCap: 1 })); B.cyl(0, .3, 0, .11, .15, 10, pl(0xe6e2d8, { r1: .08, noCap: 1 })); B.cyl(0, .45, 0, .08, .25, 10, pl(0xcf8a4a, { r1: .03 })); } },
    bin: { mass: 28, r: .5, h: 1.1, col: [[.3, .5, .36, 0, .54, 0]], g(B) { const t = 0x55625a; B.wedge([[-.3, 1, .36], [.3, 1, .36], [.3, 1, -.36], [-.3, 1, -.36]], .12, m(t)); B.wedge([[-.32, 1.1, .39], [.32, 1.1, .39], [.32, 1.02, -.4], [-.32, 1.02, -.4]], .98, m(0x3f4a45)); B.beam([-.28, 1.02, .44], [.28, 1.02, .44], .05, .05, m(0x2c3230)); wheels(B, .26, .3); } },
    skip: { mass: 420, r: 1.2, h: 1.4, col: [[.95, .6, .62, 0, .72, 0]], g(B) { const t = 0x5a655d; B.wedge([[-.95, 1.15, .62], [.95, 1.15, .62], [.95, 1.3, -.62], [-.95, 1.3, -.62]], .18, m(t)); B.wedge([[-.97, 1.2, .66], [-.02, 1.2, .66], [-.02, 1.36, -.62], [-.97, 1.36, -.62]], 1.1, pl(0x3b403d)); B.wedge([[.02, 1.2, .66], [.97, 1.2, .66], [.97, 1.36, -.62], [.02, 1.36, -.62]], 1.1, pl(0x3b403d)); for (const x of [-.6, 0, .6]) B.box(x - .04, .3, .6, x + .04, 1.1, .7, m(0x4b554e)); for (const x of [-.7, .7]) for (const z of [-.45, .45]) B.box(x - .06, 0, z - .06, x + .06, .2, z + .06, m(0x2a2c2c)); } },
    trash: { mass: 22, r: .4, h: 1, col: [[.24, .48, .24, 0, .48, 0]], g(B) { B.cyl(0, .06, 0, .25, .84, 12, { L: L.corr, t: 0x5d6664 }); B.cyl(0, .9, 0, .28, .07, 12, m(0x3a4041)); B.cyl(0, 0, 0, .2, .06, 10, m(0x3a4041)); } },
    crate: { mass: 24, r: .55, h: .9, col: [[.45, .45, .45, 0, .45, 0]], g(B) { B.box(-.43, .02, -.43, .43, .88, .43, w(0xc3b8a4, { skip: '' })); for (const y of [0, .8]) for (const [a, b, c, d] of [[-.45, -.45, .45, -.42], [-.45, .42, .45, .45], [-.45, -.45, -.42, .45], [.42, -.45, .45, .45]]) B.box(a, y, b, c, y + .1, d, w(0xa89a84, { skip: '' })); for (const s of [-1, 1]) { B.beam([-.4, .1, s * .44], [.4, .8, s * .44], .03, .09, w(0xa89a84)); B.beam([s * .44, .1, -.4], [s * .44, .8, .4], .03, .09, w(0xa89a84)); } } },
    barrel: { mass: 32, r: .4, h: .95, cyl: [.3, .46], g(B) { const t = 0x6f7c80; B.cyl(0, 0, 0, .29, .92, 14, m(t)); for (const y of [.02, .3, .6, .87]) B.cyl(0, y, 0, .31, .05, 14, m(0x5b666a, { noCap: y < .8 })); } },
    pallet: { mass: 16, r: .75, h: .2, col: [[.6, .07, .5, 0, .07, 0]], g(B) { for (let i = 0; i < 5; i++) B.box(-.6, .11, -.5 + i * .225, .6, .14, -.4 + i * .225, w(0xb8a88e, { skip: '' })); for (const z of [-.45, 0, .45]) B.box(-.6, 0, z - .05, .6, .11, z + .05, w(0x9f907a, { skip: '' })); } },
    bench: { mass: 60, brk: 1, r: 1, h: .9, col: [[.9, .23, .28, 0, .23, .02], [.9, .22, .05, 0, .66, .27]], g(B) { for (const x of [-.7, .7]) { B.box(x - .04, 0, -.24, x + .04, .42, -.18, m(0x3f4444)); B.box(x - .04, 0, .22, x + .04, .9, .28, m(0x3f4444)); B.box(x - .04, .38, -.24, x + .04, .43, .26, m(0x3f4444, { skip: '' })); } for (const z of [-.22, -.07, .08]) B.box(-.9, .43, z, .9, .47, z + .13, w(0xa8937a, { skip: '' })); for (const y of [.56, .74]) B.box(-.9, y, .2, .9, y + .13, .23, w(0xa8937a, { skip: '' })); } },
    stall: { mass: 70, r: 1.5, h: 2.5, col: [[1.15, .45, .55, 0, .45, 0], [1.3, .1, .85, 0, 2.3, 0], [.05, .75, .05, -1.1, 1.6, .5], [.05, .75, .05, 1.1, 1.6, .5]], cloth: 1, g(B) { B.box(-1.15, .1, -.55, 1.15, .85, .55, w(0xb3a48c, { skip: '' })); for (const x of [-1.12, 1.12]) for (const z of [-.52, .52]) B.box(x - .04, 0, z - .04, x + .04, 2.3, z + .04, w(0x8f8272)); for (let i = 0; i < 6; i++) { const a = -1.3 + i * 2.6 / 6, b = a + 2.6 / 6, t = i % 2 ? 0xd3cbb6 : 0x748074; for (const s of [-1, 1]) B.wedge(s < 0 ? [[a, 2.5, 0], [b, 2.5, 0], [b, 2.1, -.95], [a, 2.1, -.95]] : [[a, 2.1, .95], [b, 2.1, .95], [b, 2.5, 0], [a, 2.5, 0]], { th: .05 }, pl(t)); B.box(a, 1.95, -.97, b, 2.1, -.94, pl(t, { skip: '' })); } for (let i = 0; i < 4; i++) { B.box(-1.05 + i * .54, .85, -.45, -.58 + i * .54, 1, .35, w(0xc8b89c)); B.box(-1.02 + i * .54, 1, -.42, -.61 + i * .54, 1.07, .32, { L: L.gravel, t: [0xb09a58, 0x7f8a54, 0xa88a68, 0x93a070][i] }); } } },
    aboard: { mass: 9, r: .45, h: 1, col: [[.32, .47, .2, 0, .47, 0]], g(B) { for (const s of [-1, 1]) { B.beam([0, 0 + .02, s * .26], [0, .98, s * .03], .62, .03, w(0x4c4a44, { ends: 1 })); } } },
    mailbox: { mass: 110, brk: 1, r: .5, h: 1.3, col: [[.28, .6, .26, 0, .6, 0]], g(B) { const t = 0x6a7a70; B.box(-.28, .12, -.26, .28, 1.1, .26, m(t)); B.cyl(0, 1.1, 0, .27, .16, 12, m(t, { r1: .16 })); B.box(-.18, .92, -.28, .18, 1, -.25, m(0x23282a, { skip: '' })); for (const x of [-.22, .22]) B.box(x - .04, 0, -.2, x + .04, .12, .2, m(0x3a4041)); } },
    barrier: { mass: 45, r: 1.1, h: 1.1, col: [[1, .5, .2, 0, .5, 0]], g(B) { B.wedge([[-1, .9, .09], [1, .9, .09], [1, .9, -.09], [-1, .9, -.09]], .3, pl(0xd8d2c4)); B.wedge([[-1, .3, .24], [1, .3, .24], [1, .3, -.24], [-1, .3, -.24]], 0, pl(0xd8d2c4)); for (let i = 0; i < 4; i++) for (const s of [-1, 1]) B.box(-.9 + i * .5, .5, s > 0 ? .09 : -.115, -.62 + i * .5, .75, s > 0 ? .115 : -.09, pl(0xc99a3c, { skip: '' })); } },
    fence: { mass: 38, brk: 1, r: 1.3, h: 2, col: [[1.2, .95, .05, 0, 1, 0]], g(B) { for (let i = 0; i < 12; i++) B.box(-1.2 + i * .2, .1 + (i % 3) * .015, -.02, -1.02 + i * .2, 1.95 + (i * 7 % 4) * .02, .02, w(0xa59880, { skip: '' })); for (const y of [.4, 1.6]) B.box(-1.2, y, .02, 1.2, y + .09, .07, w(0x8f826c, { skip: '' })); for (const x of [-1.15, 1.15]) B.box(x - .05, 0, 0, x + .05, 2, .1, w(0x857862)); } },
    table: { mass: 12, r: .8, h: .75, col: [[.36, .37, .36, 0, .37, 0]], g(B) { B.cyl(0, .7, 0, .38, .04, 14, m(0x8c8f8a)); B.cyl(0, .03, 0, .04, .68, 6, m(0x3f4444)); B.cyl(0, 0, 0, .22, .03, 10, m(0x3f4444)); } },
    chair: { mass: 6, r: .35, h: .85, col: [[.21, .23, .21, 0, .23, 0], [.21, .2, .03, 0, .64, .2]], g(B) { for (const x of [-.18, .18]) for (const z of [-.18, .18]) B.box(x - .015, 0, z - .015, x + .015, z > 0 ? .85 : .44, z + .015, m(0x3f4444)); B.box(-.21, .43, -.21, .21, .46, .21, w(0xb09c82, { skip: '' })); for (const y of [.58, .72]) B.box(-.2, y, .18, .2, y + .08, .2, w(0xb09c82, { skip: '' })); } },
    tyres: { mass: 40, r: .45, h: .8, cyl: [.36, .38], g(B) { for (let i = 0; i < 3; i++) { B.cyl(0, i * .25, 0, .34, .05, 14, { L: L.asphalt, t: 0x5c5c5e, r1: .37, noCap: 1 }); B.cyl(0, i * .25 + .05, 0, .37, .14, 14, { L: L.asphalt, t: 0x4c4c4e, noCap: 1 }); B.cyl(0, i * .25 + .19, 0, .37, .05, 14, { L: L.asphalt, t: 0x5c5c5e, r1: .32 }); } } },
    pane: { mass: 30, brk: 1, glass: 1, r: .9, h: 2.1, col: [[.72, .9, .03, 0, 1.1, 0]], g(B) { B.box(-.72, .2, -.012, .72, 2, .012, { L: L.metal, t: 0xffffff, skip: '' }); } },
  };
}

// is a box of half-width r, height h standing at (x,y,z) inside a static collider?
export function makeBlocker(B) {
  const boxes = new Map(), C = 8; const put = b => { for (let i = Math.floor(b[0] / C); i <= Math.floor(b[2] / C); i++) for (let j = Math.floor(b[1] / C); j <= Math.floor(b[3] / C); j++) { const k = i * 1000 + j; (boxes.get(k) || boxes.set(k, []).get(k)).push(b); } };
  for (const c of B.cols) { if (c.pad || c.k === 'mesh') continue; let b; if (c.k === 'hull') { const x = c.p.map(p => p[0]), y = c.p.map(p => p[1]), z = c.p.map(p => p[2]); b = [Math.min(...x), Math.min(...z), Math.max(...x), Math.max(...z), Math.min(...y), Math.max(...y)]; } else if (c.k === 'cyl') b = [c.c[0] - c.r, c.c[2] - c.r, c.c[0] + c.r, c.c[2] + c.r, c.c[1] - c.hh, c.c[1] + c.hh]; else { const r = c.yaw ? Math.max(c.h[0], c.h[2]) : 0, hx = r || c.h[0], hz = r || c.h[2]; b = [c.c[0] - hx, c.c[2] - hz, c.c[0] + hx, c.c[2] + hz, c.c[1] - c.h[1], c.c[1] + c.h[1]]; } if (b[5] > -7 && !(b[5] <= .001) && !c.nob) put(b); }
  const blocked = (x, y, z, r, h) => { for (let i = Math.floor((x - r) / C); i <= Math.floor((x + r) / C); i++) for (let j = Math.floor((z - r) / C); j <= Math.floor((z + r) / C); j++) for (const b of boxes.get(i * 1000 + j) || []) if (x + r > b[0] && x - r < b[2] && z + r > b[1] && z - r < b[3] && y + h > b[4] && y + .06 < b[5]) return true; return false; };
  return blocked;
}

function placements({ R, B, floorY, avoid, graph, data }) { // the same full list for every client; quality only decides how much of the tail exists
  const blocked = makeBlocker(B);
  const lane = (x, y, z) => { let m = 99; for (const [a, b] of graph.edges) { const A = graph.nodes[a], Bn = graph.nodes[b]; if (Math.min(Math.abs(A[1] - y), Math.abs(Bn[1] - y)) > 3) continue; const dx = Bn[0] - A[0], dz = Bn[2] - A[2], t = Math.max(0, Math.min(1, ((x - A[0]) * dx + (z - A[2]) * dz) / (dx * dx + dz * dz || 1))); m = Math.min(m, Math.hypot(A[0] + dx * t - x, A[2] + dz * t - z)); } return m; };
  const K = kinds({}), put2 = [], lists = {};
  const add = (kind, x, z, yaw = 0, { y = 0, gap = 1.75, stack } = {}) => {
    const k = K[kind], fy = floorY(x, z, y), r = k.r; if (fy < y - .5) return false; if (!stack && (blocked(x, fy, z, r * .9, k.h) || lane(x, fy, z) < gap + r * .5)) return false;
    for (const c of CLEAR) if (x + r * .6 > c[0] && x - r * .6 < c[2] && z + r * .6 > c[1] && z - r * .6 < c[3] && fy < 3 && fy > -1) return false;
    for (const a of avoid) if (Math.hypot(a.pos[0] - x, a.pos[2] - z) < 3.2 + r && Math.abs(a.pos[1] - fy) < 3) return false;
    if (!stack) for (const p of put2) if (Math.hypot(p.x - x, p.z - z) < (p.r + r) * .95 && Math.abs(p.y - fy) < 1.5) return false;
    const o = { kind, x, y: fy + (stack || 0), z, yaw, r }; put2.push(o); (lists[kind] ||= []).push(o); return true;
  };
  const PI = Math.PI, xr = (v, m) => [-140, -70, 0, 70, 140, 196].some(c => Math.abs(v - c) < m), near = (kind, x, z, n, sp, o = {}) => { for (let i = 0, t = 0; i < n && t < 24; t++) if (add(kind, x + (R() - .5) * sp, z + (R() - .5) * sp, R() * 6.28, o)) i++; };
  // things to knock loose: pipes stacked above the storm channel, the stone globe on Exchange Plaza
  const first = []; { const y = floorY(-121.5, 81.7, 0); [[80.6, 0], [81.72, 0], [82.84, 0], [81.16, .975], [82.28, .975], [81.72, 1.95]].forEach(([z, h]) => first.push({ kind: 'pipe', x: -121.5, y: y + h, z, yaw: 0, r: 2.4 })); first.push({ kind: 'globe', x: 24.5, y: floorY(24.5, -20, 0), z: -20, yaw: 0, r: 1.6 }); put2.push(...first); }
  // street lamps and signals on the kerb
  for (const x of [-140, -70, 70, 140]) for (let z = -122, i = 0; z < 130; z += 28, i++) { const s = i % 2 ? 1 : -1; while (xr(z, 10)) z += 4; if (!add('lamp', x + s * 7.1, z, s > 0 ? PI / 2 : -PI / 2, { gap: 1.4 }) && !xr(z + 5, 10)) add('lamp', x + s * 7.1, z + 5, s > 0 ? PI / 2 : -PI / 2, { gap: 1.4 }); }
  for (const z of [-140, -70, 0, 70, 140]) for (let x = -120, i = 0; x < 130; x += 30, i++) { const s = i % 2 ? 1 : -1, d = z === 0 ? 7.9 : 7.1; if (!xr(x, 15) && !xr(x + 5, 13)) add('lamp', x, z + s * d, s > 0 ? 0 : PI, { gap: 1.4 }) || add('lamp', x + 5, z + s * d, s > 0 ? 0 : PI, { gap: 1.4 }); }
  for (const x of [-70, 70]) for (const z of [-70, 0, 70]) { add('signal', x + 8, z + 8.6, 0, { gap: 1 }); add('signal', x - 8, z - 8.6, PI, { gap: 1 }); }
  for (const [x, z] of [[-76.9, -30], [63, -100], [-133, 60], [-63, 58], [63.2, -18], [75, 5.5], [-110, 77.2], [40, 77.2], [147.3, 40], [-20, 147.2], [-133, -10], [128, -65]]) add('hydrant', x, z, R() * 6, { gap: 1.2 });
  // market
  for (const [x, z, y] of [[-111, -32, .1], [-100.5, -31, -.1], [-113, -25, PI / 2], [-98, -27, 0], [-110.5, -14.5, PI], [-99.5, -12.5, PI], [-90, -34, -PI / 2], [-113, -39, 0]]) add('stall', x, z, y, { gap: 1.6 });
  for (const [x, z] of [[-111, -33.6], [-99, -28.6], [-98.4, -13], [-89.6, -32], [-113.8, -26]]) near('crate', x, z, 2, 3, { gap: 1.4 });
  // alleys: bins against walls
  for (const [x, z, s] of [[-116.9, 19, 1], [-113, 43, 1], [-96.9, 27, 1], [-93, 45.6, 1], [-120, 25, 1], [-48, 28, 1], [-44.2, 58, 1], [-28.9, 25, 1], [-25, 47, 1], [-45, -38, 1], [-41, -50, 1], [-58, -31, 1], [25, -125, 1], [29, -108, 1], [-33, -125, 1], [-29, -90, 1], [31, -45, 1], [34.9, -56, 1], [79, -122, 0], [-55, -112.9, 1], [-42, -97, 1], [147.6, -103, 1], [160, 31, 1], [73.2, 160, 1], [-71, 150, 1], [-34, 160, 1]]) { add('skip', x, z, Math.abs(x) % 2 > 1 ? PI / 2 : -PI / 2, { gap: 1.35 }) || add('bin', x, z, R() * 6, { gap: 1.2 }); add('bin', x + (R() - .5), z + 2.4, R() * 6, { gap: 1.2 }); add('bin', x + (R() - .5), z - 2.4, R() * 6, { gap: 1.2 }); }
  for (const [x, z] of [[-105, 25], [-102, 34], [-109, 22], [-39, 32], [-33, 41], [-40, 39]]) { near('table', x, z, 1, 1.5, { gap: 1.9 }); near('chair', x, z, 2, 3, { gap: 1.7 }); }
  // building site
  for (let i = 0; i < 6; i++) { add('cone', -115.4 + i * 1.5, -134.6, 0, { gap: .8 }); add('cone', -100 + i * 1.5, -75.4, 0, { gap: .8 }); }
  for (const [x, z, y] of [[-118, -96, 0], [-131, -110, PI / 2], [-131, -120, PI / 2], [-78.5, -110, PI / 2], [-100, -96, .3], [-86, -92, 0], [-112, -82, .2], [-117, -128, 0]]) add('barrier', x, z, y); near('barrel', -92, -98, 3, 6); near('pallet', -118, -86, 4, 8); near('crate', -90, -118, 4, 8); near('barrel', -100, -112, 3, 8);
  // yard, warehouse, works
  for (const [x, z] of [[100, 54.6], [112, 51.8], [80.4, 44], [128, 56], [83, 73], [97, 74], [115, 90], [123, 94], [110, 117], [116, 117]]) { near('barrel', x, z, 2, 3, { gap: 1.5 }); near('pallet', x, z, 1, 4, { gap: 1.4 }); near('crate', x, z, 2, 4, { gap: 1.5 }); }
  for (const [x, z] of [[92, 39], [99, 42], [113, 41], [121, 20], [99, 20], [120, 38]]) { near('crate', x, z, 2, 5, { gap: 1.4 }); near('pallet', x, z, 1, 5, { gap: 1.3 }); } near('tyres', 105, 119, 0, 1); near('tyres', 112, 116.8, 3, 5, { gap: 1.4 }); near('tyres', 87, -103, 3, 7); near('tyres', 154, -157, 3, 6); near('barrel', 87, -86, 3, 5);
  // parks and quays
  for (const [x, z, y] of [[-122, 82.6, PI], [-94, 82.6, PI], [-52, 82.6, PI], [-24, 82.6, PI], [26, 82.6, PI], [52, 82.6, PI], [-94, 127.6, 0], [-52, 127.6, 0], [52, 127.6, 0], [17, -34, 0], [24.5, -22, PI], [24.5, -18, 0], [14.5, 30, PI / 2], [14.5, 41, PI / 2], [-104, -25.8, PI], [-105.8, -21, PI / 2]]) add('bench', x, z, y, { gap: 1.3 });
  for (const [x, z] of [[-120, 82], [-50, 82], [28, 82], [15, -26], [30, -12], [-88.8, -20], [-117.5, -46], [-63, -34], [65 - 2, -40], [128, -9], [147.4, 30], [30, 147.2], [-60, 147.2], [-100, 147.2], [110, 147.2], [-13.2, -100], [13.2, 20]]) add('trash', x, z, 0, { gap: 1.1 });
  for (const [x, z] of [[-134 + .9, -20], [-12.9, -50], [13, -110], [133, -12], [13, 60 + 21], [90, 147.2]]) add('mailbox', x, z, R() * 6, { gap: 1.1 });
  for (const [x, z] of [[-63.2, -14], [-13, -30], [13, -50], [-75 - 2, 12], [-13, 50], [-63, 15], [147.2, -120], [-20, 147], [20, 147], [-120, 147], [-90, -8.4], [54, -29.5]]) add('aboard', x, z, R() * 6, { gap: 1.1 });
  // outer districts
  for (const x of [196]) for (let z = -160, i = 0; z < 185; z += 30, i++) { const s = i % 2 ? 1 : -1; add('lamp', x + s * 7, z, s > 0 ? PI / 2 : -PI / 2, { gap: 1.4 }); } for (let x = -168, i = 0; x < 255; x += 32, i++) { const s = i % 2 ? 1 : -1; add('lamp', x, 196 + s * 7, s > 0 ? 0 : PI, { gap: 1.4 }); }
  for (const [x, z] of [[-60, 234], [-30, 228], [22, 214], [36, 228], [58, 214], [69, 214], [-120, 224], [140, 206], [-96, 224], [204, 234], [-168, 232]]) { near('crate', x, z, 3, 5, { gap: 1.5 }); near('pallet', x, z, 1, 5, { gap: 1.4 }); near('barrel', x, z, 2, 5, { gap: 1.5 }); }
  for (const [x, z] of [[205, 98], [252, 118], [222, 184], [208, 158], [245, 156], [236, 92]]) { near('barrel', x, z, 2, 4, { gap: 1.6 }); near('barrier', x, z, 2, 6, { gap: 1.9 }); near('tyres', x, z, 1, 4, { gap: 1.5 }); } for (let i = 0; i < 6; i++) { add('cone', 202, 112 + i * 1.5, 0, { gap: .6 }); add('cone', 246 + i * 1.6, 121.5, 0, { gap: .8 }); }
  for (const [x, z, y] of [[220, -128, PI / 2], [225, -152, -PI / 2], [236, -134, PI / 2], [241, -160, -PI / 2]]) add('bench', x, z, y, { y: 1, gap: 1.2 }); for (const [x, z] of [[225, -140], [236, -126], [241, -144], [219.8, -164]]) add('trash', x, z, 0, { y: 1, gap: 1 }); near('crate', 222.5, -132, 3, 5, { y: 1, gap: 1.5 }); near('crate', 238.5, -158, 3, 5, { y: 1, gap: 1.5 });
  for (const [x, z, y] of [[227, 8, 0], [238, 6, .4], [233, 24, 1], [228, -24, 0], [240, -8, 2]]) near('barrier', x, z, 1, 3, { gap: 1.8 }); near('tyres', 226, -10, 2, 5); near('tyres', 240, 26, 2, 5); near('table', 156, 226.4, 2, 6); near('chair', 156, 226, 4, 8, { gap: 1.6 }); near('table', 178, 226.4, 2, 6); near('chair', 178, 226, 3, 8, { gap: 1.6 });
  for (const [x, z, y] of [[236, 214, PI / 2], [236, 219, PI / 2], [152, 224, PI], [184, 224, PI], [222, 60, 0], [246, 60, 0]]) add('bench', x, z, y, { gap: 1.2 }); near('barrel', 124, 216, 3, 6, { y: -4.6 }); near('crate', 124, 232, 3, 6, { y: -4.6 }); near('crate', -92, 252, 3, 5, { y: 1, gap: 1.6 });
  // under the viaduct
  near('barrel', -178, -70, 2, 5); near('crate', -178, 0, 3, 6); near('crate', -70, -179.5, 3, 5); near('barrel', 30, -180, 2, 5); near('pallet', -120, -180, 2, 5); near('tyres', -168, -52, 2, 5);
  for (const [x, z, y] of [[-184, -48, PI / 2], [-184, -45.6, PI / 2], [-30, -182.8, 0], [-27.6, -182.8, 0], [-25.2, -182.8, 0], [116.5, 92.5, PI / 2], [-133.2 + 23, 142, 0]]) add('fence', x, z, y, { gap: 1.2 });
  for (const [x, z, y] of data.shelters) for (const o of [-1.5, 0, 1.5]) { const c = Math.cos(y), s = Math.sin(y); const p = { kind: 'pane', x: x + o * c + .62 * s, z: z - o * s + .62 * c, y: .12, yaw: y, r: .9 }; put2.push(p); (lists.pane ||= []).push(p); }
  // interleave kinds so any prefix is a balanced selection
  const out = [], q = Object.keys(lists).map(k => ({ l: lists[k], i: 0 })), tot = put2.length - first.length; for (let n = 0; n < tot; n++) { let b = null, bv = 9; for (const e of q) { const v = (e.i + .5) / e.l.length; if (e.i < e.l.length && v < bv) { bv = v; b = e; } } out.push(b.l[b.i++]); }
  return [...first, ...out];
}

export class Props {
  constructor(o) {
    const { ctx, root, mat, L, lvl, count } = o, { physics, RAPIER, quality } = ctx; Object.assign(this, { physics, RAPIER, root });
    this.K = kinds(L); this.list = placements(o).slice(0, count); this.cars = []; this.scan = 0; this.meshes = []; this.items = []; this.breakables = [];
    const by = {}; for (const p of this.list) (by[p.kind] ||= []).push(p);
    this.glassMat = new THREE.MeshStandardMaterial({ color: 0xaec4c6, roughness: .06, transparent: true, opacity: .28, depthWrite: false });
    for (const kind in by) {
      const k = this.K[kind], B = new Builder(lvl); B.force = freeBuf(); k.g(B); const m = new THREE.InstancedMesh(B.force.geometry(), k.glass ? this.glassMat : mat, by[kind].length);
      m.castShadow = !k.glass && (quality !== 'low' || ['lamp', 'crate', 'barrier'].includes(kind)); m.receiveShadow = true; m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); root.add(m); this.meshes.push(m);
      by[kind].forEach((p, i) => { const it = { k, kind, m, i, home: p, p0: new THREE.Vector3(), q0: new THREE.Quaternion(), p1: new THREE.Vector3(), q1: new THREE.Quaternion(), live: false, dirty: 2, broken: false }; this.make(it); this.items.push(it); if (k.brk) this.breakables.push(it); });
    }
    this.sprays = []; this.sync(1);
  }
  make(it) {
    const { RAPIER, physics } = this, { k, home: h } = it, D = RAPIER.RigidBodyDesc, d = k.brk ? D.fixed() : D.dynamic().setSleeping(true).setLinearDamping(.25).setAngularDamping(.5);
    d.setTranslation(h.x, h.y + .005, h.z).setRotation({ x: 0, y: Math.sin(h.yaw / 2), z: 0, w: Math.cos(h.yaw / 2) }); if (k.mass < 30) d.setCcdEnabled(false);
    it.body = physics.createRigidBody(d); const cs = k.ball ? [RAPIER.ColliderDesc.ball(k.ball).setTranslation(0, k.ball, 0)] : k.cylx ? [RAPIER.ColliderDesc.cylinder(k.cylx[1], k.cylx[0]).setTranslation(0, k.cylx[0], 0).setRotation({ x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 })] : k.cyl ? [RAPIER.ColliderDesc.cylinder(k.cyl[1], k.cyl[0]).setTranslation(0, k.cyl[1], 0)] : k.col.map(c => RAPIER.ColliderDesc.cuboid(c[0], c[1], c[2]).setTranslation(c[3], c[4], c[5]));
    const vol = !k.col ? 1 : k.col.reduce((s, c) => s + c[0] * c[1] * c[2], 0); cs.forEach((c, i) => physics.createCollider(c.setMass(!k.col ? k.mass : k.mass * k.col[i][0] * k.col[i][1] * k.col[i][2] / vol).setFriction(.6).setRestitution(.15).setCollisionGroups(GROUPS.prop), it.body));
    this.read(it); it.p0.copy(it.p1); it.q0.copy(it.q1); it.dirty = 2;
  }
  read(it) { const t = it.body.translation(), r = it.body.rotation(); it.p1.set(t.x, t.y, t.z); it.q1.set(r.x, r.y, r.z, r.w); }
  break(it, vel) {
    if (it.broken) return; it.broken = true; it.body.setBodyType(this.RAPIER.RigidBodyType.Dynamic, true); it.body.setLinearDamping(.2); it.body.setAngularDamping(.4); it.live = true;
    if (vel) it.body.setLinvel({ x: vel.x * .35, y: Math.min(3, .6 + vel.length() * .06), z: vel.z * .35 }, true); if (it.kind === 'hydrant') this.spray(it.home);
  }
  postStep(H) {
    if (--this.scan <= 0) { this.scan = 20; this.cars.length = 0; this.physics.bodies.forEach(b => { if (b.numColliders() && b.isDynamic() && (b.collider(0).collisionGroups() >>> 16) & 2) this.cars.push(b); }); }
    for (const c of this.cars) {
      if (!c.isValid()) { this.scan = 0; continue; } const lv = c.linvel(), sp = Math.hypot(lv.x, lv.y, lv.z); if (!(sp > 5.5)) continue; const t = c.translation(), r = c.rotation(), mg = sp * H * 2 + .15; Q.set(-r.x, -r.y, -r.z, r.w);
      for (const it of this.breakables) { if (it.broken) continue; const h = it.home, dx = h.x - t.x, dz = h.z - t.z; if (dx * dx + dz * dz > 25 || t.y < h.y - 1 || t.y > h.y + it.k.h) continue; if (dx * lv.x + dz * lv.z < 0) continue; V.set(dx, h.y + .4 - t.y, dz).applyQuaternion(Q); const e = it.k.r > .8 ? it.k.r * .8 : .1; if (Math.abs(V.x) < 1.05 + e + (Math.abs(V.x) > 1.3 ? 0 : mg) && Math.abs(V.z) < 2.35 + mg + e) this.break(it, V2.set(lv.x, 0, lv.z)); }
    }
    for (const it of this.items) { // only bodies that move cost anything
      const s = it.body.isSleeping() || !it.body.isDynamic(); if (s && !it.live) continue; it.p0.copy(it.p1); it.q0.copy(it.q1); if (s) { it.live = false; it.dirty = 2; continue; } it.live = true; this.read(it); it.dirty = 2;
      if (it.p1.y < -9 || !Number.isFinite(it.p1.y)) { const h = it.home; it.body.setTranslation({ x: h.x, y: -40, z: h.z }, false); it.body.setLinvel({ x: 0, y: 0, z: 0 }, false); it.body.setAngvel({ x: 0, y: 0, z: 0 }, false); it.body.sleep(); it.body.setEnabled(false); it.live = false; it.p1.set(h.x, -40, h.z); it.p0.copy(it.p1); }
    }
  }
  sync(a) { for (const it of this.items) { if (!it.dirty) continue; if (!it.live) it.dirty--; M.compose(V.lerpVectors(it.p0, it.p1, a), Q2.slerpQuaternions(it.q0, it.q1, a), ONE); it.m.setMatrixAt(it.i, M); it.m.instanceMatrix.needsUpdate = true; } }
  spray(h) {
    const n = 220, g = new THREE.BufferGeometry(), s = new Float32Array(n * 3); for (let i = 0; i < n * 3; i++) s[i] = Math.random(); g.setAttribute('position', new THREE.BufferAttribute(s, 3)); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 3, 0), 9);
    const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { t: { value: 0 }, f: { value: 1 } }, vertexShader: 'uniform float t, f; varying float a; void main(){ float k = fract(position.x + t * .75), T = k * 1.55, an = position.y * 6.283; vec2 v = vec2(cos(an), sin(an)) * (.3 + position.z * 1.5); vec3 p = vec3(v.x * T, .3 + (9.4 - position.z * 2.) * f * T - 6.75 * T * T, v.y * T); p.y = max(p.y, .05); a = (1. - k) * .5 * f; vec4 q = modelViewMatrix * vec4(p, 1.); gl_Position = projectionMatrix * q; gl_PointSize = (60. + 220. * k) / -q.z * 1.6; }', fragmentShader: 'varying float a; void main(){ float d = length(gl_PointCoord - .5); gl_FragColor = vec4(vec3(.93, .87, .82), a * smoothstep(.5, .1, d)); }' });
    const p = new THREE.Points(g, m); p.position.set(h.x, h.y, h.z); p.renderOrder = 4; this.root.add(p); this.sprays.push({ p, t: 0 });
  }
  update(dt) { for (let i = this.sprays.length - 1; i >= 0; i--) { const s = this.sprays[i]; s.t += dt; s.p.material.uniforms.t.value = s.t; s.p.material.uniforms.f.value = Math.min(1, Math.max(0, (18 - s.t) / 4)); if (s.t > 18) this.kill(i); } }
  kill(i) { const s = this.sprays[i]; this.root.remove(s.p); s.p.geometry.dispose(); s.p.material.dispose(); this.sprays.splice(i, 1); }
  reset() { while (this.sprays.length) this.kill(0); for (const it of this.items) { if (it.broken || it.live || !it.body.isEnabled() || it.p1.distanceToSquared(V.set(it.home.x, it.home.y + .005, it.home.z)) > 1e-4) { this.physics.removeRigidBody(it.body); it.broken = it.live = false; this.make(it); } } this.sync(1); }
  dispose() { while (this.sprays.length) this.kill(0); for (const it of this.items) this.physics.removeRigidBody(it.body); this.glassMat.dispose(); for (const m of this.meshes) m.dispose(); }
}
