// TestLab's headless re-run checker (src/testlab-rerun.ts), unit-tested without a kernel: largestGap worked by hand,
// and answerGaps (SAME_ANSWER) and sumChecks (SUMS_AGREE) at 0.9x (kept) and 1.1x (refused) of their tolerances
// (test audit 4 Dec 2026, AU-2: until now only the re-run journey used them, with gaps a million times past both).

import { test } from "node:test";
import assert from "node:assert/strict";
import type { HeatTest, HeatTestResult, StressTest, StressTestResult } from "@fission/core";
import { answerGaps, heatAnswerGaps, heatSumChecks, largestGap, sumChecks } from "../src/testlab-rerun.ts";

// The tolerances as documented, written out here rather than read from the module, so a looser constant there fails
// the 1.1x cases below (the same build gives the same numbers to the last bit; the sums leave room for round-off).
const SAME_ANSWER = 1e-12;
const SUMS_AGREE = 1e-9;
const HEAT_BOOKS_ROUND_OFF = 1e-9;

/** A small sound answer: two points, one triangle-free surface is enough for the comparisons. */
function answer(over: Partial<StressTestResult> = {}): StressTestResult {
  return {
    points: [0, 0, 0, 10, 0, 0],
    triangles: [0, 1, 0],
    triangleFaces: [3],
    displacement: [0, 0, 0, 0.005, 0, 0],
    vonMises: [10, 5],
    maxDisplacement: 0.005,
    maxDisplacementAt: [10, 0, 0],
    maxVonMises: 10,
    maxVonMisesAt: [0, 0, 0],
    // Pulled along one line, the largest tension is the von Mises stress itself.
    maxPrincipal: 10,
    maxPrincipalAt: [0, 0, 0],
    safetyFactor: 25,
    applied: [1000, 0, 0],
    reaction: [-1000, 0, 0],
    size: 2,
    nodes: 40,
    elements: 100,
    worstQuality: 0.3,
    method: "cg",
    iterations: 12,
    relativeResidual: 1e-10,
    ...over,
  };
}

const sent: StressTest = { youngsModulus: 3500, poissonsRatio: 0.35, strength: 250, held: [1], loads: [{ faces: [2], force: [1000, 0, 0] }] };

function verdict(checks: ReturnType<typeof sumChecks>, name: string): boolean {
  const c = checks.find((x) => x.name === name);
  assert.ok(c, `no check named ${name}`);
  return c.ok;
}

test("largestGap, worked by hand", () => {
  // got [10, 5.5], want [10, 5]: the biggest difference is 0.5, the largest size in want is 10, so 0.5 / 10 = 0.05.
  assert.equal(largestGap([10, 5.5], [10, 5]), 0.05);
  // want all zero: no scale, so the gap is absolute: |0.25 - 0| = 0.25.
  assert.equal(largestGap([0, 0.25], [0, 0]), 0.25);
  // The scale is the largest size, sign ignored: want [-4, 2] has scale 4; got [-4, 3] is off by 1, so 1 / 4 = 0.25.
  assert.equal(largestGap([-4, 3], [-4, 2]), 0.25);
  // Lists of different lengths are never the same answer.
  assert.equal(largestGap([1, 2], [1, 2, 3]), Infinity);
  assert.equal(largestGap([], []), 0);
});

test("answerGaps: the same answer gives no gaps", () => {
  assert.deepEqual(answerGaps(answer(), answer()), []);
});

test("answerGaps keeps a stress list off by 0.9x SAME_ANSWER and lists one off by 1.1x", () => {
  // vonMises want [10, 5]: scale 10, so a gap of 0.9e-12 x 10 = 9e-12 on the second number is 0.9e-12 of the largest.
  assert.deepEqual(answerGaps(answer({ vonMises: [10, 5 + 0.9 * SAME_ANSWER * 10] }), answer()), []);
  // 1.1e-12 x 10 = 1.1e-11 is 1.1e-12 of the largest: refused, and the words name the list and how far.
  assert.deepEqual(answerGaps(answer({ vonMises: [10, 5 + 1.1 * SAME_ANSWER * 10] }), answer()), ["vonMises differs by up to 1.10e-12 of its largest"]);
});

