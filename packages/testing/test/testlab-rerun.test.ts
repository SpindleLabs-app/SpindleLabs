// TestLab's headless re-run checker (src/testlab-rerun.ts), unit-tested without a kernel: largestGap worked by hand,
// and answerGaps (SAME_ANSWER) and sumChecks (SUMS_AGREE) at 0.9x (kept) and 1.1x (refused) of their tolerances
// (test audit 4 Dec 2026, AU-2: until now only the re-run journey used them, with gaps a million times past both).

import { test } from "node:test";
import assert from "node:assert/strict";
import type { StressTest, StressTestResult } from "@fission/core";
import { answerGaps, largestGap, sumChecks } from "../src/testlab-rerun.ts";

// The tolerances as documented, written out here rather than read from the module, so a looser constant there fails
// the 1.1x cases below (the same build gives the same numbers to the last bit; the sums leave room for round-off).
const SAME_ANSWER = 1e-12;
const SUMS_AGREE = 1e-9;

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
  assert.equal(verdict(sumChecks(sent, answer({ safetyFactor: null, maxVonMises: 0 })), "safety factor"), true);
  assert.equal(verdict(sumChecks(sent, answer({ safetyFactor: null })), "safety factor"), false);
});

test("sumChecks: a test with a pressure checks the balance, not the total", () => {
  const pressed: StressTest = { ...sent, loads: [{ faces: [2], pressure: 0.5 }] };
  const checks = sumChecks(pressed, answer());
  assert.deepEqual(checks.map((c) => c.name), ["holds balance the loads", "safety factor"]);
});
