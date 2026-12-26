import { test } from "node:test";
import assert from "node:assert/strict";
import { insertPreset, partDocument, type DesignDocument } from "../src/document.ts";
import { insertDuplicates } from "../src/duplicate.ts";
import { insertMove, NO_MOVE } from "../src/move.ts";
import { insertCombine } from "../src/combine.ts";
import { moveMarker, renameItem, suppressItem } from "../src/timeline-edits.ts";
import { addSketch } from "../src/sketch.ts";
import { extrudeSketch } from "../src/extrude.ts";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as bar from "../src/timeline-bar.ts";
import { barEdit, DOUBLE_CLICK_MS, DOUBLE_CLICK_PX, dropIndex, isDoubleClickHere, DRAG_PIXELS, isDoubleClick, isDrag, itemMenu, PHONE_TAP_PAD, stepTarget, TAP_REACH, tapPlace, timelineBarItems } from "../src/timeline-bar.ts";
import { deleteWords } from "../src/delete-ask.ts";
import { OPS, randomSteps, runBarSession, shrink } from "./timeline-bar-session.ts";

/**
 * A box (feature-1), Sketch 1 (sketch-2) and its extrude (feature-3), built
 * by the document's own edits: a new project's counter starts at 2, each
 * edit takes the next id, and with no marker each goes in last.
 */
function threeItems(): DesignDocument {
  const box = partDocument("box", 40, 30, 20);
  const sketched = addSketch(box).doc;
  return extrudeSketch(sketched, "sketch-2", 10).doc;
}
const withMarker = (doc: DesignDocument, marker: string | undefined): DesignDocument => ({ ...doc, timeline: { ...doc.timeline, marker } });

test("the bar shows every item in build order, numbered and drawn by its kind", () => {
  const { items, marker } = timelineBarItems(threeItems());
  // Worked by hand: the items are the three edits above in the order made;
  // the numbers count from 1 in build order, before each item's short name
  // (U0e), its description beside it; with no marker every item is built,
  // so the marker stands after all 3.
  assert.deepEqual(
    items.map((i) => [i.id, i.label, i.description, i.icon]),
    [
      ["feature-1", "1. Box 1", "Box: 40 × 30 × 20 mm", "box"],
      ["sketch-2", "2. Sketch 1", "Sketch 1 on the XY plane", "sketch"],
      ["feature-3", "3. Extrude 1", "Extrude Sketch 1 by 10 mm", "extrude"],
    ],
  );
  assert.equal(marker, 3);
  assert.deepEqual(items.map((i) => [i.suppressed, i.rolledBack]), [[false, false], [false, false], [false, false]]);
});

test("the marker stands after the item it names, and the items after it are rolled back", () => {
  // Marker on sketch-2, the 2nd item: 2 items come before it; only the 3rd is after it.
  const on = timelineBarItems(withMarker(threeItems(), "sketch-2"));
  assert.equal(on.marker, 2);
  assert.deepEqual(on.items.map((i) => i.rolledBack), [false, false, true]);
  // "start": nothing before it, everything rolled back.
  const start = timelineBarItems(withMarker(threeItems(), "start"));
  assert.equal(start.marker, 0);
  assert.deepEqual(start.items.map((i) => i.rolledBack), [true, true, true]);
  // On the last item: the same as no marker.
  const last = timelineBarItems(withMarker(threeItems(), "feature-3"));
  assert.equal(last.marker, 3);
  assert.deepEqual(last.items.map((i) => i.rolledBack), [false, false, false]);
});

test("a suppressed item says so, apart from where the marker is", () => {
  const doc = threeItems();
  const suppressed = { ...doc, timeline: { features: doc.timeline.features.map((f) => (f.id === "feature-1" ? { ...f, suppressed: true } : f)) } };
  const { items, marker } = timelineBarItems(suppressed);
  assert.deepEqual(items.map((i) => [i.suppressed, i.rolledBack]), [[true, false], [false, false], [false, false]]);
  assert.equal(marker, 3, "suppressing an item never moves the marker");
});

test("a kind the bar has no drawing for gets the plain one, never another kind's", () => {
  const doc = threeItems();
  const odd = { ...doc, timeline: { features: [{ ...doc.timeline.features[0], intent: { ...doc.timeline.features[0].intent, type: "loft" } }] } };
  assert.equal(timelineBarItems(odd).items[0].icon, "feature");
  // An inherited name is not a kind: "constructor" must not find Object's.
  const proto = { ...doc, timeline: { features: [{ ...doc.timeline.features[0], intent: { ...doc.timeline.features[0].intent, type: "constructor" } }] } };
  assert.equal(timelineBarItems(proto).items[0].icon, "feature");
});

test("a marker naming no item is refused by name, never drawn at the start or the end", () => {
  assert.throws(() => timelineBarItems(withMarker(threeItems(), "feature-9")), /the timeline marker "feature-9" names no item in the timeline/);
});

// ---- Step 24f2: what the bar does, hand-worked. ----

/** Three items 20 px wide with 10 px gaps, from 0: [0, 20], [30, 50], [60, 80]; their middles 10, 40 and 70. */
const ROW = [
  { left: 0, right: 20 },
  { left: 30, right: 50 },
  { left: 60, right: 80 },
];

