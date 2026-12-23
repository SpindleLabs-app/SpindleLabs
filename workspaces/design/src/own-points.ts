// Which of a sketch's points are its own, for the middle a Scale carries it by
// (face-sketch.ts `sketchMiddle`): read by the rebuild, by a sketch laid on a
// construction plane and by one given another plane.

import type { Sketch } from "./document.ts";
import { madePoints } from "./projection.ts";

/**
 * A sketch's points that are its own (SL #539), so only an edit of the sketch moves them: neither pinned to an edge or
 * corner nor made by a projection, nor tied to one of those through any chain of constraints or arcs (SL #641 item 1),
 * which the solve after a followed point moved (`solvedAgain`) moves too, so that a middle of them would move with every
 * rebuild. The ties are the solver's own equations (constraints.ts `solverRequest`): an arc ties its centre and ends, a
 * constraint the points it names (a diameter none).
 */
export function ownPoints(content: Sketch): Sketch["points"] {
  const followed = new Set([...(content.pins ?? []).map((p) => p.point), ...(content.projected ?? []).flatMap((p) => madePoints(content, p))]);
  if (followed.size === 0) return content.points;
  const parent = new Map<string, string>();
  const root = (p: string): string => {
    let r = p;
    while (parent.has(r)) r = parent.get(r)!;
    return r;
  };
  const tie = (ids: readonly string[]) => {
    const [first, ...rest] = ids.map(root);
    for (const r of rest) if (r !== first) parent.set(r, first);
  };
  for (const c of content.curves) if (c.kind === "arc") tie([c.centre, c.start, c.end]);
  for (const c of content.constraints) tie(c.kind === "fix" ? [c.point] : c.kind === "diameter" ? [] : [c.a, c.b]);
  const tied = new Set([...followed].map(root));
  return content.points.filter((p) => !followed.has(p.id) && !tied.has(root(p.id)));
}
