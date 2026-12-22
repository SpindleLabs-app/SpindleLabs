// Start from a situation (H5f), the recipes alone (situations.ts): what each writes, worked by hand; the rules a tap
// keeps; every answer's limit at 0.9× and 1.1×; every refusal; seeded taps against a simple model; and the patent
// rule's words. The page's guide against a hand set-up, deep-equal: test/situations-page.test.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { DisplayMesh, FaceReference, StableId } from "@fission/core";
import {
  ABSOLUTE_ZERO,
  addHeatStudy,
  addStudy,
  directionOf,
  DOWN_WAYS,
  downWords,
  emptyTestLab,
  firstProblem,
  isEmptyStudy,
  MAX_AMOUNT,
  MAX_POWER,
  MAX_TEMPERATURE,
  readTestLab,
  ROLE_WORDS,
  SITUATIONS,
  situationData,
  situationDoneWords,
  situationDraft,
  situationOf,
  situationsFor,
  situationStepName,
  startAnswers,
  stepProblem,
  tapFace,
  toggleHeld,
  WAYS,
  wayDirection,
  wayWords,
  type Answers,
  type HeatStudy,
  type HeldFace,
  type Role,
  type Situation,
  type Study,
  type TestLabData,
  type Way,
} from "../src/index.ts";
import { CHOOSER_WORDS, MYSELF } from "../src/situation-panel.ts";
import { roundFacesWords } from "../src/round-faces.ts";
import { SUGGESTS } from "./shape-words.ts";

const face = (name: string): HeldFace => ({ ref: { kind: "face", id: `body:feature-1/${name}` as StableId } as FaceReference, label: `${name[0].toUpperCase()}${name.slice(1)} face` });
const BODY = { ref: { kind: "body" as const, id: "body:feature-1" as StableId }, label: "Body 1" };

/** An empty project with one stress study of Body 1 (study-1, its hold fixture-2), as the page makes it. */
const stressBase = (): { data: TestLabData; id: string } => {
  const r = addStudy(emptyTestLab(), BODY);
  return { data: r.data, id: r.study.id };
};
/** An empty project with one heat study of Body 1 (study-1). */
const heatBase = (): { data: TestLabData; id: string } => {
  const r = addHeatStudy(emptyTestLab(), BODY);
  return { data: r.data, id: r.study.id };
};

const answer = (id: string, over: Partial<Answers>, faces: Partial<Record<Role, HeldFace[]>>): Answers => {
  const a = startAnswers(situationOf(id), null);
  return { ...a, ...over, faces: { ...a.faces, ...faces } };
};

/** `a` with a weight's "Which way is down?" answered, as nothing is set up until it is. */
const answered = (sit: Situation, a: Answers, way: Way = "down"): Answers => (sit.steps.some((s) => s.kind === "down") ? { ...a, way } : a);

test("a shelf bracket, worked by hand: the back face held, the top pushed by 5 kg down, in PLA", () => {
  const { data, id } = stressBase();
  const a = answer("shelf-bracket", { material: "pla", way: "down" }, { held: [face("back")], pushed: [face("top")] });
  const r = situationData(data, id, situationOf("shelf-bracket"), a);
  assert.ok("data" in r);
  // Written out by hand, as a person would make it: study-1 and its first hold fixture-2 came with the study; the
  // load is the counter's next id, load-3; 5 kg hanging pushes the way down was said to be; the counter ends at 4.
  const expected: Study = {
    id: "study-1",
    name: "Study 1",
    kind: "static",
    body: BODY,
    material: "pla",
    fixtures: [{ id: "fixture-2", faces: [face("back")] }],
    loads: [{ id: "load-3", faces: [face("top")], amount: 5, unit: "kg", direction: "down" }],
    mesh: "normal",
  };
  assert.deepEqual(r.data, { version: 8, studies: [expected], nextId: 4 });
});

