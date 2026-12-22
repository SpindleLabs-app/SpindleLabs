// Pick a new face (bug-reports #44 item 2, src/sketch-replane.ts): a sketch put on another face or plane, on the real
// rebuild and kernel. Every place is worked out by hand from the boxes' sizes; the seeded run puts a boss from any face
// of a box on any other, against a model that knows only the box's sizes.

import { test } from "node:test";
import assert from "node:assert/strict";
import { XY_PLANE, type ViewportPick } from "@fission/core";
import { seeded } from "../../../packages/testing/src/index.ts";
import { nodeKernel } from "../../../packages/testing/src/node-kernel.ts";
import { insertCombine } from "../src/combine.ts";
import { changePreset, insertPreset, partDocument, readDesignDocument, type DesignDocument } from "../src/document.ts";
import { insertConstruct } from "../src/construct.ts";
import { extrudeSketch } from "../src/extrude.ts";
import { sketchEdgeTargets } from "../src/face-edges.ts";
import { sketchSpot } from "../src/face-pick.ts";
import { insertMove, NO_MOVE } from "../src/move.ts";
import { projectPick } from "../src/projection.ts";
import { BodyCache, rebuildTimeline, settleKept } from "../src/rebuild.ts";
import { joinBodies, shownBodies, type Scene } from "../src/scene.ts";
import { addFaceSketch, addSketch, drawCircle, pinNewPoints, projectEdges, sketchPlane } from "../src/sketch.ts";
import { beforeSketch, madeLater, placesFor, placeUnder, replanedSketch, type SketchPlace } from "../src/sketch-replane.ts";
import { deleteItem } from "../src/timeline-edits.ts";

const kernel = nodeKernel();
const reopened = (d: DesignDocument) => readDesignDocument(JSON.parse(JSON.stringify(d)));
const near = (a: readonly number[], b: readonly number[], words = "") => assert.ok(a.length === b.length && a.every((v, k) => Math.abs(v - b[k]) < 1e-9), `${words}: ${a} is not ${b}`);

async function built(doc: DesignDocument) {
  const cache = new BodyCache(kernel);
  try {
    const build = await rebuildTimeline(doc, cache, kernel);
    return { build, scene: joinBodies(await shownBodies(doc, build, cache), build) };
  } finally {
    await cache.close();
  }
}

async function places(doc: DesignDocument, id: string) {
  const cache = new BodyCache(kernel);
  try {
    return await placesFor(doc, id, cache, kernel);
  } finally {
    await cache.close();
  }
}

/** The click on the flat face of body `body` whose outward normal is `n`. */
function clickOn(scene: Scene, body: string, n: readonly number[]): ViewportPick {
  const b = scene.bodies.findIndex((x) => x.body === body);
  const f = scene.bodies[b].view.face_normals.findIndex((m) => m !== null && m.every((v, k) => Math.abs(v - n[k]) < 1e-9));
  assert.ok(f >= 0, `${body} has no face towards ${n}`);
  return { face: scene.faceStart[b] + f, shift: false };
}

/** A sketch on the face of `body` towards `n`, a circle radius `r` at (x, y) of it, extruded `h` away from the body. */
async function boss(doc: DesignDocument, body: string, n: readonly number[], [x, y]: readonly [number, number], r: number, h: number) {
  const scene = (await built(doc)).scene;
  const spot = sketchSpot(clickOn(scene, body, n), scene);
  assert.ok(spot?.kind === "face");
  const s = addFaceSketch(doc, spot.face, spot.drawn);
  const e = extrudeSketch(drawCircle(s.doc, s.id, [x, y], r).doc, s.id, h);
  return { doc: e.doc, sketch: s.id, extrude: e.id };
}

/** Sketch `id` put on the face of `body` towards `n`, picked on the design as it is at its end; settled and reopened as the app does. */
async function put(doc: DesignDocument, id: string, body: string, n: readonly number[]) {
  const scene = (await built(doc)).scene;
  const place = placeUnder(doc, id, await places(doc, id), clickOn(scene, body, n), scene);
  if (place === null || place.kind === "refused") return place?.message ?? "nothing";
  return reopened(await settleKept(kernel, doc, replanedSketch(doc, id, place)));
}

