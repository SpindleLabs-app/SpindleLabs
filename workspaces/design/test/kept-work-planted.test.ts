// Work a design holds that a step must not lose, from the test audit of 22 December 2026: mistakes planted in
// samples.ts, rebuild.ts, mesh-export.ts and build-times.ts that no test caught.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ActionRegistry, emptyProject, projectFromJson, projectToJson, type WorkspaceContext } from "@fission/core";
import { nodeKernel } from "../../../packages/testing/src/node-kernel.ts";
import { shownBodyRefs, type DesignOutcome, type DesignRun } from "../src/actions.ts";
import { setBodyColour } from "../src/body-colour.ts";
import { BuildTimes } from "../src/build-times.ts";
import { insertCombine } from "../src/combine.ts";
import { insertPreset, partDocument, readDesignDocument, type DesignDocument } from "../src/document.ts";
import { extrudeSketch } from "../src/extrude.ts";
import { DOWNLOAD_3MF, DOWNLOAD_OBJ, registerMeshActions } from "../src/mesh-export.ts";
import { insertMove, NO_MOVE } from "../src/move.ts";
import { BodyCache, rebuildTimeline, settleKept, takenInDoc } from "../src/rebuild.ts";
import { insertedDesign } from "../src/samples.ts";
import { addSketch, drawRectangle } from "../src/sketch.ts";
import { freshDesign } from "../src/start-fresh.ts";
import { deleteItem, hideBody } from "../src/timeline-edits.ts";

const kernel = nodeKernel();

/** What `use` makes of a rebuild of `doc` on the real kernel. */
async function rebuilt<T>(doc: DesignDocument, use: (build: Awaited<ReturnType<typeof rebuildTimeline>>, cache: BodyCache) => T | Promise<T>): Promise<T> {
  const cache = new BodyCache(kernel);
  try {
    return await use(await rebuildTimeline(doc, cache, kernel), cache);
  } finally {
    await cache.close();
  }
}

/** A 20 × 10 rectangle extruded 5 (1,000 mm³), its sketch then deleted: the extrude lives on by the shape it keeps. */
async function keptExtrude(): Promise<{ doc: DesignDocument; id: string }> {
  const s = addSketch(freshDesign());
  const made = extrudeSketch(drawRectangle(s.doc, s.id, [0, 0], [20, 10]).doc, s.id, 5);
  return { doc: await settleKept(kernel, made.doc, deleteItem(made.doc, s.id)), id: made.id };
}

test("an example inserted leaves the design's own kept shapes: an extrude whose sketch was deleted still builds", async () => {
  // Plant: only the example's kept shapes put in the design.
  const own = await keptExtrude();
  const example = await keptExtrude();
  assert.deepEqual(Object.keys(own.doc.kept ?? {}), [own.id]);
  const got = insertedDesign(own.doc, example.doc);
  const both = [own.id, got.ids[0]];
  assert.deepEqual(Object.keys(got.doc.kept ?? {}).sort(), [...both].sort());
  assert.deepEqual(got.doc.kept![own.id], own.doc.kept![own.id]);
  // Saved and opened, both build: 20 × 10 × 5 = 1,000 mm³ each.
  const opened = projectFromJson(projectToJson({ ...emptyProject("Kept"), workspaces: { design: got.doc } }), [{ id: "design" as const, readData: readDesignDocument }]).workspaces.design as DesignDocument;
  await rebuilt(opened, async (build, cache) => {
    for (const id of both) {
      assert.equal(build.results[id].status, "built", JSON.stringify(build.results[id]));
      assert.ok(Math.abs((await cache.view(build.bodies[`body:${id}`].handle)).volume - 1000) < 1e-6);
    }
  });
});

test("an example inserted leaves the design's own hidden bodies hidden, in timeline order", () => {
  // Plant: only the example's shut eyes kept, so every body hidden before came back into the view and the exports.
  const mine = hideBody(insertPreset(partDocument("box", 40, 30, 20), "box", 5, 5, 5).doc, "body:feature-1", true);
  const example = hideBody(partDocument("box", 10, 10, 10), "body:feature-1", true);
  const got = insertedDesign(mine, example);
  assert.deepEqual(got.doc.hidden, ["body:feature-1", `body:${got.ids[0]}`]);
});

