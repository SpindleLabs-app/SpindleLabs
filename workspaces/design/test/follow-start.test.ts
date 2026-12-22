// Parts keep their side when the body they follow moves a long way (the gingerbread house, Ben 2026-12-22;
// src/follow-start.ts): a point held 3 mm left of a body's corner is still 3 mm left of it after the corner has moved
// 15 mm, not 3 mm to its right, the nearer answer the bare distance allows and the one the solver used to take without
// a word. `carriedAlong` by hand, then whole rebuilds on the real kernel, hand-worked and seeded random.
import { test } from "node:test";
import assert from "node:assert/strict";
import { nodeKernel } from "../../../packages/testing/src/node-kernel.ts";
import { addConstraint, type NewConstraint } from "../src/constraints.ts";
import { partDocument, type DesignDocument, type Sketch } from "../src/document.ts";
import { drawnFrame, facePlane } from "../src/face-sketch.ts";
import { editFeature } from "../src/feature-edit.ts";
import { carriedAlong } from "../src/follow-start.ts";
import { BodyCache, followedDoc, rebuildTimeline } from "../src/rebuild.ts";
import { addFaceSketch, drawCircle, drawPoint, pinNewPoints } from "../src/sketch.ts";

type XY = readonly [number, number];
const kernel = nodeKernel();

// --- by hand ---

const sketch = (points: Record<string, XY>, constraints: object[], curves: object[] = []): Sketch =>
  ({ id: "s", plane: "origin-xy", points: Object.entries(points).map(([id, [x, y]]) => ({ id, x, y })), curves, constraints: constraints.map((c, i) => ({ id: `c${i}`, ...c })) }) as unknown as Sketch;
const moved = (s: Sketch, id: string, at: XY): Sketch => ({ ...s, points: s.points.map((p) => (p.id === id ? { ...p, x: at[0], y: at[1] } : p)) });
const at = (s: Sketch, id: string): XY => { const p = s.points.find((q) => q.id === id)!; return [p.x, p.y]; };
const close = (got: XY, want: XY, what: string, tol = 1e-9) => assert.ok(Math.hypot(got[0] - want[0], got[1] - want[1]) <= tol, `${what} at ${got}, not ${want}`);

test("hand-worked: a chain of level and upright distances goes along whole; a point tied to nothing stays", () => {
  const s = sketch({ p: [0, 0], a: [-3, 0], b: [-3, 2], loose: [7, 7] }, [
    { kind: "horizontal", a: "p", b: "a" }, { kind: "distance", a: "p", b: "a", value: 3 },
    { kind: "vertical", a: "a", b: "b" }, { kind: "distance", a: "a", b: "b", value: 2 },
  ]);
  const got = carriedAlong(s, moved(s, "p", [-15, 4]), new Set(["p"]));
  assert.deepEqual([at(got, "p"), at(got, "a"), at(got, "b"), at(got, "loose")], [[-15, 4], [-18, 4], [-18, 6], [7, 7]]);
});

test("hand-worked: a slanted distance is followed along its own line only", () => {
  // From (0, 0) to (3, 4), the way (0.6, 0.8). The foot goes 10 right: 6 of it lies along the way, so the least movement
  // that keeps the distance to first order is 6 × (0.6, 0.8) = (3.6, 4.8).
  const s = sketch({ p: [0, 0], a: [3, 4] }, [{ kind: "distance", a: "p", b: "a", value: 5 }]);
  close(at(carriedAlong(s, moved(s, "p", [10, 0]), new Set(["p"])), "a"), [6.6, 8.8], "the end");
});

test("hand-worked: a point fixed in place holds what is tied to it", () => {
  // The slanted distance again, its end now upright under a fixed point: only its height is free, and 0.8 of that lies
  // along the way, so the 6 owed takes 6 / 0.8 = 7.5 up.
  const s = sketch({ p: [0, 0], f: [3, 10], a: [3, 4] }, [
    { kind: "distance", a: "p", b: "a", value: 5 }, { kind: "fix", point: "f", x: 3, y: 10 }, { kind: "vertical", a: "f", b: "a" },
  ]);
  const got = carriedAlong(s, moved(s, "p", [10, 0]), new Set(["p"]));
  close(at(got, "f"), [3, 10], "the fixed point");
  close(at(got, "a"), [3, 11.5], "the end under it");
});

