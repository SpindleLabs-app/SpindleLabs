// Survivors of the Design reader on main, 2026-12-04 (issue #220, red every night since 2026-11-15): the Pattern
// and Shell checks (document.ts `checkPattern`, `checkShell`), a sketch on a construction plane
// (`checkConstructSketch`), a Combine's words (`checkCombine`), a sketch's plane that is not text, the pins on a
// Pattern's copies (`pinnable`) and version 15's renaming of the words in a description (`migrateDesignV15`'s
// `ownWords`). Each test names the change to the code it catches; the mutants no file can tell apart are explained
// in packages/testing/stryker/explained.json. Every file below is made by the app's own document functions and then
// broken in one place by hand, so each refusal is the one the test names.
import { test } from "node:test";
import assert from "node:assert/strict";
import { insertCombine } from "../src/combine.ts";
import { insertConstruct } from "../src/construct.ts";
import type { ConstructAnswer } from "../src/construct-data.ts";
import { insertPreset, migrateDesignV15, partDocument, readDesignDocument, type DesignDocument } from "../src/document.ts";
import { insertMove, NO_MOVE } from "../src/move.ts";
import { insertPattern } from "../src/pattern.ts";
import { insertShell } from "../src/shell.ts";
import { addConstructSketch, addSketch, drawCircle } from "../src/sketch.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Raw = Record<string, any>;

const PLANE: ConstructAnswer = { kind: "plane", point: [0, 0, 0], normal: [0, 0, 1], near: [0, 0, 0] };
const AXIS: ConstructAnswer = { kind: "axis", point: [0, 0, 0], direction: [1, 0, 0], near: [0, 0, 0] };

const raw = (doc: DesignDocument): Raw => JSON.parse(JSON.stringify(doc));
const item = (d: Raw, id: string): Raw => d.timeline.features.find((f: Raw) => f.id === id);
const read = (d: Raw) => () => readDesignDocument(d);

/** Box 1 (feature-1) and Box 2 (feature-2), each 10 mm, apart. */
const twoBoxes = (): DesignDocument => insertPreset(partDocument("box", 10, 10, 10), "box", 10, 10, 10).doc;

/** Box 1 patterned 3 times along X, 20 mm apart (the Pattern is feature-2). */
const linear = () => insertPattern(partDocument("box", 10, 10, 10), ["body:feature-1"], { kind: "linear", direction: "X", spacing: 20, count: 3, join: false });

// ------------------------------------------------------------------------------------------------------- Pattern

test("a Pattern along a line reads back as saved, and one round an origin axis too (axis !== null => true, which refuses every Pattern with no construction axis)", () => {
  const { doc, id } = linear();
  assert.deepEqual(readDesignDocument(raw(doc)).timeline.features, doc.timeline.features);
  // Round the origin's Z axis: turnAxisItem gives null for an origin axis, so no construction is looked for.
  const round = insertPattern(partDocument("box", 10, 10, 10), ["body:feature-1"], { kind: "circular", axis: "Z", centre: [0, 0, 0], count: 4, angle: 360, join: false });
  assert.deepEqual(readDesignDocument(raw(round.doc)).timeline.features, round.doc.timeline.features);
  assert.equal(id, "feature-2");
});

test("a Pattern of a body made after it, or of something that is no body, is refused in words (the || made &&)", () => {
  // Box 2 inserted after the Pattern: its item is feature-3, after feature-2 in the timeline.
  const { doc, id } = linear();
  const later = raw(insertPreset(doc, "box", 10, 10, 10).doc);
  item(later, id).intent.parameters.bodies = ["body:feature-3"];
  item(later, id).dependsOn = ["feature-3"];
  assert.throws(read(later), { message: `Design pattern ${id} patterns body:feature-3, which is not a body made before it in the timeline` });
  // A body id of an item made before it that makes no body: a construction plane (feature-2 here, the Pattern feature-3).
  const plane = insertConstruct(partDocument("box", 10, 10, 10), "offset_plane", { plane: "XY" }, 10, PLANE);
  const p = insertPattern(plane.doc, ["body:feature-1"], { kind: "linear", direction: "X", spacing: 20, count: 3, join: false });
  const notBody = raw(p.doc);
  item(notBody, p.id).intent.parameters.bodies = [`body:${plane.id}`];
  item(notBody, p.id).dependsOn = [plane.id];
  assert.throws(read(notBody), { message: `Design pattern ${p.id} patterns body:${plane.id}, which is not a body made before it in the timeline` });
});

