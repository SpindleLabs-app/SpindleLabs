// TestLab H4k on the real kernel: Check the mesh for heat studies (heat-check.ts) on answers the kernel works out at
// the Normal mesh (no size sent) and the Fine one (heat-mesh.ts's size, from the display mesh), each checked by
// heatAnswerProblem as the page does. PLA (0.182 W/(m·K)) unless said:
// - a 100 × 10 × 10 bar held at 50 °C on one end and 20 °C on the other, nothing else: by hand the temperature runs
//   straight from 50 to 20 and k·A·ΔT/L = 0.182 × 1e-4 m² × 30 K / 0.1 m = 5.46 mW flows on any mesh, so it settles;
// - the same bar in aluminium (160 W/(m·K)) heated with 5 W on one end, a fan (25 W/(m²·K), 20 °C) on the rest: the
//   heaters set the watts (not judged), the temperatures settle;
// - the 30 × 20 L (legs 6 thick, 10 deep) held at 80 °C on both faces looking along +x (its foot's end and its
//   upright's inner side, which runs into the sharp inside corner), its upright's top in water (500, 20 °C):
//   measured on kernel 0.33.93, the heat moved fell 13% from Normal to Fine, so it is not settled, and a run at a quarter
//   of Normal's size (the judge) is nearer Fine than Normal, as the words say.
// - H4l, a stray: a 20 × 20 × 5 PLA plate held at 100 °C below, one 20 × 5 side in water (10,000 W/(m²·K), 20 °C),
//   the held and cooled faces meeting along an edge. Measured on kernel 0.33.93: both meshes go below the water's 20 °C
//   (the max principle says they can't): Normal by 14.0 K, Fine by 15.6 K (16% of the 95.6 K span), a quarter of
//   Normal's size by 14.4 K. The coldest moves only 1.6% of the span from Normal to Fine, so without the stray rule it
//   would read settled while Fine is provably off by 15.6 K there; the stray makes it not settled, as the words say.
// Faces are found by their normal and area first, so a change in the kernel's face numbering fails here in words.
// Every line of words is checked against Ben's patent rule (no suggested change of shape) as in test/heat-check.test.ts.

import { test } from "node:test";
import assert from "node:assert/strict";
import type { DisplayMesh, HeatTest, ShapeSpec } from "@fission/core";
import { faceFacts, heatAnswerProblem, heatCheckLines, heatCheckOf, heatVerdictWords, meshSizeOf, SETTLED } from "@fission/simulate";
import { nodeKernel } from "../src/node-kernel.ts";

const kernel = nodeKernel();

const prism = (corners: number[], depth: number): ShapeSpec => ({ extrude: { profile: { outer: { path: { corners, bulges: [] } }, holes: [] }, distance: depth } });
const BAR = prism([0, 0, 100, 0, 100, 10, 0, 10], 10);
const L = prism([0, 0, 30, 0, 30, 6, 6, 6, 6, 20, 0, 20], 10);

const SUGGESTS = /\b(fillets?|round(ed|ing|s)?|chamfers?|radius|radii|thick(er|en)|reshape|redesign|smooth(er)?|blend|add(ing)?|change it|try)\b/i;

/** Every face of `mesh` whose outward normal is `normal` (and area `area` mm², when given): at least one. */
function facesWith(mesh: DisplayMesh, normal: [number, number, number], area?: number): number[] {
  const n = Math.max(...mesh.triangle_faces) + 1;
  const hits: number[] = [];
  for (let f = 0; f < n; f++) {
    const x = faceFacts(mesh, f);
    if (x.normal.every((v, k) => Math.abs(v - normal[k]) < 1e-9) && (area === undefined || Math.abs(x.area - area) < 1e-6 * area)) hits.push(f);
  }
  assert.ok(hits.length > 0, `a face with normal ${normal}${area !== undefined ? ` and area ${area}` : ""}`);
  return hits;
}
/** The foot's end and the upright's inner side: exactly two faces look along +x on the L. */
const two = (faces: number[]) => (assert.equal(faces.length, 2, `two faces along +x: ${faces}`), faces);
const allBut = (mesh: DisplayMesh, but: number[]) => [...new Set(mesh.triangle_faces)].filter((f) => !but.includes(f));

