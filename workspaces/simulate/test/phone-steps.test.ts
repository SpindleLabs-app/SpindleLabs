// TestLab H5g3: on a phone the set-up is numbered steps, one open at a time (src/phone-steps.ts, page.ts `phoneSteps`).
// By hand: the first step to open, each closed step's line, the list's order, numbers and Next. Seeded: 400 runs of
// random heading and Next taps on the list against a one-line model of the step open. Over the page (happy-dom at
// 375 px wide, a stand-in Design): the stress study's five steps and the heat study's four in order, one open, the open
// step kept through edits, picking and a remount, the same boxes and undo steps as a wide screen, and at 1024 px no steps.
// Browser: apps/fission/e2e/testlab-steps.mjs (375 × 667 and 393 × 852 with taps, the bottom bar in every shot).

import { test } from "node:test";
import assert from "node:assert/strict";
import { ChangeNotes, DependencyGraph, emptyProject, RepresentationRegistry, type BodyReference, type DisplayMesh, type FaceFound, type FaceReference, type StableId, type ViewportPick, type WorkspaceContext } from "@fission/core";
import { mountTestLabPage, readTestLab, setHeatShown, situationOf } from "../src/index.ts";
import { BAR_GAP, firstOpen, HEAT_STEPS, sheetBottom, heatSummary, heldSummary, madeSummary, meshSummary, phoneStepsSection, pickingStep, pushedSummary, STEP_TITLES, STRESS_STEPS, type PhoneStep, type StepId } from "../src/phone-steps.ts";
import type { TestStudy } from "../src/study.ts";

const { Window } = await import("happy-dom");

test("the step opened first: the first not filled in, else Run", () => {
  const s = (done: boolean[]) => STRESS_STEPS.map((id, i) => ({ id, done: done[i] }));
  assert.equal(firstOpen(s([false, false, false, true, false])), "made");
  assert.equal(firstOpen(s([true, false, false, true, false])), "held");
  assert.equal(firstOpen(s([true, true, false, true, false])), "pushed");
  assert.equal(firstOpen(s([true, false, true, true, false])), "held"); // a load before a hold: the hold is still missing
  assert.equal(firstOpen(s([true, true, true, true, false])), "run"); // all set up: Run (not run yet)
  assert.equal(firstOpen(s([true, true, true, true, true])), "run"); // all done: the last
  assert.equal(firstOpen(HEAT_STEPS.map((id) => ({ id, done: id !== "heat" }))), "heat");
  assert.throws(() => firstOpen([]), /a set-up has steps/);
});

test("each closed step's line, by hand", () => {
  assert.equal(madeSummary(null), "Not chosen yet");
  assert.equal(madeSummary("PLA (printed)"), "PLA (printed)");
  assert.equal(heldSummary(0), "No face held yet");
  assert.equal(heldSummary(1), "1 face held");
  assert.equal(heldSummary(2), "2 faces held");
  assert.equal(heldSummary(1200), "1,200 faces held");
  assert.equal(pushedSummary([]), "No load yet");
  assert.equal(pushedSummary([0]), "1 load, no face picked yet");
  assert.equal(pushedSummary([1]), "1 load on 1 face");
  assert.equal(pushedSummary([2, 1]), "2 loads on 3 faces");
  assert.equal(heatSummary(0, 0, 0), "Nothing yet");
  assert.equal(heatSummary(1, 0, 0), "1 hold");
  assert.equal(heatSummary(2, 1, 3), "2 holds, 1 heated, 3 cooled");
  assert.equal(heatSummary(0, 0, 1), "1 cooled");
  assert.equal(meshSummary("coarse"), "Coarse");
  assert.equal(meshSummary("normal"), "Normal");
  assert.equal(meshSummary("fine"), "Fine");
  assert.equal(pickingStep(null), null);
  assert.equal(pickingStep("held"), "held");
  assert.equal(pickingStep("load"), "pushed");
  assert.equal(pickingStep("aim"), "pushed"); // a load's direction is picked in its own step
  assert.equal(pickingStep("heat"), "heat");
  assert.deepEqual(STRESS_STEPS.map((id) => STEP_TITLES[id]), ["Made of", "What holds it", "What pushes", "Mesh", "Run"]);
  assert.deepEqual(HEAT_STEPS.map((id) => STEP_TITLES[id]), ["Made of", "Heat in and out", "Mesh", "Run"]);
});

