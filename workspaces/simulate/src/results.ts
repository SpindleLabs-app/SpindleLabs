// TestLab's results (step T5b): a checked answer from the kernel turned into
// what the view and the panel show. The view draws the part bent, `scale`
// times its real bend (said in words), coloured by its stress or its bend
// on one scale from zero to the largest; the panel says the biggest bend
// and stress, the safety factor in a colour and a sentence, and always that
// it is an estimate. Results are never saved in the file: a Run makes them,
// and a design edit marks them out of date. Styles: styles/testlab-results.css.
//
// The panel leads with a card a person reads at a glance: the verdict and the
// safety factor, what that means for the load, the bend, and everything that
// warns, never folded. The set-up as it was run (the part, what it is made of,
// where it is pushed and held) and the factor's sum are behind its Details, and
// in Copy summary; every other number behind "How it was worked out". Past
// breaking, the linear answer's stress and bend are not what a real part
// would do, so the card never shows them and the details say so.

import type { AnalysisOverlay, DisplayMesh, Mechanical, StressTest, StressTestResult } from "@fission/core";
import { weakerWay } from "@fission/core";
import { mpaWords } from "./materials.ts";
import { wallsTooThin } from "./heat-mesh.ts";
import { bends, bentMesh, boxDiagonal, loadSize, drawnScale, ESTIMATE, factorFigure, figure, FROM_CHECK, safetyBand, STALE_SUMMARY, safetyWords, vertexColours, type SafetyBand } from "./run.ts";
import { amountWords, directionWords, isPressure, type HeldFace, type Load, type MeshSize, type Study } from "./study.ts";
import { downloadTestFile, fineRecordOf, testFileOf, type RunRecord } from "./test-file.ts";
import { atMost, suggestSection } from "./suggest.ts";
import { foldFor } from "./fold.ts";
import { meshCheckSection, type MeshCheckUi } from "./mesh-check.ts";

/** What the view's colours show. */
export type ColourBy = "stress" | "bend";

/** One result as the page keeps it (in memory only). */
export interface Result {
  answer: StressTestResult;
  /** How many times bigger than real the bend is drawn. */
  scale: number;
  mesh: DisplayMesh;
  vertexPoint: number[];
  /** Each point's bend, mm. */
  bend: number[];
  material: { name: string; mechanical: Mechanical };
  /** The set-up as it was when Run was pressed, so the card says what was tested even once the study changes. */
  setUp: RunSetUp;
  /** What Run gathered for the test file (test-file.ts), or null where none was (a result made in a test). */
  record: RunRecord | null;
  /** H4j: the Fine run of Check the mesh, not a Run (its card says so). */
  fromCheck?: true;
}

/** What was tested: the body's name, the held faces (by stable reference and name) and the loads, copied at Run. */
export interface RunSetUp {
  body: string;
  held: HeldFace[];
  loads: Load[];
  /** The mesh asked for (H4g); absent reads as Normal. */
  mesh?: MeshSize;
}

/** A study's set-up as Run tests it (a copy: later edits to the study never change it). */
export function setUpOf(study: Pick<Study, "body" | "fixtures" | "loads"> & Partial<Pick<Study, "mesh">>): RunSetUp {
  return {
    body: study.body?.label ?? "the part",
    held: study.fixtures.flatMap((f) => f.faces.map((face) => ({ ...face }))),
    loads: study.loads.map((l) => ({ ...l, faces: l.faces.map((face) => ({ ...face })) })),
    ...(study.mesh !== undefined ? { mesh: study.mesh } : {}),
  };
}

/** The overlay of the red dot where the stress is biggest. */
export const RESULT_OVERLAY = "testlab-result";
/** The overlay of the violet dot where the part moves most. */
export const BEND_OVERLAY = "testlab-result-bend";

