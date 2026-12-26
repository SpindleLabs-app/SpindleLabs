// TestLab's suggestions after a Run (suggest.ts, T5c6): each number worked out by hand beside it, the inside-corner
// and held-point checks on surfaces built by hand, SHARP_TURN at 0.9× and 1.1×, the panel's section, and Ben's patent
// rule: no suggestion offers a change of shape or of the hold, over hand cases and 500 seeded ones.
import { test } from "node:test";
import assert from "node:assert/strict";
import { materialLibrary, type StableId, type StressTestResult } from "@fission/core";
import { resultOf, resultSection, type RunSetUp } from "../src/results.ts";
import { atMost, heldNear, insideCornerNear, MATERIAL_MARGIN, SHARP_TURN, suggestionsOf, suggestSection, TARGET } from "../src/suggest.ts";
import type { Load } from "../src/study.ts";
import { SUGGESTS } from "./shape-words.ts";

const { Window } = await import("happy-dom");

const face = (label: string) => ({ ref: { kind: "face" as const, id: label as StableId }, label });
const load = (l: Partial<Load>): Load => ({ id: "load-1", faces: [face("Top face")], amount: 9800, unit: "N", direction: "down", ...l });
const pla = { name: "PLA", mechanical: materialLibrary().get("pla")!.mechanical! };
const steel = { name: "Steel (A36 structural)", mechanical: materialLibrary().get("steel-a36")!.mechanical! };
const bens: RunSetUp = { body: "Body 1", held: ["Top face 2"], loads: [load({})] };

/**
 * A floor (face 1, z = 0, x from 5 to 15, outward +z) meeting a second face (face 2) along the edge x = 5, z = 0
 * (y from 0 to 10). The second face leaves the edge towards −x, `turn` radians above the floor's plane: a positive turn
 * rises on the floor's outside (an inside corner), a negative one drops below it (an outside corner), 0 is flat.
 */
function crease(turn: number, at: [number, number, number] = [5, 5, 0], held = false): StressTestResult {
  const far = [5 - 10 * Math.cos(turn), 0, 10 * Math.sin(turn)];
  return {
    // points: 0 (5,0,0), 1 (15,0,0), 2 (5,10,0), 3 far
    points: [5, 0, 0, 15, 0, 0, 5, 10, 0, ...far],
    // Floor 0,1,2: (b−a)×(c−a) = (10,0,0)×(0,10,0) = (0,0,100), outward +z. Second 0,2,3: (0,10,0)×(−10,0,0) =
    // (0,0,100) when flat, so both wound outwards the same way.
    triangles: [0, 1, 2, 0, 2, 3],
    triangleFaces: [1, 2],
    displacement: held ? [0, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0] : [1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0],
    vonMises: [192, 0, 0, 0],
    maxDisplacement: 1,
    maxDisplacementAt: [15, 0, 0],
    maxVonMises: 192,
    maxVonMisesAt: at,
    // Pulled along one line, the largest tension is the von Mises stress itself.
    maxPrincipal: 192,
    maxPrincipalAt: at,
    safetyFactor: 0.182,
    applied: [0, 0, -9800],
    reaction: [0, 0, 9800],
    size: 2,
    nodes: 4,
    elements: 1,
    worstQuality: 0.5,
    method: "direct",
    iterations: 1,
    relativeResidual: 1e-12,
  };
}

test("hand-worked: an inside corner is found at a right angle and past SHARP_TURN, never at an outside corner or a flat join", () => {
  // A wall straight up (turn 90°): the second face's far corner (5,0,10) is 10 above the floor's outside: inside.
  assert.equal(insideCornerNear(crease(Math.PI / 2), [5, 5, 0], 2), true);
  // The same wall straight down: (5,0,−10) is below the floor, an ordinary box edge: outside, never a fillet's place.
  assert.equal(insideCornerNear(crease(-Math.PI / 2), [5, 5, 0], 2), false);
  assert.equal(insideCornerNear(crease(0), [5, 5, 0], 2), false, "two faces meeting flat");
  // SHARP_TURN is 10°: at 9° (0.9×) a shallow crease, at 11° (1.1×) a sharp one.
  assert.equal(insideCornerNear(crease(0.9 * SHARP_TURN), [5, 5, 0], 2), false);
  assert.equal(insideCornerNear(crease(1.1 * SHARP_TURN), [5, 5, 0], 2), true);
  assert.equal(insideCornerNear(crease(-1.1 * SHARP_TURN), [5, 5, 0], 2), false);
});