test("the sheet's bottom: just above the view's bottom bar, by hand", () => {
  assert.equal(BAR_GAP, 8);
  // 375 × 667: the room ends at 667, the bar's top at 561 (two rows of 44 px buttons, 8 px in): 667 - 561 + 8 = 114.
  assert.equal(sheetBottom(667, 561, 98), 114);
  assert.equal(sheetBottom(852, 746, 98), 114); // 393 × 852, the same bar
  assert.equal(sheetBottom(667, 560.4, 98), 115); // a part pixel up: never over the bar
  // No bar shown (no height, or not laid out): the shell's own place.
  assert.equal(sheetBottom(667, 561, 0), 0);
  assert.equal(sheetBottom(667, Number.NaN, 98), 0);
  assert.equal(sheetBottom(Number.POSITIVE_INFINITY, 561, 98), 0);
  // A bar below the room (off screen) needs no lift.
  assert.equal(sheetBottom(667, 700, 98), 0);
});

/** The list drawn over `ids` with `open` open; each body a paragraph naming its step, so the open one can be seen. */
function drawn(ids: readonly StepId[], open: StepId | null, choose: (id: StepId | null) => void) {
  const doc = new Window().document as unknown as Document;
  const steps: PhoneStep[] = ids.map((id, i) => ({
    id,
    summary: `line ${i}`,
    done: i % 2 === 0,
    body: () => [Object.assign(doc.createElement("p"), { textContent: `body of ${id}` })],
  }));
  const list = phoneStepsSection(doc, steps, { open, choose });
  return { list, doc };
}

test("the list by hand: numbered in order, one open with its boxes and Next, the rest one line each", () => {
  const chosen: (StepId | null)[] = [];
  const { list } = drawn(STRESS_STEPS, "held", (id) => chosen.push(id));
  const items = [...list.querySelectorAll(":scope > li")] as HTMLElement[];
  assert.deepEqual(items.map((li) => li.dataset.step), ["made", "held", "pushed", "mesh", "run"]);
  assert.deepEqual(items.map((li) => li.querySelector(".testlab-step-number")!.textContent), ["1", "2", "3", "4", "5"]);
  assert.deepEqual(items.map((li) => li.querySelector(".testlab-step-title")!.textContent), ["Made of", "What holds it", "What pushes", "Mesh", "Run"]);
  assert.deepEqual(items.map((li) => li.dataset.open), ["false", "true", "false", "false", "false"]);
  assert.deepEqual(items.map((li) => li.querySelector(".testlab-step-head")!.getAttribute("aria-expanded")), ["false", "true", "false", "false", "false"]);
  // Closed: the line, no body. Open: no line, its body, then Next naming the step after.
  assert.deepEqual(items.map((li) => li.querySelector(".testlab-step-summary")?.textContent ?? null), ["line 0", null, "line 2", "line 3", "line 4"]);
  assert.deepEqual(items.map((li) => li.querySelector(".testlab-step-body p")?.textContent ?? null), [null, "body of held", null, null, null]);
  assert.equal(items[1].querySelector(".testlab-step-head")!.getAttribute("aria-controls"), items[1].querySelector(".testlab-step-body")!.id);
  assert.equal(list.querySelectorAll("[data-testlab=step-next]").length, 1);
  assert.equal(list.querySelector("[data-testlab=step-next]")!.textContent, "Next: What pushes");
  // Done steps say so to a screen reader in the number's label (the tick is the stylesheet's).
  assert.deepEqual(items.map((li) => li.querySelector(".testlab-step-number")!.getAttribute("aria-label")), ["Step 1, done:", "Step 2:", "Step 3, done:", "Step 4:", "Step 5, done:"]);
  // Taps: another heading opens it; the open one's heading closes it; Next opens the step after.
  (items[3].querySelector(".testlab-step-head") as HTMLButtonElement).click();
  (items[1].querySelector(".testlab-step-head") as HTMLButtonElement).click();
  (list.querySelector("[data-testlab=step-next]") as HTMLButtonElement).click();
  assert.deepEqual(chosen, ["mesh", null, "pushed"]);
  // The last step has no Next; none open has no body at all.
  assert.equal(drawn(STRESS_STEPS, "run", () => {}).list.querySelectorAll("[data-testlab=step-next]").length, 0);
  assert.equal(drawn(STRESS_STEPS, null, () => {}).list.querySelectorAll(".testlab-step-body").length, 0);
  // A body is built only when its step is open.
  const built: StepId[] = [];
  const doc = new Window().document as unknown as Document;
  phoneStepsSection(doc, HEAT_STEPS.map((id) => ({ id, summary: "", done: false, body: () => (built.push(id), []) })), { open: "mesh", choose: () => {} });
  assert.deepEqual(built, ["mesh"]);
});

