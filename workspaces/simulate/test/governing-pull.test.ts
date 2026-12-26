// TestLab H4q: since kernel 0.33.102 the safety factor is the strength over the LARGER of the biggest von Mises stress
// and the biggest pull (largest principal tension). Where the pull sets it, the panel shows the pull and the sum, so
// its numbers divide out; where they are equal as shown (a bar pulled along one line), nothing extra is said.
// Every expected value is worked by hand beside it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { materialLibrary, weakerWay, type StableId, type StressTestResult } from "@fission/core";
import { safetyWords } from "../src/run.ts";
import { factorSum, governingPull, RESULT_OVERLAY, resultLines, resultOf, resultOverlays, resultSection, summaryText, type RunSetUp } from "../src/results.ts";

const { Window } = await import("happy-dom");

const face = (label: string) => ({ ref: { kind: "face" as const, id: label as StableId }, label });
const steel = { name: "Steel", mechanical: materialLibrary().get("steel-a36")!.mechanical! };
const pla = { name: "PLA", mechanical: materialLibrary().get("pla")!.mechanical! };
const pulled: RunSetUp = { body: "Bar", held: [face("End")], loads: [{ id: "load-1", faces: [face("Other end")], amount: 1000, unit: "N", direction: "+x" }] };

/** An answer whose factor is the kernel's: strength (MPa) over the larger of the stress and the pull. */
function answer(strength: number, maxVonMises: number, maxPrincipal: number): StressTestResult {
  return {
    points: [0, 0, 0, 100, 0, 0, 100, 10, 0],
    triangles: [0, 1, 2],
    triangleFaces: [3],
    displacement: [0, 0, 0, 0.005, 0, 0, 0.005, 0, 0],
    vonMises: [maxVonMises, maxVonMises, 0],
    maxDisplacement: 0.005,
    maxDisplacementAt: [100, 0, 0],
    maxVonMises,
    maxVonMisesAt: [0, 0, 0],
    maxPrincipal,
    maxPrincipalAt: [0, 5, 0],
    safetyFactor: strength / Math.max(maxVonMises, maxPrincipal),
    applied: [1000, 0, 0],
    reaction: [-1000, 0, 0],
    size: 5,
    nodes: 3,
    elements: 1,
    worstQuality: 0.5,
    method: "direct",
    iterations: 1,
    relativeResidual: 1e-12,
  };
}

const A36 = weakerWay(steel.mechanical).strength / 1e6; // 36 ksi = 248.211 MPa

test("hand-worked: the pulled steel bar's 18.5 divides out as 248 MPa ÷ 13.4 MPa", () => {
  // The journey's bar (testlab-run): 10 × 10 × 100 mm A36 held at one end, 1,000 N along it. At the clamp's edge the
  // held end can't narrow, so it is pulled three ways: biggest stress 10.8 MPa, biggest pull 13.4 MPa. The factor is
  // 248.211 / 13.4 = 18.523, to three figures 18.5; against the stress alone it would read 248.211 / 10.8 = 23.0.
  const r = resultOf(answer(A36, 10.8, 13.4), steel, pulled);
  assert.equal(governingPull(r), 13.4);
  const lines = resultLines(r);
  assert.deepEqual(lines.map((l) => l.label), ["Biggest bend", "Biggest stress", "Biggest pull"]);
  assert.equal(lines[2].words, "13.4 MPa pulling the material apart, more than the biggest stress, so the safety factor is measured against it: 248 MPa ÷ 13.4 MPa = 18.5");
  const doc = new Window().document as unknown as Document;
  const box = resultSection(doc, r, "stress", false, () => {});
  assert.equal(box.querySelector(".testlab-results-factor-value")!.textContent, "18.5");
  const how = box.querySelector("details.testlab-results-how")!.textContent!;
  assert.match(how, /Biggest pull13\.4 MPa pulling the material apart/);
  assert.match(how, /the material is 18\.5 times stronger than the biggest pull\./);
  assert.doesNotMatch(how, /times stronger than the biggest stress/);
  // The red dot stays on the biggest stress (the colours are the stress) and says the pull sets the factor.
  const red = resultOverlays(r).find((o) => o.id === RESULT_OVERLAY)!;
  assert.match(red.detail!, /safety factor is measured against that pull/);
  assert.doesNotMatch(red.detail!, /would start to break first/);
});

