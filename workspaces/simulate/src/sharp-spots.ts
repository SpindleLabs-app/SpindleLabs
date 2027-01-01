// The biggest stress away from sharp spots (step H4i): the biggest von Mises stress on the answer's surface counting
// only points more than a set distance from every held point and every sharp inside corner.
//
// Why: at the edge of a face held perfectly still, and along a perfectly sharp inside corner, the stress this kind of
// model works out has no top, so the biggest stress over the whole part climbs with every finer mesh (H4h). Away from
// those spots the true stress is finite and smooth, and a tet10 mesh's stress there settles as the mesh gets finer. The
// distance is fixed in millimetres for both runs of a check (mesh-check.ts: AWAY of Normal's elements), so Normal and
// Fine are asked about the same part of the surface; a distance that shrank with the mesh would creep towards the
// spot and climb with it.
//
// Held: surface points whose bend is exactly 0 in all three directions (the kernel moves no held point at all; as
// suggest.ts's heldNear), and the surface triangles all three of whose corners are held, so the distance is to the held
// face itself, not only to its mesh points (on the 0.33.93 cantilever a point 10 mm from the held end was more than
// 10 mm from every held point between them). Sharp inside corners: display sides shared by two faces whose surfaces turn by more than
// SHARP_TURN, folding inwards (as suggest.ts's insideCornerNear, which this repeats on purpose so suggest.ts stays
// as it is; test/sharp-spots.test.ts checks the two agree).
//
// Only a report (Ben's patent rule, 5 Dec 2026): it reads a number off the answer and says nothing about the shape.

import type { StressTestResult } from "@fission/core";
import { SHARP_TURN } from "./suggest.ts";

type Vec = [number, number, number];
type Answer = Pick<StressTestResult, "points" | "triangles" | "triangleFaces" | "displacement" | "vonMises">;

const sub = (a: readonly number[], b: readonly number[]): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: readonly number[], b: readonly number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: readonly number[], b: readonly number[]): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const length = (a: readonly number[]) => Math.hypot(a[0], a[1], a[2]);

/** Distance from p to the segment a–b (to a when the two ends meet). */
export function toSegment(p: readonly number[], a: readonly number[], b: readonly number[]): number {
  const ab = sub(b, a);
  const l2 = dot(ab, ab);
  const t = l2 > 0 ? Math.min(1, Math.max(0, dot(sub(p, a), ab) / l2)) : 0;
  return length(sub(p, [a[0] + t * ab[0], a[1] + t * ab[1], a[2] + t * ab[2]]));
}

/**
 * Distance from p to the triangle a, b, c (filled): to the plane inside it, else to the nearest of its three sides. A
 * triangle of no area is its sides.
 */
export function toTriangle(p: readonly number[], a: readonly number[], b: readonly number[], c: readonly number[]): number {
  const n = cross(sub(b, a), sub(c, a));
  const nn = dot(n, n);
  if (nn > 0) {
    // p's foot on the plane is inside when it is on the inner side of all three sides (each side's normal-turned edge).
    const inside = [a, b, c].every((u, k) => {
      const v = [a, b, c][(k + 1) % 3];
      return dot(cross(sub(v, u), sub(p, u)), n) >= 0;
    });
    if (inside) return Math.abs(dot(sub(p, a), n)) / Math.sqrt(nn);
  }
  return Math.min(toSegment(p, a, b), toSegment(p, b, c), toSegment(p, c, a));
}

/** The answer's sharp spots: its held points, its held triangles (three held corners) and its sharp inside-corner sides. */
export interface SharpSpots {
  held: Vec[];
  heldTriangles: [Vec, Vec, Vec][];
  corners: [Vec, Vec][];
}

/** The held points and sharp inside-corner sides of an answer's surface. */
export function sharpSpotsOf(r: Answer): SharpSpots {
  const p = (i: number): Vec => [r.points[3 * i], r.points[3 * i + 1], r.points[3 * i + 2]];
  const held: Vec[] = [];
  const still = (i: number) => r.displacement[3 * i] === 0 && r.displacement[3 * i + 1] === 0 && r.displacement[3 * i + 2] === 0;
  for (let i = 0; 3 * i + 2 < r.points.length; i++) if (still(i)) held.push(p(i));
  const heldTriangles: [Vec, Vec, Vec][] = [];
  for (let t = 0; 3 * t + 2 < r.triangles.length; t++) {
    const [a, b, c] = [r.triangles[3 * t], r.triangles[3 * t + 1], r.triangles[3 * t + 2]];
    if (still(a) && still(b) && still(c)) heldTriangles.push([p(a), p(b), p(c)]);
  }
  const sides = new Map<string, number[]>();
  for (let t = 0; t < r.triangleFaces.length; t++)
    for (let k = 0; k < 3; k++) {
      const a = r.triangles[3 * t + k];
      const b = r.triangles[3 * t + ((k + 1) % 3)];
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      const list = sides.get(key);
      if (list) list.push(t);
      else sides.set(key, [t]);
    }
  const cornersOf = (t: number) => [r.triangles[3 * t], r.triangles[3 * t + 1], r.triangles[3 * t + 2]];
  const normal = (t: number) => {
    const [a, b, c] = cornersOf(t).map(p);
    return cross(sub(b, a), sub(c, a));
  };
  const corners: [Vec, Vec][] = [];
  for (const [key, ts] of sides) {
    if (ts.length !== 2 || r.triangleFaces[ts[0]] === r.triangleFaces[ts[1]]) continue;
    const [a, b] = key.split(",").map(Number);
    const n1 = normal(ts[0]);
    const n2 = normal(ts[1]);
    const far = cornersOf(ts[1]).find((i) => i !== a && i !== b);
    if (far === undefined || !(length(n1) > 0) || !(length(n2) > 0)) continue;
    const turn = Math.atan2(length(cross(n1, n2)), dot(n1, n2));
    if (turn > SHARP_TURN && dot(n1, sub(p(far), p(a))) > 0) corners.push([p(a), p(b)]);
  }
  return { held, heldTriangles, corners };
}

