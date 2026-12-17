// The mesh cache from what Design draws (.spindle plan PR 5), with the real kernel: each body's id, number, face names
// and mesh (drawn-meshes.ts), saved in a package (core writeProjectFile), read back (readProjectFile), and compared with
// a fresh rebuild of the same history, the way the app checks an opened file (apps/fission mesh-cache-check.ts). The
// cache always loses: one moved by a micrometre, with its hash still matching, is caught and logged, never kept.
import { test } from "node:test";
import assert from "node:assert/strict";
import { emptyProject, projectToJson, readProjectFile, writeProjectFile, type WriteOptions } from "@fission/core";
import { meshDifference, type MeshBody } from "@fission/open-format";
import { nodeKernel } from "../../../packages/testing/src/node-kernel.ts";
import { checkMeshCache } from "../../../apps/fission/src/mesh-cache-check.ts";
import { insertCombine } from "../src/combine.ts";
import { insertPreset, numberPieces, partDocument, type DesignDocument } from "../src/document.ts";
import { drawnMeshes } from "../src/drawn-meshes.ts";
import { insertMove, NO_MOVE } from "../src/move.ts";
import { BodyCache, rebuildTimeline } from "../src/rebuild.ts";
import { joinBodies, shownBodies } from "../src/scene.ts";

const kernel = nodeKernel();
const KERNEL = await kernel.call("kernel_version");
const OPTIONS: WriteOptions = { now: "2026-12-17T00:00:00Z", generator: { name: "SpindleLabs", version: "test" }, newId: () => "11111111-2222-4333-8444-555555555555" };

/** Design's drawn bodies for `doc`, rebuilt from nothing as an opened file is. */
async function drawn(doc: DesignDocument) {
  const cache = new BodyCache(kernel);
  const build = await rebuildTimeline(doc, cache, kernel);
  const numbered = numberPieces(doc, Object.keys(build.bodies));
  const scene = joinBodies(await shownBodies(numbered, build, cache), build);
  const bodies = drawnMeshes(scene);
  await cache.close();
  return bodies;
}
const textOf = (doc: DesignDocument) => projectToJson({ ...emptyProject("Untitled"), workspaces: { design: doc } });

test("hand-worked: a 10 × 20 × 30 box draws as Body 1, each triangle lying on the face its name says", async () => {
  const doc = partDocument("box", 10, 20, 30);
  const id = doc.timeline.features[0].id;
  const [body, ...more] = await drawn(doc);
  assert.equal(more.length, 0);
  assert.equal(body.id, `body:${id}`);
  assert.equal(body.number, 1);
  assert.deepEqual([...body.faces].sort(), ["back", "bottom", "front", "left", "right", "top"].map((r) => `face:${id}/${r}`).sort());
  // Spec 10.11's box roles, worked out by hand: bottom z = 0, top z = 30, front y = 0, back y = 20, left x = 0, right x = 10.
  const plane: Record<string, [number, number]> = { bottom: [2, 0], top: [2, 30], front: [1, 0], back: [1, 20], left: [0, 0], right: [0, 10] };
  assert.equal(body.triangleFaces.length, 12); // two a face
  for (let t = 0; t < body.triangleFaces.length; t++) {
    const role = body.faces[body.triangleFaces[t]]!.split("/")[1];
    const [axis, at] = plane[role];
    for (let c = 0; c < 3; c++) assert.equal(body.positions[3 * body.indices[3 * t + c] + axis], at, `triangle ${t} on ${role}`);
  }
});

test("a hidden body is not drawn, so not cached; the rest keep their numbers", async () => {
  let { doc, id } = insertPreset(partDocument("box", 10, 10, 10), "box", 5, 5, 5);
  doc = insertMove(doc, [`body:${id}`], { ...NO_MOVE, x: 20 }).doc;
  const first = doc.timeline.features[0].id;
  assert.deepEqual((await drawn(doc)).map((b) => [b.id, b.number]), [[`body:${first}`, 1], [`body:${id}`, 2]]);
  assert.deepEqual((await drawn({ ...doc, hidden: [`body:${first}`] })).map((b) => [b.id, b.number]), [[`body:${id}`, 2]]);
});

