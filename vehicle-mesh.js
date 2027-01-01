// Procedural car models. Every car is a set of curved surface patches with real shut lines between them, merged into one
// geometry with per-vertex material data, so a whole body with trim, lamps and interior is a single draw call.
import * as THREE from 'three';
import { DRIVERS } from './config.js?v=mydat5n5';
import { STYLES, COM_H, PANELS } from './vehicle-styles.js?v=mydat5n5';
import { shapeOf, buildBody } from './vehicle-body.js?v=mydat5n5';
import { buildWheel, buildHub } from './vehicle-wheels.js?v=mydat5n5';
import { Joke, jokesClean } from './jokes.js?v=mydat5n5';
import { buildDriver } from './vehicle-drivers.js?v=mydat5n5';
import { takeLivery, dropLivery, blankDecals } from './vehicle-livery.js?v=mydat5n5';
import { bodyMaterial, glassMaterial, glowMaterial, shadowMaterial } from './vehicle-materials.js?v=mydat5n5';

const cache = new Map();
function template(style, quality) {
  const key = style + quality;
  if (!cache.has(key)) cache.set(key, { body: buildBody(style, quality), wheel: buildWheel(style, quality), hub: quality === 'low' ? null : buildHub(style, quality) });
  return cache.get(key);
}
/** Crumple noise per vertex, worked out once per model so a crash costs very little. */
function crumple(t) {
  if (t.crumple) return t.crumple; const b = t.pos, out = t.crumple = new Float32Array(t.count * 2);
  for (let i = 0; i < t.count; i++) { const x0 = b[i * 3], a0 = Math.abs(x0), x = a0 < 0.6 ? x0 : Math.sign(x0) * (0.6 + (a0 - 0.6) * 0.12), y = b[i * 3 + 1], z = b[i * 3 + 2];   // door skin and lining crumple alike
    out[i * 2] = noise(x * 6.5, y * 6.5, z * 6.5); out[i * 2 + 1] = noise(x * 17 + 9, y * 17, z * 17); }
  return out;
}
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const hash = (x, y, z) => { const s = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453; return s - Math.floor(s); };
function noise(x, y, z) { // smooth value noise, -1..1
  const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z), f = (t) => t * t * (3 - 2 * t), u = f(x - X), v = f(y - Y), w = f(z - Z);
  let r = 0;
  for (let i = 0; i < 8; i++) { const a = i & 1, b = (i >> 1) & 1, c = i >> 2; r += hash(X + a, Y + b, Z + c) * (a ? u : 1 - u) * (b ? v : 1 - v) * (c ? w : 1 - w); }
  return r * 2 - 1;
}