test("answerGaps: single numbers, lengths, the safety factor and the method", () => {
  // maxVonMises 10: 0.9e-12 of it kept, 1.1e-12 listed.
  assert.deepEqual(answerGaps(answer({ maxVonMises: 10 * (1 + 0.9 * SAME_ANSWER) }), answer()), []);
  assert.equal(answerGaps(answer({ maxVonMises: 10 * (1 + 1.1 * SAME_ANSWER) }), answer()).length, 1);
  assert.deepEqual(answerGaps(answer({ vonMises: [10, 5, 1] }), answer()), ["vonMises has 3 numbers, the file 2"]);
  assert.deepEqual(answerGaps(answer({ safetyFactor: null }), answer()), ["safetyFactor is null, the file 25"]);
  assert.deepEqual(answerGaps(answer({ safetyFactor: 25 * (1 + 1.1 * SAME_ANSWER) }), answer()).length, 1);
  assert.deepEqual(answerGaps(answer({ method: "direct" }), answer()), ["method is direct, the file cg"]);
  // A number that isn't one is never the same answer (NaN fails every <=).
  assert.deepEqual(answerGaps(answer({ maxDisplacement: NaN }), answer()), ["maxDisplacement is NaN, the file 0.005"]);
});

test("sumChecks: the loads sent add up to the applied force within SUMS_AGREE, at 0.9x and 1.1x", () => {
  // One force [1000, 0, 0] N sent. Applied 1000 (1 + 0.9e-9): off by 9e-7 N, 9e-7 / 1000 = 0.9e-9 of the largest: kept.
  const ok = answer({ applied: [1000 * (1 + 0.9 * SUMS_AGREE), 0, 0], reaction: [-1000 * (1 + 0.9 * SUMS_AGREE), 0, 0] });
  assert.equal(verdict(sumChecks(sent, ok), "loads add up"), true);
  // Applied 1000 (1 + 1.1e-9): 1.1e-9 of the largest, refused (the reaction still balances it, so only this check fails).
  const off = answer({ applied: [1000 * (1 + 1.1 * SUMS_AGREE), 0, 0], reaction: [-1000 * (1 + 1.1 * SUMS_AGREE), 0, 0] });
  const checks = sumChecks(sent, off);
  assert.equal(verdict(checks, "loads add up"), false);
  assert.equal(verdict(checks, "holds balance the loads"), true);
});

test("sumChecks: the holds balance the loads within SUMS_AGREE, at 0.9x and 1.1x", () => {
  // applied [1000, 0, 0], reaction [-1000 + 0.9e-6, 0, 0]: applied + reaction = 0.9e-6 N; the largest size is 1000 N,
  // so 0.9e-6 / 1000 = 0.9e-9 of it: kept. With 1.1e-6 N it is 1.1e-9: refused.
  assert.equal(verdict(sumChecks(sent, answer({ reaction: [-1000 + 0.9 * SUMS_AGREE * 1000, 0, 0] })), "holds balance the loads"), true);
  assert.equal(verdict(sumChecks(sent, answer({ reaction: [-1000 + 1.1 * SUMS_AGREE * 1000, 0, 0] })), "holds balance the loads"), false);
  // A reaction on the wrong axis: applied + reaction = [1000, 0, -1000], off by 1000 of 1000.
  assert.equal(verdict(sumChecks(sent, answer({ reaction: [0, 0, -1000] })), "holds balance the loads"), false);
});

test("sumChecks: the safety factor is the strength over the biggest stress, within SUMS_AGREE", () => {
  // strength 250 MPa over the biggest stress 10 MPa = 25.
  assert.equal(verdict(sumChecks(sent, answer({ safetyFactor: 25 })), "safety factor"), true);
  assert.equal(verdict(sumChecks(sent, answer({ safetyFactor: 25 * (1 + 0.9 * SUMS_AGREE) })), "safety factor"), true);
  assert.equal(verdict(sumChecks(sent, answer({ safetyFactor: 25 * (1 + 1.1 * SUMS_AGREE) })), "safety factor"), false);
  // No safety factor is right only when nothing is stressed.
  assert.equal(verdict(sumChecks(sent, answer({ safetyFactor: null, maxVonMises: 0, maxPrincipal: 0 })), "safety factor"), true);
  assert.equal(verdict(sumChecks(sent, answer({ safetyFactor: null })), "safety factor"), false);
  assert.equal(verdict(sumChecks(sent, answer({ safetyFactor: null, maxVonMises: 0 })), "safety factor"), false, "a tension of 10 MPa is stressed");
});

test("sumChecks: since kernel 0.33.102 the factor is over the larger of the biggest stress and the largest tension; an older file's over the stress", () => {
  // Pulled three ways the tension can pass the von Mises stress: 12.5 MPa against 10, so 250 / 12.5 = 20.
  assert.equal(verdict(sumChecks(sent, answer({ maxPrincipal: 12.5, safetyFactor: 20 })), "safety factor"), true);
  assert.equal(verdict(sumChecks(sent, answer({ maxPrincipal: 12.5, safetyFactor: 25 })), "safety factor"), false);
  // Squeezed, the tension under the stress (4 MPa): still 250 / 10 = 25, never 250 / 4.
  assert.equal(verdict(sumChecks(sent, answer({ maxPrincipal: 4, safetyFactor: 25 })), "safety factor"), true);
  assert.equal(verdict(sumChecks(sent, answer({ maxPrincipal: 4, safetyFactor: 62.5 })), "safety factor"), false);
  // A file from an older kernel has no tension: its factor is checked against the stress alone.
  const older = answer({ safetyFactor: 25 }) as unknown as Record<string, unknown>;
  delete older.maxPrincipal;
  delete older.maxPrincipalAt;
  assert.equal(verdict(sumChecks(sent, older as unknown as StressTestResult), "safety factor"), true);
  // And compared with a new run's answer, the missing tension is not called a difference.
  assert.deepEqual(answerGaps(answer({ safetyFactor: 25 }), older as unknown as StressTestResult), []);
});

