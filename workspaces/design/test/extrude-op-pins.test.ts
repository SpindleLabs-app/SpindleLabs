// Pins and projections on a body an extrude that joins or cuts changed (Combine hunt 2): snapping to such a body
// names the point by the extrude, with a design-wide edge name (design-edges.ts, rule 5), as a Combine's result is
// named. The saved file must open again as the same design; before the fix the reader took such names only on a Combine.

import { test } from "node:test";
import assert from "node:assert/strict";
import { XY_PLANE } from "@fission/core";
import { nodeKernel } from "../../../packages/testing/src/node-kernel.ts";
import { partDocument, readDesignDocument, type DesignDocument } from "../src/document.ts";
import { extrudeSketch, setExtrudeOperation } from "../src/extrude.ts";
import { sketchEdgeTargets } from "../src/face-edges.ts";
import { projectPick } from "../src/projection.ts";
import { BodyCache, rebuildTimeline } from "../src/rebuild.ts";
import { joinBodies, shownBodies } from "../src/scene.ts";
import { addSketch, drawCircle, pinNewPoints, projectEdges, drawRectangle } from "../src/sketch.ts";

const kernel = nodeKernel();
const reopened = (d: DesignDocument) => readDesignDocument(JSON.parse(JSON.stringify(d)));

/** Box 20 × 20 × 10 at the origin (feature-1), the square x/y 5..10 extruded 20 up as `op` on it, then an empty sketch on XY after it, built. */
async function boxWithOperation(op: "cut" | "join") {
  let doc = partDocument("box", 20, 20, 10);
  const s = addSketch(doc);
  doc = drawRectangle(s.doc, s.id, [5, 5], [10, 10]).doc;
  const e = extrudeSketch(doc, s.id, 20, false, undefined, { operation: op, bodies: ["body:feature-1"] });
  const p = addSketch(e.doc);
  const cache = new BodyCache(kernel);
  const build = await rebuildTimeline(p.doc, cache, kernel);
  assert.equal(build.results[e.id].status, "built");
  const scene = joinBodies(await shownBodies(p.doc, build, cache), build);
  return { doc: p.doc, sketch: p.id, extrude: e.id, scene, cache };
}

/** A circle centred on the box's corner (0, 0, 0), pinned there. */
async function pinnedOnCorner(op: "cut" | "join") {
  const b = await boxWithOperation(op);
  // The box's bottom front left corner is (0, 0, 0); seen from above, (0, 0). The extrude changed the box, so the
  // corner is named design-wide; its three faces are the box's (feature-1), so that is the item it hangs on.
  const corner = sketchEdgeTargets(b.doc, b.sketch, b.scene, XY_PLANE).find((t) => t.kind === "endpoint" && t.at[0] === 0 && t.at[1] === 0);
  await b.cache.close();
  assert.ok(corner);
  assert.equal(corner.feature, "feature-1");
  return { ...b, doc: pinNewPoints(b.doc, drawCircle(b.doc, b.sketch, corner.at, 2).doc, b.sketch, [corner]) };
}

for (const op of ["cut", "join"] as const) {
  test(`a circle pinned to a corner of a box an Extrude ${op} changed: the saved file opens as the same design, and rebuilds the same`, async () => {
    const b = await pinnedOnCorner(op);
    const back = reopened(b.doc);
    assert.deepEqual(back, b.doc);
    // The pin still holds after reopening: the circle's centre is the corner, (0, 0), in both builds.
    const cache = new BodyCache(kernel);
    const before = await rebuildTimeline(b.doc, cache, kernel);
    const after = await rebuildTimeline(back, cache, kernel);
    await cache.close();
    assert.equal(after.results[b.sketch].status, "built");
    assert.deepEqual(after.results[b.sketch], before.results[b.sketch]);
  });

  test(`the top face of a box an Extrude ${op} changed, projected into a sketch: the saved file opens as the same design`, async () => {
    const b = await boxWithOperation(op);
    const pick = projectPick(b.doc, b.sketch, b.scene, XY_PLANE, { face: b.scene.faceStart[0] });
    await b.cache.close();
    assert.equal(pick.note, null);
    // Face 0 is one of the box's: an edge along two of its own faces hangs on the box, one along the extrude's side on the extrude.
    assert.ok(pick.edges.length > 0);
    for (const e of pick.edges) assert.equal(e.feature, e.edge.includes(encodeURIComponent(`face:${b.extrude}/`)) ? b.extrude : "feature-1", e.edge);
    const doc = projectEdges(b.doc, b.sketch, pick.edges).doc;
    assert.deepEqual(reopened(doc), doc);
  });
}

test("a cutting extrude made a new body (Edit feature): the file still opens, its own corner's point held with a warning, the box's corner still followed", async () => {
  // Before #43 the file saved after this edit would not open: "has a Combine result's name but is on" the extrude.
  const b = await boxWithOperation("cut");
  const targets = sketchEdgeTargets(b.doc, b.sketch, b.scene, XY_PLANE);
  // The hole's corner at the box's bottom, (5, 5), where the box's bottom meets two of the square's sides: the extrude's.
  // The box's corner (0, 0): the box's.
  const [hole, box] = [5, 0].map((v) => targets.find((t) => t.kind === "endpoint" && t.at[0] === v && t.at[1] === v)!);
  assert.deepEqual([hole.feature, box.feature], [b.extrude, "feature-1"]);
  for (const [corner, pinned] of [[hole, []], [box, [[0, 0]]]] as const) {
    const doc = setExtrudeOperation(pinNewPoints(b.doc, drawCircle(b.doc, b.sketch, corner.at, 2).doc, b.sketch, [corner]), b.extrude, null);
    const back = reopened(doc);
    assert.deepEqual(back, doc);
    const r = (await rebuildTimeline(back, b.cache, kernel)).results[b.sketch];
    assert.ok(r.status === "built");
    assert.deepEqual(r.pinned?.map((p) => p.at), pinned);
    assert.equal(r.points?.cause, pinned.length === 0 ? "point-lost" : undefined);
  }
  await b.cache.close();
});
