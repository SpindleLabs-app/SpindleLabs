// Bug-reports #61 L4-2: an extrude of one region of its sketch jumped to the region beside it when an edit took its own
// away. Two overlapping circles make two crescents with the same two curves round them, each the other's loop turned
// over, so a curve drawn across the crescent extruded left only the other one to find, and it was taken with no warning.
// Now the extrude keeps its last shape and says so. A region really turned over by a drag (a corner taken through the
// far side) is still followed.
//
// By hand, circles A (0, 0) r 20 and B (25, 0) r 15: they cross where x = (25² + 20² − 15²) / 50 = 16, y = ±12. The
// lens is the two circular segments, r² (φ − sin 2φ / 2) each, φ its half angle: cos φA = 16/20, cos φB = 9/15. The left
// crescent is πA² less the lens, x −20..16; the right one πB² less it, x 16's far side to 40 and round to 0..40.
import { test } from "node:test";
import assert from "node:assert/strict";
import { nodeKernel } from "../../../packages/testing/src/node-kernel.ts";
import { keptOf, partDocument, readDesignDocument, type DesignDocument } from "../src/document.ts";
import { extrudeSketch } from "../src/extrude.ts";
import { BodyCache, rebuildTimeline, regionOf, settleKept } from "../src/rebuild.ts";
import { findRegion, regionAfter, regionName, regionRef, sketchRegions, type RegionList, type RegionRef } from "../src/regions.ts";
import { addSketch, drawCircle, drawLine, movePoint } from "../src/sketch.ts";
import { deleteCurves } from "../src/sketch-select.ts";
import type { SketchRegion } from "@fission/core";

const kernel = nodeKernel();
const segment = (r: number, cos: number) => r * r * (Math.acos(cos) - Math.sin(2 * Math.acos(cos)) / 2);
const LENS = segment(20, 16 / 20) + segment(15, 9 / 15);
const LEFT = Math.PI * 400 - LENS;

const itemOf = (d: DesignDocument, id: string) => d.timeline.features.find((f) => f.id === id)!;

/** The extrude's volume by its rebuild, and its warning. */
async function built(doc: DesignDocument, id: string): Promise<{ volume: number; warning: string | null }> {
  const cache = new BodyCache(kernel);
  try {
    const build = await rebuildTimeline(doc, cache, kernel);
    const r = build.results[id];
    assert.equal(r.status, "built");
    return { volume: (await cache.view(build.bodies[`body:${id}`].handle)).volume, warning: (r.status === "built" && r.warning?.message) || null };
  } finally {
    await cache.close();
  }
}

/** Circles A and B, and the region whose centroid is where `pick` says, extruded 10 mm. */
async function crescents(pick: (c: readonly number[]) => boolean) {
  const s = addSketch(partDocument("box", 4, 3, 2));
  const a = drawCircle(s.doc, s.id, [0, 0], 20);
  const b = drawCircle(a.doc, s.id, [25, 0], 15);
  const g = await sketchRegions(kernel, b.doc.sketches[0]);
  assert.equal(g.regions.length, 3, "two crescents and the lens");
  const region = g.regions.find((r) => pick(r.centroid))!;
  const e = extrudeSketch(b.doc, s.id, 10, false, regionRef(region, g.ids));
  return { doc: e.doc, sketch: s.id, id: e.id };
}

