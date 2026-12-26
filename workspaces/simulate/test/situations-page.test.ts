// Start from a situation (H5f) on the TestLab page (page.ts) in a DOM (happy-dom) over a stand-in Design. Each of the
// nine situations is answered through the guide and, in a second page, set up by hand with the usual boxes and taps:
// the two projects' TestLab data must be deep-equal (no hidden setting), the guide one undo step against the hand's
// many. Cancel half-way stores nothing; Back keeps the answers; the faces tapped are painted as a hand set-up's.
// The recipes alone: test/situations.test.ts; the browser: apps/fission/e2e/testlab-situations.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ChangeNotes, DependencyGraph, emptyProject, RepresentationRegistry, type AnalysisOverlay, type BodyReference, type DisplayMesh, type FaceFound, type FaceReference, type StableId, type ViewportPick, type WorkspaceContext } from "@fission/core";
import { HELD_OVERLAY, heatGroupOverlay, loadOverlay, mountTestLabPage, readTestLab, setHeatShown, SITUATIONS, situationOf, type Situation, type Study } from "../src/index.ts";
import { quietHistory } from "./quiet-history.ts";
import { DOWN_OVERLAY } from "../src/page.ts";
import { WHOLE_FACE } from "../src/situation-panel.ts";
import { SUGGESTS } from "./shape-words.ts";

const { Window } = await import("happy-dom");

const NAMES = ["top", "bottom", "front", "back", "left", "right"];
const ref = (id: string): FaceReference => ({ kind: "face", id: id as StableId });

/** A stand-in body: face i is one flat triangle at x = i..i+1 (so every face is flat, for "square to a face"). */
function bodyMesh(n: number, bent = -1): DisplayMesh {
  const positions: number[] = [];
  const indices: number[] = [];
  const faces: number[] = [];
  for (let i = 0; i < n; i++) {
    positions.push(i, 0, 0, i + 1, 0, 0, i, 1, 0);
    indices.push(positions.length / 3 - 3, positions.length / 3 - 2, positions.length / 3 - 1);
    faces.push(i);
    if (i === bent) {
      // A second triangle on the same face folded 90° up out of the first's plane: the face isn't flat.
      positions.push(i + 1, 0, 0, i + 1, 1, 1, i, 1, 0);
      indices.push(positions.length / 3 - 3, positions.length / 3 - 2, positions.length / 3 - 1);
      faces.push(i);
    }
  }
  return { positions, normals: positions.map((_, k) => (k % 3 === 2 ? 1 : 0)), indices, triangle_faces: faces, edge_lines: [], edge_line_edges: [] };
}

