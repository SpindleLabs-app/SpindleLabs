// TestLab's heat results (step H4c): a heat test's answer from the kernel checked, then turned into what the view and
// the panel show. The view colours the part by temperature on one scale from its coldest (blue) to its hottest (red),
// with a red dot at the hottest place and a violet dot at the coldest; the panel's card says the hottest and coldest,
// the set-up as it was run and the watts each group moves, and warns in plain words when the answer steps outside the
// temperatures the test allows (`outside` above 0: the mesh is too coarse there; the numbers are never clamped, Ben's
// rule from H3). Results are never saved in the file: a Run makes them, and a design edit marks them out of date.
// Styles: styles/testlab-results.css (the card's frame, shared with stress) and styles/testlab-heat.css.
//
// The heat books (the kernel's module notes): every watt put in by a hold or a heater leaves through a cooled face or
// a hold, so Σ supplied + Σ heated = Σ convected. An answer that doesn't balance lost heat somewhere and is not shown.

import type { AnalysisOverlay, DisplayMesh, HeatLimits, HeatTest, HeatTestResult, TemperatureUnit } from "@fission/core";
import { temperatureSign } from "@fission/core";
import { changeOf, temperatureWords } from "./temperatures.ts";
import { foldFor } from "./fold.ts";
import { bentMesh, boxDiagonal, figure, FROM_CHECK, scaleColour, STALE_SUMMARY, vertexColours } from "./run.ts";
import { coolerWords, groupName, heaterWords, heldWords, type HeatMesh, type HeatStudy } from "./heat-study.ts";

export { temperatureWords } from "./temperatures.ts";
import type { HeldFace } from "./picks.ts";
import { downloadTestFile, fineRecordOf, heatTestFileOf, type HeatRunRecord } from "./test-file.ts";

/** How far the solver's true residual may be from zero, as a share of the right-hand side: as the stress test's (run.ts MAX_RESIDUAL). */
export const MAX_HEAT_RESIDUAL = 1e-6;

/**
 * How far the heat books may be from balancing, as a share of the heat moved (plus the round-off floor, `heatScale`):
 * 1e-6, as the stress test's loads and reactions (run.ts MAX_IMBALANCE). A converged answer balances to round-off.
 */
export const MAX_HEAT_IMBALANCE = 1e-6;

/** How far a heater's watts may be from the power asked, as a share of it: 1e-6. The kernel spreads the power exactly, to round-off. */
export const MAX_POWER_MISS = 1e-6;

const finite = (xs: readonly number[]) => xs.every((x) => Number.isFinite(x));
const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);

/** Each face's area on the answer's surface, mm², by face number. */
export function faceAreas(r: Pick<HeatTestResult, "points" | "triangles" | "triangleFaces">): Map<number, number> {
  const out = new Map<number, number>();
  const p = r.points;
  for (let t = 0; t < r.triangleFaces.length; t++) {
    const [a, b, c] = [r.triangles[3 * t], r.triangles[3 * t + 1], r.triangles[3 * t + 2]];
    const u = [p[3 * b] - p[3 * a], p[3 * b + 1] - p[3 * a + 1], p[3 * b + 2] - p[3 * a + 2]];
    const v = [p[3 * c] - p[3 * a], p[3 * c + 1] - p[3 * a + 1], p[3 * c + 2] - p[3 * a + 2]];
    const area = Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2;
    out.set(r.triangleFaces[t], (out.get(r.triangleFaces[t]) ?? 0) + area);
  }
  return out;
}

/**
 * The size of a round-off slip in the heat books, W: the heat moved, plus how much heat the part and its fluids would
 * move across the largest temperature in the test. A test with nothing heated and one temperature moves no heat at all,
 * and its books balance only to round-off of the second part (each node's flow is a sum of terms that size), so
 * measuring the slip against the heat moved alone would refuse a right answer. The second part: the conductance of
 * the part across its box (k in W/(m·K) × its diagonal in m) and each cooled group's film (h × its area in m²), times
 * the largest temperature's size in K (1 K added, so 0 °C counts).
 */