test("hand-worked: a circle or a line drawn across the crescent extruded: it keeps its last shape and says so; drawn elsewhere, nothing changes; taken away again, it is found", async () => {
  const { doc, sketch, id } = await crescents((c) => c[0] < 0);
  const near = (v: number) => assert.ok(Math.abs(v - LEFT * 10) < 1e-6 * LEFT * 10, `${v}, not the left crescent's ${LEFT * 10}`);
  near((await built(doc, id)).volume);
  const line = drawLine(doc, sketch, [-10, -30], [-10, 30]);
  for (const [what, next] of [["circle", drawCircle(doc, sketch, [-20, 0], 5).doc], ["line", line.doc]] as const) {
    const after = await settleKept(kernel, doc, next);
    assert.ok(keptOf(after, itemOf(after, id)), what);
    const b = await built(after, id);
    near(b.volume);
    assert.match(b.warning ?? "", /no longer has the region this extrude uses/, what);
    // Another edit while it is lost, not touching the crescents: still its own last shape, never the other crescent.
    const more = await settleKept(kernel, after, drawCircle(after, sketch, [0, 60], 5).doc);
    near((await built(more, id)).volume);
    assert.deepEqual(keptOf(more, itemOf(more, id)), keptOf(after, itemOf(after, id)));
  }
  const beside = await settleKept(kernel, doc, drawCircle(doc, sketch, [0, 60], 5).doc);
  assert.equal(beside.kept, undefined);
  near((await built(beside, id)).volume);
  const lost = await settleKept(kernel, doc, line.doc);
  const back = await settleKept(kernel, lost, deleteCurves(lost, sketch, [lost.sketches[0].curves.at(-1)!.id]));
  assert.equal(back.kept, undefined, "the line gone, the crescent is the sketch's again");
  assert.deepEqual(regionOf(itemOf(back, id)), regionOf(itemOf(doc, id)));
});

test("hand-worked: a line through both centres makes loops not of whole circles alone: the half crescent beside is known from the sketch before, and from the shape kept, edit after edit", async () => {
  // The left crescent's upper half has the line, B's inside and A round it; the right crescent's lower half has the
  // same three turned over. A line at x -10 cuts the first one in two and leaves the second whole.
  const s = addSketch(partDocument("box", 4, 3, 2));
  const circles = drawCircle(drawCircle(s.doc, s.id, [0, 0], 20).doc, s.id, [25, 0], 15).doc;
  const { doc: drawn } = drawLine(circles, s.id, [-30, 0], [50, 0]);
  const g = await sketchRegions(kernel, drawn.sketches[0]);
  assert.equal(g.regions.length, 6, "each of the three halved");
  const mine = regionRef(g.regions.find((r) => r.centroid[0] < 0 && r.centroid[1] > 0)!, g.ids);
  const e = extrudeSketch(drawn, s.id, 10, false, mine);
  const near = (b: { volume: number }, what: string) => assert.ok(Math.abs(b.volume - LEFT * 5) < 1e-6 * LEFT * 5, `${what}: ${b.volume}, not half the left crescent's ${LEFT * 5}`);
  near(await built(e.doc, e.id), "as drawn");
  const lost = await settleKept(kernel, e.doc, drawLine(e.doc, s.id, [-10, -30], [-10, 30]).doc);
  const b = await built(lost, e.id);
  near(b, "a line across it");
  assert.match(b.warning ?? "", /no longer has the region this extrude uses/);
  assert.ok(keptOf(lost, itemOf(lost, e.id)));
  let doc = lost;
  for (const y of [60, 80]) {
    doc = await settleKept(kernel, doc, drawCircle(doc, s.id, [0, y], 5).doc);
    assert.deepEqual(keptOf(doc, itemOf(doc, e.id)), keptOf(lost, itemOf(lost, e.id)), "still kept");
    near(await built(doc, e.id), "another edit after");
  }
});

test("all three regions of the two circles in one extrude, a line drawn across the left crescent: the other two are untouched, whichever was picked first, and the design opens again as it was", async () => {
  // Before: the left crescent became the right one, so the extrude held the right one twice, which the reader refuses.
  const s = addSketch(partDocument("box", 4, 3, 2));
  const circles = drawCircle(drawCircle(s.doc, s.id, [0, 0], 20).doc, s.id, [25, 0], 15).doc;
  const g = await sketchRegions(kernel, circles.sketches[0]);
  const [left, lens, right] = [...g.regions].sort((x, y) => x.centroid[0] - y.centroid[0]).map((r) => regionRef(r, g.ids));
  for (const [first, ...more] of [[left, lens, right], [lens, left, right], [right, lens, left]]) {
    const e = extrudeSketch(circles, s.id, 10, false, first, null, more.map((region) => ({ sketch: s.id, region })));
    const after = await settleKept(kernel, e.doc, drawLine(e.doc, s.id, [-10, -30], [-10, 30]).doc);
    const { region, more: rest } = itemOf(after, e.id).intent.parameters as unknown as { region: RegionRef; more: { region: RegionRef }[] };
    assert.deepEqual([region, ...rest.map((x) => x.region)].map((r) => r.centroid), [first, ...more].map((r) => r.centroid));
    assert.equal(Object.keys(after.kept ?? {}).length, 1, "the left crescent alone keeps its last shape");
    assert.deepEqual(readDesignDocument(JSON.parse(JSON.stringify(after))), after);
    // The two circles together, 10 high: both areas less the lens they share.
    const [got, want] = [(await built(after, e.id)).volume, (Math.PI * (400 + 225) - LENS) * 10];
    assert.ok(Math.abs(got - want) < 1e-6 * want, `${got}, not ${want}`);
  }
});

