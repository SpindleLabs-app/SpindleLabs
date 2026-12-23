// Bug-reports #75 M2-7: a sketch on a construction plane made from a body
// goes with that body (construct-lay.ts `laidOnPlane`), as one on the body's
// own face does: a Move turning the body past 90° put it on the plane's other
// side, and any turn or slide left it behind along the plane. Real rebuild,
// real kernel; places by hand, and against the body's own corners for random
// Moves.

import { test } from "node:test";
import assert from "node:assert/strict";
import { nodeKernel } from "../../../packages/testing/src/node-kernel.ts";
import { seeded } from "../../../packages/testing/src/index.ts";
import { insertConstruct } from "../src/construct.ts";
import type { ConstructAnswer, ConstructKind } from "../src/construct-data.ts";
import { bodyIdOf, partDocument, readDesignDocument, type DesignDocument } from "../src/document.ts";
import { extrudeSketch, setExtrudeFlip } from "../src/extrude.ts";
import { changedMove, insertMove, NO_MOVE, type MoveValues } from "../src/move.ts";
import { addConstructSketch, addSketch, drawRectangle } from "../src/sketch.ts";
import { deleteItem } from "../src/timeline-edits.ts";
import { BodyCache, followedDoc, rebuildTimeline, type TimelineBuild } from "../src/rebuild.ts";

const kernel = nodeKernel();
const PLANE: ConstructAnswer = { kind: "plane", point: [0, 0, 0], normal: [0, 0, 1], near: [0, 0, 0] };
const FACE = (part: string) => `face:feature-1/${part}`;
const EDGE = (a: string, b: string) => `design:${encodeURIComponent([FACE(a), FACE(b)].sort().join("+"))}`;

interface Built {
  doc: DesignDocument;
  build: TimelineBuild;
  points: Record<string, [number, number, number][]>;
}

/** The design rebuilt and settled, as the app does after every edit, with each body's corners. */
async function settled(doc: DesignDocument): Promise<Built> {
  const cache = new BodyCache(kernel);
  try {
    const build = await rebuildTimeline(doc, cache, kernel);
    const points: Built["points"] = {};
    for (const [id, b] of Object.entries(build.bodies)) points[id] = (await cache.view(b.handle)).vertex_points;
    return { doc: followedDoc(doc, build), build, points };
  } finally {
    await cache.close();
  }
}

/** The box round `ps`: min x, y, z, then max. */
const box = (ps: readonly (readonly number[])[]) => [0, 1, 2].map((k) => Math.min(...ps.map((p) => p[k]))).concat([0, 1, 2].map((k) => Math.max(...ps.map((p) => p[k]))));
const near = (got: readonly number[], want: readonly number[], what: string, slack = 1e-9) =>
  assert.ok(got.length === want.length && got.every((x, i) => Math.abs(x - want[i]) <= slack), `${what}: ${JSON.stringify(got)}, expected ${JSON.stringify(want)}`);

/** A 40 × 30 × 20 box with a Move after it (`move`). */
function moved(values: Partial<MoveValues> = {}): { doc: DesignDocument; move: string } {
  const m = insertMove(partDocument("box", 40, 30, 20), ["body:feature-1"], { ...NO_MOVE, ...values });
  return { doc: m.doc, move: m.id };
}

/** `doc` with a construction plane and a square peg, (10, 5) to (14, 9) in its sketch, 4 mm out from it. */
async function pegged(doc: DesignDocument, make: ConstructKind, inputs: Record<string, string>, number?: number): Promise<{ s: Built; plane: string; sketch: string; peg: string; body: string }> {
  const p = insertConstruct(doc, make, inputs, number, PLANE);
  const k = addConstructSketch((await settled(p.doc)).doc, p.id);
  const x = extrudeSketch(drawRectangle(k.doc, k.id, [10, 5], [14, 9]).doc, k.id, 4);
  return { s: await settled(x.doc), plane: p.id, sketch: k.id, peg: x.id, body: bodyIdOf(x.id) };
}

test("hand-worked: a peg on a plane 5 mm out from the box's right face stays on it as a Move turns the box, past 90° and all the way", async () => {
  const { doc, move } = moved({ x: 10 });
  const { s, body } = await pegged(doc, "offset_plane", { plane: FACE("right") }, 5);
  // The box is at x 10..50, the plane x = 55 facing +x; its sketch's x is the world's Y, its y the world's Z.
  near(box(s.points[body]), [55, 10, 5, 59, 14, 9], "as made");
  for (const turn of [30, 80, 90, 100, 170, 180, 270, 350]) {
    const q = await settled(changedMove(s.doc, move, { ...NO_MOVE, x: 10, turnZ: turn }));
    // Turned about the world's origin, then 10 along x: a corner (45, 10, z) of the peg before the Move goes to (45 cos t − 10 sin t + 10, 45 sin t + 10 cos t, z).
    const [c, n] = [Math.cos((turn * Math.PI) / 180), Math.sin((turn * Math.PI) / 180)];
    const want = box([45, 49].flatMap((x) => [10, 14].flatMap((y) => [5, 9].map((z) => [x * c - y * n + 10, x * n + y * c, z]))));
    near(box(q.points[body]), want, `turned ${turn}°`);
  }
  // Slid along the plane, it goes too.
  near(box((await settled(changedMove(s.doc, move, { ...NO_MOVE, x: 10, y: 7 }))).points[body]), [55, 17, 5, 59, 21, 9], "moved 7 along y");
});

