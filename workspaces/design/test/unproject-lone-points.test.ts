// Deleting a projected edge leaves the sketch's own points and their pins alone, and a design saved with a pin whose
// point that delete had taken opens again (lost work hunt 2026-12-22, L4-1: "Design sketch sketch-2's pin 1 is not on one
// of the sketch's points", after the page had said Saved). And a sketch dragged past the construction plane it had
// forgotten opens where it was drawn (L2-2).
import { test } from "node:test";
import assert from "node:assert/strict";
import { insertConstruct } from "../src/construct.ts";
import { partDocument, readDesignDocument, type DesignDocument, type Sketch } from "../src/document.ts";
import { addConstructSketch, addSketch, deleteCurve, deletePoint, drawCircle, drawLine, drawPoint, drawRectangle, lonePoints, pinNewPoints, projectEdges } from "../src/sketch.ts";
import { deleteItem } from "../src/timeline-edits.ts";

/** The design through a file and back, as a reload or Open reads it. */
const reopened = (d: DesignDocument) => readDesignDocument(JSON.parse(JSON.stringify(d)));
const deps = (d: DesignDocument, id: string) => d.timeline.features.find((f) => f.id === id)!.dependsOn;
const sketchOf = (d: DesignDocument, id: string) => d.sketches.find((s) => s.id === id)!;
/** `d` with sketch `id` changed by hand, as a file holds it. */
const edited = (d: DesignDocument, id: string, change: (s: Record<string, unknown>) => void, item?: (f: Record<string, unknown>) => void): DesignDocument => {
  const copy = JSON.parse(JSON.stringify(d));
  change(copy.sketches.find((s: Sketch) => s.id === id));
  item?.(copy.timeline.features.find((f: { id: string }) => f.id === id));
  return copy;
};

const CORNER = "back+bottom&back+right&bottom+right";
const corner = (feature: string) => ({ at: [40, 30], kind: "endpoint", feature, name: CORNER }) as never;
/** The box's bottom left edge, x = 0 from y = 0 to 30, by hand. */
const LEFT = (feature: string) => ({ feature, edge: "bottom+left", shape: { kind: "line", a: [0, 0], b: [0, 30] } }) as never;

/** Box 40 × 30 × 20 (feature-1); sketch-2 on XY with a Point on the box's corner (40, 30), pinned there, one loose at (60, 7), and the box's left edge projected. */
function start() {
  const s = addSketch(partDocument("box", 40, 30, 20));
  const a = drawPoint(s.doc, s.id, [40, 30]);
  const pinned = pinNewPoints(s.doc, a.doc, s.id, [corner("feature-1")]);
  const b = drawPoint(pinned, s.id, [60, 7]);
  const doc = projectEdges(b.doc, s.id, [LEFT("feature-1")]).doc;
  return { doc, id: s.id, onCorner: a.id, loose: b.id, edge: sketchOf(doc, s.id).curves[0].id };
}

test("a projected edge deleted: both points stay where they were, the pin too, the edge and its ends go, and it opens", () => {
  const { doc, id, onCorner, loose, edge } = start();
  assert.equal(sketchOf(doc, id).points.length, 4, "control: the two points and the edge's two ends");
  const after = deleteCurve(doc, id, edge);
  const s = sketchOf(after, id);
  assert.deepEqual(s.points, [{ id: onCorner, x: 40, y: 30 }, { id: loose, x: 60, y: 7 }]);
  assert.deepEqual(s.pins, [{ point: onCorner, kind: "endpoint", name: CORNER, feature: "feature-1" }]);
  assert.deepEqual(s.curves, []);
  assert.equal(Object.hasOwn(s, "projected"), false);
  assert.deepEqual(deps(after, id), ["feature-1"], "the box still holds the pin");
  assert.deepEqual(reopened(after), after);
});

test("a projected edge deleted with no pin left: the sketch lets the box go", () => {
  const { doc, id, onCorner, loose, edge } = start();
  const after = deleteCurve(deletePoint(doc, id, onCorner), id, edge);
  assert.deepEqual(sketchOf(after, id).points.map((p) => p.id), [loose]);
  assert.deepEqual(deps(after, id), []);
  assert.deepEqual(reopened(after), after);
});

