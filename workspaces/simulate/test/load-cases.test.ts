// H5j1: a stress study's load cases (study.ts): worked by hand, the reader's every rule broken once, 400 seeded runs of
// case edits against a plain model, the file's study as run (test-file.ts `asRun`), and the page over a stand-in Design.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ChangeNotes, DependencyGraph, emptyProject, RepresentationRegistry, type BodyReference, type DisplayMesh, type FaceFound, type FaceReference, type StableId, type ViewportPick, type WorkspaceContext } from "@fission/core";
import { mountTestLabPage } from "../src/index.ts";
import { isEmptyStudy } from "../src/situations.ts";
import { quietHistory } from "./quiet-history.ts";
import { asRun, type PartRecord } from "../src/test-file.ts";
import {
  addCase,
  addLoad,
  addStudy,
  caseNameRefusal,
  caseStudy,
  emptyTestLab,
  MAX_CASE_NAME,
  readTestLab,
  readyProblems,
  removeCase,
  removeLoad,
  renameCase,
  setLoad,
  shownCaseOf,
  studyOf,
  togglePushed,
  type HeldFace,
  type Study,
  type TestLabData,
  mapFaces,
} from "../src/study.ts";
import { byHand } from "./by-hand.ts";

const body = { ref: { kind: "body" as const, id: "body:feature-1" as StableId }, label: "Body 1" };
const face = (name: string): HeldFace => ({ ref: { kind: "face", id: `body:feature-1/${name}` as StableId }, label: name });
const roundTrip = (d: TestLabData) => readTestLab(JSON.parse(JSON.stringify(d)));

/** A study with two loads, 5 kg down on the top and 20 N along +X on side1, in one case. */
function twoLoads(): { data: TestLabData; id: string; a: string; b: string } {
  let { data, study } = addStudy(emptyTestLab(), body);
  const a = addLoad(data, study.id);
  data = togglePushed(a.data, study.id, a.load.id, face("top"));
  const r = setLoad(data, study.id, a.load.id, { amount: 5, unit: "kg" });
  if ("refused" in r) throw new Error(r.refused);
  const b = addLoad(r.data, study.id);
  data = togglePushed(b.data, study.id, b.load.id, face("side1"));
  const r2 = setLoad(data, study.id, b.load.id, { amount: 20, direction: "+x" });
  if ("refused" in r2) throw new Error(r2.refused);
  return { data: r2.data, id: study.id, a: a.load.id, b: b.load.id };
}

test("by hand: the first Add a load case makes two, Case 1 keeping every load, the new one empty; each case runs alone", () => {
  const { data, id, a, b } = twoLoads();
  const before = studyOf(data, id);
  assert.equal(before.cases, undefined);
  assert.equal(shownCaseOf(before, null), null);
  assert.equal(caseStudy(before, null), before); // one case: the study as it is
  // Ids so far: study-1, fixture-2, load-3, load-4; the two cases take 5 and 6.
  const r = addCase(data, id);
  assert.equal(r.caseId, "case-6");
  assert.equal(r.data.nextId, 7);
  const s = studyOf(r.data, id);
  assert.deepEqual(s.cases, [{ id: "case-5", name: "Case 1" }, { id: "case-6", name: "Case 2" }]);
  assert.deepEqual(s.loads.map((l) => [l.id, l.case]), [[a, "case-5"], [b, "case-5"]]);
  // Case 1 run alone is exactly the study as it was before (same loads, no case marks, no cases).
  assert.deepEqual(caseStudy(s, "case-5"), before);
  // Case 2 has no loads: Run is refused in words naming it.
  const two = caseStudy(s, "case-6");
  assert.deepEqual(two.loads, []);
  assert.equal("cases" in two, false);
  assert.ok(readyProblems(two, [], "Case 2").includes("Case 2 pushes on nothing yet: add a load to it, or remove the case."));
  assert.ok(readyProblems(caseStudy(before, null), []).every((p) => !p.includes("pushes on nothing")));
  // A load goes in the case named; the study keeps its loads in the order they were made.
  const c = addLoad(r.data, id, "case-6");
  assert.equal(c.load.case, "case-6");
  assert.deepEqual(caseStudy(studyOf(c.data, id), "case-6").loads.map((l) => l.id), [c.load.id]);
  assert.deepEqual(caseStudy(studyOf(c.data, id), "case-5").loads.map((l) => l.id), [a, b]);
  // Page bugs throw: a load with no case in a study with cases, a case it hasn't, a case in a study with none.
  assert.throws(() => addLoad(r.data, id), /goes in one of its load cases/);
  assert.throws(() => addLoad(r.data, id, "case-99"), /goes in one of its load cases/);
  assert.throws(() => addLoad(data, id, "case-5"), /has no load cases/);
  assert.throws(() => caseStudy(s, "case-99"), /has no load case case-99/);
  // A third case is "Case 3"; the shown case falls back to the first when the one wanted is gone.
  const third = addCase(c.data, id);
  assert.deepEqual(studyOf(third.data, id).cases?.map((x) => x.name), ["Case 1", "Case 2", "Case 3"]);
  assert.equal(shownCaseOf(studyOf(third.data, id), "case-gone")?.id, "case-5");
  assert.equal(shownCaseOf(studyOf(third.data, id), third.caseId)?.name, "Case 3");
  // Each data read back as written.
  for (const d of [r.data, c.data, third.data]) assert.deepEqual(roundTrip(d), d);
});

