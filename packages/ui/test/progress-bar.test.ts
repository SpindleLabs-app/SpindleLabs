// The shared progress bar (src/progress-bar.ts): the fill worked out by hand, the time words at their edges, what a
// screen reader is told, Cancel, and the clock that stops (never left running behind a bar taken out of the page).
// In a browser: apps/fission/e2e/testlab-progress.mjs (TestLab's Run).
import { test } from "node:test";
import assert from "node:assert/strict";
import { barSays, progressBar, SHOW_TIME_AFTER_MS, stepFill, timeSoFar } from "../src/progress-bar.ts";

const { Window } = await import("happy-dom");

/** A page whose clock is set by hand, and whose timers are kept to be run by hand. */
function page() {
  const win = new Window();
  const doc = win.document as unknown as Document;
  let t = 1000;
  const timers = new Map<number, () => void>();
  let next = 1;
  const view = doc.defaultView as unknown as Record<string, unknown>;
  view.performance = { now: () => t };
  view.setTimeout = (f: () => void) => (timers.set(next, f), next++);
  view.clearTimeout = (id: number) => timers.delete(id);
  return {
    doc,
    advance(ms: number) {
      t += ms;
      const due = [...timers.entries()];
      timers.clear();
      for (const [, f] of due) f();
    },
    timers: () => timers.size,
  };
}

test("hand-worked: steps fill what is done and mark the one running; out of range held in range", () => {
  // 2 of 8 done (0.25), the third running, one eighth wide.
  assert.deepEqual(stepFill(8, 2), { done: 0.25, running: 0.125 });
  assert.deepEqual(stepFill(4, 0), { done: 0, running: 0.25 });
  // All 4 done: full, nothing running.
  assert.deepEqual(stepFill(4, 4), { done: 1, running: 0 });
  assert.deepEqual(stepFill(4, 9), { done: 1, running: 0 });
  assert.deepEqual(stepFill(4, -3), { done: 0, running: 0.25 });
  // No steps at all is one step.
  assert.deepEqual(stepFill(0, 0), { done: 0, running: 1 });
});

test("hand-worked: the time in words, whole seconds rounded down", () => {
  assert.equal(timeSoFar(0), "0 s so far");
  assert.equal(timeSoFar(1999), "1 s so far");
  assert.equal(timeSoFar(59_999), "59 s so far");
  assert.equal(timeSoFar(60_000), "1 min 00 s so far");
  assert.equal(timeSoFar(65_400), "1 min 05 s so far");
  assert.equal(timeSoFar(-5), "0 s so far");
});

test("a screen reader is told the step in words and how far; nothing known has no value", () => {
  const p = page();
  const bar = progressBar(p.doc, { label: "How far the test has got" });
  p.doc.body.append(bar.element);
  bar.start("Getting the part ready…");
  const track = bar.element.querySelector(".progress-bar-track")!;
  assert.equal(track.getAttribute("role"), "progressbar");
  assert.equal(track.getAttribute("aria-label"), "How far the test has got");
  assert.equal(track.hasAttribute("aria-valuenow"), false);
  assert.equal(bar.element.dataset.known, "false");
  assert.equal(bar.element.querySelector(".progress-bar-words")!.textContent, "Getting the part ready…");
  assert.equal(bar.element.querySelector(".progress-bar-words")!.getAttribute("aria-live"), "polite");
  // Step 3 of 4 (from 0: 2) running: half done.
  bar.steps(4, 2, "Solving…");
  assert.equal(track.getAttribute("aria-valuenow"), "50");
  assert.equal(track.getAttribute("aria-valuetext"), "Step 3 of 4: Solving…");
  assert.equal((bar.element.querySelector(".progress-bar-fill") as HTMLElement).style.getPropertyValue("--progress-done"), "0.5");
  assert.equal((bar.element.querySelector(".progress-bar-now") as HTMLElement).style.getPropertyValue("--progress-running"), "0.25");
  assert.equal((bar.element.querySelector(".progress-bar-now") as HTMLElement).hidden, false);
  // A known fraction: filled to there, nothing shimmering.
  bar.fraction(0.374, "Writing the file…");
  assert.equal(track.getAttribute("aria-valuenow"), "37");
  assert.equal(track.getAttribute("aria-valuetext"), "37%: Writing the file…");
  assert.equal((bar.element.querySelector(".progress-bar-now") as HTMLElement).hidden, true);
  bar.fraction(7, "x");
  assert.equal(track.getAttribute("aria-valuenow"), "100");
  bar.fraction(Number.NaN, "x");
  assert.equal(track.getAttribute("aria-valuenow"), "0");
  bar.stop();
});