/** A deformable part: positions = template + dents, normals rebuilt from the welded topology. */
class Soft {
  constructor(t, material) {
    this.t = t; const n = t.count;
    this.pos = new Float32Array(t.pos); this.nrm = new Float32Array(t.nrm); this.disp = new Float32Array(n * 3); this.wear = new Float32Array(n);
    const g = this.geo = new THREE.BufferGeometry();
    g.setAttribute('position', this.aPos = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('normal', this.aNrm = new THREE.BufferAttribute(this.nrm, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(t.col, 3));
    g.setAttribute('aMat', new THREE.BufferAttribute(t.mat, 4));
    if (t.dec) g.setAttribute('aDecal', new THREE.BufferAttribute(t.dec, 3));
    g.setAttribute('aWear', this.aWear = new THREE.BufferAttribute(this.wear, 1).setUsage(THREE.DynamicDrawUsage));
    g.setIndex(new THREE.BufferAttribute(t.index, 1));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.2, 0), 3.1);
    this.mesh = new THREE.Mesh(g, material);
    this.hidden = PANELS.map(() => false); this.dirty = false; this.touched = false;
    this._acc = new Float32Array(t.canon * 3);
  }
  apply() {
    const { pos, disp, t } = this, b = t.pos;
    for (let i = 0; i < pos.length; i++) pos[i] = b[i] + disp[i];
    for (let p = 0; p < PANELS.length; p++) if (this.hidden[p]) this.collapse(p);
    this.normals(); this.aPos.needsUpdate = this.aNrm.needsUpdate = this.aWear.needsUpdate = true; this.dirty = false;
  }
  collapse(p) { const [a, b] = this.t.ranges[p]; for (let i = a * 3; i < b * 3; i += 3) { this.pos[i] = this.pos[i + 2] = 0; this.pos[i + 1] = 0; } }
  normals() {
    const { pos, nrm, _acc: A } = this, { index: I, weld: W, count } = this.t; A.fill(0);
    for (let i = 0; i < I.length; i += 3) {
      const a = I[i] * 3, b = I[i + 1] * 3, c = I[i + 2] * 3;
      const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
      const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
      for (let k = 0; k < 3; k++) { const w = W[I[i + k]] * 3; A[w] += x; A[w + 1] += y; A[w + 2] += z; }
    }
    for (let i = 0; i < count; i++) { const w = W[i] * 3, l = 1 / (Math.hypot(A[w], A[w + 1], A[w + 2]) || 1); nrm[i * 3] = A[w] * l; nrm[i * 3 + 1] = A[w + 1] * l; nrm[i * 3 + 2] = A[w + 2] * l; }
  }
  reset() { this.disp.fill(0); this.wear.fill(0); this.hidden.fill(false); this.touched = false; this.apply(); }
}