test("by hand: names trimmed, empty, too long or another case's refused in words; Remove takes a case's loads, one left is no cases", () => {
  const { data, id, a, b } = twoLoads();
  const r = addCase(data, id);
  const named = renameCase(r.data, id, "case-6", "  Someone leans on it ");
  assert.ok("data" in named);
  assert.equal(studyOf(named.data, id).cases?.[1].name, "Someone leans on it");
  assert.deepEqual(renameCase(named.data, id, "case-5", "   "), { refused: "Give the load case a name, such as “Books on it”." });
  assert.deepEqual(renameCase(named.data, id, "case-5", "x".repeat(MAX_CASE_NAME + 1)), { refused: `A load case's name can be at most ${MAX_CASE_NAME} letters long.` });
  assert.ok("data" in renameCase(named.data, id, "case-5", "x".repeat(MAX_CASE_NAME)));
  assert.equal(caseNameRefusal("🙂".repeat(MAX_CASE_NAME)), null, "letters, not UTF-16 units");
  assert.deepEqual(renameCase(named.data, id, "case-5", "someone LEANS on it"), { refused: "Another load case is called “someone LEANS on it” already: give this one its own name." });
  // Its own name again (another case's capitals aside) is no change at all.
  const same = renameCase(named.data, id, "case-6", "Someone leans on it");
  assert.ok("data" in same && same.data === named.data);
  const recased = renameCase(named.data, id, "case-6", "someone leans on it");
  assert.ok("data" in recased && studyOf(recased.data, id).cases?.[1].name === "someone leans on it");
  // Remove Case 2 with a load in it: one case left, so no cases at all and the loads unmarked, as before Add a load case.
  const c = addLoad(named.data, id, "case-6");
  const back = removeCase(c.data, id, "case-6");
  assert.deepEqual(studyOf(back, id), studyOf(data, id));
  // Remove Case 1 instead: Case 2's load is the study's only one.
  const other = studyOf(removeCase(c.data, id, "case-5"), id);
  assert.equal(other.cases, undefined);
  assert.deepEqual(other.loads.map((l) => l.id), [c.load.id]);
  assert.equal("case" in other.loads[0], false);
  // From three, removing the middle keeps two in order, with their loads.
  const t = addCase(c.data, id);
  const two = studyOf(removeCase(t.data, id, "case-6"), id);
  assert.deepEqual(two.cases?.map((x) => x.id), ["case-5", t.caseId]);
  assert.deepEqual(two.loads.map((l) => l.id), [a, b]);
  assert.throws(() => removeCase(data, id, "case-5"), /has no load case/);
  assert.throws(() => renameCase(data, id, "case-5", "x"), /has no load case/);
});

