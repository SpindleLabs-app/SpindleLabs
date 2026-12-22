// Slips in TestLab's newer pure parts that no other test notices (test audit of 22 Dec 2026): the edge of a whole part
// tapped (aim.ts), the angles a named direction starts from, the mesh size of a part whose first box isn't its thinnest
// and of a leaning pipe (heat-mesh.ts), a probe on a part drawn bent and bending up (probe.ts), the heat check with a
// hold and a heater (heat-check.ts), the heat books of a test below 0 °C (heat-results.ts), and which heat studies a
// situation may start (situations.ts). Each value worked by hand beside it.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { DisplayMesh, HeatTest, HeatTestResult, StableId } from "@fission/core";
import { angleVector, edgeFacesAt, NAMED_ANGLES } from "../src/aim.ts";
import { heatCheckLines, heatCheckOf } from "../src/heat-check.ts";
import { meshSizeOf } from "../src/heat-mesh.ts";
import { heatAnswerProblem, heatScale } from "../src/heat-results.ts";
import { bendReading, nearSharpSpot, probeNearSharp, probeOn } from "../src/probe.ts";
import { sharpSpotsOf } from "../src/sharp-spots.ts";
import { isEmptyStudy, situationData, situationOf, startAnswers } from "../src/situations.ts";
import { addHeatGroup, addHeatStudy, emptyTestLab, heatStudyOf } from "../src/study.ts";

type V = [number, number, number];

/** Flat faces, each a list of polygons (corners in order round it, cut into triangles from the first), as a display mesh with these edges. */
function meshOf(faces: V[][][], edges: [V, V][] = []): DisplayMesh {
  const positions: number[] = [];
  const triangle_faces: number[] = [];
  faces.forEach((polygons, f) => {
    for (const q of polygons)
      for (let i = 1; i + 1 < q.length; i++) {
        positions.push(...q[0], ...q[i], ...q[i + 1]);
        triangle_faces.push(f);
      }
  });
  return { positions, normals: positions.map(() => 0), indices: positions.slice(0, positions.length / 3).map((_, i) => i), triangle_faces, edge_lines: edges.flat(2), edge_line_edges: edges.map((_, i) => i) };
}

test("a box's twelve edges: each joins its own two faces, not the two its ends touch", () => {
  // A 30 × 20 × 10 box. Faces: 0 x = 0, 1 x = 30, 2 y = 0, 3 y = 20, 4 z = 0, 5 z = 10. An edge lies in the two faces
  // whose fixed coordinate both its ends share; the faces at its ends touch it at one corner only.
  const size: V = [30, 20, 10];
  const faces: V[][][] = [];
  const at = (k: number, v: number, a: number, b: number): V => {
    const p: V = [0, 0, 0];
    p[k] = v;
    p[(k + 1) % 3] = a;
    p[(k + 2) % 3] = b;
    return p;
  };
  for (let k = 0; k < 3; k++)
    for (const v of [0, size[k]]) {
      const [a, b] = [size[(k + 1) % 3], size[(k + 2) % 3]];
      faces.push([[at(k, v, 0, 0), at(k, v, a, 0), at(k, v, a, b), at(k, v, 0, b)]]);
    }
  const edges: [V, V][] = [];
  const want: [number, number][] = [];
  for (let k = 0; k < 3; k++)
    for (const i of [0, 1])
      for (const j of [0, 1]) {
        const [m, n] = [(k + 1) % 3, (k + 2) % 3];
        edges.push([at(k, 0, i * size[m], j * size[n]), at(k, size[k], i * size[m], j * size[n])]);
        want.push([2 * m + i, 2 * n + j].sort((x, y) => x - y) as [number, number]);
      }
  const mesh = meshOf(faces, edges);
  assert.equal(edges.length, 12);
  want.forEach((pair, e) => assert.deepEqual(edgeFacesAt(mesh, e), pair, `edge ${e}`));
});

test("a slot across the top: the front edge of one side joins its own top only, not the top further along the same line", () => {
  // From the front (y = 0): x 0 to 30, z 0 to 10, a slot 5 deep from x = 10 to 20. The two tops' front edges are on one
  // line (y = 0, z = 10), 0 to 10 and 20 to 30. Faces: 0 front, 1 the left top, 2 the right top.
  const front: V[][] = [
    [[0, 0, 0], [10, 0, 0], [10, 0, 10], [0, 0, 10]],
    [[10, 0, 0], [20, 0, 0], [20, 0, 5], [10, 0, 5]],
    [[20, 0, 0], [30, 0, 0], [30, 0, 10], [20, 0, 10]],
  ];
  const top = (x: number): V[][] => [[[x, 0, 10], [x + 10, 0, 10], [x + 10, 20, 10], [x, 20, 10]]];
  const mesh = meshOf([front, top(0), top(20)], [
    [[0, 0, 10], [10, 0, 10]],
    [[20, 0, 10], [30, 0, 10]],
    [[30, 0, 10], [20, 0, 10]],
  ]);
  assert.deepEqual(edgeFacesAt(mesh, 0), [0, 1]);
  assert.deepEqual(edgeFacesAt(mesh, 1), [0, 2]);
  assert.deepEqual(edgeFacesAt(mesh, 2), [0, 2], "run the other way");
});

