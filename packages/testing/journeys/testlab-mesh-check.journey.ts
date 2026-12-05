// TestLab H4h on the real kernel: Check the mesh (mesh-check.ts) on answers the kernel works out at the Normal mesh
// (no size sent) and the Fine one (heat-mesh.ts's size, from the display mesh). Three PLA parts, 10 N, each run as the
// page runs it:
// - a 100 × 10 × 10 bar held on its whole bottom and pushed down on its top: the stress is nearly even through it,
//   so the biggest stress settles (0.3% apart on kernel 0.33.93);
// - the same bar held at one end and pushed down at the other (a cantilever): the biggest stress sits at the edge of
//   the held end, where a perfectly still face has no top to its stress, so it climbs (about 10%) and the check says
//   where it is held;
// - H4g's L (30 × 20, legs 6 thick, 10 deep) held on the bottom of its foot and pushed on the top of its upright: the
//   biggest stress sits in the sharp inside corner and climbs (about 22%), said as a sharp inside corner.
// Every face is found by its normal and area first, so a change in the kernel's face numbering fails here in words.
// Every line of words is checked against Ben's patent rule (no suggested change of shape) as in test/mesh-check.test.ts.

import { test } from "node:test";
import assert from "node:assert/strict";
import type { DisplayMesh, ShapeSpec, StressTest } from "@fission/core";
import { answerProblem, faceFacts, meshCheckLines, meshCheckOf, meshSizeOf, meshVerdictWords, SETTLED } from "@fission/simulate";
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

/** PLA across its layers (2160 MPa, ν 0.35, 35 MPa): the check of `held` and 10 N down z on `pushed`, Normal against Fine. */
async function check(spec: ShapeSpec, held: (m: DisplayMesh) => number, pushed: (m: DisplayMesh) => number) {
  const before = await kernel.call("body_count");
  const body = await kernel.call("body_build", spec);
  try {
    const view = await kernel.call("body_view", body);
    const testOf = (size?: number): StressTest => ({ youngsModulus: 2160, poissonsRatio: 0.35, strength: 35, held: [held(view.mesh)], loads: [{ faces: [pushed(view.mesh)], force: [0, 0, -10] }], ...(size !== undefined ? { size } : {}) });
    const fineSize = meshSizeOf("fine", view.mesh);
    assert.equal(typeof fineSize, "number");
    const normal = await kernel.call("stress_test", body, testOf());
    const fine = await kernel.call("stress_test", body, testOf(fineSize as number));
    assert.equal(answerProblem(normal, 35), null);
    assert.equal(answerProblem(fine, 35), null);
    assert.equal(fine.size, fineSize);
    assert.ok(fine.nodes > normal.nodes);
    const c = meshCheckOf(normal, fine);
    for (const w of [meshVerdictWords(c), ...meshCheckLines(c)]) assert.ok(!SUGGESTS.test(w), `"${w}" suggests a change`);
    return c;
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
});

test("H4g's L held on its foot and pushed on top of its upright: the biggest stress climbs in the sharp inside corner", async () => {
  const c = await check(L, (m) => faceWith(m, [0, -1, 0], 300), (m) => faceWith(m, [0, 1, 0], 60));
  assert.equal(c.stress, "climbs", JSON.stringify(c));
  assert.ok(c.stressChange > 1.5 * SETTLED, `clearly climbing: ${c.stressChange}`);
  assert.deepEqual(c.why, ["corner"]);
  assert.ok(meshCheckLines(c).some((l) => l.startsWith("It is at a sharp inside corner.")));
});