test("a handle pulled straight away, worked by hand: square into the first face held, and on a flat face that is away from the door", () => {
  const { data, id } = stressBase();
  const a = answer("handle", { material: "petg" }, { held: [face("back"), face("bottom")], pushed: [face("front")] });
  const r = situationData(data, id, situationOf("handle"), a);
  assert.ok("data" in r);
  const s = r.data.studies[0] as Study;
  // "away" is kept as a face aim on the first face held, not reversed: exactly what "square to a face…" then a tap on
  // that face makes by hand (aim-panel.ts aimFromPick), so it follows the face through edits.
  assert.deepEqual(s.loads[0], { id: "load-3", faces: [face("front")], amount: 50, unit: "N", direction: { kind: "face", face: face("back"), reversed: false } });
  // On a part whose back face lies in the plane y = 0 with the part on the +y side, the back face's outward normal is
  // (0, −1, 0), towards the door; square into it is (0, +1, 0): away from the door, the way a hand pulls.
  // The triangle (0,0,0), (1,0,0), (0,0,1) wound so: (1,0,0) × (0,0,1) = (0·1 − 0·0, 0·0 − 1·1, 1·0 − 0·0) = (0, −1, 0).
  const mesh: DisplayMesh = { positions: [0, 0, 0, 1, 0, 0, 0, 0, 1], normals: [0, -1, 0, 0, -1, 0, 0, -1, 0], indices: [0, 1, 2], triangle_faces: [0], edge_lines: [], edge_line_edges: [] };
  const found = new Map([[face("back").ref.id, { status: "found" as const, face: 0 }]]);
  const d = directionOf(s.loads[0].direction as Exclude<Study["loads"][0]["direction"], "into">, { mesh, found }, "The pull");
  assert.deepEqual(d, [0, 1, 0]);
});

test("a part on something hot, worked by hand: the bottom held at 60 °C, every other face in still air at 20 °C, in aluminium", () => {
  const { data, id } = heatBase();
  const a = answer("on-hot", { material: "aluminium-6061" }, { hot: [face("bottom")] });
  const r = situationData(data, id, situationOf("on-hot"), a);
  assert.ok("data" in r);
  // study-1, then Add a hold (held-2) and Cool every other face (cooler-3): the counter ends at 4.
  const expected: HeatStudy = {
    id: "study-1",
    name: "Heat study 1",
    kind: "heat",
    body: BODY,
    material: "aluminium-6061",
    held: [{ id: "held-2", faces: [face("bottom")], temperature: 60 }],
    heated: [],
    cooled: [{ id: "cooler-3", faces: [], fluid: "still-air", temperature: 20, others: true }],
    mesh: "normal",
  };
  assert.deepEqual(r.data, { version: 8, studies: [expected], nextId: 4 });
});

test("a part in water, worked by hand: 10 W into the top, every other face in water at 15 °C", () => {
  const { data, id } = heatBase();
  const r = situationData(data, id, situationOf("water"), answer("water", { around: 15, material: "pla" }, { heated: [face("top")] }));
  assert.ok("data" in r);
  const s = r.data.studies[0] as HeatStudy;
  assert.deepEqual(s.heated, [{ id: "heater-2", faces: [face("top")], amount: 10, unit: "W" }]);
  assert.deepEqual(s.cooled, [{ id: "cooler-3", faces: [], fluid: "water", temperature: 15, others: true }]);
});

test("every situation writes data the project reader takes back unchanged, and nothing the reader would refuse", () => {
  for (const sit of SITUATIONS) {
    const { data, id } = sit.kind === "heat" ? heatBase() : stressBase();
    const faces = sit.kind === "heat" ? { heated: [face("top")], hot: [face("bottom")] } : { held: [face("back")], pushed: [face("top")] };
    const r = situationData(data, id, sit, answered(sit, answer(sit.id, { material: "pla" }, faces)));
    assert.ok("data" in r, sit.id);
    assert.deepEqual(readTestLab(JSON.parse(JSON.stringify(r.data))), r.data, sit.id);
    assert.equal(isEmptyStudy(r.data.studies[0]), false, `${sit.id} set something up`);
  }
});

test("each kind has its own situations; every situation asks its material first (as the set-up by hand does, UI review R3g), then its faces", () => {
  assert.deepEqual(situationsFor("static").map((s) => s.id), ["shelf-bracket", "hook", "shelf", "handle", "stand", "sideways"]);
  assert.deepEqual(situationsFor("heat").map((s) => s.id), ["warm-room", "on-hot", "fan", "water"]);
  for (const s of SITUATIONS) {
    assert.equal(s.steps[0].kind, "material", s.id);
    assert.equal(s.steps[1].kind, "pick", s.id);
    assert.equal(s.steps.filter((t) => t.kind === "material").length, 1, s.id);
  }
  assert.throws(() => situationOf("bridge"), /no situation bridge/);
});