function context(bent = -1) {
  const win = new Window();
  const doc = win.document as unknown as Document;
  const el = () => doc.createElement("div") as unknown as HTMLElement;
  const overlays = new Map<string, AnalysisOverlay>();
  const viewport = {
    element: el(),
    showSelection: () => {},
    onPick: null as ((p: ViewportPick) => void) | null,
    showBody: () => {},
    showColourMap: () => {},
    showPins: () => {},
    showAimArrows: () => {},
    fit: () => null,
    setOverlay: (o: AnalysisOverlay) => void overlays.set(o.id, o),
    clearOverlay: (id: string) => void overlays.delete(id),
  };
  const registry = new RepresentationRegistry();
  registry.registerLister("design", () => [{ type: "design.feature", id: "feature-1", label: "Body 1", ref: { kind: "body", id: "body:feature-1" as StableId } as BodyReference }]);
  registry.registerFaceFinder("design", async (_project, body, refs) => {
    const faces = NAMES.map((n) => ref(`${body.id}/${n}`));
    const found = refs.map((r): FaceFound => {
      const i = faces.findIndex((f) => f.id === r.id);
      return i >= 0 ? { status: "found", face: i } : { status: "gone", why: "the last edit took it off the body" };
    });
    return { mesh: bodyMesh(NAMES.length, bent), faces, labels: NAMES.map((n) => `${n[0].toUpperCase()}${n.slice(1)} face`), found, inputs: ["feature-1"] };
  });
  const graph = new DependencyGraph();
  graph.set({ id: "feature-1", label: "Box 1", workspace: "design", cost: "cheap" });
  const steps: string[] = [];
  const project = emptyProject();
  const concealed: number[] = [];
  const ctx = { project, projectChanged: (label?: string) => void steps.push(label ?? "Edit"), graph, history: quietHistory(), changeNotes: new ChangeNotes(), toolbar: el(), browser: el(), properties: el(), viewport, representations: registry, kernel: {} } as unknown as WorkspaceContext;
  ctx.properties.addEventListener("properties-conceal", () => concealed.push(1));
  const q = <T extends Element = HTMLElement>(sel: string) => ctx.properties.querySelector(sel) as unknown as T | null;
  const settle = async () => {
    for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
  };
  const click = async (sel: string) => {
    const b = q<HTMLButtonElement>(sel);
    if (b === null) throw new Error(`no ${sel} on the page: ${ctx.properties.textContent}`);
    assert.equal(b.disabled, false, `${sel} is off: ${ctx.properties.textContent}`);
    b.click();
    await settle();
  };
  const tap = async (name: string) => {
    viewport.onPick!({ face: NAMES.indexOf(name), shift: false });
    await settle();
  };
  /** Types into a box or chooses in a select (the last one matching), as a person would, and lets the page redraw. */
  const set = async (sel: string, value: string) => {
    const all = [...ctx.properties.querySelectorAll(sel)];
    const box = all.at(-1) as unknown as HTMLInputElement | undefined;
    if (!box) throw new Error(`no ${sel} on the page`);
    box.value = value;
    box.dispatchEvent(new (win as unknown as typeof globalThis).Event("change"));
    await settle();
  };
  const hint = () => {
    const h = viewport.element.querySelector("#testlab-view-hint") as unknown as HTMLElement;
    return h.hidden ? null : h.textContent;
  };
  return { ctx, q, click, tap, set, settle, steps, overlays, concealed, hint, data: () => readTestLab(project.workspaces.simulate) };
}

type Page = ReturnType<typeof context>;

/** What each situation is answered with in these tests: the faces by role and the numbers typed. */
const PLAN: Record<string, { held?: string[]; pushed?: string[]; heated?: string[]; hot?: string[]; amount?: string; unit?: string; way?: string; power?: string; hotT?: string; around?: string; room?: string; material: string }> = {
  "shelf-bracket": { held: ["back", "left"], pushed: ["top"], amount: "7.5", unit: "kg", way: "onto", material: "pla" },
  hook: { held: ["back"], pushed: ["bottom"], amount: "3", unit: "lb", way: "down", material: "petg" },
  handle: { held: ["back"], pushed: ["front"], amount: "80", unit: "N", way: "away", material: "aluminium-6061" },
  stand: { held: ["bottom"], pushed: ["top"], amount: "0.2", unit: "kN", way: "up", material: "steel-a36" },
  sideways: { held: ["back"], pushed: ["left"], amount: "15", unit: "lbf", way: "+x", material: "pla" },
  "warm-room": { heated: ["top"], power: "3.5", room: "summer", material: "pla" },
  "on-hot": { hot: ["bottom", "left"], hotT: "85", around: "25", material: "aluminium-6061" },
  fan: { heated: ["front"], power: "12", around: "30", material: "petg" },
  water: { heated: ["top", "right"], power: "40", around: "18", material: "steel-a36" },
};

/** Mounts a page on a project with one body; for heat, switched to Heat (a heat study made, as a person's first press does). */
async function mounted(kind: Situation["kind"], bent = -1) {
  const c = context(bent);
  const page = mountTestLabPage(c.ctx);
  await page.ready;
  await c.settle();
  if (kind === "heat") await c.click("[data-testlab=kind-heat]");
  return { c, page };
}

/** The guide's first step (UI review R3g: material first, as by hand): `material` chosen, then Next. */
async function madeOf(c: Page, material = "pla") {
  assert.equal(c.q(".testlab-situations-guide")?.dataset.step, "1");
  await c.set("select[name=guide-material]", material);
  await c.click("[data-testlab=guide-next]");
}

