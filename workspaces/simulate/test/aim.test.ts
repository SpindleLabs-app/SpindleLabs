// H5c: a load's direction beyond the seven named ones (aim.ts, run.ts `directionOf`), the load units (study.ts), the
// "how big is that?" line (how-big.ts) and each load's arrow (load-arrows.ts). Hand-worked cases with the working
// shown, every new limit at 0.9× and 1.1×, every reader rule broken. On a page over a stand-in Design:
// test/page.test.ts ("H5c"); in a browser: apps/fission/e2e/testlab-page.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { DisplayMesh, FaceFound, FaceReference, StableId } from "@fission/core";
import {
  ABOUT_LOW,
  addLoad,
  addStudy,
  aimFaces,
  aimLostWords,
  aimRefusal,
  aimWords,
  amountRefusal,
  amountWords,
  angleVector,
  angleWords,
  AIM_CHOICES,
  aimPickHint,
  arrowLines,
  directionOf,
  edgeFacesAt,
  emptyTestLab,
  forceSize,
  G,
  howBigSources,
  howBigWords,
  KG_PER_LB,
  kernelLoads,
  kilopascals,
  KPA_PER,
  loadArrows,
  loadWords,
  MAX_AMOUNT,
  MEET_AT_ANGLE,
  meshSize,
  N_PER_LBF,
  newtons,
  ON_EDGE,
  pointOnFace,
  pressureSize,
  readTestLab,
  setLoad,
  studyFaces,
  studyLost,
  togglePushed,
  UNITS,
  vectorAngles,
  WEIGHTS,
  wrapAround,
  type Aim,
  type HeldFace,
  type Load,
  type LoadUnit,
} from "../src/index.ts";
import { SUGGESTS } from "./shape-words.ts";