export function heatScale(r: HeatTestResult, test: HeatTest): number {
  const moved = sum(r.supplied.map(Math.abs)) + sum(r.heated.map(Math.abs)) + sum(r.convected.map(Math.abs));
  const temps = [r.hottest, r.coldest, ...(test.held ?? []).map((g) => g.temperature), ...(test.cooled ?? []).map((g) => g.ambient)];
  const big = 1 + Math.max(...temps.map(Math.abs));
  const areas = faceAreas(r);
  const films = sum((test.cooled ?? []).map((g) => g.coefficient * 1e-6 * sum(g.faces.map((f) => areas.get(f) ?? 0))));
  return moved + (test.conductivity * 1e-3 * boxDiagonal(r.points) + films) * big;
}

/**
 * Why a heat answer can't be shown (in words, asking for a report), or null when it checks out: its lists fit together,
 * every number is one, the hottest and coldest bound every temperature on the surface, `outside` is 0 or more, each
 * group of the test has its watts, each heater given in watts got its power, the solver converged
 * (MAX_HEAT_RESIDUAL), and the heat books balance (MAX_HEAT_IMBALANCE of `heatScale`).
 */
export function heatAnswerProblem(r: HeatTestResult, test: HeatTest): string | null {
  const bad = (why: string) => `TestLab's answer didn't check out (${why}), so it is not shown. Please report this.`;
  const n = r.points.length / 3;
  if (!Number.isInteger(n) || n === 0 || r.temperature.length !== n || r.flux.length !== r.points.length) return bad("its lists don't fit together");
  if (r.triangles.length % 3 !== 0 || r.triangles.length === 0 || r.triangleFaces.length !== r.triangles.length / 3 || r.triangles.some((i) => !(Number.isInteger(i) && i >= 0 && i < n))) return bad("its surface doesn't fit together");
  const held = test.held ?? [];
  const heated = test.heated ?? [];
  const cooled = test.cooled ?? [];
  if (r.supplied.length !== held.length || r.heated.length !== heated.length || r.convected.length !== cooled.length) return bad("it doesn't give the heat each group moves");
  if (!finite(r.points) || !finite(r.temperature) || !finite(r.flux) || !finite([...r.supplied, ...r.heated, ...r.convected, r.hottest, r.coldest, r.maxFlux, r.outside, r.relativeResidual, ...r.hottestAt, ...r.coldestAt])) return bad("a number in it isn't one");
  if (!(r.outside >= 0)) return bad("how far it strays is below 0");
  if (!(r.coldest <= r.hottest) || r.temperature.some((t) => t > r.hottest || t < r.coldest)) return bad("its hottest and coldest aren't");
  for (const [i, g] of heated.entries()) if ("power" in g && !(Math.abs(r.heated[i] - g.power) <= MAX_POWER_MISS * Math.abs(g.power))) return bad(`${groupName("heated", i)} didn't get the power asked`);
  if (!(r.relativeResidual <= MAX_HEAT_RESIDUAL)) return bad("the solver didn't settle on an answer");
  const off = Math.abs(sum(r.supplied) + sum(r.heated) - sum(r.convected));
  if (!(off <= MAX_HEAT_IMBALANCE * heatScale(r, test))) return bad("the heat put in and taken out don't balance");
  return null;
}

/** One group of a heat set-up as Run tested it: its name, its words and its faces. */
export interface HeatGroupSetUp {
  kind: "held" | "heated" | "cooled";
  name: string;
  /** Its words with its temperature in a unit (H5c2: worded when shown, so a new Settings choice words it again). */
  words: (unit: TemperatureUnit) => string;
  faces: HeldFace[];
}

/** What a heat Run tested: the body's name, the material and its conductivity, and each group, copied at Run. */
export interface HeatSetUp {
  body: string;
  material: string;
  conductivity: number;
  groups: HeatGroupSetUp[];
  /** The mesh asked for (H4f); absent reads as Normal. */
  mesh?: HeatMesh;
  /** The material's heat limits, said beside a hotter answer (heatLimitWords); absent: not known, nothing said. */
  limits?: HeatLimits;
}

