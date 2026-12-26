// The TestLab page's heat study (H4c) in a DOM (happy-dom) over a stand-in Design and a stand-in kernel answering heat
// tests. The real kernel through Design's own lister, face finder and lender: packages/testing
// journeys/testlab-heat-run.journey.ts; the browser: apps/fission/e2e/testlab-page.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ChangeNotes, DependencyGraph, KernelError, emptyProject, RepresentationRegistry, setPlanGate, type AnalysisOverlay, type BodyReference, type DisplayMesh, type FaceFound, type FaceReference, type HeatTest, type HeatTestResult, type StableId, type ViewPin, type ViewportPick, type WorkspaceContext } from "@fission/core";
import { meshSizeOf } from "../src/heat-mesh.ts";
import { heatPlace, outsideWords } from "../src/heat-results.ts";
import { COLDEST_OVERLAY, heatGroupOverlay, HEAT_ABOUT, HOTTEST_OVERLAY, mountTestLabPage, readTestFile, readTestLab, setHeatShown, studyNode, TEST_FILE_VERSION, type HeatStudy } from "../src/index.ts";
import { quietHistory } from "./quiet-history.ts";
import { byHand } from "./by-hand.ts";

const { Window } = await import("happy-dom");

const ref = (id: string): FaceReference => ({ kind: "face", id: id as StableId });

/** A stand-in body: face i is one triangle at x = i..i+1, so faces i and i + 1 share the point (i + 1, 0, 0). */
function bodyMesh(n: number): DisplayMesh {
  const positions: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i < n; i++) {
    positions.push(i, 0, 0, i + 1, 0, 0, i, 1, 0);
    indices.push(3 * i, 3 * i + 1, 3 * i + 2);
  }
  return { positions, normals: positions.map(() => 0), indices, triangle_faces: Array.from({ length: n }, (_, i) => i), edge_lines: [], edge_line_edges: [] };
}

const NAMES = ["top", "bottom", "front", "back"];

/**
 * A stand-in answer for `test`: a 1 mm right-angle triangle on face 0, at 80, 50 and 20 °C; every held group supplies
 * 1 W, each heater the power asked (or 0.5 W for a flux), each cooling carries its share of the rest away: balanced.
 */
export function standInHeat(test: HeatTest, over: Partial<HeatTestResult> = {}): HeatTestResult {
  const supplied = (test.held ?? []).map(() => 1);
  const heated = (test.heated ?? []).map((g) => ("power" in g ? g.power : 0.5));
  const total = supplied.reduce((a, b) => a + b, 0) + heated.reduce((a, b) => a + b, 0);
  const cooled = test.cooled ?? [];
  const convected = cooled.map(() => total / cooled.length);
  if (cooled.length === 0 && supplied.length > 0) supplied[supplied.length - 1] -= total; // the last hold takes it out
  return {
    points: [0, 0, 0, 1, 0, 0, 0, 1, 0],
    triangles: [0, 1, 2],
    triangleFaces: [0],
    temperature: [80, 50, 20],
    flux: [0, 0, 0, 0, 0, 0, 0, 0, 0],
    hottest: 80,
    hottestAt: [0, 0, 0],
    coldest: 20,
    coldestAt: [0, 1, 0],
    maxFlux: 1000,
    maxFluxAt: [0, 0, 0],
    supplied,
    heated,
    convected,
    outside: 0,
    size: 0.5,
    nodes: 10,
    elements: 1,
    worstQuality: 0.8,
    method: "direct",
    iterations: 1,
    relativeResidual: 1e-14,
    ...over,
  };
}

function context(bodies = 1, mesh: DisplayMesh = bodyMesh(NAMES.length)) {
  const doc = new Window().document as unknown as Document;
  const el = () => doc.createElement("div") as unknown as HTMLElement;
  const overlays = new Map<string, AnalysisOverlay>();
  const shown: DisplayMesh[] = [];
  const coloured: (readonly number[] | null)[] = [];
  const looked: (string | readonly number[])[] = [];
  const viewport = {
    element: el(),
    showSelection: () => {},
    onPick: null as ((p: ViewportPick) => void) | null,
    showBody: (m: DisplayMesh) => void shown.push(m),
    showColourMap: (colours: readonly number[] | null) => void coloured.push(colours),
    // H5a: the probes' labels pinned over the view, the last list shown.
    pins: [] as ViewPin[],
    showPins: (pins: readonly ViewPin[]) => void (viewport.pins = [...pins]),
    fit: () => (looked.push("fit"), null),
    lookAtPlace: undefined as ((p: readonly number[]) => { centre: number[]; radius: number } | null) | undefined,
    setOverlay: (o: AnalysisOverlay) => void overlays.set(o.id, o),
    clearOverlay: (id: string) => void overlays.delete(id),
  };
  const registry = new RepresentationRegistry();
  registry.registerLister("design", () => [1, 2].slice(0, bodies).map((n) => ({ type: "design.feature", id: `feature-${n}`, label: `Body ${n}`, ref: { kind: "body", id: `body:feature-${n}` as StableId } as BodyReference })));
  const gone = new Set<string>();
  registry.registerFaceFinder("design", async (_project, body, refs) => {
    const faces = NAMES.map((n) => ref(`${body.id}/${n}`));
    const found = refs.map((r): FaceFound => {
      const i = faces.findIndex((f) => f.id === r.id);
      return i >= 0 && !gone.has(r.id) ? { status: "found", face: i } : { status: "gone", why: "the last edit took it off the body" };
    });
    return { mesh, faces, labels: NAMES.map((n) => `${n[0].toUpperCase()}${n.slice(1)} face`), found, inputs: ["feature-1"] };
  });
  registry.registerBodyLender("design", async (project, body, refs, use) => use({ handle: 70 + Number(body.id.at(-1)), faces: await registry.facesOf("design", project, body, refs) }));
  const kernel = {
    tests: [] as { op: string; body: number; test: HeatTest }[],
    answer: (test: HeatTest): HeatTestResult | Error => standInHeat(test),
    hold: false,
    release: null as (() => void) | null,
    stopped: 0,
    // What the test file's record asks (H4e): the kernel's version and the part's STEP, kept apart from the tests.
    records: [] as { op: string; body: number }[],
    call: async (op: string, body: number, test: HeatTest) => {
      if (op === "kernel_version") return (kernel.records.push({ op, body }), "0.0.0-stand-in");
      if (op === "body_step") return (kernel.records.push({ op, body }), "ISO-10303-21;\nEND-ISO-10303-21;\n");
      kernel.tests.push({ op, body, test });
      if (op !== "heat_test") throw new Error(`unexpected kernel call ${op}`);
      if (kernel.hold) await new Promise<void>((r) => (kernel.release = r));
      const a = kernel.answer(test);
      if (a instanceof Error) throw a;
      return a;
    },
    stage: null as ((s: "meshing" | "solving" | "flux") => void) | null,
    onTestProgress: (l: (s: "meshing" | "solving" | "flux") => void) => {
      kernel.stage = l;
      return () => void (kernel.stage = null);
    },
    stopTesting: () => {
      kernel.stopped++;
      return false;
    },
  };
  const graph = new DependencyGraph();
  graph.set({ id: "feature-1", label: "Box 1", workspace: "design", cost: "cheap" });
  const steps: string[] = [];
  const project = emptyProject();
  const ctx = { project, projectChanged: (label?: string) => void steps.push(label ?? "Edit"), graph, history: quietHistory(), changeNotes: new ChangeNotes(), toolbar: el(), browser: el(), properties: el(), viewport, representations: registry, kernel } as unknown as WorkspaceContext;
  const q = <T extends Element = HTMLElement>(sel: string) => ctx.properties.querySelector<T & Element>(sel) as unknown as T | null;
  const status = () => q(".testlab-page-status")!.textContent!;
  const settle = async () => {
    for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
  };
  const click = async (sel: string) => {
    (q(sel) as unknown as HTMLButtonElement).click();
    await settle();
  };
  const tap = async (face: number | null) => {
    viewport.onPick!({ face, shift: false });
    await settle();
  };
  const Event = (doc.defaultView as unknown as typeof globalThis).Event;
  const type = async (sel: string, value: string) => {
    const input = q(sel) as unknown as HTMLInputElement;
    input.value = value;
    input.dispatchEvent(new Event("change"));
    await settle();
  };
  const heat = () => readTestLab(project.workspaces.simulate).studies.find((s): s is HeatStudy => s.kind === "heat") ?? null;
  return { ctx, viewport, overlays, shown, coloured, looked, steps, graph, status, click, tap, type, settle, q, kernel, gone, heat };
}

