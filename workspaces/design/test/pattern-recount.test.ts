// A Pattern's changed count followed by the items that work on its copies (bug-reports #45, src/pattern-recount.ts):
// hand-worked holes and volumes on the real kernel, and seeded random rows, grids and rings against a model that tells
// a copy by where the kernel puts it, never by its id.

import { test } from "node:test";
import assert from "node:assert/strict";
import { seeded } from "../../../packages/testing/src/index.ts";
import { nodeKernel } from "../../../packages/testing/src/node-kernel.ts";
import { PALETTE, setBodyColour } from "../src/body-colour.ts";
import { insertChamfer } from "../src/chamfer.ts";
import { insertCombine } from "../src/combine.ts";
import { combineBodies, insertPreset, numberPieces, partDocument, readDesignDocument, type DesignDocument } from "../src/document.ts";
import { insertDuplicates } from "../src/duplicate.ts";
import { extrudeSketch } from "../src/extrude.ts";
import { insertMove, NO_MOVE } from "../src/move.ts";
import { changedPattern, insertPattern } from "../src/pattern.ts";
import type { PatternValues } from "../src/pattern-values.ts";
import { BodyCache, rebuildTimeline } from "../src/rebuild.ts";
import { shownBodies } from "../src/scene.ts";
import { insertShell } from "../src/shell.ts";
import { addSketch, drawRectangle } from "../src/sketch.ts";

const kernel = nodeKernel();
const reopened = (d: DesignDocument) => readDesignDocument(JSON.parse(JSON.stringify(d)));

/** Each body built: its id, its volume and its lowest corner, rounded; and every item that did not build. */
async function parts(doc: DesignDocument) {
  const cache = new BodyCache(kernel);
  try {
    const build = await rebuildTimeline(doc, cache, kernel);
    const shown = await shownBodies(doc, build, cache);
    const failed = Object.entries(build.results).filter(([, r]) => r.status !== "built").map(([id]) => id);
    const round = (v: number) => Math.round(v * 1e6) / 1e6;
    return { failed, bodies: new Map(shown.map((b) => [b.body, { volume: round(b.view.volume), at: b.view.bounds[0].map(round).join() }])) };
  } finally {
    await cache.close();
  }
}

const row = (count: number, spacing = 10): PatternValues => ({ kind: "linear", direction: "X", spacing, count, join: false });
const grid = (count: number, count2: number): PatternValues => ({ kind: "linear", direction: "X", spacing: 10, count, direction2: "Y", spacing2: 10, count2, join: false });
const copy = (pattern: string, k: number) => `body:${pattern}/piece:${k}`;
const copies = (pattern: string, n: number) => Array.from({ length: n }, (_, k) => copy(pattern, k + 1));
const item = (doc: DesignDocument, id: string) => doc.timeline.features.find((f) => f.id === id)!;
const toolsOf = (doc: DesignDocument, id: string) => combineBodies(item(doc, id)).tools;

/** Plate 100 × 40 × 5 (feature-1) and a peg 4 × 4 × 9 standing through it at (2, 2) (feature-2, moved), patterned by `v`, its copies numbered. */
function plate(v: PatternValues) {
  let doc = insertPreset(partDocument("box", 100, 40, 5), "box", 4, 4, 9).doc;
  doc = insertMove(doc, ["body:feature-2"], { ...NO_MOVE, x: 2, y: 2, z: -2 }).doc;
  const p = insertPattern(doc, ["body:feature-2"], v);
  const across = v.kind === "linear" ? (v.count2 ?? 1) : 1;
  return { doc: numberPieces(p.doc, copies(p.id, v.count * across - 1)), id: p.id };
}

test("hand-worked: a plate cut with a peg and all its copies has as many holes as the Pattern's count, more or fewer", async () => {
  const p = plate(row(6));
  const c = insertCombine(p.doc, "body:feature-1", ["body:feature-2", ...copies(p.id, 5)], "cut");
  // The plate is 100 × 40 × 5 = 20 000 mm³, each hole 4 × 4 × 5 = 80.
  for (const [count, volume] of [[6, 19_520], [8, 19_360], [4, 19_680], [2, 19_840]]) {
    const doc = changedPattern(c.doc, p.id, row(count));
    const now = await parts(doc);
    assert.deepEqual(now.failed, []);
    assert.deepEqual([...now.bodies].map(([id, b]) => [id, b.volume]), [["body:feature-1", volume]], `count ${count}: one body, no loose peg`);
    assert.deepEqual(toolsOf(doc, c.id), ["body:feature-2", ...copies(p.id, count - 1)]);
    assert.deepEqual(reopened(doc), doc);
  }
  // There and back is the same design.
  assert.deepEqual(toolsOf(changedPattern(changedPattern(c.doc, p.id, row(8)), p.id, row(6)), c.id), toolsOf(c.doc, c.id));
  // The words name every tool: a peg and seven copies.
  assert.equal(item(changedPattern(c.doc, p.id, row(8)), c.id).intent.summary.match(/a piece of Pattern 1/g)!.length, 7);
});

