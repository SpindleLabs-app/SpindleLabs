// Journey: regressions from the step 24-25 code bug hunt (2026-10-21), in
// the real Design workspace on the real WASM kernel (design-app.ts: a real
// DOM, one undo history that mounts the workspace afresh, a viewport that
// keeps the last mesh, whose volume is worked out from its triangles).
//
// 1. Another workspace shown while a rebuild was still being answered:
//    coming back built the document again from the size boxes, so a
//    design with no body (its only body suppressed or deleted) gained a
//    new box and an undo step "Edit" nobody made.
// 2. The Extrude panel offered sketches after the rollback marker and
//    suppressed ones, said "makes a closed outline", and its OK then did
//    nothing at all (the refusal was thrown where nothing showed it).
// 3. (Daily hunt, 2026-10-23.) Design mounted again on the same project
//    (Split, then the panes swapped from the switcher) took the "made here"
//    branch and remade the document from the size boxes, so a design that
//    builds no body gained a new box at the marker, with no undo step.
//
// Run with `npm run journeys`.

import { test } from "node:test";
import assert from "node:assert/strict";
import { addFaceSketch, addSketch, deleteItem, drawRectangle, facePlane, insertPreset, moveMarker, partDocument, suppressItem, type DesignDocument } from "@fission/design";
import { app, close, typeDistance } from "./design-app.ts";

type App = Awaited<ReturnType<typeof app>>;

/** Item `id`'s menu entry clicked, without waiting for the rebuild it starts (a quick user). */
function menuNow(a: App, id: string, entry: string) {
  a.$(`[data-item="${id}"]`)!.dispatchEvent(new a.window.MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 300, clientY: 780 }) as unknown as Event);
  const button = a.$(`#row-menu-${entry}`) as HTMLButtonElement | null;
  assert.ok(button && !button.disabled, `the menu has ${entry}, on`);
  button.click();
}

/** Every undo step on the history, newest first (undone to the start). */
async function undoAll(a: App): Promise<string[]> {
  const labels: string[] = [];
  for (let label = a.history.undo(); label !== null && label !== undefined; label = a.history.undo()) {
    labels.push(label);
    await a.settle();
  }
  return labels;
}

const items = (doc: DesignDocument) => doc.timeline.features.map((f) => `${f.id}${f.suppressed ? " (suppressed)" : ""}`);

test("regression (hunt 2026-10-21): the only body suppressed, then another workspace shown before the rebuild answers: coming back adds no box and records no step", async () => {
  const a = await app(partDocument("box", 10, 10, 10));
  // 10 × 10 × 10 box: 1000 mm³ drawn before anything happens.
  assert.ok(close(a.volume(), 1000), `the box is drawn, ${a.volume()} mm³`);
  menuNow(a, "feature-1", "suppress");
  await a.away(); // asleep at once: the rebuild is answered while Design is not shown
  assert.deepEqual(items(a.doc()), ["feature-1 (suppressed)"], "the timeline holds only the suppressed box: no new item");
  // Nothing builds, so nothing is drawn: 0 mm³.
  assert.ok(close(a.volume(), 0), `nothing is drawn, ${a.volume()} mm³`);
  assert.deepEqual(await undoAll(a), ["Suppress Box 1"], "one undo step, the user's");
  assert.ok(await a.close(), "every body freed");
});

test("regression (hunt 2026-10-21): the only body deleted, then another workspace shown before the rebuild answers: the design stays empty", async () => {
  const a = await app(partDocument("cylinder", 20, 20, 10));
  menuNow(a, "feature-1", "delete"); // used by nothing, so no question
  await a.away();
  await a.settle();
  assert.deepEqual(items(a.doc()), [], "the design is empty: no preset came back");
  assert.ok(close(a.volume(), 0), `nothing is drawn, ${a.volume()} mm³`);
  assert.deepEqual(await undoAll(a), ["Delete Cylinder 1"], "one undo step, the user's");
  assert.ok(await a.close(), "every body freed");
});

test("regression (hunt 2026-10-21): with a body shown, a marker move and a quick switch away and back change nothing more", async () => {
  const a = await app(boxAndSketch());
  menuNow(a, "feature-1", "marker");
  await a.away();
  assert.deepEqual(items(a.doc()), ["feature-1", "sketch-2"]);
  assert.equal(a.doc().timeline.marker, "feature-1");
  // Only the box builds: 1000 mm³.
  assert.ok(close(a.volume(), 1000), `the box is drawn, ${a.volume()} mm³`);
  assert.deepEqual(await undoAll(a), ["Move the rollback marker"]);
  assert.ok(await a.close(), "every body freed");
});

