// Flip on an extrude with sketches and extrudes on its ends (bug-reports #75, the last open item): they turn round with
// it (Design data version 38). A block 20 × 20 × 10 up from z = 0, a peg 4 × 4 × 5 out of its top and one 6 × 2 × 3 out of
// its bottom. Every place by hand: flipped, the block is z −10..0, its "end" at z −10 looking down and its "start" at z 0
// looking up, so the top's peg is z −15..−10 and the bottom's z 0..3, each at the x and y it was drawn at.
import { test } from "node:test";
import assert from "node:assert/strict";
import { nodeKernel } from "../../../packages/testing/src/node-kernel.ts";
import { DESIGN_VERSION, readDesignDocument, type DesignDocument } from "../src/document.ts";
import { extrudeSketch, setExtrudeDistance, setExtrudeFlip } from "../src/extrude.ts";
import { drawnFrame, facePlane } from "../src/face-sketch.ts";
import { insertMove, NO_MOVE } from "../src/move.ts";
import { BodyCache, followedDoc, rebuildTimeline } from "../src/rebuild.ts";
import { addFaceSketch, addSketch, drawRectangle, sketchSide } from "../src/sketch.ts";

const kernel = nodeKernel();
type Box = [number[], number[]];

/** `doc` rebuilt as the workspace does: what it settles to, and each body's bounds, 1e-9 mm. */
async function built(doc: DesignDocument): Promise<{ doc: DesignDocument; boxes: Record<string, Box> }> {
  const cache = new BodyCache(kernel);
  try {
    const build = await rebuildTimeline(doc, cache, kernel);
    const boxes: Record<string, Box> = {};
    const round = (v: readonly number[]) => v.map((x) => Math.round(x * 1e9) / 1e9 + 0);
    for (const [id, b] of Object.entries(build.bodies)) {
      const { bounds } = await cache.view(b.handle);
      boxes[id] = [round(bounds[0]), round(bounds[1])];
    }
    return { doc: followedDoc(doc, build), boxes };
  } finally {
    await cache.close();
  }
}

/** The block with a peg out of each end. */
function pegged(): { doc: DesignDocument; block: string; top: string; bottom: string; sketches: [string, string] } {
  const s = addSketch({ version: DESIGN_VERSION, nextId: 1, profiles: [], sketches: [], timeline: { features: [] }, bodies: [], nextBody: 1 } as DesignDocument);
  const block = extrudeSketch(drawRectangle(s.doc, s.id, [0, 0], [20, 20]).doc, s.id, 10);
  const up = addFaceSketch(block.doc, { plane: facePlane(block.id, "end"), feature: block.id }, drawnFrame([0, 0, 1], [10, 10, 10]));
  const top = extrudeSketch(drawRectangle(up.doc, up.id, [2, 3], [6, 7]).doc, up.id, 5);
  const down = addFaceSketch(top.doc, { plane: facePlane(block.id, "start"), feature: block.id }, drawnFrame([0, 0, -1], [10, 10, 0]));
  const bottom = extrudeSketch(drawRectangle(down.doc, down.id, [10, 12], [16, 14]).doc, down.id, 3);
  return { doc: bottom.doc, block: block.id, top: top.id, bottom: bottom.id, sketches: [up.id, down.id] };
}
const body = (id: string) => `body:${id}`;

test("Flip turns the pegs on both ends round with the block, and Flip again puts them back", async () => {
  const p = pegged();
  const before = await built(p.doc);
  const first = { [body(p.block)]: [[0, 0, 0], [20, 20, 10]], [body(p.top)]: [[2, 3, 10], [6, 7, 15]], [body(p.bottom)]: [[10, 12, -3], [16, 14, 0]] };
  assert.deepEqual(before.boxes, first);
  assert.equal(before.doc, p.doc, "nothing to settle");
  const flipped = await built(setExtrudeFlip(before.doc, true, p.block));
  const turned = { [body(p.block)]: [[0, 0, -10], [20, 20, 0]], [body(p.top)]: [[2, 3, -15], [6, 7, -10]], [body(p.bottom)]: [[10, 12, 0], [16, 14, 3]] };
  assert.deepEqual(flipped.boxes, turned);
  // What is saved says which side each sketch is on now, and opens the same.
  assert.deepEqual(p.sketches.map((s) => [sketchSide(p.doc, s), sketchSide(flipped.doc, s)]), [[1, -1], [-1, 1]]);
  const again = await built(readDesignDocument(JSON.parse(JSON.stringify(flipped.doc))));
  assert.deepEqual(again.boxes, turned);
  assert.deepEqual(again.doc, flipped.doc);
  const back = await built(setExtrudeFlip(flipped.doc, false, p.block));
  assert.deepEqual(back.boxes, first);
  assert.deepEqual(back.doc, p.doc);
});

test("a peg's own Flip, length and a Move of the block work the same after the block is flipped", async () => {
  const p = pegged();
  const flipped = (await built(setExtrudeFlip(p.doc, true, p.block))).doc;
  // The top's peg, now under the block, turned into it: z −10..−5. Made 8 long outward: z −18..−10.
  assert.deepEqual((await built(setExtrudeFlip(flipped, true, p.top))).boxes[body(p.top)], [[2, 3, -10], [6, 7, -5]]);
  assert.deepEqual((await built(setExtrudeDistance(flipped, 8, p.top))).boxes[body(p.top)], [[2, 3, -18], [6, 7, -10]]);
  // The block made 25 deep: its far end at z −25, the peg z −30..−25.
  assert.deepEqual((await built(setExtrudeDistance(flipped, 25, p.block))).boxes[body(p.top)], [[2, 3, -30], [6, 7, -25]]);
  // The block turned half round about the x axis before its pegs are drawn is not a Flip: the side stays, the body turns.
  const moved = insertMove(p.doc, [body(p.block)], { ...NO_MOVE, turnX: 180 });
  assert.deepEqual((await built(moved.doc)).boxes[body(p.top)], [[2, 3, 10], [6, 7, 15]], "a Move after the pegs moves the block alone");
});