test("by hand: a study with load cases is set up (no situation starts on it), and keeps its cases on another body", () => {
  const { study, data } = addStudy(emptyTestLab(), body);
  assert.ok(isEmptyStudy(studyOf(data, study.id)));
  const r = addCase(data, study.id);
  assert.equal(isEmptyStudy(studyOf(r.data, study.id)), false);
  // The view of one empty case of it looks empty, which is why the page asks the whole study.
  assert.ok(isEmptyStudy(caseStudy(studyOf(r.data, study.id), r.caseId)));
});

test("the reader: load cases read back as written; version 6 reads unchanged; each rule broken is refused in words", () => {
  const { data, id } = twoLoads();
  const r = addCase(data, id);
  const good = () => JSON.parse(JSON.stringify(r.data));
  assert.deepEqual(readTestLab(good()), r.data);
  // Version 6 data (no cases) reads unchanged as version 7.
  const v6 = { ...JSON.parse(JSON.stringify(data)), version: 6 };
  // (Its picks are given the one body it tests, which version 9 keeps.)
  assert.deepEqual(readTestLab(v6), { ...data, studies: data.studies.map((s) => mapFaces(s, (f) => ({ ...f, body: s.body!.ref }))) });
  const broken = (edit: (d: { studies: { cases?: unknown; loads: Record<string, unknown>[] }[]; version: number }) => void, words: RegExp) => {
    const d = good();
    edit(d);
    assert.throws(() => readTestLab(d), words);
  };
  broken((d) => (d.version = 6), /has load cases, which TestLab's data version 6 never held/);
  broken((d) => (d.studies[0].cases = [{ id: "case-5", name: "Case 1" }]), /not a list of two or more/);
  broken((d) => (d.studies[0].cases = "all"), /not a list of two or more/);
  broken((d) => ((d.studies[0].cases as { name: string }[])[1].name = "case 1"), /the name case 1 is used by two load cases/);
  broken((d) => ((d.studies[0].cases as { name: string }[])[1].name = " Case 2"), /starts or ends with a space/);
  broken((d) => ((d.studies[0].cases as { name: string }[])[1].name = ""), /Give the load case a name/);
  broken((d) => ((d.studies[0].cases as { name: unknown }[])[1].name = 7), /it has no name/);
  broken((d) => ((d.studies[0].cases as { name: string }[])[1].name = "x".repeat(MAX_CASE_NAME + 1)), /at most 40 letters/);
  broken((d) => ((d.studies[0].cases as { id: string }[])[1].id = "load-6"), /is not a load case's/);
  broken((d) => ((d.studies[0].cases as { id: string }[])[1].id = "case-5"), /the id case-5 is used twice/);
  broken((d) => ((d.studies[0].cases as { id: string }[])[1].id = "case-9"), /is not below the counter/);
  broken((d) => ((d.studies[0].cases as unknown[])[1] = null), /load case 2 is not an object/);
  broken((d) => delete d.studies[0].loads[1].case, /load 2 is in no load case of its study/);
  broken((d) => (d.studies[0].loads[0].case = "case-6x"), /load 1 is in no load case of its study/);
  broken((d) => delete d.studies[0].cases, /load 1 names a load case, but its study has none/);
  broken((d) => ((d.version = 6), delete d.studies[0].cases), /load 1 names a load case, but TestLab's data version 6 never held them/);
});

/** A plain model of a study's cases: each case's name and its loads' ids, in order; one case is the list of one, named null. */
type Model = { id: string | null; name: string | null; loads: string[] }[];

test("400 seeded runs of case edits against a plain model: the loads split exactly into the cases, every data reads back", () => {
  let seed = 0x5eed;
  const rand = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32);
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)];
  for (let run = 0; run < 400; run++) {
    let { data, study } = addStudy(emptyTestLab(), body);
    const id = study.id;
    let model: Model = [{ id: null, name: null, loads: [] }];
    let shown: string | null = null;
    for (let step = 0; step < 25; step++) {
      const s = studyOf(data, id);
      const op = pick(["case", "case", "load", "load", "load", "drop", "unload", "rename", "show"] as const);
      const at = `run ${run} step ${step} ${op}`;
      if (op === "case") {
        const first = `case-${data.nextId}`; // a study with one case gets two: the first id for Case 1, the next for the new one
        const r = addCase(data, id);
        if (model.length === 1) model = [{ id: first, name: "Case 1", loads: model[0].loads }, { id: r.caseId, name: "Case 2", loads: [] }];
        else {
          const names = new Set(model.map((c) => c.name!.toLowerCase()));
          let n = model.length + 1;
          while (names.has(`case ${n}`)) n++;
          model.push({ id: r.caseId, name: `Case ${n}`, loads: [] });
        }
        data = r.data;
        shown = r.caseId;
      } else if (op === "load") {
        const c = s.cases === undefined ? null : (shownCaseOf(s, shown)?.id ?? null);
        const r = addLoad(data, id, c ?? undefined);
        model.find((m) => m.id === c)!.loads.push(r.load.id);
        data = r.data;
      } else if (op === "unload" && s.loads.length > 0) {
        const l = pick(s.loads);
        data = removeLoad(data, id, l.id);
        for (const m of model) m.loads = m.loads.filter((x) => x !== l.id);
      } else if (op === "drop" && s.cases !== undefined) {
        const c = pick(s.cases);
        data = removeCase(data, id, c.id);
        model = model.filter((m) => m.id !== c.id);
        if (model.length === 1) model = [{ id: null, name: null, loads: model[0].loads }];
      } else if (op === "rename" && s.cases !== undefined) {
        const c = pick(s.cases);
        const name = pick(["Books on it", "books on it", "Leans", " Wind ", "", "Case 2", "x".repeat(MAX_CASE_NAME + 1)]);
        const r = renameCase(data, id, c.id, name);
        const clash = model.some((m) => m.id !== c.id && m.name!.toLowerCase() === name.trim().toLowerCase());
        const ok = name.trim() !== "" && name.trim().length <= MAX_CASE_NAME && !clash;
        assert.equal("data" in r, ok, `${at} "${name}"`);
        if ("data" in r) {
          data = r.data;
          model.find((m) => m.id === c.id)!.name = name.trim();
        }
      } else if (op === "show" && s.cases !== undefined) shown = pick([...s.cases.map((c) => c.id), "case-gone"]);
      // The study against the model: its cases, their names, each case's loads in order, and nothing else.
      const now = studyOf(data, id);
      if (model.length === 1) {
        assert.equal(now.cases, undefined, at);
        assert.deepEqual(now.loads.map((l) => l.id), model[0].loads, at);
        assert.ok(now.loads.every((l) => !("case" in l)), at);
        assert.equal(caseStudy(now, null), now, at);
      } else {
        assert.deepEqual(now.cases, model.map((m) => ({ id: m.id, name: m.name })), at);
        const views = model.map((m) => caseStudy(now, m.id));
        for (const [k, v] of views.entries()) {
          assert.deepEqual(v.loads.map((l) => l.id), model[k].loads, at);
          assert.equal("cases" in v, false, at);
          assert.ok(v.loads.every((l) => !("case" in l)), at);
          // A case alone is a study of its own that reads back as written.
          assert.deepEqual(roundTrip({ ...data, studies: [v] }).studies[0], v, at);
        }
        // Every load is in exactly one case.
        assert.equal(views.reduce((n, v) => n + v.loads.length, 0), now.loads.length, at);
        assert.equal(shownCaseOf(now, shown)?.id, model.some((m) => m.id === shown) ? shown : model[0].id, at);
      }
      assert.deepEqual(roundTrip(data), data, at);
    }
  }
});

