// Shape of the speedway as plain maths: the banked oval, runways (jump ramps), tunnels, hills, and the height of the ground anywhere.
// Racing direction is anticlockwise seen from above (left turns): along +x on the front straight (south, +z), back along -x on the north side.
import { clamp } from './config.js?v=my9ly6dv';

export const HALF = 384;                       // map square
export const R = 140, LS = 200, ARC = Math.PI * R, LAP = 4 * LS + 2 * ARC;   // centreline radius, half a straight, lap length
export const UI = -20, UW = 13.5;              // inner foot of the apron, face of the outer wall (metres from the centreline)
export const S_T1 = 2 * LS, S_BACK = S_T1 + ARC, S_T3 = S_BACK + 2 * LS;     // where turn 1, the back straight and turn 3 begin
const TAN_S = Math.tan(8 * Math.PI / 180), TAN_T = Math.tan(25 * Math.PI / 180);
export const mod = (s) => ((s % LAP) + LAP) % LAP;
const ss = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };

// centreline frame: position, heading h, outward o
export function frame(s) {
  s = mod(s); let cx, phi;
  if (s < S_T1) return { x: s - LS, z: R, hx: 1, hz: 0, ox: 0, oz: 1, phi: 0 };
  if (s < S_BACK) { cx = LS; phi = (s - S_T1) / R; } else if (s < S_T3) return { x: LS - (s - S_BACK), z: -R, hx: -1, hz: 0, ox: 0, oz: -1, phi: Math.PI };
  else { cx = -LS; phi = Math.PI + (s - S_T3) / R; }
  const a = Math.sin(phi), b = Math.cos(phi); return { x: cx + a * R, z: b * R, hx: b, hz: -a, ox: a, oz: b, phi };
}
export function locate(x, z) { // -> {s,u}: distance round the lap, offset outward from the centreline
  if (Math.abs(x) <= LS) return z > 0 ? { s: x + LS, u: z - R } : { s: S_BACK + LS - x, u: -z - R };
  const e = x > 0, dx = e ? x - LS : x + LS; let p = Math.atan2(dx, z); if (!e && p < 0) p += 2 * Math.PI;
  return { s: e ? S_T1 + p * R : S_T3 + (p - Math.PI) * R, u: Math.hypot(dx, z) - R };
}
export function bank(s) { // slope across the track
  s = mod(s); const d = s < S_T1 ? -Math.min(s, S_T1 - s) : s < S_BACK ? Math.min(s - S_T1, S_BACK - s) : s < S_T3 ? -Math.min(s - S_BACK, S_T3 - s) : Math.min(s - S_T3, LAP - s);
  return TAN_S + (TAN_T - TAN_S) * ss((d + 50) / 130);
}
const G = (u) => { const t = (u - UI) / 10; return t <= 0 ? 0 : t < 1 ? 10 * (t * t * t - t * t * t * t / 2) : 5 + 10 * (t - 1); };
export const rise = (s, u) => bank(s) * G(Math.min(u, UW + 1));                  // height of the banked surface
export function onTrack(s, u, up = 0) { const f = frame(s); return [f.x + f.ox * u, rise(s, u) + up, f.z + f.oz * u]; }
export const headingYaw = (hx, hz) => Math.atan2(-hx, -hz);
export function surfaceFrame(s, u) { // right-handed axes on the banked surface: X outward/up the slope, Y normal, Z backwards
  const f = frame(s), m = (rise(s, u + .2) - rise(s, u - .2)) / .4, l = Math.hypot(1, m), X = [f.ox / l, m / l, f.oz / l], Z = [-f.hx, 0, -f.hz];
  return { p: onTrack(s, u), X, Y: [Z[1] * X[2] - Z[2] * X[1], Z[2] * X[0] - Z[0] * X[2], Z[0] * X[1] - Z[1] * X[0]], Z, f };
}

