// Join, Cut and Intersect with several profiles in one Extrude (Design data
// version 36): the four screw holes of a plate are one Cut. What the
// profiles make as a new body takes the extrude's own body's place, so it is
// the same whichever way they touch or overlap. On the real kernel; the
// volumes by hand, then random blocks against a model that counts unit
// cubes.

import { test } from "node:test";
import assert from "node:assert/strict";
import { nodeKernel } from "../../../packages/testing/src/node-kernel.ts";
import { seeded } from "../../../packages/testing/src/index.ts";
import { bodyNumbers, insertPreset, numberPieces, partDocument, readDesignDocument, type CombineOperation, type DesignDocument } from "../src/document.ts";
import { askWords, bodyNamer, checkedItem } from "../src/cut-ask.ts";
import { extrudeSketch, setExtrudeDistance, setExtrudeOperation, setExtrudeThrough, type OperationChoice } from "../src/extrude.ts";
import { drawnFrame, facePlane } from "../src/face-sketch.ts";
import { changePreset } from "../src/document.ts";
import { insertMove, NO_MOVE } from "../src/move.ts";
import { BodyCache, builtPieceFaces, rebuildTimeline, settleKept, type FeatureResult } from "../src/rebuild.ts";
import { regionRef, sketchRegions, type RegionRef } from "../src/regions.ts";
import { addFaceSketch, addSketch, drawCircle, drawRectangle } from "../src/sketch.ts";
import { deleteItem, suppressItem } from "../src/timeline-edits.ts";

const kernel = nodeKernel();
type XY = [number, number];
type Rect = [XY, XY];

async function regionsAt(doc: DesignDocument, id: string, at: readonly XY[]): Promise<RegionRef[]> {
  const found = await sketchRegions(kernel, doc.sketches.find((s) => s.id === id)!);
  return at.map(([x, y]) => {
    const r = found.regions.find((g) => Math.hypot(g.centroid[0] - x, g.centroid[1] - y) < 1e-6);
    assert.ok(r, `no region at ${x}, ${y}`);
    return regionRef(r, found.ids);
  });
}

/** `doc` with an extrude of the regions of sketch `id` with these centres, `mm` far (negative: the other way), as `choice`. */
async function several(doc: DesignDocument, id: string, at: readonly XY[], mm: number, choice: OperationChoice | null): Promise<{ doc: DesignDocument; id: string }> {
  const [first, ...more] = await regionsAt(doc, id, at);
  return extrudeSketch(doc, id, Math.abs(mm), mm < 0, first, choice, more.map((region) => ({ sketch: id, region })));
}

interface Built { volume: number; bounds: readonly (readonly number[])[]; faces: number }
async function built(doc: DesignDocument): Promise<{ results: Record<string, FeatureResult>; bodies: Record<string, Built>; numbered: DesignDocument }> {
  const cache = new BodyCache(kernel);
  try {
    const build = await rebuildTimeline(doc, cache, kernel);
    const bodies = Object.fromEntries(await Promise.all(Object.entries(build.bodies).map(async ([id, b]) => {
      const v = await cache.view(b.handle);
      return [id, { volume: v.volume, bounds: v.bounds, faces: v.face_areas.length }] as const;
    })));
    return { results: build.results, bodies, numbered: numberPieces(doc, Object.keys(build.bodies), builtPieceFaces(build)) };
  } finally {
    await cache.close();
  }
}
const near = (got: number | undefined, want: number, what = "") => assert.ok(got !== undefined && Math.abs(got - want) <= 1e-9 * Math.max(1, Math.abs(want)), `${what} ${got}, want ${want}`);
const isBuilt = (r: FeatureResult) => assert.equal(r.status, "built", JSON.stringify(r));