test("a Run's file holds the study as run: its shown case alone, which reads back; a study with one case is kept as it is", () => {
  const { data, id } = twoLoads();
  const r = addCase(data, id);
  const c = addLoad(r.data, id, r.caseId);
  const record: PartRecord = { kernel: { version: "0" }, project: { workspaces: { simulate: c.data } }, studyId: id, part: { step: null, stepRefused: "no", faces: [] } };
  const run = caseStudy(studyOf(c.data, id), r.caseId);
  const got = asRun(record, run);
  const studies = readTestLab((got.project as { workspaces: { simulate: unknown } }).workspaces.simulate).studies;
  assert.deepEqual(studies, [run]);
  assert.deepEqual(record.project, { workspaces: { simulate: c.data } }, "the record it was given is not changed");
  // One case: the file's project is the study as kept.
  const one = asRun({ ...record, project: { workspaces: { simulate: data } } }, studyOf(data, id));
  assert.deepEqual(one.project, { workspaces: { simulate: data } });
  // Another study's id, or a project with no such study: the record as it is.
  assert.equal(asRun(record, { ...run, id: "study-99" }), record);
  const none = { ...record, project: null };
  assert.equal(asRun(none, run), none);
});

// ---- Over the page: a stand-in Design with one six-faced body (as phone-steps.test.ts's) ----

