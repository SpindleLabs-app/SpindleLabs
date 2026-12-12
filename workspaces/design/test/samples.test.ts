// Insert ▾ > Example models (samples.ts): a whole example design added into the open one, every id moved past the
// open design's counter, bodies numbered after its own, names kept unique, put in at the marker as one block.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { insertPreset, type DesignDocument } from "../src/document.ts";
import { addSketch, drawLine } from "../src/sketch.ts";
import { extrudeSketch } from "../src/extrude.ts";
import { renameItem } from "../src/timeline-edits.ts";
import { COUNTED, EXAMPLES, exampleDesign, exampleStep, insertedDesign } from "../src/samples.ts";
import { freshDesign } from "../src/start-fresh.ts";
import { setBodyColour } from "../src/body-colour.ts";

/** A small example: Sketch 1 (a triangle) and Box 1's name taken by its extrude, sketch hidden as the app hides it. */
function smallExample(): DesignDocument {
  const s = addSketch(freshDesign(), "XY");
  let d = drawLine(s.doc, s.id, [0, 0], [10, 0]).doc;
  d = drawLine(d, s.id, [10, 0], [0, 10]).doc;
  d = drawLine(d, s.id, [0, 10], [0, 0]).doc;
  const e = extrudeSketch(d, s.id, 5);
  const r = renameItem(e.doc, e.id, "Box 1");
  if ("refused" in r) throw new Error(r.refused);
  return { ...r.doc, hidden: [s.id] };
}

test("hand-worked: a small example inserted into a design holding a box", () => {
  const box = insertPreset(freshDesign(), "box", 40, 30, 20).doc; // feature-1, counter 2, Body 1, next body 2
  const ex = smallExample();
  // The example's own ids, from its counter starting at 1: sketch-1, its points and lines, then feature-N its extrude.
  const exIds = ex.timeline.features.map((f) => f.id);
  assert.equal(exIds[0], "sketch-1");
  const extrude = exIds[1];
  const n = Number(extrude.split("-")[1]);
  const got = insertedDesign(box, ex);
  // Every id moves up by the open design's counter less one (2 - 1 = 1): sketch-1 is sketch-2, feature-n is feature-(n+1).
  assert.deepEqual(got.ids, ["sketch-2", `feature-${n + 1}`]);
  assert.deepEqual(got.doc.timeline.features.map((f) => f.id), ["feature-1", "sketch-2", `feature-${n + 1}`]);
  assert.equal(got.doc.nextId, box.nextId + ex.nextId - 1);
  assert.equal(got.doc.timeline.features[2].intent.parameters.sketch, "sketch-2", "the extrude still names its own sketch");
  assert.deepEqual(got.doc.sketches.map((s) => s.id), ["sketch-2"]);
  // Every point and line of the sketch moved by 1 too, and none of the box's ids was touched.
  const before = ex.sketches[0].points.map((p) => Number(p.id.split("-")[1]) + 1);
  assert.deepEqual(got.doc.sketches[0].points.map((p) => Number(p.id.split("-")[1])), before);
  // "Box 1" is the preset's name already, so the example's Box 1 is Box 1 2 (the next free number).
  assert.deepEqual(got.doc.timeline.features.map((f) => f.provenance.self.label), ["Box 1", "Sketch 1", "Box 1 2"]);
  assert.equal(got.doc.timeline.features[2].provenance.from[0].label, "Sketch 1");
  // Bodies: the box is Body 1, the example's body (its Body 1) is Body 2; the next is 3.
  assert.deepEqual(got.doc.bodies, [{ id: "body:feature-1", number: 1 }, { id: `body:feature-${n + 1}`, number: 2 }]);
  assert.equal(got.doc.nextBody, 3);
  // The example's sketch stays hidden under its new id.
  assert.deepEqual(got.doc.hidden, ["sketch-2"]);
  // The open design's own items are the same objects, untouched.
  assert.equal(got.doc.timeline.features[0], box.timeline.features[0]);
});

test("put in at the marker as one block, the marker after the last item added", () => {
  const two = insertPreset(insertPreset(freshDesign(), "box", 40, 30, 20).doc, "cylinder", 40, 30, 20).doc;
  const rolled: DesignDocument = { ...two, timeline: { ...two.timeline, marker: "feature-1" } };
  const got = insertedDesign(rolled, smallExample());
  assert.deepEqual(got.doc.timeline.features.map((f) => f.id), ["feature-1", ...got.ids, "feature-2"]);
  assert.equal(got.doc.timeline.marker, got.ids.at(-1));
});

