// Dragging a sketch point with the solver (step 47d3), as in Fusion: with
// the Select tool, a press on a point and a drag moves it, and the rest of
// the sketch follows its constraints. Each step of the drag moves the
// point to where the pointer is and asks the kernel's sketch solver with
// that point held (constraints.ts `solverRequest`), so the point stays
// under the pointer whenever the constraints let it, and slides along
// what they allow when they don't (a point vertical to a fixed one goes
// up and down only).
//
// The contract (cases in test/point-drag.test.ts):
// - What can't be dragged: a point that follows a body (pinned to an edge,
//   26f, or projected, 27d: the body says where it is), and a point fixed
//   by a Fix constraint or coincident, through any chain of coincident
//   constraints, with one (the solver would keep it still). Each is
//   refused with the reason and nothing moves.
// - Big jumps go in small steps (borrowed idea BS3): from where the point
//   last solved to the pointer in steps of at most DRAG_STEP_PIXELS on
//   screen, at most MAX_DRAG_STEPS of them (a longer jump takes longer
//   steps), each solved from the last one's answer, so Newton (arcs)
//   always starts near its answer and follows the branch it is on.
// - After each solve, no arc turned inside out (BS3's own addition): an
//   arc's counter-clockwise sweep from its start to its end (`sweepOf`, in
//   [0, 2π)) changes smoothly while its points move, through a half turn
//   too (a quarter arc dragged round to three quarters is an ordinary
//   bigger arc, SL #612). It turns inside out only when its end passes its
//   start, where the sweep wraps through 0 (or 2π) to the other end of the
//   range, or when the solver jumps to the arc's other branch (its centre
//   mirrored across its chord), a jump the user didn't ask for: a step
//   whose sweep changes by more than MAX_SWEEP_STEP from the step before
//   is refused. (Three points the drag itself carries across each other,
//   like a rectangle's corner pulled past the opposite corner, turn over
//   because the user moved them, as in Fusion, so other triangles are free.)
//   An arc joined smoothly to its neighbour (a slot's end, a tangent arc)
//   turns inside out too when the neighbour reverses past a zero length
//   and the smooth joint becomes a cusp, with the arc's own sweep
//   unchanged (SL #630): `cornerTurned` refuses that step as well.
// - A dimension never runs the other way after one step: the solver is told
//   where the point was, and a step whose answer turns a sized line by more
//   than a quarter turn (`sizeTurned`: a keyway's side pulled past its own
//   length came back upside down, a bump) is tried again half as far, at
//   most SIZE_TRIES times, so the point still slides along; then refused.
// - A step that the solver refuses, that conflicts, that turns an arc
//   over or that would shrink a line or arc below MIN_FEATURE is refused:
//   the sketch stays where the last step left it, and the drag goes on
//   from there when the pointer moves again.
// - A corner stays together: before the first step the sketch's touching
//   corners are joined (sketch-join.ts), so a drag moves every end that
//   meets there; `startDrag` gives the design a drag starts from.
// - Let go within reach of another point of the sketch (`dropTarget`), or
//   of a body's corner, the point is joined to it (or pinned, as a point
//   drawn there is): `landOn`, solved and refused as a step is, shown while
//   the pointer is there and recorded when it is let go.
// - Separate (`startDrag` with a curve) takes that curve's end off its
//   corner first, so the drag pulls it away alone.
// - The newest pointer wins: the workspace starts the next target's steps
//   from the last solved answer and drops what is left of the old ones;
//   one drag is one undo step ("Move point").

import type { KernelCalls } from "@fission/core";
import { curvePoints, type DesignDocument, type Sketch } from "./document.ts";
import { coincidentRoot, curveWord, followingPoints, MIN_FEATURE, readAnswer, shrunk, solvedPoints, solverRequest } from "./constraints.ts";
import { lonePoints, movePoint, movePointOnto, PROJECTED_POINT } from "./sketch.ts";
import { madePoints } from "./projection.ts";
import type { EdgeTarget } from "./face-edges.ts";
import { ownPoints } from "./helper-points.ts";
import { joinPoints, joinProblem, separated, withJoinedCorners } from "./sketch-join.ts";

type XY = readonly [number, number];

/** The furthest one solve moves the dragged point, in screen pixels. */
export const DRAG_STEP_PIXELS = 8;

