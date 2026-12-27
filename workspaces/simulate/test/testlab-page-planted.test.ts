// Bodies joined for a test, end to end over a stand-in Design and kernel (join.ts `withJoined` and `joinedNow`, and
// page.ts's four runs on a joined part: Run, Run all cases, Check the mesh, a heat Run). join.test.ts works the pure
// parts by hand; here the stand-in kernel really joins what it is handed, so a body borrowed twice, one left out, or a
// test sent to a body alone gives another part than the one worked out below.
//
// The bodies: Body n is the 10 mm cube from x = 10(n − 1) to 10n, with three faces: 0 left, 1 right, 2 top. Cubes next
// to each other touch, so joining Body 1 and Body 2 swallows Body 1's right and Body 2's left, and leaves, in order:
//   joined face 0 ← Body 1 left, 1 ← Body 1 top, 2 ← Body 2 right, 3 ← Body 2 top.
// Below them, three slips of Run all cases and Check the mesh on one body (test audit of 22 Dec 2026).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ChangeNotes,
  DependencyGraph,
  emptyProject,
  RepresentationRegistry,
  type BodyReference,
  type BooleanResult,
  type DisplayMesh,
  type FaceFound,
  type FaceReference,
  type HeatTest,
  type HeatTestResult,
  type KernelCalls,
  type StableId,
  type StressTest,
  type StressTestResult,
  type ViewportPick,
  type WorkspaceContext,
} from "@fission/core";
import { setHeatShown } from "../src/flag.ts";
import { mountTestLabPage } from "../src/index.ts";
import { apartWords, joinedNow, withJoined } from "../src/join.ts";
import { setHeatMaterial, setHeldTemperature, toggleHeatFace } from "../src/heat-study.ts";
import { readTestFile } from "../src/test-file.ts";
import { pickKey } from "../src/picks.ts";
import { addCase, addHeatGroup, addHeatStudy, addLoad, addStudy, editHeatStudy, emptyTestLab, joinBodies, readTestLab, setLoad, setMaterial, studyOf, toggleHeld, togglePushed, type HeldFace, type Study, type TestLabData } from "../src/study.ts";

const { Window } = await import("happy-dom");

const FACES = ["left", "right", "top"] as const;
type Name = (typeof FACES)[number];
const body = (n: number) => ({ ref: { kind: "body" as const, id: `body:feature-${n}` as StableId }, label: `Body ${n}` });
const face = (n: number, name: Name): HeldFace => ({ ref: { kind: "face", id: `body:feature-${n}/${name}` as StableId }, label: `${name} ${n}`, body: body(n).ref });

/** One triangle for each listed face of Body n: its corner at the cube's own x, so a mesh says which bodies it is of. */
function meshOf(faces: readonly { n: number; name: Name }[]): DisplayMesh {
  const positions: number[] = [];
  for (const { n, name } of faces) {
    const x = name === "right" ? 10 * n : 10 * (n - 1);
    positions.push(...(name === "top" ? [x, 0, 10, x + 10, 0, 10, x, 10, 10] : [x, 0, 0, x, 10, 0, x, 0, 10]));
  }
  // One edge line for each face, numbered as its face: enough to tell one body's edges from the next one's.
  const lines = faces.flatMap((_, i) => positions.slice(9 * i, 9 * i + 6));
  return { positions, normals: positions.map(() => 0), indices: faces.flatMap((_, i) => [3 * i, 3 * i + 1, 3 * i + 2]), triangle_faces: faces.map((_, i) => i), edge_lines: lines, edge_line_edges: faces.map((_, i) => i) };
}

