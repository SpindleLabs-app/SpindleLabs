// Extrude up to a face, and Through this wall only (Design data version 37).
// The hand-worked cases are built by the real rebuild on the real kernel,
// each volume worked out beside it from the boxes and the sketch, never from
// the code: what each is for (a part made taller or thicker afterwards keeps
// its fit, where a typed distance does not) and each reason to refuse. Then
// the rules alone at 0.9× and 1.1× of their limits, the data (the reader's
// refusals, the version step) and the edits that keep or let go of an end.
import { test } from "node:test";
import assert from "node:assert/strict";
import { KernelError, type BodySpec, type KernelCalls } from "@fission/core";
import { nodeKernel } from "../../../packages/testing/src/node-kernel.ts";
import { sketchHolds } from "../src/body-uses.ts";
import { changePreset, DESIGN_VERSION, insertPreset, partDocument, readDesignDocument, type DesignDocument } from "../src/document.ts";
import { extrudeEnd, extrudeSketch, setExtrudeEnd, setExtrudeOperation, setExtrudeSymmetric, setExtrudeThrough, type OperationChoice } from "../src/extrude.ts";
import { distanceTo, END_PARALLEL, endWords, levelPlane, throughWall, TO_NO_SYMMETRIC, WALL_NO_SYMMETRIC, WALL_ONLY_CUT, type ExtrudeEnd } from "../src/extrude-end.ts";
import { setExtrudeFlip } from "../src/extrude.ts";
import { drawnOnFace } from "../src/face-sketch.ts";
import { insertMove, NO_MOVE } from "../src/move.ts";
import { endSpec, endStls } from "../src/move-tool.ts";
import { CURVED_END, endFaceAt, laterEnd } from "../src/end-face.ts";
import { joinBodies, shownBodies } from "../src/scene.ts";
import { BodyCache, rebuildTimeline } from "../src/rebuild.ts";
import { addFaceSketch, addSketch, drawRectangle } from "../src/sketch.ts";
import { MAX_TYPED, MIN_TYPED } from "../src/typed-entry.ts";
import { suppressItem } from "../src/timeline-edits.ts";

const kernel = nodeKernel();

/** `doc` (a new one when null) with a box `size` whose low corner is moved to `at`. */
function box(doc: DesignDocument | null, size: [number, number, number], at: [number, number, number] = [0, 0, 0]): { doc: DesignDocument; body: string; item: string } {
  const made = doc === null ? { doc: partDocument("box", ...size), id: "" } : insertPreset(doc, "box", ...size);
  const item = doc === null ? made.doc.timeline.features[0].id : made.id;
  const moved = at.some((v) => v !== 0) ? insertMove(made.doc, [`body:${item}`], { ...NO_MOVE, x: at[0], y: at[1], z: at[2] }).doc : made.doc;
  return { doc: moved, body: `body:${item}`, item };
}

/** `doc` with the rectangle `lo`..`hi` sketched on `plane` and extruded `distance` mm ending as `end` says. */
function extruded(doc: DesignDocument, lo: [number, number], hi: [number, number], distance: number, end: ExtrudeEnd, choice?: OperationChoice, flip = false, plane?: string): { doc: DesignDocument; id: string } {
  const s = plane === undefined ? addSketch(doc) : addSketch(doc, plane as never);
  const e = extrudeSketch(drawRectangle(s.doc, s.id, lo, hi).doc, s.id, distance, flip, undefined, choice);
  return { doc: setExtrudeEnd(e.doc, end, e.id), id: e.id };
}

