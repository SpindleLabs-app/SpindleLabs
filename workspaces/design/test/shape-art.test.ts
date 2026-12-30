import { test } from "node:test";
import assert from "node:assert/strict";
import { onPage, pulledUp, sideShade } from "../src/shape-art.ts";

test("hand-worked: the slanted view puts x down to the right, y down to the left and z straight up", () => {
  const near = (got: readonly [number, number], want: [number, number]) => got.forEach((v, i) => assert.ok(Math.abs(v - want[i]) < 1e-9, `${got} vs ${want}`));
  // x and y run 30° below level: 2 along x is 2 cos 30° = √3 across and 2 sin 30° = 1 down.
  near(onPage(2, 0, 0), [Math.sqrt(3), 1]);
  near(onPage(0, 2, 0), [-Math.sqrt(3), 1]);
  near(onPage(0, 0, 5), [0, -5]);
});

test("hand-worked: a side facing the light is brighter than one facing away, and a square pulled up shows its two near sides and its top", () => {
  // 0.4 + 0.22 (ny − nx): facing +y 0.62, facing +x 0.18.
  assert.ok(Math.abs(sideShade(0, 1) - 0.62) < 1e-9 && Math.abs(sideShade(1, 0) - 0.18) < 1e-9);
  const pieces = pulledUp([[0, 0], [4, 0], [4, 4], [0, 4]], 3);
  assert.equal(pieces.length, 3);
});
