// The quiet line on leaving a sketch that nothing ties to the bodies before it (bug-reports #88): "Sketch 2 won't move if Body 1
// changes size…". Shapes placed by eye are most of what stays behind when an early size changes, and nothing said so until a hole
// was off its bracket. One line over the view, said once for a sketch and gone with the next change; never a question.
//
// What counts as tied: a shape (curves joined by shared points or by constraints) with a point that follows a body, by a pin, a
// projection, a snap that holds or a dimension from a body (constraints.ts `followingPoints`), or a point the person fixed. Not
// said either for a shape on or centred on the sketch's own origin: a body drawn round the origin keeps its middle there. A shape
// tied one way only (across but not up) counts as tied: the line says what is certain, not all that could move.

import { followingPoints } from "./constraints.ts";
import { bodyNumbers, bodyIdOf, constraintPoints, curvePoints, isSketchItem, makesBody, type DesignDocument, type Sketch } from "./document.ts";
import { faceFeature, isFacePlane } from "./face-sketch.ts";
import { SAME_PLACE } from "./snap.ts";

/** How much of the sketch no body moves: all its shapes, some of them, or none. */
export function looseShapes(sketch: Sketch): "all" | "part" | "none" {
  const parent = new Map<string, string>();
  const root = (p: string): string => {
    let r = p;
    while (parent.has(r)) r = parent.get(r)!;
    return r;
  };
  const join = (ps: readonly string[]) => {
    for (const p of ps.slice(1)) if (root(p) !== root(ps[0])) parent.set(root(p), root(ps[0]));
  };
  for (const c of sketch.curves) join(curvePoints(c));
  for (const c of sketch.constraints) join(constraintPoints(c));
  const tied = new Set([...followingPoints(sketch), ...sketch.constraints.flatMap((c) => (c.kind === "fix" ? [c.point] : []))].map(root));
  const at = new Map(sketch.points.map((p) => [p.id, p]));
  // Each shape by its root: whether it is drawn (not only construction lines), and how far it reaches.
  const shapes = new Map<string, { drawn: boolean; x: number[]; y: number[]; onOrigin: boolean }>();
  for (const c of sketch.curves) {
    const ps = curvePoints(c);
    const r = root(ps[0]);
    const s = shapes.get(r) ?? shapes.set(r, { drawn: false, x: [], y: [], onOrigin: false }).get(r)!;
    s.drawn ||= c.construction !== true;
    for (const id of ps) {
      const p = at.get(id)!;
      s.x.push(p.x);
      s.y.push(p.y);
      s.onOrigin ||= Math.hypot(p.x, p.y) <= SAME_PLACE;
    }
  }
  const middle = (v: readonly number[]) => (v.reduce((m, x) => Math.min(m, x), Infinity) + v.reduce((m, x) => Math.max(m, x), -Infinity)) / 2;
  const drawn = [...shapes].filter(([, s]) => s.drawn);
  const loose = drawn.filter(([r, s]) => !tied.has(r) && !s.onOrigin && Math.hypot(middle(s.x), middle(s.y)) > SAME_PLACE);
  return loose.length === 0 ? "none" : loose.length === drawn.length ? "all" : "part";
}

/** The line for sketch `sketchId`, or null when there is nothing to say: no body before it, nothing drawn, or every shape tied. */
export function wontFollow(doc: DesignDocument, sketchId: string): string | null {
  const features = doc.timeline.features;
  const at = features.findIndex((f) => f.id === sketchId);
  const item = features[at];
  const sketch = doc.sketches.find((s) => s.id === sketchId);
  if (!item || !isSketchItem(item) || !sketch) return null;
  const before = features.slice(0, at).filter((f) => makesBody(f) && !f.suppressed);
  if (before.length === 0) return null;
  const loose = looseShapes(sketch);
  if (loose === "none") return null;
  const plane = item.intent.parameters.plane;
  const on = isFacePlane(plane) ? faceFeature(plane) : null;
  const numbers = bodyNumbers(doc);
  const number = numbers.get(bodyIdOf((before.find((f) => f.id === on) ?? (before.length === 1 ? before[0] : undefined))?.id ?? ""));
  const body = number === undefined ? "a body" : `Body ${number}`;
  return `${loose === "part" ? "Part of " : ""}${item.provenance.self.label} won't move if ${body} changes size. To make it follow, snap to ${number === undefined ? "the body" : body}'s edges or add a Dimension from them.`;
}
