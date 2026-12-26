// The 22 Dec 2026 app hunt's preview findings (bug-reports #36), each a run of the hunt's own journey that failed
// before its fix, in the real Design workspace on the real kernel, with the helper kernel the exact previews use:
// A2-1: Edit feature on an Extrude of two profiles previews both, as OK makes them (it built the first alone).
// A2-2: an edited Combine's exact preview puts a sketch whose face the edit removes where it last was, as OK does.
// A2-3: a sketch corner dragged so the outline crosses itself: the live bodies are what letting go keeps (the extrude
//   keeps its last shape), not "would fail" and the extrude gone.
// A2-4: Edit feature on a suppressed Box says its body isn't drawn, rather than "the body as OK makes it".
// A2-6: Edit feature on a Move with an extrude built on the moved box previews the extrude moved too.
// Volumes by hand beside each.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { DisplayMesh } from "@fission/core";
import { addSketch, drawRectangle, extrudeSketch, insertCombine, insertMove, insertPreset, NO_MOVE, partDocument, setCombineShown, suppressItem, type DesignDocument } from "@fission/design";
import { EXACT_WORDS, NOT_DRAWN_WORDS, SOME_HIDDEN_WORDS } from "../../../workspaces/design/src/edit-preview.ts";
import { setExtrudeOperation } from "../../../workspaces/design/src/extrude.ts";
import { MOVE_EXACT_WORDS, MOVE_LATER_WORDS } from "../../../workspaces/design/src/move-tool.ts";
import { BodyCache, rebuildTimeline } from "../../../workspaces/design/src/rebuild.ts";
import { shownBodies } from "../../../workspaces/design/src/scene.ts";
import { hideBody } from "../../../workspaces/design/src/timeline-edits.ts";
import { app, kernel, meshVolume } from "./design-app.ts";
import { extrudeSeveral } from "./several-hunt-a-lib.ts";

setCombineShown(true);
type App = Awaited<ReturnType<typeof app>>;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The mesh's volume to 0.001 mm³ and its box's top (z), or null for none. */
function measure(m: DisplayMesh | null): { volume: number; top: number } | null {
  if (m === null || m.positions.length === 0) return null;
  let top = -Infinity;
  for (let i = 2; i < m.positions.length; i += 3) top = Math.max(top, m.positions[i]);
  return { volume: Math.round(meshVolume(m) * 1000) / 1000, top: Math.round(top * 1000) / 1000 };
}
async function settle(a: App) {
  for (let i = 0; i < 3; i++) {
    await wait(150);
    await a.settle();
  }
}
async function typeInto(a: App, sel: string, text: string) {
  const el = a.$(sel) as HTMLInputElement | null;
  if (el === null) throw new Error(`no ${sel}`);
  el.value = text;
  el.dispatchEvent(new a.window.Event("input", { bubbles: true }) as unknown as Event);
  await settle(a);
}
const words = (a: App, sel: string) => (a.$(sel) as HTMLElement | null)?.textContent ?? "";

/** Create sketch on the level face at height `z` nearest `x`, as the app records it (a click on that face). */
async function faceSketch(doc: DesignDocument, x: number, z: number): Promise<{ doc: DesignDocument; id: string }> {
  const cache = new BodyCache(kernel);
  const built = await rebuildTimeline(doc, cache, kernel);
  const drawn = await shownBodies(doc, built, cache);
  let k = 0;
  let best = -1;
  let far = Infinity;
  for (const d of drawn) {
    d.view.face_normals.forEach((n, i) => {
      const m = d.view.face_centroids[i];
      if (n && n[2] > 0.9 && Math.abs(m[2] - z) < 1e-6 && Math.abs(m[0] - x) < far) (far = Math.abs(m[0] - x)), (best = k + i);
    });
    k += d.view.face_normals.length;
  }
  await cache.close();
  const a = await app(doc);
  (a.$("#create-sketch") as HTMLElement).click();
  await a.settle();
  await a.pick({ face: best });
  await a.settle();
  const out = a.doc();
  const id = out.timeline.features.filter((f) => f.id.startsWith("sketch-")).at(-1)!.id;
  await a.close();
  return { doc: out, id };
}

