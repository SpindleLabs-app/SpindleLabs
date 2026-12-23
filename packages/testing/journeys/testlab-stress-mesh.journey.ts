// TestLab H4g on the real kernel: the stress study's Fine and Coarse mesh sizes come from the same helper as the heat
// study's (heat-mesh.ts, from the part's display mesh, never by asking the kernel), so they are checked here against
// the kernel's own stress size (the `size` of a stress answer sent with none). For flat-faced parts (boxes, plates,
// wedges, an L, turned any way) the app's size is the kernel's own stress size, to the display mesh's single-precision
// points, and the same as its heat size; the kernel solves Fine and Coarse at exactly the size sent, with answers that
// pass the app's checks, Fine with more points. Coarse has fewer points on boxes and the L, but not always: on the
// turned wedge (a 37° edge) its 13.3 mm mesh took 478 points against Normal's 445 at 10 mm (kernel 0.33.93), so Coarse
// promises a coarser size, never fewer points. On the L the biggest stress climbs Coarse < Normal < Fine (its inside
// corner has no top), as the panel's Fine words say. Seeded turned boxes too.

import { test } from "node:test";
import assert from "node:assert/strict";
import type { BodySpec, Motion, ShapeSpec, StressTest } from "@fission/core";
import { answerProblem, FINE_SHARE, kernelSizeOf, meshSizeOf, partBoxes } from "@fission/simulate";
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

const turned = (body: ShapeSpec, axis: [number, number, number], degrees: number): BodySpec => ({ moved: { body, moves: [{ turn: { pivot: [0, 0, 0], axis, angle: (degrees * Math.PI) / 180 } } as Motion] } });

/** PLA across its layers (2160 MPa, 35 MPa), face 0 held and 10 N pushed on face 1: a stress test the kernel solves, sized `size`. */
const testOf = (size?: number): StressTest => ({
  youngsModulus: 2160,
  poissonsRatio: 0.35,
  strength: 35,
  held: [0],
  loads: [{ faces: [1], force: [3, -4, -5] }],
  ...(size !== undefined ? { size } : {}),
});

const rel = (a: number, b: number) => Math.abs(a - b) / b;
/** The display mesh's points are single precision: a box read from them agrees with the kernel's to about 1e-7. */
const SAME = 1e-6;

/**
 * The kernel's own stress size for `spec` and the app's reading of its display mesh; and the kernel's Fine and Coarse
 * runs at the app's sizes, each at exactly the size sent with a checked answer.
 */
async function sizes(spec: BodySpec): Promise<{ kernel: number; heat: number; app: number; points: { coarse: number; normal: number }; stress: { coarse: number; normal: number; fine: number } }> {
  const before = await kernel.call("body_count");
  const body = await kernel.call("body_build", spec);
  try {
    const view = await kernel.call("body_view", body);
    const r = await kernel.call("stress_test", body, testOf());
    assert.equal(answerProblem(r, 35, testOf().loads), null);
    const heat = await kernel.call("heat_test", body, { conductivity: 0.182, held: [{ faces: [0], temperature: 50 }] });
    const app = Math.min(...partBoxes(view.mesh).map((b) => kernelSizeOf(b)!));
    const fine = meshSizeOf("fine", view.mesh) as number;
    assert.equal(typeof fine, "number");
    assert.ok(fine <= FINE_SHARE * r.size, `Fine ${fine} is over half the kernel's own ${r.size}`);
    const f = await kernel.call("stress_test", body, testOf(fine));
    assert.equal(f.size, fine);
    assert.equal(answerProblem(f, 35, testOf().loads), null);
    assert.ok(f.nodes > r.nodes, `Fine has more points: ${f.nodes} against ${r.nodes}`);
    const coarse = meshSizeOf("coarse", view.mesh) as number;
    const c = await kernel.call("stress_test", body, testOf(coarse));
    assert.equal(c.size, coarse);
    assert.equal(answerProblem(c, 35, testOf().loads), null);
    return { kernel: r.size, heat: heat.size, app, points: { coarse: c.nodes, normal: r.nodes }, stress: { coarse: c.maxVonMises, normal: r.maxVonMises, fine: f.maxVonMises } };
  } finally {
    await kernel.call("body_free", body);
    assert.equal(await kernel.call("body_count"), before, "every body freed");
  }
}

/** A prism: the polygon `corners` (x, y pairs) extruded `depth` up z. */
const prism = (corners: number[], depth: number): ShapeSpec => ({ extrude: { profile: { outer: { path: { corners, bulges: [] } }, holes: [] }, distance: depth } });

