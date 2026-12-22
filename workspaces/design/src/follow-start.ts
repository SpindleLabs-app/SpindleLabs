// Where a sketch's own points start from when a body it follows has changed
// (the gingerbread house, Ben 2026-12-22). A distance has no direction: a
// frame's corner 3 mm left of a window's corner is also 3 mm away on its
// right. The solver goes to the nearest answer, so when the window's corner
// moved 15 mm left past the frame's corner, still where it was, the nearest
// answer was 3 mm to its right: the frame turned inside out, or, when only
// a helper point crossed over, a part moved to the wrong side without a
// word.
//
// So before solving, the sketch's own points are carried along: the least
// movement that keeps every constraint to first order as the sketch was
// drawn, given where the followed points went. For points tied by level,
// upright and distance ties square to the axes this is already the answer;
// for the rest the solver finishes from there, on the side it was drawn.
//
// Written J u = 0: one row a constraint, u each point's (x, y) movement,
// the followed points' known. An arc's ends being one distance from its
// centre is left to the solver: it says nothing of a side, and followed as
// a straight line it swings a loose arc round (#545 item 1). The least u
// is found by conjugate gradients on the normal equations from u = 0
// (Hestenes and Stiefel 1952), which stays in the row space, so what
// nothing ties stays put.

import type { SketchXY } from "@fission/core";
import type { Sketch } from "./document.ts";

/** Steps a mm the movements are rounded to. */
const GRID = 2 ** 36;

/** One row of J: how the constraint changes with each named point's movement. */
type Row = readonly (readonly [point: string, x: number, y: number])[];

/** The constraints' rows at `sketch`'s points as they are, each of unit size a point. */
function rowsOf(sketch: Sketch): Row[] {
  const at = new Map(sketch.points.map((p) => [p.id, p]));
  const toward = (a: string, b: string): SketchXY | null => {
    const [p, q] = [at.get(a), at.get(b)];
    if (!p || !q) return null;
    const d = Math.hypot(p.x - q.x, p.y - q.y);
    return d > 0 ? [(p.x - q.x) / d, (p.y - q.y) / d] : null;
  };
  const rows: Row[] = [];
  for (const c of sketch.constraints) {
    if (c.kind === "horizontal" || c.kind === "coincident") rows.push([[c.a, 0, 1], [c.b, 0, -1]]);
    if (c.kind === "vertical" || c.kind === "coincident") rows.push([[c.a, 1, 0], [c.b, -1, 0]]);
    if (c.kind === "fix") rows.push([[c.point, 1, 0]], [[c.point, 0, 1]]);
    if (c.kind === "distance") {
      const d = toward(c.a, c.b);
      if (d) rows.push([[c.a, d[0], d[1]], [c.b, -d[0], -d[1]]]);
    }
  }
  return rows;
}

/**
 * `followed` (sketch `before` with its followed points where their bodies
 * put them) with each of its own points carried along with them, as the top
 * comment says. `follows` names the followed points. The sketch itself when
 * none of its own points is tied to one that moved.
 */
export function carriedAlong(before: Sketch, followed: Sketch, follows: ReadonlySet<string>): Sketch {
  const was = new Map(before.points.map((p) => [p.id, p]));
  const known = new Map<string, SketchXY>();
  for (const p of followed.points) if (follows.has(p.id)) known.set(p.id, [p.x - was.get(p.id)!.x, p.y - was.get(p.id)!.y]);
  const own = followed.points.filter((p) => !follows.has(p.id)).map((p) => p.id);
  const index = new Map(own.map((id, i) => [id, 2 * i]));
  // Each row's own part as [unknown, factor], and what the followed points' movement leaves it to make up.
  const rows = rowsOf(before).map((row) => {
    const mine: [number, number][] = [];
    let owed = 0;
    for (const [id, x, y] of row) {
      const i = index.get(id);
      const k = known.get(id);
      if (i !== undefined) mine.push([i, x], [i + 1, y]);
      else if (k) owed -= x * k[0] + y * k[1];
    }
    return { mine, owed };
  });
  const u = new Float64Array(2 * own.length);
  const r = Float64Array.from(rows, (q) => q.owed);
  const back = (v: Float64Array) => {
    const out = new Float64Array(u.length);
    rows.forEach((q, j) => q.mine.forEach(([i, f]) => (out[i] += f * v[j])));
    return out;
  };
  const size = (v: Float64Array) => v.reduce((t, x) => t + x * x, 0);
  let s = back(r);
  let d = s.slice();
  let gamma = size(s);
  const enough = gamma * 1e-24;
  // Exact in at most one step an unknown; twice that covers rounding.
  for (let n = 0; n < 2 * u.length && gamma > enough && gamma > 0; n++) {
    const q = Float64Array.from(rows, (row) => row.mine.reduce((t, [i, f]) => t + f * d[i], 0));
    const along = size(q);
    if (!(along > 0)) break;
    const step = gamma / along;
    for (let i = 0; i < u.length; i++) u[i] += step * d[i];
    for (let j = 0; j < r.length; j++) r[j] -= step * q[j];
    s = back(r);
    const next = size(s);
    d = d.map((x, i) => s[i] + (next / gamma) * x);
    gamma = next;
  }
  // Rounding noise off (a 2⁻³⁶ mm step, far under any tolerance): 25 mm left is 25, not 24.999999999999996.
  const tidy = u.map((x) => Math.round(x * GRID) / GRID);
  if (tidy.every((x) => x === 0) || !tidy.every(Number.isFinite)) return followed;
  return { ...followed, points: followed.points.map((p) => {
    const i = index.get(p.id);
    return i === undefined || (tidy[i] === 0 && tidy[i + 1] === 0) ? p : { ...p, x: p.x + tidy[i], y: p.y + tidy[i + 1] };
  }) };
}
