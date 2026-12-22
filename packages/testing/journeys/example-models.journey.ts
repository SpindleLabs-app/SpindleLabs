// Insert ▾ > Example models (samples.ts) on the real kernel: each example put into a design that already holds a box
// builds every item, keeps the box as it was, and makes exactly the example's bodies with exactly their volumes. And
// every outline's corners are joined (Ben 2026-12-22: a dragged corner came away from its neighbour).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { insertPreset, type DesignDocument, type Sketch } from "../../../workspaces/design/src/document.ts";
import { BodyCache, rebuildTimeline } from "../../../workspaces/design/src/rebuild.ts";
import { exampleDesign, insertedDesign } from "../../../workspaces/design/src/samples.ts";
import { freshDesign } from "../../../workspaces/design/src/start-fresh.ts";
import { nodeKernel } from "../src/node-kernel.ts";
import { openCorners } from "../src/robot-checks.ts";

const kernel = nodeKernel();

/** Every item's status and every body's exact volume, built on the kernel. */
async function built(doc: DesignDocument): Promise<{ failed: string[]; volumes: Map<string, number> }> {
  const cache = new BodyCache(kernel);
  try {
    const b = await rebuildTimeline(doc, cache, kernel);
    const failed = doc.timeline.features.filter((f) => b.results[f.id]?.status !== "built" || (b.results[f.id] as { warning?: unknown }).warning !== undefined).map((f) => f.provenance.self.label);
    const volumes = new Map<string, number>();
    for (const [id, body] of Object.entries(b.bodies)) volumes.set(id, (await cache.view(body.handle)).volume);
    return { failed, volumes };
  } finally {
    await cache.clear();
  }
}

const EXAMPLES = [["Robot arm", "../../../workspaces/design/src/samples/robot-arm.spindle"], ["Gingerbread house", "../../../workspaces/design/src/samples/gingerbread-house.spindle"], ["Starship", "../../../workspaces/design/src/samples/starship.spindle"], ["Racing drone frame", "../../../apps/fission/src/demo/drone.spindle"]] as const;
for (const [name, file] of EXAMPLES) {
  test(`${name}: inserted beside a box, every item builds and every body is the example's own`, async () => {
    const example = exampleDesign(readFileSync(new URL(file, import.meta.url), "utf8"));
    const alone = await built(example);
    assert.deepEqual(alone.failed, [], "the example builds on its own");
    const box = insertPreset(freshDesign(), "box", 40, 30, 20).doc;
    const { doc } = insertedDesign(box, example);
    const both = await built(doc);
    assert.deepEqual(both.failed, []);
    // The box: 40 × 30 × 20 = 24,000 mm³, still body:feature-1.
    assert.equal(both.volumes.get("body:feature-1"), 24000);
    // The example's bodies, one for one: each id moved by the box design's counter less one (2 - 1 = 1).
    assert.equal(both.volumes.size, alone.volumes.size + 1);
    const moved = (id: string) => id.replace(/feature-(\d+)/, (_, n) => `feature-${Number(n) + 1}`);
    for (const [id, v] of alone.volumes) assert.equal(both.volumes.get(moved(id)), v, id);
  });
}

test("every example's outlines have one point at each corner, so a dragged corner takes both its curves along", () => {
  for (const [name, file] of EXAMPLES) {
    const doc = exampleDesign(readFileSync(new URL(file, import.meta.url), "utf8"));
    for (const s of doc.sketches) assert.deepEqual(openCorners(s), [], `${name}: ${doc.timeline.features.find((f) => f.id === s.id)?.provenance.self.label}`);
  }
  // Deliberate break: by hand, a triangle whose first line has an end of its own where the last one ends.
  const [a, b, c, own] = [["a", 0, 0], ["b", 10, 0], ["c", 0, 5], ["own", 0, 0]].map(([id, x, y]) => ({ id, x, y }));
  const line = (id: string, start: string, end: string) => ({ id, kind: "line", start, end });
  const triangle = (first: string, constraints: object[] = []) => ({ points: [a, b, c, own], curves: [line("1", first, "b"), line("2", "b", "c"), line("3", "c", "a")], constraints }) as unknown as Sketch;
  assert.deepEqual(openCorners(triangle("a")), []);
  assert.deepEqual(openCorners(triangle("own")), ["own and a"]);
  assert.deepEqual(openCorners(triangle("own", [{ id: "k", kind: "coincident", a: "a", b: "own" }])), []);
});