/** The most solves one pointer move is split into: a longer jump takes longer steps. */
export const MAX_DRAG_STEPS = 32;

/** Why a pinned point can't be dragged. */
export const PINNED_POINT = "This point is pinned to a body's edge and follows it: it can't be dragged. Press Separate, then drag, to pull it off.";

/** Why a point sitting on one that follows a body can't be dragged. */
export const ON_FOLLOWED = "This corner meets a point that follows a body's edge, so it stays with it. Press Separate, then drag, to pull it off.";

/** Why a fixed point can't be dragged. */
export const FIXED_POINT = "This point is fixed: take its Fix constraint off to drag it.";

/** Why a step was refused because an arc would turn over. */
export const ARC_TURNED = "An arc would turn inside out there, so the point stays where it last was.";

/**
 * The points a drag passes on its way from `from` to `to`, `pixel` mm a
 * screen pixel: the fewest equal steps of at most DRAG_STEP_PIXELS each
 * (at most MAX_DRAG_STEPS), the last exactly `to`. Empty when `to` is
 * `from`. A pixel that isn't a positive number takes one step.
 */
export function dragSteps(from: XY, to: XY, pixel: number | undefined): [number, number][] {
  if (from[0] === to[0] && from[1] === to[1]) return [];
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const reach = pixel !== undefined && pixel > 0 ? DRAG_STEP_PIXELS * pixel : Infinity; // NaN, 0 or below: one step
  const n = Math.min(MAX_DRAG_STEPS, Math.max(1, Math.ceil(length / reach)));
  const steps: [number, number][] = [];
  for (let k = 1; k < n; k++) steps.push([from[0] + ((to[0] - from[0]) * k) / n, from[1] + ((to[1] - from[1]) * k) / n]);
  steps.push([to[0], to[1]]);
  return steps;
}

/** The point itself and every point coincident with it, through any chain. */
function tiedTo(sketch: Sketch, pointId: string): Set<string> {
  const root = coincidentRoot(sketch);
  return new Set(sketch.points.map((p) => p.id).filter((p) => root(p) === root(pointId)));
}

/** The points a Fix constraint keeps still: each fixed one and every point coincident with it, through any chain. */
export function fixedPoints(sketch: Sketch): Set<string> {
  const root = coincidentRoot(sketch);
  const fixedRoots = new Set(sketch.constraints.flatMap((c) => (c.kind === "fix" ? [root(c.point)] : [])));
  return new Set(sketch.points.map((p) => p.id).filter((p) => fixedRoots.has(root(p))));
}

/**
 * Why point `pointId` of the sketch can't be dragged, or null when it can.
 * `lost`: the pinned points whose edge is gone (`lostPins`): nothing moves
 * them any more, so they are dragged as any other, and can be let go on a
 * corner to follow it (bug-reports #44 item 1).
 */
export function grabProblem(sketch: Sketch, pointId: string, lost: ReadonlySet<string> = new Set()): string | null {
  const at = sketch.points.find((p) => p.id === pointId);
  if (!at) return `The sketch has no point ${pointId}.`;
  if ((sketch.projected ?? []).some((p) => madePoints(sketch, p).includes(pointId))) return PROJECTED_POINT;
  const follows = followingPoints(sketch);
  if (follows.has(pointId) && !lost.has(pointId)) return PINNED_POINT;
  if (fixedPoints(sketch).has(pointId)) return FIXED_POINT;
  if (!lost.has(pointId) && sketch.points.some((p) => p.x === at.x && p.y === at.y && follows.has(p.id) && !lost.has(p.id))) return ON_FOLLOWED;
  return null;
}

/**
 * The pinned points of `sketch` that lost their edge: pinned so when the
 * design was last built (`built`, the sketch then) and not among the ones
 * that build found (`found`). A pin made since is not lost, only not built yet.
 */
export function lostPins(sketch: Sketch, built: Sketch | undefined, found: readonly { point: string }[] | undefined): Set<string> {
  if (built === undefined || found === undefined) return new Set();
  const there = new Set(found.map((p) => p.point));
  const same = new Set((built.pins ?? []).map((p) => JSON.stringify(p)));
  return new Set((sketch.pins ?? []).filter((p) => same.has(JSON.stringify(p)) && !there.has(p.point)).map((p) => p.point));
}

