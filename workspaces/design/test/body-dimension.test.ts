// Dimensions from a body (body-dimension.ts, helper-points.ts): the Dimension tool measuring a sketch from a body's edge or
// corner, on the real kernel's solver and build. A 40 × 30 × 20 box with a sketch on its top (sketch x, y = world x, y; the
// box grows away from its corner at (0, 0)): worked by hand, refused in words, at the limits' 0.9× and 1.1×, deleted, saved
// and opened, then 60 seeded parts against a model that is only sums: where the edge or corner went, plus the size typed.
// The browser half: apps/fission/e2e/parts-follow.mjs; the whole app: packages/testing/journeys/parts-follow.journey.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { seeded } from "../../../packages/testing/src/index.ts";
import { nodeKernel } from "../../../packages/testing/src/node-kernel.ts";
import type { SketchXY } from "@fission/core";
import { addBodyDimension, bodyDimension, bodyDimensionSpans, bodyPickAt, NOT_PARALLEL, ON_IT, OWN_FOLLOWS, SLANTED_EDGE, SLANTED_LINE, type BodyDimension, type BodyPick } from "../src/body-dimension.ts";
import { clickConstraint, constraintMarks, constraintPickAt, startConstraintTool, type ConstraintPick } from "../src/constraint-tool.ts";
import { addConstraint, changeDimension, LEVEL_ROUNDING, levelKind } from "../src/constraints.ts";
import { DIMENSION_LIMITS, partDocument, readDesignDocument, type DesignDocument, type Sketch } from "../src/document.ts";
import type { EdgeTarget } from "../src/face-edges.ts";
import { drawnFrame, facePlane } from "../src/face-sketch.ts";
import { editFeature } from "../src/feature-edit.ts";
import { helperPoints, ownPoints } from "../src/helper-points.ts";
import { BodyCache, followedDoc, rebuildTimeline } from "../src/rebuild.ts";
import { addFaceSketch, drawCircle, drawLine, drawPoint, pinNewPoints, pointAt, pointNear } from "../src/sketch.ts";
import { deleteCurves, lonePointNear } from "../src/sketch-select.ts";
import { curveCount, sketchDrawings, startTool } from "../src/sketch-tool.ts";
import { snapTargets, type EdgeCurve } from "../src/snap.ts";

const kernel = nodeKernel();
const LINEAR = 1e-5;
const sketchOf = (doc: DesignDocument, id: string): Sketch => doc.sketches.find((s) => s.id === id)!;
const at = (doc: DesignDocument, id: string, p: string): [number, number] => {
  const q = sketchOf(doc, id).points.find((x) => x.id === p)!;
  return [q.x, q.y];
};
const near = (got: readonly number[], want: readonly number[], what = "") => assert.ok(got.length === want.length && got.every((v, k) => Math.abs(v - want[k]) <= LINEAR), `${what}: ${got.join(", ")}, not ${want.join(", ")}`);

const target = (where: SketchXY, kind: EdgeTarget["kind"], name: string): EdgeTarget => ({ at: where, kind, name, feature: "feature-1" });
/** The top's four corners and the middles of its four edges, on a box `w` by `d`. */
const top = (w: number, d: number) => ({
  corners: [target([0, 0], "endpoint", "front+left&front+top&left+top"), target([w, 0], "endpoint", "front+right&front+top&right+top"), target([w, d], "endpoint", "back+right&back+top&right+top"), target([0, d], "endpoint", "back+left&back+top&left+top")],
  middles: [target([w / 2, 0], "midpoint", "front+top"), target([w, d / 2], "midpoint", "right+top"), target([w / 2, d], "midpoint", "back+top"), target([0, d / 2], "midpoint", "left+top")],
});
const TOP = top(40, 30);
const EDGES: EdgeCurve[] = TOP.corners.map((c, k) => ({ kind: "line", a: c.at, b: TOP.corners[(k + 1) % 4].at }) as EdgeCurve);
/** The body under the pointer, as the app asks. */
const body = (p: SketchXY): BodyPick => {
  const got = bodyPickAt([...TOP.corners, ...TOP.middles], EDGES, p, 1);
  assert.ok(got, `a body's edge or corner at ${p.join(", ")}`);
  return got;
};
const onTop = () => addFaceSketch(partDocument("box", 40, 30, 20), { plane: facePlane("feature-1", "top"), feature: "feature-1" }, drawnFrame([0, 0, 1], [20, 15, 20]));
/** A circle of radius 3 about `c` on the box's top: its centre's id with it. */
function hole(c: SketchXY) {
  const { doc, id } = onTop();
  const made = drawCircle(doc, id, c, 3);
  const circle = sketchOf(made.doc, id).curves.find((q) => q.kind === "circle")!;
  assert.ok(circle.kind === "circle");
  return { doc: made.doc, id, circle: circle.id, centre: circle.centre };
}
const made = (sketch: Sketch, own: { point: string } | { line: string }, from: BodyPick, sizes: Partial<Pick<BodyDimension, "across" | "up">> = {}): BodyDimension => {
  const d = bodyDimension(sketch, own, from);
  assert.ok("kind" in d, "refused" in d ? d.refused : "");
  return { ...d, ...sizes };
};
async function add(doc: DesignDocument, id: string, d: BodyDimension): Promise<DesignDocument> {
  const got = await addBodyDimension(kernel, doc, id, d);
  assert.ok("doc" in got, "refused" in got ? got.refused : "");
  return got.doc;
}
/** The document after the box is made `size`, everything followed. */
async function resized(doc: DesignDocument, size: { width?: number; depth?: number }) {
  const next = editFeature(doc, "feature-1", size);
  const cache = new BodyCache(kernel);
  try {
    const build = await rebuildTimeline(next, cache, kernel);
    return { doc: followedDoc(next, build), build };
  } finally {
    await cache.close();
  }
}