test("a Combine's result is cached with the design's names: every face named, a cut face by its full name", async () => {
  let doc = partDocument("box", 100, 20, 10);
  const bar = `body:${doc.timeline.features[0].id}`;
  const tool = insertPreset(doc, "box", 10, 40, 20);
  doc = insertMove(tool.doc, [`body:${tool.id}`], { ...NO_MOVE, x: 30, y: -10, z: -5 }).doc;
  doc = insertCombine(doc, bar, [`body:${tool.id}`], "cut").doc;
  const bodies = await drawn(doc);
  assert.equal(bodies.length, 2); // the bar's two pieces; the tool used up
  for (const b of bodies) {
    assert.ok(b.faces.every((f) => f !== null && f.startsWith("face:")), JSON.stringify(b.faces));
    assert.ok(b.faces.some((f) => f!.startsWith(`face:${tool.id}/`)), "the slot's walls are named by the tool's faces");
  }
});

test("a face with no name of its own is cached as null (nothing may hold it); the mesh is the kernel's, as given", () => {
  const mesh = { positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], normals: [], indices: [0, 1, 2], triangle_faces: [1], edge_lines: [], edge_line_edges: [] };
  const names = { feature: "feature-1", faces: ["top", null], edges: [], shared: { faces: new Map(), edges: new Map() } };
  const scene = { bodies: [{ body: "body:feature-1", feature: "feature-1", place: 4, view: { faces: 2, edges: 0, mesh }, names }], mesh, faceStart: [0], edgeStart: [0] } as unknown as Parameters<typeof drawnMeshes>[0];
  assert.deepEqual(drawnMeshes(scene), [{ id: "body:feature-1", number: 4, faces: ["face:feature-1/top", null], positions: mesh.positions, indices: mesh.indices, triangleFaces: mesh.triangle_faces }]);
});

/** A small design with a curved face (a cylinder joined beside a box) for the round trips below. */
function design(): DesignDocument {
  const { doc, id } = insertPreset(partDocument("box", 30, 20, 10), "cylinder", 12, 12, 25);
  return insertMove(doc, [`body:${id}`], { ...NO_MOVE, x: 50, y: 0.1, z: -0.3 }).doc;
}

test("saved, opened and rebuilt from nothing: the cache is exactly the rebuild, number for number (same kernel)", async () => {
  const doc = design();
  const bodies = await drawn(doc);
  const text = textOf(doc);
  const { bytes } = await writeProjectFile(text, null, { ...OPTIONS, mesh: { kernel: KERNEL, bodies } });
  const read = await readProjectFile(bytes);
  assert.equal(new TextDecoder().decode(read.history), text);
  assert.equal(read.mesh!.source.kernel, KERNEL);
  const rebuilt = await drawn(doc);
  assert.equal(meshDifference(read.mesh!.bodies, rebuilt), null);
  const opened = {};
  const check = checkMeshCache(read.mesh!, { design: opened, bodies: rebuilt }, opened, KERNEL);
  assert.deepEqual([check.result, check.cacheKernel, check.ourKernel], ["same", KERNEL, KERNEL]);
  assert.equal(check.words, `The opened file's mesh cache (this kernel (v${KERNEL})) is exactly the rebuild.`);
});

