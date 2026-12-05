// TestLab H4a, the heat test through the app's kernel bridge on the real kernel (heat_test): boxes built in the
// kernel's body store, faces found from their view, and the answers worked by hand from one-dimensional conduction
// (Fourier's law q = k·ΔT/L and Newton's cooling q = h·(T − T∞)) in the comment beside each. The materials' own
// conductivities come from core's library, so a wrong number there fails here too. Every body is freed.

import { test } from "node:test";
import assert from "node:assert/strict";
import { KernelError, materialLibrary, type BodyView, type HeatTestResult } from "@fission/core";
import { nodeKernel } from "../src/node-kernel.ts";

const kernel = nodeKernel();
const conductivity = (id: string): number => materialLibrary().get(id)!.thermal!.conductivity;

/** The face of the view whose every corner has coordinate `axis` at the box's least (`"min"`) or most (`"max"`). */
function faceAt(view: BodyView, axis: number, end: "min" | "max"): number {
  const m = view.mesh;
  const at = view.bounds![end === "min" ? 0 : 1][axis];
  const faces = new Set(m.triangle_faces.filter((_, t) => [0, 1, 2].every((k) => Math.abs(m.positions[3 * m.indices[3 * t + k] + axis] - at) < 1e-9)));
  assert.equal(faces.size, 1, `one face at ${"xyz"[axis]} ${end}`);
  return [...faces][0];
}

async function withBox<T>(width: number, depth: number, height: number, fn: (body: number, view: BodyView) => Promise<T>): Promise<T> {
  const before = await kernel.call("body_count");
  const body = await kernel.call("body_build", { box: { width, depth, height } });
  try {
    return await fn(body, await kernel.call("body_view", body));
  } finally {
    await kernel.call("body_free", body);
    assert.equal(await kernel.call("body_count"), before, "every body freed");
  }
}

const near = (got: number, want: number, rel: number, what: string) => assert.ok(Math.abs(got - want) <= rel * Math.abs(want), `${what}: ${got} against ${want}`);
/** tet10 holds a linear temperature exactly, so these answers are right to round-off; 1e-6 leaves room for the solver's stop. */
const EXACT = 1e-6;

test("a PLA cube held at 100 °C below and 0 °C above: Fourier's law exactly", () =>
  withBox(10, 10, 10, async (body, view) => {
    const k = conductivity("pla");
    const bottom = faceAt(view, 2, "min");
    const top = faceAt(view, 2, "max");
    const stages: string[] = [];
    const off = kernel.onTestProgress!((s) => stages.push(s));
    const r: HeatTestResult = await kernel.call("heat_test", body, { conductivity: k, held: [{ faces: [bottom], temperature: 100 }, { faces: [top], temperature: 0 }] });
    off();
    assert.deepEqual(stages, ["meshing", "solving", "flux"]);
    // Temperature falls linearly from 100 to 0 over L = 10 mm = 0.01 m: q = k·ΔT/L = 0.182 · 100 / 0.01 = 1820 W/m²
    // everywhere, through an area 10 × 10 mm = 1e-4 m²: 0.182 W from the hot face into the part, out through the cold.
    near(r.hottest, 100, EXACT, "hottest");
    assert.ok(Math.abs(r.coldest) <= EXACT, `coldest ${r.coldest}`);
    near(r.maxFlux, (k * 100) / 0.01, EXACT, "biggest flux");
    near(r.supplied[0], k * 100 * 1e-4 / 0.01, EXACT, "heat in at the bottom");
    near(r.supplied[1], -k * 100 * 1e-4 / 0.01, EXACT, "heat out at the top");
    assert.equal(r.outside, 0, "inside the held temperatures everywhere");
    // Every point's temperature is 100 − 10·z (z in mm from the bottom), the flux straight up.
    const z0 = view.bounds![0][2];
    for (let i = 0; i < r.temperature.length; i++) assert.ok(Math.abs(r.temperature[i] - (100 - 10 * (r.points[3 * i + 2] - z0))) < 1e-6, `point ${i}`);
    for (let i = 0; i < r.flux.length / 3; i++) {
      near(r.flux[3 * i + 2], 1820, 1e-6, `flux z at ${i}`);
      assert.ok(Math.abs(r.flux[3 * i]) < 1e-6 && Math.abs(r.flux[3 * i + 1]) < 1e-6, `flux sideways at ${i}`);
    }
  }));

test("an aluminium bar heated by 1 W at one end and water-cooled at the other: Newton's cooling then Fourier's law", () =>
  withBox(100, 10, 10, async (body, view) => {
    const k = conductivity("aluminium-6061");
    const hot = faceAt(view, 0, "min");
    const cold = faceAt(view, 0, "max");
    const r = await kernel.call("heat_test", body, { conductivity: k, heated: [{ faces: [hot], power: 1 }], cooled: [{ faces: [cold], coefficient: 500, ambient: 20 }] });
    // The sides are insulated, so all 1 W crosses the bar and leaves through the 1e-4 m² cold end: q = 1e4 W/m².
    // The cold end sits at T∞ + q/h = 20 + 1e4 / 500 = 40 °C; along L = 0.1 m the bar falls q·L/k = 1e4 · 0.1 / 167
    // = 5.988 °C, so the heated end is 45.988 °C.
    near(r.coldest, 40, EXACT, "cold end");
    near(r.hottest, 40 + (1e4 * 0.1) / k, EXACT, "hot end");
    near(r.maxFlux, 1e4, EXACT, "flux");
    near(r.heated[0], 1, EXACT, "heat put in");
    near(Math.abs(r.convected[0]), 1, EXACT, "heat carried away");
    assert.ok(Math.abs(r.heated[0] + r.convected[0]) < 1e-9 || Math.abs(r.heated[0] - r.convected[0]) < 1e-9, "the books balance");
    assert.equal(r.outside, 0);
  }));

