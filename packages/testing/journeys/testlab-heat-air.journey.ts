// TestLab H5b, "Cool every other face" on the real kernel: a 20 × 20 × 5 mm plate held at 100 °C on its bottom, every
// other face in still air at 20 °C, made the way a person makes it (Heat, the material, Add a hold, the bottom tapped,
// Cool every other face, Run) through Design's own lister, face finder and lender. The watts the hold puts in are
// checked by hand against the plate formula in the comments: an aluminium plate is all but one temperature (its Biot
// number h·t/k is about 1.5e-4), so the five faces lose h·A·ΔT; a PLA plate is bounded below by the plate with
// insulated sides (1-D conduction in series with the film, exact) and above by the whole plate at 100 °C (the maximum
// principle), and matched against an independent finite-difference model of the same plate written here (cells of
// 1 and 0.5 mm, Richardson's extrapolation to no cell size). Then a design edit (the plate made taller) is followed
// with nothing re-picked, and matched again. Helpers as testlab-heat-run.journey.ts.

import { test } from "node:test";
import assert from "node:assert/strict";
import { ChangeNotes, DependencyGraph, emptyProject, materialLibrary, RepresentationRegistry, type AnalysisOverlay, type DisplayMesh, type ViewportPick, type WorkspaceContext } from "@fission/core";
import { changePreset, partDocument, registerDesign, syncGraph, type DesignDocument } from "@fission/design";
import { mountTestLabPage, readTestLab, setHeatShown } from "@fission/simulate";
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
  return { ctx, project, graph, notes, overlays, last, click, tap, choose, status, run, card, extreme, mesh: () => mesh!, colours: () => colours, data: () => readTestLab(project.workspaces.simulate) };
}

/** A number of watts out of the card's words ("puts 13.4 W in"). */
const wattsIn = (words: string): number => Number(/(\d[\d,.]*) W/.exec(words.split(": ").at(-1)!)![1].replaceAll(",", ""));

/** The plate set up as a person would: material, the bottom held at 100 °C, every other face in still air at 20 °C. */
async function airAllRound(t: ReturnType<typeof setUp>, material: string) {
  await t.click("[data-testlab=kind-heat]");
  const m = t.mesh();
  byHand(t.ctx.properties);
  await t.choose("select[name=heat-material]", material);
  await t.click("[data-testlab=add-held]");
  await t.tap(faceAt(m, 2, 0));
  await t.choose("fieldset[data-kind=held] input[name=temperature]", "100");
  await t.click("[data-testlab=pick-heat][aria-pressed=true]");
  await t.click("[data-testlab=add-others]");
  const s = t.data().studies.find((x) => x.kind === "heat")!;
  assert.ok(s.kind === "heat");
  assert.deepEqual(s.cooled.map((c) => [c.others, c.faces.length, c.fluid, c.temperature]), [[true, 0, "still-air", 20]]);
  assert.match(t.last("fieldset[data-others=true]")!.textContent!, /on every other face \(5 now\)/);
}

/**
 * The simple model: a w × w × height mm plate (k in W/(m·K)) cut into cubes `cell` mm wide, each cube one temperature
 * at its centre; heat flows between neighbours through k·A/d, into the bottom from 100 °C through half a cube, and from
 * every other face to the 20 °C air through half a cube in series with the film 1/(h·A). Solved by conjugate gradients
 * to 1e-12; returns the watts in through the bottom. Nothing here is shared with the kernel's mesh or solver.
 */