/** A heat study's set-up as Run tests it (a copy: later edits to the study never change it). */
export function heatSetUpOf(study: HeatStudy, material: { name: string; conductivity: number; limits?: HeatLimits }): HeatSetUp {
  const copy = (faces: readonly HeldFace[]) => faces.map((f) => ({ ...f }));
  return {
    body: study.body?.label ?? "the part",
    material: material.name,
    conductivity: material.conductivity,
    groups: [
      ...study.held.map((g, i): HeatGroupSetUp => ({ kind: "held", name: groupName("held", i), words: ((held) => (unit: TemperatureUnit) => heldWords(held, unit))({ ...g, faces: copy(g.faces) }), faces: copy(g.faces) })),
      ...study.heated.map((g, i): HeatGroupSetUp => ({ kind: "heated", name: groupName("heated", i), words: ((heater) => () => heaterWords(heater))({ ...g, faces: copy(g.faces) }), faces: copy(g.faces) })),
      ...study.cooled.map((g, i): HeatGroupSetUp => ({ kind: "cooled", name: groupName("cooled", i), words: ((cooler) => (unit: TemperatureUnit) => coolerWords(cooler, undefined, unit))({ ...g, faces: copy(g.faces) }), faces: copy(g.faces) })),
    ],
    mesh: study.mesh,
    ...(material.limits === undefined ? {} : { limits: material.limits }),
  };
}

/** One heat result as the page keeps it (in memory only). */
export interface HeatResult {
  answer: HeatTestResult;
  /** The test as sent, which the answer is checked against. */
  test: HeatTest;
  mesh: DisplayMesh;
  vertexPoint: number[];
  setUp: HeatSetUp;
  /** What Export test file saves with the answer (H4e), or null when the Run couldn't gather it. */
  record: HeatRunRecord | null;
  /** H4l: the Fine run of Check the mesh, not a Run (its card says so). */
  fromCheck?: true;
}

/** A checked heat answer ready to draw: its surface as it is (heat doesn't move the part). */
export function heatResultOf(answer: HeatTestResult, test: HeatTest, setUp: HeatSetUp, record: HeatRunRecord | null = null): HeatResult {
  const { mesh, vertexPoint } = bentMesh({ ...answer, displacement: answer.points.map(() => 0) }, 0);
  return { answer, test, mesh, vertexPoint, setUp, record };
}

/**
 * The Fine run of Check the mesh as a heat result of its own (H4l, as results.ts `fineResultOf` for stress): the Run's
 * set-up with the Fine mesh, the answer checked against Fine's test as sent (`sent`), and the Run's test file record
 * with that test and its study's Mesh Fine (`fineRecordOf`), so Export test file saves the Fine run shown and re-runs it
 * exactly; no record where the Run had none.
 */
export function fineHeatResultOf(run: HeatResult, answer: HeatTestResult, sent: HeatTest): HeatResult {
  const record = run.record !== null ? fineRecordOf(run.record, sent) : null;
  return { ...heatResultOf(answer, sent, { ...run.setUp, mesh: "fine" }, record), fromCheck: true };
}

/** The view's colours: each vertex by its temperature, the coldest blue and the hottest red; one temperature all blue. */
export function heatColours(r: HeatResult): number[] {
  const a = r.answer;
  return vertexColours(
    r.vertexPoint,
    a.temperature.map((t) => t - a.coldest),
    a.hottest - a.coldest,
  );
}

/** The overlay of the red dot at the hottest place. */
export const HOTTEST_OVERLAY = "testlab-heat-hottest";
/** The overlay of the violet dot at the coldest place. */
export const COLDEST_OVERLAY = "testlab-heat-coldest";

/** The surface point nearest `at` (where the kernel says the hottest or coldest is: a mesh point, maybe inside). */
export function surfaceAt(r: HeatResult, at: readonly number[]): [number, number, number] {
  const p = r.answer.points;
  let best = 0;
  let gap = Infinity;
  for (let i = 0; i < p.length; i += 3) {
    const d = Math.hypot(p[i] - at[0], p[i + 1] - at[1], p[i + 2] - at[2]);
    if (d < gap) [gap, best] = [d, i];
  }
  return [p[best], p[best + 1], p[best + 2]];
}

