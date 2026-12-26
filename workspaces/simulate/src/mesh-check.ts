// Check the mesh (step H4h): after a stress Run, the same set-up solved on the Normal and the Fine mesh (half the size,
// usually about eight times the points, heat-mesh.ts) and the two biggest stresses compared: the biggest stress or the
// biggest pull, whichever is larger, because that is what the safety factor is measured against (bug-reports #40: a post
// "settled" on its stress while its pull rose 14.6% and the factor fell through 1). Both factors are always said. The page reuses the Run's own
// answer when it was Normal or Fine and solves only the other; after a Coarse run it solves both.
//
// Why the biggest stress, and why 5%: away from trouble a tet10 mesh's stress error shrinks with the square of the
// element size, so halving the size takes away about three quarters of Normal's error. If Normal and Fine differ by at
// most SETTLED (5%) of Normal's number, Normal's error was about 4/3 of that, under 7%, and Fine's about a quarter of
// it: "settled" for an estimate. Where the true stress has no top (a perfectly sharp inside corner, the edge of a face
// held perfectly still), the number climbs every time the mesh gets finer, and the check says so and why.
//
// Fine is only a check on Normal when it really is finer. On thin walls the mesher can give Fine fewer points than Normal
// (an L 5 mm thick: 14,373 and 6,743, and Normal was the nearer one), so under FINER times Normal's points nothing is
// said to have settled, and neither number is called the nearer.
//
// H4i: when the biggest stress doesn't settle, the check also compares the stress away from the sharp spots
// (sharp-spots.ts): more than AWAY of Normal's elements from every held face and sharp inside corner, the same distance
// on both meshes, both meshes read at the same spots (awayOf says why). Measured on kernel 0.33.93 at 2 elements, with
// a quarter-size run as the judge: the cantilever bar 0.4% (Fine within 0.2% of the quarter-size run, and 0.7% from
// beam theory), the 6 mm L 3.1% (0.8%), the browser's box 4.6% (0.8%): all settled. At 1 element the L moved 6.7% and
// the box 17%, the polluted ring around the spot not yet left behind. A part no thicker than the distance (the 10 mm
// bar held below) has no point that far: the line says so.
//
// H4j: Show Fine's result puts the check's Fine run in the panel and the view in place of the run you made (its card
// says so, page.ts keeps both), and Back to your run returns; the spot the away line names gets an amber dot
// (`awayOverlay`) and a Show button that turns the view to it, as the heat card's Hottest and Coldest do.
//
// Only a report (Ben's patent rule, 5 Dec 2026): it says whether the number settled and why it may not, and never
// suggests or offers a change of shape (no fillet, rounding or other geometry change, no link to a tool for one). Every
// word it shows is checked for that by test/mesh-check.test.ts. Styles: styles/testlab-meshcheck.css.

import type { AnalysisOverlay, StressTestResult } from "@fission/core";
import { heldNear, insideCornerNear } from "./suggest.ts";
import { foldFor } from "./fold.ts";
import { choiceName } from "./pro.ts";
import { factorFigure, figure } from "./run.ts";
import type { MeshSize } from "./study.ts";
import { awayPeakOf, stressAt, type AwayPeak } from "./sharp-spots.ts";

/** The biggest stress has settled when Fine's differs from Normal's by at most this share of Normal's. */
export const SETTLED = 0.05;

/** Fine is a check on Normal only with at least this many times its points (halving the size should give about eight). */
export const FINER = 2;

/** The biggest stress away from sharp spots is read more than this many of Normal's elements from them. */
export const AWAY = 2;

/** How a number moved from Normal to Fine. */
export type Settles = "settled" | "climbs" | "drops";

/** What the check keeps of one run. */
export interface MeshCheckRun {
  /** What the safety factor is measured against, MPa: the biggest stress (von Mises) or the biggest pull, the larger. */
  stress: number;
  /** Whether that is the pull, by the three figures shown (results.ts `governingPull`). */
  pull: boolean;
  /** The biggest bend, mm. */
  bend: number;
  points: number;
  /** The mesh size the kernel used, mm. */
  size: number;
  safetyFactor: number | null;
}

