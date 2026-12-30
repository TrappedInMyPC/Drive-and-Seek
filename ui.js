// Menus and HUD. All DOM is built here inside `root`; text from other players only ever goes through textContent.
import { DEFAULT_SETTINGS, clamp } from './config.js?v=myae73s4';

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
  top: () => svg('0 0 40 72', `<path class="z2" d="M7 13C8 5 13 2 20 2s12 3 13 11l.6 9H6.4z"/><path class="z3" d="M6 24h5v21H6zM34 24h-5v21h5z"/><path class="z5" d="M12.5 25h15l-1.5 21H14z"/><path class="z1" d="M6.3 47h27.400l-.7 14c-.4 6-3 9-13 9S7.4 67 7 61z"/><path class="z4" d="M2.5 24.5 5 23.500v5l-2.5-.6zM37.5 24.5 35 23.500v5l2.500-.6z"/><path class="z2 cut" d="M10 8l5-2.5M30 8l-5-2.5"/>`, 'car-top'),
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
].map(([name, tag]) => ({ name, tag }));
const styleOf = v => (Number.isInteger(v) && v >= 0 && v < STYLE_LIST.length ? v : 0);
const side = i => { const [d, f, r, w, glass] = SIDES[styleOf(i)]; return svg('0 0 136 54', `<path d="${d}"/>${glass && `<path class="glass" d="${glass}"/>`}<circle cx="${r}" cy="42" r="${w}"/><circle cx="${f}" cy="42" r="${w}"/>`, 'car-side'); };

