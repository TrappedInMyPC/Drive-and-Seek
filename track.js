// The speedway: a banked oval with an infield you can fly across. Same returned interface as city.js.
import * as THREE from 'three';
import { rng, clamp } from './config.js?v=myae73s4';
import { makeTextures } from './city-tex.js?v=myae73s4';
import { freeBuf, bakeMap, makeMaterial, makeSky } from './city-gfx.js?v=myae73s4';
import { layout, buildGraph, TrackBuilder } from './track-layout.js?v=myae73s4';
import { makeAtlas, chainTexture, crowdTexture, flatGeometry, warmFog, makeCrowd, raceMaterial } from './track-gfx.js?v=myae73s4';
import { TrackProps } from './track-props.js?v=myae73s4';
import { Hazards } from './track-hazards.js?v=myae73s4';
import * as T from './track-geom.js?v=myae73s4';
import { NO_BREAKS } from './city-break.js?v=myae73s4';

const tick = () => new Promise((r) => setTimeout(r));
const TOPS = (() => { const out = []; for (let i = 0; i < 210; i++) { const a = i * T.LAP / 210, b = (i + 1) * T.LAP / 210; out.push([T.onTrack(a, 13.3, 1.1), T.onTrack(a, 14.2, 1.1), T.onTrack(b, 14.2, 1.1), T.onTrack(b, 13.3, 1.1)]); } return out; })();

function areaName(x, z, y = 0) {
  const { s, u } = T.locate(x, z);
  if (y < -.9 && T.inCut(x, z)) return x < 0 ? 'West Tunnel' : 'East Tunnel';
  if (z < -156 && Math.abs(x) < T.YARD.x + 2) return 'Overflow Car Park';
  if (u > -20.5) { if (s < T.S_T1) return Math.abs(s - 200) < 40 ? 'Start Finish Line' : 'Front Straight'; if (s < T.S_BACK) return s < T.S_T1 + T.ARC / 2 ? 'Turn One' : 'Turn Two'; if (s < T.S_T3) return 'Back Straight'; return s < T.S_T3 + T.ARC / 2 ? 'Turn Three' : 'Turn Four'; }
  if (Math.abs(x) < 56.5 && z > 76.5 && z < 97.2) return 'Garage'; if (z > 97 && Math.abs(x) < 165) return 'Pit Lane';
  const t = x * T.BIG.dx + z * T.BIG.dz, l = -x * T.BIG.dz + z * T.BIG.dx; if (Math.abs(l) < 12 && Math.abs(t) < 180) return 'The Big Leap';
  if (Math.abs(Math.abs(x) - T.CUT.x) < 9 && Math.abs(z) < 62) return x > 0 ? 'East Cut' : 'West Cut'; if (Math.abs(x) > 236) return x > 0 ? 'Turn One Hill' : 'Turn Three Hill';
  if (Math.abs(x) > 130) return x > 0 ? 'East Yard' : 'West Yard'; if (z < -20 && x < -20 && x > -110) return 'Team Paddock'; if (z > 18 && x > 20 && x < 80) return 'Service Yard'; if (z < -60 && Math.abs(x) < 50) return 'Hospitality Row'; return 'Infield';
}

