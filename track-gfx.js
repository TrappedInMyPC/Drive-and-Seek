// Painted things that only the speedway has: sponsor boards and signs (one atlas), chain link, the crowd, small extra materials.
import * as THREE from 'three';
import { rng } from './config.js?v=myae73s4';

const ADS = [ // invented companies, quiet colours: nothing here may look like a player's car
  ['TUMBLEDOWN TYRES', '#23282a', '#f0b429'], ['OFF-CAMBER OIL', '#e6dfcd', '#2d4238'], ['LOOSE NUT TOOLS', '#c8912e', '#22201c'], ['SLOW LEAK RADIATORS', '#3b4a44', '#ece4d0'],
  ['DUSTBOWL COLA', '#4d4a30', '#f0dfb8'], ['LAST GASP FUEL', '#ddd6c4', '#5b3b22'], ['WOBBLY WHEEL ALIGNMENT', '#4c5358', '#f0b429'], ['MIDNIGHT TOWING', '#15191d', '#dcd6c6']];
const FONT = "'Barlow Condensed','Arial Narrow',Arial,sans-serif", W = 1024, H = 1024;
const RECT = { title: [0, 256, 1024, 92], start: [0, 350, 1024, 136], low: [0, 488, 512, 62], chev: [512, 488, 512, 62], tower: [0, 552, 96, 472], grass: [512, 552, 512, 128] };
ADS.forEach((_, i) => { RECT['ad' + i] = [(i % 2) * 512, (i >> 1) * 64, 512, 64]; });
for (let i = 0; i < 16; i++) RECT['n' + i] = [100 + (i % 6) * 66, 552 + ((i / 6) | 0) * 56, 64, 52];

