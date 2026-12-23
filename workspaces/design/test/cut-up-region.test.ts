// Bug-reports #75 M2-1: an extrude of one region of its sketch silently became only the region's middle when something
// was drawn evenly about its middle. The region cut up is gone, but its middle has the same centroid and shares curves
// with it, which was taken for "a side drawn again". The same shape has the same area too, so now it must; else the
// extrude keeps its last shape and says so, as it always did for a cut that is not even.
//
// By hand: a plate 60 × 40 extruded 10 is 24 000 mm³. Lines at x 20 and x 40 leave a middle strip 20 × 40 whose
// centroid (30, 20) is the plate's: 8 000 mm³ was the wrong answer. A circle of radius 25 about (30, 20) passes the
// plate's top and bottom (25 > 20) and leaves a middle bounded by both.
import { test } from "node:test";
import assert from "node:assert/strict";
import { seeded } from "../../../packages/testing/src/index.ts";
import { nodeKernel } from "../../../packages/testing/src/node-kernel.ts";
import { keptOf, partDocument, type DesignDocument } from "../src/document.ts";
import { extrudeSketch } from "../src/extrude.ts";
import { BodyCache, rebuildTimeline, regionOf, settleKept } from "../src/rebuild.ts";
import { REDRAWN_CENTROID, regionAfter, regionRef, sketchRegions, type RegionList, type RegionRef } from "../src/regions.ts";
import { addSketch, drawCircle, drawLine, drawRectangle } from "../src/sketch.ts";
import { deleteCurves } from "../src/sketch-select.ts";
import type { SketchRegion } from "@fission/core";

const kernel = nodeKernel();
const itemOf = (d: DesignDocument, id: string) => d.timeline.features.find((f) => f.id === id)!;
const LOST = /no longer has the region this extrude uses/;

async function built(doc: DesignDocument, id: string): Promise<{ volume: number; warning: string }> {
  const cache = new BodyCache(kernel);
  try {
    const build = await rebuildTimeline(doc, cache, kernel);
    const r = build.results[id];
    assert.equal(r.status, "built");
    return { volume: (await cache.view(build.bodies[`body:${id}`].handle)).volume, warning: (r.status === "built" && r.warning?.message) || "" };
  } finally {
    await cache.close();
  }
}
const near = (v: number, want: number, what = "") => assert.ok(Math.abs(v - want) <= 1e-6 * want, `${what}: ${v}, not ${want}`);

/** A plate w × h from (0, 0) with a circle beside it, its own region extruded 10 mm. */
async function plate(w = 60, h = 40) {
  const s = addSketch(partDocument("box", 4, 3, 2));
  const r = drawRectangle(s.doc, s.id, [0, 0], [w, h]);
  const drawn = drawCircle(r.doc, s.id, [w + 40, h / 2], 5).doc;
  const g = await sketchRegions(kernel, drawn.sketches[0]);
  const region = g.regions.reduce((a, b) => (b.area > a.area ? b : a));
  const e = extrudeSketch(drawn, s.id, 10, false, regionRef(region, g.ids));
  return { doc: e.doc, sketch: s.id, id: e.id, sides: r.ids };
}

test("hand-worked: a plate cut up evenly about its middle, by a circle, two lines at once or one after the other, keeps its shape and says so", async () => {
  const { doc, sketch, id } = await plate();
  near((await built(doc, id)).volume, 24000, "as drawn");
  const line = (d: DesignDocument, x: number) => drawLine(d, sketch, [x, -10], [x, 50]).doc;
  const cuts: [string, DesignDocument[]][] = [
    ["a circle", [drawCircle(doc, sketch, [30, 20], 25).doc]],
    ["two lines", [line(line(doc, 20), 40)]],
    ["one line, then the other", [line(doc, 20), line(line(doc, 20), 40)]],
  ];
  for (const [what, edits] of cuts) {
    let at = doc;
    for (const next of edits) {
      // Each edit is made on the design as it was settled after the one before.
      at = await settleKept(kernel, at, { ...at, sketches: next.sketches, nextId: next.nextId });
      const b = await built(at, id);
      near(b.volume, 24000, what);
      assert.match(b.warning, LOST, what);
      assert.ok(keptOf(at, itemOf(at, id)), what);
    }
    // The cuts taken away: the plate is the sketch's own region again.
    const back = await settleKept(kernel, at, deleteCurves(at, sketch, at.sketches[0].curves.slice(doc.sketches[0].curves.length).map((c) => c.id)));
    assert.equal(back.kept, undefined, what);
    assert.deepEqual(await built(back, id), { volume: (await built(doc, id)).volume, warning: "" }, what);
  }
});