class CarMesh {
  constructor({ style = 0, color = 0x1f6bff, quality = 'med', spot = false, driver = 0, decals = '', joke = -1 }) {
    const S = this.S = STYLES[style], t = template(style, quality); this.shape = shapeOf(style); this.quality = quality;
    const group = this.group = new THREE.Group();
    this.u = { uPaint: { value: new THREE.Color(color) }, uHead: { value: 0 }, uTail: { value: 0 }, uBrake: { value: 0 }, uRev: { value: 0 }, uHeat: { value: 0 }, uGhost: { value: 0 }, uFresh: { value: 0 }, uChar: { value: 0 }, uEmber: { value: 0 }, uDecal: { value: blankDecals() }, uDcOn: { value: new THREE.Vector4() } };
    this.sharp = spot;
    this.colorTo = new THREE.Color(color);
    this.matBody = bodyMaterial(this.u, quality); this.matGlass = glassMaterial(this.u, quality);
    this.body = new Soft(t.body.solid, this.matBody); this.glass = new Soft(t.body.glass, this.matGlass);
    this.body.mesh.castShadow = this.body.mesh.receiveShadow = true; this.glass.mesh.renderOrder = 2;
    group.add(this.body.mesh, this.glass.mesh);
    const inst = (geo) => { const m = new THREE.InstancedMesh(geo.clone(), this.matBody, 4); m.castShadow = m.receiveShadow = true; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 3.1); group.add(m); return m; };
    this.wheels = inst(t.wheel); this.hubs = t.hub ? inst(t.hub) : null; if (this.hubs) this.hubs.castShadow = false;
    this.lamps = t.body.lamps;
    const gl = this.lamps, g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(gl.flatMap((l) => l.p), 3)); g.setAttribute('aDir', new THREE.Float32BufferAttribute(gl.flatMap((l) => l.d), 3));
    g.setAttribute('aKind', new THREE.Float32BufferAttribute(gl.map((l) => l.k), 1)); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 3.5);
    this.matGlow = glowMaterial(this.u); this.glow = new THREE.Points(g, this.matGlow); this.glow.renderOrder = 5; this.glow.visible = false; group.add(this.glow);
    const sz = new THREE.Vector2(); this.glow.onBeforeRender = (r) => { this.matGlow.uniforms.uPx.value = r.getDrawingBufferSize(sz).y * 1.1; };
    if (quality !== 'low') {
      this.matAO = shadowMaterial(); this.ao = new THREE.Mesh(new THREE.PlaneGeometry(S.W + 0.75, S.L + 0.7).rotateX(-Math.PI / 2), this.matAO); this.ao.position.y = 0.012 - COM_H; this.ao.renderOrder = 1; group.add(this.ao);
      if (spot) {
        const s = this.spot = new THREE.SpotLight(0xffe9c8, 0, 46, 0.62, 0.7, 1.4); s.position.set(0, 0.25, -S.L / 2 + 0.1); s.target.position.set(0, -0.75, -S.L / 2 - 11); s.castShadow = false; group.add(s, s.target);
      }
    }
    this.style = style; this.driver = null; this.setDriver(driver);
    this.joke = joke >= 0 ? new Joke(joke) : null; if (this.joke) group.add(this.joke.group);
    this.loose = PANELS.map(() => null); this.panes = t.body.panes; this.paneHurt = this.panes.map(() => 0);
    this._m = new THREE.Matrix4(); this._e = new THREE.Euler(0, 0, 0, 'YXZ'); this._q = new THREE.Quaternion(); this._p = new THREE.Vector3(); this._s = new THREE.Vector3(1, 1, 1);
    this.heal = 0; this.bent = [0, 0, 0, 0]; crumple(t.body.solid); crumple(t.body.glass);
    this.setDecals(decals); this.update(0, null);
  }

  /** Stickers, as a string from decals.js packDecals ('' = none). */
  setDecals(packed) {
    const next = takeLivery(this.style, packed, this.quality, this.sharp); dropLivery(this.livery); this.livery = next;
    this.u.uDecal.value = next ? next.tex : blankDecals(); const l = next?.load; this.u.uDcOn.value.set(l?.bonnet ? 1 : 0, l?.roof ? 1 : 0, l?.boot ? 1 : 0, l?.sides ? 1 : 0);
  }
  setColor(c) { this.colorTo.set(c); }
  /** Change who is driving (index into DRIVERS). */
  setDriver(i) {
    i = Number.isFinite(i) ? clamp(i | 0, 0, DRIVERS.length - 1) : 0; if (this.driver?.index === i) return;
    this.driver?.dispose(); this.driver = buildDriver(i, this.quality, { style: this.style }); this.group.add(this.driver.mesh);
    if (this.u.uGhost.value) this.driver.setGhost(true);
    this.driver.mesh.visible = !this.burnt;
  }
  setGhost(on) {
    this.driver.setGhost(on);
    this.u.uGhost.value = on ? 1 : 0;
    this.matBody.transparent = on; this.matBody.opacity = on ? 0.32 : 1; this.matBody.depthWrite = !on; this.matBody.needsUpdate = true;
    this.body.mesh.castShadow = this.wheels.castShadow = !on; if (this.ao) this.ao.visible = !on;
  }

  /** pos/dir in body space. Returns true when a window broke. */
  dent(p, d, s) {
    const depth = clamp(0.0125 * s, 0.03, 0.42), R = 0.42 + 0.033 * s, R2 = R * R, reach = 0.55 + depth * 1.6, lim = 0.46;
    for (const part of [this.body, this.glass]) {
      const b = part.t.pos, D = part.disp, W = part.wear, N = crumple(part.t), T = part.t.dec, isGlass = part === this.glass; let any = false;
      for (let i = 0, j = 0; i < b.length; i += 3, j++) {
        const x = b[i] + D[i] - p[0], y = b[i + 1] + D[i + 1] - p[1], z = b[i + 2] + D[i + 2] - p[2];
        const along = x * d[0] + y * d[1] + z * d[2], side = x * x + y * y + z * z - along * along;
        if (side > R2 || along > reach || along < -0.5) continue;
        const f = 1 - side / R2, deep = along <= 0 ? 1 : 1 - along / reach, k = f * f * deep;
        const cr = N[j * 2], fine = N[j * 2 + 1];
        const m = depth * k * (1 + 0.42 * cr + 0.16 * fine) + (T && T[j * 3 + 2] < -8 ? depth * Math.min(1, k * 1.6) * 0.75 : 0);
        let dx = D[i] + d[0] * m + cr * depth * 0.10 * k, dy = D[i + 1] + d[1] * m + (fine * 0.16 + (along > 0.05 ? 0.10 : 0)) * depth * k, dz = D[i + 2] + d[2] * m - fine * depth * 0.10 * k;
        const l = Math.hypot(dx, dy, dz); const cap = T && T[j * 3 + 2] < -8 ? lim + 0.12 : lim; if (l > cap) { const q = cap / l; dx *= q; dy *= q; dz *= q; }
        D[i] = dx; D[i + 1] = dy; D[i + 2] = dz;
        W[j] = Math.min(1, W[j] + k * clamp(s / 22, 0.08, 1) * (isGlass ? 1.1 : 0.75)); any = true;
      }
      if (any) { part.dirty = true; part.touched = true; }
    }
    for (let i = 0; i < 4; i++) { const wx = (i & 1 ? 1 : -1) * this.S.track / 2, wz = i < 2 ? this.S.zf : this.S.zf + this.S.wb; const q = Math.hypot(wx - p[0], wz - p[2]); if (q < 1.1) this.bent[i] = clamp(this.bent[i] + (1.1 - q) * s * 0.006, 0, 0.14); }
    let broke = false;
    this.panes.forEach((q, i) => {
      const dist = Math.hypot(q.c[0] - p[0], q.c[1] - p[1], q.c[2] - p[2]); if (dist > 1.9) return;
      const was = this.paneHurt[i]; this.paneHurt[i] += s * 0.03 * (1 - dist / 2.1);
      if (was < 1 && this.paneHurt[i] >= 1) { broke = true; for (let k = q.a * 3; k < q.b * 3; k += 3) { this.glass.disp[k] = -this.glass.t.pos[k]; this.glass.disp[k + 1] = -this.glass.t.pos[k + 1]; this.glass.disp[k + 2] = -this.glass.t.pos[k + 2]; } this.glass.dirty = true; }
      else if (was < 1 && this.paneHurt[i] > 0.12) { for (let k = q.a; k < q.b; k++) this.glass.wear[k] = Math.max(this.glass.wear[k], clamp(this.paneHurt[i], 0, 0.95)); this.glass.dirty = true; }
    });
    return broke;
  }

  setPanel(i, st) {
    if (st === 1 && !this.loose[i]) { const h = this.shape.hinge(i); this.loose[i] = { ...h, a: 0, v: 1.5, t: 0 }; }
    if (st === 0) this.loose[i] = null;
  }

  /** Remove a panel from the car. Returns a free mesh for the debris body (unless silent). */
  detachPanel(i, silent = false, burnt = false) {
    if (this.body.hidden[i]) return null;
    if (this.body.dirty) this.body.apply();
    let out = null; const t = this.body.t, [a, b] = t.ranges[i];
    if (!silent && b > a) {
      const lo = [9, 9, 9], hi = [-9, -9, -9], P = this.body.pos;
      for (let k = a; k < b; k++) for (let c = 0; c < 3; c++) { const v = P[k * 3 + c]; lo[c] = Math.min(lo[c], v); hi[c] = Math.max(hi[c], v); }
      const center = lo.map((v, c) => (v + hi[c]) / 2), half = lo.map((v, c) => (hi[c] - v) / 2);
      const pos = P.slice(a * 3, b * 3); for (let k = 0; k < pos.length; k++) pos[k] -= center[k % 3];
      const idx = []; for (let k = 0; k < t.index.length; k += 3) if (t.index[k] >= a && t.index[k] < b) { const x = t.index[k] - a, y = t.index[k + 1] - a, z = t.index[k + 2] - a; idx.push(x, y, z, x, z, y); } // both sides, same shader: no compile hitch
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(this.body.nrm.slice(a * 3, b * 3), 3));
      g.setAttribute('color', new THREE.BufferAttribute(t.col.slice(a * 3, b * 3), 3)); g.setAttribute('aMat', new THREE.BufferAttribute(t.mat.slice(a * 4, b * 4), 4)); if (t.dec) g.setAttribute('aDecal', new THREE.BufferAttribute(t.dec.slice(a * 3, b * 3), 3)); g.setAttribute('aWear', new THREE.BufferAttribute(this.body.wear.slice(a, b), 1)); g.setIndex(idx);
      const mesh = new THREE.Mesh(g, burnt ? this._charMat() : this.matBody); mesh.castShadow = mesh.receiveShadow = true;
      out = { mesh, center, half };
    }
    this.loose[i] = null; this.body.hidden[i] = this.glass.hidden[i] = true; this.body.dirty = this.glass.dirty = true; this.body.touched = true;
    return out;
  }

  _charMat() { // blown-off panels stay black after the car itself has come back; same shader, so nothing to compile
    if (this.matChar) return this.matChar; const z = () => ({ value: 0 });
    return (this.matChar = bodyMaterial({ uPaint: { value: this.u.uPaint.value.clone() }, uHead: z(), uTail: z(), uBrake: z(), uRev: z(), uHeat: z(), uFresh: z(), uChar: { value: 0.8 }, uEmber: { value: 0 }, uDecal: { value: blankDecals() }, uDcOn: { value: new THREE.Vector4() } }, this.quality));
  }

  /** Turn the body into a burst, collapsed shell. The burning is driven by update(st.char). */
  wreck() {
    this.heal = 0; this.loose.fill(null); this.burnt = true;
    const h = this.S.H - COM_H, zl = this.S.L / 2;
    for (const part of [this.body, this.glass]) {
      const B = part.t.pos, D = part.disp, N = crumple(part.t); part.from = part.fromW = null;
      for (let i = 0, j = 0; i < B.length; i += 3, j++) {
        const x = B[i], y = B[i + 1], z = B[i + 2], cr = N[j * 2], fi = N[j * 2 + 1], side = Math.min(1, Math.abs(x) / (this.S.W / 2)), end = Math.abs(z) / zl, up = clamp((y - 0.35) / (h - 0.35), 0, 1);
        let dx = D[i] * 0.7 + Math.sign(x) * side * (0.07 + 0.07 * cr) * (1 - up), dy = D[i + 1] * 0.7 + 0.055 * cr + 0.012 * fi - up * (0.22 + 0.10 * cr) * (1 - 0.4 * side) - end ** 3 * 0.09 * (1 + cr), dz = D[i + 2] * 0.7 - Math.sign(z) * end ** 2 * (0.13 + 0.08 * cr) + 0.012 * fi;
        const l = Math.hypot(dx, dy, dz); if (l > 0.5) { const q = 0.5 / l; dx *= q; dy *= q; dz *= q; }
        D[i] = dx; D[i + 1] = dy; D[i + 2] = dz; part.wear[j] = Math.max(part.wear[j], 0.8);
      }
      part.dirty = part.touched = true;
    }
    this.panes.forEach((q, i) => { this.paneHurt[i] = 2; for (let k = q.a * 3; k < q.b * 3; k++) this.glass.disp[k] = -this.glass.t.pos[k]; });
    for (let i = 0; i < 4; i++) this.bent[i] = [0.34, 0.16, 0.12, 0.30][i];
  }

  repair(time = 1.2) {
    this.heal = time; this.healT = time;
    for (const s of [this.body, this.glass]) { s.from = s.disp.slice(); s.fromW = s.wear.slice(); }
    this.loose.fill(null); this.body.hidden.fill(false); this.glass.hidden.fill(false);
  }
  reset() { this.heal = 0; this.loose.fill(null); this.paneHurt.fill(0); this.bent.fill(0); this.u.uFresh.value = 0; if (this.burnt) { this.burnt = false; this.u.uChar.value = this.u.uEmber.value = 0; this.u.uPaint.value.copy(this.colorTo); if (this.ao) this.ao.visible = !this.u.uGhost.value; } for (const s of [this.body, this.glass]) if (s.touched || s.dirty) s.reset(); }

  _swing(dt, st) {
    for (let i = 0; i < this.loose.length; i++) {
      const L = this.loose[i]; if (!L) continue;
      L.t += dt; const acc = st?.accel, push = acc ? (acc.x * L.k[0] + acc.y * L.k[1] + acc.z * L.k[2]) : 0, wind = Math.abs(st?.speed || 0) * L.wind;
      L.v += (push * 1.6 - (L.a - L.rest) * 26 + wind * (0.6 + Math.sin(L.t * 23) * 0.8) - L.v * 3.2) * dt; L.a += L.v * dt;
      if (L.a < 0) { L.a = 0; L.v *= -0.35; } if (L.a > L.max) { L.a = L.max; L.v *= -0.3; }
      for (const part of [this.body, this.glass]) {
        const [a, b] = part.t.ranges[i]; if (b <= a) continue;
        const q = this._q.setFromAxisAngle(this._p.fromArray(L.axis), L.a), v = this._s, B = part.t.pos, D = part.disp;
        if (!L.n) L.n = new Map(); let n0 = L.n.get(part); if (!n0) L.n.set(part, n0 = part.nrm.slice(a * 3, b * 3));
        for (let k = a * 3, j = 0; k < b * 3; k += 3, j += 3) {
          v.set(B[k] + D[k] - L.o[0], B[k + 1] + D[k + 1] - L.o[1], B[k + 2] + D[k + 2] - L.o[2]).applyQuaternion(q);
          part.pos[k] = v.x + L.o[0]; part.pos[k + 1] = v.y + L.o[1]; part.pos[k + 2] = v.z + L.o[2];
          v.set(n0[j], n0[j + 1], n0[j + 2]).applyQuaternion(q); part.nrm[k] = v.x; part.nrm[k + 1] = v.y; part.nrm[k + 2] = v.z;
        }
        for (const at of [part.aPos, part.aNrm]) { at.addUpdateRange(a * 3, (b - a) * 3); at.needsUpdate = true; }
      }
      v3reset(this._s);
    }
  }

  update(dt, st) {
    if (this.joke) { this.joke.group.visible = !this.burnt && !this.u.uGhost.value && !jokesClean(); this.joke.update(dt, st?.speed || 0); }
    const u = this.u, S = this.S;
    if (this.heal > 0) {
      this.heal = Math.max(0, this.heal - dt); const k = this.heal / this.healT, e = k * k * (3 - 2 * k); u.uFresh.value = Math.sin(Math.PI * (1 - k));
      for (const s of [this.body, this.glass]) { if (!s.from) continue; for (let i = 0; i < s.disp.length; i++) s.disp[i] = s.from[i] * e; for (let i = 0; i < s.wear.length; i++) s.wear[i] = s.fromW[i] * e; s.dirty = true; if (!this.heal) { s.from = s.fromW = null; s.touched = false; } }
      for (let i = 0; i < 4; i++) this.bent[i] *= e; if (!this.heal) { this.paneHurt.fill(0); this.bent.fill(0); }
    }
    let full = false;
    for (const s of [this.body, this.glass]) if (s.dirty) { s.aPos.clearUpdateRanges(); s.aNrm.clearUpdateRanges(); s.apply(); full = true; }
    if (full) for (const L of this.loose) if (L) L.n = null;
    if (dt > 0) this._swing(Math.min(dt, 0.05), st);
    if (full) for (const s of [this.body, this.glass]) { s.aPos.clearUpdateRanges(); s.aNrm.clearUpdateRanges(); }

    if (this.burnt) { const t = Math.max(0, st?.char ?? 1); u.uChar.value = clamp(0.35 + t / 0.25, 0, 1); u.uEmber.value = clamp(1.25 - t / 1.9, 0, 1) * (0.8 + 0.2 * Math.sin(t * 31)); if (this.ao) this.ao.visible = false; }
    u.uPaint.value.lerp(this.colorTo, dt > 0 ? 1 - Math.exp(-dt * 7) : 1);
    const on = !!st?.lights, k = dt > 0 ? 1 - Math.exp(-dt * 18) : 1, to = (n, v) => { u[n].value += (v - u[n].value) * k; if (Math.abs(u[n].value) < 1e-3) u[n].value = 0; };
    to('uHead', on ? 1 : 0); to('uTail', on ? 1 : 0); to('uBrake', st?.brake ? 1 : 0); to('uRev', st?.reverse ? 1 : 0); to('uHeat', st?.boost ? 1 : 0);
    this.glow.visible = !u.uGhost.value && (u.uHead.value + u.uBrake.value + u.uRev.value > 0.02);
    if (this.spot) this.spot.intensity = 420 * u.uHead.value;
    const D = this.driver; D.mesh.visible = !this.burnt && !st?.hideDriver;
    if (D.mesh.visible) D.update(dt, st && { accel: st.accel, steer: st.steer ?? st.wheels?.[0]?.steer ?? 0, air: st.air || 0, speed: st.speed || 0, boost: st.boost, honk: st.honk, drift: st.drift });
    let low = 0, touch = 0;
    for (let i = 0; i < 4; i++) {
      const w = st?.wheels?.[i], right = i & 1, y = w ? w.y : S.r - COM_H, bent = this.bent[i];
      const travel = y - (S.r - COM_H), camber = (right ? 1 : -1) * (travel * 0.35 + 0.012 + bent), steer = w ? w.steer : 0, spin = w ? w.spin : 0;
      this._p.set((right ? 1 : -1) * (S.track / 2 - bent * 0.2), y, i < 2 ? S.zf : S.zf + S.wb);
      this._e.set(0, -steer + (right ? 0 : Math.PI) + bent * 0.6, right ? camber : -camber); this._q.setFromEuler(this._e);
      this._m.compose(this._p, this._q, this._s); this.hubs?.setMatrixAt(i, this._m);
      this._m.multiply(_rx.makeRotationX(right ? -spin : spin)); this.wheels.setMatrixAt(i, this._m);
      if (w?.contact) { touch++; low += y - S.r; }
    }
    this.wheels.instanceMatrix.needsUpdate = true; if (this.hubs) this.hubs.instanceMatrix.needsUpdate = true;
    if (this.ao) { if (st && touch) this.ao.position.y = low / touch + 0.012; const o = st ? touch / 4 : 1; this.matAO.uniforms.uK.value += (o - this.matAO.uniforms.uK.value) * (dt > 0 ? 0.25 : 1); }
  }

  /** Exhaust tips and lamp positions in body space, for effects. */
  get exhausts() { return this.shape.exhausts; }

  dispose() {
    this.joke?.dispose(); this.driver?.dispose(); dropLivery(this.livery); this.livery = null;
    this.body.geo.dispose(); this.glass.geo.dispose(); this.wheels.geometry.dispose(); this.wheels.dispose(); if (this.hubs) { this.hubs.geometry.dispose(); this.hubs.dispose(); }
    this.glow.geometry.dispose(); this.ao?.geometry.dispose(); this.spot?.dispose();
    for (const m of [this.matBody, this.matGlass, this.matGlow, this.matAO, this.matChar]) m?.dispose();
  }
}
const _rx = new THREE.Matrix4(), v3reset = (v) => v.set(1, 1, 1);

/** Garage preview and in-game model. Add `.group` to a scene and call `.update(dt, null)` each frame.
 *  The model origin is COM_H (0.46 m) above the ground. */
export function buildCarMesh(opts = {}) { return new CarMesh(opts); }