test("an angle started from a named direction points the way it did", () => {
  // Down is −Z the way gravity pulls; +y is 90° round from +X, −y is −90°.
  const want = { down: [0, 0, -1], up: [0, 0, 1], "+x": [1, 0, 0], "-x": [-1, 0, 0], "+y": [0, 1, 0], "-y": [0, -1, 0] };
  assert.deepEqual(Object.fromEntries(Object.entries(NAMED_ANGLES).map(([d, a]) => [d, angleVector(a.around, a.up)])), want);
});

test("hand-worked: the mesh is sized by the thinnest box the kernel could measure, not the first", () => {
  // A 100 mm long bar whose end is a right triangle, sides 30 and 40, so the long side is 50. Its long side's wall is
  // two faces of 50 × 50 (2500 mm² each), so the 40 mm side's wall (40 × 100 = 4000 mm²) is the largest face.
  // Measured square to the 40 side: 40 × 30 × 100, the kernel's size 30/2 = 15 mm. Square to the long side: 50 × 24 ×
  // 100 (the triangle's height over its long side is 30·40/50 = 24), 24/2 = 12 mm (√(50² + 24² + 100²)/60 = 1.9 and
  // 24/1.5 = 16 don't matter). The kernel may pick 12, so Fine asks half of it, 6, taken a millionth smaller and rounded
  // down to three figures: 5.99. Coarse asks double, 24, but no more than 24/1.5 = 16: 15.9.
  const [a, b, c]: [V, V, V] = [[0, 0, 0], [40, 0, 0], [0, 30, 0]];
  const up = (p: V, z: number): V => [p[0], p[1], z];
  const wall = (p: V, q: V, z0: number, z1: number): V[] => [up(p, z0), up(q, z0), up(q, z1), up(p, z1)];
  const mesh = meshOf([[[a, c, b]], [[up(a, 100), up(b, 100), up(c, 100)]], [wall(a, b, 0, 100)], [wall(b, c, 0, 50)], [wall(b, c, 50, 100)], [wall(c, a, 0, 100)]]);
  assert.equal(meshSizeOf("fine", mesh), 5.99);
  assert.equal(meshSizeOf("coarse", mesh), 15.9);
});

test("hand-worked: a leaning rod cut level at both ends is sized by its own 10 mm, not by the space it leans across", () => {
  // A rod 10 mm across leaning along (1, 1, 1), cut level at z = 0 and z = 60. Along the world's axes it is over 60 mm
  // every way, a size of 30 mm or more; along its own axis it is 10 mm across, so the kernel's 10/2 = 5 mm and Fine
  // 2.5. Drawn with 48 flat strips it is between 10·cos(3.75°) = 9.978 and 10 mm across: Fine between 2.49 and 2.5.
  const s = 1 / Math.sqrt(3);
  const u: V = [1 / Math.sqrt(2), -1 / Math.sqrt(2), 0];
  const v: V = [1 / Math.sqrt(6), 1 / Math.sqrt(6), -2 / Math.sqrt(6)];
  const N = 48;
  const at = (i: number, z: number): V => {
    const t = (2 * Math.PI * i) / N;
    const p = [0, 1, 2].map((k) => 5 * Math.cos(t) * u[k] + 5 * Math.sin(t) * v[k]);
    const along = (z - p[2]) / s; // how far up the rod this strip's line meets the level z
    return p.map((x) => x + along * s) as V;
  };
  const ring = (z: number) => Array.from({ length: N }, (_, i) => at(i, z));
  const side = Array.from({ length: N }, (_, i): V[] => [at(i, 0), at(i + 1, 0), at(i + 1, 60), at(i, 60)]);
  const fine = meshSizeOf("fine", meshOf([side, [ring(0).reverse()], [ring(60)]]));
  assert.ok(typeof fine === "number" && fine >= 2.49 && fine <= 2.5, `Fine asked ${JSON.stringify(fine)}`);
});

test("a probe on a part drawn bent: near a sharp spot is judged on the part as it is, not where the drawing moved it", () => {
  // A strip along x: corners held at x = 0; the free end (x = 100) bends 1 mm back towards the hold, drawn 95 times
  // bigger, so it is drawn at x = 5. The mesh's elements are 10 mm: 100 mm away is far from the hold, 5 mm is near.
  const answer = {
    points: [0, 0, 0, 0, 10, 0, 100, 0, 0, 100, 10, 0],
    triangles: [0, 2, 1, 1, 2, 3],
    triangleFaces: [0, 0],
    displacement: [0, 0, 0, 0, 0, 0, -1, 0, 0, -1, 0, 0],
    vonMises: [10, 10, 1, 1],
    size: 10,
  };
  const free = probeOn(answer, 95, [5, 0, 0], 1)!;
  assert.deepEqual(free.at, [5, 0, 0]);
  assert.deepEqual(free.point, [100, 0, 0]);
  assert.ok(nearSharpSpot(sharpSpotsOf(answer), free.at, 10), "where it is drawn is within 10 mm of the hold");
  assert.equal(probeNearSharp(answer, free), false);
  // The held end itself is near.
  assert.equal(probeNearSharp(answer, probeOn(answer, 95, [0, 0, 0], 2)!), true);
});

