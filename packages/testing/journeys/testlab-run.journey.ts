// TestLab step T5b, Run on the real kernel: TestLab's page (happy-dom) on a project whose design is Design's own data,
// through Design's real lister, face finder and body lender, the kernel's own stress test. A steel bar 100 mm long,
// 10 × 10 mm across, held at its x = 0 end: pulled 1000 N along +X at the other end, then pushed 100 N down. Every
// answer is worked out by hand from beam theory in the comment beside it; a cylinder is refused in the kernel's words;
// every body the runs build is freed.

import { test } from "node:test";
import assert from "node:assert/strict";
import { ChangeNotes, DependencyGraph, emptyProject, materialLibrary, RepresentationRegistry, weakerWay, type AnalysisOverlay, type DisplayMesh, type ViewportPick, type WorkspaceContext } from "@fission/core";
import { changePreset, partDocument, registerDesign, syncGraph, type DesignDocument } from "@fission/design";
import { mountTestLabPage, readTestLab, RESULT_OVERLAY, setLoad } from "@fission/simulate";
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
  return { ctx, project, overlays, last, click, tap, choose, status, run, mesh: () => mesh!, colours: () => colours, data: () => readTestLab(project.workspaces.simulate) };
}

test("hand-worked: a steel bar pulled and bent, the kernel's answers against beam theory", async () => {
  const before = await kernel.call("body_count");
  const t = setUp(partDocument("box", 100, 10, 10));
  const page = mountTestLabPage(t.ctx);
  await page.ready;
  const m = t.mesh();
  const left = faceAt(m, 0, 0);
  const right = faceAt(m, 0, 100);
  byHand(t.ctx.properties);
  t.choose("material", "steel-a36");
  t.click("[data-testlab=pick-held]");
  await t.tap(left);
  t.click("[data-testlab=add-load]");
  await t.tap(right);
  t.click("[data-testlab=pick-load]");
  const s = t.data().studies[0];
  const r = setLoad(t.data(), s.id, s.loads[0].id, { amount: 1000, direction: "+x" });
  assert.ok("data" in r);
  t.project.workspaces.simulate = r.data;
  await t.run();
  assert.equal(t.status(), "");
  // A36: E = 29,000,000 psi = 199,948 MPa (6.894757 kPa a psi); yield 36,000 psi = 248.2 MPa.
  const steel = weakerWay(materialLibrary().get("steel-a36")!.mechanical!);
  const E = steel.stiffness / 1e6;
  const yieldMpa = steel.strength / 1e6;
  assert.ok(Math.abs(E - 199948) < 1);
  // Pulled: σ = F/A = 1000 N / 100 mm² = 10 MPa; δ = FL/(EA) = 1000 · 100 / (199,948 · 100) = 0.0050013 mm. The clamp
  // stops the held end narrowing (Poisson), which stiffens the bar a little near it: the end moves slightly less, by
  // under 1%, and the stress at the clamp's edges reads higher than 10 MPa: it has no top there, so the number is the
  // mesh's (10.8 at the kernel's own 5 mm, 13.7 at the 2.71 mm the app asks for), the careful side. That the rest of the
  // bar reads 10 is checked point by point in testlab-file.journey.ts.
  // The facts by label: Biggest bend, Biggest stress, and (H4q) Biggest pull when the pull sets the safety factor.
  const fact = (label: string) => {
    const dts = [...t.ctx.properties.querySelectorAll(".testlab-results-facts dt")];
    const dt = dts.filter((d) => d.textContent === label).at(-1);
    return dt?.nextElementSibling?.textContent ?? null;
  };
  const facts = () => [fact("Biggest bend")!, fact("Biggest stress")!];
  const delta = (1000 * 100) / (E * 100);
  const shownBend = Number(facts()[0].replace(" mm", ""));
  assert.ok(shownBend <= delta * 1.000001 && shownBend >= delta * 0.99, `bend ${shownBend} mm against ${delta} mm`);
  const stress = Number(facts()[1].split(" ")[0]);
  assert.ok(stress >= 10 && stress <= 15, `stress ${stress} MPa against 10 MPa`);
  // Safety factor: since kernel 0.33.102 the strength over the larger of the biggest von Mises stress and the largest
  // tension. Pulled along one line they would be equal (10 MPa); at the clamp's edges, where the held end can't narrow,
  // the bar is pulled three ways and the largest tension passes von Mises there (13.4 against
  // 10.8 MPa on a 5 mm mesh), so the factor is under 248.2 over the biggest stress, never over it, and still far above
  // 1: safe. Bounded below by the tension at the clamp edge at most half again the stress.
  assert.equal(t.last(".testlab-results-factor")!.getAttribute("data-band"), "safe");
  const factor = Number(t.last(".testlab-results-factor-value")!.textContent);
  assert.ok(factor <= (yieldMpa / stress) * 1.01 && factor >= yieldMpa / (1.5 * stress), `factor ${factor} against ${yieldMpa / stress}`);
  // H4q: the pull that sets the factor is shown, and the panel's numbers divide out: 248 MPa ÷ the pull shown = the
  // factor shown, to within the rounding of three figures (each figure is within half a unit of its last place).
  const pull = fact("Biggest pull");
  assert.ok(pull !== null, "the pull that sets the factor is shown");
  const sum = /^([\d.]+) MPa pulling the material apart, more than the biggest stress, so the safety factor is measured against it: 248 MPa ÷ ([\d.]+) MPa = ([\d.]+)$/.exec(pull);
  assert.ok(sum !== null && sum[1] === sum[2] && Number(sum[3]) === factor, pull);
  const pullShown = Number(sum[1]);
  assert.ok(pullShown > stress, `pull ${pullShown} over stress ${stress}`);
  assert.ok(Math.abs(248 / pullShown - factor) <= factor * 0.01, `248 / ${pullShown} against ${factor}`);
  assert.ok(t.overlays.has(RESULT_OVERLAY));
  assert.equal(t.colours()!.length, t.mesh().positions.length, "a colour for every vertex drawn");

  // Bent: 100 N down on the free end. Tip δ = FL³/(3EI), I = b h³/12 = 10 · 10³ / 12 = 833.33 mm⁴:
  // 100 · 100³ / (3 · 199,948 · 833.33) = 0.20005 mm; shear adds about (3/κ)(E/G)(h/L)²/4 of it, under 1% here.
  // Root stress M c / I = (100 · 100) · 5 / 833.33 = 60 MPa, a little higher right at the clamp's corners.
  const s2 = t.data().studies[0];
  const r2 = setLoad(t.data(), s2.id, s2.loads[0].id, { amount: 100, direction: "down" });
  assert.ok("data" in r2);
  t.project.workspaces.simulate = r2.data;
  await t.run();
  const tip = (100 * 100 ** 3) / (3 * E * ((10 * 10 ** 3) / 12));
  const bent = Number(facts()[0].replace(" mm", ""));
  assert.ok(bent >= tip && bent <= tip * 1.01, `tip ${bent} mm against ${tip} mm`);
  const root = Number(facts()[1].split(" ")[0]);
  assert.ok(root >= 60 * 0.99 && root <= 60 * 1.2, `root stress ${root} MPa against 60 MPa`);
  page.unmount();
  assert.equal(await kernel.call("body_count"), before, "every body the runs built is freed");
});