test("a tap adds a face or lets it go; a face held then pushed leaves the held faces (and hot and heated the same), said by role", () => {
  let a = startAnswers(situationOf("shelf-bracket"), null);
  a = tapFace(a, "held", face("back")).answers;
  const moved = tapFace(a, "pushed", face("back"));
  assert.deepEqual(moved.taken, ["held"]);
  assert.deepEqual(moved.answers.faces.held, []);
  assert.deepEqual(moved.answers.faces.pushed, [face("back")]);
  // Let go: taken off its own role only, nothing moved back.
  const off = tapFace(moved.answers, "pushed", face("back"));
  assert.deepEqual(off.taken, []);
  assert.deepEqual(off.answers.faces, { held: [], pushed: [], heated: [], hot: [] });
  let h = startAnswers(situationOf("on-hot"), null);
  h = tapFace(h, "hot", face("bottom")).answers;
  assert.deepEqual(tapFace(h, "heated", face("bottom")).taken, ["hot"]);
  assert.equal(ROLE_WORDS.hot, "the faces resting on the hot thing");
});

test("each answer's limit: 0.9× is taken, 1.1× refused in words (amount, watts, temperatures)", () => {
  const shelf = situationOf("shelf-bracket");
  const load = shelf.steps.find((s) => s.kind === "load")!;
  const a = startAnswers(shelf, null);
  assert.equal(stepProblem(load, { ...a, amount: 0.9 * MAX_AMOUNT }), null);
  assert.match(stepProblem(load, { ...a, amount: 1.1 * MAX_AMOUNT })!, /1,000,000 kg/);
  assert.match(stepProblem(load, { ...a, amount: 0 })!, /./);
  assert.match(stepProblem(load, { ...a, amount: Number.NaN })!, /./);
  assert.equal(stepProblem(load, { ...a, unit: "kPa" }), "Choose a force or a weight.");
  const warm = situationOf("warm-room");
  const power = warm.steps.find((s) => s.kind === "power")!;
  const w = startAnswers(warm, null);
  assert.equal(stepProblem(power, { ...w, power: 0.9 * MAX_POWER }), null);
  assert.match(stepProblem(power, { ...w, power: 1.1 * MAX_POWER })!, /./);
  const hot = situationOf("on-hot");
  const t = hot.steps.find((s) => s.kind === "hot")!;
  const around = hot.steps.find((s) => s.kind === "around")!;
  const h = startAnswers(hot, null);
  assert.equal(stepProblem(t, { ...h, hot: 0.9 * MAX_TEMPERATURE }), null);
  assert.match(stepProblem(t, { ...h, hot: 1.1 * MAX_TEMPERATURE })!, /at most 10,000 °C/);
  // Absolute zero is −273.15 °C: 0.9× of it (−245.8 °C) is a temperature, 1.1× (−300.5 °C) is colder than anything.
  assert.equal(stepProblem(around, { ...h, around: 0.9 * ABSOLUTE_ZERO }), null);
  assert.match(stepProblem(around, { ...h, around: 1.1 * ABSOLUTE_ZERO })!, /absolute zero/);
  // In °F the words say °F.
  assert.match(stepProblem(around, { ...h, around: 1.1 * ABSOLUTE_ZERO }, "F")!, /°F/);
});

test("Set it up waits for every answer: no face, no material, a pull away from no face, each said at its own step", () => {
  const handle = situationOf("handle");
  const a = startAnswers(handle, null);
  // Material first since R3g: steps are material 0, held 1, pushed 2, load 3, way 4.
  assert.deepEqual(firstProblem(handle, a), { step: 0, words: "Choose a material." });
  const made = { ...a, material: "pla" };
  assert.deepEqual(firstProblem(handle, made), { step: 1, words: "Tap at least one face of the part." });
  const held = { ...made, faces: { ...made.faces, held: [face("back")] } };
  assert.deepEqual(firstProblem(handle, held), { step: 2, words: "Tap at least one face of the part." });
  const pushed = { ...held, faces: { ...held.faces, pushed: [face("front")] } };
  assert.equal(firstProblem(handle, pushed), null);
  assert.deepEqual(firstProblem(handle, { ...pushed, material: null }), { step: 0, words: "Choose a material." });
  const way = handle.steps[4];
  assert.equal(way.kind, "way");
  assert.equal(stepProblem(way, { ...pushed, faces: { ...pushed.faces, held: [] } }), "Tap the faces held first: the pull is straight away from them.");
  assert.equal(wayDirection("away", []), null);
  assert.equal(wayDirection("-y", []), "-y");
  assert.equal(wayWords("away", [face("back")]), "straight away from Back face (square into it)");
});