const IDS = ["top", "side1", "side2", "side3", "bottom", "back"] as const;
const LABELS = ["Top face", "Side face", "Side face", "Side face", "Bottom face", "Back face"];

function bodyMesh(n: number): DisplayMesh {
  const positions: number[] = [];
  const indices: number[] = [];
  const faces: number[] = [];
  for (let i = 0; i < n; i++) {
    positions.push(i, 0, 0, i + 1, 0, 0, i, 1, 0);
    indices.push(3 * i, 3 * i + 1, 3 * i + 2);
    faces.push(i);
  }
  return { positions, normals: positions.map((_, k) => (k % 3 === 2 ? 1 : 0)), indices, triangle_faces: faces, edge_lines: [], edge_line_edges: [] };
}

async function page() {
  const { Window } = await import("happy-dom");
  const win = new Window({ width: 1280, height: 800 });
  const doc = win.document as unknown as Document;
  const el = () => doc.createElement("div") as unknown as HTMLElement;
  const viewport = { element: el(), showSelection: () => {}, onPick: null as ((p: ViewportPick) => void) | null, pickWants: null as unknown, showBody: () => {}, showColourMap: () => {}, showPins: () => {}, showAimArrows: () => {}, fit: () => null, fitSelection: () => null, lookAtFace: () => null, setOverlay: () => {}, clearOverlay: () => {} };
  const registry = new RepresentationRegistry();
  registry.registerLister("design", () => [{ type: "design.feature", id: "feature-1", label: "Body 1", ref: { kind: "body", id: "body:feature-1" as StableId } as BodyReference }]);
  registry.registerFaceFinder("design", async (_project, b, refs) => {
    const faces = IDS.map((n) => ({ kind: "face", id: `${b.id}/${n}` as StableId }) as FaceReference);
    const found = refs.map((r): FaceFound => {
      const i = faces.findIndex((f) => f.id === r.id);
      return i >= 0 ? { status: "found", face: i } : { status: "gone", why: "the last edit took it off the body" };
    });
    return { mesh: bodyMesh(IDS.length), faces, labels: LABELS, found, inputs: ["feature-1"] };
  });
  const graph = new DependencyGraph();
  graph.set({ id: "feature-1", label: "Box 1", workspace: "design", cost: "cheap" });
  const steps: string[] = [];
  const project = emptyProject();
  const ctx = { project, projectChanged: (label?: string) => void steps.push(label ?? "Edit"), graph, history: quietHistory(), changeNotes: new ChangeNotes(), toolbar: el(), browser: el(), properties: el(), viewport, representations: registry, kernel: {} } as unknown as WorkspaceContext;
  const q = <T extends Element = HTMLElement>(sel: string) => ctx.properties.querySelector(sel) as unknown as T | null;
  const all = (sel: string) => [...ctx.properties.querySelectorAll(sel)] as unknown as HTMLElement[];
  const settle = async () => {
    for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
  };
  const click = async (sel: string) => {
    const b = q<HTMLButtonElement>(sel);
    if (b === null) throw new Error(`no ${sel} on the page: ${ctx.properties.textContent}`);
    b.click();
    await settle();
  };
  const tap = async (f: number) => {
    viewport.onPick!({ face: f, shift: false });
    await settle();
  };
  const study = () => readTestLab(project.workspaces.simulate).studies.find((s) => s.kind === "static") as Study;
  const mounted = mountTestLabPage(ctx);
  await mounted.ready;
  byHand(ctx.properties);
  await settle();
  return { win, ctx, q, all, click, tap, settle, steps, study, viewport };
}