// the eight drivers, head and shoulders. Our own characters, matching the models in vehicle-drivers.js
const eye = (x, y, r = 4, dx = 0, dy = 0) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff"/><circle cx="${x + dx}" cy="${y + dy}" r="${r * 0.5}" fill="#1a1710"/>`;
const FACES = [
  // Bolt, a worried toaster in a scarf
  '<path fill="#c98d4a" d="M18 16V8c0-5 12-5 12 0v8zM34 16V9c0-5 12-5 12 0v7z"/><path fill="#f0c98a" d="M20.5 16V9c0-3 7-3 7 0v7zM36.5 16v-6c0-3 7-3 7 0v6z"/><rect x="10" y="15" width="44" height="34" rx="9" fill="#b9c3c9"/><path fill="#e3e9ec" d="M16 19h32v4H16z"/><path fill="#3a444c" d="M54 27h5v9h-5z"/>' + eye(25, 32, 5, 0, 1) + eye(40, 32, 5, 0, 1) + '<path fill="none" stroke="#3a444c" stroke-width="2.4" stroke-linecap="round" d="M19 26l7-2M46 26l-7-2M26 43q3-3 6 0t6 0"/><path fill="#d98a3a" d="M12 47h40v8H12zM40 53h9l2 11h-9z"/><path fill="#f3bd6d" d="M20 47h5v8h-5zM34 47h5v8h-5z"/>',
  // Dolores, a pigeon in curlers and cat-eye glasses
  '<path fill="#6e7f8d" d="M12 64c0-12 6-16 8-24-3-18 4-27 13-27s15 9 12 27c2 8 8 12 8 24z"/><path fill="#5d9a86" d="M19 45c8 5 19 5 27 0l3 7c-10 5-23 5-33 0z"/><g fill="#e79ab0" stroke="#b9637d" stroke-width="1.5"><rect x="15" y="9" width="13" height="8" rx="4"/><rect x="27" y="4" width="13" height="8" rx="4"/><rect x="38" y="10" width="12" height="8" rx="4"/></g>' + eye(26, 28, 4.5, 1, 0) + eye(40, 28, 4.5, 1, 0) + '<g fill="none" stroke="#f3c04a" stroke-width="2.6"><path d="M18 22l5 .5h5c4 0 5 10-2 10s-7-5-8-10.500zM49 22l-6 .5h-5c-4 0-5 10 2 10s8-5 9-10.500z"/></g><path fill="#e5a03c" d="M28 35h10l-5 9z"/><path fill="#efe9dc" d="M28 35c0-3 10-3 10 0z"/>',
  // Sir Crumb, a croissant knight under a colander
  '<path fill="#d9963f" d="M6 50c0-20 11-31 26-31s26 11 26 31c-5 5-10 3-12-3-3 8-25 8-28 0-2 6-7 8-12 3z"/><path fill="none" stroke="#a9671f" stroke-width="2.5" d="M15 32c4 3 5 8 4 14M49 32c-4 3-5 8-4 14M25 47q7 4 14 0"/><path fill="#aeb8be" d="M11 26C12 11 21 5 32 5s20 6 21 21z"/><path fill="#dfe5e8" d="M7 24h50v5H7z"/><g fill="#59656e"><circle cx="22" cy="18" r="1.8"/><circle cx="29" cy="14" r="1.8"/><circle cx="36" cy="14" r="1.8"/><circle cx="43" cy="18" r="1.8"/><circle cx="32" cy="20" r="1.8"/></g>' + eye(25, 35, 4, 0, 0) + eye(39, 35, 4, 0, 0) + '<path fill="#5b3413" d="M32 42c-4-3-10-2-14 3 5 0 10 2 14 0 4 2 9 0 14 0-4-5-10-6-14-3z"/>',
  // Moss, a sleepy swamp blob with a snorkel
  '<path fill="none" stroke="#e8a23a" stroke-width="5" stroke-linecap="round" d="M52 45V10"/><path fill="#fff" d="M49 6h6v6h-6z"/><path fill="#6f8f45" d="M7 64c-3-10 1-14 2-22 1-17 11-27 23-27s21 10 23 26c1 9 5 13 2 23z"/><path fill="#8fae5c" d="M18 24c4-5 9-6 14-6-5 3-8 6-10 11z"/><circle cx="16" cy="50" r="3" fill="#57732f"/><circle cx="46" cy="54" r="4" fill="#57732f"/>' + eye(24, 36, 6, 0, 2) + eye(41, 36, 5, 0, 2) + '<path fill="#5d7b37" d="M17 36c0-9 14-9 14 0zM35 36c0-8 12-8 12 0z"/><path fill="none" stroke="#31431a" stroke-width="2.6" stroke-linecap="round" d="M27 49q6 3 12-1"/>',
  // Biscuit, a raccoon in a hi-vis vest
  '<path fill="#6d6a68" d="M11 24 13 7l13 7h12l13-7 2 17z"/><path fill="#3a3837" d="M15 17l1-6 6 4zM49 17l-1-6-6 4z"/><path fill="#8b8784" d="M9 32c0-12 10-19 23-19s23 7 23 19-13 18-23 18S9 44 9 32z"/><path fill="#ece6da" d="M17 24q8-5 14 2h2q6-7 14-2l-3-6q-12-5-24 0z"/><path fill="#33302f" d="M10 34c3-9 14-10 19-3-2 8-14 12-19 3zM54 34c-3-9-14-10-19-3 2 8 14 12 19 3z"/>' + eye(23, 32, 4, 1, 0) + eye(41, 32, 4, 1, 0) + '<path fill="#ece6da" d="M24 42q8-9 16 0-3 7-8 7t-8-7z"/><path fill="#1f1c1b" d="M28 38h8l-4 5z"/><path fill="#e97f24" d="M10 64c0-9 6-14 14-15l8 8 8-8c8 1 14 6 14 15z"/><path fill="#f2ecd2" d="M17 51l5-1.500V64h-5zM42 49.500l5 1.500v13h-5z"/>',
  // Captain Kelp, a lobster in a tiny captain's hat
  '<path fill="none" stroke="#b05e3c" stroke-width="2.4" stroke-linecap="round" d="M23 22C16 14 10 12 4 14M41 22c7-8 13-10 19-8"/><path fill="#c9714a" d="M14 64c-3-22 2-44 18-44s21 22 18 44z"/><path fill="none" stroke="#9c4f30" stroke-width="2.5" d="M15 50q17 7 34 0M14 59q18 7 36 0"/><path fill="#c9714a" d="M3 60c-3-10 1-16 8-17l-3 8 7-4c1 8-4 14-12 13zM61 60c3-10-1-16-8-17l3 8-7-4c-1 8 4 14 12 13z"/>' + eye(25, 33, 5.5, 1, 0) + '<path stroke="#1f2226" stroke-width="2.2" d="M20 23 48 38"/><ellipse cx="40" cy="34" rx="6.5" ry="6" fill="#1f2226"/><path fill="none" stroke="#6e3119" stroke-width="2.6" stroke-linecap="round" d="M25 44q7 4 14-1"/><path fill="#f6f3ea" d="M21 16c-3-9 25-9 22 0z"/><path fill="#26313b" d="M20 15h24v5H20z"/><circle cx="32" cy="14" r="2.2" fill="#ffc928"/>',
  // Nana Turbo, a tiny granny under an enormous perm shaped like a race helmet
  '<path fill="#cfc6dc" d="M5 34C3 13 16 3 32 3s29 10 27 31c-1 9-5 14-9 16H14c-4-2-8-7-9-16z"/><g fill="none" stroke="#a89cba" stroke-width="2.2" stroke-linecap="round"><path d="M12 24q5-6 9 0M24 14q5-6 9 0M38 15q5-5 9 1M9 38q4-5 8 0M47 38q4-5 8 0M46 26q4-4 8 1"/></g><path fill="#e8b48f" d="M17 36c0-9 6-12 15-12s15 3 15 12-6 17-15 17-15-8-15-17z"/><path fill="#ffc928" d="M13 21q19-7 38 0v5q-19-6-38 0z"/>' + eye(25, 36, 4, 0, 0) + eye(39, 36, 4, 0, 0) + '<g fill="none" stroke="#6b4a86" stroke-width="2"><circle cx="25" cy="36" r="6"/><circle cx="39" cy="36" r="6"/><path d="M31 36h2"/></g><path fill="#a0463f" d="M26 46q6 5 12 0-6-2-12 0z"/><path fill="#4f8f86" d="M12 64c1-8 9-11 20-11s19 3 20 11z"/>',
  // Gherkin, nervous, in a neck brace and goggles
  '<path fill="#7f9c3a" d="M17 64c-4-20-5-34 0-46C20 9 26 4 33 4s13 6 15 15c3 13 2 27-1 45z"/><g fill="#5f7a26"><circle cx="24" cy="12" r="1.8"/><circle cx="41" cy="13" r="1.8"/><circle cx="19" cy="42" r="1.8"/><circle cx="45" cy="43" r="1.8"/><circle cx="32" cy="9" r="1.5"/></g><path fill="#6a4526" d="M14 24h37v6H14z"/><circle cx="25" cy="28" r="8.5" fill="#b78a4e"/><circle cx="41" cy="28" r="8.5" fill="#b78a4e"/>' + eye(25, 28, 6, 1.5, 1) + eye(41, 28, 6, -1.5, 1) + '<path fill="none" stroke="#38490f" stroke-width="2.5" stroke-linecap="round" d="M25 43l3-2 3 2 3-2 3 2 3-2"/><path fill="#efe8d8" d="M13 50q19-5 38 0l1 10q-20 5-40 0z"/><path fill="#cfc4ab" d="M13 54.500q19-4 38 0v2q-19-4-38 0z"/>',
];
const DRIVER_NAMES = ['Bolt', 'Dolores', 'Sir Crumb', 'Moss', 'Biscuit', 'Captain Kelp', 'Nana Turbo', 'Gherkin'];
const DRIVER_TAGS = ['A worried toaster', 'A pigeon with her curlers in', 'A croissant of noble birth', 'A sleepy blob from the swamp', 'A raccoon on roadworks duty', 'A lobster far from the sea', 'All perm, no brakes', 'A gherkin who has seen things'];
const driverOf = v => (Number.isInteger(v) && v >= 0 && v < FACES.length ? v : 0);
const face = i => svg('0 0 64 64', FACES[driverOf(i)], 'face');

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
};
const MAPS = [
  { id: 'city', name: 'City', blurb: 'Hide in alleys, tunnels and garages until time runs out.' },
  { id: 'speedway', name: 'Speedway', blurb: 'No hiding, just outrun them. One touch or too much damage and you explode. No repairs for anyone.' },
];
const mapOf = s => (s?.map === 'speedway' ? 'speedway' : 'city');
const CITY_ONLY = ['mode', 'hideTime', 'pulse'];
const ruleKey = s => JSON.stringify([mapOf(s), s.mode, s.hideTime, s.seekTime, s.seekers, s.bots, s.rounds, s.pulse]);