type Built = { status: string; message?: string; by?: string; input?: string; volume: (body: string) => Promise<number>; bounds: (body: string) => Promise<readonly (readonly number[])[]> };
/** What item `id` of `doc` comes to, handed to `look` while its bodies are there. */
async function rebuilt(doc: DesignDocument, id: string, look: (b: Built) => Promise<void> | void): Promise<void> {
  const cache = new BodyCache(kernel);
  try {
    const build = await rebuildTimeline(doc, cache, kernel);
    const view = (body: string) => cache.view(build.bodies[body].handle);
    await look({ ...(build.results[id] as object), volume: async (b: string) => (await view(b)).volume, bounds: async (b: string) => (await view(b)).bounds } as Built);
  } finally {
    await cache.close();
  }
}

const near = (got: number, want: number, what: string) => assert.ok(Math.abs(got - want) <= 1e-9 * Math.max(1, Math.abs(want)), `${what}: ${got}, expected ${want}`);

test("hand-worked: a post up to the underside of a shelf still reaches it after the shelf is raised; a typed one doesn't", async () => {
  // The shelf 20 × 20 × 4 with its low corner at (0, 0, 30): underside z = 30. The post's square 2..6 (16 mm²) goes up from z = 0
  // to it: 16 × 30 = 480. Typed 5 mm would be 80.
  const shelf = box(null, [20, 20, 4], [0, 0, 30]);
  const face = `face:${shelf.item}/bottom`;
  const names = await namesOf(shelf.doc, shelf.body);
  assert.ok(names.includes(face), `a box names its underside ${face} (${names.join(" ")})`);
  const up = extruded(shelf.doc, [2, 2], [6, 6], 5, { to: face });
  await rebuilt(up.doc, up.id, async (b) => {
    assert.equal(b.status, "built", b.message);
    near(await b.volume(`body:${up.id}`), 480, "up to z = 30");
    near((await b.bounds(`body:${up.id}`))[1][2], 30, "its top");
  });
  // Raised to 45 by its Move: 16 × 45 = 720.
  const raised = { ...up.doc, timeline: { ...up.doc.timeline, features: up.doc.timeline.features.map((f) => (f.intent.type === "move" ? { ...f, intent: { ...f.intent, parameters: { ...f.intent.parameters, z: 45 } } } : f)) } };
  await rebuilt(raised, up.id, async (b) => near(await b.volume(`body:${up.id}`), 720, "the shelf raised"));
  // Up to its top instead (z = 34, right through the shelf): 16 × 34 = 544. Made 10 thick, 16 × 40 = 640.
  const top = extruded(shelf.doc, [2, 2], [6, 6], 5, { to: `face:${shelf.item}/top` });
  await rebuilt(top.doc, top.id, async (b) => near(await b.volume(`body:${top.id}`), 544, "up to its top"));
  await rebuilt(changePreset(top.doc, shelf.item, "box", 20, 20, 10), top.id, async (b) => near(await b.volume(`body:${top.id}`), 640, "made 10 thick"));
});

/** The face names of `body` of `doc`. */
async function namesOf(doc: DesignDocument, body: string): Promise<string[]> {
  const cache = new BodyCache(kernel);
  const build = await rebuildTimeline(doc, cache, kernel);
  const { namedBody } = await import("../src/built-body.ts");
  const b = build.bodies[body];
  const named = namedBody(body, b, await cache.view(b.handle), 0);
  await cache.close();
  return named.faces.flatMap((f) => [...f.names]);
}

