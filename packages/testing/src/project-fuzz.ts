// Fuzzing the project loader (projectFromJson with every workspace's
// reader, what Open and the browser's saved projects go through), against
// a simple model. Each case starts from a real project (Design's part
// document for a random shape and sizes, a random name and units, other
// workspaces' data the loader must keep as it is, sometimes an old format
// 1 file) and breaks it: in the text (cut short, bytes deleted, inserted
// or flipped, a range repeated, a byte-order mark, a number too big for a
// double, "__proto__" keys, nesting 10,000 deep) or in the tree (a value
// swapped for the wrong type, a key removed or added, an array emptied or
// repeated). Then it checks:
// - only an Error is thrown, with one of the loader's own messages, never
//   an engine message ("Cannot read properties of null") or another type;
// - text JSON.parse refuses is refused as "not valid JSON", and only it;
// - the outer layout is accepted exactly when the model accepts it (an
//   object, formatVersion an integer 1..FORMAT_VERSION, then name a
//   string, units.length one of the units, materials and links arrays,
//   workspaces an object), refused with the model's reason otherwise;
// - a project that opens can be shown (Design's partOf and specOf), saved
//   (projectToJson) and opened again to the same text, and saving keeps
//   everything the file had (after the format upgrade), key for key.
// Seeded: the same seed gives the same cases. A failure is shrunk to the
// shortest text that fails the same way.

import { FORMAT_VERSION, MAX_NESTING, NewerFormatError, emptyProject, projectFromJson, projectToJson, writeJson, type DataReader, type Project } from "@fission/core";
import {
  addSketch,
  builds,
  buildingItems,
  deleteCurve,
  deleteItem,
  designWorkspace,
  drawArc,
  drawCircle,
  drawLine,
  madePoints,
  migrateDesignV5,
  migrateDesignV15,
  migrateDesignV19, migrateDesignV21, migrateDesignV29, migrateDesignV32,
  withKindPieces,
  drawRectangle,
  editFeature,
  extrudeSketch,
  insertAt,
  insertPreset,
  isSketchExtrude,
  isSketchItem,
  migrateDesignV1,
  migrateDesignV2,
  withShortNames,
  withDrawnBodies,
  numberBodies,
  withMakers,
  moveMarker,
  partDocument,
  partFeature,
  partOf,
  projectEdges,
  reorderItem,
  SKETCH_PLANES,
  specOf,
  suppressItem,
  unproject,
  withPart,
  withRuledNames,
  type DesignDocument,
  type EdgeToProject,
  type KeptShape,
} from "@fission/design";
import { renderWorkspace } from "@fission/render";
import { simulateWorkspace } from "@fission/simulate";
import { manufactureWorkspace } from "@fission/manufacture";
import { laserWorkspace } from "@fission/laser";
import { sliceWorkspace } from "@fission/slice";
import { circuitWorkspace } from "@fission/circuit";
import { vectorWorkspace } from "@fission/vector";
import { imageWorkspace } from "@fission/image";
import { layoutWorkspace } from "@fission/layout";
import { videoWorkspace } from "@fission/video";
import { seeded, type SeededRandom } from "./index.ts";

/** Every workspace's reader, as the app passes them. */
export const READERS: readonly DataReader[] = [designWorkspace, renderWorkspace, simulateWorkspace, manufactureWorkspace, laserWorkspace, sliceWorkspace, circuitWorkspace, vectorWorkspace, imageWorkspace, layoutWorkspace, videoWorkspace];

const pick = <T>(r: SeededRandom, xs: readonly T[]): T => xs[Math.floor(r.next() * xs.length)];
const below = (r: SeededRandom, n: number) => Math.floor(r.next() * n);

// ---- The model of the outer layout, written from docs/project-format.md.

const UNITS = ["mm", "cm", "m", "in"];
const isObj = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);

/** Why the model refuses the parsed file's outer layout, or null; and the file after upgrading. */
export function outerModel(data: unknown): { refusal: string | null; upgraded?: Record<string, unknown> } {
  // Anywhere in the file: no number past a double's range (JSON.parse
  // gives ±Infinity), no nesting past MAX_NESTING.
  const todo: [unknown, number][] = [[data, 1]];
  while (todo.length) {
    const [x, depth] = todo.pop()!;
    if (x === Infinity || x === -Infinity) return { refusal: "is too big a number" };
    if (typeof x === "object" && x !== null) {
      if (depth > MAX_NESTING) return { refusal: `is nested more than ${MAX_NESTING} deep` };
      for (const v of Object.values(x)) todo.push([v, depth + 1]);
    }
  }
  if (!isObj(data)) return { refusal: "expected an object" };
  const v = data.formatVersion;
  if (typeof v !== "number" || !Number.isInteger(v) || v < 1) return { refusal: "no format version" };
  if (v > FORMAT_VERSION) return { refusal: "saved by a newer SpindleLabs" };
  // The one upgrade so far, 1 → 2: links arrive, empty.
  const p = v === 1 ? { ...data, formatVersion: 2, links: [] } : data;
  for (const key of ["name", "units", "materials", "links", "workspaces"]) if (!Object.hasOwn(p, key)) return { refusal: `"${key}" is missing` };
  if (typeof p.name !== "string") return { refusal: '"name" must be text' };
  if (!isObj(p.units) || !UNITS.includes(p.units.length as string)) return { refusal: '"units" must give a length unit' };
  if (!Array.isArray(p.materials)) return { refusal: '"materials" must be a list' };
  if (!Array.isArray(p.links)) return { refusal: '"links" must be a list' };
  if (!isObj(p.workspaces)) return { refusal: '"workspaces" must be an object' };
  // Each material and link an object (real-use hunt S7).
  for (const key of ["materials", "links"] as const) {
    const i = (p[key] as unknown[]).findIndex((x) => !isObj(x));
    if (i >= 0) return { refusal: `${key}[${i}] is not an object` };
  }
  return { refusal: null, upgraded: p };
}

/**
 * The model's duplicate-key finder, written apart from json-text.ts's (which walks the text a character at a time
 * keeping a state): this one cuts valid JSON into tokens with one regular expression and calls a string a key when the
 * next token is ":". It returns the first key (decoded, so "a" and "\u0061" are one key) that comes twice in one object.
 */
export function duplicateKeyModel(text: string): string | null {
  const tokens = text.match(/"(?:[^"\\]|\\.)*"|[{}[\],:]|[^{}[\],:"\s]+/g) ?? [];
  const open: (Set<string> | null)[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t === "{") open.push(new Set());
    else if (t === "[") open.push(null);
    else if (t === "}" || t === "]") open.pop();
    else if (t.startsWith('"') && tokens[i + 1] === ":") {
      const keys = open[open.length - 1]!;
      const key = JSON.parse(t) as string;
      if (keys.has(key)) return key;
      keys.add(key);
    }
  }
  return null;
}

/** What the model says of valid JSON text: two equal keys in one object are refused before anything else is looked at. */
function modelOf(text: string, parsed: unknown): { refusal: string | null; upgraded?: Record<string, unknown> } {
  const twice = duplicateKeyModel(text);
  return twice === null ? outerModel(parsed) : { refusal: `the key ${JSON.stringify(twice.length > 200 ? `${twice.slice(0, 200)}…` : twice)} appears twice` };
}