const boundsOf = async (doc: DesignDocument, item: string) => {
  const { build, scene } = await built(doc);
  assert.equal(build.results[item].status, "built");
  return scene.bodies.find((b) => b.body === `body:${item}`)!.view.bounds.flat();
};
const planeWarning = async (doc: DesignDocument, id: string) => ((await built(doc)).build.results[id] as { plane?: { cause: string } }).plane?.cause;
const itemOf = (doc: DesignDocument, id: string) => doc.timeline.features.find((f) => f.id === id)!;

test("hand-worked: a sketch whose box was deleted goes on another box's top, its boss with it, and follows that box from then on", async () => {
  // Box 40 × 30 × 20 and, put on nothing, box 10 × 10 × 50 at the origin; a circle radius 2 at (5, 5) on the tall one's top, 6 high: z 50..56.
  const two = insertPreset(partDocument("box", 40, 30, 20), "box", 10, 10, 50);
  const b = await boss(two.doc, `body:${two.id}`, [0, 0, 1], [5, 5], 2, 6);
  near(await boundsOf(b.doc, b.extrude), [3, 3, 50, 7, 7, 56]);
  const gone = await settleKept(kernel, b.doc, deleteItem(b.doc, two.id));
  assert.equal(await planeWarning(gone, b.sketch), "plane-lost");
  const now = (await put(gone, b.sketch, "body:feature-1", [0, 0, 1])) as DesignDocument;
  // (5, 5) is on the 40 × 30 top, so it stays: only z changes.
  assert.equal(await planeWarning(now, b.sketch), undefined);
  near(await boundsOf(now, b.extrude), [3, 3, 20, 7, 7, 26]);
  const item = itemOf(now, b.sketch);
  assert.deepEqual([item.dependsOn, item.intent.summary, item.provenance.self.label, item.provenance.from.map((f) => f.label)], [["feature-1"], "Sketch 1 on a face of Box 1", "Sketch 1", ["Box 1"]]);
  near(await boundsOf(changePreset(now, "feature-1", "box", 40, 30, 35), b.extrude), [3, 3, 35, 7, 7, 41]);
});

test("hand-worked: a drawing that would lie beside the new face goes to its middle, a boss stays outside and a drawing on both stays put", async () => {
  // Box 40 × 30 × 20, a circle radius 2 at (30, 25) on top. On the left side, x = 0, 30 deep and 20 high, (30, 25) is off it: its middle is y 15, z 10, and 6 out is x −6..0.
  const b = await boss(partDocument("box", 40, 30, 20), "body:feature-1", [0, 0, 1], [30, 25], 2, 6);
  near(await boundsOf((await put(b.doc, b.sketch, "body:feature-1", [-1, 0, 0])) as DesignDocument, b.extrude), [-6, 13, 8, 0, 17, 12], "left");
  // Underneath, a sketch has the same x and y as on top: (30, 25) is on it, and out is down.
  near(await boundsOf((await put(b.doc, b.sketch, "body:feature-1", [0, 0, -1])) as DesignDocument, b.extrude), [28, 23, -6, 32, 27, 0], "underneath");
  // On the right, x = 40, y 0..30, z 0..20: (12, 10) is on it already.
  const c = await boss(partDocument("box", 40, 30, 20), "body:feature-1", [0, 0, 1], [12, 10], 2, 6);
  near(await boundsOf((await put(c.doc, c.sketch, "body:feature-1", [1, 0, 0])) as DesignDocument, c.extrude), [40, 10, 8, 46, 14, 12], "right");
});