test("the sketch itself comes back when nothing tied has moved, and a loose arc is left to the solver", () => {
  const s = sketch({ p: [0, 0], a: [-3, 0] }, [{ kind: "horizontal", a: "p", b: "a" }]);
  // Along its own level tie: nothing to carry.
  const along = moved(s, "p", [5, 0]);
  assert.equal(carriedAlong(s, along, new Set(["p"])), along);
  const arc = sketch({ p: [10, 0], e: [0, 10], c: [0, 0] }, [], [{ id: "k", kind: "arc", start: "p", end: "e", centre: "c" }]);
  const gone = moved(arc, "p", [-6, 0]);
  assert.equal(carriedAlong(arc, gone, new Set(["p"])), gone);
});

// --- on the real kernel ---

/** A 100 × 60 × 20 box with a sketch on its top: a point on the back right corner (100, 60), following it, then each of `steps` from the one before (level or upright, its length held), and a 1 mm hole's circle round the last. */
async function chain(steps: readonly XY[]): Promise<{ doc: DesignDocument; id: string; points: string[] }> {
  const { doc: onTop, id } = addFaceSketch(partDocument("box", 100, 60, 20), { plane: facePlane("feature-1", "top"), feature: "feature-1" }, drawnFrame([0, 0, 1], [50, 30, 20]));
  const content = (d: DesignDocument) => d.sketches.find((s) => s.id === id)!;
  let doc = pinNewPoints(onTop, drawPoint(onTop, id, [100, 60]).doc, id, [{ at: [100, 60], kind: "endpoint", name: "back+right&back+top&right+top", feature: "feature-1" }]);
  const points = [content(doc).points[0].id];
  let here: XY = [100, 60];
  for (const [dx, dy] of steps) {
    here = [here[0] + dx, here[1] + dy];
    doc = drawPoint(doc, id, [here[0], here[1]]).doc;
    points.push(content(doc).points.at(-1)!.id);
    const [a, b] = points.slice(-2);
    const ties: NewConstraint[] = [{ kind: dy === 0 ? "horizontal" : "vertical", a, b }, { kind: "distance", a, b, value: Math.abs(dx + dy) }];
    for (const c of ties) {
      const got = await addConstraint(kernel, doc, id, c);
      assert.ok("doc" in got, JSON.stringify(got));
      doc = got.doc;
    }
  }
  const ring = drawCircle(doc, id, points.at(-1)!, 0.5);
  return { doc: ring.doc, id, points };
}

/** Where each of the chain's points is after the box is made `width` × `depth`, and the sketch's warning if any. */
async function after(c: Awaited<ReturnType<typeof chain>>, width: number, depth: number) {
  const edited = editFeature(c.doc, "feature-1", { width, depth });
  const build = await rebuildTimeline(edited, new BodyCache(kernel), kernel);
  const r = build.results[c.id];
  const s = followedDoc(edited, build).sketches.find((x) => x.id === c.id)!;
  return { points: c.points.map((p) => at(s, p)), warning: r.status === "built" ? r.constraints?.message : r.status };
}

test("hand-worked: a circle 3 mm left of a corner that moves 15 mm left stays 3 mm left of it", async () => {
  const c = await chain([[-3, 0]]);
  // The corner goes from (100, 60) to (85, 60): the circle's middle from 97 to 82. (The other answer, 88, is nearer to
  // where it was: before 2026-12-22 the rebuild took it and said nothing.)
  const got = await after(c, 85, 60);
  assert.equal(got.warning, undefined);
  assert.deepEqual(got.points, [[85, 60], [82, 60]]);
});

test("seeded random: chains of level and upright distances move whole with their corner, however far it goes", async () => {
  let seed = 20261222;
  const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (let n = 0; n < 40; n++) {
    const steps = Array.from({ length: 1 + Math.floor(rnd() * 4) }, (_, i): XY => {
      const d = Math.round((rnd() < 0.5 ? -1 : 1) * (0.5 + rnd() * 12) * 100) / 100;
      return (i + n) % 2 === 0 ? [d, 0] : [0, d];
    });
    const [w, d] = [Math.round(20 + rnd() * 200), Math.round(20 + rnd() * 150)];
    const got = await after(await chain(steps), w, d);
    assert.equal(got.warning, undefined, `case ${n}`);
    // The model: every point where it was, moved as the corner moved.
    let want: XY = [w, d];
    close(got.points[0], want, `case ${n} corner`);
    steps.forEach(([dx, dy], i) => {
      want = [want[0] + dx, want[1] + dy];
      close(got.points[i + 1], want, `case ${n} (${w} × ${d}) point ${i + 1} of ${JSON.stringify(steps)}`, 1e-6);
    });
  }
});