test("hand-worked: a bend straight up reads its whole length", () => {
  // Every corner moves 2 along x, 3 along y and 6 up: √(4 + 9 + 36) = 7 mm. And 0.4 mm straight down reads 0.4 mm.
  const flat = { points: [0, 0, 0, 10, 0, 0, 0, 10, 0], triangles: [0, 1, 2] };
  const read = (d: V) => bendReading({ displacement: [...d, ...d, ...d] }, probeOn({ ...flat, displacement: [...d, ...d, ...d] }, 1, [0, 0, 0], 1)!);
  assert.equal(read([2, 3, 6]), 7);
  assert.equal(read([0, 0, -0.4]), 0.4);
});

/** A heat answer on one triangle (legs 10 mm) with these temperatures and watts. */
const heat = (o: Partial<HeatTestResult>): HeatTestResult => ({
  points: [0, 0, 0, 10, 0, 0, 0, 10, 0],
  triangles: [0, 1, 2],
  triangleFaces: [0],
  temperature: [o.hottest!, o.coldest!, o.coldest!],
  flux: [0, 0, 0, 0, 0, 0, 0, 0, 0],
  hottest: 0,
  hottestAt: [0, 0, 0],
  coldest: 0,
  coldestAt: [10, 0, 0],
  maxFlux: 0,
  maxFluxAt: [0, 0, 0],
  supplied: [],
  heated: [],
  convected: [],
  outside: 0,
  size: 5,
  nodes: 100,
  elements: 1,
  worstQuality: 0.5,
  method: "direct",
  iterations: 1,
  relativeResidual: 1e-12,
  ...o,
});

test("hand-worked: a heater on a held part: the heat moved still depends on the mesh, so its change is judged", () => {
  // Held at 20 °C and at 80 °C, and heated by 1 W. The hot hold puts in 3 W on Normal and 4 W on Fine, so the heat moved
  // is 1 + 3 = 4 W, then 1 + 4 = 5 W: up a quarter, 25%, past the 5% that counts as settled.
  const sent: HeatTest = { conductivity: 1, held: [{ faces: [0], temperature: 20 }, { faces: [1], temperature: 80 }], heated: [{ faces: [2], power: 1 }] };
  const c = heatCheckOf(heat({ hottest: 80, coldest: 20, supplied: [-4, 3], heated: [1] }), heat({ hottest: 80, coldest: 20, supplied: [-5, 4], heated: [1] }), sent);
  assert.deepEqual([c.movedJudged, c.normal.moved, c.fine.moved, c.movedChange, c.moved, c.verdict], [true, 4, 5, 0.25, "climbs", "not settled"]);
  assert.ok(heatCheckLines(c).some((l) => l.startsWith("Heat moved: 4 W on Normal, 5 W on Fine (25%): rose, not settled.")));
});

test("hand-worked: a part all at −100 °C (nothing flows) is a right answer; the books are measured by the size of the cold", () => {
  // Held at −100 °C, k = 200 W/(m·K), the triangle's box diagonal √(10² + 10²) = 14.142 mm: 200 × 0.0141421 = 2.82843
  // W/K, × (1 + 100) K = 285.67 W, the size a round-off slip in the books is measured against.
  const sent: HeatTest = { conductivity: 200, held: [{ faces: [0], temperature: -100 }] };
  const cold = heat({ hottest: -100, coldest: -100, supplied: [1e-13] });
  assert.ok(Math.abs(heatScale(cold, sent) - 285.671) < 1e-3, String(heatScale(cold, sent)));
  assert.equal(heatAnswerProblem(cold, sent), null);
});

test("a heat study with any group set up, a cooling alone too, is not empty: no situation is written over it", () => {
  const base = addHeatStudy(emptyTestLab(), { ref: { kind: "body", id: "body:feature-1" as StableId }, label: "Body 1" });
  const sit = situationOf("warm-room");
  const answers = { ...startAnswers(sit, "pla"), faces: { held: [], pushed: [], hot: [], heated: [{ ref: { kind: "face" as const, id: "face:a" as StableId }, label: "A" }] } };
  assert.equal(isEmptyStudy(base.study), true);
  assert.ok("data" in situationData(base.data, base.study.id, sit, answers));
  for (const kind of ["held", "heater", "cooler", "others"] as const) {
    const { data } = addHeatGroup(base.data, base.study.id, kind);
    assert.equal(isEmptyStudy(heatStudyOf(data, base.study.id)), false, kind);
    assert.deepEqual(situationData(data, base.study.id, sit, answers), { refused: "This study is set up already: a situation starts only an empty one." }, kind);
  }
});
