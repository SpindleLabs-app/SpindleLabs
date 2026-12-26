// Check the mesh for heat studies (heat-check.ts, H4k): the heat moved, the span and each change worked by hand (the
// kernel's own L numbers from the H4k probe), SETTLED at 0.9× and 1.1× for a temperature and for the heat moved, the
// heaters-only case, every line of words, the section, and Ben's patent rule over hand cases and 500 seeded ones. H4l:
// the stray line and its rule (Fine's stray within 5% of the span) by hand at 0.9×/1.1×, and Show Fine's result. H4n:
// a stray Fine whose spacing is still FILM_CELLS or more of the strongest cooling's film layer names that layer, by
// hand on the kernel's plate, at 0.9×/1.1× of FILM_CELLS, and never without a stray.
import { test } from "node:test";
import assert from "node:assert/strict";
import { setPlanGate, type HeatTest, type HeatTestResult } from "@fission/core";
import { changeWords, HEAT_CHECK_ABOUT, heatCheckLines, heatCheckOf, heatCheckSection, heatCheckText, heatMoved, heatPlainWords, heatSeenWords, heatVerdictWords, movedChangeWords, spanChange, strayWithin, strayWords, temperatureSpan, TINY, type HeatCheck, type HeatCheckUi } from "../src/heat-check.ts";
import { SETTLED } from "../src/mesh-check.ts";
import { FILM_CELLS } from "../src/heat-results.ts";

const { Window } = await import("happy-dom");

/** An answer with these numbers (the rest a stand-in triangle: the check reads only these). */
function answer(o: { hottest: number; coldest: number; supplied?: number[]; heated?: number[]; convected?: number[]; nodes?: number; size?: number; outside?: number }): HeatTestResult {
  return {
    points: [0, 0, 0, 1, 0, 0, 0, 1, 0],
    triangles: [0, 1, 2],
    triangleFaces: [0],
    temperature: [o.hottest, o.coldest, o.coldest],
    flux: [0, 0, 0, 0, 0, 0, 0, 0, 0],
    hottest: o.hottest,
    hottestAt: [0, 0, 0],
    coldest: o.coldest,
    coldestAt: [1, 0, 0],
    maxFlux: 1,
    maxFluxAt: [0, 0, 0],
    supplied: o.supplied ?? [],
    heated: o.heated ?? [],
    convected: o.convected ?? [],
    outside: o.outside ?? 0,
    size: o.size ?? 5,
    nodes: o.nodes ?? 672,
    elements: 1,
    worstQuality: 0.5,
    method: "direct",
    iterations: 1,
    relativeResidual: 1e-12,
  };
}

/** The L of the H4k probe: its foot's end and its upright's inner side held at 80 °C, its upright's top in water at 20 °C. */
const L_TEST: HeatTest = { conductivity: 0.182, held: [{ faces: [3, 4], temperature: 80 }], cooled: [{ faces: [5], coefficient: 500, ambient: 20 }] };

/** Words that would suggest or offer a change of shape (Ben's patent rule), as test/mesh-check.test.ts. */
const SUGGESTS = /\b(fillets?|round(ed|ing|s)?|chamfers?|radius|radii|thick(er|en)|reshape|redesign|smooth(er)?|blend|add(ing)?|change it|try)\b/i;

test("hand-worked: the heat moved is half of every group's watts without sign (the heat in, which is the heat out)", () => {
  // A hold puts 1 W in, a heater 2 W; a second hold takes 0.4 W out and a cooling 2.6 W: in 1 + 2 = 3, out 0.4 + 2.6 = 3.
  // Half of 1 + 0.4 + 2 + 2.6 = 6 is 3.
  assert.equal(heatMoved({ supplied: [1, -0.4], heated: [2], convected: [2.6] }), 3);
  // A cooling whose fluid is the warmer warms the part (negative convected): 1 W in by it, 1 W out by a hold: 1.
  assert.equal(heatMoved({ supplied: [-1], heated: [], convected: [-1] }), 1);
  assert.equal(heatMoved({ supplied: [], heated: [], convected: [] }), 0);
});

test("hand-worked: the span reaches every hold, fluid and both runs' extremes", () => {
  // Held at 80, water at 20, the runs between: 80 − 20 = 60.
  assert.equal(temperatureSpan(L_TEST, { hottest: 80, coldest: 20.86 }, { hottest: 80, coldest: 23.63 }), 60);
  // A heater only, still air at 20: the runs' hottest 79.05 and coldest 63.8 → 79.05 − 20 = 59.05.
  const heater: HeatTest = { conductivity: 160, heated: [{ faces: [0], power: 5 }], cooled: [{ faces: [1], coefficient: 25, ambient: 20 }] };
  assert.ok(Math.abs(temperatureSpan(heater, { hottest: 79.05, coldest: 63.8 }, { hottest: 79.04, coldest: 63.8 }) - 59.05) < 1e-12);
  // Held below the fluid: a hold at −10 and air at 30: 40 even when the answers sit between.
  assert.equal(temperatureSpan({ conductivity: 1, held: [{ faces: [0], temperature: -10 }], cooled: [{ faces: [1], coefficient: 5, ambient: 30 }] }, { hottest: 25, coldest: -10 }, { hottest: 26, coldest: -10 }), 40);
});

