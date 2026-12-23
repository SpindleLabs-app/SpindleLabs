// @ts-nocheck
// Step 35ed3: cases killing the mutants of boolean-names.ts that the
// kernel cases and seeded sessions let through (Stryker target "combine",
// packages/testing/stryker/combine.json). Small bodies written by hand
// (only the view fields the code reads), each expected value worked out in
// the comment beside it; faceHolds against an independent distance model.

import { test } from "node:test";
import assert from "node:assert/strict";
import { seeded } from "../../../packages/testing/src/index.ts";
import { bodyLow, combineNames, cornerCompare, sizeCompare, designNames, shownFaces, faceHolds, faceHoldsSquare, faceLow, featureBody, fullNames, resolveEdgeName, resolveFaceName, resolveOldEdge, roleOrder, SAME_CORNER, solidHolds } from "../src/boolean-names.ts";

/** A view with only what boolean-names.ts reads. */
function view(v = {}) {
  return { bounds: [[0, 0, 0], [1, 1, 1]], volume: 1, face_areas: [], edge_faces: [], edge_vertices: [], vertex_points: [], face_roles: [], mesh: { positions: [], indices: [], triangle_faces: [] }, ...v };
}

/** The display mesh of the box [lo, hi]: 8 corners, 2 triangles a face, faces −x, +x, −y, +y, −z, +z. */
function boxMesh(lo, hi) {
  const positions = [];
  for (let i = 0; i < 8; i++) positions.push(i & 1 ? hi[0] : lo[0], i & 2 ? hi[1] : lo[1], i & 4 ? hi[2] : lo[2]);
  const quads = [[0, 2, 6, 4], [1, 5, 7, 3], [0, 4, 5, 1], [2, 3, 7, 6], [0, 1, 3, 2], [4, 6, 7, 5]];
  const indices = [];
  const triangle_faces = [];
  quads.forEach(([a, b, c, d], f) => {
    indices.push(a, b, c, a, c, d);
    triangle_faces.push(f, f);
  });
  return { positions, indices, triangle_faces };
}

const body = (id, handle, v, names, made = new Map()) => ({ id, handle, view: v, faces: names.map((n) => ({ names: n })), made });

test("roleOrder: no role is last of all; a side without loop or piece counts them 0", () => {
  // A face the operation gave no role comes after every role: [Infinity].
  assert.deepEqual(roleOrder(null), [Infinity]);
  // A side (2) with piece 3 and no boundary: [2, 0, 3].
  assert.deepEqual(roleOrder({ role: "side", piece: 3 }), [2, 0, 3]);
});

test("featureBody: a face without a name has none and no made order", () => {
  const b = featureBody("body:feature-2", 7, view({ face_roles: [{ role: "start" }, null] }), { feature: "feature-2", faces: ["start", null] }, 4);
  assert.deepEqual(b.faces, [{ names: ["face:feature-2/start"] }, { names: [] }]);
  // made: the feature's place 4, then start's order 0, loop 0, piece 0.
  assert.deepEqual([...b.made], [["face:feature-2/start", [4, 0, 0, 0]]]);
});

test("cornerCompare: exactly SAME_CORNER apart is apart; the sign follows the smaller x", () => {
  // 1e-5 apart on x is not within SAME_CORNER (strictly less is the same corner): a before b.
  assert.ok(cornerCompare([0, 0, 0], [SAME_CORNER, 0, 0]) < 0);
  // x 1 against −1: 2 apart (their sum, 0, would say the same corner).
  assert.ok(cornerCompare([1, 0, 0], [-1, 0, 0]) > 0);
  // x 1 against −3: the second is lower, so the first comes after (positive).
  assert.ok(cornerCompare([1, 0, 0], [-3, 0, 0]) > 0);
  assert.ok(cornerCompare([-3, 0, 0], [1, 0, 0]) < 0);
});

test("sizeCompare: a difference of exactly TIE × the larger is a tie", () => {
  // 5e-315 and 5e-315 − 5e-324 (one step of the smallest numbers): their
  // difference 5e-324 equals 1e-9 × 5e-315 rounded, so they tie (0).
  assert.equal(sizeCompare(5e-315 - 5e-324, 5e-315), 0);
});

test("bodyLow: the lowest corner, the first of tied ones; none gives infinity", () => {
  const pts = [[1, 0, 0], [0, 0, 0], [2, 0, 0], [0, 0, 0.5 * SAME_CORNER]];
  // x 0 is lowest; the corner 0.5e-5 above it ties (same corner), so the first, [0,0,0].
  assert.equal(bodyLow(view({ vertex_points: pts })), pts[1]);
  assert.deepEqual(bodyLow(view({ vertex_points: [] })), [Infinity, Infinity, Infinity]);
});

test("faceLow: only the corners of edges round the face, from either side of an edge", () => {
  // Face 0 has edges 0 (faces [0,1], corners (1,1,1) and (5,5,5)) and 3
  // (faces [2,0], corners (3,3,3) and (2,2,2)): its lowest is (1,1,1), on
  // an edge listing it first. Face 2 has edges 1 ([1,2], (0,0,0) and
  // (3,3,3)) and 3: lowest (0,0,0), on an edge listing it second. Edge 2 is
  // a seam with no faces (null), edge 4 lists face 0 but has no corners.
  const v = view({
    vertex_points: [[5, 5, 5], [1, 1, 1], [0, 0, 0], [3, 3, 3], [2, 2, 2]],
    edge_faces: [[0, 1], [1, 2], null, [2, 0], [0, 2]],
    edge_vertices: [[1, 0], [2, 3], [2, 2], [3, 4]],
  });
  assert.deepEqual(faceLow(v, 0), [1, 1, 1]);
  assert.deepEqual(faceLow(v, 2), [0, 0, 0]);
});

