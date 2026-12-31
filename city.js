// The city: physical world, visuals, light, breakable street furniture, navigation graph and minimap.
import * as THREE from 'three';
import { rng, clamp } from './config.js?v=myau8ht3';
import { makeTextures, L } from './city-tex.js?v=myau8ht3';
import { Builder, freeBuf, bakeMap, makeMaterial, makeSky } from './city-gfx.js?v=myau8ht3';
import { layout, HALF, WATER_Y, RIVER_Y } from './city-layout.js?v=myau8ht3';
import { Props, makeBlocker } from './city-props.js?v=myau8ht3';
import { Hazards, bridgeEdges } from './city-hazards.js?v=myau8ht3';
import { Breaks } from './city-break.js?v=myau8ht3';
import { Fun, FUN_ZONES, RAIL, BOWL, SAW } from './city-fun.js?v=myau8ht3';

const tick = () => new Promise(r => setTimeout(r));

function floorIndex(B, data) { // highest drivable surface at (x,z) not above hint + .7
  const tris = []; const add = (a, b, c) => { const D = (b[0] - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (b[2] - a[2]); if (Math.abs(D) > 1e-9) tris.push([Math.min(a[0], b[0], c[0]), Math.max(a[0], b[0], c[0]), Math.min(a[2], b[2], c[2]), Math.max(a[2], b[2], c[2]), a, b, c, D]); };
  for (const q of B.tops) { add(q[0], q[1], q[2]); add(q[0], q[2], q[3]); }
  const cells = new Map(), C = 16, put = (x0, x1, z0, z1, o) => { for (let i = Math.floor(x0 / C); i <= Math.floor(x1 / C); i++) for (let j = Math.floor(z0 / C); j <= Math.floor(z1 / C); j++) { const k = i * 1000 + j; let l = cells.get(k); if (!l) cells.set(k, l = []); l.push(o); } };
  for (const t of tris) put(t[0], t[1], t[2], t[3], t);
  const pads = B.cols.filter(c => c.pad).map(c => { const p = c.p, x = p.map(q => q[0]), z = p.map(q => q[2]); return [Math.min(...x) + .06, Math.min(...z) + .06, Math.max(...x) - .06, Math.max(...z) - .06, Math.max(...p.map(q => q[1]))]; });
  const fl = [...data.floors, ...pads];
  return (x, z, hint = 0) => {
    let best = -99; for (const r of fl) if (x >= r[0] && x <= r[2] && z >= r[1] && z <= r[3] && r[4] <= hint + .7 && r[4] > best && !(r[4] === 0 && data.isCut(x, z) && hint < -1)) best = r[4];
    for (const t of cells.get(Math.floor(x / C) * 1000 + Math.floor(z / C)) || []) { if (x < t[0] || x > t[1] || z < t[2] || z > t[3]) continue; const [, , , , a, b, c, D] = t, u = ((x - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (z - a[2])) / D, v = ((b[0] - a[0]) * (z - a[2]) - (x - a[0]) * (b[2] - a[2])) / D; if (u < -.001 || v < -.001 || u + v > 1.001) continue; const y = a[1] + u * (b[1] - a[1]) + v * (c[1] - a[1]); if (y <= hint + .7 && y > best) best = y; }
    return best < -90 ? hint : best;
  };
}

function buildGraph(paths, floorY) { // merge shared points, split where lines meet or cross at the same level
  const nodes = [], E = new Map(), key = (a, b) => a < b ? a * 65536 + b : b * 65536 + a;
  const node = p => { for (let i = 0; i < nodes.length; i++) { const n = nodes[i]; if (Math.abs(n[0] - p[0]) < .9 && Math.abs(n[2] - p[2]) < .9 && Math.abs(n[1] - p[1]) < .7) return i; } nodes.push([p[0], p[1], p[2]]); return nodes.length - 1; };
  const link = (a, b) => { if (a !== b) E.set(key(a, b), [a, b]); };
  for (const p of paths) for (let i = 1; i < p.length; i++) link(node(p[i - 1]), node(p[i]));
  for (let pass = 0, ch = true; ch && pass < 12; pass++) {
    ch = false;
    for (const [k, [a, b]] of [...E]) {
      const A = nodes[a], Bn = nodes[b], dx = Bn[0] - A[0], dz = Bn[2] - A[2], l2 = dx * dx + dz * dz, hit = []; if (l2 < .01) continue;
      const lx = Math.min(A[0], Bn[0]) - .8, hx = Math.max(A[0], Bn[0]) + .8, lz = Math.min(A[2], Bn[2]) - .8, hz = Math.max(A[2], Bn[2]) + .8;
      for (let n = 0; n < nodes.length; n++) { const P = nodes[n]; if (P[0] < lx || P[0] > hx || P[2] < lz || P[2] > hz || n === a || n === b) continue; const t = ((P[0] - A[0]) * dx + (P[2] - A[2]) * dz) / l2; if (t <= .001 || t >= .999) continue; const ex = A[0] + dx * t - P[0], ez = A[2] + dz * t - P[2], y = A[1] + (Bn[1] - A[1]) * t; if (ex * ex + ez * ez < .5 && Math.abs(y - P[1]) < .8) hit.push([t, n]); }
      if (hit.length) { E.delete(k); hit.sort((p, q) => p[0] - q[0]); let s = a; for (const [, n] of hit) { link(s, n); s = n; } link(s, b); ch = true; }
    }
    const es = [...E.values()], bb = new Float64Array(es.length * 4); es.forEach(([a, b], i) => { const A = nodes[a], C = nodes[b]; bb[i * 4] = Math.min(A[0], C[0]); bb[i * 4 + 1] = Math.max(A[0], C[0]); bb[i * 4 + 2] = Math.min(A[2], C[2]); bb[i * 4 + 3] = Math.max(A[2], C[2]); });
    outer: for (let i = 0; i < es.length; i++) for (let j = i + 1; j < es.length; j++) {
      if (bb[i * 4] > bb[j * 4 + 1] || bb[i * 4 + 1] < bb[j * 4] || bb[i * 4 + 2] > bb[j * 4 + 3] || bb[i * 4 + 3] < bb[j * 4 + 2]) continue;
      const [a, b] = es[i], [c, d] = es[j]; if (a === c || a === d || b === c || b === d) continue; const A = nodes[a], Bn = nodes[b], C = nodes[c], Dn = nodes[d], rx = Bn[0] - A[0], rz = Bn[2] - A[2], sx = Dn[0] - C[0], sz = Dn[2] - C[2], den = rx * sz - rz * sx; if (Math.abs(den) < 1e-6) continue;
      const t = ((C[0] - A[0]) * sz - (C[2] - A[2]) * sx) / den, u = ((C[0] - A[0]) * rz - (C[2] - A[2]) * rx) / den; if (t < 0 || t > 1 || u < 0 || u > 1) continue; const y = A[1] + (Bn[1] - A[1]) * t, y2 = C[1] + (Dn[1] - C[1]) * u; if (Math.abs(y - y2) > .8) continue;
      const n = node([A[0] + rx * t, y, A[2] + rz * t]); if (!nodes[n]) continue; ch = true;
    }
  }
  // subdivide long legs, then settle on the ground
  for (const [k, [a, b]] of [...E]) { const A = nodes[a], C = nodes[b], l = Math.hypot(C[0] - A[0], C[2] - A[2]), n = Math.ceil(l / 22); if (n < 2) continue; E.delete(k); let s = a; for (let i = 1; i < n; i++) { nodes.push([0, 1, 2].map(q => A[q] + (C[q] - A[q]) * i / n)); link(s, nodes.length - 1); s = nodes.length - 1; } link(s, b); }
  for (const n of nodes) { n[1] = floorY(n[0], n[2], n[1]); for (let i = 0; i < 3; i++) n[i] = Math.round(n[i] * 100) / 100; }
  return { nodes, edges: [...E.values()] };
}

const ZONES = [ // x0,z0,x1,z1,name,(minY,maxY)
  ...FUN_ZONES,
  [-12, -62, 12, 62, 'Boulevard Underpass', -9, -1], [4, -27, 78, -11, 'Service Tunnel', -9, -1], [78, -59, 119, -13, 'Car Park Basement', -9, -1], [64, 99, 122, 117, 'Storm Drain', -9, -.6], [-192, 85, 64, 125, 'Storm Channel', -9, -.4],
  [80, -58, 130, -14, 'Car Park Roof', 11, 40], [80, -58, 130, -14, 'Car Park Upper Decks', 3, 11], [76, -64, 134, -7, 'Ladder Street Car Park'], [-146, 242, -70, 262, 'Ferry Car Deck', 0, 40], [76, 207, 132, 239, 'Dry Dock', -9, 40], [203, -186, 262, -80, 'Rail Yard'], [203, -80, 262, 73, 'Stadium'], [203, 87, 262, 190, 'Demolition Zone'],
  [-192, 202, -146, 242, 'Boat Yard'], [-146, 202, -74, 242, 'Ferry Quay'], [-74, 202, -12, 242, 'Container Quay'], [-12, 202, 76, 242, 'Transit Sheds'], [132, 202, 262, 242, 'Lighthouse Plaza'], [189, -186, 203, 190, 'Eastway'], [-192, 189, 262, 203, 'Dock Road'], [-77, 76, -63, 134, 'Drawbridge', -.6, 40],
  [-187, -185, 150, -158, 'North Viaduct', 3, 40], [-187, -185, -158, 66, 'Riverside Viaduct', 3, 40], [80, -124, 130, -80, 'Depot Roof', 7, 40], [28, -115, 64, -80, 'Factory Roof', 4, 40],
  [-187, -158, -158, 66, 'Under the Viaduct'], [-187, -185, 150, -158, 'Under the Viaduct'], [-134, -134, -76, -76, 'Crane Yard'], [-64, -134, -12, -76, 'Printworks Quarter'], [12, -134, 64, -76, 'Stonecutters Row'], [76, -134, 134, -76, 'Bus Depot'],
  [-134, -64, -76, -7, 'Market Square'], [-64, -64, -12, -7, 'Bank Quarter'], [12, -64, 64, -7, 'Exchange Plaza'], [-134, 7, -76, 64, 'Tannery Old Town'], [-64, 7, -12, 64, 'Brewers Old Town'], [30, 31, 46, 40, 'Hill Tunnel', -1, 4], [12, 7, 64, 64, 'Hill Park'],
  [76, 7, 134, 52, 'Dockside Warehouse'], [76, 52, 134, 98, 'Container Yard'], [76, 98, 134, 134, 'Boiler Works'], [-192, 76, 66, 134, 'Canal Quays'], [146, -64, 172, -8, 'Filling Station'], [140, -192, 192, 192, 'Eastside Terraces'], [-146, 140, 192, 192, 'Southside Terraces'], [-192, 125, -140, 192, 'Boat Yard'], [-14, -150, 14, 150, 'Boulevard'],
];

// Pavement loops for pedestrians: round every block, over the zebra crossings, through squares, park, quays and stands.
function makeWalks(B, floorY, data) {
  const blocked = makeBlocker(B), out = [], rect = (x0, z0, x1, z1) => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]], keep = (P, y, x, z) => !blocked(x, floorY(x, z, y) + .1, z, .26, 1.6);
  const add = (loop, P, y = 0) => {
    const pts = []; for (let i = 0; i < P.length - (loop ? 0 : 1); i++) { const a = P[i], b = P[(i + 1) % P.length], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 4)); for (let k = 0; k < n; k++) pts.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]); } if (!loop) pts.push(P[P.length - 1]);
    const legs = pts.length - (loop ? 0 : 1), ok = []; for (let i = 0; i < legs; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; let g = true; for (let k = 0; k <= 9 && g; k++) g = keep(P, y, a[0] + (b[0] - a[0]) * k / 9, a[1] + (b[1] - a[1]) * k / 9); ok.push(g); }
    const fin = l => l.map(([x, z]) => [+x.toFixed(2), +floorY(x, z, y).toFixed(2), +z.toFixed(2)]); if (ok.every(Boolean)) { out.push({ loop, pts: fin(pts) }); return; }
    // blocked somewhere: keep the longest clear stretch as a there-and-back walk
    const n = ok.length; let best = [0, 0]; for (let s = 0; s < n; s++) { let l = 0; while (l < n && ok[loop ? (s + l) % n : s + l]) l++; if (l > best[1]) best = [s, l]; } if (best[1] >= 5) out.push({ loop: false, pts: fin(Array.from({ length: best[1] + 1 }, (_, k) => pts[(best[0] + k) % pts.length])) });
  };
  for (const [x0, z0, x1, z1] of data.pads) if (x1 - x0 > 14 && z1 - z0 > 6) add(true, rect(x0 + .55, z0 + .55, x1 - .55, z1 - .55));
  for (const x of [-140, -70, 70, 140]) for (const z of [-140, -70, 0, 70, 140]) { const h = 8.2, v = z === 0 ? 8.6 : 8.2; add(true, rect(x - h, z - v, x + h, z + v)); }
  for (const z of [-70, 0, 70]) add(true, rect(-14.1, z - 8.2, 14.1, z + 8.2));
  add(true, [[-116, -31], [-108, -40], [-96, -41], [-89, -34], [-91, -16], [-100, -11.6], [-112, -13]]); add(true, [[14, -33], [32, -33], [34, -10], [31, -8.6], [15.5, -8.6]]); add(true, [[35, -32], [47, -31], [47, -14], [36, -9]]); add(true, [[-104, 21], [-99, 24], [-99, 38], [-110, 39], [-110, 21]]);
  add(true, rect(219.5, -167, 225.5, -125), 1); add(true, rect(235.5, -167, 241.5, -125), 1); add(true, rect(204.6, -71, 260, -62)); add(true, rect(205, 57.5, 260, 70)); add(true, [[222, -44], [244, -44], [244, 40], [222, 40]]);
  add(true, rect(-184, 207.4, -154, 236)); add(true, rect(-126, 206.3, -92.6, 221)); add(true, rect(146.5, 223.6, 190, 227)); add(true, rect(202, 223, 219.6, 232)); add(true, rect(222.6, 208.4, 251.4, 228.4)); add(true, rect(10, 207, 14.6, 237)); add(true, rect(-133, 245, -120, 258), 1); add(true, rect(134, 207.4, 137.6, 236)); add(true, rect(171, -70, 187, -61));
  add(false, [[190.6, -174], [190.6, -80]]); add(false, [[-168, 201.2], [-14, 201.2]]); return out;
}

