// TestLab H4m on the real kernel: the stray warning's words (heat-results.ts outsideWords, filmLayerOf, FILM_CELLS)
// against what the kernel does. A 20 × 20 × 5 plate held at 100 °C below, one 20 × 5 side cooled by a fluid at 20 °C,
// the held and cooled faces meeting along an edge. With no heat made inside every true temperature lies in 20..100 °C,
// so `outside` is how far the answer's coldest goes below 20. The film layer k/h is where the temperature turns from
// the hold's to the fluid's: PLA (0.182 W/(m·K)) in water at 10,000 W/(m²·K) 0.0182 mm, at 1,000 0.182 mm; aluminium
// (160) at 10,000 16 mm. Measured on kernel 0.33.93 (Normal 2.5 mm, Fine 1.24 mm, half Fine 0.62 mm):
// - PLA at 10,000: 137, 68 and 34 layers per spacing, all past FILM_CELLS; strays 14.0, 15.6 and 14.4 K: the warning
//   names Cooling 1's 0.0182 mm layer, and no finer mesh here clears it (the old words promised Fine would shrink it);
// - PLA at 1,000: Normal at 13.7 layers strays 0.97 K and the warning names the layer and the 1.82 mm spacing that
//   clears it; Fine at 1.24 mm (6.8 layers, under it) doesn't stray: the spacing said is where it clears, both sides;
// - aluminium at 10,000 (0.16 layers) and a PLA bar held at one end and water-cooled at the other (faces never meet):
//   no stray on any mesh, so no warning.
// H4n: Check the mesh (heat-check.ts heatCheckOf) over the same real Normal and Fine answers names the film layer only
// where Fine strays past FILM_CELLS: PLA at 10,000 (68.1 layers on Fine, heat moved 4.17 -> 2.51 W) names it in the heat
// moved and the stray; PLA at 1,000 (Fine 6.8 layers, no stray, the watts still 12.8% down) and the bar don't.
// Faces are found by their normal first, so a change in the kernel's face numbering fails here in words.

import { test } from "node:test";
import assert from "node:assert/strict";
import type { DisplayMesh, HeatTest, ShapeSpec } from "@fission/core";
import { faceFacts, FILM_CELLS, filmLayerOf, heatAnswerProblem, heatCheckLines, heatCheckOf, heatVerdictWords, meshSizeOf, outsideWords } from "@fission/simulate";
import { nodeKernel } from "../src/node-kernel.ts";

const kernel = nodeKernel();

const prism = (corners: number[], depth: number): ShapeSpec => ({ extrude: { profile: { outer: { path: { corners, bulges: [] } }, holes: [] }, distance: depth } });
const PLATE = prism([0, 0, 20, 0, 20, 20, 0, 20], 5);
const BAR = prism([0, 0, 100, 0, 100, 10, 0, 10], 10);
const SUGGESTS = /\b(fillets?|round(ed|ing|s)?|chamfers?|radius|radii|thick(er|en)|reshape|redesign|smooth(er)?|blend)\b/i;

function facesWith(mesh: DisplayMesh, normal: [number, number, number]): number[] {
  const n = Math.max(...mesh.triangle_faces) + 1;
  const hits: number[] = [];
  for (let f = 0; f < n; f++) if (faceFacts(mesh, f).normal.every((v, k) => Math.abs(v - normal[k]) < 1e-9)) hits.push(f);
  assert.equal(hits.length, 1, `one face with normal ${normal}`);
  return hits;
}

/** Normal and Fine answers of the test, each checked as the page does, with the warning each card would show. */
async function runs(spec: ShapeSpec, testOf: (m: DisplayMesh) => HeatTest) {
  const before = await kernel.call("body_count");
  const body = await kernel.call("body_build", spec);
  try {
    const view = await kernel.call("body_view", body);
    const t = testOf(view.mesh);
    const fineSize = meshSizeOf("fine", view.mesh) as number;
    const out = [];
    for (const mesh of ["normal", "fine"] as const) {
      const sent = mesh === "normal" ? t : { ...t, size: fineSize };
      const answer = await kernel.call("heat_test", body, sent);
      assert.equal(heatAnswerProblem(answer, sent), null);
      const words = outsideWords({ answer, test: sent, setUp: { mesh } });
      if (words !== null) assert.ok(!SUGGESTS.test(words), `"${words}" suggests a change of shape`);
      assert.doesNotMatch(words ?? "", /should shrink|Run it again/, "never promises a finer mesh shrinks it");
      out.push({ answer, words, film: filmLayerOf(sent, answer.size), sent });
    }
    return out;
  } finally {
    await kernel.call("body_free", body);
    assert.equal(await kernel.call("body_count"), before, "every body freed");
  }
}

