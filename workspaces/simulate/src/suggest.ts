// TestLab's suggestions (T5c6): after a Run, ways to make the part hold more, read
// from that Run's own answer. Every number shown is worked out from the answer,
// never guessed, and says what it rests on:
// - The answer is linear, so every stress grows in step with the loads: the loads
//   that give a safety factor of TARGET are the loads times SF / TARGET, exactly.
// - With only clamps and forces or pressures, the stress in a part of one material
//   does not depend on its stiffness at all, only (a little) on its Poisson's ratio,
//   so another material's safety factor is about SF times its strength over this
//   one's ("about", and Run again to be sure). That ratio was up to a fifth out in the
//   hunt of 22 Dec 2026 (bug-reports #40: steel at 0.970 was told 6061 gives 1.08, and
//   gave 0.936), so only a material past MATERIAL_MARGIN is named: never a weaker one.
// - A printed part is tested with its weaker strength, across the layers; along the
//   layers it is stronger, so the safety factor is at most SF times along / across,
//   reached only if all the stress ran along the layers (TestLab can't yet tell).
// Ben's patent rule (5 Dec 2026): nothing here suggests a change of shape, or a change of
// the hold, because of where the biggest stress sits (no thicker, no rounded corner or
// fillet, no moved hold). Showing a stress peak together with a fix for it is what a
// granted patent claims, so those three suggestions were taken out until a lawyer has
// read it. What is left reads only the safety factor, never where the peak is: another
// material, the print's layers, a smaller load. Every word is checked against the shape
// words in test/suggest.test.ts. insideCornerNear and heldNear stay: the mesh check
// (mesh-check.ts) reports with them, without suggesting anything.

import { weakerWay, type Mechanical, type StressTestResult } from "@fission/core";
import { mpaWords, testMaterials } from "./materials.ts";
import { foldFor } from "./fold.ts";
import { figure, safetyBand } from "./run.ts";
import type { Result } from "./results.ts";

/** The safety factor the suggestions aim for: the start of the safe band (run.ts `safetyBand`). */
export const TARGET = 2;

/**
 * How far two faces must turn from each other at an edge for it to count as a sharp
 * corner: 10° (in radians). A rounded corner helps where the surface turns hard; two
 * faces meeting almost flat concentrate little stress, and a fillet there would help
 * little.
 */
export const SHARP_TURN = (10 * Math.PI) / 180;

/** How far a suggestion gets by itself: to TARGET, to 1 or more but short of that, or still under 1. */
export type Reach = "target" | "short" | "breaks";

/** One suggestion: what to do, the one line saying what it gives, whether that is enough, and the sums behind it (each
 * kind left works a safety factor out; the hold and shape suggestions, which had none, were removed with the patent rule). */
export interface Suggestion {
  id: "material" | "layers" | "load";
  title: string;
  line: string;
  words: string;
  /** The safety factor it gives, in words. */
  gain: string;
  reach: Reach;
  /** Said beside it when it isn't enough by itself for a part that would break; null when nothing needs saying. */
  mark: string | null;
}

type Vec = [number, number, number];
const sub = (a: readonly number[], b: readonly number[]): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: readonly number[], b: readonly number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: readonly number[], b: readonly number[]): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const length = (a: readonly number[]) => Math.hypot(a[0], a[1], a[2]);

/** The distance from `p` to the segment from `a` to `b`. */
function toSegment(p: readonly number[], a: readonly number[], b: readonly number[]): number {
  const ab = sub(b, a);
  const l2 = dot(ab, ab);
  const t = l2 > 0 ? Math.min(1, Math.max(0, dot(sub(p, a), ab) / l2)) : 0;
  return length(sub(p, [a[0] + t * ab[0], a[1] + t * ab[1], a[2] + t * ab[2]]));
}

/**
 * Whether the answer's surface has a sharp inside corner within `radius` of `at`: an
 * edge where two different faces of the body meet, the surface turning inwards (the
 * second face rises above the first's outward side, the kernel winding triangles
 * outwards) by more than SHARP_TURN.
 */
