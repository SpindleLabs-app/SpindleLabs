// Slips in run.ts and study.ts that no other test notices (test audits of 4 and 22 Dec 2026), each value worked by hand
// in the comment beside it: which way −Y is, a load that can't be sent, a curved face among flat ones, the balance
// check along each axis on its own, a bent part's edge lines, and a heat study's join kept through a file and dropped
// with its picks on another body.
import { test } from "node:test";
import assert from "node:assert/strict";
import { materialLibrary, type DisplayMesh, type FaceFound, type StableId, type StressTestResult } from "@fission/core";
import { toggleHeatFace } from "../src/heat-study.ts";
import { answerProblem, AXIS, bentMesh, kernelLoads, MAX_IMBALANCE, stressTestOf } from "../src/run.ts";
import { addHeatGroup, addHeatStudy, addLoad, addStudy, chooseBody, editHeatStudy, emptyTestLab, heatStudyOf, joinBodies, readTestLab, setLoad, setMaterial, studyOf, toggleHeld, togglePushed, type HeldFace, type Load } from "../src/study.ts";

const body = (n: number) => ({ ref: { kind: "body" as const, id: `body:feature-${n}` as StableId }, label: `Body ${n}` });
const face = (name: string): HeldFace => ({ ref: { kind: "face", id: `face:${name}` as StableId }, label: name });
const load = (l: Partial<Load>): Load => ({ id: "load-1", faces: [], amount: 10, unit: "N", direction: "down", ...l });

/** Triangles, each three corners and the face it is on. */
function meshOf(tris: { face: number; at: number[][] }[]): DisplayMesh {
  const positions = tris.flatMap((t) => t.at.flat());
  return { positions, normals: positions.map(() => 0), indices: tris.flatMap((_, i) => [3 * i, 3 * i + 1, 3 * i + 2]), triangle_faces: tris.map((t) => t.face), edge_lines: [], edge_line_edges: [] };
}

/** Face 0 flat in z = 1; face 1 bent: one triangle in z = 0 and one in x = 0. */
const MIXED = meshOf([
  { face: 0, at: [[0, 0, 1], [2, 0, 1], [0, 2, 1]] },
  { face: 1, at: [[0, 0, 0], [1, 0, 0], [0, 1, 0]] },
  { face: 1, at: [[0, 0, 0], [0, 1, 0], [0, 0, 1]] },
]);

test("by hand: every named direction pushes 10 N the way its name says", () => {
  const want = { down: [0, 0, -10], up: [0, 0, 10], "+x": [10, 0, 0], "-x": [-10, 0, 0], "+y": [0, 10, 0], "-y": [0, -10, 0] } as const;
  assert.deepEqual(Object.keys(AXIS).sort(), Object.keys(want).sort());
  for (const [direction, force] of Object.entries(want)) {
    const got = kernelLoads(load({ direction: direction as keyof typeof want }), [0], MIXED, "Load 1") as { force: number[] }[];
    assert.deepEqual(got[0].force.map((x) => x + 0), force, direction); // + 0: −0 is 0 here
  }
});

test("a push square into a flat face and a curved one together is refused: one flat face doesn't excuse the other", () => {
  assert.ok(Array.isArray(kernelLoads(load({ direction: "into" }), [0], MIXED, "Load 1")), "the flat face alone is fine");
  const got = kernelLoads(load({ direction: "into" }), [0, 1], MIXED, "Load 1");
  assert.deepEqual(got, { refused: "Load 1 pushes square into a face that isn't flat: choose a direction (down, up, along X or Y) or a pressure." });
});

test("a load that can't be sent refuses the whole test, named by its number: never tested without it", () => {
  let { data, study } = addStudy(emptyTestLab(), body(1));
  data = setMaterial(data, study.id, "pla");
  data = toggleHeld(data, study.id, study.fixtures[0].id, face("held"));
  const good = addLoad(data, study.id);
  const down = setLoad(togglePushed(good.data, study.id, good.load.id, face("flat")), study.id, good.load.id, { direction: "down" });
  assert.ok("data" in down);
  const bad = addLoad(down.data, study.id); // a new load pushes square into its face
  data = togglePushed(bad.data, study.id, bad.load.id, face("curved"));
  const s = studyOf(data, study.id);
  const found = new Map<string, FaceFound>([["face:held", { status: "found", face: 0 }], ["face:flat", { status: "found", face: 0 }], ["face:curved", { status: "found", face: 1 }]]);
  const now = { faces: { mesh: MIXED, faces: [], labels: [], found: [], inputs: [] }, found, lost: [] };
  assert.deepEqual(stressTestOf(s, now, materialLibrary().get("pla")!.mechanical!), { refused: "Load 2 pushes square into a face that isn't flat: choose a direction (down, up, along X or Y) or a pressure." });
});