function drawMinimap(data, graph) {
  const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d'), k = 512 / (2 * HALF), X = v => (v + HALF) * k;
  const r = (x0, z0, x1, z1, col) => { g.fillStyle = col; g.fillRect(X(x0), X(z0), (x1 - x0) * k, (z1 - z0) * k); };
  r(-HALF, -HALF, HALF, HALF, '#2c333b'); r(-HALF, -HALF, HALF, -190, '#1c2228'); r(-HALF, -HALF, -186, HALF, '#24425a'); r(-186, 240, HALF, HALF, '#24425a'); r(202, -184, 262, -82, '#46443f'); r(207, -59, 259, 55, '#5a5f5a'); r(221, -45, 245, 41, '#4f6146'); r(203, 87, 262, 189, '#5a5142'); r(-186, 202, 262, 240, '#454a4e'); r(76, 208, 132, 238, '#3a4148'); r(-146, 243, -78, 261, '#8b949c');
  for (const p of data.pads) r(...p, '#3d464f'); r(12, 7, 64, 64, '#4a5b42'); r(-134, -134, -76, -76, '#5a5142'); r(76, 7, 134, 134, '#454a4e'); r(-186, 85.5, 64, 124.5, '#4d5358'); r(-186, 102.4, 64, 107.6, '#3b6a86');
  g.strokeStyle = '#8b949c'; g.lineCap = 'round'; const line = (sel, col, w) => { g.strokeStyle = col; g.lineWidth = w; g.beginPath(); for (const [a, b] of graph.edges) { const A = graph.nodes[a], B = graph.nodes[b]; if (!sel(A, B)) continue; g.moveTo(X(A[0]), X(A[2])); g.lineTo(X(B[0]), X(B[2])); } g.stroke(); };
  line((a, b) => a[1] < .5 && b[1] < .5 && a[1] > -1 && b[1] > -1, '#6a747d', 5);
  for (const v of [-140, -70, 70, 140]) { r(v - 6, -140, v + 6, 140, '#7a848d'); } for (const v of [-140, -70, 0, 140]) r(-140, v - 6, 140, v + 6, '#7a848d'); r(-180, 64, 76, 76, '#7a848d'); r(-12, -140, 12, 202, '#7a848d'); r(190, -184, 202, 202, '#7a848d'); r(-186, 190, 262, 202, '#7a848d'); for (const x of [-140, 140]) r(x - 6, 140, x + 6, 196, '#7a848d'); for (const z of [-65, 80, 140]) r(140, z - 6, z === 140 ? 196 : 262, z + 6, '#7a848d');
  for (const [x0, z0, x1, z1, h] of data.plan) { const s = clamp(150 + h * 1.6, 150, 235) | 0; r(x0, z0, x1, z1, `rgb(${s * .80 | 0},${s * .78 | 0},${s * .74 | 0})`); g.strokeStyle = 'rgba(20,24,28,.55)'; g.lineWidth = 1; g.strokeRect(X(x0), X(z0), (x1 - x0) * k, (z1 - z0) * k); }
  { const [a, b, c, d] = BOWL.r; r(a, b, c, d, '#7f8a86'); r(a + 5, b + 4, c - 5, d - 4, '#59635f'); r(251, 210.4, 255, 215.8, '#b7a98e'); r(251, 221.4, 255, 228, '#b7a98e'); r(13.4, -148.5, 32, -142.8, '#b7a98e'); r(SAW.x - 3, 85.7, SAW.x + 3, 124.3, '#d9b04a'); r(-60, 246, -48, 258, '#9a8f7c'); r(10, 246, 34, 258, '#9a8f7c'); for (const x of [-45, -26, -7]) r(x, 247, x + 13, 257, '#77706a'); g.setLineDash([3, 2]); g.strokeStyle = '#e6dcc4'; g.lineWidth = 2; g.beginPath(); g.moveTo(X(RAIL.x0), X(RAIL.z)); g.lineTo(X(RAIL.x1), X(RAIL.z)); g.stroke(); g.setLineDash([]); }
  r(80, -58, 130, -14, '#a9a598'); line((a, b) => a[1] < -1 || b[1] < -1, 'rgba(120,190,230,.55)', 3); line((a, b) => a[1] > 1 || b[1] > 1, '#d9b04a', 4);
  return c;
}

