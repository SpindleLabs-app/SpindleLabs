// Every body side by side for another workspace to click (UI pass 26 Dec 2026: TestLab's part to test): Design's drawer
// (representations.ts `drawnBodies`, core's `bodiesDrawn`) on the real rebuild and kernel. By hand: a 40 × 30 × 20 box
// (6 faces) and a cylinder (3 faces) moved to x 100, so each body's run of faces holds its own places alone; a hidden
// body is not there to click; the last rebuild Design made itself is used as it is, with nothing built again.
import { test } from "node:test";
import assert from "node:assert/strict";
import { emptyProject, RepresentationRegistry, type BodiesDrawn } from "@fission/core";
import { nodeKernel } from "../../../packages/testing/src/node-kernel.ts";
import { setBodyColour } from "../src/body-colour.ts";
import { insertPreset, partDocument, type DesignDocument } from "../src/document.ts";
import { insertMove, NO_MOVE } from "../src/move.ts";
import { BodyCache, rebuildTimeline } from "../src/rebuild.ts";
import { noteShown, registerDesign } from "../src/representations.ts";
import { shownBodies } from "../src/scene.ts";
import { hideBody } from "../src/timeline-edits.ts";

const kernel = nodeKernel();
const registry = new RepresentationRegistry();
registerDesign(registry, kernel);
const projectWith = (doc: DesignDocument) => ({ ...emptyProject(), workspaces: { design: doc } });

function boxAndCylinder(): DesignDocument {
  const c = insertPreset(partDocument("box", 40, 30, 20), "cylinder", 10, 10, 5);
  return insertMove(c.doc, [`body:${c.id}`], { ...NO_MOVE, x: 100 }).doc;
}
/** The x values each body's own faces reach, body by body: [lowest, highest]. */
function xs(d: BodiesDrawn): [number, number][] {
  let from = 0;
  return d.bodies.map(({ faces }) => {
    const own: number[] = [];
    d.mesh.triangle_faces.forEach((f, t) => f >= from && f < from + faces && own.push(...[0, 1, 2].map((k) => d.mesh.positions[3 * d.mesh.indices[3 * t + k]])));
    from += faces;
    return [Math.min(...own), Math.max(...own)];
  });
}

test("hand-worked: the box's six faces then the cylinder's three, each run on its own body", async () => {
  const before = await kernel.call("body_count");
  const d = (await registry.bodiesDrawn("design", projectWith(boxAndCylinder())))!;
  assert.deepEqual(d.bodies, [{ ref: { kind: "body", id: "body:feature-1" }, faces: 6 }, { ref: { kind: "body", id: "body:feature-2" }, faces: 3 }]);
  const [box, cylinder] = xs(d);
  assert.ok(Math.abs(box[1] - box[0] - 40) < 1e-9, `the box is 40 wide: ${box}`);
  assert.ok(cylinder[0] > box[1], `the cylinder stands past the box: ${cylinder}`);
  assert.equal(await kernel.call("body_count"), before, "nothing left built");
});

test("a hidden body is not there to click", async () => {
  const d = (await registry.bodiesDrawn("design", projectWith(hideBody(boxAndCylinder(), "body:feature-1", true))))!;
  assert.deepEqual(d.bodies.map((b) => b.ref.id), ["body:feature-2"]);
  assert.equal(Math.max(...d.mesh.triangle_faces), 2);
});

test("Design's own last rebuild is used as it is for that very design, and never for another", async () => {
  const doc = boxAndCylinder();
  const cache = new BodyCache(kernel);
  const shown = await shownBodies(doc, await rebuildTimeline(doc, cache, kernel), cache);
  noteShown(doc, shown);
  let calls = 0;
  const counted = { ...kernel, call: ((...a: Parameters<typeof kernel.call>) => (calls++, kernel.call(...a))) as typeof kernel.call };
  const r = new RepresentationRegistry();
  registerDesign(r, counted);
  const d = (await r.bodiesDrawn("design", projectWith(doc)))!;
  assert.equal(calls, 0, "nothing is built again");
  assert.deepEqual(d, await registry.bodiesDrawn("design", projectWith({ ...doc })), "the same as a rebuild's (a copy is another design)");
  const other = hideBody(doc, "body:feature-2", true);
  assert.deepEqual((await r.bodiesDrawn("design", projectWith(other)))!.bodies.map((b) => b.ref.id), ["body:feature-1"], "an edit is another design: built afresh");
  assert.ok(calls > 0);
  await cache.close();
});

test("the list gives a coloured body's own colour, and none for one without", () => {
  const doc = setBodyColour(boxAndCylinder(), "body:feature-2", "#ff0080");
  assert.deepEqual(registry.objectsOf("design", projectWith(doc)).map((o) => o.colour), [undefined, "#ff0080"]);
});