function stressAnswer(t: StressTest): StressTestResult {
  const applied: [number, number, number] = [0, 0, 0];
  for (const l of t.loads) if ("force" in l) l.force.forEach((x, k) => (applied[k] += x));
  return {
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
    safetyFactor: t.strength / 10,
    applied,
    reaction: [-applied[0], -applied[1], -applied[2]],
    size: 0.5,
    // The stand-in part's Normal asks for 0.693 mm; Fine for half, and gets more than twice the points (mesh-check.ts, FINER).
    nodes: t.size !== undefined && t.size < 0.5 ? 80 : 10,
    elements: 1,
    worstQuality: 0.8,
    method: "direct",
    iterations: 1,
    relativeResidual: 1e-14,
  };
}

/** One temperature everywhere: what a part with one hold and nothing else settles at, no heat moving. */
function heatAnswer(t: HeatTest): HeatTestResult {
  const at = t.held![0].temperature;
  return {
    points: [0, 0, 0, 1, 0, 0, 0, 1, 0],
    triangles: [0, 1, 2],
    triangleFaces: [0],
    temperature: [at, at, at],
    flux: [0, 0, 0, 0, 0, 0, 0, 0, 0],
    hottest: at,
    hottestAt: [0, 0, 0],
    coldest: at,
    coldestAt: [0, 0, 0],
    outside: 0,
    maxFlux: 0,
    maxFluxAt: [0, 0, 0],
    supplied: t.held!.map(() => 0),
    heated: [],
    convected: [],
    size: 0.5,
    nodes: 10,
    elements: 1,
    worstQuality: 0.8,
    method: "direct",
    iterations: 1,
    relativeResidual: 1e-14,
  };
}

/** Design with Bodies 1 to `count`, each lent as handle 70 + n, and a kernel that joins the cubes it is handed. */
function world(count = 3) {
  const registry = new RepresentationRegistry();
  registry.registerLister("design", () => Array.from({ length: count }, (_, i) => ({ type: "design.feature", id: `feature-${i + 1}`, label: `Body ${i + 1}`, ref: body(i + 1).ref as BodyReference })));
  const broken = new Set<string>();
  registry.registerFaceFinder("design", async (_project, b, refs) => {
    if (broken.has(b.id)) throw new Error("the design doesn't build it now");
    const n = Number(b.id.at(-1));
    const faces = FACES.map((f) => ({ kind: "face", id: `${b.id}/${f}` as StableId }) as FaceReference);
    const found = refs.map((r): FaceFound => {
      const i = faces.findIndex((f) => f.id === r.id);
      return i >= 0 ? { status: "found", face: i } : { status: "gone", why: "it is on another body now" };
    });
    return { mesh: meshOf(FACES.map((name) => ({ n, name }))), faces, labels: ["Left face", "Right face", "Top face"], found, inputs: [`feature-${n}`] };
  });
  const lent = { out: 0, handles: [] as number[] };
  registry.registerBodyLender("design", async (project, b, refs, use) => {
    const faces = await registry.facesOf("design", project, b, refs);
    const handle = 70 + Number(b.id.at(-1));
    lent.out++;
    lent.handles.push(handle);
    try {
      return await use({ handle, faces });
    } finally {
      lent.out--;
    }
  });
  /** The kept bodies the kernel made: handle → its faces, by the body and face each came from. */
  const kept = new Map<number, { n: number; name: Name }[]>();
  const tests: { op: string; part: string; test: StressTest | HeatTest; lentThen: number }[] = [];
  let refuse: string | null = null;
  /** The tests (counted from 0) the kernel refuses. */
  const refused = new Set<number>();
  let made = 500;
  /** What a handle is, in words: "Body 1" for a lent one, "1+2" for a join. */
  const partOf = (h: number) => (h < 100 ? `Body ${h - 70}` : [...new Set((kept.get(h) ?? []).map((f) => f.n))].join("+") || "freed");
  const kernel = {
    call: async (op: string, ...args: unknown[]) => {
      if (op === "kernel_version") return "0.0.0-stand-in";
      if (op === "body_step") return "ISO-10303-21;\nEND-ISO-10303-21;\n";
      if (op === "body_boolean") {
        const [first, rest, how] = args as [number, number[], string];
        assert.equal(how, "union");
        if (refuse !== null) throw new Error(refuse);
        const ns = [first, ...rest].map((h) => h - 70).sort((a, b) => a - b);
        assert.equal(new Set(ns).size, ns.length, "a body joined to itself");
        // Runs of cubes next to each other, each run one piece.
        const runs: number[][] = [];
        for (const n of ns) if (runs.at(-1)?.at(-1) === n - 1) runs.at(-1)!.push(n);
        else runs.push([n]);
        const out: BooleanResult = { bodies: [], history: [] };
        for (const run of runs) {
          const left = run.flatMap((n) => FACES.map((name) => ({ n, name }))).filter((f) => !(f.name === "right" && run.includes(f.n + 1)) && !(f.name === "left" && run.includes(f.n - 1)));
          kept.set(++made, left);
          out.bodies.push(made);
          out.history.push({ faces: left.map((f) => ({ body: 70 + f.n, face: FACES.indexOf(f.name), whole: true, turned: false })), edges: [] });
        }
        return out;
      }
      if (op === "body_view") {
        const f = kept.get(args[0] as number)!;
        return { mesh: meshOf(f), faces: f.length };
      }
      if (op === "body_free") return void kept.delete(args[0] as number);
      if (op !== "stress_test" && op !== "heat_test") throw new Error(`unexpected kernel call ${op}`);
      if (refused.has(tests.length)) throw new Error("the mesh came out wrong");
      tests.push({ op, part: partOf(args[0] as number), test: args[1] as StressTest, lentThen: lent.out });
      return op === "stress_test" ? stressAnswer(args[1] as StressTest) : heatAnswer(args[1] as HeatTest);
    },
    onTestProgress: () => () => {},
    stopTesting: () => false,
  };
  return { registry, kernel, calls: kernel as unknown as KernelCalls, kept, lent, tests, broken, refused, partOf, refuseJoin: (why: string) => (refuse = why) };
}