/** An answer whose loads are `applied` and whose holds push back with `reaction`; 10 MPa everywhere it matters. */
const balanced = (applied: [number, number, number], reaction: [number, number, number]): StressTestResult => ({
  points: [0, 0, 0, 1, 0, 0, 0, 1, 0],
  triangles: [0, 1, 2],
  triangleFaces: [0],
  displacement: [0.002, 0, 0, 0, 0, 0, 0, 0, 0],
  vonMises: [10, 5, 0],
  maxDisplacement: 0.002,
  maxDisplacementAt: [0, 0, 0],
  maxVonMises: 10,
  maxVonMisesAt: [0, 0, 0],
  maxPrincipal: 10,
  maxPrincipalAt: [0, 0, 0],
  safetyFactor: 25,
  applied,
  reaction,
  size: 0.5,
  nodes: 10,
  elements: 1,
  worstQuality: 0.8,
  method: "direct",
  iterations: 1,
  relativeResidual: 1e-14,
});

test("the balance is checked along every axis: 100 N one way needs 100 N back, at 0.9× and 1.1× of the share allowed", () => {
  for (const k of [0, 1, 2]) {
    const along = (x: number): [number, number, number] => [0, 1, 2].map((i) => (i === k ? x : 0)) as [number, number, number];
    // The holds push back with −100 N, short by 0.9 or 1.1 of 100 × MAX_IMBALANCE.
    const sent = [{ faces: [0], force: along(100) }];
    const short = (share: number) => answerProblem(balanced(along(100), along(-100 + share * 100 * MAX_IMBALANCE)), 250, sent);
    assert.equal(short(0), null, `axis ${k}`);
    assert.equal(short(0.9), null, `axis ${k} at 0.9×`);
    assert.match(short(1.1) ?? "", /don't balance/, `axis ${k} at 1.1×`);
    // Pushing the same way as the load instead of back: off by 200 N.
    assert.match(answerProblem(balanced(along(100), along(100)), 250, sent) ?? "", /don't balance/, `axis ${k} the wrong way`);
  }
});

test("a bent part's edge lines bend with it: the line to a moved point ends where the point is drawn", () => {
  // One triangle, its corner at (1, 0, 0) moving 0.5 along +Z, drawn 4 times as far: at (1, 0, 2). Its three sides are
  // edges (no triangle on their other side): (0,0,0)–(1,0,2), (1,0,2)–(0,1,0), (0,1,0)–(0,0,0).
  const { mesh } = bentMesh({ points: [0, 0, 0, 1, 0, 0, 0, 1, 0], triangles: [0, 1, 2], triangleFaces: [0], displacement: [0, 0, 0, 0, 0, 0.5, 0, 0, 0] }, 4);
  assert.deepEqual(mesh.edge_lines, [0, 0, 0, 1, 0, 2, 1, 0, 2, 0, 1, 0, 0, 1, 0, 0, 0, 0]);
});

/** A heat study on Body 1 joined to Body 2, held on Body 2's end and cooled on Body 1's top. */
function joinedHeat() {
  let { data, study } = addHeatStudy(emptyTestLab(), body(1));
  data = joinBodies(data, study.id, [body(1), body(2)], false, new Set());
  for (const [kind, name] of [["held", "two/end"], ["cooler", "one/top"]] as const) {
    const g = addHeatGroup(data, study.id, kind);
    const r = editHeatStudy(g.data, study.id, (s) => toggleHeatFace(s, g.id, face(name)));
    assert.ok("data" in r);
    data = r.data;
  }
  return { data, id: study.id };
}

test("a heat study's joined bodies come back from a saved project: chosen ones and all", () => {
  const { data, id } = joinedHeat();
  assert.deepEqual(heatStudyOf(readTestLab(JSON.parse(JSON.stringify(data))), id).joined, [body(2)]);
  const all = joinBodies(data, id, [body(1)], true, new Set());
  assert.equal(heatStudyOf(readTestLab(JSON.parse(JSON.stringify(all))), id).joined, "all");
});

test("a joined study moved to another body: the join goes and so does every pick, which was on the old bodies", () => {
  const { data, id } = joinedHeat();
  const heat = heatStudyOf(chooseBody(data, id, body(3)), id);
  assert.deepEqual(heat.body, body(3));
  assert.equal(heat.joined, undefined);
  assert.deepEqual([heat.held[0].faces, heat.cooled[0].faces], [[], []]);

  const s = addStudy(emptyTestLab(), body(1));
  let stress = joinBodies(s.data, s.study.id, [body(1), body(2)], false, new Set());
  stress = toggleHeld(stress, s.study.id, s.study.fixtures[0].id, face("two/end"));
  const moved = studyOf(chooseBody(stress, s.study.id, body(3)), s.study.id);
  assert.deepEqual([moved.body, moved.joined, moved.fixtures[0].faces, moved.loads], [body(3), undefined, [], []]);
});