test("hand-worked: a Cut up to a face stops there, and a Join up to a face fills the gap", async () => {
  // Plate z −5..5 (10 × 10 × 10) and a marker box whose top is z = 3 beside it: the cut up from z = 0 to z = 3 takes 16 × 3 = 48 of 1,000.
  const plate = box(null, [10, 10, 10], [0, 0, -5]);
  const marker = box(plate.doc, [2, 2, 3], [20, 0, 0]);
  const cut = extruded(marker.doc, [2, 2], [6, 6], 1, { to: `face:${marker.item}/top` }, { operation: "cut", bodies: [plate.body] });
  assert.deepEqual(cut.doc.timeline.features.at(-1)!.dependsOn.slice(1), [plate.item, marker.item], "it depends on the plate it cuts, then the box whose face it goes up to");
  await rebuilt(cut.doc, cut.id, async (b) => near(await b.volume(plate.body), 952, "cut to z = 3"));
  // Two plates 10 × 10 × 2 at z −2..0 and z 7..9: a post between them, joined to both, 200 + 200 + 16 × 7 = 512, one body.
  const low = box(null, [10, 10, 2], [0, 0, -2]);
  const high = box(low.doc, [10, 10, 2], [0, 0, 7]);
  const join = extruded(high.doc, [2, 2], [6, 6], 1, { to: `face:${high.item}/bottom` }, { operation: "join", bodies: [low.body, high.body] });
  assert.deepEqual(join.doc.timeline.features.at(-1)!.dependsOn.slice(1), [low.item, high.item], "the face's item is one it joins already, named once");
  await rebuilt(join.doc, join.id, async (b) => near(await b.volume(low.body), 512, "joined"));
});

test("a face it can't go up to is refused in words: behind, level, tilted, gone; greyed with a suppressed item", async () => {
  const shelf = box(null, [20, 20, 4], [0, 0, 30]);
  const up = extruded(shelf.doc, [2, 2], [6, 6], 5, { to: `face:${shelf.item}/bottom` });
  const says = async (doc: DesignDocument, id: string, words: string) =>
    rebuilt(doc, id, (b) => {
      assert.equal(b.status, "failed");
      assert.equal(b.message, words);
    });
  await says(setExtrudeFlip(up.doc, true, up.id), up.id, endWords("Extrude 1", "behind"));
  const side = extruded(shelf.doc, [2, 2], [6, 6], 5, { to: `face:${shelf.item}/right` });
  await says(side.doc, side.id, endWords("Extrude 1", "slanted"));
  const gone = extruded(shelf.doc, [2, 2], [6, 6], 5, { to: `face:${shelf.item}/nothing` });
  await says(gone.doc, gone.id, endWords("Extrude 1", "lost"));
  const flat = box(null, [20, 20, 4]);
  const level = extruded(flat.doc, [2, 2], [6, 6], 5, { to: `face:${flat.item}/bottom` });
  await says(level.doc, level.id, endWords("Extrude 1", "level"));
  const offUp = extruded(flat.doc, [2, 2], [6, 6], 5, { to: `face:${flat.item}/top` });
  await rebuilt(suppressItem(offUp.doc, flat.item, true), offUp.id, (b) => {
    assert.equal(b.status, "greyed");
    assert.equal(b.by, flat.item);
  });
});

/** A box pipe standing along x: 40 long, 20 × 20 outside, walls `wall` thick, open ends, z −10..10, y −10..10; its body. */
function pipe(wall: number): { doc: DesignDocument; body: string; hole: string } {
  const outer = box(null, [40, 20, 20], [0, -10, -10]);
  // The hole: 20 − 2 × wall square, cut along x from the YZ plane through all.
  const r = 10 - wall;
  const hole = extruded(outer.doc, [-r, -r], [r, r], 1, "through", { operation: "cut", bodies: [outer.body] }, false, "YZ");
  return { doc: hole.doc, body: outer.body, hole: hole.id };
}