test("hand-worked: a pin with no item named was on the old face's box, and names it once the sketch is on another; one on the new box no longer does", async () => {
  const two = insertPreset(partDocument("box", 40, 30, 20), "box", 10, 10, 50);
  const scene = (await built(two.doc)).scene;
  const spot = sketchSpot(clickOn(scene, "body:feature-1", [0, 0, 1]), scene);
  assert.ok(spot?.kind === "face");
  const s = addFaceSketch(two.doc, spot.face, spot.drawn);
  const targets = sketchEdgeTargets(s.doc, s.id, scene, sketchPlane(s.doc, s.id));
  const own = targets.find((t) => t.kind === "endpoint" && t.feature === "feature-1" && t.at[0] === 40 && t.at[1] === 30)!;
  const other = targets.find((t) => t.kind === "endpoint" && t.feature === two.id && t.at[0] === 10 && t.at[1] === 10)!;
  const pinned = pinNewPoints(s.doc, drawCircle(drawCircle(s.doc, s.id, own.at, 2).doc, s.id, other.at, 1).doc, s.id, [own, other]);
  const pins = (d: DesignDocument) => d.sketches[0].pins!.map((p) => p.feature);
  assert.deepEqual(pins(pinned), [undefined, two.id]);
  const now = (await put(pinned, s.id, `body:${two.id}`, [0, 0, 1])) as DesignDocument;
  assert.deepEqual(pins(now), ["feature-1", undefined]);
  assert.deepEqual([...itemOf(now, s.id).dependsOn].sort(), ["feature-1", two.id].sort());
  // Pinned, so not moved to the small top's middle: both points still at the corners they follow.
  assert.deepEqual(now.sketches[0].points.map((p) => [p.x, p.y]), [[40, 30], [10, 10]]);
  assert.equal(((await built(now)).build.results[s.id] as { points?: unknown }).points, undefined);
  // And back: as it was.
  assert.deepEqual(pins((await put(now, s.id, "body:feature-1", [0, 0, 1])) as DesignDocument), [undefined, two.id]);
  // On a plane there is no face's item: both named.
  assert.deepEqual(pins(reopened(replanedSketch(pinned, s.id, { kind: "plane", plane: "XZ" }))), ["feature-1", two.id]);
});

test("hand-worked: a pocket cut into the old face is cut into the new one", async () => {
  const top = await boss(partDocument("box", 40, 30, 20), "body:feature-1", [0, 0, 1], [12, 10], 2, 6);
  const s = { ...top.doc, timeline: { ...top.doc.timeline, features: top.doc.timeline.features.slice(0, 2) } };
  const cut = extrudeSketch(s, top.sketch, 6, true, undefined, { operation: "cut", bodies: ["body:feature-1"] });
  const volume = async (d: DesignDocument) => (await built(d)).scene.bodies.map((b) => b.view.volume);
  // 40 · 30 · 20 less a pocket π · 2² · 6, wherever it is cut; out of the box it would take nothing.
  const want = 24_000 - 24 * Math.PI;
  for (const n of [[1, 0, 0], [0, 0, -1], [0, 1, 0]]) near(await volume((await put(cut.doc, top.sketch, "body:feature-1", n)) as DesignDocument), [want], `towards ${n}`);
});

test("only faces there before the sketch: its own boss and a later box are refused by name, a face cut since is the whole one", async () => {
  const b = await boss(partDocument("box", 40, 30, 20), "body:feature-1", [0, 0, 1], [5, 5], 2, 6);
  assert.equal(await put(b.doc, b.sketch, `body:${b.extrude}`, [0, 0, 1]), madeLater("Sketch 1"));
  const later = insertPreset(b.doc, "box", 10, 10, 50);
  assert.equal(await put(later.doc, b.sketch, `body:${later.id}`, [1, 0, 0]), madeLater("Sketch 1"));
  // A wall 2 thick at x 20..22, over all of y and z, cuts the box in two after the sketch: a click on either half of its front puts the sketch on the whole front (y = 0).
  const wall = insertPreset(b.doc, "box", 2, 50, 60);
  const moved = insertMove(wall.doc, [`body:${wall.id}`], { ...NO_MOVE, x: 20, y: -10, z: -10 });
  const cut = insertCombine(moved.doc, "body:feature-1", [`body:${wall.id}`], "cut");
  const { scene } = await built(cut.doc);
  const halves = scene.bodies.filter((x) => x.feature === cut.id || x.body === "body:feature-1");
  assert.equal(halves.length, 2);
  const there = await places(cut.doc, b.sketch);
  for (const half of halves) {
    const place = placeUnder(cut.doc, b.sketch, there, clickOn(scene, half.body, [0, -1, 0]), scene) as Extract<SketchPlace, { kind: "face" }>;
    assert.equal(place.kind, "face");
    near(place.middle, [20, 0, 10]);
  }
  assert.equal(placeUnder(cut.doc, b.sketch, there, { face: null, shift: false }, scene), null);
});