/** OK in panel `sel`, then the bodies as the rebuild made them. */
async function okThen(a: App, sel: string) {
  (a.$(sel) as HTMLElement).click();
  await settle(a);
  return measure(a.mesh());
}

test("A2-1: Edit feature on an Extrude of two squares apart previews both, as OK makes them", async () => {
  // A 5 mm box, then one sketch with two 10 × 10 squares apart, extruded together 10 high: 125 + 2 · 1000 = 2125 mm³;
  // at 20 high 125 + 2 · 2000 = 4125.
  const s = addSketch(partDocument("box", 5, 5, 5));
  let doc = drawRectangle(s.doc, s.id, [20, 0], [30, 10]).doc;
  doc = drawRectangle(doc, s.id, [40, 0], [50, 10]).doc;
  const a = await app(doc, undefined, { helper: true });
  await extrudeSeveral(a as never, [[25, 5], [45, 5]], "10");
  assert.equal(measure(a.mesh())?.volume, 2125);
  const id = a.doc().timeline.features.at(-1)!.id;
  await a.menu(id, "edit");
  await typeInto(a, "#feature-edit input[inputmode=decimal]", "20");
  const panel = a.$("#feature-edit") as HTMLElement;
  assert.equal(Number(panel.dataset.previewVolume).toFixed(3), "4000.000", "both profiles built");
  assert.ok(words(a, "#feature-edit").includes(EXACT_WORDS), words(a, "#feature-edit"));
  // The sketch offers two regions, so its extrude is drawn see-through over them and its two bodies are out of the way.
  assert.deepEqual(measure((a.extrudeShown() as { preview: DisplayMesh | null } | null)?.preview ?? null), { volume: 4000, top: 20 });
  assert.equal(measure(a.mesh())?.volume, 125, "neither old body left standing in the preview");
  assert.deepEqual(await okThen(a, "#feature-edit-ok"), { volume: 4125, top: 20 });
  await a.close();
});

test("A2-1: two squares of two sketches that share a side preview as the one body OK makes", async () => {
  // Squares x 20..30 and 30..40 in a sketch each, extruded together 10 → 20: one body 20 × 10 × 20 = 4000, and the
  // 5 mm box 125. Drawn apart, the shared wall would be drawn inside it.
  const s = addSketch(partDocument("box", 5, 5, 5));
  const t = addSketch(drawRectangle(s.doc, s.id, [20, 0], [30, 10]).doc);
  const a = await app(drawRectangle(t.doc, t.id, [30, 0], [40, 10]).doc, undefined, { helper: true });
  await extrudeSeveral(a as never, [[25, 5], [35, 5]], "10");
  assert.equal(measure(a.mesh())?.volume, 2125);
  await a.menu(a.doc().timeline.features.at(-1)!.id, "edit");
  await typeInto(a, "#feature-edit input[inputmode=decimal]", "20");
  const panel = a.$("#feature-edit") as HTMLElement;
  assert.equal(panel.dataset.previewWay, "in-place");
  const preview = measure(a.mesh());
  const triangles = a.mesh()!.indices.length;
  assert.deepEqual(preview, { volume: 4125, top: 20 });
  assert.deepEqual(await okThen(a, "#feature-edit-ok"), preview);
  assert.equal(a.mesh()!.indices.length, triangles, "the same faces: no wall inside");
  await a.close();
});

test("A2-1: two squares of two sketches apart preview in place as the two bodies OK makes", async () => {
  // Squares x 20..30 and 40..50 in a sketch each, 10 → 20 high: 2 · 2000 and the 5 mm box: 4125 mm³.
  const s = addSketch(partDocument("box", 5, 5, 5));
  const t = addSketch(drawRectangle(s.doc, s.id, [20, 0], [30, 10]).doc);
  const a = await app(drawRectangle(t.doc, t.id, [40, 0], [50, 10]).doc, undefined, { helper: true });
  await extrudeSeveral(a as never, [[25, 5], [45, 5]], "10");
  await a.menu(a.doc().timeline.features.at(-1)!.id, "edit");
  await typeInto(a, "#feature-edit input[inputmode=decimal]", "20");
  assert.equal((a.$("#feature-edit") as HTMLElement).dataset.previewWay, "in-place");
  const preview = measure(a.mesh());
  assert.deepEqual(preview, { volume: 4125, top: 20 });
  assert.deepEqual(await okThen(a, "#feature-edit-ok"), preview);
  await a.close();
});