test("a weight asks which way is down last: nothing is chosen for the person, and nothing is set up until they say", () => {
  for (const id of ["shelf-bracket", "hook", "shelf", "stand"]) {
    const sit = situationOf(id);
    assert.deepEqual(sit.steps.at(-1), { kind: "down", ask: "Which way is down when it's in use?" }, id);
    const a = answer(id, { material: "pla" }, { held: [face("back")], pushed: [face("top")] });
    assert.equal(a.way, null, `${id}: no way chosen for the person`);
    assert.deepEqual(firstProblem(sit, a), { step: 4, words: "Choose which way is down." });
    const base = stressBase();
    assert.deepEqual(situationData(base.data, base.id, sit, a), { refused: "Choose which way is down." });
    assert.equal(firstProblem(sit, { ...a, way: "+x" }), null, id);
    // A way that is never down (a handle's "away") isn't an answer here.
    assert.deepEqual(firstProblem(sit, { ...a, way: "away" }), { step: 4, words: "Choose which way is down." });
  }
  // The two that ask which way it is pulled or pushed ask that alone.
  for (const id of ["handle", "sideways"]) assert.deepEqual(situationOf(id).steps.map((s) => s.kind), ["material", "pick", "pick", "load", "way"], id);
});

test("the same bracket under the same 10 kg, drawn upright or lying flat: each way down writes its own direction, worked by hand", () => {
  const top = face("top");
  const want: [Way, unknown][] = [
    ["onto", { kind: "face", face: top, reversed: false }], // square into the face the weight is on, whichever way it is drawn
    ["down", "down"], ["up", "up"], ["+x", "+x"], ["-x", "-x"], ["+y", "+y"], ["-y", "-y"],
  ];
  assert.deepEqual(want.map(([w]) => w), DOWN_WAYS, "every way offered");
  for (const [way, direction] of want) {
    const { data, id } = stressBase();
    const r = situationData(data, id, situationOf("shelf-bracket"), answer("shelf-bracket", { material: "pla", amount: 10, way }, { held: [face("back")], pushed: [top, face("side")] }));
    assert.ok("data" in r, way);
    assert.deepEqual((r.data.studies[0] as Study).loads, [{ id: "load-3", faces: [top, face("side")], amount: 10, unit: "kg", direction }], way);
    assert.deepEqual(readTestLab(JSON.parse(JSON.stringify(r.data))), r.data, `${way} is read back unchanged`);
  }
  assert.deepEqual(DOWN_WAYS.map((w) => downWords(w, [top])), ["Straight onto Top face", "Down, as drawn (−Z)", "Up, as drawn (+Z)", "Along +X", "Along −X", "Along +Y", "Along −Y"]);
  assert.equal(wayDirection("onto", [face("back")], []), null, "no face to be straight onto");
});

test("refused: a study already set up, the other kind of study, a pull away from no face, a pressure", () => {
  const { data, id } = stressBase();
  const shelf = situationOf("shelf-bracket");
  const a = answer("shelf-bracket", { way: "down" }, { held: [face("back")], pushed: [face("top")] });
  const set = toggleHeld(data, id, "fixture-2", face("side"));
  assert.deepEqual(situationData(set, id, shelf, a), { refused: "This study is set up already: a situation starts only an empty one." });
  assert.match((situationData(data, id, situationOf("on-hot"), answer("on-hot", {}, {})) as { refused: string }).refused, /heat situation, and this is a strength study/);
  const handle = situationOf("handle");
  assert.deepEqual(situationData(data, id, handle, answer("handle", {}, { pushed: [face("top")] })), { refused: "Tap the faces held first: the pull is straight away from them." });
  assert.deepEqual(situationData(data, id, shelf, { ...a, unit: "kPa" }), { refused: "Choose a force or a weight." });
  assert.ok("refused" in situationData(data, id, shelf, { ...a, amount: -1 }));
});