test("400 seeded runs of heading and Next taps against a model of the step open", () => {
  let seed = 0x5eed_6305;
  const rand = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed % n;
  };
  for (let run = 0; run < 400; run++) {
    const ids = rand(2) === 0 ? STRESS_STEPS : HEAT_STEPS;
    let open: StepId | null = ids[rand(ids.length)];
    let model: StepId | null = open;
    for (let t = 0; t < 12; t++) {
      const { list } = drawn(ids, open, (id) => (open = id));
      const items = [...list.querySelectorAll(":scope > li")] as HTMLElement[];
      // The drawn list agrees with the model: at most one open, and it is the model's.
      assert.deepEqual(items.filter((li) => li.dataset.open === "true").map((li) => li.dataset.step), model === null ? [] : [model], `run ${run} tap ${t}`);
      assert.equal(list.querySelectorAll(".testlab-step-body").length, model === null ? 0 : 1);
      const next = list.querySelector<HTMLButtonElement>("[data-testlab=step-next]");
      assert.equal(next !== null, model !== null && model !== ids[ids.length - 1]);
      if (next !== null && rand(3) === 0) {
        next.click();
        model = ids[ids.indexOf(model!) + 1];
      } else {
        const k = rand(ids.length);
        (items[k].querySelector(".testlab-step-head") as HTMLButtonElement).click();
        model = model === ids[k] ? null : ids[k];
      }
      assert.equal(open, model, `run ${run} tap ${t}`);
    }
  }
});

// ---- Over the page: a stand-in Design with one six-faced body (as next-face.test.ts's) ----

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

/** While set, each look-up the stand-in Design answers waits for its own release, in order (held open by a test). */
let heldLookUps: (() => void)[] | null = null;
/** How many bodies the stand-in Design lists (Body 1, Body 2). */
let listedBodies = 1;

function context(width: number, shared?: { project: ReturnType<typeof emptyProject>; graph: DependencyGraph; steps: string[] }) {
  const win = new Window({ width, height: 667 });
  const doc = win.document as unknown as Document;
  const el = () => doc.createElement("div") as unknown as HTMLElement;
  const viewport = {
    element: el(),
    showSelection: () => {},
    onPick: null as ((p: ViewportPick) => void) | null,
    pickWants: null as unknown,
    showBody: () => {},
    showColourMap: () => {},
    showPins: () => {},
    showAimArrows: () => {},
    fit: () => null,
    fitSelection: () => null,
    lookAtFace: () => null,
    setOverlay: () => {},
    clearOverlay: () => {},
  };
  const registry = new RepresentationRegistry();
  registry.registerLister("design", () =>
    [1, 2].slice(0, listedBodies).map((n) => ({ type: "design.feature", id: `feature-${n}`, label: `Body ${n}`, ref: { kind: "body", id: `body:feature-${n}` as StableId } as BodyReference })),
  );
  registry.registerFaceFinder("design", async (_project, body, refs) => {
    if (heldLookUps !== null) await new Promise<void>((r) => heldLookUps!.push(r)); // a test looking at the page meanwhile
    const faces = IDS.map((n) => ({ kind: "face", id: `${body.id}/${n}` as StableId }) as FaceReference);
    const found = refs.map((r): FaceFound => {
      const i = faces.findIndex((f) => f.id === r.id);
      return i >= 0 ? { status: "found", face: i } : { status: "gone", why: "the last edit took it off the body" };
    });
    return { mesh: bodyMesh(IDS.length), faces, labels: LABELS, found, inputs: ["feature-1"] };
  });
  const graph = shared?.graph ?? new DependencyGraph();
  if (!shared) graph.set({ id: "feature-1", label: "Box 1", workspace: "design", cost: "cheap" });
  const steps = shared?.steps ?? [];
  const project = shared?.project ?? emptyProject();
  const ctx = { project, projectChanged: (label?: string) => void steps.push(label ?? "Edit"), graph, changeNotes: new ChangeNotes(), toolbar: el(), browser: el(), properties: el(), viewport, representations: registry, kernel: {} } as unknown as WorkspaceContext;
  const q = <T extends Element = HTMLElement>(sel: string) => ctx.properties.querySelector(sel) as unknown as T | null;
  const settle = async () => {
    for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
  };
  const click = async (sel: string) => {
    const b = q<HTMLButtonElement>(sel);
    if (b === null) throw new Error(`no ${sel} on the page: ${ctx.properties.textContent}`);
    b.click();
    await settle();
  };
  const choose = async (sel: string, value: string) => {
    const s = q<HTMLSelectElement>(sel);
    if (s === null) throw new Error(`no ${sel} on the page: ${ctx.properties.textContent}`);
    s.value = value;
    s.dispatchEvent(new win.Event("change") as unknown as Event);
    await settle();
  };
  const tap = async (face: number) => {
    viewport.onPick!({ face, shift: false });
    await settle();
  };
  /** The steps as drawn: each step's id, number, title, whether open and its line (null while open). */
  const stepsShown = () =>
    [...ctx.properties.querySelectorAll(".testlab-steps > li")].map((li) => {
      const e = li as unknown as HTMLElement;
      return `${e.querySelector(".testlab-step-number")!.textContent} ${e.querySelector(".testlab-step-title")!.textContent}${e.dataset.done === "true" ? " ✓" : ""}: ${e.dataset.open === "true" ? "OPEN" : e.querySelector(".testlab-step-summary")!.textContent}`;
    });
  /** Whether faces are being picked: the hint over the view says what a tap does only then. */
  const picking = () => !(viewport.element.querySelector("#testlab-view-hint") as unknown as HTMLElement).hidden;
  const open = () => (ctx.properties.querySelector(".testlab-steps > li[data-open=true]") as unknown as HTMLElement | null)?.dataset.step ?? null;
  const study = () => readTestLab(project.workspaces.simulate).studies.find((s) => s.kind === "static") as TestStudy;
  return { win, ctx, q, click, choose, tap, settle, steps, study, stepsShown, open, picking, viewport, shared: { project, graph, steps } };
}

