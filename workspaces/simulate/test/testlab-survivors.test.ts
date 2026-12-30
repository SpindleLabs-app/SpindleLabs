// Tests that kill the mutants Stryker's testlab target (packages/testing/stryker/testlab.json, test audit AU-6)
// found surviving in TestLab's strength code: each checks something a person would see go wrong, with the
// working beside it. The mutants that no caller can tell apart are explained in stryker/explained.json.
import { test } from "node:test";
import assert from "node:assert/strict";
import { materialLibrary, type Mechanical, type StableId, type StressTestResult } from "@fission/core";
import { resultOf, type RunSetUp } from "../src/results.ts";
import { heldNear, insideCornerNear, MOST_MATERIALS, SHARP_TURN, suggestionsOf, suggestSection } from "../src/suggest.ts";
import type { Load } from "../src/study.ts";

const { Window } = await import("happy-dom");

const face = (label: string) => ({ ref: { kind: "face" as const, id: label as StableId }, label });
const load = (l: Partial<Load>): Load => ({ id: "load-1", faces: [face("Top face")], amount: 9800, unit: "N", direction: "down", ...l });
const mat = (key: string, name: string) => ({ name, mechanical: materialLibrary().get(key)!.mechanical! });
const pla = mat("pla", "PLA");
const petg = mat("petg", "PETG");
const steel = mat("steel-a36", "Steel (A36 structural)");
const setUp: RunSetUp = { body: "Body 1", held: ["Top face 2"], loads: [load({})] };

/**
 * The crease of suggest.test.ts: a floor (face 1, z = 0, x from 5 to 15, outward +z) and a second face (face 2)
 * meeting it along x = 5, z = 0 (y 0 to 10), leaving towards −x `turn` radians above the floor's outside.
 */
