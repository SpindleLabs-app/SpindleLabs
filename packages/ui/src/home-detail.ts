// The home screen's turning picture of a big build (Ben, 2026-12-11: the robot arm "looks a bit funny"): its edges and
// triangles brought down to what the picture can draw without losing the shape. Before this, edges past the cap were cut
// by keeping every n-th segment, which broke each curved edge (dozens of short segments) into scattered dots and left
// stray long lines, and a body past the triangle cap was not painted at all, so nothing hid the lines behind it.
//
// Edges: the segments are joined into chains where exactly two meet, each chain is straightened where it bends less than
// a tolerance (Douglas–Peucker), and only then, when still too many, whole chains are left out, the shortest first: a
// bolt's circle goes, never half of the arm's outline.
// Triangles: corners closer than a grid cell are merged into one of them (vertex clustering, Rossignac and Borrel's idea,
// written here from the description), the triangles that lose their area dropped; the cell grows until the triangles fit.
// Both work on a fitted shape (radius 1), so the tolerances are fractions of the picture's size. All pure.

/** A body's surface: corner points (x y z) and triangles (three corner numbers each). */
export interface Mesh {
  positions: ArrayLike<number>;
  indices: ArrayLike<number>;
}

/** The first straightening tolerance (shape radii, about half a pixel on a 1280 px screen), doubled up to LINE_TOL_MAX. */
export const LINE_TOL = 0.002;
export const LINE_TOL_MAX = 0.008;
/** Chains shorter than this (shape radii, about 2 px on a 1280 px screen) read as specks, not edges, in a big build. */
export const MIN_CHAIN = 0.012;

/** Points this close (shape radii) are one point when chaining. */
const JOIN = 1e-6;

/** The length of the segment `s` (pairs of x y z points). */
function segLength(lines: ArrayLike<number>, s: number): number {
  const i = s * 6;
  return Math.hypot(lines[i + 3] - lines[i], lines[i + 4] - lines[i + 1], lines[i + 5] - lines[i + 2]);
}

/**
 * The segments (pairs of x y z points) joined into chains: each chain the points along it (x y z …), running on through a
 * point where exactly two segments meet and stopping where one, three or more do. A closed loop starts and ends at the
 * same point. Every segment is in exactly one chain, in the order first met.
 */
export function chainsOf(lines: ArrayLike<number>): number[][] {
  const count = Math.floor(lines.length / 6);
  const key = (x: number, y: number, z: number) => `${Math.round(x / JOIN)},${Math.round(y / JOIN)},${Math.round(z / JOIN)}`;
  const ids = new Map<string, number>();
  const ends = new Int32Array(count * 2); // the point at each end of each segment
  for (let e = 0; e < count * 2; e++) {
    const i = e * 3;
    const k = key(lines[i], lines[i + 1], lines[i + 2]);
    let id = ids.get(k);
    if (id === undefined) ids.set(k, (id = ids.size));
    ends[e] = id;
  }
  const at: number[][] = Array.from({ length: ids.size }, () => []); // the segment ends at each point
  for (let e = 0; e < count * 2; e++) at[ends[e]].push(e);
  const used = new Uint8Array(count);
  const point = (e: number) => [lines[e * 3], lines[e * 3 + 1], lines[e * 3 + 2]];
  /** From the segment end `e` (its point), walking away along the segment: the ends passed, stopping where a chain must. */
  const walk = (e: number): number[] => {
    const path: number[] = [];
    let cur = e;
    for (;;) {
      const far = cur ^ 1; // the segment's other end
      path.push(far);
      const there = at[ends[far]];
      if (there.length !== 2) break;
      const next = there[0] === far ? there[1] : there[0];
      if (used[next >> 1]) break;
      used[next >> 1] = 1;
      cur = next;
    }
    return path;
  };
  const chains: number[][] = [];
  for (let s = 0; s < count; s++) {
    if (used[s]) continue;
    used[s] = 1;
    const forward = walk(s * 2); // from end 0 through end 1 onwards
    const back = walk(s * 2 + 1); // from end 1 through end 0 backwards
    const order = [...back.reverse(), ...forward];
    chains.push(order.flatMap(point));
  }
  return chains;
}

