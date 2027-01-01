// Menus and HUD. All DOM is built here inside `root`; text from other players only ever goes through textContent.
import { DEFAULT_SETTINGS, DRIVERS, CAR_COUNT, clamp } from './config.js?v=mydat5n5';
import { JOKES, baseOf } from './jokes.js?v=mydat5n5';
import { CHAT, CHAT_TABS, PER_TAB, chatText } from './chat.js?v=mydat5n5';
import * as UNLOCK from './unlocks.js?v=mydat5n5';
import { FACES } from './driver-icons.js?v=mydat5n5'; // head and shoulders, one per driver
import * as DECALS from './decals.js?v=mydat5n5';


// ---- small DOM helpers ----
function h(tag, props, ...kids) {
  const [name, ...cls] = tag.split('.');
  const el = document.createElement(name || 'div');
  if (cls.length) el.className = cls.join(' ');
  for (const k in props) {
    const v = props[k];
    if (v == null || (v === false && k !== 'spellcheck')) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el && k !== 'list' && !k.includes('-')) el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) el.append(c);
  if (name === 'button') el.type = 'button';
  return el;
}
const svg = (box, body, cls = '') => { const t = document.createElement('template'); t.innerHTML = `<svg class="${cls}" viewBox="${box}" aria-hidden="true">${body}</svg>`; return t.content.firstChild; }; // static strings only
const str = (v, max = 24) => String(v ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f]/g, '').trim().slice(0, max);
const num = (v, d = 0) => (Number.isFinite(v) ? v : d);
const mmss = s => { s = Math.max(0, Math.ceil(num(s))); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;

const ICON = {
  back: () => svg('0 0 24 24', '<path d="M14 5 7 12l7 7M7.5 12H20"/>', 'line'),
  full: (on) => svg('0 0 24 24', on ? '<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>' : '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>', 'line'),
  pause: () => svg('0 0 24 24', '<path d="M8 5v14M16 5v14"/>', 'line'),
  camera: () => svg('0 0 24 24', '<path d="M3 7h12v10H3zM15 11l6-3v8l-6-3z"/>', 'line'),
  lights: () => svg('0 0 24 24', '<path d="M12 5h-1a7 7 0 0 0 0 14h1zM16 7h5M16 12h5M16 17h5"/>', 'line'),
  // car from above, nose up; .z1 to .z5 give way one after another as damage rises
  top: () => svg('0 0 40 72', `<path class="z2" d="M7 13C8 5 13 2 20 2s12 3 13 11l.6 9H6.4z"/><path class="z3" d="M6 24h5v21H6zM34 24h-5v21h5z"/><path class="z5" d="M12.5 25h15l-1.5 21H14z"/><path class="z1" d="M6.3 47h27.4l-.7 14c-.4 6-3 9-13 9S7.4 67 7 61z"/><path class="z4" d="M2.5 24.5 5 23.5v5l-2.5-.6zM37.5 24.5 35 23.5v5l2.500-.6z"/><path class="z2 cut" d="M10 8l5-2.5M30 8l-5-2.5"/>`, 'car-top'),
};
const SIDES = [ // side profiles, nose right: [body, wheel x front/rear, radius, glass]
  ['M4 38c0-7 4-9 14-11l16-3C44 15 54 11 70 11c18 0 27 5 37 13 12 1 21 4 23 11 .6 3 0 6-3 7H8c-3 0-4-1-4-4z', 106, 31, 10, 'M48 23c7-6 13-8 21-8v9zM73 15c11 0 18 3 25 9H73z'],
  ['M6 40V28c0-3 2-5 5-6l6-13c1-2 3-3 6-3h44c5 0 8 1 12 5l13 12c13 1 22 4 23 11v6c0 1-1 2-3 2H10c-3 0-4-1-4-2z', 100, 29, 10, 'M22 22l5-12h20v12zM51 10h15c4 0 6 1 9 4l8 8H51z'],
  ['M3 38V22h48V7c0-2 1-3 3-3h27c4 0 6 1 9 4l11 13c14 1 26 3 27 9v8c0 2-1 3-3 3H7c-3 0-4-1-4-3z', 107, 29, 11, 'M56 9h24c3 0 4 1 6 3l7 9H56z'],
  ['M3 37V25c0-2 1-3 3-3l20-2 18-9c3-1 6-2 10-2h16c6 0 9 1 14 5l9 7c22 0 38 2 40 8v8c0 3-1 4-4 4H8c-3 0-5-1-5-4z', 108, 30, 10.5, 'M41 20l10-6c2-1 4-1 6-1h5v8zM66 13h4c5 0 7 1 10 3l7 5H66z'],
  ['M4 36c-1-6 0-10 4-12l34-10c8-3 14-4 22-3 10 1 20 7 30 14l30 6c6 1 8 4 7 8-.3 2-1 3-3 3H8c-3 0-4-2-4-6z', 109, 28, 10.5, 'M52 21c6-4 12-6 17-5 6 1 11 4 17 8z'],
  ['M4 37c0-7 2-11 9-12l27-2 3-7h7l3 7 21 1 9-9 3 1-5 9c20 0 40 3 45 9 2 3 2 5 1 7-.4 1-1 1-3 1H8c-3 0-4-2-4-5z', 107, 30, 10.5, ''],
  ['M8 39c0-13 7-15 14-17C27 10 40 5 62 5c17 0 25 6 32 17 15 0 27 5 28 17 0 2-1 3-3 3H11c-2 0-3-1-3-3z', 101, 30, 10.5, 'M34 21c5-8 13-11 24-11v11zM63 10c10 0 16 4 21 11H63z'],
  ['M4 39V25l3-2V7h20v4H16v11l19-1 11-12c2-2 4-2 7-2h27c4 0 6 1 8 4l9 11c17 0 32 2 33 8v9c0 1-1 2-3 2H7c-2 0-3-1-3-2zM56 4h12v3H56z', 104, 32, 10, 'M43 20l8-9h15v9zM70 11h9c3 0 4 1 6 3l5 6H70z'],
  ['M4 37c0-8 3-11 12-13l14-3 14-7c4-2 8-3 14-3 11 0 17 4 24 11 24 0 45 3 49 10 1 3 1 6 0 8-.5 1-1 1-3 1H8c-3 0-4-1-4-4z', 109, 28, 10.5, 'M42 21c5-4 9-6 16-6 7 0 11 3 16 7z'],
  ['M24 40V20l6-14c1-2 2-3 5-3h42c5 0 7 1 9 5l8 15c11 1 17 5 17 12v5c0 1-1 2-3 2H27c-2 0-3-1-3-2z', 95, 41, 9.5, 'M33 21l5-13h19v13zM61 8h15c3 0 4 1 5 3l5 10H61z'],
  ['M4 39V6c0-3 1-4 4-4h86c4 0 6 1 8 4l11 17c11 1 18 4 18 11v5c0 2-1 3-3 3H7c-2 0-3-1-3-3z', 106, 30, 10, 'M80 8h13c2 0 3 1 4 2l8 12H80z'],
  ['M12 38V6c0-2 1-3 3-3h64c3 0 4 1 5 3l5 15h34c4 0 5 1 5 4v13c0 2-1 3-3 3H15c-2 0-3-1-3-3zM4 14h6v18H4z', 107, 34, 12, 'M19 8h24v12H19zM48 8h28l4 12H48z'],
];
const STYLE_LIST = [
  ['Coupe', 'Rotary sports coupe that loves high revs'], ['Hatch', 'Hot hatch, small enough for any alley'], ['Pickup', 'Diesel truck, tall and hard to miss'], ['Muscle', 'Big V8, loud and easy to slide'],
  ['Supercar', 'Low V10 wedge with the engine behind you'], ['Roadster', 'Open top, screaming V8'], ['Bubble', 'Round little classic with a clattery engine'], ['Rally', 'Boxy sedan with a very serious wing'],
  ['Tuner', 'Long bonnet, straight six, big turbo'], ['Micro', 'Tiny three-cylinder city car'], ['Van', 'Boxy diesel van, room for parcels'], ['Offroader', 'Upright 4x4 with a spare on the back'],
  ...JOKES.map(d => [d.name, d.tag]),
].map(([name, tag]) => ({ name, tag }));
const styleOf = v => (Number.isInteger(v) && v >= 0 && v < STYLE_LIST.length ? v : 0);
const TOPS = [ // what the joke cars carry, above the roof line
  '<path d="M84 14V-6c0-6 6-8 8-3v-27c0-6 9-6 9 0v25c2-4 8-3 9 1 2-3 8-2 8 3V2c0 8-4 12-10 12z"/>', '<path d="M34 6h36l-4-12h-28zM28-22h52c0 10-8 16-16 16H42c-8 0-14-7-14-16zM78-46h16v34H78zM72-46l8 24h-7l-8-22z"/>',
  '<path d="M26 8c-6-9 2-14 8-13-4-9 6-13 10-12-3-9 8-11 9-21 11 5 11 14 7 20 9 0 13 8 8 13 8 0 13 7 8 13z"/>', '<path d="M74 12h54l5-22H69zM78-12c-3-10 6-10 5-22 9 6 8 12 10 16 2-5 2-8 1-13 9 7 11 11 9 19zM104-12c-2-8 5-9 5-16 7 5 9 9 8 16z"/>',
];
const side = i => { i = styleOf(i); const top = TOPS[i - CAR_COUNT] || '', [d, f, r, w, glass] = SIDES[baseOf(i)]; return svg(top ? '0 -46 136 100' : '0 0 136 54', top + `<path d="${d}"/>${glass && `<path class="glass" d="${glass}"/>`}<circle cx="${r}" cy="42" r="${w}"/><circle cx="${f}" cy="42" r="${w}"/>`, 'car-side'); };

const DRIVER_NAMES = DRIVERS.map(d => d.name), DRIVER_TAGS = DRIVERS.map(d => d.blurb || '');
const NO_FACE = '<path fill="#8494a1" d="M8 64c1-14 10-19 24-19s23 5 24 19z"/><circle cx="32" cy="27" r="16" fill="#8494a1"/>';
const driverOf = v => (Number.isInteger(v) && v >= 0 && v < 64 ? v : 0);
const face = i => svg('0 0 64 64', FACES[driverOf(i)] || NO_FACE, 'face');

const logoSvg = (id, wide) => {
  const s = document.querySelector('#boot .logo')?.cloneNode(true);
  if (!s) return h('span', { textContent: 'Drive & Seek' });
  s.querySelector('mask').id = id; s.querySelector('[mask]').setAttribute('mask', `url(#${id})`);
  if (wide) { // one line, for a phone on its side
    s.classList.add('one'); s.setAttribute('viewBox', '0 0 750 150');
    s.querySelectorAll('mask,mask rect').forEach(e => { e.setAttribute('width', 750); e.setAttribute('height', 170); });
    s.querySelector('mask g').setAttribute('transform', 'translate(385 -150)');
    const t = s.querySelectorAll('text'); t[0].setAttribute('y', 142); t[1].setAttribute('y', 142); t[1].setAttribute('x', 424);
  }
  return s;
};

// drawn stand-ins until main hands over real map pictures through setMaps()
const MAP_ART = {
  city: () => svg('0 0 160 90', '<path fill="#53616d" d="M0 0h160v90H0z"/><path fill="#33566b" d="M0 58c40-8 60 10 98 2s42-14 62-10v18c-22-4-34 6-62 12S36 68 0 78z"/><path fill="#8b7a68" d="M8 6h24v18H8zM42 6h16v18H42zM112 6h16v28h-16zM8 34h24v16H8zM140 24h16v18h-16z"/><path fill="#a59a8a" d="M68 6h34v14H68zM42 34h34v14H42zM138 6h18v10h-18zM86 30h16v18H86zM112 76h34v12h-34zM12 82h34v8H12zM60 76h20v12H60z"/><path stroke="#f6f3ea" stroke-width="7" d="M107 44v32"/><path stroke="#ffc928" stroke-width="2" stroke-dasharray="4 3" d="M107 0v90M0 29h160"/>'),
  speedway: () => svg('0 0 160 90', '<path fill="#5d6b4c" d="M0 0h160v90H0z"/><rect x="13" y="10" width="134" height="70" rx="35" fill="none" stroke="#39434d" stroke-width="16"/><rect x="13" y="10" width="134" height="70" rx="35" fill="none" stroke="#f6f3ea" stroke-width="1.5" stroke-dasharray="6 5"/><path d="M60 72 74 18M100 72 86 18" fill="none" stroke="#ffc928" stroke-width="3" stroke-dasharray="6 4"/><path fill="#a59a8a" d="M112 38h20v14h-20z"/><path stroke="#fff" stroke-width="3" d="M46 3v14"/>'),
  // five of the lanes at dusk, running into the hillside
  highway: () => svg('0 0 160 90', '<path fill="#4c4f78" d="M0 0h160v90H0z"/><path fill="#e08f63" d="M0 26h160v18H0z"/><path fill="#f3bd6d" d="M0 36h160v8H0z"/><path fill="#2c3140" d="M0 44 26 30l22 9 34-27 30 19 20-6 28 17v48H0z"/><path fill="#3a4049" d="M66 44h28l74 46H-8z"/><path fill="#14181f" d="M64 45V36c0-19 32-19 32 0v9z"/><path fill="none" stroke="#ffc928" stroke-width="2" d="M64 45V36c0-19 32-19 32 0v9"/><g stroke="#f6f3ea" stroke-width="1.6" stroke-dasharray="3 4 5 5 8 7 12 9"><path d="M71.6 46 22 90M77.2 46 60 90M82.8 46l17.2 44M88.4 46l49.6 44"/></g><path fill="#1f6bff" d="M69 66h12l2 9H66z"/><path fill="#c9ccd0" d="M93 56h7l3 6H93z"/><path fill="#8d6f56" d="M108 68h15l6 13h-18z"/><path fill="#ff5a4a" d="M66 75h3v2h-3zM80 75h3v2h-3zM93 62h2v1.5h-2zM101 62h2v1.5h-2zM111 81h3v2h-3zM126 81h3v2h-3z"/>'),
  // river and marina to the west, tidy blocks, Centre Street with its trees and the courthouse spire
  fernandina: () => svg('0 0 160 90', '<path fill="#c9b78f" d="M0 0h160v90H0z"/><path fill="#4d8794" d="M0 0h38l3 26-4 20 5 18-3 26H0z"/><path stroke="#e9dfc6" stroke-width="2.6" d="M40 32H14M40 58H10M20 32v-9M28 32v-9M18 58v10M27 58v10"/><path fill="#f6f3ea" d="M9 41l12-1-3 5h-7zM6 74l11-1-3 5H8z"/><path fill="#8a5a45" d="M54 5h16v13H54zM54 52h9v11h-9zM65 52h12v11H65zM80 26h9v11h-9zM116 52h18v11h-18zM140 27h14v10h-14z"/><path fill="#b9785a" d="M54 26h10v11H54zM66 26h11v11H66zM86 5h20v13H86zM84 52h11v11H84zM98 52h10v11H98zM118 5h12v13h-12zM138 5h16v13h-16zM54 72h22v13H54zM116 72h16v13h-16z"/><path fill="#ece2cc" d="M92 26h12v11H92zM86 72h18v13H86zM140 52h14v11h-14zM140 72h14v13h-14z"/><path stroke="#59626a" stroke-width="6" d="M44 44.5h116"/><path stroke="#59626a" stroke-width="3.5" d="M44 22h116M44 67.5h116M81 0v90M112 0v90M136 0v90"/><path stroke="#33383d" stroke-width="2.5" stroke-dasharray="1.5 1.5" d="M47 0v90"/><g fill="#5f7d43"><circle cx="58" cy="40.5" r="3"/><circle cx="72" cy="49" r="3"/><circle cx="90" cy="40.5" r="3"/><circle cx="104" cy="49" r="3"/><circle cx="131" cy="40.5" r="3"/><circle cx="146" cy="49" r="3"/><circle cx="60" cy="21" r="3"/><circle cx="96" cy="68" r="3"/></g><path fill="#9c3f33" d="M116 26h16v12h-16z"/><path fill="#f6f3ea" d="M121 21h6v10h-6z"/><path fill="#5b6670" d="M124 6l4 15h-8z"/>'),
};
const MAPS = [
  { id: 'city', name: 'City', blurb: 'Hide in alleys, tunnels and garages until time runs out.' },
  { id: 'speedway', name: 'Speedway', blurb: 'No hiding, just outrun them. One touch or too much damage and you explode. Land flips to repair.' },
  { id: 'fernandina', name: 'Fernandina Beach', blurb: 'Old Florida harbour town. Hide behind the Centre Street shops, down on the docks or in a porch-lined back street.', credit: 'Street layout © OpenStreetMap contributors', link: 'https://www.openstreetmap.org/copyright' },
  { id: 'highway', name: 'Ten Lane Highway', blurb: 'One endless road, ten lanes of traffic and ten seconds’ head start. Weave, blend in or take an exit.' },
];
const mapOf = s => (typeof s?.map === 'string' && s.map ? s.map : 'city');
const mapArt = id => { const s = (MAP_ART[id] || MAP_ART.city)(); s.setAttribute('preserveAspectRatio', 'xMidYMid slice'); return s; };
const USUAL = { seek: { speedway: 180, highway: 300 }, hide: { highway: 10 } }, usual = (kind, map, city) => USUAL[kind][map] ?? city; // each map's own lengths
const CITY_ONLY = ['mode', 'hideTime'];
const ruleKey = s => JSON.stringify([mapOf(s), s.mode, s.hideTime, s.seekTime, s.seekers, s.bots, s.rounds, s.pulse]);

const FIELDS = [ // round rules, shared by create, solo and lobby
  { key: 'mode', label: 'When you’re caught', opts: [['infection', 'Join the seekers'], ['classic', 'You’re out']] },
  { key: 'hideTime', label: 'Time to hide', min: 10, max: 60, step: 5, show: v => v + ' s' },
  { key: 'seekTime', label: 'Time to seek', speedway: 'Time to survive', min: 60, max: 600, step: 30, show: mmss },
  { key: 'seekers', label: 'Seekers', min: 0, max: 6, step: 1, show: v => v || 'Auto' },
  { key: 'bots', label: 'Bots', min: 0, max: 11, step: 1, show: v => v || 'None' },
  { key: 'rounds', label: 'Rounds', min: 1, max: 10, step: 1, show: String },
  { key: 'pulse', label: 'Hiders honk every 40 s', highway: 'Hiders honk every 20 s', speedway: 'Hiders honk every 20 s', bool: true },
];
const MODE = { infection: 'Caught hiders seek', classic: 'Caught hiders are out' };

const load = (k, d) => { try { return { ...d, ...JSON.parse(localStorage.getItem(k) || '{}') }; } catch { return { ...d }; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private window */ } };

export class UI extends EventTarget {
  constructor(root) {
    super();
    this.root = root; root.classList.add('ui');
    this.screen = null; this.stack = []; this.net = { status: null, lobbies: [], name: '' };
    this.lobby = null; this.ready = false; this.style = 0; this.driver = 0; this.driverNames = DRIVER_NAMES; this.driverTags = DRIVER_TAGS; this.loadout = {}; this.decalSlot = 'bonnet'; this.decalCat = '*'; this.decalColor = 0; this.decalTop = false; this.styles = STYLE_LIST;
    let phone = false; try { phone = matchMedia('(pointer: coarse)').matches; } catch { /* old browser */ }
    this.prefs = load('hs-prefs', { quality: phone ? 'low' : 'high', volume: 0.8, invertPitch: false, touchSteer: 'stick', camera: 'chase', gore: 'red', rude: true, camShake: 1 });
    this.maps = MAPS; this.unstuck = { ready: true, left: 0 };
    this.soloRules = load('hs-solo', { ...DEFAULT_SETTINGS, bots: 5 });
    this.newLobby = load('hs-lobby', { isPublic: true, max: 8 });
    this.screens = {}; this._cache = new Map(); this._reduce = false;
    try { const m = matchMedia('(prefers-reduced-motion: reduce)'); this._reduce = m.matches; m.addEventListener?.('change', e => { this._reduce = e.matches; }); } catch { /* old browser */ }

    this._padNav();
    this.hudEl = this._buildHUD();
    this.stage = h('.stage');
    this.over = h('.over', null, this.bannerEl = h('.banner', { hidden: true, role: 'status' }), this.toasts = h('.toasts', { role: 'status', 'aria-live': 'polite' }));
    this.flashEl = h('.flash');
    this.loadEl = h('.maploading', { hidden: true, role: 'progressbar', 'aria-label': 'Loading the map' }, h('p'), h('div', null, h('i'), h('b')));
    root.append(this.hudEl, this.loadEl, this.flashEl, this.stage, this.over);
    this._watchFull();
    addEventListener('keydown', e => { // the chat panel takes the number keys and Esc while it is open
      if (this.el.chat.hidden || this.screen !== 'game') return; const n = /^(?:Digit|Numpad)([1-8])$/.exec(e.code)?.[1];
      if (n) this._sendChat(this._chatTab * PER_TAB + (+n - 1)); else if (e.code === 'Escape') this.openChat(false); else return;
      e.preventDefault(); e.stopImmediatePropagation();
    }, true);
    addEventListener('keydown', e => {
      if (e.code === 'KeyU' && !e.repeat && this.screen === 'game' && !this.el.offer.hidden) { this._emit('unstuck'); return; }
      if (e.code !== 'Escape' || e.repeat) return;
      if (e.target?.matches?.('input')) { e.target.blur(); return; }
      if (this.screen === 'paused') { this._emit('resume'); e.stopImmediatePropagation(); } else if (this.stack.length) this._back();
      else if (this.screen === 'browse' || this.screen === 'create' || this.screen === 'solo') this.show('home');
    });
  }

  _more() { // fade the bottom edge of a menu while there is more to scroll to
    for (const b of this.stage.querySelectorAll('.body,.dgrid')) {
      const f = () => b.classList.toggle('more', b.scrollHeight - b.scrollTop - b.clientHeight > 6);
      if (!b.__more) { b.__more = 1; b.addEventListener('scroll', f, { passive: true }); try { const o = new ResizeObserver(f); o.observe(b); for (const c of b.children) o.observe(c); } catch { /* no fade */ } }
      f();
    }
  }
  _emit(type, detail = {}) { this.dispatchEvent(new CustomEvent(type, { detail })); }

  // main.js owns the saved preferences; call with any of quality, volume, invertPitch, touchSteer, camera, style
  setPrefs(p = {}) {
    for (const k in this.prefs) if (p[k] !== undefined) this.prefs[k] = p[k];
    if (p.style !== undefined) this.style = styleOf(p.style);
    if (p.driver !== undefined) this.driver = driverOf(p.driver);
    if (p.decals !== undefined) this.setDecals(p.decals);
  }

  setStyles(styles, style) {
    if (Array.isArray(styles)) this.styles = STYLE_LIST.map((d, i) => ({ name: str(styles[i]?.name) || d.name, tag: str(styles[i]?.tag, 60) || d.tag }));
    if (style !== undefined) this.style = styleOf(style);
  }
  setDrivers(list, current) {
    if (Array.isArray(list) && list.length) {
      this.driverNames = list.slice(0, 64).map((d, i) => str(d?.name || (typeof d === 'string' ? d : ''), 16) || DRIVER_NAMES[i] || `Driver ${i + 1}`);
      this.driverTags = this.driverNames.map((_, i) => str(list[i]?.blurb || list[i]?.tag, 60) || DRIVER_TAGS[i] || '');
    }
    if (current !== undefined) this.driver = driverOf(current);
    if (this.screen === 'garage' && this._garageTab === 'driver') this._garageFill?.('driver');
  }
  // the packed string from decals.js: '' or null for a plain car
  setDecals(packed) {
    this._packed = typeof packed === 'string' ? packed.slice(0, 64) : '';
    try { this.loadout = DECALS.unpackDecals(this._packed) || {}; } catch { this.loadout = {}; }
    if (this.screen === 'garage' && this._garageTab === 'decals') this._garageFill?.('decals');
  }
  // [{id, name, blurb, preview: HTMLCanvasElement|null}]
  setMaps(list) {
    if (!Array.isArray(list)) return;
    // only the maps this build of the game can load, in its order
    const maps = list.filter(g => g && typeof g.id === 'string' && g.id).map(g => { const m = MAPS.find(x => x.id === g.id) || {}; return { ...m, id: g.id, name: str(g.name) || m.name || str(g.id), blurb: str(g.blurb, 160) || m.blurb || '', preview: g.preview || null }; });
    if (maps.length) this.maps = maps;
    this._rulesKey = null; if (this.screen === 'lobby') this._fillLobby();
  }
  _map1(id) { return this.maps.find(m => m.id === id) || MAPS.find(m => m.id === id) || { id, name: str(id) || 'New map', blurb: 'Reload the page to get this map.' }; }
  // p 0..1 while a map is being built, null when it is in. Covers the view in a round, a thin bar in menus.
  setMapLoading(p, name) {
    const on = p != null, e = this.loadEl;
    this.mapLoading = on ? { p: clamp(num(p), 0, 1), name: str(name) || 'map' } : null;
    this._hide(e, !on);
    if (on) { this._text(e.firstChild, `Loading ${this.mapLoading.name}`); this._set(e, 'p', Math.round(this.mapLoading.p * 100), v => { e.style.setProperty('--p', v / 100); e.setAttribute('aria-valuenow', v); }); }
    if (this.screen === 'lobby' && this.startNote) this._syncStart();
  }
  setUnstuck({ ready = true, left = 0 } = {}) {
    this.unstuck = { ready: !!ready, left: Math.max(0, num(left)) };
    if (this.screen === 'paused') this._syncUnstuck();
    this._hide(this.el.offer, !this._offer || !ready || left > 0);
  }
  offerUnstuck(on) { this._offer = !!on; this._hide(this.el.offer, !on || !this.unstuck.ready || this.unstuck.left > 0); }
  _syncUnstuck() {
    const { ready, left } = this.unstuck, b = this.unstuckBtn; if (!b?.isConnected) return;
    this._text(b.lastChild, left > 0 ? `Ready in ${Math.ceil(left)} s` : ready ? '' : 'Not right now');
    const off = !ready || left > 0; if (b.disabled !== off) b.disabled = off;
  }

  // ---- loading ----
  setLoading(p, label) {
    const boot = window.__boot, el = document.getElementById('boot');
    if (boot) boot.set(boot.share + (1 - boot.share) * clamp(num(p), 0, 1));
    const l = document.getElementById('boot-label');
    if (l && label && !boot?.failed) this._text(l, label);
    if (el && num(p) < 1 && !this.screen) el.hidden = false;
  }
  loadFailed(text) { const b = document.getElementById('boot'); if (b) { b.hidden = false; b.classList.remove('gone'); } window.__boot?.fail(text); }

  // ---- screens ----
  show(name, data) { this.stack.length = 0; this._go(name, data); }
  _open(name) { this.stack.push(this.screen); this._go(name); }           // opened from another menu, Back returns
  _back() { const to = this.stack.pop() || 'home'; this._go(to); }
  _go(name, data) {
    const build = { home: '_home', browse: '_browse', create: '_create', solo: '_solo', lobby: '_lobby', garage: '_garage', settings: '_settings', credits: '_credits', help: '_help', results: '_results', paused: '_paused' }[name];
    if (!build && name !== 'game') return;
    const boot = document.getElementById('boot');
    if (boot && !boot.hidden && !boot.classList.contains('gone')) { boot.classList.add('gone'); setTimeout(() => { boot.hidden = true; }, this._reduce ? 0 : 500); }
    const prev = this.screen;
    this.screen = name; this.root.dataset.screen = name;
    this.busy = null;
    if (name === 'game') { this.stage.replaceChildren(); this.body = null; } else if (build) {
      const el = this[build](data) || h('section');
      el.classList.add('screen', 'screen-' + name);
      if (prev !== name) el.classList.add('enter');
      this.stage.replaceChildren(el); this._more(); if (name === 'paused') this._syncUnstuck();
      if (this.lastKey) (el.querySelector('[data-focus]') || el.querySelector('button,input'))?.focus?.({ preventScroll: true });
    }
    if (prev !== name) this._emit('screen', { name, from: prev });
  }
  // A sign board: the one container used by every menu but home
  _board(title, { back = true, foot = null, wide = false } = {}, ...body) {
    return h('section', null, h('div.board' + (wide ? '.wide' : ''), { role: 'dialog', 'aria-label': title },
      h('header', null, back && h('button.back', { 'aria-label': 'Back', onclick: () => (typeof back === 'function' ? back() : this._back()) }, ICON.back()), h('h2', { textContent: title })),
      h('div.body', null, ...body), foot && h('footer', null, ...[foot].flat())));
  }
  _btn(text, onclick, cls = '') { return h('button.btn' + cls, { onclick, textContent: text }); }
  _post(text, onclick, note, cls = '') { return h('button.post' + cls, { onclick }, h('b', { textContent: text }), note && h('span', { textContent: note })); }

  _home() {
    const n = this.net.lobbies?.length || 0;
    const name = h('input', { id: 'driver-name', value: this.net.name || '', maxLength: 16, autocomplete: 'off', spellcheck: false, enterKeyHint: 'done', placeholder: 'Your name', onkeydown: e => { if (e.key === 'Enter') e.target.blur(); },
      onchange: e => { const v = str(e.target.value, 16); if (v) { this.net.name = v; this._emit('name', { name: v }); } else e.target.value = this.net.name || ''; } });
    this.nameInput = name;
    return h('section', null,
      h('h1', { 'aria-label': 'Drive & Seek' }, logoSvg('worn-home'), logoSvg('worn-wide', true)),
      h('nav.posts', { 'aria-label': 'Play' },
        this._post('Play solo', () => this._open('solo'), 'With bots', '.go'),
        this.findPost = this._post('Find a lobby', () => this._open('browse'), n ? plural(n, 'open lobby', 'open lobbies') : 'Or enter a code'),
        this._post('Create a lobby', () => this._open('create'), 'Invite friends')),
      h('nav.links', { 'aria-label': 'More' }, ...[['Garage', 'garage'], ['Settings', 'settings'], ['How to play', 'help']].map(([t, s]) => h('button', { textContent: t, onclick: () => this._open(s) })), this._fullBtn()),
      h('label.driver', null, h('span', { textContent: 'Driver name' }), name),
      this.netLine = h('p.net', { role: 'status' }, this._netText()));
  }
  _netText() {
    return { online: '', local: 'Local test mode: lobbies reach other tabs in this browser.',
      offline: 'Online play could not connect. Check your internet or try another network. Solo with bots always works.' }[this.net.status] ?? 'Connecting to online play';
  }
  get _canPlayOnline() { return this.net.status === 'online' || this.net.status === 'local'; }

  setNet({ status, lobbies, name } = {}) {
    if (status !== undefined) this.net.status = status;
    if (Array.isArray(lobbies)) this.net.lobbies = lobbies;
    if (name !== undefined) this.net.name = str(name, 16);
    if (this.screen === 'home') {
      if (document.activeElement !== this.nameInput && this.nameInput.value !== this.net.name) this.nameInput.value = this.net.name;
      this._text(this.netLine, this._netText());
      const n = this.net.lobbies.length; this._text(this.findPost.lastChild, n ? plural(n, 'open lobby', 'open lobbies') : 'Or enter a code');
    }
    if (this.screen === 'browse') this._fillBrowse();
    if (this.screen === 'create') this._syncCreate();
  }

  // ---- browse ----
  _browse() {
    const code = h('input.code', { id: 'join-code', maxLength: 5, autocomplete: 'off', autocapitalize: 'characters', spellcheck: false, placeholder: 'Code', 'aria-label': 'Lobby code', enterKeyHint: 'go',
      oninput: e => { const v = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); if (v !== e.target.value) e.target.value = v; this.joinBtn.disabled = v.length < 5; } });
    this.joinBtn = h('button.btn.go', { textContent: 'Join', disabled: true });
    this.joinBtn.type = 'submit';
    const form = h('form.join', { onsubmit: e => { e.preventDefault(); if (code.value.length === 5) { code.blur(); this._join(code.value, this.joinBtn); } } }, h('label', { htmlFor: 'join-code', textContent: 'Got a code from a friend?' }), h('div.plate-row', null, h('div.plate.entry', null, code), this.joinBtn));
    this.rows = new Map();
    const el = this._board('Find a lobby', {}, form, h('h3', { textContent: 'Open lobbies' }), this.listEl = h('ul.lobbies'), this.emptyEl = h('div.empty'));
    this._fillBrowse();
    return el;
  }
  _join(code, btn) {
    if (this.busy) return;
    if (!this._canPlayOnline) { this.toast(this._netText() + (this.net.status ? '' : '. Try again in a moment.'), 'warn'); return; }
    const was = btn.textContent;
    btn.textContent = 'Joining'; btn.disabled = true; clearTimeout(this._busyT);
    this.busy = () => { btn.textContent = was; btn.disabled = false; this.busy = null; };
    this._busyT = setTimeout(() => this.busy?.(), 9000); // a toast or a new screen clears it sooner
    this._emit('join', { code: String(code).toUpperCase() });
  }
  _fillBrowse() {
    const STATE = { lobby: 'Waiting to start', hide: 'Hiding now', seek: 'Round in progress', over: 'Between rounds' };
    const seen = new Set(), list = this.net.lobbies.filter(l => l && typeof l.code === 'string').slice(0, 60);
    for (const l of list) {
      if (seen.has(l.code)) continue; seen.add(l.code);
      let r = this.rows.get(l.code);
      if (!r) {
        r = { name: h('b'), sub: h('span'), count: h('strong'), btn: h('button.btn', { textContent: 'Join' }) };
        r.btn.onclick = () => this._join(l.code, r.btn);
        r.el = h('li', null, h('div', null, r.name, r.sub), r.count, r.btn);
        this.rows.set(l.code, r); this.listEl.append(r.el);
      }
      const full = num(l.count) >= num(l.max, 12);
      this._text(r.name, str(l.name) || 'Lobby ' + str(l.code, 5));
      this._text(r.sub, `${this._map1(mapOf(l)).name}. Hosted by ${str(l.host, 16) || 'someone'}. ${STATE[l.state] || STATE.lobby}`);
      this._text(r.count, `${num(l.count)}/${num(l.max, 12)}`);
      if (!this.busy) { this._text(r.btn, full ? 'Full' : 'Join'); if (r.btn.disabled !== full) r.btn.disabled = full; }
    }
    for (const [c, r] of this.rows) if (!seen.has(c)) { r.el.remove(); this.rows.delete(c); }
    const st = this.net.status, key = list.length ? 'list' : String(st);
    this.emptyEl.hidden = !!list.length;
    if (this.emptyEl.dataset.k !== key) {
      this.emptyEl.dataset.k = key; this.emptyEl.replaceChildren();
      if (!list.length) this.emptyEl.append(...(this._canPlayOnline
        ? [h('p', { textContent: 'No open lobbies right now. Start one and it shows up here for everyone.' }), this._btn('Create a lobby', () => this._go('create'))]
        : st === 'offline' ? [h('p', { textContent: this._netText() }), this._btn('Play solo', () => this._go('solo'))] : [h('p', { textContent: 'Looking for lobbies' })]));
    }
  }

  // ---- rules form ----
  _rules(values, onchange, { editable = true, skip = [] } = {}) {
    const form = h('div.rules');
    this._fillRules(form, values, onchange, editable, skip);
    return form;
  }
  _mapPick(id, put) { // put null: shown, not editable
    const el = h('div.maps' + (put ? '' : '.fixed'), put ? { role: 'radiogroup', 'aria-label': 'Map' } : null);
    for (const m of put ? this.maps : [this._map1(id)]) {
      let art = mapArt(m.id);
      if (m.preview?.width) { art = h('canvas', { width: 320, height: 180 }); const s = Math.max(320 / m.preview.width, 180 / m.preview.height), w = m.preview.width * s, t = m.preview.height * s; try { art.getContext('2d').drawImage(m.preview, (320 - w) / 2, (180 - t) / 2, w, t); } catch { art = mapArt(m.id); } }
      el.append(put ? h('button', { role: 'radio', 'aria-checked': String(m.id === id), onclick: () => { if (m.id !== id) put(m.id); } }, art, h('b', { textContent: m.name })) : h('div', null, art, h('b', { textContent: m.name })));
    }
    return el;
  }
  _fillRules(form, values, onchange, editable, skip) {
    const map = mapOf(values);
    form.replaceChildren(this._mapPick(map, editable ? id => {
      values.map = id; // move to the new map's usual lengths, unless the host picked their own
      if (values.seekTime === usual('seek', map, 240)) values.seekTime = usual('seek', id, 240);
      if (values.hideTime === usual('hide', map, 25)) values.hideTime = usual('hide', id, 25);
      this._fillRules(form, values, onchange, editable, skip); form.querySelector('[aria-checked=true]')?.focus({ preventScroll: true }); this._more();
      onchange({ ...values }, 'map');
    } : null), h('p.hint', { textContent: this._map1(map).blurb }), ...(this._map1(map).credit ? [this._mapCredit(this._map1(map))] : []));
    for (const f0 of FIELDS) {
      const f = f0[map] ? { ...f0, label: f0[map] } : f0;
      if (skip.includes(f.key) || map === 'speedway' && CITY_ONLY.includes(f.key)) continue;
      const label = h('span', { textContent: f.label });
      const put = v => { values[f.key] = v; onchange({ ...values }, f.key); };
      if (!editable) {
        const v = values[f.key], shown = f.bool ? (v ? 'Yes' : 'No') : f.opts ? f.opts.find(o => o[0] === v)?.[1] : f.show(num(v));
        form.append(h('div.rule', null, label, h('b', { textContent: shown ?? '' })));
      } else if (f.bool) form.append(this._switch(f.label, !!values[f.key], put));
      else if (f.opts) form.append(h('div.rule.stackable', null, label, this._segment(f.label, f.opts, values[f.key], put)));
      else form.append(h('div.rule', null, label, this._stepper(f, num(values[f.key], DEFAULT_SETTINGS[f.key]), put)));
    }
  }
  _mapCredit(m) { return h('p.map-credit', null, h('a', { href: m.link, target: '_blank', rel: 'noopener', textContent: m.credit })); }
  _stepper(f, value, put) {
    const out = h('output', { textContent: f.show(value) });
    const btn = (d, label, path) => h('button', { 'aria-label': `${label} ${f.label.toLowerCase()}`, onclick: () => { value = clamp(value + d * f.step, f.min, f.max); sync(); put(value); } }, svg('0 0 24 24', path, 'line'));
    const less = btn(-1, 'Less', '<path d="M6 12h12"/>'), more = btn(1, 'More', '<path d="M6 12h12M12 6v12"/>');
    const sync = () => { out.textContent = f.show(value); less.disabled = value <= f.min; more.disabled = value >= f.max; };
    sync();
    return h('div.stepper', null, less, out, more);
  }
  _segment(label, opts, value, put) {
    const el = h('div.segment', { role: 'radiogroup', 'aria-label': label });
    for (const [v, text] of opts) el.append(h('button', { role: 'radio', 'aria-checked': String(v === value), textContent: text, onclick: e => { for (const b of el.children) b.setAttribute('aria-checked', String(b === e.currentTarget)); put(v); } }));
    return el;
  }
  _switch(text, on, put) {
    return h('button.rule.switch', { role: 'switch', 'aria-checked': String(on), onclick: e => { on = !on; e.currentTarget.setAttribute('aria-checked', String(on)); put(on); } }, h('span', { textContent: text }), h('i'));
  }

  _solo() {
    return this._board('Play solo', { foot: this._btn('Start driving', () => { save('hs-solo', this.soloRules); this._emit('solo', { settings: { ...this.soloRules } }); }, '.go.big') },
      this._rules(this.soloRules, v => { this.soloRules = v; }));
  }

  // ---- create ----
  _create() {
    const o = this.newLobby, rules = { ...DEFAULT_SETTINGS, ...o.settings };
    const name = h('input.text', { id: 'lobby-name', maxLength: 24, autocomplete: 'off', placeholder: this.net.name ? `${this.net.name}’s lobby` : 'Lobby name' });
    this.createBtn = this._btn('Create lobby', () => {
      if (!this._canPlayOnline) return;
      this.newLobby = { isPublic: o.isPublic, max: o.max, settings: rules }; save('hs-lobby', this.newLobby);
      this.createBtn.disabled = true; this.createBtn.textContent = 'Creating'; clearTimeout(this._busyT);
      this.busy = () => { this.busy = null; this.createBtn.textContent = 'Create lobby'; this.createBtn.disabled = !this._canPlayOnline; };
      this._busyT = setTimeout(() => this.busy?.(), 9000);
      this._emit('create', { name: str(name.value) || str(name.placeholder), isPublic: o.isPublic, max: o.max, settings: { ...rules } });
    }, '.go.big');
    const who = h('p.hint'), sayWho = () => { who.textContent = o.isPublic ? 'Anyone can see it under Open lobbies and join.' : 'Hidden from the list. Friends join with your code.'; }; sayWho();
    this.createNote = h('p.net');
    const el = this._board('Create a lobby', { foot: [this.createNote, this.createBtn] },
      h('label.field', { htmlFor: 'lobby-name' }, h('span', { textContent: 'Name' }), name),
      h('div.rule.stackable', null, h('span', { textContent: 'Who can find it' }), this._segment('Who can find it', [[true, 'Everyone'], [false, 'Only friends with the code']], o.isPublic, v => { o.isPublic = v; sayWho(); })), who,
      h('div.rule', null, h('span', { textContent: 'Players' }), this._stepper({ key: 'max', label: 'Players', min: 2, max: 12, step: 1, show: v => 'Up to ' + v }, num(o.max, 8), v => { o.max = v; })),
      h('h3', { textContent: 'Round rules' }), this._rules(rules, v => Object.assign(rules, v)));
    this._syncCreate();
    return el;
  }
  _syncCreate() {
    const t = this._canPlayOnline ? '' : this._netText();
    this._text(this.createNote, t); this.createNote.hidden = !t;
    if (!this.busy) this.createBtn.disabled = !!t;
  }

  // ---- lobby ----
  _lobby() {
    this._lob = null;
    const el = h('section', null, this.lobbyBoard = h('div.board.wide'));
    this._fillLobby();
    return el;
  }
  // canStart: true/false, or {ok, reason}
  setLobby(lobby, matchSettings, canStart = true) {
    this.lobby = lobby; this.rulesNow = matchSettings || lobby?.settings || DEFAULT_SETTINGS; this.canStart = canStart;
    const me = lobby && this._players().find(p => p.isMe || p.id === lobby.me);
    if (me) { this.ready = !!me.ready; if (Number.isInteger(me.style)) this.style = styleOf(me.style); if (Number.isInteger(me.driver)) this.driver = driverOf(me.driver); }
    if (this.screen === 'lobby') this._fillLobby();
  }
  _players() { const p = this.lobby?.players; return !p ? [] : [...(p.values ? p.values() : p)].filter(Boolean); }
  _fillLobby() {
    const L = this.lobby; if (!L || !this.lobbyBoard) return;
    const code = str(L.code, 5).toUpperCase(), key = [L.code, L.isHost, L.solo, L.isPublic].join();
    if (this._lob !== key) { // whole layout only when the kind of lobby changes, so nobody loses scroll or focus
      this._lob = key; this._rulesKey = null;
      const share = this._btn('Copy game link', async () => { try { await navigator.clipboard.writeText(location.href.split('#')[0]); this.toast('Link copied.'); } catch { this.toast('Copy the address from your browser’s bar.', 'warn'); } }, ''), shareTag = document.createElement('span'); shareTag.append(share);
      const readyBtn = this.readyBtn = this._btn('', () => { this.ready = !this.ready; this._syncReady(); this._emit('ready', { ready: this.ready }); }, '.go.big');
      this.startBtn = L.isHost ? this._btn('Start round', () => this._emit('start'), '.go.big') : null;
      this.lobbyBoard.replaceChildren(
        h('header', null, h('button.back', { 'aria-label': 'Leave lobby', onclick: () => this._emit('leave') }, ICON.back()), this.lobbyTitle = h('h2')),
        h('div.body.cols', null,
          h('div', null,
            !L.solo && h('div.invite', null, h('div.plate', { 'aria-label': 'Lobby code ' + code.split('').join(' ') }, h('span', { textContent: code })),
              h('div.invite-act', null, this._btn('Copy invite', () => this._copyInvite(code)), shareTag),
              h('p.hint', { textContent: L.isPublic ? 'Listed under Open lobbies. Friends can also join with this code.' : 'Not listed anywhere. Friends join with this code.' })),
            this.playersHead = h('h3'), this.bays = h('ul.bays')),
          h('div', null, h('h3', { textContent: 'Round rules' }), this.rulesEl = h('div'))),
        h('footer', null, this.startNote = h('p.hint'), h('button.link', { textContent: 'Garage', onclick: () => this._open('garage') }), !L.solo && !L.isHost && readyBtn, this.startBtn));
    }
    if (this.lobbyBoard.isConnected) this._more();
    this._text(this.lobbyTitle, L.solo ? 'Solo with bots' : str(L.name) || 'Lobby');
    this._syncReady();

    const ps = this._players(), max = clamp(num(L.max ?? L.settings?.max, 0) || ps.length, ps.length, 12), S = this.rulesNow;
    this._text(this.playersHead, plural(ps.length, 'driver') + (S.bots ? ` and ${plural(S.bots, 'bot')}` : ''));
    const late = p => typeof p.loaded === 'string' && p.loaded !== mapOf(S);
    const sig = JSON.stringify(ps.map(p => [p.id, p.name, p.style, p.driver, p.ready, p.isHost, p.isMe, late(p)])) + max;
    if (this._baySig !== sig || !this.bays.childElementCount) {
      this._baySig = sig;
      this.bays.replaceChildren(...ps.map(p => {
        const me = p.isMe || p.id === L.me, host = p.isHost || p.id === L.hostId;
        return h('li' + (me ? '.me' : '') + (p.ready || host ? '.ready' : ''), null, h('div.ride', { title: `${this.styles[styleOf(p.style)].name}, driven by ${this.driverNames[driverOf(p.driver)]}` }, side(p.style), face(p.driver)), h('b', { textContent: str(p.name, 16) || 'Driver' }), h('span', { textContent: (me ? 'You, ' : '') + (late(p) ? 'loading map' : host ? 'host' : p.ready ? 'ready' : 'not ready') }));
      }), ...Array.from({ length: Math.min(max - ps.length, 12) }, () => h('li.free', { textContent: 'Free' })));
    }
    // the host's own taps are already on screen; rebuild only for changes that came from elsewhere
    const rk = ruleKey(S);
    if (this._rulesKey !== rk) {
      this._rulesKey = rk;
      this.rulesEl.replaceChildren(this._rules({ ...DEFAULT_SETTINGS, ...S }, v => {
        this._rulesKey = ruleKey(v);
        this._emit('settings', { matchSettings: v });
      }, { editable: !!L.isHost }));
    }
    this._syncStart();
  }
  _syncStart() {
    const L = this.lobby, m = this.mapLoading; if (!L || !this.startNote) return;
    const c = this.canStart, ok = typeof c === 'object' && c ? !!c.ok : !!c;
    const why = L.isHost ? (ok ? '' : (c && c.reason) || 'You need at least two cars. Add a bot or invite a friend.') : 'The host starts the round.';
    this._text(this.startNote, m ? `Loading ${m.name}, ${Math.round(m.p * 100)}%` : why); if (this.startBtn) this.startBtn.disabled = !ok;
  }
  _syncReady() { if (this.readyBtn) { this._text(this.readyBtn, this.ready ? 'Not ready' : 'I’m ready'); this.readyBtn.classList.toggle('done', this.ready); } }
  async _copyInvite(code) {
    const text = `Come play Drive & Seek with me. ${location.href.split('#')[0]}#join-${code} (or enter the code ${code})`;
    try { await navigator.clipboard.writeText(text); this.toast('Invite copied. Paste it to a friend.'); } catch { this.toast(`Couldn’t copy. Tell your friends the code: ${code}`, 'warn'); }
  }

  // ---- garage, settings, help ----
  _garage(data) {
    if (Array.isArray(data?.styles)) this.setStyles(data.styles);
    if (data?.style !== undefined) this.style = styleOf(data.style);
    if (data?.driver !== undefined) this.driver = driverOf(data.driver);
    if (data?.decals !== undefined) this.setDecals(data.decals);
    const about = h('p.about'), holder = h('div'), board = this._board('Garage', {}, holder), body = board.querySelector('.body');
    const fill = this._garageFill = tab => {
      const was = this._garageTab; this._garageTab = tab;
      board.firstChild.dataset.tab = tab; about.hidden = tab === 'decals';
      if (tab === 'decals') holder.replaceChildren(this._decals()); else holder.replaceChildren(this._pick(tab === 'car', about));
      body.scrollTop = 0; if (board.isConnected) this._more();
      requestAnimationFrame(() => holder.querySelector('.pick [aria-checked=true],.dgrid [aria-pressed=true]')?.scrollIntoView({ block: 'nearest' }));
      if (tab === 'decals') this._emit('decalslot', { slot: this.decalCat === '*' ? null : this.decalSlot }); else if (was === 'decals') this._emit('decalslot', { slot: null });
    };
    const tab = ['car', 'driver', 'decals'].includes(this._garageTab) ? this._garageTab : 'car'; this._garageTab = tab;
    board.querySelector('header').append(this._segment('Choose', [['car', 'Car'], ['driver', 'Driver'], ['decals', 'Decals']], tab, fill));
    body.before(about); fill(tab);
    return board;
  }
  // points: what you have, what comes next
  _rep() {
    const n = UNLOCK.nextUp(), p = UNLOCK.getPoints(), clean = this.prefs.rude === false;
    return h('p.rep', null, h('b', { textContent: `${p.toLocaleString('en')} points` }), h('span', { textContent: n ? `${(n.at - p).toLocaleString('en')} to go for ${clean && n.kind === 'decal' ? 'a rude decal' : UNLOCK.nameOf(n, clean)}` : 'You have unlocked the lot' }));
  }
  _price(kind, id) { const at = UNLOCK.priceOf(kind, id); return at ? h('i.lock', { textContent: at.toLocaleString('en') }) : null; }
  _locked(name, at) { this.toast(`${name} opens at ${at.toLocaleString('en')} points. You have ${UNLOCK.getPoints().toLocaleString('en')}. Catch people, or stay hidden.`, 'info'); }
  unlocked(list) { const clean = this.prefs.rude === false; for (const u of list) if (!(clean && u.kind !== 'driver')) this.toast(`Unlocked: ${UNLOCK.nameOf(u, clean)}`, 'info'); if (this.screen === 'garage') this._garageFill?.(this._garageTab); }
  _pick(cars, about) {
    const clean = this.prefs.rude === false, kind = cars ? 'style' : 'driver', pick = h('div.pick' + (cars ? '.cars' : '.drivers'), { role: 'radiogroup', 'aria-label': cars ? 'Car' : 'Driver' }), names = cars ? this.styles.map(s => s.name) : this.driverNames, now = cars ? this.style : this.driver;
    const say = i => about.replaceChildren(h('b', { textContent: names[i] || names[0] }), h('span', { textContent: (cars ? this.styles[i]?.tag : this.driverTags[i]) || '' }));
    pick.append(...names.map((name, i) => cars && clean && i >= CAR_COUNT ? null : h('button' + (UNLOCK.priceOf(kind, i) ? '.locked' : ''), { role: 'radio', 'aria-checked': String(i === now), onclick: e => {
      const at = UNLOCK.priceOf(kind, i); if (at) { say(i); this._locked(name, at); return; }
      this[cars ? 'style' : 'driver'] = i; for (const b of pick.children) b.setAttribute('aria-checked', String(b === e.currentTarget)); say(i); this._emit(cars ? 'style' : 'driver', cars ? { style: i } : { driver: i });
    } }, cars ? side(i) : face(i), h('b', { textContent: name }), this._price(kind, i))).filter(Boolean));
    say(now); return h('div', null, this._rep(), pick);
  }

  // Decals. Full liveries dress the whole car in one tap. Otherwise pick a panel, then what goes on it: each panel holds a
  // base (stripes, a pattern or a badge) and one badge or number on top. The car itself is the preview.
  _decals() {
    const { DECALS: all, DECAL_CATS: cats, SLOTS: slots, DECAL_COLORS: colors, LIVERIES: looks = [], NUMBER_STYLES: styles = [], numberId, numberOf = () => null } = DECALS;
    const by = new Map(all.map(d => [d.id, d])), ok = d => this.prefs.rude !== false || !d.rude, LOOKS = '*';
    if (!slots.some(s => s.key === this.decalSlot)) this.decalSlot = slots[0].key;
    const shown = all.filter(d => !d.hidden && ok(d)), tabs = [...(looks.length ? [LOOKS] : []), ...cats.filter(c => shown.some(d => d.cat === c) || (c === 'Numbers' && styles.length)), ''];
    if (!tabs.includes(this.decalCat)) this.decalCat = tabs[0];
    const here = () => this.loadout[this.decalSlot] || null, tidy = v => clamp(num(v) | 0, 0, colors.length - 1);
    // which of the panel's two layers the colours apply to
    const layer = () => { const e = here(); return !e ? null : e.over && this.decalTop ? e.over : e; };
    const same = () => { const l = layer(); if (l && by.get(l.id)?.tint) this.decalColor = tidy(l.color); };
    this.decalTop = !!here()?.over; same();

    const slotRow = h('div.dslots', { role: 'radiogroup', 'aria-label': 'Panel' }), catRow = h('div.dcats', { role: 'radiogroup', 'aria-label': 'Kind of decal' });
    const grid = h('div.dgrid', { role: 'group', 'aria-label': 'Decals' }), layers = h('div.dlayers', { role: 'radiogroup', 'aria-label': 'What to recolour' }), name = h('b'), inks = h('div.dinks', { role: 'radiogroup', 'aria-label': 'Colour' }), foot = h('div.dfoot', null, layers, name, inks);
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const draw = (c, id, color) => { const g = c.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height); try { DECALS.drawDecal(g, id, by.get(id)?.tint ? color : 0, c.width); } catch { /* leave it blank */ } };
    // pictures are drawn as they scroll into view
    const paint = c => { c.__todo = false; if (c.__look) { const g = c.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height); try { DECALS.drawLivery(g, c.__look.loadout, c.width, c.height, '#1f5fd6'); } catch { /* leave it blank */ } } else draw(c, c.__id, this.decalColor); };
    let look = null; try { look = new IntersectionObserver(es => { for (const e of es) { e.target.__seen = e.isIntersecting; if (e.isIntersecting && e.target.__todo) paint(e.target); } }, { root: grid, rootMargin: '80px' }); } catch { /* draw at once */ }
    const queue = c => { c.__todo = true; if (look) look.observe(c); else paint(c); return c; };

    const change = why => { this._packed = DECALS.packDecals(this.loadout) || ''; sync(why); this._emit('decals', { decals: this._packed }); };
    const set = e => { this.loadout = { ...this.loadout, [this.decalSlot]: e }; };
    const put = id => {
      if (id == null) { set(null); this.decalTop = false; change(); return; }
      const e = here(), badge = by.get(id).kind === 'badge', isBadge = e && by.get(e.id)?.kind === 'badge', fresh = { id, color: this.decalColor };
      if (e?.over?.id === id) { set({ ...e, over: null }); this.decalTop = false; } // a second tap takes it off again
      else if (e?.id === id) { set(e.over ? { ...e.over, over: null } : null); this.decalTop = false; } else if (badge) { const base = e && !isBadge; set(base ? { ...e, over: fresh } : { ...fresh, over: null }); this.decalTop = !!base; } else { set({ ...fresh, over: isBadge ? { id: e.id, color: e.color } : e?.over || null }); this.decalTop = false; }
      change();
    };
    const sync = why => {
      const e = here(), l = layer(), d = l && by.get(l.id), on = new Set(e ? [e.id, e.over?.id] : []);
      for (const b of slotRow.children) { b.setAttribute('aria-checked', String(b.__k === this.decalSlot && this.decalCat !== LOOKS)); b.classList.toggle('used', !!this.loadout[b.__k]); }
      for (const b of grid.querySelectorAll('button')) if (b.__look) b.setAttribute('aria-pressed', String(b.__pack === this._packed)); else if (b.__id !== undefined) { b.setAttribute('aria-pressed', String(b.__id === null ? !e : on.has(b.__id))); }
      const whole = this.decalCat === LOOKS; foot.hidden = whole; if (whole) return;
      this._text(name, d ? d.name : 'Nothing here yet'); inks.hidden = !d?.tint;
      const two = e?.over ? [[e, false], [e.over, true]] : [];
      layers.replaceChildren(...two.map(([q, up]) => { const c = h('canvas', { width: 76, height: 76 }), n = by.get(q.id)?.name || 'decal'; draw(c, q.id, q.color); return h('button', { role: 'radio', 'aria-checked': String(up === !!this.decalTop), title: n, 'aria-label': `Recolour ${n}`, onclick: () => { this.decalTop = up; same(); sync('ink'); layers.children[+up]?.focus({ preventScroll: true }); } }, c); }));
      for (const b of inks.children) b.setAttribute('aria-checked', String(b.__i === this.decalColor));
      if (why === 'ink') for (const c of grid.querySelectorAll('canvas')) if (c.__id != null && by.get(c.__id)?.tint) { c.__todo = true; if (c.__seen || !look) paint(c); }
    };
    const tile = (text, icon, onclick, id) => { const b = h('button.act', { onclick }, svg('0 0 24 24', icon, 'line'), h('span', { textContent: text })); b.__id = id; return b; };
    const sticker = id => { const c = h('canvas', { width: Math.round(72 * dpr), height: Math.round(72 * dpr) }), n = by.get(id).name, lock = UNLOCK.priceOf('decal', id), b = h('button' + (lock ? '.locked' : ''), { title: n, 'aria-label': lock ? `${n}, locked` : n, onclick: () => { const at = UNLOCK.priceOf('decal', b.__id); if (at) this._locked(n, at); else put(b.__id); } }, c, this._price('decal', id)); b.__id = c.__id = id; queue(c); return b; };
    const surprise = () => {
      let l = {}; for (let i = 0; i < 12; i++) { l = DECALS.randomDecals((Math.random() * 2 ** 31) | 0) || {}; if ((this.prefs.rude !== false || !DECALS.isRude?.(l)) && !Object.values(l).some(e => e && (UNLOCK.priceOf('decal', e.id) || e.over && UNLOCK.priceOf('decal', e.over.id)))) break; l = {}; }
      this.loadout = l; this.decalTop = !!here()?.over; same(); change('ink');
    };
    const numbers = () => { // one racing number, in any style, worn everywhere the car shows a number
      const worn = Object.values(this.loadout).flatMap(e => [e?.over, e]).map(e => e && numberOf(e.id)).find(Boolean);
      if (worn) this.raceNumber = worn.n; if (!Number.isInteger(this.raceNumber)) this.raceNumber = 27;
      const tiles = styles.map((_, k) => sticker(numberId(k, this.raceNumber))), field = h('input', { id: 'race-number', type: 'text', inputMode: 'numeric', maxLength: 2, autocomplete: 'off', value: String(this.raceNumber), 'aria-label': 'Your number' });
      const go = (n, typed) => {
        this.raceNumber = n = ((n % 100) + 100) % 100; if (!typed) field.value = String(n);
        tiles.forEach((b, k) => { b.__id = b.firstChild.__id = numberId(k, n); b.title = by.get(b.__id).name; b.setAttribute('aria-label', b.title); paint(b.firstChild); });
        let hit = false; const swap = e => { const w = e && numberOf(e.id); if (!w) return e; hit ||= w.n !== n; return { ...e, id: numberId(w.style, n) }; };
        const next = {}; for (const k in this.loadout) { const e = swap(this.loadout[k]); next[k] = e ? { ...e, over: swap(e.over) || null } : null; }
        if (hit) { this.loadout = next; change(); } else sync();
      };
      field.addEventListener('input', () => { const v = field.value.replace(/\D/g, ''); if (v !== field.value) field.value = v; if (v) go(+v, true); });
      field.addEventListener('focus', () => field.select()); field.addEventListener('blur', () => { field.value = String(this.raceNumber); });
      field.addEventListener('keydown', e => { if (e.key === 'Enter') field.blur(); });
      const step = (d, label, path) => h('button.step', { 'aria-label': label, onclick: () => go(this.raceNumber + d) }, svg('0 0 24 24', path, 'line'));
      return [h('div.dnum', null, h('label', { htmlFor: 'race-number', textContent: 'Your number' }), step(-1, 'Lower number', '<path d="M6 12h12"/>'), field, step(1, 'Higher number', '<path d="M6 12h12M12 6v12"/>')), ...tiles];
    };
    const list = () => {
      look?.disconnect(); const whole = this.decalCat === LOOKS; grid.classList.toggle('looks', whole); grid.classList.toggle('nums', this.decalCat === 'Numbers' && !!styles.length);
      const extra = [tile('Surprise', '<path d="M5 5h14v14H5z"/><path d="M9 9h.01M15 9h.01M12 12h.01M9 15h.01M15 15h.01"/>', surprise), tile(whole ? 'Plain car' : 'Clear all', '<path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/>', () => { this.loadout = {}; this.decalTop = false; change(); })];
      if (whole) grid.replaceChildren(...extra, ...looks.filter(ok).map(l => {
        const c = h('canvas', { width: Math.round(176 * dpr), height: Math.round(128 * dpr) }), b = h('button', { onclick: () => { this.loadout = DECALS.unpackDecals(b.__pack); this.decalTop = !!here()?.over; same(); change(); } }, c, h('span', { textContent: l.name })); b.__look = c.__look = l; b.__pack = DECALS.packDecals(l.loadout); queue(c); return b;
      })); else grid.replaceChildren(...(this.decalCat === 'Numbers' && styles.length ? numbers() : []), tile('None', '<circle cx="12" cy="12" r="8"/><path d="m6.5 6.5 11 11"/>', () => put(null), null), ...(this.decalCat === 'Numbers' ? [] : extra), ...shown.filter(d => !this.decalCat || d.cat === this.decalCat).map(d => sticker(d.id)));
      grid.scrollTop = 0; sync();
    };
    const openCat = c => {
      this.decalCat = c; for (const b of catRow.children) { const on = b.__c === c; b.setAttribute('aria-checked', String(on)); if (on) b.scrollIntoView({ block: 'nearest', inline: 'center', behavior: this._reduce ? 'auto' : 'smooth' }); }
      list(); this._more(); this._emit('decalslot', { slot: c === LOOKS ? null : this.decalSlot });
    };
    slotRow.append(...slots.map(s => { const b = h('button', { role: 'radio', textContent: s.name, onclick: () => { this.decalSlot = s.key; this.decalTop = !!here()?.over; const tint = this.decalColor; same(); if (this.decalCat === LOOKS) openCat(tabs[1]); else { sync(tint !== this.decalColor && 'ink'); this._emit('decalslot', { slot: s.key }); } } }); b.__k = s.key; return b; }));
    catRow.append(...tabs.map(c => { const b = h('button', { role: 'radio', 'aria-checked': String(c === this.decalCat), textContent: c === LOOKS ? 'Full liveries' : c || 'All', onclick: () => openCat(c) }); b.__c = c; return b; }));
    inks.append(...colors.map((c, i) => { const b = h('button', { role: 'radio', title: c.name, 'aria-label': c.name, onclick: () => { this.decalColor = i; const e = here(); if (e) set(e.over && this.decalTop ? { ...e, over: { ...e.over, color: i } } : { ...e, color: i }); change('ink'); } }, h('i')); b.__i = i; b.firstChild.style.background = c.hex; return b; }));
    list();
    return h('div.decals', null, slotRow, catRow, grid, foot);
  }

  // ---- arrow keys and gamepad in menus ----
  _step(dx, dy) { // focus the nearest control in that direction
    const box = this.screen === 'game' ? null : this.stage; if (!box) return false;
    const list = [...box.querySelectorAll('button:not(:disabled),input,a[href]')].filter(e => e.offsetParent), at = document.activeElement;
    if (!list.length) return false;
    if (!list.includes(at)) { (box.querySelector('.go:not(:disabled),.body [aria-checked=true]') || list[0]).focus(); return true; }
    if (dx && at.type === 'range') { at.value = +at.value + dx * (+at.step || 1); at.dispatchEvent(new Event('input', { bubbles: true })); return true; }
    const box2 = el => (window.sideways ? window.sideways.rect(el) : el.getBoundingClientRect()), a = box2(at), ax = a.left + a.width / 2, ay = a.top + a.height / 2; let best = null, top = 1e9;
    for (const e of list) {
      if (e === at) continue;
      const r = box2(e);
      const along = dx ? (dx > 0 ? r.left - a.right : a.left - r.right) : dy > 0 ? r.top - a.bottom : a.top - r.bottom; if (along < -6) continue;
      const across = dx ? Math.max(0, r.top - ay, ay - r.bottom) : Math.max(0, r.left - ax, ax - r.right), off = dx ? Math.abs(r.top + r.height / 2 - ay) : Math.abs(r.left + r.width / 2 - ax);
      const cost = Math.max(0, along) + across * 3 + off * 0.2; if (cost < top) { top = cost; best = e; }
    }
    if (!best) return false;
    best.focus(); best.scrollIntoView({ block: 'nearest', inline: 'nearest' }); return true;
  }
  _padNav() {
    addEventListener('keydown', e => {
      const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.code];
      if (!d || e.ctrlKey || e.metaKey || e.altKey || this.screen === 'game' || !this.screen || e.target?.matches?.('input:not([type=range])') || (d[0] && e.target?.type === 'range')) return;
      if (this._step(...d)) e.preventDefault();
    });
    let was = {}, next = 0, on = false;
    const tick = () => {
      let g = null; try { g = [...(navigator.getGamepads?.() || [])].find(p => p?.connected && p.axes.length >= 2); } catch { /* blocked by the frame */ }
      if (!g) { on = false; return; }
      requestAnimationFrame(tick);
      const down = i => !!g.buttons[i]?.pressed, hit = i => { const n = down(i), h = n && !was[i]; was[i] = n; return h; };
      const a = hit(0), b = hit(1), start = hit(9), menu = this.screen && this.screen !== 'game' && !document.hidden, fresh = this.screen !== was.screen; was.screen = this.screen;
      if (!menu || fresh) return;
      const x = (down(15) ? 1 : 0) - (down(14) ? 1 : 0) || (Math.abs(g.axes[0]) > 0.6 ? Math.sign(g.axes[0]) : 0), y = (down(13) ? 1 : 0) - (down(12) ? 1 : 0) || (Math.abs(g.axes[1]) > 0.6 ? Math.sign(g.axes[1]) : 0), now = performance.now();
      if (!x && !y) next = 0; else if (now >= next) { next = now + (next ? 130 : 340); this.root.classList.add('is-pad'); if (Math.abs(g.axes[1]) > Math.abs(g.axes[0]) || !x) this._step(0, y); else this._step(x, 0); }
      if (a) { const f = document.activeElement; if (this.stage.contains(f)) f.click(); else this._step(0, 1); }
      if (this.screen === 'paused' && (b || start)) this._emit('resume'); else if (b && this.screen !== 'lobby') this.stage.querySelector('.back')?.click(); // leaving a lobby takes a deliberate press
    };
    const go = () => { if (!on) { on = true; requestAnimationFrame(tick); } };
    addEventListener('gamepadconnected', go); go();
  }
  _slider(label, id, value, min, max, step, put) {
    const el = h('input', { id, type: 'range', min, max, step }), paint = () => el.style.setProperty('--v', (el.value - min) / (max - min) * 100 + '%');
    el.value = num(value, 1); paint(); el.addEventListener('input', () => { paint(); put(Math.round(el.value * 100) / 100); });
    // on a page drawn sideways the browser takes a finger along the slider for a scroll, so follow it here
    const drag = e => {
      const w = window.sideways; if (!w?.on || e.pointerType === 'mouse' || !e.buttons) return;
      const r = w.rect(el), k = Math.min(1, Math.max(0, (w.x(e) - r.left - 14) / (r.width - 28))), was = el.value; el.value = min + k * (max - min);
      if (el.value !== was) el.dispatchEvent(new Event('input', { bubbles: true }));
    };
    el.addEventListener('pointermove', drag);
    return h('label.rule', { htmlFor: id }, h('span', { textContent: label }), el);
  }
  _credits() {
    const list = h('ul.credits'), note = h('p.hint', { textContent: 'Loading the list' });
    fetch(new URL('./sounds/manifest.json', import.meta.url)).then(r => (r.ok ? r.json() : Promise.reject())).then(m => {
      note.textContent = 'The cars, crashes and horns are real recordings, trimmed and looped for the game. Thank you to everyone who shared them.';
      list.replaceChildren(...(m.credits || []).map(c => {
        const link = /^https:\/\//.test(c.url || '');
        return h('li', null, link ? h('a', { href: c.url, target: '_blank', rel: 'noopener', textContent: str(c.title, 140) }) : h('b', { textContent: str(c.title, 140) }), h('span', { textContent: `${str(c.by, 80)}. ${str(c.licence, 40)}` }));
      })); this._more();
    }).catch(() => { note.textContent = 'The list didn’t load. Go back and try again.'; });
    return this._board('Credits', {}, ...MAPS.filter(m => m.credit).map(m => h('p.map-credit', null, `${m.name}: `, h('a', { href: m.link, target: '_blank', rel: 'noopener', textContent: m.credit }))), h('h3', { textContent: 'Sounds' }), note, list);
  }
  _settings() {
    const p = this.prefs, put = k => v => { p[k] = v; this._emit('settings', { ...p }); };
    const row = (label, key, opts) => h('div.rule.stackable', null, h('span', { textContent: label }), this._segment(label, opts, p[key], put(key)));
    return this._board('Settings', {},
      this._slider('Volume', 'volume', p.volume, 0, 1, 0.05, put('volume')),
      row('Graphics', 'quality', [['low', 'Fast'], ['med', 'Balanced'], ['high', 'Best']]),
      h('p.hint', { textContent: 'If driving feels choppy, choose Fast.' }),
      row('Touch steering', 'touchSteer', [['stick', 'Thumb stick'], ['buttons', 'Left and right']]),
      row('Camera', 'camera', [['chase', 'Close'], ['far', 'Far'], ['cockpit', 'Driver'], ['hood', 'Bonnet'], ['bumper', 'Bumper']]),
      this._slider('Camera control speed', 'look-speed', p.lookSpeed ?? 1, 0.3, 2.5, 0.1, put('lookSpeed')),
      this._switch('Camera returns behind the car by itself', !!p.lookReturn, put('lookReturn')),
      this._switch('Flip camera up and down', !!p.invertLook, put('invertLook')),
      this._slider('Automatic camera movement', 'cam-move', p.camMove ?? 0.5, 0, 1, 0.1, put('camMove')),
      this._slider('Camera shake', 'cam-shake', p.camShake ?? 1, 0, 1.5, 0.1, put('camShake')),
      row('Pedestrian hits', 'gore', [['red', 'Red splash'], ['off', 'Off']]),
      this._switch('Rude humour', p.rude !== false, put('rude')), h('p.hint', { textContent: 'Off cleans up chat, drivers, stickers and joke cars, yours and other people’s.' }),
      matchMedia('(pointer: coarse)').matches && this._slider('Touch button strength', 'pad-fade', p.padFade ?? 0.6, 0.2, 1, 0.05, put('padFade')),
      matchMedia('(pointer: coarse)').matches && this._switch('Full screen on the first tap', p.autoFull !== false, put('autoFull')),
      this._switch('Show quick chat', p.chat !== false, put('chat')),
      this._switch('Flip front and back tilt', !!p.invertPitch, put('invertPitch')),
      h('button.link', { textContent: 'Credits', onclick: () => this._open('credits') }));
  }
  _help() {
    const dev = this.root.classList.contains('is-touch') ? 'touch' : this.root.classList.contains('is-pad') ? 'pad' : 'keys';
    const sets = {
      touch: [['Steer', 'Left thumb, anywhere on the left side'], ['Drift', 'Rest a thumb between Gas and Drift to hold both'], ['Wheelie', 'At speed, hold Gas and Brake together'], ['Tilt in the air', 'The same thumb: push for front tilt, pull for back tilt'], ['Turn the camera', 'Drag anywhere on the right. Tap twice to put it back'], ['Look behind', 'Hold the down arrow button'], ['Camera, lights, flip upright', 'Under the three dots by the map'], ['Quick chat', 'The speech bubble under the camera button'], ['Repair', 'Tap the little car. It needs 18 s between repairs']],
      keys: [['Drive', 'W A S D or arrow keys'], ['Boost', 'Shift'], ['Drift', 'Space'], ['Wheelie', 'At speed, hold W and S together'], ['Front and back tilt', 'W and S in the air'], ['Turn and roll', 'A and D, Q and E in the air'], ['Repair', 'F, every 18 s'], ['Flip upright', 'R'], ['Horn', 'H'], ['Headlights', 'L'], ['Change camera', 'C'], ['Turn the camera', 'Mouse. Click the game first to hide the pointer'], ['Camera back behind the car', 'V or middle click'], ['Look behind', 'Hold right click or B'], ['Quick chat', 'T, then 1 to 8. T again for the next page'], ['Full screen', 'Alt and Enter']],
      pad: [['Gas and brake', 'Right and left trigger'], ['Boost', 'A or Cross'], ['Drift', 'X or Square'], ['Wheelie', 'At speed, hold both triggers'], ['Tilt in the air', 'Left stick, bumpers to roll'], ['Repair', 'Y or Triangle, every 18 s'], ['Flip upright', 'B or Circle'], ['Horn', 'Press the left stick'], ['Headlights', 'D-pad up'], ['Change camera', 'Press the right stick'], ['Turn the camera', 'Right stick. D-pad left or right puts it back'], ['Look behind', 'Hold D-pad down']],
    };
    const table = h('dl.keys'), fill = k => table.replaceChildren(...sets[k].map(([a, b]) => h('div', null, h('dt', { textContent: a }), h('dd', { textContent: b })))); fill(dev);
    return this._board('How to play', { wide: true }, h('div.cols', null,
      h('div.rulesay', null,
        h('p', null, h('b.blue', { textContent: 'Blue cars hide.' }), ' You get a head start. Park somewhere sneaky, lights off, and stay out of sight until time runs out.'),
        h('p', null, h('b.red', { textContent: 'Red cars seek.' }), ' Touch a blue car with yours to catch it. Listen for engines and horns.'),
        h('p', { textContent: 'When a hider honks, every seeker gets a blue horn on the mini map at that spot. By default all hiders honk every 40 s, so don’t stay put. The countdown under the clock shows when.' }),
        h('p', { textContent: 'Hard hits bend your car and make it slower. Repair it when you can, then get moving again.' }),
        h('p', { textContent: 'Hit a barrier or kerb at speed with the nose up, in a wheelie, or while sliding, and it launches you. Hit it flat and it just hurts.' }),
        h('p', { textContent: 'Flip or roll in the air and land it on your wheels for a small boost.' }),
        h('p', { textContent: 'Most buildings break if you hit them fast enough. Drive in to hide, or bring a small one down.' }),
        h('p', { textContent: 'The city doesn’t stop for you. Buses run their routes, the drawbridge lifts on a timer and the wrecking ball always wins.' }),
        h('p', { textContent: 'Fernandina Beach plays by the same rules in a small Florida harbour town. The docks end in water, so mind the edge.' }),
        h('p', { textContent: 'The highway is one long loop, all one way, and hiders get ten seconds. The strip beside the map shows the whole lap with you in the middle. Horns sound every 20 s there.' }),
        h('p', { textContent: 'On the speedway nobody hides and red leaves the garage at once. One touch from red or too much damage and a blue car explodes, then comes back red. Red cars that wreck restart from the garage. Landing a flip is the only repair: 25% each. Horns sound every 20 s there too.' }),
        h('p', { textContent: `Play to earn points: ${UNLOCK.REWARD.catch} for a catch, ${UNLOCK.REWARD.survive} for staying uncaught, ${UNLOCK.REWARD.win} for a win and ${UNLOCK.REWARD.round} for finishing a round. They open joke cars, drivers and decals in the garage.` }),
        h('p', { textContent: 'Choose your car, your driver and your livery in the garage. Every panel takes a stripe or pattern with a badge or number on top.' }),
        h('p', { textContent: 'Wedged in somewhere? Pause and choose “Unstuck my car”.' })),
      h('div', null, this._segment('Controls for', [['touch', 'Touch'], ['keys', 'Keyboard'], ['pad', 'Gamepad']], dev, fill), table)));
  }

  // ---------- full screen ----------
  get _isFull() { return !!(document.fullscreenElement || document.webkitFullscreenElement); }
  _fullBtn(icon) {
    const b = h(icon ? 'button.icon.full' : 'button.full', { onclick: () => { b.blur(); this.toggleFull(); } });
    this._labelFull(b, icon); (this._fulls ||= new Set()).add([b, icon]);
    return b;
  }
  _labelFull(b, icon) {
    const text = this._isFull ? 'Exit full screen' : 'Full screen';
    b.setAttribute('aria-label', text);
    if (icon) b.replaceChildren(ICON.full(this._isFull)); else b.textContent = text;
  }
  get _isApp() { return !!navigator.standalone || matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches; }
  get _isIPhone() { return /iP(hone|od)/.test(navigator.userAgent); }
  /** Phones: the first tap also fills the screen, where the browser can. Whoever leaves full screen is left alone until the next visit. */
  _autoFull(e) {
    const el = document.documentElement;
    if (this._fullDone || this.prefs.autoFull === false || this._isFull || this._isApp || !matchMedia('(pointer: coarse)').matches || Math.min(innerWidth, innerHeight) > 620) return;
    if (!(el.requestFullscreen || el.webkitRequestFullscreen) || e.target?.closest?.('.full, input, label') || document.activeElement?.matches?.('input:not([type=range])')) return;
    this.toggleFull(true);
  }
  /** iPhone: no browser there may fill the screen, but a game on the Home Screen does. */
  _phoneSteps() {
    this.tipEl?.remove(); const close = () => { this.tipEl?.remove(); this.tipEl = null; save('hs-tip', { seen: 1 }); };
    this.tipEl = h('div.fulltip', { role: 'dialog', 'aria-label': 'Play full screen' }, h('div', null, h('h2', { textContent: 'Play full screen' }),
      h('p', { textContent: 'iPhones only allow this from the Home Screen. It takes ten seconds, once.' }),
      h('ol', null, h('li', { textContent: 'Tap Share. If you can’t see it, tap ••• first.' }), h('li', { textContent: 'Choose Add to Home Screen, then Add.' }), h('li', { textContent: 'Open Drive & Seek from its new icon.' })),
      h('p.hint', { textContent: 'Joining a friend? Type their code under Find a lobby.' }), this._btn('Got it', close)));
    this.root.append(this.tipEl);
  }
  /** Call from a click or key press. auto = nobody asked, so fail quietly. */
  async toggleFull(auto = false) {
    const d = document, el = d.documentElement;
    try {
      if (this._isFull) { await (d.exitFullscreen || d.webkitExitFullscreen).call(d); return; }
      if (this._isApp) return this.toast('Already full screen.');
      const enter = el.requestFullscreen || el.webkitRequestFullscreen;
      if (!enter) throw 0;
      await enter.call(el, { navigationUI: 'hide' });
      navigator.keyboard?.lock?.(['Escape']).catch(() => {});          // Esc pauses; hold it to leave full screen
      screen.orientation?.lock?.('landscape').catch(() => {});         // phones turn sideways where the browser lets us
    } catch {
      if (auto) { this._fullDone = (this._fullMiss = (this._fullMiss || 0) + 1) > 2; return; }
      if (this._isIPhone && self === top) return this._phoneSteps();
      this.toast(this._isIPhone ? 'iPhones can’t do this inside another app. Open the website in Safari for the steps.' : 'This browser won’t go full screen. Open the link in Chrome, Firefox or Samsung Internet.', 'warn');
    }
  }
  _watchFull() {
    let was = false; addEventListener('click', e => this._autoFull(e));
    if (this._isIPhone && self === top && !this._isApp && !load('hs-tip', {}).seen) { const wait = setInterval(() => { if (this.screen === 'home') { clearInterval(wait); this._phoneSteps(); } }, 1200); }
    const sync = () => { if (was && !this._isFull) this._fullDone = true; was = this._isFull; for (const e of [...this._fulls || []]) { if (!e[0].isConnected && this._fulls.size > 12) this._fulls.delete(e); else this._labelFull(...e); } if (!this._isFull) { try { navigator.keyboard?.unlock?.(); screen.orientation?.unlock?.(); } catch { /* nothing held */ } } };
    for (const t of ['fullscreenchange', 'webkitfullscreenchange']) document.addEventListener(t, sync);
    addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.altKey) { e.preventDefault(); this.toggleFull(); } }, true);
  }

  // a post that asks once more before it acts
  _sure(text, ask, act) {
    let armed = 0; const b = this._post(text, () => {
      const label = b.querySelector('b'); if (performance.now() < armed) { armed = 0; return act(); }
      armed = performance.now() + 3500; label.textContent = ask; clearTimeout(b._t); b._t = setTimeout(() => { armed = 0; label.textContent = text; }, 3500);
    }); return b;
  }
  _paused() {
    const host = !!this.lobby?.isHost, solo = !!this.lobby?.solo;
    return h('section', null, h('h2', { textContent: 'Paused' }), h('p.hint', { textContent: this.lobby && !this.lobby.solo ? 'The round carries on without you.' : 'Take your time.' }),
      h('nav.posts', { 'aria-label': 'Paused' }, this._post('Keep driving', () => this._emit('resume'), null, '.go'), this.unstuckBtn = this._post('Unstuck my car', () => this._emit('unstuck'), ' '),
        (host || solo) && this._sure('Restart game', solo ? 'Tap again to restart' : 'Restart for everyone?', () => this._emit('restart')), host && !solo && this._sure('End game', 'Everyone back to the lobby?', () => this._emit('endgame')), this._post('Leave game', () => this._emit('leave'))),
      h('nav.links', { 'aria-label': 'More' }, h('button', { textContent: 'Settings', onclick: () => this._open('settings') }), h('button', { textContent: 'How to play', onclick: () => this._open('help') }), this._fullBtn()));
  }

  // rows: [{name, team, score, isMe, isBot, alive, catches?}]   winner: 'blue'|'red' (or 'hiders'|'seekers'), null for a draw
  results(rows, winner, isHost) { this._res = { rows: rows || [], winner, isHost }; this.show('results'); }
  _results(data) {
    if (data?.rows) this._res = data;
    const { rows = [], winner, isHost } = this._res || {}, team = /^(blue|hid)/.test(winner) ? 'blue' : /^(red|seek)/.test(winner) ? 'red' : '';
    const sorted = [...rows].sort((a, b) => num(b.score) - num(a.score));
    const el = this._board(team === 'blue' ? 'Hiders win' : team === 'red' ? 'Seekers win' : 'Round over', { back: false, foot: [
      !isHost && h('p.hint', { textContent: 'The host starts the next round.' }), this._btn('Leave', () => this._emit('leave')), isHost && !this.lobby?.solo && this._btn('Back to lobby', () => this._emit('endgame')), isHost && this._btn('Play again', () => this._emit('rematch'), '.go.big')] },
    h('ol.scores', null, ...sorted.slice(0, 24).map((r, i) => h('li' + (r.isMe ? '.me' : ''), null, h('i', { textContent: i + 1 }), h('em.' + (r.team === 'red' ? 'red' : r.team === 'blue' ? 'blue' : 'grey')),
      h('b', { textContent: str(r.name, 16) || 'Driver' }), h('span', { textContent: r.note ? str(r.note, 28) : r.catches ? `Caught ${num(r.catches)}` : r.respawns ? 'Blown up' : r.team === 'blue' && r.alive !== false ? 'Never caught' : '' }), h('strong', { textContent: Math.round(num(r.score)).toLocaleString('en') })))));
    if (team) el.firstChild.classList.add('won-' + team);
    return el;
  }

  // ---- quick chat ----
  /** Opens the panel; asked again while open, it turns the page, and closes after the last one. */
  openChat(on) {
    const box = this.el.chat; clearTimeout(this._chatT);
    if (on === undefined) { if (box.hidden) { on = true; this._chatTab = 0; } else { this._chatTab++; on = this._chatTab < CHAT_TABS.length; } }
    box.hidden = !on; if (!on) return;
    const clean = this.prefs.rude === false, t = this._chatTab ||= 0;
    box.replaceChildren(h('div.ctabs', null, ...CHAT_TABS.map((n, i) => h('button' + (i === t ? '.on' : ''), { textContent: n, onclick: ev => { ev.currentTarget.blur(); this._chatTab = i; this.openChat(true); } })), h('button.cx', { 'aria-label': 'Close', textContent: '\u00d7', onclick: ev => { ev.currentTarget.blur(); this.openChat(false); } })),
      h('div.clines', null, ...CHAT.slice(t * PER_TAB, (t + 1) * PER_TAB).map((_, i) => h('button', { onclick: ev => { ev.currentTarget.blur(); this._sendChat(t * PER_TAB + i); } }, h('i', { textContent: i + 1 }), h('span', { textContent: chatText(t * PER_TAB + i, clean) })))));
    this._chatT = setTimeout(() => this.openChat(false), 9000);
  }
  _sendChat(i) { this.openChat(false); this._emit('chat', { i }); }
  /** A line somebody said. */
  chatLine(name, team, i) {
    if (this.prefs.chat === false) return; const text = chatText(i, this.prefs.rude === false); if (!text) return;
    const li = h('li.' + (team === 'red' ? 'red' : team === 'blue' ? 'blue' : 'grey'), null, h('b', { textContent: str(name, 16) || 'Driver' }), h('span', { textContent: text }));
    const log = this.el.chatlog; log.append(li); while (log.children.length > 3) log.firstChild.remove(); setTimeout(() => li.remove(), 6000);
  }

  // ---- HUD ----
  _buildHUD() {
    const e = this.el = {};
    const ring = svg('0 0 64 64', '<circle class="track" cx="32" cy="32" r="29"/><circle class="fill" cx="32" cy="32" r="29" pathLength="100"/>', 'ring');
    e.ring = ring.lastElementChild;
    const hud = h('div.hud', null,
      h('div.gantry', null, e.team = h('div.team'), h('div.clock', null, e.caption = h('span'), e.time = h('b')), h('div.left', { title: 'Hiders left' }, e.left = h('b'), e.leftOf = h('span'))), e.horn = h('div.hornclock', { hidden: true }, e.hornCap = h('span'), e.hornIn = h('b')),
      h('div.map', null, e.map = h('canvas', { width: 10, height: 10 }), e.strip = h('canvas.strip', { width: 10, height: 10, hidden: true }), e.area = h('p')),
      e.chatlog = h('ul.chatlog', { 'aria-live': 'polite' }), e.chat = h('div.chatbox', { hidden: true }),
      h('div.top-right', null, this._fullBtn(true), h('button.icon', { 'aria-label': 'Pause', onclick: ev => { ev.currentTarget.blur(); this._emit('pause'); } }, ICON.pause())),
      e.feed = h('ul.feed', { 'aria-live': 'polite' }),
      e.air = h('div.air', { hidden: true }, e.airT = h('b'), h('span', { textContent: 'in the air' })),
      e.cluster = h('div.dash', null,
        e.repair = h('button.repair', { 'data-act': 'repair', 'aria-label': 'Repair' }, ring, ICON.top(), e.repairT = h('b')),
        h('div.speed', null, h('div.num', null, e.kmh = h('b'), h('span', null, h('small', { textContent: 'mph' }), e.gear = h('i'))),
          h('div.boost', { role: 'meter', 'aria-label': 'Boost' }, e.boost = h('i')), e.repairHint = h('p'))),
      e.trick = h('p.trick', { hidden: true, role: 'status' }),
      e.hold = h('div.hold', { hidden: true, role: 'timer' }, e.holdN = h('b'), h('span', { textContent: 'They’re getting away' })),
      e.offer = h('button.offer', { hidden: true, onclick: ev => { ev.currentTarget.blur(); this._emit('unstuck'); } }, h('b', { textContent: 'Stuck?' }), e.offerT = h('span')),
      e.watch = h('div.watch', { hidden: true }, h('button.icon', { 'aria-label': 'Watch the previous car', onclick: () => this._emit('spectate', { dir: -1 }) }, svg('0 0 24 24', '<path d="M15 4 7 12l8 8"/>', 'line')), h('p', null, h('span', { textContent: 'Watching' }), e.watchName = h('b')), h('button.icon', { 'aria-label': 'Watch the next car', onclick: () => this._emit('spectate', { dir: 1 }) }, svg('0 0 24 24', '<path d="m9 4 8 8-8 8"/>', 'line'))),
      e.blind = h('div.blind', { hidden: true }, h('div', null, e.blindN = h('b'), h('h2', { textContent: 'Hiders are getting away' }), h('p', { textContent: 'You’re a seeker. Your screen clears when they’ve had their head start.' }))),
      e.rotate = h('div.rotate', { hidden: true }, h('p', { textContent: 'Turn your phone sideways for a wider view.' }), h('button', { textContent: 'Got it', onclick: () => { e.rotate.hidden = true; this._rotated = true; save('hs-rot', { seen: 1 }); } })));
    this._rotated = !!load('hs-rot', {}).seen;
    this._map = { at: 0, ctx: e.map.getContext('2d'), size: 0 };
    try { new ResizeObserver(([r]) => { this._map.size = r.contentRect.width; }).observe(e.map); } catch { this._map.size = 120; }
    return hud;
  }
  // every write goes through these, and only happens when the value changed
  _set(el, k, v, write) { let c = this._cache.get(el); if (!c) this._cache.set(el, c = {}); if (c[k] === v) return false; c[k] = v; write(v); return true; }
  _text(el, v) { if (el.__t !== v) { el.__t = v; el.textContent = v; } }
  _hide(el, b) { this._set(el, 'hidden', b, v => { el.hidden = v; }); }
  _data(el, k, v) { this._set(el, 'd' + k, v, () => { el.dataset[k] = v; }); }

  updateHUD(d) {
    if (!d || this.screen !== 'game' && this.screen !== 'paused') return;
    { const e = this.el, n = d.honkIn == null ? null : Math.ceil(d.honkIn), key = d.honking ? 'now' : n;
      if (key !== this._hornKey) { this._hornKey = key; e.horn.hidden = key == null; e.horn.classList.toggle('now', !!d.honking); e.horn.classList.toggle('soon', !d.honking && n <= 5); e.hornCap.textContent = d.honking ? 'Honk!' : 'Honk in'; e.hornIn.textContent = d.honking ? '' : n; } }
    const e = this.el, hud = this.hudEl, t = num(d.timeLeft), team = d.team === 'red' ? 'red' : d.team === 'blue' ? 'blue' : 'grey', spec = d.spectating != null && d.spectating !== false;
    this._data(hud, 'team', spec ? 'grey' : team);
    const race = d.map === 'speedway' || !!d.mortal || mapOf(this.rulesNow) === 'speedway';
    this._text(e.team, spec ? (race ? 'Watching' : 'You’re out') : team === 'red' ? (race ? 'Hunt' : 'You seek') : team === 'blue' ? (race ? 'Survive' : 'You hide') : 'Watching');
    this._text(e.offerT, this.root.classList.contains('is-touch') ? 'Tap to get out' : 'Press U to get out');
    this._text(e.caption, d.phase === 'hide' ? 'Head start' : d.phase === 'seek' ? 'Time left' : d.phase === 'over' ? 'Next round in' : 'Get ready');
    this._text(e.time, d.phase === 'hide' ? String(Math.max(0, Math.ceil(t))) : mmss(t));
    this._data(hud, 'rush', d.phase === 'seek' && t <= 30 || d.phase === 'hide' && t <= 5 ? '1' : '0');
    this._text(e.left, String(num(d.hidersLeft))); this._text(e.leftOf, race ? 'still running' : `of ${num(d.hidersTotal)} hiding`);
    const heard = (d.minimap?.blips || []).filter(b => b?.kind === 'ping' && num(b.age) < 0.45).length; // the area name gives way while horns are fresh
    const close = !d.minimap?.lap || !heard ? null : d.minimap.blips.filter(b => b?.kind === 'ping' && num(b.age) < 0.45 && Number.isFinite(b.ahead)).sort((a, b) => Math.abs(a.ahead) - Math.abs(b.ahead))[0];
    const miles = close && Math.abs(close.ahead) / 1609.34;
    this._text(e.area, close ? `Horn ${miles < 0.1 ? 'right' : miles.toFixed(1) + ' mi'} ${close.ahead >= 0 ? 'ahead' : 'behind'}` : heard ? `${heard === 1 ? 'Horn' : heard + ' horns'} heard` : str(d.area, 28)); this._data(e.area, 'heard', heard ? '1' : '0');

    this._text(e.kmh, String(Math.round(Math.abs(num(d.speedKmh)) * 0.621371)));
    const g = d.gear; this._text(e.gear, g === -1 || g === 'R' ? 'R' : g === 0 || g == null ? 'N' : String(g).slice(0, 2));
    this._set(e.boost, 'p', Math.round(clamp(num(d.boost), 0, 1) * 100), v => { e.boost.style.transform = `scaleX(${v / 100})`; });

    const dmg = clamp(num(d.damage), 0, 1), cool = num(d.repairCooldown), rep = num(d.repairing), sealed = !!d.noRepair, hull = Math.max(0, Math.round((1 - dmg) * 100));
    this._set(e.repair, 'sealed', sealed, v => { e.repair.disabled = v; if (v) e.repair.removeAttribute('data-act'); else e.repair.dataset.act = 'repair'; e.repair.setAttribute('aria-label', v ? 'Car condition' : 'Repair'); });
    this._data(e.repair, 'hull', !sealed ? 'none' : dmg >= 0.7 ? 'last' : dmg >= 0.4 ? 'worn' : 'good');
    this._data(e.repair, 'broken', String(dmg < 0.06 ? 0 : clamp(Math.ceil(dmg * 5), 1, 5)));
    this._data(e.repair, 'state', sealed ? 'sealed' : rep > 0 ? 'busy' : cool > 0 ? 'cool' : dmg > 0.03 ? 'ready' : 'fine');
    this._set(e.ring, 'p', Math.round(sealed ? hull : rep > 0 ? rep * 100 : cool > 0 ? clamp(1 - cool / 18, 0, 1) * 100 : 100), v => { e.ring.style.strokeDashoffset = 100 - v; });
    this._text(e.repairT, sealed ? hull + '%' : rep > 0 ? '' : cool > 0 ? String(Math.ceil(cool)) : '');
    this._text(e.repairHint, sealed ? (dmg >= 0.7 && d.mortal !== false ? 'About to blow. Go easy' : '') : rep > 0 ? 'Repairing' : cool <= 0 && dmg > 0.3 ? (this.root.classList.contains('is-touch') ? 'Tap the car to repair' : this.root.classList.contains('is-pad') ? 'Press Y to repair' : 'Press F to repair') : '');

    // air time: counts while flying, then the landing score stays a moment
    const at = num(d.airTime), now = performance.now(), st = this._airS || (this._airS = { best: 0, until: 0 });
    if (at > 0.7) { st.best = at; st.until = now + 1300; }
    this._hide(e.air, now > st.until || spec);
    if (now <= st.until) { this._text(e.airT, st.best.toFixed(1) + ' s'); this._data(e.air, 'landed', at > 0.7 ? '0' : '1'); }

    this._feed(Array.isArray(d.feed) ? d.feed : []);
    const held = d.phase === 'hide' && team === 'red' && !d.blindfold && !spec; // held on the start line, but free to watch
    this._hide(e.hold, !held); if (held) this._text(e.holdN, `Go in ${Math.max(0, Math.ceil(t))}`);
    this._hide(e.blind, !d.blindfold); this._set(this.root, 'blind', !!d.blindfold, v => this.root.classList.toggle('is-blind', v));
    if (d.blindfold) this._text(e.blindN, String(Math.max(0, Math.ceil(t))));
    this._hide(e.watch, !spec); this._set(this.root, 'spec', spec, v => this.root.classList.toggle('is-spectating', v));
    if (spec) this._text(e.watchName, str(d.spectating, 16) || 'the city');
    if (!this._rotated && !d.blindfold && !held && now - (this._rotAt || 0) > 300) {
      this._rotAt = now; this._hide(e.rotate, !(this.root.classList.contains('is-touch') && !window.sideways?.on && innerHeight > innerWidth && e.air.hidden));
    } else if (d.blindfold || held) this._hide(e.rotate, true);
    if (d.minimap && !d.blindfold && now - this._map.at > 48) { this._map.at = now; this._drawMap(d.minimap, team); }
  }
  // entries: 'text' | {text, team?} | {by, victim} (names, or objects with a name)
  _feed(list) {
    const last = list.slice(-3), label = v => str(typeof v === 'object' && v ? v.name : v, 16);
    const line = f => (typeof f === 'string' ? str(f, 60) : f?.text ? str(f.text, 60) : f?.by || f?.victim ? `${label(f.by) || 'Someone'} caught ${label(f.victim) || 'a hider'}` : '');
    const sig = list.length + '|' + last.map(line).join('|');
    if (this._feedSig === sig) return;
    const had = this._feedKeys || new Set(), keys = new Set(), out = [];
    last.forEach((f, i) => {
      const text = line(f); if (!text) return;
      const k = f?.id ?? f?.t ?? `${list.length - last.length + i}:${text}`; keys.add(k);
      const old = had.has(k) && [...this.el.feed.children].find(c => c.__k === k);
      const li = old || h('li', { textContent: text }); li.__k = k; if (f?.team === 'red' || f?.by) li.classList.add('red'); else if (f?.team === 'blue') li.classList.add('blue');
      out.push(li);
    });
    this._feedSig = sig; this._feedKeys = keys; this.el.feed.replaceChildren(...out);
  }
  _drawMap(m, team) {
    const M = this._map, c = this.el.map, g = M.ctx, dpr = Math.min(devicePixelRatio || 1, 2), px = Math.round(M.size * dpr);
    if (!px || !g || !m.canvas || !m.me) return;
    if (c.width !== px) { c.width = px; c.height = px; }
    const half = num(m.half, 200) || 200, span = clamp(num(m.span, 78), 30, 2000), s = px / 2 / span, x0 = num(m.me.x), z0 = num(m.me.z), yaw = num(m.me.yaw); // span: metres from centre to edge
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.fillStyle = '#16202b'; g.fillRect(0, 0, px, px);
    g.translate(px / 2, px * 0.6); g.rotate(yaw); g.scale(s, s);
    try { g.drawImage(m.canvas, -half - x0, -half - z0, half * 2, half * 2); } catch { /* zero-size canvas while loading */ }
    const cos = Math.cos(yaw), sin = Math.sin(yaw), u = dpr * (M.size > 130 ? 1.15 : 1), lim = px / 2 - 9 * u;
    g.lineJoin = 'round';
    let pings = null;
    for (const b of m.blips || []) {
      if (!b || !Number.isFinite(b.x) || !Number.isFinite(b.z)) continue;
      if (b.kind === 'ping') { (pings ||= []).push(b); continue; }
      const dx = (b.x - x0) * s, dz = (b.z - z0) * s; let x = px / 2 + dx * cos - dz * sin, y = px * 0.6 + dx * sin + dz * cos;
      const far = Math.abs(x - px / 2) > lim || Math.abs(y - px / 2) > lim; x = clamp(x, px / 2 - lim, px / 2 + lim); y = clamp(y, px / 2 - lim, px / 2 + lim);
      g.setTransform(1, 0, 0, 1, x, y); g.fillStyle = b.team === 'red' ? '#ff3b40' : b.team === 'blue' ? '#4d8dff' : '#c3ccd4'; g.strokeStyle = '#fff'; g.lineWidth = 1.5 * u;
      if (b.kind === 'honk') { // a horn heard, not a car seen
        const k = (performance.now() % 1200) / 1200; g.beginPath(); g.arc(0, 0, 4 * u, 0, 7); g.fill(); g.strokeStyle = g.fillStyle; g.globalAlpha = 1 - k; g.beginPath(); g.arc(0, 0, (4 + k * 12) * u, 0, 7); g.stroke(); g.globalAlpha = 1;
      } else if (far || b.yaw == null) { g.beginPath(); g.arc(0, 0, 3.6 * u, 0, 7); g.fill(); g.stroke(); } else { g.rotate(yaw - num(b.yaw)); arrow(g, 5.2 * u); }
    }
    g.setTransform(1, 0, 0, 1, px / 2, px * 0.6); g.fillStyle = team === 'red' ? '#e5262b' : team === 'blue' ? '#1f6bff' : '#8b9096'; g.strokeStyle = '#fff'; g.lineWidth = 2 * u; arrow(g, 7.5 * u);
    // horns heard: the place a hider honked, drawn last and hard to miss. Freshest on top.
    if (pings) for (const b of pings.sort((p, q) => num(q.age) - num(p.age))) {
      const age = clamp(num(b.age), 0, 1), dx = (b.x - x0) * s, dz = (b.z - z0) * s, tx = px / 2 + dx * cos - dz * sin, ty = px * 0.6 + dx * sin + dz * cos, edge = px / 2 - 21 * u;
      const x = clamp(tx, px / 2 - edge, px / 2 + edge), y = clamp(ty, px / 2 - edge, px / 2 + edge), off = Math.hypot(tx - x, ty - y) > 3 * u, r = 8 * u;
      g.setTransform(1, 0, 0, 1, x, y); g.globalAlpha = age < 0.5 ? 1 : Math.max(0.12, 1 - (age - 0.5) * 1.75);
      const solid = g.globalAlpha;
      for (const lag of this._reduce ? [0] : [0, 0.5]) {
        const k = this._reduce ? 0.35 : (performance.now() / 1000 + lag) % 1, w = r + k * 20 * u;
        g.globalAlpha = solid * (1 - k); g.lineWidth = 5 * u; g.strokeStyle = '#1f6bff'; g.beginPath(); g.arc(0, 0, w, 0, 7); g.stroke(); g.lineWidth = 2 * u; g.strokeStyle = '#fff'; g.beginPath(); g.arc(0, 0, w, 0, 7); g.stroke();
      }
      g.globalAlpha = solid; g.fillStyle = '#1f6bff'; g.strokeStyle = '#fff'; g.lineWidth = 2 * u; g.beginPath(); g.arc(0, 0, r, 0, 7); g.fill(); g.stroke();
      if (off) { g.save(); g.rotate(Math.atan2(ty - y, tx - x) + Math.PI / 2); g.fillStyle = '#fff'; g.beginPath(); g.strokeStyle = '#1f6bff'; g.lineWidth = 1.5 * u; g.moveTo(0, -r * 2.35); g.lineTo(r * 0.95, -r * 1.25); g.lineTo(-r * 0.95, -r * 1.25); g.closePath(); g.fill(); g.stroke(); g.restore(); }
      g.scale(r / 12, r / 12); g.fillStyle = '#fff'; g.beginPath(); g.moveTo(-7, -2.5); g.lineTo(-3.5, -2.5); g.lineTo(2, -6.5); g.lineTo(2, 6.5); g.lineTo(-3.5, 2.5); g.lineTo(-7, 2.5); g.fill();
      g.lineWidth = 1.8; g.lineCap = 'round'; g.beginPath(); g.arc(1.5, 0, 4.2, -0.8, 0.8); g.stroke(); g.lineCap = 'butt';
    }
    g.globalAlpha = 1;
    this._drawStrip(m, team, u);
  }
  // The whole loop as one upright line: you in the middle, the road ahead above you.
  _drawStrip(m, team, u) {
    const c = this.el.strip, len = num(m.lap?.len), on = len > 0; this._hide(c, !on); this._set(this.root, 'strip', on, v => this.root.classList.toggle('has-strip', v)); if (!on) return;
    const g = c.getContext('2d'), dpr = Math.min(devicePixelRatio || 1, 2), w = Math.round(26 * dpr), H = Math.round(this._map.size * dpr); if (!g || !H) return;
    if (c.width !== w || c.height !== H) { c.width = w; c.height = H; }
    const x = w / 2, mid = H / 2, reach = mid - 11 * dpr, y = a => mid - clamp(a / (len / 2), -1, 1) * reach;
    g.globalAlpha = 1; g.fillStyle = '#16202b'; g.fillRect(0, 0, w, H);
    g.fillStyle = '#4a5663'; g.fillRect(x - 4 * dpr, 5 * dpr, 8 * dpr, H - 10 * dpr);
    g.fillStyle = '#f6f3ea'; for (let q = 8 * dpr; q < H - 10 * dpr; q += 9 * dpr) g.fillRect(x - 0.6 * dpr, q, 1.2 * dpr, 4 * dpr);
    const known = (m.blips || []).filter(b => b && Number.isFinite(b.ahead)), pings = known.filter(b => b.kind === 'ping' || b.kind === 'honk').sort((a, b) => num(b.age) - num(a.age));
    g.strokeStyle = '#fff'; g.lineWidth = 1.2 * dpr;
    for (const b of known) if (!pings.includes(b)) { g.fillStyle = b.team === 'red' ? '#ff3b40' : b.team === 'blue' ? '#4d8dff' : '#c3ccd4'; g.beginPath(); g.arc(x, y(b.ahead), 3.4 * dpr, 0, 7); g.fill(); g.stroke(); }
    g.save(); g.translate(x, mid); g.fillStyle = team === 'red' ? '#e5262b' : team === 'blue' ? '#1f6bff' : '#8b9096'; g.lineWidth = 1.8 * dpr; arrow(g, 6 * dpr); g.restore();
    const k = this._reduce ? 0.4 : performance.now() / 1000 % 1;
    for (const b of pings) { const age = clamp(num(b.age), 0, 1), a = age < 0.5 ? 1 : Math.max(0.15, 1 - (age - 0.5) * 1.7), q = y(b.ahead); g.strokeStyle = '#7fb0ff'; g.lineWidth = 2 * dpr; g.globalAlpha = a * (1 - k); g.beginPath(); g.arc(x, q, (5 + k * 7) * dpr, 0, 7); g.stroke(); g.globalAlpha = a; g.fillStyle = '#1f6bff'; g.strokeStyle = '#fff'; g.beginPath(); g.arc(x, q, 5 * dpr, 0, 7); g.fill(); g.stroke(); }
    g.globalAlpha = 1;
  }

  // ---- moments ----
  toast(text, kind = 'info') {
    this.busy?.();
    const t = h('p.toast.' + (kind === 'warn' || kind === 'error' ? 'warn' : 'info'), { textContent: str(text, 180) });
    while (this.toasts.childElementCount > 1) this.toasts.firstChild.remove();
    this.toasts.append(t);
    setTimeout(() => t.classList.add('bye'), 2600 + t.textContent.length * 32); setTimeout(() => t.remove(), 3000 + t.textContent.length * 32);
  }
  banner(title, sub, team, ms = 2600) {
    const b = this.bannerEl; clearTimeout(this._bT);
    b.replaceChildren(h('b', { textContent: str(title, 40) }), sub ? h('span', { textContent: str(sub, 90) }) : ''); b.dataset.team = team || 'grey';
    b.hidden = false; b.classList.remove('in', 'out'); void b.offsetWidth; b.classList.add('in');
    this._bT = setTimeout(() => { b.classList.add('out'); this._bT = setTimeout(() => { b.hidden = true; }, this._reduce ? 0 : 260); }, num(ms, 2600));
  }
  // a landed flip, beside the air time: trick('Front flip +boost')
  trick(text) {
    const t = this.el.trick, s = str(text, 32); clearTimeout(this._tT);
    if (!s || this.screen !== 'game') { t.hidden = true; return; }
    this._text(t, s); t.hidden = false; t.classList.remove('in'); void t.offsetWidth; t.classList.add('in');
    this._tT = setTimeout(() => { t.hidden = true; }, 1700);
  }
  tagFlash() { const f = this.flashEl; f.classList.remove('go'); void f.offsetWidth; f.classList.add('go'); }
}

function arrow(g, r) { g.beginPath(); g.moveTo(0, -r * 1.25); g.lineTo(r * 0.85, r); g.lineTo(0, r * 0.5); g.lineTo(-r * 0.85, r); g.closePath(); g.stroke(); g.fill(); }
