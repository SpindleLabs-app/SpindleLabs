// Dimensions from a body (bug-reports #88): "10 mm from the edge", so a hole or a pocket keeps its place when the body changes size.
//
// The kernel's solver knows a distance between two points, not from a point to a line, nor across or up alone. So such a
// dimension is kept as what the solver has, with up to two points of its own (`helperPoints`), nothing new in the file:
//
//   from an upright edge, across only          from a corner, across and up
//
//        T (the edge's middle, pinned)              T ———— F   F level with T, straight below P
//        |                                               |
//        F ———— P                                        P
//
// T follows the body (a pin, face-edges.ts). The foot F is tied to T and to the sketch's own point P by one Horizontal and one
// Vertical, so the distance F to P (and T to F) is exactly across or up, and P keeps it wherever the body takes T. A foot is
// made at the exact coordinates of the two it is tied to, so its ties hold as drawn. The helpers' own ties are not drawn, they are
// not counted as points of the drawing, and they go when their dimension is deleted (`withoutLooseHelpers`).
//
// What a pick means:
// - a body's edge, level or upright in the sketch: the distance square to it. A slanted one is refused in words (the solver has
//   no angle yet), as is an edge not parallel to the line picked with it.
// - a body's corner, or a round edge (its centre): how far across and how far up, both, so nothing is left to slide round the
//   corner. With a line of the sketch, only the distance square to the line.
//
// Pure, but for `addBodyDimension`, which asks the kernel's solver as every constraint does.

import type { KernelCalls, SketchXY } from "@fission/core";
import { dimensionProblem, followingPoints, LEVEL_ROUNDING, levelKind, type Added } from "./constraints.ts";
import { DIMENSION_LIMITS, type DesignDocument, type Sketch } from "./document.ts";
import type { EdgeTarget, SketchPin } from "./face-edges.ts";
import { faceFeature, isFacePlane } from "./face-sketch.ts";
import { drawPoint, pinNewPoints } from "./sketch.ts";
import { addOverHolds } from "./snap-holds.ts";
import { toSegment } from "./sketch-select.ts";
import { nearestOn, SAME_PLACE, type EdgeCurve } from "./snap.ts";

/** A body's corner or centre, or one of its straight edges, that the Dimension tool measures from. */
export interface BodyPick {
  /** An edge is measured square to; a point across and up. */
  on: "edge" | "point";
  /** What is followed: the corner, the centre, or the edge's middle. */
  target: EdgeTarget;
  /** The edge, end to end; the point twice. */
  line: readonly [SketchXY, SketchXY];
  /** The point of the sketch that follows it already, when the pick was that point. */
  point?: string;
  /** Where the mark goes: the place on the edge nearest the pointer, or the point. */
  at: SketchXY;
}

/** A dimension from a body waiting for its sizes: the sketch's own point, what it is measured from, and each size as drawn (in mm, above 0). One left out is not dimensioned. */
export interface BodyDimension {
  kind: "body";
  own: string;
  from: BodyPick;
  across?: number;
  up?: number;
}

/** Why a body pick makes no dimension with what was picked in the sketch. */
export const SLANTED_EDGE = "That edge is slanted in this sketch, and a distance to a slanted edge isn't possible yet: click one of its corners instead.";
export const SLANTED_LINE = "That line is slanted, so it has no one distance to the body: click one of its ends instead.";
export const NOT_PARALLEL = "That line isn't parallel to that edge, so there is no one distance between them: click one of the line's ends instead.";
export const OWN_FOLLOWS = "That already follows a body's edge, so the body says where it is: a dimension could only fight it.";
export const ON_IT = "Those two are already in line, less than 0.001 mm apart, so there is no distance to type.";

/**
 * What of a body the Dimension tool takes at `at`: the nearest corner or centre within `reach` mm, else the nearest straight edge,
 * or a round one (its centre). An edge's middle is no pick of its own: a click there means the edge. Null for nothing, or an edge
 * whose name can't be followed.
 */
