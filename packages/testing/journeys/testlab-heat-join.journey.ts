// TestLab H4d, heat tests of bodies joined for the test, on the real kernel: TestLab's page (happy-dom, heat switched
// on) on Design's own data through Design's real lister, face finder and body lender, the kernel's union and heat test.
// Box 1 is an aluminium bar 20 × 10 × 10 at x 0..20; Box 2 the same moved along X. Joined face to face they are one
// 40 mm bar: every number the card shows is worked out by hand from one-dimensional conduction (Fourier's law
// Q = k·A·ΔT/L) beside it, and matches the same bar made as one body. Every refusal (bodies apart, a face inside the
// join, two picks the join makes one face that heat's rules keep apart) is said in words; the design is never changed;
// every body the runs and checks build is freed.

import { test } from "node:test";
import assert from "node:assert/strict";
import { ChangeNotes, DependencyGraph, emptyProject, materialLibrary, RepresentationRegistry, type AnalysisOverlay, type DisplayMesh, type ViewportPick, type WorkspaceContext } from "@fission/core";
import { insertMove, insertPreset, partDocument, registerDesign, syncGraph, type DesignDocument } from "@fission/design";
import { JOINED_HEAT, mountTestLabPage, readTestLab, setHeatShown, temperatureWords } from "@fission/simulate";
import { nodeKernel } from "../src/node-kernel.ts";
import { quietHistory } from "../../../workspaces/simulate/test/quiet-history.ts";
import { byHand } from "../../../workspaces/simulate/test/by-hand.ts";

const { Window } = await import("happy-dom");
const kernel = nodeKernel();
const settle = async (until: () => boolean) => {
  for (let i = 0; i < 4000 && !until(); i++) await new Promise((r) => setTimeout(r, 1));
};
const NO = { x: 0, y: 0, z: 0, turnX: 0, turnY: 0, turnZ: 0, pivotX: 0, pivotY: 0, pivotZ: 0 };
const K = materialLibrary().get("aluminium-6061")!.thermal!.conductivity;

/** Box 1 (`long` × 10 × 10 at the origin) and Box 2, the same moved `dx` along X. */
function twoBars(dx: number, long = 20): DesignDocument {
  const one = partDocument("box", long, 10, 10);
  const two = insertPreset(one, "box", long, 10, 10);
  return insertMove(two.doc, [`body:${two.id}`], { ...NO, x: dx }).doc;
}

/** The faces of `m` whose every corner has coordinate `axis` equal to `at`, by face, in order. */
function facesAt(m: DisplayMesh, axis: number, at: number): number[] {
  return [...new Set(m.triangle_faces.filter((_, t) => [0, 1, 2].every((k) => Math.abs(m.positions[3 * m.indices[3 * t + k] + axis] - at) < 1e-9)))].sort((a, b) => a - b);
}