const plate = (k: number, h: number) => (m: DisplayMesh): HeatTest => ({ conductivity: k, held: [{ faces: facesWith(m, [0, 0, -1]), temperature: 100 }], cooled: [{ faces: facesWith(m, [-1, 0, 0]), coefficient: h, ambient: 20 }] });

test("PLA in water at 10,000: both meshes stray past FILM_CELLS, and the warning names the 0.0182 mm layer, not a cure", async () => {
  const [normal, fine] = await runs(PLATE, plate(0.182, 10_000));
  for (const r of [normal, fine]) {
    assert.ok(r.answer.outside > 0.05 * 80, `strays ${r.answer.outside} K, over 5% of the 80 K set`);
    assert.ok(r.film!.cells > FILM_CELLS, `${r.film!.cells} layers per spacing`);
    assert.match(r.words!, /Cooling 1 takes heat so strongly .* a layer about 0\.0182 mm thin/);
    assert.match(r.words!, /nor the heat moved through those faces/);
    assert.match(r.words!, /only once its points are about 0\.182 mm apart/);
  }
  assert.match(normal.words!, /Check the mesh, under the result, runs Fine and shows how much of it is left\.$/);
  assert.doesNotMatch(fine.words!, /Check the mesh/);
  // Fine didn't clear it: the old "the stray should shrink" was wrong here.
  assert.ok(fine.answer.outside > 0.5 * normal.answer.outside, `Normal ${normal.answer.outside}, Fine ${fine.answer.outside}`);
});

test("PLA in water at 1,000: Normal above FILM_CELLS strays and names 1.82 mm; Fine below it doesn't stray", async () => {
  const [normal, fine] = await runs(PLATE, plate(0.182, 1_000));
  assert.ok(normal.film!.cells > FILM_CELLS && normal.answer.outside > 0, `Normal: ${normal.film!.cells} layers, strays ${normal.answer.outside}`);
  assert.match(normal.words!, /a layer about 0\.182 mm thin.* only once its points are about 1\.82 mm apart/);
  assert.ok(fine.film!.cells < FILM_CELLS, `Fine: ${fine.film!.cells} layers`);
  assert.equal(fine.answer.outside, 0);
  assert.equal(fine.words, null);
});

test("aluminium in the same water, and a hold and a cooling that never meet: no stray, no warning", async () => {
  for (const [normal, fine] of [
    await runs(PLATE, plate(160, 10_000)),
    await runs(BAR, (m) => ({ conductivity: 0.182, held: [{ faces: facesWith(m, [-1, 0, 0]), temperature: 100 }], cooled: [{ faces: facesWith(m, [1, 0, 0]), coefficient: 10_000, ambient: 20 }] })),
  ]) {
    assert.equal(normal.words, null);
    assert.equal(fine.words, null);
  }
});

test("Check the mesh (H4n): names the film layer where Fine strays past FILM_CELLS, and only there", async () => {
  const check = async (spec: ShapeSpec, testOf: (m: DisplayMesh) => HeatTest) => {
    const [normal, fine] = await runs(spec, testOf);
    const c = heatCheckOf(normal.answer, fine.answer, normal.sent);
    const lines = heatCheckLines(c);
    for (const line of [heatVerdictWords(c), ...lines]) assert.ok(!SUGGESTS.test(line), `"${line}" suggests a change of shape`);
    return { c, lines };
  };
  const water = await check(PLATE, plate(0.182, 10_000));
  assert.ok(water.c.film !== null && water.c.film.cells > FILM_CELLS, `Fine ${water.c.film?.cells} layers`);
  assert.equal(water.c.moved, "drops");
  assert.match(water.lines[3], /^Heat moved: 4\.17 W on Normal, 2\.51 W on Fine .*Cooling 1's faces .* aren't to be trusted on either mesh/);
  assert.match(water.lines[4], /Cooling 1 changes the temperature across a layer about 0\.0182 mm thin.* only once its points are about 0\.182 mm apart\.$/);
  for (const [name, spec, testOf] of [
    ["PLA at 1,000", PLATE, plate(0.182, 1_000)],
    ["the bar", BAR, (m: DisplayMesh): HeatTest => ({ conductivity: 0.182, held: [{ faces: facesWith(m, [-1, 0, 0]), temperature: 100 }], cooled: [{ faces: facesWith(m, [1, 0, 0]), coefficient: 10_000, ambient: 20 }] })],
  ] as const) {
    const { c, lines } = await check(spec, testOf);
    assert.equal(c.film, null, name);
    assert.ok(!lines.some((l) => /layer/.test(l)), `${name}: ${lines.join(" | ")}`);
  }
});
