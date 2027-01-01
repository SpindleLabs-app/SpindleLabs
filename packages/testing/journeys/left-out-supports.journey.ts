// A support with nothing to stand on is left out by the shipped engine and said so in SliceLab's words, for the P1S's file
// and for plain G-code, at the place the preview draws it (needs a kernel with leftOutSupports: after 0.34.27).
import { test } from "node:test";
import assert from "node:assert/strict";
import { leftOutSupportsOf, leftOutSupportsWords, PRINT_DEFAULTS, printFileOfStls, sliceStls } from "@fission/print";
import { binaryStlOf } from "../../jobqueue/src/stl.ts";
import { boxMesh } from "../../jobqueue/test/meshes.ts";
import { nodeKernel } from "../src/node-kernel.ts";

const kernel = nodeKernel();
type Box = [x: number, y: number, z: number, w: number, d: number, h: number];
/** A slot 1.2 mm wide and 10 long between walls 5 high, under a lid whose underside is 4.9 mm up. */
const SLOT: Box[] = [[-3, 0, 0, 3, 10, 5], [1.2, 0, 0, 3, 10, 5], [-3, -3, 0, 7.2, 3, 5], [-3, 10, 0, 7.2, 3, 5], [-3, -3, 4.9, 7.2, 16, 1.1]];
/** A step 2 mm high taking the slot's first 0.2 mm of width: too little room is left beside it for a support to start. */
const STEP: Box = [-1, -1, 0, 1.2, 12, 2];
const stls = (boxes: Box[]) => async () => boxes.map(([x, y, z, w, d, h]) => binaryStlOf(boxMesh(w, d, h, [x, y, z])));
const choices = { ...PRINT_DEFAULTS, layerHeight: 0.2, supports: "normal" as const };

test("hand-worked: the slot with a step loses one support, and both files say the same place; without the step, none", async () => {
  // Across: 0.35 mm clear of each wall, x 0.35 to 0.85, and y 0.35 to 9.65. The part, x −3 to 4.2 and y −3 to 13, goes to
  // the middle of the 256 mm bed: moved by (128 − 0.6, 128 − 5) = (127.4, 123). Up: from one gap layer over the step (2.2)
  // to one gap layer under the lid (4.8).
  const want = [127.75, 123.35, 2.2, 128.25, 132.65, 4.8];
  const plain = await sliceStls(kernel, stls([...SLOT, STEP]), choices);
  const file = await printFileOfStls(kernel, stls([...SLOT, STEP]), choices, "textured");
  for (const made of [plain, file]) {
    const out = leftOutSupportsOf(made);
    assert.equal(out.length, 1);
    [...out[0].min, ...out[0].max].forEach((v, i) => assert.ok(Math.abs(v - want[i]) < 1e-4, `${v} for ${want[i]}`));
    assert.match(leftOutSupportsWords(made)!, /^One support was left out .* about 4\.8 mm up, may sag\./);
  }
  assert.equal(leftOutSupportsWords(await sliceStls(kernel, stls(SLOT), choices)), null, "it stands on the bed");
  assert.equal(leftOutSupportsWords(await sliceStls(kernel, stls([...SLOT, STEP]), { ...choices, supports: "off" })), null, "none asked for, none left out");
});
