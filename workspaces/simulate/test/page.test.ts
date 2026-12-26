// The TestLab page (page.ts) in a DOM (happy-dom) over a stand-in Design: a registry with a lister of two bodies and a
// face finder answering from a table the test changes, as a design edit would. Real Design on the real kernel:
// packages/testing journeys/testlab-link.journey.ts; the browser: apps/fission/e2e/testlab-page.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ChangeNotes,
  DependencyGraph,
  emptyProject,
  KernelError,
  RepresentationRegistry,
  type AimArrow,
  type AimPointer,
  type AnalysisOverlay,
  type BodyReference,
  type DisplayMesh,
  type FaceFound,
  type FaceReference,
  type StableId,
  type StressTest,
  type StressTestResult,
  type ViewPin,
  type ViewportPick,
  type WorkspaceContext,
} from "@fission/core";
import { FACE_FLASH_MS, pickHint, PRESS_HOLD_MS } from "../src/page.ts";
import { AWAY_OVERLAY, MESH_CHECK_ABOUT } from "../src/mesh-check.ts";
import { HELD_OVERLAY, loadOverlay, mountTestLabPage, pickedFace, RESULT_OVERLAY, STOPPED, readTestLab, studyNode, studyOverlays, studyLost, type StudyNow } from "../src/index.ts";
import { quietHistory } from "./quiet-history.ts";
import { byHand } from "./by-hand.ts";

const { Window } = await import("happy-dom");

const ref = (id: string): FaceReference => ({ kind: "face", id: id as StableId });

/** A stand-in body: face i has one triangle, its name from `names` (null: none of its own). */
function bodyMesh(n: number): DisplayMesh {
  const positions: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i < n; i++) {
    positions.push(i, 0, 0, i + 1, 0, 0, i, 1, 0);
    indices.push(3 * i, 3 * i + 1, 3 * i + 2);
  }
  return { positions, normals: positions.map(() => 0), indices, triangle_faces: Array.from({ length: n }, (_, i) => i), edge_lines: [], edge_line_edges: [] };
}

/** What the stand-in design says now: each body's face names in index order, and which bodies it builds. */
const design = {
  names: { "body:feature-1": ["top", "bottom", "front", null], "body:feature-2": ["top"] } as Record<string, (string | null)[]>,
  shared: new Set<string>(),
};

/**
 * A stand-in answer for `test`: a 1 mm right-angle triangle's three corners (a surface of one triangle on face 0),
 * the first moving `bend` mm along x, stressed 10, 5 and 0 MPa; balanced, converged, the safety factor `strength` / 10.
 */
export function standInAnswer(test: StressTest, bend = 0.002): StressTestResult {
  const applied: [number, number, number] = [0, 0, 0];
  for (const l of test.loads) if ("force" in l) l.force.forEach((x, k) => (applied[k] += x));
  if (applied.every((x) => x === 0)) applied[2] = -1; // a pressure's total, any non-zero one
  return {
    points: [0, 0, 0, 1, 0, 0, 0, 1, 0],
    triangles: [0, 1, 2],
    triangleFaces: [0],
    displacement: [bend, 0, 0, 0, 0, 0, 0, 0, 0],
    vonMises: [10, 5, 0],
    maxDisplacement: bend,
    maxDisplacementAt: [0, 0, 0],
    maxVonMises: 10,
    maxVonMisesAt: [0, 0, 0],
    // Pulled along one line, the largest tension is the von Mises stress itself.
    maxPrincipal: 10,
    maxPrincipalAt: [0, 0, 0],
    safetyFactor: test.strength / 10,
    applied,
    reaction: [-applied[0], -applied[1], -applied[2]],
    size: 0.5,
    // Fine's elements are half the size: eight times the points.
    nodes: test.size === 0.346 ? 80 : 10,
    elements: 1,
    worstQuality: 0.8,
    method: "direct",
    iterations: 1,
    relativeResidual: 1e-14,
  };
}