test("another region picked for the extrude in the same edit is taken, whatever lay beside it", async () => {
  const { doc, sketch, id } = await crescents((c) => c[0] < 0);
  const next = drawCircle(doc, sketch, [-20, 0], 5).doc;
  const g = await sketchRegions(kernel, next.sketches[0]);
  const right = regionRef(g.regions.find((r) => r.centroid[0] > 25)!, g.ids);
  const features = next.timeline.features.map((f) => (f.id === id ? { ...f, intent: { ...f.intent, parameters: { ...f.intent.parameters, region: right } } } : f));
  const after = await settleKept(kernel, doc, { ...next, timeline: { ...next.timeline, features } });
  assert.equal(after.kept, undefined);
  assert.ok(Math.abs((await built(after, id)).volume - (Math.PI * 225 - LENS) * 10) < 1e-2);
});

test("a triangle's corner dragged through its far side turns the region over, and the extrude still follows it", async () => {
  const s = addSketch(partDocument("box", 4, 3, 2));
  const a = drawLine(s.doc, s.id, [0, 0], [20, 0]);
  const [p, q] = a.doc.sketches[0].points.map((x) => x.id);
  const b = drawLine(a.doc, s.id, q, [10, 15]);
  const top = b.doc.sketches[0].points.at(-1)!.id;
  const c = drawLine(b.doc, s.id, top, p);
  const g = await sketchRegions(kernel, c.doc.sketches[0]);
  const e = extrudeSketch(c.doc, s.id, 10, false, regionRef(g.regions[0], g.ids));
  const after = await settleKept(kernel, e.doc, movePoint(e.doc, s.id, top, 10, -9));
  assert.equal(after.kept, undefined);
  const { volume, warning } = await built(after, e.id);
  assert.ok(Math.abs(volume - 20 * 9 / 2 * 10) < 1e-6, `${volume}`);
  assert.equal(warning, null);
});

const piece = (curve: string, reversed = false) => ({ curve, reversed });
/** A list of made-up regions, each its loop's lines ("a", "-b" run backwards) and centroid; the ids are lines but those in `circles`. */
function listOf(regions: [string[], [number, number]][], circles: string[] = []): RegionList & { regions: SketchRegion[] } {
  const line = ["a", "b", "c", "d", "e"].filter((x) => !circles.includes(x));
  const at = (x: string) => {
    const name = x.replace("-", "");
    return { curve: circles.includes(name) ? "circle" : "line", index: (circles.includes(name) ? circles : line).indexOf(name), reversed: x.startsWith("-") };
  };
  return { regions: regions.map(([loop, centroid]) => ({ outer: loop.map(at), centroid, holes: [], area: 1, extrudes: true }) as unknown as SketchRegion), ids: { line, arc: [], circle: circles } };
}
const refOf = (loop: string[], centroid: [number, number]): RegionRef => ({ outer: loop.map((x) => piece(x.replace("-", ""), x.startsWith("-"))), centroid });

