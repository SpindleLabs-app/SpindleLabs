// Combine's exact preview (live previews batch 3b, combine-result.ts): the design as OK would record it, built on a
// helper kernel with a body store of its own, gives exactly the bodies OK's rebuild then draws (the same meshes, the
// same volumes), for a new Cut, Join (tools kept) and Intersect and for an edited Combine; a refusal comes back in the
// rebuild's own words. Volumes are worked out by hand from the boxes' corners beside each case. The line's words and a
// click on the drawn result are checked by hand too; the real app in Chromium in apps/fission/e2e/combine-result.mjs.

import { test } from "node:test";
import assert from "node:assert/strict";
import { nodeKernel } from "../../../packages/testing/src/node-kernel.ts";
import { changedCombine, insertCombine } from "../src/combine.ts";
import { insertPreset, partDocument, type DesignDocument } from "../src/document.ts";
import { insertMove, NO_MOVE } from "../src/move.ts";
import { BodyCache, rebuildTimeline } from "../src/rebuild.ts";
import { joinBodies, shownBodies } from "../src/scene.ts";
import {
  AFTER_OK_WORDS,
  COMBINE_EDIT_WORDS,
  COMBINE_EXACT_WORDS,
  COMBINE_TOOL_WORDS,
  EDIT_EXACT_WORDS,
  EDIT_SLOW_WORDS,
  EDIT_WORKING_WORDS,
  KEEP_TOOLS_WORDS,
  SLOW_WORDS,
  WORKING_WORDS,
  combinePreviewWords,
  combineResult,
  meshDistance,
  pickOnResult,
  triangleDistance,
} from "../src/combine-result.ts";
import { tintName } from "../src/preview-tint.ts";

const kernel = nodeKernel();
/** The helper: a kernel and body store apart from the app's (here the same kernel in this process, its own store). */
const helper = nodeKernel();

/** Boxes `[w, d, h]` moved to `[x, y, z]`, Box n's body "body:<its item>". */
function boxes(...list: [[number, number, number], [number, number, number]][]): { doc: DesignDocument; bodies: string[] } {
  let doc: DesignDocument | null = null;
  const bodies: string[] = [];
  for (const [[w, d, h], [x, y, z]] of list) {
    let id: string;
    if (doc === null) {
      doc = partDocument("box", w, d, h);
      id = doc.timeline.features[0].id;
    } else ({ doc, id } = insertPreset(doc, "box", w, d, h));
    bodies.push(`body:${id}`);
    if (x !== 0 || y !== 0 || z !== 0) doc = insertMove(doc, [`body:${id}`], { ...NO_MOVE, x, y, z }).doc;
  }
  return { doc: doc!, bodies };
}

/** What the app draws once OK has recorded `doc`: its rebuild on the app's kernel, every body shown, and their volume. */
async function afterOk(doc: DesignDocument) {
  const cache = new BodyCache(kernel);
  try {
    const build = await rebuildTimeline(doc, cache, kernel);
    const drawn = await shownBodies(doc, build, cache);
    return { scene: joinBodies(drawn, build), volume: drawn.reduce((s, b) => s + b.view.volume, 0) };
  } finally {
    await cache.close();
  }
}

/** The preview on the helper, checked to be exactly what OK draws after, and its volume. */
async function previewMatches(next: DesignDocument, made: string, cache = new BodyCache(helper)): Promise<number> {
  const got = await combineResult(helper, cache, next, made);
  assert.ok(!("refused" in got), "refused" in got ? got.refused : "");
  const after = await afterOk(next);
  assert.deepEqual(got.scene.bodies.map((b) => b.body), after.scene.bodies.map((b) => b.body), "the same bodies");
  assert.deepEqual(got.scene.mesh.positions, after.scene.mesh.positions, "drawn exactly where OK's rebuild draws them");
  assert.deepEqual(got.scene.mesh.indices, after.scene.mesh.indices);
  assert.equal(got.volume, after.volume);
  return got.volume;
}

const close = (a: number, b: number) => assert.ok(Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b)), `${a} ≈ ${b}`);