/** A PLA study on Body `own` joined to `others`, held on Body 1's left, 30 N down on the last body's top. */
function stressData(own: number, others: number[]): { data: TestLabData; id: string } {
  let { data, study } = addStudy(emptyTestLab(), body(own));
  data = setMaterial(data, study.id, "pla");
  if (others.length > 0) data = joinBodies(data, study.id, [own, ...others].map(body), false, new Set());
  data = toggleHeld(data, study.id, study.fixtures[0].id, face(1, "left"));
  const l = addLoad(data, study.id);
  data = togglePushed(l.data, study.id, l.load.id, face(Math.max(own, ...others), "top"));
  const set = setLoad(data, study.id, l.load.id, { amount: 30, direction: "down" });
  assert.ok("data" in set);
  return { data: set.data, id: study.id };
}

/** `stressData` on Body 1 with a second load case: 7 N along −Y on the last body's right. */
function twoCases(others: number[]): { data: TestLabData; id: string } {
  const { data, id } = stressData(1, others);
  const second = addCase(data, id);
  const l = addLoad(second.data, id, second.caseId);
  const set = setLoad(togglePushed(l.data, id, l.load.id, face(Math.max(1, ...others), "right")), id, l.load.id, { amount: 7, direction: "-y" });
  assert.ok("data" in set);
  return { data: set.data, id };
}

test("withJoined: every body borrowed as itself, all of them in the union, the test handed the union's body, everything let go after", async () => {
  const w = world();
  const { data, id } = stressData(1, [2, 3]);
  const study = studyOf(data, id);
  const got = await withJoined(w.registry, w.calls, emptyProject(), study, [body(1), body(2), body(3)], async (lent, on) => {
    // Three cubes in a row lose the four faces where they meet: 9 − 4 = 5 left, in order:
    //   0 ← 1 left, 1 ← 1 top, 2 ← 2 top, 3 ← 3 right, 4 ← 3 top.
    assert.equal(w.partOf(lent.handle), "1+2+3");
    assert.deepEqual(lent.faces.labels, ["Left face of Body 1", "Top face of Body 1", "Top face of Body 2", "Right face of Body 3", "Top face of Body 3"]);
    assert.deepEqual(on.pieces.get(pickKey(face(1, "left"))), [0]);
    assert.deepEqual(on.pieces.get(pickKey(face(3, "top"))), [4]);
    assert.equal(w.lent.out, 3, "every body still lent while the joined one is used");
    return "tested";
  });
  assert.equal(got, "tested");
  assert.deepEqual(w.lent.handles, [71, 72, 73]);
  assert.equal(w.lent.out, 0);
  assert.equal(w.kept.size, 0, "the joined body is freed");
});

