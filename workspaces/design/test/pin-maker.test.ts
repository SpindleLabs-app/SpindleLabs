// Which item a pin or projection on a changed body hangs on (bug-reports #43, src/pin-maker.ts), and finding it again
// when an item put in earlier has changed the body since. Every place is worked out by hand from the boxes' sizes, on
// the real rebuild and kernel; the seeded run checks random stacks of boxes against a model that knows whose every
// corner is from its coordinates alone.

import { test } from "node:test";
import assert from "node:assert/strict";
import { XY_PLANE } from "@fission/core";
import { seeded } from "../../../packages/testing/src/index.ts";
import { nodeKernel } from "../../../packages/testing/src/node-kernel.ts";
import type { NamedBody } from "../src/boolean-names.ts";
import { insertChamfer } from "../src/chamfer.ts";
import { insertCombine } from "../src/combine.ts";
import { heldEdgeName } from "../src/design-edges.ts";
import { changePreset, insertPreset, numberPieces, partDocument, readDesignDocument, type DesignDocument } from "../src/document.ts";
import { extrudeSketch } from "../src/extrude.ts";
import { sketchEdgeTargets, sketchPlaneCorners, vertexNames, type EdgeTarget } from "../src/face-edges.ts";
import { insertMove, NO_MOVE } from "../src/move.ts";
import { insertPattern } from "../src/pattern.ts";
import { cornerByFaces, edgeByFaces, faceItems, facePairs, pinMaker } from "../src/pin-maker.ts";
import { projectPick } from "../src/projection.ts";
import { BodyCache, rebuildTimeline, settleKept } from "../src/rebuild.ts";
import { joinBodies, madeBy, shownBodies } from "../src/scene.ts";
import { insertShell } from "../src/shell.ts";
import { addSketch, drawArc, drawCircle, drawLine, drawRectangle, pinNewPoints, projectEdges } from "../src/sketch.ts";
import { deleteItem, moveMarker, suppressItem } from "../src/timeline-edits.ts";

const kernel = nodeKernel();
const reopened = (d: DesignDocument, version = d.version) => readDesignDocument({ ...JSON.parse(JSON.stringify(d)), version });

async function built(doc: DesignDocument) {
  const cache = new BodyCache(kernel);
  try {
    const build = await rebuildTimeline(doc, cache, kernel);
    return { build, scene: joinBodies(await shownBodies(doc, build, cache), build) };
  } finally {
    await cache.close();
  }
}

/** Sketch `id`'s result in a rebuild of `doc`: where its pins went and what it lost, or how it did not build. */
async function sketchNow(doc: DesignDocument, id: string) {
  const r = (await built(doc)).build.results[id] as { status: string; pinned?: { at: readonly number[] }[]; points?: { cause: string }; projections?: { cause: string }; projected?: { points: { at: readonly number[] }[] }[] };
  const round = (at: readonly number[]) => at.map((v) => Math.round(v * 1e9) / 1e9);
  return { status: r.status, pinned: r.pinned?.map((p) => round(p.at)), lost: r.points?.cause ?? r.projections?.cause, projected: r.projected?.flatMap((q) => q.points.map((p) => round(p.at))) };
}

async function corners(doc: DesignDocument, sketch: string, x: number, y: number): Promise<EdgeTarget[]> {
  return sketchEdgeTargets(doc, sketch, (await built(doc)).scene, XY_PLANE).filter((t) => t.kind === "endpoint" && t.at[0] === x && t.at[1] === y);
}

const pinTo = (doc: DesignDocument, sketch: string, t: EdgeTarget) => pinNewPoints(doc, drawCircle(doc, sketch, t.at, 2).doc, sketch, [t]);

/** Box 40 × 30 × 20 (feature-1), the "house"; the square x/y 5..15 cut right through it, the "door". */
function house() {
  const s = addSketch(partDocument("box", 40, 30, 20));
  return extrudeSketch(drawRectangle(s.doc, s.id, [5, 5], [15, 15]).doc, s.id, 50, false, undefined, { operation: "cut", bodies: ["body:feature-1"] });
}

/** The house with a "roof": a circle round its corner (40, 30), snapped there, extruded 5. */
async function roofed() {
  const door = house();
  const s = addSketch(door.doc);
  const [corner] = await corners(s.doc, s.id, 40, 30);
  const roof = extrudeSketch(pinTo(s.doc, s.id, corner), s.id, 5);
  return { doc: roof.doc, door: door.id, sketch: s.id, roof: roof.id };
}