test("hand-worked: through one wall of a box pipe leaves the far wall alone, and still does when the wall is made thicker", async () => {
  // Pipe 40 × 20 × 20 with a 14 mm square hole (walls 3): (400 − 196) × 40 = 8,160. A 4 × 4 square cut up from its middle (z = 0)
  // through the top wall (z 7..10) takes 16 × 3 = 48; from below it (z = −20 is not a plane here), through all would take 48 too, so
  // the sketch is drawn at z = 0 of a pipe lifted 15: walls at z 5..8 and z 22..25.
  const p = pipe(3);
  const lifted = insertMove(p.doc, [p.body], { ...NO_MOVE, z: 15 }).doc;
  const choice: OperationChoice = { operation: "cut", bodies: [p.body] };
  const one = extruded(lifted, [10, -2], [14, 2], 1, "wall", choice);
  await rebuilt(one.doc, one.id, async (b) => {
    assert.equal(b.status, "built", b.message);
    near(await b.volume(p.body), 8112, "one wall");
  });
  const all = extruded(lifted, [10, -2], [14, 2], 1, "through", choice);
  await rebuilt(all.doc, all.id, async (b) => near(await b.volume(p.body), 8064, "both walls (the control)"));
  // Made 5 thick (a 10 mm hole): (400 − 100) × 40 = 12,000 less 16 × 5 = 80. A typed 9 mm would stop inside it.
  const q = pipe(5);
  const thick = extruded(insertMove(q.doc, [q.body], { ...NO_MOVE, z: 15 }).doc, [10, -2], [14, 2], 1, "wall", choice);
  await rebuilt(thick.doc, thick.id, async (b) => near(await b.volume(q.body), 11920, "one 5 mm wall"));
  // Two plates touching (z 0..2, 2..4) are one wall; one 1 mm further on is not.
  const a = box(null, [10, 10, 2], [0, 0, 1]);
  const b2 = box(a.doc, [10, 10, 2], [0, 0, 3]);
  const c = box(b2.doc, [10, 10, 2], [0, 0, 6]);
  const three = extruded(c.doc, [2, 2], [6, 6], 1, "wall", { operation: "cut", bodies: [a.body, b2.body, c.body] });
  await rebuilt(three.doc, three.id, async (b) => {
    near(await b.volume(a.body), 168, "first plate");
    near(await b.volume(b2.body), 168, "the one touching it");
    near(await b.volume(c.body), 200, "the one past the gap");
  });
});

test("through one wall with nothing ahead, or nothing of the body in its path, is refused in words", async () => {
  const plate = box(null, [10, 10, 10], [0, 0, 1]);
  const choice: OperationChoice = { operation: "cut", bodies: [plate.body] };
  for (const [what, e] of [["pointing away", extruded(plate.doc, [2, 2], [6, 6], 5, "wall", choice, true)], ["beside it", extruded(plate.doc, [20, 2], [26, 6], 5, "wall", choice)]] as const)
    await rebuilt(e.doc, e.id, (b) => {
      assert.equal(b.status, "failed", what);
      assert.equal(b.message, endWords("Extrude 1", "no-wall"), what);
    });
});

test("a tilted cut finds its wall along its own way", async () => {
  // Plates 40 × 40 × 2, z 0..2 and 9..11, turned 30° about x together. The sketch is on the first one's under side, so the
  // wall starts at the sketch: 16 × 2 = 32 taken from 3,200, the second untouched.
  const a = box(null, [40, 40, 2]);
  const b = box(a.doc, [40, 40, 2], [0, 0, 9]);
  const turned = insertMove(b.doc, [a.body, b.body], { ...NO_MOVE, turnX: 30 }).doc;
  const cache = new BodyCache(kernel);
  const build = await rebuildTimeline(turned, cache, kernel);
  const view = await cache.view(build.bodies[a.body].handle);
  const under = view.face_centroids.findIndex((c, i) => view.face_types[i] === "plane" && Math.abs(Math.hypot(...c) - Math.hypot(20, 20)) < 1e-9 && view.face_normals[i]![2] < -0.8);
  const s = addFaceSketch(turned, { plane: `face:${a.item}/bottom`, feature: a.item }, drawnOnFace(view, under)!);
  await cache.close();
  // A sketch on a bottom face looks out of it, so into the plate is the other way.
  const e = extrudeSketch(drawRectangle(s.doc, s.id, [2, 2], [6, 6]).doc, s.id, 1, true, undefined, { operation: "cut", bodies: [a.body, b.body] });
  const into = setExtrudeEnd(e.doc, "wall", e.id);
  await rebuilt(into, e.id, async (r) => {
    assert.equal(r.status, "built", r.message);
    near(await r.volume(a.body), 3168, "the first plate");
    near(await r.volume(b.body), 3200, "the second");
  });
});

