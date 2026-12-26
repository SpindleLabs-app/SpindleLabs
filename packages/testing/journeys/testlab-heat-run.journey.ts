// TestLab H4c, a heat Run on the real kernel: TestLab's page (happy-dom, heat switched on) on a project whose design
// is Design's own data, through Design's real lister, face finder and body lender and the kernel's own heat test. The
// set-up is made the way a person makes it: Heat, the material, Add a hold / Add heat / Add cooling, faces tapped,
// numbers typed in the group's boxes, Run. Every answer the card shows is worked out by hand from one-dimensional
// conduction (Fourier's law Q = k·A·ΔT/L) in the comment beside it; a water-cooled plate that strays past its
// temperatures is warned of, its numbers shown as worked out (never clamped); every body is freed.

import { test } from "node:test";
import assert from "node:assert/strict";
import { ChangeNotes, DependencyGraph, emptyProject, materialLibrary, RepresentationRegistry, type AnalysisOverlay, type DisplayMesh, type ViewportPick, type WorkspaceContext } from "@fission/core";
import { partDocument, registerDesign, syncGraph, type DesignDocument } from "@fission/design";
import { COLDEST_OVERLAY, HOTTEST_OVERLAY, mountTestLabPage, readTestLab, setHeatShown, temperatureWords } from "@fission/simulate";
import { nodeKernel } from "../src/node-kernel.ts";
import { quietHistory } from "../../../workspaces/simulate/test/quiet-history.ts";
import { byHand } from "../../../workspaces/simulate/test/by-hand.ts";

const { Window } = await import("happy-dom");
const kernel = nodeKernel();
const settle = async (until: () => boolean) => {
  for (let i = 0; i < 2000 && !until(); i++) await new Promise((r) => setTimeout(r, 1));
};
const conductivity = (id: string): number => materialLibrary().get(id)!.thermal!.conductivity;

/** The face of `m` whose every corner has coordinate `axis` equal to `at`. */
function faceAt(m: DisplayMesh, axis: number, at: number): number {
  const faces = new Set(m.triangle_faces.filter((_, t) => [0, 1, 2].every((k) => Math.abs(m.positions[3 * m.indices[3 * t + k] + axis] - at) < 1e-9)));
  assert.equal(faces.size, 1, `one face at ${"xyz"[axis]} = ${at}`);
  return [...faces][0];
}

function setUp(start: DesignDocument) {
  const doc = new Window().document as unknown as Document;
  const el = () => doc.createElement("div") as unknown as HTMLElement;
  const registry = new RepresentationRegistry();
  registerDesign(registry, kernel);
  const graph = new DependencyGraph();
  const notes = new ChangeNotes();
  const project = emptyProject();
  project.workspaces.design = start;
  syncGraph(graph, start, null, notes);
  const overlays = new Map<string, AnalysisOverlay>();
  let mesh: DisplayMesh | null = null;
  let colours: readonly number[] | null = null;
  const viewport = {
    element: el(),
    onPick: null as ((p: ViewportPick) => void) | null,
    showBody: (m: DisplayMesh) => void (mesh = m),
    showColourMap: (c: readonly number[] | null) => void (colours = c),
    fit: () => null,
    setOverlay: (o: AnalysisOverlay) => void overlays.set(o.id, o),
    clearOverlay: (id: string) => void overlays.delete(id),
  };
  const ctx = { project, projectChanged: () => {}, graph, changeNotes: notes, history: quietHistory(), toolbar: el(), browser: el(), properties: el(), viewport, representations: registry, kernel } as unknown as WorkspaceContext;
  const last = (sel: string) => [...ctx.properties.querySelectorAll<HTMLElement>(sel)].at(-1) ?? null;
  const click = async (sel: string) => {
    last(sel)!.click();
    await settle(() => false);
  };
  const tap = async (face: number) => {
    viewport.onPick!({ face, shift: false });
    await settle(() => false);
  };
  const Event = (doc.defaultView as unknown as typeof globalThis).Event;
  const choose = async (sel: string, value: string) => {
    const s = last(sel) as HTMLSelectElement | HTMLInputElement;
    s.value = value;
    s.dispatchEvent(new Event("change"));
    await settle(() => false);
  };
  const status = () => last(".testlab-page-status")!.textContent!;
  /** Run pressed, waited on until the panel shows a result or says why not. */
  const run = async () => {
    last("[data-testlab=run]")!.click();
    await settle(() => last("[data-testlab=cancel]") !== null || status().includes("Not run"));
    for (let i = 0; i < 60_000 && last("[data-testlab=cancel]") !== null; i++) await new Promise((r) => setTimeout(r, 1));
  };
  /** The card's lines, label to words. */
  const card = () => {
    const dl = last(".testlab-heat-card .testlab-results-setup")!;
    const out = new Map<string, string>();
    const dts = [...dl.querySelectorAll("dt")];
    const dds = [...dl.querySelectorAll("dd")];
    dts.forEach((d, i) => out.set(d.textContent!, dds[i].textContent!));
    return out;
  };
  const extreme = (which: string) => last(`.testlab-heat-extreme[data-which=${which}] .testlab-heat-extreme-value`)!.textContent!;
  return { ctx, project, overlays, last, click, tap, choose, status, run, card, extreme, mesh: () => mesh!, colours: () => colours, data: () => readTestLab(project.workspaces.simulate) };
}

/** A number of watts out of the card's words ("puts 13.4 W in"). */
const wattsIn = (words: string): number => Number(/(\d[\d,.]*) W/.exec(words.split(": ").at(-1)!)![1].replaceAll(",", ""));

