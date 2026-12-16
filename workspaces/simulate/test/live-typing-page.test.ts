// Live while typing in TestLab (Ben's live-preview rule, 16 Dec 2026; @fission/ui live-typing.ts): a load's amount and
// angles and a heat group's numbers are drawn in the view (and said in their words) at each pause in typing, nothing
// stored until Enter or leaving the box, which stores one undo step as before. Also T4: a load's arrow is as long as its
// force says (load-arrows.ts arrowShare). A stand-in Design as page.test.ts's; the browser: apps/fission/e2e/live-typing.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ChangeNotes, DependencyGraph, emptyProject, RepresentationRegistry, type AimArrow, type AimPointer, type AnalysisOverlay, type BodyReference, type DisplayMesh, type FaceFound, type FaceReference, type StableId, type ViewportPick, type WorkspaceContext } from "@fission/core";
import { arrowShare, ARROW_SHARE, ARROW_SHARE_MAX, ARROW_SHARE_MIN, loadArrows } from "../src/load-arrows.ts";
import { heatGroupOverlay, loadOverlay, mountTestLabPage, readTestLab, setHeatShown, type HeatStudy } from "../src/index.ts";
import type { Load, Study } from "../src/study.ts";

const { Window } = await import("happy-dom");

const ref = (id: string): FaceReference => ({ kind: "face", id: id as StableId });
const NAMES = ["top", "bottom", "front", "back"];

/** Face i is one triangle (i,0,0) (i+1,0,0) (i,1,0): area 0.5 mm², normal +z; the part's box diagonal is √17 mm. */
function bodyMesh(n: number): DisplayMesh {
  const positions: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i < n; i++) {
    positions.push(i, 0, 0, i + 1, 0, 0, i, 1, 0);
    indices.push(3 * i, 3 * i + 1, 3 * i + 2);
  }
  return { positions, normals: positions.map(() => 0), indices, triangle_faces: Array.from({ length: n }, (_, i) => i), edge_lines: [], edge_line_edges: [] };
}
const SIZE = Math.sqrt(17);

function context() {
  const window = new Window();
  const doc = window.document as unknown as Document;
  const el = () => doc.createElement("div") as unknown as HTMLElement;
  const overlays = new Map<string, AnalysisOverlay>();
  const coloured: (readonly number[] | null)[] = [];
  const viewport = {
    element: el(),
    showSelection: () => {},
    onPick: null as ((p: ViewportPick) => void) | null,
    showBody: () => {},
    showColourMap: (c: readonly number[] | null) => void coloured.push(c),
    showPins: () => {},
    aims: { arrows: [] as AimArrow[], onAim: null as ((p: AimPointer) => void) | null },
    showAimArrows: (arrows: readonly AimArrow[], onAim: ((p: AimPointer) => void) | null) => void (viewport.aims = { arrows: [...arrows], onAim }),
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
      return i >= 0 ? { status: "found", face: i } : { status: "gone", why: "gone" };
    });
    return { mesh: bodyMesh(NAMES.length), faces, labels: NAMES.map((n) => `${n[0].toUpperCase()}${n.slice(1)} face`), found, inputs: ["feature-1"] };
  });
  const graph = new DependencyGraph();
  graph.set({ id: "feature-1", label: "Box 1", workspace: "design", cost: "cheap" });
  const steps: string[] = [];
  const project = emptyProject();
  const kernel = { call: async (op: string) => Promise.reject(new Error(`unexpected kernel call ${op}`)), onTestProgress: () => () => {}, stopTesting: () => false };
  const ctx = { project, projectChanged: (label?: string) => void steps.push(label ?? "Edit"), graph, changeNotes: new ChangeNotes(), toolbar: el(), browser: el(), properties: el(), viewport, representations: registry, kernel } as unknown as WorkspaceContext;
  const q = <T extends HTMLElement = HTMLElement>(sel: string) => ctx.properties.querySelector(sel) as T;
  const settle = async () => {
    for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r)); // not setTimeout: the tests mock that clock
  };
  const click = async (sel: string) => {
    q<HTMLButtonElement>(sel).click();
    await settle();
  };
  const tap = async (face: number) => {
    viewport.onPick!({ face, shift: false });
    await settle();
  };
  const Ev = window.Event as unknown as typeof Event;
  /** A keystroke in the box at `sel`, then a pause of `ms` on the test's clock. */
  const key = (clock: { tick(ms: number): void }, sel: string, v: string, ms = 200) => {
    const box = q<HTMLInputElement>(sel);
    box.value = v;
    box.dispatchEvent(new Ev("input"));
    clock.tick(ms);
  };
  const fire = (sel: string, name: "change" | "blur") => q(sel).dispatchEvent(new Ev(name));
  return { ctx, viewport, overlays, coloured, steps, q, click, tap, key, fire, settle, data: () => readTestLab(project.workspaces.simulate) };
}