/**
 * What a drag of `pointId` starts from: the design with that sketch's
 * touching corners joined, a pin that lost its edge taken off, and, to
 * separate, curve `off`'s end taken off the corner; and the point to drag.
 * No point is anywhere else than it was. Refused when `off` can't come off.
 */
export function startDrag(doc: DesignDocument, sketchId: string, pointId: string, off: string | null = null): { doc: DesignDocument; point: string } | { refused: string } {
  const joined = withJoinedCorners(doc, sketchId);
  const point = joined.into.get(pointId) ?? pointId;
  const fixed = (doc: DesignDocument, p: string) => fixedPoints(doc.sketches.find((s) => s.id === sketchId)!).has(p);
  if (off !== null) {
    const got = separated(joined.doc, sketchId, point, off);
    return "refused" in got || !fixed(got.doc, got.point) ? got : { refused: FIXED_POINT };
  }
  if (fixed(joined.doc, point)) return { refused: FIXED_POINT }; // an end that only touched it was fixed
  const sketch = joined.doc.sketches.find((s) => s.id === sketchId)!;
  if (!sketch.pins?.some((p) => p.point === point)) return { doc: joined.doc, point };
  const [x, y] = pointOf(joined.doc, sketchId, point);
  return { doc: movePoint(joined.doc, sketchId, point, x, y), point };
}

/** What a dragged point can be let go on: a point of its own sketch, joined to it, or a body's corner, middle or centre, pinned to it. */
export type DropTarget = { at: XY; point: string } | { at: XY; edge: EdgeTarget };

/**
 * What point `pointId` would land on with the pointer at `at`: the nearest
 * within `reach` mm of the sketch's points, then of the bodies' (`edges`;
 * where both are at one spot the sketch's own is taken, as a click takes
 * it). Never one it can't be joined to by its own curves, one a coincident
 * ties to it already (it moves along), or, for a point on its own, another
 * point of the sketch (joining would only make it vanish). Null for none.
 */
export function dropTarget(sketch: Sketch, pointId: string, at: XY, reach: number, edges: readonly EdgeTarget[] = []): DropTarget | null {
  let best: DropTarget | null = null;
  let nearest = Infinity;
  const near = (p: XY, target: DropTarget) => {
    const d = Math.hypot(p[0] - at[0], p[1] - at[1]);
    if (d <= reach && d < nearest) [best, nearest] = [target, d];
  };
  if (!lonePoints(sketch).has(pointId)) {
    const own = new Set([...sketch.curves.filter((c) => curvePoints(c).includes(pointId)).flatMap(curvePoints), ...tiedTo(sketch, pointId)]);
    for (const p of ownPoints(sketch)) if (!own.has(p.id)) near([p.x, p.y], { at: [p.x, p.y], point: p.id });
  }
  for (const e of edges) near([e.at[0], e.at[1]], { at: [e.at[0], e.at[1]], edge: e });
  return best;
}

/** Twice the signed area of the triangle a, b, c: positive anticlockwise. */
export const turn = (a: XY, b: XY, c: XY): number => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);

/**
 * The counter-clockwise sweep of an arc round `centre` from `start` to
 * `end`, in radians in [0, 2π): the angle from start − centre to
 * end − centre (atan2 of their cross and dot products), a turn added when
 * that is below 0.
 */
export function sweepOf(centre: XY, start: XY, end: XY): number {
  const [ux, uy, vx, vy] = [start[0] - centre[0], start[1] - centre[1], end[0] - centre[0], end[1] - centre[1]];
  const a = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
  return a < 0 ? a + 2 * Math.PI : a;
}

/**
 * The most an arc's sweep may change in one solve, a third of a turn (SL
 * #612). An end passing its start wraps the sweep across [0, 2π), a change
 * of nearly a whole turn; the solver jumping to the arc's other branch
 * changes it from s to 2π − s, by 2π − 2s, half a turn for a quarter arc. A
 * drag step moves its point at most DRAG_STEP_PIXELS, so an arc more than
 * a few pixels across sweeps far less than this in one step, and a quarter
 * turn (a centre moved onto its chord) is still taken.
 */
export const MAX_SWEEP_STEP = (2 * Math.PI) / 3;

