// Select all bodies and the browser rows' clicks (Ben, 2026-12-10: the robot
// arm example has 91 bodies and no way to pick them all; Ctrl-click adds a
// row, Shift-click adds it and every row between). Hand-worked cases with
// the working shown, then seeded clicks against a model written from the
// rule's words alone (a list of what is selected, as a person would tick it).
// The browser's side (the keys, the All button, 1280 and 375 px) is checked
// in apps/fission/e2e/select-all.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { GeometryReference } from "@fission/core";
import { insertPreset, partDocument, type DesignDocument } from "../src/document.ts";
import { hideRow } from "../src/timeline-edits.ts";
import { bodyReference } from "../src/references.ts";
import { allBodies, clickedSelection, liveAnchor } from "../src/select-all.ts";
import { clickKind } from "../src/select-keys.ts";
import { DESIGN_SHORTCUTS } from "../src/shortcuts.ts";
import { EYE_FOLDERS } from "../src/document.ts";

const body = (n: number): GeometryReference => bodyReference(`body:feature-${n}`);
const ids = (items: readonly GeometryReference[]) => items.map((r) => r.id);

/** Box 1 (feature-1), then `more` boxes (feature-2, feature-3, …): Body 1 to Body more + 1. */
function boxes(more: number): DesignDocument {
  let doc = partDocument("box", 10, 10, 10);
  for (let i = 0; i < more; i++) doc = insertPreset(doc, "box", 10, 10, 10).doc;
  return doc;
}

test("clickKind: plain selects only, Ctrl or Cmd toggles, Shift (alone or with Ctrl or Cmd) adds a range; Alt alone is plain", () => {
  const keys = (shiftKey: boolean, ctrlKey: boolean, metaKey: boolean) => ({ shiftKey, ctrlKey, metaKey });
  assert.equal(clickKind(keys(false, false, false)), "only");
  assert.equal(clickKind(keys(false, true, false)), "toggle");
  assert.equal(clickKind(keys(false, false, true)), "toggle", "Cmd on a Mac");
  assert.equal(clickKind(keys(true, false, false)), "range", "Shift was a toggle before 2026-12-10");
  assert.equal(clickKind(keys(true, true, false)), "range");
  assert.equal(clickKind(keys(true, false, true)), "range");
  assert.equal(clickKind({ ...keys(false, false, false), altKey: true } as never), "only");
});

test("hand-worked: five rows, click 2, Ctrl-click 4, Shift-click 5, Shift-click 1", () => {
  const rows = [1, 2, 3, 4, 5].map(body);
  // Click Body 2: only it, and it is where a range starts.
  let c = clickedSelection([], body(2), "only", rows, null);
  assert.deepEqual(ids(c.items), ["body:feature-2"]);
  // Ctrl-click Body 4: added beside it; the range now starts at 4.
  c = clickedSelection(c.items, body(4), "toggle", rows, c.anchor);
  assert.deepEqual(ids(c.items), ["body:feature-2", "body:feature-4"]);
  assert.equal(c.anchor?.id, "body:feature-4");
  // Shift-click Body 5: rows 4..5, 4 already in, so 5 is added; the anchor stays at 4.
  c = clickedSelection(c.items, body(5), "range", rows, c.anchor);
  assert.deepEqual(ids(c.items), ["body:feature-2", "body:feature-4", "body:feature-5"]);
  assert.equal(c.anchor?.id, "body:feature-4");
  // Shift-click Body 1: rows 1..4 upwards from the anchor; 1 and 3 are new, added in list order; nothing taken out.
  c = clickedSelection(c.items, body(1), "range", rows, c.anchor);
  assert.deepEqual(ids(c.items), ["body:feature-2", "body:feature-4", "body:feature-5", "body:feature-1", "body:feature-3"]);
  // Ctrl-click Body 4 again: taken out, and the range starts there.
  c = clickedSelection(c.items, body(4), "toggle", rows, c.anchor);
  assert.deepEqual(ids(c.items), ["body:feature-2", "body:feature-5", "body:feature-1", "body:feature-3"]);
  // Shift-click Body 5: a range from Body 4, Ctrl-clicked out (a file list's way): 4 and 5, so 4 comes back.
  c = clickedSelection(c.items, body(5), "range", rows, c.anchor);
  assert.deepEqual(ids(c.items), ["body:feature-2", "body:feature-5", "body:feature-1", "body:feature-3", "body:feature-4"]);
  assert.equal(c.anchor?.id, "body:feature-4");
  // A plain click replaces it all.
  c = clickedSelection(c.items, body(3), "only", rows, c.anchor);
  assert.deepEqual(ids(c.items), ["body:feature-3"]);
});

