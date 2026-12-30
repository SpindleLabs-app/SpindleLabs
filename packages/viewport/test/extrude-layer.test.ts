// Which offered outline a click in the view picks (ExtrudeLayer.profileAt):
// two closed sketches on one plane, a small circle drawn inside a big
// rectangle. Coplanar outlines are as far away, so the click inside the
// circle (which the user sees as the circle) picked whichever was listed
// first, and with the rectangle first the circle could never be picked or
// hovered in the view; now the smaller region wins, as in Fusion.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { OfferedProfile, Plane } from "@fission/core";
import { EXTRUDE_COLOURS as COLOURS, ExtrudeLayer, FILL_OPACITY, PREVIEW_OPACITY, RED_PREVIEW_OPACITY, TIE_REL } from "../src/extrude-layer.ts";
import { outlineArea } from "../src/extrude-pick.ts";

const XY: Plane = { origin: [0, 0, 0], xAxis: [1, 0, 0], normal: [0, 0, 1] };
const rectangle: OfferedProfile = { id: "sketch-1", plane: XY, outline: { outer: { path: { corners: [0, 0, 40, 0, 40, 30, 0, 30], bulges: [] } }, holes: [] } };
const circle: OfferedProfile = { id: "sketch-2", plane: XY, outline: { outer: { circle: { center: [20, 15], radius: 5 } }, holes: [] } };

function pickAt(profiles: OfferedProfile[], x: number, y: number) {
  const layer = new ExtrudeLayer();
  layer.show({ profiles, chosen: null, preview: null, arrow: null });
  // Looking straight down at (x, y) from 100 mm above XY; no body in the way.
  return layer.profileAt([x, y, 100], [0, 0, -1], null);
}

test("a click inside a small circle drawn inside a bigger rectangle on the same plane picks the circle, whichever is listed first", () => {
  // (20, 15) is the circle's centre: inside both outlines; the circle (25π = 78.5 mm²) is smaller than the rectangle (1200 mm²).
  assert.equal(pickAt([circle, rectangle], 20, 15), "sketch-2", "circle listed first");
  assert.equal(pickAt([rectangle, circle], 20, 15), "sketch-2", "rectangle listed first (Sketch 1 drawn first, the usual order)");
});

test("control: a click in the rectangle outside the circle picks the rectangle", () => {
  assert.equal(pickAt([rectangle, circle], 2, 2), "sketch-1");
  assert.equal(pickAt([circle, rectangle], 2, 2), "sketch-1");
});

test("the nearer outline still wins over a smaller one behind it: the circle's plane TIE_REL × 0.9 below is as near, 1.1 × is further", () => {
  // Seen from 100 mm above XY: the rectangle at 100 mm, the circle on a plane dz below it at 100 + dz. Within
  // TIE_REL × 100 they are as near and the smaller (the circle) wins; past it the rectangle is nearer and wins.
  const lowered = (dz: number): OfferedProfile => ({ ...circle, plane: { ...XY, origin: [0, 0, -dz] } });
  assert.equal(pickAt([rectangle, lowered(0.9 * TIE_REL * 100)], 20, 15), "sketch-2");
  assert.equal(pickAt([rectangle, lowered(1.1 * TIE_REL * 100)], 20, 15), "sketch-1");
});

test("hand-worked: outline areas, a rectangle with a hole and a half disc", () => {
  // 40 × 30 less a hole of radius 5: 1200 − 25π = 1121.460…
  const holed = { outer: rectangle.outline.outer, holes: [circle.outline.outer] };
  assert.ok(Math.abs(outlineArea(holed) - (1200 - 25 * Math.PI)) < 1e-9, `${outlineArea(holed)}`);
  // (−10, 0) to (10, 0), then back round with bulge 1 (a half turn): the half disc of radius 10, 50π = 157.08…
  const half = { outer: { path: { corners: [-10, 0, 10, 0], bulges: [0, 1] } }, holes: [] };
  assert.ok(Math.abs(outlineArea(half) - 50 * Math.PI) < 1e-9, `${outlineArea(half)}`);
  // A 10 × 10 square (counter-clockwise) whose top, run (10, 10) to (0, 10), bulges in by a quarter turn (bulge −tan(θ/4),
  // θ = π/2): r = chord / (2 sin(θ/2)) = 10/√2, so 100 less the segment r²(θ − sin θ)/2 = 25(π/2 − 1): 85.73…
  const dented = { outer: { path: { corners: [0, 0, 10, 0, 10, 10, 0, 10], bulges: [0, 0, -Math.tan(Math.PI / 8), 0] } }, holes: [] };
  assert.ok(Math.abs(outlineArea(dented) - (100 - 25 * (Math.PI / 2 - 1))) < 1e-9, `${outlineArea(dented)}`);
});

