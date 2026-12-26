// The lock on TestLab's page (src/page.ts over pro.ts): what a person without a plan can run, what stops a Run and
// what is said then, that nothing in the study is ever taken out, that every trust warning stays, and that a plan
// starting or ending is seen at once. A stand-in Design and kernel; the stand-in's stress is the loads' total in MPa.
import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { ChangeNotes, DependencyGraph, emptyProject, RepresentationRegistry, setPlanGate, type BodyReference, type DisplayMesh, type FaceFound, type FaceReference, type StableId, type StressTest, type StressTestResult, type ViewportPick, type WorkspaceContext } from "@fission/core";
import { mountTestLabPage, setHeatShown } from "../src/index.ts";
import { COMMON_MATERIALS } from "../src/pro.ts";
import { addCase, addHeatStudy, addLoad, addStudy, emptyTestLab, setLoad, setMaterial, setMesh, studyOf, toggleHeld, togglePushed, type HeldFace, type TestLabData } from "../src/study.ts";
import { quietHistory } from "./quiet-history.ts";

const { Window } = await import("happy-dom");
const IDS = ["top", "side1", "side2", "bottom", "front", "back"] as const;
const body = { ref: { kind: "body" as const, id: "body:feature-1" as StableId }, label: "Body 1" };
const face = (name: string): HeldFace => ({ ref: { kind: "face", id: `body:feature-1/${name}` as StableId }, label: name });
const lock = (paid = false, show?: () => void) => setPlanGate({ locked: true, paid, ...(show ? { show } : {}) });
beforeEach(() => setHeatShown(true));
afterEach(() => {
  setPlanGate(null);
  setHeatShown(null);
});

/** Held on its bottom and pushed 10 N down on its top, in PLA: free. `more` adds to it. */
function ready(more: (data: TestLabData, id: string) => TestLabData = (d) => d): TestLabData {
  let { data, study } = addStudy(emptyTestLab(), body);
  data = setMaterial(data, study.id, "pla");
  data = toggleHeld(data, study.id, studyOf(data, study.id).fixtures[0].id, face("bottom"));
  return more(push(data, study.id, 10), study.id);
}
function push(data: TestLabData, id: string, newtons: number): TestLabData {
  const l = addLoad(data, id);
  const set = setLoad(togglePushed(l.data, id, l.load.id, face("top")), id, l.load.id, { amount: newtons, direction: "down" });
  if ("refused" in set) throw new Error(set.refused);
  return set.data;
}

function answerOf(t: StressTest): StressTestResult {
  const applied: [number, number, number] = [0, 0, 0];
  for (const l of t.loads) if ("force" in l) l.force.forEach((x, k) => (applied[k] += x));
  const stress = Math.hypot(...applied);
  return { points: [0, 0, 0, 1, 0, 0, 0, 1, 0], triangles: [0, 1, 2], triangleFaces: [0], displacement: [stress / 1000, 0, 0, 0, 0, 0, 0, 0, 0], vonMises: [stress, stress / 2, 0], maxDisplacement: stress / 1000, maxDisplacementAt: [0, 0, 0], maxVonMises: stress, maxVonMisesAt: [0, 0, 0], maxPrincipal: stress, maxPrincipalAt: [0, 0, 0], safetyFactor: t.strength / stress, applied, reaction: [-applied[0], -applied[1], -applied[2]], size: 0.5, nodes: 10, elements: 1, worstQuality: 0.8, method: "direct", iterations: 1, relativeResidual: 1e-14 };
}