/** The distance from point p to the segment a–b (all x y z). */
function toSegment(p: number[], a: number[], b: number[]): number {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const len2 = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1] + (p[2] - a[2]) * d[2]) / len2)) : 0;
  return Math.hypot(p[0] - a[0] - t * d[0], p[1] - a[1] - t * d[1], p[2] - a[2] - t * d[2]);
}

/**
 * A chain of points (x y z …) straightened: the fewest of its own points such that no point left out is more than `tol`
 * from the straight line between the two kept points either side of it (Douglas–Peucker). The ends are always kept; a
 * closed chain (first point = last) is split at the point farthest from its start, so it keeps at least a triangle.
 */
export function straighten(chain: readonly number[], tol: number): number[] {
  const n = Math.floor(chain.length / 3);
  if (n <= 2) return chain.slice(0, n * 3);
  const p = (i: number) => [chain[i * 3], chain[i * 3 + 1], chain[i * 3 + 2]];
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const stack: [number, number][] = [];
  const closed = toSegment(p(0), p(n - 1), p(n - 1)) <= JOIN;
  if (closed) {
    let far = 1;
    let best = -1;
    for (let i = 1; i < n - 1; i++) {
      const d = toSegment(p(i), p(0), p(0));
      if (d > best) (best = d), (far = i);
    }
    keep[far] = 1;
    stack.push([0, far], [far, n - 1]);
  } else stack.push([0, n - 1]);
  while (stack.length > 0) {
    const [a, b] = stack.pop()!;
    if (b - a < 2) continue;
    const pa = p(a);
    const pb = p(b);
    let far = -1;
    let best = tol;
    for (let i = a + 1; i < b; i++) {
      const d = toSegment(p(i), pa, pb);
      if (d > best) (best = d), (far = i);
    }
    if (far < 0) continue;
    keep[far] = 1;
    stack.push([a, far], [far, b]);
  }
  const out: number[] = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(chain[i * 3], chain[i * 3 + 1], chain[i * 3 + 2]);
  return out;
}

/** A chain's length (x y z points). */
function chainLength(chain: readonly number[]): number {
  let len = 0;
  for (let i = 3; i + 2 < chain.length; i += 3) len += Math.hypot(chain[i] - chain[i - 3], chain[i + 1] - chain[i - 2], chain[i + 2] - chain[i - 1]);
  return len;
}

/**
 * At most `max` segments (pairs of x y z points) drawing the same shape as `lines` (a fitted shape, radius 1): unchanged
 * when they already fit; otherwise chained, straightened (LINE_TOL, doubled up to LINE_TOL_MAX while still too many),
 * chains shorter than MIN_CHAIN left out, and then, if still too many, whole chains left out, the shortest first. Never
 * empty when `lines` has a segment of length: when no chain fits whole, the longest stays, straightened further until it
 * does (a closed chain needs 2 segments: with a cap of 1 it is cut).
 */
export function simplifyLines(lines: ArrayLike<number>, max: number): Float32Array {
  const count = Math.floor(lines.length / 6);
  if (count <= max) return Float32Array.from({ length: count * 6 }, (_, i) => lines[i]);
  const chains = chainsOf(lines);
  let tol = LINE_TOL;
  let kept: number[][] = [];
  let from: number[] = []; // which chain each kept one came from
  for (;;) {
    const all = chains.map((c) => straighten(c, tol));
    from = all.map((_, i) => i).filter((i) => all[i].length >= 6 && chainLength(all[i]) >= MIN_CHAIN);
    kept = from.map((i) => all[i]);
    const total = kept.reduce((n, c) => n + c.length / 3 - 1, 0);
    if (total <= max || tol >= LINE_TOL_MAX) break;
    tol *= 2;
  }
  if (kept.length === 0) {
    // Everything was a speck: the longest chain, so the picture still has its size.
    let best = -1;
    for (let s = 0; s < count; s++) if (best < 0 || segLength(lines, s) > segLength(lines, best)) best = s;
    kept = [Array.from({ length: 6 }, (_, i) => lines[best * 6 + i])];
    from = [-1];
  }
  // Longest first, whole chains while they fit; the first is cut to `max` if it alone is longer.
  const order = kept.map((c, i) => ({ i, len: chainLength(c), segs: c.length / 3 - 1 })).sort((a, b) => b.len - a.len || a.i - b.i);
  const take = new Set<number>();
  let room = max;
  for (const o of order) {
    if (o.segs <= room) {
      take.add(o.i);
      room -= o.segs;
    }
  }
  if (take.size === 0) {
    // Not even the longest chain fits: it alone, straightened more until it does (cut only past a straightening as big
    // as the shape, for a cap of 1 and a closed chain).
    const i = order[0].i;
    let c = kept[i];
    for (let t = tol * 2; c.length / 3 - 1 > max && t < 4 && from[i] >= 0; t *= 2) c = straighten(chains[from[i]], t);
    kept[i] = c.slice(0, (max + 1) * 3);
    take.add(i);
  }
  const out: number[] = [];
  kept.forEach((c, i) => {
    if (!take.has(i)) return;
    for (let k = 3; k + 2 < c.length; k += 3) out.push(c[k - 3], c[k - 2], c[k - 1], c[k], c[k + 1], c[k + 2]);
  });
  return Float32Array.from(out);
}


