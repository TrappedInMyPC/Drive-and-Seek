// Roof light bar for the hunters on the highway: two lamps that take turns, a halo that carries down the road
// and a wash of colour on the tarmac. No real lights, so nothing has to be recompiled when one switches on.
import * as THREE from 'three';
import { shapeOf } from './vehicle-body.js?v=myaylimg';
import { COM_H } from './vehicle-styles.js?v=myaylimg';

const RED = new THREE.Color(1, 0.03, 0.02), BLUE = new THREE.Color(0.03, 0.14, 1);
const PERIOD = 0.9;                                   // seconds for red and blue together: brisk, but gentle on the eyes
const calm = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
let shared = null;
function parts() {
  if (shared) return shared;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.18, 'rgba(255,255,255,.55)'); r.addColorStop(0.5, 'rgba(255,255,255,.13)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  const dome = new THREE.CapsuleGeometry(0.075, 0.36, 3, 10).rotateZ(Math.PI / 2).scale(1, 0.95, 1.25);
  return (shared = {
    glow: new THREE.CanvasTexture(c), dome,
    base: new THREE.BoxGeometry(1.14, 0.05, 0.24), foot: new THREE.BoxGeometry(0.06, 0.16, 0.12), mid: new THREE.BoxGeometry(0.16, 0.13, 0.2),
    pool: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
    dark: new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.45, metalness: 0.4 }),
  });
}

/** Highest point of the body around the front of the roof, so the bar sits right on every car, racks included. */
const mounts = new Map();
function mountOf(style, geo) {
  if (mounts.has(style)) return mounts.get(style);
  const s = shapeOf(style), z = s.open ? s.zB : (s.zB + Math.min(s.zC, s.zB + 0.9)) / 2, p = geo.getAttribute('position');
  let y = -1; for (let i = 0; i < p.count; i++) if (Math.abs(p.getX(i)) < 0.5 && Math.abs(p.getZ(i) - z) < (s.open ? 0.2 : 0.3)) y = Math.max(y, p.getY(i));
  const m = [y > 0 ? y : 0.8, z]; mounts.set(style, m); return m;
}

export class PoliceKit {
  constructor(vehicle) {
    const P = parts(), g = this.group = new THREE.Group(), [y, z] = mountOf(vehicle.mesh.style, vehicle.mesh.body.mesh.geometry);
    this.vehicle = vehicle; this.t = (vehicle.style * 0.37) % PERIOD; g.name = 'light bar';
    const bar = this.bar = new THREE.Group(); bar.position.set(0, y + 0.09, z); g.add(bar);
    const put = (geo, x, dy) => { const m = new THREE.Mesh(geo, P.dark); m.position.set(x, dy, 0); bar.add(m); };
    put(P.base, 0, 0); put(P.mid, 0, 0.07); put(P.foot, -0.46, -0.07); put(P.foot, 0.46, -0.07);
    this.lamps = [RED, BLUE].map((color, i) => {
      const x = i ? 0.33 : -0.33;
      const mat = new THREE.MeshBasicMaterial({ color, fog: false }), dome = new THREE.Mesh(P.dome, mat); dome.position.set(x, 0.085, 0); bar.add(dome);
      const hm = new THREE.SpriteMaterial({ map: P.glow, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }), halo = new THREE.Sprite(hm);
      halo.position.set(x, 0.12, 0); halo.renderOrder = 6; bar.add(halo);
      return { color, mat, hm, halo };
    });
    this.pm = new THREE.MeshBasicMaterial({ map: P.glow, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    this.pool = new THREE.Mesh(P.pool, this.pm); this.pool.position.y = 0.05 - COM_H; this.pool.scale.set(9, 1, 9); this.pool.renderOrder = 1; g.add(this.pool);
    vehicle.group.add(g);
  }

  update(dt, camera) {
    this.t = (this.t + dt * (calm.matches ? 0.3 : 1)) % PERIOD;
    const v = this.vehicle, own = v.hideDriver, d = camera ? camera.position.distanceTo(v.group.position) : 10;
    let most = 0, wash = null;
    this.lamps.forEach((l, i) => {
      const x = ((this.t / PERIOD + i * 0.5) % 1) * 2, k = x < 1 ? Math.sin(x * Math.PI) ** 0.7 : 0;      // one swells while the other rests
      l.mat.color.copy(l.color).multiplyScalar(0.22 + 3.6 * k);
      l.hm.opacity = (d < 14 ? 0.55 : 0.95) * k; l.halo.visible = !own && k > 0.02;
      const s = Math.min(9, Math.max(1.3, d * 0.045)); l.halo.scale.set(s, s, 1);
      if (k > most) { most = k; wash = l.color; }
    });
    this.bar.visible = !own;
    this.pool.visible = v.grounded !== false && most > 0.02 && d < 160;
    if (wash) this.pm.color.copy(wash).multiplyScalar(0.55 * most * (own ? 0.5 : 1));
  }

  dispose() { this.group.removeFromParent(); for (const l of this.lamps) { l.mat.dispose(); l.hm.dispose(); } this.pm.dispose(); }
}
