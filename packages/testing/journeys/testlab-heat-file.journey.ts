// TestLab H4e, Export test file for heat Runs, on the real kernel: TestLab's page (happy-dom, heat switched on) on
// Design's own data through Design's real lister, face finder and body lender, the kernel's heat test. An aluminium bar
// 40 × 10 × 10 mm held at 20 °C at x = 0 and heated by 1 W at x = 40 is Run and its file exported: the file is checked
// by hand (Fourier's law beside each number), then run again headless (src/testlab-rerun.ts) on the same kernel, where
// every check passes. Then one thing in the file is broken at a time and the re-run must fail exactly the checks that
// catch it (or the file must not read at all). Last, two 20 mm bars joined only for the test, held at 100 °C at one end
// and cooled by still air at the other: its file carries the joined part and re-runs clean. Every body is freed.

import { test } from "node:test";
import assert from "node:assert/strict";
import { ChangeNotes, DependencyGraph, emptyProject, materialLibrary, RepresentationRegistry, type AnalysisOverlay, type DisplayMesh, type ViewportPick, type WorkspaceContext } from "@fission/core";
import { insertMove, insertPreset, partDocument, registerDesign, syncGraph, type DesignDocument } from "@fission/design";
import { mountTestLabPage, readTestFile, setHeatShown, type HeatTestFile } from "@fission/simulate";
import { nodeKernel } from "../src/node-kernel.ts";
import { rerunTestFile, type RerunReport } from "../src/testlab-rerun.ts";
import { quietHistory } from "../../../workspaces/simulate/test/quiet-history.ts";
import { byHand } from "../../../workspaces/simulate/test/by-hand.ts";

const { Window } = await import("happy-dom");
const kernel = nodeKernel();
const settle = async (until: () => boolean) => {
  for (let i = 0; i < 4000 && !until(); i++) await new Promise((r) => setTimeout(r, 1));
};
const NO = { x: 0, y: 0, z: 0, turnX: 0, turnY: 0, turnZ: 0, pivotX: 0, pivotY: 0, pivotZ: 0 };
const K = materialLibrary().get("aluminium-6061")!.thermal!.conductivity;

/** The faces of `m` whose every corner has coordinate `axis` equal to `at`, in order. */
function facesAt(m: DisplayMesh, axis: number, at: number): number[] {
  return [...new Set(m.triangle_faces.filter((_, t) => [0, 1, 2].every((k) => Math.abs(m.positions[3 * m.indices[3 * t + k] + axis] - at) < 1e-9)))].sort((a, b) => a - b);
}

/**
 * `design` in TestLab's page, heat chosen (joined to every other body when `join`), aluminium, its groups set by
 * `groups`, Run, then Export test file pressed: the file's text and name, and the card's hottest and coldest.
 */
