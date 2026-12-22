// The solid cache from what Design draws (.spindle plan PR 5c), with the real kernel: each shown body's handle, id,
// number and face and edge names (drawn-meshes.ts drawnSolids), written by the kernel into a package (core
// writeProjectFile), read back (readProjectFile), and compared with the kernel's text for a fresh rebuild of the same
// history, the way the app checks an opened file (apps/fission brep-cache-check.ts). The cache always loses: one moved
// by one unit in the last place, with its hash still matching, is caught and logged, never kept.
import { test } from "node:test";
import assert from "node:assert/strict";
import { emptyProject, projectToJson, readProjectFile, writeProjectFile, type CacheSource, type SolidCacheBody, type WriteOptions } from "@fission/core";
import { readPackage, writePackage } from "@fission/open-format";
import { nodeKernel } from "../../../packages/testing/src/node-kernel.ts";
import { checkSolidCache } from "../../../apps/fission/src/brep-cache-check.ts";
import { insertCombine } from "../src/combine.ts";
import { insertPreset, numberPieces, partDocument, type DesignDocument } from "../src/document.ts";
import { drawnSolids } from "../src/drawn-meshes.ts";
import { insertMove, NO_MOVE } from "../src/move.ts";
import { BodyCache, rebuildTimeline } from "../src/rebuild.ts";
import { joinBodies, shownBodies } from "../src/scene.ts";

const kernel = nodeKernel();
const KERNEL = await kernel.call("kernel_version");
const OPTIONS: WriteOptions = { now: "2026-12-17T00:00:00Z", generator: { name: "SpindleLabs", version: "test" }, newId: () => "11111111-2222-4333-8444-555555555555" };
const textOf = (doc: DesignDocument) => projectToJson({ ...emptyProject("Untitled"), workspaces: { design: doc } });

/** `doc` rebuilt from nothing as an opened file is, its drawn solids handed to `use` while the kernel still holds them. */
async function withDrawn<T>(doc: DesignDocument, use: (bodies: SolidCacheBody[]) => Promise<T>): Promise<T> {
  const cache = new BodyCache(kernel);
  const build = await rebuildTimeline(doc, cache, kernel);
  const numbered = numberPieces(doc, Object.keys(build.bodies));
  const scene = joinBodies(await shownBodies(numbered, build, cache), build);
  const handles = Object.fromEntries(Object.entries(build.bodies).map(([id, b]) => [id, b.handle]));
  try {
    return await use(drawnSolids(scene, handles)!);
  } finally {
    await cache.close();
  }
}
/** The kernel's solid cache text of `doc` as drawn, under `source`. */
const textFor = (doc: DesignDocument, source: CacheSource) =>
  withDrawn(doc, async (bodies) => {
    const answer = await kernel.call("body_brep_cache", { source, bodies });
    assert.ok("text" in answer, JSON.stringify(answer));
    return answer.text;
  });
/** `doc` saved with its solid cache, as the app saves it. */
const saved = (doc: DesignDocument, kernelName = KERNEL) =>
  withDrawn(doc, (bodies) => writeProjectFile(textOf(doc), null, { ...OPTIONS, brep: { kernel: kernelName, write: (source) => kernel.call("body_brep_cache", { source, bodies }) } }));

