// TestLab's heat study (heat-study.ts, heat-run.ts, H4b): the presets and words, the edits and their rules, the
// reader's every rule broken, version 3 data read as version 4, each range's 0.9× and 1.1×, the kernel's refusals said
// before Run, and a seeded run of random taps against a simple model of who may share a face. Hand-worked numbers
// have their working beside them. The real kernel's verdict on the same studies: packages/testing
// `journeys/testlab-heat-study.journey.ts`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { NewerFormatError, materialLibrary, type BodyFaces, type DisplayMesh, type FaceFound, type StableId } from "@fission/core";
import { studyLost, studyOn } from "../src/faces.ts";
import { facesTouch, heatTestOf, TOUCH, touchingProblems } from "../src/heat-run.ts";
import {
  ABSOLUTE_ZERO,
  coolerWords,
  filmCoefficient,
  filmRefusal,
  FLUIDS,
  fluidWords,
  heaterWords,
  heatProblems,
  heatRefusal,
  heldWords,
  MAX_FILM,
  MAX_FLUX,
  MAX_POWER,
  MAX_TEMPERATURE,
  MIN_FILM,
  setCooler,
  setHeater,
  setHeldTemperature,
  temperatureRefusal,
  toggleHeatFace,
  type HeatStudy,
} from "../src/heat-study.ts";
import {
  addHeatGroup,
  addHeatStudy,
  addStudy,
  chooseBody,
  editHeatStudy,
  emptyTestLab,
  heatStudyOf,
  joinBodies,
  readTestLab,
  removeHeatStudyGroup,
  setMaterial,
  studyFaces,
  studyOf,
  type HeldFace,
  type TestLabData,
} from "../src/study.ts";

const body = (n: number) => ({ ref: { kind: "body" as const, id: `body:feature-${n}` as StableId }, label: `Body ${n}` });
const face = (name: string, label = name): HeldFace => ({ ref: { kind: "face", id: `face:feature-1/${name}` as StableId }, label });

/** The six faces of the 10 mm box below, by name, in its face order. */
const BOX = ["bottom", "top", "left", "right", "front", "back"];
const LABELS = ["Bottom face", "Top face", "Left face", "Right face", "Front face", "Back face"];

/**
 * A 10 mm box's display mesh as the kernel gives one: each face its own four corner points (repeated where faces
 * meet, as the kernel repeats them so each face has its own normals) and two triangles. Face 0 z = 0, 1 z = 10,
 * 2 x = 0, 3 x = 10, 4 y = 0, 5 y = 10.
 */
function boxMesh(): DisplayMesh {
  const quads = [
    [[0, 0, 0], [10, 0, 0], [10, 10, 0], [0, 10, 0]],
    [[0, 0, 10], [10, 0, 10], [10, 10, 10], [0, 10, 10]],
    [[0, 0, 0], [0, 10, 0], [0, 10, 10], [0, 0, 10]],
    [[10, 0, 0], [10, 10, 0], [10, 10, 10], [10, 0, 10]],
    [[0, 0, 0], [10, 0, 0], [10, 0, 10], [0, 0, 10]],
    [[0, 10, 0], [10, 10, 0], [10, 10, 10], [0, 10, 10]],
  ];
  const positions: number[] = [];
  const indices: number[] = [];
  const triangle_faces: number[] = [];
  quads.forEach((q, f) => {
    const at = positions.length / 3;
    for (const p of q) positions.push(...p);
    indices.push(at, at + 1, at + 2, at, at + 2, at + 3);
    triangle_faces.push(f, f);
  });
  return { positions, normals: positions.map(() => 0), indices, triangle_faces, edge_lines: [], edge_line_edges: [] };
}

