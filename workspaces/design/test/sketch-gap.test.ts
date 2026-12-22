// An open outline said in plain numbers, and its small gap found (src/sketch-gap.ts, Ben 2026-12-22). By hand, on the
// real kernel's own words, and seeded random against a slow search.
import { test } from "node:test";
import assert from "node:assert/strict";
import { nodeKernel } from "../../../packages/testing/src/node-kernel.ts";
import type { Sketch } from "../src/document.ts";
import { gapLabel, gapLook, outlineGap, plainNumbers } from "../src/sketch-gap.ts";
import { askOutline } from "../src/sketch.ts";

type XY = readonly [number, number];
/** Lines each with its own two points, so any two may be apart. */
const lines = (...ls: [XY, XY][]): Sketch =>
  ({ points: ls.flatMap(([a, b], i) => [{ id: `a${i}`, x: a[0], y: a[1] }, { id: `b${i}`, x: b[0], y: b[1] }]), curves: ls.map((_, i) => ({ id: `l${i}`, kind: "line", start: `a${i}`, end: `b${i}` })), constraints: [] }) as unknown as Sketch;

test("hand-worked: numbers of more than three decimals are rounded to three, the rest left as they are", () => {
  assert.equal(plainNumbers("the end at (-196.48230874518342, 31.120000000000005) is not joined"), "the end at (-196.482, 31.12) is not joined");
  assert.equal(plainNumbers("3 ends meet at (10, 0.125)"), "3 ends meet at (10, 0.125)");
  assert.equal(plainNumbers("(-0.0000004, 1.2345e-7)"), "(0, 0)");
});

test("the real kernel's words for a gap, rounded", async () => {
  const got = await askOutline(nodeKernel(), { lines: [{ a: [0, 0], b: [10, 0] }, { a: [10, 0], b: [10, 10] }, { a: [10, 10], b: [0.12345678912, 0.0987654321] }], circles: [], arcs: [] } as never);
  assert.ok("open" in got);
  assert.equal(got.open, "the end at (0, 0) is not joined to another line or arc");
  const other = await askOutline(nodeKernel(), { lines: [{ a: [0.12345678912, 0.0987654321], b: [10, 0] }], circles: [], arcs: [] } as never);
  assert.ok("open" in other);
  assert.equal(other.open, "the end at (0.123, 0.099) is not joined to another line or arc");
});

test("hand-worked: a square's corner open by 0.3 and 0.4 mm is a 0.5 mm gap; closed, half drawn or wide open there is none", () => {
  const square = (end: XY) => lines([[0, 0], [20, 0]], [[20, 0], [20, 20]], [[20, 20], [0, 20]], [[0, 20], end]);
  const gap = outlineGap(square([0.3, 0.4]))!;
  assert.ok(Math.abs(gap.mm - 0.5) < 1e-12);
  assert.equal(gapLabel(gap), "Show the 0.5 mm gap");
  const look = gapLook(gap);
  assert.ok(Math.abs(look.at[0] - 0.15) < 1e-12 && Math.abs(look.at[1] - 0.2) < 1e-12 && Math.abs(look.size - 2.5) < 1e-12);
  assert.equal(outlineGap(square([0, 0])), null);
  // Two sides of it: 28.3 mm between their ends, as wide as the drawing itself.
  assert.equal(outlineGap(lines([[0, 0], [20, 0]], [[20, 0], [20, 20]])), null);
  // A tenth of the drawing's 28.3 mm: 2.8 mm is offered, 2.9 is not.
  assert.notEqual(outlineGap(square([0, 2.8])), null);
  assert.equal(outlineGap(square([0, 2.9])), null);
  assert.equal(outlineGap(lines()), null, "nothing drawn");
  assert.equal(outlineGap(lines([[0, 0], [5, 0]])), null, "one line's own two ends are no gap");
  // A construction line is no part of the outline: its end near a corner is no gap.
  const s = square([0, 0]);
  const extra = lines([[0.1, 0.1], [9, 9]]);
  assert.equal(outlineGap({ ...s, points: [...s.points, ...extra.points.map((p) => ({ ...p, id: `x${p.id}` }))], curves: [...s.curves, { id: "x", kind: "line", start: "xa0", end: "xb0", construction: true } as Sketch["curves"][number]] }), null);
});

test("seeded random: a many-sided outline with one corner opened has that gap; closed it has none", () => {
  let seed = 42;
  const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (let n = 0; n < 200; n++) {
    const sides = 3 + Math.floor(rnd() * 9);
    const at = Array.from({ length: sides }, (_, i): XY => [50 * Math.cos((2 * Math.PI * i) / sides) * (0.8 + 0.2 * rnd()), 50 * Math.sin((2 * Math.PI * i) / sides) * (0.8 + 0.2 * rnd())]);
    const ring = at.map((p, i): [XY, XY] => [p, at[(i + 1) % sides]]);
    assert.equal(outlineGap(lines(...ring)), null, `case ${n}`);
    const k = Math.floor(rnd() * sides);
    const [turn, mm] = [rnd() * 2 * Math.PI, 0.001 + rnd() * 5];
    const moved: XY = [ring[k][1][0] + mm * Math.cos(turn), ring[k][1][1] + mm * Math.sin(turn)];
    const gap = outlineGap(lines(...ring.map((l, i): [XY, XY] => (i === k ? [l[0], moved] : l))));
    assert.ok(gap !== null && Math.abs(gap.mm - mm) < 1e-9, `case ${n}: ${gap?.mm}, not ${mm}`);
  }
});
