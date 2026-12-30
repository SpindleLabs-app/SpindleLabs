// Survivors of the Design reader on main, 2026-12-30 (private bug-reports #27): the version 32 to 38 reading and its
// upgrades (document.ts `hasVersion33Fields` to `hasVersion37Fields`, `migrateDesignV32`, `migrateDesignV37`), held names
// on plain items (`holdsDesignNames`, `oldHeld`), a construction's `way` and `base`, a sketch's `drawnOn`, the pieces an
// item keeps (`checkSplits`) and an extrude up to a face (`checkEnd`). Each test names the change to the code it catches;
// the mutants no file can tell apart are explained in packages/testing/stryker/explained.json. Every file below is made
// by the app's own document functions and then changed in one place by hand, so each refusal is the one the test names.
import { test } from "node:test";
import assert from "node:assert/strict";
import { insertChamfer } from "../src/chamfer.ts";
import { insertConstruct } from "../src/construct.ts";
import type { ConstructAnswer } from "../src/construct-data.ts";
import { insertDuplicates } from "../src/duplicate.ts";
import { extrudeSketch } from "../src/extrude.ts";
import { insertPreset, migrateDesignV32, migrateDesignV37, partDocument, readDesignDocument, type DesignDocument } from "../src/document.ts";
import { insertShell } from "../src/shell.ts";
import { addConstructSketch, addSketch, drawCircle } from "../src/sketch.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Raw = Record<string, any>;

const PLANE: ConstructAnswer = { kind: "plane", point: [0, 0, 0], normal: [0, 0, 1], near: [0, 0, 0] };
const AXIS: ConstructAnswer = { kind: "axis", point: [0, 0, 0], direction: [1, 0, 0], near: [0, 0, 0] };
/** A body's own frame (face-sketch.ts `BodyFrame`): the origin's. */
const FRAME = { origin: [0, 0, 0], xAxis: [1, 0, 0], normal: [0, 0, 1] };

const raw = (doc: DesignDocument): Raw => JSON.parse(JSON.stringify(doc));
const item = (d: Raw, id: string): Raw => d.timeline.features.find((f: Raw) => f.id === id);
const read = (d: Raw) => () => readDesignDocument(d);
/** The held (design-wide) name of the edge between two faces, by their full names (design-edges.ts). */
const held = (a: string, b: string) => `design:${encodeURIComponent(`${a}+${b}`)}`;
const box = () => partDocument("box", 10, 10, 10);
const twoBoxes = () => insertPreset(box(), "box", 10, 10, 10).doc;

/** `doc` with a sketch on XY after it holding one line projected from edge `edge` of item `feature`, and then a third box. */
function projecting(doc: DesignDocument, feature: string, edge: string): { d: Raw; sketch: string; after: string; line: Raw } {
  const s = addSketch(doc);
  const later = insertPreset(s.doc, "box", 10, 10, 10);
  const d = raw(later.doc);
  const content = d.sketches.find((x: Raw) => x.id === s.id);
  content.points = [{ id: "point-50", x: 0, y: 0 }, { id: "point-51", x: 10, y: 0 }];
  content.curves = [{ id: "line-52", kind: "line", start: "point-50", end: "point-51" }];
  const line: Raw = { id: "projection-53", feature, edge, made: "line-52" };
  content.projected = [line];
  item(d, s.id).dependsOn = [feature];
  d.nextId = 60;
  return { d, sketch: s.id, after: later.id, line };
}

const NOT_ITS_NAME = (sketch: string, feature: string) => ({ message: `Design sketch ${sketch}'s projection projection-53 has a Combine result's edge name but is of ${feature}, which is not a Combine or a Duplicate, or an extrude that joins, cuts or intersects` });

// ---------------------------------------------------------------------------------------- held names on plain items

test("a line projected from a mirrored copy's edge by its held name opens (isDuplicateItem dropped from holdsDesignNames)", () => {
  const copy = insertDuplicates(box(), ["body:feature-1"], "YZ");
  const { d } = projecting(copy.doc, copy.ids[0], held("face:feature-1/right", "face:feature-1/top"));
  assert.doesNotThrow(read(d));
});

