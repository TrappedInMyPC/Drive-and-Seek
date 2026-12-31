// Things in the city that move by themselves. Every pose is a pure function of the shared clock.
import * as THREE from 'three';
import { GROUPS, clamp, H as STEP } from './config.js?v=myc716i1';
import { Builder, freeBuf } from './city-gfx.js?v=myc716i1';
import { BALL } from './city-east.js?v=myc716i1';

const T0 = new THREE.Vector3(), M = new THREE.Matrix4(), ONE = new THREE.Vector3(1, 1, 1), Y = new THREE.Vector3(0, 1, 0), X = new THREE.Vector3(1, 0, 0), Q0 = new THREE.Quaternion(), Q1 = new THREE.Quaternion();
const mod = (a, n) => ((a % n) + n) % n, ss = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };

// ---- drawbridge: 28 s down, 5 s rising, 14 s up, 5 s falling -----------------------------------------
export const BRIDGE = { x: -70, z0: 85.5, z1: 124.5, down: 28, move: 5, up: 14, max: 50 * Math.PI / 180, cycle: 52 };
export function bridgeAngle(clock) { const t = mod(clock, BRIDGE.cycle), { down, move, up, max } = BRIDGE; return t < down ? 0 : t < down + move ? max * ss((t - down) / move) : t < down + move + up ? max : max * (1 - ss((t - down - move - up) / move)); }
const armDown = clock => { const t = mod(clock, BRIDGE.cycle); return t < 24.5 ? 1 - ss(t / 1.6) : ss((t - 24.5) / 2); };
const bridgeOpen = clock => mod(clock, BRIDGE.cycle) < 24.5;

// ---- bus routes: anticlockwise rings, driving on the right, so neighbours always meet in opposite lanes --
export const BUS_T = 96;
const O = 2.9, ROUTES = [ // west x, east x, north z, south z, cruise, stops (fraction of lap), offset seconds
  { w: -140 - O, e: -70 + O, n: -70 - O, s: 70 + O, v: 9, stops: [.12, .40, .63, .88], off: 20 },
  { w: -8.3, e: 70 + O, n: -140 - O, s: 0 + O, v: 9, stops: [.2, .47, .8], off: 20 },
  { w: -70 - O, e: 8.3, n: -140 - O, s: 70 + O, v: 10, stops: [.3, .72], off: 20 },
  { w: 70 - O, e: 140 + O, n: 0 - O, s: 140 + O, v: 9, stops: [.16, .55, .84], off: 20 },
  { w: 140 - O, e: 196 + O, n: -65 - O, s: 196 + O, v: 11, stops: [.26, .7], off: 20 },
];
function makeRoute(r) {
  const R = 9.5, pts = [], arc = (cx, cz, a0) => { for (let i = 0; i <= 10; i++) { const a = a0 + i / 10 * Math.PI / 2; pts.push([cx + Math.cos(a) * R, cz - Math.sin(a) * R]); } };
  arc(r.e - R, r.n + R, 0); arc(r.w + R, r.n + R, Math.PI / 2); arc(r.w + R, r.s - R, Math.PI); arc(r.e - R, r.s - R, Math.PI * 1.5); pts.push(pts[0]);
  const cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])); const len = cum[cum.length - 1];
  const at = s => { s = mod(s, len); let lo = 0, hi = cum.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= s) lo = m; else hi = m; } const t = (s - cum[lo]) / (cum[hi] - cum[lo]); return [pts[lo][0] + (pts[hi][0] - pts[lo][0]) * t, pts[lo][1] + (pts[hi][1] - pts[lo][1]) * t]; };
  const lane = R * Math.PI / 2, bends = [0, 1, 2, 3].map(i => cum[i * 11]), stops = r.stops.map(f => f * len);
  for (let i = 0; i < stops.length; i++) for (const b of bends) if (stops[i] > b - 14 && stops[i] < b + lane + 14) stops[i] = b + lane + 14; // stop on straights
  // speed limit along the lap, then accel/brake passes; stops are zeros
  const ds = .5, n = Math.round(len / ds), v = new Float32Array(n + 1); for (let i = 0; i <= n; i++) { const s = i / n * len; v[i] = r.v; for (const b of bends) if (s > b - 4 && s < b + lane + 5 || s < b + lane + 5 - len) v[i] = Math.min(v[i], 5.6); }
  const si = stops.map(s => Math.round(s / len * n)); for (const i of si) v[i] = .0; const st = len / n; for (let p = 0; p < 2; p++) { for (let i = 1; i <= n; i++) v[i] = Math.min(v[i], Math.sqrt(v[i - 1] ** 2 + 2 * 1.5 * st)); v[0] = Math.min(v[0], v[n]); for (let i = n - 1; i >= 0; i--) v[i] = Math.min(v[i], Math.sqrt(v[i + 1] ** 2 + 2 * 1.9 * st)); v[n] = Math.min(v[n], v[0]); }
  const t = new Float32Array(n + 1); let drive = 0; for (let i = 1; i <= n; i++) { drive += st / Math.max(.25, (v[i] + v[i - 1]) / 2); } const dwell = Math.max(2, (BUS_T - drive) / si.length); let a = 0; const key = [[0, 0]]; for (let i = 1; i <= n; i++) { a += st / Math.max(.25, (v[i] + v[i - 1]) / 2); key.push([a, i * st]); if (si.includes(i)) { a += dwell; key.push([a, i * st]); } } const k = BUS_T / a;
  const tab = new Float32Array(BUS_T * 20 + 1); let j = 0; for (let i = 0; i < tab.length; i++) { const w = i / 20; while (j < key.length - 2 && key[j + 1][0] * k < w) j++; const p = key[j], q = key[j + 1], d = (q[0] - p[0]) * k; tab[i] = p[1] + (q[1] - p[1]) * clamp(d ? (w - p[0] * k) / d : 1, 0, 1); }
  return { len, at, off: r.off, dwell, s(clock) { const c = clock + r.off, w = mod(c, BUS_T) * 20, i = Math.min(tab.length - 2, w | 0); return Math.floor(c / BUS_T) * len + tab[i] + (tab[i + 1] - tab[i]) * (w - i); } };
}
export const ROUTE = ROUTES.map(makeRoute);
// centre, heading and odometer: both axles follow the lane, so the body cuts the corner like a real bus
export function busPose(i, clock, out = {}) { const r = ROUTE[i], s = r.s(clock), f = r.at(s + 2.9), b = r.at(s - 2.9), dx = f[0] - b[0], dz = f[1] - b[1]; out.x = (f[0] + b[0]) / 2; out.z = (f[1] + b[1]) / 2; out.yaw = Math.atan2(-dx, -dz); out.s = s; return out; }
export const ballAngle = clock => BALL.amp * Math.sin(BALL.w * clock);

