// Corners that stay together (sketch-join.ts, and point-drag.ts startDrag,
// dropTarget and landOn) on the real kernel's solver: the report's own case
// (each line with its own two points, a corner dragged), hand-worked joins
// and separations, what is never joined, the reach at 0.9× and 1.1×, a
// point whose edge is gone, and seeded sketches in which a drag must never
// part a corner.
import { test } from "node:test";
import assert from "node:assert/strict";
import { seeded } from "../../../packages/testing/src/index.ts";
import { nodeKernel } from "../../../packages/testing/src/node-kernel.ts";
import { addConstraint, changeDimension, MIN_FEATURE } from "../src/constraints.ts";
import { curvePoints, partDocument, type DesignDocument, type Sketch, type SketchConstraint, type SketchCurve } from "../src/document.ts";
import type { EdgeTarget } from "../src/face-edges.ts";
import { ARC_TURNED, dragTo, dropTarget, FIXED_POINT, grabProblem, landOn, lostPins, ON_FOLLOWED, PINNED_POINT, startDrag } from "../src/point-drag.ts";
import { addSketch, drawRectangle } from "../src/sketch.ts";
import { curveToSeparate, joinedCorners, joinPoints, joinProblem, JOIN_DOUBLE, JOIN_SELF, JOIN_SIZED, separated, SEPARATE_PROJECTED } from "../src/sketch-join.ts";

const kernel = nodeKernel();
type XY = [number, number];

/** A design whose Sketch 1 holds these points (by name) and curves. */
function design(points: Record<string, XY>, curves: SketchCurve[], constraints: SketchConstraint[] = [], rest: Partial<Sketch> = {}): { doc: DesignDocument; id: string } {
  const s = addSketch(partDocument("box", 40, 30, 20));
  const sketch: Sketch = { ...s.doc.sketches.find((q) => q.id === s.id)!, points: Object.entries(points).map(([id, [x, y]]) => ({ id, x, y })), curves, constraints, ...rest };
  return { id: s.id, doc: { ...s.doc, nextId: 1000, sketches: [sketch] } };
}
const line = (id: string, start: string, end: string): SketchCurve => ({ id, kind: "line", start, end });
const sketchOf = (doc: DesignDocument, id: string) => doc.sketches.find((s) => s.id === id)!;
const at = (s: Sketch, p: string): XY => {
  const q = s.points.find((x) => x.id === p)!;
  return [q.x, q.y];
};
/** Where each curve's ends are, by curve id. */
const ends = (s: Sketch) => Object.fromEntries(s.curves.map((c) => [c.id, curvePoints(c).map((p) => at(s, p))]));
const ok = <T extends object>(r: T | { refused: string }): T => {
  assert.ok(!("refused" in r), "refused" in r ? String(r.refused) : "");
  return r as T;
};

/** The report's shape: a square (0, 0)–(10, 10) of four lines, each with two points of its own, so no corner is shared. */
const loose = (constraints: SketchConstraint[] = []) =>
  design({ a: [0, 0], b: [10, 0], c: [10, 0], d: [10, 10], e: [10, 10], f: [0, 10], g: [0, 10], h: [0, 0] }, [line("bottom", "a", "b"), line("right", "c", "d"), line("top", "e", "f"), line("left", "g", "h")], constraints);

test("dragging a corner whose lines only touch moves both lines (Ben, 2026-12-22)", async () => {
  // The corner (10, 10) is right's end (d) and top's start (e). Dragged to (14, 12) both follow; the other corners stay.
  const { doc, id } = loose();
  for (const grabbed of ["d", "e"]) {
    const start = ok(startDrag(doc, id, grabbed));
    const got = await dragTo(kernel, start.doc, id, start.point, [14, 12], 0.05);
    assert.equal(got.refused, null);
    assert.deepEqual(ends(sketchOf(got.doc, id)), { bottom: [[0, 0], [10, 0]], right: [[10, 0], [14, 12]], top: [[14, 12], [0, 10]], left: [[0, 10], [0, 0]] });
  }
});

