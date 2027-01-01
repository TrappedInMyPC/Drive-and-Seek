// Loose things on the speedway: cones, barrels, crates, tyre stacks, plastic barriers and straw bales. Asleep until hit, drawn instanced.
import * as THREE from 'three';
import { GROUPS } from './config.js?v=mycf5zzp';
import { L } from './city-tex.js?v=mycf5zzp';
import { Builder, freeBuf } from './city-gfx.js?v=mycf5zzp';
import * as T from './track-geom.js?v=mycf5zzp';

const V = new THREE.Vector3(), Q = new THREE.Quaternion(), QY = new THREE.Quaternion(), M = new THREE.Matrix4(), ONE = new THREE.Vector3(1, 1, 1), UP = new THREE.Vector3(0, 1, 0), N = new THREE.Vector3();
const metal = (t, o) => ({ L: L.metal, t, ...o }), wood = (t, o) => ({ L: L.wood, t, skip: '', ...o }), pl = (t, o) => ({ L: L.plaster, t, ...o });
const KINDS = { // mass, clear radius, boxes [hx,hy,hz,cx,cy,cz] or cyl [r,halfHeight]
  cone: { mass: 4, r: .3, col: [[.2, .04, .2, 0, .04, 0], [.11, .3, .11, 0, .38, 0]], g(B) { B.box(-.24, 0, -.24, .24, .05, .24, { L: L.asphalt, t: 0x707070, skip: '' }); B.cyl(0, .05, 0, .165, .25, 9, pl(0xd9903f, { r1: .12, noCap: 1 })); B.cyl(0, .3, 0, .12, .15, 9, pl(0xe6e2d8, { r1: .085, noCap: 1 })); B.cyl(0, .45, 0, .085, .27, 9, pl(0xd9903f, { r1: .03 })); } },
  barrel: { mass: 32, r: .4, cyl: [.31, .46], g(B) { B.cyl(0, 0, 0, .29, .92, 13, metal(0xb8893a)); for (const y of [.02, .3, .6, .87]) B.cyl(0, y, 0, .31, .05, 13, metal(0x6b5a3a, { noCap: y < .8 })); } },
  crate: { mass: 24, r: .6, col: [[.45, .45, .45, 0, .45, 0]], cast: 1, g(B) { B.box(-.43, .02, -.43, .43, .88, .43, wood(0xc3b8a4)); for (const y of [0, .8]) for (const [a, b, c, d] of [[-.45, -.45, .45, -.42], [-.45, .42, .45, .45], [-.45, -.45, -.42, .45], [.42, -.45, .45, .45]]) B.box(a, y, b, c, y + .1, d, wood(0xa89a84)); for (const s of [-1, 1]) { B.beam([-.4, .1, s * .44], [.4, .8, s * .44], .03, .09, wood(0xa89a84)); B.beam([s * .44, .1, -.4], [s * .44, .8, .4], .03, .09, wood(0xa89a84)); } } },
  tyres: { mass: 42, r: .45, cyl: [.38, .4], cast: 1, g(B) { for (let i = 0; i < 3; i++) { const y = i * .265, t = i === 1 ? 0xcfc8b6 : 0x4e4e50; B.cyl(0, y, 0, .35, .06, 13, { L: L.asphalt, t: 0x5c5c5e, r1: .385, noCap: 1 }); B.cyl(0, y + .06, 0, .385, .14, 13, { L: L.asphalt, t, noCap: 1 }); B.cyl(0, y + .2, 0, .385, .06, 13, { L: L.asphalt, t: 0x5c5c5e, r1: .33, capL: L.asphalt }); } } },
  barrier: { mass: 46, r: 1.1, col: [[1, .5, .2, 0, .5, 0]], cast: 1, g(B) { B.wedge([[-1, .92, .1], [1, .92, .1], [1, .92, -.1], [-1, .92, -.1]], .3, pl(0xe2dccd)); B.wedge([[-1, .3, .25], [1, .3, .25], [1, .3, -.25], [-1, .3, -.25]], 0, pl(0xd2cbbb)); for (let i = 0; i < 4; i++) for (const s of [-1, 1]) B.box(-.95 + i * .5, .5, s > 0 ? .09 : -.125, -.65 + i * .5, .78, s > 0 ? .125 : -.09, pl(0xe0a53a, { skip: '' })); } },
  bale: { mass: 26, r: .75, col: [[.6, .27, .32, 0, .27, 0]], cast: 1, g(B) { B.box(-.6, 0, -.32, .6, .54, .32, { L: L.dirt, t: 0xf2d58c, skip: '' }); for (const x of [-.3, .3]) for (const s of [-1, 1]) { B.box(x - .02, 0, s > 0 ? .32 : -.33, x + .02, .55, s > 0 ? .33 : -.32, wood(0x7a6238)); B.box(x - .02, .54, -.32, x + .02, .55, .32, wood(0x7a6238)); } } },
};