test("combineNames: nothing left fails in words; mismatched answers and strange bodies are refused", () => {
  const t = body("body:feature-1", 1, view(), [["face:feature-1/start"]]);
  assert.deepEqual(combineNames("feature-3", "difference", t, [], { bodies: [], history: [] }, []), { failed: "it would leave nothing of body:feature-1" });
  assert.throws(() => combineNames("feature-3", "difference", t, [], { bodies: [5], history: [{ faces: [] }] }, []), /each result body needs its view and its history/);
  assert.throws(() => combineNames("feature-3", "difference", t, [], { bodies: [5], history: [] }, [view()]), /each result body needs its view and its history/);
  assert.throws(() => combineNames("feature-3", "difference", t, [], { bodies: [5], history: [{ faces: [{ body: 9, face: 0 }] }] }, [view()]), /not an input \(9\)/);
  // A face index past the input's faces gives a face with no names.
  const r = combineNames("feature-3", "difference", t, [], { bodies: [5], history: [{ faces: [{ body: 1, face: 4 }] }] }, [view({ face_areas: [1] })]);
  assert.deepEqual(r.bodies[0].faces, [{ names: [] }]);
});

test("combineNames by hand: first reached, then share summed over split pieces, then volume; unnamed faces walk last", () => {
  // Target faces: a (made [0,0]), b ([0,1]), u (a name with no made order)
  // and n (no name): a and b walk first; u and n after (Infinity).
  // Pieces: p0 gets b only; p1 a piece of a (area 1) and u and n; p2 two
  // pieces of a (1 + 1 = 2). Walk: a reaches p1 and p2 (two, no keeper),
  // b reaches p0 alone, so p0 keeps the target's id. Order: p1 and p2 are
  // both first reached at step 0; p2's share 2 beats p1's 1, though p1's
  // volume 50 beats p2's 20. So piece 1 is p2, piece 2 is p1, next 3.
  const made = new Map([["face:t/a", [0, 0]], ["face:t/b", [0, 1]]]);
  const t = body("body:t", 1, view(), [["face:t/a"], ["face:t/b"], ["face:t/u"], []], made);
  const history = [
    { faces: [{ body: 1, face: 1 }] },
    { faces: [{ body: 1, face: 0 }, { body: 1, face: 2 }, { body: 1, face: 3 }] },
    { faces: [{ body: 1, face: 0 }, { body: 1, face: 0 }] },
  ];
  const views = [view({ volume: 10, face_areas: [5] }), view({ volume: 50, face_areas: [1, 0.5, 0.5] }), view({ volume: 20, face_areas: [1, 1] })];
  const r = combineNames("feature-9", "difference", t, [], { bodies: [100, 101, 102], history }, views);
  assert.deepEqual(r.bodies.map((b) => [b.id, b.handle]), [["body:t", 100], ["body:feature-9/piece:1", 102], ["body:feature-9/piece:2", 101]]);
  assert.equal(r.nextPiece, 3);
});

test("combineNames: pieces tied on everything keep the kernel's order, the first keeping the id", () => {
  // Two pieces reached by no face of the target, same volume, same lowest
  // corner: the kernel's order decides, so piece 0 keeps body:t, piece 1
  // is piece 4 (counting from 4), next 5.
  const t = body("body:t", 1, view(), [["face:t/a"]]);
  const same = () => view({ volume: 8, vertex_points: [[0, 0, 0]] });
  const r = combineNames("feature-9", "difference", t, [], { bodies: [100, 101, 102, 103], history: [{ faces: [] }, { faces: [] }, { faces: [] }, { faces: [] }] }, [same(), same(), same(), same()], 4);
  assert.deepEqual(r.bodies.map((b) => [b.id, b.handle]), [["body:t", 100], ["body:feature-9/piece:4", 101], ["body:feature-9/piece:5", 102], ["body:feature-9/piece:6", 103]]);
  assert.equal(r.nextPiece, 7);
});

test("solidHolds: odd crossings inside a box, even outside", () => {
  const v = view({ mesh: boxMesh([0, 0, 0], [2, 3, 4]) });
  // Inside the box [0,2]×[0,3]×[0,4]: (1, 1.5, 2) and a point 1e-6 from a wall.
  assert.equal(solidHolds(v, [1, 1.5, 2]), true);
  assert.equal(solidHolds(v, [1e-6, 1, 1]), true);
  // Outside: beyond each wall, and behind the box along the ray (its parts are all positive, so a point below crosses it twice).
  for (const p of [[-1, 1, 1], [3, 1, 1], [1, -1, 1], [1, 4, 1], [1, 1, -1], [1, 1, 5], [-5, -5, -5]]) assert.equal(solidHolds(v, p), false, String(p));
  // A box high up, z 100–104: (1, 1.5, 102) inside, (1, 1.5, 2) below it.
  const high = view({ mesh: boxMesh([0, 0, 100], [2, 3, 104]) });
  assert.equal(solidHolds(high, [1, 1.5, 102]), true);
  assert.equal(solidHolds(high, [1, 1.5, 2]), false);
});

