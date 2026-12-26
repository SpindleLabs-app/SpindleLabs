// Bug-reports #75 M2-6 in the timeline model: an edit to an earlier Combine
// cuts a body in two, and the Duplicates and Combines after it that were
// given the whole body work on both parts, as a Move does since SL #583.
// Every volume and height worked out by hand from the boxes' corners.

import { test } from "node:test";
import assert from "node:assert/strict";
import { applyOp, bodiesNow, createModel, rebuild, takeIn, type ConcreteOp, type ModelBody, type TimelineModel } from "../src/timeline-model.ts";

/** The edits made, each taken in as the sessions take it in after every rebuild. */
function run(m: TimelineModel, ...ops: ConcreteOp[]) {
  for (const op of ops) {
    assert.equal(applyOp(m, op).kind, "done", op.op);
    m.doc = takeIn(m.doc);
  }
}
/** Each body as "volume at the lowest corner of its edges' middles", sorted. */
const at = (b: ModelBody) => `${Math.round(b.volume)} x ${Math.min(...b.edges.map((e) => e.centroid[0]))} z ${Math.min(...b.edges.map((e) => e.centroid[2]))}`;
const all = (m: TimelineModel) => bodiesNow(rebuild(m.doc).results).map(at).sort();

/** A bar 100 × 20 × 10 (item-1) with its end cut off at x 95 by a tool 10 wide (item-2, moved by item-3, kept), by item-4: 95 × 20 × 10 = 19,000. */
function endCut(): TimelineModel {
  const m = createModel();
  run(
    m,
    { op: "add-preset", kind: "box", sizes: [100, 20, 10] },
    { op: "add-preset", kind: "box", sizes: [10, 40, 20] },
    { op: "add-move", bodies: ["item-2"], shift: [95, -10, -5], turnZ: 0, pivot: [0, 0] },
    { op: "add-combine", target: "item-1", tool: "item-2", operation: "cut", keep: true },
  );
  return m;
}
/** The tool slid to x 30..40: x 0..30 (6,000) and x 40..100 (12,000) are left. */
const through: ConcreteOp = { op: "set-move", item: "item-3", shift: [30, -10, -5], turnZ: 0, pivot: [0, 0] };
const back: ConcreteOp = { op: "set-move", item: "item-3", shift: [95, -10, -5], turnZ: 0, pivot: [0, 0] };
/** The tool itself, 10 × 40 × 20 = 8,000 at z −5. */
const TOOL = "8000 x 30 z -5";

test("a Duplicate copies both parts, a Duplicate and a Move of the copy take both of its parts, and slid back all is as it was", () => {
  const m = endCut();
  run(m, { op: "add-duplicate", body: "item-1" }, { op: "add-duplicate", body: "item-5" }, { op: "add-move", bodies: ["item-5"], shift: [0, 0, 50], turnZ: 0, pivot: [0, 0] });
  const before = all(m);
  assert.deepEqual(before, ["19000 x 0 z 0", "19000 x 0 z 0", "19000 x 0 z 50", "8000 x 95 z -5"]);
  run(m, through);
  const parts = (z: number) => [`12000 x 40 z ${z}`, `6000 x 0 z ${z}`];
  assert.deepEqual(all(m), [...parts(0), ...parts(0), ...parts(50), TOOL].sort());
  run(m, back);
  assert.deepEqual(all(m), before);
  run(m, through);
  assert.deepEqual(all(m), [...parts(0), ...parts(0), ...parts(50), TOOL].sort(), "and again, from the parts it holds");
});

test("a part there when the Duplicate is made is not taken", () => {
  const m = endCut();
  run(m, through, { op: "add-duplicate", body: "item-1" });
  assert.deepEqual(all(m), ["12000 x 40 z 0", "6000 x 0 z 0", "6000 x 0 z 0", TOOL].sort());
});

test("a Combine works on every part of its target and of its tool", () => {
  // A slab 100 × 20 × 4 at z 8..12: 2 deep into the bar.
  const slab = (operation: "join" | "cut" | "intersect", barIsTool: boolean) => {
    const m = endCut();
    run(m, { op: "add-preset", kind: "box", sizes: [100, 20, 4] }, { op: "add-move", bodies: ["item-5"], shift: [0, 0, 8], turnZ: 0, pivot: [0, 0] });
    run(m, { op: "add-combine", target: barIsTool ? "item-5" : "item-1", tool: barIsTool ? "item-1" : "item-5", operation, keep: false }, through);
    return all(m);
  };
  // Cut: 30 × 20 × 8 = 4,800 and 60 × 20 × 8 = 9,600.
  assert.deepEqual(slab("cut", false), ["4800 x 0 z 0", TOOL, "9600 x 40 z 0"].sort());
  // Shared: 30 × 20 × 2 = 1,200 and 60 × 20 × 2 = 2,400, whichever is the tool.
  const shared = ["1200 x 0 z 8", "2400 x 40 z 8", TOOL].sort();
  assert.deepEqual(slab("intersect", false), shared);
  assert.deepEqual(slab("intersect", true), shared);
  // Joined: 18,000 + 100 × 20 × 4 − 3,600 = 22,400, one body again.
  assert.deepEqual(slab("join", false), ["22400 x 0 z 0", TOOL].sort());
  assert.deepEqual(slab("join", true), ["22400 x 0 z 0", TOOL].sort());
  // The slab less both parts: 8,000 − 3,600 = 4,400.
  assert.deepEqual(slab("cut", true), ["4400 x 0 z 8", TOOL].sort());
});

test("both bodies in parts, each part meeting one of the other's: both are kept, and copied after", () => {
  const m = endCut();
  run(m, { op: "add-preset", kind: "box", sizes: [100, 10, 10] }, { op: "add-combine", target: "item-5", tool: "item-2", operation: "cut", keep: true });
  run(m, { op: "add-combine", target: "item-1", tool: "item-5", operation: "intersect", keep: false }, { op: "add-duplicate", body: "item-1" }, through);
  // 30 × 10 × 10 = 3,000 and 60 × 10 × 10 = 6,000, each twice.
  assert.deepEqual(all(m), ["3000 x 0 z 0", "3000 x 0 z 0", "6000 x 40 z 0", "6000 x 40 z 0", TOOL].sort());
});
