// The heat findings of the 22 Dec 2026 hunt (bug-reports #40), each worked by hand: the walls of a sealed space aren't
// cooled as the room, a fluid that may warm the part, watts judged with two fluids, two holds that share an edge, the
// words just past a limit, and what a tapped reading beside a hold can be off by.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { DisplayMesh, HeatTest, HeatTestResult } from "@fission/core";
import { heatCheckLines, heatCheckOf } from "../src/heat-check.ts";
import { heatLimitWords } from "../src/heat-results.ts";
import { othersIndices, othersProblems, sealedFaces, sharedHoldWords } from "../src/heat-run.ts";
import { fluidWords, mayWarm, type HeatStudy } from "../src/heat-study.ts";
import { JOINED_STRESS } from "../src/join.ts";
import { HEAT_PROBE_HINT, PROBE_HINT } from "../src/probe.ts";
import { SUGGESTS } from "./shape-words.ts";

type P = [number, number, number];
/** A box's six faces (bottom, top, front, back, left, right), each with its own four points, wound outward; `inward` turns every one round. */
function box(lo: P, hi: P, inward = false): P[][] {
  const [[x0, y0, z0], [x1, y1, z1]] = [lo, hi];
  const quads: P[][] = [
    [[x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [x1, y0, z0]],
    [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]],
    [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]],
    [[x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]],
    [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]],
    [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]],
  ];
  return inward ? quads.map((q) => [...q].reverse()) : quads;
}
function meshOf(quads: P[][]): DisplayMesh {
  const mesh = { positions: [] as number[], indices: [] as number[], triangle_faces: [] as number[] };
  quads.forEach((q, f) => {
    const at = mesh.positions.length / 3;
    mesh.positions.push(...q.flat());
    mesh.indices.push(at, at + 1, at + 2, at, at + 2, at + 3);
    mesh.triangle_faces.push(f, f);
  });
  return { ...mesh, normals: [], edge_lines: [], edge_line_edges: [] };
}
const outer = box([10, 10, 0], [50, 50, 40]);
const inner = box([12, 12, 2], [48, 48, 38], true);
const face = (i: number) => ({ ref: { kind: "face", id: `f${i}` }, label: `Face ${i + 1}` });
/** A study with faces held (each group its faces' numbers and temperature), every other face in still air at 20 °C. */
const study = (...held: [number[], number][]) =>
  ({ held: held.map(([faces, temperature], i) => ({ id: `held-${i}`, faces: faces.map(face), temperature })), heated: [], cooled: [{ id: "cooler-9", faces: [], fluid: "still-air", temperature: 20, others: true }] }) as unknown as HeatStudy;
const now = (quads: P[][]) =>
  ({ faces: { mesh: meshOf(quads), faces: quads.map((_, i) => face(i).ref), labels: quads.map((_, i) => `Face ${i + 1}`) }, found: new Map(quads.map((_, i) => [`f${i}`, { status: "found", face: i }])), lost: [] }) as unknown as Parameters<typeof othersIndices>[1];

test("hand-worked: Cool every other face leaves out the six walls of a sealed Shell, wherever it stands", () => {
  // A 40 mm box, 2 mm walls, no face open: faces 0 to 5 outside, 6 to 11 round the space. Held on its bottom: 1 to 5.
  const n = now([...outer, ...inner]);
  assert.deepEqual([...sealedFaces(n.faces.mesh)].sort((a, b) => a - b), [6, 7, 8, 9, 10, 11]);
  assert.deepEqual(othersIndices(study([[0], 80]), n), [1, 2, 3, 4, 5]);
  // In aluminium the watts P leave by h·A: 5 × 0.04² = 0.008 m², so 2 W at 5 W/(m²·K) is 20 + 2 / 0.04 = 70 °C, where
  // the inside walls' 6 × 0.036² m² as well read 45.4 °C.
  const away = (faces: number[]) => faces.reduce((a, f) => a + (f < 6 ? 0.04 ** 2 : 0.036 ** 2), 0);
  assert.ok(Math.abs(20 + 2 / (5 * away(othersIndices(study([[0], 80]), n))) - 70) < 1e-9);
  // The same far from the origin, either side of it.
  for (const by of [-1000, 1000]) assert.equal(sealedFaces(meshOf([...outer, ...inner].map((q) => q.map(([x, y, z]) => [x + by, y - by, z + by] as P)))).size, 6);
  // Every outside face taken: nothing is left, and the words say why the inside doesn't count.
  assert.match(othersProblems(study([[0, 1, 2, 3, 4, 5], 80]), n)[0], /but no face is left: every face but the walls of the sealed space inside is held/);
});

