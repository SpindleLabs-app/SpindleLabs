// TestLab's extras (src/pro.ts): each study's worked out by hand, the lock closed only when the app closes it, the
// note's words, and 500 seeded studies against a plain count.
import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { materialLibrary, setPlanGate, type StableId } from "@fission/core";
import { choiceName, COMMON_MATERIALS, extrasIn, extrasNote, EXTRA_WORDS, lockedIn, type Extra } from "../src/pro.ts";
import { addCase, addHeatStudy, addLoad, addStudy, emptyTestLab, MESH_SIZES, setMaterial, setMesh, studyOf, toggleHeld, type TestLabData } from "../src/study.ts";
import { testMaterials } from "../src/materials.ts";
import { SUGGESTS } from "./shape-words.ts";

const { Window } = await import("happy-dom");
afterEach(() => setPlanGate(null));
const FREE = { locked: true, paid: false };

function start(): { data: TestLabData; id: string } {
  const r = addStudy(emptyTestLab(), null);
  return { data: setMaterial(r.data, r.study.id, "pla"), id: r.study.id };
}
const extras = (data: TestLabData, id: string) => extrasIn(studyOf(data, id));

test("the free study, by hand: any number of holds, one load, a common material, Coarse or Normal", () => {
  let { data, id } = start();
  data = addLoad(data, id).data;
  for (let i = 0; i < 5; i++) data = toggleHeld(data, id, studyOf(data, id).fixtures[0]?.id ?? "", { ref: { kind: "face", id: `f${i}` as StableId }, label: `Face ${i}` });
  assert.equal(studyOf(data, id).fixtures.flatMap((f) => f.faces).length, 5);
  assert.deepEqual(extras(data, id), []);
  for (const m of COMMON_MATERIALS) assert.deepEqual(extras(setMaterial(data, id, m), id), [], m);
  assert.deepEqual(extras(setMesh(data, id, "coarse"), id), []);
  assert.deepEqual(extrasIn(null), []);
});

test("each extra by itself, by hand", () => {
  const { data, id } = start();
  const one = addLoad(data, id).data;
  assert.deepEqual(extras(addLoad(one, id).data, id), ["loads"], "a second load");
  assert.deepEqual(extras(addCase(one, id).data, id), ["cases"], "load cases, said once and not as several loads too");
  assert.deepEqual(extras(setMaterial(one, id, "pla-cf"), id), ["material"]);
  assert.deepEqual(extras(setMesh(one, id, "fine"), id), ["fine"]);
  assert.deepEqual(extrasIn(addHeatStudy(emptyTestLab(), null).study), ["heat"]);
  assert.deepEqual(extras(setMesh(setMaterial(addLoad(one, id).data, id, "brass-c360"), id, "fine"), id), ["loads", "material", "fine"]);
});

test("the common materials are all in the library, and are the six named in the note", () => {
  const all = testMaterials().map((m) => m.id);
  for (const id of COMMON_MATERIALS) assert.ok(all.includes(id), id);
  assert.equal(COMMON_MATERIALS.length, 6);
  assert.ok(materialLibrary().get("acrylic"));
});

test("nothing is locked unless the app locks it and the person has no plan", () => {
  const { data, id } = start();
  const fine = studyOf(setMesh(data, id, "fine"), id);
  assert.deepEqual(lockedIn(fine), []);
  assert.equal(choiceName("Fine", true), "Fine");
  setPlanGate({ locked: true, paid: true });
  assert.deepEqual(lockedIn(fine), []);
  setPlanGate(FREE);
  assert.deepEqual(lockedIn(fine), ["fine"]);
  assert.equal(choiceName("Fine", true), "Fine (Pro)");
  assert.equal(choiceName("Normal", false), "Normal");
});

test("the note says each extra with what is free beside it, and never suggests a change of shape", () => {
  const { document } = new Window();
  const doc = document as unknown as Document;
  assert.equal(extrasNote(doc, []), null);
  const every = Object.keys(EXTRA_WORDS) as Extra[];
  const note = extrasNote(doc, every)!;
  for (const x of every) {
    const said = note.querySelector(`[data-extra="${x}"]`)!.textContent!;
    assert.ok(said.includes("Pro") && said.includes(EXTRA_WORDS[x].free), x);
    assert.ok(!SUGGESTS.test(said), said);
    assert.ok(/free|stay as they are/i.test(EXTRA_WORDS[x].free), `${x} says what is free`);
  }
  assert.match(EXTRA_WORDS.loads.free, /loads pushing together can break a part that holds each of them/);
  assert.equal(note.querySelector("button"), null, "no button when the app has no page to open");
  let opened = 0;
  setPlanGate({ ...FREE, show: () => void opened++ });
  extrasNote(doc, ["fine"])!.querySelector("button")!.click();
  assert.equal(opened, 1);
});

test("500 seeded studies agree with a plain count, and asking changes nothing", () => {
  let seed = 20261226;
  const pick = (n: number) => ((seed = (seed * 1103515245 + 12345) % 2147483648), Math.floor((seed / 2147483648) * n));
  const materials = testMaterials().map((m) => m.id);
  for (let k = 0; k < 500; k++) {
    let { data, id } = start();
    const loads = pick(4);
    for (let i = 0; i < loads; i++) data = addLoad(data, id).data;
    const cases = pick(4) === 0;
    if (cases) data = addCase(data, id).data;
    const material = materials[pick(materials.length)]!;
    const mesh = MESH_SIZES[pick(3)]!;
    data = setMesh(setMaterial(data, id, material), id, mesh);
    const before = JSON.stringify(data);
    const want = new Set<string>([...(cases ? ["cases"] : loads > 1 ? ["loads"] : []), ...(["pla", "petg", "abs", "aluminium-6061", "steel-a36", "acrylic"].includes(material) ? [] : ["material"]), ...(mesh === "fine" ? ["fine"] : [])]);
    assert.deepEqual(new Set(extras(data, id)), want, `case ${k}`);
    assert.equal(JSON.stringify(data), before);
  }
});