/** A 60 × 40 × 10 plate with a sketch on its top holding 5 mm circles 10 mm in from each corner. The face's middle is the sketch's origin. */
function plate(): { doc: DesignDocument; sketch: string; holes: XY[] } {
  const s = addFaceSketch(partDocument("box", 60, 40, 10), { plane: facePlane("feature-1", "top"), feature: "feature-1" }, drawnFrame([0, 0, 1], [30, 20, 10]));
  const o = s.doc.sketches[0].face!.frame.origin;
  const holes = ([[10, 10], [50, 10], [50, 30], [10, 30]] as XY[]).map(([x, y]): XY => [x - o[0], y - o[1]]);
  let doc = s.doc;
  for (const h of holes) doc = drawCircle(doc, s.id, h, 2.5).doc;
  return { doc, sketch: s.id, holes };
}
const HOLE = Math.PI * 2.5 * 2.5;
const BOX = "body:feature-1";

test("hand-worked: four screw holes through a plate are one Cut, and stay through it when it gets thicker", async () => {
  const p = plate();
  const cut = await several(p.doc, p.sketch, p.holes, -1, { operation: "cut", bodies: [BOX] });
  const doc = setExtrudeThrough(cut.doc, true, cut.id);
  // The plate, its sketch and one extrude: nothing more in the timeline.
  assert.equal(doc.timeline.features.length, 3);
  assert.deepEqual(doc.timeline.features[2].dependsOn, [p.sketch, "feature-1"]);
  const b = await built(doc);
  isBuilt(b.results[cut.id]);
  // One body, still the plate: 60 · 40 · 10 less four holes of 2.5 mm radius; six flat faces and four round ones.
  assert.deepEqual(Object.keys(b.bodies), [BOX]);
  near(b.bodies[BOX].volume, 24_000 - 4 * HOLE * 10);
  assert.equal(b.bodies[BOX].faces, 10);
  // 25 mm thick: 60 · 40 · 25 less the four holes, 25 long.
  const thick = await built(changePreset(doc, "feature-1", "box", 60, 40, 25));
  isBuilt(thick.results[cut.id]);
  near(thick.bodies[BOX].volume, 60_000 - 4 * HOLE * 25);
});

test("hand-worked: Join, Cut and Intersect of two squares with one block", async () => {
  // A 20 × 20 × 10 block; squares 2..6 and 12..16 (y 2..6) sketched on its bottom's plane z = 0, going 15 up: 16 mm² each.
  const s = addSketch(partDocument("box", 20, 20, 10));
  const drawn = drawRectangle(drawRectangle(s.doc, s.id, [2, 2], [6, 6]).doc, s.id, [12, 2], [16, 6]).doc;
  const at: XY[] = [[4, 4], [14, 4]];
  // Join: the block and both posts above it, 5 tall. Cut: both squares through it. Intersect: only the two posts inside it.
  const cases: [CombineOperation, Record<string, number>][] = [
    ["join", { [BOX]: 4_000 + 2 * 16 * 5 }],
    ["cut", { [BOX]: 4_000 - 2 * 16 * 10 }],
    ["intersect", { [BOX]: 160, "piece:1": 160 }],
  ];
  for (const [operation, want] of cases) {
    const made = await several(drawn, s.id, at, 15, { operation, bodies: [BOX] });
    const b = await built(made.doc);
    isBuilt(b.results[made.id]);
    const got = Object.fromEntries(Object.entries(b.bodies).map(([id, x]) => [id.replace(`body:${made.id}/`, ""), x.volume]));
    assert.deepEqual(Object.keys(got).sort(), Object.keys(want).sort(), operation);
    for (const [id, v] of Object.entries(want)) near(got[id], v, `${operation} ${id}`);
    // The design saved with its pieces numbered opens again as it was, and builds the same.
    assert.deepEqual(readDesignDocument(JSON.parse(JSON.stringify(b.numbered))), b.numbered);
    assert.deepEqual((await built(b.numbered)).bodies, b.bodies);
  }
});