function placements(R, avoid, clear, graph) { // one fixed list for everybody; lower quality only cuts the tail
  const out = [];
  const put = (kind, x, z, yaw, g, stack = 0) => { const r = KINDS[kind].r, { u } = T.locate(x, z), on = u > T.UI && u < T.UW, y = T.floorY(x, z); if (!stack && !clear(x, y, z, r * .9)) return; for (const a of avoid) if (Math.hypot(a[0] - x, a[2] - z) < 3.4 + r && Math.abs(a[1] - y) < 3) return; for (const o of out) if (!stack && Math.hypot(o.x - x, o.z - z) < o.r + r) return; out.push({ kind, x, y: y + stack, z, yaw, r, on, g }); };
  const lane = (x, z) => graph.nodes.some((n) => Math.hypot(n[0] - x, n[2] - z) < 2.2);
  const onT = (kind, s, u, yaw = 0, stack = 0, g = 0) => { const p = T.onTrack(s, u), f = T.frame(s); put(kind, p[0], p[2], T.headingYaw(f.hx, f.hz) + yaw, g, stack); };
  const scatter = (kind, x, z, n, sp, g = 1) => { for (let i = 0, t = 0; t < n * 6 && i < n; t++) { const a = x + (R() - .5) * sp, b = z + (R() - .5) * sp; if (lane(a, b) || T.inCut(a, b)) continue; const k = out.length; put(kind, a, b, R() * 6.28, g); if (out.length > k) i++; } };
  // on the lap: things that fly when you hit them
  for (const [s, u] of [[86, 4.8], [84, 6.4]]) onT('cone', s, u); for (const [s, u] of [[516, 3.6], [514, 4.6], [514, 2.6], [1350, 2.8], [1348, 3.8], [1348, 1.8], [700, -2.2], [698, -1.2], [1522, -1.6], [1520, -.6]]) onT('tyres', s, u);
  for (const s of [280, 1180]) for (let i = 0; i < 4; i++) onT('crate', s + (i % 2) * 1.1, 2.6 + (i >> 1) * 1.1 + (i % 2) * .3, .1); for (const s of [281.6, 1181.6]) onT('crate', s, 3.4, .3);
  for (let i = 0; i < 5; i++) { onT('barrel', 60 + (i % 2) * 1.2, 5 + i * .8); onT('barrel', 1040 + 78 + (i % 2) * 1.2, -8.5 + i * .8); } for (const s of [374, 378, 850, 854]) onT('barrier', s, 7.6, Math.PI / 2 + .25);
  for (const k of T.KICKERS) for (const d of [-7, -4]) for (const e of [-1, 1]) onT('cone', k.s + d, k.u + e * (k.w / 2 + 2.4 + (d < -5 ? .7 : 0)));
  // infield: markers along the jump roads, bales on corners, clutter in the yards
  const b = T.BIG; for (const s of [1, -1]) for (let i = 0; i < 6; i++) for (const e of [-1, 1]) { const t = s * (106 + i * 7), l = e * 10.6; put('cone', b.dx * t - b.dz * l, b.dz * t + b.dx * l, 0, 0); }
  for (const s of [1, -1]) for (const q of [1, -1]) for (let i = 0; i < 6; i++) { const a = .35 + i * .16, r = T.CUT.R + 8.6; put('bale', s * (163 + Math.sin(a) * r), q * (58 + Math.cos(a) * r), a * s * q, 0); }
  for (const [x, z] of [[40, 58], [60, 30], [-76, -58], [-36, -56], [150, 30], [-150, -30], [186, 30], [-186, -30], [-8, -100], [20, -80], [-60, -182], [60, -200], [-10, -200], [40, -180]]) { scatter('crate', x, z, 2, 7); scatter('barrel', x, z, 2, 8); scatter('tyres', x, z, 1, 8); }
  for (const [x, z] of [[176, 52], [-176, -52], [170, -48], [-170, 48], [110, -44], [-112, 50], [240, 30], [-240, -30]]) { scatter('tyres', x, z, 2, 8); scatter('bale', x, z, 2, 9); scatter('barrier', x, z, 1, 9); }
  for (const x of [-120, -84, 84, 120]) scatter('barrier', x, 103, 1, 5); for (let i = 0; i < 8; i++) put('cone', -62 - i * 5, 116.5, 0, 1), put('cone', 62 + i * 5, 116.5, 0, 1);
  const A = out.filter((o) => o.g === 0), C = out.filter((o) => o.g === 1), mix = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = R() * (i + 1) | 0;[a[i], a[j]] = [a[j], a[i]]; } return a; }; return [...mix(A), ...mix(C)];
}

