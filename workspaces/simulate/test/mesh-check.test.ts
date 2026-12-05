// Check the mesh (mesh-check.ts, H4h): the change and the verdict worked by hand (the L of H4g's journey), SETTLED at
// 0.9× and 1.1× both ways, the reasons found on surfaces built by hand, every line of words, the section, and Ben's
// patent rule: no word the check shows suggests or offers a change of shape, over hand cases and 500 seeded ones.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { StressTestResult } from "@fission/core";
import { AWAY, awayOf, awayWords, meshChange, meshCheckLines, meshCheckOf, meshCheckSection, meshCheckText, meshPercentWords, meshVerdictWords, MESH_CHECK_ABOUT, SETTLED, settles, type MeshCheck, type MeshCheckUi } from "../src/mesh-check.ts";

const { Window } = await import("happy-dom");

/**
 * A floor (face 1, z = 0) meeting a wall (face 2) along x = 5, z = 0, as suggest.test.ts's crease: `inside` stands the
 * wall up on the floor's outside (an inside corner), else hangs it below (an ordinary outside edge). `held` keeps point
 * 0, (5, 0, 0), exactly still. The biggest stress `stress` at `at`, the bend `bend`, mesh size `size`. Point 1, (15, 0, 0),
 * 10 mm from the edge and from point 0, carries `away` (H4i: the biggest stress away from sharp spots); the others 0.
 */
function answer(o: { stress: number; away?: number; bend?: number; size?: number; nodes?: number; at?: [number, number, number]; inside?: boolean; held?: boolean; safetyFactor?: number | null }): StressTestResult {
  const far = o.inside ? [5, 0, 10] : [5, 0, -10];
  const bend = o.bend ?? 1;
  return {
    points: [5, 0, 0, 15, 0, 0, 5, 10, 0, ...far],
    triangles: [0, 1, 2, 0, 2, 3],
    triangleFaces: [1, 2],
    displacement: [o.held ? 0 : bend, 0, 0, bend, 0, 0, bend, 0, 0, bend, 0, 0],
    vonMises: [o.stress, o.away ?? 0, 0, 0],
    maxDisplacement: bend,
    maxDisplacementAt: [15, 0, 0],
    maxVonMises: o.stress,
    maxVonMisesAt: o.at ?? [5, 5, 0],
    safetyFactor: o.safetyFactor === undefined ? (o.stress > 0 ? 35 / o.stress : null) : o.safetyFactor,
    applied: [0, 0, -10],
    reaction: [0, 0, 10],
    size: o.size ?? 2,
    nodes: o.nodes ?? 4,
    elements: 1,
    worstQuality: 0.5,
    method: "direct",
    iterations: 1,
    relativeResidual: 1e-12,
  };
}

test("hand-worked: the L's biggest stress 0.183 → 0.237 MPa (H4g's journey) rose 29.5%, not settled", () => {
  // (0.237 − 0.183) / 0.183 = 0.054 / 0.183 = 0.29508…: shown to three figures, 29.5%.
  const c = meshChange(0.183, 0.237);
  assert.ok(Math.abs(c - 0.054 / 0.183) < 1e-15);
  assert.equal(settles(c), "climbs");
  assert.equal(meshPercentWords(c), "29.5%");
  // The bar of the same probe: 0.02147 → 0.02153 MPa, (0.00006 / 0.02147) = 0.279%: settled.
  assert.equal(settles(meshChange(0.02147, 0.02153)), "settled");
  assert.equal(meshPercentWords(meshChange(0.02147, 0.02153)), "0.279%");
});

test("SETTLED (5%) at 0.9× and 1.1× of itself, rising and falling; nothing to nothing settles; from nothing climbs", () => {
  assert.equal(SETTLED, 0.05);
  // Normal 100: Fine 104.5 is 4.5% up (0.9×): settled; 105.5 is 5.5% (1.1×): climbs. Down the same: 95.5 settled, 94.5 drops.
  assert.equal(settles(meshChange(100, 104.5)), "settled");
  assert.equal(settles(meshChange(100, 105.5)), "climbs");
  assert.equal(settles(meshChange(100, 95.5)), "settled");
  assert.equal(settles(meshChange(100, 94.5)), "drops");
  assert.equal(meshChange(0, 0), 0);
  assert.equal(meshChange(0, 3), Infinity);
  assert.equal(settles(Infinity), "climbs");
  assert.equal(meshPercentWords(Infinity), "from nothing");
});

