// TestLab H4c's heat results (heat-results.ts) by hand: the answer's checks each broken and at 0.9×/1.1× of their
// limits, the round-off floor of the heat books worked out, the words, the colours. On the real kernel: packages/testing
// journeys/testlab-heat-study.journey.ts (seeded answers never refused, planted slips caught) and
// journeys/testlab-heat-run.journey.ts (bars against Fourier's law through the page).
import { test } from "node:test";
import assert from "node:assert/strict";
import { materialLibrary, type HeatTest, type HeatTestResult } from "@fission/core";
import { limitParts, strayParts } from "../src/heat-results.ts";
import { SUGGESTS } from "./shape-words.ts";
const { Window } = await import("happy-dom");
import {
  faceAreas,
  groupFlowWords,
  heatAnswerProblem,
  heatCardLines,
  heatColours,
  heatResultOf,
  heatScale,
  heatSetUpOf,
  heatLimitWords,
  heatResultSection,
  heatSummaryText,
  MAX_HEAT_IMBALANCE,
  MAX_HEAT_RESIDUAL,
  MAX_POWER_MISS,
  outsideWords,
  filmLayerOf,
  FILM_CELLS,
  SCALE_COLOURS,
  temperatureWords,
  type HeatStudy,
} from "../src/index.ts";

/**
 * A right-angle triangle with legs of 10 mm on face 0 at 100, 60 and 20 °C. The test holds face 1 at 100 °C, heats
 * face 2 by 2 W and cools face 0 (the triangle, 50 mm²) with h = 500 at 20 °C. The books: the hold supplies 1 W, the
 * heater 2 W, the cooling carries 3 W away: 1 + 2 = 3.
 */
const TEST: HeatTest = { conductivity: 1, held: [{ faces: [1], temperature: 100 }], heated: [{ faces: [2], power: 2 }], cooled: [{ faces: [0], coefficient: 500, ambient: 20 }] };
const answer = (over: Partial<HeatTestResult> = {}): HeatTestResult => ({
  points: [0, 0, 0, 10, 0, 0, 0, 10, 0],
  triangles: [0, 1, 2],
  triangleFaces: [0],
  temperature: [100, 60, 20],
  flux: [0, 0, 0, 0, 0, 0, 0, 0, 0],
  hottest: 100,
  hottestAt: [0, 0, 0],
  coldest: 20,
  coldestAt: [0, 10, 0],
  maxFlux: 5,
  maxFluxAt: [0, 0, 0],
  supplied: [1],
  heated: [2],
  convected: [3],
  outside: 0,
  size: 1,
  nodes: 10,
  elements: 1,
  worstQuality: 0.9,
  method: "direct",
  iterations: 1,
  relativeResidual: 1e-14,
  ...over,
});

/**
 * heatScale by hand: heat moved |1| + |2| + |3| = 6 W. The floor: the part's conductance across its box, k = 1 W/(m·K)
 * × the box's diagonal √(10² + 10²) = 14.1421 mm = 0.0141421 m, so 0.0141421 W/K; the film, h = 500 W/(m²·K) × the
 * cooled face's 50 mm² = 5e-5 m², so 0.025 W/K; together 0.0391421 W/K, times the largest temperature's size, 100 + 1
 * = 101 K: 3.95336 W. The scale: 6 + 3.95336 = 9.95336 W.
 */
const SCALE = 6 + (Math.SQRT2 * 10 * 1e-3 + 500 * 50e-6) * 101;

test("faceAreas and heatScale by hand", () => {
  assert.deepEqual([...faceAreas(answer())], [[0, 50]]); // half of 10 × 10
  assert.ok(Math.abs(heatScale(answer(), TEST) - SCALE) < 1e-12, `${heatScale(answer(), TEST)} against ${SCALE}`);
  assert.ok(Math.abs(SCALE - 9.95336) < 1e-5);
});

