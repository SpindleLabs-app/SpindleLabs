// Bug-reports #75 M2-6: an edit to an earlier item cuts a body in two, and
// each later item given the whole body works on both halves (splits.ts), as
// a Move does since SL #583: the Mirror, the Copy, the Pattern, the extrude's
// Cut, Join and Intersect and the Combine used only the half keeping the
// body's id, without a word. Real rebuild, real kernel; every volume and box
// by hand from the corners in the comments, the answer for the two halves
// checked against the one the whole body would give.

import { test } from "node:test";
import assert from "node:assert/strict";
import { nodeKernel } from "../../../packages/testing/src/node-kernel.ts";
import { seeded } from "../../../packages/testing/src/index.ts";
import { changedCombine, insertCombine } from "../src/combine.ts";
import { hideBody, reorderItem, suppressItem } from "../src/timeline-edits.ts";
import { bodyIdOf, insertPreset, partDocument, readDesignDocument, type CombineOperation, type DesignDocument } from "../src/document.ts";
import { insertDuplicates } from "../src/duplicate.ts";
import { extrudeSketch, setExtrudeOperation } from "../src/extrude.ts";
import { changedMove, insertMove, NO_MOVE } from "../src/move.ts";
import { changedPattern, insertPattern } from "../src/pattern.ts";
import type { PatternValues } from "../src/pattern-values.ts";
import { addSketch, drawRectangle } from "../src/sketch.ts";
import { splitsOf } from "../src/splits.ts";
import { BodyCache, rebuildTimeline, takenInDoc, type TimelineBuild } from "../src/rebuild.ts";

const kernel = nodeKernel();
const BAR = "body:feature-1";
type Box = [number, number, number, number, number, number];

interface Built {
  doc: DesignDocument;
  build: TimelineBuild;
  /** Each body's volume (mm³) and box (min x, y, z, max x, y, z), by body id. */
  at: Record<string, { volume: number; box: Box }>;
}

/** The design rebuilt and taken in as the app does after every edit; what it saves opens again the same. */
async function settled(doc: DesignDocument): Promise<Built> {
  const cache = new BodyCache(kernel);
  try {
    const build = await rebuildTimeline(doc, cache, kernel);
    const at: Built["at"] = {};
    for (const [id, b] of Object.entries(build.bodies)) {
      const v = await cache.view(b.handle);
      at[id] = { volume: v.volume, box: [...v.bounds[0], ...v.bounds[1]] as Box };
    }
    const next = takenInDoc(doc, build);
    assert.deepEqual(readDesignDocument(JSON.parse(JSON.stringify(next))), next, "it opens again as it was saved");
    return { doc: next, build, at };
  } finally {
    await cache.close();
  }
}

const said = (x: { volume: number; box: Box }) => `${x.volume.toFixed(4)} at ${x.box.map((v) => (Math.round(v * 1e6) / 1e6 + 0).toString()).join(" ")}`;
/** The bodies of `s`, but `except`, are exactly `want` (volume, box), in any order. */
function are(s: Built, want: [number, Box][], what: string, except: readonly string[] = []) {
  const got = Object.entries(s.at).filter(([id]) => !except.includes(id)).map(([, x]) => said(x));
  assert.deepEqual(got.sort(), want.map(([volume, box]) => said({ volume, box })).sort(), what);
}
/** What every item says beside its result. */
const words = (s: Built) => Object.values(s.build.results).flatMap((r) => (r.status === "failed" ? [r.message] : r.status === "built" ? [r.misses?.message, r.missing?.message, r.pieces?.message].flatMap((m) => (m ? [m] : [])) : []));

/**
 * A bar 60 × 30 × 20 at the origin and a blade 4 × 40 × 40 at x 40..44, y −5..35, cut out of it: from z 10 up it
 * leaves a groove 10 deep (36,000 − 4 × 30 × 10 = 34,800), from z −5 it cuts the bar in two, x 0..40 (24,000,
 * keeping the bar's id) and x 44..60 (9,600).
 */
