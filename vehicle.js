// Vehicle: a custom ray-cast car on a rapier dynamic body, its damage state, networking and visuals.
// Physics runs without a renderer: when ctx.scene is missing (or ctx.headless is set) no meshes are built.
import * as THREE from 'three';
import { GRAVITY, TEAM_COLOR, GROUPS, DRIVERS, clamp, lerp, damp } from './config.js?v=mydat5n5';
import { baseOf, jokeOf } from './jokes.js?v=mydat5n5';
import { STYLES, PANELS, COM_H, MASS, panelCentres } from './vehicle-styles.js?v=mydat5n5';
import { buildCarMesh } from './vehicle-mesh.js?v=mydat5n5';
import { shapeOf } from './vehicle-body.js?v=mydat5n5';
import { packDecals, unpackDecals } from './decals.js?v=mydat5n5';

export { STYLES, buildCarMesh, PANELS, COM_H };

// ---------------------------------------------------------------- tuning
export const TUNE = {
  topSpeed: 43.3, boostTop: 55.5, reverseTop: 14,
  accel: 8.9, boostAccel: 9.5, airBoost: 7, reverseAccel: 7, brake: 16, coast: 1.1,
  muFront: 1.42, muRear: 1.5, muDrift: 1.08,
  latTarget: 17.5, maxSteer: 0.62,
  springHz: 1.75, dampBump: 0.5, dampRebound: 0.72, travel: 0.27, bumpAt: 0.19,
  airPitchRate: 5.7, airRollRate: 5.1, airYawRate: 2.32, airPitchAcc: 13.5, airRollAcc: 13.6, airYawAcc: 6.4,   // roll and yaw 20 % calmer than pitch was tuned with
  boostBurn: 1 / 2.8, boostRegen: 1 / 9,
  repairTime: 1.2, repairCooldown: 18,
};
const INERTIA = { x: 1900, y: 1850, z: 620 };           // pitch, yaw, roll
const SKIRT = ((2 << 16) | 2 | 4) >>> 0, GRACE_HULL = ((2 << 16) | 1 | 4) >>> 0, GRACE_SKIRT = ((2 << 16) | 4) >>> 0, FIND_CAR = ((0xffff << 16) | 2) >>> 0;                  // member CAR, meets CAR and PROP (bits from config GROUPS)
const GEARS = [11, 19, 27, 35, 44, 62];
const NET_HEAD = 20, NET_DENT = 6, NET_DELAY = 120, NET_EXTRAP = 250, TMOD = 1 << 22;
const F_BOOST = 1, F_DRIFT = 2, F_BRAKE = 4, F_HONK = 8, F_LIGHTS = 16, F_AIR = 32, F_REVERSE = 64, F_GHOST = 128, F_THROTTLE = 512, F_TELE = 256, F_WRECK = 1024, F_GRACE = 2048;
const WHEELIE = { nose: 0.36, from: 7, keep: 4.5 };      // radians up; m/s to lift the front, m/s to hold it
const DEAD = { throttle: 0, steer: 0, drift: false, boost: false, pitch: 0, roll: 0, wheelie: false };
const BURN = 1.7, WRECK_AT = 0.1;                         // seconds after explode()
const LAUNCH_MIN = 11, LAUNCH_FULL = 24, LAUNCH_WAIT = 0.8;    // m/s, m/s, s
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const TRUCK_DMG = 0.2, TRUCK_MS = 1500;
const HAZ_KICK = 24, HAZ_UP = 12, MAX_SPEED = 75, MAX_SPIN = 14;

const _v = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion();
const num = (x) => typeof x === 'number' && Number.isFinite(x);
const finite3 = (o) => Number.isFinite(o.x + o.y + o.z);
const approach = (a, b, d) => (a < b ? Math.min(b, a + d) : Math.max(b, a - d));
const damageOf = (s) => (s < 5 ? 0 : 0.0125 * (s - 5));   // crash speed change (m/s) -> damage
const mortalDamage = (s) => (s < 5 ? 0 : 0.30 * (1 - Math.exp((5 - s) / 19)));   // flatter: 4-6 big crashes or about 10 knocks
let nextId = 1;
/** Velocity of a moving body at a world point, kept within reason (a teleported platform must not throw anyone). */
function pointVel(b, x, y, z) {
  const v = b.linvel(), w = b.angvel(), c = b.worldCom(), rx = x - c.x, ry = y - c.y, rz = z - c.z;
  const o = { x: v.x + w.y * rz - w.z * ry, y: v.y + w.z * rx - w.x * rz, z: v.z + w.x * ry - w.y * rx }, l = Math.hypot(o.x, o.y, o.z);
  if (!Number.isFinite(l)) { o.x = o.y = o.z = 0; } else if (l > 42) { o.x *= 42 / l; o.y *= 42 / l; o.z *= 42 / l; }
  return o;
}

export class Vehicle {
  constructor(ctx, { mode = 'local', team = 'blue', style = 0, pos = [0, 0, 0], yaw = 0, driver = 0, decals = '' } = {}) {
    this.ctx = ctx; this.id = nextId++;
    this.mode = mode; this.team = team;
    this.joke = jokeOf(style | 0); style = baseOf(style | 0);
    this.style = STYLES[style | 0] ? style | 0 : 0;
    const S = this.dims = STYLES[this.style];
    this.half = [S.W / 2, S.H / 2, S.L / 2];
    this.boxOffset = [0, S.H / 2 - COM_H + 0.06, 0];
    this.input = { throttle: 0, steer: 0, drift: false, boost: false, pitch: 0, roll: 0, wheelie: false };
    this.group = new THREE.Group(); this.group.name = 'car';
    this.position = new THREE.Vector3(); this.quaternion = new THREE.Quaternion(); this.velocity = new THREE.Vector3();
    this.angularVelocity = new THREE.Vector3();
    this.forward = new THREE.Vector3(0, 0, -1); this.up = new THREE.Vector3(0, 1, 0); this.right = new THREE.Vector3(1, 0, 0);
    this._listeners = new Map();
    this._gn = new THREE.Vector3(0, 1, 0); this._gh = COM_H;
    this.mesh = null;
    this.frozen = false; this.ghost = false; this.honk = false; this.lights = false; this.disposed = false;
    this._simT = 0;
    this.repairLocked = false; this.mortal = false; this.flipHeal = 0; this.durability = 1;
    this.exploding = false; this.wrecked = false; this.hidden = false; this._wreckT = -1; this._graceT = 0;
    this._base = new THREE.Vector3(); this._baseYaw = 0; this._onPlat = false;
    this._makeBody();
    this._setup();

    this.driver = 0; this.hideDriver = false; this.setDriver(driver); this.setDecals(decals);
    const visual = ctx.scene && !ctx.headless;
    if (visual) {
      this.mesh = buildCarMesh({ style: this.style, color: TEAM_COLOR[team] ?? TEAM_COLOR.grey, quality: ctx.quality || 'med', joke: this.joke, spot: mode === 'local', driver: this.driver, decals: this._decals });
      this.group.add(this.mesh.group);
      ctx.scene.add(this.group);
    }
    this._debris = [];
    this.respawn(pos, yaw);
  }

  _setup() {
    const S = this.dims;
    const hx = S.track / 2, zr = S.zf + S.wb;
    this.wheels = [];
    for (let i = 0; i < 4; i++) {
      this.wheels.push({
        x: i & 1 ? hx : -hx, z: i < 2 ? S.zf : zr, front: i < 2, r: S.r,
        contact: false, point: [0, 0, 0], normal: [0, 1, 0],
        comp: 0, y: 0, load: 0, spin: 0, spinV: 0, steer: 0,
        slip: 0, skid: 0,            // slip 0..1 tyre slide amount; skid 0..1 = leave a mark / smoke
        staticF: 0, staticL: 0, hit: null, dyn: false, plat: false, hv: [0, 0, 0],
      });
    }
    const q = MASS / 4, w = 2 * Math.PI * TUNE.springHz;
    this._k = q * w * w;
    const crit = 2 * Math.sqrt(this._k * q);
    this._cb = crit * TUNE.dampBump; this._cr = crit * TUNE.dampRebound;
    this._sag = q * -GRAVITY / this._k;
    this._wheelRestY = S.r - COM_H;                    // wheel centre in body space at rest
    this._wheelDroopY = this._wheelRestY - this._sag;  // fully extended
    this._rayTop = this._wheelRestY + 0.34;
    this._rayLen = this._rayTop - this._wheelDroopY + S.r;
    this._centres = panelCentres(this.style);
    this._resetState();
    // remote interpolation state
    this._buf = []; this._play = 0; this._soft = 0; this._stuckT = 0;
  }

  _resetState() {
    this.speed = 0; this.grounded = true; this.wheelsDown = 4; this.airTime = 0; this._airT = 0;
    this.drifting = false; this.slip = 0; this.rpm = 0.12; this.gear = 1; this._shiftT = 0;
    this.boostFuel = 1; this.boosting = false; this._boostLock = false; this._regenWait = 0;
    this.braking = false; this.reversing = false; this.throttle = 0; this.scrape = null;
    this.steerSm = 0; this.steerAngle = 0; this._driftDir = 0; this._grip = 1; this._chi = null; this._chiRate = 0; this.slipAngle = 0;
    this._leaning = false; this._restT = 0; this._stuck = this._tipT = this._rightT = this._perchT = this._sideT = 0; this._tried = null; this._pre = null; this._crashT = 9; this._crashSum = 0; this._crashPeak = 0;
    this._landV = 0; this._wobble = 0; this._launchWait = this._launchT = this._looseT = 0; this._noseSm = this._rollSm = 0; this._ahead = null; this.wheelie = 0; this._smashN = 0; this._boostOn = false; this._flameT = this._pushV = 0; this._pushRate = 1; this._flipReset();
    for (const w of this.wheels) { w.staticF = w.staticL = 0; w.spinV = 0; w.slip = w.skid = 0; }
    this._clearDamage(); this.repairCooldown = 0; this.repairing = 0; this._repairT = 0;
  }

  _clearDamage() {
    this.damage = 0; this._pull = 0; this._fatal = false;
    this.dents = [];                                  // last 3, for the network
    this._dentSeq = this._dentSeq || 0;
    this.panelHealth = PANELS.map(() => 1);
    this.panelState = PANELS.map(() => 0);            // 0 fixed, 1 hanging, 2 gone
    this._dentTotal = 0;
  }