test("a swallowed target with no corner listed goes to the smallest box round it", () => {
  // No face of the target is left and it has no corners to test: the
  // smallest box holding its box ([0,1]³) is piece 1's (8 against 27).
  const t = body("body:t", 1, view({ bounds: [[0, 0, 0], [1, 1, 1]] }), [["face:t/a"]]);
  const big = view({ bounds: [[-1, -1, -1], [2, 2, 2]], volume: 27, mesh: boxMesh([-1, -1, -1], [2, 2, 2]) });
  const small = view({ bounds: [[-0.5, -0.5, -0.5], [1.5, 1.5, 1.5]], volume: 8 });
  const r = combineNames("feature-9", "union", t, [], { bodies: [100, 101], history: [{ faces: [] }, { faces: [] }] }, [big, small]);
  assert.equal(r.bodies[0].handle, 101);
});

test("a union's piece with a face of the target keeps its id, whatever boxes hold the target", () => {
  // The target's face 0 reaches piece 1 (its only face), piece 0 has a
  // tool's face only; piece 0's box holds the target's box and piece 1's
  // does not, so the face decides: piece 1 keeps body:t. Then the face in
  // piece 0 (index 0, so 0 is a found index too), the box in piece 1.
  const t = body("body:t", 1, view({ bounds: [[0, 0, 0], [1, 1, 1]] }), [["face:t/a"]]);
  const tool = body("body:u", 2, view(), [["face:u/a"]]);
  const holding = view({ bounds: [[-1, -1, -1], [2, 2, 2]], face_areas: [1] });
  const apart = view({ bounds: [[5, 5, 5], [6, 6, 6]], face_areas: [1] });
  const r1 = combineNames("feature-9", "union", t, [tool], { bodies: [100, 101], history: [{ faces: [{ body: 2, face: 0 }] }, { faces: [{ body: 1, face: 0 }] }] }, [holding, apart]);
  assert.equal(r1.bodies[0].handle, 101);
  const r2 = combineNames("feature-9", "union", t, [tool], { bodies: [100, 101], history: [{ faces: [{ body: 1, face: 0 }] }, { faces: [{ body: 2, face: 0 }] }] }, [apart, holding]);
  assert.equal(r2.bodies[0].handle, 100);
});

test("a swallowed target: only boxes holding its box on every axis, within SAME_CORNER, are tried", () => {
  // No corner of the target is inside any piece's mesh (none given), so
  // the smallest holding box decides. Target box [0,1]³. Pieces 0 and 1
  // (2 mm³ each) hold it on x and y but not z: piece 0 reaches below
  // (z −0.5 to 0.5, top short of 1), piece 1 above (z 5 to 5.5, bottom
  // above 0). Piece 2 (about 9 mm³) holds it, its x side exactly SAME_CORNER
  // inside the target's on each end (1e-5 and 1 − 1e-5): counts as holding.
  const t = body("body:t", 1, view({ bounds: [[0, 0, 0], [1, 1, 1]], vertex_points: [[0, 0, 0]] }), [["face:t/a"]]);
  const views = [
    view({ bounds: [[-0.5, -0.5, -0.5], [1.5, 1.5, 0.5]] }),
    view({ bounds: [[-0.5, -0.5, 5], [1.5, 1.5, 5.5]] }),
    view({ bounds: [[SAME_CORNER, -1, -1], [1 - SAME_CORNER, 2, 2]] }),
  ];
  const r = combineNames("feature-9", "union", t, [], { bodies: [100, 101, 102], history: [{ faces: [] }, { faces: [] }, { faces: [] }] }, views);
  assert.equal(r.bodies[0].handle, 102);
});

test("fullNames and designNames: seams, faces past the list, unnamed faces and stray corners are skipped", () => {
  // Faces 0 and 1 both carry "face:a" (a split face); 2 is "face:b", 3 has
  // no name. Edges: 0 = faces 0,2 (corners 0,1); 1 = faces 1,3 (corners
  // 2,3); 2 = a seam (null); 3 = faces 0 and 9 (no face 9); 4 = faces 9,1;
  // 5 = faces 1,2 (corners 2 and 99, no corner 99); 6 = faces 3,2.
  // Face 0 borders b only and face 1 borders b and the unnamed face, so
  // their tags: face 1 has nothing face 0 lacks except the unnamed face,
  // which counts for nothing, so its tag is empty; face 0's neighbours are
  // all face 1's too: empty as well.
  const v = view({
    vertex_points: [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0]],
    edge_faces: [[0, 2], [1, 3], null, [0, 9], [9, 1], [1, 2], [3, 2]],
    edge_vertices: [[0, 1], [2, 3], [0, 0], [0, 1], [2, 3], [2, 99], [1, 3]],
  });
  const b = body("body:x", 1, v, [["face:a"], ["face:a"], ["face:b"], []]);
  assert.deepEqual(fullNames([b]), [["face:a#", "face:a#", "face:b", null]]);
  const names = designNames([b]);
  // Edge 0: face:a# and face:b; edge 5 the same two, so both take ;ends:
  // the other named faces at their corners. Edge 0's corners 0 and 1 meet
  // edges 0, 2, 3 and 6 (faces 0, 2, 9, 3): named others none (face 9 is
  // past the list, face 3 unnamed). Edge 5's corner 2 meets edges 1, 4 and
  // 5 (faces 1, 3, 9, 2): none; corner 99 none. Tied: both null.
  assert.deepEqual(names.edges[0][0], { faces: ["face:a#", "face:b"], ends: [], name: null });
  assert.equal(names.edges[0][5].name, null);
  // Edges with an unnamed face, a seam, or a face past the list: null.
  for (const e of [1, 2, 3, 4, 6]) assert.equal(names.edges[0][e], null, `edge ${e}`);
  assert.deepEqual(resolveEdgeName(names, "edge:face:a#+face:b"), { ambiguous: 2 });
  assert.deepEqual(resolveEdgeName(names, "edge:face:z+face:b"), { lost: true });
});

