// Ten Lane Highway: a 6.6 km loop of motorway at dusk that never seems to end. Same returned interface as city.js and fern.js; hide and seek rules.
import * as THREE from 'three';
import { rng, clamp, GROUPS } from './config.js?v=myau8ht3';
import { makeTextures, L } from './city-tex.js?v=myau8ht3';
import { Builder, freeBuf, bakeMap, makeMaterial } from './city-gfx.js?v=myau8ht3';
import { NO_BREAKS } from './city-break.js?v=myau8ht3';
import { warmFog } from './track-gfx.js?v=myau8ht3';
import * as M from './hwy-map.js?v=myau8ht3';
import { HwyBuilder, roadMaterial, dryLand, makeSigns, signMaterial, makeSky, makeGlow, Oncoming, CHUNK, CHUNKS } from './hwy-gfx.js?v=myau8ht3';
import { kitRoad, layoutRoad, GALLERY, BAYS } from './hwy-layout.js?v=myau8ht3';
import { places } from './hwy-places.js?v=myau8ht3';
import { WATER, PL, onDeck } from './hwy-ground.js?v=myau8ht3';
import { floorIndex, buildGraph } from './hwy-nav.js?v=myau8ht3';
import { FernProps, KINDS } from './fern-props.js?v=myau8ht3';

const tick = () => new Promise((r) => setTimeout(r)), { LEN, EDGE, TUNNEL, wrap, gap } = M;
Object.assign(KINDS, {
  cone: { mass: 4, r: .3, h: .75, cyl: [.17, .36], g(B) { const o = (t, x) => ({ L: L.paint, t, skip: '', ...x }); B.box(-.21, 0, -.21, .21, .04, .21, o(0x2a2c2e)); for (const [y, h, a, b, t] of [[.04, .22, .17, .125, 0xd8662a], [.26, .16, .125, .092, 0xefeade], [.42, .1, .092, .07, 0xd8662a], [.52, .1, .07, .05, 0xefeade], [.62, .12, .05, .025, 0xd8662a]]) B.cyl(0, y, 0, a, h, 9, o(t, { r1: b, noCap: h < .11 || y < .6 ? 1 : 0 })); } },
  drum: { mass: 14, r: .4, h: 1.05, cyl: [.3, .5], g(B) { const o = (t, x) => ({ L: L.paint, t, skip: '', ...x }); for (let i = 0; i < 5; i++) B.cyl(0, i * .2, 0, .31 - i * .012, .2, 11, o(i % 2 ? 0xefeade : 0xd8662a, { noCap: i < 4 ? 1 : 0 })); } },
  hay: { mass: 34, r: .8, h: .7, col: [[.6, .3, .4, 0, .3, 0]], g(B) { B.box(-.6, 0, -.4, .6, .6, .4, { L: L.wood, t: 0xe0c070, skip: '' }); for (const x of [-.3, .3]) B.box(x - .02, -.0, -.41, x + .02, .61, .41, { L: L.paint, t: 0x7a5a34, skip: '' }); } },
});