/** A checked answer ready to draw. */
export function resultOf(answer: StressTestResult, material: Result["material"], setUp: RunSetUp, record: RunRecord | null = null): Result {
  const scale = drawnScale(answer.maxDisplacement, boxDiagonal(answer.points));
  const { mesh, vertexPoint } = bentMesh(answer, scale);
  return { answer, scale, mesh, vertexPoint, bend: bends(answer), material, setUp, record };
}

/**
 * The Fine run of Check the mesh as a result of its own (H4j): the run's material and set-up with the Fine mesh, and the
 * run's test file record with the test as sent for Fine (`sent`) and its study's Mesh Fine (`fineRecordOf`), so Export
 * test file saves the Fine run that is shown and re-runs it exactly; no record where the run had none or Fine's sent
 * test isn't known.
 */
export function fineResultOf(run: Result, answer: StressTestResult, sent: StressTest | null): Result {
  const record = run.record !== null && sent !== null ? fineRecordOf(run.record, sent) : null;
  return { ...resultOf(answer, run.material, { ...run.setUp, mesh: "fine" }, record), fromCheck: true };
}

/** The view's colours for the result by stress (0 to the largest) or by bend (0 to the largest). */
export function resultColours(r: Result, by: ColourBy): number[] {
  return by === "stress" ? vertexColours(r.vertexPoint, r.answer.vonMises, r.answer.maxVonMises) : vertexColours(r.vertexPoint, r.bend, r.answer.maxDisplacement);
}

/** The point of the answer's surface nearest `at` (where the kernel says a largest is), drawn where the bent part has it. */
export function drawnAt(r: Result, at: readonly number[]): [number, number, number] {
  const p = r.answer.points;
  let best = 0;
  let gap = Infinity;
  for (let i = 0; i < p.length; i += 3) {
    const d = Math.hypot(p[i] - at[0], p[i + 1] - at[1], p[i + 2] - at[2]);
    if (d < gap) [gap, best] = [d, i];
  }
  const u = r.answer.displacement;
  return [p[best] + r.scale * u[best], p[best + 1] + r.scale * u[best + 1], p[best + 2] + r.scale * u[best + 2]];
}

/**
 * The two dots over the coloured part, each its own overlay so the key by the part (view-scale.ts) has a line for each in its dot's colour
 * (Ben, 19 Nov: one red line for both left the violet dot unexplained): red at the biggest stress, violet at the
 * biggest bend.
 */
export function resultOverlays(r: Result): AnalysisOverlay[] {
  return [
    {
      id: RESULT_OVERLAY,
      ownKey: true,
      label: "Red dot: biggest stress",
      detail:
        governingPull(r) === null
          ? "The red dot is where the stress is biggest: where the part would start to break first."
          : "The red dot is where the stress is biggest. The part is pulled apart harder somewhere than that stress, and the safety factor is measured against that pull: see How it was worked out.",
      marks: [],
      places: [{ severity: "error", point: drawnAt(r, r.answer.maxVonMisesAt) }],
    },
    {
      id: BEND_OVERLAY,
      ownKey: true,
      label: "Violet dot: biggest bend",
      detail: "The violet dot is where the part moves most under the loads.",
      marks: [],
      places: [{ severity: "info", point: drawnAt(r, r.answer.maxDisplacementAt) }],
    },
  ];
}

/** At least this share of the strength and the reddest spot is said to be close to it: the verdict's own "Holds, just" (a safety factor under 2). */
const CLOSE = 0.5;

/**
 * What red is on a part coloured by stress. The colours run to this part's own biggest stress, whatever its size, so
 * red is only "the hardest-worked spot"; where that spot itself is close to or past what the material can take, it says
 * so. The strength is the one the verdict used: a print's across its layers, the weaker way. Where a pull, not this
 * stress, sets the safety factor (governingPull), red is not what decides, and it says that.
 */