/** A value as text with keys sorted at every level (own keys, so a "__proto__" key counts). */
export function canonical(x: unknown): string {
  // −0 apart from 0: the writer keeps it (.spindle plan PR 1), so a save that lost it must show.
  if (Object.is(x, -0)) return "-0";
  if (Array.isArray(x)) return `[${x.map(canonical).join(",")}]`;
  if (isObj(x)) return `{${Object.keys(x).sort().map((k) => `${JSON.stringify(k)}:${canonical(x[k])}`).join(",")}}`;
  return JSON.stringify(x) ?? "undefined";
}

// ---- Inputs.

const SHAPES = ["box", "cylinder", "sphere", "l-bracket", "plate", "slot", "star"] as const;

function randomJson(r: SeededRandom, depth = 0): unknown {
  const n = r.next();
  if (depth > 3 || n < 0.4) return pick(r, [0, 1, -1, 2.5, 1e300, "", "text", "ünïcødé ✓", true, false, null]);
  if (n < 0.7) return Array.from({ length: below(r, 4) }, () => randomJson(r, depth + 1));
  return Object.fromEntries(Array.from({ length: below(r, 4) }, (_, i) => [pick(r, ["a", "id", "version", "items", `k${i}`]), randomJson(r, depth + 1)]));
}

/** One curve drawn in sketch `id` with Design's own functions: a line, circle or arc, from a point already there or a new one. */
function drawCurve(r: SeededRandom, doc: DesignDocument, id: string): DesignDocument {
  const points = doc.sketches.find((x) => x.id === id)!.points;
  const from = points.length > 0 && r.next() < 0.6 ? pick(r, points).id : ([below(r, 100) - 50, below(r, 100) / 10] as const);
  const k = r.next();
  if (k < 0.2) return drawCircle(doc, id, from, (1 + below(r, 1000)) / 10).doc;
  if (k < 0.4) return drawArc(doc, id, from, [below(r, 100), -below(r, 1000) / 100], [-1 - below(r, 100), below(r, 100) / 7]).doc;
  return drawLine(doc, id, from, [below(r, 100), -below(r, 1000) / 100]).doc;
}

/**
 * Sketch `id`'s first four lines (a rectangle just drawn: bottom, right,
 * top, left) with some of horizontal on the bottom and top, vertical on the
 * sides and a fix on its first corner, each with an id from the counter, as
 * Design saves them (step 47d2): each already holds, so the stored points
 * stay solved.
 */
function squared(r: SeededRandom, doc: DesignDocument, id: string): DesignDocument {
  const sketch = doc.sketches.find((x) => x.id === id)!;
  const sides = sketch.curves.slice(0, 4).flatMap((c) => (c.kind === "line" ? [c] : []));
  if (sides.length < 4) return doc;
  const wanted: Omit<DesignDocument["sketches"][number]["constraints"][number], "id">[] = [
    { kind: "horizontal", a: sides[0].start, b: sides[0].end },
    { kind: "vertical", a: sides[1].start, b: sides[1].end },
    { kind: "horizontal", a: sides[2].start, b: sides[2].end },
    { kind: "vertical", a: sides[3].start, b: sides[3].end },
    { kind: "fix", point: sides[0].start },
  ].filter(() => r.next() < 0.7) as never;
  let nextId = doc.nextId;
  const constraints = [...sketch.constraints, ...wanted.map((c) => ({ ...c, id: `constraint-${nextId++}` }) as DesignDocument["sketches"][number]["constraints"][number])];
  return { ...doc, nextId, sketches: doc.sketches.map((x) => (x.id === id ? { ...x, constraints } : x)) };
}

/** A new sketch on any plane, put in at the marker: often a closed rectangle, sometimes with loose curves too (the kernel judges the outline when it builds). */
function drawSketch(r: SeededRandom, doc: DesignDocument): DesignDocument {
  const sketch = addSketch(doc, pick(r, SKETCH_PLANES));
  let next = sketch.doc;
  if (r.next() < 0.7) {
    const [x, y] = [below(r, 60) - 30, below(r, 60) - 30];
    next = drawRectangle(next, sketch.id, [x, y], [x + 1 + below(r, 60), y + 1 + below(r, 40)]).doc;
    // 47d2: sometimes kept square by constraints, as the Horizontal, Vertical and Fix tools leave it (they already hold);
    // chosen by a generator of their own, seeded from the corner, so the rest of the seeded stream is as it was.
    const own = seeded(BigInt((x + 30) * 60 + (y + 30)) + 47002n);
    if (own.next() < 0.4) next = squared(own, next, sketch.id);
  }
  for (let k = r.next() < 0.6 ? 0 : 1 + below(r, 3); k > 0; k--) next = drawCurve(r, next, sketch.id);
  return next;
}

/**
 * A region for an extrude of sketch `id` (step 48, Design data version 9),
 * or none: about half the time some of the sketch's curves by id, in any
 * order, some run backwards, and a centroid. Without a kernel nothing asks
 * whether the sketch makes that region; a file may name one it no longer
 * makes (its extrude then fails or keeps its last shape), so any such is
 * valid. Chosen by a generator of its own, seeded from the document's id
 * counter, so the rest of the seeded stream is as it was before step 48.
 */
function regionFor(doc: DesignDocument, id: string): Parameters<typeof extrudeSketch>[4] {
  const curves = doc.sketches.find((s) => s.id === id)?.curves ?? [];
  const own = seeded(BigInt(doc.nextId) + 48003n);
  if (curves.length === 0 || own.next() < 0.5) return undefined;
  const outer = curves.filter(() => own.next() < 0.8).map((c) => ({ curve: c.id, reversed: own.next() < 0.3 }));
  if (outer.length === 0) return undefined;
  if (own.next() < 0.3) outer.reverse();
  return { outer, centroid: [Math.round(own.next() * 2000) / 10 - 100, Math.round(own.next() * 2000) / 10 - 100] };
}

/**
 * The kept shapes an edit that lost sketch `id`'s outline leaves (24d2):
 * each extrude of it with no kept shape yet keeps the sketch as it was in
 * `before`. Design's `settleKept` keeps it only when the kernel found an
 * outline in it then; without a kernel here, most keep it and some don't,
 * and a file holds either (an extrude with neither fails naming its sketch).
 */
function keepFor(r: SeededRandom, before: DesignDocument, after: DesignDocument, id: string): DesignDocument {
  const was = before.sketches.find((s) => s.id === id);
  if (!was || was.curves.length === 0) return after;
  const kept: Record<string, KeptShape> = { ...after.kept };
  for (const f of after.timeline.features)
    if (isSketchExtrude(f) && f.intent.parameters.sketch === id && !Object.hasOwn(kept, f.id) && r.next() < 0.8) kept[f.id] = { points: was.points, curves: was.curves };
  return Object.keys(kept).length === 0 ? after : { ...after, kept };
}

/**
 * A timeline as the steps 24 and 25 edits leave it (25b): 3 to 12 seeded
 * edits made with Design's own functions on the part document: sketches
 * (closed or not) and extrudes of them put in at the marker, presets,
 * Edit feature on any solid item, accepted reorders, suppress and
 * unsuppress, the marker anywhere, deletes (a deleted sketch's extrudes
 * keeping its last shape or failing), and a sketch losing a curve (its
 * extrudes keeping their shape while the sketch is still there). So valid
 * files hold kept shapes, suppressed and rolled-back items, items that
 * fail, and edited early items in any order Design allows.
 */