async function exportedHeatRun(design: DesignDocument, join: boolean, groups: (g: Groups) => Promise<void>, fine = false): Promise<{ text: string; name: string }> {
  const win = new Window();
  const doc = win.document as unknown as Document;
  const el = () => doc.createElement("div") as unknown as HTMLElement;
  const registry = new RepresentationRegistry();
  registerDesign(registry, kernel);
  const graph = new DependencyGraph();
  const notes = new ChangeNotes();
  const project = emptyProject("Bar");
  project.workspaces.design = design;
  syncGraph(graph, design, null, notes);
  let mesh: DisplayMesh | null = null;
  const viewport = {
    element: el(),
    onPick: null as ((p: ViewportPick) => void) | null,
    showBody: (m: DisplayMesh) => void (mesh = m),
    showColourMap: () => {},
    fit: () => null,
    setOverlay: (_o: AnalysisOverlay) => {},
    clearOverlay: () => {},
  };
  const ctx = { project, projectChanged: () => {}, graph, changeNotes: notes, history: quietHistory(), toolbar: el(), browser: el(), properties: el(), viewport, representations: registry, kernel } as unknown as WorkspaceContext;
  doc.body.append(ctx.properties);
  const last = (root: HTMLElement, sel: string) => [...root.querySelectorAll<HTMLElement>(sel)].at(-1) ?? null;
  const Ev = (win as unknown as typeof globalThis).Event;
  const click = async (sel: string) => {
    last(ctx.properties, sel)!.click();
    await settle(() => false);
  };
  const choose = async (sel: string, value: string) => {
    const s = last(ctx.properties, sel) as HTMLSelectElement | HTMLInputElement;
    s.value = value;
    s.dispatchEvent(new Ev("change"));
    await settle(() => false);
  };
  const page = mountTestLabPage(ctx);
  await page.ready;
  await click("[data-testlab=kind-heat]");
  if (join) {
    const r = ctx.browser.querySelectorAll<HTMLInputElement>("input[name=testlab-body]")[0];
    r.checked = true;
    r.dispatchEvent(new Ev("change"));
    await settle(() => false);
    last(ctx.browser, "[data-testlab=join]")!.click();
    for (const c of ctx.browser.querySelectorAll<HTMLInputElement>("input[name=join-body]")) {
      if (c.checked) continue;
      c.checked = true;
      c.dispatchEvent(new Ev("change"));
    }
    last(ctx.browser, "[data-testlab=join-ok]")!.click();
    await settle(() => false);
  }
  byHand(ctx.properties);
  await choose("select[name=heat-material]", "aluminium-6061");
  await groups({
    add: async (kind, faces) => {
      await click(`[data-testlab=add-${kind}]`);
      for (const face of faces) {
        viewport.onPick!({ face, shift: false });
        await settle(() => false);
      }
      await click("[data-testlab=pick-heat][aria-pressed=true]");
    },
    choose,
    mesh: () => mesh!,
  });
  await settle(() => false);
  const status = () => last(ctx.properties, ".testlab-page-status")?.textContent ?? "";
  last(ctx.properties, "[data-testlab=run]")!.click();
  await settle(() => last(ctx.properties, "[data-testlab=cancel]") !== null || status().includes("Not run"));
  for (let i = 0; i < 120_000 && last(ctx.properties, "[data-testlab=cancel]") !== null; i++) await new Promise((r) => setTimeout(r, 1));
  assert.ok(!status().includes("Not run") && last(ctx.properties, ".testlab-heat-results") !== null, status());
  // H4l: with `fine`, Check the mesh, then Show Fine's result: the file saved is the check's Fine run.
  if (fine) {
    last(ctx.properties, "[data-testlab=check-mesh]")!.click();
    await settle(() => last(ctx.properties, "[data-testlab=cancel]") !== null);
    for (let i = 0; i < 120_000 && last(ctx.properties, "[data-testlab=cancel]") !== null; i++) await new Promise((r) => setTimeout(r, 1));
    assert.ok(last(ctx.properties, ".testlab-meshcheck-verdict") !== null, last(ctx.properties, ".testlab-meshcheck")?.textContent ?? status());
    await click("[data-testlab=show-fine]");
    assert.equal(last(ctx.properties, ".testlab-heat-results h3")!.textContent, "Fine result");
  }
  // Export test file: the browser's download caught where it is made (the Blob's text, the link's name).
  let blob: Blob | null = null;
  let name = "";
  win.URL.createObjectURL = ((b: Blob) => ((blob = b), "blob:test")) as typeof win.URL.createObjectURL;
  win.URL.revokeObjectURL = () => {};
  const click0 = win.HTMLAnchorElement.prototype.click;
  win.HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
    name = this.download;
  };
  await click(".testlab-heat-card [data-testlab=export-file]");
  win.HTMLAnchorElement.prototype.click = click0;
  assert.equal(last(ctx.properties, ".testlab-heat-card .testlab-results-copied")!.textContent, "Test file saved.");
  assert.ok(blob, "a file was saved");
  const text = await (blob as Blob).text();
  page.unmount();
  await win.happyDOM.close();
  return { text, name };
}

interface Groups {
  add: (kind: "held" | "heater" | "cooler", faces: number[]) => Promise<void>;
  choose: (sel: string, value: string) => Promise<void>;
  mesh: () => DisplayMesh;
}

const failed = (r: RerunReport) => r.checks.filter((c) => !c.ok).map((c) => c.name);

let made: { text: string; name: string };
let file: HeatTestFile;

