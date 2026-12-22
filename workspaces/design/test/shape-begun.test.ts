// What Undo drops alone with a sketch shape half drawn (sketch-tool.ts `shapeBegun`, `dropBegun`; bug hunt C6-1).
import { test } from "node:test";
import assert from "node:assert/strict";
import { dropBegun, shapeBegun, startTool, type SketchTool } from "../src/sketch-tool.ts";

type Curves = Parameters<typeof shapeBegun>[1];
/** Two lines drawn as a chain a to b to c, then a circle about d. */
const line = (id: string, start: string, end: string) => ({ id, kind: "line", start, end }) as const;
const chain = { curves: [line("l1", "a", "b"), line("l2", "b", "c")] } as unknown as Curves;
const circleLast = { curves: [line("l1", "a", "b"), { id: "c1", kind: "circle", centre: "d", radius: 5 }] } as unknown as Curves;
const from = (kind: "line" | "tangent", at: unknown) => ({ kind, sketch: "s", from: at }) as SketchTool;

test("a first corner, a centre and an arc's start are begun; a tool just chosen is not", () => {
  assert.equal(shapeBegun({ kind: "rectangle", sketch: "s", corner: [0, 0] }, chain), true);
  assert.equal(shapeBegun({ kind: "circle", sketch: "s", centre: [0, 0] }, chain), true);
  assert.equal(shapeBegun({ kind: "arc", sketch: "s", start: [0, 0], end: null }, chain), true);
  for (const kind of ["line", "rectangle", "circle", "arc", "tangent", "select", "polygon", "project"] as const) assert.equal(shapeBegun(startTool(kind, "s"), chain), false, kind);
});

test("hand-worked: a line's first click is begun; a chain going on from its last line's end is not, so Undo takes that line", () => {
  assert.equal(shapeBegun(from("line", [3, 4]), chain), true, "in the open");
  assert.equal(shapeBegun(from("line", "a"), chain), true, "on an old corner: nothing drawn from it yet");
  assert.equal(shapeBegun(from("line", "c"), chain), false, "the end of the last line");
  assert.equal(shapeBegun(from("line", "b"), circleLast), true, "the last thing drawn is a circle, so this start is new");
  assert.equal(shapeBegun(from("tangent", "a"), chain), true);
  assert.equal(shapeBegun(from("tangent", "c"), chain), false);
  assert.equal(shapeBegun(from("line", "a"), null), true, "no sketch to ask");
});

test("dropping keeps the tool and its polygon's sides, and leaves nothing begun", () => {
  const polygon = { ...startTool("polygon", "s"), clicks: [[1, 1]], sides: 9 } as SketchTool;
  assert.equal(shapeBegun(polygon, chain), true);
  const dropped = dropBegun(polygon) as SketchTool & { sides: number };
  assert.deepEqual([dropped.kind, dropped.sides, shapeBegun(dropped, chain)], ["polygon", 9, false]);
  assert.deepEqual(dropBegun({ kind: "circle", sketch: "s", centre: [0, 0] }), startTool("circle", "s"));
});