/** The Extrude panel opened from the toolbar: the sketches it offers, its status and whether OK is on. */
async function openExtrude(a: App) {
  a.$("#extrude")!.click();
  await a.settle();
  const usable = a.$("#extrude-panel")!.dataset.usable ?? "";
  return { offered: usable === "" ? [] : usable.split(" "), status: a.$("#extrude-status")!.textContent, ok: !(a.$("#extrude-ok") as HTMLButtonElement).disabled };
}

/** A box, then Sketch 1 holding a 40 × 30 rectangle (sketch-2), nothing extruded yet. */
function boxAndSketch(): DesignDocument {
  const s = addSketch(partDocument("box", 10, 10, 10));
  return drawRectangle(s.doc, s.id, [0, 0], [40, 30]).doc;
}

test("regression (hunt 2026-10-21): a sketch after the rollback marker is not offered by Extrude, and the panel says why", async () => {
  const a = await app(moveMarker(boxAndSketch(), "feature-1"));
  const panel = await openExtrude(a);
  assert.deepEqual(panel.offered, [], "Sketch 1 comes after the marker: an extrude put in at the marker can't use it");
  assert.equal(panel.ok, false, "OK is off");
  assert.match(panel.status, /after the rollback marker/, "the status says why");
  // The marker moved past the sketch: now it is offered, and OK makes the body.
  (a.$("#extrude-cancel") as HTMLButtonElement).click();
  await a.menu("sketch-2", "marker");
  const after = await openExtrude(a);
  assert.deepEqual(after.offered, ["sketch-2"]);
  assert.equal(after.ok, false, "0 mm makes nothing yet");
  typeDistance(a, "10");
  assert.equal((a.$("#extrude-ok") as HTMLButtonElement).disabled, false, after.status);
  (a.$("#extrude-ok") as HTMLButtonElement).click();
  await a.settle();
  // The box, 10 × 10 × 10 = 1000 mm³, and the new extrude, 40 × 30 × 10 = 12000 mm³: 13000 mm³ drawn.
  assert.ok(close(a.volume(), 13000), `box and extrude drawn, ${a.volume()} mm³`);
  assert.ok(await a.close(), "every body freed");
});

test("regression (hunt 2026-10-21): a suppressed sketch is not offered by Extrude, and the panel says why", async () => {
  const a = await app(suppressItem(boxAndSketch(), "sketch-2", true));
  const panel = await openExtrude(a);
  assert.deepEqual(panel.offered, [], "Sketch 1 is suppressed: an extrude of it would only fail");
  assert.equal(panel.ok, false, "OK is off");
  assert.match(panel.status, /suppressed/, "the status says why");
  assert.ok(await a.close(), "every body freed");
});

test("regression (hunt 2026-10-21): the Extrude panel no longer says an extrude replaces the part", async () => {
  const a = await app(boxAndSketch());
  await openExtrude(a);
  assert.doesNotMatch(a.$("#extrude-panel")!.textContent ?? "", /replaces the part/);
  assert.doesNotMatch(a.$("#extrude")!.title, /replaces the part/);
  assert.ok(await a.close(), "every body freed");
});

test("regression (daily hunt 2026-10-23): Design mounted again on the same project (moved to the other pane) keeps the document as it is, and records nothing", async () => {
  const box = partDocument("box", 40, 30, 20);
  const id = box.timeline.features[0].id;
  const cases: [string, DesignDocument, number][] = [
    // 40 × 30 × 20 = 24,000 mm³ while the box builds; 0 mm³ when nothing does.
    ["the box built", box, 24000],
    ["the box suppressed", suppressItem(box, id, true), 0],
    ["the marker at the start", moveMarker(box, "start"), 0],
    ["everything deleted", deleteItem(box, id), 0],
  ];
  for (const [name, doc, volume] of cases) {
    const a = await app(doc);
    const before = a.doc();
    const undo = a.history.undoLabel();
    await a.remount();
    assert.deepEqual(a.doc(), before, `${name}: the document as it was, not remade`);
    assert.deepEqual(items(a.doc()), items(doc), `${name}: the timeline as it was`);
    assert.equal(a.doc().timeline.marker, doc.timeline.marker, `${name}: the marker where it was`);
    assert.equal(a.history.undoLabel(), undo, `${name}: no undo step`);
    assert.ok(close(a.volume(), volume), `${name}: ${volume} mm³ drawn, got ${a.volume()}`);
    assert.ok(await a.close(), `${name}: every body freed`);
  }
});