test("hand-worked: a roof drawn on the walls' corner does not hang on the door cut below it: suppressing or deleting the door leaves it, still following the walls", async () => {
  const { doc, door, sketch, roof } = await roofed();
  assert.deepEqual(doc.sketches.find((s) => s.id === sketch)!.pins!.map((p) => p.feature), ["feature-1"]);
  assert.deepEqual(doc.timeline.features.find((f) => f.id === sketch)!.dependsOn, ["feature-1"]);
  const wider = (d: DesignDocument) => changePreset(d, "feature-1", "box", 60, 30, 20);
  // The walls' back right corner is (40, 30), and (60, 30) once they are 60 wide, door or no door.
  const cases: [string, DesignDocument][] = [["as made", doc], ["door suppressed", suppressItem(doc, door, true)], ["door deleted", await settleKept(kernel, doc, deleteItem(doc, door))]];
  for (const [words, d] of cases) {
    for (const [now, at] of [[d, [40, 30]], [wider(d), [60, 30]]] as const) {
      const r = await sketchNow(reopened(now), sketch);
      assert.deepEqual([r.status, r.pinned, r.lost], ["built", [at], undefined], words);
      assert.equal((await built(now)).build.results[roof].status, "built", words);
    }
  }
});

test("hand-worked: a circle snapped to the door's own corner does hang on the door, and goes with it", async () => {
  const door = house();
  const s = addSketch(door.doc);
  const [corner] = await corners(s.doc, s.id, 5, 5);
  const doc = pinTo(s.doc, s.id, corner);
  assert.equal(corner.feature, door.id);
  assert.notEqual((await sketchNow(suppressItem(doc, door.id, true), s.id)).status, "built");
});

test("hand-worked: a projected edge names the item its two faces come from: the wall's edge the box, the door's edge the cut", async () => {
  const door = house();
  const s = addSketch(door.doc);
  const { scene } = await built(s.doc);
  const top = scene.design!.names.full[0].indexOf("face:feature-1/top");
  assert.ok(top >= 0);
  const { edges } = projectPick(s.doc, s.id, scene, XY_PLANE, { face: scene.faceStart[0] + top });
  // The top is a 40 × 30 rectangle with a square hole: 4 edges between two of the box's faces, 4 along the cut's sides.
  assert.deepEqual([edges.filter((e) => e.feature === "feature-1").length, edges.filter((e) => e.feature === door.id).length], [4, 4]);
  const right = edges.find((e) => e.shape.kind === "line" && e.shape.a[0] === 40 && e.shape.b[0] === 40)!;
  const doc = projectEdges(s.doc, s.id, [right]).doc;
  const gone = await settleKept(kernel, doc, deleteItem(doc, door.id));
  // The right wall's top edge runs (40, 0) to (40, 30); 60 wide, (60, 0) to (60, 30).
  const r = await sketchNow(changePreset(gone, "feature-1", "box", 60, 30, 20), s.id);
  assert.equal(r.lost, undefined);
  assert.deepEqual(r.projected!.sort((a, b) => a[1] - b[1]), [[60, 0], [60, 30]]);
});

test("a version 31 file, whose pins and projections named the last cut, opens with each on its own item; with the cut suppressed it opens as saved", async () => {
  const { doc, door, sketch } = await roofed();
  /** The file as version 31 wrote it: the pin on the door cut, and the sketch depending on it. */
  const old = JSON.parse(JSON.stringify(doc)) as DesignDocument;
  const pins = old.sketches.find((s) => s.id === sketch)!.pins!;
  pins[0] = { ...pins[0], feature: door };
  (old.timeline.features.find((f) => f.id === sketch) as { dependsOn: string[] }).dependsOn = [door];
  assert.deepEqual(reopened(old, 31), doc);
  // Version 32 data is read as it is, as a hand edit.
  assert.deepEqual(reopened(old, 32), old);
  // Suppressed, the cut had turned the roof off: opening must not turn it on again.
  const off = suppressItem(old, door, true);
  assert.deepEqual(reopened(off, 31), { ...off, version: 36 });
});