test("pulled along one line the two are equal: no pull line, words as before", () => {
  // σ1 = σvM = 10 MPa for a bar pulled along one line, and 248.211 / 10 = 24.8.
  const r = resultOf(answer(A36, 10, 10), steel, pulled);
  assert.equal(governingPull(r), null);
  assert.deepEqual(resultLines(r).map((l) => l.label), ["Biggest bend", "Biggest stress"]);
  const how = resultSection(new Window().document as unknown as Document, r, "stress", false, () => {}).querySelector("details.testlab-results-how")!.textContent!;
  assert.match(how, /24\.8 times stronger than the biggest stress\./);
  assert.match(resultOverlays(r)[0].detail!, /would start to break first/);
});

test("boundaries: a pull the same to three figures is not shown, one figure's step past it is", () => {
  // 10.8 against 10.8 × 1.00004 = 10.80043: both "10.8", nothing to divide differently (shown factor 248/10.8 = 23).
  assert.equal(governingPull(resultOf(answer(A36, 10.8, 10.80043), steel, pulled)), null);
  // 10.86 shows as "10.9", past "10.8": the line appears (248.211 / 10.86 = 22.86, shown 22.9).
  const r = resultOf(answer(A36, 10.8, 10.86), steel, pulled);
  assert.equal(governingPull(r), 10.86);
  assert.match(resultLines(r)[2].words, /: 248 MPa ÷ 10\.9 MPa = 22\.9$/);
  // A pull smaller than the stress (a part mostly squashed) never sets the factor.
  assert.equal(governingPull(resultOf(answer(A36, 10.8, 3), steel, pulled)), null);
  assert.equal(governingPull(resultOf(answer(A36, 10.8, 0), steel, pulled)), null);
});

test("past breaking, the pull is what goes past the strength", () => {
  // PLA across its layers; pull twice its strength: factor 0.5, "Would break", the pull named.
  const s = weakerWay(pla.mechanical).strength / 1e6;
  const r = resultOf(answer(s, s * 0.8, s * 2), pla, pulled);
  assert.equal(r.answer.safetyFactor, 0.5);
  const how = resultSection(new Window().document as unknown as Document, r, "stress", false, () => {}).querySelector("details.testlab-results-how")!.textContent!;
  assert.match(how, /The pull goes past the material's strength: the part would break under these loads\./);
  assert.equal(safetyWords(0.5, "tensile"), "The stress goes past the material's strength: the part would break under these loads.");
  assert.equal(safetyWords(3.5, "yield", "pull"), "It holds with room to spare: the material is 3.5 times stronger than the biggest pull.");
});

test("hand-worked: the card says what the safety factor divides, so its numbers divide out there", () => {
  // The question that came in: PLA, 6.81 MPa in the legend and a factor of 3.76, and 6.81 × 3.76 = 25.6, not 35. The factor
  // is measured against the pull: 35 / 9.31 = 3.759. PLA's 35 MPa is across its layers (39 along).
  const says = (r: ReturnType<typeof resultOf>) => resultSection(new Window().document as unknown as Document, r, "stress", false, () => {}).querySelector(".testlab-results-card .testlab-results-sum")?.textContent ?? null;
  const pull = resultOf(answer(35, 6.81, 9.31), pla, pulled);
  const words = "Safety factor: PLA's strength across its layers, the weaker way, 35 MPa, divided by the biggest pull, 9.31 MPa (more than the biggest stress, 6.81 MPa).";
  assert.equal(says(pull), words);
  assert.ok(summaryText(pull).split("\n").includes(words));
  // Steel has no layers; along one line the pull is the stress.
  assert.equal(says(resultOf(answer(A36, 10, 10), steel, pulled)), "Safety factor: Steel's strength, 248 MPa, divided by the biggest stress, 10 MPa.");
  // Past breaking the card shows no linear numbers; nothing stressed and "over 1,000" have nothing to divide.
  for (const r of [answer(35, 40, 40), answer(35, 0.01, 0.01), { ...answer(35, 1, 1), safetyFactor: null }]) assert.equal(factorSum(resultOf(r, pla, pulled)), null);
});