export function timelineEdits(r: SeededRandom, start: DesignDocument): DesignDocument {
  // A sketch extruded first, so most timelines have an extrude for the later edits to break.
  let doc = drawSketch(r, start);
  if (r.next() < 0.8) doc = extrudeSketch(doc, doc.sketches.at(-1)!.id, 1 + below(r, 50), false, regionFor(doc, doc.sketches.at(-1)!.id)).doc;
  for (let k = 3 + below(r, 10); k > 0; k--) doc = timelineEdit(r, doc);
  // Step 27d: edges of a solid before a sketch projected into it, sometimes one taken out again.
  if (r.next() < 0.35) doc = projectSome(r, doc);
  return doc;
}

/**
 * One seeded edit of `timelineEdits` on `doc`, made with Design's own functions: a sketch, an extrude of one at the
 * marker, a preset, Edit feature, a reorder (when accepted), suppress or unsuppress, the marker moved, a delete (a
 * deleted sketch's extrudes keeping its last shape or failing) or a sketch losing a curve. `doc` itself when the edit
 * picked has nothing to work on.
 */
export function timelineEdit(r: SeededRandom, start: DesignDocument): DesignDocument {
  let doc = start;
  const items = doc.timeline.features;
  const e = r.next();
  if (e < 0.15 || items.length === 0) doc = drawSketch(r, doc);
  else if (e < 0.35) {
    // An extrude goes in at the marker, so only a sketch before it can be extruded.
    const open = items.slice(0, insertAt(doc)).filter(isSketchItem);
    if (open.length > 0) {
      const sketch = pick(r, open).id;
      doc = extrudeSketch(doc, sketch, (below(r, 401) - 200) / 10 || 5, false, regionFor(doc, sketch)).doc;
    }
  } else if (e < 0.41) doc = insertPreset(doc, pick(r, SHAPES), 1 + below(r, 50), 1 + below(r, 50), 1 + below(r, 50)).doc;
  else if (e < 0.5) {
    const solids = items.filter((f) => !isSketchItem(f));
    if (solids.length > 0) {
      const f = pick(r, solids);
      // An extrude's height is its distance, which may point either way.
      const height = isSketchExtrude(f) ? (below(r, 401) - 200) / 10 || 3 : 1 + below(r, 80);
      doc = editFeature(doc, f.id, { width: 1 + below(r, 80), depth: 1 + below(r, 80), height });
    }
  } else if (e < 0.6) {
    const got = reorderItem(doc, pick(r, items).id, below(r, items.length));
    if ("doc" in got) doc = got.doc;
  } else if (e < 0.69) {
    const f = pick(r, items);
    doc = suppressItem(doc, f.id, !f.suppressed);
  } else if (e < 0.77) doc = moveMarker(doc, r.next() < 0.15 ? "start" : r.next() < 0.2 ? null : pick(r, items).id);
  else if (e < 0.89) {
    const f = pick(r, items);
    const after = deleteItem(doc, f.id);
    doc = isSketchItem(f) ? keepFor(r, doc, after, f.id) : after;
  } else {
    const drawn = doc.sketches.filter((s) => s.curves.length > 0);
    if (drawn.length > 0) {
      const s = pick(r, drawn);
      doc = keepFor(r, doc, deleteCurve(doc, s.id, pick(r, s.curves).id), s.id);
    }
  }
  return doc;
}

/**
 * `doc` with one to three edges of a solid item before one of its sketches
 * projected into it (27d), as Design's own `projectEdges` makes them: what
 * each is seen as is made up here (the loader never asks the kernel), a
 * line, a point, a circle or an arc, under names Design gives or not; and
 * sometimes one taken out again (`unproject`). `doc` itself when no sketch
 * has a solid before it.
 */
export function projectSome(r: SeededRandom, doc: DesignDocument): DesignDocument {
  const items = doc.timeline.features;
  const open = items.flatMap((s, i) => (isSketchItem(s) ? [{ s, solids: items.slice(0, i).filter((f) => !isSketchItem(f)) }] : [])).filter((x) => x.solids.length > 0);
  if (open.length === 0) return doc;
  const { s, solids } = pick(r, open);
  const at = (): [number, number] => [below(r, 100) - 50, below(r, 100) / 10];
  const edges = Array.from({ length: 1 + below(r, 3) }, (): EdgeToProject => {
    const k = r.next();
    const [x, y] = at();
    const radius = (1 + below(r, 200)) / 10;
    const shape: EdgeToProject["shape"] =
      k < 0.45 ? { kind: "line", a: [x, y], b: [x + 1 + below(r, 40), y - below(r, 40)] } : k < 0.65 ? { kind: "point", at: [x, y] } : k < 0.85 ? { kind: "circle", centre: [x, y], radius } : { kind: "arc", start: [x + radius, y], end: [x, y + radius], centre: [x, y] };
    return { feature: pick(r, solids).id, edge: pick(r, ["front+top", "back+right", "side:line-4+top", "side:line-4@end+side:arc-6@start", `e${below(r, 1000)}`]), shape };
  });
  let next = projectEdges(doc, s.id, edges).doc;
  const held = next.sketches.find((x) => x.id === s.id)?.projected;
  // 27e: a line drawn from a projected point (a line's end, a circle's centre, or an edge seen end on), sharing it as the
  // sketch tool does when it lands there; a file holding one was refused before 27e.
  if (held && r.next() < 0.4) {
    const sketch = next.sketches.find((x) => x.id === s.id)!;
    const from = pick(r, madePoints(sketch, pick(r, held)));
    const p = sketch.points.find((q) => q.id === from)!;
    next = drawLine(next, s.id, from, [p.x + 1 + below(r, 20), p.y + 1 + below(r, 20)]).doc;
  }
  if (held && r.next() < 0.2) next = unproject(next, s.id, pick(r, held).id);
  return next;
}

/**
 * Design's data as SpindleLabs saves it: sometimes with sketches (lines, some
 * chained, so they share points, circles (22b), some round a point
 * already there, and arcs (23a), some from a point already there;
 * sometimes the part extrudes one; from 24d1 several solid features and a
 * rollback marker; from 24f4 sometimes nothing built: the marker at the
 * start, every solid suppressed, or everything deleted; from 25b a
 * timeline left by Design's own edits, `timelineEdits`), sometimes as the
 * version 1 data saved before step 21b
 * (no sketches, no counter), sometimes as version 2 (steps 21b to 24c,
 * which a save upgrades: its earlier solid features suppressed).
 */