export async function buildCity(ctx, { seed = 7, onProgress = () => {} } = {}) {
  const { scene, renderer, physics, RAPIER } = ctx, q = ctx.quality || 'med', low = q === 'low', lvl = low ? 0 : q === 'med' ? 1 : 2, R = rng(seed * 7919 + 1), t0 = performance.now(), T = {};
  onProgress(.02);
  const aniso = Math.min(renderer.capabilities.getMaxAnisotropy(), low ? 2 : q === 'med' ? 4 : 8);
  const tex = await makeTextures(q, seed, aniso, p => onProgress(.02 + p * .4)); T.tex = performance.now() - t0;
  const root = new THREE.Group(); root.name = 'city'; scene.add(root);
  const sunDir = new THREE.Vector3(-.86, .375, .36).normalize();

  // ---- geometry -------------------------------------------------------------------------------------
  const B = new Builder(lvl), D = new Builder(lvl); D.force = freeBuf();
  const data = { lamps: [], hides: [], floors: [], plan: [], canopy: [], glass: [], shelters: [], foliage: freeBuf(), far: freeBuf(), spawns: {}, paths: [] };
  const groves = new Map(); data.foliageAt = (x, z) => { const k = Math.floor((x + 192) / (lvl ? 155 : 230)) * 10 + Math.floor((z + 192) / (lvl ? 155 : 230)); let b = groves.get(k); if (!b) groves.set(k, b = freeBuf()); return b; };
  layout(B, D, R, data); data.isCut = (x, z) => data.inTun(x, z); onProgress(.55); await tick(); T.layout = performance.now() - t0;
  data.pads = B.cols.filter(c => c.pad).map(c => { const x = c.p.map(p => p[0]), z = c.p.map(p => p[2]); return [Math.min(...x), Math.min(...z), Math.max(...x), Math.max(...z)]; });
  const leafTops = []; for (const [x, y, z, r] of data.canopy) for (let i = 0; i < 9; i++) { const a = i * 2.4 + x, d = r * .85 * Math.sqrt(i / 9), s = r * .17, X = x + Math.cos(a) * d, Z = z + Math.sin(a) * d; leafTops.push([[X - s, y, Z + s], [X + s, y, Z + s], [X + s, y, Z - s], [X - s, y, Z - s]]); }
  const bake = bakeMap([...B.tops, ...leafTops], sunDir, data.lamps, 250, low ? 896 : 1152, [46, 26]); T.bake = performance.now() - t0; onProgress(.65); await tick();
  const colliders = []; B.colliders(RAPIER, physics, colliders); T.col = performance.now() - t0; onProgress(.75); await tick();
  const floorY = floorIndex(B, data);

  const U = { uSun: { value: sunDir }, uFogWarm: { value: new THREE.Color(1.05, .60, .32) }, uFocus: { value: new THREE.Vector4(0, 0, 70, 0) } };
  const mat = makeMaterial(tex, bake, U, q), decal = makeMaterial(tex, bake, U, q, { decal: true }), leaf = makeMaterial(tex, bake, U, q, { foliage: true });
  for (const m of B.meshes(mat, q === 'high')) root.add(m);
  const dm = new THREE.Mesh(D.force.geometry(), decal); dm.receiveShadow = true; dm.renderOrder = 1; root.add(dm);
  const leaves = [...groves.values()].map(b => { const m = new THREE.Mesh(b.geometry(), leaf); m.receiveShadow = m.castShadow = true; root.add(m); return m; });
  root.add(new THREE.Mesh(data.far.geometry(), mat));
  let proxyMesh = null;
  { // shadow casters: coarse building shapes on phones/laptops, tree canopies everywhere
    const sm = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }), dep = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide }); // leaves cut dappled shadows
    dep.onBeforeCompile = s => { s.uniforms.uN = { value: tex.N }; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vLf;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLf = uv;'); s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vLf; uniform sampler2D uN;').replace('#include <alphatest_fragment>', 'if (texture2D(uN, vLf).b < .5 || fract(sin(dot(floor(gl_FragCoord.xy), vec2(12.99, 78.23))) * 43758.5) < .55) discard;'); };
    for (const m of leaves) m.customDepthMaterial = dep;
    if (q !== 'high') { const m = proxyMesh = new THREE.Mesh(B.proxy(), sm); m.castShadow = true; m.renderOrder = -5; m.onBeforeShadow = () => m.geometry.setDrawRange(0, Infinity); m.onBeforeRender = () => m.geometry.setDrawRange(0, 0); root.add(m); }
  }
  // glass noise barrier
  { const p = [], n = []; for (const [x0, z0, x1, z1, a, b] of data.glass) { const nx = z1 - z0, nz = -(x1 - x0), l = Math.hypot(nx, nz); for (const v of [[x0, a, z0], [x1, a, z1], [x1, b, z1], [x0, a, z0], [x1, b, z1], [x0, b, z0]]) { p.push(...v); n.push(nx / l, 0, nz / l); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0x9fb4b8, roughness: .08, metalness: 0, transparent: true, opacity: .16, side: THREE.DoubleSide, depthWrite: false })); m.renderOrder = 3; root.add(m); }
  // water: the river to the west and the trickle down the storm channel
  const uTime = { value: 0 };
  { const p = [], u = [], quad = (x0, z0, x1, z1, y, e) => { for (const [x, z, v] of [[x0, z1, e], [x1, z1, e], [x1, z0, e], [x0, z1, e], [x1, z0, e], [x0, z0, e]]) { p.push(x, y, z); u.push(e ? (z === z0 ? -1 : 1) : 0, e); } };
    quad(-192, 102, 64, 108, WATER_Y, 1); quad(-900, -760, -187, 760, RIVER_Y, 0); quad(-187, 240, 700, 760, RIVER_Y, 0); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2)); g.setAttribute('normal', new THREE.Float32BufferAttribute(p.map((_, i) => i % 3 === 1 ? 1 : 0), 3));
    const m = new THREE.MeshStandardMaterial({ color: 0x24333a, roughness: .06, metalness: 0, transparent: true });
    m.onBeforeCompile = s => { Object.assign(s.uniforms, U, { uT: uTime, uN: { value: tex.N } });
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP; varying vec2 vQ;').replace('#include <fog_vertex>', '#include <fog_vertex>\nvWP = position; vQ = uv;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP; varying vec2 vQ; uniform float uT; uniform sampler2D uN; uniform vec3 uSun; uniform vec3 uFogWarm;')
        .replace('#include <map_fragment>', 'float w1 = texture2D(uN, vWP.xz * .035 + vec2(uT * .012, uT * .004)).g, w2 = texture2D(uN, vWP.zx * .11 - vec2(uT * .02, uT * .031)).g; if (vQ.y > .5) diffuseColor.a = smoothstep(1., .72, abs(vQ.x) + (w2 - .5) * .5) * .9;')
        .replace('#include <normal_fragment_maps>', '{ float amp = vQ.y > .5 ? .10 : .22; vec2 d = vec2(w1 - .5, w2 - .5) * amp; normal = normalize((viewMatrix * vec4(normalize(vec3(d.x, 1., d.y)), 0.)).xyz); }')
        .replace('#include <fog_fragment>', '#ifdef USE_FOG\nfloat sa = pow(max(dot(normalize(vWP - cameraPosition), uSun), 0.), 5.); float ff = 1. - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth); gl_FragColor.rgb = mix(gl_FragColor.rgb, mix(fogColor, uFogWarm, sa), ff);\n#endif'); };
    const w = new THREE.Mesh(g, m); w.renderOrder = 2; root.add(w); }
  T.mesh = performance.now() - t0; onProgress(.85); await tick();

  // ---- sky and light ----------------------------------------------------------------------------------
  const skyScene = new THREE.Scene(), dome = makeSky(sunDir); skyScene.add(dome);
  const tm0 = renderer.toneMapping, rt0 = renderer.getRenderTarget(); renderer.toneMapping = THREE.NoToneMapping;
  const cube = new THREE.WebGLCubeRenderTarget(low ? 384 : q === 'med' ? 640 : 1024, { type: THREE.HalfFloatType, generateMipmaps: false }), cc = new THREE.CubeCamera(.1, 50, cube); cc.update(renderer, skyScene);
  dome.material.uniforms.disc.value = .12; const pm = new THREE.PMREMGenerator(renderer), env = pm.fromScene(skyScene, .01, .1, 50); pm.dispose(); renderer.toneMapping = tm0; renderer.setRenderTarget(rt0);
  dome.geometry.dispose(); dome.material.dispose();
  const old = { bg: scene.background, env: scene.environment, fog: scene.fog };
  scene.background = cube.texture; scene.environment = env.texture; scene.environmentIntensity = 1.05; scene.fog = new THREE.FogExp2(0x9a8f8d, .0030);
  const sun = new THREE.DirectionalLight(0xffc08a, 5.0), SR = low ? 46 : q === 'med' ? 60 : 78, SM = low ? 1024 : q === 'med' ? 1536 : 2048;
  sun.castShadow = true; sun.shadow.mapSize.set(SM, SM); Object.assign(sun.shadow.camera, { left: -SR, right: SR, top: SR, bottom: -SR, near: 5, far: 420 }); sun.shadow.camera.updateProjectionMatrix(); sun.shadow.bias = -.0004; sun.shadow.normalBias = low ? .09 : .06; sun.shadow.radius = 2.2; root.add(sun, sun.target);
  U.uFocus.value.z = SR;

  // ---- navigation, spawns ------------------------------------------------------------------------------
  const graph = buildGraph(data.paths, floorY), fix = s => ({ ...s, pos: [s.pos[0], floorY(s.pos[0], s.pos[2], s.pos[1]), s.pos[2]] });
  const spawns = { seekers: data.spawns.seekers.map(fix), hiders: data.spawns.hiders.map(fix), menu: fix(data.spawns.menu) }, hideSpots = data.hides.map(fix);
  onProgress(.92); await tick(); T.graph = performance.now() - t0;
  const props = new Props({ ctx, root, B, mat, L, R: rng(seed * 104729 + 3), floorY, count: low ? 157 : q === 'med' ? 237 : 337, avoid: [...spawns.seekers, ...spawns.hiders, spawns.menu, ...hideSpots], graph, lvl, data });
  T.props = performance.now() - t0;
  const hazards = new Hazards({ ctx, root, mat, L, lvl }), bridge = bridgeEdges(graph), walks = makeWalks(B, floorY, data), fun = new Fun({ ctx, root, mat, lvl, data, U, graph }), breaks = new Breaks({ ctx, root, mat, B, data, floorY, lvl, proxy: proxyMesh });

  const lx = new THREE.Vector3(), ly = new THREE.Vector3(), v = new THREE.Vector3(); lx.crossVectors(new THREE.Vector3(0, 1, 0), sunDir).normalize(); ly.crossVectors(sunDir, lx).normalize();
  hazards.list.push(...fun.hazards); hazards.carriers.push(...fun.carriers);
  const city = {
    half: HALF, spawns, hideSpots, graph, minimap: drawMinimap(data, graph), sunDir, sun, killY: -9.5, floorY, props, id: 'city',
    hazards: hazards.list, carriers: hazards.carriers, walks, fun, edgeOpen: (i, c) => bridge.open(i, c) && fun.open(i, c), nextOpen: (i, c) => Math.max(bridge.next(i, c), fun.next(i, c)), bridgeEdges: bridge.set,
    preStep(H, clock) { hazards.preStep(H, clock); fun.preStep(H, clock); breaks.preStep(H); },
    breaks, testSmash: (p, v, h, y) => breaks.testSmash(p, v, h, y), breakBay: (id, o) => breaks.breakBay(id, o), setBroken: ids => breaks.setBroken(ids), resetBreaks: () => breaks.reset(), onBreak: fn => breaks.onBreak(fn),
    areaName(x, z, y = 0) { for (const a of ZONES) if (x >= a[0] && x <= a[2] && z >= a[1] && z <= a[3] && y >= (a[5] ?? -1.2) && y < (a[6] ?? 99)) return a[4]; return x < -76 ? 'West Ring' : x > 76 ? 'East Ring' : z < 0 ? 'North Ring' : 'South Ring'; },
    // 0 = open sky, 1 = deep inside a tunnel or building
    indoor(x, y, z) { return y < -.6 && data.inTun(x, z) ? 1 - data.tunEnv.at(x, y, z, 0, 1, 0)[0] : 0; },
    outOfBounds: (x, y, z) => y < -9.5 || x < -210 || x > 298 || z < -212 || z > 300 || (y < -1.6 && (x < -188 || z > 240.6)),
    postStep(H) { props.postStep(H); breaks.postStep(H); }, sync(a) { props.sync(a); hazards.sync(a); fun.sync(a); breaks.sync(a); },
    update(dt, f) {
      uTime.value += dt; props.update(dt, f); fun.cull(f); breaks.update(dt); const ts = 2 * SR / SM, a = Math.round(f.dot(lx) / ts) * ts, b = Math.round(f.dot(ly) / ts) * ts, c = f.dot(sunDir);
      v.copy(lx).multiplyScalar(a).addScaledVector(ly, b).addScaledVector(sunDir, c); sun.target.position.copy(v); sun.position.copy(v).addScaledVector(sunDir, 230); U.uFocus.value.set(f.x, f.z, SR, f.y); sun.target.updateMatrixWorld();
    },
    resetProps() { props.reset(); },
    dispose() { breaks.dispose(); props.dispose(); hazards.dispose(); fun.dispose(); for (const c of colliders) physics.removeCollider(c, false); scene.remove(root); root.traverse(o => { o.geometry?.dispose(); o.material?.dispose?.(); o.customDepthMaterial?.dispose(); if (o.isInstancedMesh) o.dispose(); }); root.clear(); colliders.length = 0; tex.A.dispose(); tex.B?.dispose(); tex.N.dispose(); bake.tex.dispose(); env.dispose(); cube.dispose(); sun.shadow.map?.dispose(); sun.dispose(); scene.background = old.bg; scene.environment = old.env; scene.fog = old.fog; },
    stats: { timings: T, colliders: colliders.length, canopy: data.canopy },
  };
  city.update(0, new THREE.Vector3(...spawns.menu.pos)); T.total = performance.now() - t0; onProgress(1); return city;
}