test("hand-worked: a 1 mm steel strip, thinner than the old default mesh size, bent against beam and plate theory", async () => {
  // 50 × 5 × 1 mm: its box diagonal √(2500 + 25 + 1) = 50.26 mm over 60 is 0.838 mm, more than the thickness over
  // 1.5 (0.667 mm), so the kernel meshes it at 0.667 mm, 1.5 sizes through the thickness (kernel 0.33.81; before it,
  // plates like this were meshed coarser than they were thick and came back slowly or refused).
  const before = await kernel.call("body_count");
  const t = setUp(partDocument("box", 50, 5, 1));
  const page = mountTestLabPage(t.ctx);
  await page.ready;
  const m = t.mesh();
  byHand(t.ctx.properties);
  t.choose("material", "steel-a36");
  t.click("[data-testlab=pick-held]");
  await t.tap(faceAt(m, 0, 0));
  t.click("[data-testlab=add-load]");
  await t.tap(faceAt(m, 0, 50));
  t.click("[data-testlab=pick-load]");
  const s = t.data().studies[0];
  const r = setLoad(t.data(), s.id, s.loads[0].id, { amount: 1, direction: "down" });
  assert.ok("data" in r);
  t.project.workspaces.simulate = r.data;
  await t.run();
  assert.equal(t.status(), "");
  const E = weakerWay(materialLibrary().get("steel-a36")!.mechanical!).stiffness / 1e6; // 199,948 MPa
  const facts = ((root: ParentNode) => {
    // Biggest bend and Biggest stress by label: a Biggest pull line follows them when the pull sets the factor (H4q).
    const dts = [...root.querySelectorAll(".testlab-results-facts dt")];
    const of = (label: string) => dts.filter((d) => d.textContent === label).at(-1)?.nextElementSibling?.textContent ?? "";
    return [of("Biggest bend"), of("Biggest stress")];
  })(t.ctx.properties);
  // 1 N down on the free end. Beam: I = b t³/12 = 5 · 1³ / 12 = 0.41667 mm⁴, tip δ = F L³/(3 E I)
  // = 1 · 50³ / (3 · 199,948 · 0.41667) = 0.50013 mm. A strip 5 thicknesses wide is part way to a plate, which
  // can't curl sideways and is stiffer by 1/(1 − ν²) (ν = 0.26 for A36: δ × 0.9324 = 0.46632 mm); shear adds
  // (t/L)² of it, 0.04%. So the tip lies between 0.4663 and 0.5003 mm, give or take 1% for the mesh.
  const beam = (1 * 50 ** 3) / (3 * E * ((5 * 1 ** 3) / 12));
  const nu = materialLibrary().get("steel-a36")!.mechanical!.poissonsRatio;
  const plate = beam * (1 - nu ** 2);
  const tip = Number(facts[0].replace(" mm", ""));
  assert.ok(tip >= plate * 0.99 && tip <= beam * 1.0004 * 1.01, `tip ${tip} mm between ${plate} and ${beam} mm`);
  // Root stress M c / I = (1 · 50) · 0.5 / 0.41667 = 60 MPa (6 F L / (b t²), the same in a plate), a little higher at
  // the clamp's corners.
  const root = Number(facts[1].split(" ")[0]);
  assert.ok(root >= 60 * 0.99 && root <= 60 * 1.25, `root stress ${root} MPa against 60 MPa`);
  page.unmount();
  assert.equal(await kernel.call("body_count"), before, "every body the run built is freed");
});

test("a cylinder is refused in the kernel's words, nothing shown", async () => {
  const before = await kernel.call("body_count");
  const t = setUp(changePreset(partDocument("box", 10, 10, 10), "feature-1", "cylinder", 10, 10, 20));
  const page = mountTestLabPage(t.ctx);
  await page.ready;
  byHand(t.ctx.properties);
  t.choose("material", "pla");
  t.click("[data-testlab=pick-held]");
  await t.tap(faceAt(t.mesh(), 2, 0));
  t.click("[data-testlab=add-load]");
  await t.tap(faceAt(t.mesh(), 2, 20));
  t.click("[data-testlab=pick-load]");
  await t.run();
  assert.equal(t.status(), "Not run: TestLab can mesh only flat-faced bodies so far; curved faces come next.");
  assert.equal(t.last(".testlab-results"), null);
  page.unmount();
  assert.equal(await kernel.call("body_count"), before);
});
