// Check the mesh for heat studies (step H4k): after a heat Run, the same set-up solved on the Normal and the Fine mesh
// (half the size, about eight times the points, heat-mesh.ts) and three numbers compared: the hottest temperature, the
// coldest, and the heat moved through the part. As for stress (mesh-check.ts), the page reuses the Run's own answer when
// it was Normal or Fine and solves only the other; after a Coarse run it solves both.
//
// How each number is judged, and why:
// - A temperature as a share of the test's temperature span: the widest gap between any two temperatures in the test
//   (each hold's, each fluid's, and the hottest and coldest of both runs). A share of the temperature itself would mean
//   nothing (°C has its zero at an arbitrary place: 0.5 K is 2.5% of 20 °C and 0.2% of 293 K), while the span is the
//   size of everything the mesh has to get right. A span of 0 (one temperature everywhere) moves no heat: settled.
// - The heat moved (half of every group's watts added up without sign: the heat in, which is the heat out once the
//   books balance) as a share of itself. Only when some face is held at a temperature: there the watts are worked out
//   from the temperatures, so they depend on the mesh. With no hold the heaters' watts are what was set, the same on any
//   mesh, and the line says so instead.
// - Settled within SETTLED (5%), the stress check's number. Temperatures have no unbounded peaks (with no heat made
//   inside, no place is hotter than its hottest source: H4c's `outside`), and away from sharp inside corners their
//   error shrinks with the square of the element size, so halving it takes away about three quarters. The heat moved is
//   slower where a held or cooled face meets a sharp inside corner (the flow there has no top, though the watts
//   through the face do): measured on kernel 0.33.93, the 30 × 20 L held at 80 °C on its foot's end and its upright's
//   inner side (which runs into the inside corner), its upright's top in water at 20 °C, moved 0.323 W on Normal,
//   0.281 W on Fine (13% down) and 0.263 W at a quarter of Normal's size: Fine was still 7% high. H4l: as slow where a
//   held face meets a cooled one along an edge (the temperature jumps there from the held one toward the fluid's): a
//   20 × 20 × 5 PLA plate held at 100 °C below, one 20 × 5 side in water at 10,000 W/(m²·K), moved 4.17 W on Normal and
//   2.51 W on Fine (40% down). So the line says that a number that isn't settled leaves Fine the nearer, "and may still be
//   off", never that Fine is right.
//
// - A stray (H4l): an answer that goes past the temperatures the test sets (H4c's `outside`, above 0), which the real
//   part can't do: with no heat made inside, every true temperature lies between the coldest and the hottest set one.
//   So a stray is a part of the mesh's error that can be measured: where Fine strays by `outside`, Fine's hottest or
//   coldest is off by at least that. A line says which run strayed and by how much, and when Fine's stray is more than
//   SETTLED of the span the verdict is not settled, whatever the three numbers did (both meshes may agree on a number
//   that is still off by more than 5% of the span: Fine's own stray proves it).
//
// - The film layer (H4n): when Fine strays and its points are still FILM_CELLS or more of the strongest cooling's film
//   layer (k/h) apart, the check names that layer (heat-results.ts filmLayerOf, the card's H4m words). Measured on kernel
//   0.33.93 on the plate of the H4m journey (held below, one side in water): at 10.2 or fewer layers per spacing no run
//   strayed, at 13.7 or more every one did, and past it the heat moved kept falling (PLA at 10,000 W/(m²·K): 4.17 W on
//   Normal, 2.51 W on Fine, 1.81 W at half Fine's size), so neither mesh's watts through those faces are to be trusted.
//   Fine's stray is the condition, not only the layers: a strong cooling that meets no other temperature (a bar held at
//   one end, water at the other) strays on no mesh, and its watts settle. Below FILM_CELLS the edge alone still slows
//   the watts (the same plate in water at 1,000: 6.8 layers on Fine, no stray, the watts 12.8% down), so the general
//   words stay. Like the card, the check says which spacing clears it, never that a finer mesh will be run or will do.
//
// Show Fine's result (H4l, as H4j for stress): once a check has a Fine run the Run didn't make, a button puts that run
// above and in the view in the Run's place (page.ts keeps both); its card says so and its test file re-runs Fine.
//
// Only a report (Ben's patent rule, 5 Dec 2026, as mesh-check.ts): it says whether each number settled and never
// suggests or offers a change of shape. Every word it shows is checked for that by test/heat-check.test.ts. Its section
// wears the stress check's classes (styles/testlab-meshcheck.css), so it looks the same.

