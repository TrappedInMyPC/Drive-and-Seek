// Construction kit on top of the Builder: buildings, cavities, decks, trees, vehicles, street furniture that never moves.
import { L } from './city-tex.js?v=myaylimg';

export const BRICKS = [0xa18474, 0xab917a, 0x86706a, 0xb8a58c, 0x907a70, 0xad9888];
export const STONES = [0xd8c9a8, 0xcfc3ae, 0xc2b8a4, 0xdccfb4];
export const STUCCO = [0xcfc2a4, 0xc6b8a2, 0xb2b0a0, 0xc4b4a2, 0xc6c4ba];
export const CLOTH = [0xa38d62, 0x646c54, 0xc4bba2, 0x505c64, 0x857066];
export const CONT = [0x94755f, 0x5f7064, 0xa9a08c, 0x6d7478, 0x9c9076, 0x826a60, 0x52646a];

export function decompose(outer, holes) { // rect minus rects -> merged rects
  const [X0, Z0, X1, Z1] = outer, xs = new Set([X0, X1]), zs = new Set([Z0, Z1]);
  for (const h of holes) { for (const x of [h[0], h[2]]) if (x > X0 && x < X1) xs.add(x); for (const z of [h[1], h[3]]) if (z > Z0 && z < Z1) zs.add(z); }
  const X = [...xs].sort((a, b) => a - b), Z = [...zs].sort((a, b) => a - b), nx = X.length - 1, nz = Z.length - 1, used = new Uint8Array(nx * nz), out = [];
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const cx = (X[i] + X[i + 1]) / 2, cz = (Z[j] + Z[j + 1]) / 2; if (holes.some(h => cx > h[0] && cx < h[2] && cz > h[1] && cz < h[3])) used[j * nx + i] = 1; }
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    if (used[j * nx + i]) continue; let w = 1; while (i + w < nx && !used[j * nx + i + w]) w++;
    let h = 1; grow: while (j + h < nz) { for (let k = 0; k < w; k++) if (used[(j + h) * nx + i + k]) break grow; h++; }
    for (let b = 0; b < h; b++) for (let a = 0; a < w; a++) used[(j + b) * nx + i + a] = 1; out.push([X[i], Z[j], X[i + w], Z[j + h]]);
  }
  return out;
}

export class LampEnv { // baked interior light: lamps [x,y,z,radius,strength]; sky(x,y,z) 0..<1
  constructor(lamps, sky, step = 3) { this.lamps = lamps; this.sky = sky; this.step = step; }
  at(x, y, z, nx, ny, nz) {
    let l = 0; for (const [a, b, c, r, k] of this.lamps) { const dx = a - x, dy = b - y, dz = c - z, d = Math.hypot(dx, dy, dz) + .01; if (d > r) continue; const f = 1 - d / r, c2 = Math.max(0, (dx * nx + dy * ny + dz * nz) / d) * .75 + .25; l += k * f * f * c2; }
    return [Math.min(.97, typeof this.sky === 'function' ? this.sky(x, y, z) : this.sky), Math.min(1.9, l)];
  }
}