test("a dimension or constraint on one line doesn't pull its corner apart", async () => {
  // bottom made 15 long: the oldest corner (0, 0) stays, so its far end goes to (15, 0), and right's start with it.
  const { doc, id } = loose();
  const sized = await addConstraint(kernel, doc, id, { kind: "distance", a: "a", b: "b", value: 15 });
  assert.ok("doc" in sized);
  assert.deepEqual(ends(sketchOf(sized.doc, id)), { bottom: [[0, 0], [15, 0]], right: [[15, 0], [10, 10]], top: [[10, 10], [0, 10]], left: [[0, 10], [0, 0]] });
  // One already in a file is changed the same way: 10 to 20.
  const filed = loose([{ id: "constraint-1", kind: "distance", a: "a", b: "b", value: 10 }]);
  const changed = ok(await changeDimension(kernel, filed.doc, filed.id, "constraint-1", 20));
  assert.deepEqual(ends(sketchOf(changed.doc, id)).right, [[20, 0], [10, 10]]);
  assert.deepEqual(ends(sketchOf(changed.doc, id)).bottom, [[0, 0], [20, 0]]);
  // A constraint naming a point the join takes in: vertical on h and g, joined into a and f.
  const upright = await addConstraint(kernel, loose().doc, id, { kind: "fix", point: "h" });
  assert.ok("doc" in upright);
  assert.deepEqual(sketchOf(upright.doc, id).constraints.map(({ id: _, ...c }) => c), [{ kind: "fix", point: "a" }]);
});

test("joining touching corners moves nothing, and only exactly equal points join", () => {
  const { doc, id } = loose();
  const s = sketchOf(doc, id);
  const got = joinedCorners(s);
  assert.deepEqual(ends(got.sketch), ends(s));
  assert.deepEqual(got.sketch.points.map((p) => p.id), ["a", "b", "d", "f"]);
  assert.deepEqual([...got.into], [["h", "a"], ["c", "b"], ["e", "d"], ["g", "f"]]);
  assert.equal(joinedCorners(got.sketch).sketch, got.sketch, "joined already: the same sketch");
  // The next double after 10 is another place: not joined, however near.
  const near = { ...s, points: s.points.map((p) => (p.id === "e" ? { ...p, x: 10 + 2 ** -49 } : p)) };
  assert.ok(near.points.find((p) => p.id === "e")!.x > 10);
  assert.equal(joinedCorners(near).into.has("e"), false);
  // −0 is 0.
  assert.equal(joinedCorners({ ...s, points: s.points.map((p) => (p.id === "h" ? { ...p, x: -0 } : p)) }).into.get("h"), "a");
});

test("what a join leaves out: a body's points, a point on its own, a curve's own two ends, two a dimension keeps apart", () => {
  const pin = { point: "d", kind: "endpoint" as const, name: "x&y", feature: "feature-1" };
  const { doc, id } = loose();
  const s = sketchOf(doc, id);
  assert.equal(joinedCorners({ ...s, pins: [pin] }).into.has("e"), false);
  assert.equal(joinedCorners({ ...s, points: [{ id: "alone", x: 0, y: 0 }, ...s.points] }).into.get("h"), "a");
  assert.equal(joinedCorners({ ...s, curves: [...s.curves, line("none", "c", "b")] }).into.has("c"), false);
  assert.equal(joinedCorners({ ...s, constraints: [{ id: "k", kind: "distance", a: "c", b: "b", value: 3 }] }).into.has("c"), false);
});

test("constraints follow a join: a coincident the user made stays, one said twice stays once, a dimension is never dropped", () => {
  const { doc, id } = loose([
    { id: "k1", kind: "coincident", a: "b", b: "c" },
    { id: "k2", kind: "fix", point: "a" },
    { id: "k3", kind: "fix", point: "h" },
    { id: "k4", kind: "vertical", a: "c", b: "d" },
    { id: "k5", kind: "vertical", a: "e", b: "c" },
    { id: "k6", kind: "distance", a: "b", b: "d", value: 10 },
    { id: "k7", kind: "distance", a: "c", b: "e", value: 10 },
  ]);
  // b and c are tied by k1 already, so they stay two points; e becomes d and h becomes a, so k5 says what k4 does and k3 what k2 does.
  const tied: SketchConstraint = { id: "k1", kind: "coincident", a: "b", b: "c" };
  const joined = joinedCorners(sketchOf(doc, id)).sketch;
  assert.deepEqual(joined.constraints, [
    tied,
    { id: "k2", kind: "fix", point: "a" },
    { id: "k4", kind: "vertical", a: "c", b: "d" },
    { id: "k6", kind: "distance", a: "b", b: "d", value: 10 },
    { id: "k7", kind: "distance", a: "c", b: "d", value: 10 },
  ]);
  // Made one point by hand (a drop), the two need no coincident between them.
  assert.ok(!joinPoints(joined, "c", "b").constraints.some((c) => c.id === "k1"));
  // A third end that only touches the tied pair joins it, and the coincident still stands.
  const three = design({ a: [0, 0], b: [10, 0], c: [10, 0], d: [10, 10], e: [10, 0], f: [20, 5] }, [line("one", "a", "b"), line("two", "c", "d"), line("three", "e", "f")], [tied]);
  assert.deepEqual([...joinedCorners(sketchOf(three.doc, three.id)).into], [["e", "b"]]);
  assert.deepEqual(joinedCorners(sketchOf(three.doc, three.id)).sketch.constraints, [tied]);
});

