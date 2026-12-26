// The properties panel is about one thing and its title names it (UI pass 26 Dec 2026): the last shape made with nothing
// picked, else the pick, with sizes shown only where they are that thing's own. In a real DOM (happy-dom).
import { test } from "node:test";
import assert from "node:assert/strict";
import type { BodyView, Feature } from "@fission/core";
import { LAST_MADE, propertiesPanel } from "../src/properties.ts";
import { freshDesign } from "../src/start-fresh.ts";
import { inserted } from "../src/insert.ts";
import { profileReference } from "../src/references.ts";
import { panelPart, pickedFeature } from "../src/selection.ts";

const { Window } = await import("happy-dom");

function panel() {
  const doc = new Window().document as unknown as Document;
  const slot = doc.createElement("aside");
  doc.body.append(slot);
  const p = propertiesPanel(slot);
  const $ = (id: string) => slot.querySelector<HTMLElement>(`#${id}`)!;
  /** Shown: neither it nor anything round it hidden, nor in a closed Details (its summary aside). */
  const shown = (id: string) => {
    for (let e: HTMLElement | null = $(id); e !== null && e !== slot; e = e.parentElement) {
      if (e.hidden) return false;
      if (e.tagName === "DETAILS" && !(e as HTMLDetailsElement).open && e !== $(id)) return false;
    }
    return true;
  };
  return { p, $, slot, shown };
}

const feature = (id: string, label: string, type: string, parameters: Feature["intent"]["parameters"] = {}, from: Feature["provenance"]["from"] = []): Feature => ({
  id,
  intent: { type, parameters, summary: `${label} in words` },
  provenance: { self: { workspace: "design", id, label }, from },
  dependsOn: [],
  suppressed: false,
});
const box = feature("feature-1", "Box 1", "box", { width: 40, depth: 30, height: 20 });
const extrude = feature("feature-3", "Extrude 1", "extrude", { sketch: "sketch-2", distance: 24 }, [{ workspace: "design", id: "sketch-2", label: "Sketch 1" }]);
const view = (more: Partial<BodyView> = {}) => ({ volume: 24000, area: 5200, vertices: 8, edges: 12, faces: 6, errors: [], ...more }) as unknown as BodyView;
const top = { name: "Top face of Body 1", type: "flat", id: "face:feature-1/top" };

test("nothing picked: the title is the last shape made, with one line saying so, its sizes and its body", () => {
  const { p, $, slot, shown } = panel();
  p.setShape("box", "box");
  p.showSelection([]);
  p.showFeature(box);
  p.showBody(view(), "Body 1");
  assert.equal($("panel-title").textContent, "Box 1");
  assert.equal($("selection-empty").textContent, LAST_MADE);
  assert.ok(shown("selection-empty") && shown("shape") && shown("width") && shown("volume"));
  assert.equal(shown("sizes-heading"), false, "the title covers the sizes");
  assert.doesNotMatch(slot.textContent!, /Nothing selected|Parameters|Topology|Validation/);
  assert.equal(slot.querySelectorAll("h2").length - 1, 1, "one title (Downstream's is hidden)");
});

test("a face picked: it is the title, its actions come before the sizes, which say whose they are; its id is a tooltip and in Details", () => {
  const { p, $, shown } = panel();
  p.setShape("box", "box");
  p.showSelection([top]);
  p.showFeature(box);
  p.showBody(view(), "Body 1");
  p.showActions([{ id: "x", label: "Export STL", title: "" }], () => {});
  assert.equal($("panel-title").textContent, "Top face of Body 1");
  assert.equal(shown("selection-empty"), false);
  assert.equal($("sizes-heading").textContent, "Sizes of Box 1");
  assert.ok(shown("sizes-heading"));
  const li = $("selection-list").querySelector("li")!;
  assert.equal(li.textContent, "Top face of Body 1 · flat");
  assert.match(li.title, /face:feature-1\/top$/);
  assert.equal($("picked-ids").textContent, "face:feature-1/top");
  assert.equal(shown("picked-ids"), false, "Details starts closed");
  const order = $("selection-actions").compareDocumentPosition($("panel-sizes"));
  assert.ok(order & 4, "the actions come first");
});

