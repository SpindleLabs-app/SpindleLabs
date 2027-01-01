// The print preview's travel lines (print-view.ts's travelPieces): which
// nozzle moves are drawn as travel and how many the clock has passed,
// worked by hand on a short file.
import { test } from "node:test";
import assert from "node:assert/strict";
import { playback } from "@fission/core";
import { beadGeometry, boxEdges, LOOK_RADIUS_MM, lookFraming, travelPieces } from "../src/print-view.ts";

const A = Math.PI * 0.875 * 0.875;
const line = 0.8 / A;
// From the origin: a lift to 0.2 (travel), a 10 mm line, a retraction (goes nowhere), a hop across to (10, 10) (travel),
// a line back to (0, 10). Pieces 0 to 4.
const FILE = ["G90", "M82", "G92 E0", "G1 Z0.2 F600", ";TYPE:Outer wall", `G1 X10 Y0 E${line} F1200`, `G1 E${line - 0.1}`, "G0 X10 Y10", `G1 X0 Y10 E${2 * line}`].join("\n");

test("hand-worked: travel pieces are the moves laying nothing that go somewhere, counted in order", () => {
  const p = playback(FILE);
  assert.equal(p.count, 5);
  assert.deepEqual([...p.plastic], [0, 1, 0, 0, 1]);
  const t = travelPieces(p);
  // The lift and the hop; the retraction stays put, so it is not a line.
  assert.equal(t.count, 2);
  assert.deepEqual([...t.positions], [0, 0, 0, 0, 0, 0.2, 10, 0, 0.2, 10, 10, 0.2].map(Math.fround));
  // Before piece 0 none; the lift (piece 0) is done before piece 1; the hop is piece 3, done before piece 4.
  assert.deepEqual([...t.before], [0, 1, 1, 1, 2, 2]);
});

test("hand-worked: a box's outline is its 12 edges, 4 along each axis, each once", () => {
  // A 1 × 2 × 4 box at (10, 20, 30): four edges of each length, 4 × (1 + 2 + 4) = 28 mm in all.
  const e = boxEdges({ min: [10, 20, 30], max: [11, 22, 34] });
  const edges = Array.from({ length: e.length / 6 }, (_, i) => e.slice(6 * i, 6 * i + 6));
  assert.deepEqual(edges.map((p) => Math.hypot(p[3] - p[0], p[4] - p[1], p[5] - p[2])).sort(), [1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4]);
  assert.equal(new Set(edges.map(String)).size, 12);
  for (const p of edges) for (let k = 0; k < 6; k++) assert.ok([[10, 11], [20, 22], [30, 34]][k % 3].includes(p[k]));
});

test("hand-worked: looking at a box frames it in the part of the view no card covers", () => {
  // A 90° field of view: the view's half height is its distance, so a sphere of radius r just fits at r / sin 45° = r√2.
  const near = (got: number, want: number) => assert.ok(Math.abs(got - want) < 1e-9, `${got} for ${want}`);
  const view = { width: 800, height: 600 };
  // 24 × 32 × 0 has the diagonal 40, r = 20; its middle is (12, 16, 5).
  const box = { min: [0, 0, 5] as [number, number, number], max: [24, 32, 5] as [number, number, number] };
  const whole = lookFraming(box, view, 90);
  assert.deepEqual([whole.centre, whole.shift], [[12, 16, 5], [0, 0]]);
  near(whole.distance, 20 * Math.SQRT2);
  // Free: x 200 to 800, y 100 to 400, 300 px high, half the view: slope ½, sin(atan ½) = 1/√5, so 20√5 off. Its middle (500, 250) is 100 right of and 50 above the view's (400, 300).
  const part = lookFraming(box, view, 90, { left: 200, top: 100, width: 600, height: 300 });
  near(part.distance, 20 * Math.sqrt(5));
  assert.deepEqual(part.shift, [100, -50]);
  // A tiny support is seen with the part round it: LOOK_RADIUS_MM (12). A free part too thin to use: the whole view.
  assert.equal(LOOK_RADIUS_MM, 12);
  near(lookFraming({ min: [0, 0, 0], max: [0.5, 0.5, 1] }, view, 90, { left: 0, top: 0, width: 800, height: 39 }).distance, 12 * Math.SQRT2);
});

test("a file with no moves has no travel", () => {
  const t = travelPieces(playback(""));
  assert.equal(t.count, 0);
  assert.deepEqual([...t.before], [0]);
});

test("hand-worked: a strand is exactly as wide and tall as its line, its top at the line's height, and closed", () => {
  // The unit strand is scaled by (length + width, width, height): so it must span x and y from −½ to ½ and z from −1
  // to 0, no less (a strand drawn 4 % thin would undo the width check of H2c2) and no more.
  for (const n of [8, 12]) {
    const g = beadGeometry(n);
    g.computeBoundingBox();
    const b = g.boundingBox!;
    const near = (a: number, e: number) => assert.ok(Math.abs(a - e) < 1e-6, `${a} vs ${e} (n ${n})`);
    near(b.min.x, -0.5);
    near(b.max.x, 0.5);
    near(b.min.y, -0.5);
    near(b.max.y, 0.5);
    near(b.min.z, -1);
    near(b.max.z, 0);
    // The top is flat, not a point: two corners at z 0, as wide as half-way round the squircle from the side, so it lies
    // on a layer above without a gap. With 8 points, the top two sit at 67.5° and 112.5°.
    const pos = g.getAttribute("position");
    const top = new Set<string>();
    for (let i = 0; i < pos.count; i++) if (Math.abs(pos.getZ(i)) < 1e-9) top.add(pos.getY(i).toFixed(6));
    assert.equal(top.size, 2);
    // Closed: every edge of every triangle is shared by exactly two triangles (welding equal positions).
    const key = (i: number) => [pos.getX(i), pos.getY(i), pos.getZ(i)].map((v) => v.toFixed(6)).join();
    const edges = new Map<string, number>();
    const idx = g.getIndex()!;
    for (let t = 0; t < idx.count; t += 3)
      for (let e = 0; e < 3; e++) {
        const [a, c] = [key(idx.getX(t + e)), key(idx.getX(t + ((e + 1) % 3)))].sort();
        edges.set(`${a}|${c}`, (edges.get(`${a}|${c}`) ?? 0) + 1);
      }
    for (const [e, k] of edges) assert.equal(k, 2, `edge ${e} used ${k} times (n ${n})`);
    // Every normal is a unit vector pointing out of the strand (away from its centre line at z −½).
    const nor = g.getAttribute("normal");
    for (let i = 0; i < pos.count; i++) {
      near(Math.hypot(nor.getX(i), nor.getY(i), nor.getZ(i)), 1);
      assert.ok(nor.getX(i) * pos.getX(i) + nor.getY(i) * pos.getY(i) + nor.getZ(i) * (pos.getZ(i) + 0.5) > 0);
    }
  }
});