test("a Pattern whose body is not text names it as the reader shows it, without reading it as an id (typeof id === \"string\" => true)", () => {
  const { doc, id } = linear();
  const d = raw(doc);
  item(d, id).intent.parameters.bodies = [42];
  assert.throws(read(d), { message: `Design pattern ${id} patterns 42, which is not a body made before it in the timeline` });
});

test("a Pattern whose body is a list holding a body id is refused, though the list reads as that id as text (typeof id === \"string\" => true)", () => {
  // String(["body:feature-1"]) is "body:feature-1", so bodyItem would read a list as Box 1's body if it were asked.
  const { doc, id } = linear();
  const d = raw(doc);
  item(d, id).intent.parameters.bodies = [["body:feature-1"]];
  assert.throws(read(d), { message: `Design pattern ${id} patterns a list, which is not a body made before it in the timeline` });
});

test("a Pattern round a construction axis depends on its bodies' items, then the axis: its words name each item (\", \" => \"\" in the axis words)", () => {
  // Box 1, Box 2, Axis 1 (feature-3) along X, then the Pattern (feature-4) of both boxes round Axis 1.
  const axis = insertConstruct(twoBoxes(), "axis_along", { line: "X" }, undefined, AXIS);
  const p = insertPattern(axis.doc, ["body:feature-1", "body:feature-2"], { kind: "circular", axis: `construct:${axis.id}`, count: 4, angle: 360, join: false });
  const d = raw(p.doc);
  assert.deepEqual(item(d, p.id).dependsOn, ["feature-1", "feature-2", axis.id]);
  assert.doesNotThrow(read(raw(p.doc)));
  item(d, p.id).dependsOn = ["feature-2", "feature-1", axis.id];
  assert.throws(read(d), { message: `Design pattern ${p.id} must depend on exactly the items that made the bodies it patterns (feature-1, feature-2), in that order, then the construction it turns round (${axis.id})` });
});

test("a Pattern of more bodies than this SpindleLabs opens says which Pattern names them (`${at} names` => ``)", () => {
  // DESIGN_LIMITS.items is 5,000: 5,001 bodies is one too many, counted before any is looked at.
  const { doc, id } = linear();
  const d = raw(doc);
  item(d, id).intent.parameters.bodies = Array.from({ length: 5001 }, () => "body:feature-1");
  assert.throws(read(d), { message: `Design pattern ${id} names 5001 bodies, more than the 5000 this SpindleLabs opens` });
});

test("a Pattern depends on each body's item in order: a list right in one place and wrong in another is refused, its words naming each item (.some => .every, \", \" => \"\")", () => {
  // Box 1 and Box 2 patterned: dependsOn must be [feature-1, feature-2]. [feature-1, feature-1] is right first, wrong second.
  const p = insertPattern(twoBoxes(), ["body:feature-1", "body:feature-2"], { kind: "linear", direction: "X", spacing: 20, count: 2, join: false });
  const d = raw(p.doc);
  assert.deepEqual(item(d, p.id).dependsOn, ["feature-1", "feature-2"]);
  item(d, p.id).dependsOn = ["feature-1", "feature-1"];
  assert.throws(read(d), { message: `Design pattern ${p.id} must depend on exactly the items that made the bodies it patterns (feature-1, feature-2), in that order` });
});

test("a Pattern of two pieces of one item depends on that item once (!makers.includes(maker) => true)", () => {
  // Pattern 1 (feature-2) makes body:feature-2/piece:1 and piece:2, numbered here as a rebuild numbers them (Body 2 and
  // Body 3). Pattern 2 (feature-3) patterns both: one maker, feature-2, so its dependsOn is ["feature-2"] alone.
  const { doc, id } = linear();
  const d = raw(doc);
  d.bodies.push({ id: `body:${id}/piece:1`, number: 2 }, { id: `body:${id}/piece:2`, number: 3 });
  d.nextBody = 4;
  d.nextId = 4;
  d.timeline.features.push({
    id: "feature-3",
    intent: { type: "pattern", parameters: { bodies: [`body:${id}/piece:1`, `body:${id}/piece:2`], kind: "linear", direction: "Y", spacing: 20, count: 2, join: false }, summary: "2 of Body 2 and Body 3 in a row along Y, 20 mm apart" },
    provenance: { self: { workspace: "design", id: "feature-3", label: "Pattern 2" }, from: [{ workspace: "design", id, label: "Pattern 1" }] },
    dependsOn: [id],
    suppressed: false,
  });
  assert.deepEqual(readDesignDocument(d).timeline.features[2].dependsOn, [id]);
});