export function insideCornerNear(r: Pick<StressTestResult, "points" | "triangles" | "triangleFaces">, at: readonly number[], radius: number): boolean {
  const p = (i: number) => [r.points[3 * i], r.points[3 * i + 1], r.points[3 * i + 2]];
  const sides = new Map<string, number[]>();
  for (let t = 0; t < r.triangleFaces.length; t++)
    for (let k = 0; k < 3; k++) {
      const a = r.triangles[3 * t + k];
      const b = r.triangles[3 * t + ((k + 1) % 3)];
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      const list = sides.get(key);
      if (list) list.push(t);
      else sides.set(key, [t]);
    }
  const corners = (t: number) => [r.triangles[3 * t], r.triangles[3 * t + 1], r.triangles[3 * t + 2]];
  const normal = (t: number) => {
    const [a, b, c] = corners(t).map(p);
    return cross(sub(b, a), sub(c, a));
  };
  for (const [key, ts] of sides) {
    if (ts.length !== 2 || r.triangleFaces[ts[0]] === r.triangleFaces[ts[1]]) continue;
    const [a, b] = key.split(",").map(Number);
    if (toSegment(at, p(a), p(b)) > radius) continue;
    const n1 = normal(ts[0]);
    const n2 = normal(ts[1]);
    const far = corners(ts[1]).find((i) => i !== a && i !== b);
    if (far === undefined || !(length(n1) > 0) || !(length(n2) > 0)) continue;
    const turn = Math.atan2(length(cross(n1, n2)), dot(n1, n2));
    if (turn > SHARP_TURN && dot(n1, sub(p(far), p(a))) > 0) return true;
  }
  return false;
}

/** Whether a point of the answer within `radius` of `at` is held still (its displacement exactly zero: a clamped point). */
export function heldNear(r: Pick<StressTestResult, "points" | "displacement">, at: readonly number[], radius: number): boolean {
  for (let i = 0; i + 2 < r.points.length; i += 3) {
    if (r.displacement[i] !== 0 || r.displacement[i + 1] !== 0 || r.displacement[i + 2] !== 0) continue;
    if (length(sub([r.points[i], r.points[i + 1], r.points[i + 2]], at)) <= radius) return true;
  }
  return false;
}

/** How many times this result's safety factor another material must give, by its strength, to be suggested: a fifth out, it still gives as much. */
export const MATERIAL_MARGIN = 1.25;

/**
 * A load rounded down to three significant figures with thousands commas ("1,780", "892", "0.091"): rounded up, the load
 * said to hold with a factor of 2 gave 1.99 (bug-reports #40). A number that is three figures but for round-off keeps them.
 */
export function atMost(x: number): string {
  const exact = Number(x.toPrecision(12));
  if (!(exact > 0) || !Number.isFinite(exact)) return "0";
  const step = 10 ** (Math.floor(Math.log10(exact)) - 2);
  const down = Number((Math.floor(Number((exact / step).toPrecision(12))) * step).toPrecision(3));
  return down.toLocaleString("en", { maximumSignificantDigits: 3 });
}

const verbOf = (m: Mechanical) => (m.strengthKind === "yield" ? "bend for good" : "break");

/** How far a factor gets; one that is only ever at most `then` never counts as reaching the target. */
const reachOf = (then: number, atBest: boolean): Reach => (then < 1 ? "breaks" : then >= TARGET && !atBest ? "target" : "short");
const REACHES: readonly Reach[] = ["target", "short", "breaks"];

/**
 * The most stronger materials suggested, the strongest first, all made the same way as the part's own (printed or
 * not: a printed part's choices are other filaments, a machined one's other stock). With 23 materials in the
 * library (10 Dec 2026) a list of every stronger one ran to a dozen; three keeps it readable, and Material lists all.
 */
export const MOST_MATERIALS = 3;

/**
 * The suggestions for a result, those that get furthest first (stronger materials, a smaller load, then the print's
 * layers where they get as far). None when nothing is stressed, or when none of them helps.
 */