test("a solid box, a box with an open side and two boxes apart have no sealed face", () => {
  assert.equal(sealedFaces(meshOf(outer)).size, 0);
  // A skin that isn't closed says nothing, whichever way it is wound.
  assert.equal(sealedFaces(meshOf(inner.slice(1))).size, 0);
  assert.equal(sealedFaces(meshOf([...outer, ...box([100, 0, 0], [110, 10, 10])])).size, 0);
  assert.deepEqual(othersIndices(study([[0], 80]), now(outer)), [1, 2, 3, 4, 5]);
});

test("a fluid hotter than something else set may warm the part: no promise that the low end is the safe side", () => {
  const s = { held: [{ temperature: 60 }], cooled: [{ temperature: 130 }, { temperature: 25 }] } as unknown as HeatStudy;
  assert.equal(mayWarm(s, { temperature: 130 }), true);
  assert.equal(mayWarm(s, { temperature: 25 }), false);
  assert.equal(mayWarm({ held: [], cooled: [{ temperature: 25 }, { temperature: 25 }] } as unknown as HeatStudy, { temperature: 25 }), false);
  assert.equal(fluidWords("still-air", undefined, true), "Still air, 5 W/(m²·K) (still air is usually 5 to 10; the low end: something else here is colder, so this may warm the part, and then the part can really get hotter than shown. Run it with your own number, 10, too)");
  assert.match(fluidWords("still-air"), /never comes out too cool/);
});

test("hand-worked: with two fluids and no heater the watts are judged; with heaters and one air they are the heaters'", () => {
  const run = (moved: number, nodes: number) => ({ hottest: 90, coldest: 20, outside: 0, supplied: [], convected: [moved, -moved], size: 1, nodes, elements: 1, held: [], heated: [], cooled: [moved, -moved], temperature: [], points: [], triangles: [], triangleFaces: [] }) as unknown as HeatTestResult;
  const fluids = (...ambient: number[]) => ({ conductivity: 0.182, cooled: ambient.map((a, i) => ({ faces: [i], coefficient: 1500, ambient: a })) }) as unknown as HeatTest;
  // The hunt's: 0.853 then 0.765 W, −10.3 %, past the 5 % the check settles at.
  const c = heatCheckOf(run(0.853, 100), run(0.765, 800), fluids(95, 15));
  assert.equal(c.movedJudged, true);
  assert.equal(c.verdict, "not settled");
  assert.doesNotMatch(heatCheckLines(c).join(" "), /set by the heaters/);
  assert.equal(heatCheckOf(run(2, 100), run(2, 800), fluids(20, 20)).movedJudged, false);
});

test("two holds at one temperature that share an edge say their watts are only right together", () => {
  const n = now(outer);
  // Bottom (0) and front (2) share an edge; bottom and top (1) don't touch.
  const said = sharedHoldWords(study([[0], 100], [[2], 100]), n);
  assert.match(said ?? "", /touch at one temperature, .*trust the two added together, not each\. The temperatures are right\.$/);
  assert.equal(sharedHoldWords(study([[0], 100], [[1], 100]), n), null);
  assert.equal(sharedHoldWords(study([[0], 100], [[2], 90]), n), null, "different temperatures are refused elsewhere");
});

test("just past a limit the warning doesn't read '57 °C, is past 57 °C'", () => {
  const limits = { softens: 57, melts: 160 } as Parameters<typeof heatLimitWords>[2];
  assert.match(heatLimitWords({ hottest: 57.02 }, "PLA", limits)!, /the hottest place, 57 °C, is just past 57 °C, where/);
  assert.match(heatLimitWords({ hottest: 63 }, "PLA", limits)!, /the hottest place, 63 °C, is past 57 °C, where/);
  assert.match(heatLimitWords({ hottest: 160.02 }, "PLA", limits)!, /is just past where PLA melts \(160 °C\)/);
  assert.equal(heatLimitWords({ hottest: 57 }, "PLA", limits), null);
});

test("patent rule: none of the new words suggests a change of shape", () => {
  assert.ok(HEAT_PROBE_HINT.startsWith(PROBE_HINT));
  for (const w of [HEAT_PROBE_HINT, JOINED_STRESS, fluidWords("water", undefined, true)]) assert.doesNotMatch(w, SUGGESTS);
});
