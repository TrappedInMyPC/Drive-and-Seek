// Moving hazards. Every pose is a pure function of the shared clock, so all players see the same thing without any traffic.
import * as THREE from 'three';
import { GROUPS } from './config.js?v=mybkgbni';
import { L } from './city-tex.js?v=mybkgbni';
import { Builder, freeBuf } from './city-gfx.js?v=mybkgbni';
import * as T from './track-geom.js?v=mybkgbni';

const M = new THREE.Matrix4(), MB = new THREE.Matrix4(), Q = new THREE.Quaternion(), QB = new THREE.Quaternion(), V = new THREE.Vector3(), X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), ONE = new THREE.Vector3(1, 1, 1), UP = new THREE.Vector3(0, 1, 0), AX = new THREE.Vector3(0, 0, 1);
const TAU = Math.PI * 2, YEL = 0xf0b429, DARK = 0x26292b;

// sweeping arms (centre in track coordinates), sliding walls, giant tyres that roll across the road
export const HAZARDS = [
  { kind: 'sweeper', s: 612, u: 1.2, period: 7.5, dir: 1 }, { kind: 'sweeper', s: 1448, u: 1.2, period: 8.5, dir: -1 },
  { kind: 'slider', s: 346, u: 0, amp: 8, period: 11, ph: 0 }, { kind: 'slider', s: 789, u: 0, amp: 8, period: 13, ph: 2 }, { kind: 'slider', s: 1577, u: 0, amp: 8, period: 12, ph: 4 },
  { kind: 'tyre', s: 158, u: -.5, amp: 9.5, period: 10, ph: 1 }, { kind: 'tyre', s: 958, u: -.5, amp: 9.5, period: 9, ph: 3 }, { kind: 'tyre', s: 1206, u: -.5, amp: 9.5, period: 11, ph: 5 },
];
export const TYRE = { r: 1.7, w: 1.15 };
export const ARM = { len: 6.2 };

export function pose(h, clock, p, q) { // position on the surface + orientation at a given time
  const w = TAU / h.period, u = h.kind === 'sweeper' ? h.u : h.u + h.amp * Math.sin(w * clock + h.ph), f = T.surfaceFrame(h.s, u);
  X.fromArray(f.X); Y.fromArray(f.Y); Z.fromArray(f.Z); MB.makeBasis(X, Y, Z); q.setFromRotationMatrix(MB); p.fromArray(f.p);
  if (h.kind === 'sweeper') q.multiply(QB.setFromAxisAngle(UP, h.dir * w * clock)); else if (h.kind === 'tyre') { p.addScaledVector(Y, TYRE.r + .02); q.multiply(QB.setFromAxisAngle(AX, -(u - h.u) / TYRE.r)); }
  return u;
}

const SHAPES = {
  sweeper(B) { const { len } = ARM, m = (t, o) => ({ L: L.metal, t, skip: '', ...o }); B.cyl(0, 0, 0, 1.05, .22, 16, { L: L.concrete, t: 0xc9c2b2 }); B.cyl(0, .22, 0, .5, 1.25, 14, m(YEL)); B.cyl(0, 1.47, 0, .62, .16, 14, m(DARK)); B.cyl(0, 1.63, 0, .16, .3, 8, { L: L.lamp, t: 0xffb43c, lamp: 1.8 }); const n = 8; for (const s of [-1, 1]) for (let i = 0; i < n; i++) { const a = .45 + (len - .45) * i / n, b = .45 + (len - .45) * (i + 1) / n; B.box(s > 0 ? a : -b, .5, -.27, s > 0 ? b : -a, 1.08, .27, { L: L.paint, t: i % 2 ? DARK : YEL, skip: '' }); } for (const s of [-1, 1]) { B.cyl(s * len, .4, 0, .42, .78, 12, { L: L.asphalt, t: 0x5a5a5c }); B.beam([s * .5, 1.4, 0], [s * len * .72, 1.08, 0], .09, .09, m(0x6b7072)); } },
  slider(B) { const w = 3.4; for (const s of [-1, 1]) B.box(s * 2.4 - .5, .12, -.62, s * 2.4 + .5, .34, .62, { L: L.metal, t: DARK, skip: '' }); B.wedge([[-w, 1.35, .22], [w, 1.35, .22], [w, 1.35, -.22], [-w, 1.35, -.22]], .3, { L: L.plaster, t: 0xe2dccd }); for (let i = 0; i < 8; i++) { const a = -w + i * .85; for (const s of [-1, 1]) B.box(a, .55, s > 0 ? .22 : -.27, a + .85, 1.15, s > 0 ? .27 : -.22, { L: L.paint, t: i % 2 ? YEL : DARK, skip: '' }); } for (const s of [-1, 1]) { B.box(s * (w - .1) - .07, 1.35, -.07, s * (w - .1) + .07, 1.8, .07, { L: L.metal, t: 0x4a5052, skip: '' }); B.box(s * (w - .1) - .16, 1.8, -.12, s * (w - .1) + .16, 2.08, .12, { L: L.lamp, t: 0xffb43c, lamp: 1.9, skip: '' }); } },
  tyre(B) { // axis along local z
    const seg = 26, { r, w } = TYRE, h = w / 2, dir = (a) => [Math.cos(a), Math.sin(a)]; const ring = (r0, z0, r1, z1, lay, t, alt) => { for (let i = 0; i < seg; i++) { const [c, s] = dir(i / seg * TAU), [d, e] = dir((i + 1) / seg * TAU), P = [[c * r1, s * r1, z1], [d * r1, e * r1, z1], [d * r0, e * r0, z0], [c * r0, s * r0, z0]]; B.poly(P, [[0, 0], [1, 0], [1, 1], [0, 1]], lay, { t: alt && i % 2 ? alt : t }); } };
    ring(r, h * .62, r, -h * .62, L.asphalt, 0x7a7a7c, 0x48484a); ring(r * .93, h, r, h * .62, L.asphalt, 0x606062, 0x48484a); ring(r, -h * .62, r * .93, -h, L.asphalt, 0x606062, 0x48484a); ring(r * .56, h * .92, r * .93, h, L.asphalt, 0x525254); ring(r * .93, -h, r * .56, -h * .92, L.asphalt, 0x525254); ring(r * .72, h * 1.0, r * .84, h * 1.02, L.paint, 0xe6dcc0); ring(r * .84, -h * 1.02, r * .72, -h, L.paint, 0xe6dcc0);
    ring(r * .5, h * .3, r * .56, h * .92, L.metal, 0xa7a59b); ring(r * .56, -h * .92, r * .5, -h * .3, L.metal, 0xa7a59b); ring(.004, h * .3, r * .5, h * .3, L.metal, 0xc9b27a, 0x5a5c5a); ring(r * .5, -h * .3, .004, -h * .3, L.metal, 0xc9b27a, 0x5a5c5a);
  },
};