async function page(data: TestLabData) {
  const win = new Window({ width: 1280, height: 800 });
  const doc = win.document as unknown as Document;
  const el = () => doc.createElement("div") as unknown as HTMLElement;
  // A 10 mm cube (z 0 to 10), so the Fine mesh can be sized from it: top, the two x sides, bottom, then the y sides.
  const corners = (z: number) => [[0, 0, z], [10, 0, z], [10, 10, z], [0, 10, z]];
  const [low, high] = [corners(0), corners(10)];
  const quads = [high, [low[0], low[3], high[3], high[0]].reverse(), [low[1], low[2], high[2], high[1]], [...low].reverse(), [low[0], low[1], high[1], high[0]], [low[2], low[3], high[3], high[2]]];
  const positions = quads.flat(2);
  const mesh: DisplayMesh = { positions, normals: positions.map((_, k) => (k % 3 === 2 ? 1 : 0)), indices: quads.flatMap((_, i) => [0, 1, 2, 0, 2, 3].map((k) => 4 * i + k)), triangle_faces: quads.flatMap((_, i) => [i, i]), edge_lines: [], edge_line_edges: [] };
  const viewport = { element: el(), pins: [] as unknown[], showSelection: () => {}, onPick: null as ((p: ViewportPick) => void) | null, pickWants: null, showBody: () => {}, showColourMap: () => {}, showPins: (p: unknown[]) => void (viewport.pins = p), showAimArrows: () => {}, fit: () => null, fitSelection: () => null, lookAtFace: () => null, setOverlay: () => {}, clearOverlay: () => {} };
  const registry = new RepresentationRegistry();
  registry.registerLister("design", () => [{ type: "design.feature", id: "feature-1", label: "Body 1", ref: body.ref as BodyReference }]);
  registry.registerFaceFinder("design", async (_project, b, refs) => {
    const faces = IDS.map((n) => ({ kind: "face", id: `${b.id}/${n}` as StableId }) as FaceReference);
    const found = refs.map((r): FaceFound => ({ status: "found", face: faces.findIndex((f) => f.id === r.id) }));
    return { mesh, faces, labels: IDS.map((n) => `${n} face`), found, inputs: ["feature-1"] };
  });
  registry.registerBodyLender("design", async (project, b, refs, use) => use({ handle: 71, faces: await registry.facesOf("design", project, b, refs) }));
  const tests: string[] = [];
  const kernel = {
    call: async (op: string, _body: number, t: StressTest) => {
      if (op !== "stress_test") throw new Error(`unexpected kernel call ${op}`);
      tests.push(op);
      return answerOf(t);
    },
    onTestProgress: () => () => {},
    stopTesting: () => false,
  };
  const graph = new DependencyGraph();
  graph.set({ id: "feature-1", label: "Box 1", workspace: "design", cost: "cheap" });
  const steps: string[] = [];
  const project = emptyProject();
  project.workspaces.simulate = data;
  const ctx = { project, projectChanged: (label?: string) => void steps.push(label ?? "Edit"), graph, history: quietHistory(), changeNotes: new ChangeNotes(), toolbar: el(), browser: el(), properties: el(), viewport, representations: registry, kernel } as unknown as WorkspaceContext;
  const q = <T extends Element = HTMLElement>(sel: string) => ctx.properties.querySelector(sel) as unknown as T | null;
  const settle = async () => {
    for (let i = 0; i < 8; i++) await new Promise((res) => setTimeout(res, 0));
  };
  const click = async (sel: string) => {
    const b = q<HTMLButtonElement>(sel);
    assert.ok(b, `no ${sel} on the page: ${ctx.properties.textContent}`);
    b.click();
    await settle();
  };
  const tap = async () => {
    viewport.onPick?.({ hit: [0.2, 0.2, 0], face: 0 } as unknown as ViewportPick);
    await settle();
  };
  const mounted = mountTestLabPage(ctx);
  await mounted.ready;
  await settle();
  /** The extras the note above Run names. */
  const said = () => [...ctx.properties.querySelectorAll(".testlab-pro [data-extra]")].map((p) => (p as HTMLElement).dataset.extra);
  const options = (name: string) => [...(q(`select[name=${name}]`)?.querySelectorAll("option") ?? [])].map((o) => o as unknown as HTMLOptionElement);
  return { q, click, tap, settle, tests, steps, project, viewport, said, options, mounted, text: () => ctx.properties.textContent ?? "" };
}

const cases: [string, (d: TestLabData, id: string) => TestLabData, string[]][] = [
  ["a second load", (d, id) => push(d, id, 5), ["loads"]],
  ["load cases", (d, id) => addCase(d, id).data, ["cases"]],
  ["another material", (d, id) => setMaterial(d, id, "pla-cf"), ["material"]],
  ["the Fine mesh", (d, id) => setMesh(d, id, "fine"), ["fine"]],
];

test("free: the free study runs as before, as often as wanted, with its result, its factor and no note", async () => {
  lock();
  const p = await page(ready());
  assert.deepEqual(p.said(), []);
  for (let i = 1; i <= 3; i++) {
    await p.click("[data-testlab=run]");
    assert.equal(p.tests.length, i);
  }
  // PLA breaks at 35 MPa and the stand-in's stress is 10 MPa: 35 / 10 = 3.5.
  assert.equal(p.q(".testlab-results-factor-value")?.textContent, "3.5");
  assert.deepEqual(p.said(), []);
});

for (const [what, more, extras] of cases)
  test(`${what}: Run stops and says why, the study stays whole, and a plan runs it`, async () => {
    lock();
    const data = ready(more);
    const before = JSON.stringify(data);
    const p = await page(data);
    assert.deepEqual(p.said(), extras);
    const run = p.q("[data-testlab=run]")!;
    assert.equal(run.getAttribute("aria-disabled"), "true");
    assert.ok(p.q(`[id="${run.getAttribute("aria-describedby")!.split(" ").at(-1)}"]`), "Run is described by the note");
    await p.click("[data-testlab=run]");
    if (extras[0] === "cases") await p.click("[data-testlab=run-all]");
    assert.deepEqual(p.tests, []);
    assert.match(p.q(".testlab-page-status")!.textContent!, /Not run: part of this set-up comes with Pro/);
    assert.equal(JSON.stringify(p.project.workspaces.simulate), before, "nothing taken out");
    assert.deepEqual(p.steps, [], "no undo step");
    lock(true);
    await p.settle();
    assert.deepEqual(p.said(), [], "a plan opens the page as it stands");
    await p.click("[data-testlab=run]");
    assert.equal(p.tests.length, 1);
  });

