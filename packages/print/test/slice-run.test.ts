// The slicing engine's side, free of Design: the bodies' files as the engine reads them, and the slices under way.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { KernelCalls } from "@fission/core";
import { bodiesOfFiles, PRINT_DEFAULTS, printFileOfStls, refusalOf, refusalWords, SliceDropped, sliceStls, stopSlices } from "../src/index.ts";

/** A binary STL of one triangle with the three given z values (x, y fixed): 80-byte header, count 1, then 50 bytes. */
function triangle(z0: number, z1: number, z2: number): Uint8Array {
  const bytes = new Uint8Array(84 + 50);
  const view = new DataView(bytes.buffer);
  view.setUint32(80, 1, true);
  const corners = [[0, 0, z0], [10, 0, z1], [0, 10, z2]];
  corners.forEach((c, i) => c.forEach((v, k) => view.setFloat32(84 + 12 + i * 12 + k * 4, v, true)));
  return bytes;
}

test("two bodies together are as tall as the lowest corner to the highest: 0 to 7 is 7 mm", () => {
  // Body A spans z 0 to 2, body B z 5 to 7: together from 0 up to 7, so 7 mm (worked by hand, not by the code).
  const made = bodiesOfFiles([triangle(0, 1, 2), triangle(5, 6, 7)]);
  assert.equal(made.height, 7);
  assert.equal(made.stl.length, 2 * (84 + 50), "the files back to back, each whole: 134 bytes (84 + one 50-byte triangle) twice");
});

test("no body is refused in words", () => {
  assert.throws(() => bodiesOfFiles([]), /no body to slice/);
});

test("a slice asks the engine with the stacked file and the choices; Stop before it asks drops it", async () => {
  const calls: unknown[][] = [];
  const kernel = { call: (...a: unknown[]) => (calls.push(a), Promise.resolve({ layers: 1 })), stopSlicing: () => undefined } as unknown as KernelCalls;
  const done = await sliceStls(kernel, () => Promise.resolve([triangle(0, 1, 2)]), PRINT_DEFAULTS);
  assert.equal(calls[0][0], "slice_stl");
  assert.equal(calls[0][2], PRINT_DEFAULTS.layerHeight);
  assert.equal((done as { layers: number }).layers, 1);
  let release: () => void = () => undefined;
  const waiting = sliceStls(kernel, () => new Promise((r) => (release = () => r([triangle(0, 1, 2)]))), PRINT_DEFAULTS);
  stopSlices();
  release();
  await assert.rejects(waiting, SliceDropped);
  assert.equal(calls.length, 1, "the stopped slice never reached the engine");
});

test("a part too thin for the first layer is said with its height rounded and a full stop, never the float32 mesh's digits (bug sweep 2026-11-28, A2-4)", () => {
  // The engine's words for a box typed 0.05 mm high: its float32 mesh is 0.05000000074505806 mm high (0.05 has no exact
  // float32), and half the 0.2 mm first layer is 0.1 mm. By hand the person typed 0.05, so "0.05 mm high"; to be cut by
  // the first layer it must be at least half of it, 0.1 mm.
  const engine = "the part is 0.05000000074505806 mm high, lower than half the first layer (0.1 mm), so no layer cuts it";
  assert.equal(refusalWords(engine), "The part is 0.05 mm high, lower than half the first layer (0.1 mm), so no layer cuts it. Make it at least 0.1 mm tall.");
  // Three significant figures keep a very thin part's size (0.004 mm is not rounded to 0): 0.00412345 -> 0.00412.
  assert.equal(refusalWords("the part is 0.00412345 mm high, lower than half the first layer (0.06000000000000001 mm), so no layer cuts it"), "The part is 0.00412 mm high, lower than half the first layer (0.06 mm), so no layer cuts it. Make it at least 0.06 mm tall.");
});

test("a part too tall for the P1S's file is told the file's own 250 mm, never the printer's 256 (bug-reports #37)", async () => {
  // The engine checks its 256 mm first, then the file's 250: a 300 mm part once heard "up to 256 mm", was cut to 255 and
  // was refused again. Both messages, as the engine words them, give 250 and the part's own height.
  const at256 = "layer 1280 reaches z = 256.2 mm, above the printer's 256 mm";
  const at250 = "the part is taller than the P1S's 250 mm: layer 893 cuts it at z = 250.1 mm";
  const words = (h: string) => `The part is ${h} mm tall, and the P1S prints up to 250 mm. Make it shorter or split it into pieces.`;
  assert.equal(refusalWords(at256, 300, 250), words("300"));
  assert.equal(refusalWords(at250, 255, 250), words("255"));
  assert.equal(refusalWords(at250), words("about 250.1"), "with no height known, about the layer's");
  // Plain G-code takes the printer's whole 256 mm.
  assert.equal(refusalWords(at256, 300), "The part is 300 mm tall, and the P1S prints up to 256 mm. Make it shorter or split it into pieces.");
  // Through the two slices themselves: a tetrahedron 300 mm tall, refused by a kernel that words it as the engine does.
  const tall = new Uint8Array(84 + 50);
  const v = new DataView(tall.buffer);
  v.setUint32(80, 1, true);
  [0, 0, 0, 1, 0, 0, 0, 1, 300].forEach((x, k) => v.setFloat32(96 + 4 * k, x, true));
  const kernel = { call: async () => Promise.reject(new Error(at256)) } as unknown as KernelCalls;
  const said = (p: Promise<unknown>) => p.then(() => "sliced", refusalOf);
  assert.equal(await said(printFileOfStls(kernel, async () => [tall], PRINT_DEFAULTS, "textured")), words("300"));
  assert.match(await said(sliceStls(kernel, async () => [tall], PRINT_DEFAULTS)), /300 mm tall, and the P1S prints up to 256 mm/);
});