// The rules alone: an extrude going up from z = 0 on XY.
const UP: BodySpec = { extrude: { profile: { outer: [] } as never, distance: 1 } };
const at = (z: number, normal: number[] = [0, 0, 1]) => ({ normal, point: [3, 4, z] });

test("boundaries: the smallest and largest distance, and how parallel a face must be, at 0.9× and 1.1×", () => {
  assert.equal(distanceTo(UP, at(7)), 7);
  assert.equal(distanceTo(UP, at(7, [0, 0, -1])), 7, "whichever way the face looks");
  assert.equal(distanceTo(UP, at(-7)), "behind");
  assert.equal(distanceTo({ extrude: { ...(UP as { extrude: object }).extrude, flip: true } } as BodySpec, at(-7)), 7);
  for (const s of [1, -1]) assert.equal(distanceTo(UP, at(0.9 * MIN_TYPED * s)), "level");
  assert.equal(distanceTo(UP, at(1.1 * MIN_TYPED)), 1.1 * MIN_TYPED);
  assert.equal(distanceTo(UP, at(-1.1 * MIN_TYPED)), "behind");
  assert.equal(distanceTo(UP, at(0.9 * MAX_TYPED)), 0.9 * MAX_TYPED);
  assert.equal(distanceTo(UP, at(1.1 * MAX_TYPED)), "too-far");
  const tilt = (s: number) => [s, 0, Math.sqrt(1 - s * s)];
  assert.equal(distanceTo({ extrude: { ...(UP as { extrude: object }).extrude, frame: { origin: [3, 4, 0], x: [1, 0, 0], normal: [0, 0, 1] } } } as BodySpec, at(7, tilt(0.9 * END_PARALLEL))), 7);
  assert.equal(distanceTo(UP, at(7, tilt(1.1 * END_PARALLEL))), "slanted");
});

test("hand-worked: the first wall ends at the first gap, a gap under 0.001 mm is none, and the cut stops short of the next wall", () => {
  assert.equal(throughWall([[2, 5], [20, 23]]), 6, "1 mm past it");
  assert.equal(throughWall([[20, 23], [2, 5]]), 6, "in any order");
  assert.equal(throughWall([[2, 5], [5.5, 8]]), 5.25, "halfway to a wall nearer than that");
  assert.equal(throughWall([[2, 5], [4, 9], [6, 7], [30, 31]]), 10, "overlapping pieces are one wall");
  assert.equal(throughWall([[2, 5], [5 + 0.9 * MIN_TYPED, 8]]), 9);
  near(throughWall([[2, 5], [5 + 1.1 * MIN_TYPED, 8]]) as number, 5 + 0.55 * MIN_TYPED, "a gap just wide enough");
  assert.equal(throughWall([]), "no-wall");
  assert.equal(throughWall([[-5, 0]]), "no-wall", "behind it");
  assert.equal(throughWall([[-5, 3]]), 4, "starting inside it");
  assert.equal(throughWall([[2, 1.1 * MAX_TYPED]]), "too-far");
});

