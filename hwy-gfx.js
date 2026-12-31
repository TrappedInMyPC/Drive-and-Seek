// Ten Lane Highway: chunked builder, road surface with its paint, signs, dusk sky, lamps and the traffic across the median.
import * as THREE from 'three';
import { rng } from './config.js?v=myb1pwkb';
import { L } from './city-tex.js?v=myb1pwkb';
import { Builder, freeBuf } from './city-gfx.js?v=myb1pwkb';
import { warmFog } from './track-gfx.js?v=myb1pwkb';
import * as M from './hwy-map.js?v=myb1pwkb';

export const CHUNK = 220, CHUNKS = M.LEN / CHUNK;
const lifted = new Map(), lift = (t = 0xffffff) => { let v = lifted.get(t); if (v === undefined) { const c = [[t >> 16 & 255, 1.2, 14], [t >> 8 & 255, 1.18, 12], [t & 255, 1.12, 8]].map(([q, k, a]) => Math.min(255, q * k + a | 0)); lifted.set(t, v = c[0] << 16 | c[1] << 8 | c[2]); } return v; };
export class HwyBuilder extends Builder { // everything is sorted into 220 m stretches of road, so far ones can be left out as a whole
  constructor(lvl) { super(lvl); this.sec = 0; this.kind = 'o'; this.isFine = false; this.swap = 0; }
  buf(x, z) { if (this.force) return super.buf(x, z); const k = (this.isFine ? 'f' : this.kind) + ':' + this.sec; let b = this.chunks.get(k); if (!b) { this.chunks.set(k, b = freeBuf()); b.sec = this.sec; b.kind = this.isFine ? 'f' : this.kind; } return b; }
  fine(fn) { const o = this.isFine; this.isFine = true; fn(); this.isFine = o; }
  opt(lay, o) { if (lay === L.brick) return { ...o, t: lift(o.t) }; return this.swap && (o.t === 0xffffff || o.t === undefined) && lay !== L.glassA ? { ...o, t: this.swap } : o; }
  quad(a, b, c, d, lay, uv, o = {}) { super.quad(a, b, c, d, lay, uv, this.opt(lay, o)); }
  poly(p, u, lay, o = {}) { super.poly(p, u, lay, this.opt(lay, o)); }
}