/** A check's outcome: both runs, how the stress and the bend moved, and why the stress may not settle. */
export interface MeshCheck {
  normal: MeshCheckRun;
  fine: MeshCheckRun;
  /** Whether Fine has at least FINER times Normal's points; when not, the two can't show whether anything settled. */
  finer: boolean;
  stress: Settles;
  /** (Fine − Normal) / Normal for the biggest stress (or pull); Infinity when Normal's is 0 and Fine's is not. */
  stressChange: number;
  bend: Settles;
  bendChange: number;
  /** Where the higher of the two biggest stresses sits (Fine's when it climbs, Normal's when it drops), when they did not settle: at a sharp inside corner, at a held face (both can be). */
  why: ("corner" | "held")[];
  away: Away;
}

/** A spot on the surface and the stress each mesh shows there (MPa). */
export interface AwaySpot {
  at: [number, number, number];
  normal: number;
  fine: number;
}

/**
 * Away from sharp spots (H4i): the biggest stress more than `distance` mm (AWAY × Normal's size) from every held point,
 * held triangle and sharp inside corner, on each mesh; both meshes read at both those spots (`spots`: Normal's, then
 * Fine's), and the one where they differ most (`spot`, its `change`, and whether that `stress` settled). The last four
 * are null and empty when either mesh has no surface point that far from them all.
 */
export interface Away {
  distance: number;
  normal: AwayPeak | null;
  fine: AwayPeak | null;
  spots: AwaySpot[];
  spot: AwaySpot | null;
  change: number | null;
  stress: Settles | null;
}

/**
 * Away from sharp spots for two answers. Why both meshes are read at the same spots, not each mesh's own biggest
 * compared: stress usually falls away from a sharp spot, so the biggest away sits at the edge of the region, and which
 * mesh point lands nearest that edge changes with the mesh. On the browser's 40 × 30 × 20 box at kernel 0.33.93 the
 * two maxima differed by 27% while, read at the same spots, Normal and Fine differed by 5% and Fine and a quarter-size
 * run by under 1%.
 */
export function awayOf(normal: StressTestResult, fine: StressTestResult): Away {
  const distance = AWAY * normal.size;
  const n = awayPeakOf(normal, distance);
  const f = awayPeakOf(fine, distance);
  const none = { distance, normal: n, fine: f, spots: [], spot: null, change: null, stress: null };
  if (n === null || f === null) return none;
  const fineAtN = stressAt(fine, n.at);
  const normalAtF = stressAt(normal, f.at);
  if (fineAtN === null || normalAtF === null) return none;
  const spots: AwaySpot[] = [
    { at: n.at, normal: n.stress, fine: fineAtN },
    { at: f.at, normal: normalAtF, fine: f.stress },
  ];
  let spot = spots[0];
  for (const s of spots) if (Math.abs(meshChange(s.normal, s.fine)) > Math.abs(meshChange(spot.normal, spot.fine))) spot = s;
  const change = meshChange(spot.normal, spot.fine);
  return { distance, normal: n, fine: f, spots, spot, change, stress: settles(change) };
}

/** (fine − normal) / normal: 0 when both are 0, Infinity when only normal is 0. */
export function meshChange(normal: number, fine: number): number {
  if (normal === fine) return 0;
  return normal === 0 ? Infinity : (fine - normal) / normal;
}

/** Settled within SETTLED either way; else climbs or drops. */
export function settles(c: number): Settles {
  if (Math.abs(c) <= SETTLED) return "settled";
  return c > 0 ? "climbs" : "drops";
}

const runOf = (r: StressTestResult): MeshCheckRun => ({ stress: Math.max(r.maxVonMises, r.maxPrincipal), pull: r.maxPrincipal > r.maxVonMises && figure(r.maxPrincipal) !== figure(r.maxVonMises), bend: r.maxDisplacement, points: r.nodes, size: r.size, safetyFactor: r.safetyFactor });

/**
 * The check of two checked answers for one set-up, one on the Normal mesh and one on the Fine. The reason is looked for
 * around the higher run's biggest stress, within one of that run's elements (its `size`).
 */
