// H5j2: every load case run and compared. Worst-first order by hand and against a plain model over seeded lists; Run
// all's problems said once each and naming the case; the phone's Pushed line; and the page over a stand-in Design and
// kernel: Run all tests each case alone on one lent body, results kept by case (shown again when the case is), the
// worst shown first, Cancel between cases, a refusal part way, any edit or an out-of-date design dropping them all.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ChangeNotes,
  DependencyGraph,
  emptyProject,
  RepresentationRegistry,
  type BodyReference,
  type DisplayMesh,
  type FaceFound,
  type FaceReference,
  type StableId,
  type StressTest,
  type StressTestResult,
  type ViewportPick,
  type WorkspaceContext,
} from "@fission/core";
import { allCasesProblems, caseStage, partWords, worstCase, worstFirst, type CaseVerdict } from "../src/cases-run.ts";
import { sentence } from "../src/sentence.ts";
import { mountTestLabPage, studyNode } from "../src/index.ts";
import { pushedSummary } from "../src/phone-steps.ts";
import type { Result } from "../src/results.ts";
import { addCase, addLoad, addStudy, emptyTestLab, readTestLab, setLoad, setMaterial, studyOf, toggleHeld, togglePushed, type HeldFace, type Study, type TestLabData } from "../src/study.ts";
import { quietHistory } from "./quiet-history.ts";

/** A result whose only number read here is its safety factor (null: nothing stressed). */
const r = (factor: number | null): Result => ({ answer: { safetyFactor: factor } }) as unknown as Result;
const v = (id: string, factor: number | null | "none"): CaseVerdict => ({ id, name: id.toUpperCase(), result: factor === "none" ? null : r(factor) });

test("by hand: worst first is the lowest safety factor first, nothing stressed after every number, ties and not run in case order", () => {
  const list = [v("a", 3), v("b", 0.8), v("c", null), v("d", "none"), v("e", 1.5), v("f", 0.8), v("g", "none"), v("h", 1e6)];
  assert.deepEqual(worstFirst(list).map((c) => c.id), ["b", "f", "e", "a", "h", "c", "d", "g"]);
  assert.equal(worstCase(list)?.id, "b");
  // The list given is left as it was.
  assert.deepEqual(list.map((c) => c.id), ["a", "b", "c", "d", "e", "f", "g", "h"]);
  // None run: no worst, and the order is the cases' own.
  assert.equal(worstCase([v("a", "none"), v("b", "none")]), null);
  assert.deepEqual(worstFirst([v("a", "none"), v("b", "none")]).map((c) => c.id), ["a", "b"]);
  assert.equal(worstCase([]), null);
  // Nothing stressed anywhere: the first case is the "worst" (every one is as good).
  assert.equal(worstCase([v("a", null), v("b", null)])?.id, "a");
  // A failing case beats one only just holding, which beats a safe one.
  assert.deepEqual(worstFirst([v("safe", 2), v("just", 1), v("fails", 0.99)]).map((c) => c.id), ["fails", "just", "safe"]);
});