test("a side taken away and drawn again between the same corners is still found, in one edit or two", async () => {
  const { doc, sketch, id, sides } = await plate();
  for (const k of [0, 1, 2, 3]) {
    const s = doc.sketches[0];
    const c = s.curves.find((q) => q.id === sides[k])!;
    assert.ok(c.kind === "line");
    const at = (p: string): [number, number] => {
      const q = s.points.find((x) => x.id === p)!;
      return [q.x, q.y];
    };
    const open = deleteCurves(doc, sketch, [sides[k]]);
    const again = (d: DesignDocument) => drawLine(d, sketch, at(c.start), at(c.end)).doc;
    const once = await settleKept(kernel, doc, again(open));
    const lost = await settleKept(kernel, doc, open);
    assert.match((await built(lost, id)).warning, LOST);
    for (const next of [once, await settleKept(kernel, lost, again(lost))]) {
      assert.equal(next.kept, undefined, `side ${k}`);
      assert.deepEqual(await built(next, id), { volume: (await built(doc, id)).volume, warning: "" });
      assert.ok(regionOf(itemOf(next, id))!.outer.some((p) => p.curve === next.sketches[0].curves.at(-1)!.id), "it names the new side");
    }
  }
});

test("the same shape is the same area: 0.9 of the most a side drawn again may change it is taken, 1.1 is not", async () => {
  // A 100 × 100 square: its outside, 400 long, moved by REDRAWN_CENTROID changes the area by 400 × REDRAWN_CENTROID.
  const ids = { line: ["a", "b", "c", "d", "e"], circle: [], arc: [] };
  const loop = (first: number): SketchRegion => ({ outer: [first, 1, 2, 3].map((index) => ({ curve: "line", index, reversed: false })), holes: [], centroid: [50, 50], area: 10000, extrudes: true }) as unknown as SketchRegion;
  const old: RegionList = { regions: [loop(0)], ids };
  const ref: RegionRef = regionRef(old.regions[0], ids);
  for (const sign of [1, -1]) {
    for (const [part, found] of [[0.9, true], [1.1, false]] as const) {
      const now: RegionList = { regions: [{ ...loop(4), area: 10000 + sign * part * 400 * REDRAWN_CENTROID }], ids };
      assert.equal((await regionAfter(now, ref, async () => old)) !== undefined, found, `${sign * part}`);
      // What it was isn't known: as before, its place and a curve of its own are all there is to go by.
      assert.ok(await regionAfter(now, ref, async () => undefined));
      // Two had its name before: the one where it was is the one to be like, not the first listed.
      const two: RegionList = { regions: [{ ...loop(0), area: 5000, centroid: [90, 90] }, ...old.regions], ids };
      assert.equal((await regionAfter(now, ref, async () => two)) !== undefined, found, `${sign * part}, of two`);
    }
  }
});

test("seeded: anything drawn about a plate's middle either leaves the plate its size or keeps its last shape and says so", async () => {
  const { next: random } = seeded(7501n);
  let cut = 0;
  let whole = 0;
  for (let n = 0; n < 60; n++) {
    const [w, h] = [20 + Math.round(random() * 60), 20 + Math.round(random() * 60)];
    const { doc, sketch, id } = await plate(w, h);
    const [x, y] = [w / 2, h / 2];
    const by = random() * 0.45;
    const kind = Math.floor(random() * 4);
    let next = doc;
    if (kind === 0) next = drawCircle(doc, sketch, [x, y], Math.min(w, h) * (0.52 + random() * 0.35)).doc;
    else if (kind === 1) for (const s of [-1, 1]) next = drawLine(next, sketch, [x + s * by * w, -5], [x + s * by * w, h + 5]).doc;
    else if (kind === 2) for (const s of [-1, 1]) next = drawLine(next, sketch, [-5, y + s * by * h], [w + 5, y + s * by * h]).doc;
    else for (const s of [-1, 1]) next = drawCircle(next, sketch, [x + s * w / 2, y], h * by + 1).doc;
    const got = await settleKept(kernel, doc, next);
    const b = await built(got, id);
    near(b.volume, w * h * 10, `${n}, kind ${kind}, ${w} × ${h}`);
    // Not cut (a circle inside it is a hole's outline, the plate less it is another region): said, or nothing changed.
    if (keptOf(got, itemOf(got, id))) {
      assert.match(b.warning, LOST);
      cut++;
    } else whole++;
  }
  assert.ok(cut > 40, `${cut} cut, ${whole} whole`);
});
