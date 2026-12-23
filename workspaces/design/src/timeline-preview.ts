// Timeline drag previews (live previews batch 4, Ben's rule of 16 Dec 2026: you never have to guess the end result).
//
// While an item is dragged along the timeline bar (24f6), or the rollback marker is (24f5), the design as letting go
// there would leave it is built on the helper kernel (`WorkspaceContext.helperKernel`, as Combine's exact preview is,
// batch 3b) with the same rebuild the drop itself runs (`rebuildTimeline`), and drawn in place of the bodies, with a
// line over the view saying so and naming any item that would fail there. The app's own kernel is never asked, so a
// long drag holds nothing up; only the newest place is drawn; a place the drop refuses draws nothing (the bar already
// says why). Past TIMELINE_PREVIEW_MS the bodies stay as they are and the line says the result shows on letting go.

import type { KernelCalls } from "@fission/core";
import type { DesignDocument } from "./document.ts";
import { rebuildTimeline, settleKept, type BodyCache, type TimelineBuild } from "./rebuild.ts";
import { joinBodies, shownBodies, type Scene } from "./scene.ts";
import { itemName } from "./timeline-edits.ts";

/** How long the helper may take before the preview gives up for this place, in ms (Combine's limit). */
export const TIMELINE_PREVIEW_MS = 5000;
/** A drag waits this long at a place before it is worked out, so passing over items doesn't build each one. */
export const TIMELINE_PREVIEW_WAIT_MS = 120;

/** What the helper made of design `next`: every body as the drop's rebuild draws it, and the items that fail in it. */
export interface DropResult {
  scene: Scene;
  volume: number;
  /** Items of `next` the rebuild failed, in timeline order. */
  failed: string[];
  /** Each item's result in that rebuild (what sketch-place.ts reads to draw the bodies where a sketch sees them). */
  results: TimelineBuild["results"];
}

/** Design `next` built on `kernel` with body store `cache`: every body it shows (as the app draws after the drop) and its failed items. */
export async function dropResult(kernel: KernelCalls, cache: BodyCache, next: DesignDocument): Promise<DropResult> {
  const build = await rebuildTimeline(next, cache, kernel);
  const drawn = await shownBodies(next, build, cache);
  const failed = next.timeline.features.filter((f) => build.results[f.id]?.status === "failed").map((f) => f.id);
  return { scene: joinBodies(drawn, build), volume: drawn.reduce((sum, b) => sum + b.view.volume, 0), failed, results: build.results };
}

/**
 * Sketch edit `next` of design `before` (a point dragged, a size typed) as letting go or Enter records it: settled first
 * (rebuild.ts `settleKept`: an extrude whose outline the edit spoils keeps its last shape), then built as `dropResult`.
 * Built raw, the live bodies showed that extrude gone, "would fail", and letting go brought it back (app-wide hunt
 * 2026-12-22, A1-3 and A2-3).
 */
export async function sketchEditResult(kernel: KernelCalls, cache: BodyCache, before: DesignDocument, next: DesignDocument): Promise<DropResult> {
  return dropResult(kernel, cache, await settleKept(kernel, before, next, cache));
}

/** How far a drag's preview got: worked out, still working, past the limit, or refused by the helper. */
export type DropPreviewState = { kind: "exact"; failed: readonly string[] } | { kind: "working" } | { kind: "slow" } | { kind: "refused"; why: string };

export const DROP_EXACT_WORDS = "Preview: the design as letting go here leaves it.";
export const DROP_WORKING_WORDS = "Working out the design as letting go here leaves it…";
export const DROP_SLOW_WORDS = "Too big to work out while dragging: let go to see it.";

/** Items `ids` of `doc` by name, as a sentence's list: "Box 1", "Box 1 and Extrude 2", "Box 1, Box 2 and Extrude 3". */
export function namesOf(doc: DesignDocument, ids: readonly string[]): string {
  const names = ids.map((id) => {
    const f = doc.timeline.features.find((g) => g.id === id);
    return f === undefined ? id : itemName(f);
  });
  return names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/**
 * The line over the view while a drag is previewed: what is drawn, and the items that would fail at this place and
 * don't fail now (`failedNow`), named from `next` (an item's name is the same in both designs).
 */
export function dropPreviewWords(next: DesignDocument, failedNow: ReadonlySet<string>, state: DropPreviewState): string {
  if (state.kind === "working") return DROP_WORKING_WORDS;
  if (state.kind === "slow") return DROP_SLOW_WORDS;
  if (state.kind === "refused") return `No preview: ${state.why}`;
  const newly = state.failed.filter((id) => !failedNow.has(id));
  if (newly.length === 0) return DROP_EXACT_WORDS;
  return `${DROP_EXACT_WORDS} ${namesOf(next, newly)} would fail.`;
}