test("hand-worked: the reason is looked for at Fine's biggest stress, within one Fine element, and only when it climbs", () => {
  // The edge x = 5, z = 0. Fine's size 2: a peak at (5, 5, 1.8) is 1.8 from it (in), at (5, 5, 2.2) 2.2 (out).
  const at = (h: number): [number, number, number] => [5, 5, h];
  assert.deepEqual(meshCheckOf(answer({ stress: 1 }), answer({ stress: 2, inside: true, at: at(1.8) })).why, ["corner"]);
  assert.deepEqual(meshCheckOf(answer({ stress: 1 }), answer({ stress: 2, inside: true, at: at(2.2) })).why, []);
  // An outside edge is no reason.
  assert.deepEqual(meshCheckOf(answer({ stress: 1 }), answer({ stress: 2, inside: false, at: at(0) })).why, []);
  // Held: point 0 (5, 0, 0) still; the peak at (5, 0, 1.8) is 1.8 from it. Both reasons together are both said.
  assert.deepEqual(meshCheckOf(answer({ stress: 1 }), answer({ stress: 2, held: true, at: [5, 0, 1.8] })).why, ["held"]);
  assert.deepEqual(meshCheckOf(answer({ stress: 1 }), answer({ stress: 2, held: true, inside: true, at: [5, 0, 0] })).why, ["corner", "held"]);
  // Settled or falling: no reason is looked for, even at a sharp inside corner.
  assert.deepEqual(meshCheckOf(answer({ stress: 1 }), answer({ stress: 1.01, inside: true })).why, []);
  assert.deepEqual(meshCheckOf(answer({ stress: 1 }), answer({ stress: 0.5, inside: true })).why, []);
  // Normal's own corner never counts: the reason is read from Fine's answer.
  assert.deepEqual(meshCheckOf(answer({ stress: 1, inside: true }), answer({ stress: 2, at: at(0) })).why, []);
});