/** A tiny seeded random (mulberry32), so a failing seed can be run again. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test("500 seeded lists against a plain model: run cases by factor then case order, then not run in order", () => {
  for (let seed = 1; seed <= 500; seed++) {
    const rand = rng(seed);
    const n = Math.floor(rand() * 9);
    // Few distinct factors so ties are common; some nothing-stressed, some not run.
    const pool = [0.25, 0.999, 1, 1.5, 2, 2, 40, null];
    const list: CaseVerdict[] = Array.from({ length: n }, (_, i) => {
      const x = rand();
      return v(`c${i}`, x < 0.2 ? "none" : pool[Math.floor(rand() * pool.length)]);
    });
    // The model: by brute force, the first left each time is the one no other left goes before.
    const before = (a: number, b: number) => {
      const fa = list[a].result, fb = list[b].result;
      if (fa === null || fb === null) return fa !== null && fb === null ? true : fa === null && fb === null ? a < b : false;
      const ka = fa.answer.safetyFactor ?? Infinity, kb = fb.answer.safetyFactor ?? Infinity;
      return ka < kb || (ka === kb && a < b);
    };
    const left = list.map((_, i) => i);
    const model: string[] = [];
    while (left.length > 0) {
      const k = left.findIndex((a) => left.every((b) => a === b || before(a, b)));
      assert.ok(k >= 0, `seed ${seed}: the model found no first`);
      model.push(list[left[k]].id);
      left.splice(k, 1);
    }
    const got = worstFirst(list);
    assert.deepEqual(got.map((c) => c.id), model, `seed ${seed}`);
    assert.equal(new Set(got).size, n, `seed ${seed}: every case once`);
    const run = list.filter((c) => c.result !== null);
    assert.equal(worstCase(list)?.id ?? null, run.length === 0 ? null : model[0], `seed ${seed}`);
  }
});

const body = { ref: { kind: "body" as const, id: "body:feature-1" as StableId }, label: "Body 1" };
const face = (name: string): HeldFace => ({ ref: { kind: "face", id: `body:feature-1/${name}` as StableId }, label: name });
const IDS = ["top", "side1", "side2", "bottom"] as const;

/** A study held on its bottom, PLA, with `cases` load cases: case k pushes `amounts[k]` N down on the top (none: no load). */
function withCases(amounts: (number | null)[]): { data: TestLabData; id: string } {
  let { data, study } = addStudy(emptyTestLab(), body);
  data = setMaterial(data, study.id, "pla");
  data = toggleHeld(data, study.id, studyOf(data, study.id).fixtures[0].id, face("bottom"));
  const first = addLoad(data, study.id);
  data = togglePushed(first.data, study.id, first.load.id, face("top"));
  const set = setLoad(data, study.id, first.load.id, { amount: amounts[0] ?? 1, direction: "down" });
  if ("refused" in set) throw new Error(set.refused);
  data = set.data;
  if (amounts.length < 2) return { data, id: study.id };
  data = addCase(data, study.id).data; // Case 1 keeps the load, Case 2 is empty
  for (let k = 2; k < amounts.length; k++) data = addCase(data, study.id).data;
  const cases = studyOf(data, study.id).cases!;
  for (let k = 1; k < amounts.length; k++) {
    if (amounts[k] === null) continue;
    const a = addLoad(data, study.id, cases[k].id);
    data = togglePushed(a.data, study.id, a.load.id, face(k % 2 === 0 ? "top" : "side1"));
    const s = setLoad(data, study.id, a.load.id, { amount: amounts[k]!, direction: "down" });
    if ("refused" in s) throw new Error(s.refused);
    data = s.data;
  }
  return { data, id: study.id };
}

test("by hand: Run all's problems name each case with no load, and the whole study's are said once", () => {
  const { data, id } = withCases([10, null, 5, null]);
  const s = studyOf(data, id);
  const names = s.cases!.map((c) => c.name);
  assert.deepEqual(allCasesProblems(s, []), [`${names[1]} pushes on nothing yet: add a load to it, or remove the case.`, `${names[3]} pushes on nothing yet: add a load to it, or remove the case.`]);
  // A face lost is the study's: said once, not once a case.
  const lost = ["Hold 1 lost its face bottom: the last edit took it off the body."];
  assert.equal(allCasesProblems(s, lost).filter((p) => p === lost[0]).length, 1);
  // Nothing held: said once.
  const unheld = { ...s, fixtures: s.fixtures.map((f) => ({ ...f, faces: [] })) } as Study;
  assert.equal(allCasesProblems(unheld, []).filter((p) => p.startsWith("Pick at least one face to hold")).length, 1);
  // Ready: nothing.
  const ok = studyOf(withCases([10, 20, 5]).data, id);
  assert.deepEqual(allCasesProblems(ok, []), []);
  // One case: the study's own problems.
  assert.deepEqual(allCasesProblems(studyOf(withCases([10]).data, id), []), []);
});