function designData(r: SeededRandom, part: DesignDocument): unknown {
  const n = r.next();
  if (n < 0.15) {
    const { nextId: _, sketches: __, ...v1 } = part;
    return { ...v1, version: 1 };
  }
  let doc = part;
  if (n < 0.4) return doc;
  if (n < 0.7) return timelineEdits(r, doc);
  for (let s = 0; s < 1 + below(r, 2); s++) {
    const sketch = addSketch(doc);
    doc = sketch.doc;
    for (let l = 0; l < below(r, 5); l++) doc = drawCurve(r, doc, sketch.id);
  }
  // Sometimes the part is an extrude of one of them (step 21d), open or
  // closed (the kernel judges that when it builds), sometimes a preset again after it.
  if (r.next() < 0.5) {
    doc = extrudeSketch(doc, pick(r, doc.sketches).id, below(r, 1000) / 10).doc;
    if (r.next() < 0.3) doc = withPart(doc, pick(r, SHAPES), 1 + below(r, 50), 1 + below(r, 50), 1 + below(r, 50));
  }
  // More bodies (24d1): presets added; as version 2 saved it (no marker),
  // or some suppressed and a marker. The first item is the first preset,
  // never suppressed, so something always builds.
  for (let k = below(r, 3); k > 0; k--) doc = insertPreset(doc, pick(r, SHAPES), 1 + below(r, 50), 1 + below(r, 50), 1 + below(r, 50)).doc;
  if (r.next() < 0.2) return { ...doc, version: 2 };
  if (r.next() < 0.2) doc = { ...doc, timeline: { ...doc.timeline, features: doc.timeline.features.map((f, i) => (i > 0 && r.next() < 0.3 ? { ...f, suppressed: true } : f)) } };
  if (r.next() < 0.3) doc = { ...doc, timeline: { ...doc.timeline, marker: pick(r, doc.timeline.features).id } };
  // Nothing built (24f4): opens as a design with no body.
  const none = r.next();
  if (none < 0.05) doc = { ...doc, timeline: { ...doc.timeline, marker: "start" } };
  else if (none < 0.1) doc = { ...doc, timeline: { ...doc.timeline, features: doc.timeline.features.map((f) => (f.intent.type === "sketch" ? f : { ...f, suppressed: true })) } };
  else if (none < 0.13) {
    const { kept: _, ...rest } = doc;
    doc = { ...rest, profiles: [], sketches: [], timeline: { features: [] } };
  }
  return doc;
}

/** A real project's text: what SpindleLabs saves (sometimes in the old format 1). */
export function validProjectText(r: SeededRandom): string {
  const size = () => Math.round(10 ** (r.next() * 4 - 1) * 1000) / 1000;
  const p: Project = { ...emptyProject(pick(r, ["Untitled", "Bracket", "Gehäuse 2", "", "a\"quote\\and\nnewline"])), units: { length: pick(r, ["mm", "cm", "m", "in"] as const) } };
  if (r.next() < 0.9) p.workspaces.design = designData(r, partDocument(pick(r, SHAPES), size(), size(), size()));
  // Workspaces without a reader yet keep their data as it is.
  for (const id of ["render", "image", "layout"] as const) if (r.next() < 0.3) p.workspaces[id] = randomJson(r);
  if (r.next() < 0.3) p.materials = [{ id: "m1", name: "PLA", density: 1.24 } as never];
  const text = projectToJson(p);
  if (r.next() < 0.15) {
    const { links: _, ...old } = JSON.parse(text);
    return JSON.stringify({ ...old, formatVersion: 1 });
  }
  return text;
}

/** Every path to a value in a tree. */
function paths(x: unknown, at: (string | number)[] = [], out: (string | number)[][] = []) {
  out.push(at);
  if (Array.isArray(x)) x.forEach((v, i) => paths(v, [...at, i], out));
  else if (isObj(x)) for (const k of Object.keys(x)) paths(x[k], [...at, k], out);
  return out;
}

const WRONG: readonly unknown[] = [null, true, 0, -1, 1.5, 1e308, -1e308, "", "x", "1", [], {}, [null], [{}], { version: 1 }, "mm", "box"];

function mutateTree(r: SeededRandom, data: unknown): unknown {
  const all = paths(data);
  const path = pick(r, all);
  const root = { v: structuredClone(data) };
  let parent: Record<string | number, unknown> = root;
  let key: string | number = "v";
  for (const k of path) {
    parent = parent[key] as Record<string | number, unknown>;
    key = k;
  }
  const n = r.next();
  if (n < 0.45) parent[key] = pick(r, WRONG);
  else if (n < 0.6) {
    if (Array.isArray(parent)) parent.splice(key as number, 1);
    else delete parent[key];
  } else if (n < 0.7 && isObj(parent[key])) (parent[key] as Record<string, unknown>)[pick(r, ["extra", "id", "version", "constructor", "toString", "hasOwnProperty"])] = pick(r, WRONG);
  else if (n < 0.8 && Array.isArray(parent[key])) {
    const a = parent[key] as unknown[];
    if (a.length) a.push(...a.map((v) => structuredClone(v)));
    else a.push(pick(r, WRONG));
  } else if (n < 0.9) parent[key] = [parent[key]];
  else parent[key] = typeof parent[key] === "number" ? pick(r, [0, -0, -5, 1e-300, 5e-324, 2 ** 53 + 1]) : randomJson(r);
  return root.v;
}

function mutateText(r: SeededRandom, text: string): string {
  const at = below(r, text.length + 1);
  switch (below(r, 10)) {
    case 0:
      return text.slice(0, at);
    case 1:
      return text.slice(0, at) + text.slice(at + 1 + below(r, 30));
    case 2:
      return text.slice(0, at) + pick(r, ["{", "}", "[", "]", ",", ":", '"', "\\", "\u0000", "\ud800", "null", "1e999", "-", "NaN", " "]) + text.slice(at);
    case 3: {
      const c = text.charCodeAt(at) || 32;
      return text.slice(0, at) + String.fromCharCode(c ^ (1 << below(r, 7))) + text.slice(at + 1);
    }
    case 4: {
      const len = 1 + below(r, 80);
      return text.slice(0, at + len) + text.slice(at, at + len) + text.slice(at + len);
    }
    case 5:
      return "﻿" + text;
    case 6: {
      // A number too big for a double (JSON.parse gives Infinity) or too small (0).
      const numbers = [...text.matchAll(/(?<=[:\[,]\s*)-?\d+(\.\d+)?(?=\s*[,\n}\]])/g)];
      if (!numbers.length) return text;
      const m = pick(r, numbers);
      return text.slice(0, m.index) + pick(r, ["1e400", "-1e400", "1e-400", "123456789012345678901234567890"]) + text.slice(m.index! + m[0].length);
    }
    case 7: {
      // A "__proto__" key, which JSON.parse keeps as an own key.
      const i = text.indexOf("{", at);
      if (i < 0) return text;
      return text.slice(0, i + 1) + `"__proto__": ${pick(r, ["{}", '{"polluted": 1}', "null", "1", "[]"])},` + text.slice(i + 1);
    }
    case 8: {
      // Deep nesting inside a value a reader doesn't look into.
      const depth = pick(r, [100, 254, 255, 1000, 10000]); // "render" is level 3: 254 is the most allowed
      return text.replace('"workspaces": {', `"workspaces": {"render": ${"[".repeat(depth)}${"]".repeat(depth)},`);
    }
    default:
      return Array.from({ length: below(r, 60) }, () => String.fromCharCode(below(r, 0x3000))).join("");
  }
}

/** One case's text: valid, or broken in the tree or the text. */
export function makeCase(r: SeededRandom): string {
  const text = validProjectText(r);
  const n = r.next();
  if (n < 0.1) return text;
  if (n < 0.65) {
    let data: unknown = JSON.parse(text);
    for (let i = 0, k = 1 + below(r, 3); i < k; i++) data = mutateTree(r, data);
    return JSON.stringify(data, null, r.next() < 0.5 ? 2 : undefined) ?? "null";
  }
  let t = text;
  for (let i = 0, k = 1 + below(r, 2); i < k; i++) t = mutateText(r, t);
  return t;
}