// H4o: one of the kernel's too-many-points refusals, word for word.
const TOO_MANY = "The mesh would have 200000 nodes; the solver takes at most 150000. Try a larger mesh size; if the part has a wall much thinner than the size (which needs small elements there), make the wall thicker or test a smaller part.";

test("without ?heat the page is the stress page it was: no Strength or Heat choice", async () => {
  setHeatShown(false);
  const c = context();
  const page = mountTestLabPage(c.ctx);
  await page.ready;
  assert.equal(c.q("[data-testlab=kind-heat]"), null);
  assert.match(c.ctx.properties.textContent!, /^Strength test/);
  page.unmount();
  setHeatShown(null);
});

test("Heat: one undo step makes the heat study on the body the stress study tests, and an Undo's remount stays on Heat", async () => {
  setHeatShown(true);
  const c = context();
  const page = mountTestLabPage(c.ctx);
  await page.ready;
  assert.equal(c.q("[data-testlab=kind-static]")!.getAttribute("aria-pressed"), "true");
  await c.click("[data-testlab=kind-heat]");
  byHand(c.ctx.properties);
  assert.deepEqual(c.steps, ["Test Body 1", "Add heat study"]);
  assert.equal(c.heat()!.body!.label, "Body 1");
  assert.match(c.ctx.properties.textContent!, /^StrengthHeatHeat test/);
  assert.equal(c.q("[data-testlab=kind-heat]")!.getAttribute("aria-pressed"), "true");
  assert.match(c.status(), /Choose what the part is made of/);
  page.unmount();
  const again = mountTestLabPage(c.ctx);
  await again.ready;
  assert.match(c.ctx.properties.textContent!, /^StrengthHeatHeat test/, "the same graph: still on Heat");
  // Back to Strength: no new study, the stress one as it was.
  await c.click("[data-testlab=kind-static]");
  assert.deepEqual(c.steps, ["Test Body 1", "Add heat study"]);
  assert.match(c.ctx.properties.textContent!, /^StrengthHeatStrength test/);
  again.unmount();
  setHeatShown(null);
});

