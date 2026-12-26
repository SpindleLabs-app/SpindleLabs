// TestLab step H5a, the probe on the real kernel: TestLab's page (happy-dom) on a project whose design is Design's own
// data, through Design's real lister, face finder and body lender, the kernel's own stress test (as
// testlab-run.journey.ts). A steel bar 100 mm long, 10 × 10 mm across, held at its x = 0 end, pushed 100 N down at the
// other: a tap on the top face half-way along reads the stress there, against beam theory worked by hand beside it;
// a tap by the held end says it is near a sharp spot; the bend read at the tip against FL³/(3EI).

import { test } from "node:test";
import assert from "node:assert/strict";
import { ChangeNotes, DependencyGraph, emptyProject, materialLibrary, RepresentationRegistry, weakerWay, type AnalysisOverlay, type DisplayMesh, type ViewPin, type ViewportPick, type WorkspaceContext } from "@fission/core";
import { changePreset, partDocument, registerDesign, syncGraph, type DesignDocument } from "@fission/design";
import { mountTestLabPage, readTestLab, setLoad } from "@fission/simulate";
import { nodeKernel } from "../src/node-kernel.ts";
import { quietHistory } from "../../../workspaces/simulate/test/quiet-history.ts";
import { byHand } from "../../../workspaces/simulate/test/by-hand.ts";

const { Window } = await import("happy-dom");
const kernel = nodeKernel();
const settle = async (until: () => boolean) => {
  for (let i = 0; i < 2000 && !until(); i++) await new Promise((r) => setTimeout(r, 1));
};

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
    element: el(), // the view's element: TestLab's picking hint goes in it (T5c5a)
    onPick: null as ((p: ViewportPick) => void) | null,
    showBody: (m: DisplayMesh) => void (mesh = m),
    showColourMap: (c: readonly number[] | null) => void (colours = c),
    pins: [] as ViewPin[],
    showPins: (p: readonly ViewPin[]) => void (viewport.pins = [...p]),
    fit: () => null,
    setOverlay: (o: AnalysisOverlay) => void overlays.set(o.id, o),
    clearOverlay: (id: string) => void overlays.delete(id),
  };
  const ctx = { project, projectChanged: () => {}, graph, changeNotes: notes, history: quietHistory(), toolbar: el(), browser: el(), properties: el(), viewport, representations: registry, kernel } as unknown as WorkspaceContext;
  const last = (sel: string) => [...ctx.properties.querySelectorAll<HTMLElement>(sel)].at(-1) ?? null;
  const click = (sel: string) => last(sel)!.click();
  const tap = async (face: number) => {
    viewport.onPick!({ face, shift: false });
    await settle(() => false);
  };
  const choose = (name: string, value: string) => {
    const s = last(`select[name=${name}]`) as HTMLSelectElement;
    s.value = value;
    s.dispatchEvent(new (doc.defaultView as unknown as typeof globalThis).Event("change"));
  };
  const status = () => last(".testlab-page-status")!.textContent!;
  /** Run pressed, waited on until the panel shows a result or says why not. */
  const run = async () => {
    click("[data-testlab=run]");
    await settle(() => last("[data-testlab=cancel]") !== null || status() !== "");
    await settle(() => last("[data-testlab=cancel]") === null);
  };
  return { ctx, viewport, project, overlays, last, click, tap, choose, status, run, mesh: () => mesh!, colours: () => colours, data: () => readTestLab(project.workspaces.simulate) };
}

test("hand-worked: the probe on a bent steel bar reads beam theory's stress half-way along, near a sharp spot by the clamp, and the tip's bend", async () => {
  const before = await kernel.call("body_count");
  const t = setUp(partDocument("box", 100, 10, 10));
  const page = mountTestLabPage(t.ctx);
  await page.ready;
  const m = t.mesh();
  byHand(t.ctx.properties);
  t.choose("material", "steel-a36");
  t.click("[data-testlab=pick-held]");
  await t.tap(faceAt(m, 0, 0));
  t.click("[data-testlab=add-load]");
  await t.tap(faceAt(m, 0, 100));
  t.click("[data-testlab=pick-load]");
  const s = t.data().studies[0];
  const r = setLoad(t.data(), s.id, s.loads[0].id, { amount: 100, direction: "down" });
  assert.ok("data" in r);
  t.project.workspaces.simulate = r.data;
  await t.run();
  assert.equal(t.status(), "");
  const probe = async (hit: [number, number, number]) => {
    t.viewport.onPick!({ face: 0, shift: false, hit });
    await settle(() => false);
  };
  const reading = (k: number) => t.viewport.pins[k].element.querySelector(".testlab-probe-value")!.textContent!;
  const near = (k: number) => t.viewport.pins[k].element.classList.contains("testlab-probe-near");
  // Half-way along the top face (x = 50, z = 10): the bending moment there is M = F (L − x) = 100 · 50 = 5,000 N·mm,
  // I = b h³/12 = 10 · 10³/12 = 833.33 mm⁴, c = 5 mm, so σ = M c / I = 5,000 · 5 / 833.33 = 30.0 MPa, pulling along
  // the bar; the shear is 0 at the top face, so von Mises there is 30 MPa too. The tap is at the bar as it is; the view
  // draws it bent, and the probe reads the nearest point of the drawn top, a fraction of a millimetre from x = 50.
  await probe([50, 5, 10]);
  const mid = Number(reading(0).replace(" MPa", ""));
  // Measured on kernel 0.33.102's Normal mesh (10 mm elements, one across the bar): 30.1 MPa, 0.3% over beam theory;
  // H4i's Check the mesh found this cantilever settled within 0.4% Normal to Fine. Allowed: 3% either way (a 0.1 mm
  // slip of the tap along the bar moves M by 0.2%, and the mesher may lay its points differently in a later kernel).
  assert.ok(Math.abs(mid - 30) <= 0.9, `the probe reads ${mid} MPa half-way along, beam theory 30 MPa`);
  assert.equal(near(0), false, "50 mm from the clamp is many elements away from it");
  // By the clamp (x = 2, on the top face): within one element of the held face, so it says so.
  await probe([2, 5, 10]);
  assert.equal(near(1), true, "2 mm from the held end is within one 10 mm element of it");
  // Coloured by bend, the tip's top corner reads the tip's bend: FL³/(3EI) = 100 · 100³ / (3 · 199,948 · 833.33)
  // = 0.20005 mm, shear adding under 1%. The drawn tip is moved down by the drawn scale, so the tap at the bar's tip
  // corner as it is finds the nearest drawn point: the drawn end face's top, the same corner.
  t.click("[data-testlab-by=bend]");
  await settle(() => false);
  await probe([100, 5, 10]);
  const tipBend = Number(reading(2).replace(" mm", ""));
  const tip = (100 * 100 ** 3) / (3 * 199948 * ((10 * 10 ** 3) / 12));
  // Measured: 0.199 mm (shown to three figures), 0.5% under; the shear's extra and the drawn surface's chord keep it
  // within 1% under and 2% over.
  assert.ok(tipBend >= tip * 0.99 && tipBend <= tip * 1.02, `the probe reads ${tipBend} mm at the tip, beam theory ${tip} mm`);
  page.unmount();
  assert.deepEqual(t.viewport.pins, [], "unmounting takes the labels off the view");
  assert.equal(await kernel.call("body_count"), before, "every body the run built is freed");
});
