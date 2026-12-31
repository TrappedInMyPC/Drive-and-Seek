// Bot drivers: A* on the city graph, look-ahead steering with corner speeds,
// hiders that park, hold their nerve and run, seekers that only know what they have seen or heard.
import { H, GROUPS, clamp, rng } from './config.js?v=myau8ht3';

/* ------------------------------------------------------------------ navigation */

const navCache = new WeakMap();

/** Flat, typed copy of the graph with A* scratch buffers; built once per graph. */
export function getNav(graph) {
  let nav = navCache.get(graph);
  if (nav) return nav;
  const n = graph.nodes.length;
  const m = graph.edges.length;
  const X = new Float32Array(n), Y = new Float32Array(n), Z = new Float32Array(n);
  graph.nodes.forEach((p, i) => { X[i] = p[0]; Y[i] = p[1]; Z[i] = p[2]; });
  const A = new Int32Array(m), B = new Int32Array(m), len = new Float32Array(m);
  const start = new Int32Array(n + 1);
  graph.edges.forEach(([a, b], e) => {
    A[e] = a; B[e] = b;
    len[e] = Math.hypot(X[a] - X[b], Y[a] - Y[b], Z[a] - Z[b]);
    start[a + 1]++; start[b + 1]++;
  });
  for (let i = 0; i < n; i++) start[i + 1] += start[i];
  const fill = start.slice(0, n);
  const to = new Int32Array(m * 2), via = new Int32Array(m * 2);
  for (let e = 0; e < m; e++) {
    to[fill[A[e]]] = B[e]; via[fill[A[e]]++] = e;
    to[fill[B[e]]] = A[e]; via[fill[B[e]]++] = e;
  }
  nav = {
    graph, n, m, X, Y, Z, A, B, len, start, to, via,
    cost: new Float32Array(n), from: new Int32Array(n), stamp: new Int32Array(n), closed: new Int32Array(n), run: 0,
    heapN: new Int32Array(m * 2 + 8), heapF: new Float32Array(m * 2 + 8), heapSize: 0,
    width: new Float32Array(m),        // clear width per edge, measured the first time a bot plans over it
    // filled in by surveyGraph: sideways offset that clears an obstacle on the centre line, extra cost, blocked nodes
    shift: new Float32Array(m), toll: new Float32Array(m), badNode: new Uint8Array(n), badSpot: null, surveyed: false,
    gated: null, jump: new Uint8Array(m), drop: new Uint8Array(m),      // edges that close at times (drawbridge); edges that cross thin air
    // blackboard shared by the bots in this browser
    one: null, ahead: null, row: null, S: null, U: null,      // highway: direction each edge may be driven (+1 A to B, -1 B to A), slip roads, nodes on the main road, road coordinates
    clock: 0, claims: new Map(), chasers: new Map(), checked: null,
  };
  navCache.set(graph, nav);
  return nav;
}

const NO_KINEMATIC = 2;           // rapier query flag: buses, bridge leaves and other moving things do not count
const OFFSETS = [0, 1.5, -1.5, 2.4, -2.4, 3.4, -3.4, 4.4, -4.4];
/** Once per city: sweep a car-sized ball along every edge. Steer round pillars that stand on the line, avoid what is shut. */
function surveyGraph(nav, physics, RAPIER, map) {
  const spots = map.hideSpots || [];
  nav.surveyed = true;
  const ball = new RAPIER.Ball(0.95), rot = { x: 0, y: 0, z: 0, w: 1 };
  const { X, Y, Z, A, B } = nav;
  const o = { x: 0, y: 0, z: 0 }, d = { x: 0, y: 0, z: 0 };
  for (let e = 0; e < nav.m; e++) {
    const a = A[e], b = B[e], l = nav.len[e];
    if (l < 0.3) continue;
    d.x = (X[b] - X[a]) / l; d.y = (Y[b] - Y[a]) / l; d.z = (Z[b] - Z[a]) / l;
    const h = Math.hypot(d.x, d.z) || 1, nx = -d.z / h, nz = d.x / h;
    let ok = false;
    for (const s of OFFSETS) {
      o.x = X[a] + nx * s; o.y = Y[a] + 1.4; o.z = Z[a] + nz * s;
      if (physics.castShape(o, rot, d, ball, 0, l, true, NO_KINEMATIC, GROUPS.rayWorld)) continue;
      nav.shift[e] = s; ok = true; break;
    }
    if (!ok) nav.toll[e] = 900;
  }
  for (let i = 0; i < nav.n; i++) {
    o.x = X[i]; o.y = Y[i] + 1.4; o.z = Z[i];
    if (physics.intersectionWithShape(o, rot, ball, NO_KINEMATIC, GROUPS.rayWorld)) nav.badNode[i] = 1;
  }
  // a leg that leaves the ground for a while is a jump (speedway)
  if (map.id === 'speedway') {
    const ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
    for (let e = 0; e < nav.m; e++) {
      const a = A[e], b = B[e];
      for (const k of [0.3, 0.5, 0.7]) {
        ray.origin.x = X[a] + (X[b] - X[a]) * k; ray.origin.y = Y[a] + (Y[b] - Y[a]) * k + 1; ray.origin.z = Z[a] + (Z[b] - Z[a]) * k;
        if (!physics.castRay(ray, 3.2, true, NO_KINEMATIC, GROUPS.rayWorld)) nav.jump[e] = 1;
      }
    }
  }
  // anywhere else an edge over open water or a gap is no road at all
  else {
    const ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
    for (let e = 0; e < nav.m; e++) {
      const a = A[e], b = B[e], n = Math.max(2, Math.ceil(nav.len[e] / 5));
      if (map.edgeOpen && !map.edgeOpen(e, 0) || nav.toll[e]) continue;
      for (let k = 0; k <= n; k++) {
        const t = k / n, x = X[a] + (X[b] - X[a]) * t, y = Y[a] + (Y[b] - Y[a]) * t, z = Z[a] + (Z[b] - Z[a]) * t;
        ray.origin.x = x; ray.origin.y = y + 1; ray.origin.z = z;
        if (map.outOfBounds?.(x, y + 0.5, z) || !physics.castRay(ray, 3.6, true, undefined, GROUPS.rayWorld)) { nav.toll[e] = 900; break; }
      }
    }
  }
  // bare piers that lead nowhere: under 5 m to the edge on both sides and no railing. No place to turn a car round.
  if (map.id !== 'speedway') {
    const side = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }), dn = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
    const slim = new Uint8Array(nav.m);
    for (let e = 0; e < nav.m; e++) {
      const a = A[e], b = B[e], l = nav.len[e];
      if (l < 0.3 || nav.toll[e]) continue;
      const x = (X[a] + X[b]) / 2, y = (Y[a] + Y[b]) / 2, z = (Z[a] + Z[b]) / 2, nx = -(Z[b] - Z[a]) / l, nz = (X[b] - X[a]) / l;
      slim[e] = [5, -5].every((s) => {
        side.origin.x = x; side.origin.y = y + 0.6; side.origin.z = z; side.dir.x = nx * Math.sign(s); side.dir.z = nz * Math.sign(s);
        if (physics.castRay(side, 5, true, undefined, GROUPS.rayWorld)) return false;
        dn.origin.x = x + nx * s; dn.origin.y = y + 0.6; dn.origin.z = z + nz * s;
        return !physics.castRay(dn, 3, true, undefined, GROUPS.rayWorld);
      }) ? 1 : 0;
    }
    const ways = new Uint16Array(nav.n);
    for (let e = 0; e < nav.m; e++) if (!nav.toll[e]) { ways[A[e]]++; ways[B[e]]++; }
    for (let more = true; more;) {
      more = false;
      for (let e = 0; e < nav.m; e++) if (slim[e] && !nav.toll[e] && (ways[A[e]] < 2 || ways[B[e]] < 2)) { nav.toll[e] = 900; ways[A[e]]--; ways[B[e]]--; more = true; }
    }
  }
  if (map.lap) surveyLap(nav, map);
  if (typeof map.edgeOpen === 'function') {
    const g = new Uint8Array(nav.m);
    let any = false;
    for (let e = 0; e < nav.m; e++) for (let t = 0; t < 130; t += 2.5) if (!map.edgeOpen(e, t)) { g[e] = 1; any = true; break; }
    if (any) nav.gated = g;
  }
  // hide spots nobody can drive to are left out: something solid on them, or the way in is shut
  const down = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
  nav.badSpot = Uint8Array.from(spots, ({ pos }) => {
    o.x = pos[0]; o.y = pos[1] + 1.3; o.z = pos[2];
    const g = nearestEdge(nav, pos[0], pos[1], pos[2], null, gEdge);
    if (nav.toll[g.e] || physics.intersectionWithShape(o, rot, ball, undefined, GROUPS.rayWorld)) return 9;
    // the last bit off the road network has to be solid ground with nothing in the way
    const dx = pos[0] - g.x, dy = pos[1] - g.y, dz = pos[2] - g.z, l = Math.hypot(dx, dz);
    if (l < 2 || map.id === 'speedway') return 0;
    if (l > 30) return 9;
    d.x = dx / l; d.y = dy / l; d.z = dz / l; o.x = g.x; o.y = g.y + 1.4; o.z = g.z;
    if (physics.castShape(o, rot, d, ball, 0, l, true, NO_KINEMATIC, GROUPS.rayWorld)) return 9;
    for (let k = 1; k < l; k += 1.5) {
      down.origin.x = g.x + d.x * k; down.origin.y = g.y + d.y * k + 1; down.origin.z = g.z + d.z * k;
      const h = physics.castRay(down, 2.6, true, undefined, GROUPS.rayWorld);
      if (!h || map.outOfBounds?.(down.origin.x, down.origin.y + 0.2 - h.timeOfImpact, down.origin.z)) return 9;
    }
    return 0;
  });
}

/** Highway: which nodes lie on the main road, and which way every edge runs. */
function surveyLap(nav, map) {
  const { LEN, locate } = map.lap, { A, B, X, Z, n, m, len } = nav, wrapD = (d) => ((d % LEN) + LEN * 1.5) % LEN - LEN / 2;
  nav.S = new Float32Array(n); nav.U = new Float32Array(n); nav.row = new Uint8Array(n); nav.one = new Int8Array(m); nav.ahead = new Int8Array(m);
  for (let i = 0; i < n; i++) { const o = locate(X[i], Z[i]); nav.S[i] = o.s; nav.U[i] = o.u; }
  for (const e of map.oneWay || []) nav.row[A[e]] = nav.row[B[e]] = 1;
  for (let e = 0; e < m; e++) {
    const d = wrapD(nav.S[B[e]] - nav.S[A[e]]);
    if (map.oneWay?.has(e)) nav.one[e] = 1;
    else if (nav.row[A[e]] || nav.row[B[e]]) nav.ahead[e] = Math.abs(d) < 12 ? 0 : d > 0 ? 1 : -1;        // on and off the road with the traffic, if at all possible
    else if (Math.abs(d) > len[e] * 0.8 && Math.abs(nav.U[A[e]]) < 34 && Math.abs(nav.U[B[e]]) < 34) nav.ahead[e] = d >= 0 ? 1 : -1;
  }
}
/** Nearest node of the main road from a place off it: the way out (back false) or the way in (back true). -1 if there is none. */
function roadNode(nav, x, y, z, back) {
  const g = nearestEdge(nav, x, y, z, null, gEdge);
  if (g.e < 0 || !nav.one) return -1;
  const { A, B, X, Y, Z, one, ahead, len, toll, start, to, via, cost, stamp, closed } = nav, run = ++nav.run;
  nav.heapSize = 0;
  const seed = (i) => { const c = Math.hypot(X[i] - g.x, Y[i] - g.y, Z[i] - g.z); if (stamp[i] === run && cost[i] <= c) return; stamp[i] = run; cost[i] = c; heapPush(nav, i, c); };
  const dir = one[g.e] * (back ? -1 : 1);
  if (dir <= 0) seed(A[g.e]);
  if (dir >= 0) seed(B[g.e]);
  while (nav.heapSize > 0) {
    const i = heapPop(nav);
    if (closed[i] === run) continue;
    closed[i] = run;
    if (nav.row[i]) return i;
    for (let k = start[i]; k < start[i + 1]; k++) {
      const j = to[k], e = via[k], sgn = (A[e] === i ? 1 : -1) * (back ? -1 : 1);
      if (closed[j] === run || (one[e] && one[e] !== sgn)) continue;
      const c = cost[i] + len[e] * (ahead[e] && ahead[e] !== sgn ? 9 : 1) + (ahead[e] && ahead[e] !== sgn ? 50 : 0) + toll[e];
      if (stamp[j] === run && cost[j] <= c) continue;
      stamp[j] = run; cost[j] = c; heapPush(nav, j, c);
    }
  }
  return -1;
}

function heapPush(nav, node, f) {
  const { heapN, heapF } = nav;
  let i = nav.heapSize++;
  while (i > 0) {
    const p = (i - 1) >> 1;
    if (heapF[p] <= f) break;
    heapN[i] = heapN[p]; heapF[i] = heapF[p]; i = p;
  }
  heapN[i] = node; heapF[i] = f;
}
function heapPop(nav) {
  const { heapN, heapF } = nav;
  const top = heapN[0];
  const size = --nav.heapSize;
  const node = heapN[size], f = heapF[size];
  let i = 0;
  for (;;) {
    let c = i * 2 + 1;
    if (c >= size) break;
    if (c + 1 < size && heapF[c + 1] < heapF[c]) c++;
    if (heapF[c] >= f) break;
    heapN[i] = heapN[c]; heapF[i] = heapF[c]; i = c;
  }
  heapN[i] = node; heapF[i] = f;
  return top;
}

const near = { e: -1, d: 0, x: 0, y: 0, z: 0 };
/** Closest point on any edge. Height counts triple so a bridge is never mistaken for the tunnel below it. */
function nearestEdge(nav, x, y, z, accept, out = near) {
  const { X, Y, Z, A, B } = nav;
  let ex0 = -1, ex1 = -1;
  for (let attempt = 0; attempt < 3; attempt++) {
    let best = Infinity, be = -1, bt = 0;
    for (let e = 0; e < nav.m; e++) {
      if (e === ex0 || e === ex1) continue;
      const a = A[e], b = B[e];
      const ux = X[b] - X[a], uy = Y[b] - Y[a], uz = Z[b] - Z[a];
      const l2 = ux * ux + uz * uz + uy * uy || 1;
      let t = ((x - X[a]) * ux + (y - Y[a]) * uy + (z - Z[a]) * uz) / l2;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const dx = X[a] + ux * t - x, dy = Y[a] + uy * t - y, dz = Z[a] + uz * t - z;
      let d = dx * dx + dy * dy * 9 + dz * dz;
      if (d >= best) continue;
      const step = Math.abs(dy) - 0.6 - 0.35 * Math.sqrt(dx * dx + dz * dz);     // up a ledge: not drivable from here
      if (step > 0) d += step * step * 200;
      if (d < best) { best = d; be = e; bt = t; }
    }
    if (be < 0) break;
    const a = A[be], b = B[be];
    const px = X[a] + (X[b] - X[a]) * bt, py = Y[a] + (Y[b] - Y[a]) * bt, pz = Z[a] + (Z[b] - Z[a]) * bt;
    if (attempt === 0 || accept(px, py, pz)) {
      out.e = be; out.d = Math.sqrt(best); out.x = px; out.y = py; out.z = pz;
    }
    if (!accept || out.d < 5 || (attempt === 0 ? accept(px, py, pz) : out.e === be)) break;
    if (attempt === 0) ex0 = be; else ex1 = be;
  }
  return out;
}

const sEdge = { e: -1, d: 0, x: 0, y: 0, z: 0 };
const gEdge = { e: -1, d: 0, x: 0, y: 0, z: 0 };

/**
 * A* over graph {nodes, edges}. from / to are [x,y,z] anywhere near the graph.
 * opts: heading [x,z] (prefer not to turn round), threats [{x,z}] (keep away), blocked Map(edge -> cost),
 *       accept(x,y,z) (start point is reachable in a straight line)
 * Returns an array of [x,y,z] starting on the graph next to `from` and ending at `to`, or null.
 * The array also carries `.edges` (edge index per leg, -1 for the last stub).
 */
