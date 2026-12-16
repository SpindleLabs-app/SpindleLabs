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

/**
 * Combine's preview: the tool bodies drawn see-through in their operation's colour in place of themselves, over the
 * target as it is. The boolean is not worked out until OK (the robot arm's 91-body Join takes minutes), so nothing
 * here draws a result: the words say what OK will do with what is drawn.
 */
export const COMBINE_TINT_WORDS: Record<TintOperation, string> = {
  join: "Preview: the blue tools are joined into the target at OK. The result shows after OK.",
  cut: "Preview: the red tools are cut from the target at OK. The result shows after OK.",
  intersect: "Preview: OK keeps only where the target overlaps the amber tools. The result shows after OK.",
};
/** Combine's note while the tools are kept (Keep tools ticked): they stay as bodies after OK. */
export const KEEP_TOOLS_WORDS = " The tools stay as bodies.";
/** An edited Combine: its tools were used up by it and the target shown is its old result, so nothing is drawn over it. */
export const COMBINE_EDIT_WORDS = "No preview: this Combine's tools are part of the result shown. The new result shows after OK.";
