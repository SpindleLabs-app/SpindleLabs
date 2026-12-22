// Bug-reports #75 M8-2: typing a size could turn a rounded corner inside out, and nothing said so, though the same turn is
// refused when it comes from a drag (SL #612, #630) or a rebuild. Now a size that lands there is solved again from the
// sketch stretched to it, which keeps the far corners as they were, and one that still turns an arc is refused in words,
// with nothing changed.
//
// The plate, 40 × 30 with its two right corners rounded by r 5, as the Line and Tangent arc tools draw it, its sides held
// level and upright: (5, 0)–(35, 0), round (35, 5) to (40, 5), –(40, 25), round (35, 25) to (35, 30), –(0, 30), –(0, 0),
// –(5, 0). Its first corner's radius is sized 5, then its bottom line, 30 long as drawn, takes other sizes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { seeded } from "../../../packages/testing/src/index.ts";
import { nodeKernel } from "../../../packages/testing/src/node-kernel.ts";
import { addConstraint, changeDimension, type Added } from "../src/constraints.ts";
import { partDocument, type DesignDocument, type Sketch } from "../src/document.ts";
import { cornerTurned, turnedOver } from "../src/point-drag.ts";
import { clickAt, startTool } from "../src/sketch-tool.ts";
import { addSketch, drawArc, drawLine } from "../src/sketch.ts";

const kernel = nodeKernel();
const LINEAR = 1e-5;
const TURNS = /would turn an arc inside out, so it can't be (added|changed)\.$/;
const places = (s: Sketch) => new Map(s.points.map((p) => [p.id, [p.x, p.y] as const]));
const idAt = (s: Sketch, x: number, y: number) => s.points.find((p) => Math.hypot(p.x - x, p.y - y) < 1e-9)!.id;