function grooved(): { doc: DesignDocument; blade: (doc: DesignDocument, z: number) => DesignDocument; cut: string } {
  const t = insertPreset(partDocument("box", 60, 30, 20), "box", 4, 40, 40);
  const m = insertMove(t.doc, [bodyIdOf(t.id)], { ...NO_MOVE, x: 40, y: -5, z: 10 });
  const c = insertCombine(m.doc, BAR, [bodyIdOf(t.id)], "cut");
  return { doc: c.doc, blade: (doc, z) => changedMove(doc, m.id, { ...NO_MOVE, x: 40, y: -5, z }), cut: c.id };
}
const LEFT: [number, Box] = [24000, [0, 0, 0, 40, 30, 20]];
const RIGHT: [number, Box] = [9600, [44, 0, 0, 60, 30, 20]];
const slid = ([v, b]: [number, Box], dx: number, dy = 0, dz = 0): [number, Box] => [v, [b[0] + dx, b[1] + dy, b[2] + dz, b[3] + dx, b[4] + dy, b[5] + dz]];

/** The grooved bar with `later` after it; then the blade right through (`cut`), and lifted again (`back`), which is just as it was. */
async function through(later: (doc: DesignDocument) => DesignDocument): Promise<{ before: Built; cut: Built; blade: (doc: DesignDocument, z: number) => DesignDocument }> {
  const g = grooved();
  const before = await settled(later((await settled(g.doc)).doc));
  const cut = await settled(g.blade(before.doc, -5));
  const back = await settled(g.blade(cut.doc, 10));
  assert.deepEqual(back.at, before.at, "lifted again: every body as it was");
  assert.deepEqual(words(back), words(before), "lifted again: nothing said");
  // And down once more, from the saved pieces.
  assert.deepEqual((await settled(g.blade(back.doc, -5))).at, cut.at, "lowered again: the same bodies under the same ids");
  assert.deepEqual((await settled(cut.doc)).at, cut.at, "opened again: the same bodies under the same ids");
  return { before, cut, blade: g.blade };
}

test("a Mirror across YZ mirrors both halves", async () => {
  const { cut } = await through((d) => insertDuplicates(d, [BAR], "YZ").doc);
  are(cut, [LEFT, RIGHT, [24000, [-40, 0, 0, 0, 30, 20]], [9600, [-60, 0, 0, -44, 30, 20]]], "both halves, both mirrored");
  assert.deepEqual(words(cut), []);
});

test("a Copy copies both halves, and a Move, a Mirror and a Pattern after it take both of the copy's", async () => {
  const { cut } = await through((d) => {
    const c = insertDuplicates(d, [BAR]);
    const copy = bodyIdOf(c.ids[0]);
    const up = insertMove(c.doc, [copy], { ...NO_MOVE, z: 50 }).doc;
    const m = insertDuplicates(up, [copy], "XY").doc;
    return insertPattern(m, [copy], { kind: "linear", direction: "Y", spacing: 100, count: 2, join: false } as PatternValues).doc;
  });
  const up = [LEFT, RIGHT].map((x) => slid(x, 0, 0, 50));
  const down: [number, Box][] = [[24000, [0, 0, -70, 40, 30, -50]], [9600, [44, 0, -70, 60, 30, -50]]];
  are(cut, [LEFT, RIGHT, ...up, ...down, ...up.map((x) => slid(x, 0, 100))], "the copy, its Mirror and its Pattern each in both halves");
  assert.deepEqual(words(cut), []);
});

test("a Pattern copies both halves, each copy keeping its number; a new count takes both halves too, and so does what is after it", async () => {
  const v: PatternValues = { kind: "linear", direction: "Y", spacing: 50, count: 3, join: false } as PatternValues;
  const g = grooved();
  const p = insertPattern((await settled(g.doc)).doc, [BAR], v);
  // A Move can hold the copies only once a build has numbered them.
  const m = insertMove((await settled(p.doc)).doc, [1, 2].map((k) => `body:${p.id}/piece:${k}`), { ...NO_MOVE, z: 100 });
  const before = await settled(m.doc);
  const cut = await settled(g.blade(before.doc, -5));
  const copies = (n: number) => Array.from({ length: n }, (_, k) => [LEFT, RIGHT].map((x) => slid(x, 0, 50 * (k + 1), 100))).flat();
  are(cut, [LEFT, RIGHT, ...copies(2)], "three of each half, the copies lifted");
  assert.deepEqual(cut.at[`body:${p.id}/piece:1`].box, [0, 50, 100, 40, 80, 120], "the first copy is still the bar's first");
  assert.deepEqual(words(cut), []);
  const four = await settled(changedPattern(cut.doc, p.id, { ...v, count: 4 } as PatternValues));
  are(four, [LEFT, RIGHT, ...copies(3)], "four of each half, every copy lifted");
  const two = await settled(changedPattern(four.doc, p.id, { ...v, count: 2 } as PatternValues));
  are(two, [LEFT, RIGHT, ...copies(1)], "two of each half");
  const back = await settled(g.blade(cut.doc, 10));
  assert.deepEqual([back.at, words(back)], [before.at, []], "lifted again: as it was");
});

