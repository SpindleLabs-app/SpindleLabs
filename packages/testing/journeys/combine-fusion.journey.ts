// 35f4: Ben's Fusion 360 answers for Combine, checked through the real Combine
// box (Modify ▾ Combine, a face of each body picked, OK) on the real kernel,
// as a person would: the bodies, their names and volumes must be Fusion's
// (docs/progress/booleans.md in the kernel repo, "Fusion checks").
// F2: a Join of two boxes 10 mm apart: no error, no warning; the target stays
// Body 1 and the tool's box becomes a new body, Body 3.
// F3: a Cut whose tool swallows the target, and an Intersect of boxes that
// only touch: Fusion's "Compute Failed", both bodies kept; here the box says
// why and nothing is added to the timeline.
// F1, F4 and F5 are Extrude cuts, pressed as in part-maker.ts (their saved results are golden models too):
// F1: a slot through a bar leaves two bodies, the far piece keeping the bar's name. F4: a cut dragged after a body made in
// its path, then edited, leaves that body whole. F5: a pocket made wider keeps the sketch on its floor, with no warning.
import { test } from "node:test";
import assert from "node:assert/strict";
import { designWorkspace, insertMove, insertPreset, NO_MOVE, partDocument, setCombineShown, type DesignDocument } from "@fission/design";
import { measureGolden } from "../golden/rebuild.ts";
import { nodeKernel } from "../src/node-kernel.ts";
import { app, close } from "./design-app.ts";
import { faceWhere as theFace, fusionF1, fusionF4, fusionF5 } from "./part-maker.ts";

// Combine is behind ?combine until it goes public (35f5): on here, as a tester's tab has it.
setCombineShown(true);

type App = Awaited<ReturnType<typeof app>>;

/** Box 1 (w × d × h from the origin) and Box 2 (W × D × H) moved by (x, y, z). */
function twoBoxes(first: [number, number, number], second: [number, number, number], at: [number, number, number]): DesignDocument {
  const doc = partDocument("box", ...first);
  const made = insertPreset(doc, "box", ...second);
  return insertMove(made.doc, [`body:${made.id}`], { ...NO_MOVE, x: at[0], y: at[1], z: at[2] }).doc;
}

/** A face of the shown bodies whose every drawn corner passes `on` (the first such). */
function faceWhere(a: App, on: (p: number[]) => boolean): number {
  const mesh = a.mesh()!;
  const all = new Map<number, boolean>();
  mesh.triangle_faces.forEach((f, t) => {
    const corners = [0, 1, 2].map((k) => {
      const i = mesh.indices[3 * t + k];
      return [mesh.positions[3 * i], mesh.positions[3 * i + 1], mesh.positions[3 * i + 2]];
    });
    all.set(f, (all.get(f) ?? true) && corners.every(on));
  });
  const found = [...all].filter(([, ok]) => ok).map(([f]) => f);
  assert.ok(found.length > 0, "a face there");
  return found[0];
}

/** Modify ▾ Combine, the target and tool picked by a face each, `op`, Keep tools off, OK. */
async function combine(a: App, target: (p: number[]) => boolean, tool: (p: number[]) => boolean, op: string) {
  a.$("#modify-menu")!.click();
  await a.settle();
  a.$("#modify-menu-combine")!.click();
  await a.settle();
  await a.pick({ face: faceWhere(a, target) });
  await a.pick({ face: faceWhere(a, tool) });
  assert.equal(`${a.$("#combine-target-names")!.textContent} | ${a.$("#combine-tools-names")!.textContent}`, "Body 1 | Body 2");
  const select = a.$("#combine-operation") as HTMLSelectElement;
  select.value = op;
  select.dispatchEvent(new a.window.Event("change") as never);
  assert.equal((a.$("#combine-keep") as HTMLInputElement).checked, false, "Keep tools is off, as in Fusion");
  (a.$("#combine-ok") as HTMLButtonElement).click();
  await a.settle();
}