function crease(turn: number, at: number[] = [5, 5, 0], held = false): StressTestResult {
  const far = [5 - 10 * Math.cos(turn), 0, 10 * Math.sin(turn)];
  return {
    points: [5, 0, 0, 15, 0, 0, 5, 10, 0, ...far],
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

/** A turn of `angle` about the unit axis along `axis` (Rodrigues), then a shift by `by`. */
function rigid(axis: number[], angle: number, by: number[]) {
  const l = Math.hypot(axis[0], axis[1], axis[2]);
  const [x, y, z] = axis.map((v) => v / l);
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  const m = [
    [c + x * x * (1 - c), x * y * (1 - c) - z * s, x * z * (1 - c) + y * s],
    [y * x * (1 - c) + z * s, c + y * y * (1 - c), y * z * (1 - c) - x * s],
    [z * x * (1 - c) - y * s, z * y * (1 - c) + x * s, c + z * z * (1 - c)],
  ];
  return (p: readonly number[]) => m.map((row, i) => row[0] * p[0] + row[1] * p[1] + row[2] * p[2] + by[i]);
}

function moved(r: StressTestResult, f: (p: readonly number[]) => number[]): StressTestResult {
  const points: number[] = [];
  for (let i = 0; i < r.points.length; i += 3) points.push(...f(r.points.slice(i, i + 3)));
  return { ...r, points };
}

test("a corner is the same corner wherever the part sits and however it is turned", () => {
  // A rigid move keeps every distance and every angle, so each verdict of the hand-worked crease tests must
  // stand: the inside wall, the outside wall, the flat join, 0.9× and 1.1× SHARP_TURN, and the red dot 1.8
  // (inside the radius 2) and 2.2 (outside) from the edge, now with the edge along no axis and far from the origin.
  for (const f of [rigid([1, 2, 3], 0.7, [120, -45, 30]), rigid([-2, 1, 0.5], 2.1, [-7, 300, -150]), rigid([0, 0, 1], 0, [0, 0, -40])]) {
    const cases: [number, number[], boolean][] = [
      [Math.PI / 2, [5, 5, 0], true],
      [-Math.PI / 2, [5, 5, 0], false],
      [0, [5, 5, 0], false],
      [0.9 * SHARP_TURN, [5, 5, 0], false],
      [1.1 * SHARP_TURN, [5, 5, 0], true],
      [Math.PI / 2, [5, 5, 1.8], true],
      [Math.PI / 2, [5, 5, 2.2], false],
      // Beside the edge's end (5,10,0): (5, 11.8, 0) is 1.8 from it, (5, 12.2, 0) 2.2, both past the end.
      [Math.PI / 2, [5, 11.8, 0], true],
      [Math.PI / 2, [5, 12.2, 0], false],
    ];
    for (const [turn, at, want] of cases) assert.equal(insideCornerNear(moved(crease(turn), f), f(at), 2), want, `turn ${turn}, at ${at}`);
  }
});

test("a triangle's corners may be listed starting from any of them", () => {
  // (a, b, c), (b, c, a) and (c, a, b) are one triangle wound the same way, so the shared edge 0–2 is found
  // whichever corner each list starts from: the right-angled inside wall is a corner every time.
  const turns = (t: number[], k: number) => [...t.slice(k), ...t.slice(0, k)];
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++) {
      const r = crease(Math.PI / 2);
      const triangles = [...turns([0, 1, 2], i), ...turns([0, 2, 3], j)];
      assert.equal(insideCornerNear({ ...r, triangles }, [5, 5, 0], 2), true, `starting at corners ${i} and ${j}`);
    }
});

test("two faces that touch only at one point have no edge between them, so no corner", () => {
  // Face 1: (0,0,0), (10,0,0), (0,10,0), outward +z. Face 2: (10,0,10), (10,0,0), (10,10,10): (p1 − p3) × (p4 − p3)
  // = (0,0,−10) × (0,10,0) = (100,0,0), a wall standing on the floor's outside. They share the point (10,0,0)
  // only: the floor's sides are 0–1, 1–2, 2–0 and the wall's 3–1, 1–4, 4–3. The red dot on the wall's side 3–1.
  const r = { points: [0, 0, 0, 10, 0, 0, 0, 10, 0, 10, 0, 10, 10, 10, 10], triangles: [0, 1, 2, 3, 1, 4], triangleFaces: [1, 2] };
  assert.equal(insideCornerNear(r, [10, 0, 5], 2), false);
});

test("an inside crease within one face, or an edge three triangles share, is not a corner to round", () => {
  // The right-angled inside wall again, but both triangles of face 1: a curved face (the inside of a hole)
  // turns this way everywhere, and there is no edge between two faces to fillet.
  assert.equal(insideCornerNear({ ...crease(Math.PI / 2), triangleFaces: [1, 1] }, [5, 5, 0], 2), false);
  // A third triangle (face 3) on the edge 0–2 as well: the edge isn't one between two faces of a solid.
  const r = crease(Math.PI / 2);
  const third = { points: [...r.points, -5, 5, 0], triangles: [...r.triangles, 2, 0, 4], triangleFaces: [1, 2, 3] };
  assert.equal(insideCornerNear(third, [5, 5, 0], 2), false);
});

test("on the radius counts as near; exactly SHARP_TURN or folded flat back is not sharp", () => {
  // The red dot (5,5,2) is exactly 2 from the edge x = 5, z = 0: within a radius of 2 ("within" includes it).
  assert.equal(insideCornerNear(crease(Math.PI / 2), [5, 5, 2], 2), true);
  // Held: point 0 (5,0,0) is exactly 2 from (5,0,2).
  assert.equal(heldNear(crease(0, undefined, true), [5, 0, 2], 2), true);
  // A turn of exactly SHARP_TURN (10°) is not "more than" 10°; this crease's normals come out at exactly that angle.
  assert.equal(insideCornerNear(crease(SHARP_TURN), [5, 5, 0], 2), false);
  // SHARP_TURN itself: 10° = 10π/180 = π/18 = 0.174533 rad.
  assert.ok(Math.abs(SHARP_TURN - 0.174533) < 1e-6);
  // Folded right back onto the floor: far corner (15,0,0), the second face's normal (0,10,0) × (10,0,0) = (0,0,−100),
  // a turn of 180°, but the far corner lies on the floor's plane, not above it: a knife edge, nothing to round.
  const folded = { ...crease(0), points: [5, 0, 0, 15, 0, 0, 5, 10, 0, 15, 0, 0] };
  assert.equal(insideCornerNear(folded, [5, 5, 0], 2), false);
});

test("a point still in one direction but moving in another is not held", () => {
  // Point 0 near the red dot moves only along y, or only along z: it isn't clamped.
  for (const d of [
    [0, 1, 0],
    [0, 0, 1],
  ]) {
    const r = { ...crease(0), displacement: [...d, 1, 0, 0, 1, 0, 0, 1, 0, 0] };
    assert.equal(heldNear(r, [5, 0, 0], 2), false, `moving ${d}`);
  }
});

test("the suggestions' titles and fixed words, the list's classes and the summary's plain tag", () => {
  const r = resultOf(crease(Math.PI / 2, [5, 0, 0], true), pla, setUp);
  const s = suggestionsOf(r);
  assert.deepEqual(
    s.map((x) => x.title),
    ["Only a smaller load fixes this by itself: keep it to about 891 N.", "Use a stronger material", "Print it so the layers run along the stress"],
  );
  const box = suggestSection(new Window().document as unknown as Document, r)!;
  assert.equal(box.querySelectorAll("ol.testlab-suggest-list > li").length, 3);
  assert.equal(box.querySelectorAll("li > strong").length, 3);
  // Elements made with no class get none (not the word "undefined").
  assert.equal(box.querySelector("summary")!.getAttribute("class"), null);
  assert.equal(box.querySelector("li")!.getAttribute("class"), null);
  // PLA's strength is a tensile one, where a test bar broke: the aim is that it doesn't break.
  // Said only where the list doesn't open with the one thing that works: at 0.8, PC (0.8 × 56 / 35 = 1.28) holds.
  assert.equal(box.querySelector(".testlab-suggest-intro"), null);
  const holds = suggestSection(new Window().document as unknown as Document, resultOf({ ...r.answer, safetyFactor: 0.8 }, pla, setUp))!;
  assert.equal(holds.querySelector(".testlab-suggest-intro")!.textContent, "Aim for a safety factor of 2 or more, so it doesn't break.");
});

test("stronger materials come strongest first, at most three, the gain from the strongest", () => {
  // A PETG part (23 MPa across the layers) at SF 0.5, offered other filaments by strength across the layers: PC 56,
  // 0.5 × 56/23 = 1.21739 (1.22); PA6-CF 48, 0.5 × 48/23 = 1.04348 (1.04); PAHT-CF 47, 0.5 × 47/23 = 1.02174 (1.02).
  // The library's own first three stronger filaments are PLA (35), ABS (32) and PLA Tough (39), so getting PC, PA6-CF
  // and PAHT-CF shows both the sort and the cut at three. PLA Tough, PLA, PET-CF (35), ABS and ASA (31) are stronger
  // than PETG too but past the three; the metals are not filaments.
  const r = resultOf({ ...crease(-Math.PI / 2), safetyFactor: 0.5 }, petg, setUp);
  const m = suggestionsOf(r).find((x) => x.id === "material")!;
  assert.match(m.words, /^PC \(polycarbonate\): about 1\.22; PA6-CF \(nylon, carbon fibre\): about 1\.04; PAHT-CF \(nylon, carbon fibre\): about 1\.02\. /);
  assert.doesNotMatch(m.words, /Tough|ABS|Aluminium|Steel/);
  assert.equal(m.gain, "about 1.22");
  assert.equal(MOST_MATERIALS, 3);
});

test("the strongest material is offered nothing stronger, and never itself", () => {
  // Aluminium 7075-T6 (430 MPa) is the strongest metal and PC (56 across) the strongest filament: no material
  // suggestion for either.
  for (const id of ["aluminium-7075", "pc"]) {
    const strongest = { name: materialLibrary().get(id)!.name, mechanical: materialLibrary().get(id)!.mechanical! };
    const s = suggestionsOf(resultOf({ ...crease(-Math.PI / 2), safetyFactor: 0.5 }, strongest, setUp));
    assert.equal(
      s.find((x) => x.id === "material"),
      undefined,
      id,
    );
  }
  // Steel at SF 0.00117: its own "gain" 0.00117 × 248211262.554061 / 248211262.554061 rounds to 0.0011700000000000002,
  // one step above SF in floating point: steel still never suggests itself. 7075: 0.00117 × 430 / 248.2113 =
  // 0.0020269, 0.00203; 6061 is only 276 / 248.2113 = 1.112 times as strong, under MATERIAL_MARGIN.
  const st = suggestionsOf(resultOf({ ...crease(-Math.PI / 2), safetyFactor: 0.00117 }, steel, setUp)).find((x) => x.id === "material")!;
  assert.match(st.words, /^Aluminium 7075-T6: about 0\.00203\. /);
});

test("layers are suggested only for a printed material that is stronger along them", () => {
  const custom = (base: Mechanical, printed: boolean, along: number, across: number) => ({ name: "Test stuff", mechanical: { ...base, printed, strength: { alongLayers: along, acrossLayers: across } } });
  const ids = (material: { name: string; mechanical: Mechanical }) => suggestionsOf(resultOf(crease(-Math.PI / 2), material, setUp)).map((x) => x.id);
  // Printed, equally strong both ways: laying it differently gains nothing.
  assert.ok(!ids(custom(pla.mechanical, true, 35e6, 35e6)).includes("layers"));
  // Not printed, though stronger one way: it has no layers to lay.
  assert.ok(!ids(custom(pla.mechanical, false, 39e6, 35e6)).includes("layers"));
  // Printed and stronger along: offered (the control).
  assert.ok(ids(custom(pla.mechanical, true, 39e6, 35e6)).includes("layers"));
});

test("a load to keep below 1 is given to three significant figures", () => {
  // SF 0.0246 under one 1 N load: SF 2 at 1 × 0.0246 / 2 = 0.0123 N, three figures 0.0123 (not 0.012).
  const r = resultOf({ ...crease(-Math.PI / 2), safetyFactor: 0.0246 }, pla, { ...setUp, loads: [load({ amount: 1 })] });
  assert.match(suggestionsOf(r).find((x) => x.id === "load")!.words, /keep the load to about 0\.0123 N\./);
});

test("a suggestion that reaches exactly 1 is short, not still breaking, and one at exactly the target reaches it, unless that is only its best", () => {
  // A made-up print of 28 MPa (28e6 Pa) across its layers and 56 along them, where the strongest other filament is PC at 56 across
  // them: a stronger material and the layers each give exactly 56 / 28 = 2 times the safety factor.
  const half = { ...pla, name: "Half of PC", mechanical: { ...pla.mechanical, strength: { ...pla.mechanical.strength, alongLayers: 56e6, acrossLayers: 28e6 } } as Mechanical };
  const reach = (safetyFactor: number) => Object.fromEntries(suggestionsOf(resultOf({ ...crease(0), safetyFactor }, half, setUp)).map((x) => [x.id, x.reach]));
  // 0.5 × 2 = 1: it holds, with nothing to spare.
  assert.deepEqual(reach(0.5), { load: "target", material: "short", layers: "short" });
  // 1 × 2 = 2, the target. The layers give at most that, so they are never said to reach it.
  assert.deepEqual(reach(1), { material: "target", load: "target", layers: "short" });
});

test("a part that holds with little to spare: the smaller load is said as a sentence, and the aim is said even where the load is all there is", () => {
  // PLA at 1.5: 9,800 × 1.5 / 2 = 7,350 N.
  const line = (r: ReturnType<typeof resultOf>) => suggestionsOf(r).find((x) => x.id === "load")!;
  const r = resultOf({ ...crease(0), safetyFactor: 1.5 }, pla, setUp);
  assert.equal(line(r).title, "Load it less");
  assert.equal(line(r).line, "Keep it to about 7,350 N for a safety factor of 2.");
  // Aluminium 7075-T6 is the library's strongest stock that isn't printed, so only the load is left to change.
  const best = resultOf({ ...crease(0), safetyFactor: 1.5 }, mat("aluminium-7075", "Aluminium 7075-T6"), setUp);
  assert.deepEqual(suggestionsOf(best).map((x) => x.id), ["load"]);
  const box = suggestSection(new Window().document as unknown as Document, best)!;
  assert.equal(box.querySelector(".testlab-suggest-intro")!.textContent, "Aim for a safety factor of 2 or more, so it doesn't bend for good.");
  // Each suggestion's own line, then its working folded away under Details.
  const li = box.querySelector("li[data-suggest=load]")!;
  assert.equal(li.querySelector("p.testlab-suggest-gain")!.textContent, "Keep it to about 7,350 N for a safety factor of 2.");
  const sums = li.querySelector("details.fold.testlab-suggest-sums.testlab-suggest-sums-load")!;
  assert.equal(sums.querySelector("summary")!.textContent, "Details");
});