/** How strongly an open edge is held in place, against the area-weighted planes of the faces. */
export const BOUNDARY_WEIGHT = 100;

/** Corners this close (shape radii) are one corner: a body's mesh repeats a corner for each face meeting there. */
export const WELD = 1e-6;

/** A binary heap of edge collapses, cheapest first: each the cost, the two corners, where the merged corner goes, and the corners' stamps when offered. */
class CollapseHeap {
  size = 0;
  private cost = new Float64Array(1024);
  private ints = new Int32Array(1024 * 5); // u, v, to, stamp of u, stamp of v
  push(cost: number, u: number, v: number, to: number, su: number, sv: number): void {
    if (this.size === this.cost.length) {
      const c = new Float64Array(this.size * 2);
      c.set(this.cost);
      this.cost = c;
      const d = new Int32Array(this.size * 10);
      d.set(this.ints);
      this.ints = d;
    }
    let i = this.size++;
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (this.cost[up] <= cost) break;
      this.move(up, i);
      i = up;
    }
    this.cost[i] = cost;
    const o = i * 5;
    this.ints[o] = u;
    this.ints[o + 1] = v;
    this.ints[o + 2] = to;
    this.ints[o + 3] = su;
    this.ints[o + 4] = sv;
  }
  /** Takes the cheapest into `out` (u, v, to, stamp of u, stamp of v) and returns its cost. */
  pop(out: Int32Array): number {
    const top = this.cost[0];
    for (let k = 0; k < 5; k++) out[k] = this.ints[k];
    const last = --this.size;
    if (last > 0) {
      const lc = this.cost[last];
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        if (l >= last) break;
        const m = l + 1 < last && this.cost[l + 1] < this.cost[l] ? l + 1 : l;
        if (this.cost[m] >= lc) break;
        this.move(m, i);
        i = m;
      }
      this.cost[i] = lc;
      for (let k = 0; k < 5; k++) this.ints[i * 5 + k] = this.ints[last * 5 + k];
    }
    return top;
  }
  private move(from: number, to: number): void {
    this.cost[to] = this.cost[from];
    for (let k = 0; k < 5; k++) this.ints[to * 5 + k] = this.ints[from * 5 + k];
  }
}

/**
 * At most `max` triangles drawing the same body as `mesh` (a fitted shape, radius 1), with how far (shape radii) a corner
 * may have moved off the planes of the triangles it came from: unchanged (error 0) when they already fit; otherwise the
 * corners are welded and edges collapsed cheapest first, each cost the squared distance from the merged corner to the
 * planes of every triangle merged into it (Garland and Heckbert's quadric error, written here from their paper). The
 * merged corner goes to one end or the middle, whichever costs least, so a flat face stays exactly flat and keeps its
 * corners. A collapse that would turn a triangle over is skipped. Null for a mesh with nothing to draw (no triangle, a
 * number that is not finite, a corner number out of range) or one that cannot be brought under `max` with triangles left.
 */