test("fullNames: an unnamed neighbour never enters a tag", () => {
  // Faces 0 and 1 carry "face:a"; face 0 borders "face:b" and an unnamed
  // face 3, face 1 borders "face:c". Tags: face 0 "face:b", face 1 "face:c".
  const v = view({ edge_faces: [[0, 2], [0, 3], [1, 4], [3, 0]], edge_vertices: [] });
  const b = body("body:x", 1, v, [["face:a"], ["face:a"], ["face:b"], [], ["face:c"]]);
  assert.deepEqual(fullNames([b])[0].slice(0, 2), ["face:a#face:b", "face:a#face:c"]);
});

test("designNames: an end face with no name is not an end", () => {
  // A square face 0 "face:top" with sides 1, 2 (named) and 3 (unnamed).
  // Edge 0 = faces 0,1 from corner 0 to 1; edge 1 = faces 0,2 from 1 to 2;
  // edge 2 = faces 0,3 from 2 to 0... edge 0's ends meet edges 1 and 2:
  // faces 2 and 3 beside it; 3 has no name, so ends ["face:s2"].
  const v = view({ vertex_points: [[0, 0, 0], [1, 0, 0], [1, 1, 0]], edge_faces: [[0, 1], [0, 2], [0, 3]], edge_vertices: [[0, 1], [1, 2], [2, 0]] });
  const b = body("body:x", 1, v, [["face:top"], ["face:s1"], ["face:s2"], []]);
  assert.deepEqual(designNames([b]).edges[0][0].ends, ["face:s2"]);
});

test("resolveFaceName and resolveOldEdge: nothing carrying the name is lost; seams and stray faces skipped", () => {
  const v = view({ edge_faces: [null, [0, 1], [0, 7], [7, 0]] });
  const b = body("body:x", 1, v, [["face:a"], ["face:b"]]);
  assert.deepEqual(resolveFaceName([b], designNames([b]), { name: "face:zz" }), { lost: true });
  assert.deepEqual(resolveOldEdge([b], "face:a", "face:zz"), { lost: true });
  assert.deepEqual(resolveOldEdge([b], "face:b", "face:a"), { body: 0, index: 1, warning: null });
});

/** The distance from p to the triangle abc, worked out apart from faceHolds: the foot on the plane when it lies inside (by barycentric weights from 2×2 normal equations), else the nearest of the three sides (clamped). */
function triangleDistance(p, a, b, c) {
  const sub = (x, y) => x.map((v, i) => v - y[i]);
  const dot = (x, y) => x.reduce((s, v, i) => s + v * y[i], 0);
  const u = sub(b, a);
  const w = sub(c, a);
  const r = sub(p, a);
  const [uu, uw, ww, ru, rw] = [dot(u, u), dot(u, w), dot(w, w), dot(r, u), dot(r, w)];
  const det = uu * ww - uw * uw;
  const s = (ru * ww - rw * uw) / det;
  const t = (rw * uu - ru * uw) / det;
  if (s >= 0 && t >= 0 && s + t <= 1) return Math.hypot(...sub(r, u.map((v, i) => s * v + t * w[i])));
  const seg = (x, y) => {
    const d = sub(y, x);
    const k = Math.min(1, Math.max(0, dot(sub(p, x), d) / dot(d, d)));
    return Math.hypot(...sub(p, x.map((v, i) => v + k * d[i])));
  };
  return Math.min(seg(a, b), seg(b, c), seg(c, a));
}

test("faceHolds by hand: on the face, by an edge or corner within SAME_CORNER, not beyond", () => {
  // The face is the triangle (0,0,0), (1,0,0), (0,1,0) (face 0), with a
  // triangle of face 1 far away. (0.2, 0.2, 0.5e-5) is above the inside,
  // 0.5e-5 off; (0.5, −0.9e-5, 0) is 0.9e-5 beyond the edge y = 0;
  // (−0.6e-5, −0.6e-5, 0) is 0.6e-5·√2 ≈ 0.85e-5 from the corner; and
  // (0.5, 0.5, 0) plus 1.1e-5/√2 along (1,1,0) is 1.1e-5 beyond the long edge.
  const mesh = { positions: [0, 0, 0, 1, 0, 0, 0, 1, 0, 9, 9, 9, 10, 9, 9, 9, 10, 9], indices: [3, 4, 5, 0, 1, 2], triangle_faces: [1, 0] };
  const v = view({ mesh });
  assert.equal(faceHolds(v, 0, [0.2, 0.2, 0.5e-5]), true);
  assert.equal(faceHolds(v, 0, [0.5, -0.9e-5, 0]), true);
  assert.equal(faceHolds(v, 0, [0.5, -1.1e-5, 0]), false);
  assert.equal(faceHolds(v, 0, [-0.6e-5, -0.6e-5, 0]), true);
  // Exactly SAME_CORNER beyond the corner (0,0,0) along −x: held (within, edge counting in).
  assert.equal(faceHolds(v, 0, [-SAME_CORNER, 0, 0]), true);
  const out = 1.1e-5 / Math.SQRT2;
  assert.equal(faceHolds(v, 0, [0.5 + out, 0.5 + out, 0]), false);
  assert.equal(faceHolds(v, 1, [0.2, 0.2, 0]), false);
});