type C = ReturnType<typeof context>;
const AMOUNT = "fieldset.testlab-page-load input[name=amount]";
const stress = (c: C) => c.data().studies[0] as Study;
const shaft = (c: C, load: Load) => c.overlays.get(loadOverlay(load.id))!.places![0] as { from: number[]; to: number[] };
const length = (s: { from: number[]; to: number[] }) => Math.hypot(...s.to.map((x, k) => x - s.from[k]));
const near = (a: number, b: number, what: string) => assert.ok(Math.abs(a - b) < 1e-9, `${what}: ${a} vs ${b}`);

/** One body, a load on its top face (10 N "into" when added). */
async function withLoad() {
  const c = context();
  const page = mountTestLabPage(c.ctx);
  await page.ready;
  await c.click("[data-testlab=add-load]");
  await c.tap(0);
  await c.click("[data-testlab=pick-load]"); // done picking: the view draws the arrows
  return { c, page };
}

test("T4 by hand: an arrow's share of the part is 0.2 at 100 N and 0.075 longer each tenfold, 0.05 to 0.5", () => {
  near(arrowShare(100), ARROW_SHARE, "100 N");
  near(arrowShare(1), 0.05, "1 N: 0.2 − 2 × 0.075");
  near(arrowShare(10), 0.125, "10 N");
  near(arrowShare(1000), 0.275, "1 kN");
  near(arrowShare(1_000_000), 0.5, "1,000,000 N, the cap: 0.2 + 4 × 0.075");
  near(arrowShare(0.5), ARROW_SHARE_MIN, "below 1 N, the shortest");
  near(arrowShare(5e6), ARROW_SHARE_MAX, "a pressure's total past the cap, the longest");
  for (const bad of [0, -1, NaN, null]) near(arrowShare(bad), ARROW_SHARE_MIN, String(bad));
});

test("T4 seeded: a bigger force is never drawn shorter, and between 1 N and 1,000,000 N always longer (500 pairs)", () => {
  let a = 7;
  const r = () => ((a = (a * 1103515245 + 12345) >>> 0) / 4294967296);
  for (let i = 0; i < 500; i++) {
    const f = 10 ** (r() * 8 - 1);
    const g = f * (1 + r() * 3);
    assert.ok(arrowShare(g) >= arrowShare(f), `${f} N vs ${g} N`);
    if (f >= 1 && g <= 1e6) assert.ok(arrowShare(g) > arrowShare(f), `${f} N vs ${g} N`);
  }
});

test("T4: a pressure's arrow is as long as its whole force (kPa × area × 0.001 N), on each face alike", () => {
  const mesh = bodyMesh(4);
  const now = { mesh, found: new Map<string, FaceFound>() };
  const pressure = (amount: number): Load => ({ id: "load-1", faces: [], amount, unit: "kPa", direction: "into" });
  // Two faces of 0.5 mm²: 100,000 kPa × 1 mm² × 0.001 = 100 N, so 0.2 of √17 each.
  const lines = loadArrows(pressure(100_000), [0, 1], now, "Load 1");
  assert.equal(lines.length, 6);
  near(length(lines[0] as { from: number[]; to: number[] }), 0.2 * SIZE, "face 1");
  near(length(lines[3] as { from: number[]; to: number[] }), 0.2 * SIZE, "face 2");
  // On one face it is half the force, 50 N: 0.2 + 0.075 × log10(0.5).
  near(length(loadArrows(pressure(100_000), [0], now, "Load 1")[0] as { from: number[]; to: number[] }), (0.2 + 0.075 * Math.log10(0.5)) * SIZE, "one face");
});

