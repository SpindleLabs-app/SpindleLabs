// Snaps that hold (bug-reports #88): a point clicked on a body's level or upright edge, or in line with a body's corner, stays on
// that edge or in line with that corner (or edge's middle, or round edge's centre) when the body changes size. A snap to a corner itself is a pin already (sketch.ts
// `pinNewPoints`); before, these two were placed and forgotten, so half a rectangle followed a bracket and half stayed behind.
//
// Nothing new in the file: a hold is a point of its own, pinned to the edge's middle or to the corner, and one Horizontal or
// Vertical from it to the point drawn. That leaves the point free the other way, along the edge or the guide, so it still drags.
// The constraint is made before its point, so its number is the lower of the two, which none made by a person can be (they pick
// points that are there): that is how helper-points.ts tells a hold's point from one a person drew, hides it, and lets it go when
// the constraint is deleted. The mark is drawn beside the point held, so it can be seen, picked and deleted.
//
// What is not held: a snap to a slanted or round edge (the solver has no rule for either yet); lining up with the sketch's own
// points, the origin or an axis, even where a body's corner is in that line too (nothing of a body is followed, and a rule nobody asked for would tie two shapes together); and
// anything clicked with Ctrl held or Shape snap off, which gives no snap. A size typed wins over a hold: sizes are kept first
// (typed-sizes.ts), and a hold that adds nothing to them, fights them or would move anything is left out (`held`),
// so nothing drawn is ever refused for one.
//
// A hold was never asked for in so many words, so it gives way to what is: a dimension or a constraint it alone stands against
// (`overHolds`), Fix on its point, its point let go on another, or its point pulled well off the line (`pulledOff`).

import type { KernelCalls, SketchXY } from "@fission/core";
import { addConstraint, changeDimension, holdsAsDrawn, levelKind, type Added, type Changed, type NewConstraint } from "./constraints.ts";
import { counted, type DesignDocument, type Sketch, type SketchConstraint } from "./document.ts";
import type { EdgeTarget } from "./face-edges.ts";
import { ownClicks, SAME_PLACE, type BodySnaps, type Snap } from "./snap.ts";
import { helperPoints } from "./helper-points.ts";
import { drawPoint, pinNewPoints } from "./sketch.ts";
import { SketchFull, sketchRoom } from "./sketch-room.ts";
import { deleteCurves } from "./sketch-select.ts";
import type { SketchTool } from "./sketch-tool.ts";

/** Said when a hold gave way to a size or a constraint. */
export const GAVE_WAY = "That place was in line with a body, and now goes by what you set instead.";

/** One rule a click asks for: the point placed at `at` stays level with, or straight above or below, the body's point `to`. */
export interface Hold {
  at: SketchXY;
  kind: "horizontal" | "vertical";
  to: EdgeTarget;
}

/**
 * What the snap a click landed by holds the point placed at `at` to (two rules where it lined up with two corners); `targets`: the bodies' points the sketch can
 * follow; `body`: those of them it lines up with. Where a point of the sketch and a body's are both in line with the click, the guide is
 * drawn from the sketch's, and the nearest corner in that line, else the nearest middle or centre, is what it is held to; not
 * where that line is one of the sketch's axes, whatever else is in line there.
 */
export function holdsOf(snap: Snap, at: SketchXY, targets: readonly EdgeTarget[], body: Pick<BodySnaps, "corners" | "middles">): Hold[] {
  if (snap.kind === "on") {
    const c = snap.edge;
    if (c.kind !== "line") return [];
    const [a, b] = [c.a, c.b].map(([x, y]) => ({ x, y }));
    const kind = levelKind(a, b);
    // A whole round edge seen from the side is a line too, and its centre is that line's middle.
    const middle = targets.find((t) => t.kind !== "endpoint" && Math.hypot(t.at[0] - (a.x + b.x) / 2, t.at[1] - (a.y + b.y) / 2) <= SAME_PLACE);
    return kind === null || middle === undefined ? [] : [{ at, kind, to: middle }];
  }
  if (snap.kind !== "aligned") return [];
  const follow = (p: SketchXY | null, k: 0 | 1) => {
    if (p === null || p[k] === 0) return undefined; // on one of the sketch's own axes: that is what it is drawn on
    const there = (c: SketchXY) => targets.find((t) => t.at[0] === c[0] && t.at[1] === c[1]);
    const nearest = (of: readonly SketchXY[]) => of.filter((c) => c[k] === p[k]).sort((c, d) => Math.abs(c[1 - k] - at[1 - k]) - Math.abs(d[1 - k] - at[1 - k]))[0];
    const near = nearest(body.corners) ?? nearest(body.middles ?? []);
    return near && there(near);
  };
  const [up, across] = [follow(snap.column, 0), follow(snap.row, 1)];
  return [...(up ? [{ at, kind: "vertical" as const, to: up }] : []), ...(across ? [{ at, kind: "horizontal" as const, to: across }] : [])];
}

/** The holds asked for by the shape being drawn, with this click's: a click that starts a shape forgets the last one's, and one on a place clicked before says anew what holds there. */
export function withHolds(asked: readonly Hold[], sketch: Sketch, tool: SketchTool, at: SketchXY, now: readonly Hold[]): Hold[] {
  const kept = ownClicks(sketch, tool).length === 0 ? [] : asked.filter((h) => h.at[0] !== at[0] || h.at[1] !== at[1]);
  return [...kept, ...now];
}