/**
 * The first arc whose sweep (`sweepOf`) changed by more than MAX_SWEEP_STEP
 * between the points `before` and `after`, by id, or null: an arc turned
 * inside out (its end carried past its start) or jumped to its other
 * branch. An arc passing a half turn, or an exact half circle a rounding
 * either side of it, is not turned over.
 */
export function turnedOver(sketch: Sketch, before: ReadonlyMap<string, XY>, after: ReadonlyMap<string, XY>): string | null {
  for (const c of sketch.curves) {
    if (c.kind !== "arc") continue;
    const was = sweepOf(before.get(c.centre)!, before.get(c.start)!, before.get(c.end)!);
    const now = sweepOf(after.get(c.centre)!, after.get(c.start)!, after.get(c.end)!);
    if (Math.abs(now - was) > MAX_SWEEP_STEP) return c.id;
  }
  return null;
}

/**
 * How a curve leaves its end `p` (one of its start and end), as a
 * direction: a line toward its other end; an arc along itself, its tangent
 * there (it runs counter-clockwise from its start, so it leaves its start
 * a quarter turn left of the radius and its end a quarter turn right).
 */
function leaving(c: Sketch["curves"][number], p: string, at: ReadonlyMap<string, XY>): XY {
  const q = at.get(p)!;
  if (c.kind === "line") {
    const o = at.get(c.start === p ? c.end : c.start)!;
    return [o[0] - q[0], o[1] - q[1]];
  }
  const m = at.get((c as { centre: string }).centre)!;
  const [rx, ry] = [q[0] - m[0], q[1] - m[1]];
  return (c as { start: string }).start === p ? [-ry, rx] : [ry, -rx];
}

/** The signed angle from direction `u` to direction `v`, in (−π, π]. */
const angleFrom = (u: XY, v: XY): number => Math.atan2(u[0] * v[1] - u[1] * v[0], u[0] * v[0] + u[1] * v[1]);

/**
 * How near (radians) two curves must leave a shared end to opposite
 * directions to count as joined smoothly (tangent), as a slot's sides and
 * ends, a tangent arc or a rounded corner are: a twelfth of a turn, so one
 * bent a little by a drag (a tilted slot is not held tangent yet, step
 * 49) still counts.
 */
export const SMOOTH_JOINT = Math.PI / 6;

/**
 * The first point where two of the sketch's lines and arcs meet (an end of
 * each, construction curves left out) whose corner turned over between the
 * points `before` and `after`, or null: the angle from one curve's way out
 * of the point to the other's changed by more than MAX_SWEEP_STEP, as when
 * a side reverses past a zero length or the solver jumps to the shape's
 * mirror image (SL #630). Corners move smoothly in a drag step, so only a
 * flip changes one that much. With `smoothArcs`, only joints with an arc
 * that were smooth before (within SMOOTH_JOINT of a straight run) count:
 * those turn into a cusp, the arc turned inside out against its
 * neighbour, while a plain corner the drag carries across turns over
 * because the user moved it (the top comment).
 */
export function cornerTurned(sketch: Sketch, before: ReadonlyMap<string, XY>, after: ReadonlyMap<string, XY>, smoothArcs: boolean): string | null {
  const ends = new Map<string, Sketch["curves"][number][]>();
  for (const c of sketch.curves) {
    if (c.kind === "circle" || c.construction === true) continue;
    for (const p of [c.start, c.end]) ends.set(p, [...(ends.get(p) ?? []), c]);
  }
  for (const [p, cs] of ends) {
    for (let i = 0; i < cs.length; i++) {
      for (let j = i + 1; j < cs.length; j++) {
        if (smoothArcs && cs[i].kind !== "arc" && cs[j].kind !== "arc") continue;
        const was = angleFrom(leaving(cs[i], p, before), leaving(cs[j], p, before));
        if (smoothArcs && Math.abs(was) < Math.PI - SMOOTH_JOINT) continue;
        const now = angleFrom(leaving(cs[i], p, after), leaving(cs[j], p, after));
        const change = Math.abs(now - was);
        if (Math.min(change, 2 * Math.PI - change) > MAX_SWEEP_STEP) return p;
      }
    }
  }
  return null;
}