test("on an origin or a construction plane: laid on it as a new sketch would be; a construction after the sketch is refused, and one sketch goes from plane to face", async () => {
  const b = await boss(partDocument("box", 40, 30, 20), "body:feature-1", [0, 0, 1], [5, 5], 2, 6);
  const xy = reopened(replanedSketch(b.doc, b.sketch, { kind: "plane", plane: "XY" }));
  near(await boundsOf(xy, b.extrude), [3, 3, 0, 7, 7, 6]);
  assert.deepEqual([itemOf(xy, b.sketch).dependsOn, itemOf(xy, b.sketch).intent.summary, itemOf(xy, b.sketch).provenance.from], [[], "Sketch 1 on the XY plane", []]);
  assert.ok(!("face" in xy.sketches[0]));
  near(await boundsOf((await put(xy, b.sketch, "body:feature-1", [0, 0, 1])) as DesignDocument, b.extrude), [3, 3, 20, 7, 7, 26]);
  // A plane 12 above XY, made first.
  const made = insertConstruct(partDocument("box", 40, 30, 20), "offset_plane", { plane: "XY" }, 12, { kind: "plane", near: [0, 0, 12], point: [0, 0, 12], normal: [0, 0, 1] });
  const s = addSketch(made.doc);
  const e = extrudeSketch(drawCircle(s.doc, s.id, [5, 5], 2).doc, s.id, 6);
  const place = placeUnder(e.doc, s.id, new Map(), { plane: `construct:${made.id}`, face: null, shift: false }, null)!;
  assert.equal(place.kind, "construct");
  const up = reopened(replanedSketch(e.doc, s.id, place as SketchPlace));
  near(await boundsOf(up, e.id), [3, 3, 12, 7, 7, 18]);
  assert.deepEqual(itemOf(up, s.id).dependsOn, [made.id]);
  // And from it onto the box's top, the plane's frame gone with it.
  near(await boundsOf((await put(up, s.id, "body:feature-1", [0, 0, 1])) as DesignDocument, e.id), [3, 3, 20, 7, 7, 26]);
  const after = insertConstruct(e.doc, "offset_plane", { plane: "XY" }, 12, { kind: "plane", near: [0, 0, 12], point: [0, 0, 12], normal: [0, 0, 1] });
  const no = placeUnder(after.doc, s.id, new Map(), { plane: `construct:${after.id}`, face: null, shift: false }, null)!;
  assert.match((no as { message: string }).message, /comes after Sketch 1 in the timeline/);
});

test("the design a sketch's faces are looked for in ends just before it, at the start for the first item", async () => {
  const s = addSketch(partDocument("box", 40, 30, 20));
  assert.equal(beforeSketch(s.doc, s.id).timeline.marker, "feature-1");
  const first = { ...s.doc, timeline: { features: [...s.doc.timeline.features].reverse() } };
  assert.equal(beforeSketch(first, s.id).timeline.marker, "start");
  assert.equal((await places(first, s.id)).size, 0);
  assert.throws(() => beforeSketch(s.doc, "sketch-99"), /there is no sketch sketch-99/);
});

