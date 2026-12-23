// What a Pattern's changed count does to the items after it that work on its
// copies (bug-reports #45). Each keeps a list of body ids, so a Cut made with
// all six copies of a rod stayed at six holes when the Pattern was made eight,
// and the two new rods stood in the plate as bodies of their own.
//
// An item that works on every copy of a body goes on working on every copy
// of it, more or fewer (`recounted`). One that works on some of them keeps
// those: a copy is the same copy at the same step along the row (and row of
// the grid), whatever its id, since ids number the copies in turn
// (pattern-values.ts `copyIds`) and a changed count can move them on.
// Nothing here is saved: "every copy" is read off the lists as they are
// when the count changes.

import type { Feature } from "@fission/core";
import { combineBodies, isChamferItem, isCombineItem, isDuplicateItem, isMoveItem, isOperationExtrude, isPatternItem, isShellItem, numberPieces, type DesignDocument } from "./document.ts";
import { bodiesGiven, bodiesUsed } from "./body-uses.ts";
import { splitParameters, splitsOf, type Split } from "./splits.ts";
import { copyIds, patternValuesOf, type PatternValues } from "./pattern-values.ts";
import { renamedSummary } from "./summary-names.ts";

/** One copy: which of the Pattern's bodies it copies (by its place in a list both counts share) and where it stands, "along,across" in steps. */
interface Copy {
  id: string;
  source: number;
  step: string;
}

/** A Pattern's copies in the order their ids number them: each body's in turn, along the row, then the next row of a grid (the kernel's order). `sources` gives each body's place in the shared list. */
function copiesOf(pattern: string, sources: readonly number[], v: PatternValues): Copy[] {
  const across = v.kind === "linear" ? (v.count2 ?? 1) : 1;
  const steps = Array.from({ length: v.count * across }, (_, k) => `${k % v.count},${Math.floor(k / v.count)}`).slice(1);
  const ids = copyIds(pattern, sources.length, steps.length);
  return sources.flatMap((source, i) => steps.map((step, k) => ({ id: ids[i * steps.length + k], source, step })));
}

/** Item `f` working on other bodies: `list` in place of its list, `one` for each body it holds alone (a Combine's target, a Chamfer's body). */
function withBodies(f: Feature, list: (bodies: readonly string[], besides: readonly string[]) => string[], one: (body: string) => string): Feature {
  const p = f.intent.parameters;
  let parameters: Feature["intent"]["parameters"];
  if (isCombineItem(f)) {
    const { target, tools } = combineBodies(f);
    parameters = { ...p, target: one(target), tools: list(tools, [target]) };
  } else if (isMoveItem(f) || isPatternItem(f) || isOperationExtrude(f)) {
    parameters = { ...p, bodies: list(p.bodies as string[], []) };
  } else if (isDuplicateItem(f) || isChamferItem(f) || isShellItem(f)) {
    parameters = { ...p, body: one(p.body as string) };
  } else return f;
  const changed = { ...f, intent: { ...f.intent, parameters } };
  return { ...changed, intent: { ...changed.intent, summary: renamedSummary(f, changed) } };
}