test("a face in parts: level parts are one face; at different heights the one it was picked by; else ambiguous", () => {
  const body = (zs: (number | null)[]) => ({ view: { face_normals: zs.map((z) => (z === null ? null : [0, 0, 1])), face_centroids: zs.map((z) => [0, 0, z ?? 0]) } as never, faces: zs.map(() => ({ names: ["face:a/top"] })) });
  const none = () => [];
  const tag = (_: number, face: number) => [["p", "q"], ["r"]][face];
  assert.deepEqual(levelPlane([body([4, 4])], none, "face:a/top"), { normal: [0, 0, 1], point: [0, 0, 4] });
  assert.deepEqual(levelPlane([body([4]), body([4])], none, "face:a/top"), { normal: [0, 0, 1], point: [0, 0, 4] });
  assert.equal(levelPlane([body([4, 9])], tag, "face:a/top"), "ambiguous");
  assert.deepEqual(levelPlane([body([4, 9])], tag, "face:a/top#q,p"), { normal: [0, 0, 1], point: [0, 0, 4] });
  assert.deepEqual(levelPlane([body([4, 9])], tag, "face:a/top#r"), { normal: [0, 0, 1], point: [0, 0, 9] });
  assert.equal(levelPlane([body([4, 9])], tag, "face:a/top#z"), "ambiguous");
  assert.equal(levelPlane([body([null])], none, "face:a/top"), "curved");
  assert.equal(levelPlane([body([4])], none, "face:b/top"), "lost");
});