test("faceHolds agrees with an independent distance on seeded points by every part of a triangle", () => {
  // Seeded triangles; points near a corner, a side or the inside, pushed
  // off by 0.9 or 1.1 × SAME_CORNER (or anything up to 3×) in a random
  // direction: held exactly when the independent distance is within SAME_CORNER.
  const r = seeded(35_303n);
  const rand = () => r.next();
  let checked = 0;
  for (let n = 0; n < 400; n++) {
    const tri = [0, 1, 2].map(() => [0, 1, 2].map(() => rand() * 4 - 2));
    const mesh = { positions: tri.flat(), indices: [0, 1, 2], triangle_faces: [0] };
    const [l1, l2] = [rand(), rand()];
    const w = [[1, 0, 0], [0, 1, 0], [0, 0, 1], [0.5, 0.5, 0], [0, 0.5, 0.5], [0.5, 0, 0.5], [l1 * (1 - l2), l2 * (1 - l1), 0]][n % 7];
    const w3 = n % 7 === 6 ? [w[0], w[1], 1 - w[0] - w[1]] : w;
    const base = [0, 1, 2].map((i) => w3[0] * tri[0][i] + w3[1] * tri[1][i] + w3[2] * tri[2][i]);
    const dir = [0, 1, 2].map(() => rand() * 2 - 1);
    const len = Math.hypot(...dir);
    const off = [0.9, 1.1, 3 * rand()][n % 3] * SAME_CORNER;
    const p = base.map((x, i) => x + (dir[i] / len) * off);
    const d = triangleDistance(p, ...tri);
    if (Math.abs(d - SAME_CORNER) < 1e-9) continue; // too near the line to call either way
    assert.equal(faceHolds(view({ mesh }), 0, p), d <= SAME_CORNER, `n ${n}: distance ${d}`);
    checked++;
  }
  assert.ok(checked > 390);
});

// Survivors 11-07 (issue #424).

test("combineNames: a merged face's names, the target's first, then by place in a face's list, then made order, then the order merged", () => {
  // The result's one face lies on target faces a (made [0, 1]), u1 and u2 (no made order: last) and b (made [0, 0]), and
  // on the tool's face holding x then y (x made [5], y made [-1]). The target's names come first (its place 0), each at
  // place 0 in its own face's list, so by made order: b [0, 0], a [0, 1], then u1 and u2 (Infinity) in the order merged
  // (u1's face was listed first). Then the tool's: x before y by their place in that face's list, though y was made first.
  const t = body("body:t", 1, view(), [["face:t/a"], ["face:t/u1"], ["face:t/b"], ["face:t/u2"]], new Map([["face:t/a", [0, 1]], ["face:t/b", [0, 0]]]));
  const s = body("body:s", 2, view(), [["face:s/x", "face:s/y"]], new Map([["face:s/x", [5]], ["face:s/y", [-1]]]));
  const history = [{ faces: [{ body: 1, face: 0 }], also: [[{ body: 1, face: 1 }, { body: 2, face: 0 }, { body: 1, face: 2 }, { body: 1, face: 3 }]] }];
  const r = combineNames("feature-9", "union", t, [s], { bodies: [100], history }, [view({ volume: 10, face_areas: [5] })]);
  assert.deepEqual(r.bodies[0].faces[0].names, ["face:t/b", "face:t/a", "face:t/u1", "face:t/u2", "face:s/x", "face:s/y"]);
});

test("combineNames: a name second in its face's list comes after the names first in theirs, whichever face was merged first", () => {
  // The result's face lies on target faces 0 (names p then q) and 1 (name r), none with a made order. All three are
  // the target's (place 0); p and r are first in their faces' lists (place 0), q second (place 1). By place first: p,
  // then r, then q, though q's face was merged before r's.
  const t = body("body:t", 1, view(), [["face:t/p", "face:t/q"], ["face:t/r"]]);
  const history = [{ faces: [{ body: 1, face: 0 }], also: [[{ body: 1, face: 1 }]] }];
  const r = combineNames("feature-9", "union", t, [], { bodies: [100], history }, [view({ volume: 10, face_areas: [5] })]);
  assert.deepEqual(r.bodies[0].faces[0].names, ["face:t/p", "face:t/r", "face:t/q"]);
});

test("resolveFaceName: a tag written in another order is the same set (`[...ref.tag].sort()` → unsorted)", () => {
  // Two pieces carry face:a, tagged [p, q] and [r] (tags are kept sorted). A reference tagged [q, p] is the first.
  const b = body("body:x", 1, view(), [["face:a"], ["face:a"]]);
  const names = { tagFor: (_b, i) => (i === 0 ? ["face:p", "face:q"] : ["face:r"]), edges: [[]] };
  assert.deepEqual(resolveFaceName([b], names, { name: "face:a", tag: ["face:q", "face:p"] }), { body: 0, index: 0, warning: null });
});