test("bug-reports #60: files saved with points on a shelled or patterned body's own item, which never opened again, open now", async () => {
  // Box 40 × 30 × 20 hollowed 2 mm, open at the top; snapping to it wrote every corner on Box 1, the inside ones too.
  const shell = insertShell(partDocument("box", 40, 30, 20), "body:feature-1", ["face:feature-1/top"], 2);
  const s = addSketch(shell.doc);
  // (40, 30) is an outside corner, Box 1's own; (38, 28) an inside one, where three of the Shell's walls meet.
  for (const [x, y, item] of [[40, 30, "feature-1"], [38, 28, shell.id]] as const) {
    const corner = (await corners(s.doc, s.id, x, y)).find((t) => t.feature === item)!;
    const doc = pinTo(s.doc, s.id, corner);
    const old = JSON.parse(JSON.stringify(doc)) as DesignDocument;
    const pin = old.sketches.find((q) => q.id === s.id)!.pins![0];
    pin.feature = "feature-1";
    (old.timeline.features.find((f) => f.id === s.id) as { dependsOn: string[] }).dependsOn = ["feature-1"];
    const now = reopened(old, 31);
    assert.deepEqual(now, doc);
    assert.deepEqual((await sketchNow(now, s.id)).pinned, [[x, y]]);
    // The Shell deleted before the file was saved: its wall's corner opens on the item gone, held with a warning.
    const gone = reopened({ ...old, timeline: { ...old.timeline, features: old.timeline.features.filter((f) => f.id !== shell.id) } }, 31);
    assert.deepEqual(reopened(gone), gone);
    assert.equal((await sketchNow(gone, s.id)).lost, item === shell.id ? "point-lost" : undefined);
    // A name of an item after the sketch is no name the app wrote.
    const late = insertPreset(doc, "box", 5, 5, 5).doc;
    const bad = JSON.parse(JSON.stringify(late).replaceAll(encodeURIComponent(`face:${item}/`), encodeURIComponent(`face:${late.timeline.features.at(-1)!.id}/`)));
    bad.sketches.find((q: { id: string }) => q.id === s.id).pins[0].feature = "feature-1";
    bad.timeline.features.find((f: { id: string }) => f.id === s.id).dependsOn = ["feature-1"];
    assert.throws(() => reopened(bad, 31), /has a Combine result's name but is on feature-1/);
  }
  // An edge of the Shell's inside walls projected, held on Box 1 the same way.
  const { scene } = await built(s.doc);
  const inside = scene.bodies[0].view.face_types.flatMap((_, f) => projectPick(s.doc, s.id, scene, XY_PLANE, { face: f }).edges).find((e) => e.feature === shell.id && !faceItems(e.edge)!.includes("feature-1"))!;
  const projected = projectEdges(s.doc, s.id, [inside]).doc;
  const old = JSON.parse(JSON.stringify(projected).replace(`"feature":"${shell.id}","edge"`, '"feature":"feature-1","edge"')) as DesignDocument;
  (old.timeline.features.find((f) => f.id === s.id) as { dependsOn: string[] }).dependsOn = ["feature-1"];
  assert.equal(old.sketches.find((q) => q.id === s.id)!.projected![0].feature, "feature-1");
  assert.deepEqual(reopened(old, 31), projected);
  // A Pattern's copy: its corner's plain name, on the Pattern. The copies share it, so the point is held with a warning.
  const p = insertPattern(partDocument("box", 40, 30, 20), ["body:feature-1"], { kind: "linear", direction: "X", spacing: 60, count: 2, join: false });
  const q = addSketch(p.doc);
  const doc = pinTo(q.doc, q.id, { kind: "endpoint", at: [100, 30], name: "back+right&back+top&right+top", feature: p.id } as EdgeTarget);
  assert.equal((await sketchNow(reopened(doc, 31), q.id)).lost, "point-lost");
});

test("a version 31 projection moves to its own item; a second one of the same edge, taken from a later cut, stays, never the same edge twice", async () => {
  // The door, then a window cut x 25..30; the right wall's top edge projected once as the door's and once as the window's.
  const door = house();
  const w = cutBox(25, 5, 30, 15)(door.doc);
  const window = w.timeline.features.at(-1)!.id;
  const s = addSketch(w);
  const { scene } = await built(s.doc);
  const top = scene.design!.names.full[0].indexOf("face:feature-1/top");
  const edge = projectPick(s.doc, s.id, scene, XY_PLANE, { face: scene.faceStart[0] + top }).edges.find((e) => e.feature === "feature-1")!;
  const doc = [door.id, window].reduce((d, feature) => projectEdges(d, s.id, [{ ...edge, feature }]).doc, s.doc);
  const old = reopened(doc);
  assert.equal(old.sketches.find((x) => x.id === s.id)!.projected!.length, 2);
  const now = reopened(old, 31);
  assert.deepEqual(now.sketches.find((x) => x.id === s.id)!.projected!.map((p) => p.feature), ["feature-1", window]);
  assert.deepEqual(now.timeline.features.find((f) => f.id === s.id)!.dependsOn, ["feature-1", window]);
});

// ---- An item put in earlier.

/** Box 40 × 30 × 20, a circle snapped to its corner (40, 30) while it was plain, then item(s) put in between by `put`. */
async function insertedBefore(put: (doc: DesignDocument) => DesignDocument) {
  const s = addSketch(partDocument("box", 40, 30, 20));
  const [corner] = await corners(s.doc, s.id, 40, 30);
  const doc = pinTo(s.doc, s.id, corner);
  return { doc: moveMarker(put(moveMarker(doc, "feature-1")), null), sketch: s.id };
}

const cutBox = (x0: number, y0: number, x1: number, y1: number) => (doc: DesignDocument) => {
  const s = addSketch(doc);
  return extrudeSketch(drawRectangle(s.doc, s.id, [x0, y0], [x1, y1]).doc, s.id, 50, false, undefined, { operation: "cut", bodies: ["body:feature-1"] }).doc;
};

test("hand-worked: a Cut put in before a sketch already snapped to the plain box keeps its point, which still follows; a slot that cuts the box's faces in two as well", async () => {
  // A hole x/y 5..15, and a slot x 18..22 through the whole box, which leaves two pieces and cuts top, front and back in two.
  for (const put of [cutBox(5, 5, 15, 15), cutBox(18, -1, 22, 31)]) {
    const { doc, sketch } = await insertedBefore(put);
    for (const [w, at] of [[40, [40, 30]], [60, [60, 30]]] as const) {
      const r = await sketchNow(reopened(changePreset(doc, "feature-1", "box", w, 30, 20)), sketch);
      assert.deepEqual([r.status, r.pinned, r.lost], ["built", [at], undefined]);
    }
  }
});

test("hand-worked: a Cut put in before that takes the snapped corner away leaves the point where it was, with a warning", async () => {
  const { doc, sketch } = await insertedBefore(cutBox(35, 25, 45, 35));
  const r = await sketchNow(doc, sketch);
  assert.deepEqual([r.status, r.pinned, r.lost], ["built", [], "point-lost"]);
});

test("hand-worked: an edge projected from the plain box is still found, both ends in place, after a Cut is put in before", async () => {
  const s = addSketch(partDocument("box", 40, 30, 20));
  const { scene } = await built(s.doc);
  const edge = scene.bodies[0].names.faces.flatMap((_, f) => projectPick(s.doc, s.id, scene, XY_PLANE, { face: f }).edges).find((e) => e.shape.kind === "line" && e.shape.a[0] === 40 && e.shape.b[0] === 40)!;
  const doc = moveMarker(cutBox(5, 5, 15, 15)(moveMarker(projectEdges(s.doc, s.id, [edge]).doc, "feature-1")), null);
  const r = await sketchNow(changePreset(doc, "feature-1", "box", 60, 30, 20), s.id);
  assert.equal(r.lost, undefined);
  assert.deepEqual(r.projected!.sort((a, b) => a[1] - b[1]), [[60, 0], [60, 30]]);
});

test("a round side is never guessed at: a half disc's corner, found by faces only, is left with a warning", async () => {
  // The half disc of radius 10 round (0, 0), x ≥ 0: its flat side and its round side meet along two upright edges.
  const s = addSketch(partDocument("box", 5, 5, 5));
  let doc = drawArc(s.doc, s.id, [0, -10], [0, 10], [0, 0]).doc;
  const arc = doc.sketches.find((x) => x.id === s.id)!.curves[0] as { start: string; end: string };
  doc = drawLine(doc, s.id, arc.end, arc.start).doc;
  const disc = extrudeSketch(doc, s.id, 8);
  const { scene } = await built(disc.doc);
  const body = scene.bodies.find((b) => b.body === `body:${disc.id}`)!;
  const full = body.names.faces.map((n) => `face:${disc.id}/${n}`);
  const named = { view: body.view, faces: full.map((n) => ({ names: [n] })) } as unknown as NamedBody;
  const sides = full.filter((n) => n.includes("/side"));
  assert.equal(sides.length, 2);
  assert.deepEqual(edgeByFaces([named], { faces: [sides[0], sides[1]], upright: true }), { cause: "point-lost" });
  // And were it thought not to be an upright edge, two are found, so it is still not one of them.
  assert.deepEqual(edgeByFaces([named], { faces: [sides[0], sides[1]], upright: false }), { cause: "point-ambiguous" });
});

// ---- Files that would not open.

test("a circle snapped to a chamfered box, at its own corner and at the chamfer's: the file opens as saved", async () => {
  const held = heldEdgeName("edge:face:feature-1/right+face:feature-1/top");
  const c = insertChamfer(partDocument("box", 40, 30, 20), "body:feature-1", [held], { equal: 2 });
  const s = addSketch(c.doc);
  // The chamfer takes 2 off the right side's top: the box's own corners at x 40 stay at the bottom (box faces only is
  // (0, 0)'s and (40, 0)'s bottom), and its new corner is at x 38.
  for (const [x, item] of [[0, "feature-1"], [38, c.id]] as const) {
    const [corner] = await corners(s.doc, s.id, x, 0);
    assert.equal(corner.feature, item);
    const doc = pinTo(s.doc, s.id, corner);
    assert.deepEqual(reopened(doc), doc);
    assert.deepEqual((await sketchNow(doc, s.id)).pinned, [[x, 0]]);
  }
});

test("a pin on a Chamfer by a corner with none of its faces, as where it can't be told whose the corner is: the file opens", async () => {
  const c = insertChamfer(partDocument("box", 40, 30, 20), "body:feature-1", [heldEdgeName("edge:face:feature-1/right+face:feature-1/top")], { equal: 2 });
  const s = addSketch(c.doc);
  const [corner] = await corners(s.doc, s.id, 0, 0);
  const doc = pinTo(s.doc, s.id, { ...corner, feature: c.id });
  assert.deepEqual(reopened(doc), doc);
});

test("hand-worked: a circle's centre snapped to a plain cylinder's round edge stays on it after a Cut is put in before", async () => {
  // A cylinder 20 across round (0, 0): its rims' centres are there. A rim closes on itself, so it has no middle to fall back on.
  const s = addSketch(partDocument("cylinder", 20, 20, 10));
  const rim = sketchEdgeTargets(s.doc, s.id, (await built(s.doc)).scene, XY_PLANE).find((t) => t.kind === "centre")!;
  assert.deepEqual([...rim.at], [0, 0]);
  const doc = moveMarker(cutBox(2, 2, 5, 5)(moveMarker(pinTo(s.doc, s.id, rim), "feature-1")), null);
  const r = await sketchNow(doc, s.id);
  assert.deepEqual([r.status, r.pinned, r.lost], ["built", [[0, 0]], undefined]);
});

test("a circle snapped to a joined Pattern's body: the file opens as saved", async () => {
  // Three 10 mm boxes 5 apart, joined: x 0..20.
  const p = insertPattern(partDocument("box", 10, 10, 10), ["body:feature-1"], { kind: "linear", direction: "X", spacing: 5, count: 3, join: true });
  const s = addSketch(p.doc);
  for (const x of [0, 20]) {
    const [corner] = await corners(s.doc, s.id, x, 0);
    const doc = pinTo(s.doc, s.id, corner);
    assert.deepEqual(reopened(doc), doc);
    assert.deepEqual((await sketchNow(doc, s.id)).pinned, [[x, 0]]);
  }
});

test("every corner and middle of a chamfered, shelled, patterned (joined or not) or joined body, snapped to: the design opens as saved, and the point is there", async () => {
  // Bug-reports #60 (L2-1): every one of these saved a design that would not open.
  const box = () => partDocument("box", 40, 30, 20);
  const row = (join: boolean) => insertPattern(box(), ["body:feature-1"], { kind: "linear", direction: "X", spacing: join ? 20 : 60, count: 2, join }).doc;
  const other = insertPreset(box(), "box", 50, 10, 10).doc;
  const made: [string, DesignDocument][] = [
    ["Chamfer", insertChamfer(box(), "body:feature-1", [heldEdgeName("edge:face:feature-1/right+face:feature-1/top")], { equal: 2 }).doc],
    ["Shell, top open", insertShell(box(), "body:feature-1", ["face:feature-1/top"], 2).doc],
    ["Shell, closed", insertShell(box(), "body:feature-1", [], 2).doc],
    ["Pattern", row(false)],
    ["Pattern, joined", row(true)],
    ["Combine", insertCombine(other, "body:feature-1", ["body:feature-2"], "join").doc],
  ];
  for (const [words, base] of made) {
    const s = addSketch(base);
    const { build, scene } = await built(s.doc);
    const last = base.timeline.features.at(-1)!;
    assert.equal(build.results[last.id].status, "built", words);
    const targets = sketchEdgeTargets(s.doc, s.id, scene, XY_PLANE);
    // A copy apart shares its names with every other copy, so nothing is pinned to it: it stands at x 60 to 100.
    if (words === "Pattern") assert.ok(targets.every((t) => t.at[0] <= 40) && sketchPlaneCorners(s.doc, s.id, scene, XY_PLANE).some((c) => c[0] === 100));
    assert.ok(targets.length >= 12, `${words}: ${targets.length} targets`);
    for (const t of targets) {
      const doc = pinTo(s.doc, s.id, t);
      assert.deepEqual(reopened(doc), doc, `${words}: ${t.kind} ${t.at}`);
      const now = await sketchNow(doc, s.id);
      assert.deepEqual([now.status, now.lost, now.pinned?.[0].map((v, k) => Math.abs(v - t.at[k]) < 1e-6)], ["built", undefined, [true, true]], `${words}: ${t.kind} ${t.at}`);
    }
    // Each face's edges projected, as Extrude on a flat face takes them.
    for (const b of scene.bodies.keys())
      for (let f = scene.faceStart[b]; f < scene.faceStart[b] + scene.bodies[b].view.face_types.length; f++) {
        const { edges } = projectPick(s.doc, s.id, scene, XY_PLANE, { face: f });
        if (edges.length === 0) continue;
        const doc = projectEdges(s.doc, s.id, edges).doc;
        assert.deepEqual(reopened(doc), doc, `${words}: face ${f}`);
        assert.equal((await sketchNow(doc, s.id)).lost, undefined, `${words}: face ${f}`);
      }
  }
});

test("a Pattern's copy hollowed out by a Shell still shares its names with the other copies: nothing is pinned to it", async () => {
  // Box 40 × 30 × 20 and two copies, 60 and 120 to the right; the first copy hollowed.
  const p = insertPattern(partDocument("box", 40, 30, 20), ["body:feature-1"], { kind: "linear", direction: "X", spacing: 60, count: 3, join: false });
  const s = addSketch(insertShell(numberPieces(p.doc, [`body:${p.id}/piece:1`, `body:${p.id}/piece:2`]), `body:${p.id}/piece:1`, [], 2).doc);
  const { build, scene } = await built(s.doc);
  assert.equal(build.results[s.doc.timeline.features[2].id].status, "built");
  const targets = sketchEdgeTargets(s.doc, s.id, scene, XY_PLANE);
  assert.ok(targets.length > 0 && targets.every((t) => t.at[0] <= 40));
});

// ---- The rules, on names alone.

test("cornerByFaces: each of a corner's edges is used once, so two edges between the same two faces are not taken for two different ones", () => {
  // Made up: corner 0 has edges a/b, a/b and b/c; the corner asked for has a/b, b/c and a/c.
  const view = { vertex_points: [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]], edge_vertices: [[0, 1], [0, 2], [0, 3]], edge_faces: [[0, 1], [0, 1], [1, 2]], face_normals: [[0, 0, 1], [0, 1, 0], [1, 0, 0]] };
  const list = [{ view, faces: ["a", "b", "c"].map((n) => ({ names: [n] })) }] as unknown as NamedBody[];
  const pair = (x: string, y: string) => ({ faces: [x, y] as const, upright: false });
  assert.deepEqual(cornerByFaces(list, [pair("a", "b"), pair("b", "c"), pair("a", "c")]), { cause: "point-lost" });
  assert.deepEqual(cornerByFaces(list, [pair("a", "b"), pair("b", "a"), pair("c", "b")]), { body: 0, index: 0 });
});