// asphalt with ten lanes painted by the shader: u and s in metres come in through the texture coordinates
export function roadMaterial(m) {
  const base = m.onBeforeCompile, key = m.customProgramCacheKey(); m.onBeforeCompile = (s, r) => { base.call(m, s, r);
    s.fragmentShader = s.fragmentShader.replace(/cPud = smoothstep\([^;]*;/, 'cPud = smoothstep(.60, .67, nn.r * .84 + fine * .16) * .85;').replace(/float damp = smoothstep\([^;]*;/, 'float damp = smoothstep(.42, .62, nn.r);').replace('#include <lights_physical_fragment>', `{
      vec2 q = vU * 6., fw = max(fwidth(q), vec2(1e-4)); float far = smoothstep(.6, 3., fw.y), a = abs(q.x);
      float lane = q.x / ${M.LANE_W} + 5., wear = .5 + .5 * cos((fract(lane) - .5) * 12.566); if (a < ${M.HALF_ROAD}) diffuseColor.rgb *= 1. - .20 * wear * (.5 + .8 * texture2D(uN, vec2(q.x * .05, q.y * .004)).r);
      diffuseColor.rgb *= .84 + .34 * texture2D(uN, vec2(q.x * .013, q.y * .0021)).g; float seam = 1. - smoothstep(.02, .03 + fw.y, abs(fract(q.y / 60.) - .5) * 60.); diffuseColor.rgb *= 1. - .35 * seam * (1. - far);
      float li = floor(lane + .5), dx = abs(lane - li) * ${M.LANE_W}, in1 = step(.5, li) * step(li, 9.5), ph = fract(q.y / 12.), dash = mix(smoothstep(.0, fw.y / 12. + .004, ph) * (1. - smoothstep(.25, .25 + fw.y / 12. + .004, ph)), .25, far);
      float hw = max(.085, fw.x * .5), ln = (1. - smoothstep(hw, hw + fw.x, dx)) * min(1., .085 / hw * 1.35) * in1 * dash; float ed = abs(a - ${M.HALF_ROAD}), el = (1. - smoothstep(hw, hw + fw.x, ed)) * min(1., .11 / hw * 1.35);
      float rb = step(20.3, a) * step(a, 20.75) * smoothstep(.35, .5, abs(fract(q.y / .3) - .5) * 2.) * (1. - smoothstep(.03, .12, fw.y)); diffuseColor.rgb *= 1. - .22 * rb;
      float worn = .72 + .5 * texture2D(uN, q * vec2(.31, .11)).g; vec3 pc = vec3(.72, .71, .66); vec3 ec = q.x < 0. ? vec3(.78, .50, .12) : pc; float pm = clamp(ln, 0., 1.) * min(worn, 1.); diffuseColor.rgb = mix(diffuseColor.rgb, pc, pm); diffuseColor.rgb = mix(diffuseColor.rgb, ec, el * min(worn, 1.)); totalEmissiveRadiance += (pc * pm + ec * el) * .055;
      float ey = (fract(q.y / 12.) - .62) * 12.; vec2 er = vec2(max(.04, fw.x * .6), max(.045, fw.y * .6)); float eye = (1. - smoothstep(er.x * .7, er.x, dx)) * in1 * (1. - smoothstep(er.y * .7, er.y, abs(ey))); float dist = length(vWP - cameraPosition); totalEmissiveRadiance += vec3(1., .86, .62) * eye * min(1., .045 / er.x) * min(1., .16 / er.y) * 2.6 * (1. - smoothstep(60., 420., dist));
    }
    #include <lights_physical_fragment>`); };
  m.customProgramCacheKey = () => 'hwyroad' + key; return m;
}
// small touches for everything else: no rain puddles on the land, finer goods in the shop windows
export function dryLand(m) { const base = m.onBeforeCompile, key = m.customProgramCacheKey(); m.onBeforeCompile = (s, r) => { base.call(m, s, r); s.fragmentShader = s.fragmentShader.replace(/cPud = smoothstep\([^;]*;/, 'cPud = 0.;').replace('f * vec2(12., 9.)', 'f * vec2(38., 17.)').replace('fwidth(vU) * vec2(12., 9.)', 'fwidth(vU) * vec2(38., 17.)').replace('vec2(hx * 11., hp.y * 5.)', 'vec2(hx * 27., hp.y * 9.)').replace('fh * vec2(11., 5.)', 'fh * vec2(27., 9.)'); }; m.customProgramCacheKey = () => 'hwydry' + key; return m; }

// ---- lettering ------------------------------------------------------------------------------------------------------------
const SANS = "'Barlow Condensed','Arial Narrow',Arial,sans-serif", SERIF = "Georgia,serif", GR = '#17503a', BL = '#1f4a78', W1 = '#f1efe6', AM = '#e3a92e', OR = '#d9772a';
const T = [ // key, text (| = new line), w, h, background, ink, style
  ['g1', 'Lower Quay|Harbour Tunnel', 384, 128, GR, W1, 'g'], ['g2', 'Long Mountain|Through Traffic', 384, 128, GR, W1, 'g'], ['g3', 'Maple Heights|EXIT 3', 384, 128, GR, W1, 'g'], ['g4', 'Dry Creek|EXIT 4', 384, 128, GR, W1, 'g'], ['g5', 'Pine Pass Overlook|EXIT 5', 384, 128, GR, W1, 'g'], ['g6', 'Halfway Services|EXIT 1', 384, 128, BL, W1, 'g'], ['g7', 'Undercroft|EXIT 2', 384, 128, GR, W1, 'g'], ['g8', 'Everywhere Else|Keep Going', 384, 128, GR, W1, 'g'], ['g9', 'TOLL PLAZA|All Lanes  1 km', 384, 128, BL, W1, 'g'], ['g10', 'TUNNEL|Headlights On', 384, 128, BL, W1, 'g'],
  ['exit', 'EXIT', 192, 96, GR, W1, 'g'], ['arrow', '', 96, 96, GR, W1, 'arrow'], ['vms1', 'ROADWORKS AHEAD|KEEP LEFT', 384, 112, '#0e1012', '#ffb13a', 'led'], ['vms2', 'WHAT IS THAT|IN YOUR MIRROR', 384, 112, '#0e1012', '#ffb13a', 'led'], ['vms3', 'BLUE CARS|LAST SEEN AHEAD', 384, 112, '#0e1012', '#ffb13a', 'led'], ['works', 'ROAD CLOSED', 256, 64, OR, '#1c1a16', 'b'], ['worksjump', 'FLYOVER UNFINISHED', 320, 64, OR, '#1c1a16', 'b'], ['chev', '', 128, 64, AM, '#1c1a16', 'chev'], ['stripe', '', 128, 32, W1, '#b8442c', 'stripe'],
  ['tunnel', 'LONG MOUNTAIN TUNNEL', 768, 72, '#8f8a7e', '#2b2a28', 's'], ['sos', 'SOS', 64, 64, '#c9542c', W1, 'b'], ['door', 'EXIT', 64, 64, '#1c7a4a', W1, 'b'], ['toll', 'TOLL', 128, 48, '#1d2124', '#8fe07a', 'led'], ['tollname', 'HALF MOON TOLL PLAZA', 512, 56, '#20313a', W1, 'b'], ['open', '', 48, 48, '#0e1012', '#7be36a', 'down'],
  ['fuel', 'LAST GASP', 320, 64, '#24474d', W1, 'b'], ['prices', 'LAST GASP|UNLEADED 189.9|DIESEL 194.9|HOPE 0.00', 192, 256, '#24474d', '#ffd98a', 'b'], ['diner', 'THE GREASY SPOON', 384, 72, '#7a2f2a', '#ffe2ae', 'i'], ['shop', 'SNACKS & REGRETS', 320, 56, '#3a4a40', W1, 'b'], ['truck', 'LORRY PARK', 256, 56, BL, W1, 'b'], ['motel', 'MOTEL|VACANCY', 128, 256, '#2b2f38', '#ff9a6a', 'b'],
  ['ad0', 'TUMBLEDOWN TYRES|Probably Round', 512, 192, '#23282a', '#f0b429', 'b'], ['ad1', 'SLOW LEAK RADIATORS|You Will Be Back', 512, 192, '#3b4a44', '#ece4d0', 'b'], ['ad2', 'GRAVEL SOUP|It Is Soup', 512, 192, '#6a5a3c', '#f4e4bc', 'i'], ['ad3', 'DUSTBOWL COLA|Now Mostly Liquid', 512, 192, '#5a2f2a', '#f0dfb8', 'i'], ['ad4', 'LOST? SO IS EVERYONE|Maps  Mile 4', 512, 192, '#d9d2bd', '#2f4a42', 's'], ['ad5', 'MIDNIGHT TOWING|We Already Have It', 512, 192, '#15191d', '#9fc4d0', 'b'], ['ad6', 'BARN SALE|Barn Not Included', 512, 192, '#b9a878', '#3a2720', 's'], ['ad7', 'WIDE LOAD PIES|Exit 1', 512, 192, '#c98a3a', '#2a1f18', 'i'],
  ['yard', 'SECOND CHANCE SALVAGE', 384, 64, '#5b3b2c', '#f0dfb8', 'b'], ['farm', 'DRY CREEK FARM', 256, 56, '#e4dcc6', '#4a3a2c', 's'], ['look', 'PINE PASS OVERLOOK', 320, 56, '#4a3626', '#e8d8b0', 's'], ['leap', 'DO NOT JUMP', 256, 56, AM, '#1c1a16', 'b'], ['maple', 'MAPLE HEIGHTS|A Quiet Community', 256, 96, '#3c5240', '#ece4d0', 's'], ['under', 'UNDERCROFT PARKING', 320, 56, BL, W1, 'b'], ['height', 'MAX 4.4 m', 160, 48, AM, '#1c1a16', 'b'], ['ped', 'KEEP OUT', 128, 48, '#d9d2bd', '#8a3a2c', 'b'],
  ...Array.from({ length: 10 }, (_, i) => ['m' + (i + 1), 'MILE|' + (i + 1), 64, 80, GR, W1, 'g']), ['blank', '', 32, 32, '#8f8d86', '#000', 'b'],
];
const W = 1024, pack = () => { const r = {}; let x = 0, y = 0, h = 0; for (const t of [...T].sort((a, b) => b[3] - a[3] || b[2] - a[2])) { if (x + t[2] > W) { x = 0; y += h; h = 0; } r[t[0]] = [x, y, t[2], t[3]]; x += t[2]; h = Math.max(h, t[3]); } return [r, y + h]; };
export function makeSigns(q) {
  const [rect, H0] = pack(), H = Math.ceil(H0 / 256) * 256, uv = {}, e = 1.2; for (const k in rect) { const [x, y, w, h] = rect[k]; uv[k] = [(x + e) / W, 1 - (y + h - e) / H, (x + w - e) / W, 1 - (y + e) / H]; } const out = { uv, rect }; if (typeof document === 'undefined') return out;
  const s = q === 'low' ? 1 : 1.5, mk = () => { const c = document.createElement('canvas'); c.width = W * s; c.height = H * s; const g = c.getContext('2d'); g.scale(s, s); g.textAlign = 'center'; g.textBaseline = 'middle'; return [c, g]; }, [c, g] = mk(), [c2, g2] = mk(), R = rng(41); g2.fillStyle = '#000'; g2.fillRect(0, 0, W, H);
  for (const [k, text, w, h, bg, ink, st] of T) { const [x, y] = rect[k]; for (const [G, glow] of [[g, 0], [g2, 1]]) { G.save(); G.beginPath(); G.rect(x, y, w, h); G.clip(); if (!glow) { G.fillStyle = bg; G.fillRect(x, y, w, h); } else if (st === 'g') { G.fillStyle = bg; G.globalAlpha = .55; G.fillRect(x, y, w, h); G.globalAlpha = .8; } else if (st !== 'led' && st !== 'down') G.globalAlpha = /^(fuel|prices|diner|motel|shop|ad)/.test(k) ? .55 : .12;
      G.fillStyle = G.strokeStyle = ink; if (/^(fuel|prices|diner|motel|shop|ad)/.test(k) && glow) { G.save(); G.globalAlpha = .28; G.fillStyle = bg; G.fillRect(x, y, w, h); G.restore(); }
      if (st === 'arrow' || st === 'down') { G.lineWidth = w * .12; G.beginPath(); const cx = x + w / 2, a = st === 'down' ? 1 : 1; G.moveTo(cx, y + h * .14); G.lineTo(cx, y + h * .8 * a); G.moveTo(cx - w * .27, y + h * .52); G.lineTo(cx, y + h * .82); G.lineTo(cx + w * .27, y + h * .52); G.stroke(); }
      else if (st === 'chev') { for (let i = -1; i < 5; i++) { const a = x + i * 42; G.beginPath(); G.moveTo(a, y); G.lineTo(a + 20, y); G.lineTo(a + 46, y + h / 2); G.lineTo(a + 20, y + h); G.lineTo(a, y + h); G.lineTo(a + 26, y + h / 2); G.fill(); } }
      else if (st === 'stripe') { for (let i = -1; i < 6; i++) { G.beginPath(); G.moveTo(x + i * 32, y + h); G.lineTo(x + i * 32 + 16, y + h); G.lineTo(x + i * 32 + 48, y); G.lineTo(x + i * 32 + 32, y); G.fill(); } }
      else { const ls = text.split('|'), lh = h / ls.length; if (st === 'g' && h > 70) { G.lineWidth = 3; G.beginPath(); G.roundRect(x + 5, y + 5, w - 10, h - 10, 9); G.stroke(); } else if (st === 'b' && h > 60 && w > 100) { G.lineWidth = 2; G.strokeRect(x + 5, y + 5, w - 10, h - 10); }
        ls.forEach((l, i) => { const small = i > 0 && /^ad/.test(k), f = Math.min(lh * (ls.length > 1 ? .74 : .78), 92) * (small ? .58 : 1); G.font = `${st === 'i' ? 'italic ' : ''}${st === 'led' ? 700 : st === 's' ? 600 : 700} ${f}px ${st === 's' || st === 'i' ? SERIF : SANS}`; G.fillText(l, x + w / 2, y + lh * (i + .54), w - 26); }); if (st === 'led') { G.globalAlpha = 1; G.fillStyle = 'rgba(0,0,0,.5)'; for (let i = 0; i < w; i += 4) G.fillRect(x + i, y, 1.2, h); for (let i = 0; i < h; i += 4) G.fillRect(x, y + i, w, 1.2); } }
      if (!glow) for (let i = 0; i < w / 16; i++) { G.fillStyle = `rgba(40,34,28,${R() * .1})`; G.fillRect(x + R() * w, y, 1 + R() * 4, h * (.3 + R() * .7)); } G.restore(); } }
  const tx = (cv) => { const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = q === 'low' ? 4 : 8; return t; }; out.tex = tx(c); out.glow = tx(c2); return out;
}
export const signMaterial = (signs, U) => warmFog(new THREE.MeshStandardMaterial({ map: signs.tex, emissiveMap: signs.glow, emissive: 0xffffff, emissiveIntensity: 1.15, roughness: .55, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }), U);

// ---- sky: the last ten minutes of sunlight ---------------------------------------------------------------------------------------
export function makeSky(sun) {
  const mat = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: { sun: { value: sun }, disc: { value: 1 } }, vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `varying vec3 d; uniform vec3 sun; uniform float disc;
    float h(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
    float n(vec2 p, float P){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); vec2 a = vec2(mod(i.x, P), i.y), b = vec2(mod(i.x + 1., P), i.y), o = vec2(0, 1); return mix(mix(h(a), h(b), f.x), mix(h(a + o), h(b + o), f.x), f.y); }
    float fb(vec2 p, float P){ float a = .5, s = 0.; for (int i = 0; i < 6; i++) { s += a * n(p, P); p = p * 2. + vec2(0., 1.7); P *= 2.; a *= .5; } return s; }
    void main(){ vec3 r = normalize(d); float y = r.y, s = max(dot(r, sun), 0.), az = max(dot(normalize(r.xz + 1e-5), normalize(sun.xz)), 0.), an = max(-dot(normalize(r.xz + 1e-5), normalize(sun.xz)), 0.);
      vec3 top = vec3(.022, .050, .145), mid = vec3(.105, .155, .32), low = mix(vec3(.36, .27, .37), vec3(1.05, .52, .30), az * az), hor = mix(vec3(.30, .26, .38), vec3(1.75, .74, .24), pow(az, 2.6)); vec3 c = mix(mid, top, smoothstep(.16, .85, y)); c = mix(low, c, smoothstep(.03, .36, y)); c = mix(hor, c, smoothstep(-.01, .16, y)); c += vec3(.16, .08, .10) * an * smoothstep(.02, .10, y) * smoothstep(.30, .12, y);
      c += vec3(1.4, .50, .14) * pow(s, 7.) * .55 + vec3(1.8, .8, .3) * pow(s, 70.) * .8; float a = atan(r.z, r.x) / 6.2831853 + .5;
      if (y > 0.) { vec2 q = vec2(a * 10., y * 13.); float k = fb(q + vec2(0., 5.), 10.) + .30 * fb(vec2(a * 5., y * 34. + 2.), 5.); float cl = smoothstep(.60, .84, k) * smoothstep(.02, .09, y) * smoothstep(.75, .25, y), e = fb(q + vec2(0., 5.32), 10.) + .30 * fb(vec2(a * 5., y * 34. + 2.3), 5.); float under = clamp((k - e) * 3.4 + .45, 0., 1.);
        c = mix(c, mix(vec3(.11, .11, .19), mix(vec3(.62, .30, .33), vec3(2.3, .82, .28), az), under * (.35 + .65 * az)), cl * .9); vec2 g = vec2(a * 900., y * 420.); float st = step(.9965, h(floor(g))) * smoothstep(.35, .7, y) * (1. - cl); vec2 f = fract(g) - .5; c += st * vec3(.8, .85, 1.) * (1. - smoothstep(.0, .3, length(f))) * 1.2; }
      float r1 = .018 + .075 * fb(vec2(a * 14., 3.), 14.) , r2 = -.004 + .060 * fb(vec2(a * 31., 8.), 31.); vec3 haze = mix(vec3(.20, .18, .27), vec3(1.0, .46, .20), az * az); c = mix(c, haze * .62, (1. - smoothstep(-.0005, .0035, y - r1)) * .9); c = mix(c, haze * .36, (1. - smoothstep(-.0005, .003, y - r2))); c = mix(c, vec3(.050, .048, .060) + vec3(.10, .045, .02) * az, (1. - smoothstep(-.06, .0, y))); if (disc > .5) c = mix(c, mix(vec3(.175, .165, .235), vec3(.72, .36, .19), pow(az, 4.)), (1. - smoothstep(-.02, .010, y)));
      c += disc * (vec3(46., 19., 6.) * smoothstep(.99966, .9999, s) + vec3(2.4, 1., .35) * pow(s, 700.)); gl_FragColor = vec4(c, 1.); }` });
  return new THREE.Mesh(new THREE.SphereGeometry(10, 48, 32), mat);
}

// soft light round every lamp: p = [x,y,z, size, r,g,b]
export function makeGlow(list, low) {
  const n = list.length, p = new Float32Array(n * 3), a = new Float32Array(n * 4); list.forEach((q, i) => { p.set(q.slice(0, 3), i * 3); a.set(q.slice(3, 7), i * 4); }); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('a', new THREE.BufferAttribute(a, 4)); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
  const m = new THREE.Points(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { h: { value: 700 } }, vertexShader: 'attribute vec4 a; uniform float h; varying vec3 c; void main(){ vec4 q = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * q; float d = -q.z; float s = h * a.x / max(d, .1); gl_PointSize = clamp(s, 2.2, 160.); c = a.yzw * exp(-d * d * 1.6e-6) * min(1., s / 2.2) * smoothstep(1., 5., d); }', fragmentShader: `varying vec3 c; void main(){ float r = length(gl_PointCoord - .5) * 2.; if (r > 1.) discard; float k = pow(max(0., 1. - r), 2.6) * .55 + (1. - smoothstep(.05, .22, r)); gl_FragColor = vec4(c * k, 1.); }` })); m.renderOrder = 5; m.frustumCulled = false; m.onBeforeRender = (r, s, cam) => { m.material.uniforms.h.value = r.getDrawingBufferSize(V2).y / (2 * Math.tan(cam.fov * Math.PI / 360)); }; void low; return m;
}
const V2 = new THREE.Vector2();

