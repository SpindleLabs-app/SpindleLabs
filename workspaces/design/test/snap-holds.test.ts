// Snaps that hold (snap-holds.ts), on the real kernel's solver and build. A 40 × 30 × 20 box with a sketch on its top (sketch
// x, y = world x, y; the box grows away from its corner at (0, 0)), what a click lands on found by the app's own snapping, then the
// box resized: worked by hand, at the limits' 0.9× and 1.1×, giving way to what a person sets, dragged, deleted, saved and
// opened, then 120 seeded rectangles and circles against a model that is only sums. The quiet line for a sketch nothing ties
// (wont-follow.ts) is here too. The whole app: packages/testing/journeys/parts-follow.journey.ts; the browser: apps/fission/e2e/parts-follow.mjs; bugs planted: snap-holds-planted.test.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { seeded } from "../../../packages/testing/src/index.ts";
import { nodeKernel } from "../../../packages/testing/src/node-kernel.ts";
import type { Plane, SketchXY } from "@fission/core";
import { addBodyDimension, bodyDimension } from "../src/body-dimension.ts";
import { constraintMarks } from "../src/constraint-tool.ts";
import { addConstraint, LEVEL_ROUNDING } from "../src/constraints.ts";
import { greyedBy, partDocument, readDesignDocument, type DesignDocument, type Sketch } from "../src/document.ts";
import type { EdgeTarget } from "../src/face-edges.ts";
import { drawnFrame, facePlane } from "../src/face-sketch.ts";
import { editFeature } from "../src/feature-edit.ts";
import { helperPoints, ownPoints } from "../src/helper-points.ts";
import { BodyCache, followedDoc, rebuildTimeline } from "../src/rebuild.ts";
import { addFaceSketch, addSketch, drawCircle, drawLine, drawPoint, pinNewPoints } from "../src/sketch.ts";
import { deleteCurves } from "../src/sketch-select.ts";
import { clickAt, curveCount, sketchDrawings, startTool, type SketchTool } from "../src/sketch-tool.ts";
import { snapOnSketch, type EdgeCurve, type Snap } from "../src/snap.ts";
import { addOverHolds, changeOverHolds, holdsOf, holdSnaps, pulledOff, withHolds, withoutHolds, type Hold } from "../src/snap-holds.ts";
import { keepTyped } from "../src/typed-sizes.ts";
import { extrudeSketch } from "../src/extrude.ts";
import { planDelete } from "../src/delete-ask.ts";
import { deleteBodiesQuestion } from "../src/many-bodies.ts";
import { reorderItem, suppressItem } from "../src/timeline-edits.ts";
import { looseShapes, wontFollow } from "../src/wont-follow.ts";

const kernel = nodeKernel();
const LINEAR = 1e-5;
const sketchOf = (doc: DesignDocument, id: string): Sketch => doc.sketches.find((s) => s.id === id)!;
const near = (got: readonly number[], want: readonly number[], what = "") => assert.ok(got.length === want.length && got.every((v, k) => Math.abs(v - want[k]) <= LINEAR), `${what}: ${got.join(", ")}, not ${want.join(", ")}`);
const target = (at: SketchXY, kind: EdgeTarget["kind"], name: string): EdgeTarget => ({ at, kind, name, feature: "feature-1" });
const CORNERS = [target([0, 0], "endpoint", "front+left&front+top&left+top"), target([40, 0], "endpoint", "front+right&front+top&right+top"), target([40, 30], "endpoint", "back+right&back+top&right+top"), target([0, 30], "endpoint", "back+left&back+top&left+top")];
const MIDDLES = [target([20, 0], "midpoint", "front+top"), target([40, 15], "midpoint", "right+top"), target([20, 30], "midpoint", "back+top"), target([0, 15], "midpoint", "left+top")];
const TARGETS = [...CORNERS, ...MIDDLES];
const EDGES: EdgeCurve[] = CORNERS.map((c, k) => ({ kind: "line", a: c.at, b: CORNERS[(k + 1) % 4].at }));
const BODY = { curves: EDGES, corners: CORNERS.map((c) => c.at), middles: MIDDLES.map((c) => c.at) };
const onTop = () => addFaceSketch(partDocument("box", 40, 30, 20), { plane: facePlane("feature-1", "top"), feature: "feature-1" }, drawnFrame([0, 0, 1], [20, 15, 20]));