/** Normal, Fine and (when `quarter`) half Fine's size, each checked; the check of Normal against Fine. */
async function check(spec: ShapeSpec, testOf: (m: DisplayMesh) => HeatTest, quarter = false) {
  const before = await kernel.call("body_count");
  const body = await kernel.call("body_build", spec);
  try {
    const view = await kernel.call("body_view", body);
    const t = testOf(view.mesh);
    const fineSize = meshSizeOf("fine", view.mesh);
    assert.equal(typeof fineSize, "number");
    const solve = async (size?: number) => {
      const sent = size === undefined ? t : { ...t, size };
      const r = await kernel.call("heat_test", body, sent);
      assert.equal(heatAnswerProblem(r, sent), null);
      return r;
    };
    const normal = await solve();
    const fine = await solve(fineSize as number);
    assert.equal(fine.size, fineSize);
    assert.ok(fine.nodes > normal.nodes);
    const c = heatCheckOf(normal, fine, t);
    for (const w of [heatVerdictWords(c), ...heatCheckLines(c)]) assert.ok(!SUGGESTS.test(w), `"${w}" suggests a change`);
    const judge = quarter ? await solve((fineSize as number) / 2) : null;
    return { c, judge };
  } finally {
    await kernel.call("body_free", body);
    assert.equal(await kernel.call("body_count"), before, "every body freed");
  }
}

test("the bar held at 50 and 20 °C: the straight-line answer on any mesh, 5.46 mW, settled", async () => {
  const { c } = await check(BAR, (m) => ({ conductivity: 0.182, held: [{ faces: facesWith(m, [-1, 0, 0], 100), temperature: 50 }, { faces: facesWith(m, [1, 0, 0], 100), temperature: 20 }] }));
  assert.equal(c.span, 30);
  assert.equal(c.verdict, "settled");
  // k·A·ΔT/L = 0.182 × 1e-4 × 30 / 0.1 = 0.00546 W, on both meshes (linear elements hold a straight line exactly).
  for (const r of [c.normal, c.fine]) assert.ok(Math.abs(r.moved - 0.00546) < 1e-6 * 0.00546, `moved ${r.moved}`);
  assert.ok(Math.abs(c.movedChange) < 1e-6 && Math.abs(c.hottestChange) < 1e-9 && Math.abs(c.coldestChange) < 1e-9);
});

test("the aluminium bar heated with 5 W, a fan on the rest: the heaters set the watts, the temperatures settle", async () => {
  const { c } = await check(BAR, (m) => {
    const end = facesWith(m, [-1, 0, 0], 100);
    return { conductivity: 160, heated: [{ faces: end, power: 5 }], cooled: [{ faces: allBut(m, end), coefficient: 25, ambient: 20 }] };
  });
  assert.equal(c.movedJudged, false);
  assert.ok(Math.abs(c.normal.moved - 5) < 1e-6);
  assert.equal(c.verdict, "settled");
  assert.ok(Math.abs(c.hottestChange) < 0.001, `hottest moved ${c.hottestChange} of the span`);
  assert.equal(heatCheckLines(c)[3], "Heat moved: 5 W, set by the heaters, so the same on any mesh.");
});