test("a new count of a Pattern whose copies came apart: a Mirror of one copy keeps both its halves, and a Cut with every copy cuts with every one", async () => {
  // Copies 50 and 100 along Y; the Mirror (across YZ) is of the second, y 100..130; a plate at x −10..70, y 45..185, z −3..2
  // is cut by all of them: 80 × 140 × 5 = 56,000, less 2 × 30 × 56 = 3,360 for each copy in it.
  const v: PatternValues = { kind: "linear", direction: "Y", spacing: 50, count: 3, join: false } as PatternValues;
  const g = grooved();
  const p = insertPattern((await settled(g.doc)).doc, [BAR], v);
  const [one, two] = [1, 2].map((k) => `body:${p.id}/piece:${k}`);
  const mirror = insertDuplicates((await settled(p.doc)).doc, [two], "YZ");
  const t = insertPreset(mirror.doc, "box", 80, 140, 5);
  const plate = insertMove(t.doc, [bodyIdOf(t.id)], { ...NO_MOVE, x: -10, y: 45, z: -3 });
  const c = insertCombine(plate.doc, bodyIdOf(t.id), [one, two], "cut");
  const cut = await settled(g.blade((await settled(c.doc)).doc, -5));
  const mirrored: [number, Box][] = [[24000, [-40, 100, 0, 0, 130, 20]], [9600, [-60, 100, 0, -44, 130, 20]]];
  const plated = (n: number): [number, Box] => [56000 - 3360 * n, [-10, 45, -3, 70, 185, 2]];
  are(cut, [LEFT, RIGHT, ...mirrored, plated(2)], "three");
  // Four: the last copy, y 150..180, is in the plate too.
  const four = await settled(changedPattern(cut.doc, p.id, { ...v, count: 4 } as PatternValues));
  are(four, [LEFT, RIGHT, ...mirrored, plated(3)], "four");
  are(await settled(changedPattern(four.doc, p.id, v)), [LEFT, RIGHT, ...mirrored, plated(2)], "three again");
  // Whole again with four: 2 × 30 × 60 = 3,600 a copy.
  const whole = await settled(g.blade(four.doc, 10));
  are(whole, [[34800, [0, 0, 0, 60, 30, 20]], [34800, [-60, 100, 0, 0, 130, 20]], [56000 - 3600 * 3, [-10, 45, -3, 70, 185, 2]]], "whole again");
});

test("a Pattern with Join joins the halves and all their copies as the whole bar with its copies would be", async () => {
  // Two bars 20 apart along X: x 0..80 less the grooves x 40..44 (the copy, x 20..80, fills it: 44 − 20 < 40) and x 60..64
  // (the first bar ends at 60, so it is open): 0..60 and 64..80.
  const { cut } = await through((d) => insertPattern(d, [BAR], { kind: "linear", direction: "X", spacing: 20, count: 2, join: true } as PatternValues).doc);
  are(cut, [[36000, [0, 0, 0, 60, 30, 20]], [9600, [64, 0, 0, 80, 30, 20]]], "one bar 0..60 and the copy's far end");
});