test("hand-worked: a hole 10 from the right edge stays 10 from it when the box is made 60 wide, and is not held up or down", async () => {
  const { doc, id, centre } = hole([32, 12]);
  const pick = body([40.3, 7]);
  assert.equal(pick.on, "edge");
  const waiting = made(sketchOf(doc, id), { point: centre }, pick);
  // As drawn: 40 - 32 = 8 across, and nothing up, since the edge is upright.
  assert.equal(waiting.across, 8);
  assert.equal(waiting.up, undefined);
  assert.deepEqual(bodyDimensionSpans(sketchOf(doc, id), waiting), [[[40, 12], [32, 12]]]);
  const sized = await add(doc, id, { ...waiting, across: 10 });
  near(at(sized, id, centre), [30, 12], "10 typed: 40 - 10 = 30");
  // The right edge goes to x = 60: 60 - 10 = 50. The height was never asked for: 12 still.
  const wide = await resized(sized, { width: 60 });
  near(at(wide.doc, id, centre), [50, 12], "the box 60 wide");
  // Deeper, the edge's middle slides along it; a distance square to the edge is the same.
  near(at((await resized(sized, { depth: 50 })).doc, id, centre), [30, 12], "the box 50 deep");
  const r = wide.build.results[id];
  assert.ok(r.status === "built" && r.constraints === undefined, "no warning");
});

test("hand-worked: a hole 7 across and 5 up from the back right corner keeps both when the box is made 60 by 45", async () => {
  const { doc, id, centre } = hole([30, 20]);
  const pick = body([39.8, 30.1]);
  assert.equal(pick.on, "point");
  const waiting = made(sketchOf(doc, id), { point: centre }, pick);
  assert.deepEqual([waiting.across, waiting.up], [10, 10]); // 40 - 30, 30 - 20
  const sized = await add(doc, id, { ...waiting, across: 7, up: 5 });
  near(at(sized, id, centre), [33, 25], "40 - 7, 30 - 5");
  near(at((await resized(sized, { width: 60, depth: 45 })).doc, id, centre), [53, 40], "60 - 7, 45 - 5");
  // Its sizes are ordinary dimensions, so one is changed as any is: 5 made 9 is 30 - 9 = 21.
  const up = sketchOf(sized, id).constraints.find((c) => c.kind === "distance" && c.value === 5)!;
  const changed = await changeDimension(kernel, sized, id, up.id, 9);
  assert.ok("doc" in changed);
  near(at(changed.doc, id, centre), [33, 21], "up changed to 9");
});

test("hand-worked: a hole level with the corner takes one distance and stays level", async () => {
  const { doc, id, centre } = hole([28, 30]);
  const waiting = made(sketchOf(doc, id), { point: centre }, body([40, 30]));
  assert.deepEqual([waiting.across, waiting.up], [12, undefined]);
  const sized = await add(doc, id, waiting);
  near(at((await resized(sized, { width: 60, depth: 45 })).doc, id, centre), [48, 45], "60 - 12, and level with the corner at 45");
});