test("hand-worked: profiles that touch, and ones from two sketches that overlap, cut their shared shape once", async () => {
  // On a 20 × 20 × 10 block: squares 2..6 and 6..10 (y 2..6) sharing x = 6, and from a second sketch 4..8 (y 4..12) over both.
  const s = addSketch(partDocument("box", 20, 20, 10));
  const one = drawRectangle(drawRectangle(s.doc, s.id, [2, 2], [6, 6]).doc, s.id, [6, 2], [10, 6]).doc;
  const t = addSketch(one);
  const doc = drawRectangle(t.doc, t.id, [4, 4], [8, 12]).doc;
  const [a, b] = await regionsAt(doc, s.id, [[4, 4], [8, 4]]);
  const made = extrudeSketch(doc, s.id, 3, false, a, { operation: "cut", bodies: [BOX] }, [{ sketch: s.id, region: b }, { sketch: t.id }]);
  const f = made.doc.timeline.features.find((x) => x.id === made.id)!;
  assert.deepEqual(f.dependsOn, [s.id, t.id, "feature-1"]);
  assert.deepEqual(f.provenance.from.map((x) => x.label), ["Sketch 1", "Sketch 2", "Box 1"]);
  assert.match(f.intent.summary, /Extrude Sketch 1 and 2 more profiles by 3 mm, cut from Box 1/);
  const r = await built(made.doc);
  isBuilt(r.results[made.id]);
  // 8 · 4 = 32 and 4 · 8 = 32, less the 4 · 2 = 8 they share: 56 mm², 3 deep.
  near(r.bodies[BOX].volume, 4_000 - 56 * 3);
  assert.equal(Object.keys(r.bodies).length, 1);
});

test("hand-worked: two bodies, a hole in each: nothing is said to miss; each keeps its id", async () => {
  // Blocks 10 × 10 × 10 at x 0 and x 20, one 4 × 4 square over each, 6 deep: 96 mm³ out of each.
  const two = insertPreset(partDocument("box", 10, 10, 10), "box", 10, 10, 10);
  const other = `body:${two.id}`;
  const moved = insertMove(two.doc, [other], { ...NO_MOVE, x: 20 }).doc;
  const s = addSketch(moved);
  const drawn = drawRectangle(drawRectangle(s.doc, s.id, [2, 2], [6, 6]).doc, s.id, [22, 2], [26, 6]).doc;
  const at: XY[] = [[4, 4], [24, 4]];
  const cut = await several(drawn, s.id, at, 6, { operation: "cut", bodies: [BOX, other] });
  const c = await built(cut.doc);
  isBuilt(c.results[cut.id]);
  near(c.bodies[BOX].volume, 904);
  near(c.bodies[other].volume, 904);
  assert.ok(!("misses" in c.results[cut.id]), JSON.stringify(c.results[cut.id]));
  // Intersect keeps the 96 of each, each its own body.
  const both = await several(drawn, s.id, at, 6, { operation: "intersect", bodies: [BOX, other] });
  const i = await built(both.doc);
  isBuilt(i.results[both.id]);
  assert.deepEqual(Object.keys(i.bodies).sort(), [BOX, other].sort());
  near(i.bodies[BOX].volume, 96);
  near(i.bodies[other].volume, 96);
  // Join puts a post on each and leaves them two bodies: 6 mm inside, so 9 tall adds nothing below 10 and 15 tall adds 5 · 16.
  const join = await several(drawn, s.id, at, 15, { operation: "join", bodies: [BOX, other] });
  const j = await built(join.doc);
  isBuilt(j.results[join.id]);
  assert.deepEqual(Object.keys(j.bodies).sort(), [BOX, other].sort());
  near(j.bodies[BOX].volume, 1_080);
  near(j.bodies[other].volume, 1_080);
  assert.ok(!("misses" in j.results[join.id]), JSON.stringify(j.results[join.id]));
});

