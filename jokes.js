// The joke cars: an ordinary car underneath (same size, grip and speed as its base), something stupid bolted on top.
import * as THREE from 'three';
import { CAR_COUNT } from './config.js?v=mydat5n5';
import { STYLES, COM_H } from './vehicle-styles.js?v=mydat5n5';

export const JOKES = [
  { name: 'The Bird', tag: 'Says it so you do not have to', base: 2, clean: 'Big Hand' },
  { name: 'The Shitter', tag: 'Fully plumbed. Nobody has ever flushed', base: 9, clean: 'The Loo' },
  { name: 'Massive Turd', tag: 'Steaming, and still warm inside', base: 6, clean: 'Mud Pie' },
  { name: 'The Shitshow', tag: 'A skip, on fire, doing ninety', base: 2, clean: 'Hot Skip' },
];
export const baseOf = (style) => (JOKES[style - CAR_COUNT]?.base ?? style);
export const jokeOf = (style) => (JOKES[style - CAR_COUNT] ? style - CAR_COUNT : -1);
let CLEAN = false;
export const setCleanJokes = (on) => { CLEAN = !!on; };
export const jokesClean = () => CLEAN;

const V = (x, y, z) => new THREE.Vector3(x, y, z);
function clay() {
  const list = [], m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  const add = (g, col, p = [0, 0, 0], rot = [0, 0, 0], s = [1, 1, 1]) => { g = g.index ? g.toNonIndexed() : g; g.applyMatrix4(m.compose(V(...p), q.setFromEuler(e.set(...rot)), V(...(Array.isArray(s) ? s : [s, s, s])))); list.push([g, new THREE.Color(col)]); };
  return {
    add, ball: (p, r, col, rot) => add(new THREE.SphereGeometry(1, 18, 13), col, p, rot, r), box: (p, s, col, rot) => add(new THREE.BoxGeometry(1, 1, 1), col, p, rot, s),
    cyl: (p, r0, r1, h, col, rot, s) => add(new THREE.CylinderGeometry(r1, r0, h, 20), col, p, rot, s), ring: (p, R, r, col, rot = [Math.PI / 2, 0, 0], s) => add(new THREE.TorusGeometry(R, r, 10, 26), col, p, rot, s),
    limb: (pts, r, col) => { add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => V(...p))), 12, r, 12), col); for (const p of [pts[0], pts[pts.length - 1]]) add(new THREE.SphereGeometry(r, 12, 9), col, p); },
    done() {
      const n = list.reduce((a, [g]) => a + g.attributes.position.count, 0), pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3), col = new Float32Array(n * 3); let o = 0;
      for (const [g, c] of list) { pos.set(g.attributes.position.array, o * 3); nrm.set(g.attributes.normal.array, o * 3); for (let i = 0; i < g.attributes.position.count; i++) c.toArray(col, (o + i) * 3); o += g.attributes.position.count; g.dispose(); }
      const out = new THREE.BufferGeometry(); out.setAttribute('position', new THREE.BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.BufferAttribute(nrm, 3)); out.setAttribute('color', new THREE.BufferAttribute(col, 3)); return out;
    },
  };
}
// y is measured from the road, like the car's own height
const MAKE = [
  (k) => { // a fist the size of a wardrobe, standing in the truck bed
    const S = '#e0a070', D = '#c98657', N = '#f3cdb0', z = 1.25;
    k.cyl([0, 1.25, z], 0.50, 0.46, 0.7, '#2b3a67'); k.ring([0, 1.60, z], 0.47, 0.09, '#f4f0e4'); k.cyl([0, 1.78, z], 0.36, 0.40, 0.4, S);
    k.ball([0, 2.30, z], [0.66, 0.58, 0.40], S);
    for (const x of [-0.46, 0.16, 0.46]) { k.limb([[x, 2.55, z - 0.05], [x, 2.84, z + 0.16], [x, 2.66, z + 0.44], [x, 2.34, z + 0.38]], 0.155, S); k.ball([x, 2.84, z + 0.14], 0.165, D); k.ball([x, 2.38, z + 0.515], [0.09, 0.10, 0.03], N); }   // knuckles and curled fingers face backwards, at whoever is behind
    k.limb([[-0.15, 2.55, z], [-0.15, 3.10, z - 0.02], [-0.15, 3.62, z + 0.02], [-0.15, 4.02, z + 0.04]], 0.172, S); for (const y of [3.05, 3.55]) k.ring([-0.15, y, z], 0.160, 0.022, D); k.ball([-0.15, 4.04, z - 0.105], [0.115, 0.145, 0.07], N);
    k.limb([[0.62, 2.15, z + 0.05], [0.58, 2.22, z + 0.40], [0.14, 2.24, z + 0.60], [-0.16, 2.28, z + 0.58]], 0.165, S); k.ball([-0.20, 2.30, z + 0.715], [0.11, 0.09, 0.03], N);
  },
  (k) => { // the porcelain throne
    const P = '#f2f0e8', S = '#dcd8cb', B = '#6b4322', y = 1.52, z = -0.12;
    k.cyl([0, y + 0.18, z], 0.40, 0.27, 0.42, P, [0, 0, 0], [1, 1, 1.25]); k.add(new THREE.LatheGeometry([[0.24, 0.3], [0.40, 0.42], [0.56, 0.62], [0.62, 0.84], [0.60, 0.88], [0.50, 0.84], [0.40, 0.62], [0.16, 0.50], [0, 0.49]].map(([a, b]) => new THREE.Vector2(a, b)), 26), P, [0, y, z - 0.10], [0, 0, 0], [1, 1, 1.22]);
    k.cyl([0, y + 0.64, z - 0.10], 0.41, 0.41, 0.03, '#7aa9b8', [0, 0, 0], [1, 1, 1.22]); k.ring([0, y + 0.93, z - 0.10], 0.52, 0.085, '#d9a43a', [Math.PI / 2, 0, 0], [1, 1.22, 0.55]);
    k.add(new THREE.CylinderGeometry(0.60, 0.60, 0.07, 26), '#d9a43a', [0, y + 1.50, z + 0.66], [Math.PI / 2 + 0.12, 0, 0], [1, 1, 1.12]);
    k.box([0, y + 1.02, z + 0.98], [1.24, 0.98, 0.42], P); k.box([0, y + 1.55, z + 0.98], [1.34, 0.10, 0.52], S); k.cyl([0.42, y + 1.62, z + 0.98], 0.09, 0.09, 0.08, '#b9c0c4');
    k.ring([0, y + 0.02, z], 0.40, 0.05, S, [Math.PI / 2, 0, 0], [1, 1.25, 1]);
    for (const [a, l] of [[0.5, 0.42], [1.9, 0.30], [2.7, 0.50], [4.1, 0.36], [5.6, 0.28]]) { const x = Math.sin(a) * 0.60, w = z - 0.10 + Math.cos(a) * 0.73; k.limb([[x * 0.98, y + 0.86, w], [x * 1.02, y + 0.78, w], [x * 0.93, y + 0.86 - l, z - 0.1 + (w - z + 0.1) * 0.92]], 0.045, B); }   // somebody missed
    k.ball([-0.10, y + 0.70, z - 0.15], [0.20, 0.12, 0.16], B); k.ball([0.12, y + 0.69, z + 0.05], [0.15, 0.10, 0.20], '#7d5230');
    k.cyl([0.86, y + 0.96, z + 0.98], 0.17, 0.17, 0.26, '#fbf9f2', [0, 0, Math.PI / 2]); k.box([0.86, y + 0.66, z + 0.81], [0.25, 0.56, 0.015], '#fbf9f2');
  },
  (k) => { // three storeys of it
    const B = '#7a4a24', D = '#633a1b', y = 1.56, z = 0.12; let h = y; const R = [[0.66, 0.29], [0.50, 0.26], [0.33, 0.22], [0.17, 0.17]];
    R.forEach(([a, r], i) => { h += i ? r * 1.15 : 0.12; k.ring([0.03 * (i % 2 ? 1 : -1), h, z], a, r, i % 2 ? D : B, [Math.PI / 2 + 0.07 * (i % 2 ? 1 : -1), 0.05, 0], [1, 1.12, 1]); k.cyl([0, h, z], a, a, r * 1.1, B); h += r * 0.55; });
    k.limb([[0, h, z], [0.03, h + 0.24, z], [0.14, h + 0.42, z - 0.05]], 0.14, B); k.add(new THREE.ConeGeometry(0.135, 0.34, 12), B, [0.23, h + 0.58, z - 0.08], [-0.1, 0, -0.7]);
    for (const s of [-1, 1]) { k.ball([s * 0.22, y + 0.60, z - 0.66], [0.17, 0.21, 0.10], '#fbf8ee'); k.ball([s * 0.20, y + 0.58, z - 0.745], [0.075, 0.09, 0.04], '#17130f'); }
    k.add(new THREE.TorusGeometry(0.24, 0.045, 8, 16, Math.PI), '#2a160a', [0, y + 0.30, z - 0.98], [0.1, 0, Math.PI]);
    for (const [x, q, w] of [[-0.95, 0.9, 0.2], [0.85, 1.5, -0.4], [0.35, 2.15, 0.5], [-0.5, 1.9, -0.6], [1.0, 0.6, 0.7]]) { k.ball([x, y + q, w], [0.045, 0.04, 0.065], '#15141a'); for (const s of [-1, 1]) k.ball([x + s * 0.055, y + q + 0.04, w + 0.01], [0.05, 0.008, 0.03], '#dfe8ea'); }
    for (const [x, q, w] of [[0.5, 0.20, 0.86], [-0.84, 0.2, 0.42], [0.42, 0.50, -0.42]]) k.ball([x, y + q, w], [0.07, 0.05, 0.06], '#e0b53a');    // sweetcorn. always sweetcorn
  },
  (k) => { // a skip, well alight
    const G = '#d8a21c', D = '#a87a10', z = 1.28, y = 1.05;
    for (const s of [-1, 1]) { k.box([s * 0.86, y + 0.42, z], [0.07, 0.86, 2.0], G, [0, 0, -s * 0.10]); for (const w of [-0.65, 0, 0.65]) k.box([s * 0.93, y + 0.42, z + w], [0.07, 0.84, 0.10], D, [0, 0, -s * 0.10]); k.box([s * 0.91, y + 0.86, z], [0.13, 0.10, 2.12], D); }
    k.box([0, y + 0.42, z - 1.0], [1.74, 0.86, 0.07], G); k.box([0, y + 0.42, z + 1.0], [1.74, 0.86, 0.07], G); k.box([0, y + 0.03, z], [1.64, 0.06, 2.0], D); k.box([0, y + 0.86, z - 1.02], [1.9, 0.10, 0.13], D); k.box([0, y + 0.86, z + 1.02], [1.9, 0.10, 0.13], D);
    for (const [x, w, s, c, a] of [[-0.45, -0.5, 0.42, '#23262b', 0.4], [0.35, -0.55, 0.46, '#2d3138', 1.1], [0.45, 0.45, 0.44, '#23262b', 0.2], [-0.35, 0.5, 0.40, '#8a6a4a', 0.8], [0, 0, 0.45, '#34383f', 0.5]]) k.ball([x, y + 0.72, z + w], [s, s * 0.72, s], c, [0, a, 0]);
    k.box([-0.60, y + 1.10, z - 0.1], [0.09, 0.95, 0.09], '#8a6a4a', [0.2, 0, 0.5]); k.box([0.55, y + 1.0, z + 0.55], [0.5, 0.6, 0.05], '#4a5258', [0.3, 0.4, 0.3]); k.ring([0.30, y + 1.02, z + 0.1], 0.27, 0.10, '#1b1c1f', [1.0, 0.4, 0]);
  },
];
const cache = new Map(), signs = new Map();
function geometry(j) { if (!cache.has(j)) { const k = clay(); MAKE[j](k); const g = k.done(); g.translate(0, -COM_H, 0); g.computeBoundingSphere(); cache.set(j, g); } return cache.get(j); }
function sign(text, bg, fg) {
  if (signs.has(text)) return signs.get(text); const c = document.createElement('canvas'); c.width = 512; c.height = 128; const x = c.getContext('2d'); x.fillStyle = bg; x.fillRect(0, 0, 512, 128); x.fillStyle = fg; x.font = '900 104px "Anton","Barlow Condensed",Impact,sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(text, 256, 70, 480);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; const m = new THREE.MeshStandardMaterial({ map: t, roughness: 0.7 }); signs.set(text, m); return m;
}
const faints = new Map(), faint = (m) => { if (!faints.has(m)) { const c = m.clone(); c.transparent = true; c.opacity = 0.38; c.side = THREE.FrontSide; faints.set(m, c); } return faints.get(m); };
let mat = null, flame = null, steam = null;

