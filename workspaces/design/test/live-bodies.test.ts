// Live bodies while a sketch is edited (live previews batch 4b) and the AI's change drawn before Accept (batch 4c),
// live-bodies.ts: the design as the sketch now leaves it is built on a helper kernel with a body store of its own, kept
// from edit to edit as the app keeps it, and must give exactly the bodies Finish Sketch's rebuild then draws on the
// app's kernel: the same meshes, volumes and failed items, and the same scene where the sketch sees it
// (sketch-place.ts). Hand-worked volumes on a 40 × 30 × 20 box with a round hole cut by an extrude of the sketch;
// seeded sketches of circles extruded as new bodies, joins and cuts, against the rebuild; the helper's one lane; the
// test for "nothing but the sketch changed"; the lines' words by hand. The real app in Chromium:
// apps/fission/e2e/live-sketch-bodies.mjs (4b) and apps/fission/e2e/assistant.mjs (4c).

import { test } from "node:test";
import assert from "node:assert/strict";
import { nodeKernel } from "../../../packages/testing/src/node-kernel.ts";
import { partDocument, type DesignDocument } from "../src/document.ts";
import { extrudeSketch } from "../src/extrude.ts";
import { BodyCache, rebuildTimeline } from "../src/rebuild.ts";
import { joinBodies, shownBodies } from "../src/scene.ts";
import { addSketch, drawCircle } from "../src/sketch.ts";
import { sketchPlaceScene } from "../src/sketch-place.ts";
import { dropResult } from "../src/timeline-preview.ts";
import { insertMove, NO_MOVE } from "../src/move.ts";
import { AI_EXACT_WORDS, AI_SLOW_WORDS, AI_WORKING_WORDS, aiPreviewWords, oneAtATime, sameItemsBut, sketchLiveWords, SKETCH_SLOW_WORDS, SKETCH_WORKING_WORDS } from "../src/live-bodies.ts";
import { rng } from "./timeline-bar-session.ts";

const kernel = nodeKernel();
const helper = nodeKernel();

/** What Finish Sketch then draws: the rebuild on the app's kernel, every body shown, volume, failed items and results. */
async function finished(doc: DesignDocument) {
  const cache = new BodyCache(kernel);
  try {
    const build = await rebuildTimeline(doc, cache, kernel);
    const drawn = await shownBodies(doc, build, cache);
    const failed = doc.timeline.features.filter((f) => build.results[f.id]?.status === "failed").map((f) => f.id);
    return { scene: joinBodies(drawn, build), volume: drawn.reduce((s, b) => s + b.view.volume, 0), failed, results: build.results };
  } finally {
    await cache.close();
  }
}

/** Sketch `id`'s circle `circle` given radius `r`, as a dimension typed on it leaves the sketch (nothing else changes). */
function withRadius(doc: DesignDocument, id: string, circle: string, r: number): DesignDocument {
  return { ...doc, sketches: doc.sketches.map((s) => (s.id !== id ? s : { ...s, curves: s.curves.map((c) => (c.id === circle ? { ...c, radius: r } : c)) })) };
}
/** Sketch `id`'s point `point` put at (x, y), as a drag leaves it. */
function withPoint(doc: DesignDocument, id: string, point: string, x: number, y: number): DesignDocument {
  return { ...doc, sketches: doc.sketches.map((s) => (s.id !== id ? s : { ...s, points: s.points.map((p) => (p.id === point ? { ...p, x, y } : p)) })) };
}

/** Box 1 40 × 30 × 20, Sketch 1 on XY with a circle of radius 5 round (20, 15), Extrude 1 cutting it 20 mm up through Box 1. */
function holedBox() {
  const box = partDocument("box", 40, 30, 20);
  const { doc: s1, id: sketch } = addSketch(box, "XY");
  const { doc: c1, id: circle } = drawCircle(s1, sketch, [20, 15], 5);
  const made = extrudeSketch(c1, sketch, 20, false, undefined, { operation: "cut", bodies: ["body:feature-1"] });
  const centre = made.doc.sketches.find((s) => s.id === sketch)!.points[0].id;
  return { doc: made.doc, sketch, circle, centre, extrude: made.id };
}