test("version 31 wrote held names on a plain item: opened when every face is of an item before the sketch (oldHeld)", () => {
  // Box 1 is feature-1, Box 2 feature-2, the sketch sketch-3, the box after it feature-4.
  const old = (a: string, b: string) => {
    const p = projecting(twoBoxes(), "feature-1", held(a, b));
    p.d.version = 31;
    return p;
  };
  assert.doesNotThrow(read(old("face:feature-2/right", "face:feature-2/top").d), "both before it");
  assert.doesNotThrow(read(old("face:feature-2/right", "face:feature-9/top").d), "one deleted since");
  const one = old("face:feature-2/right", "face:feature-4/top");
  assert.equal(one.after, "feature-4");
  assert.throws(read(one.d), NOT_ITS_NAME(one.sketch, "feature-1"), "one after it (every => some)");
  // A face of the sketch itself: at its own place, not before it (< => <=).
  const own = old("face:feature-2/right", "face:sketch-3/top");
  assert.equal(own.sketch, "sketch-3");
  assert.throws(read(own.d), NOT_ITS_NAME("sketch-3", "feature-1"));
  // A held name nobody can read ("%E0" is half a character) has no faces: refused in words (?. dropped, false => true).
  const broken = projecting(twoBoxes(), "feature-1", "design:%E0");
  broken.d.version = 31;
  assert.throws(read(broken.d), NOT_ITS_NAME(broken.sketch, "feature-1"));
  // Version 32 and later never write one: refused as before.
  const now = projecting(twoBoxes(), "feature-1", held("face:feature-2/right", "face:feature-2/top"));
  assert.throws(read(now.d), NOT_ITS_NAME(now.sketch, "feature-1"));
});

test("a line projected from a body deleted since, by its held name, opens and is held where it was (there !== undefined => true)", () => {
  const { d } = projecting(box(), "feature-40", held("face:feature-40/right", "face:feature-40/top"));
  assert.doesNotThrow(read(d));
});

test("a projected line's corners must be text (typeof n === \"string\" => true)", () => {
  const { d, sketch, line } = projecting(box(), "feature-1", "right+top");
  line.corners = ["front+right+top", "back+right+top"];
  assert.doesNotThrow(read(d));
  // A list has a length above 0 as text has.
  line.corners = [["front+right+top"], "back+right+top"];
  assert.throws(read(d), { message: `Design sketch ${sketch}'s projection projection-53 has corners that are not two different names` });
});

// ------------------------------------------------------------------------------------- names, splits, a Chamfer's sides

test("a Shell with an empty name is named Shell 1 (\"Shell\" => \"\")", () => {
  const { doc, id } = insertShell(box(), "body:feature-1", ["face:feature-1/top"], 1);
  const d = raw(doc);
  item(d, id).provenance.self.label = "";
  assert.equal(readDesignDocument(d).timeline.features[1].provenance.self.label, "Shell 1");
});

test("the pieces an item keeps: at most 5,000, each one's maker an item before it or one deleted since", () => {
  const { doc, ids } = insertDuplicates(box(), ["body:feature-1"]);
  const [id] = ids;
  const keeping = (splits: unknown) => {
    const d = raw(doc);
    d.nextId = 60;
    item(d, id).intent.parameters.splits = splits;
    return d;
  };
  const of = "body:feature-1";
  // Counted before each is looked at: 5,001 of anything is too many, 5,000 is not (and these are then no pieces).
  assert.throws(read(keeping(Array(5001).fill(null))), { message: `Design duplicate ${id} keeps 5001 pieces, more than the 5000 this SpindleLabs opens` });
  assert.throws(read(keeping(Array(5000).fill(null))), /splits hold something that is not a piece/);
  // No list at all has no length to count.
  assert.throws(read(keeping(null)), { message: `Design duplicate ${id}'s splits are not a list of pieces (left out when it has none)` });
  // A piece of an item deleted since (feature-40, under nextId 60): kept.
  assert.doesNotThrow(read(keeping([{ piece: "body:feature-40/piece:1", of }])));
  // A list holding a body's id reads as that id as text, but is no id: refused as a piece, not for its number (99 is over 60).
  assert.throws(read(keeping([{ piece: ["body:feature-99/piece:1"], of }])), { message: `Design duplicate ${id}'s splits name something, which is not a body made before it in the timeline` });
  // Text that is no body id, and a body id whose item is no id the app makes ("Feature_40").
  for (const piece of ["junk", "body:Feature_40/piece:1"]) assert.throws(read(keeping([{ piece, of }])), { message: `Design duplicate ${id}'s splits name ${JSON.stringify(piece)}, which is not a body made before it in the timeline` });
});

