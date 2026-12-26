// The probe (probe.ts, H5a): readings worked by hand (a bar held at 100 °C and 20 °C at its ends, a stressed triangle,
// a bend that cancels), ties on a shared side and on a corner, a tap off the surface, the bent part as drawn against
// the part as it is, the sharp-spot distance at 0.9× and 1.1× (exactly at it is near), the words, and the patent
// rule's word list. Planted breaks this must catch: the weights swapped (the stressed triangle), the distance doubled
// (1.1× must not be near), probes not cleared on an edit (test/page.test.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import type { HeatTestResult, StressTestResult } from "@fission/core";
import {
  bendReading,
  heatReading,
  MOST_PROBES,
  NEAR_SHARP,
  NEAR_SHARP_WHY,
  nearSharpSpot,
  PROBE_HINT,
  STRESS_PROBE_HINT,
  probeNearSharp,
  probeOn,
  probeShown,
  readingWords,
  stressReading,
  withProbe,
  type Probe,
} from "../src/probe.ts";
import { sharpSpotsOf, stressAt, type SharpSpots } from "../src/sharp-spots.ts";
import { SUGGESTS } from "./shape-words.ts";

const close = (got: number, want: number, tol = 1e-12) => assert.ok(Math.abs(got - want) <= tol, `${got} is not ${want}`);

/**
 * The top face (z = 0) of a bar 100 mm long along x and 10 mm wide: two triangles over its four corners, the end at
 * x = 0 held at 100 °C and the end at x = 100 at 20 °C.
 */
function bar(): Pick<HeatTestResult, "points" | "triangles" | "temperature"> {
  return {
    points: [0, 0, 0, 100, 0, 0, 100, 10, 0, 0, 10, 0],
    triangles: [0, 1, 2, 0, 2, 3],
    temperature: [100, 20, 20, 100],
  };
}

test("hand-worked: the bar held at 100 °C and 20 °C, read a quarter along, is at 80 °C", () => {
  // Steady heat along a bar held at its ends: T = 100 − 80·x/L. At x = L/4 = 25 mm: 100 − 80/4 = 80 °C. The colour map's
  // reading is linear across each triangle, so it is exact for a field linear in x (as tet10's is, exactly).
  const b = bar();
  const p = probeOn(b, 0, [25, 5, 0], 1)!;
  close(heatReading(b, p), 80);
  assert.equal(readingWords("heat", heatReading(b, p)), "80 °C");
  // And on the other triangle, at three quarters: 100 − 80·0.75 = 40 °C.
  close(heatReading(b, probeOn(b, 0, [75, 9, 0], 2)!), 40);
});

test("a tap off the surface reads the nearest surface point: 3 mm above the bar's quarter is still 80 °C, at the point below it", () => {
  const b = bar();
  const p = probeOn(b, 0, [25, 5, 3], 1)!;
  close(heatReading(b, p), 80);
  p.point.forEach((x, k) => close(x, [25, 5, 0][k]));
  close(p.nearest.gap, 3);
});

/** One triangle, (0,0,0), (10,0,0), (0,10,0), its corners stressed 0, 10 and 20 MPa. */
const stressed = { points: [0, 0, 0, 10, 0, 0, 0, 10, 0], triangles: [0, 1, 2], vonMises: [0, 10, 20], displacement: [0, 0, 0, 0, 0, 0, 0, 0, 0] };

test("hand-worked: the stress at (2, 3, 0) on a triangle stressed 0, 10 and 20 MPa at its corners is 8 MPa", () => {
  // (2, 3) is 0.2 of the way along x and 0.3 along y from the first corner: weights 1 − 0.2 − 0.3 = 0.5, 0.2, 0.3.
  // So 0.5·0 + 0.2·10 + 0.3·20 = 2 + 6 = 8 MPa. (The last two weights swapped would give 0.3·10 + 0.2·20 = 7: caught.)
  const p = probeOn(stressed, 1, [2, 3, 0], 1)!;
  close(stressReading(stressed, p), 8);
  assert.deepEqual(p.nearest.weights.map((w) => Number(w.toFixed(12))), [0.5, 0.2, 0.3]);
  // The same as the colour map's own reading (sharp-spots.ts stressAt), which this shares: a self-check, not the proof.
  close(stressReading(stressed, p), stressAt(stressed, [2, 3, 0])!);
  assert.equal(readingWords("stress", 8), "8 MPa");
});