function busGeo(B, L) {
  const m = (t, o) => ({ L: L.paint, t, skip: '', ...o }), g = { L: L.glassA, t: 0xffffff, skip: '' };
  B.box(-1.25, .42, -5.6, 1.25, 1.45, 5.6, m(0xffffff)); B.box(-1.25, 2.55, -5.6, 1.25, 3.0, 5.6, m(0xffffff)); B.box(-1.22, 1.45, -5.55, 1.22, 2.55, 5.55, { ...g, f: { t: 0, b: 0, e: { fit: [1.4, 1.35] }, w: { fit: [1.4, 1.35] }, n: { uv: [0, .32, .5, .7] }, s: { uv: [0, .32, .5, .7] } } });
  for (const s of [-1, 1]) { for (let i = 0; i <= 8; i++) { const z = -5.6 + i * 1.4; B.box(s * 1.25 - .02, 1.45, z - .05, s * 1.25 + .02, 2.55, z + .05, m(0x4a5250)); } B.box(s * 1.262 - .012, .78, -5.6, s * 1.262 + .012, .96, 5.6, { L: L.paint, t: 0x55635c }); B.box(s * 1.235 - .01, 2.3, -5.3, s * 1.235 + .01, 2.5, 5.3, { L: L.lamp, t: 0xffd9a0, lamp: 1.1, skip: '' }); // lit saloon
    B.box(s * .82 - .2, .66, -5.66, s * .82 + .2, .9, -5.58, { L: L.lamp, t: 0xffe9c8, lamp: 1.3, skip: '' }); B.box(s * 1 - .12, .8, 5.58, s * 1 + .12, 1.1, 5.64, { L: L.lamp, t: 0xb0743c, lamp: .7, skip: '' }); B.beam([s * 1.2, 2.5, -5.6], [s * 1.5, 2.2, -5.95], .05, .05, m(0x2f3436)); B.box(s * 1.5 - .1, 1.75, -6.02, s * 1.5 + .1, 2.2, -5.92, m(0x2f3436)); }
  for (const z of [-4.7, .4]) B.box(1.255, .5, z - .6, 1.285, 2.45, z + .6, { L: L.glassA, t: 0xffffff, skip: '', f: { e: { uv: [0, .04, 1, .7] } } }); // doors on the kerb side
  B.box(-.95, 2.62, -5.66, .95, 2.92, -5.6, { L: L.lamp, t: 0xe0b060, lamp: .55, skip: '' }); B.box(-1.15, 3, -5.2, 1.15, 3.12, 5.2, m(0xe6e2d6)); B.box(-.8, 3.12, -3.4, .8, 3.36, -1.4, m(0xb9b8b0)); B.box(-.8, 3.12, 1.6, .8, 3.36, 3.9, m(0xb9b8b0)); B.box(-1.27, .34, -5.68, 1.27, .6, -5.4, m(0x3c4244)); B.box(-1.27, .34, 5.4, 1.27, .6, 5.68, m(0x3c4244)); B.box(-1.1, .3, -5, 1.1, .45, 5, m(0x2a2d2e)); B.box(-.75, 1.05, 5.6, .75, 1.38, 5.63, { L: L.corr, t: 0x8a8d88, skip: '' });
  for (const s of [-1, 1]) for (const z of [-3.7, 3.4]) B.box(s * 1.25 - .015, .42, z - .62, s * 1.25 + .015, 1.12, z + .62, m(0x24282a)); // arches
}
function wheelGeo(B, L) { const seg = 14, w = .29, r = .5; for (const [R, x0, x1, t, l] of [[r, -w / 2, w / 2, 0x4a4a4c, L.asphalt], [.29, -w / 2 - .012, w / 2 + .012, 0xa7a59c, L.metal]]) { const c = i => [Math.cos(i / seg * 6.2832) * R, Math.sin(i / seg * 6.2832) * R]; for (let i = 0; i < seg; i++) { const [y0, z0] = c(i), [y1, z1] = c(i + 1); B.poly([[x1, y0, z0], [x1, y1, z1], [x0, y1, z1], [x0, y0, z0]], [[0, 0], [1, 0], [1, 1], [0, 1]], l, { t }); } for (const s of [0, 1]) { const x = s ? x1 : x0, P = []; for (let i = 0; i < seg; i++) { const [y, z] = c(s ? i : seg - i); P.push([x, y, z]); } B.poly(P, P.map(p => [p[1], p[2]]), l, { t }); } } for (let i = 0; i < 5; i++) { const a = i / 5 * 6.283; B.box(-w / 2 - .03, Math.cos(a) * .17 - .03, Math.sin(a) * .17 - .03, w / 2 + .03, Math.cos(a) * .17 + .03, Math.sin(a) * .17 + .03, { L: L.metal, t: 0x55585a, skip: '' }); } }
const LEAF = 19.48; // tip to hinge; the two tips leave a 4 cm joint
function leafGeo(B, L) { // hinge at the origin, deck runs along -z, driving surface at y = 0
  const s = (t, o) => ({ L: L.metal, t, skip: '', ...o }); B.box(-6, -.3, -LEAF, 6, 0, 0, { L: L.metal, t: 0x747a78, skip: '', f: { t: { L: L.asphalt, t: 0xb4b2b0 } } });
  for (const x of [-5.7, -2, 2, 5.7]) B.wedge([[x - .16, -.28, 0], [x + .16, -.28, 0], [x + .16, -.28, -LEAF + .1], [x - .16, -.28, -LEAF + .1]], { th: .38 }, s(0x5f6b68)); for (let z = -2; z > -LEAF; z -= 3.4) B.box(-5.7, -.6, z - .1, 5.7, -.3, z + .1, s(0x5f6b68));
  for (const x of [-5.95, 5.75]) { B.box(x, 0, -LEAF, x + .2, .95, 0, { L: L.metal, t: 0x8c948e, skip: '' }); B.box(x - .04, .95, -LEAF, x + .24, 1.05, 0, s(0xc9bd8a)); for (let z = -1.6; z > -LEAF; z -= 2.6) B.box(x - .05, .05, z - .1, x + .25, .95, z + .1, s(0x6c7672)); }
  for (let i = 0; i < 16; i++) B.box(-5.7 + i * .72, .003, -LEAF, -5.34 + i * .72, .012, -LEAF + .5, { L: L.paint, t: i % 2 ? 0x2e3032 : 0xe0aa38, skip: 'b' }); for (let z = -1.5; z > -LEAF + 3; z -= 6) B.box(-.08, .003, z - 3, .08, .012, z, { L: L.paint, t: 0xdcd8cc, skip: 'b' });
  for (const x of [-5.85, 5.85]) for (const z of [-LEAF + .3, -8]) B.box(x - .12, 1.05, z - .12, x + .12, 1.25, z + .12, { L: L.lamp, t: 0xffb648, lamp: 1.4, skip: '' });
}
function armGeo(B, L) { B.box(-.12, -.12, -.12, .5, .5, .12, { L: L.metal, t: 0x3c4244, skip: '' }); for (let i = 0; i < 9; i++) B.box(-i * .62 - .62, -.08, -.05, -i * .62, .1, .05, { L: L.paint, t: i % 2 ? 0x33363a : 0xe8c25a, skip: '' }); B.box(-5.3, -.2, -.08, -5.12, .12, .08, { L: L.lamp, t: 0xffb040, lamp: 1.6, skip: '' }); }
function ballGeo(B, L, lvl) { // pivot at the origin
  const { len, r } = BALL, n = lvl ? 14 : 9; for (let j = 0; j < n; j++) for (let i = 0; i < n * 2; i++) { const p = (i, j) => { const a = i / (n * 2) * 6.2832, b = j / n * Math.PI; return [Math.sin(b) * Math.cos(a) * r, Math.cos(b) * r - len, -Math.sin(b) * Math.sin(a) * r]; }; const q = [p(i, j + 1), p(i + 1, j + 1), p(i + 1, j), p(i, j)]; const c = q.filter((v, k) => k < 2 || j > 0); B.poly(j === n - 1 ? [q[0], q[2], q[3]] : c, (j === n - 1 ? [0, 1, 2] : c.map((_, k) => k)).map(k => [(k % 3 ? 1 : 0) * .3, (k > 1 ? 1 : 0) * .3]), L.rust, { t: 0x5f5c58 }); }
  B.cyl(0, -len + r - .06, 0, .34, .4, 10, { L: L.metal, t: 0x44474a }); for (let y = -len + r + .3, k = 0; y < 0; y += .42, k++) { const a = k % 2 ? .13 : .05, b = k % 2 ? .05 : .13; B.box(-a, y, -b, a, y + .5, b, { L: L.metal, t: 0x4e5153, skip: 'tb' }); }
}