test("Shift with no anchor, or an anchor in another list (a Timeline row, then a Bodies row), adds only the row", () => {
  const rows = [1, 2, 3].map(body);
  assert.deepEqual(ids(clickedSelection([], body(3), "range", rows, null).items), ["body:feature-3"]);
  assert.deepEqual(ids(clickedSelection([body(3), body(1)], body(3), "range", rows, null).items), ["body:feature-3", "body:feature-1"], "one already selected stays, once");
  const sketch: GeometryReference = { kind: "outline", id: "sketch-9" };
  const c = clickedSelection([sketch], body(3), "range", rows, sketch);
  assert.deepEqual(ids(c.items), ["sketch-9", "body:feature-3"]);
  assert.equal(c.anchor?.id, "body:feature-3", "the next Shift-click ranges from it");
  // The same row twice in a list (the Timeline's row and its Body row both select a body) is added once.
  const twice = [body(1), body(2), body(1), body(3)];
  assert.deepEqual(ids(clickedSelection([body(1)], body(3), "range", twice, body(1)).items), ["body:feature-1", "body:feature-2", "body:feature-3"]);
  // …also when it is not selected yet: rows 2, 1, 3, 1, 4 ranged from 2 to 4 add 1, 3 and 4, each once.
  const again = [body(2), body(1), body(3), body(1), body(4)];
  assert.deepEqual(ids(clickedSelection([body(2)], body(4), "range", again, body(2)).items), ["body:feature-2", "body:feature-1", "body:feature-3", "body:feature-4"]);
  // A row not in the list given (never so from a click; a list redrawn meanwhile) adds only itself and starts the next range.
  const outside = clickedSelection([body(1)], body(9), "range", rows, body(1));
  assert.deepEqual(ids(outside.items), ["body:feature-1", "body:feature-9"]);
  assert.equal(outside.anchor?.id, "body:feature-9");
});

test("liveAnchor: the anchor holds only while the selection is what the rows' clicks left, item for item", () => {
  const left = [body(1), body(3)];
  assert.equal(liveAnchor(body(3), left, [body(1), body(3)])?.id, "body:feature-3");
  assert.equal(liveAnchor(body(3), left, []), null, "Escape");
  assert.equal(liveAnchor(body(3), left, [body(1)]), null, "an item dropped (a rebuild, a pick in the view)");
  assert.equal(liveAnchor(body(3), left, [body(1), body(3), body(4)]), null, "a Shift-click in the view added one");
  assert.equal(liveAnchor(body(3), left, [body(1), body(2)]), null, "same length, another item");
  assert.equal(liveAnchor(body(3), left, [body(1), { kind: "face", id: "body:feature-3" }]), null, "same id, another kind");
  assert.equal(liveAnchor(body(3), null, [body(1), body(3)]), null, "no row clicked yet");
  assert.equal(liveAnchor(null, left, left), null);
});

test("allBodies: every Bodies row that selects, in order; hidden bodies, the shut Bodies folder and failed items are left out", () => {
  const doc = boxes(3); // Body 1 to Body 4: feature-1 .. feature-4
  const four = ids(allBodies(doc));
  assert.equal(four.length, 4);
  assert.deepEqual(four, [...four].sort((a, b) => Number(a.split("-")[1]) - Number(b.split("-")[1])), "in the list's order");
  const hidden = hideRow(doc, four[1], true);
  assert.deepEqual(ids(allBodies(hidden)), [four[0], four[2], four[3]], "Body 2 hidden: its row selects nothing");
  assert.deepEqual(ids(allBodies(hideRow(doc, EYE_FOLDERS.bodies, true))), [], "the Bodies folder shut");
  const failedItem = four[2].slice("body:".length);
  assert.deepEqual(ids(allBodies(doc, new Set([failedItem]))), [four[0], four[1], four[3]], "a failed item has no Body row");
  assert.deepEqual(ids(allBodies(partDocument("box", 10, 10, 10))), [four[0]]);
});

test("Ctrl+A (Cmd+A) is Design's Select all bodies; no other Design key takes it", () => {
  const taken = DESIGN_SHORTCUTS.filter((s) => s.keys === "Mod+A");
  assert.deepEqual(taken.map((s) => s.id), ["select-all-bodies"]);
  assert.notEqual(taken[0].inText, true, "in a text box Ctrl+A selects the box's words");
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

test("seeded: 200 sessions of 40 clicks agree with a model written from the rule's words", () => {
  for (let seed = 1; seed <= 200; seed++) {
    const r = random(seed);
    const n = 1 + Math.floor(r() * 12);
    const rows = Array.from({ length: n }, (_, i) => body(i + 1));
    let items: GeometryReference[] = [];
    let anchor: GeometryReference | null = null;
    let left: GeometryReference[] | null = null;
    // The model: the selected row numbers in the order they were ticked, and the row last clicked without Shift.
    let ticked: number[] = [];
    let from: number | null = null;
    for (let step = 0; step < 40; step++) {
      const at = Math.floor(r() * n);
      const kind = (["only", "toggle", "range"] as const)[Math.floor(r() * 3)];
      if (r() < 0.05) {
        items = []; // Escape: the next Shift-click has no anchor
        ticked = [];
        from = null;
      }
      const c = clickedSelection(items, rows[at], kind, rows, liveAnchor(anchor, left, items));
      if (kind === "only") {
        ticked = [at];
        from = at;
      } else if (kind === "toggle") {
        ticked = ticked.includes(at) ? ticked.filter((t) => t !== at) : [...ticked, at];
        from = at;
      } else if (from === null) {
        if (!ticked.includes(at)) ticked.push(at);
        from = at;
      } else {
        for (let i = Math.min(from, at); i <= Math.max(from, at); i++) if (!ticked.includes(i)) ticked.push(i);
      }
      const where = `seed ${seed}, click ${step} (${kind} row ${at})`;
      assert.deepEqual(ids(c.items), ticked.map((t) => rows[t].id), where);
      assert.equal(c.anchor?.id ?? null, from === null ? null : rows[from].id, where);
      assert.equal(new Set(ids(c.items)).size, c.items.length, `${where}: nothing twice`);
      items = c.items;
      anchor = c.anchor;
      left = c.items;
    }
  }
});