import type { HeatTest, HeatTestResult, TemperatureUnit } from "@fission/core";
import { temperatureSign } from "@fission/core";
import { changeOf } from "./temperatures.ts";
import { foldFor } from "./fold.ts";
import { choiceName } from "./pro.ts";
import { figure } from "./run.ts";
import { meshChange, meshPercentWords, SETTLED, settles, shownWords, type MeshShown, type Settles } from "./mesh-check.ts";
import { FILM_CELLS, filmLayerOf, temperatureWords, wattWords, type FilmLayer } from "./heat-results.ts";
import { groupName } from "./heat-study.ts";

/** What the check keeps of one heat run. */
export interface HeatCheckRun {
  hottest: number;
  coldest: number;
  /** The heat moved through the part, W: half of every group's watts added up without sign. */
  moved: number;
  points: number;
  /** The mesh size the kernel used, mm. */
  size: number;
  /** How far the answer goes past the temperatures the test sets, K (H4c's `outside`; 0 when it stays within them). */
  outside: number;
}

/** A heat check's outcome: both runs, the span the temperatures are judged against, and how each number moved. */
export interface HeatCheck {
  normal: HeatCheckRun;
  fine: HeatCheckRun;
  /** The test's temperature span, K: the widest gap between its holds', fluids' and both runs' temperatures. */
  span: number;
  /** (Fine − Normal) / span for the hottest and for the coldest; 0 when the span is 0. */
  hottestChange: number;
  hottest: Settles;
  coldestChange: number;
  coldest: Settles;
  /** Whether the heat moved depends on the mesh (some face is held at a temperature, or two fluids differ in theirs); when false, the heaters set it. */
  movedJudged: boolean;
  /** (Fine − Normal) / Normal for the heat moved (meshChange); 0 when it isn't judged. */
  movedChange: number;
  moved: Settles;
  /** H4l: whether Fine's stray, as a share of the span, is within SETTLED (true when Fine doesn't stray). */
  strayOk: boolean;
  /**
   * H4n: the strongest cooling's film layer against Fine's spacing, when Fine strays and its points are FILM_CELLS or
   * more of that layer apart; null otherwise.
   */
  film: FilmLayer | null;
  /** Settled only when all three are, and Fine strays by no more than SETTLED of the span. */
  verdict: "settled" | "not settled";
}

/** The heat moved through the part by one answer, W: the heat in, which is the heat out when the books balance. */
export function heatMoved(r: Pick<HeatTestResult, "supplied" | "heated" | "convected">): number {
  let total = 0;
  for (const w of [...r.supplied, ...r.heated, ...r.convected]) total += Math.abs(w);
  return total / 2;
}

/** The test's temperature span, K: from its coldest to its hottest temperature over the holds, the fluids and both answers. */
export function temperatureSpan(test: HeatTest, normal: Pick<HeatTestResult, "hottest" | "coldest">, fine: Pick<HeatTestResult, "hottest" | "coldest">): number {
  const temps = [normal.hottest, normal.coldest, fine.hottest, fine.coldest, ...(test.held ?? []).map((g) => g.temperature), ...(test.cooled ?? []).map((g) => g.ambient)];
  return Math.max(...temps) - Math.min(...temps);
}

/** (fine − normal) as a share of the span; 0 when the two are the same (a span of 0 included). */
export function spanChange(normal: number, fine: number, span: number): number {
  if (normal === fine) return 0;
  return span > 0 ? (fine - normal) / span : Infinity;
}

const runOf = (r: HeatTestResult): HeatCheckRun => ({ hottest: r.hottest, coldest: r.coldest, moved: heatMoved(r), points: r.nodes, size: r.size, outside: r.outside });