function setUp(start: DesignDocument) {
  const win = new Window();
  const doc = win.document as unknown as Document;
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
  const viewport = {
    element: el(),
    onPick: null as ((p: ViewportPick) => void) | null,
    showBody: (m: DisplayMesh) => void (mesh = m),
    showColourMap: () => {},
    fit: () => null,
    setOverlay: (o: AnalysisOverlay) => void overlays.set(o.id, o),
    clearOverlay: (id: string) => void overlays.delete(id),
  };
  const ctx = { project, projectChanged: () => {}, graph, changeNotes: notes, history: quietHistory(), toolbar: el(), browser: el(), properties: el(), viewport, representations: registry, kernel } as unknown as WorkspaceContext;
  const find = (root: HTMLElement, sel: string) => [...root.querySelectorAll<HTMLElement>(sel)].at(-1) ?? null;
  const last = (sel: string) => find(ctx.properties, sel);
  const inList = (sel: string) => find(ctx.browser, sel);
  const Ev = (win as unknown as typeof globalThis).Event;
  const click = async (sel: string) => {
    last(sel)!.click();
    await settle(() => false);
  };
  const tap = async (face: number) => {
    viewport.onPick!({ face, shift: false });
    await settle(() => false);
  };
  const choose = async (sel: string, value: string) => {
    const s = last(sel) as HTMLSelectElement | HTMLInputElement;
    s.value = value;
    s.dispatchEvent(new Ev("change"));
    await settle(() => false);
  };
  const status = () => last(".testlab-page-status")?.textContent ?? "";
  const run = async () => {
    last("[data-testlab=run]")!.click();
    await settle(() => last("[data-testlab=cancel]") !== null || status().includes("Not run"));
    for (let i = 0; i < 60_000 && last("[data-testlab=cancel]") !== null; i++) await new Promise((r) => setTimeout(r, 1));
  };
  /** Body `n` (from 0) chosen to test, as a tap on its row does. */
  const testBody = async (n: number) => {
    const r = ctx.browser.querySelectorAll<HTMLInputElement>("input[name=testlab-body]")[n];
    r.checked = true;
    r.dispatchEvent(new Ev("change"));
    await settle(() => false);
  };
  /** Join bodies… pressed, every other body (or All) ticked, Join pressed. */
  const join = async (all = false) => {
    inList("[data-testlab=join]")!.click();
    assert.equal((inList("[data-testlab=join-ok]") as HTMLButtonElement).disabled, true, "only its own body ticked: Join is off");
    const boxes = [...ctx.browser.querySelectorAll<HTMLInputElement>(all ? "input[name=join-all]" : "input[name=join-body]")].filter((c) => !c.checked);
    for (const c of boxes) {
      c.checked = true;
      c.dispatchEvent(new Ev("change"));
    }
    inList("[data-testlab=join-ok]")!.click();
    await settle(() => false);
  };
  /** The card's lines, label to words. */
  const card = () => {
    const dl = last(".testlab-heat-card .testlab-results-setup")!;
    const out = new Map<string, string>();
    const dds = [...dl.querySelectorAll("dd")];
    [...dl.querySelectorAll("dt")].forEach((d, i) => out.set(d.textContent!, dds[i].textContent!));
    return out;
  };
  const extreme = (which: string) => last(`.testlab-heat-extreme[data-which=${which}] .testlab-heat-extreme-value`)!.textContent!;
  /** Heat chosen, Body 1 tested, joined to the rest, aluminium. */
  const heatJoined = async (all = false) => {
    await click("[data-testlab=kind-heat]");
    await testBody(0);
    await join(all);
    byHand(ctx.properties);
    await choose("select[name=heat-material]", "aluminium-6061");
  };
  /** A group added (`held`, `heater` or `cooler`) on `faces`, picking ended. */
  const group = async (kind: "held" | "heater" | "cooler", faces: number[]) => {
    await click(`[data-testlab=add-${kind}]`);
    for (const f of faces) await tap(f);
    await click("[data-testlab=pick-heat]");
  };
  const data = () => readTestLab(project.workspaces.simulate);
  return { ctx, project, last, inList, click, tap, choose, status, run, testBody, join, card, extreme, heatJoined, group, data, mesh: () => mesh! };
}

/** A number of watts out of the card's words ("puts 13.4 W in"). */
const wattsIn = (words: string): number => Number(/(\d[\d,.]*) W/.exec(words.split(": ").at(-1)!)![1].replaceAll(",", ""));