export function suggestionsOf(r: Result): Suggestion[] {
  const sf = r.answer.safetyFactor;
  if (sf === null) return [];
  const m = r.material.mechanical;
  const strength = weakerWay(m).strength;
  const out: Suggestion[] = [];
  const fails = safetyBand(sf) === "fails";
  const mark = (reach: Reach, short: string) => (!fails || reach === "target" ? null : reach === "short" ? short : `Not enough on its own: it would still ${verbOf(m)}.`);
  const better = testMaterials()
    .filter((x) => x.name !== r.material.name && x.mechanical!.printed === m.printed)
    .map((x) => ({ name: x.name, mechanical: x.mechanical!, then: (sf * weakerWay(x.mechanical!).strength) / strength }))
    .filter((x) => x.then >= MATERIAL_MARGIN * sf)
    .sort((a, b) => b.then - a.then)
    .slice(0, MOST_MATERIALS);
  if (better.length > 0) {
    const reach = reachOf(better[0].then, false);
    out.push({
      id: "material",
      title: "Use a stronger material",
      line: `${better[0].name}: safety factor about ${figure(better[0].then)}.`,
      words: `${better.map((x) => `${x.name}: about ${figure(x.then)}`).join("; ")}. The stress in this test depends little on the material, so each is this result's safety factor times that material's strength over ${r.material.name}'s (${mpaWords(strength)}). It can be out by a fifth: choose it in Material and Run again to be sure.`,
      gain: `about ${figure(better[0].then)}`,
      reach,
      mark: mark(reach, "It may hold, with little to spare: Run again to be sure."),
    });
  }
  if (m.printed && m.strength.alongLayers > m.strength.acrossLayers) {
    const then = (sf * m.strength.alongLayers) / m.strength.acrossLayers;
    const reach = reachOf(then, true);
    out.push({
      id: "layers",
      title: "Print it so the layers run along the stress",
      line: `Safety factor up to ${figure(then)}.`,
      words: `TestLab uses ${r.material.name}'s weaker strength, across the layers (${mpaWords(m.strength.acrossLayers)}). Along the layers it is ${mpaWords(m.strength.alongLayers)}, so laying the part so the stress runs along its layers could raise the safety factor to at most ${figure(then)}. TestLab can't yet tell which way the stress runs; that comes with the print direction from SliceLab.`,
      gain: `up to ${figure(then)}`,
      reach,
      mark: mark(reach, "At best it would hold, with little to spare."),
    });
  }
  if (safetyBand(sf) !== "safe") {
    const share = sf / TARGET;
    const loads = r.setUp.loads;
    const keep = loads.length === 1 ? `${atMost(loads[0].amount * share)} ${loads[0].unit}` : `${atMost(share)} times these loads`;
    const less = loads.length === 1 ? `keep it to about ${keep}` : `keep to about ${keep}`;
    const only = fails && out.every((x) => x.reach === "breaks");
    out.push({
      id: "load",
      title: only ? `Only a smaller load fixes this by itself: ${less}.` : "Load it less",
      line: only ? `Safety factor ${TARGET}.` : `${less.charAt(0).toUpperCase()}${less.slice(1)} for a safety factor of ${TARGET}.`,
      words: `To hold with a safety factor of ${TARGET}, keep the load to about ${keep}. Worked out exactly from this result: the stress grows in step with the load.`,
      gain: `${TARGET}`,
      reach: "target",
      mark: null,
    });
  }
  return out.sort((a, b) => REACHES.indexOf(a.reach) - REACHES.indexOf(b.reach));
}

/** The suggestions as the panel shows them, open when the part would break or holds only just; null when there are none. */
export function suggestSection(doc: Document, r: Result): HTMLElement | null {
  const list = suggestionsOf(r);
  if (list.length === 0) return null;
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] => {
    const e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const band = safetyBand(r.answer.safetyFactor);
  const box = foldFor(doc, r, band === "fails" ? "How to make it hold" : "How to make it stronger", "testlab-suggest", band !== "safe");
  // Where only the load works, that opens the list and says what it gives.
  const only = band === "fails" && list.every((s) => s.id === "load" || s.reach === "breaks");
  if (!only) box.append(el("p", "testlab-suggest-intro", `Aim for a safety factor of ${TARGET} or more, so it doesn't ${verbOf(r.material.mechanical)}.`));
  const ol = el("ol", "testlab-suggest-list");
  for (const s of list) {
    const li = el("li");
    li.dataset.suggest = s.id;
    li.dataset.reach = s.reach;
    li.append(el("strong", undefined, s.title), el("p", "testlab-suggest-gain", s.line));
    if (s.mark !== null) li.append(el("p", "testlab-suggest-mark", s.mark));
    const sums = foldFor(doc, r, "Details", `testlab-suggest-sums testlab-suggest-sums-${s.id}`);
    sums.append(el("p", undefined, s.words));
    li.append(sums);
    ol.append(li);
  }
  box.append(ol);
  return box;
}
