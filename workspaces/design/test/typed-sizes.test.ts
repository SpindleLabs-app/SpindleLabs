// A size typed while drawing stays as a dimension (typed-sizes.ts, constraints.ts `keepSize`): a line's length, a rectangle's
// width and height, a circle's diameter, on the real kernel's solver. By hand for each shape, what is left alone and why, then
// 80 seeded shapes against the plain rule: one dimension for each size typed, of that size, on that shape, and nothing moved.
// Typed in the app's own boxes: packages/testing/journeys/parts-follow.journey.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { seeded } from "../../../packages/testing/src/index.ts";
import { nodeKernel } from "../../../packages/testing/src/node-kernel.ts";
import { addConstraint, changeDimension, squaredRectangle } from "../src/constraints.ts";
import { MAX_SKETCH_CONSTRAINTS, partDocument, readDesignDocument, type DesignDocument, type Sketch } from "../src/document.ts";
import { addSketch, drawCircle, drawLine, drawRectangle, pinNewPoints } from "../src/sketch.ts";
import { startTool, type SketchTool } from "../src/sketch-tool.ts";
import type { Locks } from "../src/typed-entry.ts";
import { keepTyped } from "../src/typed-sizes.ts";

const kernel = nodeKernel();
const sketchOf = (doc: DesignDocument, id: string): Sketch => doc.sketches.find((s) => s.id === id)!;
const sizes = (doc: DesignDocument, id: string) => sketchOf(doc, id).constraints.flatMap((c) => (c.kind === "distance" || c.kind === "diameter" ? [`${c.kind} ${c.value}`] : []));
const start = () => addSketch(partDocument("box", 40, 30, 20));
/** The rectangle's tool's own work: its four sides, squared. */
function rectangle(from: [number, number], to: [number, number]) {
  const s = start();
  const made = drawRectangle(s.doc, s.id, from, to);
  return { before: s.doc, after: squaredRectangle(made.doc, s.id, made.ids), id: s.id };
}
const kept = (before: DesignDocument, after: DesignDocument, id: string, kind: "rectangle" | "line" | "circle", locks: Locks) => keepTyped(kernel, before, after, startTool(kind, id) as SketchTool, locks);

test("hand-worked: a rectangle's typed width and height stay, so the width changed to 40 moves its right side and nothing else", async () => {
  const { before, after, id } = rectangle([0, 0], [30, 12]);
  const doc = await kept(before, after, id, "rectangle", { width: 30, height: 12 });
  assert.deepEqual(sizes(doc, id), ["distance 30", "distance 12"]);
  assert.deepEqual(sketchOf(doc, id).points, sketchOf(after, id).points, "nothing moved");
  const width = sketchOf(doc, id).constraints.find((c) => c.kind === "distance" && c.value === 30)!;
  const wide = await changeDimension(kernel, doc, id, width.id, 40);
  assert.ok("doc" in wide);
  const xs = sketchOf(wide.doc, id).points.map((p) => [Math.round(p.x * 1e5) / 1e5, Math.round(p.y * 1e5) / 1e5]);
  assert.deepEqual(xs, [[0, 0], [40, 0], [40, 12], [0, 12]]);
  assert.deepEqual(readDesignDocument(JSON.parse(JSON.stringify(doc))), doc);
});

test("only what was typed is kept: one box typed is one dimension, none typed is none", async () => {
  const { before, after, id } = rectangle([5, 5], [-7, 9]);
  assert.deepEqual(sizes(await kept(before, after, id, "rectangle", { height: 4 }), id), ["distance 4"]);
  assert.equal(await kept(before, after, id, "rectangle", {}), after);
});

test("a line's length and a circle's diameter are kept; a line's typed angle is not a dimension yet", async () => {
  const s = start();
  const line = drawLine(s.doc, s.id, [0, 0], [3, 4]).doc; // 3-4-5
  assert.deepEqual(sizes(await kept(s.doc, line, s.id, "line", { length: 5, angle: 53 }), s.id), ["distance 5"]);
  const circle = drawCircle(s.doc, s.id, [2, 2], 3.25).doc;
  const doc = await kept(s.doc, circle, s.id, "circle", { diameter: 6.5 });
  assert.deepEqual(sizes(doc, s.id), ["diameter 6.5"]);
});

