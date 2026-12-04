// TestLab H4b on the real kernel: a heat study's refusals before Run against the kernel's own verdict. Seeded random
// heat studies on a kept box (groups on random faces, overlapping on purpose, numbers on and past every range's edge)
// are each turned into the kernel's test two ways: by TestLab (`heatTestOf`, which refuses in words first) and raw,
// every group and number as the study holds it. The kernel's verdict on the raw test must agree: whatever it refuses
// TestLab refused before Run, whatever TestLab sends it takes, and TestLab refuses beyond the kernel only for the
// app's own limits (the tops of the boxes and heat of 0 or less). Then the presets and a touching hold, by hand.

import { test } from "node:test";
import assert from "node:assert/strict";
import { KernelError, type BodyFaces, type BodyView, type HeatTest, type StableId } from "@fission/core";
import { heatTestOf, studyOn, type Cooler, type HeatStudy } from "@fission/simulate";
import { filmCoefficient, FLUIDS } from "@fission/simulate";
import type { HeldFace } from "@fission/simulate";
import { nodeKernel } from "../src/node-kernel.ts";

const kernel = nodeKernel();

/** mulberry32: a small seeded generator, the same numbers for the same seed everywhere. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const faceRef = (i: number): HeldFace => ({ ref: { kind: "face", id: `face:box/${i}` as StableId }, label: `Face ${i + 1}` });

/** The box's faces as Design would give them for the study: face i is `face:box/i`, every one found where it is. */
function boxFaces(view: BodyView, study: HeatStudy): BodyFaces {
  const n = Math.max(...view.mesh.triangle_faces) + 1;
  const asked = [...study.held, ...study.heated, ...study.cooled].flatMap((g) => g.faces);
  const seen = [...new Map(asked.map((f) => [f.ref.id, f])).values()];
  return {
    mesh: view.mesh,
    faces: [...Array(n).keys()].map((i) => faceRef(i).ref),
    labels: [...Array(n).keys()].map((i) => `Face ${i + 1}`),
    found: seen.map((f) => ({ status: "found" as const, face: Number(f.ref.id.split("/")[1]) })),
    inputs: ["feature-1"],
  };
}

/** The study as the kernel's test with nothing checked: every group, its faces and its numbers exactly as kept. */
function rawTest(study: HeatStudy): HeatTest {
  const ix = (faces: readonly HeldFace[]) => [...new Set(faces.map((f) => Number(f.ref.id.split("/")[1])))];
  return {
    conductivity: 0.182,
    held: study.held.map((g) => ({ faces: ix(g.faces), temperature: g.temperature })),
    heated: study.heated.map((g) => (g.unit === "W" ? { faces: ix(g.faces), power: g.amount } : { faces: ix(g.faces), flux: g.amount })),
    cooled: study.cooled.map((g) => ({ faces: ix(g.faces), coefficient: filmCoefficient(g), ambient: g.temperature })),
    size: 5,
  };
}

/** The words of TestLab's own limits, beyond what the kernel refuses (heat-study.ts). */
const APP_ONLY = /at most 10,000 °C|at most 1,000,000 W\b|at most 100,000,000 W\/m²|must be more than 0/;

const pick = <T>(r: () => number, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)];

function randomStudy(r: () => number, faces: number): HeatStudy {
  let next = 1;
  // Mostly one face a group, sometimes two (overlaps happen) or none; numbers mostly inside every range, each edge reached.
  const someFaces = () => [...Array(r() < 0.08 ? 0 : r() < 0.75 ? 1 : 2).keys()].map(() => faceRef(Math.floor(r() * faces)));
  const temperatures = [-300, -273.15, 0, 20, 20, 80, 80, 9_000, 11_000];
  const held = [...Array(r() < 0.5 ? 1 : Math.floor(r() * 3)).keys()].map(() => ({ id: `held-${next++}`, faces: someFaces(), temperature: pick(r, temperatures) }));
  const heated = [...Array(Math.floor(r() * 3)).keys()].map(() => {
    const unit = pick(r, ["W", "W/m²"] as const);
    return { id: `heater-${next++}`, faces: someFaces(), unit, amount: pick(r, unit === "W" ? [-1, 0, 2, 2, 9e5, 1.1e6] : [-1, 0, 5000, 5000, 9e7, 1.1e8]) };
  });
  const cooled = [...Array(Math.floor(r() * 3)).keys()].map((): Cooler => {
    const fluid = pick(r, ["still-air", "fan", "water", "own"] as const);
    const base = { id: `cooler-${next++}`, faces: someFaces(), temperature: pick(r, temperatures) };
    return fluid === "own" ? { ...base, fluid, coefficient: pick(r, [0.09, 0.1, 25, 25, 1e6, 1.1e6]) } : { ...base, fluid };
  });
  return { id: "study-1", name: "Heat study 1", kind: "heat", body: { ref: { kind: "body", id: "body:feature-1" as StableId }, label: "Body 1" }, material: "pla", held, heated, cooled, mesh: "normal" };
}

