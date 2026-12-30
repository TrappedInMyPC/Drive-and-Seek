// Car materials. One "uber" material reads paint / roughness / metalness / lamp id from vertex attributes.
import * as THREE from 'three';

const VERT_HEAD = 'attribute vec4 aMat;\nattribute float aWear;\nvarying vec4 vMat;\nvarying float vWear;\nvarying vec3 vObj;\n#include <common>';
// Decals: aDecal = u, v on a panel + slot (1 bonnet, 2 roof, 3 boot, 4 left, 5 right), worked out once from the undented body.
export const DECAL_REGION = { left: [0, 0, 1, 0.198], right: [0, 0.202, 1, 0.198], bonnet: [0, 0.405, 0.36, 0.595], roof: [0.365, 0.405, 0.31, 0.595], boot: [0.68, 0.405, 0.32, 0.595] };   // atlas, x y w h
const RG = (k) => 'vec4(' + DECAL_REGION[k].map((v) => v.toFixed(3)).join(',') + ')';
const VERT_BODY = '#include <begin_vertex>\nvMat = aMat; vWear = aWear; vObj = position;';
const NOISE = `
float h31(vec3 p){ p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float n31(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f);
  return mix(mix(mix(h31(i), h31(i + vec3(1,0,0)), f.x), mix(h31(i + vec3(0,1,0)), h31(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(h31(i + vec3(0,0,1)), h31(i + vec3(1,0,1)), f.x), mix(h31(i + vec3(0,1,1)), h31(i + vec3(1,1,1)), f.x), f.y), f.z); }`;

export function bodyMaterial(u, quality) {
  const high = quality === 'high';
  const m = high ? new THREE.MeshPhysicalMaterial({ clearcoat: 1, clearcoatRoughness: 0.05 }) : new THREE.MeshStandardMaterial();
  m.vertexColors = true; m.roughness = 1; m.metalness = 1;
  m.side = THREE.DoubleSide; m.shadowSide = THREE.BackSide;   // panels have an inside: plain dark lining
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', 'attribute vec3 aDecal; varying vec3 vDcl; uniform vec4 uDcOn;\n' + VERT_HEAD).replace('#include <begin_vertex>', VERT_BODY + ' vDcl = aDecal; if (aDecal.z < -.5 && dot(uDcOn, step(abs(vec4(1., 2., 3., 4.) + aDecal.z), vec4(.2))) > .5) transformed = vec3(0.);');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec4 vMat; varying float vWear; varying vec3 vObj; varying vec3 vDcl; uniform sampler2D uDecal; float gDec;
uniform vec3 uPaint; uniform float uHead, uTail, uBrake, uRev, uHeat, uFresh, uChar, uEmber;
float gBare, gBurn;${NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
{ float paint = step(.5, vMat.x);
  diffuseColor.rgb = mix(diffuseColor.rgb, uPaint * vColor, paint);
  { float ds = floor(vDcl.z + .5); vec2 du = vDcl.xy; if (ds > 4.5) du.x = 1. - du.x;   // stickers read the right way round on both sides
    vec4 rg = ds > 4.5 ? ${RG('right')} : ds > 3.5 ? ${RG('left')} : ds > 2.5 ? ${RG('boot')} : ds > 1.5 ? ${RG('roof')} : ${RG('bonnet')};
    vec4 dc = texture2D(uDecal, rg.xy + clamp(du, 0., 1.) * rg.zw); vec2 dm = step(vec2(0.), du) * step(du, vec2(1.));
    gDec = dc.a * dm.x * dm.y * step(.5, ds) * paint * (gl_FrontFacing ? .97 : 0.);
    vec3 dk = dc.rgb / max(dc.a, .004); diffuseColor.rgb = mix(diffuseColor.rgb, dk * dk * (dk * .305306 + .682171) * .86 + dk * .0107, gDec); }
  gBare = 0.;
  if (vWear > .02) {
    float a = n31(vObj * 9.), b = n31(vObj * vec3(38., 38., 9.));
    gBare = smoothstep(.0, .16, vWear - .30 - a * .42 - b * .22) * paint;
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.20, .205, .21) * (.55 + .7 * b), gBare);
    diffuseColor.rgb *= 1. - .35 * vWear * (1. - gBare) * a;
  }
  float grime = smoothstep(-.02, -.30, vObj.y) * .38;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.07, .063, .055), grime * paint);
  if (!gl_FrontFacing) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.045, .043, .042), paint);
  gBurn = 0.;
  if (uChar > .001) { float s1 = n31(vObj * 5.), s2 = n31(vObj * 23.); gBurn = clamp(uChar * 1.7 - s1 * .5, 0., 1.);
    vec3 soot = mix(vec3(.007, .0065, .006), vec3(.060, .038, .024), smoothstep(.55, .95, s2) * .7 + smoothstep(.6, .9, s1) * .3); diffuseColor.rgb = mix(diffuseColor.rgb, soot, gBurn); }
}`)
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor = clamp(vMat.y + gBare * .22 + smoothstep(-.02, -.30, vObj.y) * .16 * step(.5, vMat.x), .03, 1.); roughnessFactor = mix(roughnessFactor, .93, gBurn);`)
      .replace('#include <metalnessmap_fragment>', `float metalnessFactor = mix(vMat.z * (1. - .9 * gDec), .75, gBare) * (1. - .85 * gBurn); if (!gl_FrontFacing && vMat.x > .5) { roughnessFactor = .85; metalnessFactor = 0.; }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
{ float id = floor(vMat.w * 10. + .5); float ok = 1. - smoothstep(.45, .8, vWear);
  if (id == 1.) totalEmissiveRadiance += vec3(1., .93, .80) * uHead * 7. * ok;
  else if (id == 2.) totalEmissiveRadiance += vec3(1., .02, .012) * (uTail * .8 + uBrake * 1.5) * ok;
  else if (id == 3.) totalEmissiveRadiance += vec3(1., .02, .012) * uBrake * 2.4 * ok;
  else if (id == 4.) totalEmissiveRadiance += vec3(1., .96, .9) * uRev * 3. * ok;
  else if (id == 5.) totalEmissiveRadiance += vec3(1., .42, .05) * uTail * .9 * ok;
  else if (id == 6.) totalEmissiveRadiance += vec3(1., .33, .08) * uHeat * 3.;
  if (uEmber > .001) { float hot = smoothstep(.48, .80, n31(vObj * 2.6 + 3.)), vein = 1. - smoothstep(.0, .085, abs(n31(vObj * 8.) - .5)), glow = hot * (vein * .9 + .10); totalEmissiveRadiance += mix(vec3(.55, .035, .004), vec3(1., .26, .04), glow) * glow * uEmber * 1.7; }
  if (uFresh > .01) totalEmissiveRadiance += vec3(1., .72, .3) * uFresh * vWear * .8;
  if (!gl_FrontFacing) totalEmissiveRadiance = vec3(0.);
}`);
    if (high) s.fragmentShader = s.fragmentShader.replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