test("by hand: the words for progress, a part run and the phone's Pushed line", () => {
  assert.equal(caseStage("Books on it", 1, 3), "Books on it (2 of 3): ");
  assert.equal(caseStage("A", 1_233, 1_234), "A (1,234 of 1,234): ");
  assert.equal(partWords(0, 3), "No case was worked out.");
  assert.equal(sentence("it broke"), "it broke.");
  assert.equal(sentence("it broke. "), "it broke.");
  assert.equal(sentence("Too big?"), "Too big?");
  assert.equal(partWords(1, 3), "1 of 3 cases was worked out: the rest are not run.");
  assert.equal(partWords(2, 3), "2 of 3 cases were worked out: the rest are not run.");
  assert.equal(pushedSummary([1, 2]), "2 loads on 3 faces");
  assert.equal(pushedSummary([]), "No load yet");
  assert.equal(pushedSummary([1], { shown: "Books", count: 2 }), "Books: 1 load on 1 face (2 load cases)");
  assert.equal(pushedSummary([], { shown: "Case 2", count: 3 }), "Case 2: no load yet (3 load cases)");
});

function bodyMesh(n: number): DisplayMesh {
  const positions: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i < n; i++) {
    positions.push(i, 0, 0, i + 1, 0, 0, i, 1, 0);
    indices.push(3 * i, 3 * i + 1, 3 * i + 2);
  }
  return { positions, normals: positions.map((_, k) => (k % 3 === 2 ? 1 : 0)), indices, triangle_faces: Array.from({ length: n }, (_, i) => i), edge_lines: [], edge_line_edges: [] };
}

/** A stand-in answer: the biggest stress is the loads' total force (MPa), so the safety factor is strength / total. */
function answerOf(t: StressTest): StressTestResult {
  const applied: [number, number, number] = [0, 0, 0];
  for (const l of t.loads) if ("force" in l) l.force.forEach((x, k) => (applied[k] += x));
  const stress = Math.hypot(...applied);
  return {
    points: [0, 0, 0, 1, 0, 0, 0, 1, 0],
    triangles: [0, 1, 2],
    triangleFaces: [0],
    displacement: [stress / 1000, 0, 0, 0, 0, 0, 0, 0, 0],
    vonMises: [stress, stress / 2, 0],
    maxDisplacement: stress / 1000,
    maxDisplacementAt: [0, 0, 0],
    maxVonMises: stress,
    maxVonMisesAt: [0, 0, 0],
    maxPrincipal: stress,
    maxPrincipalAt: [0, 0, 0],
    safetyFactor: stress === 0 ? null : t.strength / stress,
    applied,
    reaction: [-applied[0], -applied[1], -applied[2]],
    size: 0.5,
    nodes: 10,
    elements: 1,
    worstQuality: 0.8,
    method: "direct",
    iterations: 1,
    relativeResidual: 1e-14,
  };
}