test("an extrude's Cut cuts both halves, one it doesn't reach left as it is with nothing said; its Through all goes through both", async () => {
  const slot = (d: DesignDocument, x0: number, x1: number, operation: CombineOperation, height = 5) => {
    const k = addSketch(d, "XY");
    return extrudeSketch(drawRectangle(k.doc, k.id, [x0, 10], [x1, 14]).doc, k.id, height, false, undefined, { operation, bodies: [BAR] }).doc;
  };
  // A slot 4 × 5 along the whole length: 24,000 − 40 × 4 × 5 = 23,200; 9,600 − 16 × 4 × 5 = 9,280.
  const long = await through((d) => slot(d, -5, 65, "cut"));
  are(long.cut, [[23200, LEFT[1]], [9280, RIGHT[1]]], "both halves cut");
  // Only x 50..55: 9,600 − 5 × 4 × 5 = 9,500, the left half whole.
  const end = await through((d) => slot(d, 50, 55, "cut"));
  are(end.cut, [LEFT, [9500, RIGHT[1]]], "the far half cut");
  assert.deepEqual(words(end.cut), [], "a Cut that reaches the body says nothing of the half it doesn't reach");
  // Kept: only where the slot's block is, 40 × 4 × 5 = 800 and 16 × 4 × 5 = 320.
  const kept = await through((d) => slot(d, -5, 65, "intersect"));
  are(kept.cut, [[800, [0, 10, 0, 40, 14, 5]], [320, [44, 10, 0, 60, 14, 5]]], "kept in both halves");
  // Only in the far half: 5 × 4 × 5 = 100, and it is the bar still.
  const far = await through((d) => slot(d, 50, 55, "intersect"));
  are(far.cut, [[100, [50, 10, 0, 55, 14, 5]]], "kept in the far half");
  assert.deepEqual(Object.keys(far.cut.at), [BAR]);
  // Joined: a rib 30 high along the whole length bridges the cut again, so one body: 33,600 + the rib outside it,
  // 70 × 4 × 30 − (40 + 16) × 4 × 20 = 8,400 − 4,480 = 3,920.
  const rib = await through((d) => slot(d, -5, 65, "join", 30));
  are(rib.cut, [[37520, [-5, 0, 0, 65, 30, 30]]], "one body again");
  assert.deepEqual(Object.keys(rib.cut.at), [BAR]);
  // On the far half only: 4 × 5 × 10 = 200 more there, the other half as it is, nothing said.
  const pad = await through((d) => slot(d, 50, 55, "join", 30));
  are(pad.cut, [LEFT, [9800, [44, 0, 0, 60, 30, 30]]], "the far half with its pad");
  assert.deepEqual(words(pad.cut), []);
});

test("a Combine works on both halves, as its target and as its tool, in every operation", async () => {
  /** A box w × d × h at (x, y, z), and its body id. */
  const block = (doc: DesignDocument, [w, d, h]: number[], [x, y, z]: number[]) => {
    const b = insertPreset(doc, "box", w, d, h);
    return { doc: insertMove(b.doc, [bodyIdOf(b.id)], { ...NO_MOVE, x, y, z }).doc, body: bodyIdOf(b.id) };
  };
  const asTarget = (operation: CombineOperation, size: number[], at: number[]) => through((d) => {
    const b = block(d, size, at);
    return insertCombine(b.doc, BAR, [b.body], operation).doc;
  });
  const asTool = (operation: CombineOperation, size: number[], at: number[], keep = false) => through((d) => {
    const b = block(d, size, at);
    return insertCombine(b.doc, b.body, [BAR], operation, keep).doc;
  });
  // A bar 70 × 4 × 4 at y 10..14, z −1..3 cut out: 3 × 4 × 40 = 480 and 3 × 4 × 16 = 192 less.
  are((await asTarget("cut", [70, 4, 4], [-5, 10, -1])).cut, [[23520, LEFT[1]], [9408, RIGHT[1]]], "cut");
  are((await asTarget("intersect", [70, 4, 4], [-5, 10, -1])).cut, [[480, [0, 10, 0, 40, 14, 3]], [192, [44, 10, 0, 60, 14, 3]]], "intersect");
  // A lid 60 × 30 × 5 on top: 33,600 + 9,000, one body.
  const lid: [number, Box] = [42600, [0, 0, 0, 60, 30, 25]];
  are((await asTarget("join", [60, 30, 5], [0, 0, 20])).cut, [lid], "join, the halves the target");
  are((await asTool("join", [60, 30, 5], [0, 0, 20])).cut, [lid], "join, the halves the tool");
  // A lid over the far half only: the near half stays a body of its own.
  are((await asTarget("join", [10, 30, 5], [50, 0, 20])).cut, [LEFT, [11100, [44, 0, 0, 60, 30, 25]]], "a lid on the far half");
  // A sheet 80 × 50 × 5 at z −3..2, the halves cut out of it 2 deep: 20,000 − 2 × 30 × (40 + 16) = 16,640.
  const sheet = [80, 50, 5];
  const at = [-10, -10, -3];
  const holed = await asTool("cut", sheet, at);
  are(holed.cut, [[16640, [-10, -10, -3, 70, 40, 2]]], "the halves cut out");
  assert.deepEqual(words(holed.cut), []);
  are((await asTool("cut", sheet, at, true)).cut, [[16640, [-10, -10, -3, 70, 40, 2]], LEFT, RIGHT], "the halves cut out and kept");
  // What the sheet shares with each: 2 × 30 × 40 = 2,400 and 2 × 30 × 16 = 960.
  are((await asTool("intersect", sheet, at)).cut, [[2400, [0, 0, 0, 40, 30, 2]], [960, [44, 0, 0, 60, 30, 2]]], "intersect, the halves the tool");
  are((await asTool("intersect", sheet, at, true)).cut, [[2400, [0, 0, 0, 40, 30, 2]], [960, [44, 0, 0, 60, 30, 2]], LEFT, RIGHT], "intersect, the halves kept");
});

