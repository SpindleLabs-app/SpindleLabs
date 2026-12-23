// The probe (step H5a): after a Run, a tap on the part reads the answer at that very spot: the stress (von Mises,
// MPa), the bend (mm) while the view is coloured by bend, or the temperature (°C) of a heat Run.
//
// Where: the tap's point on the part as drawn (the view draws a stress answer bent, run.ts bentMesh) is taken to the
// nearest point of the answer's surface as drawn (sharp-spots.ts nearestOnSurface over the bent points), and the
// reading is the answer's values at that triangle's three points weighted as that point sits in it: the colour map's
// own reading. The same weights on the unbent points give the spot on the part as it is, which the sharp-spot check
// measures from. Bend is the length of the weighted bend (the bend itself is what the answer interpolates, not its
// length); stress and temperature are their weighted values.
//
// Honesty: at the edge of a held face and along a sharp inside corner the stress this kind of model works out has no
// top (H4h, H4i): the number read there climbs with every finer mesh. A stress reading within one element of the mesh
// that made it (the answer's own size) of such a spot says so in words. Bend and temperature stay finite there, so
// they carry no such words. Only a report (Ben's patent rule, 5 Dec 2026): never a change of shape or of the hold;
// every word checked against test/shape-words.ts.

import type { HeatTestResult, StressTestResult, TemperatureUnit } from "@fission/core";
import { figure } from "./run.ts";
import { temperatureWords } from "./temperatures.ts";
import { nearestOnSurface, sharpSpotsOf, toSegment, toTriangle, weighted, type Nearest, type SharpSpots } from "./sharp-spots.ts";

type Vec = [number, number, number];

/** How many probes are kept: a fourth tap lets the oldest go. */
export const MOST_PROBES = 3;

/** What a probe reads: the stress, the bend or the temperature. */
export type ProbeReads = "stress" | "bend" | "heat";

/** One tapped spot of an answer. */
export interface Probe {
  /** Its number, counted from 1 since the page started, so a label keeps its number while others come and go. */
  id: number;
  /** The nearest point of the answer's surface: its triangle, points and weights. */
  nearest: Nearest;
  /** Where it is on the part as drawn (the label's point). */
  at: Vec;
  /** The same spot on the part as it is (unbent). */
  point: Vec;
}

/** The answer's surface a probe reads: its points, triangles and, for a stress answer, the bend each point moves by. */
type Surface = { points: readonly number[]; triangles: readonly number[]; displacement?: readonly number[] };

/**
 * A probe at the surface point nearest `tapped` on the part as drawn (each point moved by `scale` times its bend; a
 * heat answer has none). Null on an answer with no triangle, or a tap that is not three real numbers.
 */
export function probeOn(surface: Surface, scale: number, tapped: readonly number[], id: number): Probe | null {
  const u = surface.displacement ?? null;
  const n = nearestOnSurface(surface.points, surface.triangles, tapped, u, scale);
  if (n === null) return null;
  const sum = (moved: number): Vec =>
    [0, 1, 2].map((k) => n.corners.reduce((s, c, j) => s + n.weights[j] * (surface.points[3 * c + k] + (u === null ? 0 : moved * u[3 * c + k])), 0)) as Vec;
  return { id, nearest: n, at: sum(scale), point: sum(0) };
}

/** A probe's stress, MPa: the points' von Mises stresses weighted across its triangle. */
export const stressReading = (answer: Pick<StressTestResult, "vonMises">, p: Probe): number => weighted(p.nearest, answer.vonMises);

/** A probe's bend, mm: the length of the points' bends weighted across its triangle. */
export function bendReading(answer: Pick<StressTestResult, "displacement">, p: Probe): number {
  const u = answer.displacement;
  const along = (k: number) => p.nearest.corners.reduce((s, c, j) => s + p.nearest.weights[j] * u[3 * c + k], 0);
  return Math.hypot(along(0), along(1), along(2));
}

/** A probe's temperature, °C: the points' temperatures weighted across its triangle. */
export const heatReading = (answer: Pick<HeatTestResult, "temperature">, p: Probe): number => weighted(p.nearest, answer.temperature);

/** A reading in words, as the card's: "41.2 MPa", "0.31 mm", "63.4 °C" (a temperature in `unit`, H5c2: "146.1 °F"). */
export function readingWords(reads: ProbeReads, value: number, unit: TemperatureUnit = "C"): string {
  if (reads === "heat") return temperatureWords(value, unit);
  return `${figure(value)} ${reads === "stress" ? "MPa" : "mm"}`;
}

/**
 * Whether a point is within `distance` (mm) of a sharp spot: a held point, a held triangle or a sharp inside-corner
 * side (sharp-spots.ts sharpSpotsOf). Exactly at the distance counts as near, as awayPeakOf has it. False for a
 * distance that is not a positive number.
 */
export function nearSharpSpot(spots: SharpSpots, point: readonly number[], distance: number): boolean {
  if (!(distance > 0) || !Number.isFinite(distance)) return false;
  const near = (d: number) => d <= distance;
  return (
    spots.held.some((h) => near(Math.hypot(point[0] - h[0], point[1] - h[1], point[2] - h[2]))) ||
    spots.heldTriangles.some((t) => near(toTriangle(point, t[0], t[1], t[2]))) ||
    spots.corners.some((c) => near(toSegment(point, c[0], c[1])))
  );
}

/** Each answer's sharp spots, found once (an answer is never changed once shown). */
const spotsOf = new WeakMap<object, SharpSpots>();

/** Whether a stress probe is within one element of the mesh that made the answer (its size) of a sharp spot. */
export function probeNearSharp(answer: Parameters<typeof sharpSpotsOf>[0] & Pick<StressTestResult, "size">, p: Probe): boolean {
  let spots = spotsOf.get(answer);
  if (spots === undefined) {
    spots = sharpSpotsOf(answer);
    spotsOf.set(answer, spots);
  }
  return nearSharpSpot(spots, p.point, answer.size);
}