test("groups: added, their faces tapped (each one named undo step), painted, and a face moved between groups said in words", async () => {
  setHeatShown(true);
  const c = context();
  const page = mountTestLabPage(c.ctx);
  await page.ready;
  await c.click("[data-testlab=kind-heat]");
  byHand(c.ctx.properties);
  await c.click("[data-testlab=add-held]");
  assert.match(c.viewport.element.querySelector("#testlab-view-hint")!.textContent!, /^Tap the faces Hold 1 holds at its temperature\./);
  await c.tap(0);
  const hold = c.heat()!.held[0];
  assert.deepEqual(hold.faces.map((f) => f.label), ["Top face"]);
  assert.deepEqual(c.steps.slice(-2), ["Add a hold", "Pick Top face for Hold 1"]);
  assert.deepEqual(c.overlays.get(heatGroupOverlay(hold.id))!.marks, [{ target: { face: 0 }, severity: "info" }]);
  assert.equal(c.overlays.get(heatGroupOverlay(hold.id))!.label, "Hold 1: 20 °C");
  // A cooling tapped onto the held face takes it from the hold (the kernel's rule), and says so.
  await c.click("[data-testlab=add-cooler]");
  await c.tap(0);
  assert.equal(c.heat()!.held[0].faces.length, 0);
  assert.deepEqual(c.heat()!.cooled[0].faces.map((f) => f.label), ["Top face"]);
  assert.match(c.status(), /Top face was taken off Hold 1: a cooled face can't be held or cooled twice\./);
  assert.equal(c.overlays.has(heatGroupOverlay(hold.id)), false, "no tag for a hold with no face");
  // Tapped again: off the cooling, one step.
  await c.tap(0);
  assert.equal(c.heat()!.cooled[0].faces.length, 0);
  assert.equal(c.steps.at(-1), "Take Top face off Cooling 1");
  // A temperature out of range: refused in words, nothing recorded.
  const before = c.steps.length;
  await c.type("fieldset[data-kind=held] input[name=temperature]", "-300");
  assert.equal(c.steps.length, before);
  assert.match(c.status(), /Nothing is colder than absolute zero/);
  await c.type("fieldset[data-kind=held] input[name=temperature]", "80");
  assert.equal(c.heat()!.held[0].temperature, 80);
  assert.equal(c.steps.at(-1), "Change Hold 1");
  // How warm is that? (H5c): 80 °C lies between 37 °C and 100 °C, more than 2 K from each (no material chosen yet).
  const warm = () => c.ctx.properties.querySelector("fieldset[data-kind=held] .testlab-warm summary")?.textContent;
  assert.equal(warm(), "How warm is that? Between the human body (37 °C) and water boiling at sea level (100 °C).");
  await c.type("fieldset[data-kind=held] input[name=temperature]", "36");
  assert.equal(warm(), "How warm is that? About the human body (37 °C).");
  page.unmount();
  setHeatShown(null);
});

test("H5b: Cool every other face adds the rule with nothing to tap, paints the rest amber, follows a pick, and Run sends it", async () => {
  setHeatShown(true);
  const c = context();
  const page = mountTestLabPage(c.ctx);
  await page.ready;
  await c.click("[data-testlab=kind-heat]");
  byHand(c.ctx.properties);
  await c.type("select[name=heat-material]", "pla");
  await c.click("[data-testlab=add-held]");
  await c.tap(0);
  await c.click("[data-testlab=pick-heat][aria-pressed=true]");
  await c.click("[data-testlab=add-others]");
  const rule = c.heat()!.cooled[0];
  assert.equal(rule.others, true);
  assert.equal(c.steps.at(-1), "Cool every other face");
  // No picking: the hint is gone and the box has no Pick faces; the button is not offered twice.
  assert.equal(c.q("[data-testlab=pick-heat][aria-pressed=true]"), null);
  const box = c.q("fieldset[data-others=true]")!;
  assert.equal(box.querySelector("[data-testlab=pick-heat]"), null);
  assert.equal(c.q("[data-testlab=add-others]"), null);
  // The four stand-in faces: 0 held, so every other face is 1, 2 and 3, painted amber and counted in words.
  assert.deepEqual(c.overlays.get(heatGroupOverlay(rule.id))!.marks, [1, 2, 3].map((face) => ({ target: { face }, severity: "warning" })));
  assert.match(box.textContent!, /Still air at 20 °C \(5 W\/\(m²·K\)\) on every other face \(3 now\)/);
  assert.match(box.textContent!, /Every face not held, heated or cooled by another group/);
  // A room types its temperature (one undo step); the box then says which room and where its number comes from.
  await c.type("fieldset[data-others=true] select[name=room]", "car");
  assert.equal(c.heat()!.cooled[0].temperature, 60);
  assert.equal(c.steps.at(-1), "Change Cooling 1");
  assert.equal((c.q("fieldset[data-others=true] select[name=room]") as HTMLSelectElement).value, "car");
  assert.match(c.q("fieldset[data-others=true] .testlab-page-sources")!.textContent!, /Hot car: .*Arizona State University/);
  // A new fluid from H5b, with its source line.
  await c.type("fieldset[data-others=true] select[name=fluid]", "fan-heatsink");
  assert.equal(c.heat()!.cooled[0].fluid, "fan-heatsink");
  assert.match(c.q("fieldset[data-others=true] .testlab-page-sources")!.textContent!, /A fan through a heatsink: .*Table 1\.1/);
  // A face held: it leaves the rule at once.
  await c.click("fieldset[data-kind=held] [data-testlab=pick-heat]");
  await c.tap(3);
  await c.click("[data-testlab=pick-heat][aria-pressed=true]");
  assert.deepEqual(c.overlays.get(heatGroupOverlay(rule.id))!.marks.map((m) => (m.target as { face: number }).face), [1, 2]);
  await c.click("[data-testlab=run]");
  assert.deepEqual(c.kernel.tests.at(-1), { op: "heat_test", body: 71, test: { conductivity: 0.182, held: [{ faces: [0, 3], temperature: 20 }], cooled: [{ faces: [1, 2], coefficient: 50, ambient: 60 }] } });
  page.unmount();
  setHeatShown(null);
});

/** A heat study ready to run: PLA, Top face held at 80 °C, Front face in still air at 20 °C (faces apart: 0 and 2). */
async function readyStudy(c: ReturnType<typeof context>) {
  await c.click("[data-testlab=kind-heat]");
  byHand(c.ctx.properties);
  await c.type("select[name=heat-material]", "pla");
  await c.click("[data-testlab=add-held]");
  await c.tap(0);
  await c.type("fieldset[data-kind=held] input[name=temperature]", "80");
  await c.click("[data-testlab=add-cooler]");
  await c.tap(2);
  await c.click("[data-testlab=pick-heat][aria-pressed=true]");
}

test("Run: the kernel's heat test on the lent body, the card by hand, the view coloured coldest blue to hottest red", async () => {
  setHeatShown(true);
  const c = context();
  const page = mountTestLabPage(c.ctx);
  await page.ready;
  await readyStudy(c);
  await c.click("[data-testlab=run]");
  assert.deepEqual(c.kernel.tests, [{ op: "heat_test", body: 71, test: { conductivity: 0.182, held: [{ faces: [0], temperature: 80 }], cooled: [{ faces: [2], coefficient: 5, ambient: 20 }] } }]);
  assert.equal(c.q(".testlab-heat-extreme[data-which=hottest] .testlab-heat-extreme-value")!.textContent, "80 °C");
  assert.equal(c.q(".testlab-heat-extreme[data-which=coldest] .testlab-heat-extreme-value")!.textContent, "20 °C");
  // 80 °C is past PLA's 57 °C (its sheet's heat deflection temperature, core material.ts), under its 160 °C melting:
  // the page passes the material's limits through, so the softening words show as an alert.
  const limit = c.q(".testlab-heat-card .testlab-heat-limit")!;
  assert.equal(limit.getAttribute("role"), "alert");
  assert.equal(limit.getAttribute("data-past"), "softens");
  assert.equal(limit.querySelector("strong")!.textContent, "Too hot for PLA.");
  assert.equal(limit.querySelector(":scope > p")!.textContent, "80 °C at the hottest spot; PLA starts to soften and lose strength at 57 °C, so a real part may sag or bend out of shape there.");
  assert.equal(limit.querySelector<HTMLDetailsElement>("details.fold")!.open, false, "only the reason is folded");
  const lines = [...c.ctx.properties.querySelectorAll(".testlab-heat-card dt")].map((d, i) => `${d.textContent}: ${c.ctx.properties.querySelectorAll(".testlab-heat-card dd")[i].textContent}`);
  // The stand-in answer: the hold supplies 1 W, all of it carried away by the still air.
  assert.deepEqual(lines, [
    "Part: Body 1",
    "Made of: PLA (lets heat through at 0.182 W/(m·K))",
    "Hold 1: Held at 80 °C on 1 face: puts 1 W in",
    "Cooling 1: Still air at 20 °C (5 W/(m²·K)) on 1 face: takes 1 W away",
  ]);
  assert.equal(c.q(".testlab-heat-outside"), null);
  // The colours: one triangle, its corners at 80, 50 and 20 °C on the scale from 20 to 80: red, the middle stop
  // (green), blue (run.ts SCALE_COLOURS 4, 2 and 0).
  const want = [0.85, 0.15, 0.12, 0.2, 0.75, 0.3, 0.13, 0.33, 0.85];
  const got = c.coloured.at(-1)!;
  assert.equal(got.length, want.length);
  want.forEach((w, i) => assert.ok(Math.abs(got[i] - w) < 1e-12, `colour ${i}: ${got[i]} against ${w}`));
  assert.equal(c.overlays.has(HOTTEST_OVERLAY) && c.overlays.has(COLDEST_OVERLAY), true);
  assert.match(c.q(".testlab-page-state")!.textContent!, /Up to date with the design/);
  // A design edit marks it out of date: the result stays, marked; the view shows the part as it is.
  c.graph.changed("feature-1");
  await c.settle();
  assert.equal(c.q(".testlab-results")!.getAttribute("data-stale"), "true");
  assert.equal(c.graph.isStale(studyNode(c.heat()!.id)), true);
  assert.equal(c.overlays.has(HOTTEST_OVERLAY), false);
  page.unmount();
  setHeatShown(null);
});

test("Export test file (H4e): the heat run saved whole, read back, every part as the Run had it", async () => {
  setHeatShown(true);
  const c = context();
  const page = mountTestLabPage(c.ctx);
  await page.ready;
  await readyStudy(c);
  await c.click("[data-testlab=run]");
  // The record asked the kernel for its version and the part's STEP on the same lent body (71) the test ran on.
  assert.deepEqual(c.kernel.records, [
    { op: "kernel_version", body: undefined },
    { op: "body_step", body: 71 },
  ]);
  // The browser's download caught where it is made (the Blob's text, the link's name), as the stress journey does.
  const win = c.ctx.properties.ownerDocument.defaultView!;
  let blob: Blob | null = null;
  let name = "";
  win.URL.createObjectURL = ((b: Blob) => ((blob = b), "blob:test")) as typeof win.URL.createObjectURL;
  win.URL.revokeObjectURL = () => {};
  const click0 = win.HTMLAnchorElement.prototype.click;
  win.HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
    name = this.download;
  };
  await c.click(".testlab-heat-card [data-testlab=export-file]");
  win.HTMLAnchorElement.prototype.click = click0;
  assert.equal(c.q(".testlab-heat-card .testlab-results-copied")!.textContent, "Test file saved.");
  assert.equal(name, "body-1.testlab.json");
  const file = readTestFile(await (blob as unknown as Blob).text());
  assert.equal(file.kind, "heat");
  assert.ok(file.kind === "heat");
  assert.equal(file.version, TEST_FILE_VERSION);
  assert.deepEqual(file.about, HEAT_ABOUT);
  assert.equal(file.kernel.version, "0.0.0-stand-in");
  assert.equal(file.part.step, "ISO-10303-21;\nEND-ISO-10303-21;\n");
  assert.deepEqual(file.part.faces.map((f) => f.label), ["Top face", "Bottom face", "Front face", "Back face"]);
  // Each stand-in face is the right triangle (i,0,0), (i+1,0,0), (i,1,0): legs 1 and 1, so ½ · 1 · 1 = 0.5 mm², normal +z.
  assert.deepEqual(file.part.faces.map((f) => [f.area, ...f.normal]), [0, 1, 2, 3].map(() => [0.5, 0, 0, 1]));
  // The test exactly as the kernel got it, and its whole answer; PLA's 0.182 W/(m·K) both in the material and sent.
  assert.deepEqual(file.sent, c.kernel.tests[0].test);
  assert.deepEqual(file.answer, standInHeat(c.kernel.tests[0].test));
  assert.equal(file.material.id, "pla");
  assert.equal(file.material.thermal.conductivity, 0.182);
  assert.equal(file.studyId, c.heat()!.id);
  assert.match(file.summary, /^TestLab heat result: hottest 80 °C, coldest 20 °C\nHot for PLA: the hottest place, 80 °C, is past 57 °C, where PLA starts to soften and lose strength\. [^\n]+\nPart: Body 1\n/);
  page.unmount();
  setHeatShown(null);
});

