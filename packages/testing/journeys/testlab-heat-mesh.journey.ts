// TestLab H4f on the real kernel: the heat study's Fine and Coarse mesh sizes are worked out in the app from the part's
// display mesh (heat-mesh.ts), never by asking the kernel, so they are checked here against the kernel's own size (the
// `size` of a heat answer sent with none). For every part, the smallest size the app reads from the display mesh is
// never coarser than the kernel's own (Fine is at most half of it); for flat-faced parts (boxes, plates,
// wedges, turned any way) it is the kernel's own, to the display mesh's single-precision points; and the kernel solves Fine
// and Coarse at exactly the size sent, with checked answers. Seeded turned boxes against the kernel too.

import { test } from "node:test";
import assert from "node:assert/strict";
import type { BodySpec, HeatTest, Motion, ShapeSpec } from "@fission/core";
import { FINE_SHARE, heatAnswerProblem, heatMeshSize, kernelSizeOf, partBoxes } from "@fission/simulate";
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

/** Face 0 held at 50 °C, face 1 (when there is one) in water at 20 °C: a heat test the kernel solves, sized `size`. */
const testOf = (faces: number, size?: number): HeatTest => ({
  conductivity: 0.182,
  held: [{ faces: [0], temperature: 50 }],
  ...(faces > 1 ? { cooled: [{ faces: [1], coefficient: 500, ambient: 20 }] } : {}),
  ...(size !== undefined ? { size } : {}),
});

/** The kernel's own size for `spec` (a heat answer's `size` with none sent) and the app's reading of its display mesh. */
async function sizes(spec: BodySpec, also?: (body: number, faces: number) => Promise<void>): Promise<{ kernel: number; app: number; boxes: number[][] }> {
  const before = await kernel.call("body_count");
  const body = await kernel.call("body_build", spec);
  try {
    const view = await kernel.call("body_view", body);
    const faces = Math.max(...view.mesh.triangle_faces) + 1;
    const r = await kernel.call("heat_test", body, testOf(faces));
    assert.equal(heatAnswerProblem(r, testOf(faces)), null);
    const boxes = partBoxes(view.mesh);
    const app = Math.min(...boxes.map((b) => kernelSizeOf(b)!));
    if (also) await also(body, faces);
    // Fine at the app's size: the kernel meshes at exactly that.
    const fine = heatMeshSize("fine", view.mesh);
    assert.equal(typeof fine, "number");
    const f = await kernel.call("heat_test", body, testOf(faces, fine as number));
    assert.equal(f.size, fine);
    assert.ok((fine as number) <= FINE_SHARE * r.size, `Fine ${fine} is over half the kernel's own ${r.size}`);
    assert.equal(heatAnswerProblem(f, testOf(faces, fine as number)), null);
    assert.ok(f.nodes > r.nodes, `Fine has more points: ${f.nodes} against ${r.nodes}`);
    return { kernel: r.size, app, boxes };
  } finally {
    await kernel.call("body_free", body);
    assert.equal(await kernel.call("body_count"), before, "every body freed");
  }
}

const rel = (a: number, b: number) => Math.abs(a - b) / b;
/** The display mesh's points are single precision: a box read from them agrees with the kernel's to about 1e-7. */
const SAME = 1e-6;

test("boxes and plates along the world's axes or turned: the app's size is the kernel's own", async () => {
  const parts: [string, BodySpec][] = [
    ["a 60 × 8 × 8 bar", { box: { width: 60, depth: 8, height: 8 } }],
    ["a 40 × 30 × 3 plate", { box: { width: 40, depth: 30, height: 3 } }],
    ["the plate turned 5° about x (its world box four times too thick)", turned({ box: { width: 40, depth: 30, height: 3 } }, [1, 0, 0], 5)],
    ["the bar turned 37° about (1, 2, 3)", turned({ box: { width: 60, depth: 8, height: 8 } }, [1, 2, 3], 37)],
  ];
  for (const [name, spec] of parts) {
    const s = await sizes(spec);
    assert.ok(rel(s.app, s.kernel) <= SAME, `${name}: app ${s.app}, kernel ${s.kernel}`);
  }
});