test("a file from before version 38 looks as it was saved: flipped, its pegs stay in the block; not flipped, its next Flip carries them", async () => {
  const p = pegged();
  const old = (doc: DesignDocument) => readDesignDocument({ ...JSON.parse(JSON.stringify(doc)), version: 37 });
  // Saved flipped by the old rule: each sketch still on the side it was drawn, so its peg goes into the block.
  const inside = { [body(p.block)]: [[0, 0, -10], [20, 20, 0]], [body(p.top)]: [[2, 3, -10], [6, 7, -5]], [body(p.bottom)]: [[10, 12, -3], [16, 14, 0]] };
  const saved = await built(old(setExtrudeFlip(p.doc, true, p.block)));
  assert.deepEqual(saved.boxes, inside);
  assert.deepEqual(saved.doc.sketches.filter((s) => s.face).map((s) => s.face!.sided), [true, true], "still marked");
  assert.deepEqual((await built(readDesignDocument(JSON.parse(JSON.stringify(saved.doc))))).boxes, inside, "saved again and opened");
  // Turned back, the pegs are out of the block and the marks go; from then on Flip carries them.
  const back = await built(setExtrudeFlip(saved.doc, false, p.block));
  assert.deepEqual(back.boxes[body(p.top)], [[2, 3, 10], [6, 7, 15]]);
  assert.deepEqual(back.doc, p.doc);
  // Saved not flipped: nothing looks different, the marks go on the first rebuild, and Flip carries the pegs.
  const plain = await built(old(p.doc));
  assert.deepEqual(plain.doc, p.doc);
  assert.deepEqual((await built(setExtrudeFlip(plain.doc, true, p.block))).boxes[body(p.top)], [[2, 3, -15], [6, 7, -10]]);
});

test("the mark is only version 38's, and only ever true", () => {
  const p = pegged();
  const marked = (version: number, sided: unknown) => {
    const d = JSON.parse(JSON.stringify(p.doc));
    d.version = version;
    d.sketches.find((s: { face?: object }) => s.face).face.sided = sided;
    return d;
  };
  assert.equal(readDesignDocument(marked(38, true)).sketches[1].face!.sided, true);
  assert.throws(() => readDesignDocument(marked(38, false)), /sided must be true or left out/);
  assert.throws(() => readDesignDocument(marked(37, true)), /drawn before version 38, which only version 38 marks/);
});

test("seeded: 40 towers of prisms on each other's ends, flipped at random, stand where plain arithmetic puts them", async () => {
  const seed = Number(process.env.FISSION_SEED ?? 20261225);
  let state = seed;
  const r = () => ((state = (state * 48271) % 2147483647) - 1) / 2147483646;
  const int = (n: number) => Math.floor(r() * n);
  for (let t = 0; t < 40; t++) {
    // Each prism stands on z = 0 (the first) or on an end of an earlier one, `h` long, turned round when `flip`.
    type Prism = { id: string; on: number; end: boolean; h: number; flip: boolean };
    /** Where each starts and the way it goes: out of the end it stands on, the other way when flipped. */
    const model = (all: readonly Prism[]) => {
      const at: { from: number; way: number; to: number }[] = [];
      for (const p of all) {
        const under = at[p.on];
        const [from, out] = under === undefined ? [0, 1] : p.end ? [under.to, under.way] : [under.from, -under.way];
        const way = p.flip ? -out : out;
        at.push({ from, way, to: from + way * p.h });
      }
      return at;
    };
    const s = addSketch({ version: DESIGN_VERSION, nextId: 1, profiles: [], sketches: [], timeline: { features: [] }, bodies: [], nextBody: 1 } as DesignDocument);
    const h0 = 1 + int(9);
    const e = extrudeSketch(drawRectangle(s.doc, s.id, [0, 0], [20, 20]).doc, s.id, h0);
    let doc = e.doc;
    const prisms: Prism[] = [{ id: e.id, on: -1, end: false, h: h0, flip: false }];
    const place = (p: Prism, k: number) => [k, 20 - k, ...[model(prisms)[k].from, model(prisms)[k].to].sort((a, b) => a - b)];
    for (let k = 1; k < 2 + int(3); k++) {
      const [on, end] = [int(prisms.length), r() < 0.5];
      const under = model(prisms)[on];
      const f = addFaceSketch(doc, { plane: facePlane(prisms[on].id, end ? "end" : "start"), feature: prisms[on].id }, drawnFrame([0, 0, end ? under.way : -under.way], [10, 10, end ? under.to : under.from]));
      const h = 1 + int(9);
      const flip = r() < 0.25;
      const x = extrudeSketch(drawRectangle(f.doc, f.id, [k, k], [20 - k, 20 - k]).doc, f.id, h, flip);
      doc = x.doc;
      prisms.push({ id: x.id, on, end, h, flip });
    }
    for (let edit = 0; edit < 4; edit++) {
      const got = await built(doc);
      for (const [k, p] of prisms.entries()) {
        const [lo, hi] = got.boxes[body(p.id)];
        assert.deepEqual([lo[0], hi[0], lo[2], hi[2]], place(p, k), `seed ${seed} tower ${t} edit ${edit} prism ${k} of ${JSON.stringify(prisms)}`);
      }
      const turned = prisms[int(prisms.length)];
      turned.flip = !turned.flip;
      doc = setExtrudeFlip(got.doc, turned.flip, turned.id);
    }
  }
});
