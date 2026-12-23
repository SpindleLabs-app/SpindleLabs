// A body's mesh as a solid for the print check (print-check.ts): a box tree over its triangles, so a ray's first hit
// and whether a point is inside are quick to find. On its own so its mutation tests run apart from the check's (bug-reports #85).

/** A body's display mesh: corners [x, y, z, …] in mm and three corner indices a triangle, wound outward (right-hand rule). */
export interface CheckMesh {
  positions: readonly number[];
  indices: readonly number[];
}

export type Point = [number, number, number];

/** One body's triangles with a box tree over them, for rays and point-in-solid tests. */
export class Solid {
  readonly tri: Float64Array; // 9 numbers a triangle
  readonly count: number;
  private readonly order: Int32Array;
  // Node arrays while building: box lo/hi, and either children (left, right) or a leaf's [start, end) in `order`.
  private readonly lo: number[] = [];
  private readonly hi: number[] = [];
  private readonly left: number[] = [];
  private readonly right: number[] = [];
  private readonly start: number[] = [];
  private readonly end: number[] = [];
  // The same, packed once built.
  private nodes: { lo: Float64Array; hi: Float64Array; left: Int32Array; right: Int32Array; start: Int32Array; end: Int32Array } | null = null;
  private stack = new Int32Array(256);
  readonly box: { lo: Point; hi: Point };

  constructor(mesh: CheckMesh) {
    const n = Math.floor(mesh.indices.length / 3);
    this.tri = new Float64Array(9 * n);
    for (let t = 0; t < n; t++)
      for (let k = 0; k < 3; k++) {
        const i = mesh.indices[3 * t + k];
        for (let a = 0; a < 3; a++) this.tri[9 * t + 3 * k + a] = Number(mesh.positions[3 * i + a]);
      }
    this.count = n;
    this.order = new Int32Array(n);
    for (let t = 0; t < n; t++) this.order[t] = t;
    const centre = new Float64Array(3 * n);
    for (let t = 0; t < n; t++) for (let a = 0; a < 3; a++) centre[3 * t + a] = (this.tri[9 * t + a] + this.tri[9 * t + 3 + a] + this.tri[9 * t + 6 + a]) / 3;
    this.build(0, n, centre);
    this.nodes = { lo: Float64Array.from(this.lo), hi: Float64Array.from(this.hi), left: Int32Array.from(this.left), right: Int32Array.from(this.right), start: Int32Array.from(this.start), end: Int32Array.from(this.end) };
    this.box = n === 0 ? { lo: [0, 0, 0], hi: [0, 0, 0] } : { lo: [this.lo[0], this.lo[1], this.lo[2]], hi: [this.hi[0], this.hi[1], this.hi[2]] };
  }

  private build(s: number, e: number, centre: Float64Array): number {
    const node = this.left.length;
    this.left.push(-1);
    this.right.push(-1);
    this.start.push(s);
    this.end.push(e);
    const lo = [Infinity, Infinity, Infinity];
    const hi = [-Infinity, -Infinity, -Infinity];
    for (let i = s; i < e; i++) {
      const t = this.order[i];
      for (let k = 0; k < 3; k++)
        for (let a = 0; a < 3; a++) {
          const v = this.tri[9 * t + 3 * k + a];
          if (v < lo[a]) lo[a] = v;
          if (v > hi[a]) hi[a] = v;
        }
    }
    this.lo.push(...lo);
    this.hi.push(...hi);
    if (e - s <= 4) return node;
    let axis = 0;
    for (let a = 1; a < 3; a++) if (hi[a] - lo[a] > hi[axis] - lo[axis]) axis = a;
    const part = Array.from(this.order.subarray(s, e)).sort((p, q) => centre[3 * p + axis] - centre[3 * q + axis]);
    this.order.set(part, s);
    const m = (s + e) >> 1;
    const l = this.build(s, m, centre);
    const r = this.build(m, e, centre);
    this.left[node] = l;
    this.right[node] = r;
    return node;
  }