/** A held triangle meeting more grid cells than this is checked on its own instead of filed in each. */
export const BIG_BOX = 64;

/** The biggest stress away from the sharp spots, and where it is. */
export interface AwayPeak {
  /** The value read there: von Mises unless awayPeakOf was given other per-point values (away-factor.ts), MPa. */
  stress: number;
  at: Vec;
  /** How many surface points were more than the distance from every sharp spot, of how many. */
  kept: number;
  of: number;
}

/**
 * The biggest surface stress at points more than `distance` (mm) from every held point, held triangle and sharp
 * inside-corner side; a point exactly `distance` away counts as near. Null when no point is that far from them all, or
 * the distance is not a positive number. Held points and triangles are looked up through a grid of `distance`-sized
 * cells (a point is filed in its cell, a triangle in every cell its box meets, so a near one is in the asking point's
 * cell or a neighbour; a triangle whose box meets more than BIG_BOX cells is checked one by one instead, as the corner
 * sides are, after a box test): answers carry thousands of held points and triangles and few corner sides.
 */
export function awayPeakOf(r: Answer, distance: number, spots: SharpSpots = sharpSpotsOf(r), values: readonly number[] = r.vonMises): AwayPeak | null {
  if (!(distance > 0) || !Number.isFinite(distance)) return null;
  const cell = (x: number) => Math.floor(x / distance);
  // Cells by a number made from their three indices; two cells sharing one only add shapes to measure, never lose one.
  const key = (i: number, j: number, k: number) => (Math.imul(i, 92837111) ^ Math.imul(j, 689287499) ^ Math.imul(k, 283923481)) | 0;
  // Each shape with its box grown by the distance: a point outside the box is farther than the distance from it.
  type Shape = { s: Vec[]; lo: number[]; hi: number[] };
  const shape = (s: Vec[]): Shape => ({ s, lo: [0, 1, 2].map((k) => Math.min(...s.map((v) => v[k])) - distance), hi: [0, 1, 2].map((k) => Math.max(...s.map((v) => v[k])) + distance) });
  const grid = new Map<number, Shape[]>();
  const file = (key: number, s: Shape) => {
    const list = grid.get(key);
    if (list) list.push(s);
    else grid.set(key, [s]);
  };
  for (const h of spots.held) file(key(cell(h[0]), cell(h[1]), cell(h[2])), shape([h]));
  const loose: Shape[] = spots.corners.map((s) => shape([...s]));
  for (const t of spots.heldTriangles) {
    const lo = [0, 1, 2].map((k) => cell(Math.min(t[0][k], t[1][k], t[2][k])));
    const hi = [0, 1, 2].map((k) => cell(Math.max(t[0][k], t[1][k], t[2][k])));
    const s = shape(t);
    if ((hi[0] - lo[0] + 1) * (hi[1] - lo[1] + 1) * (hi[2] - lo[2] + 1) > BIG_BOX) {
      loose.push(s);
      continue;
    }
    for (let i = lo[0]; i <= hi[0]; i++) for (let j = lo[1]; j <= hi[1]; j++) for (let k = lo[2]; k <= hi[2]; k++) file(key(i, j, k), s);
  }
  const near = (q: Vec, { s, lo, hi }: Shape) => {
    if (q[0] < lo[0] || q[0] > hi[0] || q[1] < lo[1] || q[1] > hi[1] || q[2] < lo[2] || q[2] > hi[2]) return false;
    const d = s.length === 1 ? length(sub(q, s[0])) : s.length === 2 ? toSegment(q, s[0], s[1]) : toTriangle(q, s[0], s[1], s[2]);
    return d <= distance;
  };
  const nearFiled = (q: Vec) => {
    const [i, j, k] = [cell(q[0]), cell(q[1]), cell(q[2])];
    for (let di = -1; di <= 1; di++)
      for (let dj = -1; dj <= 1; dj++) for (let dk = -1; dk <= 1; dk++) for (const s of grid.get(key(i + di, j + dj, k + dk)) ?? []) if (near(q, s)) return true;
    return false;
  };
  const nearLoose = (q: Vec) => loose.some((s) => near(q, s));
  let best: AwayPeak | null = null;
  let kept = 0;
  const of = Math.floor(r.points.length / 3);
  for (let i = 0; i < of; i++) {
    const q: Vec = [r.points[3 * i], r.points[3 * i + 1], r.points[3 * i + 2]];
    if (nearFiled(q) || nearLoose(q)) continue;
    kept++;
    const s = values[i];
    if (best === null || s > best.stress) best = { stress: s, at: q, kept: 0, of };
  }
  return best === null ? null : { ...best, kept };
}