/** The box's faces as Design gives them for the study's faces (each found at its own index, `gone` lost). */
function boxFaces(s: HeatStudy, gone: string[] = []): BodyFaces {
  const found: FaceFound[] = studyFaces(s).map((f) => {
    const name = f.ref.id.split("/")[1];
    return gone.includes(name) ? { status: "gone", why: "the edit took it away" } : { status: "found", face: BOX.indexOf(name) };
  });
  return { mesh: boxMesh(), faces: BOX.map((n) => face(n).ref), labels: LABELS, found, inputs: ["feature-1"] };
}

const ok = <T>(r: { study: T } | { refused: string }): T => {
  assert.ok("study" in r, "refused" in r ? r.refused : "");
  return r.study;
};
const okData = (r: { data: TestLabData } | { refused: string }): TestLabData => {
  assert.ok("data" in r, "refused" in r ? r.refused : "");
  return r.data;
};

/** Heat study 1 on Body 1 in PLA: the bottom held at 80 °C, 2 W into the left face, the top in still air at 20 °C. */
function plate(): TestLabData {
  let { data, study } = addHeatStudy(emptyTestLab(), body(1));
  data = setMaterial(data, study.id, "pla");
  const h = addHeatGroup(data, study.id, "held");
  const w = addHeatGroup(h.data, study.id, "heater");
  const c = addHeatGroup(w.data, study.id, "cooler");
  data = c.data;
  data = okData(editHeatStudy(data, study.id, (s) => toggleHeatFace(s, h.id, face("bottom", "Bottom face"))));
  data = okData(editHeatStudy(data, study.id, (s) => setHeldTemperature(s, h.id, 80)));
  data = okData(editHeatStudy(data, study.id, (s) => toggleHeatFace(s, w.id, face("left", "Left face"))));
  data = okData(editHeatStudy(data, study.id, (s) => setHeater(s, w.id, { amount: 2 })));
  data = okData(editHeatStudy(data, study.id, (s) => toggleHeatFace(s, c.id, face("top", "Top face"))));
  return data;
}

test("the fluid presets: still air 5, a fan 25, water 500 W/(m²·K), each the low end of its usual range, said in words; your own number kept as typed", () => {
  assert.deepEqual(FLUIDS, { "still-air": { coefficient: 5, low: 5, high: 10, name: "Still air" }, fan: { coefficient: 25, low: 25, high: 100, name: "A fan" }, water: { coefficient: 500, low: 500, high: 10000, name: "Water" } });
  assert.equal(fluidWords("still-air"), "Still air, 5 W/(m²·K) (still air is usually 5 to 10; the low end, so the part never comes out too cool)");
  assert.equal(fluidWords("fan"), "A fan, 25 W/(m²·K) (a fan is usually 25 to 100; the low end, so the part never comes out too cool)");
  assert.equal(fluidWords("water"), "Water, 500 W/(m²·K) (water is usually 500 to 10,000; the low end, so the part never comes out too cool)");
  // The safe side: each preset is the least of its range, since less heat taken away leaves the part hotter.
  for (const p of Object.values(FLUIDS)) assert.equal(p.coefficient, p.low, p.name);
  assert.equal(fluidWords("own", 250), "Your own number, 250 W/(m²·K) (from 0.1 to 1,000,000)");
  for (const p of Object.values(FLUIDS)) assert.ok(p.low <= p.coefficient && p.coefficient <= p.high && p.low >= MIN_FILM && p.high <= MAX_FILM, `${p.name} sits in its own range and the kernel's`);
  assert.equal(filmCoefficient({ id: "cooler-1", faces: [], temperature: 20, fluid: "water" }), 500);
  assert.equal(filmCoefficient({ id: "cooler-1", faces: [], temperature: 20, fluid: "own", coefficient: 3.5 }), 3.5);
});