function context(bodies = 2, meshOf: (faces: number) => DisplayMesh = bodyMesh, history = quietHistory()) {
  const doc = new Window().document as unknown as Document;
  const el = () => doc.createElement("div") as unknown as HTMLElement;
  const overlays = new Map<string, AnalysisOverlay>();
  const shown: DisplayMesh[] = [];
  const coloured: (readonly number[] | null)[] = [];
  const looked: number[] = [];
  const selections: string[] = [];
  const viewport = {
    element: el(),
    lookAtFace: (face: number) => (looked.push(face), { centre: [0, 0, 0], radius: 1 }),
    showSelection: (h: { faces: readonly number[] }) => void selections.push(`faces ${h.faces.join(",")}`),
    onPick: null as ((p: ViewportPick) => void) | null,
    showBody: (m: DisplayMesh) => void shown.push(m),
    showColourMap: (colours: readonly number[] | null) => void coloured.push(colours),
    // H5a: the probes' labels pinned over the view, the last list shown.
    pins: [] as ViewPin[],
    showPins: (pins: readonly ViewPin[]) => void (viewport.pins = [...pins]),
    // H5c3: the loads' drag arrows and who hears their drags, as last shown.
    aims: { arrows: [] as AimArrow[], onAim: null as ((p: AimPointer) => void) | null },
    showAimArrows: (arrows: readonly AimArrow[], onAim: ((p: AimPointer) => void) | null) => void (viewport.aims = { arrows: [...arrows], onAim }),
    fit: () => null,
    lookAtPlace: undefined as ((p: readonly number[]) => { centre: number[]; radius: number } | null) | undefined,
    setOverlay: (o: AnalysisOverlay) => void overlays.set(o.id, o),
    clearOverlay: (id: string) => void overlays.delete(id),
  };
  const registry = new RepresentationRegistry();
  registry.registerLister("design", () =>
    [1, 2].slice(0, bodies).map((n) => ({ type: "design.feature", id: `feature-${n}`, label: `Body ${n}`, ref: { kind: "body", id: `body:feature-${n}` as StableId } as BodyReference })),
  );
  registry.registerFaceFinder("design", async (_project, body, refs) => {
    const names = design.names[body.id];
    if (!names) throw new Error("the design doesn't build it now");
    const faces = names.map((n) => (n === null ? null : ref(`${body.id}/${n}`)));
    const found = refs.map((r): FaceFound => {
      if (design.shared.has(r.id)) return { status: "shared", count: 2 };
      const i = faces.findIndex((f) => f?.id === r.id);
      return i >= 0 ? { status: "found", face: i } : { status: "gone", why: "the last edit took it off the body" };
    });
    return { mesh: meshOf(names.length), faces, labels: names.map((n, i) => (n === null ? `Face ${i + 1} (no name of its own)` : `${n[0].toUpperCase()}${n.slice(1)} face`)), found, inputs: ["feature-1", "feature-2"] };
  });
  // The same body lent for a Run: handle 70 + the body's number, let go after (`lent` counts what is out).
  const lending = { out: 0, lent: 0 };
  registry.registerBodyLender("design", async (project, body, refs, use) => {
    const faces = await registry.facesOf("design", project, body, refs);
    lending.out++;
    lending.lent++;
    try {
      return await use({ handle: 70 + Number(body.id.at(-1)), faces });
    } finally {
      lending.out--;
    }
  });
  // A stand-in kernel: each stress test is kept, answered by `kernel.answer` when `kernel.release` is called (or at once).
  const kernel = {
    tests: [] as { body: number; test: StressTest }[],
    answer: (test: StressTest): StressTestResult | Error => standInAnswer(test),
    hold: false,
    release: null as (() => void) | null,
    stage: null as ((s: "meshing" | "solving" | "stresses") => void) | null,
    stopped: 0,
    call: async (op: string, body: number, test: StressTest) => {
      if (op !== "stress_test") throw new Error(`unexpected kernel call ${op}`);
      kernel.tests.push({ body, test });
      if (kernel.hold) await new Promise<void>((r) => (kernel.release = r));
      const a = kernel.answer(test);
      if (a instanceof Error) throw a;
      return a;
    },
    onTestProgress: (l: (s: "meshing" | "solving" | "stresses") => void) => {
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
  graph.set({ id: "feature-2", label: "Box 2", workspace: "design", cost: "cheap" });
  const steps: string[] = [];
  const project = emptyProject();
  const ctx = {
    project,
    projectChanged: (label?: string) => void steps.push(label ?? "Edit"),
    graph,
    changeNotes: new ChangeNotes(),
    toolbar: el(),
    browser: el(),
    properties: el(),
    viewport,
    representations: registry,
    kernel,
    history,
  } as unknown as WorkspaceContext;
  const status = () => ctx.properties.querySelector(".testlab-page-status")!.textContent!;
  const click = (sel: string) => (ctx.properties.querySelector(sel) as HTMLButtonElement).click();
  const settle = () => new Promise((r) => setTimeout(r, 0));
  const tap = async (face: number | null) => {
    viewport.onPick!({ face, shift: false });
    await settle();
  };
  return { ctx, viewport, looked, selections, overlays, shown, coloured, steps, graph, status, click, settle, tap, kernel, lending, data: () => readTestLab(project.workspaces.simulate) };
}

// H4o: one of the kernel's too-many-points refusals, word for word.
const TOO_MANY = "The mesh would have 200000 nodes; the solver takes at most 150000. Try a larger mesh size; if the part has a wall much thinner than the size (which needs small elements there), make the wall thicker or test a smaller part.";

test("a design with one body tests it without being asked, framed in the view", async () => {
  const c = context(1);
  const page = mountTestLabPage(c.ctx);
  await page.ready;
  byHand(c.ctx.properties);
  assert.equal(c.data().studies[0].body?.label, "Body 1");
  assert.deepEqual(c.steps, ["Test Body 1"]);
  assert.equal(c.shown.length, 1);
  assert.equal(c.ctx.properties.querySelector("h2")!.textContent, "Strength test");
  assert.equal(c.ctx.properties.querySelector(".testlab-page-body")!.textContent, "Testing Body 1");
  assert.match(c.status(), /Pick at least one face to hold in place/);
  page.unmount();
});

// App bug hunt 11-18 D-6 (SL #820): with nothing held the view showed a "Held here" tag over the body while the panel said
// "No face yet."; and Run's "Not run: fix what is said below first." had its reasons in the same paragraph, not below it.
test("nothing held or pushed: no Held here or Load tag in the view; Run's refusal puts its reasons below it (SL #820 D-6)", async () => {
  const c = context(1);
  const page = mountTestLabPage(c.ctx);
  await page.ready;
  byHand(c.ctx.properties);
  c.click("[data-testlab=add-load]");
  await c.settle();
  const s = c.data().studies[0];
  assert.equal(s.fixtures.flatMap((f) => f.faces).length, 0, "no face held");
  assert.equal(c.overlays.has(HELD_OVERLAY), false, "no Held here tag with nothing held");
  assert.equal(c.overlays.has(loadOverlay(s.loads[0].id)), false, "no Load 1 tag before it has a face");
  // Held once a face is: the tag comes with its face.
  c.click("[data-testlab=pick-held]");
  await c.tap(1);
  assert.deepEqual(c.overlays.get(HELD_OVERLAY)!.marks, [{ target: { face: 1 }, severity: "info" }]);
  await c.tap(1); // let go again
  assert.equal(c.overlays.has(HELD_OVERLAY), false, "let go: the tag goes too");
  c.click("[data-testlab=run]");
  await c.settle();
  await c.settle();
  const box = c.ctx.properties.querySelectorAll(".testlab-page-status");
  const words = box[box.length - 1];
  // The first line says only that it was not run; each reason is its own line under it.
  assert.match(words.querySelector("p")?.textContent ?? "", /^Not run: fix what is said below first\.( Tap faces of the body to pick them; tap a picked face to let it go\.)?$/);
  const reasons = [...words.querySelectorAll("li")].map((li) => li.textContent);
  assert.ok(reasons.length > 0 && reasons.some((r) => /Pick at least one face to hold in place/.test(r!)), JSON.stringify(reasons));
  page.unmount();
});

/** Chooses what the study's part is made of, as a person would in the Made of box. */
function chooseMaterial(c: ReturnType<typeof context>, id: string) {
  const select = [...c.ctx.properties.querySelectorAll<HTMLSelectElement>("select[name=material]")].at(-1)!;
  select.value = id;
  select.dispatchEvent(new (c.ctx.properties.ownerDocument.defaultView as unknown as typeof globalThis).Event("change"));
}

test("R3d: one body, already the one tested, leaves the browser card empty (theme.css hides it); two bodies list both", async () => {
  const one = context(1);
  const page = mountTestLabPage(one.ctx);
  await page.ready;
  await one.settle();
  assert.equal(one.data().studies[0].body?.ref.id, "body:feature-1", "the one body tested without asking");
  assert.equal(one.ctx.browser.childElementCount, 0, "nothing to choose: the card is empty");
  page.unmount();
  const two = context(2);
  const page2 = mountTestLabPage(two.ctx);
  await page2.ready;
  await two.settle();
  assert.equal(two.ctx.browser.querySelectorAll(".testlab-bodies input[type=radio]").length, 2);
  const radios = [...two.ctx.browser.querySelectorAll<HTMLInputElement>("input[type=radio]")];
  radios[0].checked = true;
  radios[0].dispatchEvent(new (two.ctx.browser.ownerDocument.defaultView as unknown as typeof globalThis).Event("change"));
  await two.settle();
  await two.settle();
  assert.equal(two.ctx.browser.querySelectorAll(".testlab-bodies input[type=radio]").length, 2, "one chosen of two: both still offered");
  page2.unmount();
  assert.equal(two.ctx.browser.childElementCount, 0, "unmounted: the list is gone and not put back");
});

test("with two bodies it asks which; picking one makes the study, one undo step", async () => {
  const c = context(2);
  const page = mountTestLabPage(c.ctx);
  await page.ready;
  assert.equal(c.data().studies.length, 0);
  const radios = [...c.ctx.browser.querySelectorAll<HTMLInputElement>("input[type=radio]")];
  assert.deepEqual(radios.map((r) => r.parentElement!.textContent!.trim()), ["Body 1", "Body 2"]);
  radios[1].checked = true;
  radios[1].dispatchEvent(new (c.ctx.browser.ownerDocument.defaultView as unknown as typeof globalThis).Event("change"));
  await c.settle();
  await c.settle();
  assert.equal(c.data().studies[0].body?.ref.id, "body:feature-2");
  assert.deepEqual(c.steps, ["Test Body 2"]);
  page.unmount();
});

test("hold a face and push another by tapping them: each tap one named undo step, painted in the view; a second tap lets go", async () => {
  const c = context(1);
  const page = mountTestLabPage(c.ctx);
  await page.ready;
  byHand(c.ctx.properties);
  chooseMaterial(c, "pla");
  c.click("[data-testlab=pick-held]");
  await c.tap(1);
  assert.deepEqual(c.data().studies[0].fixtures[0].faces.map((f) => f.label), ["Bottom face"]);
  c.click("[data-testlab=add-load]");
  await c.tap(0);
  const s = c.data().studies[0];
  assert.deepEqual(s.loads[0].faces.map((f) => f.ref.id), ["body:feature-1/top"]);
  assert.deepEqual(c.steps, ["Test Body 1", "Make it of PLA", "Hold Bottom face", "Add load", "Push Top face with Load 1"]);
  assert.deepEqual(c.overlays.get(HELD_OVERLAY)!.marks, [{ target: { face: 1 }, severity: "info" }]);
  assert.deepEqual(c.overlays.get(loadOverlay(s.loads[0].id))!.marks, [{ target: { face: 0 }, severity: "warning" }]);
  assert.equal(c.status(), "Tap faces of the body to pick them; tap a picked face to let it go.");
  await c.tap(0);
  assert.deepEqual(c.data().studies[0].loads[0].faces, []);
  assert.equal(c.steps.at(-1), "Take Top face off Load 1");
  // A face with no name of its own can't be held: said, nothing recorded.
  const before = c.steps.length;
  await c.tap(3);
  assert.equal(c.steps.length, before);
  assert.match(c.status(), /Face 4 \(no name of its own\): it has no name of its own after the last edit/);
  page.unmount();
});

test("picking never asks for the Properties sheet to be put away: Pick faces, Done picking, Add load (UI review R2c, Ben 12 Dec)", async () => {
  const c = context(1);
  const page = mountTestLabPage(c.ctx);
  await page.ready;
  byHand(c.ctx.properties);
  let conceals = 0;
  c.ctx.properties.addEventListener("properties-conceal", () => conceals++);
  c.click("[data-testlab=pick-held]");
  assert.equal(c.ctx.properties.querySelector("[data-testlab=pick-held]")!.textContent, "Done picking", "picking");
  c.click("[data-testlab=pick-held]"); // Done picking
  c.click("[data-testlab=add-load]");
  assert.equal(c.ctx.properties.querySelector("[data-testlab=pick-load]")!.textContent, "Done picking", "Add load picks its faces");
  assert.equal(conceals, 0, "a phone's sheet stays open: the part is framed above it (R2b)");
  page.unmount();
});

test("T5c5: the picking hint over the view says what a tap does while picking, and goes when picking ends, on sleep and on unmount", async () => {
  const c = context(1);
  const page = mountTestLabPage(c.ctx);
  await page.ready;
  byHand(c.ctx.properties);
  const hints = () => [...c.viewport.element.querySelectorAll<HTMLElement>("#testlab-view-hint")];
  const hint = () => hints()[0]!;
  assert.equal(hints().length, 1, "one hint, in the view");
  assert.equal(hint().hidden, true, "nothing picked: no hint");
  chooseMaterial(c, "pla");
  c.click("[data-testlab=pick-held]");
  assert.equal(hint().hidden, false);
  assert.equal(hint().textContent, "Tap the faces to hold. Tap a held face to let it go.");
  c.click("[data-testlab=add-load]");
  assert.equal(hint().textContent, "Tap the faces Load 1 pushes. Tap a pushed face to let it go.");
  c.click("[data-testlab=add-load]");
  assert.equal(hint().textContent, "Tap the faces Load 2 pushes. Tap a pushed face to let it go.", "the load just added, by its number");
  c.click("[data-testlab=pick-load]"); // Load 1's Pick faces to push: Load 1 picks now
  assert.equal(hint().textContent, "Tap the faces Load 1 pushes. Tap a pushed face to let it go.");
  c.click("[data-testlab=pick-load][aria-pressed=true]"); // Done picking
  assert.equal(hint().hidden, true, "done picking: no hint");
  c.click("[data-testlab=pick-held]");
  assert.equal(hint().hidden, false);
  page.sleep!();
  assert.equal(hint().hidden, true, "asleep: another workspace's view has no TestLab hint");
  page.wake!();
  page.unmount();
  assert.equal(hints().length, 0, "unmounted: the hint is gone from the view");
});

test("pickHint: none when nothing is picked, no study, or a load no longer there", () => {
  const s = { loads: [{ id: "load-a" }, { id: "load-b" }] } as unknown as Parameters<typeof pickHint>[1];
  assert.equal(pickHint(null, s), null);
  assert.equal(pickHint({ kind: "held", fixture: "f" }, null), null);
  assert.equal(pickHint({ kind: "load", load: "load-b" }, s), "Tap the faces Load 2 pushes. Tap a pushed face to let it go.");
  assert.equal(pickHint({ kind: "load", load: "gone" }, s), null);
});

test("a design edit: the faces found again by name, one taken away said in words, a shared one never moved; marked out of date until Run", async () => {
  const c = context(1);
  design.names["body:feature-1"] = ["top", "bottom", "front", null];
  const page = mountTestLabPage(c.ctx);
  await page.ready;
  byHand(c.ctx.properties);
  chooseMaterial(c, "abs");
  c.click("[data-testlab=pick-held]");
  await c.tap(1);
  c.click("[data-testlab=add-load]");
  await c.tap(2);
  c.click("[data-testlab=run]");
  await c.settle();
  await c.settle();
  // ABS, the weaker way (across the layers), sent in MPa: stiffness the lower of the tensile and bending moduli across,
  // min(2960, 1590) = 1590 MPa (along: min(3800, 1880) = 1880, higher); strength 32 MPa across (41 along); ratio 0.36.
  // Held face 1 (the bottom); Load 1's starting 10 N square into face 2 (the front): its triangle faces +Z, so −Z, and
  // exactly 0 across (never −0).
  assert.equal(c.kernel.tests.length, 1);
  assert.equal(c.kernel.tests[0].test.youngsModulus, 1590);
  assert.equal(c.kernel.tests[0].test.strength, 32);
  assert.equal(c.kernel.tests[0].test.poissonsRatio, 0.36);
  assert.equal(c.kernel.tests[0].test.size, undefined, "the mesh size is the kernel's own choice");
  assert.equal(c.lending.out, 0, "the body lent is let go after the run");
  assert.equal(c.kernel.tests[0].body, 71);
  assert.deepEqual(c.kernel.tests[0].test.held, [1]);
  assert.deepEqual(c.kernel.tests[0].test.loads, [{ faces: [2], force: [0, 0, -10] }]);
  assert.equal(c.status(), "");
  const node = studyNode("study-1");
  assert.equal(c.graph.isStale(node), false);
  assert.equal(c.ctx.properties.querySelector(".testlab-page-state")!.textContent, "Up to date with the design.");
  // A change to the set-up after Run (here what it is made of) means Run checked another set-up.
  chooseMaterial(c, "pla");
  assert.equal([...c.ctx.properties.querySelectorAll(".testlab-page-state")].at(-1)!.textContent, "Changed since the last run: run it again to see the new result.");
  // Run and that line are at the panel's bottom edge until it has run again, once each, not a screen away from the box changed.
  const again = () => c.ctx.properties.querySelector(".testlab-page > .testlab-run-again");
  assert.deepEqual([...again()!.children].map((e) => e.className.split(" ")[0] || (e as HTMLElement).dataset.testlab), ["testlab-page-state", "testlab-page-run"]);
  assert.equal(again()!.nextElementSibling, null);
  assert.equal(c.ctx.properties.querySelectorAll("[data-testlab=run]").length, 1);
  c.click("[data-testlab=run]");
  await c.settle();
  await c.settle();
  assert.equal([...c.ctx.properties.querySelectorAll(".testlab-page-state")].at(-1)!.textContent, "Up to date with the design.");
  assert.equal(again(), null, "run again: Run is back in its own part");

  // The edit renumbers the faces and takes the front away: the bottom is found at its new index.
  design.names["body:feature-1"] = ["bottom", "top", "left"];
  c.graph.changed("feature-1");
  assert.equal(c.graph.isStale(node), true);
  assert.match(c.ctx.properties.querySelector(".testlab-page-state")!.textContent!, /^Out of date: the design changed/);
  page.sleep!();
  page.wake!();
  await c.settle();
  await c.settle();
  assert.deepEqual(c.overlays.get(HELD_OVERLAY)!.marks, [{ target: { face: 0 }, severity: "info" }]);
  assert.match(c.status(), /Load 1 lost its face Front face: the last edit took it off the body\. Pick a face again or take this one off\./);
  // Run refuses while a face is lost, and the study stays out of date.
  c.click("[data-testlab=run]");
  await c.settle();
  await c.settle();
  assert.match(c.status(), /^Not run: fix what is said below first\./);
  assert.equal(c.graph.isStale(node), true);
  // A name the edit gave to two faces is never moved to one of them.
  design.shared.add("body:feature-1/bottom");
  page.sleep!();
  page.wake!();
  await c.settle();
  await c.settle();
  assert.match(c.status(), /Held here is on Bottom face, which now matches 2 faces after the last edit, so it was not moved to any of them/);
  // Its one face not found: nothing marked, so no Held here tag either (SL #820 D-6; it showed with no face under it).
  assert.equal(c.overlays.has(HELD_OVERLAY), false);
  design.shared.clear();
  design.names["body:feature-1"] = ["top", "bottom", "front", null];
  page.unmount();
});

test("Made of: asked once, each choice one named undo step, the numbers used and every source shown; kept through a remount", async () => {
  const c = context(1);
  let page = mountTestLabPage(c.ctx);
  await page.ready;
  byHand(c.ctx.properties);
  // querySelectorAll, never querySelector: happy-dom can answer querySelector with an element a redraw already replaced.
  const select = () => [...c.ctx.properties.querySelectorAll<HTMLSelectElement>("select[name=material]")].at(-1)!;
  // Grouped so 23 read at a glance: filaments, metals, then plastic sheet, each group in the library's order.
  const printed = ["pla", "petg", "abs", "pla-matte", "pla-silk", "pla-tough", "pla-cf", "petg-cf", "pet-cf", "asa", "abs-gf", "pc", "pa6-cf", "pa6-gf", "paht-cf"];
  const metals = ["aluminium-6061", "steel-a36", "aluminium-7075", "aluminium-5052", "stainless-304", "brass-c360", "copper-c110"];
  assert.deepEqual([...select().querySelectorAll("optgroup")].map((g) => [g.label, [...g.querySelectorAll("option")].map((o) => o.value)]), [
    ["3D printing filaments", printed],
    ["Metals", metals],
    ["Plastic sheet", ["acrylic"]],
  ]);
  assert.deepEqual([...select().options].slice(0, 6).map((o) => o.textContent), ["Choose a material", "PLA", "PETG", "ABS", "PLA Matte", "PLA Silk"]);
  assert.match(c.status(), /Choose what the part is made of\./);
  chooseMaterial(c, "petg");
  assert.equal(c.data().studies[0].material, "petg");
  assert.equal(c.steps.at(-1), "Make it of PETG");
  assert.doesNotMatch(c.status(), /Choose what the part is made of/);
  const box = () => [...c.ctx.properties.querySelectorAll(".testlab-page-material")].at(-1)!;
  // PETG across the layers: min(1540, 1810) = 1540 MPa, 23 MPa; 1.28 g/cm³.
  assert.match(box().textContent!, /Stiffness 1,540 MPa, breaking strength 23 MPa, 1\.28 g\/cm³\./);
  assert.match(box().textContent!, /Poisson's ratio is assumed/);
  assert.equal(box().querySelectorAll(".testlab-page-sources p.testlab-page-source").length, 4);
  // R3f: the panel's own line is the numbers alone; which way, the notes and sources wait under "More about PETG", shut.
  assert.equal(box().querySelector(".testlab-page-more summary")?.textContent, "More about PETG");
  assert.equal(box().querySelector<HTMLDetailsElement>(".testlab-page-more")!.open, false);
  assert.equal(box().querySelectorAll(":scope > p").length, 1);
  assert.match(box().querySelector(".testlab-page-more")!.textContent!, /across the layers \(along them: /);
  assert.deepEqual([...select().options].map((o) => o.value), [...printed, ...metals, "acrylic"], "no Choose once chosen");
  assert.equal(select().value, "petg");
  chooseMaterial(c, "aluminium-6061");
  assert.deepEqual(c.steps.slice(-2), ["Make it of PETG", "Make it of Aluminium 6061-T6"]);
  assert.match(box().textContent!, /Stiffness 68,900 MPa, yield strength 276 MPa/);
  assert.doesNotMatch(box().textContent!, /across the layers/);
  // An Undo remounts TestLab: the choice is the project's, so it is still there.
  page.unmount();
  page = mountTestLabPage(c.ctx);
  await page.ready;
  assert.equal(select().value, "aluminium-6061");
  // A common material (10 Dec 2026) is chosen and shown the same way: PA6-CF across the layers, min(2170, 2240) =
  // 2,170 MPa and 48 MPa; 1.09 g/cm³; its dry-nylon note.
  chooseMaterial(c, "pa6-cf");
  assert.equal(c.steps.at(-1), "Make it of PA6-CF (nylon, carbon fibre)");
  assert.match(box().textContent!, /Stiffness 2,170 MPa, breaking strength 48 MPa, 1\.09 g\/cm³\./);
  assert.match(box().textContent!, /nylon takes up water from the air/);
  page.unmount();
});

test("an unmount and mount again (an Undo) keeps the out-of-date mark; sleeping clears the view's paint and the pick", async () => {
  const c = context(1);
  const page = mountTestLabPage(c.ctx);
  await page.ready;
  byHand(c.ctx.properties);
  c.graph.changed("feature-1");
  page.unmount();
  const again = mountTestLabPage(c.ctx);
  await again.ready;
  assert.equal(c.graph.isStale(studyNode("study-1")), true);
  assert.equal(c.ctx.properties.querySelector(".testlab-page-state")!.getAttribute("data-stale"), "true");
  again.sleep!();
  assert.equal(c.viewport.onPick, null);
  assert.equal(c.overlays.size, 0);
  again.unmount();
});

test("a body the design no longer builds is said in words, never drawn from the last look", async () => {
  const c = context(1);
  const page = mountTestLabPage(c.ctx);
  await page.ready;
  byHand(c.ctx.properties);
  const names = design.names["body:feature-1"];
  delete design.names["body:feature-1"];
  page.sleep!();
  page.wake!();
  await c.settle();
  await c.settle();
  assert.equal(c.status(), "Body 1 can't be tested now: the design doesn't build it now.");
  design.names["body:feature-1"] = names;
  page.unmount();
});

test("the pure parts: a tap's face, the overlays, the lost words in study order", () => {
  const now: StudyNow = {
    faces: { mesh: bodyMesh(2), faces: [ref("a"), null], labels: ["Top face", "Face 2 (no name of its own)"], found: [], inputs: [] },
    found: new Map<string, FaceFound>([["a", { status: "found", face: 0 }], ["b", { status: "gone", why: "the last edit took it off the body" }]]),
    lost: [],
  };
  assert.deepEqual(pickedFace(now, 0), { ref: ref("a"), label: "Top face" });
  assert.deepEqual(pickedFace(now, null), { refused: "Tap a face of the body." });
  assert.deepEqual(pickedFace(now, 7), { refused: "That is not a face of this body." });
  const study = {
    id: "study-1", name: "Study 1", kind: "static" as const, body: null, mesh: "normal" as const,
    fixtures: [{ id: "fixture-2", faces: [{ ref: ref("a"), label: "Top face" }] }],
    loads: [{ id: "load-3", faces: [{ ref: ref("b"), label: "Side face" }], amount: 1, unit: "N" as const, direction: "down" as const }],
  };
  const o = studyOverlays(study, now);
  assert.deepEqual(o.map((x) => [x.id, x.marks.length]), [[HELD_OVERLAY, 1], ["testlab-load-3", 0]]);
  assert.deepEqual(studyLost(study, now.found), ["Load 1 lost its face Side face: the last edit took it off the body. Pick a face again or take this one off."]);
});

/** A study set up on Body 1 as a person would: made of `material`, the bottom held, Load 1 (10 N down) on the top. */
async function setUp(c: ReturnType<typeof context>, material = "pla") {
  const page = mountTestLabPage(c.ctx);
  await page.ready;
  byHand(c.ctx.properties);
  chooseMaterial(c, material);
  c.click("[data-testlab=pick-held]");
  await c.tap(1);
  c.click("[data-testlab=add-load]");
  await c.tap(0);
  c.click("[data-testlab=pick-load]"); // done picking
  return page;
}
const last = <E extends Element>(c: ReturnType<typeof context>, sel: string) => [...c.ctx.properties.querySelectorAll<E>(sel)].at(-1) ?? null;

test("Run: the result drawn bent and coloured by stress, the numbers and the safety factor in the panel, an estimate; Bend recolours", async () => {
  const c = context(1);
  design.names["body:feature-1"] = ["top", "bottom", "front", null];
  const page = await setUp(c, "pla");
  c.click("[data-testlab=run]");
  for (let i = 0; i < 4; i++) await c.settle();
  // PLA across the layers: 35 MPa breaking strength; the stand-in's biggest stress 10 MPa, so 35 / 10 = 3.5, safe.
  const box = last<HTMLElement>(c, ".testlab-results")!;
  assert.ok(box, "a result is shown");
  assert.equal(box.dataset.stale, "false");
  assert.equal(last(c, ".testlab-results-factor")!.getAttribute("data-band"), "safe");
  assert.equal(last(c, ".testlab-results-factor-value")!.textContent, "3.5");
  assert.match(box.textContent!, /Biggest bend0\.002 mm/);
  assert.match(box.textContent!, /Biggest stress10 MPa, the highest found anywhere in the part \(PLA's breaking strength: 35 MPa, across the layers\)/);
  assert.match(box.textContent!, /An estimate, not a promise: real prints are weaker across their layers/);
  // The stand-in's box diagonal is √2 mm and its bend 0.002 mm: a twentieth of √2 is 0.0707 mm, 35.4 times the bend,
  // rounded down to 1, 2 or 5 times a power of ten: 20.
  assert.match(box.textContent!, /The bend is drawn 20 times bigger than it really is/);
  const drawn = c.shown.at(-1)!;
  assert.deepEqual(drawn.positions.slice(0, 3), [20 * 0.002, 0, 0], "the first corner drawn moved 20 × 0.002 mm");
  // Coloured by stress from 0 to 10 MPa: the first corner (10) red, the third (0) blue.
  const near = (got: readonly number[], want: number[]) => assert.ok(got.every((x, i) => Math.abs(x - want[i]) < 1e-12), `${got} is not ${want}`);
  const colours = c.coloured.at(-1)!;
  near(colours.slice(0, 3), [0.85, 0.15, 0.12]);
  near(colours.slice(6, 9), [0.13, 0.33, 0.85]);
  assert.ok(c.overlays.has(RESULT_OVERLAY));
  assert.ok(!c.overlays.has(HELD_OVERLAY), "the set-up's paint gives way to the result");
  // Coloured by bend: only the first corner moves, so it is red and the others blue.
  (last<HTMLButtonElement>(c, "[data-testlab-by=bend]")!).click();
  const byBend = c.coloured.at(-1)!;
  near(byBend.slice(0, 3), [0.85, 0.15, 0.12]);
  near(byBend.slice(3, 6), [0.13, 0.33, 0.85]);
  // A design edit marks it out of date: still in the panel, said so; the view shows the body as it is now.
  c.graph.changed("feature-1");
  for (let i = 0; i < 4; i++) await c.settle();
  assert.equal(last<HTMLElement>(c, ".testlab-results")!.dataset.stale, "true");
  assert.match(last(c, ".testlab-results h3")!.textContent!, /out of date/);
  assert.ok(c.overlays.has(HELD_OVERLAY));
  // A set-up change takes the result away (it was for another set-up).
  chooseMaterial(c, "abs");
  assert.equal(last(c, ".testlab-results"), null);
  page.sleep!();
  assert.equal(c.coloured.at(-1), null, "sleeping takes the colours off the shared view");
  page.unmount();
});

/** The Run's progress bar now: its words, and how far its track says it has got (aria-valuenow, %), or null. */
function bar(c: ReturnType<typeof context>): { words: string; now: string | null; text: string | null } | null {
  const b = last(c, ".testlab-page-progress");
  if (!b) return null;
  const track = b.querySelector(".progress-bar-track")!;
  return { words: b.querySelector(".progress-bar-words")!.textContent!, now: track.getAttribute("aria-valuenow"), text: track.getAttribute("aria-valuetext") };
}

test("Run: a progress bar and Cancel while it works, moved on only by real stages; Cancel stops the test and shows nothing", async () => {
  const c = context(1);
  design.names["body:feature-1"] = ["top", "bottom", "front", null];
  const page = await setUp(c);
  c.kernel.hold = true;
  c.click("[data-testlab=run]");
  for (let i = 0; i < 4; i++) await c.settle();
  // One test is 4 steps (TEST_STEPS): getting ready is step 1 of 4, 0 % done; the kernel's stages are steps 2 to 4.
  assert.deepEqual(bar(c), { words: "Getting the part ready…", now: "0", text: "Step 1 of 4: Getting the part ready…" });
  assert.equal(last(c, ".testlab-page-progress [role=progressbar]")?.getAttribute("aria-label"), "How far the test has got");
  c.kernel.stage!("meshing");
  assert.deepEqual(bar(c), { words: "Making the mesh…", now: "25", text: "Step 2 of 4: Making the mesh…" });
  c.kernel.stage!("solving");
  assert.deepEqual(bar(c), { words: "Solving…", now: "50", text: "Step 3 of 4: Solving…" });
  c.kernel.stage!("stresses");
  assert.deepEqual(bar(c), { words: "Working out the stresses…", now: "75", text: "Step 4 of 4: Working out the stresses…" });
  // Nothing moves it on but a stage: a redraw (here a status change) leaves it where it was.
  for (let i = 0; i < 4; i++) await c.settle();
  assert.equal(bar(c)!.now, "75");
  assert.equal(last(c, "[data-testlab=run]"), null, "no second Run while one works");
  c.click("[data-testlab=cancel]");
  assert.equal(c.kernel.stopped, 1);
  c.kernel.release!(); // the stand-in answers anyway: the page must still drop it
  for (let i = 0; i < 4; i++) await c.settle();
  assert.equal(c.status(), STOPPED);
  assert.equal(last(c, ".testlab-results"), null);
  assert.ok(last(c, "[data-testlab=run]"));
  assert.equal(c.lending.out, 0);
  page.unmount();
});

test("Run: the kernel's refusal (a curved part) said in its words; an answer that fails its checks is never shown", async () => {
  const c = context(1);
  design.names["body:feature-1"] = ["top", "bottom", "front", null];
  const page = await setUp(c);
  const curved = Object.assign(new Error("TestLab can mesh only flat-faced bodies so far; curved faces come next."), { kind: "invalid-input" });
  c.kernel.answer = () => curved;
  c.click("[data-testlab=run]");
  for (let i = 0; i < 4; i++) await c.settle();
  assert.equal(c.status(), "Not run: TestLab can mesh only flat-faced bodies so far; curved faces come next.");
  assert.equal(last(c, ".testlab-results"), null);
  // Loads and reactions that don't balance: refused, nothing drawn.
  c.kernel.answer = (t) => ({ ...standInAnswer(t), reaction: [0, 0, 5] });
  c.click("[data-testlab=run]");
  for (let i = 0; i < 4; i++) await c.settle();
  assert.match(c.status(), /TestLab's answer didn't check out \(the loads and what holds the part don't balance\), so it is not shown/);
  assert.equal(last(c, ".testlab-results"), null);
  assert.equal(last(c, ".testlab-page-state")!.textContent, "Not run yet.", "a refused run never counts as run");
  page.unmount();
});

test("Run: a set-up changed while the test works shows nothing from it", async () => {
  const c = context(1);
  design.names["body:feature-1"] = ["top", "bottom", "front", null];
  const page = await setUp(c);
  c.kernel.hold = true;
  c.click("[data-testlab=run]");
  for (let i = 0; i < 4; i++) await c.settle();
  chooseMaterial(c, "steel-a36");
  c.kernel.release!();
  for (let i = 0; i < 4; i++) await c.settle();
  assert.match(c.status(), /The set-up changed while it ran/);
  assert.equal(last(c, ".testlab-results"), null);
  page.unmount();
});

test("the card's face names: a tap turns the view to that face and lights it briefly; a face an edit took away says why (Ben, 19 Nov)", async (t) => {
  const c = context(1);
  design.names["body:feature-1"] = ["top", "bottom", "front", null];
  const page = await setUp(c, "pla"); // held: face 1 (Bottom face); Load 1 on face 0 (Top face)
  c.click("[data-testlab=run]");
  for (let i = 0; i < 4; i++) await c.settle();
  const faces = () => [...last<HTMLElement>(c, ".testlab-results-card")!.querySelectorAll<HTMLButtonElement>("button[data-testlab-face]")];
  assert.deepEqual(faces().map((b) => b.textContent), ["Top face", "Bottom face"]);
  const conceals: number[] = [];
  c.ctx.properties.addEventListener("properties-conceal", () => void conceals.push(1));
  t.mock.timers.enable({ apis: ["setTimeout"] });
  faces()[1].click();
  // Bottom face is face 1 of the body: the view turns to face 1 and lights it; a phone's sheet stays open, the view
  // framing the face in the room above it (UI review R2b).
  assert.deepEqual(c.looked, [1]);
  assert.equal(c.selections.at(-1), "faces 1");
  assert.equal(conceals.length, 0);
  // The light goes after FACE_FLASH_MS: still lit at 0.9 of it, gone at 1.1.
  t.mock.timers.tick(0.9 * FACE_FLASH_MS);
  assert.equal(c.selections.at(-1), "faces 1");
  t.mock.timers.tick(0.2 * FACE_FLASH_MS);
  assert.equal(c.selections.at(-1), "faces ");
  // A second tap while lit starts the light again, never cut short by the first's timer.
  faces()[0].click();
  t.mock.timers.tick(0.6 * FACE_FLASH_MS);
  faces()[0].click();
  t.mock.timers.tick(0.6 * FACE_FLASH_MS);
  assert.equal(c.selections.at(-1), "faces 0");
  assert.deepEqual(c.looked, [1, 0, 0]);
  // Leaving TestLab while lit puts the light out at once, and no timer later clears another workspace's selection.
  page.sleep!();
  assert.equal(c.selections.at(-1), "faces ");
  const after = c.selections.length;
  t.mock.timers.tick(2 * FACE_FLASH_MS);
  assert.equal(c.selections.length, after);
  t.mock.timers.reset();
  page.wake!();
  for (let i = 0; i < 4; i++) await c.settle();
  // An edit takes Top face away: the out-of-date card keeps its name, marked, and a tap says why, the camera untouched.
  design.names["body:feature-1"] = ["side", "bottom", "front", null];
  c.graph.changed("feature-1");
  for (let i = 0; i < 4; i++) await c.settle();
  const top = faces()[0];
  assert.equal(top.getAttribute("aria-disabled"), "true");
  top.click();
  assert.deepEqual(c.looked, [1, 0, 0]);
  assert.match(last(c, ".testlab-results-copied")!.textContent!, /^Top face isn't on the part after the last edit: the last edit took it off the body\.$/);
  page.unmount();
});

/** A tetrahedron 10 mm along each world axis from the origin, each face its own (faces 0 z = 0, 1 y = 0, 2 x = 0, 3 the slope). */
function tetraMesh(): DisplayMesh {
  const P = [[0, 0, 0], [10, 0, 0], [0, 10, 0], [0, 0, 10]];
  const T = [[0, 2, 1], [0, 1, 3], [0, 3, 2], [1, 2, 3]];
  const positions = T.flatMap((t) => t.flatMap((i) => P[i]));
  return { positions, normals: positions.map(() => 0), indices: T.flatMap((_, f) => [3 * f, 3 * f + 1, 3 * f + 2]), triangle_faces: [0, 1, 2, 3], edge_lines: [], edge_line_edges: [] };
}

test("Mesh (H4g): Normal sends the size this part needs; Fine and Coarse send the part's own size halved and doubled, one undo step each, kept in the project", async () => {
  const c = context(1, tetraMesh);
  design.names["body:feature-1"] = ["top", "bottom", "front", null];
  const page = await setUp(c);
  const select = () => c.ctx.properties.querySelector<HTMLSelectElement>("select[name=mesh]")!;
  const words = () => c.ctx.properties.querySelector(".testlab-page-mesh .testlab-page-words")!.textContent!;
  assert.equal(select().value, "normal");
  assert.match(words(), /^Normal: sized to suit this part/);
  c.click("[data-testlab=run]");
  for (let i = 0; i < 4; i++) await c.settle();
  // The tetrahedron holds 10³/6 = 166.67 mm³, and a 500th of that is a cube of ∛0.3333 = 0.69336 mm: finer than the
  // kernel's own 2.887 mm (heat-page.test.ts works that by hand), so it is sent, down to 0.693.
  assert.equal(c.kernel.tests[0].test.size, 0.693);
  assert.match(last(c, ".testlab-results-how")!.textContent!, /A mesh of 1 tetrahedra/);
  select().value = "fine";
  select().dispatchEvent(new c.ctx.properties.ownerDocument.defaultView!.Event("change"));
  assert.equal(c.steps.at(-1), "Detail: fine");
  assert.equal(c.data().studies[0].mesh, "fine");
  assert.equal(last(c, ".testlab-results"), null, "the result was for another mesh");
  assert.match(words(), /^Fine: half the usual size, about eight times the points\. Slower; the stress at sharp inside corners and held edges reads higher the finer the mesh/);
  c.click("[data-testlab=run]");
  for (let i = 0; i < 4; i++) await c.settle();
  // Half of Normal's, 0.3465 down to 0.346.
  assert.equal(c.kernel.tests[1].test.size, 0.346);
  assert.match(last(c, ".testlab-results-how")!.textContent!, /A fine mesh of 1 tetrahedra/);
  select().value = "coarse";
  select().dispatchEvent(new c.ctx.properties.ownerDocument.defaultView!.Event("change"));
  assert.match(words(), /^Coarse: about twice the usual size/);
  c.click("[data-testlab=run]");
  for (let i = 0; i < 4; i++) await c.settle();
  assert.equal(c.kernel.tests[2].test.size, 1.38); // twice Normal's, 1.386 down
  assert.match(last(c, ".testlab-results-how")!.textContent!, /A coarse mesh of 1 tetrahedra/);
  // Kept through a remount (an Undo or a reload reads it from the project).
  page.unmount();
  const again = mountTestLabPage(c.ctx);
  await again.ready;
  assert.equal(select().value, "coarse");
  again.unmount();
});

test("Mesh (H4g): a part that can't be measured refuses Fine in words; a kernel refusal of Fine says Normal asks less", async () => {
  const c = context(1); // the stand-in body is flat: no thickness to size a mesh by
  design.names["body:feature-1"] = ["top", "bottom", "front", null];
  const page = await setUp(c);
  const choose = (m: string) => {
    const s = c.ctx.properties.querySelector<HTMLSelectElement>("select[name=mesh]")!;
    s.value = m;
    s.dispatchEvent(new c.ctx.properties.ownerDocument.defaultView!.Event("change"));
  };
  choose("fine");
  c.click("[data-testlab=run]");
  for (let i = 0; i < 4; i++) await c.settle();
  assert.equal(c.kernel.tests.length, 0);
  assert.match(c.status(), /Not run: the part's size can't be measured, so the Fine mesh can't be sized: choose Normal/);
  page.unmount();
  const d = context(1, tetraMesh);
  const page2 = await setUp(d);
  const chooseD = (m: string) => {
    const s = d.ctx.properties.querySelector<HTMLSelectElement>("select[name=mesh]")!;
    s.value = m;
    s.dispatchEvent(new d.ctx.properties.ownerDocument.defaultView!.Event("change"));
  };
  chooseD("fine");
  d.kernel.answer = () => new KernelError({ kind: "invalid-input", message: "The mesh is too big.", inputs: [] });
  d.click("[data-testlab=run]");
  for (let i = 0; i < 4; i++) await d.settle();
  assert.match(d.status(), /Not run: The mesh is too big\. This was with the Fine mesh: Normal asks for about an eighth of the points\./);
  // Normal's refusal says no more than the kernel's words.
  chooseD("normal");
  d.click("[data-testlab=run]");
  for (let i = 0; i < 4; i++) await d.settle();
  assert.match(d.status(), /Not run: The mesh is too big\.$/);
  // H4o: the kernel's too-many-points refusal said in TestLab's words (too-big.ts), no thicker wall, no mesh size.
  d.kernel.answer = () => new KernelError({ kind: "invalid-input", message: TOO_MANY, inputs: [] });
  d.click("[data-testlab=run]");
  for (let i = 0; i < 4; i++) await d.settle();
  assert.equal(d.status(), "Not run: This part's Normal mesh needs more points than TestLab can solve (at most 150,000). A mesh's points must be about as close together as the part's thinnest walls and smallest details are small, so a part that is large for how thin it is needs a great many.");
  chooseD("fine");
  d.click("[data-testlab=run]");
  for (let i = 0; i < 4; i++) await d.settle();
  assert.equal(d.status(), "Not run: This part's Fine mesh needs more points than TestLab can solve (at most 150,000). Normal asks for about an eighth of the points.");
  page2.unmount();
});

test("Check the mesh (H4h): after a Normal Run only Fine is solved, on one lent body; the Run's own answer stands for Normal; the outcome shown under the result", async () => {
  const c = context(1, tetraMesh);
  design.names["body:feature-1"] = ["top", "bottom", "front", null];
  const page = await setUp(c);
  // The stand-in's stress grows as the mesh gets finer: 10 MPa at Normal's 0.693 mm, 13 at Fine's 0.346 mm (30% up).
  c.kernel.answer = (t) => ({ ...standInAnswer(t), maxVonMises: t.size === 0.346 ? 13 : 10, vonMises: t.size === 0.346 ? [13, 5, 0] : [10, 5, 0], safetyFactor: t.strength / (t.size === 0.346 ? 13 : 10), size: t.size!, nodes: t.size === 0.346 ? 80 : 10 });
  assert.equal(last(c, "[data-testlab=check-mesh]"), null, "nothing to check before a Run");
  c.click("[data-testlab=run]");
  for (let i = 0; i < 4; i++) await c.settle();
  assert.equal(last(c, ".testlab-meshcheck-about")!.textContent, MESH_CHECK_ABOUT);
  const lentBefore = c.lending.lent;
  c.kernel.hold = true;
  last<HTMLButtonElement>(c, "[data-testlab=check-mesh]")!.click();
  for (let i = 0; i < 4; i++) await c.settle();
  // After a Normal Run only Fine is run: one test, 4 steps.
  assert.deepEqual(bar(c), { words: "Fine mesh: Getting the part ready…", now: "0", text: "Step 1 of 4: Fine mesh: Getting the part ready…" });
  c.kernel.stage!("solving");
  assert.deepEqual(bar(c), { words: "Fine mesh: Solving…", now: "50", text: "Step 3 of 4: Fine mesh: Solving…" });
  assert.equal(last(c, "[data-testlab=run]"), null, "no Run while the check works");
  assert.equal(last<HTMLButtonElement>(c, "[data-testlab=check-mesh]")!.disabled, true);
  c.kernel.release!();
  for (let i = 0; i < 4; i++) await c.settle();
  assert.equal(c.kernel.tests.length, 2, "the Run and one Fine run");
  assert.equal(c.kernel.tests[1].test.size, 0.346, "Fine at the part's own size halved, as the Mesh choice's");
  assert.equal(c.lending.lent - lentBefore, 1);
  assert.equal(c.lending.out, 0);
  const box = last<HTMLElement>(c, ".testlab-meshcheck")!;
  assert.equal(box.dataset.settles, "climbs");
  // (13 − 10) / 10 = 30%.
  assert.equal(box.querySelector(".testlab-meshcheck-verdict")!.textContent, "Less sure: a finer check gives a safety factor of 2.69, not 3.5."); // 35 / 13
  assert.equal(box.querySelector(".testlab-meshcheck-details .testlab-meshcheck-moved")!.textContent, "Not settled: the biggest stress rose 30% from Normal to Fine.");
  assert.match(box.textContent!, /Normal: 10 MPa, 10 points about 0\.693 mm apart\. Fine: 13 MPa, 80 points about 0\.346 mm apart\./);
  // The result shown is still the Run's: 35 / 10.
  assert.equal(last(c, ".testlab-results-factor-value")!.textContent, "3.5");
  assert.equal(c.data().studies[0].mesh, "normal", "the study's own choice is untouched");
  // A new Run takes the check away (it was of the last result).
  c.kernel.hold = false;
  c.click("[data-testlab=run]");
  for (let i = 0; i < 4; i++) await c.settle();
  assert.equal(last(c, ".testlab-meshcheck")!.dataset.settles, undefined);
  page.unmount();
});

test("Check the mesh (H4j): Show Fine's result puts the check's Fine run in the panel and the view, Back to your run returns; a new Run shows its own", async () => {
  const c = context(1, tetraMesh);
  design.names["body:feature-1"] = ["top", "bottom", "front", null];
  const page = await setUp(c);
  // As H4h's: 10 MPa at Normal's 0.693 mm, 13 at Fine's 0.346 mm.
  const fine = (t: StressTest) => t.size === 0.346;
  c.kernel.answer = (t) => ({ ...standInAnswer(t), maxVonMises: fine(t) ? 13 : 10, vonMises: fine(t) ? [13, 5, 0] : [10, 5, 0], safetyFactor: t.strength / (fine(t) ? 13 : 10), size: t.size!, nodes: fine(t) ? 80 : 10 });
  c.click("[data-testlab=run]");
  for (let i = 0; i < 4; i++) await c.settle();
  assert.equal(last(c, "[data-testlab=show-fine]"), null, "nothing to show before a check");
  last<HTMLButtonElement>(c, "[data-testlab=check-mesh]")!.click();
  for (let i = 0; i < 6; i++) await c.settle();
  const coloured = c.coloured.length;
  const shownBodies = c.shown.length;
  last<HTMLButtonElement>(c, "[data-testlab=show-fine]")!.click();
  for (let i = 0; i < 2; i++) await c.settle();
  // Fine's safety factor: PLA's 35 MPa over 13 = 2.6923…, shown 2.69.
  assert.equal(last(c, ".testlab-results h3")!.textContent, "Fine result");
  assert.equal(last(c, ".testlab-results-factor-value")!.textContent, "2.69");
  assert.match(last(c, ".testlab-results-card")!.textContent!, /Fine, from Check the mesh \(not the run you made\)/);
  assert.equal(last(c, "[data-testlab=show-fine]")!.textContent, "Back to your run");
  assert.match(last(c, ".testlab-meshcheck")!.textContent!, /The result above is Fine's run from this check, not the run you made/);
  assert.equal(c.shown.length, shownBodies + 1, "the Fine run's part drawn in the view");
  assert.ok(c.coloured.length > coloured);
  // Fine's colours, not the run's: its 5 MPa point is 5/13 of the way up the scale, not 5/10.
  assert.notDeepEqual(c.coloured.at(-1), c.coloured[coloured - 1]);
  assert.equal(c.kernel.tests.length, 2, "showing it solves nothing more");
  assert.equal(c.data().studies[0].mesh, "normal", "the study's own choice is untouched");
  last<HTMLButtonElement>(c, "[data-testlab=show-fine]")!.click();
  for (let i = 0; i < 2; i++) await c.settle();
  assert.equal(last(c, ".testlab-results h3")!.textContent, "Result");
  assert.equal(last(c, ".testlab-results-factor-value")!.textContent, "3.5");
  assert.equal(last(c, "[data-testlab=show-fine]")!.textContent, "Show Fine's result");
  // Fine shown again, then a new Run: its own result, and nothing to show until it is checked.
  last<HTMLButtonElement>(c, "[data-testlab=show-fine]")!.click();
  for (let i = 0; i < 2; i++) await c.settle();
  c.click("[data-testlab=run]");
  for (let i = 0; i < 4; i++) await c.settle();
  assert.equal(last(c, ".testlab-results h3")!.textContent, "Result");
  assert.equal(last(c, ".testlab-results-factor-value")!.textContent, "3.5");
  assert.equal(last(c, "[data-testlab=show-fine]"), null);
  // A design edit while Fine is shown: out of date like any result, and the button waits for a new Run.
  last<HTMLButtonElement>(c, "[data-testlab=check-mesh]")!.click();
  for (let i = 0; i < 6; i++) await c.settle();
  last<HTMLButtonElement>(c, "[data-testlab=show-fine]")!.click();
  for (let i = 0; i < 2; i++) await c.settle();
  c.graph.changed("feature-1");
  for (let i = 0; i < 4; i++) await c.settle();
  assert.equal(last(c, ".testlab-results h3")!.textContent, "Fine result (out of date)");
  assert.equal(last<HTMLButtonElement>(c, "[data-testlab=show-fine]")!.disabled, true);
  page.unmount();
});

test("Check the mesh (H4j): after a Fine Run there is no Fine result to swap in: the Run is Fine's", async () => {
  const c = context(1, tetraMesh);
  design.names["body:feature-1"] = ["top", "bottom", "front", null];
  const page = await setUp(c);
  const s = c.ctx.properties.querySelector<HTMLSelectElement>("select[name=mesh]")!;
  s.value = "fine";
  s.dispatchEvent(new c.ctx.properties.ownerDocument.defaultView!.Event("change"));
  c.click("[data-testlab=run]");
  for (let i = 0; i < 4; i++) await c.settle();
  last<HTMLButtonElement>(c, "[data-testlab=check-mesh]")!.click();
  for (let i = 0; i < 6; i++) await c.settle();
  assert.ok(last(c, ".testlab-meshcheck-verdict"));
  assert.equal(last(c, "[data-testlab=show-fine]"), null);
  page.unmount();
});

test("Check the mesh (H4j): the amber dot at the away line's spot, on whichever run is shown; Show turns the view to it", async () => {
  const c = context(1, tetraMesh);
  design.names["body:feature-1"] = ["top", "bottom", "front", null];
  const page = await setUp(c);
  // A thin strip held only at the origin (point 0 still), point 1 100 mm away (far past 2 × Normal's 0.693 mm), point 2
  // 1 mm from the hold. The biggest stress, at the hold, climbs 10 → 13; away, at (100, 0, 0), 4 → 5: up 25%.
  const fine = (t: StressTest) => t.size === 0.346;
  c.kernel.answer = (t) => {
    const top = fine(t) ? 13 : 10;
    return { ...standInAnswer(t), points: [0, 0, 0, 100, 0, 0, 0, 1, 0], displacement: [0, 0, 0, 0.002, 0, 0, 0.002, 0, 0], vonMises: [top, fine(t) ? 5 : 4, 1], maxVonMises: top, safetyFactor: t.strength / top, maxDisplacementAt: [100, 0, 0], size: t.size! };
  };
  const asked: number[][] = [];
  c.viewport.lookAtPlace = (p) => (asked.push([...p]), { centre: [...p], radius: 1 });
  c.click("[data-testlab=run]");
  for (let i = 0; i < 4; i++) await c.settle();
  assert.equal(c.overlays.has(AWAY_OVERLAY), false, "no dot before a check");
  last<HTMLButtonElement>(c, "[data-testlab=check-mesh]")!.click();
  for (let i = 0; i < 6; i++) await c.settle();
  assert.match(last(c, ".testlab-meshcheck-away")!.textContent!, /Normal reads 4 MPa and Fine 5 MPa \(up 25%\)/);
  const dot = c.overlays.get(AWAY_OVERLAY)!;
  assert.equal(dot.places![0].severity, "warning");
  // Drawn on the bent part: (100, 0, 0) moved 0.002 mm along x, times the drawn scale (above 1 for so small a bend).
  const [x, y, z] = (dot.places![0] as { point: number[] }).point;
  assert.ok(x > 100 && y === 0 && z === 0, `${x}, ${y}, ${z}`);
  last<HTMLButtonElement>(c, "[data-testlab=show-away]")!.click();
  assert.deepEqual(asked, [[x, y, z]]);
  // On Fine's run too.
  last<HTMLButtonElement>(c, "[data-testlab=show-fine]")!.click();
  for (let i = 0; i < 2; i++) await c.settle();
  assert.ok(c.overlays.has(AWAY_OVERLAY));
  last<HTMLButtonElement>(c, "[data-testlab=show-away]")!.click();
  assert.equal(asked.length, 2);
  // A view with no lookAtPlace frames the whole part instead (no throw).
  c.viewport.lookAtPlace = undefined;
  last<HTMLButtonElement>(c, "[data-testlab=show-away]")!.click();
  // Picking faces shows the part as it is: no result dots.
  c.click("[data-testlab=pick-held]");
  for (let i = 0; i < 2; i++) await c.settle();
  assert.equal(c.overlays.has(AWAY_OVERLAY), false);
  page.unmount();
});

test("Check the mesh (H4h): after a Coarse Run both Normal and Fine are solved; after a Fine Run only Normal; a settled pair says so", async () => {
  const c = context(1, tetraMesh);
  design.names["body:feature-1"] = ["top", "bottom", "front", null];
  const page = await setUp(c);
  const choose = (m: string) => {
    const s = c.ctx.properties.querySelector<HTMLSelectElement>("select[name=mesh]")!;
    s.value = m;
    s.dispatchEvent(new c.ctx.properties.ownerDocument.defaultView!.Event("change"));
  };
  choose("coarse");
  c.click("[data-testlab=run]");
  for (let i = 0; i < 4; i++) await c.settle();
  last<HTMLButtonElement>(c, "[data-testlab=check-mesh]")!.click();
  for (let i = 0; i < 6; i++) await c.settle();
  assert.deepEqual(c.kernel.tests.map((t) => t.test.size), [1.38, 0.693, 0.346], "Coarse's Run, then Normal and Fine");
  assert.equal(last<HTMLElement>(c, ".testlab-meshcheck")!.dataset.settles, "settled", "the stand-in's 10 MPa on both");
  assert.equal(last(c, ".testlab-meshcheck-verdict")!.textContent, "Sure: the safety factor is 3.5 on both Normal and Fine.", "after a Coarse Run the card's own number is neither's: both meshes are named");
  assert.match(last(c, ".testlab-meshcheck-details .testlab-meshcheck-moved")!.textContent!, /^Settled: the biggest stress changed by 0% from Normal to Fine, within 5%\.$/);
  choose("fine");
  c.click("[data-testlab=run]");
  for (let i = 0; i < 4; i++) await c.settle();
  last<HTMLButtonElement>(c, "[data-testlab=check-mesh]")!.click();
  for (let i = 0; i < 6; i++) await c.settle();
  assert.deepEqual(c.kernel.tests.slice(3).map((t) => t.test.size), [0.346, 0.693], "Fine's Run, then Normal only");
  page.unmount();
});

test("Check the mesh (H4h): Cancel shows nothing; a kernel refusal of Fine says Normal asks less; a bad answer is never compared; out of date turns it off", async () => {
  const c = context(1, tetraMesh);
  design.names["body:feature-1"] = ["top", "bottom", "front", null];
  const page = await setUp(c);
  c.click("[data-testlab=run]");
  for (let i = 0; i < 4; i++) await c.settle();
  c.kernel.hold = true;
  last<HTMLButtonElement>(c, "[data-testlab=check-mesh]")!.click();
  for (let i = 0; i < 4; i++) await c.settle();
  c.click("[data-testlab=cancel]");
  assert.equal(c.kernel.stopped, 1);
  c.kernel.release!();
  for (let i = 0; i < 4; i++) await c.settle();
  assert.equal(c.status(), STOPPED);
  assert.equal(last<HTMLElement>(c, ".testlab-meshcheck")!.dataset.settles, undefined, "nothing compared");
  assert.ok(last(c, ".testlab-results"), "the Run's result stays");
  c.kernel.hold = false;
  c.kernel.answer = (t) => (t.size === 0.346 ? new KernelError({ kind: "invalid-input", message: "The mesh is too big.", inputs: [] }) : standInAnswer(t));
  last<HTMLButtonElement>(c, "[data-testlab=check-mesh]")!.click();
  for (let i = 0; i < 4; i++) await c.settle();
  assert.equal(last(c, ".testlab-meshcheck-refused")!.textContent, "Not checked: The mesh is too big. This was with the Fine mesh: Normal asks for about an eighth of the points.");
  // H4o: the kernel's too-many-points refusal of the Fine run, in TestLab's words.
  c.kernel.answer = (t) => (t.size === 0.346 ? new KernelError({ kind: "invalid-input", message: TOO_MANY, inputs: [] }) : standInAnswer(t));
  last<HTMLButtonElement>(c, "[data-testlab=check-mesh]")!.click();
  for (let i = 0; i < 4; i++) await c.settle();
  assert.equal(last(c, ".testlab-meshcheck-refused")!.textContent, "Not checked: This part's Fine mesh needs more points than TestLab can solve (at most 150,000). Normal asks for about an eighth of the points.");
  // An answer that fails the Run's checks (out of balance) is refused, never compared.
  c.kernel.answer = (t) => (t.size === 0.346 ? { ...standInAnswer(t), reaction: [0, 0, 0] } : standInAnswer(t));
  last<HTMLButtonElement>(c, "[data-testlab=check-mesh]")!.click();
  for (let i = 0; i < 4; i++) await c.settle();
  assert.match(last(c, ".testlab-meshcheck-refused")!.textContent!, /^Not checked: /);
  assert.equal(c.lending.out, 0);
  // A design edit: the result is out of date, so the check waits for a new Run.
  c.graph.changed("feature-1");
  for (let i = 0; i < 4; i++) await c.settle();
  assert.equal(last<HTMLButtonElement>(c, "[data-testlab=check-mesh]")!.disabled, true);
  page.unmount();
});

test("Check the mesh (H4h): a set-up changed while it works shows nothing from it", async () => {
  const c = context(1, tetraMesh);
  design.names["body:feature-1"] = ["top", "bottom", "front", null];
  const page = await setUp(c);
  c.click("[data-testlab=run]");
  for (let i = 0; i < 4; i++) await c.settle();
  c.kernel.hold = true;
  last<HTMLButtonElement>(c, "[data-testlab=check-mesh]")!.click();
  for (let i = 0; i < 4; i++) await c.settle();
  chooseMaterial(c, "abs");
  c.kernel.release!();
  for (let i = 0; i < 4; i++) await c.settle();
  assert.match(c.status(), /The set-up changed while the mesh was checked, so the check is not shown/);
  assert.equal(last(c, ".testlab-meshcheck"), null);
  page.unmount();
});

test("Probe (H5a): a tap on the result reads the stress there, up to 3 kept, Bend reads the bend, ✕ clears one, an edit clears all", async () => {
  const c = context(1);
  design.names["body:feature-1"] = ["top", "bottom", "front", null];
  const page = await setUp(c, "pla");
  const probe = async (hit: [number, number, number] | undefined, more: Partial<ViewportPick> = {}) => {
    c.viewport.onPick!({ face: 0, shift: false, ...(hit ? { hit } : {}), ...more });
    await c.settle();
  };
  // Before any Run a tap reads nothing (and picks nothing: no face is being picked).
  await probe([0, 0, 0]);
  assert.deepEqual(c.viewport.pins, []);
  c.click("[data-testlab=run]");
  for (let i = 0; i < 4; i++) await c.settle();
  assert.equal(last(c, ".testlab-probe-hint")!.textContent, "Tap the part to read the number at that spot (up to 3). Half way up a bent side it can read several times too high, and on a twisted part up to about a quarter too low: a Fine mesh reads closer.");
  // The stand-in answer: a 1 mm right-angle triangle, its corners at 10, 5 and 0 MPa; only the first moves, 0.002 mm
  // along x, drawn 20 times bigger: so on the view it is at (0.04, 0, 0). The other two are held (they don't move at
  // all), and the answer's element size is 0.5 mm.
  // Tap 1, the drawn first corner: 10 MPa, 1 mm from both held corners, more than one element (0.5 mm): no words.
  await probe([0.04, 0, 0]);
  // Tap 2, the second corner: 5 MPa, a held point itself (0 mm away): near a sharp spot.
  await probe([1, 0, 0]);
  // Tap 3, the third corner: 0 MPa, held: near.
  await probe([0, 1, 0]);
  const words = () => c.viewport.pins.map((p) => [p.id, p.element.querySelector(".testlab-probe-value")!.textContent, p.element.classList.contains("testlab-probe-near")]);
  assert.deepEqual(words(), [
    ["testlab-probe-1", "10 MPa", false],
    ["testlab-probe-2", "5 MPa", true],
    ["testlab-probe-3", "0 MPa", true],
  ]);
  assert.deepEqual(c.viewport.pins[0].world, [0.04, 0, 0], "the label sits where the part is drawn");
  // The list under the result says the whole sentence by the near ones.
  const items = [...last<HTMLElement>(c, ".testlab-probe-list")!.querySelectorAll("li")].map((li) => li.textContent);
  assert.match(items[1]!, /^2: 5 MPa\. Near a sharp spot .*this number grows as the mesh gets finer/);
  // A double-tap's second tap and a tap off the part read nothing.
  await probe([0.04, 0, 0], { double: true });
  await probe(undefined);
  assert.equal(c.viewport.pins.length, 3);
  // A fourth lets the oldest go.
  await probe([0.04, 0, 0]);
  assert.deepEqual(c.viewport.pins.map((p) => p.id), ["testlab-probe-2", "testlab-probe-3", "testlab-probe-4"]);
  // Coloured by bend, the same spots read the bend: the first corner 0.002 mm, the held ones 0, with no sharp-spot words.
  last<HTMLButtonElement>(c, "[data-testlab-by=bend]")!.click();
  await c.settle();
  assert.deepEqual(words(), [
    ["testlab-probe-2", "0 mm", false],
    ["testlab-probe-3", "0 mm", false],
    ["testlab-probe-4", "0.002 mm", false],
  ]);
  // ✕ on a label clears that one.
  c.viewport.pins[0].element.querySelector<HTMLButtonElement>(".testlab-probe-clear")!.click();
  await c.settle();
  assert.deepEqual(c.viewport.pins.map((p) => p.id), ["testlab-probe-3", "testlab-probe-4"]);
  // A design edit: the view shows the part as it is, so every probe goes.
  c.graph.changed("feature-1");
  for (let i = 0; i < 4; i++) await c.settle();
  assert.deepEqual(c.viewport.pins, []);
  assert.equal(last(c, ".testlab-probe-list"), null);
  page.unmount();
});

test("Probe (H5a): Clear all, a new Run and a set-up change each clear the probes; while picking a tap picks, never probes; sleep takes the labels off", async () => {
  const c = context(1);
  design.names["body:feature-1"] = ["top", "bottom", "front", null];
  const page = await setUp(c, "pla");
  const probe = async (hit: [number, number, number]) => {
    c.viewport.onPick!({ face: 0, shift: false, hit });
    await c.settle();
  };
  c.click("[data-testlab=run]");
  for (let i = 0; i < 4; i++) await c.settle();
  await probe([0.04, 0, 0]);
  await probe([1, 0, 0]);
  assert.equal(c.viewport.pins.length, 2);
  last<HTMLButtonElement>(c, "[data-testlab=clear-probes]")!.click();
  await c.settle();
  assert.deepEqual(c.viewport.pins, []);
  await probe([0.04, 0, 0]);
  assert.equal(c.viewport.pins.length, 1);
  // Sleep takes the labels off the shared view; wake brings them back with the result.
  page.sleep!();
  assert.deepEqual(c.viewport.pins, []);
  page.wake!();
  for (let i = 0; i < 4; i++) await c.settle();
  assert.equal(c.viewport.pins.length, 1);
  // A new Run: a new answer, so the old probes go.
  c.click("[data-testlab=run]");
  for (let i = 0; i < 4; i++) await c.settle();
  assert.deepEqual(c.viewport.pins, []);
  await probe([0.04, 0, 0]);
  assert.equal(c.viewport.pins.length, 1);
  // Picking faces: the view shows the set-up, so the probes go, and a tap picks a face.
  c.click("[data-testlab=pick-held]");
  await c.settle();
  assert.deepEqual(c.viewport.pins, []);
  const steps = c.steps.length;
  await probe([0, 0, 0]);
  assert.equal(c.steps.length, steps + 1, "the tap was a pick (one undo step)");
  assert.deepEqual(c.viewport.pins, []);
  page.unmount();
});

/**
 * H5c's stand-in body: four flat faces as the wedge of test/aim.test.ts. Face 0 ("top" here) lies in z = 0 with outward
 * normal (0,0,−1), face 1 ("bottom") stands upright through (0,0,0)–(3,4,0) with normal (0.8,−0.6,0), face 2 ("front")
 * lies in z = 5, face 3 in x = −4; edge 7 is the line (0,0,0)–(3,4,0) where faces 0 and 1 meet.
 */
function wedgeMesh(): DisplayMesh {
  return {
    positions: [0, 0, 0, -4, 3, 0, 3, 4, 0, 0, 0, 0, 3, 4, 0, 0, 0, 5, 0, 0, 5, 3, 4, 5, -4, 3, 5, -4, 0, 0, -4, 3, 0, -4, 0, 5],
    normals: [],
    indices: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    triangle_faces: [0, 1, 2, 3],
    edge_lines: [0, 0, 0, 3, 4, 0],
    edge_line_edges: [7],
  };
}

/** Sets a select or input in the panel, as a person would. */
/** Types `value` into the last box `selector` matches without entering it (an input event, no change: no Enter yet). */
function typeOnly(c: ReturnType<typeof context>, selector: string, value: string) {
  const box = [...c.ctx.properties.querySelectorAll<HTMLInputElement>(selector)].at(-1)!;
  box.value = value;
  box.dispatchEvent(new (c.ctx.properties.ownerDocument.defaultView as unknown as typeof globalThis).Event("input", { bubbles: true }));
}

function choose(c: ReturnType<typeof context>, selector: string, value: string) {
  const box = [...c.ctx.properties.querySelectorAll<HTMLSelectElement | HTMLInputElement>(selector)].at(-1)!;
  box.value = value;
  box.dispatchEvent(new (c.ctx.properties.ownerDocument.defaultView as unknown as typeof globalThis).Event("change"));
}

test("H5c: a load in lbf aimed along an edge tapped, flipped, then at an angle typed: each one undo step, its arrow drawn, Run sends that force", async () => {
  const c = context(1, wedgeMesh);
  design.names["body:feature-1"] = ["top", "bottom", "front", null];
  const page = mountTestLabPage(c.ctx);
  await page.ready;
  byHand(c.ctx.properties);
  chooseMaterial(c, "pla");
  c.click("[data-testlab=pick-held]");
  await c.tap(2);
  c.click("[data-testlab=add-load]");
  await c.tap(0);
  c.click("[data-testlab=pick-load][aria-pressed=true]");
  choose(c, "select[name=unit]", "lbf");
  await c.settle();
  const load = () => (c.data().studies[0] as import("../src/study.ts").Study).loads[0];
  assert.equal(load().unit, "lbf");
  // 10 lbf = 44.48 N: 0.8 of the 1 litre bottle's 9.81 N is reached, the 5 kg bag's 49.0 N is 0.91 of: about the bag.
  assert.match(c.ctx.properties.textContent!, /How big is that\? About the weight of a 5 kg bag of flour\./);
  assert.match(c.ctx.properties.textContent!, /10 lbf \(44\.5 N\) square into the face on 1 face/);
  // Along an edge…: nothing changes until a tap; the view takes edges and says what to tap.
  choose(c, "select[name=direction]", "edge");
  await c.settle();
  assert.equal(load().direction, "into");
  assert.equal(c.viewport.pickWants?.(), "any");
  assert.equal(c.ctx.viewport.element.querySelector("#testlab-view-hint")?.textContent, "Tap a straight edge for Load 1 to push along.");
  // A tap on a face, not an edge: said, still picking.
  c.viewport.onPick!({ face: 2, shift: false });
  await c.settle();
  assert.match(c.status(), /Tap an edge of the part: the load will push along it\./);
  c.viewport.onPick!({ face: null, edge: 7, shift: false });
  await c.settle();
  await c.settle();
  assert.deepEqual(load().direction, { kind: "edge", faces: [{ ref: ref("body:feature-1/top"), label: "Top face", body: { kind: "body", id: "body:feature-1" } }, { ref: ref("body:feature-1/bottom"), label: "Bottom face", body: { kind: "body", id: "body:feature-1" } }], reversed: false });
  assert.equal(c.steps.at(-1), "Aim Load 1 along the edge between Top face and Bottom face");
  assert.equal(c.viewport.pickWants?.(), "faces", "picking ended");
  // The arrow on face 0: along n0 × n1 = (−0.6, −0.8, 0), lying in the face (it neither pushes onto nor pulls off it).
  const shaft = () => c.overlays.get(loadOverlay(load().id))!.places![0] as { from: number[]; to: number[] };
  const along = () => {
    const s = shaft();
    const d = s.to.map((x, k) => x - s.from[k]);
    const l = Math.hypot(...d);
    return d.map((x) => x / l);
  };
  along().forEach((x, k) => assert.ok(Math.abs(x - [-0.6, -0.8, 0][k]) < 1e-12, `arrow ${along()}`));
  c.click("[data-testlab=aim-flip]");
  await c.settle();
  await c.settle();
  assert.equal((load().direction as { reversed: boolean }).reversed, true);
  assert.equal(c.steps.at(-1), "Change Load 1");
  along().forEach((x, k) => assert.ok(Math.abs(x - [0.6, 0.8, 0][k]) < 1e-12, `flipped arrow ${along()}`));
  // At an angle…: starts from where it points now, (0.6, 0.8, 0): atan2(0.8, 0.6) = 53.130° from +X, level.
  choose(c, "select[name=direction]", "angle");
  await c.settle();
  assert.deepEqual(load().direction, { kind: "angle", around: 53.13, up: 0 });
  choose(c, "input[name=around]", "30");
  await c.settle();
  choose(c, "input[name=up]", "45");
  await c.settle();
  assert.deepEqual(load().direction, { kind: "angle", around: 30, up: 45 });
  choose(c, "input[name=up]", "100");
  await c.settle();
  assert.match(c.status(), /The angle up goes from −90° \(straight down\) to 90° \(straight up\)\./);
  assert.deepEqual(load().direction, { kind: "angle", around: 30, up: 45 }, "refused: kept as it was");
  // Merge review C4: an angle typed and not yet entered survives the redraw that the angle entered just before brings
  // (each change draws the panel again, then again once the view is looked up): "-45" typed in the up box while the
  // "15" entered in the other box is still being drawn is kept, and Enter stores it. Before, the redraw put the stored
  // 45 back in the box and threw the typed angle away (the browser check retried its typing to hide it).
  choose(c, "input[name=around]", "15");
  typeOnly(c, "input[name=up]", "-45");
  await c.settle();
  await c.settle();
  const up = [...c.ctx.properties.querySelectorAll<HTMLInputElement>("input[name=up]")];
  assert.equal(up.length, 1);
  assert.equal(up[0]!.value, "-45", "the typed angle is still in its box after the redraw");
  up[0]!.dispatchEvent(new (c.ctx.properties.ownerDocument.defaultView as unknown as typeof globalThis).Event("change"));
  await c.settle();
  assert.deepEqual(load().direction, { kind: "angle", around: 15, up: -45 });
  // Entered, the box shows what is stored from then on: a redraw never puts the typed text back over it.
  choose(c, "input[name=around]", "30");
  await c.settle();
  assert.equal(c.ctx.properties.querySelector<HTMLInputElement>("input[name=up]")!.value, "-45");
  choose(c, "input[name=up]", "45");
  await c.settle();
  assert.deepEqual(load().direction, { kind: "angle", around: 30, up: 45 });
  c.click("[data-testlab=run]");
  await c.settle();
  await c.settle();
  // 10 lbf = 44.482216152605 N along (cos 45° cos 30°, cos 45° sin 30°, sin 45°) = (0.6124, 0.3536, 0.7071).
  const f = (c.kernel.tests.at(-1)!.test.loads[0] as { force: number[] }).force;
  const n = 44.482216152605;
  [n * Math.SQRT1_2 * Math.sqrt(3) / 2, n * Math.SQRT1_2 * 0.5, n * Math.SQRT1_2].forEach((x, k) => assert.ok(Math.abs(f[k] - x) < 1e-12 * n, `force ${f}`));
  page.unmount();
});

test("H5c: square to a face tapped; the face lost in an edit is said in words and Run refuses; a pressure has no direction to choose", async () => {
  const c = context(1, wedgeMesh);
  design.names["body:feature-1"] = ["top", "bottom", "front", null];
  const page = mountTestLabPage(c.ctx);
  await page.ready;
  byHand(c.ctx.properties);
  try {
    chooseMaterial(c, "pla");
    c.click("[data-testlab=pick-held]");
    await c.tap(2);
    c.click("[data-testlab=add-load]");
    await c.tap(0);
    c.click("[data-testlab=pick-load][aria-pressed=true]");
    choose(c, "select[name=direction]", "face");
    await c.settle();
    assert.equal(c.viewport.pickWants?.(), "faces");
    assert.equal(c.ctx.viewport.element.querySelector("#testlab-view-hint")?.textContent, "Tap a flat face for Load 1 to push square into.");
    // Face 3 has no name of its own: refused, still picking.
    c.viewport.onPick!({ face: 3, shift: false });
    await c.settle();
    assert.match(c.status(), /no name of its own after the last edit, so a direction on it could not follow the design/);
    // Cancel ends picking, the direction as it was.
    c.click("[data-testlab=aim-cancel]");
    await c.settle();
    assert.equal(c.viewport.pickWants?.(), "faces");
    assert.equal((c.data().studies[0] as import("../src/study.ts").Study).loads[0].direction, "into");
    choose(c, "select[name=direction]", "face");
    await c.settle();
    c.viewport.onPick!({ face: 1, shift: false });
    await c.settle();
    await c.settle();
    assert.deepEqual((c.data().studies[0] as import("../src/study.ts").Study).loads[0].direction, { kind: "face", face: { ref: ref("body:feature-1/bottom"), label: "Bottom face", body: { kind: "body", id: "body:feature-1" } }, reversed: false });
    assert.match(c.ctx.properties.textContent!, /Pushes square into Bottom face\./);
    c.click("[data-testlab=run]");
    await c.settle();
    await c.settle();
    // 10 N square into face 1: against (0.8, −0.6, 0), so (−8, 6, 0) N.
    const f = (c.kernel.tests.at(-1)!.test.loads[0] as { force: number[] }).force;
    [-8, 6, 0].forEach((x, k) => assert.ok(Math.abs(f[k] - x) < 1e-12, `force ${f}`));
    // The edit takes the bottom face away: said on the load, and Run refuses.
    design.names["body:feature-1"] = ["top", "left", "front", null];
    c.graph.changed("feature-1");
    page.sleep!();
    page.wake!();
    await c.settle();
    await c.settle();
    assert.match(c.status(), /Load 1's direction follows Bottom face, which can't be followed: the last edit took it off the body\. Choose its direction again\./);
    const before = c.kernel.tests.length;
    c.click("[data-testlab=run]");
    await c.settle();
    await c.settle();
    assert.equal(c.kernel.tests.length, before, "not run with a lost direction");
    // A pressure: no direction to choose, and no aim line.
    choose(c, "select[name=unit]", "bar");
    await c.settle();
    assert.equal([...c.ctx.properties.querySelectorAll<HTMLSelectElement>("select[name=direction]")].at(-1)!.disabled, true);
    assert.equal((c.data().studies[0] as import("../src/study.ts").Study).loads[0].direction, "into");
    assert.equal(c.ctx.properties.querySelector(".testlab-aim-box"), null);
  } finally {
    design.names["body:feature-1"] = ["top", "bottom", "front", null];
    page.unmount();
  }
});

/** A unit vector at `around` degrees from +X towards +Y and `up` degrees above level, worked by Math (not by the code under test). */
const way = (around: number, up: number): [number, number, number] => {
  const [a, u] = [(around * Math.PI) / 180, (up * Math.PI) / 180];
  return [Math.cos(u) * Math.cos(a), Math.cos(u) * Math.sin(a), Math.sin(u)];
};

test("H5c3: an angle-aimed load's arrow dragged: each move snaps to 15° and is drawn, not kept; let go, one undo step; called off or let go where it was, none", async () => {
  const c = context(1, wedgeMesh);
  design.names["body:feature-1"] = ["top", "bottom", "front", null];
  const page = mountTestLabPage(c.ctx);
  await page.ready;
  byHand(c.ctx.properties);
  chooseMaterial(c, "pla");
  c.click("[data-testlab=pick-held]");
  await c.tap(2);
  c.click("[data-testlab=add-load]");
  await c.tap(0);
  c.click("[data-testlab=pick-load][aria-pressed=true]");
  await c.settle();
  const load = () => (c.data().studies[0] as import("../src/study.ts").Study).loads[0];
  // A named direction: no arrow to drag (the boxes and taps aim those).
  assert.deepEqual(c.viewport.aims.arrows, []);
  assert.equal(c.viewport.aims.onAim, null);
  // A new load pushes square into its face: at an angle starts from that one way. Face 0's one triangle (0,0,0),
  // (−4,3,0), (3,4,0) winds to (−4,3,0) × (3,4,0) = (0, 0, −25), so it faces −Z and into it is +Z: around 0, up 90.
  assert.equal(load().direction, "into");
  choose(c, "select[name=direction]", "angle");
  await c.settle();
  assert.deepEqual(load().direction, { kind: "angle", around: 0, up: 90 });
  choose(c, "select[name=direction]", "down");
  await c.settle();
  choose(c, "select[name=direction]", "angle");
  await c.settle();
  // Down as angles: around 0, up −90 (NAMED_ANGLES).
  assert.deepEqual(load().direction, { kind: "angle", around: 0, up: -90 });
  assert.match(c.ctx.properties.textContent!, /Or drag its arrow on the part: it turns in 15° steps and snaps to the axes\./);
  // One arrow, the load's, on face 0's middle: the one triangle (0,0,0), (−4,3,0), (3,4,0), centroid (−1/3, 7/3, 0);
  // straight down, (0, 0, −1) exactly (a quarter turn).
  const [arrow] = c.viewport.aims.arrows;
  assert.equal(c.viewport.aims.arrows.length, 1);
  assert.equal(arrow.id, load().id);
  arrow.foot.forEach((x, k) => assert.ok(Math.abs(x - [-1 / 3, 7 / 3, 0][k]) < 1e-12, `foot ${arrow.foot}`));
  assert.deepEqual([...arrow.direction], [0, 0, -1]);
  const onAim = c.viewport.aims.onAim!;
  const stepsBefore = c.steps.length;
  const shaft = () => {
    const s = c.overlays.get(loadOverlay(load().id))!.places![0] as { from: number[]; to: number[] };
    const d = s.to.map((x, k) => x - s.from[k]);
    return d.map((x) => x / Math.hypot(...d));
  };
  // Dragged to 37.4° round, 7.4° up: each 7.4° from the step below and 7.6° from the one above, so 30° round, level.
  onAim({ id: arrow.id, direction: way(37.4, 7.4), done: false });
  await c.settle();
  shaft().forEach((x, k) => assert.ok(Math.abs(x - way(30, 0)[k]) < 1e-12, `previewed ${shaft()}`));
  c.viewport.aims.arrows[0].direction.forEach((x, k) => assert.ok(Math.abs(x - way(30, 0)[k]) < 1e-12, `arrow ${c.viewport.aims.arrows[0].direction}`));
  assert.deepEqual(load().direction, { kind: "angle", around: 0, up: -90 }, "a move is drawn, not kept");
  assert.equal(c.steps.length, stepsBefore, "no undo step while dragging");
  // On to 37.6° round, 7.6° up: past both midpoints, so 45° round, 15° up.
  onAim({ id: arrow.id, direction: way(37.6, 7.6), done: false });
  await c.settle();
  shaft().forEach((x, k) => assert.ok(Math.abs(x - way(45, 15)[k]) < 1e-12, `previewed ${shaft()}`));
  onAim({ id: arrow.id, direction: way(37.6, 7.6), done: true });
  await c.settle();
  await c.settle();
  assert.deepEqual(load().direction, { kind: "angle", around: 45, up: 15 });
  assert.deepEqual(c.steps.slice(stepsBefore), ["Aim Load 1 45° from +X towards +Y, 15° up"], "one undo step");
  assert.equal([...c.ctx.properties.querySelectorAll<HTMLInputElement>("input[name=around]")].at(-1)!.value, "45");
  assert.equal([...c.ctx.properties.querySelectorAll<HTMLInputElement>("input[name=up]")].at(-1)!.value, "15");
  // Let go where it already points (44° round, 16° up snaps to 45°, 15°): nothing stored.
  c.viewport.aims.onAim!({ id: arrow.id, direction: way(44, 16), done: true });
  await c.settle();
  assert.equal(c.steps.length, stepsBefore + 1, "no step for no change");
  // Called off by the browser mid-drag: drawn as stored again, nothing stored.
  c.viewport.aims.onAim!({ id: arrow.id, direction: way(-100, -50), done: false });
  await c.settle();
  shaft().forEach((x, k) => assert.ok(Math.abs(x - way(-105, -45)[k]) < 1e-12, `previewed ${shaft()}`));
  c.viewport.aims.onAim!({ id: arrow.id, direction: way(-100, -50), done: true, cancelled: true });
  await c.settle();
  shaft().forEach((x, k) => assert.ok(Math.abs(x - way(45, 15)[k]) < 1e-12, `back ${shaft()}`));
  assert.deepEqual(load().direction, { kind: "angle", around: 45, up: 15 });
  assert.equal(c.steps.length, stepsBefore + 1);
  // Near straight up (88° up): snapped straight up, kept with 0 round as the named "up" is.
  c.viewport.aims.onAim!({ id: arrow.id, direction: way(130, 88), done: true });
  await c.settle();
  assert.deepEqual(load().direction, { kind: "angle", around: 0, up: 90 });
  // While a face is picked for a load, no arrow (the tap is for the face); after, it is back.
  c.click("[data-testlab=pick-load]");
  await c.settle();
  assert.deepEqual(c.viewport.aims.arrows, []);
  c.click("[data-testlab=pick-load][aria-pressed=true]");
  await c.settle();
  assert.equal(c.viewport.aims.arrows.length, 1);
  // A result on show: no arrow (the set-up isn't what the view shows).
  c.click("[data-testlab=run]");
  await c.settle();
  await c.settle();
  assert.ok(c.coloured.at(-1) !== null, "the result is shown");
  assert.deepEqual(c.viewport.aims.arrows, []);
  // Asleep: none, and nobody hears a drag.
  page.sleep!();
  assert.deepEqual(c.viewport.aims, { arrows: [], onAim: null });
  page.unmount();
});

// bug-reports #33 (A4-1, A4-2): the study's graph node reads the features there when it was last looked up, so a feature
// ADDED after a Run (or a body hidden, which changes what Join all joins) marked nothing, and a Run whose design was edited
// while it worked marked itself up to date over the edit. Each answer now keeps the Design data it was worked out from.
const designState = (c: ReturnType<typeof context>) => last(c, ".testlab-page-state")!.textContent;
const freshDesign = () => ({ version: 32, nextId: 2, profiles: [], sketches: [], timeline: { features: [{ id: "feature-1", kind: "box" }] } });

test("a feature added in Design after a Run marks the result out of date; a colour or an origin plane shown does not (A4-1)", async () => {
  const c = context(1);
  design.names["body:feature-1"] = ["top", "bottom", "front", null];
  c.ctx.project.workspaces.design = freshDesign();
  const page = await setUp(c);
  c.click("[data-testlab=run]");
  for (let i = 0; i < 4; i++) await c.settle();
  assert.equal(designState(c), "Up to date with the design.");
  // Only the look changes (a body's colour, an origin plane's eye): the part tested is the same, so still up to date.
  const d = c.ctx.project.workspaces.design as ReturnType<typeof freshDesign> & { colours?: object; shownPlanes?: string[]; hidden?: string[] };
  d.colours = { "body:feature-1": "#ff0000" };
  d.shownPlanes = ["origin-xy"];
  page.sleep!();
  page.wake!();
  for (let i = 0; i < 4; i++) await c.settle();
  assert.equal(designState(c), "Up to date with the design.");
  assert.equal(c.graph.isStale(studyNode("study-1")), false);
  // A Scale added: a new feature id nothing reads, so the graph alone hears nothing (graph.changed is never called here).
  d.timeline.features.push({ id: "feature-3", kind: "scale" });
  page.sleep!();
  page.wake!();
  for (let i = 0; i < 4; i++) await c.settle();
  assert.equal(c.graph.isStale(studyNode("study-1")), true);
  assert.match(designState(c)!, /^Out of date: the design changed/);
  assert.equal(last<HTMLElement>(c, ".testlab-results")?.dataset.stale, "true");
  // Run again: up to date with the design as it is now.
  c.click("[data-testlab=run]");
  for (let i = 0; i < 4; i++) await c.settle();
  assert.equal(designState(c), "Up to date with the design.");
  // Hiding a body changes what Join all joins: out of date too.
  d.hidden = ["body:feature-2"];
  page.sleep!();
  page.wake!();
  for (let i = 0; i < 4; i++) await c.settle();
  assert.match(designState(c)!, /^Out of date: the design changed/);
});

test("the body tested hidden, or used up in a Combine, after a Run: the result is out of date though the body can't be looked up (bug-reports #65, L7-3)", async () => {
  const c = context(1);
  design.names["body:feature-1"] = ["top", "bottom", "front", null];
  c.ctx.project.workspaces.design = freshDesign();
  const page = await setUp(c);
  c.click("[data-testlab=run]");
  for (let i = 0; i < 4; i++) await c.settle();
  assert.equal(designState(c), "Up to date with the design.");
  (c.ctx.project.workspaces.design as ReturnType<typeof freshDesign> & { hidden?: string[] }).hidden = ["body:feature-1"];
  delete design.names["body:feature-1"]; // Design builds it no more: the look-up is refused
  page.sleep!();
  page.wake!();
  for (let i = 0; i < 4; i++) await c.settle();
  assert.equal(c.graph.isStale(studyNode("study-1")), true);
  assert.match(designState(c)!, /^Out of date: the design changed/);
  assert.equal(last<HTMLElement>(c, ".testlab-results")?.dataset.stale, "true");
  assert.equal(c.ctx.viewport.element.querySelector(".testlab-scale"), null, "no colours, no key to them");
  design.names["body:feature-1"] = ["top", "bottom", "front", null];
});

test("a design edit made while Run works leaves the answer out of date, never up to date (A4-2)", async () => {
  for (const how of ["added", "edited"] as const) {
    const c = context(1);
    design.names["body:feature-1"] = ["top", "bottom", "front", null];
    c.ctx.project.workspaces.design = freshDesign();
    await setUp(c);
    c.kernel.hold = true;
    c.click("[data-testlab=run]");
    for (let i = 0; i < 4; i++) await c.settle();
    assert.equal(c.kernel.tests.length, 1, "the Run is under way");
    const d = c.ctx.project.workspaces.design as ReturnType<typeof freshDesign>;
    if (how === "added") d.timeline.features.push({ id: "feature-3", kind: "scale" });
    else {
      (d.timeline.features[0] as { height?: number }).height = 5;
      c.graph.changed("feature-1");
    }
    c.kernel.release!();
    for (let i = 0; i < 4; i++) await c.settle();
    assert.ok(last(c, ".testlab-results"), `${how}: the answer is kept`);
    assert.equal(c.graph.isStale(studyNode("study-1")), true, `${how}: the study stays out of date`);
    assert.match(designState(c)!, /^Out of date: the design changed/, how);
    c.kernel.hold = false;
  }
});

test("a press on Run straight after typing a load is not lost: the panel waits for the press to end before it redraws (bug-reports #33, A4-5)", async () => {
  const c = context(1);
  design.names["body:feature-1"] = ["top", "bottom", "front", null];
  await setUp(c);
  for (let i = 0; i < 4; i++) await c.settle(); // the look-up after picking has drawn
  const doc = c.ctx.properties.ownerDocument;
  const win = doc.defaultView as unknown as { PointerEvent?: typeof Event; Event: typeof Event };
  const pointer = (type: string) => new (win.PointerEvent ?? win.Event)(type, { bubbles: true });
  const amount = last<HTMLInputElement>(c, "input[name=amount]")!;
  const run = last<HTMLButtonElement>(c, "[data-testlab=run]")!;
  assert.equal(c.ctx.properties.contains(run), true);
  amount.value = "90";
  // A mouse press on Run: the box loses focus as the button goes down, so its change (stored, drawn) comes between
  // the press and the release. A button replaced then takes no click in a browser (the press and release land on two).
  run.dispatchEvent(pointer("pointerdown"));
  amount.dispatchEvent(new win.Event("change", { bubbles: true }));
  await c.settle();
  assert.equal(c.data().studies[0].loads[0].amount, 90, "the typed load is stored at once");
  assert.equal(c.ctx.properties.contains(run), true, "the Run button pressed is still the one in the panel");
  run.dispatchEvent(pointer("pointerup"));
  assert.equal(c.ctx.properties.contains(run), true, "still there for the click that follows the release");
  run.click();
  for (let i = 0; i < 4; i++) await c.settle();
  assert.equal(c.kernel.tests.length, 1, "one press ran the test");
  assert.deepEqual(c.kernel.tests[0].test.loads.map((l) => ("force" in l ? l.force[2] : null)), [-90]);
  // The panel drew once the press was over: the stored load shows.
  assert.equal(last<HTMLInputElement>(c, "input[name=amount]")!.value, "90");
});

test("a load typed with a decimal comma is that decimal; one with a word after it is refused in words, the load unchanged (bug-reports #33, A4-3)", async () => {
  const c = context(1);
  design.names["body:feature-1"] = ["top", "bottom", "front", null];
  await setUp(c);
  for (let i = 0; i < 4; i++) await c.settle();
  const type = async (text: string) => {
    const box = last<HTMLInputElement>(c, "input[name=amount]")!;
    box.value = text;
    box.dispatchEvent(new (c.ctx.properties.ownerDocument.defaultView as unknown as { Event: typeof Event }).Event("change", { bubbles: true }));
    for (let i = 0; i < 2; i++) await c.settle();
  };
  assert.equal(last<HTMLInputElement>(c, "input[name=amount]")!.type, "text");
  await type("1,5");
  assert.equal(c.data().studies[0].loads[0].amount, 1.5);
  await type("5 kg");
  assert.equal(c.data().studies[0].loads[0].amount, 1.5, "unchanged");
  assert.match(c.status(), /"5 kg" isn't a number: type the number alone/);
  await type("2*3");
  assert.equal(c.data().studies[0].loads[0].amount, 1.5, "unchanged");
});

test("a press whose release is never heard holds the panel's redraws for PRESS_HOLD_MS at most (bug-reports #33, A4-5)", async () => {
  const c = context(1);
  design.names["body:feature-1"] = ["top", "bottom", "front", null];
  await setUp(c);
  for (let i = 0; i < 4; i++) await c.settle();
  const win = c.ctx.properties.ownerDocument.defaultView as unknown as { PointerEvent?: typeof Event; Event: typeof Event };
  const run = last<HTMLButtonElement>(c, "[data-testlab=run]")!;
  run.dispatchEvent(new (win.PointerEvent ?? win.Event)("pointerdown", { bubbles: true }));
  const amount = last<HTMLInputElement>(c, "input[name=amount]")!;
  amount.value = "33";
  amount.dispatchEvent(new win.Event("change", { bubbles: true }));
  await c.settle();
  assert.equal(c.ctx.properties.contains(run), true, "held while the press may still be on");
  await new Promise((r) => setTimeout(r, PRESS_HOLD_MS + 50));
  assert.equal(c.ctx.properties.contains(run), false, "drawn once the press is over by the clock");
  assert.equal(last<HTMLInputElement>(c, "input[name=amount]")!.value, "33");
});

test("a name half typed while an OK in Design is still being checked is there again once it lands (bug-reports #46)", async () => {
  const history = quietHistory();
  const c = context(1, bodyMesh, history);
  design.names["body:feature-1"] = ["top", "bottom", "front", null];
  await setUp(c);
  for (let i = 0; i < 4; i++) await c.settle();
  last<HTMLButtonElement>(c, "[data-testlab=add-case]")!.click();
  for (let i = 0; i < 4; i++) await c.settle();
  const win = c.ctx.properties.ownerDocument.defaultView as unknown as { Event: typeof Event };
  const box = () => last<HTMLInputElement>(c, "[data-testlab=case-name]");
  box()!.value = "Both at o";
  box()!.dispatchEvent(new win.Event("input", { bubbles: true }));
  let land!: () => void;
  void history.hold(new Promise<void>((r) => (land = r)), true);
  last<HTMLButtonElement>(c, ".testlab-case")!.click(); // the case shown already: looks the study up again
  for (let i = 0; i < 3; i++) await c.settle();
  assert.match(c.ctx.properties.textContent!, /Waiting for the last step in DesignLab to finish…/);
  assert.equal(box() ?? null, null, "the note is in the boxes' place");
  land();
  for (let i = 0; i < 6; i++) await c.settle();
  assert.equal(box()!.value, "Both at o");
});

test("a click that ends a press draws at once, as before: its handler's draw is not held (bug-reports #33, A4-5)", async () => {
  const c = context(1);
  design.names["body:feature-1"] = ["top", "bottom", "front", null];
  await setUp(c);
  for (let i = 0; i < 4; i++) await c.settle();
  const win = c.ctx.properties.ownerDocument.defaultView as unknown as { PointerEvent?: typeof Event; Event: typeof Event };
  const pointer = (type: string) => new (win.PointerEvent ?? win.Event)(type, { bubbles: true });
  // A tap on Pick faces (Held here): press, release, click; the panel says it is picking straight after the click.
  const pick = last<HTMLButtonElement>(c, "[data-testlab=pick-held]")!;
  pick.dispatchEvent(pointer("pointerdown"));
  pick.dispatchEvent(pointer("pointerup"));
  pick.click();
  assert.equal(c.ctx.properties.contains(pick), false, "redrawn by the click's own handler, at once");
  assert.ok(last(c, "[data-testlab=pick-held]"), "the panel is drawn");
});

test("opened while an OK in Design is still being checked: says so, then lists the design that step leaves (bug-reports #46)", async () => {
  const history = quietHistory();
  let land!: () => void;
  void history.hold(new Promise<void>((r) => (land = r)), true);
  const c = context(1, bodyMesh, history);
  let listed = 0;
  c.ctx.representations.objectsOf = ((objectsOf) => (...a: Parameters<typeof objectsOf>) => (listed++, objectsOf(...a)))(c.ctx.representations.objectsOf.bind(c.ctx.representations));
  design.names["body:feature-1"] = ["top", "bottom", "front"];
  const page = mountTestLabPage(c.ctx);
  for (let i = 0; i < 3; i++) await c.settle();
  assert.match(c.ctx.properties.textContent!, /Waiting for the last step in DesignLab to finish…/);
  assert.equal(listed, 0, "the design as it was is never read");
  land();
  for (let i = 0; i < 6; i++) await c.settle();
  assert.ok(listed > 0);
  assert.doesNotMatch(c.ctx.properties.textContent!, /Waiting for the last step/);
  page.unmount();
});

test("bug-reports #52: a finished run says its answer, and Run, whose place the progress bar took, has the focus again", async () => {
  const c = context(1);
  design.names["body:feature-1"] = ["top", "bottom", "front", null];
  const page = await setUp(c, "pla");
  const doc = c.ctx.properties.ownerDocument;
  doc.body.append(c.ctx.properties); // on the page, so a button can hold the focus
  const said = () => [...doc.querySelectorAll("#said p")].map((p) => p.textContent);
  last<HTMLElement>(c, "[data-testlab=run]")!.focus();
  const before = said();
  c.click("[data-testlab=run]");
  for (let i = 0; i < 6; i++) await c.settle();
  // PLA across the layers: 35 MPa over the stand-in's 10 MPa is 3.5, over the 1.5 that Holds asks.
  assert.deepEqual(said(), [...before, "Result: Holds, safety factor 3.5."].slice(-4), "the answer, and none of the status over again (the last four said are kept)");
  assert.equal((doc.activeElement as HTMLElement | null)?.dataset.testlab, "run");
  page.unmount();
});

test("bug-reports #52: the status says a line when it is new, not on every redraw, and a Run refused twice is heard twice", async () => {
  const c = context(1);
  design.names["body:feature-1"] = ["top", "bottom", "front", null];
  const page = mountTestLabPage(c.ctx);
  for (let i = 0; i < 4; i++) await c.settle();
  byHand(c.ctx.properties);
  const doc = c.ctx.properties.ownerDocument;
  const all: string[] = [];
  const region = doc.querySelector("#said")!;
  const append = region.append.bind(region);
  region.append = (...nodes) => (all.push(...nodes.map((n) => (typeof n === "string" ? n : (n.textContent ?? "")))), append(...nodes));
  const redraw = async () => {
    page.sleep!();
    page.wake!();
    for (let i = 0; i < 3; i++) await c.settle();
  };
  await redraw();
  assert.deepEqual(all, [], "drawn again with nothing new");
  assert.equal(c.ctx.properties.querySelector(".testlab-page-status")!.hasAttribute("role"), false, "made afresh each redraw, a live region would be read again");
  for (let i = 0; i < 2; i++) {
    c.click("[data-testlab=run]");
    for (let k = 0; k < 3; k++) await c.settle();
  }
  const refusals = all.filter((w) => w.startsWith("Not run: fix what is said below first."));
  assert.equal(refusals.length, 2, JSON.stringify(all));
  assert.equal(refusals[0], refusals[1], "each with what there is to fix");
  assert.match(refusals[0], /Choose what the part is made of/);
  page.unmount();
});

test("Tab straight after typing a load: the panel waits until the focus has moved, then redraws with it there (bug-reports #67, T1-2)", async () => {
  const c = context(1);
  design.names["body:feature-1"] = ["top", "bottom", "front", null];
  await setUp(c);
  for (let i = 0; i < 4; i++) await c.settle();
  const doc = c.ctx.properties.ownerDocument;
  doc.body.append(c.ctx.properties);
  const win = doc.defaultView as unknown as { KeyboardEvent: typeof KeyboardEvent; Event: typeof Event };
  const amount = last<HTMLInputElement>(c, "input[name=amount]")!;
  const unit = last<HTMLSelectElement>(c, "select[name=unit]")!;
  amount.focus();
  amount.value = "90";
  amount.dispatchEvent(new win.Event("input", { bubbles: true }));
  // What a browser does on Tab, in one task: the key, then the change of the box left, then the focus on the next box.
  amount.dispatchEvent(new win.KeyboardEvent("keydown", { key: "Tab", bubbles: true }));
  amount.dispatchEvent(new win.Event("change", { bubbles: true }));
  assert.equal(c.data().studies[0].loads[0].amount, 90, "stored at once");
  assert.equal(c.ctx.properties.contains(unit), true, "the list the focus goes to is still there");
  unit.focus();
  for (let i = 0; i < 4; i++) await c.settle();
  assert.equal(last<HTMLInputElement>(c, "input[name=amount]")!.value, "90");
  const now = last<HTMLSelectElement>(c, "select[name=unit]")!;
  assert.ok(now !== unit, "the panel was drawn again");
  assert.ok(doc.activeElement === now, "and the focus is on the unit");
});

test("Pick faces then Done picking with nothing changed brings the result back; a face picked takes it away (bug-reports #67, T1-5)", async () => {
  const c = context(1);
  design.names["body:feature-1"] = ["top", "bottom", "front", null];
  await setUp(c, "pla");
  c.click("[data-testlab=run]");
  for (let i = 0; i < 4; i++) await c.settle();
  const factor = () => last(c, ".testlab-results-factor-value")?.textContent ?? null;
  assert.equal(factor(), "3.5"); // 35 MPa / 10 MPa, as the Run test above
  c.click("[data-testlab=pick-held]");
  await c.settle();
  assert.ok(c.overlays.has(HELD_OVERLAY) && !c.overlays.has(RESULT_OVERLAY), "while picking the view shows the part as it is");
  c.click("[data-testlab=pick-held]");
  for (let i = 0; i < 4; i++) await c.settle();
  assert.equal(last(c, ".testlab-page-state")!.textContent, "Up to date with the design.");
  assert.equal(factor(), "3.5", "and the result it speaks of is there");
  assert.ok(c.overlays.has(RESULT_OVERLAY), "in the view too");
  // Picking a load's direction and Cancel, the same.
  const direction = last<HTMLSelectElement>(c, "select[name=direction]")!;
  direction.value = "face";
  direction.dispatchEvent(new (direction.ownerDocument.defaultView as unknown as { Event: typeof Event }).Event("change"));
  for (let i = 0; i < 4; i++) await c.settle();
  assert.ok(!c.overlays.has(RESULT_OVERLAY));
  c.click("[data-testlab=aim-cancel]");
  for (let i = 0; i < 4; i++) await c.settle();
  assert.equal(factor(), "3.5");
  assert.ok(c.overlays.has(RESULT_OVERLAY));
  // A face picked is another set-up: its result goes, and the line says so.
  c.click("[data-testlab=pick-held]");
  await c.tap(2);
  c.click("[data-testlab=pick-held]");
  for (let i = 0; i < 4; i++) await c.settle();
  assert.equal(factor(), null);
  assert.equal(last(c, ".testlab-page-state")!.textContent, "Changed since the last run: run it again to see the new result.");
});