test("the page: Add a load case, each case its own loads and heading, a load added to the case shown, rename and remove", async () => {
  const p = await page();
  // One case: no case buttons, and Add a load case only once there is a load.
  assert.equal(p.q(".testlab-cases"), null);
  assert.equal(p.q("[data-testlab=add-case]"), null);
  await p.click("[data-testlab=add-load]");
  await p.tap(0);
  assert.equal(p.study().loads.length, 1);
  assert.equal(p.q("[data-testlab=add-case]")?.textContent, "Add a load case");
  await p.click("[data-testlab=add-case]");
  assert.equal(p.steps.at(-1), "Add a load case");
  // Two cases, Case 2 shown (empty), and the heading says which.
  const pressed = () => p.all(".testlab-case").map((b) => `${b.textContent}${b.getAttribute("aria-pressed") === "true" ? "*" : ""}`);
  assert.deepEqual(pressed(), ["Case 1", "Case 2*"]);
  assert.equal(p.q("h2")?.textContent, "Strength test: Case 2");
  assert.equal(p.all(".testlab-page-load").length + p.all("[data-testlab=remove-load]").length, 0);
  assert.equal(p.q("[data-testlab=add-case]")?.textContent, "Add another load case");
  // Its Run problems name the case.
  assert.match(p.ctx.properties.textContent ?? "", /Case 2 pushes on nothing yet: add a load to it, or remove the case\./);
  // Add load goes in Case 2; Case 1's load stays in Case 1.
  await p.click("[data-testlab=add-load]");
  await p.tap(1);
  const s = p.study();
  assert.deepEqual(s.loads.map((l) => [l.case, l.faces.map((f) => f.ref.id)]), [[s.cases![0].id, ["body:feature-1/top"]], [s.cases![1].id, ["body:feature-1/side1"]]]);
  // Showing Case 1: its load alone, the heading changes; it is not an undo step (nothing kept changes).
  const n = p.steps.length;
  await p.click(`[data-case=${s.cases![0].id}]`);
  assert.deepEqual(pressed(), ["Case 1*", "Case 2"]);
  assert.equal(p.q("h2")?.textContent, "Strength test: Case 1");
  assert.equal(p.steps.length, n);
  assert.doesNotMatch(p.ctx.properties.textContent ?? "", /pushes on nothing/);
  // Rename: one undo step; a clash is refused in words and stores nothing.
  const name = p.q<HTMLInputElement>("[data-testlab=case-name]")!;
  name.value = "Books on it";
  name.dispatchEvent(new p.win.Event("change") as unknown as Event);
  await p.settle();
  assert.equal(p.steps.at(-1), "Rename load case");
  assert.equal(p.study().cases![0].name, "Books on it");
  await p.click(`[data-case=${s.cases![1].id}]`);
  const name2 = p.q<HTMLInputElement>("[data-testlab=case-name]")!;
  name2.value = "books on it";
  name2.dispatchEvent(new p.win.Event("change") as unknown as Event);
  await p.settle();
  assert.equal(p.q(".testlab-case-refused")?.textContent, "Another load case is called “books on it” already: give this one its own name.");
  assert.equal(p.study().cases![1].name, "Case 2");
  // Remove Case 2: one case again, its load gone, Case 1's load the study's only one, no case buttons.
  await p.click("[data-testlab=remove-case]");
  assert.equal(p.steps.at(-1), "Remove load case Case 2");
  assert.equal(p.study().cases, undefined);
  assert.deepEqual(p.study().loads.map((l) => l.faces.map((f) => f.ref.id)), [["body:feature-1/top"]]);
  assert.equal(p.q(".testlab-cases"), null);
  assert.equal(p.q("h2")?.textContent, "Strength test");
});