test("resolveEdgeName: a name without ends that two edges fit is ambiguous; one that a single edge fits but not by name is lost", () => {
  // Without `;ends:` the ends rule never runs: two edges between a and b → ambiguous 2 (the ends rule would say lost);
  // one edge between a and b, named with its ends (made while another lay there) → lost, not found with a warning.
  const two = { edges: [[{ name: "edge:a+b;ends:c,e", faces: ["a", "b"], ends: ["c", "e"] }, { name: "edge:a+b;ends:c,f", faces: ["a", "b"], ends: ["c", "f"] }]] };
  assert.deepEqual(resolveEdgeName(two, "edge:a+b"), { ambiguous: 2 });
  const one = { edges: [[{ name: "edge:a+b;ends:c,e", faces: ["a", "b"], ends: ["c", "e"] }]] };
  assert.deepEqual(resolveEdgeName(one, "edge:a+b"), { lost: true });
});

// Survivors 11-08 (issue #424, seen again on 465fed8).

test("resolveFaceName: the one face carrying the name, with the reference's two-name tag, is found without a warning though its origin lies off it", () => {
  // One face carries face:a; its tag (all its neighbours, no other piece to tell apart) is [p, q]. A reference tagged
  // [q, p] (sorted: "face:p,face:q") with its origin at (5, 5, 5), off the face (the view's mesh is empty, so the face
  // holds no point), has its tag: the face it was drawn on, no warning. (Comparing the tag joined with "" against the
  // reference's joined with ",", or never matching by tag, would leave only the origin and so warn "whole".)
  const b = body("body:x", 1, view(), [["face:a"]]);
  const names = { tagFor: () => ["face:p", "face:q"], edges: [[]] };
  assert.deepEqual(resolveFaceName([b], names, { name: "face:a", tag: ["face:q", "face:p"], origin: [5, 5, 5] }), { body: 0, index: 0, warning: null });
  // The same face with another tag and the origin still off it: the piece it was drawn on is gone, so found, warned.
  assert.deepEqual(resolveFaceName([b], names, { name: "face:a", tag: ["face:r"], origin: [5, 5, 5] }), { body: 0, index: 0, warning: "whole" });
});

// Survivors 11-08 (#424): what a Combine's piece is remembered by, and which remembered ids are its own.

test("shownFaces: each face's first name once, sorted, a face without names adding none", () => {
  // Firsts: face:u/b, (none), face:u/a, face:u/b again; once each and sorted: [face:u/a, face:u/b] (the later "x" is no face's first).
  assert.deepEqual(shownFaces([{ names: ["face:u/b", "x"] }, { names: [] }, { names: ["face:u/a"] }, { names: ["face:u/b"] }]), ["face:u/a", "face:u/b"]);
});

test("combineNames: a remembered piece is matched by its faces in any order, and only an id this Combine could give counts", () => {
  // Piece 0 holds the target's face (it keeps body:t); piece 1 the tool's faces b then a, so its shown faces are
  // [face:u/a, face:u/b]. Each remembered id below has those faces, listed b first (as data might hold them).
  const t = body("body:t", 1, view(), [["face:t/a"]]);
  const tool = body("body:u", 2, view(), [["face:u/b"], ["face:u/a"]]);
  const result = { bodies: [100, 101], history: [{ faces: [{ body: 1, face: 0 }] }, { faces: [{ body: 2, face: 0 }, { body: 2, face: 1 }] }] };
  const views = [view({ face_areas: [1] }), view({ face_areas: [1, 1] })];
  const piece = (id) => {
    const r = combineNames("feature-9", "difference", t, [tool], result, views, 1, new Map([[id, ["face:u/b", "face:u/a"]]]));
    return [r.bodies.map((b) => b.id), r.nextPiece];
  };
  // piece:12 is this Combine's and its faces match whatever their order: piece 1 is piece 12, next 13.
  assert.deepEqual(piece("body:feature-9/piece:12"), [["body:t", "body:feature-9/piece:12"], 13]);
  // Not numbers this Combine gives: "02" (a leading 0), "2x", and another Combine's piece 2 (its prefix as long as
  // ours): each is ignored, so the piece takes the lowest free number, 1.
  for (const id of ["body:feature-9/piece:02", "body:feature-9/piece:2x", "body:feature-8/piece:2"])
    assert.deepEqual(piece(id), [["body:t", "body:feature-9/piece:1"], 2], id);
});

test("resolveOldEdge: a side the view lists past the body's faces holds no names", () => {
  // One face, named face:a; the one edge's other side is face 5, which the body does not have, so it holds no name:
  // an edge between face:a and any other name is lost, whichever side the missing face is on.
  for (const pair of [[0, 5], [5, 0]]) {
    const b = body("body:t", 1, view({ edge_faces: [pair] }), [["face:a"]]);
    assert.deepEqual(resolveOldEdge([b], "face:a", "Stryker was here"), { lost: true }, String(pair));
  }
});