test("a sound answer checks out; the heat books at 0.9× of the limit pass and at 1.1× are refused", () => {
  assert.equal(heatAnswerProblem(answer(), TEST), null);
  const slip = (share: number) => answer({ convected: [3 - share * MAX_HEAT_IMBALANCE * SCALE] });
  assert.equal(heatAnswerProblem(slip(0.9), TEST), null);
  assert.match(heatAnswerProblem(slip(1.1), TEST)!, /the heat put in and taken out don't balance/);
  // The other way too.
  assert.match(heatAnswerProblem(answer({ convected: [3 + 1.1 * MAX_HEAT_IMBALANCE * SCALE] }), TEST)!, /don't balance/);
});

test("a heater's watts at 0.9× of MAX_POWER_MISS pass and at 1.1× are refused; a flux heater is not compared", () => {
  const off = (share: number) => {
    const h = 2 * (1 + share * MAX_POWER_MISS);
    return answer({ heated: [h], convected: [1 + h] });
  };
  assert.equal(heatAnswerProblem(off(0.9), TEST), null);
  assert.match(heatAnswerProblem(off(1.1), TEST)!, /Heat 1 didn't get the power asked/);
  assert.equal(heatAnswerProblem(off(1.1), { ...TEST, heated: [{ faces: [2], flux: 1000 }] }), null);
});

test("the solver's residual at 0.9× of MAX_HEAT_RESIDUAL passes and at 1.1× is refused", () => {
  assert.equal(heatAnswerProblem(answer({ relativeResidual: 0.9 * MAX_HEAT_RESIDUAL }), TEST), null);
  assert.match(heatAnswerProblem(answer({ relativeResidual: 1.1 * MAX_HEAT_RESIDUAL }), TEST)!, /didn't settle/);
});

test("every other check, broken one at a time, refuses with its own words", () => {
  const cases: [Partial<HeatTestResult>, RegExp][] = [
    [{ temperature: [100, 60] }, /its lists don't fit together/],
    [{ flux: [0, 0, 0] }, /its lists don't fit together/],
    [{ points: [] , temperature: [], flux: [] }, /its lists don't fit together/],
    [{ triangles: [0, 1, 3] }, /its surface doesn't fit together/],
    [{ triangleFaces: [] }, /its surface doesn't fit together/],
    [{ triangles: [], triangleFaces: [] }, /its surface doesn't fit together/],
    [{ supplied: [] }, /the heat each group moves/],
    [{ heated: [2, 0] }, /the heat each group moves/],
    [{ convected: [] }, /the heat each group moves/],
    [{ temperature: [100, NaN, 20] }, /a number in it isn't one/],
    [{ outside: Infinity }, /a number in it isn't one/],
    [{ hottestAt: [0, NaN, 0] }, /a number in it isn't one/],
    [{ outside: -1 }, /below 0/],
    [{ hottest: 90 }, /hottest and coldest aren't/],
    [{ coldest: 30 }, /hottest and coldest aren't/],
    [{ hottest: 10, coldest: 20, temperature: [15, 15, 15] }, /hottest and coldest aren't/],
  ];
  for (const [over, why] of cases) assert.match(heatAnswerProblem(answer(over), TEST) ?? "(none)", why, JSON.stringify(over));
});

test("words by hand: temperatures, each group's flow, the stray warning", () => {
  assert.equal(temperatureWords(80.44), "80.4 °C");
  assert.equal(temperatureWords(-3.04), "−3 °C");
  assert.equal(temperatureWords(-0.04), "0 °C"); // rounds to −0, said as 0
  assert.equal(temperatureWords(1200), "1,200 °C");
  assert.equal(groupFlowWords("held", 3.2, 3.2), "puts 3.2 W in");
  assert.equal(groupFlowWords("held", -3.2, 3.2), "takes 3.2 W out");
  assert.equal(groupFlowWords("heated", 5, 5), "puts 5 W in");
  assert.equal(groupFlowWords("cooled", 8.2, 8.2), "takes 8.2 W away");
  assert.equal(groupFlowWords("cooled", -1, 1), "warms the part by 1 W"); // its fluid is warmer than the part there
  // Round-off: under a billionth of the largest flow is no flow.
  assert.equal(groupFlowWords("held", 0.9e-9, 1), "moves no heat");
  assert.equal(groupFlowWords("held", 1.1e-9, 1), "puts 0.0000000011 W in");
  assert.equal(outsideWords(stray(0)), null);
  assert.match(outsideWords(stray(3))!, /goes 3 °C past the temperatures you set/);
  assert.match(outsideWords(stray(1e-9))!, /goes 0.000000001 °C past/, "any amount above 0 is said: never hidden");
});

/** A straying answer (`outside` K) on a mesh `size` mm apart, `k` W/(m·K), cooled by each film coefficient of `hs`. */
function stray(outside: number, size = 2.5, k = 0.182, hs: number[] = [], mesh?: "coarse" | "normal" | "fine") {
  return {
    answer: { outside, size },
    test: { conductivity: k, cooled: hs.map((coefficient) => ({ faces: [0], coefficient, ambient: 20 })) },
    setUp: { mesh },
  };
}

test("H4m: the film layer by hand: PLA in water at 10,000 W/(m²·K) on a 2.5 mm mesh", () => {
  // Inside the part heat flows as k·dT/dx; into the water it leaves as h·(T − fluid). The two balance over a length
  // k/h = 0.182 / 10,000 m = 1.82e-5 m = 0.0182 mm: across about that, next to a face held at another temperature, the
  // temperature turns from the hold's to the water's. Points 2.5 mm apart span 2.5 / 0.0182 = 137.4 such layers
  // (the cell Biot number h·size/k = 10,000 × 0.0025 / 0.182 = 137.36).
  const f = filmLayerOf({ conductivity: 0.182, cooled: [{ faces: [0], coefficient: 500, ambient: 20 }, { faces: [1], coefficient: 10_000, ambient: 20 }] }, 2.5)!;
  assert.equal(f.group, 1, "the strongest fluid, the second group");
  assert.ok(Math.abs(f.layer - 0.0182) < 1e-12, `layer ${f.layer}`);
  assert.ok(Math.abs(f.cells - 137.3626373626) < 1e-6, `cells ${f.cells}`);
  // Clears near FILM_CELLS (10) layers per point spacing: 0.182 mm, (2.5 / 0.182)³ = 13.736³ = 2,591.8 times the points, said as 2,592.
  assert.ok(Math.abs(f.clearsAt - 0.182) < 1e-12);
  assert.equal(filmLayerOf({ conductivity: 0.182 }, 2.5), null, "nothing cooled: no film layer");
  assert.equal(filmLayerOf({ conductivity: 0.182, cooled: [] }, 2.5), null);
  const w = outsideWords(stray(14.02, 2.5, 0.182, [500, 10_000]))!;
  assert.equal(
    w,
    "Check this one: somewhere the answer goes 14 °C past the temperatures you set, which the real part can't do. " +
      "Cooling 2 takes heat so strongly that where its faces meet a face held or cooled at another temperature, the temperature changes across a layer about 0.0182 mm thin, far thinner than this mesh's points, about 2.5 mm apart, can follow. " +
      "So don't trust the temperatures near there, nor the heat moved through those faces; further away the temperatures are less affected. " +
      "A mesh clears it only once its points are about 0.182 mm apart, about 2,592 times the points of this run. Check the mesh, under the result, runs Fine and shows how much of it is left.",
  );
});

test("H4m: aluminium in the same water has a 16 mm layer, so its stray (if any) is said without one", () => {
  // k/h = 160 / 10,000 m = 16 mm; 2.5 mm points span 0.156 of it: the mesh follows the layer.
  const f = filmLayerOf({ conductivity: 160, cooled: [{ faces: [0], coefficient: 10_000, ambient: 20 }] }, 2.5)!;
  assert.ok(Math.abs(f.layer - 16) < 1e-9 && Math.abs(f.cells - 0.15625) < 1e-12);
  const w = outsideWords(stray(0.5, 2.5, 160, [10_000]))!;
  assert.doesNotMatch(w, /layer/);
  assert.match(w, /The mesh is too coarse near where it strays, so don't trust the temperatures there; further away they are less affected\. Check the mesh, under the result, runs Fine and shows whether it clears\.$/);
});

test("H4m: FILM_CELLS boundary: 0.9× says no layer, 1.1× names it", () => {
  assert.equal(FILM_CELLS, 10);
  // h·size/k = 10 at size = 10·k/h: PLA in water at 1,000 is 10 × 0.182 / 1,000 m = 1.82 mm.
  const at = (share: number) => outsideWords(stray(1, 1.82 * share, 0.182, [1_000]))!;
  assert.doesNotMatch(at(0.9), /layer/);
  assert.match(at(1.1), /Cooling 1 takes heat so strongly .* layer about 0.182 mm thin/);
});

test("H4m: no promise that a finer mesh shrinks it; a Fine run or one from Check the mesh isn't sent to Check the mesh", () => {
  for (const mesh of [undefined, "coarse", "normal", "fine"] as const) {
    for (const hs of [[], [10_000]]) {
      const w = outsideWords(stray(2, 2.5, 0.182, hs, mesh))!;
      assert.doesNotMatch(w, /should shrink|Run it again/, `${mesh} ${hs}`);
      assert.equal(/Check the mesh/.test(w), mesh !== "fine", `${mesh} ${hs}`);
    }
  }
  // Fine with a thin layer still says the spacing that clears it.
  // (1.24 / 0.182)³ = 6.8132³ = 316.26, said to three figures.
  assert.match(outsideWords(stray(15.6, 1.24, 0.182, [10_000], "fine"))!, /only once its points are about 0.182 mm apart, about 316 times the points of this run\.$/);
});

const STUDY: HeatStudy = {
  id: "study-2",
  name: "Heat study 1",
  kind: "heat",
  body: { ref: { kind: "body", id: "body:feature-1" as never }, label: "Body 1" },
  material: "pla",
  held: [{ id: "held-3", faces: [{ ref: { kind: "face", id: "f1" as never }, label: "Top face" }], temperature: 100 }],
  heated: [{ id: "heater-4", faces: [{ ref: { kind: "face", id: "f2" as never }, label: "Front face" }], amount: 2, unit: "W" }],
  cooled: [{ id: "cooler-5", faces: [{ ref: { kind: "face", id: "f0" as never }, label: "Bottom face" }], fluid: "water", temperature: 20 }],
  mesh: "normal",
};

test("the card and the summary by hand", () => {
  const r = heatResultOf(answer(), TEST, heatSetUpOf(STUDY, { name: "PLA", conductivity: 0.182 }));
  assert.deepEqual(heatCardLines(r), [
    { label: "Part", words: "Body 1" },
    { label: "Made of", words: "PLA (lets heat through at 0.182 W/(m·K))" },
    { label: "Hold 1", words: "Held at 100 °C on 1 face: puts 1 W in" },
    { label: "Heat 1", words: "2 W on 1 face: puts 2 W in" },
    { label: "Cooling 1", words: "Water at 20 °C (500 W/(m²·K)) on 1 face: takes 3 W away" },
  ]);
  assert.equal(heatSummaryText(r).split("\n")[0], "TestLab heat result: hottest 100 °C, coldest 20 °C");
  assert.equal(heatSummaryText(r).split("\n").at(-1), "An estimate, not a promise.");
  // Out of date (bug-reports #33, A4-6): said on the second line.
  assert.equal(heatSummaryText(r, "C", true).split("\n")[1], "Out of date: the design changed since this was run.");
  assert.equal(heatSummaryText(r, "C", true).split("\n").length, heatSummaryText(r).split("\n").length + 1);
  // The set-up is a copy: a later edit to the study doesn't change what the card says was tested.
  STUDY.held[0].faces[0].label = "Renamed";
  assert.equal(r.setUp.groups[0].faces[0].label, "Top face");
});

test("colours: coldest the first stop, hottest the last, halfway the middle; one temperature all the first", () => {
  const r = heatResultOf(answer(), TEST, heatSetUpOf(STUDY, { name: "PLA", conductivity: 0.182 }));
  // The surface's three corners on the one face, in order: 100 °C (top of the scale), 60 (halfway), 20 (bottom).
  const want = [...SCALE_COLOURS[4], ...SCALE_COLOURS[2], ...SCALE_COLOURS[0]];
  heatColours(r).forEach((x, i) => assert.ok(Math.abs(x - want[i]) < 1e-12, `${i}`));
  const flat = heatResultOf(answer({ temperature: [20, 20, 20], hottest: 20, coldest: 20 }), TEST, r.setUp);
  assert.deepEqual(heatColours(flat), [...SCALE_COLOURS[0], ...SCALE_COLOURS[0], ...SCALE_COLOURS[0]]);
  // The mesh is the surface where it is (heat doesn't move the part).
  assert.deepEqual(r.mesh.positions, [0, 0, 0, 10, 0, 0, 0, 10, 0]);
});

// Past what the material can take (Ben's 100 W PLA study, 5 Dec, hottest 107,128.6 °C): PLA's own limits from its
// sheet, 57 °C (heat deflection at 0.45 MPa) and 160 °C (melting). The answer is never capped, only said for what it is.
const PLA = materialLibrary().get("pla")!.thermal!;

test("heat limits by hand: past melting, past softening, and at or under them nothing", () => {
  const limits = PLA.limits!;
  assert.deepEqual([limits.softens, limits.melts], [57, 160]);
  // Ben's answer: 107,128.6 > 160, so the melting words, his number unchanged and both limits named.
  assert.equal(
    heatLimitWords({ hottest: 107128.6 }, "PLA", limits),
    "Far too hot for PLA: the hottest place, 107,128.6 °C, is past where PLA melts (160 °C), and it starts to soften at 57 °C. The test treats the part as solid at any temperature, so a real part would soften and melt long before it got this hot. Read this as much more heat than the part can take, not as a temperature it would reach.",
  );
  // 100 °C: past 57 but under 160, so the softening words.
  assert.equal(
    heatLimitWords({ hottest: 100 }, "PLA", limits),
    "Hot for PLA: the hottest place, 100 °C, is past 57 °C, where PLA starts to soften and lose strength. The test treats the part as solid at any temperature, so a real part may sag or bend out of shape where it is this hot.",
  );
  assert.equal(heatLimitWords({ hottest: 40 }, "PLA", limits), null, "a warm part: nothing");
  assert.equal(heatLimitWords({ hottest: 107128.6 }, "PLA", undefined), null, "no limits known: nothing said (never guessed)");
  assert.equal(heatLimitWords({ hottest: Number.NaN }, "PLA", limits), null, "not a number is the answer check's job, not this one's");
});

test("heat limits at 0.9×, 1×, 1.1× of each: exactly at a limit isn't past it", () => {
  const limits = PLA.limits!;
  const kind = (t: number) => {
    const w = heatLimitWords({ hottest: t }, "PLA", limits);
    return w === null ? "none" : w.startsWith("Far too hot") ? "melts" : "softens";
  };
  // 0.9 × 57 = 51.3, 1.1 × 57 = 62.7; 0.9 × 160 = 144, 1.1 × 160 = 176.
  assert.deepEqual([0.9 * 57, 57, 1.1 * 57, 0.9 * 160, 160, 1.1 * 160].map(kind), ["none", "none", "softens", "softens", "softens", "melts"]);
  // Past the heat test's own top temperature (10,000 °C) the number is still shown, with the same words.
  assert.match(heatLimitWords({ hottest: 25_000 }, "PLA", limits)!, /the hottest place, 25,000 °C, is past where PLA melts/);
  // A metal's working limit: aluminium past 170 °C softens, past 582 °C melts.
  const al = materialLibrary().get("aluminium-6061")!.thermal!.limits!;
  assert.match(heatLimitWords({ hottest: 200 }, "Aluminium 6061-T6", al)!, /^Hot for Aluminium 6061-T6: the hottest place, 200 °C, is past 170 °C,/);
  assert.match(heatLimitWords({ hottest: 600 }, "Aluminium 6061-T6", al)!, /past where Aluminium 6061-T6 melts \(582 °C\)/);
});

test("the card and the summary carry the limit warning first, as an alert; a cool answer has none", () => {
  const hot = heatResultOf(answer({ hottest: 107128.6, temperature: [107128.6, 60, 20] }), TEST, heatSetUpOf(STUDY, { name: "PLA", conductivity: 0.182, limits: PLA.limits }));
  const lines = heatSummaryText(hot).split("\n");
  assert.equal(lines[0], "TestLab heat result: hottest 107,128.6 °C, coldest 20 °C");
  assert.match(lines[1], /^Far too hot for PLA: the hottest place, 107,128\.6 °C/);
  const doc = new Window().document as unknown as Document;
  const box = heatResultSection(doc, hot, false, "C");
  const w = box.querySelector(".testlab-heat-limit")!;
  assert.equal(w.getAttribute("role"), "alert");
  assert.equal(w.getAttribute("data-past"), "melts");
  // The headline and one plain line in sight, both limits and the number in it; the reason behind Why?, in the same box.
  assert.deepEqual([...w.children].map((e) => e.tagName), ["STRONG", "P", "DETAILS"]);
  assert.equal(w.querySelector("strong")!.textContent, "Far too hot for PLA.");
  assert.equal(w.querySelector(":scope > p")!.textContent, "107,128.6 °C at the hottest spot; PLA starts to soften at 57 °C and melts at 160 °C, so a real part would soften and melt long before it got this hot.");
  const why = w.querySelector<HTMLDetailsElement>("details.fold")!;
  assert.equal(why.open, false);
  assert.equal(why.querySelector("summary")!.textContent, "Why?");
  assert.equal(why.querySelector("p")!.textContent, "The test treats the part as solid at any temperature, so its number keeps climbing. Read it as much more heat than the part can take, not as a temperature it would reach.");
  // The hottest box still shows the number as worked out (never capped).
  assert.equal(box.querySelector('[data-which="hottest"] .testlab-heat-extreme-value')!.textContent, "107,128.6 °C");
  const warm = heatResultOf(answer(), TEST, heatSetUpOf(STUDY, { name: "PLA", conductivity: 0.182, limits: PLA.limits }));
  assert.equal(heatResultSection(doc, warm, false, "C").querySelector(".testlab-heat-limit")!.getAttribute("data-past"), "softens", "100 °C PLA: softening");
  const cool = heatResultOf(answer({ hottest: 50, temperature: [50, 30, 20] }), TEST, warm.setUp);
  assert.equal(heatResultSection(doc, cool, false, "C").querySelector(".testlab-heat-limit"), null);
  assert.ok(!heatSummaryText(cool).includes("soften"));
});

test("hand-worked: each heat warning as a headline and one plain line, nothing of its trust left to the fold", () => {
  const limits = PLA.limits!;
  const at = (t: number) => limitParts({ hottest: t }, "PLA", limits);
  assert.equal(at(57), null);
  assert.equal(at(100)!.head, "Too hot for PLA.");
  assert.equal(at(100)!.line, "100 °C at the hottest spot; PLA starts to soften and lose strength at 57 °C, so a real part may sag or bend out of shape there.");
  // Past it by less than the words show: "just past", never "57 °C ... softens at 57 °C" as if it hadn't passed.
  assert.match(at(57.01)!.line, /^Just past 57 °C at the hottest spot; /);
  assert.match(at(160.01)!.line, /^Just past 160 °C at the hottest spot; /);
  assert.match(limitParts({ hottest: 100 }, "PLA", limits, "F")!.line, /^212 °F at the hottest spot; PLA starts to soften and lose strength at 134\.6 °F/);

  assert.equal(strayParts(stray(0)), null);
  // Aluminium in water (a 16 mm layer the mesh follows): where it strays isn't known, so the whole answer is doubted a little.
  assert.deepEqual(strayParts(stray(3, 2.5, 160, [10_000])), {
    head: "Part of this answer can't be right.",
    line: "Somewhere the answer goes 3 °C past the temperatures you set, which the real part can't do. Don't trust the temperatures near there; further away they are less affected.",
    why: "The mesh is too coarse near where it strays. Check the mesh, under the result, runs Fine and shows whether it clears.",
  });
  // PLA in water: the cooling is named in the headline, and the heat through it is doubted in sight too.
  assert.deepEqual(strayParts(stray(17.4, 10, 0.182, [10_000])), {
    head: "Don't trust the numbers near Cooling 1.",
    line: "Somewhere the answer goes 17.4 °C past the temperatures you set, which the real part can't do. The heat moved through Cooling 1's faces isn't to be trusted either; further away the temperatures are less affected.",
    why: "Cooling 1 takes heat so strongly that where its faces meet a face held or cooled at another temperature, the temperature changes across a layer about 0.0182 mm thin, far thinner than this mesh's points, about 10 mm apart, can follow. A mesh clears it only once its points are about 0.182 mm apart, about 165,877 times the points of this run. Check the mesh, under the result, runs Fine and shows how much of it is left.",
  });
  assert.doesNotMatch(strayParts(stray(2, 2.5, 0.182, [10_000], "fine"))!.why, /Check the mesh/);
  // The numbers are the summary's own (outsideWords, heatLimitWords), and no word suggests a change of shape.
  for (const p of [at(100)!, at(1000)!, strayParts(stray(3, 2.5, 160, [10_000]))!, strayParts(stray(17.4, 10, 0.182, [10_000]))!]) for (const w of [p.head, p.line, p.why]) assert.doesNotMatch(w, SUGGESTS);
});
