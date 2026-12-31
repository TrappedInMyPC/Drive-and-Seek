// Effects and chase camera. Particles are simulated in the vertex shader: the CPU only writes a
// particle once, when it is born, so a street full of smoke costs one draw call and no per-frame work.
import * as THREE from 'three';
import { GROUPS, clamp, damp, lerp } from './config.js?v=mybxdgom';
import { viewPoints } from './vehicle-body.js?v=mybxdgom';

const REDUCED = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
const COUNTS = {
  low: { soft: 170, spark: 130, chips: 48, skid: 420, decal: 14, rate: 0.5 },
  med: { soft: 260, spark: 170, chips: 72, skid: 900, decal: 24, rate: 0.75 },
  high: { soft: 520, spark: 340, chips: 120, skid: 1800, decal: 40, rate: 1 },
};
const rnd = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));
const srgb = (hex) => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };

/* ------------------------------------------------------------------ particle pool */

const STRIDE = 20;
class Pool {
  constructor(count, material, order) {
    this.count = count; this.next = 0; this.until = 0; this.lo = 1e9; this.hi = -1;
    this.data = new Float32Array(count * STRIDE);
    for (let i = 0; i < count; i++) { this.data[i * STRIDE + 3] = -100; this.data[i * STRIDE + 7] = 0.01; }
    const buf = this.buf = new THREE.InstancedInterleavedBuffer(this.data, STRIDE, 1);
    buf.setUsage(THREE.DynamicDrawUsage);
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    ['aP', 'aV', 'aC', 'aM', 'aE'].forEach((n, i) => g.setAttribute(n, new THREE.InterleavedBufferAttribute(buf, 4, i * 4)));
    g.instanceCount = count;
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = order; this.mesh.visible = false;
    this.mesh.matrixAutoUpdate = false;
  }
  /** position, velocity, life, colour+alpha, size from -> to, drag, gravity, kind/light, ground height */
  add(t, px, py, pz, vx, vy, vz, life, r, g, b, a, s0, s1, drag, grav, k, ground) {
    const i = this.next; this.next = (i + 1) % this.count;
    const d = this.data, o = i * STRIDE;
    d[o] = px; d[o + 1] = py; d[o + 2] = pz; d[o + 3] = t;
    d[o + 4] = vx; d[o + 5] = vy; d[o + 6] = vz; d[o + 7] = life;
    d[o + 8] = r; d[o + 9] = g; d[o + 10] = b; d[o + 11] = a;
    d[o + 12] = s0; d[o + 13] = s1; d[o + 14] = Math.max(0.05, drag); d[o + 15] = grav;
    d[o + 16] = k; d[o + 17] = ground; d[o + 18] = Math.random() * 6.283; d[o + 19] = Math.random();
    if (i < this.lo) this.lo = i;
    if (i > this.hi) this.hi = i;
    if (t + life > this.until) this.until = t + life;
  }
  flush(t) {
    this.mesh.visible = t < this.until;
    if (this.hi < 0) return;
    this.buf.addUpdateRange(this.lo * STRIDE, (this.hi - this.lo + 1) * STRIDE);
    this.buf.needsUpdate = true;
    this.lo = 1e9; this.hi = -1;
  }
}

const MOVE = /* glsl */`
  uniform float uT;
  attribute vec4 aP, aV, aC, aM, aE;
  vec3 at(float t) {
    vec3 p = aP.xyz + aV.xyz * (1.0 - exp(-aM.z * t)) / aM.z;
    p.y += 0.5 * aM.w * t * t;
    float under = aE.y - p.y;
    if (under > 0.0) p.y = aE.y + under * 0.32 * exp(-under * 0.6);   // skip off the ground
    return p;
  }`;

const softVert = /* glsl */`
  #include <common>
  #include <fog_pars_vertex>
  ${MOVE}
  varying vec2 vUv; varying vec4 vC; varying vec3 vOff; varying float vLit, vR, vH;
  void main() {
    float t = uT - aP.w, k = t / aV.w;
    if (k < 0.0 || k >= 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vC = vec4(0.0); return; }
    vec4 mvPosition = viewMatrix * vec4(at(t), 1.0);
    float size = mix(aM.x, aM.y, 1.0 - (1.0 - k) * (1.0 - k));
    float a = aE.z + (aE.w - 0.5) * t * 1.2, c = cos(a), s = sin(a);
    vUv = mat2(c, s, -s, c) * position.xy;
    vR = aE.w;
    vOff = vec3(position.xy, 0.0);
    mvPosition.xy += position.xy * size;
    vH = dot(viewMatrix[1].xy, position.xy) * size + at(t).y - aE.y;      // height above ground, so puffs melt into it
    float near = smoothstep(0.7, 3.2, -mvPosition.z);
    vC = vec4(aC.rgb, aC.a * near * min(1.0, k * 9.0) * pow(1.0 - k, 1.35));
    vLit = aE.x;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }`;
const softFrag = /* glsl */`
  #include <common>
  #include <fog_pars_fragment>
  uniform sampler2D uNoise; uniform vec3 uSunV, uSun, uSky;
  varying vec2 vUv; varying vec4 vC; varying vec3 vOff; varying float vLit, vR, vH;
  void main() {
    float r = length(vUv);
    if (r > 1.0 || vC.a < 0.004) discard;
    float n = texture2D(uNoise, vUv * 0.23 + vR * 7.3).r * 0.65 + texture2D(uNoise, vUv * 0.55 - vR * 3.1).r * 0.35;
    float d = smoothstep(1.0, 0.15, r + (n - 0.5) * 0.95) * smoothstep(1.0, 0.75, r) * smoothstep(-0.12, 0.45, vH);
    if (d < 0.01) discard;
    vec3 nrm = normalize(vec3(vOff.xy + (n - 0.5) * 0.7, 0.75));
    float wrap = max(0.0, dot(nrm, uSunV) * 0.6 + 0.4);
    float through = pow(max(0.0, -uSunV.z), 3.0) * (1.0 - d * 0.6);
    vec3 col = vC.rgb * (uSky + uSun * vLit * (wrap + through * 1.3));
    gl_FragColor = vec4(col, vC.a * d);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }`;

const sparkVert = /* glsl */`
  ${MOVE}
  varying vec2 vUv; varying vec4 vC; varying float vK, vAge;
  void main() {
    float t = uT - aP.w, k = t / aV.w;
    if (k < 0.0 || k >= 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    vUv = position.xy; vK = aE.x; vAge = k;
    float fade = 1.0 - k * k;
    vec4 a = viewMatrix * vec4(at(t), 1.0);
    float size = mix(aM.x, aM.y, k);
    if (aE.x < 0.5) {                                     // streak along the motion
      vec4 b = viewMatrix * vec4(at(max(0.0, t - 0.045)), 1.0);
      vec2 dir = a.xy / -a.z - b.xy / -b.z;
      float l = length(dir); dir = l > 1e-5 ? dir / l : vec2(0.0, 1.0);
      float w = max(size, -a.z * 0.0011);                 // never thinner than about a pixel
      vec4 c = position.y > 0.0 ? a : b;
      c.xy += vec2(dir.y, -dir.x) * position.x * w + dir * position.y * w;
      a = c;
    } else {
      float r = aE.z + (aE.x > 1.5 ? t * 0.6 * step(2.5, aE.x) : t * 2.0), cs = cos(r), sn = sin(r);
      a.xy += mat2(cs, sn, -sn, cs) * position.xy * size;
      if (aE.x < 1.5) fade *= 0.35 + 0.65 * abs(sin(t * 17.0 + aE.z * 5.0));
    }
    vC = vec4(aC.rgb * aC.a, fade);
    gl_Position = projectionMatrix * a;
  }`;
