// Bug-reports #75 M2-5: an uneven Chamfer keeps each distance on the face it
// was made along (chamfer-sides.ts), when the extrude under it is flipped or
// a cut reaches the edge's corner, which turn the edge round its faces in
// the kernel. Real rebuild, real kernel; every place by hand from the
// extrude of a 40 × 30 rectangle 20 high (x 0..40, y 0..30, z 0..20, or
// z −20..0 flipped).

import { test } from "node:test";
import assert from "node:assert/strict";
import { KernelError, type BodyView } from "@fission/core";
import { nodeKernel } from "../../../packages/testing/src/node-kernel.ts";
import { changedChamfer, insertChamfer } from "../src/chamfer.ts";
import { chamferSided } from "../src/chamfer-sides.ts";
import { editPreviewInput, previewChamfer } from "../src/chamfer-preview.ts";
import { chamferOf, insertPreset, partDocument, readDesignDocument, type ChamferSizing, type DesignDocument } from "../src/document.ts";
import { insertCombine } from "../src/combine.ts";
import { extrudeSketch, setExtrudeFlip } from "../src/extrude.ts";
import { changedMove, insertMove, NO_MOVE } from "../src/move.ts";
import { addSketch, drawRectangle } from "../src/sketch.ts";
import { BodyCache, followedDoc, rebuildTimeline, type FeatureResult } from "../src/rebuild.ts";

const kernel = nodeKernel();

/** An empty design's extrude of a 40 × 30 rectangle from the origin, 20 up, and its faces' names by side. */
function block(): { doc: DesignDocument; id: string; face: Record<"front" | "right" | "back" | "left" | "top" | "bottom", string> } {
  const box = partDocument("box", 1, 1, 1);
  const k = addSketch({ ...box, profiles: [], timeline: { features: [] }, bodies: [], nextBody: 1 }, "XY");
  const x = extrudeSketch(drawRectangle(k.doc, k.id, [0, 0], [40, 30]).doc, k.id, 20);
  const [front, right, back, left] = x.doc.sketches[0].curves.map((c) => `face:${x.id}/side:${c.id}`);
  return { doc: x.doc, id: x.id, face: { front, right, back, left, top: `face:${x.id}/end`, bottom: `face:${x.id}/start` } };
}

const edgeOf = (a: string, b: string) => `design:${encodeURIComponent([a, b].sort().join("+"))}`;

interface Seen {
  doc: DesignDocument;
  result: FeatureResult;
  /** The outward normal of the Chamfer's face for its k-th edge (from 1), and the body's volume. */
  normal(k: number): number[];
  volume: number;
}

/** `doc` rebuilt and settled as the app does after an edit, with Chamfer `id`'s faces on `body`. */
async function seen(doc: DesignDocument, id: string, body: string): Promise<Seen> {
  const cache = new BodyCache(kernel);
  try {
    const build = await rebuildTimeline(doc, cache, kernel);
    assert.equal(build.results[id].status, "built", JSON.stringify(build.results[id]));
    const b = build.bodies[body];
    const view = await cache.view(b.handle);
    const normal = (k: number) => view.face_normals[b.named!.faces.findIndex((f) => f.names.includes(`face:${id}/chamfer:${k}`))]!;
    return { doc: followedDoc(doc, build), result: build.results[id], normal, volume: view.volume };
  } finally {
    await cache.close();
  }
}

const near = (got: readonly number[], want: readonly number[], what: string) =>
  assert.ok(got.length === want.length && got.every((x, i) => Math.abs(x - want[i]) <= 1e-9), `${what}: ${JSON.stringify(got)}, expected ${JSON.stringify(want)}`);

/** Cut `a` mm back along a face facing `n` and `b` mm back along one facing `m`, the slope between faces n·b + m·a, made unit: the longer the cut along a face, the more it faces that face's way. */
const slope = (n: readonly number[], a: number, m: readonly number[], b: number) => n.map((x, k) => (x * a + m[k] * b) / Math.hypot(a, b));

test("hand-worked: a 1 × 4 mm chamfer on the top front edge keeps its 1 on the side it was made along when the extrude is flipped, and Flip still swaps it", async () => {
  const { doc, id, face } = block();
  const c = insertChamfer(doc, `body:${id}`, [edgeOf(face.top, face.front)], { two: [1, 4] });
  const s = await seen(c.doc, c.id, `body:${id}`);
  const [side] = chamferOf(s.doc.timeline.features.find((f) => f.id === c.id)!).sides!;
  assert.ok(side === face.top || side === face.front, side);
  // 1 along the kept face, 4 along the other, whichever the kernel chose when it was made.
  const want = (up: number, flip: boolean) => {
    const [alongTop, alongFront] = (side === face.top) !== flip ? [1, 4] : [4, 1];
    return slope([0, 0, up], alongTop, [0, -1, 0], alongFront);
  };
  near(s.normal(1), want(1, false), "as made");
  const flipped = await seen(setExtrudeFlip(s.doc, true, id), c.id, `body:${id}`);
  near(flipped.normal(1), want(-1, false), "extrude flipped");
  assert.ok(Math.abs(flipped.volume - (24000 - (40 * 1 * 4) / 2)) < 1e-6, `volume ${flipped.volume}`);
  // The Chamfer's own Flip swaps the two on either.
  near((await seen(changedChamfer(s.doc, c.id, { two: [1, 4] }, true), c.id, `body:${id}`)).normal(1), want(1, true), "the Chamfer flipped");
  near((await seen(changedChamfer(flipped.doc, c.id, { two: [1, 4] }, true), c.id, `body:${id}`)).normal(1), want(-1, true), "both flipped");
});