// --------------------------------------------------------------------------------------------------------- Shell

/** Box 1 shelled 1 mm with its top open (the Shell is feature-2). */
const shelled = () => insertShell(partDocument("box", 10, 10, 10), "body:feature-1", ["face:feature-1/top"], 1);

test("a Shell depends on exactly its body's item: one more item after it is refused (f.dependsOn.length !== 1 => false)", () => {
  const { doc, id } = insertShell(twoBoxes(), "body:feature-1", ["face:feature-1/top"], 1);
  const d = raw(doc);
  item(d, id).dependsOn = ["feature-1", "feature-2"];
  assert.throws(read(d), { message: `Design shell ${id} must depend on exactly the item that made the body it hollows (feature-1)` });
});

test("a Shell's open face that is \"face:\" with no item is no face's name (the || made &&)", () => {
  // "face:" is a face plane by its start, but names no item (faceFeature gives null).
  const { doc, id } = shelled();
  const d = raw(doc);
  item(d, id).intent.parameters.faces = ["face:"];
  assert.throws(read(d), { message: `Design shell ${id}'s open face face: is not a face's name` });
});

test("a Shell's wall thickness out of range is said once as its thickness, not \"its\" twice (problem.slice(\"its \".length) => problem)", () => {
  // shellThicknessProblem says "its wall thickness 0 is not from …"; the reader puts the Shell's own name before it.
  const { doc, id } = shelled();
  const d = raw(doc);
  item(d, id).intent.parameters.thickness = 0;
  assert.throws(read(d), (e: Error) => e.message.startsWith(`Design shell ${id}'s wall thickness 0 is not from `));
});

test("a Shell whose body is not text names it as the reader shows it (typeof id === \"string\" => true)", () => {
  const { doc, id } = shelled();
  const d = raw(doc);
  item(d, id).intent.parameters.body = 42;
  assert.throws(read(d), { message: `Design shell ${id} hollows 42, which is not a body made before it in the timeline` });
});

test("a Shell whose body or open face is a list holding a name is refused, though the list reads as that name as text (typeof id === \"string\" => true; typeof face !== \"string\" || !isFacePlane(face) => false)", () => {
  const body = raw(shelled().doc);
  const id = shelled().id;
  item(body, id).intent.parameters.body = ["body:feature-1"];
  assert.throws(read(body), { message: `Design shell ${id} hollows a list, which is not a body made before it in the timeline` });
  const face = raw(shelled().doc);
  item(face, id).intent.parameters.faces = [["face:feature-1/top"]];
  assert.throws(read(face), { message: `Design shell ${id}'s open face a list is not a face's name` });
});

test("a Shell of a piece of its own is refused: no item hollows a body it makes itself (there.at >= here => >)", () => {
  // body:feature-2/piece:1 listed as a piece of the Shell itself: same place in the timeline, so not made before it.
  const { doc, id } = shelled();
  const d = raw(doc);
  d.bodies.push({ id: `body:${id}/piece:1`, number: 2 });
  d.nextBody = 3;
  item(d, id).intent.parameters.body = `body:${id}/piece:1`;
  item(d, id).intent.parameters.faces = [];
  item(d, id).dependsOn = [id];
  assert.throws(read(d), { message: `Design shell ${id} hollows body:${id}/piece:1, which is not a body made before it in the timeline` });
});

test("a Shell of more open faces than this SpindleLabs opens says which Shell names them (`${at} names` => ``)", () => {
  const { doc, id } = shelled();
  const d = raw(doc);
  item(d, id).intent.parameters.faces = Array.from({ length: 5001 }, (_, k) => `face:feature-1/side:${k}`);
  assert.throws(read(d), { message: `Design shell ${id} names 5001 open faces, more than the 5000 this SpindleLabs opens` });
});

// ------------------------------------------------------------------------------------------------ Combine words