test("seeded: under random Moves the peg on every kind of plane made from the box moves exactly as the box's own corners do", async () => {
  const r = seeded(75n);
  const R = () => r.next();
  const kinds: [ConstructKind, Record<string, string>, number?][] = [
    ["offset_plane", { plane: FACE("top") }, 6],
    ["offset_plane", { plane: FACE("front") }, -3],
    ["angle_plane", { plane: FACE("bottom"), line: EDGE("bottom", "left") }, 30],
    ["angle_plane", { plane: FACE("right"), line: EDGE("right", "top") }, -50],
    ["mid_plane", { first: FACE("left"), second: FACE("right") }],
    ["mid_plane", { first: FACE("top"), second: FACE("right") }],
  ];
  const spun = () => Math.round(R() * 720 - 360);
  for (const [make, inputs, number] of kinds) {
    const { doc, move } = moved({ x: 3 });
    const { s, body } = await pegged(doc, make, inputs, number);
    const own = s.points["body:feature-1"];
    for (let round = 0; round < 6; round++) {
      const values = { ...NO_MOVE, x: R() * 100 - 50, y: R() * 100 - 50, z: R() * 100 - 50, turnX: spun(), turnY: spun(), turnZ: spun() };
      const q = await settled(changedMove(s.doc, move, values));
      const now = q.points["body:feature-1"];
      // The box's motion from its own corners: corner 0 and the three beside it, along x, y and z, as made.
      const beside = [0, 1, 2].map((k) => own.findIndex((p) => p.every((x, i) => (i === k ? Math.abs(x - own[0][i]) > 1 : Math.abs(x - own[0][i]) < 1e-9))));
      const go = (p: readonly number[]) => [0, 1, 2].map((i) => now[0][i] + [0, 1, 2].reduce((sum, k) => sum + ((p[k] - own[0][k]) / (own[beside[k]][k] - own[0][k])) * (now[beside[k]][i] - now[0][i]), 0));
      const want = s.points[body].map(go);
      for (const w of want) assert.ok(q.points[body].some((p) => Math.hypot(...p.map((x, i) => x - w[i])) < 1e-8), `${make} ${JSON.stringify(inputs)}, ${JSON.stringify(values)}: no corner at ${w}, but ${JSON.stringify(q.points[body])}`);
    }
  }
});

test("a plane made partly from the origin goes with the body while it turns with it, and stays as it was drawn when it doesn't turn", async () => {
  const { doc, move } = moved();
  // XY tilted 30° about the box's bottom left edge: the body turned about z turns the plane with it.
  const { s, body, plane } = await pegged(doc, "angle_plane", { plane: "XY", line: EDGE("bottom", "left") }, 30);
  assert.equal((s.doc.timeline.features.find((f) => f.id === plane)!.intent.parameters.base as { loose?: true }).loose, true);
  const q = await settled(changedMove(s.doc, move, { ...NO_MOVE, turnZ: 180 }));
  // Half round about z: (x, y, z) goes to (−x, −y, z).
  const [a, b] = [box(s.points[body]), box(q.points[body])];
  near(b, [-a[3], -a[4], a[2], -a[0], -a[1], a[5]], "turned half round");
  // Tilted about an edge along x instead, and the box rolled over about x: the edge still runs along x, so the plane
  // doesn't turn over and the peg stays on the side of it that it was drawn on.
  const along = await pegged(doc, "angle_plane", { plane: "XY", line: EDGE("bottom", "front") }, 30);
  const rolled = await settled(changedMove(along.s.doc, move, { ...NO_MOVE, turnX: 180 }));
  near(box(rolled.points[along.body]), box(along.s.points[along.body]), "rolled over");
});

test("an extrude flipped leaves the peg on its end's plane facing as it did (left as it was: the owner hasn't decided)", async () => {
  const start = partDocument("box", 1, 1, 1);
  const k = addSketch(start, "XY");
  const x = extrudeSketch(drawRectangle(k.doc, k.id, [0, 0], [40, 30]).doc, k.id, 20);
  const p = await pegged(x.doc, "offset_plane", { plane: `face:${x.id}/end` }, 5);
  // The end is z = 20, the plane 5 out from it, the peg up from there; flipped the end is z = −20 facing down, the plane z = −25, the peg still up.
  near([box(p.s.points[p.body])[2], box(p.s.points[p.body])[5]], [25, 29], "as made");
  const q = await settled(setExtrudeFlip(p.s.doc, true, x.id));
  near([box(q.points[p.body])[2], box(q.points[p.body])[5]], [-25, -21], "flipped");
});