const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
export function makeAtlas(q) {
  const uv = {}; for (const k in RECT) { const [x, y, w, h] = RECT[k], e = 1.5; uv[k] = [(x + e) / W, 1 - (y + h - e) / H, (x + w - e) / W, 1 - (y + e) / H]; }
  if (typeof document === 'undefined') return { uv };
  const s = q === 'low' ? .75 : 1.5, c = canvas(W * s, H * s), g = c.getContext('2d'); g.scale(s, s); g.textAlign = 'center'; g.textBaseline = 'middle';
  const R = rng(91), txt = (t, x, y, max, size, col, weight = 700, style = '') => { g.fillStyle = col; g.font = `${style} ${weight} ${size}px ${FONT}`; g.fillText(t, x, y, max); };
  const grime = (x, y, w, h, n) => { for (let i = 0; i < n; i++) { g.fillStyle = `rgba(40,34,28,${R() * .09})`; g.fillRect(x + R() * w, y, 1 + R() * 5, h * (.3 + R() * .7)); } };
  ADS.forEach(([t, bg, fg], i) => { const [x, y, w, h] = RECT['ad' + i]; g.fillStyle = bg; g.fillRect(x, y, w, h); g.fillStyle = fg; if (i % 3 === 0) { g.fillRect(x + 8, y + 8, 6, h - 16); g.fillRect(x + w - 14, y + 8, 6, h - 16); } else if (i % 3 === 1) { g.beginPath(); g.arc(x + 34, y + h / 2, 19, 0, 7); g.fill(); g.fillStyle = bg; g.beginPath(); g.arc(x + 34, y + h / 2, 9, 0, 7); g.fill(); } else g.fillRect(x, y + h - 7, w, 4);
    txt(t, x + w / 2 + (i % 3 === 1 ? 22 : 0), y + h / 2 + 2, w - 90, 50, fg, 700, i % 2 ? 'italic' : ''); grime(x, y, w, h, 26); });
  { const [x, y, w, h] = RECT.title; g.fillStyle = '#1d2427'; g.fillRect(x, y, w, h); g.fillStyle = '#f0b429'; g.fillRect(x, y + h - 9, w, 5); txt('DRIVE & SEEK SPEEDWAY', x + w / 2, y + h / 2 - 1, w - 80, 78, '#efe7d3', 800); grime(x, y, w, h, 30); }
  { const [x, y, w, h] = RECT.start; g.fillStyle = '#23292c'; g.fillRect(x, y, w, h); for (const x0 of [x, x + w - 170]) for (let i = 0; i < 5; i++) for (let j = 0; j < 4; j++) { g.fillStyle = (i + j) % 2 ? '#efe9da' : '#1b1d1f'; g.fillRect(x0 + i * 34, y + j * 34, 34, 34); } txt('START  FINISH', x + w / 2, y + h / 2 + 3, w - 380, 104, '#f0b429', 800); }
  { const [x, y, w, h] = RECT.low; g.fillStyle = '#e8b130'; g.fillRect(x, y, w, h); txt('LOW TUNNEL  4.7 m', x + w / 2, y + h / 2 + 2, w - 40, 46, '#1f2021', 700); grime(x, y, w, h, 20); }
  { const [x, y, w, h] = RECT.chev; g.fillStyle = '#f0b429'; g.fillRect(x, y, w, h); g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.fillStyle = '#1f2123'; for (let i = -1; i < 9; i++) { const a = x + i * 64; g.beginPath(); g.moveTo(a, y); g.lineTo(a + 32, y); g.lineTo(a + 62, y + h / 2); g.lineTo(a + 32, y + h); g.lineTo(a, y + h); g.lineTo(a + 30, y + h / 2); g.fill(); } g.restore(); grime(x, y, w, h, 20); }
  { const [x, y, w, h] = RECT.tower; g.fillStyle = '#15191b'; g.fillRect(x, y, w, h); txt('LAP', x + w / 2, y + 16, 80, 22, '#cfc8b6', 600); txt('128', x + w / 2, y + 46, 80, 40, '#ffc94a', 700); const n = [17, 4, 22, 31, 8, 90, 12, 45, 3, 66, 71]; n.forEach((v, i) => { const yy = y + 74 + i * 36; g.fillStyle = i % 2 ? '#1c2124' : '#22282b'; g.fillRect(x + 4, yy, w - 8, 33); txt(String(i + 1), x + 20, yy + 18, 26, 22, '#9fa49c', 600); txt(String(v), x + 60, yy + 18, 50, 34, '#ffd36a', 700); }); }
  { const [x, y, w, h] = RECT.grass; g.clearRect(x, y, w, h); txt('DRIVE & SEEK', x + w / 2, y + h / 2 + 4, w - 30, 124, 'rgba(236,230,212,1)', 800); g.globalCompositeOperation = 'destination-out'; for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(0,0,0,${R()})`; g.fillRect(x + R() * w, y + R() * h, 2, 2 + R() * 4); } g.globalCompositeOperation = 'source-over'; }
  for (let i = 0; i < 16; i++) { const [x, y, w, h] = RECT['n' + i]; g.fillStyle = i % 2 ? '#2a3033' : '#e3dbc6'; g.fillRect(x, y, w, h); txt(String(i + 1), x + w / 2, y + h / 2 + 3, 56, 48, i % 2 ? '#f0b429' : '#23282a', 800); }
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = q === 'low' ? 4 : 8; return { uv, tex };
}

export function chainTexture() { // one metre of mesh per half repeat; averages to a soft grey in the distance
  const S = 128, c = canvas(S, S), g = c.getContext('2d'); g.clearRect(0, 0, S, S); g.lineCap = 'round';
  for (const [w, col] of [[3.4, 'rgba(70,74,74,.9)'], [1.5, 'rgba(196,196,186,.95)']]) { g.strokeStyle = col; g.lineWidth = w; g.beginPath(); for (let i = -8; i < 17; i++) { const x = i * 16; g.moveTo(x, 0); g.lineTo(x + S, S); g.moveTo(x, 0); g.lineTo(x - S, S); } g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

const COATS = ['#8d8778', '#b7a98a', '#5e6a63', '#4a5258', '#c9bfa6', '#7a6248', '#a08a5e', '#6d7a80', '#d8cfb8', '#5b4c3e', '#9aa08c', '#d0a040', '#39434a', '#a3765a'], SKIN = ['#e2b48f', '#c28e68', '#8d5d40', '#5f3f2e', '#efc7a4'], HAIR = ['#2a211b', '#4b3524', '#8a6a42', '#17161a', '#b9a88a'];
export function crowdTexture(q) { // two rows of seated and standing people
  const s = q === 'low' ? 1 : 2, w = 1024, h = 128, c = canvas(w * s, h * s), g = c.getContext('2d'), R = rng(17), pick = (a) => a[R() * a.length | 0]; g.scale(s, s); g.clearRect(0, 0, w, h);
  for (let row = 0; row < 2; row++) for (let i = 0; i < 56; i++) {
    if (R() < .13) continue; const x = (i + .5) * w / 56 + (R() - .5) * 4, base = (row + 1) * 64, up = R() < .16 ? 15 : R() * 5, y = base - 33 - up, coat = pick(COATS), skin = pick(SKIN), arms = R();
    g.fillStyle = coat; g.beginPath(); g.roundRect(x - 7.4, y, 14.8, 40 + up, 5); g.fill(); g.fillStyle = 'rgba(0,0,0,.22)'; g.fillRect(x - 7.4, y + 21, 14.8, 20 + up); g.fillStyle = 'rgba(255,240,210,.16)'; g.fillRect(x - 7, y + 2, 4, 22);
    g.strokeStyle = coat; g.lineWidth = 3.6; g.lineCap = 'round'; if (arms < .16) for (const k of [-1, 1]) { g.beginPath(); g.moveTo(x + k * 6, y + 4); g.lineTo(x + k * 9, y - 12); g.stroke(); g.fillStyle = skin; g.beginPath(); g.arc(x + k * 9, y - 14, 2, 0, 7); g.fill(); }
    g.fillStyle = skin; g.beginPath(); g.ellipse(x, y - 5.5, 4.3, 5.6, 0, 0, 7); g.fill(); g.fillStyle = pick(HAIR); g.beginPath(); g.ellipse(x, y - 8.4, 4.8, 3.9, 0, Math.PI * .95, Math.PI * 2.05); g.fill(); if (R() < .22) { g.fillStyle = pick(['#d8cfb8', '#d0a040', '#4a5258']); g.beginPath(); g.ellipse(x, y - 9.4, 5.6, 3.2, 0, Math.PI, 0); g.fill(); g.fillRect(x - 5.6, y - 9.8, 12, 1.6); }
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

export function flatGeometry(f) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(f.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(f.n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(f.u, 2)); g.setIndex(f.i); g.computeBoundingSphere(); return g; }

// same warm fog as the city material, plus an optional vertex snippet
export function warmFog(m, U, { vertex = '', head = '', fragment = '', key = 'warm' } = {}) {
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U); s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nvarying vec3 vWP; ${head}`).replace('#include <begin_vertex>', `#include <begin_vertex>\n${vertex}`).replace('#include <fog_vertex>', '#include <fog_vertex>\n{ vec4 w4 = vec4(transformed, 1.);\n#ifdef USE_INSTANCING\n w4 = instanceMatrix * w4;\n#endif\n vWP = (modelMatrix * w4).xyz; }');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP; uniform vec3 uSun; uniform vec3 uFogWarm;').replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${fragment}`).replace('#include <fog_fragment>', '#ifdef USE_FOG\nfloat sa = pow(max(dot(normalize(vWP - cameraPosition), uSun), 0.), 5.); float ff = 1. - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth); gl_FragColor.rgb = mix(gl_FragColor.rgb, mix(fogColor, uFogWarm, sa), ff);\n#endif');
  }; m.customProgramCacheKey = () => key; return m;
}