/** `clicks` of the tool as workspace.ts makes them (a pixel 0.1 mm: snaps reach 1 mm), `typed` sizes with the last; `free` as with Ctrl held. */
async function draw(doc: DesignDocument, id: string, kind: "rectangle" | "circle" | "line", clicks: SketchXY[], typed: Record<string, number> = {}, free = false): Promise<DesignDocument> {
  let tool: SketchTool = startTool(kind, id);
  let asked: Hold[] = [];
  for (const at of clicks) {
    const snap = snapOnSketch(doc, tool, at, at, 0.1, TARGETS, BODY, !free);
    asked = withHolds(asked, sketchOf(doc, id), tool, snap.at, holdsOf(snap, snap.at, TARGETS, BODY));
    const done = clickAt(doc, tool, snap.at);
    if (done.drew) doc = await holdSnaps(kernel, doc, await keepTyped(kernel, doc, pinNewPoints(doc, done.doc, id, TARGETS), tool, typed), id, asked);
    else doc = done.doc;
    tool = done.tool;
  }
  return doc;
}
async function resized(doc: DesignDocument, sizes: { width?: number; depth?: number }) {
  const cache = new BodyCache(kernel);
  try {
    const next = editFeature(doc, "feature-1", { width: 40, depth: 30, height: 20, ...sizes });
    const built = await rebuildTimeline(next, cache, kernel);
    return { doc: followedDoc(next, built), warnings: Object.values(built.results).flatMap((r) => ("pointWarning" in r && r.pointWarning ? [r.pointWarning] : [])) };
  } finally {
    await cache.close();
  }
}
/** The drawn points' [least x, least y, greatest x, greatest y]. */
const reach = (doc: DesignDocument, id: string): number[] => {
  const ps = ownPoints(sketchOf(doc, id));
  return [Math.min(...ps.map((p) => p.x)), Math.min(...ps.map((p) => p.y)), Math.max(...ps.map((p) => p.x)), Math.max(...ps.map((p) => p.y))];
};
const holds = (doc: DesignDocument, id: string) => helperPoints(sketchOf(doc, id)).holders.size;

// ---- What follows ----

test("hand-worked: a pocket from the left edge to the right edge reaches both when the box is made 60 wide", async () => {
  const { doc, id } = onTop();
  // (0, 8) is on the edge x = 0, (40, 21) on x = 40: 60 wide, that edge is x = 60. Nothing says anything of y: 8 and 21 stay.
  const drawn = await draw(doc, id, "rectangle", [[0.3, 8], [39.6, 21]]);
  near(reach(drawn, id), [0, 8, 40, 21], "as drawn");
  assert.equal(holds(drawn, id), 2);
  near(reach((await resized(drawn, { width: 60 })).doc, id), [0, 8, 60, 21], "60 wide");
  near(reach((await resized(drawn, { width: 60, depth: 50 })).doc, id), [0, 8, 60, 21], "and 50 deep");
});

test("hand-worked: a circle in line with a corner keeps in line; one in line with two edges' middles stays in the middle of the face", async () => {
  const { doc, id } = onTop();
  // Outside the box, level with the corner (40, 30): (55, 30). 45 deep, that corner is at y = 45; x is free, 55.
  const beside = await draw(doc, id, "circle", [[55, 30.4], [58, 30.4]]);
  near([reach(beside, id)[0], reach(beside, id)[1]], [55, 30], "as drawn");
  near(reach((await resized(beside, { depth: 45 })).doc, id).slice(0, 2), [55, 45], "45 deep");
  // (20, 15) is in line with (20, 0) and with (40, 15), the middles. 70 × 50: their middles are 35 and 25.
  const middle = await draw(doc, id, "circle", [[20.2, 14.9], [23, 14.9]]);
  assert.equal(holds(middle, id), 2);
  near(reach((await resized(middle, { width: 70, depth: 50 })).doc, id).slice(0, 2), [35, 25], "the middle of 70 × 50");
});

