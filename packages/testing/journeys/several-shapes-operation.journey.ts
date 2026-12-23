// Join, Cut and Intersect with several shapes picked in one Extrude, in the real Design app on the real kernel: the
// plate with four screw holes a person makes with one Cut, its Undo and Redo, its Edit feature, the bodies the panel
// lists (one standing in the gap between two shapes is not reached), what it says and asks when a shape reaches no body,
// and Through all from sketches on different planes. Volumes by hand beside each.
import { test } from "node:test";
import assert from "node:assert/strict";
import { addSketch, drawCircle, drawRectangle, insertMove, insertPreset, NO_MOVE, partDocument, setCombineShown, type DesignDocument } from "@fission/design";
import { EXTRUDE_TINT_WORDS } from "../../../workspaces/design/src/preview-tint.ts";
import { NEW_BODY_WORDS, OPERATION_WORDS } from "../../../workspaces/design/src/edit-preview.ts";
import { extrudeSeveral, fresh, offerAt, reopen, type, type App } from "./several-hunt-a-lib.ts";
import { r6, typeIn } from "./several-hunt-d-lib.ts";
import { app } from "./design-app.ts";
setCombineShown(true);

type XY = [number, number];
const HOLES: XY[] = [[10, 10], [50, 10], [50, 30], [10, 30]];
/** A 60 × 40 × 10 plate, and Sketch 1 on its bottom's plane (XY) with a 5 mm circle 10 mm in from each corner. */
function plate(): DesignDocument {
  const s = addSketch(partDocument("box", 60, 40, 10));
  return HOLES.reduce((d, h) => drawCircle(d, s.id, h, 2.5).doc, s.doc);
}
const HOLE = Math.PI * 6.25;
const near = (got: number, want: number, what: string) => assert.ok(Math.abs(got - want) <= 1e-6 * Math.max(1, Math.abs(want)), `${what}: ${got}, want ${want}`);
const text = (a: App, sel: string) => (a.$(sel)?.textContent ?? "").trim().replace(/\s+/g, " ");
const listed = (a: App, panel = "#extrude-panel") => [...a.$(panel)!.querySelectorAll("label")].map((l) => l.textContent!.trim()).filter((t) => /^Body \d+$/.test(t));
async function choose(a: App, op: string, sel = "#extrude-operation") {
  const el = a.$(sel) as HTMLSelectElement;
  el.value = op;
  el.dispatchEvent(new a.window.Event("change", { bubbles: true }) as unknown as Event);
  await a.settle();
}
async function press(a: App, sel: string) {
  (a.$(sel) as HTMLElement).click();
  await a.settle();
}
async function pickAll(a: App, at: readonly (XY | { c: XY; sketch: string })[], distance: string, op: string) {
  await extrudeSeveral(a, at, distance, false);
  await choose(a, op);
}
/** The exact volume of the design's bodies, built afresh from its saved file. */
const volume = async (a: App) => Object.values((await fresh(a.doc())).bodies).reduce((v, b) => v + b.vol, 0);