export function redWords(r: Result): string {
  const m = r.material.mechanical;
  if (r.answer.safetyFactor === null || !(r.answer.maxVonMises > 0)) return "Nothing in the part is stressed.";
  const strength = weakerWay(m).strength;
  const across = m.printed ? " across its layers" : "";
  const mpa = strength / 1e6; // the library is in Pa, the answer in MPa
  const share = r.answer.maxVonMises / mpa;
  const limit = `${r.material.name} ${m.strengthKind === "yield" ? "starts to bend for good" : "breaks"}${across} at about ${mpaWords(strength)}`;
  if (share > 1) return `The reddest spot is past what ${r.material.name} can take${across} (about ${mpaWords(strength)}).`;
  const pull = governingPull(r);
  if (pull !== null && pull / mpa > CLOSE) return `Red is this part's biggest stress. The safety factor goes by its biggest pull, ${figure(pull)} MPa: ${limit}.`;
  if (share > CLOSE) return `The reddest spot is close to what ${r.material.name} can take${across} (about ${mpaWords(strength)}).`;
  return `Red is only this part's hardest-worked spot. ${limit}.`;
}

/** "Drawn 2,000 times bigger than the real bend", that it is drawn as it is, or (below 1) that a bend too big to draw truly is drawn smaller. */
export function scaleWords(scale: number): string {
  if (scale === 1) return "The bend is drawn as big as it really is.";
  if (scale < 1) return `This estimate is for small bends and this one is too big to draw truly, so it is drawn ${Math.round(1 / scale).toLocaleString("en")} times smaller than worked out, just to show which way the part goes.`;
  return `The bend is drawn ${scale.toLocaleString("en")} times bigger than it really is, so you can see it.`;
}

/** The result's lines, each a label and its words, in the panel's order. */
export function resultLines(r: Result): { label: string; words: string }[] {
  const m = r.material.mechanical;
  const strength = weakerWay(m).strength;
  const kind = m.strengthKind === "yield" ? "yield strength" : "breaking strength";
  return [
    { label: "Biggest bend", words: `${figure(r.answer.maxDisplacement)} mm` },
    { label: "Biggest stress", words: `${figure(r.answer.maxVonMises)} MPa, the highest found anywhere in the part (${r.material.name}'s ${kind}: ${mpaWords(strength)}${m.printed ? ", across the layers" : ""})` },
    ...pullLine(r, strength),
  ];
}

/**
 * The biggest pull (tension) when it, not the biggest stress, sets the safety factor; else null (H4q). Since kernel
 * 0.33.102 the factor is the strength over the larger of the two, so a part pulled three ways (a held end that can't
 * narrow) shows a factor that the biggest stress alone doesn't divide into. Only when the two differ as shown, to three
 * figures: a part pulled along one line has them equal, and "a pull of 10 MPa, more than the stress of 10 MPa" is noise.
 */
export function governingPull(r: Pick<Result, "answer">): number | null {
  const { maxPrincipal, maxVonMises } = r.answer;
  return maxPrincipal > maxVonMises && figure(maxPrincipal) !== figure(maxVonMises) ? maxPrincipal : null;
}

/** The facts' line for the biggest pull when it sets the safety factor, worked so the panel's numbers divide out. */
function pullLine(r: Result, strength: number): { label: string; words: string }[] {
  const pull = governingPull(r);
  if (pull === null || r.answer.safetyFactor === null) return [];
  return [{ label: "Biggest pull", words: `${figure(pull)} MPa pulling the material apart, more than the biggest stress, so the safety factor is measured against it: ${mpaWords(strength)} ÷ ${figure(pull)} MPa = ${factorWords(r.answer.safetyFactor)}` }];
}

/** The safety factor in words for its badge ("3.4", "over 1,000"), or "none" when nothing is stressed. */
export function factorWords(factor: number | null): string {
  if (factor === null) return "none";
  return factor > 1000 ? "over 1,000" : factorFigure(factor);
}