export class Hazards {
  constructor({ ctx, root, mat, L, lvl }) {
    const { physics, RAPIER } = this.ctx = ctx; this.root = root; this.parts = []; this.meshes = []; this.list = []; this.carriers = []; this.arms = []; this.last = null; this.clock = 0;
    const D = RAPIER.ColliderDesc, geo = f => { const B = new Builder(lvl); B.noCol = true; B.force = freeBuf(); B.env = null; f(B, L, lvl); return B.force.geometry(); };
    const inst = (f, n, cast = true) => { const m = new THREE.InstancedMesh(geo(f), mat, n); m.castShadow = cast; m.receiveShadow = true; m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); root.add(m); this.meshes.push(m); return m; };
    const part = (mesh, i, pose, cols, fr = .9) => { const body = physics.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased()); for (const c of cols) physics.createCollider(c.setFriction(fr).setRestitution(.05).setCollisionGroups(GROUPS.world), body); const p = { mesh, i, pose, body, p: new THREE.Vector3(), q: new THREE.Quaternion(), p0: new THREE.Vector3(), q0: new THREE.Quaternion() }; this.parts.push(p); return p; };
    const haz = (kind, radius, o) => { const h = { kind, position: new THREE.Vector3(), velocity: new THREE.Vector3(), radius, ...o }; this.list.push(h); return h; };
    // buses
    const bm = inst(busGeo, ROUTE.length); this.wm = inst(wheelGeo, ROUTE.length * 4, false); this.bp = ROUTE.map(() => ({})); this.bp0 = ROUTE.map(() => ({})); const tone = [0xc2b58c, 0x8f9f94, 0xb8b4a8, 0xa8987a, 0x7f8f96];
    bm.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(ROUTE.length * 3), 3); tone.forEach((t, i) => bm.setColorAt(i, new THREE.Color(t)));
    ROUTE.forEach((_, i) => { const o = this.bp[i], h = haz('bus', 5.8, { id: i }); const p = part(bm, i, (c, P, Q) => { busPose(i, c, o); P.set(o.x, .02, o.z); Q.setFromAxisAngle(Y, o.yaw); }, [D.cuboid(1.25, 1.36, 5.62).setTranslation(0, 1.68, 0), D.cuboid(.8, .12, 1).setTranslation(0, 3.24, -2.4), D.cuboid(.8, .12, 1.15).setTranslation(0, 3.24, 2.75)]); p.haz = h; h.body = p.body; this.carriers.push({ kind: 'bus', body: p.body }); });
    // drawbridge leaves and barrier arms
    const lm = inst(leafGeo, 2), am = inst(armGeo, 2), half = LEAF / 2;
    const bh = this.bridgeHaz = haz('bridge', 0, { angle: 0, moving: false, warning: false }); bh.position.set(BRIDGE.x, 1, 105);
    [[BRIDGE.z0, 1], [BRIDGE.z1, -1]].forEach(([z, s], i) => { const yaw = s > 0 ? Math.PI : 0; const p = part(lm, i, (c, P, Q) => { P.set(BRIDGE.x, 0, z); Q.setFromAxisAngle(Y, yaw).multiply(Q1.setFromAxisAngle(X, bridgeAngle(c))); }, [D.cuboid(6, .33, half).setTranslation(0, -.33, -half), D.cuboid(.13, .52, half).setTranslation(-5.85, .52, -half), D.cuboid(.13, .52, half).setTranslation(5.85, .52, -half)], 1); this.carriers.push({ kind: 'bridge', body: p.body });
      const arm = part(am, i, (c, P, Q) => { P.set(BRIDGE.x + s * -6.5, 1.05, z - s * 5.4); Q.setFromAxisAngle(Y, s > 0 ? Math.PI : 0).multiply(Q1.setFromAxisAngle(new THREE.Vector3(0, 0, 1), -(1 - armDown(c)) * 1.42)); if (arm.swing) Q.premultiply(Q1.setFromAxisAngle(Y, arm.dir * arm.swing * 1.35)); }, [D.cuboid(2.7, .09, .06).setTranslation(-2.75, 0, 0)]); arm.swing = 0; arm.dir = 1; arm.hold = 0; arm.side = s; this.arms.push(arm); });
    this.cars = []; this.scan = 0;
    // wrecking ball
    const wm = inst(ballGeo, 1), wb = haz('ball', BALL.r, {}); const p = part(wm, 0, (c, P, Q) => { P.set(BALL.x, BALL.y, BALL.z); Q.setFromAxisAngle(X, ballAngle(c)); }, [D.ball(BALL.r).setTranslation(0, -BALL.len, 0), D.cuboid(.1, (BALL.len - BALL.r) / 2, .1).setTranslation(0, -(BALL.len - BALL.r) / 2, 0)]); p.haz = wb; wb.body = p.body;
    // flashing amber beacons on the bridge houses
    this.beacon = new THREE.InstancedMesh(new THREE.BoxGeometry(.34, .34, .34), new THREE.MeshBasicMaterial({ color: 0x5a4420 }), 4); [[-6.9, BRIDGE.z0 - 5.4], [6.9, BRIDGE.z0 - 5.4], [-6.9, BRIDGE.z1 + 5.4], [6.9, BRIDGE.z1 + 5.4]].forEach(([x, z], i) => this.beacon.setMatrixAt(i, M.makeTranslation(BRIDGE.x + x, 3.1, z))); root.add(this.beacon); this.meshes.push(this.beacon);
    this.preStep(STEP, 0); this.sync(1);
  }
  preStep(H, clock) {
    if (!Number.isFinite(clock)) return; const jump = this.last === null || Math.abs(clock - this.last - H) > .5; this.last = this.clock = clock;
    for (let i = 0; i < this.bp.length; i++) this.bp0[i].s = this.bp[i].s;
    this.swingArms(H);
    for (const p of this.parts) {
      p.p0.copy(p.p); p.q0.copy(p.q); p.pose(clock, p.p, p.q); if (jump) { p.p0.copy(p.p); p.q0.copy(p.q); p.body.setTranslation(p.p, true); p.body.setRotation(p.q, true); }
      p.body.setNextKinematicTranslation(p.p); p.body.setNextKinematicRotation(p.q);
      if (p.haz) { const h = p.haz; if (h.kind === 'bus') { h.position.copy(p.p).setY(1.5); if (jump) h.velocity.set(0, 0, 0); else h.velocity.copy(p.p).sub(p.p0).divideScalar(H); } else { T0.set(0, -BALL.len, 0).applyQuaternion(p.q).add(p.p); if (jump) h.velocity.set(0, 0, 0); else h.velocity.copy(T0).sub(h.position).divideScalar(H); h.position.copy(T0); } }
    }
    if (jump) this.bp.forEach((b, i) => { this.bp0[i].s = b.s; });
    const b = this.bridgeHaz, t = mod(clock, BRIDGE.cycle), a = bridgeAngle(clock); b.angle = a; b.moving = t > 28 && t < 33 || t > 47; b.warning = t > 24.5; b.radius = a > .03 ? 13 : 0;
  }
  swingArms(H) { // a car at speed knocks the barrier arm aside on its spring instead of being stopped dead
    if (--this.scan <= 0) { this.scan = 20; this.cars.length = 0; this.ctx.physics.bodies.forEach(b => { if (b.isDynamic() && b.numColliders() && (b.collider(0).collisionGroups() >>> 16) & 2) this.cars.push(b); }); }
    for (const a of this.arms) {
      const px = a.p.x + a.side * 2.7, pz = a.p.z; for (const c of this.cars) { if (!c.isValid()) { this.scan = 0; continue; } const t = c.translation(); if (Math.abs(t.x - px) > 4.6 || Math.abs(t.z - pz) > 6 || t.y > 3 || t.y < -1) continue; const v = c.linvel(), d = pz - t.z; if (Math.abs(v.z) > 6 && d * v.z > -3 && Math.abs(d) < 2.7 + Math.abs(v.z) * .06) { if (!a.hold) a.dir = -Math.sign(v.z) * a.side; a.hold = 2.5; } }
      a.hold = Math.max(0, a.hold - H); a.swing += ((a.hold > 0 ? 1 : 0) - a.swing) * (1 - Math.exp(-(a.hold > 0 ? 26 : 3) * H)); if (a.swing < .002) a.swing = 0; const solid = a.swing < .05 && !a.hold, col = a.body.collider(0); if (col.isEnabled() !== solid) col.setEnabled(solid);
    }
  }
  sync(a) {
    for (const p of this.parts) p.mesh.setMatrixAt(p.i, M.compose(T0.lerpVectors(p.p0, p.p, a), Q0.slerpQuaternions(p.q0, p.q, a), ONE));
    this.bp.forEach((b, i) => { const p = this.parts[i], base = T0.lerpVectors(p.p0, p.p, a), s = b.s + ((this.bp0[i].s ?? b.s) - b.s) * (1 - a); Q0.slerpQuaternions(p.q0, p.q, a); [[-1.11, -3.7], [1.11, -3.7], [-1.11, 3.4], [1.11, 3.4]].forEach(([x, z], k) => { const v = new THREE.Vector3(x, .48, z).applyQuaternion(Q0).add(base); Q1.setFromAxisAngle(X, -(s / .5 % 6.283185)); this.wm.setMatrixAt(i * 4 + k, M.compose(v, Q1.premultiply(Q0), ONE)); }); });
    for (const m of this.meshes) if (m !== this.beacon) m.instanceMatrix.needsUpdate = true;
    this.beacon.material.color.setHex(this.bridgeHaz.warning && this.clock * 2.2 % 1 < .5 ? 0xffb23c : 0x4a3a20);
  }
  dispose() { for (const p of this.parts) this.ctx.physics.removeRigidBody(p.body); for (const m of this.meshes) { this.root.remove(m); m.geometry.dispose(); m.dispose(); } this.beacon.material.dispose(); this.parts.length = this.list.length = this.carriers.length = 0; }
}

export function bridgeEdges(graph) { // which graph edges run over the moving leaves
  const s = new Set(); graph.edges.forEach(([a, b], i) => { const A = graph.nodes[a], C = graph.nodes[b], on = Math.abs(A[0] - BRIDGE.x) < 6 && Math.abs(C[0] - BRIDGE.x) < 6 && A[1] > -.6 && C[1] > -.6; if (on && Math.min(A[2], C[2]) < BRIDGE.z1 && Math.max(A[2], C[2]) > BRIDGE.z0) s.add(i); });
  return { set: s, open: (i, c) => !s.has(i) || bridgeOpen(c), next: (i, c) => { if (!s.has(i) || bridgeOpen(c)) return 0; return BRIDGE.cycle - mod(c, BRIDGE.cycle); } };
}
