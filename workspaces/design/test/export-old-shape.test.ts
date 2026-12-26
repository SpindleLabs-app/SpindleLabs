// Beginner run 22 Dec 2026: a stray line broke a letter's sketch, so Extrude 2 kept its last shape (red in the
// timeline), and Export STL saved the same old file, byte for byte, "Checked solid", without a word. Each export, the
// print's words and what Slice is told now name the items that still have their old shape. On the real kernel, run as
// the workspace runs the verbs: every body shown, with what the last rebuild said (`failedIds`).
import { test } from "node:test";
import assert from "node:assert/strict";
import { ActionRegistry, emptyProject, RepresentationRegistry, type WorkspaceContext } from "@fission/core";
import { nodeKernel } from "../../../packages/testing/src/node-kernel.ts";
import { DOWNLOAD_STL, oldShapesNote, printMissingNote, registerDesignActions, shownBodyRefs, type DesignOutcome, type DesignRun } from "../src/actions.ts";
import { bodyRows, failedIds } from "../src/browser.ts";
import type { DesignDocument } from "../src/document.ts";
import { partDocument } from "../src/document.ts";
import { extrudeSketch } from "../src/extrude.ts";
import { DOWNLOAD_3MF, DOWNLOAD_OBJ, registerMeshActions } from "../src/mesh-export.ts";
import { BodyCache, rebuildTimeline, settleKept } from "../src/rebuild.ts";
import { registerDesign } from "../src/representations.ts";
import { addSketch, deleteCurve, drawRectangle } from "../src/sketch.ts";
import { badgeFor, CHECKED_HEADER } from "../src/solid-badge.ts";
import { deleteItem } from "../src/timeline-edits.ts";

const kernel = nodeKernel();
const VERBS = [["STL", DOWNLOAD_STL], ["3MF", DOWNLOAD_3MF], ["OBJ", DOWNLOAD_OBJ]] as const;

/** Box 1 (10 mm, at the origin) and a 20 × 10 rectangle at x 50..70 extruded 5 mm as Extrude 1: 1,000 + 1,000 mm³. */
function plate(): { doc: DesignDocument; sketch: string; id: string } {
  const s = addSketch(partDocument("box", 10, 10, 10));
  const e = extrudeSketch(drawRectangle(s.doc, s.id, [50, 0], [70, 10]).doc, s.id, 5);
  return { doc: e.doc, sketch: s.id, id: e.id };
}

/** The same with one side of the rectangle deleted, settled as the app settles every sketch edit: Extrude 1 keeps its last shape. */
async function broken() {
  const { doc, sketch, id } = plate();
  const curve = doc.sketches.find((s) => s.id === sketch)!.curves[0].id;
  return { doc: await settleKept(kernel, doc, deleteCurve(doc, sketch, curve)), sketch, id, whole: doc };
}

async function rebuilt(doc: DesignDocument) {
  const cache = new BodyCache(kernel);
  try {
    const build = await rebuildTimeline(doc, cache, kernel);
    return { build, failed: failedIds(doc, build.results, new Set(Object.keys(build.bodies))) };
  } finally {
    await cache.close();
  }
}

/** The three exports of every body shown, as File ▾ runs them after a rebuild. */
async function exportAll(doc: DesignDocument) {
  const { build, failed } = await rebuilt(doc);
  const saved: Uint8Array[] = [];
  const r = new ActionRegistry();
  registerDesignActions(r, (bytes) => void saved.push(bytes.slice()));
  registerMeshActions(r, (bytes) => void saved.push(bytes.slice()));
  const project = emptyProject();
  project.workspaces.design = doc;
  const ctx = { project, kernel, failed, viewport: { setOverlay: () => {}, clearOverlay: () => {} } } as unknown as DesignRun;
  const out: Record<string, { outcome: DesignOutcome; bytes: Uint8Array }> = {};
  for (const [name, id] of VERBS) {
    const outcome = (await r.get(id)!.run(shownBodyRefs(doc, failed), ctx as WorkspaceContext)) as DesignOutcome;
    out[name] = { outcome, bytes: saved.at(-1)! };
  }
  return { build, failed, out };
}