/** How the answer was worked out, in one sentence (the panel's details). */
export function methodWords(r: Result): string {
  const a = r.answer;
  // Measured against the loads' sizes as sent (loadSize; loads that cancel out sum to round-off, A4-4), or the sum the kernel applied where no record was kept.
  const size = r.record !== null ? loadSize(r.record.sent.loads, a) : Math.hypot(...a.applied);
  const off = Math.hypot(a.applied[0] + a.reaction[0], a.applied[1] + a.reaction[1], a.applied[2] + a.reaction[2]) / size;
  const which = r.setUp.mesh === "fine" ? "A fine mesh" : r.setUp.mesh === "coarse" ? "A coarse mesh" : "A mesh";
  return `${which} of ${a.elements.toLocaleString("en")} tetrahedra (ten points each) with ${a.nodes.toLocaleString("en")} points, about ${figure(a.size)} mm apart, solved ${a.method === "direct" ? "directly" : "step by step"}; the loads and what holds the part balance to within ${off < 1e-9 ? "a billionth" : `${figure(off * 100)}%`}.`;
}

/**
 * TV3 (Ben's critique, 12 Dec 2026): what kind of answer the card is, on the card itself, so a big safety factor is never
 * read as more than it is. The link opens the guide's TestLab chapter (SCOPE_CHAPTER, packages/viewport's guide) in place.
 */
export const SCOPE_WORDS = "Linear static estimate: no own weight, buckling, fatigue, contact, big bends or impacts.";
/** The same limits on the card, in plain words: static is a load that stays still, fatigue cracks from repeated loads, contact parts touching. */
export const LIMITS_WORDS = "An estimate, not a promise, for a load that stays still. It leaves out the part's own weight, buckling, cracks from repeated loads, parts touching, big bends and knocks.";
export const SCOPE_LINK = "What it leaves out";
export const SCOPE_CHAPTER = "testlab";

/** A piece of a card line: words, or a face named by its words (a button on the card that shows the face). */
export type CardPart = string | HeldFace;

/** A card line's parts as plain words. */
export const partsWords = (parts: readonly CardPart[]): string => parts.map((p) => (typeof p === "string" ? p : p.label)).join("");

/** Faces in a list: "A", "A and B", "A, B and C"; "nothing" for none. */
function listParts(faces: readonly HeldFace[]): CardPart[] {
  if (faces.length === 0) return ["nothing"];
  return faces.flatMap((f, i): CardPart[] => (i === 0 ? [f] : [i === faces.length - 1 ? " and " : ", ", f]));
}

/** What breaking means for the material: a metal starts to bend for good at its yield, a plastic breaks. */
const brokenVerb = (m: Mechanical) => (m.strengthKind === "yield" ? "bend for good" : "break");

/** A load as the card says it, its faces as parts: "9,800 N down on " + Top face, "20 kPa pressing square into " + Top face. */
export function pushedParts(load: Load, held: readonly HeldFace[] = []): CardPart[] {
  const faces = listParts(load.faces);
  const amount = amountWords(load);
  if (isPressure(load.unit)) return [`${amount} pressing square into `, ...faces];
  return load.direction === "into" ? [`${amount} square into `, ...faces] : [`${amount} ${directionWords(load.direction, held)} on `, ...faces];
}

/** A load as the card says it, with its faces by name: "9,800 N down on Top face", "20 kPa pressing square into Top face". */
export function pushedWords(load: Load, held: readonly HeldFace[] = []): string {
  return partsWords(pushedParts(load, held));
}

/** The card's one-word verdict, from the safety factor's band. */
export function verdictWords(r: Result): string {
  const band = safetyBand(r.answer.safetyFactor);
  if (band === "fails") return r.material.mechanical.strengthKind === "yield" ? "Would bend for good" : "Would break";
  return band === "close" ? "Holds, just" : "Holds";
}

/** What a screen reader hears when a run ends: "Result: Holds, safety factor 72." */
export const resultWords = (r: Result): string => `Result: ${verdictWords(r)}, safety factor ${factorWords(r.answer.safetyFactor)}.`;

