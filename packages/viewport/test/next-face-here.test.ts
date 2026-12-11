// "Next face here" (TestLab H5g2): a finger's second tap on the same spot, with the view unchanged, while only faces can
// be picked, tells the workspace every face under the finger, nearest first (ViewportPick.under), so it can move to the
// next one. The pure parts by hand and against a brute-force model: every hit of a ray on a mesh, both sides of a
// triangle (ray-pick.ts allHits); the faces those hits are, each once in depth order, the tap's own face first
// (picking.ts facesInDepth); and when a tap is the same spot again (picking.ts tapsAgain), with 0.9 × / 1.1 × of its reach.
import { test } from "node:test";
import assert from "node:assert/strict";
import { allHits, TriangleTree } from "../src/ray-pick.ts";
import { facesInDepth, NEXT_FACE_PX, tapsAgain } from "../src/picking.ts";
import { DOUBLE_PICK_PX } from "../src/double-pick.ts";

/** A seeded generator (same seed, same numbers), uniform in [0, 1). */
function seeded(seed: number) {
  let s = seed >>> 0;
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32;
}

/** A square of side 2s in the plane z = z0 centred on (cx, cy), as two triangles split along its diagonal; `flip` turns them to face −z. */
function square(positions: number[], indices: number[], cx: number, cy: number, z0: number, s: number, flip = false) {
  const v = positions.length / 3;
  positions.push(cx - s, cy - s, z0, cx + s, cy - s, z0, cx + s, cy + s, z0, cx - s, cy + s, z0);
  if (flip) indices.push(v, v + 2, v + 1, v, v + 3, v + 2);
  else indices.push(v, v + 1, v + 2, v, v + 2, v + 3);
}

const hitsOf = (positions: number[], indices: number[], o: [number, number, number], d: [number, number, number]) =>
  allHits(positions, indices, new TriangleTree(positions, indices, indices.length / 3), o, d);

test("every hit along a ray, nearest first, both sides of a triangle", () => {
  // By hand: three squares across the z axis, at z = 0 (triangles 0, 1, facing +z), z = −5 (2, 3, facing −z, away from a
  // camera at z = 10 looking down −z) and z = −20 (4, 5), plus one beside the ray at x = 50 (6, 7). A ray from (0.5,
  // 0.25, 10) along −z meets z = 0 after 10, z = −5 after 15, z = −20 after 30, in the first triangle of each square
  // (x > y there: the triangle (−s,−s), (s,−s), (s,s) holds the points below its diagonal y = x).
  const p: number[] = [];
  const i: number[] = [];
  square(p, i, 0, 0, 0, 1);
  square(p, i, 0, 0, -5, 1, true);
  square(p, i, 0, 0, -20, 3);
  square(p, i, 50, 0, 0, 1);
  const hits = hitsOf(p, i, [0.5, 0.25, 10], [0, 0, -1]);
  assert.deepEqual(hits.map((h) => h.triangle), [0, 2, 4]);
  assert.deepEqual(hits.map((h) => h.distance), [10, 15, 30]);
  // Along a direction twice as long the distance is still in world units: 10, 15, 30 again.
  assert.deepEqual(hitsOf(p, i, [0.5, 0.25, 10], [0, 0, -2]).map((h) => h.distance), [10, 15, 30]);
  // Nothing behind the start: from z = −10 looking down −z only the square at −20, 10 away.
  assert.deepEqual(hitsOf(p, i, [0.5, 0.25, -10], [0, 0, -1]).map((h) => [h.triangle, h.distance]), [[4, 10]]);
  // A ray beside every square meets nothing; a ray along a square's plane (parallel) meets nothing of it.
  assert.deepEqual(hitsOf(p, i, [20, 20, 10], [0, 0, -1]), []);
  assert.deepEqual(hitsOf(p, i, [-10, 0.5, 0], [1, 0, 0]).map((h) => h.triangle), []);
  // A ray through the shared diagonal of a square meets both its triangles (one face; facesInDepth lists it once).
  assert.deepEqual(hitsOf(p, i, [0.5, 0.5, 10], [0, 0, -1]).filter((h) => h.distance === 10).map((h) => h.triangle).sort(), [0, 1]);
  // A zero direction or an empty mesh: no hits.
  assert.deepEqual(hitsOf(p, i, [0, 0, 10], [0, 0, 0]), []);
  assert.deepEqual(hitsOf([], [], [0, 0, 10], [0, 0, -1]), []);
});

/** The model: every triangle tried, by the textbook ray–plane then inside-the-triangle (same-side) test. */
function bruteHits(p: number[], idx: number[], o: number[], d: number[]): { triangle: number; distance: number }[] {
  const sub = (a: number[], b: number[]) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const cross = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const len = Math.hypot(d[0], d[1], d[2]);
  const out: { triangle: number; distance: number }[] = [];
  for (let t = 0; t < idx.length / 3; t++) {
    const [a, b, c] = [0, 1, 2].map((k) => p.slice(3 * idx[3 * t + k], 3 * idx[3 * t + k] + 3));
    const n = cross(sub(b, a), sub(c, a));
    const den = dot(n, d);
    if (Math.abs(den) < 1e-12) continue;
    const s = dot(n, sub(a, o)) / den;
    if (s < 0) continue;
    const x = [o[0] + s * d[0], o[1] + s * d[1], o[2] + s * d[2]];
    const inside = [[a, b], [b, c], [c, a]].every(([u, v]) => dot(cross(sub(v, u), sub(x, u)), n) >= 0);
    if (inside) out.push({ triangle: t, distance: s * len });
  }
  return out.sort((u, v) => u.distance - v.distance || u.triangle - v.triangle);
}

