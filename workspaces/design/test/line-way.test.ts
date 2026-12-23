// Bug-reports #75 M2-3: a construction whose line is a body's edge keeps the
// way that line runs. The kernel runs an edge the way its face's loop goes,
// which a cut reaching the edge's corner can turn over, so an axis pointed
// the other way (a circular Pattern round it went round the other way) and a
// plane at 30° about it stood at −30°, with no word said. Built by the real
// rebuild on the real kernel; places by hand from the box's corners.

import { test } from "node:test";
import assert from "node:assert/strict";
import { nodeKernel } from "../../../packages/testing/src/node-kernel.ts";
import { insertCombine } from "../src/combine.ts";
import { insertConstruct } from "../src/construct.ts";
import { cornerRef, type ConstructAnswer, type LineWay } from "../src/construct-data.ts";
import { insertPreset, partDocument, readDesignDocument, type DesignDocument } from "../src/document.ts";
import { changedMove, insertMove, NO_MOVE } from "../src/move.ts";
import { insertPattern } from "../src/pattern.ts";
import { BodyCache, followedDoc, rebuildTimeline, type TimelineBuild } from "../src/rebuild.ts";

const kernel = nodeKernel();

/** The bottom left edge of a 40 × 30 × 20 box: x = 0, z = 0, y 0..30. */
const EDGE = "design:" + encodeURIComponent("face:feature-1/bottom+face:feature-1/left");

type Built = { doc: DesignDocument; build: TimelineBuild; box: Record<string, number[]> };

/** The design rebuilt and settled, as the app does after every edit, with the box round each body (min x, y, z, max x, y, z). */
async function settled(doc: DesignDocument): Promise<Built> {
  const cache = new BodyCache(kernel);
  try {
    const build = await rebuildTimeline(doc, cache, kernel);
    const box: Record<string, number[]> = {};
    for (const [id, b] of Object.entries(build.bodies)) {
      const ps = (await cache.view(b.handle)).vertex_points;
      box[id] = [0, 1, 2].map((k) => Math.min(...ps.map((p) => p[k]))).concat([0, 1, 2].map((k) => Math.max(...ps.map((p) => p[k]))));
    }
    return { doc: followedDoc(doc, build), build, box };
  } finally {
    await cache.close();
  }
}

/** The box with a 10 × 10 notch cut through it at (35, 20), clear of the edge; `notch` is the Move that places it. */
function notched(): { doc: DesignDocument; notch: string } {
  const t = insertPreset(partDocument("box", 40, 30, 20), "box", 10, 10, 30);
  const m = insertMove(t.doc, [`body:${t.id}`], { ...NO_MOVE, x: 35, y: 20, z: -5 });
  return { doc: insertCombine(m.doc, "body:feature-1", [`body:${t.id}`], "cut").doc, notch: m.id };
}

const AXIS: ConstructAnswer = { kind: "axis", point: [0, 0, 0], direction: [0, 1, 0], near: [0, 0, 0] };
const PLANE: ConstructAnswer = { kind: "plane", point: [0, 0, 0], normal: [-0.5, 0, -Math.sqrt(0.75)], near: [0, 0, 0] };

/** Which way a construction faces in `s`: an axis's direction or a plane's normal. */
function way(s: Built, id: string): number[] {
  const r = s.build.results[id];
  assert.ok(r.status === "built" && r.construct !== undefined && r.construct.kind !== "point" && r.held === undefined, JSON.stringify(r));
  return r.construct.kind === "plane" ? r.construct.normal : r.construct.direction;
}

const near = (got: readonly number[], want: readonly number[], what: string) =>
  assert.ok(got.length === want.length && got.every((x, i) => Math.abs(x - want[i]) <= 1e-9), `${what}: ${JSON.stringify(got)}, expected ${JSON.stringify(want)}`);

/** Places for the notch: in the back side (clear of the edge), over its near corner (0, 0), over its far corner (0, 30), and back. */
const PLACES = [{ x: 15, y: 25 }, { x: -5, y: -5 }, { x: -5, y: 25 }, { x: 35, y: 20 }];

test("hand-worked: 3 blocks patterned over 90° round an axis on the box's edge stay above it when a notch reaches the edge's corner", async () => {
  const { doc, notch } = notched();
  const ax = insertConstruct(doc, "axis_along", { line: EDGE }, undefined, AXIS);
  // A 5 mm block at x −30..−25, y 5..10, z 0..5, turned 0°, 45° and 90° about the y axis.
  const r = insertPreset(ax.doc, "box", 5, 5, 5);
  const rm = insertMove(r.doc, [`body:${r.id}`], { ...NO_MOVE, x: -30, y: 5 });
  const s = await settled(insertPattern(rm.doc, [`body:${r.id}`], { kind: "circular", axis: `construct:${ax.id}`, count: 3, angle: 90, join: false }).doc);
  const copies = (b: Built) => Object.entries(b.box).filter(([id]) => id !== "body:feature-1" && id !== `body:${r.id}`).map(([, x]) => [x[2], x[5]]).sort((p, q) => p[0] - q[0]);
  // About +y, x goes to −z: (x, z) at angle t is z cos t − x sin t. At 45°: from (25 + 0)/√2 to (30 + 5)/√2; at 90°: 25..30.
  const want = [[25 / Math.SQRT2, 35 / Math.SQRT2], [25, 30]];
  const start = copies(s);
  start.forEach((z, k) => near(z, want[k], `copy ${k + 1} as made`));
  for (const at of PLACES) {
    const q = await settled(changedMove(s.doc, notch, { ...NO_MOVE, z: -5, ...at }));
    near(way(q, ax.id), way(s, ax.id), `axis, notch at ${JSON.stringify(at)}`);
    copies(q).forEach((z, k) => near(z, want[k], `copy ${k + 1}, notch at ${JSON.stringify(at)}`));
  }
});

