// SliceLab and the design under it (bug-reports #39 and #46): a press waits for an OK Design still has with the kernel,
// an edit made while the page is on screen is read, and Undo (which mounts every page afresh) keeps the print choices.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Window } from "happy-dom";
import { createHistory, RepresentationRegistry, type WorkspaceContext, type WorkspaceId } from "@fission/core";
import { PRINT_DEFAULTS } from "@fission/print";
import { mountSlicePage } from "../src/index.ts";
import { WAITING_WORDS } from "../src/page.ts";
import { DESIGN_CHANGED_WORDS } from "../src/print-panel.ts";
import { cardOf } from "./card.ts";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Waits for something to come true, however loaded the machine is; 5 s at most. */
async function until(is: () => boolean, what: string) {
  for (let ms = 0; !is(); ms += 5) {
    assert.ok(ms < 5000, `never came: ${what}`);
    await wait(5);
  }
}

/** A binary STL of one triangle reaching z = `top`. */
function triangle(top: number): Uint8Array {
  const bytes = new Uint8Array(134);
  const view = new DataView(bytes.buffer);
  view.setUint32(80, 1, true);
  [[0, 0, 0], [10, 0, 0], [0, 10, top]].forEach((c, i) => c.forEach((v, k) => view.setFloat32(96 + i * 12 + k * 4, v, true)));
  return bytes;
}

/** The page on a stand-in design `{ top }`, one body that tall; the engine says a layer per 0.2 mm of the file it is given. */
function setUp() {
  const doc = new Window().document as unknown as Document;
  const slot = () => doc.body.appendChild(doc.createElement("div"));
  const project = { name: "Part", workspaces: { design: { top: 20 } } };
  const history = createHistory({ capture: () => JSON.stringify(project), restore: (t) => Object.assign(project, JSON.parse(t)) });
  const registry = new RepresentationRegistry();
  registry.registerLister("design", (p) => [{ type: "fake.body", id: "a", label: "Body 1", top: (p.workspaces.design as { top: number }).top } as never]);
  registry.registerProducer("fake.body", "mesh", (o) => ({ kind: "mesh", positions: [0, 0, 0, 1, 0, 0, 0, 1, (o as unknown as { top: number }).top], indices: [0, 1, 2] }));
  registry.registerProducer("fake.body", "data", (o) => ({ kind: "data", values: { format: "stl", bytes: triangle((o as unknown as { top: number }).top) } }));
  const sliced: number[] = [];
  let engine = Promise.resolve();
  const call = async (_op: string, stl: Uint8Array) => {
    const layers = Math.round(new DataView(stl.buffer, stl.byteOffset).getFloat32(96 + 8 * 4, true) / 0.2);
    sliced.push(layers);
    await engine;
    return { layers, filamentMm: 2730, filamentG: 8.1, printTimeS: 720, unprintedVolume: 0, package: new Uint8Array(0) };
  };
  let fits = 0;
  let shown = 0;
  const ctx = {
    project, history, toolbar: slot(), browser: slot(), properties: slot(), representations: registry, kernel: { call, stopSlicing: () => undefined },
    viewport: { showBody: () => (shown++, null), fit: () => void fits++ }, kept: new Map<WorkspaceId, unknown>(),
  } as unknown as WorkspaceContext;
  const $ = (id: string) => ctx.properties.querySelector(`#slice-page-${id}`) as unknown as HTMLSelectElement;
  return {
    ctx, history, sliced, $,
    fits: () => fits,
    /** How many times a body was put in the view: the plate read. */
    shown: () => shown,
    /** The engine answers nothing it is asked from now on, until the function given back is called. */
    holdEngine: () => {
      let go!: () => void;
      engine = new Promise((r) => (go = r));
      return () => go();
    },
    edit: (top: number) => {
      project.workspaces.design = { top };
      history.record("Height");
    },
    card: () => cardOf(ctx.properties),
    /** The words about the plate: under its list, or in the panel while the plate has none. */
    plateWords: () => (ctx.browser.querySelector(".slice-page-words") ?? ctx.properties.querySelector(".slice-page-words"))!.textContent!,
    pick: (id: string, label: string) => {
      const s = $(id);
      s.value = [...s.options].find((o) => o.textContent!.startsWith(label))!.value;
      s.dispatchEvent(new (ctx.toolbar.ownerDocument.defaultView as unknown as { Event: typeof Event }).Event("change"));
    },
  };
}

/** The page's own slice on opening has landed: 20 mm / 0.2 mm = 100 layers. */
const opened = (t: ReturnType<typeof setUp>) => until(() => t.card().layers === 100, "the slice from opening it");

/** An OK the kernel holds: `land(top)` records the step it was for. */
function heldOk(t: ReturnType<typeof setUp>) {
  let land!: (top: number) => void;
  void t.history.hold(new Promise<number>((r) => (land = r)).then((top) => t.edit(top)), true);
  return (top: number) => land(top);
}

test("opened while an OK is still being checked: the plate says it waits, and a press slices the design with that step, never without", async () => {
  const t = setUp();
  const land = heldOk(t);
  const page = mountSlicePage(t.ctx);
  await wait(5);
  assert.equal(t.plateWords(), WAITING_WORDS);
  assert.equal(t.card().state, "working", "no result and no button for a design that is about to change");
  t.$("preview").click();
  await wait(20);
  assert.deepEqual(t.sliced, [], "nothing is sliced while the step is out");
  land(30);
  await until(() => t.card().state !== "working" && t.sliced.length >= 2, "the slice of the design with the step");
  // By hand: 30 mm / 0.2 mm = 150 layers; the design before the step gave 100.
  // (This engine's file holds no G-code, so the preview asks for the plain slice too.)
  assert.deepEqual(t.sliced, [150, 150]);
  assert.equal(t.card().layers, 150);
  assert.equal(t.plateWords(), "1 body on the plate.");
  page.unmount();
});