test("facePairs: a held name's faces without their tags, a plain name's with its item; anything else is no name", () => {
  const held = heldEdgeName("edge:face:f-1/top#a+face:f-2/side:line-4;ends:x");
  assert.deepEqual(facePairs(held, "z"), [{ faces: ["face:f-1/top", "face:f-2/side:line-4"], upright: false }]);
  assert.deepEqual(facePairs(heldEdgeName("edge:face:f-1/side:a+face:f-2/side"), "z")![0].upright, true);
  assert.deepEqual(facePairs("back+right&back>top", "f-1"), [
    { faces: ["face:f-1/back", "face:f-1/right"], upright: false },
    { faces: ["face:f-1/back", "face:f-1/top"], upright: true },
  ]);
  for (const bad of ["", "back", "a+b+c", "design:%E0", "design:"]) assert.equal(facePairs(bad, "f-1"), null, bad);
});

test("pinMaker: a tool kept and used twice can have met itself, so its edges stay on the item that last changed the body", () => {
  let doc = insertPreset(partDocument("box", 10, 10, 10), "box", 10, 10, 10).doc;
  const own = heldEdgeName("edge:face:feature-2/back+face:feature-2/right");
  const both = heldEdgeName("edge:face:feature-1/back+face:feature-2/right");
  const once = insertCombine(doc, "body:feature-1", ["body:feature-2"], "join", true);
  assert.deepEqual([own, both].map((n) => pinMaker(once.doc)(once.id, n, false)), ["feature-2", once.id]);
  const twice = insertCombine(once.doc, "body:feature-1", ["body:feature-2"], "cut", true);
  assert.deepEqual([own, both].map((n) => pinMaker(twice.doc)(twice.id, n, false)), [twice.id, twice.id]);
  // The first cut suppressed, it is used once again.
  doc = suppressItem(twice.doc, once.id, true);
  assert.deepEqual([own, both].map((n) => pinMaker(doc)(twice.id, n, false)), ["feature-2", twice.id]);
  // A plain name, one piece of a split face's edge, and an item not in the timeline stay on the item asked about.
  assert.equal(pinMaker(once.doc)(once.id, "back+right", false), once.id);
  const tagged = heldEdgeName("edge:face:feature-2/back#x+face:feature-2/right");
  assert.deepEqual([false, true].map((corner) => pinMaker(once.doc)(once.id, tagged, corner)), [once.id, "feature-2"]);
  assert.equal(pinMaker(once.doc)("feature-99", own, false), "feature-99");
});