test("an answer that strays past the temperatures set is shown with the warning, never clamped", async () => {
  setHeatShown(true);
  const c = context();
  c.kernel.answer = (t) => standInHeat(t, { coldest: 17, temperature: [80, 50, 17], outside: 3 });
  const page = mountTestLabPage(c.ctx);
  await page.ready;
  await readyStudy(c);
  await c.click("[data-testlab=run]");
  assert.equal(c.q(".testlab-heat-extreme[data-which=coldest] .testlab-heat-extreme-value")!.textContent, "17 °C");
  assert.match(c.q(".testlab-heat-outside")!.textContent!, /goes 3 °C past the temperatures you set/);
  page.unmount();
  setHeatShown(null);
});

test("an answer whose heat books don't balance, or a kernel refusal, shows no result, only words", async () => {
  setHeatShown(true);
  const c = context();
  c.kernel.answer = (t) => standInHeat(t, { convected: [0.9] });
  const page = mountTestLabPage(c.ctx);
  await page.ready;
  await readyStudy(c);
  await c.click("[data-testlab=run]");
  assert.equal(c.q(".testlab-results"), null);
  assert.match(c.status(), /didn't check out \(the heat put in and taken out don't balance\)/);
  c.kernel.answer = () => new Error("the part is too thin to mesh");
  await c.click("[data-testlab=run]");
  assert.equal(c.q(".testlab-results"), null);
  assert.match(c.status(), /Not run: the part is too thin to mesh/);
  page.unmount();
  setHeatShown(null);
});

test("Run refuses in words before calling the kernel: no body, no material, touching faces held at two temperatures", async () => {
  setHeatShown(true);
  const c = context(2);
  const page = mountTestLabPage(c.ctx);
  await page.ready;
  // Two bodies: nothing is tested until one is picked. Heat first, then Body 1 picked from the list.
  await c.click("[data-testlab=kind-heat]");
  assert.equal(c.heat()!.body, null);
  assert.match(c.ctx.properties.textContent!, /Pick the part you want to test from the list/);
  assert.equal(c.q("[data-testlab=run]"), null, "no Run before there is a part");
  const radio = c.ctx.browser.querySelector("input[type=radio]") as HTMLInputElement;
  radio.checked = true;
  radio.dispatchEvent(new (c.ctx.browser.ownerDocument.defaultView as unknown as typeof globalThis).Event("change"));
  await c.settle();
  assert.equal(c.heat()!.body!.label, "Body 1");
  assert.equal(c.steps.at(-1), "Test Body 1");
  byHand(c.ctx.properties);
  await c.click("[data-testlab=add-held]");
  await c.tap(0);
  await c.click("[data-testlab=add-held]");
  await c.tap(1);
  await c.type("fieldset[data-kind=held]:last-of-type input[name=temperature]", "60");
  await c.click("[data-testlab=run]");
  assert.equal(c.kernel.tests.length, 0);
  assert.match(c.status(), /^Not run: fix what is said below first\./);
  assert.match(c.status(), /Choose what the part is made of\./);
  await c.type("select[name=heat-material]", "pla");
  await c.click("[data-testlab=run]");
  assert.equal(c.kernel.tests.length, 0);
  // Faces 0 and 1 share the point (1, 0, 0) on the stand-in body.
  assert.match(c.status(), /Top face \(Hold 1\) and Bottom face \(Hold 2\) touch but are held at different temperatures/);
  page.unmount();
  setHeatShown(null);
});

test("Cancel while the kernel works: stopped, nothing shown; an edit during a Run drops its answer", async () => {
  setHeatShown(true);
  const c = context();
  const page = mountTestLabPage(c.ctx);
  await page.ready;
  await readyStudy(c);
  c.kernel.hold = true;
  await c.click("[data-testlab=run]");
  assert.ok(c.q("[data-testlab=cancel]"));
  // The heat test's steps on the bar (11 Dec): getting ready, making the mesh, solving, working out the heat flow.
  const track = () => c.q(".testlab-page-progress [role=progressbar]")!;
  assert.equal(track().getAttribute("aria-valuetext"), "Step 1 of 4: Getting the part ready…");
  c.kernel.stage!("flux");
  assert.equal(track().getAttribute("aria-valuetext"), "Step 4 of 4: Working out the heat flow…");
  assert.equal(track().getAttribute("aria-valuenow"), "75");
  await c.click("[data-testlab=cancel]");
  assert.equal(c.kernel.stopped, 1);
  c.kernel.release!();
  await c.settle();
  assert.match(c.status(), /Stopped: nothing was worked out\./);
  assert.equal(c.q(".testlab-results"), null);
  await c.click("[data-testlab=run]");
  await c.type("fieldset[data-kind=held] input[name=temperature]", "90");
  c.kernel.release!();
  await c.settle();
  assert.match(c.status(), /The set-up changed while it ran/);
  assert.equal(c.q(".testlab-results"), null);
  page.unmount();
  setHeatShown(null);
});

/** A tetrahedron 10 mm along each world axis from the origin, each face its own (faces 0 z = 0, 1 y = 0, 2 x = 0, 3 the slope). */
function tetraMesh(): DisplayMesh {
  const P = [[0, 0, 0], [10, 0, 0], [0, 10, 0], [0, 0, 10]];
  const T = [[0, 2, 1], [0, 1, 3], [0, 3, 2], [1, 2, 3]];
  const positions = T.flatMap((t) => t.flatMap((i) => P[i]));
  return { positions, normals: positions.map(() => 0), indices: T.flatMap((_, f) => [3 * f, 3 * f + 1, 3 * f + 2]), triangle_faces: [0, 1, 2, 3], edge_lines: [], edge_line_edges: [] };
}