  /** Visits every triangle whose node box the ray o + t·d (t > 0) passes through. */
  private walk(o: Point, d: Point, visit: (t: number) => void) {
    if (this.count === 0) return;
    const { lo, hi, left, right, start, end } = this.nodes!;
    const stack = this.stack;
    let top = 0;
    stack[top++] = 0;
    const [ox, oy, oz] = o;
    const ix = 1 / d[0];
    const iy = 1 / d[1];
    const iz = 1 / d[2];
    while (top > 0) {
      const node = stack[--top];
      const b = 3 * node;
      // Slabs: where the ray is inside the box on each axis (an axis it runs along: all or nothing).
      let t0 = 0;
      let t1 = Infinity;
      let ta = (lo[b] - 1e-9 - ox) * ix;
      let tb = (hi[b] + 1e-9 - ox) * ix;
      if (Number.isNaN(ta) || Number.isNaN(tb)) {
        if (ox < lo[b] - 1e-9 || ox > hi[b] + 1e-9) continue;
      } else {
        t0 = Math.max(t0, Math.min(ta, tb));
        t1 = Math.min(t1, Math.max(ta, tb));
      }
      ta = (lo[b + 1] - 1e-9 - oy) * iy;
      tb = (hi[b + 1] + 1e-9 - oy) * iy;
      if (Number.isNaN(ta) || Number.isNaN(tb)) {
        if (oy < lo[b + 1] - 1e-9 || oy > hi[b + 1] + 1e-9) continue;
      } else {
        t0 = Math.max(t0, Math.min(ta, tb));
        t1 = Math.min(t1, Math.max(ta, tb));
      }
      ta = (lo[b + 2] - 1e-9 - oz) * iz;
      tb = (hi[b + 2] + 1e-9 - oz) * iz;
      if (Number.isNaN(ta) || Number.isNaN(tb)) {
        if (oz < lo[b + 2] - 1e-9 || oz > hi[b + 2] + 1e-9) continue;
      } else {
        t0 = Math.max(t0, Math.min(ta, tb));
        t1 = Math.min(t1, Math.max(ta, tb));
      }
      if (t0 > t1) continue;
      if (left[node] < 0) for (let i = start[node]; i < end[node]; i++) visit(this.order[i]);
      else {
        stack[top++] = left[node];
        stack[top++] = right[node];
      }
    }
  }

  /** Where the ray o + t·d meets triangle `t` (Möller–Trumbore): t, or NaN for a miss. */
  hit(tri: number, o: Point, d: Point): number {
    const p = this.tri;
    const b = 9 * tri;
    const ax = p[b], ay = p[b + 1], az = p[b + 2];
    const e1x = p[b + 3] - ax, e1y = p[b + 4] - ay, e1z = p[b + 5] - az;
    const e2x = p[b + 6] - ax, e2y = p[b + 7] - ay, e2z = p[b + 8] - az;
    const qx = d[1] * e2z - d[2] * e2y, qy = d[2] * e2x - d[0] * e2z, qz = d[0] * e2y - d[1] * e2x;
    const det = e1x * qx + e1y * qy + e1z * qz;
    if (!(Math.abs(det) >= 1e-18)) return NaN;
    const sx = o[0] - ax, sy = o[1] - ay, sz = o[2] - az;
    const u = (sx * qx + sy * qy + sz * qz) / det;
    if (u < 0 || u > 1) return NaN;
    const rx = sy * e1z - sz * e1y, ry = sz * e1x - sx * e1z, rz = sx * e1y - sy * e1x;
    const v = (d[0] * rx + d[1] * ry + d[2] * rz) / det;
    if (v < 0 || u + v > 1) return NaN;
    return (e2x * rx + e2y * ry + e2z * rz) / det;
  }

  /** The nearest t > 0 the ray o + t·d meets a triangle other than `skip`, with that triangle; Infinity for none. */
  first(o: Point, d: Point, skip = -1): { t: number; tri: number } {
    let best = { t: Infinity, tri: -1 };
    this.walk(o, d, (tri) => {
      if (tri === skip) return;
      const t = this.hit(tri, o, d);
      if (t > 0 && t < best.t) best = { t, tri };
    });
    return best;
  }

  /** Whether `o` is inside the solid: a ray in an odd direction crosses its surface an odd number of times. */
  inside(o: Point): boolean {
    const b = this.box;
    if (this.count === 0 || o[0] < b.lo[0] || o[0] > b.hi[0] || o[1] < b.lo[1] || o[1] > b.hi[1] || o[2] < b.lo[2] || o[2] > b.hi[2]) return false;
    let crossings = 0;
    this.walk(o, ODD, (tri) => {
      if (this.hit(tri, o, ODD) > 0) crossings++;
    });
    return crossings % 2 === 1;
  }

  /** Triangle `t`'s unit outward normal (from its winding) and area; area 0 when it has none or a corner is not a number. */
  normal(t: number): { n: Point; area: number } {
    const p = this.tri;
    const b = 9 * t;
    const u = [p[b + 3] - p[b], p[b + 4] - p[b + 1], p[b + 5] - p[b + 2]];
    const v = [p[b + 6] - p[b], p[b + 7] - p[b + 1], p[b + 8] - p[b + 2]];
    const c: Point = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const len = Math.hypot(c[0], c[1], c[2]);
    if (!(len > 0) || !Number.isFinite(len)) return { n: [0, 0, 0], area: 0 };
    return { n: [c[0] / len, c[1] / len, c[2] / len], area: len / 2 };
  }

  corner(t: number, k: number): Point {
    const b = 9 * t + 3 * k;
    return [this.tri[b], this.tri[b + 1], this.tri[b + 2]];
  }
}

/** A direction no face of a CAD part lines up with, so a point-in-solid ray never runs along an edge or a face. */
const ODD: Point = (() => {
  const d = [0.5377, 0.4153, 0.7339];
  const l = Math.hypot(d[0], d[1], d[2]);
  return [d[0] / l, d[1] / l, d[2] / l];
})();
