// Step 66b: Properties' Colour row in a real DOM (happy-dom). Every expected
// state is worked out by hand from what the row was shown: which swatch is
// pressed, the words beside it, what a click or a drag of the custom picker
// hands back, and that a hidden row hands back nothing.
import { test } from "node:test";
import assert from "node:assert/strict";
import { colourRow, CUSTOM_TITLE, EXPORT_NOTE, EXPORT_TITLE } from "../src/body-colour-row.ts";
import { PALETTE } from "../src/body-colour.ts";

const { Window } = await import("happy-dom");

function setup() {
  const window = new Window({ width: 1280, height: 800 });
  const doc = window.document as unknown as Document;
  const term = doc.createElement("dt");
  const cell = doc.createElement("dd");
  doc.body.append(term, cell);
  const heard: string[] = [];
  const row = colourRow(term, cell, (body, colour, running) => heard.push(`${body} ${colour ?? "grey"}${running ? " running" : ""}`));
  const swatches = [...cell.querySelectorAll<HTMLButtonElement>(".colour-swatch")];
  const pressed = () => swatches.filter((b) => b.getAttribute("aria-pressed") === "true").map((b) => b.title);
  const picker = doc.getElementById("body-colour-custom") as HTMLInputElement;
  const words = () => doc.getElementById("body-colour-words")?.textContent;
  const fire = (type: string) => picker.dispatchEvent(new window.Event(type) as unknown as Event);
  return { term, cell, row, heard, swatches, pressed, picker, words, fire };
}

test("the row shows a body's colour: one swatch pressed, its name beside it, and the export note", () => {
  const s = setup();
  // Grey first, then the palette in its order: 1 + 11 swatches.
  assert.equal(s.swatches.length, 1 + PALETTE.length);
  assert.equal(s.swatches[0].title, "Grey (no colour)");
  s.row.show({ body: "body:feature-1", name: "Body 1", colour: null });
  assert.equal(s.term.hidden, false);
  assert.deepEqual(s.pressed(), ["Grey (no colour)"]);
  assert.equal(s.words(), "Grey");
  assert.equal(s.cell.dataset.colour, "");
  assert.equal(s.cell.querySelector(".colour-note")?.textContent, EXPORT_NOTE);
  assert.equal(s.cell.querySelector<HTMLElement>(".colour-note")?.title, EXPORT_TITLE);
  // Two bodies picked: the note says a colour goes on both, though the numbers under it are one body's.
  s.row.show({ body: "body:feature-1", bodies: ["body:feature-1", "body:feature-2"], name: "2 bodies", colour: null });
  assert.equal(s.cell.querySelector(".colour-note")?.textContent, `Colours all 2 bodies. ${EXPORT_NOTE}`);
  assert.equal(s.picker.getAttribute("aria-label"), CUSTOM_TITLE);
  s.row.show({ body: "body:feature-1", name: "Body 1", colour: "#f28c28" });
  assert.deepEqual(s.pressed(), ["Orange"]);
  assert.equal(s.words(), "Orange");
  assert.equal(s.cell.querySelector(".colour-custom")?.hasAttribute("data-picked"), false);
  // A colour of no swatch: none pressed, the custom picker marked and holding it, its hex as the words.
  s.row.show({ body: "body:feature-1", name: "Body 1", colour: "#123456" });
  assert.deepEqual(s.pressed(), []);
  assert.equal(s.cell.querySelector(".colour-custom")?.hasAttribute("data-picked"), true);
  assert.equal(s.picker.value, "#123456");
  assert.equal(s.words(), "#123456");
  s.row.show(null);
  assert.equal(s.term.hidden, true);
  assert.equal(s.cell.hidden, true);
});

test("a click or a drag of the custom picker hands back the body shown, and a hidden row hands back nothing", () => {
  const s = setup();
  s.row.show({ body: "body:feature-11", name: "Body 2", colour: null });
  s.swatches.find((b) => b.title === "Red")?.click();
  s.swatches[0].click();
  // A drag: two inputs (one run, one undo step), then the change that ends it.
  s.picker.value = "#102030";
  s.fire("input");
  s.picker.value = "#405060";
  s.fire("input");
  s.fire("change");
  assert.deepEqual(s.heard, [
    "body:feature-11 #d7263d",
    "body:feature-11 grey",
    "body:feature-11 #102030 running",
    "body:feature-11 #405060 running",
    "body:feature-11 #405060",
  ]);
  s.heard.length = 0;
  s.row.show(null);
  s.swatches[1].click();
  s.fire("change");
  assert.deepEqual(s.heard, []);
});

test("two or more bodies (many-bodies.ts): a pick hands back all of them; mixed colours press no swatch and say Mixed", () => {
  const s = setup();
  s.row.show({ body: "body:feature-1", bodies: ["body:feature-1", "body:feature-3"], name: "2 bodies", colour: "#d7263d", mixed: true });
  assert.deepEqual(s.pressed(), [], "mixed: no swatch pressed, though the first is Red");
  assert.equal(s.words(), "Mixed");
  assert.equal(s.cell.dataset.colour, "mixed");
  assert.equal(s.cell.querySelector(".colour-custom")?.hasAttribute("data-picked"), false);
  s.swatches.find((b) => b.title === "Orange")?.click();
  s.picker.value = "#102030";
  s.fire("change");
  assert.deepEqual(s.heard, ["body:feature-1,body:feature-3 #f28c28", "body:feature-1,body:feature-3 #102030"]);
  // All one colour: that swatch pressed and its name, as for one body.
  s.row.show({ body: "body:feature-1", bodies: ["body:feature-1", "body:feature-3"], name: "2 bodies", colour: "#d7263d", mixed: false });
  assert.deepEqual(s.pressed(), ["Red"]);
  assert.equal(s.words(), "Red");
});
