import { test } from "node:test";
import assert from "node:assert/strict";
import { footprint, GRID_MAJOR, GRID_REACH, GRID_STEP, gridLines, groundFade, lineStrength, SHADOW_ROOM } from "../src/stage.ts";

const near = (a: number, b: number, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} vs ${b}`);

test("hand-worked: the ground fades from 1 at the middle to nothing at its reach", () => {
  assert.equal(groundFade(0), 1);
  // Half way out: (1 − 0.25)² = 0.5625.
  near(groundFade(GRID_REACH / 2), 0.5625);
  assert.equal(groundFade(GRID_REACH), 0);
  assert.equal(groundFade(GRID_REACH * 9), 0, "never comes back further out");
});

test("hand-worked: the middle lines are the strongest, then every 50 mm, then the rest", () => {
  assert.deepEqual([0, 10, 40, 50, -50, 100, -30].map(lineStrength), [1, 0.45, 0.45, 0.9, 0.9, 0.9, 0.45]);
  assert.equal(GRID_MAJOR % GRID_STEP, 0);
});

test("the grid's lines stay inside a round ground, on it, and its middle pair has its own colour", () => {
  const { points, colours } = gridLines(0xff0000, 0x0000ff);
  assert.equal(points.length / 3, colours.length / 4);
  const at = new Set<number>();
  for (let i = 0; i < points.length / 3; i++) {
    const [x, y, z] = points.slice(3 * i, 3 * i + 3);
    assert.equal(z, 0);
    assert.ok(Math.hypot(x, y) <= GRID_REACH + 1e-3, `${x}, ${y}`);
    const red = colours[4 * i] > 0.5;
    if (red) assert.ok(x === 0 || y === 0, `red only on the middle lines: ${x}, ${y}`);
    for (const v of [x, y]) if (v % GRID_STEP === 0) at.add(v);
  }
  // From −290 to 290 every 10: 59 places for a line.
  assert.equal([...at].filter((v) => Math.abs(v) < GRID_REACH).length, 59);
});

test("hand-worked: a part's shadow lies under its middle, half as wide again, and fades as the part lifts off", () => {
  // A 40 × 30 × 20 box from (10, −10, 0): middle (30, 5), half its longer side 20, with room 20 × 1.5 = 30.
  const box = (z: number) => [10, -10, z, 50, 20, z + 20];
  assert.equal(SHADOW_ROOM, 1.5);
  assert.deepEqual(footprint(box(0)), { x: 30, y: 5, half: 30, strength: 1 });
  // 10 mm up, a quarter of its 40 mm: 0.75. 40 up: none. Partly under the ground: whole. Wholly under it: none.
  near(footprint(box(10))!.strength, 0.75);
  assert.equal(footprint(box(40))!.strength, 0);
  assert.equal(footprint(box(-5))!.strength, 1);
  assert.equal(footprint(box(-20))!.strength, 0);
  // Nothing, a point, a broken number: no shadow.
  assert.equal(footprint([]), null);
  assert.equal(footprint([1, 1, 1, 1, 1, 5]), null);
  assert.equal(footprint([0, 0, 0, Infinity, 1, 1]), null);
});
