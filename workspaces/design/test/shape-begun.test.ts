// What Undo drops alone with a sketch shape half drawn (sketch-tool.ts `shapeBegun`, `dropBegun`; bug hunt C6-1).
import { test } from "node:test";
import assert from "node:assert/strict";
import { partDocument } from "../src/document.ts";
import { addSketch, type SketchXY } from "../src/sketch.ts";
import { clickAt, dropBegun, shapeBegun, startTool, switchTool, type SketchTool, type ToolKind } from "../src/sketch-tool.ts";

/** A sketch being drawn: `click` with the tool in hand, `take` another tool. */
function drawing() {
  const s = addSketch(partDocument("box", 40, 30, 20));
  let doc = s.doc;
  let tool = startTool("line", s.id);
  return {
    take: (kind: ToolKind) => void (tool = switchTool(doc, tool, kind)),
    fresh: (kind: ToolKind) => void (tool = startTool(kind, s.id)), // as Escape then the tool's key
    click: (...at: SketchXY[]) => at.forEach((p) => ({ doc, tool } = clickAt(doc, tool, p))),
    begun: () => shapeBegun(tool),
  };
}

test("a first corner, a centre and an arc's start are begun; a tool just chosen is not, nor one whose shape is drawn", () => {
  for (const kind of ["rectangle", "circle", "arc", "polygon"] as const) {
    const d = drawing();
    d.fresh(kind);
    assert.equal(d.begun(), false, kind);
    d.click([10, 10]);
    assert.equal(d.begun(), true, `${kind}, one click`);
  }
  const d = drawing();
  d.fresh("rectangle");
  d.click([0, 0], [20, 10]);
  assert.equal(d.begun(), false, "drawn");
});

test("hand-worked: a line's first click is begun; a chain going on from the line just drawn is not, so Undo takes that line", () => {
  const d = drawing();
  assert.equal(d.begun(), false);
  d.click([0, 0]);
  assert.equal(d.begun(), true, "the start alone");
  d.click([30, 0]);
  assert.equal(d.begun(), false, "one line, the next offered from (30, 0)");
  d.click([30, 20]);
  assert.equal(d.begun(), false);
  d.click([0, 0]);
  assert.equal(d.begun(), false, "closed: nothing held");
  d.click([50, 50]);
  assert.equal(d.begun(), true, "a new chain's start in the open");
});

test("a line begun on the end of a finished shape is a new one, though the shape is the last thing drawn", () => {
  const d = drawing();
  d.fresh("rectangle");
  d.click([0, 0], [20, 10]);
  d.fresh("line");
  d.click([0, 0]); // the corner the rectangle's last side ends on
  assert.equal(d.begun(), true, "after a rectangle: Undo must leave it");
  const l = drawing();
  l.click([0, 0], [30, 0]);
  l.fresh("line");
  l.click([30, 0]); // the end of the line, taken up again after Escape
  assert.equal(l.begun(), true);
});

test("the chain goes on through the change between Line and Tangent arc, and so does a start", () => {
  const d = drawing();
  d.click([0, 0], [30, 0]);
  d.take("tangent");
  assert.equal(d.begun(), false, "the line just drawn is what Undo takes");
  d.click([30, 20]);
  assert.equal(d.begun(), false, "the arc just drawn");
  d.take("line");
  assert.equal(d.begun(), false);
  const t = drawing();
  t.click([0, 0], [30, 0]);
  t.fresh("tangent");
  t.click([30, 0]);
  assert.equal(t.begun(), true, "a free end picked");
  t.take("line");
  assert.equal(t.begun(), true);
});

test("dropping keeps the tool and its polygon's sides, and leaves nothing begun", () => {
  const polygon = { ...startTool("polygon", "s"), clicks: [[1, 1]], sides: 9 } as SketchTool;
  assert.equal(shapeBegun(polygon), true);
  const dropped = dropBegun(polygon) as SketchTool & { sides: number };
  assert.deepEqual([dropped.kind, dropped.sides, shapeBegun(dropped)], ["polygon", 9, false]);
  assert.deepEqual(dropBegun({ kind: "circle", sketch: "s", centre: [0, 0] }), startTool("circle", "s"));
});
