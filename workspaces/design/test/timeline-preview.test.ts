// Timeline drag previews (live previews batch 4, timeline-preview.ts): while the marker or an item is dragged, the
// design as letting go leaves it (`barEdit`'s own edit) is built on a helper kernel with a body store of its own, and
// must give exactly the bodies the drop's own rebuild then draws on the app's kernel: the same meshes, volumes and
// failed items. Hand-worked volumes on a 40 × 30 × 20 box beside each case; seeded designs of boxes and Moves, with
// random marker places and reorders, against the drop's rebuild, the helper's store kept from drag to drag as the
// app keeps it; the line's words by hand. The real app in Chromium: apps/fission/e2e/timeline-preview.mjs.

import { test } from "node:test";
import assert from "node:assert/strict";
import { nodeKernel } from "../../../packages/testing/src/node-kernel.ts";
import { insertPreset, partDocument, type DesignDocument } from "../src/document.ts";
import { insertMove, NO_MOVE } from "../src/move.ts";
import { insertCombine } from "../src/combine.ts";
import { BodyCache, rebuildTimeline } from "../src/rebuild.ts";
import { joinBodies, shownBodies } from "../src/scene.ts";
import { barEdit, type BarAction } from "../src/timeline-bar.ts";
import { DROP_EXACT_WORDS, DROP_SLOW_WORDS, DROP_WORKING_WORDS, dropPreviewWords, dropResult, namesOf } from "../src/timeline-preview.ts";
import { rng } from "./timeline-bar-session.ts";

const kernel = nodeKernel();
const helper = nodeKernel();

/** What the app draws once the drop is recorded: its rebuild on the app's kernel, every body shown, volume and failed items. */
async function afterDrop(doc: DesignDocument) {
  const cache = new BodyCache(kernel);
  try {
    const build = await rebuildTimeline(doc, cache, kernel);
    const drawn = await shownBodies(doc, build, cache);
    const failed = doc.timeline.features.filter((f) => build.results[f.id]?.status === "failed").map((f) => f.id);
    return { scene: joinBodies(drawn, build), volume: drawn.reduce((s, b) => s + b.view.volume, 0), failed };
  } finally {
    await cache.close();
  }
}

/** The drop `a` on `doc`, as the bar's drag would make it: the edited design, or null when it changes nothing or is refused. */
function dropped(doc: DesignDocument, a: BarAction): DesignDocument | null {
  const r = barEdit(doc, a, null);
  return r.kind === "edit" ? r.doc : null;
}

/** Box 40 × 30 × 20 (feature-1), Box 2 10 × 10 × 10 (feature-2) and Box 2 moved 100 mm along x (feature-3). */
function twoBoxes(): DesignDocument {
  let doc = partDocument("box", 40, 30, 20);
  const { doc: d2, id } = insertPreset(doc, "box", 10, 10, 10);
  doc = insertMove(d2, [`body:${id}`], { ...NO_MOVE, x: 100 }).doc;
  return doc;
}

test("hand-worked: the marker dragged back previews only what is built before it, as the drop then draws", async () => {
  const doc = twoBoxes();
  const cache = BodyCache.onHelperKernel(helper);
  // Place 1: only the 40 × 30 × 20 box, 24000 mm³.
  const one = dropped(doc, { kind: "marker", place: 1 })!;
  const p1 = await dropResult(helper, cache, one);
  assert.ok(Math.abs(p1.volume - 24000) < 1e-6, String(p1.volume));
  assert.deepEqual(p1.failed, []);
  // Place 2: and Box 2 where it was inserted, 24000 + 1000; place 0: nothing at all.
  const p2 = await dropResult(helper, cache, dropped(doc, { kind: "marker", place: 2 })!);
  assert.ok(Math.abs(p2.volume - 25000) < 1e-6, String(p2.volume));
  const p0 = await dropResult(helper, cache, dropped(doc, { kind: "marker", place: 0 })!);
  assert.equal(p0.volume, 0);
  assert.equal(p0.scene.mesh.positions.length, 0);
  // Each the same mesh, to the number, as the drop's rebuild draws.
  for (const [next, got] of [[one, p1]] as const) assert.deepEqual(got.scene.mesh.positions, (await afterDrop(next)).scene.mesh.positions);
  // The marker at place 2 leaves Box 2 unmoved at x 0..10; the whole design has it at x 100..110.
  const xs = (p: readonly number[]) => p.filter((_, i) => i % 3 === 0);
  assert.equal(Math.max(...xs(p2.scene.mesh.positions)), 40);
  const all = await dropResult(helper, cache, doc);
  assert.equal(Math.max(...xs(all.scene.mesh.positions)), 110);
});