test("hand-worked: the corner and the hold count only within the radius of the red dot", () => {
  // The edge runs along x = 5, z = 0; a point at (5, 5, h) is h from it. Radius 2: 1.8 (0.9×) in, 2.2 (1.1×) out.
  assert.equal(insideCornerNear(crease(Math.PI / 2), [5, 5, 1.8], 2), true);
  assert.equal(insideCornerNear(crease(Math.PI / 2), [5, 5, 2.2], 2), false);
  // Held: only point 0, (5,0,0), is still. From (5,0,1.8) it is 1.8 away; from (5,0,2.2), 2.2.
  assert.equal(heldNear(crease(0, undefined, true), [5, 0, 1.8], 2), true);
  assert.equal(heldNear(crease(0, undefined, true), [5, 0, 2.2], 2), false);
  assert.equal(heldNear(crease(0), [5, 0, 0], 2), false, "nothing held still");
});

test("hand-worked: Ben's 9,800 N PLA run gets every suggestion, with the numbers worked from the result", () => {
  // The red dot sits on a sharp inside corner and on a held point, and still nothing about the shape or the hold is
  // offered (Ben's patent rule): only what the safety factor alone says.
  const r = resultOf(crease(Math.PI / 2, [5, 0, 0], true), pla, bens);
  const s = suggestionsOf(r);
  assert.deepEqual(
    s.map((x) => x.id),
    ["load", "material", "layers"], // the only one that reaches 2 first, the two that would still break after it
  );
  const by = (id: string) => s.find((x) => x.id === id)!;
  // Stress doesn't depend on the stiffness here, so SF scales with the strength. PLA across the layers: 35 MPa.
  // A printed part is offered only other filaments (at most three, strongest first), by their strength across the
  // layers: PC 56 MPa, 0.182 × 56 / 35 = 0.2912, about 0.291; PA6-CF 48, 0.182 × 48 / 35 = 0.2496, about 0.25;
  // PAHT-CF 47, 0.182 × 47 / 35 = 0.2444, about 0.244. PLA Tough (39) is stronger too but fourth; the metals are
  // never offered for a print, and ABS (32) and PETG (23) are weaker than PLA.
  assert.equal(by("material").gain, "about 0.291");
  assert.match(by("material").words, /^PC \(polycarbonate\): about 0\.291; PA6-CF \(nylon, carbon fibre\): about 0\.25; PAHT-CF \(nylon, carbon fibre\): about 0\.244\. /);
  assert.doesNotMatch(by("material").words, /ABS|PETG|Tough|Aluminium|Steel/);
  // Along PLA's layers 39 MPa against 35 across: at most 0.182 × 39 / 35 = 0.20280, 0.203.
  assert.equal(by("layers").gain, "up to 0.203");
  assert.match(by("layers").words, /across the layers \(35 MPa\)\. Along the layers it is 39 MPa/);
  // Linear: SF 2 at 9,800 × 0.182 / 2 = 891.8 N, rounded down to three figures 891 N (892 would give under 2).
  assert.equal(by("load").gain, `${TARGET}`);
  assert.match(by("load").words, /keep the load to about 891 N\./);
});

