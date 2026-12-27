// Check the mesh (mesh-check.ts, H4h): the change and the verdict worked by hand (the L of H4g's journey), SETTLED at
// 0.9× and 1.1× both ways, the reasons found on surfaces built by hand, every line of words, the section, and Ben's
// patent rule: no word the check shows suggests or offers a change of shape, over hand cases and 500 seeded ones.
import { test } from "node:test";
import assert from "node:assert/strict";
import { setPlanGate, type StressTestResult } from "@fission/core";
import { SUGGESTS } from "./shape-words.ts";
import { AWAY, AWAY_OVERLAY, awayOf, awayOverlay, awaySpotAt, awayWords, FINER, meshChange, meshCheckLines, meshCheckOf as checkOf, meshCheckSection, meshCheckText, meshPercentWords, meshPlainWords, meshSeenWords, meshVerdictWords, MESH_CHECK_ABOUT, SETTLED, settles, shownWords, type MeshCheck, type MeshCheckUi } from "../src/mesh-check.ts";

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
    // Pulled along one line, the largest tension is the von Mises stress itself.
    maxPrincipal: o.stress,
    maxPrincipalAt: o.at ?? [5, 5, 0],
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

/** The check, Fine with eight times the points (half the size) unless a test gives its own count. */
const meshCheckOf = (normal: StressTestResult, fine: StressTestResult): MeshCheck => checkOf(normal, fine.nodes === 4 ? { ...fine, nodes: 8 * normal.nodes } : fine);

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