export function kit(B, D, R, data) {
  const pick = a => a[R() * a.length | 0], rr = (a, b) => a + R() * (b - a);
  const K = { pick, rr }, BR = data.brk ||= { bays: [], bld: [], loose: [] };
  const hang = (x, z, bay, fn) => { const q = B.record(fn); BR.loose.push({ x, z, bay, ...q }); }; K.hang = hang;
  // free-standing wall in lengths that can each be knocked out
  K.wall = (x0, z0, x1, z1, h, kind, need, draw, tint) => { const X = x1 - x0 > z1 - z0, l = X ? x1 - x0 : z1 - z0, n = Math.max(1, Math.round(l / 4.2)), at = X ? x0 : z0; for (let i = 0; i < n; i++) { const a = at + l * i / n, b = at + l * (i + 1) / n, q = B.record(() => X ? draw(a, z0, b, z1) : draw(x0, a, x1, b)); BR.bays.push({ ax: X ? 'z' : 'x', p: X ? (z0 + z1) / 2 : (x0 + x1) / 2, a, b, n: 0, kind, need, H: h, tint, rec: q.rec, col: q.cols[0], free: 1 }); } };

  K.lampBox = (x, y, z, sx, sz, k = 1.3) => B.box(x - sx / 2, y - .12, z - sz / 2, x + sx / 2, y, z + sz / 2, { L: L.lamp, t: 0xffc98a, lamp: k, sky: .5, solid: false, skip: 't', env: null });
  K.wallLamp = (x, y, z, dx, dz, r = 6, k = .8) => { hang(x, z, 1, () => {
    B.box(x - .06 + Math.min(0, dx * .5), y + .1, z - .06 + Math.min(0, dz * .5), x + .06 + Math.max(0, dx * .5), y + .18, z + .06 + Math.max(0, dz * .5), { L: L.metal, t: 0x3a3d40, solid: false, skip: '' });
    B.box(x + dx * .5 - .14, y - .22, z + dz * .5 - .14, x + dx * .5 + .14, y + .1, z + dz * .5 + .14, { L: L.lamp, t: 0xffc07a, lamp: 1.5, solid: false, skip: '' }); });
    data.lamps.push([x + dx * 1.4, z + dz * 1.4, r, k]);
  };

  K.styles = {
    brick: { body: L.winBrick, fit: [3, 3.4], tints: BRICKS, plain: L.brick, trim: 0xcfc6b4, shop: L.shopA, course: 1 },
    stone: { body: L.winStone, fit: [3, 3.6], tints: STONES, plain: L.concrete, trim: 0xddd3bd, shop: L.shopB, course: 2 },
    ribbon: { body: L.winRibbon, fit: [3.4, 3.5], tints: [0xc9c4b8, 0xb5b2aa, 0xcdbfa6], plain: L.concrete, trim: 0xb8b4aa, shop: L.shopA, fins: 0 },
    stucco: { body: L.winStucco, fit: [3, 3.3], tints: STUCCO, plain: L.plaster, trim: 0xdcd3bf, shop: L.shopA, course: 1, slate: 1 },
    glass: { body: L.glassA, fit: [3, 3.5], tints: [0xffffff], plain: L.metal, trim: 0x6a7278, shop: L.glassA, fins: 1 },
    factory: { body: L.factory, fit: [4, 5], tints: [0x9a8074, 0x8f7c72], plain: L.wallBlank, trim: 0xbcae98, shop: L.wallBlank, course: 0 },
  };

  // sides: which faces are shop fronts. cav: ground-floor cavities [{r:[x0,z0,x1,z1], top}]
  K.bld = (x0, z0, x1, z1, h, style, o = {}) => { let b; const q = B.record(() => { b = raw(x0, z0, x1, z1, h, style, o); }); if (b) { b.rec = q.rec; b.cols = q.cols; K.last = b; } };
  const raw = (x0, z0, x1, z1, h, style, o) => {
    const S = K.styles[style], tint = o.t ?? pick(S.tints), seed = (R() * 250 | 0) + 1, gh = o.gh ?? Math.min(h, 4.2), sides = o.shops ?? 'nsew', cav = o.cav || [], base = o.y ?? 0, w = x1 - x0, d = z1 - z0; B.seed = seed;
    const shopT = pick([0xaca28c, 0x7c8a7c, 0x9a9184, 0x8f9aa0, 0xbcb29c, 0x746e66]);
    const pieces = cav.length ? decompose([x0, z0, x1, z1], cav.map(c => c.r)) : [[x0, z0, x1, z1]];
    let env = null;
    if (cav.length) {
      const segs = [], lamps = [];
      for (const { r, lampK = 1, top } of cav) { const T0 = top ?? gh;
        if (r[0] <= x0 + .01) segs.push([x0, r[1], x0, r[3], T0]); if (r[2] >= x1 - .01) segs.push([x1, r[1], x1, r[3], T0]); if (r[1] <= z0 + .01) segs.push([r[0], z0, r[2], z0, T0]); if (r[3] >= z1 - .01) segs.push([r[0], z1, r[2], z1, T0]);
        if (top) continue;
        const nx = Math.max(1, Math.round((r[2] - r[0]) / 9)), nz = Math.max(1, Math.round((r[3] - r[1]) / 9));
        for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) { const lx = r[0] + (r[2] - r[0]) * (i + .5) / nx, lz = r[1] + (r[3] - r[1]) * (j + .5) / nz; lamps.push([lx, gh - .5, lz, Math.max(10.5, gh * 1.9), 1.9 * lampK]); K.lampBox(lx, gh - .02, lz, r[2] - r[0] > r[3] - r[1] ? 1.6 : .3, r[2] - r[0] > r[3] - r[1] ? .3 : 1.6); }
      }
      env = new LampEnv(lamps, (x, y, z) => { let m = 1e9; for (const s of segs) m = Math.min(m, Math.hypot(x - Math.min(Math.max(x, s[0]), s[2]), z - Math.min(Math.max(z, s[1]), s[3]))); return .1 + .75 * Math.exp(-m / 4.5); }, 2.6);
      for (const { r, top } of cav) if (top) { const f = {}; for (const k of 'nsew') { const out = k === 'n' ? r[1] <= z0 + .01 : k === 's' ? r[3] >= z1 - .01 : k === 'w' ? r[0] <= x0 + .01 : r[2] >= x1 - .01; f[k] = out ? { L: o.groundL ?? S.plain, t: tint, fit: null } : { L: L.concrete, t: 0xb4aea2, env }; } f.b = { L: L.concrete, t: 0xb4aea2, env }; B.box(r[0], top, r[1], r[2], gh, r[3], { f, skip: 't', top: false }); }
      for (const { r } of cav) { // floor finish, ceiling, opening frames
        const y = base + .155; B.quad([r[0], y, r[3]], [r[2], y, r[3]], [r[2], y, r[1]], [r[0], y, r[1]], o.floorL ?? L.floor, [r[0] / 5, -r[3] / 5, r[2] / 5, -r[1] / 5], { t: 0x8f8b84, env });
        B.quad([r[0], gh, r[1]], [r[2], gh, r[1]], [r[2], gh, r[3]], [r[0], gh, r[3]], L.concrete, [r[0] / 5, r[1] / 5, r[2] / 5, r[3] / 5], { t: 0xb8b4aa, env });
      }
      for (const s of segs) { const ft = .3, v = s[0] === s[2]; const ox = v ? (s[0] === x0 ? -1 : 1) : 0, oz = v ? 0 : (s[1] === z0 ? -1 : 1); // painted lintel over each opening
        B.box(s[0] - (v ? (ox < 0 ? .16 : 0) : .3), s[4] - .1, s[1] - (v ? .3 : (oz < 0 ? .16 : 0)), s[2] + (v ? (ox > 0 ? .16 : 0) : .3), s[4] + .35, s[3] + (v ? .3 : (oz > 0 ? .16 : 0)), { L: L.plain, t: S.trim, solid: false, skip: '' }); }
    }
    const bd = base === 0 && !o.nb ? { id: BR.bld.length, r: [x0, z0, x1, z1], h, gh, tint, cells: [], count: 0, down: false, fall: !cav.length && !o.gaps && !o.nofall && h <= 24 && Math.min(w, d) >= 8.5, mh: Math.min(2.4, Math.max(1.3, .9 + h * .065)) } : null;
    const PK = style === 'stone' || style === 'ribbon' ? 'concrete' : 'brick', BH = gh > 5 ? 4.2 : gh; let nb = 0;
    for (const p of pieces) {
      const f = {}, on = { n: p[1] <= z0 + .01, s: p[3] >= z1 - .01, w: p[0] <= x0 + .01, e: p[2] >= x1 - .01 };
      for (const k of 'nsew') { const len = k === 'n' || k === 's' ? p[2] - p[0] : p[3] - p[1]; f[k] = !on[k] ? { L: L.concrete, t: 0xb4aea2, env, fit: null } : sides.includes(k) && len > 2.6 ? { L: S.shop, t: style === 'glass' ? 0xffffff : shopT, fit: style === 'glass' ? [3, gh] : [4, 4.2] } : { L: o.groundL ?? S.plain, t: tint, fit: null }; }
      f.t = 0;
      const pw = p[2] - p[0], pd = p[3] - p[1];
      if (bd && pw >= 4.4 && pd >= 4.4) { // bays that can be driven through
        const cell = { id: BR.cells = (BR.cells || 0) + 1, r: p.slice(), H: BH, gh, bld: bd, bays: [], nx: 1, nz: 1 };
        for (const k of 'nsew') { const X = k === 'n' || k === 's', len = X ? pw : pd, lo = X ? p[0] : p[1], q = f[k], shop = on[k] && sides.includes(k) && len > 2.6, n = Math.max(1, shop && style !== 'glass' ? Math.round(len / 4) : shop ? Math.round(len / 4.2) : Math.floor(len / 3.6)), tiles = Math.max(1, Math.round(len / 3));
          if (X) cell.nx = Math.max(cell.nx, n); else cell.nz = Math.max(cell.nz, n);
          for (let i = 0; i < n; i++) { const a = lo + len * i / n, b2 = lo + len * (i + 1) / n, j = k === 'n' || k === 'e' ? n - 1 - i : i, sp = { ...q, fit: null }; if (shop) sp.uv = style === 'glass' ? [tiles * j / n, 0, tiles * (j + 1) / n, BH / gh] : [j, 0, j + 1, BH / gh];
            const g = B.record(() => X ? B.face(k, a, base, p[1], b2, BH, p[3], sp, { L: S.plain, seed }) : B.face(k, p[0], base, a, p[2], BH, b2, sp, { L: S.plain, seed }));
            const bay = { ax: X ? 'z' : 'x', p: k === 'n' ? p[1] : k === 's' ? p[3] : k === 'w' ? p[0] : p[2], n: k === 'n' || k === 'w' ? -1 : 1, a, b: b2, kind: shop ? 'shop' : PK, need: shop ? 17 : PK === 'concrete' ? 22 : 17, tint: shop ? shopT : tint, rec: g.rec, cell, bld: bd, H: BH }; cell.bays.push(bay); BR.bays.push(bay); nb++; }
          if (BH < gh - .05) B.face(k, p[0], BH, p[1], p[2], gh, p[3], { ...q, fit: null, uv: shop ? [0, BH / gh, style === 'glass' ? tiles : n, 1] : undefined }, { L: S.plain, seed }); }
        B.colBox(p[0] - (on.w ? .1 : 0), -.2, p[1] - (on.n ? .1 : 0), p[2] + (on.e ? .1 : 0), gh, p[3] + (on.s ? .1 : 0), false); cell.col = B.cols[B.cols.length - 1]; bd.cells.push(cell); continue;
      }
      B.box(p[0], base, p[1], p[2], gh, p[3], { f, solid: false, skip: 'b' }); if (cav.length) B.colBox(p[0] - (on.w ? .1 : 0), base, p[1] - (on.n ? .1 : 0), p[2] + (on.e ? .1 : 0), gh, p[3] + (on.s ? .1 : 0), false);
    }
    const roofL = o.roofL ?? L.gravel;
    if (h > gh) B.box(x0, gh, z0, x1, h, z1, { L: S.body, t: tint, fit: S.fit, f: { t: { L: roofL, t: 0xffffff, fit: null } }, solid: cav.length > 0 || !!bd, skip: 'b' });
    else B.quad([x0, h, z1], [x1, h, z1], [x1, h, z0], [x0, h, z0], roofL, [x0 / 4, -z1 / 4, x1 / 4, -z0 / 4]);
    if (bd && bd.cells.length) { bd.limit = Math.max(4, Math.ceil(nb * .22)); BR.bld.push(bd); if (h <= gh) B.tops.push([[x0, h, z1], [x1, h, z1], [x1, h, z0], [x0, h, z0]]); }
    if (!cav.length && !(bd && bd.cells.length)) if (base > 1) B.colBox(x0, base, z0, x1, h, z1); else { B.colBox(x0, -.2, z0, x1, h, z1); B.colBox(x0 - .1, -.2, z0 - .1, x1 + .1, gh, z1 + .1, false); }
    data.plan.push([x0, z0, x1, z1, h]);
    if (base > 1) return null;
    const trim = { L: L.plain, t: S.trim, solid: false, skip: '' }, ring = (y0, y1, out, lvl = 0) => { const q = { ...trim, lvl }; B.box(x0 - out, y0, z0 - out, x1 + out, y1, z0, q); B.box(x0 - out, y0, z1, x1 + out, y1, z1 + out, { ...q }); B.box(x0 - out, y0, z0, x0, y1, z1, { ...q }); B.box(x1, y0, z0, x1 + out, y1, z1, { ...q }); };
    if (h > gh + 1) ring(gh - .02, gh + .28, .14);
    if (S.course && h > gh + 5) for (let y = gh + S.fit[1] * S.course; y < h - 2.5; y += S.fit[1] * S.course) if (S.course === 1 ? Math.round((y - gh) / S.fit[1]) % 2 === 0 : 1) ring(y - .1, y + .06, .07, 1);
    if (!o.noParapet) {
      const pt = { L: S.plain, t: tint, skip: 'b', solid: h < 24 }, H = h + (o.parH ?? .8), gaps = o.gaps || []; // gaps: [side,a,b]
      const run = (side, a, b, mk) => { let s = a; for (const g of gaps.filter(g => g[0] === side).sort((p, q) => p[1] - q[1])) { if (g[1] > s) mk(s, g[1]); s = g[2]; } if (s < b) mk(s, b); };
      run('n', x0, x1, (a, b) => B.box(a, h, z0, b, H, z0 + .25, { ...pt })); run('s', x0, x1, (a, b) => B.box(a, h, z1 - .25, b, H, z1, { ...pt }));
      run('w', z0 + .25, z1 - .25, (a, b) => B.box(x0, h, a, x0 + .25, H, b, { ...pt })); run('e', z0 + .25, z1 - .25, (a, b) => B.box(x1 - .25, h, a, x1, H, b, { ...pt }));
      if (!gaps.length) { const c = style === 'glass' ? .12 : .38; ring(h - .28, h + .1, c); if (style === 'stone' || style === 'brick') ring(h - .75, h - .5, .14, 1); if (style === 'stone' && B.lvl > 0) for (let i = 0; i < w / .9; i++) for (const z of [z0 - .3, z1]) B.box(x0 + i * .9 + .2, h - .5, z, x0 + i * .9 + .5, h - .28, z + .3, { ...trim, lvl: 2, skip: 't' }); }
      B.box(x0 - .06, H, z0 - .06, x1 + .06, H + .08, z0 + .31, { ...trim, lvl: gaps.length ? 9 : 1 }); B.box(x0 - .06, H, z1 - .31, x1 + .06, H + .08, z1 + .06, { ...trim, lvl: gaps.length ? 9 : 1 });
    }
    // vertical relief on towers
    if (S.fins !== undefined && h > 14) {
      const bay = S.fit[0], pr = S.fins ? .16 : .3, wd = S.fins ? .1 : .35, tt = S.fins ? 0x8c9398 : tint, q = { L: S.fins ? L.metal : L.concrete, t: tt, solid: false, skip: 'tb', lvl: 1 };
      const nx = Math.round(w / bay), nz = Math.round(d / bay);
      for (let i = 0; i <= nx; i++) { const x = x0 + w * i / nx; B.box(x - wd, gh + .28, z0 - pr, x + wd, h, z0, { ...q, f: { s: 0 } }); B.box(x - wd, gh + .28, z1, x + wd, h, z1 + pr, { ...q, f: { n: 0 } }); }
      for (let i = 0; i <= nz; i++) { const z = z0 + d * i / nz; B.box(x0 - pr, gh + .28, z - wd, x0, h, z + wd, { ...q, f: { e: 0 } }); B.box(x1, gh + .28, z - wd, x1 + pr, h, z + wd, { ...q, f: { w: 0 } }); }
    }
    if (style === 'brick' || style === 'stone') { const q = { L: L.plain, t: S.trim, solid: false, skip: 'tb', lvl: 1 }; for (const [x, z] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]]) B.box(x - .1 - (x === x1 ? .5 : 0), gh + .28, z - .1 - (z === z1 ? .5 : 0), x + .1 + (x === x0 ? .5 : 0), h - .28, z + .1 + (z === z0 ? .5 : 0), { ...q }); }
    // shop furniture: signs + awnings
    if (style !== 'glass' && style !== 'factory') for (const k of sides) { if ((o.flush || '').includes(k)) continue;
      const len = k === 'n' || k === 's' ? w : d, n = Math.max(1, Math.round(len / 4)), st = len / n;
      for (let i = 0; i < n; i++) {
        const c = (k === 'n' || k === 's' ? x0 : z0) + st * (i + .5), roll = R(), r2 = R(), sg = R() * 16 | 0, cl = pick(CLOTH);
        if (cav.some(({ r }) => k === 'n' ? r[1] <= z0 + .01 && c + 2 > r[0] && c - 2 < r[2] : k === 's' ? r[3] >= z1 - .01 && c + 2 > r[0] && c - 2 < r[2] : k === 'w' ? r[0] <= x0 + .01 && c + 2 > r[1] && c - 2 < r[3] : r[2] >= x1 - .01 && c + 2 > r[1] && c - 2 < r[3])) continue;
        hang(k === 'w' ? x0 : k === 'e' ? x1 : c, k === 'n' ? z0 : k === 's' ? z1 : c, 1, () => {
        const u = sg % 2 / 2, v = 1 - ((sg / 2 | 0) + 1) / 8, uv = [u, v, u + .5, v + .125];
        const [px, pz, yaw] = k === 'n' ? [c, z0, Math.PI] : k === 's' ? [c, z1, 0] : k === 'w' ? [x0, c, -Math.PI / 2] : [x1, c, Math.PI / 2];
        B.push(px, 0, pz, yaw); // local: +z outward, x right
        if (roll < .62) { B.box(-1.55, 3.42, .02, 1.55, 4.02, .1, { L: L.metal, t: 0x4a4540, solid: false, skip: '', f: { s: { L: L.signs, uv, t: 0xffffff, fit: null }, n: 0 } }); }
        if (r2 < .4) { const a = [-1.75, 3.3, .02], b = [1.75, 3.3, .02], cc = [1.75, 2.62, 1.35], dd = [-1.75, 2.62, 1.35]; B.poly([dd, cc, b, a], [[0, 0], [3, 0], [3, 1], [0, 1]], L.plaster, { t: cl }); B.poly([a, b, cc, dd], [[0, 0], [3, 0], [3, 1], [0, 1]], L.plaster, { t: 0x6b6250 }); B.quad([-1.75, 2.4, 1.35], [1.75, 2.4, 1.35], [1.75, 2.62, 1.35], [-1.75, 2.62, 1.35], L.plaster, [0, 0, 2, .2], { t: cl }); B.colBox(-1.75, 2.62, 0, 1.75, 3.1, 1.3, false); }
        else if (r2 > .86) B.box(1.7, 2.7, .05, 1.8, 3.5, 1.0, { L: L.metal, t: 0x3e4447, solid: false, skip: '', lvl: 1 });
        B.pop(); });
      }
    }
    if (style !== 'glass') for (const k of 'nsew') { // service side: doors, barred windows, shutters, vents, plinth
      if (sides.includes(k) || o.bare) continue; const len = k === 'n' || k === 's' ? w : d, n = Math.floor(len / 3.6), c0 = k === 'n' || k === 's' ? x0 : z0; if (n < 1) continue; const st = len / n;
      const hitCav = (a, b) => cav.some(({ r }) => k === 'n' ? r[1] <= z0 + .01 && b > r[0] && a < r[2] : k === 's' ? r[3] >= z1 - .01 && b > r[0] && a < r[2] : k === 'w' ? r[0] <= x0 + .01 && b > r[1] && a < r[3] : r[2] >= x1 - .01 && b > r[1] && a < r[3]);
      for (let i = 0; i < n; i++) {
        const c = c0 + st * (i + .5), q = R(), q2 = R(), hit = hitCav(c - st / 2 - .2, c + st / 2 + .2); if (hit) continue;
        const [px, pz, yaw] = k === 'n' ? [c, z0, Math.PI] : k === 's' ? [c, z1, 0] : k === 'w' ? [x0, c, -Math.PI / 2] : [x1, c, Math.PI / 2]; hang(px, pz, 1, () => { B.push(px, 0, pz, yaw);
        B.box(-st / 2, .1, 0, st / 2, .85, .05, { L: L.plain, t: 0x8e877c, solid: false, skip: 'nb' });
        const bit = (x, y, w, h, u, v, t) => B.box(x - w / 2, y, 0, x + w / 2, y + h, .07, { L: L.bits, t, solid: false, skip: 'n', f: { s: { uv: [u, v, u + .5, v + .5] } } }), col = pick([0x6e7a74, 0x7a6e62, 0x5f6c78, 0x8b8474, 0x77806c]);
        if (q < .24) { bit(0, .12, 1.15, 2.25, 0, .5, col); B.box(-.75, 2.5, 0, .75, 2.6, .5, { L: L.metal, t: 0x4a4c4c, solid: false, skip: '', lvl: 1 }); B.box(-.7, .1, 0, .7, .2, .1, { L: L.plain, t: 0xb5afa2, solid: false }); }
        else if (q < .5) { bit(-.2, 1.3, 1.25, 1.3, .5, .5, 0xffffff); B.box(-.92, 1.2, 0, .52, 1.3, .14, { L: L.plain, t: 0xc8c0ae, solid: false, skip: '' }); }
        else if (q < .64 && st > 3) bit(0, .12, 2.6, 2.7, 0, 0, col); else if (q < .8) { bit(.3, 2.4, .9, .65, .5, 0, 0xcfcac0); }
        if (q2 < .3) B.box(st / 2 - .3, .1, 0, st / 2 - .17, gh, .13, { L: L.metal, t: 0x55585a, solid: false, skip: 'tb' }); else if (q2 < .42) B.box(-st / 2 + .2, .9, 0, -st / 2 + .75, 1.75, .22, { L: L.metal, t: 0x8d918c, solid: false, skip: '' });
        B.pop(); });
      }
    }
    K.roofKit(x0, z0, x1, z1, h, style, o); return bd && bd.cells.length ? bd : null;
  };

  K.roofKit = (x0, z0, x1, z1, h, style, o = {}) => {
    if (o.clearRoof) return; const w = x1 - x0, d = z1 - z0; if (w < 7 || d < 7) return;
    const sld = h < 24, n = Math.min(6, 1 + (w * d / 90 | 0)), G = { L: L.metal, t: 0x9a9b98, solid: sld };
    if (R() < .8) { const x = rr(x0 + 2, x1 - 5), z = rr(z0 + 2, z1 - 5); B.box(x, h, z, x + 3, h + 2.5, z + 3.2, { L: L.concrete, t: 0xb5ab9a, solid: sld }); }
    for (let i = 0; i < n; i++) { const x = rr(x0 + 1.2, x1 - 3), z = rr(z0 + 1.2, z1 - 3), s = rr(1, 2), H = rr(.7, 1.5); B.box(x, h, z, x + s, h + H, z + s * .8, { ...G, f: { s: { L: L.corr }, n: { L: L.corr } } }); if (i % 2) B.cyl(x + s / 2, h + H, z + s * .4, s * .28, .12, 8, { L: L.metal, t: 0x44484a, solid: false, lvl: 1 }); }
    if (h > 11 && h < 40 && R() < (style === 'brick' ? .55 : .2)) { // water tank
      const x = rr(x0 + 3, x1 - 3), z = rr(z0 + 3, z1 - 3); for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) B.box(x + a - .09, h, z + b - .09, x + a + .09, h + 2.4, z + b + .09, { L: L.metal, t: 0x4c4844, solid: false });
      B.cyl(x, h + 2.4, z, 1.6, 2.7, 12, { L: L.wood, t: 0x9a8c7e, solid: sld }); B.cyl(x, h + 5.1, z, 1.75, .9, 12, { L: L.slate, t: 0x6a6a6a, r1: .05, solid: false, noCap: 1 });
    }
    if (R() < .4) { const x = rr(x0 + 1, x1 - 1), z = rr(z0 + 1, z1 - 1); B.box(x - .04, h, z - .04, x + .04, h + 3.4, z + .04, { L: L.metal, t: 0x55585a, solid: false, lvl: 1 }); for (let k = 0; k < 3; k++) B.box(x - .5 + k * .1, h + 2.2 + k * .45, z - .02, x + .5 - k * .1, h + 2.24 + k * .45, z + .02, { L: L.metal, t: 0x55585a, solid: false, lvl: 1 }); }
  };

  K.gable = (...a) => { const q = B.record(() => gable(...a)), b = K.last; if (b && Math.abs(b.r[0] - a[0]) < .1 && Math.abs(b.r[1] - a[1]) < .1) { b.rec.push(...q.rec); b.cols.push(...q.cols); } };
  const gable = (x0, z0, x1, z1, y, rise, axis, t = 0x9a8a80) => { // pitched slate roof
    const e = .35; x0 -= e; x1 += e; z0 -= e; z1 += e; const o = { t }, wall = { t: 0xb79a80 };
    if (axis === 'x') { const m = (z0 + z1) / 2, a = [x0, y + rise, m], b = [x1, y + rise, m], n = (x1 - x0) / 2.4, v = Math.hypot(rise, m - z0) / 2.4;
      B.poly([[x0, y, z1], [x1, y, z1], b, a], [[0, 0], [n, 0], [n, v], [0, v]], L.slate, o); B.poly([[x1, y, z0], [x0, y, z0], a, b], [[0, 0], [n, 0], [n, v], [0, v]], L.slate, o); B.poly([[x1, y, z1], [x1, y, z0], b], [[0, 0], [5, 0], [2.5, 1.5]], L.brick, wall); B.poly([[x0, y, z0], [x0, y, z1], a], [[0, 0], [5, 0], [2.5, 1.5]], L.brick, wall);
      B.cols.push({ k: 'hull', p: [a, b, b, a, [x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0]] }); B.tops.push([[x0, y, z1], [x1, y, z1], b, a], [[x1, y, z0], [x0, y, z0], a, b]);
    } else { const m = (x0 + x1) / 2, a = [m, y + rise, z1], b = [m, y + rise, z0], n = (z1 - z0) / 2.4, v = Math.hypot(rise, m - x0) / 2.4;
      B.poly([[x1, y, z1], [x1, y, z0], b, a], [[0, 0], [n, 0], [n, v], [0, v]], L.slate, o); B.poly([[x0, y, z0], [x0, y, z1], a, b], [[0, 0], [n, 0], [n, v], [0, v]], L.slate, o); B.poly([[x0, y, z1], [x1, y, z1], a], [[0, 0], [5, 0], [2.5, 1.5]], L.brick, wall); B.poly([[x1, y, z0], [x0, y, z0], b], [[0, 0], [5, 0], [2.5, 1.5]], L.brick, wall);
      B.cols.push({ k: 'hull', p: [a, b, b, a, [x1, y, z1], [x1, y, z0], [x0, y, z0], [x0, y, z1]] }); B.tops.push([[x1, y, z1], [x1, y, z0], b, a], [[x0, y, z0], [x0, y, z1], a, b]); }
    B.quad([x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1], L.wood, [0, 0, 6, 6], { t: 0x7c6a58, sky: .45 });
    const cx = R() < .5 ? x0 + 2 : x1 - 3, cz = z0 + (z1 - z0) * (R() < .5 ? .25 : .7); B.box(cx, y, cz, cx + .9, y + rise + 1, cz + .7, { L: L.brick, t: 0xa07a64 }); B.box(cx - .08, y + rise + 1, cz - .08, cx + .98, y + rise + 1.15, cz + .78, { L: L.concrete, t: 0xb8b0a0, solid: false, skip: '' });
    for (const k of [.25, .65]) B.cyl(cx + k, y + rise + 1.15, cz + .35, .13, .5, 6, { L: L.dirt, t: 0xc08a68, solid: false, lvl: 1 });
  };

  // fire escape on a wall; local frame origin at wall foot, +z outward
  K.fireEscape = (x, z, yaw, h) => hang(x, z, 0, () => {
    B.push(x, 0, z, yaw); const m = { L: L.metal, t: 0x3b3a38, solid: false, skip: '' };
    for (let y = 4.4, k = 0; y < h - 1.5; y += 3.4, k++) {
      B.box(-1.9, y, .02, 1.9, y + .08, 1.05, { L: L.metal, t: 0x4a4845, solid: true, skip: '', top: false });
      for (const r of [.55, 1]) B.beam([-1.9, y + r, 1.03], [1.9, y + r, 1.03], .05, .05, m); for (const s of [-1.88, -.6, .7, 1.88]) B.beam([s, y, 1.03], [s, y + 1, 1.03], .04, .04, { ...m, lvl: 1 }); for (const s of [-1.88, 1.88]) B.beam([s, y + 1, .02], [s, y + 1, 1.03], .05, .05, m);
      const e = k % 2 ? 1 : -1; if (y + 3.4 < h - 1.5) for (const zz of [.3, .8]) B.beam([-1.5 * e, y + .08, zz], [1.5 * e, y + 3.4, zz], .07, .16, m);
      B.beam([-1.7, y - .7, .02], [-1.7, y, .9], .05, .05, { ...m, lvl: 1 }); B.beam([1.7, y - .7, .02], [1.7, y, .9], .05, .05, { ...m, lvl: 1 });
    } B.pop();
  });
  K.drain = (x, z, h) => hang(x, z, 0, () => B.box(x - .07, 4.3, z - .07, x + .07, h - .3, z + .07, { L: L.metal, t: 0x4e5050, solid: false, skip: '', lvl: 1 }));
  K.wallAC = (x, y, z, dx, dz) => hang(x, z, 0, () => B.box(x - .42 + Math.min(0, dx * .1), y, z - .42 + Math.min(0, dz * .1), x + .42, y + .6, z + .42, { L: L.metal, t: 0xb9b8b2, solid: false, skip: '', lvl: 1 }));
  K.stringLights = (a, b, sag = .7, n = 7) => { const rq = B.record(() => { let p = a; for (let i = 1; i <= n; i++) { const t = i / n, q = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t), a[2] + (b[2] - a[2]) * t]; B.beam(p, q, .03, .03, { L: L.metal, t: 0x25262a, lvl: 0 }); if (i < n) B.box(q[0] - .07, q[1] - .2, q[2] - .07, q[0] + .07, q[1] - .04, q[2] + .07, { L: L.lamp, t: 0xffca80, lamp: 1.5, solid: false, skip: '' }); p = q; } }); for (const e of [a, b]) BR.loose.push({ x: e[0], z: e[2], bay: 0, rec: rq.rec }); };

  K.tree = (x, z, s = 1, y = .12) => {
    const h = 3 * s, tone = pick([0x5e6738, 0x6c6f3a, 0x525f36, 0x7a703c, 0x5a643c]), F = data.foliageAt ? data.foliageAt(x, z) : data.foliage;
    B.cyl(x, y - .1, z, .19 * s, h + 1, 7, { L: L.plain, t: 0x75695c, r1: .11 * s, noCap: 1, solid: false }); B.cols.push({ k: 'cyl', c: [x, y + 1.6, z], r: .22, hh: 1.7 });
    B.box(x - .7, y - .1, z - .7, x + .7, y + .015, z + .7, { L: L.dirt, t: 0x8a7a6a, solid: false });
    const blobs = [[rr(-.2, .2), h + 1.9 * s, rr(-.2, .2), 1.6 * s]], a0 = R() * 6; for (let i = 0; i < 6; i++) { const a = a0 + i * 1.05 + R() * .5, d = rr(1, 1.75) * s, by = h + rr(.2, 2.3) * s; blobs.push([Math.cos(a) * d, by, Math.sin(a) * d, rr(.75, 1.3) * s]); if (i < 4) B.beam([x, y + h * .72, z], [x + Math.cos(a) * d * .8, y + by, z + Math.sin(a) * d * .8], .1 * s, .1 * s, { L: L.plain, t: 0x6d6256 }); }
    const lc = [tone >> 16 & 255, tone >> 8 & 255, tone & 255].map(v => (v / 255) ** 2.2 * 255);
    const q = (p0, p1, p2, p3, n) => { F.room(4, 6); const b = F.n; [[p0, 0, 0], [p1, 1, 0], [p2, 1, 1], [p3, 0, 1]].forEach(([p, u, v]) => { const k = .45 + .75 * Math.max(0, Math.min(1, (p[1] - y - h + s) / (4 * s))); F.vert(p[0], p[1], p[2], u, v, n[0], n[1], n[2], lc.map(c => Math.min(255, c * k)), L.grass, 0, 255, 0); }); F.tri(b, b + 1, b + 2); F.tri(b, b + 2, b + 3); };
    blobs.forEach(([bx, by, bz, r], bi) => { const N = bi ? 13 : 22;
      for (let i = 0; i < N; i++) { const v = 1 - 1.75 * (i + .5) / N, a = i * 2.39996 + bi, k = Math.sqrt(1 - v * v), n = [Math.cos(a) * k, v, Math.sin(a) * k], jr = R(), c = [x + bx + n[0] * r * .72, y + by + n[1] * r * .66, z + bz + n[2] * r * .72], sz = r * (.6 + .3 * jr);
        const m = n.map(v => v + (R() - .5) * 1.5), ml = Math.hypot(...m) || 1; m.forEach((v, i) => { m[i] = v / ml; }); const tx = [-m[2], 0, m[0]], tl = Math.hypot(tx[0], tx[2]) || 1; tx[0] /= tl; tx[2] /= tl; const up = [m[1] * tx[2] - m[2] * tx[1], m[2] * tx[0] - m[0] * tx[2], m[0] * tx[1] - m[1] * tx[0]].map(q => -q), ca = Math.cos(jr * 6), sa = Math.sin(jr * 6), A = tx.map((q, i) => q * ca + up[i] * sa), U = tx.map((q, i) => -q * sa + up[i] * ca), P = (i, j) => c.map((q, k) => q + (A[k] * i + U[k] * j) * sz);
        if (B.lvl || i % 3 < 2) q(P(-1, -1), P(1, -1), P(1, 1), P(-1, 1), [n[0], n[1] * .8 + .35, n[2]]); } });
    data.canopy.push([x, y + h + 1.2 * s, z, 2.3 * s]);
  };

  // ---- parked, unmoving vehicles in quiet colours -------------------------------------------------
  const wheel = (x, z, r, w) => { for (const s of [-1, 1]) B.beam([s * (x - w), r, z], [s * x, r, z], r * 1.75, r * 1.75, { L: L.asphalt, t: 0x4a4a4c, ends: 1 }), B.beam([s * (x - .02), r, z], [s * (x + .02), r, z], r * .95, r * .95, { L: L.metal, t: 0x8c8c8a, ends: 1, lvl: 1 }); };
  K.bus = (x, z, yaw, t = 0xb9b08e, y = 0) => {
    B.push(x, y, z, yaw); B.box(-1.25, .4, -5.6, 1.25, 3.05, 5.6, { L: L.metal, t, solid: false, skip: '' }); B.colBox(-1.25, .2, -5.6, 1.25, 3.25, 5.6);
    B.box(-1.1, 3.05, -5.2, 1.1, 3.25, 5.2, { L: L.metal, t: 0xd8d2be, solid: false, skip: 'b' }); const gl = { L: L.glassA, solid: false, t: 0xffffff };
    for (const s of [-1, 1]) { B.box(s > 0 ? 1.25 : -1.27, 1.45, -5, s > 0 ? 1.27 : -1.25, 2.6, 5, { ...gl, f: { e: { fit: [1.6, 1.5] }, w: { fit: [1.6, 1.5] } } }); B.box(s > 0 ? 1.25 : -1.28, .75, -5.6, s > 0 ? 1.28 : -1.25, .95, 5.6, { L: L.paint, t: 0x5b6a58, solid: false }); }
    B.box(-1.1, 1.2, -5.63, 1.1, 2.7, -5.58, { ...gl, f: { n: { uv: [0, .35, .5, .95] } } }); B.box(-1.05, 1.6, 5.58, 1.05, 2.6, 5.63, { ...gl, f: { s: { uv: [0, .35, .5, .95] } } });
    for (const s of [-.9, .9]) { B.box(s - .16, .7, -5.64, s + .16, .92, -5.6, { L: L.paint, t: 0xefe8d6, solid: false, skip: '' }); } wheel(1.22, -3.6, .5, .3); wheel(1.22, 3.3, .5, .3); B.pop();
  };
  K.van = (x, z, yaw, t = 0xc9c6bd, y = 0) => { // box van, 5.6 m
    B.push(x, y, z, yaw); B.colBox(-1, .25, -2.8, 1, 1.9, 2.8); B.colBox(-1.02, 1.9, -1, 1.02, 2.7, 2.8);
    B.box(-1.04, .55, -1.05, 1.04, 2.72, 2.8, { L: L.metal, t, solid: false, skip: '', f: { s: { L: L.shutter, fit: [9, 9] } } }); B.box(-.98, .38, -2.8, .98, 1.18, -1.05, { L: L.metal, t, solid: false, skip: '' });
    B.wedge([[-.95, 2.1, -1.05], [.95, 2.1, -1.05], [.95, 2.1, -1.75], [-.95, 2.1, -1.75]], 2.02, { L: L.metal, t, solid: false }); B.poly([[.95, 1.18, -2.45], [-.95, 1.18, -2.45], [-.9, 2.03, -1.75], [.9, 2.03, -1.75]], [[0, .3], [.5, .3], [.5, .95], [0, .95]], L.glassA);
    for (const s of [-1, 1]) { const q = [[s * .96, 1.18, -2.45], [s * .96, 1.18, -1.05], [s * .93, 2.05, -1.05], [s * .93, 2.05, -1.75]]; B.poly(s < 0 ? q : q.reverse(), [[0, .3], [.45, .3], [.45, .95], [.2, .95]], L.glassA); B.box(s * .72 - .16, .72, -2.84, s * .72 + .16, .94, -2.79, { L: L.paint, t: 0xefe8d6, solid: false, skip: '' }); }
    B.box(-1, .36, -2.9, 1, .58, -2.7, { L: L.metal, t: 0x4a4c4e, solid: false, skip: '' }); wheel(1, -1.9, .36, .24); wheel(1, 1.8, .36, .24); B.pop();
  };
  K.container = (x, y, z, along, t = pick(CONT), len = 12.2) => { const a = len / 2, b = 1.22, s = along === 'x' ? [a, b] : [b, a]; const long = { fit: [len / 2, 2.6] }, end = { L: L.container, uv: [0, 0, .42, 1] }; B.box(x - s[0], y, z - s[1], x + s[0], y + 2.6, z + s[1], { L: L.container, t, skip: '', f: along === 'x' ? { n: long, s: long, e: end, w: end, t: { L: L.corr } } : { e: long, w: long, n: end, s: end, t: { L: L.corr } } }); };
  K.crate = (x, y, z, s, yaw = 0) => { B.push(x, y, z, yaw); B.box(-s / 2, 0, -s / 2, s / 2, s, s / 2, { L: L.wood, t: 0xb59a76 }); B.pop(); };
  K.kicker = (x, z, dir, len = 9, w = 5, h = 1.9, y = 0) => { // steel-framed timber jump
    B.ramp(x, z, dir, len, w, y, y + h, { e0: 4.5, e1: 0, L: L.wood, t: 0xb0a48e, sL: L.corr, sT: 0x8d8f8c, base: y - .05, skip: '' });
    { const r = [-dir[1], dir[0]], ex = x + dir[0] * len, ez = z + dir[1] * len, H = w / 2, n = 8; for (let i = 0; i < n; i++) { const a = -H + w * i / n, b = a + w / n, q = (l, yy) => [ex + dir[0] * .012 + r[0] * l, yy, ez + dir[1] * .012 + r[1] * l]; B.poly([q(b, y + h - .3), q(a, y + h - .3), q(a, y + h), q(b, y + h)], [[0, 0], [1, 0], [1, 1], [0, 1]], L.paint, { t: i % 2 ? 0x26292b : 0xe0aa38 }); } } // striped lip
  };
  // decals ------------------------------------------------------------------------------------------
  const WH = 0xe0ddd2, YE = 0xe8b43c; K.WH = WH; K.YE = YE;
  K.mark = (x0, z0, x1, z1, y = 0, t = WH, env = null) => D.quad([x0, y + .014, z1], [x1, y + .014, z1], [x1, y + .014, z0], [x0, y + .014, z0], L.paint, [0, 0, 1, 1], { t, env });
  K.dash = (ax, az, bx, bz, w = .16, on = 3, off = 4, y = 0, t = WH, env = null) => { const L0 = Math.hypot(bx - ax, bz - az), dx = (bx - ax) / L0, dz = (bz - az) / L0; for (let s = off / 2; s + on <= L0; s += on + off) K.line(ax + dx * s, az + dz * s, ax + dx * (s + on), az + dz * (s + on), w, y, t, y, env); };
  K.line = (ax, az, bx, bz, w = .16, y = 0, t = WH, y1 = y, env = null) => { const l = Math.hypot(bx - ax, bz - az), rx = -(bz - az) / l * w / 2, rz = (bx - ax) / l * w / 2; D.poly([[ax - rx, y + .014, az - rz], [ax + rx, y + .014, az + rz], [bx + rx, y1 + .014, bz + rz], [bx - rx, y1 + .014, bz - rz]], [[0, 0], [1, 0], [1, 1], [0, 1]], L.paint, { t, env }); };
  K.zebra = (x, z, len, w, along) => { const n = Math.floor(len / 1.1); for (let i = 0; i < n; i++) { const o = -len / 2 + (i + .5) * len / n; if (along === 'x') K.mark(x + o - .28, z - w / 2, x + o + .28, z + w / 2); else K.mark(x - w / 2, z + o - .28, x + w / 2, z + o + .28); } };
  K.rail = (ax, az, bx, bz, y = .12) => { // steel railing, solid
    const n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / 2)), m = { L: L.metal, t: 0x4a5052 }; for (const h of [.45, .95]) B.beam([ax, y + h, az], [bx, y + h, bz], .07, .07, m);
    for (let i = 0; i <= n; i++) { const x = ax + (bx - ax) * i / n, z = az + (bz - az) * i / n; B.box(x - .05, y, z - .05, x + .05, y + 1, z + .05, { ...m, solid: false }); }
    const w = .06; B.colBox(Math.min(ax, bx) - w, y - .1, Math.min(az, bz) - w, Math.max(ax, bx) + w, y + 1, Math.max(az, bz) + w, false);
  };
  return K;
}