test("an OK pressed after the plate was read holds a press too", async () => {
  const t = setUp();
  const page = mountSlicePage(t.ctx);
  await page.ready;
  await opened(t);
  assert.deepEqual(t.sliced, [100], "opening it sliced the design as it was");
  const land = heldOk(t);
  t.$("preview").click();
  await wait(20);
  assert.deepEqual(t.sliced, [100]);
  assert.equal(t.card().layers, null, "100 layers is not said for the design the press waits for");
  land(30);
  await until(() => t.card().layers === 150 && t.sliced.length >= 3, "the slice of the design with the step");
  await wait(30); // and no other slice comes
  assert.deepEqual(t.sliced, [100, 150, 150]);
  assert.equal(t.card().layers, 150);
  page.unmount();
});

test("a refused OK lets the press go on with the design as it is", async () => {
  const t = setUp();
  const page = mountSlicePage(t.ctx);
  await page.ready;
  await opened(t);
  let refuse!: () => void;
  t.history.hold(new Promise<void>((_, no) => (refuse = () => no(new Error("no")))), true).catch(() => {});
  t.$("preview").click();
  await wait(5);
  refuse();
  await until(() => t.card().layers === 100 && t.sliced.length >= 2, "the slice of the design as it is");
  await wait(30); // and no other slice comes
  // The one slice from opening it, and the plain slice the preview asks for, both of the design as it is.
  assert.deepEqual(t.sliced, [100, 100]);
  assert.equal(t.card().layers, 100);
  page.unmount();
});

test("an edit beside the page (split view): the result is worked out again by itself, the view is not framed again; asleep or unmounted it reads nothing", async () => {
  const t = setUp();
  const page = mountSlicePage(t.ctx);
  await page.ready;
  await opened(t);
  assert.equal(t.card().layers, 100, "sliced by itself on opening");
  const framed = t.fits();
  t.edit(30);
  t.edit(40); // at once: read together
  assert.deepEqual([t.card().state, t.card().layers], ["working", null], "the old numbers go at the edit, not once the plate is read");
  await until(() => t.card().layers !== null, "the slice of the edited design");
  await wait(300); // and the pause after a change (250 ms) brings no other
  assert.deepEqual(t.sliced, [100, 200]);
  assert.deepEqual([t.card().layers, t.card().said], [200, ""]);
  assert.equal(t.fits(), framed);
  page.sleep!();
  t.edit(50);
  await wait(300);
  page.unmount();
  t.edit(60);
  await wait(300);
  assert.deepEqual(t.sliced, [100, 200]);
});

test("a press straight after an edit beside the page slices the edited design, without waiting for the pause to be noticed", async () => {
  const t = setUp();
  const page = mountSlicePage(t.ctx);
  await page.ready;
  await opened(t);
  t.edit(30);
  t.$("preview").click();
  await until(() => t.card().layers === 150 && t.sliced.length >= 3, "the slice of the edited design");
  await wait(300); // and the pause after a change (250 ms) brings no other
  assert.deepEqual(t.sliced, [100, 150, 150]);
  page.unmount();
});

test("an edit beside the page while a slice runs: its result is not left as the new design's", async () => {
  const t = setUp();
  const page = mountSlicePage(t.ctx);
  await page.ready;
  await opened(t);
  const answer = t.holdEngine();
  t.$("preview").click(); // asks for the plain slice
  await until(() => t.sliced.length === 2, "the plain slice asked for");
  const before = t.shown();
  t.edit(30);
  await until(() => t.shown() > before, "the edited plate read while the press runs");
  assert.equal(t.card().layers, null, "the slice under way is of the design before");
  const next = t.holdEngine(); // the slice of the edited design, which comes by itself, waits
  answer();
  await until(() => t.card().said === DESIGN_CHANGED_WORDS, "the words that the design changed");
  assert.equal(t.card().layers, null, "the old design's layers are not said beside them");
  next();
  await until(() => t.card().layers === 150, "the slice of the edited design");
  page.unmount();
});

test("Undo mounts the page afresh with the choices as they were; with none kept (another project) it starts from the defaults", async () => {
  const t = setUp();
  let page = mountSlicePage(t.ctx);
  await page.ready;
  t.pick("infill", "100");
  t.pick("walls", "4");
  t.pick("supports", "Tree");
  t.pick("format", "Another printer");
  const shown = () => ["infill", "walls", "supports", "format", "quality"].map((id) => t.$(id).selectedOptions[0].textContent);
  const chosen = shown();
  assert.equal(chosen[0], "100 %");
  page.unmount();
  page = mountSlicePage(t.ctx);
  await page.ready;
  assert.deepEqual(shown(), chosen);
  page.unmount();
  t.ctx.kept!.clear();
  page = mountSlicePage(t.ctx);
  await page.ready;
  assert.equal(shown()[0], `${PRINT_DEFAULTS.infill} %`);
  assert.equal(shown()[1], String(PRINT_DEFAULTS.walls));
  page.unmount();
});
