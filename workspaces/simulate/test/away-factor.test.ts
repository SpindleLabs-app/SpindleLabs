// TestLab trust step TV2 (first part): the safety factor away from sharp spots, from each point's governing stress
// max(von Mises, σ1). Hand-worked cases with the working beside them, planted breaks each test would catch, the
// answer check's new per-point tension rules at 0.9× and 1.1× of its 1e-12 margin, and 300 seeded strips against a
// plain every-point model (mulberry32, seed 2601).
import { test } from "node:test";
import assert from "node:assert/strict";
import type { StressLoad, StressTestResult } from "@fission/core";
import { awayFactorOf, governingOf } from "../src/away-factor.ts";
import { answerProblem } from "../src/run.ts";
import { toTriangle } from "../src/sharp-spots.ts";

/**
 * A flat strip in z = 0, one face (so no inside corners): columns x = 0, 2, …, 2(cols − 1) on rows y = 0 and y = 2,
 * point 2c on row 0 and 2c + 1 on row 2, two triangles per gap. Points listed in `held` don't move; the rest move 0.1.
 */
function strip(o: { cols: number; vonMises: number[]; principal?: number[]; held?: number[]; size?: number; xs?: number[] }): StressTestResult {
  const points: number[] = [];
  for (let c = 0; c < o.cols; c++) {
    const x = o.xs?.[c] ?? 2 * c;
    points.push(x, 0, 0, x, 2, 0);
  }
  const triangles: number[] = [];
  for (let c = 0; c + 1 < o.cols; c++) triangles.push(2 * c, 2 * c + 2, 2 * c + 1, 2 * c + 1, 2 * c + 2, 2 * c + 3);
  const n = 2 * o.cols;
  const held = new Set(o.held ?? [0]);
  const displacement: number[] = [];
  for (let i = 0; i < n; i++) displacement.push(held.has(i) ? 0 : 0.1, 0, 0);
  const maxVonMises = Math.max(...o.vonMises);
  const maxPrincipal = Math.max(0, ...(o.principal ?? []));
  return {
    points,
    triangles,
    triangleFaces: new Array<number>(triangles.length / 3).fill(1),
    displacement,
    vonMises: o.vonMises,
    ...(o.principal ? { principal: o.principal } : {}),
    maxDisplacement: 0.1,
    maxDisplacementAt: [2, 0, 0],
    maxVonMises,
    maxVonMisesAt: [0, 0, 0],
    maxPrincipal,
    maxPrincipalAt: [0, 0, 0],
    safetyFactor: 100 / Math.max(maxVonMises, maxPrincipal),
    applied: [0, 0, -10],
    reaction: [0, 0, 10],
    size: o.size ?? 1,
    nodes: n,
    elements: 1,
    worstQuality: 0.5,
    method: "direct",
    iterations: 1,
    relativeResidual: 1e-12,
  };
}

/** The strip's one load, matching its `applied`: 10 N down on face 1. */
const DOWN: StressLoad[] = [{ faces: [1], force: [0, 0, -10] }];

// Five columns, ten points. Point 0 = (0, 0, 0) is held. Size 1 → distance AWAY × 1 = 2 mm. Point 2 = (2, 0, 0) and
// point 1 = (0, 2, 0) are exactly 2 from it: a point exactly the distance away counts as near. Every other point is
// farther (point 3 = (2, 2, 0) is √8 ≈ 2.83). Point 4 = (4, 0, 0) is the away point pulled hardest.
const vm = (held: number) => [held, 40, 40, 10, 10, 10, 10, 10, 10, 10];
const s1 = (at4: number) => [60, 40, 40, 5, at4, 5, -3, 5, 5, 5];

test("governingOf: point by point the larger of von Mises and σ1; a squeezed point keeps its von Mises", () => {
  // [10, 5] against σ1 [12, −3]: max(10, 12) = 12, max(5, −3) = 5.
  assert.deepEqual(governingOf({ vonMises: [10, 5], principal: [12, -3] }), [12, 5]);
  assert.equal(governingOf({ vonMises: [10, 5] }), null);
  assert.equal(governingOf({ vonMises: [10, 5], principal: [12] }), null);
});