// ---- jump ramps ------------------------------------------------------------------------------------
// A runway rises from the ground along a constant-radius arc, so there is no kink anywhere before the lip.
export const runway = (name, x, z, dx, dz, w, rho, deg, solid) => { const a = deg * Math.PI / 180, len = rho * Math.sin(a), hMax = rho * (1 - Math.cos(a)); return { name, x, z, dx, dz, w, rho, ang: a, len, hMax, solid, h: (t) => rho - Math.sqrt(rho * rho - clamp(t, 0, len) ** 2) }; };
const DA = 35 * Math.PI / 180, DX = Math.cos(DA), DZ = -Math.sin(DA);           // heading of the diagonal, front straight -> back straight
const lipToFoot = (name, lip, dx, dz, w, rho, deg, solid) => { const r = runway(name, 0, 0, dx, dz, w, rho, deg, solid); r.x = -dx * (lip + r.len); r.z = -dz * (lip + r.len); r.lip = lip; return r; };
export const BIG = { dx: DX, dz: DZ, w: 18, lip: 32 };
export const CUT = { x: 225, w: 13, lip: 21, R: 62 };
const bigA = lipToFoot('Big Leap', BIG.lip, DX, DZ, 18, 190, 18, 33), bigB = lipToFoot('Big Leap', BIG.lip, -DX, -DZ, 18, 190, 18, 33);
const cut = (sx, dz) => { const r = lipToFoot(sx > 0 ? 'East Cut' : 'West Cut', CUT.lip, 0, dz, CUT.w, 112, 19, 20); r.x = sx * CUT.x; return r; };
export const RUNWAYS = [bigA, bigB, cut(1, -1), cut(1, 1), cut(-1, -1), cut(-1, 1)];
export const runLocal = (r, x, z) => { const X = x - r.x, Z = z - r.z; return { t: X * r.dx + Z * r.dz, l: -X * r.dz + Z * r.dx }; };   // along, right

// island table in the middle of the big leap: deck on t in [-D, D], slopes down to the ground beyond
export const TABLE = { d: 8, run: 13, h: 5.4, w: 18, th: .8 };
export const tableH = (t) => { t = Math.abs(t); if (t <= TABLE.d) return TABLE.h; const k = (t - TABLE.d) / TABLE.run; return k >= 1 ? 0 : TABLE.h * (1 - ss(k)); };

// low kickers laid on the racing surface (track coordinates); a hump with every side sloped, so nothing can snag
export const KICKERS = [{ s: 214, u: 3.4, len: 15, w: 5.2, h: 1.75, back: 6 }, { s: 902, u: 3.4, len: 15, w: 5.2, h: 1.75, back: 6 }, { s: 1146, u: 3.4, len: 15, w: 5.2, h: 1.75, back: 6 }, { s: 1652, u: -5, len: 13, w: 5, h: 1.3, back: 6 }];
export const KSIDE = 2.4;
export const kickH = (k, a, b) => { // a along from the toe, b across from the middle
  const e = clamp((k.w / 2 + KSIDE - Math.abs(b)) / KSIDE, 0, 1); if (a <= 0 || a >= k.len + k.back) return 0;
  return k.h * e * (a <= k.len ? (a / k.len) ** 2 : 1 - ss((a - k.len) / k.back));
};

// tunnels under the back straight
export const TUN = { xs: [-70, 70], hw: 4.6, z0: -82, z1: -118, z2: -157, z3: -193, y: -5.6 };
export const tunnelY = (z) => z > TUN.z0 || z < TUN.z3 ? 0 : z > TUN.z1 ? TUN.y * ss((TUN.z0 - z) / (TUN.z0 - TUN.z1)) : z > TUN.z2 ? TUN.y : TUN.y * ss((z - TUN.z3) / (TUN.z2 - TUN.z3));
export const inCut = (x, z) => z < TUN.z0 && z > TUN.z3 && TUN.xs.some((c) => Math.abs(x - c) < TUN.hw);
export const YARD = { x: 120, z0: -155.4, z1: -240 };                          // overflow car park outside the back straight
export const HILLS = [[274, 0, 27, 4.6], [-274, 0, 27, 4.6], [100, 30, 19, 3], [-118, -34, 19, 3]];           // x, z, radius, height
export const hillY = (x, z) => { let y = 0; for (const [a, b, r, h] of HILLS) { const d = Math.hypot(x - a, z - b) / r; if (d < 1) y = Math.max(y, h * (.5 + .5 * Math.cos(Math.PI * d))); } return y; };

// highest drivable surface at (x,z) that is not above hint + .7
export function floorY(x, z, hint = 0) {
  const { s, u } = locate(x, z), cutHere = inCut(x, z); let y;
  if (cutHere && hint < -.8) return tunnelY(z);
  if (u > UI && u < UW + 1) {
    y = rise(s, u); for (const k of KICKERS) { const q = kickH(k, mod(s - k.s), u - k.u); if (q > 0) y = Math.max(y, rise(s, u) + q); }
    return y;
  }
  if (cutHere) return tunnelY(z);
  y = u < 0 ? hillY(x, z) : 0; const top = hint + .7;
  for (const r of RUNWAYS) { const { t, l } = runLocal(r, x, z); if (t < 0 || t > r.len || Math.abs(l) > r.w / 2) continue; const h = r.h(t); if (t < r.solid || h <= top) y = Math.max(y, h); }
  const t = x * DX + z * DZ, l = -x * DZ + z * DX; if (Math.abs(l) < TABLE.w / 2 && Math.abs(t) < TABLE.d + TABLE.run) { const h = tableH(t); if (Math.abs(t) > TABLE.d || h <= top) y = Math.max(y, h); }
  return y;
}