test("Mesh (H4f): Normal sends no size; Fine sends the part's own size halved, one undo step, kept in the project", async () => {
  setHeatShown(true);
  const c = context(1, tetraMesh());
  const page = mountTestLabPage(c.ctx);
  await page.ready;
  await readyStudy(c);
  assert.equal(c.q<HTMLSelectElement>("select[name=heat-mesh]")!.value, "normal");
  assert.match(c.q(".testlab-heat-mesh .testlab-page-words")!.textContent!, /^Normal: the size TestLab picks/);
  await c.click("[data-testlab=run]");
  assert.equal("size" in c.kernel.tests[0].test, false);
  await c.type("select[name=heat-mesh]", "fine");
  assert.equal(c.steps.at(-1), "Detail: fine");
  assert.equal(c.heat()!.mesh, "fine");
  assert.match(c.q(".testlab-heat-mesh .testlab-page-words")!.textContent!, /^Fine: half the usual size/);
  await c.click("[data-testlab=run]");
  // By hand, the smallest of the boxes: along the slope's normal t = (1, 1, 1)/√3; no flat face is square to that, so
  // its partner is x made square to it, (2, −1, −1)/√6; the third t × partner = (0, 1, −1)/√2. The corners along them:
  // t: 0 and 10/√3 → 5.774 wide; first: 0, 20/√6, −10/√6 → 30/√6 = 12.247; second: ±10/√2 → 14.142. Thinnest 5.774,
  // diagonal √(150 + 200 + 33.3) = 19.58: max(2.887, 0.33) = 2.887 under 5.774/1.5 = 3.849, so 2.887 mm (the world's box,
  // 10 × 10 × 10, would say 5). Fine: half, 1.443…, three figures down 1.44.
  assert.equal(c.kernel.tests[1].test.size, 1.44);
  assert.equal(meshSizeOf("fine", tetraMesh()), 1.44);
  assert.match(c.q(".testlab-results-how")!.textContent!, /A fine mesh of 1 tetrahedra/);
  await c.type("select[name=heat-mesh]", "coarse");
  await c.click("[data-testlab=run]");
  // Coarse: twice 2.887 = 5.77 is past 5.774/1.5 = 3.849, so 3.84.
  assert.equal(c.kernel.tests[2].test.size, 3.84);
  page.unmount();
  setHeatShown(null);
});