test("the preview's colour (live previews batch 3): blue, red for a Cut, amber for an Intersect, in both themes, and redrawn when only the colour changes", async () => {
  const { previewColour, EXTRUDE_COLOURS } = await import("../src/extrude-layer.ts");
  const { setViewTheme } = await import("../src/view-theme.ts");
  const THREE = await import("three");
  for (const theme of ["dark", "light"] as const) {
    setViewTheme(theme);
    assert.equal(previewColour({}), EXTRUDE_COLOURS.preview);
    assert.equal(previewColour({ cut: true }), EXTRUDE_COLOURS.refused);
    assert.equal(previewColour({ intersect: true }), EXTRUDE_COLOURS.intersect);
    assert.equal(previewColour(null), EXTRUDE_COLOURS.preview);
    assert.notEqual(EXTRUDE_COLOURS.intersect, EXTRUDE_COLOURS.refused);
    assert.notEqual(EXTRUDE_COLOURS.intersect, EXTRUDE_COLOURS.preview);
  }
  setViewTheme("dark");
  const tri = { positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], normals: [0, 0, 1, 0, 0, 1, 0, 0, 1], indices: [0, 1, 2], triangle_faces: [0], edge_lines: [0, 0, 0, 1, 0, 0], edge_line_edges: [0] };
  const layer = new ExtrudeLayer();
  const colourNow = () => {
    let c: number | null = null;
    layer.group.traverse((o) => {
      if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshStandardMaterial) c = o.material.color.getHex();
    });
    return c;
  };
  // The same mesh shown again with another operation's colour: drawn again in that colour (a Join switched to Intersect).
  layer.show({ profiles: [], chosen: null, preview: tri, arrow: null });
  assert.equal(colourNow(), new THREE.Color(EXTRUDE_COLOURS.preview).getHex());
  layer.show({ profiles: [], chosen: null, preview: tri, arrow: null, intersect: true });
  assert.equal(colourNow(), new THREE.Color(EXTRUDE_COLOURS.intersect).getHex());
  layer.show({ profiles: [], chosen: null, preview: tri, arrow: null, cut: true });
  assert.equal(colourNow(), new THREE.Color(EXTRUDE_COLOURS.refused).getHex());
});

test("a region that can't be extruded is drawn red and stronger than the ones that can, and a red preview stronger than a blue one", async () => {
  const THREE = await import("three");
  const layer = new ExtrudeLayer();
  const tri = { positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], normals: [0, 0, 1, 0, 0, 1, 0, 0, 1], indices: [0, 1, 2], triangle_faces: [0], edge_lines: [0, 0, 0, 1, 0, 0], edge_line_edges: [0] };
  const seen = () => {
    const out: [number, number][] = [];
    layer.group.traverse((o) => {
      if (o instanceof THREE.Mesh && (o.material instanceof THREE.MeshBasicMaterial || o.material instanceof THREE.MeshStandardMaterial) && o.material.opacity < 1) out.push([o.material.color.getHex(), o.material.opacity]);
    });
    return out;
  };
  layer.show({ profiles: [circle, { ...rectangle, refused: "too thin" }], chosen: null, preview: null, arrow: null });
  const [blue, red] = [COLOURS.fill, COLOURS.refused];
  assert.deepEqual(seen().sort((a, b) => a[1] - b[1]), [[blue, FILL_OPACITY.offered], [red, FILL_OPACITY.refused]]);
  assert.ok(FILL_OPACITY.refused > FILL_OPACITY.offered && RED_PREVIEW_OPACITY > PREVIEW_OPACITY);
  layer.show({ profiles: [], chosen: null, preview: tri, arrow: null, cut: true });
  assert.deepEqual(seen(), [[red, RED_PREVIEW_OPACITY]]);
  layer.show({ profiles: [], chosen: null, preview: tri, arrow: null });
  assert.deepEqual(seen(), [[COLOURS.preview, PREVIEW_OPACITY]]);
});
