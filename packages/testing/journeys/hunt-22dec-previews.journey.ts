// The 22 Dec 2026 app hunt's preview findings (bug-reports #36), each a run of the hunt's own journey that failed
// before its fix, in the real Design workspace on the real kernel, with the helper kernel the exact previews use:
// A2-1: Edit feature on an Extrude of two profiles shows both (it built the first alone and claimed "the body as OK makes it").
// A2-2: an edited Combine's exact preview puts a sketch whose face the edit removes where it last was, as OK does.
// A2-3: a sketch corner dragged so the outline crosses itself: the live bodies are what letting go keeps (the extrude
//   keeps its last shape), not "would fail" and the extrude gone.
// A2-4: Edit feature on a suppressed Box says its body isn't drawn, rather than "the body as OK makes it".
// A2-6: Edit feature on a Move with an extrude built on the moved box says the preview shows only the Move.
// Volumes by hand beside each.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { DisplayMesh } from "@fission/core";
import { addSketch, drawRectangle, extrudeSketch, insertCombine, insertMove, insertPreset, NO_MOVE, partDocument, setCombineShown, suppressItem, type DesignDocument } from "@fission/design";
import { EXACT_SEVERAL_WORDS, NOT_DRAWN_WORDS } from "../../../workspaces/design/src/edit-preview.ts";
import { MOVE_LATER_WORDS } from "../../../workspaces/design/src/move-tool.ts";
import { BodyCache, rebuildTimeline } from "../../../workspaces/design/src/rebuild.ts";
import { shownBodies } from "../../../workspaces/design/src/scene.ts";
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

test("A2-1: Edit feature on an Extrude of two squares previews both, as OK makes them", async () => {
  // A 5 mm box, then one sketch with two 10 × 10 squares apart, extruded together 10 high: 125 + 2 · 1000 = 2125 mm³.
  const s = addSketch(partDocument("box", 5, 5, 5));
  let doc = drawRectangle(s.doc, s.id, [20, 0], [30, 10]).doc;
  doc = drawRectangle(doc, s.id, [40, 0], [50, 10]).doc;
  const a = await app(doc, undefined, { helper: true });
  await extrudeSeveral(a as never, [[25, 5], [45, 5]], "10");
  assert.equal(measure(a.mesh())?.volume, 2125);
  const id = a.doc().timeline.features.at(-1)!.id;
  await a.menu(id, "edit");
  await typeInto(a, "#feature-edit input[inputmode=decimal]", "20");
  // Both squares, 2 · 10 · 10 · 20 = 4,000, before OK, and with the 125 box after it.
  assert.ok(words(a, "#feature-edit").includes(EXACT_SEVERAL_WORDS), words(a, "#feature-edit"));
  assert.equal(Number((a.$("#feature-edit") as HTMLElement).dataset.previewVolume), 4000);
  assert.equal(measure(a.mesh())?.volume, 125, "the bodies it makes are put away for the preview, both of them");
  (a.$("#feature-edit-ok") as HTMLElement).click();
  await settle(a);
  assert.equal(measure(a.mesh())?.volume, 4125);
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

test("A2-6: Edit feature on a Move with an extrude built on the moved box says the preview shows only the Move", async () => {
  // Box 40 × 30 × 20 moved x 10; a 10 × 10 sketch on its top extruded 5 (a boss that follows the box on OK).
  const m = insertMove(partDocument("box", 40, 30, 20), ["body:feature-1"], { ...NO_MOVE, x: 10 });
  const s = await faceSketch(m.doc, 30, 20);
  const doc = extrudeSketch(drawRectangle(s.doc, s.id, [5, 5], [15, 15]).doc, s.id, 5).doc;
  const a = await app(doc);
  await a.menu(m.id, "edit");
  await typeInto(a, "#move-x", "60");
  const later = a.$("#move-later") as HTMLElement;
  assert.equal(later.hidden, false);
  assert.equal(later.textContent, MOVE_LATER_WORDS);
  await a.close();
});