test("hand-worked: a line of the sketch 6 from the edge beside it, all of it, whichever is picked first", async () => {
  const { doc: d0, id } = onTop();
  const { doc } = drawLine(d0, id, [30, 5], [30, 25]);
  const sketch = sketchOf(doc, id);
  const line = sketch.curves[0].id;
  const edge: ConstraintPick = { body: body([40, 9]) };
  const tool = startConstraintTool("dimension", id);
  const first = clickConstraint(clickConstraint(tool, sketch, edge).tool, sketch, { curve: line }).tool.pending;
  // The line first waits for its own length, 20; the edge clicked next makes it the distance to the edge.
  const length = clickConstraint(tool, sketch, { curve: line }).tool;
  assert.equal(length.pending?.kind, "distance");
  const second = clickConstraint(length, sketch, edge).tool.pending;
  assert.ok(first?.kind === "body" && second?.kind === "body");
  assert.deepEqual(first, second);
  assert.equal(first.across, 10);
  assert.equal(first.up, undefined);
  // Its other end is held upright over it by a Vertical, as the Line tool's snap leaves it.
  const [a, b] = sketch.points;
  const upright = await addConstraint(kernel, doc, id, { kind: "vertical", a: a.id, b: b.id });
  assert.ok("doc" in upright);
  const wide = await resized(await add(upright.doc, id, { ...first, across: 6 }), { width: 60 });
  near([...at(wide.doc, id, a.id), ...at(wide.doc, id, b.id)], [54, 5, 54, 25], "60 - 6 = 54, both ends");
});

test("the Dimension tool: a circle's rim or a point, then the body, is the distance to its centre; a size already there is changed", () => {
  const { doc, id, circle, centre } = hole([32, 12]);
  const sketch = sketchOf(doc, id);
  const edge: ConstraintPick = { body: body([40, 7]) };
  const tool = startConstraintTool("dimension", id);
  for (const [name, picks] of [["rim, edge", [{ curve: circle }, edge]], ["edge, rim", [edge, { curve: circle }]], ["centre, edge", [{ point: centre }, edge]], ["edge, centre", [edge, { point: centre }]]] as [string, ConstraintPick[]][]) {
    const got = picks.reduce((t, p) => clickConstraint(t, sketch, p).tool, tool);
    assert.ok(got.pending?.kind === "body", name);
    assert.deepEqual([got.pending.own, got.pending.across, got.pending.up], [centre, 8, undefined], name);
    assert.equal(got.from, null);
  }
  // The rim alone is its diameter, and where it has that dimension the dimension is what changes.
  const sized: Sketch = { ...sketch, constraints: [{ id: "constraint-90", kind: "diameter", circle, value: 6 }] };
  assert.equal(clickConstraint(tool, sketch, { curve: circle }).tool.changing, undefined);
  assert.equal(clickConstraint(tool, sized, { curve: circle }).tool.changing, "constraint-90");
});

test("refused in words: slanted edges and lines, a line not parallel to the edge, and what follows a body already", () => {
  const { doc: d0, id } = onTop();
  const slanted = drawLine(d0, id, [10, 5], [30, 25]);
  const level = drawLine(slanted.doc, id, [5, 10], [15, 10]);
  const sketch = sketchOf(level.doc, id);
  const right = body([40, 9]);
  const say = (own: { point: string } | { line: string }, from: BodyPick, s = sketch) => {
    const got = bodyDimension(s, own, from);
    return "refused" in got ? got.refused : got;
  };
  assert.equal(say({ line: slanted.id }, right), SLANTED_LINE);
  assert.equal(say({ line: level.id }, right), NOT_PARALLEL);
  const p = sketch.points[0].id;
  assert.equal(say({ point: p }, { ...right, line: [[40, 0], [41, 30]] }), SLANTED_EDGE);
  const pinned = pinNewPoints(level.doc, drawPoint(level.doc, id, [0, 0]).doc, id, TOP.corners);
  const follows = sketchOf(pinned, id);
  assert.equal(say({ point: follows.pins![0].point }, right, follows), OWN_FOLLOWS);
  // The tool says it and starts again.
  const edgeFirst = clickConstraint(startConstraintTool("dimension", id), sketch, { body: right }).tool;
  const said = clickConstraint(edgeFirst, sketch, { curve: slanted.id });
  assert.equal(said.note, SLANTED_LINE);
  assert.deepEqual([said.tool.pending, said.tool.from, said.tool.first], [null, null, null]);
});