test("a size typed is kept with the hold: a leg 8 wide on the right edge is still 8 wide on it", async () => {
  const { doc, id } = onTop();
  // From (32, 10) 8 across to x = 40, on the edge, and 8 up (18 is clear of the edge's middle at 15). 60 wide: from 52 to 60.
  const leg = await draw(doc, id, "rectangle", [[32, 10], [40, 18]], { width: 8, height: 8 });
  assert.deepEqual(sketchOf(leg, id).constraints.flatMap((c) => (c.kind === "distance" ? [c.value] : [])), [8, 8]);
  near(reach((await resized(leg, { width: 60 })).doc, id), [52, 10, 60, 18], "60 wide");
});

test("hand-worked: a whole round edge seen from the side is held to by its centre", () => {
  // A disc of radius 5 about (10, 7), seen edge on: the line from (5, 7) to (15, 7), its middle the disc's centre.
  const centre = target([10, 7], "centre", "side+end");
  const snap: Snap = { kind: "on", at: [12, 7], edge: { kind: "line", a: [5, 7], b: [15, 7] } };
  assert.deepEqual(holdsOf(snap, [12, 7], [centre], BODY), [{ at: [12, 7], kind: "horizontal", to: centre }]);
});

// ---- What is not held ----

test("not held: Ctrl held, a slanted edge, a round one, the axes, and the sketch's own points", async () => {
  const { doc, id } = onTop();
  assert.equal(holds(await draw(doc, id, "rectangle", [[0, 8], [40, 21]], {}, true), id), 0, "Ctrl");
  const on = (edge: EdgeCurve): Hold[] => holdsOf({ kind: "on", at: [5, 5], edge }, [5, 5], [target([5, 5], "midpoint", "m"), target([0, 0], "centre", "c")], BODY);
  assert.deepEqual(on({ kind: "line", a: [0, 0], b: [10, 10] }), []);
  assert.deepEqual(on({ kind: "circle", centre: [0, 0], radius: Math.hypot(5, 5) }), []);
  // A line from (50, 50) to (62, 44); then a circle level with its end at 44, where no body has anything.
  const line = await draw(doc, id, "line", [[50, 50], [62, 44]]);
  assert.equal(holds(await draw(line, id, "circle", [[70, 44.2], [73, 44.2]]), id), 0, "its own point");
  // With no body point on them, the axes: (70, 0.2) on XY snaps to y = 0.
  const xy = addSketch(doc, "XY");
  const snap = snapOnSketch(xy.doc, startTool("circle", xy.id), [70, 0.2], [70, 0.2], 0.1);
  assert.equal(snap.kind, "aligned");
  assert.deepEqual(holdsOf(snap, snap.at, [target([20, 0], "midpoint", "m")], { corners: [], middles: [[20, 0]] }), []);
});

test("hand-worked: a line-up on the sketch's own axis is the axis's, not a body's; a click on an edge that lies along it is still the edge's", async () => {
  const { doc } = onTop();
  // On XY the box's front edge is the x axis. A square from (50, 0) to (60, 10): (50, 0) is level with the corner (40, 0), and on the
  // axis. At y = 30, off it, the corner (40, 30) has it.
  const xy = addSketch(doc, "XY");
  assert.equal(holds(await draw(xy.doc, xy.id, "rectangle", [[50, 0], [60, 10]]), xy.id), 0);
  assert.equal(holds(await draw(xy.doc, xy.id, "rectangle", [[50, 30], [60, 41]]), xy.id), 1);
  // On the edge itself, 8 along it.
  assert.equal(holds(await draw(xy.doc, xy.id, "rectangle", [[8, 0], [13, 10]]), xy.id), 1);
});

test("hand-worked: a body suppressed greys a sketch snapped to its corner, and leaves one only in line with it, and what is built from it, as they were", async () => {
  const { doc } = onTop();
  const xy = addSketch(doc, "XY");
  const cache = new BodyCache(kernel);
  try {
    // From (50, 30), in line with the corner (40, 30), to (60, 41), 10 up: 10 × 11 × 10 = 1100. From the corner itself it goes with
    // the box, with a circle beside it that is only in line with the corner or without.
    for (const [from, volume, held] of [[[50, 30], 1100, 1], [[40, 30], null, 0], [[40, 30], null, 1]] as const) {
      const square = await draw(xy.doc, xy.id, "rectangle", [[...from], [60, 41]]);
      const drawn = extrudeSketch(volume === null && held === 1 ? await draw(square, xy.id, "circle", [[80, 30], [83, 30]]) : square, xy.id, 10);
      assert.equal(holds(drawn.doc, xy.id), held);
      const off = suppressItem(drawn.doc, "feature-1", true);
      const by = (id: string) => greyedBy(off, off.timeline.features.find((f) => f.id === id)!);
      assert.deepEqual([by(xy.id), by(drawn.id)], volume === null ? ["feature-1", "feature-1"] : [null, null], `${from}`);
      const built = await rebuildTimeline(off, cache, kernel);
      const bodies = Object.values(built.bodies);
      assert.equal(bodies.length, volume === null ? 0 : 1);
      if (volume !== null) assert.ok(Math.abs((await cache.view(bodies[0].handle)).volume - volume) < 1e-6);
      // On again, it still follows: 35 deep, the corner and the square's side are at 35.
      if (volume !== null) near([reach((await resized(suppressItem(off, "feature-1", false), { depth: 35 })).doc, xy.id)[1]], [35], "in line again");
    }
  } finally {
    await cache.close();
  }
});