/**
 * Where it would start to break, or null when nothing is stressed. The answer is linear, so every stress grows in step
 * with the loads, and the biggest reaches the strength when the loads are the safety factor times what they are. One
 * load is said in its own unit; more than one as a multiple of them all; rounded down, so it is never more than it takes.
 */
export function limitWords(r: Result): string | null {
  const factor = r.answer.safetyFactor;
  if (factor === null) return null;
  const verb = brokenVerb(r.material.mechanical);
  const loads = r.setUp.loads;
  if (factor > 1000) return `It could take over 1,000 times these loads before it starts to ${verb}.`;
  const at = loads.length === 1 ? `${atMost(loads[0].amount * factor)} ${loads[0].unit}` : `${atMost(factor)} times these loads`;
  return factor < 1 ? `It would start to ${verb} at about ${at}.` : `It could take about ${at} before it starts to ${verb}.`;
}

/** Shares said by name; one is used when it is at most NAMED_OVER more than the factor, or a tenth less. */
const SHARES: readonly (readonly [number, string])[] = [[0.1, "a tenth"], [0.2, "a fifth"], [0.25, "a quarter"], [1 / 3, "a third"], [0.5, "half"], [2 / 3, "two thirds"], [0.75, "three quarters"], [0.9, "nine tenths"]];
const NAMED_OVER = 0.03;

/** The share of the load a part that would break takes, in words before "this load": a named share close by, else a percentage rounded down. */
export function shareWords(factor: number): string {
  if (factor >= 0.95) return "just under";
  if (factor < 0.01) return "less than a hundredth of";
  const near = SHARES.filter(([s]) => s <= factor * (1 + NAMED_OVER) && s >= factor / 1.1).sort((a, b) => Math.abs(a[0] - factor) - Math.abs(b[0] - factor))[0];
  return near ? `about ${near[1]} of` : `about ${Math.floor(Number((factor * 100).toPrecision(12)))}% of`;
}

/** The card's plain line where the load it takes doesn't say enough: only just over 1, and nothing stressed. Else null. */
export function meansWords(r: Result): string | null {
  const factor = r.answer.safetyFactor;
  if (factor === null) return "Nothing in the part is stressed by these loads, so there is no safety factor to give.";
  const m = r.material.mechanical;
  return safetyBand(factor) === "close" ? `It holds, but with little to spare: a weaker ${m.printed ? "print" : "piece of the material"} or a bigger load could make it ${brokenVerb(m)}.` : null;
}

/**
 * limitWords as the card says it: with what that is of the load tested, which is what the safety factor means. Several
 * loads are only ever a multiple of them all, so that is said once.
 */
export function cardLimitWords(r: Result): string | null {
  const factor = r.answer.safetyFactor;
  const words = limitWords(r);
  if (factor === null || words === null || factor > 1000) return words;
  const verb = brokenVerb(r.material.mechanical);
  const one = r.setUp.loads.length === 1;
  if (factor < 1) return one ? `${words.slice(0, -1)}, ${shareWords(factor)} this load.` : `It would start to ${verb} at ${shareWords(factor)} these loads.`;
  const times = atMost(factor);
  if (!one) return times === "1" ? `It could take about these loads, and no more, before it starts to ${verb}.` : words;
  return `${words.slice(0, -1)}: ${times === "1" ? "about this load and no more" : `about ${factorFigure(factor)} times this load`}.`;
}

/**
 * What the safety factor is, in the card's own numbers, so they divide out there: the material's strength (a print's across
 * its layers, the weaker way) over the biggest stress, or over the biggest pull when that sets it (governingPull). A
 * part read 6.81 MPa in the legend and 3.76 on the card, which don't multiply to PLA's 35. Null with nothing
 * stressed, past 1,000 and past breaking, where the card shows no linear number.
 */