test("hand-worked: the plate study turns into the kernel's heat test with every number as typed, the faces by index", () => {
  const s = heatStudyOf(plate(), "study-1");
  assert.equal(heldWords(s.held[0]), "Held at 80 °C on 1 face");
  assert.equal(heaterWords(s.heated[0]), "2 W on 1 face");
  assert.equal(coolerWords(s.cooled[0]), "Still air at 20 °C (5 W/(m²·K)) on 1 face");
  // PLA's conductivity from the library, 0.182 W/(m·K), sent as it is (the kernel's heat test takes W/(m·K)). The
  // bottom is the box's face 0, the left face 2, the top face 1. Still air's 5 W/(m²·K), the fluid at 20 °C.
  assert.deepEqual(heatTestOf(s, studyOn(s, boxFaces(s))), {
    conductivity: 0.182,
    held: [{ faces: [0], temperature: 80 }],
    heated: [{ faces: [2], power: 2 }],
    cooled: [{ faces: [1], coefficient: 5, ambient: 20 }],
  });
  // A flux and water instead: 5,000 W/m² stays 5,000 W/m²; water is 500 W/(m²·K).
  let d = okData(editHeatStudy(plate(), "study-1", (x) => setHeater(x, "heater-3", { amount: 5000, unit: "W/m²" })));
  d = okData(editHeatStudy(d, "study-1", (x) => setCooler(x, "cooler-4", { fluid: "water", temperature: 15 })));
  const t = heatStudyOf(d, "study-1");
  assert.deepEqual(heatTestOf(t, studyOn(t, boxFaces(t))), { conductivity: 0.182, held: [{ faces: [0], temperature: 80 }], heated: [{ faces: [2], flux: 5000 }], cooled: [{ faces: [1], coefficient: 500, ambient: 15 }] });
  assert.equal(materialLibrary().get("pla")!.thermal!.conductivity, 0.182);
});