test("hand-worked: the hole's radius typed 8 then 12 in the sketch, live, is the box Finish Sketch then draws", async () => {
  const { doc, sketch, circle } = holedBox();
  const cache = BodyCache.onHelperKernel(helper);
  // As drawn: 24000 − π·5²·20 = 24000 − 500π.
  const r5 = await dropResult(helper, cache, doc);
  assert.ok(Math.abs(r5.volume - (24000 - 500 * Math.PI)) < 1e-6, String(r5.volume));
  // Radius 8: 24000 − 1280π = 19978.76…; the store kept from the last one, as while sketching.
  const eight = withRadius(doc, sketch, circle, 8);
  const r8 = await dropResult(helper, cache, eight);
  assert.ok(Math.abs(r8.volume - (24000 - 1280 * Math.PI)) < 1e-6, String(r8.volume));
  const want8 = await finished(eight);
  assert.deepEqual(r8.scene.mesh.positions, want8.scene.mesh.positions);
  assert.deepEqual(r8.failed, []);
  // Radius 16: the hole is wider than the 30 mm box is deep, so the cut opens it in two along y; still a cut, and the
  // same as Finish draws whatever the kernel makes of it (both failed lists alike).
  const big = withRadius(doc, sketch, circle, 16);
  const r16 = await dropResult(helper, cache, big);
  const want16 = await finished(big);
  assert.deepEqual(r16.scene.mesh.positions, want16.scene.mesh.positions);
  assert.deepEqual(r16.failed, want16.failed);
  assert.ok(Math.abs(r16.volume - want16.volume) < 1e-6);
  // Back to 5 (an Undo): the first answer again, to the number.
  const again = await dropResult(helper, cache, doc);
  assert.deepEqual(again.scene.mesh.positions, r5.scene.mesh.positions);
  await cache.close();
});

test("hand-worked: the hole's centre dragged off the box: the cut takes nothing, the box is whole as Finish draws it", async () => {
  const { doc, sketch, centre } = holedBox();
  const cache = BodyCache.onHelperKernel(helper);
  const off = withPoint(doc, sketch, centre, 100, 15);
  const got = await dropResult(helper, cache, off);
  const want = await finished(off);
  assert.deepEqual(got.failed, want.failed);
  assert.deepEqual(got.scene.mesh.positions, want.scene.mesh.positions);
  assert.ok(Math.abs(got.volume - want.volume) < 1e-6, `${got.volume} vs ${want.volume}`);
  // A cut that takes nothing leaves 40 × 30 × 20 whole, or fails it: either way never less than the box's 24000.
  if (got.failed.length === 0) assert.ok(Math.abs(got.volume - 24000) < 1e-6, String(got.volume));
  await cache.close();
});

test("hand-worked: the scene where the sketch sees it, from the live results, is the one from Finish's results", async () => {
  // Box 1, Sketch 1's circle extruded 20 as a body of its own, then Box 1 moved 100 along x: the sketch sees Box 1 back
  // where it was at its place (sketch-place.ts). (A cut's box is made by the cut, after the sketch, so is seen as built.)
  const box = partDocument("box", 40, 30, 20);
  const { doc: s1, id: sketch } = addSketch(box, "XY");
  const { doc: c1, id: circle } = drawCircle(s1, sketch, [20, 15], 5);
  const pinned = extrudeSketch(c1, sketch, 20).doc;
  const doc = withRadius(insertMove(pinned, ["body:feature-1"], { ...NO_MOVE, x: 100 }).doc, sketch, circle, 6);
  const cache = BodyCache.onHelperKernel(helper);
  const got = await dropResult(helper, cache, doc);
  const want = await finished(doc);
  const seen = sketchPlaceScene(got.scene, doc, got.results, sketch);
  const seenWant = sketchPlaceScene(want.scene, doc, want.results, sketch);
  assert.deepEqual(seen.mesh.positions, seenWant.mesh.positions);
  // Built: the box at x 100..140 and the round body at x 14..26; seen from the sketch: the box back at 0..40.
  const xs = (p: readonly number[]) => p.filter((_, i) => i % 3 === 0);
  assert.equal(Math.max(...xs(got.scene.mesh.positions)), 140);
  assert.equal(Math.min(...xs(seen.mesh.positions)), 0);
  assert.equal(Math.max(...xs(seen.mesh.positions)), 40);
  // 24000 + π·6²·20 = 24000 + 720π.
  assert.ok(Math.abs(got.volume - (24000 + 720 * Math.PI)) < 1e-6, String(got.volume));
  await cache.close();
});