async function mounted(width: number, shared?: Parameters<typeof context>[1]) {
  const c = context(width, shared);
  const page = mountTestLabPage(c.ctx);
  await page.ready;
  await c.settle();
  return { c, page };
}

test("a phone: the stress set-up as five numbered steps, one open, each closed one saying what it holds", async () => {
  const { c, page } = await mounted(375);
  // "What is it for?" stays over the steps; Set it up myself closes it.
  assert.ok(c.q(".testlab-situations") !== null);
  const order = [...c.ctx.properties.querySelectorAll(".testlab-situations, .testlab-steps")].map((e) => (e as unknown as HTMLElement).className);
  assert.deepEqual(order, ["testlab-situations", "testlab-steps"]);
  await c.click("[data-testlab=situation-skip]");
  assert.deepEqual(c.stepsShown(), ["1 Made of: OPEN", "2 What holds it: No face held yet", "3 What pushes: No load yet", "4 Mesh ✓: Normal", "5 Run: 3 things to set up first"]);
  // Nothing of a closed step is drawn: the material's box is, the hold's isn't, and Run lives in step 5.
  assert.ok(c.q("select[name=material]") !== null);
  assert.equal(c.q("[data-testlab=pick-held]"), null);
  assert.equal(c.q("[data-testlab=run]"), null);
  assert.equal(c.q(".testlab-steps .testlab-step-body > section > h3")?.textContent, "Made of"); // kept in the page, hidden by the stylesheet
  // A material chosen: same undo step as on a wide screen, and step 1 stays open (nothing jumps under the finger).
  await c.choose("select[name=material]", "pla");
  assert.equal(c.steps.at(-1), "Make it of PLA");
  assert.equal(c.open(), "made");
  assert.match(c.stepsShown()[0], /^1 Made of ✓: OPEN$/);
  // Next: step 2. Its pick button picks as ever; a tap holds a face, one undo step, and step 2 stays open while picking.
  await c.click("[data-testlab=step-next]");
  assert.equal(c.open(), "held");
  await c.click("[data-testlab=pick-held]");
  await c.tap(0);
  assert.equal(c.steps.at(-1), "Hold Top face");
  await c.tap(5);
  assert.equal(c.steps.at(-1), "Hold Back face");
  assert.equal(c.open(), "held");
  assert.equal(c.q("[data-testlab=pick-held]")?.textContent, "Done picking");
  assert.equal(c.picking(), true);
  // The status is under the steps, not in the Run step: what a tap does is said whichever step is open.
  assert.match(c.q(".testlab-steps + .testlab-page-status")?.textContent ?? "", /^Tap faces of the body to pick them/);
  assert.equal(c.q(".testlab-steps .testlab-page-status"), null);
  // Another step's heading while picking: picking ends there, the hold kept, step 3 open.
  await c.click("[data-testlab=step-pushed]");
  assert.equal(c.open(), "pushed");
  assert.equal(c.picking(), false);
  assert.deepEqual(c.stepsShown().slice(0, 2), ["1 Made of ✓: PLA", "2 What holds it ✓: 2 faces held"]);
  // Add load starts picking its faces in step 3; a tap pushes the bottom.
  await c.click("[data-testlab=add-load]");
  assert.equal(c.q("[data-testlab=pick-load]")?.textContent, "Done picking");
  await c.tap(4);
  assert.equal(c.steps.at(-1), "Push Bottom face with Load 1");
  await c.tap(2);
  await c.click("[data-testlab=pick-load]");
  assert.equal(c.open(), "pushed");
  // The Run step: Run, ready; its line says so while closed.
  assert.equal(c.stepsShown()[4], "5 Run: Ready to run");
  await c.click("[data-testlab=step-run]");
  assert.ok(c.q("[data-testlab=run]") !== null);
  assert.equal(c.q<HTMLButtonElement>("[data-testlab=run]")!.disabled, false);
  assert.equal(c.q(".testlab-steps .testlab-page-state")?.textContent, "Not run yet.");
  assert.equal(c.q(".testlab-steps .testlab-page-note"), null, "the note under the set-up stays out of the steps");
  assert.ok(c.q(".testlab-steps ~ .testlab-page-note") !== null);
  // The open heading again: all closed, the whole list one line a step.
  await c.click("[data-testlab=step-run]");
  assert.equal(c.open(), null);
  assert.deepEqual(c.stepsShown(), ["1 Made of ✓: PLA", "2 What holds it ✓: 2 faces held", "3 What pushes ✓: 1 load on 2 faces", "4 Mesh ✓: Normal", "5 Run: Ready to run"]);
  // Mesh: the same choice, the same undo step; the line follows it.
  await c.click("[data-testlab=step-mesh]");
  await c.choose("select[name=mesh]", "fine");
  assert.equal(c.steps.at(-1), "Mesh: fine");
  await c.click("[data-testlab=step-mesh]");
  assert.equal(c.stepsShown()[3], "4 Mesh ✓: Fine");
  page.unmount();
});

