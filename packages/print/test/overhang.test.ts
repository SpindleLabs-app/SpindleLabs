// Overhangs that need supports (overhang.ts): hand-built STL meshes whose
// hanging area is worked out by hand, the 45° boundary at 0.9× and 1.1×,
// the hint's 5 mm² boundary at 0.9× and 1.1×, and bad input adding nothing.
import { test } from "node:test";
import assert from "node:assert/strict";
import { leansPast, MOST_ROUNDING, overhangArea, roundingTilt, supportsHint, OVERHANG_ANGLE, SUPPORTS_MIN_MM2 } from "../src/overhang.ts";
import { printCheck } from "../src/print-check.ts";

type P = [number, number, number];
/** A binary STL of `tris` (each three corners, in order), the stored normal left 0 (the code must not read it). */
function stl(tris: P[][], count = tris.length): Uint8Array {
  const out = new Uint8Array(84 + tris.length * 50);
  const v = new DataView(out.buffer);
  v.setUint32(80, count, true);
  tris.forEach((t, i) => t.flat().forEach((x, k) => v.setFloat32(84 + i * 50 + 12 + k * 4, x, true)));
  return out;
}
/** An axis-aligned box [x0,x1]×[y0,y1]×[z0,z1] as 12 triangles wound outward (right-hand rule). */
function box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): P[][] {
  const quad = (a: P, b: P, c: P, d: P): P[][] => [[a, b, c], [a, c, d]];
  return [
    ...quad([x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [x1, y0, z0]), // bottom, facing −z
    ...quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]), // top, +z
    ...quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]), // front, −y
    ...quad([x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]), // back, +y
    ...quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]), // left, −x
    ...quad([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]), // right, +x
  ];
}
/**
 * A 10 mm × 10 mm strip of underside, its lower edge along x at 5 mm up, leaning out from upright by `lean` degrees:
 * its far edge is 10 sin λ further out in +y and 10 cos λ higher, so λ = 90° is flat and λ = 0 upright. Wound so it
 * faces out and down (outward normal (0, cos λ, −sin λ)). 100 mm², with a floor triangle at z = 0 so it is off the plate.
 */
function strip(lean: number): Uint8Array {
  const r = (lean * Math.PI) / 180;
  const [dy, dz] = [10 * Math.sin(r), 10 * Math.cos(r)];
  const a: P = [0, 0, 5], b: P = [10, 0, 5], c: P = [10, dy, 5 + dz], d: P = [0, dy, 5 + dz];
  // (d−a)×(c−a) = (0,dy,dz)×(10,dy,dz) = (0, 10dz, −10dy): out and down, as wanted.
  return stl([[a, d, c], [a, c, b], [[50, 50, 0], [51, 50, 0], [50, 51, 0]]]);
}

test("a box on the plate hangs nowhere; lifted alone it still sits on the plate (its lowest point goes there)", () => {
  assert.equal(overhangArea([stl(box(0, 0, 0, 10, 10, 10))]), 0);
  assert.equal(overhangArea([stl(box(0, 0, 5, 10, 10, 15))]), 0);
});

test("a 30 × 30 mm plate held 10 mm up hangs by all of its underside but what rests on the column: 800 mm², worked by hand", () => {
  // The column (10 × 10 × 10) stands on the plate; the plate (30 × 30 × 2) sits on it as its own body. Its bottom
  // face, 30 × 30 = 900 mm², faces straight down 10 mm up, 10 × 10 = 100 mm² of it on the column (bug-reports #39);
  // the column's own faces are upright or on the plate or up. Sampled every half millimetre: within 1 %.
  const column = stl(box(10, 10, 0, 20, 20, 10));
  const plate = stl(box(0, 0, 10, 30, 30, 12));
  assert.ok(Math.abs(overhangArea([column, plate]) - 800) < 8);
  // Its files in either order: the same.
  assert.ok(Math.abs(overhangArea([plate, column]) - 800) < 8);
  // The plate alone in mid-air over a speck on the bed: all of it hangs.
  assert.ok(Math.abs(overhangArea([stl(box(100, 0, 0, 101, 1, 1)), plate]) - 900) < 1e-3);
});

test("the 45° boundary: a strip leaning 0.9 × 45° prints without, 1.1 × 45° needs support (100 mm²)", () => {
  assert.equal(OVERHANG_ANGLE, 45);
  assert.equal(overhangArea([strip(45 * 0.9)]), 0);
  assert.ok(Math.abs(overhangArea([strip(45 * 1.1)]) - 100) < 1e-2);
  // Flat (90°) hangs; upright (0°) never does.
  assert.ok(Math.abs(overhangArea([strip(90)]) - 100) < 1e-2);
  assert.equal(overhangArea([strip(0)]), 0);
  // A different angle moves the boundary: 49.5° hangs at 45° but not at 60°.
  assert.equal(overhangArea([strip(49.5)], 60), 0);
});

