// Hunt U-B: Undo pressed straight after a sketch click (the kernel still rounding/settling it).
import { test } from "node:test";
import assert from "node:assert/strict";
import { designWorkspace, partDocument } from "@fission/design";
import { app } from "./design-app.ts";

type App = Awaited<ReturnType<typeof app>>;
const lines = (a: App) => a.doc().sketches.at(-1)?.curves.filter((c) => c.kind === "line").length ?? -1;
const curves = (a: App) => a.doc().sketches.at(-1)?.curves.length ?? -1;
async function start(a: App) {
  a.$("#create-sketch")!.click();
  await a.settle();
  await a.pick({ plane: "XY" });
  await a.key("sketch-rectangle");
  await a.click(100, 0);
  await a.click(110, 10);
  assert.equal(lines(a), 4);
  assert.equal(a.history.undoLabel(), "Draw rectangle");
}

for (const held of [false, true]) {
  test(`rectangle A drawn; rectangle B's second click then Undo at once (${held ? "kernel held" : "kernel at its own speed"}): Undo takes back B, A stays (4 lines)`, async () => {
    const a = await app(partDocument("box", 40, 30, 20), designWorkspace);
    await start(a);
    await a.click(120, 0);
    if (held) a.hold();
    a.pointer("click", [130, 10]); // the click that draws B: the person has made rectangle B
    a.pressUndo(); // Ctrl+Z straight after
    if (held) await a.release();
    await a.presses();
    await a.settle();
    console.log(`held=${held}: lines after click+Undo = ${lines(a)} (expected 4: A stays, B undone), undo label = ${a.history.undoLabel()}, redo label = ${a.history.redoLabel()}`);
    assert.equal(lines(a), 4, "Undo took back the rectangle before the one just drawn, and the one just drawn was dropped");
  });
}

test("control: B's click waited for, then Undo: A stays (4 lines), Redo gives 8", async () => {
  const a = await app(partDocument("box", 40, 30, 20), designWorkspace);
  await start(a);
  await a.click(120, 0);
  await a.click(130, 10);
  assert.equal(lines(a), 8);
  a.pressUndo();
  await a.presses();
  await a.settle();
  assert.equal(lines(a), 4);
  a.pressRedo();
  await a.presses();
  await a.settle();
  assert.equal(lines(a), 8);
});

test("a sketch click that crashes (its picture throws) is told of, and the clicks after it still draw", async () => {
  // Kept to itself, no one heard of the crash, and every later click of the open sketch was dropped too (private bug-reports #97).
  const a = await app(partDocument("box", 40, 30, 20), designWorkspace);
  await start(a); // rectangle A, 4 lines
  const crash = new Error("planted: the picture of a sketch");
  await a.click(120, 0);
  a.breakDrawing(crash);
  await a.click(130, 10); // draws B, and its picture throws
  assert.deepEqual(a.pressFailures(), [crash]);
  assert.equal(lines(a), 8, "B is in the sketch: only its picture failed");
  await a.click(140, 0);
  await a.click(150, 10);
  assert.equal(lines(a), 12, "the clicks after the crash were dropped");
  assert.deepEqual(a.pressFailures(), []);
  assert.equal(await a.close(), true);
});
