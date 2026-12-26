// Bug-reports #75 M2-2: lines drawn from one end of a projected edge jumped to its other end when a side beside the edge
// was deleted and drawn again. A corner is named after the sides that meet there, the ends were put in the order of those
// names, and the new side's name can sort the other way. Now the projection holds the corners its two ends are on.
//
// By hand: Sketch 1 is a plate 40 × 30, extruded 10. Sketch 2, on XY, projects the plate's front bottom edge, from
// (0, 0) to (40, 0), and has a tab drawn from its right end: (40, 0), (32, −8), (40, −8). The plate's right side is
// deleted and the same line drawn again: the plate is what it was, so the tab must be too, x 32 to 40. Its end swapped,
// the tab went from (0, 0): x 0 to 40.
import { test } from "node:test";
import assert from "node:assert/strict";
import { nodeKernel } from "../../../packages/testing/src/node-kernel.ts";
import { partDocument, readDesignDocument, type DesignDocument, type Sketch } from "../src/document.ts";
import { extrudeSketch } from "../src/extrude.ts";
import { projectPick } from "../src/projection.ts";
import { BodyCache, rebuildTimeline, settleKept, takenInDoc } from "../src/rebuild.ts";
import { joinBodies, shownBodies } from "../src/scene.ts";
import { addSketch, deleteCurve, drawLine, drawRectangle, projectEdges } from "../src/sketch.ts";
import { deleteItem } from "../src/timeline-edits.ts";

const kernel = nodeKernel();
const XY = { origin: [0, 0, 0], xAxis: [1, 0, 0], normal: [0, 0, 1] } as never;

/** The design as the workspace has it after an edit from `before` to `doc`: settled, rebuilt, its follows taken in; and its scene. */
async function edited(before: DesignDocument | null, doc: DesignDocument) {
  const cache = new BodyCache(kernel);
  try {
    const next = before === null ? doc : await settleKept(kernel, before, doc);
    const build = await rebuildTimeline(next, cache, kernel);
    const taken = takenInDoc(next, build);
    return { doc: taken, scene: joinBodies(await shownBodies(taken, build, cache), build) };
  } finally {
    await cache.close();
  }
}
const sketch = (d: DesignDocument, id: string): Sketch => d.sketches.find((s) => s.id === id)!;
/** Each projected line's start and end. */
const ends = (s: Sketch) =>
  s.projected!.map((q) => {
    const c = s.curves.find((x) => x.id === q.made)!;
    assert.ok(c.kind === "line");
    return [c.start, c.end].map((p) => s.points.filter((x) => x.id === p).map((x) => [x.x, x.y])[0]);
  });

/** Sketch 1's plate (its first id `from`) and Sketch 2 on XY with the plate's bottom edges projected: all four, or its front one. */
async function plate(from: number, all = true) {
  const s1 = addSketch({ ...partDocument("box", 1, 1, 1), nextId: from });
  const e = extrudeSketch(drawRectangle(s1.doc, s1.id, [0, 0], [40, 30]).doc, s1.id, 10);
  const s2 = addSketch(deleteItem(e.doc, "feature-1"));
  const built = await edited(null, s2.doc);
  const view = built.scene.bodies[0].view;
  let doc = built.doc;
  view.edge_vertices.forEach((ab, edge) => {
    const at = ab.map((v) => view.vertex_points[v]);
    if (at.every((p) => Math.abs(p[2]) < 1e-9) && (all || at.every((p) => Math.abs(p[1]) < 1e-9))) doc = projectEdges(doc, s2.id, projectPick(built.doc, s2.id, built.scene, XY, { edge } as never).edges).doc;
  });
  return { doc: (await edited(built.doc, doc)).doc, plate: s1.id, on: s2.id };
}