test("hand-worked: Box 2 dragged before the first box previews the same bodies, in the drop's order, as the drop draws", async () => {
  const doc = twoBoxes();
  const next = dropped(doc, { kind: "item", id: "feature-2", place: 0 })!;
  assert.deepEqual(next.timeline.features.map((f) => f.id), ["feature-2", "feature-1", "feature-3"]);
  const cache = BodyCache.onHelperKernel(helper);
  const got = await dropResult(helper, cache, next);
  const want = await afterDrop(next);
  assert.ok(Math.abs(got.volume - 25000) < 1e-6);
  assert.deepEqual(got.scene.mesh.positions, want.scene.mesh.positions);
  assert.deepEqual(got.scene.bodies.map((b) => b.body), want.scene.bodies.map((b) => b.body));
  // The Move can't go before the box it moves: refused, so nothing to preview.
  assert.equal(dropped(doc, { kind: "item", id: "feature-3", place: 1 }), null);
});

test("hand-worked: an Intersect of boxes apart fails in the preview as in the drop, and the line names it only when it doesn't fail already", async () => {
  // Box 1 40 × 30 × 20 at the origin, Box 2 10 × 10 × 10 moved 100 mm along x, then Combine 1 keeping their overlap:
  // there is none, so Combine 1 fails. (A drop that would newly fail an item is refused by the bar's own rules in every
  // case tried: "Move 1 can't go before Combine 1: Combine 1 uses Box 2 as it is before Move 1".)
  const { doc: d3, id: box2 } = insertPreset(partDocument("box", 40, 30, 20), "box", 10, 10, 10);
  const moved = insertMove(d3, [`body:${box2}`], { ...NO_MOVE, x: 100 }).doc;
  const doc = insertCombine(moved, "body:feature-1", [`body:${box2}`], "intersect", true).doc;
  const ids = doc.timeline.features.map((f) => f.id);
  // The marker dragged back before Combine 1, then forward past it again (the design as it is, marker at the end).
  const back = dropped(moveMarkerTo(doc, 3), { kind: "marker", place: 4 })!;
  const cache = BodyCache.onHelperKernel(helper);
  const got = await dropResult(helper, cache, back);
  const want = await afterDrop(back);
  assert.deepEqual(got.failed, [ids[3]]);
  assert.deepEqual(want.failed, got.failed);
  assert.ok(Math.abs(got.volume - 25000) < 1e-6, String(got.volume)); // both boxes, untouched
  assert.deepEqual(got.scene.mesh.positions, want.scene.mesh.positions);
  // Dragged from a marker before it (Combine 1 not built, so not failing now): named. From the end (failing now): not.
  assert.equal(dropPreviewWords(back, new Set(), { kind: "exact", failed: got.failed }), `${DROP_EXACT_WORDS} Combine 1 would fail.`);
  assert.equal(dropPreviewWords(back, new Set([ids[3]]), { kind: "exact", failed: got.failed }), DROP_EXACT_WORDS);
  await cache.close();
});

