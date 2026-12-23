// TestLab H4h on the real kernel: Check the mesh (mesh-check.ts) on answers the kernel works out at the Normal mesh
// (no size sent) and the Fine one (heat-mesh.ts's size, from the display mesh). Three PLA parts, 10 N, each run as the
// page runs it:
// - a 100 × 10 × 10 bar held on its whole bottom and pushed down on its top: the stress is nearly even through it,
//   so the biggest stress settles (0.3% apart on kernel 0.33.93);
// - the same bar held at one end and pushed down at the other (a cantilever): the biggest stress sits at the edge of
//   the held end, where a perfectly still face has no top to its stress, so it climbs (about 10%) and the check says
//   where it is held;
// - H4g's L (30 × 20, legs 6 thick, 10 deep) held on the bottom of its foot and pushed on the top of its upright: the
//   biggest pull climbs, in the sharp inside corner when the push opens it, at the held foot when pushed across.
// H4i: the stress away from sharp spots (more than 2 Normal elements from any held face or sharp inside corner, both
// meshes read at the same spots) on the same runs: it settles on the cantilever, checked against beam theory where it
// was read, and on the L and the browser's 40 × 30 × 20 box, each checked against a run at a quarter of Normal's size.
// Every face is found by its normal and area first, so a change in the kernel's face numbering fails here in words.
// Every line of words is checked against Ben's patent rule (no suggested change of shape) as in test/mesh-check.test.ts.

import { test } from "node:test";
import assert from "node:assert/strict";
import type { DisplayMesh, ShapeSpec, StressTest } from "@fission/core";
import { answerProblem, AWAY, awayWords, faceFacts, stressAt, meshCheckLines, meshCheckOf, meshSizeOf, meshVerdictWords, SETTLED } from "@fission/simulate";
import { nodeKernel } from "../src/node-kernel.ts";

const kernel = nodeKernel();

const prism = (corners: number[], depth: number): ShapeSpec => ({ extrude: { profile: { outer: { path: { corners, bulges: [] } }, holes: [] }, distance: depth } });
const BAR = prism([0, 0, 100, 0, 100, 10, 0, 10], 10);
const L = prism([0, 0, 30, 0, 30, 6, 6, 6, 6, 20, 0, 20], 10);

/** The one face of `mesh` with this outward normal and area (mm²), found by its facts, never assumed by its number. */
function faceWith(mesh: DisplayMesh, normal: [number, number, number], area: number): number {
  const n = Math.max(...mesh.triangle_faces) + 1;
  const hits: number[] = [];
  for (let f = 0; f < n; f++) {
    const x = faceFacts(mesh, f);
    if (x.normal.every((v, k) => Math.abs(v - normal[k]) < 1e-9) && Math.abs(x.area - area) < 1e-6 * area) hits.push(f);
  }
  assert.equal(hits.length, 1, `one face with normal ${normal} and area ${area}: found ${hits}`);
  return hits[0];
}

const SUGGESTS = /\b(fillets?|round(ed|ing|s)?|chamfers?|radius|radii|thick(er|en)|reshape|redesign|smooth(er)?|blend|add(ing)?|change it|try)\b/i;

/** PLA across its layers (2160 MPa, ν 0.35, 35 MPa): the check of `held` and 10 N (down z unless said) on `pushed`, Normal against Fine. */
async function check(spec: ShapeSpec, held: (m: DisplayMesh) => number, pushed: (m: DisplayMesh) => number, quarter = false, force: [number, number, number] = [0, 0, -10]) {
  const before = await kernel.call("body_count");
  const body = await kernel.call("body_build", spec);
  try {
    const view = await kernel.call("body_view", body);
    const testOf = (size?: number): StressTest => ({ youngsModulus: 2160, poissonsRatio: 0.35, strength: 35, held: [held(view.mesh)], loads: [{ faces: [pushed(view.mesh)], force }], ...(size !== undefined ? { size } : {}) });
    const fineSize = meshSizeOf("fine", view.mesh);
    assert.equal(typeof fineSize, "number");
    const normal = await kernel.call("stress_test", body, testOf());
    const fine = await kernel.call("stress_test", body, testOf(fineSize as number));
    assert.equal(answerProblem(normal, 35, testOf().loads), null);
    assert.equal(answerProblem(fine, 35, testOf().loads), null);
    assert.equal(fine.size, fineSize);
    assert.ok(fine.nodes > normal.nodes);
    const c = meshCheckOf(normal, fine);
    for (const w of [meshVerdictWords(c), ...meshCheckLines(c)]) assert.ok(!SUGGESTS.test(w), `"${w}" suggests a change`);
    // The judge for H4i: a run at half Fine's size (a quarter of Normal's), about 8 times Fine's points again.
    const judge = quarter ? await kernel.call("stress_test", body, testOf((fineSize as number) / 2)) : null;
    if (judge !== null) assert.equal(answerProblem(judge, 35, testOf().loads), null);
    return Object.assign(c, { judge, answer: fine });
  } finally {
    await kernel.call("body_free", body);
    assert.equal(await kernel.call("body_count"), before, "every body freed");
  }
}

test("a bar held on its bottom and pushed down on its top: the biggest stress settles", async () => {
  const c = await check(BAR, (m) => faceWith(m, [0, 0, -1], 1000), (m) => faceWith(m, [0, 0, 1], 1000));
  assert.equal(c.stress, "settled", JSON.stringify(c));
  assert.ok(Math.abs(c.stressChange) < SETTLED / 5, `well inside 5%: ${c.stressChange}`);
  assert.match(meshVerdictWords(c), /^Settled: /);
});

