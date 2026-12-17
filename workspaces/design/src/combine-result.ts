// Combine's exact preview (live previews batch 3b, Ben's rule of 16 Dec 2026: you never have to guess the end result).
//
// While Combine is open, the design as OK would record it is built on a helper kernel of its own (a second worker,
// `WorkspaceContext.helperKernel`), with the same rebuild OK's check uses (`rebuildTimeline`, as `checkedItem` does), so
// the bodies drawn are the ones OK makes, never an estimate. The app's own kernel is never asked, so a slow Join holds
// nothing up. Only the newest picks are drawn; an answer for older picks is dropped. Past COMBINE_PREVIEW_MS the tools'
// see-through ghost stays with words that say the result shows after OK (an answer that still comes in for the picks
// shown is drawn then). A Combine the kernel refuses keeps the ghost and says why, as OK would.

import type { DisplayMesh, KernelCalls } from "@fission/core";
import type { DesignDocument } from "./document.ts";
import { rebuildTimeline, type BodyCache } from "./rebuild.ts";
import { joinBodies, shownBodies, type Scene } from "./scene.ts";
import type { TintOperation } from "./preview-tint.ts";

/** How long the helper may take before the preview falls back to the tools' ghost and its words, in ms. */
export const COMBINE_PREVIEW_MS = 5000;

/** What the helper made of the design `next`: every body as OK's rebuild draws it, or the Combine's refusal in the rebuild's words. */
export type CombineResult = { scene: Scene; volume: number } | { refused: string };

/**
 * Design `next` (the Combine `made` recorded in it as OK records it) built on `kernel` with body store `cache`: the
 * Combine refused (its rebuild's words), or every body the design then shows (shownBodies, as the app draws after OK)
 * joined into one scene, with their total volume as the kernel measured them.
 */
export async function combineResult(kernel: KernelCalls, cache: BodyCache, next: DesignDocument, made: string): Promise<CombineResult> {
  const build = await rebuildTimeline(next, cache, kernel);
  const r = build.results[made];
  if (r === undefined) return { refused: "This Combine is after the timeline's marker, so OK builds nothing yet." };
  if (r.status === "failed") return { refused: r.message };
  const drawn = await shownBodies(next, build, cache);
  return { scene: joinBodies(drawn, build), volume: drawn.reduce((sum, b) => sum + b.view.volume, 0) };
}

/**
 * The body a click on the drawn result picks (`hit`, the drawn body clicked, at `point` where the ray met it). A body
 * drawn as it is now, and not one of the Combine's own (`used`: the target first, then the tools, as drawn now), picks
 * itself. On the result every face lies on a face of the target or of a tool (a boolean makes no new surface), so the
 * click picks the one whose surface is nearest the point: a click on a cut's wall picks the tool that cut it, on the
 * joined tool's part that tool, elsewhere the target. With no point (a tap that met no face), the target.
 */
export function pickOnResult(hit: string, now: ReadonlySet<string>, used: readonly { body: string; mesh: Pick<DisplayMesh, "positions" | "indices"> }[], point?: readonly [number, number, number]): string | null {
  if (now.has(hit) && !used.some((u) => u.body === hit)) return hit;
  if (used.length === 0) return null;
  if (point === undefined) return used[0].body;
  let best = used[0].body;
  let nearest = Infinity;
  for (const u of used) {
    const d = meshDistance(point, u.mesh);
    if (d < nearest) (nearest = d), (best = u.body);
  }
  return best;
}

/** The distance from `p` to the nearest triangle of `mesh` (Infinity for none). */
export function meshDistance(p: readonly [number, number, number], mesh: Pick<DisplayMesh, "positions" | "indices">): number {
  const x = mesh.positions;
  const at = (i: number): [number, number, number] => [x[3 * i], x[3 * i + 1], x[3 * i + 2]];
  let best = Infinity;
  for (let t = 0; t + 2 < mesh.indices.length; t += 3) {
    const d = triangleDistance(p, at(mesh.indices[t]), at(mesh.indices[t + 1]), at(mesh.indices[t + 2]));
    if (d < best) best = d;
  }
  return best;
}

type V = readonly [number, number, number];
const sub = (a: V, b: V): [number, number, number] => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const along = (a: V, d: V, t: number): [number, number, number] => [a[0] + d[0] * t, a[1] + d[1] * t, a[2] + d[2] * t];