export function decimate(mesh: Mesh, max: number): { positions: Float32Array; indices: Uint32Array; error: number } | null {
  const tris0 = Math.floor(mesh.indices.length / 3);
  const n0 = Math.floor(mesh.positions.length / 3);
  if (tris0 === 0) return null;
  for (let i = 0; i < tris0 * 3; i++) if (!(mesh.indices[i] >= 0 && mesh.indices[i] < n0 && Number.isInteger(mesh.indices[i]))) return null;
  for (let i = 0; i < n0 * 3; i++) if (!Number.isFinite(mesh.positions[i])) return null;
  if (tris0 <= max) return { positions: Float32Array.from({ length: n0 * 3 }, (_, i) => mesh.positions[i]), indices: Uint32Array.from({ length: tris0 * 3 }, (_, i) => mesh.indices[i]), error: 0 };
  // Weld: one corner for each place.
  const ids = new Map<string, number>();
  const weld = new Int32Array(n0);
  const pos: number[] = [];
  for (let i = 0; i < n0; i++) {
    const [x, y, z] = [mesh.positions[i * 3], mesh.positions[i * 3 + 1], mesh.positions[i * 3 + 2]];
    const k = `${Math.round(x / WELD)},${Math.round(y / WELD)},${Math.round(z / WELD)}`;
    let id = ids.get(k);
    if (id === undefined) {
      ids.set(k, (id = ids.size));
      pos.push(x, y, z);
    }
    weld[i] = id;
  }
  const n = ids.size;
  const tri = new Int32Array(tris0 * 3);
  const alive = new Uint8Array(tris0);
  const around: number[][] = Array.from({ length: n }, () => []);
  let live = 0;
  for (let t = 0; t < tris0; t++) {
    const a = weld[mesh.indices[t * 3]], b = weld[mesh.indices[t * 3 + 1]], c = weld[mesh.indices[t * 3 + 2]];
    tri[t * 3] = a;
    tri[t * 3 + 1] = b;
    tri[t * 3 + 2] = c;
    if (a === b || b === c || a === c) continue;
    alive[t] = 1;
    live++;
    around[a].push(t);
    around[b].push(t);
    around[c].push(t);
  }
  // Each corner's quadric (the symmetric 4 × 4 as its 10 numbers), the sum of its triangles' planes weighted by area.
  const Q = new Float64Array(n * 10);
  const normalOf = (t: number, moved = -1, to: readonly number[] | null = null): number[] => {
    const p = (v: number) => (v === moved && to ? to : [pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]]);
    const [a, b, c] = [p(tri[t * 3]), p(tri[t * 3 + 1]), p(tri[t * 3 + 2])];
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    return [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
  };
  for (let t = 0; t < tris0; t++) {
    if (!alive[t]) continue;
    const nn = normalOf(t);
    const len = Math.hypot(nn[0], nn[1], nn[2]);
    if (!(len > 0)) continue;
    const [a, b, c] = [nn[0] / len, nn[1] / len, nn[2] / len];
    const v0 = tri[t * 3];
    const d = -(a * pos[v0 * 3] + b * pos[v0 * 3 + 1] + c * pos[v0 * 3 + 2]);
    const area = len / 2;
    const q = [a * a, a * b, a * c, a * d, b * b, b * c, b * d, c * c, c * d, d * d];
    for (const v of [tri[t * 3], tri[t * 3 + 1], tri[t * 3 + 2]]) for (let k = 0; k < 10; k++) Q[v * 10 + k] += q[k] * area;
  }
  // An open edge (one triangle on it) is held where it is by a plane through it, square to its triangle, weighted as a
  // long thin strip (BOUNDARY_WEIGHT × its length²): without it the edge of an open sheet costs nothing to pull in.
  const edgeUse = new Map<string, { n: number; t: number }>();
  for (let t = 0; t < tris0; t++) {
    if (!alive[t]) continue;
    for (let k = 0; k < 3; k++) {
      const a = tri[t * 3 + k];
      const b = tri[t * 3 + ((k + 1) % 3)];
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      const e = edgeUse.get(key);
      if (e) e.n++;
      else edgeUse.set(key, { n: 1, t });
    }
  }
  for (const [key, e] of edgeUse) {
    if (e.n !== 1) continue;
    const [a, b] = key.split(",").map(Number);
    const nn = normalOf(e.t);
    const dx = pos[b * 3] - pos[a * 3], dy = pos[b * 3 + 1] - pos[a * 3 + 1], dz = pos[b * 3 + 2] - pos[a * 3 + 2];
    let px = dy * nn[2] - dz * nn[1];
    let py = dz * nn[0] - dx * nn[2];
    let pz = dx * nn[1] - dy * nn[0];
    const len = Math.hypot(px, py, pz);
    if (!(len > 0)) continue;
    (px /= len), (py /= len), (pz /= len);
    const d = -(px * pos[a * 3] + py * pos[a * 3 + 1] + pz * pos[a * 3 + 2]);
    const w = BOUNDARY_WEIGHT * (dx * dx + dy * dy + dz * dz);
    const q = [px * px, px * py, px * pz, px * d, py * py, py * pz, py * d, pz * pz, pz * d, d * d];
    for (const v of [a, b]) for (let k = 0; k < 10; k++) Q[v * 10 + k] += q[k] * w;
  }
  // The squared distances per unit of area: the cost of the corners u and v merged at p.
  const quad = (o: number, x: number, y: number, z: number) =>
    Q[o] * x * x + 2 * Q[o + 1] * x * y + 2 * Q[o + 2] * x * z + 2 * Q[o + 3] * x + Q[o + 4] * y * y + 2 * Q[o + 5] * y * z + 2 * Q[o + 6] * y + Q[o + 7] * z * z + 2 * Q[o + 8] * z + Q[o + 9];
  const costAt = (u: number, v: number, x: number, y: number, z: number): number => Math.max(0, quad(u * 10, x, y, z) + quad(v * 10, x, y, z));
  const place = (u: number, v: number, to: 0 | 1 | 2): number[] => {
    const a = [pos[u * 3], pos[u * 3 + 1], pos[u * 3 + 2]];
    const b = [pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]];
    return to === 0 ? a : to === 1 ? b : [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
  };
  const stamp = new Int32Array(n);
  const dead = new Uint8Array(n);
  const heap = new CollapseHeap();
  const offer = (u: number, v: number) => {
    let best = Infinity;
    let to: 0 | 1 | 2 = 0;
    for (const k of [0, 1, 2] as const) {
      const f = k === 0 ? 0 : k === 1 ? 1 : 0.5;
      const x = pos[u * 3] + (pos[v * 3] - pos[u * 3]) * f;
      const y = pos[u * 3 + 1] + (pos[v * 3 + 1] - pos[u * 3 + 1]) * f;
      const z = pos[u * 3 + 2] + (pos[v * 3 + 2] - pos[u * 3 + 2]) * f;
      const c = costAt(u, v, x, y, z);
      if (c < best) (best = c), (to = k);
    }
    heap.push(best, u, v, to, stamp[u], stamp[v]);
  };
  const mark = new Int32Array(n).fill(-1);
  let marking = 0;
  /** The corners sharing a triangle with v, each once. */
  const neighbours = (v: number): number[] => {
    const out: number[] = [];
    marking++;
    for (const t of around[v]) {
      if (!alive[t]) continue;
      for (let k = 0; k < 3; k++) {
        const w = tri[t * 3 + k];
        if (w !== v && mark[w] !== marking) {
          mark[w] = marking;
          out.push(w);
        }
      }
    }
    return out;
  };
  for (let v = 0; v < n; v++) for (const w of neighbours(v)) if (v < w) offer(v, w);
  /** Whether moving u and v to (px, py, pz) turns one of their triangles (other than those on the edge u–v) over. */
  const turnsOver = (u: number, v: number, px: number, py: number, pz: number): boolean => {
    for (let side = 0; side < 2; side++) {
      const w = side === 0 ? u : v;
      for (const t of around[w]) {
        if (!alive[t]) continue;
        const a = tri[t * 3], b = tri[t * 3 + 1], c = tri[t * 3 + 2];
        if ((a === u || b === u || c === u) && (a === v || b === v || c === v)) continue; // goes away
        const ax = pos[a * 3], ay = pos[a * 3 + 1], az = pos[a * 3 + 2];
        const bx = pos[b * 3], by = pos[b * 3 + 1], bz = pos[b * 3 + 2];
        const cx = pos[c * 3], cy = pos[c * 3 + 1], cz = pos[c * 3 + 2];
        const n0x = (by - ay) * (cz - az) - (bz - az) * (cy - ay);
        const n0y = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
        const n0z = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
        const Ax = a === w ? px : ax, Ay = a === w ? py : ay, Az = a === w ? pz : az;
        const Bx = b === w ? px : bx, By = b === w ? py : by, Bz = b === w ? pz : bz;
        const Cx = c === w ? px : cx, Cy = c === w ? py : cy, Cz = c === w ? pz : cz;
        const n1x = (By - Ay) * (Cz - Az) - (Bz - Az) * (Cy - Ay);
        const n1y = (Bz - Az) * (Cx - Ax) - (Bx - Ax) * (Cz - Az);
        const n1z = (Bx - Ax) * (Cy - Ay) - (By - Ay) * (Cx - Ax);
        const dot = n0x * n1x + n0y * n1y + n0z * n1z;
        if (!(dot > 0.2 * Math.hypot(n0x, n0y, n0z) * Math.hypot(n1x, n1y, n1z))) return true;
      }
    }
    return false;
  };
  const parked: number[][] = Array.from({ length: n }, () => []);
  const near = new Int32Array(n);
  let linking = 0;
  /** Whether the corners next to both u and v are just the far corners of the triangles on the edge u–v. */
  const linked = (u: number, v: number): boolean => {
    linking++;
    for (const w of neighbours(u)) near[w] = linking;
    let common = 0;
    for (const w of neighbours(v)) if (near[w] === linking) common++;
    let onEdge = 0;
    for (const t of around[u]) {
      if (!alive[t]) continue;
      const a = tri[t * 3], b = tri[t * 3 + 1], c = tri[t * 3 + 2];
      if (a === v || b === v || c === v) onEdge++;
    }
    return common === onEdge;
  };
  let error = 0;
  const got = new Int32Array(5);
  while (live > max && heap.size > 0) {
    const cost = heap.pop(got);
    const u = got[0];
    const v = got[1];
    const to = got[2] as 0 | 1 | 2;
    if (dead[u] || dead[v] || stamp[u] !== got[3] || stamp[v] !== got[4]) continue;
    const p = place(u, v, to);
    // Moving u and v to p must not turn any of their other triangles over (nor make one with no area), nor pinch the
    // surface: the corners next to both must be exactly the far corners of the triangles on the edge (the link condition).
    if (turnsOver(u, v, p[0], p[1], p[2]) || !linked(u, v)) {
      // Not now: offered again once a collapse next to it changes its neighbourhood.
      parked[u].push(v);
      parked[v].push(u);
      continue;
    }
    // Merge v into u at p.
    pos[u * 3] = p[0];
    pos[u * 3 + 1] = p[1];
    pos[u * 3 + 2] = p[2];
    for (let k = 0; k < 10; k++) Q[u * 10 + k] += Q[v * 10 + k];
    for (const t of around[v]) {
      if (!alive[t]) continue;
      const has = tri[t * 3] === u || tri[t * 3 + 1] === u || tri[t * 3 + 2] === u;
      if (has) {
        alive[t] = 0;
        live--;
        continue;
      }
      for (let k = 0; k < 3; k++) if (tri[t * 3 + k] === v) tri[t * 3 + k] = u;
      around[u].push(t);
    }
    around[u] = around[u].filter((t) => alive[t]);
    around[v] = [];
    dead[v] = 1;
    stamp[u]++;
    error = Math.max(error, Math.sqrt(cost / Math.max(1e-12, sumArea(Q, u))));
    // Only the edges at u changed: every other corner kept its place and quadric. Collapses refused next to u are offered
    // again, as their triangles may have changed.
    const next = neighbours(u);
    for (const w of next) offer(u, w);
    for (const w of [u, ...next]) {
      for (const x of parked[w]) if (!dead[x] && !dead[w]) offer(w, x);
      parked[w] = [];
    }
  }
  if (live > max || live === 0) return null;
  const newId = new Map<number, number>();
  const positions: number[] = [];
  const indices: number[] = [];
  for (let t = 0; t < tris0; t++) {
    if (!alive[t]) continue;
    for (let k = 0; k < 3; k++) {
      const v = tri[t * 3 + k];
      let id = newId.get(v);
      if (id === undefined) {
        newId.set(v, (id = newId.size));
        positions.push(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]);
      }
      indices.push(id);
    }
  }
  return { positions: Float32Array.from(positions), indices: Uint32Array.from(indices), error };
}