const header = (bytes: Uint8Array) => String.fromCharCode(...bytes.subarray(0, 80)).trimEnd();

test("regression: STL, 3MF and OBJ each say Extrude 1 still has its old shape, and none is called checked solid", async () => {
  const { doc, id, whole } = await broken();
  const { build, failed, out } = await exportAll(doc);
  const r = build.results[id];
  assert.ok(r.status === "built" && r.warning, "Extrude 1 is built from its kept shape");
  for (const [k] of VERBS) {
    const words = `Extrude 1 still has its old shape, and so does the ${k}. Fix it in the timeline (red, marked failed) to export your latest changes.`;
    const { outcome } = out[k];
    assert.equal(outcome.bad, true, k);
    assert.ok(outcome.message.includes(words), `${k}: ${outcome.message}`);
    assert.doesNotMatch(outcome.message, /Checked solid/, k);
    const badge = badgeFor(outcome.solid!, outcome.notes);
    assert.deepEqual([badge.state, badge.title], ["missing", "An old shape is in this file"], k);
    assert.ok(badge.detail.startsWith(words), badge.detail);
    assert.equal(oldShapesNote(doc, failed, k), words);
  }
  assert.ok(!header(out.STL.bytes).startsWith(CHECKED_HEADER), "the file isn't stamped checked either");
  // The file is still made, with the old shape in it: the same triangles as before the sketch broke (after the header).
  const before = await exportAll(whole);
  assert.deepEqual(out.STL.bytes.subarray(80), before.out.STL.bytes.subarray(80));
});

test("a design with nothing out of date says nothing of old shapes, and is stamped checked", async () => {
  const { failed, out } = await exportAll(plate().doc);
  for (const [k] of VERBS) {
    assert.doesNotMatch(out[k].outcome.message, /old shape/, k);
    assert.equal(out[k].outcome.notes, undefined, k);
  }
  assert.ok(header(out.STL.bytes).startsWith(CHECKED_HEADER));
  assert.equal(oldShapesNote(plate().doc, failed), "");
});

test("a deleted sketch leaves its extrude's old shape too, said the same", async () => {
  const { doc, sketch } = plate();
  const { out } = await exportAll(await settleKept(kernel, doc, deleteItem(doc, sketch)));
  assert.match(out.STL.outcome.message, /Extrude 1 still has its old shape/);
});

test("the mark for an old shape is no failure: its body keeps its row, and the print's words name it", async () => {
  const { doc } = await broken();
  const { failed } = await rebuilt(doc);
  assert.equal(bodyRows(doc, failed).length, 2, "Box 1 and Extrude 1 are both still bodies");
  assert.equal(printMissingNote(doc, failed), "Extrude 1 still has its old shape, and so does the print. Fix it in the timeline (red, marked failed) to print your latest changes.");
});

test("a failed item and an old shape are both said, the failed one first, on the failed one's card", async () => {
  const { doc } = await broken();
  const { failed } = await rebuilt(doc);
  const both = new Set([...failed, "feature-1"]);
  assert.equal(
    printMissingNote(doc, both),
    "Box 1 failed, so it is not in the print: the part is printed without it. Fix it in the timeline (red, marked failed) to include it. Extrude 1 still has its old shape, and so does the print. Fix it in the timeline (red, marked failed) to print your latest changes.",
  );
});

test("Slice is told which items still have their old shape, also when no one had Design open", async () => {
  const { doc } = await broken();
  const registry = new RepresentationRegistry();
  registerDesign(registry, kernel);
  const project = { ...emptyProject(), workspaces: { design: doc } } as ReturnType<typeof emptyProject>;
  await registry.settled("design", project);
  assert.deepEqual(registry.leftOutOf("design", project), { failed: [], hidden: [], old: ["Extrude 1"] });
});