test("pinMaker: an item's own faces count as its own, and only the items up to the one asked about", () => {
  const n = (a: string, b: string) => heldEdgeName(`edge:face:${[a, b].sort().join("+face:")}`);
  // Box 1, the door cut in it, then Box 2 joined: the door's edge on the top is still the door's.
  const door = house();
  const two = insertPreset(door.doc, "box", 10, 10, 10);
  const box2 = two.doc.timeline.features.at(-1)!.id;
  const joined = insertCombine(two.doc, "body:feature-1", [`body:${box2}`], "join");
  const cut = n("feature-1/top", `${door.id}/side:line-3`);
  assert.equal(pinMaker(joined.doc)(joined.id, cut, false), door.id);
  // Asked about the door, which comes before Box 2: a name of Box 2's can't be there yet.
  assert.equal(pinMaker(joined.doc)(door.id, n(`${box2}/back`, `${box2}/top`), false), door.id);
  // Box 2 used again after the item asked about, which would leave it untold there, changes nothing before it.
  const kept = insertCombine(two.doc, "body:feature-1", [`body:${box2}`], "join", true);
  const again = insertCombine(kept.doc, "body:feature-1", [`body:${box2}`], "cut");
  const met = n("feature-1/top", `${box2}/back`);
  assert.deepEqual([kept.id, again.id].map((by) => pinMaker(again.doc)(by, met, false)), [kept.id, again.id]);
  assert.equal(pinMaker(again.doc)(kept.id, n(`${box2}/back`, `${box2}/top`), false), box2);
});