test("a new Cut: a 20 mm cube with a 10 × 10 × 30 bar through it leaves 8000 − 10·10·20 = 6000 mm³, one body", async () => {
  const { doc, bodies } = boxes([[20, 20, 20], [0, 0, 0]], [[10, 10, 30], [5, 5, -5]]);
  const made = insertCombine(doc, bodies[0], [bodies[1]], "cut");
  close(await previewMatches(made.doc, made.id), 6000);
  const got = await combineResult(helper, new BodyCache(helper), made.doc, made.id);
  assert.equal("scene" in got && got.scene.bodies.length, 1, "the tool used up");
});

test("a new Join with Keep tools: 8000 + 1000 − the 5 × 10 × 10 overlap = 8500, and the kept 1000 tool beside it", async () => {
  const { doc, bodies } = boxes([[20, 20, 20], [0, 0, 0]], [[10, 10, 10], [15, 0, 0]]);
  const made = insertCombine(doc, bodies[0], [bodies[1]], "join", true);
  close(await previewMatches(made.doc, made.id), 8500 + 1000);
});

test("a new Intersect keeps only the overlap: 5 × 10 × 10 = 500 mm³", async () => {
  const { doc, bodies } = boxes([[20, 20, 20], [0, 0, 0]], [[10, 10, 10], [15, 0, 0]]);
  const made = insertCombine(doc, bodies[0], [bodies[1]], "intersect");
  close(await previewMatches(made.doc, made.id), 500);
});

test("one body store across picks (the panel kept open): each answer still exactly OK's, Cut then Join then Cut again", async () => {
  const { doc, bodies } = boxes([[20, 20, 20], [0, 0, 0]], [[10, 10, 30], [5, 5, -5]]);
  const cache = new BodyCache(helper);
  const cut = insertCombine(doc, bodies[0], [bodies[1]], "cut");
  const join = insertCombine(doc, bodies[0], [bodies[1]], "join");
  close(await previewMatches(cut.doc, cut.id, cache), 6000);
  close(await previewMatches(join.doc, join.id, cache), 8000 + 10 * 10 * 10); // the bar's 5 mm out at each end: 2 × 500
  close(await previewMatches(cut.doc, cut.id, cache), 6000);
  await cache.close();
});

test("an edited Combine: the Cut made a Join, previewed as the edit records it", async () => {
  const { doc, bodies } = boxes([[20, 20, 20], [0, 0, 0]], [[10, 10, 30], [5, 5, -5]]);
  const made = insertCombine(doc, bodies[0], [bodies[1]], "cut");
  const edited = changedCombine(made.doc, made.id, bodies[0], [bodies[1]], "join", false);
  close(await previewMatches(edited, made.id), 9000);
});

test("a Combine the rebuild refuses comes back in the rebuild's words, not drawn", async () => {
  // Apart: an Intersect of boxes that never meet leaves nothing, which the rebuild refuses.
  const { doc, bodies } = boxes([[10, 10, 10], [0, 0, 0]], [[10, 10, 10], [50, 0, 0]]);
  const made = insertCombine(doc, bodies[0], [bodies[1]], "intersect");
  const got = await combineResult(helper, new BodyCache(helper), made.doc, made.id);
  assert.ok("refused" in got, "refused");
  const check = await rebuildTimeline(made.doc, new BodyCache(kernel), kernel);
  const r = check.results[made.id];
  assert.equal(r.status, "failed");
  assert.equal(got.refused, r.status === "failed" ? r.message : "");
});

/** A square of side 10 in the plane z = `z`, x 0..10, y 0..10, as two triangles. */
const square = (z: number) => ({ positions: [0, 0, z, 10, 0, z, 10, 10, z, 0, 10, z], indices: [0, 1, 2, 0, 2, 3] });