/**
 * The weights (on a, b, c, adding to 1) of the point of the filled triangle a, b, c nearest to p: by the regions of
 * the triangle's plane (inside, beside one side, past one corner), each found from dot products of p − corner with the
 * two sides from that corner. A triangle of no area gives the nearest point of its sides.
 */
export function nearestWeights(p: readonly number[], a: readonly number[], b: readonly number[], c: readonly number[]): Vec {
  const ab = sub(b, a);
  const ac = sub(c, a);
  const ap = sub(p, a);
  const d1 = dot(ab, ap);
  const d2 = dot(ac, ap);
  if (d1 <= 0 && d2 <= 0) return [1, 0, 0];
  const bp = sub(p, b);
  const d3 = dot(ab, bp);
  const d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return [0, 1, 0];
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) {
    const v = d1 / (d1 - d3);
    return [1 - v, v, 0];
  }
  const cp = sub(p, c);
  const d5 = dot(ab, cp);
  const d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return [0, 0, 1];
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) {
    const w = d2 / (d2 - d6);
    return [1 - w, 0, w];
  }
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / (d4 - d3 + (d5 - d6));
    return [0, 1 - w, w];
  }
  const sum = va + vb + vc;
  if (!(sum > 0)) {
    // No area: the nearest of the three sides, each as a segment.
    const ends: [number, number][] = [[0, 1], [1, 2], [2, 0]];
    const corners = [a, b, c];
    let best: Vec = [1, 0, 0];
    let far = Infinity;
    for (const [i, j] of ends) {
      const u = sub(corners[j], corners[i]);
      const l2 = dot(u, u);
      const t = l2 > 0 ? Math.min(1, Math.max(0, dot(sub(p, corners[i]), u) / l2)) : 0;
      const d = toSegment(p, corners[i], corners[j]);
      if (d < far) {
        far = d;
        best = [0, 0, 0];
        best[i] = 1 - t;
        best[j] += t;
      }
    }
    return best;
  }
  return [va / sum, vb / sum, vc / sum];
}

/** The surface point nearest a point: its triangle (by number), the triangle's three points (by index), their weights, and how far away it is. */
export interface Nearest {
  triangle: number;
  corners: [number, number, number];
  weights: Vec;
  gap: number;
}

/**
 * The surface point nearest to p (the first triangle where two are as near): of the triangles of `triangles` over the
 * points `points` (x y z each), each point moved by `moved` times its `displacement` when one is given (the bent part
 * as the view draws it, run.ts bentMesh). Null with no triangle, or p not three real numbers.
 */
export function nearestOnSurface(points: readonly number[], triangles: readonly number[], p: readonly number[], displacement: readonly number[] | null = null, moved = 0): Nearest | null {
  if (!(Number.isFinite(p[0]) && Number.isFinite(p[1]) && Number.isFinite(p[2]))) return null;
  const at = (i: number): Vec =>
    displacement === null
      ? [points[3 * i], points[3 * i + 1], points[3 * i + 2]]
      : [points[3 * i] + moved * displacement[3 * i], points[3 * i + 1] + moved * displacement[3 * i + 1], points[3 * i + 2] + moved * displacement[3 * i + 2]];
  let best: Nearest | null = null;
  for (let t = 0; 3 * t + 2 < triangles.length; t++) {
    const ix: [number, number, number] = [triangles[3 * t], triangles[3 * t + 1], triangles[3 * t + 2]];
    const [a, b, c] = ix.map(at);
    const w = nearestWeights(p, a, b, c);
    const q = [0, 1, 2].map((k) => w[0] * a[k] + w[1] * b[k] + w[2] * c[k]);
    const d = length(sub(p, q));
    if (d < (best?.gap ?? Infinity)) best = { triangle: t, corners: ix, weights: w, gap: d };
  }
  return best;
}

/** A per-point value read at a surface point: the points' values weighted across its triangle. */
export const weighted = (n: Pick<Nearest, "corners" | "weights">, values: readonly number[]): number =>
  n.weights[0] * values[n.corners[0]] + n.weights[1] * values[n.corners[1]] + n.weights[2] * values[n.corners[2]];

/**
 * The stress an answer shows at the surface point nearest to p: the colour map's own reading, the points' stresses
 * weighted across the nearest triangle (the first, where two are as near); `values` (one per point) read the same way
 * in their place. Null on an answer with no triangle.
 */
export function stressAt(r: Pick<StressTestResult, "points" | "triangles" | "vonMises">, p: readonly number[], values: readonly number[] = r.vonMises): number | null {
  const n = nearestOnSurface(r.points, r.triangles, p);
  return n === null ? null : weighted(n, values);
}