test("seeded: 10 sketches of circles extruded as a new body, a join or a cut, edited at random: live is Finish's rebuild, mesh, volume and failed items", async () => {
  const cache = BodyCache.onHelperKernel(helper);
  let checked = 0;
  for (let seed = 1; seed <= 10; seed++) {
    const r = rng(seed);
    let doc = partDocument("box", 10 + Math.round(r() * 40), 10 + Math.round(r() * 40), 5 + Math.round(r() * 20));
    const made = addSketch(doc, "XY");
    doc = made.doc;
    const sketch = made.id;
    const circles: string[] = [];
    for (let k = 0; k < 1 + Math.floor(r() * 3); k++) {
      const c = drawCircle(doc, sketch, [Math.round(r() * 60) - 10, Math.round(r() * 60) - 10], 1 + Math.round(r() * 8));
      doc = c.doc;
      circles.push(c.id);
    }
    const pick = r();
    const choice = pick < 0.34 ? null : { operation: pick < 0.67 ? ("join" as const) : ("cut" as const), bodies: ["body:feature-1"] };
    try {
      doc = extrudeSketch(doc, sketch, 1 + Math.round(r() * 15), r() < 0.3, undefined, choice).doc;
    } catch {
      continue; // an outline the extrude refuses as it is drawn: nothing built from the sketch to follow
    }
    for (let k = 0; k < 4; k++) {
      const circle = circles[Math.floor(r() * circles.length)];
      const centre = doc.sketches.find((s) => s.id === sketch)!.curves.find((c) => c.id === circle)!;
      const next = r() < 0.5 ? withRadius(doc, sketch, circle, 0.5 + Math.round(r() * 20) / 2) : withPoint(doc, sketch, (centre as { centre: string }).centre, Math.round(r() * 60) - 10, Math.round(r() * 60) - 10);
      const got = await dropResult(helper, cache, next);
      const want = await finished(next);
      const what = `seed ${seed} edit ${k}`;
      assert.deepEqual(got.scene.mesh.positions, want.scene.mesh.positions, what);
      assert.ok(Math.abs(got.volume - want.volume) <= 1e-9 * Math.max(1, want.volume), `${what}: ${got.volume} vs ${want.volume}`);
      assert.deepEqual(got.failed, want.failed, what);
      assert.deepEqual(sketchPlaceScene(got.scene, next, got.results, sketch).mesh.positions, sketchPlaceScene(want.scene, next, want.results, sketch).mesh.positions, what);
      checked++;
      if (r() < 0.6) doc = next; // the sketch goes on from here, as edits do
    }
  }
  assert.ok(checked >= 30, `only ${checked} edits checked`);
  await cache.close();
});

test("hand-worked: only the sketch changed (its edits, a drag, a dimension) keeps the live bodies; any other item, its order or the marker doesn't", () => {
  const { doc, sketch, circle, extrude } = holedBox();
  const edited = withRadius(doc, sketch, circle, 7);
  assert.equal(sameItemsBut(doc, edited, sketch), true, "the sketch's own curves changed: the same items");
  assert.equal(sameItemsBut(doc, doc, sketch), true);
  // The sketch's own item changed (renamed): still only the sketch.
  const renamed: DesignDocument = { ...doc, timeline: { ...doc.timeline, features: doc.timeline.features.map((f) => (f.id === sketch ? { ...f, provenance: { ...f.provenance, self: { ...f.provenance.self, label: "Hole" } } } : f)) } };
  assert.equal(sameItemsBut(doc, renamed, sketch), true);
  // The extrude's distance changed: another item.
  const deeper: DesignDocument = { ...doc, timeline: { ...doc.timeline, features: doc.timeline.features.map((f) => (f.id === extrude ? { ...f, intent: { ...f.intent, parameters: { ...f.intent.parameters, distance: 5 } } } : f)) } };
  assert.equal(sameItemsBut(doc, deeper, sketch), false);
  assert.equal(sameItemsBut(doc, deeper, extrude), true, "unless that item is the one asked about");
  // One more item, or the same items in another order, or the marker moved.
  assert.equal(sameItemsBut(doc, insertMove(doc, ["body:feature-1"], { ...NO_MOVE, x: 1 }).doc, sketch), false);
  const swapped: DesignDocument = { ...doc, timeline: { ...doc.timeline, features: [doc.timeline.features[1], doc.timeline.features[0], ...doc.timeline.features.slice(2)] } };
  assert.equal(sameItemsBut(doc, swapped, sketch), false);
  const marked: DesignDocument = { ...doc, timeline: { ...doc.timeline, features: [...doc.timeline.features], marker: doc.timeline.features[0].id } };
  assert.equal(sameItemsBut(doc, marked, sketch), false);
});

test("seeded: the helper's lane runs one job at a time, in the order asked, a failing one holding up nothing", async () => {
  const lane = oneAtATime();
  for (let seed = 1; seed <= 20; seed++) {
    const r = rng(seed);
    let running = 0;
    let most = 0;
    const order: number[] = [];
    const jobs = Array.from({ length: 2 + Math.floor(r() * 8) }, (_, n) => {
      const wait = Math.floor(r() * 4);
      const fails = r() < 0.3;
      return lane(async () => {
        running++;
        most = Math.max(most, running);
        order.push(n);
        for (let k = 0; k < wait; k++) await new Promise((res) => setTimeout(res, 1));
        running--;
        if (fails) throw new Error(`job ${n}`);
        return n;
      }).then(
        (v) => ({ v, fails }),
        (e: Error) => ({ v: e.message, fails }),
      );
    });
    const got = await Promise.all(jobs);
    assert.equal(most, 1, `seed ${seed}: two jobs at once`);
    assert.deepEqual(order, got.map((_, n) => n), `seed ${seed}: out of order`);
    got.forEach((g, n) => assert.equal(g.v, g.fails ? `job ${n}` : n, `seed ${seed} job ${n}`));
  }
});