test("four screw holes through a plate: one Cut, one item, one Undo", async () => {
  const a = await app(plate());
  await pickAll(a, HOLES, "10", "cut");
  assert.equal(text(a, "#extrude-profile"), "4 selected");
  assert.equal(text(a, "#extrude-status"), "4 profiles picked: OK extrudes them as one item.");
  assert.deepEqual(listed(a), ["Body 1"]);
  assert.ok(text(a, "#extrude-panel").includes(`The extrude is cut from Body 1. ${EXTRUDE_TINT_WORDS.cut}`), text(a, "#extrude-panel"));
  near(Number(a.$("#extrude-panel")!.dataset.previewVolume), 4 * HOLE * 10, "the preview");
  // New body says again that shapes that touch become one body; Cut leaves it out.
  await choose(a, "new");
  assert.match(text(a, "#extrude-status"), /Profiles that touch become one body\.$/);
  await choose(a, "cut");
  await press(a, "#extrude-ok");
  assert.equal(a.extrudeShown(), null, text(a, "#extrude-error"));
  const doc = a.doc();
  assert.equal(doc.timeline.features.length, 3);
  assert.deepEqual(reopen(doc), doc);
  // 24,000 less four round holes 10 deep.
  near(await volume(a), 24_000 - 4 * HOLE * 10, "cut");
  await a.undo();
  await a.settle();
  near(await volume(a), 24_000, "undone");
  await a.redo();
  await a.settle();
  near(await volume(a), 24_000 - 4 * HOLE * 10, "redone");

  // Edit feature: 4 mm deep is previewed with every hole, red over the plate, and OK makes it.
  const id = doc.timeline.features[2].id;
  assert.equal(await a.menu(id, "edit"), null);
  typeIn(a as never, "#feature-edit input[inputmode=decimal]", 4);
  await new Promise((r) => setTimeout(r, 300));
  await a.settle();
  near(Number(a.$("#feature-edit")!.dataset.previewVolume), 4 * HOLE * 4, "the edit's preview");
  assert.equal(a.$("#feature-edit")!.dataset.previewWay, "see-through");
  assert.ok(text(a, "#feature-edit").includes(OPERATION_WORDS.cut), text(a, "#feature-edit"));
  await press(a, "#feature-edit-ok");
  near(await volume(a), 24_000 - 4 * HOLE * 4, "edited");
  await a.close();
});

test("a body standing in the gap between two shapes is not listed, and isn't cut", async () => {
  // Boxes 10 × 10 × 10 at x 0, 20 and 40; squares over the first and last only. By the box round both squares the
  // middle one would be reached.
  let doc = partDocument("box", 10, 10, 10);
  for (const x of [20, 40]) {
    const b = insertPreset(doc, "box", 10, 10, 10);
    doc = insertMove(b.doc, [`body:${b.id}`], { ...NO_MOVE, x }).doc;
  }
  const s = addSketch(doc);
  doc = drawRectangle(drawRectangle(s.doc, s.id, [2, 2], [6, 6]).doc, s.id, [42, 2], [46, 6]).doc;
  const a = await app(doc);
  await pickAll(a, [[4, 4], [44, 4]], "5", "cut");
  assert.deepEqual(listed(a), ["Body 1", "Body 3"]);
  await press(a, "#extrude-ok");
  assert.equal(a.extrudeShown(), null, text(a, "#extrude-error"));
  // 3,000 less 4 · 4 · 5 twice.
  assert.equal(r6(await volume(a)), 2_840);
  // Edit feature lists the same two.
  assert.equal(await a.menu(a.doc().timeline.features.at(-1)!.id, "edit"), null);
  await a.settle();
  assert.deepEqual(listed(a, "#feature-edit"), ["Body 1", "Body 3"]);
  await a.close();
});

test("Edit feature on a Cut that split a body keeps both halves in view, also while it is made a new body", async () => {
  // A 30 × 10 × 10 bar with slots x 8..10 and x 20..22 right across: 800, 1,000 and 800 left.
  const s = addSketch(partDocument("box", 30, 10, 10));
  const a = await app(drawRectangle(drawRectangle(s.doc, s.id, [8, -1], [10, 11]).doc, s.id, [20, -1], [22, 11]).doc);
  await pickAll(a, [[9, 5], [21, 5]], "20", "cut");
  await press(a, "#extrude-ok");
  assert.equal(r6(a.volume()), 2_600);
  assert.equal(await a.menu(a.doc().timeline.features.at(-1)!.id, "edit"), null);
  const again = async () => {
    a.$("#feature-edit input[inputmode=decimal]")!.dispatchEvent(new a.window.Event("input", { bubbles: true }) as unknown as Event);
    await new Promise((r) => setTimeout(r, 300));
    await a.settle();
  };
  await again();
  assert.equal(r6(a.volume()), 2_600, "every piece of the bar still drawn");
  await choose(a, "new", "#edit-operation");
  await again();
  assert.equal(r6(a.volume()), 2_600, "and as a new body");
  assert.ok(text(a, "#feature-edit").includes(NEW_BODY_WORDS), text(a, "#feature-edit"));
  await a.close();
});

