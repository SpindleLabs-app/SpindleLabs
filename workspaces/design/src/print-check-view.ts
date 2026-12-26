// The print check on the model (H1, Ben 2026-11-05): Inspect ▾ Print check
// turns it on and off (kept in this browser, off at first, so the view is
// plain until wanted). While on, every change to the bodies shown is checked
// (print-check.ts) and painted through the shared overlays, one legend line
// per finding with its number: red where supports are needed, amber where a
// wall is too thin, violet where a bridge may sag, and a red ring round the
// weakest neck. The printer is the P1S with a 0.4 mm nozzle; the layer
// height is the Slice for printing preset picked last (0.2 mm without one).
// Nothing is saved in the design: it is a view of it.

import { areaIn, fromMm, type AnalysisOverlay, type OverlayPlace, type Unit } from "@fission/core";
import { leastWall, printCheck, P1S_RULES, PRESET_PICKED_KEY, presetSettingsOf, readPresets, type CheckMesh, type PrintCheck, type PrintRules } from "@fission/print";

/** Where the on/off choice is kept (this browser only). */
export const PRINT_CHECK_KEY = "spindlelabs.design.print-check";

/** The overlays' ids: one per finding, so each has its own legend line. */
export const PRINT_CHECK_IDS = {
  supports: "design.print-check.supports",
  thin: "design.print-check.thin",
  sag: "design.print-check.sag",
  weakest: "design.print-check.weakest",
  /** The line shown when nothing needs fixing, or the part is too big to check live. */
  clear: "design.print-check",
} as const;

export const ALL_PRINT_CHECK_IDS: readonly string[] = Object.values(PRINT_CHECK_IDS);

/** Whether the print check was left on in this browser; off when storage is blocked or holds anything else. */
export function printCheckShownIn(storage: Pick<Storage, "getItem"> | null): boolean {
  try {
    return storage?.getItem(PRINT_CHECK_KEY) === "on";
  } catch {
    return false;
  }
}

/** Keeps the choice for the next visit; a blocked storage keeps nothing and says nothing. */
export function keepPrintCheckShown(storage: Pick<Storage, "setItem" | "removeItem"> | null, on: boolean) {
  try {
    if (on) storage?.setItem(PRINT_CHECK_KEY, "on");
    else storage?.removeItem(PRINT_CHECK_KEY);
  } catch {
    // storage blocked: the choice lasts until the page closes
  }
}

/** The rules to check against: the P1S's, with the layer height of the Slice for printing preset picked last. */
export function printRulesIn(storage: Pick<Storage, "getItem"> | null): PrintRules {
  let picked: string | null = null;
  try {
    picked = storage?.getItem(PRESET_PICKED_KEY) ?? null;
  } catch {
    return P1S_RULES;
  }
  if (picked === null) return P1S_RULES;
  const preset = readPresets(storage, presetSettingsOf).presets.find((p) => p.id === picked);
  const h = preset?.settings.layerHeight;
  return typeof h === "number" && h > 0 && h < 1 ? { ...P1S_RULES, layerHeight: h } : P1S_RULES;
}

/**
 * The words' lengths and areas in the unit chosen in Settings (issue #519): millimetres to `places` decimals, inches to
 * 3 significant figures (a 0.3 mm wall is 0.0118 in, a 14.2 mm bridge 0.559 in); the nozzle keeps its trade name, 0.4 mm.
 */
const lengthWords = (unit: Unit) => (x: number, places = 1) => (unit === "in" ? `${Number(fromMm(x, unit).toPrecision(3))} in` : `${Number(x.toFixed(places))} mm`);
const areaWords = (unit: Unit) => (x: number) => (unit === "in" ? `${Number(areaIn(x, unit).toPrecision(3)).toLocaleString("en-GB", { maximumFractionDigits: 12 })} in²` : `${Math.round(x).toLocaleString("en-GB")} mm²`);
/** A sampled area (within about 2 %): two significant figures from 100 mm² up, said to be about. */
const aboutWords = (unit: Unit) => (x: number) => (x < 100 ? areaWords(unit)(x) : `about ${Number(areaIn(x, unit).toPrecision(2)).toLocaleString("en-GB", { maximumFractionDigits: 12 })} ${unit}²`);

