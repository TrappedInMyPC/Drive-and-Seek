// One texture per car for all its stickers, shared between cars that look the same.
import * as THREE from 'three';
import { shapeOf } from './vehicle-body.js?v=myamfccv';
import { DECAL_REGION } from './vehicle-materials.js?v=myamfccv';
import { unpackDecals, paintDecal, decalById } from './decals.js?v=myamfccv';

let blank = null;
export function blankDecals() { return (blank ||= Object.assign(new THREE.DataTexture(new Uint8Array(4), 1, 1), { needsUpdate: true })); }

const cache = new Map(), KEEP = 3;   // a few unused ones stay for quick switching in the garage
function paint(L) {
  const { canvas, fit, load } = L, c = canvas.getContext('2d'), S = canvas.width; c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, S, S);
  for (const k of ['sides', 'bonnet', 'roof', 'boot']) {
    const e = load[k], f = fit[k]; if (!e || !f) continue;
    const [x, y, w, h] = DECAL_REGION[k].map((v) => v * S); c.setTransform(w / f.w, 0, 0, h / f.h, x, y);   // panels keep true proportions on the car
    paintDecal(c, e.id, e.color, k, f.w, f.h, Math.max(w / f.w, h / f.h), { cx: f.cx, free: f.free });
  }
  L.tex.needsUpdate = true;
}
/** sharp: the player's own car and the garage get more resolution. */
export function takeLivery(style, packed, quality, sharp) {
  if (!packed || (typeof document === 'undefined' && typeof OffscreenCanvas === 'undefined')) return null;
  const size = (quality === 'low' ? 512 : 1024) * (sharp && quality !== 'med' ? 1.5 : 1), key = style + '|' + packed + '|' + size;
  let L = cache.get(key);
  if (L) { L.refs++; return L; }
  const load = unpackDecals(packed); if (!Object.values(load).some(Boolean)) return null;
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = size;
  const tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.NoColorSpace; tex.flipY = false; tex.premultiplyAlpha = true; tex.anisotropy = quality === 'low' ? 4 : 8;   // decoded in the shader, so soft edges stay clean
  const fit = shapeOf(style).decal, d = load.sides && decalById(load.sides.id);
  L = { key, canvas, tex, load, fit, refs: 1, flip: d?.kind === 'badge', mid: 2 * fit.sides.cx / fit.sides.w }; paint(L); cache.set(key, L);
  if (document.fonts && document.fonts.status === 'loading') document.fonts.ready.then(() => { if (cache.get(key) === L) paint(L); });
  return L;
}
export function dropLivery(L) {
  if (!L) return; L.refs--;
  const idle = [...cache.values()].filter((q) => q.refs <= 0); while (idle.length > KEEP) { const q = idle.shift(); cache.delete(q.key); q.tex.dispose(); q.canvas.width = q.canvas.height = 1; }
}
export const liveryCount = () => cache.size;