test("hand-worked words: settled, climbing at a corner and at a hold, falling, and climbing for no reason found", () => {
  // Normal 0.183 MPa, 672 points at 4 mm, bend 1; Fine 0.237 MPa, 2,885 points at 2 mm, bend 1.0564 (5.64% up).
  // Safety factors 35 / 0.183 = 191.26… → "191" and 35 / 0.237 = 147.68… → "148" (three figures; neither near a band's edge).
  // Away from sharp spots (H4i): 2 × Normal's 4 mm = 8 mm; point 1 is 10 mm away, 0.1 → 0.104 MPa, 4%: settled.
  const climbing = meshCheckOf(answer({ stress: 0.183, away: 0.1, size: 4, nodes: 672, inside: true }), answer({ stress: 0.237, away: 0.104, size: 2, nodes: 2885, bend: 1.0564, inside: true, at: [5, 5, 0] }));
  assert.equal(meshVerdictWords(climbing), "Not settled: the biggest stress rose 29.5% from Normal to Fine.");
  assert.deepEqual(meshCheckLines(climbing), [
    "Normal: 0.183 MPa, 672 points about 4 mm apart. Fine: 0.237 MPa, 2,885 points about 2 mm apart.",
    "It is at a sharp inside corner. Where a corner is perfectly sharp, the stress this kind of model works out has no top: every finer mesh reads it higher, so no mesh gives one true number at that spot.",
    "More than 8 mm from any held face or sharp inside corner, the stress settled: the biggest there is 0.104 MPa on Fine, and read at the same spots Normal and Fine differ by at most 4%.",
    "The safety factor is read from the biggest stress, so it hasn't settled either: 191 on Normal, 148 on Fine.",
    "The biggest bend didn't settle either: 1 mm on Normal, 1.06 mm on Fine (up 5.64%).",
    "The result above is still the run you made: this check only compares.",
  ]);
  const held = meshCheckOf(answer({ stress: 1 }), answer({ stress: 1.2, held: true, at: [5, 0, 0] }));
  assert.match(meshCheckLines(held)[1], /^It is where the part is held\. TestLab holds a face perfectly still, which no real hold quite does/);
  const none = meshCheckOf(answer({ stress: 1 }), answer({ stress: 1.2 }));
  assert.match(meshCheckLines(none)[1], /^TestLab found no sharp inside corner or held face there, so the mesh may simply not be fine enough yet/);
  const falling = meshCheckOf(answer({ stress: 1 }), answer({ stress: 0.8 }));
  assert.equal(meshVerdictWords(falling), "Not settled: the biggest stress fell 20% from Normal to Fine.");
  assert.match(meshCheckLines(falling)[1], /^Normal's mesh was too coarse to catch it well\./);
  // Settled: 1 → 1.03 (3%), the bend exactly the same.
  const settled = meshCheckOf(answer({ stress: 1 }), answer({ stress: 1.03 }));
  assert.equal(meshVerdictWords(settled), "Settled: the biggest stress changed by 3% from Normal to Fine, within 5%.");
  assert.deepEqual(meshCheckLines(settled).slice(1), [
    "Normal's mesh is fine enough for this number.",
    "The biggest bend settled: 1 mm on Normal, 1 mm on Fine (0%).",
    "The result above is still the run you made: this check only compares.",
  ]);
  // Nothing stressed (no safety factor): no safety factor line however it moved.
  const unstressed = meshCheckOf(answer({ stress: 0, safetyFactor: null }), answer({ stress: 1e-9, safetyFactor: null }));
  assert.equal(unstressed.stress, "climbs");
  assert.ok(!meshCheckLines(unstressed).some((l) => l.startsWith("The safety factor")));
  assert.equal(meshCheckText(settled).split("\n")[0], meshVerdictWords(settled));
});

test("hand-worked (H4i): away from sharp spots, read at AWAY × Normal's size on both meshes, settled within 5% at 0.9× and 1.1×", () => {
  assert.equal(AWAY, 2);
  // AWAY × Normal's size = 2 × 2 mm = 4 mm. Both answers have the inside corner along x = 5, z = 0, so point 0 (on the
  // edge, the biggest stress) is near; point 1 (15, 0, 0), 10 mm off, is the biggest away on both, so both spots are
  // there and each mesh reads its own point. 1 → 1.045 is 4.5% (0.9× of 5%): settled; 1 → 1.055 is 5.5% (1.1×):
  // climbs; 1 → 0.955 settled, 0.945 drops.
  const at = (fine: number) => meshCheckOf(answer({ stress: 5, away: 1, inside: true }), answer({ stress: 9, away: fine, size: 1, inside: true, at: [5, 5, 0] })).away;
  assert.equal(at(1.045).distance, 4, "read at Normal's 2 mm × 2, never Fine's 1 mm × 2");
  assert.equal(at(1.045).stress, "settled");
  assert.equal(at(1.055).stress, "climbs");
  assert.equal(at(0.955).stress, "settled");
  assert.equal(at(0.945).stress, "drops");
  assert.deepEqual(at(1.045).spots, [{ at: [15, 0, 0], normal: 1, fine: 1.045 }, { at: [15, 0, 0], normal: 1, fine: 1.045 }]);
  // The distance is Normal's: Fine's point 1 moved to (8, 0, 0), 3 mm from the corner (inside 4 mm, outside Fine's own
  // 2 × 1 = 2 mm), at 50 MPa, is not Fine's biggest away: that is the wall's far corner (5, 0, 10) at 0 MPa.
  const fine = answer({ stress: 9, away: 50, size: 1, inside: true });
  fine.points[3] = 8;
  const c = meshCheckOf(answer({ stress: 5, away: 1, inside: true }), fine);
  assert.equal(c.away.fine?.stress, 0, "3 mm is inside Normal's 4 mm");
  // But Fine is still read at Normal's spot (15, 0, 0): its surface nearest there is its point (8, 0, 0), 50 MPa.
  assert.deepEqual(c.away.spot, { at: [15, 0, 0], normal: 1, fine: 50 });
  assert.equal(c.away.stress, "climbs");
});

test("hand-worked (H4i): the same spots, not each mesh's own biggest: the biggest sits at the region's edge and moves with the mesh", () => {
  // A stress falling evenly away from a held point at the origin, σ = 3 − 0.1 x MPa, on a strip in z = 0; distance
  // 2 × Normal's 5 mm = 10 mm. Normal has points at x = 0 (held, 3), 12 (1.8), 20 (1.0) and (12, 5) (1.8); Fine has
  // one more at x = 10.5 (3 − 1.05 = 1.95). Each mesh's own biggest away: Normal 1.8 at x = 12, Fine 1.95 at x = 10.5:
  // 8.3% apart, though both are exact. Read at the same spots: Fine at x = 12 is its own point, 1.8; Normal at x = 10.5
  // lies on its side from x = 0 to 12, weighted 3 + (1.8 − 3) × 10.5 / 12 = 1.95. Both spots agree: 0%, settled.
  const strip = (xs: number[], tris: number[]): StressTestResult => ({
    ...answer({ stress: 3, size: 5 }),
    points: [...xs.flatMap((x) => [x, 0, 0]), 12, 5, 0],
    triangles: tris,
    triangleFaces: tris.filter((_, i) => i % 3 === 0).map(() => 1),
    displacement: [0, 0, 0, ...xs.slice(1).flatMap(() => [0.1, 0, 0]), 0.1, 0, 0],
    vonMises: [...xs.map((x) => 3 - 0.1 * x), 1.8],
  });
  const normal = strip([0, 12, 20], [0, 1, 3, 1, 2, 3]);
  const fine = { ...strip([0, 10.5, 12, 20], [0, 1, 4, 1, 2, 4, 2, 3, 4]), size: 2.5 };
  const a = awayOf(normal, fine);
  assert.equal(a.distance, 10);
  assert.ok(Math.abs(a.fine!.stress / a.normal!.stress - 1 - 0.15 / 1.8) < 1e-12, "own maxima 8.3% apart");
  assert.equal(a.spots.length, 2);
  for (const s of a.spots) assert.ok(Math.abs(s.normal - s.fine) < 1e-12, JSON.stringify(s));
  assert.equal(a.stress, "settled");
  assert.ok(Math.abs(a.change!) < 1e-12);
});

test("hand-worked words (H4i): the away line, only when the biggest stress didn't settle, and when there is nothing to compare", () => {
  const climbing = meshCheckOf(answer({ stress: 1, away: 0.5, inside: true }), answer({ stress: 2, away: 0.6, inside: true, at: [5, 5, 0] }));
  // 0.5 → 0.6 at (15, 0, 0) is 20% up; 4 mm from Normal's 2 mm size.
  assert.equal(
    awayWords(climbing.away),
    "More than 4 mm from any held face or sharp inside corner, the stress didn't settle either: the biggest there is 0.6 MPa on Fine, and at one spot Normal reads 0.5 MPa and Fine 0.6 MPa (up 20%). Normal's mesh is too coarse to catch it well there, and Fine's number is the nearer of the two.",
  );
  assert.ok(meshCheckLines(climbing).includes(awayWords(climbing.away)));
  // Settled overall: no away line at all.
  const settled = meshCheckOf(answer({ stress: 1, away: 0.5 }), answer({ stress: 1.01, away: 0.9 }));
  assert.ok(!meshCheckLines(settled).some((l) => l.startsWith("More than") || l.startsWith("No point")));
  // Size 20 → 40 mm: every point of the 10 mm crease is within it, on both meshes.
  const tiny = meshCheckOf(answer({ stress: 1, size: 20, inside: true }), answer({ stress: 2, size: 10, inside: true }));
  assert.equal(tiny.away.normal, null);
  assert.equal(tiny.away.stress, null);
  assert.deepEqual(tiny.away.spots, []);
  assert.equal(awayWords(tiny.away), "No point of the surface is more than 40 mm from any held face or sharp inside corner on both meshes, so there is no stress away from them to compare.");
  assert.ok(meshCheckLines(tiny).includes(awayWords(tiny.away)));
  // Only one mesh with a point that far: still nothing to compare (never "from nothing").
  const one = { ...tiny.away, distance: 40, fine: { stress: 1, at: [0, 0, 0] as [number, number, number], kept: 1, of: 4 } };
  assert.equal(awayWords(one), awayWords(tiny.away));
});

/**
 * Ben's patent rule (5 Dec 2026): the check reports, it never suggests or offers a change of shape. No word it shows
 * names a fillet, a rounding, a chamfer, a radius, thickening or reshaping, nor tells the person to change or add
 * anything. Checked on every outcome kind and 500 seeded ones (mulberry32, seed 4848).
 */
const SUGGESTS = /\b(fillets?|round(ed|ing|s)?|chamfers?|radius|radii|thick(er|en)|reshape|redesign|smooth(er)?|blend|add(ing)?|change it|try)\b/i;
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

test("patent rule: no word of the check suggests or offers a change of shape (hand cases and 500 seeded)", () => {
  const all = (c: MeshCheck) => [meshVerdictWords(c), ...meshCheckLines(c), meshCheckText(c)];
  assert.ok(!SUGGESTS.test(MESH_CHECK_ABOUT));
  const r = rng(4848);
  const cases: MeshCheck[] = [];
  for (let i = 0; i < 500; i++) {
    const n = r() < 0.05 ? 0 : r() * 100;
    const inside = r() < 0.5;
    const size = r() < 0.1 ? 20 : 2;
    cases.push(meshCheckOf(answer({ stress: n, away: r() * 10, size, inside, bend: r() }), answer({ stress: r() * 150, away: r() * 10, size: size / 2, bend: r(), inside, held: r() < 0.5, at: [5, r() * 10, r() * 3] })));
  }
  const kinds = new Set(cases.map((c) => `${c.stress}:${c.why.join("+")}`));
  for (const k of ["settled:", "drops:", "climbs:", "climbs:corner", "climbs:held", "climbs:corner+held"]) assert.ok(kinds.has(k), `the seeded cases reach ${k}`);
  const awayKinds = new Set(cases.filter((c) => c.stress !== "settled").map((c) => String(c.away.stress)));
  for (const k of ["settled", "climbs", "drops", "null"]) assert.ok(awayKinds.has(k), `the seeded cases' away line reaches ${k}`);
  for (const c of cases) for (const w of all(c)) assert.ok(!SUGGESTS.test(w), `"${w}" suggests a change`);
  // The rule's own test can fail: the words of the suggestions under the card (suggest.ts) would.
  assert.ok(SUGGESTS.test("Round the sharp inside corner"));
  assert.ok(SUGGESTS.test("Rounding it (a fillet) spreads the stress out."));
});

test("the section: about, refused, the outcome; the button off while busy or out of date, and it starts a check", () => {
  const doc = new Window().document as unknown as Document;
  let started = 0;
  const ui = (o: Partial<MeshCheckUi>): MeshCheckUi => ({ outcome: null, busy: false, stale: false, start: () => void started++, ...o });
  const before = meshCheckSection(doc, ui({}));
  assert.equal(before.querySelector(".testlab-meshcheck-about")!.textContent, MESH_CHECK_ABOUT);
  const go = before.querySelector<HTMLButtonElement>("[data-testlab=check-mesh]")!;
  assert.equal(go.textContent, "Check the mesh");
  go.click();
  assert.equal(started, 1);
  assert.equal(meshCheckSection(doc, ui({ busy: true })).querySelector<HTMLButtonElement>("[data-testlab=check-mesh]")!.disabled, true);
  const stale = meshCheckSection(doc, ui({ stale: true })).querySelector<HTMLButtonElement>("[data-testlab=check-mesh]")!;
  assert.equal(stale.disabled, true);
  assert.match(stale.title, /Run again first/);
  assert.equal(meshCheckSection(doc, ui({ outcome: { refused: "Not checked: too big." } })).querySelector(".testlab-meshcheck-refused")!.textContent, "Not checked: too big.");
  const c = meshCheckOf(answer({ stress: 1 }), answer({ stress: 2, inside: true, at: [5, 5, 0] }));
  const done = meshCheckSection(doc, ui({ outcome: c }));
  assert.equal(done.dataset.settles, "climbs");
  assert.equal(done.querySelector(".testlab-meshcheck-verdict")!.textContent, meshVerdictWords(c));
  assert.deepEqual([...done.querySelectorAll(".testlab-meshcheck-lines li")].map((li) => li.textContent), meshCheckLines(c));
  assert.equal(done.querySelector("[data-testlab=check-mesh]")!.textContent, "Check again");
  assert.equal(done.querySelector("a"), null, "no link anywhere in it");
});