test("hand-worked: a 10 × 20 × 30 box's solid cache names each face by its role, each plane where the role says", async () => {
  const doc = partDocument("box", 10, 20, 30);
  const id = doc.timeline.features[0].id;
  const file = await saved(doc);
  assert.equal(file.brepLeftOut, undefined);
  const read = await readProjectFile(file.bytes);
  const cache = JSON.parse(read.brep!.text);
  assert.equal(cache.bodies.length, 1);
  const [body] = cache.bodies;
  assert.deepEqual([body.id, body.number, body.faces.length, body.edges.length, body.vertices.length], [`body:${id}`, 1, 6, 12, 8]);
  // Spec 10.11's box roles, worked out by hand: each face's outward normal and the coordinate its plane sits at.
  const want: Record<string, [number[], number, number]> = {
    bottom: [[0, 0, -1], 2, 0], top: [[0, 0, 1], 2, 30], front: [[0, -1, 0], 1, 0], back: [[0, 1, 0], 1, 20], left: [[-1, 0, 0], 0, 0], right: [[1, 0, 0], 0, 10],
  };
  const roles = body.faces.map((f: { name: string }) => f.name.split("/")[1]).sort();
  assert.deepEqual(roles, Object.keys(want).sort());
  for (const face of body.faces) {
    const [normal, axis, at] = want[face.name.split("/")[1]]!;
    assert.equal(face.surface.type, "plane");
    assert.deepEqual(face.surface.normal.map((x: number) => x + 0), normal, face.name); // + 0: -0 and 0 alike here
    assert.equal(face.surface.origin[axis], at, face.name);
  }
  // Every edge of a plain box has a name of its own (its two faces'), as a reference to it would hold.
  assert.ok(body.edges.every((e: { name: string | null }) => typeof e.name === "string" && e.name.startsWith("edge:")), JSON.stringify(body.edges.map((e: { name: unknown }) => e.name)));
});

test("a Combine's result is cached with every face and edge named by the design", async () => {
  let doc = partDocument("box", 100, 20, 10);
  const bar = `body:${doc.timeline.features[0].id}`;
  const tool = insertPreset(doc, "box", 10, 40, 20);
  doc = insertMove(tool.doc, [`body:${tool.id}`], { ...NO_MOVE, x: 30, y: -10, z: -5 }).doc;
  doc = insertCombine(doc, bar, [`body:${tool.id}`], "cut").doc;
  const cache = JSON.parse((await readProjectFile((await saved(doc)).bytes)).brep!.text);
  assert.equal(cache.bodies.length, 2); // the bar's two pieces; the tool used up
  for (const b of cache.bodies) {
    assert.ok(b.faces.every((f: { name: string | null }) => f.name !== null && f.name.startsWith("face:")));
    // Once a Combine has built, the design names every edge too (spec 10.11), the cut's new edges by both faces' full names.
    assert.ok(b.edges.every((e: { name: string | null }) => e.name !== null && e.name.startsWith("edge:")));
    assert.ok(b.edges.some((e: { name: string }) => e.name.includes(`face:${tool.id}/`)), "the slot's edges are named by the tool's faces");
  }
});

/** A small design with a curved face (a cylinder beside a box, moved off the grid) for the round trips below. */
function design(): DesignDocument {
  const { doc, id } = insertPreset(partDocument("box", 30, 20, 10), "cylinder", 12, 12, 25);
  return insertMove(doc, [`body:${id}`], { ...NO_MOVE, x: 50, y: 0.1, z: -0.3 }).doc;
}

test("saved, opened and rebuilt from nothing: the cache is the rebuild's text byte for byte; saved again, the same package bytes", async () => {
  const doc = design();
  const first = await saved(doc);
  const read = await readProjectFile(first.bytes);
  assert.deepEqual(read.dropped, []);
  const opened = {};
  const rebuilt = await textFor(doc, read.brep!.source);
  const check = checkSolidCache(read.brep!, { design: opened, answer: { text: rebuilt } }, opened, KERNEL);
  assert.deepEqual([check.result, check.words], ["same", `The opened file's solid cache (this kernel (v${KERNEL})) is exactly the rebuild.`]);
  // The open, rebuild and save again of an unchanged design: the very same bytes, caches and all.
  assert.deepEqual((await saved(doc)).bytes, first.bytes);
});