test("withJoined: bodies apart, a join the kernel won't make and a test that throws are each said, and nothing is left kept", async () => {
  const w = world();
  const { data, id } = stressData(1, [3]);
  let used = 0;
  const use = async () => void used++;
  // Body 1 (x 0 to 10) and Body 3 (x 20 to 30) leave a gap: two pieces, both freed, nothing tested.
  assert.deepEqual(await withJoined(w.registry, w.calls, emptyProject(), studyOf(data, id), [body(1), body(3)], use), { refused: apartWords(["Body 1", "Body 3"], 2) });
  assert.equal(used, 0);
  assert.equal(w.kept.size, 0, "both pieces are freed");
  assert.equal(w.lent.out, 0);
  // A test that throws passes its error on, with the joined body freed.
  const two = stressData(1, [2]);
  await assert.rejects(
    withJoined(w.registry, w.calls, emptyProject(), studyOf(two.data, two.id), [body(1), body(2)], async () => {
      throw new Error("the test broke");
    }),
    /the test broke/,
  );
  assert.equal(w.kept.size, 0);
  assert.equal(w.lent.out, 0);
  w.refuseJoin("the faces nearly touch");
  assert.deepEqual(await withJoined(w.registry, w.calls, emptyProject(), studyOf(two.data, two.id), [body(1), body(2)], use), { refused: "Body 1 and Body 2 can't be joined: the faces nearly touch" });
  assert.equal(used, 0);
});

test("joinedNow: each body's own faces side by side, each face's body, each pick where its body has it; a body not built said by name", async () => {
  const w = world();
  const { data, id } = stressData(1, [2]);
  const on = await joinedNow(w.registry, emptyProject(), studyOf(data, id), [body(1), body(2)]);
  assert.ok(!("refused" in on));
  // Three faces of Body 1 (0 to 2), then three of Body 2 (3 to 5): Body 2's top is 3 + 2 = 5.
  assert.deepEqual(on.owner, [0, 0, 0, 1, 1, 1]);
  assert.deepEqual(on.found.get(pickKey(face(1, "left"))), { status: "found", face: 0 });
  assert.deepEqual(on.found.get(pickKey(face(2, "top"))), { status: "found", face: 5 });
  assert.deepEqual(on.lost, []);
  assert.deepEqual(on.faces.labels.slice(2, 4), ["Top face of Body 1", "Left face of Body 2"]);
  // Body 2 is drawn at its own place: its left face is at x = 10 (face 3, points 9 to 11).
  assert.deepEqual([9, 10, 11].map((p) => on.faces.mesh.positions[3 * p]), [10, 10, 10]);
  // Each body numbers its edges from 0 to 2, so Body 2's are 3 to 5: an edge tapped on Body 2 is never Body 1's.
  assert.deepEqual(on.faces.mesh.edge_line_edges, [0, 1, 2, 3, 4, 5]);
  w.broken.add("body:feature-2");
  assert.deepEqual(await joinedNow(w.registry, emptyProject(), studyOf(data, id), [body(1), body(2)]), { refused: "Body 2 can't be tested now: the design doesn't build it now." });
});