export function meshCheckOf(normal: StressTestResult, fine: StressTestResult): MeshCheck {
  const [n, f] = [runOf(normal), runOf(fine)];
  const stressChange = meshChange(n.stress, f.stress);
  const bendChange = meshChange(normal.maxDisplacement, fine.maxDisplacement);
  const stress = settles(stressChange);
  const why: MeshCheck["why"] = [];
  if (stress !== "settled") {
    // Where the higher of the two numbers was read: Fine's when it climbs, Normal's when it drops.
    const high = stress === "climbs" ? fine : normal;
    const at = high.maxPrincipal > high.maxVonMises ? high.maxPrincipalAt : high.maxVonMisesAt;
    if (insideCornerNear(high, at, high.size)) why.push("corner");
    if (heldNear(high, at, high.size)) why.push("held");
  }
  const away = awayOf(normal, fine);
  return { normal: n, fine: f, finer: f.points >= FINER * n.points, stress, stressChange, bend: settles(bendChange), bendChange, why, away };
}

/** A change as a percentage in words, without its sign ("29.5%"); "from nothing" when Normal's number was 0. */
export function meshPercentWords(c: number): string {
  return Number.isFinite(c) ? `${figure(Math.abs(c) * 100)}%` : "from nothing";
}

/** What the check compares, in words: "biggest pull" when it is what either run's safety factor is measured against. */
const compared = (c: MeshCheck) => (c.normal.pull || c.fine.pull ? "biggest pull" : "biggest stress");

/** The headline: settled or not, and by how much the biggest stress moved; or that this check can't tell. */
export function meshVerdictWords(c: MeshCheck): string {
  if (!c.finer) return "Can't tell: on this part the Fine mesh came out hardly finer than Normal.";
  const p = meshPercentWords(c.stressChange);
  if (c.stress === "settled") return `Settled: the ${compared(c)} changed by ${p} from Normal to Fine, within ${figure(SETTLED * 100)}%.`;
  return `Not settled: the ${compared(c)} ${c.stress === "climbs" ? "rose" : "fell"} ${p} from Normal to Fine.`;
}

/** A safety factor as the card's badge says it. */
const shownFactor = (f: number) => (f > 1000 ? "over 1,000" : factorFigure(f));
const crosses = (c: MeshCheck) => c.normal.safetyFactor! < 1 !== c.fine.safetyFactor! < 1;

/**
 * The answer in one plain sentence, said first: how sure the safety factor is. It names the numbers so that it is true
 * for the run the check follows (`ran`): after a Normal run Normal's factor is the card's own ("76, not 104"), after a
 * Coarse or Fine one both meshes are named. Never "Sure" when one of the two holds and the other doesn't.
 */
export function meshPlainWords(c: MeshCheck, ran: MeshSize = "normal"): string {
  if (!c.finer) return meshVerdictWords(c);
  const [n, f] = [c.normal.safetyFactor, c.fine.safetyFactor];
  if (n === null || f === null) {
    if (c.stress === "settled") return "Sure: a finer check finds no stress either.";
    return `Less sure: the ${compared(c)} ${c.stress === "climbs" ? "rose" : "fell"} ${meshPercentWords(c.stressChange)} on a finer check.`;
  }
  const [was, now] = [shownFactor(n), shownFactor(f)];
  const own = ran === "normal";
  const both = own ? `a finer check gives a safety factor of ${now}, not ${was}` : `the safety factor is ${now} on Fine and ${was} on Normal`;
  if (crosses(c)) return `Not sure: ${both}, so don't count on it holding.`;
  if (n > 1000 && f > 1000)
    return c.stress === "settled"
      ? "Sure: the safety factor is over 1,000 on both meshes."
      : `Less sure: the ${compared(c)} ${c.stress === "climbs" ? "rose" : "fell"} ${meshPercentWords(c.stressChange)} on a finer check, though the safety factor is over 1,000 on both meshes.`;
  if (c.stress !== "settled") return `Less sure: ${both}.`;
  if (now === was) return own ? `Sure: a finer check gives the same safety factor, ${now}.` : `Sure: the safety factor is ${now} on both Normal and Fine.`;
  return own ? `Sure: a finer check gives about the same safety factor: ${now}, not ${was}.` : `Sure: the safety factor is about the same on both meshes: ${now} on Fine and ${was} on Normal.`;
}