test("a Join that makes the halves one body again, and a Move after it: the Move lifts it all and says nothing is missing", async () => {
  const lid = (d: DesignDocument) => {
    const b = insertPreset(d, "box", 60, 30, 5);
    const at = insertMove(b.doc, [bodyIdOf(b.id)], { ...NO_MOVE, z: 20 }).doc;
    return { doc: at, body: bodyIdOf(b.id) };
  };
  const { cut } = await through((d) => {
    const l = lid(d);
    return insertMove(insertCombine(l.doc, BAR, [l.body], "join").doc, [BAR], { ...NO_MOVE, z: 50 }).doc;
  });
  are(cut, [[42600, [0, 0, 50, 60, 30, 75]]], "one body, lifted");
  assert.deepEqual(words(cut), []);
  // The Join off while the bar comes apart, so the Move takes the far half; then on again.
  const g = grooved();
  const l = lid((await settled(g.doc)).doc);
  const j = insertCombine(l.doc, BAR, [l.body], "join");
  const m = await settled(insertMove(j.doc, [BAR], { ...NO_MOVE, z: 50 }).doc);
  const off = await settled(g.blade(suppressItem(m.doc, j.id, true), -5));
  are(off, [LEFT, RIGHT].map((x) => slid(x, 0, 0, 50)), "both halves lifted", [l.body]);
  const on = await settled(suppressItem(off.doc, j.id, false));
  are(on, [[42600, [0, 0, 50, 60, 30, 75]]], "one body, lifted");
  assert.deepEqual(words(on), [], "the far half is in the bar again, not missing");
});

test("an Intersect of two bodies that both came apart, each half meeting one of the other's: what is after it takes every part left", async () => {
  // The bar's halves x 0..40 and 44..60; a second bar 60 × 10 × 20 at y 10..20 the same blade cuts at the same place.
  // Its own halves meet only their own: 40 × 10 × 20 = 8,000 and 16 × 10 × 20 = 3,200.
  const t = insertPreset(partDocument("box", 60, 30, 20), "box", 4, 40, 40);
  const blade = bodyIdOf(t.id);
  const m = insertMove(t.doc, [blade], { ...NO_MOVE, x: 40, y: -5, z: 10 });
  const c = insertCombine(m.doc, BAR, [blade], "cut", true);
  const o = insertPreset(c.doc, "box", 60, 10, 20);
  const other = bodyIdOf(o.id);
  const om = insertMove(o.doc, [other], { ...NO_MOVE, y: 10 });
  const oc = insertCombine(om.doc, other, [blade], "cut");
  const x = insertCombine(oc.doc, BAR, [other], "intersect");
  const copy = insertDuplicates(x.doc, [BAR]);
  const up = insertMove(copy.doc, [bodyIdOf(copy.ids[0])], { ...NO_MOVE, z: 50 });
  const before = await settled(up.doc);
  const both: [number, Box][] = [[8000, [0, 10, 0, 40, 20, 20]], [3200, [44, 10, 0, 60, 20, 20]]];
  const cut = await settled(changedMove(before.doc, m.id, { ...NO_MOVE, x: 40, y: -5, z: -5 }));
  are(cut, [...both, ...both.map((b) => slid(b, 0, 0, 50))], "both parts left, and both copied and lifted");
  assert.deepEqual(words(cut), []);
  assert.deepEqual((await settled(cut.doc)).at, cut.at, "opened again: the same");
  const back = await settled(changedMove(cut.doc, m.id, { ...NO_MOVE, x: 40, y: -5, z: 10 }));
  assert.deepEqual([back.at, words(back)], [before.at, []], "lifted again: as it was");
});

