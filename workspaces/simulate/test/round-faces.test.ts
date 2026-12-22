// Whether a part has a round face (round-faces.ts), against meshes worked by hand and run.ts `faceFacts`, face by face.
import { test } from "node:test";
import assert from "node:assert/strict";
import { faceFacts, FLAT_FACE } from "../src/run.ts";
import { hasRoundFaces } from "../src/round-faces.ts";

type P = [number, number, number];
/** A mesh of triangles given corner by corner, each with its face. */
function meshOf(tris: [number, P, P, P][]) {
  return { positions: tris.flatMap(([, ...c]) => c.flat()), indices: tris.flatMap((_, i) => [3 * i, 3 * i + 1, 3 * i + 2]), triangle_faces: tris.map(([f]) => f) };
}
const quad = (f: number, a: P, b: P, c: P, d: P): [number, P, P, P][] => [[f, a, b, c], [f, a, c, d]];
/** A box's six faces, each corner through `at`. */
function box(at: (p: P) => P = (p) => p) {
  const q = (f: number, ...c: [P, P, P, P]) => quad(f, ...(c.map(at) as [P, P, P, P]));
  const [w, d, h] = [40, 30, 20];
  return [
    ...q(0, [0, 0, 0], [0, d, 0], [w, d, 0], [w, 0, 0]), ...q(1, [0, 0, h], [w, 0, h], [w, d, h], [0, d, h]),
    ...q(2, [0, 0, 0], [w, 0, 0], [w, 0, h], [0, 0, h]), ...q(3, [0, d, 0], [0, d, h], [w, d, h], [w, d, 0]),
    ...q(4, [0, 0, 0], [0, 0, h], [0, d, h], [0, d, 0]), ...q(5, [w, 0, 0], [w, d, 0], [w, d, h], [w, 0, h]),
  ];
}
/** A round wall of radius r and height h in n flats, all one face. */
const wall = (f: number, r: number, h: number, n: number) =>
  Array.from({ length: n }, (_, i) => {
    const at = (k: number, z: number): P => [r * Math.cos((2 * Math.PI * k) / n), r * Math.sin((2 * Math.PI * k) / n), z];
    return quad(f, at(i, 0), at(i + 1, 0), at(i + 1, h), at(i, h));
  }).flat();

test("a box is flat, as drawn or turned any way, small or far out; a hole's wall, a quarter round and a ball aren't", () => {
  assert.equal(hasRoundFaces(meshOf(box())), false);
  for (const a of [0.3, 1.1, 2.7]) {
    const turn = ([x, y, z]: P): P => [x * Math.cos(a) - y * Math.sin(a), (x * Math.sin(a) + y * Math.cos(a)) * Math.cos(a) - z * Math.sin(a), (x * Math.sin(a) + y * Math.cos(a)) * Math.sin(a) + z * Math.cos(a)];
    assert.equal(hasRoundFaces(meshOf(box(turn))), false, `turned ${a}`);
    assert.equal(hasRoundFaces(meshOf(box((p) => turn(p).map((x) => x / 1000 + 5000) as P))), false, `turned ${a}, 40 um across, 5 m out`);
  }
  assert.equal(hasRoundFaces(meshOf([...box(), ...wall(6, 3, 20, 48)])), true, "a hole");
  assert.equal(hasRoundFaces(meshOf([...box(), ...wall(6, 3, 20, 48).slice(0, 24)])), true, "a rounded edge");
  // The wall as flats of their own is a many-sided bar, not a round one.
  assert.equal(hasRoundFaces(meshOf(wall(0, 3, 20, 48).map(([, ...c], i) => [Math.floor(i / 2), ...c]))), false, "48 flat faces");
});

test("a face just inside the flat rule is flat and just past it isn't, as faceFacts has it", () => {
  for (const [times, round] of [[0.9, false], [1.1, true]] as const) {
    // Two equal triangles folded by 2t about the x axis: each t from their mean.
    const t = times * FLAT_FACE;
    const m = meshOf([[0, [0, 0, 0], [1, 0, 0], [0, Math.cos(t), -Math.sin(t)]], [0, [1, 0, 0], [0, 0, 0], [1, -Math.cos(t), -Math.sin(t)]]]);
    assert.equal(hasRoundFaces(m), round, `${times}x`);
    assert.equal(!faceFacts(m as never, 0).flat, round, `faceFacts ${times}x`);
  }
});