test("a body goes past, or is deleted under, a sketch only in line with it: the line-up is let go, with no question; one snapped to its corner refuses and asks", async () => {
  const { doc } = onTop();
  const xy = addSketch({ ...doc, sketches: [], timeline: { ...doc.timeline, features: doc.timeline.features.slice(0, 1) } }, "XY");
  const inLine = await draw(xy.doc, xy.id, "rectangle", [[50, 30], [60, 41]]);
  const snapped = await draw(xy.doc, xy.id, "rectangle", [[40, 30], [60, 41]]);
  const both = await draw(snapped, xy.id, "circle", [[80, 30], [83, 30]]);
  assert.deepEqual([inLine, snapped, both].map((d) => holds(d, xy.id)), [1, 0, 1]);
  for (const [id, to] of [["feature-1", 1], [xy.id, 0]] as const) {
    const moved = reorderItem(inLine, id, to);
    assert.ok("doc" in moved, "refused" in moved ? moved.message : "");
    assert.deepEqual(moved.doc.timeline.features.map((f) => f.id), [xy.id, "feature-1"]);
    assert.deepEqual([holds(moved.doc, xy.id), sketchOf(moved.doc, xy.id).points.length, moved.doc.timeline.features[0].dependsOn], [0, 4, []]);
    assert.deepEqual(readDesignDocument(JSON.parse(JSON.stringify(moved.doc))), moved.doc, "it opens again");
    for (const d of [snapped, both]) assert.ok("refused" in reorderItem(d, id, to), "a corner snapped to is not let go");
  }
  // Put back where it is, nothing is let go.
  assert.deepEqual(reorderItem(inLine, xy.id, 1), { doc: inLine });
  const plan = await planDelete(kernel, inLine, "feature-1");
  assert.equal(plan.ask, null);
  assert.deepEqual([holds(plan.next, xy.id), sketchOf(plan.next, xy.id).points.length, sketchOf(plan.next, xy.id).pins], [0, 4, undefined]);
  assert.match((await planDelete(kernel, both, "feature-1")).ask!.words, /snapped points/);
  assert.equal(deleteBodiesQuestion(inLine, 2, ["feature-1"]).words, "Box 1 goes. Undo brings them all back.");
  assert.match(deleteBodiesQuestion(both, 2, ["feature-1"]).words, /Sketch 1 is built from or uses them/);
});

test("boundary: an edge 0.9 × LEVEL_ROUNDING off level is held to, one 1.1 × off is not", () => {
  for (const [times, n] of [[0.9, 1], [1.1, 0]] as const) {
    const b: SketchXY = [40, times * LEVEL_ROUNDING];
    const got = holdsOf({ kind: "on", at: [9, 0], edge: { kind: "line", a: [0, 0], b } }, [9, 0], [target([20, b[1] / 2], "midpoint", "m")], BODY);
    assert.equal(got.length, n, `${times} ×`);
  }
});

test("a shape started over forgets what the last one's clicks asked for, and the same place clicked again takes the new click's", () => {
  const { doc, id } = onTop();
  const hold: Hold = { at: [0, 8], kind: "vertical", to: MIDDLES[3] };
  const fresh = startTool("rectangle", id);
  assert.deepEqual(withHolds([hold], sketchOf(doc, id), fresh, [5, 5], []), []);
  const begun = clickAt(doc, fresh, [0, 8]).tool;
  assert.deepEqual(withHolds([hold], sketchOf(doc, id), begun, [20, 20], []), [hold]);
  assert.deepEqual(withHolds([hold], sketchOf(doc, id), begun, [0, 8], []), []);
});

