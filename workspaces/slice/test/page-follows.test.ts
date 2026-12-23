// SliceLab and the design under it (bug-reports #39 and #46): a press waits for an OK Design still has with the kernel,
// an edit made while the page is on screen is read, and Undo (which mounts every page afresh) keeps the print choices.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Window } from "happy-dom";
import { createHistory, RepresentationRegistry, type WorkspaceContext, type WorkspaceId } from "@fission/core";
import { PRINT_DEFAULTS } from "@fission/print";
import { mountSlicePage } from "../src/index.ts";
import { WAITING_WORDS } from "../src/page.ts";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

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
  let engine = 0;
  const call = async (_op: string, stl: Uint8Array) => {
    const layers = Math.round(new DataView(stl.buffer, stl.byteOffset).getFloat32(96 + 8 * 4, true) / 0.2);
    sliced.push(layers);
    await wait(engine);
    return { layers, filamentMm: 2730, filamentG: 8.1, printTimeS: 720, unprintedVolume: 0, package: new Uint8Array(0) };
  };
  let fits = 0;
  const ctx = {
    project, history, toolbar: slot(), browser: slot(), properties: slot(), representations: registry, kernel: { call, stopSlicing: () => undefined },
    viewport: { showBody: () => null, fit: () => void fits++ }, kept: new Map<WorkspaceId, unknown>(),
  } as unknown as WorkspaceContext;
  const $ = (id: string) => ctx.properties.querySelector(`#slice-page-${id}`) as unknown as HTMLSelectElement;
  return {
    ctx, history, sliced, $,
    fits: () => fits,
    slowEngine: (ms: number) => (engine = ms),
    edit: (top: number) => {
      project.workspaces.design = { top };
      history.record("Height");
    },
    status: () => ctx.properties.querySelector(".slice-page-slice-words")!.textContent!,
    plateWords: () => ctx.browser.querySelector(".slice-page-words")!.textContent!,
    pick: (id: string, label: string) => {
      const s = $(id);
      s.value = [...s.options].find((o) => o.textContent!.startsWith(label))!.value;
      s.dispatchEvent(new (ctx.toolbar.ownerDocument.defaultView as unknown as { Event: typeof Event }).Event("change"));
    },
  };
}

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
  t.$("slice").click();
  await wait(20);
  assert.deepEqual(t.sliced, [], "nothing is sliced while the step is out");
  land(30);
  await wait(30);
  // By hand: 30 mm / 0.2 mm = 150 layers; the design before the step gave 100.
  assert.deepEqual(t.sliced, [150]);
  assert.match(t.status(), /^150 layers/);
  assert.equal(t.plateWords(), "1 body on the plate.");
  page.unmount();
});

test("an OK pressed after the plate was read holds a press too", async () => {
  const t = setUp();
  const page = mountSlicePage(t.ctx);
  await page.ready;
  const land = heldOk(t);
  t.$("slice").click();
  await wait(20);
  assert.deepEqual(t.sliced, []);
  land(30);
  await wait(30);
  assert.deepEqual(t.sliced, [150]);
  page.unmount();
});

test("a refused OK lets the press go on with the design as it is", async () => {
  const t = setUp();
  const page = mountSlicePage(t.ctx);
  await page.ready;
  let refuse!: () => void;
  t.history.hold(new Promise<void>((_, no) => (refuse = () => no(new Error("no")))), true).catch(() => {});
  t.$("slice").click();
  await wait(5);
  refuse();
  await wait(20);
  assert.deepEqual(t.sliced, [100]);
  page.unmount();
});

test("an edit beside the page (split view): the result is worked out again by itself, the view is not framed again; asleep or unmounted it reads nothing", async () => {
  const t = setUp();
  const page = mountSlicePage(t.ctx);
  await page.ready;
  t.$("slice").click();
  await wait(20);
  assert.match(t.status(), /^100 layers/);
  const framed = t.fits();
  t.edit(30);
  t.edit(40); // at once: read together
  await wait(900); // the pause after a change (250 ms), then the live slice's (400 ms)
  assert.deepEqual(t.sliced, [100, 200]);
  assert.match(t.status(), /^200 layers/);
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
  t.edit(30);
  t.$("slice").click();
  await wait(400);
  assert.deepEqual(t.sliced, [150]);
  page.unmount();
});

test("an edit beside the page while a slice runs: its result is not left as the new design's", async () => {
  const t = setUp();
  const page = mountSlicePage(t.ctx);
  await page.ready;
  t.slowEngine(400);
  t.$("slice").click();
  await wait(20);
  t.edit(30);
  await wait(450);
  t.slowEngine(0);
  await wait(900);
  assert.match(t.status(), /^150 layers/);
  page.unmount();
});

test("Undo mounts the page afresh with the choices as they were; with none kept (another project) it starts from the defaults", async () => {
  const t = setUp();
  let page = mountSlicePage(t.ctx);
  await page.ready;
  t.pick("infill", "100");
  t.pick("walls", "4");
  t.pick("supports", "Tree");
  t.pick("format", "Plain");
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