test("A2-1: one of the extrude's two bodies hidden: both are previewed see-through, and nothing claims to be exact", async () => {
  // The two squares apart again, the second body hidden. At 20 high the shapes are 2 · 2000 = 4000 mm³; the view keeps
  // the 5 mm box and the first body as it was, 125 + 1000 = 1125.
  const s = addSketch(partDocument("box", 5, 5, 5));
  const t = addSketch(drawRectangle(s.doc, s.id, [20, 0], [30, 10]).doc);
  const made = await app(drawRectangle(t.doc, t.id, [40, 0], [50, 10]).doc, undefined, { helper: true });
  await extrudeSeveral(made as never, [[25, 5], [45, 5]], "10");
  const doc = made.doc();
  await made.close();
  const id = doc.timeline.features.at(-1)!.id;
  const bodies = Object.keys((await rebuildTimeline(doc, new BodyCache(kernel), kernel)).bodies).filter((b) => b !== "body:feature-1");
  assert.equal(bodies.length, 2);
  const a = await app(hideBody(doc, bodies[1], true), undefined, { helper: true });
  await a.menu(id, "edit");
  await typeInto(a, "#feature-edit input[inputmode=decimal]", "20");
  assert.equal((a.$("#feature-edit") as HTMLElement).dataset.previewWay, "see-through");
  assert.ok(words(a, "#feature-edit").includes(SOME_HIDDEN_WORDS), words(a, "#feature-edit"));
  assert.deepEqual(measure((a.extrudeShown() as { preview: DisplayMesh | null } | null)?.preview ?? null), { volume: 4000, top: 20 });
  assert.equal(measure(a.mesh())?.volume, 1125);
  // OK: the box and the first body at 20 high, 125 + 2000; the second stays hidden.
  assert.deepEqual(await okThen(a, "#feature-edit-ok"), { volume: 2125, top: 20 });
  await a.close();
});

test("A2-2: an edited Combine's exact preview keeps a lost sketch plane where it last was, as OK does", async () => {
  // Box 40 × 30 × 20 with a 10 mm notch cut from its left side (z 5..15); a 10 × 10 sketch on its top, extruded 5
  // (a 500 mm³ boss); the box made 30 high (the boss at z 30..35); the Cut changed to Intersect: the top face goes,
  // so the sketch's plane stays where it last was, z 30, and the boss is at z 30..35 in the preview as after OK.
  let doc = partDocument("box", 40, 30, 20);
  const b2 = insertPreset(doc, "box", 10, 10, 10);
  doc = insertMove(b2.doc, [`body:${b2.id}`], { ...NO_MOVE, x: -5, y: 10, z: 5 }).doc;
  const c = insertCombine(doc, "body:feature-1", [`body:${b2.id}`], "cut");
  const s = await faceSketch(c.doc, 20, 20);
  doc = extrudeSketch(drawRectangle(s.doc, s.id, [5, 5], [15, 15]).doc, s.id, 5).doc;
  const a = await app(doc, undefined, { helper: true });
  await a.menu("feature-1", "edit");
  await typeInto(a, "#edit-height", "30");
  (a.$("#feature-edit-ok") as HTMLElement).click();
  await settle(a);
  await a.menu(c.id, "edit");
  const op = a.$("#combine-operation") as HTMLSelectElement;
  op.value = "intersect";
  op.dispatchEvent(new a.window.Event("change", { bubbles: true }) as unknown as Event);
  await settle(a);
  await settle(a);
  const preview = measure(a.mesh());
  (a.$("#combine-ok") as HTMLElement).click();
  await settle(a);
  if (a.$("#cut-ask-go") && words(a, "#cut-ask-words")) (a.$("#cut-ask-go") as HTMLElement).click();
  await settle(a);
  const ok = measure(a.mesh());
  assert.equal(ok?.top, 35, "OK: the boss on the plane where it last was, z 30..35");
  assert.deepEqual(preview, ok, "the preview is what OK makes");
  await a.close();
});

