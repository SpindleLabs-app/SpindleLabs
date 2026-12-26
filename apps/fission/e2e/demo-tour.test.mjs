// The ?demo tour's steps and marker rules (src/demo-steps.ts), worked by hand, and every step's item checked against the
// shipped project (src/demo/drone.spindle). The tour in the browser on the real kernel is e2e/demo-tour.mjs.
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { buttonToward, countWords, DEMO_STEPS, helperFits, patternCountOf, placeOf, testDone, TEST_OPENING, testWaitWords, timelineOf } from "../src/demo-steps.ts";

const shipped = JSON.parse(readFileSync(new URL("../src/demo/drone.spindle", import.meta.url), "utf8"));

test("every step names an item the shipped timeline has, the steps going forward through it, ending at the end", () => {
  const { labels, marker } = timelineOf(shipped);
  assert.equal(labels.length, 20, "20 items: 7 sketches and their extrudes, a pattern, a combine, a box, a chamfer, a shell and a move");
  assert.equal(marker, 20, "the file opens with every item built");
  const places = DEMO_STEPS.map((s) => placeOf(s, labels));
  // Step 1 is the plate's sketch and extrude (2), each later step a few items on, the frame done at step 10 (20).
  assert.deepEqual(places, [20, 2, 4, 6, 8, 10, 11, 12, 16, 18, 20, 20, 20, 20]);
  for (let i = 2; i < places.length; i++) assert.ok(places[i] >= places[i - 1], `step ${i} goes forward`);
  // A deliberate break: a step naming an item the file doesn't have is refused in words.
  assert.throws(() => placeOf({ upto: "Five arms" }, labels), /no item called Five arms/);
});

test("hand-worked: the marker read from Design's data", () => {
  const f = (id, label) => ({ id, provenance: { self: { label } } });
  const design = (marker) => ({ workspaces: { design: { timeline: { features: [f("a", "A"), f("b", "B"), f("c", "C")], ...(marker === undefined ? {} : { marker }) } } } });
  assert.deepEqual(timelineOf(design(undefined)), { ids: ["a", "b", "c"], labels: ["A", "B", "C"], marker: 3 });
  assert.equal(timelineOf(design("start")).marker, 0);
  assert.equal(timelineOf(design("b")).marker, 2);
  assert.equal(timelineOf(design("gone")).marker, 3, "a marker on no item counts as the end");
  assert.deepEqual(timelineOf({ workspaces: {} }), { ids: [], labels: [], marker: 0 });
});

test("hand-worked: the playback button toward the target", () => {
  // [marker, target, count] → button
  const table = [
    [5, 5, 20, null],
    [20, 2, 20, "start"], // far back: to the start, then forward
    [5, 0, 20, "start"],
    [3, 20, 20, "end"],
    [3, 4, 20, "forward"],
    [12, 11, 20, "back"],
    [12, 6, 20, "back"], // 6 back, 6 from the start: back
    [12, 5, 20, "start"], // 7 back, 5 from the start: the start
  ];
  for (const [m, t, n, want] of table) assert.equal(buttonToward(m, t, n), want, `${m} → ${t} of ${n}`);
});

test("the count line: the welcome and the end by name, 12 numbered steps between", () => {
  assert.equal(countWords(0), "Tour");
  assert.equal(countWords(1), "Step 1 of 12");
  assert.equal(countWords(12), "Step 12 of 12");
  assert.equal(countWords(13), "The end");
  // The count says the number, so no title says it again.
  for (const s of DEMO_STEPS) assert.doesNotMatch(s.title, /^\s*(step )?\d/i, s.title);
  assert.equal(new Set(DEMO_STEPS.map((s) => s.title)).size, DEMO_STEPS.length, "each its own title");
});