test("the data: it reads back the same, older data can't hold an end, and each wrong one is refused", () => {
  const shelf = box(null, [20, 20, 4], [0, 0, 30]);
  const face = `face:${shelf.item}/bottom`;
  const up = extruded(shelf.doc, [2, 2], [6, 6], 5, { to: face });
  const wall = extruded(shelf.doc, [2, 2], [6, 6], 5, "wall", { operation: "cut", bodies: [shelf.body] });
  assert.equal(DESIGN_VERSION, 37);
  for (const d of [up.doc, wall.doc]) assert.deepEqual(readDesignDocument(JSON.parse(JSON.stringify(d))), d);
  for (const d of [up.doc, wall.doc]) assert.throws(() => readDesignDocument({ ...JSON.parse(JSON.stringify(d)), version: 36 }), /says version 36 but has an extrude going up to a face or through one wall only/);
  const plain = setExtrudeEnd(up.doc, "distance", up.id);
  assert.deepEqual(readDesignDocument({ ...JSON.parse(JSON.stringify(plain)), version: 36 }), plain, "version 36 data is read as it is");
  const wrong = (doc: DesignDocument, change: (p: Record<string, unknown>, f: { dependsOn: string[] }) => void) => {
    const d = JSON.parse(JSON.stringify(doc));
    const f = d.timeline.features.at(-1);
    change(f.intent.parameters, f);
    return () => readDesignDocument(d);
  };
  assert.throws(wrong(wall.doc, (p) => (p.wall = false)), /wall must be true or left out/);
  assert.throws(wrong(wall.doc, (p) => (p.operation = "intersect")), /goes through one wall but is not a Cut/);
  assert.throws(wrong(wall.doc, (p) => (p.through = true)), /ends in more than one way \(through and wall\)/);
  assert.throws(wrong(wall.doc, (p) => (p.symmetric = true)), /is symmetric but ends past a wall/);
  assert.throws(wrong(up.doc, (p) => (p.symmetric = true)), /is symmetric but ends on a face/);
  assert.throws(wrong(up.doc, (p, f) => ((p.to = 7), f.dependsOn.pop())), /not a face's name/);
  assert.throws(wrong(up.doc, (p, f) => ((p.to = "XY"), f.dependsOn.pop())), /not a face's name/);
  assert.throws(wrong(up.doc, (p, f) => ((p.to = `face:${up.id}/top`), (f.dependsOn[1] = up.id))), /not a solid item before it/);
  assert.throws(wrong(up.doc, (_p, f) => f.dependsOn.pop()), /must depend on exactly what it extrudes and the item whose face/);
});

test("the edits: each end takes the last one's place, says itself in the summary, and goes with what can't have it", () => {
  const plate = box(null, [10, 10, 10], [0, 0, -5]);
  const marker = box(plate.doc, [2, 2, 3], [20, 0, 0]);
  const choice: OperationChoice = { operation: "cut", bodies: [plate.body] };
  const to = { to: `face:${marker.item}/top` };
  const cut = extruded(marker.doc, [2, 2], [6, 6], 5, "distance", choice);
  const item = (d: DesignDocument) => d.timeline.features.find((f) => f.id === cut.id)!;
  const ended = (end: ExtrudeEnd) => setExtrudeEnd(cut.doc, end, cut.id);
  assert.match(item(ended("wall")).intent.summary, /through one wall/);
  assert.match(item(ended(to)).intent.summary, /up to a face of Box 2/);
  for (const a of ["distance", "through", "wall", to] as const)
    for (const b of ["distance", "through", "wall", to] as const) {
      const then = setExtrudeEnd(ended(a), b, cut.id);
      assert.deepEqual(extrudeEnd(item(then)), b);
      assert.deepEqual(then.timeline, ended(b).timeline, "nothing of the last one stays");
    }
  assert.equal(item(ended("wall")).intent.parameters.distance, 5, "the distance typed is kept");
  // A new body or a Join keeps the face and lets the wall go; an Intersect lets the wall go.
  for (const other of [null, { operation: "join", bodies: [plate.body] }, { operation: "intersect", bodies: [plate.body] }] as const) {
    assert.deepEqual(extrudeEnd(item(setExtrudeOperation(ended(to), cut.id, other as never))), to);
    assert.equal(extrudeEnd(item(setExtrudeOperation(ended("wall"), cut.id, other as never))), "distance");
    assert.ok(readDesignDocument(JSON.parse(JSON.stringify(setExtrudeOperation(ended(to), cut.id, other as never)))));
  }
  assert.throws(() => setExtrudeSymmetric(ended(to), true, cut.id), { message: TO_NO_SYMMETRIC });
  assert.throws(() => setExtrudeSymmetric(ended("wall"), true, cut.id), { message: WALL_NO_SYMMETRIC });
  const both = setExtrudeSymmetric(cut.doc, true, cut.id);
  assert.throws(() => setExtrudeEnd(both, to, cut.id), { message: TO_NO_SYMMETRIC });
  assert.throws(() => setExtrudeEnd(both, "wall", cut.id), { message: WALL_NO_SYMMETRIC });
  assert.throws(() => setExtrudeEnd(setExtrudeOperation(cut.doc, cut.id, null), "wall", cut.id), { message: WALL_ONLY_CUT });
  assert.throws(() => setExtrudeEnd(cut.doc, { to: `face:${cut.id}/end` }, cut.id), /comes after/);
  assert.throws(() => setExtrudeEnd(cut.doc, { to: "face:nobody/top" }, cut.id), /is not a face of the design/);
  assert.equal(extrudeEnd(item(setExtrudeThrough(ended("wall"), true, cut.id))), "through");
  // The body whose face it is is held by it, so it can't be moved past what makes that face.
  const holds = sketchHolds(ended(to), item(ended(to)))!;
  assert.deepEqual([marker.body, plate.body].map(holds), ["going up to a face of", null]);
});

test("the STL of an extrude up to a face is as long as the rebuild makes it, not the distance typed last; a refused one says why", async () => {
  // A 10 × 10 post from z = 0 up to a shelf's underside at z 25, typed as 4: the STL reaches 25 (the browser check found it 4 long).
  const shelf = box(null, [40, 40, 5], [0, 0, 25]);
  const post = extruded(shelf.doc, [10, 10], [20, 20], 4, { to: `face:${shelf.item}/bottom` });
  const feature = post.doc.timeline.features.find((f) => f.id === post.id)!;
  const [stl] = await endStls(kernel, post.doc, [{ body: `body:${post.id}`, feature, name: "Post" }]);
  const b = new DataView(stl.bytes.buffer, stl.bytes.byteOffset, stl.bytes.byteLength);
  const heights = Array.from({ length: b.getUint32(80, true) * 3 }, (_, k) => b.getFloat32(84 + 50 * Math.floor(k / 3) + 12 + 12 * (k % 3) + 8, true));
  assert.deepEqual([Math.min(...heights), Math.max(...heights)], [0, 25]);
  // The shelf moved to z −5: its underside is behind.
  const behind = extruded(box(null, [40, 40, 5], [0, 0, -9]).doc, [10, 10], [20, 20], 4, { to: `face:${shelf.item}/bottom` });
  await assert.rejects(endSpec(kernel, behind.doc, behind.doc.timeline.features.find((f) => f.id === behind.id)!), /behind/);
});

test("what the wall was found from is kept with the build, so a rebuild of an unchanged design asks the kernel for no body again", async () => {
  const p = pipe(3);
  const one = extruded(insertMove(p.doc, [p.body], { ...NO_MOVE, z: 15 }).doc, [10, -2], [14, 2], 1, "wall", { operation: "cut", bodies: [p.body] });
  let made = 0;
  const counted: KernelCalls = { ...kernel, call: ((op: string, ...args: never[]) => {
    if (/^body_(build|boolean|move)$/.test(op)) made++;
    return (kernel.call as (op: string, ...args: never[]) => Promise<unknown>)(op, ...args);
  }) as KernelCalls["call"] };
  const cache = new BodyCache(counted);
  try {
    await rebuildTimeline(one.doc, cache, counted);
    assert.ok(made > 0);
    made = 0;
    await rebuildTimeline(one.doc, cache, counted);
    assert.equal(made, 0);
  } finally {
    await cache.close();
  }
});

test("an Intersect the kernel refuses while looking for the wall is that refusal, never read as no wall there", async () => {
  const p = pipe(3);
  const one = extruded(insertMove(p.doc, [p.body], { ...NO_MOVE, z: 15 }).doc, [10, -2], [14, 2], 1, "wall", { operation: "cut", bodies: [p.body] });
  const refusing: KernelCalls = { ...kernel, call: ((op: string, ...args: unknown[]) =>
    op === "body_boolean" && args[2] === "intersect" ? Promise.reject(new KernelError({ kind: "invalid-result", message: "planted refusal", inputs: [] } as never)) : (kernel.call as (op: string, ...args: unknown[]) => Promise<unknown>)(op, ...args)) as KernelCalls["call"] };
  const cache = new BodyCache(refusing);
  try {
    const r = (await rebuildTimeline(one.doc, cache, refusing)).results[one.id];
    assert.equal(r.status, "failed");
    assert.match((r as { message: string }).message, /planted refusal/);
  } finally {
    await cache.close();
  }
});

test("a face is refused as an end in words: curved, the extrude's own, a later item's; a flat one of an earlier item is taken", async () => {
  // Box 1, a square post 5 up from it, then a cylinder made after the post.
  const one = box(null, [40, 40, 10]);
  const post = extruded(one.doc, [10, 10], [20, 20], 5, "distance");
  const doc = insertPreset(post.doc, "cylinder", 10, 10, 8).doc;
  const cache = new BodyCache(kernel);
  try {
    const build = await rebuildTimeline(doc, cache, kernel);
    const scene = joinBodies(await shownBodies(doc, build, cache), build);
    const said = (id: string | null) => {
      const out = new Set<string>();
      for (let f = 0; f < scene.bodies.reduce((n, b) => n + b.view.faces, 0); f++) {
        const got = endFaceAt(doc, scene, f, id);
        assert.ok(got !== null, `face ${f}`);
        out.add("refused" in got ? got.refused : got.to.split("/")[0]);
      }
      return [...out].sort();
    };
    assert.deepEqual(said(post.id), [CURVED_END, `face:${one.item}`, laterEnd("the extrude itself"), laterEnd("Cylinder 1")].sort());
    // For a new extrude, at the end of the timeline, every flat face will do.
    assert.deepEqual(said(null), [CURVED_END, `face:${one.item}`, `face:${post.id}`, `face:${doc.timeline.features.at(-1)!.id}`].sort());
  } finally {
    await cache.close();
  }
});
