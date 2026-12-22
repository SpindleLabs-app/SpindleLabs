// What the line over the view says of the steps the timeline hides (hidden-steps.ts), and what an export with nothing to
// save says when it is because of them. The line in the app: packages/testing/journeys/hidden-steps.journey.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ALL_HIDDEN_STL, NO_BODY_STL, noBodyWords, STEPS_HIDDEN_STL } from "../src/actions.ts";
import { insertPreset, partDocument, type DesignDocument } from "../src/document.ts";
import { hiddenSteps } from "../src/hidden-steps.ts";
import { addSketch } from "../src/sketch.ts";

const one = partDocument("box", 10, 10, 10);
const { doc } = insertPreset(one, "box", 10, 10, 10); // Box 1, Box 2
const at = (d: DesignDocument, marker: string | undefined): DesignDocument => ({ ...d, timeline: { features: d.timeline.features, ...(marker !== undefined && { marker }) } });
const off = (d: DesignDocument, ...places: number[]): DesignDocument => ({ ...d, timeline: { ...d.timeline, features: d.timeline.features.map((f, i) => (places.includes(i) ? { ...f, suppressed: true } : f)) } });
const [b1, b2] = doc.timeline.features.map((f) => f.id);

test("the steps after the marker are counted; at the end there are none", () => {
  assert.equal(hiddenSteps(at(doc, undefined), null), null);
  assert.equal(hiddenSteps(at(doc, b2), null), null);
  assert.equal(hiddenSteps(at(doc, b1), null)?.words, "1 later step is not shown.");
  assert.equal(hiddenSteps(at(doc, "start"), null)?.words, "2 later steps are not shown.");
});

test("a suppressed step is named only when just suppressed, or when nothing at all is left to see", () => {
  assert.equal(hiddenSteps(off(doc, 1), null), null);
  assert.deepEqual(hiddenSteps(off(doc, 1), b2), { words: "Box 2 is suppressed, not deleted.", go: "Unsuppress", does: "unsuppress", id: b2 });
  // Unsuppressed since: nothing to say of it.
  assert.equal(hiddenSteps(doc, b2), null);
  assert.equal(hiddenSteps(off(doc, 0, 1), null)?.words, "Box 2 is suppressed, not deleted.");
  // Later steps come first: Unsuppress would show nothing of them.
  assert.equal(hiddenSteps(at(off(doc, 0), b1), b1)?.does, "end");
});

test("nothing to export: later steps that make a body are named as the cause, and only they", () => {
  assert.equal(noBodyWords(at(doc, "start")), STEPS_HIDDEN_STL);
  assert.equal(noBodyWords({ ...doc, timeline: { features: [] } }), NO_BODY_STL);
  // Only a sketch after the marker: going to the end brings no body.
  const sketch = addSketch({ ...doc, timeline: { features: [] } }).doc;
  assert.equal(noBodyWords(at(sketch, "start")), NO_BODY_STL);
  // Both boxes suppressed: going to the end brings none either.
  assert.equal(noBodyWords(at(off(doc, 0, 1), "start")), NO_BODY_STL);
  assert.notEqual(ALL_HIDDEN_STL, STEPS_HIDDEN_STL);
});