test("cache loses: a cache whose hash matches the history but whose geometry is quietly moved 1 µm is caught, the rebuild shown", async () => {
  const doc = design();
  const bodies = await drawn(doc);
  // One vertex of the cylinder moved by 1 µm along x before saving: the file's hashes are all right, the shape is not.
  const moved: MeshBody[] = bodies.map((b, i) => (i === 1 ? { ...b, positions: b.positions.map((x, k) => (k === 30 ? x + 0.001 : x)) } : b));
  const { bytes } = await writeProjectFile(textOf(doc), null, { ...OPTIONS, mesh: { kernel: KERNEL, bodies: moved } });
  const read = await readProjectFile(bytes);
  assert.deepEqual(read.dropped, [], "the reader can't tell: the cache is well formed and made from this history");
  const opened = {};
  const rebuilt = await drawn(doc);
  const check = checkMeshCache(read.mesh!, { design: opened, bodies: rebuilt }, opened, KERNEL);
  assert.equal(check.result, "differs");
  assert.match(check.words, new RegExp(`^The opened file's mesh cache \\(this kernel \\(v${KERNEL.replaceAll(".", "\\.")}\\)\\) differs from the rebuild, which is what shows: ${bodies[1].id} positions\\[30\\] is `));
  assert.match(check.words, /\(moved 0\.00099\d+ mm\)\.$/); // 1 µm, as near as a 32-bit float at x ≈ 50 mm holds it
  // What shows is the rebuild: the check reads the cache and changes nothing of either.
  assert.equal(meshDifference(rebuilt, await drawn(doc)), null);
});

test("a cache from another kernel build is compared all the same and says both builds; not compared when the design isn't drawn as opened", async () => {
  const doc = design();
  const bodies = await drawn(doc);
  const { bytes } = await writeProjectFile(textOf(doc), null, { ...OPTIONS, mesh: { kernel: "0.0.1", bodies } });
  const read = await readProjectFile(bytes);
  const opened = {};
  const check = checkMeshCache(read.mesh!, { design: opened, bodies: await drawn(doc) }, opened, KERNEL);
  assert.deepEqual([check.result, check.words], ["same", `The opened file's mesh cache (kernel v0.0.1, rebuilt here by v${KERNEL}) is exactly the rebuild.`]);
  assert.match(checkMeshCache(read.mesh!, { design: opened, bodies: [] }, opened, null).words, /\(kernel v0\.0\.1, rebuilt here by a kernel not yet known\) differs from the rebuild, which is what shows: the cache holds 2 bodies, the rebuild 0\.$/);
  const unseen = checkMeshCache(read.mesh!, null, opened, KERNEL);
  assert.deepEqual([unseen.result, unseen.words], ["not-compared", `The opened file's mesh cache (kernel v0.0.1, rebuilt here by v${KERNEL}) was not compared: the design was not drawn as opened (changed, still rebuilding or not on screen).`]);
  const changed = checkMeshCache(read.mesh!, { design: {}, bodies }, opened, KERNEL);
  assert.deepEqual([changed.result, changed.words], ["not-compared", `The opened file's mesh cache (kernel v0.0.1, rebuilt here by v${KERNEL}) was not compared: the design changed before its rebuild was drawn.`]);
});

test("a stale cache never reaches the check: the history changed, so the reader dropped it", async () => {
  const doc = design();
  const { bytes } = await writeProjectFile(textOf(doc), null, { ...OPTIONS, mesh: { kernel: KERNEL, bodies: await drawn(doc) } });
  // The history edited inside the package (the manifest's SHA-256 put right too) while the cache keeps the old stamp.
  const { readPackage, writePackage } = await import("@fission/open-format");
  const pkg = await readPackage(bytes);
  const edited = new TextEncoder().encode(textOf(partDocument("box", 1, 2, 3)));
  const history = pkg.manifest.parts.find((p) => p.role === "history")!;
  const parts = new Map(pkg.parts);
  parts.set(history.path, edited);
  const read = await readProjectFile(await writePackage({ manifest: pkg.manifest, parts }));
  assert.equal(read.mesh, null);
  assert.match(read.dropped[0], /mesh\.json \(mesh\) dropped: it was made from another history \(stale\)/);
});