/** Answers the situation through the guide, step by step, as a person would. */
async function byGuide(c: Page, sit: Situation) {
  const p = PLAN[sit.id];
  await c.click(`[data-testlab=situation-${sit.id}]`);
  for (const [i, step] of sit.steps.entries()) {
    assert.equal(c.q(".testlab-situations-guide")?.dataset.step, String(i + 1), `${sit.id} at step ${i + 1}`);
    if (step.kind === "pick") for (const f of p[step.role] ?? []) await c.tap(f);
    if (step.kind === "load") {
      await c.set("input[name=guide-amount]", p.amount!);
      if (p.unit) await c.set("select[name=guide-unit]", p.unit);
    }
    if (step.kind === "way") await c.set("select[name=guide-way]", p.way!);
    if (step.kind === "down") {
      assert.equal(c.q<HTMLButtonElement>("[data-testlab=guide-finish]")!.disabled, true, "Set it up waits for which way is down");
      await c.click(`[data-testlab="guide-down-${p.way}"]`);
    }
    if (step.kind === "power") await c.set("input[name=guide-power]", p.power!);
    if (step.kind === "hot") await c.set("input[name=guide-hot]", p.hotT!);
    if (step.kind === "around") {
      if (p.room) await c.click(`[data-testlab=guide-room-${p.room}]`);
      else await c.set("input[name=guide-around]", p.around!);
    }
    if (step.kind === "material") await c.set("select[name=guide-material]", p.material);
    await c.click(i === sit.steps.length - 1 ? "[data-testlab=guide-finish]" : "[data-testlab=guide-next]");
  }
}

/** Sets the same study up by hand with the usual boxes, in the order a person would. */
async function byHand(c: Page, sit: Situation) {
  const p = PLAN[sit.id];
  await c.click("[data-testlab=situation-skip]");
  if (sit.kind === "static") {
    await c.click("[data-testlab=pick-held]");
    for (const f of p.held!) await c.tap(f);
    await c.click("[data-testlab=pick-held]"); // Done picking
    await c.click("[data-testlab=add-load]");
    for (const f of p.pushed!) await c.tap(f);
    await c.set("input[name=amount]", p.amount!);
    await c.set("select[name=unit]", p.unit ?? "kg");
    const way = p.way ?? situationOf(sit.id).starts.way;
    if (way === "away") {
      await c.set("select[name=direction]", "face");
      await c.tap(p.held![0]);
    } else if (way === "onto") {
      await c.set("select[name=direction]", "face");
      await c.tap(p.pushed![0]);
    } else await c.set("select[name=direction]", way!);
    await c.set("select[name=material]", p.material);
    return;
  }
  if (p.hot) {
    await c.click("[data-testlab=add-held]");
    for (const f of p.hot) await c.tap(f);
    await c.set("input[aria-label^='Hold 1 temperature']", p.hotT!);
  } else {
    await c.click("[data-testlab=add-heater]");
    for (const f of p.heated!) await c.tap(f);
    await c.set("input[aria-label='Heat 1 amount']", p.power!);
  }
  await c.click("[data-testlab=add-others]");
  await c.set("select[name=fluid]", situationOf(sit.id).starts.fluid!);
  if (p.room) await c.set("select[name=room]", p.room);
  else await c.set("input[aria-label^='Cooling 1 fluid temperature']", p.around!);
  await c.set("select[name=heat-material]", p.material);
}

for (const sit of SITUATIONS) {
  test(`${sit.name}: the guide writes exactly the study a hand set-up makes, as one undo step`, async () => {
    setHeatShown(true);
    try {
      const g = await mounted(sit.kind);
      const before = g.c.steps.length;
      await byGuide(g.c, sit);
      assert.deepEqual(g.c.steps.slice(before), [`Set up as: ${sit.name}`], "one undo step");
      assert.equal(g.c.q(".testlab-situations-guide"), null, "the guide is closed");
      assert.match(g.c.q(".testlab-page-status")!.textContent!, new RegExp(`Set up as "${sit.name}"`));
      const h = await mounted(sit.kind);
      const hand = h.c.steps.length;
      await byHand(h.c, sit);
      assert.ok(h.c.steps.length - hand > 3, "by hand takes many steps");
      assert.deepEqual(g.c.data(), h.c.data());
      g.page.unmount();
      h.page.unmount();
    } finally {
      setHeatShown(null);
    }
  });
}