function drawMinimap(data) {
  const S = 512, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d'), k = S / (2 * T.HALF), X = (v) => (v + T.HALF) * k, box = (x0, z0, x1, z1, col) => { g.fillStyle = col; g.fillRect(X(x0), X(z0), (x1 - x0) * k, (z1 - z0) * k); };
  g.fillStyle = '#2c333b'; g.fillRect(0, 0, S, S); const oval = (u) => { g.beginPath(); for (let s = 0; s <= T.LAP; s += 8) { const f = T.frame(s); g.lineTo(X(f.x + f.ox * u), X(f.z + f.oz * u)); } g.closePath(); };
  box(-120, -240, 120, -155, '#4d565e'); oval(-14); g.fillStyle = '#46563f'; g.fill(); box(-160, 101, 160, 120, '#6a747d'); box(-108, -80, -24, -22, '#5a5f55'); box(24, 22, 78, 76, '#5a5f55'); box(134, 2, 204, 66, '#5e5849'); box(-204, -66, -134, -2, '#5e5849');
  g.lineCap = 'round'; const path = (pts, col, w) => { g.strokeStyle = col; g.lineWidth = w; g.beginPath(); for (const [x, z] of pts) g.lineTo(X(x), X(z)); g.stroke(); }, d = (t) => [t * T.BIG.dx, t * T.BIG.dz];
  path([d(-196), d(196)], '#7a848d', 9); for (const s of [1, -1]) { const p = []; for (let i = -8; i <= 8; i++) { const q = Math.PI / 2 * Math.abs(i) / 8, sg = i < 0 ? 1 : -1; p.push([s * (163 + Math.cos(q > 0 ? q : 0) * 62), sg * (58 + Math.sin(q) * 62)]); } path(p, '#7a848d', 7); }
  oval(0); g.strokeStyle = '#aab2b8'; g.lineWidth = 28 * k; g.stroke(); oval(-13); g.strokeStyle = '#e8b43c'; g.lineWidth = 1; g.stroke();
  for (const s of [1, -1]) { path([d(s * 90), d(s * 32)], '#d9b04a', 9); path([[s * 225, 57], [s * 225, 21]], '#d9b04a', 7); path([[s * 225, -57], [s * 225, -21]], '#d9b04a', 7); } path([d(-10), d(10)], '#d9b04a', 7); for (const h of T.KICKERS) { const a = T.onTrack(h.s, h.u), b = T.onTrack(h.s + h.len, h.u); path([[a[0], a[2]], [b[0], b[2]]], '#d9b04a', 4); }
  for (const x of T.TUN.xs) path([[x, -82], [x, -193]], 'rgba(120,190,230,.75)', 5); box(-56, 77, 56, 97, '#c9c2b2'); for (const [x0, z0, x1, z1] of data.plan) box(x0, z0, x1, z1, '#c9c2b2'); box(199 - T.LS, 126, 201 - T.LS, 154, '#ffffff'); return c;
}