export function findPath(graph, from, to, opts) {
  const nav = getNav(graph);
  if (!nav.m) return null;
  const { X, Y, Z, A, B, len, toll, shift, start, to: adj, via, cost, from: came, stamp, closed } = nav;
  const s = nearestEdge(nav, from[0], from[1], from[2], opts?.accept, sEdge);
  const g = nearestEdge(nav, to[0], to[1], to[2], null, gEdge);
  if (s.e < 0 || g.e < 0) return null;
  const gate = opts?.gate, gated = gate && nav.gated;
  const blocked = opts?.blocked, threats = opts?.threats, heading = opts?.heading;
  const one = nav.one, ahead = nav.ahead;
  const run = ++nav.run;
  nav.heapSize = 0;
  const hx = g.x, hy = g.y, hz = g.z;
  const h = (i) => Math.hypot(X[i] - hx, Y[i] - hy, Z[i] - hz);
  const seed = (i) => {
    const dx = X[i] - s.x, dz = Z[i] - s.z;
    let c = Math.hypot(dx, Y[i] - s.y, dz);
    if (heading && c > 1 && (dx * heading[0] + dz * heading[1]) / c < -0.2) c += 18;
    if (threats) c += threatCost(threats, X[i], Z[i]);
    if (stamp[i] === run && cost[i] <= c) return;
    stamp[i] = run; cost[i] = c; came[i] = -1;
    heapPush(nav, i, c + h(i));
  };
  let goalCost = Infinity, goalNode = -1;
  const along = one && one[s.e] ? ((g.x - s.x) * (X[B[s.e]] - X[A[s.e]]) + (g.z - s.z) * (Z[B[s.e]] - Z[A[s.e]])) * one[s.e] : 1;
  const direct = s.e === g.e && along >= 0;
  if (direct && !threats) {
    goalCost = Math.hypot(s.x - g.x, s.y - g.y, s.z - g.z);
    if (heading && goalCost > 1 && ((g.x - s.x) * heading[0] + (g.z - s.z) * heading[1]) / goalCost < -0.2) goalCost += 18;
  }
  if (!(one && one[s.e] > 0)) seed(A[s.e]);
  if (!(one && one[s.e] < 0)) seed(B[s.e]);
  const ga = A[g.e], gb = B[g.e];
  while (nav.heapSize > 0) {
    if (nav.heapF[0] >= goalCost) break;
    const i = heapPop(nav);
    if (closed[i] === run) continue;
    closed[i] = run;
    if ((i === ga && !(one && one[g.e] < 0)) || (i === gb && !(one && one[g.e] > 0))) {
      const c = cost[i] + h(i);
      if (c < goalCost) { goalCost = c; goalNode = i; }
    }
    for (let k = start[i]; k < start[i + 1]; k++) {
      const j = adj[k], e = via[k];
      if (closed[j] === run) continue;
      if (one && one[e] && (one[e] > 0) !== (A[e] === i)) continue;
      let c = cost[i] + len[e] + toll[e];
      if (ahead && ahead[e] && (ahead[e] > 0) !== (A[e] === i)) c += len[e] * 8 + 50;     // up a slip road the wrong way: only if there is nothing else
      if (e === s.e && came[i] === -1) c += 25;                 // out and straight back is a U-turn
      if (gated && gated[e]) c += gate(e, cost[i]);
      if (blocked) c += blocked.get(e) || 0;
      if (threats) c += threatCost(threats, X[j], Z[j]);
      if (stamp[j] === run && cost[j] <= c) continue;
      stamp[j] = run; cost[j] = c; came[j] = i;
      heapPush(nav, j, c + h(j));
    }
  }
  if (goalCost === Infinity && !direct) return null;
  const nodes = [];
  for (let i = goalNode; i >= 0; i = came[i]) nodes.push(i);
  nodes.reverse();
  const path = [[s.x, s.y, s.z]], edges = [];
  const put = (x, y, z, e) => {
    const p = path[path.length - 1];
    if (Math.hypot(p[0] - x, p[1] - y, p[2] - z) < 0.5) return;
    path.push([x, y, z]); edges.push(e);
  };
  // a leg whose centre line is obstructed is driven parallel to it
  const beside = (e, x0, y0, z0, x1, y1, z1, whole) => {
    const l = Math.hypot(x1 - x0, z1 - z0);
    if (l < 3) return;
    const ux = (X[B[e]] - X[A[e]]) / len[e], uz = (Z[B[e]] - Z[A[e]]) / len[e], h = Math.hypot(ux, uz) || 1;
    const ox = (-uz / h) * shift[e], oz = (ux / h) * shift[e], k = Math.min(0.3, 2 / l);
    put(x0 + (x1 - x0) * k + ox, y0 + (y1 - y0) * k, z0 + (z1 - z0) * k + oz, e);
    if (whole) put(x1 - (x1 - x0) * k + ox, y1 - (y1 - y0) * k, z1 - (z1 - z0) * k + oz, e);
  };
  let last = -1;
  for (let k = 0; k < nodes.length; k++) {
    const i = nodes[k], e = last < 0 ? s.e : edgeBetween(nav, last, i);
    if (shift[e]) {
      if (last < 0) beside(e, s.x, s.y, s.z, X[i], Y[i], Z[i], true);
      else beside(e, X[last], Y[last], Z[last], X[i], Y[i], Z[i], true);
    }
    const nextE = k + 1 < nodes.length ? edgeBetween(nav, i, nodes[k + 1]) : g.e;
    if (!(nav.badNode[i] && (shift[e] || shift[nextE]))) put(X[i], Y[i], Z[i], e);
    last = i;
  }
  if (shift[g.e] && last >= 0) beside(g.e, X[last], Y[last], Z[last], g.x, g.y, g.z, false);
  const p = path[path.length - 1];
  if (Math.hypot(p[0] - g.x, p[1] - g.y, p[2] - g.z) > 0.8) { path.push([g.x, g.y, g.z]); edges.push(g.e); }
  if (Math.hypot(to[0] - g.x, to[2] - g.z) > 1.2) { path.push([to[0], to[1], to[2]]); edges.push(-1); }
  if (path.length === 1) { path.push([to[0], to[1], to[2]]); edges.push(-1); }
  path.edges = edges;
  return path;
}
function edgeBetween(nav, a, b) {
  for (let k = nav.start[a]; k < nav.start[a + 1]; k++) if (nav.to[k] === b) return nav.via[k];
  return -1;
}
function threatCost(threats, x, z) {
  let c = 0;
  for (let i = 0; i < threats.length; i++) {
    const d = Math.hypot(threats[i].x - x, threats[i].z - z);
    if (d < 42) c += (42 - d) * 5;
  }
  return c;
}

/** Lap line as arrays with running distance and the speed each stretch can be taken at. */
function getLap(line) {
  let T = navCache.get(line);
  if (T) return T;
  const n = line.length;
  T = { n, X: new Float32Array(n), Y: new Float32Array(n), Z: new Float32Array(n), at: new Float32Array(n + 1), V: new Float32Array(n), len: 0 };
  line.forEach((p, i) => { T.X[i] = p[0]; T.Y[i] = p[1]; T.Z[i] = p[2]; });
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; T.at[i + 1] = T.at[i] + (Math.hypot(T.X[j] - T.X[i], T.Z[j] - T.Z[i]) || 0.01); }
  T.len = T.at[n];
  const w = Math.max(2, Math.round(28 / (T.len / n)));
  for (let i = 0; i < n; i++) { // radius through three points about 28 m apart; banking is worth a lot of grip
    const a = (i - w + n) % n, b = (i + w) % n;
    const ax = T.X[i] - T.X[a], az = T.Z[i] - T.Z[a], bx = T.X[b] - T.X[i], bz = T.Z[b] - T.Z[i];
    const th = Math.abs(Math.atan2(ax * bz - az * bx, ax * bx + az * bz));
    T.V[i] = th < 0.02 ? 70 : Math.sqrt(19 * (Math.hypot(ax, az) + Math.hypot(bx, bz)) / 2 / th);
  }
  navCache.set(line, T);
  return T;
}
const lapOut = { i: 0, s: 0, off: 0, d: 0, ux: 0, uz: 0 };
const lp = [0, 0, 0, 0], lp2 = [0, 0, 0, 0];

/* ------------------------------------------------------------------ driver */

const THINK = 12;                 // steps between decisions (0.2 s), staggered per bot
const CORNER_G = 12.5;            // lateral m/s^2 a bot plans for
const BRAKE_G = 11;
const WHISK = [-0.26, 0, 0.26];
// Steering limits of vehicle.js, to turn a wanted curve into a steering input.
const WHEELBASE = 2.65, LAT_LIMIT = 17.5, MAX_STEER = 0.62;
const NO_PHASE = { lobby: 1, over: 1 };
let staggerSeed = 0;
const reach = { e: -1, d: 0, x: 0, y: 0, z: 0 };