test("Export test file: the heated bar's heat run saved whole, checked by hand", async () => {
  setHeatShown(true);
  const before = await kernel.call("body_count");
  // Hold 1 keeps x = 0 at 20 °C (a hold's default); Heat 1 puts 1 W (a heater's default) into x = 40.
  made = await exportedHeatRun(partDocument("box", 40, 10, 10), false, async (g) => {
    await g.add("held", facesAt(g.mesh(), 0, 0));
    await g.add("heater", facesAt(g.mesh(), 0, 40));
  });
  assert.equal(await kernel.call("body_count"), before, "the run and the file's STEP free every body");
  assert.equal(made.name, "body-1.testlab.json");
  const read = readTestFile(made.text);
  assert.ok(read.kind === "heat", "a heat Run's file");
  file = read;
  assert.equal(file.kernel.version, await kernel.call("kernel_version"));
  assert.deepEqual(Object.keys((file.project as { workspaces: object }).workspaces).sort(), ["design", "simulate"]);
  // The bar's six faces: two ends 10 × 10 = 100 mm², four sides 40 × 10 = 400 mm².
  const faces = file.part.faces;
  assert.deepEqual(faces.map((f) => Math.round(f.area * 1e6) / 1e6).sort((a, b) => a - b), [100, 100, 400, 400, 400, 400]);
  const end = (x: number) => faces.find((f) => Math.abs(f.normal[0] - x) < 1e-12)!.index;
  // The heat test as sent: aluminium's conductivity, x = 0 held at 20 °C, x = 40 heated by 1 W, nothing cooled.
  assert.deepEqual(file.sent, { conductivity: K, held: [{ faces: [end(-1)], temperature: 20 }], heated: [{ faces: [end(1)], power: 1 }] });
  assert.equal(file.material.id, "aluminium-6061");
  assert.match(file.part.step!, /^ISO-10303-21;/);
  // Fourier, by hand: all 1 W crosses L = 40 mm = 0.04 m of A = 10 × 10 mm = 1e-4 m² and leaves at the hold, so the
  // heated end sits Q·L/(k·A) = 1 · 0.04 / (k · 1e-4) = 400/k K above 20 °C (22.40 °C for k = 167). The hold takes
  // the 1 W out: supplied −1 W.
  const rise = 0.04 / (K * 1e-4);
  assert.ok(Math.abs(file.answer.hottest - (20 + rise)) <= 0.005 * rise, `${file.answer.hottest} against ${20 + rise}`);
  assert.ok(Math.abs(file.answer.coldest - 20) < 1e-9, `${file.answer.coldest}`);
  assert.ok(Math.abs(file.answer.supplied[0] + 1) < 1e-6 && Math.abs(file.answer.heated[0] - 1) < 1e-9, `${file.answer.supplied} ${file.answer.heated}`);
  assert.match(file.summary, /^TestLab heat result: hottest /);
  setHeatShown(null);
});

test("the heat file run again headless on the same kernel: every check passes", async () => {
  const before = await kernel.call("body_count");
  const r = await rerunTestFile(made.text, kernel);
  assert.deepEqual(failed(r), [], JSON.stringify(r.checks, null, 1));
  assert.deepEqual(
    r.checks.map((c) => c.name),
    ["same kernel", "same material", "same exact part (STEP)", "same faces", "same test sent", "answer checks out", "same answer", "file's heat books balance", "file's heaters put in their power", "file's temperatures within what the test allows"],
  );
  assert.ok(r.answer !== null && "hottest" in r.answer && r.answer.hottest === file.answer.hottest);
  assert.equal(await kernel.call("body_count"), before);
});

test("Fine's result from Check the mesh (H4l): its heat file holds the Fine run and re-runs clean on the same kernel", async () => {
  setHeatShown(true);
  const before = await kernel.call("body_count");
  const fine = await exportedHeatRun(
    partDocument("box", 40, 10, 10),
    false,
    async (g) => {
      await g.add("held", facesAt(g.mesh(), 0, 0));
      await g.add("heater", facesAt(g.mesh(), 0, 40));
    },
    true,
  );
  const f = readTestFile(fine.text);
  assert.ok(f.kind === "heat");
  // The kernel's own size for the bar (heat-mesh.ts): thinnest side t = 10, diagonal d = √(40² + 10² + 10²) = 42.4, so
  // min(max(t/2, d/60), t/1.5) = min(max(5, 0.707), 6.67) = 5 mm; Fine sends half, 5 × (1 − 1e-6) / 2 = 2.4999975, to
  // three figures down: 2.49 mm.
  assert.equal(f.sent.size, 2.49);
  assert.equal(f.answer.size, 2.49);
  // Fourier on Fine too: the heated end 400/k K above 20 °C (the straight line every mesh holds exactly).
  const rise = 0.04 / (K * 1e-4);
  assert.ok(Math.abs(f.answer.hottest - (20 + rise)) <= 0.005 * rise, `${f.answer.hottest}`);
  assert.match(f.summary, /\nMesh: Fine, from Check the mesh \(not the run you made\)\n/);
  const r = await rerunTestFile(fine.text, kernel);
  assert.deepEqual(failed(r), [], JSON.stringify(r.checks, null, 1));
  assert.equal(await kernel.call("body_count"), before);
  setHeatShown(null);
});

/** The made file changed by `change`, run again: the names of the checks that failed. */
async function brokenBy(change: (f: Record<string, any>) => void): Promise<string[]> {
  const f = JSON.parse(made.text);
  change(f);
  return failed(await rerunTestFile(JSON.stringify(f), kernel));
}

