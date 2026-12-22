// A sketch on a construction plane keeps depending on that plane after every sketch edit, and a design saved without it
// opens again (app-wide hunt 2026-12-22, A1-1: deleting one line of such a sketch made a project that would not open,
// "Design sketch sketch-3 is on construction feature-2 but does not depend on it").
import { test } from "node:test";
import assert from "node:assert/strict";
import { insertConstruct } from "../src/construct.ts";
import { partDocument, readDesignDocument, type DesignDocument } from "../src/document.ts";
import { addConstructSketch, addSketch, deleteCurve, deletePoint, drawCircle, drawPoint, drawRectangle, pinNewPoints } from "../src/sketch.ts";
import { deleteCurves } from "../src/sketch-select.ts";

/** An offset plane 30 mm over XY, worked out by hand: the point (0, 0, 30), normal +z. */
const PLANE = { kind: "plane", point: [0, 0, 30], normal: [0, 0, 1], near: [0, 0, 30] } as never;
/** Box 40 × 30 × 20 (feature-1), the offset plane (feature-2) and a 10 mm square sketched on it (sketch-3). */
function start() {
  const { doc, id } = insertConstruct(partDocument("box", 40, 30, 20), "offset_plane", { plane: "XY" }, 30, PLANE);
  const s = addConstructSketch(doc, id);
  return { doc: drawRectangle(s.doc, s.id, [0, 0], [10, 10]).doc, plane: id, sketch: s.id };
}
const deps = (d: DesignDocument, id: string) => d.timeline.features.find((f) => f.id === id)!.dependsOn;
/** The design through a file and back, as a reload or Open reads it. */
const reopened = (d: DesignDocument) => readDesignDocument(JSON.parse(JSON.stringify(d)));

test("as drawn: the sketch depends on its plane, and opens again (control)", () => {
  const { doc, plane, sketch } = start();
  assert.equal(plane, "feature-2");
  assert.deepEqual(deps(doc, sketch), [plane]);
  assert.deepEqual(deps(reopened(doc), sketch), [plane]);
});

test("on XY, a line deleted: no dependency, opens (control)", () => {
  const s = addSketch(partDocument("box", 40, 30, 20));
  const r = drawRectangle(s.doc, s.id, [0, 0], [10, 10]);
  const after = deleteCurve(r.doc, s.id, r.ids[0]);
  assert.deepEqual(deps(after, s.id), []);
  assert.deepEqual(deps(reopened(after), s.id), []);
});

test("a curve deleted, a lone point deleted: the sketch still depends on its plane, and opens", () => {
  const { doc, plane, sketch } = start();
  const c = drawCircle(doc, sketch, [5, 5], 2);
  const p = drawPoint(doc, sketch, [50, 50]);
  for (const after of [deleteCurves(c.doc, sketch, [c.id]), deletePoint(p.doc, sketch, p.id)]) {
    assert.deepEqual(deps(after, sketch), [plane]);
    assert.deepEqual(deps(reopened(after), sketch), [plane]);
  }
});

test("a point pinned to the box's corner: the plane first, then the box", () => {
  const { doc, plane, sketch } = start();
  const c = drawCircle(doc, sketch, [40, 30], 2);
  const target = { at: [40, 30], kind: "endpoint", feature: "feature-1", name: "vertex:x" } as never;
  const after = pinNewPoints(doc, c.doc, sketch, [target]);
  assert.deepEqual(deps(after, sketch), [plane, "feature-1"]);
  assert.deepEqual(deps(reopened(after), sketch), [plane, "feature-1"]);
});

test("a file saved without the plane in dependsOn (before this fix) opens, the plane put back first", () => {
  const { doc, plane, sketch } = start();
  const spoiled = JSON.parse(JSON.stringify(doc));
  spoiled.timeline.features.find((f: { id: string }) => f.id === sketch).dependsOn = [];
  assert.deepEqual(deps(readDesignDocument(spoiled), sketch), [plane]);
  spoiled.timeline.features.find((f: { id: string }) => f.id === sketch).dependsOn = ["feature-1"];
  assert.deepEqual(deps(readDesignDocument(spoiled), sketch), [plane, "feature-1"]);
  // Nothing else is mended: the plane must still be a construction plane before the sketch.
  const late = JSON.parse(JSON.stringify(doc));
  const items = late.timeline.features;
  const at = items.findIndex((f: { id: string }) => f.id === plane);
  items.push(items.splice(at, 1)[0]);
  assert.throws(() => readDesignDocument(late), /not a construction plane before it in the timeline/);
  // The data passed in is left as it was.
  assert.deepEqual(spoiled.timeline.features.find((f: { id: string }) => f.id === sketch).dependsOn, ["feature-1"]);
});
