// Edit feature's live preview (edit-preview.ts; Ben, 16 Dec 2026: every edit
// shows its end result before it is committed). Hand-worked cases of when a
// later item changes the edited body and how the preview is drawn; seeded
// random timelines against a plain model of "a later built item changes it";
// and, with the real kernel, the preview's body (what the view draws while
// typing) is the very body OK's rebuild makes, for seeded sizes of a box, a
// cylinder, a sphere and an extrude: the preview never guesses.

import { test } from "node:test";
import assert from "node:assert/strict";
import { nodeKernel } from "../../../packages/testing/src/node-kernel.ts";
import { bodyIdOf, insertPreset, partDocument, type DesignDocument } from "../src/document.ts";
import { addSketch, drawRectangle } from "../src/sketch.ts";
import { extrudeSketch } from "../src/extrude.ts";
import { featureSpec } from "../src/extrude.ts";
import { insertMove, NO_MOVE } from "../src/move.ts";
import { insertCombine } from "../src/combine.ts";
import { insertDuplicates } from "../src/duplicate.ts";
import { moveMarker, suppressItem } from "../src/timeline-edits.ts";
import { editFeature, editableFeature, readTyped } from "../src/feature-edit.ts";
import { BodyCache, rebuildTimeline } from "../src/rebuild.ts";
import { buildSpec } from "../src/spec.ts";
import { EXACT_WORDS, LATER_WORDS, NOT_DRAWN_WORDS, NEW_BODY_WORDS, SOME_HIDDEN_WORDS, OPERATION_WORDS, bodiesInPlace, editPreviewPlan, laterChanges } from "../src/edit-preview.ts";

const kernel = nodeKernel();

/** Box 1 (feature-1) and Box 2 (a second preset). */
function twoBoxes(): { doc: DesignDocument; a: string; b: string } {
  const one = partDocument("box", 10, 10, 10);
  const a = one.timeline.features[0].id;
  const two = insertPreset(one, "box", 5, 5, 5);
  return { doc: two.doc, a, b: two.id };
}

test("hand-worked: a Box alone, or only copied by a Duplicate, has no later item changing it", () => {
  const { doc, a, b } = twoBoxes();
  assert.equal(laterChanges(doc, a), false);
  assert.equal(laterChanges(doc, b), false);
  const copied = insertDuplicates(doc, [bodyIdOf(a)]).doc;
  assert.equal(laterChanges(copied, a), false, "a Duplicate copies, it doesn't change");
});

test("hand-worked: a later Move changes it; suppressed, or past the rollback marker, it doesn't", () => {
  const { doc, a, b } = twoBoxes();
  const moved = insertMove(doc, [bodyIdOf(a)], { ...NO_MOVE, x: 5 });
  assert.equal(laterChanges(moved.doc, a), true);
  assert.equal(laterChanges(moved.doc, b), false, "the other box isn't moved");
  assert.equal(laterChanges(suppressItem(moved.doc, moved.id, true), a), false, "suppressed: not built");
  assert.equal(laterChanges(moveMarker(moved.doc, b), a), false, "rolled back before the Move");
  assert.equal(laterChanges(moveMarker(moved.doc, moved.id), a), true, "marker on the Move: it builds");
});

test("hand-worked: a Combine changes its target, and its tools unless kept", () => {
  const { doc, a, b } = twoBoxes();
  const kept = insertCombine(doc, bodyIdOf(a), [bodyIdOf(b)], "join", true).doc;
  assert.equal(laterChanges(kept, a), true, "target");
  assert.equal(laterChanges(kept, b), false, "tool kept");
  const used = insertCombine(doc, bodyIdOf(a), [bodyIdOf(b)], "cut", false).doc;
  assert.equal(laterChanges(used, b), true, "tool used up");
});

test("hand-worked: an item that isn't in the timeline has nothing after it", () => {
  assert.equal(laterChanges(twoBoxes().doc, "feature-99"), false);
});

test("hand-worked: the plan draws in place only for a new body nothing later changes", () => {
  assert.deepEqual(editPreviewPlan(null, false), { way: "in-place", words: EXACT_WORDS });
  assert.deepEqual(editPreviewPlan("new", false), { way: "in-place", words: EXACT_WORDS });
  for (const op of ["join", "cut", "intersect"] as const) assert.deepEqual(editPreviewPlan(op, false), { way: "see-through", words: OPERATION_WORDS[op] });
  for (const op of [null, "new", "join", "cut", "intersect"] as const) assert.deepEqual(editPreviewPlan(op, true), { way: "see-through", words: LATER_WORDS });
});