test("hand-worked: a notch slid to the corner of an edge's end leaves the 1 × 4 mm chamfer the way it lay, for every edge of the box", async () => {
  const { doc, id, face } = block();
  const t = insertPreset(doc, "box", 10, 10, 50);
  const m = insertMove(t.doc, [`body:${t.id}`], { ...NO_MOVE, x: 15, y: 10, z: -10 });
  const cut = insertCombine(m.doc, `body:${id}`, [`body:${t.id}`], "cut");
  const f = face;
  const edges: [string, string][] = [[f.top, f.front], [f.top, f.right], [f.top, f.back], [f.top, f.left], [f.bottom, f.front], [f.bottom, f.right], [f.bottom, f.back], [f.bottom, f.left]];
  for (const [a, b] of edges) {
    const c = insertChamfer(cut.doc, `body:${id}`, [edgeOf(a, b)], { two: [1, 4] });
    const s = await seen(c.doc, c.id, `body:${id}`);
    for (const at of [{ x: -5, y: -5 }, { x: 35, y: -5 }, { x: 35, y: 25 }, { x: -5, y: 25 }]) {
      const q = await seen(changedMove(s.doc, m.id, { ...NO_MOVE, z: -10, ...at }), c.id, `body:${id}`);
      near(q.normal(1), s.normal(1), `edge ${a} and ${b}, notch at ${JSON.stringify(at)}`);
    }
  }
});

test("hand-worked: two edges that come to need different flips are both cut the way they lay, and Edit feature's preview is the same body", async () => {
  const { doc, id, face } = block();
  // The top front edge and the bottom back one: no corner shared. A notch over the front left corner reaches only the first.
  const t = insertPreset(doc, "box", 10, 10, 50);
  const m = insertMove(t.doc, [`body:${t.id}`], { ...NO_MOVE, x: 15, y: 10, z: -10 });
  const cut = insertCombine(m.doc, `body:${id}`, [`body:${t.id}`], "cut");
  const body = `body:${id}`;
  let mixed = 0;
  for (const [e1, e2] of [[edgeOf(face.top, face.front), edgeOf(face.bottom, face.back)], [edgeOf(face.bottom, face.front), edgeOf(face.top, face.back)], [edgeOf(face.top, face.left), edgeOf(face.bottom, face.right)], [edgeOf(face.bottom, face.left), edgeOf(face.top, face.right)]]) {
    for (const size of [{ two: [1, 4] }, { angle: [2, 20] }] as ChamferSizing[]) {
      const c = insertChamfer(cut.doc, body, [e1, e2], size);
      const s = await seen(c.doc, c.id, body);
      for (const at of [{ x: -5, y: -5 }, { x: 35, y: 25 }, { x: 35, y: -5 }, { x: -5, y: 25 }]) {
        const q = await seen(changedMove(s.doc, m.id, { ...NO_MOVE, z: -10, ...at }), c.id, body);
        for (const k of [1, 2]) near(q.normal(k), s.normal(k), `edge ${k} at ${JSON.stringify(size)}, notch at ${JSON.stringify(at)}`);
        const turned = q.result.status === "built" ? q.result.chamfered!.turned : undefined;
        if (turned?.includes(true) && turned.includes(false)) mixed++;
        // The preview, as the tool asks for it (workspace.ts `refreshChamferPreview`): the same volume, flipped or not.
        for (const flip of [false, true]) {
          const edited = changedChamfer(q.doc, c.id, size, flip);
          const cache = new BodyCache(kernel);
          const build = await rebuildTimeline(edited, cache, kernel);
          const input = editPreviewInput(build.results[c.id] as never, build.bodies[body].handle);
          assert.ok(input !== null && "handle" in input);
          const shown = await previewChamfer(kernel, input.handle, input.edges, size, input.edges.map((_, k) => (input.turned?.[k] === true) !== flip));
          const really = await cache.view(build.bodies[body].handle);
          assert.deepEqual([...shown.view.face_normals].map(String).sort(), [...really.face_normals].map(String).sort(), "the preview's faces lie as the result's");
          assert.equal(shown.view.volume, really.volume);
          await cache.close();
        }
      }
    }
  }
  assert.ok(mixed > 0, "some edit left the two edges needing different flips");
});

/** The upright edges of a 10 mm cube, and its top ones: by kernel index on `view`. */
const upright = (view: BodyView) => view.edge_vertices.flatMap(([a, b], e) => (view.vertex_points[a][0] === view.vertex_points[b][0] && view.vertex_points[a][1] === view.vertex_points[b][1] ? [e] : []));