test("faces are oriented by their corners, never the stored normal: the same box wound inward hangs by its top", () => {
  // Every triangle reversed: the top (10 × 10 = 100 mm², 10 mm up) now faces down; the bottom faces up (and is on the plate anyway).
  const inward = box(0, 0, 0, 10, 10, 10).map(([a, b, c]) => [a, c, b]);
  assert.ok(Math.abs(overhangArea([stl(inward)]) - 100) < 1e-3);
});

test("bad input adds nothing and never throws", () => {
  assert.equal(overhangArea([]), 0);
  assert.equal(overhangArea([new Uint8Array(10)]), 0);
  // A count larger than the bytes hold reads only the triangles there.
  assert.equal(overhangArea([stl(box(0, 0, 0, 10, 10, 10), 1000)]), 0);
  // A corner that is not a number: that triangle skipped, the rest counted (the plate's 800 mm² stays).
  const plate = box(0, 0, 10, 30, 30, 12);
  const broken = [[[Number.NaN, 0, 20], [1, 0, 20], [0, 1, 19]] as P[], ...plate];
  assert.ok(Math.abs(overhangArea([stl(box(10, 10, 0, 20, 20, 10)), stl(broken)]) - 800) < 8);
  // A triangle with no area.
  assert.equal(overhangArea([stl([[[0, 0, 0], [1, 0, 0], [2, 0, 0]], [[0, 0, 5], [1, 0, 5], [2, 0, 5]]])]), 0);
  for (const angle of [Number.NaN, -1, 91]) assert.equal(overhangArea([strip(90)], angle), 0, String(angle));
});

test("the hint: recommended from 5 mm² (0.9× says not needed, 1.1× recommended), with the one switch that disagrees", () => {
  assert.equal(SUPPORTS_MIN_MM2, 5);
  const below = supportsHint(SUPPORTS_MIN_MM2 * 0.9, false)!;
  assert.equal(below.recommended, false);
  assert.equal(below.words, "Supports not needed: only a sliver hangs out more than 45°, small enough to print without.");
  assert.equal(below.flip, null);
  const above = supportsHint(SUPPORTS_MIN_MM2 * 1.1, false)!;
  assert.equal(above.recommended, true);
  assert.equal(above.words, "Supports recommended: part of it hangs out more than 45° with nothing under it.");
  assert.deepEqual(above.flip, { to: "normal", label: "Turn supports on" });
  // Supports already on and recommended: nothing to switch.
  assert.equal(supportsHint(900, true)!.flip, null);
  // Nothing hanging with supports on: offer to turn them off.
  assert.deepEqual(supportsHint(0, true), { recommended: false, words: "Supports not needed: nothing hangs out more than 45°.", flip: { to: "off", label: "Turn supports off" } });
  // Nothing known: no hint.
  for (const bad of [Number.NaN, -1, Number.POSITIVE_INFINITY]) assert.equal(supportsHint(bad, false), null, String(bad));
});

test("a face's rounding by hand: 2δ over its shortest height, never more than a degree (bug-reports #37)", () => {
  // Corners (0,0,100) (100,0,100) (0,100,100): the largest x, y and z are 100, so δ = 2⁻²⁴ · 100√3 = 1.03239e-5 mm. The
  // longest side is 100√2, twice the area 10,000, so the shortest height is 100/√2 = 70.7107 mm: 2δ / 70.7107 = 2.92002e-7.
  const c = [0, 0, 100, 100, 0, 100, 0, 100, 100];
  assert.ok(Math.abs(roundingTilt(c) - 2.92002e-7) < 1e-12, String(roundingTilt(c)));
  // A sliver (2 nm high) and a triangle with no area: at most a degree, never not a number.
  assert.equal(roundingTilt([0, 0, 100, 100, 0, 100, 50, 2e-6, 100]), (MOST_ROUNDING * Math.PI) / 180);
  assert.ok(Number.isFinite(roundingTilt([1, 1, 1, 1, 1, 1, 1, 1, 1])));
  assert.equal(roundingTilt([0, 0, 0, 0, 0, 0, 0, 0, 0]), 0);
  // The boundary: past 45° by 0.9 × that rounding is still 45°, by 1.1 × it is not.
  const nz = (over: number) => -Math.sin(Math.PI / 4 + over * roundingTilt(c));
  assert.equal(leansPast(nz(0.9), c, 45), false);
  assert.equal(leansPast(nz(1.1), c, 45), true);
  // The rule itself is not moved: a hundredth of a degree past it still hangs.
  assert.equal(leansPast(-Math.sin((45.01 * Math.PI) / 180), c, 45), true);
  assert.equal(leansPast(-1, c, 45), true, "a flat underside");
  assert.equal(leansPast(1, c, 45), false, "a top");
});