/** The signed area inside the sketch's one loop, its lines and arcs in the order drawn (shoelace, and each arc's segment ½r²(θ − sin θ)). */
function area(s: Sketch): number {
  const at = places(s);
  let sum = 0;
  for (const c of s.curves) {
    if (c.kind === "circle") continue;
    const [a, b] = [at.get(c.start)!, at.get(c.end)!];
    sum += (a[0] * b[1] - a[1] * b[0]) / 2;
    if (c.kind !== "arc") continue;
    const m = at.get(c.centre)!;
    const r = Math.hypot(a[0] - m[0], a[1] - m[1]);
    const turn = (((Math.atan2(b[1] - m[1], b[0] - m[0]) - Math.atan2(a[1] - m[1], a[0] - m[0])) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
    sum += (r * r * (turn - Math.sin(turn))) / 2;
  }
  return sum;
}

/** The plate w × h with its right corners rounded by r, drawn by the tools' clicks. */
function rounded(w = 40, h = 30, r = 5) {
  const s = addSketch(partDocument("box", 4, 3, 2));
  let doc = s.doc;
  const draw = (tool: "line" | "tangent", ...clicks: [number, number][]) => {
    let t = startTool(tool, s.id);
    for (const c of clicks) ({ doc, tool: t } = clickAt(doc, t, c));
  };
  draw("line", [r, 0], [w - r, 0]);
  draw("tangent", [w - r, 0], [w, r]);
  draw("line", [w, r], [w, h - r]);
  draw("tangent", [w, h - r], [w - r, h]);
  draw("line", [w - r, h], [0, h], [0, 0], [r, 0]);
  assert.equal(doc.sketches[0].points.length, 9, "seven corners and two centres");
  assert.equal(doc.sketches[0].constraints.length, 5, "every line held level or upright");
  return { doc, sketch: s.id };
}
const sketchOf = (d: DesignDocument) => d.sketches[0];
const taken = (a: Added) => {
  assert.ok("doc" in a, "refused" in a ? a.refused : "");
  return a;
};
/** No arc of `now` turned over against `was`, by the drag's own rules. */
const upright = (was: Sketch, now: Sketch) => turnedOver(was, places(was), places(now)) === null && cornerTurned(was, places(was), places(now), true) === null;

/** The plate with its corner's radius sized 5 and its bottom line 30, which `size` then changes; `also` draws more before. */
async function sized(also: (doc: DesignDocument, sketch: string) => Promise<DesignDocument> = async (d) => d) {
  const { doc: plate, sketch } = rounded();
  const doc = await also(plate, sketch);
  const s = sketchOf(doc);
  const radius = taken(await addConstraint(kernel, doc, sketch, { kind: "distance", a: idAt(s, 35, 5), b: idAt(s, 35, 0), value: 5 }));
  const ends = { a: idAt(s, 5, 0), b: idAt(s, 35, 0) };
  const bottom = taken(await addConstraint(kernel, radius.doc, sketch, { kind: "distance", ...ends, value: 30 }));
  return { radius: radius.doc, doc: bottom.doc, sketch, ends, id: bottom.id };
}

test("hand-worked: the bottom of a rounded plate typed 15 or 60, new or changed: the plate is that much shorter or longer, its corners as they were", async () => {
  const at = await sized();
  // 40 × 30 less two corners' (r² − πr²/4) each.
  const corners = 2 * (25 - (25 * Math.PI) / 4);
  assert.ok(Math.abs(area(sketchOf(at.doc)) - (1200 - corners)) < 1e-9);
  for (const value of [15, 60]) {
    // The bottom starts at x 5 and a corner ends it: 5 + value + 5 across.
    for (const got of [await addConstraint(kernel, at.radius, at.sketch, { kind: "distance", ...at.ends, value }), await changeDimension(kernel, at.doc, at.sketch, at.id, value)]) {
      assert.ok("doc" in got, `${value}: refused`);
      const now = sketchOf(got.doc);
      assert.ok(Math.abs(area(now) - ((value + 10) * 30 - corners)) < 1e-3, `${value}: ${area(now)}`);
      const want = new Map(sketchOf(at.doc).points.map((p) => [p.id, [p.x > 5 ? p.x + value - 30 : p.x, p.y]]));
      for (const p of now.points) assert.ok(Math.hypot(p.x - want.get(p.id)![0], p.y - want.get(p.id)![1]) <= LINEAR, `${value}: ${p.id} at ${p.x}, ${p.y}`);
    }
  }
});

test("a size solved from the stretched sketch moves nothing that isn't joined to it, and nothing fixed", async () => {
  // A line past the plate's far end on its own, and the plate's top left corner fixed.
  const at = await sized(async (doc, sketch) => {
    const more = drawLine(doc, sketch, [80, 3], [90, 7]).doc;
    return taken(await addConstraint(kernel, more, sketch, { kind: "fix", point: idAt(sketchOf(more), 35, 30) })).doc;
  });
  const [alone, fixed] = [idAt(sketchOf(at.doc), 80, 3), idAt(sketchOf(at.doc), 35, 30)];
  for (const value of [15, 60]) {
    const got = await changeDimension(kernel, at.doc, at.sketch, at.id, value);
    assert.ok("doc" in got, `${value}: refused`);
    assert.deepEqual(places(sketchOf(got.doc)).get(alone), [80, 3], `${value}`);
    const f = places(sketchOf(got.doc)).get(fixed)!;
    assert.ok(Math.hypot(f[0] - 35, f[1] - 30) <= LINEAR, `${value}: the fixed corner went to ${f}`);
    assert.ok(upright(sketchOf(at.doc), sketchOf(got.doc)), `${value}`);
  }
});

test("hand-worked: a constraint no arrangement takes without turning an arc is refused in words", async () => {
  // Centre (0, 0), r 10, from 15° the long way round to −15°: a turn of 330°. Its ends upright of each other, and then its
  // end upright of its centre, puts all three on one upright line: a turn of 180° or none, 150° or more from 330°.
  const s = addSketch(partDocument("box", 4, 3, 2));
  const [x, y] = [10 * Math.cos(Math.PI / 12), 10 * Math.sin(Math.PI / 12)];
  const drawn = drawArc(s.doc, s.id, [x, y], [x, -y], [0, 0]).doc;
  const [start, end, centre] = [idAt(sketchOf(drawn), x, y), idAt(sketchOf(drawn), x, -y), idAt(sketchOf(drawn), 0, 0)];
  const level = taken(await addConstraint(kernel, drawn, s.id, { kind: "vertical", a: start, b: end }));
  const got = await addConstraint(kernel, level.doc, s.id, { kind: "vertical", a: end, b: centre });
  assert.ok("refused" in got);
  assert.equal(got.refused, "That vertical constraint would turn an arc inside out, so it can't be added.");
});

test("a constraint the first solve would turn an arc for is taken with the other point held", async () => {
  // A half circle of r 10 but 20° more, its start at 45°: its start made upright of its centre is an eighth of a turn away.
  const s = addSketch(partDocument("box", 4, 3, 2));
  let taking = 0;
  for (let k = 0; k < 72; k++) {
    const [a, b] = [(k * 5 * Math.PI) / 180, ((k * 5 + 200) * Math.PI) / 180];
    const drawn = drawArc(s.doc, s.id, [10 * Math.cos(a), 10 * Math.sin(a)], [10 * Math.cos(b), 10 * Math.sin(b)], [0, 0]).doc;
    const arc = sketchOf(drawn).curves[0];
    assert.ok(arc.kind === "arc");
    const got = await addConstraint(kernel, drawn, s.id, { kind: "vertical", a: arc.start, b: arc.centre });
    if ("refused" in got) continue;
    assert.ok(upright(sketchOf(drawn), sketchOf(got.doc)), `${k * 5}°`);
    taking++;
  }
  assert.ok(taking > 60, `${taking} of 72`); // 66 when written, 60 with the first solve alone
});

test("a size every solve turns an arc for is refused in words, not kept trying, and nothing changes", async () => {
  const same = await sized();
  // A solver stuck on the other branch: its first answer, the turned one, whatever it is asked next.
  let first: unknown;
  let calls = 0;
  const stuck = { call: async (...args: Parameters<typeof kernel.call>) => (calls++, (first ??= await kernel.call(...args))) } as unknown as typeof kernel;
  const before = structuredClone(same.doc);
  const got = await changeDimension(stuck, same.doc, same.sketch, same.id, 60);
  assert.deepEqual(got, { refused: "That dimension would turn an arc inside out, so it can't be changed.", fighting: [] });
  assert.deepEqual(same.doc, before);
  assert.equal(calls, 3, "as typed, then stretched with its end held and with nothing held");
});

test("seeded: sizes typed on rounded plates never turn a corner over against the plate before, and hold", async () => {
  const { next: random } = seeded(7582n);
  let changed = 0;
  let refused = 0;
  for (let n = 0; n < 150; n++) {
    const r = 2 + Math.round(random() * 8);
    const plate = rounded(3 * r + 10 + Math.round(random() * 40), 3 * r + 5 + Math.round(random() * 30), r);
    let at = plate.doc;
    for (let k = 0; k < 4; k++) {
      const s = sketchOf(at);
      const c = s.curves[Math.floor(random() * s.curves.length)];
      if (c.kind === "circle") continue;
      const [a, b] = c.kind === "arc" ? [c.centre, random() < 0.5 ? c.start : c.end] : [c.start, c.end];
      const long = (q: Sketch) => Math.hypot(places(q).get(a)![0] - places(q).get(b)![0], places(q).get(a)![1] - places(q).get(b)![1]);
      const value = long(s) * (0.3 + random() * 2);
      const got = await addConstraint(kernel, at, plate.sketch, { kind: "distance", a, b, value });
      if ("refused" in got) {
        if (TURNS.test(got.refused)) refused++;
        continue;
      }
      const now = sketchOf(got.doc);
      assert.ok(upright(s, now), `${n}.${k}: a corner turned over`);
      assert.ok(Math.abs(long(now) - value) <= LINEAR, `${n}.${k}`);
      at = got.doc;
      changed++;
    }
  }
  assert.ok(changed > 400, `${changed} changed`);
  assert.ok(refused <= 5, `${refused} refused for their arcs`); // 1 of 469 when written: a refusal is the last resort
});