test("hand-worked: a safe steel part is offered only what helps, with nothing open", () => {
  const safe = { ...crease(-Math.PI / 2), safetyFactor: 23 };
  const r = resultOf(safe, steel, { ...bens, loads: [load({ amount: 1000 })] });
  const s = suggestionsOf(r);
  // A metal (no layers), already safe (no load cut). Only other stock that isn't printed is offered, stronger than
  // A36's 248.21 MPa: 7075-T6 23 × 430 / 248.2113 = 39.845, about 39.8. 6061-T6 is only 276 / 248.2113 = 1.112 times as
  // strong, under MATERIAL_MARGIN (1.25), so it isn't offered. 304 (205), 5052 (180), brass (124), acrylic (71) and copper (68.9) are weaker.
  assert.deepEqual(
    s.map((x) => x.id),
    ["material"],
  );
  assert.equal(s[0].gain, "about 39.8");
  assert.match(s[0].words, /^Aluminium 7075-T6: about 39\.8\. /);
  const doc = new Window().document as unknown as Document;
  const box = suggestSection(doc, r)!;
  assert.equal((box as HTMLDetailsElement).open, false, "closed when it holds with room to spare");
  assert.equal(box.querySelector("summary")!.textContent, "How to make it stronger");
});

test("hand-worked: several loads are cut as a multiple; a metal past yield says bend for good", () => {
  const r = resultOf({ ...crease(-Math.PI / 2), safetyFactor: 0.5 }, steel, { ...bens, loads: [load({}), load({ id: "load-2", amount: 2, unit: "kg" })] });
  // SF 2 at 0.5 / 2 = 0.25 times both loads.
  assert.match(suggestionsOf(r).find((x) => x.id === "load")!.words, /about 0\.25 times these loads/);
  const doc = new Window().document as unknown as Document;
  const box = suggestSection(doc, r)!;
  assert.equal((box as HTMLDetailsElement).open, true);
  assert.equal(box.querySelector("summary")!.textContent, "How to make it hold");
  // 7075-T6 gives 0.5 × 430 / 248.2 = 0.866, still under 1: only the load works, so that opens the list.
  assert.equal(box.querySelector("li strong")!.textContent, "Only a smaller load fixes this by itself: keep to about 0.25 times these loads.");
  assert.equal(box.querySelector("[data-suggest=material] .testlab-suggest-mark")!.textContent, "Not enough on its own: it would still bend for good.");
});

test("nothing stressed: no suggestions and no section", () => {
  const r = resultOf({ ...crease(0), safetyFactor: null, maxVonMises: 0 }, pla, bens);
  assert.deepEqual(suggestionsOf(r), []);
  // By identity, not assert.equal: a failing equal prints the whole happy-dom page the element sits in, gigabytes (bug-reports#13).
  assert.ok(suggestSection(new Window().document as unknown as Document, r) === null, "no section");
});

test("the results section carries the suggestions under the card, each gain only where one was worked out", () => {
  const doc = new Window().document as unknown as Document;
  const r = resultOf(crease(Math.PI / 2, [5, 0, 0], true), pla, bens);
  const box = resultSection(doc, r, "stress", false, () => {});
  const items = [...box.querySelectorAll(".testlab-suggest li")];
  assert.equal(items.length, 3);
  assert.ok(box.querySelector(".testlab-results-card")!.compareDocumentPosition(box.querySelector(".testlab-suggest")!) & 4, "after the card");
  // Each one line in sight, with the factor it gives and, where that is under 1, that it isn't enough; its sums folded.
  const seen = items.map((li) => [...li.children].filter((e) => e.tagName !== "DETAILS").map((e) => e.textContent));
  assert.deepEqual(seen, [
    ["Only a smaller load fixes this by itself: keep it to about 891 N.", "Safety factor 2."],
    ["Use a stronger material", "PC (polycarbonate): safety factor about 0.291.", "Not enough on its own: it would still break."],
    ["Print it so the layers run along the stress", "Safety factor up to 0.203.", "Not enough on its own: it would still break."],
  ]);
  const s = suggestionsOf(r);
  items.forEach((li, i) => {
    const more = li.querySelector<HTMLDetailsElement>("details.fold")!;
    assert.equal(more.open, false);
    assert.equal(more.querySelector("p")!.textContent, s[i].words);
  });
});

