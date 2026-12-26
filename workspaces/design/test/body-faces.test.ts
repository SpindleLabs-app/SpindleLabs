// TestLab step T1: Design's face finder (representations.ts `bodyFaces`,
// registered as core's `facesOf("design", …)`). Another workspace asks for a
// body's faces and where the faces it holds are now; the answers come from
// the same scene and names Design's own selection uses, on the real rebuild
// and kernel. Every number is worked out by hand from the box's sizes.

import { test } from "node:test";
import assert from "node:assert/strict";
import { RepresentationRegistry, emptyProject, type BodyReference, type DisplayMesh, type FaceReference, type StableId } from "@fission/core";
import { nodeKernel } from "../../../packages/testing/src/node-kernel.ts";
import { changePreset, insertPreset, partDocument, type DesignDocument } from "../src/document.ts";
import { insertCombine } from "../src/combine.ts";
import { insertMove, NO_MOVE } from "../src/move.ts";
import { insertPattern } from "../src/pattern.ts";
import { BodyCache, rebuildTimeline, takenInDoc } from "../src/rebuild.ts";
import { registerDesign } from "../src/representations.ts";
import { deleteItem, hideBody } from "../src/timeline-edits.ts";

const kernel = nodeKernel();
const registry = new RepresentationRegistry();
registerDesign(registry, kernel);
const projectWith = (doc: DesignDocument) => ({ ...emptyProject(), workspaces: { design: doc } });
const body = (id: string): BodyReference => ({ kind: "body", id: id as StableId });

/** The summed area (mm²) and the z values of the triangles on face `f`. */
function onFace(mesh: DisplayMesh, f: number): { area: number; zs: Set<number> } {
  let area = 0;
  const zs = new Set<number>();
  for (let t = 0; t < mesh.triangle_faces.length; t++) {
    if (mesh.triangle_faces[t] !== f) continue;
    const p = [0, 1, 2].map((k) => mesh.indices[3 * t + k] * 3).map((i) => mesh.positions.slice(i, i + 3));
    const u = p[1].map((x, i) => x - p[0][i]);
    const v = p[2].map((x, i) => x - p[0][i]);
    area += Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2;
    for (const q of p) zs.add(q[2]);
  }
  return { area, zs };
}

test("Design lists each body with its stable reference, the one the face finder takes", () => {
  let doc = partDocument("box", 40, 30, 20);
  doc = insertPreset(doc, "cylinder", 10, 10, 5).doc;
  const listed = registry.objectsOf("design", projectWith(doc));
  assert.deepEqual(
    listed.map((o) => [o.label, o.ref]),
    [
      ["Body 1", { kind: "body", id: "body:feature-1" }],
      ["Body 2", { kind: "body", id: "body:feature-2" }],
    ],
  );
});

test("hand-worked: a 40 × 30 × 20 box's six named faces, its top found again after the box is made 35 high", async () => {
  const doc = partDocument("box", 40, 30, 20);
  const first = await registry.facesOf("design", projectWith(doc), body("body:feature-1"), []);
  assert.equal(first.faces.length, 6); // a box has six faces, each with a name of its own
  assert.ok(first.faces.every((f) => f !== null));
  const top = first.labels.indexOf("Top face");
  assert.ok(top >= 0, `the labels were ${first.labels.join(", ")}`);
  const ref = first.faces[top]!;
  // The top is the 40 × 30 face at the box's highest z, 20 above its lowest: area 40 × 30 = 1200 mm².
  const zAll = first.mesh.positions.filter((_, i) => i % 3 === 2);
  const lo = Math.min(...zAll);
  const t1 = onFace(first.mesh, top);
  assert.ok(Math.abs(t1.area - 1200) < 1e-9, `area ${t1.area}`);
  assert.deepEqual([...t1.zs].map((z) => z - lo), [20]);
  assert.deepEqual(first.inputs, ["feature-1"]);

  // Made 35 high: the same reference finds the top again, now 35 above the bottom, still 1200 mm².
  const taller = changePreset(doc, "feature-1", "box", 40, 30, 35);
  const again = await registry.facesOf("design", projectWith(taller), body("body:feature-1"), [ref]);
  assert.equal(again.found[0].status, "found");
  const at = (again.found[0] as { face: number }).face;
  assert.equal(again.labels[at], "Top face");
  const t2 = onFace(again.mesh, at);
  assert.ok(Math.abs(t2.area - 1200) < 1e-9, `area ${t2.area}`);
  assert.deepEqual([...t2.zs].map((z) => z - Math.min(...again.mesh.positions.filter((_, i) => i % 3 === 2))), [35]);
});

test("a face of another body is gone from this one, and a name no face has is gone, in words; the answers keep the asked order", async () => {
  let doc = partDocument("box", 40, 30, 20);
  doc = insertPreset(doc, "box", 10, 10, 10).doc;
  const one = await registry.facesOf("design", projectWith(doc), body("body:feature-1"), []);
  const two = await registry.facesOf("design", projectWith(doc), body("body:feature-2"), []);
  const topOfTwo = two.faces[two.labels.indexOf("Top face")]!;
  const topOfOne = one.faces[one.labels.indexOf("Top face")]!;
  const madeUp: FaceReference = { kind: "face", id: "face:feature-9/top" as StableId };
  const asked = await registry.facesOf("design", projectWith(doc), body("body:feature-1"), [topOfTwo, madeUp, topOfOne]);
  assert.deepEqual(asked.found[0], { status: "gone", why: "it is on another body now" });
  assert.deepEqual(asked.found[1], { status: "gone", why: "the last edit took it off the body" });
  assert.equal(asked.found[2].status, "found");
});

