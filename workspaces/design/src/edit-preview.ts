// Edit feature's live preview (Ben, 16 Dec 2026: every change shows its end
// result before it is committed). An Extrude, Box, Cylinder or Sphere edited
// from its timeline item has its own body built again at the sizes typed, and
// the view draws it at once: in place of the old body when nothing after it
// changes that body (so the view shows exactly what OK makes), else
// see-through over the bodies as they are, with words saying what OK adds.
// These are the rules and the words; workspace.ts asks the kernel and draws.

import { bodyIdOf, bodyItem, insertAt, type DesignDocument } from "./document.ts";
import { bodiesChanged } from "./body-uses.ts";
import type { ExtrudeOperation } from "./extrude-operation.ts";
import type { DisplayMesh } from "@fission/core";

/** Typing waits this long after the last key before the preview is built again (Pattern's wait). */
export const EDIT_TYPING_MS = 120;

/** Whether item `id`'s own body is changed or used up by a later item that builds (one before the rollback marker, not suppressed). */
export function laterChanges(doc: DesignDocument, id: string): boolean {
  const features = doc.timeline.features;
  const at = features.findIndex((f) => f.id === id);
  if (at < 0) return false;
  const own = bodyIdOf(id);
  const end = insertAt(doc);
  for (let k = at + 1; k < end; k++) {
    const f = features[k];
    if (f.suppressed) continue;
    if (bodiesChanged(f).some((b) => b === own || bodyItem(b) === id)) return true;
  }
  return false;
}

/** How the preview is drawn: in place of the old body (exact), or see-through over the bodies as they are. */
export type EditPreviewWay = "in-place" | "see-through";

/**
 * How an edited item's preview is drawn, and the line under its sizes. `operation` is an extrude's (null: a
 * Box, Cylinder or Sphere, or an extrude making a new body); `later`, whether a later item changes its body;
 * `item`, how many profiles it has, whether its body is on screen, and whether `all` the bodies it makes are.
 */
export function editPreviewPlan(operation: ExtrudeOperation | null, later: boolean, item: { profiles: number; drawn: boolean; all?: boolean } = { profiles: 1, drawn: true }): { way: EditPreviewWay; words: string } {
  if (later) return { way: "see-through", words: LATER_WORDS };
  // App hunt A2-4: the body isn't on screen (suppressed, hidden, after the marker), so nothing could be drawn in its place.
  if (!item.drawn) return { way: "see-through", words: NOT_DRAWN_WORDS };
  if (operation === null || operation === "new") return item.all === false ? { way: "see-through", words: severalWords(item.profiles) } : { way: "in-place", words: item.profiles > 1 ? EXACT_SEVERAL_WORDS : EXACT_WORDS };
  return { way: "see-through", words: OPERATION_WORDS[operation] };
}

/** The view shows the body exactly as OK makes it. */
export const EXACT_WORDS = "Preview: the body as OK makes it.";
/** A later item changes or uses the body: the preview is this item's own body; OK builds the later items on it. */
export const LATER_WORDS = "Preview: the see-through shape is this item at the new sizes. Items after it change this body, so OK builds them on it again.";
/** An operation extrude: its own body drawn see-through (red for Cut), as a new Extrude's preview draws it. */
export const OPERATION_WORDS: Record<Exclude<ExtrudeOperation, "new">, string> = {
  join: "Preview: the see-through shape is what OK joins to the bodies ticked.",
  cut: "Preview: the red shape is what OK cuts away from the bodies ticked.",
  intersect: "Preview: OK keeps only where the see-through shape overlaps the bodies ticked.",
};
/** The edited item's body is not drawn (suppressed, hidden or past the marker): its shape at the new sizes is drawn see-through. */
export const NOT_DRAWN_WORDS = "Preview: the see-through shape is this item at the new sizes. It is suppressed, hidden or after the marker, so its body isn't drawn.";
/** The same for an extrude of several profiles, which may make several bodies. */
export const EXACT_SEVERAL_WORDS = "Preview: all its profiles as OK makes them.";
/** An extrude of `n` profiles making several bodies, not all of them on screen: every profile at the new sizes, see-through. */
export const severalWords = (n: number) => `Preview: the see-through shape is all ${n} of this extrude's profiles at the new sizes. Not all of its bodies are shown now.`;
/** Sizes the kernel can't build (or can't read): nothing drawn, the old body shown. */
export const NO_BUILD_WORDS = "No preview: these sizes don't make a body. OK says why.";

/** Display meshes drawn as one (a Shell's pieces, see-through): positions and normals one after another, indices moved on. */
export function joinMeshes(meshes: readonly DisplayMesh[]): DisplayMesh {
  const out: DisplayMesh = { positions: [], normals: [], indices: [], triangle_faces: [], edge_lines: [], edge_line_edges: [] };
  // One by one, not spread: a big body's arrays are past what a call's arguments can hold.
  const add = (to: number[], from: readonly number[], by = 0) => {
    for (const x of from) to.push(x + by);
  };
  for (const m of meshes) {
    const first = out.positions.length / 3;
    add(out.positions, m.positions);
    add(out.normals, m.normals);
    add(out.indices, m.indices, first);
    add(out.triangle_faces, m.triangle_faces);
    add(out.edge_lines, m.edge_lines);
    add(out.edge_line_edges, m.edge_line_edges);
  }
  return out;
}