/** An open corner: up (0, 0)–(0, 10) and across (4, 10)–(10, 10), apart by 4 mm. */
const open = () => design({ p: [0, 0], q: [0, 10], r: [4, 10], s: [10, 10] }, [line("up", "p", "q"), line("across", "r", "s")]);

test("an end let go on another end joins it, and then they move as one", async () => {
  const { doc, id } = open();
  const s = sketchOf(doc, id);
  const target = dropTarget(s, "q", [3.7, 10.2], 0.5)!;
  assert.deepEqual(target, { at: [4, 10], point: "r" });
  const joined = ok(await landOn(kernel, doc, id, "q", target));
  assert.deepEqual(ends(sketchOf(joined.doc, id)), { up: [[0, 0], [4, 10]], across: [[4, 10], [10, 10]] });
  assert.deepEqual(sketchOf(joined.doc, id).points.map((p) => p.id), ["p", "r", "s"]);
  const moved = await dragTo(kernel, joined.doc, id, "r", [5, 12], 0.05);
  assert.deepEqual(ends(sketchOf(moved.doc, id)), { up: [[0, 0], [5, 12]], across: [[5, 12], [10, 10]] });
});

test("the reach of a drop: joined at 0.9 of it, not at 1.1; the nearest wins; never its own line's other end", () => {
  const s = sketchOf(open().doc, open().id);
  assert.ok(dropTarget(s, "q", [4, 10 + 0.9 * 0.5], 0.5));
  assert.equal(dropTarget(s, "q", [4, 10 + 1.1 * 0.5], 0.5), null);
  assert.equal(dropTarget(s, "q", [0, 0], 0.5), null, "its own line's start");
  assert.deepEqual(dropTarget(s, "q", [7.5, 10], 9), { at: [10, 10], point: "s" });
  // A coincident's partner moves along, so it is nothing to land on.
  assert.equal(dropTarget({ ...s, constraints: [{ id: "k", kind: "coincident", a: "r", b: "q" }] }, "q", [4, 10], 0.5), null);
  // A point on its own is not taken into another.
  assert.equal(dropTarget({ ...s, points: [...s.points, { id: "alone", x: 50, y: 50 }] }, "alone", [4, 10], 0.5), null);
  // A body's corner is one too, after the sketch's own at the same spot.
  const edge: EdgeTarget = { at: [6, 6], kind: "endpoint", name: "a&b", feature: "feature-1" } as EdgeTarget;
  assert.deepEqual(dropTarget(s, "q", [6.1, 6], 0.5, [edge]), { at: [6, 6], edge });
  assert.deepEqual(dropTarget(s, "q", [4, 10], 0.5, [{ ...edge, at: [4, 10] }]), { at: [4, 10], point: "r" });
});