/** `after`, what a click made of `before` (new points pinned, typed sizes kept), with each hold put on the new point at its place, if there is one and it follows no body itself. */
export async function holdSnaps(kernel: KernelCalls, before: DesignDocument, after: DesignDocument, sketchId: string, holds: readonly Hold[]): Promise<DesignDocument> {
  const had = new Set(before.sketches.find((s) => s.id === sketchId)?.points.map((p) => p.id));
  const drawn = after.sketches.find((s) => s.id === sketchId)?.points.filter((p) => !had.has(p.id)) ?? [];
  let next = after;
  for (const h of holds) {
    const point = drawn.find((p) => p.x === h.at[0] && p.y === h.at[1]);
    if (point) next = await held(kernel, next, sketchId, point.id, h);
  }
  return next;
}

/** The document with point `point` held as `h` says, or as it was when the sketch would not take that as drawn. */
async function held(kernel: KernelCalls, doc: DesignDocument, sketchId: string, point: string, h: Hold): Promise<DesignDocument> {
  const sketch = doc.sketches.find((s) => s.id === sketchId)!;
  if (sketch.pins?.some((p) => p.point === point)) return doc;
  try {
    // The constraint's number first, then the point's (the top comment).
    const id = `constraint-${doc.nextId}`;
    const counting = { ...doc, nextId: counted(doc.nextId + 1) };
    const drawn = drawPoint(counting, sketchId, h.to.at);
    const pinned = pinNewPoints(counting, drawn.doc, sketchId, [h.to]);
    const made: SketchConstraint = { id, kind: h.kind, a: drawn.id, b: point };
    const next = { ...pinned, sketches: pinned.sketches.map((s) => (s.id === sketchId ? { ...s, constraints: [...s.constraints, made] } : s)) };
    const trial = next.sketches.find((s) => s.id === sketchId)!;
    sketchRoom(doc, trial);
    return (await holdsAsDrawn(kernel, trial, made, [drawn.id])) ? next : doc;
  } catch (e) {
    if (e instanceof SketchFull) return doc; // a full sketch still takes the last thing drawn
    throw e;
  }
}

/** The holds of sketch `sketchId`: each one's constraint, by the point it keeps in place. */
const holders = (doc: DesignDocument, sketchId: string): ReadonlyMap<string, string> => helperPoints(doc.sketches.find((s) => s.id === sketchId)!).holders;

/** The document without the holds on `points`; itself when there are none. */
export function withoutHolds(doc: DesignDocument, sketchId: string, points: readonly string[]): DesignDocument {
  const ids = [...holders(doc, sketchId)].filter(([, p]) => points.includes(p)).map(([id]) => id);
  return ids.length === 0 ? doc : deleteCurves(doc, sketchId, ids);
}

/** The document without the holds on `point` whose line is more than `reach` mm from `to`, where it is being dragged; one it is still near keeps it, sliding along. */
export function pulledOff(doc: DesignDocument, sketchId: string, point: string, to: SketchXY, reach: number): DesignDocument {
  const sketch = doc.sketches.find((s) => s.id === sketchId)!;
  const p = sketch.points.find((q) => q.id === point);
  if (!p) return doc;
  const held = holders(doc, sketchId);
  const off = sketch.constraints.filter((c) => held.get(c.id) === point && Math.abs(c.kind === "horizontal" ? to[1] - p.y : to[0] - p.x) > reach);
  return off.length === 0 ? doc : deleteCurves(doc, sketchId, off.map((c) => c.id));
}

/**
 * What `ask` makes of the document; when it is refused, and would not be were it not for the sketch's holds, without the one hold
 * in its way (those on the points `near` tried first), or without them all when no one of them is it alone. `gave`: a hold went.
 */
export async function overHolds<T extends object>(doc: DesignDocument, sketchId: string, near: readonly string[], ask: (doc: DesignDocument) => Promise<T | { refused: string; fighting: string[] }>): Promise<(T | { refused: string; fighting: string[] }) & { gave?: true }> {
  const first = await ask(doc);
  if (!("refused" in first)) return first;
  const held = [...holders(doc, sketchId)].sort(([, p], [, q]) => Number(near.includes(q)) - Number(near.includes(p))).map(([id]) => id);
  if (held.length === 0) return first;
  const none = await ask(deleteCurves(doc, sketchId, held));
  if ("refused" in none) return first;
  if (held.length > 1)
    for (const id of held) {
      const got = await ask(deleteCurves(doc, sketchId, [id]));
      if (!("refused" in got)) return { ...got, gave: true };
    }
  return { ...none, gave: true };
}

/** `addConstraint`, holds giving way (`overHolds`); Fix takes the holds off its point first, since the two would fight at the body's next change. */
export async function addOverHolds(kernel: KernelCalls, doc: DesignDocument, sketchId: string, c: NewConstraint, near: readonly string[] = []): Promise<Added & { gave?: true }> {
  if (c.kind === "fix") {
    const free = withoutHolds(doc, sketchId, [c.point]);
    if (free !== doc) {
      const got = await addConstraint(kernel, free, sketchId, c);
      return "refused" in got ? got : { ...got, gave: true };
    }
  }
  const named = c.kind === "diameter" ? [] : c.kind === "fix" ? [c.point] : [c.a, c.b];
  return overHolds(doc, sketchId, [...near, ...named], (d) => addConstraint(kernel, d, sketchId, c));
}

/** `changeDimension`, holds giving way. */
export function changeOverHolds(kernel: KernelCalls, doc: DesignDocument, sketchId: string, id: string, value: number): Promise<Changed & { gave?: true }> {
  const c = doc.sketches.find((s) => s.id === sketchId)?.constraints.find((q) => q.id === id);
  return overHolds(doc, sketchId, c?.kind === "distance" ? [c.a, c.b] : [], (d) => changeDimension(kernel, d, sketchId, id, value));
}