test("hand-worked: the factor is read away from the held point, at the hardest-pulled point, on the safe side", () => {
  // Normal: held point 50 von Mises (the climbing sharp spot), away points 10 von Mises, point 4 pulled σ1 = 12.
  // Fine: held point 80 (climbed 60%), point 4 σ1 = 12.3. Governing away: Normal max(10, 12) = 12, Fine 12.3, both at
  // point 4 = (4, 0, 0). Both meshes read at both peaks (the same point here): largest 12.3. Factor 24.6 / 12.3 = 2.
  // Moved (12.3 − 12) / 12 = 0.025: 2.5%, within 5%, settled.
  const normal = strip({ cols: 5, vonMises: vm(50), principal: s1(12) });
  const fine = strip({ cols: 5, vonMises: vm(80), principal: s1(12.3) });
  const a = awayFactorOf(normal, fine, 24.6);
  assert.equal(a.kind, "factor");
  if (a.kind !== "factor") return;
  assert.equal(a.distance, 2);
  assert.ok(Math.abs(a.stress - 12.3) < 1e-12, `stress ${a.stress}`);
  assert.deepEqual(a.at, [4, 0, 0]);
  assert.ok(Math.abs((a.factor ?? 0) - 2) < 1e-12, `factor ${a.factor}`);
  assert.ok(Math.abs(a.change - 0.025) < 1e-12);
  assert.equal(a.settles, "settled");
  // Planted breaks this catches: von Mises alone gives 10 (factor 2.46); the held spot counted gives 80 (factor
  // 0.31); points 1 and 2 at exactly the distance counted as away give 40; Normal alone gives 12 (factor 2.05).
  for (const wrong of [10, 80, 40, 12]) assert.notEqual(Math.round(a.stress * 10) / 10, wrong);
});

test("safe side: Fine reading lower than Normal still gives Normal's larger number", () => {
  // Normal point 4 σ1 = 12.3, Fine 12: the factor reads 12.3 (Normal's), 24.6 / 12.3 = 2; moved −0.3/12.3 = −2.44%.
  const a = awayFactorOf(strip({ cols: 5, vonMises: vm(50), principal: s1(12.3) }), strip({ cols: 5, vonMises: vm(80), principal: s1(12) }), 24.6);
  assert.equal(a.kind, "factor");
  if (a.kind !== "factor") return;
  assert.ok(Math.abs(a.stress - 12.3) < 1e-12);
  assert.ok(Math.abs(a.change - -0.3 / 12.3) < 1e-12);
  assert.equal(a.settles, "settled");
});

test("climbing away: Normal 12, Fine 13.2 at point 4 is a 10% rise, not settled, and the factor uses 13.2", () => {
  // (13.2 − 12) / 12 = 0.1 > 0.05: climbs. 26.4 / 13.2 = 2.
  const a = awayFactorOf(strip({ cols: 5, vonMises: vm(50), principal: s1(12) }), strip({ cols: 5, vonMises: vm(80), principal: s1(13.2) }), 26.4);
  assert.equal(a.kind, "factor");
  if (a.kind !== "factor") return;
  assert.equal(a.settles, "climbs");
  assert.ok(Math.abs((a.factor ?? 0) - 2) < 1e-12);
});

test("no per-point tension (an older kernel): no factor at all, never one from von Mises alone", () => {
  const normal = strip({ cols: 5, vonMises: vm(50) });
  const fine = strip({ cols: 5, vonMises: vm(80), principal: s1(12) });
  assert.deepEqual(awayFactorOf(normal, fine, 24.6), { kind: "no-tension" });
  assert.deepEqual(awayFactorOf(fine, normal, 24.6), { kind: "no-tension" });
});

test("nothing far enough: size 10 puts every point within 20 mm of the held one", () => {
  // The farthest point, (8, 2, 0), is √68 ≈ 8.25 mm from (0, 0, 0): under 20.
  const a = awayFactorOf(strip({ cols: 5, vonMises: vm(50), principal: s1(12), size: 10 }), strip({ cols: 5, vonMises: vm(80), principal: s1(12), size: 10 }), 24.6);
  assert.deepEqual(a, { kind: "nothing-away", distance: 20 });
});

test("nothing stressed away: the factor is null, not infinite", () => {
  const quiet = [50, 40, 40, 0, 0, 0, 0, 0, 0, 0];
  const squeezed = [60, 40, 40, -1, -1, -1, -1, -1, -1, -1];
  const a = awayFactorOf(strip({ cols: 5, vonMises: quiet, principal: squeezed }), strip({ cols: 5, vonMises: quiet, principal: squeezed }), 24.6);
  assert.equal(a.kind, "factor");
  if (a.kind === "factor") assert.equal(a.factor, null);
});