test("Mesh (H4f): a part that can't be measured refuses Fine in words; a kernel refusal of Fine says Normal asks less", async () => {
  setHeatShown(true);
  const c = context(); // the stand-in body is flat: no thickness to size a mesh by
  const page = mountTestLabPage(c.ctx);
  await page.ready;
  await readyStudy(c);
  await c.type("select[name=heat-mesh]", "fine");
  await c.click("[data-testlab=run]");
  assert.equal(c.kernel.tests.length, 0);
  assert.match(c.status(), /Not run: the part's size can't be measured, so the Fine mesh can't be sized: choose Normal/);
  const d = context(1, tetraMesh());
  const page2 = (page.unmount(), mountTestLabPage(d.ctx));
  await page2.ready;
  await readyStudy(d);
  await d.type("select[name=heat-mesh]", "fine");
  d.kernel.answer = () => new KernelError({ kind: "invalid-input", message: "The mesh is too big.", inputs: [] });
  await d.click("[data-testlab=run]");
  assert.match(d.status(), /Not run: The mesh is too big\. This was with the Fine mesh: Normal asks for about an eighth of the points\./);
  // Normal's refusal says no more than the kernel's words.
  await d.type("select[name=heat-mesh]", "normal");
  await d.click("[data-testlab=run]");
  assert.match(d.status(), /Not run: The mesh is too big\.$/);
  // H4o: the kernel's too-many-points refusal said in TestLab's words (too-big.ts), no thicker wall, no mesh size.
  d.kernel.answer = () => new KernelError({ kind: "invalid-input", message: TOO_MANY, inputs: [] });
  await d.type("select[name=heat-mesh]", "coarse");
  await d.click("[data-testlab=run]");
  assert.equal(d.status(), "Not run: This part's Coarse mesh needs more points than TestLab can solve (at most 150,000). A mesh's points must be about as close together as the part's thinnest walls and smallest details are small, so a part that is large for how thin it is needs a great many.");
  page2.unmount();
  setHeatShown(null);
});

test("Show (H4f): the hottest and coldest buttons turn the view to their dots; out of date, no buttons", async () => {
  setHeatShown(true);
  const c = context();
  const asked: (readonly number[])[] = [];
  c.viewport.lookAtPlace = (p) => (asked.push(p), { centre: [...p], radius: 1 });
  const page = mountTestLabPage(c.ctx);
  await page.ready;
  await readyStudy(c);
  await c.click("[data-testlab=run]");
  assert.equal(c.q("[data-testlab=show-hottest]")!.getAttribute("aria-label"), "Show the hottest place on the part");
  await c.click("[data-testlab=show-hottest]");
  await c.click("[data-testlab=show-coldest]");
  // The stand-in answer: hottest at (0, 0, 0), coldest at (0, 1, 0), both points of its surface, where the dots are.
  assert.deepEqual(asked, [
    [0, 0, 0],
    [0, 1, 0],
  ]);
  assert.deepEqual(c.overlays.get(HOTTEST_OVERLAY)!.places![0].point, [0, 0, 0]);
  // A view with no lookAtPlace frames the whole part instead.
  c.viewport.lookAtPlace = undefined;
  await c.click("[data-testlab=show-coldest]");
  assert.equal(c.looked.at(-1), "fit");
  c.graph.changed("feature-1");
  await c.settle();
  assert.equal(c.q("[data-testlab=show-hottest]"), null);
  page.unmount();
  setHeatShown(null);
});

test("Show (H4f): a dot the kernel puts inside the part is shown at the nearest point of its surface", () => {
  const surface = { points: [0, 0, 0, 4, 0, 0, 0, 4, 0], hottestAt: [3.9, 0.2, -1], coldestAt: [0.1, 0.1, 0.1] };
  const r = { answer: surface } as unknown as Parameters<typeof heatPlace>[0];
  // Nearest of the three to (3.9, 0.2, −1): (4, 0, 0), 1.02 away against (0, 0, 0) 3.9+ and (0, 4, 0) 5.4+.
  assert.deepEqual(heatPlace(r, "hottest"), [4, 0, 0]);
  assert.deepEqual(heatPlace(r, "coldest"), [0, 0, 0]);
});

test("the stray warning (H4m) points a Normal or Coarse run at Check the mesh, never promising Fine shrinks it", () => {
  const r = (outside: number, mesh: "coarse" | "normal" | "fine") => ({ answer: { outside, size: 2.5 }, test: { conductivity: 0.182 }, setUp: { mesh } });
  assert.match(outsideWords(r(2, "normal"))!, /Check the mesh, under the result, runs Fine and shows whether it clears\.$/);
  assert.match(outsideWords(r(2, "coarse"))!, /Check the mesh/);
  assert.doesNotMatch(outsideWords(r(2, "fine"))!, /Check the mesh|Run it again|shrink/);
  assert.equal(outsideWords(r(0, "normal")), null);
});

test("Check the mesh (H4k): after a Normal Run only Fine is solved, the verdict shown under the result; Coarse solves both", async () => {
  setHeatShown(true);
  const c = context(1, tetraMesh());
  const page = mountTestLabPage(c.ctx);
  await page.ready;
  await readyStudy(c);
  await c.click("[data-testlab=run]");
  assert.equal(c.kernel.tests.length, 1);
  assert.match(c.q(".testlab-heat-results .testlab-meshcheck .testlab-meshcheck-about")!.textContent!, /hottest, the coldest and the heat moved/);
  // Fine's stand-in answer: the coldest 23 °C instead of 20 (3 K of the 60 °C span, 5%: settled at the edge) and the
  // hold's watts 1 → 1.2 (20%: rose, not settled).
  c.kernel.answer = (t) => (t.size !== undefined ? standInHeat(t, { coldest: 23, temperature: [80, 50, 23], supplied: [1.2], convected: [1.2] }) : standInHeat(t));
  await c.click("[data-testlab=check-mesh]");
  assert.equal(c.kernel.tests.length, 2);
  assert.equal(c.kernel.tests[1].test.size, 1.44); // Fine on the tetrahedron, as H4f's Mesh test works by hand
  assert.equal(c.kernel.tests[1].body, 71);
  assert.equal(c.q(".testlab-meshcheck-verdict")!.textContent, "Less sure: a finer check changes the heat moved from 1 W to 1.2 W.");
  assert.equal(c.q(".testlab-meshcheck-details .testlab-meshcheck-moved")!.textContent, "Not settled: the heat moved changed by more than 5% from Normal to Fine.");
  const lines = [...c.ctx.properties.querySelectorAll(".testlab-meshcheck-lines li")].map((l) => l.textContent);
  assert.equal(lines[2], "Coldest: 20 °C on Normal, 23 °C on Fine (3 °C, 5% of the 60 °C span): settled.");
  assert.match(lines[3]!, /^Heat moved: 1 W on Normal, 1\.2 W on Fine \(20%\): rose, not settled\./);
  // The result above is still the Run's own: coldest 20 °C.
  assert.equal(c.q(".testlab-heat-extreme[data-which=coldest] .testlab-heat-extreme-value")!.textContent, "20 °C");
  // A Coarse Run: the check solves Normal (no size) and Fine.
  await c.type("select[name=heat-mesh]", "coarse");
  assert.equal(c.q(".testlab-meshcheck-verdict"), null, "a new set-up drops the old check");
  await c.click("[data-testlab=run]");
  const before = c.kernel.tests.length;
  await c.click("[data-testlab=check-mesh]");
  assert.deepEqual(c.kernel.tests.slice(before).map((t) => t.test.size), [undefined, 1.44]);
  assert.ok(c.q(".testlab-meshcheck-verdict"));
  // A Fine Run: the check solves only Normal.
  await c.type("select[name=heat-mesh]", "fine");
  await c.click("[data-testlab=run]");
  const fine = c.kernel.tests.length;
  await c.click("[data-testlab=check-mesh]");
  assert.deepEqual(c.kernel.tests.slice(fine).map((t) => t.test.size), [undefined]);
  page.unmount();
  setHeatShown(null);
});

test("Show Fine's result (H4l): the check's Fine run in the Run's place, its card and file; back; a new Run, a Fine Run, an edit", async () => {
  setHeatShown(true);
  const c = context(1, tetraMesh());
  const page = mountTestLabPage(c.ctx);
  await page.ready;
  await readyStudy(c);
  await c.click("[data-testlab=run]");
  // Fine's stand-in answer: coldest 17 °C, 3 K below the 20 °C air (outside 3): the span 80 − 17 = 63 K, the stray
  // 3/63 = 4.76% of it, within 5%; the coldest moved 3 K, 4.76% too: settled; the hold's watts the same (1 W).
  c.kernel.answer = (t) => (t.size !== undefined ? standInHeat(t, { coldest: 17, temperature: [80, 50, 17], outside: 3 }) : standInHeat(t));
  await c.click("[data-testlab=check-mesh]");
  assert.equal(c.q(".testlab-meshcheck-verdict")!.textContent, "Fairly sure: a finer check gives about the same temperatures and heat moved, but it goes 3 °C past the temperatures you set, which the real part can't do.");
  assert.equal(c.q(".testlab-meshcheck-details .testlab-meshcheck-moved")!.textContent, "Settled: the hottest, the coldest and the heat moved each changed by 5% or less from Normal to Fine.");
  const lines = () => [...c.ctx.properties.querySelectorAll(".testlab-meshcheck-lines li")].map((l) => l.textContent);
  assert.equal(
    lines().at(-2),
    "Fine's answer goes 3 °C (4.76% of the 63 °C span) past the temperatures you set, which the real part can't do, though Normal's stays within them. So near where it strays, Fine's temperatures are off by at least that much, within 5% of the span.",
  );
  const coldest = () => c.q(".testlab-heat-extreme[data-which=coldest] .testlab-heat-extreme-value")!.textContent;
  assert.equal(coldest(), "20 °C");
  const shownMeshes = c.shown.length;
  await c.click("[data-testlab=show-fine]");
  assert.equal(c.kernel.tests.length, 2, "nothing more is solved");
  assert.equal(c.q(".testlab-heat-results h3")!.textContent, "Fine result");
  assert.equal(c.q<HTMLElement>(".testlab-heat-results")!.dataset.shown, "fine");
  assert.equal(coldest(), "17 °C");
  assert.match(c.q(".testlab-heat-outside")!.textContent!, /goes 3 °C past the temperatures you set/);
  assert.doesNotMatch(c.q(".testlab-heat-outside")!.textContent!, /Run it again/, "Fine's own warning asks for no Fine run");
  const dd = [...c.ctx.properties.querySelectorAll(".testlab-heat-card dt")].map((d, i) => `${d.textContent}: ${c.ctx.properties.querySelectorAll(".testlab-heat-card dd")[i].textContent}`);
  assert.equal(dd.at(-1), "Mesh: Fine, from Check the mesh (not the run you made)");
  assert.match(c.q(".testlab-results-how")!.textContent!, /A fine mesh of 1 tetrahedra/);
  assert.equal([...c.ctx.properties.querySelectorAll(".testlab-meshcheck > .testlab-meshcheck-why")].at(-1)!.textContent, "The result above is Fine's run from this check, not the run you made: Back to your run shows yours again.");
  assert.equal(c.q("[data-testlab=show-fine]")!.textContent, "Back to your run");
  assert.ok(c.shown.length > shownMeshes, "the view shows Fine's mesh");
  // Its test file: Fine's test as sent (size 1.44) and the study in the file's project on Fine, so the re-run's study
  // turns into exactly that test; the study on the page is untouched (still Normal).
  const win = c.ctx.properties.ownerDocument.defaultView!;
  let blob: Blob | null = null;
  win.URL.createObjectURL = ((b: Blob) => ((blob = b), "blob:test")) as typeof win.URL.createObjectURL;
  win.URL.revokeObjectURL = () => {};
  const click0 = win.HTMLAnchorElement.prototype.click;
  win.HTMLAnchorElement.prototype.click = function () {};
  await c.click(".testlab-heat-card [data-testlab=export-file]");
  win.HTMLAnchorElement.prototype.click = click0;
  const file = readTestFile(await (blob as unknown as Blob).text());
  assert.ok(file.kind === "heat");
  assert.deepEqual(file.sent, c.kernel.tests[1].test);
  assert.equal(file.sent.size, 1.44);
  assert.equal(file.answer.coldest, 17);
  assert.equal(readTestLab((file.project as { workspaces: { simulate: unknown } }).workspaces.simulate).studies.find((x) => x.id === file.studyId)!.mesh, "fine");
  assert.match(file.summary, /\nMesh: Fine, from Check the mesh \(not the run you made\)\n/);
  assert.equal(c.heat()!.mesh, "normal");
  // Back to your run: the Run's own again.
  await c.click("[data-testlab=show-fine]");
  assert.equal(c.q(".testlab-heat-results h3")!.textContent, "Result");
  assert.equal(coldest(), "20 °C");
  assert.equal(c.q("[data-testlab=show-fine]")!.textContent, "Show Fine's result");
  // Shown Fine, then a new Run: its own result, and the old check (and its Fine run) gone.
  await c.click("[data-testlab=show-fine]");
  await c.click("[data-testlab=run]");
  assert.equal(c.q(".testlab-heat-results h3")!.textContent, "Result");
  assert.equal(c.q("[data-testlab=show-fine]"), null);
  // An edit to the design: out of date, the swap off.
  await c.click("[data-testlab=check-mesh]");
  await c.click("[data-testlab=show-fine]");
  c.graph.changed("feature-1");
  await c.settle();
  assert.equal(c.q(".testlab-heat-results h3")!.textContent, "Fine result (out of date)");
  assert.equal(c.q<HTMLButtonElement>("[data-testlab=show-fine]")!.disabled, true);
  // A Fine Run: its check solves only Normal, and offers no Fine result (the Run is Fine).
  c.graph.changed("feature-1");
  await c.type("select[name=heat-mesh]", "fine");
  await c.click("[data-testlab=run]");
  await c.click("[data-testlab=check-mesh]");
  assert.ok(c.q(".testlab-meshcheck-verdict"));
  assert.equal(c.q("[data-testlab=show-fine]"), null);
  page.unmount();
  setHeatShown(null);
});

test("Check the mesh (H4k): a bad answer or a kernel refusal is said in the section; Cancel stops it; an edit meanwhile drops it", async () => {
  setHeatShown(true);
  const c = context(1, tetraMesh());
  const page = mountTestLabPage(c.ctx);
  await page.ready;
  await readyStudy(c);
  await c.click("[data-testlab=run]");
  c.kernel.answer = (t) => standInHeat(t, { convected: [5] }); // books off by 4 W
  await c.click("[data-testlab=check-mesh]");
  assert.match(c.q(".testlab-meshcheck-refused")!.textContent!, /^Not checked: TestLab's answer didn't check out/);
  c.kernel.answer = () => new KernelError({ kind: "invalid-input", message: "The mesh is too big.", inputs: [] });
  await c.click("[data-testlab=check-mesh]");
  assert.equal(c.q(".testlab-meshcheck-refused")!.textContent, "Not checked: The mesh is too big. This was with the Fine mesh: Normal asks for about an eighth of the points.");
  // H4o: the kernel's too-many-points refusal of the Fine run, in TestLab's words.
  c.kernel.answer = () => new KernelError({ kind: "invalid-input", message: TOO_MANY, inputs: [] });
  await c.click("[data-testlab=check-mesh]");
  assert.equal(c.q(".testlab-meshcheck-refused")!.textContent, "Not checked: This part's Fine mesh needs more points than TestLab can solve (at most 150,000). Normal asks for about an eighth of the points.");
  c.kernel.answer = (t) => standInHeat(t);
  c.kernel.hold = true;
  await c.click("[data-testlab=check-mesh]");
  assert.equal(c.q<HTMLButtonElement>("[data-testlab=check-mesh]")!.disabled, true);
  await c.click("[data-testlab=cancel]");
  c.kernel.release!();
  await c.settle();
  assert.match(c.status(), /Stopped/);
  await c.click("[data-testlab=check-mesh]");
  await c.type("fieldset[data-kind=held] input[name=temperature]", "90");
  c.kernel.release!();
  await c.settle();
  assert.match(c.status(), /The set-up changed while the mesh was checked/);
  assert.equal(c.q(".testlab-meshcheck-verdict"), null);
  page.unmount();
  setHeatShown(null);
});

test("Probe (H5a): a tap on a heat result reads the temperature there, worked by hand; no sharp-spot words for heat; an edit clears it", async () => {
  setHeatShown(true);
  const c = context();
  const page = mountTestLabPage(c.ctx);
  await page.ready;
  await readyStudy(c);
  await c.click("[data-testlab=run]");
  // The stand-in answer: the triangle (0,0,0), (1,0,0), (0,1,0) at 80, 50 and 20 °C. At (0.25, 0.25, 0) the weights are
  // 1 − 0.25 − 0.25 = 0.5 on the first corner and 0.25 on each other: 0.5·80 + 0.25·50 + 0.25·20 = 40 + 12.5 + 5 = 57.5 °C.
  c.viewport.onPick!({ face: 0, shift: false, hit: [0.25, 0.25, 0] });
  await c.settle();
  assert.equal(c.viewport.pins.length, 1);
  const label = c.viewport.pins[0].element;
  assert.equal(label.querySelector(".testlab-probe-value")!.textContent, "57.5 °C");
  assert.equal(label.classList.contains("testlab-probe-near"), false);
  assert.match(c.q(".testlab-probe-list li")!.textContent!, /^1: 57\.5 °C✕$/);
  c.graph.changed("feature-1");
  await c.settle();
  assert.deepEqual(c.viewport.pins, []);
  page.unmount();
  setHeatShown(false);
});

/** Every "°C" in `text` must be a quote with its °F after it ("5 °C (41 °F)") or a rate ("°C/min"): the °F page's rule (H5c2). */
const bareCelsius = (text: string): string[] => [...text.matchAll(/.{0,30}°C(?! \([^)]*°F\))(?!\/).{0,10}/g)].map((m) => m[0]);

