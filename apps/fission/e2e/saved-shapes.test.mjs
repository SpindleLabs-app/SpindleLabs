// The saved shapes shown while an opened package rebuilds (src/saved-shapes.ts, .spindle plan PR 5a2), worked out case
// by case from the rule: shown at once with a note and framed; the note goes whenever the shapes go (the rebuild's body
// drawn, another project, `end`), exactly once; a cache with no body shows nothing. The view here keeps the Viewer's
// contract (a body drawn, or null, takes the shapes away and calls `gone` once). The browser check is e2e/saved-shapes.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Window } from "happy-dom";
import { SAVED_SHAPES_WORDS, showSavedShapes } from "../src/saved-shapes.ts";

function rig() {
  const window = new Window();
  const host = window.document.createElement("div");
  window.document.body.append(host);
  const calls = [];
  let gone = null;
  const view = {
    showSavedShapes(shapes, g) {
      calls.push(shapes === null ? "null" : `shapes ${shapes.length}`);
      const before = gone;
      gone = shapes === null ? null : (g ?? null);
      before?.();
    },
    fit() {
      calls.push("fit");
    },
    /** The rebuild's body drawn (Viewer.showBody): the shapes go. */
    showBody() {
      calls.push("body");
      this.showSavedShapes(null);
    },
  };
  const notes = () => [...host.querySelectorAll(".saved-shapes-note")].map((n) => n.textContent);
  return { window, host, view, calls, notes };
}
const BOX = { source: { historySha256: "0".repeat(64), kernel: "0.33.120" }, bodies: [{ id: "body:feature-1", number: 1, faces: [], positions: new Float32Array(9), indices: new Uint32Array([0, 1, 2]), triangleFaces: new Uint32Array(1), min: [0, 0, 0], max: [0, 0, 0] }] };

test("shown at once with its note, then framed; the rebuild's body takes both away", () => {
  const { view, host, calls, notes } = rig();
  const shown = showSavedShapes(view, host, BOX);
  assert.equal(shown.showing, true);
  assert.deepEqual(calls, ["shapes 1", "fit"]);
  assert.deepEqual(notes(), [SAVED_SHAPES_WORDS]);
  view.showBody();
  assert.equal(shown.showing, false);
  assert.deepEqual(notes(), []);
  shown.end(); // already gone: nothing more is asked of the view
  assert.deepEqual(calls, ["shapes 1", "fit", "body", "null"]);
});

test("end takes the shapes and the note away once; a second end does nothing", () => {
  const { view, host, calls, notes } = rig();
  const shown = showSavedShapes(view, host, BOX);
  shown.end();
  assert.equal(shown.showing, false);
  assert.deepEqual(notes(), []);
  shown.end();
  assert.deepEqual(calls, ["shapes 1", "fit", "null"]);
});

test("a second package's shapes replace the first's: the first note goes, one note stays", () => {
  const { view, host, notes } = rig();
  const first = showSavedShapes(view, host, BOX);
  const second = showSavedShapes(view, host, { ...BOX, bodies: [...BOX.bodies, ...BOX.bodies] });
  assert.equal(first.showing, false);
  assert.equal(second.showing, true);
  assert.deepEqual(notes(), [SAVED_SHAPES_WORDS]);
  first.end(); // the old one's end must not take the new shapes away
  assert.equal(second.showing, true);
  assert.deepEqual(notes(), [SAVED_SHAPES_WORDS]);
});

test("a cache with no body shows nothing: no shapes asked for, no note, no framing", () => {
  const { view, host, calls, notes } = rig();
  const shown = showSavedShapes(view, host, { ...BOX, bodies: [] });
  assert.equal(shown.showing, false);
  assert.deepEqual(calls, []);
  assert.deepEqual(notes(), []);
});

test("a view that has nothing to draw and says so at once (gone called inside showSavedShapes) leaves no note and isn't framed", () => {
  const { host, calls, notes } = rig();
  const view = {
    showSavedShapes(shapes, gone) {
      calls.push(shapes === null ? "null" : "shapes");
      if (shapes !== null) gone?.();
    },
    fit: () => calls.push("fit"),
  };
  const shown = showSavedShapes(view, host, BOX);
  assert.equal(shown.showing, false);
  assert.deepEqual(notes(), []);
  assert.deepEqual(calls, ["shapes"]);
});

test("the note is a status, read out once, with the words in full", () => {
  const { view, host } = rig();
  showSavedShapes(view, host, BOX);
  const note = host.querySelector(".saved-shapes-note");
  assert.equal(note.getAttribute("role"), "status");
  assert.equal(note.textContent, "Showing the saved shapes while the design rebuilds…");
});