test("ties: exactly on the side two triangles share both give the same reading; exactly on a corner reads the corner's own number", () => {
  const b = bar();
  // The side from (0,0,0) to (100,10,0) is in both triangles; its middle (50, 5, 0) is half-way between 100 and 20 °C:
  // 60 °C, whichever triangle is used. The first one wins the tie.
  const p = probeOn(b, 0, [50, 5, 0], 1)!;
  close(heatReading(b, p), 60);
  assert.equal(p.nearest.triangle, 0);
  // Reading the second triangle at that spot by hand gives the same 60 °C.
  close(heatReading(b, { ...p, nearest: { triangle: 1, corners: [0, 2, 3], weights: [0.5, 0.5, 0], gap: 0 } }), 60);
  // A corner: its own number exactly.
  assert.equal(heatReading(b, probeOn(b, 0, [100, 10, 0], 2)!), 20);
  assert.equal(stressReading(stressed, probeOn(stressed, 1, [0, 10, 0], 3)!), 20);
});

test("hand-worked: the bend read is the length of the weighted bend, so two corners moving opposite ways read 0 half-way", () => {
  // Corners (0,0,0) moving +1 mm along x and (10,0,0) moving −1 mm; half-way along the side between them the weighted
  // bend is 0.5·(+1) + 0.5·(−1) = 0 mm (the average of the lengths would wrongly say 1 mm).
  const answer = { ...stressed, displacement: [1, 0, 0, -1, 0, 0, 0, 0, 0] };
  close(bendReading(answer, probeOn(answer, 0, [5, 0, 0], 1)!), 0);
  // At (0, 0, 0) itself: 1 mm. A 3-4-5 bend at one corner (3 along x, 4 along y), read there: 5 mm.
  close(bendReading(answer, probeOn(answer, 0, [0, 0, 0], 2)!), 1);
  const tilted = { ...stressed, displacement: [3, 4, 0, 0, 0, 0, 0, 0, 0] };
  close(bendReading(tilted, probeOn(tilted, 0, [0, 0, 0], 3)!), 5);
  assert.equal(readingWords("bend", 0.31), "0.31 mm");
});

test("the part drawn bent: the tap is found on the bent surface, its label sits there, its spot on the part is unbent", () => {
  // Every corner moves 0.1 mm up z, drawn 10 times bigger: the drawn triangle is at z = 1. A tap at (2, 3, 1) is on it.
  const answer = { ...stressed, displacement: [0, 0, 0.1, 0, 0, 0.1, 0, 0, 0.1] };
  const p = probeOn(answer, 10, [2, 3, 1], 1)!;
  close(p.nearest.gap, 0);
  p.at.forEach((x, k) => close(x, [2, 3, 1][k]));
  p.point.forEach((x, k) => close(x, [2, 3, 0][k]));
  close(stressReading(answer, p), 8);
});

test("no surface, or a tap that is not three real numbers, reads nothing", () => {
  assert.equal(probeOn({ points: [], triangles: [] }, 0, [0, 0, 0], 1), null);
  assert.equal(probeOn(bar(), 0, [NaN, 0, 0], 1), null);
  assert.equal(probeOn(bar(), 0, [0, Infinity, 0], 1), null);
});

