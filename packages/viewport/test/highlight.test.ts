import { test } from "node:test";
import assert from "node:assert/strict";
import { NO_HIGHLIGHT, SEVERITY_COLOURS } from "@fission/core";
import { BASE_COLOUR, EDGE_COLOUR, EDGE_WIDTH_PX, HOVER_MIX, MARKED_EDGE_PX, SELECTED_MIX, SELECTION_COLOUR, edgeSegments, faceMixes, segmentColours, tint } from "../src/highlight.ts";

const near = (a: number[], b: number[]) => a.every((x, i) => Math.abs(x - b[i]) < 1e-12);

test("tint moves a colour the given fraction of the way, worked by hand", () => {
  // Black towards white by 0.25 is 0.25 grey; 0 keeps, 1 replaces.
  assert.ok(near(tint([0, 0, 0], [1, 1, 1], 0.25), [0.25, 0.25, 0.25]));
  // (0.2, 0.4, 0.8) towards (1, 0, 0) by 0.5: halfway on each channel = (0.6, 0.2, 0.4).
  assert.ok(near(tint([0.2, 0.4, 0.8], [1, 0, 0], 0.5), [0.6, 0.2, 0.4]));
  assert.ok(near(tint([0.2, 0.4, 0.8], [1, 0, 0], 0), [0.2, 0.4, 0.8]));
  assert.ok(near(tint([0.2, 0.4, 0.8], [1, 0, 0], 1), [1, 0, 0]));
});

test("selected faces are tinted, the hovered one less, everything when the body is selected", () => {
  // A box: face k owns triangles 2k and 2k+1.
  const triangleFaces = [0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5];
  assert.deepEqual(faceMixes(triangleFaces, NO_HIGHLIGHT, null), Array(12).fill(0));
  const S = SELECTED_MIX, H = HOVER_MIX;
  assert.deepEqual(faceMixes(triangleFaces, { body: false, faces: [1, 4], edges: [] }, 2), [0, 0, S, S, H, H, 0, 0, S, S, 0, 0]);
  // Hovering a selected face keeps it selected.
  assert.deepEqual(faceMixes(triangleFaces, { body: false, faces: [1], edges: [] }, 1).slice(2, 4), [S, S]);
  assert.deepEqual(faceMixes(triangleFaces, { body: true, faces: [], edges: [] }, 3), Array(12).fill(S));
  // An index the body does not have (a selection from before an edit) tints nothing.
  assert.deepEqual(faceMixes(triangleFaces, { body: false, faces: [9], edges: [] }, 7), Array(12).fill(0));
  assert.ok(S > H && H > 0, "selected stands out more than hovered");
});

test("selected and hovered edges are drawn in the selection colour, others black", () => {
  // Edge 4 has segments 0 and 1, edge 8 segment 2, edge 0 segment 3.
  const labels = [4, 4, 8, 0];
  const half = tint(EDGE_COLOUR, SELECTION_COLOUR, 0.5);
  assert.deepEqual(segmentColours(labels, { body: false, faces: [], edges: [4] }, 0), [SELECTION_COLOUR, SELECTION_COLOUR, EDGE_COLOUR, half]);
  // Selecting the body or a face leaves edges black.
  assert.deepEqual(segmentColours(labels, { body: true, faces: [0], edges: [] }, null), Array(4).fill(EDGE_COLOUR));
});

test("a selected face under an overlay still shows the overlay", () => {
  // Overlays stay visible: tinted warning orange differs from tinted plain grey
  // and from the selection colour itself, and keeps more red than green would.
  const plain = tint(BASE_COLOUR, SELECTION_COLOUR, SELECTED_MIX);
  const warned = tint(SEVERITY_COLOURS.warning, SELECTION_COLOUR, SELECTED_MIX);
  assert.ok(!near(plain, warned) && !near(warned, SELECTION_COLOUR));
  // Red channel, the selection's red 74/255 ≈ 0.2902: 0.96 + (0.2902 − 0.96)·0.6 = 0.384 + 0.1741 = 0.5581,
  // against grey's 154/255 ≈ 0.6039: 0.6039 + (0.2902 − 0.6039)·0.6 = 0.2416 + 0.1741 = 0.4157.
  assert.ok(Math.abs(warned[0] - 0.5581) < 1e-4 && Math.abs(plain[0] - 0.4157) < 1e-4 && warned[0] > plain[0]);
  // The selection colour is none of the overlay colours, by a margin the eye sees (0.25 in sRGB 0–1;
  // the nearest, info's violet: √(0.37² + 0.16² + 0.05²) ≈ 0.41).
  for (const c of Object.values(SEVERITY_COLOURS)) assert.ok(Math.hypot(...c.map((x, i) => x - SELECTION_COLOUR[i])) > 0.25, `overlay ${c} too near the selection`);
  assert.ok(Math.abs(Math.hypot(...SEVERITY_COLOURS.info.map((x, i) => x - SELECTION_COLOUR[i])) - 0.405) < 0.01);
});

test("a picked edge's segments are its own six numbers each, in the order the body lists them", () => {
  // Four segments from (10s, …) to (10s + 3, …), so segment s is the numbers 10s to 10s + 5: edge 7 has segments 0 and 2, edge 3 segment 1, edge 5 segment 3.
  const lines = [0, 1, 2, 3, 4, 5, 10, 11, 12, 13, 14, 15, 20, 21, 22, 23, 24, 25, 30, 31, 32, 33, 34, 35];
  const edges = [7, 3, 7, 5];
  assert.deepEqual(edgeSegments(lines, edges, [3]), [10, 11, 12, 13, 14, 15]);
  // An edge in two pieces: both, and nothing of the edge between them.
  assert.deepEqual(edgeSegments(lines, edges, [7]), [0, 1, 2, 3, 4, 5, 20, 21, 22, 23, 24, 25]);
  // Two edges picked, in either order; the last segment is taken whole and nothing after it is read.
  assert.deepEqual(edgeSegments(lines, edges, [5, 3]), [10, 11, 12, 13, 14, 15, 30, 31, 32, 33, 34, 35]);
  assert.deepEqual(edgeSegments(lines, edges, []), []);
  // An edge the body no longer has (a pick from before an edit) draws nothing.
  assert.deepEqual(edgeSegments(lines, edges, [9]), []);
  // The body's numbers come as typed arrays; what is given back is a plain list.
  assert.deepEqual(edgeSegments(Float32Array.from(lines), Uint32Array.from(edges), [3]), [10, 11, 12, 13, 14, 15]);
});

test("a picked edge stands out from a plain one: a hovered one wider, a selected one wider still, its dark rim showing on both sides", () => {
  const { rim, selected, hover } = MARKED_EDGE_PX;
  assert.ok(EDGE_WIDTH_PX < hover && hover < selected, `${EDGE_WIDTH_PX} < ${hover} < ${selected}`);
  // The rim is drawn under the blue, so what shows of it is half the difference on each side: at least one whole pixel.
  assert.ok((rim - selected) / 2 >= 1, `${rim} against ${selected}`);
});