test("app hunt A2-4: a body not drawn never claims an exact preview", () => {
  assert.deepEqual(editPreviewPlan("new", false, { drawn: true }), { way: "in-place", words: EXACT_WORDS });
  // A2-4: a suppressed, hidden or rolled-back item's body is not on screen: nothing drawn in place, and the words say so.
  assert.deepEqual(editPreviewPlan(null, false, { drawn: false }), { way: "see-through", words: NOT_DRAWN_WORDS });
  assert.match(NOT_DRAWN_WORDS, /suppressed, hidden or after the marker/);
  // Only some of an extrude's bodies on screen: drawn in place, the hidden ones would be missing without a word.
  assert.deepEqual(editPreviewPlan("new", false, { drawn: true, all: false }), { way: "see-through", words: SOME_HIDDEN_WORDS });
  assert.deepEqual(editPreviewPlan("new", false, { drawn: true, all: true }), { way: "in-place", words: EXACT_WORDS });
  // A built Cut has no body of its own on screen: what it cuts is said, never that it is hidden; made a new body, that.
  assert.deepEqual(editPreviewPlan("cut", false, { drawn: false, all: false, bodiless: true }), { way: "see-through", words: OPERATION_WORDS.cut });
  assert.deepEqual(editPreviewPlan("new", false, { drawn: false, all: false, bodiless: true }), { way: "see-through", words: NEW_BODY_WORDS });
  // A later item still wins over both: its words say OK builds the later items again.
  assert.deepEqual(editPreviewPlan(null, true, { drawn: false }), { way: "see-through", words: LATER_WORDS });
});

/** A small seeded generator (mulberry32). */
function rng(seed: number) {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

test("seeded: 30 random timelines × every box, against a plain model of 'a built Move after it moves its body'", () => {
  for (let seed = 1; seed <= 30; seed++) {
    const r = rng(seed);
    let doc = partDocument("box", 10, 10, 10);
    const boxes = [doc.timeline.features[0].id];
    const moves: { id: string; body: string }[] = [];
    for (let k = 0; k < 8; k++) {
      if (r() < 0.45) {
        const made = insertPreset(doc, "box", 1 + Math.floor(r() * 9), 2, 3);
        doc = made.doc;
        boxes.push(made.id);
      } else {
        const body = bodyIdOf(boxes[Math.floor(r() * boxes.length)]);
        const made = insertMove(doc, [body], { ...NO_MOVE, x: 1 + k });
        doc = made.doc;
        moves.push({ id: made.id, body });
      }
    }
    for (const m of moves) if (r() < 0.25) doc = suppressItem(doc, m.id, true);
    const ids = doc.timeline.features.map((f) => f.id);
    if (r() < 0.4) doc = moveMarker(doc, ids[Math.floor(r() * ids.length)]);
    // The model: index of the marker's item (all built when none), each Move by place, suppressed or not.
    const marker = doc.timeline.marker;
    const end = marker === undefined ? ids.length : marker === "start" ? 0 : ids.indexOf(marker) + 1;
    for (const box of boxes) {
      const at = ids.indexOf(box);
      const want = moves.some((m) => {
        const k = ids.indexOf(m.id);
        return k > at && k < end && !doc.timeline.features[k].suppressed && m.body === bodyIdOf(box);
      });
      assert.equal(laterChanges(doc, box), want, `seed ${seed}, ${box}`);
    }
  }
});

/** The volume and box of `doc`'s body for item `id` as OK's rebuild makes it. */
async function rebuilt(doc: DesignDocument, id: string) {
  const cache = new BodyCache(kernel);
  try {
    const build = await rebuildTimeline(doc, cache, kernel);
    const b = build.bodies[bodyIdOf(id)];
    assert.ok(b, `${id} built`);
    const v = await cache.view(b.handle);
    return { volume: v.volume, bounds: v.bounds };
  } finally {
    await cache.close();
  }
}

/** The preview's body, as workspace.ts builds it while sizes are typed (`refreshEditPreview`). */
async function previewOf(doc: DesignDocument, id: string, typed: Record<string, string>) {
  const read = readTyped(editableFeature(doc, id).keys, typed);
  assert.ok("sizes" in read, JSON.stringify(read));
  const next = editFeature(doc, id, read.sizes);
  const v = await buildSpec(kernel, await featureSpec(kernel, next, next.timeline.features.find((f) => f.id === id)!));
  return { next, volume: v.volume, bounds: v.bounds };
}

const close = (a: number, b: number) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b));
const sameBox = (a: readonly (readonly number[])[], b: readonly (readonly number[])[]) => a.every((p, i) => p.every((x, k) => Math.abs(x - b[i][k]) <= 1e-6));