test("a design taken in after its rebuild remembers each new piece by its faces", async () => {
  // Plant: `takenInDoc` (what the workspace takes in) numbering pieces without their faces; the tests called
  // `numberPieces` themselves. Without them a later edit can hand a piece's number to another piece with no warning.
  // A bar x 0..100, a tool x 30..40 right through it: the far end, x 40..100, is the Combine's piece 1.
  const bar = partDocument("box", 100, 20, 10);
  const tool = insertPreset(bar, "box", 10, 40, 20);
  const moved = insertMove(tool.doc, [`body:${tool.id}`], { ...NO_MOVE, x: 30, y: -10, z: -5 }).doc;
  const cut = insertCombine(moved, "body:feature-1", [`body:${tool.id}`], "cut");
  const doc = await rebuilt(cut.doc, (build) => takenInDoc(cut.doc, build));
  // The far end's six faces: the bar's top, bottom, front, back and right, and the wall at x = 40, cut by the tool's right.
  assert.deepEqual(doc.bodies!.find((b) => b.id === `body:${cut.id}/piece:1`)?.faces, [...["back", "bottom", "front", "right", "top"].map((f) => `face:feature-1/${f}`), `face:${tool.id}/right`].sort());
});

test("two bodies of different colours go into one 3MF and one OBJ each in its own", async () => {
  // Plant: every body written in the colour of the first one picked.
  // Box 1, 10 mm at the origin, blue; Box 2, 20 mm moved 100 along X, red.
  const two = insertPreset(partDocument("box", 10, 10, 10), "box", 20, 20, 20);
  const placed = insertMove(two.doc, [`body:${two.id}`], { ...NO_MOVE, x: 100 }).doc;
  const doc = setBodyColour(setBodyColour(placed, "body:feature-1", "#0000ff"), `body:${two.id}`, "#ff0000");
  const saved: Uint8Array[] = [];
  const actions = new ActionRegistry();
  registerMeshActions(actions, (bytes) => void saved.push(bytes));
  const project = emptyProject();
  project.workspaces.design = doc;
  const ctx = { project, kernel, failed: new Set<string>(), viewport: { setOverlay: () => {}, clearOverlay: () => {} } } as unknown as DesignRun;
  for (const id of [DOWNLOAD_3MF, DOWNLOAD_OBJ]) {
    const outcome = (await actions.get(id)!.run(shownBodyRefs(doc, new Set()), ctx as WorkspaceContext)) as DesignOutcome;
    assert.equal(outcome.bad, false, outcome.message);
  }
  const [mf, obj] = saved.map((b) => new TextDecoder().decode(b));
  // 3MF: each object points by its pindex at a displaycolor in the list; Box 2's corners start at x = 100.
  const colours = [...mf.matchAll(/displaycolor="(#[0-9A-F]{6})"/g)].map((m) => m[1]);
  const objects = [...mf.matchAll(/<object [^>]*pindex="(\d+)"[^>]*>([\s\S]*?)<\/object>/g)].map((m) => ({ colour: colours[Number(m[1])], far: Number(/<vertex x="([^"]+)"/.exec(m[2])![1]) >= 100 }));
  assert.deepEqual(objects, [{ colour: "#0000FF", far: false }, { colour: "#FF0000", far: true }]);
  // OBJ: each corner's own red, green and blue after its x, y and z.
  const corners = [...obj.matchAll(/^v (\S+) \S+ \S+ (.+)$/gm)];
  assert.equal(corners.length, 16, "8 corners a box");
  for (const [, x, rgb] of corners) assert.equal(rgb, Number(x) >= 100 ? "1 0 0" : "0 0 1", `x = ${x}`);
});

test("an item with two bodies, the first of them new: its time is the new one", () => {
  // Plant: only the item's last body looked at, so a change to the first read as "unchanged" and kept the old time.
  const build = (first: number) => ({ order: ["a"], results: { a: { status: "built" } }, bodies: { "body:a": { feature: "a", handle: first }, "body:a/piece:1": { feature: "a", handle: 2 } } }) as unknown as Parameters<BuildTimes["record"]>[0];
  const times = new BuildTimes();
  times.record(build(1), new Map([["a", { ms: 40, kernel: 40, calls: 2 }]]));
  times.record(build(1), new Map([["a", { ms: 0.2, kernel: 0, calls: 0 }]]));
  assert.equal(times.ms("a"), 40, "the same two bodies: the time they took");
  times.record(build(3), new Map([["a", { ms: 0.3, kernel: 0, calls: 0 }]]));
  assert.equal(times.ms("a"), 0.3);
});