test("a body the design doesn't build or show now is refused in words, never answered with another body", async () => {
  let doc = partDocument("box", 40, 30, 20);
  doc = insertPreset(doc, "box", 10, 10, 10).doc;
  await assert.rejects(registry.facesOf("design", projectWith(deleteItem(doc, "feature-2")), body("body:feature-2"), []), /the design doesn't build it now/);
  await assert.rejects(registry.facesOf("design", projectWith(hideBody(doc, "body:feature-2", true)), body("body:feature-2"), []), /it is hidden in Design/);
  await assert.rejects(registry.facesOf("design", projectWith(doc), body("feature-2"), []), /is not a body of the design/);
});

test("the bodies the kernel holds come back to where they started after every look-up", async () => {
  const before = await kernel.call("body_count");
  const doc = partDocument("box", 40, 30, 20);
  await registry.facesOf("design", projectWith(doc), body("body:feature-1"), []);
  await assert.rejects(registry.facesOf("design", projectWith(deleteItem(insertPreset(doc, "box", 1, 1, 1).doc, "feature-2")), body("body:feature-2"), []));
  assert.equal(await kernel.call("body_count"), before);
});

/** The design as Design keeps it once built: its bodies numbered and named. */
async function built(doc: DesignDocument): Promise<DesignDocument> {
  const cache = BodyCache.ofItsOwn(kernel);
  try {
    return takenInDoc(doc, await rebuildTimeline(doc, cache, kernel));
  } finally {
    await cache.close();
  }
}

/** A 60 × 40 × 20 box with a groove 10 wide cut right through its height, `x` and `y` where the 20 × 10 × 30 cutter stands. */
async function grooved(x: number, y: number): Promise<{ whole: DesignDocument; cut: DesignDocument }> {
  const whole = await built(partDocument("box", 60, 40, 20));
  const cutter = insertPreset(whole, "box", 20, 10, 30);
  const placed = insertMove(cutter.doc, [`body:${cutter.id}`], { ...NO_MOVE, x, y, z: -5 }).doc;
  return { whole, cut: await built(insertCombine(placed, "body:feature-1", [`body:${cutter.id}`], "cut", false).doc) };
}
const areaOf = (mesh: DisplayMesh, f: number) => Math.round(onFace(mesh, f).area * 1e6) / 1e6;

test("a face an edit cut into pieces is said, never moved to the largest; a groove beside it leaves it followed (bug-reports #79)", async () => {
  // The left face, x = 0, is 40 × 20 = 800 mm². A groove over y 10 to 20 leaves it 10 × 20 = 200 and 20 × 20 = 400.
  const { whole, cut } = await grooved(-5, 10);
  const first = await registry.facesOf("design", projectWith(whole), body("body:feature-1"), []);
  const left = first.faces[first.labels.indexOf("Left face")]!;
  assert.equal(areaOf(first.mesh, first.labels.indexOf("Left face")), 800);
  const after = await registry.facesOf("design", projectWith(cut), body("body:feature-1"), [left]);
  assert.deepEqual(after.found[0], { status: "gone", why: "the last edit cut it into pieces" });

  // A piece picked after the cut is found as that piece, and said once the cut is gone and its face is whole again.
  const small = after.faces.findIndex((f, i) => f !== null && after.labels[i] === "Left face 2" && areaOf(after.mesh, i) === 200); // level with the 400 mm² piece, so the smaller is 2
  assert.ok(small >= 0, "the 200 mm² piece has a name of its own");
  const again = await registry.facesOf("design", projectWith(cut), body("body:feature-1"), [after.faces[small]!]);
  assert.deepEqual(again.found[0], { status: "found", face: small });
  const back = await registry.facesOf("design", projectWith(whole), body("body:feature-1"), [after.faces[small]!]);
  assert.deepEqual(back.found[0], { status: "gone", why: "it is part of a bigger face, or a different size, after the last edit" });

  const beside = await grooved(20, 10);
  const clear = await registry.facesOf("design", projectWith(beside.cut), body("body:feature-1"), [left]);
  assert.equal(clear.found[0].status, "found");
  assert.equal(areaOf(clear.mesh, (clear.found[0] as { face: number }).face), 800);
});

test("every face a body offers is found again as itself; a later copy of a pattern offers none it can't keep (bug-reports #79)", async () => {
  const doc = await built(insertPattern(partDocument("box", 20, 20, 10), ["body:feature-1"], { kind: "linear", direction: "X", spacing: 30, count: 3, join: false } as Parameters<typeof insertPattern>[2]).doc);
  assert.equal(doc.bodies!.length, 3);
  const offered: number[] = [];
  for (const b of doc.bodies!) {
    const { faces } = await registry.facesOf("design", projectWith(doc), body(b.id), []);
    const named = faces.flatMap((f, i) => (f === null ? [] : [{ f, i }]));
    offered.push(named.length);
    const { found } = await registry.facesOf("design", projectWith(doc), body(b.id), named.map((n) => n.f));
    assert.deepEqual(found, named.map((n) => ({ status: "found", face: n.i })), b.id);
  }
  // The box and the first copy keep their six; the second copy's names are the first copy's.
  assert.deepEqual(offered, [6, 6, 0]);
});