/** The two dots over the coloured part, each its own legend line in its colour: red at the hottest, violet at the coldest. */
export function heatOverlays(r: HeatResult, unit: TemperatureUnit): AnalysisOverlay[] {
  return [
    { id: HOTTEST_OVERLAY, label: "Red dot: hottest", detail: `The red dot is the hottest place: ${temperatureWords(r.answer.hottest, unit)}.`, marks: [], places: [{ severity: "error", point: surfaceAt(r, r.answer.hottestAt) }] },
    { id: COLDEST_OVERLAY, label: "Violet dot: coldest", detail: `The violet dot is the coldest place: ${temperatureWords(r.answer.coldest, unit)}.`, marks: [], places: [{ severity: "info", point: surfaceAt(r, r.answer.coldestAt) }] },
  ];
}

/** Where the red (hottest) or violet (coldest) dot is: the point the view's look-at button turns to (H4f). */
export const heatPlace = (r: HeatResult, which: "hottest" | "coldest"): [number, number, number] => surfaceAt(r, which === "hottest" ? r.answer.hottestAt : r.answer.coldestAt);

/** Watts in words, to three figures: "3.2 W", "0.000412 W", "1,250 W". */
export const wattWords = (w: number): string => `${figure(w)} W`;

/**
 * The heat a group moves, in words, from the answer's own number for it (W): a hold "puts 3.2 W in" or "takes 3.2 W
 * out"; a heater "puts 5 W in"; a cooling "takes 8.2 W away", or "warms the part by 1 W" when its fluid is the warmer.
 * A flow under a billionth of the heat moved overall (`scale`) is round-off: "moves no heat".
 */
export function groupFlowWords(kind: HeatGroupSetUp["kind"], watts: number, scale: number): string {
  if (!(Math.abs(watts) > 1e-9 * scale)) return "moves no heat";
  const w = wattWords(Math.abs(watts));
  if (kind === "held") return watts > 0 ? `puts ${w} in` : `takes ${w} out`;
  if (kind === "heated") return `puts ${w} in`;
  return watts > 0 ? `takes ${w} away` : `warms the part by ${w}`;
}

/** The watts of each group of the set-up, in its order (held, heated, cooled), from the answer. */
export function groupWatts(r: HeatResult): number[] {
  return [...r.answer.supplied, ...r.answer.heated, ...r.answer.convected];
}

/**
 * H4m: how many film layers one point spacing may span before a cooled face's layer is too thin for the mesh to follow:
 * 10. Where a strongly cooled face meets a face held (or cooled) at another temperature, the temperature turns from one
 * to the other across about k/h (the conductivity over the film coefficient): PLA in water at 10,000 W/(m²·K) does it in
 * 0.0182 mm. Quadratic elements far coarser than that overshoot there, by a share of the span that doesn't shrink as the
 * mesh gets finer until the spacing nears the layer. Measured on kernel 0.33.93, a 20 × 20 × 5 plate held at 100 °C below
 * with one 20 × 5 side cooled (20 °C), at 2.5, 1.24 and 0.62 mm (h·size/k, the layers per spacing, then the stray in K):
 * every run at 10.2 or fewer layers stayed within the temperatures set (6.8, 7.75, 10.2 twice, and 12.4 and 13.6 too);
 * every run at 13.7 or more strayed (13.7: 0.97, 17: 5.8, 20: 2.2, 25: 6.7, 34 to 1,374: 10 to 26); PLA at 10,000
 * strayed 14.0, 15.6 and 14.4 K at 137, 68 and 34 layers. A held end and a cooled end that never meet: no stray at any
 * size. So above 10 layers the warning names the layer and the spacing that clears it, never promising a finer mesh will.
 */
export const FILM_CELLS = 10;

/** A cooled group's film layer: which group (`test.cooled` order), its layer k/h (mm), the layers per spacing, and the spacing that clears it (mm). */
export interface FilmLayer {
  group: number;
  layer: number;
  cells: number;
  clearsAt: number;
}