test("hand-worked: two 20 mm aluminium bars end to end, joined only for the heat test, conduct as one 40 mm bar", async () => {
  setHeatShown(true);
  const before = await kernel.call("body_count");
  const design = twoBars(20); // Box 2 at x 20..40: the two meet face to face at x = 20
  const saved = JSON.stringify(design);
  const t = setUp(design);
  const page = mountTestLabPage(t.ctx);
  await page.ready;
  await t.heatJoined();
  const heat = t.data().studies.find((s) => s.kind === "heat")!;
  assert.equal(heat.joined?.length, 1, "Body 2 joined to the heat study");
  assert.equal(t.last(".testlab-page-body")!.textContent, "Joined for this test: Body 1 and Body 2. The design isn't changed.");
  assert.equal(t.last(".testlab-heat-joined")!.textContent, JOINED_HEAT);
  // Side by side for picking: 6 + 6 faces, Box 1's x = 0 end and Box 2's x = 40 end.
  assert.equal(new Set(t.mesh().triangle_faces).size, 12);
  await t.group("held", facesAt(t.mesh(), 0, 0));
  await t.choose("fieldset[data-kind=held] input[name=temperature]", "100");
  await t.group("held", facesAt(t.mesh(), 0, 40));
  await t.choose("fieldset[data-kind=held]:last-of-type input[name=temperature]", "20");
  await settle(() => false); // the join check
  await t.run();
  assert.ok(!t.status().includes("Not run"), t.status());
  // Insulated sides, one material, no joint in the way: a straight fall from 100 to 20 °C along L = 40 mm = 0.04 m
  // through A = 10 × 10 mm = 1e-4 m². Q = k·A·ΔT/L = k · 1e-4 · 80 / 0.04 = 0.2·k W (33.4 W for k = 167).
  const q = (K * 1e-4 * 80) / 0.04;
  assert.equal(t.extreme("hottest"), "100 °C");
  assert.equal(t.extreme("coldest"), "20 °C");
  const c = t.card();
  assert.equal(c.get("Part"), "Body 1 and Body 2, joined");
  assert.ok(Math.abs(wattsIn(c.get("Hold 1")!) - q) / q < 0.005, `${c.get("Hold 1")} against ${q} W`);
  assert.ok(Math.abs(wattsIn(c.get("Hold 2")!) - q) / q < 0.005, `${c.get("Hold 2")} against ${q} W`);
  const joined = wattsIn(c.get("Hold 1")!);
  // Box 2's end heated by 1 W instead of held: all of it crosses the 40 mm and leaves at Box 1's end, held at 20 °C,
  // so the heated end sits Q·L/(k·A) = 1 · 0.04 / (k · 1e-4) above it: 20 + 400/k = 22.40 °C for k = 167.
  await t.click("fieldset[data-kind=held]:last-of-type [data-testlab=remove-heat]");
  await t.choose("fieldset[data-kind=held] input[name=temperature]", "20");
  await t.group("heater", facesAt(t.mesh(), 0, 40));
  await settle(() => false);
  await t.run();
  assert.ok(!t.status().includes("Not run"), t.status());
  assert.equal(t.extreme("hottest"), temperatureWords(20 + 0.04 / (K * 1e-4)));
  assert.match(t.card().get("Heat 1")!, /: puts 1 W in$/);
  assert.equal(JSON.stringify(t.project.workspaces.design), saved, "the design was never changed");
  page.unmount();
  // The same 40 mm bar as one body: the same heat to a part in a thousand (self-consistency, not the proof above).
  const one = setUp(partDocument("box", 40, 10, 10));
  const p2 = mountTestLabPage(one.ctx);
  await p2.ready;
  await one.click("[data-testlab=kind-heat]");
  byHand(one.ctx.properties);
  await one.choose("select[name=heat-material]", "aluminium-6061");
  await one.group("held", facesAt(one.mesh(), 0, 0));
  await one.choose("fieldset[data-kind=held] input[name=temperature]", "100");
  await one.group("held", facesAt(one.mesh(), 0, 40));
  await one.choose("fieldset[data-kind=held]:last-of-type input[name=temperature]", "20");
  await one.run();
  const single = wattsIn(one.card().get("Hold 1")!);
  assert.ok(Math.abs(single - joined) <= 1e-3 * single, `joined ${joined} W, one body ${single} W`);
  console.log(`joined heat bar: ${joined} W; one body ${single} W; Fourier ${q} W`);
  p2.unmount();
  assert.equal(await kernel.call("body_count"), before, "every body the join, checks and runs built is freed");
  setHeatShown(null);
});