test("the bar as a cantilever: the biggest stress climbs at the held end, and is said to be where it is held", async () => {
  const c = await check(BAR, (m) => faceWith(m, [-1, 0, 0], 100), (m) => faceWith(m, [1, 0, 0], 100));
  assert.equal(c.stress, "climbs", JSON.stringify(c));
  assert.ok(c.stressChange > 1.5 * SETTLED, `clearly climbing: ${c.stressChange}`);
  assert.ok(c.why.includes("held"), JSON.stringify(c.why));
  assert.ok(!c.why.includes("corner"), "a bar has no inside corner");
  assert.ok(meshCheckLines(c).some((l) => l.startsWith("It is where the part is held.")));
  // H4i, away from the held end: more than 2 × Normal's size from it (10 mm at kernel 0.33.93's 5 mm), read at the same
  // spots, the stress settles (0.4% at 0.33.93).
  assert.equal(c.away.distance, AWAY * c.normal.size);
  assert.equal(c.away.stress, "settled", JSON.stringify(c.away));
  assert.ok(meshCheckLines(c).includes(awayWords(c.away)));
  // Hand-worked against beam theory, independent of the mesh: held at x = 0, 10 N down at x = 100, square 10 × 10.
  // At x the bending moment is M = 10 N × (100 − x) mm; I = b h³ / 12 = 10 × 10³ / 12 = 833.3 mm⁴, c = 5 mm, so the
  // surface stress is σ = M c / I = 10 (100 − x) × 5 / 833.3 = 0.06 (100 − x) MPa (5.4 MPa at x = 10), along the top or
  // bottom where the shear stress is 0, so von Mises = σ. Each mesh's away peak, read at its own x, within 3%.
  for (const peak of [c.away.normal!, c.away.fine!]) {
    const beam = 0.06 * (100 - peak.at[0]);
    assert.ok(Math.abs(peak.stress - beam) <= 0.03 * beam, `${peak.stress} MPa at ${peak.at} against beam theory's ${beam}`);
    assert.ok(peak.at[0] > c.away.distance, "read beyond the distance from the held end");
  }
});

test("H4g's L held on its foot, pushed sideways so its inside corner opens: the biggest pull climbs in that corner", async () => {
  // 10 N towards −x on the top of the upright (x 0–6) bends it away from the leg along x: the corner at (6, 6) is pulled.
  const c = await check(L, (m) => faceWith(m, [0, -1, 0], 300), (m) => faceWith(m, [0, 1, 0], 60), false, [-10, 0, 0]);
  assert.equal(c.stress, "climbs", JSON.stringify(c));
  assert.ok(c.stressChange > 1.5 * SETTLED, `clearly climbing: ${c.stressChange}`);
  assert.deepEqual(c.why, ["corner"]);
  assert.ok(meshCheckLines(c).some((l) => l.startsWith("It is at a sharp inside corner.")));
});

test("the same L pushed down z: its corner has the biggest stress, but the safety factor reads the pull at its held foot, so that is where it is said to be", async () => {
  // bug-reports #40: the check speaks of what the safety factor is measured against, the larger of the two.
  const c = await check(L, (m) => faceWith(m, [0, -1, 0], 300), (m) => faceWith(m, [0, 1, 0], 60));
  const a = c.answer;
  assert.ok(Math.abs(a.maxVonMisesAt[0] - 6) < 1e-9 && a.maxVonMisesAt[1] > 6 && a.maxVonMisesAt[1] < 7.5, `the corner: ${a.maxVonMisesAt}`);
  assert.equal(a.maxPrincipalAt[1], 0, `the held foot: ${a.maxPrincipalAt}`);
  assert.ok(a.maxPrincipal > 1.1 * a.maxVonMises, `${a.maxPrincipal} against ${a.maxVonMises}`);
  assert.equal(c.fine.stress, a.maxPrincipal);
  assert.equal(c.stress, "climbs", JSON.stringify(c));
  assert.deepEqual(c.why, ["held"]);
});

/** H4i: away from sharp spots settled, and at each spot Fine within 2% of the quarter-size judge (so the check's "settled" is near the truth). */
function awaySettled(c: Awaited<ReturnType<typeof check>>) {
  assert.equal(c.away.distance, AWAY * c.normal.size);
  assert.equal(c.away.stress, "settled", JSON.stringify(c.away));
  assert.equal(c.away.spots.length, 2);
  assert.ok(meshCheckLines(c).includes(awayWords(c.away)));
  for (const s of c.away.spots) {
    const judged = stressAt(c.judge!, s.at)!;
    assert.ok(Math.abs(s.fine - judged) <= 0.02 * judged, `at ${s.at}: Fine ${s.fine} against the quarter-size ${judged}`);
    // And Normal within the check's own promise: settled means Normal's error is under about 4/3 × 5%.
    assert.ok(Math.abs(s.normal - judged) <= (4 / 3) * SETTLED * judged, `at ${s.at}: Normal ${s.normal} against the quarter-size ${judged}`);
  }
}

test("H4i: the L, away from its inside corner and held foot, settles (3.1% at 0.33.93), judged by a quarter-size run", async () => {
  const c = await check(L, (m) => faceWith(m, [0, -1, 0], 300), (m) => faceWith(m, [0, 1, 0], 60), true);
  assert.equal(c.stress, "climbs");
  awaySettled(c);
});

test("H4i: the browser's 40 × 30 × 20 box held on its front and pushed on top, away from the hold, settles (4.6% at 0.33.93)", async () => {
  const BOX = prism([0, 0, 40, 0, 40, 30, 0, 30], 20);
  const c = await check(BOX, (m) => faceWith(m, [0, -1, 0], 800), (m) => faceWith(m, [0, 0, 1], 1200), true);
  assert.equal(c.stress, "climbs");
  assert.deepEqual(c.why, ["held"]);
  awaySettled(c);
});