export function bodyPickAt(targets: readonly EdgeTarget[], curves: readonly EdgeCurve[], at: SketchXY, reach: number): BodyPick | null {
  const apart = (p: SketchXY, q: SketchXY) => Math.hypot(p[0] - q[0], p[1] - q[1]);
  let best: BodyPick | null = null;
  let nearest = Infinity;
  for (const t of targets) {
    const d = apart(t.at, at);
    if (t.kind !== "midpoint" && d <= reach && d < nearest) [best, nearest] = [{ on: "point", target: t, line: [t.at, t.at], at: t.at }, d];
  }
  if (best !== null) return best;
  for (const c of curves) {
    const on = nearestOn(c, at);
    if (on === null) continue;
    const d = c.kind === "line" ? toSegment(at, c.a, c.b) : apart(on, at);
    if (!(d <= reach && d < nearest)) continue;
    const middle: SketchXY = c.kind === "line" ? [(c.a[0] + c.b[0]) / 2, (c.a[1] + c.b[1]) / 2] : c.centre;
    const target = targets.find((t) => t.kind === (c.kind === "line" ? "midpoint" : "centre") && apart(t.at, middle) <= SAME_PLACE);
    if (target) [best, nearest] = [c.kind === "line" ? { on: "edge", target, line: [c.a, c.b], at: on } : { on: "point", target, line: [target.at, target.at], at: on }, d];
  }
  return best;
}

/** Point `id` of the sketch as a body pick, when it follows a body by a pin; null for any other point (a projected one is dimensioned to as before). */
export function pinnedPick(sketch: Pick<Sketch, "points" | "pins">, id: string): BodyPick | null {
  const [p, pin] = [sketch.points.find((q) => q.id === id), sketch.pins?.find((q) => q.point === id)];
  if (!p || !pin) return null;
  const at: SketchXY = [p.x, p.y];
  return { on: "point", target: { at, kind: pin.kind, name: pin.name, feature: pin.feature ?? "" }, line: [at, at], point: id, at };
}

/** What the picks make: a dimension waiting for its sizes, or why not. `own` is a point of the sketch or a line of it, by id. */
export function bodyDimension(sketch: Sketch, own: { point: string } | { line: string }, from: BodyPick): BodyDimension | { refused: string } {
  const at = new Map(sketch.points.map((p) => [p.id, p]));
  const follows = followingPoints(sketch);
  let axes: { across: boolean; up: boolean } = { across: true, up: true };
  const square = (a: { x: number; y: number }, b: { x: number; y: number }) => {
    const kind = levelKind(a, b);
    return kind === null ? null : { across: kind === "vertical", up: kind === "horizontal" };
  };
  const [a, b] = from.line.map(([x, y]) => ({ x, y }));
  let point: string;
  if ("line" in own) {
    const line = sketch.curves.find((c) => c.id === own.line);
    if (line?.kind !== "line") throw new Error(`sketch ${sketch.id} has no line ${own.line}`);
    const lies = square(at.get(line.start)!, at.get(line.end)!);
    if (lies === null) return { refused: SLANTED_LINE };
    axes = lies;
    const free = [line.start, line.end].find((p) => !follows.has(p));
    if (free === undefined) return { refused: OWN_FOLLOWS };
    point = free;
  } else point = own.point;
  if (follows.has(point)) return { refused: OWN_FOLLOWS };
  if (from.on === "edge") {
    const lies = square(a, b);
    if (lies === null) return { refused: SLANTED_EDGE };
    if ("line" in own && lies.across !== axes.across) return { refused: NOT_PARALLEL };
    axes = lies;
  }
  const p = at.get(point)!;
  const [dx, dy] = [Math.abs(p.x - from.target.at[0]), Math.abs(p.y - from.target.at[1])];
  // Across and up from a point, one of them nothing: in line with it, which is held as it is (`addBodyDimension`).
  const both = axes.across && axes.up;
  const across = axes.across && !(both && dx <= LEVEL_ROUNDING) ? dx : undefined;
  const up = axes.up && !(both && dy <= LEVEL_ROUNDING) ? dy : undefined;
  if (across === undefined && up === undefined) return { refused: ON_IT };
  if ([across, up].some((d) => d !== undefined && d < DIMENSION_LIMITS.min)) return { refused: ON_IT };
  return { kind: "body", own: point, from, ...(across === undefined ? {} : { across }), ...(up === undefined ? {} : { up }) };
}

/** The sizes' lines as they would be drawn: [from, to] for each, in the sketch; none for a point that is gone. */
export function bodyDimensionSpans(sketch: Sketch, d: BodyDimension): (readonly [SketchXY, SketchXY])[] {
  const p = sketch.points.find((q) => q.id === d.own);
  if (!p) return [];
  const [x, y] = d.from.target.at;
  if (d.across !== undefined && d.up !== undefined) return [[[x, y], [p.x, y]], [[p.x, y], [p.x, p.y]]];
  return d.across !== undefined ? [[[x, p.y], [p.x, p.y]]] : [[[p.x, y], [p.x, p.y]]];
}

/**
 * The dimension put in the sketch with its sizes as given, solved by the kernel, or refused with nothing changed. One undo step for
 * the caller. Of an across and an up, one that others hold already is left out; both held already is refused as any dimension is.
 */
