// TestLab H4o on the real kernel: a mesh with more points than TestLab can solve is refused in TestLab's own words
// (too-big.ts kernelRefusalWords), never the kernel's advice to make a wall thicker or type a mesh size. Measured on
// kernel 0.33.93: a plain 100 × 60 × 4 mm plate runs on Normal (the kernel's own size), but its Fine mesh (half that)
// is refused with "much thinner than the mesh size" though Fine's points are closer together than the plate is thick;
// a 100 × 60 × 1 mm plate is refused even on Normal. Both for heat and for stress (the kernel makes the same mesh).
// If the kernel's words change so the app no longer recognises them, the first assertion here fails in words.

import { test } from "node:test";
import assert from "node:assert/strict";
import type { DisplayMesh, HeatTest, ShapeSpec, StressTest } from "@fission/core";
import { faceFacts, kernelRefusalWords, meshSizeOf } from "@fission/simulate";
import { nodeKernel } from "../src/node-kernel.ts";

const kernel = nodeKernel();
const plate = (t: number): ShapeSpec => ({ extrude: { profile: { outer: { path: { corners: [0, 0, 100, 0, 100, 60, 0, 60], bulges: [] } }, holes: [] }, distance: t } });
const SUGGESTS = /\b(fillets?|round(ed|ing|s)?|chamfers?|radius|radii|thick(er|en)|more material|reshape|redesign|smooth(er)?|blend|add(ing)?|change it|try|change of shape)\b/i;

function faceWith(mesh: DisplayMesh, normal: [number, number, number]): number {
  const n = Math.max(...mesh.triangle_faces) + 1;
  const hits: number[] = [];
  for (let f = 0; f < n; f++) if (faceFacts(mesh, f).normal.every((v, k) => Math.abs(v - normal[k]) < 1e-9)) hits.push(f);
  assert.equal(hits.length, 1, `one face with normal ${normal}`);
  return hits[0];
}

const heatOf = (m: DisplayMesh): HeatTest => ({ conductivity: 0.182, held: [{ faces: [faceWith(m, [-1, 0, 0])], temperature: 100 }], cooled: [{ faces: [faceWith(m, [0, 0, 1])], coefficient: 5, ambient: 20 }] });
const stressOf = (m: DisplayMesh): StressTest => ({ youngsModulus: 2160, poissonsRatio: 0.35, strength: 35, held: [faceWith(m, [-1, 0, 0])], loads: [{ faces: [faceWith(m, [1, 0, 0])], force: [0, 0, -10] }] });

/** The kernel's refusal of `call` on a plate `t` thick, and the words TestLab shows for it on `mesh`. */
async function refused(t: number, mesh: "normal" | "fine", call: (body: number, m: DisplayMesh, size: number | undefined) => Promise<unknown>) {
  const before = await kernel.call("body_count");
  const body = await kernel.call("body_build", plate(t));
  try {
    const view = await kernel.call("body_view", body);
    const size = mesh === "fine" ? (meshSizeOf("fine", view.mesh) as number) : undefined;
    let message = "";
    await assert.rejects(call(body, view.mesh, size), (e: Error) => ((message = e.message), true));
    return { kernel: message, words: kernelRefusalWords(message, mesh), size };
  } finally {
    await kernel.call("body_free", body);
    assert.equal(await kernel.call("body_count"), before, "every body freed");
  }
}

function saidPlainly(r: { kernel: string; words: string }, mesh: "Normal" | "Fine") {
  assert.match(r.kernel, /thicker/, "the kernel's own words suggest a thicker wall (why the app rewords them)");
  assert.match(r.words, new RegExp(`^This part's ${mesh} mesh needs more points than TestLab can solve \\(at most [\\d,]+\\)\\.`), `the app recognises the kernel's words: ${r.kernel}`);
  assert.doesNotMatch(r.words, SUGGESTS);
  assert.doesNotMatch(r.words, /mesh size|smaller part/);
}

test("a 100 × 60 × 2 mm plate: heat on Fine is refused in TestLab's words, Fine's points closer than the plate is thick", async () => {
  // Kernel 0.33.102 (H4p) lets a heat test have three times a stress test's points (450,000), so the 4 mm plate's
  // Fine (about 252,000) now runs; the 2 mm plate's Fine (about 607,000) is still too many.
  const r = await refused(2, "fine", (b, m, size) => kernel.call("heat_test", b, { ...heatOf(m), size }));
  saidPlainly(r, "Fine");
  assert.match(r.words, /\(at most 450,000\)/, "the heat cap, three times the stress one");
  assert.ok(r.size! < 2, `Fine's points ${r.size} mm apart, closer than the 2 mm plate: thinness isn't why`);
  assert.match(r.words, /Normal asks for about an eighth of the points\.$/);
});

test("a 100 × 60 × 1 mm plate: stress on Normal is refused in TestLab's words, saying why without a change to make", async () => {
  const r = await refused(1, "normal", (b, m) => kernel.call("stress_test", b, stressOf(m)));
  saidPlainly(r, "Normal");
  assert.match(r.words, /a part that is large for how thin it is needs a great many\.$/);
});