export function makeCrowd(seats, U, uTime, low, muted = COATS) { // people with depth in front of the painted rows
  const box = (w, h, d, y, z = 0) => { const g = new THREE.BoxGeometry(w, h, d); g.translate(0, y, z); return g; }, merge = (gs) => { const p = [], n = [], ix = []; let k = 0; for (const g of gs) { p.push(...g.attributes.position.array); n.push(...g.attributes.normal.array); for (const i of g.index.array) ix.push(i + k); k = p.length / 3; g.dispose(); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); g.setIndex(ix); return g; };
  const body = merge([box(.44, .56, .25, .62), box(.38, .2, .5, .3, -.12)]), head = merge(low ? [box(.2, .25, .22, 1.04)] : [box(.2, .25, .22, 1.04), box(.23, .1, .25, 1.17, .02)]);
  const o = { head: 'uniform float uT;', vertex: 'float ph = fract(instanceMatrix[3].x * .37 + instanceMatrix[3].z * .71) * 6.283; transformed.y += max(0., sin(uT * 3.1 + ph)) * step(4.2, ph) * .16;', key: 'crowdman' }, UU = { ...U, uT: uTime }, out = [], M = new THREE.Matrix4(), Q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), V = new THREE.Vector3(), S = new THREE.Vector3(), C = new THREE.Color();
  for (const [g, cols] of [[body, muted], [head, SKIN]]) { const m = new THREE.InstancedMesh(g, warmFog(new THREE.MeshLambertMaterial(), UU, o), seats.length); seats.forEach(([x, y, z, yaw, r], i) => { const k = .92 + r * .16; M.compose(V.set(x, y + (r > .8 ? .3 : 0), z), Q.setFromAxisAngle(Y, yaw + (r - .5) * .5), S.set(k, k, k)); m.setMatrixAt(i, M); m.setColorAt(i, C.set(cols[(r * 977 | 0) % cols.length]).multiplyScalar(.85 + r * .3)); }); m.receiveShadow = false; m.computeBoundingSphere(); out.push(m); }
  return out;
}