test("a phone: the step open is kept through a remount (an Undo), and a fresh page opens the first not filled in", async () => {
  const first = await mounted(375);
  await first.c.click("[data-testlab=situation-skip]");
  await first.c.choose("select[name=material]", "pla");
  await first.c.click("[data-testlab=step-mesh]");
  first.page.unmount();
  const again = await mounted(375, first.c.shared); // Undo remounts TestLab on the same project and graph
  assert.equal(again.c.open(), "mesh");
  again.page.unmount();
  // Another project (another graph): nothing chosen, so the first step not filled in, the hold.
  const other = await mounted(375, { project: first.c.shared.project, graph: new DependencyGraph(), steps: [] });
  assert.equal(other.c.open(), "held");
  other.page.unmount();
});

test("a phone: a situation set up opens Run, the steps say what it wrote", async () => {
  const { c, page } = await mounted(375);
  // "Stand or foot pressed from above": the bottom held, the top pushed with the amount it offers, PLA.
  const sit = situationOf("stand");
  await c.click("[data-testlab=situation-stand]");
  for (const [i, step] of sit.steps.entries()) {
    if (step.kind === "pick") await c.tap(step.role === "held" ? 4 : 0);
    if (step.kind === "material") await c.choose("select[name=guide-material]", "pla");
      if (step.kind === "down") await c.click("[data-testlab=guide-down-down]");
    if (i < sit.steps.length - 1) await c.click("[data-testlab=guide-next]");
  }
  await c.click("[data-testlab=guide-finish]");
  assert.equal(c.q(".testlab-situations-guide"), null);
  assert.equal(c.open(), "run");
  assert.ok(c.q("[data-testlab=run]") !== null);
  assert.deepEqual(c.stepsShown(), ["1 Made of ✓: PLA", "2 What holds it ✓: 1 face held", "3 What pushes ✓: 1 load on 1 face", "4 Mesh ✓: Normal", "5 Run: OPEN"]);
  const s = c.study();
  assert.ok(s.kind === "static");
  assert.deepEqual([s.fixtures[0].faces.map((f) => f.label), s.loads[0].faces.map((f) => f.label)], [["Bottom face"], ["Top face"]]);
  page.unmount();
});

test("a phone: the heat set-up as four numbered steps", async () => {
  setHeatShown(true);
  try {
    const { c, page } = await mounted(375);
    await c.click("[data-testlab=kind-heat]");
    if (c.q("[data-testlab=situation-skip]")) await c.click("[data-testlab=situation-skip]");
    assert.deepEqual(c.stepsShown(), ["1 Made of: OPEN", "2 Heat in and out: Nothing yet", "3 Mesh ✓: Normal", "4 Run: 2 things to set up first"]);
    await c.click("[data-testlab=step-next]");
    assert.equal(c.open(), "heat");
    await c.click("[data-testlab=add-held]"); // starts picking its faces, as on a wide screen
    assert.equal(c.steps.at(-1), "Add a hold");
    await c.tap(0);
    assert.equal(c.open(), "heat");
    await c.click("[data-testlab=add-cooler]");
    await c.tap(4);
    await c.click("[data-testlab=step-mesh]"); // picking ends in another step
    assert.equal(c.picking(), false);
    assert.equal(c.stepsShown()[1], "2 Heat in and out ✓: 1 hold, 1 cooled");
    assert.equal(c.q("select[name=heat-mesh]") !== null, true);
    page.unmount();
  } finally {
    setHeatShown(false);
  }
});