test("a side both ends of which follow already takes no hold over it", async () => {
  const { doc, id } = onTop();
  // From the corner (0, 0), pinned, to (40, 12) on the right edge: (40, 0) is a corner, pinned, and holds the side at x = 40.
  const drawn = await draw(doc, id, "rectangle", [[0, 0], [40, 12]]);
  assert.equal(sketchOf(drawn, id).pins!.length, 2);
  assert.equal(holds(drawn, id), 0);
  near(reach((await resized(drawn, { width: 60 })).doc, id), [0, 0, 60, 12], "60 wide");
});

// ---- Giving way ----

test("a dimension a hold stands against takes its place; the other hold stays", async () => {
  const { doc, id } = onTop();
  // In the middle, (20, 15); then "20 from the right edge": as drawn, but now it is the 20 that holds. 60 wide: 60 - 20 = 40, not 30.
  const drawn = await draw(doc, id, "circle", [[20, 15], [23, 15]]);
  const circle = sketchOf(drawn, id).curves[0];
  assert.ok(circle.kind === "circle");
  const d = bodyDimension(sketchOf(drawn, id), { point: circle.centre }, { on: "edge", target: MIDDLES[1], line: [[40, 0], [40, 30]], at: [40, 10] });
  assert.ok("kind" in d);
  const got = await addBodyDimension(kernel, drawn, id, { ...d, across: 20 });
  assert.ok("doc" in got && got.gave === true, "refused" in got ? got.refused : "said");
  assert.equal(holds(got.doc, id), 1);
  near(reach((await resized(got.doc, { width: 60, depth: 50 })).doc, id).slice(0, 2), [40, 25], "20 from the edge, still in the middle the other way");
});

test("a width typed over, Fix and a line's own constraint win over a hold; a fight the holds have no part in is refused as before", async () => {
  const { doc, id } = onTop();
  const wide = await draw(doc, id, "rectangle", [[0, 8], [40, 21]]);
  const side = sketchOf(wide, id).curves[0];
  assert.ok(side.kind === "line");
  const sized = await addOverHolds(kernel, wide, id, { kind: "distance", a: side.start, b: side.end, value: 25 });
  assert.ok("doc" in sized && sized.gave, "25 wide");
  assert.equal(holds(sized.doc, id), 1);
  const [x0, , x1] = reach(sized.doc, id);
  near([x1 - x0], [25], "its width");
  // Changed later with nothing in the way, no hold goes.
  const c = sketchOf(sized.doc, id).constraints.find((q) => q.kind === "distance")!;
  const again = await changeOverHolds(kernel, sized.doc, id, c.id, 28);
  assert.ok("doc" in again && again.gave === undefined);
  assert.equal(holds(again.doc, id), 1);
  // Fix on the held corner: fixed, and no hold left to pull at it.
  const corner = [...helperPoints(sketchOf(wide, id)).holders.values()][0];
  const fixed = await addOverHolds(kernel, wide, id, { kind: "fix", point: corner });
  assert.ok("doc" in fixed && fixed.gave);
  assert.ok(![...helperPoints(sketchOf(fixed.doc, id)).holders.values()].includes(corner));
  // Horizontal on a side that is level already: refused, and every hold kept.
  const text = JSON.stringify(wide);
  const plain = await addConstraint(kernel, wide, id, { kind: "horizontal", a: side.start, b: side.end });
  assert.deepEqual(await addOverHolds(kernel, wide, id, { kind: "horizontal", a: side.start, b: side.end }), plain);
  assert.ok("refused" in plain);
  assert.equal(JSON.stringify(wide), text);
});

test("boundary: pulled 0.9 × the reach off its edge a point stays on it, 1.1 × comes away; along the edge it never does", async () => {
  const { doc, id } = onTop();
  const drawn = await draw(doc, id, "circle", [[40, 9], [43, 9]]);
  const [point] = helperPoints(sketchOf(drawn, id)).holders.values();
  assert.equal(pulledOff(drawn, id, point, [40 - 0.9 * 2, 25], 2), drawn);
  assert.equal(holds(pulledOff(drawn, id, point, [40 - 1.1 * 2, 9], 2), id), 0);
  assert.equal(pulledOff(drawn, id, point, [40, 200], 2), drawn);
  assert.equal(holds(withoutHolds(drawn, id, [point]), id), 0);
});