function plateModel(k: number, height: number, cell: number, w = 20): number {
  const d = cell * 1e-3;
  const nx = Math.round(w / cell);
  const nz = Math.round(height / cell);
  const n = nx * nx * nz;
  const at = (i: number, j: number, l: number) => (i * nx + j) * nz + l;
  const g = k * d; // k·d²/d between neighbours
  const toHold = (k * d * d) / (d / 2);
  const toAir = 1 / (d / 2 / (k * d * d) + 1 / (h * d * d));
  const diag = new Float64Array(n);
  const b = new Float64Array(n);
  for (let i = 0; i < nx; i++)
    for (let j = 0; j < nx; j++)
      for (let l = 0; l < nz; l++) {
        const p = at(i, j, l);
        const sides = [i > 0, i < nx - 1, j > 0, j < nx - 1].filter((x) => x).length;
        diag[p] += g * (sides + (l > 0 ? 1 : 0) + (l < nz - 1 ? 1 : 0)) + toAir * (4 - sides + (l === nz - 1 ? 1 : 0));
        b[p] += 20 * toAir * (4 - sides + (l === nz - 1 ? 1 : 0));
        if (l === 0) {
          diag[p] += toHold;
          b[p] += 100 * toHold;
        }
      }
  const times = (x: Float64Array, out: Float64Array) => {
    for (let i = 0; i < nx; i++)
      for (let j = 0; j < nx; j++)
        for (let l = 0; l < nz; l++) {
          const p = at(i, j, l);
          let s = diag[p] * x[p];
          if (i > 0) s -= g * x[at(i - 1, j, l)];
          if (i < nx - 1) s -= g * x[at(i + 1, j, l)];
          if (j > 0) s -= g * x[at(i, j - 1, l)];
          if (j < nx - 1) s -= g * x[at(i, j + 1, l)];
          if (l > 0) s -= g * x[p - 1];
          if (l < nz - 1) s -= g * x[p + 1];
          out[p] = s;
        }
  };
  const T = new Float64Array(n).fill(60);
  const r = new Float64Array(n);
  times(T, r);
  for (let p = 0; p < n; p++) r[p] = b[p] - r[p];
  const dir = Float64Array.from(r);
  const Ad = new Float64Array(n);
  const dot = (x: Float64Array, y: Float64Array) => x.reduce((s, v, i) => s + v * y[i], 0);
  let rr = dot(r, r);
  const stop = 1e-24 * dot(b, b);
  for (let it = 0; it < 10 * n && rr > stop; it++) {
    times(dir, Ad);
    const a = rr / dot(dir, Ad);
    for (let p = 0; p < n; p++) {
      T[p] += a * dir[p];
      r[p] -= a * Ad[p];
    }
    const next = dot(r, r);
    for (let p = 0; p < n; p++) dir[p] = r[p] + (next / rr) * dir[p];
    rr = next;
  }
  let q = 0;
  for (let i = 0; i < nx; i++) for (let j = 0; j < nx; j++) q += toHold * (100 - T[at(i, j, 0)]);
  return q;
}

/** The model at 1 and 0.5 mm cells, extrapolated to no cell size (its error falls as the cell squared). */
function plateFormula(k: number, height: number): { coarse: number; fine: number; limit: number } {
  const coarse = plateModel(k, height, 1);
  const fine = plateModel(k, height, 0.5);
  return { coarse, fine, limit: fine + (fine - coarse) / 3 };
}

const h = 5; // still air, W/(m²·K)
const dT = 100 - 20; // K
const A = (20 * 20 + 4 * 20 * 5) * 1e-6; // the top 400 mm² and four 100 mm² sides: 800 mm² = 8e-4 m²

test("hand-worked: an aluminium plate held at 100 °C with every other face in still air loses h·A·ΔT = 0.32 W", async () => {
  setHeatShown(true);
  const before = await kernel.call("body_count");
  const t = setUp(partDocument("box", 20, 20, 5));
  const page = mountTestLabPage(t.ctx);
  await page.ready;
  await airAllRound(t, "aluminium-6061");
  await t.run();
  assert.ok(!t.status().includes("Not run"), t.status());
  const k = conductivity("aluminium-6061");
  // Biot number h·t/k = 5 · 0.005 / 167 = 1.5e-4: the plate is one temperature to 0.02 %. Every face then loses
  // h·A·ΔT = 5 · 8e-4 · 80 = 0.32 W, an upper bound by the maximum principle (nothing is hotter than 100 °C). Through
  // the plate in series, the 5 mm of aluminium over the 400 mm² bottom adds t/(k·A) = 0.005 / (167 · 4e-4) = 0.075 K/W
  // to the film's 1/(h·A) = 250 K/W: 80 / 250.075 = 0.31990 W, a hair under. The kernel's watts lie between.
  const upper = h * A * dT;
  const series = dT / (1 / (h * A) + 0.005 / (k * 4e-4));
  assert.ok(Math.abs(upper - 0.32) < 1e-12 && Math.abs(series - 0.3199) < 1e-4);
  const q = wattsIn(t.card().get("Hold 1")!);
  assert.ok(q <= upper * (1 + 1e-3) && q >= series * (1 - 1e-3), `${q} W between ${series} and ${upper}`);
  // Hottest the hold's 100 °C; the coldest within the plate's tiny drop: above 100 − 0.32 W · 0.075 K/W ≈ 99.98 °C.
  assert.equal(t.extreme("hottest"), "100 °C");
  const coldest = Number(t.extreme("coldest").replace(" °C", ""));
  assert.ok(coldest > 99.9 && coldest <= 100, `coldest ${coldest}`);
  page.unmount();
  assert.equal(await kernel.call("body_count"), before, "every body the run built is freed");
  setHeatShown(null);
});

