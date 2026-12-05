// Check the mesh for heat studies (heat-check.ts, H4k): the heat moved, the span and each change worked by hand (the
// kernel's own L numbers from the H4k probe), SETTLED at 0.9× and 1.1× for a temperature and for the heat moved, the
// heaters-only case, every line of words, the section, and Ben's patent rule over hand cases and 500 seeded ones.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { HeatTest, HeatTestResult } from "@fission/core";
import { changeWords, HEAT_CHECK_ABOUT, heatCheckLines, heatCheckOf, heatCheckSection, heatCheckText, heatMoved, heatVerdictWords, movedChangeWords, spanChange, temperatureSpan, TINY, type HeatCheck, type HeatCheckUi } from "../src/heat-check.ts";
import { SETTLED } from "../src/mesh-check.ts";

const { Window } = await import("happy-dom");

/** An answer with these numbers (the rest a stand-in triangle: the check reads only these). */
function answer(o: { hottest: number; coldest: number; supplied?: number[]; heated?: number[]; convected?: number[]; nodes?: number; size?: number }): HeatTestResult {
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
    outside: 0,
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
    "Heat moved: 0.323 W on Normal, 0.281 W on Fine (13%): fell, not settled. The watts through a held face settle slowest where it meets a sharp inside corner. Fine's number is the nearer of the two, and may still be off.",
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
    const t: HeatTest = { conductivity: 1, ...(held ? { held: [{ faces: [0], temperature: a }] } : { heated: [{ faces: [0], power: 1 + r() }] }), cooled: [{ faces: [1], coefficient: 5, ambient: b }] };
    const lo = Math.min(a, b);
    const hi = Math.max(a, b);
    const at = (x: number) => lo + (hi - lo) * x;
    const w = 0.01 + 10 * r();
    const dw = r() < 0.3 ? 0 : (r() - 0.5) * 0.3 * w;
    const n = answer({ hottest: at(0.5 + 0.5 * r()), coldest: at(0.5 * r()), supplied: held ? [w] : [], heated: held ? [] : [w], convected: [w] });
    const f = answer({ hottest: at(0.5 + 0.5 * r()), coldest: at(0.5 * r()), supplied: held ? [w + dw] : [], heated: held ? [] : [w], convected: [w + dw] });
    const c = heatCheckOf(n, f, t);
    // The model: the span from the four numbers given; a temperature settled when it moved ≤ 5% of it; the watts ≤ 5% when held.
    const fixed = held ? [a, b] : [b]; // a heater's test has no held temperature: only the fluid's
    const span = Math.max(...fixed, n.hottest, f.hottest) - Math.min(...fixed, n.coldest, f.coldest);
    const ok = (x: number, y: number) => x === y || Math.abs(y - x) <= SETTLED * span;
    const movedOk = !held || Math.abs(dw) <= SETTLED * w;
    assert.equal(c.verdict === "settled", ok(n.hottest, f.hottest) && ok(n.coldest, f.coldest) && movedOk, `seed ${seed}`);
    for (const line of [heatVerdictWords(c), ...heatCheckLines(c)]) assert.ok(!SUGGESTS.test(line), `seed ${seed}: "${line}" suggests a change`);
  }
});

test("the patent check can fail: a line offering a fillet is caught", () => {
  assert.ok(SUGGESTS.test("Fine's number is the nearer of the two; a fillet would help."));
  assert.ok(SUGGESTS.test("Try a rounded corner."));
});

function section(ui: Partial<HeatCheckUi>) {
  const doc = new Window().document as unknown as Document;
  let started = 0;
  const box = heatCheckSection(doc, { outcome: null, busy: false, stale: false, start: () => void started++, ...ui });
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
  assert.equal(done.box.querySelector(".testlab-meshcheck-verdict")!.textContent, heatVerdictWords(c));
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