// ---- Its own points ----

test("a hold's point is not drawn or counted, its mark is at the point held, and deleting the mark or the shape leaves nothing behind", async () => {
  const { doc, id } = onTop();
  const drawn = await draw(doc, id, "circle", [[40, 9], [43, 9]]);
  const s = sketchOf(drawn, id);
  assert.equal(s.points.length, 2);
  assert.deepEqual(ownPoints(s).map((p) => [p.x, p.y]), [[40, 9]]);
  assert.equal(curveCount(s), "1 circle");
  const [mark] = helperPoints(s).holders.keys();
  // Vertical's mark: a bar 1 to the right of the point, 1 long (a mark 1 mm across), not half way to the edge's middle at (40, 15).
  assert.deepEqual(constraintMarks(s, 1).get(mark), [[[41, 8.5], [41, 9.5]]]);
  const freed = deleteCurves(drawn, id, [mark]);
  assert.deepEqual([sketchOf(freed, id).points.length, sketchOf(freed, id).constraints, sketchOf(freed, id).pins ?? []], [1, [], []]);
  near(reach((await resized(freed, { width: 60 })).doc, id).slice(0, 2), [40, 9], "let go");
  assert.equal(sketchOf(deleteCurves(drawn, id, [s.curves[0].id]), id).points.length, 0);
  assert.deepEqual(readDesignDocument(JSON.parse(JSON.stringify(drawn))), drawn);
});

test("regression: a circle's centre clicked on the corner a hold is measured from is drawn while it waits for the rim", async () => {
  const { doc, id } = onTop();
  // Level with the corner (40, 30), so the hold's own point is at the corner; then a centre clicked on that corner.
  const held = await draw(doc, id, "circle", [[55, 30], [58, 30]]);
  assert.ok(sketchOf(held, id).points.some((p) => p.x === 40 && p.y === 30));
  const { tool } = clickAt(held, startTool("circle", id), [40, 30]);
  const plane = { origin: [0, 0, 20], xAxis: [1, 0, 0], normal: [0, 0, 1] } as Plane;
  const shown = sketchDrawings(held, { tool, grid: 10, pointer: null }, new Map([[id, plane]])).flatMap((d) => (d.editing ? [d.editing.points] : []));
  assert.deepEqual(shown, [[[55, 30], [40, 30]]]);
});

test("a person's own point on a corner with a Horizontal made by hand stays in sight, and stays when that is deleted", async () => {
  const { doc, id } = onTop();
  const circle = drawCircle(doc, id, [15, 12], 2).doc;
  const drawn = drawPoint(circle, id, [40, 30]);
  const pinned = pinNewPoints(circle, drawn.doc, id, TARGETS);
  const tied = await addConstraint(kernel, pinned, id, { kind: "horizontal", a: drawn.id, b: sketchOf(pinned, id).points[0].id });
  assert.ok("doc" in tied);
  assert.equal(ownPoints(sketchOf(tied.doc, id)).length, 2);
  assert.ok(sketchOf(deleteCurves(tied.doc, id, [tied.id]), id).points.some((p) => p.id === drawn.id));
});