test("hand-worked: a PLA plate, bounded by the 1-D plate and the plate at 100 °C, near the plate formula; a taller plate followed", async () => {
  setHeatShown(true);
  const before = await kernel.call("body_count");
  const t = setUp(partDocument("box", 20, 20, 5));
  const page = mountTestLabPage(t.ctx);
  await page.ready;
  await airAllRound(t, "pla");
  await t.run();
  assert.ok(!t.status().includes("Not run"), t.status());
  const k = conductivity("pla");
  // Insulated sides would make it 1-D: the top loses ΔT / (t/k + 1/h) per m² = 80 / (0.005/0.182 + 1/5)
  // = 80 / 0.22747 = 351.7 W/m², over 4e-4 m²: 0.1407 W. Cooling the sides too can only draw more out of the hold
  // (more sinks, lower temperatures inside, a steeper fall at the held face), and nothing is above 100 °C, so the
  // watts lie between 0.1407 and h·A·ΔT = 0.32 W.
  const perArea = dT / (0.005 / k + 1 / h);
  const lower = perArea * 4e-4;
  assert.ok(Math.abs(lower - 0.14068) < 1e-4);
  // The simple model of the same plate (plateModel): 0.27015 W at 1 mm cells, 0.27050 W at 0.5 mm, so about 0.2706 W
  // with no cells (Richardson); the two cell sizes agree to 0.2 %, so the model has settled. The card shows three
  // figures (0.271 W): it must agree within 1 %, and lie inside the exact bounds.
  const model = plateFormula(k, 5);
  assert.ok(Math.abs(model.fine - model.coarse) / model.fine < 0.005 && model.limit > lower && model.limit < h * A * dT, JSON.stringify(model));
  const q = wattsIn(t.card().get("Hold 1")!);
  assert.ok(q > lower && q < h * A * dT, `${q} W inside the bounds`);
  assert.ok(Math.abs(q - model.limit) / model.limit < 0.01, `${q} W within 1 % of the model's ${model.limit} W`);
  // The 1-D top would be 20 + 351.7/5 = 90.34 °C; with the sides cooled too, the top's corners are cooler still.
  const top = 20 + perArea / h;
  // The coldest point, a top corner: below the 1-D top's 90.34 °C (the sides cool it too), above the air's 20 °C.
  const coldest = Number(t.extreme("coldest").replace(" °C", ""));
  assert.ok(coldest > 20 && coldest < top, `coldest ${coldest}`);

  // The design edited: the plate 10 mm tall. Nothing is picked again: every other face is still the five, with sides
  // twice as tall, so it loses more.
  const design = t.project.workspaces.design as DesignDocument;
  const taller = changePreset(design, design.timeline.features[0].id, "box", 20, 20, 10);
  t.project.workspaces.design = taller;
  syncGraph(t.graph, taller, design, t.notes); // as Design does after an edit
  page.sleep?.();
  page.wake?.();
  await settle(() => false);
  assert.ok(!/lost/.test(t.status()), t.status());
  assert.match(t.last("fieldset[data-others=true]")!.textContent!, /on every other face \(5 now\)/);
  await t.run();
  assert.ok(!t.status().includes("Not run"), t.status());
  const q2 = wattsIn(t.card().get("Hold 1")!);
  assert.ok(q2 > q && q2 < h * (20 * 20 + 4 * 20 * 10) * 1e-6 * dT, `taller: ${q2} W, more than ${q} W, under the plate at 100 °C`);
  const model2 = plateFormula(k, 10); // about 0.338 W
  assert.ok(Math.abs(q2 - model2.limit) / model2.limit < 0.01, `taller: ${q2} W within 1 % of the model's ${model2.limit} W`);
  page.unmount();
  assert.equal(await kernel.call("body_count"), before);
  setHeatShown(null);
});