test("nothing left of any part still fails, in words, and a tool that reaches no part still says so", async () => {
  const g = grooved();
  const s = await settled(g.doc);
  const b = insertPreset(s.doc, "box", 10, 10, 10);
  const away = insertMove(b.doc, [bodyIdOf(b.id)], { ...NO_MOVE, x: 200 });
  const none = await settled(g.blade((await settled(insertCombine(away.doc, BAR, [bodyIdOf(b.id)], "intersect").doc)).doc, -5));
  assert.ok(words(none).some((w) => w.includes("nothing")), JSON.stringify(words(none)));
  const miss = await settled(g.blade((await settled(insertCombine(away.doc, BAR, [bodyIdOf(b.id)], "cut").doc)).doc, -5));
  assert.equal(words(miss).length, 1, JSON.stringify(words(miss)));
  assert.match(words(miss)[0], /removes nothing from Body 1$/);
});

test("a half that was there to pick when the item was made is left alone", async () => {
  const g = grooved();
  const s = await settled(g.blade(g.doc, -5));
  const m = await settled(insertDuplicates(s.doc, [BAR], "YZ").doc);
  are(m, [LEFT, RIGHT, [24000, [-40, 0, 0, 0, 30, 20]]], "only the half picked is mirrored");
  assert.deepEqual(splitsOf(m.doc.timeline.features.at(-1)!), []);
});

test("an item that is off when the body comes apart takes both halves once it is on", async () => {
  const g = grooved();
  const d = insertDuplicates((await settled(g.doc)).doc, [BAR], "YZ");
  const off = await settled(suppressItem((await settled(d.doc)).doc, d.ids[0], true));
  const cut = await settled(g.blade(off.doc, -5));
  are(await settled(suppressItem(cut.doc, d.ids[0], false)), [LEFT, RIGHT, [24000, [-40, 0, 0, 0, 30, 20]], [9600, [-60, 0, 0, -44, 30, 20]]], "both mirrored");
});

test("the item that split the body switched off: the body is whole, and so is its Mirror", async () => {
  const g = grooved();
  const d = insertDuplicates((await settled(g.doc)).doc, [BAR], "YZ");
  const cut = await settled(g.blade((await settled(d.doc)).doc, -5));
  const whole = await settled(suppressItem(cut.doc, g.cut, true));
  are(whole, [[36000, [0, 0, 0, 60, 30, 20]], [36000, [-60, 0, 0, 0, 30, 20]], [6400, [40, -5, -5, 44, 35, 35]]], "the bar, its mirror and the blade");
  assert.deepEqual(words(whole), []);
});