test("the captions are plain words: no other company's product names and nothing promising more than the tour does", () => {
  for (const s of DEMO_STEPS) {
    assert.doesNotMatch(s.caption, /Fusion|SolidWorks|Onshape|LightBurn|Bambu|fillet|round the edge/i, s.title);
    assert.ok(s.caption.length <= 330, `${s.title}: a short caption (${s.caption.length})`);
  }
});

test("hand-worked: the pattern's count read from its summary", () => {
  // The shipped frame's pattern says "4 of Arm round the Z axis, joined": its first number is 4.
  assert.equal(patternCountOf(shipped, "Four arms"), 4);
  const six = structuredClone(shipped);
  const f = six.workspaces.design.timeline.features.find((x) => x.provenance.self.label === "Four arms");
  f.intent.summary = "6 of Arm round the Z axis, joined";
  assert.equal(patternCountOf(six, "Four arms"), 6);
  // No such item, or a summary not starting with a number: null, never a guess.
  assert.equal(patternCountOf(shipped, "Five arms"), null);
  f.intent.summary = "Arm round the Z axis";
  assert.equal(patternCountOf(six, "Four arms"), null);
});

test("hand-worked: step 12's words while the stress test runs and once it is done (website bug hunt 2026-12-11)", () => {
  assert.equal(TEST_OPENING, "Opening TestLab…");
  assert.equal(testWaitWords("Solving…", 12.9), "Running the stress test: Solving… 12 s so far.");
  assert.equal(testWaitWords("Making the mesh…", 0.4), "Running the stress test: Making the mesh… 0 s so far.");
  assert.equal(testWaitWords("", 3), "Running the stress test: Starting… 3 s so far.", "before TestLab names a stage");
  assert.equal(testWaitWords("Solving…", -1), "Running the stress test: Solving… 0 s so far.", "never a negative time");
  // Once it is in, the words are TestLab's verdict and what to look at, two short sentences; never what to change.
  assert.equal(testDone("Holds"), "The result: Holds. Red is where the stress is highest, and the bend is drawn bigger than it really is.");
  assert.match(testDone(""), /^Done\. Red is where/, "no verdict on the page: none made up");
  assert.doesNotMatch(testDone("Breaks"), /thicker|change|hold it|make it/i);
  // The step's caption stays honest: the real solver, and that it takes a while.
  const twelve = DEMO_STEPS.find((s) => s.action === "testlab");
  assert.match(twelve.caption, /real solver, not an animation, so it takes a little while/);
  assert.equal(twelve.caption.split(". ").length, 2, "two sentences: the phone's card never scrolls them");
  assert.ok(twelve.caption.length <= 230, `${twelve.caption.length} characters`);
});

test("a helper kernel for step 12's test only where there are two cores or more and, where the browser says, 2 GB of memory or more", () => {
  // Cores: one is too few (the helper would take the only one from the tour's rebuilds), two is enough.
  assert.equal(helperFits({ hardwareConcurrency: 1 }), false);
  assert.equal(helperFits({ hardwareConcurrency: 2 }), true);
  assert.equal(helperFits({ hardwareConcurrency: 8 }), true);
  assert.equal(helperFits({}), false, "a browser that doesn't say its cores is taken as one");
  // Memory (Chrome's deviceMemory, in GB, rounded down to 0.25, 0.5, 1, 2, 4, 8): below 2 is too little.
  assert.equal(helperFits({ hardwareConcurrency: 4, deviceMemory: 1 }), false);
  assert.equal(helperFits({ hardwareConcurrency: 4, deviceMemory: 0.5 }), false);
  assert.equal(helperFits({ hardwareConcurrency: 4, deviceMemory: 2 }), true);
  assert.equal(helperFits({ hardwareConcurrency: 4, deviceMemory: 8 }), true);
  assert.equal(helperFits({ hardwareConcurrency: 4 }), true, "a browser that doesn't say its memory (Firefox, Safari)");
  assert.equal(helperFits({ hardwareConcurrency: 1, deviceMemory: 8 }), false);
});