function minimap(data) {
  const S = 1280, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d'), k = S / (2 * M.HALF), X = (v) => (v + M.HALF) * k, line = (f, s0, s1, w, col, st = 12) => { g.strokeStyle = col; g.lineWidth = w; g.beginPath(); for (let s = s0; s <= s1 + .01; s += st) { const p = f(Math.min(s, s1)); g.lineTo(X(p[0]), X(p[2])); } g.stroke(); };
  g.fillStyle = '#2b3a34'; g.fillRect(0, 0, S, S); g.lineCap = 'butt'; g.lineJoin = 'round'; const Zc = { service: '#4a5648', city: '#545a60', bridge: '#24475c', suburb: '#48603f', works: '#6a5c44', farm: '#706646', toll: '#5b5846', forest: '#2f4a35', tunnel: '#4a4640', valley: '#415a3e' };
  for (const z of M.zones) { line((s) => M.pos(s, 45), z.s0, z.s1, 250 * k, Zc[z.id]); line((s) => M.pos(s, -110), z.s0, z.s1, 110 * k, Zc[z.id]); }
  g.save(); g.setLineDash([6, 5]); line((s) => M.pos(s, -46), 0, TUNNEL.s0, 30 * k, '#646b70'); line((s) => M.pos(s, -46), TUNNEL.s1, LEN, 30 * k, '#646b70'); g.restore();
  for (const P of data.paths) { g.strokeStyle = P.dirt ? '#b39a70' : '#9aa3a8'; g.lineWidth = Math.max(3, P.w * k * 1.2); g.beginPath(); for (const p of P.line) g.lineTo(X(p.x), X(p.z)); g.stroke(); } for (const [s0, s1, u0, u1] of data.pave) line((s) => M.pos(s, (u0 + u1) / 2), s0, s0 + gap(s0, s1), Math.max(2, (u1 - u0) * k), '#838b90', 6);
  line((s) => M.pos(s, 0), 0, LEN, 54 * k, '#e9e4d6'); line((s) => M.pos(s, 0), 0, LEN, 46 * k, '#8f989e'); g.save(); g.setLineDash([5, 5]); for (const u of [-9, 0, 9]) line((s) => M.pos(s, u), 0, LEN, .8, 'rgba(255,255,255,.55)'); g.restore(); line((s) => M.pos(s, 0), TUNNEL.s0, TUNNEL.s1, 46 * k, 'rgba(38,34,30,.55)'); line((s) => M.pos(s, 13), M.WORKS.s0, M.WORKS.s1, 9 * k, '#d9822e');
  g.fillStyle = '#d8cfb8'; for (const q of data.plan) { g.beginPath(); for (const p of q) g.lineTo(X(p[0]), X(p[2])); g.fill(); }
  g.font = '700 15px sans-serif'; g.textAlign = 'center'; g.fillStyle = 'rgba(245,240,226,.9)'; for (const z of M.zones) { const p = M.pos((z.s0 + z.s1) / 2, 150); g.fillText(z.name, X(p[0]), X(p[2])); } return c;
}