/** The browser's body rows, by name. */
const bodyRows = (a: App) => [...a.window.document.querySelectorAll<HTMLElement>(".tree-row")].map((r) => r.textContent!.trim()).filter((t) => /^Body \d+/.test(t));
const refusal = (a: App) => {
  const e = a.$("#combine-error");
  return e && !e.hidden ? e.textContent : null;
};
const combines = (a: App) => a.doc().timeline.features.filter((f) => f.intent.type === "combine").length;

test("F2 (Fusion): a Join of two boxes 10 mm apart keeps both, the target Body 1 and the tool's box a new Body 3", async () => {
  // Box 1 x 0..10 and Box 2 x 20..30 (moved 20): 10 mm apart, each 10³ = 1000 mm³, so 2000 in all, before and after.
  const a = await app(twoBoxes([10, 10, 10], [10, 10, 10], [20, 0, 0]), designWorkspace);
  assert.deepEqual(bodyRows(a), ["Body 1", "Body 2"]);
  await combine(a, (p) => close(p[0], 0), (p) => close(p[0], 30), "join");
  assert.equal(refusal(a), null, "no error");
  assert.equal(a.warning(), null, "no warning");
  assert.equal(combines(a), 1);
  assert.deepEqual(bodyRows(a), ["Body 1", "Body 3"], "Fusion: Body1 and a new Body3");
  assert.ok(close(a.volume(), 2000), `${a.volume()}`);
  assert.ok(await a.close());
});

