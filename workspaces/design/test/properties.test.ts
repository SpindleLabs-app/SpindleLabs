import { test } from "node:test";
import assert from "node:assert/strict";
import { outline } from "../src/profiles.ts";
import type { BodyView, Feature } from "@fission/core";
import { parameterRows, propertiesPanel, sizeRefusal, WORDS_EVENT } from "../src/properties.ts";

/** Each row as "label" when shown, null when hidden, in width/depth/height order. */
const rows = (shape: Parameters<typeof parameterRows>[0]) => parameterRows(shape).map((r) => (r.shown ? r.label : null));

test("each shape's size inputs and their labels", () => {
  // From what each kernel call takes: a box is width × depth × height; a
  // cylinder is a diameter and a height (no depth); a sphere only a
  // diameter; an extruded outline has width and depth for its outline and
  // a distance to extrude, so its third input is "Extrude by".
  assert.deepEqual(rows("box"), ["Width", "Depth", "Height"]);
  assert.deepEqual(rows("cylinder"), ["Diameter", null, "Height"]);
  assert.deepEqual(rows("sphere"), ["Diameter", null, null]);
  assert.deepEqual(rows("l-bracket"), ["Width", "Depth", "Extrude by"]);
});

const { Window } = await import("happy-dom");

/** A fresh panel in a real DOM (happy-dom stands in for the browser). */
function panel() {
  const doc = new Window().document as unknown as Document;
  const slot = doc.createElement("aside");
  doc.body.append(slot);
  const p = propertiesPanel(slot);
  const $ = (id: string) => slot.querySelector<HTMLElement>(`#${id}`)!;
  return { p, $, slot };
}

test("U0b: new words the user must see tell the slot (so a folded panel opens); a problem is marked on the slot", () => {
  const { p, slot } = panel();
  let told = 0;
  slot.addEventListener(WORDS_EVENT, () => told++);
  p.showActionNote("", false);
  assert.equal(told, 0, "clearing the note says nothing");
  p.showActionNote("Too big for an accurate STL", true);
  assert.equal(told, 1, "an action's note");
  p.showError("Extrude 1 can't be built");
  assert.equal(told, 2, "a new error");
  p.showError("Extrude 1 can't be built");
  assert.equal(told, 2, "the same error shown again by the next rebuild is not new");
  assert.equal(slot.hasAttribute("data-problem"), true, "an error is a problem");
  p.showError("");
  assert.equal(slot.hasAttribute("data-problem"), false, "built again: no problem");
  p.showWarning("Extrude 1 is built from its kept shape");
  assert.equal(slot.hasAttribute("data-problem"), true, "a kept shape's warning is one too");
  assert.equal(told, 2, "a warning stays in the folded panel, marked on its button, without opening it");
  p.showWarning("");
  assert.equal(slot.hasAttribute("data-problem"), false);
});

const view = (errors: string[] = []): BodyView => ({
  mesh: { positions: [], normals: [], indices: [], triangle_faces: [], edge_lines: [], edge_line_edges: [] },
  volume: 24000,
  area: 5200,
  vertices: 8,
  edges: 12,
  faces: 6,
  errors,
});

test("the panel labels and hides the size rows for the shape", () => {
  const { p, $ } = panel();
  assert.deepEqual(p.inputs.map((i) => i.el.id), ["width", "depth", "height"]);
  p.setShape("sphere");
  assert.equal($("width-label").textContent, "Diameter");
  assert.equal($("depth-row").hidden, true);
  assert.equal($("height-row").hidden, true);
  p.setShape("slot");
  assert.equal($("width-label").textContent, "Width");
  assert.equal($("height-label").textContent, "Extrude by");
  assert.equal($("depth-row").hidden, false);
  assert.equal($("height-row").hidden, false);
});

test("the panel shows the body's numbers, its intent and provenance", () => {
  const { p, $ } = panel();
  const feature: Feature = {
    id: "feature-1",
    intent: { type: "box", parameters: {}, summary: "Box: 40 × 30 × 20 mm" },
    provenance: { self: { workspace: "design", id: "feature-1", label: "Box" }, from: [] },
    dependsOn: [],
    suppressed: false,
  };
  p.showFeature(feature);
  assert.equal($("intent").textContent, "Box: 40 × 30 × 20 mm");
  assert.notEqual($("provenance").textContent, "…");
  // A 40 × 30 × 20 box: volume 40·30·20 = 24,000 mm³; area 2(40·30 + 40·20 + 30·20) = 5,200 mm²; 6 faces, 12 edges, 8 corners.
  p.showError("old message");
  p.showBody(view(), "Body 2");
  assert.equal($("body-heading").textContent, "Body 2");
  assert.equal($("volume").textContent, "24,000 mm³");
  assert.equal($("area").textContent, "5,200 mm²");
  assert.equal($("topology").textContent, "6 faces, 12 edges, 8 corners");
  assert.equal($("status").textContent, "Solid checked, no problems");
  assert.equal($("status").className, "ok");
  // Showing another body's numbers (a selection change) leaves the rebuild's error line to the rebuild.
  assert.equal($("error").textContent, "old message");
  p.showError("");
  assert.equal($("error").textContent, "", "a rebuild that built clears the last error");
  assert.equal($("body-problems").textContent, "");
  p.showBody(view(["edge 3 is off face 2"]), "Body 1");
  assert.equal($("body-heading").textContent, "Body 1");
  assert.equal($("status").textContent, "1 problem found in this solid");
  assert.equal($("status").className, "bad");
  assert.equal($("body-problems").textContent, "edge 3 is off face 2");
  p.showBody(view(), "Body 2");
  assert.equal($("body-problems").textContent, "", "a valid body lists no problems");
});