test("flat-faced parts upright and turned: the app's stress size is the kernel's own, the same as its heat size", async () => {
  const wedge = prism([0, 0, 40, 0, 0, 30], 20);
  const L = prism([0, 0, 30, 0, 30, 6, 6, 6, 6, 20, 0, 20], 10);
  const parts: [string, BodySpec, "blunt" | "capped" | "wedge"][] = [
    // By hand: 60 × 8 × 8, thinnest 8, diagonal √3728 = 61.06: max(4, 1.02) = 4 under 8/1.5 = 5.33, so 4 mm.
    ["a 60 × 8 × 8 bar", { box: { width: 60, depth: 8, height: 8 } }, "blunt"],
    // The rule's other two arms, worked by hand. A 140 × 4 × 4 rod: diagonal √19632 = 140.11, over 60 = 2.335, more than
    // half the thinnest (2) and under 4/1.5 = 2.667, so the diagonal sets it: 2.335 mm. A 200 × 4 × 4 rod: diagonal
    // 200.16, over 60 = 3.336, past the cap 4/1.5, so the cap sets it: 2.667 mm; Coarse is capped there too (2.66), so it is
    // Normal's mesh, no fewer points. Each turned, so the world's box won't do.
    ["a 140 × 4 × 4 rod turned 30° about (1, 1, 0)", turned({ box: { width: 140, depth: 4, height: 4 } }, [1, 1, 0], 30), "blunt"],
    ["a 200 × 4 × 4 rod turned 50° about (0, 1, 2)", turned({ box: { width: 200, depth: 4, height: 4 } }, [0, 1, 2], 50), "capped"],
    ["a 40 × 30 × 3 plate turned 5° about x (its world box four times too thick)", turned({ box: { width: 40, depth: 30, height: 3 } }, [1, 0, 0], 5), "blunt"],
    ["a wedge 40 × 30, 20 deep, turned 33° about (1, 2, 2)", turned(wedge, [1, 2, 2], 33), "wedge"],
    ["an L 30 × 20, 10 deep, turned 20° about (0, 1, 1)", turned(L, [0, 1, 1], 20), "blunt"],
  ];
  for (const [name, spec, shape] of parts) {
    const s = await sizes(spec);
    assert.ok(rel(s.app, s.kernel) <= SAME, `${name}: app ${s.app}, kernel ${s.kernel}`);
    assert.equal(s.kernel, s.heat, `${name}: the kernel sizes stress and heat alike`);
    if (shape === "capped") assert.ok(s.points.coarse <= s.points.normal, `${name}: Coarse no more points: ${s.points.coarse} against ${s.points.normal}`);
    if (shape === "blunt") assert.ok(s.points.coarse < s.points.normal, `${name}: Coarse has fewer points: ${s.points.coarse} against ${s.points.normal}`);
    if (name.startsWith("an L")) assert.ok(s.stress.coarse < s.stress.normal && s.stress.normal < s.stress.fine, `${name}: the inside corner's stress climbs with the mesh: ${JSON.stringify(s.stress)}`);
  }
  assert.ok(rel((await sizes({ box: { width: 60, depth: 8, height: 8 } })).kernel, 4) <= 1e-12, "the bar's own size is 4 mm, worked by hand");
  assert.ok(rel((await sizes({ box: { width: 140, depth: 4, height: 4 } })).kernel, Math.sqrt(19632) / 60) <= 1e-12, "the 140 mm rod's: its diagonal over 60");
  assert.ok(rel((await sizes({ box: { width: 200, depth: 4, height: 4 } })).kernel, 4 / 1.5) <= 1e-12, "the 200 mm rod's: the thin-layer cap");
});

test("a curved part is refused by this kernel's stress test, so no curved size is claimed yet", async () => {
  const body = await kernel.call("body_build", { cylinder: { radius: 6, height: 30 } });
  try {
    await assert.rejects(kernel.call("stress_test", body, testOf()), /only flat-faced bodies/);
  } finally {
    await kernel.call("body_free", body);
  }
});

test("seeded: 6 boxes turned at random, the app's stress size the kernel's own", async () => {
  const seed = Number(process.env.TESTLAB_SEED ?? 4208);
  const r = rng(seed);
  for (let i = 0; i < 6; i++) {
    const [w, d, h] = [4 + 30 * r(), 4 + 30 * r(), 4 + 30 * r()];
    const axis: [number, number, number] = [r() - 0.5, r() - 0.5, r() - 0.5];
    const s = await sizes(turned({ box: { width: w, depth: d, height: h } }, axis, 360 * r()));
    assert.ok(s.points.coarse < s.points.normal, `seed ${seed} box ${i}: Coarse has fewer points: ${s.points.coarse} against ${s.points.normal}`);
    assert.ok(rel(s.app, s.kernel) <= SAME, `seed ${seed} box ${i} (${w} × ${d} × ${h} turned about ${axis}): app ${s.app}, kernel ${s.kernel}`);
    assert.ok(rel(s.kernel, kernelSizeOf([w, d, h])!) <= 1e-9, `seed ${seed} box ${i}: the kernel sizes by the box's own sides`);
  }
});