const runWords = (name: string, r: MeshCheckRun) => `${name}: ${figure(r.stress)} MPa, ${r.points.toLocaleString("en")} points about ${figure(r.size)} mm apart.`;

const bothFactors = (c: MeshCheck) => `${factorFigure(c.normal.safetyFactor!)} on Normal, ${factorFigure(c.fine.safetyFactor!)} on Fine`;
const factorsWords = (c: MeshCheck) => `Safety factor: ${bothFactors(c)}.`;
/** Said when one mesh says it holds and the other that it doesn't, however close the two are. */
const crossesWords = (c: MeshCheck): string[] => (crosses(c) ? ["One of the two is below 1 and the other isn't, so don't count on it holding."] : []);

/** Which run the result above the check shows: the run you made, or (H4j) the check's Fine run. */
export type MeshShown = "run" | "fine";

/** The check's last line: which run the result above it is. */
export function shownWords(shown: MeshShown): string {
  return shown === "fine"
    ? "The result above is Fine's run from this check, not the run you made: Back to your run shows yours again."
    : "The result above is still the run you made: this check only compares.";
}

/**
 * Every line under the headline, in order: the numbers, why (or what it means), the safety factor, the bend, and which
 * run the result above is (`shown`, H4j).
 */
export function meshCheckLines(c: MeshCheck, shown: MeshShown = "run"): string[] {
  return checkLines(c, shown).map((l) => l.words);
}

/** The lines never folded away: why the number may not settle and what to make of it, and which run is shown when it is Fine's. */
export function meshSeenWords(c: MeshCheck, shown: MeshShown = "run"): string[] {
  return checkLines(c, shown).filter((l) => l.seen).map((l) => l.words);
}

