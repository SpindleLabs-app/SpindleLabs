// The points a dimension from a body put in the sketch for itself (body-dimension.ts): its feet, and the points it follows the body
// by. Known by how they are tied, so the file needs nothing new: a foot is on no curve, follows no body, and has at least one
// Horizontal, one Vertical and one distance and nothing else; the point it follows by is on no curve, follows a body, and is tied
// to a foot. Measured from a corner the point is in line with there is no foot: the followed point has one Horizontal or Vertical
// and one distance, both to the same point, and nothing else (that mark is drawn: it says the two are level). They are not drawn,
// snapped to, dragged, joined or counted in "1 circle and 2 points" (`ownPoints`), and go when their dimension does.
//
// A snap that holds (snap-holds.ts) has one point too, following the body and level or upright with the point drawn. A person can
// make the same two things by hand (a point on a corner, then Horizontal), and theirs must stay in sight; but theirs is always
// the point first, so a hold numbers its constraint below its point, and that is how it is known (`holders`).

import { followingPoints } from "./constraints.ts";
import { idNumber, type DesignDocument, type Sketch, type SketchPoint } from "./document.ts";
import { deletePoint, lonePoints } from "./sketch.ts";

/** The feet and the followed points of the sketch's dimensions from bodies and snaps that hold; `inLine`: a followed point with no foot, by the point it is level or upright with; `holders`: each hold's constraint, by the point it keeps in place. */
export function helperPoints(sketch: Sketch): { feet: ReadonlySet<string>; anchors: ReadonlySet<string>; inLine: ReadonlyMap<string, string>; holders: ReadonlyMap<string, string> } {
  const alone = lonePoints(sketch);
  const kinds = new Map<string, Set<string>>();
  const tied = new Map<string, string[]>();
  for (const c of sketch.constraints) {
    if (c.kind === "diameter") continue;
    for (const p of c.kind === "fix" ? [c.point] : [c.a, c.b]) {
      if (!alone.has(p)) continue;
      (kinds.get(p) ?? kinds.set(p, new Set()).get(p)!).add(c.kind);
      if (c.kind !== "fix") (tied.get(p) ?? tied.set(p, []).get(p)!).push(c.a === p ? c.b : c.a);
    }
  }
  const follows = followingPoints(sketch);
  const feet = new Set([...kinds].filter(([p, k]) => !follows.has(p) && k.size === 3 && k.has("horizontal") && k.has("vertical") && k.has("distance")).map(([p]) => p));
  const inLine = new Map([...tied].filter(([p, [a, b, ...more]]) => follows.has(p) && a === b && more.length === 0 && kinds.get(p)!.size === 2 && kinds.get(p)!.has("distance") && !kinds.get(p)!.has("coincident")).map(([p, [a]]) => [p, a]));
  const footed = [...tied].filter(([p, others]) => follows.has(p) && others.some((q) => feet.has(q))).map(([p]) => p);
  const holders = new Map<string, string>();
  const held: string[] = [];
  for (const c of sketch.constraints) {
    if (c.kind !== "horizontal" && c.kind !== "vertical") continue;
    for (const [p, to] of [[c.a, c.b], [c.b, c.a]]) {
      const [made, point] = [idNumber(c.id), idNumber(p)];
      if (!alone.has(p) || !follows.has(p) || made === null || point === null || made > point) continue;
      held.push(p);
      holders.set(c.id, to);
    }
  }
  return { feet, anchors: new Set([...footed, ...inLine.keys(), ...held]), inLine, holders };
}

const own = new WeakMap<Sketch, readonly SketchPoint[]>();

/** The sketch's points but for its dimensions' own (`helperPoints`): the ones a person drew, in their order. Kept by sketch, since the pointer asks at every move. */
export function ownPoints(sketch: Sketch): readonly SketchPoint[] {
  const known = own.get(sketch);
  if (known) return known;
  const { feet, anchors } = helperPoints(sketch);
  const points = feet.size + anchors.size === 0 ? sketch.points : sketch.points.filter((p) => !feet.has(p.id) && !anchors.has(p.id));
  own.set(sketch, points);
  return points;
}

/** `after`, an edit of `before` that took constraints or curves away, without the helper points it left with no dimension to serve. */
export function withoutLooseHelpers(before: DesignDocument, after: DesignDocument, sketchId: string): DesignDocument {
  const at = (doc: DesignDocument) => doc.sketches.find((s) => s.id === sketchId);
  const [was, now] = [at(before), at(after)];
  if (was === undefined || now === undefined || was === now) return after;
  const had = helperPoints(was);
  let next = after;
  // The feet first: a point followed only for a foot that goes is then followed for nothing.
  for (const kind of ["feet", "anchors"] as const)
    for (const p of had[kind]) {
      const sketch = at(next)!;
      const now = helperPoints(sketch);
      if (now[kind].has(p) || !lonePoints(sketch).has(p)) continue;
      // A followed point stays while anything else is tied to it; its own Horizontal or Vertical to what it was in line with is not that.
      const partner = had.inLine.get(p);
      const its = (c: Sketch["constraints"][number]) => (c.kind === "horizontal" || c.kind === "vertical") && partner !== undefined && (c.a === partner || c.b === partner);
      const used = kind === "anchors" && sketch.constraints.some((c) => c.kind !== "diameter" && (c.kind === "fix" ? c.point === p : c.a === p || c.b === p) && !its(c));
      if (!used) next = deletePoint(next, sketchId, p);
    }
  return next;
}