/** `doc` with its marker at place `place`, as the marker's drop makes it. */
function moveMarkerTo(doc: DesignDocument, place: number): DesignDocument {
  return dropped(doc, { kind: "marker", place }) ?? doc;
}

test("seeded: 12 designs of boxes and Moves, random marker places and reorders: the preview is the drop's rebuild, mesh, volume and failed items, the helper's store kept from drag to drag", async () => {
  const cache = BodyCache.onHelperKernel(helper);
  let checked = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const r = rng(seed);
    const n = 2 + Math.floor(r() * 3);
    let doc = partDocument("box", 5 + Math.round(r() * 40), 5 + Math.round(r() * 40), 5 + Math.round(r() * 40));
    for (let i = 1; i < n; i++) {
      const { doc: d, id } = insertPreset(doc, "box", 5 + Math.round(r() * 30), 5 + Math.round(r() * 30), 5 + Math.round(r() * 30));
      doc = r() < 0.6 ? insertMove(d, [`body:${id}`], { ...NO_MOVE, x: Math.round((r() - 0.5) * 80), z: Math.round(r() * 30) }).doc : d;
    }
    const count = doc.timeline.features.length;
    for (let k = 0; k < 4; k++) {
      const a: BarAction = r() < 0.5 ? { kind: "marker", place: Math.floor(r() * (count + 1)) } : { kind: "item", id: doc.timeline.features[Math.floor(r() * count)].id, place: Math.floor(r() * (count + 1)) };
      const next = dropped(doc, a);
      if (next === null) continue;
      const got = await dropResult(helper, cache, next);
      const want = await afterDrop(next);
      assert.deepEqual(got.scene.mesh.positions, want.scene.mesh.positions, `seed ${seed} ${JSON.stringify(a)}`);
      assert.ok(Math.abs(got.volume - want.volume) <= 1e-9 * Math.max(1, want.volume), `seed ${seed} ${JSON.stringify(a)}: ${got.volume} vs ${want.volume}`);
      assert.deepEqual(got.failed, want.failed, `seed ${seed} ${JSON.stringify(a)}`);
      checked++;
      doc = r() < 0.5 ? next : doc; // sometimes the drop is let go, and the next drag starts from it
    }
  }
  assert.ok(checked >= 20, `only ${checked} drops checked`);
  await cache.close();
});

test("hand-worked: the line's words, naming only items that would newly fail", () => {
  const doc = twoBoxes();
  assert.equal(namesOf(doc, []), "");
  assert.equal(namesOf(doc, ["feature-1"]), "Box 1");
  assert.equal(namesOf(doc, ["feature-1", "feature-2"]), "Box 1 and Box 2");
  assert.equal(namesOf(doc, ["feature-1", "feature-2", "feature-3"]), "Box 1, Box 2 and Move 1");
  assert.equal(dropPreviewWords(doc, new Set(), { kind: "working" }), DROP_WORKING_WORDS);
  assert.equal(dropPreviewWords(doc, new Set(), { kind: "slow" }), DROP_SLOW_WORDS);
  assert.equal(dropPreviewWords(doc, new Set(), { kind: "refused", why: "The kernel stopped." }), "No preview: The kernel stopped.");
  assert.equal(dropPreviewWords(doc, new Set(), { kind: "exact", failed: [] }), DROP_EXACT_WORDS);
  assert.equal(dropPreviewWords(doc, new Set(), { kind: "exact", failed: ["feature-3"] }), `${DROP_EXACT_WORDS} Move 1 would fail.`);
  // Box 2 fails already: only Move 1 is news.
  assert.equal(dropPreviewWords(doc, new Set(["feature-2"]), { kind: "exact", failed: ["feature-2", "feature-3"] }), `${DROP_EXACT_WORDS} Move 1 would fail.`);
  assert.equal(dropPreviewWords(doc, new Set(["feature-2"]), { kind: "exact", failed: ["feature-2"] }), DROP_EXACT_WORDS);
});