test("boundary: a point 0.9 × the smallest dimension from the edge is on it, 1.1 × has a distance to type", () => {
  for (const [times, refused] of [[0.9, true], [1.1, false]] as const) {
    const { doc, id, centre } = hole([40 - times * DIMENSION_LIMITS.min, 12]);
    const got = bodyDimension(sketchOf(doc, id), { point: centre }, body([40, 25]));
    assert.equal("refused" in got ? got.refused : null, refused ? ON_IT : null, `${times} ×`);
  }
});

test("boundary: 0.9 × LEVEL_ROUNDING off level is level, 1.1 × is not; so with upright, and a slope anyone could draw is neither", () => {
  const o = { x: 0, y: 0 };
  assert.equal(levelKind(o, { x: 20, y: 0.9 * LEVEL_ROUNDING }), "horizontal");
  assert.equal(levelKind(o, { x: 20, y: 1.1 * LEVEL_ROUNDING }), null);
  assert.equal(levelKind(o, { x: -0.9 * LEVEL_ROUNDING, y: 20 }), "vertical");
  assert.equal(levelKind(o, { x: -1.1 * LEVEL_ROUNDING, y: 20 }), null);
  // bug-reports #87's own numbers: an edge's middle read through an XZ body's side.
  assert.equal(levelKind({ x: -13.000000000000009, y: 0 }, { x: -13, y: 11 }), "vertical");
  // The 10 nm tolerance is a slope, not rounding.
  assert.equal(levelKind(o, { x: 1e-5, y: 20 }), null);
});

test("a dimension's own points are not picked, counted or marked, and go when it is deleted; a point of the person's own stays", async () => {
  const { doc, id, centre } = hole([30, 20]);
  const drawn = drawPoint(doc, id, [5, 5]);
  const sized = await add(drawn.doc, id, made(sketchOf(drawn.doc, id), { point: centre }, body([40, 30])));
  const sketch = sketchOf(sized, id);
  const { feet, anchors } = helperPoints(sketch);
  // The corner's follower at (40, 30) and one foot, level with it and straight above the centre: (30, 30).
  assert.deepEqual([...anchors].map((p) => at(sized, id, p)), [[40, 30]]);
  assert.deepEqual([...feet].map((p) => at(sized, id, p)), [[30, 30]]);
  assert.equal(curveCount(sketch), curveCount(sketchOf(drawn.doc, id)));
  assert.equal(constraintPickAt(sketch, "dimension", [30, 30], 1), null);
  // Two sizes drawn, and neither tie.
  assert.deepEqual([...constraintMarks(sketch, 1).keys()], sketch.constraints.filter((c) => c.kind === "distance").map((c) => c.id));
  const [across, up] = sketch.constraints.filter((c) => c.kind === "distance").map((c) => c.id);
  const none = sketchOf(deleteCurves(sized, id, [across, up]), id);
  assert.deepEqual(none.points.map((p) => p.id), [centre, drawn.id]);
  assert.deepEqual([none.constraints, none.pins ?? []], [[], []]);
  // The circle deleted takes them all too.
  assert.deepEqual(sketchOf(deleteCurves(sized, id, [sketch.curves[0].id]), id).points.map((p) => p.id), [drawn.id]);
});

test("a dimension level with a corner deleted takes the point it followed by and its Horizontal with it", async () => {
  const { doc, id, centre } = hole([28, 30]);
  const sized = await add(doc, id, made(sketchOf(doc, id), { point: centre }, body([40, 30])));
  const s = sketchOf(sized, id);
  assert.equal(curveCount(s), curveCount(sketchOf(doc, id)));
  const none = sketchOf(deleteCurves(sized, id, [s.constraints.find((c) => c.kind === "distance")!.id]), id);
  assert.deepEqual([none.points.map((p) => p.id), none.constraints, none.pins ?? []], [[centre], [], []]);
});

test("one corner measured from twice is followed by one point; deleting one of the two leaves the other holding", async () => {
  const { doc, id, centre } = hole([30, 20]);
  const two = drawCircle(doc, id, [10, 20], 2).doc;
  const second = sketchOf(two, id).curves[1];
  assert.ok(second.kind === "circle");
  const one = await add(two, id, made(sketchOf(two, id), { point: centre }, body([40, 30])));
  const both = await add(one, id, made(sketchOf(one, id), { point: second.centre }, body([40, 30])));
  assert.equal(sketchOf(both, id).pins!.length, 1);
  const left = deleteCurves(both, id, [sketchOf(both, id).curves[0].id]);
  assert.equal(helperPoints(sketchOf(left, id)).anchors.size, 1);
  near(at((await resized(left, { width: 60, depth: 45 })).doc, id, second.centre), [30, 35], "30 across and 10 up from (60, 45)");
});