test("a Chamfer's sides are a face for each edge, not for one of them (every => some)", () => {
  const { doc, id } = insertChamfer(box(), "body:feature-1", [held("face:feature-1/right", "face:feature-1/top"), held("face:feature-1/left", "face:feature-1/top")], { equal: 1 });
  const d = raw(doc);
  item(d, id).intent.parameters.sides = ["face:feature-1/top", "face:feature-1/top"];
  assert.doesNotThrow(read(d));
  item(d, id).intent.parameters.sides = ["face:feature-1/top", "top"];
  assert.throws(read(d), { message: `Design chamfer ${id}'s sides are not one face's name for each of its edges` });
});

// ----------------------------------------------------------------------------- constructions, and a sketch on their plane

test("a construction's way and base: each refused in its own words", () => {
  const edge = insertConstruct(box(), "axis_along", { line: held("face:feature-1/bottom", "face:feature-1/left") }, undefined, AXIS);
  const ways = (way: unknown, on = edge) => {
    const d = raw(on.doc);
    item(d, on.id).intent.parameters.way = way;
    return d;
  };
  const way = { faces: ["face:feature-1/bottom", "face:feature-1/left"] };
  assert.doesNotThrow(read(ways(way)));
  assert.throws(read(ways({})), { message: `Design construction ${edge.id}'s line's way: it names nothing` });
  // A line that is an axis of the origin, and a construction with no line at all, have no way to run.
  const plain = insertConstruct(box(), "axis_along", { line: "X" }, undefined, AXIS);
  assert.throws(read(ways(way, plain)), { message: `Design construction ${plain.id} says which way its line runs but has no line made on an edge` });
  const offset = insertConstruct(box(), "offset_plane", { plane: "XY" }, 5, PLANE);
  assert.throws(read(ways(way, offset)), { message: `Design construction ${offset.id} says which way its line runs but has no line made on an edge` });
  const based = (base: unknown) => {
    const d = raw(offset.doc);
    item(d, offset.id).intent.parameters.base = base;
    return d;
  };
  assert.doesNotThrow(read(based({ body: FRAME })));
  assert.doesNotThrow(read(based({ body: FRAME, loose: true })));
  assert.throws(read(based({ body: FRAME, more: 1 })), { message: `Design construction ${offset.id}'s base is not a body's frame` });
  assert.throws(read(based(null)), { message: `Design construction ${offset.id}'s base is not a body's frame` });
});

test("a sketch on a construction plane records the body its plane goes with, turned against it or not", () => {
  const plane = insertConstruct(box(), "offset_plane", { plane: "XY" }, 5, PLANE);
  const s = addConstructSketch(plane.doc, plane.id);
  const on = (drawnOn: unknown, version?: number) => {
    const d = raw(s.doc);
    d.sketches[0].drawnOn = drawnOn;
    if (version !== undefined) d.version = version;
    return d;
  };
  assert.doesNotThrow(read(on({ body: FRAME })));
  assert.doesNotThrow(read(on({ body: FRAME, against: true })));
  assert.throws(read(on({ body: FRAME, against: false })), { message: `Design sketch ${s.id}'s drawnOn is not the body its plane goes with` });
  // Data from before version 35 has none, and says what it can't have, word for word.
  assert.throws(read(on({ body: FRAME }, 34)), {
    message: "Design data says version 34 but has the way a construction's line runs, the body a construction goes with, the faces a chamfer is measured along or the pieces of a body an item keeps, which version 35 brought",
  });
});

// ---------------------------------------------------------------------------------- older data with newer data's fields

/** `doc` as version `version` data whose timeline ends with an item of type `type` holding only `parameters`. */
const withItem = (version: number, type: string, parameters: Raw): Raw => {
  const d = raw(box());
  d.version = version;
  d.timeline.features.push({ id: "feature-2", intent: { type, parameters } });
  return d;
};

test("version 34 data with any one of version 35's fields is refused as such, and only on the kind of item that has it", () => {
  const says = /^Error: Design data says version 34 but has the way a construction's line runs/;
  for (const [type, key] of [["construct", "way"], ["construct", "base"], ["chamfer", "sides"], ["duplicate", "splits"], ["pattern", "splits"], ["combine", "splits"], ["extrude", "splits"]]) assert.throws(read(withItem(34, type, { [key]: 1 })), says, `${type} ${key}`);
  // On another kind of item it is no version's field: refused for what else is wrong with it, never as version 35's.
  for (const [type, key] of [["chamfer", "way"], ["construct", "sides"], ["construct", "splits"]])
    assert.throws(read(withItem(34, type, { [key]: 1 })), (e: Error) => !says.test(String(e)), `${type} ${key}`);
});

