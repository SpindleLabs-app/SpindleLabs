// Corners that stay together (Ben, 2026-12-22: a dragged corner came apart,
// and its two ends would not go back together). Lines drawn by hand share
// one point at a corner, so they always move as one. Sketches made another
// way (our samples, a file from elsewhere) may give every line two points
// of its own that only sit on the same spot: they looked joined, but a drag
// or a dimension moved one and left the other behind.
//
// Pure functions on one sketch; solving is point-drag.ts's and
// constraints.ts's.
//
// - `joinedCorners`: every spot where two or more points of curves have
//   exactly the same coordinates becomes one shared point (the first
//   listed), as if drawn by hand. No point moves: the coordinates are equal
//   to the last bit, never "near". Run by the edits that move points (a
//   drag, a constraint, a dimension) on the sketch they edit, inside their
//   own undo step; a saved sketch nobody edits is left as it is. Left out:
//   points that follow a body (what they are tied to is the body's to say),
//   points on their own (the Point tool's), ends a coincident constraint
//   ties already (it stays), and a spot where joining would give a curve
//   one point twice or shut a dimension to nothing.
// - `joinPoints`: one point let go on another (the drop of a drag).
// - `separated`: one curve's end taken off its corner on purpose (Separate).

import type { DesignDocument, Sketch, SketchConstraint, SketchCurve } from "./document.ts";
import { counted, curvePoints, heldByBody } from "./document.ts";
import { coincidentRoot, followingPoints } from "./constraints.ts";
import { madePoints } from "./projection.ts";
import { lonePoints, movePoint } from "./sketch.ts";
import { toCurve } from "./sketch-select.ts";

/** Why an end can't be joined to a point of its own curve. */
export const JOIN_SELF = "Those are two points of the same curve, so they can't be joined.";
/** Why two points a dimension keeps apart can't be joined. */
export const JOIN_SIZED = "A dimension keeps those two points apart, so they can't be joined: delete it first.";
/** Why a join that would lay one line along another is refused. */
export const JOIN_DOUBLE = "Joined there, one line would lie on top of another, so the point isn't joined.";
/** Why a projected curve's end can't be separated. */
export const SEPARATE_PROJECTED = "That curve is projected from a body's edge and follows it: it can't be separated.";

const renamedCurve = (c: SketchCurve, name: (p: string) => string): SketchCurve =>
  c.kind === "circle" ? { ...c, centre: name(c.centre) } : c.kind === "line" ? { ...c, start: name(c.start), end: name(c.end) } : { ...c, start: name(c.start), end: name(c.end), centre: name(c.centre) };

const renamedConstraint = (c: SketchConstraint, name: (p: string) => string): SketchConstraint =>
  c.kind === "diameter" ? c : c.kind === "fix" ? { ...c, point: name(c.point) } : { ...c, a: name(c.a), b: name(c.b) };

/** What a constraint says, whichever way round its points are named: two that say the same are one. A dimension is always its own (its label is the user's to change). */
const saying = (c: SketchConstraint): string => (c.kind === "diameter" || c.kind === "distance" ? c.id : c.kind === "fix" ? `fix ${c.point}` : `${c.kind} ${[c.a, c.b].sort().join(" ")}`);

/**
 * The sketch with each point in `into` replaced by the one it names, in its
 * curves and constraints, and gone from its points. A constraint left
 * between a point and itself, or saying what an older one already says, goes.
 */
function merged(sketch: Sketch, into: ReadonlyMap<string, string>): Sketch {
  const name = (p: string) => into.get(p) ?? p;
  const touched = (ps: readonly string[]) => ps.some((p) => into.has(p));
  const said = new Set<string>();
  const constraints: SketchConstraint[] = [];
  for (const c of sketch.constraints) {
    const named = c.kind === "diameter" ? [] : c.kind === "fix" ? [c.point] : [c.a, c.b];
    const now = touched(named) ? renamedConstraint(c, name) : c;
    if (now.kind !== "diameter" && now.kind !== "fix" && now.a === now.b) continue;
    if (now !== c && said.has(saying(now))) continue;
    said.add(saying(now));
    constraints.push(now);
  }
  return { ...sketch, points: sketch.points.filter((p) => !into.has(p.id)), curves: sketch.curves.map((c) => (touched(curvePoints(c)) ? renamedCurve(c, name) : c)), constraints };
}

