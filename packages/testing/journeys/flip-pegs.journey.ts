// Flip in Edit feature on a block with a peg on its top (bug-reports #75), in the real Design app on the real kernel: the
// peg goes with the block, in one undo step, and a file saved so opens so. The block 20 × 20 × 10, the peg 4 × 4 × 5:
// 4,000 + 80 mm³ with nothing overlapping, the block z −10..0 and the peg z −15..−10 once flipped.
import { test } from "node:test";
import assert from "node:assert/strict";
import { addFaceSketch, addSketch, drawnFrame, drawRectangle, facePlane, type DesignDocument } from "@fission/design";
import { extrudeSketch } from "../../../workspaces/design/src/extrude.ts";
import { fresh, reopen } from "./several-hunt-a-lib.ts";
import { app } from "./design-app.ts";
import { empty } from "./selection-hunt-helpers.ts";

test("Flip in Edit feature carries the peg on the block's end, in one undo step", async () => {
  const s = addSketch(empty() as DesignDocument);
  const block = extrudeSketch(drawRectangle(s.doc, s.id, [0, 0], [20, 20]).doc, s.id, 10);
  const up = addFaceSketch(block.doc, { plane: facePlane(block.id, "end"), feature: block.id }, drawnFrame([0, 0, 1], [10, 10, 10]));
  const peg = extrudeSketch(drawRectangle(up.doc, up.id, [2, 3], [6, 7]).doc, up.id, 5);
  const a = await app(peg.doc);
  const heights = async (doc: DesignDocument) => {
    const { bodies } = await fresh(doc);
    return [block.id, peg.id].map((id) => [bodies[`body:${id}`].lo[2], bodies[`body:${id}`].hi[2]]);
  };
  const press = async (sel: string) => {
    (a.$(sel) as HTMLElement).click();
    await a.settle();
  };
  assert.deepEqual(await heights(a.doc()), [[0, 10], [10, 15]]);
  const before = a.doc();
  await a.menu(block.id, "edit");
  await press("#edit-flip");
  await press("#feature-edit-ok");
  assert.deepEqual(await heights(a.doc()), [[-10, 0], [-15, -10]]);
  assert.ok(Math.abs(a.volume() - 4080) < 1e-6, `drawn: ${a.volume()}`);
  assert.deepEqual(await heights(reopen(a.doc())), [[-10, 0], [-15, -10]]);
  await a.undo();
  await a.settle();
  assert.deepEqual(a.doc(), before);
  assert.deepEqual(await heights(a.doc()), [[0, 10], [10, 15]]);
  await a.close();
});