/**
 * The first dimension between two points that turned by more than a quarter
 * turn between the points `before` and `after`, by id, or null. A drag
 * step moves its point a few pixels, so only a jump to the shape's mirror
 * image (or a line shorter than the step) turns one that much.
 */
export function sizeTurned(sketch: Sketch, before: ReadonlyMap<string, XY>, after: ReadonlyMap<string, XY>): string | null {
  for (const c of sketch.constraints) {
    if (c.kind !== "distance") continue;
    const [a, b, p, q] = [before.get(c.a)!, before.get(c.b)!, after.get(c.a)!, after.get(c.b)!];
    if ((b[0] - a[0]) * (q[0] - p[0]) + (b[1] - a[1]) * (q[1] - p[1]) < 0) return c.id;
  }
  return null;
}

/** How many times a step that turns a dimension round is tried, each half as far as the last. */
export const SIZE_TRIES = 8;

/** Why a step was refused because a dimension would turn round. */
export const SIZE_TURNED = "A dimension would turn the other way round there, so the point stays where it last was.";

/** One step of a drag: the document with the point there and the sketch solved, or why the step was refused. */
export type DragStep = { doc: DesignDocument } | { refused: string };

const pointsOf = (sketch: Sketch): Map<string, XY> => new Map(sketch.points.map((p) => [p.id, [p.x, p.y] as const]));

/**
 * One step of dragging point `pointId` of sketch `sketchId` to `to`: the
 * point moved there and the sketch solved with it held (see the top
 * comment for what is refused, and what is tried again half as far). The
 * caller has checked grabProblem.
 */
export async function dragStep(kernel: KernelCalls, doc: DesignDocument, sketchId: string, pointId: string, to: XY): Promise<DragStep> {
  let got = await solvedAt(kernel, doc, sketchId, pointId, to);
  for (let k = 1; k < SIZE_TRIES && "refused" in got && got.refused === SIZE_TURNED; k++) {
    const [x, y] = pointOf(doc, sketchId, pointId);
    got = await solvedAt(kernel, doc, sketchId, pointId, [x + (to[0] - x) / 2 ** k, y + (to[1] - y) / 2 ** k]);
  }
  return got;
}

/** `dragStep` to `to` itself, in one try. */
async function solvedAt(kernel: KernelCalls, doc: DesignDocument, sketchId: string, pointId: string, to: XY): Promise<DragStep> {
  const moved = movePoint(doc, sketchId, pointId, to[0], to[1]).sketches.find((s) => s.id === sketchId)!; // throws for a sketch or point not there
  const sketch = doc.sketches.find((s) => s.id === sketchId)!;
  const request = solverRequest(moved, [pointId], [pointId], pointOf(doc, sketchId, pointId)); // its own connected part only (#545 item 2)
  const answer = readAnswer(await kernel.call("solve_sketch", request.text));
  if (answer.result === "refused") return { refused: `The sketch can't be solved there: ${answer.message}.` };
  if (answer.result === "conflict") return { refused: "The sketch's constraints can't all hold there, so the point stays where it last was." };
  const solved = solvedPoints(moved, request, answer.points);
  const tiny = shrunk(moved, solved);
  if (tiny !== null) return { refused: `That would shrink ${curveWord(moved, tiny, "a")} below ${MIN_FEATURE} mm, so the point stays where it last was.` };
  if (sizeTurned(sketch, pointsOf(sketch), solved) !== null) return { refused: SIZE_TURNED };
  if (turnedOver(sketch, pointsOf(sketch), solved) !== null || cornerTurned(sketch, pointsOf(sketch), solved, true) !== null) return { refused: ARC_TURNED };
  const points = sketch.points.map((p) => {
    const [x, y] = solved.get(p.id)!;
    return x === p.x && y === p.y ? p : { ...p, x, y };
  });
  return { doc: { ...doc, sketches: doc.sketches.map((s) => (s.id === sketchId ? { ...sketch, points } : s)) } };
}

/**
 * The design with the dragged point `pointId` let go on `target`: joined to
 * the sketch's point there, or moved onto the body's corner and pinned
 * (sketch.ts `movePointOnto`), and solved with that place held, so what it
 * lands on doesn't come to meet it. Refused as a step is, and when the two
 * can't be one point (sketch-join.ts `joinProblem`).
 */
