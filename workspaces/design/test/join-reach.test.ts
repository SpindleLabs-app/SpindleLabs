// What a Join says it did, held to what it did (beginner runs, 22 Dec 2026).
// An Extrude Join with several bodies ticked that reaches only some of them
// said "Body 2 and Extrude 1 add nothing to Body 1", though it was joined to
// Body 2; and a Combine's Join of bodies that don't meet said they were
// joined, though they stay apart. Built by the real rebuild on the real
// kernel; what meets what is worked by hand from the boxes' corners.

import { test } from "node:test";
import assert from "node:assert/strict";
import { nodeKernel } from "../../../packages/testing/src/node-kernel.ts";
import { insertCombine } from "../src/combine.ts";
import { combineDoneWords } from "../src/combine-panel.ts";
import { askWords, checkedItem, type Asking } from "../src/cut-ask.ts";
import { insertPreset, partDocument, type DesignDocument } from "../src/document.ts";
import { extrudeSketch } from "../src/extrude.ts";
import { missWords } from "../src/misses.ts";
import { insertMove, NO_MOVE } from "../src/move.ts";
import { missesMessage } from "../src/rebuild.ts";
import { addSketch, drawRectangle } from "../src/sketch.ts";

const kernel = nodeKernel();
const NAMES = ["Body 1", "Body 2", "Body 3"];

/** Boxes 20 × 20 × 20 with y 0..20 and z 0..20, the k-th from x = `at[k]`: Body 1, Body 2, … */
function row(...at: number[]): { doc: DesignDocument; bodies: string[] } {
  let doc = partDocument("box", 20, 20, 20);
  const bodies = [`body:${doc.timeline.features[0].id}`];
  for (const x of at.slice(1)) {
    const b = insertPreset(doc, "box", 20, 20, 20);
    bodies.push(`body:${b.id}`);
    doc = insertMove(b.doc, [`body:${b.id}`], { ...NO_MOVE, x }).doc;
  }
  return { doc, bodies };
}

/** A block x0..x1, y 5..15, `h` up from XY (z 0), joined to every body of `r`: OK's check, the row's words and the question. */
async function joined(r: ReturnType<typeof row>, x0: number, x1: number, h = 10) {
  const s = addSketch(r.doc);
  const made = extrudeSketch(drawRectangle(s.doc, s.id, [x0, 5], [x1, 15]).doc, s.id, Math.abs(h), h < 0, undefined, { operation: "join", bodies: r.bodies });
  const got = await checkedItem(kernel, made.doc, made.id);
  assert.equal(got.refused, null);
  const f = made.doc.timeline.features.find((x) => x.id === made.id)!;
  const own = `body:${made.id}`;
  const name = (b: string) => (r.bodies.includes(b) ? NAMES[r.bodies.indexOf(b)] : "Extrude 1");
  const asking: Asking = { kind: "extrude", label: "Extrude 1", own };
  return { misses: got.misses, row: got.misses.length === 0 ? "" : missesMessage(made.doc, f, got.misses, "join"), ask: got.misses.length === 0 ? null : askWords("join", got.misses, name, asking) };
}

test("an Extrude Join that reaches only the second body says which it joins and which it doesn't", async () => {
  // Body 1 x 0..20, Body 2 x 40..60; the block x 35..50 overlaps only Body 2 (40..50).
  const { row: words, ask } = await joined(row(0, 40), 35, 50);
  assert.equal(words, "Extrude 1 joins Body 2 but doesn't reach Body 1");
  assert.deepEqual(ask, {
    heading: "This joins Body 2, not Body 1",
    words: "Extrude 1 doesn't reach Body 1, so it is joined to Body 2 only. Join Body 2 anyway, or cancel and change it?",
    go: "Join Body 2",
  });
});

test("one that reaches only the first says so, and with three bodies each is on its own side", async () => {
  // The block x 10..30 overlaps only Body 1 (10..20): "Body 2 adds nothing to Body 1" before.
  assert.equal((await joined(row(0, 40), 10, 30)).row, "Extrude 1 joins Body 1 but doesn't reach Body 2");
  // Body 3 x 80..100; the block x 50..90 overlaps Body 2 (50..60) and Body 3 (80..90).
  assert.equal((await joined(row(0, 40, 80), 50, 90)).row, "Extrude 1 joins Body 2 and Body 3 but doesn't reach Body 1");
});