test("near a sharp spot at 0.9× and 1.1× of the distance, from a held point, a held triangle and an inside-corner side; exactly at it is near", () => {
  const d = 2;
  const point: SharpSpots = { held: [[0, 0, 0]], heldTriangles: [], corners: [] };
  assert.equal(nearSharpSpot(point, [0.9 * d, 0, 0], d), true);
  assert.equal(nearSharpSpot(point, [1.1 * d, 0, 0], d), false);
  assert.equal(nearSharpSpot(point, [0, d, 0], d), true, "exactly at the distance counts as near");
  // A held triangle in z = 0; a point above its middle: its distance is its height.
  const tri: SharpSpots = { held: [], heldTriangles: [[[0, 0, 0], [10, 0, 0], [0, 10, 0]]], corners: [] };
  assert.equal(nearSharpSpot(tri, [2, 2, 0.9 * d], d), true);
  assert.equal(nearSharpSpot(tri, [2, 2, 1.1 * d], d), false);
  // An inside-corner side along x from 0 to 10: a point beside its middle, distance across.
  const side: SharpSpots = { held: [], heldTriangles: [], corners: [[[0, 0, 0], [10, 0, 0]]] };
  assert.equal(nearSharpSpot(side, [5, 0.9 * d, 0], d), true);
  assert.equal(nearSharpSpot(side, [5, 1.1 * d, 0], d), false);
  // A distance that is not a positive number is never near.
  assert.equal(nearSharpSpot(point, [0, 0, 0], 0), false);
  assert.equal(nearSharpSpot(point, [0, 0, 0], NaN), false);
});

test("a stress probe is near a sharp spot within one element of its own mesh (the answer's size), at 0.9× and 1.1×", () => {
  // A strip along x from 0 to 10 whose corners at x = 0 are held (they don't move); elements 1 mm.
  const answer: Pick<StressTestResult, "points" | "triangles" | "triangleFaces" | "displacement" | "vonMises" | "size"> = {
    points: [0, 0, 0, 10, 0, 0, 10, 1, 0, 0, 1, 0],
    triangles: [0, 1, 2, 0, 2, 3],
    triangleFaces: [0, 0],
    displacement: [0, 0, 0, 0.1, 0, 0, 0.1, 0, 0, 0, 0, 0],
    vonMises: [30, 10, 10, 30],
    size: 1,
  };
  const at = (x: number) => probeOn(answer, 0, [x, 0.5, 0], 1)!;
  // The held points are (0,0,0) and (0,1,0), and no triangle is held (none has three held corners). A spot (x, 0, 0) on
  // the strip's edge is x from (0,0,0) and farther from (0,1,0): so 0.9 mm is near, 1.1 mm is not.
  const onEdge = (x: number) => probeOn(answer, 0, [x, 0, 0], 1)!;
  assert.equal(probeNearSharp(answer, onEdge(0.9)), true);
  assert.equal(probeNearSharp(answer, onEdge(1.1)), false);
  assert.equal(probeNearSharp(answer, at(5)), false);
  // The shown words follow: a stress reading near one carries them, a bend reading never does.
  assert.equal(probeShown("stress", answer as StressTestResult, onEdge(0.9), "C").near, true);
  assert.equal(probeShown("bend", answer as StressTestResult, onEdge(0.9), "C").near, false);
  // The spots are found once per answer and are the answer's own (sharp-spots.ts).
  assert.deepEqual(sharpSpotsOf(answer).held, [[0, 0, 0], [0, 1, 0]]);
});

test("up to MOST_PROBES (3) kept: a fourth lets the oldest go", () => {
  const probe = (id: number) => ({ id }) as Probe;
  let list: Probe[] = [];
  for (let id = 1; id <= 4; id++) list = withProbe(list, probe(id));
  assert.equal(MOST_PROBES, 3);
  assert.deepEqual(list.map((p) => p.id), [2, 3, 4]);
});

test("the words: three figures as the card's; nothing suggests a change of shape or of the hold (patent rule)", () => {
  assert.equal(readingWords("stress", 41.234), "41.2 MPa");
  assert.equal(readingWords("stress", 1234.5), "1,235 MPa");
  assert.equal(readingWords("heat", 63.44), "63.4 °C");
  assert.equal(readingWords("heat", -5), "−5 °C");
  for (const w of [NEAR_SHARP, NEAR_SHARP_WHY, PROBE_HINT, STRESS_PROBE_HINT]) assert.doesNotMatch(w, SUGGESTS, w);
});