// ---- The build model, written from docs/project-format.md apart from Design's code.

interface ModelItem {
  id: string;
  suppressed: boolean;
  intent: { type: string; parameters: Record<string, unknown> };
}

/**
 * Which items of an opened design build, in timeline order, and the part
 * (the last solid item that builds, or null), from the file's data alone:
 * an item builds when it is at or before the marker (none: all of them;
 * "start": none) and not suppressed, and an extrude of a sketch also
 * needs its sketch item to build, or, when that sketch is gone, a kept
 * shape under the extrude's id. The kernel judges outlines later; a file
 * can't say whether one closes. From 27d a sketch is greyed (built on a
 * suppressed item, Q3 and rule 13) while an item its projections or pins
 * name is suppressed or greyed, and an extrude of a suppressed or greyed
 * sketch is greyed (26e): neither builds.
 */
export function buildModel(design: unknown): { building: string[]; part: string | null } {
  const d = design as { timeline: { features: ModelItem[]; marker?: string }; kept?: Record<string, unknown>; sketches?: { id: string; pins?: { feature?: string }[]; projected?: { feature: string }[] }[] };
  const items = d.timeline.features;
  const marker = d.timeline.marker;
  const place = new Map<string, number>();
  items.forEach((f, i) => place.has(f.id) || place.set(f.id, i));
  const end = marker === undefined ? items.length : marker === "start" ? 0 : place.get(marker)! + 1;
  const live = (i: number) => i < end && !items[i].suppressed;
  const named = new Map<string, string[]>();
  for (const s of d.sketches ?? []) if (!named.has(s.id)) named.set(s.id, [...(s.pins ?? []).flatMap((p) => p.feature ?? []), ...(s.projected ?? []).map((p) => p.feature)]);
  const greyed = new Set<string>();
  const building: string[] = [];
  let part: string | null = null;
  for (const [i, f] of items.entries()) {
    if (!live(i)) continue;
    if (f.intent.type === "sketch" && (named.get(f.id) ?? []).some((id) => place.has(id) && (items[place.get(id)!].suppressed || greyed.has(id)))) {
      greyed.add(f.id);
      continue;
    }
    if (f.intent.type === "extrude" && Object.hasOwn(f.intent.parameters, "sketch")) {
      const at = place.get(f.intent.parameters.sketch as string);
      const sketch = at !== undefined && items[at].intent.type === "sketch" ? at : undefined;
      // Built on a suppressed or greyed sketch it is greyed too (26e), so what projects its edges is greyed in turn.
      if (sketch !== undefined && (items[sketch].suppressed || greyed.has(items[sketch].id))) {
        greyed.add(f.id);
        continue;
      }
      if (sketch === undefined ? !(d.kept !== undefined && Object.hasOwn(d.kept, f.id)) : !live(sketch)) continue;
    }
    building.push(f.id);
    if (f.intent.type !== "sketch") part = f.id;
  }
  return { building, part };
}

/** Design's three answers to what builds, checked against the build model; a test swaps one for a broken one. */
export interface BuildRules {
  buildingItems: typeof buildingItems;
  builds: typeof builds;
  partFeature: typeof partFeature;
}
export const DESIGN_RULES: BuildRules = { buildingItems, builds, partFeature };

// ---- The checks.

const OWN_MESSAGES = [/^not a SpindleLabs project: /, /^this project was saved by a newer SpindleLabs /, /^can't open the [a-z]+ workspace's data: /];
const ENGINE_WORDS = /Cannot read propert|Cannot convert|is not a function|is not iterable|Maximum call stack|Invalid array length|Cannot destructure/;

export interface Problem {
  kind: string;
  detail: string;
}

/** Engine messages vary only by the property named; keep the shape of the message. */
const shapeOf = (m: string) => m.replace(/'[^']*'/g, "'…'").replace(/"[^"]*"/g, '"…"').slice(0, 120);

function guard<T>(stage: string, f: () => T): T | Problem {
  try {
    return f();
  } catch (e) {
    const kind = e instanceof Error ? `${e.name}` : typeof e;
    return { kind: `${stage} threw: ${kind}: ${shapeOf(e instanceof Error ? e.message : String(e))}`, detail: String(e) };
  }
}
const isProblem = (x: unknown): x is Problem => isObj(x) && typeof x.kind === "string" && typeof x.detail === "string" && Object.keys(x).length === 2;

