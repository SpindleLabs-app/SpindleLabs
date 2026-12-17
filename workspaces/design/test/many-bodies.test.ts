// Colour, hide and Delete on every selected body (2026-12-10, after Select
// all; many-bodies.ts). Hand-worked documents with the expected result
// worked out from the rule's words, then seeded sets of bodies checked
// against a model (one body at a time, the way the app did it before). The
// browser's side is apps/fission/e2e/many-bodies.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { GeometryReference } from "@fission/core";
import { insertPreset, isHidden, partDocument, type DesignDocument } from "../src/document.ts";
import { colourOf, setBodyColour } from "../src/body-colour.ts";
import { bodyRows } from "../src/browser.ts";
import { insertCombine } from "../src/combine.ts";
import { insertMove, NO_MOVE } from "../src/move.ts";
import { insertDuplicates } from "../src/duplicate.ts";
import { bodyReference } from "../src/references.ts";
import { deleteItem, hideBody } from "../src/timeline-edits.ts";
import { bodiesName, bodyItems, colourBodies, deleteBodiesQuestion, deleteItems, deleteManyTarget, hideBodies, NAMED, selectedBodies } from "../src/many-bodies.ts";

const b = (n: number) => `body:feature-${n}`;
const ref = (n: number): GeometryReference => bodyReference(b(n));

/** Box 1 (feature-1), then `more` boxes: feature-2, feature-3, … each Body n. */
function boxes(more: number): DesignDocument {
  let doc = partDocument("box", 10, 10, 10);
  for (let i = 0; i < more; i++) doc = insertPreset(doc, "box", 10, 10, 10).doc;
  return doc;
}

test("selectedBodies: whole bodies once each, in selection order; faces, edges and outlines are not their bodies", () => {
  const items: GeometryReference[] = [ref(3), { kind: "face", id: "face:feature-1/top" }, ref(1), ref(3), { kind: "outline", id: "sketch-2" }, { kind: "edge", id: "edge:feature-2/front+top" }];
  assert.deepEqual(selectedBodies(items), [b(3), b(1)]);
  assert.deepEqual(selectedBodies([]), []);
  assert.deepEqual(selectedBodies([{ kind: "outline", id: b(2) }, ref(1)]), [b(1)], "only a body's kind counts, whatever its id");
  assert.equal(bodiesName(1, "Body 4"), "Body 4");
  assert.equal(bodiesName(2, "Body 4"), "2 bodies");
  assert.equal(bodiesName(91, ""), "91 bodies");
});

test("colourBodies: each body named takes the colour, the rest keep theirs; grey takes it off; a body gone is passed over", () => {
  const doc = setBodyColour(boxes(3), b(4), "#123456");
  const red = colourBodies(doc, [b(1), b(3), "body:feature-99"], "#e5484d");
  assert.deepEqual([1, 2, 3, 4].map((n) => colourOf(red, b(n))), ["#e5484d", null, "#e5484d", "#123456"]);
  const grey = colourBodies(red, [b(3), b(4)], null);
  assert.deepEqual([1, 2, 3, 4].map((n) => colourOf(grey, b(n))), ["#e5484d", null, null, null]);
  assert.equal(colourBodies(red, [b(1), b(3)], "#e5484d"), red, "nothing changes: the same document, so no undo step");
  assert.throws(() => colourBodies(doc, [b(1)], "red"), /not a colour/, "a bad colour is still an error");
});

test("hideBodies: each body named hidden (or shown); one already so, or gone, is passed over", () => {
  const doc = hideBody(boxes(3), b(2), true);
  const hid = hideBodies(doc, [b(1), b(2), b(4), "body:feature-99"], true);
  assert.deepEqual([1, 2, 3, 4].map((n) => isHidden(hid, b(n))), [true, true, false, true]);
  assert.deepEqual([1, 2, 3, 4].map((n) => isHidden(hideBodies(hid, [b(1), b(2)], false), b(n))), [false, false, false, true]);
  assert.equal(hideBodies(hid, [b(1)], true), hid);
});

test("bodyItems: each body's row item once, in timeline order; a Combine's piece is its Combine's", () => {
  const doc = boxes(3);
  assert.deepEqual(bodyItems(doc, [b(4), b(1), b(4)]), ["feature-1", "feature-4"]);
  assert.deepEqual(bodyItems(doc, [b(2)], new Set(["feature-2"])), [], "a failed item has no row");
  // Box 2 cut by Box 3 into its target's body: the Combine's result keeps Box 2's id, so its row's item is Box 2 (Combine edits, not deletes, it).
  const c = insertCombine(doc, b(2), [b(3)], "cut");
  const rows = bodyRows(c.doc);
  const ofTwo = rows.find((r) => r.body === b(2))!;
  assert.deepEqual(bodyItems(c.doc, [b(2)]), [ofTwo.feature.id]);
});

test("deleteManyTarget: two or more whole bodies, and the focus on one of them or on nothing that is an item", () => {
  const doc = boxes(3);
  const two = [ref(1), ref(3)];
  assert.deepEqual(deleteManyTarget(doc, two, undefined), ["feature-1", "feature-3"], "nothing focused");
  assert.deepEqual(deleteManyTarget(doc, two, null), ["feature-1", "feature-3"], "a folder's title or Select all focused");
  assert.deepEqual(deleteManyTarget(doc, two, "feature-3"), ["feature-1", "feature-3"], "the row last clicked focused");
  assert.equal(deleteManyTarget(doc, two, "feature-2"), null, "another item focused: its own Delete");
  assert.equal(deleteManyTarget(doc, [ref(1)], undefined), null, "one body: the one-item Delete");
  assert.equal(deleteManyTarget(doc, [ref(1), { kind: "face", id: "face:feature-3/top" }], undefined), null, "a face is not its body");
  assert.equal(deleteManyTarget(doc, [ref(1), ref(3)], undefined, new Set(["feature-1", "feature-3"])), null, "no row left to delete");
});