/** A `w` × `d` × `h` box turned `deg` about z, as a binary STL (corners by hand, wound outward). */
function turnedBox(w: number, d: number, h: number, deg: number): Uint8Array {
  const [c, s] = [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)];
  const at = (i: number) => {
    const [x, y] = [i & 1 ? w : 0, i & 2 ? d : 0];
    return [c * x - s * y, s * x + c * y, i & 4 ? h : 0];
  };
  const tris = [[0, 2, 3], [0, 3, 1], [4, 5, 7], [4, 7, 6], [0, 1, 5], [0, 5, 4], [2, 6, 7], [2, 7, 3], [0, 4, 6], [0, 6, 2], [1, 3, 7], [1, 7, 5]];
  const out = new Uint8Array(84 + 50 * tris.length);
  const v = new DataView(out.buffer);
  v.setUint32(80, tris.length, true);
  tris.forEach((t, k) => t.flatMap(at).forEach((x, n) => v.setFloat32(84 + 50 * k + 12 + 4 * n, x, true)));
  return out;
}

test("hand-worked (bug-reports #39): a turned plate that fits without the warm-up loop is told to turn it off, not to shrink", async () => {
  // 200 × 150 turned 30°: 200 cos 30 + 150 sin 30 = 248.2 wide, 200 sin 30 + 150 cos 30 = 229.9 deep. Its box reaches the
  // plate's front-left corner (over 238 wide and 228 deep), its real outline doesn't.
  const wide = "the part with its warm-up loop, placed at (128, 128), runs from (-0.061, 9.092) to (256.061, 246.908), off the 256 × 256 mm bed";
  assert.match(refusalWords(wide), /Make it smaller or split it into pieces\.$/, "by its box alone");
  const kernel = { call: async () => { throw new Error(wide); } } as never;
  const told = async (stl: Uint8Array) => refusalOf(await printFileOfStls(kernel, async () => [stl], PRINT_DEFAULTS, "textured").then(() => null, (e: unknown) => e));
  assert.match(await told(turnedBox(200, 150, 0.6, 30)), /Without its warm-up loop it fits: turn Warm-up loop off and slice again\.$/);
  // One whose own shape doesn't fit either way is still told to be made smaller.
  assert.match(await told(turnedBox(260, 20, 1, 0)), /Make it smaller or split it into pieces\.$/);
});

test("tree supports reaching off the plate: what to change, no coordinates (bug-reports #39)", () => {
  for (const m of ["(-0.211, 131.552) on layer 0 is off the 256 × 256 mm bed", "(220.247, 4.978) on layer 0 is over the prime line's strip (y < 5 mm)"]) {
    const words = refusalWords(m);
    assert.match(words, /Choose Normal supports, or turn Warm-up loop off/);
    assert.doesNotMatch(words, /\d/);
  }
});

test("off the plate only as the engine says it: a layer of two figures, and never words from the middle of another refusal", () => {
  assert.match(refusalWords("(-0.211, 131.552) on layer 12 is off the 256 × 256 mm bed"), /Choose Normal supports, or turn Warm-up loop off/);
  assert.doesNotMatch(refusalWords("the brim at (-0.211, 131.552) on layer 0 is off the 256 × 256 mm bed"), /Choose Normal supports/);
});

test("hand-worked (bug-reports #39): a plate square to the bed that reaches the clear corner with or without the loop is told to shrink", async () => {
  // 245 × 235: without the loop its box is centred at (5.5, 10.5), inside x < 18 and y < 28, which must stay clear, and
  // it is past the 238 mm wide and 228 mm deep that could be moved clear. Unlike a turned plate it fills that corner.
  const wide = "the part with its warm-up loop, placed at (128, 128), runs from (-1.5, 6.5) to (257.5, 249.5), off the 256 × 256 mm bed";
  const kernel = { call: async () => { throw new Error(wide); } } as never;
  const told = (stl: Uint8Array) => printFileOfStls(kernel, async () => [stl], PRINT_DEFAULTS, "textured").then(() => "sliced", refusalOf);
  assert.doesNotMatch(await told(turnedBox(245, 235, 1, 0)), /Without its warm-up loop it fits:/);
});

test("bodies with no triangles are asked about like any other: they fill no plate, so none of them fits one", () => {
  const { fits } = bodiesOfFiles([new Uint8Array(84)]);
  assert.equal(fits({ warmUp: false, betterGrip: false }), false);
});