test("seeded: every hit the tree finds is the brute-force model's, in the same order (300 rays on 40 random squares)", () => {
  const rnd = seeded(5207);
  const p: number[] = [];
  const i: number[] = [];
  for (let k = 0; k < 40; k++) square(p, i, (rnd() - 0.5) * 20, (rnd() - 0.5) * 20, -rnd() * 60, 1 + rnd() * 6, rnd() < 0.5);
  const tree = new TriangleTree(p, i, i.length / 3);
  let met = 0;
  for (let r = 0; r < 300; r++) {
    const o: [number, number, number] = [(rnd() - 0.5) * 24, (rnd() - 0.5) * 24, 10];
    const d: [number, number, number] = [(rnd() - 0.5) * 0.4, (rnd() - 0.5) * 0.4, -1];
    const got = allHits(p, i, tree, o, d);
    const want = bruteHits(p, i, o, d);
    assert.equal(got.length, want.length, `ray ${r}`);
    got.forEach((h, k) => {
      assert.equal(h.triangle, want[k].triangle, `ray ${r} hit ${k}`);
      assert.ok(Math.abs(h.distance - want[k].distance) <= 1e-9 * (1 + want[k].distance), `ray ${r} hit ${k} distance`);
    });
    met += got.length;
  }
  assert.ok(met > 300, `rays met only ${met} triangles: the test would not catch much`);
});

test("faces in depth order, each once, the tap's own face first", () => {
  // By hand: a 1 mm face (7) in front of a wide one (2), the back of the part (5) behind; the ray crosses 7 on its two
  // triangles' shared edge (two hits at 10), then 2, then 5. Nearest first, each once: [7, 2, 5].
  const hits = [
    { distance: 30, face: 5 },
    { distance: 10, face: 7 },
    { distance: 11, face: 2 },
    { distance: 10, face: 7 },
  ];
  assert.deepEqual(facesInDepth(hits, 7), [7, 2, 5]);
  // The tap's own face (the fan reached a thin face 4 px off the ray) comes first, the ray's faces after it.
  assert.deepEqual(facesInDepth(hits, 9), [9, 7, 2, 5]);
  // The tap's face deeper along the ray: it still comes first, and once.
  assert.deepEqual(facesInDepth(hits, 2), [2, 7, 5]);
  // A hit on no face (a triangle the mesh names none for) is left out; no face tapped and none met: empty.
  assert.deepEqual(facesInDepth([{ distance: 1, face: null }, { distance: 2, face: 3 }], null), [3]);
  assert.deepEqual(facesInDepth([], null), []);
  // Equal distances keep the lower face first (a tie on an edge between two faces, so the order never flickers).
  assert.deepEqual(facesInDepth([{ distance: 4, face: 8 }, { distance: 4, face: 6 }], null), [6, 8]);
  // Face 0 is a face like any other, in either order; a hit on no face at the same distance changes nothing
  // (nightly survivors on the tie's "no face" stand-in, 11 Dec: hits on no face are now left out before sorting).
  assert.deepEqual(facesInDepth([{ distance: 4, face: 1 }, { distance: 4, face: 0 }], null), [0, 1]);
  assert.deepEqual(facesInDepth([{ distance: 4, face: 0 }, { distance: 4, face: 1 }], null), [0, 1]);
  assert.deepEqual(facesInDepth([{ distance: 1, face: 1 }, { distance: 1, face: null }, { distance: 1, face: 0 }], null), [0, 1]);
  assert.deepEqual(facesInDepth([{ distance: 1, face: null }, { distance: 1, face: 2 }, { distance: 1, face: null }, { distance: 0.5, face: 3 }], 2), [2, 3]);
});

test("the same spot again: within a finger's double-tap reach and the same view; 0.9 × reach is, 1.1 × is not", () => {
  const view = [0, 0, 100, 0, 0, 0, 1];
  assert.equal(NEXT_FACE_PX, DOUBLE_PICK_PX.touch);
  const at = (x: number, y: number, v = view) => ({ x, y, view: v });
  assert.equal(tapsAgain(null, at(10, 10)), false); // no tap before
  assert.equal(tapsAgain(at(10, 10), at(10, 10)), true);
  // By hand: 0.9 × 24 = 21.6 px away is the same spot; 1.1 × 24 = 26.4 px is a new one; a 3-4-5 triangle of 14.4 and 19.2 is 24 exactly: same.
  assert.equal(tapsAgain(at(10, 10), at(10 + 0.9 * NEXT_FACE_PX, 10)), true);
  assert.equal(tapsAgain(at(10, 10), at(10, 10 + 1.1 * NEXT_FACE_PX)), false);
  assert.equal(tapsAgain(at(0, 0), at(14.4, 19.2)), true);
  // The view turned (any camera number moved more than round-off) between them: not the same spot on the part.
  assert.equal(tapsAgain(at(10, 10), at(10, 10, [0, 0, 100.01, 0, 0, 0, 1])), false);
  assert.equal(tapsAgain(at(10, 10), at(10, 10, [0, 0, 100 * (1 + 1e-12), 0, 0, 0, 1])), true);
});