test("inserted twice, no id or name is used twice (the check fails on a shift of 0)", () => {
  const ex = exampleDesign(readFileSync(new URL("../src/samples/robot-arm.spindle", import.meta.url), "utf8"));
  const once = insertedDesign(freshDesign(), ex).doc;
  const twice = insertedDesign(once, ex).doc;
  const ids = (d: DesignDocument) => [...d.timeline.features.map((f) => f.id), ...d.sketches.flatMap((s) => [...s.points.map((p) => p.id), ...s.curves.map((c) => c.id)])];
  const all = ids(twice);
  assert.equal(new Set(all).size, all.length, "every id once");
  assert.equal(twice.timeline.features.length, 2 * ex.timeline.features.length);
  const names = twice.timeline.features.map((f) => f.provenance.self.label.toLowerCase());
  assert.equal(new Set(names).size, names.length, "every name once");
  assert.equal(new Set(twice.bodies!.map((b) => b.number)).size, twice.bodies!.length, "every body number once");
  // The check can fail: the example pasted twice with no shift repeats every id.
  const naive = [...ids(once), ...ids(once)];
  assert.notEqual(new Set(naive).size, naive.length);
});

test("the list: the robot arm, the gingerbread house, the starship and the drone, each with a step name, each file read as a design", async () => {
  assert.deepEqual(EXAMPLES.map((e) => e.id), ["robot-arm", "gingerbread-house", "starship", "drone"]);
  assert.equal(exampleStep(EXAMPLES[0]), "Insert Robot arm");
  assert.equal(exampleStep(EXAMPLES[1]), "Insert Gingerbread house");
  assert.equal(exampleStep(EXAMPLES[2]), "Insert Starship");
  for (const [e, file] of [[EXAMPLES[0], "../src/samples/robot-arm.spindle"], [EXAMPLES[1], "../src/samples/gingerbread-house.spindle"], [EXAMPLES[2], "../src/samples/starship.spindle"], [EXAMPLES[3], "../../../apps/fission/src/demo/drone.spindle"]] as const) {
    const d = exampleDesign(readFileSync(new URL(file, import.meta.url), "utf8"));
    assert.ok(d.timeline.features.length > 10, e.label);
  }
  assert.throws(() => exampleDesign(JSON.stringify({ workspaces: {} })), /no design/);
});

test("hand-worked: which words are ids that move, plain, inside names and percent-encoded", () => {
  const shifted = (text: string) => text.replace(COUNTED, (_, k: string, n: string) => `${k}-${Number(n) + 100}`);
  assert.equal(shifted("feature-3"), "feature-103");
  assert.equal(shifted("body:feature-12/piece:1"), "body:feature-112/piece:1", "the piece number is not an id");
  assert.equal(shifted("design:face%3Afeature-119%2Fleft%2Bface%3Afeature-119%2Ftop"), "design:face%3Afeature-219%2Fleft%2Bface%3Afeature-219%2Ftop");
  // Not ids: a word ending in an id kind, a number in a name, an origin's name.
  assert.equal(shifted("prefeature-3"), "prefeature-3");
  assert.equal(shifted("Sketch 6 on the XY plane"), "Sketch 6 on the XY plane");
  assert.equal(shifted("origin-xy"), "origin-xy");
});

test("an example's colours come with it, under its moved ids; the open design's own colours stay (step 66b)", () => {
  // The box (feature-1, counter 2) coloured red; the example's extrude coloured orange under its own id.
  const box = setBodyColour(insertPreset(freshDesign(), "box", 40, 30, 20).doc, "body:feature-1", "#d7263d");
  const ex = smallExample();
  const exBody = `body:${ex.timeline.features.at(-1)!.id}`;
  const painted = setBodyColour(ex, exBody, "#f28c28");
  const { doc, ids } = insertedDesign(box, painted);
  // Every example id moves on by the box's counter less 1 (1), so the extrude's body is its id moved.
  const movedBody = `body:${ids.at(-1)}`;
  assert.notEqual(movedBody, exBody);
  assert.deepEqual(doc.colours, { "body:feature-1": "#d7263d", [movedBody]: "#f28c28" });
  // Uncoloured on both sides: no colours field at all.
  assert.equal(Object.hasOwn(insertedDesign(insertPreset(freshDesign(), "box", 40, 30, 20).doc, ex).doc, "colours"), false);
  // The shipped robot arm, inserted beside a box: every one of its 91 bodies keeps a colour.
  const robot = exampleDesign(readFileSync(new URL("../src/samples/robot-arm.spindle", import.meta.url), "utf8"));
  const beside = insertedDesign(insertPreset(freshDesign(), "box", 40, 30, 20).doc, robot).doc;
  assert.equal(Object.keys(beside.colours ?? {}).length, Object.keys(robot.colours ?? {}).length);
  assert.equal(Object.keys(robot.colours ?? {}).length, 91);
  // And the gingerbread house's 207.
  const house = exampleDesign(readFileSync(new URL("../src/samples/gingerbread-house.spindle", import.meta.url), "utf8"));
  const houseBeside = insertedDesign(insertPreset(freshDesign(), "box", 40, 30, 20).doc, house).doc;
  assert.equal(Object.keys(houseBeside.colours ?? {}).length, 207);
  // And the starship's 666.
  const ship = exampleDesign(readFileSync(new URL("../src/samples/starship.spindle", import.meta.url), "utf8"));
  const shipBeside = insertedDesign(insertPreset(freshDesign(), "box", 40, 30, 20).doc, ship).doc;
  assert.equal(Object.keys(shipBeside.colours ?? {}).length, 666);
});