test("a shape beside the plate is asked about: Cancel keeps the panel, OK cuts the rest", async () => {
  const s = addSketch(partDocument("box", 20, 20, 10));
  const doc = drawRectangle(drawRectangle(s.doc, s.id, [2, 2], [6, 6]).doc, s.id, [30, 2], [34, 6]).doc;
  const a = await app(doc);
  await pickAll(a, [[4, 4], [32, 4]], "10", "cut");
  await press(a, "#extrude-ok");
  assert.equal(text(a, "#cut-ask-words"), "One of Extrude 1's shapes doesn't reach a body, so it cuts nothing. Cut the rest anyway, or cancel and change it?");
  await press(a, "#cut-ask-cancel");
  assert.equal(a.doc().timeline.features.length, 2, "nothing recorded");
  assert.notEqual(a.extrudeShown(), null, "the panel stays");
  await press(a, "#extrude-ok");
  assert.equal(text(a, "#cut-ask-go"), "Cut the rest");
  await press(a, "#cut-ask-go");
  assert.equal(r6(await volume(a)), 4_000 - 160);
  await a.close();
});

test("Through all: each shape goes right through from its own sketch's plane, in the preview and after OK", async () => {
  // A 20 × 20 × 10 block at z 0..10. Sketch 1 on XY (z 0) and Sketch 2 on YZ (x 0), a 4 × 4 square in each: down the
  // block's 10 mm and along its 20 mm. The two holes cross nowhere: y 2..6 and y 12..16.
  let doc = partDocument("box", 20, 20, 10);
  const s = addSketch(doc);
  doc = drawRectangle(s.doc, s.id, [2, 2], [6, 6]).doc;
  const t = addSketch(doc, "YZ");
  doc = drawRectangle(t.doc, t.id, [12, 3], [16, 7]).doc;
  for (const flip of [false, true]) {
    const a = await app(doc);
    a.$("#extrude")!.click();
    await a.settle();
    await a.extrudePointer({ kind: "pick", profile: offerAt(a, [4, 4], s.id).id } as never);
    await a.extrudePointer({ kind: "pick", profile: offerAt(a, [14, 5], t.id).id, add: true } as never);
    await type(a, flip ? "-5" : "5");
    await choose(a, "cut");
    (a.$("#extrude-through") as HTMLElement).click();
    await a.settle();
    const ok = a.$("#extrude-ok") as HTMLButtonElement;
    const error = text(a, "#extrude-error");
    // Turned round, both point away from the block, said in words.
    if (flip) assert.match(error, /goes through all, but no body it works on lies ahead of its sketch/);
    else {
      assert.equal(error, "");
      // 1 mm past the block each: 16 · 11 + 16 · 21.
      near(Number(a.$("#extrude-panel")!.dataset.previewVolume), 16 * 11 + 16 * 21, "the preview");
      ok.click();
      await a.settle();
      assert.equal(a.extrudeShown(), null, text(a, "#extrude-error"));
      assert.equal(r6(await volume(a)), 4_000 - 160 - 320);
      // Edit feature's preview goes as far from each plane, whatever distance was typed.
      assert.equal(await a.menu(a.doc().timeline.features.at(-1)!.id, "edit"), null);
      const box = a.$("#feature-edit input[inputmode=decimal]") as HTMLInputElement;
      box.dispatchEvent(new a.window.Event("input", { bubbles: true }) as unknown as Event);
      await new Promise((r) => setTimeout(r, 300));
      await a.settle();
      near(Number(a.$("#feature-edit")!.dataset.previewVolume), 16 * 11 + 16 * 21, "the edit's preview");
    }
    await a.close();
  }
});