async function withBox<T>(fn: (body: number, view: BodyView) => Promise<T>): Promise<T> {
  const before = await kernel.call("body_count");
  const body = await kernel.call("body_build", { box: { width: 10, depth: 10, height: 10 } });
  try {
    return await fn(body, await kernel.call("body_view", body));
  } finally {
    await kernel.call("body_free", body);
    assert.equal(await kernel.call("body_count"), before, "every body freed");
  }
}

test("seeded: 600 random heat studies, TestLab's refusals before Run agree with the kernel's verdict", () =>
  withBox(async (body, view) => {
    const faces = Math.max(...view.mesh.triangle_faces) + 1;
    assert.equal(faces, 6);
    const tally = { sent: 0, refusedBoth: 0, appOnly: 0 };
    for (let seed = 1; seed <= 600; seed++) {
      const study = randomStudy(rng(seed), faces);
      const app = heatTestOf(study, studyOn(study, boxFaces(view, study)));
      let kernelSays: string | null = null;
      try {
        await kernel.call("heat_test", body, rawTest(study));
      } catch (e) {
        assert.ok(e instanceof KernelError && e.kind === "invalid-input", `seed ${seed}: the kernel failed, not refused: ${String(e)}`);
        kernelSays = e.message;
      }
      const where = `seed ${seed}: ${JSON.stringify(rawTest(study))}`;
      if (kernelSays !== null) {
        assert.ok("refused" in app, `${where}\nthe kernel refused (${kernelSays}) but TestLab would have sent it`);
        tally.refusedBoth++;
      } else if ("refused" in app) {
        const all = [app.refused];
        assert.ok(all.every((w) => APP_ONLY.test(w)), `${where}\nTestLab refused (${app.refused}) what the kernel takes, and not for its own limits`);
        tally.appOnly++;
      } else {
        // What TestLab sends is the raw test, the mesh size aside (left to the kernel), each empty list left out.
        const raw = rawTest(study);
        const { size: _, ...want } = raw;
        for (const k of ["held", "heated", "cooled"] as const) if (want[k]!.length === 0) delete want[k];
        assert.deepEqual(app, want, where);
        tally.sent++;
      }
    }
    // The seeds reach all three outcomes, so none of the checks above is idle.
    assert.ok(tally.sent >= 50 && tally.refusedBoth >= 50 && tally.appOnly >= 20, JSON.stringify(tally));
  }));

test("each preset and your own number reach the kernel as their film coefficient: a 10 mm cube cooled on top", () =>
  withBox(async (body, view) => {
    const bottom = 0;
    // Find the top face: the one whose points all sit at the box's highest z.
    const m = view.mesh;
    const top = [...new Set(m.triangle_faces)].find((f) => m.triangle_faces.every((g, t) => g !== f || [0, 1, 2].every((k) => Math.abs(m.positions[3 * m.indices[3 * t + k] + 2] - view.bounds[1][2]) < 1e-9)))!;
    assert.notEqual(top, bottom);
    for (const [fluid, h] of [["still-air", 10], ["fan", 50], ["water", 1000], ["own", 3]] as const) {
      const cooled: Cooler = fluid === "own" ? { id: "cooler-2", faces: [faceRef(top)], temperature: 20, fluid, coefficient: h } : { id: "cooler-2", faces: [faceRef(top)], temperature: 20, fluid };
      const study: HeatStudy = { ...randomStudy(rng(1), 6), held: [], heated: [{ id: "heater-1", faces: [faceRef(bottom === top ? 1 : bottom)], amount: 0.01, unit: "W" }], cooled: [cooled] };
      const sent = heatTestOf(study, studyOn(study, boxFaces(view, study)));
      assert.ok(!("refused" in sent), "refused" in sent ? sent.refused : "");
      const r = await kernel.call("heat_test", body, sent);
      // All 0.01 W leaves through the top's 1e-4 m²: q = 100 W/m², so the top sits at 20 + 100/h °C (Newton's cooling).
      assert.ok(Math.abs(r.coldest - (20 + 100 / h)) < 1e-6 * (20 + 100 / h), `${fluid}: coldest ${r.coldest}, want ${20 + 100 / h}`);
      if (fluid !== "own") assert.equal(FLUIDS[fluid].coefficient, h);
    }
  }));
