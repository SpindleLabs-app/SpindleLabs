// Live previews batch 3 (preview-tint.ts): the colour a see-through preview is drawn in says what OK does with it, the
// same in a new Extrude, an edited one and Combine; and Combine's preview line in its panel (happy-dom). Worked by hand.
// The view's colours themselves (red, amber, blue) are checked in packages/viewport; the real app in Chromium in
// apps/fission/e2e/live-previews-3.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { COMBINE_EDIT_WORDS, COMBINE_TINT_WORDS, EXTRUDE_TINT_WORDS, KEEP_TOOLS_WORDS, tintName, tintOf } from "../src/preview-tint.ts";
import { combinePanel } from "../src/combine-panel.ts";

test("tintOf and tintName by hand: Cut red, Intersect amber, Join blue, anything else the plain preview", () => {
  assert.deepEqual(tintOf("cut"), { cut: true });
  assert.deepEqual(tintOf("intersect"), { intersect: true });
  assert.deepEqual(tintOf("join"), {});
  assert.deepEqual(tintOf("new"), {});
  assert.deepEqual(tintOf(null), {});
  assert.deepEqual(tintOf(undefined), {});
  assert.equal(tintName("cut"), "red");
  assert.equal(tintName("intersect"), "amber");
  assert.equal(tintName("join"), "blue");
  assert.equal(tintName("new"), "");
  assert.equal(tintName(null), "");
});

test("the words name the colour drawn and never claim a result was worked out", () => {
  for (const op of ["join", "cut", "intersect"] as const) {
    assert.ok(EXTRUDE_TINT_WORDS[op].includes(tintName(op)), `${op}: ${EXTRUDE_TINT_WORDS[op]}`);
    assert.ok(COMBINE_TINT_WORDS[op].includes(tintName(op)), `${op}: ${COMBINE_TINT_WORDS[op]}`);
    assert.match(COMBINE_TINT_WORDS[op], /The result shows after OK\.$/);
  }
  assert.match(COMBINE_EDIT_WORDS, /^No preview: /);
  assert.equal(KEEP_TOOLS_WORDS, " The tools stay as bodies.");
});

const { Window } = await import("happy-dom");

test("Combine's preview line: shown with its words and colour, hidden by \"\", and put away when the panel hides", () => {
  const window = new Window({ width: 1280, height: 800 });
  const doc = window.document as unknown as Document;
  const slot = doc.createElement("div");
  doc.body.append(slot);
  const panel = combinePanel(slot, { field: () => {}, changed: () => {}, ok: () => {}, cancel: () => {}, stop: () => {} });
  const line = () => doc.getElementById("combine-preview")!;
  const box = () => doc.getElementById("combine-panel")!;
  panel.show({ id: null, name: "Combine", target: "Body 1", tools: ["Body 2"], operation: "cut", keepTools: false });
  assert.equal(line().hidden, true, "nothing until the workspace draws a preview");
  panel.showPreview(COMBINE_TINT_WORDS.cut, "red");
  assert.equal(line().hidden, false);
  assert.equal(line().textContent, COMBINE_TINT_WORDS.cut);
  assert.equal(box().dataset.previewTint, "red");
  assert.equal(line().getAttribute("role"), "status");
  panel.showPreview("");
  assert.equal(line().hidden, true);
  assert.equal(box().dataset.previewTint, "");
  panel.showPreview(COMBINE_TINT_WORDS.intersect, "amber");
  panel.hide();
  assert.equal(line().hidden, true, "hidden with the panel");
  assert.equal(box().dataset.previewTint, "");
  // It sits after Keep tools and before the error, so a refusal reads under it.
  const order = [...box().children].map((c) => c.id || c.className);
  assert.ok(order.indexOf("combine-preview") > order.indexOf("combine-panel-keep") && order.indexOf("combine-preview") < order.indexOf("combine-error"), order.join(" "));
});