test("hand-worked: a Cut with only some of the copies keeps those, and one with a copy that is gone still names it, as before", async () => {
  const p = plate(row(6));
  const c = insertCombine(p.doc, "body:feature-1", [copy(p.id, 1), copy(p.id, 4)], "cut");
  const more = changedPattern(c.doc, p.id, row(8));
  assert.deepEqual(toolsOf(more, c.id), [copy(p.id, 1), copy(p.id, 4)]);
  assert.equal((await parts(more)).bodies.get("body:feature-1")!.volume, 19_840);
  const fewer = changedPattern(c.doc, p.id, row(3));
  assert.deepEqual(toolsOf(fewer, c.id), [copy(p.id, 1), copy(p.id, 4)]);
  assert.deepEqual((await parts(fewer)).failed, [c.id]);
});

test("hand-worked: a grid's copies change ids when its first count does; a Cut with some keeps the same holes, and one that would lose a copy is refused", async () => {
  // 3 across, 2 up: copies 1, 2 at x 12, 22; then the second row, 3, 4, 5 at x 2, 12, 22. With 4 across that row is 4 to 7.
  const p = plate(grid(3, 2));
  const c = insertCombine(p.doc, "body:feature-1", [copy(p.id, 5)], "cut");
  const wider = changedPattern(c.doc, p.id, grid(4, 2));
  assert.deepEqual(toolsOf(wider, c.id), [copy(p.id, 6)]);
  // 2 across: copy 5, at the end of the second row, is gone and no copy has its id, so it stays named, to be asked about.
  assert.deepEqual(toolsOf(changedPattern(c.doc, p.id, grid(2, 2)), c.id), [copy(p.id, 5)]);
  // Copy 2, at the end of the first, is gone too, but its id is now the second row's first copy's.
  const second = insertCombine(p.doc, "body:feature-1", [copy(p.id, 2)], "cut");
  assert.throws(() => changedPattern(second.doc, p.id, grid(2, 2)), { message: "Combine 1 uses a copy that Pattern 1 would no longer make: change or delete Combine 1 first" });
  // Every copy: 4 × 3 pegs, 11 copies.
  const all = insertCombine(p.doc, "body:feature-1", copies(p.id, 5), "cut");
  assert.deepEqual(toolsOf(changedPattern(all.doc, p.id, grid(4, 3)), all.id), copies(p.id, 11));
});

test("a copy keeps its number, eye and colour when its id changes; the new ones take their body's colour", async () => {
  const p = plate(grid(3, 2));
  const [red, blue] = [PALETTE[3].hex, PALETTE[4].hex];
  let doc = setBodyColour(setBodyColour(p.doc, copy(p.id, 5), red), "body:feature-2", blue);
  doc = { ...doc, hidden: [copy(p.id, 5)] };
  const number = doc.bodies!.find((b) => b.id === copy(p.id, 5))!.number;
  const now = changedPattern(doc, p.id, grid(4, 2));
  assert.equal(now.bodies!.find((b) => b.id === copy(p.id, 6))!.number, number);
  assert.deepEqual(now.hidden, [copy(p.id, 6)]);
  assert.equal(now.colours![copy(p.id, 6)], red);
  // The two new ones, at the row ends: 3 and 7.
  assert.deepEqual([3, 7].map((k) => now.colours![copy(p.id, k)]), [blue, blue]);
  assert.equal(new Set(now.bodies!.map((b) => b.number)).size, now.bodies!.length);
  assert.deepEqual(reopened(now), now);
});