const sparkFrag = /* glsl */`
  #include <common>
  uniform sampler2D uNoise;
  varying vec2 vUv; varying vec4 vC; varying float vK, vAge;
  void main() {
    float m;
    if (vK < 0.5) { m = (1.0 - vUv.x * vUv.x) * (0.25 + 0.75 * smoothstep(-1.0, 0.8, vUv.y)); }
    else if (vK < 1.5) { vec2 q = abs(vUv); m = max(0.0, 1.0 - length(vUv)); m = m * m * 0.8 + 0.05 * m / (q.x * q.y * 40.0 + 0.05); }
    else if (vK > 2.5) {                                  // rolling fire: burns away from the edges as it ages
      float r = length(vUv), n = texture2D(uNoise, vUv * 0.21 + vAge * 0.12 + vK * 3.7).r * 0.6 + texture2D(uNoise, vUv * 0.5 - vK * 5.1).r * 0.4;
      float heat = (1.0 - r) * 1.25 + (n - 0.5) * 1.5 - vAge * 1.15;
      if (r > 1.0 || heat < 0.0) discard;
      vec3 c = mix(vec3(0.55, 0.045, 0.004), vec3(1.5, 0.42, 0.05), smoothstep(0.02, 0.3, heat));
      c = mix(c, vec3(2.4, 1.55, 0.7), smoothstep(0.42, 0.95, heat));
      gl_FragColor = vec4(c * smoothstep(0.0, 0.1, heat) * smoothstep(1.0, 0.8, r) * vC.a * vC.r * 0.62, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      return;
    }
    else { m = max(0.0, 1.0 - length(vUv)); m *= m; }
    vec3 hot = mix(vC.rgb, vC.rgb * vec3(1.0, 0.35, 0.08), vK < 0.5 || vK > 1.5 ? smoothstep(0.15, 0.9, vAge) : 0.0);
    gl_FragColor = vec4(hot * m * vC.a, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

const skidVert = /* glsl */`
  #include <common>
  #include <fog_pars_vertex>
  attribute vec4 aS;                                      // across, along, strength, birth
  uniform float uT, uLife;
  varying vec2 vUv; varying float vA;
  void main() {
    vUv = aS.xy;
    vA = aS.z * (1.0 - smoothstep(uLife * 0.6, uLife, uT - aS.w));
    vec4 mvPosition = viewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }`;
const skidFrag = /* glsl */`
  #include <common>
  #include <fog_pars_fragment>
  uniform sampler2D uNoise;
  varying vec2 vUv; varying float vA;
  void main() {
    float e = 1.0 - abs(vUv.x);
    float ribs = 0.78 + 0.22 * smoothstep(0.25, 0.6, abs(fract(vUv.x * 2.0 + 0.5) - 0.5) * 2.0);
    float n = texture2D(uNoise, vec2(vUv.x * 0.12, vUv.y * 0.35)).r;
    float a = vA * smoothstep(0.0, 0.3, e) * ribs * (0.55 + 0.6 * n);
    #ifdef USE_FOG
      #ifdef FOG_EXP2
        a *= exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
      #else
        a *= 1.0 - smoothstep(fogNear, fogFar, vFogDepth);
      #endif
    #endif
    if (a < 0.01) discard;
    gl_FragColor = vec4(0.012, 0.012, 0.014, min(a, 0.86));
    #include <colorspace_fragment>
  }`;

const flameVert = /* glsl */`
  attribute vec2 aF;                                      // strength, seed
  varying vec2 vUv; varying vec2 vF;
  void main() {
    vUv = uv; vF = aF;
    gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position, 1.0);
  }`;
const flameFrag = /* glsl */`
  #include <common>
  uniform float uT; uniform sampler2D uNoise;
  varying vec2 vUv; varying vec2 vF;
  void main() {
    float y = vUv.y, x = abs(vUv.x - 0.5) * 2.0;
    float n = texture2D(uNoise, vec2(vUv.x * 0.35 + vF.y, y * 0.45 - uT * 2.3)).r;
    float w = (1.0 - y) * (0.55 + 0.45 * smoothstep(0.0, 0.18, y));
    float m = smoothstep(w, w * 0.1, x + (n - 0.45) * 0.8 * y) * smoothstep(1.0, 0.35, y + (n - 0.5) * 0.7);
    vec3 c = mix(vec3(1.0, 0.74, 0.4) * 2.1, vec3(1.0, 0.27, 0.04) * 1.15, smoothstep(0.04, 0.5, y + x * 0.35));
    c = mix(vec3(0.4, 0.55, 1.0) * 0.9, c, smoothstep(0.0, 0.14, y));
    gl_FragColor = vec4(c * m * vF.x, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

const decalVert = /* glsl */`
  #include <common>
  #include <fog_pars_vertex>
  attribute vec4 iPos, iNor, iFx;                         // xyz+size, normal+spin, birth, life, kind, seed
  uniform float uT;
  varying vec2 vUv; varying float vAge, vKind, vSeed;
  void main() {
    float age = uT - iFx.x;
    vAge = age / iFx.y; vKind = iFx.z; vSeed = iFx.w; vUv = position.xy;
    if (vAge < 0.0 || vAge >= 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    vec3 n = iNor.xyz, u = normalize(cross(n, abs(n.z) > 0.9 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 0.0, 1.0))), v = cross(n, u);
    float c = cos(iNor.w), s = sin(iNor.w), k = vKind > 1.5 ? 1.0 : min(1.0, 0.45 + age * 5.0);
    vec2 q = mat2(c, s, -s, c) * position.xy * iPos.w * k;
    vec4 mvPosition = viewMatrix * vec4(iPos.xyz + n * 0.03 + u * q.x + v * q.y, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }`;
const decalFrag = /* glsl */`
  #include <common>
  #include <fog_pars_fragment>
  uniform sampler2D uNoise;
  varying vec2 vUv; varying float vAge, vKind, vSeed;
  void main() {
    float r = length(vUv);
    if (r > 1.0) discard;
    float a = atan(vUv.y, vUv.x), fade = 1.0 - smoothstep(0.7, 1.0, vAge);
    float n = texture2D(uNoise, vUv * 0.3 + vSeed * 9.0).r;
    vec4 c;
    if (vKind < 0.5) {                                    // splash: lobes thrown outwards plus loose drops
      float lobe = texture2D(uNoise, vec2(a * 0.32, vSeed * 5.0)).r;
      float body = smoothstep(0.05, -0.02, r - (0.22 + 0.62 * lobe * lobe + 0.12 * (n - 0.5)));
      vec2 g = vUv * 6.0, id = floor(g); vec2 o = fract(sin(vec2(dot(id, vec2(12.9, 78.2)), dot(id, vec2(39.3, 11.1))) + vSeed) * 43758.5);
      float drop = smoothstep(0.02, -0.03, length(fract(g) - 0.3 - o * 0.4) - 0.17 * o.x) * step(0.45, o.y);
      float m = max(body, drop * smoothstep(1.0, 0.7, r));
      c = vec4(mix(vec3(0.16, 0.006, 0.008), vec3(0.075, 0.003, 0.005), smoothstep(0.3, 0.8, n)), m * 0.86 * fade);
    } else if (vKind < 1.5) {                             // scorch
      float m = smoothstep(1.0, 0.2, r + (n - 0.5) * 0.7);
      c = vec4(vec3(0.006), m * 0.88 * fade);
    } else {                                              // light thrown on the ground by a blast
      float m = (1.0 - r); c = vec4(2.6, 1.05, 0.3, m * m * 0.75 * (1.0 - vAge) * (1.0 - vAge));
    }
    #ifdef USE_FOG
      #ifdef FOG_EXP2
        c.a *= exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
      #else
        c.a *= 1.0 - smoothstep(fogNear, fogFar, vFogDepth);
      #endif
    #endif
    if (c.a < 0.01) discard;
    gl_FragColor = c;
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

function noiseTexture() {
  const n = 64, out = new Uint8Array(n * n * 4);
  const layer = (cells) => {
    const g = Float32Array.from({ length: cells * cells }, () => Math.random());
    return (x, y) => {
      const fx = (x / n) * cells, fy = (y / n) * cells, ix = fx | 0, iy = fy | 0;
      let u = fx - ix, v = fy - iy; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
      const at = (a, b) => g[((b % cells) * cells) + (a % cells)];
      return lerp(lerp(at(ix, iy), at(ix + 1, iy), u), lerp(at(ix, iy + 1), at(ix + 1, iy + 1), u), v);
    };
  };
  const a = layer(5), b = layer(11), c = layer(23);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const v = clamp((a(x, y) * 0.5 + b(x, y) * 0.32 + c(x, y) * 0.18 - 0.5) * 1.7 + 0.5, 0, 1) * 255;
    const o = (y * n + x) * 4; out[o] = out[o + 1] = out[o + 2] = v; out[o + 3] = 255;
  }
  const t = new THREE.DataTexture(out, n, n);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.needsUpdate = true;
  return t;
}

/* ------------------------------------------------------------------ FX */

const C = {
  tyre: srgb(0xcfcac4), dust: srgb(0xa8937a), engine: srgb(0x6b6a6c), black: srgb(0x2c2b2d), mist: srgb(0xb9c3cc), steam: srgb(0xdfe3e6), splash: srgb(0xa81016),
  chips: [0x3a3d42, 0x6d7278, 0xa5abb1, 0x24262a].map(srgb), glass: [0xbfd6d8, 0xe6f1f1, 0x8fb0b5].map(srgb),
  flecks: [0xffc928, 0xf4efe6, 0xe5262b, 0x1f6bff, 0xffc928].map(srgb),
};
const MAX_FLAMES = 32;
let liveCam = null;                                         // the last chase camera made, so blasts can shake it
const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3(), up = new THREE.Vector3();
const m1 = new THREE.Matrix4(), q1 = new THREE.Quaternion(), e1 = new THREE.Euler(), one = new THREE.Vector3();

export class FX {
  constructor(ctx, city) {
    this.ctx = ctx; this.city = city; ctx.fx = this;
    const n = this.n = COUNTS[ctx.quality] || COUNTS.med;
    this.t = 1; this.gore = 'red'; this.cars = new Map(); this.camPos = new THREE.Vector3();
    this.ray = new ctx.RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
    this.root = new THREE.Group(); this.root.name = 'fx';
    ctx.scene.add(this.root);
    const noise = this.noise = noiseTexture();
    this.sun = (city?.sunDir ? city.sunDir.clone() : new THREE.Vector3(0.5, 0.35, 0.4)).normalize();

    const uT = this.uT = { value: 1 }, uNoise = { value: noise };
    const fogged = (u) => ({ ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...u });
    this.sunV = new THREE.Vector3();
    const soft = new THREE.ShaderMaterial({
      vertexShader: softVert, fragmentShader: softFrag, transparent: true, depthWrite: false, fog: true,
      uniforms: fogged({
        uT, uNoise, uSunV: { value: this.sunV },
        uSun: { value: new THREE.Color(1.0, 0.66, 0.36).multiplyScalar(1.15) }, uSky: { value: new THREE.Color(0.3, 0.36, 0.45) },
      }),
    });
    const add = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };
    const spark = new THREE.ShaderMaterial({ vertexShader: sparkVert, fragmentShader: sparkFrag, uniforms: { uT, uNoise }, ...add });
    this.soft = new Pool(n.soft, soft, 20);
    this.spark = new Pool(n.spark, spark, 22);
    this.root.add(this.soft.mesh, this.spark.mesh);

    this.initSkids(n.skid, uT, uNoise, fogged);
    this.initDecals(n.decal, uT, uNoise, fogged);
    this.initChips(n.chips);
    this.initFlames(uT, uNoise, add);
  }

  /* -------- set-up -------- */

  initSkids(count, uT, uNoise, fogged) {
    this.skidN = count; this.skidI = 0; this.skidUntil = 0; this.skidLo = 1e9; this.skidHi = -1;
    this.skidPos = new Float32Array(count * 12); this.skidS = new Float32Array(count * 16);
    const g = new THREE.BufferGeometry();
    const a = this.skidA = new THREE.BufferAttribute(this.skidPos, 3).setUsage(THREE.DynamicDrawUsage);
    const b = this.skidB = new THREE.BufferAttribute(this.skidS, 4).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', a); g.setAttribute('aS', b);
    const idx = new Uint16Array(count * 6);
    for (let i = 0; i < count; i++) idx.set([i * 4, i * 4 + 2, i * 4 + 1, i * 4 + 1, i * 4 + 2, i * 4 + 3], i * 6);
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    const life = this.skidLife = 38;
    const mat = new THREE.ShaderMaterial({
      vertexShader: skidVert, fragmentShader: skidFrag, transparent: true, depthWrite: false, fog: true, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6,
      uniforms: fogged({ uT, uNoise, uLife: { value: life } }),
    });
    const m = this.skids = new THREE.Mesh(g, mat);
    m.frustumCulled = false; m.renderOrder = 4; m.visible = false; m.matrixAutoUpdate = false;
    this.root.add(m);
  }

  initDecals(count, uT, uNoise, fogged) {
    this.decalN = count; this.decalI = 0; this.decalUntil = 0;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const at = (n) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4).setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, a); return a; };
    this.dPos = at('iPos'); this.dNor = at('iNor'); this.dFx = at('iFx');
    for (let i = 0; i < count; i++) this.dFx.setXYZW(i, -999, 1, 0, 0);
    g.instanceCount = count;
    const m = this.decals = new THREE.Mesh(g, new THREE.ShaderMaterial({
      vertexShader: decalVert, fragmentShader: decalFrag, transparent: true, depthWrite: false, fog: true, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8, uniforms: fogged({ uT, uNoise }),
    }));
    m.frustumCulled = false; m.renderOrder = 5; m.visible = false; m.matrixAutoUpdate = false;
    this.root.add(m);
  }

  /** kind 0 splash, 1 scorch, 2 light on the ground. Lies on whatever static surface is below. */
  decal(kind, x, y, z, size, life) {
    const r = this.ray; r.origin.x = x; r.origin.y = y + 0.6; r.origin.z = z; r.dir.x = 0; r.dir.y = -1; r.dir.z = 0;
    const h = this.ctx.physics.castRayAndGetNormal(r, 9, true, undefined, GROUPS.rayWorld);
    if (!h || h.normal.y < 0.4) return;
    const i = this.decalI; this.decalI = (i + 1) % this.decalN;
    this.dPos.setXYZW(i, x, y + 0.6 - h.timeOfImpact, z, size);
    this.dNor.setXYZW(i, h.normal.x, h.normal.y, h.normal.z, rnd(6.283));
    this.dFx.setXYZW(i, this.t, life, kind, Math.random());
    this.dPos.needsUpdate = this.dNor.needsUpdate = this.dFx.needsUpdate = true;
    this.decalUntil = Math.max(this.decalUntil, this.t + life);
  }

  initChips(count) {
    this.chipN = count; this.chipI = 0; this.chipLive = 0;
    this.chip = new Float32Array(count * 16); // pos3 vel3 rot3 spin3 life ground size kind
    const m = this.chips = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0.15 }), count);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(count * 3).fill(1), 3).setUsage(THREE.DynamicDrawUsage);
    m.frustumCulled = false; m.visible = false; m.castShadow = false;
    m1.makeScale(0, 0, 0);
    for (let i = 0; i < count; i++) m.setMatrixAt(i, m1);
    this.root.add(m);
  }

  initFlames(uT, uNoise, add) {
    const g = new THREE.BufferGeometry(), p = [], u = [], ix = [];
    for (let k = 0; k < 2; k++) { // two crossed cards, root at the origin, tail along +Z
      const x = k ? 0 : 0.5, y = k ? 0.5 : 0;
      p.push(-x, -y, 0, x, y, 0, x, y, 1, -x, -y, 1); u.push(0, 0, 1, 0, 1, 1, 0, 1);
      ix.push(k * 4, k * 4 + 1, k * 4 + 2, k * 4, k * 4 + 2, k * 4 + 3);
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2));
    g.setIndex(ix);
    this.flameF = new THREE.InstancedBufferAttribute(new Float32Array(MAX_FLAMES * 2), 2).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aF', this.flameF);
    const mat = new THREE.ShaderMaterial({ vertexShader: flameVert, fragmentShader: flameFrag, side: THREE.DoubleSide, uniforms: { uT, uNoise }, ...add });
    const m = this.flames = new THREE.InstancedMesh(g, mat, MAX_FLAMES);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.frustumCulled = false; m.renderOrder = 21; m.count = 0; m.visible = false;
    this.root.add(m);
  }

  /* -------- vehicles -------- */

  addVehicle(v) {
    if (this.cars.has(v)) return;
    const s = {
      v, off: false, flame: 0, seed: Math.random(), acc: 0, engAcc: 0, mistAcc: 0, fireAcc: 0, lit: 1, litAt: rnd(0.3), ground: 0,
      wheels: Array.from({ length: 4 }, () => ({ on: false, x: 0, y: 0, z: 0, lx: 0, ly: 0, lz: 0, rx: 0, ry: 0, rz: 0, a: 0, v: 0 })),
    };
    this.cars.set(v, s);
    v.on?.('detach', () => {
      if (s.off) return;
      const p = v.position; this.burst('glass', [p.x, p.y + 0.4, p.z], [0, 1, 0], 0.5);
    });
  }
  removeVehicle(v) { const s = this.cars.get(v); if (s) { s.off = true; this.cars.delete(v); } }

  groundAt(x, y, z, max = 4) {
    const r = this.ray;
    r.origin.x = x; r.origin.y = y; r.origin.z = z; r.dir.x = 0; r.dir.y = -1; r.dir.z = 0;
    const h = this.ctx.physics.castRay(r, max, true, undefined, GROUPS.rayWorld);
    return h ? y - h.timeOfImpact : null;
  }
  sunlit(x, y, z) {
    const r = this.ray, s = this.sun;
    r.origin.x = x; r.origin.y = y; r.origin.z = z; r.dir.x = s.x; r.dir.y = s.y; r.dir.z = s.z;
    return this.ctx.physics.castRay(r, 120, true, undefined, GROUPS.rayWorld) ? 0.16 : 1;
  }

  update(dt, camera) {
    dt = Math.min(dt, 0.1);
    this.t += dt; this.uT.value = this.t;
    this.camPos.copy(camera.position);
    this.sunV.copy(this.sun).transformDirection(camera.matrixWorldInverse);
    let flames = 0;
    for (const s of this.cars.values()) flames = this.updateCar(s, dt, flames);
    this.flames.count = flames; this.flames.visible = flames > 0;
    if (flames) { this.flames.instanceMatrix.needsUpdate = true; this.flameF.needsUpdate = true; }
    if (this.chipLive > 0) this.stepChips(dt);
    this.soft.flush(this.t); this.spark.flush(this.t);
    this.decals.visible = this.t < this.decalUntil;
    this.skids.visible = this.t < this.skidUntil;
    if (this.skidHi >= 0) {
      const n = this.skidHi - this.skidLo + 1;
      this.skidA.addUpdateRange(this.skidLo * 12, n * 12); this.skidB.addUpdateRange(this.skidLo * 16, n * 16);
      this.skidA.needsUpdate = this.skidB.needsUpdate = true;
      this.skidLo = 1e9; this.skidHi = -1;
    }
  }

  updateCar(s, dt, flames) {
    const v = s.v, g = v.group || v, p = g.position, q = g.quaternion;
    if (g.visible === false) { this.lift(s); s.flame = 0; return flames; }
    const dist = p.distanceTo(this.camPos);
    // boost flame
    const dead = !!v.wrecked, boosting = v.boosting && !dead;
    s.flame = damp(s.flame, boosting ? 1 : 0, v.boosting ? 18 : 10, dt);
    if (dist > 110) { this.lift(s); return flames; }
    const vel = v.velocity, speed = Math.hypot(vel.x, vel.y, vel.z);
    const rate = this.n.rate * clamp(1.35 - dist / 90, 0.25, 1);
    if (this.t > s.litAt) { s.litAt = this.t + 0.3; s.lit = this.sunlit(p.x, p.y + 1, p.z); }

    if (s.flame > 0.04) {
      const pipes = v.exhausts || PIPES;
      for (const e of pipes) {
        if (flames >= MAX_FLAMES) break;
        const jitter = 0.86 + 0.14 * Math.sin(this.t * 71 + s.seed * 40 + (e[0] ?? e.x) * 9);
        v1.set(e[0] ?? e.x, e[1] ?? e.y, e[2] ?? e.z).applyQuaternion(q).add(p);
        const w = 0.42 * (0.6 + 0.4 * s.flame);
        one.set(w, w, (1.25 + 0.5 * Math.min(1, speed / 45)) * s.flame * jitter);
        m1.compose(v1, q, one);
        this.flames.setMatrixAt(flames, m1);
        this.flameF.setXY(flames, s.flame * jitter, s.seed + flames * 0.37);
        flames++;
      }
      if (boosting && Math.random() < dt * 26 * rate) {
        v1.set(rnd(-0.45, 0.45), 0.02, 2.7).applyQuaternion(q).add(p);
        this.spark.add(this.t, v1.x, v1.y, v1.z, vel.x * 0.55 + rnd(-1, 1), vel.y * 0.5 + rnd(1.5), vel.z * 0.55 + rnd(-1, 1), rnd(0.18, 0.4),
          1.9, 0.9, 0.28, 1, 0.012, 0.006, 1.5, -6, 0, p.y - 0.55);
      }
    }

    // tyres
    const slip = dead ? 0 : clamp(v.slip || 0, 0, 1);
    const skidding = (v.grounded || v.wheelsDown > 1) && speed > 2.2 && (slip > 0.22 || v.drifting) && !v.frozen && !dead;
    const strength = skidding ? clamp(Math.max(slip, v.drifting ? 0.55 : 0) * 1.2, 0, 1) : 0;
    if (strength > 0.05) this.tyres(s, p, q, vel, strength, dt, rate, dist); else this.lift(s);

    // damp road: a low veil of spray at speed
    if (this.n.rate > 0.7 && v.grounded && speed > 17 && dist < 60 && strength < 0.4) {
      s.mistAcc += dt * 16 * rate * clamp((speed - 15) / 25, 0, 1);
      while (s.mistAcc > 1) {
        s.mistAcc--;
        v1.set(Math.random() < 0.5 ? -0.75 : 0.75, -0.4, 1.7).applyQuaternion(q).add(p);
        this.soft.add(this.t, v1.x, v1.y, v1.z, vel.x * 0.35 + rnd(-0.6, 0.6), rnd(0.4, 1.1), vel.z * 0.35 + rnd(-0.6, 0.6), rnd(0.45, 0.8),
          C.mist[0], C.mist[1], C.mist[2], 0.11, 0.25, 1.15, 2, -0.5, s.lit, -1e3);
      }
    }

    // tired engine
    const dmg = dead ? 1 : v.damage || 0;
    if (dmg > 0.55 && dist < 80) {
      const k = clamp((dmg - 0.55) / 0.45, 0, 1);
      s.engAcc += dt * (4 + 9 * k + (dead ? 9 : 0)) * rate;
      while (s.engAcc > 1) {
        s.engAcc--;
        const c = k > 0.55 ? C.black : C.engine;
        v1.set(rnd(-0.4, 0.4), 0.45, -1.35 + rnd(-0.25, 0.25)).applyQuaternion(q).add(p);
        this.soft.add(this.t, v1.x, v1.y, v1.z, vel.x * 0.5 + rnd(-0.3, 0.3), 1.5 + rnd(0.8), vel.z * 0.5 + rnd(-0.3, 0.3), rnd(1.1, 2),
          c[0], c[1], c[2], 0.16 + 0.16 * k, 0.2, 1.25 + k * 0.5, 1.1, 1.6, s.lit, -1e3);
      }
      if (k > 0.65) {
        s.fireAcc += dt * (dead ? 46 : 14) * rate;
        while (s.fireAcc > 1) {
          s.fireAcc--;
          if (dead) { // the shell burns from end to end
            v1.set(rnd(-0.7, 0.7), rnd(0.1, 0.5), rnd(-1.7, 1.7)).applyQuaternion(q).add(p);
            this.spark.add(this.t, v1.x, v1.y, v1.z, rnd(-0.4, 0.4), rnd(1.5, 3.2), rnd(-0.4, 0.4), rnd(0.35, 0.7), 1, 1, 1, 0.8, rnd(0.35, 0.6), 0.9, 1, 0.5, 3 + rnd(0.9), -1e3);
            continue;
          }
          v1.set(rnd(-0.35, 0.35), 0.42, -1.3 + rnd(-0.2, 0.2)).applyQuaternion(q).add(p);
          this.spark.add(this.t, v1.x, v1.y, v1.z, vel.x * 0.85, vel.y + rnd(0.8, 1.8), vel.z * 0.85, rnd(0.18, 0.36), 1.5, 0.6, 0.14, 0.9, 0.24, 0.05, 1, 0, 2, -1e3);
        }
      }
    }
    return flames;
  }

  lift(s) { const w = s.wheels; w[0].on = w[1].on = w[2].on = w[3].on = false; }

  tyres(s, p, q, vel, strength, dt, rate, dist) {
    const v = s.v;
    const count = this.n.rate >= 1 && dist < 45 ? 4 : 2;
    up.set(0, 1, 0).applyQuaternion(q);
    if (up.y < 0.5) { this.lift(s); return; }
    const speed = Math.hypot(vel.x, vel.z);
    const real = v.wheels;                                 // FL FR RL RR {contact, point, normal, skid}
    s.acc += dt * rate * (14 + 50 * strength) * clamp(speed / 9, 0.4, 1.25);
    let puffs = s.acc | 0; s.acc -= puffs;
    for (let i = 0; i < count; i++) {
      const w = s.wheels[i], o = WHEELS[i];
      const c = real?.[i < 2 ? i + 2 : i - 2];
      let a = strength, gy = 0, n = up;
      if (c?.point) {
        if (!c.contact || c.hit || c.skid <= 0.05) { w.on = false; continue; }
        v1.set(c.point[0], c.point[1], c.point[2]); gy = v1.y; a = c.skid;
        n = v2.set(c.normal[0], c.normal[1], c.normal[2]);
      } else v1.set(o[0], o[1], o[2]).applyQuaternion(q).add(p);
      const moved = w.on ? Math.hypot(v1.x - w.x, v1.z - w.z) : 1e9;
      if (moved > 0.34) {
        if (!c?.point) gy = this.groundAt(v1.x, v1.y + 0.6, v1.z, 1.5);
        if (gy === null) { w.on = false; continue; }
        s.ground = gy;
        this.skidTo(w, v1.x, gy, v1.z, moved, (i < 2 ? 0.95 : 0.55) * (0.25 + 0.75 * a), vel, n);
      }
      if (i < 2 && puffs > 0 && Math.random() < 0.7) {
        const n = i === 1 ? puffs : Math.ceil(puffs / 2);
        for (let k = 0; k < n; k++) {
          const c0 = C.tyre, life = rnd(1.1, 2) + strength * 1.3;
          this.soft.add(this.t - rnd(dt), v1.x + rnd(-0.15, 0.15), s.ground + 0.18, v1.z + rnd(-0.15, 0.15),
            vel.x * 0.3 + rnd(-0.9, 0.9), rnd(0.35, 1.1), vel.z * 0.3 + rnd(-0.9, 0.9), life,
            c0[0], c0[1], c0[2], 0.24 + 0.3 * strength, 0.32, rnd(1.5, 2.3) + strength * 0.9, 1.5, 0.22, s.lit, s.ground + 0.1);
        }
        puffs -= n;
      }
    }
  }

  skidTo(w, x, y, z, moved, a, vel, n) {
    const l = Math.hypot(vel.x, vel.z) || 1;
    let dx = vel.x / l, dz = vel.z / l;
    if (w.on && moved < 6) { dx = (x - w.x) / (moved || 1); dz = (z - w.z) / (moved || 1); }
    const hw = 0.115, sx = -dz * hw, sz = dx * hw;
    const lift = 0.022;
    const sy = -(n.x * sx + n.z * sz) / Math.max(0.5, n.y);   // follow the camber of ramps
    const lx = x - sx, ly = y + lift - sy, lz = z - sz, rx = x + sx, ry = y + lift + sy, rz = z + sz;
    if (w.on && moved < 6) {
      const i = this.skidI; this.skidI = (i + 1) % this.skidN;
      const P = this.skidPos, S = this.skidS, o = i * 12, k = i * 16, v0 = w.v, v1_ = w.v + moved;
      P[o] = w.lx; P[o + 1] = w.ly; P[o + 2] = w.lz; P[o + 3] = w.rx; P[o + 4] = w.ry; P[o + 5] = w.rz;
      P[o + 6] = lx; P[o + 7] = ly; P[o + 8] = lz; P[o + 9] = rx; P[o + 10] = ry; P[o + 11] = rz;
      for (let c = 0; c < 4; c++) {
        S[k + c * 4] = c & 1 ? 1 : -1; S[k + c * 4 + 1] = c < 2 ? v0 : v1_; S[k + c * 4 + 2] = c < 2 ? w.a : a; S[k + c * 4 + 3] = this.t;
      }
      w.v = v1_ % 997;
      if (i < this.skidLo) this.skidLo = i;
      if (i > this.skidHi) this.skidHi = i;
      this.skidUntil = this.t + this.skidLife;
      w.a = a;
    } else w.a = 0;                                          // marks fade in
    w.on = true; w.x = x; w.y = y; w.z = z;
    w.lx = lx; w.ly = ly; w.lz = lz; w.rx = rx; w.ry = ry; w.rz = rz;
  }

  /* -------- one-shots -------- */

  /** kinds: sparks, debris, glass, dust, repair, tag, smoke, water, splash (person hit; follows this.gore), explode */
  burst(kind, pos, dir, power = 1) {
    const x = pos.x ?? pos[0], y = pos.y ?? pos[1], z = pos.z ?? pos[2];
    if (!Number.isFinite(x + y + z)) return;
    let dx = dir ? dir.x ?? dir[0] : 0, dy = dir ? dir.y ?? dir[1] : 1, dz = dir ? dir.z ?? dir[2] : 0;
    if (!Number.isFinite(dx + dy + dz)) { dx = dz = 0; dy = 1; }
    const k = clamp(Number.isFinite(power) ? power : 1, 0, 1.5), t = this.t, R = this.n.rate;
    if (Math.hypot(x - this.camPos.x, y - this.camPos.y, z - this.camPos.z) > (kind === 'explode' ? 420 : 130)) return;
    const need = () => this.groundAt(x, y + 0.3, z, 12) ?? y - 1;

    if (kind === 'sparks') {
      const g = need() + 0.02, n = Math.ceil((5 + 34 * k) * R);
      for (let i = 0; i < n; i++) {
        const s = rnd(3, 6 + 12 * k);
        this.spark.add(t, x, y, z, dx * s * 0.55 + rnd(-1, 1) * s * 0.6, dy * s * 0.4 + rnd(-0.1, 0.9) * s * 0.6, dz * s * 0.55 + rnd(-1, 1) * s * 0.6,
          rnd(0.25, 0.75) * (0.7 + 0.5 * k), 2.3, 0.95, 0.26, 1, 0.014, 0.006, 1.1, -13.5, 0, g);
      }
      if (k > 0.2) this.spark.add(t, x + dx * 0.1, y, z + dz * 0.1, 0, 0, 0, 0.1, 1.6, 0.85, 0.35, 0.55 * k, 0.25, 0.5 + 0.5 * k, 1, 0, 2, -1e3);
    } else if (kind === 'debris' || kind === 'glass') {
      const g = need(), glass = kind === 'glass', n = Math.ceil((glass ? 14 : 4 + 9 * k) * R), pal = glass ? C.glass : C.chips;
      for (let i = 0; i < n; i++) {
        const s = rnd(1.5, 4 + 5 * k);
        this.addChip(x, y, z, dx * s * 0.6 + rnd(-1, 1) * s * 0.5, Math.abs(dy) * s * 0.3 + rnd(1, 4), dz * s * 0.6 + rnd(-1, 1) * s * 0.5,
          pal[(Math.random() * pal.length) | 0], glass ? rnd(0.03, 0.07) : rnd(0.05, 0.14), glass ? 1 : 0, g, rnd(1.6, 3));
      }
      if (!glass && k > 0.4) this.ring(x, y, z, g, 4 * R, 1.2, C.dust, 0.22, 1.1);
    } else if (kind === 'dust' || kind === 'land') {
      const g = need();
      this.ring(x, g + 0.15, z, g, (6 + 18 * k) * R, 2 + 5.5 * k, C.dust, 0.2 + 0.24 * k, 1.1 + 1.3 * k);
      if (k > 0.45) for (let i = 0; i < 12 * R * k; i++) {
        const a = rnd(6.283), s = rnd(2, 6);
        this.spark.add(t, x + Math.sin(a) * 0.9, g + 0.08, z + Math.cos(a) * 1.4, Math.sin(a) * s, rnd(0.5, 2.5), Math.cos(a) * s, rnd(0.2, 0.5), 2.1, 1.05, 0.34, 1, 0.013, 0.006, 1, -13.5, 0, g + 0.02);
      }
    } else if (kind === 'repair') {
      const n = Math.ceil(26 * R);
      for (let i = 0; i < n; i++) {
        const a = rnd(6.283), r = rnd(1, 1.9);
        this.spark.add(t + rnd(0.45), x + Math.sin(a) * r, y + rnd(-0.4, 0.9), z + Math.cos(a) * r, 0, rnd(0.5, 1.5), 0, rnd(0.45, 0.95),
          1.9, 1.45, 0.62, 1, rnd(0.1, 0.24), 0.02, 1, 0, 1, -1e3);
      }
      this.ring(x, y - 0.2, z, y - 0.6, 5 * R, 1.6, C.steam, 0.2, 1.1);
    } else if (kind === 'tag') {
      const g = need(), n = Math.ceil(54 * R);
      for (let i = 0; i < n; i++) {
        const a = rnd(6.283), s = rnd(2, 7);
        this.addChip(x + Math.sin(a) * 0.6, y + 0.6, z + Math.cos(a) * 0.6, Math.sin(a) * s, rnd(4, 9.5), Math.cos(a) * s, C.flecks[i % C.flecks.length], rnd(0.09, 0.17), 2, g, rnd(2, 3.4));
      }
      this.ring(x, y, z, g, 12 * R, 6, C.steam, 0.32, 1.9);
      this.spark.add(t, x, y + 0.5, z, 0, 0, 0, 0.22, 1.8, 1.3, 0.8, 1, 0.8, 4, 1, 0, 2, -1e3);
      this.burst('sparks', [x, y + 0.3, z], [0, 1, 0], 0.7);
    } else if (kind === 'splash') {
      const g = need();
      if (this.gore === 'off') { this.ring(x, y, z, g, 7 * R, 2, C.dust, 0.3, 0.9); return; }
      const n = Math.ceil((12 + 26 * k) * R), s = 3 + 7 * k, c = C.splash;
      for (let i = 0; i < n; i++) this.soft.add(t, x + rnd(-0.2, 0.2), y + rnd(-0.4, 0.5), z + rnd(-0.2, 0.2), dx * s * rnd(0.2, 1.1) + rnd(-2, 2), rnd(0.5, 4.2) * (0.6 + 0.5 * k), dz * s * rnd(0.2, 1.1) + rnd(-2, 2),
        rnd(0.45, 0.9), c[0], c[1], c[2], 1, rnd(0.05, 0.13), rnd(0.03, 0.07), 0.5, -13.5, 0.8, g);
      for (let i = 0; i < 4 * R; i++) this.soft.add(t, x, y, z, dx * s * 0.4 + rnd(-1, 1), rnd(0.4, 1.4), dz * s * 0.4 + rnd(-1, 1), rnd(0.3, 0.55), c[0], c[1], c[2], 0.5, 0.2, 0.75 + 0.4 * k, 2, -2, 0.7, -1e3);
      this.decal(0, x + dx * (0.5 + 1.8 * k), y, z + dz * (0.5 + 1.8 * k), 0.7 + 0.8 * k, 14);
      if (k > 0.4) this.decal(0, x + dx * (2 + 5 * k), y, z + dz * (2 + 5 * k), 0.4 + 0.4 * k, 12);
    } else if (kind === 'explode') this.explode(x, y, z, k);
    else if (kind === 'water') {
      for (let i = 0; i < 6 * R; i++) this.soft.add(t, x, y, z, rnd(-1, 1) + dx * 3, 4 + rnd(3) * k, rnd(-1, 1) + dz * 3, rnd(0.7, 1.2), C.mist[0], C.mist[1], C.mist[2], 0.3, 0.2, 1.3, 0.6, -9, 1, -1e3);
    } else if (kind === 'smoke') {
      this.ring(x, y, z, y - 1, 8 * R, 1.5 + k, C.tyre, 0.4, 2);
    }
  }

  explode(x, y, z, k) {
    const t = this.t, R = this.n.rate, dist = Math.hypot(x - this.camPos.x, y - this.camPos.y, z - this.camPos.z);
    const g = this.groundAt(x, y + 0.5, z, 14) ?? y - 1, lit = this.sunlit(x, y + 2, z), near = dist < 140;
    // flash, on the air and on the ground
    this.spark.add(t, x, y + 0.6, z, 0, 0, 0, 0.12, 1.5, 0.9, 0.42, 1, 2.5, 6.5, 1, 0, 2, -1e3);
    this.decal(2, x, y + 0.3, z, 13, 0.4);
    if (near) this.decal(1, x, y + 0.3, z, 2.9 + k, 30);
    // fireball
    const n = Math.ceil(8 + 9 * R);
    for (let i = 0; i < n; i++) {
      const a = rnd(6.283), s = rnd(1, 7) * (0.6 + 0.5 * k), up_ = rnd(0.5, 7);
      this.spark.add(t + rnd(0.06), x + Math.sin(a) * 0.5, y + rnd(0.7), z + Math.cos(a) * 0.5, Math.sin(a) * s, up_, Math.cos(a) * s, rnd(0.45, 0.95),
        1, 1, 1, 1, rnd(0.7, 1.2), rnd(2, 3.2), 3, 1.2, 3 + rnd(0.9), g + 0.3);
    }
    // black column, still climbing after the fire is out
    const m = Math.ceil(12 + 16 * R);
    for (let i = 0; i < m; i++) {
      const h = i / m, a = rnd(6.283), c = h < 0.5 ? C.black : C.engine;
      this.soft.add(t + 0.05 + h * 0.8, x + Math.sin(a) * 0.7, y + 0.5 + h * 1.2, z + Math.cos(a) * 0.7, Math.sin(a) * rnd(0.3, 1.6), 2.2 + rnd(3.4), Math.cos(a) * rnd(0.3, 1.6), rnd(2.2, 4.4),
        c[0], c[1], c[2], 0.72 - 0.25 * h, 0.7, rnd(2.4, 4), 0.75, 0.25, lit, -1e3);
    }
    if (near) {
      this.ring(x, g + 0.2, z, g, 14 * R, 11, C.dust, 0.34, 2.2);
      for (let i = 0; i < 46 * R; i++) {
        const a = rnd(6.283), s = rnd(5, 19);
        this.spark.add(t, x, y + 0.4, z, Math.sin(a) * s, rnd(3, 13), Math.cos(a) * s, rnd(0.5, 1.3), 2.4, 1, 0.26, 1, 0.022, 0.008, 0.7, -13.5, 0, g + 0.02);
      }
      for (let i = 0; i < 26 * R; i++) {
        const a = rnd(6.283), s = rnd(2, 9);
        this.addChip(x + Math.sin(a) * 0.6, y + 0.5, z + Math.cos(a) * 0.6, Math.sin(a) * s, rnd(4, 11), Math.cos(a) * s, C.chips[(Math.random() * C.chips.length) | 0], rnd(0.08, 0.26), 0, g, rnd(2.4, 4));
      }
    }
    liveCam?.shake(clamp(1.05 - dist / 60, 0, 0.95));
  }

  ring(x, y, z, ground, n, speed, c, alpha, size) {
    const lit = this.sunlit(x, y + 1.2, z);
    n = Math.ceil(n);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 6.283 + rnd(0.6), s = speed * rnd(0.55, 1.1);
      this.soft.add(this.t, x + Math.sin(a) * 0.8, y + rnd(0.15), z + Math.cos(a) * 0.8, Math.sin(a) * s, rnd(0.3, 1.2), Math.cos(a) * s,
        rnd(0.8, 1.7), c[0], c[1], c[2], alpha, 0.35, size * rnd(0.8, 1.3), 2.2, 0.1, lit, ground + 0.1);
    }
  }

  addChip(x, y, z, vx, vy, vz, col, size, kind, ground, life) {
    const i = this.chipI; this.chipI = (i + 1) % this.chipN;
    const d = this.chip, o = i * 16;
    d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = vx; d[o + 4] = vy; d[o + 5] = vz;
    d[o + 6] = rnd(6); d[o + 7] = rnd(6); d[o + 8] = rnd(6); d[o + 9] = rnd(-12, 12); d[o + 10] = rnd(-12, 12); d[o + 11] = rnd(-12, 12);
    d[o + 12] = life; d[o + 13] = ground; d[o + 14] = size; d[o + 15] = kind;
    this.chips.instanceColor.setXYZ(i, col[0], col[1], col[2]);
    this.chips.instanceColor.needsUpdate = true;
    this.chipLive = 1; this.chips.visible = true;
  }

  stepChips(dt) {
    const d = this.chip, m = this.chips;
    let live = 0;
    for (let i = 0; i < this.chipN; i++) {
      const o = i * 16;
      if (d[o + 12] <= 0) continue;
      d[o + 12] -= dt;
      const kind = d[o + 15], life = d[o + 12];
      if (life <= 0) { m1.makeScale(0, 0, 0); m.setMatrixAt(i, m1); live = 1; continue; }
      live = 1;
      if (kind === 2) { // paint flecks flutter
        const f = Math.exp(-2.4 * dt);
        d[o + 3] *= f; d[o + 5] *= f; d[o + 4] = Math.max(-2.1, d[o + 4] - 11 * dt);
      } else d[o + 4] -= 13.5 * dt;
      d[o] += d[o + 3] * dt; d[o + 1] += d[o + 4] * dt; d[o + 2] += d[o + 5] * dt;
      const floor = d[o + 13] + d[o + 14] * 0.3;
      if (d[o + 1] < floor) {
        d[o + 1] = floor;
        const hard = kind === 2 ? 0 : 0.38;
        d[o + 4] = Math.abs(d[o + 4]) > 0.8 ? -d[o + 4] * hard : 0;
        d[o + 3] *= 0.6; d[o + 5] *= 0.6; d[o + 9] *= 0.5; d[o + 10] *= 0.5; d[o + 11] *= 0.5;
        if (kind === 2) { d[o + 6] = d[o + 8] = 0; d[o + 9] = d[o + 11] = 0; }
      }
      d[o + 6] += d[o + 9] * dt; d[o + 7] += d[o + 10] * dt; d[o + 8] += d[o + 11] * dt;
      const s = d[o + 14] * Math.min(1, life * 2.5);
      v1.set(d[o], d[o + 1], d[o + 2]); q1.setFromEuler(e1.set(d[o + 6], d[o + 7], d[o + 8]));
      if (kind === 0) one.set(s, s * 0.35, s * 0.7); else if (kind === 1) one.set(s, s * 0.2, s); else one.set(s, s * 0.06, s * 0.62);
      m.setMatrixAt(i, m1.compose(v1, q1, one));
    }
    m.instanceMatrix.needsUpdate = true;
    this.chipLive = live; m.visible = live > 0;
  }

  /** Wipe marks and particles, for a new round. */
  clear() {
    this.soft.until = this.spark.until = this.skidUntil = this.decalUntil = 0;
    for (let i = 0; i < this.decalN; i++) this.dFx.setX(i, -999);
    this.dFx.needsUpdate = true;
    for (let i = 0; i < this.chipN; i++) this.chip[i * 16 + 12] = Math.min(this.chip[i * 16 + 12], 0.01);
    for (const s of this.cars.values()) this.lift(s);
    this.skidS.fill(0); this.skidB.needsUpdate = true;
  }

  dispose() {
    for (const s of this.cars.values()) s.off = true;
    this.cars.clear();
    if (this.ctx.fx === this) this.ctx.fx = null;
    this.root.removeFromParent();
    for (const m of [this.soft.mesh, this.spark.mesh, this.skids, this.decals, this.chips, this.flames]) { m.geometry.dispose(); m.material.dispose(); }
    this.noise.dispose();
  }
}
const PIPES = [[-0.48, -0.22, 2.12], [0.48, -0.22, 2.12]];
const WHEELS = [[-0.78, -0.45, 1.32], [0.78, -0.45, 1.32], [-0.78, -0.45, -1.32], [0.78, -0.45, -1.32]];

/* ------------------------------------------------------------------ camera */

const wrap = (a) => { a = (a + Math.PI) % (Math.PI * 2); return (a < 0 ? a + Math.PI * 2 : a) - Math.PI; };
const IDENT = { x: 0, y: 0, z: 0, w: 1 };
const BALL = 0.42;

export class ChaseCam {
  constructor(camera, ctx, city) {
    liveCam = this;
    this.camera = camera; this.ctx = ctx; this.city = city;
    this.mode = 'chase'; this.bank = 0; this.wreckK = 0;
    this.ball = new ctx.RAPIER.Ball(BALL);
    this.ray = new ctx.RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 });
    this.vehicle = null; this.hooked = new WeakSet();
    this.yaw = 0; this.yawV = 0; this.pitch = 0.24; this.dist = 6; this.soft = 6; this.fov = 60; this.trauma = 0; this.t = 0;
    this.revT = 0; this.rev = 0; this.orbitA = 0; this.kick = 0; this.side = 1; this.sideFree = [9, 9];
    this.pivot = new THREE.Vector3(); this.lagY = 0; this.headroom = 9; this.airK = 0; this.lead = 0;
    this.wrote = new THREE.Vector3(1e9, 0, 0); this.quat = new THREE.Quaternion();
    this.freeYaw = 0; this.freePitch = 0;
    this.man = 0; this.held = false; this.offYaw = 0; this.offPitch = 0.225; this.cut = false;   // the player's own angle
    this.move = 0.5;                          // player setting, how much the camera reacts: 1 = full racing feel, 0 = steady
    this.shakeAmount = 1;                     // player setting, 0 = still
    this.acc = 0; this.vF = 0;
    this.rate = 0; this.lastYaw = 0; this.into = 0; this.sway = 0;    // looking and leaning into corners
    this.intro = 0; this.introSide = 1; this.firstPerson = false; this.back = false;
    this.headX = 0; this.headZ = 0; this.views = new Map();
  }

  static VIEWS = ['chase', 'far', 'cockpit', 'hood', 'bumper'];
  setMode(m) { if (m !== this.mode && (ChaseCam.VIEWS.includes(m) || m === 'orbit')) { this.mode = m; this.vehicle = null; } }
  shake(amount) { if (!REDUCED.matches) this.trauma = Math.min(1, this.trauma + amount * this.shakeAmount * (0.4 + 0.6 * this.move)); }
  /** Start of a round: sweep in from the front quarter and settle behind the car. */
  sweep() { if (!REDUCED.matches) { this.intro = 1; this.introSide = -this.introSide; } }

  hook(v) {
    if (this.hooked.has(v) || !v.on) return;
    this.hooked.add(v);
    v.on('impact', (e) => { if (this.vehicle === v) this.shake(clamp((e?.strength || 0) / 26, 0, 0.75)); });
    v.on('land', (e) => {
      if (this.vehicle !== v) return;
      const k = clamp((e?.speed || 0) / 15, 0, 1);
      this.shake(k * 0.45);
      if (!REDUCED.matches) this.kick = Math.min(0.5, this.kick + k * 0.45);
    });
  }

  castBall(from, dir, max) {
    const h = this.ctx.physics.castShape(from, IDENT, dir, this.ball, 0.02, max, false, undefined, GROUPS.rayWorld);
    return h ? Math.max(0, h.time_of_impact ?? h.timeOfImpact ?? 0) : max;
  }
  castLine(from, x, y, z, max) {
    const r = this.ray;
    r.origin.x = from.x; r.origin.y = from.y; r.origin.z = from.z; r.dir.x = x; r.dir.y = y; r.dir.z = z;
    const h = this.ctx.physics.castRay(r, max, true, undefined, GROUPS.rayWorld);
    return h ? h.timeOfImpact : max;
  }

  /**
   * look: {on, yaw, pitch} radians round the car. While `on` the camera keeps that angle to the car at a fixed distance
   * and none of the automatic movement applies. opts.reverse = the car is backing up, opts.back = look behind.
   */
  update(dt, vehicle, look, opts) {
    if (!vehicle) return;
    dt = clamp(dt, 0.0005, 0.1);
    this.t += dt;
    const cam = this.camera, g = vehicle.group || vehicle, p = g.position, q = g.quaternion;
    if (!Number.isFinite(p.x + p.y + p.z + q.w)) return;
    const vel = vehicle.velocity || ZERO, calm = REDUCED.matches;
    v1.set(0, 0, -1).applyQuaternion(q);
    const flat = Math.hypot(v1.x, v1.z);
    const carYaw = Math.atan2(-v1.x, -v1.z);
    const hs = Math.hypot(vel.x, vel.z);

    // Cut, never fly, when the subject changes, teleports, or something else moved the camera.
    const snap = this.vehicle !== vehicle || cam.position.distanceToSquared(this.wrote) > 1e-4 || this.pivot.distanceToSquared(p) > 144;
    this.cut = snap;
    if (snap) {
      this.man = 0; this.held = false; this.freeYaw = this.freePitch = 0;
      this.vehicle = vehicle; this.hook(vehicle);
      this.yaw = carYaw; this.yawV = 0; this.pitch = 0.24; this.dist = this.soft = 6; this.lagY = p.y; this.trauma = 0; this.kick = 0;
      this.rev = this.revT = 0; this.lead = 0; this.fov = 0; this.airK = 0; this.bank = 0; this.wreckK = 0; this.orbitA = carYaw + 0.6; this.quat.copy(q);
    }
    // mouse look: exact angles, only lightly smoothed, taking the short way round
    this.freeYaw = wrap(this.freeYaw + wrap((snap ? 0 : look?.yaw || 0) - this.freeYaw) * (1 - Math.exp(-28 * dt)));
    this.freePitch = damp(this.freePitch, snap ? 0 : look?.pitch || 0, 28, dt);
    const boost = vehicle.boosting ? 1 : 0;
    const fast = clamp(hs / 52, 0, 1);
    this.trauma = Math.max(0, this.trauma - dt * 1.9);
    this.kick = damp(this.kick, 0, 7, dt);
    this.wreckK = damp(this.wreckK, vehicle.wrecked ? 1 : 0, 3, dt);

    // what the driver would feel: push and braking along the car, and how fast it is turning
    const vF = -(vel.x * Math.sin(carYaw) + vel.z * Math.cos(carYaw));
    if (snap) { this.vF = vF; this.acc = this.rate = this.into = this.sway = this.headX = this.headZ = 0; this.lastYaw = carYaw; this.back = false; }
    this.acc = damp(this.acc, clamp((vF - this.vF) / dt, -24, 20), 9, dt); this.vF = vF;
    this.rate = damp(this.rate, flat > 0.35 && vehicle.grounded ? clamp(wrap(carYaw - this.lastYaw) / dt, -3, 3) : 0, 7, dt); this.lastYaw = carYaw;
    const held = !!look?.on && !snap && this.mode !== 'orbit';
    if (held && !this.held) { this.offYaw = wrap(this.yaw - carYaw); this.offPitch = this.pitch; this.intro = Math.min(this.intro, 0.3); }   // carry on from what is on screen
    this.held = held; this.man = damp(this.man, held ? 1 : 0, held ? 9 : 3, dt);
    const m = this.move * (1 - this.man), feel = (calm ? 0.3 : 1) * m;

    const back = !!opts?.back, S = vehicle.dims;
    const inside = !back && !vehicle.wrecked && (this.mode === 'cockpit' || this.mode === 'hood' || this.mode === 'bumper');
    this.firstPerson = inside;
    const near = inside && this.mode === 'cockpit' ? 0.07 : 0.15;
    if (cam.near !== near) { cam.near = near; cam.updateProjectionMatrix(); }
    if (inside) {
      // small bumps stay out of the eye; the head sways against braking and cornering
      this.quat.slerp(q, 1 - Math.exp(-(this.mode === 'cockpit' ? 17 : 24) * dt));
      this.pivot.copy(p);
      let at = this.views.get(vehicle.style);
      if (!at) this.views.set(vehicle.style, at = viewPoints(typeof vehicle.style === 'number' ? vehicle.style : 0));
      this.headX = damp(this.headX, clamp(this.rate * hs * 0.0011, -0.035, 0.035) * feel, 6, dt);
      this.headZ = damp(this.headZ, clamp(this.acc * 0.0032, -0.055, 0.035) * feel, 6, dt);
      if (this.mode === 'bumper') cam.position.set(0, 0.02, -(S?.L || 4.4) / 2 - 0.12);
      else cam.position.fromArray(at[this.mode]);
      if (this.mode === 'cockpit') { cam.position.x += this.headX; cam.position.z += this.headZ; }
      cam.position.applyQuaternion(q).add(p);
      this.into = damp(this.into, clamp(this.rate * 0.16, -0.24, 0.24) * clamp(hs / 8, 0, 1) * feel, 5, dt);
      const nod = clamp(this.acc * 0.0011, -0.02, 0.014) * feel;
      q1.setFromEuler(e1.set((this.mode === 'cockpit' ? -0.06 : -0.03) + nod + this.freePitch * 0.9, this.into - this.freeYaw, 0, 'YXZ'));
      cam.quaternion.copy(this.quat).multiply(q1);
      this.yaw = carYaw; this.yawV = 0; this.intro = 0;
      this.lens(dt, this.mode === 'cockpit' ? 68 : 64, fast, boost, calm, 0.5);
      return;
    }

    const orbit = this.mode === 'orbit', far = this.mode === 'far';
    const air = !vehicle.grounded && (vehicle.airTime || 0) > 0.2 ? 1 : 0;
    this.airK = damp(this.airK, air, air ? 3 : 5, dt);

    // Backing up for a moment is not a reason to swing the camera round; doing it for a while is.
    const backing = opts?.reverse && (vehicle.speed ?? 0) < -3;
    this.revT = clamp(this.revT + (backing ? dt : -dt * 3), 0, 1);
    if (this.revT >= 0.85) this.rev = 1; else if (this.revT <= 0.02) this.rev = 0;

    // heading: between the nose and where the car is really going, so a drift shows its flank and a jump looks along the arc
    let want = this.yaw;
    if (flat > 0.35) want = carYaw + (this.rev ? Math.PI : 0);
    if (hs > 5 && !this.rev) {
      const vy = Math.atan2(-vel.x, -vel.z), off = wrap(vy - want);
      const grip = Math.abs(off) < 2 ? 1 : 0;
      want += off * grip * lerp((vehicle.drifting ? 0.62 : 0.4) * (0.4 + 0.6 * m), 1, this.airK) * clamp((hs - 5) / 8, 0, 1);
    }
    if (orbit) { this.orbitA += dt * (calm ? 0 : 0.22); want = this.orbitA; }

    // critically damped: trails into a corner, never overshoots. Tighter at speed, relaxed when crawling or flying
    if (held) want = air || flat < 0.35 ? this.yaw : carYaw + this.offYaw;   // turns with the car, holds still through flips
    const w = lerp(lerp(lerp(4.6, 7.4, clamp(hs / 32, 0, 1)), 3, this.airK), 11, this.man), err = wrap(this.yaw - want);
    const ex = Math.exp(-w * dt), tmpv = (this.yawV + w * err) * dt;
    this.yawV = clamp((this.yawV - w * tmpv) * ex, -4.4 - this.man * 5, 4.4 + this.man * 5);
    this.yaw = wrap(want + (err + tmpv) * ex);

    // look through the corner: the car drifts to the outside of the frame and the exit opens up
    const steady = vehicle.grounded && !this.rev && !orbit ? 1 : 0;
    this.into = damp(this.into, clamp(this.rate * 0.72, -0.5, 0.5) * clamp((hs - 4) / 12, 0, 1) * clamp((this.dist - 2.4) / 2.4, 0, 1) * steady * feel, 3.4, dt);

    const climb = hs > 3 ? clamp(vel.y / Math.max(hs, 9), -0.7, 0.7) : 0;
    const basePitch = (far ? 0.275 : 0.225) - fast * 0.065 * m;   // sinks towards the road as speed builds
    const wantPitch = held ? this.offPitch : orbit ? 0.2 : clamp(basePitch - climb * lerp(0.55, 0.42, this.airK), -0.02, 0.62);
    this.pitch = damp(this.pitch, wantPitch, 3.4, dt);

    this.intro = Math.max(0, this.intro - dt / 1.7);
    const io = this.intro * this.intro * (3 - 2 * this.intro);

    // pivot above the roof, with headroom under bridges and garage ceilings; bumps are filtered, big moves are not
    this.lagY = damp(this.lagY, p.y, 11, dt);
    this.lagY = clamp(this.lagY, p.y - 0.4, p.y + 0.4);
    v2.set(p.x, p.y, p.z);
    const roof = this.castLine(v2, 0, 1, 0, 4);
    this.headroom = roof < this.headroom ? roof : damp(this.headroom, roof, 4, dt);
    const tallCar = Math.max(0, (S?.H || 1.4) - 1.5) * 0.7;
    const rise = Math.min(1.16 + tallCar, Math.max(0.15, this.headroom - BALL - 0.12));
    this.pivot.set(p.x, Math.min(this.lagY + rise, p.y + Math.max(0.1, roof - BALL - 0.05)), p.z);

    if (back !== this.back) { this.back = back; this.soft = 9; }   // glancing back is a cut, not a swing
    const behind = back ? Math.PI : 0;
    const own = back ? 0 : this.freeYaw, base = back && held ? wrap(this.yaw - this.offYaw) : this.yaw;
    const yaw = base + behind - own + io * 2.1 * this.introSide, tip = back ? 0 : this.freePitch, up = Math.max(0, tip);
    let pitch = clamp(this.pitch + io * 0.12 - tip * (tip > 0 ? 0.6 : 1) + clamp(3.2 - this.dist, 0, 2) * 0.09, -0.12, 1.2);
    const tall = cam.aspect < 0.8;
    const size = clamp(((S?.L || 4.4) - 4.4) * 0.75 + tallCar * 0.8, -0.7, 1.2);
    // one fixed distance: the camera only ever circles the car (the round-start sweep and a wreck are the exceptions)
    const arm = (orbit ? 6.8 : (far ? 8.1 : 5.75) + size + this.wreckK * 3.5 * (1 - this.man) + io * 2.6) + (tall ? 0.9 : 0);
    // pull in under low ceilings instead of scraping along them
    if (this.headroom < 3.9) pitch = Math.min(pitch, Math.max(0.03, Math.asin(clamp((this.headroom - rise - BALL) / arm, 0, 1))));

    const cp = Math.cos(pitch), sp = Math.sin(pitch);
    v3.set(Math.sin(yaw) * cp, sp, Math.cos(yaw) * cp);
    const free = this.castBall(this.pivot, v3, arm);
    // feel for walls on alternating sides, so the arm shortens before it swings into one
    this.side = -this.side;
    const fy = yaw + this.side * 0.32;
    v2.set(Math.sin(fy) * cp, sp, Math.cos(fy) * cp);
    this.sideFree[this.side > 0 ? 1 : 0] = this.castBall(this.pivot, v2, arm);
    const room = Math.min(arm, free, held ? arm : Math.max(2.6, (this.sideFree[0] + this.sideFree[1]) * 0.62));
    const open = room > arm - 0.02;           // nothing in the way: follow the springs exactly
    this.soft = damp(this.soft, room, room < this.soft ? (open ? 14 : 7) : open && arm - this.soft < 1.2 ? 14 : 2.6, dt);
    this.dist = Math.max(0.35, Math.min(this.soft, free));
    cam.position.copy(this.pivot).addScaledVector(v3, Math.min(this.dist, Math.max(free, 0.05)));

    // aim ahead and above the car so the road, not the boot lid, fills the frame
    this.lead = damp(this.lead, this.rev || orbit ? 0 : fast, 3, dt);
    const ahead = (1.4 + this.lead * 5) * (back ? 0.6 : 1), ay = base + behind + this.into * (back ? 0 : 1);
    v2.copy(this.pivot);
    v2.x -= Math.sin(ay) * ahead * (orbit ? 0 : 1); v2.z -= Math.cos(ay) * ahead * (orbit ? 0 : 1);
    v2.y += (orbit ? -0.6 : lerp(-0.06, -0.5, this.airK)) - this.kick * 0.5 * m + climb * ahead * 0.35;
    const turned = Math.abs(own) + io + (back ? 0 : this.man);
    if (turned > 0.05) v2.lerp(this.pivot, clamp(turned * 1.5, 0, 1));
    v2.y += up * (1.2 + this.dist * 0.75); // looking up tilts the view to the sky once the camera is near the ground
    // lean a third of the way with a banked road, and a touch into every corner
    const bw = !calm && !orbit && vehicle.grounded && Math.abs(q.x * q.x + q.z * q.z) < 0.12 ? clamp(hs / 25, 0, 1) : 0;
    const tilt = Math.asin(clamp(2 * (q.x * q.y + q.w * q.z), -1, 1));
    this.bank = damp(this.bank, (Math.abs(tilt) > 0.12 ? tilt : 0) * 0.34 * m * bw, 1.6, dt);
    this.sway = damp(this.sway, calm ? 0 : clamp(this.rate * hs * 0.0019, -0.05, 0.05) * steady * m, 3, dt);
    const roll = (this.bank + this.sway) * (back ? -1 : 1), sb = Math.sin(roll);
    cam.up.set(-sb * Math.cos(yaw), Math.cos(roll), sb * Math.sin(yaw));
    cam.lookAt(v2);
    this.lens(dt, far ? 56 : 58, fast, boost, calm, 1);
  }

  /** Field of view, shake, bookkeeping. */
  lens(dt, base, fast, boost, calm, shakeK) {
    const cam = this.camera;
    let f = base;
    if (cam.aspect < 1.2) { // keep a usable width in portrait
      const need = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(25)) / cam.aspect));
      f = clamp(need, base, 76);
    }
    f += (Math.pow(fast, 1.25) * 18 + boost * 8) * (calm ? 0.35 : 1) * this.move * (1 - this.man);
    f = Math.min(f, 92);
    this.fov = this.fov ? damp(this.fov, f, f > this.fov ? 4.5 : 2.6, dt) : f;
    if (Math.abs(cam.fov - this.fov) > 0.01) { cam.fov = this.fov; cam.updateProjectionMatrix(); }
    if (!calm) {
      const rumble = 0.0016 * Math.pow(fast, 3) + boost * 0.0014;
      const a = (this.trauma * this.trauma * 0.045 + rumble * this.shakeAmount * this.move * (1 - this.man)) * shakeK, t = this.t;
      if (a > 1e-5) {
        const nx = Math.sin(t * 47) * 0.6 + Math.sin(t * 29.3 + 1.7) * 0.4, ny = Math.sin(t * 41.7 + 4) * 0.6 + Math.sin(t * 23.1) * 0.4, nz = Math.sin(t * 35.9 + 2) * 0.5;
        cam.quaternion.multiply(q1.setFromEuler(e1.set(nx * a, ny * a, nz * a, 'YXZ')));
      }
    }
    this.wrote.copy(cam.position);
  }
}
const ZERO = { x: 0, y: 0, z: 0 };