const FIELDS = [ // round rules, shared by create, solo and lobby
  { key: 'mode', label: 'When you’re caught', opts: [['infection', 'Join the seekers'], ['classic', 'You’re out']] },
  { key: 'hideTime', label: 'Time to hide', min: 10, max: 60, step: 5, show: v => v + ' s' },
  { key: 'seekTime', label: 'Time to seek', speedway: 'Time to survive', min: 60, max: 600, step: 30, show: mmss },
  { key: 'seekers', label: 'Seekers', min: 0, max: 6, step: 1, show: v => v || 'Auto' },
  { key: 'bots', label: 'Bots', min: 0, max: 11, step: 1, show: v => v || 'None' },
  { key: 'rounds', label: 'Rounds', min: 1, max: 10, step: 1, show: String },
  { key: 'pulse', label: 'Hiders honk every 40 s', bool: true },
];
const MODE = { infection: 'Caught hiders seek', classic: 'Caught hiders are out' };

const load = (k, d) => { try { return { ...d, ...JSON.parse(localStorage.getItem(k) || '{}') }; } catch { return { ...d }; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private window */ } };

export class UI extends EventTarget {
  constructor(root) {
    super();
    this.root = root; root.classList.add('ui');
    this.screen = null; this.stack = []; this.net = { status: null, lobbies: [], name: '' };
    this.lobby = null; this.ready = false; this.style = 0; this.driver = 0; this.driverNames = DRIVER_NAMES; this.styles = STYLE_LIST;
    let phone = false; try { phone = matchMedia('(pointer: coarse)').matches; } catch { /* old browser */ }
    this.prefs = load('hs-prefs', { quality: phone ? 'low' : 'high', volume: 0.8, invertPitch: false, touchSteer: 'stick', camera: 'chase', gore: 'red', lookSpeed: 1, invertLook: false, camShake: 1 });
    this.maps = MAPS; this.unstuck = { ready: true, left: 0 };
    this.soloRules = load('hs-solo', { ...DEFAULT_SETTINGS, bots: 5 });
    this.newLobby = load('hs-lobby', { isPublic: true, max: 8 });
    this.screens = {}; this._cache = new Map(); this._reduce = false;
    try { const m = matchMedia('(prefers-reduced-motion: reduce)'); this._reduce = m.matches; m.addEventListener?.('change', e => { this._reduce = e.matches; }); } catch { /* old browser */ }

    this.hudEl = this._buildHUD();
    this.stage = h('.stage');
    this.over = h('.over', null, this.bannerEl = h('.banner', { hidden: true, role: 'status' }), this.toasts = h('.toasts', { role: 'status', 'aria-live': 'polite' }));
    this.flashEl = h('.flash');
    this.loadEl = h('.maploading', { hidden: true, role: 'progressbar', 'aria-label': 'Loading the map' }, h('p'), h('div', null, h('i'), h('b')));
    root.append(this.hudEl, this.loadEl, this.flashEl, this.stage, this.over);
    this._watchFull();
    addEventListener('keydown', e => {
      if (e.code === 'KeyU' && !e.repeat && this.screen === 'game' && !this.el.offer.hidden) { this._emit('unstuck'); return; }
      if (e.code !== 'Escape' || e.repeat) return;
      if (e.target?.matches?.('input')) { e.target.blur(); return; }
      if (this.screen === 'paused') { this._emit('resume'); e.stopImmediatePropagation(); } else if (this.stack.length) this._back();
      else if (this.screen === 'browse' || this.screen === 'create' || this.screen === 'solo') this.show('home');
    });
  }

