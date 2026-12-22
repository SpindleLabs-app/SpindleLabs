// The bed as DXF (dxf.ts), worked by hand. An outside reader's check (ezdxf) is recorded in docs/progress/laser.md, step L1a.
import { test } from "node:test";
import assert from "node:assert/strict";
import { bulgeNumber, sheetDxf } from "../src/dxf.ts";
import { cutOrder, sheetSvg, type Layout } from "../src/sheet.ts";

const BED = { width: 100, height: 50 };

test("hand-worked: a slot with a round hole is one closed POLYLINE with its bulges and one CIRCLE, in mm, on the CUT layer", () => {
  // The slot (10,0) (50,0) (50,20) (10,20), bulges 0, 1, 0, 1: the half circles start at the 2nd and 4th corners,
  // so only those VERTEX entries carry a 42 (a 0 bulge is left out). The hole: centre (30, 10), radius 4.
  const layout: Layout = {
    placed: [{ id: "s", label: "Slot", x: 0, y: 0, width: 60, height: 20, outline: { outer: { path: { corners: [10, 0, 50, 0, 50, 20, 10, 20], bulges: [0, 1, 0, 1] } }, holes: [{ circle: { center: [30, 10], radius: 4 } }] } }],
    left: [],
  };
  const dxf = sheetDxf(layout, BED);
  const entities = dxf.slice(dxf.indexOf("ENTITIES\n") + "ENTITIES\n".length, dxf.lastIndexOf("0\nENDSEC"));
  const v = (x: number, y: number) => `0\nVERTEX\n8\nCUT\n10\n${x}\n20\n${y}\n30\n0\n`;
  assert.equal(
    entities,
    "0\nCIRCLE\n8\nCUT\n10\n30\n20\n10\n30\n0\n40\n4\n" + // the hole first, while the sheet still holds the slot (bug-reports #37)
      "0\nPOLYLINE\n8\nCUT\n66\n1\n10\n0\n20\n0\n30\n0\n70\n1\n" + v(10, 0) + v(50, 0) + "42\n1\n" + v(50, 20) + v(10, 20) + "42\n1\n" + "0\nSEQEND\n8\nCUT\n",
  );
});

test("the header says R12 and millimetres, the extents are the bed, the three layers are in the table with their colours, and it ends with EOF", () => {
  const dxf = sheetDxf({ placed: [], left: [] }, BED);
  assert.ok(dxf.startsWith("0\nSECTION\n2\nHEADER\n9\n$ACADVER\n1\nAC1009\n9\n$INSUNITS\n70\n4\n9\n$MEASUREMENT\n70\n1\n"));
  assert.match(dxf, /9\n\$EXTMAX\n10\n100\n20\n50\n30\n0\n/);
  // The DXF colour table's numbers: 1 red, 5 blue, 7 black or white (the colour a laser program's own layers start
  // with for cut, score and engrave). The table says it holds 3 layers (group 70 after TABLE/LAYER).
  assert.match(dxf, /0\nTABLE\n2\nLAYER\n70\n3\n0\nLAYER\n2\nENGRAVE\n70\n0\n62\n7\n6\nCONTINUOUS\n0\nLAYER\n2\nSCORE\n70\n0\n62\n5\n6\nCONTINUOUS\n0\nLAYER\n2\nCUT\n70\n0\n62\n1\n6\nCONTINUOUS\n0\nENDTAB\n/);
  assert.ok(dxf.endsWith("0\nEOF\n"));
  // Every group code is followed by its value: an even number of lines before the final newline.
  assert.equal(dxf.trimEnd().split("\n").length % 2, 0);
});

test("bulges keep 15 decimals (a small one's rounding would move a long arc), points 6", () => {
  // tan(π/8) = √2 − 1 = 0.41421356237309504…, to 15 decimals 0.414213562373095.
  assert.equal(bulgeNumber(Math.tan(Math.PI / 8)), "0.414213562373095");
  assert.equal(bulgeNumber(1), "1");
  assert.equal(bulgeNumber(-1e-9), "-0.000000001");
  assert.equal(bulgeNumber(-1e-17), "0"); // never "-0"
  // A 100 mm chord with bulge 1.4e-6: the arc's height is b·c/2 = 70 nm. Six decimals would round b to 1e-6 and
  // move the arc 20 nm, twice the kernel's 10 nm; fifteen keep it.
  assert.equal(bulgeNumber(1.4e-6), "0.0000014");
  const layout: Layout = { placed: [{ id: "a", label: "a", x: 0, y: 0, width: 1, height: 1, outline: { outer: { path: { corners: [0.1234567, 0, 1, 0, 1, 1], bulges: [] } }, holes: [] } }], left: [] };
  assert.match(sheetDxf(layout, BED), /10\n0.123457\n/);
});