async function page(data: TestLabData) {
  const { Window } = await import("happy-dom");
  const win = new Window({ width: 1280, height: 800 });
  const doc = win.document as unknown as Document;
  const el = () => doc.createElement("div") as unknown as HTMLElement;
  const shown: DisplayMesh[] = [];
  const viewport = { element: el(), showSelection: () => {}, onPick: null as ((p: ViewportPick) => void) | null, pickWants: null as unknown, showBody: (m: DisplayMesh) => void shown.push(m), showColourMap: () => {}, showPins: () => {}, showAimArrows: () => {}, fit: () => null, fitSelection: () => null, lookAtFace: () => null, setOverlay: () => {}, clearOverlay: () => {} };
  const registry = new RepresentationRegistry();
  registry.registerLister("design", () => [{ type: "design.feature", id: "feature-1", label: "Body 1", ref: { kind: "body", id: "body:feature-1" as StableId } as BodyReference }]);
  registry.registerFaceFinder("design", async (_project, b, refs) => {
    const faces = IDS.map((n) => ({ kind: "face", id: `${b.id}/${n}` as StableId }) as FaceReference);
    const found = refs.map((r): FaceFound => {
      const i = faces.findIndex((f) => f.id === r.id);
      return i >= 0 ? { status: "found", face: i } : { status: "gone", why: "the last edit took it off the body" };
    });
    return { mesh: bodyMesh(IDS.length), faces, labels: IDS.map((n) => `${n} face`), found, inputs: ["feature-1"] };
  });
  const lending = { out: 0, lent: 0 };
  registry.registerBodyLender("design", async (project, b, refs, use) => {
    const faces = await registry.facesOf("design", project, b, refs);
    lending.out++;
    lending.lent++;
    try {
      return await use({ handle: 71, faces });
    } finally {
      lending.out--;
    }
  });
  const kernel = {
    tests: [] as StressTest[],
    /** Answers `stress_test` with this (an Error thrown) when it gives one for the test's number (from 0). */
    refuse: null as ((n: number) => Error | null) | null,
    hold: false,
    release: null as (() => void) | null,
    stopped: 0,
    call: async (op: string, _body: number, t: StressTest) => {
      if (op !== "stress_test") throw new Error(`unexpected kernel call ${op}`);
      const n = kernel.tests.push(t) - 1;
      if (kernel.hold) await new Promise<void>((res) => (kernel.release = res));
      const no = kernel.refuse?.(n) ?? null;
      if (no) throw no;
      return answerOf(t);
    },
    onTestProgress: () => () => {},
    stopTesting: () => {
      kernel.stopped++;
      return false;
    },
  };
  const graph = new DependencyGraph();
  graph.set({ id: "feature-1", label: "Box 1", workspace: "design", cost: "cheap" });
  const steps: string[] = [];
  const project = emptyProject();
  project.workspaces.simulate = data;
  const ctx = { project, projectChanged: (label?: string) => void steps.push(label ?? "Edit"), graph, history: quietHistory(), changeNotes: new ChangeNotes(), toolbar: el(), browser: el(), properties: el(), viewport, representations: registry, kernel } as unknown as WorkspaceContext;
  const q = <T extends Element = HTMLElement>(sel: string) => ctx.properties.querySelector(sel) as unknown as T | null;
  const all = (sel: string) => [...ctx.properties.querySelectorAll(sel)] as unknown as HTMLElement[];
  const settle = async () => {
    for (let i = 0; i < 8; i++) await new Promise((res) => setTimeout(res, 0));
  };
  const click = async (sel: string) => {
    const b = q<HTMLButtonElement>(sel);
    if (b === null) throw new Error(`no ${sel} on the page: ${ctx.properties.textContent}`);
    b.click();
    await settle();
  };
  const study = () => readTestLab(project.workspaces.simulate).studies.find((s) => s.kind === "static") as Study;
  const mounted = mountTestLabPage(ctx);
  await mounted.ready;
  await settle();
  /** The verdict list, top to bottom: "name|word|factor" with "*" on the case shown. */
  const verdicts = () =>
    all(".testlab-case-verdict").map((b) => `${[...b.children].map((c) => c.textContent).join("|")}${b.getAttribute("aria-pressed") === "true" ? "*" : ""}`);
  const factor = () => q(".testlab-results-factor-value")?.textContent ?? null;
  const heading = () => q("h2")?.textContent ?? "";
  const status = () => q(".testlab-page-status")?.textContent ?? "";
  return { win, ctx, q, all, click, settle, steps, study, kernel, lending, graph, verdicts, factor, heading, status, shown, mounted };
}