/** The thing on the roof. Add .group to the car; call update every frame. */
export class Joke {
  constructor(j) {
    this.j = j; this.group = new THREE.Group(); this.t = j * 1.7; this.sway = [0, 0, 0, 0];
    mat ||= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, side: THREE.DoubleSide });
    const mesh = this.mesh = new THREE.Mesh(geometry(j), mat); mesh.castShadow = mesh.receiveShadow = true; this.group.add(mesh); this.puffs = [];
    if (j === 3) { for (const s of [-1, 1]) { const p = new THREE.Mesh(new THREE.PlaneGeometry(1.75, 0.46), sign('SHITSHOW', '#d8a21c', '#1b1712')); p.position.set(s * 0.985, 1.47 - COM_H, 1.28); p.rotation.set(0, s * Math.PI / 2, 0); this.group.add(p); } const b = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.44), sign('MY LIFE', '#1b1712', '#ffd24a')); b.position.set(0, 1.47 - COM_H, 2.33); this.group.add(b); }
    if (j === 3 || j === 2) { // flames, or what comes off a fresh one
      flame ||= new THREE.MeshBasicMaterial({ color: 0xff8a1e, transparent: true, opacity: 0.85, depthWrite: false }); steam ||= new THREE.MeshBasicMaterial({ color: 0xa9b04a, transparent: true, opacity: 0.30, depthWrite: false });
      const g = j === 3 ? new THREE.ConeGeometry(0.30, 1.0, 7) : new THREE.SphereGeometry(0.17, 9, 7); this.own = g; for (let i = 0; i < (j === 3 ? 9 : 6); i++) { const p = new THREE.Mesh(g, j === 3 ? flame : steam); this.group.add(p); this.puffs.push(p); }
    }
  }
  /** Faint, for the one who has to see past it. */
  seeThrough(on) { this.group.traverse((o) => { if (!o.isMesh || this.puffs.includes(o)) return; o.userData.solid ||= o.material; o.material = on ? faint(o.userData.solid) : o.userData.solid; o.renderOrder = on ? 2 : 0; }); }
  update(dt, speed = 0) {
    this.t += dt; const t = this.t, lean = Math.min(1, Math.abs(speed) / 30);
    if (this.j === 3) this.puffs.forEach((p, i) => { const k = 0.65 + 0.45 * Math.sin(t * 9 + i * 2.1) * Math.sin(t * 5.3 + i); p.position.set(((i % 3) - 1) * 0.5, 2.0 + k * 0.35 - COM_H, 1.28 + ((i / 3 | 0) - 1) * 0.55 + lean * 0.35); p.scale.set(0.8 + k * 0.3, 0.6 + k, 0.8 + k * 0.3); p.rotation.x = lean * 0.9; });
    else this.puffs.forEach((p, i) => { const k = (t * 0.45 + i / 6) % 1; p.position.set(Math.sin(t * 1.3 + i * 2) * 0.35 * (0.4 + k), 2.9 + k * 1.3 - COM_H, 0.1 + k * lean * 2.4); p.scale.setScalar(Math.sin(k * Math.PI) * (0.8 + k)); });
    if (this.j === 0) this.mesh.rotation.z = Math.sin(t * 2.2) * 0.015 * (1 + lean * 2);
  }
  dispose() { this.own?.dispose(); this.group.removeFromParent(); }
}
/** Name and description for the garage, rude or not. */
export const jokeStyles = (clean) => JOKES.map((d) => ({ ...STYLES[d.base], name: clean ? d.clean : d.name, tag: clean ? 'A joke car. Rude humour is switched off' : d.tag }));
