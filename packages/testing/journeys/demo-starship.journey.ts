// Insert ▾'s Starship (src/demo-starship.ts) on the real kernel: the shipped file is exactly what the code makes today,
// every item builds, every body's mesh is closed with the kernel's volume, eight volumes worked by hand agree, no body
// is pushed into another and every body is coloured; each check also shown failing on a deliberately broken input, and
// the outline helpers (inset, clip, the deck's plates, the dot-matrix letters) checked by hand.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { BodyView } from "@fission/core";
import { nodeKernel } from "../src/node-kernel.ts";
import { area2, BRIDGE, clip, clipBox, deckPlates, dots, halfWidthAt, HULL, insidePoly, inset, KEEL, NAME, paintShip, SHIP_COLOURS, shipColour, shipDesign, shipProject, UPPER, hullTopAt } from "../src/demo-starship.ts";
import { checkShip, handVolumes } from "../src/starship-checks.ts";
import { clashes, uncoloured } from "../src/robot-checks.ts";

const SHIPPED = new URL("../../../workspaces/design/src/samples/starship.spindle", import.meta.url);
const near = (a: number, b: number, tol = 1e-9) => Math.abs(a - b) <= tol;

test("hand-worked: inset, clip, the hull's outline and the deck's plates", () => {
  // A 10 × 10 square moved in by 2 is the 6 × 6 square from (2, 2); moved out by 1 the 12 × 12 from (-1, -1).
  const sq: [number, number][] = [[0, 0], [10, 0], [10, 10], [0, 10]];
  assert.deepEqual(inset(sq, 2).map((p) => p.map((x) => +x.toFixed(9))), [[2, 2], [8, 2], [8, 8], [2, 8]]);
  assert.deepEqual(inset(sq, -1).map((p) => p.map((x) => +x.toFixed(9))), [[-1, -1], [11, -1], [11, 11], [-1, 11]]);
  // Clipped to x ≤ 4 it is 4 × 10 (area 40); to the box [2, 4] × [-5, 3] it is 2 × 3.
  assert.equal(area2(clip(sq, 1, 0, 4)) / 2, 40);
  assert.equal(area2(clipBox(sq, 2, 4, -5, 3)) / 2, 6);
  // Wholly outside: nothing left.
  assert.deepEqual(clip(sq, 1, 0, -1), []);
  // The hull: anticlockwise, 15 corners (the nose, then 7 down each side), the nose at (230, 0); 52 wide each side at x = 0, 24 at x = 150, 33 at 105.
  assert.ok(area2(HULL) > 0);
  assert.equal(HULL.length, 15);
  assert.deepEqual(HULL[0], [230, 0]);
  assert.equal(halfWidthAt(0), 52);
  assert.equal(halfWidthAt(150), 24);
  assert.ok(near(halfWidthAt(105), 33));
  assert.throws(() => halfWidthAt(300), /off the hull/);
  // The nose chamfer: 196 up to x = 150, 184 at the tip, 190 half way.
  assert.equal(hullTopAt(100), 196);
  assert.equal(hullTopAt(230), 184);
  assert.equal(hullTopAt(190), 190);
  // The keel and upper hull lie inside the hull; the bridge is anticlockwise.
  for (const p of [...KEEL, ...UPPER]) assert.ok(insidePoly(p, HULL), String(p));
  assert.ok(area2(BRIDGE) > 0);
  // The deck's plates: each inside the upper hull, none overlapping another (their corners never inside another),
  // none reaching the spine (|y| < 9) or past the brow (x 128).
  const plates = deckPlates();
  // 12 columns, two strips each side: 48 cells, less those the outline leaves too small (the stern and the narrow
  // strips by the antenna deck and bridge): 36, pinned so a change to the grid is seen.
  assert.equal(plates.length, 36);
  for (const [i, pl] of plates.entries()) {
    for (const p of pl) {
      assert.ok(Math.abs(p[1]) >= 9.99 && p[0] <= 126.5 + 1e-9, String(p));
      assert.ok(insidePoly(p, inset(UPPER, 1.9)), `plate ${i} at ${p}`);
      for (const [j, other] of plates.entries()) if (j !== i) assert.ok(!insidePoly(p, inset(other, 0.01)), `plate ${i} inside plate ${j}`);
    }
  }
});