export function factorSum(r: Result): string | null {
  const factor = r.answer.safetyFactor;
  if (factor === null || factor > 1000 || safetyBand(factor) === "fails") return null;
  const m = r.material.mechanical;
  const pull = governingPull(r);
  const over = pull === null ? `the biggest stress, ${figure(r.answer.maxVonMises)} MPa` : `the biggest pull, ${figure(pull)} MPa (more than the biggest stress, ${figure(r.answer.maxVonMises)} MPa)`;
  return `Safety factor: ${r.material.name}'s strength${m.printed ? " across its layers, the weaker way" : ""}, ${mpaWords(weakerWay(m).strength)}, divided by ${over}.`;
}

/**
 * Said beside a held part that could be a shelf or plate resting on its ends (bug-reports #40): TestLab only holds faces
 * solid, and a steel shelf that only rests read "Holds, just, 1.15" where by hand it bends for good at 0.89. TestLab once
 * offered that as a situation, and a study doesn't remember how it was set up, so every study that could be one says it.
 */
export const REST_WORDS = "Held faces are fixed solid: they can't move or tilt. A shelf or plate that only rests on its ends bends much more, and breaks at a smaller load, than TestLab says: it can't test that yet.";

/**
 * Whether a set-up could be a part resting on what holds it: something pushes down (or square into a face) and it is held
 * by two faces or more, or by its bottom; or a weight falls any way, as the part may be drawn on its side, and it is held
 * by two faces or more. One face screwed to a wall, or a part only pulled, can't be.
 */
export function couldRest(s: { held: readonly HeldFace[]; loads: readonly Pick<Load, "direction" | "unit">[] }): boolean {
  const pressed = s.loads.some((l) => isPressure(l.unit) || l.direction === "down" || l.direction === "into");
  const weighed = s.loads.some((l) => l.unit === "kg" || l.unit === "lb");
  return ((pressed || weighed) && s.held.length >= 2) || (pressed && s.held.some((f) => /^bottom face/i.test(f.label)));
}

/** Said beside the safety factor when the walls are too thin for the mesh (heat-mesh.ts wallsTooThin). Measured on U shapes with 2 to 3 mm walls: up to 11% over a finer mesh's. */
export const THIN_WORDS = "This part's walls are thin for its size, so the mesh is coarser than they need and the safety factor can read too strong, by about a tenth on parts we measured. Check the mesh runs Fine as well, where this part allows it: count on the lower of the two.";

/** The card's set-up lines, each a label and its parts (a face named is a part of its own): the part, what it is made of, each load, what holds it. */
export function cardParts(r: Result): { label: string; parts: CardPart[] }[] {
  const m = r.material.mechanical;
  return [
    { label: "Part", parts: [r.setUp.body] },
    { label: "Made of", parts: [m.printed ? `${r.material.name}, printed` : r.material.name] },
    ...r.setUp.loads.map((l) => ({ label: "Pushed", parts: pushedParts(l, r.setUp.held) })),
    { label: "Held", parts: listParts(r.setUp.held) },
    ...(r.fromCheck ? [{ label: "Mesh", parts: [FROM_CHECK] }] : []),
  ];
}

/** The card's set-up lines, each a label and its words. */
export function cardLines(r: Result): { label: string; words: string }[] {
  return cardParts(r).map((l) => ({ label: l.label, words: partsWords(l.parts) }));
}

/** The card as plain text, for Copy summary. */
export function summaryText(r: Result, stale = false): string {
  const limit = limitWords(r);
  return [
    `TestLab result: ${verdictWords(r)} (safety factor ${factorWords(r.answer.safetyFactor)})`,
    ...(stale ? [STALE_SUMMARY] : []),
    ...cardLines(r).map((l) => `${l.label}: ${l.words}`),
    ...(limit === null ? [] : [limit]),
    ...(factorSum(r) === null ? [] : [factorSum(r)!]),
    ...(wallsTooThin(r.answer) ? [THIN_WORDS] : []),
    ...(couldRest(r.setUp) ? [REST_WORDS] : []),
    SCOPE_WORDS,
    "An estimate, not a promise.",
  ].join("\n");
}

