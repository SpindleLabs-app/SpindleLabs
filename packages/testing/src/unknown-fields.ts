// Unknown fields kept (.spindle plan PR 2): a reader at Design data version N
// keeps the fields it doesn't know, from a newer SpindleLabs, and saves them
// back exactly; so do the edits, on every object that is still there after
// them.
//
// Where a newer SpindleLabs may add a field (docs/project-format.md, "Fields
// this SpindleLabs doesn't know"): on Design's data itself, its timeline, and
// any object in a list that has an `id` (an item, a sketch, its points,
// curves, constraints and projections, a profile, a body), an item's intent
// and its parameters, and a kept shape. Those are the design's things. Small
// values inside them (a region, a fit, a frame, a construction's answer) are
// read whole and stay closed: a field there is refused, as before.
//
// `sprinkle` puts seeded unknown fields on those objects, `futureFields`
// finds them again by where they sit ("/f:feature-3/intent/parameters",
// "/s:sketch-2/points:point-4"), and `lostFields` says which a later
// document lost or changed. Every unknown field's name starts "zz", which no
// field of SpindleLabs's own does, so they are found without a list of the
// known ones.

import { writeJson } from "@fission/core";
import type { DesignDocument } from "@fission/design";
import { hardDouble } from "./project-fuzz.ts";
import type { SeededRandom } from "./index.ts";

/** What every unknown field's name starts with. */
export const FUTURE = "zz";

/** Objects reached by these keys are the design's own (not values), so a newer SpindleLabs may add fields to them. */
const OPEN_KEYS = new Set(["timeline", "intent"]);

/**
 * The items whose parameters are open: the oldest kinds (a sketch, a preset, an extrude), whose reader always took
 * any parameter. A newer item's parameters (a Move's, a Combine's…) are closed: its reader names the parameter it
 * doesn't know. A parameter makes the shape, so a newer one goes with a newer data version, never kept unread.
 */
export const OPEN_PARAMETERS: ReadonlySet<string> = new Set(["sketch", "box", "cylinder", "sphere", "extrude"]);

const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);
const pick = <T>(r: SeededRandom, xs: readonly T[]): T => xs[Math.floor(r.next() * xs.length)];
const below = (r: SeededRandom, n: number) => Math.floor(r.next() * n);

/**
 * Calls `visit` with every open object of Design data `doc` and where it sits: the data itself ("/"), then (depth
 * first) each object in a list with a text `id` (`<list>:<id>`), its timeline, intents and parameters (by their key)
 * and each kept shape (`kept/<key>`).
 */
export function openObjects(doc: unknown, visit: (o: Record<string, unknown>, at: string) => void): void {
  const walk = (o: Record<string, unknown>, at: string) => {
    visit(o, at);
    for (const [key, v] of Object.entries(o)) {
      if (key.startsWith(FUTURE)) continue;
      if (Array.isArray(v)) {
        for (const x of v) if (isRecord(x) && typeof x.id === "string") walk(x, `${at}/${key}:${x.id}`);
      } else if (isRecord(v) && (OPEN_KEYS.has(key) || (key === "parameters" && OPEN_PARAMETERS.has(o.type as string)))) walk(v, `${at}/${key}`);
      else if (isRecord(v) && key === "kept" && at === "") for (const [k, shape] of Object.entries(v)) if (isRecord(shape)) walk(shape, `/kept/${k}`);
    }
  };
  if (isRecord(doc)) walk(doc, "");
}

/** A value a newer SpindleLabs might write: any JSON, its numbers weighted to the hard ones (−0, subnormals, 17 digits). */
export function futureValue(r: SeededRandom, depth = 0): unknown {
  const n = r.next();
  if (n < 0.3) return hardDouble(r);
  if (n < 0.45) return pick(r, ["", "text", "ünïcødé ✓ 🙂", 'a "quote" \\ and \n newline', " ", true, false, null]);
  if (depth >= 3 || n < 0.6) return pick(r, [0, -0, 1, 5e-324, 1e21, 0.1 + 0.2, 9007199254740993]);
  if (n < 0.8) return Array.from({ length: below(r, 4) }, () => futureValue(r, depth + 1));
  // Any keys inside an unknown value: it is kept whole, never read.
  return Object.fromEntries(Array.from({ length: below(r, 4) }, (_, i) => [pick(r, ["id", "version", "x", "", `k${i}`, "zz"]), futureValue(r, depth + 1)]));
}

/** `doc` (Design data) with one to three unknown fields on about `share` of its open objects, and how many it gave. */
export function sprinkle<T>(r: SeededRandom, doc: T, share = 0.5): { doc: T; count: number } {
  const copy = structuredClone(doc) as unknown;
  let count = 0;
  openObjects(copy, (o) => {
    if (r.next() >= share) return;
    for (let k = 1 + below(r, 3); k > 0; k--) {
      const name = `${FUTURE}${pick(r, ["Taper", "Note", "Lock", "Layer", "Tag", "_", "Ü", ""])}${below(r, 1000)}`;
      if (Object.hasOwn(o, name)) continue;
      o[name] = futureValue(r);
      count++;
    }
  });
  return { doc: copy as T, count };
}

/** Each open object's unknown fields as exact text (−0 apart from 0, keys in order), by where it sits; objects with none left out. */
export function futureFields(doc: unknown): Map<string, string> {
  const out = new Map<string, string>();
  openObjects(doc, (o, at) => {
    const mine = Object.keys(o).filter((k) => k.startsWith(FUTURE));
    if (mine.length > 0) out.set(at, writeJson(Object.fromEntries(mine.sort().map((k) => [k, o[k]])), at));
  });
  return out;
}

/**
 * The unknown fields `before` had that `after` lost or changed, on objects still in `after` (an object an edit deleted
 * takes its fields with it). Empty when every one came through exactly.
 */
export function lostFields(before: unknown, after: unknown): string[] {
  const now = futureFields(after);
  const there = new Set<string>();
  openObjects(after, (_, at) => there.add(at));
  const lost: string[] = [];
  for (const [at, fields] of futureFields(before)) {
    if (!there.has(at)) continue;
    const got = now.get(at);
    if (got !== fields) lost.push(`${at || "/"}: had ${fields.length > 200 ? `${fields.slice(0, 200)}…` : fields}, now ${got === undefined ? "none" : got.length > 200 ? `${got.slice(0, 200)}…` : got}`);
  }
  return lost;
}

/** The ids of `doc`'s bodies. */
export const bodyIds = (doc: DesignDocument): string[] => (doc.bodies ?? []).map((b) => b.id);