  _more() { // fade the bottom edge of a menu while there is more to scroll to
    for (const b of this.stage.querySelectorAll('.body')) {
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
  }

  setStyles(styles, style) {
    if (Array.isArray(styles)) this.styles = STYLE_LIST.map((d, i) => ({ name: str(styles[i]?.name) || d.name, tag: str(styles[i]?.tag, 60) || d.tag }));
    if (style !== undefined) this.style = styleOf(style);
  }
  setDrivers(list, current) {
    if (Array.isArray(list)) this.driverNames = DRIVER_NAMES.map((d, i) => str(list[i]?.name || (typeof list[i] === 'string' ? list[i] : ''), 16) || d);
    if (current !== undefined) this.driver = driverOf(current);
  }
  // [{id, name, blurb, preview: HTMLCanvasElement|null}]
  setMaps(list) {
    if (!Array.isArray(list)) return;
    this.maps = MAPS.map(m => { const g = list.find(x => x?.id === m.id) || {}; return { ...m, name: str(g.name) || m.name, blurb: str(g.blurb, 160) || m.blurb, preview: g.preview || null }; });
    this._rulesKey = null; if (this.screen === 'lobby') this._fillLobby();
  }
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
      this._text(r.sub, `${this.maps.find(m => m.id === mapOf(l)).name}. Hosted by ${str(l.host, 16) || 'someone'}. ${STATE[l.state] || STATE.lobby}`);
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
    for (const m of this.maps) {
      if (!put && m.id !== id) continue;
      let art = MAP_ART[m.id]();
      if (m.preview?.width) { art = h('canvas', { width: 320, height: 180 }); const s = Math.max(320 / m.preview.width, 180 / m.preview.height), w = m.preview.width * s, t = m.preview.height * s; try { art.getContext('2d').drawImage(m.preview, (320 - w) / 2, (180 - t) / 2, w, t); } catch { art = MAP_ART[m.id](); } }
      el.append(put ? h('button', { role: 'radio', 'aria-checked': String(m.id === id), onclick: () => { if (m.id !== id) put(m.id); } }, art, h('b', { textContent: m.name })) : h('div', null, art, h('b', { textContent: m.name })));
    }
    return el;
  }
  _fillRules(form, values, onchange, editable, skip) {
    const map = mapOf(values);
    form.replaceChildren(this._mapPick(map, editable ? id => {
      values.map = id; // each map has its own usual length, unless the host picked another
      if (id === 'speedway' && values.seekTime === 240) values.seekTime = 180; else if (id === 'city' && values.seekTime === 180) values.seekTime = 240;
      this._fillRules(form, values, onchange, editable, skip); form.querySelector('[aria-checked=true]')?.focus({ preventScroll: true }); this._more();
      onchange({ ...values }, 'map');
    } : null), h('p.hint', { textContent: this.maps.find(m => m.id === map).blurb }));
    for (const f0 of FIELDS) {
      const f = map === 'speedway' && f0.speedway ? { ...f0, label: f0.speedway } : f0;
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
    const pick = h('div.pick'), about = h('p.about');
    const fill = tab => {
      this._garageTab = tab; const cars = tab === 'car', now = cars ? this.style : this.driver;
      const say = i => about.replaceChildren(h('b', { textContent: cars ? this.styles[i].name : this.driverNames[i] }), h('span', { textContent: cars ? this.styles[i].tag : DRIVER_TAGS[i] }));
      pick.className = 'pick ' + (cars ? 'cars' : 'drivers'); pick.setAttribute('aria-label', cars ? 'Car' : 'Driver');
      pick.replaceChildren(...(cars ? this.styles.map(s => s.name) : this.driverNames).map((name, i) => h('button', { role: 'radio', 'aria-checked': String(i === now), onclick: e => {
        this[cars ? 'style' : 'driver'] = i; for (const b of pick.children) b.setAttribute('aria-checked', String(b === e.currentTarget)); say(i); this._emit(cars ? 'style' : 'driver', cars ? { style: i } : { driver: i });
      } }, cars ? side(i) : face(i), h('b', { textContent: name }))));
      say(now); pick.setAttribute('role', 'radiogroup');
      if (pick.isConnected) { pick.parentElement.scrollTop = 0; this._more(); }
    };
    const tab = this._garageTab === 'driver' ? 'driver' : 'car', board = this._board('Garage', {}, pick);
    board.querySelector('header').append(this._segment('Choose', [['car', 'Car'], ['driver', 'Driver']], tab, fill));
    board.querySelector('.body').before(about); fill(tab);
    return board;
  }
  _slider(label, id, value, min, max, step, put) {
    const el = h('input', { id, type: 'range', min, max, step }), paint = () => el.style.setProperty('--v', (el.value - min) / (max - min) * 100 + '%');
    el.value = num(value, 1); paint(); el.addEventListener('input', () => { paint(); put(Math.round(el.value * 100) / 100); });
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
    return this._board('Sound credits', {}, note, list);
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
      this._slider('Camera shake', 'cam-shake', p.camShake ?? 1, 0, 1.5, 0.1, put('camShake')),
      row('Pedestrian hits', 'gore', [['red', 'Red splash'], ['off', 'Off']]),
      this._slider('Mouse look speed', 'look-speed', p.lookSpeed, 0.3, 2.5, 0.1, put('lookSpeed')),
      this._switch('Flip up and down when looking', !!p.invertLook, put('invertLook')),
      this._switch('Flip front and back tilt', !!p.invertPitch, put('invertPitch')),
      h('button.link', { textContent: 'Sound credits', onclick: () => this._open('credits') }));
  }
  _help() {
    const dev = this.root.classList.contains('is-touch') ? 'touch' : this.root.classList.contains('is-pad') ? 'pad' : 'keys';
    const sets = {
      touch: [['Steer', 'Left thumb, anywhere on the left side'], ['Drift', 'Rest a thumb between Gas and Drift to hold both'], ['Lean', 'Steer hard while you drift'], ['Tilt in the air', 'The same thumb: push for front tilt, pull for back tilt'], ['Look around', 'Drag on the right side'], ['Repair', 'Tap the little car. It needs 18 s between repairs']],
      keys: [['Drive', 'W A S D or arrow keys'], ['Boost', 'Shift'], ['Drift', 'Space'], ['Lean', 'Q and E on the ground'], ['Front and back tilt', 'W and S in the air'], ['Turn and roll', 'A and D, Q and E in the air'], ['Repair', 'F, every 18 s'], ['Flip upright', 'R'], ['Horn', 'H'], ['Headlights', 'L'], ['Look around', 'Move the mouse. The view swings back by itself'], ['Free the mouse', 'Esc'], ['Change camera', 'C'], ['Look behind', 'Hold B'], ['Full screen', 'Alt and Enter']],
      pad: [['Gas and brake', 'Right and left trigger'], ['Boost', 'A or Cross'], ['Drift', 'X or Square'], ['Lean', 'Bumpers'], ['Tilt in the air', 'Left stick, bumpers to roll'], ['Repair', 'Y or Triangle, every 18 s'], ['Flip upright', 'B or Circle'], ['Horn', 'Press the left stick'], ['Headlights', 'D-pad up'], ['Look around', 'Right stick'], ['Change camera', 'Press the right stick'], ['Look behind', 'Hold D-pad down']],
    };
    const table = h('dl.keys'), fill = k => table.replaceChildren(...sets[k].map(([a, b]) => h('div', null, h('dt', { textContent: a }), h('dd', { textContent: b })))); fill(dev);
    return this._board('How to play', { wide: true }, h('div.cols', null,
      h('div.rulesay', null,
        h('p', null, h('b.blue', { textContent: 'Blue cars hide.' }), ' You get a head start. Park somewhere sneaky, lights off, and stay out of sight until time runs out.'),
        h('p', null, h('b.red', { textContent: 'Red cars seek.' }), ' Touch a blue car with yours to catch it. Listen for engines and horns.'),
        h('p', { textContent: 'Hard hits bend your car and make it slower. Repair it when you can, then get moving again.' }),
        h('p', { textContent: 'Lean into a barrier or kerb at speed and it launches you. Hit it flat and it just hurts.' }),
        h('p', { textContent: 'Flip or roll in the air and land it on your wheels for a small boost.' }),
        h('p', { textContent: 'Most buildings break if you hit them fast enough. Drive in to hide, or bring a small one down.' }),
        h('p', { textContent: 'The city doesn’t stop for you. Buses run their routes, the drawbridge lifts on a timer and the wrecking ball always wins.' }),
        h('p', { textContent: 'On the speedway nobody hides and red leaves the garage at once. One touch from red or too much damage and a blue car explodes, then comes back red. Red cars that wreck restart from the garage. No repairs for anyone.' }),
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
  /** Call from a click or key press. */
  async toggleFull() {
    const d = document, el = d.documentElement;
    try {
      if (this._isFull) { await (d.exitFullscreen || d.webkitExitFullscreen).call(d); return; }
      if (matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches || navigator.standalone) return this.toast('Already full screen.');
      const enter = el.requestFullscreen || el.webkitRequestFullscreen;
      if (!enter) throw 0;
      await enter.call(el, { navigationUI: 'hide' });
      navigator.keyboard?.lock?.(['Escape']).catch(() => {});          // Esc pauses; hold it to leave full screen
      screen.orientation?.lock?.('landscape').catch(() => {});         // phones turn sideways where the browser lets us
    } catch {
      const phone = /iP(hone|od)/.test(navigator.userAgent) && self === top;
      this.toast(phone ? 'On iPhone, tap Share, then Add to Home Screen. It opens full screen from there.' : 'This browser does not allow full screen here.', 'warn');
    }
  }
  _watchFull() {
    const sync = () => { for (const e of [...this._fulls || []]) { if (!e[0].isConnected && this._fulls.size > 12) this._fulls.delete(e); else this._labelFull(...e); } if (!this._isFull) { try { navigator.keyboard?.unlock?.(); screen.orientation?.unlock?.(); } catch { /* nothing held */ } } };
    for (const t of ['fullscreenchange', 'webkitfullscreenchange']) document.addEventListener(t, sync);
    addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.altKey) { e.preventDefault(); this.toggleFull(); } }, true);
  }

  _paused() {
    return h('section', null, h('h2', { textContent: 'Paused' }), h('p.hint', { textContent: this.lobby && !this.lobby.solo ? 'The round carries on without you.' : 'Take your time.' }),
      h('nav.posts', { 'aria-label': 'Paused' }, this._post('Keep driving', () => this._emit('resume'), null, '.go'), this.unstuckBtn = this._post('Unstuck my car', () => this._emit('unstuck'), ' '), this._post('Leave game', () => this._emit('leave'))),
      h('nav.links', { 'aria-label': 'More' }, h('button', { textContent: 'Settings', onclick: () => this._open('settings') }), h('button', { textContent: 'How to play', onclick: () => this._open('help') }), this._fullBtn()));
  }

  // rows: [{name, team, score, isMe, isBot, alive, catches?}]   winner: 'blue'|'red' (or 'hiders'|'seekers'), null for a draw
  results(rows, winner, isHost) { this._res = { rows: rows || [], winner, isHost }; this.show('results'); }
  _results(data) {
    if (data?.rows) this._res = data;
    const { rows = [], winner, isHost } = this._res || {}, team = /^(blue|hid)/.test(winner) ? 'blue' : /^(red|seek)/.test(winner) ? 'red' : '';
    const sorted = [...rows].sort((a, b) => num(b.score) - num(a.score));
    const el = this._board(team === 'blue' ? 'Hiders win' : team === 'red' ? 'Seekers win' : 'Round over', { back: false, foot: [
      !isHost && h('p.hint', { textContent: 'The host starts the next round.' }), this._btn('Leave', () => this._emit('leave')), isHost && this._btn('Play again', () => this._emit('rematch'), '.go.big')] },
    h('ol.scores', null, ...sorted.slice(0, 24).map((r, i) => h('li' + (r.isMe ? '.me' : ''), null, h('i', { textContent: i + 1 }), h('em.' + (r.team === 'red' ? 'red' : r.team === 'blue' ? 'blue' : 'grey')),
      h('b', { textContent: str(r.name, 16) || 'Driver' }), h('span', { textContent: r.note ? str(r.note, 28) : r.catches ? `Caught ${num(r.catches)}` : r.respawns ? 'Blown up' : r.team === 'blue' && r.alive !== false ? 'Never caught' : '' }), h('strong', { textContent: Math.round(num(r.score)).toLocaleString('en') })))));
    if (team) el.firstChild.classList.add('won-' + team);
    return el;
  }

  // ---- HUD ----
  _buildHUD() {
    const e = this.el = {};
    const ring = svg('0 0 64 64', '<circle class="track" cx="32" cy="32" r="29"/><circle class="fill" cx="32" cy="32" r="29" pathLength="100"/>', 'ring');
    e.ring = ring.lastElementChild;
    const hud = h('div.hud', null,
      h('div.gantry', null, e.team = h('div.team'), h('div.clock', null, e.caption = h('span'), e.time = h('b')), h('div.left', { title: 'Hiders left' }, e.left = h('b'), e.leftOf = h('span'))),
      h('div.map', null, e.map = h('canvas', { width: 10, height: 10 }), e.area = h('p')),
      h('div.top-right', null, this._fullBtn(true), h('button.icon', { 'aria-label': 'Pause', onclick: ev => { ev.currentTarget.blur(); this._emit('pause'); } }, ICON.pause())),
      e.feed = h('ul.feed', { 'aria-live': 'polite' }),
      e.air = h('div.air', { hidden: true }, e.airT = h('b'), h('span', { textContent: 'in the air' })),
      e.cluster = h('div.dash', null,
        e.repair = h('button.repair', { 'data-act': 'repair', 'aria-label': 'Repair' }, ring, ICON.top(), e.repairT = h('b')),
        h('div.speed', null, h('div.num', null, e.kmh = h('b'), h('span', null, h('small', { textContent: 'mph' }), e.gear = h('i'))),
          h('div.boost', { role: 'meter', 'aria-label': 'Boost' }, e.boost = h('i')), e.repairHint = h('p'))),
      e.trick = h('p.trick', { hidden: true, role: 'status' }),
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
    const e = this.el, hud = this.hudEl, t = num(d.timeLeft), team = d.team === 'red' ? 'red' : d.team === 'blue' ? 'blue' : 'grey', spec = d.spectating != null && d.spectating !== false;
    this._data(hud, 'team', spec ? 'grey' : team);
    const race = d.map === 'speedway' || !!d.mortal || mapOf(this.rulesNow) === 'speedway';
    this._text(e.team, spec ? (race ? 'Watching' : 'You’re out') : team === 'red' ? (race ? 'Hunt' : 'You seek') : team === 'blue' ? (race ? 'Survive' : 'You hide') : 'Watching');
    this._text(e.offerT, this.root.classList.contains('is-touch') ? 'Tap to get out' : 'Press U to get out');
    this._text(e.caption, d.phase === 'hide' ? 'Head start' : d.phase === 'seek' ? 'Time left' : d.phase === 'over' ? 'Next round in' : 'Get ready');
    this._text(e.time, d.phase === 'hide' ? String(Math.max(0, Math.ceil(t))) : mmss(t));
    this._data(hud, 'rush', d.phase === 'seek' && t <= 30 || d.phase === 'hide' && t <= 5 ? '1' : '0');
    this._text(e.left, String(num(d.hidersLeft))); this._text(e.leftOf, race ? 'still running' : `of ${num(d.hidersTotal)} hiding`);
    this._text(e.area, str(d.area, 28));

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
    this._hide(e.blind, !d.blindfold); this._set(this.root, 'blind', !!d.blindfold, v => this.root.classList.toggle('is-blind', v));
    if (d.blindfold) this._text(e.blindN, String(Math.max(0, Math.ceil(t))));
    this._hide(e.watch, !spec); this._set(this.root, 'spec', spec, v => this.root.classList.toggle('is-spectating', v));
    if (spec) this._text(e.watchName, str(d.spectating, 16) || 'the city');
    if (!this._rotated && !d.blindfold && now - (this._rotAt || 0) > 300) {
      this._rotAt = now; this._hide(e.rotate, !(this.root.classList.contains('is-touch') && innerHeight > innerWidth && e.air.hidden));
    } else if (d.blindfold) this._hide(e.rotate, true);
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
    const half = num(m.half, 200) || 200, span = 78, s = px / 2 / span, x0 = num(m.me.x), z0 = num(m.me.z), yaw = num(m.me.yaw); // span: metres from centre to edge
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.fillStyle = '#16202b'; g.fillRect(0, 0, px, px);
    g.translate(px / 2, px * 0.6); g.rotate(yaw); g.scale(s, s);
    try { g.drawImage(m.canvas, -half - x0, -half - z0, half * 2, half * 2); } catch { /* zero-size canvas while loading */ }
    const cos = Math.cos(yaw), sin = Math.sin(yaw), u = dpr * (M.size > 130 ? 1.15 : 1), lim = px / 2 - 9 * u;
    g.lineJoin = 'round';
    for (const b of m.blips || []) {
      if (!b || !Number.isFinite(b.x) || !Number.isFinite(b.z)) continue;
      const dx = (b.x - x0) * s, dz = (b.z - z0) * s; let x = px / 2 + dx * cos - dz * sin, y = px * 0.6 + dx * sin + dz * cos;
      const far = Math.abs(x - px / 2) > lim || Math.abs(y - px / 2) > lim; x = clamp(x, px / 2 - lim, px / 2 + lim); y = clamp(y, px / 2 - lim, px / 2 + lim);
      g.setTransform(1, 0, 0, 1, x, y); g.fillStyle = b.team === 'red' ? '#ff3b40' : b.team === 'blue' ? '#4d8dff' : '#c3ccd4'; g.strokeStyle = '#fff'; g.lineWidth = 1.5 * u;
      if (b.kind === 'ping' || b.kind === 'honk') { // a horn heard, not a car seen
        const k = (performance.now() % 1200) / 1200; g.beginPath(); g.arc(0, 0, 4 * u, 0, 7); g.fill(); g.strokeStyle = g.fillStyle; g.globalAlpha = 1 - k; g.beginPath(); g.arc(0, 0, (4 + k * 12) * u, 0, 7); g.stroke(); g.globalAlpha = 1;
      } else if (far || b.yaw == null) { g.beginPath(); g.arc(0, 0, 3.6 * u, 0, 7); g.fill(); g.stroke(); } else { g.rotate(yaw - num(b.yaw)); arrow(g, 5.2 * u); }
    }
    g.setTransform(1, 0, 0, 1, px / 2, px * 0.6); g.fillStyle = team === 'red' ? '#e5262b' : team === 'blue' ? '#1f6bff' : '#8b9096'; g.strokeStyle = '#fff'; g.lineWidth = 2 * u; arrow(g, 7.5 * u);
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