test("joins that can't be are refused in words and change nothing", async () => {
  const { doc, id } = open();
  const s = sketchOf(doc, id);
  assert.equal(joinProblem(s, "q", "p"), JOIN_SELF);
  assert.equal(joinProblem(s, "q", "q"), JOIN_SELF);
  assert.equal(joinProblem({ ...s, constraints: [{ id: "k", kind: "distance", a: "r", b: "q", value: 4 }] }, "q", "r"), JOIN_SIZED);
  // p–q joined onto r while r–p is a line already: q on r would lay one along the other.
  assert.equal(joinProblem({ ...s, curves: [...s.curves, line("back", "r", "p")] }, "q", "r"), JOIN_DOUBLE);
  assert.equal(joinProblem(s, "q", "r"), null);
  // up is 10 long by its dimension with p fixed; r is √(16 + 100) ≈ 10.77 from p and fixed: they can't meet.
  const held = design({ p: [0, 0], q: [0, 10], r: [4, 10], s: [10, 10] }, s.curves, [
    { id: "k1", kind: "fix", point: "p" },
    { id: "k2", kind: "fix", point: "r" },
    { id: "k3", kind: "distance", a: "p", b: "q", value: 10 },
  ]);
  const got = await landOn(kernel, held.doc, held.id, "q", { at: [4, 10], point: "r" });
  assert.ok("refused" in got && /can't/.test(got.refused));
});

test("Separate takes one line's end off a corner, with what is about that line alone", async () => {
  // drawRectangle: corners point-3 (0,0), point-4 (4,0), point-6 (4,3), point-8 (0,3); line-7 is the right side, 4–6; line-9 the top, 6–8.
  const s = addSketch(partDocument("box", 40, 30, 20));
  const r = drawRectangle(s.doc, s.id, [0, 0], [4, 3]);
  const sketch = sketchOf(r.doc, s.id);
  const cs: SketchConstraint[] = [
    { id: "k1", kind: "vertical", a: "point-4", b: "point-6" },
    { id: "k2", kind: "horizontal", a: "point-6", b: "point-8" },
  ];
  const doc = { ...r.doc, sketches: [{ ...sketch, constraints: cs }] };
  const got = ok(startDrag(doc, s.id, "point-6", "line-7"));
  const now = sketchOf(got.doc, s.id);
  assert.deepEqual(ends(now), ends(sketch), "nothing has moved");
  assert.deepEqual(now.constraints, [{ ...cs[0], b: got.point }, cs[1]]);
  // The right side stays upright (x = 4 by its other end's group, held at the pointer's 4), the top stays where it was.
  const moved = await dragTo(kernel, got.doc, s.id, got.point, [4, 9], 0.05);
  assert.deepEqual(ends(sketchOf(moved.doc, s.id))["line-7"], [[4, 0], [4, 9]]);
  assert.deepEqual(ends(sketchOf(moved.doc, s.id))["line-9"], [[4, 3], [0, 3]]);
  // Which line: the lit one when it meets there, else the nearest to the press.
  assert.equal(curveToSeparate(sketch, "point-6", "line-9", [4, 2]), "line-9");
  assert.equal(curveToSeparate(sketch, "point-6", "line-5", [4, 2]), "line-7");
  assert.equal(curveToSeparate(sketch, "point-6", null, [3, 3]), "line-9");
});

test("Separate: ends that only touch part too, a coincident is taken off, a fixed or projected one is refused", async () => {
  const l = loose();
  const got = ok(startDrag(l.doc, l.id, "e", "top"));
  const moved = await dragTo(kernel, got.doc, l.id, got.point, [12, 15], 0.05);
  assert.deepEqual(ends(sketchOf(moved.doc, l.id)), { bottom: [[0, 0], [10, 0]], right: [[10, 0], [10, 10]], top: [[12, 15], [0, 10]], left: [[0, 10], [0, 0]] });
  const o = open();
  const tied = { ...o.doc, sketches: [{ ...sketchOf(o.doc, o.id), constraints: [{ id: "k", kind: "coincident" as const, a: "p", b: "s" }, { id: "k2", kind: "fix" as const, point: "q" }] }] };
  const free = ok(separated(tied, o.id, "p", "up"));
  assert.equal(free.point, "p");
  assert.deepEqual(sketchOf(free.doc, o.id).constraints.map((c) => c.id), ["k2"]);
  assert.deepEqual(startDrag(tied, o.id, "q", "up"), { refused: FIXED_POINT });
  const projected = { ...o.doc, sketches: [{ ...sketchOf(o.doc, o.id), projected: [{ id: "projection-1", feature: "feature-1", edge: "e", made: "up" }] }] };
  assert.deepEqual(separated(projected, o.id, "q", "up"), { refused: SEPARATE_PROJECTED });
  assert.equal(curveToSeparate(sketchOf(projected, o.id), "q", "up", [0, 10]), null);
});

test("Coincident on two ends that already touch is taken, and the corner moves as one afterwards", async () => {
  const { doc, id } = loose();
  const tied = await addConstraint(kernel, doc, id, { kind: "coincident", a: "d", b: "e" });
  assert.ok("doc" in tied, "refused" in tied ? tied.refused : "");
  assert.equal(sketchOf(tied.doc, id).constraints.length, 1);
  assert.deepEqual(ends(sketchOf(tied.doc, id)), ends(sketchOf(doc, id)), "nothing moved");
  const start = ok(startDrag(tied.doc, id, "e"));
  const got = await dragTo(kernel, start.doc, id, start.point, [14, 12], 0.05);
  assert.deepEqual([ends(sketchOf(got.doc, id)).right[1], ends(sketchOf(got.doc, id)).top[0]], [[14, 12], [14, 12]]);
});

test("Separate: a press on the corner itself takes the later drawn line, each new point has an id of its own", () => {
  // (10, 10) is on right and on top alike, so the later one, top, comes off; the next id was 1000.
  const { doc, id } = loose();
  assert.equal(curveToSeparate(sketchOf(doc, id), "d", null, [10, 10]), "top");
  const v = design({ a: [0, 0], b: [10, 0], c: [10, 10], d: [20, 0] }, [line("one", "a", "b"), line("two", "b", "c"), line("three", "b", "d")]);
  const first = ok(separated(v.doc, v.id, "b", "one"));
  const second = ok(separated(first.doc, v.id, "b", "two"));
  assert.deepEqual([first.point, second.point, second.doc.nextId], ["point-1000", "point-1001", 1002]);
});

test("Separate: what is said about two curves alike stays with the corner, and so does a projected point", () => {
  // A half disc: its flat side and its arc both run between a and b, so "a and b are level" is not the line's alone.
  const level: SketchConstraint = { id: "constraint-1", kind: "horizontal", a: "a", b: "b" };
  const half = design({ a: [0, 0], b: [10, 0], m: [5, 0] }, [line("flat", "a", "b"), { id: "round", kind: "arc", start: "b", end: "a", centre: "m" }], [level]);
  const got = ok(separated(half.doc, half.id, "b", "flat"));
  assert.deepEqual(sketchOf(got.doc, half.id).constraints, [level]);
  // One line drawn from a projected point: the point stays the edge's, the line gets an end of its own there.
  const p = design({ a: [0, 0], pp: [10, 0] }, [line("one", "a", "pp")], [], { projected: [{ id: "projection-1", feature: "feature-1", edge: "e", made: "pp" }] } as Partial<Sketch>);
  const off = ok(separated(p.doc, p.id, "pp", "one"));
  assert.equal(off.point, "point-1000");
  assert.deepEqual(sketchOf(off.doc, p.id).points.map((q) => [q.id, q.x, q.y]), [["a", 0, 0], ["pp", 10, 0], ["point-1000", 10, 0]]);
});

test("a join that would leave a line too small, or turn an arc inside out, is refused", async () => {
  // Joined at 0.9 of the smallest length from its line's other end (a at 0), one is too short; at 1.1 it is not.
  for (const [k, fine] of [[0.9, false], [1.1, true]] as const) {
    const s = design({ a: [0, 0], b: [10, 0], c: [k * MIN_FEATURE, 0], d: [0, 10] }, [line("one", "a", "b"), line("two", "c", "d")]);
    const got = await landOn(kernel, s.doc, s.id, "b", { at: [k * MIN_FEATURE, 0], point: "c" });
    if (fine) assert.ok("doc" in got);
    else assert.match("refused" in got ? got.refused : "", /would shrink below/);
  }
  // A quarter arc from (10, 0) to (0, 10). Its end put at once on (8, −6), also 10 from the centre, would make it sweep
  // 360 − atan(6/8) = 323°, 233° more in one go: not the arc that was dragged.
  const arc = design({ m: [0, 0], s: [10, 0], e: [0, 10], c: [8, -6], d: [20, -6] }, [{ id: "arc", kind: "arc", start: "s", end: "e", centre: "m" }, line("one", "c", "d")]);
  assert.deepEqual(await landOn(kernel, arc.doc, arc.id, "e", { at: [8, -6], point: "c" }), { refused: ARC_TURNED });
});

test("a fixed end holds the end that only touches it", () => {
  const { doc, id } = loose([{ id: "k", kind: "fix", point: "d" }]);
  assert.deepEqual(startDrag(doc, id, "e"), { refused: FIXED_POINT });
});

test("a pinned point is held, one whose edge is gone can be dragged (bug-reports #44)", () => {
  const pin = { point: "q", kind: "endpoint" as const, name: "a&b", feature: "feature-1" };
  const { doc, id } = design({ p: [0, 0], q: [0, 10], r: [0, 10], s: [10, 10] }, [line("up", "p", "q"), line("across", "r", "s")], [], { pins: [pin] });
  const s = sketchOf(doc, id);
  assert.equal(grabProblem(s, "q"), PINNED_POINT);
  assert.equal(grabProblem(s, "r"), ON_FOLLOWED, "an end on a point that follows a body stays with it");
  assert.deepEqual([...lostPins(s, s, [])], ["q"]);
  assert.deepEqual([...lostPins(s, s, [{ point: "q" }])], []);
  assert.deepEqual([...lostPins(s, undefined, [])], []);
  assert.deepEqual([...lostPins(s, { ...s, pins: [{ ...pin, name: "c&d" }] }, [])], [], "pinned since the last build: not lost");
  const lost = new Set(["q"]);
  assert.equal(grabProblem(s, "q", lost), null);
  assert.equal(grabProblem(s, "r", lost), null);
  // Its pin goes as it is taken up, and what only the pin made the sketch built on.
  assert.equal(sketchOf(ok(startDrag(doc, id, "q")).doc, id).pins, undefined);
});

test("joining onto a body's point keeps the body's point and drops a constraint only it would name", () => {
  const pins = ["r", "s"].map((point) => ({ point, kind: "endpoint" as const, name: `${point}&z`, feature: "feature-1" }));
  const { doc, id } = design({ p: [0, 0], q: [0, 10], r: [4, 10], s: [10, 10] }, [line("up", "p", "q"), line("across", "r", "s")], [{ id: "k", kind: "horizontal", a: "q", b: "s" }], { pins });
  const got = joinPoints(sketchOf(doc, id), "q", "r");
  assert.deepEqual(got.pins, pins);
  assert.deepEqual(got.constraints, []);
});

test("an arc's end joins a line's, still on its circle", async () => {
  // Quarter arc round (0, 0) from (5, 0) to (0, 5); its end let go on a line's end at (0, 6). The line's end is held there.
  const { doc, id } = design({ m: [0, 0], s: [5, 0], e: [0, 5], u: [0, 6], v: [-8, 6] }, [{ id: "arc", kind: "arc", centre: "m", start: "s", end: "e" }, line("side", "u", "v")]);
  const got = ok(await landOn(kernel, doc, id, "e", { at: [0, 6], point: "u" }));
  const s = sketchOf(got.doc, id);
  assert.deepEqual(at(s, "u"), [0, 6]);
  const [m, a] = [at(s, "m"), at(s, "s")];
  assert.ok(Math.abs(Math.hypot(a[0] - m[0], a[1] - m[1]) - Math.hypot(0 - m[0], 6 - m[1])) < 1e-5);
  // The end that is a line's own other point would make it nothing.
  assert.ok("refused" in (await landOn(kernel, got.doc, id, "u", { at: [-8, 6], point: "v" })));
});

test("seeded: loose outlines dragged, joined and sized never come apart", async () => {
  const source = seeded(20261222n);
  const random = () => source.next();
  let drags = 0;
  for (let k = 0; k < 60; k++) {
    // A ring of n corners, each line with its own two points; some corners get their points listed the other way round.
    const n = 3 + Math.floor(random() * 6);
    const corners = Array.from({ length: n }, (_, i): XY => [Math.cos((2 * Math.PI * i) / n) * (20 + 10 * random()), Math.sin((2 * Math.PI * i) / n) * (20 + 10 * random())]);
    const points: [string, XY][] = corners.flatMap((c, i): [string, XY][] => [[`s${i}`, c], [`e${i}`, corners[(i + 1) % n]]]);
    if (random() < 0.5) points.reverse();
    let { doc, id } = design(Object.fromEntries(points), corners.map((_, i) => line(`l${i}`, `s${i}`, `e${i}`)));
    const whole = (d: DesignDocument) => {
      const e = ends(sketchOf(d, id));
      for (let i = 0; i < n; i++) assert.deepEqual(e[`l${i}`][1], e[`l${(i + 1) % n}`][0], `seed case ${k}, corner ${i}`);
    };
    for (let j = 0; j < 4; j++) {
      const s = sketchOf(doc, id);
      const p = s.points[Math.floor(random() * s.points.length)].id;
      if (random() < 0.3) {
        const c = s.curves[Math.floor(random() * n)] as Extract<SketchCurve, { kind: "line" }>;
        const got = await addConstraint(kernel, doc, id, { kind: "distance", a: c.start, b: c.end, value: 10 + 20 * random() });
        if ("doc" in got) doc = got.doc;
      } else {
        const start = ok(startDrag(doc, id, p));
        const got = await dragTo(kernel, start.doc, id, start.point, [60 * random() - 30, 60 * random() - 30], 0.2);
        if (got.doc !== start.doc) drags++;
        doc = got.doc;
      }
      whole(doc);
    }
  }
  assert.ok(drags > 100, `${drags} drags moved something`);
});
