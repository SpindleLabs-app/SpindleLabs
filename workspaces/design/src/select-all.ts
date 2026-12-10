// Select all bodies (Ben, 2026-12-10: the robot arm example has 91 bodies and
// no way to pick them all): Ctrl+A (Cmd+A on a Mac) outside a sketch and the
// Bodies folder's "Select all" button select every body the Bodies list can select
// (one shown, not hidden), in the list's order. And the browser rows'
// clicks (select-keys.ts): a plain click selects one row, Ctrl or Cmd adds
// or takes one out, Shift adds every row from the last one clicked to this
// one. Pure, so it is unit-tested; workspace.ts wires it.

import type { GeometryReference } from "@fission/core";
import { bodyRows, rowReferences } from "./browser.ts";
import type { DesignDocument } from "./document.ts";
import type { ClickKind } from "./select-keys.ts";

/** The words on the Bodies folder's button, and what it says to a screen reader and in its tooltip. */
export const SELECT_ALL_LABEL = "Select all";
export const selectAllTitle = (key: string): string => `Select all bodies (${key})`;
/** What Select all says when no body can be selected: none built, or every one hidden. */
export const NO_BODY_TO_SELECT = "No body to select: every body is hidden or none is built yet.";

const same = (a: GeometryReference, b: GeometryReference) => a.kind === b.kind && a.id === b.id;

/** Every body the Bodies list's rows select, in its order: a hidden body (or all, under the folder's shut eye) and a failed item's body are left out, as their rows select nothing. */
export function allBodies(doc: DesignDocument, failed?: ReadonlySet<string>): GeometryReference[] {
  const refOf = rowReferences(doc, failed);
  return bodyRows(doc, failed).flatMap((r) => {
    const ref = refOf(r.id);
    return ref === null ? [] : [ref];
  });
}

/** The selection after a click and where the next Shift-click's range starts (`anchor`). */
export interface Clicked {
  items: GeometryReference[];
  anchor: GeometryReference | null;
}

/**
 * The selection after a click of `kind` on the row selecting `ref`, with
 * `current` selected. `rows`: what the rows of the clicked row's list
 * select, top to bottom (rows that select nothing left out). `anchor`: the
 * row last clicked without Shift (`liveAnchor`). "only" selects `ref`
 * alone; "toggle" adds it, or takes it out when it is selected; both make
 * it the anchor, as a file list does (a row Ctrl-clicked out still starts
 * the next range). "range" adds every row from the anchor to `ref`, both
 * included, in list order, to what is selected (nothing taken out) and
 * keeps the anchor; with no anchor in this list it adds only `ref` and makes
 * it the anchor.
 */
export function clickedSelection(current: readonly GeometryReference[], ref: GeometryReference, kind: ClickKind, rows: readonly GeometryReference[], anchor: GeometryReference | null): Clicked {
  if (kind === "only") return { items: [ref], anchor: ref };
  const has = (r: GeometryReference) => current.some((c) => same(c, r));
  if (kind === "toggle") return { items: has(ref) ? current.filter((c) => !same(c, ref)) : [...current, ref], anchor: ref };
  const from = anchor === null ? -1 : rows.findIndex((r) => same(r, anchor));
  const to = rows.findIndex((r) => same(r, ref));
  if (from < 0 || to < 0) return { items: has(ref) ? [...current] : [...current, ref], anchor: ref };
  const span = rows.slice(Math.min(from, to), Math.max(from, to) + 1);
  const added = span.filter((r, i) => !has(r) && span.findIndex((s) => same(s, r)) === i);
  return { items: [...current, ...added], anchor };
}

/**
 * The anchor a click on a row ranges from: `anchor` while the selection is
 * still what the rows' clicks (or Select all) left (`left`), else null, so
 * a Shift-click after Escape, a pick in the view or an edit that dropped
 * items never ranges from a row the person no longer has in mind.
 */
export function liveAnchor(anchor: GeometryReference | null, left: readonly GeometryReference[] | null, now: readonly GeometryReference[]): GeometryReference | null {
  if (anchor === null || left === null || left.length !== now.length) return null;
  return left.every((r, i) => same(r, now[i])) ? anchor : null;
}