test("an Extrude cut through every copy, a Move of every copy and a Pattern of every copy follow the count too", async () => {
  const p = plate(row(3, 20));
  const all = copies(p.id, 2);
  // The slab x 0..99, y 0..10, z 0..1 taken out of each copy, 4 × 4 from z −2 to 7: 4 × 4 × 2 = 32 left below it, 4 × 4 × 6 = 96 above.
  const s = addSketch(p.doc);
  const e = extrudeSketch(drawRectangle(s.doc, s.id, [0, 0], [99, 10]).doc, s.id, 1, false, undefined, { operation: "cut", bodies: all });
  const four = await parts(changedPattern(e.doc, p.id, row(5, 20)));
  assert.deepEqual(four.failed, []);
  assert.deepEqual([32, 96, 144].map((v) => [...four.bodies.values()].filter((b) => b.volume === v).length), [4, 4, 1], "every copy cut in two, the first peg left whole");
  const m = insertMove(p.doc, all, { ...NO_MOVE, z: 50 });
  const moved = await parts(changedPattern(m.doc, p.id, row(5, 20)));
  assert.deepEqual(copies(p.id, 4).map((b) => moved.bodies.get(b)!.at), ["22,2,48", "42,2,48", "62,2,48", "82,2,48"]);
  // A Pattern of the row's copies, 15 up in y, twice, then all of those cut from the plate.
  const up = insertPattern(p.doc, all, { kind: "linear", direction: "Y", spacing: 15, count: 3, join: false });
  const c = insertCombine(numberPieces(up.doc, copies(up.id, 4)), "body:feature-1", copies(up.id, 4), "cut");
  const now = changedPattern(c.doc, p.id, row(5, 20));
  const built = await parts(now);
  assert.deepEqual(built.failed, []);
  // 4 copies, each copied twice: 8 holes of 80.
  assert.equal(built.bodies.get("body:feature-1")!.volume, 20_000 - 8 * 80);
  assert.deepEqual(reopened(now), now);
});

test("a Combine whose target is a copy too, a Duplicate, Shell and Chamfer of one copy, and items that use a Pattern of the copies", async () => {
  // Copies 1 to 3 joined, copy 1 the target: with 5 copies, 2 to 5 are the tools.
  const p = plate(row(4));
  const j = insertCombine(p.doc, copy(p.id, 1), [copy(p.id, 2), copy(p.id, 3)], "join");
  assert.deepEqual(combineBodies(item(changedPattern(j.doc, p.id, row(6)), j.id)), { target: copy(p.id, 1), tools: [2, 3, 4, 5].map((k) => copy(p.id, k)), operation: "join", keepTools: false });
  // The grid's copy 5 (22, 12) is copy 6 with 4 across.
  const g = plate(grid(3, 2));
  const twin = insertDuplicates(g.doc, [copy(g.id, 5)]);
  for (const made of [{ doc: twin.doc, id: twin.ids[0] }, insertShell(g.doc, copy(g.id, 5), [], 0.5), insertChamfer(g.doc, copy(g.id, 5), [`design:${encodeURIComponent("face:x/back+face:x/top")}`], { equal: 1 })])
    assert.equal(item(changedPattern(made.doc, g.id, grid(4, 2)), made.id).intent.parameters.body, copy(g.id, 6));
  // Copies 1 and 2 patterned 3 up in y: copies 1, 2 of the first and 3, 4 of the second. With copies 1 to 3 they are 1, 2, 3, 4 and the new 5, 6.
  const q = plate(row(3));
  const up = insertPattern(q.doc, copies(q.id, 2), { kind: "linear", direction: "Y", spacing: 12, count: 3, join: false });
  const doc = numberPieces(up.doc, copies(up.id, 4));
  const wider = (d: DesignDocument) => changedPattern(d, q.id, row(4));
  const uses = (tools: string[]) => {
    const c = insertCombine(doc, "body:feature-1", tools, "cut");
    return toolsOf(wider(c.doc), c.id);
  };
  const u = (...ks: number[]) => ks.map((k) => copy(up.id, k));
  assert.deepEqual(uses(u(1, 2, 3, 4)), u(1, 2, 3, 4, 5, 6));
  // Every copy of the first only, and one of each: the same ones.
  assert.deepEqual(uses(u(1, 2)), u(1, 2));
  assert.deepEqual(uses(u(1, 4)), u(1, 4));
  // Both Patterns' copies in one Cut: every one of each.
  assert.deepEqual(uses([...copies(q.id, 2), ...u(1, 2, 3, 4)]), [...copies(q.id, 3), ...u(1, 2, 3, 4, 5, 6)]);
  // One joined has no copies of its own to number.
  const joined = insertPattern(q.doc, copies(q.id, 2), { kind: "linear", direction: "Y", spacing: 2, count: 3, join: true });
  const now = wider(joined.doc);
  assert.deepEqual(item(now, joined.id).intent.parameters.bodies, copies(q.id, 3));
  assert.ok(!now.bodies!.some((b) => b.id.startsWith(`body:${joined.id}`)));
  for (const d of [wider(doc), now]) assert.deepEqual(reopened(d), d);
});

test("copies no build has numbered yet are left to the first build", () => {
  const peg = insertPattern(partDocument("box", 4, 4, 9), ["body:feature-1"], row(3));
  const wider = changedPattern(peg.doc, peg.id, row(5));
  assert.deepEqual(wider.bodies, peg.doc.bodies);
  assert.ok(!peg.doc.bodies?.some((b) => b.id.startsWith(`body:${peg.id}`)));
});