async function page(data: TestLabData, count = 3) {
  const w = world(count);
  const doc = new Window({ width: 1280, height: 800 }).document as unknown as Document;
  const el = () => doc.createElement("div") as unknown as HTMLElement;
  const viewport = { element: el(), showSelection: () => {}, onPick: null as ((p: ViewportPick) => void) | null, showBody: () => {}, showColourMap: () => {}, showPins: () => {}, showAimArrows: () => {}, fit: () => null, setOverlay: () => {}, clearOverlay: () => {} };
  const graph = new DependencyGraph();
  for (let n = 1; n <= count; n++) graph.set({ id: `feature-${n}`, label: `Box ${n}`, workspace: "design", cost: "cheap" });
  const project = emptyProject();
  project.workspaces.simulate = data;
  const steps: string[] = [];
  // Nothing is ever still landing in Design here, so the page reads the project at once (page.ts, `workLanded`).
  const history = { working: () => false, onBusy: () => () => {} };
  const ctx = { project, projectChanged: (label?: string) => void steps.push(label ?? "Edit"), history, graph, changeNotes: new ChangeNotes(), toolbar: el(), browser: el(), properties: el(), viewport, representations: w.registry, kernel: w.kernel } as unknown as WorkspaceContext;
  const settle = async () => {
    for (let i = 0; i < 12; i++) await new Promise((r) => setTimeout(r, 0));
  };
  const find = (sel: string) => (ctx.properties.querySelector(sel) ?? ctx.browser.querySelector(sel)) as HTMLElement | null;
  const click = async (sel: string) => {
    const b = find(sel);
    assert.ok(b !== null, `no ${sel} on the page`);
    (b as HTMLButtonElement).click();
    await settle();
  };
  const tick = async (sel: string) => {
    const box = find(sel) as HTMLInputElement;
    box.checked = true;
    box.dispatchEvent(new (doc.defaultView as unknown as typeof globalThis).Event("change"));
    await settle();
  };
  const mounted = mountTestLabPage(ctx);
  await mounted.ready;
  await settle();
  const tap = async (at: number) => {
    viewport.onPick!({ face: at, shift: false });
    await settle();
  };
  const status = () => find(".testlab-page-status")?.textContent ?? "";
  const card = () => find(".testlab-results")?.textContent ?? "";
  return { ...w, ctx, graph, find, click, tick, tap, settle, status, card, steps, mounted, data: () => readTestLab(project.workspaces.simulate), stress: () => readTestLab(project.workspaces.simulate).studies.find((s): s is Study => s.kind === "static")! };
}

test("the page: Run and Check the mesh on two bodies joined test the joined part, never one body alone", async () => {
  const p = await page(stressData(1, [2]).data);
  assert.equal(p.status(), "");
  await p.click("[data-testlab=run]");
  assert.deepEqual(p.tests.map((t) => t.part), ["1+2"]);
  const sent = p.tests[0].test as StressTest;
  // On the joined part: Body 1's left is face 0 and Body 2's top face 3 (see the top of this file), 30 N down.
  assert.deepEqual(sent.held, [0]);
  assert.deepEqual(sent.loads, [{ faces: [3], force: [0, 0, -30] }]);
  assert.match(p.card(), /Body 1 and Body 2, joined/);
  await p.click("[data-testlab=check-mesh]");
  assert.deepEqual(p.tests.map((t) => t.part), ["1+2", "1+2"], "Fine is solved on the joined part too");
  assert.deepEqual((p.tests[1].test as StressTest).held, [0]);
  assert.equal(p.kept.size, 0);
  assert.equal(p.lent.out, 0);
  p.mounted.unmount();
});

test("the page: Run all cases on two bodies joined tests every case on the joined part", async () => {
  const p = await page(twoCases([2]).data);
  await p.click("[data-testlab=run-all]");
  assert.deepEqual(p.tests.map((t) => t.part), ["1+2", "1+2"]);
  // Case 1: 30 N down on Body 2's top (3). Case 2: 7 N along −Y on Body 2's right (2).
  assert.deepEqual(p.tests.map((t) => (t.test as StressTest).loads), [[{ faces: [3], force: [0, 0, -30] }], [{ faces: [2], force: [0, -7, 0] }]]);
  assert.match(p.card(), /Body 1 and Body 2, joined/);
  assert.equal(p.kept.size, 0);
  p.mounted.unmount();
});