test("reaching every body asks nothing; reaching none, or lying inside one, still adds nothing", async () => {
  // x 10..50 overlaps both (10..20 and 40..50).
  assert.deepEqual((await joined(row(0, 40), 10, 50)).misses, []);
  // x 25..35 lies in the gap, touching neither.
  const none = await joined(row(0, 40), 25, 35);
  assert.equal(none.row, "Extrude 1 adds nothing: it doesn't reach Body 1 or Body 2");
  assert.equal(none.ask?.heading, "The join adds nothing");
  // x 45..55, z 0..10 is wholly in Body 2 (z 0..20), flush with its bottom: no material added anywhere.
  const inside = await joined(row(0, 40), 45, 55);
  assert.equal(inside.row, "Extrude 1 adds nothing: it lies wholly inside Body 2");
  assert.equal(inside.ask?.words, "Extrude 1 lies wholly inside Body 2, so joining it adds nothing. It may point the wrong way: Flip turns it round. Join anyway, or cancel and change it?");
  // The same in Body 1.
  assert.equal((await joined(row(0, 40), 5, 15)).row, "Extrude 1 adds nothing: it lies wholly inside Body 1");
});

test("seeded: 40 blocks along the row are told as intervals tell them", async () => {
  // Bodies on x 0..20 and 40..60. The block a..b (z 0..10, y 5..15 always in their span) meets a body when the two
  // intervals overlap or touch, and adds nothing when it lies wholly within one.
  let seed = 20261222;
  const rnd = (n: number) => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff), (seed >> 12) % n);
  const seen: Record<string, number> = {};
  for (let n = 0; n < 40; n++) {
    const a = 5 * (rnd(16) - 2), b = a + 5 * (1 + rnd(9));
    const spans = [[0, 20], [40, 60]];
    const meets = spans.map(([p, q]) => a <= q && b >= p);
    const within = spans.map(([p, q]) => a >= p && b <= q);
    const [hit, miss] = [NAMES.filter((_, i) => meets[i]), NAMES.slice(0, 2).filter((_, i) => !meets[i])];
    const want = within.includes(true)
      ? `Extrude 1 adds nothing: it lies wholly inside ${NAMES[within.indexOf(true)]}`
      : miss.length === 0
        ? ""
        : hit.length === 0
          ? "Extrude 1 adds nothing: it doesn't reach Body 1 or Body 2"
          : `Extrude 1 joins ${hit[0]} but doesn't reach ${miss[0]}`;
    assert.equal((await joined(row(0, 40), a, b)).row, want, `block x ${a}..${b}`);
    const kind = want.replace(/Body \d/g, "Body").replace("Body or Body", "Body");
    seen[kind] = (seen[kind] ?? 0) + 1;
  }
  assert.equal(Object.keys(seen).length, 4, `every kind reached: ${JSON.stringify(seen)}`);
});

test("a Join of one body keeps its words", () => {
  const name = () => "Body 1";
  assert.equal(missWords("Extrude 1", "join", [{ target: "b1", tools: ["own"] }], name, "own"), "Extrude 1 adds nothing: it doesn't reach Body 1");
});

test("after a Combine's Join: the pieces really left are counted, not called joined", async () => {
  const left = async (at: number[]) => {
    const { doc, bodies } = row(...at);
    const made = insertCombine(doc, bodies[0], bodies.slice(1), "join", false);
    return (await checkedItem(kernel, made.doc, made.id)).pieces;
  };
  // x 0..20 and 40..60 don't meet: 2 pieces. 0..20 and 10..30 overlap: 1. 0..20, 10..30 and 60..80: 2.
  assert.equal(await left([0, 40]), 2);
  assert.equal(await left([0, 10]), 1);
  assert.equal(await left([0, 10, 60]), 2);
  assert.equal(combineDoneWords("Combine 1", "join", "Body 1", ["Body 2"], false, 2), "Combine 1: still 2 separate pieces: they don't touch. Undo puts it back as it was.");
  assert.equal(combineDoneWords("Combine 1", "join", "Body 1", ["Body 2", "Body 3"], false, 2), "Combine 1: still 2 separate pieces: not all of them touch. Undo puts it back as it was.");
  assert.equal(combineDoneWords("Combine 1", "join", "Body 1", ["Body 2"], true, 2), "Combine 1: still 2 separate pieces: they don't touch. The tool was kept. Undo puts it back as it was.");
  assert.equal(combineDoneWords("Combine 1", "join", "Body 1", ["Body 2"], false, 1), "Combine 1: Body 2 joined to Body 1 and used up. Undo puts it back as it was.");
  // A Cut that leaves two pieces is a Cut that worked.
  assert.equal(combineDoneWords("Combine 1", "cut", "Body 1", ["Body 2"], false, 2), "Combine 1: Body 2 cut from Body 1 and used up. Undo puts it back as it was.");
});
