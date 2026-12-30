// Circuit lines on the faces of the home screen's turning part: each flat face carries a few lines that run square and at
// 45°, as on a board, starting and ending in a round pad, kept clear of the face's edges and of each other. Worked out
// once for a shape (seeded, so the same part always has the same lines); home-backdrop.ts draws them as it turns.
import type { FaceGroups } from "./home-backdrop.ts";

type P2 = [number, number];
export interface FaceTrace {
  /** The flat face it lies on (its number in the groups). */
  group: number;
  /** Its corners, in the shape's own frame, a hair above the face. */
  points: [number, number, number][];
  /** How far along the line each corner is (0 at the first). */
  along: number[];
  /** Where in its round the light on it starts, 0 to 1. */
  phase: number;
}

/** The spacing of the lines, in shape units (the shape's farthest point is 1 from its middle). */
export const TRACE_GRID = 0.1;
/** Faces a line of this many grid steps would not fit on carry none. */
const LEAST_STEPS = 3;
/** How far above the face the lines are, so the face never covers them. */
const ABOVE_FACE = 0.004;
const STEPS: readonly P2[] = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];

/** Two directions at right angles in the face with this normal; on an upright face the second runs straight up. */
export function faceAxes([x, y, z]: readonly number[]): { u: [number, number, number]; v: [number, number, number] } {
  if (Math.abs(z) > 0.9) return { u: [1, 0, 0].map((c) => c - x * [x, y, z][0]) as [number, number, number], v: [0, Math.sign(z), 0] };
  const flat = Math.hypot(x, y);
  const u: [number, number, number] = [-y / flat, x / flat, 0];
  return { u, v: [y * u[2] - z * u[1], z * u[0] - x * u[2], x * u[1] - y * u[0]] };
}

/** Whether (px, py) is inside the triangle a b c, either way round. */
export function inTriangle(px: number, py: number, a: P2, b: P2, c: P2): boolean {
  const side = (p: P2, q: P2) => (q[0] - p[0]) * (py - p[1]) - (q[1] - p[1]) * (px - p[0]);
  const [s, t, r] = [side(a, b), side(b, c), side(c, a)];
  return (s >= 0 && t >= 0 && r >= 0) || (s <= 0 && t <= 0 && r <= 0);
}

export function faceTraces(groups: FaceGroups, positions: ArrayLike<number>, indices: ArrayLike<number>, rnd: () => number): FaceTrace[] {
  const out: FaceTrace[] = [];
  groups.tris.forEach((tris, group) => {
    const n = groups.normals[group];
    const { u, v } = faceAxes(n);
    const flat = (i: number): P2 => [0, 1].map((k) => [u, v][k].reduce((s, c, j) => s + c * positions[3 * i + j], 0)) as P2;
    const corners = tris.map((t) => [0, 1, 2].map((k) => flat(indices[3 * t + k])) as [P2, P2, P2]);
    const lo = [0, 1].map((k) => Math.min(...corners.flat().map((p) => p[k])));
    const hi = [0, 1].map((k) => Math.max(...corners.flat().map((p) => p[k])));
    const [nu, nv] = [0, 1].map((k) => Math.floor((hi[k] - lo[k]) / TRACE_GRID));
    if (Math.max(nu, nv) < LEAST_STEPS || Math.min(nu, nv) < 1 || tris.length > 60) return;
    const middle = [0, 1].map((k) => (lo[k] + hi[k]) / 2);
    const at = (i: number, j: number): P2 => [middle[0] + (i - nu / 2) * TRACE_GRID, middle[1] + (j - nv / 2) * TRACE_GRID];
    const inside = (x: number, y: number) => corners.some(([a, b, c]) => inTriangle(x, y, a, b, c));
    /** Free: on the face with most of a grid step to spare all round, and on no line yet. */
    const used = new Set<string>();
    const free = (i: number, j: number) => {
      if (used.has(`${i} ${j}`)) return false;
      const [x, y] = at(i, j);
      return [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].every(([a, b]) => inside(x + a * 0.7 * TRACE_GRID, y + b * 0.7 * TRACE_GRID));
    };
    const wanted = Math.min(9, Math.round((nu * nv) / 14) + 1);
    for (let tries = 0, made = 0; tries < wanted * 8 && made < wanted; tries++) {
      let [i, j] = [Math.floor(rnd() * (nu + 1)), Math.floor(rnd() * (nv + 1))];
      if (!free(i, j)) continue;
      let way = 2 * Math.floor(rnd() * 4);
      const cells: P2[] = [[i, j]];
      const bends: P2[] = [[i, j]];
      const mine = new Set([`${i} ${j}`]);
      for (let leg = 0; leg < 4; leg++) {
        const steps = 1 + Math.floor(rnd() * 5);
        let went = 0;
        for (let s = 0; s < steps; s++) {
          const [a, b] = [i + STEPS[way][0], j + STEPS[way][1]];
          if (!free(a, b) || mine.has(`${a} ${b}`)) break;
          [i, j] = [a, b];
          mine.add(`${i} ${j}`);
          cells.push([i, j]);
          went += 1;
        }
        if (went > 0) bends.push([i, j]);
        way = (way + (rnd() < 0.5 ? 1 : 7)) % 8; // 45° to one side or the other
      }
      if (cells.length <= LEAST_STEPS) continue;
      for (const c of mine) used.add(c);
      const points = bends.map(([a, b]) => {
        const [x, y] = at(a, b);
        const off = groups.offsets[group] + ABOVE_FACE;
        return [0, 1, 2].map((k) => u[k] * x + v[k] * y + n[k] * off) as [number, number, number];
      });
      const along = [0];
      for (let k = 1; k < points.length; k++) along.push(along[k - 1] + Math.hypot(...points[k].map((c, q) => c - points[k - 1][q])));
      out.push({ group, points, along, phase: rnd() });
      made += 1;
    }
  });
  return out;
}

/** Where on a line the light is `seconds` in: it runs the line once a round of ROUND_S seconds, then rests; null while it rests. */
export const ROUND_S = 7;
export const LIGHT_SPEED = 0.35;
export function lightAt(trace: FaceTrace, seconds: number): [number, number, number] | null {
  const round = ((((seconds / ROUND_S + trace.phase) % 1) + 1) % 1) * ROUND_S;
  const d = round * LIGHT_SPEED;
  const last = trace.along.length - 1;
  if (d > trace.along[last]) return null;
  let k = 1;
  while (k < last && trace.along[k] < d) k++;
  const f = (d - trace.along[k - 1]) / (trace.along[k] - trace.along[k - 1]);
  return [0, 1, 2].map((q) => trace.points[k - 1][q] + f * (trace.points[k][q] - trace.points[k - 1][q])) as [number, number, number];
}