test("a pin on the projected edge's own end goes with it", () => {
  // The app never pins one (it follows its edge already), so it is put there by hand.
  const { doc, id, onCorner, edge } = start();
  const line = sketchOf(doc, id).curves[0] as { start: string };
  const by = edited(doc, id, (s) => (s.pins as unknown[]).push({ ...sketchOf(doc, id).pins![0], point: line.start }));
  assert.deepEqual(sketchOf(deleteCurve(by, id, edge), id).pins!.map((p) => p.point), [onCorner]);
});

/** What the fault left in the file: `lost` gone from the points, everything else as saved. */
const spoiled = (d: DesignDocument, id: string, lost: string[]) => edited(d, id, (s) => (s.points = (s.points as { id: string }[]).filter((p) => !lost.includes(p.id))));

test("a design saved by the fault opens: only the lost point's pin goes, with the box nothing else needs", () => {
  const { doc, id, onCorner, loose, edge } = start();
  // By hand, what the old delete left: no points, no curves, the pin on point-3 and the box still depended on.
  const old = spoiled(deleteCurve(doc, id, edge), id, [onCorner, loose]);
  assert.deepEqual([sketchOf(old, id).points, sketchOf(old, id).pins!.length, deps(old, id)], [[], 1, ["feature-1"]]);
  const text = JSON.stringify(old);
  const read = readDesignDocument(old);
  assert.equal(Object.hasOwn(sketchOf(read, id), "pins"), false, "an empty list is never kept");
  assert.deepEqual(deps(read, id), []);
  assert.deepEqual(read.timeline.features[0], old.timeline.features[0], "the box is as it was");
  assert.equal(JSON.stringify(old), text, "the data passed in is left as it was");
  assert.deepEqual(reopened(read), read);
});

test("the pins of points still there stay, and so does a feature a pin, a projection or the plane still needs", () => {
  const { doc, id, onCorner, edge } = start();
  // Still projected: the box is needed by the projection.
  const projecting = readDesignDocument(spoiled(doc, id, [onCorner]));
  assert.deepEqual(deps(projecting, id), ["feature-1"]);
  assert.equal(sketchOf(projecting, id).projected!.length, 1);
  // A circle whose centre is pinned to the same corner: its pin stays, and the box.
  const gone = deleteCurve(doc, id, edge);
  const c = drawCircle(gone, id, [40, 0], 5);
  const both = pinNewPoints(gone, c.doc, id, [{ at: [40, 0], kind: "endpoint", feature: "feature-1", name: "bottom+front&bottom+right&front+right" } as never]);
  assert.equal(sketchOf(both, id).pins!.length, 2, "control: two pins");
  const read = readDesignDocument(spoiled(both, id, [onCorner]));
  assert.deepEqual(sketchOf(read, id).pins, [sketchOf(both, id).pins![1]]);
  assert.deepEqual(deps(read, id), ["feature-1"]);
  assert.deepEqual(sketchOf(read, id).curves, sketchOf(both, id).curves);
  // A dependency no lost pin names is not this mend's to take.
  const extra = edited(spoiled(gone, id, [onCorner]), id, () => {}, (f) => (f.dependsOn = ["feature-1", "feature-0"]));
  assert.deepEqual(deps(readDesignDocument(extra), id), ["feature-0"]);
  // Two lost pins on two features: both let go. A second sketch is left as it was.
  const more = addSketch(gone, "XZ");
  const pin = sketchOf(gone, id).pins![0];
  const two = edited(more.doc, id, (s) => ((s.points = []), (s.pins = [pin, { ...pin, point: "point-1", feature: "feature-0" }])), (f) => (f.dependsOn = ["feature-1", "feature-0"]));
  const let2 = readDesignDocument(two);
  assert.deepEqual(deps(let2, id), []);
  assert.equal(let2.sketches.length, 2);
  assert.deepEqual(sketchOf(let2, more.id), sketchOf(more.doc, more.id));
  // A sketch with no content in the file is still refused by that name.
  assert.throws(() => readDesignDocument({ ...two, sketches: [] }), /is a sketch with no content in the sketches list/);
});