// The city surface shader plus what a racing surface has: rubbered streaks, laying seams, small damp patches that catch the low sun.
export function raceMaterial(m) {
  const base = m.onBeforeCompile; m.onBeforeCompile = (s, r) => { base.call(m, s, r);
    s.fragmentShader = s.fragmentShader.replace('#include <lights_physical_fragment>', `{
      vec2 q = vU * vec2(lay == 0 ? 6. : 5.), fw = fwidth(q); float near = 1. - smoothstep(.1, .5, fw.y);
      float a = texture2D(uN, vec2(q.x * .0031, q.y * .047) + .37).r, b = texture2D(uN, q * vec2(.05, .13)).g, wetm = lay == 0 ? smoothstep(.55, .63, a * .82 + b * .18) : smoothstep(.57, .64, a * .82 + b * .18) * .6;
      float st = texture2D(uN, vec2(q.x * .0017, q.y * .33)).g, st2 = texture2D(uN, vec2(q.x * .006 + .5, q.y * .71)).g; if (lay == 0) diffuseColor.rgb *= mix(1., .62, smoothstep(.52, .66, st)) * mix(1., .84, smoothstep(.55, .7, st2) * near) * (.86 + .3 * texture2D(uN, q * .011).r);
      float seam = max(1. - smoothstep(.02, .02 + fw.x + .02, abs(fract(q.x / 41.99) - .5) * 41.99), 1. - smoothstep(.015, .015 + fw.y + .02, min(abs(q.y - 4.2), abs(q.y + 3.8)))); diffuseColor.rgb *= 1. - .45 * seam * near;
      diffuseColor.rgb *= mix(1., .6, wetm); roughnessFactor = mix(roughnessFactor * .92, .16, wetm * .85); normal = normalize(mix(normal, normalize((viewMatrix * vec4(cN, 0.)).xyz), wetm));
    }
    #include <lights_physical_fragment>`); };
  const k = m.customProgramCacheKey(); m.customProgramCacheKey = () => 'race' + k; return m;
}