test("bodies apart are refused in words before Run, and Run says the same", async () => {
  setHeatShown(true);
  const before = await kernel.call("body_count");
  const t = setUp(twoBars(30)); // Box 2 at x 30..50: a 10 mm gap
  const page = mountTestLabPage(t.ctx);
  await page.ready;
  await t.heatJoined(true);
  assert.equal(t.data().studies.find((s) => s.kind === "heat")!.joined, "all");
  await t.group("held", facesAt(t.mesh(), 0, 0));
  await t.group("held", facesAt(t.mesh(), 0, 50));
  await t.choose("fieldset[data-kind=held]:last-of-type input[name=temperature]", "80");
  await settle(() => false);
  const apart = "Body 1 and Body 2 don't all touch, so they can't be joined into one part (joining them gives 2 separate pieces). Move them in Design so they touch or overlap, or test them one at a time.";
  assert.ok(t.status().includes(apart), t.status());
  await t.run();
  assert.ok(t.status().includes(apart), t.status());
  assert.equal(t.last(".testlab-heat-results"), null, "nothing shown");
  await settle(() => false);
  page.unmount();
  assert.equal(await kernel.call("body_count"), before);
  setHeatShown(null);
});

test("a face inside the join is lost; a face made one with an unpicked face is said; held and cooled made one is refused", async () => {
  setHeatShown(true);
  const before = await kernel.call("body_count");
  const t = setUp(twoBars(20));
  const page = mountTestLabPage(t.ctx);
  await page.ready;
  await t.heatJoined();
  // Hold Box 1's x = 20 end: it lies wholly against Box 2, so the join leaves none of it outside.
  const [inner] = facesAt(t.mesh(), 0, 20);
  await t.group("held", [inner]);
  await t.group("cooler", facesAt(t.mesh(), 0, 40));
  await settle(() => false);
  assert.ok(t.status().includes("Hold 1 lost its face") && t.status().includes("it is where the bodies join, so none of it is left on the outside of the joined part"), t.status());
  await t.run();
  assert.ok(t.status().includes("Not run"), t.status());
  // Hold Box 1's top (z = 10) instead: once joined it is one face with Box 2's top, which the hold then takes too.
  const tops = facesAt(t.mesh(), 2, 10);
  assert.equal(tops.length, 2);
  await t.click("fieldset[data-kind=held] [data-testlab=pick-heat]"); // Hold 1's Pick faces
  await t.tap(inner); // let go of the inner face
  await t.tap(tops[0]);
  await t.click("fieldset[data-kind=held] [data-testlab=pick-heat]");
  await settle(() => false);
  assert.ok(t.status().includes("Hold 1: joining makes Top face of Body 2 one face with a face it picked, so it holds that too."), t.status());
  assert.ok(!t.status().includes("lost"), t.status());
  // Cool Box 2's top too: the same joined face as the held one, refused naming both, and Run refuses in the same words.
  await t.click("fieldset[data-kind=cooled] [data-testlab=pick-heat]");
  await t.tap(tops[1]);
  await t.click("fieldset[data-kind=cooled] [data-testlab=pick-heat]");
  await settle(() => false);
  const clash = "once joined, Top face of Body 1 and Top face of Body 2 are one face, held by Hold 1 and cooled by Cooling 1 at once: pick faces that stay apart.";
  assert.ok(t.status().includes(clash), t.status());
  await t.run();
  assert.ok(t.status().includes(clash), t.status());
  assert.equal(t.last(".testlab-heat-results"), null);
  // Unjoin: Body 1 tested alone, the picks on Body 2 taken off and said.
  t.inList("[data-testlab=unjoin]")!.click();
  await settle(() => false);
  const heat = t.data().studies.find((s) => s.kind === "heat")!;
  assert.ok(heat.kind === "heat" && heat.joined === undefined, "unjoined");
  // Cooling 1's faces were both on Body 2 (its x = 40 end and its top): taken off; Hold 1 keeps Body 1's top.
  assert.deepEqual(heat.cooled[0].faces, []);
  assert.equal(heat.held[0].faces.length, 1);
  assert.match(t.last(".testlab-page-status")!.textContent!, /Took .* off: they are on a body no longer tested\./);
  assert.equal(t.last(".testlab-heat-joined"), null, "the joint's words go with the join");
  await settle(() => false);
  page.unmount();
  assert.equal(await kernel.call("body_count"), before);
  setHeatShown(null);
});