export async function buildTrack(ctx, { seed = 7, onProgress = () => {} } = {}) {
  const { scene, renderer, physics, RAPIER } = ctx, q = ctx.quality || 'med', low = q === 'low', lvl = low ? 0 : q === 'med' ? 1 : 2, t0 = performance.now(), tm = {};
  onProgress(.02); const aniso = Math.min(renderer.capabilities.getMaxAnisotropy(), low ? 4 : 8), tex = await makeTextures(q, seed, aniso, (p) => onProgress(.02 + p * .4)); tm.tex = performance.now() - t0;
  const root = new THREE.Group(); root.name = 'speedway'; const sunDir = new THREE.Vector3(-.74, .47, -.46).normalize(), own = [];

  // ---- world ------------------------------------------------------------------------------------------
  const atlas = makeAtlas(q), B = new TrackBuilder(lvl), D = new TrackBuilder(lvl), Rd = new TrackBuilder(lvl), Tk = new TrackBuilder(lvl); D.force = freeBuf(); Rd.force = freeBuf();
  const data = { lamps: [], hides: [], plan: [], canopy: [], glass: [], foliage: freeBuf(), far: freeBuf(), spawns: null };
  const { phys } = layout({ B, Rd, Tk, D, R: rng(seed * 7919 + 5), data, atlas }); onProgress(.5); await tick(); tm.layout = performance.now() - t0;
  const nav = buildGraph(B, data), floorY = T.floorY; onProgress(.58); await tick(); tm.graph = performance.now() - t0;
  const bake = bakeMap([...B.tops, ...TOPS], sunDir, data.lamps, 400, low ? 768 : 1280); onProgress(.68); await tick(); tm.bake = performance.now() - t0;
  const colliders = []; B.colliders(RAPIER, physics, colliders); for (const k in phys) colliders.push(physics.createCollider(phys[k].desc(RAPIER).setFriction(k === 'wall' ? .35 : 1).setRestitution(.05).setCollisionGroups(1 << 16 | 0xffff)));

  // ---- meshes -----------------------------------------------------------------------------------------
  const uTime = { value: 0 }, U = { uSun: { value: sunDir }, uFogWarm: { value: new THREE.Color(1.05, .62, .34) }, uFocus: { value: new THREE.Vector4(0, 0, 70, 0) } };
  const mat = makeMaterial(tex, bake, U, q), road = makeMaterial(tex, bake, U, q), decal = makeMaterial(tex, bake, U, q, { decal: true }), leaf = makeMaterial(tex, bake, U, q, { foliage: true }), race = raceMaterial(makeMaterial(tex, bake, U, q));
  road.polygonOffset = true; road.polygonOffsetFactor = -1; road.polygonOffsetUnits = -2;
  const add = (g, m, o = {}) => { const x = new THREE.Mesh(g, m); x.receiveShadow = true; x.matrixAutoUpdate = false; Object.assign(x, o); root.add(x); return x; };
  for (const m of B.meshes(mat, q === 'high')) root.add(m); for (const m of Tk.meshes(race, false)) root.add(m);
  add(Rd.force.geometry(), road, { renderOrder: 0 }); add(D.force.geometry(), decal, { renderOrder: 1 }); add(data.foliage.geometry(), leaf); add(data.far.geometry(), mat, { receiveShadow: false });
  if (q !== 'high') { const s = add(B.proxy(), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }), { castShadow: true, renderOrder: -5 }); s.receiveShadow = false; }
  { // ramps, table and outer wall throw their own shadows on phones
    if (q !== 'high') { const v = [], ix = []; for (const n in phys) if (/^(ramp|table|kick)/.test(n)) { const b = v.length / 3; v.push(...phys[n].v); for (const i of phys[n].i) ix.push(i + b); } const k = v.length / 3; TOPS.forEach((t, i) => { v.push(...t[1], t[1][0], t[1][1] - 2.4, t[1][2], ...t[2], t[2][0], t[2][1] - 2.4, t[2][2]); const n = k + i * 4; ix.push(n, n + 1, n + 3, n, n + 3, n + 2); }); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setIndex(ix); g.computeBoundingSphere(); add(g, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide }), { castShadow: true, receiveShadow: false, renderOrder: -5 }); } }
  const boards = warmFog(new THREE.MeshStandardMaterial({ map: atlas.tex, roughness: .55, alphaTest: .45, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -3 }), U); add(flatGeometry(data.boards), boards);
  const chain = chainTexture(), fence = warmFog(new THREE.MeshStandardMaterial({ map: chain, roughness: .5, metalness: .3, transparent: true, depthWrite: false, side: THREE.DoubleSide, opacity: .8 }), U); add(flatGeometry(data.fence), fence, { renderOrder: 3, receiveShadow: false });
  const people = crowdTexture(q), crowd = warmFog(new THREE.MeshStandardMaterial({ map: people, roughness: .95, alphaTest: .5, side: THREE.DoubleSide }), { ...U, uT: uTime }, { head: 'uniform float uT;', vertex: 'transformed.y += max(0., sin(uT * 2.3 + position.x * 1.7 + position.y * 5.)) * .07 * uv.y;', key: 'crowdrow' }); add(flatGeometry(data.crowd), crowd, { receiveShadow: !low });
  own.push(atlas.tex, chain, people);
  for (const m of makeCrowd(data.seats.filter((_, i) => i % (low ? 2 : 1) === 0), U, uTime, low)) root.add(m);
  onProgress(.78); await tick(); tm.mesh = performance.now() - t0;

  // ---- sky and light ----------------------------------------------------------------------------------
  scene.add(root); const skyScene = new THREE.Scene(), dome = makeSky(sunDir); skyScene.add(dome); const tm0 = renderer.toneMapping, rt0 = renderer.getRenderTarget(); renderer.toneMapping = THREE.NoToneMapping;
  const cube = new THREE.WebGLCubeRenderTarget(low ? 384 : q === 'med' ? 640 : 1024, { type: THREE.HalfFloatType, generateMipmaps: false }), cc = new THREE.CubeCamera(.1, 50, cube); cc.update(renderer, skyScene);
  dome.material.uniforms.disc.value = .12; const pm = new THREE.PMREMGenerator(renderer), env = pm.fromScene(skyScene, .01, .1, 50); pm.dispose(); renderer.toneMapping = tm0; renderer.setRenderTarget(rt0); dome.geometry.dispose(); dome.material.dispose();
  const old = { bg: scene.background, env: scene.environment, ei: scene.environmentIntensity, fog: scene.fog }; scene.background = cube.texture; scene.environment = env.texture; scene.environmentIntensity = 1.05; scene.fog = new THREE.FogExp2(0xa2988f, .00165);
  const sun = new THREE.DirectionalLight(0xffc792, 5.0), SR = low ? 52 : q === 'med' ? 66 : 84, SM = low ? 1024 : q === 'med' ? 1536 : 2048; sun.castShadow = true; sun.shadow.mapSize.set(SM, SM); Object.assign(sun.shadow.camera, { left: -SR, right: SR, top: SR, bottom: -SR, near: 5, far: 420 }); sun.shadow.camera.updateProjectionMatrix(); sun.shadow.bias = -.0004; sun.shadow.normalBias = low ? .1 : .07; sun.shadow.radius = 2.2; root.add(sun, sun.target); U.uFocus.value.z = SR;

  // ---- spawns, loose props, hazards ---------------------------------------------------------------------
  const fix = (s) => ({ ...s, pos: [s.pos[0], floorY(s.pos[0], s.pos[2], s.pos[1]), s.pos[2]] }), spawns = { seekers: data.spawns.seekers.map(fix), hiders: data.spawns.hiders.map(fix), menu: fix(data.spawns.menu) }, hideSpots = data.hides.map(fix);
  const props = new TrackProps({ ctx, root, mat, R: rng(seed * 104729 + 9), count: low ? 120 : q === 'med' ? 170 : 220, avoid: [...spawns.seekers, ...spawns.hiders, spawns.menu, ...hideSpots].map((s) => s.pos), lvl, clear: nav.clear, graph: nav.graph });
  const hz = new Hazards(ctx, root, mat, B); tm.props = performance.now() - t0; onProgress(.94);

  const UP = new THREE.Vector3(0, 1, 0), lx = new THREE.Vector3().crossVectors(UP, sunDir).normalize(), ly = new THREE.Vector3().crossVectors(sunDir, lx).normalize(), v = new THREE.Vector3(), carriers = new Map();
  const map = {
    id: 'speedway', ...NO_BREAKS, half: T.HALF, spawns, hideSpots, graph: nav.graph, lapLine: nav.lapLine, leaps: nav.leaps, walks: [], hazards: hz.live, carriers, minimap: drawMinimap(data), sunDir, sun, killY: -9.5, floorY, props, areaName,
    edgeOpen: () => true, nextOpen: () => 0,
    indoor(x, y, z) { if (y < -.6 && T.inCut(x, z)) { const d = z > T.TUN.z1 || z < T.TUN.z2 ? 0 : Math.min(T.TUN.z1 - z, z - T.TUN.z2); return clamp(d / 8, 0, 1) * .95; } return Math.abs(x) < 56 && z > 77 && z < 97 && y < 6 ? clamp((97 - z) / 8, 0, 1) * .6 : 0; },
    outOfBounds(x, y, z) { if (y < -9.5 || y > 90) return true; if (Math.abs(x) < T.YARD.x + 1 && z > T.YARD.z1 - 1 && z < -152) return false; return T.locate(x, z).u > T.UW + 2.5; },
    preStep(H, clock) { hz.preStep(H, clock); }, postStep(H) { props.postStep(H); }, sync(a) { props.sync(a); hz.sync(a); },
    update(dt, f) { uTime.value += dt; const ts = 2 * SR / SM, a = Math.round(f.dot(lx) / ts) * ts, b = Math.round(f.dot(ly) / ts) * ts; v.copy(lx).multiplyScalar(a).addScaledVector(ly, b).addScaledVector(sunDir, f.dot(sunDir)); sun.target.position.copy(v); sun.position.copy(v).addScaledVector(sunDir, 230); U.uFocus.value.set(f.x, f.z, SR, f.y); sun.target.updateMatrixWorld(); },
    resetProps() { props.reset(); },
    dispose() { hz.dispose(); props.dispose(); for (const c of colliders) physics.removeCollider(c, false); scene.remove(root); root.traverse((o) => { if (o.isInstancedMesh) o.dispose(); o.geometry?.dispose(); o.material?.dispose?.(); }); for (const m of [mat, road, decal, leaf, race]) m.dispose(); for (const t of own) t.dispose(); tex.A.dispose(); tex.B?.dispose(); tex.N.dispose(); bake.tex.dispose(); env.dispose(); cube.dispose(); sun.shadow.map?.dispose(); sun.dispose(); scene.background = old.bg; scene.environment = old.env; scene.environmentIntensity = old.ei; scene.fog = old.fog; },
    stats: { timings: tm, colliders: colliders.length, lap: T.LAP },
  };
  map.update(0, new THREE.Vector3(...spawns.menu.pos)); tm.total = performance.now() - t0; onProgress(1); return map;
}