/** The question OK would ask about extrude `id` of `doc`, or null for none, and its row's warning. */
async function asked(doc: DesignDocument, id: string, op: "cut" | "join") {
  const c = await checkedItem(kernel, doc, id);
  assert.equal(c.refused, null);
  const r = (await built(doc)).results[id];
  const row = r.status === "built" ? r.misses?.message : undefined;
  const f = doc.timeline.features.find((x) => x.id === id)!;
  const picked = f.intent.parameters.bodies as string[];
  const cuts = picked.filter((b) => !c.misses.some((m) => m.target === b));
  return { row, ask: c.misses.length === 0 ? null : askWords(op, c.misses, bodyNamer(doc, (b) => b), { kind: "extrude", label: f.provenance.self.label, own: `body:${id}`, cuts }) };
}

test("a shape that reaches no body is said, not passed over; all of them missing reads as one profile's does", async () => {
  // A 20 × 20 × 10 block, a square over it and two beside it (x 30 and x 40).
  const s = addSketch(partDocument("box", 20, 20, 10));
  let doc = s.doc;
  for (const x of [2, 30, 40]) doc = drawRectangle(doc, s.id, [x, 2], [x + 4, 6]).doc;
  const over: XY = [4, 4], beside: XY = [32, 4], far: XY = [42, 4];
  const make = async (at: XY[], operation: "cut" | "join", mm = 15) => {
    const made = await several(doc, s.id, at, mm, { operation, bodies: [BOX] });
    return { made, ...(await asked(made.doc, made.id, operation)) };
  };
  const one = await make([over, beside], "cut");
  assert.equal(one.row, "One of Extrude 1's shapes reaches no body, so it cuts nothing");
  assert.deepEqual(one.ask, { heading: "One shape cuts nothing", words: "One of Extrude 1's shapes doesn't reach a body, so it cuts nothing. Cut the rest anyway, or cancel and change it?", go: "Cut the rest" });
  // The one over it is cut all the same: 16 · 10 out.
  near((await built(one.made.doc)).bodies[BOX].volume, 4_000 - 160);
  const two = await make([over, beside, far], "cut");
  assert.equal(two.ask!.words, "2 of Extrude 1's shapes don't reach a body, so they cut nothing. Cut the rest anyway, or cancel and change it?");
  const joined = await make([over, beside], "join");
  assert.equal(joined.row, "One of Extrude 1's shapes reaches no body, so it stays a separate piece");
  assert.equal(joined.ask!.go, "Join the rest");
  // It stays the extrude's own body: 16 · 15.
  near((await built(joined.made.doc)).bodies[`body:${joined.made.id}`].volume, 240);

  // None reaches: the same words as one profile's.
  for (const operation of ["cut", "join"] as const) {
    const none = await make([beside, far], operation);
    const alone = await make([beside], operation);
    assert.equal(none.row, alone.row);
    assert.deepEqual(none.ask, alone.ask);
    assert.match(none.row!, /doesn't reach Body 1/);
  }
  // Two posts wholly inside the block, flush with its bottom, as someone gets with the arrow the wrong way.
  const inside = drawRectangle(doc, s.id, [10, 2], [14, 6]).doc;
  const made = await several(inside, s.id, [over, [12, 4]], 5, { operation: "join", bodies: [BOX] });
  const said = await asked(made.doc, made.id, "join");
  assert.equal(said.row, "Extrude 1 adds nothing: it lies wholly inside Body 1");
});

test("a Join reaching one of two bodies says which, whichever shape reaches it", async () => {
  const two = insertPreset(partDocument("box", 10, 10, 10), "box", 10, 10, 10);
  const other = `body:${two.id}`;
  const s = addSketch(insertMove(two.doc, [other], { ...NO_MOVE, x: 50 }).doc);
  const drawn = drawRectangle(drawRectangle(s.doc, s.id, [2, 2], [4, 4]).doc, s.id, [6, 6], [8, 8]).doc;
  const made = await several(drawn, s.id, [[3, 3], [7, 7]], 15, { operation: "join", bodies: [BOX, other] });
  const n = bodyNumbers(made.doc);
  assert.equal((await asked(made.doc, made.id, "join")).row, `Extrude 1 joins Body ${n.get(BOX)} but doesn't reach Body ${n.get(other)}`);
});

test("hand-worked: two slots right through cut a bar in three; the pieces keep their numbers", async () => {
  // A 30 × 10 × 10 bar, slots x 8..10 and x 20..22 right across: 8, 10 and 8 long, 100 mm² each.
  const s = addSketch(partDocument("box", 30, 10, 10));
  const drawn = drawRectangle(drawRectangle(s.doc, s.id, [8, -1], [10, 11]).doc, s.id, [20, -1], [22, 11]).doc;
  const cut = await several(drawn, s.id, [[9, 5], [21, 5]], 20, { operation: "cut", bodies: [BOX] });
  const b = await built(cut.doc);
  isBuilt(b.results[cut.id]);
  assert.deepEqual(Object.values(b.bodies).map((x) => Math.round(x.volume * 1e6) / 1e6).sort((x, y) => x - y), [800, 800, 1_000]);
  const where = (x: Awaited<ReturnType<typeof built>>) => Object.fromEntries(Object.entries(x.bodies).map(([id, v]) => [id, v.bounds[0][0]]));
  // Shorter and longer again: each piece where it was.
  const longer = await built(changePreset(b.numbered, "feature-1", "box", 40, 10, 10));
  assert.deepEqual(where(longer), where(b));
  assert.ok(!("pieces" in longer.results[cut.id]), JSON.stringify(longer.results[cut.id]));
});

test("hand-worked: a shape that takes all of one half of a body an earlier edit cut in two did its work: nothing is said", async () => {
  // A 30 × 10 × 10 bar with a slot x 10..20 right across, 5 deep; then one Cut of the end x 19..31 and of a 4 × 4 hole.
  const s = addSketch(partDocument("box", 30, 10, 10));
  const slot = await several(drawRectangle(s.doc, s.id, [10, -1], [20, 11]).doc, s.id, [[15, 5]], 5, { operation: "cut", bodies: [BOX] });
  const t = addSketch(slot.doc);
  const drawn = drawRectangle(drawRectangle(t.doc, t.id, [19, -1], [31, 11]).doc, t.id, [2, 2], [6, 6]).doc;
  const cut = await several(drawn, t.id, [[25, 5], [4, 4]], 15, { operation: "cut", bodies: [BOX] });
  const before = await built(cut.doc);
  // 0..10 whole and 10..19 half high, less the hole.
  near(before.bodies[BOX].volume, 1_000 + 450 - 160);
  // The slot right through: the bar is 0..10 and 20..30, and the second half goes whole.
  const b = await built(setExtrudeDistance(before.numbered, 10, slot.id));
  const r = b.results[cut.id];
  isBuilt(r);
  assert.deepEqual(Object.values(b.bodies).map((x) => Math.round(x.volume)), [840]);
  assert.ok(r.status === "built" && r.misses === undefined, JSON.stringify(r));
});

test("what must not change: the sketch deleted, the cuts stay; the sketch off, the Cut is off with it", async () => {
  const p = plate();
  const cut = await several(p.doc, p.sketch, p.holes, -4, { operation: "cut", bodies: [BOX] });
  const want = 24_000 - 4 * HOLE * 4;
  const gone = await settleKept(kernel, cut.doc, deleteItem(cut.doc, p.sketch));
  assert.deepEqual(Object.keys(gone.kept ?? {}).sort(), [cut.id, ...[1, 2, 3].map((k) => `${cut.id}/profile:${k}`)]);
  assert.deepEqual(readDesignDocument(JSON.parse(JSON.stringify(gone))), gone);
  const b = await built(gone);
  isBuilt(b.results[cut.id]);
  near(b.bodies[BOX].volume, want);
  const off = await built(suppressItem(cut.doc, p.sketch, true));
  assert.equal(off.results[cut.id].status, "greyed");
  near(off.bodies[BOX].volume, 24_000);
});

test("Edit feature: a new body of two profiles made a Cut and back, its pieces going with it", async () => {
  const s = addSketch(partDocument("box", 20, 20, 10));
  const drawn = drawRectangle(drawRectangle(s.doc, s.id, [2, -1], [4, 21]).doc, s.id, [10, -1], [12, 21]).doc;
  const as = await several(drawn, s.id, [[3, 10], [11, 10]], 15, null);
  const first = await built(as.doc);
  assert.equal(Object.keys(first.bodies).length, 3);
  const cut = setExtrudeOperation(first.numbered, as.id, { operation: "cut", bodies: [BOX] });
  assert.deepEqual(cut.bodies!.map((b) => b.id), [BOX], "the two bodies it made are no bodies now");
  const c = await built(cut);
  isBuilt(c.results[as.id]);
  // Slots 2 wide right across: 2, 6 and 8 long left of 20 · 20 · 10. No piece is taken for one of the bodies it made before.
  assert.deepEqual(Object.values(c.bodies).map((x) => Math.round(x.volume)).sort((x, y) => x - y), [400, 1_200, 1_600]);
  assert.ok(!("pieces" in c.results[as.id]), JSON.stringify(c.results[as.id]));
  assert.deepEqual(readDesignDocument(JSON.parse(JSON.stringify(c.numbered))), c.numbered);
  const back = setExtrudeOperation(c.numbered, as.id, null);
  const n = await built(back);
  isBuilt(n.results[as.id]);
  assert.ok(!("pieces" in n.results[as.id]), JSON.stringify(n.results[as.id]));
  assert.deepEqual(n.bodies, first.bodies);
  // A later item on the second of the bodies it made: the change is refused, naming it.
  const held = insertMove(first.numbered, [`body:${as.id}/piece:1`], { ...NO_MOVE, z: 30 }).doc;
  assert.throws(() => setExtrudeOperation(held, as.id, { operation: "cut", bodies: [BOX] }), /Move 1 uses Body 3, which Extrude 1 would no longer make/);
});

test("the data: version 36 holds several profiles with an operation, older versions never", async () => {
  const p = plate();
  const { doc } = await several(p.doc, p.sketch, p.holes, -4, { operation: "cut", bodies: [BOX] });
  assert.equal(doc.version, 38);
  assert.deepEqual(readDesignDocument(JSON.parse(JSON.stringify(doc))), doc);
  assert.throws(() => readDesignDocument({ ...JSON.parse(JSON.stringify(doc)), version: 35 }), /says version 35 but has an extrude of several profiles that joins, cuts or intersects, which version 36 brought/);
  // One profile, or several as a new body, in version 35 data opens as it is.
  for (const fine of [await several(p.doc, p.sketch, p.holes, -4, null), await several(p.doc, p.sketch, p.holes.slice(0, 1), -4, { operation: "cut", bodies: [BOX] })])
    // Its sketch on a face is marked as drawn before version 38.
    assert.deepEqual(readDesignDocument({ ...JSON.parse(JSON.stringify(fine.doc)), version: 35 }), { ...fine.doc, sketches: fine.doc.sketches.map((s) => (s.face ? { ...s, face: { ...s.face, sided: true } } : s)) });
  const broken = (change: (f: { dependsOn: string[] }) => void) => {
    const d = JSON.parse(JSON.stringify(doc));
    change(d.timeline.features[2]);
    return () => readDesignDocument(d);
  };
  assert.throws(broken((f) => f.dependsOn.pop()), /must depend on its sketch, then exactly on the items/);
  assert.throws(broken((f) => f.dependsOn.reverse()), /must depend on its sketch, then exactly on the items/);
});

test("broken version 35 data is refused in the words broken version 36 data is, whatever is broken", async () => {
  const p = plate();
  const { doc } = await several(p.doc, p.sketch, p.holes, -4, null);
  type Broken = { timeline: { features: { intent: { type: string; parameters: Record<string, unknown> } }[] } };
  const said = (version: number, change: (d: Broken) => void) => {
    const d = { ...JSON.parse(JSON.stringify(doc)), version };
    change(d);
    try {
      readDesignDocument(d);
    } catch (e) {
      return (e as Error).message;
    }
    return "read";
  };
  const changes: ((d: Broken) => void)[] = [
    (d) => delete (d as Partial<Broken>).timeline,
    (d) => ((d as { timeline: unknown }).timeline = null),
    (d) => ((d.timeline as { features: unknown }).features = { 0: d.timeline.features[2] }),
    (d) => ((d.timeline.features as unknown[])[2] = null),
    (d) => ((d.timeline.features[2] as { intent: unknown }).intent = null),
    (d) => ((d.timeline.features[2].intent as { parameters: unknown }).parameters = null),
    // Both fields on an item that is no extrude: that item's own fault.
    (d) => Object.assign(d.timeline.features[0].intent.parameters, { more: [], operation: "cut" }),
    (d) => Object.assign(d.timeline.features[1].intent.parameters, { more: [], operation: "cut" }),
    // An operation alone, with no bodies.
    (d) => ((d.timeline.features[2].intent.parameters = { ...d.timeline.features[2].intent.parameters, operation: "cut" }), delete d.timeline.features[2].intent.parameters.more),
  ];
  for (const [i, change] of changes.entries()) assert.equal(said(35, change), said(36, change), `change ${i}`);
  assert.match(said(35, (d) => Object.assign(d.timeline.features[2].intent.parameters, { operation: "cut" })), /which version 36 brought/);
});

test("a body left with nothing is said by its name, and changes nothing", async () => {
  // Squares side by side over all of a 20 × 20 × 10 block.
  const s = addSketch(partDocument("box", 20, 20, 10));
  const drawn = drawRectangle(drawRectangle(s.doc, s.id, [-1, -1], [10, 21]).doc, s.id, [10, -1], [21, 21]).doc;
  const made = await several(drawn, s.id, [[4.5, 10], [15.5, 10]], 15, { operation: "cut", bodies: [BOX] });
  const b = await built(made.doc);
  const r = b.results[made.id];
  assert.equal(r.status, "failed");
  assert.ok(r.status === "failed" && !/body:|#part/.test(r.message), JSON.stringify(r));
  near(b.bodies[BOX].volume, 4_000);
  assert.deepEqual(Object.keys(b.bodies), [BOX]);
});

// The model: a grid of unit cubes. Every block, square and distance is a whole number of millimetres.
type Cells = Set<string>;
const cells = (lo: number[], hi: number[]): Cells => {
  const out: Cells = new Set();
  for (let x = lo[0]; x < hi[0]; x++) for (let y = lo[1]; y < hi[1]; y++) for (let z = lo[2]; z < hi[2]; z++) out.add(`${x},${y},${z}`);
  return out;
};
/** The sizes of the lumps the cubes make, joined through shared sides, smallest first. */
function lumps(all: Cells): number[] {
  const left = new Set(all);
  const sizes: number[] = [];
  for (const start of all) {
    if (!left.delete(start)) continue;
    const queue = [start];
    for (let c = queue.pop(), n = 1; ; c = queue.pop(), n++) {
      if (c === undefined) { sizes.push(n - 1); break; }
      const [x, y, z] = c.split(",").map(Number);
      for (const next of [[x + 1, y, z], [x - 1, y, z], [x, y + 1, z], [x, y - 1, z], [x, y, z + 1], [x, y, z - 1]].map(String)) if (left.delete(next)) queue.push(next);
    }
  }
  return sizes.sort((a, b) => a - b);
}

test("random: squares joined to, cut from and kept in blocks have the volumes and pieces counted in unit cubes", async () => {
  const counts = { built: 0, failed: 0, parts: 0 };
  for (let seed = 1; seed <= 120; seed++) {
    const rng = seeded(BigInt(seed));
    const pick = (lo: number, hi: number) => lo + Math.floor(rng.next() * (hi - lo + 1));
    // One or two blocks standing apart, their bottoms at z −3 so the sketch's plane z = 0 runs through them.
    const size = [pick(6, 12), pick(6, 12), pick(5, 9)];
    let doc = partDocument("box", size[0], size[1], size[2]);
    const solids = [{ id: BOX, cells: cells([0, 0, -3], [size[0], size[1], size[2] - 3]) }];
    doc = insertMove(doc, [BOX], { ...NO_MOVE, z: -3 }).doc;
    if (rng.next() < 0.5) {
      const b = insertPreset(doc, "box", 6, 8, 6);
      const x = size[0] + 3;
      doc = insertMove(b.doc, [`body:${b.id}`], { ...NO_MOVE, x, z: -3 }).doc;
      solids.push({ id: `body:${b.id}`, cells: cells([x, 0, -3], [x + 6, 8, 3]) });
    }
    // Two to four squares, each in a sketch of its own, so they may overlap, touch or stand apart.
    const rects: Rect[] = Array.from({ length: pick(2, 4) }, () => {
      const [x, y] = [pick(-3, 18), pick(-3, 9)];
      return [[x, y], [x + pick(1, 6), y + pick(1, 6)]];
    });
    const sketches = rects.map(([a, c]) => {
      const s = addSketch(doc);
      doc = drawRectangle(s.doc, s.id, a, c).doc;
      return s.id;
    });
    const mm = pick(1, 8) * (rng.next() < 0.4 ? -1 : 1);
    const operation = (["join", "cut", "intersect"] as const)[pick(0, 2)];
    const made = extrudeSketch(doc, sketches[0], Math.abs(mm), mm < 0, undefined, { operation, bodies: solids.map((x) => x.id) }, sketches.slice(1).map((sketch) => ({ sketch })));
    const tool: Cells = new Set(rects.flatMap(([a, c]) => [...cells([a[0], a[1], Math.min(0, mm)], [c[0], c[1], Math.max(0, mm)])]));
    counts.parts += lumps(tool).length > 1 ? 1 : 0;
    const want = operation === "join"
      ? lumps(new Set([...tool, ...solids.flatMap((x) => [...x.cells])]))
      : solids.flatMap((x) => lumps(new Set([...x.cells].filter((c) => tool.has(c) === (operation === "intersect"))))).sort((a, b) => a - b);
    const emptied = operation !== "join" && solids.some((x) => ![...x.cells].some((c) => tool.has(c) === (operation === "intersect")));
    const b = await built(made.doc);
    const r = b.results[made.id];
    const what = `seed ${seed}: ${operation} ${JSON.stringify(rects)} by ${mm}, blocks ${JSON.stringify(size)} and ${solids.length - 1} more`;
    const got = Object.values(b.bodies).map((x) => x.volume).sort((p, q) => p - q);
    if (r.status === "failed") {
      // Only for a body with nothing left, or one that would touch itself along an edge or at a corner, which has no solid: all or none.
      assert.ok(emptied || /touch|edge|corner/i.test(r.message), `${what}: ${r.message}`);
      counts.failed++;
      got.forEach((v, i) => near(v, solids.map((x) => x.cells.size).sort((p, q) => p - q)[i], what));
      continue;
    }
    counts.built++;
    assert.ok(!emptied, `${what}: built, but a body has nothing left`);
    assert.equal(got.length, want.length, `${what}: ${got} for ${want}`);
    got.forEach((v, i) => near(v, want[i], what));
    // Again from the saved file with its pieces numbered: the same bodies under the same ids.
    const again = await built(readDesignDocument(JSON.parse(JSON.stringify(b.numbered))));
    assert.deepEqual(again.bodies, b.bodies, what);
  }
  // Enough of each to mean something.
  assert.ok(counts.built >= 60 && counts.parts >= 60, JSON.stringify(counts));
  console.log(`# ${JSON.stringify(counts)}`);
});

test("a distance changed on a Cut of several goes to all of them", async () => {
  const p = plate();
  const cut = await several(p.doc, p.sketch, p.holes, -4, { operation: "cut", bodies: [BOX] });
  const b = await built(setExtrudeDistance(cut.doc, 7, cut.id));
  near(b.bodies[BOX].volume, 24_000 - 4 * HOLE * 7);
});