export class BotDriver {
  constructor(ctx, city, vehicle, { skill = 0.5, seed = 1 } = {}) {
    this.ctx = ctx; this.city = city; this.vehicle = vehicle;
    this.skill = clamp(Number.isFinite(skill) ? skill : 0.5, 0, 1);
    this.rand = rng((seed * 7919 + 17) >>> 0);
    this.nav = getNav(city.graph);
    this.leapLog = { tried: 0, cleared: 0, aborted: 0, short: 0 };
    if (!this.nav.checked || this.nav.checked.length !== city.hideSpots.length) {
      this.nav.checked = new Float64Array(city.hideSpots.length).fill(-1e4);
    }
    if (!this.nav.surveyed) surveyGraph(this.nav, ctx.physics, ctx.RAPIER, city);
    if (city.id === 'highway' && city.lap && !this.nav.noWay) { // a hiding place needs a way in and a way out again
      const N = this.nav; N.noWay = 1; N.wayIn = Int32Array.from(city.hideSpots, ({ pos }) => roadNode(N, pos[0], pos[1], pos[2], true));
      city.hideSpots.forEach(({ pos }, i) => { if (N.wayIn[i] < 0 || roadNode(N, pos[0], pos[1], pos[2], false) < 0) N.badSpot[i] = 9; });
    }
    this._role = vehicle.team === 'red' ? 'seeker' : 'hider';
    this.ray = new ctx.RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });
    this.tick = staggerSeed++ * 5;
    this.now = this.nav.clock;
    this.track = city.id === 'speedway' && city.lapLine?.length > 8 ? getLap(city.lapLine) : null;
    this.lap = city.id === 'highway' && city.lap ? city.lap : null;
    this.pierV = this.lap ? 20 : 10;                                // slip roads without a railing are no piers
    this.keen = city.id === 'fernandina' ? 0.72 : 1;               // short blocks, low houses: everybody is always near somebody
    this.topSpeed = this.track ? (this._role === 'seeker' ? 32 : 38.5) + 8 * this.skill : 19 + 14 * this.skill;
    if (this.lap) { this.at = { s: 0, u: 0, v: 0, h: 0, al: 1 }; this.locS = undefined; this.fr = {}; this.topSpeed = 21 + 8 * this.skill; }
    this.lastX = vehicle.position.x; this.lastZ = vehicle.position.z; this.clock = null;
    this._gate = (e, gone) => this.gateCost(e, gone);
    this.reaction = 0.75 - 0.5 * this.skill;
    this.threats = [];
    this.blocked = new Map();
    this.whisk = [1, 1, 1];
    this.phase = '';
    this.fwd = [0, -1];
    this._accept = (x, y, z) => this.clear(this.px, this.py + 0.7, this.pz, x, y + 0.9, z);
    this.resetMind();
  }

  get role() { return this._role; }
  set role(r) {
    if (r !== 'seeker' && r !== 'hider') return;
    if (r === this._role) return;
    this._role = r;
    if (this.track) this.topSpeed = (r === 'seeker' ? 32 : 38.5) + 8 * this.skill;
    this.releaseClaim();
    this.resetMind();
  }

  resetMind() {
    this.leap = null; this.leapAt = this.leapAt ?? this.now + 6 + this.rand() * 10;
    this.state = 'idle';           // idle | travel | hidden | flee | patrol | search | chase
    this.path = null; this.pi = 0; this.corner = null; this.remaining = 0;
    this.spot = -1; this.target = null; this.targetId = null;
    this.seen = { x: 0, y: 0, z: 0, vx: 0, vz: 0, t: -1e4, visible: false, honk: false };
    this.aware = 0; this.awareId = null;
    this.redSeenAt = -1e4; this.alarm = 0;
    this.stuckT = 0; this.stuckN = 0; this.ancX = this.ancZ = 1e9; this.ancT = 0; this.stuckX = 1e9; this.stuckZ = 1e9;
    this.backT = 0; this.backSteer = 0; this.shoveT = 0; this.flipT = 0; this.noDirectT = 0;
    this.nextPath = 0; this.hideUntil = 0; this.lights = null; this.turning = false;
    this.holdUntil = this.shyT = -1; this.pinX = this.pinZ = 1e9; this.pinT = 0; this.aimErr = 0; this.pursuit = 0; this.tired = this.rest = -1; this.lapI = -1; this.dir = 1; this.lane = 0; this.laneTo = 0; this.brakeT = 0; this.nextDash = this.now + 16 + this.rand() * 14; this.waiting = false;
    this.mode = 'off'; this.turnoff = null; this.laneU = null; this.roadWant = 0; this.planT = 0; this.plan = null; this.dodgeT = -9; this.brakeU = -1; this.heard = null; this.hunt = null; this.offSince = this.now; this.nextOut = -1; this.free = 9; this.waited = 0; this.goOn = -1;
    this.wander = 0; this.wasHonk = false; this.searchLeft = 0; this.boostHold = 0;
  }

  dispose() { this.releaseClaim(); }
  releaseClaim() {
    this.nav.chasers.delete(this);
    if (this.spot >= 0 && this.nav.claims.get(this.spot) === this) this.nav.claims.delete(this.spot);
  }

  /** Another live driver that already has this hide spot on its list. */
  claimer(i) {
    const c = this.nav.claims.get(i);
    return c && c !== this && this.nav.clock - c.now < 3 ? c : null;
  }

  /* ---------------------------------------------------------------- senses */

  hit(x, y, z, dx, dy, dz, max) {
    const r = this.ray;
    r.origin.x = x; r.origin.y = y; r.origin.z = z;
    r.dir.x = dx; r.dir.y = dy; r.dir.z = dz;
    return this.ctx.physics.castRay(r, max, true, undefined, GROUPS.rayWorld, undefined, this.vehicle.body);
  }
  /** True when nothing static lies between two points. */
  clear(ax, ay, az, bx, by, bz) {
    const dx = bx - ax, dy = by - ay, dz = bz - az;
    const l = Math.hypot(dx, dy, dz);
    if (l < 0.5) return true;
    return !this.hit(ax, ay, az, dx / l, dy / l, dz / l, l - 0.3);
  }
  sees(p) { return this.clear(this.px, this.py + 0.75, this.pz, p.x, p.y + 0.7, p.z); }

  /* ---------------------------------------------------------------- step */

  step(dt, context) {
    const v = this.vehicle, inp = v.input;
    const { cars } = context;
    dt = dt || H;
    this.tick++;
    this.now += dt;
    if (this.now > this.nav.clock) this.nav.clock = this.now;

    inp.throttle = 0; inp.steer = 0; inp.drift = false; inp.boost = false; inp.pitch = 0; inp.roll = 0;

    const p = v.position, q = v.quaternion, vel = v.velocity;
    if (!Number.isFinite(p.x + p.y + p.z + q.x + q.w + vel.x + vel.z)) return;
    this.px = p.x; this.py = p.y; this.pz = p.z;
    // body axes in world space
    const fx = -2 * (q.x * q.z + q.w * q.y), fy = -2 * (q.y * q.z - q.w * q.x), fz = -(1 - 2 * (q.x * q.x + q.y * q.y));
    this.upy = 1 - 2 * (q.x * q.x + q.z * q.z);
    const fl = Math.hypot(fx, fz) || 1;
    this.fx = fx / fl; this.fz = fz / fl; this.fy = fy;
    this.fwd[0] = this.fx; this.fwd[1] = this.fz;
    this.speed = Number.isFinite(v.speed) ? v.speed : vel.x * fx + vel.z * fz;

    // blown up or carried off by a respawn: forget what we were doing
    if (Math.abs(p.x - this.lastX) + Math.abs(p.z - this.lastZ) > 14) { this.path = null; this.nextPath = 0; this.stuckT = this.stuckN = this.backT = 0; this.lapI = -1; this.endLeap(); }
    this.lastX = p.x; this.lastZ = p.z;
    if (v.wrecked || v.exploding) { if (this.state !== 'idle') { this.releaseClaim(); this.resetMind(); } return; }
    const clock = context.clock ?? this.city.clock;
    this.clock = Number.isFinite(clock) ? clock : null;

    let me = context.self;
    if (me == null || typeof me !== 'object') me = cars?.find((c) => c.id === me || c.vehicle === v);
    this.id = me?.id;
    const team = me?.team || v.team;
    if (team === 'red') this.role = 'seeker'; else if (team === 'blue') this.role = 'hider';

    if (context.phase !== this.phase) this.onPhase(context.phase);
    if (me && me.alive === false) { if (this.spot >= 0) { this.releaseClaim(); this.resetMind(); } return; }
    if (NO_PHASE[this.phase] || !cars || (this._role === 'seeker' && this.phase === 'hide')) { this.hold(inp); return; }

    if (this.lap) this.whereOnRoad();
    if (this.tick % THINK === 0) {
      if (this.track) { if (this._role === 'hider') this.thinkRacer(cars); else this.thinkHunter(cars); }
      else if (this.lap) this.thinkRoad(cars);
      else if (this._role === 'hider') this.thinkHider(cars); else this.thinkSeeker(cars);
      this.repairMaybe();
      this.wander += (this.rand() - 0.5) * 0.12 * (1 - this.skill);
      this.wander *= 0.85;
    }

    this.unflip(dt);
    if (!v.grounded && v.airTime > 0.12) { this.fly(inp); if (this.leap) this.leapAir(inp); if (this.pinned(dt, cars)) this.stuckT = 0; return; }   // hung up with the wheels off the ground counts as stuck
    this.whiskers();

    if (this.state === 'hidden') { this.hold(inp); return; }
    if (this.leap && this.backT > 0) this.endLeap();
    const cruising = this.lap && this.mode === 'road';
    if (this.backT > 0) this.backOut(inp, dt);
    else if (cruising) this.cruise(inp);
    else if (this.leap) { if (this.driveLeap(inp)) { this.dodge(inp, cars); this.avoidHazards(inp); } }
    else if (this.state === 'chase' && this.canCharge()) this.charge(inp);
    else if (this.path) this.follow(inp);
    else if (this.state === 'race') this.race(inp);
    else this.hold(inp);
    if (!this.leap && !cruising) { this.dodge(inp, cars); this.avoidHazards(inp); this.mindTheEdge(inp); }
    if (this.pinned(dt, cars)) return;
    this.watchStuck(inp, dt, cars);

    if (!Number.isFinite(inp.steer)) inp.steer = 0;
    if (!Number.isFinite(inp.throttle)) inp.throttle = 0;
    inp.steer = clamp(inp.steer, -1, 1);
    inp.throttle = clamp(inp.throttle, -1, 1);
  }

  onPhase(phase) {
    this.phase = phase;
    if (phase === 'hide') {
      this.releaseClaim();
      this.resetMind();
      this.nav.checked.fill(-1e4);
    }
    if (NO_PHASE[phase]) { this.releaseClaim(); this.resetMind(); }
    if (phase === 'seek' && this._role === 'seeker') { this.resetMind(); this.offSince = -1e3; }
  }

  setLights(on) {
    if (this.lights === on) return;
    this.lights = on;
    this.vehicle.headlights?.(on);
  }

  repairMaybe() {
    const v = this.vehicle;
    if (!v.canRepair || v.repairLocked) return;
    const busy = this.state === 'chase' || this.state === 'flee';
    if (v.damage > (busy ? 0.62 : 0.3)) v.tryRepair();
  }

  /* ---------------------------------------------------------------- hider mind */

  thinkHider(cars) {
    const seeking = this.phase === 'seek';
    let red = null, rd = 1e9;
    this.threats.length = 0;
    if (seeking) {
      for (const c of cars) {
        if (c.team !== 'red' || c.alive === false || c.vehicle === this.vehicle) continue;
        const p = c.vehicle.position;
        const d = Math.hypot(p.x - this.px, (p.y - this.py) * 2, p.z - this.pz);
        if (d < rd) { rd = d; red = c; }
        if (d < 75) this.threats.push(p);
      }
    }
    const honk = !!this.vehicle.honk;
    const honked = honk && !this.wasHonk;
    this.wasHonk = honk;

    let danger = false, inView = false;
    if (red && rd < 70) {
      const rp = red.vehicle.position, rv = red.vehicle.velocity;
      inView = this.sees(rp);
      if (inView) {
        this.redSeenAt = this.now;
        const toMe = ((this.px - rp.x) * rv.x + (this.pz - rp.z) * rv.z) / (rd || 1);
        const rs = Math.hypot(rv.x, rv.z);
        const aimed = rs > 5 && toMe / rs > 0.93;
        // Parked cars sit still until they are clearly found; that nerve is what makes them fun to hunt.
        if (this.state === 'hidden') danger = rd < 14 + 5 * this.skill || (aimed && rd < 24 + 18 * this.skill);
        else danger = rd < 34 + 16 * this.skill;
      } else danger = rd < 7;
    }
    const step = THINK * H;
    this.alarm = danger ? this.alarm + step : Math.max(0, this.alarm - step * 0.5);

    if (this.state !== 'flee' && this.alarm >= this.reaction * (this.state === 'hidden' ? 1 : 0.5)) {
      this.state = 'flee'; this.path = null; this.fleeAt = this.now;
    }
    if (this.state === 'flee') {
      const lost = this.now - this.redSeenAt;
      if (!red || (lost > 4 && rd > 45)) { this.pickSpot(cars, 60); return; }
      let repick = !this.path || this.remaining < 14;
      if (!repick && rd < 26 && this.now > this.nextPath) {
        // about to run into the hunter: turn away
        const a = this.path[Math.min(this.pi + 1, this.path.length - 1)];
        const rp = red.vehicle.position;
        repick = (a[0] - this.px) * (rp.x - this.px) + (a[2] - this.pz) * (rp.z - this.pz) > 0;
      }
      if (repick) this.fleeTo(red);
      return;
    }
    if (this.state === 'idle' || (this.state === 'travel' && !this.path)) { this.pickSpot(cars, 0); return; }
    if (this.state === 'travel' && this.remaining < 28 && this.spot >= 0 && this.occupied(this.city.hideSpots[this.spot].pos, cars)) {
      this.pickSpot(cars, 0); return;
    }
    if (this.state === 'hidden') {
      this.setLights(false);
      if (seeking && (honked && this.rand() < 0.35 || this.now > this.hideUntil) && !inView && rd > 55) this.pickSpot(cars, 40);
    }
  }

  occupied(pos, cars) {
    for (const c of cars) {
      if (c.vehicle === this.vehicle || c.alive === false || c.team === 'red') continue;
      const p = c.vehicle.position;
      if (Math.abs(p.x - pos[0]) < 5 && Math.abs(p.z - pos[2]) < 5 && Math.abs(p.y - pos[1]) < 3) return true;
    }
    return false;
  }

  pickSpot(cars, minDist) {
    const spots = this.city.hideSpots, nav = this.nav;
    this.releaseClaim();
    const hiding = this.phase === 'hide';
    const seekers = this.city.spawns?.seekers;
    const home = seekers?.length ? seekers[0].pos : null;
    let best = -1, bs = -1e9;
    for (let i = 0; i < spots.length; i++) {
      const c = this.claimer(i);
      if (c || i === this.spot || nav.badSpot[i] > 1) continue;
      const s = spots[i].pos;
      const d = Math.hypot(s[0] - this.px, s[2] - this.pz);
      if (d < minDist) continue;
      let score = this.rand() * 90;
      if (hiding) {
        score -= Math.max(0, d - 190) * 1.2;                               // reachable before the hunt starts
        if (home) score += Math.min(150, Math.hypot(s[0] - home[0], s[2] - home[2])) * 0.5 * (0.4 + this.skill);
      } else score -= d * 0.35;
      for (const t of this.threats) {
        const td = Math.hypot(t.x - s[0], t.z - s[2]);
        score -= Math.max(0, 90 - td) * 1.3;
      }
      if (score > bs && !this.occupied(s, cars)) { bs = score; best = i; }
    }
    if (best < 0) { this.state = 'travel'; best = Math.floor(this.rand() * spots.length); }
    this.spot = best;
    nav.claims.set(best, this);
    this.state = 'travel';
    if (!hiding) this.setLights(false);
    if (!this.route(spots[best].pos, this.threats.length > 0)) this.spot = -1;
  }

  fleeTo(red) {
    const spots = this.city.hideSpots, nav = this.nav, rp = red.vehicle.position;
    this.releaseClaim(); this.spot = -1;
    const ax = this.px - rp.x, az = this.pz - rp.z, al = Math.hypot(ax, az) || 1;
    let best = -1, bs = -1e9;
    for (let k = 0; k < 9; k++) {
      const i = Math.floor(this.rand() * spots.length), s = spots[i].pos;
      if (nav.badSpot[i] > 1) continue;
      const dx = s[0] - this.px, dz = s[2] - this.pz, d = Math.hypot(dx, dz) || 1;
      if (d < 45) continue;
      const score = ((dx * ax + dz * az) / (d * al)) * 70 + Math.min(d, 160) * 0.3 + this.rand() * 25;
      if (score > bs) { bs = score; best = i; }
    }
    this.nextPath = this.now + 1.6;
    if (best >= 0) this.route(spots[best].pos, true);
  }

  /* ---------------------------------------------------------------- seeker mind */

  thinkSeeker(cars) {
    this.setLights(true);
    const step = THINK * H, S = this.seen;
    const cone = 0.62 - 0.35 * this.skill;
    let best = null, bd = 1e9, bestDist = 0, honker = null, hd = 170;
    for (const c of cars) {
      if (c.team !== 'blue' || c.alive === false) continue;
      const p = c.vehicle.position;
      const dx = p.x - this.px, dz = p.z - this.pz;
      const d = Math.hypot(dx, dz);
      if (c.vehicle.honk && d < hd) { hd = d; honker = c; }
      const vv = c.vehicle.velocity;
      const moving = vv.x * vv.x + vv.z * vv.z > 4;
      const range = (moving ? 75 + 40 * this.skill : 22 + 20 * this.skill) * this.keen;
      if (d > range) continue;
      if (d > 9 && (dx * this.fx + dz * this.fz) / d < (c.id === this.targetId ? -0.4 : cone)) continue;
      let rank = d;
      if (c.id === this.targetId) rank *= 0.55;
      if (c.id !== this.targetId) for (const [d2, id] of this.nav.chasers) if (id === c.id && d2 !== this) rank += 14;   // spread out
      if (rank < bd) { bd = rank; best = c; bestDist = d; }
    }
    // one line-of-sight ray per decision
    const visible = best && this.sees(best.vehicle.position);
    if (visible) {
      if (this.awareId !== best.id) { this.awareId = best.id; this.aware = 0; }
      this.aware += step / (this.reaction * (0.4 + bestDist / 45));
    } else this.aware = Math.max(0, this.aware - step * 0.4);

    if (visible && (this.aware >= 1 || this.targetId === best.id)) {
      const p = best.vehicle.position, vv = best.vehicle.velocity;
      S.x = p.x; S.y = p.y; S.z = p.z; S.vx = vv.x; S.vz = vv.z; S.t = this.now; S.visible = true; S.honk = false;
      this.target = best; this.targetId = best.id; this.nav.chasers.set(this, best.id);
      if (this.state !== 'chase') { this.state = 'chase'; this.path = null; this.nextPath = 0; }
    } else S.visible = false;

    if (honker && this.state !== 'chase') {
      // hears roughly where it came from, better ears with more skill
      const p = honker.vehicle.position, err = hd * (0.28 - 0.2 * this.skill);
      if (this.now - S.t > 3) {
        S.x = p.x + (this.rand() - 0.5) * 2 * err; S.y = p.y; S.z = p.z + (this.rand() - 0.5) * 2 * err;
        S.vx = S.vz = 0; S.t = this.now; S.honk = true;
        this.state = 'search'; this.searchLeft = 3; this.goSeen();
      }
    }

    if (this.state === 'chase') {
      const t = this.target;
      if (!t || t.team !== 'blue' || t.alive === false) { this.dropTarget(); this.state = 'patrol'; this.path = null; }
      else {
        const lost = this.now - S.t;
        if (lost > 0.3) {
          // drive to where it was heading, never to where it really is
          if (lost < 1.2 || !this.path) { if (this.now > this.nextPath) { this.goSeen(); this.nextPath = this.now + 0.8; } }
          else if (this.remaining < 9 || lost > 9 + 6 * this.skill) {
            this.dropTarget(); this.state = 'search'; this.searchLeft = 2 + Math.round(2 * this.skill); this.path = null;
          }
        } else if (this.now > this.nextPath && !this.canCharge()) { this.goSeen(); this.nextPath = this.now + 0.7; }
        return;
      }
    }

    // patrol and search: look into hide spots; seeing into one is enough to tick it off
    if (this.spot >= 0) {
      const s = this.city.hideSpots[this.spot].pos;
      const d = Math.hypot(s[0] - this.px, s[2] - this.pz);
      const facing = d < 5 || ((s[0] - this.px) * this.fx + (s[2] - this.pz) * this.fz) / d > 0.5;
      if (d < 5 || (d < 13 + 8 * this.skill && facing && Math.abs(s[1] - this.py) < 4 &&
          this.clear(this.px, this.py + 0.75, this.pz, s[0], s[1] + 1.1, s[2]))) {
        this.nav.checked[this.spot] = this.now;
        this.spot = -1; this.path = null;
      }
    } else if (this.path && this.remaining < 9) this.path = null;

    if (!this.path) {
      if (this.state === 'search' && this.searchLeft-- > 0) this.nextCheck(S.x, S.z, 90);
      else { this.state = 'patrol'; this.nextCheck(this.px, this.pz, 1e9); }
    }
  }

  dropTarget() { this.nav.chasers.delete(this); this.target = null; this.targetId = null; this.aware = 0; }

  goSeen() {
    const S = this.seen, k = S.honk ? 0 : 1.1;
    this.spot = -1;
    this.route([S.x + S.vx * k, S.y, S.z + S.vz * k], false);
  }

  /** Next hide spot to look into: near (cx,cz), not looked at lately by any bot, not already on another bot's list. */
  nextCheck(cx, cz, radius) {
    const spots = this.city.hideSpots, nav = this.nav;
    this.releaseClaim();
    let best = -1, bs = 1e9;
    for (let i = 0; i < spots.length; i++) {
      if (nav.badSpot[i] > 1) continue;
      const s = spots[i].pos;
      const dc = Math.hypot(s[0] - cx, s[2] - cz);
      if (dc > radius) continue;
      const since = this.now - nav.checked[i];
      let score = dc + this.rand() * (70 - 45 * this.skill);
      if (since < 70) score += (70 - since) * 4;
      const o = this.claimer(i);
      if (o && o._role === 'seeker') score += 160;
      if (score < bs) { bs = score; best = i; }
    }
    if (best < 0) return;
    const o = this.claimer(best);
    if (!o || o._role === 'seeker') nav.claims.set(best, this);
    this.spot = best;
    if (!this.route(spots[best].pos, false)) { nav.checked[best] = this.now; this.spot = -1; }
  }

  /* ---------------------------------------------------------------- path driving */

  route(to, avoid) {
    this.from ||= [0, 0, 0];
    this.from[0] = this.px; this.from[1] = this.py - 0.4; this.from[2] = this.pz;
    const path = findPath(this.city.graph, this.from, to, {
      heading: this.speed > 3 || this.state !== 'idle' ? this.fwd : null,
      threats: avoid && this.threats.length ? this.threats : null,
      blocked: this.blocked.size ? this.blocked : null,
      gate: this.nav.gated && this.clock !== null ? this._gate : null,
      accept: this._accept,
    });
    this.path = path; this.pi = 0; this.turning = false;
    if (!path) { this.remaining = 0; return false; }
    const n = path.length;
    const tight = this.tight = new Uint8Array(n);     // corners that lead into something narrow
    const c = this.corner = new Float32Array(n);     // speed at which each corner can be taken
    let total = 0;
    for (let i = 0; i < n; i++) {
      c[i] = 99;
      if (i < n - 1) this.edgeWidth(path.edges[i]);
      if (i) total += Math.hypot(path[i][0] - path[i - 1][0], path[i][2] - path[i - 1][2]);
      if (i === 0 || i === n - 1) continue;
      const ax = path[i][0] - path[i - 1][0], az = path[i][2] - path[i - 1][2];
      const bx = path[i + 1][0] - path[i][0], bz = path[i + 1][2] - path[i][2];
      const la = Math.hypot(ax, az), lb = Math.hypot(bx, bz);
      if (la < 0.1 || lb < 0.1) continue;
      const th = Math.acos(clamp((ax * bx + az * bz) / (la * lb), -1, 1));
      if (th < 0.06) continue;
      const w = Math.min(this.edgeWidth(path.edges[i - 1]), this.edgeWidth(path.edges[i]));
      if (w < 8 && th > 0.6) tight[i] = 1;
      const r = Math.min(clamp(w * 0.55, 2.6, this.track ? 15 : 9), la * 0.6, lb * 0.6) / Math.tan(Math.min(th, 2.9) / 2);
      c[i] = Math.max(5.5, Math.sqrt((this.track ? 17 : CORNER_G) * r) * (0.86 + 0.2 * this.skill));
    }
    this.remaining = total;
    return true;
  }

  /** Wall-to-wall width half way along a graph edge, cached for every bot. */
  edgeWidth(e) {
    if (e < 0) return 5;
    const nav = this.nav;
    if (nav.width[e]) return nav.width[e];
    const a = nav.A[e], b = nav.B[e], l = Math.hypot(nav.X[b] - nav.X[a], nav.Z[b] - nav.Z[a]) || 1;
    const nx = -(nav.Z[b] - nav.Z[a]) / l, nz = (nav.X[b] - nav.X[a]) / l;
    const x = (nav.X[a] + nav.X[b]) / 2, y = (nav.Y[a] + nav.Y[b]) / 2 + 1, z = (nav.Z[a] + nav.Z[b]) / 2;
    const p = this.hit(x, y, z, nx, 0, nz, 9), q = this.hit(x, y, z, -nx, 0, -nz, 9);
    let wp = p ? p.timeOfImpact : 9, wq = q ? q.timeOfImpact : 9;
    if (!this.track) { // a pier or a quayside has no walls, but it ends all the same
      const r = this.ray, map = this.city;
      const firm = (d) => {
        r.origin.x = x + nx * d; r.origin.y = y + 0.4; r.origin.z = z + nz * d; r.dir.x = 0; r.dir.y = -1; r.dir.z = 0;
        const g = this.ctx.physics.castRay(r, 3.6, true, undefined, GROUPS.rayWorld);
        return !!g && !map.outOfBounds?.(r.origin.x, y + 0.6 - g.timeOfImpact, r.origin.z);
      };
      for (const s of [1, -1]) for (let d = 1.2; d < (s > 0 ? wp : wq); d += 1.1) if (!firm(d * s)) { if (s > 0) wp = d; else wq = d; nav.drop[e] = 1; break; }
    }
    return (nav.width[e] = wp + wq);
  }

  /** Signed angle from the nose to a point, + = right. */
  angleTo(x, z) {
    const dx = x - this.px, dz = z - this.pz;
    return Math.atan2(dz * this.fx - dx * this.fz, dx * this.fx + dz * this.fz);
  }

  follow(inp) {
    const path = this.path, n = path.length;
    // progress: closest point on this leg and the next two
    let bi = this.pi, bt = 0, bd = 1e9;
    for (let i = this.pi; i < Math.min(this.pi + 3, n - 1); i++) {
      const a = path[i], b = path[i + 1];
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
      const t = clamp(((this.px - a[0]) * ux + (this.pz - a[2]) * uz) / (ux * ux + uz * uz || 1), 0, 1);
      const dx = a[0] + ux * t - this.px, dy = (a[1] + uy * t - this.py + 0.4) * 1.5, dz = a[2] + uz * t - this.pz;
      const d = dx * dx + dy * dy + dz * dz + (i - this.pi) * 0.5;
      if (d < bd) { bd = d; bi = i; bt = t; }
    }
    this.pi = bi;
    if (bd > 20 * 20 && this.now > this.nextPath) { this.path = null; this.nextPath = this.now + 1; this.hold(inp); return; }

    const v = Math.max(0, this.speed);
    const eager = this.state === 'flee' || (this.state === 'chase' && !(this.track && this.now < this.tired)) || this.state === 'dash';
    this.waiting = false;
    let want = this.topSpeed * (eager ? 1.12 : this.phase === 'hide' ? 1 : this._role === 'seeker' ? 0.72 : 0.85);

    // walk ahead: aim point and speed limits
    let look = this.track ? clamp(6 + 0.5 * v, 6, 30) : clamp(3.6 + 0.42 * v, 5, 20), leap = 1e9;
    const a = path[bi], b = path[bi + 1];
    let dist = Math.hypot(b[0] - a[0], b[2] - a[2]) * (1 - bt);
    let ax = b[0], az = b[2], got = false;
    if (dist >= look) { const l = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1; const t = bt + look / l; ax = a[0] + (b[0] - a[0]) * t; az = a[2] + (b[2] - a[2]) * t; got = true; }
    const gated = this.clock !== null ? this.nav.gated : null;
    for (let i = bi + 1; i < n; i++) {
      const c = this.corner[i], pe = i < n - 1 ? path.edges[i] : -1;
      if (pe >= 0 && this.nav.jump[pe] && dist < leap) leap = dist;
      if (pe >= 0 && this.nav.drop[pe] && this.nav.width[pe] < 11) want = Math.min(want, Math.sqrt(this.pierV * this.pierV + 2 * BRAKE_G * Math.max(0, dist - 4)));     // take it easy on the pier
      if (gated && pe >= 0 && gated[pe] && dist < 60 && gated[path.edges[bi]] !== 1 && !this.mayCross(pe, dist, v, eager)) {
        want = Math.min(want, dist < 9 ? 0 : Math.sqrt(2 * 7 * (dist - 9)));     // wait well back from the raised leaf
        if (dist < 22 && v < 2.5) this.waiting = true;
      }
      if (c < 90) want = Math.min(want, Math.sqrt(c * c + 2 * BRAKE_G * Math.max(0, dist - 3)));
      if (i === n - 1) { if (!got) { ax = path[i][0]; az = path[i][2]; } break; }
      const l = Math.hypot(path[i + 1][0] - path[i][0], path[i + 1][2] - path[i][2]);
      if (!got && this.tight[i]) look = Math.min(look, dist + 3.4);      // do not cut the corner of an alley
      if (!got && dist + l >= look) {
        const t = (look - dist) / (l || 1);
        ax = path[i][0] + (path[i + 1][0] - path[i][0]) * t; az = path[i][2] + (path[i + 1][2] - path[i][2]) * t; got = true;
      }
      dist += l;
      if (dist > 95 && got) { dist = this.tail(i + 1, dist); break; }
    }
    this.remaining = dist;
    this.ledge = path.edges[bi] >= 0 && this.nav.drop[path.edges[bi]] === 1;
    if (this.ledge && this.nav.width[path.edges[bi]] < 11) want = Math.min(want, this.pierV);
    this.allowed = want;

    if (this.state === 'travel') {
      const end = this.ledge ? 4 : 1;                               // stop well short of a pier's end
      want = Math.min(want, Math.max(2.6, Math.sqrt(2 * 6 * Math.max(0, dist - end))));
      if (dist < end + 0.6 || (dist < 5 && Math.abs(this.angleTo(ax, az)) > 1.5)) { this.park(inp); return; }
    } else if (this._role === 'seeker' && this.state !== 'chase') {
      want = Math.min(want, this.ledge ? Math.max(dist > 4 ? 2.5 : 0, Math.sqrt(2 * 5 * Math.max(0, dist - 4))) : Math.max(7, Math.sqrt(2 * 7 * dist)));
      if (this.ledge && dist < 5) this.remaining = 0;               // the end of the pier is near enough
    }
    if (leap < 130 || this.nav.jump[path.edges[bi]]) want = 60;               // flat out, or land short
    this.steerTo(inp, ax, az, want);
    // boost on straights with a clear nose
    const v0 = this.vehicle;
    const straight = Math.abs(this.angleTo(ax, az)) < 0.09 && want > this.topSpeed * 0.98 && this.whisk[1] > 0.98;
    if (leap < 95 && Math.abs(this.angleTo(ax, az)) < 0.12) { inp.boost = v0.boostFuel > 0; this.boostHold = 1; }
    else if (straight && eager && v0.boostFuel > (this.boostHold ? 0.05 : 0.35)) { inp.boost = true; this.boostHold = 1; } else this.boostHold = 0;
  }
  tail(i, dist) {
    for (; i < this.path.length - 1; i++) dist += Math.hypot(this.path[i + 1][0] - this.path[i][0], this.path[i + 1][2] - this.path[i][2]);
    return dist;
  }

  park(inp) {
    this.state = 'hidden'; this.path = null; this.stuckN = 0;
    this.hideUntil = this.now + 50 + this.rand() * 70;
    this.setLights(false);
    this.hold(inp);
  }

  steerTo(inp, x, z, want) {
    this.aim = [x, z];
    const v = this.speed;
    const ang = this.angleTo(x, z);
    const abs = Math.abs(ang);
    // Way on is behind: spin round where there is room, otherwise back out along the path.
    if (this.turning ? abs > 0.85 : abs > 1.9 && v < 10) {
      if (!this.turning || this.tick % THINK === 0) this.width = Math.min(this.sideRoom(), this.sideRoom(2.2 + Math.max(0, v) * 0.4), this.ledge && this.path ? this.nav.width[this.path.edges[Math.min(this.pi, this.path.edges.length - 1)]] || 18 : 18);
      if (!this.turning) { this.turning = true; this.turnMode = this.width > 8.6 ? 'spin' : 'back'; this.turnT = this.turnStop = 0; this.turnX = this.px; this.turnZ = this.pz; }
      // one manoeuvre at a time, seen through until it is done or blocked: no dithering between forwards and backwards
      this.turnT += H;
      this.turnStop = Math.abs(v) < 0.5 && Math.abs(this.vehicle.angularVelocity?.y || 0) < 0.5 ? this.turnStop + H : 0;
      const go = (mode) => { this.turnMode = mode; this.turnT = this.turnStop = 0; this.turnX = this.px; this.turnZ = this.pz; };
      if (this.turnMode === 'back') {
        if (this.turnStop > 0.7) go('nudge');
        else if (this.width > 9.2 && this.turnT > 0.5 && Math.hypot(this.px - this.turnX, this.pz - this.turnZ) > 3) go('spin');
      } else if (this.turnMode === 'nudge') { if (this.turnT > 1.1 || this.turnStop > 0.6) go('back'); }
      else if (this.turnStop > 0.6 || this.turnT > 4) go('back');
      if (this.turnMode === 'back') {
        const L = Math.max(3, Math.hypot(x - this.px, z - this.pz));
        inp.steer = abs > 1.6 ? clamp(Math.atan(WHEELBASE * 2.2 * Math.sin(ang) / L) / MAX_STEER, -1, 1) : -Math.sign(ang);
        inp.throttle = v > 1 ? -1 : v > -6.5 ? -0.85 : 0;
        return;
      }
      inp.steer = Math.sign(ang);
      // handbrake plus power spins the car on the spot, but only while it is slow
      if (v > 4.6) { inp.throttle = -1; return; }
      inp.throttle = v > 2.5 ? 0.2 : v > 1 ? 0.5 : 1; inp.drift = v > -1 && this.turnMode === 'spin';
      return;
    }
    this.turning = false;
    if (abs > 0.5) want = Math.min(want, 17 - 7 * Math.min(1, abs - 0.5));
    // whiskers: ease away from walls, brake for what is dead ahead
    const w = this.whisk;
    // pure pursuit: the arc through the aim point, expressed as a share of the lock available at this speed
    const L = Math.max(3, Math.hypot(x - this.px, z - this.pz));
    const lock = Math.min(MAX_STEER, Math.atan(WHEELBASE * LAT_LIMIT / Math.max(1, v * v)) + 0.075);
    let steer = abs > 1.2 ? Math.sign(ang) : Math.atan(WHEELBASE * 2.3 * Math.sin(ang) / L) / lock + this.wander;
    if (w[0] < 1 || w[2] < 1) steer += clamp((w[2] - w[0]) * 0.55, -0.4, 0.4) * (abs < 0.9 ? 1 : 0.3);
    if (this.track && w[1] < 0.9 && v > 12) steer += (w[2] >= w[0] ? 1 : -1) * 0.55 * (1 - w[1]);
    if (w[1] < 0.95) want = Math.min(want, Math.max(4.5, Math.sqrt(2 * 8 * Math.max(0, w[1] * this.whiskLen - 1.5))));
    if (this.waiting) want = 0;
    inp.steer = clamp(steer, -1, 1);
    const err = want - v;
    inp.throttle = err > 0 ? clamp(0.25 + err * 0.35, 0, 1) : err < -1.2 ? clamp(err * 0.22, -1, 0) : 0;
    if (v < 0.8 && inp.throttle < 0) inp.throttle = 0;
    // flick the tail out for fast tight corners
    if (!this.track && abs > 0.5 && v > 12 && this.skill > 0.3 && inp.throttle > -0.5) inp.drift = true;
  }

  /** Free width across the car, wall to wall. */
  sideRoom(ahead = 0) {
    const y = this.py + 0.45, X = this.px + this.fx * ahead, Z = this.pz + this.fz * ahead, l = this.hit(X, y, Z, this.fz, 0, -this.fx, 6), r = this.hit(X, y, Z, -this.fz, 0, this.fx, 6);
    return (l ? l.timeOfImpact : 6) + (r ? r.timeOfImpact : 6);
  }

  whiskers() {
    if (this.tick % 4) return;
    const k = (this.tick >> 2) % 3;
    const len = this.whiskLen = 4 + 0.6 * Math.max(0, this.speed);
    if (this.backT > 0 || this.state === 'hidden') { this.whisk[k] = 1; return; }
    const s = Math.sin(WHISK[k]), c = Math.cos(WHISK[k]);
    const dx = this.fx * c - this.fz * s, dz = this.fz * c + this.fx * s;
    const dy = clamp(this.fy, -0.5, 0.5);                          // along the road when climbing
    const q = this.ray;
    q.origin.x = this.px; q.origin.y = this.py + 0.45; q.origin.z = this.pz; q.dir.x = dx; q.dir.y = dy + 0.02; q.dir.z = dz;
    const r = this.ctx.physics.castRayAndGetNormal(q, len, true, undefined, GROUPS.rayWorld, undefined, this.vehicle.body);
    this.whisk[k] = r && r.normal.y < 0.55 ? clamp((r.timeOfImpact) / len, 0, 1) : 1;
  }

  /* ---------------------------------------------------------------- charge */

  canCharge() {
    if (this.noDirectT > this.now || !this.target || this.now - this.seen.t > 0.45) return false;
    const p = this.target.vehicle.position;
    const far = this.track ? 62 : 34;
    return Math.abs(p.y - this.py) < (this.track ? 4 : 2.2) && Math.hypot(p.x - this.px, p.z - this.pz) < far;
  }
  charge(inp) {
    const p = this.target.vehicle.position, tv = this.target.vehicle.velocity;
    const d = Math.hypot(p.x - this.px, p.z - this.pz);
    this.remaining = d; this.path = null; this.nextPath = 0;
    const lead = clamp(d / Math.max(10, this.speed + 4), 0, 1.1) * (0.3 + 0.7 * this.skill);
    let x = p.x + tv.x * lead, z = p.z + tv.z * lead;
    const ts = Math.hypot(tv.x, tv.z);
    // ram hard, but not so hard into a parked car that it bounces off across the street
    let want = Math.min(this.topSpeed * 1.15, ts + 9 + d * 0.5);
    if (this.track && ts > 9) {
      const k = this.aimErr * clamp(d / 22, 0.25, 1) / (d || 1);
      x -= (p.z - this.pz) * k; z += (p.x - this.px) * k;
      if (this.now < this.tired) want = Math.min(want, ts * 0.8);
    }
    const w1 = this.whisk[1];
    if (d < w1 * this.whiskLen + 2) this.whisk[1] = 1;
    this.steerTo(inp, x, z, want);
    this.whisk[1] = w1;
    const a = Math.abs(this.angleTo(x, z));
    if (a < 0.14 && d > 9 && ts > 8 && this.now > this.tired && this.vehicle.boostFuel > (this.track ? 0.45 : 0.15)) inp.boost = true;
  }

  /* ---------------------------------------------------------------- the ten lane highway */

  whereOnRoad() {
    const L = this.lap, o = L.locate(this.px, this.pz, this.locS), f = L.frame(o.s, this.fr), a = this.at, vel = this.vehicle.velocity;
    this.locS = Math.abs(o.u) < 120 ? o.s : undefined;
    a.s = o.s; a.u = o.u; a.h = this.py - (f.y + (f.bank || 0) * o.u);
    const h = Math.hypot(f.tx, f.tz) || 1, tx = f.tx / h, tz = f.tz / h;
    a.al = this.fx * tx + this.fz * tz; a.v = vel.x * tx + vel.z * tz; a.vu = vel.x * f.rx + vel.z * f.rz;
    a.main = Math.abs(o.u) < (L.half || 18.5) + 3.6 && Math.abs(a.h) < 3;
    if (this.lapT !== undefined) this.odo = (this.odo || 0) + a.v * H;
    this.lapT = o.s;
  }
  /** Signed metres along the lap from a to b. */
  way(a, b) { const L = this.lap.LEN; return (((b - a) % L) + L * 1.5) % L - L / 2; }
  /** Metres to drive from a to b, always forwards. */
  onward(a, b) { const L = this.lap.LEN; return (((b - a) % L) + L) % L; }

  /** Road coordinates of another player's car. */
  spotOnRoad(c, out) {
    const p = c.vehicle.position, v = c.vehicle.velocity, o = this.lap.locate(p.x, p.z), f = this.lap.frame(o.s, this.fr2 ||= {});
    out.id = c.id; out.car = c; out.s = o.s; out.u = o.u; out.h = p.y - (f.y + (f.bank || 0) * o.u); out.v = v.x * f.tx + v.y * f.ty + v.z * f.tz; out.vu = v.x * f.rx + v.z * f.rz;
    out.main = Math.abs(o.u) < (this.lap.half || 18.5) + 3.6 && Math.abs(out.h) < 3.5; out.L = 4.6; out.W = 2;
    return out;
  }

  /** Everything rolling on the road just now, shared by all bots of this browser and refreshed a few times a second. */
  rolling() {
    const nav = this.nav, T = this.city.traffic, t = nav.clock;
    let R = nav.rolling;
    if (R && Math.abs(t - R.t) < 0.05) return R.list;
    R = nav.rolling = { t, list: R?.list || [] };
    const out = R.list; out.length = 0;
    if (!T) return out;
    if (T.act && T.sNow && T.uNow && T.plan?.v) {
      for (const i of T.act) if (T.st[i] <= 1) out.push({ s: T.sNow[i], u: T.uNow[i], v: T.plan.v[i] + T.ov[i], vu: (T.rateNow?.[i] || 0) + T.oul[i], L: T.plan.L[i], W: T.plan.W[i], i });
      for (const i of T.crash) { const w = T.wr.get(i); if (w && T.st[i] === 2) out.push({ s: w.s, u: w.u, v: w.vs || 0, vu: w.vu || 0, L: T.plan.L[i], W: T.plan.W[i] + 1.2, wreck: 1, i }); }
    } else for (const z of T.live || []) {
      const p = z.position, o = this.lap.locate(p.x, p.z), f = this.lap.frame(o.s, this.fr2 ||= {}), v = z.velocity;
      out.push({ s: o.s, u: o.u, v: v ? v.x * f.tx + v.z * f.tz : 0, vu: v ? v.x * f.rx + v.z * f.rz : 0, L: z.length || 5, W: z.truck ? 2.6 : 2 });
    }
    return out;
  }

  /** Coned-off lanes and toll islands: may a car be at s, u? */
  solid(s, u) {
    const M = this.city.traffic?.road; if (!M) return false;
    const T = M.TOLL; if (T) { const d = this.way(T.s0, s); if (d > -5 && d < T.s1 - T.s0 + 5) for (const i of T.islands) if (Math.abs(i - u) < T.width / 2 + 1.35) return true; }
    const shut = M.closedLanes?.(s, 12);
    if (shut?.length) { const l = u / 3.7 + 4.5; for (const k of shut) if (Math.abs(k - l) < 0.75) return true; if (u > 18.5) return true; }
    return false;
  }

  /**
   * Pick the line for the next seconds: roll our own car forward along every lane (and the shoulders) past everything else and take the one
   * that stays free longest. pref(u) adds likes and dislikes. Sets laneU, free (seconds until something is in the way) and slow (speed to fall to).
   */
  pickLane(cars, want, pref, skip) {
    const me = this.at, v0 = Math.max(4, me.v), near = this.near ||= [], half = this.lap.half || 18.5; near.length = 0;
    for (const o of this.rolling()) { const d = this.way(me.s, o.s); if (d > -45 && d < 60 + v0 * 4.2) near.push(o.d = d, o); }
    const others = this.others || [];
    for (const o of others) { if (o.id === skip || !o.main) continue; const d = this.way(me.s, o.s); if (d > -30 && d < 160) near.push(o.d = d, o); }
    const HZ = 5.6, N = 25, inside = this.solid(me.s, me.u), dt = HZ / N, inWay = this.inWay ||= [], tryLane = (uc, wait) => {
      let hit = HZ, what = null, x = 0, v = v0, u = me.u, w = me.vu || 0;
      const lo = Math.min(uc, me.u), hi = Math.max(uc, me.u); inWay.length = 0;
      for (let i = 1; i < near.length; i += 2) { const o = near[i], r = (o.W + 1.95) / 2 + 0.45 + Math.abs(o.vu) * 1.2; if (o.u > lo - r && o.u < hi + r) inWay.push(near[i - 1], o); }
      for (let k = 1; k <= N; k++) {
        const t = k * dt, w1 = t < wait ? Math.min(want, v0 - 1) : want; v = v < w1 ? Math.min(w1, v + 6 * dt) : Math.max(w1, v - 7 * dt); x += v * dt;
        const most = Math.min(6.5, Math.max(1.5, 0.17 * v)), go = clamp((uc - u) * 1.15, -most, most); w += clamp(go - w, -8 * dt, 8 * dt); u += w * dt;      // sideways the way the car really does it
        if (!(inside && t < 1.5) && this.solid(me.s + x, u)) return [t, { v: 0, d: x, L: 1 }];
        for (let i = 1; i < inWay.length; i += 2) {
          const o = inWay[i], g = inWay[i - 1] + o.v * t - x, l = (o.L + 4.6) / 2;
          if (g < l + 1.2 + Math.max(0, v - o.v) * 0.05 && g > -l - 0.6 && Math.abs(o.u + o.vu * Math.min(t, 1.2) - u) < (o.W + 1.95) / 2 + 0.5) { hit = t; what = o; break; }
        }
        if (what) break;
      }
      return [hit, what];
    };
    let best = -1e9, bu = me.u, bh = 0, bw = null, late = 0;
    const T = this.city.traffic?.road?.TOLL, booth = T ? this.way(me.s, T.s0) : 1e9, gate = booth > -35 && booth < 40 + v0 * 2.2;     // coming up to the toll: choose a gate and stay with it
    const test = (uc, extra) => {
      let [hit, what] = tryLane(uc, 0), wait = 0;
      if (hit < 3 && Math.abs(uc - me.u) > 1.2) { const [h2, w2] = tryLane(uc, 1.5); if (h2 > hit + 0.8) { hit = h2 - 0.5; what = w2; wait = 1; } }     // pull out first, then put the foot down
      let sc = Math.min(hit, HZ) * 9 - Math.abs(uc - me.u) * 0.5 - (what ? Math.max(0, want - what.v) * 0.25 : 0) - (want > 38 ? (uc + 17) * 0.10 : 0) + extra + pref(uc);
      if (this.laneU !== null && Math.abs(uc - this.laneU) < 1) sc += 2.5;
      if (hit < 1.1) sc -= 14;
      if (gate && Math.abs(uc - me.u) > 2.6) sc -= 30;
      for (const d of [70, 150, 230, 310]) if (this.solid(me.s + d, uc)) sc -= gate ? 0 : 11 - d * 0.02;              // cones ahead: move over in good time
      if (sc > best) { best = sc; bu = uc; bh = hit; bw = what; late = wait; }
    };
    for (let i = 0; i < 10; i++) test(this.lap.laneU(i), 0);
    test(half + 1.7, -13); test(-half - 1.7, -12);
    if (this.lineUp !== null && this.lineUp !== undefined) test(clamp(this.lineUp, -half - 2, half + 2), 3);
    this.laneU = bu; this.free = bh; this.slow = 1e9;
    if (bw && bh < HZ) { const d = bw === undefined ? 0 : (bw.d || 0) - ((bw.L || 4) + 4.6) / 2; this.slow = Math.max(d > 7 ? 7 : 0, Math.max(0, bw.v) + Math.sqrt(2 * 6.5 * Math.max(0, d - 8))); }
    if (late) this.slow = Math.min(this.slow, v0 + 0.5);
  }

  /** Keep to laneU at roadWant, at any speed. */
  cruise(inp) {
    const me = this.at, L = this.lap, v = Math.max(0, this.speed);
    this.remaining = 1e3; this.waiting = false;
    let want = Math.min(this.roadWant, this.slow ?? 1e9);
    if (this.now < this.brakeU) want = Math.min(want, 14);
    const look = clamp(9 + 0.62 * v, 11, 48), most = Math.max(2.3, look * look * 8.5 / (2 * Math.max(100, v * v)));
    const f = L.frame(me.s + look, this.fr), u = me.u + clamp((this.laneU ?? me.u) - me.u, -most, most), x = f.x + f.rx * u, z = f.z + f.rz * u;
    if (me.al < 0.55 && v < 13) { this.steerTo(inp, x, z, 12); return; }     // facing the wrong way: round we go
    this.turning = false; this.aim = [x, z];
    const ang = this.angleTo(x, z), D = Math.hypot(x - this.px, z - this.pz), lock = Math.min(MAX_STEER, Math.atan(WHEELBASE * LAT_LIMIT / Math.max(1, v * v)) + 0.075);
    inp.steer = clamp(Math.atan(WHEELBASE * 2.2 * Math.sin(ang) / D) / lock + this.wander * 0.3, -1, 1);
    const err = want - v; inp.throttle = err > 0 ? clamp(0.25 + err * 0.35, 0, 1) : err < -1.5 ? clamp(err * 0.16, -1, 0) : 0;
    if (me.al < 0.8) inp.throttle = Math.min(inp.throttle, 0.2);
    const push = this.hurry && this.free > 2.4 && err > 1 && Math.abs(ang) < 0.12 && v > 12;
    inp.boost = push && this.vehicle.boostFuel > (this.boostHold ? 0.04 : 0.3); this.boostHold = inp.boost ? 1 : 0;
  }

  /** Both teams: who is where, on or off the road, then the mind for the role. */
  thinkRoad(cars) {
    const me = this.at, seeker = this._role === 'seeker';
    this.others ||= []; this.pool ||= [];
    this.others.length = 0; let k = 0;
    for (const c of cars) { if (c.vehicle === this.vehicle || c.alive === false || c.vehicle.wrecked) continue; this.others.push(this.spotOnRoad(c, this.pool[k] ||= {})); k++; }
    if (this.mode === 'road' && !me.main && !(Math.abs(me.u) < (this.lap.half || 18.5) + 9 && Math.abs(me.h) < 3)) { this.mode = 'off'; this.path = null; this.offSince = this.now; this.state = seeker ? 'patrol' : 'idle'; }
    else if (this.mode === 'off' && me.main && me.al > 0.5 && this.state !== 'hidden' && (this.state === 'merge' || !this.path)) { this.mode = 'road'; this.state = 'road'; this.path = null; this.laneU = null; this.turnoff = null; this.hunt = null; }
    else if (this.mode === 'off' && this.state === 'merge' && Math.abs(me.u) < (this.lap.half || 18.5) + 9 && Math.abs(me.h) < 3 && (!this.path || this.remaining < 7)) { this.mode = 'road'; this.state = 'road'; this.path = null; this.laneU = null; this.turnoff = null; }   // from a bay beside the lanes
    if (this.mode === 'off' && this.path) { // under the ramp we should be on (or on the one we should be under): look again from here
      const a = this.path[Math.min(this.pi, this.path.length - 1)], b = this.path[Math.min(this.pi + 1, this.path.length - 1)];
      this.lostT = this.py - 0.4 < Math.min(a[1], b[1]) - 1.8 || this.py - 0.4 > Math.max(a[1], b[1]) + 2.2 ? (this.lostT || 0) + THINK * H : 0;
      if (this.lostT > 0.7) { this.lostT = 0; this.path = null; this.nextPath = 0; if (this.state === 'travel') this.state = 'idle'; }
    }
    if (seeker) this.roadSeeker(cars); else this.roadHider(cars);
  }

  /** Off the main road and wanting back on it. */
  goRoad() {
    if (this.path && this.state === 'merge') return;
    if (this.now < this.nextPath) return;
    this.nextPath = this.now + 1.2;
    const nav = this.nav, i = roadNode(nav, this.px, this.py, this.pz, false);
    this.releaseClaim(); this.spot = -1;
    this.state = 'merge';
    if (i < 0) { this.stuckN = 20; return; }
    // a little further on, so that we join at speed
    let j = i;
    for (let h = 0; h < 2; h++) for (let k = nav.start[j]; k < nav.start[j + 1]; k++) if (nav.row[nav.to[k]] && nav.one[nav.via[k]] === (nav.A[nav.via[k]] === j ? 1 : -1)) { j = nav.to[k]; break; }
    this.route([nav.X[j], nav.Y[j], nav.Z[j]], false);
  }

  /** Plan to leave the road for a place off it; the slip road is taken when we get there. */
  leaveFor(pos, spot = -1) {
    const nav = this.nav; let i;
    if (spot >= 0) { nav.wayIn ||= new Int32Array(this.city.hideSpots.length).fill(-2); if (nav.wayIn[spot] === -2) nav.wayIn[spot] = roadNode(nav, pos[0], pos[1], pos[2], true); i = nav.wayIn[spot]; }
    else i = roadNode(nav, pos[0], pos[1], pos[2], true);
    if (i < 0) return false;
    this.turnoff = { pos: [pos[0], pos[1], pos[2]], spot, s: nav.S[i], u: nav.U[i] };
    return true;
  }
  /** On the way to a turn-off: right lane in time, then the path. True once we are off. */
  minding(state) {
    const T = this.turnoff; if (!T) return false;
    const d = this.onward(this.at.s, T.s);
    if (d > this.lap.LEN - 250 || (d < 10 + this.at.v * 0.45 && Math.abs(this.at.u - T.u) > 1)) { this.turnoff = null; return false; }      // missed it
    T.d = d;
    if (d < 48 + this.at.v * 0.7 && Math.abs(this.at.u - T.u) < 6.5) {
      if (T.spot >= 0) { this.releaseClaim(); this.spot = T.spot; if (!this.claimer(T.spot)) this.nav.claims.set(T.spot, this); }
      if (this.route(T.pos, false)) { this.mode = 'off'; this.state = state; this.offSince = this.now; this.turnoff = null; return true; }
      this.turnoff = null;
    }
    return false;
  }
  /** Lane likes while heading for a turn-off, and the speed for it. */
  turnPref(u) { const T = this.turnoff; return T && T.d < 520 ? -Math.abs(u - T.u) * clamp(1.6 - T.d / 420, 0.25, 1.4) * 1.5 : 0; }
  turnSpeed(want) { const T = this.turnoff; return T && T.d < 420 ? Math.min(want, 27 + Math.max(0, T.d - 90) * 0.09) : want; }

  /** Blue. */
  roadHider(cars) {
    const me = this.at, seeking = this.phase === 'seek', calm = 0.4 + 0.6 * this.skill, top = 44 + 6 * this.skill;
    this.threats.length = 0;
    let red = null, rg = 1e9, near = 1e9;
    for (const o of this.others) {
      if (o.car.team !== 'red') continue;
      const p = o.car.vehicle.position, d = Math.hypot(p.x - this.px, p.y - this.py, p.z - this.pz), g = this.way(me.s, o.s);
      if (d < 90) this.threats.push(p);
      if (d < near) near = d;
      if (Math.abs(g) < Math.abs(rg)) { rg = g; red = o; }
    }
    const honk = !!this.vehicle.honk, honked = honk && !this.wasHonk; this.wasHonk = honk;

    if (this.mode === 'off') {
      if (this.state === 'hidden') {
        this.setLights(false);
        const p = red?.car.vehicle.position, vv = red?.car.vehicle.velocity, sees = near < 60 && p && this.sees(p);
        const aimed = sees && ((this.px - p.x) * vv.x + (this.pz - p.z) * vv.z) / (near * (Math.hypot(vv.x, vv.z) || 1)) > 0.9 && Math.hypot(vv.x, vv.z) > 5;
        const danger = near < 9 || (sees && (near < 15 + 6 * this.skill || (aimed && near < 30 + 22 * this.skill)));
        this.alarm = danger ? this.alarm + THINK * H : Math.max(0, this.alarm - THINK * H * 0.5);
        if (this.alarm > this.reaction * 0.8) { this.state = 'idle'; this.fled = this.now; this.goRoad(); }
        else if (seeking && near > 70 && (this.now > this.hideUntil || (honked && this.rand() < 0.4))) { this.state = 'idle'; this.goRoad(); }
        return;
      }
      this.setLights(true);
      if (this.state === 'travel' && this.path) {
        const s = this.spot >= 0 ? this.city.hideSpots[this.spot].pos : null;
        if (near < 38 + 20 * this.skill && red && this.sees(red.car.vehicle.position)) { this.path = null; this.goRoad(); return; }
        if (s && this.remaining < 28 && this.occupied(s, cars)) { this.path = null; this.goRoad(); }
        return;
      }
      if (!this.path || this.state !== 'merge') this.goRoad();
      return;
    }

    // on the road
    this.setLights(true);
    const hot = red && red.main && (rg < 0 ? rg > -150 : rg < 60), close = red && Math.abs(rg) < 60 && red.main;
    if (this.now > this.planT || !this.plan) {
      const r = this.rand(); this.planT = this.now + 16 + this.rand() * 22;
      this.plan = !seeking ? 'run' : r < 0.44 ? 'exit' : r < 0.68 ? 'blend' : 'run';
      if (this.plan === 'exit' && !this.exitPlan(cars)) this.plan = 'run';
    }
    if (hot && this.plan === 'blend' && rg > -75) this.plan = 'run';
    if (this.turnoff && red && red.main && rg < 0 && rg > -55) this.turnoff = null;             // no use with somebody watching
    if (this.minding('travel')) return;
    let want = this.plan === 'blend' && !hot ? 30 : hot ? top + 6 : this.plan === 'run' ? top * 0.85 : top * 0.78;
    if (!seeking) want = top + 4;
    this.hurry = !seeking || (hot && rg < 0 && rg > -130) || (close && rg < 0);
    if (red && red.main && rg > 0 && rg < 80 && red.v < me.v + 4) { want = Math.min(want, Math.max(20, red.v - 6)); this.hurry = false; }   // do not run up behind one
    want = this.turnSpeed(want);
    // somebody alongside or on the bumper: stand on the brakes and let them fly past, now and then
    if (red && red.main && rg < 7 && rg > -11 && Math.abs(red.u - me.u) < 6 && this.now > this.dodgeT && me.v > 24 && this.rand() < 0.12 * calm) { this.dodgeT = this.now + 8 + this.rand() * 6; this.brakeU = this.now + 0.75; }
    this.roadWant = want; this.lineUp = null;
    const blend = this.plan === 'blend' && !hot;
    this.pickLane(cars, want, (u) => {
      let c = this.turnPref(u);
      if (blend) c -= Math.abs(u - 7) * 0.4;
      for (const o of this.others) if (o.car.team === 'red' && o.main) { const g = this.way(me.s, o.s); if (g > -75 && g < 60) c -= (1 - Math.abs(g) / 75) * Math.max(0, 9 - Math.abs(u - o.u)) * (0.5 + 0.8 * this.skill); }
      return c;
    });
  }
  /** A hide spot further on that is worth leaving the road for. */
  exitPlan(cars) {
    const spots = this.city.hideSpots, nav = this.nav; let best = -1, bs = -1e9;
    for (let k = 0; k < 14; k++) {
      const i = Math.floor(this.rand() * spots.length); if (nav.badSpot[i] > 1 || this.claimer(i) || this.occupied(spots[i].pos, cars)) continue;
      if (!this.leaveFor(spots[i].pos, i)) continue;
      const d = this.onward(this.at.s, this.turnoff.s); if (d < 160 || d > 2600) continue;
      const sc = this.rand() * 900 - d * 0.35; if (sc > bs) { bs = sc; best = i; }
    }
    this.turnoff = null; if (best < 0) return false;
    this.releaseClaim(); this.spot = best; nav.claims.set(best, this); this.planT = this.now + 90;
    return this.leaveFor(spots[best].pos, best);
  }

  /** Red. */
  roadSeeker(cars) {
    const me = this.at, top = 50 + 6 * this.skill, L = this.lap.LEN; this.setLights(true);
    // horns: every hider's place, roughly
    this.heard ||= new Map();
    for (const o of this.others) {
      if (o.car.team !== 'blue') { this.heard.delete(o.id); continue; }
      if (o.car.vehicle.honk) { const p = o.car.vehicle.position, e = 26 * (1 - this.skill); this.heard.set(o.id, { t: this.now, s: o.s + (this.rand() - 0.5) * 2 * e, u: o.u, v: Math.max(0, o.v), main: o.main, x: p.x, y: p.y, z: p.z }); }
    }
    for (const [id, h] of this.heard) if (this.now - h.t > 45 || !this.others.some((o) => o.id === id)) this.heard.delete(id);

    if (this.mode === 'off') {
      // around the yards and lanes the ordinary seeker does the looking, but it does not stay for ever
      const before = this.state;
      if (before === 'merge') { if (!this.path) { this.state = 'patrol'; this.goRoad(); } this.glance(cars); if (this.state === 'merge') return; }
      this.thinkSeeker(cars);
      if (this.state === 'chase') { this.offSince = Math.max(this.offSince, this.now - 14); const t = this.target && this.others.find((o) => o.id === this.targetId); if (t && t.main && t.v > 15 && this.now > this.nextOut) { this.nextOut = this.now + 3; this.dropTarget(); this.path = null; this.goRoad(); } return; }
      if (this.now - this.offSince > 22 || (this.spot >= 0 && Math.hypot(this.city.hideSpots[this.spot].pos[0] - this.px, this.city.hideSpots[this.spot].pos[2] - this.pz) > 200) || !this.path) { this.path = null; this.goRoad(); }
      return;
    }

    this.state = 'road';
    // who can we see
    let prey = null, pg = 0, ps = 1e9;
    for (const o of this.others) {
      if (o.car.team !== 'blue') continue;
      const g = this.way(me.s, o.s); if (g > 260 || g < -45) continue;
      const known = this.hunt?.id === o.id, tame = o.main && o.v < 37 && o.v > 18;                 // passes for one of the crowd
      if (!known && g > (tame ? 70 + 55 * this.skill : 150 + 100 * this.skill)) continue;
      if (!o.main && g > 110) continue;
      let sc = Math.abs(g) + (g < 0 ? 70 : 0) - (known ? 60 : 0); for (const [d2, id] of this.nav.chasers) if (id === o.id && d2 !== this) sc += 45;
      if (sc < ps && this.sees(o.car.vehicle.position)) { ps = sc; prey = o; pg = g; }
    }
    if (prey) { this.hunt = { id: prey.id, t: this.now, s: prey.s, u: prey.u, v: prey.v, main: prey.main, seen: true }; this.nav.chasers.set(this, prey.id); const p = prey.car.vehicle.position; this.heard.set(prey.id, { t: this.now, s: prey.s, u: prey.u, v: prey.v, main: prey.main, x: p.x, y: p.y, z: p.z }); }
    else {
      if (this.hunt?.seen) this.hunt.seen = false;
      // otherwise the best of what the horns gave away
      let bs = 1e9, pick = null, pid = null;
      for (const [id, h] of this.heard) {
        const age = this.now - h.t; let d = h.main ? this.onward(me.s, h.s + h.v * age) : this.onward(me.s, h.s - 120);
        if (d > L - 300 && h.main && this.now > this.goOn) d = (L - d) * 2 + 150;                                                       // just behind us: let it come
        let sc = d + age * 25 - (this.hunt?.id === id ? 300 : 0); for (const [d2, i2] of this.nav.chasers) if (i2 === id && d2 !== this) sc += 1300;
        if (sc < bs) { bs = sc; pick = h; pid = id; }
      }
      this.hunt = pick ? { id: pid, t: pick.t, s: pick.s + pick.v * (this.now - pick.t) * (pick.main ? 1 : 0), u: pick.u, v: pick.v, main: pick.main, h: pick } : null;
      if (pid) this.nav.chasers.set(this, pid); else this.nav.chasers.delete(this);
    }
    const Q = this.hunt; let want = top * 0.93, line = null;
    this.hurry = false;
    if (Q && !Q.main) { // parked up somewhere: take that exit
      const at = Q.h || this.heard.get(Q.id);
      if (at && (!this.turnoff || this.turnoff.id !== Q.id || this.turnoff.t !== at.t)) { if (this.leaveFor([at.x, at.y, at.z])) { this.turnoff.id = Q.id; this.turnoff.t = at.t; } }
    } else if (this.turnoff && (Q || this.turnoff.id)) this.turnoff = null;
    if (!Q && !this.turnoff && this.now > this.planT) { this.planT = this.now + 14 + this.rand() * 14; if (this.rand() < 0.5) this.checkExit(); }
    if (this.minding('search')) { this.searchLeft = 3; this.seen.x = this.path[this.path.length - 1][0]; this.seen.z = this.path[this.path.length - 1][2]; return; }
    if (Q && Q.main) {
      let g = prey ? pg : this.way(me.s, Q.s); if (g < (prey || this.now < this.goOn ? -60 : -300)) g += L;
      if (g < -4) { this.waited += THINK * H; if (this.waited > 14) { this.waited = 0; this.goOn = this.now + 45; } } else this.waited = Math.max(0, this.waited - THINK * H * 0.3);
      Q.g = g;                 // more than a little behind us is ahead, the long way round
      want = top + 5; this.hurry = g > 14 && (prey ? g < 170 : true) || (prey && g > 5);
      if (g < -4) { want = clamp((Q.v || 30) - 9 - 5 * Math.min(1, -g / 60), 20, 34); this.hurry = false; }         // overshot, or it is behind us: wait for it
      if (prey && g < 48 && g > -14) {
        const lead = clamp(g / 30, 0.1, 0.9); line = Q.u + clamp(prey.vu, -6, 6) * lead * (0.4 + 0.6 * this.skill);
        want = Q.v + clamp(g * 0.55 + 7, -6, 16); if (Math.abs(g) < 4.5) want = Q.v + g * 0.6;
      }
    }
    want = this.turnSpeed(want); this.roadWant = want; this.lineUp = line;
    this.pickLane(cars, want, (u) => {
      let c = this.turnPref(u);
      if (line !== null) c -= Math.abs(u - line) * (2.6 - Math.min(1.6, Math.abs(pg) / 30));
      else if (Q?.main && Q.g < -40) c -= Math.abs(u - 13) * 0.4;                         // wait on the slow side
      else if (Q?.main && Q.g > 0 && Q.g < 160) c -= Math.abs(u - Q.u) * 0.35;
      return c;
    }, prey?.id);
  }
  /** Just rejoining: still notice a blue car right here. */
  glance(cars) {
    for (const c of cars) { if (c.team !== 'blue' || c.alive === false) continue; const p = c.vehicle.position, d = Math.hypot(p.x - this.px, p.z - this.pz); if (d < 32 && Math.abs(p.y - this.py) < 5 && this.sees(p)) { this.state = 'patrol'; this.path = null; this.offSince = this.now - 10; return; } }
  }
  /** Nothing to go on: look into a hiding place somewhere ahead. */
  checkExit() {
    const spots = this.city.hideSpots, nav = this.nav; let best = -1, bs = 1e9;
    for (let k = 0; k < 12; k++) {
      const i = Math.floor(this.rand() * spots.length); if (nav.badSpot[i] > 1 || !this.leaveFor(spots[i].pos, i)) continue;
      const d = this.onward(this.at.s, this.turnoff.s), o = this.claimer(i); if (d < 200) continue;
      const sc = d + Math.max(0, 90 - (this.now - nav.checked[i])) * 20 + (o && o._role === 'seeker' ? 1500 : 0); if (sc < bs) { bs = sc; best = i; }
    }
    this.turnoff = null; if (best >= 0) this.leaveFor(spots[best].pos, best);
  }

  /** Back on the hard shoulder, facing the right way, where nobody is. */
  rescueRoad(cars) {
    const me = this.at, L = this.lap;
    if (this.mode === 'off' && Math.abs(me.u) > (L.half || 18.5) + 5 && this.state !== 'merge') return false;       // in a yard the ordinary way will do
    for (const c of cars) if (c.vehicle !== this.vehicle && c.alive !== false && c.vehicle.position.distanceTo && c.vehicle.position.distanceTo(this.vehicle.position) < 45 && this.stuckN < 14) return true;
    for (let k = 0; k < 24; k++) {
      const s = me.s + 14 + k * 9, u = (k % 2 ? -1 : 1) * ((L.half || 18.5) + 1.7); if (this.solid(s, u)) continue;
      const f = L.frame(s, this.fr), x = f.x + f.rx * u, y = f.y + (f.bank || 0) * u, z = f.z + f.rz * u;
      if (cars.some((c) => c.vehicle !== this.vehicle && Math.hypot(c.vehicle.position.x - x, c.vehicle.position.z - z) < 9)) continue;
      if (this.rolling().some((o) => Math.abs(this.way(s, o.s)) < 14 && Math.abs(o.u - u) < 3)) continue;
      const up = this.hit(x, y + 0.6, z, f.tx, 0, f.tz, 10); if (up) continue;
      this.vehicle.respawn?.([x, y + 0.1, z], Math.atan2(-f.tx, -f.tz), { keepDamage: true });
      this.stuckN = 0; this.path = null; this.mode = 'road'; this.state = 'road'; this.laneU = null; this.turnoff = null; this.locS = undefined; return true;
    }
    return false;
  }

  /* ---------------------------------------------------------------- odds and ends */

  hold(inp) {
    const s = this.speed || 0;
    if (s > 0.7) inp.throttle = -clamp(s * 0.3, 0.3, 1);
    else if (s < -0.7) inp.throttle = clamp(-s * 0.3, 0.3, 1);
    inp.steer = 0;
    inp.drift = Math.abs(s) <= 0.7;                                // handbrake
  }

  /** Level out in the air: nose along the flight path, wheels down. Inputs ask for a turn rate, the car damps itself. */
  fly(inp) {
    const q = this.vehicle.quaternion, vel = this.vehicle.velocity;
    const ry = 2 * (q.x * q.y + q.w * q.z);                        // right side up = rolled left
    const nose = clamp(vel.y / Math.max(10, Math.hypot(vel.x, vel.z)), -0.45, 0.25);
    const pe = this.fy - nose;
    if (this.upy < 0) inp.roll = ry < 0 ? -1 : 1;                  // on its back: keep rolling the short way
    else {
      if (Math.abs(pe) > 0.14) inp.pitch = clamp(pe * 0.7, -1, 1);
      if (Math.abs(ry) > 0.12) inp.roll = clamp(ry * 0.8, -1, 1);
    }
  }

  unflip(dt) {
    if (this.upy > 0.35 || Math.abs(this.speed) > 4) { this.flipT = 0; return; }
    this.flipT += dt;
    if (this.flipT > 1.8) { this.flipT = 0; this.vehicle.recover?.(); }
  }

  /* ---------------------------------------------------------------- bridges and moving hazards */

  /** Extra route cost of an edge that would be shut when we get there. */
  gateCost(e, gone) {
    const t = this.clock + gone / 17;
    if (this.city.edgeOpen(e, t)) return 0;
    const w = this.city.nextOpen?.(e, t);
    return 25 + (Number.isFinite(w) ? w : 15) * 13;
  }
  mayCross(e, dist, v, eager) {
    const map = this.city;
    if (eager && this.skill > 0.62 && v > 19) return true;                       // bold drivers take the jump
    const t = this.clock + dist / Math.max(v, 7);
    return map.edgeOpen(e, t) && map.edgeOpen(e, t + 1.6) && (dist > 16 || map.edgeOpen(e, this.clock));
  }

  /** Nothing to drive on ahead (quayside, pier end, drained canal), or the far side of the map's edge: stop short of it. */
  mindTheEdge(inp) {
    if (this.track || this.leap || this.backT > 0) return;
    const v = this.speed, map = this.city, off = this.now < this.shyT;
    // keeping to the line at the right pace: the planned road knows where the quay ends
    const steady = this.path && this.ledge && v < this.allowed + 3;
    if (this.tick % 5 === 0 && v > 2.5 && !this.turning && !steady) {
      const vel = this.vehicle.velocity, h = Math.hypot(vel.x, vel.z) || 1, d = 3.2 + v * v / 26 + v * 0.12, r = this.ray;
      let bad = false;
      for (let k = 1; k <= 2 && !bad; k++) {
        const x = this.px + vel.x / h * d * k / 2, z = this.pz + vel.z / h * d * k / 2;
        r.origin.x = x; r.origin.y = this.py + 1.2; r.origin.z = z; r.dir.x = 0; r.dir.y = -1; r.dir.z = 0;
        const g = this.ctx.physics.castRay(r, 9, true, undefined, GROUPS.rayWorld), y = g ? this.py + 1.2 - g.timeOfImpact : this.py - 9;
        // ramps and steps on a planned road are expected; a drop of more than a car's height off it is not, and water never is
        const next = this.path?.[Math.min(this.pi + 1, this.path.length - 1)], down = next && next[1] < this.py - 1.6;
        if (map.outOfBounds?.(x, y + 0.2, z) || (!down && y < this.py - 2.6 - d * 0.22)) bad = true;
      }
      if (bad) { // a path round it, if there is one, instead of the straight line
        this.shyT = this.now + 0.45; this.noDirectT = this.now + 2.2; this.nextPath = 0;
        if (this.state === 'chase') this.goSeen(); 
      }
    }
    if (this.now < this.shyT && (off || v > 2.5) && v > 1) { inp.throttle = -1; inp.boost = false; inp.drift = false; }
  }

  /** Buses, the wrecking ball, sweeping arms: brake for what will cross our nose, steer round the rest. */
  avoidHazards(inp) {
    const list = this.city.hazards;
    if (!list || !list.length || this.backT > 0) return;
    const vel = this.vehicle.velocity, v = Math.max(0, this.speed);
    for (let i = 0; i < list.length; i++) {
      const z = list[i], p = z.position;
      if (!p || z.kind === 'bridge') continue;
      const dx = p.x - this.px, dz = p.z - this.pz;
      const r = z.kind === 'bus' ? 2.1 : z.kind === 'train' ? Math.min(z.radius || 3, 6) : Math.min(z.radius || 1.5, 4.5);
      if (Math.abs(p.y - this.py) > r + 3 || dx * dx + dz * dz > 75 * 75) continue;
      const ahead = dx * this.fx + dz * this.fz;
      if (ahead < -r) continue;
      const hv = z.velocity, rx = (hv ? hv.x : 0) - vel.x, rz = (hv ? hv.z : 0) - vel.z, r2 = rx * rx + rz * rz;
      if (r2 < 4) continue;
      const t = -(dx * rx + dz * rz) / r2;                       // time of closest approach
      if (t < 0 || t > 2.3) continue;
      const mx = dx + rx * t, mz = dz + rz * t, room = r + 1.7;
      if (mx * mx + mz * mz > room * room) continue;
      const side = mz * this.fx - mx * this.fz, cross = hv ? Math.abs(hv.x * -this.fz + hv.z * this.fx) : 0;
      if (cross > 2.5 && ahead > r && v > 1.5 && t > 0.25) { inp.throttle = Math.min(inp.throttle, v > 4 ? -1 : -0.3); this.holdUntil = this.now + 0.6; }
      inp.steer = clamp(inp.steer + (side > 0 ? -1 : 1) * 0.6 * (1 - t / 2.8), -1, 1);
      inp.boost = false;
      return;
    }
  }

  /* ---------------------------------------------------------------- speedway */

  /** Where a point is on the lap: this.lapS (metres), this.lapOff (+ = right of racing direction). */
  onLap(x, z, hint) {
    const T = this.track, n = T.n;
    let best = 1e9, bi = 0, bt = 0;
    const a = hint >= 0 ? hint - 6 : 0, b = hint >= 0 ? hint + 7 : n;
    for (let k = a; k < b; k++) {
      const i = ((k % n) + n) % n, j = (i + 1) % n;
      const ux = T.X[j] - T.X[i], uz = T.Z[j] - T.Z[i];
      const t = clamp(((x - T.X[i]) * ux + (z - T.Z[i]) * uz) / (ux * ux + uz * uz || 1), 0, 1);
      const ex = T.X[i] + ux * t - x, ez = T.Z[i] + uz * t - z, d = ex * ex + ez * ez;
      if (d < best) { best = d; bi = i; bt = t; }
    }
    if (hint >= 0 && best > 35 * 35) return this.onLap(x, z, -1);
    const j = (bi + 1) % n, l = T.at[bi + 1] - T.at[bi] || 1, ux = (T.X[j] - T.X[bi]) / l, uz = (T.Z[j] - T.Z[bi]) / l;
    lapOut.i = bi; lapOut.s = T.at[bi] + l * bt; lapOut.off = -(x - T.X[bi]) * uz + (z - T.Z[bi]) * ux; lapOut.d = Math.sqrt(best); lapOut.ux = ux; lapOut.uz = uz;
    return lapOut;
  }
  lapPoint(s, off, out) {
    const T = this.track;
    s = ((s % T.len) + T.len) % T.len;
    let lo = 0, hi = T.n - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (T.at[m] <= s) lo = m; else hi = m - 1; }
    const j = (lo + 1) % T.n, l = T.at[lo + 1] - T.at[lo] || 1, k = (s - T.at[lo]) / l, ux = (T.X[j] - T.X[lo]) / l, uz = (T.Z[j] - T.Z[lo]) / l;
    out[0] = T.X[lo] + ux * l * k - uz * off; out[1] = T.Y[lo] + (T.Y[j] - T.Y[lo]) * k; out[2] = T.Z[lo] + uz * l * k + ux * off;
    out[3] = T.V[lo];
    return out;
  }

  /** Blue on the speedway: laps, lanes, brake tests, and a leap across the infield when it gets tight. */
  thinkRacer(cars) {
    if (this.leap) return;
    const L = this.track.len, me = this.onLap(this.px, this.pz, this.lapI);
    this.lapI = me.i;
    const s = me.s, off = me.off, away = me.d;
    let red = null, rd = 1e9;
    this.threats.length = 0;
    for (const c of cars) {
      if (c.team !== 'red' || c.alive === false || c.vehicle.wrecked) continue;
      const p = c.vehicle.position, d = Math.hypot(p.x - this.px, p.z - this.pz);
      if (d < rd) { rd = d; red = c; }
      if (d < 130) this.threats.push(p);
    }
    let gap = 1e9, side = 0, closing = 0;
    if (red) {
      const p = red.vehicle.position, rv = red.vehicle.velocity, o = this.onLap(p.x, p.z, -1);
      gap = ((((o.s - s) * this.dir) % L) + L * 1.5) % L - L / 2;               // + = in front of me, - = behind
      side = (o.off - off) * this.dir;
      const vv = this.vehicle.velocity;
      closing = -((p.x - this.px) * (rv.x - vv.x) + (p.z - this.pz) * (rv.z - vv.z)) / (rd || 1);
    }
    if (this.state === 'dash') {
      if (this.path && this.remaining > 12 && !(away < 6 && this.remaining < 45)) {
        // a red car cutting us off: turn for a stretch of track it does not cover
        const a = this.path[Math.min(this.pi + 2, this.path.length - 1)];
        if (red && rd < 75 && closing > 4 && this.now > this.nextPath && this.vehicle.grounded && !this.nav.jump[this.path.edges[this.pi]]) {
          const p = red.vehicle.position;
          if ((a[0] - this.px) * (p.x - this.px) + (a[2] - this.pz) * (p.z - this.pz) > 0) {
            this.nextPath = this.now + 1.1;
            let bx = -1e9, k = -1;
            for (let i = 0; i < 12; i++) {
              const q = this.lapPoint((i + this.rand()) * L / 12, 0, lp), dx = q[0] - this.px, dz = q[2] - this.pz, d = Math.hypot(dx, dz) || 1;
              const score = -(dx * (p.x - this.px) + dz * (p.z - this.pz)) / (d * rd) * 60 + (dx * this.fx + dz * this.fz) / d * 45 - Math.abs(d - 130) * 0.15 + (this.fairWay(cars, q[0], q[2]) ? 40 : 0);
              if (score > bx) { bx = score; k = i; lp2[0] = q[0]; lp2[1] = q[1]; lp2[2] = q[2]; }
            }
            if (k >= 0) this.route([lp2[0], lp2[1], lp2[2]], true);
          }
        }
        return;
      }
      this.state = 'race'; this.path = null; this.lane = this.laneTo = clamp(off, -5, 5);
      // carry on whichever way leads away from the nearest red car
      const along_ = this.fx * me.ux + this.fz * me.uz;
      this.dir = red && rd < 160 ? (gap * this.dir > 0 ? -1 : 1) : along_ >= 0 ? 1 : -1;
      return;
    }
    if (this.state !== 'race') { this.state = 'race'; this.dir = this.dir || 1; this.laneTo = clamp(off, -5, 5); this.lane = this.laneTo; }
    if (away > 17) { // off the racing surface: find the way back on
      if (!this.path && this.now > this.nextPath) { this.nextPath = this.now + 2; this.lapPoint(s + this.dir * 70, 0, lp); this.route([lp[0], lp[1], lp[2]], true); }
      return;
    }
    this.path = null;
    if (this.rand() < 0.06) this.laneTo = (this.rand() - 0.5) * 10;             // a slow weave, harder to line up
    // a ramp coming up: the best way to lose someone, and good fun the rest of the time
    if (this.now > this.leapAt && this.rand() < (red && gap < 0 && rd < 80 ? 0.75 : 0.03) && this.tryLeap(cars)) return;
    if (!red) return;
    const calm = 0.4 + 0.6 * this.skill;
    if (gap > 0 && gap < 150 && closing > 5) {
      // oncoming: go to the open side, and late enough that it cannot follow
      if (rd < 26 && this.rand() < 0.5) this.laneTo = clamp(off + (side * this.dir > 0 ? -1 : 1) * 8, -8, 8);
      else if (gap < 40 + 45 * calm) this.laneTo = clamp((side * this.dir > 0 ? -1 : 1) * 6.5, -6.5, 6.5);
      if (gap > 75 && this.rand() < 0.07 * calm) { this.dir = -this.dir; this.nextDash = Math.max(this.nextDash, this.now + 4); return; }
    } else if (gap < 0 && gap > -11 && Math.abs(side) < 2.4 && closing > 3 && this.now > this.brakeT + 5 && this.rand() < 0.3 * calm) {
      this.brakeT = this.now + 0.55; this.laneTo = clamp(off + (off > 0 ? -7 : 7), -6.5, 6.5);       // brake test and dive aside
    } else if (gap < 0 && gap > -26 && this.rand() < 0.35) this.laneTo = clamp((side * this.dir > 0 ? -1 : 1) * (3 + this.rand() * 3.5), -6.5, 6.5);
    if (this.now > this.nextDash && rd < 110) {
      this.nextDash = this.now + 12 + this.rand() * 14;
      this.lapPoint(s + L * 0.5 + (this.rand() - 0.5) * 160, 0, lp);
      if (this.fairWay(cars, lp[0], lp[2])) { if (this.route([lp[0], lp[1], lp[2]], true)) this.state = 'dash'; }
      else this.nextDash = this.now + 1.5;
    }
  }

  /**
   * Commit to a jump (map.leaps) if one starts just ahead, roughly where we are pointing, with speed and boost in hand.
   * far(leap) may refuse one that does not lead anywhere useful.
   */
  tryLeap(cars, far) {
    const list = this.city.leaps, v = this.speed;
    if (!list || v < 20 || !this.vehicle.grounded || this.vehicle.damage > 0.75) return false;
    for (const l of list) {
      const big = l.minSpeed > 40;
      if (this.vehicle.boostFuel < (big ? 0.5 : 0.22) || (big && this.vehicle.damage > 0.45)) continue;
      const a = l.approach, e = a[0], f = a[1], d = Math.hypot(e[0] - this.px, e[2] - this.pz);
      if (d < 14 || d > 95 || Math.abs(this.angleTo(e[0], e[2])) > 0.5) continue;
      const ux = f[0] - e[0], uz = f[2] - e[2];
      if ((ux * (e[0] - this.px) + uz * (e[2] - this.pz)) / (Math.hypot(ux, uz) * d) < 0.76) continue;
      if (far && !far(l)) continue;
      if (this._role === 'hider' && !this.fairWay(cars, l.land[0], l.land[2])) continue;
      if (!this.clear(this.px, this.py + 0.8, this.pz, e[0], e[1] + 1.4, e[2])) continue;
      this.startLeap(l);
      return true;
    }
    return false;
  }
  startLeap(l) {
    // one line: where we are, up the approach, over the gap, down the far side
    const pts = [[this.px, this.py - 0.5, this.pz], ...l.approach, ...l.exit], n = pts.length, at = [0];
    for (let i = 1; i < n; i++) at.push(at[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][2] - pts[i - 1][2]));
    const lip = l.approach.length, base = l.approach[0][1];
    let foot = lip;
    while (foot > 1 && pts[foot][1] > base + 0.35) foot--;
    let end = lip + 1;
    while (end < n - 1 && pts[end][1] > base + 0.35) end++;
    this.leap = { l, pts, at, i: 0, lip, foot: at[foot], end: Math.min(n - 1, end + 1), big: l.minSpeed > 40, since: this.now, flew: false };
    this.path = null; this.state = 'leap'; this.stuckT = 0;
  }
  endLeap(why) {
    if (!this.leap) return;
    if (why) this.leapLog[why]++;
    else if (this.leap.flew) this.leapLog.short++;
    this.leap = null; this.path = null; this.nextPath = 0; this.lapI = -1; this.leapAt = this.now + (why === 'aborted' ? 5 : 14); this.nextDash = this.now + 14;
    this.state = this._role === 'hider' ? 'race' : 'patrol';
    if (this.track) { // carry on the way the nose points
      const o = this.onLap(this.px, this.pz, -1);
      this.dir = o.ux * this.fx + o.uz * this.fz >= 0 ? 1 : -1; this.lane = this.laneTo = clamp(o.off, -6, 6);
    }
  }

  /** On the ground during a jump run. Returns true while there is still room to swerve. */
  driveLeap(inp) {
    const J = this.leap, P = J.pts, n = P.length, v = Math.max(0, this.speed);
    let bi = J.i, bt = 0, bd = 1e9;
    for (let i = J.i; i < Math.min(J.i + 3, n - 1); i++) {
      if (i === J.lip && !J.flew) break;                                    // the gap itself is only passed by flying
      const a = P[i], b = P[i + 1], ux = b[0] - a[0], uz = b[2] - a[2];
      const t = clamp(((this.px - a[0]) * ux + (this.pz - a[2]) * uz) / (ux * ux + uz * uz || 1), 0, 1);
      const d = Math.hypot(a[0] + ux * t - this.px, a[2] + uz * t - this.pz);
      if (d < bd) { bd = d; bi = i; bt = t; }
    }
    J.i = bi;
    const s = J.at[bi] + (J.at[bi + 1] - J.at[bi]) * bt, foot = J.foot - s;
    const aim = (d) => {
      let i = bi;
      while (i < n - 2 && J.at[i + 1] < d) i++;
      const k = clamp((d - J.at[i]) / (J.at[i + 1] - J.at[i] || 1), 0, 1);
      lp[0] = P[i][0] + (P[i + 1][0] - P[i][0]) * k; lp[1] = P[i][1] + (P[i + 1][1] - P[i][1]) * k; lp[2] = P[i][2] + (P[i + 1][2] - P[i][2]) * k;
      return lp;
    };
    if (J.flew) { // down again: run out along the exit
      const q = P[J.lip + 1];
      if (this.py < q[1] - 3 && s < J.at[J.lip + 1] + 6) { this.endLeap(); return false; }        // dropped in the gap
      if (!J.landed) { J.landed = true; this.leapLog.cleared++; }
      if (J.i >= J.end || this.now > J.down + 5) { J.flew = false; this.endLeap(); return false; }
      const a = aim(s + clamp(8 + 0.5 * v, 10, 32));
      this.runTo(inp, a[0], a[2], this.topSpeed);
      return false;
    }
    const goal = J.big ? 51 : 39.5, need = J.l.minSpeed;
    let want = goal;
    if (!J.big && foot > 28) want = foot > 122 ? 34 : 26.5;                  // a long bend leads to the cuts: tidy in, boost out
    const a = aim(s + clamp(6 + 0.42 * v, 8, 26));
    const ang = Math.abs(this.angleTo(a[0], a[2]));
    if (foot > 0) {
      const push = this.vehicle.boostFuel > 0.12 ? (J.big ? 11 : 14) : 3.5, reach = Math.sqrt(v * v + 2 * push * foot);
      // off to one side: of the bend while still in it, then of the ramp itself
      const g = P[J.lip], h = P[J.lip - 1], rx = g[0] - h[0], rz = g[2] - h[2];
      const wide = foot > 18 ? bd : Math.abs((this.px - g[0]) * rz - (this.pz - g[2]) * rx) / (Math.hypot(rx, rz) || 1);
      const last = foot < v * v / 26 + 14;                                  // the last chance to stop before the ramp
      if (this.now > J.since + 12 || (last && (reach < need - 0.5 || wide > (foot > 18 ? 5 : foot > 7 ? 3 : 2.4) || ang > (foot > 18 ? 0.85 : foot > 7 ? 0.5 : 0.32))) || bd > 16) { this.endLeap('aborted'); this.brakeT = this.now + 0.8; inp.throttle = -1; return false; }
    } else if (v < need * 0.55) { this.endLeap('aborted'); return false; }
    this.runTo(inp, a[0], a[2], want);
    if (v < goal - 1 && ang < (J.big ? 0.16 : 0.24) && foot < (J.big ? 85 : 30)) inp.boost = true;
    this.remaining = 999;
    return foot > 55;
  }
  runTo(inp, x, z, want) {
    const w = this.whisk, a = w[0], b = w[1], c = w[2], wander = this.wander;
    w[0] = w[1] = w[2] = 1; this.wander = 0;                                // the line is known to be clear; ramp flanks must not push us off it
    this.steerTo(inp, x, z, want);
    w[0] = a; w[1] = b; w[2] = c; this.wander = wander;
  }
  leapAir(inp) {
    const J = this.leap;
    if (!J.flew) {
      const s = Math.hypot(this.px - J.l.lip[0], this.pz - J.l.lip[2]);
      if (J.i < J.lip - 2 || s > 25) return;                                // a hop on the way there does not count
      J.flew = true; J.down = this.now + 4; J.i = J.lip; this.leapLog.tried++;
    }
    const a = J.pts[Math.min(J.lip + 3, J.pts.length - 1)], yaw = this.angleTo(a[0], a[2]);
    if (Math.abs(yaw) < 1.2 && Math.abs(yaw) > 0.03) inp.steer = clamp(yaw * 0.6, -0.5, 0.5);
  }

  /** No red car sits near the straight line to a place. */
  fairWay(cars, x, z) {
    const ux = x - this.px, uz = z - this.pz, l2 = ux * ux + uz * uz || 1;
    for (const c of cars) {
      if (c.team !== 'red' || c.alive === false || c.vehicle.wrecked) continue;
      const p = c.vehicle.position, t = clamp(((p.x - this.px) * ux + (p.z - this.pz) * uz) / l2, 0, 1.1);
      if (t > 0.08 && Math.hypot(this.px + ux * t - p.x, this.pz + uz * t - p.z) < 62) return false;
    }
    return true;
  }

  race(inp) {
    const v = Math.max(0, this.speed), me = this.onLap(this.px, this.pz, this.lapI);
    this.lapI = me.i;
    this.lane += clamp(this.laneTo - this.lane, -0.17, 0.17);
    const look = clamp(9 + 0.55 * v, 11, 34);
    this.lapPoint(me.s + this.dir * look, this.lane, lp);
    let want = Math.min(this.topSpeed * 1.05, lp[3]);
    this.lapPoint(me.s + this.dir * (look + v * 1.2), 0, lp2);
    want = Math.min(want, lp2[3] + 3);
    if (this.now < this.brakeT) want = Math.max(8, v - 14);
    this.remaining = 999;
    this.steerTo(inp, lp[0], lp[2], want);
    const near_ = this.threats.length > 0, f = this.vehicle.boostFuel;
    if (near_ && this.now > this.brakeT && v > 14 && want > 30 && Math.abs(this.angleTo(lp[0], lp[2])) < 0.16 && this.whisk[1] > 0.95 && f > (this.boostHold ? 0.04 : 0.4)) { inp.boost = true; this.boostHold = 1; } else this.boostHold = 0;
  }

  /** Red on the speedway: everyone can see the cars out there, so it is about angles. */
  thinkHunter(cars) {
    this.setLights(true);
    const S = this.seen, T = this.track;
    // a catch is worth a victory cruise: gives everyone else a moment to regroup
    if (this.targetId !== null && this.target && (this.target.team !== 'blue' || this.target.vehicle.wrecked || this.target.vehicle.exploding)) {
      const p = this.target.vehicle.position;
      if (Math.hypot(p.x - this.px, p.z - this.pz) < 90) this.rest = this.now + 8 - 3 * this.skill;
      this.dropTarget(); this.path = null; this.state = 'patrol';
    }
    if (this.leap) return;
    if (this.now < this.rest) { if (!this.path || this.remaining < 15) { this.lapPoint(this.onLap(this.px, this.pz, -1).s + 160, 0, lp); this.route([lp[0], lp[1], lp[2]], false); } return; }
    let best = null, bs = 1e9, bd = 0;
    for (const c of cars) {
      if (c.team !== 'blue' || c.alive === false || c.vehicle.wrecked) continue;
      const p = c.vehicle.position, d = Math.hypot(p.x - this.px, p.z - this.pz);
      let rank = d * (c.id === this.targetId ? 0.6 : 1);
      if (c.id !== this.targetId) for (const [o, id] of this.nav.chasers) if (id === c.id && o !== this) rank += 45;
      if (rank < bs) { bs = rank; best = c; bd = d; }
    }
    if (!best) { this.dropTarget(); this.state = 'patrol'; if (!this.path || this.remaining < 15) { this.lapPoint(this.rand() * T.len, 0, lp); this.route([lp[0], lp[1], lp[2]], false); } return; }
    if (this.targetId !== best.id) { this.path = null; this.nextPath = this.now + this.reaction * 0.5; }
    this.target = best; this.targetId = best.id; this.nav.chasers.set(this, best.id); this.state = 'chase';
    const p = best.vehicle.position, vel = best.vehicle.velocity;
    // nobody can hold a perfect line for ever: aim wanders, and a long fruitless chase earns a breather
    if (this.rand() < 0.3) this.aimErr = (this.rand() - 0.5) * 2 * (9 - 4.5 * this.skill);
    this.pursuit = bd < 70 ? this.pursuit + THINK * H : Math.max(0, this.pursuit - 0.1);
    if (this.pursuit > 5 + 5 * this.skill) { this.pursuit = 0; this.tired = this.now + 5.5 - 2 * this.skill; }
    if (bd < 62 && this.sees(p)) { S.t = this.now; S.x = p.x; S.y = p.y; S.z = p.z; S.vx = vel.x; S.vz = vel.z; if (this.canCharge()) return; }
    // a bold driver flies across when the prey is on the far side
    if (this.skill > 0.45 && bd > 110 && this.now > this.leapAt && this.rand() < 0.5 &&
        this.tryLeap(cars, (l) => { const e = l.exit[l.exit.length - 1]; return Math.hypot(e[0] - p.x, e[2] - p.z) < bd * 0.8; })) return;
    if (this.path && this.now < this.nextPath && this.remaining > 12) return;
    if (this.now < this.nextPath && !this.path) return;
    // meet it where it is going to be; a hasty driver just follows
    if (this.rand() > 0.08 + 0.38 * this.skill) {
      this.nextPath = this.now + 1.6 + this.rand();
      this.route([p.x + vel.x * 0.6, p.y, p.z + vel.z * 0.6], false);
      return;
    }
    const o = this.onLap(p.x, p.z, -1), sp = Math.hypot(vel.x, vel.z), mine = this.topSpeed * 0.95;
    if (o.d < 20) {
      const s = o.s, way = vel.x * o.ux + vel.z * o.uz >= 0 ? 1 : -1;
      let j = 0;
      for (; j < 14; j++) {
        this.lapPoint(s + way * j * 45, 0, lp);
        if (Math.hypot(lp[0] - this.px, lp[2] - this.pz) * 1.22 / mine < (j * 45) / Math.max(12, sp) + 0.4 + (1 - this.skill) * 1.2) break;
      }
    } else { lp[0] = p.x + vel.x * 1.2; lp[1] = p.y; lp[2] = p.z + vel.z * 1.2; }
    this.nextPath = this.now + 1.1 + this.rand() * 0.9;
    this.route([lp[0], lp[1], lp[2]], false);
  }

  dodge(inp, cars) {
    const v = Math.max(0, this.speed);
    if (v < 3 || this.backT > 0) return;
    for (let i = 0; i < cars.length; i++) {
      const c = cars[i];
      if (c.vehicle === this.vehicle || c.alive === false || c.id === this.targetId) continue;
      if (this._role === 'seeker' && c.team === 'blue') continue;
      const p = c.vehicle.position;
      const dx = p.x - this.px, dz = p.z - this.pz;
      const ahead = dx * this.fx + dz * this.fz;
      if (ahead < 0.5 || ahead > 5 + 0.7 * v || Math.abs(p.y - this.py) > 2) continue;
      const side = dz * this.fx - dx * this.fz;                    // + = it is on my right
      if (Math.abs(side) > 2.3) continue;
      const u = 1 - ahead / (5 + 0.7 * v);
      inp.steer = clamp(inp.steer + (side > 0 ? -1 : 1) * (0.25 + 0.5 * u), -1, 1);
      const ov = c.vehicle.velocity;
      const closing = v - (ov.x * this.fx + ov.z * this.fz);
      if (closing > 3 && ahead < 5 + closing * 0.6) inp.throttle = Math.min(inp.throttle, 0.1 - u);
      inp.boost = false;
      return;
    }
  }

  watchStuck(inp, dt, cars) {
    const v = this.vehicle;
    if (this.waiting || this.now < this.holdUntil) { this.stuckT = this.ancT = 0; return; }
    // Shuffling about without getting anywhere is stuck too.
    if (Math.hypot(this.px - this.ancX, this.pz - this.ancZ) > 6 || !this.path) { this.ancX = this.px; this.ancZ = this.pz; this.ancT = 0; }
    else if ((this.ancT += dt) > 5) {
      this.ancT = 0;
      if (this.state === 'travel' && this.remaining < 14) { this.park(inp); return; }
      this.stuckN = Math.max(this.stuckN, 2); this.stuckX = this.px; this.stuckZ = this.pz; this.stuckT = 9;
    }
    if (this.backT > 0 || v.repairing > 0) return;
    if (Math.abs(inp.throttle) > 0.2 && Math.abs(this.speed) < 0.9 && Math.abs(v.angularVelocity?.y || 0) < 0.6) this.stuckT += dt;
    else this.stuckT = Math.max(0, this.stuckT - dt * 2);
    if (this.stuckT < 0.8) return;
    this.stuckT = 0;
    const moved = Math.hypot(this.px - this.stuckX, this.pz - this.stuckZ);
    if (moved > 10) this.stuckN = 0;
    if (this.stuckN === 0) { this.stuckX = this.px; this.stuckZ = this.pz; }
    const n = ++this.stuckN;
    if (this.state === 'travel' && this.remaining < 7) { this.park(inp); return; }   // close enough to call it hidden
    this.noDirectT = this.now + 2.5;
    let ang = 0;
    if (this.path) { const p = this.path[Math.min(this.pi + 1, this.path.length - 1)]; ang = this.angleTo(p[0], p[2]); }
    // back out if we were pushing forward, pull forward if we were reversing
    this.backDir = inp.throttle > 0 ? -1 : 1;
    this.backSteer = (n % 3 === 0 ? 1 : -1) * (Math.sign(ang) || 1) * (this.backDir < 0 ? 1 : -1);
    this.backT = 1.9 + Math.min(n, 4) * 0.25; this.backX = this.px; this.backZ = this.pz; this.backGo = 2.8 + this.rand() + Math.min(n, 4) * 0.7;
    this.turning = false;
    if (n >= 3 && this.path) {
      if (this.spot >= 0 && this.remaining < 25) this.nav.badSpot[this.spot]++;       // nobody gets in there
      const e = this.path.edges[Math.min(this.pi, this.path.edges.length - 1)];
      if (e >= 0) this.blocked.set(e, 250);
      if (this.blocked.size > 6) this.blocked.delete(this.blocked.keys().next().value);
      this.path = null; if (this._role === 'seeker') this.spot = -1; else if (this.state === 'travel') this.state = 'idle';
    }
    if (n === 4) v.recover?.();
    if (n >= 6) this.rescue(cars);
  }

  /** Whatever the reason: a bot that wants to be somewhere and has not left a 5 m circle for 6 s is put back on the road. */
  pinned(dt, cars) {
    if (this.waiting || this.state === 'hidden' || this.vehicle.frozen || Math.hypot(this.px - this.pinX, this.pz - this.pinZ) > 5) { this.pinX = this.px; this.pinZ = this.pz; this.pinT = 0; return false; }
    if ((this.pinT += dt) < 5.5) return false;
    let close = 1e9;
    for (const c of cars) if (c.vehicle !== this.vehicle && c.alive !== false) { const p = c.vehicle.position; close = Math.min(close, Math.hypot(p.x - this.px, p.z - this.pz)); }
    if (this.state === 'chase' && close < 9 && this.pinT < 9) return false;      // it is busy ramming somebody
    if (close < 60 && this.pinT < 8.5) return false;             // not in front of somebody, if it can still sort itself out
    this.pinT = 0; this.stuckN = 20; this.rescue(cars, true);
    return true;
  }

  backOut(inp, dt) {
    this.backT -= dt;
    if (Math.hypot(this.px - this.backX, this.pz - this.backZ) > this.backGo) { this.backT = 0; this.shoveT = 0; }     // far enough for a second run at it
    inp.throttle = 0.85 * this.backDir; inp.steer = this.backSteer;
    if (Math.abs(this.speed) < 0.5) this.shoveT += dt; else this.shoveT = 0;
    if (this.shoveT > 0.55) { this.shoveT = 0; this.backDir = -this.backDir; this.backSteer = -this.backSteer; }
  }

  /** Last resort, only when nobody can be looking: put the car back on the road. */
  rescue(cars, move = false) {
    if (this.lap && this.rescueRoad(cars)) return;
    for (const c of cars) {
      if (c.vehicle === this.vehicle || c.alive === false) continue;
      const p = c.vehicle.position;
      if (Math.hypot(p.x - this.px, p.z - this.pz) < 45 && this.stuckN < 14) return;
    }
    const nav = this.nav, e = nearestEdge(nav, this.px, this.py, this.pz, null, reach);
    if (!(e.e >= 0)) return;
    const a = nav.A[e.e], b = nav.B[e.e];
    if (move) { // not back into the very same corner: along to the end of that road, whichever is free
      for (const i of Math.hypot(nav.X[a] - this.px, nav.Z[a] - this.pz) > Math.hypot(nav.X[b] - this.px, nav.Z[b] - this.pz) ? [a, b] : [b, a]) {
        if (nav.badNode[i] || nav.toll[e.e] || cars.some((c) => c.vehicle !== this.vehicle && Math.hypot(c.vehicle.position.x - nav.X[i], c.vehicle.position.z - nav.Z[i]) < 6)) continue;
        e.x = nav.X[i]; e.y = nav.Y[i]; e.z = nav.Z[i]; break;
      }
    }
    const yaw = Math.atan2(-(nav.X[b] - nav.X[a]), -(nav.Z[b] - nav.Z[a]));
    this.vehicle.respawn?.([e.x, e.y + 0.1, e.z], yaw, { keepDamage: true });
    this.stuckN = 0; this.path = null;
    if (this.state !== 'patrol') this.state = this._role === 'hider' ? 'idle' : 'patrol';
  }
}