export async function buildHighway(ctx, { seed = 7, onProgress = () => {} } = {}) {
  const { scene, renderer, physics, RAPIER } = ctx, q = ctx.quality || 'med', low = q === 'low', lvl = low ? 0 : q === 'med' ? 1 : 2, t0 = performance.now(), tm = {}, mark = (n) => { tm[n] = Math.round(performance.now() - t0); };
  onProgress(.02); const tex = await makeTextures(q, seed, Math.min(renderer.capabilities.getMaxAnisotropy(), low ? 4 : 8), (p) => onProgress(.02 + p * .38)); mark('tex');
  const root = new THREE.Group(); root.name = 'highway'; const sunDir = new THREE.Vector3(-.86, .215, .40).normalize(), uTime = { value: 0 }, own = [];
  // ---- build -------------------------------------------------------------------------------------------------------------
  const signs = makeSigns(q), B = new HwyBuilder(lvl), S = new HwyBuilder(2); S.kind = 's';
  const data = { tops: [], pools: {}, glow: [], hides: [], paths: [], gaps: [], ways: [], nets: [], plan: [], pave: [], props: [], foliage: new Map(), canopy: [], lamps: [], spawns: null, walks: [], boxes: [] };
  data.wall = (a, b, h, th = .5, below = .5) => { const l = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1, nx = -(b[2] - a[2]) / l * th / 2, nz = (b[0] - a[0]) / l * th / 2, ex = (b[0] - a[0]) / l * .02, ez = (b[2] - a[2]) / l * .02, p = []; for (const y of [h, -below]) for (const [q, sx, e] of [[a, 1, -1], [b, 1, 1], [b, -1, 1], [a, -1, -1]]) p.push([q[0] + nx * sx + ex * e, q[1] + y, q[2] + nz * sx + ez * e]); B.cols.push({ k: 'hull', p, slick: 1 }); };
  data.wallVis = (a, b, h, th, t, lay = L.concrete) => { const l = Math.hypot(b[0] - a[0], b[2] - a[2]); B.beam([a[0], a[1] + h / 2 - .1, a[2]], [b[0], b[1] + h / 2 - .1, b[2]], th, h + .2, { L: lay, t, ends: 1 }); void l; };
  data.hide = (name, s, u, yaw = 0, y) => { const p = M.pos(s, u), Y = y ?? K.floor(s, u); data.hides.push({ name, s: wrap(s), u, yaw: M.frame(s).yaw + yaw, pos: [p[0], Y, p[2]] }); };
  data.foliageAt = () => { let b = data.foliage.get(B.sec); if (!b) data.foliage.set(B.sec, b = freeBuf()); return b; };
  const K = kitRoad(B, S, data, signs); data.ground = K.ground; layoutRoad(B, S, K, data); onProgress(.5); await tick(); mark('road'); places(B, S, K, data, { signs, R: rng(seed * 7919 + 31), lvl }); onProgress(.6); await tick(); mark('places');
  const floorY = floorIndex(B, data, K.ground), nav = buildGraph(B, data, floorY), graph = nav.graph; onProgress(.7); await tick(); mark('nav');
  const colliders = []; B.colliders(RAPIER, physics, colliders); for (const c of B.cols) if (c.slick) c.ref?.setFriction(.3); mark('colliders'); onProgress(.76); await tick();
  // ---- meshes ---------------------------------------------------------------------------------------------------------------
  const bake = bakeMap([], sunDir, [], M.HALF, 32), U = { uSun: { value: sunDir }, uFogWarm: { value: new THREE.Color(.95, .42, .19) }, uFocus: { value: new THREE.Vector4(0, 0, 70, 0) } }, mm = (o) => makeMaterial(tex, bake, U, q, o), mat = dryLand(mm()), road = roadMaterial(mm()), over = dryLand(mm()), leaf = mm({ foliage: true }), signMat = signMaterial(signs, U); over.polygonOffset = true; over.polygonOffsetFactor = -1; over.polygonOffsetUnits = -2; own.push(signs.tex, signs.glow);
  const parts = [], add = (g, m, sec, o = {}) => { const x = new THREE.Mesh(g, m); x.receiveShadow = true; x.matrixAutoUpdate = false; Object.assign(x, o); root.add(x); parts.push({ x, sec, fine: o.fine }); return x; };
  for (const b of B.chunks.values()) add(b.geometry(), b.kind === 'r' ? road : b.kind === 'r2' ? over : mat, b.sec, { castShadow: b.kind === 'o', fine: b.kind === 'f' }); for (const b of S.chunks.values()) add(b.geometry(), signMat, b.sec); for (const [sec, b] of data.foliage) add(b.geometry(), leaf, sec, { castShadow: true });
  const mid = Array.from({ length: CHUNKS }, (_, i) => M.pos(i * CHUNK + CHUNK / 2, 0)); add(waterGeometry(), waterMaterial(tex, U, uTime), Math.floor((WATER.s0 + WATER.s1) / 2 / CHUNK), { renderOrder: 2, receiveShadow: false, water: 1 }); const water = parts[parts.length - 1]; water.wide = 1;
  const glow = makeGlow(data.glow, low); root.add(glow); const onc = new Oncoming(root, mat, q, seed); mark('mesh'); onProgress(.85); await tick();
  // ---- sky and light -----------------------------------------------------------------------------------------------------------
  scene.add(root); const sky = new THREE.Scene(), dome = makeSky(sunDir); sky.add(dome); const tm0 = renderer.toneMapping, rt0 = renderer.getRenderTarget(); renderer.toneMapping = THREE.NoToneMapping; const cube = new THREE.WebGLCubeRenderTarget(low ? 512 : q === 'med' ? 768 : 1024, { type: THREE.HalfFloatType, generateMipmaps: false }), cc = new THREE.CubeCamera(.1, 50, cube); cc.update(renderer, sky);
  dome.material.uniforms.disc.value = .1; const pm = new THREE.PMREMGenerator(renderer), env = pm.fromScene(sky, .01, .1, 50); pm.dispose(); renderer.toneMapping = tm0; renderer.setRenderTarget(rt0); dome.geometry.dispose(); dome.material.dispose();
  const old = { bg: scene.background, env: scene.environment, ei: scene.environmentIntensity, fog: scene.fog }; scene.background = cube.texture; scene.environment = env.texture; scene.environmentIntensity = 1.75; scene.fog = new THREE.FogExp2(0x4a4660, low ? .00235 : q === 'med' ? .0019 : .0016);
  const sun = new THREE.DirectionalLight(0xff9a58, 3.1), SR = low ? 50 : q === 'med' ? 66 : 84, SM = low ? 1024 : q === 'med' ? 1536 : 2048; sun.castShadow = true; sun.shadow.mapSize.set(SM, SM); Object.assign(sun.shadow.camera, { left: -SR, right: SR, top: SR, bottom: -SR, near: 5, far: 460 }); sun.shadow.camera.updateProjectionMatrix(); sun.shadow.bias = -.0004; sun.shadow.normalBias = low ? .12 : .08; sun.shadow.radius = 2.4; root.add(sun, sun.target); U.uFocus.value.z = SR; mark('light');
  // ---- things that move ----------------------------------------------------------------------------------------------------------
  const strip = ({ pos, yaw, name }) => ({ ...(name ? { name } : {}), pos: [pos[0], floorY(pos[0], pos[2], pos[1] + .2), pos[2]], yaw }), spawns = { seekers: data.spawns.seekers.map(strip), hiders: data.spawns.hiders.map(strip), menu: strip(data.spawns.menu) }, hideSpots = data.hides.map(strip);
  const props = new FernProps({ ctx, root, mat, B, data, floorY, avoid: [...spawns.seekers, ...spawns.hiders, spawns.menu, ...hideSpots], count: 999, lvl }); mark('props'); onProgress(.93);
  let traffic = null; try { const { Traffic } = await import('./hwy-traffic.js?v=myau8ht3'); traffic = new Traffic(ctx, root, M, { quality: q, seed }); } catch (e) { if (!/fetch|import|resolve|find module/i.test(String(e?.message))) console.error('traffic', e); } mark('traffic');
  const VIEW = low ? 640 : q === 'med' ? 820 : 980, FAR = low ? 150 : q === 'med' ? 260 : 400, nm = new Set(); traffic?.onNearMiss?.((e) => { for (const f of nm) f(e); });
  const lx = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), sunDir).normalize(), ly = new THREE.Vector3().crossVectors(sunDir, lx).normalize(), v = new THREE.Vector3(), cam = new THREE.Vector3(); let sNow = 0;
  const map = {
    id: 'highway', ...NO_BREAKS, half: M.HALF, spawns, hideSpots, graph, oneWay: nav.oneWay, lapLine: nav.lap, walks: data.walks, minimap: minimap(data), sunDir, sun, killY: -9, floorY, props, traffic, areaName: M.areaName, carriers: [],
    lap: { LEN, frame: M.frame, locate: M.locate, laneU: M.laneU, lanes: M.LANES, half: M.HALF_ROAD }, get hazards() { return traffic?.live || []; }, edgeOpen: () => true, nextOpen: () => 0, onNearMiss: (f) => { nm.add(f); return () => nm.delete(f); },
    indoor(x, y, z) { const { s, u } = M.locate(x, z), ry = M.roadY(s, u); if (s > TUNNEL.s0 && s < TUNNEL.s1 && Math.abs(u) < 36) return clamp(Math.min(s - TUNNEL.s0, TUNNEL.s1 - s) / 30, 0, 1); if (onDeck(s) && y < ry - 3 && Math.abs(u) < 24) return .45; return data.boxes.some(([a, b, c, d, h]) => gap(a, s) > 0 && gap(s, b) > 0 && u > c && u < d && y < ry + h) ? .5 : 0; },
    outOfBounds(x, y, z) { if (y < WATER.y - .4) return true; const { s, u } = M.locate(x, z), ry = M.roadY(s, u); if (u > 176 || u < -150 || y > ry + 90) return true; if (s > TUNNEL.s0 + 2 && s < TUNNEL.s1 - 2) return u > 36.2 || u < -30 || y > ry + 12; return u < -EDGE - 2.2 && u > PL - 2 && y > ry - 1.2 && y < ry + 2.6; },
    preStep(H, clock) { traffic?.preStep(H, clock, ctx.cars?.()); }, postStep(H) { props.postStep(H); traffic?.postStep(H); }, sync(a, dt) { props.sync(a); traffic?.sync(a, dt); },
    update(dt, f, camera = ctx.camera) { uTime.value += dt; props.update(dt, f); if (camera) camera.getWorldPosition(cam); else cam.copy(f); if (cam.distanceTo(f) > 400) cam.copy(f); const l = M.locate(cam.x, cam.z); sNow = l.s; const inT = l.s > TUNNEL.s0 + 20 && l.s < TUNNEL.s1 - 20;
      for (const p of parts) { if (p.wide) { p.x.visible = !inT && l.s > 900 && l.s < 2900; continue; } const c = p.sec * CHUNK + CHUNK / 2, d = Math.min(Math.abs(gap(l.s, c)), 1e4), m = mid[p.sec], r = Math.hypot(m[0] - cam.x, m[2] - cam.z); p.x.visible = p.fine ? r < FAR + CHUNK / 2 : d < VIEW + CHUNK / 2 && r < VIEW + CHUNK / 2 && !(inT && (c < TUNNEL.s0 - 330 || c > TUNNEL.s1 + 440)); }
      onc.update(dt, l.s); onc.mesh.visible = onc.pt.visible = !(l.s > TUNNEL.s0 + 60 && l.s < TUNNEL.s1 - 60); traffic?.update(dt, f, camera);
      const ts = 2 * SR / SM, a = Math.round(f.dot(lx) / ts) * ts, b = Math.round(f.dot(ly) / ts) * ts; v.copy(lx).multiplyScalar(a).addScaledVector(ly, b).addScaledVector(sunDir, f.dot(sunDir)); sun.target.position.copy(v); sun.position.copy(v).addScaledVector(sunDir, 250); U.uFocus.value.set(f.x, f.z, SR, f.y); sun.target.updateMatrixWorld(); },
    resetProps() { props.reset(); traffic?.reset?.(); },
    dispose() { traffic?.dispose(); props.dispose(); onc.dispose(); for (const c of colliders) physics.removeCollider(c, false); scene.remove(root); root.traverse((o) => { o.geometry?.dispose(); o.material?.dispose?.(); o.customDepthMaterial?.dispose(); if (o.isInstancedMesh) o.dispose(); }); for (const m of [mat, road, over, leaf, signMat]) m.dispose(); root.clear(); colliders.length = 0; for (const t of own) t.dispose(); tex.A.dispose(); tex.B?.dispose(); tex.N.dispose(); bake.tex.dispose(); env.dispose(); cube.dispose(); sun.shadow.map?.dispose(); sun.dispose(); scene.background = old.bg; scene.environment = old.env; scene.environmentIntensity = old.ei; scene.fog = old.fog; nm.clear(); },
    stats: { timings: tm, colliders: colliders.length, lost: nav.lost },
  };
  void GROUPS; void Builder; void BAYS; void GALLERY; map.update(0, new THREE.Vector3(...spawns.menu.pos)); mark('total'); onProgress(1); return map;
}