test("hand-worked: an aluminium bar held at 100 °C and 20 °C, then heated by 1 W at one end, against Fourier's law", async () => {
  setHeatShown(true);
  const before = await kernel.call("body_count");
  const t = setUp(partDocument("box", 100, 10, 10));
  const page = mountTestLabPage(t.ctx);
  await page.ready;
  await t.click("[data-testlab=kind-heat]");
  assert.equal(t.data().studies.find((s) => s.kind === "heat")?.body?.label !== undefined, true, "the heat study tests the design's one body without being asked");
  const m = t.mesh();
  const left = faceAt(m, 0, 0);
  const right = faceAt(m, 0, 100);
  byHand(t.ctx.properties);
  await t.choose("select[name=heat-material]", "aluminium-6061");
  await t.click("[data-testlab=add-held]");
  await t.tap(left);
  await t.choose("fieldset[data-kind=held] input[name=temperature]", "100");
  await t.click("[data-testlab=add-held]");
  await t.tap(right);
  await t.choose("fieldset[data-kind=held]:last-of-type input[name=temperature]", "20");
  const study = t.data().studies.find((s) => s.kind === "heat")!;
  assert.ok(study.kind === "heat");
  assert.deepEqual(study.held.map((g) => [g.temperature, g.faces.length]), [[100, 1], [20, 1]]);
  await t.run();
  assert.ok(!t.status().includes("Not run"), t.status());
  const k = conductivity("aluminium-6061");
  // Insulated sides: the temperature falls in a straight line from 100 to 20 °C along L = 100 mm = 0.1 m, through
  // A = 10 × 10 mm = 1e-4 m². Q = k·A·ΔT/L = 167 · 1e-4 · 80 / 0.1 = 13.36 W in at the hot end, out at the cold.
  const q = (k * 1e-4 * 80) / 0.1;
  assert.equal(t.extreme("hottest"), "100 °C");
  assert.equal(t.extreme("coldest"), "20 °C");
  const c = t.card();
  assert.ok(c.get("Hold 1")!.includes("puts") && Math.abs(wattsIn(c.get("Hold 1")!) - q) / q < 0.005, c.get("Hold 1"));
  assert.ok(c.get("Hold 2")!.includes("takes") && Math.abs(wattsIn(c.get("Hold 2")!) - q) / q < 0.005, c.get("Hold 2"));
  assert.equal(c.get("Made of"), `${materialLibrary().get("aluminium-6061")!.name} (lets heat through at ${k} W/(m·K))`);
  assert.equal(t.last(".testlab-heat-outside"), null, "within the held temperatures: no warning");
  assert.ok(t.overlays.has(HOTTEST_OVERLAY) && t.overlays.has(COLDEST_OVERLAY));
  assert.equal(t.colours()!.length, t.mesh().positions.length, "a colour for every vertex drawn");

  // Hold 2 taken off, the right end heated by 1 W instead and the left held at 20 °C: all 1 W crosses the bar and
  // leaves through the hold, so the heated end sits Q·L/(k·A) = 1 · 0.1 / (167 · 1e-4) = 5.988 °C above 20: 26 °C.
  await t.click("fieldset[data-kind=held]:last-of-type [data-testlab=remove-heat]");
  await t.choose("fieldset[data-kind=held] input[name=temperature]", "20");
  await t.click("[data-testlab=add-heater]");
  await t.tap(right);
  await t.click("[data-testlab=pick-heat]");
  await t.run();
  assert.ok(!t.status().includes("Not run"), t.status());
  assert.equal(t.extreme("hottest"), temperatureWords(20 + 0.1 / (k * 1e-4)));
  assert.equal(t.extreme("coldest"), "20 °C");
  const c2 = t.card();
  assert.match(c2.get("Heat 1")!, /: puts 1 W in$/);
  assert.match(c2.get("Hold 1")!, /: takes 1 W out$/);
  page.unmount();
  assert.equal(await kernel.call("body_count"), before, "every body the runs built is freed");
  setHeatShown(null);
});

test("a PLA plate held hot beside a strongly water-cooled face: the stray is warned of, the numbers never clamped", async () => {
  setHeatShown(true);
  const before = await kernel.call("body_count");
  const t = setUp(partDocument("box", 20, 20, 5));
  const page = mountTestLabPage(t.ctx);
  await page.ready;
  await t.click("[data-testlab=kind-heat]");
  const m = t.mesh();
  byHand(t.ctx.properties);
  await t.choose("select[name=heat-material]", "pla");
  await t.click("[data-testlab=add-held]");
  await t.tap(faceAt(m, 2, 0));
  await t.choose("fieldset[data-kind=held] input[name=temperature]", "100");
  await t.click("[data-testlab=add-cooler]");
  await t.tap(faceAt(m, 0, 0));
  await t.choose("fieldset[data-kind=cooled] select[name=fluid]", "own");
  await t.choose("fieldset[data-kind=cooled] input[name=coefficient]", "10000");
  await t.run();
  assert.ok(!t.status().includes("Not run"), t.status());
  // With nothing heated, every temperature lies between the fluid's 20 °C and the hold's 100 °C (the maximum
  // principle); at h = 10,000 W/(m²·K) the layer k/h = 0.182/10,000 m = 0.018 mm is far thinner than the mesh, which
  // steps past that range (H4a's journey). The card says so, and shows the coldest as worked out, below 20 °C.
  const warn = t.last(".testlab-heat-outside");
  assert.ok(warn !== null, "warned");
  assert.match(warn.textContent!, /past the temperatures you set/);
  const coldest = Number(t.extreme("coldest").replace("−", "-").replace(" °C", ""));
  const hottest = Number(t.extreme("hottest").replace(" °C", ""));
  assert.ok(coldest < 20 || hottest > 100, `shown as worked out: ${coldest} to ${hottest} °C`);
  page.unmount();
  assert.equal(await kernel.call("body_count"), before);
  setHeatShown(null);
});