test("hand-worked: the lines' words", () => {
  const { doc, extrude } = holedBox();
  const none = new Set<string>();
  // A sketch's live bodies say nothing once drawn (they are the preview), unless the sketch makes an item fail.
  assert.equal(sketchLiveWords(doc, none, { kind: "exact", failed: [] }), "");
  assert.equal(sketchLiveWords(doc, none, { kind: "exact", failed: [extrude] }), "As the sketch is now, Extrude 1 would fail.");
  assert.equal(sketchLiveWords(doc, new Set([extrude]), { kind: "exact", failed: [extrude] }), "", "failing already: the bar marks it");
  assert.equal(sketchLiveWords(doc, none, { kind: "working" }), SKETCH_WORKING_WORDS);
  assert.equal(sketchLiveWords(doc, none, { kind: "slow" }), SKETCH_SLOW_WORDS);
  assert.equal(sketchLiveWords(doc, none, { kind: "refused", why: "the helper stopped." }), "No live bodies: the helper stopped.");
  // The AI's preview always says it is one.
  assert.equal(aiPreviewWords(doc, none, { kind: "exact", failed: [] }), AI_EXACT_WORDS);
  assert.equal(aiPreviewWords(doc, none, { kind: "exact", failed: [extrude] }), `${AI_EXACT_WORDS} Extrude 1 would fail.`);
  assert.equal(aiPreviewWords(doc, none, { kind: "working" }), AI_WORKING_WORDS);
  assert.equal(aiPreviewWords(doc, none, { kind: "slow" }), AI_SLOW_WORDS);
  assert.equal(aiPreviewWords(doc, none, { kind: "refused", why: "no flat face XY." }), "No preview: no flat face XY.");
});

test("a corner dragged across the far side (a bow-tie): the live bodies are what letting go leaves, the extrude kept (app-wide hunt 2026-12-22, A1-3)", async () => {
  // Box 1 40 × 30 × 20 (24,000 mm³) and, apart, four free lines making a quad (100, 0) (130, 1) (131, 20) (99, 21),
  // extruded 10 mm: by the shoelace formula its area is 620 mm², so 6,200 mm³ and 30,200 in all. Corner 1 dragged to
  // (115, 40) crosses the far side: the outline crosses itself, so letting go keeps the extrude's last shape (settleKept).
  const { dragTo } = await import("../src/point-drag.ts");
  const { drawLine } = await import("../src/sketch.ts");
  const { settleKept } = await import("../src/rebuild.ts");
  const { sketchEditResult } = await import("../src/timeline-preview.ts");
  const { doc: s1, id } = addSketch(partDocument("box", 40, 30, 20), "XY");
  const pts = (d: DesignDocument) => d.sketches.find((s) => s.id === id)!.points;
  let d = drawLine(s1, id, [100, 0], [130, 1]).doc;
  const [p0, p1] = pts(d).map((p) => p.id);
  d = drawLine(d, id, p1, [131, 20]).doc;
  const p2 = pts(d)[2].id;
  d = drawLine(d, id, p2, [99, 21]).doc;
  d = drawLine(d, id, pts(d)[3].id, p0).doc;
  const before = extrudeSketch(d, id, 10).doc;
  const helperCache = new BodyCache(helper);
  try {
    const was = await dropResult(helper, helperCache, before);
    assert.ok(Math.abs(was.volume - 30200) < 1e-6, `before: ${was.volume}`);
    const dragged = await dragTo(kernel, before, id, p0, [115, 40], 0.5);
    assert.equal(dragged.refused, null);
    // Built raw (the bug): the extrude fails and only the box is left. The check that this test can fail.
    const raw = await dropResult(helper, helperCache, dragged.doc);
    assert.deepEqual(raw.failed.length, 1);
    // Live: settled first, as letting go records it.
    const live = await sketchEditResult(helper, helperCache, before, dragged.doc);
    const end = await finished(await settleKept(kernel, before, dragged.doc));
    assert.deepEqual(live.failed, [], "nothing said to fail");
    assert.deepEqual(end.failed, []);
    assert.ok(Math.abs(live.volume - 30200) < 1e-6 && Math.abs(end.volume - 30200) < 1e-6, `live ${live.volume}, let go ${end.volume}: the last shape kept`);
    assert.deepEqual(live.scene.bodies.map((b) => [b.body, b.view.volume]), end.scene.bodies.map((b) => [b.body, b.view.volume]));
  } finally {
    await helperCache.close();
  }
});