/** null if the loader behaves on this text; otherwise what went wrong. */
export function checkText(text: string, readers: readonly DataReader[] = READERS, rules: BuildRules = DESIGN_RULES): Problem | null {
  let parsed: unknown;
  let parses = true;
  try {
    parsed = JSON.parse(text);
  } catch {
    parses = false;
  }
  let project: Project;
  try {
    project = projectFromJson(text, readers);
  } catch (e) {
    // A NewerFormatError is the loader's own too: a file from a newer SpindleLabs, kept by the journal for it (real-use hunt S2).
    if (!(e instanceof Error) || (e.constructor !== Error && e.constructor !== NewerFormatError)) return { kind: `threw a ${e instanceof Error ? e.name : typeof e}, not an Error`, detail: String(e) };
    const m = e.message;
    if (!OWN_MESSAGES.some((re) => re.test(m))) return { kind: `refused with a message that is not the loader's: ${shapeOf(m)}`, detail: m };
    if (ENGINE_WORDS.test(m)) return { kind: `refused with an engine message: ${shapeOf(m.replace(/^[^:]*: /, ""))}`, detail: m };
    if (!parses) return m.includes("not valid JSON") ? null : { kind: "invalid JSON refused for another reason", detail: m };
    if (m.includes("not valid JSON")) return { kind: "valid JSON refused as invalid", detail: m };
    const want = modelOf(text, parsed);
    if (want.refusal === null && !m.startsWith("can't open the ")) return { kind: "refused a well-formed outer layout", detail: m };
    if (want.refusal !== null && !m.includes(want.refusal)) return { kind: `refused for the wrong reason (model: ${want.refusal})`, detail: m };
    return null;
  }
  if (!parses) return { kind: "accepted text that is not valid JSON", detail: "" };
  const want = modelOf(text, parsed);
  if (want.refusal !== null) return { kind: `accepted a file the model refuses: ${want.refusal}`, detail: "" };
  const design = project.workspaces.design as DesignDocument | undefined;
  if (design) {
    const shown = guard("showing the Design part", () => {
      // Every preset that builds is a body to show; an extrude of a sketch needs the kernel for its
      // outline (readDesignDocument checked its sketch and distance). A design with no body (24f4) shows none.
      partOf(design);
      for (const f of rules.buildingItems(design)) if (!isSketchItem(f) && !isSketchExtrude(f)) specOf(design, f);
      return null;
    });
    if (isProblem(shown)) return shown;
    const built = guard("asking Design what builds", () => {
      const model = buildModel(design);
      const all = [...rules.buildingItems(design)].map((f) => f.id);
      const each = design.timeline.features.filter((f) => rules.builds(design, f)).map((f) => f.id);
      const part = rules.partFeature(design)?.id ?? null;
      if (all.join() !== model.building.join()) return { kind: "Design's buildingItems is not the build model's", detail: `Design ${all.join()}; model ${model.building.join()}` };
      if (each.join() !== model.building.join()) return { kind: "Design's builds is not the build model's", detail: `Design ${each.join()}; model ${model.building.join()}` };
      if (part !== model.part) return { kind: "Design's part is not the build model's", detail: `Design ${part}; model ${model.part}` };
      return null;
    });
    if (built !== null) return built;
  }
  const saved = guard("saving the opened project", () => projectToJson(project));
  if (isProblem(saved)) return saved;
  const again = guard("opening the saved project", () => projectToJson(projectFromJson(saved, readers)));
  if (isProblem(again)) return again;
  if (again !== saved) return { kind: "saving, opening and saving again changed the text", detail: "" };
  // Design's own upgrades (version 1 → 2 → 3 → 4, docs/project-format.md) are the one change a save may make.
  const upgraded = structuredClone(want.upgraded) as { workspaces: Record<string, unknown> };
  const old = upgraded.workspaces.design;
  if (isObj(old) && old.version === 1) upgraded.workspaces.design = migrateDesignV2(migrateDesignV1(old));
  if (isObj(old) && old.version === 2) upgraded.workspaces.design = migrateDesignV2(old);
  // And names held to Rename's rules (app sweep finding 17): an empty, repeated or over-long name is repaired as it
  // opens. It changes names only (short-names.test.ts checks what it makes, by hand), so the rest must still match.
  // (Data a stand-in reader let through, that Design's would refuse, is compared as it is.)
  if (isObj(upgraded.workspaces.design)) {
    try {
      upgraded.workspaces.design = withRuledNames(upgraded.workspaces.design as unknown as DesignDocument);
    } catch {
      // not Design's data: nothing to repair
    }
  }
  // Version 3 to 4 renames the old preset names (the data opened, so it is a whole design by now).
  const v3 = upgraded.workspaces.design;
  if (isObj(v3) && v3.version === 3) upgraded.workspaces.design = withShortNames({ ...v3, version: 4 } as unknown as DesignDocument);
  // Version 4 to 5 numbers the bodies as the file showed them, and version 5 is settled as an edit would settle it:
  // a body with no number gets the next, a gone item's number goes (35e).
  const v4 = upgraded.workspaces.design;
  if (isObj(v4) && (v4.version === 4 || v4.version === 5 || v4.version === 6 || v4.version === 7 || v4.version === 8 || v4.version === 9 || v4.version === 10 || v4.version === 11 || v4.version === 12 || v4.version === 13 || v4.version === 14 || v4.version === 15 || v4.version === 16 || v4.version === 17 || v4.version === 18 || v4.version === 19 || v4.version === 20 || v4.version === 21 || v4.version === 22 || v4.version === 23 || v4.version === 24 || v4.version === 25 || v4.version === 26 || v4.version === 27 || v4.version === 28 || v4.version === 29 || v4.version === 30 || v4.version === 31 || v4.version === 32 || v4.version === 33 || v4.version === 34)) {
    // Version 5 to 6 lists bodies by body id (35ec): the eyes' and each Move's.
    // Version 4 data's sketches on faces get the world's frame for their bodies first (issue #541: nothing had Moves then).
    const v5 = v4.version === 6 || v4.version === 7 || v4.version === 8 || v4.version === 9 || v4.version === 10 || v4.version === 11 || v4.version === 12 || v4.version === 13 || v4.version === 14 || v4.version === 15 || v4.version === 16 || v4.version === 17 || v4.version === 18 || v4.version === 19 || v4.version === 20 || v4.version === 21 || v4.version === 22 || v4.version === 23 || v4.version === 24 || v4.version === 25 || v4.version === 26 || v4.version === 27 || v4.version === 28 || v4.version === 29 || v4.version === 30 || v4.version === 31 || v4.version === 32 || v4.version === 33 || v4.version === 34 ? v4 : migrateDesignV5(v4.version === 4 ? withDrawnBodies({ ...v4, version: 5 }) : { ...v4, version: 5 });
    // Version 6 to 7 names a ready-made profile's pieces with its shape (face hunt 11-01); 7 to 8 (47f), 8 to 9 (48), 9 to 10 (Extrude's operations) 10 to 11 (Duplicate) 11 to 12 (Scale, Mirror body) 12 to 13 (pieces' faces, given on their next build) 13 to 14 (circles' fits) and 14 to 15 (Combine results' edge names) change no field.
    const v6 = v5.version === 7 || v5.version === 8 || v5.version === 9 || v5.version === 10 || v5.version === 11 || v5.version === 12 || v5.version === 13 || v5.version === 14 || v5.version === 15 || v5.version === 16 || v5.version === 17 || v5.version === 18 || v5.version === 19 || v5.version === 20 || v5.version === 21 || v5.version === 22 || v5.version === 23 || v5.version === 24 || v5.version === 25 || v5.version === 26 || v5.version === 27 || v5.version === 28 || v5.version === 29 || v5.version === 30 || v5.version === 31 || v5.version === 32 || v5.version === 33 || v5.version === 34 ? v5 : withKindPieces({ ...v5, version: 7 } as unknown as DesignDocument);
    // Version 15 to 16 names an Extrude Join's piece holding only the extrude by the extrude's own id (hunt 11-08).
    const v16 = v6.version === 16 || v6.version === 17 || v6.version === 18 || v6.version === 19 || v6.version === 20 || v6.version === 21 || v6.version === 22 || v6.version === 23 || v6.version === 24 || v6.version === 25 || v6.version === 26 || v6.version === 27 || v6.version === 28 || v6.version === 29 || v6.version === 30 || v6.version === 31 || v6.version === 32 || v6.version === 33 || v6.version === 34 ? v6 : migrateDesignV15({ ...v6, version: 15 } as unknown as Record<string, unknown>);
    // Version 16 to 17 (#517), 17 to 18 (an extrude's more profiles) and 18 to 19 (SL #583 item 3: a face sketch may record
    // which way its face was drawn) change no field; 19 to 20 files each profile's kept shape under its own key (SL #632);
    // 20 to 21 (step 53a1: a symmetric extrude) changes no field; 21 to 22 marks each face sketch with a body frame as drawn
    // before (`first`, SL #707).
    const v20 = v16.version === 20 || v16.version === 21 || v16.version === 22 || v16.version === 23 || v16.version === 24 || v16.version === 25 || v16.version === 26 || v16.version === 27 || v16.version === 28 || v16.version === 29 || v16.version === 30 || v16.version === 31 || v16.version === 32 || v16.version === 33 || v16.version === 34 ? v16 : migrateDesignV19({ ...v16, version: 19 } as unknown as Record<string, unknown>);
    const v22 = v20.version === 22 || v20.version === 23 || v20.version === 24 || v20.version === 25 || v20.version === 26 || v20.version === 27 || v20.version === 28 || v20.version === 29 || v20.version === 30 || v20.version === 31 || v20.version === 32 || v20.version === 33 || v20.version === 34 ? v20 : migrateDesignV21({ ...v20, version: 21 } as unknown as Record<string, unknown>);
    // 22 to 23 (a Through all extrude), 23 to 24 (step 44a: a Chamfer) 24 to 25 (step 61: a Pattern), 25 to 26 (step 59a1: a construction) 26 to 27 (step 35h2c: a Shell) 27 to 28 (step 59a3: a construction plane used) and 28 to 29 (step 59a3b: a Pattern round a construction axis) change no field.
    // 29 to 30 marks each face sketch with a body frame as drawn before (`unbased`, SL #759 item 4).
    const v30 = v22.version === 30 || v22.version === 31 || v22.version === 32 || v22.version === 33 || v22.version === 34 ? v22 : migrateDesignV29({ ...v22, version: 30 } as unknown as Record<string, unknown>);
    // 30 to 31 (step 66b: bodies' colours) changes no field; 31 to 32 (#43) names each pin's and projection's item anew; 32 to 33 marks each
    // sketch on a Chamfer's face as drawn before (`unchamfered`, bug-reports #61). 33 to 34 (a projected line's corners, #75) changes no field.
    const v33 = v30.version === 33 || v30.version === 34 ? v30 : migrateDesignV32({ ...v30, version: 32 } as unknown as Record<string, unknown>);
    upgraded.workspaces.design = numberBodies(v30.version === 32 || v30.version === 33 || v30.version === 34 ? (v33 as unknown as DesignDocument) : withMakers(v33 as unknown as DesignDocument));
  }
  if (canonical(JSON.parse(saved)) !== canonical(upgraded)) return { kind: "saving lost or changed something the file had", detail: "" };
  return null;
}