function checkLines(c: MeshCheck, shown: MeshShown): { words: string; seen: boolean }[] {
  const lines: { words: string; seen: boolean }[] = [];
  const out = { push: (...words: string[]) => void lines.push(...words.map((w) => ({ words: w, seen: false }))) };
  const seen = (...words: string[]) => void lines.push(...words.map((w) => ({ words: w, seen: true })));
  const last = () => (shown === "fine" ? seen : out.push)(shownWords(shown));
  out.push(`${runWords("Normal", c.normal)} ${runWords("Fine", c.fine)}`);
  if (compared(c) === "biggest pull") out.push("These are the biggest pull, the stress pulling the material apart: here it is more than the biggest stress, so the safety factor is measured against it.");
  if (!c.finer) {
    seen("Thin walls can do that. Two meshes this alike can't show whether the numbers have settled, and neither one is the more exact.");
    if (c.normal.safetyFactor !== null && c.fine.safetyFactor !== null) {
      out.push(factorsWords(c));
      seen(...crossesWords(c));
    }
    out.push(`Biggest bend: ${figure(c.normal.bend)} mm on Normal, ${figure(c.fine.bend)} mm on Fine.`);
    last();
    return lines;
  }
  if (c.stress === "settled") out.push("Normal's mesh is fine enough for this number.");
  else if (c.stress === "drops" && c.why.length > 0)
    seen(`On Normal the ${compared(c)} is ${[...(c.why.includes("corner") ? ["at a sharp inside corner"] : []), ...(c.why.includes("held") ? ["where the part is held"] : [])].join(", ")}. The stress this kind of model works out at such a spot has no top, so it depends on the mesh, and neither number is the one true one.`);
  else if (c.stress === "drops") seen("Normal's mesh was too coarse to catch it well. Fine's number is the nearer of the two, though it may not have settled either.");
  else {
    if (c.why.includes("corner"))
      seen(`The ${compared(c)} is at a sharp inside corner. Where a corner is perfectly sharp, the stress this kind of model works out has no top: every finer mesh reads it higher, so no mesh gives one true number at that spot.`);
    if (c.why.includes("held"))
      seen(`The ${compared(c)} is where the part is held. TestLab holds a face perfectly still, which no real hold quite does, and at the edge of such a face the stress this kind of model works out has no top: every finer mesh reads it higher.`);
    if (c.why.length === 0) seen("TestLab found no sharp inside corner or held face there, so the mesh may simply not be fine enough yet. Fine's number is the nearer of the two, and may still be low.");
  }
  if (c.stress !== "settled") out.push(awayWords(c.away));
  if (c.normal.safetyFactor !== null && c.fine.safetyFactor !== null) {
    out.push(c.stress === "settled" ? factorsWords(c) : `The safety factor is read from the ${compared(c)}, so it hasn't settled either: ${bothFactors(c)}.`);
    out.push(...crossesWords(c));
  }
  const b = meshPercentWords(c.bendChange);
  out.push(
    c.bend === "settled"
      ? `The biggest bend settled: ${figure(c.normal.bend)} mm on Normal, ${figure(c.fine.bend)} mm on Fine (${b}).`
      : `The biggest bend didn't settle either: ${figure(c.normal.bend)} mm on Normal, ${figure(c.fine.bend)} mm on Fine (${c.bend === "climbs" ? "up" : "down"} ${b}).`,
  );
  last();
  return lines;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The line on the stress away from held faces and sharp inside corners (only shown when the biggest didn't settle). */
export function awayWords(a: Away): string {
  const where = `more than ${figure(a.distance)} mm from any held face or sharp inside corner`;
  if (a.fine === null || a.spot === null || a.stress === null || a.change === null)
    return `No point of the surface is ${where} on both meshes, so there is no stress away from them to compare.`;
  const p = meshPercentWords(a.change);
  const biggest = `the biggest there is ${figure(a.fine.stress)} MPa on Fine`;
  if (a.stress === "settled") return `${cap(where)}, the stress settled: ${biggest}, and read at the same spots Normal and Fine differ by at most ${p}.`;
  return `${cap(where)}, the stress didn't settle either: ${biggest}, and at one spot Normal reads ${figure(a.spot.normal)} MPa and Fine ${figure(a.spot.fine)} MPa (${a.stress === "climbs" ? "up" : "down"} ${p}). Normal's mesh is too coarse to catch it well there, and Fine's number is the nearer of the two.`;
}

/** The check as copied text (the headline, then each line). */
export function meshCheckText(c: MeshCheck, shown: MeshShown = "run"): string {
  return [meshVerdictWords(c), ...meshCheckLines(c, shown)].join("\n");
}

/**
 * The spot the away line names (H4j), on the surface before it bends, or null when the line isn't shown (the biggest
 * stress settled) or has no spot. Where the stress away settled, the line gives Fine's biggest there, so its spot; where
 * it didn't, the line gives the spot where Normal and Fine differ most, so that one.
 */
export function awaySpotAt(c: MeshCheck): [number, number, number] | null {
  const a = c.away;
  if (!c.finer || c.stress === "settled" || a.spot === null || a.fine === null || a.stress === null) return null;
  return a.stress === "settled" ? a.fine.at : a.spot.at;
}

/** The overlay of the amber dot at the away line's spot (H4j). */
export const AWAY_OVERLAY = "testlab-meshcheck-away";

/** The amber dot at `point` (where the view draws the away spot: page.ts puts it on the bent part shown). */
export function awayOverlay(point: [number, number, number]): AnalysisOverlay {
  return {
    id: AWAY_OVERLAY,
    ownKey: true,
    label: "Amber dot: away from sharp spots",
    detail: "The amber dot is the spot Check the mesh reads away from held faces and sharp inside corners.",
    marks: [],
    places: [{ severity: "warning", point }],
  };
}

/** What the page gives the section: the outcome (or why there is none), whether a check is running, and how to start one. */
export interface MeshCheckUi {
  outcome: MeshCheck | { refused: string } | null;
  /** A Run or a check is under way (its progress and Cancel are in the status above). */
  busy: boolean;
  /** The design changed since the Run: Run again first. */
  stale: boolean;
  start(): void;
  /**
   * H4j: which run the result above shows and how to swap it, when the check has a Fine run that isn't the run you made
   * (absent after a Fine Run, or when the check was refused).
   */
  fine?: { shown: MeshShown; toggle(): void };
  /** The mesh of the run you made, so the answer's sentence is true of it; absent reads as Normal. */
  ran?: MeshSize;
  /** H4j: turns the view to the away line's spot (absent where the view can't). */
  showAway?(at: [number, number, number]): void;
}

/** The words beside Check the mesh before a check. */
export const MESH_CHECK_ABOUT = "Runs the test on two meshes, Normal and Fine (bigger and smaller pieces), and says how sure you can be of the safety factor. Fine usually has about eight times the points, so this takes a while.";

/** The Check the mesh section under a stress result. */
export function meshCheckSection(doc: Document, ui: MeshCheckUi): HTMLElement {
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] => {
    const e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const box = el("section", "testlab-meshcheck");
  box.setAttribute("aria-label", "Check the mesh");
  box.append(el("h4", undefined, "Check the mesh"));
  const o = ui.outcome;
  if (o === null) box.append(el("p", "testlab-meshcheck-about", MESH_CHECK_ABOUT));
  else if ("refused" in o) {
    const p = el("p", "testlab-meshcheck-refused", o.refused);
    p.setAttribute("role", "status");
    box.append(p);
  } else {
    const settled = o.finer ? o.stress : "unknown";
    box.dataset.settles = settled;
    const shown = ui.fine?.shown ?? "run";
    const plain = meshPlainWords(o, ui.ran);
    const head = el("p", "testlab-meshcheck-verdict");
    head.append(el("strong", undefined, plain));
    head.dataset.settles = settled;
    head.dataset.sure = plain.startsWith("Sure") ? "yes" : o.finer ? "less" : "unknown";
    const seen = meshSeenWords(o, shown);
    const more = foldFor(doc, o, "Details", "testlab-meshcheck-details");
    if (plain !== meshVerdictWords(o)) more.append(el("p", "testlab-meshcheck-moved", meshVerdictWords(o)));
    const list = el("ul", "testlab-meshcheck-lines");
    const away = o.finer && o.stress !== "settled" ? awayWords(o.away) : null;
    const spot = awaySpotAt(o);
    for (const line of meshCheckLines(o, shown)) {
      if (seen.includes(line)) continue; // in sight above, said once
      const li = el("li", undefined, line);
      if (line === away && spot !== null && ui.showAway) {
        li.className = "testlab-meshcheck-away";
        const look = el("button", "testlab-meshcheck-look", "Show");
        look.type = "button";
        look.dataset.testlab = "show-away";
        look.setAttribute("aria-label", "Show the amber dot in the view");
        look.title = "Turn the view to the amber dot: the spot this line reads.";
        const show = ui.showAway;
        look.addEventListener("click", () => show(spot));
        li.append(look);
      }
      list.append(li);
    }
    more.append(list);
    box.append(head, ...seen.map((w) => el("p", "testlab-meshcheck-why", w)), more);
  }
  const go = el("button", undefined, choiceName(o !== null && !("refused" in o) ? "Check again" : "Check the mesh", true));
  go.type = "button";
  go.dataset.testlab = "check-mesh";
  go.disabled = ui.busy || ui.stale;
  if (ui.stale) go.title = "The design changed since this run: Run again first.";
  go.addEventListener("click", () => ui.start());
  const fine = o !== null && !("refused" in o) ? ui.fine : undefined;
  if (fine) {
    const swap = el("button", undefined, fine.shown === "fine" ? "Back to your run" : "Show Fine's result");
    swap.type = "button";
    swap.dataset.testlab = "show-fine";
    swap.setAttribute("aria-pressed", String(fine.shown === "fine"));
    swap.disabled = ui.busy || ui.stale;
    swap.title = fine.shown === "fine" ? "Show the run you made again, above and in the view." : "Show the Fine run from this check above and in the view: its colours, card and safety factor.";
    swap.addEventListener("click", () => fine.toggle());
    const row = el("div", "testlab-meshcheck-buttons");
    row.append(swap, go);
    box.append(row);
  } else box.append(go);
  return box;
}