/** A square flare: side `a` up to height `b`, then exactly 45° out by `c` over a height of `c`, then 2 mm upright, turned `deg` and moved `dx`. */
function flare(a: number, b: number, c: number, deg: number, dx: number): P[][] {
  const [cos, sin] = [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)];
  const ring = (h: number, z: number): P[] => [[-h, -h], [h, -h], [h, h], [-h, h]].map(([x, y]) => [x * cos - y * sin + dx, x * sin + y * cos, z]);
  const rings = [ring(a / 2, 0), ring(a / 2, b), ring(a / 2 + c, b + c), ring(a / 2 + c, b + c + 2)];
  const out: P[][] = [];
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 4; j++) {
      const k = (j + 1) % 4;
      out.push([rings[i][j], rings[i][k], rings[i + 1][k]], [rings[i][j], rings[i + 1][k], rings[i + 1][j]]);
    }
  out.push([rings[0][0], rings[0][2], rings[0][1]], [rings[0][0], rings[0][3], rings[0][2]], [rings[3][0], rings[3][1], rings[3][2]], [rings[3][0], rings[3][2], rings[3][3]]);
  return out;
}

test("192 flares leaning exactly 45° ask for no supports, in the file's 32-bit numbers and on the print check's mesh; the same leaning 45.1° all do", () => {
  let hung = 0;
  let marked = 0;
  let steeper = 0;
  for (const a of [10, 20, 25.4, 33.3])
    for (const b of [2, 5, 7.3])
      for (const c of [1, 3, 5, 8.7])
        for (const deg of [0, 30])
          for (const dx of [0, 12.7]) {
            const tris = flare(a, b, c, deg, dx);
            if (overhangArea([stl(tris)]) > 0) hung++;
            const mesh = (t: P[][]) => ({ positions: t.flat(2), indices: t.flat().map((_, i) => i) });
            if (printCheck([mesh(tris)]).supportsArea > 0) marked++;
            // Squashed in z about the flare's foot by tan 45° / tan 45.1°, so it leans out 45.1°.
            const squash = 1 / Math.tan((45.1 * Math.PI) / 180);
            const flat = tris.map((t) => t.map(([x, y, z]): P => [x, y, z * squash]));
            if (overhangArea([stl(flat)]) > 0 && printCheck([mesh(flat)]).supportsArea > 0) steeper++;
          }
  assert.deepEqual({ hung, marked, steeper }, { hung: 0, marked: 0, steeper: 192 });
});

test("hand-worked (bug-reports #39): a body standing on another, uncombined, needs no supports", () => {
  const words = (files: Uint8Array[]) => supportsHint(overhangArea(files), false)!;
  const base = stl(box(0, 0, 0, 40, 40, 5));
  // The hunt's post, 10 × 10 × 20 on a 40 × 40 × 5 plate: its whole foot rests. And the same sunk 2 mm into the plate.
  for (const z of [5, 3]) assert.equal(overhangArea([base, stl(box(15, 15, z, 25, 25, 25))]), 0, `foot at ${z}`);
  assert.equal(words([base, stl(box(15, 15, 5, 25, 25, 25))]).recommended, false);
  // A 20 × 20 post half off the plate's edge: 20 × 10 = 200 mm² hangs.
  const half = overhangArea([base, stl(box(30, 10, 5, 50, 30, 25))]);
  assert.ok(Math.abs(half - 200) < 4, String(half));
  assert.equal(words([base, stl(box(30, 10, 5, 50, 30, 25))]).recommended, true);
  // Held 0.1 mm over it (past TOUCH_MM, 0.05) nothing rests.
  assert.ok(Math.abs(overhangArea([base, stl(box(15, 15, 5.1, 25, 25, 25))]) - 100) < 1e-3);
});

test("a face's rounding by hand, no two coordinates alike", () => {
  // Corners (1, 2, 4) (3, −5, 6) (−7, 8, 20). The largest are 7, 8 and 20, so δ = 2⁻²⁴ · √(49 + 64 + 400) = 2⁻²⁴ · √513.
  // Sides from the first: u = (2, −7, 2), v = (−8, 6, 16), v − u = (−10, 13, 14): longest √(100 + 169 + 196) = √465.
  // u × v = (−7·16 − 2·6, 2·−8 − 2·16, 2·6 − (−7)(−8)) = (−124, −48, −44), twice the area √(15376 + 2304 + 1936) = √19616.
  const want = (2 * 2 ** -24 * Math.sqrt(513) * Math.sqrt(465)) / Math.sqrt(19616);
  const at = (...c: number[]) => assert.ok(Math.abs(roundingTilt(c) / want - 1) < 1e-14, `${c}: ${roundingTilt(c)} not ${want}`);
  // The same triangle whichever corner comes first, and mirrored: each coordinate read from its own corner.
  at(1, 2, 4, 3, -5, 6, -7, 8, 20);
  at(3, -5, 6, -7, 8, 20, 1, 2, 4);
  at(-7, 8, 20, 1, 2, 4, 3, -5, 6);
  at(-1, 2, 4, -3, -5, 6, 7, 8, 20);
});