test("R2c: on a phone every way picking starts leaves the sheet open; the view's Done shows only once the sheet is shut by hand", async () => {
  // Ben, 12 Dec: the sheet stays open while faces are tapped (the view frames the part above it, R2b). Each way picking
  // starts is counted: Pick faces to hold, Add load, a load's direction by a face or edge, a situation's pick steps, and
  // for heat Add a hold / Add cooling / a group's Pick faces. None may ask the shell to put the sheet away.
  setHeatShown(true);
  try {
    const { c, page } = await mounted(375);
    const conceals: string[] = [];
    let reveals = 0;
    c.ctx.properties.addEventListener("properties-conceal", () => void conceals.push(c.q("[aria-pressed=true]")?.dataset.testlab ?? "?"));
    c.ctx.properties.addEventListener("properties-reveal", () => void reveals++);
    const done = () => c.viewport.element.querySelector("[data-testlab=view-done]") as unknown as HTMLButtonElement;
    /** The shell's sheet opened or shut (main.ts tells the slot so, "properties-sheet"). */
    const sheet = async (open: boolean) => {
      c.ctx.properties.dispatchEvent(new c.win.CustomEvent("properties-sheet", { detail: { open } }) as unknown as Event);
      await c.settle();
    };
    // A situation whose first steps tap faces: picking with no sheet put away, no Done in the view (the sheet's Next is in sight).
    const sit = situationOf("stand");
    await c.click("[data-testlab=situation-stand]");
    for (const [i, step] of sit.steps.entries()) {
      if (step.kind === "pick") {
        assert.equal(c.picking(), true, `situation step ${i} taps faces`);
        assert.equal(done().hidden, true, "the sheet is open: its own Next is in sight");
        await c.tap(step.role === "held" ? 4 : 0);
      }
      if (step.kind === "material") await c.choose("select[name=guide-material]", "pla");
      if (step.kind === "down") await c.click("[data-testlab=guide-down-down]");
      if (i < sit.steps.length - 1) await c.click("[data-testlab=guide-next]");
    }
    await c.click("[data-testlab=guide-finish]");
    assert.deepEqual(conceals, [], "a situation's pick steps");
    // Pick faces to hold: picking, the sheet open, no Done chip, and the step's own Done picking brought into sight
    // (scrolled to as little as needed, once: a tap that picks a face doesn't scroll again).
    const scrolled: string[] = [];
    (c.win.HTMLElement.prototype as unknown as { scrollIntoView: (o?: ScrollIntoViewOptions) => void }).scrollIntoView = function (this: HTMLElement, o?: ScrollIntoViewOptions) {
      scrolled.push(`${this.dataset.testlab ?? this.dataset.step} ${o?.block}`);
    };
    await c.click("[data-testlab=step-held]");
    scrolled.length = 0;
    await c.click("[data-testlab=pick-held]");
    assert.equal(c.picking(), true);
    assert.deepEqual(scrolled, ["pick-held nearest"], "Done picking brought into sight");
    await c.tap(0);
    await c.tap(0);
    assert.deepEqual(scrolled, ["pick-held nearest"], "once, not on each tap");
    assert.equal(done().hidden, true, "the step's own Done picking is in the open sheet");
    // The sheet shut by hand while picking: Done shows; opened again: it goes.
    await sheet(false);
    assert.equal(done().hidden, false, "the sheet's Done picking is out of sight, so the view has one");
    await sheet(true);
    assert.equal(done().hidden, true);
    // Shut again, Done ends picking and asks for the sheet back, the face kept.
    await c.tap(5);
    await sheet(false);
    const before = reveals;
    done().click();
    await c.settle();
    assert.equal(c.picking(), false, "Done ends picking");
    assert.equal(reveals, before + 1, "and asks the shell for the sheet back");
    const held = c.study();
    assert.ok(held.kind === "static");
    assert.deepEqual(held.fixtures[0].faces.map((f) => f.label), ["Bottom face", "Back face"], "the situation's face and the one tapped, kept");
    await sheet(true);
    // Add load, then the load's direction picked by a face.
    await c.click("[data-testlab=step-pushed]");
    scrolled.length = 0;
    await c.click("[data-testlab=add-load]");
    assert.equal(c.picking(), true, "Add load picks its faces");
    assert.ok(scrolled.includes("pick-load nearest"), `the load's Done picking brought into sight: ${scrolled}`);
    await c.tap(2);
    await c.click("[data-testlab=pick-load]");
    await c.choose("select[name=direction]", "face");
    assert.ok(c.q("[data-testlab=aim-cancel]") !== null, "a direction picked by a face waits for a tap");
    assert.equal(scrolled.at(-1), "aim-cancel nearest", "its Cancel brought into sight");
    await c.click("[data-testlab=aim-cancel]");
    // Heat: Add a hold and Add cooling start picking; a group's Pick faces too.
    await c.click("[data-testlab=kind-heat]");
    if (c.q("[data-testlab=situation-skip]")) await c.click("[data-testlab=situation-skip]");
    await c.click("[data-testlab=step-heat]");
    await c.click("[data-testlab=add-held]");
    assert.equal(c.picking(), true);
    await c.tap(0);
    await c.click("[data-testlab=add-cooler]");
    assert.equal(c.picking(), true);
    await c.click("[data-testlab=step-heat]"); // its heading: picking ends, the step closes
    await c.click("[data-testlab=step-heat]");
    assert.equal(c.picking(), false);
    await c.click("[data-testlab=pick-heat]"); // the hold's Pick faces
    assert.equal(c.picking(), true);
    assert.deepEqual(conceals, [], "no way of picking puts the sheet away");
    page.unmount();
  } finally {
    setHeatShown(false);
  }
});