/**
 * The cooled group whose film layer is thinnest (the strongest fluid: k is one for the part), measured against points
 * `size` mm apart; null when nothing is cooled. k/h is in metres, so ×1000 for mm.
 */
export function filmLayerOf(test: Pick<HeatTest, "conductivity" | "cooled">, size: number): FilmLayer | null {
  const cooled = test.cooled ?? [];
  if (cooled.length === 0) return null;
  let group = 0;
  for (let i = 1; i < cooled.length; i++) if (cooled[i].coefficient > cooled[group].coefficient) group = i;
  const layer = (1000 * test.conductivity) / cooled[group].coefficient;
  return { group, layer, cells: size / layer, clearsAt: FILM_CELLS * layer };
}

/** What `outsideWords` reads: the answer's stray and mesh spacing, the test's material and fluids, the mesh asked for. */
export interface StrayFacts {
  answer: Pick<HeatTestResult, "outside" | "size">;
  test: Pick<HeatTest, "conductivity" | "cooled">;
  setUp: Pick<HeatSetUp, "mesh">;
}

/**
 * The warning when the answer strays outside the temperatures the test allows (`outside` K above 0), or null. With no
 * heat made inside, no place can be hotter than the hottest hold or fluid unless heat is put in, nor colder than the
 * coldest unless heat is taken out; a mesh can step past that. Said, never hidden by clamping: the numbers near there
 * aren't to be trusted. H4m: a finer mesh is never promised to shrink it (it doesn't until the spacing nears the film
 * layer, FILM_CELLS); where a cooled face's layer is too thin for the mesh, the words name it, the heat moved through
 * those faces is not to be trusted either (Normal 4.17 W, Fine 2.51 W, 0.62 mm 1.81 W on the plate), and the spacing
 * that clears it with (size / clearsAt)³ the points; a run that isn't Fine is pointed at Check the mesh.
 */
export function outsideWords(r: StrayFacts, unit: TemperatureUnit = "C"): string | null {
  const out = r.answer.outside;
  if (!(out > 0)) return null;
  const head = `Check this one: somewhere the answer goes ${figure(changeOf(out, unit))} ${temperatureSign(unit)} past the temperatures you set, which the real part can't do.`;
  const check = (shows: string) => (r.setUp.mesh === "fine" ? "" : ` Check the mesh, under the result, runs Fine and shows ${shows}.`);
  const f = filmLayerOf(r.test, r.answer.size);
  if (f === null || !(f.cells >= FILM_CELLS)) {
    return `${head} The mesh is too coarse near where it strays, so don't trust the temperatures there; further away they are less affected.${check("whether it clears")}`;
  }
  const points = (r.answer.size / f.clearsAt) ** 3;
  return (
    `${head} ${groupName("cooled", f.group)} takes heat so strongly that where its faces meet a face held or cooled at another temperature, the temperature changes across a layer about ${figure(f.layer)} mm thin, far thinner than this mesh's points, about ${figure(r.answer.size)} mm apart, can follow.` +
    ` So don't trust the temperatures near there, nor the heat moved through those faces; further away the temperatures are less affected.` +
    ` A mesh clears it only once its points are about ${figure(f.clearsAt)} mm apart, about ${figure(points)} times the points of this run.${check("how much of it is left")}`
  );
}

/**
 * The warning when the hottest place is past what the material can take (its `limits`), or null: past where it melts,
 * or past where it starts to soften. The test treats the part as solid at any temperature (a straight line: twice the
 * heat, twice the rise), so its number goes on climbing where a real part would sag or melt; the number is still shown,
 * as worked out, never capped (not even at the test's own top temperature, 10,000 °C), and said for what it is. Only
 * the hottest is judged: with no heat made inside, no place is colder than the coldest temperature set, and the
 * materials give no cold limit. A temperature exactly at a limit is not past it.
 */