test("a plane on a plane goes with the body under both; a lost face or a deleted plane leaves the sketch where the turn had put it", async () => {
  const { doc, move } = moved({ x: 10 });
  const first = insertConstruct(doc, "offset_plane", { plane: FACE("right") }, 5, PLANE);
  const { s, body, plane } = await pegged(first.doc, "offset_plane", { plane: `construct:${first.id}` }, 2);
  near(box(s.points[body]), [57, 10, 5, 61, 14, 9], "as made");
  const q = await settled(changedMove(s.doc, move, { ...NO_MOVE, x: 10, turnZ: 180 }));
  // (47..51, 10..14) turned half round is (−51..−47, −14..−10), then 10 along x.
  const there = [-41, -14, 5, -37, -10, 9];
  near(box(q.points[body]), there, "turned half round");
  near(box((await settled(deleteItem(q.doc, plane))).points[body]), there, "its plane deleted");
  near(box((await settled(deleteItem(q.doc, first.id))).points[body]), there, "the plane under it deleted");
  // The box itself deleted: the first plane is held where it was, and so is all on it.
  near(box((await settled(deleteItem(q.doc, "feature-1"))).points[body]), there, "the box deleted");
});

test("the data: kept, read back and refused when wrong; a version 34 file opens as it was saved and goes with the body from then on", async () => {
  const { doc, move } = moved({ x: 10 });
  const { s, body, plane, sketch } = await pegged(doc, "offset_plane", { plane: FACE("right") }, 5);
  assert.deepEqual(readDesignDocument(JSON.parse(JSON.stringify(s.doc))), s.doc);
  const change = (f: (sk: Record<string, unknown>, p: Record<string, unknown>, d: Record<string, unknown>) => void, from = s.doc) => {
    const d = JSON.parse(JSON.stringify(from));
    f(d.sketches.find((x: { id: string }) => x.id === sketch), d.timeline.features.find((x: { id: string }) => x.id === plane).intent.parameters, d);
    return () => readDesignDocument(d);
  };
  assert.throws(change((k) => (k.drawnOn = 3)), { message: `Design sketch ${sketch}'s drawnOn is not the body its plane goes with` });
  assert.throws(change((k) => ((k.drawnOn as { body: { size: number } }).body.size = 0)), { message: `Design sketch ${sketch}'s plane's body frame's size must be a number above 0, not 0` });
  assert.throws(change((_, p) => (p.base = { body: 1 })), { message: `Design construction ${plane}'s base needs an origin, an xAxis and a normal, each three numbers` });
  assert.throws(change((_, p) => (p.base = { ...(p.base as object), loose: false })), { message: `Design construction ${plane}'s base is not a body's frame` });
  // As version 34 saved it with the box turned half round: the sketch on the plane's other side, where that version put it.
  const turned = changedMove(s.doc, move, { ...NO_MOVE, x: 10, turnZ: 180 });
  const old = change((k, p, d) => {
    d.version = 34;
    delete k.drawnOn;
    delete p.base;
  }, turned)();
  const opened = await settled(old);
  // The box is at x −30..10, the plane x = −35 facing −x; the sketch drawn facing +x with y along Y lies at y 10..14, out to x −31.
  near(box(opened.points[body]), [-35, 10, 5, -31, 14, 9], "opened as saved");
  assert.deepEqual((await settled(opened.doc)).points, opened.points, "and again");
  // The box turned a quarter back: about (10, 0), a point (x, y) goes to (10 + y, 10 − x).
  const back = await settled(changedMove(opened.doc, move, { ...NO_MOVE, x: 10, turnZ: 90 }));
  near(box(back.points[body]), [20, 41, 5, 24, 45, 9], "goes with the box");
});

test("a Scale of the box takes the sketch's middle with it and keeps its sizes, as one on a face", async () => {
  const m = insertMove(partDocument("box", 40, 30, 20), ["body:feature-1"], { ...NO_MOVE, scale: 1 });
  const { s, body } = await pegged(m.doc, "offset_plane", { plane: FACE("top") }, 5);
  near(box(s.points[body]), [10, 5, 25, 14, 9, 29], "as made");
  const q = await settled(changedMove(s.doc, m.id, { ...NO_MOVE, scale: 2 }));
  // Twice the size about the pivot, the origin: the middle (12, 7) goes to (24, 14), the square still 4 × 4; the top is z = 40, the plane 45.
  near(box(q.points[body]), [22, 12, 45, 26, 16, 49], "scaled");
});
