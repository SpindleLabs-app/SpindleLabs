// How far off level still counts as drawn level (constraints.ts `LEVEL_ROUNDING`, `levelKind`), in plain numbers and at every
// place that asks: the Line tool's click, a slot's or turned rectangle's sides, a typed width, and the Dimension tool from a
// body's corner. The numbers are written out, never taken from the constant, so a wrong constant fails here:
//   6e-10 mm is what rounding was measured to leave on a sketch 1 km out (a coordinate of 1,000,000 mm has its last place at
//   2^-33 = 1.16e-10, and a turned body's frame adds up several of those), so it must count as level;
//   2e-9 mm is more than that, so it must not.
import { test } from "node:test";
import assert from "node:assert/strict";
import { nodeKernel } from "../../../packages/testing/src/node-kernel.ts";
import type { SketchXY } from "@fission/core";
import { addBodyDimension, bodyDimension, ON_IT, type BodyPick } from "../src/body-dimension.ts";
import { addConstraint, levelKind, squaredRectangle } from "../src/constraints.ts";
import { partDocument, type DesignDocument, type Sketch } from "../src/document.ts";
import { drawnFrame, facePlane } from "../src/face-sketch.ts";
import { helperPoints } from "../src/helper-points.ts";
import { addFaceSketch, addSketch, drawCircle, drawLine } from "../src/sketch.ts";
import { levelled } from "../src/sketch-shapes.ts";
import { clickAt, startTool } from "../src/sketch-tool.ts";
import { lineEnd } from "../src/typed-entry.ts";
import { keepTyped } from "../src/typed-sizes.ts";

const ROUNDED = 6e-10;
const SLOPE = 2e-9;
const kernel = nodeKernel();
const sketchOf = (doc: DesignDocument, id: string): Sketch => doc.sketches.find((s) => s.id === id)!;
const kinds = (doc: DesignDocument, id: string) => sketchOf(doc, id).constraints.map((c) => c.kind);
const start = () => addSketch(partDocument("box", 40, 30, 20));
/** The Line tool's two clicks. */
function line(from: SketchXY, to: SketchXY) {
  const s = start();
  const first = clickAt(s.doc, startTool("line", s.id), from);
  const second = clickAt(first.doc, first.tool, to);
  assert.ok(second.drew, `a line from ${from.join(", ")} to ${to.join(", ")}`);
  return { before: s.doc, doc: second.doc, id: s.id };
}

test("in plain numbers: 6e-10 mm off is level or upright, 2e-9 is neither", () => {
  const o = { x: 0, y: 0 };
  for (const sign of [1, -1]) {
    assert.equal(levelKind(o, { x: 20, y: sign * ROUNDED }), "horizontal");
    assert.equal(levelKind(o, { x: sign * ROUNDED, y: 20 }), "vertical");
    assert.equal(levelKind(o, { x: 20, y: sign * SLOPE }), null);
    assert.equal(levelKind(o, { x: sign * SLOPE, y: 20 }), null);
  }
  // Five last places at the range's end: 5 × 2^-33 = 5.8e-10.
  assert.equal(levelKind({ x: 1e6, y: 0 }, { x: 1e6 + 5 * 2 ** -33, y: 20 }), "vertical");
});

test("within rounding both ways, the way it runs further is the one it is", () => {
  // Only a file can hold a line this short. Straight up, it is upright, never level.
  assert.equal(levelKind({ x: 5, y: 5 }, { x: 5, y: 5 + 9e-10 }), "vertical");
  assert.equal(levelKind({ x: 5, y: 5 }, { x: 5 + 9e-10, y: 5 }), "horizontal");
});

test("the Line tool: 6e-10 off upright gets its Vertical, 2e-9 off gets nothing", () => {
  const drawn = (off: number) => {
    const made = line([5, 0], [5 + off, 20]);
    return kinds(made.doc, made.id);
  };
  assert.deepEqual(drawn(ROUNDED), ["vertical"]);
  assert.deepEqual(drawn(SLOPE), []);
});

test("a slot's and a turned rectangle's pairs: the same two numbers", () => {
  const pairs = (off: number) => {
    const s = start();
    const { doc } = drawLine(s.doc, s.id, [0, 3], [20, 3 + off]);
    const [a, b] = sketchOf(doc, s.id).points;
    return kinds(levelled(doc, s.id, [[a.id, b.id]]), s.id);
  };
  assert.deepEqual(pairs(ROUNDED), ["horizontal"]);
  assert.deepEqual(pairs(SLOPE), []);
});