test("hand-worked: the L on kernel 0.33.93 (H4k probe): coldest settled at 4.61% of the span, heat moved fell 13.0%, not settled", () => {
  // Normal (size 5, 672 points): 80, 20.8612 °C, the hold 0.32293 W in, the water 0.32293 W out.
  // Fine (size 2.49, 2,885 points): 80, 23.6285 °C, 0.28086 W.
  const n = answer({ hottest: 80, coldest: 20.8612, supplied: [0.32293], convected: [0.32293], nodes: 672, size: 5 });
  const f = answer({ hottest: 80, coldest: 23.6285, supplied: [0.28086], convected: [0.28086], nodes: 2885, size: 2.49 });
  const c = heatCheckOf(n, f, L_TEST);
  assert.equal(c.span, 60);
  assert.equal(c.hottestChange, 0);
  assert.equal(c.hottest, "settled");
  // Coldest: (23.6285 − 20.8612) / 60 = 2.7673 / 60 = 0.0461217: within 5%.
  assert.ok(Math.abs(c.coldestChange - 2.7673 / 60) < 1e-12);
  assert.equal(c.coldest, "settled");
  // Heat moved: half of 0.32293 + 0.32293 = 0.32293 W; (0.28086 − 0.32293) / 0.32293 = −0.04207 / 0.32293 = −0.130276.
  assert.equal(c.normal.moved, 0.32293);
  assert.equal(c.movedJudged, true);
  assert.ok(Math.abs(c.movedChange - -0.04207 / 0.32293) < 1e-12);
  assert.equal(c.moved, "drops");
  assert.equal(c.verdict, "not settled");
  assert.equal(heatVerdictWords(c), "Not settled: the heat moved changed by more than 5% from Normal to Fine.");
  assert.deepEqual(heatCheckLines(c), [
    "Normal: 672 points about 5 mm apart. Fine: 2,885 points about 2.49 mm apart.",
    "Hottest: 80 °C on Normal, 80 °C on Fine (no change): settled.",
    "Coldest: 20.9 °C on Normal, 23.6 °C on Fine (2.77 °C, 4.61% of the 60 °C span): settled.",
    "Heat moved: 0.323 W on Normal, 0.281 W on Fine (13%): fell, not settled. The watts through a held face settle slowest where it meets a sharp inside corner or a cooled face. Fine's number is the nearer of the two, and may still be off.",
    "The result above is still the run you made: this check only compares.",
  ]);
});

test("SETTLED (5%) at 0.9× and 1.1×: a temperature as a share of the span, both ways; the heat moved as a share of itself", () => {
  assert.equal(SETTLED, 0.05);
  // Held at 100, fluid at 0: span 100. Hottest 50 on Normal; Fine 54.5 is 4.5 K = 4.5% (0.9×): settled; 55.5 (1.1×) climbs.
  const t: HeatTest = { conductivity: 1, held: [{ faces: [0], temperature: 100 }], cooled: [{ faces: [1], coefficient: 5, ambient: 0 }] };
  const hot = (h: number) => heatCheckOf(answer({ hottest: 100, coldest: 50, supplied: [1], convected: [1] }), answer({ hottest: 100, coldest: h, supplied: [1], convected: [1] }), t);
  assert.equal(hot(54.5).coldest, "settled");
  assert.equal(hot(55.5).coldest, "climbs");
  assert.equal(hot(45.5).coldest, "settled");
  assert.equal(hot(44.5).coldest, "drops");
  assert.equal(hot(55.5).verdict, "not settled");
  assert.equal(heatVerdictWords(hot(55.5)), "Not settled: the coldest changed by more than 5% from Normal to Fine.");
  // The heat moved: 2 W on Normal; 2.09 W (4.5%) settled, 2.11 W (5.5%) climbs; 1.91 settled, 1.89 drops.
  const moved = (w: number) => heatCheckOf(answer({ hottest: 100, coldest: 0, supplied: [2], convected: [2] }), answer({ hottest: 100, coldest: 0, supplied: [w], convected: [w] }), t);
  assert.equal(moved(2.09).moved, "settled");
  assert.equal(moved(2.11).moved, "climbs");
  assert.equal(moved(1.91).moved, "settled");
  assert.equal(moved(1.89).moved, "drops");
  assert.equal(moved(2.09).verdict, "settled");
  // A share of the temperature itself would judge 4.5 K on 50 °C as 9%: the span is what makes 0.9× settle.
  assert.ok(Math.abs(hot(54.5).coldestChange - 0.045) < 1e-12);
});