test("saved and opened, the same; a value that fights is refused and changes nothing", async () => {
  const { doc, id, centre } = hole([30, 20]);
  const sized = await add(doc, id, made(sketchOf(doc, id), { point: centre }, body([40, 30])));
  assert.deepEqual(readDesignDocument(JSON.parse(JSON.stringify(sized))), sized);
  // 10 from the corner across already; 25 from the left edge would be x = 25, not 30.
  const text = JSON.stringify(sized);
  const got = await addBodyDimension(kernel, sized, id, made(sketchOf(sized, id), { point: centre }, body([0, 9]), { across: 25 }));
  assert.ok("refused" in got);
  assert.equal(JSON.stringify(sized), text);
  // Only constraints and curves the sketch has are drawn red.
  const known = new Set([...sketchOf(sized, id).constraints, ...sketchOf(sized, id).curves].map((c) => c.id));
  assert.ok(got.fighting.every((f) => known.has(f)));
});

test("seeded: 60 parts, a point dimensioned from a random edge or corner, then the box resized twice: where the body went plus the size", async () => {
  const rand = seeded(88_001n);
  const mm = (lo: number, hi: number) => lo + Math.round(rand.next() * (hi - lo) * 1000) / 1000;
  for (let k = 0; k < 60; k++) {
    const what = `part ${k}`;
    const c: SketchXY = [mm(-20, 60), mm(-20, 50)];
    const { doc, id, centre } = hole(c);
    const corner = rand.next() < 0.5;
    const n = Math.floor(rand.next() * 4);
    const t = corner ? TOP.corners[n] : TOP.middles[n];
    const pick: BodyPick = corner ? { on: "point", target: t, line: [t.at, t.at], at: t.at } : { on: "edge", target: t, line: [EDGES[n].kind === "line" ? EDGES[n].a : [0, 0], EDGES[n].kind === "line" ? EDGES[n].b : [0, 0]], at: t.at };
    const drawn = bodyDimension(sketchOf(doc, id), { point: centre }, pick);
    if ("refused" in drawn) {
      assert.equal(drawn.refused, ON_IT, what);
      continue;
    }
    const d = { ...drawn, ...(drawn.across === undefined ? {} : { across: mm(1, 70) }), ...(drawn.up === undefined ? {} : { up: mm(1, 70) }) };
    let now = await add(doc, id, d);
    // The model: the side of the edge it was drawn on, the size typed; what has no size stays as drawn.
    const side = [Math.sign(c[0] - t.at[0]), Math.sign(c[1] - t.at[1])];
    const want = (w: number, h: number): SketchXY => {
      const from = (corner ? top(w, h).corners : top(w, h).middles)[n].at;
      return [d.across === undefined ? c[0] : from[0] + side[0] * d.across, d.up === undefined ? c[1] : from[1] + side[1] * d.up];
    };
    near(at(now, id, centre), want(40, 30), `${what} as sized`);
    for (let e = 0; e < 2; e++) {
      const [width, depth] = [mm(5, 120), mm(5, 120)];
      now = (await resized(now, { width, depth })).doc;
      near(at(now, id, centre), want(width, depth), `${what}, the box ${width} by ${depth}`);
    }
  }
});

test("a dimension's own points are not drawn, snapped to, shared, grabbed or joined, and what a grab names is the point drawn there", async () => {
  const { doc, id, centre } = hole([30, 20]);
  const sized = await add(doc, id, made(sketchOf(doc, id), { point: centre }, body([40, 30])));
  const sketch = sketchOf(sized, id);
  assert.deepEqual(ownPoints(sketch).map((p) => p.id), [centre]);
  // The foot is at (30, 30), the follower at the corner (40, 30): neither is there for a new line's end or an arc's to share.
  for (const p of [[30, 30], [40, 30]] as const) assert.deepEqual([pointAt(sketch, p), pointNear(sketch, p), lonePointNear(sketch, p, 1)], [null, null, null]);
  const select = startTool("select", id);
  const shown = sketchDrawings(sized, { tool: select, grid: 10, pointer: null }).find((d) => d.editing)!.editing!;
  assert.deepEqual([shown.points, shown.grab], [[[30, 20]], [[30, 20]]]);
  assert.ok(!snapTargets(sketch, startTool("line", id)).points.some((t) => t.at[0] === 30 && t.at[1] === 30));
  // A sketch with no such dimension has its points as they are.
  assert.equal(ownPoints(sketchOf(doc, id)), sketchOf(doc, id).points);
});
