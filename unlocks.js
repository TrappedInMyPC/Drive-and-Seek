// Points earned by playing, and what they open. Kept in this browser only.
import { JOKES } from './jokes.js?v=mycf5zzp';
import { CAR_COUNT, DRIVERS } from './config.js?v=mycf5zzp';
import { decalById } from './decals.js?v=mycf5zzp';
const KEY = 'hs-rep';
export const LADDER = [ // in order; the price climbs as you go
  ['decal', 290], ['decal', 291], ['style', 2], ['decal', 292], ['decal', 305], ['driver', 16], ['decal', 293], ['decal', 294], ['style', 1], ['decal', 295], ['decal', 306], ['decal', 296], ['driver', 17],
  ['decal', 297], ['decal', 298], ['style', 0], ['decal', 299], ['decal', 300], ['decal', 307], ['driver', 18], ['decal', 301], ['decal', 302], ['style', 3], ['decal', 303], ['decal', 304],
].map(([kind, n], i) => ({ kind, id: kind === 'style' ? CAR_COUNT + n : n, at: 50 + Math.round((i * 55 + i * i * 2.4) / 10) * 10 }));
export const REWARD = { catch: 50, survive: 100, win: 50, round: 40, flip: 10 };
let points = 0; try { points = Math.max(0, Math.min(1e6, JSON.parse(localStorage.getItem(KEY) || '{}').points | 0)); } catch { /* storage off: lasts until the page closes */ }
const find = (kind, id) => LADDER.find((u) => u.kind === kind && u.id === id);
export const getPoints = () => points;
/** Points needed for something, or 0 when it is open. */
export const priceOf = (kind, id) => { const u = find(kind, id); return u && points < u.at ? u.at : 0; };
export const nextUp = () => LADDER.find((u) => points < u.at) || null;
export const nameOf = (u, clean) => u.kind === 'style' ? JOKES[u.id - CAR_COUNT][clean ? 'clean' : 'name'] : u.kind === 'driver' ? ((clean && DRIVERS[u.id].clean) || DRIVERS[u.id]).name : decalById(u.id)?.name || 'Decal';
/** Returns whatever has just been opened. */
export function earn(n) { const was = points; points = Math.min(1e6, points + Math.max(0, n | 0)); try { localStorage.setItem(KEY, JSON.stringify({ points })); } catch { /* storage off */ } return LADDER.filter((u) => u.at > was && u.at <= points); }