test("hand-worked, real kernel: Box 10³ typed to 20 × 10 × 5 previews 1,000 mm³, as OK makes it", async () => {
  const doc = partDocument("box", 10, 10, 10);
  const id = doc.timeline.features[0].id;
  const keys = editableFeature(doc, id).keys;
  const typed = Object.fromEntries(keys.map((k, i) => [k, String([20, 10, 5][i] ?? 10)]));
  const p = await previewOf(doc, id, typed);
  assert.ok(close(p.volume, 1000), `${p.volume}`);
  const ok = await rebuilt(p.next, id);
  assert.ok(close(ok.volume, p.volume));
  assert.ok(sameBox(ok.bounds, p.bounds));
});

test("seeded, real kernel: 24 random sizes of a box, cylinder, sphere and extrude, each in a design with another body: preview = OK's body", async () => {
  const r = rng(1216);
  for (let n = 0; n < 24; n++) {
    const kind = (["box", "cylinder", "sphere", "extrude"] as const)[n % 4];
    let doc: DesignDocument;
    let id: string;
    if (kind === "extrude") {
      const s = addSketch(partDocument("box", 7, 7, 7));
      const rect = drawRectangle(s.doc, s.id, [0, 0], [10 + r() * 30, 5 + r() * 20]);
      const made = extrudeSketch(rect.doc, s.id, 4);
      doc = made.doc;
      id = made.id;
    } else {
      const made = insertPreset(partDocument("box", 7, 7, 7), kind, 10, 10, 10);
      doc = made.doc;
      id = made.id;
    }
    const keys = editableFeature(doc, id).keys;
    const typed = Object.fromEntries(keys.map((k) => [k, (1 + r() * 49).toFixed(3)]));
    const p = await previewOf(doc, id, typed);
    const ok = await rebuilt(p.next, id);
    assert.ok(close(ok.volume, p.volume), `${kind} ${JSON.stringify(typed)}: preview ${p.volume}, OK ${ok.volume}`);
    assert.ok(sameBox(ok.bounds, p.bounds), `${kind} box`);
    assert.equal(laterChanges(doc, id), false);
  }
});

test("hand-worked: joinMeshes puts two meshes one after the other, the second's corners moved on by the first's points", async () => {
  const { joinMeshes } = await import("../src/edit-preview.ts");
  const a = { positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], normals: [0, 0, 1, 0, 0, 1, 0, 0, 1], indices: [0, 1, 2], triangle_faces: [0], edge_lines: [0, 0, 0, 1, 0, 0], edge_line_edges: [0] };
  const b = { positions: [5, 5, 5, 6, 5, 5, 5, 6, 5, 6, 6, 5], normals: Array(12).fill(1), indices: [0, 1, 2, 1, 3, 2], triangle_faces: [0, 0], edge_lines: [], edge_line_edges: [] };
  const j = joinMeshes([a, b]);
  assert.deepEqual(j.indices, [0, 1, 2, 3, 4, 5, 4, 6, 5]);
  assert.deepEqual(j.positions, [...a.positions, ...b.positions]);
  assert.equal(j.normals.length, j.positions.length);
  assert.deepEqual(j.triangle_faces, [0, 0, 0]);
  assert.deepEqual(j.edge_lines, a.edge_lines);
  assert.deepEqual(joinMeshes([]), { positions: [], normals: [], indices: [], triangle_faces: [], edge_lines: [], edge_line_edges: [] });
  // A body past what a call's arguments can hold (spread would throw RangeError).
  const big = { positions: new Array(600000).fill(0), normals: new Array(600000).fill(0), indices: new Array(600000).fill(0), triangle_faces: new Array(200000).fill(0), edge_lines: [], edge_line_edges: [] };
  assert.equal(joinMeshes([big, big]).indices[600000], 200000);
});

test("app hunt A2-1: an extrude's several bodies are each drawn in their own place", () => {
  // Bodies a, x, b, x2, c drawn, x and x2 the edited extrude's: the new ones take their places, the others stay.
  const drawn = ["a", "x", "b", "x2", "c"].map((body) => ({ body, view: `${body} old` }));
  const now = (own: string[], views: string[], bodies = drawn) => bodiesInPlace(bodies, own, views).map((b) => `${b.body}=${b.view}`);
  assert.deepEqual(now(["x", "x2"], ["1", "2"]), ["a=a old", "x=1", "b=b old", "x2=2", "c=c old"]);
  // One more than before: drawn last, coloured as the extrude's first. One fewer: its old body goes.
  assert.deepEqual(now(["x", "x2"], ["1", "2", "3"]), ["a=a old", "x=1", "b=b old", "x2=2", "c=c old", "x=3"]);
  assert.deepEqual(now(["x", "x2"], ["1"]), ["a=a old", "x=1", "b=b old", "c=c old"]);
  // Its second body hidden: still not drawn.
  assert.deepEqual(now(["x", "x2"], ["1", "2"], drawn.filter((b) => b.body !== "x2")), ["a=a old", "x=1", "b=b old", "c=c old"]);
});