test("the time shows from 2 s, counted from start; a note shows beside it; Cancel calls back", () => {
  const p = page();
  let cancelled = 0;
  const bar = progressBar(p.doc, { label: "x", cancel: { onCancel: () => cancelled++, data: { testlab: "cancel" } } });
  p.doc.body.append(bar.element);
  bar.start("Working…");
  const under = bar.element.querySelector(".progress-bar-under") as HTMLElement;
  assert.equal(under.hidden, true, "a quick run shows no time");
  p.advance(1000);
  assert.equal(under.hidden, true);
  p.advance(SHOW_TIME_AFTER_MS - 1000 - 1);
  assert.equal(under.hidden, true, "1.999 s: not yet");
  p.advance(1);
  assert.equal(under.hidden, false, "2 s exactly: shown");
  assert.equal(bar.element.querySelector(".progress-bar-time")!.textContent, "2 s so far");
  p.advance(1000);
  assert.equal(bar.element.querySelector(".progress-bar-time")!.textContent, "3 s so far");
  bar.note("Still working: this part is big.");
  assert.equal(bar.element.querySelector(".progress-bar-note")!.textContent, "Still working: this part is big.");
  bar.note(null);
  assert.equal(bar.element.querySelector(".progress-bar-note")!.textContent, "");
  const b = bar.element.querySelector<HTMLButtonElement>("button.progress-bar-cancel")!;
  assert.equal(b.textContent, "Cancel");
  assert.equal(b.dataset.testlab, "cancel");
  b.click();
  assert.equal(cancelled, 1);
  // A new start counts from 0 again and clears the note.
  bar.note("old");
  bar.start("Again…");
  assert.equal(bar.element.querySelector(".progress-bar-note")!.textContent, "");
  assert.equal(under.hidden, true);
  bar.stop();
});

test("the clock stops: at stop, and when the bar is out of the page (until put back)", () => {
  const p = page();
  const bar = progressBar(p.doc, { label: "x" });
  p.doc.body.append(bar.element);
  bar.start("Working…");
  assert.equal(p.timers(), 1);
  bar.stop();
  assert.equal(p.timers(), 0, "stop clears the timer");
  bar.steps(4, 1, "after stop");
  assert.equal(p.timers(), 0, "a step after stop starts no clock");
  // Taken out: the next tick finds it gone and stops; put back, resume goes on.
  bar.start("Working…");
  bar.element.remove();
  p.advance(1000);
  assert.equal(p.timers(), 0, "out of the page, no timer left behind");
  p.doc.body.append(bar.element);
  p.advance(4000);
  bar.resume();
  assert.equal(p.timers(), 1);
  assert.equal(bar.element.querySelector(".progress-bar-time")!.textContent, "5 s so far");
  bar.stop();
  assert.equal(p.timers(), 0);
});

// Combine's working bar (robot arm join): the host hears each count's time just before the bar shows that same time,
// so a rule keyed to it (Cancel reads Stop once the seconds show) never disagrees with the bar.
test("onTick: heard once a count with the very time the bar then shows; not while stopped or out of the page", () => {
  const p = page();
  const heard: number[] = [];
  const shownWhenHeard: string[] = [];
  const bar = progressBar(p.doc, {
    label: "x",
    onTick: (ms) => {
      heard.push(ms);
      shownWhenHeard.push(bar.element.querySelector(".progress-bar-time")!.textContent ?? "");
    },
  });
  p.doc.body.append(bar.element);
  bar.start("Checking…");
  assert.deepEqual(heard, [0]);
  p.advance(1000);
  p.advance(1000);
  assert.deepEqual(heard, [0, 1000, 2000]);
  // Heard before it is shown: at 2000 the time under the bar was still empty, then shows "2 s so far".
  assert.deepEqual(shownWhenHeard, ["", "", ""]);
  assert.equal(bar.element.querySelector(".progress-bar-time")!.textContent, "2 s so far");
  p.advance(1000);
  assert.equal(shownWhenHeard[3], "2 s so far");
  assert.equal(bar.element.querySelector(".progress-bar-time")!.textContent, "3 s so far");
  // Out of the page: no count heard; put back: heard again.
  bar.element.remove();
  p.advance(1000);
  assert.equal(heard.length, 4);
  p.doc.body.append(bar.element);
  bar.resume();
  assert.deepEqual(heard.slice(4), [4000]);
  bar.stop();
  p.advance(5000);
  assert.equal(heard.length, 5);
});

test("barSays: the words, then the time once shown, in one line", () => {
  const p = page();
  const bar = progressBar(p.doc, { label: "x" });
  p.doc.body.append(bar.element);
  bar.start("Checking the Join of 91 bodies…");
  assert.equal(barSays(bar.element), "Checking the Join of 91 bodies…");
  p.advance(SHOW_TIME_AFTER_MS);
  assert.equal(barSays(bar.element), "Checking the Join of 91 bodies… 2 s so far");
  // A note alone (no time yet) is not said: only the words and the time.
  bar.start("Again…");
  bar.note("Slow");
  assert.equal(barSays(bar.element), "Again…");
  bar.busy("");
  p.advance(SHOW_TIME_AFTER_MS);
  assert.equal(barSays(bar.element), "2 s so far");
});