test("stale numbers are dimmed, and said in words only when the rebuild failed", () => {
  const { p, $ } = panel();
  p.markStale(true, false);
  assert.equal($("stats").dataset.stale, "true");
  assert.equal($("stats").classList.contains("stale"), true);
  assert.equal($("stale-note").hidden, true);
  p.markStale(true, true);
  assert.equal($("stale-note").hidden, false);
  p.markStale(false, true);
  assert.equal($("stats").dataset.stale, "false");
  assert.equal($("stats").classList.contains("stale"), false);
  assert.equal($("stale-note").hidden, true);
});

test("the action note shows a warning in red and clears", () => {
  const { p, $ } = panel();
  p.showActionNote("rounded by 2 µm", true);
  assert.equal($("action-note").textContent, "rounded by 2 µm");
  assert.equal($("action-note").className, "bad");
  p.showActionNote("", false);
  assert.equal($("action-note").textContent, "");
  assert.equal($("action-note").className, "");
});

test("a passing note (a refusal) goes away after 20 s or when the tool it names closes; a sticky warning stays", () => {
  const { p, $ } = panel();
  const real = globalThis.setTimeout;
  const timers: { f: () => void; ms: number }[] = [];
  (globalThis as { setTimeout: unknown }).setTimeout = ((f: () => void, ms: number) => (timers.push({ f, ms }), timers.length)) as unknown;
  try {
    p.showActionNote("Sketch is still open", true, true);
    assert.equal($("action-note").textContent, "Sketch is still open");
    assert.equal(timers.at(-1)!.ms, 20_000);
    p.clearPassingNote(); // the sketch was cancelled
    assert.equal($("action-note").textContent, "");
    assert.equal($("action-note").className, "");
    p.showActionNote("Sketch is still open", true, true);
    timers.at(-1)!.f(); // 20 s later
    assert.equal($("action-note").textContent, "");
    p.showActionNote("Too big for an accurate STL", true); // a warning the person must read
    p.clearPassingNote();
    assert.equal($("action-note").textContent, "Too big for an accurate STL", "a sticky note is not a passing one");
    // An old timer must not wipe a newer note.
    p.showActionNote("first", true, true);
    const old = timers.at(-1)!;
    p.showActionNote("second", false);
    old.f();
    assert.equal($("action-note").textContent, "second");
  } finally {
    (globalThis as { setTimeout: unknown }).setTimeout = real;
  }
});

test("the selection's verbs are buttons that run their action; none hides the row", () => {
  const { p, $ } = panel();
  assert.equal($("selection-actions").hidden, true);
  const ran: string[] = [];
  p.showActions([{ id: "design.download-stl", label: "Download STL", title: "Download the body" }], (id) => ran.push(id));
  const buttons = [...$("selection-actions").querySelectorAll("button")];
  assert.equal($("selection-actions").hidden, false);
  assert.deepEqual(buttons.map((b) => [b.textContent, b.dataset.action, b.title]), [["Download STL", "design.download-stl", "Download the body"]]);
  buttons[0].click();
  assert.deepEqual(ran, ["design.download-stl"]);
  p.showActions([], () => {});
  assert.equal($("selection-actions").hidden, true);
  assert.equal($("selection-actions").childElementCount, 0);
});

test("the selection note shows what a rebuild dropped and hides when empty", () => {
  const { p, $ } = panel();
  assert.equal($("selection-note").hidden, true);
  p.showSelectionNote("Taken out of the selection: Face 1.");
  assert.equal($("selection-note").hidden, false);
  assert.equal($("selection-note").textContent, "Taken out of the selection: Face 1.");
  p.showSelectionNote("");
  assert.equal($("selection-note").hidden, true);
});