/** The shortest text (by deleting runs of characters) that still fails the same way. */
export function shrink(text: string, kind: string, readers: readonly DataReader[] = READERS, rules: BuildRules = DESIGN_RULES): string {
  const same = (t: string) => checkText(t, readers, rules)?.kind === kind;
  let chunk = 2 ** Math.ceil(Math.log2(Math.max(1, text.length)));
  while (chunk >= 1) {
    let at = 0;
    while (at < text.length) {
      const fewer = text.slice(0, at) + text.slice(at + chunk);
      if (same(fewer)) text = fewer;
      else at += chunk;
    }
    chunk = Math.floor(chunk / 2);
  }
  return text;
}

/** The timelines an opened file can hold (25b), each of which a round must reach. */
const timelineCounts = () => ({ openedConstrained: 0, openedProjected: 0, openedGreyedByProjection: 0, openedKept: 0, openedKeptSketchThere: 0, openedSuppressed: 0, openedMarkerOnItem: 0, openedFailedExtrude: 0, openedSeveralExtrudes: 0 });

function countTimeline(design: DesignDocument, counts: ReturnType<typeof timelineCounts>) {
  const { features, marker } = design.timeline;
  const kept = Object.keys(design.kept ?? {});
  const extrudes = features.filter(isSketchExtrude);
  const building = buildingItems(design);
  const end = marker === undefined ? features.length : marker === "start" ? 0 : features.findIndex((f) => f.id === marker) + 1;
  if (design.sketches.some((s) => s.constraints.length > 0)) counts.openedConstrained++;
  if (design.sketches.some((s) => s.projected !== undefined)) counts.openedProjected++;
  if (design.sketches.some((s) => s.projected?.some((p) => features.some((f) => f.id === p.feature && f.suppressed)))) counts.openedGreyedByProjection++;
  if (kept.length > 0) counts.openedKept++;
  // A kept shape while its sketch is still there: the sketch lost its outline (open-outline).
  if (extrudes.some((f) => kept.includes(f.id) && features.some((s) => s.id === f.intent.parameters.sketch))) counts.openedKeptSketchThere++;
  if (features.some((f) => f.suppressed)) counts.openedSuppressed++;
  if (marker !== undefined && marker !== "start") counts.openedMarkerOnItem++;
  // In range and not suppressed, yet not built: its sketch is suppressed, rolled back or deleted with no kept shape.
  if (extrudes.some((f) => features.indexOf(f) < end && !f.suppressed && !building.has(f))) counts.openedFailedExtrude++;
  if (extrudes.length >= 2) counts.openedSeveralExtrudes++;
}

export interface Failure extends Problem {
  index: number;
  input: string;
}

/** One round: `cases` texts from `seed`; one shrunk failure per kind, and how the cases fell. */
export function fuzzRound(seed: bigint, cases: number, readers: readonly DataReader[] = READERS, rules: BuildRules = DESIGN_RULES) {
  const r = seeded(seed);
  const failures: Failure[] = [];
  const counts = { opened: 0, openedNoBody: 0, ...timelineCounts(), refusedInvalidJson: 0, refusedOuter: 0, refusedByReader: 0, nested: 0, proto: 0 };
  for (let index = 0; index < cases; index++) {
    const text = makeCase(r);
    if (text.includes("[[[[[[[[[[")) counts.nested++;
    if (text.includes('"__proto__"')) counts.proto++;
    const problem = checkText(text, readers, rules);
    if (problem) {
      if (!failures.some((f) => f.kind === problem.kind)) failures.push({ ...problem, index, input: shrink(text, problem.kind, readers, rules) });
      continue;
    }
    try {
      const design = projectFromJson(text, readers).workspaces.design as DesignDocument | undefined;
      counts.opened++;
      if (design && partFeature(design) === null) counts.openedNoBody++;
      if (design) countTimeline(design, counts);
    } catch (e) {
      const m = (e as Error).message;
      if (m.includes("not valid JSON")) counts.refusedInvalidJson++;
      else if (m.startsWith("can't open the ")) counts.refusedByReader++;
      else counts.refusedOuter++;
    }
  }
  return { failures, counts };
}

/** The report the nightly workflow files issues from: one "failure:" line per kind. */
export function fuzzReport(seed: bigint, cases: number, failures: readonly Failure[]): string {
  const lines = [`Project loader fuzzing, seed ${seed}, ${cases} inputs: ${failures.length} kind(s) of failure`];
  for (const f of failures) lines.push(`failure: ${f.kind} | case ${f.index} | shrunk input: input-${f.index}.json (${f.input.length} characters)`);
  return lines.join("\n") + "\n";
}

// ---- Exact numbers (.spindle plan PR 1): every double a project holds comes back to the bit.

const bitsView = new DataView(new ArrayBuffer(8));
/** The double with these 64 bits. */
export const fromBits = (bits: bigint): number => (bitsView.setBigUint64(0, bits), bitsView.getFloat64(0));
/** A double's 64 bits. */
export const toBits = (x: number): bigint => (bitsView.setFloat64(0, x), bitsView.getBigUint64(0));
const randomBits = (r: SeededRandom): bigint => (BigInt(below(r, 2 ** 32)) << 32n) | BigInt(below(r, 2 ** 32));
/** `x` moved `steps` doubles along (by its bits, so never across zero's sign here: callers stay on one side). */
const ulps = (x: number, steps: number): number => fromBits((toBits(x) + BigInt(steps)) & 0xffffffffffffffffn);

/**
 * One finite double, weighted towards the cases a writer or reader gets wrong: −0 and +0, subnormals (5e-324 and the
 * largest), the doubles either side of a power of ten (where the shortest text changes length), 17-digit values (that
 * need every digit to come back), the edges of JavaScript's layout (1e21, where it turns to "1e+21", and 1e-7, where
 * "0.000001" turns to "1e-7"), whole numbers about 2⁵³ and the largest double; otherwise any bit pattern that is not
 * NaN or an infinity.
 */