export function heatLimitWords(r: Pick<HeatTestResult, "hottest">, material: string, limits?: HeatLimits, unit: TemperatureUnit = "C"): string | null {
  if (limits === undefined || !(r.hottest > limits.softens)) return null;
  const hot = temperatureWords(r.hottest, unit);
  const soft = temperatureWords(limits.softens, unit);
  const melts = temperatureWords(limits.melts, unit);
  // Past it by less than the words show ("57 °C, is past 57 °C", bug-reports #40): "just past".
  const past = (limit: string) => (hot === limit ? "just past" : "past");
  if (r.hottest > limits.melts)
    return `Far too hot for ${material}: the hottest place, ${hot}, is ${past(melts)} where ${material} melts (${melts}), and it starts to soften at ${soft}. The test treats the part as solid at any temperature, so a real part would soften and melt long before it got this hot. Read this as much more heat than the part can take, not as a temperature it would reach.`;
  return `Hot for ${material}: the hottest place, ${hot}, is ${past(soft)} ${soft}, where ${material} starts to soften and lose strength. The test treats the part as solid at any temperature, so a real part may sag or bend out of shape where it is this hot.`;
}

/** A warning as the card shows it: a headline and one plain line, always in sight, and the reason behind "Why?". */
export interface WarningParts {
  head: string;
  line: string;
  why: string;
}

/** outsideWords for the card: which numbers not to trust in sight, how that comes about behind Why?; null when nothing strays. */
export function strayParts(r: StrayFacts, unit: TemperatureUnit = "C"): WarningParts | null {
  const out = r.answer.outside;
  if (!(out > 0)) return null;
  const goes = `Somewhere the answer goes ${figure(changeOf(out, unit))} ${temperatureSign(unit)} past the temperatures you set, which the real part can't do.`;
  const check = (shows: string) => (r.setUp.mesh === "fine" ? "" : ` Check the mesh, under the result, runs Fine and shows ${shows}.`);
  const f = filmLayerOf(r.test, r.answer.size);
  if (f === null || !(f.cells >= FILM_CELLS))
    return {
      head: "Part of this answer can't be right.",
      line: `${goes} Don't trust the temperatures near there; further away they are less affected.`,
      why: `The mesh is too coarse near where it strays.${check("whether it clears")}`,
    };
  const name = groupName("cooled", f.group);
  return {
    head: `Don't trust the numbers near ${name}.`,
    line: `${goes} The heat moved through ${name}'s faces isn't to be trusted either; further away the temperatures are less affected.`,
    why:
      `${name} takes heat so strongly that where its faces meet a face held or cooled at another temperature, the temperature changes across a layer about ${figure(f.layer)} mm thin, far thinner than this mesh's points, about ${figure(r.answer.size)} mm apart, can follow.` +
      ` A mesh clears it only once its points are about ${figure(f.clearsAt)} mm apart, about ${figure((r.answer.size / f.clearsAt) ** 3)} times the points of this run.${check("how much of it is left")}`,
  };
}

/** heatLimitWords for the card: how hot, the material's own limits and what a real part would do in sight; null within them. */
export function limitParts(r: Pick<HeatTestResult, "hottest">, material: string, limits?: HeatLimits, unit: TemperatureUnit = "C"): WarningParts | null {
  if (limits === undefined || !(r.hottest > limits.softens)) return null;
  const hot = temperatureWords(r.hottest, unit);
  const soft = temperatureWords(limits.softens, unit);
  const melts = temperatureWords(limits.melts, unit);
  const spot = (limit: string) => `${hot === limit ? "Just past " : ""}${hot} at the hottest spot`;
  if (r.hottest > limits.melts)
    return {
      head: `Far too hot for ${material}.`,
      line: `${spot(melts)}; ${material} starts to soften at ${soft} and melts at ${melts}, so a real part would soften and melt long before it got this hot.`,
      why: "The test treats the part as solid at any temperature, so its number keeps climbing. Read it as much more heat than the part can take, not as a temperature it would reach.",
    };
  return {
    head: `Too hot for ${material}.`,
    line: `${spot(soft)}; ${material} starts to soften and lose strength at ${soft}, so a real part may sag or bend out of shape there.`,
    why: "The test treats the part as solid at any temperature, so nothing in its numbers shows the part softening.",
  };
}