test("hand-worked: a plane at 30° about the edge, and one through the edge and a corner, keep their tilt and side as the notch goes corner to corner", async () => {
  const { doc, notch } = notched();
  const tilt = insertConstruct(doc, "angle_plane", { plane: "face:feature-1/bottom", line: EDGE }, 30, PLANE);
  // And one through the edge and the box's corner (40, 0, 20), which no notch below touches.
  const corner = cornerRef(["front+face:feature-1/right", "front+face:feature-1/top", "right+face:feature-1/top"].map((e) => "design:" + encodeURIComponent(`face:feature-1/${e}`)));
  const through = insertConstruct(tilt.doc, "plane_through_line_and_point", { line: EDGE, point: corner }, undefined, { ...PLANE, normal: [20 / Math.sqrt(2000), 0, -40 / Math.sqrt(2000)] });
  let s = await settled(through.doc);
  const was = way(s, tilt.id);
  // 30° from the bottom's normal (0, 0, −1), about y: (±sin 30°, 0, −cos 30°); the side the design was made with.
  near(was, PLANE.normal, "as made");
  // Square to the edge and to (40, 0, 20): (0, 1, 0) × (40, 0, 20) = (20, 0, −40).
  near(way(s, through.id), [20 / Math.sqrt(2000), 0, -40 / Math.sqrt(2000)], "through the corner, as made");
  // One edit after another, so what each writes back is what the next reads.
  for (const at of PLACES) {
    s = await settled(changedMove(s.doc, notch, { ...NO_MOVE, z: -5, ...at }));
    near(way(s, tilt.id), was, `plane, notch at ${JSON.stringify(at)}`);
    near(way(s, through.id), [20 / Math.sqrt(2000), 0, -40 / Math.sqrt(2000)], `plane through the corner, notch at ${JSON.stringify(at)}`);
  }
});

test("the corners are kept in the file: it opens again the same way round, and a file without them opens as it was saved", async () => {
  const { doc, notch } = notched();
  const ax = insertConstruct(doc, "axis_along", { line: EDGE }, undefined, AXIS);
  const s = await settled(ax.doc);
  const item = s.doc.timeline.features.find((f) => f.id === ax.id)!;
  const kept = item.intent.parameters.way as unknown as LineWay;
  // Along +y (as AXIS says): from the front corner to the back one; and left's normal (−1, 0, 0) × bottom's (0, 0, −1) is
  // (0·−1 − 0·0, 0·0 − (−1)·(−1), 0) = (0, −1, 0), so it is bottom first.
  assert.ok(kept.ends![0].includes("front") && kept.ends![1].includes("back"), JSON.stringify(kept.ends));
  assert.deepEqual(kept.faces, ["face:feature-1/bottom", "face:feature-1/left"]);
  const again = readDesignDocument(JSON.parse(JSON.stringify(s.doc)));
  assert.deepEqual(again, s.doc);
  // A version 34 file, its notch over the corner already, whose axis was saved pointing either way: it opens that way.
  for (const y of [1, -1]) {
    const old = JSON.parse(JSON.stringify(changedMove(s.doc, notch, { ...NO_MOVE, x: -5, y: -5, z: -5 })));
    const p = old.timeline.features.find((f: { id: string }) => f.id === ax.id).intent.parameters;
    delete p.way;
    delete p.base;
    p.answer.direction = [0, y, 0];
    old.version = 34;
    const opened = await settled(readDesignDocument(old));
    near(way(opened, ax.id), [0, y, 0], `saved along ${y}`);
    // And from then on it keeps to it, the notch slid to the other corner.
    near(way(await settled(changedMove(opened.doc, notch, { ...NO_MOVE, x: -5, y: 25, z: -5 })), ax.id), [0, y, 0], `then the notch at the other corner, ${y}`);
  }
});

test("a Move turning the box half round turns its axis with it", async () => {
  const m = insertMove(partDocument("box", 40, 30, 20), ["body:feature-1"], { ...NO_MOVE, x: 5 });
  const ax = insertConstruct(m.doc, "axis_along", { line: EDGE }, undefined, AXIS);
  const s = await settled(ax.doc);
  for (const turn of [90, 135, 180, 270]) {
    const t = (turn * Math.PI) / 180;
    // (0, 1, 0) turned about z: (−sin t, cos t, 0).
    near(way(await settled(changedMove(s.doc, m.id, { ...NO_MOVE, x: 5, turnZ: turn })), ax.id), [-Math.sin(t), Math.cos(t), 0], `turned ${turn}°`);
  }
});