test("an Intersect whose words start another way is refused: it must start with \"Intersect\" (\"Intersect \" => \"\")", () => {
  const { doc, id } = insertCombine(twoBoxes(), "body:feature-1", ["body:feature-2"], "intersect");
  assert.doesNotThrow(read(raw(doc)));
  const d = raw(doc);
  item(d, id).intent.summary = "Join Box 1 with Box 2";
  assert.throws(read(d), { message: `Design combine ${id}'s description "Join Box 1 with Box 2" doesn't say it is a intersect: it must start with "Intersect"` });
});

// ------------------------------------------------------------------------------------ sketches on construct planes

test("a sketch on a construction plane made after it is refused (there.at > here || !isConstructItem => false)", () => {
  // Plane 1 (feature-2) then its sketch (feature-3), then the two swapped by hand: the sketch comes first.
  const plane = insertConstruct(partDocument("box", 10, 10, 10), "offset_plane", { plane: "XY" }, 10, PLANE);
  const s = addConstructSketch(plane.doc, plane.id);
  const d = raw(s.doc);
  const [a, b] = [d.timeline.features.findIndex((f: Raw) => f.id === plane.id), d.timeline.features.findIndex((f: Raw) => f.id === s.id)];
  [d.timeline.features[a], d.timeline.features[b]] = [d.timeline.features[b], d.timeline.features[a]];
  assert.throws(read(d), (e: Error) => e.message === `Design sketch ${s.id} is on "construct:${plane.id}", which is not a construction plane before it in the timeline`);
});

test("a sketch's plane that is not text, kept with a construction plane's frame, is named as the reader shows it (typeof plane === \"string\" => true)", () => {
  const plane = insertConstruct(partDocument("box", 10, 10, 10), "offset_plane", { plane: "XY" }, 10, PLANE);
  const s = addConstructSketch(plane.doc, plane.id);
  const d = raw(s.doc);
  item(d, s.id).intent.parameters.plane = { name: "XY" };
  assert.throws(read(d), { message: `Design sketch ${s.id} is on an object but keeps a construction plane's frame` });
});

// ------------------------------------------------------------------------------------------- pins on a Move and a Pattern

test("a pin holding a Combine result's name on a Move is refused, as a Move is no Combine or Shell; on a Pattern it opens, joined or not", () => {
  // Item 2 on Box 1, then a sketch whose circle's centre is pinned by a rule 5 name (a Combine result's,
  // design-edges.ts) to that item, which it depends on.
  const held = (doc: DesignDocument, id: string) => {
    const s = addSketch(doc);
    const d = raw(drawCircle(s.doc, s.id, [0, 0], 2).doc);
    const sketch = d.sketches.find((x: Raw) => x.id === s.id);
    sketch.pins = [{ point: sketch.points[0].id, kind: "endpoint", name: "design:face%3Afeature-1%2Ftop%2Bface%3Afeature-1%2Fright", feature: id }];
    item(d, s.id).dependsOn = [id];
    return { d, sketch };
  };
  const move = insertMove(partDocument("box", 10, 10, 10), ["body:feature-1"], { ...NO_MOVE, x: 5 });
  const on = held(move.doc, move.id);
  assert.throws(read(on.d), { message: `Design sketch ${on.sketch.id}'s pin on ${on.sketch.points[0].id} is on ${move.id}, which is not a solid item before it in the timeline` });
  // A joined Pattern gives such names, and its Join can be turned off afterwards: the file must still open (#43).
  const { doc, id } = linear();
  for (const join of [true, false]) {
    const { d } = held(doc, id);
    item(d, id).intent.parameters.join = join;
    assert.doesNotThrow(read(d), `join ${join}`);
  }
});

// ---------------------------------------------------------------------- version 15: a description's words renamed

/** Extrude 1 (feature-2) joining a square to Box 1: version 15 named its pieces body:feature-2/piece:k. */
const join: Raw = { id: "feature-2", intent: { type: "extrude", parameters: { sketch: "sketch-1", distance: 5, operation: "join", bodies: ["body:feature-1"] }, summary: "Extrude 1" } };
const up = (d: Raw) => migrateDesignV15(d) as Raw;

test("version 15: words naming a body that is not renamed are left as saved, though they say \"a piece of\" it (renamed(b) !== b => true)", () => {
  // body:feature-1 is Box 1's own body, never renamed, so "a piece of Box 1" in a Move's words stays as the file says.
  const move = { id: "feature-3", intent: { type: "move", parameters: { x: 1, bodies: ["body:feature-1"] }, summary: "Move a piece of Box 1" }, provenance: { from: [{ id: "feature-1", label: "Box 1" }] } };
  const u = up({ version: 15, timeline: { features: [join, move] } });
  assert.equal(u.timeline.features[1].intent.summary, "Move a piece of Box 1");
});