/** The card's lines, each a label and its words: the part, what it is made of, each group with the heat it moved. */
export function heatCardLines(r: HeatResult, unit: TemperatureUnit = "C"): { label: string; words: string }[] {
  const watts = groupWatts(r);
  const scale = Math.max(...watts.map(Math.abs), 0);
  return [
    { label: "Part", words: r.setUp.body },
    { label: "Made of", words: `${r.setUp.material} (lets heat through at ${figure(r.setUp.conductivity)} W/(m·K))` },
    ...r.setUp.groups.map((g, i) => ({ label: g.name, words: `${g.words(unit)}: ${groupFlowWords(g.kind, watts[i], scale)}` })),
    ...(r.fromCheck ? [{ label: "Mesh", words: FROM_CHECK }] : []),
  ];
}

/** What a heat answer is and isn't, said with every result. */
export const HEAT_ESTIMATE =
  "An estimate, not a promise: it is the part once it has warmed up fully and stopped changing, the material lets heat through equally at every temperature, faces not held, heated or cooled lose no heat at all, and heat lost by glowing (radiation) is left out.";

/** The card as plain text in `unit`, for Copy summary (H5c2: the Settings unit; a test file's own summary stays in °C, as its numbers). */
export function heatSummaryText(r: HeatResult, unit: TemperatureUnit = "C", stale = false): string {
  const warn = outsideWords(r, unit);
  const limit = heatLimitWords(r.answer, r.setUp.material, r.setUp.limits, unit);
  return [
    `TestLab heat result: hottest ${temperatureWords(r.answer.hottest, unit)}, coldest ${temperatureWords(r.answer.coldest, unit)}`,
    ...(stale ? [STALE_SUMMARY] : []),
    ...(limit === null ? [] : [limit]),
    ...heatCardLines(r, unit).map((l) => `${l.label}: ${l.words}`),
    ...(warn === null ? [] : [warn]),
    "An estimate, not a promise.",
  ].join("\n");
}

/** How the answer was worked out, in one sentence (the panel's details). */
export function heatMethodWords(r: HeatResult): string {
  const a = r.answer;
  const off = Math.abs(sum(a.supplied) + sum(a.heated) - sum(a.convected)) / heatScale(a, r.test);
  const which = r.setUp.mesh === "fine" ? "A fine mesh" : r.setUp.mesh === "coarse" ? "A coarse mesh" : "A mesh";
  return `${which} of ${a.elements.toLocaleString("en")} tetrahedra (ten points each) with ${a.nodes.toLocaleString("en")} points, about ${figure(a.size)} mm apart, solved ${a.method === "direct" ? "directly" : "step by step"}; the heat put in and taken out balance to within ${off < 1e-9 ? "a billionth" : `${figure(off * 100)}%`}.`;
}

/**
 * The results section of the panel for a heat Run (`stale`: the design changed since the Run). `show` (H4f) gives the
 * Hottest and Coldest boxes each a Show button that turns the view to its dot (page.ts: the view's lookAtPlace); none
 * while the result is out of date, when the view shows the part as it is now and not the dots.
 */