test("What is it for? shows over an empty study only; Set it up myself puts the form in its place, with one button back", async () => {
  const { c, page } = await mounted("static");
  assert.match(c.q(".testlab-situations")!.textContent!, /What is it for\?/);
  assert.equal(c.ctx.properties.querySelectorAll("[data-testlab^=situation-]").length, 5 + 1, "five situations and Set it up myself");
  // One at a time: the form isn't there under the situations, nor the situations over the form.
  const formShows = () => ["select[name=material]", "[data-testlab=pick-held]", "[data-testlab=add-load]", "[data-testlab=run]"].map((sel) => c.q(sel) !== null);
  assert.deepEqual(formShows(), [false, false, false, false]);
  await c.click("[data-testlab=situation-skip]");
  assert.equal(c.q("[data-testlab=situation-stand]"), null);
  assert.deepEqual(formShows(), [true, true, true, true]);
  await c.click("[data-testlab=situation-open]");
  assert.ok(c.q("[data-testlab=situation-stand]"));
  assert.deepEqual(formShows(), [false, false, false, false]);
  await c.click("[data-testlab=situation-skip]");
  // A face held by hand: the study isn't empty, so no situation is offered.
  await c.click("[data-testlab=pick-held]");
  await c.tap("back");
  assert.equal(c.q(".testlab-situations"), null);
  assert.equal(c.q("[data-testlab=situation-open]"), null, "nor the way back to them");
  page.unmount();
});

test("Cancel half-way stores nothing and paints nothing; the study is offered its situations again", async () => {
  const { c, page } = await mounted("static");
  const before = JSON.stringify(c.ctx.project.workspaces.simulate);
  const steps = c.steps.length;
  await c.click("[data-testlab=situation-shelf-bracket]");
  await madeOf(c);
  await c.tap("back");
  assert.deepEqual(c.overlays.get(HELD_OVERLAY)?.marks, [{ target: { face: 3 }, severity: "info" }], "the face tapped is painted as held");
  await c.click("[data-testlab=guide-next]");
  await c.tap("top");
  const load = (c.data() as { studies: Study[] }).studies[0];
  assert.equal(load.loads.length, 0, "nothing stored while answering");
  await c.click("[data-testlab=guide-cancel]");
  assert.equal(JSON.stringify(c.ctx.project.workspaces.simulate), before);
  assert.equal(c.steps.length, steps, "no undo step");
  assert.equal(c.overlays.has(HELD_OVERLAY), false);
  assert.equal(c.overlays.has(loadOverlay("load-3")), false);
  assert.ok(c.q("[data-testlab=situation-shelf-bracket]"));
  page.unmount();
});