test("hand-worked: Load 1's amount typed 1, 1000 grows its arrow as typed, nothing stored; Enter stores 1000 as one step", async (t) => {
  const { c, page } = await withLoad();
  const id = stress(c).loads[0].id;
  near(length(shaft(c, stress(c).loads[0])), 0.125 * SIZE, "10 N as added");
  const steps = c.steps.length;
  t.mock.timers.enable({ apis: ["setTimeout"] });
  c.key(t.mock.timers, AMOUNT, "1");
  near(length(shaft(c, { ...stress(c).loads[0], id })), 0.05 * SIZE, "1 N typed");
  c.key(t.mock.timers, AMOUNT, "1000");
  near(length(shaft(c, { ...stress(c).loads[0], id })), 0.275 * SIZE, "1,000 N typed");
  assert.equal(stress(c).loads[0].amount, 10, "nothing stored while typing");
  assert.equal(c.steps.length, steps);
  assert.match(c.q("fieldset.testlab-page-load .testlab-page-words").textContent!, /^1,000 N/, "its words say the amount typed");
  assert.match(c.q("fieldset.testlab-page-load .testlab-aim-size > summary").textContent!, /How big is that\?/);
  assert.equal(c.overlays.get(loadOverlay(id))!.detail!.startsWith("1,000 N"), true, "the view's legend too");
  c.fire(AMOUNT, "change");
  assert.equal(stress(c).loads[0].amount, 1000);
  assert.deepEqual(c.steps.slice(steps), ["Change Load 1"]);
  near(length(shaft(c, stress(c).loads[0])), 0.275 * SIZE, "stored");
  page.unmount();
});

test("an amount that can't be a load says why, and the view keeps the stored load; leaving without Enter puts it all back", async (t) => {
  const { c, page } = await withLoad();
  const load = stress(c).loads[0];
  t.mock.timers.enable({ apis: ["setTimeout"] });
  c.key(t.mock.timers, AMOUNT, "500");
  near(length(shaft(c, load)), arrowShare(500) * SIZE, "500 N");
  c.key(t.mock.timers, AMOUNT, "0");
  assert.equal(c.q("fieldset.testlab-page-load .testlab-page-words").textContent, "A load must be more than 0: to push the other way, change its direction.");
  near(length(shaft(c, load)), 0.125 * SIZE, "back to the stored 10 N");
  c.key(t.mock.timers, AMOUNT, "500");
  // Typed back to what it was when the box was entered: no change event, only blur.
  c.q<HTMLInputElement>(AMOUNT).value = "10";
  c.fire(AMOUNT, "blur");
  near(length(shaft(c, load)), 0.125 * SIZE, "the stored load");
  assert.match(c.q("fieldset.testlab-page-load .testlab-page-words").textContent!, /^10 N/);
  assert.equal(stress(c).loads[0].amount, 10);
  page.unmount();
});

test("an angle typed turns the load's arrow as typed (0° then 90° from +X), stored on Enter only", async (t) => {
  const { c, page } = await withLoad();
  const dir = c.q<HTMLSelectElement>("fieldset.testlab-page-load select[name=direction]");
  dir.value = "angle";
  dir.dispatchEvent(new (c.ctx.properties.ownerDocument.defaultView as unknown as typeof globalThis).Event("change"));
  await c.settle();
  const load = () => stress(c).loads[0];
  const around = "fieldset.testlab-page-load input[name=around]";
  const up = "fieldset.testlab-page-load input[name=up]";
  t.mock.timers.enable({ apis: ["setTimeout"] });
  // Each box previews over the stored aim: Up is entered first (as Tab to the next box would), then Around typed.
  c.key(t.mock.timers, up, "0");
  c.fire(up, "change");
  await c.settle();
  const steps = c.steps.length;
  c.key(t.mock.timers, around, "0");
  // Along +X: the face's normal is +z, so the push along +x starts at the face (not onto it): from the foot, out along x.
  let s = shaft(c, load());
  near(s.to[0] - s.from[0], 0.125 * SIZE, "along +x");
  near(s.to[1] - s.from[1], 0, "no y");
  c.key(t.mock.timers, around, "90");
  s = shaft(c, load());
  near(s.to[1] - s.from[1], 0.125 * SIZE, "along +y");
  near(s.to[0] - s.from[0], 0, "no x");
  assert.equal(c.q("fieldset.testlab-page-load .testlab-aim-words").textContent!.startsWith("Pushes"), true);
  assert.equal(c.steps.length, steps, "nothing stored while typing");
  c.fire(around, "change");
  const d = load().direction as { kind: string; around: number; up: number };
  assert.deepEqual([d.kind, d.around, d.up], ["angle", 90, 0]);
  page.unmount();
});

