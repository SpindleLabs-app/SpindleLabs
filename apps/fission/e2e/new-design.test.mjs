// File > New lets go of what TestLab and LaserLab kept for the old design (src/new-design.ts), each case by hand.
import { test } from "node:test";
import assert from "node:assert/strict";
import { letGoOfOldDesign } from "../src/new-design.ts";

test("the studies go, the laser's per-part entries go, the bed and the other workspaces stay", () => {
  const laser = { version: 4, bed: { width: 1400, height: 900 }, gap: 3, thickness: 6, off: ["feature-1"], placed: { "feature-1": { x: 5, y: 6 } }, ops: { "feature-1": "score" } };
  const before = structuredClone(laser);
  const image = { layers: [1] };
  const w = { design: { nextId: 9 }, simulate: { studies: [{ id: "study-1" }] }, laser, image };
  letGoOfOldDesign(w);
  assert.deepEqual(w, { design: { nextId: 9 }, laser: { version: 4, bed: { width: 1400, height: 900 }, gap: 3, thickness: 6, off: [], placed: {}, ops: {} }, image: { layers: [1] } });
  assert.deepEqual(laser, before, "the old laser data, which an Undo step may hold, is untouched");
});

test("nothing set up: nothing is made; older laser data gains no keys; data that isn't an object is left alone", () => {
  const none = { design: {} };
  letGoOfOldDesign(none);
  assert.deepEqual(none, { design: {} });
  const old = { laser: { version: 1, bed: { width: 300, height: 200 }, gap: 2, thickness: 3, off: ["feature-2"] } };
  letGoOfOldDesign(old);
  assert.deepEqual(old, { laser: { version: 1, bed: { width: 300, height: 200 }, gap: 2, thickness: 3, off: [] } });
  for (const odd of [null, "text", [1]]) {
    const w = { laser: odd };
    letGoOfOldDesign(w);
    assert.deepEqual(w, { laser: odd });
  }
});