/** The total area weighting a corner's quadric (the sum of a², b² and c² of its unit-normal planes, weighted by area). */
function sumArea(Q: Float64Array, v: number): number {
  return Q[v * 10] + Q[v * 10 + 4] + Q[v * 10 + 7];
}

/** How high (shape radii) above the lowest point a point still counts as standing on the turntable. */
export const FOOT_BAND = 0.02;
/** The turntable's largest radius (shape radii, as before 2026-12-11) and its smallest, and how far it reaches past the foot. */
export const TURNTABLE_MAX = 1.25;
export const TURNTABLE_MIN = 0.45;
export const TURNTABLE_MARGIN = 0.06;

/**
 * A fitted shape (and its faces) moved to turn about the middle of what it stands on, and the turntable that fits under
 * that (Ben, 2026-12-11: a robot arm turned about its box's middle, so its base swung round a turntable twice its size).
 * The foot is every point within FOOT_BAND of the lowest; the shape moves across (never up or down) so the middle of the
 * foot's box is on the up axis, then shrinks, if it must, so it reaches no farther from the axis than it did from the old
 * one (the picture keeps its size; a shape already standing on its middle is unchanged). The turntable reaches
 * TURNTABLE_MARGIN past the farthest foot point, between TURNTABLE_MIN and TURNTABLE_MAX. Pure.
 */