test("combineNames: a remembered number goes only to the one piece with its faces, when no other remembered piece has them", () => {
  // Pieces 1 and 2 (after the keeper, piece 0) have the tool's faces a and b alone: shown [face:u/a] and [face:u/b];
  // piece 1 is first (the larger, 20 against 10).
  const t = body("body:t", 1, view(), [["face:t/a"]]);
  const tool = body("body:u", 2, view(), [["face:u/a"], ["face:u/b"]]);
  const result = { bodies: [100, 101, 102], history: [{ faces: [{ body: 1, face: 0 }] }, { faces: [{ body: 2, face: 0 }] }, { faces: [{ body: 2, face: 1 }] }] };
  const views = [view({ face_areas: [1] }), view({ volume: 20, face_areas: [1] }), view({ volume: 10, face_areas: [1] })];
  const run = (remembered) => {
    const r = combineNames("feature-9", "difference", t, [tool], result, views, 1, new Map(remembered));
    return [r.bodies.slice(1).map((b) => b.id), r.renumbered];
  };
  // Piece 3 remembered with b's faces: piece 2 takes 3, piece 1 the lowest free, 1. Nothing renumbered.
  assert.deepEqual(run([["body:feature-9/piece:3", ["face:u/b"]]]), [["body:feature-9/piece:1", "body:feature-9/piece:3"], []]);
  // Piece 1 remembered with faces no piece has now: it goes to no piece, so 1 is free again and piece 1 takes it,
  // which is a number given to another piece's faces: renumbered. Piece 2 takes 2.
  assert.deepEqual(run([["body:feature-9/piece:1", ["face:u/z"]]]), [["body:feature-9/piece:1", "body:feature-9/piece:2"], ["body:feature-9/piece:1"]]);
  // Pieces 5 and 7 both remembered with b's faces: neither can be told apart, so neither is given; the pieces take 1 and 2.
  assert.deepEqual(run([["body:feature-9/piece:5", ["face:u/b"]], ["body:feature-9/piece:7", ["face:u/b"]]]), [["body:feature-9/piece:1", "body:feature-9/piece:2"], []]);
});

test("combineNames: two pieces with the same faces share a remembered piece's faces, so neither is given its number", () => {
  // Pieces 1 and 2 both show [face:u/a] (each a part of the tool's face a): piece 5 remembered with those faces
  // matches two pieces, so it is given to neither; they take 1 and 2 (the larger first).
  const t = body("body:t", 1, view(), [["face:t/a"]]);
  const tool = body("body:u", 2, view(), [["face:u/a"]]);
  const result = { bodies: [100, 101, 102], history: [{ faces: [{ body: 1, face: 0 }] }, { faces: [{ body: 2, face: 0 }] }, { faces: [{ body: 2, face: 0 }] }] };
  const views = [view({ face_areas: [1] }), view({ volume: 20, face_areas: [1] }), view({ volume: 10, face_areas: [1] })];
  const r = combineNames("feature-9", "difference", t, [tool], result, views, 1, new Map([["body:feature-9/piece:5", ["face:u/a"]]]));
  assert.deepEqual([r.bodies.map((b) => [b.id, b.handle]), r.nextPiece], [[["body:t", 100], ["body:feature-9/piece:1", 101], ["body:feature-9/piece:2", 102]], 3]);
});

// bug-reports #21 (nightly timeline fuzzing, seeds 12533730552279023646 and 18304726586209635915): a sketch on a box's
// top whose box was made taller since keeps its middle at the height it was drawn at, so judged in 3D the top no
// longer held it and Design warned that the sketch's piece was gone. A point is judged on a flat face square onto it.

/** The box [lo, hi] as a view: its mesh (`boxMesh`), each face's outward normal and centroid. */
function boxView(lo, hi) {
  const mid = (i) => (lo[i] + hi[i]) / 2;
  const face_normals = [[-1, 0, 0], [1, 0, 0], [0, -1, 0], [0, 1, 0], [0, 0, -1], [0, 0, 1]];
  const face_centroids = [[lo[0], mid(1), mid(2)], [hi[0], mid(1), mid(2)], [mid(0), lo[1], mid(2)], [mid(0), hi[1], mid(2)], [mid(0), mid(1), lo[2]], [mid(0), mid(1), hi[2]]];
  const area = (a, b) => (hi[a] - lo[a]) * (hi[b] - lo[b]);
  return view({ mesh: boxMesh(lo, hi), face_normals, face_centroids, face_areas: [area(1, 2), area(1, 2), area(0, 2), area(0, 2), area(0, 1), area(0, 1)] });
}

test("resolveFaceName: a point is judged square onto a flat face, so a top raised since its sketch was drawn still holds the sketch's middle", () => {
  // Hand-worked from seed 12533730552279023646: the box 8 x 40, its top raised from z 24 to z 54; the one face carrying
  // face:t (index 5) is tagged [back, front, left, right], the reference [front, left] (the piece it was drawn on). The
  // sketch's middle (1.5, 18) at its drawn height z 24 lies under the top (x 0..8, y 0..40): held, so no warning.
  const names = (tag) => ({ tagFor: (_b, i) => (i === 5 ? tag : []), edges: [[]] });
  const tall = body("body:t", 1, boxView([0, 0, 0], [8, 40, 54]), [[], [], [], [], [], ["face:t"]]);
  const whole = names(["face:back", "face:front", "face:left", "face:right"]);
  assert.deepEqual(resolveFaceName([tall], whole, { name: "face:t", tag: ["face:front", "face:left"], origin: [1.5, 18, 24] }), { body: 0, index: 5, warning: null });
  // Below the face as far as above it: held too (square onto the plane, either side).
  assert.deepEqual(resolveFaceName([tall], whole, { name: "face:t", tag: ["face:front", "face:left"], origin: [1.5, 18, 84] }), { body: 0, index: 5, warning: null });
  // Off the top by x (8 + 1e-3, more than SAME_CORNER): the piece is gone, found with the warning "whole", at any height.
  assert.deepEqual(resolveFaceName([tall], whole, { name: "face:t", tag: ["face:front", "face:left"], origin: [8.001, 18, 54] }), { body: 0, index: 5, warning: "whole" });
  assert.deepEqual(resolveFaceName([tall], whole, { name: "face:t", tag: ["face:front", "face:left"], origin: [8.001, 18, 24] }), { body: 0, index: 5, warning: "whole" });
  // originOn wins over origin, and is judged square onto the face the same way.
  assert.deepEqual(resolveFaceName([tall], whole, { name: "face:t", tag: ["face:front", "face:left"], origin: [100, 100, 0], originOn: () => [7, 39, 0] }), { body: 0, index: 5, warning: null });
});

