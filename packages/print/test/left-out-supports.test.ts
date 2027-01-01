// The warning for supports the engine left out (left-out-supports.ts): its words and the layer each place is seen on,
// worked by hand. The engine really sending one: packages/testing/journeys/left-out-supports.journey.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { LeftOutSupport } from "@fission/core";
import { layerNearest, leftOutPreviewWords, leftOutSupportsOf, leftOutSupportsWords } from "../src/left-out-supports.ts";

/** A support 0.5 × 9.3 mm from 2.2 mm up to `top`. */
const box = (top: number): LeftOutSupport => ({ min: [127.75, 123.35, 2.2], max: [128.25, 132.65, top] });

test("no list (an older engine) and an empty one say nothing", () => {
  assert.equal(leftOutSupportsWords({}), null);
  assert.equal(leftOutSupportsWords({ leftOutSupports: [] }), null);
  assert.deepEqual(leftOutSupportsOf({}), []);
});

test("one: how high the overhang over it is, from the top of its box (not the bottom), to a tenth", () => {
  // The box runs from 2.2 to 4.84 mm up, so what it should have held starts about 4.8 mm up.
  assert.equal(leftOutSupportsWords({ leftOutSupports: [box(4.84)] }), "One support was left out because there was nothing for it to stand on. The overhang above it, about 4.8 mm up, may sag. Try turning the part over, or leave more room under it.");
  assert.equal(leftOutPreviewWords(1, true, 0), "One support was left out around the white outline. The overhang above it may sag.");
  assert.equal(leftOutPreviewWords(1, false), "One support was left out. The overhang above it may sag.");
});

test("several: the count, and no single height", () => {
  const words = leftOutSupportsWords({ leftOutSupports: [box(4.8), box(10), box(12)] })!;
  assert.equal(words, "3 supports were left out because there was nothing for them to stand on. The overhangs above them may sag. Try turning the part over, or leave more room under them.");
  assert.equal(leftOutPreviewWords(3, true), "3 supports were left out around the white outlines. The overhangs above them may sag.");
  assert.equal(leftOutPreviewWords(3, false, 1), "Place 2 of 3. 3 supports were left out. The overhangs above them may sag.");
});

test("hand-worked: the layer whose top is nearest a height", () => {
  // Tops at 0.2, 0.4 and 0.6: 0.4 is layer 2 (index 1) itself; 0.49 is 0.09 from 0.4 and 0.11 from 0.6, 0.51 the other way round.
  const p = { layers: [0.2, 0.4, 0.6].map((z) => ({ z })) } as unknown as Parameters<typeof layerNearest>[0];
  assert.deepEqual([0, 0.4, 0.49, 0.51, 9].map((z) => layerNearest(p, z)), [0, 1, 1, 2, 2]);
  assert.equal(layerNearest({ layers: [] }, 1), 0);
});