test("F3 (Fusion): a Cut whose tool swallows the target, and an Intersect of boxes that only touch, are refused with both bodies kept", async () => {
  // A 20 × 20 × 10 target inside a 40 × 40 × 20 tool moved (−10, −10, −5): the Cut would leave nothing.
  // Kept: 20·20·10 + 40·40·20 = 4000 + 32000 = 36000 mm³ drawn (the two overlap; the view draws each).
  const a = await app(twoBoxes([20, 20, 10], [40, 40, 20], [-10, -10, -5]), designWorkspace);
  await combine(a, (p) => close(p[2], 0), (p) => close(p[2], -5), "cut");
  assert.match(refusal(a) ?? "", /can't be made/, "Fusion: Compute Failed");
  assert.equal(combines(a), 0, "Fusion: Failed to create feature");
  assert.deepEqual(bodyRows(a), ["Body 1", "Body 2"]);
  assert.ok(close(a.volume(), 36000), `${a.volume()}`);
  assert.ok(await a.close());
  // Two 10 mm cubes, Box 2 moved 10 along x: they share only the face x = 10, so their Intersect has no volume.
  const b = await app(twoBoxes([10, 10, 10], [10, 10, 10], [10, 0, 0]), designWorkspace);
  await combine(b, (p) => close(p[0], 0), (p) => close(p[0], 20), "intersect");
  assert.match(refusal(b) ?? "", /can't be made/);
  assert.equal(combines(b), 0);
  assert.deepEqual(bodyRows(b), ["Body 1", "Body 2"]);
  assert.ok(close(b.volume(), 2000), `${b.volume()}`);
  assert.ok(await b.close());
});

/** Each body `doc` rebuilds to, by its name in the browser, on the real kernel; nothing may fail or warn. */
async function volumes(doc: DesignDocument): Promise<Record<string, number>> {
  const { got } = await measureGolden(doc, nodeKernel());
  assert.deepEqual([got.failed, got.trouble], [[], []]);
  return Object.fromEntries(got.bodies.map((b) => [b.body, Math.round(b.volume * 1e6) / 1e6]));
}

/** A drawn body's volume, from the display mesh's triangles of the faces wholly inside x `lo`..`hi` (signed tetrahedra from the origin). */
function volumeBetween(a: App, lo: number, hi: number): number {
  const m = a.mesh()!;
  let six = 0;
  for (let t = 0; t < m.indices.length; t += 3) {
    const [p, q, r] = [0, 1, 2].map((k) => [0, 1, 2].map((c) => m.positions[3 * m.indices[t + k] + c]));
    if ([p, q, r].every((v) => v[0] > lo - 1e-4 && v[0] < hi + 1e-4)) six += p[0] * (q[1] * r[2] - q[2] * r[1]) - p[1] * (q[0] * r[2] - q[2] * r[0]) + p[2] * (q[0] * r[1] - q[1] * r[0]);
  }
  return six / 6;
}

test("F1 (Fusion): a slot cut through a bar leaves two bodies, and the far, bigger piece keeps the bar's name", async () => {
  const a = await fusionF1();
  // The deleted ready-made box was Body 1, so the bar is Body 2. Far piece x 40..100: 60·20·10 = 12000 mm³; near, x 0..30: 6000.
  assert.deepEqual(bodyRows(a), ["Body 2", "Body 3"]);
  assert.ok(close(volumeBetween(a, 40, 100), 12000) && close(volumeBetween(a, 0, 30), 6000), `${volumeBetween(a, 40, 100)}, ${volumeBetween(a, 0, 30)}`);
  assert.equal(a.warning(), null);
  // The slot moved 50 along, to x 80..90: the far piece, 10·20·10 = 2000, is the smaller one now and still Body 2; near, 80·20·10 = 16000.
  const moved = structuredClone(a.doc());
  const cut = moved.timeline.features.at(-1)!;
  for (const p of moved.sketches.find((s) => s.id === cut.intent.parameters.sketch)!.points) p.x += 50;
  (cut.intent.parameters.region as { centroid: number[] }).centroid[0] += 50;
  assert.deepEqual(await volumes(a.doc()), { "Body 2": 12000, "Body 3": 6000 });
  assert.deepEqual(await volumes(moved), { "Body 2": 2000, "Body 3": 16000 }, "the name stays with the far piece");
  assert.ok(await a.close());
});

test("F4 (Fusion): a cut dragged after a body made in its path, then edited, leaves that body whole", async () => {
  const a = await fusionF4();
  assert.deepEqual(bodyRows(a), ["Body 2", "Body 3"]);
  const cut = a.doc().timeline.features.at(-1)!;
  const bar = a.doc().timeline.features.find((f) => f.intent.type === "extrude")!;
  assert.deepEqual(cut.intent.parameters.bodies, [`body:${bar.id}`], "still only the bar");
  // The bar 100·20·10 less the notch 10·15·6 = 19100; the block 20·18·10 = 3600, whole: 22700. Cut too, it would be 10·8·6 = 480 less.
  assert.ok(close(a.volume(), 22700), `${a.volume()}`);
  assert.deepEqual(await volumes(a.doc()), { "Body 2": 19100, "Body 3": 3600 });
  // The numbers can tell: the same cut with the block in its list too takes the 480 from it.
  const both = structuredClone(a.doc());
  both.timeline.features.at(-1)!.intent.parameters.bodies = both.timeline.features.filter((f) => f.intent.type === "extrude" && f.id !== cut.id).map((f) => `body:${f.id}`);
  assert.deepEqual(await volumes(both), { "Body 2": 19100, "Body 3": 3120 });
  assert.equal(a.warning(), null);
  assert.ok(await a.close());
});

test("F5 (Fusion): a pocket made wider under a sketch on its floor keeps the sketch there, centred, with no warning", async () => {
  const a = await fusionF5();
  assert.equal(a.warning(), null, "Fusion: no warning");
  assert.equal(a.error(), "", "no error");
  assert.deepEqual(bodyRows(a), ["Body 1", "Body 2"]);
  // The post still stands on the floor, z = 15, to 15 + 8 = 23, r 4 round (30, 30); the pocket's floor reaches r 13.
  const m = a.mesh()!;
  const ends = (z: number, r: number) => theFace(m, (p) => close(p[2], z) && Math.hypot(p[0] - 30, p[1] - 30) < r + 1e-4, [[30 + r, 30, z]]);
  assert.notEqual(ends(23, 4), ends(15, 4), "the post's two ends");
  assert.ok(ends(15, 13) >= 0, "the pocket's floor, r 13");
  assert.ok(await a.close());
});