const near = (a: number, b: number, tol = 1e-12, what = "") => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${what}: ${a} is not ${b}`);
const nearV = (a: readonly number[], b: readonly number[], tol = 1e-12, what = "") => a.forEach((x, i) => near(x, b[i], tol, `${what}[${i}]`));
const face = (id: string, label: string): HeldFace => ({ ref: { kind: "face", id: id as StableId } as FaceReference, label });
const found = (pairs: [string, number][]) => new Map<string, FaceFound>(pairs.map(([id, f]) => [id, { status: "found", face: f }]));

/**
 * A wedge's corner by hand: face 0 lies in the plane z = 0 (triangle (0,0,0), (−4,3,0), (3,4,0): (−4,3,0) × (3,4,0) =
 * (0, 0, −16 − 9), so its outward normal is (0,0,−1)); face 1 stands upright through the line from (0,0,0) to
 * (3,4,0) (triangle (0,0,0), (3,4,0), (0,0,5): (3,4,0) × (0,0,5) = (20, −15, 0), normal (0.8, −0.6, 0)). Edge 7 is
 * that line, the one segment from (0,0,0) to (3,4,0); edge 8 runs up face 1's other side, (0,0,0) to (0,0,5), with no
 * second face beside it here.
 */
function wedge(lift = 0): DisplayMesh {
  return {
    positions: [0, 0, 0, -4, 3, 0, 3, 4, 0, 0, 0, 0, 3, 4, lift, 0, 0, 5],
    normals: [],
    indices: [0, 1, 2, 3, 4, 5],
    triangle_faces: [0, 1],
    edge_lines: [0, 0, 0, 3, 4, 0, 0, 0, 0, 0, 0, 5],
    edge_line_edges: [7, 8],
  };
}
const BOTTOM = face("f:bottom", "Bottom face");
const SIDE = face("f:side", "Side face");
const onWedge = { mesh: wedge(), found: found([["f:bottom", 0], ["f:side", 1]]) };

test("by hand: 100 N along the edge from (0,0,0) to (3,4,0) is (60, 80, 0) N one way and (−60, −80, 0) the other", () => {
  // The edge's direction is n0 × n1 = (0,0,−1) × (0.8,−0.6,0) = (0·0 − (−1)(−0.6), (−1)(0.8) − 0·0, 0) = (−0.6, −0.8, 0),
  // a unit vector along the line (3,4,0)/5 = (0.6, 0.8, 0), pointing back from (3,4,0) to (0,0,0). Reversed: (0.6, 0.8, 0).
  const along: Aim = { kind: "edge", faces: [BOTTOM, SIDE], reversed: false };
  nearV(directionOf(along, onWedge, "Load 1") as number[], [-0.6, -0.8, 0]);
  nearV(directionOf({ ...along, reversed: true }, onWedge, "Load 1") as number[], [0.6, 0.8, 0]);
  const load: Load = { id: "load-1", faces: [BOTTOM], amount: 100, unit: "N", direction: { ...along, reversed: true } };
  const sent = kernelLoads(load, [0], onWedge.mesh, "Load 1", onWedge.found) as { faces: number[]; force: number[] }[];
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0].faces, [0]);
  nearV(sent[0].force, [60, 80, 0], 1e-12, "100 N × (0.6, 0.8, 0)");
  // The faces kept the other way round turn the cross product round: the same edge, the other way.
  nearV(directionOf({ kind: "edge", faces: [SIDE, BOTTOM], reversed: false }, onWedge, "Load 1") as number[], [0.6, 0.8, 0]);
});

test("by hand: square into the upright face is (−0.8, 0.6, 0), out of it (0.8, −0.6, 0); a face need not be one the load is on", () => {
  const into: Aim = { kind: "face", face: SIDE, reversed: false };
  nearV(directionOf(into, onWedge, "Load 1") as number[], [-0.8, 0.6, 0]);
  nearV(directionOf({ ...into, reversed: true }, onWedge, "Load 1") as number[], [0.8, -0.6, 0]);
  // 5 kg hanging (49.03325 N) on the bottom face, aimed square into the side: 49.03325 × (−0.8, 0.6, 0).
  const sent = kernelLoads({ id: "load-1", faces: [BOTTOM], amount: 5, unit: "kg", direction: into }, [0], onWedge.mesh, "Load 1", onWedge.found) as { force: number[] }[];
  nearV(sent[0].force, [-39.2266, 29.41995, 0]);
});

test("the edge tapped: its two faces found by hand; a corner 0.9× ON_EDGE off the line still counts, 1.1× doesn't", () => {
  assert.deepEqual(edgeFacesAt(wedge(), 7), [0, 1]);
  assert.deepEqual(edgeFacesAt(wedge(), 8), { refused: "That edge doesn't join two faces of the part: tap another edge." });
  assert.deepEqual(edgeFacesAt(wedge(), 9), { refused: "That edge isn't on the part shown: tap an edge of the part." });
  // Face 1's corner (3,4,0) lifted off the edge's line by `lift` mm: the tolerance is ON_EDGE of the part's size.
  const tol = ON_EDGE * meshSize(wedge());
  // The lift moves the box's diagonal by far less than a part in a million of the tolerance: the same size within it.
  assert.deepEqual(edgeFacesAt(wedge(0.9 * tol), 7), [0, 1]);
  assert.deepEqual(edgeFacesAt(wedge(1.1 * tol), 7), { refused: "That edge doesn't join two faces of the part: tap another edge." });
  // The part's size by hand: x from −4 to 3, y from 0 to 4, z from 0 to 5: √(49 + 16 + 25) = √90.
  near(meshSize(wedge()), Math.sqrt(90));
  // Three faces at one edge (two bodies side by side, touching along it): no one direction.
  const three = wedge();
  three.positions.push(0, 0, 0, 3, 4, 0, 0, 0, -5);
  three.indices.push(6, 7, 8);
  three.triangle_faces.push(2);
  assert.deepEqual(edgeFacesAt(three, 7), { refused: "That edge is where 3 faces meet, so it has no one direction of its own: tap another edge." });
});

test("an edge's faces level with each other: refused at a sine of 0.9× MEET_AT_ANGLE, followed at 1.1×; a lost or curved face said in words", () => {
  // Face 0 in z = 0 (normal (0,0,1) wound this way); face 1 turned about x by θ: (1,0,0) × (0, cos θ, sin θ) = (0, −sin θ, cos θ).
  // The sine of the angle between them is |n0 × n1| = sin θ.
  const turned = (s: number): DisplayMesh => ({
    positions: [0, 0, 0, 1, 0, 0, 0, -1, 0, 0, 0, 0, 1, 0, 0, 0, Math.sqrt(1 - s * s), s],
    normals: [],
    indices: [0, 1, 2, 3, 4, 5].map((i) => i),
    triangle_faces: [0, 1],
    edge_lines: [],
    edge_line_edges: [],
  });
  // Face 0 here: (1,0,0) × (0,−1,0) = (0,0,−1). Its normal is (0,0,−1) and face 1's (0,−s,√(1−s²)): sine = s.
  const aim: Aim = { kind: "edge", faces: [BOTTOM, SIDE], reversed: false };
  const at = (s: number) => directionOf(aim, { mesh: turned(s), found: found([["f:bottom", 0], ["f:side", 1]]) }, "Load 2");
  assert.deepEqual(at(0.9 * MEET_AT_ANGLE), { refused: "Load 2's direction follows the edge between Bottom face and Side face, but those faces are level with each other now, so they meet along no edge: choose its direction again." });
  const ok = at(1.1 * MEET_AT_ANGLE) as number[];
  // The line where they meet is the x axis: (0,0,−1) × (0,−s,c) = (0·c − (−1)(−s), (−1)·0 − 0·c, 0) = (−s, 0, 0), made a unit: (−1, 0, 0).
  nearV(ok, [-1, 0, 0], 1e-9);
  assert.deepEqual(directionOf(aim, { mesh: wedge(), found: found([["f:bottom", 0]]) }, "Load 1"), { refused: "Load 1's direction follows Side face, which isn't on the part now: choose its direction again." });
  // A face bent through 90° (two triangles that aren't level): not flat, no one direction.
  const bent: DisplayMesh = { ...wedge(), triangle_faces: [0, 0] };
  assert.deepEqual(directionOf({ kind: "face", face: BOTTOM, reversed: false }, { mesh: bent, found: found([["f:bottom", 0]]) }, "Load 1"), { refused: "Load 1's direction follows Bottom face, which isn't flat, so it has no one direction: choose its direction again." });
});

test("by hand: an angle's vector, exact at quarter turns; angles from a vector; 370° kept as 10°", () => {
  assert.deepEqual(angleVector(0, -90), [0, 0, -1]); // straight down, exactly: cos 90° is 0, not 6e-17
  assert.deepEqual(angleVector(90, 0), [0, 1, 0]);
  assert.deepEqual(angleVector(180, 0), [-1, 0, 0]);
  assert.deepEqual(angleVector(-90, 0), [0, -1, 0]);
  // 30° from +X in the level plane: (cos 30°, sin 30°, 0) = (√3/2, 1/2, 0).
  nearV(angleVector(30, 0), [Math.sqrt(3) / 2, 0.5, 0]);
  // 45° from +X and 45° up: (cos 45° cos 45°, cos 45° sin 45°, sin 45°) = (1/2, 1/2, √2/2).
  nearV(angleVector(45, 45), [0.5, 0.5, Math.SQRT1_2]);
  // Self-consistency (not counted as hand-worked): angles → vector → angles.
  for (const [a, u] of [[30, 20], [-135, -60], [180, 10], [0, 90]]) {
    const back = vectorAngles(angleVector(a, u))!;
    near(back.up, u, 1e-12, "up");
    if (Math.abs(u) !== 90) near(back.around, a, 1e-12, "around");
  }
  assert.equal(vectorAngles([0, 0, 0]), null);
  assert.deepEqual(vectorAngles([-1, -0, 0]), { around: 180, up: 0 }); // −180° is kept as 180°
  assert.equal(wrapAround(370), 10);
  assert.equal(wrapAround(-180), 180);
  assert.equal(wrapAround(540), 180);
  assert.equal(wrapAround(-190), 170);
  assert.equal(wrapAround(180), 180);
});

test("an angle's limits: around ±180°, up ±90°, at 0.9× and 1.1×; not a number refused", () => {
  const a = (around: number, up: number): Aim => ({ kind: "angle", around, up });
  assert.equal(aimRefusal(a(0.9 * 180, 0)), null);
  assert.equal(aimRefusal(a(180, 90)), null);
  assert.equal(aimRefusal(a(-180, -90)), null);
  assert.equal(aimRefusal(a(1.1 * 180, 0)), "The angle from +X goes from −180° to 180°.");
  assert.equal(aimRefusal(a(-1.1 * 180, 0)), "The angle from +X goes from −180° to 180°.");
  assert.equal(aimRefusal(a(0, 0.9 * 90)), null);
  assert.equal(aimRefusal(a(0, 1.1 * 90)), "The angle up goes from −90° (straight down) to 90° (straight up).");
  assert.equal(aimRefusal(a(0, -1.1 * 90)), "The angle up goes from −90° (straight down) to 90° (straight up).");
  assert.equal(aimRefusal(a(NaN, 0)), "Type the angles as numbers.");
  assert.equal(aimRefusal(a(0, Infinity)), "Type the angles as numbers.");
});

test("the units by definition: lbf = 4.4482216152605 N, psi = 6.894757293168361 kPa, bar 100 kPa, kN 1,000 N", () => {
  // A pound is 0.45359237 kg exactly; its weight under standard gravity 0.45359237 × 9.80665 = 4.4482216152605 N exactly.
  near(N_PER_LBF, 4.4482216152605, 1e-15);
  assert.equal(KG_PER_LB, 0.45359237);
  // A psi is a pound-force on a square inch: 4.4482216152605 N / (25.4 mm)² = 4.4482216152605 / 645.16 N/mm²
  // = 0.006894757293168361 MPa = 6.894757293168361 kPa.
  near(KPA_PER.psi, 6.894757293168361, 1e-15);
  assert.equal(KPA_PER.bar, 100);
  assert.equal(KPA_PER.MPa, 1000);
  assert.equal(newtons({ amount: 2, unit: "kN" }), 2000);
  near(newtons({ amount: 10, unit: "lbf" })!, 44.482216152605, 1e-15);
  // 10 lb hanging is the same 10 lbf: a pound's weight is a pound-force by definition.
  near(newtons({ amount: 10, unit: "lb" })!, 44.482216152605, 1e-15);
  near(newtons({ amount: 5, unit: "kg" })!, 49.03325);
  assert.equal(newtons({ amount: 3, unit: "bar" }), null);
  assert.equal(kilopascals({ amount: 3, unit: "bar" }), 300);
  assert.equal(kilopascals({ amount: 0.5, unit: "MPa" }), 500);
  near(kilopascals({ amount: 10, unit: "psi" })!, 68.94757293168361, 1e-15);
  assert.equal(kilopascals({ amount: 3, unit: "N" }), null);
  assert.deepEqual(UNITS, ["N", "kN", "lbf", "kg", "lb", "kPa", "MPa", "bar", "psi"]);
});

test("each unit's cap is its kind's: at 0.9× and 1.1× of 1,000,000 N, kg or kPa, said in that kind's words", () => {
  const caps: [LoadUnit, number, RegExp][] = [
    ["N", MAX_AMOUNT, /1,000,000 N \(about 224,809 lbf\)/],
    ["kN", MAX_AMOUNT / 1000, /1,000,000 N/],
    ["lbf", MAX_AMOUNT / N_PER_LBF, /1,000,000 N/],
    ["kg", MAX_AMOUNT, /1,000,000 kg \(about 2,204,623 lb\)/],
    ["lb", MAX_AMOUNT / KG_PER_LB, /1,000,000 kg/],
    ["kPa", MAX_AMOUNT, /1,000,000 kPa \(1,000 MPa, about 145,038 psi\)/],
    ["MPa", MAX_AMOUNT / 1000, /1,000,000 kPa/],
    ["bar", MAX_AMOUNT / 100, /1,000,000 kPa/],
    ["psi", MAX_AMOUNT / KPA_PER.psi, /1,000,000 kPa/],
  ];
  for (const [unit, cap, words] of caps) {
    assert.equal(amountRefusal(0.9 * cap, unit), null, `${unit} at 0.9×`);
    assert.match(amountRefusal(1.1 * cap, unit) ?? "", words, `${unit} at 1.1×`);
    assert.match(amountRefusal(0, unit)!, /more than 0/);
  }
  // The words of each cap by hand: 1,000,000 / 4.4482216152605 = 224,808.9 lbf; / 0.45359237 = 2,204,622.6 lb;
  // 1,000,000 kPa / 6.894757 = 145,037.7 psi.
  near(MAX_AMOUNT / N_PER_LBF, 224808.94, 1e-7);
  near(MAX_AMOUNT / KG_PER_LB, 2204622.62, 1e-8);
  near(MAX_AMOUNT / KPA_PER.psi, 145037.74, 1e-7);
});

test("words: each unit's amount, each aim, a load", () => {
  assert.equal(amountWords({ amount: 12, unit: "N" }), "12 N");
  assert.equal(amountWords({ amount: 2, unit: "kN" }), "2 kN (2,000 N)");
  assert.equal(amountWords({ amount: 10, unit: "lbf" }), "10 lbf (44.5 N)");
  assert.equal(amountWords({ amount: 5, unit: "kg" }), "5 kg hanging (49.0 N)");
  assert.equal(amountWords({ amount: 100, unit: "lb" }), "100 lb hanging (445 N)");
  assert.equal(amountWords({ amount: 50, unit: "kPa" }), "50 kPa");
  assert.equal(amountWords({ amount: 1.5, unit: "bar" }), "1.5 bar (150 kPa)");
  assert.equal(amountWords({ amount: 10, unit: "psi" }), "10 psi (68.9 kPa)");
  assert.equal(amountWords({ amount: 2, unit: "MPa" }), "2 MPa (2,000 kPa)");
  assert.equal(aimWords({ kind: "edge", faces: [BOTTOM, SIDE], reversed: false }), "along the edge between Bottom face and Side face");
  assert.equal(aimWords({ kind: "edge", faces: [BOTTOM, SIDE], reversed: true }), "along the edge between Bottom face and Side face, the other way");
  assert.equal(aimWords({ kind: "face", face: SIDE, reversed: false }), "square into Side face");
  assert.equal(aimWords({ kind: "face", face: SIDE, reversed: true }), "square out of Side face");
  assert.equal(angleWords(30, 45), "30° from +X towards +Y, 45° up");
  assert.equal(angleWords(-30, -12.5), "30° from +X towards −Y, 12.5° down");
  assert.equal(angleWords(90, 0), "level, towards +Y");
  assert.equal(angleWords(180, 10), "towards −X, 10° up");
  assert.equal(angleWords(77, 90), "straight up");
  assert.equal(angleWords(0, -90), "straight down");
  const l: Load = { id: "load-1", faces: [BOTTOM], amount: 10, unit: "lbf", direction: { kind: "angle", around: 30, up: 45 } };
  assert.equal(loadWords(l), "10 lbf (44.5 N) 30° from +X towards +Y, 45° up on 1 face");
  assert.equal(loadWords({ ...l, unit: "psi", amount: 10, direction: "into" }), "10 psi (68.9 kPa) pressure, square into 1 face");
});

test("no word of H5c names a change of shape (Ben's patent rule)", () => {
  const words = [
    ...AIM_CHOICES.map((c) => c.words),
    aimPickHint("edge", 0),
    aimPickHint("face", 1),
    aimWords({ kind: "edge", faces: [BOTTOM, SIDE], reversed: true }),
    aimWords({ kind: "face", face: SIDE, reversed: true }),
    angleWords(-30, -12.5),
    ...howBigSources(),
    ...[0.001, 0.05, 1, 49, 750, 9806.65, 1e6].map(forceSize),
    ...[0.1, 1, 9.8, 101.325, 1e6].map(pressureSize),
    aimLostWords("Load 1", SIDE, { status: "gone", why: "the edit took it away" })!,
    ...UNITS.map((u) => amountRefusal(1e9, u)!),
  ];
  for (const w of words) assert.doesNotMatch(w, SUGGESTS, w);
});

test("by hand: how big is that? the nearest everyday weight or pressure from below", () => {
  // 5 kg hanging weighs 5 × 9.80665 = 49.03 N: exactly the 5 kg bag of flour.
  assert.equal(howBigWords({ amount: 5, unit: "kg" }), "About the weight of a 5 kg bag of flour.");
  // 750 N against the adult: 73 × 9.80665 = 715.9 N, 750 / 715.9 = 1.05: about the same.
  assert.equal(forceSize(750), "About the weight of an adult standing (73 kg).");
  // 2 kN = 2,000 N: the largest weight it reaches 0.8× of is the adult's: 2,000 / 715.9 = 2.79, to two figures 2.8.
  assert.equal(howBigWords({ amount: 2, unit: "kN" }), "About 2.8 times the weight of an adult standing (73 kg).");
  // 1,000,000 N against a 1 tonne car: 1,000,000 / 9,806.65 = 102, to two figures 100.
  assert.equal(forceSize(1e6), "About 100 times the weight of a small car (1 tonne).");
  // Below 0.8 of the lightest (5 g of paper weighs 0.049 N): less than it.
  assert.equal(forceSize(0.03), "Less than the weight of a sheet of printer paper.");
  // Either side of ABOUT_LOW of the flour's weight: 0.81 × 49.03 N is still the flour; 0.78 × 49.03 N = 38.2 N is
  // 0.78 × 5 = 3.9 × the 1 litre bottle (9.81 N).
  assert.equal(forceSize((ABOUT_LOW + 0.01) * 5 * G), "About the weight of a 5 kg bag of flour.");
  assert.equal(forceSize((ABOUT_LOW - 0.02) * 5 * G), "About 3.9 times the weight of a 1 litre bottle of water.");
  // 1 atmosphere is 101.325 kPa exactly; 20 kPa is 20 / 9.80665 = 2.04 × the pressure 1 m under water.
  assert.equal(pressureSize(101.325), "About the pressure of the air at sea level.");
  assert.equal(howBigWords({ amount: 20, unit: "kPa" }), "About 2 times the pressure 1 m under water.");
  // 10 bar = 1,000 kPa = 9.87 atmospheres, to two figures 9.9.
  assert.equal(howBigWords({ amount: 10, unit: "bar" }), "About 9.9 times the pressure of the air at sea level.");
  assert.equal(pressureSize(0.5), "Less than the pressure at the bottom of a 10 cm deep glass of water.");
  // Every weight reaches the next within about 20×, so no force between them is said as a multiple past 25.
  for (let k = 1; k < WEIGHTS.length; k++) assert.ok(WEIGHTS[k].kg / WEIGHTS[k - 1].kg <= 20, WEIGHTS[k].name);
});

test("the reader: version 6 keeps every unit and aim; version 5 reads unchanged but never held them; each aim rule broken is refused", () => {
  let data = addStudy(emptyTestLab(), { ref: { kind: "body", id: "body:feature-1" as StableId }, label: "Body 1" }).data;
  const aims: (Load["direction"])[] = [{ kind: "edge", faces: [BOTTOM, SIDE], reversed: true }, { kind: "face", face: SIDE, reversed: false }, { kind: "angle", around: -30, up: 12.5 }, "down"];
  const units: LoadUnit[] = ["kN", "lbf", "lb", "N"];
  for (const [k, d] of aims.entries()) {
    const added = addLoad(data, "study-1");
    data = togglePushed(added.data, "study-1", added.load.id, face(`f:${k}`, `Face ${k}`));
    const r = setLoad(data, "study-1", added.load.id, { amount: 3, unit: units[k], direction: d });
    assert.ok(!("refused" in r), JSON.stringify(r));
    data = (r as { data: typeof data }).data;
  }
  const p = addLoad(data, "study-1");
  data = (setLoad(p.data, "study-1", p.load.id, { amount: 2, unit: "psi" }) as { data: typeof data }).data;
  assert.equal(data.studies[0].kind === "static" && data.studies[0].loads[4].direction, "into"); // choosing a pressure makes it square into
  const saved = JSON.parse(JSON.stringify(data));
  assert.deepEqual(readTestLab(saved), data);
  // Version 5: the same study without the new units and aims reads unchanged, as version 6.
  const v5 = JSON.parse(JSON.stringify(saved));
  v5.version = 5;
  v5.studies[0].loads = v5.studies[0].loads.filter((l: Load) => l.unit === "N" && typeof l.direction === "string");
  assert.equal(readTestLab(v5).version, 8);
  const breaks: [string, (d: any) => void, RegExp][] = [
    ["lbf in version 5", (d) => Object.assign(d, { version: 5 }) && (d.studies[0].loads = [d.studies[0].loads[1]]) && (d.studies[0].loads[0].direction = "down"), /is in lbf, not N, kg, kPa/],
    ["an aim in version 5", (d) => Object.assign(d, { version: 5 }) && (d.studies[0].loads = [d.studies[0].loads[3]]) && (d.studies[0].loads[0].direction = { kind: "angle", around: 0, up: 0 }), /pushes by an aim, which TestLab's data before version 6 never held/],
    ["an edge of one face", (d) => (d.studies[0].loads[0].direction.faces = [d.studies[0].loads[0].direction.faces[0]]), /aimed along an edge that is not two faces/],
    ["an edge between a face and itself", (d) => (d.studies[0].loads[0].direction.faces[1] = d.studies[0].loads[0].direction.faces[0]), /between Bottom face and itself/],
    ["an edge with no way along", (d) => delete d.studies[0].loads[0].direction.reversed, /doesn't say which way along it/],
    ["an edge's face with no name", (d) => delete d.studies[0].loads[0].direction.faces[1].label, /face 2 is not a face reference with a name/],
    ["a face aim with no face", (d) => (d.studies[0].loads[1].direction.face = { ref: { kind: "body", id: "b" }, label: "x" }), /face 1 is not a face reference with a name/],
    ["a face aim with no into or out", (d) => (d.studies[0].loads[1].direction.reversed = "out"), /doesn't say into or out of it/],
    ["an angle as text", (d) => (d.studies[0].loads[2].direction.up = "12.5"), /angles are not numbers/],
    ["an angle up past straight up", (d) => (d.studies[0].loads[2].direction.up = 99), /from −90° \(straight down\) to 90° \(straight up\)/],
    ["an angle past 180°", (d) => (d.studies[0].loads[2].direction.around = 270), /from −180° to 180°/],
    ["an aim by a vector", (d) => (d.studies[0].loads[2].direction = { kind: "vector", x: 0, y: 0, z: 0 }), /aimed by vector, not a way TestLab knows/],
    ["a pressure aimed square into a face", (d) => Object.assign(d.studies[0].loads[1], { unit: "bar" }), /a pressure, which only pushes square into its faces/],
    ["lbf past its cap", (d) => (d.studies[0].loads[1].amount = 300000), /at most 1,000,000 N/],
  ];
  for (const [what, bend, why] of breaks) {
    const d = JSON.parse(JSON.stringify(saved));
    bend(d);
    assert.throws(() => readTestLab(d), why, what);
  }
});

test("setLoad: an angle typed is wrapped (370° is 10°); one out of range or not a number refused; a pressure can't be aimed", () => {
  let data = addStudy(emptyTestLab(), null).data;
  const added = addLoad(data, "study-1");
  data = added.data;
  const set = (d: Load["direction"]) => setLoad(data, "study-1", added.load.id, { direction: d });
  const got = set({ kind: "angle", around: 370, up: 5 }) as { data: typeof data };
  assert.deepEqual(got.data.studies[0].kind === "static" && got.data.studies[0].loads[0].direction, { kind: "angle", around: 10, up: 5 });
  assert.deepEqual(set({ kind: "angle", around: 0, up: 95 }), { refused: "The angle up goes from −90° (straight down) to 90° (straight up)." });
  assert.deepEqual(set({ kind: "angle", around: NaN, up: 0 }), { refused: "Type the angles as numbers." });
  const psi = (setLoad(data, "study-1", added.load.id, { unit: "psi" }) as { data: typeof data }).data;
  assert.deepEqual(setLoad(psi, "study-1", added.load.id, { direction: { kind: "face", face: SIDE, reversed: false } }), { refused: "A pressure always pushes square into its faces: choose a force or a mass hanging to push another way." });
});

test("the faces a study follows: its holds' and loads' first, then each aim's; a lost aim face said in words on its load", () => {
  let data = addStudy(emptyTestLab(), null).data;
  const added = addLoad(data, "study-1");
  data = togglePushed(added.data, "study-1", added.load.id, BOTTOM);
  data = (setLoad(data, "study-1", added.load.id, { direction: { kind: "edge", faces: [BOTTOM, SIDE], reversed: false } }) as { data: typeof data }).data;
  const s = data.studies[0];
  assert.deepEqual(studyFaces(s).map((f) => f.label), ["Bottom face", "Side face"]);
  assert.deepEqual(aimFaces({ kind: "angle", around: 0, up: 0 }), []);
  assert.deepEqual(aimFaces("down"), []);
  const lost = new Map<string, FaceFound>([["f:bottom", { status: "found", face: 0 }], ["f:side", { status: "gone", why: "the edit took it away" }]]);
  assert.deepEqual(studyLost(s, lost), ["Load 1's direction follows Side face, which can't be followed: the edit took it away. Choose its direction again."]);
  const shared = new Map<string, FaceFound>([["f:bottom", { status: "found", face: 0 }], ["f:side", { status: "shared", count: 2 }]]);
  assert.deepEqual(studyLost(s, shared), ["Load 1's direction follows Side face, which can't be followed: it now matches 2 faces after the last edit, so the direction was not moved to any of them. Choose its direction again."]);
});

test("by hand: each load's arrow ends at its face when it pushes onto it, starts there when it pulls away", () => {
  // An L-shaped face in z = 1: the squares [0,2]×[0,1] and [0,1]×[1,2], as four triangles wound up (outward normal (0,0,1)):
  // T1 (0,0) (2,0) (2,1), area 1, centroid (4/3, 1/3); T2 (0,0) (2,1) (0,1), area 1, (2/3, 2/3); T3 (0,1) (1,1) (1,2),
  // area 1/2, (2/3, 4/3); T4 (0,1) (1,2) (0,2), area 1/2, (1/3, 5/3). The area centroid: x = (4/3 + 2/3 + 1/3 + 1/6) / 3
  // = 5/6, y = (1/3 + 2/3 + 2/3 + 5/6) / 3 = 5/6. Nearest it: T2's centroid, 0.24 away (T3's 0.53, T1's 0.71).
  const top: DisplayMesh = {
    positions: [0, 0, 1, 2, 0, 1, 2, 1, 1, 0, 1, 1, 1, 1, 1, 1, 2, 1, 0, 2, 1],
    normals: [],
    indices: [0, 1, 2, 0, 2, 3, 3, 4, 5, 3, 5, 6],
    triangle_faces: [0, 0, 0, 0],
    edge_lines: [],
    edge_line_edges: [],
  };
  nearV(pointOnFace(top, 0)!, [2 / 3, 2 / 3, 1]);
  assert.equal(pointOnFace(top, 5), null);
  // The part's box: [0,2] × [0,2] × [1,1], diagonal 2√2; a 100 N arrow is 0.2 of that (arrowShare).
  const len = 0.2 * 2 * Math.SQRT2;
  const at: [number, number, number] = [2 / 3, 2 / 3, 1];
  const now = { mesh: top, found: new Map<string, FaceFound>() };
  // The face's area, an L: T0 + T1 = 2 × 1 = 2, T2 + T3 = 1 × 1 = 1, so 3 mm²; 100,000/3 kPa × 3 mm² × 0.001 = 100 N.
  const load = (direction: Load["direction"], unit: LoadUnit = "N"): Load => ({ id: "load-1", faces: [], amount: unit === "kPa" ? 100_000 / 3 : 100, unit, direction });
  const shaft = (places: ReturnType<typeof loadArrows>) => places[0] as { from: number[]; to: number[] };
  // Down onto the top face: from above, the tip at the face.
  const down = loadArrows(load("down"), [0], now, "Load 1");
  assert.equal(down.length, 3);
  nearV(shaft(down).from, [2 / 3, 2 / 3, 1 + len]);
  nearV(shaft(down).to, at);
  // Up, away from it: from the face, the tip above.
  const up = loadArrows(load("up"), [0], now, "Load 1");
  nearV(shaft(up).from, at);
  nearV(shaft(up).to, [2 / 3, 2 / 3, 1 + len]);
  // A pressure pushes square into it: as down here.
  nearV(shaft(loadArrows(load("into", "kPa"), [0], now, "Load 1")).from, [2 / 3, 2 / 3, 1 + len]);
  // The head: two lines from the tip back a quarter of the arrow (1 of 4) and out half of that (0.5) either side, along
  // a vector square to the arrow: (0,0,−1) × (1,0,0) = (0·0 − (−1)·0, (−1)·1 − 0·0, 0·0 − 0·1) = (0,−1,0). Back from the
  // tip (0,0,0) against (0,0,−1) by 1 is (0,0,1), so the heads end at (0,∓0.5,1).
  const [, h1, h2] = arrowLines([0, 0, 0], [0, 0, -1], [0, 0, 1], 4) as { from: number[]; to: number[] }[];
  nearV(h1.to, [0, -0.5, 1]);
  nearV(h2.to, [0, 0.5, 1]);
  // A lost face: no arrow.
  assert.deepEqual(loadArrows(load({ kind: "face", face: SIDE, reversed: false }), [0], now, "Load 1"), []);
});