/** The distance from `p` to triangle `a b c`: its closest point found by which region of the triangle `p` lies over. */
export function triangleDistance(p: V, a: V, b: V, c: V): number {
  const ab = sub(b, a);
  const ac = sub(c, a);
  const ap = sub(p, a);
  const d1 = dot(ab, ap);
  const d2 = dot(ac, ap);
  const gap = (q: V) => Math.hypot(...sub(p, q));
  if (d1 <= 0 && d2 <= 0) return gap(a);
  const bp = sub(p, b);
  const d3 = dot(ab, bp);
  const d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return gap(b);
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return gap(along(a, ab, d1 / (d1 - d3)));
  const cp = sub(p, c);
  const d5 = dot(ab, cp);
  const d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return gap(c);
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return gap(along(a, ac, d2 / (d2 - d6)));
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) return gap(along(b, sub(c, b), (d4 - d3) / (d4 - d3 + (d5 - d6))));
  const denom = 1 / (va + vb + vc);
  const v = vb * denom;
  const w = vc * denom;
  return gap([a[0] + ab[0] * v + ac[0] * w, a[1] + ab[1] * v + ac[1] * w, a[2] + ab[2] * v + ac[2] * w]);
}

/** How far the preview got: drawn exactly, being worked out, too slow, refused, or no helper (the ghost alone). */
export type CombinePreviewState = { kind: "exact" } | { kind: "working" } | { kind: "slow" } | { kind: "refused"; why: string } | { kind: "ghost" };

/** The tools' ghost: what OK does with the see-through tools drawn in their colour (the first sentence of every new Combine's line but the exact one). */
export const COMBINE_TOOL_WORDS: Record<TintOperation, string> = {
  join: "Preview: the blue tools are joined into the target at OK.",
  cut: "Preview: the red tools are cut from the target at OK.",
  intersect: "Preview: OK keeps only where the target overlaps the amber tools.",
};
/** The result drawn exactly: what the see-through tools over it are. */
export const COMBINE_EXACT_WORDS: Record<TintOperation, string> = {
  join: "Preview: the result as OK makes it, the joined tools drawn see-through in blue.",
  cut: "Preview: the result as OK makes it, what is cut away drawn see-through in red.",
  intersect: "Preview: the result as OK makes it, the tools drawn see-through in amber.",
};
export const WORKING_WORDS = " Working out the result…";
export const SLOW_WORDS = " Too big to work out before OK: the result shows after OK.";
/** No helper kernel on this computer: the ghost alone. */
export const AFTER_OK_WORDS = " The result shows after OK.";
/** Combine's note while the tools are kept (Keep tools ticked): they stay as bodies after OK. */
export const KEEP_TOOLS_WORDS = " The tools stay as bodies.";
export const EDIT_EXACT_WORDS = "Preview: the new result as OK makes it.";
export const EDIT_WORKING_WORDS = "Working out the new result…";
export const EDIT_SLOW_WORDS = "No preview: this Combine is too big to work out before OK. The new result shows after OK.";
/** An edited Combine with no helper: its tools were used up by it and the target shown is its old result, so nothing is drawn over it. */
export const COMBINE_EDIT_WORDS = "No preview: this Combine's tools are part of the result shown. The new result shows after OK.";

/** Combine's preview line for operation `op` (Keep tools `keep`), a new Combine's or an edited one's, at `state`. */
export function combinePreviewWords(op: TintOperation, keep: boolean, editing: boolean, state: CombinePreviewState): string {
  const kept = keep ? KEEP_TOOLS_WORDS : "";
  if (editing) {
    if (state.kind === "exact") return `${EDIT_EXACT_WORDS}${kept}`;
    if (state.kind === "working") return EDIT_WORKING_WORDS;
    if (state.kind === "slow") return EDIT_SLOW_WORDS;
    if (state.kind === "refused") return `No preview: ${state.why}`;
    return COMBINE_EDIT_WORDS;
  }
  if (state.kind === "exact") return `${COMBINE_EXACT_WORDS[op]}${kept}`;
  if (state.kind === "refused") return `${COMBINE_TOOL_WORDS[op]} No result: ${state.why}`;
  const tail = state.kind === "working" ? WORKING_WORDS : state.kind === "slow" ? SLOW_WORDS : AFTER_OK_WORDS;
  return `${COMBINE_TOOL_WORDS[op]}${tail}${kept}`;
}