test("a drop lands before the first item whose middle is not left of the pointer", () => {
  // Middles 10, 40, 70: the place is how many of them are left of x.
  assert.equal(dropIndex(ROW, -5), 0, "before the first item: no middle to its left");
  assert.equal(dropIndex(ROW, 9), 0, "1 px left of the first middle (10)");
  assert.equal(dropIndex(ROW, 10), 0, "exactly on a middle goes before that item");
  assert.equal(dropIndex(ROW, 11), 1, "1 px right of the first middle: after item 1");
  assert.equal(dropIndex(ROW, 25), 1, "in the gap [20, 30]: middles left of it are 10 only");
  assert.equal(dropIndex(ROW, 40), 1, "on the second middle: still before item 2");
  assert.equal(dropIndex(ROW, 41), 2);
  assert.equal(dropIndex(ROW, 71), 3, "past the last middle (70): after all three");
  assert.equal(dropIndex(ROW, 500), 3, "far past the last");
  assert.equal(dropIndex([], 10), 0, "no items: the only place is 0");
});

test("a drop in a scrolled row counts from the row's start, not the visible edge", () => {
  // Scrolled 35 px: a pointer 6 px from the visible edge is at 6 + 35 = 41 in the row, past the middle 40 → place 2.
  assert.equal(dropIndex(ROW, 6, 35), 2);
  // Without the scroll it would be at 6, before the first middle → 0: the two must differ.
  assert.equal(dropIndex(ROW, 6), 0);
  // Scrolled 30: x = 10 is at 40, exactly on item 2's middle → before it, place 1.
  assert.equal(dropIndex(ROW, 10, 30), 1);
});

test("a press is a click below DRAG_PIXELS and a drag from it, at 0.9× and 1.1×", () => {
  assert.equal(DRAG_PIXELS, 5);
  assert.equal(isDrag(0.9 * DRAG_PIXELS, 0), false, "4.5 px: a click");
  assert.equal(isDrag(1.1 * DRAG_PIXELS, 0), true, "5.5 px: a drag");
  assert.equal(isDrag(0, -1.1 * DRAG_PIXELS), true, "upwards counts the same");
  // Diagonal, worked by hand: (3, 4) is √(9 + 16) = 5 px, exactly the threshold: a drag. (2.7, 3.6) is 0.9 × that, 4.5 px: a click.
  assert.equal(isDrag(3, 4), true);
  assert.equal(isDrag(2.7, 3.6), false);
  assert.equal(isDrag(0, 0), false);
});

test("a tap near a gap's middle puts the marker there; on an item it does not, at 0.9× and 1.1× of TAP_REACH", () => {
  assert.equal(TAP_REACH, 8);
  // Gaps' middles: place 0 at the first item's left edge, 0; place 1 at (20 + 30) / 2 = 25; place 2 at 55; place 3 at the last's right edge, 80.
  assert.equal(tapPlace(ROW, 25), 1);
  assert.equal(tapPlace(ROW, 25 + 0.9 * TAP_REACH), 1, "7.2 px right of the gap's middle: still the gap");
  assert.equal(tapPlace(ROW, 25 - 0.9 * TAP_REACH), 1, "7.2 px left of it");
  assert.equal(tapPlace(ROW, 25 + 1.1 * TAP_REACH), null, "8.8 px right of it, at 33.8 on item 2: a tap on the item");
  assert.equal(tapPlace(ROW, 25 - 1.1 * TAP_REACH), null, "8.8 px left, at 16.2 on item 1");
  assert.equal(tapPlace(ROW, 0), 0, "on the first item's left edge: the start");
  assert.equal(tapPlace(ROW, 80 + 0.9 * TAP_REACH), 3, "just past the last: the end");
  assert.equal(tapPlace(ROW, 40), null, "the middle of item 2, 15 px from both gaps");
  // Scrolled 30 px: x = 25 is at 55 in the row, the middle of the gap before item 3.
  assert.equal(tapPlace(ROW, 25, 30), 2);
  assert.equal(tapPlace([], 0), null, "no items: nothing to put the marker between");
});

test("at phone width an item's whole 40 px tap area picks it, at 0.9× and 1.1× of PHONE_TAP_PAD", () => {
  assert.equal(PHONE_TAP_PAD, 8);
  // The phone's layout, worked by hand from timeline-bar.css: 24 px items 32 px apart from 24 px in, so items at
  // [24, 48], [80, 104], [136, 160]; each takes 8 px either side ([16, 56], [72, 112], [128, 168]), 24 + 16 = 40 across.
  const phone = [{ left: 24, right: 48 }, { left: 80, right: 104 }, { left: 136, right: 160 }];
  const P = PHONE_TAP_PAD;
  // Gap 1's middle is (48 + 80) / 2 = 64; the row between the two areas is [56, 72], TAP_REACH (8) either side of it.
  assert.equal(tapPlace(phone, 64, 0, P), 1);
  assert.equal(tapPlace(phone, 48 + 1.1 * P, 0, P), 1, "56.8: past item 1's area, 7.2 from the middle: the gap");
  assert.equal(tapPlace(phone, 48 + 0.9 * P, 0, P), null, "55.2: inside item 1's area: the item's");
  assert.equal(tapPlace(phone, 80 - 0.9 * P, 0, P), null, "72.8: inside item 2's area");
  assert.equal(tapPlace(phone, 80 - 1.1 * P, 0, P), 1, "71.2: just before it, the gap");
  // The ends: without the pad a tap 7.2 px inside the last item, at 152.8, is within TAP_REACH of its right
  // edge 160 and goes to the end; with it the tap is the item's.
  assert.equal(tapPlace(phone, 160 - 0.9 * TAP_REACH), 3, "no pad: the old end, on the item");
  assert.equal(tapPlace(phone, 160 - 0.9 * TAP_REACH, 0, P), null, "pad: the last item's");
  assert.equal(tapPlace(phone, 160 + 0.9 * P, 0, P), null, "167.2: inside its area");
  assert.equal(tapPlace(phone, 160 + 1.1 * P, 0, P), 3, "168.8: past its area: the end");
  assert.equal(tapPlace(phone, 300, 0, P), 3, "anywhere past the last area is the end (no pad: 140 px from it, nothing)");
  assert.equal(tapPlace(phone, 300), null);
  assert.equal(tapPlace(phone, 24 - 1.1 * P, 0, P), 0, "15.2: before the first area: the start");
  assert.equal(tapPlace(phone, 24 - 0.9 * P, 0, P), null, "16.8: inside it");
  // Scrolled 100 px: x = 36 is 136 in the row, item 3's left edge: the item's.
  assert.equal(tapPlace(phone, 36, 100, P), null);
  assert.equal(tapPlace(phone, 75, 100, P), 3, "175 in the row: past the last area");
});