test("a rectangle's typed width is kept on sides 6e-10 off level, and there is none to keep on sides 2e-9 off", async () => {
  const typed = async (off: number) => {
    const s = start();
    const corners: SketchXY[] = [[0, 0], [30, off], [30, 12 + off], [0, 12]];
    let doc = s.doc;
    const ids: string[] = [];
    const points: string[] = [];
    for (let k = 0; k < 4; k++) {
      const made = drawLine(doc, s.id, points[k] ?? corners[k], k === 3 ? points[0] : corners[k + 1]);
      doc = made.doc;
      ids.push(made.id);
      const side = sketchOf(doc, s.id).curves.at(-1)!;
      assert.ok(side.kind === "line");
      [points[k], points[k + 1]] = [side.start, side.end];
    }
    doc = await keepTyped(kernel, s.doc, squaredRectangle(doc, s.id, ids), startTool("rectangle", s.id), { width: 30 });
    return sketchOf(doc, s.id).constraints.flatMap((c) => (c.kind === "distance" ? [c.value] : []));
  };
  assert.deepEqual(await typed(ROUNDED), [30]);
  assert.deepEqual(await typed(SLOPE), []);
});

test("Dimension from a corner: a hole 6e-10 off straight below it takes one size and is held in line; 2e-9 off is said to be in line", async () => {
  const from: BodyPick = { on: "point", target: { at: [40, 30], kind: "endpoint", name: "back+right&back+top&right+top", feature: "feature-1" }, line: [[40, 30], [40, 30]], at: [40, 30] };
  const hole = (c: SketchXY) => {
    const s = addFaceSketch(partDocument("box", 40, 30, 20), { plane: facePlane("feature-1", "top"), feature: "feature-1" }, drawnFrame([0, 0, 1], [20, 15, 20]));
    const { doc } = drawCircle(s.doc, s.id, c, 3);
    const circle = sketchOf(doc, s.id).curves[0];
    assert.ok(circle.kind === "circle");
    return { doc, id: s.id, centre: circle.centre };
  };
  for (const [c, size, tie] of [[[40 - ROUNDED, 20], { up: 10 }, "vertical"], [[28, 30 + ROUNDED], { across: 12 }, "horizontal"]] as const) {
    const { doc, id, centre } = hole([c[0], c[1]]);
    const d = bodyDimension(sketchOf(doc, id), { point: centre }, from);
    assert.ok("kind" in d, "refused" in d ? d.refused : "");
    assert.deepEqual({ ...(d.across === undefined ? {} : { across: d.across }), ...(d.up === undefined ? {} : { up: d.up }) }, size);
    const got = await addBodyDimension(kernel, doc, id, d);
    assert.ok("doc" in got, "refused" in got ? got.refused : "");
    // Tied to the corner itself, with no foot between them.
    assert.deepEqual(kinds(got.doc, id), [tie, "distance"]);
    assert.equal(helperPoints(sketchOf(got.doc, id)).feet.size, 0);
  }
  const off = hole([40 - SLOPE, 20]);
  assert.deepEqual(bodyDimension(sketchOf(off.doc, off.id), { point: off.centre }, from), { refused: ON_IT });
});

test("the shortest line, typed 0.001 at a hair's angle, keeps its length and can be fixed: levelling it would leave it too short", async () => {
  // At 5e-5 degrees it rises 0.001 × 8.73e-7 = 8.7e-10, inside the rounding, and runs 0.001 × (1 - 3.8e-13): under 0.001 once level.
  const typed = { length: 0.001, angle: 5e-5 };
  const { before, doc, id } = line([0, 0], lineEnd([0, 0], null, typed));
  assert.deepEqual(kinds(doc, id), []);
  assert.deepEqual(kinds(await keepTyped(kernel, before, doc, startTool("line", id), typed), id), ["distance"]);
  const fixed = await addConstraint(kernel, doc, id, { kind: "fix", point: sketchOf(doc, id).points[0].id });
  assert.ok("doc" in fixed, "refused" in fixed ? fixed.refused : "");
  // Exactly level or upright it is level or upright, however short; 1.1 × the shortest is levelled as any line is.
  assert.deepEqual(kinds(line([0, 0], [0.001, 0]).doc, id), ["horizontal"]);
  assert.deepEqual(kinds(line([0, 0], [0.0011, ROUNDED]).doc, id), ["horizontal"]);
});