test("a wide screen: no steps, the set-up as one page as before; turned to a phone's width, steps", async () => {
  const { c, page } = await mounted(1024);
  await c.click("[data-testlab=situation-skip]");
  assert.equal(c.q(".testlab-steps"), null);
  for (const sel of ["select[name=material]", "[data-testlab=pick-held]", "[data-testlab=add-load]", "select[name=mesh]", "[data-testlab=run]"]) assert.ok(c.q(sel) !== null, sel);
  const headings = [...c.ctx.properties.querySelectorAll("h3")].map((h) => h.textContent);
  assert.deepEqual(headings, ["Made of", "Held here", "Pushed here", "Mesh"]);
  c.win.happyDOM.setViewport({ width: 375, height: 667 });
  await c.settle();
  assert.ok(c.q(".testlab-steps") !== null, "redrawn as steps when the window narrows");
  c.win.happyDOM.setViewport({ width: 1024, height: 667 });
  await c.settle();
  assert.equal(c.q(".testlab-steps"), null);
  page.unmount();
});

test("a phone: the panel says when a look-up is under way, whose end draws it again (data-looking-up, for browser checks)", async () => {
  const { c, page } = await mounted(375);
  const panel = c.ctx.properties.querySelector("section[aria-label='TestLab study']") as unknown as HTMLElement;
  assert.equal(panel.dataset.lookingUp, undefined, "settled after mounting");
  await c.click("[data-testlab=situation-skip]");
  await c.choose("select[name=material]", "pla");
  assert.equal(panel.dataset.lookingUp, undefined);
  // Hold the stand-in Design's answers: a step's heading draws the step at once, then looks the study up again.
  const held: (() => void)[] = (heldLookUps = []);
  try {
    await c.click("[data-testlab=step-mesh]");
    assert.equal(c.open(), "mesh", "the step is open before the look-up ends");
    assert.equal(held.length, 1);
    assert.equal(panel.dataset.lookingUp, "true", "and the panel says a look-up is under way");
    // More look-ups while the first is under way (another heading, then back): the earlier ones ending leave the mark.
    await c.click("[data-testlab=step-run]");
    await c.click("[data-testlab=step-mesh]");
    assert.equal(held.length, 3);
    const before = c.q("select[name=mesh]")!;
    assert.ok(before !== null);
    held[0]();
    held[1]();
    await c.settle();
    assert.equal(panel.dataset.lookingUp, "true", "the latest is still under way");
    assert.equal(panel.contains(before), true, "a look-up overtaken draws nothing");
    held[2]();
    await c.settle();
    assert.equal(panel.dataset.lookingUp, undefined, "gone once the latest has drawn");
    // Its end drew the panel again: the box drawn while it was under way is off the page, a fresh one in its place.
    assert.equal(panel.contains(before), false);
    const after = c.q("select[name=mesh]")!;
    assert.ok(after !== null && after !== before);
    // Nothing more is due: the box now stays.
    await c.settle();
    assert.equal(panel.contains(after), true);
    assert.equal(held.length, 3, "no look-up since");
  } finally {
    heldLookUps = null;
    for (const r of held) r();
  }
  page.unmount();
});

