// A size typed while drawing stays as a dimension (bug-reports #88): a line's length, a rectangle's width and height, a circle's
// diameter. Before, the size set where the click went and was forgotten, so a helper line typed 10 from a body's edge stretched
// to 40 when the body grew. Drawing stays one undo step. A size that others hold already, or on something that follows a body at
// both ends, needs no dimension of its own and gets none (constraints.ts `keepSize`): nothing drawn is ever refused or moved for it.

import type { KernelCalls } from "@fission/core";
import { followingPoints, keepSize, levelKind } from "./constraints.ts";
import type { DesignDocument, SketchCurve } from "./document.ts";
import type { SketchTool } from "./sketch-tool.ts";
import type { Locks } from "./typed-entry.ts";

/** `after`, what a click of `tool` with the sizes `locks` typed made of `before` (its new points pinned already), with those sizes kept. */
export async function keepTyped(kernel: KernelCalls, before: DesignDocument, after: DesignDocument, tool: SketchTool, locks: Locks): Promise<DesignDocument> {
  const id = tool.sketch;
  const had = new Set(before.sketches.find((s) => s.id === id)?.curves.map((c) => c.id));
  const sketch = after.sketches.find((s) => s.id === id);
  if (!sketch) return after;
  const drawn = sketch.curves.filter((c) => !had.has(c.id));
  if (tool.kind === "circle") {
    const circle = drawn.find((c) => c.kind === "circle");
    return circle && locks.diameter !== undefined ? keepSize(kernel, after, id, { kind: "diameter", circle: circle.id, value: locks.diameter }) : after;
  }
  const lines = drawn.filter((c): c is Extract<SketchCurve, { kind: "line" }> => c.kind === "line" && c.construction !== true);
  if (tool.kind === "line") return lines.length === 1 && locks.length !== undefined ? keepSize(kernel, after, id, { kind: "distance", a: lines[0].start, b: lines[0].end, value: locks.length }) : after;
  if (tool.kind !== "rectangle" && tool.kind !== "centre-rectangle") return after;
  const at = new Map(sketch.points.map((p) => [p.id, p]));
  const follows = followingPoints(sketch);
  let next = after;
  for (const [value, lies] of [[locks.width, "horizontal"], [locks.height, "vertical"]] as const) {
    const side = value === undefined ? undefined : lines.find((l) => levelKind(at.get(l.start)!, at.get(l.end)!) === lies && !(follows.has(l.start) && follows.has(l.end)));
    if (side) next = await keepSize(kernel, next, id, { kind: "distance", a: side.start, b: side.end, value: value! });
  }
  return next;
}