test("heaters only: the heat moved is what was set, never judged; one temperature everywhere is settled", () => {
  const t: HeatTest = { conductivity: 160, heated: [{ faces: [0], power: 5 }], cooled: [{ faces: [1], coefficient: 25, ambient: 20 }] };
  // The kernel's aluminium bar (H4k probe): 79.0451 and 63.8222 °C on both, 5 W.
  const n = answer({ hottest: 79.0451, coldest: 63.8222, heated: [5], convected: [5] });
  const f = answer({ hottest: 79.0451, coldest: 63.8222, heated: [5], convected: [5.000001] });
  const c = heatCheckOf(n, f, t);
  assert.equal(c.movedJudged, false);
  assert.equal(c.movedChange, 0);
  assert.equal(c.verdict, "settled");
  assert.equal(heatCheckLines(c)[3], "Heat moved: 5 W, set by the heaters, so the same on any mesh.");
  assert.equal(heatVerdictWords(c), "Settled: the hottest, the coldest and the heat moved each changed by 5% or less from Normal to Fine.");
  // Nothing heated, everything held at 20 °C and air at 20: span 0, no change, settled (never a 0/0).
  const same: HeatTest = { conductivity: 1, held: [{ faces: [0], temperature: 20 }], cooled: [{ faces: [1], coefficient: 5, ambient: 20 }] };
  const z = heatCheckOf(answer({ hottest: 20, coldest: 20, supplied: [0], convected: [0] }), answer({ hottest: 20, coldest: 20, supplied: [0], convected: [0] }), same);
  assert.equal(z.span, 0);
  assert.equal(z.verdict, "settled");
  assert.equal(spanChange(20, 20, 0), 0);
  // A change on a span of 0 can't happen in a checked answer, but if it did it would never read as settled.
  assert.equal(spanChange(20, 21, 0), Infinity);
});

