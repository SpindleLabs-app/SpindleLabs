// The key by the coloured part (view-scale.ts, results.ts redWords): what red means in each band, worked by hand from the
// material's own strength, and never a word that calls the part safe.
import { test } from "node:test";
import assert from "node:assert/strict";
import { materialLibrary, type HeatTestResult, type StableId, type StressTestResult } from "@fission/core";
import { redWords, resultOf, resultOverlays, type Result, type RunSetUp } from "../src/results.ts";
import { drawnWords, heatScaleWords, stressScaleWords, viewScale } from "../src/view-scale.ts";
import { SCALE_COLOURS, SCALE_GRADIENT } from "../src/run.ts";
import type { HeatResult } from "../src/heat-results.ts";
import { SUGGESTS } from "./shape-words.ts";

const { Window } = await import("happy-dom");
const face = (label: string) => ({ ref: { kind: "face" as const, id: label as StableId }, label });
const setUp: RunSetUp = { body: "Arm", held: [face("Left face")], loads: [{ id: "load-1", faces: [face("Top face")], amount: 100, unit: "N", direction: "down" }] };
const pla = { name: "PLA", mechanical: materialLibrary().get("pla")!.mechanical! };
const steel = { name: "Steel", mechanical: materialLibrary().get("steel-a36")!.mechanical! };

/** An answer whose biggest stress is `stress` and biggest pull `pull` MPa, its factor `strength` over the larger. */
function result(material: Result["material"], strength: number, stress: number, pull = stress, bend = 0.1): Result {
  const answer = {
    points: [0, 0, 0, 100, 0, 0, 100, 10, 0], triangles: [0, 1, 2], triangleFaces: [0],
    displacement: [0, 0, 0, bend, 0, 0, bend, 0, 0], vonMises: [stress, stress, 0],
    maxDisplacement: bend, maxDisplacementAt: [100, 0, 0], maxVonMises: stress, maxVonMisesAt: [0, 0, 0],
    maxPrincipal: pull, maxPrincipalAt: [0, 0, 0], safetyFactor: Math.max(stress, pull) > 0 ? strength / Math.max(stress, pull) : null,
    applied: [0, 0, -100], reaction: [0, 0, 100], size: 5, nodes: 3, elements: 1, worstQuality: 0.5, method: "direct", iterations: 1, relativeResidual: 1e-12,
  } as StressTestResult;
  return resultOf(answer, material, setUp);
}