test("hand-worked: an empty sketch moves; one with an edge projected into it is not put at the face's middle", async () => {
  const s = addSketch(partDocument("box", 40, 30, 20));
  const left = (await put(s.doc, s.id, "body:feature-1", [-1, 0, 0])) as DesignDocument;
  assert.deepEqual([left.sketches[0].points, itemOf(left, s.id).dependsOn], [[], ["feature-1"]]);
  // On the ground with the box's right edge there, (40, 0) to (40, 30), and a circle at (35, 25), off the 30 × 20 left side.
  const { scene } = await built(s.doc);
  const bottom = scene.bodies[0].view.face_normals.findIndex((n) => n?.[2] === -1);
  assert.ok(bottom >= 0);
  const { edges } = projectPick(s.doc, s.id, scene, XY_PLANE, { face: scene.faceStart[0] + bottom });
  const right = edges.find((e) => e.shape.kind === "line" && e.shape.a[0] === 40 && e.shape.b[0] === 40)!;
  const drawn = drawCircle(projectEdges(s.doc, s.id, [right]).doc, s.id, [35, 25], 2).doc;
  const there = await places(drawn, s.id);
  const side = [...there.values()].find((p) => p.kind === "face" && p.middle[0] === 0)!;
  assert.deepEqual(replanedSketch(drawn, s.id, side).sketches[0].points, drawn.sketches[0].points);
});

test("hand-worked: a face of a box scaled twice as big, and a pocket's wall, are recorded as a sketch drawn there records them", async () => {
  // 40 × 30 × 20 twice as big about the origin: its top is at z = 40, 80 × 60, and (10, 10) of it stays (10, 10).
  const box = partDocument("box", 40, 30, 20);
  const big = insertMove(box, ["body:feature-1"], { ...NO_MOVE, scale: 2 }, "scale");
  const s = addSketch(big.doc);
  const peg = extrudeSketch(drawCircle(s.doc, s.id, [10, 10], 2).doc, s.id, 6);
  const up = (await put(peg.doc, s.id, "body:feature-1", [0, 0, 1])) as DesignDocument;
  near(await boundsOf(up, peg.id), [8, 8, 40, 12, 12, 46]);
  assert.deepEqual([up.sketches[0].face!.body!.size, up.sketches[0].face!.reversed], [2, false]);
  // A slot 10 × 10 × 60 cut down through the box at x and y 10..20: its wall at x = 10 looks towards +x, the tool's own face turned round.
  const tool = insertPreset(box, "box", 10, 10, 60);
  const moved = insertMove(tool.doc, [`body:${tool.id}`], { ...NO_MOVE, x: 10, y: 10, z: -10 });
  const cut = insertCombine(moved.doc, "body:feature-1", [`body:${tool.id}`], "cut");
  const t = addSketch(cut.doc);
  const wall = [...(await places(t.doc, t.id)).values()].find((p) => p.kind === "face" && Math.abs(p.middle[0] - 10) < 1e-9 && Math.abs(p.middle[1] - 15) < 1e-9)!;
  const inside = reopened(replanedSketch(t.doc, t.id, wall));
  assert.equal(inside.sketches[0].face!.reversed, true);
  assert.equal(await planeWarning(inside, t.id), undefined);
});

const SEEDS = 60;
test(`${SEEDS} random bosses from any face of a box to any other: outside the new face by their height, over it, and the design opens`, async () => {
  const NORMALS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as const;
  for (let seed = 1; seed <= SEEDS; seed++) {
    const r = seeded(BigInt(seed));
    const between = (a: number, b: number) => a + (b - a) * r.next();
    const size = [0, 1, 2].map(() => between(5, 60)) as [number, number, number];
    const [from, to] = [0, 1].map(() => NORMALS[Math.floor(r.next() * 6)]);
    const h = between(1, 10);
    const b = await boss(partDocument("box", ...size), "body:feature-1", from, [between(-80, 80), between(-80, 80)], 0.5, h);
    const now = await put(b.doc, b.sketch, "body:feature-1", to);
    assert.ok(typeof now !== "string", `seed ${seed}: ${now}`);
    const bounds = await boundsOf(now, b.extrude);
    const [lo, hi] = [bounds.slice(0, 3), bounds.slice(3)];
    to.forEach((n, k) => {
      const words = `seed ${seed}, axis ${k}`;
      if (n === 0) assert.ok((lo[k] + hi[k]) / 2 >= -1e-9 && (lo[k] + hi[k]) / 2 <= size[k] + 1e-9, words);
      else near([lo[k], hi[k]], n > 0 ? [size[k], size[k] + h] : [-h, 0], words);
    });
  }
});