// PLA's strength is 35 MPa (stand-in stress = total N), so 10 N gives 3.5, 40 N 0.875, 20 N 1.75.
test("the page: Run all tests each case alone on one lent body, lists them worst first and shows the worst; a tap shows another's own", async () => {
  const p = await page(withCases([10, 40, 20]).data);
  const cases = p.study().cases!;
  // Before any run: Run all beside Run, and no list.
  assert.equal(p.q("[data-testlab=run-all]")?.textContent, "Run all cases");
  assert.equal(p.q(".testlab-case-verdicts"), null);
  await p.click("[data-testlab=run-all]");
  // Three tests, each with its own case's loads only, on one lent body.
  assert.equal(p.kernel.tests.length, 3);
  assert.deepEqual(p.kernel.tests.map((t) => t.loads.map((l) => ("force" in l ? l.force[2] : NaN))), [[-10], [-40], [-20]]);
  assert.deepEqual(p.kernel.tests.map((t) => t.held), [[3], [3], [3]]);
  assert.deepEqual(p.kernel.tests.map((t) => t.loads.map((l) => l.faces)), [[[0]], [[1]], [[0]]]);
  assert.equal(p.lending.lent, 1, "one body lent for every case");
  assert.equal(p.lending.out, 0);
  // Worst first: Case 2 (0.8, would break), Case 3 (1.6), Case 1 (3.2); the worst shown in the panel and heading.
  assert.deepEqual(p.verdicts(), ["Case 2|Would break|Safety factor 0.875*", "Case 3|Holds, just|Safety factor 1.75", "Case 1|Holds|Safety factor 3.5"]);
  assert.equal(p.heading(), "Strength test: Case 2");
  assert.equal(p.factor(), "0.875");
  assert.equal(p.q(".testlab-page-state")?.textContent, "Up to date with the design.");
  assert.equal(p.status(), "");
  assert.equal(p.steps.length, 0, "running stores nothing: no undo step");
  // Tap Case 1 in the list: its own result, no new test.
  await p.click(`.testlab-case-verdict[data-case=${cases[0].id}]`);
  assert.equal(p.heading(), "Strength test: Case 1");
  assert.equal(p.factor(), "3.5");
  assert.equal(p.kernel.tests.length, 3);
  assert.deepEqual(p.verdicts().map((x) => x.endsWith("*")), [false, false, true]);
  assert.equal(p.q(".testlab-page-state")?.textContent, "Up to date with the design.");
  // The case buttons above the loads show it too, with its result.
  await p.click(`.testlab-case[data-case=${cases[2].id}]`);
  assert.equal(p.factor(), "1.75");
  // Run (this case only) again: one test, the list keeps the others.
  await p.click("[data-testlab=run]");
  assert.equal(p.kernel.tests.length, 4);
  assert.deepEqual(p.kernel.tests[3].loads.map((l) => ("force" in l ? l.force[2] : NaN)), [-20]);
  assert.equal(p.verdicts().length, 3);
  assert.equal(p.verdicts().filter((x) => x.includes("Not run")).length, 0);
  // Any edit (here a rename) drops every case's answer, the cases not shown too.
  const name = p.q<HTMLInputElement>("[data-testlab=case-name]")!;
  name.value = "Books";
  name.dispatchEvent(new p.win.Event("change") as unknown as Event);
  await p.settle();
  assert.equal(p.q(".testlab-case-verdicts"), null);
  for (const c of cases) {
    await p.click(`.testlab-case[data-case=${c.id}]`);
    assert.equal(p.factor(), null, c.name);
    assert.equal(p.q(".testlab-page-state")?.textContent, "Changed since the last run: run it again to see the new result.");
  }
});