test("nothing changes for a new spacing, a joined Pattern, or items that use no copy", () => {
  const p = plate(row(4));
  const c = insertCombine(p.doc, "body:feature-1", ["body:feature-2"], "cut", true);
  for (const v of [row(4, 12), row(6)]) assert.deepEqual(item(changedPattern(c.doc, p.id, v), c.id), item(c.doc, c.id));
  const spaced = insertCombine(p.doc, "body:feature-1", copies(p.id, 3), "cut");
  assert.deepEqual(item(changedPattern(spaced.doc, p.id, row(4, 12)), spaced.id), item(spaced.doc, spaced.id));
  const joined = changedPattern(spaced.doc, p.id, { ...row(6), join: true });
  assert.deepEqual(item(joined, spaced.id), item(spaced.doc, spaced.id));
});

const SEEDS = 150;

test(`${SEEDS} random rows, grids and rings of one to three bodies: a Move of some copies moves the same ones after the count changes, of every copy of a body every one there is`, async () => {
  let [whole, some, refused] = [0, 0, 0];
  for (let seed = 0; seed < SEEDS; seed++) {
    const r = seeded(BigInt(45_000 + seed));
    const int = (lo: number, hi: number) => lo + Math.floor(r.next() * (hi - lo + 1));
    // Bodies of sizes 1, 2 and 3 far apart in z, so a body's volume says whose copy it is and its place which.
    const n = int(1, 3);
    let doc = partDocument("box", 1, 1, 1);
    const bodies = ["body:feature-1"];
    for (let k = 2; k <= n; k++) {
      doc = insertPreset(doc, "box", k, k, k).doc;
      bodies.push(`body:${doc.timeline.features.at(-1)!.id}`);
    }
    const ring = int(0, 3) === 0;
    const values = (): PatternValues => (ring ? { kind: "circular", axis: "Z", centre: [50, 0, 0], count: int(2, 5), angle: 90, join: false } : int(0, 1) === 0 ? row(int(2, 5)) : grid(int(2, 4), int(2, 3)));
    // A ring's copies stand at angles that depend on its count, so its spacing would hide which is which: only its ids are checked there.
    const [a, b] = [values(), values()];
    const p = insertPattern(doc, bodies, a);
    const each = (v: PatternValues) => v.count * (v.kind === "linear" ? (v.count2 ?? 1) : 1) - 1;
    const total = each(a) * n;
    const numbered = numberPieces(p.doc, copies(p.id, total));
    const picked = copies(p.id, total).filter(() => int(0, 3) > 0);
    for (let k = 0; k < n; k++) if (int(0, 1) === 0) for (let j = 1; j <= each(a); j++) if (!picked.includes(copy(p.id, k * each(a) + j))) picked.push(copy(p.id, k * each(a) + j));
    if (picked.length === 0) continue;
    const m = insertMove(numbered, picked, { ...NO_MOVE, z: 1000 });
    const was = await parts(numbered);
    let next: DesignDocument;
    try {
      next = changedPattern(m.doc, p.id, b);
    } catch (e) {
      assert.match(String(e), /Move 1 uses a copy that Pattern 1 would no longer make/);
      refused++;
      continue;
    }
    const now = await parts({ ...next, timeline: { ...next.timeline, features: next.timeline.features.filter((f) => f.id !== m.id) } });
    const listed = item(next, m.id).intent.parameters.bodies as string[];
    const places = (of: typeof was, ids: readonly string[]) => ids.flatMap((id) => (of.bodies.has(id) ? [`${of.bodies.get(id)!.volume}@${of.bodies.get(id)!.at}`] : [])).sort();
    const expected = bodies.flatMap((_, k) => {
      const volume = (k + 1) ** 3;
      const mine = (of: typeof was) => [...of.bodies].filter(([id, x]) => id.startsWith(`body:${p.id}/`) && x.volume === volume).map(([id]) => id);
      const chosen = mine(was).filter((id) => picked.includes(id));
      if (chosen.length === mine(was).length) return (whole++, places(now, mine(now)));
      some++;
      if (ring) return places(now, chosen.map((id) => copy(p.id, (Number(id.split(":").at(-1)) - 1 - k * each(a)) + k * each(b) + 1)));
      const there = new Set(places(now, mine(now)));
      return places(was, chosen).filter((x) => there.has(x));
    });
    assert.deepEqual(places(now, listed), expected.sort(), `seed ${seed}: ${JSON.stringify([n, a, b, picked])}`);
    assert.equal(new Set(listed).size, listed.length);
    assert.deepEqual(reopened(next), next);
  }
  assert.ok(whole > 15 && some > 15 && refused > 3, `${whole} whole, ${some} some, ${refused} refused`);
});
