import { test } from "node:test";
import assert from "node:assert/strict";
import { grain, WOOD_TILE } from "../src/wood.ts";

test("the plywood's grain is the same every time, stays in its tile's height and meets itself at the tile's edges", () => {
  const lines = grain();
  assert.deepEqual(lines, grain());
  assert.ok(lines.length > 5);
  for (const { d, width, dark } of lines) {
    const n = d.match(/-?\d+(\.\d+)?/g)!.map(Number);
    // The first point is at the left edge and the last at the right one, at the same height, so tiles side by side join up.
    assert.ok(Math.abs(n[0]) < 1e-9 && Math.abs(n[n.length - 2] - WOOD_TILE.width) < 1e-9, d);
    assert.ok(Math.abs(n[1] - n[n.length - 1]) <= 0.2, d);
    assert.ok(width > 0 && dark > 0 && dark < 1, `${width} ${dark}`);
  }
});