/** The page's words a person meets: its text, every box's label and tooltip, the options, and the view's legend. */
function pageWords(c: ReturnType<typeof context>): string {
  const attrs = [...c.ctx.properties.querySelectorAll("[aria-label], [title]")].flatMap((e) => [e.getAttribute("aria-label") ?? "", e.getAttribute("title") ?? ""]);
  const legend = [...c.overlays.values()].flatMap((o) => [o.label, o.detail ?? ""]);
  return [c.ctx.properties.textContent ?? "", ...attrs, ...legend].join("\n");
}

test("°F (H5c2): typed and shown in °F, kept and sent in °C; every word on the page in °F; °C again on the Settings event", async () => {
  setHeatShown(true);
  const c = context(1, tetraMesh());
  const doc = c.ctx.properties.ownerDocument;
  doc.documentElement.dataset.temperature = "F"; // as Settings > General > Temperatures wears it (packages/ui temperature-choice.ts)
  const page = mountTestLabPage(c.ctx);
  await page.ready;
  await c.click("[data-testlab=kind-heat]");
  byHand(c.ctx.properties);
  await c.type("select[name=heat-material]", "pla");
  await c.click("[data-testlab=add-held]");
  await c.tap(0);
  const held = "fieldset[data-kind=held] input[name=temperature]";
  // A new hold starts at 20 °C: 20 × 9/5 + 32 = 36 + 32 = 68 °F in the box, its unit beside it.
  assert.equal(c.q<HTMLInputElement>(held)!.value, "68");
  assert.equal(c.q(held)!.getAttribute("aria-label"), "Hold 1 temperature, °F");
  assert.equal(c.q("fieldset[data-kind=held] .testlab-heat-unit")!.textContent, "°F");
  // Boiling water typed as 212 °F is kept as (212 − 32) × 5/9 = 180 × 5/9 = 100 °C, and shows as 212 again.
  await c.type(held, "212");
  assert.equal(c.heat()!.held[0].temperature, 100);
  assert.equal(c.q<HTMLInputElement>(held)!.value, "212");
  assert.match(c.q("fieldset[data-kind=held] .testlab-page-words")!.textContent!, /^Held at 212 °F on 1 face$/);
  assert.equal(c.overlays.get(heatGroupOverlay(c.heat()!.held[0].id))!.label, "Hold 1: 212 °F");
  // Below absolute zero, refused in the unit it was typed in: −273.15 °C is −273.15 × 9/5 + 32 = −491.67 + 32 = −459.67 °F.
  const steps = c.steps.length;
  await c.type(held, "-459.68");
  assert.match(c.status(), /Nothing is colder than absolute zero, −459\.67 °F\./);
  assert.equal(c.heat()!.held[0].temperature, 100, "a refused temperature changes nothing");
  assert.equal(c.steps.length, steps);
  // Exactly absolute zero typed in °F is taken: it lands on −273.15 °C exactly (core temperature.ts), not a round-off past it.
  await c.type(held, "-459.67");
  assert.equal(c.heat()!.held[0].temperature, -273.15);
  // 18,032 °F is the top (10,000 °C); a hundredth past it is refused, in °F.
  await c.type(held, "18032");
  assert.equal(c.heat()!.held[0].temperature, 10_000);
  await c.type(held, "18032.01");
  assert.match(c.status(), /A temperature can be at most 18,032 °F: nothing stays solid that hot\./);
  await c.type(held, "212");
  // The cooling: still air at 20 °C = 68 °F; a body's 98.6 °F typed is 37 °C kept, 98.6 shown (not 98.60000000000001).
  await c.click("[data-testlab=add-cooler]");
  await c.tap(2);
  await c.click("[data-testlab=pick-heat][aria-pressed=true]");
  const fluid = "fieldset[data-kind=cooled] input[name=temperature]";
  assert.equal(c.q<HTMLInputElement>(fluid)!.value, "68");
  assert.equal(c.q<HTMLSelectElement>("fieldset[data-kind=cooled] select[name=room]")!.selectedOptions[0].textContent, "Room, 68 °F");
  await c.type(fluid, "98.6");
  assert.equal(c.heat()!.cooled[0].temperature, 37);
  assert.equal(c.q<HTMLInputElement>(fluid)!.value, "98.6");
  await c.type(fluid, "68");
  assert.equal(c.heat()!.cooled[0].temperature, 20);
  assert.deepEqual(bareCelsius(pageWords(c)), [], "the set-up says no bare °C");
  // Run: the kernel gets °C, as ever.
  await c.click("[data-testlab=run]");
  assert.deepEqual(c.kernel.tests[0].test.held, [{ faces: [0], temperature: 100 }]);
  assert.deepEqual(c.kernel.tests[0].test.cooled, [{ faces: [2], coefficient: 5, ambient: 20 }]);
  // The stand-in's 80 °C hottest is 144 + 32 = 176 °F; its 20 °C coldest 68 °F; PLA softens at 57 °C, 102.6 + 32 = 134.6 °F.
  assert.equal(c.q(".testlab-heat-extreme[data-which=hottest] .testlab-heat-extreme-value")!.textContent, "176 °F");
  assert.equal(c.q(".testlab-heat-extreme[data-which=coldest] .testlab-heat-extreme-value")!.textContent, "68 °F");
  assert.match(c.q(".testlab-heat-card .testlab-heat-limit")!.textContent!, /^Too hot for PLA\.176 °F at the hottest spot; PLA starts to soften and lose strength at 134\.6 °F/);
  const card = [...c.ctx.properties.querySelectorAll(".testlab-heat-card dd")].map((d) => d.textContent);
  assert.ok(card.includes("Held at 212 °F on 1 face: puts 1 W in"), card.join(" | "));
  assert.ok(card.includes("Still air at 68 °F (5 W/(m²·K)) on 1 face: takes 1 W away"), card.join(" | "));
  assert.equal(c.overlays.get(HOTTEST_OVERLAY)!.detail, "The red dot is the hottest place: 176 °F.");
  // A probe at the middle of the hottest corner's weights: 57.5 °C (the H5a test by hand) is 103.5 + 32 = 135.5 °F.
  c.viewport.onPick!({ face: 0, shift: false, hit: [0.25, 0.25, 0] });
  await c.settle();
  assert.equal(c.viewport.pins[0].element.querySelector(".testlab-probe-value")!.textContent, "135.5 °F");
  // Check the mesh: Fine's coldest 23 °C = 73.4 °F; the change, 3 K, is 3 × 9/5 = 5.4 °F (no + 32); the span runs from the
  // fluid's 20 °C to the hold's 100 °C, 80 K, which is 80 × 9/5 = 144 °F; 3 / 80 = 3.75% in either unit.
  c.kernel.answer = (t) => (t.size !== undefined ? standInHeat(t, { coldest: 23, temperature: [80, 50, 23], supplied: [1.2], convected: [1.2] }) : standInHeat(t));
  await c.click("[data-testlab=check-mesh]");
  const lines = [...c.ctx.properties.querySelectorAll(".testlab-meshcheck-lines li")].map((l) => l.textContent);
  assert.equal(lines[2], "Coldest: 68 °F on Normal, 73.4 °F on Fine (5.4 °F, 3.75% of the 144 °F span): settled.");
  assert.deepEqual(bareCelsius(pageWords(c)), [], "the result says no bare °C");
  // Settings changes to °C: the page words itself again at once, with no undo step and no new Run.
  const before = { steps: c.steps.length, runs: c.kernel.tests.length };
  doc.documentElement.dataset.temperature = "C";
  doc.dispatchEvent(new (doc.defaultView as unknown as typeof globalThis).CustomEvent("temperaturechange", { detail: "C" }));
  await c.settle();
  assert.equal(c.q(".testlab-heat-extreme[data-which=hottest] .testlab-heat-extreme-value")!.textContent, "80 °C");
  assert.equal(c.q<HTMLInputElement>(held)!.value, "100");
  assert.equal(c.q(".testlab-meshcheck-lines li:nth-child(3)")!.textContent, "Coldest: 20 °C on Normal, 23 °C on Fine (3 °C, 3.75% of the 80 °C span): settled.");
  assert.ok(!pageWords(c).includes("°F"), "no °F left once Celsius is chosen");
  assert.deepEqual({ steps: c.steps.length, runs: c.kernel.tests.length }, before);
  // After unmount the page no longer listens: a later change finds nothing to draw and throws nothing.
  page.unmount();
  doc.dispatchEvent(new (doc.defaultView as unknown as typeof globalThis).CustomEvent("temperaturechange", { detail: "F" }));
  setHeatShown(null);
});

