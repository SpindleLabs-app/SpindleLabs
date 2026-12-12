// Insert ▾'s Gingerbread house (src/demo-gingerbread.ts) on the real kernel: the shipped file is exactly what the code
// makes today, every item builds, every body's mesh is closed with the kernel's volume, seven volumes worked by hand
// agree, no body is pushed into another and every body is coloured; each check also shown failing on a deliberately
// broken input, and the outline helpers checked by hand.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { BodyView } from "@fission/core";
import { nodeKernel } from "../src/node-kernel.ts";
import { CAP_TOP, EAVE_LOW, EAVE_TOP, HOUSE_COLOURS, bulgeLeft, bulgeRight, houseColour, houseDesign, houseProject, mirrorX, paintHouse, roofTop, snowTop, underside } from "../src/demo-gingerbread.ts";
import { checkHouse, handVolumes } from "../src/gingerbread-checks.ts";
import { clashes, uncoloured } from "../src/robot-checks.ts";

const SHIPPED = new URL("../../../workspaces/design/src/samples/gingerbread-house.spindle", import.meta.url);
const near = (a: number, b: number, tol = 1e-9) => Math.abs(a - b) <= tol;

test("hand-worked: the roof's lines and an arc's bulge", () => {
  // Ground 10, eave 100 up, ridge 170 up, half width 80: the underside climbs 70 over 80.
  assert.equal(underside(-80), 110);
  assert.equal(underside(0), 180);
  // A slab 9 thick square to a slope of cos = 80 / √(80² + 70²) = 0.75258 is 9 / 0.75258 = 11.95891 thick straight up.
  assert.ok(near(roofTop(0) - underside(0), 9 / (80 / Math.hypot(80, 70))));
  assert.ok(near(roofTop(0), 191.95891, 1e-5), String(roofTop(0)));
  assert.ok(near(snowTop(-16), roofTop(-16) + 8));
  assert.ok(near(CAP_TOP, snowTop(0) + 5));
  // The eave runs 22 past the wall down the slope: 22 × 0.75258 = 16.557 out, 22 × 0.65850 = 14.487 down.
  assert.ok(near(EAVE_LOW[0], -96.5567, 1e-4) && near(EAVE_LOW[1], 95.5129, 1e-4), String(EAVE_LOW));
  // Its top corner 9 out along the roof's normal (-0.65850, 0.75258).
  assert.ok(near(Math.hypot(EAVE_TOP[0] - EAVE_LOW[0], EAVE_TOP[1] - EAVE_LOW[1]), 9));
  // A chord from (0,0) to (12,0), bulge 4 to the right of the way (downwards): radius (36 + 16) / 8 = 6.5, the centre
  // 2.5 above the middle, and drawn anticlockwise from (0,0) to (12,0) it passes (6,-4).
  const r = bulgeRight([0, 0], [12, 0], 4);
  assert.deepEqual(r.c, [6, 2.5]);
  const l = bulgeLeft([0, 0], [12, 0], 4);
  assert.deepEqual([l.a, l.b, l.c], [[12, 0], [0, 0], [6, -2.5]]);
  // Mirrored across x = 0 an anticlockwise arc stays anticlockwise: its ends swap.
  assert.deepEqual(mirrorX([r]), [{ a: [-12, 0], b: [-0, 0], c: [-6, 2.5] }]);
  assert.deepEqual(mirrorX([{ a: [1, 2], b: [3, 4] }]), [{ a: [-1, 2], b: [-3, 4] }]);
});

test("the gingerbread house: shipped file is what the code makes, and every check passes", async () => {
  const { builder: b, groups } = await houseDesign(nodeKernel());
  try {
    const { failures, lines } = await checkHouse(b);
    assert.deepEqual(failures, []);
    assert.ok(lines.includes("items 298, bodies 207"), lines[0]);
    assert.ok(lines.includes("no body pushed into another"));
    assert.ok(lines.includes("every body coloured"));
    assert.equal(lines.filter((l) => l.startsWith("hand-worked")).length, 7);
    assert.equal(readFileSync(SHIPPED, "utf8"), await houseProject(b), "regenerate with scripts/demo-gingerbread.ts");
    // Only the gumdrop is a Combine (a ball cut flat): the house holds no Join.
    const combines = b.doc.timeline.features.filter((f) => f.intent.type === "combine");
    assert.equal(combines.length, 1);
    assert.equal(combines[0].provenance.self.label, "Cut gumdrop base flat");

    // Deliberate breaks, each on the house's own bodies.
    const views = (await b.views()) as Record<string, BodyView>;
    const ids = Object.keys(views);
    const label = (id: string) => b.doc.timeline.features.find((f) => f.id === id.slice(5).split("/")[0])?.provenance.self.label;
    // The first gumdrop sunk 2 mm into the ridge cap is found; 0.2 mm (under the 0.3 mm the check allows) is not.
    const drop = ids.find((id) => label(id) === "Gumdrop")!;
    const sunk = (dz: number) => ({ ...views[drop], mesh: { ...views[drop].mesh, positions: views[drop].mesh.positions.map((x, i) => (i % 3 === 2 ? x - dz : x)) }, bounds: views[drop].bounds.map((c) => [c[0], c[1], c[2] - dz]) as BodyView["bounds"] });
    const deep = clashes({ ...views, [drop]: sunk(2) }, 0.3);
    assert.ok(deep.some((h) => h.a === drop && label(h.b) === "Ridge cap" && Math.abs(h.deepest - 2) < 0.05), JSON.stringify(deep.map((h) => [label(h.a), label(h.b), h.deepest])));
    assert.deepEqual(clashes({ ...views, [drop]: sunk(0.2) }, 0.3), []);
    // A hand-worked volume 0.1% off would be caught: the kernel's door is exact to 1e-9.
    const door = handVolumes().find(([n]) => n === "Door")![1];
    assert.ok(Math.abs(views[ids.find((id) => label(id) === "Door")!].volume - door) <= 1e-9 * door);
    assert.ok(Math.abs(views[ids.find((id) => label(id) === "Door")!].volume - door * 1.001) > 1e-9 * door);

    // Colours (step 66b): gingerbread walls, icing trim, a brick chimney, every gumdrop its own sweet colour.
    assert.equal(b.doc.colours?.[groups["Walls (ginger)"][0]], "#b06a34");
    assert.equal(b.doc.colours?.[groups["Chimney (brick)"][0]], "#a8432c");
    assert.equal(b.doc.colours?.[groups["Gable trim (icing)"][1]], "#fbfaf4", "the back trim, a mirrored copy, coloured too");
    assert.equal(groups["Candy cane stripes (red)"].length, 16);
    assert.equal(groups["Baubles (red)"].length, 16, "8 round each tree's lower tier, the second tree mirrored");
    for (const g of Object.keys(groups)) assert.ok(Object.values(HOUSE_COLOURS).includes(houseColour(g)), g);
    assert.throws(() => houseColour("Walls"), /names no known colour/);
    assert.throws(() => houseColour("Walls (gingr)"), /names no known colour/);
    // A body left out is found; a group naming an id that is no body is refused by Design's own edit.
    const wall = groups["Walls (ginger)"][0];
    const { [wall]: _gone, ...missing } = b.doc.colours ?? {};
    assert.deepEqual(uncoloured(missing, ids), [wall]);
    assert.deepEqual(uncoloured(b.doc.colours, ids), []);
    assert.throws(() => paintHouse(b.doc, { "Ghost (red)": ["body:feature-99999"] }), /no item feature-99999/);
  } finally {
    await b.done();
  }
});