// Downstream chips (X4b): the section is hidden until there is a chip,
// each redraw replaces the chips (never piles them up), and a click hands
// the chip's workspace to onOpen.
test("the Downstream section: hidden with no chips, one button per chip, a click opens its workspace", () => {
  const { p, $ } = panel();
  const chip = (id: string, value: string | undefined) => ({ id, label: "Print", value, state: "fresh" as const, preview: "", target: "slice", targetName: "Slice" });
  const opened: string[] = [];
  const shown = () => [...$("downstream-chips").querySelectorAll<HTMLElement>("button")].map((b) => b.textContent);
  assert.equal($("downstream").hidden, true, "hidden before anything is shown");
  p.showDownstream([], (t) => opened.push(t));
  assert.equal($("downstream").hidden, true);
  p.showDownstream([chip("slice.print", "2 h 14 m · 38 g")], (t) => opened.push(t));
  assert.equal($("downstream").hidden, false);
  assert.deepEqual(shown(), ["Print: 2 h 14 m · 38 g"]);
  p.showDownstream([chip("slice.print", "2 h 20 m · 40 g")], (t) => opened.push(t));
  assert.deepEqual(shown(), ["Print: 2 h 20 m · 40 g"], "redrawn, not added to");
  $("downstream-chips").querySelector<HTMLElement>("button")!.click();
  assert.deepEqual(opened, ["slice"]);
  p.showDownstream([], (t) => opened.push(t));
  assert.equal($("downstream").hidden, true, "hidden again when the last chip goes");
  assert.deepEqual(shown(), []);
});

// #505: the panel says why the selected item failed, in visible text (a phone has no tooltips).
test("the panel shows why the selected item failed, and clears it", () => {
  const { p, $ } = panel();
  assert.equal($("feature-failure").hidden, true);
  p.showFeatureFailure("Box 2 doesn't reach Body 1.");
  assert.equal($("feature-failure").hidden, false);
  assert.equal($("feature-failure").textContent, "Couldn't be made: Box 2 doesn't reach Body 1.");
  // With the step's name, as the title can be another shape's; never twice.
  p.showFeatureFailure("it is too thin.", "Box 2");
  assert.equal($("feature-failure").textContent, "Box 2 couldn't be made: it is too thin.");
  p.showFeatureFailure("Box 2 can't be made: it is too thin.", "Box 2");
  assert.equal($("feature-failure").textContent, "Box 2 can't be made: it is too thin.");
  p.showFeatureFailure("");
  assert.equal($("feature-failure").hidden, true);
  assert.equal($("feature-failure").textContent, "");
});

test("a star's sizes say they are its circle's, with the size it really measures at 50", () => {
  const { p, $ } = panel();
  p.setShape("star", "star");
  assert.equal($("star-note").hidden, false);
  const ring = outline("star", 50, 50).outer;
  assert.ok("path" in ring);
  const across = [0, 1].map((k) => ring.path.corners.filter((_, i) => i % 2 === k)).map((v) => (Math.max(...v) - Math.min(...v)).toFixed(2));
  assert.equal($("star-note").textContent!.match(/at 50, (.*)\.$/)![1], across.join(" × "));
  assert.deepEqual(across, ["45.23", "47.55"], "25 + 25 cos 36° by 50 sin 72°");
  // The smaller of the two sizes is the circle: a star 80 × 50 is the same star.
  const wide = outline("star", 80, 50).outer;
  assert.ok("path" in wide);
  const width = (c: number[]) => Math.max(...c.filter((_, i) => i % 2 === 0)) - Math.min(...c.filter((_, i) => i % 2 === 0));
  assert.ok(Math.abs(width(wide.path.corners) - width(ring.path.corners)) < 1e-12);
  p.setShape("box", "box");
  assert.equal($("star-note").hidden, true);
});

test("a refused size is said just under its own box, read out with it, and the line goes home for anything else", () => {
  const { p, $ } = panel();
  p.setShape("box", "box");
  p.showError("The depth must be more than 0 mm.", "depth");
  assert.equal($("depth-row").nextElementSibling?.id, "error");
  assert.equal($("depth").getAttribute("aria-describedby"), "error");
  assert.equal($("width").hasAttribute("aria-describedby"), false);
  p.showError("Type the width in mm.", "width");
  assert.equal($("width-row").nextElementSibling?.id, "error");
  assert.equal($("depth").hasAttribute("aria-describedby"), false);
  // A rebuild's failure is about the body: under its numbers, as before.
  p.showError("Extrude 1 can't be built");
  assert.equal($("stale-note").nextElementSibling?.id, "error");
  assert.equal($("width").hasAttribute("aria-describedby"), false);
  // Cleared, it leaves no gap among the boxes.
  p.showError("The depth must be more than 0 mm.", "depth");
  p.showError("");
  assert.equal($("stale-note").nextElementSibling?.id, "error");
  p.showError("", "depth");
  assert.equal($("stale-note").nextElementSibling?.id, "error");
});

test("the box a refusal is about: the first shown one that can't be taken, or the lower of two that don't fit together", () => {
  const typed = (width: string, depth: string, height: string) => ({ width, depth, height });
  assert.equal(sizeRefusal("box", typed("40", "0", "x"))?.box, "depth");
  assert.equal(sizeRefusal("box", typed("40", "30", ""))?.box, "height");
  // A cylinder has no depth: what its hidden box holds is nothing to do with it.
  assert.deepEqual(sizeRefusal("cylinder", typed("40", "x", "-1")), { why: "The height must be more than 0 mm.", box: "height" });
  // A 20 × 20 slot is a circle: its depth must be less than its width.
  assert.equal(sizeRefusal("slot", typed("20", "20", "5"))?.box, "depth");
  assert.equal(sizeRefusal("box", typed("40", "30", "20")), null);
});