test("cache loses: a cache whose hash matches the history but one of whose numbers is quietly the next double is caught, the rebuild shown", async () => {
  const doc = design();
  const file = await saved(doc);
  const pkg = await readPackage(file.bytes);
  const text = new TextDecoder().decode(pkg.parts.get("brep.json")!);
  const json = JSON.parse(text);
  const x = json.bodies[1].vertices[0][0] as number;
  const bits = new BigUint64Array(new Float64Array([x]).buffer);
  bits[0]! += 1n; // the next double up from x
  const moved = new Float64Array(bits.buffer)[0]!;
  // Only that number's text changed in the kernel's own layout (one number to a line), so every other byte is the kernel's.
  const lines = text.split("\n");
  const at = lines.findIndex((l, k) => k > text.slice(0, text.indexOf('"vertices"', text.indexOf('"id": "body:', text.indexOf('"id": "body:') + 1))).split("\n").length - 1 && l.trim() === `${x},`);
  lines[at] = lines[at]!.replace(`${x}`, `${moved}`);
  const parts = new Map(pkg.parts);
  parts.set("brep.json", new TextEncoder().encode(lines.join("\n")));
  const read = await readProjectFile(await writePackage({ manifest: pkg.manifest, parts }));
  assert.deepEqual(read.dropped, [], "the reader can't tell: the cache is well formed and made from this history");
  const opened = {};
  const check = checkSolidCache(read.brep!, { design: opened, answer: { text: await textFor(doc, read.brep!.source) } }, opened, KERNEL);
  assert.equal(check.result, "differs");
  assert.match(check.words, /differs from the rebuild, which is what shows: body:[\w-]+\.vertices\[0\]\[0\] is /);
  assert.ok(check.words.endsWith(`is ${moved} in the cache, ${x} in the rebuild (${moved - x} apart).`), check.words);
});

test("a cache from another kernel build is compared all the same and says both builds; not compared when not drawn as opened or refused", async () => {
  const doc = design();
  const read = await readProjectFile((await saved(doc, "0.0.1")).bytes);
  assert.equal(read.brep!.source.kernel, "0.0.1");
  const opened = {};
  const rebuilt = await textFor(doc, read.brep!.source);
  const check = checkSolidCache(read.brep!, { design: opened, answer: { text: rebuilt } }, opened, KERNEL);
  assert.deepEqual([check.result, check.words], ["same", `The opened file's solid cache (kernel v0.0.1, rebuilt here by v${KERNEL}) is exactly the rebuild.`]);
  const by = `kernel v0.0.1, rebuilt here by v${KERNEL}`;
  const cases: [Parameters<typeof checkSolidCache>[1], string][] = [
    [null, "the design was not drawn as opened (changed, still rebuilding or not on screen)"],
    [{ design: {}, answer: { text: rebuilt } }, "the design changed before its rebuild was drawn"],
    [{ failed: "The body asked about is gone" }, "the kernel couldn't write the rebuild's (The body asked about is gone)"],
    [{ design: opened, answer: { refused: "unsupported", message: "unsupported: a cone" } }, "the kernel has no solid cache for the rebuild (unsupported: unsupported: a cone)"],
  ];
  for (const [rebuild, why] of cases) {
    const not = checkSolidCache(read.brep!, rebuild, opened, KERNEL);
    assert.deepEqual([not.result, not.words], ["not-compared", `The opened file's solid cache (${by}) was not compared: ${why}.`]);
  }
});

test("a stale solid cache never reaches the check: the history changed, so the reader dropped it", async () => {
  const doc = design();
  const pkg = await readPackage((await saved(doc)).bytes);
  const history = pkg.manifest.parts.find((p) => p.role === "history")!;
  const parts = new Map(pkg.parts);
  parts.set(history.path, new TextEncoder().encode(textOf(partDocument("box", 1, 2, 3))));
  const read = await readProjectFile(await writePackage({ manifest: pkg.manifest, parts }));
  assert.equal(read.brep, null);
  assert.match(read.dropped[0]!, /brep\.json \(brep\) dropped: it was made from another history \(stale\)/);
});

test("a shown body with no handle (the scene and the build disagree) gives no solids, so no cache of other bodies", async () => {
  const mesh = { positions: [], normals: [], indices: [], triangle_faces: [], edge_lines: [], edge_line_edges: [] };
  const names = { feature: "feature-1", faces: [], edges: [], shared: { faces: new Map(), edges: new Map() } };
  const scene = { bodies: [{ body: "body:feature-1", feature: "feature-1", place: 1, view: { faces: 0, edges: 0, mesh }, names }], mesh, faceStart: [0], edgeStart: [0] } as unknown as Parameters<typeof drawnSolids>[0];
  assert.equal(drawnSolids(scene, {}), null);
  assert.deepEqual(drawnSolids(scene, { "body:feature-1": 7 }), [{ handle: 7, id: "body:feature-1", number: 1, faceNames: [], edgeNames: [] }]);
});