test("Back keeps every answer; Next waits for a face, and a face tapped for the other role moves with words", async () => {
  const { c, page } = await mounted("static");
  await c.click("[data-testlab=situation-hook]");
  // Step 1, the material (R3g): Next waits for one.
  assert.equal(c.q<HTMLButtonElement>("[data-testlab=guide-next]")!.disabled, true, "no material yet");
  assert.match(c.q(".testlab-situations-guide-status")!.textContent!, /Choose a material/);
  await madeOf(c, "petg");
  assert.equal(c.q<HTMLButtonElement>("[data-testlab=guide-next]")!.disabled, true);
  assert.match(c.q(".testlab-situations-guide-status")!.textContent!, /Tap at least one face/);
  assert.equal(c.hint(), "Tap the face or faces fixed to the wall or ceiling. Tap a face again to let it go.");
  assert.equal(c.concealed.length, 0, "a phone's sheet stays open for the taps: the part is framed above it (UI review R2c)");
  await c.tap("back");
  await c.click("[data-testlab=guide-next]");
  await c.tap("back"); // the held face, now as the face the weight hangs from
  assert.match(c.q(".testlab-situations-guide-status")!.textContent!, /Back face was taken off the held faces: a face can't be both\./);
  await c.click("[data-testlab=guide-back]");
  assert.match(c.q(".testlab-situations-guide")!.textContent!, /No face yet\./);
  await c.tap("top");
  await c.click("[data-testlab=guide-next]");
  assert.match(c.q(".testlab-situations-guide")!.textContent!, /Back face/, "the face kept from before");
  await c.click("[data-testlab=guide-next]");
  await c.set("input[name=guide-amount]", "0");
  assert.equal(c.q<HTMLButtonElement>("[data-testlab=guide-next]")!.disabled, true, "0 kg is refused");
  await c.set("input[name=guide-amount]", "2");
  assert.match(c.q(".testlab-situations-guide")!.textContent!, /How big is that\?|about|bag/i);
  await c.click("[data-testlab=guide-next]");
  assert.equal(c.q<HTMLButtonElement>("[data-testlab=guide-finish]")!.disabled, true, "which way is down is asked last, and waited for");
  assert.match(c.q(".testlab-situations-guide-status")!.textContent!, /Choose which way is down\./);
  await c.click("[data-testlab=guide-down-down]");
  assert.equal(c.q<HTMLButtonElement>("[data-testlab=guide-finish]")!.disabled, false, "every answer given");
  await c.click("[data-testlab=guide-back]");
  await c.click("[data-testlab=guide-next]");
  assert.equal(c.q("[data-testlab=guide-down-down]")!.getAttribute("aria-pressed"), "true", "Back keeps the way down");
  await c.click("[data-testlab=guide-back]");
  await c.click("[data-testlab=guide-back]");
  await c.click("[data-testlab=guide-back]");
  await c.click("[data-testlab=guide-back]");
  assert.equal(c.q<HTMLSelectElement>("select[name=guide-material]")!.value, "petg", "Back to step 1 keeps the material");
  page.unmount();
});

test("while answering, other bodies and Strength/Heat wait: no body to switch to and the Strength/Heat choice is hidden", async () => {
  setHeatShown(true);
  try {
    const { c, page } = await mounted("static");
    await c.click("[data-testlab=situation-stand]");
    // One body, already the one tested: no Body to test list at all (R3d), so nothing to switch to mid-guide.
    assert.equal(c.ctx.browser.querySelectorAll("input[type=radio]").length, 0);
    assert.equal(c.q("[data-testlab=kind-heat]"), null, "no kind switch inside the guide");
    page.unmount();
  } finally {
    setHeatShown(null);
  }
});

test("heat: the hot faces are painted as a hold while answering; the room buttons type the air's temperature; °F boxes keep °C", async () => {
  setHeatShown(true);
  try {
    const { c, page } = await mounted("heat");
    await c.click("[data-testlab=situation-on-hot]");
    await madeOf(c, "aluminium-6061");
    await c.tap("bottom");
    const held = [...c.overlays.keys()].filter((k) => k.startsWith(heatGroupOverlay("")));
    assert.equal(held.length > 0, true, JSON.stringify([...c.overlays.keys()]));
    await c.click("[data-testlab=guide-next]");
    assert.equal(c.q<HTMLInputElement>("input[name=guide-hot]")!.value, "60");
    await c.click("[data-testlab=guide-next]");
    await c.click("[data-testlab=guide-room-car]");
    assert.equal(c.q<HTMLInputElement>("input[name=guide-around]")!.value, "60");
    assert.equal(c.q("[data-testlab=guide-room-car]")!.getAttribute("aria-pressed"), "true");
    page.unmount();
  } finally {
    setHeatShown(null);
  }
});

test("a pull straight away from a face that isn't flat is refused at its step, in words, and nothing is stored", async () => {
  const { c, page } = await mounted("static", NAMES.indexOf("back"));
  const steps = c.steps.length;
  await c.click("[data-testlab=situation-handle]");
  await madeOf(c);
  await c.tap("back");
  await c.click("[data-testlab=guide-next]");
  await c.tap("front");
  await c.click("[data-testlab=guide-next]");
  await c.click("[data-testlab=guide-next]");
  assert.equal(c.q(".testlab-situations-guide")!.dataset.step, "5");
  await c.click("[data-testlab=guide-finish]"); // the way is the last step since R3g
  assert.equal(c.q(".testlab-situations-guide")!.dataset.step, "5", "held at the way step");
  assert.match(c.q(".testlab-situations-guide-status")!.textContent!, /The pull's direction follows Back face, which isn't flat, so it has no one direction: choose another way\./);
  // A named way goes on.
  await c.set("select[name=guide-way]", "up");
  assert.doesNotMatch(c.q(".testlab-situations-guide-status")!.textContent!, /isn't flat/, "a named way is taken");
  assert.equal(c.q(".testlab-situations-guide")!.dataset.step, "5");
  assert.equal(c.steps.length, steps, "nothing stored");
  page.unmount();
});

/** The guide of the bracket up to "Which way is down?": the back held, `on` pushed. */
async function toDown(bent = -1, on = "top") {
  const m = await mounted("static", bent);
  await m.c.click("[data-testlab=situation-shelf-bracket]");
  await madeOf(m.c);
  for (const f of ["back", on]) {
    await m.c.tap(f);
    await m.c.click("[data-testlab=guide-next]");
  }
  await m.c.click("[data-testlab=guide-next]");
  assert.equal(m.c.q(".testlab-situations-guide")!.dataset.step, "5");
  return m;
}
/** How far an overlay's arrow goes, root to tip: its longest line, as a vector. */
const shaft = (o: AnalysisOverlay | undefined) =>
  (o?.places ?? []).flatMap((p) => ("from" in p ? [p.to.map((x, k) => x - p.from[k])] : [])).sort((a, b) => Math.hypot(...b) - Math.hypot(...a))[0];

test("which way is down: no arrow suggests one before it is said, then a big one follows each answer, and it goes with the guide", async () => {
  const { c, page } = await toDown();
  assert.match(c.q(".testlab-situations-guide")!.textContent!, /Which way is down when it's in use\?/);
  assert.deepEqual([...c.ctx.properties.querySelectorAll("[data-testlab^=guide-down-]")].map((b) => b.getAttribute("aria-pressed")), Array(7).fill("false"), "none chosen for the person");
  const load = loadOverlay("load-3");
  assert.equal(c.overlays.get(load)!.marks.length, 1, "the face pushed is painted");
  assert.deepEqual(c.overlays.get(load)!.places ?? [], [], "with no arrow");
  assert.equal(c.overlays.has(DOWN_OVERLAY), false);
  // The stand-in's faces lie in z = 0 facing +z: straight onto one is -z.
  for (const [way, d] of [["down", [0, 0, -1]], ["+x", [1, 0, 0]], ["-y", [0, -1, 0]], ["onto", [0, 0, -1]]] as const) {
    await c.click(`[data-testlab="guide-down-${way}"]`);
    const v = shaft(c.overlays.get(DOWN_OVERLAY));
    const l = Math.hypot(...v);
    assert.ok(v.every((x, k) => Math.abs(x / l - d[k]) < 1e-9), `${way}: ${v}`);
    // The body is 6 × 1 mm, so 0.6 of its size is over 3.6 mm: three times a load's own arrow, which steps aside.
    assert.ok(l > 3.6, `${way}: big (${l})`);
    assert.deepEqual(c.overlays.get(load)!.places, []);
  }
  await c.click("[data-testlab=guide-finish]");
  assert.equal(c.overlays.has(DOWN_OVERLAY), false, "gone once set up");
  page.unmount();
});

test("straight onto a face that isn't flat is refused at its step, in words; a named way down goes on", async () => {
  const { c, page } = await toDown(NAMES.indexOf("top"));
  const steps = c.steps.length;
  await c.click("[data-testlab=guide-down-onto]");
  assert.equal(c.overlays.has(DOWN_OVERLAY), false, "no arrow for a way that can't be worked out");
  await c.click("[data-testlab=guide-finish]");
  assert.match(c.q(".testlab-situations-guide-status")!.textContent!, /The weight's direction follows Top face, which isn't flat/);
  assert.equal(c.steps.length, steps, "nothing stored");
  await c.click("[data-testlab=guide-down-down]");
  await c.click("[data-testlab=guide-finish]");
  assert.equal(c.steps.length, steps + 1);
  page.unmount();
});

test("a part with a round face is told at the start, before any question, that it can't be tested yet; a flat one isn't", async () => {
  const round = await mounted("static", NAMES.indexOf("top"));
  assert.ok(round.c.q(".testlab-situations"), "still offered: the set-up is kept for when it can");
  assert.equal(round.c.q(".testlab-page-round")?.textContent, "Body 1 has a hole or another curved face. TestLab can only test parts whose faces are all flat so far, so Run will refuse it.");
  round.page.unmount();
  const flat = await mounted("static");
  assert.equal(flat.c.q(".testlab-page-round"), null);
  flat.page.unmount();
});

test("bug-reports #52: a face tapped for a question is said, picked and let go, and so is why Next waits, once", async () => {
  const { c, page } = await mounted("static");
  await c.click("[data-testlab=situation-hook]");
  await madeOf(c, "petg");
  const doc = c.ctx.properties.ownerDocument;
  const said = () => [...doc.querySelectorAll("#said p")].map((p) => p.textContent);
  assert.equal(said().filter((w) => /Tap at least one face/.test(w!)).length, 1, JSON.stringify(said()));
  assert.equal(c.q(".testlab-situations-guide-status")!.hasAttribute("role"), false);
  await c.tap("back");
  assert.equal(said().at(-1), "Back face picked.");
  await c.tap("top");
  assert.equal(said().at(-1), "Top face picked.");
  await c.tap("top");
  assert.equal(said().at(-1), "Top face let go.");
  page.unmount();
});

test("a part with a curved face says Run will refuse it on every step of the guide; a flat one says nothing", async () => {
  for (const [bent, said] of [[NAMES.indexOf("back"), 1], [-1, 0]] as const) {
    const { c, page } = await mounted("static", bent);
    await c.click("[data-testlab=situation-shelf-bracket]");
    assert.equal(c.ctx.properties.querySelectorAll(".testlab-page-round").length, said, `step 1, bent ${bent}`);
    await madeOf(c);
    assert.equal(c.ctx.properties.querySelectorAll(".testlab-page-round").length, said, `step 2, bent ${bent}`);
    page.unmount();
  }
});

test("the faces held say the whole face is held, not just the screws; the faces pushed don't", async () => {
  const { c, page } = await mounted("static");
  await c.click("[data-testlab=situation-shelf-bracket]");
  await madeOf(c);
  assert.equal(c.q(".testlab-situations-guide-whole")!.textContent, WHOLE_FACE);
  assert.doesNotMatch(WHOLE_FACE, SUGGESTS);
  await c.tap("back");
  await c.click("[data-testlab=guide-next]");
  assert.equal(c.q(".testlab-situations-guide")!.dataset.step, "3");
  assert.equal(c.q(".testlab-situations-guide-whole"), null);
  page.unmount();
});

test("Undo while a situation is answered closes just the situation (bug-reports #65, L7-6), and the shell is told as it opens and closes", async () => {
  const { c, page } = await mounted("static");
  let told = 0;
  c.ctx.toolChanged = () => void told++;
  const steps = c.steps.length;
  const before = JSON.stringify(c.data());
  assert.equal(page.openTool!(), null);
  await c.click("[data-testlab=situation-hook]");
  assert.equal(told, 1);
  const tool = page.openTool!()!;
  assert.equal(tool.name, "Hook holding a weight");
  await madeOf(c);
  assert.equal(told, 1, "a step on is no news");
  tool.cancel();
  await c.settle();
  assert.equal(c.q(".testlab-situations-guide"), null);
  assert.equal(page.openTool!(), null);
  assert.equal(told, 2);
  assert.equal(c.steps.length, steps);
  assert.equal(JSON.stringify(c.data()), before, "nothing stored");
  page.unmount();
});