test("pinMaker: one Join of two bodies puts both on one body; one Cut through two copies is still one item; one kept tool cut from two copies can't be told", () => {
  const n = (a: string, b: string) => heldEdgeName(`edge:face:${[a, b].sort().join("+face:")}`);
  // Boxes 1 and 2 bridged by one Extrude Join of both, then a chamfer-like later item (Box 3 joined).
  const boxes = insertPreset(partDocument("box", 10, 10, 10), "box", 10, 10, 10).doc;
  const s = addSketch(boxes);
  const bridge = extrudeSketch(drawRectangle(s.doc, s.id, [5, 5], [15, 15]).doc, s.id, 5, false, undefined, { operation: "join", bodies: ["body:feature-1", "body:feature-2"] });
  const three = insertPreset(bridge.doc, "box", 10, 10, 10);
  const late = insertCombine(three.doc, "body:feature-1", [`body:${three.doc.timeline.features.at(-1)!.id}`], "join");
  assert.equal(pinMaker(late.doc)(late.id, n("feature-1/top", "feature-2/back"), false), bridge.id);
  // Box 1's joined Pattern (its copies' faces are the Pattern's), then Box 3 joined: where a copy meets the box is the Pattern's.
  const row = (join: boolean) => insertPattern(partDocument("box", 10, 10, 10), ["body:feature-1"], { kind: "linear", direction: "X", spacing: 5, count: 3, join });
  const p = row(true);
  const more = insertPreset(p.doc, "box", 10, 10, 10);
  const after = insertCombine(more.doc, "body:feature-1", [`body:${more.doc.timeline.features.at(-1)!.id}`], "join");
  assert.equal(pinMaker(after.doc)(after.id, n("feature-1/top", `${p.id}/side`), false), p.id);
  // Two copies apart, each a body of its own.
  const apart = row(false);
  const [one, two] = [1, 2].map((k) => `body:${apart.id}/piece:${k}`);
  const numbered = numberPieces(apart.doc, [one, two]);
  const sk = addSketch(numbered);
  const through = extrudeSketch(drawRectangle(sk.doc, sk.id, [5, 5], [15, 8]).doc, sk.id, 5, false, undefined, { operation: "cut", bodies: [one, two] });
  const x = insertPreset(through.doc, "box", 10, 10, 10);
  const tool = x.doc.timeline.features.at(-1)!.id;
  const first = insertCombine(x.doc, one, [`body:${tool}`], "cut", true);
  const second = insertCombine(first.doc, two, [`body:${tool}`], "cut", true);
  const ask = pinMaker(second.doc);
  assert.equal(ask(second.id, n(`${apart.id}/top`, `${through.id}/side`), false), through.id);
  assert.equal(ask(second.id, n(`${apart.id}/top`, `${tool}/back`), false), second.id);
  assert.equal(ask(first.id, n(`${apart.id}/top`, `${tool}/back`), false), first.id);
});

