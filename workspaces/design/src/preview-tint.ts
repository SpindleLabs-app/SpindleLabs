// Live previews batch 3 (Ben's rule, 16 Dec 2026: every change shows its end result before it is committed).
//
// The colour a see-through preview is drawn in says what OK does with it, the same in Extrude (new or edited) and
// Combine: blue is added (Join), red is taken away (Cut), amber keeps only the overlap (Intersect). These previews draw
// the shapes as they are and never a boolean's result that has not been worked out, so the words say which.

import type { ExtrudeShow } from "@fission/core";

/** What a preview's shape does at OK. */
export type TintOperation = "join" | "cut" | "intersect";

/** The view's flags for an operation's colour (the Extrude layer's preview: red Cut, amber Intersect, blue otherwise). */
export function tintOf(operation: string | null | undefined): Pick<ExtrudeShow, "cut" | "intersect"> {
  return operation === "cut" ? { cut: true } : operation === "intersect" ? { intersect: true } : {};
}

/** The colour's name in words, as the panels say it ("" for a shape that is not an operation's). */
export function tintName(operation: string | null | undefined): "" | "blue" | "red" | "amber" {
  return operation === "cut" ? "red" : operation === "intersect" ? "amber" : operation === "join" ? "blue" : "";
}

/** A new Extrude's operation shown: the colour of its preview and what OK does with it, after the panel's own note. */
export const EXTRUDE_TINT_WORDS: Record<TintOperation, string> = {
  join: "The extrude is drawn blue.",
  cut: "The extrude is drawn red: what OK cuts away.",
  intersect: "The extrude is drawn amber.",
};

// Combine's words (the ghost, the exact result, and what an edited one shows) are in combine-result.ts.