export function heatResultSection(doc: Document, r: HeatResult, stale: boolean, unit: TemperatureUnit, show?: (which: "hottest" | "coldest") => void): HTMLElement {
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] => {
    const e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const box = el("section", "testlab-results testlab-heat testlab-heat-results");
  box.setAttribute("aria-label", "Result");
  box.dataset.stale = String(stale);
  const title = r.fromCheck ? "Fine result" : "Result";
  if (r.fromCheck) box.dataset.shown = "fine";
  box.append(el("h3", undefined, stale ? `${title} (out of date)` : title));
  const card = el("div", "testlab-results-card testlab-heat-card");
  const head = el("div", "testlab-heat-extremes");
  const extreme = (label: string, t: number, which: "hottest" | "coldest") => {
    const p = el("p", "testlab-heat-extreme");
    p.dataset.which = which;
    p.append(el("span", "testlab-heat-extreme-label", label), el("strong", "testlab-heat-extreme-value", temperatureWords(t, unit)));
    if (show && !stale) {
      const b = el("button", "testlab-heat-look testlab-heat-show", "Show");
      b.type = "button";
      b.dataset.testlab = `show-${which}`;
      b.setAttribute("aria-label", `Show the ${which} place on the part`);
      b.title = `Turn the view to the ${which === "hottest" ? "red" : "violet"} dot`;
      b.addEventListener("click", () => show(which));
      p.append(b);
    }
    return p;
  };
  head.append(extreme("Hottest", r.answer.hottest, "hottest"), extreme("Coldest", r.answer.coldest, "coldest"));
  card.append(head);
  const warning = (cls: string, parts: WarningParts): HTMLElement => {
    const w = el("div", cls);
    w.setAttribute("role", "alert");
    const why = foldFor(doc, r, "Why?", `testlab-heat-why ${cls}-why`);
    why.append(el("p", undefined, parts.why));
    w.append(el("strong", undefined, parts.head), el("p", undefined, parts.line), why);
    card.append(w);
    return w;
  };
  const limit = limitParts(r.answer, r.setUp.material, r.setUp.limits, unit);
  if (limit !== null) {
    const w = warning("testlab-heat-limit", limit);
    w.dataset.past = r.setUp.limits !== undefined && r.answer.hottest > r.setUp.limits.melts ? "melts" : "softens";
  }
  const stray = strayParts(r, unit);
  if (stray !== null) warning("testlab-heat-outside", stray);
  const setUp = el("dl", "testlab-results-setup");
  for (const line of heatCardLines(r, unit)) setUp.append(el("dt", undefined, line.label), el("dd", undefined, line.words));
  card.append(setUp);
  const foot = el("div", "testlab-results-foot");
  const copied = el("span", "testlab-results-copied");
  copied.setAttribute("role", "status");
  const copy = el("button", undefined, "Copy summary");
  copy.type = "button";
  copy.dataset.testlab = "copy-summary";
  copy.addEventListener("click", () => {
    const failed = () => void (copied.textContent = "Couldn't copy: select the card's words and copy them instead.");
    const clip = doc.defaultView?.navigator.clipboard;
    if (!clip) return failed();
    clip.writeText(heatSummaryText(r, unit, stale)).then(() => void (copied.textContent = "Copied."), failed);
  });
  foot.append(el("span", "testlab-results-estimate", "An estimate, not a promise."), copy);
  // Export test file (H4e), as the stress card's: the whole heat run in one file, to be run again and checked.
  const record = r.record;
  if (record !== null) {
    const save = el("button", undefined, "Export test file");
    save.type = "button";
    save.dataset.testlab = "export-file";
    save.title = "Save this run as one file: the part, what holds, heats and cools it, the material and the full result, so it can be run again and checked.";
    save.addEventListener("click", () => {
      try {
        downloadTestFile(doc, heatTestFileOf(record, r.answer, heatSummaryText(r, "C"), new Date()), r.setUp.body);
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
  const legend = el("div", "testlab-results-legend");
  const bar = el("span", "testlab-results-bar");
  bar.style.background = `linear-gradient(to right, ${[0, 0.25, 0.5, 0.75, 1].map((t) => `rgb(${scaleColour(t).map((c) => Math.round(c * 255)).join(", ")})`).join(", ")})`;
  legend.append(el("span", undefined, temperatureWords(r.answer.coldest, unit)), bar, el("span", undefined, temperatureWords(r.answer.hottest, unit)));
  box.append(legend);
  const how = foldFor(doc, r, "How it was worked out", "testlab-results-how");
  const facts = el("dl", "testlab-results-facts");
  facts.append(el("dt", undefined, "Biggest heat flow"), el("dd", undefined, `${figure(r.answer.maxFlux)} W/m² through the material, where it is most crowded`));
  how.append(facts, el("p", "testlab-results-words", HEAT_ESTIMATE), el("p", undefined, heatMethodWords(r)));
  box.append(how);
  return box;
}
