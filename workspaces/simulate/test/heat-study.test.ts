// TestLab's heat study (heat-study.ts, heat-run.ts, H4b): the presets and words, the edits and their rules, the
// reader's every rule broken, version 3 data read as version 4, each range's 0.9× and 1.1×, the kernel's refusals said
// before Run, and a seeded run of random taps against a simple model of who may share a face. Hand-worked numbers
// have their working beside them. The real kernel's verdict on the same studies: packages/testing
// `journeys/testlab-heat-study.journey.ts`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { NewerFormatError, materialLibrary, type BodyFaces, type DisplayMesh, type FaceFound, type StableId } from "@fission/core";
import { studyLost, studyOn } from "../src/faces.ts";
import { facesTouch, heatTestOf, othersIndices, othersProblems, TOUCH, touchingProblems } from "../src/heat-run.ts";
import { heatStudyOverlays } from "../src/heat-panel.ts";
import {
  ABSOLUTE_ZERO,
  coolerWords,
  filmCoefficient,
  filmRefusal,
  FLUID_CHOICES,
  FLUIDS,
  fluidWords,
  hasOthers,
  newOthers,
  OTHERS_WORDS,
  roomOf,
  ROOMS,
  V4_FLUIDS,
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
import { mapFaces,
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

test("the fluid presets: each the low end of its usual range, inside the book's, said in words with its source; your own number kept as typed", () => {
  // The numbers (W/(m²·K)) as H4b set the first three and H5b the other four, each its range's least.
  const want: [string, number, number, number][] = [
    ["closed-box", 2.5, 2.5, 5],
    ["still-air", 5, 5, 10],
    ["fan", 25, 25, 100],
    ["windy", 25, 25, 100],
    ["fan-heatsink", 50, 50, 250],
    ["oil", 100, 100, 1000],
    ["water", 500, 500, 10000],
  ];
  assert.deepEqual(Object.keys(FLUIDS).sort(), want.map((w) => w[0]).sort());
  for (const [id, c, low, high] of want) assert.deepEqual([FLUIDS[id as keyof typeof FLUIDS].coefficient, FLUIDS[id as keyof typeof FLUIDS].low, FLUIDS[id as keyof typeof FLUIDS].high], [c, low, high], id);
  assert.deepEqual(FLUID_CHOICES, ["closed-box", "still-air", "fan", "windy", "fan-heatsink", "oil", "water", "own"]);
  // Each by its source: the book's table of typical film coefficients (Incropera and others, Table 1.1) gives air
  // moving by itself 2 to 25, air blown 25 to 250, liquids blown 100 to 20,000. Every preset's range lies inside its
  // row, and its source line names that row's numbers and the table.
  const row: Record<string, [number, number]> = { "closed-box": [2, 25], "still-air": [2, 25], fan: [25, 250], windy: [25, 250], "fan-heatsink": [25, 250], oil: [100, 20000], water: [100, 20000] };
  for (const [id, p] of Object.entries(FLUIDS)) {
    const [lo, hi] = row[id];
    assert.ok(lo <= p.low && p.high <= hi, `${p.name} lies inside the book's ${lo} to ${hi}`);
    assert.ok(p.source.includes(`${lo.toLocaleString("en")} to ${hi.toLocaleString("en")}`) && p.source.includes("Fundamentals of Heat and Mass Transfer, Table 1.1"), `${p.name}'s source names its row`);
  }
  // A closed box takes the least: 2.5 is half still air's 5, so a part shut in a box comes out hotter, never cooler.
  assert.ok(FLUIDS["closed-box"].coefficient < FLUIDS["still-air"].coefficient);
  // Only the first three were in version 4's files.
  assert.deepEqual(V4_FLUIDS, ["still-air", "fan", "water"]);
  assert.equal(fluidWords("still-air"), "Still air, 5 W/(m²·K) (still air is usually 5 to 10; the low end, so the part never comes out too cool)");
  assert.equal(fluidWords("fan"), "A fan, 25 W/(m²·K) (a fan is usually 25 to 100; the low end, so the part never comes out too cool)");
  assert.equal(fluidWords("water"), "Water, 500 W/(m²·K) (water is usually 500 to 10,000; the low end, so the part never comes out too cool)");
  assert.equal(fluidWords("closed-box"), "Air inside a closed box, 2.5 W/(m²·K) (air inside a closed box is usually 2.5 to 5; the low end, so the part never comes out too cool)");
  assert.equal(fluidWords("windy"), "Outdoors, windy, 25 W/(m²·K) (outdoors, windy is usually 25 to 100; the low end, so the part never comes out too cool)");
  assert.equal(fluidWords("fan-heatsink"), "A fan through a heatsink, 50 W/(m²·K) (a fan through a heatsink is usually 50 to 250; the low end, so the part never comes out too cool)");
  assert.equal(fluidWords("oil"), "Oil, 100 W/(m²·K) (oil is usually 100 to 1,000; the low end, so the part never comes out too cool)");
  // The safe side: each preset is the least of its range, since less heat taken away leaves the part hotter.
  for (const p of Object.values(FLUIDS)) assert.equal(p.coefficient, p.low, p.name);
  assert.equal(fluidWords("own", 250), "Your own number, 250 W/(m²·K) (from 0.1 to 1,000,000)");
  for (const p of Object.values(FLUIDS)) assert.ok(p.low <= p.coefficient && p.coefficient <= p.high && p.low >= MIN_FILM && p.high <= MAX_FILM, `${p.name} sits in its own range and the kernel's`);
  // The film limits are unchanged by H5b: 0.1 and 1,000,000 W/(m²·K).
  assert.deepEqual([MIN_FILM, MAX_FILM], [0.1, 1_000_000]);
  assert.equal(filmCoefficient({ id: "cooler-1", faces: [], temperature: 20, fluid: "water" }), 500);
  assert.equal(filmCoefficient({ id: "cooler-1", faces: [], temperature: 20, fluid: "oil" }), 100);
  assert.equal(filmCoefficient({ id: "cooler-1", faces: [], temperature: 20, fluid: "own", coefficient: 3.5 }), 3.5);
});

test("the rooms: a fridge 4, a room 20, a hot summer day 40, a hot car 60 °C, each by its source; a room only types the number", () => {
  assert.deepEqual(
    ROOMS.map((r) => [r.id, r.temperature]),
    [
      ["fridge", 4],
      ["room", 20],
      ["summer", 40],
      ["car", 60],
    ],
  );
  // By source: food rules keep a fridge at 5 °C or colder (4 is below 5); a room 20 to 24 °C (20 its low end); a hot
  // summer day 40 °C in shade; a parked car's cabin air about 47 °C and dashboard about 69 °C (60 lies between).
  assert.match(ROOMS[0].source, /5 °C or colder/);
  assert.ok(ROOMS[0].temperature <= 5);
  assert.match(ROOMS[1].source, /20 to 24 °C/);
  assert.match(ROOMS[2].source, /40 °C in shade/);
  assert.match(ROOMS[3].source, /about 47 °C .* about 69 °C/);
  assert.ok(47 < ROOMS[3].temperature && ROOMS[3].temperature < 69);
  for (const r of ROOMS) assert.equal(temperatureRefusal(r.temperature), null, r.name);
  assert.equal(roomOf(60)?.id, "car");
  assert.equal(roomOf(21), null);
  // Picking a room is setting the temperature: the study keeps 60, nothing about a car.
  const d = okData(editHeatStudy(plate(), "study-1", (x) => setCooler(x, "cooler-4", { temperature: roomOf(60)!.temperature })));
  assert.deepEqual(heatStudyOf(d, "study-1").cooled[0], { id: "cooler-4", faces: [face("top", "Top face")], fluid: "still-air", temperature: 60 });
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

test("the reader: heat studies read back as written; version 3 data reads unchanged as stress studies", () => {
  const data = plate();
  const own = okData(editHeatStudy(data, "study-1", (s) => setCooler(s, "cooler-4", { fluid: "own", coefficient: 42 })));
  for (const d of [data, own]) assert.deepEqual(readTestLab(JSON.parse(JSON.stringify(d))), d);
  // A version 3 file (from before heat): its stress study opens as it was, and is written back as version 5.
  const v3 = { version: 3, nextId: 3, studies: [{ id: "study-1", name: "Study 1", kind: "static", body: body(1), material: "pla", fixtures: [{ id: "fixture-2", faces: [face("bottom")] }], loads: [], mesh: "fine" }] };
  const read = readTestLab(JSON.parse(JSON.stringify(v3)));
  // Tested alone, so its pick is on Body 1: version 9 keeps that.
  assert.deepEqual(read, { ...v3, version: 9, studies: [{ ...v3.studies[0], fixtures: [{ id: "fixture-2", faces: [{ ...face("bottom"), body: body(1).ref }] }] }] });
  assert.equal(read.studies[0].kind, "static");
  // A heat study in version 3 data is not one that version ever wrote.
  const bad = JSON.parse(JSON.stringify(data));
  bad.version = 3;
  assert.throws(() => readTestLab(bad), /study 1 is a heat study, which TestLab's data version 3 never held/);
  assert.throws(() => readTestLab({ ...JSON.parse(JSON.stringify(data)), version: 10 }), (e: unknown) => e instanceof NewerFormatError && /version 10, from a newer SpindleLabs/.test(e.message));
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
    ["cooled by lava", (d) => (s(d).cooled[0].fluid = "lava"), /cooled by lava, not a fluid TestLab knows/],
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

// ----- H5b: a cooling on every other face, a rule worked out on the part at each Run.

/** Heat study 1 on Body 1 in PLA: the bottom held at 100 °C and every other face in still air at 20 °C. */
function airAllRound(): { data: TestLabData; held: string; others: string } {
  let { data, study } = addHeatStudy(emptyTestLab(), body(1));
  data = setMaterial(data, study.id, "pla");
  const h = addHeatGroup(data, study.id, "held");
  const o = addHeatGroup(h.data, study.id, "others");
  data = okData(editHeatStudy(o.data, study.id, (s) => toggleHeatFace(s, h.id, face("bottom", "Bottom face"))));
  data = okData(editHeatStudy(data, study.id, (s) => setHeldTemperature(s, h.id, 100)));
  return { data, held: h.id, others: o.id };
}

test("H5b hand-worked: a box held on its bottom, every other face in still air, cools exactly the other 5 faces", () => {
  const { data, others } = airAllRound();
  const s = heatStudyOf(data, "study-1");
  assert.equal(others, "cooler-3", "a cooling's id from the shared counter");
  assert.deepEqual(s.cooled, [{ id: "cooler-3", faces: [], fluid: "still-air", temperature: 20, others: true }]);
  assert.equal(hasOthers(s), true);
  // The box's faces: 0 bottom, 1 top, 2 left, 3 right, 4 front, 5 back. Held: 0. Every other face: 1 to 5.
  const now = studyOn(s, boxFaces(s));
  assert.deepEqual(othersIndices(s, now), [1, 2, 3, 4, 5]);
  assert.deepEqual(heatTestOf(s, now), { conductivity: 0.182, held: [{ faces: [0], temperature: 100 }], cooled: [{ faces: [1, 2, 3, 4, 5], coefficient: 5, ambient: 20 }] });
  // In words, with the count when known, and what the rule means.
  assert.equal(coolerWords(s.cooled[0], 5), "Still air at 20 °C (5 W/(m²·K)) on every other face (5 now)");
  assert.equal(coolerWords(s.cooled[0]), "Still air at 20 °C (5 W/(m²·K)) on every other face");
  assert.match(OTHERS_WORDS, /^Every face not held, heated or cooled by another group/);
  // Not "on no face yet", and it counts as something that sets a temperature (no hold needed with it).
  assert.deepEqual(heatProblems(s, []), []);
  const alone = removeHeatStudyGroup(data, "study-1", "held-2");
  assert.deepEqual(heatProblems(heatStudyOf(alone, "study-1"), []), []);
  const t = heatStudyOf(alone, "study-1");
  assert.deepEqual(heatTestOf(t, studyOn(t, boxFaces(t))), { conductivity: 0.182, cooled: [{ faces: [0, 1, 2, 3, 4, 5], coefficient: 5, ambient: 20 }] });
  // The view marks those 5 faces amber, as any cooling.
  const marks = heatStudyOverlays(s, now, "C").find((o) => o.id === "testlab-heat-cooler-3")!.marks;
  assert.deepEqual(marks.map((m) => [(m.target as { face: number }).face, m.severity]), [1, 2, 3, 4, 5].map((f) => [f, "warning"]));
});

test("H5b: a face picked into another group leaves every-other-face, and comes back when let go", () => {
  let { data } = airAllRound();
  const w = addHeatGroup(data, "study-1", "heater");
  const c = addHeatGroup(w.data, "study-1", "cooler");
  data = okData(editHeatStudy(c.data, "study-1", (s) => toggleHeatFace(s, w.id, face("left", "Left face"))));
  data = okData(editHeatStudy(data, "study-1", (s) => setCooler(s, c.id, { fluid: "water" })));
  data = okData(editHeatStudy(data, "study-1", (s) => toggleHeatFace(s, c.id, face("top", "Top face"))));
  let s = heatStudyOf(data, "study-1");
  // Held 0, heated 2 (left), water on 1 (top): every other face is 3, 4, 5. The heated face is left out: cooling it
  // too would take away heat nobody set, so the part errs warm.
  let now = studyOn(s, boxFaces(s));
  assert.deepEqual(othersIndices(s, now), [3, 4, 5]);
  const sent = heatTestOf(s, now);
  assert.ok(!("refused" in sent));
  assert.deepEqual(sent.cooled, [
    { faces: [3, 4, 5], coefficient: 5, ambient: 20 },
    { faces: [1], coefficient: 500, ambient: 20 },
  ]);
  // Let the top go: it is back in every other face, with nothing to edit on that group.
  s = toggleHeatFace(s, c.id, face("top", "Top face"));
  now = studyOn(s, boxFaces(s));
  assert.deepEqual(othersIndices(s, now), [1, 3, 4, 5]);
  // Its faces can't be picked (a rule, not a list), and a second rule can't be added: both page bugs.
  assert.throws(() => toggleHeatFace(s, "cooler-3", face("top")), /cooler-3 is on every other face, so it has no faces to pick/);
  assert.throws(() => newOthers(s, "cooler-99"), /already cools every other face/);
  assert.throws(() => addHeatGroup(data, "study-1", "others"), /already cools every other face/);
  // Changing its fluid or temperature keeps the rule.
  const own = ok(setCooler(s, "cooler-3", { fluid: "own", coefficient: 7 }));
  assert.equal(own.cooled[0].others, true);
  assert.equal(ok(setCooler(own, "cooler-3", { fluid: "closed-box", temperature: 60 })).cooled[0].others, true);
  // Two such rules (only a hand-made file can) are said before Run.
  const two: HeatStudy = { ...s, cooled: [...s.cooled, { id: "cooler-9", faces: [], fluid: "fan", temperature: 20, others: true }] };
  assert.ok(heatProblems(two, []).includes("Only one cooling can be on every other face: take the others off."));
});

test("H5b: after an edit that splits a face, both halves are cooled; a join's pieces of a held face both stay out", () => {
  const { data } = airAllRound();
  const s = heatStudyOf(data, "study-1");
  // The design edited: the top split in two (faces 1 and 6, the new one with no name of its own). Every other face is
  // now 1 to 6, both halves in, with nothing re-picked.
  const split: BodyFaces = { ...boxFaces(s), faces: [...BOX.map((n) => face(n).ref), null], labels: [...LABELS, "Face 7 (no name of its own)"] };
  assert.deepEqual(othersIndices(s, studyOn(s, split)), [1, 2, 3, 4, 5, 6]);
  // A join that cut the held bottom into pieces 0 and 6: both are held, so neither is cooled.
  const joined = { ...studyOn(s, split), pieces: new Map([[face("bottom").ref.id, [0, 6]]]) };
  assert.deepEqual(othersIndices(s, joined), [1, 2, 3, 4, 5]);
});

test("H5b: every face taken by other groups leaves the rule no face: refused in words before Run", () => {
  let { data, held } = airAllRound();
  for (const n of BOX.slice(1)) data = okData(editHeatStudy(data, "study-1", (s) => toggleHeatFace(s, held, face(n, LABELS[BOX.indexOf(n)]))));
  const s = heatStudyOf(data, "study-1");
  const now = studyOn(s, boxFaces(s));
  assert.deepEqual(othersIndices(s, now), []);
  const words = "Cooling 1 is on every other face, but no face is left: every face is held, heated or cooled by another group. Take it off.";
  assert.deepEqual(othersProblems(s, now), [words]);
  assert.deepEqual(heatTestOf(s, now), { refused: words });
  // One face let go: it is that face alone.
  const one = toggleHeatFace(s, held, face("back", "Back face"));
  assert.deepEqual(othersProblems(one, studyOn(one, boxFaces(one))), []);
  assert.deepEqual(othersIndices(one, studyOn(one, boxFaces(one))), [5]);
});

test("H5b reader: version 5 reads back as written; version 4 reads unchanged; each new rule broken is refused in words", () => {
  const { data } = airAllRound();
  const withOil = okData(editHeatStudy(plate(), "study-1", (s) => setCooler(s, "cooler-4", { fluid: "oil" })));
  for (const d of [data, withOil]) assert.deepEqual(readTestLab(JSON.parse(JSON.stringify(d))), d);
  assert.equal(readTestLab(JSON.parse(JSON.stringify(data))).version, 9);
  // A version 4 file (H4b's plate, still air): reads as it was, written back as version 5.
  const v4 = { ...JSON.parse(JSON.stringify(plate())), version: 4 };
  // (Its picks are given the one body it tests, which version 9 keeps.)
  assert.deepEqual(readTestLab(v4), { ...plate(), studies: plate().studies.map((x) => mapFaces(x, (f) => ({ ...f, body: x.body!.ref }))) });
  const good = () => JSON.parse(JSON.stringify(data));
  const s = (d: any) => d.studies[0];
  const breaks: [string, (d: any) => void, RegExp][] = [
    ["every other face in version 4", (d) => (d.version = 4), /cooled group 1 is on every other face, which TestLab's data version 4 never held/],
    ["oil in version 4", (d) => Object.assign(d, { version: 4 }, { studies: [{ ...s(d), cooled: [{ id: "cooler-3", faces: [], fluid: "oil", temperature: 20 }] }] }), /cooled by oil, which TestLab's data version 4 never held/],
    ["a closed box in version 4", (d) => Object.assign(d, { version: 4 }, { studies: [{ ...s(d), cooled: [{ id: "cooler-3", faces: [], fluid: "closed-box", temperature: 20 }] }] }), /cooled by closed-box, which TestLab's data version 4 never held/],
    ["every other face as a word", (d) => (s(d).cooled[0].others = "yes"), /every-other-face mark is not true/],
    ["every other face as false", (d) => (s(d).cooled[0].others = false), /every-other-face mark is not true/],
    ["every other face with a list", (d) => (s(d).cooled[0].faces = [face("top")]), /is on every other face, so it can't also keep a list of faces/],
    ["two on every other face", (d) => s(d).cooled.push({ id: "cooler-1", faces: [], fluid: "fan", temperature: 20, others: true }), /more than one cooling on every other face/],
  ];
  for (const [what, bend, why] of breaks) {
    const d = good();
    bend(d);
    assert.throws(() => readTestLab(d), why, what);
  }
  assert.throws(() => readTestLab({ ...good(), version: 10 }), (e: unknown) => e instanceof NewerFormatError && /version 10, from a newer SpindleLabs/.test(e.message));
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