test("hand-worked rules on made-up lists: turned over, twins of one name, drawn again beside a twin, and what is asked", async () => {
  const ref = refOf(["a", "b", "c"], [0, 0]);
  const over: [string[], [number, number]] = [["-c", "-b", "-a"], [30, 0]];
  const mine: [string[], [number, number]] = [["a", "b", "c"], [0, 0]];
  let asked = 0;
  const after = (now: RegionList, was: RegionList | undefined, r = ref) => regionAfter(now, r, async () => (asked++, was));
  const now = listOf([over]);
  assert.equal(await after(now, listOf([mine])), now.regions[0], "turned over: none had that loop before");
  assert.equal(await after(now, listOf([mine, over])), undefined, "that one was beside it before");
  assert.equal(await after(now, listOf([over])), now.regions[0], "ref wasn't there then: nothing to judge by");
  assert.equal(await after(now, undefined), now.regions[0], "not known: findRegion's answer");
  assert.equal(asked, 4);
  const circles = listOf([over], ["a", "b", "c"]);
  assert.equal(await after(circles, undefined), undefined, "whole circles alone are never turned over");
  assert.equal(asked, 4, "and nothing is asked for it");
  assert.equal(await after(listOf([over], ["a", "b"]), listOf([mine], ["a", "b"])).then((r) => r !== undefined), true, "with a line among them it may be");

  // Twins: the name twice, at (0, 0) and (30, 0). One left: whose is it?
  const twin: [string[], [number, number]] = [["b", "c", "a"], [30, 0]];
  const both = listOf([mine, twin]);
  const left = (x: number) => listOf([[["a", "b", "c"], [x, 0]]]);
  assert.equal(await after(left(29), both), undefined, "the other twin");
  const l14 = left(14);
  assert.equal(await after(l14, both), l14.regions[0], "nearer its own place: its own");
  assert.equal(await after(left(16), both), undefined, "nearer the other's");
  const two = listOf([[["a", "b", "c"], [16, 0]], [["a", "b", "c"], [46, 0]]]);
  assert.equal(await after(two, both), two.regions[0], "both still there, moved: the nearest, as before");
  const still = listOf([mine]);
  asked = 0;
  assert.equal(await after(still, both), still.regions[0]);
  assert.equal(asked, 0, "found where it was: nothing to ask");
  assert.equal(await after(listOf([]), both), undefined);

  // Its side c drawn again as d in the same place, the twin with the old name still there: its own shape, not the twin.
  const again = listOf([twin, [["a", "b", "d"], [0, 0]]]);
  assert.equal(await after(again, both), again.regions[1]);
});

test("seeded: a curve drawn never moves an extrude across a circle: 400 sketches of 2 to 4 circles", async () => {
  // The model: drawing a curve moves nothing, so a region stays inside each circle it was inside, and outside the rest.
  // A loop runs a circle forwards when the region is inside it there, backwards when outside.
  let [seed, lost, found] = [61, 0, 0];
  const r = () => ((seed = (seed * 1664525 + 1013904223) >>> 0), seed / 2 ** 32);
  for (let i = 0; i < 400; i++) {
    const s = addSketch(partDocument("box", 4, 3, 2));
    let doc = s.doc;
    const draw = (d: DesignDocument) => drawCircle(d, s.id, [Math.round(r() * 40), Math.round(r() * 40)], 5 + Math.round(r() * 15)).doc;
    for (let k = 2 + Math.floor(r() * 3); k > 0; k--) doc = draw(doc);
    const g = await sketchRegions(kernel, doc.sketches[0]);
    const ok = g.regions.filter((x) => x.extrudes);
    if (ok.length === 0) continue;
    const e = extrudeSketch(doc, s.id, 5, false, regionRef(ok[Math.floor(r() * ok.length)], g.ids));
    const inside = new Map(regionOf(itemOf(e.doc, e.id))!.outer.map((p) => [p.curve, !p.reversed]));
    const next = r() < 0.7 ? draw(e.doc) : drawLine(e.doc, s.id, [Math.round(r() * 40), -10], [Math.round(r() * 40), 50]).doc;
    const after = await settleKept(kernel, e.doc, next);
    if (keptOf(after, itemOf(after, e.id))) {
      lost++;
      continue;
    }
    found++;
    const h = await sketchRegions(kernel, after.sketches[0]);
    const now = findRegion(h.regions, h.ids, regionOf(itemOf(after, e.id))!)!;
    for (const p of regionName(now, h.ids)!) assert.equal(inside.get(p.curve) ?? !p.reversed, !p.reversed, `sketch ${i}: the extrude went to the other side of ${p.curve}`);
  }
  assert.ok(lost > 100 && found > 100, `${lost} lost, ${found} found`);
});