test("triangleDistance by hand: over the inside, past an edge, past a corner", () => {
  const a = [0, 0, 0] as const;
  const b = [10, 0, 0] as const;
  const c = [0, 10, 0] as const;
  close(triangleDistance([2, 2, 3], a, b, c), 3); // over the inside: straight down
  close(triangleDistance([5, -4, 0], a, b, c), 4); // past edge ab
  close(triangleDistance([-3, -4, 0], a, b, c), 5); // past corner a: 3-4-5
  close(triangleDistance([10, 10, 0], a, b, c), Math.SQRT2 * 5); // past edge bc, to its middle (5, 5)
  close(triangleDistance([13, -4, 0], a, b, c), 5); // past corner b
  close(triangleDistance([-4, 13, 0], a, b, c), 5); // past corner c
  close(triangleDistance([-2, 5, 1], a, b, c), Math.hypot(2, 1)); // past edge ac
  close(meshDistance([5, 5, 7], square(2)), 5);
  assert.equal(meshDistance([0, 0, 0], { positions: [], indices: [] }), Infinity);
});

test("a click on the drawn result: a body drawn as it is picks itself; on the result, the nearest of the target and tools", () => {
  const now = new Set(["body:a", "body:b", "body:c"]);
  const used = [{ body: "body:a", mesh: square(0) }, { body: "body:b", mesh: square(20) }];
  assert.equal(pickOnResult("body:c", now, used, [1, 1, 1]), "body:c", "an untouched body");
  assert.equal(pickOnResult("body:a", now, used, [5, 5, 1]), "body:a", "on the target's surface");
  assert.equal(pickOnResult("body:a", now, used, [5, 5, 19]), "body:b", "on a tool's surface (a cut's wall)");
  assert.equal(pickOnResult("body:feature-9#2", now, used, [5, 5, 18]), "body:b", "a numbered piece, nearest the tool");
  assert.equal(pickOnResult("body:feature-9#2", now, used), "body:a", "no point: the target");
  assert.equal(pickOnResult("body:b", now, used, [5, 5, 2]), "body:a", "a kept tool's id is the Combine's own: nearest surface");
  assert.equal(pickOnResult("body:x", now, []), null, "nothing to pick");
});

test("the line's words by hand: exact, working, too slow, refused and no helper, new and edited", () => {
  for (const op of ["join", "cut", "intersect"] as const) {
    const w = (kind: "exact" | "working" | "slow" | "ghost", keep = false, editing = false) => combinePreviewWords(op, keep, editing, { kind });
    assert.equal(w("exact"), COMBINE_EXACT_WORDS[op]);
    assert.ok(COMBINE_EXACT_WORDS[op].includes(tintName(op)) && COMBINE_EXACT_WORDS[op].startsWith("Preview: the result as OK makes it"), op);
    assert.equal(w("working"), `${COMBINE_TOOL_WORDS[op]}${WORKING_WORDS}`);
    assert.equal(w("slow"), `${COMBINE_TOOL_WORDS[op]}${SLOW_WORDS}`);
    assert.equal(w("ghost"), `${COMBINE_TOOL_WORDS[op]}${AFTER_OK_WORDS}`);
    assert.equal(w("ghost", true), `${COMBINE_TOOL_WORDS[op]}${AFTER_OK_WORDS}${KEEP_TOOLS_WORDS}`);
    assert.equal(w("exact", true), `${COMBINE_EXACT_WORDS[op]}${KEEP_TOOLS_WORDS}`);
    assert.ok(COMBINE_TOOL_WORDS[op].includes(tintName(op)), op);
    assert.equal(combinePreviewWords(op, false, false, { kind: "refused", why: "They don't meet." }), `${COMBINE_TOOL_WORDS[op]} No result: They don't meet.`);
    assert.equal(w("exact", false, true), EDIT_EXACT_WORDS);
    assert.equal(w("working", false, true), EDIT_WORKING_WORDS);
    assert.equal(w("slow", false, true), EDIT_SLOW_WORDS);
    assert.equal(w("ghost", false, true), COMBINE_EDIT_WORDS);
    assert.equal(combinePreviewWords(op, false, true, { kind: "refused", why: "They don't meet." }), "No preview: They don't meet.");
  }
  // Only the exact line says the result is drawn; every other says when it shows, or why it can't.
  assert.match(SLOW_WORDS, /the result shows after OK\.$/);
  assert.match(AFTER_OK_WORDS, /The result shows after OK\.$/);
});