// the other carriageway: lights coming the other way, with a dark car body under each pair. Scenery only.
export class Oncoming {
  constructor(root, mat, q, seed) {
    this.n = q === 'low' ? 46 : q === 'med' ? 80 : 130; const R = rng(seed + 5), B = new Builder(0); B.force = freeBuf(); const o = (t, l = L.paint) => ({ L: l, t, solid: false, skip: 'b' }); B.box(-.9, .35, -2.1, .9, .95, 2.1, o(0xffffff)); B.box(-.78, .95, -1, .78, 1.45, 1.5, o(0x22262b, L.metal)); for (const s of [-1, 1]) { B.box(s * .62 - .2, .6, -2.16, s * .62 + .2, .82, -2.08, { L: L.lamp, t: 0xfff0d2, lamp: 2, solid: false, skip: '' }); B.box(s * .66 - .18, .62, 2.08, s * .66 + .18, .8, 2.14, { L: L.lamp, t: 0xff2a14, lamp: 1.4, solid: false, skip: '' }); }
    this.mesh = new THREE.InstancedMesh(B.force.geometry(), mat, this.n); this.mesh.frustumCulled = false; this.mesh.castShadow = false; this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); const C = [0x9a9c9a, 0x33383c, 0xb9ad94, 0x4c5a5c, 0x6d6254, 0xd2cfc6]; this.cars = Array.from({ length: this.n }, (_, i) => { const l = i % 6, bus = R() < .16; this.mesh.setColorAt(i, new THREE.Color(C[R() * 6 | 0])); return { off: R() * 1400, u: -31 - l * 5.6, v: 40 - l * 2.6, bus }; }); root.add(this.mesh);
    this.pt = makeGlow(this.cars.flatMap(() => [[0, 0, 0, 1.5, 1.3, 1.12, .8], [0, 0, 0, 1.5, 1.3, 1.12, .8]])); root.add(this.pt); this.M = new THREE.Matrix4(); this.Q = new THREE.Quaternion(); this.P = new THREE.Vector3(); this.S = new THREE.Vector3(); this.E = new THREE.Vector3(0, 1, 0); this.f = {}; this.t = 0;
  }
  update(dt, s0) { // a moving window of traffic round the camera
    this.t += dt; const W = 1400, a = this.pt.geometry.attributes.position, far = 1e4; this.cars.forEach((c, i) => { const s = s0 - 500 + ((c.off - this.t * c.v - s0) % W + W) % W, w = M.wrap(s), hid = w > M.TUNNEL.s0 - 4 && w < M.TUNNEL.s1 + 4; const f = M.frame(w, this.f), k = hid ? 0 : 1; this.P.set(f.x + f.rx * c.u, hid ? -far : f.y + f.bank * c.u, f.z + f.rz * c.u); this.S.set(c.bus ? 1.35 : 1, c.bus ? 2.1 : 1, c.bus ? 2.2 : 1).multiplyScalar(k || .001); this.Q.setFromAxisAngle(this.E, f.yaw + Math.PI); this.mesh.setMatrixAt(i, this.M.compose(this.P, this.Q, this.S)); const l = c.bus ? 4.7 : 2.2; for (const e of [0, 1]) { const o = c.u + (e ? .62 : -.62); a.setXYZ(i * 2 + e, f.x - f.hx * l + f.rx * o, this.P.y + (c.bus ? 1.2 : .72), f.z - f.hz * l + f.rz * o); } }); a.needsUpdate = true; this.mesh.instanceMatrix.needsUpdate = true; }
  dispose() { this.mesh.dispose(); }
}
