// Live bodies while a sketch is edited (live previews batch 4b, D8) and the AI assistant's change drawn before Accept
// (batch 4c, D13), Ben's rule of 16 Dec 2026: you never have to guess the end result.
//
// Both build a whole design on the helper kernel (`WorkspaceContext.helperKernel`) with the same rebuild the app runs
// (timeline-preview.ts `dropResult`), as Combine's exact preview and the timeline drags do. Those four share the one
// helper and its body store, so its work goes through `oneAtATime`: never two designs on it at once.

import type { DesignDocument } from "./document.ts";
import { namesOf } from "./timeline-preview.ts";

/** A sketch change waits this long before its bodies are worked out, so a drag or typing builds only where it stops. */
export const SKETCH_LIVE_WAIT_MS = 120;
/** How long the helper may take on a sketch's bodies before the line says Finish Sketch shows them, in ms (Combine's limit). */
export const SKETCH_LIVE_MS = 5000;
/** The "working" line shows only once working out takes this long, so quick sketch edits don't flash it. */
export const SKETCH_LIVE_QUIET_MS = 400;

/** How far a live preview got: worked out (with the items that fail in it), still working, past the limit, or refused. */
export type LiveState = { kind: "exact"; failed: readonly string[] } | { kind: "working" } | { kind: "slow" } | { kind: "refused"; why: string };

export const SKETCH_WORKING_WORDS = "Working out the bodies built from this sketch…";
export const SKETCH_SLOW_WORDS = "Too big to work out while sketching: Finish Sketch shows the bodies.";
export const NEW_FACE_SLOW_WORDS = "Too big to work out before OK: OK shows the bodies.";
export const AI_EXACT_WORDS = "Preview: the design as Accept leaves it.";
export const AI_WORKING_WORDS = "Working out the design as Accept leaves it…";
export const AI_SLOW_WORDS = "Too big to work out before Accept: the panel's list says what changes.";

/** Items in `state.failed` that don't fail now (`failedNow`), by name from `doc`: "" for none. */
function newlyFailed(doc: DesignDocument, failedNow: ReadonlySet<string>, failed: readonly string[]): string {
  const newly = failed.filter((id) => !failedNow.has(id));
  return newly.length === 0 ? "" : namesOf(doc, newly);
}

/**
 * The line over the view while a sketch is edited: nothing once its bodies are drawn as Finish Sketch leaves them
 * (they are the preview), else what holds them up, or the items the sketch as it is now makes fail.
 */
export function sketchLiveWords(doc: DesignDocument, failedNow: ReadonlySet<string>, state: LiveState): string {
  if (state.kind === "working") return SKETCH_WORKING_WORDS;
  if (state.kind === "slow") return SKETCH_SLOW_WORDS;
  if (state.kind === "refused") return `No live bodies: ${state.why}`;
  const names = newlyFailed(doc, failedNow, state.failed);
  return names === "" ? "" : `As the sketch is now, ${names} would fail.`;
}

/** The line over the view while the AI's change waits for Accept or Reject. */
export function aiPreviewWords(doc: DesignDocument, failedNow: ReadonlySet<string>, state: LiveState): string {
  if (state.kind === "working") return AI_WORKING_WORDS;
  if (state.kind === "slow") return AI_SLOW_WORDS;
  if (state.kind === "refused") return `No preview: ${state.why}`;
  const names = newlyFailed(doc, failedNow, state.failed);
  return names === "" ? AI_EXACT_WORDS : `${AI_EXACT_WORDS} ${names} would fail.`;
}

/** Whether `a` and `b` have the very same timeline items (the same objects, in order) apart from item `id`, and the same marker. */
export function sameItemsBut(a: DesignDocument, b: DesignDocument, id: string): boolean {
  const x = a.timeline.features;
  const y = b.timeline.features;
  if (a.timeline === b.timeline) return true;
  if (x.length !== y.length || JSON.stringify(a.timeline.marker) !== JSON.stringify(b.timeline.marker)) return false;
  return x.every((f, n) => f === y[n] || (f.id === id && y[n].id === id));
}

/** Runs jobs one after another, each starting once the one before has settled (failed or not): the helper's one lane. */
export function oneAtATime(): <T>(job: () => Promise<T>) => Promise<T> {
  let last: Promise<unknown> = Promise.resolve();
  return <T>(job: () => Promise<T>) => {
    const run = last.then(job);
    last = run.catch(() => undefined);
    return run;
  };
}