test("sumChecks: a test with a pressure checks the balance, not the total", () => {
  const pressed: StressTest = { ...sent, loads: [{ faces: [2], pressure: 0.5 }] };
  const checks = sumChecks(pressed, answer());
  assert.deepEqual(checks.map((c) => c.name), ["holds balance the loads", "safety factor"]);
});

// Heat Runs (H4e). A small sound heat answer, worked by hand: one right triangle (0,0,0), (3,0,0), (0,4,0) on face 1,
// its corners at 99, 59 and 19 °C. Hold 1 keeps face 0 at 99 °C and supplies 2 W, which the fluid at 19 °C on face 1
// (10 W/(m²·K)) takes away: 2 in, 2 out.
function heatAnswer(over: Partial<HeatTestResult> = {}): HeatTestResult {
  return {
    points: [0, 0, 0, 3, 0, 0, 0, 4, 0],
    triangles: [0, 1, 2],
    triangleFaces: [1],
    temperature: [99, 59, 19],
    flux: [0, 0, 0, 0, 0, 0, 0, 0, 0],
    hottest: 99,
    hottestAt: [0, 0, 0],
    coldest: 19,
    coldestAt: [0, 4, 0],
    maxFlux: 100,
    maxFluxAt: [0, 0, 0],
    supplied: [2],
    heated: [],
    convected: [2],
    outside: 0,
    size: 1,
    nodes: 10,
    elements: 1,
    worstQuality: 0.8,
    method: "direct",
    iterations: 1,
    relativeResidual: 0,
    ...over,
  };
}
const heatSent: HeatTest = { conductivity: 200, held: [{ faces: [0], temperature: 99 }], cooled: [{ faces: [1], coefficient: 10, ambient: 19 }] };

// The heat books' scale (heat-results.ts heatScale), by hand for heatAnswer(): heat moved |2| + |2| = 4 W; the part's
// box is 3 x 4 x 0 mm, diagonal 5 mm = 0.005 m, so k x diagonal = 200 x 0.005 = 1 W/K; the film is h x area =
// 10 x (½ · 3 · 4 = 6 mm² = 6e-6 m²) = 6e-5 W/K; the largest temperature's size plus 1 K is 100 K. 4 + (1 + 6e-5) x 100.
const HEAT_SCALE = 4 + (1 + 6e-5) * 100;

test("heatAnswerGaps: the same heat answer gives no gaps; a temperature list at 0.9x and 1.1x SAME_ANSWER", () => {
  assert.deepEqual(heatAnswerGaps(heatAnswer(), heatAnswer()), []);
  // temperature want [99, 59, 19]: scale 99, so 0.9e-12 x 99 on the middle one is 0.9e-12 of the largest: kept.
  assert.deepEqual(heatAnswerGaps(heatAnswer({ temperature: [99, 59 + 0.9 * SAME_ANSWER * 99, 19] }), heatAnswer()), []);
  assert.deepEqual(heatAnswerGaps(heatAnswer({ temperature: [99, 59 + 1.1 * SAME_ANSWER * 99, 19] }), heatAnswer()), ["temperature differs by up to 1.10e-12 of its largest"]);
  // The watts, single numbers, lengths and the method.
  assert.deepEqual(heatAnswerGaps(heatAnswer({ convected: [2 * (1 + 1.1 * SAME_ANSWER)] }), heatAnswer()), ["convected differs by up to 1.10e-12 of its largest"]);
  assert.deepEqual(heatAnswerGaps(heatAnswer({ hottest: 99 * (1 + 0.9 * SAME_ANSWER) }), heatAnswer()), []);
  assert.deepEqual(heatAnswerGaps(heatAnswer({ hottest: 99 * (1 + 1.1 * SAME_ANSWER) }), heatAnswer()).length, 1);
  assert.deepEqual(heatAnswerGaps(heatAnswer({ outside: 0.5 }), heatAnswer()), ["outside is 0.5, the file 0"]);
  assert.deepEqual(heatAnswerGaps(heatAnswer({ heated: [1] }), heatAnswer()), ["heated has 1 numbers, the file 0"]);
  assert.deepEqual(heatAnswerGaps(heatAnswer({ method: "cg" }), heatAnswer()), ["method is cg, the file direct"]);
  assert.deepEqual(heatAnswerGaps(heatAnswer({ coldest: NaN }), heatAnswer()), ["coldest is NaN, the file 19"]);
});