/** The label's short words beside a stress reading near a sharp spot. */
export const NEAR_SHARP = "near a sharp spot";

/** The whole sentence, in the list of readings and the label's title. */
export const NEAR_SHARP_WHY =
  "Near a sharp spot (the edge of a held face or a sharp inside corner): this number grows as the mesh gets finer, so it is not the part's real stress there.";

/** What tapping the result does, said under the card. */
export const PROBE_HINT = "Tap the part to read the number at that spot (up to 3).";

/**
 * The same for a heat answer. Between the mesh's points a reading is a straight line from one to the next, and beside a
 * hold in a strong fluid the real curve hangs well below it (bug-reports #40: 22 °C too hot 1 mm from a hold in water,
 * 0.7 °C in still air, never more than 0.3 °C too cool).
 */
export const HEAT_PROBE_HINT = `${PROBE_HINT} Close to a held face in oil or water it can read many degrees too hot: a Fine mesh reads closer.`;

/**
 * The same for a stress. The reading is a straight line between the stresses at the mesh's points, and across a bent or
 * twisted side the real stress is no straight line (bug-reports #67, T1-4, by hand: half way up a bent bar 5.1 MPa read
 * where 0.78 is right on Normal, 2.5 on Fine; on a twisted one 10.6 for at least 13.0, 12.1 on Fine). The card's own
 * numbers are the points' and don't lean on it.
 */
export const STRESS_PROBE_HINT = `${PROBE_HINT} Half way up a bent side it can read several times too high, and on a twisted part up to about a quarter too low: a Fine mesh reads closer.`;

/** One probe as the page shows it: its number, its reading in words, and whether it is near a sharp spot. */
export interface ProbeShown {
  id: number;
  words: string;
  near: boolean;
}

/** A probe's reading as the page shows it, for what the view is coloured by (`reads`). */
export function probeShown(reads: ProbeReads, answer: StressTestResult | HeatTestResult, p: Probe, unit: TemperatureUnit): ProbeShown {
  if (reads === "heat") return { id: p.id, words: readingWords("heat", heatReading(answer as HeatTestResult, p), unit), near: false };
  const r = answer as StressTestResult;
  if (reads === "bend") return { id: p.id, words: readingWords("bend", bendReading(r, p)), near: false };
  return { id: p.id, words: readingWords("stress", stressReading(r, p)), near: probeNearSharp(r, p) };
}

/**
 * A probe's label over the view (pinned by the viewport at its spot): its number, its reading, the short sharp-spot
 * words when near one, and ✕ to clear it. Styles: src/styles/testlab-probe.css.
 */
export function probeLabel(doc: Document, shown: ProbeShown, clear: () => void): HTMLElement {
  const label = doc.createElement("div");
  label.className = "testlab-probe";
  label.dataset.probe = String(shown.id); // read by the e2e test
  label.title = shown.near ? NEAR_SHARP_WHY : `Reading ${shown.id}: ${shown.words}`;
  const number = doc.createElement("span");
  number.className = "testlab-probe-number";
  number.textContent = String(shown.id);
  const value = doc.createElement("span");
  value.className = "testlab-probe-value";
  value.textContent = shown.words;
  label.append(number, value);
  if (shown.near) {
    label.classList.add("testlab-probe-near");
    const note = doc.createElement("span");
    note.className = "testlab-probe-note";
    note.textContent = NEAR_SHARP;
    label.append(note);
  }
  const x = doc.createElement("button");
  x.type = "button";
  x.className = "testlab-probe-clear";
  x.textContent = "✕";
  x.setAttribute("aria-label", `Clear reading ${shown.id}`);
  x.addEventListener("click", (e) => {
    e.stopPropagation();
    clear();
  });
  label.append(x);
  return label;
}

/** The readings under a result: the hint (`says`: HEAT_PROBE_HINT for a heat answer, STRESS_PROBE_HINT for a stress), each probe in a list with its whole sentence near a sharp spot and ✕, and Clear all. */
export function probeSection(doc: Document, list: readonly ProbeShown[], clear: (id: number) => void, clearAll: () => void, says = PROBE_HINT): HTMLElement {
  const section = doc.createElement("section");
  section.className = "testlab-probe-list";
  const h = doc.createElement("h3");
  h.textContent = "Readings";
  const hint = doc.createElement("p");
  hint.className = "testlab-probe-hint";
  hint.textContent = says;
  section.append(h, hint);
  if (list.length === 0) return section;
  const ol = doc.createElement("ol");
  for (const p of list) {
    const li = doc.createElement("li");
    li.dataset.probe = String(p.id);
    const words = doc.createElement("span");
    words.textContent = `${p.id}: ${p.words}${p.near ? `. ${NEAR_SHARP_WHY}` : ""}`;
    const x = doc.createElement("button");
    x.type = "button";
    x.className = "testlab-probe-clear";
    x.textContent = "✕";
    x.setAttribute("aria-label", `Clear reading ${p.id}`);
    x.addEventListener("click", () => clear(p.id));
    li.append(words, x);
    ol.append(li);
  }
  const all = doc.createElement("button");
  all.type = "button";
  all.className = "testlab-probe-clear-all";
  all.dataset.testlab = "clear-probes";
  all.textContent = "Clear all";
  all.addEventListener("click", clearAll);
  section.append(ol, all);
  return section;
}

/** Adds a probe to a list, letting the oldest go past MOST_PROBES. */
export const withProbe = (list: readonly Probe[], p: Probe): Probe[] => [...list, p].slice(-MOST_PROBES);