test("hand-worked: a safe aluminium part has nothing to suggest, so no section", () => {
  // Aluminium 7075-T6 (430 MPa) is the strongest metal in the library, a metal has no layers, and SF 23 is safe:
  // nothing helps, and the box isn't shown at all (it used to be kept open by "thicker").
  const aluminium = { name: "Aluminium 7075-T6", mechanical: materialLibrary().get("aluminium-7075")!.mechanical! };
  const r = resultOf({ ...crease(Math.PI / 2, [5, 0, 0], true), safetyFactor: 23 }, aluminium, bens);
  assert.deepEqual(suggestionsOf(r), []);
  // By identity, not assert.equal: a failing equal prints the whole happy-dom page the element sits in, gigabytes (bug-reports#13).
  assert.ok(suggestSection(new Window().document as unknown as Document, r) === null, "no section");
});

/** mulberry32: the seeded random numbers of the patent-rule test. */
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

test("patent rule: no suggestion offers a change of shape or of the hold (hand cases and 500 seeded, seed 5125)", () => {
  const doc = new Window().document as unknown as Document;
  const materials = ["pla", "petg", "abs", "steel-a36", "aluminium-6061"].map((k) => ({ name: k, mechanical: materialLibrary().get(k)!.mechanical! }));
  const words = (r: ReturnType<typeof resultOf>) => {
    const box = suggestSection(doc, r);
    return [...suggestionsOf(r).flatMap((s) => [s.title, s.line, s.mark ?? "", s.words, s.gain]), ...(box ? [box.textContent!] : [])];
  };
  // The hand case the old suggestions answered with all three: the red dot on a held, sharp inside corner, PLA, breaks.
  const worst = resultOf(crease(Math.PI / 2, [5, 0, 0], true), pla, bens);
  assert.equal(insideCornerNear(worst.answer, worst.answer.maxVonMisesAt, worst.answer.size), true);
  assert.equal(heldNear(worst.answer, worst.answer.maxVonMisesAt, worst.answer.size), true);
  for (const w of words(worst)) assert.ok(!SUGGESTS.test(w), `"${w}" suggests a change`);
  const r = rng(5125);
  const ids = new Set<string>();
  let corners = 0;
  let held = 0;
  for (let i = 0; i < 500; i++) {
    const turn = (r() * 2 - 1) * Math.PI * 0.9;
    // y drawn towards 0 so the held point (5,0,0) is often within the radius.
    const at: [number, number, number] = [5 + (r() - 0.5) * 4, 10 * r() * r(), r() * 3];
    const answer = { ...crease(turn, at, r() < 0.5), safetyFactor: r() < 0.05 ? null : 10 ** (r() * 4 - 2) };
    const loads = r() < 0.5 ? [load({ amount: 1 + r() * 1e4 })] : [load({}), load({ id: "load-2", amount: r() * 50, unit: "kg" })];
    const res = resultOf(answer, materials[Math.floor(r() * materials.length)], { ...bens, loads });
    if (insideCornerNear(res.answer, at, res.answer.size)) corners++;
    if (heldNear(res.answer, at, res.answer.size)) held++;
    for (const s of suggestionsOf(res)) ids.add(s.id);
    for (const w of words(res)) assert.ok(!SUGGESTS.test(w), `seed 5125 case ${i}: "${w}" suggests a change`);
  }
  // The seeded cases reach the red dot at a sharp inside corner and at a hold, and every suggestion that is left.
  assert.ok(corners > 50 && held > 50, `${corners} at a corner, ${held} at a hold`);
  assert.deepEqual([...ids].sort(), ["layers", "load", "material"]);
  // The rule's own test can fail: each of the three suggestions taken out would.
  for (const old of [
    "Make it thicker at the red dot",
    "More material there, mostly in the direction it bends, lowers the stress fast.",
    "Round the sharp inside corner",
    "Rounding it (a fillet) spreads the stress out.",
    "Hold it differently",
    "Change the hold and Run again to see by how much.",
    "for a change of shape, make the change and Run again",
  ])
    assert.ok(SUGGESTS.test(old), old);
});