test("the choices say (Pro) only while locked: six materials, Coarse, Normal and the first load never do", async () => {
  lock();
  const p = await page(ready());
  const free = p.options("material").filter((o) => !o.textContent!.endsWith(" (Pro)")).map((o) => o.value);
  assert.deepEqual([...free].sort(), [...COMMON_MATERIALS].sort());
  assert.ok(p.options("material").length > 6);
  assert.deepEqual(p.options("mesh").map((o) => o.textContent), ["Coarse", "Normal", "Fine (Pro)"]);
  assert.equal(p.q("[data-testlab=kind-heat]")!.textContent, "Heat (Pro)");
  assert.equal(p.q("[data-testlab=add-load]")!.textContent, "Add load (Pro)", "a second load");
  setPlanGate(null);
  await p.settle();
  assert.ok(!p.text().includes("(Pro)"));
  assert.equal(p.q("[data-testlab=add-load]")!.textContent, "Add load");
  lock();
  await p.settle();
  const none = await page((() => { const s = addStudy(emptyTestLab(), body); return setMaterial(s.data, s.study.id, "pla"); })());
  assert.equal(none.q("[data-testlab=add-load]")?.textContent, "Add load", "the first load is free");
});

test("Check the mesh and reading a spot: neither runs, one says why under the result, the other says nothing; the result stays", async () => {
  lock();
  const p = await page(ready());
  await p.click("[data-testlab=run]");
  const card = p.q(".testlab-results")!.textContent;
  await p.tap();
  assert.equal(p.viewport.pins.length, 0);
  assert.equal(p.q(".testlab-probe-list"), null);
  assert.deepEqual(p.said(), [], "a tap asks for nothing");
  await p.click("[data-testlab=check-mesh]");
  assert.equal(p.tests.length, 1);
  assert.deepEqual(p.said(), ["mesh-check"]);
  assert.equal(p.q(".testlab-results")!.textContent, card, "the card and its warnings, word for word");
  // Another Run is another result: the note goes with the old one.
  await p.click("[data-testlab=run]");
  assert.deepEqual(p.said(), []);
  lock(true);
  await p.settle();
  await p.tap();
  assert.equal(p.viewport.pins.length, 1);
  await p.click("[data-testlab=check-mesh]");
  assert.equal(p.tests.length, 3, "two Runs, and Fine");
});

test("the result card is the same, word for word, for someone free, on a plan, and with nothing locked", async () => {
  const cards: string[] = [];
  for (const gate of [null, { locked: true, paid: true }, { locked: true, paid: false }]) {
    setPlanGate(gate);
    const p = await page(ready());
    await p.click("[data-testlab=run]");
    // The button for the extra names it where the plan doesn't have it (choiceName); every other word is the same.
    const check = p.q("[data-testlab=check-mesh]")!;
    assert.equal(check.textContent, gate?.paid === false ? "Check the mesh (Pro)" : "Check the mesh");
    check.textContent = "Check the mesh";
    cards.push(p.q(".testlab-results")!.textContent!);
    assert.match(p.text(), /estimate/i);
    p.mounted.unmount();
  }
  assert.ok(cards[0].length > 100);
  assert.equal(cards[2], cards[0]);
  assert.equal(cards[1], cards[0]);
});

test("heat: said before the first question, with every heat situation marked and no strength one", async () => {
  let opened = 0;
  lock(false, () => void opened++);
  const names = (p: Awaited<ReturnType<typeof page>>) => [...p.q(".testlab-situations-list")!.querySelectorAll(".testlab-situations-name")].map((n) => n.textContent!);
  const heat = await page(addHeatStudy(emptyTestLab(), body).data);
  assert.deepEqual(heat.said(), ["heat"]);
  assert.ok(names(heat).length > 0 && names(heat).every((n) => n.endsWith(" (Pro)")));
  await heat.click("[data-testlab=see-pro]");
  assert.equal(opened, 1);
  await heat.click("[data-testlab=situation-skip]");
  await heat.click("[data-testlab=run]");
  assert.deepEqual(heat.tests, []);
  assert.deepEqual(heat.said(), ["heat"], "once, above Run");
  assert.match(heat.q(".testlab-page-status")!.textContent!, /Not run: part of this set-up comes with Pro/, "the plan, not what is still to set up");
  const strength = await page(addStudy(emptyTestLab(), body).data);
  assert.deepEqual(strength.said(), []);
  assert.ok(names(strength).length > 0 && names(strength).every((n) => !n.includes("Pro")));
});

test("a page taken down hears no more of plans", async () => {
  const p = await page(ready());
  p.mounted.unmount();
  const was = p.text();
  lock();
  await p.settle();
  assert.equal(p.text(), was);
});