test("hand-worked question: names, count, what is built from them, and past NAMED the rest counted", () => {
  const doc = boxes(3); // Box 1 .. Box 4
  assert.deepEqual(deleteBodiesQuestion(doc, 2, ["feature-1", "feature-3"]), { heading: "Delete 2 bodies?", words: "2 items go: Box 1 and Box 3. Undo brings them all back.", goes: ["feature-1", "feature-3"] });
  // A Move of Box 2 and Box 4 is left with them gone: it is named as changing or failing.
  const moved = insertMove(doc, [b(2), b(4)], { ...NO_MOVE, x: 5 });
  const q = deleteBodiesQuestion(moved.doc, 2, ["feature-2", "feature-4"]);
  assert.equal(q.words, "2 items go: Box 2 and Box 4. Move 1 is built from or uses them, so it changes or fails without them. Undo brings them all back.");
  // Two pieces of one item: one item goes.
  assert.equal(deleteBodiesQuestion(doc, 2, ["feature-2"]).words, "Box 2 goes. Undo brings them all back.");
  // A Duplicate of Box 2 deleted with Box 2: built from it, but going too, so not named as left.
  const dup = insertDuplicates(doc, [b(2)]);
  const dupItem = dup.ids[0]; // its item, "Copy 1"
  assert.deepEqual(dup.doc.timeline.features.find((f) => f.id === dupItem)?.dependsOn.includes("feature-2"), true, "the copy is built from Box 2");
  assert.doesNotMatch(deleteBodiesQuestion(dup.doc, 2, ["feature-2", dupItem]).words, /built from/);
  assert.match(deleteBodiesQuestion(dup.doc, 2, ["feature-2", "feature-3"]).words, /Copy 1 is built from or uses them/);
  // Six items: all named; seven: six named and one counted.
  const names = (n: number) => deleteBodiesQuestion(boxes(n - 1), n, boxes(n - 1).timeline.features.map((f) => f.id)).words;
  assert.equal(names(NAMED), "6 items go: Box 1, Box 2, Box 3, Box 4, Box 5 and Box 6. Undo brings them all back.");
  assert.equal(names(NAMED + 1), "7 items go: Box 1, Box 2, Box 3, Box 4, Box 5, Box 6 and 1 more. Undo brings them all back.");
  // Nine boxes: six named, three counted.
  const nine = boxes(8);
  const all = nine.timeline.features.map((f) => f.id);
  assert.equal(deleteBodiesQuestion(nine, 9, all).words, `9 items go: Box 1, Box 2, Box 3, Box 4, Box 5, Box 6 and ${9 - NAMED} more. Undo brings them all back.`);
});

/** A seeded generator (mulberry32). */
function random(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const shuffled = <T>(xs: readonly T[], r: () => number) => {
  const out = [...xs];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
};

test("seeded: 150 designs of up to 12 boxes with copies and Moves; colour, hide and delete of a random set match one body at a time, in any order", () => {
  const palette = ["#e5484d", "#123456", null] as const;
  for (let seed = 1; seed <= 150; seed++) {
    const r = random(seed);
    let doc = boxes(Math.floor(r() * 12));
    // Items built from bodies: copies (their own bodies, built from the source) and Moves (no body of their own).
    for (let k = Math.floor(r() * 3); k > 0; k--) {
      const all = bodyRows(doc).map((row) => row.body);
      const pick = all.filter(() => r() < 0.3);
      if (pick.length === 0) continue;
      doc = r() < 0.5 ? insertDuplicates(doc, pick).doc : insertMove(doc, pick, { ...NO_MOVE, x: 1 + Math.floor(r() * 9) }).doc;
    }
    const ids = bodyRows(doc).map((row) => row.body);
    // Some colours and eyes to start from.
    for (const id of ids) if (r() < 0.3) doc = setBodyColour(doc, id, "#00ff00");
    for (const id of ids) if (r() < 0.2) doc = hideBody(doc, id, true);
    const set = ids.filter(() => r() < 0.5);
    const colour = palette[Math.floor(r() * palette.length)];
    const where = `seed ${seed}, ${set.length} of ${ids.length}`;
    // Colour: the model sets each in a shuffled order.
    const byOne = shuffled(set, r).reduce((d, id) => setBodyColour(d, id, colour), doc);
    const many = colourBodies(doc, set, colour);
    for (const id of ids) assert.equal(colourOf(many, id), colourOf(byOne, id), `${where}: colour of ${id}`);
    // Hide: each hidden, the rest as they were.
    const hid = hideBodies(doc, set, true);
    for (const id of ids) assert.equal(isHidden(hid, id), set.includes(id) || isHidden(doc, id), `${where}: eye of ${id}`);
    // Delete: the items gone are exactly the set's, and the same document whatever order one-by-one deletes take.
    const items = bodyItems(doc, set);
    const gone = deleteItems(doc, items);
    assert.deepEqual(gone.timeline.features.map((f) => f.id), doc.timeline.features.map((f) => f.id).filter((id) => !items.includes(id)), where);
    const oneByOne = shuffled(items, r).reduce((d, id) => deleteItem(d, id), doc);
    assert.deepEqual(gone, oneByOne, `${where}: order-free`);
    if (set.length >= 2) assert.deepEqual(deleteManyTarget(doc, set.map(bodyReference), undefined), items, where);
  }
});