test("version 36 data: an item that is no extrude with a `to` or a `wall` isn't said to be version 37's (type === \"extrude\" => true)", () => {
  const says = /^Error: Design data says version 36 but has an extrude going up to a face/;
  for (const key of ["to", "wall"]) {
    assert.throws(read(withItem(36, "extrude", { [key]: 1 })), says);
    assert.throws(read(withItem(36, "combine", { [key]: 1 })), (e: Error) => !says.test(String(e)));
  }
});

test("version 32 and 33 data: one newer field among several is enough (some => every, version 32 not looked at)", () => {
  const kept = { points: [], curves: [] };
  const v33 = (change: (d: Raw) => void) => {
    const d = raw(addSketch(box()).doc);
    d.version = 32;
    change(d);
    return d;
  };
  const marked = { message: "Design data says version 32 but has a kept shape marked as on an origin plane or a sketch marked as drawn before version 33, which only version 33 marks" };
  assert.throws(read(v33((d) => (d.kept = { "feature-8": kept, "feature-9": { ...kept, origin: true } }))), marked);
  assert.throws(read(v33((d) => (d.sketches[0].face = { unchamfered: true }))), marked);
  const { d, line } = projecting(box(), "feature-1", "right+top");
  d.version = 33;
  d.sketches[0].projected = [{ ...line, corners: ["front+right+top", "back+right+top"] }, { ...line, id: "projection-54" }];
  assert.throws(read(d), { message: "Design data says version 33 but has a projected line naming the corners its ends are on, which version 34 brought" });
});

test("migrateDesignV32 marks the sketches with a body frame on a chamfer's face, and nothing else", () => {
  const on = (id: string, plane: string) => ({ id, intent: { type: "sketch", parameters: { plane } } });
  const timeline = { features: [on("sketch-3", "face:feature-2/chamfer:1"), on("sketch-4", "face:feature-1/top"), on("sketch-5", "face:feature-2/chamfer:2")] };
  // Without a list of sketches only the number changes (the checks after say what is wrong).
  assert.deepEqual(migrateDesignV32({ version: 32, timeline }), { version: 33, timeline });
  const face = { body: FRAME };
  // sketch-3 is on a chamfer: marked. sketch-4 is on the box's own top, sketch-5's face has no body frame, and the two
  // last are no sketches: all as they were.
  const sketches = [{ id: "sketch-3", face }, { id: "sketch-4", face }, { id: "sketch-5", face: {} }, null, "x"];
  assert.deepEqual(migrateDesignV32({ version: 32, timeline, sketches }), { version: 33, timeline, sketches: [{ id: "sketch-3", face: { body: FRAME, unchamfered: true } }, ...sketches.slice(1)] });
});

test("migrateDesignV37 without a list of sketches changes only the number", () => {
  assert.deepEqual(migrateDesignV37({ version: 37, nextId: 4 }), { version: 38, nextId: 4 });
});

// ---------------------------------------------------------------------------------------------- an extrude up to a face

test("an extrude up to a face: the face's item before it or deleted since, and what it must depend on said in words", () => {
  const s = addSketch(box());
  const x = extrudeSketch(drawCircle(s.doc, s.id, [0, 0], 2).doc, s.id, 5);
  const upTo = (to: string, dependsOn: string[], more: Raw = {}) => {
    const d = raw(x.doc);
    d.nextId = 60;
    Object.assign(item(d, x.id).intent.parameters, { to, ...more });
    item(d, x.id).dependsOn = dependsOn;
    return d;
  };
  assert.doesNotThrow(read(upTo("face:feature-1/top", [s.id, "feature-1"])));
  assert.doesNotThrow(read(upTo("face:feature-40/top", [s.id, "feature-40"])), "its item deleted since");
  assert.throws(read(upTo("face:Feature_40/top", [s.id, "Feature_40"])), { message: `Design feature ${x.id} goes up to a face of Feature_40, which is not a solid item before it in the timeline` });
  assert.throws(read(upTo("face:feature-1/top", [s.id])), { message: `Design feature ${x.id} must depend on exactly what it extrudes and the item whose face it goes up to (${s.id}, feature-1)` });
  // With an operation its list is checked with its bodies, so only the sketch missing is said here.
  assert.throws(read(upTo("face:feature-1/top", ["feature-1"], { operation: "cut", bodies: ["body:feature-1"] })), { message: `Design feature ${x.id} extrudes ${s.id} but does not depend on it` });
});