test("the page: a heat Run and its Check the mesh on two bodies joined test the joined part", async (t) => {
  setHeatShown(true);
  t.after(() => setHeatShown(null));
  let { data, study } = addHeatStudy(emptyTestLab(), body(1));
  data = joinBodies(data, study.id, [body(1), body(2)], false, new Set());
  const g = addHeatGroup(data, study.id, "held");
  data = g.data;
  for (const edit of [(s: typeof study) => toggleHeatFace(s, g.id, face(2, "top")), (s: typeof study) => setHeldTemperature(s, g.id, 40), (s: typeof study) => setHeatMaterial(s, "pla")]) {
    const r = editHeatStudy(data, study.id, edit);
    assert.ok("data" in r);
    data = r.data;
  }
  const p = await page(data);
  await p.click("[data-testlab=run]");
  await p.click("[data-testlab=check-mesh]");
  assert.deepEqual(p.tests.map((x) => [x.op, x.part]), [["heat_test", "1+2"], ["heat_test", "1+2"]]);
  // Body 2's top is the joined part's face 3.
  assert.deepEqual(p.tests.map((x) => (x.test as HeatTest).held), [[{ faces: [3], temperature: 40 }], [{ faces: [3], temperature: 40 }]]);
  assert.match(p.card(), /Body 1 and Body 2, joined/);
  p.mounted.unmount();
});

test("the page: joined bodies that don't touch are said while setting up, before Run; a pick swallowed by the join is said once it is made", async () => {
  // Body 1 and Body 3 leave a gap (x 10 to 20).
  const apart = await page(stressData(1, [3]).data);
  assert.equal(apart.status(), apartWords(["Body 1", "Body 3"], 2));
  assert.equal(apart.tests.length, 0);
  apart.mounted.unmount();
  // Body 1's right (x = 10) is where Body 2 starts, so nothing of it is left on the joined part.
  const { data, id } = stressData(1, [2]);
  const p = await page(data);
  assert.equal(p.status(), "");
  await p.click("[data-testlab=pick-held]");
  await p.tap(1); // side by side, Body 1's right face is face 1
  await p.click("[data-testlab=pick-held]");
  assert.deepEqual(studyOf(p.data(), id).fixtures[0].faces.map((f) => f.ref.id), ["body:feature-1/left", "body:feature-1/right"]);
  assert.equal(p.status(), "Held here lost its face Right face of Body 1: it is where the bodies join, so none of it is left on the outside of the joined part. Pick a face again or take this one off.");
  p.mounted.unmount();
});

test("the page: joining from Body 2 keeps Body 2 the study's own; tested alone again, picks on the other body are taken off, said by name", async () => {
  let { data, study } = addStudy(emptyTestLab(), body(2));
  data = setMaterial(data, study.id, "pla");
  data = toggleHeld(data, study.id, study.fixtures[0].id, face(2, "top"));
  const p = await page(data);
  await p.click("[data-testlab=join]");
  await p.tick('input[name=join-body][value="body:feature-1"]');
  await p.click("[data-testlab=join-ok]");
  // Design lists Body 1 first; the study's own body still comes first in the join.
  assert.equal(p.stress().body?.ref.id, "body:feature-2");
  assert.deepEqual(p.stress().joined, [body(1)]);
  assert.deepEqual(p.stress().fixtures[0].faces.map((f) => f.ref.id), ["body:feature-2/top"]);
  p.mounted.unmount();

  // Held on Body 1's left, pushed on Body 2's top, own body Body 1: unjoined, the push goes and the hold stays.
  const q = await page(stressData(1, [2]).data);
  await q.click("[data-testlab=unjoin]");
  assert.equal(q.stress().joined ?? null, null);
  assert.equal(q.stress().body?.ref.id, "body:feature-1");
  assert.deepEqual(q.stress().fixtures[0].faces.map((f) => f.ref.id), ["body:feature-1/left"]);
  assert.deepEqual(q.stress().loads.map((l) => l.faces), [[]]);
  assert.match(q.status(), /^Took top 2 off: it is on a body no longer tested\./);
  q.mounted.unmount();
});