test("A2-3: a sketch dragged so its outline crosses itself previews what letting go keeps", async () => {
  // A 5 mm box (125) and a 20 × 20 square extruded 10 (4000): 4125 mm³. The corner (40, 20) dragged to (10, 10)
  // crosses the opposite side: letting go keeps the extrude's last shape, so 4125 during the drag too.
  const s = addSketch(partDocument("box", 5, 5, 5));
  let doc = drawRectangle(s.doc, s.id, [20, 0], [40, 20]).doc;
  doc = extrudeSketch(doc, s.id, 10).doc;
  const a = await app(doc, undefined, { helper: true });
  assert.equal(measure(a.mesh())?.volume, 4125);
  await a.menu(s.id, "edit-sketch");
  await a.key("clear-selection");
  const grab = a.drawings().flatMap((d) => (d as { editing?: { grab?: [number, number][] } }).editing?.grab ?? []);
  const k = grab.findIndex((p) => p[0] === 40 && p[1] === 20);
  assert.ok(k >= 0, "the corner is grabbed");
  a.pointer("grab", [40, 20], { grab: k } as never);
  await a.settle();
  a.pointer("drag", [30, 20]);
  await a.settle();
  a.pointer("drag", [10, 10]);
  await settle(a);
  await wait(400);
  await settle(a);
  assert.equal(measure(a.mesh())?.volume, 4125, "during the drag: the extrude kept, as letting go keeps it");
  const line = a.$("#sketch-live-line") as HTMLElement | null;
  assert.ok(line === null || line.hidden || !/would fail/.test(line.textContent ?? ""), `no "would fail": ${line?.textContent}`);
  a.pointer("drop", [10, 10]);
  await settle(a);
  assert.equal(measure(a.mesh())?.volume, 4125, "after letting go");
  await a.close();
});

test("A2-4: Edit feature on a suppressed Box says its body isn't drawn", async () => {
  const p = insertPreset(partDocument("box", 5, 5, 5), "box", 10, 10, 10);
  const a = await app(suppressItem(p.doc, p.id, true));
  await a.menu(p.id, "edit");
  await typeInto(a, "#edit-height", "20");
  assert.ok(words(a, "#feature-edit").includes(NOT_DRAWN_WORDS), words(a, "#feature-edit"));
  await a.close();
});

/** Box 40 × 30 × 20 moved x 10, then a 10 × 10 sketch on its top (x 20..30), for something to be built on. */
async function movedBoxWithSketch() {
  const m = insertMove(partDocument("box", 40, 30, 20), ["body:feature-1"], { ...NO_MOVE, x: 10 });
  const s = await faceSketch(m.doc, 30, 20);
  return { move: m.id, sketch: s.id, doc: drawRectangle(s.doc, s.id, [20, 5], [30, 15]).doc };
}
/** The mesh's lowest and highest x, to 0.001 mm. */
const acrossX = (m: DisplayMesh | null) => {
  const xs = (m?.positions ?? []).filter((_, i) => i % 3 === 0);
  return [Math.min(...xs), Math.max(...xs)].map((x) => Math.round(x * 1000) / 1000);
};