test("seeded: with the pad a tap is an item's exactly when it lands in that item's area, else as without, ends unbounded", () => {
  // seed 20261102, a small linear congruential generator so the run replays.
  let state = 20261102;
  const r = () => ((state = (state * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let s = 0; s < 2000; s++) {
    const n = 1 + Math.floor(r() * 6);
    const pad = 1 + Math.floor(r() * 10);
    const edges: { left: number; right: number }[] = [];
    let x = Math.floor(r() * 30);
    for (let i = 0; i < n; i++) {
      const w = 10 + Math.floor(r() * 30);
      edges.push({ left: x, right: x + w });
      x += w + Math.floor(r() * 50);
    }
    const scroll = Math.floor(r() * 40);
    const tx = r() * (x + 80) - 20 - scroll;
    const at = tx + scroll;
    const got = tapPlace(edges, tx, scroll, pad);
    const inArea = edges.some((e) => at >= e.left - pad && at <= e.right + pad);
    // The model, written out again: an area is its item's; before the first area the start, past the last the end;
    // between two areas the plain rule (gap middle within TAP_REACH).
    const want = inArea ? null : at < edges[0].left ? 0 : at > edges[n - 1].right ? n : tapPlace(edges, tx, scroll);
    assert.equal(got, want, `seed 20261102 case ${s}: ${JSON.stringify({ edges, tx, scroll, pad })}`);
  }
});

test("a tap between two close gaps goes to the nearer", () => {
  // Two 10 px items with 2 px gaps: [0, 10], [12, 22]. Gaps at 0, 11 and 22; x = 6 is 6 from 0 and 5 from 11 → place 1.
  const tight = [{ left: 0, right: 10 }, { left: 12, right: 22 }];
  assert.equal(tapPlace(tight, 6), 1);
  assert.equal(tapPlace(tight, 5), 0, "5 from 0, 6 from 11");
});

test("the playback buttons: start, back, forward and end, held at either end", () => {
  // 3 items, marker after the 2nd (place 2).
  assert.deepEqual((["start", "back", "forward", "end"] as const).map((b) => stepTarget(b, 2, 3)), [0, 1, 3, 3]);
  assert.equal(stepTarget("back", 0, 3), 0, "back from the start stays at the start, never -1");
  assert.equal(stepTarget("forward", 3, 3), 3, "forward from the end stays at the end");
  assert.equal(stepTarget("end", 3, 3), 3, "end with no marker (place 3 of 3) is where it is");
  assert.deepEqual((["start", "back", "forward", "end"] as const).map((b) => stepTarget(b, 0, 0)), [0, 0, 0, 0], "an empty timeline");
});

test("each item's menu: the marker here, suppress or unsuppress, delete, and why one is off", () => {
  const doc = threeItems();
  // No marker: it stands after feature-3, so "Go back to this step" on feature-3 is off.
  const offs = (id: string, editing: string | null = null) => itemMenu(doc, id, editing).map((e) => [e.label, e.off]);
  // A solid feature's menu opens with Edit feature (25a2), never off: it only opens the feature's sizes.
  // Rename (U0e2) is always on but for the sketch being edited.
  assert.deepEqual(offs("feature-3"), [["Edit sizes", null], ["Go back to this step", "You are at this step already"], ["Turn off", null], ["Rename", null], ["Delete", null]]);
  assert.deepEqual(offs("feature-1"), [["Edit sizes", null], ["Go back to this step", null], ["Turn off", null], ["Rename", null], ["Delete", null]]);
  // Editing Sketch 1 (sketch-2): its own suppress, rename and delete are off; the marker on feature-1 would put Sketch 1 after it.
  const busy = "Sketch 1 is being edited: finish the sketch first";
  assert.deepEqual(offs("sketch-2", "sketch-2"), [["Edit Sketch", "Sketch 1 is open: you are editing it"], ["Pick a new face", busy], ["Go back to this step", null], ["Turn off", busy], ["Rename", busy], ["Delete", busy]]);
  assert.deepEqual(offs("feature-3", "sketch-2")[3], ["Rename", null], "another item can be renamed while a sketch is open");
  assert.deepEqual(offs("feature-1", "sketch-2")[0], ["Edit sizes", null], "editing a sketch leaves Edit feature on: opening it finishes the sketch");
  assert.deepEqual(offs("feature-1", "sketch-2")[1], ["Go back to this step", "The marker can't go before Sketch 1 while it is being edited: finish the sketch first"]);
  assert.deepEqual(offs("feature-3", "sketch-2")[2], ["Turn off", null], "other items' entries stay on");
  // An item after the marker is gone forward to, not back.
  assert.deepEqual(itemMenu(moveMarker(doc, "feature-1"), "feature-3")[1], { action: "marker", label: "Go forward to this step", off: null });
  // A suppressed item offers Turn on instead.
  const sup = { ...doc, timeline: { features: doc.timeline.features.map((f) => (f.id === "feature-1" ? { ...f, suppressed: true } : f)) } };
  assert.deepEqual(itemMenu(sup, "feature-1").map((e) => e.action), ["edit", "marker", "unsuppress", "rename", "delete"]);
  assert.throws(() => itemMenu(doc, "feature-9"), /there is no item feature-9 in the timeline/);
});

test("Pick a new face (bug-reports #44): on every sketch, one greyed by a suppressed item too, off while it is suppressed or after the marker; no solid has it", () => {
  const doc = threeItems();
  const off = (d: DesignDocument, id: string) => itemMenu(d, id).find((e) => e.action === "new-face")?.off;
  assert.equal(off(doc, "sketch-2"), null);
  assert.equal(off(doc, "feature-1"), undefined);
  assert.equal(off(suppressItem(doc, "sketch-2", true), "sketch-2"), "Sketch 1 is turned off: turn it on first");
  assert.equal(off(moveMarker(doc, "feature-1"), "sketch-2"), "Sketch 1 is after the marker: move the marker past it first");
  assert.equal(off(moveMarker(doc, "sketch-2"), "sketch-2"), null);
  // On a face of the box, which is suppressed: a new face is the way out.
  const held = suppressItem({ ...doc, timeline: { features: doc.timeline.features.map((f) => (f.id === "sketch-2" ? { ...f, dependsOn: ["feature-1"] } : f)) } }, "feature-1", true);
  assert.equal(off(held, "sketch-2"), null);
  assert.deepEqual(barEdit(doc, { kind: "menu", id: "sketch-2", action: "new-face" }), { kind: "new-face", id: "sketch-2" });
});

test("a menu choice, button or drag becomes the 24e edit with its undo step's name", () => {
  const doc = threeItems();
  // Turn off Sketch 1: one edit, "Turn off Sketch 1"; the extrude built from it is then greyed by it (26e, Q3), not red.
  const s = barEdit(doc, { kind: "menu", id: "sketch-2", action: "suppress" });
  assert.equal(s.kind, "edit");
  if (s.kind !== "edit") return;
  assert.equal(s.step, "Turn off Sketch 1");
  assert.deepEqual(timelineBarItems(s.doc).items.map((i) => [i.suppressed, i.failed, i.greyed]), [[false, false, null], [true, false, null], [false, false, "Sketch 1"]]);
  const u = barEdit(s.doc, { kind: "menu", id: "sketch-2", action: "unsuppress" });
  assert.deepEqual(u.kind === "edit" && [u.step, timelineBarItems(u.doc).items[2].failed], ["Turn on Sketch 1", false]);
  // Move the marker onto the box: place 1, the marker names feature-1, the other two rolled back (greyed, not red).
  const m = barEdit(doc, { kind: "menu", id: "feature-1", action: "marker" });
  assert.ok(m.kind === "edit");
  assert.equal(m.step, "Go to another step");
  assert.equal(m.doc.timeline.marker, "feature-1");
  assert.deepEqual(timelineBarItems(m.doc).items.map((i) => [i.rolledBack, i.failed]), [[false, false], [true, false], [true, false]]);
  // The buttons from there: forward to place 2 (sketch-2), end leaves the marker out (everything built), start is "start".
  const f = barEdit(m.doc, { kind: "button", button: "forward" });
  assert.equal(f.kind === "edit" && f.doc.timeline.marker, "sketch-2");
  const e = barEdit(m.doc, { kind: "button", button: "end" });
  assert.ok(e.kind === "edit" && e.doc.timeline.marker === undefined && !("marker" in e.doc.timeline));
  const st = barEdit(m.doc, { kind: "button", button: "start" });
  assert.equal(st.kind === "edit" && st.doc.timeline.marker, "start");
  // Back from the start, forward from the end, the marker dropped where it is: nothing to record.
  assert.deepEqual(barEdit(st.kind === "edit" ? st.doc : doc, { kind: "button", button: "back" }), { kind: "none" });
  assert.deepEqual(barEdit(doc, { kind: "button", button: "forward" }), { kind: "none" });
  assert.deepEqual(barEdit(doc, { kind: "marker", place: 3 }), { kind: "none" });
  // A marker on the last item is the same place as no marker: dropping it at the end records nothing.
  assert.deepEqual(barEdit(withMarker(doc, "feature-3"), { kind: "marker", place: 3 }), { kind: "none" });
});

test("an item dropped at a place: before or after itself is nothing, a place it can't go is refused with the reorder's message", () => {
  const doc = threeItems(); // feature-1 (box), sketch-2 (Sketch 1), feature-3 (Extrude 1 of it)
  // The box (index 0) dropped at place 0 or 1 is where it is.
  assert.deepEqual(barEdit(doc, { kind: "item", id: "feature-1", place: 0 }), { kind: "none" });
  assert.deepEqual(barEdit(doc, { kind: "item", id: "feature-1", place: 1 }), { kind: "none" });
  // The box dropped at place 3 (past the last): to place 2 of the new order, so the order is sketch-2, feature-3, feature-1.
  const end = barEdit(doc, { kind: "item", id: "feature-1", place: 3 });
  assert.ok(end.kind === "edit");
  assert.equal(end.step, "Move Box 1 in the timeline");
  assert.deepEqual(end.doc.timeline.features.map((f) => f.id), ["sketch-2", "feature-3", "feature-1"]);
  // The box dropped at place 2 (between the sketch and its extrude): new order sketch-2, feature-1, feature-3.
  const mid = barEdit(doc, { kind: "item", id: "feature-1", place: 2 });
  assert.deepEqual(mid.kind === "edit" && mid.doc.timeline.features.map((f) => f.id), ["sketch-2", "feature-1", "feature-3"]);
  // The extrude dropped at place 0, before its own sketch: refused, nothing recorded.
  assert.deepEqual(barEdit(doc, { kind: "item", id: "feature-3", place: 0 }), { kind: "refused", message: "Extrude 1 can't go before Sketch 1: it is built from Sketch 1" });
  // The sketch dropped past its extrude.
  assert.deepEqual(barEdit(doc, { kind: "item", id: "sketch-2", place: 3 }), { kind: "refused", message: "Sketch 1 can't go after Extrude 1: Extrude 1 is built from it" });
  // With the marker on the box, Sketch 1 and its extrude are rolled back. The marker stays in its gap (changed on
  // purpose, owner's decision 2026-11-04: it used to go with the box and build Sketch 1): the box was first, so the
  // gap is at the start, and the box dropped at place 2 (after Sketch 1) is rolled back with the other two.
  const past = barEdit(withMarker(doc, "feature-1"), { kind: "item", id: "feature-1", place: 2 });
  assert.deepEqual(past.kind === "edit" && timelineBarItems(past.doc).items.map((i) => [i.id, i.rolledBack]), [["sketch-2", true], ["feature-1", true], ["feature-3", true]]);
  assert.throws(() => barEdit(doc, { kind: "item", id: "feature-1", place: 4 }), /can't go to place 4 of 3 items/);
  assert.throws(() => barEdit(doc, { kind: "item", id: "feature-1", place: 1.5 }), /can't go to place 1.5 of 3 items/);
  assert.throws(() => barEdit(doc, { kind: "marker", place: -1 }), /the marker can't go to place -1 of 3 items/);
});

test("a move that would roll back the sketch being edited is refused", () => {
  const words = "The marker can't go before Sketch 1 while it is being edited: finish the sketch first";
  // The marker on Extrude 1 (place 3) while Sketch 1 (index 1) is edited.
  const doc = withMarker(threeItems(), "feature-3");
  // To the start (place 0) or after the box (place 1): Sketch 1's index 1 is not before either place, so it would be rolled back.
  assert.deepEqual(barEdit(doc, { kind: "button", button: "start" }, "sketch-2"), { kind: "refused", message: words });
  assert.deepEqual(barEdit(doc, { kind: "marker", place: 1 }, "sketch-2"), { kind: "refused", message: words });
  // Back one, to place 2 (just after Sketch 1): allowed.
  const back = barEdit(doc, { kind: "button", button: "back" }, "sketch-2");
  assert.equal(back.kind === "edit" && back.doc.timeline.marker, "sketch-2");
  // A second box (feature-4) last, the marker on it. Dropping that box first (place 0) leaves the marker in its gap, on
  // Extrude 1, the item before the box (changed on purpose, owner's decision 2026-11-04: it used to go with the box to
  // index 0 and roll everything else back): everything still builds, so the drop is allowed even while Sketch 1 is edited.
  const four = withMarker(insertPreset(threeItems(), "box", 10, 10, 10).doc, "feature-4");
  const free = barEdit(four, { kind: "item", id: "feature-4", place: 0 }, "sketch-2");
  assert.deepEqual(free.kind === "edit" && timelineBarItems(free.doc).items.map((i) => [i.id, i.rolledBack]), [["feature-4", false], ["feature-1", false], ["sketch-2", false], ["feature-3", false]]);
  // Sketch 1 first (Sketch 1, box, Extrude 1), the marker on Sketch 1 (place 1). Sketch 1 itself dropped after the box
  // (place 2) leaves the marker in its gap, now at the start: Sketch 1 would be rolled back, refused while it is edited.
  const first = barEdit(threeItems(), { kind: "item", id: "sketch-2", place: 0 });
  assert.ok(first.kind === "edit");
  assert.deepEqual(barEdit(withMarker(first.doc, "sketch-2"), { kind: "item", id: "sketch-2", place: 2 }, "sketch-2"), { kind: "refused", message: words });
  // The marker on Sketch 1 itself: the box dropped after it (place 2) goes after the marker, rolled back; Sketch 1 stays built.
  const r = barEdit(withMarker(threeItems(), "sketch-2"), { kind: "item", id: "feature-1", place: 2 }, "sketch-2");
  assert.deepEqual(r.kind === "edit" && timelineBarItems(r.doc).items.map((i) => [i.id, i.rolledBack]), [["sketch-2", false], ["feature-1", true], ["feature-3", true]]);
});

test("a delete names its undo step, and asks first exactly when something is built from the item", () => {
  const doc = threeItems();
  const sketch = barEdit(doc, { kind: "menu", id: "sketch-2", action: "delete" });
  assert.ok(sketch.kind === "delete");
  assert.equal(sketch.step, "Delete Sketch 1");
  assert.equal(sketch.ask, true, "Extrude 1 is built from Sketch 1");
  // The same answer as 24e4's box: it has a question exactly when the bar says to ask.
  assert.notEqual(deleteWords(doc, sketch.doc, "sketch-2"), null);
  // The extrude left with no sketch and no kept shape (the app settles one through planDelete) can't build: red.
  assert.deepEqual(timelineBarItems(sketch.doc).items.map((i) => [i.id, i.failed]), [["feature-1", false], ["feature-3", true]]);
  const box = barEdit(doc, { kind: "menu", id: "feature-1", action: "delete" });
  assert.deepEqual(box.kind === "delete" && [box.step, box.ask, deleteWords(doc, box.doc, "feature-1")], ["Delete Box 1", false, null]);
  // The item being edited can't be deleted or suppressed from the bar.
  assert.deepEqual(barEdit(doc, { kind: "menu", id: "sketch-2", action: "delete" }, "sketch-2"), { kind: "refused", message: "Sketch 1 is being edited: finish the sketch first" });
  assert.deepEqual(barEdit(doc, { kind: "menu", id: "sketch-2", action: "suppress" }, "sketch-2"), { kind: "refused", message: "Sketch 1 is being edited: finish the sketch first" });
  assert.deepEqual(barEdit(doc, { kind: "menu", id: "feature-3", action: "marker" }), { kind: "refused", message: "You are at this step already" });
  assert.deepEqual(barEdit(doc, { kind: "menu", id: "feature-1", action: "unsuppress" }), { kind: "refused", message: "Box 1 has no unsuppress in its menu" });
});

test("an item failed in the rebuild is red, unless it is rolled back or suppressed", () => {
  const doc = threeItems();
  const failed = new Set(["feature-3"]);
  assert.deepEqual(timelineBarItems(doc, failed).items.map((i) => i.failed), [false, false, true]);
  assert.deepEqual(timelineBarItems(withMarker(doc, "sketch-2"), failed).items.map((i) => i.failed), [false, false, false], "rolled back: greyed, not red");
  const sup = { ...doc, timeline: { features: doc.timeline.features.map((f) => (f.id === "feature-3" ? { ...f, suppressed: true } : f)) } };
  assert.deepEqual(timelineBarItems(sup, failed).items.map((i) => i.failed), [false, false, false], "suppressed: crossed out, not red");
});

// ---- Seeded sessions against the plain model (test plan point 2). ----

const SESSION_SEEDS = 12;
const SESSION_STEPS = 150;
const REGRESSIONS = new URL("./regressions/timeline-bar/", import.meta.url);

test(`seeded: ${SESSION_SEEDS} sessions × ${SESSION_STEPS} steps through the bar match the plain model`, () => {
  const base = Number(process.env.FISSION_SEED ?? 241);
  const seen = new Set<string>();
  for (let seed = base; seed < base + SESSION_SEEDS; seed++) {
    const steps = randomSteps(seed, SESSION_STEPS);
    const failure = runBarSession(bar, steps);
    if (failure) {
      const small = shrink(bar, steps);
      mkdirSync(REGRESSIONS, { recursive: true });
      const file = new URL(`seed-${seed}.json`, REGRESSIONS);
      writeFileSync(file, JSON.stringify({ seed, failure: runBarSession(bar, small)?.message, steps: small }, null, 1) + "\n");
      assert.fail(`seed ${seed} (FISSION_SEED=${seed} replays it), saved shrunk to ${small.length} steps in ${fileURLToPath(file)}: ${failure.message}`);
    }
    for (const s of steps) seen.add(s.op);
  }
  // Every kind of step was tried.
  assert.deepEqual([...seen].sort(), [...OPS].sort());
});

test("hand-worked (25a3): a sketch's menu opens with Edit Sketch, off for the sketch already open, a suppressed one and one after the marker", () => {
  // Box (feature-1), Sketch 1 (sketch-2), Extrude 1 (feature-3) of it; no marker, so everything is built.
  const doc = threeItems();
  assert.deepEqual(itemMenu(doc, "sketch-2")[0], { action: "edit-sketch", label: "Edit Sketch", off: null });
  // Open, it answers with the sketch to open; nothing is recorded (no document in the answer).
  assert.deepEqual(barEdit(doc, { kind: "menu", id: "sketch-2", action: "edit-sketch" }), { kind: "sketch", id: "sketch-2" });
  // Another sketch being edited leaves it on: opening it finishes that one first.
  const two = addSketch(doc).doc; // Sketch 2 (sketch-4), last
  assert.deepEqual(barEdit(two, { kind: "menu", id: "sketch-2", action: "edit-sketch" }, "sketch-4"), { kind: "sketch", id: "sketch-2" });
  // Already open: off with why, and refused with the same words.
  assert.deepEqual(barEdit(doc, { kind: "menu", id: "sketch-2", action: "edit-sketch" }, "sketch-2"), { kind: "refused", message: "Sketch 1 is open: you are editing it" });
  // Suppressed: drawn in, nothing it builds would show, so it is unsuppressed first.
  const sup = { ...doc, timeline: { ...doc.timeline, features: doc.timeline.features.map((f) => (f.id === "sketch-2" ? { ...f, suppressed: true } : f)) } };
  assert.deepEqual(itemMenu(sup, "sketch-2")[0].off, "Sketch 1 is turned off: turn it on first");
  // After the marker: the marker after the box (place 1) puts Sketch 1 (place 1, counted from 0) after it, so opening it would edit a sketch that is rolled back.
  const rolled = withMarker(doc, "feature-1");
  assert.deepEqual(barEdit(rolled, { kind: "menu", id: "sketch-2", action: "edit-sketch" }), { kind: "refused", message: "Sketch 1 is after the marker: move the marker past it first" });
  // The marker just after Sketch 1 (place 2) leaves it built: on. At the start (place 0): off.
  assert.equal(itemMenu(withMarker(doc, "sketch-2"), "sketch-2")[0].off, null);
  assert.equal(itemMenu(withMarker(doc, "start"), "sketch-2")[0].off, "Sketch 1 is after the marker: move the marker past it first");
  // A solid has no Edit Sketch, a sketch no Edit feature: each refused in the bar's words.
  assert.deepEqual(barEdit(doc, { kind: "menu", id: "feature-3", action: "edit-sketch" }), { kind: "refused", message: "Extrude 1 has no edit-sketch in its menu" });
  assert.deepEqual(barEdit(doc, { kind: "menu", id: "sketch-2", action: "edit" }), { kind: "refused", message: "Sketch 1 has no edit in its menu" });
});

test("hand-worked (25a3): a double-click is two clicks on one item at most DOUBLE_CLICK_MS apart; 0.9× of it counts, 1.1× doesn't", () => {
  // 500 ms, the usual desktop setting: 450 ms apart is a double-click, 550 ms two single clicks.
  assert.equal(DOUBLE_CLICK_MS, 500);
  const first = { id: "sketch-2", at: 1000 };
  assert.equal(isDoubleClick(first, "sketch-2", 1000 + 0.9 * DOUBLE_CLICK_MS), true);
  assert.equal(isDoubleClick(first, "sketch-2", 1000 + DOUBLE_CLICK_MS), true, "the limit itself counts");
  assert.equal(isDoubleClick(first, "sketch-2", 1000 + 1.1 * DOUBLE_CLICK_MS), false);
  // Another item, no click before, or a clock that went back: never.
  assert.equal(isDoubleClick(first, "feature-3", 1100), false);
  assert.equal(isDoubleClick(undefined, "sketch-2", 1100), false);
  assert.equal(isDoubleClick(first, "sketch-2", 999), false);
  assert.equal(isDoubleClick(first, "sketch-2", 1000), true, "two clicks in the same instant");
});

test("hand-worked: a double-click's second click that lands on the item's own ⋯ counts only at the first click's place (clumsy hunt 2026-11-04)", () => {
  // Pick Box 1, then double-click Cylinder 1: the first click picks it, the bar redraws, Box 1's ⋯ goes and Cylinder 1's
  // comes, Cylinder 1 slides about 30 px left, and the second click, at the same screen point, lands on its new ⋯. That
  // click is the double-click (Edit Cylinder 1), not a press of ⋯ (its menu). A real press of ⋯ after picking the item
  // is somewhere else on the screen than the click that picked it.
  assert.equal(DOUBLE_CLICK_PX, 4);
  const first = { id: "feature-2", at: 1000, x: 182, y: 770 };
  assert.equal(isDoubleClickHere(first, "feature-2", 1200, 182, 770), true, "the same point");
  // At 0.9× the reach in each direction, still the same place; at 1.1×, another place.
  assert.equal(isDoubleClickHere(first, "feature-2", 1200, 182 + 0.9 * DOUBLE_CLICK_PX, 770 - 0.9 * DOUBLE_CLICK_PX), true);
  assert.equal(isDoubleClickHere(first, "feature-2", 1200, 182 + 1.1 * DOUBLE_CLICK_PX, 770), false);
  assert.equal(isDoubleClickHere(first, "feature-2", 1200, 182, 770 - 1.1 * DOUBLE_CLICK_PX), false);
  // The time and the item rules are isDoubleClick's: too late, or another item's ⋯, is no double-click.
  assert.equal(isDoubleClickHere(first, "feature-2", 1000 + 1.1 * DOUBLE_CLICK_MS, 182, 770), false);
  assert.equal(isDoubleClickHere(first, "feature-3", 1200, 182, 770), false);
  // A click kept without its place (a keyboard's Enter has none) never makes one here.
  assert.equal(isDoubleClickHere({ id: "feature-2", at: 1000 }, "feature-2", 1200, 182, 770), false);
});

test("seeded: the sessions reach every outcome: nothing, Edit feature opening, each edit, a delete that asks and one that doesn't, and each refusal", () => {
  // A recording bar: the real one, noting each outcome's kind and words.
  const seen = new Set<string>();
  const spy: typeof bar = {
    ...bar,
    barEdit: (d, a, e) => {
      const r = bar.barEdit(d, a, e);
      seen.add(r.kind === "edit" ? r.step.split(" ").slice(0, 2).join(" ") : r.kind === "delete" ? `delete-${r.ask}` : r.kind === "open" ? "open" : r.kind === "sketch" ? "sketch" : r.kind === "rename" ? "rename" : r.kind === "refused" ? (["at this step already", " while it is being edited", "is being edited", "can't go before", "can't go after", "you are editing it", "turn it on first", "move the marker past it"].find((w) => r.message.includes(w)) ?? r.message) : "none");
      return r;
    },
  };
  // U0e2: Rename's box opened, and what the name typed into it did: saved, its own already, and each refusal.
  const renamed = new Set<string>();
  for (let seed = 241; seed < 241 + SESSION_SEEDS; seed++) assert.equal(runBarSession(spy, randomSteps(seed, SESSION_STEPS), (o) => renamed.add(o)), null);
  for (const want of ["edit", "none", "empty", "too-long", "control", "taken"]) assert.ok(renamed.has(want), `no session's rename reached "${want}"; reached: ${[...renamed].join(", ")}`);
  for (const want of ["none", "open", "sketch", "rename", "Go to", "Turn off", "Turn on", "delete-true", "delete-false", "at this step already", " while it is being edited", "is being edited", "can't go before", "can't go after", "you are editing it", "turn it on first", "move the marker past it"])
    assert.ok(seen.has(want), `no session reached "${want}"; reached: ${[...seen].join(", ")}`);
});

test("saved failing sessions replay clean", () => {
  if (!existsSync(REGRESSIONS)) return;
  for (const name of readdirSync(REGRESSIONS).filter((n) => n.endsWith(".json"))) {
    const { steps } = JSON.parse(readFileSync(new URL(name, REGRESSIONS), "utf8"));
    assert.equal(runBarSession(bar, steps)?.message ?? null, null, name);
  }
});

// #505: a failed row says why, in the rebuild's own words.
test("hand-worked: a failed item carries the rebuild's reason, only while it is failed", () => {
  const doc = threeItems();
  const failed = new Set(["feature-3"]);
  const reasons = new Map([["feature-3", "The bodies don't overlap, so they have nothing in common."], ["feature-1", "left over"]]);
  const items = timelineBarItems(doc, failed, new Map(), (s) => s, reasons).items;
  // Worked by hand: only feature-3 is failed and has words, so only it carries them; feature-1 has words but built.
  assert.deepEqual(items.map((i) => i.reason), [null, null, "The bodies don't overlap, so they have nothing in common."]);
  // Rolled back: greyed, not red, so no reason either.
  assert.equal(timelineBarItems(withMarker(doc, "sketch-2"), failed, new Map(), (s) => s, reasons).items[2].reason, null);
  // Failed with no words known (the data's own failure): no reason, still failed.
  const bare = timelineBarItems(doc, failed).items[2];
  assert.deepEqual([bare.failed, bare.reason], [true, null]);
});

// Timeline and rebuild hunt 2026-11-11 (E2): Edit feature was on for every item that is not a sketch, so a Copy's or a
// Mirror's led to "Copy 1 is a sketch: it has no sizes to edit" after shutting whatever tool was open.
test("Edit feature is off for a Copy and a Mirror, which have nothing of their own to edit, with words true of the item; on for every item with an editor", () => {
  // Box 1 (feature-1), Box 2 (feature-2), Copy 1 of Box 1 (feature-3), Mirror 1 of Box 1 across YZ (feature-4),
  // Move 1 of Box 1 (feature-5), Scale 1 of Box 2 (feature-6), Combine 1 joining Box 2 into Box 1 (feature-7).
  let doc = insertPreset(partDocument("box", 40, 30, 20), "box", 10, 10, 10).doc;
  doc = insertDuplicates(doc, ["body:feature-1"]).doc;
  doc = insertDuplicates(doc, ["body:feature-1"], "YZ").doc;
  doc = insertMove(doc, ["body:feature-1"], { ...NO_MOVE, x: 5 }).doc;
  doc = insertMove(doc, ["body:feature-2"], { ...NO_MOVE, scale: 2 }, "scale").doc;
  doc = insertCombine(doc, "body:feature-1", ["body:feature-2"], "join").doc;
  assert.deepEqual(doc.timeline.features.map((f) => f.provenance.self.label), ["Box 1", "Box 2", "Copy 1", "Mirror 1", "Move 1", "Scale 1", "Combine 1"]);
  const edit = (d: DesignDocument, id: string) => itemMenu(d, id)[0];
  const copyOff = "Copy 1 is a copy of Box 1: it follows that body and has nothing of its own to edit";
  const mirrorOff = "Mirror 1 is a mirror image of Box 1: it follows that body and has nothing of its own to edit";
  assert.deepEqual(edit(doc, "feature-3"), { action: "edit", label: "Edit sizes", off: copyOff });
  assert.deepEqual(edit(doc, "feature-4"), { action: "edit", label: "Edit sizes", off: mirrorOff });
  // Chosen anyway (a double-click runs the entry): refused in the same words, nothing opened.
  assert.deepEqual(barEdit(doc, { kind: "menu", id: "feature-3", action: "edit" }), { kind: "refused", message: copyOff });
  assert.deepEqual(barEdit(doc, { kind: "menu", id: "feature-4", action: "edit" }), { kind: "refused", message: mirrorOff });
  // The rest of a Copy's menu is as any item's.
  assert.deepEqual(itemMenu(doc, "feature-3").slice(1).map((e) => [e.action, e.off]), [["marker", null], ["suppress", null], ["rename", null], ["delete", null]]);
  // Every item with an editor keeps Edit feature on: a solid's sizes, a Move's and a Scale's panel, a Combine's.
  const combine = doc.timeline.features.find((f) => f.intent.type === "combine")!.id;
  for (const id of ["feature-1", "feature-2", "feature-5", "feature-6", "feature-7"]) {
    assert.deepEqual(edit(doc, id), { action: "edit", label: id === combine ? "Edit Combine" : "Edit sizes", off: null }, id);
    assert.deepEqual(barEdit(doc, { kind: "menu", id, action: "edit" }), { kind: "open", id });
  }
  // The words name the body by its name now, and the copy by its own.
  const plate = renameItem(doc, "feature-1", "Plate");
  assert.ok("doc" in plate);
  const spare = renameItem(plate.doc, "feature-3", "Spare");
  assert.ok("doc" in spare);
  assert.equal(edit(spare.doc, "feature-3").off, "Spare is a copy of Plate: it follows that body and has nothing of its own to edit");
});