material.clearcoat *= (gl_FrontFacing ? 1. : 0.) * step(.5, vMat.x) * (1. - gBare) * (1. - .5 * vWear) * (1. - gBurn);`);
  };
  m.customProgramCacheKey = () => 'hs-body-' + (high ? 'h' : 'm');
  return m;
}

export function glassMaterial(u, quality) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.05, metalness: 0, transparent: true, opacity: 1, depthWrite: false, envMapIntensity: quality === 'low' ? 1.3 : 1.5 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', VERT_HEAD).replace('#include <begin_vertex>', VERT_BODY);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec4 vMat; varying float vWear; varying vec3 vObj; uniform float uGhost; float gCrack;
vec2 h22(vec2 p){ return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453); }
float shards(vec2 p){ vec2 n = floor(p), f = fract(p); float a = 8., b = 8.; for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) { vec2 g = vec2(i, j), r = g + h22(n + g) - f; float d = dot(r, r); if (d < a) { b = a; a = d; } else if (d < b) b = d; } return sqrt(b) - sqrt(a); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
gCrack = 0.; diffuseColor.a = vMat.x;
if (vWear > .05 && vMat.w < .5) {
  vec2 q = vec2(vObj.x + abs(vObj.z), vObj.y * 1.4 + vObj.x * .5);
  float big = 1. - smoothstep(.0, .045, shards(q * 3.6 + 3.)), small = 1. - smoothstep(.0, .10, shards(q * 11.));
  gCrack = clamp(big * smoothstep(.05, .3, vWear) + small * smoothstep(.45, .9, vWear) * .8, 0., 1.);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.72, .78, .80), gCrack); diffuseColor.a = max(diffuseColor.a, gCrack * .85);
}
diffuseColor.a *= 1. - uGhost * .6;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(.05, .7, gCrack);')
      // reflections stay visible on clear glass: fresnel lifts the alpha
      .replace('#include <opaque_fragment>', `{ float fr = pow(1. - clamp(abs(dot(normalize(vViewPosition), normal)), 0., 1.), 4.); diffuseColor.a = clamp(diffuseColor.a + fr * .55 * (1. - uGhost), 0., 1.); }
#include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'hs-glass';
  return m;
}

export function glowMaterial(u) { // one Points draw for all lamp glows
  return new THREE.ShaderMaterial({
    uniforms: { ...u, uPx: { value: 900 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `attribute vec3 aDir; attribute float aKind; uniform float uHead, uTail, uBrake, uRev, uPx; varying vec3 vCol;
void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.); vec3 n = normalize(normalMatrix * aDir); float f = dot(n, normalize(-mv.xyz)); f = smoothstep(.05, .95, f);
  float k = aKind < .5 ? uHead : aKind < 1.5 ? (uBrake * .8 + uTail * .22) : uRev * .5;
  vCol = (aKind < .5 ? vec3(1., .88, .68) : aKind < 1.5 ? vec3(1., .06, .03) : vec3(1.)) * k * f;
  float dist = length(mv.xyz); mv.xyz *= max(.3, 1. - .7 / dist);
  gl_Position = projectionMatrix * mv; gl_PointSize = k * f < .01 ? 0. : clamp(uPx * (aKind < .5 ? .72 : .5) * (.55 + .45 * f) / -mv.z, 0., 260.); }`,
    fragmentShader: `varying vec3 vCol; void main(){ vec2 p = gl_PointCoord * 2. - 1.; float d = length(p); if (d > 1.) discard; float g = pow(1. - d, 3.) * .75 + pow(max(0., 1. - d * 3.2), 2.) * .8; gl_FragColor = vec4(vCol * g, 1.);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`,
  });
}

export function shadowMaterial() { // soft contact shade under the car
  return new THREE.ShaderMaterial({
    uniforms: { uK: { value: 1 } }, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv * 2. - 1.; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: 'varying vec2 vUv; uniform float uK; void main(){ vec2 q = max(abs(vUv) - vec2(.52, .74), 0.) / vec2(.48, .26); float a = smoothstep(1., 0., length(q)); gl_FragColor = vec4(0., 0., 0., a * a * .72 * uK); }',
  });
}