test("hand-worked: the reason is looked for at the higher run's biggest stress, within one of its elements, and only when it didn't settle", () => {
  // The edge x = 5, z = 0. Fine's size 2: a peak at (5, 5, 1.8) is 1.8 from it (in), at (5, 5, 2.2) 2.2 (out).
  const at = (h: number): [number, number, number] => [5, 5, h];
  assert.deepEqual(meshCheckOf(answer({ stress: 1 }), answer({ stress: 2, inside: true, at: at(1.8) })).why, ["corner"]);
  assert.deepEqual(meshCheckOf(answer({ stress: 1 }), answer({ stress: 2, inside: true, at: at(2.2) })).why, []);
  // An outside edge is no reason.
  assert.deepEqual(meshCheckOf(answer({ stress: 1 }), answer({ stress: 2, inside: false, at: at(0) })).why, []);
  // Held: point 0 (5, 0, 0) still; the peak at (5, 0, 1.8) is 1.8 from it. Both reasons together are both said.
  assert.deepEqual(meshCheckOf(answer({ stress: 1 }), answer({ stress: 2, held: true, at: [5, 0, 1.8] })).why, ["held"]);
  assert.deepEqual(meshCheckOf(answer({ stress: 1 }), answer({ stress: 2, held: true, inside: true, at: [5, 0, 0] })).why, ["corner", "held"]);
  // Settled: no reason is looked for, even at a sharp inside corner.
  assert.deepEqual(meshCheckOf(answer({ stress: 1 }), answer({ stress: 1.01, inside: true })).why, []);
  // Falling: read from Normal's answer, the higher, within Normal's element (4 here: 3.6 in, 4.4 out), never from Fine's.
  assert.deepEqual(meshCheckOf(answer({ stress: 1 }), answer({ stress: 0.5, inside: true })).why, []);
  assert.deepEqual(meshCheckOf(answer({ stress: 1, size: 4, inside: true, at: at(3.6) }), answer({ stress: 0.5 })).why, ["corner"]);
  assert.deepEqual(meshCheckOf(answer({ stress: 1, size: 4, inside: true, at: at(4.4) }), answer({ stress: 0.5 })).why, []);
  assert.deepEqual(meshCheckOf(answer({ stress: 1, held: true, inside: true, at: [5, 0, 0] }), answer({ stress: 0.5 })).why, ["corner", "held"]);
  // Climbing: Normal's own corner never counts, the reason is read from Fine's answer.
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
    "The biggest stress is at a sharp inside corner. Where a corner is perfectly sharp, the stress this kind of model works out has no top: every finer mesh reads it higher, so no mesh gives one true number at that spot.",
    "More than 8 mm from any held face or sharp inside corner, the stress settled: the biggest there is 0.104 MPa on Fine, and read at the same spots Normal and Fine differ by at most 4%.",
    "The safety factor is read from the biggest stress, so it hasn't settled either: 191 on Normal, 148 on Fine.",
    "The biggest bend didn't settle either: 1 mm on Normal, 1.06 mm on Fine (up 5.64%).",
    "The result above is still the run you made: this check only compares.",
  ]);
  const held = meshCheckOf(answer({ stress: 1 }), answer({ stress: 1.2, held: true, at: [5, 0, 0] }));
  assert.match(meshCheckLines(held)[1], /^The biggest stress is where the part is held\. TestLab holds a face perfectly still, which no real hold quite does/);
  const none = meshCheckOf(answer({ stress: 1 }), answer({ stress: 1.2 }));
  assert.match(meshCheckLines(none)[1], /^TestLab found no sharp inside corner or held face there, so the mesh may simply not be fine enough yet/);
  const falling = meshCheckOf(answer({ stress: 1 }), answer({ stress: 0.8 }));
  assert.equal(meshVerdictWords(falling), "Not settled: the biggest stress fell 20% from Normal to Fine.");
  // Falling from a spot with no top (measured on a 40 × 30 × 20 box held on its front): neither number is called the nearer.
  const spike = meshCheckLines(meshCheckOf(answer({ stress: 1, held: true, at: [5, 0, 0] }), answer({ stress: 0.8, held: true, at: [5, 0, 0] })));
  assert.equal(spike[1], "On Normal the biggest stress is where the part is held. The stress this kind of model works out at such a spot has no top, so it depends on the mesh, and neither number is the one true one.");
  assert.ok(!spike.some((l) => /nearer of the two/.test(l)));
  assert.match(meshCheckLines(falling)[1], /^Normal's mesh was too coarse to catch it well\./);
  // Settled: 1 → 1.03 (3%), the bend exactly the same.
  const settled = meshCheckOf(answer({ stress: 1 }), answer({ stress: 1.03 }));
  assert.equal(meshVerdictWords(settled), "Settled: the biggest stress changed by 3% from Normal to Fine, within 5%.");
  assert.deepEqual(meshCheckLines(settled).slice(1), [
    "Normal's mesh is fine enough for this number.",
    // 35 / 1 = 35 and 35 / 1.03 = 33.98, about 34.
    "Safety factor: 35 on Normal, 34 on Fine.",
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
 * anything. Checked on every outcome kind and 500 seeded ones (mulberry32, seed 4848). The word list: test/shape-words.ts.
 */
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
  const all = (c: MeshCheck) => [...(["normal", "coarse", "fine"] as const).map((ran) => meshPlainWords(c, ran)), meshVerdictWords(c), ...meshCheckLines(c), meshCheckText(c), ...meshCheckLines(c, "fine"), meshCheckText(c, "fine")];
  assert.ok(!SUGGESTS.test(MESH_CHECK_ABOUT));
  // H4j's words: the amber dot's legend, and every button's words and tip.
  const dot = awayOverlay([0, 0, 0]);
  for (const w of [dot.label, dot.detail!, shownWords("run"), shownWords("fine")]) assert.ok(!SUGGESTS.test(w), w);
  const doc = new Window().document as unknown as Document;
  for (const shown of ["run", "fine"] as const) {
    const c = meshCheckOf(answer({ stress: 1, away: 0.5, inside: true }), answer({ stress: 2, away: 0.6, inside: true, at: [5, 5, 0] }));
    const box = meshCheckSection(doc, { outcome: c, busy: false, stale: false, start() {}, fine: { shown, toggle() {} }, showAway() {} });
    for (const b of box.querySelectorAll("button")) for (const w of [b.textContent!, b.title, b.getAttribute("aria-label") ?? ""]) assert.ok(!SUGGESTS.test(w), w);
  }
  const r = rng(4848);
  const cases: MeshCheck[] = [];
  for (let i = 0; i < 500; i++) {
    const n = r() < 0.05 ? 0 : r() * 100;
    const inside = r() < 0.5;
    const size = r() < 0.1 ? 20 : 2;
    cases.push(meshCheckOf(answer({ stress: n, away: r() * 10, size, inside, bend: r() }), answer({ stress: r() * 150, away: r() * 10, size: size / 2, bend: r(), inside, held: r() < 0.5, at: [5, r() * 10, r() * 3] })));
  }
  const kinds = new Set(cases.map((c) => `${c.stress}:${c.why.join("+")}`));
  for (const k of ["settled:", "drops:", "drops:corner", "climbs:", "climbs:corner", "climbs:held", "climbs:corner+held"]) assert.ok(kinds.has(k), `the seeded cases reach ${k}`);
  const awayKinds = new Set(cases.filter((c) => c.stress !== "settled").map((c) => String(c.away.stress)));
  for (const k of ["settled", "climbs", "drops", "null"]) assert.ok(awayKinds.has(k), `the seeded cases' away line reaches ${k}`);
  cases.push(checkOf(answer({ stress: 1, nodes: 100 }), answer({ stress: 2, nodes: 90 })));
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
  // The answer first in plain words, then why it isn't sure, both in sight; the numbers behind Details, said once.
  assert.equal(done.querySelector(".testlab-meshcheck-verdict")!.textContent, meshPlainWords(c));
  const inside = meshCheckLines(c)[1];
  assert.match(inside, /sharp inside corner/);
  assert.deepEqual([...done.querySelectorAll(":scope > .testlab-meshcheck-why")].map((p) => p.textContent), [inside]);
  const more = done.querySelector<HTMLDetailsElement>("details.fold.testlab-meshcheck-details")!;
  assert.equal(more.open, false);
  assert.equal(more.querySelector(".testlab-meshcheck-moved")!.textContent, meshVerdictWords(c));
  assert.deepEqual([...more.querySelectorAll(".testlab-meshcheck-lines li")].map((li) => li.textContent), meshCheckLines(c).filter((l) => l !== inside));
  assert.equal(done.querySelector("[data-testlab=check-mesh]")!.textContent, "Check again");
  assert.equal(done.querySelector("a"), null, "no link anywhere in it");
});

test("hand-worked (H4j): which spot the amber dot marks: the one the away line names, none when the line isn't shown", () => {
  // The biggest stress climbs 1 → 2 (100%), so the away line is shown. Away, 0.5 → 0.6 at (15, 0, 0): up 20%, so the
  // line names the spot where they differ most, (15, 0, 0).
  const climbing = meshCheckOf(answer({ stress: 1, away: 0.5, inside: true }), answer({ stress: 2, away: 0.6, inside: true, at: [5, 5, 0] }));
  assert.deepEqual(awaySpotAt(climbing), [15, 0, 0]);
  // Where the stress away settled the line gives Fine's biggest there, so its spot; where it didn't, the spot named
  // (two different places, so the test can tell which is taken).
  const apart = (stress: "settled" | "climbs"): MeshCheck => ({ ...climbing, away: { ...climbing.away, stress, fine: { ...climbing.away.fine!, at: [1, 2, 3] }, spot: { at: [4, 5, 6], normal: 1, fine: 1 } } });
  assert.deepEqual(awaySpotAt(apart("settled")), [1, 2, 3]);
  assert.deepEqual(awaySpotAt(apart("climbs")), [4, 5, 6]);
  // The biggest stress settled: no away line, no dot.
  assert.equal(awaySpotAt(meshCheckOf(answer({ stress: 1, away: 0.5 }), answer({ stress: 1.01, away: 0.9 }))), null);
  // Nothing far enough on either mesh (size 20 → 40 mm on a 10 mm crease): no dot.
  assert.equal(awaySpotAt(meshCheckOf(answer({ stress: 1, size: 20, inside: true }), answer({ stress: 2, size: 10, inside: true }))), null);
  // The dot: amber (warning), one place, nothing painted on faces.
  assert.deepEqual(awayOverlay([15, 0, 0]), { id: AWAY_OVERLAY, ownKey: true, label: "Amber dot: away from sharp spots", detail: "The amber dot is the spot Check the mesh reads away from held faces and sharp inside corners.", marks: [], places: [{ severity: "warning", point: [15, 0, 0] }] });
});

test("the section (H4j): Show Fine's result and Back to your run, off while busy or out of date; the away line's Show", () => {
  const doc = new Window().document as unknown as Document;
  let toggled = 0;
  const looked: number[][] = [];
  const c = meshCheckOf(answer({ stress: 1, away: 0.5, inside: true }), answer({ stress: 2, away: 0.6, inside: true, at: [5, 5, 0] }));
  const ui = (o: Partial<MeshCheckUi>): MeshCheckUi => ({ outcome: c, busy: false, stale: false, start() {}, fine: { shown: "run", toggle: () => void toggled++ }, showAway: (at) => void looked.push(at), ...o });
  const run = meshCheckSection(doc, ui({}));
  const swap = run.querySelector<HTMLButtonElement>("[data-testlab=show-fine]")!;
  assert.equal(swap.textContent, "Show Fine's result");
  assert.equal(swap.getAttribute("aria-pressed"), "false");
  swap.click();
  assert.equal(toggled, 1);
  assert.equal([...run.querySelectorAll(".testlab-meshcheck-lines li")].at(-1)!.textContent, "The result above is still the run you made: this check only compares.");
  const fine = meshCheckSection(doc, ui({ fine: { shown: "fine", toggle: () => void toggled++ } }));
  assert.equal(fine.querySelector("[data-testlab=show-fine]")!.textContent, "Back to your run");
  assert.equal(fine.querySelector("[data-testlab=show-fine]")!.getAttribute("aria-pressed"), "true");
  // Which run is above is in sight when it isn't the person's own.
  assert.equal([...fine.querySelectorAll(":scope > .testlab-meshcheck-why")].at(-1)!.textContent, "The result above is Fine's run from this check, not the run you made: Back to your run shows yours again.");
  const seen = [...fine.querySelectorAll(":scope > .testlab-meshcheck-why")].map((p) => p.textContent);
  assert.deepEqual([...fine.querySelectorAll(".testlab-meshcheck-lines li")].map((li) => li.firstChild!.textContent), meshCheckLines(c, "fine").filter((l) => !seen.includes(l)));
  assert.equal(meshCheckSection(doc, ui({ busy: true })).querySelector<HTMLButtonElement>("[data-testlab=show-fine]")!.disabled, true);
  assert.equal(meshCheckSection(doc, ui({ stale: true })).querySelector<HTMLButtonElement>("[data-testlab=show-fine]")!.disabled, true);
  // No Fine run to show (a Fine Run's check, a refusal, before a check): no button.
  assert.equal(meshCheckSection(doc, ui({ fine: undefined })).querySelector("[data-testlab=show-fine]"), null);
  assert.equal(meshCheckSection(doc, ui({ outcome: { refused: "Not checked: too big." } })).querySelector("[data-testlab=show-fine]"), null);
  assert.equal(meshCheckSection(doc, ui({ outcome: null })).querySelector("[data-testlab=show-fine]"), null);
  // The away line carries Show, which turns the view to its spot; no other line does.
  const shows = run.querySelectorAll<HTMLButtonElement>("[data-testlab=show-away]");
  assert.equal(shows.length, 1);
  assert.equal(shows[0].closest("li")!.firstChild!.textContent, awayWords(c.away));
  shows[0].click();
  assert.deepEqual(looked, [[15, 0, 0]]);
  // No Show where the line has no spot, the biggest settled, or the page can't turn the view.
  const tiny = meshCheckOf(answer({ stress: 1, size: 20, inside: true }), answer({ stress: 2, size: 10, inside: true }));
  assert.equal(meshCheckSection(doc, ui({ outcome: tiny })).querySelector("[data-testlab=show-away]"), null);
  assert.equal(meshCheckSection(doc, ui({ outcome: meshCheckOf(answer({ stress: 1, away: 0.5 }), answer({ stress: 1.01, away: 0.9 })) })).querySelector("[data-testlab=show-away]"), null);
  assert.equal(meshCheckSection(doc, ui({ showAway: undefined })).querySelector("[data-testlab=show-away]"), null);
});

test("hand-worked (bug-reports #40): what is compared is what the safety factor is measured against, the pull when it is the larger", () => {
  // The hunt's post: PLA 35 MPa across the layers; the biggest stress 30 then 30.5 (1.7%: settled), the biggest pull 33.0
  // then 37.82, (37.82 - 33) / 33 = 14.6%: not settled. 35 / 33 = 1.0606, 35 / 37.82 = 0.9254: it holds on one, breaks on the other.
  const run = (stress: number, pull: number): StressTestResult => ({ ...answer({ stress, held: true, at: [5, 0, 0], safetyFactor: 35 / pull }), maxPrincipal: pull });
  const c = meshCheckOf(run(30, 33), run(30.5, 37.82));
  assert.equal(c.stress, "climbs");
  assert.equal(meshVerdictWords(c), "Not settled: the biggest pull rose 14.6% from Normal to Fine.");
  const lines = meshCheckLines(c);
  assert.match(lines[0], /^Normal: 33 MPa, .* Fine: 37\.8 MPa, /);
  assert.ok(lines.some((l) => l.startsWith("The safety factor is read from the biggest pull, so it hasn't settled either: 1.06 on Normal, 0.925 on Fine.")), lines.join("\n"));
  assert.ok(lines.includes("One of the two is below 1 and the other isn't, so don't count on it holding."));
  // Either side of 1 within 5% (1.02 and 0.98, 4.1%): settled, and still said.
  const near = meshCheckOf(answer({ stress: 35 / 1.02 }), answer({ stress: 35 / 0.98 }));
  assert.equal(near.stress, "settled");
  assert.ok(meshCheckLines(near).includes("One of the two is below 1 and the other isn't, so don't count on it holding."));
  assert.ok(!meshCheckLines(meshCheckOf(answer({ stress: 10 }), answer({ stress: 10.1 }))).some((l) => l.startsWith("One of the two")));
});

test("hand-worked (bug-reports #40): a Fine mesh hardly finer than Normal settles nothing and is never called the nearer; FINER at 0.9x and 1.1x", () => {
  assert.equal(FINER, 2);
  // The hunt's thin L: Normal 14,373 points, Fine 6,743; the stress alike or far apart, the answer is the same.
  for (const fine of [1, 0.5]) {
    const c = checkOf(answer({ stress: 1, nodes: 14373 }), answer({ stress: fine, nodes: 6743, bend: 1.2 }));
    assert.equal(meshVerdictWords(c), "Can't tell: on this part the Fine mesh came out hardly finer than Normal.");
    assert.doesNotMatch(meshCheckText(c), /nearer|fine enough|[Ss]ettled:|didn't settle/);
    assert.ok(meshCheckLines(c).some((l) => l.startsWith("Safety factor: 35 on Normal, ")));
    assert.equal(awaySpotAt(c), null);
    const box = meshCheckSection(new Window().document as unknown as Document, { outcome: c, busy: false, stale: false, start() {} });
    assert.equal(box.dataset.settles, "unknown");
  }
  assert.equal(checkOf(answer({ stress: 1, nodes: 1000 }), answer({ stress: 1, nodes: 1800 })).finer, false);
  assert.equal(checkOf(answer({ stress: 1, nodes: 1000 }), answer({ stress: 1, nodes: 2200 })).finer, true);
});

test("hand-worked: the check's answer in one plain sentence that stays true for each run it follows", () => {
  const at = (normal: number, fine: number, o = {}) => meshCheckOf(answer({ stress: 35 / normal, ...o }), answer({ stress: 35 / fine, ...o }));
  // The browser's box: 104 on Normal, 76 on Fine. After a Normal run Normal's is the card's own number, so "not 104".
  assert.equal(meshPlainWords(at(104, 76)), "Less sure: a finer check gives a safety factor of 76, not 104.");
  // After a Coarse or Fine run the card shows neither or Fine's: both are named.
  for (const ran of ["coarse", "fine"] as const) assert.equal(meshPlainWords(at(104, 76), ran), "Less sure: the safety factor is 76 on Fine and 104 on Normal.");
  // Settled: the same figures, and about the same (35 / 1.03 = 33.98, "34").
  assert.equal(meshPlainWords(at(35, 35)), "Sure: a finer check gives the same safety factor, 35.");
  assert.equal(meshPlainWords(at(35, 35), "fine"), "Sure: the safety factor is 35 on both Normal and Fine.");
  assert.equal(meshPlainWords(at(35, 35 / 1.03)), "Sure: a finer check gives about the same safety factor: 34, not 35.");
  assert.equal(meshPlainWords(at(35, 35 / 1.03), "coarse"), "Sure: the safety factor is about the same on both meshes: 34 on Fine and 35 on Normal.");
  // One each side of 1 is never "sure", however close: 1.02 and 0.98 settle (4.1%), and both ways round.
  assert.equal(meshPlainWords(at(1.02, 0.98)), "Not sure: a finer check gives a safety factor of 0.98, not 1.02, so don't count on it holding.");
  assert.equal(meshPlainWords(at(0.98, 1.02)), "Not sure: a finer check gives a safety factor of 1.02, not 0.98, so don't count on it holding.");
  // Over 1,000 as the badge says it.
  assert.equal(meshPlainWords(at(5000, 4900)), "Sure: the safety factor is over 1,000 on both meshes.");
  assert.equal(meshPlainWords(at(5000, 2500)), "Less sure: the biggest stress rose 100% on a finer check, though the safety factor is over 1,000 on both meshes.");
  assert.equal(meshPlainWords(at(1200, 900)), "Less sure: a finer check gives a safety factor of 900, not over 1,000.");
  // Nothing stressed; and a Fine mesh hardly finer.
  assert.equal(meshPlainWords(meshCheckOf(answer({ stress: 0 }), answer({ stress: 0 }))), "Sure: a finer check finds no stress either.");
  assert.equal(meshPlainWords(checkOf(answer({ stress: 1, nodes: 1000 }), answer({ stress: 1, nodes: 1100 }))), "Can't tell: on this part the Fine mesh came out hardly finer than Normal.");
});

test("the reason a number can't settle is in sight whether the stress rises or falls, and so is what to make of it", () => {
  const held = { held: true, at: [5, 0, 0] as [number, number, number] };
  const seen = (normal: StressTestResult, fine: StressTestResult) => {
    const c = meshCheckOf(normal, fine);
    const box = meshCheckSection(new Window().document as unknown as Document, { outcome: c, busy: false, stale: false, start() {} });
    const words = [...box.querySelectorAll(".testlab-meshcheck-why")].map((p) => p.textContent!);
    assert.deepEqual(words, meshSeenWords(c));
    for (const p of box.querySelectorAll(".testlab-meshcheck-why")) assert.equal(p.closest("details"), null);
    return words;
  };
  assert.match(seen(answer({ stress: 1, ...held }), answer({ stress: 1.2, ...held })).join(), /^The biggest stress is where the part is held\./);
  assert.match(seen(answer({ stress: 1, ...held }), answer({ stress: 0.8, ...held })).join(), /^On Normal the biggest stress is where the part is held\./);
  assert.match(seen(answer({ stress: 1, inside: true }), answer({ stress: 0.8 })).join(), /^On Normal the biggest stress is at a sharp inside corner\./);
  assert.match(seen(answer({ stress: 1 }), answer({ stress: 1.2 })).join(), /may still be low\.$/);
  assert.match(seen(answer({ stress: 1 }), answer({ stress: 0.8 })).join(), /may not have settled either\.$/);
  assert.deepEqual(seen(answer({ stress: 1 }), answer({ stress: 1.01 })), [], "settled: nothing to warn of");
});

test("the button says when it comes with a plan the person doesn't have, and only then", () => {
  const doc = new Window().document as unknown as Document;
  const words = () => meshCheckSection(doc, { outcome: null, busy: false, stale: false, start() {} }).querySelector("[data-testlab=check-mesh]")!.textContent;
  assert.equal(words(), "Check the mesh");
  try {
    setPlanGate({ locked: true, paid: false });
    assert.equal(words(), "Check the mesh (Pro)");
    setPlanGate({ locked: true, paid: true });
    assert.equal(words(), "Check the mesh");
  } finally {
    setPlanGate(null);
  }
});