test("the page: one case run shows the others as not run; any edit drops every case's result", async () => {
  const p = await page(withCases([10, 40]).data);
  const cases = p.study().cases!;
  // Case 2 is shown first after Add a load case? Here the page opens on the first case.
  assert.equal(p.heading(), "Strength test: Case 1");
  await p.click("[data-testlab=run]");
  assert.deepEqual(p.verdicts(), ["Case 1|Holds|Safety factor 3.5*", "Case 2|Not run yet"]);
  assert.match(p.q(".testlab-case-verdicts-words")!.textContent!, /^1 not run yet, so the worst may be it: press Run all cases\.$/);
  // Case 2 has no result yet: Not run yet, and the list stays.
  await p.click(`.testlab-case-verdict[data-case=${cases[1].id}]`);
  assert.equal(p.factor(), null);
  assert.equal(p.q(".testlab-page-state")?.textContent, "Not run yet.");
  assert.deepEqual(p.verdicts(), ["Case 1|Holds|Safety factor 3.5", "Case 2|Not run yet*"]);
  // Back on Case 1: its result again.
  await p.click(`.testlab-case-verdict[data-case=${cases[0].id}]`);
  assert.equal(p.factor(), "3.5");
  // An edit (rename a case: one undo step) drops them all, as Run's result is dropped by any edit today.
  const name = p.q<HTMLInputElement>("[data-testlab=case-name]")!;
  name.value = "Books";
  name.dispatchEvent(new p.win.Event("change") as unknown as Event);
  await p.settle();
  assert.equal(p.steps.at(-1), "Rename load case");
  assert.equal(p.factor(), null);
  assert.equal(p.q(".testlab-case-verdicts"), null);
  await p.click(`.testlab-case[data-case=${cases[1].id}]`);
  assert.equal(p.factor(), null);
});

test("the page: a case with no load stops Run all in words naming it, before anything is lent or tested", async () => {
  const p = await page(withCases([10, null, 5]).data);
  const names = p.study().cases!.map((c) => c.name);
  await p.click("[data-testlab=run-all]");
  assert.equal(p.kernel.tests.length, 0);
  assert.equal(p.lending.lent, 0);
  assert.match(p.status(), /^Not run: fix what is said below first\./);
  assert.match(p.status(), new RegExp(`${names[1]} pushes on nothing yet: add a load to it, or remove the case\\.`));
  assert.equal(p.q(".testlab-case-verdicts"), null);
});

test("the page: Cancel stops between cases and keeps the ones worked out; a refusal part way keeps those before it", async () => {
  const p = await page(withCases([10, 40, 20]).data);
  p.kernel.hold = true;
  p.q<HTMLButtonElement>("[data-testlab=run-all]")!.click();
  await p.settle();
  assert.equal(p.kernel.tests.length, 1);
  assert.match(p.q(".testlab-page-progress .progress-bar-words")!.textContent!, /^Case 1 \(1 of 3\): /);
  // Three cases of 4 steps each: the first case getting ready is step 1 of 12.
  assert.equal(p.q(".testlab-page-progress [role=progressbar]")!.getAttribute("aria-valuenow"), "0");
  // Run, Run all and the case buttons are off while it works.
  assert.equal(p.q("[data-testlab=run-all]"), null);
  p.kernel.release!();
  await p.settle();
  assert.equal(p.kernel.tests.length, 2);
  assert.match(p.q(".testlab-page-progress .progress-bar-words")!.textContent!, /^Case 2 \(2 of 3\): /);
  // Case 1's 4 steps done: 4 of 12 = 33 %, case 2 getting ready is step 5 of 12.
  assert.equal(p.q(".testlab-page-progress [role=progressbar]")!.getAttribute("aria-valuenow"), "33");
  assert.match(p.q(".testlab-page-progress [role=progressbar]")!.getAttribute("aria-valuetext")!, /^Step 5 of 12: Case 2 \(2 of 3\): /);
  await p.click("[data-testlab=cancel]");
  assert.equal(p.kernel.stopped, 1);
  p.kernel.hold = false;
  p.kernel.release!(); // the stand-in answers anyway: Cancel wins, that answer is not kept
  await p.settle();
  assert.equal(p.kernel.tests.length, 2, "no third case after Cancel");
  assert.equal(p.status(), "Stopped: 1 of 3 cases was worked out: the rest are not run.");
  assert.deepEqual(p.verdicts(), ["Case 1|Holds|Safety factor 3.5*", "Case 2|Not run yet", "Case 3|Not run yet"]);
  assert.equal(p.lending.out, 0);

  // A kernel refusal on the third case: the first two kept, the refusal said naming the case.
  const q = await page(withCases([10, 40, 20]).data);
  q.kernel.refuse = (n) => (n === 2 ? new Error("the mesh came out wrong") : null);
  await q.click("[data-testlab=run-all]");
  assert.equal(q.kernel.tests.length, 3);
  assert.equal(q.status(), "Not run: Case 3: the mesh came out wrong. 2 of 3 cases were worked out: the rest are not run.");
  assert.deepEqual(q.verdicts(), ["Case 2|Would break|Safety factor 0.875*", "Case 1|Holds|Safety factor 3.5", "Case 3|Not run yet"]);
});