test("Run all cases stopped part way by a refusal, after a design change: the study stays out of date, never called up to date", async () => {
  const p = await page(twoCases([]).data, 1);
  const state = () => p.find(".testlab-page-state")!.textContent;
  await p.click("[data-testlab=run-all]");
  assert.equal(p.tests.length, 2);
  assert.equal(state(), "Up to date with the design.");
  p.graph.changed("feature-1");
  await p.settle();
  assert.match(state()!, /^Out of date/);
  // Case 1 is worked out on the design now, Case 2 (the fourth test) is refused: one case's answer is still missing.
  p.refused.add(3);
  await p.click("[data-testlab=run-all]");
  assert.equal(p.tests.length, 3);
  assert.match(p.status(), /^Not run: Case 2: the mesh came out wrong\. 1 of 2 cases was worked out: the rest are not run\./);
  assert.match(state()!, /^Out of date/);
  // Both run: up to date again.
  p.refused.clear();
  await p.click("[data-testlab=run-all]");
  assert.equal(state(), "Up to date with the design.");
  p.mounted.unmount();
});

test("after Run all cases each case's test file holds that case: its own load, as it was sent", async () => {
  const p = await page(twoCases([]).data, 1);
  const cases = p.stress().cases!;
  await p.click("[data-testlab=run-all]");
  const win = p.ctx.properties.ownerDocument.defaultView!;
  let blob: Blob | null = null;
  win.URL.createObjectURL = ((b: Blob) => ((blob = b), "blob:test")) as typeof win.URL.createObjectURL;
  win.URL.revokeObjectURL = () => {};
  win.HTMLAnchorElement.prototype.click = () => {};
  const want = [{ amount: 30, direction: "down" }, { amount: 7, direction: "-y" }];
  for (const [i, c] of cases.entries()) {
    if (p.find(`.testlab-case[data-case=${c.id}]`)!.getAttribute("aria-pressed") !== "true") await p.click(`.testlab-case[data-case=${c.id}]`);
    await p.click("[data-testlab=export-file]");
    const file = readTestFile(await (blob as unknown as Blob).text());
    assert.ok(file.kind !== "heat");
    const kept = readTestLab((file.project as { workspaces: { simulate: unknown } }).workspaces.simulate).studies.find((s): s is Study => s.id === file.studyId && s.kind === "static")!;
    assert.deepEqual(kept.loads.map((l) => ({ amount: l.amount, direction: l.direction })), [want[i]], c.name);
    assert.deepEqual(file.sent, p.tests[i].test, c.name);
  }
  p.mounted.unmount();
});

test("a load case's Check the mesh is still there after looking at another case", async () => {
  const p = await page(twoCases([]).data, 1);
  const [one, two] = p.stress().cases!.map((c) => `.testlab-case[data-case=${c.id}]`);
  await p.click("[data-testlab=run]");
  await p.click("[data-testlab=check-mesh]");
  assert.equal(p.tests.length, 2);
  // The stand-in answers 10 MPa on both meshes: settled.
  const verdict = () => p.find(".testlab-meshcheck-verdict")?.textContent ?? null;
  assert.equal(verdict(), "Sure: a finer check gives the same safety factor, 3.5.");
  await p.click(two);
  assert.equal(verdict(), null, "the other case has none");
  await p.click(one);
  assert.equal(verdict(), "Sure: a finer check gives the same safety factor, 3.5.");
  assert.equal(p.tests.length, 2, "nothing was run again");
  p.mounted.unmount();
});