test("a size the others hold already gets no dimension, nor does a full sketch, nor a side that follows a body at both ends", async () => {
  const { before, after, id } = rectangle([0, 0], [30, 12]);
  // The top side is 30 already: the bottom's would add nothing.
  const [, , c, d] = sketchOf(after, id).points;
  const top = await addConstraint(kernel, after, id, { kind: "distance", a: c.id, b: d.id, value: 30 });
  assert.ok("doc" in top);
  assert.equal(await kept(before, top.doc, id, "rectangle", { width: 30 }), top.doc);
  const s = sketchOf(after, id);
  const full = { ...after, sketches: [{ ...s, constraints: Array.from({ length: MAX_SKETCH_CONSTRAINTS }, (_, k) => ({ ...s.constraints[k % 4], id: `constraint-${900 + k}` })) }] } as DesignDocument;
  assert.equal(await kept(before, full, id, "rectangle", { width: 30 }), full);
  // Both ends of the bottom side on the box's corners: the box says how wide it is. The top side is free, and its Horizontal and
  // the two Verticals hold it already.
  const corner = (at: [number, number], name: string) => ({ at, kind: "endpoint" as const, name, feature: "feature-1" });
  const across = rectangle([0, 0], [40, 12]);
  const pinned = pinNewPoints(across.before, across.after, id, [corner([0, 0], "back+bottom&back+left&bottom+left"), corner([40, 0], "back+bottom&back+right&bottom+right")]);
  assert.equal(sketchOf(pinned, id).pins!.length, 2);
  assert.deepEqual(sizes(await kept(across.before, pinned, id, "rectangle", { width: 40, height: 12 }), id), ["distance 12"]);
});

test("a size that is not the one drawn is not forced on it", async () => {
  const s = start();
  const line = drawLine(s.doc, s.id, [0, 0], [3, 4]).doc;
  assert.equal(await kept(s.doc, line, s.id, "line", { length: 6 }), line);
});

test("seeded: 80 shapes with random boxes typed: one dimension for each, of that size, nothing moved, the file opens", async () => {
  const rand = seeded(88_002n);
  const mm = (hi: number) => 0.5 + Math.round(rand.next() * hi * 1000) / 1000;
  let typed = 0;
  for (let k = 0; k < 80; k++) {
    const from: [number, number] = [mm(200) - 100, mm(200) - 100];
    const [w, h] = [mm(80), mm(80)];
    const kind = (["rectangle", "line", "circle"] as const)[k % 3];
    const s = start();
    const locks: Locks = {};
    let after: DesignDocument;
    const want: string[] = [];
    if (kind === "rectangle") {
      const made = drawRectangle(s.doc, s.id, from, [from[0] + (rand.next() < 0.5 ? w : -w), from[1] + (rand.next() < 0.5 ? h : -h)]);
      after = squaredRectangle(made.doc, s.id, made.ids);
      if (rand.next() < 0.7) (locks.width = w), want.push(`distance ${w}`);
      if (rand.next() < 0.7) (locks.height = h), want.push(`distance ${h}`);
    } else if (kind === "line") {
      const turn = rand.next() * 2 * Math.PI;
      after = drawLine(s.doc, s.id, from, [from[0] + w * Math.cos(turn), from[1] + w * Math.sin(turn)]).doc;
      if (rand.next() < 0.7) (locks.length = w), want.push(`distance ${w}`);
    } else {
      after = drawCircle(s.doc, s.id, from, w / 2).doc;
      if (rand.next() < 0.7) (locks.diameter = w), want.push(`diameter ${w}`);
    }
    const doc = await kept(s.doc, after, s.id, kind, locks);
    assert.deepEqual(sizes(doc, s.id), want, `shape ${k}, a ${kind}`);
    assert.deepEqual([sketchOf(doc, s.id).points, sketchOf(doc, s.id).curves], [sketchOf(after, s.id).points, sketchOf(after, s.id).curves], `shape ${k} moved`);
    assert.deepEqual(readDesignDocument(JSON.parse(JSON.stringify(doc))), doc);
    typed += want.length;
  }
  assert.ok(typed >= 40, `${typed} sizes typed: too few to say anything`);
});