test("hand-worked: what red means at every band, against the strength the verdict used", () => {
  // The library's PLA breaks at 35 MPa across its layers, the weaker way; A36 steel yields at 36 ksi, 248 MPa.
  assert.equal(redWords(result(pla, 35, 0.486)), "Red is only this part's hardest-worked spot. PLA breaks across its layers at about 35 MPa."); // 35 / 0.486 = 72
  assert.equal(redWords(result(steel, 248, 10)), "Red is only this part's hardest-worked spot. Steel starts to bend for good at about 248 MPa.");
  // The verdict turns to "Holds, just" under a factor of 2: a stress over 35 / 2 = 17.5 MPa.
  assert.match(redWords(result(pla, 35, 0.9 * 17.5)), /^Red is only this part's hardest-worked spot\./);
  assert.equal(redWords(result(pla, 35, 1.1 * 17.5)), "The reddest spot is close to what PLA can take across its layers (about 35 MPa).");
  // Past it from 35 MPa.
  assert.match(redWords(result(pla, 35, 0.9 * 35)), /^The reddest spot is close to/);
  assert.equal(redWords(result(pla, 35, 1.1 * 35)), "The reddest spot is past what PLA can take across its layers (about 35 MPa).");
  assert.equal(redWords(result(steel, 248, 300)), "The reddest spot is past what Steel can take (about 248 MPa).");
  // Pulled three ways: 10 MPa of stress is far from 35, but the pull of 30 gives the factor, 1.17: red is not what decides.
  assert.equal(redWords(result(pla, 35, 10, 30)), "Red is this part's biggest stress. The safety factor goes by its biggest pull, 30 MPa: PLA breaks across its layers at about 35 MPa.");
  assert.match(redWords(result(pla, 35, 30, 40)), /goes by its biggest pull, 40 MPa/, "past breaking by the pull alone: never only 'close to'");
  assert.equal(redWords(result(pla, 35, 0)), "Nothing in the part is stressed.");
});

test("the scale's ends are the part's own, by stress and by bend, and how big the bend is drawn is said in both", () => {
  const r = result(pla, 35, 0.319);
  const drawn = drawnWords(r.scale);
  assert.deepEqual(stressScaleWords(r, "stress"), { from: "0", to: "0.319 MPa", means: redWords(r), drawn });
  assert.deepEqual(stressScaleWords(r, "bend"), { from: "0", to: "0.1 mm", means: "Red moves the most, blue the least.", drawn });
  assert.equal(stressScaleWords(result(pla, 35, 1, 1, 0), "bend").means, "Nothing in the part moves.");
  assert.equal(drawnWords(500), "The bend is drawn 500 times bigger than real.");
  assert.equal(drawnWords(1), "The bend is drawn as big as it is.");
  assert.equal(drawnWords(0.25), "The bend is drawn 4 times smaller than worked out.");
});

test("a heat result: red is only its hottest spot, in the person's own degrees", () => {
  const heat = (coldest: number, hottest: number) => ({ answer: { coldest, hottest } as HeatTestResult }) as HeatResult;
  assert.deepEqual(heatScaleWords(heat(20, 80), "C"), { from: "20 °C", to: "80 °C", means: "Red is only this part's hottest spot, blue its coldest.", drawn: null });
  // 80 °C = 80 × 9/5 + 32 = 176 °F.
  assert.equal(heatScaleWords(heat(20, 80), "F").to, "176 °F");
  assert.equal(heatScaleWords(heat(20, 20), "C").means, "The whole part is at one temperature.");
});

test("the key: the scale in the part's own colours, a line for each dot and how to read a spot; no word calls the part safe or says to change it", () => {
  const doc = new Window().document as unknown as Document;
  const r = result(pla, 35, 0.486);
  const box = viewScale(doc, stressScaleWords(r, "stress"), resultOverlays(r), "Tap the part to read a spot.");
  assert.equal(box.querySelector(".testlab-scale-row")!.textContent, "00.486 MPa");
  assert.deepEqual([...box.querySelectorAll<HTMLElement>(".testlab-scale-dots li")].map((li) => [li.textContent, li.dataset.severity]), [["Red dot: biggest stress", "error"], ["Violet dot: biggest bend", "info"]]);
  assert.match(box.querySelector(".testlab-scale-notes")!.textContent!, /Tap the part to read a spot\.$/);
  assert.equal(SCALE_COLOURS.length, SCALE_GRADIENT.match(/rgb/g)!.length);
  // Blue 0.13, 0.33, 0.85 of 255 is 33, 84, 217; red 0.85, 0.15, 0.12 is 217, 38, 31.
  assert.match(SCALE_GRADIENT, /^linear-gradient\(to right, rgb\(33, 84, 217\), .*rgb\(217, 38, 31\)\)$/);
  assert.equal(viewScale(doc, heatScaleWords({ answer: { coldest: 1, hottest: 2 } } as HeatResult, "C"), [], null).querySelector(".testlab-scale-notes"), null);
  const all = [0.486, 20, 30, 50].flatMap((s) => (["stress", "bend"] as const).map((by) => Object.values(stressScaleWords(result(pla, 35, s), by)).join(" ")));
  for (const words of all) {
    assert.doesNotMatch(words, /\bsafe\b|not a break|won't break/i);
    assert.doesNotMatch(words, SUGGESTS);
  }
});