/**
 * The overlays for a check's findings (only those found), each with its number in its legend line and what to do
 * about it in its detail; one good line when nothing was found, and one saying so when the part was too big to check.
 */
export function printCheckOverlays(found: PrintCheck, rules: PrintRules, unit: Unit = "mm"): AnalysisOverlay[] {
  const mm = lengthWords(unit);
  const mm2 = areaWords(unit);
  const aboutMm2 = aboutWords(unit);
  if (found.skipped) return [{ id: PRINT_CHECK_IDS.clear, label: "Print check: too detailed to check live", detail: "The bodies have more triangles than the check reads while you model. Slice for printing still checks them.", marks: [] }];
  const out: AnalysisOverlay[] = [];
  if (found.supports.length > 0)
    out.push({
      id: PRINT_CHECK_IDS.supports,
      label: `Needs supports: ${aboutMm2(found.supportsArea)}`,
      detail: `Faces leaning out more than ${rules.overhangAngle}° from upright with nothing under them would droop or fail. Turn Supports on in Slice for printing, or give them a ${rules.overhangAngle}° chamfer, or turn the part over.`,
      marks: [{ target: { triangles: found.supports }, severity: "error" }],
    });
  if (found.thin.length > 0)
    out.push({
      id: PRINT_CHECK_IDS.thin,
      label: `Too thin to print: ${mm(found.thinnest ?? 0, 2)} thinnest`,
      detail: `Walls under about ${mm(leastWall(rules), 2)} (a wall is two lines from the 0.4 mm nozzle, side by side) and skins under one ${mm(rules.layerHeight, 2)} layer are left out by the slicer. Make them thicker.`,
      marks: [{ target: { triangles: found.thin }, severity: "warning" }],
    });
  if (found.sag.length > 0)
    out.push({
      id: PRINT_CHECK_IDS.sag,
      label: `Bridge may sag: ${mm(found.longestBridge)} across`,
      detail: `Undersides held at both ends but more than ${mm(rules.bridgeLimit, 0)} across droop a little in the middle. Supports, or a shorter span, print them flat.`,
      marks: [{ target: { triangles: found.sag }, severity: "info" }],
    });
  if (found.weakest) {
    const w = found.weakest;
    const places: OverlayPlace[] = w.outline.map(([from, to]) => ({ severity: "error", from, to }));
    out.push({
      id: PRINT_CHECK_IDS.weakest,
      label: `Weakest spot (estimate): ${mm2(w.area)} at ${mm(w.z)} up`,
      detail: `The narrowest neck between bigger parts (${mm2(w.area)}, with ${mm2(w.above)} above it). Layers hold together less well than the plastic along them, so a push on the part above splits it here first. An estimate from the shape alone, not a strength test.`,
      marks: [],
      places,
    });
  }
  if (out.length === 0)
    out.push({
      id: PRINT_CHECK_IDS.clear,
      label: `Ready to print on a P1S at ${mm(rules.layerHeight, 2)}`,
      good: true,
      detail: `The print check found nothing to fix: no overhangs past ${rules.overhangAngle}°, no walls under ${mm(leastWall(rules), 2)}, no bridges over ${mm(rules.bridgeLimit, 0)} and no narrow necks.`,
      marks: [{ target: { triangles: [] }, severity: "info" }],
    });
  return out;
}

/** The check of the bodies shown (their display meshes in the joined order) and its overlays. */
export function checkShown(meshes: readonly CheckMesh[], rules: PrintRules, unit: Unit = "mm"): { found: PrintCheck; overlays: AnalysisOverlay[] } {
  const found = printCheck(meshes, rules);
  return { found, overlays: printCheckOverlays(found, rules, unit) };
}

/** What the check found, in a line read by the browser test: "supports 2 thin 0 sag 0 weakest 0". */
export function printCheckSummary(found: PrintCheck): string {
  return `supports ${found.supports.length} thin ${found.thin.length} sag ${found.sag.length} weakest ${found.weakest ? 1 : 0}${found.skipped ? " skipped" : ""}`;
}