test("seeded: 120 shapes between random edges, lines and open places, the box resized twice: where the edge or corner went, else where drawn", async () => {
  const rand = seeded(88_005n);
  const mm = (lo: number, hi: number) => lo + Math.round(rand.next() * (hi - lo) * 1000) / 1000;
  let followed = 0;
  for (let k = 0; k < 120; k++) {
    const { doc, id } = onTop();
    // Each way on its own: 0 or the full size (an edge, or a corner's line), the half (a middle's), or, more often than not, an open place over 1.5 from all.
    const place = (size: number, not?: number): { at: number; now(s: number): number } => {
      for (;;) {
        const n = Math.min(3, Math.floor(rand.next() * 7));
        const at = n === 0 ? 0 : n === 1 ? size : n === 2 ? size / 2 : mm(-25, size + 25);
        if (at === not || (n === 3 && [0, size, size / 2].some((v) => Math.abs(v - at) < 1.5)) || (not !== undefined && Math.abs(at - not) < 3)) continue;
        return { at, now: (s) => (n === 0 ? 0 : n === 1 ? s : n === 2 ? s / 2 : at) };
      }
    };
    const [x0, y0] = [place(40), place(30)];
    const [x1, y1] = [place(40, x0.at), place(30, y0.at)];
    const round = rand.next() < 0.3;
    let now = await draw(doc, id, round ? "circle" : "rectangle", round ? [[x0.at, y0.at], [x0.at + 2.2, y0.at + 2.3]] : [[x0.at, y0.at], [x1.at, y1.at]]);
    followed += holds(now, id);
    for (let e = 0; e < 2; e++) {
      const [w, d] = [mm(30, 120), mm(30, 120)];
      const [ax, ay, bx, by] = round ? [x0.now(w), y0.now(d), x0.now(w), y0.now(d)] : [x0.now(w), y0.now(d), x1.now(w), y1.now(d)];
      const got = await resized(now, { width: w, depth: d });
      // Two sides that would meet or cross can't both be where they belong: the app holds the sketch and says so. Not this test's.
      if (!round && ((ax - bx) * (x0.at - x1.at) <= 0 || (ay - by) * (y0.at - y1.at) <= 0)) break;
      now = got.doc;
      assert.deepEqual(got.warnings, [], `shape ${k}`);
      near(reach(now, id), [Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by)], `shape ${k} (${round ? "circle" : "rectangle"} ${x0.at}, ${y0.at} to ${x1.at}, ${y1.at}), the box ${w} by ${d}`);
    }
  }
  assert.ok(followed > 60, `${followed} holds made`);
});

// ---- The quiet line ----

test("hand-worked: the line is said for a shape nothing ties, for part of a sketch, and not for one tied, on the origin or before any body", async () => {
  const { doc, id } = onTop();
  assert.equal(wontFollow(doc, id), null, "nothing drawn");
  const loose = drawCircle(doc, id, [12, 9], 2).doc;
  const label = loose.timeline.features.find((f) => f.id === id)!.provenance.self.label;
  assert.equal(wontFollow(loose, id), `${label} won't move if Body 1 changes size. To make it follow, snap to Body 1's edges or add a Dimension from them.`);
  const held = await draw(doc, id, "circle", [[40, 9], [43, 9]]);
  assert.equal(wontFollow(held, id), null);
  assert.match(wontFollow(drawCircle(held, id, [12, 9], 2).doc, id)!, /^Part of /);
  const line = drawLine(doc, id, [10, 10], [20, 10]).doc;
  const only = { ...line, sketches: line.sketches.map((s) => ({ ...s, curves: s.curves.map((c) => ({ ...c, construction: true as const })) })) } as DesignDocument;
  assert.equal(looseShapes(sketchOf(only, id)), "none", "construction lines alone");
  // On the origin by one end, its middle at (5, 0); 1 off it, not.
  assert.equal(looseShapes(sketchOf(drawLine(doc, id, [0, 0], [10, 0]).doc, id)), "none");
  assert.equal(looseShapes(sketchOf(drawLine(doc, id, [1, 0], [10, 0]).doc, id)), "all");
  // Round the origin: a circle on it, and a rectangle from (-5, -3) to (5, 3).
  assert.equal(looseShapes(sketchOf(drawCircle(doc, id, [0, 0], 2).doc, id)), "none");
  assert.equal(looseShapes(sketchOf(await draw(doc, id, "rectangle", [[-5, -3], [5, 3]], {}, true), id)), "none");
  // Fixed by hand: meant to stay.
  const fixed = await addConstraint(kernel, loose, id, { kind: "fix", point: sketchOf(loose, id).points[0].id });
  assert.ok("doc" in fixed);
  assert.equal(looseShapes(sketchOf(fixed.doc, id)), "none");
  // On an origin plane after a body, the same; a sketch with no body before it, nothing.
  const xy = addSketch(doc, "XY");
  assert.match(wontFollow(drawCircle(xy.doc, xy.id, [12, 9], 2).doc, xy.id)!, /won't move if Body 1/);
  const none: DesignDocument = { ...doc, sketches: [], timeline: { ...doc.timeline, features: [] } };
  const first = addSketch(none, "XY");
  assert.equal(wontFollow(drawCircle(first.doc, first.id, [12, 9], 2).doc, first.id), null);
});