test("editing the item keeps its halves: a Combine's operation, its tools, an extrude's bodies as ticked", async () => {
  const g = grooved();
  const b = insertPreset((await settled(g.doc)).doc, "box", 70, 4, 4);
  const m = insertMove(b.doc, [bodyIdOf(b.id)], { ...NO_MOVE, x: -5, y: 10, z: -1 });
  const c = insertCombine(m.doc, BAR, [bodyIdOf(b.id)], "cut");
  const cut = await settled(g.blade((await settled(c.doc)).doc, -5));
  const kept = await settled(changedCombine(cut.doc, c.id, BAR, [bodyIdOf(b.id)], "intersect", false));
  are(kept, [[480, [0, 10, 0, 40, 14, 3]], [192, [44, 10, 0, 60, 14, 3]]], "changed to Intersect");
  const k = addSketch((await settled(g.doc)).doc, "XY");
  const x = extrudeSketch(drawRectangle(k.doc, k.id, [-5, 10], [65, 14]).doc, k.id, 5, false, undefined, { operation: "cut", bodies: [BAR] });
  const slot = await settled(g.blade((await settled(x.doc)).doc, -5));
  const piece = `body:${g.cut}/piece:1`;
  assert.deepEqual(splitsOf(slot.doc.timeline.features.at(-1)!), [{ piece, of: BAR }]);
  // Both ticked, as its panel lists them: the same design.
  assert.equal(setExtrudeOperation(slot.doc, x.id, { operation: "cut", bodies: [BAR, piece] }), slot.doc);
  // The far half unticked: only the near one is cut, and it stays so.
  const near = await settled(setExtrudeOperation(slot.doc, x.id, { operation: "cut", bodies: [BAR] }));
  are(near, [[23200, LEFT[1]], RIGHT], "only the near half");
  are(await settled(near.doc), [[23200, LEFT[1]], RIGHT], "and still so");
  // The near one unticked: the far half is a body picked now.
  const far = await settled(setExtrudeOperation(slot.doc, x.id, { operation: "cut", bodies: [piece] }));
  are(far, [LEFT, [9280, RIGHT[1]]], "only the far half");
});

test("a hidden body's new half is hidden too, and so is its copy's; a shown one's shows", async () => {
  const g = grooved();
  const c = insertDuplicates((await settled(g.doc)).doc, [BAR]);
  const m = insertMove(c.doc, [bodyIdOf(c.ids[0])], { ...NO_MOVE, z: 50 });
  const s = await settled(m.doc);
  const piece = `body:${g.cut}/piece:1`;
  const copied = `body:${c.ids[0]}/piece:1`;
  const both = await settled(g.blade(hideBody(hideBody(s.doc, BAR, true), bodyIdOf(c.ids[0]), true), -5));
  assert.deepEqual([...both.doc.hidden!].sort(), [BAR, bodyIdOf(c.ids[0]), piece, copied].sort());
  const one = await settled(g.blade(hideBody(s.doc, BAR, true), -5));
  assert.deepEqual([...one.doc.hidden!].sort(), [BAR, piece].sort());
  assert.equal((await settled(g.blade(s.doc, -5))).doc.hidden, undefined);
});