test("a pin that is wrong in any other way is still refused", () => {
  const { doc, id, onCorner } = start();
  const pin = sketchOf(doc, id).pins![0];
  const at = (point: unknown) => () => readDesignDocument(edited(doc, id, (s) => (s.pins = [{ ...pin, point }])));
  assert.equal(doc.nextId, 9, "control: ids 1 to 8 are used");
  for (const point of [`point-${doc.nextId}`, "point-99", "line-4", "xpoint-3", "point-3x", ["point-1"], 3, null]) assert.throws(at(point), /pin 1 is not on one of the sketch's points/, JSON.stringify(point));
  assert.doesNotThrow(at("point-1"), "point-1 was given out and is gone");
  assert.throws(() => readDesignDocument(edited(doc, id, (s) => (s.pins = [{ ...pin, point: "point-1" }, null]))), /is not on one of the sketch's points/);
  assert.throws(() => readDesignDocument(edited(doc, id, (s) => ((s.pins = [{ ...pin, point: "point-1" }]), (s.projected = "x")))), /pin 1 is not on one of the sketch's points/);
  assert.throws(() => readDesignDocument(edited(doc, id, (s) => ((s.pins = [{ ...pin, point: "point-1" }]), (s.projected = [null])))), /pin 1 is not on one of the sketch's points/);
  assert.doesNotThrow(at(onCorner), "control");
});

// Random sketches against a model that only knows sets: a delete takes the curve, and the points nothing else has; every
// lone point and pin stays. The model never looks at Design's own point lists.
test("300 seeded sessions of drawing, projecting and deleting: points and pins as the model says, and every step opens", () => {
  let projectedDeletes = 0;
  let withPinnedLone = 0;
  for (let seed = 1; seed <= 300; seed++) {
    let x = seed * 2654435761;
    const rnd = (n: number) => ((x = (Math.imul(x ^ (x >>> 15), 2246822519) + 0x9e3779b9) >>> 0), x % n);
    const s = addSketch(partDocument("box", 40, 30, 20));
    let d = s.doc;
    const lone = new Set<string>();
    const pins = new Set<string>();
    const curves = new Map<string, { ends: string[]; projected: boolean }>();
    const edges = [
      { edge: "bottom+left", a: [0, 0], b: [0, 30] },
      { edge: "bottom+right", a: [40, 0], b: [40, 30] },
      { edge: "bottom+front", a: [0, 0], b: [40, 0] },
    ];
    const used = new Set<string>();
    for (let step = 0; step < 14; step++) {
      const act = rnd(5);
      const before = d;
      if (act === 0) {
        // Away from the edges' ends, so no later curve lands on it; every other one pinned to a corner's name.
        const at: [number, number] = [100 + 10 * step, seed % 90];
        const p = drawPoint(d, s.id, at);
        d = p.doc;
        lone.add(p.id);
        if (rnd(2) === 0) {
          d = pinNewPoints(before, d, s.id, [{ ...(corner("feature-1") as object), at } as never]);
          pins.add(p.id);
        }
      } else if (act === 1) {
        const r = drawLine(d, s.id, [200 + 10 * step, 0], [205 + 10 * step, 5]);
        const c = sketchOf(r.doc, s.id).curves.at(-1)! as { id: string; start: string; end: string };
        d = r.doc;
        curves.set(c.id, { ends: [c.start, c.end], projected: false });
      } else if (act === 2) {
        const e = edges.find((q) => !used.has(q.edge));
        if (!e) continue;
        const r = projectEdges(d, s.id, [{ feature: "feature-1", edge: e.edge, shape: { kind: "line", a: e.a, b: e.b } } as never]);
        const c = sketchOf(r.doc, s.id).curves.at(-1)! as { id: string; start: string; end: string };
        d = r.doc;
        used.add(e.edge);
        curves.set(c.id, { ends: [c.start, c.end], projected: true });
      } else if (curves.size > 0) {
        const id = [...curves.keys()][rnd(curves.size)];
        if (curves.get(id)!.projected) {
          projectedDeletes++;
          if (pins.size > 0) withPinnedLone++;
        }
        d = deleteCurve(d, s.id, id);
        curves.delete(id);
      }
      const now = sketchOf(d, s.id);
      const where = `seed ${seed}, step ${step}`;
      const want = new Set([...lone, ...[...curves.values()].flatMap((c) => c.ends)]);
      assert.deepEqual(new Set(now.points.map((p) => p.id)), want, where);
      assert.deepEqual(new Set((now.pins ?? []).map((p) => p.point)), pins, where);
      assert.deepEqual(lonePoints(now), lone, where);
      assert.deepEqual(reopened(d), d, where);
      // The same step as the fault would have saved it opens too, with every point left and only the lost pins gone.
      if (pins.size > 0) {
        const read = readDesignDocument(spoiled(d, s.id, [...lone]));
        assert.equal(sketchOf(read, s.id).pins, undefined, where);
        assert.deepEqual(sketchOf(read, s.id).curves, now.curves, where);
      }
    }
  }
  assert.ok(projectedDeletes > 200 && withPinnedLone > 100, `the sessions reach the fault: ${projectedDeletes} projected edges deleted, ${withPinnedLone} beside a pinned point`);
});

/** Box, Plane 1 30 mm over XY (feature-2) and a 10 mm square on it (sketch-3), the plane forgotten as the old edit left it. */
function forgotten() {
  const plane = { kind: "plane", point: [0, 0, 30], normal: [0, 0, 1], near: [0, 0, 30] } as never;
  const { doc, id } = insertConstruct(partDocument("box", 40, 30, 20), "offset_plane", { plane: "XY" }, 30, plane);
  const s = addConstructSketch(doc, id);
  const whole = drawRectangle(s.doc, s.id, [0, 0], [10, 10]).doc;
  return { whole, plane: id, sketch: s.id, old: edited(whole, s.id, () => {}, (f) => (f.dependsOn = [])) };
}

test("the forgotten plane dragged after its sketch, or the sketch before it: opens as if the plane were deleted", () => {
  const { whole, plane, sketch, old } = forgotten();
  const order = (ids: string[]) => ({ ...old, timeline: { ...old.timeline, features: ids.map((id) => old.timeline.features.find((f) => f.id === id)!) } });
  for (const ids of [["feature-1", sketch, plane], [sketch, "feature-1", plane]]) {
    const read = readDesignDocument(order(ids));
    assert.deepEqual(read.timeline.features.map((f) => f.id), ids, "every item where it was");
    // An id nothing has: the counter's next, so nothing new can take it.
    const lost = `feature-${whole.nextId}`;
    assert.equal(read.nextId, whole.nextId + 1);
    const item = read.timeline.features.find((f) => f.id === sketch)!;
    assert.equal(item.intent.parameters.plane, `construct:${lost}`);
    assert.deepEqual(item.dependsOn, [lost]);
    assert.deepEqual(sketchOf(read, sketch), sketchOf(whole, sketch), "the drawing and its frame, unchanged");
    assert.deepEqual(reopened(read), read);
    // The plane itself is whole, and deleting it now changes nothing of the sketch.
    assert.deepEqual(deleteItem(read, plane).timeline.features.find((f) => f.id === sketch), item);
  }
  // Control: still in order, it is put back on its own plane.
  assert.deepEqual(readDesignDocument(old), whole);
  // An item after it that is no plane is not the sketch's plane dragged: refused as before.
  const box = edited(order([sketch, "feature-1", plane]), sketch, () => {}, (f) => ((f.intent as { parameters: Record<string, unknown> }).parameters.plane = "construct:feature-1"));
  assert.throws(() => readDesignDocument(box), /not a construction plane before it in the timeline/);
  // Nor is a construction of a kind no SpindleLabs makes.
  const odd = JSON.parse(JSON.stringify(order([sketch, "feature-1", plane])));
  odd.timeline.features[2].intent.parameters.make = "no_such_plane";
  assert.throws(() => readDesignDocument(odd), /not a construction plane before it in the timeline/);
  // The plane deleted (not dragged), another one standing right after the sketch: the sketch keeps naming its own.
  const other = edited(order([sketch, plane, "feature-1"]), sketch, () => {}, (f) => ((f.intent as { parameters: Record<string, unknown> }).parameters.plane = "construct:feature-0"));
  assert.deepEqual(deps(readDesignDocument(other), sketch), ["feature-0"]);
});