/** Whether Fine's stray (`outside`, K) is within SETTLED of the span: a stray of 0 always is, any stray on a span of 0 isn't. */
export function strayWithin(outside: number, span: number): boolean {
  return !(outside > 0) || (span > 0 && outside / span <= SETTLED);
}

/** The check of two checked heat answers for one test (`test`, its size aside), one on the Normal mesh and one on the Fine. */
export function heatCheckOf(normal: HeatTestResult, fine: HeatTestResult, test: HeatTest): HeatCheck {
  const n = runOf(normal);
  const f = runOf(fine);
  const span = temperatureSpan(test, normal, fine);
  const hottestChange = spanChange(n.hottest, f.hottest, span);
  const coldestChange = spanChange(n.coldest, f.coldest, span);
  // Heaters alone set the watts; a held face or two fluids at different temperatures let the mesh move them (bug-reports #40).
  const movedJudged = (test.held ?? []).length > 0 || new Set((test.cooled ?? []).map((c) => c.ambient)).size > 1;
  const movedChange = movedJudged ? meshChange(n.moved, f.moved) : 0;
  const hottest = settles(hottestChange);
  const coldest = settles(coldestChange);
  const moved = settles(movedChange);
  const strayOk = strayWithin(f.outside, span);
  const film = filmOf(test, f);
  const verdict = hottest === "settled" && coldest === "settled" && moved === "settled" && strayOk ? "settled" : "not settled";
  return { normal: n, fine: f, span, hottestChange, hottest, coldestChange, coldest, movedJudged, movedChange, moved, strayOk, film, verdict };
}

/** The film layer the check names (H4n): only when Fine strays and its spacing is FILM_CELLS or more of the layer. */
export function filmOf(test: Pick<HeatTest, "conductivity" | "cooled">, fine: Pick<HeatCheckRun, "outside" | "size">): FilmLayer | null {
  if (!(fine.outside > 0)) return null;
  const f = filmLayerOf(test, fine.size);
  return f !== null && f.cells >= FILM_CELLS ? f : null;
}

/** The film words on the stray line (H4n): the layer, Fine's spacing in layers, and the spacing that clears it. */
export function filmWords(f: FilmLayer, fineSize: number): string {
  return `${groupName("cooled", f.group)} changes the temperature across a layer about ${figure(f.layer)} mm thin, and Fine's points, about ${figure(fineSize)} mm apart, are ${figure(f.cells)} times that: a mesh clears it only once its points are about ${figure(f.clearsAt)} mm apart.`;
}

/**
 * A change under a millionth of its measure (TINY) is said as that, not as round-off digits ("0.0000000000231 °C" on a
 * straight-line answer both meshes hold exactly): a millionth is far below the tenth of a degree and the three figures
 * the numbers are shown to, and far above double precision's round-off.
 */
export const TINY = 1e-6;

/**
 * A temperature's change in words in `unit`'s degrees and the share of the span ("0.4 °C, 1.2% of the 35 °C span";
 * H5c2: a change is × 9/5 in °F with no + 32, "0.72 °F, 1.2% of the 63 °F span", and the share is the same in both).
 */
export function changeWords(normal: number, fine: number, change: number, span: number, unit: TemperatureUnit = "C"): string {
  const k = Math.abs(fine - normal);
  const sign = temperatureSign(unit);
  if (k === 0) return "no change";
  if (Math.abs(change) < TINY) return `less than a millionth of the ${figure(changeOf(span, unit))} ${sign} span`;
  return `${figure(changeOf(k, unit))} ${sign}, ${meshPercentWords(change)} of the ${figure(changeOf(span, unit))} ${sign} span`;
}

/** The heat moved's change in words: "no change", "less than a millionth", or the percentage ("13%"). */
export function movedChangeWords(change: number): string {
  if (change === 0) return "no change";
  return Math.abs(change) < TINY ? "less than a millionth" : meshPercentWords(change);
}