test("the page: after the design changes, a Run of one case drops the other cases' old answers; Run all marks all fresh", async () => {
  const p = await page(withCases([10, 40]).data);
  const cases = p.study().cases!;
  await p.click("[data-testlab=run-all]");
  assert.equal(p.verdicts().length, 2);
  p.graph.changed("feature-1");
  await p.settle();
  assert.equal(p.graph.isStale(studyNode(p.study().id)), true);
  assert.equal(p.q(".testlab-case-verdicts")?.getAttribute("data-stale"), "true");
  assert.equal(p.q(".testlab-case-verdicts-words")?.textContent, "Out of date: the design changed since these were run.");
  // Run the shown case (Case 2, the worst) alone: Case 1's old answer is not kept as if up to date.
  assert.equal(p.heading(), "Strength test: Case 2");
  await p.click("[data-testlab=run]");
  assert.deepEqual(p.verdicts(), ["Case 2|Would break|Safety factor 0.875*", "Case 1|Not run yet"]);
  assert.equal(p.q(".testlab-case-verdicts")?.getAttribute("data-stale"), "false");
  await p.click(`.testlab-case-verdict[data-case=${cases[0].id}]`);
  assert.equal(p.factor(), null);
  // Run all again after another change: both fresh.
  p.graph.changed("feature-1");
  await p.settle();
  await p.click("[data-testlab=run-all]");
  assert.equal(p.graph.isStale(studyNode(p.study().id)), false);
  assert.deepEqual(p.verdicts(), ["Case 2|Would break|Safety factor 0.875*", "Case 1|Holds|Safety factor 3.5"]);
});

test("the page: a study with one case has no Run all and no list", async () => {
  const p = await page(withCases([10]).data);
  assert.equal(p.q("[data-testlab=run-all]"), null);
  await p.click("[data-testlab=run]");
  assert.equal(p.factor(), "3.5");
  assert.equal(p.q(".testlab-case-verdicts"), null);
});

test("the page: a feature added in Design while Run all cases works leaves the cases out of date, never up to date (bug-reports #33, A4-2)", async () => {
  const p = await page(withCases([10, 40]).data);
  p.ctx.project.workspaces.design = { timeline: { features: [{ id: "feature-1" }] } };
  p.kernel.hold = true;
  const running = p.click("[data-testlab=run-all]");
  for (let i = 0; i < 4; i++) await p.settle();
  (p.ctx.project.workspaces.design as { timeline: { features: object[] } }).timeline.features.push({ id: "feature-2" });
  p.kernel.hold = false;
  p.kernel.release!();
  await running;
  for (let i = 0; i < 4; i++) await p.settle();
  assert.equal(p.verdicts().length, 2, "both answers are kept");
  assert.equal(p.graph.isStale(studyNode(p.study().id)), true);
  assert.equal(p.q(".testlab-case-verdicts-words")?.textContent, "Out of date: the design changed since these were run.");
});