test("the verdict names every number that didn't settle, in order", () => {
  const t: HeatTest = { conductivity: 1, held: [{ faces: [0], temperature: 100 }], cooled: [{ faces: [1], coefficient: 5, ambient: 0 }] };
  const c = heatCheckOf(answer({ hottest: 90, coldest: 10, supplied: [1], convected: [1] }), answer({ hottest: 99, coldest: 1, supplied: [2], convected: [2] }), t);
  assert.equal(heatVerdictWords(c), "Not settled: the hottest, the coldest and the heat moved changed by more than 5% from Normal to Fine.");
  assert.match(heatCheckLines(c)[1], /^Hottest: 90 °C on Normal, 99 °C on Fine \(9 °C, 9% of the 100 °C span\): rose, not settled\. Fine's number is the nearer of the two, and may still be off\.$/);
  assert.match(heatCheckLines(c)[2], /fell, not settled/);
  assert.match(heatCheckLines(c)[3], /\(100%\): rose, not settled/);
  assert.equal(heatCheckText(c).split("\n").length, 6);
});

/** mulberry32: a small seeded generator, the same numbers for the same seed everywhere. */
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

test("500 seeded checks: the verdict matches a simple model of the rule, and no word suggests a change of shape", () => {
  for (let seed = 1; seed <= 500; seed++) {
    const r = rng(seed);
    const held = r() < 0.7;
    const a = -50 + 200 * r();
    const b = -50 + 200 * r();
    // H4n: half the coolings are strong (k/h = 1/20,000 m = 0.05 mm, 100 layers to the answers' 5 mm), half weak (200 mm).
    const h = r() < 0.5 ? 20_000 : 5;
    const t: HeatTest = { conductivity: 1, ...(held ? { held: [{ faces: [0], temperature: a }] } : { heated: [{ faces: [0], power: 1 + r() }] }), cooled: [{ faces: [1], coefficient: h, ambient: b }] };
    const lo = Math.min(a, b);
    const hi = Math.max(a, b);
    const at = (x: number) => lo + (hi - lo) * x;
    const w = 0.01 + 10 * r();
    const dw = r() < 0.3 ? 0 : (r() - 0.5) * 0.3 * w;
    // H4l: a third of the runs stray, by up to a tenth of the held-to-fluid gap (either side of 5% of the span).
    const stray = () => (r() < 0.33 ? 0.1 * (hi - lo) * r() : 0);
    const n = answer({ hottest: at(0.5 + 0.5 * r()), coldest: at(0.5 * r()), supplied: held ? [w] : [], heated: held ? [] : [w], convected: [w], outside: stray() });
    const f = answer({ hottest: at(0.5 + 0.5 * r()), coldest: at(0.5 * r()), supplied: held ? [w + dw] : [], heated: held ? [] : [w], convected: [w + dw], outside: stray() });
    const c = heatCheckOf(n, f, t);
    // The model: the span from the four numbers given; a temperature settled when it moved ≤ 5% of it; the watts ≤ 5% when held.
    const fixed = held ? [a, b] : [b]; // a heater's test has no held temperature: only the fluid's
    const span = Math.max(...fixed, n.hottest, f.hottest) - Math.min(...fixed, n.coldest, f.coldest);
    const ok = (x: number, y: number) => x === y || Math.abs(y - x) <= SETTLED * span;
    const movedOk = !held || Math.abs(dw) <= SETTLED * w;
    const strayOk = f.outside === 0 || f.outside <= SETTLED * span;
    assert.equal(c.verdict === "settled", ok(n.hottest, f.hottest) && ok(n.coldest, f.coldest) && movedOk && strayOk, `seed ${seed}`);
    // The stray line is there exactly when a run strays, and names each run that did.
    const line = strayWords(c);
    assert.equal(line !== null, n.outside > 0 || f.outside > 0, `seed ${seed}`);
    if (line !== null) assert.equal(/Normal('s answer goes| by)/.test(line), n.outside > 0, `seed ${seed}: ${line}`);
    // H4n: the film is named exactly when Fine strays with the strong cooling (100 layers per spacing, past FILM_CELLS).
    assert.equal(c.film !== null, f.outside > 0 && h === 20_000, `seed ${seed}`);
    assert.equal(heatCheckLines(c).some((l) => /film|layer/.test(l)), c.film !== null, `seed ${seed}`);
    for (const line of [heatPlainWords(c), ...heatSeenWords(c), heatVerdictWords(c), ...heatCheckLines(c), ...heatCheckLines(c, "fine")]) assert.ok(!SUGGESTS.test(line), `seed ${seed}: "${line}" suggests a change`);
  }
});

test("the patent check can fail: a line offering a fillet is caught", () => {
  assert.ok(SUGGESTS.test("Fine's number is the nearer of the two; a fillet would help."));
  assert.ok(SUGGESTS.test("Try a rounded corner."));
});

function section(ui: Partial<HeatCheckUi>) {
  const doc = new Window().document as unknown as Document;
  let started = 0;
  const box = heatCheckSection(doc, { outcome: null, busy: false, stale: false, start: () => void started++, temperature: "C", ...ui });
  return { box, started: () => started };
}

test("the section: before a check its words and button; a refusal; a check's verdict and lines; busy or out of date, no button", () => {
  const before = section({});
  assert.equal(before.box.getAttribute("aria-label"), "Check the mesh");
  assert.equal(before.box.querySelector(".testlab-meshcheck-about")!.textContent, HEAT_CHECK_ABOUT);
  const go = before.box.querySelector<HTMLButtonElement>("[data-testlab=check-mesh]")!;
  assert.equal(go.textContent, "Check the mesh");
  go.click();
  assert.equal(before.started(), 1);
  const refused = section({ outcome: { refused: "Not checked: the kernel said no." } });
  assert.equal(refused.box.querySelector(".testlab-meshcheck-refused")!.textContent, "Not checked: the kernel said no.");
  const c: HeatCheck = heatCheckOf(answer({ hottest: 80, coldest: 20.8612, supplied: [0.32293], convected: [0.32293] }), answer({ hottest: 80, coldest: 23.6285, supplied: [0.28086], convected: [0.28086] }), L_TEST);
  const done = section({ outcome: c });
  assert.equal(done.box.querySelector(".testlab-meshcheck-verdict")!.textContent, heatPlainWords(c));
  assert.deepEqual([...done.box.querySelectorAll(":scope > .testlab-meshcheck-why")].map((p) => p.textContent), heatSeenWords(c));
  const more = done.box.querySelector<HTMLDetailsElement>("details.fold.testlab-meshcheck-details")!;
  assert.equal(more.open, false);
  assert.equal(more.querySelector(".testlab-meshcheck-moved")!.textContent, heatVerdictWords(c));
  assert.equal(done.box.querySelector<HTMLElement>(".testlab-meshcheck-verdict")!.dataset.settles, "climbs");
  assert.deepEqual([...done.box.querySelectorAll(".testlab-meshcheck-lines li")].map((li) => li.textContent), heatCheckLines(c));
  assert.equal(done.box.querySelector("[data-testlab=check-mesh]")!.textContent, "Check again");
  for (const text of [...done.box.querySelectorAll("p, li, button")].map((e) => e.textContent!)) assert.ok(!SUGGESTS.test(text), text);
  assert.equal(section({ busy: true }).box.querySelector<HTMLButtonElement>("[data-testlab=check-mesh]")!.disabled, true);
  const stale = section({ stale: true }).box.querySelector<HTMLButtonElement>("[data-testlab=check-mesh]")!;
  assert.equal(stale.disabled, true);
  assert.match(stale.title, /Run again first/);
  const settled = section({ outcome: heatCheckOf(answer({ hottest: 80, coldest: 20 }), answer({ hottest: 80, coldest: 20 }), L_TEST) });
  assert.equal(settled.box.querySelector<HTMLElement>(".testlab-meshcheck-verdict")!.dataset.settles, "settled");
});

test("TINY: a change under a millionth of its measure is said as that, not as round-off digits; at 0.9× and 1.1×", () => {
  assert.equal(TINY, 1e-6);
  // The browser's box on kernel 0.33.93: the coldest 2.31e-11 °C apart on a 60 °C span (3.85e-13 of it).
  assert.equal(changeWords(58.7, 58.7 + 2.31e-11, 2.31e-11 / 60, 60), "less than a millionth of the 60 °C span");
  // 0.9 millionth of a 100 °C span (0.00009 °C) is under; 1.1 millionths (0.00011 °C) is shown: 0.00011 °C, 0.00011%.
  assert.equal(changeWords(50, 50.00009, 0.9e-6, 100), "less than a millionth of the 100 °C span");
  assert.equal(changeWords(50, 50.00011, 1.1e-6, 100), "0.00011 °C, 0.00011% of the 100 °C span");
  assert.equal(changeWords(50, 50, 0, 100), "no change");
  assert.equal(movedChangeWords(0), "no change");
  assert.equal(movedChangeWords(-0.9e-6), "less than a millionth");
  assert.equal(movedChangeWords(1.1e-6), "0.00011%");
  assert.equal(movedChangeWords(-0.130276), "13%");
});

// H4l: a stray. Held at 80 °C, water at 20 °C; Normal's coldest 16 °C (4 K below the water: outside 4), so the span is
// 80 − 16 = 64 K and 5% of it 3.2 K. Fine's stray at 0.9× of that, 0.045 × 64 = 2.88 K (coldest 17.12 °C), is within;
// at 1.1×, 0.055 × 64 = 3.52 K (coldest 16.48 °C), is not. Both Fine colds stay above 16, so the span stays 64; the
// coldest moves 1.12 K (1.75%) or 0.48 K (0.75%), settled, and the hottest and the watts don't move: only the stray decides.
function strayCheck(normalOut: number, fineOut: number, fineCold: number): HeatCheck {
  return heatCheckOf(
    answer({ hottest: 80, coldest: 16, supplied: [0.3], convected: [0.3], outside: normalOut }),
    // H4n: Fine 2.49 mm apart (the L's real Fine spacing), 6.84 of L_TEST's 0.364 mm film layers: under FILM_CELLS, so
    // these strays are judged by the H4l rule alone, with no film words (those have their own tests below).
    answer({ hottest: 80, coldest: fineCold, supplied: [0.3], convected: [0.3], outside: fineOut, size: 2.49 }),
    L_TEST,
  );
}

test("hand-worked stray (H4l): Fine's stray within 5% of the span at 0.9× settles, at 1.1× doesn't; the words say both runs'", () => {
  const within = strayCheck(4, 2.88, 17.12);
  assert.equal(within.span, 64);
  assert.equal(within.coldest, "settled");
  assert.equal(within.strayOk, true);
  assert.equal(within.verdict, "settled");
  assert.equal(
    strayWords(within),
    "Both answers go past the temperatures you set, which the real part can't do: Normal by 4 °C, Fine by 2.88 °C (4.5% of the 64 °C span), less than Normal. So near where it strays, Fine's temperatures are off by at least that much, within 5% of the span.",
  );
  const over = strayCheck(4, 3.52, 16.48);
  assert.equal(over.coldest, "settled");
  assert.equal(over.strayOk, false);
  assert.equal(over.verdict, "not settled");
  assert.equal(heatVerdictWords(over), "Not settled: Fine's answer goes past the temperatures you set by more than 5% of the span.");
  assert.match(strayWords(over)!, /Fine by 3\.52 °C \(5\.5% of the 64 °C span\), less than Normal\. .* more than 5% of the span\.$/);
  // The line sits after the heat moved and before which result is above.
  const lines = heatCheckLines(over);
  assert.equal(lines.at(-2), strayWords(over));
  assert.equal(lines.at(-1), "The result above is still the run you made: this check only compares.");
  // The rule itself at 0.9× and 1.1×, and its edges: no stray always within, any stray on a span of 0 not.
  assert.equal(strayWithin(0.9 * SETTLED * 100, 100), true);
  assert.equal(strayWithin(1.1 * SETTLED * 100, 100), false);
  assert.equal(strayWithin(0, 0), true);
  assert.equal(strayWithin(1e-9, 0), false);
});

test("stray words (H4l): none when neither strays; only Normal; only Fine; Fine more than Normal; and with another unsettled number", () => {
  assert.equal(strayWords(strayCheck(0, 0, 17)), null);
  assert.equal(heatCheckLines(strayCheck(0, 0, 17)).length, 5, "no stray line");
  assert.equal(strayWords(strayCheck(4, 0, 17)), "Normal's answer goes 4 °C past the temperatures you set, which the real part can't do; Fine's stays within them.");
  assert.equal(
    strayWords(strayCheck(0, 1, 17)),
    "Fine's answer goes 1 °C (1.56% of the 64 °C span) past the temperatures you set, which the real part can't do, though Normal's stays within them. So near where it strays, Fine's temperatures are off by at least that much, within 5% of the span.",
  );
  assert.match(strayWords(strayCheck(2, 3, 17))!, /Normal by 2 °C, Fine by 3 °C \(4\.69% of the 64 °C span\), more than Normal\./);
  assert.match(strayWords(strayCheck(3, 3, 17))!, /Fine by 3 °C \(4\.69% of the 64 °C span\), as much as Normal\./);
  // The hottest not settled too (79 → 90: 11 K of the 74 K span) and Fine straying 10 K (13.5%): both in the headline.
  const both = heatCheckOf(answer({ hottest: 79, coldest: 16, supplied: [0.3], convected: [0.3] }), answer({ hottest: 90, coldest: 17, supplied: [0.3], convected: [0.3], outside: 10 }), L_TEST);
  assert.equal(both.span, 74);
  assert.equal(heatVerdictWords(both), "Not settled: the hottest changed by more than 5% from Normal to Fine, and Fine's answer goes past the temperatures you set by more than 5% of the span.");
  for (const c of [strayCheck(4, 0, 17), strayCheck(0, 1, 17), strayCheck(4, 3.52, 16.48), both])
    for (const line of [heatVerdictWords(c), ...heatCheckLines(c)]) assert.ok(!SUGGESTS.test(line), line);
});

test("Show Fine's result (H4l): the button only with a Fine run, its words both ways, the swap, the last line; off while busy or out of date", () => {
  const c = strayCheck(0, 0, 17);
  // No Fine run (the Run was Fine, or nothing checked): no swap.
  assert.equal(section({ outcome: c }).box.querySelector("[data-testlab=show-fine]"), null);
  assert.equal(section({ outcome: { refused: "Not checked: no." }, fine: { shown: "run", toggle: () => {} } }).box.querySelector("[data-testlab=show-fine]"), null);
  let swapped = 0;
  const run = section({ outcome: c, fine: { shown: "run", toggle: () => void swapped++ } }).box;
  const swap = run.querySelector<HTMLButtonElement>("[data-testlab=show-fine]")!;
  assert.equal(swap.textContent, "Show Fine's result");
  assert.equal(swap.getAttribute("aria-pressed"), "false");
  assert.ok(!SUGGESTS.test(swap.title), swap.title);
  swap.click();
  assert.equal(swapped, 1);
  assert.equal([...run.querySelectorAll(".testlab-meshcheck-lines li")].at(-1)!.textContent, "The result above is still the run you made: this check only compares.");
  const fine = section({ outcome: c, fine: { shown: "fine", toggle: () => {} } }).box;
  assert.equal(fine.querySelector("[data-testlab=show-fine]")!.textContent, "Back to your run");
  assert.equal(fine.querySelector("[data-testlab=show-fine]")!.getAttribute("aria-pressed"), "true");
  assert.equal([...fine.querySelectorAll(":scope > .testlab-meshcheck-why")].at(-1)!.textContent, "The result above is Fine's run from this check, not the run you made: Back to your run shows yours again.");
  assert.equal(heatCheckText(c, "fine").split("\n").at(-1), "The result above is Fine's run from this check, not the run you made: Back to your run shows yours again.");
  assert.equal(section({ outcome: c, busy: true, fine: { shown: "run", toggle: () => {} } }).box.querySelector<HTMLButtonElement>("[data-testlab=show-fine]")!.disabled, true);
  assert.equal(section({ outcome: c, stale: true, fine: { shown: "run", toggle: () => {} } }).box.querySelector<HTMLButtonElement>("[data-testlab=show-fine]")!.disabled, true);
});

// H4n: the film layer named in the check. The kernel's plate (kernel 0.33.93, the H4m journey's set-up): 20 × 20 × 5 PLA
// (0.182 W/(m·K)) held at 100 °C below, one 20 × 5 side in water at 10,000 W/(m²·K), 20 °C. Normal 2.5 mm apart, Fine
// 1.24 mm; the heat moved 4.1706 W then 2.5063 W; strays 14.02 then 15.57 K (both coldests below the water's 20 °C).
const PLATE_WATER: HeatTest = { conductivity: 0.182, held: [{ faces: [0], temperature: 100 }], cooled: [{ faces: [1], coefficient: 10_000, ambient: 20 }] };
const plateCheck = (fineSize = 1.24, fineOut = 15.57) =>
  heatCheckOf(
    answer({ hottest: 100, coldest: 20 - 14.02, supplied: [4.1706], convected: [4.1706], outside: 14.02, size: 2.5 }),
    answer({ hottest: 100, coldest: 20 - fineOut, supplied: [2.5063], convected: [2.5063], outside: fineOut, size: fineSize }),
    PLATE_WATER,
  );

test("hand-worked film (H4n): the kernel's plate names Cooling 1's 0.0182 mm layer in the heat moved and the stray", () => {
  const c = plateCheck();
  // The layer k/h = 0.182 / 10,000 m = 0.0000182 m = 0.0182 mm; Fine's 1.24 mm is 1.24 / 0.0182 = 68.1 of them, past
  // FILM_CELLS (10); it clears at 10 × 0.0182 = 0.182 mm apart.
  assert.equal(c.film!.group, 0);
  assert.ok(Math.abs(c.film!.layer - 0.0182) < 1e-12);
  assert.ok(Math.abs(c.film!.cells - 1.24 / 0.0182) < 1e-9);
  assert.ok(Math.abs(c.film!.clearsAt - 0.182) < 1e-12);
  // Span: 100 °C held down to Fine's coldest 20 − 15.57 = 4.43 °C: 95.57 K. Heat moved (2.5063 − 4.1706) / 4.1706 = −39.9%.
  assert.ok(Math.abs(c.span - 95.57) < 1e-9);
  assert.equal(c.moved, "drops");
  const lines = heatCheckLines(c);
  assert.equal(
    lines[3],
    "Heat moved: 4.17 W on Normal, 2.51 W on Fine (39.9%): fell, not settled. Where Cooling 1's faces meet a face held or cooled at another temperature, the temperature changes across a layer far thinner than either mesh's points can follow (below), so the watts through those faces aren't to be trusted on either mesh. Fine's number is the nearer of the two, and may still be well off.",
  );
  // Fine's stray 15.57 / 95.57 = 16.3% of the span; the layer is 0.0182 mm, Fine's points 1.24 mm apart (68.1 layers).
  assert.equal(
    lines[4],
    "Both answers go past the temperatures you set, which the real part can't do: Normal by 14 °C, Fine by 15.6 °C (16.3% of the 95.6 °C span), more than Normal. So near where it strays, Fine's temperatures are off by at least that much, more than 5% of the span. Cooling 1 changes the temperature across a layer about 0.0182 mm thin, and Fine's points, about 1.24 mm apart, are 68.1 times that: a mesh clears it only once its points are about 0.182 mm apart.",
  );
  for (const line of [heatVerdictWords(c), ...lines]) assert.ok(!SUGGESTS.test(line), line);
});

test("FILM_CELLS at 0.9× and 1.1× of Fine's spacing (H4n): 9 layers names no film, 11 layers does", () => {
  assert.equal(FILM_CELLS, 10);
  // 0.9 × 10 × 0.0182 = 0.1638 mm is 9 layers; 1.1 × 10 × 0.0182 = 0.2002 mm is 11.
  const under = plateCheck(0.9 * FILM_CELLS * 0.0182);
  const over = plateCheck(1.1 * FILM_CELLS * 0.0182);
  assert.equal(under.film, null);
  assert.ok(!heatCheckLines(under).some((l) => /layer/.test(l)));
  assert.match(heatCheckLines(under)[3], /The watts through a held face settle slowest where it meets a sharp inside corner or a cooled face\./);
  assert.ok(Math.abs(over.film!.cells - 11) < 1e-9);
  assert.match(heatCheckLines(over)[4], /Fine's points, about 0\.2 mm apart, are 11 times that: a mesh clears it only once its points are about 0\.182 mm apart\.$/);
});

test("the film can't be named without Fine's stray (H4n): a strong cooling that meets no other temperature strays nowhere", () => {
  // Same layers (68.1), but Fine stays within the temperatures set: nothing shows the layer matters here.
  const c = plateCheck(1.24, 0);
  assert.equal(c.film, null);
  assert.ok(!heatCheckLines(c).some((l) => /layer/.test(l)));
  // A heaters-only test with the same water: the stray line names the film, the heat moved (set by the heater) doesn't.
  const heater: HeatTest = { conductivity: 0.182, heated: [{ faces: [0], power: 1 }], cooled: [{ faces: [1], coefficient: 10_000, ambient: 20 }] };
  const h = heatCheckOf(answer({ hottest: 40, coldest: 18, heated: [1], convected: [1], outside: 2 }), answer({ hottest: 40, coldest: 17, heated: [1], convected: [1], outside: 3, size: 1.24 }), heater);
  assert.notEqual(h.film, null);
  assert.equal(heatCheckLines(h)[3], "Heat moved: 1 W, set by the heaters, so the same on any mesh.");
  assert.match(heatCheckLines(h)[4], /Cooling 1 changes the temperature across a layer about 0\.0182 mm thin/);
});

test("hand-worked: the heat check's answer in one plain sentence, with what not to trust in sight", () => {
  const t: HeatTest = { conductivity: 1, held: [{ faces: [0], temperature: 100 }], cooled: [{ faces: [1], coefficient: 5, ambient: 0 }] };
  const of = (cold: number, fineCold: number, w: number, fineW: number, test = t) => heatCheckOf(answer({ hottest: 100, coldest: cold, supplied: [w], convected: [w] }), answer({ hottest: 100, coldest: fineCold, supplied: [fineW], convected: [fineW] }), test);
  const nearer = "Fine's numbers are the nearer of the two, and may still be off.";
  assert.equal(heatPlainWords(of(50, 51, 1, 1)), "Sure: a finer check gives about the same temperatures and heat moved.");
  assert.deepEqual(heatSeenWords(of(50, 51, 1, 1)), []);
  // 50 to 60 °C is 10% of the 100 °C span, 1 to 2 W is 100%.
  assert.equal(heatPlainWords(of(50, 60, 1, 1)), "Less sure: a finer check changes the coldest from 50 °C to 60 °C.");
  assert.equal(heatPlainWords(of(50, 60, 1, 2)), "Less sure: a finer check changes the coldest from 50 °C to 60 °C and the heat moved from 1 W to 2 W.");
  assert.deepEqual(heatSeenWords(of(50, 60, 1, 2)), [nearer]);
  assert.equal(heatPlainWords(of(50, 60, 1, 2), "F"), "Less sure: a finer check changes the coldest from 122 °F to 140 °F and the heat moved from 1 W to 2 W.");
  // Heaters only: the heat moved was set, so the sentence speaks of the temperatures alone.
  const heater: HeatTest = { conductivity: 160, heated: [{ faces: [0], power: 5 }], cooled: [{ faces: [1], coefficient: 25, ambient: 20 }] };
  assert.equal(heatPlainWords(heatCheckOf(answer({ hottest: 79, coldest: 63, heated: [5], convected: [5] }), answer({ hottest: 79, coldest: 63, heated: [5], convected: [5] }), heater)), "Sure: a finer check gives about the same temperatures.");
  // Two different numbers that read the same to a tenth of a degree are said by how far apart they are: 20.01 and 20.04
  // on a span of 0.1 (30%).
  const tiny: HeatTest = { conductivity: 1, held: [{ faces: [0], temperature: 20.1 }], cooled: [{ faces: [1], coefficient: 5, ambient: 20 }] };
  assert.equal(heatPlainWords(heatCheckOf(answer({ hottest: 20.1, coldest: 20.01, supplied: [1], convected: [1] }), answer({ hottest: 20.1, coldest: 20.04, supplied: [1], convected: [1] }), tiny)), "Less sure: a finer check changes the coldest by 0.03 °C.");
});

test("a finer check that still strays is never said to be sure, however little it strays", () => {
  assert.equal(heatPlainWords(strayCheck(4, 2.88, 17.12)), "Fairly sure: a finer check gives about the same temperatures and heat moved, but it still goes 2.88 °C past the temperatures you set, which the real part can't do.");
  assert.equal(heatPlainWords(strayCheck(0, 1, 17)), "Fairly sure: a finer check gives about the same temperatures and heat moved, but it goes 1 °C past the temperatures you set, which the real part can't do.");
  assert.equal(heatPlainWords(strayCheck(4, 0, 17)), "Sure: a finer check gives about the same temperatures and heat moved, and stays within the temperatures you set.");
  assert.equal(heatPlainWords(strayCheck(4, 3.52, 16.48)), "Less sure: a finer check still goes 3.52 °C past the temperatures you set, which the real part can't do.");
  // The kernel's plate: the heat moved unsettled, the stray, and a film neither mesh can follow.
  const plate = plateCheck();
  assert.equal(heatPlainWords(plate), "Less sure: a finer check changes the heat moved from 4.17 W to 2.51 W, and still goes 15.6 °C past the temperatures you set, which the real part can't do.");
  assert.deepEqual(heatSeenWords(plate), ["Don't trust the heat moved through Cooling 1's faces on either mesh. Fine's number is the nearer of the two, and may still be well off."]);
  const { box } = section({ outcome: strayCheck(4, 2.88, 17.12) });
  assert.equal(box.querySelector<HTMLElement>(".testlab-meshcheck-verdict")!.dataset.sure, "less", "never the colour of sure");
});

test("the heat check's button says when it comes with a plan the person doesn't have, and only then", () => {
  const words = () => section({}).box.querySelector("[data-testlab=check-mesh]")!.textContent;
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