test("the °F page check can fail: a bare °C is caught, a quote with its °F or a rate is not", () => {
  assert.deepEqual(bareCelsius("Held at 80 °C on 1 face"), ["Held at 80 °C on 1 face"]);
  assert.deepEqual(bareCelsius("Fridges are kept at 5 °C (41 °F) or colder"), []);
  assert.deepEqual(bareCelsius("Melting temperature 160 °C (320 °F), DSC at 10 °C/min"), []);
});

test("a feature added in Design while a heat Run works leaves its answer out of date, never up to date (bug-reports #33, A4-2)", async () => {
  setHeatShown(true);
  const c = context();
  c.ctx.project.workspaces.design = { timeline: { features: [{ id: "feature-1" }] } };
  const page = mountTestLabPage(c.ctx);
  await page.ready;
  await readyStudy(c);
  c.kernel.hold = true;
  await c.click("[data-testlab=run]");
  assert.equal(c.kernel.tests.length, 1, "the Run is under way");
  (c.ctx.project.workspaces.design as { timeline: { features: object[] } }).timeline.features.push({ id: "feature-2" });
  c.kernel.release!();
  for (let i = 0; i < 4; i++) await c.settle();
  assert.ok(c.q(".testlab-heat-card"), "the answer is kept");
  assert.equal(c.graph.isStale(studyNode(c.heat()!.id)), true);
  assert.match(c.q(".testlab-page-state")!.textContent!, /^Out of date: the design changed/);
});

test("a plan that ended: the heat result stays as it was, and Run and Check the mesh stop before the kernel", async () => {
  setHeatShown(true);
  const c = context();
  await mountTestLabPage(c.ctx).ready;
  await readyStudy(c);
  await c.click("[data-testlab=run]");
  const ran = c.kernel.tests.length;
  // Word for word but for the locked button, which now names the plan it needs.
  const cardNow = () => c.q(".testlab-heat-results")!.textContent!.replace("Check the mesh (Pro)", "Check the mesh");
  const card = cardNow();
  try {
    setPlanGate({ locked: true, paid: false });
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(cardNow(), card);
    await c.click("[data-testlab=check-mesh]");
    assert.equal(c.kernel.tests.length, ran);
    assert.ok(c.q(".testlab-pro [data-extra=mesh-check]"));
    await c.click("[data-testlab=run]");
    assert.equal(c.kernel.tests.length, ran);
    assert.equal(cardNow(), card, "a Run that is stopped leaves the last result");
  } finally {
    setPlanGate(null);
    setHeatShown(null);
  }
});