test("the panel says so while a join check is under way too (its end draws the panel again)", async () => {
  listedBodies = 2;
  const lent: (() => void)[] = [];
  const { c, page } = await mounted(1024);
  const panel = c.ctx.properties.querySelector("section[aria-label='TestLab study']") as unknown as HTMLElement;
  try {
    // Two bodies: Body 1 chosen from the list, then joined with all.
    const radio = c.ctx.browser.querySelector("input[name=testlab-body]") as unknown as HTMLInputElement;
    radio.checked = true;
    radio.dispatchEvent(new c.win.Event("change") as unknown as Event);
    await c.settle();
    if (c.q("[data-testlab=situation-skip]") !== null) await c.click("[data-testlab=situation-skip]");
    assert.equal(panel.dataset.lookingUp, undefined);
    // The stand-in Design lends no body until let go, then refuses: the join check waits on it.
    c.ctx.representations.registerBodyLender("design", () => new Promise((_, no) => lent.push(() => no(new Error("held for the test")))));
    // The join box is with the list of bodies (the browser), not the panel.
    const inList = <T,>(sel: string) => c.ctx.browser.querySelector(sel) as unknown as T;
    inList<HTMLButtonElement>("[data-testlab=join]").click();
    await c.settle();
    const all = inList<HTMLInputElement>("input[name=join-all]");
    all.checked = true;
    all.dispatchEvent(new c.win.Event("change") as unknown as Event);
    await c.settle();
    // The chooser's live preview makes the union Run makes, so it asks for the first body too: let go, it is refused.
    assert.equal(lent.length, 1, "the preview's union has asked for the first body");
    lent[0]();
    await c.settle();
    assert.match(c.ctx.browser.textContent ?? "", /held for the test/, "the preview says what the union said");
    inList<HTMLButtonElement>("[data-testlab=join-ok]").click();
    await c.settle();
    assert.equal(lent.length, 2, "the join check has asked for the first body");
    assert.equal(panel.dataset.lookingUp, "true", "and the panel says so");
    lent[1]();
    await c.settle();
    assert.equal(panel.dataset.lookingUp, undefined, "gone once the check has drawn");
    assert.match(c.ctx.properties.textContent ?? "", /held for the test/, "its end drew what it found");
  } finally {
    listedBodies = 1;
    for (const r of lent) r();
  }
  page.unmount();
});

test("A6-1 (app hunt 22 Dec): on a phone the sheet TestLab opened goes when TestLab sleeps, and only that one", async () => {
  // The tour (or ?all) went TestLab -> DesignLab on a phone: TestLab had opened the Properties sheet and lifted it above
  // the bar; asleep it dropped the lift but left the sheet open, covering all six of DesignLab's bar buttons.
  // A stand-in shell answers as main.ts does: "opened" when the sheet was shut, and puts it away on "properties-conceal".
  const run = async (shutBefore: boolean, shutByHand: boolean, reopenedByHand = false) => {
    const c = context(375);
    let open = !shutBefore;
    let conceals = 0;
    const sheet = (now: boolean) => {
      open = now;
      c.ctx.properties.dispatchEvent(new c.win.CustomEvent("properties-sheet", { detail: { open: now } }) as unknown as Event);
    };
    c.ctx.properties.addEventListener("properties-reveal", (e) => {
      const asked = (e as CustomEvent<{ opened?: boolean } | null>).detail;
      if (!open) {
        if (asked) asked.opened = true;
        sheet(true);
      }
    });
    c.ctx.properties.addEventListener("properties-conceal", () => {
      conceals++;
      sheet(false);
    });
    const page = mountTestLabPage(c.ctx);
    await page.ready;
    await c.settle();
    assert.equal(open, true, "on a phone TestLab opens its set-up sheet");
    if (shutByHand) sheet(false);
    if (reopenedByHand) sheet(true);
    page.sleep();
    await c.settle();
    page.unmount();
    return { conceals, open };
  };
  // Shut before TestLab: TestLab opened it, so it goes (one conceal, the sheet shut).
  assert.deepEqual(await run(true, false), { conceals: 1, open: false });
  // Already open before TestLab (the person opened it): not TestLab's to put away.
  assert.deepEqual(await run(false, false), { conceals: 0, open: true });
  // Shut by hand inside TestLab: nothing left to put away, no conceal.
  assert.deepEqual(await run(true, true), { conceals: 0, open: false });
  // Shut by hand, then opened again by hand (to read the probes' list): the person's sheet now, so it stays open into
  // DesignLab, as the person left it (caught by the merge queue's 375 px probe check, which then types a height there).
  assert.deepEqual(await run(true, true, true), { conceals: 0, open: true });
});
