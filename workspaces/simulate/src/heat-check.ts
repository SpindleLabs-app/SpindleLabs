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
//   0.281 W on Fine (13% down) and 0.263 W at a quarter of Normal's size: Fine was still 7% high. So the line says that a number that isn't settled leaves Fine the nearer, "and may still be
//   off", never that Fine is right.
//
// Only a report (Ben's patent rule, 5 Dec 2026, as mesh-check.ts): it says whether each number settled and never
// suggests or offers a change of shape. Every word it shows is checked for that by test/heat-check.test.ts. Its section
// wears the stress check's classes (styles/testlab-meshcheck.css), so it looks the same.

import type { HeatTest, HeatTestResult } from "@fission/core";
import { figure } from "./run.ts";
import { meshChange, meshPercentWords, SETTLED, settles, type Settles } from "./mesh-check.ts";
import { temperatureWords, wattWords } from "./heat-results.ts";

/** What the check keeps of one heat run. */
export interface HeatCheckRun {
  hottest: number;
  coldest: number;
  /** The heat moved through the part, W: half of every group's watts added up without sign. */
  moved: number;
  points: number;
  /** The mesh size the kernel used, mm. */
  size: number;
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
  /** Whether the heat moved depends on the mesh (some face is held at a temperature); when false, the heaters set it. */
  movedJudged: boolean;
  /** (Fine − Normal) / Normal for the heat moved (meshChange); 0 when it isn't judged. */
  movedChange: number;
  moved: Settles;
  /** Settled only when all three are. */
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

const runOf = (r: HeatTestResult): HeatCheckRun => ({ hottest: r.hottest, coldest: r.coldest, moved: heatMoved(r), points: r.nodes, size: r.size });

/** The check of two checked heat answers for one test (`test`, its size aside), one on the Normal mesh and one on the Fine. */
export function heatCheckOf(normal: HeatTestResult, fine: HeatTestResult, test: HeatTest): HeatCheck {
  const n = runOf(normal);
  const f = runOf(fine);
  const span = temperatureSpan(test, normal, fine);
  const hottestChange = spanChange(n.hottest, f.hottest, span);
  const coldestChange = spanChange(n.coldest, f.coldest, span);
  const movedJudged = (test.held ?? []).length > 0;
  const movedChange = movedJudged ? meshChange(n.moved, f.moved) : 0;
  const hottest = settles(hottestChange);
  const coldest = settles(coldestChange);
  const moved = settles(movedChange);
  const verdict = hottest === "settled" && coldest === "settled" && moved === "settled" ? "settled" : "not settled";
  return { normal: n, fine: f, span, hottestChange, hottest, coldestChange, coldest, movedJudged, movedChange, moved, verdict };
}

/**
 * A change under a millionth of its measure (TINY) is said as that, not as round-off digits ("0.0000000000231 °C" on a
 * straight-line answer both meshes hold exactly): a millionth is far below the tenth of a degree and the three figures
 * the numbers are shown to, and far above double precision's round-off.
 */
export const TINY = 1e-6;

/** A temperature's change in words: kelvin and the share of the span ("0.4 °C, 1.2% of the 35 °C span"). */
export function changeWords(normal: number, fine: number, change: number, span: number): string {
  const k = Math.abs(fine - normal);
  if (k === 0) return "no change";
  if (Math.abs(change) < TINY) return `less than a millionth of the ${figure(span)} °C span`;
  return `${figure(k)} °C, ${meshPercentWords(change)} of the ${figure(span)} °C span`;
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
  const list = off.length === 1 ? off[0] : `${off.slice(0, -1).join(", ")} and ${off[off.length - 1]}`;
  return `Not settled: ${list} changed by more than ${figure(SETTLED * 100)}% from Normal to Fine.`;
}

const runWords = (name: string, r: HeatCheckRun) => `${name}: ${r.points.toLocaleString("en")} points about ${figure(r.size)} mm apart.`;

/** One temperature's line: both numbers and how far it moved. */
function temperatureLine(label: "Hottest" | "Coldest", n: number, f: number, change: number, s: Settles, span: number): string {
  const both = `${label}: ${temperatureWords(n)} on Normal, ${temperatureWords(f)} on Fine (${changeWords(n, f, change, span)})`;
  if (s === "settled") return `${both}: settled.`;
  return `${both}: ${s === "climbs" ? "rose" : "fell"}, not settled. Fine's number is the nearer of the two, and may still be off.`;
}

/** Every line under the headline, in order: the meshes, the hottest, the coldest, the heat moved, and what the result above is. */
export function heatCheckLines(c: HeatCheck): string[] {
  const out = [`${runWords("Normal", c.normal)} ${runWords("Fine", c.fine)}`];
  out.push(temperatureLine("Hottest", c.normal.hottest, c.fine.hottest, c.hottestChange, c.hottest, c.span));
  out.push(temperatureLine("Coldest", c.normal.coldest, c.fine.coldest, c.coldestChange, c.coldest, c.span));
  if (!c.movedJudged) out.push(`Heat moved: ${wattWords(c.normal.moved)}, set by the heaters, so the same on any mesh.`);
  else {
    const both = `Heat moved: ${wattWords(c.normal.moved)} on Normal, ${wattWords(c.fine.moved)} on Fine (${movedChangeWords(c.movedChange)})`;
    out.push(
      c.moved === "settled"
        ? `${both}: settled.`
        : `${both}: ${c.moved === "climbs" ? "rose" : "fell"}, not settled. The watts through a held face settle slowest where it meets a sharp inside corner. Fine's number is the nearer of the two, and may still be off.`,
    );
  }
  out.push("The result above is still the run you made: this check only compares.");
  return out;
}

/** The check as copied text (the headline, then each line). */
export function heatCheckText(c: HeatCheck): string {
  return [heatVerdictWords(c), ...heatCheckLines(c)].join("\n");
}

/** What the page gives the section: the outcome (or why there is none), whether a run or check is under way, and how to start one. */
export interface HeatCheckUi {
  outcome: HeatCheck | { refused: string } | null;
  busy: boolean;
  /** The design changed since the Run: Run again first. */
  stale: boolean;
  start(): void;
}

/** The words beside Check the mesh before a heat check. */
export const HEAT_CHECK_ABOUT = "Runs this set-up on the Normal and Fine meshes and says whether the hottest, the coldest and the heat moved settled. Fine has about eight times the points, so this takes a while.";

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
    head.append(el("strong", undefined, heatVerdictWords(o)));
    head.dataset.settles = mark;
    const list = el("ul", "testlab-meshcheck-lines");
    for (const line of heatCheckLines(o)) list.append(el("li", undefined, line));
    box.append(head, list);
  }
  const go = el("button", undefined, o !== null && !("refused" in o) ? "Check again" : "Check the mesh");
  go.type = "button";
  go.dataset.testlab = "check-mesh";
  go.disabled = ui.busy || ui.stale;
  if (ui.stale) go.title = "The design changed since this run: Run again first.";
  go.addEventListener("click", () => ui.start());
  box.append(go);
  return box;
}