export function hardDouble(r: SeededRandom): number {
  // A step past the largest double or below zero's bits leaves the finite doubles: draw again.
  for (;;) {
    const x = hardDraw(r);
    if (Number.isFinite(x)) return x;
  }
}

function hardDraw(r: SeededRandom): number {
  const sign = r.next() < 0.5 ? 1 : -1;
  const n = r.next();
  if (n < 0.08) return r.next() < 0.7 ? -0 : 0;
  if (n < 0.2) return fromBits((r.next() < 0.5 ? 1n << 63n : 0n) | pick(r, [1n, 2n, 0xfffffffffffffn, BigInt(below(r, 2 ** 32)) * BigInt(below(r, 2 ** 20)) + 1n]));
  if (n < 0.38) return sign * ulps(Number(`1e${below(r, 632) - 323}`), below(r, 5) - 2) || 5e-324;
  if (n < 0.52) {
    const digits = `${1 + below(r, 9)}.${Array.from({ length: 16 }, () => below(r, 10)).join("")}`;
    return sign * Number(`${digits}e${below(r, 600) - 300}`);
  }
  if (n < 0.62) return sign * ulps(pick(r, [1e21, 1e-7, 1e-6, 2 ** 53, 2 ** 52, 2 ** 31, 0.1, 1, 1.7976931348623157e308]), below(r, 7) - 3);
  return fromBits(randomBits(r));
}

/** A real project (what SpindleLabs saves, Design reading it) whose numbers are hard doubles, and those numbers. */
export function numberProject(r: SeededRandom, count: number): { project: Project; numbers: number[] } {
  const numbers = Array.from({ length: count }, () => hardDouble(r));
  const made = addSketch(partDocument("box", 40, 30, 20), "XY");
  // The first half as a Design sketch's points (Design's reader opens them), the rest in data no reader looks into.
  const pairs = Math.floor(count / 4);
  const points = Array.from({ length: pairs }, (_, i) => ({ id: `point-${made.doc.nextId + i}`, x: numbers[2 * i], y: numbers[2 * i + 1] }));
  const doc = { ...made.doc, nextId: made.doc.nextId + pairs, sketches: made.doc.sketches.map((s) => (s.id === made.id ? { ...s, points: [...s.points, ...points] } : s)) };
  const rest = numbers.slice(2 * pairs);
  const p: Project = { ...emptyProject("Numbers"), workspaces: { design: doc, render: { values: rest, nested: { a: rest.slice(0, 3), "10": rest[0] ?? 1, "9": [rest[1] ?? 2] } } } };
  return { project: p, numbers };
}

/** Every number in a tree with its path, in the order a walk meets them. */
export function numbersIn(x: unknown, at = "", out: [string, number][] = []): [string, number][] {
  if (typeof x === "number") out.push([at, x]);
  else if (Array.isArray(x)) x.forEach((v, i) => numbersIn(v, `${at}[${i}]`, out));
  else if (isObj(x)) for (const k of Object.keys(x)) numbersIn(x[k], `${at}.${k}`, out);
  return out;
}

/**
 * Saves `project`, opens it and saves it again: null when every number came back identical (Object.is, so −0 stays
 * −0 and every bit of every other double stays) and the second save is the first byte for byte; otherwise what went
 * wrong. Numbers Design's reader puts there itself (a migration) are not the file's, so only paths the project had count.
 */
export function numbersRoundTrip(project: Project, readers: readonly DataReader[] = READERS): Problem | null {
  const first = guard("saving", () => projectToJson(project));
  if (isProblem(first)) return first;
  const opened = guard("opening", () => projectFromJson(first, readers));
  if (isProblem(opened)) return opened;
  const was = new Map(numbersIn(project));
  for (const [path, x] of numbersIn(opened)) {
    if (!was.has(path)) continue;
    const before = was.get(path)!;
    if (!Object.is(before, x)) return { kind: "a number changed in a save and open", detail: `${path}: ${toBits(before).toString(16)} came back ${toBits(x).toString(16)}` };
    was.delete(path);
  }
  if (was.size) return { kind: "a number was lost in a save and open", detail: [...was.keys()].slice(0, 5).join(", ") };
  const second = guard("saving again", () => projectToJson(opened));
  if (isProblem(second)) return second;
  if (second !== first) return { kind: "the second save is not the first byte for byte", detail: "" };
  return null;
}

/**
 * The lines of a number corpus for the other readers (the Python judge, the kernel's serde_json test): each
 * "<the double's 64 bits, 16 hex digits> <the writer's text for it>".
 */
export function numberCorpus(seed: bigint, count: number): string {
  const r = seeded(seed);
  const lines: string[] = [];
  for (let i = 0; i < count; i++) {
    const x = hardDouble(r);
    lines.push(`${toBits(x).toString(16).padStart(16, "0")} ${writeJson(x)}`);
  }
  return lines.join("\n") + "\n";
}

/** A valid project's text with one key put in twice in some object (sometimes spelled with an escape), the copy holding another value. */
export function withDuplicateKey(r: SeededRandom, text: string): string {
  const lines = text.split("\n");
  const keyed = lines.map((l, i) => [l, i] as const).filter(([l]) => /^\s*"(?:[^"\\]|\\.)*": /.test(l));
  if (!keyed.length) return text;
  const [line, i] = pick(r, keyed);
  const m = /^(\s*)"((?:[^"\\]|\\.)*)": /.exec(line)!;
  const key = m[2];
  // The same key written another way: its first letter as a \u escape (the same text once read).
  const spelled = r.next() < 0.3 && key.length > 0 && key[0] !== "\\" ? `\\u${key.charCodeAt(0).toString(16).padStart(4, "0")}${key.slice(1)}` : key;
  lines.splice(i, 0, `${m[1]}"${spelled}": ${pick(r, ["null", "0", "-0", '"x"', "[]", "{}", "true"])},`);
  return lines.join("\n");
}

/** One round of exact-number cases: `cases` projects of `perCase` hard doubles each, and of duplicate keys. */
export function numberRound(seed: bigint, cases: number, perCase: number, readers: readonly DataReader[] = READERS) {
  const r = seeded(seed);
  const failures: Failure[] = [];
  let doubles = 0;
  let duplicates = 0;
  for (let index = 0; index < cases; index++) {
    const { project, numbers } = numberProject(r, perCase);
    doubles += numbers.length;
    const problem = numbersRoundTrip(project, readers);
    if (problem && !failures.some((f) => f.kind === problem.kind)) failures.push({ ...problem, index, input: projectToJsonOrEmpty(project) });
    // The same project with a key twice: refused, for that key, by the loader (checkText's model says so too).
    const twice = withDuplicateKey(r, projectToJsonOrEmpty(project));
    const dup = checkText(twice, readers);
    if (duplicateKeyModel(twice) !== null) duplicates++;
    if (dup && !failures.some((f) => f.kind === dup.kind)) failures.push({ ...dup, index, input: twice });
  }
  return { failures, doubles, duplicates };
}

const projectToJsonOrEmpty = (p: Project): string => {
  try {
    return projectToJson(p);
  } catch {
    return "";
  }
};