test("the view's draft: an answer not usable yet is drawn with the starting number, so the faces tapped still show; nothing is ever stored by it", () => {
  const { data, id } = stressBase();
  const shelf = situationOf("shelf-bracket");
  const a = answer("shelf-bracket", { amount: -3 }, { held: [face("back")], pushed: [face("top")] });
  const before = JSON.stringify(data);
  const d = situationDraft(data, id, shelf, a);
  const s = d.studies[0] as Study;
  assert.deepEqual(s.fixtures[0].faces, [face("back")]);
  assert.deepEqual(s.loads[0].faces, [face("top")]);
  assert.equal(s.loads[0].amount, 5);
  // Which way is down not said yet: the amount typed is still the one drawn.
  assert.equal((situationDraft(data, id, shelf, { ...a, amount: 7 }).studies[0] as Study).loads[0].amount, 7);
  assert.equal(JSON.stringify(data), before, "the saved data is never changed");
  // A pull away from no face is drawn pushing down until a face is held.
  const h = situationDraft(data, id, situationOf("handle"), answer("handle", {}, { pushed: [face("top")] }));
  assert.equal((h.studies[0] as Study).loads[0].direction, "down");
  // A study no longer empty is drawn as saved.
  const set = toggleHeld(data, id, "fixture-2", face("side"));
  assert.deepEqual(situationDraft(set, id, shelf, a), set);
});

/** A tiny seeded generator (mulberry32), so every run taps the same faces. */
function seeded(seed: number) {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

test("seeded taps against a simple model: 400 seeds of 30 taps, the faces each role ends with match the model and the study written", () => {
  const names = ["top", "bottom", "front", "back", "left", "right"];
  for (let seed = 1; seed <= 400; seed++) {
    const rand = seeded(seed);
    const sit = SITUATIONS[seed % SITUATIONS.length];
    const roles: Role[] = sit.kind === "heat" ? (sit.steps.some((s) => s.kind === "pick" && s.role === "hot") ? ["hot"] : ["heated"]) : ["held", "pushed"];
    // The model: one set a role, a face in at most one of the roles that can't share (held/pushed, hot/heated).
    const model = new Map<Role, string[]>(roles.map((r) => [r, []]));
    let a = answered(sit, startAnswers(sit, "pla"), DOWN_WAYS[seed % DOWN_WAYS.length]);
    for (let i = 0; i < 30; i++) {
      const role = roles[Math.floor(rand() * roles.length)];
      const name = names[Math.floor(rand() * names.length)];
      const mine = model.get(role)!;
      if (mine.includes(name)) mine.splice(mine.indexOf(name), 1);
      else {
        mine.push(name);
        for (const [r, list] of model) if (r !== role && list.includes(name)) list.splice(list.indexOf(name), 1);
      }
      a = tapFace(a, role, face(name)).answers;
      for (const r of roles) assert.deepEqual(a.faces[r].map((f) => f.ref.id.split("/")[1]), model.get(r), `seed ${seed} tap ${i}`);
    }
    // The study written holds exactly the model's faces (where every pick step has one: else Set it up is off).
    if (roles.some((r) => model.get(r)!.length === 0)) {
      assert.notEqual(firstProblem(sit, a), null, `seed ${seed}`);
      continue;
    }
    const base = sit.kind === "heat" ? heatBase() : stressBase();
    const r = situationData(base.data, base.id, sit, a);
    assert.ok("data" in r, `seed ${seed}`);
    const s = r.data.studies[0];
    const got = s.kind === "heat" ? { heated: s.heated.flatMap((g) => g.faces), hot: s.held.flatMap((g) => g.faces) } : { held: s.fixtures.flatMap((f) => f.faces), pushed: s.loads.flatMap((l) => l.faces) };
    for (const role of roles) assert.deepEqual((got as Record<string, HeldFace[]>)[role].map((f) => f.ref.id.split("/")[1]), model.get(role), `seed ${seed} ${role}`);
  }
});

test("patent rule: no situation's words suggest a change of shape or of the hold", () => {
  const words = [
    CHOOSER_WORDS,
    MYSELF,
    ...SITUATIONS.flatMap((s) => [s.name, s.about, situationStepName(s), situationDoneWords(s), ...s.steps.map((x) => x.ask)]),
    ...Object.values(ROLE_WORDS),
    ...WAYS.map((w) => wayWords(w, [face("back")])),
    ...DOWN_WAYS.map((w) => downWords(w, [face("top")])),
    roundFacesWords("Body 1"),
    "Choose which way is down.",
    "Tap at least one face of the part.",
    "Tap the faces held first: the pull is straight away from them.",
  ];
  for (const w of words) assert.doesNotMatch(w, SUGGESTS, w);
});