/** The sketch with its touching corners joined (see the top comment), itself when there are none, and the point each joined one became. */
export function joinedCorners(sketch: Sketch): { sketch: Sketch; into: ReadonlyMap<string, string> } {
  const follows = followingPoints(sketch);
  const alone = lonePoints(sketch);
  const spots = new Map<string, string[]>();
  for (const p of sketch.points) {
    if (follows.has(p.id) || alone.has(p.id)) continue;
    const at = `${p.x} ${p.y}`; // the shortest text that reads back as the same double, so equal only for equal numbers (−0 is 0)
    spots.set(at, [...(spots.get(at) ?? []), p.id]);
  }
  const into = new Map<string, string>();
  // Pairs one spot must not make one: a curve's own points, and two a dimension keeps apart.
  const apart = [...sketch.curves.map(curvePoints), ...sketch.constraints.flatMap((c) => (c.kind === "distance" ? [[c.a, c.b]] : []))];
  const spotOf = new Map<string, string>();
  for (const [at, ids] of spots) if (ids.length > 1) for (const p of ids) spotOf.set(p, at);
  for (const ps of apart) {
    const at = ps.flatMap((p) => spotOf.get(p) ?? []);
    for (const [k, s] of at.entries()) if (at.indexOf(s) !== k) spots.delete(s);
  }
  // Ends a coincident ties already move as one: they stay two points, so no constraint the user made goes away.
  const root = coincidentRoot(sketch);
  for (const ids of spots.values()) {
    const tied = new Set([root(ids[0])]);
    for (const p of ids.slice(1)) {
      if (!tied.has(root(p))) into.set(p, ids[0]);
      tied.add(root(p));
    }
  }
  return into.size === 0 ? { sketch, into } : { sketch: merged(sketch, into), into };
}

/** `joinedCorners` on sketch `sketchId` of the design; the design itself when nothing joins. */
export function withJoinedCorners(doc: DesignDocument, sketchId: string): { doc: DesignDocument; into: ReadonlyMap<string, string> } {
  const sketch = doc.sketches.find((s) => s.id === sketchId);
  if (!sketch) throw new Error(`there is no sketch ${sketchId} in the design`);
  const got = joinedCorners(sketch);
  return got.sketch === sketch ? { doc, into: got.into } : { doc: { ...doc, sketches: doc.sketches.map((s) => (s === sketch ? got.sketch : s)) }, into: got.into };
}

/** Whether curves `c` and `d` are lines between the same two points. */
const sameLine = (c: SketchCurve, d: SketchCurve): boolean => c.kind === "line" && d.kind === "line" && ((c.start === d.start && c.end === d.end) || (c.start === d.end && c.end === d.start));

/** Why point `from` can't be joined to point `onto`, or null. */
export function joinProblem(sketch: Sketch, from: string, onto: string): string | null {
  if (from === onto || sketch.curves.some((c) => curvePoints(c).includes(from) && curvePoints(c).includes(onto))) return JOIN_SELF;
  if (sketch.constraints.some((c) => c.kind === "distance" && ((c.a === from && c.b === onto) || (c.a === onto && c.b === from)))) return JOIN_SIZED;
  const moved = sketch.curves.filter((c) => curvePoints(c).includes(from)).map((c) => renamedCurve(c, (p) => (p === from ? onto : p)));
  if (moved.some((m) => sketch.curves.some((c) => c.id !== m.id && sameLine(m, c)))) return JOIN_DOUBLE;
  return null;
}

/** The sketch with point `from` made point `onto` (`joinProblem` null, `from` following no body): everything drawn from it is drawn from `onto`, where `onto` is. */
export function joinPoints(sketch: Sketch, from: string, onto: string): Sketch {
  const joined = merged(sketch, new Map([[from, onto]]));
  // A constraint left naming only points that follow a body could only fight it (#517), and the design would not open again.
  const follows = followingPoints(joined);
  const constraints = joined.constraints.filter((c) => !heldByBody(c, follows));
  return constraints.length === joined.constraints.length ? joined : { ...joined, constraints };
}

