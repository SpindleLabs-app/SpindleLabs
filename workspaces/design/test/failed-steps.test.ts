// What the strip over the view says of the steps that didn't work (failed-steps.ts). In the app: apps/fission/e2e/failed-steps.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Window } from "happy-dom";
import { insertPreset, partDocument } from "../src/document.ts";
import { failedSteps, failedStepsNote } from "../src/failed-steps.ts";
import { moveMarker, suppressItem } from "../src/timeline-edits.ts";

const { doc } = insertPreset(partDocument("box", 10, 10, 10), "box", 10, 10, 10); // Box 1, Box 2
const [b1, b2] = doc.timeline.features.map((f) => f.id) as [string, string];

test("the strip names the one step that failed, counts more, and is about the first of them in the timeline", () => {
  assert.equal(failedSteps(doc, new Set()), null);
  assert.deepEqual(failedSteps(doc, new Set([b2])), { words: "Box 2 didn't work.", id: b2, name: "Box 2" });
  // The set's order is not the timeline's: Box 1 comes first there.
  assert.deepEqual(failedSteps(doc, new Set([b2, b1])), { words: "2 steps didn't work.", id: b1, name: "Box 1" });
});

test("a step turned off, stepped back over or gone is not one that didn't work", () => {
  const failed = new Set([b2]);
  assert.equal(failedSteps(suppressItem(doc, b2, true), failed), null);
  assert.equal(failedSteps(moveMarker(doc, b1), failed), null);
  assert.equal(failedSteps({ ...doc, timeline: { features: [doc.timeline.features[0]!] } }, failed), null);
});

test("its buttons are about the step shown now; Fix it is there only when the step can be opened", () => {
  const page = new Window().document as unknown as Document;
  const done: string[] = [];
  const note = failedStepsNote(page.body, { fix: (id) => done.push(`fix ${id}`), why: (id) => done.push(`why ${id}`) });
  const [fix, why] = [...note.element.querySelectorAll("button")] as [HTMLButtonElement, HTMLButtonElement];
  assert.equal(note.element.hidden, true);
  note.show(failedSteps(doc, new Set([b1])));
  note.show(failedSteps(doc, new Set([b2])));
  assert.equal(note.element.hidden, false);
  assert.equal(note.element.querySelector("#failed-steps-words")!.textContent, "Box 2 didn't work.");
  assert.deepEqual([fix.textContent, fix.getAttribute("aria-label"), why.textContent], ["Fix it", "Fix it: open Box 2", "Why?"]);
  fix.click();
  why.click();
  assert.deepEqual(done, [`fix ${b2}`, `why ${b2}`]);
  note.show(failedSteps(doc, new Set([b2])), false);
  assert.deepEqual([fix.hidden, why.hidden], [true, false]);
  note.show(null);
  assert.equal(note.element.hidden, true);
  why.click();
  assert.equal(done.length, 2, "nothing shown, nothing to say why of");
});