export async function landOn(kernel: KernelCalls, doc: DesignDocument, sketchId: string, pointId: string, target: DropTarget): Promise<DragStep> {
  const sketch = doc.sketches.find((s) => s.id === sketchId)!;
  let trial = doc;
  let kept = pointId;
  if ("point" in target) {
    const problem = joinProblem(sketch, pointId, target.point);
    if (problem !== null) return { refused: problem };
    kept = target.point;
    trial = { ...doc, sketches: doc.sketches.map((s) => (s === sketch ? joinPoints(s, pointId, kept) : s)) };
  } else trial = movePointOnto(doc, sketchId, pointId, target.edge);
  const joined = trial.sketches.find((s) => s.id === sketchId)!;
  const request = solverRequest(joined, [kept], [kept]);
  const answer = readAnswer(await kernel.call("solve_sketch", request.text));
  if (answer.result === "refused") return { refused: `The sketch can't be joined there: ${answer.message}.` };
  if (answer.result === "conflict") return { refused: "The sketch's constraints and dimensions can't all hold with the point joined there, so it isn't joined." };
  const solved = solvedPoints(joined, request, answer.points);
  const small = shrunk(joined, solved);
  if (small !== null) return { refused: `Joined there, ${curveWord(joined, small, "a")} would shrink below ${MIN_FEATURE} mm, so the point isn't joined.` };
  // Judged on the curves as they were, the joined point's place standing for both.
  const after = new Map(solved).set(pointId, solved.get(kept)!);
  if (turnedOver(sketch, pointsOf(sketch), after) !== null || cornerTurned(sketch, pointsOf(sketch), after, true) !== null) return { refused: ARC_TURNED };
  const placed = joined.points.map((p) => ({ ...p, x: solved.get(p.id)![0], y: solved.get(p.id)![1] }));
  return { doc: { ...trial, sketches: trial.sketches.map((s) => (s === joined ? { ...joined, points: placed } : s)) } };
}

/** Where point `pointId` of sketch `sketchId` is in `doc`. */
export function pointOf(doc: DesignDocument, sketchId: string, pointId: string): [number, number] {
  const p = doc.sketches.find((s) => s.id === sketchId)?.points.find((q) => q.id === pointId);
  if (!p) throw new Error(`sketch ${sketchId} has no point ${pointId}`);
  return [p.x, p.y];
}

/**
 * Drags point `pointId` from where it is in `doc` to `to` (`pixel` mm a
 * screen pixel), step by step (dragSteps): each step's answer to `shown`
 * as it comes, stopping at the first refused step, or as soon as `newer()`
 * says a newer target came (the rest of these steps are dropped). Gives
 * the last solved document (`doc` itself when no step solved) and the
 * refusal, if one stopped it.
 */
export async function dragTo(kernel: KernelCalls, doc: DesignDocument, sketchId: string, pointId: string, to: XY, pixel: number | undefined, newer: () => boolean = () => false, shown: (doc: DesignDocument) => void = () => {}): Promise<{ doc: DesignDocument; refused: string | null }> {
  let at = doc;
  for (const step of dragSteps(pointOf(doc, sketchId, pointId), to, pixel)) {
    if (newer()) break;
    const got = await dragStep(kernel, at, sketchId, pointId, step);
    if ("refused" in got) return { doc: at, refused: got.refused };
    at = got.doc;
    shown(at);
  }
  // Every step solved but the point never moved: its constraints hold it there. Said, so a drag that does nothing is not
  // silent (the solver bug hunt, 2026-11-06); a fixed point is refused before the drag (grabProblem).
  const [from, now] = [pointOf(doc, sketchId, pointId), pointOf(at, sketchId, pointId)];
  if (!newer() && Math.hypot(now[0] - from[0], now[1] - from[1]) <= HELD_STILL && Math.hypot(to[0] - from[0], to[1] - from[1]) > HELD_STILL) return { doc: at, refused: HELD };
  return { doc: at, refused: null };
}

/** How far (mm) a dragged point may move and still count as held still by its constraints: the solver's LINEAR. */
export const HELD_STILL = 1e-5;

/** The words for a drag its constraints hold still. */
export const HELD = "Its constraints and dimensions hold this point where it is: take one off to move it.";