// App hunt 2026-11-04 (A, settle order): with a sketch on a face, an edit's show() waits for the kernel to settle it before
// it asks for its rebuild; a later edit whose settle needs no kernel (the face sketch deleted) asked first, and latestOnly
// took the older edit's late ask for the newest: the view showed the design from two edits ago.
const turns = async (n = 10) => {
  for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r));
};
/** Box 1 (feature-1, 40 × 30 × 20), an empty Sketch 1 on its top face (sketch-2), Box 2 (feature-3, 10 × 10 × 10). */
function faceSketchDesign(): DesignDocument {
  const fs = addFaceSketch(partDocument("box", 40, 30, 20), { plane: facePlane("feature-1", "top"), feature: "feature-1" }, { plane: { origin: [0, 0, 20], xAxis: [1, 0, 0], normal: [0, 0, 1] }, side: 1 });
  return insertPreset(drawRectangle(fs.doc, fs.id, [5, 5], [15, 15]).doc, "box", 10, 10, 10).doc;
}

test("regression (app hunt 2026-11-04): slow kernel: Suppress Box 2, Delete Sketch 1, Unsuppress Box 2: the view shows both boxes", async () => {
  const a = await app(faceSketchDesign());
  const [box1, sketch, box2] = a.doc().timeline.features.map((f) => f.id);
  // 40·30·20 + 10·10·10 = 25000.
  assert.ok(Math.abs(a.volume() - 25000) < 1e-6, `start ${a.volume()}`);
  a.hold();
  menuNow(a, box2, "suppress");
  await turns();
  menuNow(a, sketch, "delete");
  await turns();
  menuNow(a, box2, "unsuppress");
  await turns();
  await a.release();
  await a.settle();
  assert.deepEqual(a.doc().timeline.features.map((f) => [f.id, f.suppressed ?? false]), [[box1, false], [box2, false]], "the file: both boxes, unsuppressed, no sketch");
  assert.ok(Math.abs(a.volume() - 25000) < 1e-6, `the view shows ${a.volume()} mm³; the file builds 25000 (Box 2 drawn suppressed?)`);
  const bar = [...a.window.document.querySelectorAll<HTMLElement>(".timeline-bar-item")].map((li) => li.dataset.item + (li.dataset.suppressed ? "(s)" : ""));
  assert.deepEqual(bar, [box1, box2], "the bar shows the file's items");
  assert.ok(await a.close());
});

test("regression (app hunt 2026-11-04): slow kernel: from the marker at the start, End, Delete Sketch 1, Suppress Box 2: the view shows Box 1 alone", async () => {
  const start = moveMarker(faceSketchDesign(), "start");
  const a = await app(start);
  const [box1, sketch, box2] = a.doc().timeline.features.map((f) => f.id);
  assert.equal(a.volume(), 0, "nothing built before the first item");
  a.hold();
  (a.$('[data-button="end"]') as HTMLButtonElement).click();
  await turns();
  menuNow(a, sketch, "delete");
  await turns();
  menuNow(a, box2, "suppress");
  await turns();
  await a.release();
  await a.settle();
  assert.deepEqual(a.doc().timeline.features.map((f) => [f.id, f.suppressed ?? false]), [[box1, false], [box2, true]], "the file: Box 1, Box 2 suppressed, no sketch");
  assert.equal(a.doc().timeline.marker, undefined, "everything built");
  const bar = [...a.window.document.querySelectorAll<HTMLElement>(".timeline-bar-item")].map((li) => li.dataset.item + (li.dataset.suppressed ? "(s)" : ""));
  assert.deepEqual(bar, [box1, `${box2}(s)`], "the bar shows the file's items");
  // 40·30·20 = 24000 for Box 1 alone.
  assert.ok(Math.abs(a.volume() - 24000) < 1e-6, `the view shows ${a.volume()} mm³ (25000: Box 2 drawn though suppressed); the file builds 24000`);
  assert.ok(await a.close());
});