test("one thing broken at a time in the heat file: the re-run fails exactly the checks that catch it", async () => {
  setHeatShown(true);
  const before = await kernel.call("body_count");
  // A temperature in the answer moved a hair toward the middle (not the hottest or coldest, so the file still reads):
  // only the answer differs.
  assert.deepEqual(
    await brokenBy((f) => {
      const t: number[] = f.answer.temperature;
      const mid = (f.answer.hottest + f.answer.coldest) / 2;
      const i = t.findIndex((x) => x > f.answer.coldest + 1e-3 && x < f.answer.hottest - 1e-3);
      t[i] += (mid - t[i]) * 1e-3;
    }),
    ["same answer"],
  );
  // The hold sent at 21 °C, not the study's 20: the study no longer turns into it, the new answer differs, and the
  // file's coldest point (20 °C, where heat leaves) now lies 1 K under anything the test allows.
  assert.deepEqual(await brokenBy((f) => (f.sent.held[0].temperature = 21)), ["same test sent", "same answer", "file's temperatures within what the test allows"]);
  // The design's bar 41 long, not 40: a different exact part (its STEP and its sides' areas), so a different answer.
  assert.deepEqual(await brokenBy((f) => (f.project.workspaces.design.timeline.features[0].intent.parameters.width = 41)), ["same exact part (STEP)", "same faces", "same answer"]);
  // Another kernel's version: said, and nothing else.
  assert.deepEqual(await brokenBy((f) => (f.kernel.version = "0.0.1")), ["same kernel"]);
  // Aluminium's conductivity 1% under this build's, in the material and as sent (the file must agree with itself): said,
  // the study turns into a different test (this build's number), and the kernel's answer to the file's test differs.
  assert.deepEqual(
    await brokenBy((f) => {
      f.material.thermal.conductivity *= 0.99;
      f.sent.conductivity = f.material.thermal.conductivity;
    }),
    ["same material", "same test sent", "same answer"],
  );
  // The heater sent 1.1 W while the answer says 1 W went in: the file doesn't fit together, so it doesn't read at all.
  await assert.rejects(
    rerunTestFile(JSON.stringify({ ...JSON.parse(made.text), sent: { ...file.sent, heated: [{ faces: file.sent.heated![0].faces, power: 1.1 }] } }), kernel),
    /its answer doesn't check out: .*Heat 1 didn't get the power asked/,
  );
  assert.equal(await kernel.call("body_count"), before, "every rebuild freed");
  setHeatShown(null);
});

test("joined bodies: the file carries the joined part, worked by hand, and re-runs clean", async () => {
  setHeatShown(true);
  const before = await kernel.call("body_count");
  // Box 1 at x 0..20 and Box 2 at x 20..40: joined face to face, one 40 mm aluminium bar.
  const one = partDocument("box", 20, 10, 10);
  const two = insertPreset(one, "box", 20, 10, 10);
  const design = insertMove(two.doc, [`body:${two.id}`], { ...NO, x: 20 }).doc;
  const joined = await exportedHeatRun(design, true, async (g) => {
    await g.add("held", facesAt(g.mesh(), 0, 0));
    await g.choose("fieldset[data-kind=held] input[name=temperature]", "100");
    await g.add("cooler", facesAt(g.mesh(), 0, 40));
  });
  const f = readTestFile(joined.text);
  assert.ok(f.kind === "heat");
  // The joined part: 6 faces (the two bars' tops, bottoms and sides made one), its sides 40 × 10 = 400 mm².
  assert.deepEqual(f.part.faces.map((x) => Math.round(x.area * 1e6) / 1e6).sort((a, b) => a - b), [100, 100, 400, 400, 400, 400]);
  // By hand, in series: through the bar L/(k·A) = 0.04 / (k · 1e-4) K/W, then into still air 1/(h·A) = 1 / (5 · 1e-4) =
  // 2,000 K/W. Q = 80 K over their sum (about 0.03995 W for k = 167); the cooled end is Q · L/(k·A) under 100 °C.
  const bar = 0.04 / (K * 1e-4);
  const q = 80 / (bar + 1 / (5 * 1e-4));
  assert.ok(Math.abs(f.answer.supplied[0] - q) <= 0.005 * q, `${f.answer.supplied[0]} W against ${q} W`);
  assert.ok(Math.abs(f.answer.convected[0] - q) <= 0.005 * q, `${f.answer.convected[0]} W against ${q} W`);
  assert.ok(Math.abs(f.answer.coldest - (100 - q * bar)) <= 0.005 * q * bar, `${f.answer.coldest} against ${100 - q * bar}`);
  const r = await rerunTestFile(joined.text, kernel);
  assert.deepEqual(failed(r), [], JSON.stringify(r.checks, null, 1));
  assert.deepEqual(r.checks.map((c) => c.name), ["same kernel", "same material", "same exact part (STEP)", "same faces", "same test sent", "answer checks out", "same answer", "file's heat books balance", "file's temperatures within what the test allows"]);
  assert.equal(await kernel.call("body_count"), before, "the join, the run and the re-run free every body");
  setHeatShown(null);
});