/** `doc` with everything after Pattern `id` that works on its copies `was` working on `now` instead, by the module comment's rules. */
function followed(doc: DesignDocument, id: string, was: readonly Copy[], now: readonly Copy[]): DesignDocument {
  const at = doc.timeline.features.findIndex((f) => f.id === id);
  const label = doc.timeline.features[at].provenance.self.label;
  const place = (c: Copy) => `${c.source}/${c.step}`;
  const nowAt = new Map(now.map((c) => [place(c), c.id]));
  const copy = new Map(was.map((c) => [c.id, c]));
  const makes = new Set(now.map((c) => c.id));
  const next = new Map(was.map((c) => [c.id, nowAt.get(place(c))]));
  const old = new Set(was.map((c) => c.source));
  let out: DesignDocument = doc;
  for (const { id: later } of doc.timeline.features.slice(at + 1)) {
    const f = out.timeline.features.find((x) => x.id === later)!; // as a Pattern before it may have left it just now
    const used = new Set(bodiesUsed(f).filter((b) => copy.has(b)));
    if (used.size === 0) continue;
    const whole = new Set([...old].filter((s) => was.every((c) => c.source !== s || used.has(c.id))));
    const all = whole.size === old.size;
    const one = (body: string): string => {
      if (!copy.has(body)) return body;
      const to = next.get(body);
      // Its id no copy's now, it can stay in the list, to be asked about as any body gone is; another copy's, it would work on that one unsaid.
      if (to === undefined && makes.has(body)) throw new Error(`${f.provenance.self.label} uses a copy that ${label} would no longer make: change or delete ${f.provenance.self.label} first`);
      return to ?? body;
    };
    const list = (bodies: readonly string[], besides: readonly string[]): string[] => {
      const taken = new Set(besides.map(one));
      const done = new Set<number>();
      const picked = bodies.flatMap((b) => {
        const source = copy.get(b)?.source;
        if (source === undefined || !whole.has(source)) return [one(b)];
        if (done.has(source)) return [];
        done.add(source);
        return now.filter((c) => c.source === source).map((c) => c.id);
      });
      // Copies of a body the Pattern itself took on just now (a copy of another Pattern whose count changed).
      const fresh = all ? now.filter((c) => !old.has(c.source)).map((c) => c.id) : [];
      return [...picked, ...fresh].filter((b) => !taken.has(b));
    };
    // The pieces it keeps beside its bodies (splits.ts): for each copy it works on now, the copies of the same pieces in the same place.
    const splits = (from: Feature, to: Feature): Split[] => {
      const kept = splitsOf(from);
      const has = new Set(bodiesGiven(to));
      const out: Split[] = [];
      const add = (s: Split) => {
        if (has.has(s.piece)) return;
        has.add(s.piece);
        out.push(s);
      };
      for (const s of kept) {
        const [piece, of] = [copy.get(s.piece), copy.get(s.of)];
        if (piece === undefined || of === undefined) {
          add({ piece: one(s.piece), of: one(s.of) });
          continue;
        }
        for (const c of now) if (c.source === piece.source) {
          const root = now.find((x) => x.source === of.source && x.step === c.step);
          if (root !== undefined && has.has(root.id)) add({ piece: c.id, of: root.id });
        }
      }
      return out;
    };
    const given = withBodies(f, list, one);
    const changed = { ...given, intent: { ...given.intent, parameters: splitParameters(given.intent.parameters, splits(f, given)) } };
    if (JSON.stringify(changed.intent.parameters) === JSON.stringify(f.intent.parameters)) continue;
    out = { ...out, timeline: { ...out.timeline, features: out.timeline.features.map((x) => (x.id === f.id ? changed : x)) } };
    if (!isPatternItem(f) || f.intent.parameters.join === true) continue;
    // A Pattern of these copies makes other copies in turn: its bodies' places in one list, each body it had first.
    const [before, after] = [f, changed].map(bodiesUsed);
    const places = [...before.map((b) => next.get(b) ?? b), ...after]; // each looked up at its first place
    const values = patternValuesOf(f.intent.parameters);
    out = followed(out, f.id, copiesOf(f.id, before.map((_, k) => k), values), copiesOf(f.id, after.map((b) => places.indexOf(b)), values));
  }
  return renumbered(out, id, next, now, doc);
}

/** `doc` with the numbers, eyes and colours of Pattern `id`'s copies on the ids `next` gives them, and every copy it makes now numbered, a new one coloured as the body it copies. */
function renumbered(doc: DesignDocument, id: string, next: ReadonlyMap<string, string | undefined>, now: readonly Copy[], before: DesignDocument): DesignDocument {
  const makes = new Set(now.map((c) => c.id));
  // One that is gone keeps its entry only under an id no copy has now (its number goes when the design settles).
  const to = (b: string): string[] => (!next.has(b) ? [b] : next.get(b) !== undefined ? [next.get(b)!] : makes.has(b) ? [] : [b]);
  const moved: DesignDocument = {
    ...doc,
    ...(doc.bodies && { bodies: doc.bodies.flatMap((b) => to(b.id).map((k) => (k === b.id ? b : { ...b, id: k }))) }),
    ...(doc.hidden && { hidden: doc.hidden.flatMap(to) }),
    ...(doc.colours && { colours: Object.fromEntries(Object.entries(doc.colours).flatMap(([b, c]) => to(b).map((k) => [k, c]))) }),
  };
  const pattern = moved.timeline.features.find((f) => f.id === id)!;
  const bodies = bodiesUsed(pattern);
  const each = now.length / bodies.length;
  // Numbered only where the design had numbered its copies already: one not built yet is numbered by its first build.
  if (!before.bodies?.some((b) => next.has(b.id))) return moved;
  return numberPieces(moved, now.map((c) => c.id), undefined, new Map(now.map((c, k) => [c.id, bodies[Math.floor(k / each)]])));
}

/**
 * `doc`, whose Pattern `id` has just been given new values in place of
 * `was`, with the later items that work on its copies following the new
 * count: one that works on every copy of a body works on every one there is
 * now, one that works on some keeps those. Refused, in words, when one of
 * those would be gone and its id another copy's. The design as it is when
 * the copies are joined, before or now (they are no bodies of their own),
 * or stand where they did.
 */
export function recounted(doc: DesignDocument, id: string, was: PatternValues): DesignDocument {
  const f = doc.timeline.features.find((x) => x.id === id)!;
  const now = patternValuesOf(f.intent.parameters);
  if (was.join || now.join) return doc;
  const sources = bodiesUsed(f).map((_, k) => k);
  const [a, b] = [copiesOf(id, sources, was), copiesOf(id, sources, now)];
  if (JSON.stringify(a) === JSON.stringify(b)) return doc;
  return followed(doc, id, a, b);
}