test("hand-worked: a tab drawn from a projected edge's right end stays there when the plate's right side is drawn again, whatever the new side's number", async () => {
  for (let from = 2; from < 30; from += 3) {
    const at = await plate(from, false);
    const s = sketch(at.doc, at.on);
    assert.equal(s.projected!.length, 1);
    const right = s.points.find((p) => p.x === 40)!.id;
    const a = drawLine(at.doc, at.on, right, [32, -8]).doc;
    const apex = sketch(a, at.on).points.at(-1)!.id;
    const b = drawLine(a, at.on, apex, [40, -8]).doc;
    const tab = extrudeSketch(drawLine(b, at.on, sketch(b, at.on).points.at(-1)!.id, right).doc, at.on, 5);
    const before = await edited(at.doc, tab.doc);
    const xs = (scene: typeof before.scene) => scene.bodies.find((x) => x.feature === tab.id)!.view.vertex_points.map((p) => p[0]);
    assert.deepEqual([Math.min(...xs(before.scene)), Math.max(...xs(before.scene))], [32, 40]);
    const side = sketch(before.doc, at.plate).curves.find((c) => c.kind === "line" && [c.start, c.end].every((p) => sketch(before.doc, at.plate).points.find((q) => q.id === p)!.x === 40))!;
    assert.ok(side.kind === "line");
    const open = await edited(before.doc, deleteCurve(before.doc, at.plate, side.id));
    const again = await edited(open.doc, drawLine(open.doc, at.plate, side.start, side.end).doc);
    assert.deepEqual([Math.min(...xs(again.scene)), Math.max(...xs(again.scene))], [32, 40], `from ${from}`);
    assert.deepEqual(ends(sketch(again.doc, at.on)), ends(sketch(before.doc, at.on)));
    // Saved and opened again: the same.
    const opened = await edited(null, readDesignDocument(JSON.parse(JSON.stringify(again.doc))));
    assert.deepEqual(opened.doc, again.doc);
  }
});

test("every bottom edge projected, each side deleted and drawn again, in one edit or two, all sides in turn: no end ever moves", async () => {
  let pairs = 0;
  for (let from = 2; from <= 40; from++) {
    const at = await plate(from);
    const was = ends(sketch(at.doc, at.on));
    assert.equal(was.length, 4);
    let doc = at.doc;
    for (const c of sketch(at.doc, at.plate).curves) {
      assert.ok(c.kind === "line");
      if (from % 2) doc = (await edited(doc, deleteCurve(doc, at.plate, c.id))).doc;
      const start = from % 2 ? doc : deleteCurve(doc, at.plate, c.id);
      doc = (await edited(doc, drawLine(start, at.plate, c.start, c.end).doc)).doc;
      // The edge of the side drawn again is another edge now, so its projection stays where it was.
      assert.deepEqual(ends(sketch(doc, at.on)), was, `from ${from}, ${c.id}`);
      pairs += 4;
    }
  }
  assert.equal(pairs, 39 * 16);
});

test("a design saved before projections held their corners: its ends stay where they were saved, and its first edit already keeps them", async () => {
  for (let from = 2; from < 24; from++) {
    const at = await plate(from);
    const old = { ...at.doc, sketches: at.doc.sketches.map((s) => (s.projected ? { ...s, projected: s.projected.map(({ corners: _, ...q }) => q) } : s)) };
    const opened = (await edited(null, old)).doc;
    assert.deepEqual(opened, at.doc, "its first rebuild writes them");
    const c = sketch(opened, at.plate).curves[1];
    assert.ok(c.kind === "line");
    const next = await edited(opened, drawLine(deleteCurve(opened, at.plate, c.id), at.plate, c.start, c.end).doc);
    assert.deepEqual(ends(sketch(next.doc, at.on)), ends(sketch(at.doc, at.on)), `from ${from}`);
  }
});

test("the reader holds a projected line's corners to their rules, and older data to having none", async () => {
  const at = await plate(2, false);
  const saved = JSON.parse(JSON.stringify(at.doc));
  const line = (d: any) => d.sketches.find((s: any) => s.id === at.on).projected[0];
  assert.equal(line(saved).corners.length, 2);
  assert.deepEqual(readDesignDocument(structuredClone(saved)), at.doc);
  const refused = (change: (d: any) => void, why: RegExp) => {
    const d = structuredClone(saved);
    change(d);
    assert.throws(() => readDesignDocument(d), why);
  };
  const [a, b] = line(saved).corners;
  for (const corners of [null, "ab", [], [a], [a, b, a], [a, a], [a, ""], [a, 3], undefined]) refused((d) => (line(d).corners = corners), /projection-\d+ has corners that are not two different names/);
  // Version 33 data holding them is refused, and without them opens with the ends where they were saved.
  refused((d) => (d.version = 33), /says version 33 but has a projected line naming the corners its ends are on, which version 34 brought/);
  const old = structuredClone(saved);
  old.version = 33;
  delete line(old).corners;
  assert.deepEqual(ends(sketch(readDesignDocument(old), at.on)), ends(sketch(at.doc, at.on)));
  // An edge seen end on makes a point, which has no two ends.
  const point = structuredClone(saved);
  const s = point.sketches.find((q: any) => q.id === at.on);
  const made = s.curves.find((c: any) => c.id === line(point).made);
  s.curves = [];
  line(point).made = made.start;
  assert.throws(() => readDesignDocument(point), /has corners but made no line/);
});