function waterGeometry() { const p = [], n = [], ix = [], y = WATER.y; const N = 24; for (let i = 0; i <= N; i++) { const s = WATER.s0 - 60 + (WATER.s1 - WATER.s0 + 120) * i / N; for (const u of [-520, 520]) { const q = M.pos(s, u); p.push(q[0], y, q[2]); n.push(0, 1, 0); } if (i < N) { const a = i * 2; ix.push(a, a + 1, a + 3, a, a + 3, a + 2); } } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); g.setIndex(ix); g.computeBoundingSphere(); return g; }
function waterMaterial(tex, U, uTime) { const m = new THREE.MeshStandardMaterial({ color: 0x141c28, roughness: .12, side: THREE.DoubleSide }); warmFog(m, { ...U, uT: uTime, uN: { value: tex.N } }, { fragment: '{ float w1 = texture2D(uN, vWP.xz * .021 + vec2(uT * .009, uT * .005)).g, w2 = texture2D(uN, vWP.zx * .08 - vec2(uT * .016, uT * .024)).g; float fd = 1. / (1. + vViewPosition.z * .004); normal = normalize((viewMatrix * vec4(normalize(vec3((w1 - .5) * .22 * fd, 1., (w2 - .5) * .22 * fd)), 0.)).xyz); }', key: 'hwywater' }); const base = m.onBeforeCompile; m.onBeforeCompile = (s, r) => { base(s, r); s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uT; uniform sampler2D uN;'); }; return m; }
