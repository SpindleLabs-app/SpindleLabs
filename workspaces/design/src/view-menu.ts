// The menu on a body in the 3D view (missing basics, Ben 2026-11-04): a
// right-click, or a finger held still, on a body's face or edge opens what
// can be done with that body there: sketch on or extrude the face, move,
// duplicate or colour it; hide it or everything else; its sizes, name and
// Delete. What the timeline is for (going back to a step, turning one off)
// stays on the timeline's own menu, and a job that can't be done here is
// left out. Pure: workspace.ts asks `viewMenuTarget` what is under the
// pointer, selects it, and opens `viewMenuEntries`.

import type { GeometryReference, ViewportPick } from "@fission/core";
import { bodyRows, rowItem } from "./browser.ts";
import { hiddenBodyCount } from "./show-only.ts";
import type { DesignDocument } from "./document.ts";
import { sceneHit, shownReference, type Scene } from "./scene.ts";
import { menuEntries } from "./timeline-menu.ts";
import type { MenuEntry } from "./timeline-bar.ts";

/** What a menu opened on the view acts on: the body's browser row ("body-2"), the timeline item it is the body of, and the face or edge under the pointer (selected as the menu opens). */
export interface ViewMenuTarget {
  row: string;
  feature: string;
  item: GeometryReference;
}

/**
 * The body under a right-click or a held finger (`pick`: an edge wins over
 * a face, as a click picks), on the bodies on screen (`scene`, joined
 * numbering); null on empty space, before a body is built, on a face or
 * edge with no name (a click selects nothing there either), or on a body
 * whose row the design no longer has (`failed`: the last rebuild's).
 */
export function viewMenuTarget(doc: DesignDocument, scene: Scene | null, pick: ViewportPick, failed?: ReadonlySet<string>): ViewMenuTarget | null {
  if (scene === null) return null;
  const hit = pick.edge != null ? ({ kind: "edge", index: pick.edge } as const) : pick.face !== null ? ({ kind: "face", index: pick.face } as const) : null;
  if (hit === null) return null;
  const on = sceneHit(scene, hit.kind, hit.index);
  if (on === null) return null;
  const body = scene.bodies[on.body];
  const item = shownReference(scene, on.body, hit.kind, on.index);
  if (item === null) return null;
  const row = `body-${body.place}`;
  const feature = rowItem(row, doc, failed);
  return feature === null ? null : { row, feature, item };
}

/** What the view's menu does besides an item's own entries: a job on the face or body (each its toolbar button's), its eye, or show-only.ts's. */
export type BodyJob = "sketch-face" | "extrude-face" | "move" | "duplicate" | "colour" | "hide" | "show-only" | "show-all";
/** An entry of the view's menu; `gap`: the first of a new group. */
export type ViewMenuEntry = (MenuEntry | { action: BodyJob; label: string; off: string | null }) & { gap?: true };

/** Show only this body and Show all bodies for Body row `row` ("body-2"), as the view's menu and a Body row's menu offer them. */
export function showEntries(doc: DesignDocument, row: string, failed?: ReadonlySet<string>): { action: "show-only" | "show-all"; label: string; off: string | null }[] {
  const rows = bodyRows(doc, failed);
  if (!rows.some((r) => r.id === row)) return [];
  return [
    { action: "show-only", label: "Show only this body", off: rows.length < 2 ? "It is the only body" : null },
    { action: "show-all", label: "Show all bodies", off: hiddenBodyCount(doc, failed) === 0 ? "Every body is shown already" : null },
  ];
}

/** What is known of the face under the pointer: whether a sketch can go on it, and whether it can be extruded. */
export interface FaceJobs {
  sketch: boolean;
  extrude: boolean;
}

/**
 * The view's menu on the body of item `feature`, on Body row `row`, with `face` what the face under the pointer can take
 * (none under an edge). `usable` is the item's own entry as the app allows it (a tool switched off). An entry that
 * can't work is left out, not greyed: a menu over the model is read in a glance.
 */
export function viewMenuEntries(doc: DesignDocument, feature: string, row: string, face: FaceJobs | null, failed?: ReadonlySet<string>, usable: (e: MenuEntry) => MenuEntry = (e) => e): ViewMenuEntry[] {
  const job = (action: BodyJob, label: string): ViewMenuEntry => ({ action, label, off: null });
  const groups: ViewMenuEntry[][] = [
    [...(face?.sketch ? [job("sketch-face", "Sketch on this face")] : []), ...(face?.extrude ? [job("extrude-face", "Extrude this face")] : []), job("move", "Move"), job("duplicate", "Duplicate"), job("colour", "Colour")],
    [job("hide", "Hide"), ...showEntries(doc, row, failed)],
    menuEntries(doc, feature).map(usable).filter((e) => e.action === "edit" || e.action === "edit-sketch" || e.action === "rename" || e.action === "delete"),
  ];
  return groups.flatMap((g, i) => g.filter((e) => e.off === null).map((e, k) => (i > 0 && k === 0 ? { ...e, gap: true as const } : e)));
}