/** The curves with an end (or centre) exactly where point `pointId` is, whether they share it or only touch there. */
export function curvesAt(sketch: Sketch, pointId: string): SketchCurve[] {
  const at = sketch.points.find((p) => p.id === pointId);
  if (!at) return [];
  const here = new Set(sketch.points.filter((p) => p.x === at.x && p.y === at.y).map((p) => p.id));
  return sketch.curves.filter((c) => curvePoints(c).some((p) => here.has(p)));
}

/**
 * The curve Separate takes off the corner at `pointId`, pressed at `at`:
 * the one lit under the pointer (`lit`) when it meets there, else the
 * nearest to the press, the later drawn on a tie. A projected curve never
 * comes off. Null when nothing there can.
 */
export function curveToSeparate(sketch: Sketch, pointId: string, lit: string | null, at: readonly [number, number] | null): string | null {
  const made = new Set((sketch.projected ?? []).map((p) => p.made));
  const here = curvesAt(sketch, pointId).filter((c) => !made.has(c.id));
  if (here.some((c) => c.id === lit)) return lit;
  let best: string | null = null;
  let nearest = Infinity;
  for (const c of here) {
    const d = at === null ? 0 : toCurve(sketch, c, [at[0], at[1]]);
    if (d <= nearest) [best, nearest] = [c.id, d];
  }
  return best;
}

/**
 * Curve `curveId` taken off the corner at `pointId` on purpose: its end
 * there is a point of its own, at the same place, which nothing else is
 * drawn from. The curve keeps what was said about itself (a horizontal, a
 * vertical or a length between its own two points); a Fix stays with the
 * corner, and what tied the end to other points (a coincident, a pin on a
 * body's edge) is taken off. `point` is the end to drag. Refused for a
 * projected curve, which follows its edge.
 */
export function separated(doc: DesignDocument, sketchId: string, pointId: string, curveId: string): { doc: DesignDocument; point: string } | { refused: string } {
  const sketch = doc.sketches.find((s) => s.id === sketchId);
  const at = sketch?.points.find((p) => p.id === pointId);
  const curve = sketch?.curves.find((c) => c.id === curveId);
  if (!sketch || !at || !curve) throw new Error(`sketch ${sketchId} has no point ${pointId} or curve ${curveId}`);
  if ((sketch.projected ?? []).some((p) => p.made === curveId)) return { refused: SEPARATE_PROJECTED };
  const end = curvePoints(curve).find((id) => {
    const p = sketch.points.find((q) => q.id === id)!;
    return p.x === at.x && p.y === at.y;
  });
  if (end === undefined) throw new Error(`curve ${curveId} has no end at point ${pointId}`);
  const shared = sketch.curves.some((c) => c !== curve && curvePoints(c).includes(end));
  const projected = (sketch.projected ?? []).some((p) => madePoints(sketch, p).includes(end));
  if (!shared && !projected) {
    // Its own point already: only what ties it goes (a coincident, and its pin, which `movePoint` takes off with what only that pin made the sketch built on).
    const constraints = sketch.constraints.filter((c) => !(c.kind === "coincident" && (c.a === end || c.b === end)));
    const loose = constraints.length === sketch.constraints.length ? doc : { ...doc, sketches: doc.sketches.map((s) => (s === sketch ? { ...s, constraints } : s)) };
    return { point: end, doc: sketch.pins?.some((p) => p.point === end) ? movePoint(loose, sketchId, end, at.x, at.y) : loose };
  }
  const point = `point-${doc.nextId}`;
  const name = (p: string) => (p === end ? point : p);
  // What is about this curve alone goes with it: a constraint on two of its points, unless another curve has both too.
  const own = (c: SketchConstraint): boolean => {
    if (c.kind !== "horizontal" && c.kind !== "vertical" && c.kind !== "distance") return false;
    const both = (q: SketchCurve) => curvePoints(q).includes(c.a) && curvePoints(q).includes(c.b);
    return (c.a === end || c.b === end) && both(curve) && !sketch.curves.some((q) => q !== curve && both(q));
  };
  const curves = sketch.curves.map((c) => (c === curve ? renamedCurve(c, name) : c));
  const constraints = sketch.constraints.map((c) => (own(c) ? renamedConstraint(c, name) : c));
  const next: Sketch = { ...sketch, points: [...sketch.points, { ...at, id: point }], curves, constraints };
  return { point, doc: { ...doc, nextId: counted(doc.nextId + 1), sketches: doc.sketches.map((s) => (s === sketch ? next : s)) } };
}