// ---- Against a model.

const SEEDS = 200;

test(`${SEEDS} random stacks of boxes joined and cut: every corner hangs on the item its coordinates say, and suppressing any other Combine leaves a point snapped there in place wherever the corner is still there`, async () => {
  let checked = 0;
  let kept = 0;
  let gone = 0;
  let single = 0;
  for (let seed = 0; seed < SEEDS; seed++) {
    const r = seeded(BigInt(43_000 + seed));
    const int = (n: number) => Math.floor(r.next() * n);
    // The base x/y/z 0..100, and tools whose sides are at places no other box uses on that axis, so a corner's three
    // coordinates say whose three faces meet there.
    const pools = [0, 1, 2].map(() => Array.from({ length: 139 }, (_, k) => k - 19).filter((v) => v !== 0 && v !== 100));
    const take = (axis: number) => pools[axis].splice(int(pools[axis].length), 1)[0];
    const boxes: { item: string; lo: number[]; hi: number[] }[] = [{ item: "feature-1", lo: [0, 0, 0], hi: [100, 100, 100] }];
    const combines: string[] = [];
    const joins: boolean[] = [];
    let doc = partDocument("box", 100, 100, 100);
    for (let k = 2 + int(3); k > 0; k--) {
      const ends = [0, 1, 2].map((a) => [take(a), take(a)].sort((x, y) => x - y));
      const [lo, hi] = [ends.map((e) => e[0]), ends.map((e) => e[1])];
      const put = insertPreset(doc, "box", hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
      const item = put.doc.timeline.features.at(-1)!.id;
      doc = insertMove(put.doc, [`body:${item}`], { ...NO_MOVE, x: lo[0], y: lo[1], z: lo[2] }).doc;
      const c = insertCombine(doc, "body:feature-1", [`body:${item}`], int(2) === 0 ? "join" : "cut");
      doc = c.doc;
      combines.push(c.id);
      joins.push(doc.timeline.features.at(-1)!.intent.parameters.operation === "join");
      boxes.push({ item, lo, hi });
    }
    const s = addSketch(doc);
    const { build, scene } = await built(s.doc);
    if (combines.some((c) => build.results[c].status !== "built")) continue; // a tool that misses the base
    const spots = scene.bodies.flatMap((b) => {
      const names = vertexNames(b.view, b.names).vertices;
      return b.view.vertex_points.map((p, v) => ({ p, name: names[v], by: madeBy(b) }));
    });
    const whoseAt = (p: readonly number[]) => p.map((x, a) => boxes.findIndex((b) => Math.abs(b.lo[a] - x) < 1e-6 || Math.abs(b.hi[a] - x) < 1e-6));
    const expected = (p: readonly number[]): string => {
      const whose = whoseAt(p);
      assert.ok(whose.every((k) => k >= 0), `seed ${seed}: ${p}`);
      // One box's three faces: that box. Else the Combine that brought in the last of them: box k's is combines[k − 1].
      return new Set(whose).size === 1 ? boxes[whose[0]].item : combines[Math.max(...whose) - 1];
    };
    for (const { p, name, by } of spots) {
      if (name === null) continue;
      assert.equal(pinMaker(s.doc)(by, name, true), expected(p), `seed ${seed}: the corner ${p}`);
      checked++;
    }
    const spot = spots[int(spots.length)];
    const target = (await corners(s.doc, s.id, spot.p[0], spot.p[1])).find((t) => t.name === spot.name);
    if (target === undefined) continue;
    const pinned = pinTo(s.doc, s.id, target);
    const hangs = expected(spot.p);
    assert.deepEqual(reopened(pinned), pinned, `seed ${seed}`);
    if (!combines.includes(hangs)) single++;
    // Which of the eight cells round the corner the base is in, Combine `off` left out (−1 for none).
    const cells = (off: number) =>
      Array.from({ length: 8 }, (_, bits) => {
        const q = spot.p.map((x, a) => x + (((bits >> a) & 1) === 1 ? 1e-3 : -1e-3));
        const inside = boxes.map((b) => q.every((x, a) => x > b.lo[a] && x < b.hi[a]));
        return combines.reduce((is, _c, k) => (k === off ? is : joins[k] ? is || inside[k + 1] : is && !inside[k + 1]), inside[0]) ? 1 : 0;
      });
    const at = (a: number) => Math.round(spot.p[a] * 1e9) / 1e9;
    const before = cells(-1).join("");
    const whose = new Set(whoseAt(spot.p));
    for (const [k, c] of combines.entries()) {
      const now = await sketchNow(suppressItem(pinned, c, true), s.id);
      const words = `seed ${seed}: ${c} suppressed, the corner ${spot.p}`;
      const after = cells(k);
      const full = after.filter((v) => v === 1).length;
      // Left out, its tool is a body of its own again, and its corners are there on it.
      const onTool = whose.size === 1 && whose.has(k + 1);
      if (c === hangs) assert.notEqual(now.status, "built", words);
      else if (onTool || after.join("") === before || full === 1 || full === 7) {
        assert.deepEqual([now.status, now.pinned, now.lost], ["built", [[at(0), at(1)]], undefined], words);
        kept++;
      } else if (full === 0 || full === 8) {
        // Buried in the part, or in the open: no corner is there any more, so the point stays with a warning.
        assert.deepEqual([now.status, now.pinned, now.lost], ["built", [], "point-lost"], words);
        gone++;
      }
    }
  }
  assert.ok(checked > SEEDS * 8 && kept > SEEDS && gone > 3 && single > 5, `checked ${checked} corners, ${kept} kept, ${gone} gone, ${single} on a box`);
});
