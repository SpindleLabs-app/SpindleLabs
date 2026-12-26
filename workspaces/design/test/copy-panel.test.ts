// Mirror's and Duplicate's panel (copy-panel.ts) in a real DOM (happy-dom).
// Every word and state is worked out by hand from what the panel was given:
// what it asks for next, when OK is on, which plane is previewed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { copyBodiesWords, copyPanel, MIRROR_PLANES, mirrorWaits } from "../src/copy-panel.ts";
import { SKETCH_PLANES } from "../src/document.ts";
import { ORIGIN_PLANES } from "../src/sketch-tool.ts";

const { Window } = await import("happy-dom");

function setup() {
  const window = new Window({ width: 1280, height: 800 });
  (window as unknown as { matchMedia: () => { matches: boolean } }).matchMedia = () => ({ matches: false });
  const doc = window.document as unknown as Document;
  const slot = doc.createElement("div");
  doc.body.append(slot);
  const heard: string[] = [];
  const panel = copyPanel(slot, { changed: () => heard.push("changed"), ok: () => heard.push("ok"), cancel: () => heard.push("cancel") });
  const $ = <T extends HTMLElement = HTMLButtonElement>(id: string) => doc.getElementById(id) as T;
  const point = (id: string, type: string, pointerType = "mouse") => $(id).dispatchEvent(new window.PointerEvent(type, { pointerType }) as unknown as Event);
  const said = (id: string) => ($(id).hidden ? "" : $(id).textContent);
  return { panel, heard, $, point, said };
}

test("Mirror asks for the body, then the plane, then OK is on", () => {
  const { panel, heard, $, said } = setup();
  assert.equal(panel.shown, false);
  panel.show("mirror", []);
  assert.deepEqual([said("copy-title"), said("copy-bodies"), said("copy-wait"), $("copy-ok").disabled, panel.ready], ["Mirror", "Click the body to mirror.", "", true, false]);
  panel.setBodies(["Body 1"]);
  assert.deepEqual([said("copy-bodies"), said("copy-wait"), $("copy-ok").disabled], ["Mirroring Body 1", "Now choose what to mirror it across.", true]);
  $("mirror-plane-yz").click();
  assert.deepEqual([panel.plane, said("copy-wait"), $("copy-ok").disabled, panel.ready], ["YZ", "", false, true]);
  assert.deepEqual(["xy", "xz", "yz"].map((p) => $(`mirror-plane-${p}`).getAttribute("aria-pressed")), ["false", "false", "true"]);
  $("copy-ok").click();
  $("copy-cancel").click();
  assert.deepEqual(heard, ["changed", "ok", "cancel"]);
  // The last body let go: OK is off again, the plane kept.
  panel.setBodies([]);
  assert.deepEqual([panel.ready, panel.plane], [false, "YZ"]);
  // Opened again: nothing kept from last time.
  panel.hide();
  panel.show("mirror", []);
  assert.deepEqual([panel.plane, panel.ready], [null, false]);
});

test("a plane pointed at with a mouse is previewed and not chosen; a finger only chooses", () => {
  const { panel, $, point } = setup();
  panel.show("mirror", []);
  panel.setBodies(["Body 1"]);
  point("mirror-plane-xy", "pointerenter");
  assert.deepEqual([panel.previewed, panel.plane, panel.ready], ["XY", null, false]);
  $("mirror-plane-xz").click();
  assert.deepEqual([panel.previewed, panel.plane], ["XY", "XZ"], "still pointing at Ground");
  point("mirror-plane-xy", "pointerleave");
  assert.equal(panel.previewed, "XZ", "back to the one chosen");
  point("mirror-plane-yz", "pointerenter", "touch");
  assert.equal(panel.previewed, "XZ");
});

// Words that came and went with the pointer moved the button out from under it on a phone's sheet, which then jumped at every frame.
test("the preview's words come with a plane chosen, never with one pointed at", () => {
  const { panel, $, point, said } = setup();
  panel.show("mirror", []);
  panel.setBodies(["Body 1"]);
  point("mirror-plane-xy", "pointerenter");
  panel.showPreview("The words");
  assert.equal(said("copy-preview"), "", "only pointed at");
  $("mirror-plane-xy").click();
  panel.showPreview("The words");
  assert.equal(said("copy-preview"), "The words", "chosen");
  // Another pointed at and left: the words stay as they were throughout.
  point("mirror-plane-xy", "pointerleave");
  point("mirror-plane-xz", "pointerenter");
  panel.showPreview("");
  assert.equal(said("copy-preview"), "The words", "pointing elsewhere changes nothing");
  point("mirror-plane-xz", "pointerleave");
  panel.showPreview("");
  assert.equal(said("copy-preview"), "", "put away with nothing pointed at");
});

test("Duplicate asks only for the body: no planes and no OK", () => {
  const { panel, $, said } = setup();
  panel.show("duplicate", []);
  assert.deepEqual([said("copy-title"), said("copy-bodies"), $("copy-across").hidden, $("copy-ok").hidden, $("copy-cancel").hidden, panel.ready], ["Duplicate", "Click the body to copy.", true, true, false, false]);
  panel.show("mirror", []);
  assert.deepEqual([$("copy-across").hidden, $("copy-ok").hidden], [false, false], "Mirror after it has both back");
});

test("a construction plane is offered by its name after the three origin planes", () => {
  const { panel, $ } = setup();
  panel.show("mirror", [{ plane: "construct:feature-7", label: "Plane 1" }]);
  panel.setBodies(["Body 1"]);
  const button = $("mirror-plane-construct-feature-7");
  assert.equal(button.textContent, "Plane 1");
  button.click();
  assert.equal(panel.plane, "construct:feature-7");
});

test("the message slot says an error first, and a new pick puts it away", () => {
  const { panel, said } = setup();
  panel.show("mirror", []);
  panel.showError("Mirror is still open");
  assert.equal(said("copy-error"), "Mirror is still open");
  panel.setBodies(["Body 1"]);
  assert.equal(said("copy-error"), "");
});

test("the words by hand, and the planes are the sketch's own, named alike", () => {
  assert.equal(copyBodiesWords("mirror", [], true), "Tap the body to mirror.");
  assert.equal(copyBodiesWords("duplicate", [], false), "Click the body to copy.");
  assert.equal(copyBodiesWords("mirror", ["Body 1", "Body 2", "Body 4"], false), "Mirroring Body 1, Body 2 and Body 4");
  assert.equal(mirrorWaits(0, "XY", false), "Click the body to mirror.");
  assert.equal(mirrorWaits(1, null, false), "Now choose what to mirror it across.");
  assert.equal(mirrorWaits(1, "XY", false), null);
  assert.deepEqual(MIRROR_PLANES.map((p) => p.plane), [...SKETCH_PLANES]);
  for (const p of ORIGIN_PLANES) assert.equal(p.label, MIRROR_PLANES.find((m) => m.plane === p.id)!.label);
});