test("H4l: the plate held below and water-cooled on a side strays on both meshes; Fine's stray over 5% of the span makes it not settled", async () => {
  const { c, judge } = await check(
    prism([0, 0, 20, 0, 20, 20, 0, 20], 5),
    (m) => ({ conductivity: 0.182, held: [{ faces: facesWith(m, [0, 0, -1], 400), temperature: 100 }], cooled: [{ faces: facesWith(m, [-1, 0, 0], 100), coefficient: 10_000, ambient: 20 }] }),
    true,
  );
  // The maximum principle, by hand: with no heat made inside, every true temperature lies in 20..100 °C; each answer's
  // `outside` is how far its coldest goes below 20 (its hottest is the held 100).
  for (const r of [c.normal, c.fine]) {
    assert.ok(r.outside > 0, `outside ${r.outside}`);
    assert.ok(Math.abs(r.outside - (20 - r.coldest)) < 1e-9);
  }
  assert.ok(judge!.outside > 0, "a quarter of Normal's size strays too: the stray is the edge's, not one mesh's");
  // The span runs from Fine's coldest (the lowest of all) to 100: 100 − coldest = 20 + outside.
  assert.ok(Math.abs(c.span - (80 + c.fine.outside)) < 1e-9, `span ${c.span}`);
  assert.equal(c.coldest, "settled", "the coldest barely moves between meshes");
  assert.ok(c.fine.outside > SETTLED * c.span, `Fine strays ${c.fine.outside} K of a ${c.span} K span`);
  assert.equal(c.strayOk, false);
  assert.equal(c.verdict, "not settled");
  assert.match(heatVerdictWords(c), /Fine's answer goes past the temperatures you set by more than 5% of the span\.$/);
  assert.match(heatCheckLines(c).at(-2)!, /^Both answers go past the temperatures you set, which the real part can't do: Normal by [\d.]+ °C, Fine by [\d.]+ °C \([\d.]+% of the [\d.]+ °C span\), (more|less) than Normal\. .*more than 5% of the span\. /);
  // H4n: Fine (1.24 mm) is 68.1 of PLA-in-water's 0.0182 mm film layers apart and strays, so the line ends naming it.
  assert.ok(c.film !== null && c.film.cells > 10, `film ${JSON.stringify(c.film)}`);
  assert.match(heatCheckLines(c).at(-2)!, / Cooling 1 changes the temperature across a layer about 0\.0182 mm thin, and Fine's points, about [\d.]+ mm apart, are [\d.]+ times that: a mesh clears it only once its points are about 0\.182 mm apart\.$/);
});

test("the L held at 80 °C up to its inside corner, water on its upright: the heat moved falls more than 5%, and Fine is the nearer", async () => {
  const { c, judge } = await check(
    L,
    (m) => ({ conductivity: 0.182, held: [{ faces: two(facesWith(m, [1, 0, 0])), temperature: 80 }], cooled: [{ faces: facesWith(m, [0, 1, 0], 60), coefficient: 500, ambient: 20 }] }),
    true,
  );
  assert.equal(c.moved, "drops", `heat moved changed ${c.movedChange}`);
  assert.equal(c.verdict, "not settled");
  assert.match(heatVerdictWords(c), /the heat moved changed by more than 5%/);
  const q = judge!;
  const moved = (q.supplied.reduce((a, b) => a + Math.abs(b), 0) + q.convected.reduce((a, b) => a + Math.abs(b), 0)) / 2;
  // "Fine's number is the nearer of the two, and may still be off": nearer the judge than Normal, and not on it.
  assert.ok(Math.abs(c.fine.moved - moved) < Math.abs(c.normal.moved - moved), `judge ${moved}, Normal ${c.normal.moved}, Fine ${c.fine.moved}`);
  // The temperatures settle (the coldest by 4.6% of the 60 °C span on 0.33.93): within 5% of the judge's too.
  assert.equal(c.hottest, "settled");
  assert.ok(Math.abs(c.fine.coldest - q.coldest) <= 0.05 * c.span);
});

test("H4q: the 100 × 60 × 4 plate held below, still air on top: Fine runs past the old 150,000-point cap, both meshes exact, settled", async () => {
  // Since kernel 0.33.102 a heat test takes up to 450,000 points; Fine on this plate (1 mm, 251,740 points) was refused
  // before. By hand: held at 80 °C below, still air (5 W/(m²·K), 20 °C) on top, the sides closed, so the heat flows
  // straight up and the temperature runs in a straight line through the 4 mm: the two resistances in series are
  // t/k = 0.004 / 0.182 = 0.021978 and 1/h = 0.2 m²·K/W, 0.221978 in all, so 60 K drives 270.297 W/m² through
  // 0.1 × 0.06 = 0.006 m², 1.62178 W, and the top sits at 20 + 270.297 / 5 = 74.0594 °C. Linear elements hold a
  // straight line exactly, so both meshes give it to the solver's accuracy: hottest 80, coldest 74.06, all settled.
  const plate = prism([0, 0, 100, 0, 100, 60, 0, 60], 4);
  const { c } = await check(plate, (m) => ({ conductivity: 0.182, held: [{ faces: facesWith(m, [0, 0, -1], 6000), temperature: 80 }], cooled: [{ faces: facesWith(m, [0, 0, 1], 6000), coefficient: 5, ambient: 20 }] }));
  assert.ok(c.fine.points > 150_000 && c.fine.points <= 450_000, `Fine has ${c.fine.points} points`);
  const q = 60 / (0.004 / 0.182 + 1 / 5);
  for (const r of [c.normal, c.fine]) {
    assert.ok(Math.abs(r.moved - q * 0.006) < 1e-5 * q * 0.006, `moved ${r.moved} against ${q * 0.006}`);
    assert.ok(Math.abs(r.hottest - 80) < 1e-6, `hottest ${r.hottest}`);
    assert.ok(Math.abs(r.coldest - (20 + q / 5)) < 1e-4, `coldest ${r.coldest} against ${20 + q / 5}`);
  }
  assert.equal(c.verdict, "settled");
  assert.ok(Math.abs(c.movedChange) < 1e-5 && Math.abs(c.coldestChange) < 1e-5, `${c.movedChange} ${c.coldestChange}`);
});