test("the data: splits are read back, and refused when wrong or older than version 35", async () => {
  const g = grooved();
  const d = await settled(insertDuplicates((await settled(g.doc)).doc, [BAR], "YZ").doc);
  const { doc } = await settled(g.blade(d.doc, -5));
  const piece = `body:${g.cut}/piece:1`;
  const broken = (change: (p: Record<string, unknown>, file: { version: number; nextId: number; timeline: { features: { intent: { parameters: Record<string, unknown> } }[] } }) => void) => {
    const file = JSON.parse(JSON.stringify(doc));
    change(file.timeline.features.at(-1).intent.parameters, file);
    return () => readDesignDocument(file);
  };
  assert.doesNotThrow(broken(() => {}));
  // One made by an item deleted since, or that its item no longer makes, is kept: the body it came off is whole again.
  assert.doesNotThrow(broken((p) => (p.splits = [{ piece: `body:${g.cut}/piece:7`, of: BAR }])));
  assert.throws(broken((p) => (p.splits = [])), /splits are not a list of pieces/);
  assert.throws(broken((p) => (p.splits = "x")), /splits are not a list of pieces/);
  assert.throws(broken((p) => (p.splits = [null])), /not a piece and the body it came off/);
  assert.throws(broken((p) => (p.splits = [{ piece, of: BAR, more: 1 }])), /not a piece and the body it came off/);
  assert.throws(broken((p) => (p.splits = [{ piece: 7, of: BAR }])), /splits name something, which is not a body made before it/);
  assert.throws(broken((p) => (p.splits = [{ piece: "body:feature-900/piece:1", of: BAR }])), /nextId/);
  const self = doc.timeline.features.at(-1)!.id;
  assert.throws(broken((p) => (p.splits = [{ piece: `body:${self}/piece:1`, of: BAR }])), /not a body made before it/);
  assert.throws(broken((p) => (p.splits = [{ piece, of: "body:feature-2" }])), /off a body it doesn't work on/);
  assert.throws(broken((p) => (p.splits = [{ piece, of: BAR }, { piece, of: BAR }])), /has already/);
  assert.throws(broken((p) => (p.splits = [{ piece: BAR, of: BAR }])), /has already/);
  assert.throws(broken((_, file) => (file.timeline.features[0].intent.parameters.splits = [{ piece, of: BAR }])), /keeps the pieces of a body, which only an item working on whole bodies does/);
  assert.throws(broken((_, file) => (file.version = 34)), /says version 34 but has .*, which version 35 brought/);
});

test("the item that split the body can't be dragged past an item working on both halves", async () => {
  const g = grooved();
  const d = await settled(insertDuplicates((await settled(g.doc)).doc, [BAR], "YZ").doc);
  const cut = await settled(g.blade(d.doc, -5));
  const r = reorderItem(cut.doc, g.cut, cut.doc.timeline.features.length - 1);
  assert.ok("refused" in r, "refused");
});

test("seeded: cut across anywhere, by one blade or two, each item gives in parts exactly what it gives the bar cut first and combined whole", async () => {
  const rng = seeded(756n);
  const int = (a: number, b: number) => a + Math.floor(rng.next() * (b - a + 1));
  for (let n = 0; n < 24; n++) {
    // Blades 2 wide through a 60 × 30 × 20 bar, moved in from beside it: the bar's parts are the gaps between them.
    const cuts = n % 2 === 0 ? [int(5, 53)] : [int(5, 25), int(30, 53)];
    let doc = partDocument("box", 60, 30, 20);
    const moves: string[] = [];
    for (const x of cuts) {
      const t = insertPreset(doc, "box", 2, 50, 50);
      const m = insertMove(t.doc, [bodyIdOf(t.id)], { ...NO_MOVE, x, y: -10, z: 100 });
      doc = insertCombine(m.doc, BAR, [bodyIdOf(t.id)], "cut", true).doc;
      moves.push(m.id);
    }
    const [w, d, h] = [int(3, 70), int(3, 40), int(3, 30)];
    const [x, y, z] = [int(-10, 50), int(-5, 25), int(-5, 15)];
    const b = insertPreset(doc, "box", w, d, h);
    doc = insertMove(b.doc, [bodyIdOf(b.id)], { ...NO_MOVE, x: x + 0.5, y: y + 0.5, z: z + 0.5 }).doc;
    const operation = (["cut", "intersect"] as const)[int(0, 1)];
    const target = rng.next() < 0.5;
    doc = insertCombine(doc, target ? BAR : bodyIdOf(b.id), [target ? bodyIdOf(b.id) : BAR], operation).doc;
    let s = await settled(doc);
    for (const [k, m] of moves.entries()) s = await settled(changedMove(s.doc, m, { ...NO_MOVE, x: cuts[k], y: -10, z: -10 }));
    // The model: the bar's parts and the block as intervals along x, their overlap in y and z the same for each part.
    const edges = [0, ...cuts.flatMap((c) => [c, c + 2]), 60];
    const parts = Array.from({ length: cuts.length + 1 }, (_, k) => [edges[2 * k], edges[2 * k + 1]]);
    const over = (a: number, p: number, c: number, q: number) => Math.max(0, Math.min(p, q) - Math.max(a, c));
    const face = over(y + 0.5, y + 0.5 + d, 0, 30) * over(z + 0.5, z + 0.5 + h, 0, 20);
    const shared = parts.reduce((v, [a, p]) => v + face * over(x + 0.5, x + 0.5 + w, a, p), 0);
    const whole = target ? parts.reduce((v, [a, p]) => v + 600 * (p - a), 0) : w * d * h;
    const want = operation === "intersect" ? shared : whole - shared;
    const got = Object.values(s.at).reduce((v, q) => v + q.volume, 0) - cuts.length * 5000;
    const failed = Object.values(s.build.results).some((r) => r.status === "failed");
    if (want === 0) assert.ok(failed, `case ${n}: nothing left is refused`);
    else assert.ok(!failed && Math.abs(got - want) < 1e-6 * Math.max(1, want), `case ${n} (${operation}, bar the ${target ? "target" : "tool"}, cuts ${cuts}): ${got}, expected ${want}; ${words(s)}`);
  }
});