test("resolveFaceName: among pieces of a whole-face reference, the piece under the origin seen square onto each piece is taken", () => {
  // Two equal pieces of face:t, tops of boxes x 0..5 and x 5..10 (y 0..10) at z 10: a reference made on the whole
  // face with its origin (7, 5) at z 3, drawn before the boxes grew, goes to the second piece with "split". Judged in
  // 3D neither piece holds it and the two are equally large: ambiguous, never guessed.
  const a = body("body:a", 1, boxView([0, 0, 0], [5, 10, 10]), [[], [], [], [], [], ["face:t"]]);
  const b = body("body:b", 2, boxView([5, 0, 0], [10, 10, 10]), [[], [], [], [], [], ["face:t"]]);
  const names = { tagFor: () => [], edges: [[], []] };
  assert.deepEqual(resolveFaceName([a, b], names, { name: "face:t", origin: [7, 5, 3] }), { body: 1, index: 5, warning: "split" });
  assert.deepEqual(resolveFaceName([a, b], names, { name: "face:t", origin: [2, 5, 30] }), { body: 0, index: 5, warning: "split" });
  // Under neither piece (y 11): the largest, and these tie: ambiguous.
  assert.deepEqual(resolveFaceName([a, b], names, { name: "face:t", origin: [7, 11, 10] }), { ambiguous: 2 });
});

test("resolveFaceName: a face with no normal (curved) is judged in 3D as before", () => {
  // The same raised top told it has no normal: the middle at z 24 is 30 mm off it, so the piece is gone, warned "whole".
  const v = boxView([0, 0, 0], [8, 40, 54]);
  const curved = body("body:c", 1, { ...v, face_normals: v.face_normals.map((n, i) => (i === 5 ? null : n)) }, [[], [], [], [], [], ["face:t"]]);
  const names = { tagFor: () => ["face:other"], edges: [[]] };
  assert.deepEqual(resolveFaceName([curved], names, { name: "face:t", tag: ["face:mine"], origin: [1.5, 18, 24] }), { body: 0, index: 5, warning: "whole" });
  assert.deepEqual(resolveFaceName([curved], names, { name: "face:t", tag: ["face:mine"], origin: [1.5, 18, 54] }), { body: 0, index: 5, warning: null });
});

test("faceHoldsSquare by hand on a slanted face: a point moved off along the normal, to either side, is still held; with no normal or no centroid it is judged in 3D (bug-reports #84)", () => {
  // The normal n = (2, 3, 6)/7 is a unit (4 + 9 + 36 = 49) with three different parts, so each part's sign shows.
  // The triangle A (1,2,3), B (31,-18,3), C (1,22,-7) lies square to it: AB = (30,-20,0) and AC = (0,20,-10), with
  // 2·30 - 3·20 = 0 and 3·20 - 6·10 = 0. Its centroid is (33, 6, -1)/3 = (11, 2, -1/3).
  // q = A + AB/2 + AC/4 = (16, -3, 0.5) is inside it, over 1 mm from every edge.
  const mesh = { positions: [1, 2, 3, 31, -18, 3, 1, 22, -7], indices: [0, 1, 2], triangle_faces: [0] };
  const n = [2 / 7, 3 / 7, 6 / 7];
  const c = [11, 2, -1 / 3];
  const flat = view({ mesh, face_normals: [n], face_centroids: [c] });
  const q = [16, -3, 0.5];
  // 14 mm along n is (4, 6, 12): 14 mm above and below q.
  const above = [20, 3, 12.5];
  const below = [12, -9, -11.5];
  for (const p of [q, above, below]) assert.equal(faceHoldsSquare(flat, 0, p), true, `${p}`);
  // A - AB/2 - AC/4 = (-14, 7, 5.5) is in the face's plane but outside the triangle: 14 mm above it is not held.
  assert.equal(faceHoldsSquare(flat, 0, [-10, 13, 17.5]), false);
  // With no normal (left out, or null on a curved face), or no centroid, the point is judged where it is: only q is on the face.
  for (const v of [view({ mesh, face_centroids: [c] }), view({ mesh, face_normals: [null], face_centroids: [c] }), view({ mesh, face_normals: [n] }), view({ mesh, face_normals: [n], face_centroids: [] })]) {
    assert.equal(faceHoldsSquare(v, 0, q), true);
    assert.equal(faceHoldsSquare(v, 0, above), false);
  }
});