test("answer check: per-point tension must fit, be numbers, and stay under the largest (margin 1e-12 at 0.9× and 1.1×)", () => {
  const ok = () => strip({ cols: 5, vonMises: vm(50), principal: s1(12) });
  assert.equal(answerProblem(ok(), 100, DOWN), null);
  // An older kernel's answer without it still passes.
  assert.equal(answerProblem(strip({ cols: 5, vonMises: vm(50) }), 100, DOWN), null);
  const short = ok();
  short.principal = short.principal!.slice(1);
  assert.match(answerProblem(short, 100, DOWN) ?? "", /lists don't fit together/);
  const nan = ok();
  nan.principal![4] = NaN;
  assert.match(answerProblem(nan, 100, DOWN) ?? "", /a number in it isn't one/);
  // The largest is 60 (point 0). A point at 60 × (1 + 0.9e-12) passes, at 60 × (1 + 1.1e-12) is refused.
  const under = ok();
  under.principal![4] = 60 * (1 + 0.9e-12);
  assert.equal(answerProblem(under, 100, DOWN), null);
  const over = ok();
  over.principal![4] = 60 * (1 + 1.1e-12);
  assert.match(answerProblem(over, 100, DOWN) ?? "", /pulled more than its largest tension/);
  // All squeezed: the largest is raised to 0 and every raw σ1 is under it.
  const squeezed = strip({ cols: 5, vonMises: vm(50), principal: [-1, -2, -3, -4, -5, -6, -7, -8, -9, -10] });
  assert.equal(squeezed.maxPrincipal, 0);
  assert.equal(answerProblem(squeezed, 100, DOWN), null);
});

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The plain model: every point against every held point and held triangle, then the four readings' largest. */
function model(normal: StressTestResult, fine: StressTestResult, strength: number): { stress: number; factor: number | null } | null {
  const d = 2 * normal.size;
  const peak = (r: StressTestResult) => {
    const g = r.vonMises.map((v, i) => Math.max(v, r.principal![i]));
    const n = r.points.length / 3;
    const p = (i: number) => [r.points[3 * i], r.points[3 * i + 1], r.points[3 * i + 2]];
    const still = (i: number) => r.displacement[3 * i] === 0 && r.displacement[3 * i + 1] === 0 && r.displacement[3 * i + 2] === 0;
    let best = -1;
    for (let i = 0; i < n; i++) {
      let near = false;
      for (let j = 0; j < n; j++) if (still(j) && Math.hypot(...p(i).map((x, k) => x - p(j)[k])) <= d) near = true;
      for (let t = 0; t < r.triangles.length; t += 3) {
        const [a, b, c] = [r.triangles[t], r.triangles[t + 1], r.triangles[t + 2]];
        if (still(a) && still(b) && still(c) && toTriangle(p(i), p(a), p(b), p(c)) <= d) near = true;
      }
      if (!near && (best < 0 || g[i] > g[best])) best = i;
    }
    return { best, g };
  };
  const n = peak(normal);
  const f = peak(fine);
  if (n.best < 0 || f.best < 0) return null;
  // Same strip on both meshes: a reading at a point is that point's own value.
  const stress = Math.max(n.g[n.best], f.g[n.best], n.g[f.best], f.g[f.best]);
  return { stress, factor: stress > 0 ? strength / stress : null };
}

test("300 seeded strips (seed 2601): awayFactorOf agrees with the plain every-point model", () => {
  const r = rng(2601);
  let factors = 0;
  let none = 0;
  for (let seed = 0; seed < 300; seed++) {
    const cols = 3 + Math.floor(r() * 8);
    const n = 2 * cols;
    const xs = Array.from({ length: cols }, (_, c) => 2 * c + (r() - 0.5));
    const held = Array.from({ length: n }, (_, i) => i).filter(() => r() < 0.2);
    const size = 0.2 + r() * 1.5;
    const values = () => ({ vonMises: Array.from({ length: n }, () => r() * 100), principal: Array.from({ length: n }, () => r() * 170 - 50) });
    const a = { cols, xs, held, size, ...values() };
    const b = { cols, xs, held, size, ...values() };
    const normal = strip(a);
    const fine = strip(b);
    const got = awayFactorOf(normal, fine, 250);
    const want = model(normal, fine, 250);
    if (want === null) {
      assert.equal(got.kind, "nothing-away", `seed ${seed}`);
      none++;
      continue;
    }
    assert.equal(got.kind, "factor", `seed ${seed}`);
    if (got.kind !== "factor") continue;
    assert.ok(Math.abs(got.stress - want.stress) <= 1e-9 * want.stress, `seed ${seed}: ${got.stress} vs ${want.stress}`);
    assert.ok(Math.abs((got.factor ?? 0) - (want.factor ?? 0)) <= 1e-9 * (want.factor ?? 1), `seed ${seed}`);
    factors++;
  }
  // Both outcomes were exercised.
  assert.ok(factors > 100 && none > 5, `factors ${factors}, none ${none}`);
});