/** mulberry32. */
function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let x = a;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

test("seeded: random amounts typed (quick keys, pauses, junk, Enter) draw as a plain model says, storing only on Enter (25 seeds)", async (t) => {
  for (let seed = 1; seed <= 25; seed++) {
    const r = seeded(seed);
    const { c, page } = await withLoad();
    t.mock.timers.enable({ apis: ["setTimeout"] });
    let stored = 10;
    let drawn = 10;
    for (let i = 0; i < 12; i++) {
      const junk = r() < 0.2;
      const text = junk ? ["", "0", "-5", "2000000"][Math.floor(r() * 4)] : String(Math.round(10 ** (r() * 5) * 100) / 100);
      const pause = r() < 0.3 ? 40 : 150;
      const steps = c.steps.length;
      c.key(t.mock.timers, AMOUNT, text, pause);
      const ok = !junk && Number(text) > 0;
      if (pause >= 120) drawn = ok ? Number(text) : stored;
      const load = stress(c).loads[0];
      near(length(shaft(c, load)), arrowShare(drawn) * SIZE, `seed ${seed}, step ${i}: ${JSON.stringify(text)} after ${pause} ms`);
      assert.equal(c.steps.length, steps, `seed ${seed}, step ${i}: nothing stored while typing`);
      if (r() < 0.25) {
        c.fire(AMOUNT, "change");
        await c.settle();
        if (ok) stored = Number(text);
        drawn = stored;
        assert.equal(stress(c).loads[0].amount, stored, `seed ${seed}, step ${i}: Enter`);
        near(length(shaft(c, stress(c).loads[0])), arrowShare(stored) * SIZE, `seed ${seed}, step ${i}: drawn as stored`);
      }
    }
    t.mock.timers.reset();
    page.unmount();
  }
});

test("heat: a hold's temperature typed shows in the view's legend and its words as typed; Enter stores it as one step", async (t) => {
  setHeatShown(true);
  try {
    const c = context();
    const page = mountTestLabPage(c.ctx);
    await page.ready;
    await c.click("[data-testlab-kind=heat], [data-kind-choice=heat], .testlab-heat-kind button:nth-child(2)");
    await c.click("[data-testlab=add-held]");
    await c.tap(0);
    const heat = () => c.data().studies.find((s) => s.kind === "heat") as HeatStudy;
    const g = heat().held[0];
    const box = "fieldset[data-kind=held] input[name=temperature]";
    const words = () => c.q("fieldset[data-kind=held] .testlab-page-words").textContent!;
    const before = words();
    const steps = c.steps.length;
    t.mock.timers.enable({ apis: ["setTimeout"] });
    c.key(t.mock.timers, box, "85");
    assert.match(c.overlays.get(heatGroupOverlay(g.id))!.label, /85/, "the legend says 85 as typed");
    assert.match(words(), /85/);
    assert.equal(heat().held[0].temperature, g.temperature, "nothing stored while typing");
    assert.equal(c.steps.length, steps);
    c.key(t.mock.timers, box, "-400");
    assert.match(words(), /./);
    assert.notEqual(words(), before);
    assert.match(c.overlays.get(heatGroupOverlay(g.id))!.label, new RegExp(String(g.temperature)), "refused: the legend keeps the stored temperature");
    c.key(t.mock.timers, box, "60");
    c.fire(box, "change");
    await c.settle();
    assert.equal(heat().held[0].temperature, 60);
    assert.equal(c.steps.length, steps + 1);
    page.unmount();
  } finally {
    setHeatShown(null);
  }
});