export class TrackProps {
  constructor({ ctx, root, mat, R, count, avoid, lvl, clear, graph }) {
    const { physics, RAPIER, quality } = ctx; Object.assign(this, { physics, RAPIER, meshes: [], items: [] }); this.list = placements(R, avoid, clear, graph).slice(0, count);
    const by = {}; for (const p of this.list) (by[p.kind] ||= []).push(p);
    for (const kind in by) { const k = KINDS[kind]; let m = null; if (root) { const B = new Builder(lvl); B.force = freeBuf(); k.g(B); m = new THREE.InstancedMesh(B.force.geometry(), mat, by[kind].length); m.castShadow = quality !== 'low' || !!k.cast; m.receiveShadow = true; m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); root.add(m); this.meshes.push(m); }
      by[kind].forEach((p, i) => { const it = { k, kind, m, i, home: p, p0: new THREE.Vector3(), q0: new THREE.Quaternion(), p1: new THREE.Vector3(), q1: new THREE.Quaternion(), live: false, dirty: 2 }; this.make(it); this.items.push(it); }); }
    this.sync(1);
  }
  make(it) {
    const { RAPIER, physics } = this, { k, home: h } = it; QY.setFromAxisAngle(UP, h.yaw); if (h.on) { const { s, u } = T.locate(h.x, h.z), f = T.surfaceFrame(s, u); Q.setFromUnitVectors(UP, N.fromArray(f.Y)).multiply(QY); } else Q.copy(QY);
    it.home.q = [Q.x, Q.y, Q.z, Q.w]; const n = h.on ? N : UP; it.at = [h.x + n.x * .01, h.y + n.y * .01, h.z + n.z * .01];
    it.body = physics.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setSleeping(true).setLinearDamping(.25).setAngularDamping(.6).setTranslation(...it.at).setRotation({ x: Q.x, y: Q.y, z: Q.z, w: Q.w }));
    const cs = k.cyl ? [RAPIER.ColliderDesc.cylinder(k.cyl[1], k.cyl[0]).setTranslation(0, k.cyl[1], 0)] : k.col.map((c) => RAPIER.ColliderDesc.cuboid(c[0], c[1], c[2]).setTranslation(c[3], c[4], c[5])), vol = k.cyl ? 1 : k.col.reduce((s, c) => s + c[0] * c[1] * c[2], 0);
    cs.forEach((c, i) => physics.createCollider(c.setMass(k.cyl ? k.mass : k.mass * k.col[i][0] * k.col[i][1] * k.col[i][2] / vol).setFriction(.8).setRestitution(.15).setCollisionGroups(GROUPS.prop), it.body));
    this.read(it); it.p0.copy(it.p1); it.q0.copy(it.q1); it.dirty = 2;
  }
  read(it) { const t = it.body.translation(), r = it.body.rotation(); it.p1.set(t.x, t.y, t.z); it.q1.set(r.x, r.y, r.z, r.w); }
  postStep() {
    for (const it of this.items) { const s = it.body.isSleeping(); if (s && !it.live) continue; it.p0.copy(it.p1); it.q0.copy(it.q1); if (s) { it.live = false; it.dirty = 2; continue; } it.live = true; this.read(it); it.dirty = 2;
      if (!(it.p1.y > -9)) { it.body.setTranslation({ x: it.home.x, y: -40, z: it.home.z }, false); it.body.setLinvel({ x: 0, y: 0, z: 0 }, false); it.body.setAngvel({ x: 0, y: 0, z: 0 }, false); it.body.sleep(); it.body.setEnabled(false); it.live = false; it.p1.set(it.home.x, -40, it.home.z); it.p0.copy(it.p1); } }
  }
  sync(a) { for (const it of this.items) { if (!it.dirty || !it.m) continue; if (!it.live) it.dirty--; M.compose(V.lerpVectors(it.p0, it.p1, a), Q.slerpQuaternions(it.q0, it.q1, a), ONE); it.m.setMatrixAt(it.i, M); it.m.instanceMatrix.needsUpdate = true; } }
  reset() { for (const it of this.items) if (it.live || !it.body.isEnabled() || it.p1.distanceToSquared(V.set(...it.at)) > 1e-4) { this.physics.removeRigidBody(it.body); it.live = false; this.make(it); } this.sync(1); }
  dispose() { for (const it of this.items) this.physics.removeRigidBody(it.body); for (const m of this.meshes) m.dispose(); }
}
