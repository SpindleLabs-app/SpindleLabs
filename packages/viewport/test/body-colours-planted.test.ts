// Own colours on faces of several triangles (test audit, 22 Dec 2026). The first test had one triangle a face, where
// a triangle's number and its face's are the same.
import { test } from "node:test";
import assert from "node:assert/strict";
import { NO_HIGHLIGHT } from "@fission/core";
import { faceColourArray, linearOf } from "../src/body-colours.ts";
import { BASE_COLOUR, type Rgb } from "../src/highlight.ts";

test("a face's own colour covers all its triangles and no other face's, worked by hand", () => {
  // Triangles 0, 1 and 2 are on face 0, 3 on face 1 and 4 on face 2; three vertices each. Pure red, green and blue are
  // their own linear values.
  const triangle_faces = [0, 0, 0, 1, 2];
  const mesh = { positions: new Array(45).fill(0), indices: Array.from({ length: 15 }, (_, i) => i), triangle_faces };
  const [red, green, blue]: Rgb[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const at = (out: Float32Array, t: number) => [0, 1, 2].map((v) => [...out.slice(9 * t + 3 * v, 9 * t + 3 * v + 3)]);
  const all = (c: readonly number[]) => [[...c], [...c], [...c]];
  const out = faceColourArray(mesh, [], NO_HIGHLIGHT, null, new Float32Array(45), [red, green, blue]);
  for (const [t, want] of [red, red, red, green, blue].entries()) assert.deepEqual(at(out, t), all(want), `triangle ${t}`);
  // Face 0 left grey: its three triangles are grey, the others keep theirs.
  const grey = linearOf(BASE_COLOUR).map((v) => Math.fround(v));
  const some = faceColourArray(mesh, [], NO_HIGHLIGHT, null, new Float32Array(45), [null, green, blue]);
  for (const [t, want] of [grey, grey, grey, green, blue].entries()) assert.deepEqual(at(some, t), all(want), `face 0 grey, triangle ${t}`);
});