test("hand-worked (bug-reports #40): the load to keep to is rounded down, never up past the factor promised", () => {
  // The hunt's: 42.150 kg said "about 42.2", which gives under 2.
  const cases: [number, string][] = [[42.15, "42.1"], [891.8, "891"], [1783.6, "1,780"], [999.9, "999"], [0.09199, "0.0919"], [100, "100"], [2, "2"], [0, "0"]];
  for (const [x, words] of cases) assert.equal(atMost(x), words, String(x));
  // Round-off under a whole three-figure number keeps it: 0.07 * 100 is 7.000000000000001 and 0.29 * 100 is 28.999999999999996.
  assert.equal(atMost(0.29 * 100), "29");
  for (let i = 1; i <= 2000; i++) {
    const x = 1.0137 ** i * 1e-3;
    const said = Number(atMost(x).replaceAll(",", ""));
    assert.ok(said <= x * (1 + 1e-11) && said > x * 0.99, `${x}: ${said}`);
  }
});

test("hand-worked (bug-reports #40): only a material stronger by MATERIAL_MARGIN is offered, at 0.9x and 1.1x of it", () => {
  assert.equal(MATERIAL_MARGIN, 1.25);
  // Stand-in part materials whose strength puts 7075-T6 (430 MPa, the strongest unprinted one) at 1.125 and 1.375 times theirs.
  const of = (times: number) => {
    const strength = 430e6 / times;
    const mechanical = { ...steel.mechanical, strength: { ...steel.mechanical.strength, alongLayers: strength, acrossLayers: strength } };
    return suggestionsOf(resultOf({ ...crease(0), safetyFactor: 1 }, { name: "Mine", mechanical }, { ...bens })).map((x) => x.id);
  };
  assert.ok(!of(0.9 * 1.25).includes("material"));
  assert.ok(of(1.1 * 1.25).includes("material"));
});

test("hand-worked: what reaches 2 comes first, then what holds but short of it, then what would still break, marked", () => {
  const doc = new Window().document as unknown as Document;
  const at = (sf: number, m = pla) => suggestionsOf(resultOf({ ...crease(0), safetyFactor: sf }, m, bens)).map((x) => [x.id, x.reach, x.mark]);
  const still = "Not enough on its own: it would still break.";
  const short = "It may hold, with little to spare: Run again to be sure.";
  // PLA at 0.7: PC gives 0.7 × 56 / 35 = 1.12 (holds, short of 2), along the layers at most 0.7 × 39 / 35 = 0.78 (breaks).
  assert.deepEqual(at(0.7), [["load", "target", null], ["material", "short", short], ["layers", "breaks", still]]);
  // At 0.95: PC 1.52, the layers at most 1.0586: "at most" may be less, so it never reads as sure to hold.
  assert.deepEqual(at(0.95), [["load", "target", null], ["material", "short", short], ["layers", "short", "At best it would hold, with little to spare."]]);
  // Either side of 1 for PC: 0.625 × 1.6 = 1 exactly; 0.9 and 1.1 of it.
  assert.equal(at(0.9 * 0.625)[1][2], still);
  assert.equal(at(1.1 * 0.625)[1][2], short);
  // PETG (23 MPa) at 0.9: PC 0.9 × 56 / 23 = 2.19 reaches 2, so a material is the first thing to do.
  const petg = { name: "PETG", mechanical: materialLibrary().get("petg")!.mechanical! };
  assert.deepEqual(at(0.9, petg).slice(0, 2), [["material", "target", null], ["load", "target", null]]);
  // Holds, just (1.5): PC 2.4 reaches 2; the layers at most 1.671. Nothing there would break, so nothing says so.
  assert.deepEqual(at(1.5), [["material", "target", null], ["load", "target", null], ["layers", "short", null]]);
  // Only the load is named as the one fix when nothing else gives 1 or more.
  const title = (sf: number) => suggestSection(doc, resultOf({ ...crease(0), safetyFactor: sf }, pla, bens))!.querySelector("[data-suggest=load] strong")!.textContent;
  assert.match(title(0.36)!, /^Only a smaller load fixes this by itself: keep it to about 1,760 N\.$/); // 9,800 × 0.36 / 2 = 1,764
  assert.equal(title(0.7), "Load it less");
});