test("heatSumChecks: the books balance within the solve's residual plus HEAT_BOOKS_ROUND_OFF of the scale, at 0.9x and 1.1x", () => {
  const books = (a: HeatTestResult) => verdict(heatSumChecks(heatSent, a), "heat books balance");
  assert.equal(books(heatAnswer()), true);
  // Solved exactly (residual 0): 0.9e-9 of the scale out is kept, 1.1e-9 refused. The convected watts grown by that much
  // (it moves the scale too, by a millionth of the gap: far below the 0.1 margin).
  assert.equal(books(heatAnswer({ convected: [2 + 0.9 * HEAT_BOOKS_ROUND_OFF * HEAT_SCALE] })), true);
  assert.equal(books(heatAnswer({ convected: [2 + 1.1 * HEAT_BOOKS_ROUND_OFF * HEAT_SCALE] })), false);
  // Solved to a residual of 1e-7: the books may be off by (1e-7 + 1e-9) of the scale, no more.
  const r = 1e-7;
  assert.equal(books(heatAnswer({ relativeResidual: r, convected: [2 + 0.9 * (r + HEAT_BOOKS_ROUND_OFF) * HEAT_SCALE] })), true);
  assert.equal(books(heatAnswer({ relativeResidual: r, convected: [2 + 1.1 * (r + HEAT_BOOKS_ROUND_OFF) * HEAT_SCALE] })), false);
  // Heat put in by a heater counts as in: 2 W held + 1 W heated = 3 W out.
  const heated: HeatTest = { ...heatSent, heated: [{ faces: [1], power: 1 }] };
  assert.equal(verdict(heatSumChecks(heated, heatAnswer({ heated: [1], convected: [3] })), "heat books balance"), true);
  assert.equal(verdict(heatSumChecks(heated, heatAnswer({ heated: [1], convected: [2] })), "heat books balance"), false);
});

test("heatSumChecks: each heater given in watts put that in, within SUMS_AGREE; a flux heater has no such check", () => {
  const heated: HeatTest = { ...heatSent, heated: [{ faces: [1], power: 4 }] };
  const power = (w: number) => verdict(heatSumChecks(heated, heatAnswer({ heated: [w], convected: [2 + w] })), "heaters put in their power");
  // 4 W asked: 4 (1 + 0.9e-9) kept, 4 (1 + 1.1e-9) refused.
  assert.equal(power(4), true);
  assert.equal(power(4 * (1 + 0.9 * SUMS_AGREE)), true);
  assert.equal(power(4 * (1 + 1.1 * SUMS_AGREE)), false);
  const flux: HeatTest = { ...heatSent, heated: [{ faces: [1], flux: 1000 }] };
  assert.deepEqual(heatSumChecks(flux, heatAnswer({ heated: [0.006], convected: [2.006] })).map((c) => c.name), ["heat books balance", "temperatures within what the test allows"]);
});

test("heatSumChecks: no surface temperature strays past what the test allows by more than the answer's own outside", () => {
  const within = (a: HeatTestResult, sent = heatSent) => verdict(heatSumChecks(sent, a), "temperatures within what the test allows");
  // Held at 99 °C, fluid at 19 °C, nothing heated: every temperature must lie in 19..99 (the maximum principle).
  assert.equal(within(heatAnswer()), true);
  // A corner at 99.5 °C is 0.5 K past 99: right only if the answer says it strays by at least that.
  assert.equal(within(heatAnswer({ temperature: [99.5, 59, 19], hottest: 99.5, outside: 0.5 })), true);
  assert.equal(within(heatAnswer({ temperature: [99.5, 59, 19], hottest: 99.5, outside: 0.4 })), false);
  // Below the coldest fluid the same: 18 °C is 1 K under 19.
  assert.equal(within(heatAnswer({ temperature: [99, 59, 18], coldest: 18, outside: 1 })), true);
  assert.equal(within(heatAnswer({ temperature: [99, 59, 18], coldest: 18, outside: 0.9 })), false);
  // Heat put in lifts the ceiling: 120 °C is allowed with a heater (outside 0), never under 19 °C though.
  const heated: HeatTest = { ...heatSent, heated: [{ faces: [1], power: 1 }] };
  assert.equal(within(heatAnswer({ temperature: [120, 59, 19], hottest: 120, heated: [1], convected: [3] }), heated), true);
  assert.equal(within(heatAnswer({ temperature: [120, 59, 18], hottest: 120, coldest: 18, heated: [1], convected: [3] }), heated), false);
});
