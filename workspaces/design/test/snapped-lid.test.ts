// A lid drawn on a hollow box's corners follows the box when the box is made
// longer, with nothing said about it: what someone gets today by snapping the
// lid's rectangle to the rim. Written before Extrude learns to choose for
// itself, so that work can't quietly loosen the lid. On the real kernel;
// every size and volume by hand.

import { test } from "node:test";
import assert from "node:assert/strict";
import { nodeKernel } from "../../../packages/testing/src/node-kernel.ts";
import { type DesignDocument, readDesignDocument } from "../src/document.ts";
import { extrudeSketch } from "../src/extrude.ts";
import { sketchEdgeTargets } from "../src/face-edges.ts";
import { drawnFrame, facePlane } from "../src/face-sketch.ts";
import { BodyCache, followedDoc, rebuildTimeline } from "../src/rebuild.ts";
import { joinBodies, shownBodies } from "../src/scene.ts";
import { insertShell } from "../src/shell.ts";
import { addFaceSketch, addSketch, drawRectangle, movePoint, pinNewPoints } from "../src/sketch.ts";
import { freshDesign } from "../src/start-fresh.ts";

const kernel = nodeKernel();

/** Each body of `doc`: its volume and its box, by body id. */
async function bodiesOf(doc: DesignDocument) {
  const cache = new BodyCache(kernel);
  try {
    const build = await rebuildTimeline(doc, cache, kernel);
    for (const [id, r] of Object.entries(build.results)) {
      assert.equal(r.status, "built", `${id}: ${JSON.stringify(r)}`);
      for (const word of ["warning", "source", "points", "plane"]) assert.ok(!(word in r) || (r as Record<string, unknown>)[word] === undefined, `${id} has a ${word}: ${JSON.stringify(r)}`);
    }
    const bodies = Object.fromEntries(await Promise.all(Object.entries(build.bodies).map(async ([id, b]) => {
      const v = await cache.view(b.handle);
      return [id, { volume: v.volume, bounds: v.bounds }] as const;
    })));
    return { bodies, followed: followedDoc(doc, build) };
  } finally {
    await cache.close();
  }
}
const near = (got: number, want: number, what: string) => assert.ok(Math.abs(got - want) <= 1e-9 * Math.max(1, Math.abs(want)), `${what}: ${got}, want ${want}`);
function isBox(b: { volume: number; bounds: readonly (readonly number[])[] }, volume: number, low: number[], high: number[], what: string) {
  near(b.volume, volume, `${what}'s volume`);
  low.forEach((x, i) => near(b.bounds[0][i], x, `${what}'s low corner`));
  high.forEach((x, i) => near(b.bounds[1][i], x, `${what}'s high corner`));
}

/** A 60 × 40 × 30 box shelled 2 mm open at the top, and a 2 mm lid whose rectangle is snapped to the rim's outer corners. */
async function boxWithLid() {
  const s = addSketch(freshDesign());
  const box = extrudeSketch(drawRectangle(s.doc, s.id, [0, 0], [60, 40]).doc, s.id, 30);
  const shell = insertShell(box.doc, `body:${box.id}`, [`face:${box.id}/end`], 2);
  // The rim is the Shell's face once hollow, still named after the box's top or its own; found on the built body.
  const cache = new BodyCache(kernel);
  const build = await rebuildTimeline(shell.doc, cache, kernel);
  const scene = joinBodies(await shownBodies(shell.doc, build, cache), build);
  const top = build.bodies[`body:${box.id}`].named!.faces.findIndex((f) => f.names.some((n) => n.endsWith("/end")));
  assert.ok(top >= 0, JSON.stringify(build.bodies[`body:${box.id}`].named!.faces.map((f) => f.names)));
  const lid = addFaceSketch(shell.doc, { plane: facePlane(box.id, "end"), feature: box.id }, drawnFrame([0, 0, 1], [30, 20, 30]));
  const plane = lid.doc.sketches.find((x) => x.id === lid.id)!.face!.frame;
  const targets = sketchEdgeTargets(lid.doc, lid.id, scene, plane);
  // The rim's outer corners in the sketch: the frame's origin and x axis place them.
  const y = [plane.normal[1] * plane.xAxis[2] - plane.normal[2] * plane.xAxis[1], plane.normal[2] * plane.xAxis[0] - plane.normal[0] * plane.xAxis[2], plane.normal[0] * plane.xAxis[1] - plane.normal[1] * plane.xAxis[0]];
  const at = (p: number[]): [number, number] => {
    const d = p.map((v, i) => v - plane.origin[i]);
    return [d[0] * plane.xAxis[0] + d[1] * plane.xAxis[1] + d[2] * plane.xAxis[2], d[0] * y[0] + d[1] * y[1] + d[2] * y[2]];
  };
  const corners = [[0, 0, 30], [60, 0, 30], [60, 40, 30], [0, 40, 30]].map(at).map((p) => targets.find((t) => t.kind === "endpoint" && Math.hypot(t.at[0] - p[0], t.at[1] - p[1]) < 1e-9));
  assert.ok(corners.every((c) => c !== undefined), "the rim's corners are there to snap to");
  const drawn = drawRectangle(lid.doc, lid.id, corners[0]!.at, corners[2]!.at).doc;
  const pinned = pinNewPoints(lid.doc, drawn, lid.id, targets);
  await cache.close();
  return { sketch: s.id, box: box.id, ...extrudeSketch(pinned, lid.id, 2) };
}

test("a lid snapped to a hollow box's rim is as long as the box when the box goes from 60 to 70 mm", async () => {
  const d = await boxWithLid();
  const before = await bodiesOf(d.doc);
  // 60 · 40 · 30 − 56 · 36 · 28 = 72,000 − 56,448 = 15,552; the lid 60 · 40 · 2 = 4,800.
  isBox(before.bodies[`body:${d.box}`], 15_552, [0, 0, 0], [60, 40, 30], "the box");
  isBox(before.bodies[`body:${d.id}`], 4_800, [0, 0, 30], [60, 40, 32], "the lid");

  let longer = before.followed;
  for (const p of longer.sketches.find((x) => x.id === d.sketch)!.points.filter((q) => q.x === 60)) longer = movePoint(longer, d.sketch, p.id, 70, p.y);
  const after = await bodiesOf(longer);
  // 70 · 40 · 30 − 66 · 36 · 28 = 84,000 − 66,528 = 17,472; the lid 70 · 40 · 2 = 5,600.
  isBox(after.bodies[`body:${d.box}`], 17_472, [0, 0, 0], [70, 40, 30], "the longer box");
  isBox(after.bodies[`body:${d.id}`], 5_600, [0, 0, 30], [70, 40, 32], "the lid on it");
  // Two bodies still, never welded; the file opens again as it was.
  assert.equal(Object.keys(after.bodies).length, 2);
  assert.deepEqual(readDesignDocument(JSON.parse(JSON.stringify(after.followed))), after.followed);
});

test("the check can fail: a lid drawn loose, not snapped, stays 60 mm long", async () => {
  const d = await boxWithLid();
  const loose = { ...d.doc, sketches: d.doc.sketches.map(({ pins: _, ...s }) => s) } as DesignDocument;
  let longer = loose;
  for (const p of loose.sketches.find((x) => x.id === d.sketch)!.points.filter((q) => q.x === 60)) longer = movePoint(longer, d.sketch, p.id, 70, p.y);
  const after = await bodiesOf(longer);
  near(after.bodies[`body:${d.id}`].volume, 4_800, "the loose lid's volume");
});