export class Hazards {
  constructor(ctx, root, mat, B0) {
    const { physics, RAPIER } = ctx; this.physics = physics; this.clock = null; this.bodies = []; this.live = []; this.meshes = []; const D = RAPIER.ColliderDesc, by = {};
    HAZARDS.forEach((h) => { const list = by[h.kind] ||= []; const it = { h, i: list.length }; list.push(it); pose(h, 0, V, Q);
      const b = it.body = physics.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(V.x, V.y, V.z).setRotation({ x: Q.x, y: Q.y, z: Q.z, w: Q.w }));
      const cs = h.kind === 'sweeper' ? [D.cuboid(ARM.len, .32, .3).setTranslation(0, .78, 0), D.cylinder(.8, .52).setTranslation(0, .8, 0), D.cylinder(.4, .43).setTranslation(ARM.len, .78, 0), D.cylinder(.4, .43).setTranslation(-ARM.len, .78, 0)] : h.kind === 'slider' ? [D.cuboid(3.4, .62, .3).setTranslation(0, .74, 0)] : [D.cylinder(TYRE.w / 2, TYRE.r).setRotation({ x: Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 })];
      for (const c of cs) physics.createCollider(c.setFriction(h.kind === 'tyre' ? .5 : .3).setRestitution(.1).setCollisionGroups(GROUPS.world), b); b.userData = { hazard: h.kind }; this.bodies.push(it);
      this.live.push(it.info = { kind: h.kind, position: V.clone().addScaledVector(Y, h.kind === 'tyre' ? 0 : .8), velocity: new THREE.Vector3(), radius: h.kind === 'sweeper' ? ARM.len + .5 : h.kind === 'slider' ? 3.6 : 1.9 }); });
    if (root) for (const kind in by) { const B = new Builder(B0.lvl); B.force = freeBuf(); SHAPES[kind](B); const m = new THREE.InstancedMesh(B.force.geometry(), mat, by[kind].length); m.castShadow = m.receiveShadow = true; m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); root.add(m); for (const it of by[kind]) it.m = m; this.meshes.push(m); }
    this.sync(1);
  }
  preStep(H, clock) {
    if (!Number.isFinite(clock)) return; const jump = this.clock === null || Math.abs(clock - this.clock - H) > .5; this.prev = jump ? clock : this.clock; this.clock = clock;
    for (const { h, body, info } of this.bodies) {
      pose(h, clock, V, Q); const q = { x: Q.x, y: Q.y, z: Q.z, w: Q.w }, up = h.kind === 'tyre' ? 0 : .8, px = V.x + Y.x * up, py = V.y + Y.y * up, pz = V.z + Y.z * up;
      if (jump) { body.setTranslation(V, true); body.setRotation(q, true); info.velocity.set(0, 0, 0); } else info.velocity.set((px - info.position.x) / H, (py - info.position.y) / H, (pz - info.position.z) / H);
      body.setNextKinematicTranslation(V); body.setNextKinematicRotation(q); info.position.set(px, py, pz);
    }
  }
  sync(a) { const c = this.clock === null ? 0 : this.prev + (this.clock - this.prev) * a; for (const { h, m, i } of this.bodies) { if (!m) return; pose(h, c, V, Q); m.setMatrixAt(i, M.compose(V, Q, ONE)); m.instanceMatrix.needsUpdate = true; } }
  dispose() { for (const { body } of this.bodies) this.physics.removeRigidBody(body); for (const m of this.meshes) m.dispose(); }
}