test("a heat study takes ids from the shared counter and a name of its own; it sits beside the stress studies", () => {
  let data = addStudy(emptyTestLab(), body(1)).data; // study-1, fixture-2
  const heat = addHeatStudy(data, body(1));
  assert.equal(heat.study.id, "study-3");
  assert.equal(heat.study.name, "Heat study 2");
  assert.deepEqual(heat.study, { id: "study-3", name: "Heat study 2", kind: "heat", body: body(1), material: null, held: [], heated: [], cooled: [], mesh: "normal" });
  data = heat.data;
  const h = addHeatGroup(data, "study-3", "held");
  assert.equal(h.id, "held-4");
  data = removeHeatStudyGroup(h.data, "study-3", "held-4");
  assert.equal(addHeatGroup(data, "study-3", "cooler").id, "cooler-5", "held-4 is never given again");
  assert.throws(() => studyOf(data, "study-3"), /not a stress study/);
  assert.throws(() => heatStudyOf(data, "study-1"), /not a heat study/);
  assert.throws(() => setMaterial(data, "study-3", "wood"), /wood is not in this SpindleLabs's materials library/);
  assert.equal(setMaterial(data, "study-3", "steel-a36").studies[1].material, "steel-a36");
});

test("who may share a face: held faces alone; heated may also be cooled or heated twice; cooled once", () => {
  let s = heatStudyOf(plate(), "study-1");
  const extra = addHeatGroup(plate(), "study-1", "held");
  // Holding the heated left face takes it off the heat; holding the cooled top takes it off the cooling.
  s = toggleHeatFace(heatStudyOf(extra.data, "study-1"), extra.id, face("left", "Left face"));
  assert.deepEqual(s.heated[0].faces, []);
  s = toggleHeatFace(s, extra.id, face("top", "Top face"));
  assert.deepEqual(s.cooled[0].faces, []);
  // Holding the bottom in the second hold lets the first hold go of it.
  s = toggleHeatFace(s, extra.id, face("bottom", "Bottom face"));
  assert.deepEqual(s.held[0].faces, []);
  assert.deepEqual(s.held[1].faces.map((f) => f.label), ["Left face", "Top face", "Bottom face"]);
  // Heating a held face lets the hold go; cooling the heated face keeps the heat (a plate heated and losing heat).
  s = toggleHeatFace(s, "heater-3", face("bottom", "Bottom face"));
  assert.deepEqual(s.held[1].faces.map((f) => f.label), ["Left face", "Top face"]);
  s = toggleHeatFace(s, "cooler-4", face("bottom", "Bottom face"));
  assert.deepEqual(s.heated[0].faces.map((f) => f.label), ["Bottom face"]);
  assert.deepEqual(s.cooled[0].faces.map((f) => f.label), ["Bottom face"]);
  // A second tap lets it go.
  s = toggleHeatFace(s, "cooler-4", face("bottom", "Bottom face"));
  assert.deepEqual(s.cooled[0].faces, []);
  assert.throws(() => toggleHeatFace(s, "held-99", face("x")), /no group held-99/);
});

test("each range refused in words at 1.1× and taken at 0.9×, and at its edge", () => {
  // Temperatures: absolute zero −273.15 °C (0.9× is −245.835, warmer: taken; 1.1× is −300.465, colder: refused).
  assert.equal(temperatureRefusal(ABSOLUTE_ZERO), null);
  assert.equal(temperatureRefusal(0.9 * ABSOLUTE_ZERO), null);
  assert.equal(temperatureRefusal(1.1 * ABSOLUTE_ZERO), "Nothing is colder than absolute zero, −273.15 °C.");
  assert.equal(temperatureRefusal(MAX_TEMPERATURE), null);
  assert.equal(temperatureRefusal(0.9 * MAX_TEMPERATURE), null);
  assert.equal(temperatureRefusal(1.1 * MAX_TEMPERATURE), "A temperature can be at most 10,000 °C: nothing stays solid that hot.");
  assert.equal(temperatureRefusal(NaN), "Type the temperature as a number.");
  // Power and flux: above 0, at most a megawatt and 100 MW/m².
  assert.equal(heatRefusal(0.9 * MAX_POWER, "W"), null);
  assert.equal(heatRefusal(MAX_POWER, "W"), null);
  assert.equal(heatRefusal(1.1 * MAX_POWER, "W"), "Heat put in can be at most 1,000,000 W.");
  assert.equal(heatRefusal(1.1 * MAX_POWER, "W/m²"), null, "the flux's top is higher");
  assert.equal(heatRefusal(0.9 * MAX_FLUX, "W/m²"), null);
  assert.equal(heatRefusal(1.1 * MAX_FLUX, "W/m²"), "Heat put in can be at most 100,000,000 W/m².");
  assert.equal(heatRefusal(0, "W"), "Heat put in must be more than 0: to take heat away, cool the face with a fluid.");
  assert.equal(heatRefusal(-1, "W/m²"), "Heat put in must be more than 0: to take heat away, cool the face with a fluid.");
  assert.equal(heatRefusal(Infinity, "W"), "Type the heat as a number.");
  // Your own film coefficient: the kernel's 0.1 to 1,000,000 W/(m²·K).
  const film = "A film coefficient must be from 0.1 to 1,000,000 W/(m²·K).";
  assert.equal(filmRefusal(0.9 * MIN_FILM), film);
  assert.equal(filmRefusal(MIN_FILM), null);
  assert.equal(filmRefusal(1.1 * MIN_FILM), null);
  assert.equal(filmRefusal(0.9 * MAX_FILM), null);
  assert.equal(filmRefusal(MAX_FILM), null);
  assert.equal(filmRefusal(1.1 * MAX_FILM), film);
  // The edits say the same and change nothing.
  const s = heatStudyOf(plate(), "study-1");
  assert.deepEqual(setHeldTemperature(s, "held-2", 1.1 * MAX_TEMPERATURE), { refused: "A temperature can be at most 10,000 °C: nothing stays solid that hot." });
  assert.deepEqual(setHeater(s, "heater-3", { amount: 1.1 * MAX_POWER }), { refused: "Heat put in can be at most 1,000,000 W." });
  assert.deepEqual(setCooler(s, "cooler-4", { fluid: "own", coefficient: 0.9 * MIN_FILM }), { refused: film });
  assert.deepEqual(setCooler(s, "cooler-4", { temperature: 1.1 * ABSOLUTE_ZERO }), { refused: "Nothing is colder than absolute zero, −273.15 °C." });
});

test("your own number starts from the preset it had; a preset drops it and refuses a typed number", () => {
  const s = heatStudyOf(plate(), "study-1");
  const own = ok(setCooler(s, "cooler-4", { fluid: "own" }));
  assert.deepEqual(own.cooled[0], { id: "cooler-4", faces: [face("top", "Top face")], temperature: 20, fluid: "own", coefficient: 5 });
  const typed = ok(setCooler(own, "cooler-4", { coefficient: 250 }));
  assert.equal(filmCoefficient(typed.cooled[0]), 250);
  const fan = ok(setCooler(typed, "cooler-4", { fluid: "fan" }));
  assert.deepEqual(fan.cooled[0], { id: "cooler-4", faces: [face("top", "Top face")], temperature: 20, fluid: "fan" });
  assert.deepEqual(setCooler(fan, "cooler-4", { coefficient: 70 }), { refused: "A fan uses 25 W/(m²·K): choose your own number to type one." });
});

test("everything the kernel refuses is said before Run, first problem first", () => {
  const s = heatStudyOf(plate(), "study-1");
  assert.deepEqual(heatProblems(s, []), []);
  assert.deepEqual(heatProblems({ ...s, body: null }, []), ["Pick a body to test."]);
  assert.deepEqual(heatProblems({ ...s, material: null }, []), ["Choose what the part is made of."]);
  // Nothing sets a temperature: the kernel's NotHeld.
  assert.deepEqual(heatProblems({ ...s, held: [], cooled: [] }, []), ["Hold at least one face at a temperature, or cool one with a fluid: with neither, no temperature settles."]);
  // A cooled face alone sets one (the kernel's H2), and so does a held one alone.
  assert.deepEqual(heatProblems({ ...s, held: [] }, []), []);
  assert.deepEqual(heatProblems({ ...s, cooled: [] }, []), []);
  // A group on no face: the kernel's BadIndex.
  assert.deepEqual(heatProblems({ ...s, heated: [{ ...s.heated[0], faces: [] }] }, []), ["Heat 1 is on no face yet: pick its faces, or take it off."]);
  // A file's study can hold what the taps never make: each said as the kernel's HoldConflict and CooledTwice.
  const bottom = face("bottom", "Bottom face");
  assert.deepEqual(heatProblems({ ...s, held: [...s.held, { id: "held-9", faces: [bottom], temperature: 80 }] }, []), ["Bottom face is held twice, by Hold 1 and Hold 2: give each held face one temperature."]);
  assert.deepEqual(heatProblems({ ...s, heated: [{ ...s.heated[0], faces: [bottom] }] }, []), ["Bottom face is held by Hold 1 and heated by Heat 1: heat put into a held face goes straight into the hold. Heat another face."]);
  assert.deepEqual(heatProblems({ ...s, cooled: [{ ...s.cooled[0], faces: [bottom] }] }, []), ["Bottom face is held by Hold 1 and cooled by Cooling 1: a fluid on a held face changes nothing in the part. Cool another face."]);
  const top = face("top", "Top face");
  assert.deepEqual(heatProblems({ ...s, cooled: [...s.cooled, { id: "cooler-9", faces: [top], temperature: 5, fluid: "fan" }] }, []), ["Top face is cooled twice, by Cooling 1 and Cooling 2: give each face one fluid."]);
  // Numbers out of range, as a file could hold them.
  assert.deepEqual(heatProblems({ ...s, held: [{ ...s.held[0], temperature: -300 }] }, []), ["Hold 1: Nothing is colder than absolute zero, −273.15 °C."]);
  assert.deepEqual(heatProblems({ ...s, heated: [{ ...s.heated[0], amount: NaN }] }, []), ["Heat 1: Type the heat as a number."]);
  assert.deepEqual(heatProblems({ ...s, cooled: [{ ...s.cooled[0], fluid: "own", coefficient: 2e6 }] }, []), ["Cooling 1: A film coefficient must be from 0.1 to 1,000,000 W/(m²·K)."]);
  // Lost faces, after the material.
  assert.deepEqual(heatProblems({ ...s, material: null }, ["Heat 1 lost its face Left face."]), ["Choose what the part is made of.", "Heat 1 lost its face Left face."]);
  // heatTestOf refuses with the first.
  assert.deepEqual(heatTestOf({ ...s, held: [], cooled: [] }, studyOn(s, boxFaces(s))), { refused: "Hold at least one face at a temperature, or cool one with a fluid: with neither, no temperature settles." });
});

test("touching faces held at different temperatures are refused; apart, or at one temperature, they are not", () => {
  let data = plate();
  const second = addHeatGroup(data, "study-1", "held");
  data = okData(editHeatStudy(second.data, "study-1", (s) => toggleHeatFace(s, second.id, face("front", "Front face"))));
  // Bottom (80 °C) and front (20 °C) share the box's bottom front edge.
  let s = heatStudyOf(data, "study-1");
  const touching = "Bottom face (Hold 1) and Front face (Hold 2) touch but are held at different temperatures: the heat between them would be endless where they meet. Hold faces that don't touch, or give them one temperature.";
  assert.deepEqual(touchingProblems(s, studyOn(s, boxFaces(s))), [touching]);
  assert.deepEqual(heatTestOf(s, studyOn(s, boxFaces(s))), { refused: touching });
  // At one temperature they may touch.
  s = ok(setHeldTemperature(s, second.id, 80));
  assert.deepEqual(touchingProblems(s, studyOn(s, boxFaces(s))), []);
  // The top is apart from the bottom (10 mm across the box): at different temperatures that is the classic test.
  s = toggleHeatFace(toggleHeatFace(s, second.id, face("front", "Front face")), second.id, face("top", "Top face"));
  s = ok(setHeldTemperature(s, second.id, 0));
  assert.deepEqual(touchingProblems(s, studyOn(s, boxFaces(s))), []);
});

test("faces touch within TOUCH: a corner 0.9 × 10 nm away touches, 1.1 × 10 nm away does not", () => {
  // Two triangles, faces 0 and 1, the second's first corner moved off the first's corner (1, 0, 0) by d along z.
  const two = (d: number): DisplayMesh => ({ positions: [0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0, d, 2, 0, 0, 1, 1, 0], normals: [], indices: [0, 1, 2, 3, 4, 5], triangle_faces: [0, 1], edge_lines: [], edge_line_edges: [] });
  assert.equal(TOUCH, 1e-5);
  assert.equal(facesTouch(two(0), 0, 1), true);
  assert.equal(facesTouch(two(0.9 * TOUCH), 0, 1), true);
  assert.equal(facesTouch(two(1.1 * TOUCH), 0, 1), false);
  assert.equal(facesTouch(two(-0.9 * TOUCH), 0, 1), true, "either side of a bin's edge");
  // The box: neighbours touch, opposite faces don't.
  const m = boxMesh();
  assert.equal(facesTouch(m, 0, 4), true);
  assert.equal(facesTouch(m, 0, 1), false);
  assert.equal(facesTouch(m, 2, 3), false);
});

test("a heat study's lost faces are said on its groups by name; a new body empties the groups; a join drops the faces left out", () => {
  const data = plate();
  const s = heatStudyOf(data, "study-1");
  assert.deepEqual(studyLost(s, studyOn(s, boxFaces(s, ["left"])).found), ["Heat 1 lost its face Left face: the edit took it away. Pick a face again or take this one off."]);
  assert.deepEqual(heatTestOf(s, studyOn(s, boxFaces(s, ["left"]))), { refused: "Heat 1 lost its face Left face: the edit took it away. Pick a face again or take this one off." });
  const moved = heatStudyOf(chooseBody(data, "study-1", body(2)), "study-1");
  assert.deepEqual([moved.body, moved.held[0].faces, moved.heated[0].faces, moved.cooled[0].faces, moved.held[0].temperature], [body(2), [], [], [], 80]);
  const joined = heatStudyOf(joinBodies(data, "study-1", [body(1), body(2)], false, new Set([face("top").ref.id])), "study-1");
  assert.deepEqual(joined.joined, [body(2)]);
  assert.deepEqual(joined.cooled[0].faces, []);
  assert.deepEqual(joined.held[0].faces.map((f) => f.label), ["Bottom face"]);
});

test("the reader: version 4 heat studies read back as written; version 3 data reads unchanged as stress studies", () => {
  const data = plate();
  const own = okData(editHeatStudy(data, "study-1", (s) => setCooler(s, "cooler-4", { fluid: "own", coefficient: 42 })));
  for (const d of [data, own]) assert.deepEqual(readTestLab(JSON.parse(JSON.stringify(d))), d);
  // A version 3 file (from before heat): its stress study opens as it was, and is written back as version 4.
  const v3 = { version: 3, nextId: 3, studies: [{ id: "study-1", name: "Study 1", kind: "static", body: body(1), material: "pla", fixtures: [{ id: "fixture-2", faces: [face("bottom")] }], loads: [], mesh: "fine" }] };
  const read = readTestLab(JSON.parse(JSON.stringify(v3)));
  assert.deepEqual(read, { ...v3, version: 4 });
  assert.equal(read.studies[0].kind, "static");
  // A heat study in version 3 data is not one that version ever wrote.
  const bad = JSON.parse(JSON.stringify(data));
  bad.version = 3;
  assert.throws(() => readTestLab(bad), /study 1 is a heat study, which TestLab's data version 3 never held/);
  assert.throws(() => readTestLab({ ...JSON.parse(JSON.stringify(data)), version: 5 }), (e: unknown) => e instanceof NewerFormatError && /version 5, from a newer SpindleLabs/.test(e.message));
});

test("the reader refuses each broken heat rule in words", () => {
  const good = () => JSON.parse(JSON.stringify(plate()));
  const s = (d: any) => d.studies[0];
  const breaks: [string, (d: any) => void, RegExp][] = [
    ["no held list", (d) => delete s(d).held, /held, heated or cooled groups are not a list/],
    ["cooled as a word", (d) => (s(d).cooled = "air"), /held, heated or cooled groups are not a list/],
    ["a held group as a number", (d) => (s(d).held[0] = 3), /held group 1 is not an object/],
    ["an id at the counter", (d) => (s(d).heated[0].id = "heater-9"), /heater-9 is not below the counter/],
    ["a heat's id on a hold", (d) => (s(d).held[0].id = "heater-3"), /held group 1's id heater-3 is not a hold's/],
    ["one id twice", (d) => (s(d).cooled[0].id = "heater-3"), /heater-3 is used twice/],
    ["a load's id on a cooling", (d) => (s(d).cooled[0].id = "load-1"), /load-1 is not a cooling's/],
    ["a held face with no name", (d) => delete s(d).held[0].faces[0].label, /held group 1: face 1 is not a face reference with a name/],
    ["held below absolute zero", (d) => (s(d).held[0].temperature = -274), /held group 1: Nothing is colder than absolute zero/],
    ["held hotter than the top", (d) => (s(d).held[0].temperature = 11000), /at most 10,000 °C/],
    ["a temperature as text", (d) => (s(d).held[0].temperature = "80"), /its temperature is not a number/],
    ["a heater in calories", (d) => (s(d).heated[0].unit = "cal"), /heated group 1 is in cal, not W or W\/m²/],
    ["a heater of 0", (d) => (s(d).heated[0].amount = 0), /more than 0/],
    ["a heater as text", (d) => (s(d).heated[0].amount = "2"), /its heat is not a number/],
    ["a heater past a megawatt", (d) => (s(d).heated[0].amount = 2e6), /at most 1,000,000 W/],
    ["cooled by oil", (d) => (s(d).cooled[0].fluid = "oil"), /cooled by oil, not a fluid TestLab knows/],
    ["a preset with a number", (d) => (s(d).cooled[0].coefficient = 12), /keeps a film coefficient with the preset still-air/],
    ["own with no number", (d) => (s(d).cooled[0].fluid = "own"), /film coefficient is not a number/],
    ["own past the kernel's range", (d) => Object.assign(s(d).cooled[0], { fluid: "own", coefficient: 0.05 }), /from 0.1 to 1,000,000/],
    ["a fluid below absolute zero", (d) => (s(d).cooled[0].temperature = -300), /cooled group 1: Nothing is colder/],
    ["made of wood", (d) => (s(d).material = "wood"), /wood is not in this SpindleLabs's materials library/],
    ["a material as a number", (d) => (s(d).material = 7), /material is not a material's name/],
    ["a mesh of huge", (d) => (s(d).mesh = "huge"), /mesh size huge/],
    ["a heat study joined to itself", (d) => (s(d).joined = [body(1)]), /joins Body 1 twice, or to itself/],
    ["a kind of its own", (d) => (s(d).kind = "modal"), /modal study, which this SpindleLabs can't read/],
  ];
  for (const [what, bend, why] of breaks) {
    const d = good();
    bend(d);
    assert.throws(() => readTestLab(d), why, what);
  }
});

/** mulberry32: a small seeded generator, the same numbers for the same seed everywhere. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test("seeded: 300 runs of 40 random taps keep the face rules, against a simple model of who holds each face", () => {
  for (let seed = 1; seed <= 300; seed++) {
    const r = rng(seed);
    let data = addHeatStudy(emptyTestLab(), body(1)).data;
    const groups: string[] = [];
    for (const kind of ["held", "held", "heater", "heater", "cooler", "cooler"] as const) {
      const g = addHeatGroup(data, "study-1", kind);
      data = g.data;
      groups.push(g.id);
    }
    // The model: each face's set of groups, changed by the rule written plainly.
    const model = new Map<string, Set<string>>(BOX.map((f) => [f, new Set()]));
    const kindOf = (g: string) => g.split("-")[0];
    for (let step = 0; step < 40; step++) {
      const g = groups[Math.floor(r() * groups.length)];
      const f = BOX[Math.floor(r() * BOX.length)];
      data = okData(editHeatStudy(data, "study-1", (s) => toggleHeatFace(s, g, face(f))));
      const on = model.get(f)!;
      if (on.has(g)) on.delete(g);
      else {
        on.add(g);
        for (const other of [...on]) {
          if (other === g) continue;
          const k = kindOf(other);
          const mine = kindOf(g);
          // Held shares with nobody; heated drops holds; cooled drops holds and other coolings.
          if (mine === "held" || k === "held" || (mine === "cooler" && k === "cooler")) on.delete(other);
        }
      }
      const s = heatStudyOf(data, "study-1");
      for (const name of BOX) {
        const got = new Set([...s.held, ...s.heated, ...s.cooled].filter((x) => x.faces.some((y) => y.ref.id === face(name).ref.id)).map((x) => x.id));
        assert.deepEqual(got, model.get(name), `seed ${seed}, step ${step}, ${name}`);
      }
      // Whatever the taps, no face-sharing problem can be left for Run.
      assert.ok(heatProblems(s, []).every((p) => !/twice|held by/.test(p)), `seed ${seed}, step ${step}: ${heatProblems(s, []).join(" ")}`);
    }
    assert.deepEqual(readTestLab(JSON.parse(JSON.stringify(data))), data, `seed ${seed} reads back`);
  }
});