export function standOnFoot(
  shape: Float32Array,
  faces: { positions: Float32Array; indices: Uint32Array } | null,
): { shape: Float32Array; faces: { positions: Float32Array; indices: Uint32Array } | null; turntable: number } {
  let floor = Infinity;
  for (let i = 2; i < shape.length; i += 3) floor = Math.min(floor, shape[i]);
  if (!Number.isFinite(floor)) return { shape, faces, turntable: TURNTABLE_MAX };
  const lo = [Infinity, Infinity];
  const hi = [-Infinity, -Infinity];
  for (let i = 0; i + 2 < shape.length; i += 3) {
    if (shape[i + 2] > floor + FOOT_BAND) continue;
    for (let k = 0; k < 2; k++) (lo[k] = Math.min(lo[k], shape[i + k])), (hi[k] = Math.max(hi[k], shape[i + k]));
  }
  const ax = (lo[0] + hi[0]) / 2;
  const ay = (lo[1] + hi[1]) / 2;
  const reach = (pts: ArrayLike<number>, dx: number, dy: number) => {
    let r = 0;
    for (let i = 0; i + 2 < pts.length; i += 3) r = Math.max(r, Math.hypot(pts[i] - dx, pts[i + 1] - dy));
    return r;
  };
  const before = Math.max(reach(shape, 0, 0), faces ? reach(faces.positions, 0, 0) : 0);
  const after = Math.max(reach(shape, ax, ay), faces ? reach(faces.positions, ax, ay) : 0);
  const k = before > 0 && after > before ? before / after : 1;
  const move = (pts: Float32Array) => {
    const out = new Float32Array(pts.length);
    for (let i = 0; i + 2 < pts.length; i += 3) {
      out[i] = (pts[i] - ax) * k;
      out[i + 1] = (pts[i + 1] - ay) * k;
      out[i + 2] = pts[i + 2] * k;
    }
    return out;
  };
  const moved = ax === 0 && ay === 0 && k === 1 ? null : move;
  const nextShape = moved ? moved(shape) : shape;
  let foot = 0;
  for (let i = 0; i + 2 < nextShape.length; i += 3) if (nextShape[i + 2] <= floor * k + FOOT_BAND * k) foot = Math.max(foot, Math.hypot(nextShape[i], nextShape[i + 1]));
  return {
    shape: nextShape,
    faces: faces && moved ? { positions: moved(faces.positions), indices: faces.indices } : faces,
    turntable: Math.max(TURNTABLE_MIN, Math.min(TURNTABLE_MAX, foot + TURNTABLE_MARGIN)),
  };
}