test("A2-6: Edit feature on a Move with an extrude built on the moved box previews the extrude moved too", async () => {
  // The boss, 10 × 10 × 5 = 500, follows the box: 24000 + 500 at x 60..100, as OK makes it.
  const d = await movedBoxWithSketch();
  const a = await app(extrudeSketch(d.doc, d.sketch, 5).doc, undefined, { helper: true });
  await a.menu(d.move, "edit");
  await typeInto(a, "#move-x", "60");
  const later = a.$("#move-later") as HTMLElement;
  assert.equal(later.hidden, false);
  assert.equal(later.textContent, MOVE_EXACT_WORDS);
  assert.deepEqual(measure(a.mesh()), { volume: 24500, top: 25 });
  assert.deepEqual(acrossX(a.mesh()), [60, 100], "nothing left at the old place (x 10..50)");
  // Typed back to what it was: nothing to preview, and no words.
  await typeInto(a, "#move-x", "10");
  assert.equal(later.hidden, true);
  assert.deepEqual(acrossX(a.mesh()), [10, 50]);
  await typeInto(a, "#move-x", "60");
  const preview = [measure(a.mesh()), acrossX(a.mesh())];
  assert.deepEqual([await okThen(a, "#move-ok"), acrossX(a.mesh())], preview);
  await a.close();
});

test("A2-6: a Cut after an edited Move is previewed as OK makes it", async () => {
  // Box 40 × 30 × 20 (24000) moved x 10, then a 10 × 10 pocket 5 deep cut in its top. Moved x 60
  // instead, the pocket goes with it: 23500 at x 60..100.
  const d = await movedBoxWithSketch();
  const e = extrudeSketch(d.doc, d.sketch, 5, true);
  const a = await app(setExtrudeOperation(e.doc, e.id, { operation: "cut", bodies: ["body:feature-1"] }), undefined, { helper: true });
  assert.equal(measure(a.mesh())?.volume, 23500);
  await a.menu(d.move, "edit");
  await typeInto(a, "#move-x", "60");
  assert.deepEqual([measure(a.mesh())?.volume, acrossX(a.mesh())], [23500, [60, 100]]);
  const preview = [measure(a.mesh()), acrossX(a.mesh())];
  assert.deepEqual([await okThen(a, "#move-ok"), acrossX(a.mesh())], preview);
  await a.close();
});

test("A2-6: with no helper kernel an edited Move says its preview leaves the items after it where they are", async () => {
  const d = await movedBoxWithSketch();
  const a = await app(extrudeSketch(d.doc, d.sketch, 5).doc);
  await a.menu(d.move, "edit");
  await typeInto(a, "#move-x", "60");
  assert.equal((a.$("#move-later") as HTMLElement).textContent, MOVE_LATER_WORDS);
  await a.close();
});

test("A2-6: an edited Move dragged moves at once and asks no kernel until the drag rests; Snap puts the result away", async () => {
  const d = await movedBoxWithSketch();
  const a = await app(extrudeSketch(d.doc, d.sketch, 5).doc, undefined, { helper: true });
  await a.menu(d.move, "edit");
  const panel = a.$("#move-panel") as HTMLElement;
  // Each step of the drag is drawn before anything is awaited: the box at once, the boss where it was (x 20..30).
  for (const amount of [10, 30, 50]) {
    void a.movePointer({ handle: "x", amount, done: false } as never);
    assert.deepEqual(acrossX(a.mesh()), [Math.min(10 + amount, 20), 50 + amount], `${amount} mm: the box moved at once`);
    assert.equal(panel.dataset.previewState, "working");
  }
  await a.movePointer({ handle: "x", amount: 50, done: true } as never);
  await settle(a);
  assert.equal(panel.dataset.previewState, "exact");
  assert.equal(Number(panel.dataset.previewVolume).toFixed(3), "24500.000");
  assert.deepEqual(acrossX(a.mesh()), [60, 100]);
  // Snap puts the result away (a pick is read on the bodies as numbered in the scene), and leaving Snap brings it back.
  (a.$("#move-snap") as HTMLElement).click();
  await settle(a);
  assert.equal(panel.dataset.previewState, "");
  assert.deepEqual(acrossX(a.mesh()), [20, 100], "the box moved, the boss as built");
  (a.$("#move-snap") as HTMLElement).click();
  await settle(a);
  assert.deepEqual(acrossX(a.mesh()), [60, 100]);
  // Cancel: everything as it was, and nothing recorded.
  const before = a.doc();
  (a.$("#move-cancel") as HTMLElement).click();
  await settle(a);
  assert.deepEqual(acrossX(a.mesh()), [10, 50]);
  assert.equal(a.doc(), before);
  await a.close();
});