test("hand-worked: the nameplate's dot-matrix letters", () => {
  // "I" alone: 11 dots (3 on top, 5 down the middle, 3 at the foot), 5 columns of 2 mm (10 wide) centred on 0: its
  // first dot, top row's column 1, is at x = -5 + 2 = -3, z = 3 rows up less half a dot = 5.
  const i = dots("I", [0, 0], 2);
  assert.equal(i.length, 11);
  assert.deepEqual(i[0], [-3, 5]);
  // "SPINDLE-1": 9 letters, 53 columns of 2 mm, 106 mm wide (the S's second row lights column 0).
  // Dots counted row by row: S 4+1+1+3+1+1+4, P 4+2+2+4+1+1+1, I 11, N 2+3+3+3+2+2+2, D 4+2+2+2+2+2+4, L 6+5,
  // E 5+1+1+4+1+1+5, - 4, 1 1+2+1+1+1+1+3.
  const name = dots(NAME, [0, 0], 2);
  assert.equal(name.length, 15 + 15 + 11 + 17 + 18 + 11 + 18 + 4 + 10);
  assert.equal(Math.min(...name.map((p) => p[0])), -53);
  // The 1 lights columns 1 to 3 of its last five, so the dots end at column 51 (x = 51), 2 short of the right edge.
  assert.equal(Math.max(...name.map((p) => p[0])) + 2, 51);
  assert.throws(() => dots("Q", [0, 0], 2), /no glyph for Q/);
});

test("the starship: shipped file is what the code makes, and every check passes", async () => {
  const { builder: b, groups } = await shipDesign(nodeKernel());
  try {
    const { failures, lines } = await checkShip(b);
    assert.deepEqual(failures, []);
    assert.ok(lines.includes("items 465, bodies 666"), lines[0]);
    assert.ok(lines.includes("no body pushed into another"));
    assert.ok(lines.includes("every body coloured"));
    assert.equal(lines.filter((l) => l.startsWith("hand-worked")).length, 8);
    assert.equal(readFileSync(SHIPPED, "utf8"), await shipProject(b), "regenerate with scripts/demo-starship.ts");
    // The Combines are the four flat cuts: two chamfers on the hull, one on the brow, the engine block's vents.
    const combines = b.doc.timeline.features.filter((f) => f.intent.type === "combine").map((f) => f.provenance.self.label);
    assert.deepEqual(combines, ["Chamfer the keel's nose", "Chamfer the nose", "Chamfer the brow", "Cut the engine block's vents"]);

    // Deliberate breaks, each on the ship's own bodies.
    const views = (await b.views()) as Record<string, BodyView>;
    const ids = Object.keys(views);
    const label = (id: string) => b.doc.timeline.features.find((f) => f.id === id.slice(5).split("/")[0])?.provenance.self.label;
    // The chin sensor pushed 2 mm up into the keel is found; 0.2 mm (under the 0.3 mm the check allows) is not.
    const chin = ids.find((id) => label(id) === "Chin sensor")!;
    const raised = (dz: number) => ({ ...views[chin], mesh: { ...views[chin].mesh, positions: views[chin].mesh.positions.map((x, i) => (i % 3 === 2 ? x + dz : x)) }, bounds: views[chin].bounds.map((c) => [c[0], c[1], c[2] + dz]) as BodyView["bounds"] });
    const deep = clashes({ ...views, [chin]: raised(2) }, 0.3);
    assert.ok(deep.some((h) => h.a === chin && label(h.b) === "Keel" && h.deepest > 1.8 && h.deepest < 2.05), JSON.stringify(deep.map((h) => [label(h.a), label(h.b), h.deepest])));
    assert.deepEqual(clashes({ ...views, [chin]: raised(0.2) }, 0.3), []);
    // A hand-worked volume 0.1% off would be caught: the kernel's spine is exact to 1e-9.
    const spine = handVolumes().find(([n]) => n === "Spine")![1];
    const got = views[ids.find((id) => label(id) === "Spine")!].volume;
    assert.ok(Math.abs(got - spine) <= 1e-9 * spine);
    assert.ok(Math.abs(got - spine * 1.001) > 1e-9 * spine);

    // Colours (step 66b): the nacelles' three rings, port red and starboard green, the nameplate's lit letters.
    assert.equal(b.doc.colours?.[groups["Nacelle rings (cyan)"][0]], "#33e6ff");
    assert.equal(b.doc.colours?.[groups["Port light (navred)"][0]], "#ff2f3f");
    assert.equal(b.doc.colours?.[groups["Starboard light (green)"][0]], "#2ee06a");
    assert.equal(groups["Nameplate letters (pixel)"].length, 119, "one body per lit dot of SPINDLE-1");
    for (const g of Object.keys(groups)) assert.ok(Object.values(SHIP_COLOURS).includes(shipColour(g)), g);
    assert.throws(() => shipColour("Wings"), /names no known colour/);
    assert.throws(() => shipColour("Wings (mauve)"), /names no known colour/);
    // A body left out is found; a group naming an id that is no body is refused by Design's own edit.
    const wing = groups["Wings (mid)"][0];
    const { [wing]: _gone, ...missing } = b.doc.colours ?? {};
    assert.deepEqual(uncoloured(missing, ids), [wing]);
    assert.deepEqual(uncoloured(b.doc.colours, ids), []);
    assert.throws(() => paintShip(b.doc, { "Ghost (red)": ["body:feature-99999"] }), /no item feature-99999/);
  } finally {
    await b.done();
  }
});