/** The headline: settled or not, and which numbers didn't. */
export function heatVerdictWords(c: HeatCheck): string {
  if (c.verdict === "settled")
    return `Settled: the hottest, the coldest and the heat moved each changed by ${figure(SETTLED * 100)}% or less from Normal to Fine.`;
  const off = [c.hottest !== "settled" ? "the hottest" : null, c.coldest !== "settled" ? "the coldest" : null, c.moved !== "settled" ? "the heat moved" : null].filter((x) => x !== null);
  const stray = `Fine's answer goes past the temperatures you set by more than ${figure(SETTLED * 100)}% of the span`;
  if (off.length === 0) return `Not settled: ${stray}.`;
  const list = off.length === 1 ? off[0] : `${off.slice(0, -1).join(", ")} and ${off[off.length - 1]}`;
  return `Not settled: ${list} changed by more than ${figure(SETTLED * 100)}% from Normal to Fine${c.strayOk ? "" : `, and ${stray}`}.`;
}

/** "a", "a and b", "a, b and c". */
const listOf = (xs: readonly string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

/**
 * The answer in one plain sentence, said first: how sure the temperatures and the heat moved are, each that didn't settle
 * with both its numbers. True whichever mesh the run was on. A finer check that still goes past the temperatures set is
 * never plainly "Sure", however little it does.
 */
export function heatPlainWords(c: HeatCheck, unit: TemperatureUnit = "C"): string {
  const past = (goes: string) => `${goes} ${figure(changeOf(c.fine.outside, unit))} ${temperatureSign(unit)} past the temperatures you set, which the real part can't do`;
  const goes = c.normal.outside > 0 ? "still goes" : "goes";
  const changes: string[] = [];
  const temperature = (name: string, s: Settles, n: number, f: number) => {
    if (s === "settled") return;
    const [was, now] = [temperatureWords(n, unit), temperatureWords(f, unit)];
    changes.push(was === now ? `${name} by ${figure(changeOf(Math.abs(f - n), unit))} ${temperatureSign(unit)}` : `${name} from ${was} to ${now}`);
  };
  temperature("the hottest", c.hottest, c.normal.hottest, c.fine.hottest);
  temperature("the coldest", c.coldest, c.normal.coldest, c.fine.coldest);
  if (c.moved !== "settled") changes.push(`the heat moved from ${wattWords(c.normal.moved)} to ${wattWords(c.fine.moved)}`);
  if (changes.length > 0) return `Less sure: a finer check changes ${listOf(changes)}${c.fine.outside > 0 ? `, and ${past(goes)}` : ""}.`;
  if (!c.strayOk) return `Less sure: a finer check ${past(goes)}.`;
  const same = `a finer check gives about the same temperatures${c.movedJudged ? " and heat moved" : ""}`;
  if (c.fine.outside > 0) return `Fairly sure: ${same}, but it ${past(goes)}.`;
  return `Sure: ${same}${c.normal.outside > 0 ? ", and stays within the temperatures you set" : ""}.`;
}

/** What to make of numbers that didn't settle, never folded away; and which run is shown when it is Fine's. */
export function heatSeenWords(c: HeatCheck, shown: MeshShown = "run"): string[] {
  const out: string[] = [];
  if (c.moved !== "settled" && c.film) out.push(`Don't trust the heat moved through ${groupName("cooled", c.film.group)}'s faces on either mesh. Fine's number is the nearer of the two, and may still be well off.`);
  else if (c.hottest !== "settled" || c.coldest !== "settled" || c.moved !== "settled") out.push("Fine's numbers are the nearer of the two, and may still be off.");
  if (shown === "fine") out.push(shownWords(shown));
  return out;
}

const runWords = (name: string, r: HeatCheckRun) => `${name}: ${r.points.toLocaleString("en")} points about ${figure(r.size)} mm apart.`;

/** One temperature's line: both numbers and how far it moved. */
function temperatureLine(label: "Hottest" | "Coldest", n: number, f: number, change: number, s: Settles, span: number, unit: TemperatureUnit): string {
  const both = `${label}: ${temperatureWords(n, unit)} on Normal, ${temperatureWords(f, unit)} on Fine (${changeWords(n, f, change, span, unit)})`;
  if (s === "settled") return `${both}: settled.`;
  return `${both}: ${s === "climbs" ? "rose" : "fell"}, not settled. Fine's number is the nearer of the two, and may still be off.`;
}

/**
 * The stray line (H4l), or null when neither run strays: which run went past the temperatures you set and by how much.
 * A stray is part of the error that can be measured, so the line says the temperatures there are off by at least that.
 */
export function strayWords(c: Pick<HeatCheck, "normal" | "fine" | "span" | "strayOk"> & { film?: FilmLayer | null }, unit: TemperatureUnit = "C"): string | null {
  const n = c.normal.outside > 0;
  const f = c.fine.outside > 0;
  if (!n && !f) return null;
  const sign = temperatureSign(unit);
  const degrees = (k: number) => `${figure(changeOf(k, unit))} ${sign}`;
  const share = (k: number) => (c.span > 0 ? `${meshPercentWords(k / c.span)} of the ${degrees(c.span)} span` : "with no span to measure it against");
  const cant = "which the real part can't do";
  if (!f) return `Normal's answer goes ${degrees(c.normal.outside)} past the temperatures you set, ${cant}; Fine's stays within them.`;
  const fine = `${degrees(c.fine.outside)} (${share(c.fine.outside)})`;
  const judged = c.strayOk ? "within" : "more than";
  const film = c.film ? ` ${filmWords(c.film, c.fine.size)}` : "";
  const tail = `So near where it strays, Fine's temperatures are off by at least that much, ${judged} ${figure(SETTLED * 100)}% of the span.${film}`;
  if (!n) return `Fine's answer goes ${fine} past the temperatures you set, ${cant}, though Normal's stays within them. ${tail}`;
  const way = c.fine.outside < c.normal.outside ? "less" : c.fine.outside > c.normal.outside ? "more" : "as much";
  return `Both answers go past the temperatures you set, ${cant}: Normal by ${degrees(c.normal.outside)}, Fine by ${fine}, ${way === "as much" ? "as much as Normal" : `${way} than Normal`}. ${tail}`;
}

/**
 * Every line under the headline, in order: the meshes, the hottest, the coldest, the heat moved, the stray (H4l, only
 * when a run strays) and which run the result above is (`shown`, H4l).
 */
export function heatCheckLines(c: HeatCheck, shown: MeshShown = "run", unit: TemperatureUnit = "C"): string[] {
  const out = [`${runWords("Normal", c.normal)} ${runWords("Fine", c.fine)}`];
  out.push(temperatureLine("Hottest", c.normal.hottest, c.fine.hottest, c.hottestChange, c.hottest, c.span, unit));
  out.push(temperatureLine("Coldest", c.normal.coldest, c.fine.coldest, c.coldestChange, c.coldest, c.span, unit));
  if (!c.movedJudged) out.push(`Heat moved: ${wattWords(c.normal.moved)}, set by the heaters, so the same on any mesh.`);
  else {
    const both = `Heat moved: ${wattWords(c.normal.moved)} on Normal, ${wattWords(c.fine.moved)} on Fine (${movedChangeWords(c.movedChange)})`;
    out.push(
      c.moved === "settled"
        ? `${both}: settled.`
        : c.film
          ? `${both}: ${c.moved === "climbs" ? "rose" : "fell"}, not settled. Where ${groupName("cooled", c.film.group)}'s faces meet a face held or cooled at another temperature, the temperature changes across a layer far thinner than either mesh's points can follow (below), so the watts through those faces aren't to be trusted on either mesh. Fine's number is the nearer of the two, and may still be well off.`
          : `${both}: ${c.moved === "climbs" ? "rose" : "fell"}, not settled. The watts through a held face settle slowest where it meets a sharp inside corner or a cooled face. Fine's number is the nearer of the two, and may still be off.`,
    );
  }
  const stray = strayWords(c, unit);
  if (stray !== null) out.push(stray);
  out.push(shownWords(shown));
  return out;
}

/** The check as copied text (the headline, then each line). */
export function heatCheckText(c: HeatCheck, shown: MeshShown = "run", unit: TemperatureUnit = "C"): string {
  return [heatVerdictWords(c), ...heatCheckLines(c, shown, unit)].join("\n");
}

/** What the page gives the section: the outcome (or why there is none), whether a run or check is under way, and how to start one. */
export interface HeatCheckUi {
  outcome: HeatCheck | { refused: string } | null;
  busy: boolean;
  /** The design changed since the Run: Run again first. */
  stale: boolean;
  start(): void;
  /**
   * H4l: when the check has a Fine run the Run didn't make, which result is shown above (the run or Fine's) and the
   * button that swaps them (Show Fine's result / Back to your run); absent when the Run was Fine or nothing is checked.
   */
  fine?: { shown: MeshShown; toggle(): void };
  /** The unit temperatures are said in (H5c2), the Settings choice. */
  temperature: TemperatureUnit;
}

/** The words beside Check the mesh before a heat check. */
export const HEAT_CHECK_ABOUT = "Runs the test on two meshes, Normal and Fine (bigger and smaller pieces), and says how sure you can be of the hottest, the coldest and the heat moved. Fine has about eight times the points, so this takes a while.";

/** The Check the mesh section under a heat result (the stress check's look: styles/testlab-meshcheck.css). */
export function heatCheckSection(doc: Document, ui: HeatCheckUi): HTMLElement {
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] => {
    const e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const box = el("section", "testlab-meshcheck testlab-meshcheck-heat");
  box.setAttribute("aria-label", "Check the mesh");
  box.append(el("h4", undefined, "Check the mesh"));
  const o = ui.outcome;
  if (o === null) box.append(el("p", "testlab-meshcheck-about", HEAT_CHECK_ABOUT));
  else if ("refused" in o) {
    const p = el("p", "testlab-meshcheck-refused", o.refused);
    p.setAttribute("role", "status");
    box.append(p);
  } else {
    // The verdict's colour reads the stress check's data-settles: settled, or (not settled) "climbs" for its warning colour.
    const mark = o.verdict === "settled" ? "settled" : "climbs";
    box.dataset.settles = mark;
    const head = el("p", "testlab-meshcheck-verdict");
    const shown = ui.fine?.shown ?? "run";
    const plain = heatPlainWords(o, ui.temperature);
    head.append(el("strong", undefined, plain));
    head.dataset.settles = mark;
    head.dataset.sure = plain.startsWith("Sure") ? "yes" : "less";
    const seen = heatSeenWords(o, shown);
    const more = foldFor(doc, o, "Details", "testlab-meshcheck-details");
    const list = el("ul", "testlab-meshcheck-lines");
    for (const line of heatCheckLines(o, shown, ui.temperature)) if (!seen.includes(line)) list.append(el("li", undefined, line));
    more.append(el("p", "testlab-meshcheck-moved", heatVerdictWords(o)), list);
    box.append(head, ...seen.map((w) => el("p", "testlab-meshcheck-why", w)), more);
  }
  const go = el("button", undefined, choiceName(o !== null && !("refused" in o) ? "Check again" : "Check the mesh", true));
  go.type = "button";
  go.dataset.testlab = "check-mesh";
  go.disabled = ui.busy || ui.stale;
  if (ui.stale) go.title = "The design changed since this run: Run again first.";
  go.addEventListener("click", () => ui.start());
  // H4l: Show Fine's result / Back to your run, as the stress check's (mesh-check.ts), beside Check again.
  const fine = o !== null && !("refused" in o) ? ui.fine : undefined;
  if (fine) {
    const swap = el("button", undefined, fine.shown === "fine" ? "Back to your run" : "Show Fine's result");
    swap.type = "button";
    swap.dataset.testlab = "show-fine";
    swap.setAttribute("aria-pressed", String(fine.shown === "fine"));
    swap.disabled = ui.busy || ui.stale;
    swap.title = fine.shown === "fine" ? "Show the run you made again, above and in the view." : "Show the Fine run from this check above and in the view: its colours, card, hottest and coldest.";
    swap.addEventListener("click", () => fine.toggle());
    const row = el("div", "testlab-meshcheck-buttons");
    row.append(swap, go);
    box.append(row);
  } else box.append(go);
  return box;
}