test("chamferSided against one edge at a time: the same volume and faces, whatever the flips; every body but the answer freed", async () => {
  const cache = new BodyCache(kernel);
  const build = await rebuildTimeline(partDocument("box", 10, 20, 30), cache, kernel);
  const { handle } = build.bodies["body:feature-1"];
  const view = await cache.view(handle);
  const edges = upright(view);
  assert.equal(edges.length, 4);
  const start = await kernel.call("body_count");
  for (let bits = 0; bits < 16; bits++) {
    const flips = edges.map((_, k) => ((bits >> k) & 1) === 1);
    const out = await chamferSided(kernel, handle, edges, { two: [1, 3] }, flips);
    const v = await kernel.call("body_view", out.body);
    // Four prisms 30 long of 1 × 3 / 2.
    assert.ok(Math.abs(v.volume - (6000 - 4 * 30 * 1.5)) < 1e-9 * 6000, `volume ${v.volume}`);
    for (const [k, e] of edges.entries()) {
      const one = await kernel.call("body_chamfer", handle, [e], { two: [1, 3] }, flips[k]);
      const alone = (await kernel.call("body_view", one.body)).face_normals[one.faces.findIndex((f) => f.from === "edge")]!;
      const at = out.faces.findIndex((f) => f.from === "edge" && f.edge === e);
      near(v.face_normals[at]!, alone, `edge ${k} of flips ${flips}`);
      await kernel.call("body_free", one.body);
    }
    // Every face kept says which of the box's it was: it faces the same way.
    out.faces.forEach((f, i) => f.from === "face" && near(v.face_normals[i]!, view.face_normals[f.face]!, `face ${i}`));
    assert.equal(out.faces.length, 10);
    await kernel.call("body_free", out.body);
    assert.equal(await kernel.call("body_count"), start, "bodies freed");
  }
  // Too wide for the second go: refused naming the box's own edge, and nothing left behind.
  await assert.rejects(chamferSided(kernel, handle, [edges[0], edges[1]], { two: [1, 25] }, [false, true]), (e) => e instanceof KernelError && e.inputs.every((i) => i.input !== "edge" || edges.includes(i.edge)));
  // Two edges meeting at a corner: refused as the kernel refuses them.
  const at0 = view.edge_vertices.flatMap((ends, e) => (ends.includes(0) ? [e] : []));
  await assert.rejects(chamferSided(kernel, handle, at0.slice(0, 2), { two: [1, 3] }, [false, true]), KernelError);
  assert.equal(await kernel.call("body_count"), start, "bodies freed after the refusals");
  await cache.close();
});

test("the data: sides are kept, read back, and refused when wrong; a version 34 file opens as it was cut", async () => {
  const { doc, id, face } = block();
  const c = insertChamfer(doc, `body:${id}`, [edgeOf(face.top, face.front)], { two: [1, 4] });
  const s = await seen(setExtrudeFlip(c.doc, true, id), c.id, `body:${id}`);
  const json = JSON.stringify(s.doc);
  assert.deepEqual(readDesignDocument(JSON.parse(json)), s.doc);
  const params = (d: DesignDocument) => d.timeline.features.find((f) => f.id === c.id)!.intent.parameters as Record<string, unknown>;
  for (const sides of [[], ["face:a/b", "face:a/c"], [3], "face:a/b", ["edge"]]) {
    const bad = JSON.parse(json);
    params(bad).sides = sides;
    assert.throws(() => readDesignDocument(bad), { message: `Design chamfer ${c.id}'s sides are not one face's name for each of its edges` });
  }
  const old = JSON.parse(json);
  old.version = 34;
  assert.throws(() => readDesignDocument(old), /^Error: Design data says version 34 but has .*, which version 35 brought$/);
  delete params(old).sides;
  const opened = await seen(readDesignDocument(old), c.id, `body:${id}`);
  near(opened.normal(1), s.normal(1), "opened as it was cut");
  assert.deepEqual(opened.doc, s.doc);
});

test("a kernel that stopped while the Chamfer was made says so, never as a refusal of its edges", async () => {
  const { doc, id, face } = block();
  const c = insertChamfer(doc, `body:${id}`, [edgeOf(face.top, face.front)], { two: [1, 4] });
  const s = await seen(c.doc, c.id, `body:${id}`);
  const gone = new KernelError({ kind: "internal-error", message: "the kernel stopped", inputs: [] });
  gone.stoppedKernel = true;
  const cache = new BodyCache({ ...kernel, call: (op: string, ...args: unknown[]) => (op === "body_chamfer" ? Promise.reject(gone) : (kernel.call as (op: string, ...args: unknown[]) => Promise<unknown>)(op, ...args)) } as typeof kernel);
  try {
    const r = (await rebuildTimeline(setExtrudeFlip(s.doc, true, id), cache, kernel)).results[c.id];
    assert.equal(r.status === "failed" ? r.cause : r.status, "stopped");
  } finally {
    await cache.close();
  }
});
