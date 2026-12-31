// One texture per car for all its stickers, shared between cars that look the same.
import * as THREE from 'three';
import { shapeOf } from './vehicle-body.js?v=myau2pjg';
import { DECAL_REGION } from './vehicle-materials.js?v=myau2pjg';
import { unpackDecals, paintDecal, onDecalsChanged } from './decals.js?v=myau2pjg';

let blank = null;
export function blankDecals() { return (blank ||= Object.assign(new THREE.DataTexture(new Uint8Array(4), 1, 1), { needsUpdate: true })); }

const cache = new Map(), KEEP = 3;   // a few unused ones stay for quick switching in the garage
function paint(L) {
  const { canvas, fit, load } = L, c = canvas.getContext('2d'), S = canvas.width; c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, S, S);
  for (const [at, k] of [['left', 'sides'], ['right', 'sides'], ['bonnet', 'bonnet'], ['roof', 'roof'], ['boot', 'boot']]) {
    const e = load[k], f = fit[k]; if (!e || !f) continue;
    const [x, y, w, h] = DECAL_REGION[at].map((v) => v * S), px = Math.max(w / f.w, h / f.h);
    for (const q of [e, e.over]) if (q) { c.setTransform(w / f.w, 0, 0, h / f.h, x, y); paintDecal(c, q.id, q.color, k, f, px, { right: at === 'right', base: q === e.over ? e.id : 0 }); }   // panels keep true proportions on the car
  }
  L.tex.needsUpdate = true;
}
onDecalsChanged(() => { for (const L of cache.values()) paint(L); });   // clean mode, or the lettering has just loaded
/** sharp: the player's own car and the garage get more resolution. */
export function takeLivery(style, packed, quality, sharp) {
  if (!packed || (typeof document === 'undefined' && typeof OffscreenCanvas === 'undefined')) return null;
  const size = (quality === 'low' ? 512 : 1024) * (sharp ? 2 : 1), key = style + '|' + packed + '|' + size;
  let L = cache.get(key);
  if (L) { L.refs++; return L; }
  const load = unpackDecals(packed); if (!Object.values(load).some(Boolean)) return null;
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = size;
  const tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.NoColorSpace; tex.flipY = false; tex.premultiplyAlpha = true; tex.anisotropy = quality === 'low' ? 4 : 8;   // decoded in the shader, so soft edges stay clean
  const fit = shapeOf(style).decal;
  L = { key, canvas, tex, load, fit, refs: 1 }; paint(L); cache.set(key, L);
  return L;
}
export function dropLivery(L) {
  if (!L) return; L.refs--;
  const idle = [...cache.values()].filter((q) => q.refs <= 0); while (idle.length > KEEP) { const q = idle.shift(); cache.delete(q.key); q.tex.dispose(); q.canvas.width = q.canvas.height = 1; }
}
export const liveryCount = () => cache.size;