/** A prism: the polygon `corners` (x, y pairs) extruded `depth` up z. */
const prism = (corners: number[], depth: number): ShapeSpec => ({ extrude: { profile: { outer: { path: { corners, bulges: [] } }, holes: [] }, distance: depth } });

test("a wedge and an L, upright and turned: the kernel's own size", async () => {
  const wedge = prism([0, 0, 40, 0, 0, 30], 20);
  const L = prism([0, 0, 30, 0, 30, 6, 6, 6, 6, 20, 0, 20], 10);
  const parts: [string, BodySpec][] = [
    // The wedge measured along its slope's normal: along it (0.6, 0.8, 0): corners at 0, 24, 24 → 24 wide; across it
    // in the cap's plane (0.8, −0.6, 0): 0, 32, −18 → 50; up z 20. Thinnest 20, diagonal √(576 + 2500 + 400) = 58.96:
    // max(10, 0.98) = 10 under 20/1.5: 10 mm, as the world's box (40 × 30 × 20) gives too.
    ["a wedge 40 × 30, 20 deep", wedge],
    ["the wedge turned 33° about (1, 2, 2)", turned(wedge, [1, 2, 2], 33)],
    ["an L 30 × 20, 10 deep", L],
    ["the L turned 20° about (0, 1, 1)", turned(L, [0, 1, 1], 20)],
  ];
  for (const [name, spec] of parts) {
    const s = await sizes(spec);
    assert.ok(rel(s.app, s.kernel) <= SAME, `${name}: app ${s.app}, kernel ${s.kernel}`);
  }
});

test("a curved part is refused by this kernel's heat test, so no curved size is claimed yet", async () => {
  const body = await kernel.call("body_build", { cylinder: { radius: 6, height: 30 } });
  try {
    await assert.rejects(kernel.call("heat_test", body, testOf(3)), /only flat-faced bodies/);
  } finally {
    await kernel.call("body_free", body);
  }
});

test("Coarse: the kernel meshes at the size sent, under the thin-layer cap, fewer points than Normal", async () => {
  await sizes({ box: { width: 60, depth: 8, height: 8 } }, async (body, faces) => {
    const view = await kernel.call("body_view", body);
    const coarse = heatMeshSize("coarse", view.mesh) as number;
    // 60 × 8 × 8: own size max(4, √3328/60 ≈ 0.96) = 4 under 8/1.5 = 5.33; twice 4 = 8 is past it: 5.33.
    assert.equal(coarse, 5.33);
    const normal = await kernel.call("heat_test", body, testOf(faces));
    const r = await kernel.call("heat_test", body, testOf(faces, coarse));
    assert.equal(r.size, coarse);
    assert.equal(heatAnswerProblem(r, testOf(faces, coarse)), null);
    assert.ok(r.nodes < normal.nodes, `Coarse ${r.nodes} points against Normal's ${normal.nodes}`);
  });
});

test("seeded: 10 boxes turned at random, the app's size the kernel's own", async () => {
  const seed = Number(process.env.TESTLAB_SEED ?? 4207);
  const r = rng(seed);
  for (let i = 0; i < 10; i++) {
    const [w, d, h] = [4 + 30 * r(), 4 + 30 * r(), 4 + 30 * r()];
    const axis: [number, number, number] = [r() - 0.5, r() - 0.5, r() - 0.5];
    const spec = turned({ box: { width: w, depth: d, height: h } }, axis, 360 * r());
    const s = await sizes(spec);
    assert.ok(rel(s.app, s.kernel) <= SAME, `seed ${seed} box ${i} (${w} × ${d} × ${h} turned about ${axis}): app ${s.app}, kernel ${s.kernel}`);
    assert.ok(rel(s.kernel, kernelSizeOf([w, d, h])!) <= 1e-9, `seed ${seed} box ${i}: the kernel sizes by the box's own sides`);
    assert.ok(FINE_SHARE * s.app > 0);
  }
});