test("the classic swing: PLA held hot beside a water-cooled face reports `outside` above 0 (H4b must warn)", () =>
  withBox(20, 20, 5, async (body, view) => {
    const k = conductivity("pla");
    // A thin PLA plate held at 100 °C on its bottom, its top in water (h = 10,000) at 20 °C: the cell Biot number
    // h·size/k is far above 10 here, where the H3 thread saw tet10 swing past the held range.
    const r = await kernel.call("heat_test", body, { conductivity: k, held: [{ faces: [faceAt(view, 2, "min")], temperature: 100 }], cooled: [{ faces: [faceAt(view, 0, "min")], coefficient: 10_000, ambient: 20 }] });
    // The maximum principle: with nothing heated inside, every temperature lies between 20 and 100 °C.
    const out = Math.max(r.hottest - 100, 20 - r.coldest, 0);
    assert.ok(Math.abs(r.outside - out) < 1e-9, `outside ${r.outside} is how far the extremes leave 20..100 (${out})`);
    assert.ok(r.outside > 0, `outside ${r.outside}: this mesh can't hold the answer near the corner, and says so`);
  }));

test("refused in the kernel's words: nothing held or cooled, a face held twice, numbers out of range", () =>
  withBox(10, 10, 10, async (body, view) => {
    const face = faceAt(view, 2, "min");
    const refused = async (t: Parameters<typeof kernel.call<"heat_test">>[1], what: string) =>
      assert.rejects(kernel.call("heat_test", body, t), (e: KernelError) => e instanceof KernelError && e.kind === "invalid-input", what);
    await refused({ conductivity: 0.2, heated: [{ faces: [face], power: 1 }] }, "nothing held or cooled");
    await refused({ conductivity: 0.2, held: [{ faces: [face], temperature: 1 }, { faces: [face], temperature: 2 }] }, "a face held twice");
    // The conductivity's range, 0.001 to 10,000 W/(m·K): 0.9 × the least and 1.1 × the most refused, the ends taken.
    await refused({ conductivity: 0.0009, held: [{ faces: [face], temperature: 1 }] }, "conductivity under the range");
    await refused({ conductivity: 11_000, held: [{ faces: [face], temperature: 1 }] }, "conductivity over the range");
    // One face held at 1 °C and the rest insulated: the whole part at 1 °C, whatever the conductivity.
    for (const c of [0.001, 10_000]) near((await kernel.call("heat_test", body, { conductivity: c, held: [{ faces: [face], temperature: 1 }] })).hottest, 1, EXACT, `${c} taken`);
    // The film coefficient's range, 0.1 to 1,000,000 W/(m²·K).
    await refused({ conductivity: 0.2, cooled: [{ faces: [face], coefficient: 0.09, ambient: 20 }] }, "film under the range");
    await refused({ conductivity: 0.2, cooled: [{ faces: [face], coefficient: 1.1e6, ambient: 20 }] }, "film over the range");
  }));

test("Ben's 100 W in PLA (5 Dec): a 20 × 10 × 10 bar heated by 100 W at one end, held at 20 °C at the other", () =>
  withBox(20, 10, 10, async (body, view) => {
    const k = conductivity("pla");
    const hot = faceAt(view, 0, "min");
    const cold = faceAt(view, 0, "max");
    const r = await kernel.call("heat_test", body, { conductivity: k, heated: [{ faces: [hot], power: 100 }], held: [{ faces: [cold], temperature: 20 }] });
    // The sides lose nothing, so all 100 W crosses the 1e-4 m² bar: q = 100 / 1e-4 = 1e6 W/m². Over L = 0.02 m the
    // temperature falls q·L/k = 1e6 · 0.02 / 0.182 = 109,890.1 K, so the heated end is 20 + 109,890.1 = 109,910.1 °C:
    // the same size as Ben's 107,128.6 °C, and right for the test (a straight line, solid at any temperature). PLA
    // melts at 160 °C, so the card warns that the number is far past what the part can take (heat-results.ts).
    near(r.hottest, 20 + (1e6 * 0.02) / k, EXACT, "hot end");
    near(r.coldest, 20, EXACT, "held end");
    near(r.maxFlux, 1e6, EXACT, "flux");
    near(r.heated[0], 100, EXACT, "heat put in");
    near(-r.supplied[0], 100, EXACT, "heat taken out by the hold");
    assert.ok(r.hottest > materialLibrary().get("pla")!.thermal!.limits!.melts, "past where PLA melts");
    assert.equal(r.outside, 0);
  }));