/** Said in the details when the part would break: the linear numbers past breaking are not what a real part does. */
export function brokenWords(r: Result): string | null {
  if (safetyBand(r.answer.safetyFactor) !== "fails") return null;
  return `Worked out as if the part stayed in one piece: it would ${brokenVerb(r.material.mechanical)} before these loads are reached, so the bend and stress below are bigger than a real part would show.`;
}

/**
 * What the card's face names do (Ben, 19 Nov: a face named on the card is a button that turns the view to it): `whyNot`
 * says why a face can't be shown now (an edit took it away or gave its name to two), else null; `show` shows it.
 */
export interface FaceButtons {
  whyNot(face: HeldFace): string | null;
  show(face: HeldFace): void;
}

/**
 * The results section of the panel (`stale`: the design changed since the Run). With `faces`, every face the card names
 * is a button that shows it in the view; one that can't be shown now is marked and says why when tapped.
 */
export function resultSection(doc: Document, r: Result, by: ColourBy, stale: boolean, colourBy: (by: ColourBy) => void, faces?: FaceButtons, check?: MeshCheckUi): HTMLElement {
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] => {
    const e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const box = el("section", "testlab-results");
  box.setAttribute("aria-label", "Result");
  box.dataset.stale = String(stale);
  const title = r.fromCheck ? "Fine result" : "Result";
  if (r.fromCheck) box.dataset.shown = "fine";
  box.append(el("h3", undefined, stale ? `${title} (out of date)` : title));
  const band: SafetyBand = safetyBand(r.answer.safetyFactor);
  // The card: the verdict and the set-up that was tested, at a glance (and screenshot or copied as it is).
  const card = el("div", "testlab-results-card");
  card.dataset.band = band;
  const verdict = el("strong", "testlab-results-verdict", verdictWords(r));
  verdict.dataset.band = band;
  const factor = el("p", "testlab-results-factor");
  factor.dataset.band = band;
  factor.append(el("span", "testlab-results-factor-label", "Safety factor"), el("strong", "testlab-results-factor-value", factorWords(r.answer.safetyFactor)));
  const head = el("div", "testlab-results-head");
  head.append(verdict, factor);
  const setUp = el("dl", "testlab-results-setup");
  // Said in the card's status line (under Copy summary): a face that can't be shown now, and why.
  const copied = el("span", "testlab-results-copied");
  copied.setAttribute("role", "status");
  const facePart = (f: HeldFace): HTMLElement => {
    if (!faces) return el("span", undefined, f.label);
    const b = el("button", "testlab-results-face", f.label);
    b.type = "button";
    b.dataset.testlabFace = f.ref.id;
    b.setAttribute("aria-label", `Show ${f.label} in the view`);
    const why = faces.whyNot(f);
    b.title = why ?? `Turn the view to ${f.label}`;
    if (why !== null) b.setAttribute("aria-disabled", "true");
    b.addEventListener("click", () => {
      const now = faces.whyNot(f);
      if (now !== null) copied.textContent = now;
      else {
        copied.textContent = "";
        faces.show(f);
      }
    });
    return b;
  };
  for (const line of cardParts(r)) {
    const dd = el("dd");
    dd.append(...line.parts.map((p) => (typeof p === "string" ? doc.createTextNode(p) : facePart(p))));
    setUp.append(el("dt", undefined, line.label), dd);
  }
  card.append(head);
  if (wallsTooThin(r.answer)) card.append(el("p", "testlab-rest testlab-thin", THIN_WORDS));
  const means = meansWords(r);
  if (means !== null) card.append(el("p", "testlab-results-means", means));
  const limit = cardLimitWords(r);
  if (limit !== null) card.append(el("p", "testlab-results-limit", limit));
  if (band !== "fails") card.append(el("p", "testlab-results-bend", `Bends at most ${figure(r.answer.maxDisplacement)} mm.`));
  if (couldRest(r.setUp)) card.append(el("p", "testlab-rest", REST_WORDS));
  const scope = el("p", "testlab-results-scope", `${LIMITS_WORDS} `);
  const guide = el("a", undefined, SCOPE_LINK);
  guide.href = `?guide=${SCOPE_CHAPTER}`;
  guide.dataset.guide = SCOPE_CHAPTER;
  scope.append(guide);
  card.append(scope);
  const details = foldFor(doc, r, "Details", "testlab-results-details");
  details.append(setUp);
  const sum = factorSum(r);
  if (sum !== null) details.append(el("p", "testlab-results-sum", sum));
  card.append(details);
  const foot = el("div", "testlab-results-foot");
  const copy = el("button", undefined, "Copy summary");
  copy.type = "button";
  copy.dataset.testlab = "copy-summary";
  copy.addEventListener("click", () => {
    const failed = () => void (copied.textContent = "Couldn't copy: select the card's words and copy them instead.");
    const clip = doc.defaultView?.navigator.clipboard;
    if (!clip) return failed();
    clip.writeText(summaryText(r, stale)).then(() => void (copied.textContent = "Copied."), failed);
  });
  foot.append(copy);
  // Export test file (Ben, 19 Nov): the whole run in one file to send for checking: the design, the set-up, the test as
  // sent and the kernel's whole answer (test-file.ts).
  const record = r.record;
  if (record !== null) {
    const save = el("button", undefined, "Export test file");
    save.type = "button";
    save.dataset.testlab = "export-file";
    save.title = "Save this run as one file: the part, what holds and pushes it, the material and the full result, so it can be run again and checked.";
    save.addEventListener("click", () => {
      try {
        downloadTestFile(doc, testFileOf(record, r.answer, summaryText(r), new Date()), r.setUp.body);
        copied.textContent = "Test file saved.";
      } catch (e) {
        copied.textContent = `Couldn't save the test file: ${e instanceof Error ? e.message : String(e)}`;
      }
    });
    foot.append(save);
  }
  foot.append(copied);
  card.append(foot);
  box.append(card);
  // What the view's colours show; the scale and what red means are over the view, by the part (view-scale.ts).
  const choose = el("div", "testlab-results-by");
  choose.setAttribute("role", "group");
  choose.setAttribute("aria-label", "Colour the part by");
  for (const [value, text] of [
    ["stress", "Stress"],
    ["bend", "Bend"],
  ] as const) {
    const b = el("button", undefined, text);
    b.type = "button";
    b.dataset.testlabBy = value;
    b.setAttribute("aria-pressed", String(by === value));
    b.addEventListener("click", () => colourBy(value));
    choose.append(b);
  }
  box.append(choose);
  // On a phone the key by the part keeps only its scale while this sheet is open, so what red means is said here too (hidden on a wide screen: testlab-results.css).
  if (by === "stress") box.append(el("p", "testlab-results-red", redWords(r)));
  // T5c6: ways to make it hold more, read from this result (suggest.ts).
  const help = suggestSection(doc, r);
  if (help !== null) box.append(help);
  // H4h: Check the mesh, Normal against Fine (mesh-check.ts), when the page can run one.
  if (check) box.append(meshCheckSection(doc, { ran: r.setUp.mesh ?? "normal", ...check }));
  // Everything else, behind "How it was worked out": past breaking, first that the numbers are not real.
  const how = foldFor(doc, r, "How it was worked out", "testlab-results-how");
  const broken = brokenWords(r);
  if (broken !== null) how.append(el("p", "testlab-results-broken", broken));
  how.append(el("p", "testlab-results-words", safetyWords(r.answer.safetyFactor, r.material.mechanical.strengthKind, governingPull(r) === null ? "stress" : "pull")));
  const facts = el("dl", "testlab-results-facts");
  for (const line of resultLines(r)) facts.append(el("dt", undefined, line.label), el("dd", undefined, line.words));
  how.append(facts, el("p", "testlab-results-words", scaleWords(r.scale)), el("p", "testlab-results-words", ESTIMATE), el("p", undefined, methodWords(r)));
  box.append(how);
  return box;
}