test("hand-worked: each part's loops on its layer, engrave first, then score, then cut; a part not named is cut", () => {
  // Three parts: a cut square, an engraved ring (outer square, round hole), a scored circle; written in that layer order
  // whatever order they sit on the bed.
  const sq = (x: number) => ({ path: { corners: [x, 0, x + 10, 0, x + 10, 10, x, 10], bulges: [] } });
  const layout: Layout = {
    placed: [
      { id: "c", label: "Cut", x: 0, y: 0, width: 10, height: 10, outline: { outer: sq(0), holes: [] } },
      { id: "e", label: "Engraved", x: 20, y: 0, width: 10, height: 10, outline: { outer: sq(20), holes: [{ circle: { center: [25, 5], radius: 2 } }] } },
      { id: "s", label: "Scored", x: 40, y: 0, width: 10, height: 10, outline: { outer: { circle: { center: [45, 5], radius: 5 } }, holes: [] } },
    ],
    left: [],
  };
  const dxf = sheetDxf(layout, BED, { e: "engrave", s: "score" });
  const entities = dxf.slice(dxf.indexOf("ENTITIES\n"));
  // Each entity's type and layer, in order: the engraved square's hole and the square, the scored circle, the cut square.
  const kinds = [...entities.matchAll(/0\n(POLYLINE|CIRCLE)\n8\n(\w+)\n/g)].map((m) => `${m[1]} ${m[2]}`);
  assert.deepEqual(kinds, ["CIRCLE ENGRAVE", "POLYLINE ENGRAVE", "CIRCLE SCORE", "POLYLINE CUT"]);
  // Every VERTEX and SEQEND sits on its POLYLINE's layer.
  assert.deepEqual([...entities.matchAll(/0\nVERTEX\n8\n(\w+)\n10\n(\d+)\n/g)].map((m) => `${m[1]} ${m[2]}`), ["ENGRAVE 20", "ENGRAVE 30", "ENGRAVE 30", "ENGRAVE 20", "CUT 0", "CUT 10", "CUT 10", "CUT 0"]);
  assert.deepEqual([...entities.matchAll(/0\nSEQEND\n8\n(\w+)\n/g)].map((m) => m[1]), ["ENGRAVE", "CUT"]);
  // Nothing named: all three on CUT, in the bed's order.
  const plain = sheetDxf(layout, BED);
  assert.deepEqual([...plain.slice(plain.indexOf("ENTITIES\n")).matchAll(/0\n(POLYLINE|CIRCLE)\n8\n(\w+)\n/g)].map((m) => `${m[1]} ${m[2]}`), ["POLYLINE CUT", "CIRCLE CUT", "POLYLINE CUT", "CIRCLE CUT"]);
});

test("a part lying in another's hole is cut before it, in the DXF and the SVG; parts side by side keep their order (bug-reports #37)", () => {
  // A 60 mm frame with a 40 mm window; a 20 mm tile in the window with a 5 mm hole; a 10 mm square beside them. In the
  // file's order, by hand: the tile's hole and the tile (inside the window), then the window, the frame, the square.
  const sq = (x: number, y: number, s: number) => ({ path: { corners: [x, y, x + s, y, x + s, y + s, x, y + s], bulges: [] } });
  const placed = [
    { id: "frame", label: "Frame", x: 0, y: 0, width: 60, height: 60, outline: { outer: sq(0, 0, 60), holes: [sq(10, 10, 40)] } },
    { id: "side", label: "Side", x: 70, y: 0, width: 10, height: 10, outline: { outer: sq(70, 0, 10), holes: [] } },
    { id: "tile", label: "Tile", x: 20, y: 20, width: 20, height: 20, outline: { outer: sq(20, 20, 20), holes: [sq(27, 27, 5)] } },
  ];
  const bed = { width: 100, height: 100 };
  const starts = [...sheetDxf({ placed, left: [] }, bed).matchAll(/0\nPOLYLINE\n[^]*?0\nVERTEX\n8\nCUT\n10\n(\d+)\n/g)].map((m) => Number(m[1]));
  assert.deepEqual(starts, [27, 20, 10, 0, 70]);
  const svg = [...sheetSvg({ placed, left: [] }, bed).matchAll(/M(\d+) -/g)].map((m) => Number(m[1]));
  // The frame starts at "M0 0", with no minus: only the four loops off the bottom edge are caught, in the same order.
  assert.deepEqual(svg, [27, 20, 10]);
  assert.deepEqual(cutOrder(placed).map((p) => p.id), ["tile", "frame", "side"]);
  // Boxes that only overlap, and two that are the same, keep the bed's order.
  const at = (id: string, x: number, width: number) => ({ id, x, y: 0, width, height: 10 });
  assert.deepEqual(cutOrder([at("a", 0, 10), at("b", 5, 10), at("c", 0, 10)]).map((p) => p.id), ["a", "b", "c"]);
});