export async function addBodyDimension(kernel: KernelCalls, given: DesignDocument, sketchId: string, d: BodyDimension): Promise<Added & { gave?: true }> {
  for (const v of [d.across, d.up]) {
    const problem = v === undefined ? null : dimensionProblem(v);
    if (problem !== null) return { refused: problem, fighting: [] };
  }
  const sketchOf = (doc: DesignDocument) => doc.sketches.find((s) => s.id === sketchId)!;
  const start = sketchOf(given);
  const known = new Set(start.constraints.map((c) => c.id));
  const own = start.points.find((p) => p.id === d.own);
  if (!own) return { refused: `The sketch has no point ${d.own}.`, fighting: [] };
  let doc = given;
  let held = d.from.point ?? followedBy(doc, sketchId, d.from.target);
  if (held === null) {
    const drawn = drawPoint(doc, sketchId, d.from.target.at);
    doc = pinNewPoints(doc, drawn.doc, sketchId, [d.from.target]);
    held = drawn.id;
  }
  const t = sketchOf(doc).points.find((p) => p.id === held);
  if (!t) return { refused: `The sketch has no point ${held}.`, fighting: [] };
  const refuse = (why: { refused: string; fighting: string[] }): Added => ({ ...why, fighting: why.fighting.filter((id) => known.has(id) || start.curves.some((c) => c.id === id)) });
  const inLine = d.from.on === "point" && (d.across === undefined ? Math.abs(own.x - t.x) <= LEVEL_ROUNDING : d.up === undefined && Math.abs(own.y - t.y) <= LEVEL_ROUNDING);
  let gave = false;
  // In line with the point: held so, and the distance is between the two themselves.
  let ends: { across?: [string, string]; up?: [string, string] };
  if (inLine) {
    const tied = await addOverHolds(kernel, doc, sketchId, { kind: d.across === undefined ? "vertical" : "horizontal", a: held, b: d.own }, [d.own]);
    if ("refused" in tied && !tied.redundant) return refuse(tied);
    if ("doc" in tied) [doc, gave] = [tied.doc, gave || tied.gave === true];
    ends = d.across === undefined ? { up: [held, d.own] } : { across: [held, d.own] };
  } else {
    const both = d.across !== undefined && d.up !== undefined;
    const foot = drawPoint(doc, sketchId, both || d.across === undefined ? [own.x, t.y] : [t.x, own.y]);
    doc = foot.doc;
    const [level, upright] = both || d.across === undefined ? [[held, foot.id], [foot.id, d.own]] : [[foot.id, d.own], [held, foot.id]];
    doc = withTies(doc, sketchId, level, upright);
    ends = both ? { across: [held, foot.id], up: [foot.id, d.own] } : d.across === undefined ? { up: [foot.id, d.own] } : { across: [foot.id, d.own] };
  }
  let last: Added | null = null;
  for (const axis of ["across", "up"] as const) {
    const [pair, value] = [ends[axis], d[axis]];
    if (pair === undefined || value === undefined) continue;
    const got = await addOverHolds(kernel, doc, sketchId, { kind: "distance", a: pair[0], b: pair[1], value }, [d.own]);
    if ("refused" in got) {
      if (!got.redundant) return refuse(got);
      last ??= got;
      continue;
    }
    doc = got.doc;
    last = got;
    gave ||= got.gave === true;
  }
  return "doc" in last! ? { doc, id: last.id, ...(gave ? { gave } : {}) } : refuse(last as { refused: string; fighting: string[] });
}

/** The point of its own (on no curve) the sketch has following `target` already, or null. */
function followedBy(doc: DesignDocument, sketchId: string, target: EdgeTarget): string | null {
  const plane = doc.timeline.features.find((f) => f.id === sketchId)?.intent.parameters.plane;
  const face = isFacePlane(plane) ? faceFeature(plane) : null;
  const same = (p: SketchPin) => p.kind === target.kind && p.name === target.name && (p.feature ?? face) === target.feature;
  return doc.sketches.find((s) => s.id === sketchId)?.pins?.find(same)?.point ?? null;
}

/** Horizontal on `level` and Vertical on `upright`, a new foot's two ties, which hold as it is placed. */
function withTies(doc: DesignDocument, sketchId: string, level: string[], upright: string[]): DesignDocument {
  const ties = [
    { id: `constraint-${doc.nextId}`, kind: "horizontal" as const, a: level[0], b: level[1] },
    { id: `constraint-${doc.nextId + 1}`, kind: "vertical" as const, a: upright[0], b: upright[1] },
  ];
  return { ...doc, nextId: doc.nextId + 2, sketches: doc.sketches.map((s) => (s.id === sketchId ? { ...s, constraints: [...s.constraints, ...ties] } : s)) };
}