test("a pick whose sizes the boxes don't change shows no boxes, and one that is no feature's shows no body either", () => {
  const { p, $, shown } = panel();
  p.setShape("box", "box");
  p.showSelection([{ name: "Body 3", type: "whole body", id: "body:feature-9/piece:1" }]);
  p.showFeature(feature("feature-9", "Combine 1", "combine"), null);
  p.showBody(view(), "Body 3");
  assert.equal(shown("width"), false, "Box 1's boxes under Body 3 would change Box 1");
  assert.ok(shown("volume"));
  p.showSelection([{ name: "Sketch 1", type: "outline", id: "outline:sketch-2" }]);
  p.showFeature(box, null, false);
  assert.equal($("panel-title").textContent, "Sketch 1");
  assert.deepEqual(["width", "volume", "panel-details"].map(shown), [false, false, false]);
});

test("the Shape choice shows for a preset only: not an extruded sketch, nor a design with no body", () => {
  const { p, shown } = panel();
  p.showFeature(box);
  p.setShape("box", "box");
  assert.equal(shown("shape"), true);
  p.setShape("star", "star");
  assert.equal(shown("shape"), true);
  p.showFeature(extrude);
  p.setShape("sketch-extrude", "sketch-extrude");
  assert.equal(shown("shape"), false);
  assert.equal(shown("height"), true, "its distance stays");
  p.setShape("box", null);
  p.showFeature(null);
  assert.deepEqual(["shape", "width", "height"].map(shown), [false, false, false]);
});

test("a 1 µm cube's numbers are never 0", () => {
  const { p, $ } = panel();
  p.showFeature(box);
  p.showBody(view({ volume: 1e-9, area: 6e-6 }), "Body 1");
  assert.equal($("volume").textContent, "1 × 10⁻⁹ mm³");
  assert.equal($("area").textContent, "6 × 10⁻⁶ mm²");
});

test("every problem is in sight with Details closed: a failure, the kernel's list, a refusal, stale numbers and a warning; no tick beside a failure", () => {
  const { p, $, shown } = panel();
  p.setShape("box", "box");
  p.showFeature(box);
  p.showBody(view({ errors: ["edge 3 is off face 2", "a gap"] }), "Body 1");
  assert.equal($("status").textContent, "2 problems found in this solid");
  p.showFeatureFailure("it is too thin.");
  p.showWarning("Sketch 1 is open.");
  p.showError("The width must be more than 0 mm.", "width");
  assert.ok(["status", "body-problems", "feature-failure", "kept-warning", "error"].every(shown));
  // The boxes go (a sketch is picked): the refusal under one of them does not go with them.
  p.showSelection([{ name: "Sketch 1", type: "outline", id: "outline:sketch-2" }]);
  p.showFeature(box, null, false);
  assert.ok(shown("error"));
  p.showSelection([]);
  p.showFeature(box);
  p.showBody(view(), "Body 1");
  assert.ok(shown("status"));
  p.markStale(true, true);
  assert.ok(shown("stale-note"));
  assert.equal(shown("status"), false);
});

test("where a part comes from is a row of its own only when it is another lab's", () => {
  const { p, $ } = panel();
  p.showFeature(extrude);
  assert.equal($("provenance").hidden, true, "Made from already names Sketch 1");
  p.showFeature(feature("feature-4", "Relief 1", "extrude", {}, [{ workspace: "image", id: "image-1", label: "Photo" }]));
  assert.equal($("provenance").hidden, false);
});

test("a ready-made shape's profile picked: the panel's sizes are that shape's, not the last one's; a sketch's stay no body's", () => {
  // Two shapes: Star 1 (made first, with its profile) and a box after it.
  const star = inserted(freshDesign(), "star");
  const { doc } = inserted(star.doc, "box");
  const pick = [profileReference(star.doc.profiles[0].id)];
  assert.equal(pickedFeature(pick, null, doc)?.id, star.id);
  assert.equal(panelPart(pick, null, doc)?.id, star.id);
  assert.notEqual(panelPart([], null, doc)?.id, star.id, "with nothing picked: the box, the last");
  assert.equal(pickedFeature([profileReference("sketch-99")], null, doc), null);
});