  _makeBody() {
    const { physics, RAPIER } = this.ctx, S = this.dims;
    const d = RAPIER.RigidBodyDesc.dynamic()
      .setAdditionalMassProperties(MASS, { x: 0, y: 0, z: 0 }, INERTIA, { x: 0, y: 0, z: 0, w: 1 })
      .setCcdEnabled(true).setLinearDamping(0).setAngularDamping(0.05);
    d.setGravityScale(0);   // gravity is part of our own impulse: rapier adds it per sub-step, which would bias the velocity the tyres read
    this.body = physics.createRigidBody(d);
    // chamfered hulls: a raised nose and tail so kerbs and ramps lift the car instead of stopping it
    const hw = S.W / 2, hl = S.L / 2;
    const belly = S.hull[0] - COM_H, tip = S.hull[1] - COM_H, belt = S.hull[2] - COM_H;
    const lower = [], push = (arr, x, y, z) => arr.push(x, y, z, -x, y, z);
    const zf = S.zf - S.r, zr = S.zf + S.wb + S.r;
    push(lower, hw - 0.16, belly, zf + 0.18); push(lower, hw - 0.16, belly, zr - 0.18);
    push(lower, hw - 0.01, belly + 0.14, zf + 0.3); push(lower, hw - 0.01, belly + 0.14, zr - 0.3);
    push(lower, hw - 0.30, tip, -hl); push(lower, hw - 0.30, tip, hl);
    push(lower, hw - 0.02, tip + 0.02, -hl + 0.30); push(lower, hw - 0.02, tip + 0.02, hl - 0.26);
    push(lower, hw - 0.30, belt - 0.16, -hl + 0.02); push(lower, hw - 0.30, belt - 0.05, hl);
    push(lower, hw - 0.06, belt, zf + 0.3); push(lower, hw - 0.06, belt, zr - 0.1);
    const top = S.H - COM_H, cab = [];
    const cz = S.cab;
    push(cab, hw - 0.12, belt - 0.05, cz[0]); push(cab, hw - 0.12, belt - 0.05, cz[3]);
    push(cab, hw - 0.36, top, cz[1]); push(cab, hw - 0.36, top, cz[2]);
    push(cab, hw - 0.28, top - 0.08, cz[1] - 0.05); push(cab, hw - 0.28, top - 0.08, cz[2] + 0.05);
    this.colliders = [];
    for (const pts of [lower, cab]) {
      const c = RAPIER.ColliderDesc.convexHull(new Float32Array(pts));
      c.setDensity(0).setFriction(0.3).setRestitution(0.08).setCollisionGroups(GROUPS.car)
        .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min);
      this.colliders.push(physics.createCollider(c, this.body));
    }
    // a low skirt that only cars and props can touch, so boxes get pushed instead of sliding under the nose
    const sk = [], z1 = hl - 0.02;
    for (const y of [belly - 0.04, tip + 0.12]) { push(sk, hw - 0.35, y, -z1); push(sk, hw - 0.06, y, -z1 + 0.34); push(sk, hw - 0.06, y, z1 - 0.3); push(sk, hw - 0.35, y, z1); }
    this.skirt = physics.createCollider(RAPIER.ColliderDesc.convexHull(new Float32Array(sk)).setDensity(0).setFriction(0.25).setRestitution(0.05)
      .setCollisionGroups(SKIRT).setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min), this.body);
    this.colliders.push(this.skirt);
    this._ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
    this._pPrev = new THREE.Vector3(); this._qPrev = new THREE.Quaternion();
  }

  // ---------------------------------------------------------------- events
  on(type, fn) { if (!this._listeners.has(type)) this._listeners.set(type, new Set()); this._listeners.get(type).add(fn); return () => this.off(type, fn); }
  off(type, fn) { this._listeners.get(type)?.delete(fn); }
  _emit(type, data) { const s = this._listeners.get(type); if (s) for (const f of [...s]) f(data); }

  // ---------------------------------------------------------------- stepping
  _read() {
    const p = this.body.translation(), q = this.body.rotation(), v = this.body.linvel(), w = this.body.angvel();
    if (!(finite3(p) && finite3(v) && finite3(w) && Number.isFinite(q.x + q.y + q.z + q.w))) { this._rescue(); return; }
    this.position.set(p.x, p.y, p.z); this.quaternion.set(q.x, q.y, q.z, q.w);
    this.velocity.set(v.x, v.y, v.z); this.angularVelocity.set(w.x, w.y, w.z);
    this.forward.set(0, 0, -1).applyQuaternion(this.quaternion);
    this.up.set(0, 1, 0).applyQuaternion(this.quaternion);
    this.right.set(1, 0, 0).applyQuaternion(this.quaternion);
    this.speed = this.velocity.dot(this.forward) - (this._onPlat ? this._base.dot(this.forward) : 0);
  }

  _rescue() { // should never happen: put the car back at its last good place
    const g = this._good || [0, 1, 0];
    this.body.setTranslation({ x: g[0], y: g[1] + 0.5, z: g[2] }, true);
    this.body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true); this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.position.set(g[0], g[1] + 0.5, g[2]); this.quaternion.identity(); this.velocity.set(0, 0, 0); this.angularVelocity.set(0, 0, 0);
  }

  /**
   * On its side or roof and going nowhere: hop and roll back onto the wheels, whatever the player presses. Tyres can touch the
   * ground sideways, so what they report cannot be trusted here; only the attitude of the body counts.
   */
  _selfRight(dt, wd) {
    const U = this.up, F = this.forward, R = this.right, V = this.velocity, W = this.angularVelocity, G = this._gn;
    // how level the car is with what it stands on; only tyres on real ground can vouch for a slope
    const road = wd >= 3 && G.y > 0.5, flat = road ? U.dot(G) : U.y, slow = V.lengthSq() < 20;
    this._leaning = flat < 0.95 && slow && wd < 4 && !this.wheelie && !this._onPlat && this._touching();
    if (this._rightT > 0) {
      this._rightT -= dt;
      this._pass();
      if (U.y > 0.985 || (road && flat > 0.97)) { this._rightT = 0; W.multiplyScalar(0.3); this.body.setAngvel({ x: W.x, y: W.y, z: W.z }, true); return false; }
      // turn about the axis that brings the roof up the short way; exactly upside down, roll
      let ax = -U.z, ay = 0, az = U.x, l = Math.hypot(ax, az);
      if (l < 0.25) { ax = F.x * this._rightDir; ay = F.y * this._rightDir; az = F.z * this._rightDir; l = Math.hypot(ax, ay, az); }
      const rate = clamp(Math.acos(clamp(U.y, -1, 1)) * 5, 1.2, 5.2) / l, k = Math.min(1, dt * 14);
      this.body.setAngvel({ x: W.x + (ax * rate - W.x) * k, y: W.y + (ay * rate - W.y) * k, z: W.z + (az * rate - W.z) * k }, true);
      this._flip.dirty = true;                               // being helped up is not a stunt
      return true;
    }
    // leaning on anything at all (road, crate, wall, another car): short knocks take care of themselves, the rest is put right
    this._tipT = this._leaning ? (this._tipT || 0) + dt : Math.max(0, (this._tipT || 0) - dt * 2);
    if (this._tipT < (flat < 0.55 ? 0.4 : 0.55)) return false;
    this._tipT = 0; this._rightT = 1.2; this._rightDir = R.y > 0 ? 1 : -1;
    const L = this._leans ||= { p: new THREE.Vector3(1e9, 0, 0), n: 0, t: 0 }, now = this._simT;      // the same spot again and again: back to the road
    if (this.position.distanceToSquared(L.p) > 16 || now - L.t > 9000) { L.p.copy(this.position); L.n = 0; }
    L.t = now; if (++L.n > 3) { L.n = 0; this._rightT = 0; this._emit('marooned', {}); return false; }
    const rise = 0.95 * Math.sqrt(Math.max(0, 1 - flat * flat)) * (flat < 0 ? 0.8 : 1) + 0.12, up = Math.min(3.4 + 0.5 * Math.max(0, this.dims.H - 1.4) + 0.4 * (L.n - 1), Math.sqrt(27 * rise) + 0.4 * (L.n - 1));
    this._pass();
    V.y = Math.max(V.y, up); this.body.setLinvel({ x: V.x * 0.5, y: V.y, z: V.z * 0.5 }, true);
    return true;
  }

  /**
   * Hanging there: at rest, but not standing on its wheels (perched on something, propped up on one side, nose in the air).
   * No car has any business staying like that, so after a second it hops to the nearest clear, flat ground, pressed keys or not.
   */
  /** Tipped over and resting on something: not flying, so the stick steers. */
  get leaning() { return !!this._leaning; }
  /** Is the body resting against anything? */
  _touching() {
    const { physics } = this.ctx; let hit = false;
    for (const c of this.colliders) { if (!hit) physics.contactPairsWith(c, (o) => { if (!hit) physics.contactPair(c, o, (m) => { if (m.numContacts() > 0) hit = true; }); }); }
    return hit;
  }
  /** Other cars pass through while this one is being set level, and until they are apart. */
  _pass() { const was = this._graceT > 0; this._graceT = Math.max(this._graceT, 0.2); if (!was) this._applyGroups(); }
  _unperch(dt, wd) {
    const V = this.velocity, W = this.angularVelocity, U = this.up, w = this.wheels;
    if (this._rightT > 0 || this._onPlat || V.lengthSq() > 1.7 || W.lengthSq() > 1.5) { this._perchT = Math.max(0, (this._perchT || 0) - dt * 2); return; }
    // fewer than three tyres down, or three with the body well off the level of the ground under it
    const G = this._gn, off = wd <= 2 || (wd === 3 && U.dot(G) < 0.985) || U.y < 0.8 && (wd < 4 || G.y < 0.5);
    this._perchT = off ? (this._perchT || 0) + dt : 0;
    if (this._perchT < (wd <= 1 ? 0.8 : 1.1)) return;
    this._perchT = 0;
    const L = this._perch ||= { p: new THREE.Vector3(1e9, 0, 0), n: 0 }, P = this.position;
    if (P.distanceToSquared(L.p) > 9) { L.p.copy(P); L.n = 0; }
    if (++L.n > 3) { L.n = 0; this._emit('marooned', {}); return; }          // three hops did not do it: back to the road
    const d = this._clearWay(L.n), up = 3.8 + 0.5 * L.n, t = 2 * up / -GRAVITY, k = d.len / t;
    this.body.setLinvel({ x: d.x * k, y: up, z: d.z * k }, true);
    // land level: take the tilt out during the hop
    this.body.setAngvel({ x: -U.z * 2.6, y: 0, z: U.x * 2.6 }, true);
    this._flip.dirty = true; this._crashT = 0;
  }
  /** The direction, of twelve, with room to go and the most even ground at the end of it. */
  _clearWay(turn) {
    const { physics } = this.ctx, P = this.position, ray = this._ray, best = { x: this.forward.x, z: this.forward.z, len: 2.4, s: 1e9 }, hl = this.dims.wb / 2, hw = this.dims.track / 2;
    const F = this.forward, l = Math.hypot(F.x, F.z) || 1, fx = F.x / l, fz = F.z / l;
    const cast = (x, y, z, dx, dy, dz, len) => { ray.origin = { x, y, z }; ray.dir = { x: dx, y: dy, z: dz }; const h = physics.castRay(ray, len, true, undefined, GROUPS.rayWorld, undefined, this.body); return h ? h.timeOfImpact : -1; };
    for (let i = 0; i < 12; i++) for (const len of [2.2, 3.6]) {
      const a = i * Math.PI / 6 + turn * 0.26, x = Math.cos(a), z = Math.sin(a), reach = Math.abs(x * fx + z * fz) * (hl + 0.9) + Math.abs(x * fz - z * fx) * (hw + 0.3);
      let s = len * 0.15;
      const wall = cast(P.x, P.y + 0.75, P.z, x, 0, z, len + reach); if (wall >= 0) s += 6 + (len + reach - wall) * 2;
      let lo = 1e9, hi = -1e9;
      for (const [u, v] of [[hl, hw], [hl, -hw], [-hl, hw], [-hl, -hw], [0, 0]]) { const t = cast(P.x + x * len + fx * u - fz * v, P.y + 0.9, P.z + z * len + fz * u + fx * v, 0, -1, 0, 7); if (t < 0) { s += 8; continue; } const y = P.y + 0.9 - t; lo = Math.min(lo, y); hi = Math.max(hi, y); }
      s += Math.max(0, hi - lo) * 9 + Math.max(0, P.y - 3 - lo) * 2;
      if (s < best.s) { best.s = s; best.x = x; best.z = z; best.len = len; }
    }
    return best;
  }

  /**
   * On the throttle and not getting anywhere. Beached (belly on a wall, wheels in the air): the body itself is pushed along.
   * Wedged: the car may turn on the spot. Tried both ways and still there: a small hop. Pushing against a wall does none of it.
   */
  _freeUp(dt, throttle, steer, wd) {
    const P = this.position, a = this._anchor ||= new THREE.Vector3(1e9, 0, 0), T = this._tried ||= { f: 0, b: 0, hop: 0 };
    const L = this._lost ||= { p: new THREE.Vector3(1e9, 0, 0), f: 0, b: 0 };     // the same few metres for a long time, forwards and backwards
    if (this._onPlat || P.distanceToSquared(L.p) > 6) { L.p.copy(P); L.f = L.b = 0; }
    else if (Math.abs(throttle) > 0.3) { if (throttle > 0) L.f += dt; else L.b += dt; if (L.f > 1.5 && L.b > 1.5 && L.f + L.b > 7) { L.f = L.b = 0; this._emit('marooned', {}); } }
    if (this._onPlat || P.distanceToSquared(a) > 0.8) { a.copy(P); T.f = T.b = 0; T.hop = Math.max(0, T.hop - 0.5); return null; }
    if (Math.abs(throttle) < 0.3) return null;
    if (throttle > 0) T.f += dt; else T.b += dt;
    const all = T.f + T.b, beached = wd <= 2 && all > 0.45, wedged = T.f > 0.5 && T.b > 0.5;
    if (wedged && all > 2.2 + T.hop && wd > 0 || beached && all > 1.6 + T.hop) {   // a hop towards where the player wants to go
      const d = Math.sign(throttle), V = this.velocity, F = this.forward, R = this.right; T.f = T.b = 0.3; T.hop = Math.min(2, T.hop + 0.4);
      this.body.setLinvel({ x: F.x * d * 2.4 + R.x * steer * 1.6, y: Math.max(V.y, 3.6), z: F.z * d * 2.4 + R.z * steer * 1.6 }, true);
      this._flip.dirty = true; return null;
    }
    return beached || wedged ? { beached, wedged } : null;
  }

  /** Both pedals at speed: ease the front up; let go and it comes down softly. this.wheelie = 0..1. */
  _wheelieStep(dt, on, wd) {
    const vF = this.velocity.dot(this.forward), w = this.wheels, rear = w.some((q) => !q.front && q.contact);
    const go = on && !this.drifting && this.up.y > 0.55 && (this.wheelie > 0 ? vF > WHEELIE.keep && this._airT < 0.25 : vF > WHEELIE.from && wd >= 3 && rear);
    if (go && !this.wheelie) { const S = this.dims, tail = Math.max(0.4, this.half[2] - (S.zf + S.wb)); this._wheelieNose = clamp(Math.asin(clamp((S.hull[0] + 0.02) / tail, 0, 1)), 0.2, WHEELIE.nose); }   // as high as the back bumper allows
    this.wheelie = approach(this.wheelie, go ? 1 : 0, dt * (go ? 2.4 : 2.8));
  }

  _castWheels(dt) {
    const { physics } = this.ctx, P = this.position, U = this.up, R = this.right, F = this.forward, ray = this._ray;
    let down = 0, plats = 0, bx = 0, by = 0, bz = 0, yaw = 0;
    ray.dir = { x: -U.x, y: -U.y, z: -U.z };
    for (const w of this.wheels) {
      const y = this._rayTop, z = -w.z, len = this._rayLen;
      ray.origin = { x: P.x + R.x * w.x + U.x * y + F.x * z, y: P.y + R.y * w.x + U.y * y + F.y * z, z: P.z + R.z * w.x + U.z * y + F.z * z };
      const hit = physics.castRayAndGetNormal(ray, len, true, undefined, GROUPS.rayWheel, undefined, this.body);
      let ok = false;
      if (hit && hit.timeOfImpact > 1e-4) {
        const n = hit.normal, un = n.x * U.x + n.y * U.y + n.z * U.z;
        if (un > 0.3) {
          ok = true;
          const t = hit.timeOfImpact, comp = len - t;
          w.un = un; w.comp = comp;
          w.point[0] = ray.origin.x - U.x * t; w.point[1] = ray.origin.y - U.y * t; w.point[2] = ray.origin.z - U.z * t;
          w.normal[0] = n.x; w.normal[1] = n.y; w.normal[2] = n.z;
          const b = hit.collider.parent();
          w.dyn = !!b && b.isDynamic(); w.plat = !!b && b.isKinematic(); w.hit = w.dyn || w.plat ? b : null;
          if (w.plat) { const h = pointVel(b, w.point[0], w.point[1], w.point[2]); w.hv[0] = h.x; w.hv[1] = h.y; w.hv[2] = h.z; bx += h.x; by += h.y; bz += h.z; yaw += b.angvel().y; plats++; }
          else if (w.dyn) { const h = b.linvel(); w.hv[0] = h.x; w.hv[1] = h.y; w.hv[2] = h.z; }
          down++;
        }
      }
      if (!ok) { w.comp = Math.max(0, w.comp - dt * 1.6); w.load = 0; w.hit = null; w.dyn = w.plat = false; w.staticF = w.staticL = 0; }
      w.contact = ok;
      w.y = this._wheelDroopY + Math.min(w.comp, TUNE.travel);
    }
    this._onPlat = plats >= 2;                            // riding something that moves: drive relative to it
    if (this._onPlat) { this._base.set(bx / plats, by / plats, bz / plats); this._baseYaw = -yaw / plats; } else { this._base.set(0, 0, 0); this._baseYaw = 0; }
    return down;
  }

  // ---------------------------------------------------------------- flips
  _flipReset() { const f = this._flip ||= {}; f.p = f.r = f.y = f.air = 0; f.touch = -1; f.dirty = false; }
  /** Add up the turning in the air; pay out when it ends cleanly on the wheels. */
  _flipStep(dt, wd, wx, wy, wf) {
    const f = this._flip; this._flameT = Math.max(0, this._flameT - dt);
    if (this._wreckT >= 0 || this.ghost || this.frozen) return this._flipReset();
    if (wd === 0) { f.p += wx * dt; f.r += wf * dt; f.y += wy * dt; f.air += dt; f.touch = -1; return; }
    if (f.air === 0) return;
    if (f.air < 0.45 || f.dirty) { if (wd >= 3) this._flipReset(); return; }
    f.touch = f.touch < 0 ? 0 : f.touch + dt;
    if (wd >= 3 && this.up.dot(this._gn) > 0.86) {
      const D = 180 / Math.PI, p = Math.abs(f.p) * D, r = Math.abs(f.r) * D, y = Math.abs(f.y) * D, main = Math.max(p, r);
      if (main >= 300 || y >= 330) {
        const spin = main < 300, deg = spin ? y : main, count = Math.max(1, Math.floor((deg + 60) / 360)), kind = spin ? 'spin' : p >= r ? (f.p > 0 ? 'back' : 'front') : 'roll';
        this._pushV = spin ? Math.min(2.5 + (count - 1), 4) : Math.min(5 + (count - 1) * 2, 9); this._pushRate = this._pushV / 0.33; this._flameT = 0.5;
        this.boostFuel = Math.min(1, this.boostFuel + (spin ? 0.12 : 0.25)); this._flipReset();
        const healed = spin ? 0 : this._heal(this.flipHeal * count); this._emit('flip', { kind, count, healed }); return;
      }
      this._flipReset();
    } else if (f.touch > 0.25) this._flipReset();
  }

  // ---------------------------------------------------------------- launches
  /** How far the car is tilted against the ground: nose up and right side down, radians. */
  _tilt() { const G = this._gn, F = this.forward, R = this.right; return { nose: Math.asin(clamp(F.x * G.x + F.y * G.y + F.z * G.z, -1, 1)), roll: Math.asin(clamp(-(R.x * G.x + R.y * G.y + R.z * G.z), -1, 1)) }; }
  _tiltFit(square) { // 0..1; about 5-14 degrees is just right, flat or wild is not
    const d = Math.max(Math.max(0, this._noseSm) * 1.15 * (0.4 + 0.6 * square), Math.abs(this._rollSm) * (this.drifting && this.input.drift && this.mode !== 'bot' ? 1.9 : 1)) * 180 / Math.PI;   // a held drift counts as leaning: that is how touch players do it
    return sstep(4.0, 7.5, d) * (1 - 0.7 * sstep(14, 26, d));
  }

  /** Watch for something low in the way. Returns true while the wheels are off after a launch. */
  _launchStep(dt, wd) {
    this._launchWait = Math.max(0, (this._launchWait || 0) - dt); this._launchT = Math.max(0, (this._launchT || 0) - dt);
    if (this._looseT > 0) { this._looseT -= dt; if (this._looseT > 0) return true; }
    const G = this._gn, P = this.position, V = this.velocity;
    if (wd >= 1) { let x = 0, y = 0, z = 0, h = 0; for (const w of this.wheels) if (w.contact) { const n = w.normal; x += n[0]; y += n[1]; z += n[2]; h += (P.x - w.point[0]) * n[0] + (P.y - w.point[1]) * n[1] + (P.z - w.point[2]) * n[2]; } const l = Math.hypot(x, y, z) || 1; G.set(x / l, y / l, z / l); this._gh = h / wd;
      const t = this._tilt(), k = wd >= 2 ? 1 - Math.exp(-dt * 9) : 0; this._noseSm = lerp(this._noseSm, t.nose, k); this._rollSm = lerp(this._rollSm, t.roll, k); }   // smoothed: a bounce is not a lean
    if (this._launchWait > 0 || wd < 1 || (this._crashT < 0.6 && this._crashSum > 2.5) || this._onPlat || this.ghost || G.y < 0.6) { this._ahead = null; return false; }
    const vn = V.dot(G), hx = V.x - G.x * vn, hy = V.y - G.y * vn, hz = V.z - G.z * vn, sp = Math.hypot(hx, hy, hz);
    if (sp < LAUNCH_MIN) { this._ahead = null; return false; }
    const dx = hx / sp, dy = hy / sp, dz = hz / sp;
    this._scan(dx, dy, dz, sp);
    const A = this._ahead; if (!A) return false;
    if ((A.t -= dt) <= 0) { this._ahead = null; return false; }
    const close = -(dx * A.nx + dy * A.ny + dz * A.nz), vc = close * sp; if (vc < 2) return false;
    // the kerb meets the tyres, a barrier meets the bumper
    const S = this.dims, F = this.forward, R = this.right, low = A.top < 0.30, fz = F.x * A.nx + F.y * A.ny + F.z * A.nz, rx = R.x * A.nx + R.y * A.ny + R.z * A.nz;
    const end = fz < 0 ? -S.zf + S.r : S.zf + S.wb + S.r, reach = low ? Math.abs(rx) * (S.track + S.tw) / 2 + Math.abs(fz) * end : Math.abs(rx) * this.half[0] + Math.abs(fz) * this.half[2];
    const gap = (P.x - A.x) * A.nx + (P.y - A.y) * A.ny + (P.z - A.z) * A.nz - reach;
    if (gap < -0.4) { this._ahead = null; return false; }
    const square = Math.abs(fz), fit = (0.35 + 0.65 * sstep(LAUNCH_MIN, LAUNCH_FULL, sp)) * sstep(0.12, 0.38, close) * this._tiltFit(square);
    if (fit < (this.mode === 'bot' ? 0.45 : 0.25)) {                            // an ordinary bump or crash
      // between two steps a fast nose can end up over the edge and get flicked upwards by luck: stop it squarely instead
      if (A.top > S.hull[1] + 0.03 && close > 0.35 && gap <= vc * dt * 1.05) { const k = this._stop ||= { x: 0, y: 0, z: 0, on: false }; k.x = A.nx; k.y = A.ny; k.z = A.nz; k.on = true; }
      return false;
    }
    const q = clamp((fit - 0.25) / 0.75, 0, 1), up = low ? lerp(2.5, 6, q) : lerp(5, 11, q);
    const lead = low ? 0 : Math.max((A.top - S.hull[1] + 0.05) / up, (A.top - S.hull[0] + 0.05) / up - 0.9 * square / vc) + dt;   // start early enough for the belly to clear the top
    if (gap > vc * Math.max(lead, dt * 1.5) + 0.02) return false;
    this._launch(low ? 'kerb' : 'barrier', fit, up, lerp(0.75, 0.92, q), [A.x, A.y + (low ? 0 : 0.2), A.z], square, low ? 0.10 : clamp((reach * 2 + 0.6) / vc, 0.12, 0.45), A.nx * R.x + A.ny * R.y + A.nz * R.z);
    return true;
  }

  /** One low ray per step, cycling left, middle and right, then a closer look only when it meets something steep. */
  _scan(dx, dy, dz, sp) {
    const { physics } = this.ctx, G = this._gn, P = this.position, ray = this._ray, H0 = this._gh || COM_H;
    const lane = this._lane = ((this._lane ?? 0) + 1) % 3, off = (lane - 1) * 0.62, lx = dy * G.z - dz * G.y, ly = dz * G.x - dx * G.z, lz = dx * G.y - dy * G.x;
    const bx = P.x - G.x * H0 + lx * off, by = P.y - G.y * H0 + ly * off, bz = P.z - G.z * H0 + lz * off;     // on the ground under the car
    const cast = (x, y, z, h, ax, ay, az, len) => { ray.origin = { x: x + G.x * h, y: y + G.y * h, z: z + G.z * h }; ray.dir = { x: ax, y: ay, z: az }; return physics.castRayAndGetNormal(ray, len, true, undefined, GROUPS.rayWorld, undefined, this.body); };
    const hit = cast(bx, by, bz, 0.075, dx, dy, dz, 3.5 + sp * 0.2);
    if (!hit || hit.timeOfImpact < 0.3 || hit.collider.parent()?.isKinematic()) return;
    const n = hit.normal, up = n.x * G.x + n.y * G.y + n.z * G.z; if (Math.abs(up) > 0.75) return;               // a slope to drive up, not a step
    let nx = n.x - G.x * up, ny = n.y - G.y * up, nz = n.z - G.z * up; const l = Math.hypot(nx, ny, nz); if (l < 1e-3) return; nx /= l; ny /= l; nz /= l;
    const d = hit.timeOfImpact; if (cast(bx, by, bz, 1.0, dx, dy, dz, d + 1.4)) return;                             // a wall
    let top = 0; const x = bx + dx * d, y = by + dy * d, z = bz + dz * d;
    for (const k of [0.07, 0.20, 0.34]) { const t = cast(x - nx * k, y - ny * k, z - nz * k, 1.0, -G.x, -G.y, -G.z, 1.05); if (t) top = Math.max(top, 1.0 - t.timeOfImpact); }
    if (top < 0.095 || top > 0.80) return;
    const o = this._ahead ||= {}; o.x = x; o.y = y; o.z = z; o.nx = nx; o.ny = ny; o.nz = nz; o.top = top; o.t = 0.7;
  }

  _launch(kind, fit, up, keep, point, square, loose, side) {
    const V = this.velocity, W = this.angularVelocity, F = this.forward, R = this.right, U = this.up, t = this._tilt();
    V.x *= keep; V.z *= keep; V.y = Math.max(V.y * (V.y > 0 ? 0.5 : 0), 0) + up;
    // spin: nose up when met head on, and further round the way it already leans (else the side that was hit goes up)
    const s = Math.abs(t.roll) > 0.045 ? Math.sign(t.roll) : Math.sign(side) || 0, pt = (0.35 + 0.55 * fit) * (0.3 + 0.7 * square), rl = s * (0.5 + 1.1 * fit) * (Math.abs(t.roll) > 0.045 ? 1 : 0.6), yw = W.dot(U) * 0.6;
    W.set(R.x * pt + F.x * rl + U.x * yw, R.y * pt + F.y * rl + U.y * yw, R.z * pt + F.z * rl + U.z * yw);
    this._write();
    this._launchWait = LAUNCH_WAIT; this._launchT = 0.55; this._looseT = loose; this._ahead = null; this.drifting = false; this._chi = null;
    this._emit('launch', { kind, fit, point, up, speed: Math.hypot(V.x, V.z) });
  }
  /** Push velocity and angularVelocity to the body, and tell crash detection this change was ours. */
  _write() {
    const V = this.velocity, W = this.angularVelocity;
    this.body.setLinvel({ x: V.x, y: V.y, z: V.z }, true); this.body.setAngvel({ x: W.x, y: W.y, z: W.z }, true);
    if (this._pre) this._pre = { x: V.x, y: V.y, z: V.z };
  }

  /** Something soft and low went under the car: a person. {kind:'ped', point:[x,y,z], dir}. Returns the fit when it launched, else 0. */
  trip({ kind = 'ped', point } = {}) {
    if (this.mode === 'remote' || this.disposed || this.frozen || this.ghost || this._wreckT >= 0 || (this._launchWait || 0) > 0 || this.airTime > 0.2 || this.up.y < 0.5) return 0;
    this._read(); const V = this.velocity, sp = Math.hypot(V.x, V.z); if (sp < LAUNCH_MIN) return 0;
    const p = Array.isArray(point) && point.length > 2 && point.every(num) ? point.slice(0, 3) : this.position.toArray();
    const R = this.right, rx = clamp(((p[0] - this.position.x) * R.x + (p[2] - this.position.z) * R.z) / this.half[0], -1, 1), square = Math.abs(V.dot(this.forward)) / Math.max(V.length(), 1);
    const fit = (0.35 + 0.65 * sstep(LAUNCH_MIN, LAUNCH_FULL, sp)) * this._tiltFit(square), good = fit >= (this.mode === 'bot' ? 0.45 : 0.25);
    if (!good && sp <= 14) return 0;
    const q = clamp((fit - 0.25) / 0.75, 0, 1);
    this._launch(kind === 'ped' ? 'ped' : 'barrier', fit, good ? lerp(3, 7, q) : 1.4 + 0.6 * sstep(14, 30, sp), good ? lerp(0.84, 0.94, q) : 0.95, p, square, 0.06, -rx);   // the side that met them goes up
    return good ? fit : 0;
  }

  /** The wall in front has just been broken: carry on through it, slower and a little worse for wear.
   *  strength = impact speed in m/s (default: speed now). */
  smash(keep = 0.7, strength) {
    if (this.mode === 'remote' || this.disposed || this._wreckT >= 0) return 0;
    this._read(); const V = this.velocity, F = this.forward, k = clamp(num(keep) ? keep : 0.7, 0, 1), s = clamp(num(strength) ? strength : V.length(), 0, 60);
    const l = Math.hypot(V.x, V.z) || 1, dx = V.x / l, dz = V.z / l;
    V.x *= k; V.z *= k; this.angularVelocity.multiplyScalar(0.8); this._write();
    this._smashN = this._simT - (this._smashAt ?? -1e9) < 1000 ? (this._smashN || 0) + 1 : 0; this._smashAt = this._simT;
    const h = this.half, side = Math.abs(dx * F.x + dz * F.z), point = [this.position.x + dx * lerp(h[0], h[2], side), this.position.y + 0.15, this.position.z + dz * lerp(h[0], h[2], side)], normal = [-dx, 0, -dz];
    const info = { point, normal, strength: s, car: false, prop: false, hazard: false, smash: true };
    this._emit('impact', info);
    if (this._repairT > 0) return 0;
    const add = Math.min(this.mortal ? 0.03 : 0.22, this.mortal ? 0.012 + s * 0.0004 : 0.045 + s * 0.0040) * Math.pow(0.4, this._smashN);
    const was = this.damage; this._hurt(add);
    if (this._smashN < 3) this._dentAt(point, normal, clamp(s * 0.32, 4, 14) * Math.pow(0.7, this._smashN));
    this._fatalCheck(info); return this.damage - was;
  }
  _hurt(add) {
    add /= clamp(num(this.durability) ? this.durability : 1, 0.1, 20); if (!(add > 0)) return;
    this.damage = Math.min(this.mortal ? 1 : Math.max(0.99, this.damage), this.damage + add); if (this.damage > 0.9999) this.damage = 1;
  }
  _fatalCheck(info) { if (this.mortal && this.damage >= 1 && !this._fatal) { this._fatal = true; this._emit('wrecked', info); } }
  _dentAt(p, n, strength) { // world point and push direction
    const P = this.position; _q.copy(this.quaternion).invert();
    const lp = _v.set(p[0] - P.x, p[1] - P.y, p[2] - P.z).applyQuaternion(_q), a = [lp.x, lp.y, lp.z], ld = _v.set(n[0], n[1], n[2]).applyQuaternion(_q), b = [ld.x, ld.y, ld.z];
    this._dentSeq = (this._dentSeq % 999) + 1; this._dent({ seq: this._dentSeq, pos: a, dir: b, strength });
  }

  preStep(dt) {
    if (this.disposed) return;
    this._simT += dt * 1000;
    this._read();
    this._pPrev.copy(this.position); this._qPrev.copy(this.quaternion);
    if (this._graceT > 0) this._graceStep(dt);
    const dying = this._wreckT >= 0;
    if (dying && !this._wreckStep(dt)) return;             // hidden: nothing to simulate
    if (this.mode === 'remote' && !dying) return this._preRemote(dt);

    const I = dying ? DEAD : this.input, P = this.position, V = this.velocity, W = this.angularVelocity, U = this.up, R = this.right, F = this.forward;
    let throttle = clamp(+I.throttle || 0, -1, 1), steer = clamp(+I.steer || 0, -1, 1);
    let drift = !!I.drift, boost = !!I.boost;
    const pitch = clamp(+I.pitch || 0, -1, 1), roll = clamp(+I.roll || 0, -1, 1);
    const free = !this.frozen;
    this.throttle = throttle;
    if (!free) { boost = false; drift = false; }

    // sleep when parked: no creep, no cost
    const idle = !throttle && !steer && !boost && !pitch && !roll;
    if (this.body.isSleeping()) {
      this._doze = (this._doze || 0) + dt;
      if (free && !dying && !this.ghost && this._doze > 0.4) { this._doze = 0; if (this._castWheels(dt) < 4) this.body.wakeUp(); }
    }
    if (this.body.isSleeping()) {
      if ((idle || this.frozen) && !dying) {
        this._pre = { x: 0, y: 0, z: 0 }; this.speed = 0; this._boostOn = this.boosting = this.braking = this.reversing = false;
        this.boostFuel = Math.min(1, this.boostFuel + dt * TUNE.boostRegen); this.slip = 0;
        this.steerSm = damp(this.steerSm, steer, 8, dt); this.steerAngle = this.steerSm * TUNE.maxSteer;
        this._engine(dt, throttle, 0); this._repairStep(dt); return;
      }
      this.body.wakeUp();
    }

    const dmg = this.damage;
    let wd = this._castWheels(dt);
    if (free && !dying && this._selfRight(dt, wd)) { wd = 0; for (const w of this.wheels) { w.contact = false; w.load = 0; } }   // being set back on its wheels
    if (free && !dying && !this.ghost) this._unperch(dt, wd);
    if (free && !dying && this._launchStep(dt, wd)) wd = 0;   // off a kerb or barrier: the wheels let go for a moment
    this._wheelieStep(dt, !!I.wheelie && free && !dying, wd);
    this.wheelsDown = wd;
    const wasAir = this._airT;
    if (wd === 0) { this._airT += dt; } else if (wd >= 2 || this._airT < 0.1) {
      if (wasAir > 0.25) this._emit('land', { speed: Math.max(0, -this._landV), airTime: wasAir });
      this._airT = 0;
    }
    this.airTime = this._airT > 0.08 && !this._leaning ? this._airT : 0;
    this.grounded = wd > 0;
    if (wd === 0) this._landV = V.y;

    // ---- steering: smoothed, and limited to what the tyres can use at this speed
    const Bs = this._base, ux = V.x - Bs.x, uy = V.y - Bs.y, uz = V.z - Bs.z;   // velocity over whatever we drive on
    const sp = Math.hypot(ux, uy, uz), vF = ux * F.x + uy * F.y + uz * F.z, vR = ux * R.x + uy * R.y + uz * R.z, avF = Math.abs(vF);
    let want = steer;
    if (dmg > 0.15 && free && sp > 4) { this._wobble += dt * (5 + dmg * 5); want = clamp(want + (dmg - 0.15) * (this._pull * 0.06 + Math.sin(this._wobble) * 0.08), -1, 1); }
    const back = Math.abs(want) < Math.abs(this.steerSm) || want * this.steerSm < 0;
    this.steerSm = approach(this.steerSm, want, dt * (back ? 7.5 : lerp(5.5, 3.2, clamp(avF / 40, 0, 1))));
    const S = this.dims;
    const kin = Math.atan(S.wb * TUNE.latTarget / Math.max(avF * avF, 1));
    const maxSteer = Math.min(TUNE.maxSteer, kin + 0.075);
    let delta = this.steerSm * maxSteer;

    // ---- slip angle and the drift state machine
    const beta = sp > 1.5 ? Math.atan2(vR, avF) : 0;          // + when sliding to the right of where the nose points
    this.slipAngle = beta;
    const chi = sp > 3 ? Math.atan2(ux, -uz) : null;        // heading of travel, + = clockwise/right
    if (chi !== null && this._chi !== null) {
      let d = chi - this._chi; if (d > Math.PI) d -= 2 * Math.PI; else if (d < -Math.PI) d += 2 * Math.PI;
      this._chiRate = lerp(this._chiRate, clamp(d / dt, -4, 4), 0.35);
    } else this._chiRate = 0;
    this._chi = chi;
    let driftT = 0;
    if (wd >= 2 && vF > 5) {
      if (!this.drifting && drift && (Math.abs(steer) > 0.2 || Math.abs(beta) > 0.2)) {
        this.drifting = true; this._driftDir = Math.abs(steer) > 0.2 ? Math.sign(steer) : -Math.sign(beta);
      }
      if (this.drifting) {
        const into = steer * this._driftDir;
        if (drift && into < -0.5 && Math.abs(beta) < 0.3) this._driftDir = Math.sign(steer);   // flick to the other side
        const hold = drift || (into > 0.25 && throttle > 0.3);
        driftT = drift ? 0.58 + 0.17 * steer * this._driftDir : 0.40 + 0.08 * into;             // 24..43 degrees with the button
        if (drift && into < -0.3) driftT = 0.28;
        if (throttle < 0) driftT *= 0.8;
        if (!hold) { this.drifting = false; }
      }
    } else if (this.drifting && (wd >= 2 || this._airT > 0.4)) this.drifting = false;
    this._grip = this.drifting ? Math.max(0, this._grip - dt * 7) : Math.min(1, this._grip + dt * 2.6);
    const g = this._grip;

    // ---- engine, brakes, boost
    if (boost && this.boostFuel > (this._boostOn ? 0 : 0.06) && !this._boostLock) {
      if (!this._boostOn) this._emit('boost', { fuel: this.boostFuel });
      this._boostOn = true; this.boostFuel = Math.max(0, this.boostFuel - dt * TUNE.boostBurn); this._regenWait = 0.5;
      if (this.boostFuel <= 0) this._boostLock = true;
    } else {
      this._boostOn = false; if (!boost) this._boostLock = false;
      this._regenWait -= dt;
      if (this._regenWait <= 0) this.boostFuel = Math.min(1, this.boostFuel + dt * TUNE.boostRegen * (this.drifting ? 2.2 : wd === 0 ? 1.8 : 1));
    }
    const power = 1 - 0.42 * dmg, top = TUNE.topSpeed * (this.gearing || 1) * (1 - 0.3 * dmg);
    let drive = 0, brake = 0;
    this.reversing = false;
    if (!free) brake = 1;
    else if (dying) brake = 0.45;
    else if (throttle > 0) {
      if (vF < -1) brake = throttle;
      else drive = throttle * TUNE.accel * power * (this.drifting ? 1.0 : 1) * clamp(1.03 - Math.pow(clamp(vF / top, 0, 1.03), 4), 0, 1);
    } else if (throttle < 0) {
      if (vF > 1) brake = -throttle;
      else { this.reversing = true; drive = throttle * TUNE.reverseAccel * clamp(1 - Math.pow(clamp(-vF / TUNE.reverseTop, 0, 1), 2), 0, 1); }
    }
    if (this._shiftT > 0) { this._shiftT -= dt; if (drive > 0 && !this._boostOn) drive *= 0.35; }
    if (this._boostOn && vF > -2) drive += TUNE.boostAccel * clamp(1.2 - Math.pow(clamp(vF / (TUNE.boostTop * (this.gearing || 1)), 0, 1.2), 6), 0, 1);
    if (this.drifting && throttle > 0 && vF > 6) drive += 3.2;   // wheels spinning up: keeps long slides alive
    this.braking = brake > 0 && (vF > 0.5 || !free) && !dying;
    const handbrake = drift && !this.drifting && Math.abs(steer) < 0.2 ? 0.5 : (drift && throttle <= 0 ? 0.35 : 0);
    let coast = 0;
    if (throttle === 0 && !this._boostOn) coast = TUNE.coast + (avF < 3 ? 5 : 0);
    if (vF > top && !this._boostOn) coast += (vF - top) * 0.45;

    // ---- wheels: suspension and tyres, summed into one impulse
    let jx = 0, jy = 0, jz = 0, tx = 0, ty = 0, tz = 0;       // impulse, angular impulse (world)
    const add = (rx, ry, rz, fx, fy, fz) => { jx += fx; jy += fy; jz += fz; tx += ry * fz - rz * fy; ty += rz * fx - rx * fz; tz += rx * fy - ry * fx; };
    const mq = MASS / 4, k = this._k;
    const parked = free ? (idle || (drift && !throttle)) && sp < 0.6 : sp < 0.6;
    const fall = clamp((this._airT > 0.2 || this._softLand > 0) ? 1 : 0, 0, 1);
    this._softLand = wd === 0 && this._airT > 0.25 ? 0.35 : Math.max(0, (this._softLand || 0) - dt);
    let slipMax = 0;
    for (const w of this.wheels) {
      if (!w.contact) { w.slip = damp(w.slip, 0, 10, dt); w.skid = 0; continue; }
      const nx = w.normal[0], ny = w.normal[1], nz = w.normal[2];
      const rx = w.point[0] - P.x, ry = w.point[1] - P.y, rz = w.point[2] - P.z;
      let vx = V.x + W.y * rz - W.z * ry, vy = V.y + W.z * rx - W.x * rz, vz = V.z + W.x * ry - W.y * rx;
      if (w.hit) { vx -= w.hv[0]; vy -= w.hv[1]; vz -= w.hv[2]; }
      const vn = vx * nx + vy * ny + vz * nz;
      const cv = -vn / w.un;                                 // compression speed
      const over = Math.max(0, w.comp - TUNE.bumpAt);
      let N = k * (this.wheelie > 0 && !w.front ? 1 + 0.9 * this.wheelie : 1) * Math.min(w.comp, 0.4) + over * k * (cv > 0 || this._softLand <= 0 ? 4.5 : 1.2) + (cv > 0 ? this._cb * (1 + fall * 0.55 + Math.min(1, cv / 9)) : this._cr * (1 + (this._softLand > 0 ? 0.5 : 0))) * cv;
      N = clamp(N, 0, w.dyn ? Math.min(MASS * 14, w.hit.mass() * 60) : MASS * 62);
      w.load = N;
      add(rx, ry, rz, nx * N * dt, ny * N * dt, nz * N * dt);
      if (w.dyn) w.hit.applyImpulseAtPoint({ x: -nx * N * dt * 0.5, y: -ny * N * dt * 0.5, z: -nz * N * dt * 0.5 }, { x: w.point[0], y: w.point[1], z: w.point[2] }, true);

      // wheel frame on the ground plane
      const st = w.front && !this.drifting ? delta : 0, cs = Math.cos(st), sn = Math.sin(st);
      let fx = F.x * cs + R.x * sn, fy = F.y * cs + R.y * sn, fz = F.z * cs + R.z * sn;
      let d = fx * nx + fy * ny + fz * nz; fx -= nx * d; fy -= ny * d; fz -= nz * d;
      d = 1 / (Math.hypot(fx, fy, fz) || 1); fx *= d; fy *= d; fz *= d;
      const lx = fy * nz - fz * ny, ly = fz * nx - fx * nz, lz = fx * ny - fy * nx;   // right on the ground
      const vl = vx * fx + vy * fy + vz * fz, vs = vx * lx + vy * ly + vz * lz;

      const Ng = Math.min(N, mq * -GRAVITY * 2.1);
      const muN = lerp(TUNE.muDrift * (1 + 0.12 * steer * this._driftDir), w.front ? TUNE.muFront : TUNE.muRear, g) * (1 - 0.13 * dmg) * Ng;
      // lateral: rises to a peak near 7 degrees, then falls gently, so slides are readable and recoverable
      const a = Math.abs(Math.atan2(vs, Math.max(Math.abs(vl), 3)));
      const curve = a < 0.13 ? 1 - (1 - a / 0.13) ** 2 : 1 - 0.14 * clamp((a - 0.2) / 0.5, 0, 1);
      let Fs = -Math.sign(vs) * Math.min(muN * curve, Math.abs(vs) * mq / dt * 0.55);
      // longitudinal
      let Fl = drive * MASS * (this.wheelie > 0 ? (w.front ? 0 : 0.5) : w.front ? 0.21 : 0.29);
      const stop = Math.abs(vl) * mq / dt * 0.6;
      const br = (brake * TUNE.brake * (1 - 0.15 * dmg) * (w.front ? 0.3 : 0.2) + coast * 0.25 + (w.front ? 0 : handbrake * TUNE.brake * 0.5)) * MASS;
      if (br > 0) Fl -= Math.sign(vl) * Math.min(br, stop);
      if (parked) {   // static friction: integrate until the slope is held exactly
        w.staticF = clamp(w.staticF - vl * mq / dt * 0.12, -muN, muN); w.staticL = clamp(w.staticL - vs * mq / dt * 0.12, -muN, muN);
        Fl = -vl * mq / dt * 0.5 + w.staticF; Fs = -vs * mq / dt * 0.5 + w.staticL;
      } else { w.staticF = 0; w.staticL = 0; }
      const lim = muN * 1.12;
      Fl = clamp(Fl, -lim * 0.92, lim * 0.92);
      const latMax = this.drifting ? muN : Math.sqrt(Math.max(0.12, 1 - (Fl / lim) ** 2)) * lim;
      Fs = clamp(Fs, -latMax, latMax);
      // apply above the contact so the body leans and squats but never trips over its own tyres
      const h = Math.abs(ry) * 0.42, qx = rx + U.x * h, qy = ry + U.y * h, qz = rz + U.z * h;
      add(qx, qy, qz, (fx * Fl + lx * Fs) * dt, (fy * Fl + ly * Fs) * dt, (fz * Fl + lz * Fs) * dt);

      // visuals and effects
      const slide = clamp((a - 0.14) / 0.3, 0, 1) * clamp((sp - 2) / 5, 0, 1);
      const lock = this.braking && brake > 0.8 && avF > 8 ? 0.45 : 0;
      const spinUp = drive > 6 && avF < 5 && !w.front ? 0.6 : 0;
      w.slip = damp(w.slip, Math.max(slide, lock, spinUp, this.drifting && !w.front ? 0.7 : 0), 18, dt);
      w.skid = w.slip > 0.3 ? w.slip : 0;
      slipMax = Math.max(slipMax, w.slip);
      const target = (vl + (this.drifting && !w.front ? 9 : spinUp * 12)) / w.r * (lock && !w.front ? 0.35 : 1) * (handbrake && !w.front ? 0 : 1);
      w.spinV = damp(w.spinV, target, 25, dt);
    }
    this.slip = slipMax;

    // ---- yaw control
    const angI = (ax, ay, az) => { // angular acceleration in body axes (right, up, back)
      const lx = ax * INERTIA.x * dt, ly = ay * INERTIA.y * dt, lz = az * INERTIA.z * dt;
      tx += R.x * lx + U.x * ly - F.x * lz; ty += R.y * lx + U.y * ly - F.y * lz; tz += R.z * lx + U.z * ly - F.z * lz;
    };
    const wx = W.dot(R), wy = W.dot(U), wz = -W.dot(F);
    const yawR = -wy - this._baseYaw;                                         // + = turning right
    if (wd >= 2 && free) {
      const part = wd / 4;
      if (this.drifting) {
        const bd = -this._driftDir * driftT;
        const des = clamp(this._chiRate + 3.6 * (beta - bd), -3.4, 3.4);
        angI(0, -clamp((des - yawR) * 9, -16, 16) * part, 0);
      } else {
        // stability: follow the yaw rate the steering asks for; helps catch slides without hiding them
        const des = clamp(vF * Math.tan(delta) / S.wb, -TUNE.latTarget / Math.max(sp, 3), TUNE.latTarget / Math.max(sp, 3)) + (g < 1 && sp > 5 ? beta * 2.2 * Math.sign(vF || 1) : 0);
        if (this.wheelie > 0.3) angI(0, -clamp((des * 0.8 - yawR) * 16, -20, 20), 0);           // front tyres are up: steered by the driver's weight
        else angI(0, -clamp((des - yawR) * lerp(3, 6, clamp(sp / 25, 0, 1)), -9, 9) * part, 0);
        if (drift && Math.abs(steer) > 0.3 && throttle > 0 && avF <= 5) angI(0, -(steer * 3 - yawR) * 9 * part, 0);   // donuts
      }
    }

    // ---- beached or wedged
    const help = free && !dying && this.up.y > 0.5 ? this._freeUp(dt, throttle, steer, wd) : null;
    if (help) {
      if (help.beached && sp < 5) { const G = this._gn, fg = F.dot(G), b = MASS * throttle * 9 * dt; jx += (F.x - G.x * fg) * b; jy += (F.y - G.y * fg) * b + MASS * 2.5 * dt; jz += (F.z - G.z * fg) * b; }
      if (Math.abs(steer) > 0.2 && sp < 3) angI(0, -clamp((steer * (throttle < 0 ? -1 : 1) * 1.7 - yawR) * 9, -13, 13), 0);
    }

    // ---- wheelie: the nose is held at an angle over the back axle, let down gently, and kept level sideways
    if (this.wheelie > 0 && wd >= 1 && wd <= 4) {
      const G = this._gn, nose = Math.asin(clamp(F.x * G.x + F.y * G.y + F.z * G.z, -1, 1)), side = Math.asin(clamp(R.x * G.x + R.y * G.y + R.z * G.z, -1, 1));
      const des = clamp((this._wheelieNose * this.wheelie - nose) * 7, -1.5, 2.6);
      angI(clamp((des - wx) * 22 + (nose > 0.03 ? 9 : 0), -26, 34), 0, clamp((-side * 5 - wz) * 10, -14, 14));
    }
    // ---- up on two side wheels, moving or not: the tyres would carry it like that for ever, so bring it back down flat
    if (free && !dying) {
      const G = this._gn, wall = G.y < 0.5 && wd > 0;                // tyres on a wall: a wall is not a road, down is down
      const side = Math.asin(clamp(wall ? R.y : R.x * G.x + R.y * G.y + R.z * G.z, -1, 1)), low = wall || (wd > 0 ? wd < 4 : this._airT < 0.3 && this._sideT > 0);
      this._sideT = low && Math.abs(side) > 0.2 ? (this._sideT || 0) + dt : 0;
      if (this._sideT > 0.3 && !this._rightT) {
        const over = Math.min(1, (this._sideT - 0.3) * 3);
        angI(0, 0, clamp((-Math.sign(side) * clamp(Math.abs(side) * 4, 1, 4) - wz) * 14, -34, 34) * over);
        if (U.y < 0.7) { jy += MASS * 5 * dt * over; if (wall) { jx += G.x * MASS * 7 * dt * over; jz += G.z * MASS * 7 * dt * over; } }       // take some weight off the tyres that prop it up
        this._flip.dirty = true;
      }
    }
    // boosting lifts the nose a little
    if (this._boostOn && wd >= 3 && vF > 5 && !this.wheelie) angI(6.5, 0, 0);

    // ---- in the air
    if (wd === 0 && free && !dying) {
      const lie = !!this._leaning, dead = this._stuck > 0.35 ? 2.4 : 1;               // lying on the roof or side: enough torque to roll back over
      const axis = (inp, rate, max, acc, rest) => (inp ? clamp((inp * max - rate) * 9, -acc, acc) : clamp(-rate * rest, -acc * 0.6, acc * 0.6));
      // a tonne of car: it takes a moment to start turning and a moment to stop
      let ax = axis(lie ? 0 : -pitch, wx, TUNE.airPitchRate, TUNE.airPitchAcc * dead, 2.3);
      let az = axis(lie ? 0 : -roll, wz, TUNE.airRollRate, TUNE.airRollAcc * dead, 2.4);
      const ay = axis(-steer, wy, TUNE.airYawRate, TUNE.airYawAcc, 1.6);
      if (!pitch && !roll && this._airT > 0.12 && this._stuck === 0) {
        // nose follows the flight path a little when the car is already about level; never saves a bad landing
        const hs = Math.hypot(V.x, V.z), climb = clamp(Math.atan2(V.y, Math.max(hs, 6)), -0.35, 0.35);
        const nose = Math.asin(clamp(F.y, -1, 1)), lean = Math.asin(clamp(R.y, -1, 1));
        if (U.y > 0.82 && vF > 6) { ax += clamp((climb * 0.7 - nose) * 5, -2.2, 2.2); az += clamp(-lean * 6, -2.2, 2.2); }
      }
      angI(ax, ay, az);
      if (this._boostOn) { const b = MASS * TUNE.airBoost * dt; jx += F.x * b; jy += F.y * b; jz += F.z * b; }
    }
    // drag
    const dr = (0.3 + 0.0009 * sp * sp) * (sp > 1 ? 1 : 0) * MASS * dt * (wd ? 1 : 0.25) / Math.max(sp, 1);
    if (free || sp > 1) { jx -= ux * dr; jy -= uy * dr * 0.3; jz -= uz * dr; }

    if (this._pushV > 0) { // the reward for a landed flip, fed in over a third of a second
      const d = Math.min(this._pushV, this._pushRate * dt), G = this._gn, fg = F.dot(G), s = vF < -3 ? -1 : 1; this._pushV -= d;
      if (avF < TUNE.boostTop * (this.gearing || 1) - 1) { const b = MASS * d * s; jx += (F.x - G.x * fg) * b; jy += (F.y - G.y * fg) * b; jz += (F.z - G.z * fg) * b; }
    }
    const tumbling = wd === 0 && this._airT > 0.15 && !dying ? clamp((Math.hypot(wx, wz) - 1) / 2, 0, 1) : 0;   // flipping cars come down heavier
    jy += GRAVITY * MASS * dt * (1 + 0.18 * tumbling);
    if (jx || jy || jz) this.body.applyImpulse({ x: jx, y: jy, z: jz }, true);
    if (tx || ty || tz) this.body.applyTorqueImpulse({ x: tx, y: ty, z: tz }, true);
    this._pre = { x: V.x + jx / MASS, y: V.y + jy / MASS, z: V.z + jz / MASS };
    if (this._stop?.on) { const k = this._stop, v = this.body.linvel(), d = v.x * k.x + v.y * k.y + v.z * k.z; k.on = false; if (d < 0) this.body.setLinvel({ x: v.x - k.x * d * 1.05, y: v.y - k.y * d * 1.05, z: v.z - k.z * d * 1.05 }, true); }   // shows up as a crash in postStep
    this._flipStep(dt, wd, wx, wy, W.dot(F));
    this.boosting = this._boostOn || this._flameT > 0;

    // parked long enough: sleep
    const still = sp < 0.06 && W.lengthSq() < 0.004 && wd === 4 && (idle || this.frozen) && !dying && !this.wheels.some((w) => w.plat);
    this._restT = still ? this._restT + dt : 0;
    if (this._restT > 0.6) { this.body.setLinvel({ x: 0, y: 0, z: 0 }, false); this.body.setAngvel({ x: 0, y: 0, z: 0 }, false); this.body.sleep(); this._pre = null; }

    this._stuck = wd <= 1 && sp < 2.5 && this._airT > 0.25 ? this._stuck + dt : (wd >= 2 || sp > 5 ? 0 : this._stuck);
    const vis = this.drifting ? clamp(beta * 0.85 + this.steerSm * 0.12, -TUNE.maxSteer, TUNE.maxSteer) : lerp(delta, this.steerSm * TUNE.maxSteer, 0.25);
    this.steerAngle = damp(this.steerAngle, vis, 18, dt);
    this._engine(dt, throttle, avF);
    this._repairStep(dt);
  }

  _engine(dt, throttle, avF) {
    if (this.reversing) this.gear = -1;
    else {
      if (this.gear < 1) this.gear = 1;
      const top = GEARS[this.gear - 1];
      if (avF > top * 0.97 && this.gear < 6 && this.wheelsDown) { this.gear++; this._shiftT = 0.09; }
      else if (this.gear > 1 && avF < GEARS[this.gear - 2] * 0.72) this.gear--;
    }
    const t = this.reversing ? TUNE.reverseTop : GEARS[Math.max(0, this.gear - 1)];
    const lo = this.gear > 1 ? 0.3 : 0.14;
    let r = lo + (1 - lo) * clamp(avF / t, 0, 1);
    if ((!this.grounded || this.frozen) && Math.abs(throttle) > 0.1) r = Math.max(r, 0.88);
    if (this.drifting) r = Math.max(r, 0.72);
    this.rpm = damp(this.rpm, r, r > this.rpm ? 9 : 6, dt);
    for (const w of this.wheels) {
      if (!w.contact && this.mode !== 'remote') w.spinV = damp(w.spinV, throttle > 0 ? 95 : throttle < 0 ? -30 : 0, throttle ? 3 : 0.4, dt);
      w.steer = w.front ? this.steerAngle : 0;
      w.spin = (w.spin + w.spinV * dt) % (Math.PI * 2);
    }
  }

  _repairStep(dt) {
    if (this.repairCooldown > 0) this.repairCooldown = Math.max(0, this.repairCooldown - dt);
    if (this._repairT > 0) {
      this._repairT -= dt;
      this.repairing = clamp(1 - this._repairT / TUNE.repairTime, 0, 1);
      if (this._repairT <= 0) {
        this._repairT = 0; this.repairing = 0; this._clearDamage();
        if (this.mode !== 'remote') this.repairCooldown = TUNE.repairCooldown;
      }
    }
  }

  get canRepair() { return !this.repairLocked && this._wreckT < 0 && this.repairCooldown <= 0 && this._repairT <= 0 && this.damage > 0.02 && !this.disposed; }
  tryRepair() {
    if (this.mode === 'remote' || !this.canRepair) return false;
    this._startRepair(); return true;
  }
  /** Take some damage off. Returns how much. All of it gone = the bodywork springs back too. */
  _heal(k) {
    if (!(k > 0) || this.damage <= 0 || this._wreckT >= 0 || this._repairT > 0) return 0;
    const was = this.damage; this.damage = Math.max(0, was - k);
    if (this.damage < 0.02) this._startRepair();
    return Math.min(was, k);
  }
  _startRepair() {
    this._repairT = TUNE.repairTime; this.repairing = 0.001; this.repairSeq = ((this.repairSeq || 0) + 1) % 1000;
    this.mesh?.repair(TUNE.repairTime);
    this._emit('repair', { time: TUNE.repairTime });
  }

  // ---------------------------------------------------------------- after the physics step
  postStep(dt) {
    if (this.disposed) return;
    this._read();
    if (this.hidden) return this._stepDebris(dt);
    const P = this.position, V = this.velocity;
    if (Math.abs(P.y) < 1e4) (this._good ||= [0, 0, 0]), this._good[0] = P.x, this._good[1] = P.y, this._good[2] = P.z;
    this._crashT += dt;
    this.scrape = null;
    if (this._pre && !this.ghost) {
      const dx = V.x - this._pre.x, dy = V.y - this._pre.y, dz = V.z - this._pre.z, s = Math.hypot(dx, dy, dz);
      if (s > 0.12) this._contact(dx / s, dy / s, dz / s, s);
    }
    if (this.mode !== 'remote') this._limit();
    this._stepDebris(dt);
  }

  /** Nothing in the world may throw a car faster than this. */
  _limit() {
    const V = this.velocity, W = this.angularVelocity, v2 = V.lengthSq(), w2 = W.lengthSq();
    if (v2 > MAX_SPEED * MAX_SPEED) { V.setLength(MAX_SPEED); this.body.setLinvel({ x: V.x, y: V.y, z: V.z }, true); }
    if (w2 > MAX_SPIN * MAX_SPIN) { W.setLength(MAX_SPIN); this.body.setAngvel({ x: W.x, y: W.y, z: W.z }, true); }
  }

  _contact(nx, ny, nz, s) {
    // find where we touched: rapier keeps the manifolds of the step that just ran
    const { physics } = this.ctx;
    let px = 0, py = 0, pz = 0, n = 0, truck = false, car = false, prop = false, hazard = false;
    for (const c of this.colliders) {
      physics.contactPairsWith(c, (o) => {
        physics.contactPair(c, o, (m) => {
          const k = m.numSolverContacts();
          for (let i = 0; i < k; i++) {
            const q = m.solverContactPoint(i);
            if (q && Number.isFinite(q.x + q.y + q.z)) { px += q.x; py += q.y; pz += q.z; n++; }
          }
          if (k) { const b = o.parent(); if (b?.truck) truck = true; if (b && b.isKinematic()) hazard = true; else if (b && b.isDynamic()) { if (b.mass() > 900) car = true; else prop = true; } }
        });
      });
    }
    const P = this.position;
    if (n) { px /= n; py /= n; pz /= n; } else if (s > 2) { // contact already separated: use the box point facing the hit
      _q.copy(this.quaternion).invert(); _v.set(-nx, -ny, -nz).applyQuaternion(_q);
      const h = this.half, t = 1 / Math.max(Math.abs(_v.x) / h[0], Math.abs(_v.y) / h[1], Math.abs(_v.z) / h[2], 1e-3);
      _v.multiplyScalar(t); _v.y = clamp(_v.y, -0.2, 0.4); _v.applyQuaternion(this.quaternion).add(P); px = _v.x; py = _v.y; pz = _v.z;
    } else return;
    const point = [px, py, pz], normal = [nx, ny, nz];
    if (hazard && this.mode !== 'remote') { // buses, the wrecking ball and the bridge have no mass limit, so cap what they do to us
      const pre = this._pre, V = this.velocity, k = Math.min(s, HAZ_KICK) / s;
      const y = Math.min(pre.y + ny * s * k, Math.max(HAZ_UP, pre.y));
      if (k < 1 || y < V.y - 1e-3) { V.set(pre.x + nx * s * k, y, pre.z + nz * s * k); this.body.setLinvel({ x: V.x, y: V.y, z: V.z }, true); s *= k; }
      const W = this.angularVelocity; if (W.lengthSq() > 64) { W.setLength(8); this.body.setAngvel({ x: W.x, y: W.y, z: W.z }, true); }
    }
    const tang = Math.sqrt(Math.max(0, this.velocity.lengthSq() - this.velocity.dot(_v.set(nx, ny, nz)) ** 2));
    if (tang > 3) this.scrape = { point, normal, speed: tang };
    if (car) this._soft = 0.3;
    if (this._flip.air > 0.2 && s > (ny > 0.6 && this.up.y > 0.35 ? 14 : 4)) this._flip.dirty = true;   // tumbling along on the bodywork is not a stunt
    if (s < 1.6) return;
    // belly on a ramp or a flat landing is not a crash
    const under = nx * this.up.x + ny * this.up.y + nz * this.up.z;
    const eff = (under > 0.55 ? Math.max(0, s - 4) * 0.4 : s) * (this._launchT > 0 && !car && !hazard ? 0.3 : 1);   // brushing what we just jumped off is not a crash
    if (this._crashT > 0.18) { this._crashSum = 0; this._crashPeak = 0; }
    this._crashT = 0;
    const dmgOf = this.mortal ? mortalDamage : damageOf, most = this.mortal ? 0.30 : 0.55, before = dmgOf(this._crashSum);
    this._crashSum += eff;
    if (s > this._crashPeak * 1.25 && s > 2) { this._crashPeak = s; this._emit('impact', { point, normal, strength: s, car, prop, hazard }); }
    if (this.mode === 'remote' || this._wreckT >= 0) return;
    if (this._repairT > 0) return;
    let add = Math.min(dmgOf(this._crashSum), most) - Math.min(before, most);
    // a lorry costs about a fifth, with whatever it throws us into just after
    if (truck && this._simT - (this._truckAt ?? -1e9) > TRUCK_MS) { this._truckAt = this._simT; this._truckSum = 0; }
    if (this._simT - (this._truckAt ?? -1e9) <= TRUCK_MS) { add = Math.min(add, Math.max(0, TRUCK_DMG * clamp(this.durability || 1, 0.1, 20) - this._truckSum)); this._truckSum += add; }
    if (add > 0) { this._hurt(add); this._pull = clamp(this._pull + (nx * this.right.x + nz * this.right.z) * 0.5 + (Math.random() - 0.5) * 0.3, -1, 1); }
    if (eff > 2.6) this._dentAt(point, normal, Math.min(60, eff));
    this._fatalCheck({ point, normal, strength: s, car, prop, hazard });
  }

  /** Apply one dent in body space. `dir` is the push direction (into the car). */
  _dent(d) {
    this.dents.push(d); if (this.dents.length > 3) this.dents.shift();
    this._dentTotal += damageOf(d.strength);
    if (this.mesh?.dent(d.pos, d.dir, d.strength)) this._emit('glass', { point: _v.fromArray(d.pos).applyQuaternion(this.quaternion).add(this.position).toArray() });
    if (this.mode !== 'remote') {
      for (let i = 0; i < PANELS.length; i++) {
        if (this.panelState[i] === 2) continue;
        const c = this._centres[i], mirror = i >= 6;
        const dist = Math.hypot(c[0] - d.pos[0], (c[1] - d.pos[1]) * 0.7, (c[2] - d.pos[2]) * 0.8), reach = 0.75 + d.strength * 0.03;
        if (dist > reach) continue;
        this.panelHealth[i] -= d.strength * (mirror ? 0.09 : 0.033) * (1 - 0.6 * dist / reach);
        const st = this.panelHealth[i] <= 0 && (mirror || d.strength > 9) ? 2 : this.panelHealth[i] < 0.5 && !mirror ? 1 : 0;
        if (st > this.panelState[i]) this._setPanel(i, st);
      }
    }
  }

  _setPanel(i, st) {
    const was = this.panelState[i];
    if (was === st) return;
    this.panelState[i] = st;
    if (st === 2) this._detach(i);
    else this.mesh?.setPanel(i, st);
  }

  _detach(i, blast = false) {
    const { physics, RAPIER, scene } = this.ctx;
    this.panelState[i] = 2;
    const part = this.mesh?.detachPanel(i, false, blast);            // {mesh, center:[local], half:[..]}
    if (part && !this.ghost) {
      while (this._debris.length > 7) this._dropDebris(this._debris[0]);
      const p = _v.fromArray(part.center).applyQuaternion(this.quaternion).add(this.position);
      const q = this.quaternion, v = this.velocity, out = p.clone().sub(this.position).normalize(), kick = blast ? 8 : 2, spin = blast ? 11 : 5;
      const b = physics.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(p.x, p.y + 0.05, p.z).setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
        .setLinvel(v.x * (blast ? 0.4 : 0.75) + out.x * kick, v.y * (blast ? 0.3 : 1) + (blast ? 7 + (i % 3) * 2 : 2.5), v.z * (blast ? 0.4 : 0.75) + out.z * kick).setAngvel({ x: out.z * spin, y: 2 - (i % 3) * 2, z: -out.x * spin }).setAngularDamping(0.4));
      const h = part.half, c = physics.createCollider(RAPIER.ColliderDesc.cuboid(Math.max(0.03, h[0] * 0.92), Math.max(0.03, h[1] * 0.92), Math.max(0.03, h[2] * 0.92))
        .setDensity(60).setFriction(0.6).setRestitution(0.2).setCollisionGroups(GROUPS.debris), b);
      scene.add(part.mesh);
      const rec = { body: b, col: c, mesh: part.mesh, life: 14, p0: p.clone(), p1: p.clone(), q0: q.clone(), q1: q.clone() };
      part.mesh.position.copy(p); part.mesh.quaternion.copy(q);
      this._debris.push(rec);
    }
    if (!blast) this._emit('detach', { part: PANELS[i] });
  }
  _stepDebris(dt) {
    for (let i = this._debris?.length - 1; i >= 0; i--) {
      const d = this._debris[i]; d.life -= dt;
      const p = d.body.translation(), q = d.body.rotation();
      d.p0.copy(d.p1); d.q0.copy(d.q1); d.p1.set(p.x, p.y, p.z); d.q1.set(q.x, q.y, q.z, q.w);
      if (d.life <= 0 || p.y < -80 || !finite3(p)) this._dropDebris(d);
    }
  }
  _dropDebris(d) {
    const i = this._debris.indexOf(d); if (i >= 0) this._debris.splice(i, 1);
    this.ctx.physics.removeRigidBody(d.body);             // removes its collider too
    d.mesh.parent?.remove(d.mesh); d.mesh.geometry.dispose();
  }

  // ---------------------------------------------------------------- rendering
  sync(alpha, dt) {
    if (this.disposed) return;
    const a = clamp(alpha, 0, 1);
    this.group.position.lerpVectors(this._pPrev, this.position, a);
    this.group.quaternion.copy(this._qPrev).slerp(this.quaternion, a);
    if (this.mesh) {
      this.mesh.update(dt, {
        wheels: this.wheels, brake: this.braking, reverse: this.reversing, lights: this.lights && this._wreckT < 0, boost: this.boosting,
        damage: this.damage, char: this._wreckT, speed: this.speed, accel: this._visAccel(dt), rpm: this.rpm, steer: this.steerAngle, air: this.airTime, hideDriver: this.hideDriver, honk: this.honk, drift: this.drifting, near: this.mode === 'local',
      });
    }
    for (const d of this._debris) {
      d.mesh.position.lerpVectors(d.p0, d.p1, a); d.mesh.quaternion.copy(d.q0).slerp(d.q1, a);
      if (d.life < 0.6) d.mesh.scale.setScalar(Math.max(0.01, d.life / 0.6));
    }
  }
  _visAccel(dt) { // acceleration in body axes, for swinging panels
    const L = this._lastV ||= this.velocity.clone(), o = this._acc ||= new THREE.Vector3();
    if (dt > 1e-4) { _v.copy(this.velocity).sub(L).divideScalar(dt); _v.applyQuaternion(_q.copy(this.quaternion).invert()); _v.clampLength(0, 60); o.lerp(_v, 0.4); L.copy(this.velocity); }
    return o;
  }

  // ---------------------------------------------------------------- control from the game
  setTeam(t) { this.team = TEAM_COLOR[t] !== undefined ? t : 'grey'; this.mesh?.setColor(TEAM_COLOR[this.team]); }
  /** Stickers: a string from decals.js packDecals. Anything unknown is ignored. */
  setDecals(packed) { const s = packDecals(unpackDecals(packed)); if (s === this._decals) return; this._decals = s; this.mesh?.setDecals(s); }
  get decals() { return this._decals || ''; }

  /** Which character is at the wheel, 0..7. */
  setDriver(i) { this.driver = num(i) ? clamp(i | 0, 0, DRIVERS.length - 1) : 0; this.mesh?.setDriver(this.driver); }
  headlights(on) { this.lights = !!on; }

  _place(x, y, z, q) {
    const b = this.body;
    b.setTranslation({ x, y, z }, true); b.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }, true);
    b.setLinvel({ x: 0, y: 0, z: 0 }, true); b.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this._read(); this._pPrev.copy(this.position); this._qPrev.copy(this.quaternion);
    this.group.position.copy(this.position); this.group.quaternion.copy(this.quaternion);
    this._pre = null; this._leaning = false; this._restT = 0; this._stuck = this._tipT = this._rightT = this._perchT = this._sideT = 0; this._tried = null; this._airT = 0; this.airTime = 0; this._chi = null; this.drifting = false; this._ahead = null; this._looseT = 0; if (this._stop) this._stop.on = false; this._flameT = this._pushV = 0; this._flipReset(); this.steerSm = 0; this._grip = 1;
    this._crashT = 0; this._crashSum = 0; this._lastV?.set(0, 0, 0);
  }

  /** pos is a point on the ground (it is fine to pass a slightly higher one). Restores the car unless keepDamage. */
  respawn(pos, yaw = 0, { keepDamage = false } = {}) {
    const p = Array.isArray(pos) ? pos : [pos.x, pos.y, pos.z];
    if (!p.every(num)) return;
    if (this._wreckT >= 0) { this._unwreck(); keepDamage = false; }
    if (!keepDamage) {
      const seq = this._dentSeq; this._resetState(); this._dentSeq = seq || 0;
      if (this.mesh) this.mesh.reset();
      this.repairSeq = ((this.repairSeq || 0) + 1) % 1000;
    }
    _q2.setFromAxisAngle(_v.set(0, 1, 0), num(yaw) ? yaw : 0);
    this._place(p[0], p[1] + COM_H + 0.03, p[2], _q2.clone());
    this._buf.length = 0; this._teleport = ((this._teleport || 0) + 1) % 2;
  }

  /** Move a stuck car, keeping its damage and repair cooldown. Other cars pass through it for a moment. */
  unstick(pos, yaw = 0) {
    const p = Array.isArray(pos) ? pos : pos && [pos.x, pos.y, pos.z];
    if (this._wreckT >= 0 || !p || p.length < 3 || !p.every(num)) return false;
    this.respawn(p, yaw, { keepDamage: true });
    this.boosting = false; this.scrape = null; this._graceT = 0.6; this._applyGroups();
    return true;
  }
  /** Collisions with cars come back only once the boxes are apart: switched on inside another car, the solver would throw both. */
  _graceStep(dt) {
    this._graceT -= dt;
    if (this._graceT > 0 && !this._graceOver) return;
    const h = this.half, c = _v.fromArray(this.boxOffset).applyQuaternion(this.quaternion).add(this.position), q = this.quaternion;
    const box = this._probe ||= new this.ctx.RAPIER.Cuboid(h[0] + 0.05, h[1] + 0.05, h[2] + 0.05);
    const hit = this.ctx.physics.intersectionWithShape({ x: c.x, y: c.y, z: c.z }, { x: q.x, y: q.y, z: q.z, w: q.w }, box, undefined, FIND_CAR, undefined, this.body);
    if (!hit) { if (this._graceT <= 0) { this._graceT = 0; this._graceOver = 0; this._applyGroups(); } return; }
    this._graceT = Math.max(this._graceT, dt * 0.5); this._graceOver = (this._graceOver || 0) + dt;
    const o = hit.parent()?.translation();
    if (!o || this.mode === 'remote' || this.frozen || this._wreckT >= 0 || this._graceOver < 0.25) return;
    // slide out sideways, the short way, at a walking pace
    const P = this.position, R = this.right, F = this.forward, dx = P.x - o.x, dz = P.z - o.z, side = dx * R.x + dz * R.z < 0 ? -1 : 1, along = clamp((dx * F.x + dz * F.z) / 4, -1, 1);
    let x = R.x * side * (1 - Math.abs(along)) + F.x * along, z = R.z * side * (1 - Math.abs(along)) + F.z * along; const l = Math.hypot(x, z) || 1; x /= l; z /= l;
    const V = this.velocity, want = Math.min(2.6, 1.2 + this._graceOver), have = V.x * x + V.z * z;
    if (have < want) { this.body.setLinvel({ x: V.x + x * (want - have), y: V.y, z: V.z + z * (want - have) }, true); V.x += x * (want - have); V.z += z * (want - have); }
  }

  // ---------------------------------------------------------------- the end of a car
  /** Blow the car up. dir = optional [x,y,z] push. Works for local, bot and remote cars. Returns false if it is already gone. */
  explode(dir) {
    if (this.disposed || this._wreckT >= 0) return false;
    const d = Array.isArray(dir) ? dir : dir && [dir.x, dir.y, dir.z];
    const ok = d && d.length > 2 && d.every(num), l = ok ? Math.hypot(d[0], d[1], d[2]) : 0, dx = l > 1e-6 ? d[0] / l : 0, dz = l > 1e-6 ? d[2] / l : 0;
    this._read(); this._startWreck();
    for (let i = 0; i < PANELS.length; i++) if (this.panelState[i] !== 2 && !(i > 5 && this.ctx.quality === 'low')) this._detach(i, true);
    this.panelState.fill(2); this.mesh?.wreck();
    const V = this.velocity, a = this._simT * 0.013 + this.id;             // varied but not random per frame
    this.body.setLinvel({ x: clamp(V.x * 0.45, -16, 16) + dx * 4, y: clamp(V.y * 0.3, -2, 3) + 7.2, z: clamp(V.z * 0.45, -16, 16) + dz * 4 }, true);
    const r = this.right, f = this.forward, s1 = Math.sin(a) > 0 ? 1 : -1, pt = 1.6 + Math.cos(a * 1.7), rl = s1 * (2.6 + Math.sin(a * 2.3));
    this.body.setAngvel({ x: r.x * pt + f.x * rl, y: r.y * pt + f.y * rl + 1.2 * s1, z: r.z * pt + f.z * rl }, true);
    this._pre = null;
    this._emit('explode', { point: this.position.toArray() });
    return true;
  }
  _startWreck() {
    this._wreckT = 0; this.exploding = true; this.damage = 1; this._wreckTele = this._netTele; this._netWreckSeen = false;
    this._repairT = 0; this.repairing = 0; this.repairCooldown = 0; this.honk = false; this.boosting = this.drifting = this.braking = this.reversing = false; this.slip = 0; this.throttle = 0;
    this._graceT = 0; this.body.wakeUp(); this._applyGroups();                // from now on it only meets the ground and walls
  }
  _wreckStep(dt) {
    if (this.hidden) return false;
    this._wreckT += dt;
    if (this._wreckT >= WRECK_AT) this.wrecked = true;
    if (this._wreckT >= BURN) { this._vanish(); return false; }
    return true;
  }
  _vanish() {
    this.wrecked = this.hidden = true; this.exploding = false; this._wreckT = BURN; this._pre = null; this.speed = 0; this.rpm = 0; this.airTime = this._airT = 0;
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, false); this.body.setAngvel({ x: 0, y: 0, z: 0 }, false); this._applyGroups(); this.body.sleep();
    this.group.visible = false; this.velocity.set(0, 0, 0); this.angularVelocity.set(0, 0, 0); this._pPrev.copy(this.position); this._qPrev.copy(this.quaternion);
    for (const w of this.wheels) { w.contact = false; w.slip = w.skid = 0; }
  }
  _unwreck() {
    this._wreckT = -1; this.exploding = this.wrecked = this.hidden = false; this._clearedAt = this._simT;
    this._resetState(); this.mesh?.reset(); this.group.visible = true; this.body.wakeUp(); this._applyGroups();
  }

  /** Turn the car upright where it is. Returns false when used again too soon. */
  recover() {
    if (this.mode === 'remote' || this.frozen || this._wreckT >= 0 || this._simT - (this._recT ?? -1e9) < 1200) return false;
    this._recT = this._simT;
    const f = this.forward, yaw = Math.hypot(f.x, f.z) > 0.15 ? Math.atan2(-f.x, -f.z) : Math.atan2(this.up.x, this.up.z);
    _q2.setFromAxisAngle(_v.set(0, 1, 0), yaw);
    const lift = this.up.y > 0.75 ? 0.35 : 0.7;
    this._place(this.position.x, this.position.y + lift, this.position.z, _q2.clone());
    return true;
  }

  setFrozen(on) {
    on = !!on; if (on === this.frozen) return; this.frozen = on;
    if (this.mode === 'remote') return;
    this.body.setEnabledTranslations(!on, true, !on, true);
    this.body.setEnabledRotations(true, !on, true, true);
    if (on) { const v = this.body.linvel(); this.body.setLinvel({ x: 0, y: Math.min(0, v.y), z: 0 }, true); this.body.setAngvel({ x: 0, y: 0, z: 0 }, true); }
    else this.body.wakeUp();
  }

  setGhost(on) { this._ghostReq = !!on; this._applyGhost(this._ghostReq || !!this._ghostNet); }
  _applyGhost(on) {
    if (on === this.ghost) return; this.ghost = on;
this._applyGroups();
    this.mesh?.setGhost(on);
  }

  _applyGroups() {
    const thin = this.ghost || this._wreckT >= 0;
    for (const c of this.colliders) {
      const sk = c === this.skirt;
      c.setCollisionGroups(this.hidden ? 0 : thin ? (sk ? 0 : GROUPS.ghost) : this._graceT > 0 || this._netGrace ? (sk ? GRACE_SKIRT : GRACE_HULL) : sk ? SKIRT : GROUPS.car);
    }
  }

  /** Exhaust tips in body space [[x,y,z], ...], for flames and smoke. */
  get exhausts() { return shapeOf(this.style).exhausts; }

  /** Metres between the two car boxes, 0 when they touch. */
  obbDistance(o) {
    const centre = (v, out) => out.fromArray(v.boxOffset).applyQuaternion(v.quaternion).add(v.position);
    const ca = centre(this, new THREE.Vector3()), cb = centre(o, new THREE.Vector3());
    if (ca.distanceTo(cb) > 40) return ca.distanceTo(cb) - 5;
    const near = (v, c, p) => { // closest point of v's box to p
      _q.copy(v.quaternion).invert(); _v.copy(p).sub(c).applyQuaternion(_q);
      _v.set(clamp(_v.x, -v.half[0], v.half[0]), clamp(_v.y, -v.half[1], v.half[1]), clamp(_v.z, -v.half[2], v.half[2]));
      return _v.applyQuaternion(v.quaternion).add(c).clone();
    };
    let p = cb.clone(), q = null, d = 0, last = 1e9;
    for (let i = 0; i < 40; i++) {
      q = near(this, ca, p); p = near(o, cb, q); d = p.distanceTo(q);
      if (last - d < 1e-4) break; last = d;
    }
    return d < 0.02 ? 0 : d;
  }

  // ---------------------------------------------------------------- network
  getNet() {
    const p = this.position, v = this.velocity, w = this.angularVelocity, q = [this.quaternion.x, this.quaternion.y, this.quaternion.z, this.quaternion.w];
    let m = 0; for (let i = 1; i < 4; i++) if (Math.abs(q[i]) > Math.abs(q[m])) m = i;
    const s = q[m] < 0 ? -1 : 1, r = Math.round, f = [];
    for (let i = 0; i < 4; i++) if (i !== m) f.push(r(q[i] * s * 1400));
    let parts = 0; this.panelState.forEach((x, i) => { parts |= x << (i * 2); });
    const flags = (this.boosting ? F_BOOST : 0) | (this.drifting ? F_DRIFT : 0) | (this.braking ? F_BRAKE : 0) | (this.honk ? F_HONK : 0) | (this.lights ? F_LIGHTS : 0)
      | (this.airTime > 0 ? F_AIR : 0) | (this.reversing ? F_REVERSE : 0) | (this.ghost ? F_GHOST : 0) | (Math.abs(this.throttle) > 0.1 ? F_THROTTLE : 0) | (this._teleport ? F_TELE : 0) | (this._wreckT >= 0 ? F_WRECK : 0) | (this._graceT > 0 ? F_GRACE : 0);
    const out = [r(this._simT) % TMOD, r(p.x * 100), r(p.y * 100), r(p.z * 100), m, f[0], f[1], f[2],
      r(v.x * 20), r(v.y * 20), r(v.z * 20), r(w.x * 20), r(w.y * 20), r(w.z * 20), flags, r(clamp(this.steerAngle, -1, 1) * 50), r(this.damage * 100), this.repairSeq || 0, parts, r(this.boostFuel * 50)];
    for (const d of this.dents) {
      out.push(d.seq, r(d.pos[0] * 50), r(d.pos[1] * 50), r(d.pos[2] * 50),
        (r(d.dir[0] * 10) + 10) * 441 + (r(d.dir[1] * 10) + 10) * 21 + r(d.dir[2] * 10) + 10, r(d.strength));
    }
    return out;
  }

  /** Remote cars only. Returns false when the data was rejected. Never trusts anything in it. */
  pushNet(a, nowMs) {
    if (this.mode !== 'remote' || this.disposed || !Array.isArray(a) || a.length < NET_HEAD || a.length > NET_HEAD + 3 * NET_DENT) return false;
    for (let i = 0; i < a.length; i++) if (!num(a[i]) || Math.abs(a[i]) > 1e7) return false;
    const m = a[4] | 0; if (m < 0 || m > 3) return false;
    const c = [clamp(a[5] / 1400, -0.71, 0.71), clamp(a[6] / 1400, -0.71, 0.71), clamp(a[7] / 1400, -0.71, 0.71)];
    const big = Math.sqrt(Math.max(0.0, 1 - c[0] * c[0] - c[1] * c[1] - c[2] * c[2]));
    const qa = []; let j = 0; for (let i = 0; i < 4; i++) qa.push(i === m ? big : c[j++]);
    const q = new THREE.Quaternion(qa[0], qa[1], qa[2], qa[3]); if (q.lengthSq() < 0.1) return false; q.normalize();
    const v = new THREE.Vector3(a[8], a[9], a[10]).divideScalar(20).clampLength(0, 80), w = new THREE.Vector3(a[11], a[12], a[13]).divideScalar(20).clampLength(0, 15);
    const p = new THREE.Vector3(clamp(a[1] / 100, -5000, 5000), clamp(a[2] / 100, -200, 400), clamp(a[3] / 100, -5000, 5000));
    const s = { t: a[0] % TMOD, p, q, v, w, flags: a[14] & 4095, steer: clamp(a[15] / 50, -0.8, 0.8) };
    const B = this._buf, last = B[B.length - 1];
    let reset = !last;
    if (last) {
      let d = s.t - (last.t % TMOD); if (d < -TMOD / 2) d += TMOD; else if (d > TMOD / 2) d -= TMOD;
      if (d === 0) return true;                                   // same packet delivered again
      if (d < 0 && d > -1500) return true;                        // out of order
      s.t = last.t + d;
      const gap = Math.max(d, 50) / 1000;
      if (d < 0 || d > 3000 || (s.flags ^ last.flags) & F_TELE || p.distanceTo(last.p) > 6 + 95 * gap) reset = true;
    }
    if (this._netWrecks(s)) reset = true;
    if (this._netWreck && this._wreckT < 0 && this._simT - (this._clearedAt ?? -1e9) < 2500) { B.length = 0; return true; }   // already back here, owner not yet
    if (reset) { B.length = 0; this._play = s.t - NET_DELAY; if (this._wreckT < 0) this._snap(s); }
    B.push(s); if (B.length > 24) B.shift();
    // keep the playhead about NET_DELAY behind the newest packet at the moment it arrives
    const lag = s.t - this._play;
    if (lag > 700 || lag < -400) this._play = s.t - NET_DELAY;
    this._rate = 1 + clamp((lag - NET_DELAY) / 600, -0.12, 0.2);
    this._sinceNet = 0; this.netNow = nowMs;
    this._netState(a, reset);
    return true;
  }

  /** Follow the owner's wrecked flag. Returns true when the car has just come back. We may already know about the
   *  explosion (the game told us first), so older packets without the flag must not undo it. */
  _netWrecks(s) {
    const wf = !!(s.flags & F_WRECK), tele = s.flags & F_TELE, was = this._netWreck; this._netWreck = wf; this._netTele = tele;
    if (this._wreckT >= 0) {
      if (this._wreckTele === undefined) this._wreckTele = tele;
      if (wf) this._netWreckSeen = true;
      if (!wf && (this._netWreckSeen || tele !== this._wreckTele)) { this._unwreck(); return true; }
    } else if (wf && was === undefined) { this._startWreck(); this._netWreckSeen = true; this._snap(s); this._vanish(); }  // joined after it blew up
    else if (wf && !was && !(this._simT - (this._clearedAt ?? -1e9) < 2500)) { this._snap(s); this.explode(); this._netWreckSeen = true; }
    return false;
  }

  _netState(a, first) {
    const rep = clamp(a[17] | 0, 0, 999), parts = a[18] & 0xffff;
    if (this._netRep === undefined) { this._netRep = rep; }
    else if (rep !== this._netRep) {
      this._netRep = rep;
      if ((this.damage > 0.005 || this._dentTotal > 0 || this.panelState.some(Boolean)) && this._repairT <= 0) this._startRepair();
    }
    if (this._wreckT >= 0) { for (let i = NET_HEAD; i + NET_DENT <= a.length; i += NET_DENT) this._seen(a[i] | 0); return; }
    if (this._netWreck) return;                            // we cleared it first; wait for the owner's clean state
    const healing = this._repairT > 0;
    const dmg = clamp(a[16] / 100, 0, 1);
    if (healing) { this._heldParts = parts; for (let i = NET_HEAD; i + NET_DENT <= a.length; i += NET_DENT) if (dmg > 0.3) this._seen(a[i] | 0); return; }
    this.damage = dmg; this.boostFuel = clamp(a[19] / 50, 0, 1);
    for (let i = NET_HEAD; i + NET_DENT <= a.length; i += NET_DENT) {
      const seq = a[i] | 0; if (this._seen(seq)) continue;
      const k = clamp(a[i + 4] | 0, 0, 9260), h = this.half;
      const pos = [clamp(a[i + 1] / 50, -h[0] - 0.2, h[0] + 0.2), clamp(a[i + 2] / 50, -0.6, 1.6), clamp(a[i + 3] / 50, -h[2] - 0.2, h[2] + 0.2)];
      const dir = new THREE.Vector3(Math.floor(k / 441) - 10, Math.floor(k / 21) % 21 - 10, k % 21 - 10);
      if (dir.lengthSq() < 1) continue; dir.normalize();
      this._dent({ seq, pos, dir: [dir.x, dir.y, dir.z], strength: clamp(a[i + 5], 0, 60) });
    }
    if (first && dmg - this._dentTotal > 0.15 && this.mesh) { // joined late: invent plausible older dents
      const n = Math.min(5, Math.ceil((dmg - this._dentTotal) / 0.12)), h = this.half;
      for (let i = 0; i < n; i++) { const f = i % 2 ? 1 : -1, x = ((i * 7) % 5 / 2 - 1) * h[0] * 0.8; this.mesh.dent([x, 0.12, f * h[2]], [0, 0, -f], 14); }
      this._dentTotal = dmg;
    }
    for (let i = 0; i < PANELS.length; i++) {
      const st = Math.min(2, (parts >> (i * 2)) & 3);
      if (st > this.panelState[i]) { if (st === 2 && first) { this.panelState[i] = 2; this.mesh?.detachPanel(i, true); } else this._setPanel(i, st); }
    }
  }
  _seen(seq) { const s = this._seenDents ||= []; if (s.includes(seq)) return true; s.push(seq); if (s.length > 12) s.shift(); return false; }

  _snap(s) {
    this._place(s.p.x, s.p.y, s.p.z, s.q);
    this.body.setLinvel({ x: s.v.x, y: s.v.y, z: s.v.z }, true);
    this._soft = 0; this._stuckT = 0; if (this._wreckT < 0) this._pass();   // it may have landed on top of someone
  }

  _sample(out) { // state at the playhead, Hermite between packets, extrapolated for at most NET_EXTRAP
    const B = this._buf, t = this._play;
    while (B.length > 2 && B[1].t <= t) B.shift();
    const a = B[0], b = B[1];
    if (b && t >= a.t && t <= b.t) {
      const T = (b.t - a.t) / 1000, u = (t - a.t) / (b.t - a.t), u2 = u * u, u3 = u2 * u;
      out.p.set(0, 0, 0).addScaledVector(a.p, 2 * u3 - 3 * u2 + 1).addScaledVector(a.v, (u3 - 2 * u2 + u) * T).addScaledVector(b.p, -2 * u3 + 3 * u2).addScaledVector(b.v, (u3 - u2) * T);
      out.v.lerpVectors(a.v, b.v, u); out.w.lerpVectors(a.w, b.w, u); out.q.copy(a.q).slerp(b.q, u);
      out.steer = lerp(a.steer, b.steer, u); out.flags = b.flags;
    } else {
      const s = b && t > b.t ? b : a, e = clamp(t - s.t, 0, NET_EXTRAP) / 1000, over = t - s.t > NET_EXTRAP;
      out.p.copy(s.p).addScaledVector(s.v, e); if (s.flags & F_AIR) out.p.y += 0.5 * GRAVITY * e * e;
      const an = s.w.length() * e; out.q.copy(s.q); if (an > 1e-4) out.q.premultiply(_q.setFromAxisAngle(_v.copy(s.w).normalize(), an)).normalize();
      out.v.copy(s.v).multiplyScalar(over || t < s.t ? 0 : 1); out.w.copy(s.w).multiplyScalar(over || t < s.t ? 0 : 1);
      out.steer = s.steer; out.flags = s.flags;
    }
    return out;
  }

  _preRemote(dt) {
    this._repairStep(dt);
    const down = this._castWheels(dt);
    this._pre = null;
    if (!this._buf.length) { // nothing received yet: hold still
      this.body.setLinvel({ x: 0, y: 0, z: 0 }, true); this.body.setAngvel({ x: 0, y: 0, z: 0 }, true); this.wheelsDown = down; this._engine(dt, 0, 0); return;
    }
    this._play += dt * 1000 * (this._rate || 1);
    const s = this._sample(this._s ||= { p: new THREE.Vector3(), q: new THREE.Quaternion(), v: new THREE.Vector3(), w: new THREE.Vector3(), steer: 0, flags: 0 });
    const P = this.position, err = _v.copy(s.p).sub(P), dist = err.length();
    // gone badly wrong (blocked, or a long stall): jump
    this._stuckT = dist > 2.5 ? this._stuckT + dt : 0;
    if (dist > 12 || this._stuckT > 0.7) { this._snap(s); }
    this._soft = Math.max(0, this._soft - dt);
    const firm = this._soft > 0 ? 0.10 : 0.55, gain = this._soft > 0 ? 3 : 11;
    err.copy(s.p).sub(this.position).multiplyScalar(gain).clampLength(0, 16);
    const V = this.velocity, W = this.angularVelocity;
    const vx = lerp(V.x, s.v.x + err.x, firm), vy = lerp(V.y, s.v.y + err.y, firm), vz = lerp(V.z, s.v.z + err.z, firm);
    // rotation error as a rotation vector
    _q2.copy(this.quaternion).invert().premultiply(s.q); if (_q2.w < 0) _q2.set(-_q2.x, -_q2.y, -_q2.z, -_q2.w);
    const sl = Math.hypot(_q2.x, _q2.y, _q2.z), an = 2 * Math.atan2(sl, _q2.w), ks = sl > 1e-6 ? an / sl * gain : 0;
    const wx = lerp(W.x, s.w.x + _q2.x * ks, firm), wy = lerp(W.y, s.w.y + _q2.y * ks, firm), wz = lerp(W.z, s.w.z + _q2.z * ks, firm);
    this.body.setLinvel({ x: vx, y: vy, z: vz }, true);
    this.body.setAngvel({ x: clamp(wx, -20, 20), y: clamp(wy, -20, 20), z: clamp(wz, -20, 20) }, true);
    this._pre = { x: vx, y: vy, z: vz };

    // derived state for sound, effects and lamps
    const f = s.flags;
    if ((f & F_BOOST) && !this.boosting) this._emit('boost', { fuel: this.boostFuel });
    this.boosting = !!(f & F_BOOST); this.drifting = !!(f & F_DRIFT); this.braking = !!(f & F_BRAKE); this.honk = !!(f & F_HONK);
    this.lights = !!(f & F_LIGHTS); this.reversing = !!(f & F_REVERSE);
    this._ghostNet = !!(f & F_GHOST); this._applyGhost(this._ghostNet || !!this._ghostReq);
    if (!!(f & F_GRACE) !== !!this._netGrace) { this._netGrace = !!(f & F_GRACE); this._applyGroups(); }
    const air = !!(f & F_AIR);
    if (air) { this._airT += dt; this._landV = s.v.y; } else { if (this._airT > 0.25) this._emit('land', { speed: Math.max(0, -this._landV), airTime: this._airT }); this._airT = 0; }
    this.wheelsDown = air ? 0 : Math.max(down, 1); this.grounded = !air; this.airTime = this._airT;
    this.steerAngle = s.steer; this.throttle = f & F_THROTTLE ? 1 : 0;
    const sp = V.length(), vF = V.dot(this.forward), beta = sp > 2 ? Math.abs(Math.atan2(V.dot(this.right), Math.abs(vF))) : 0;
    this.slipAngle = beta;
    const slide = this.grounded ? Math.max(clamp((beta - 0.14) / 0.3, 0, 1) * clamp((sp - 2) / 5, 0, 1), this.drifting ? 0.7 : 0, this.braking && sp > 8 ? 0.4 : 0) : 0;
    this.slip = damp(this.slip, slide, 14, dt);
    for (const w of this.wheels) { w.slip = w.contact ? this.slip : 0; w.skid = w.slip > 0.3 ? w.slip : 0; w.spinV = vF / w.r + (this.drifting && !w.front ? 20 : 0); }
    this._engine(dt, this.throttle, Math.abs(vF));
  }
  dispose() {
    if (this.disposed) return; this.disposed = true;
    while (this._debris.length) this._dropDebris(this._debris[0]);
    this.ctx.physics.removeRigidBody(this.body);
    this.group.parent?.remove(this.group); this.mesh?.dispose(); this._listeners.clear();
  }
}