test("version 15: a Join's piece 1 named by an item with no label for the Join keeps its words, never failing to open (!isRecord(label) || … => false)", () => {
  // No `from` entry for feature-2: there is no label to say instead, so the words stay.
  const copy = { id: "feature-3", intent: { type: "duplicate", parameters: { body: "body:feature-2/piece:1" }, summary: "Copy of a piece of Extrude 1" }, provenance: { from: [{ id: "feature-1", label: "Box 1" }] } };
  const u = up({ version: 15, timeline: { features: [join, copy] } });
  assert.equal(u.timeline.features[1].intent.parameters.body, "body:feature-2");
  assert.equal(u.timeline.features[1].intent.summary, "Copy of a piece of Extrude 1");
});

test("version 15: the words change only when the Join is named once and its words appear once (the || made &&)", () => {
  const from = [{ id: "feature-2", label: "Extrude 1" }];
  // Named once, but the words twice: which one is piece 1 can't be told, so nothing changes.
  const twice = { id: "feature-3", intent: { type: "duplicate", parameters: { body: "body:feature-2/piece:1" }, summary: "Copy of a piece of Extrude 1 and a piece of Extrude 1" }, provenance: { from } };
  assert.equal(up({ version: 15, timeline: { features: [join, twice] } }).timeline.features[1].intent.summary, "Copy of a piece of Extrude 1 and a piece of Extrude 1");
  // The words once, but two of the Join's pieces named (piece 1 the target, piece 2 a tool): nothing changes either.
  const both = { id: "feature-3", intent: { type: "combine", parameters: { target: "body:feature-2/piece:1", tools: ["body:feature-2/piece:2"], operation: "join", keepTools: false }, summary: "Join a piece of Extrude 1 with Body 3" }, provenance: { from } };
  assert.equal(up({ version: 15, timeline: { features: [join, both] } }).timeline.features[1].intent.summary, "Join a piece of Extrude 1 with Body 3");
  // Control: named once, the words once: said as today, "Copy of Extrude 1".
  const once = { id: "feature-3", intent: { type: "duplicate", parameters: { body: "body:feature-2/piece:1" }, summary: "Copy of a piece of Extrude 1" }, provenance: { from } };
  assert.equal(up({ version: 15, timeline: { features: [join, once] } }).timeline.features[1].intent.summary, "Copy of Extrude 1");
});

test("version 15: a label that is not text is no label, so the words stay even when they hold it as text (typeof label.label !== \"string\" => false)", () => {
  const copy = { id: "feature-3", intent: { type: "duplicate", parameters: { body: "body:feature-2/piece:1" }, summary: "Copy of a piece of 5" }, provenance: { from: [{ id: "feature-2", label: 5 }] } };
  assert.equal(up({ version: 15, timeline: { features: [join, copy] } }).timeline.features[1].intent.summary, "Copy of a piece of 5");
});

test("version 15: a body named by something that is not text is not counted as the Join named again (typeof b === \"string\" => true, the filter dropped)", () => {
  // The target is piece 1; a tool is a list holding the same id, which as text bodyItem would read as feature-2. Only
  // the target counts, so the Join is named once and its words are said as today.
  const from = [{ id: "feature-2", label: "Extrude 1" }];
  const both = { id: "feature-3", intent: { type: "combine", parameters: { target: "body:feature-2/piece:1", tools: [["body:feature-2/piece:1"]], operation: "join", keepTools: false }, summary: "Join a piece of Extrude 1 with Body 3" }, provenance: { from } };
  assert.equal(up({ version: 15, timeline: { features: [join, both] } }).timeline.features[1].intent.summary, "Join Extrude 1 with Body 3");
});

test("a sketch on XY that keeps only the body a construction plane went with (`drawnOn`, no `drawn`) is refused (\"drawnOn\" => \"\", 27 Dec)", () => {
  const { doc, id } = addSketch(partDocument("box", 10, 10, 10));
  assert.equal(readDesignDocument(raw(doc)).sketches.length, 1); // control: as made, it opens
  const d = raw(doc);
  d.sketches[0].drawnOn = { body: {} };
  assert.throws(read(d), { message: `Design sketch ${id} is on "XY" but keeps a construction plane's frame` });
});
