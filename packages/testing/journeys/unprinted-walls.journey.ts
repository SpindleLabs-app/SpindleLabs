// The thicknesses the thin-wall warning names (print's unprintedWords), sliced by the shipped engine: a wall it says prints
// full does, at every quality and wall count SliceLab offers, and the one it says keeps a gap does (bug-reports #37: a
// 1.2 mm wall was told to be at least 0.65 mm thick, and 0.65 mm itself is left out at 0.08 mm layers).
import { test } from "node:test";
import assert from "node:assert/strict";
import { PRINT_DEFAULTS, QUALITY_OPTIONS, sliceStls, unprintedWords, WALL_OPTIONS } from "@fission/print";
import { partDocument } from "../../../workspaces/design/src/document.ts";
import { bodyFeatures } from "../../../workspaces/design/src/browser.ts";
import { endSpec } from "../../../workspaces/design/src/move-tool.ts";
import { nodeKernel } from "../src/node-kernel.ts";

const kernel = nodeKernel();
/** A straight wall `t` mm thick, 30 mm long and 3 mm high, as Design exports it. */
async function wall(t: number): Promise<Uint8Array> {
  const doc = partDocument("box", t, 30, 3);
  const body = await kernel.call("body_build", await endSpec(kernel, doc, bodyFeatures(doc)[0]));
  return (await kernel.call("body_stl", body, "wall")).bytes;
}
/** The share of the wall (t × 30 × 3 mm³) the engine says it leaves out. */
const left = async (stl: Uint8Array, t: number, layerHeight: number, walls: number) => (await sliceStls(kernel, async () => [stl], { ...PRINT_DEFAULTS, layerHeight, walls })).unprintedVolume / (t * 90);

test("walls 0.7 mm and 3 mm thick, which the words say print full, get no warning at any quality or wall count (bug-reports #66)", async () => {
  assert.match(unprintedWords({ unprintedVolume: 1 })!, /Walls 0\.7 mm or 3 mm thick print full/);
  for (const t of [0.7, 3]) {
    const stl = await wall(t);
    for (const { value } of QUALITY_OPTIONS) for (const walls of WALL_OPTIONS) assert.equal(unprintedWords({ unprintedVolume: (await left(stl, t, value, walls)) * t * 90 }), null, `${t} mm at ${value} mm layers, ${walls} walls`);
  }
});

test("a 1.3 mm wall prints all but a hair (under 0.5 % left out) at every quality and wall count, as the words say, and is warned of", async () => {
  assert.match(unprintedWords({ unprintedVolume: 1 })!, /1\.3 mm all but a hair/);
  const stl = await wall(1.3);
  for (const { value } of QUALITY_OPTIONS) for (const walls of WALL_OPTIONS) assert.ok((await left(stl, 1.3, value, walls)) < 0.005, `${value} mm layers, ${walls} walls`);
  // By hand, two walls at 0.2 mm: only the 0.2 mm first layer, its wide lines leaving 0.0429 mm down the middle of
  // 30 − 0.3 − 1.0 = 28.7 mm: 0.0429 × 28.7 × 0.2 = 0.246 mm³.
  const mm3 = (await left(stl, 1.3, 0.2, 2)) * 1.3 * 90;
  assert.ok(Math.abs(mm3 - 0.246) < 0.005, String(mm3));
});

test("a 1 mm wall keeps the gap the words speak of, with the default two walls", async () => {
  // Two 0.42 mm lines leave 1 − 0.84 = 0.16 mm down the middle, 16 % of it, and the lines' rounded sides a little more.
  const share = await left(await wall(1), 1, 0.2, 2);
  assert.ok(share > 0.15 && share < 0.25, String(share));
});
