// The monkey tester's pure half (monkey-core.mjs), worked by hand, and its
// plants (monkey-plants.mjs) still applying. Run by `npm test`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { documentRules, editFile, expectedView, newPiecesOnly, unsettled, pressed, settledText, kernelShare, kernelVerdict, modelVolume, nextAction, outlineArea, plainOutline, reusedIds, editLeaks, rng, shrink, shrinkFailure, signature, SKIP_TARGETS, weighted } from "./monkey-core.mjs";
import { allPlants, MONKEY_PLANTS } from "./monkey-plants.mjs";

/** A box, Sketch 2 on XY, and an extrude of Sketch 2: the smallest file with both kinds of body. */
function design() {
  return {
    nextId: 6,
    profiles: [],
    sketches: [{ id: "sketch-2", plane: "XY", points: [{ id: "point-4", x: 0, y: 0 }], curves: [{ id: "circle-5", kind: "circle", centre: "point-4", radius: 5 }] }],
    timeline: {
      features: [
        { id: "feature-1", dependsOn: [], intent: { type: "box", parameters: { width: 40, depth: 30, height: 20 } }, suppressed: false },
        { id: "sketch-2", dependsOn: [], intent: { type: "sketch", parameters: { plane: "XY" } }, suppressed: false },
        { id: "feature-3", dependsOn: ["sketch-2"], intent: { type: "extrude", parameters: { sketch: "sketch-2", distance: 10 } }, suppressed: false },
      ],
    },
  };
}

test("the generator replays from its seed", () => {
  const a = rng(7);
  const b = rng(7);
  const c = rng(8);
  const first = Array.from({ length: 20 }, a);
  assert.deepEqual(Array.from({ length: 20 }, b), first);
  assert.notDeepEqual(Array.from({ length: 20 }, c), first);
  assert.ok(first.every((x) => x >= 0 && x < 1));
});

test("a weight of 0 is never picked, and the others in proportion", () => {
  const random = rng(1);
  const counts = { a: 0, b: 0, never: 0 };
  for (let i = 0; i < 4000; i++) counts[weighted(random, { a: 1, b: 3, never: 0 })]++;
  assert.equal(counts.never, 0);
  // b is 3 of every 4 picks: 3000 expected; 4000 draws spread it by about sqrt(4000 × 3/4 × 1/4) ≈ 27, so 150 is over 5 of those.
  assert.ok(Math.abs(counts.b - 3000) < 150, `b picked ${counts.b} times`);
});

test("what a file should show, worked by hand", () => {
  // Nothing suppressed, no marker: the box and the extrude both build, so 2 bodies; nothing is after a marker.
  assert.deepEqual(expectedView(design()), {
    items: [
      { id: "feature-1", suppressed: false, rolledBack: false },
      { id: "sketch-2", suppressed: false, rolledBack: false },
      { id: "feature-3", suppressed: false, rolledBack: false },
    ],
    solids: ["feature-1", "feature-3"],
    bodies: 2,
    rows: [
      { row: "body-1", place: 1, id: "feature-1", body: "body:feature-1" },
      { row: "body-2", place: 2, id: "feature-3", body: "body:feature-3" },
    ],
    // No numbers in the file: Body 1 and Body 2 by place, as the app gives them (35e).
    numbered: { bodies: [{ id: "body:feature-1", number: 1 }, { id: "body:feature-3", number: 2 }], nextBody: 3 },
    // No Combine, so the kernel holds nothing beyond the bodies listed.
    held: 0,
  });
  // Finding 5: the box failed (the bar marks it): no row for it, and the extrude keeps its number, Body 2.
  assert.deepEqual(expectedView(design(), new Set(["feature-1"])).rows, [{ row: "body-2", place: 2, id: "feature-3", body: "body:feature-3" }]);
  assert.equal(expectedView(design(), new Set(["feature-1"])).bodies, 1);
  // 35e: the box suppressed, its number given by the file: the extrude keeps Body 2 (by place it would be Body 1).
  const numbered = { ...design(), bodies: [{ id: "body:feature-1", number: 1 }, { id: "body:feature-3", number: 2 }], nextBody: 3 };
  numbered.timeline.features[0].suppressed = true;
  assert.deepEqual(expectedView(numbered).rows, [{ row: "body-2", place: 2, id: "feature-3", body: "body:feature-3" }]);
  // A body the file has no number for gets the next: the extrude's dropped, the counter at 7, so Body 7.
  assert.deepEqual(expectedView({ ...numbered, bodies: [numbered.bodies[0]], nextBody: 7 }).rows, [{ row: "body-7", place: 7, id: "feature-3", body: "body:feature-3" }]);
  // Opened, a file is shown with its bodies settled: a solid added by hand gets the next number, a gone one's goes.
  const added = { workspaces: { design: { ...numbered, version: 16, bodies: [{ id: "body:feature-9", number: 4 }, ...numbered.bodies], nextBody: 5 } } };
  assert.deepEqual(JSON.parse(settledText(JSON.stringify(added))).workspaces.design.bodies, [{ id: "body:feature-1", number: 1 }, { id: "body:feature-3", number: 2 }]);
  assert.equal(JSON.parse(settledText(JSON.stringify(added))).workspaces.design.nextBody, 5);
  const fresh = { workspaces: { design: { ...design(), version: 38, bodies: [], nextBody: 1 } } };
  assert.deepEqual(JSON.parse(settledText(JSON.stringify(fresh))).workspaces.design.bodies, [{ id: "body:feature-1", number: 1 }, { id: "body:feature-3", number: 2 }]);
  assert.equal(settledText("not json"), "not json");
  // A failed mark on an item that builds nothing anyway (a sketch) changes no row.
  assert.equal(expectedView(design(), new Set(["sketch-2"])).bodies, 2);
  // The marker on Sketch 2: the extrude after it is rolled back, leaving the box alone (1 body).
  const marked = design();
  marked.timeline.marker = "sketch-2";
  assert.equal(expectedView(marked).bodies, 1);
  assert.deepEqual(expectedView(marked).items.map((i) => i.rolledBack), [false, false, true]);
  // The marker at the start: nothing builds, everything is after it.
  marked.timeline.marker = "start";
  assert.equal(expectedView(marked).bodies, 0);
  assert.deepEqual(expectedView(marked).items.map((i) => i.rolledBack), [true, true, true]);
  // Sketch 2 suppressed: the extrude of it can't build, the box still does (1 body).
  const off = design();
  off.timeline.features[1].suppressed = true;
  assert.equal(expectedView(off).bodies, 1);
  // Sketch 2 deleted: the extrude builds from its kept shape only if one was kept.
  const gone = design();
  gone.timeline.features.splice(1, 1);
  gone.sketches = [];
  assert.equal(expectedView(gone).bodies, 1);
  gone.kept = { "feature-3": { points: [], curves: [] } };
  assert.equal(expectedView(gone).bodies, 2);
});

test("whether the kernel builds a solid, from the file where it is plain", () => {
  const box = (width, depth = 30, height = 20) => ({ intent: { type: "box", parameters: { width, depth, height } } });
  // The kernel takes 0.001 mm to 1,000,000 mm; judged only ten times inside or outside that.
  assert.equal(kernelVerdict(box(40)), "builds");
  assert.equal(kernelVerdict(box(0.01)), "builds");
  assert.equal(kernelVerdict(box(1e5)), "builds");
  for (const bad of [-5, 0, -0, 1e-9, 1e-4, 1e308, 999999999 * 100, NaN, Infinity, null, "12"]) assert.equal(kernelVerdict(box(bad)), "fails", `width ${bad}`);
  // Between the bands: not judged (0.001 and 1e6 are the kernel's own limits; 0.0002 and 5e6 sit either side of them).
  for (const near of [0.0002, 0.001, 0.005, 1e6, 5e6]) assert.equal(kernelVerdict(box(near)), null, `width ${near}`);
  // One bad size fails it, whichever.
  assert.equal(kernelVerdict(box(40, 30, -1)), "fails");
  assert.equal(kernelVerdict({ intent: { type: "cylinder", parameters: { diameter: 40, height: 0 } } }), "fails");
  assert.equal(kernelVerdict({ intent: { type: "sphere", parameters: { diameter: 7 } } }), "builds");
  // A sketch extrude: a distance of 0, no number, or one the kernel refuses whatever the outline (0.0001 mm or less,
  // negative included, or over 10 km) fails; any other distance is not judged here (its outline decides).
  const ex = (distance, more = {}) => ({ intent: { type: "extrude", parameters: { sketch: "sketch-2", distance, ...more } } });
  assert.equal(kernelVerdict(ex(0)), "fails");
  assert.equal(kernelVerdict(ex(null)), "fails");
  assert.equal(kernelVerdict(ex(10)), null);
  // Issue bug-reports#12: a file's -1 on a flipped extrude. The kernel's make_extrude takes 0.001 to 1e6 mm and the
  // rebuild sends the file's distance as it is, so the app rightly marks it failed.
  for (const bad of [-1, -10, -1e-9, 1e-4, 1e-9, 1e308]) {
    assert.equal(kernelVerdict(ex(bad)), "fails", `distance ${bad}`);
    assert.equal(kernelVerdict(ex(bad, { flip: true })), "fails", `distance ${bad}, flipped`);
  }
  // Near the kernel's limits, not judged; through all makes its own length, so its stored one is not judged.
  for (const near of [0.0002, 0.001, 1e6, 5e6]) assert.equal(kernelVerdict(ex(near)), null, `distance ${near}`);
  assert.equal(kernelVerdict(ex(-5, { through: true })), null);
  // A ready-made outline's extrude is not judged.
  assert.equal(kernelVerdict({ intent: { type: "extrude", parameters: { profile: "profile-1", distance: 0 } } }), null);
});

test("a plain sketch extrude builds, judged from the file (test audit 4 Dec, AE-3)", () => {
  // A closed 40 × 30 rectangle on XY by 10: one simple loop, so it builds, and its volume is 40 × 30 × 10 = 12,000 mm³.
  const rect = (xs = [0, 40, 40, 0], ys = [0, 0, 30, 30]) => ({
    id: "sketch-2",
    plane: "XY",
    points: xs.map((x, i) => ({ id: `p${i}`, x, y: ys[i] })),
    curves: xs.map((_, i) => ({ id: `l${i}`, kind: "line", start: `p${i}`, end: `p${(i + 1) % xs.length}` })),
  });
  const file = (sketch = rect(), parameters = {}, plane = "XY") => {
    const d = design();
    d.sketches = [sketch];
    d.timeline.features[1].intent.parameters.plane = plane;
    Object.assign(d.timeline.features[2].intent.parameters, parameters);
    return d;
  };
  const verdict = (d) => kernelVerdict(d.timeline.features[2], d);
  assert.equal(verdict(file()), "builds");
  assert.equal(modelVolume(file(), file().timeline.features[2]), 12000);
  // A negative distance in the file is refused by the kernel (the app records Flip instead), flipped or not (bug-reports#12).
  assert.equal(verdict(file(undefined, { distance: -10 })), "fails");
  assert.equal(verdict(file(undefined, { distance: -1, flip: true })), "fails");
  assert.equal(verdict(file(undefined, { distance: 12, flip: true })), "builds");
  assert.equal(verdict(file(undefined, { distance: 0 })), "fails");
  // Without the design it is not judged (the call as it was before AE-3).
  assert.equal(kernelVerdict(file().timeline.features[2]), null);
  // The circle of radius 5 by 10 in the fixture builds; radius 0.01 mm is the smallest judged, 0.005 mm is not judged.
  assert.equal(verdict(design()), "builds");
  const circle = (radius) => ({ ...design().sketches[0], curves: [{ id: "circle-5", kind: "circle", centre: "point-4", radius }] });
  assert.equal(verdict(file(circle(0.01))), "builds");
  assert.equal(verdict(file(circle(0.005))), null);
  // Distances: 0.01 mm to 100 m judged; just outside them not.
  assert.equal(verdict(file(undefined, { distance: 0.01 })), "builds");
  assert.equal(verdict(file(undefined, { distance: 0.009 })), null);
  assert.equal(verdict(file(undefined, { distance: 1e5 })), "builds");
  assert.equal(verdict(file(undefined, { distance: 1.1e5 })), null);
  // Not a plain new body of one profile: not judged.
  for (const extra of [{ operation: "join", bodies: ["body:feature-1"] }, { more: [{ sketch: "sketch-2" }] }, { region: { loops: [] } }, { through: true }]) assert.equal(verdict(file(undefined, extra)), null, JSON.stringify(extra));
  // A face's sketch (its frame is another item's) or a point pinned to a body: not judged.
  assert.equal(verdict(file(undefined, {}, "face:feature-1/top")), null);
  assert.equal(verdict(file({ ...rect(), pins: [{ point: "p0", feature: "feature-1" }] })), null);
  // A bow tie: the 4 lines close a loop, but two of them cross at (20, 15), so the kernel has no single face: not judged.
  assert.equal(verdict(file(rect([0, 40, 0, 40], [0, 30, 30, 0]))), null);
  // A construction line in the loop: no outline, not judged.
  const guide = rect();
  guide.curves[3].construction = true;
  assert.equal(verdict(file(guide)), null);
});

test("what a plain outline is, worked by hand", () => {
  const loop = (pts) => ({
    points: pts.map(([x, y], i) => ({ id: `p${i}`, x, y })),
    curves: pts.map((_, i) => ({ kind: "line", start: `p${i}`, end: `p${(i + 1) % pts.length}` })),
  });
  assert.equal(plainOutline(loop([[0, 0], [3, 0], [0, 4]])), true); // the 3-4-5 triangle
  // Nearly straight on: the triangle (0,0), (40,0), (20,h) turns at (40,0) by |sin| = 40h / (40 · √(400 + h²)) ≈ h/20.
  // The floor is |sin| = 1e-3, so h = 0.018 (0.9 × it: 9e-4) is not plain and h = 0.022 (1.1 × it: 1.1e-3) is; both keep
  // the top corner over 0.01 mm from the base, so only the turn decides.
  assert.equal(plainOutline(loop([[0, 0], [40, 0], [20, 0.018]])), false);
  assert.equal(plainOutline(loop([[0, 0], [40, 0], [20, 0.022]])), true);
  // Exactly straight on: a square with a corner in the middle of its bottom line.
  assert.equal(plainOutline(loop([[0, 0], [5, 0], [10, 0], [10, 10], [0, 10]])), false);
  // A U: outer 0..30 × 0..20, a slot from x = 10 to 10 + w down to y = 5. The slot's walls x = 10 and x = 10 + w are w
  // apart, so each wall's top corner is w from the other wall: w = 0.009 (0.9 × the 0.01 mm floor) is not plain, 0.011 is.
  // (A line shorter than the floor always puts its end corner that near the next line, so this covers short lines too.)
  const u = (w) => loop([[0, 0], [30, 0], [30, 20], [10 + w, 20], [10 + w, 5], [10, 5], [10, 20], [0, 20]]);
  assert.equal(plainOutline(u(0.009)), false);
  assert.equal(plainOutline(u(0.011)), true);
  // Far out: a corner past 100 m from the origin is not judged.
  assert.equal(plainOutline(loop([[0, 0], [1.1e5, 0], [0, 10]])), false);
  // A point with no number.
  assert.equal(plainOutline(loop([[0, 0], [3, 0], [0, NaN]])), false);
});

test("volumes from the file, worked by hand", () => {
  const d = design();
  const [box, , extrude] = d.timeline.features;
  assert.equal(modelVolume(d, box), 24000); // 40 × 30 × 20
  const near = (a, b) => assert.ok(Math.abs(a - b) <= 1e-12 * b, `${a} is not ${b}`); // the two sides round π products in a different order
  near(modelVolume(d, extrude), 250 * Math.PI); // a circle of radius 5 (area 25π) by 10
  // A right triangle with legs 3 and 4, its lines in any direction: area 3 × 4 / 2 = 6.
  const tri = {
    points: [{ id: "a", x: 0, y: 0 }, { id: "b", x: 3, y: 0 }, { id: "c", x: 0, y: 4 }],
    curves: [{ kind: "line", start: "a", end: "b" }, { kind: "line", start: "c", end: "b" }, { kind: "line", start: "c", end: "a" }],
  };
  assert.equal(outlineArea(tri), 6);
  // One line short of a loop, or an arc in it: the model can't say.
  assert.equal(outlineArea({ ...tri, curves: tri.curves.slice(0, 2) }), null);
  assert.equal(outlineArea({ ...tri, curves: [...tri.curves.slice(0, 2), { kind: "arc", start: "c", end: "a" }] }), null);
  // Two loops (27e: a projected face beside a drawn one): not one outline, so null, not the first loop walked twice (12).
  const two = {
    points: [...tri.points, { id: "d", x: 10, y: 0 }, { id: "e", x: 13, y: 0 }, { id: "f", x: 10, y: 4 }],
    curves: [...tri.curves, { kind: "line", start: "d", end: "e" }, { kind: "line", start: "e", end: "f" }, { kind: "line", start: "f", end: "d" }],
  };
  assert.equal(outlineArea(two), null);
  // Projected edges (27d) join the outline by Design's own rules: the model doesn't say.
  assert.equal(outlineArea({ ...tri, projected: [{ id: "projection-9", feature: "feature-1", edge: "front+top", made: "x" }] }), null);
  near(modelVolume(d, { intent: { type: "cylinder", parameters: { diameter: 10, height: 2 } } }), 50 * Math.PI); // π·5²·2
  near(modelVolume(d, { intent: { type: "sphere", parameters: { diameter: 6 } } }), 36 * Math.PI); // (4/3)π·3³
  // The sketch gone: the kept shape's area counts.
  const gone = design();
  gone.sketches = [];
  gone.kept = { "feature-3": tri };
  assert.equal(modelVolume(gone, gone.timeline.features[2]), 60); // 6 × 10
});

test("add-solid appends a body with the next id", () => {
  const text = JSON.stringify({ workspaces: { design: design() } });
  const d = JSON.parse(editFile(text, "add-solid", 4)).workspaces.design; // 4 % 3 = 1: a cylinder (4 / 3 rounds down to 1, not a multiple of 4)
  assert.equal(d.nextId, 7);
  const f = d.timeline.features.at(-1);
  assert.equal(f.id, "feature-6");
  // Named as the app names it (U0e): the shape and the id's number, so opening keeps it.
  assert.equal(f.provenance.self.label, "Cylinder 6");
  assert.deepEqual(f.intent, { type: "cylinder", parameters: { diameter: 14, height: 30 }, summary: "Cylinder: ⌀14 × 30 mm" });
  assert.deepEqual(documentRules(d), []);
  assert.equal(expectedView(d).bodies, 3);
  // at 0 to 2 and 12 to 14 (at / 3 rounded down a multiple of 4): a sketch and its extrude instead, the shape at / 12.
  for (const at of [0, 2, 12]) assert.equal(JSON.parse(editFile(text, "add-solid", at)).workspaces.design.timeline.features.at(-1).intent.type, "extrude", `at ${at}`);
  assert.equal(JSON.parse(editFile(text, "add-solid", 15)).workspaces.design.timeline.features.at(-1).intent.type, "box"); // 15 / 3 = 5
});

test("add-sketch-extrude appends a plain sketch and its extrude, which Design reads and the model says builds (AE-3)", async () => {
  const { partDocument, readDesignDocument } = await import("../../../workspaces/design/src/document.ts");
  const text = JSON.stringify({ workspaces: { design: design() } });
  // Design's own reader takes each shape appended to a document as the app saves it (a box, version 30).
  const real = JSON.stringify({ workspaces: { design: partDocument("box", 40, 30, 20) } });
  for (const at of [0, 1, 2]) assert.doesNotThrow(() => readDesignDocument(JSON.parse(editFile(real, "add-sketch-extrude", at)).workspaces.design), `shape ${at}`);
  // 0: a rectangle on XY, 10 + 6 = 16 by 20, by 5: 16 × 20 × 5 = 1,600 mm³. Ids from 6: sketch-6, point-7..10, line-11..14, feature-15.
  const d = JSON.parse(editFile(text, "add-sketch-extrude", 0)).workspaces.design;
  assert.equal(d.nextId, 16);
  const [sketch, extrude] = d.timeline.features.slice(-2);
  assert.equal(sketch.id, "sketch-6");
  assert.equal(extrude.id, "feature-15");
  assert.deepEqual(extrude.intent.parameters, { sketch: "sketch-6", distance: 5 });
  assert.deepEqual(documentRules(d), []);
  assert.equal(kernelVerdict(extrude, d), "builds");
  assert.equal(modelVolume(d, extrude), 1600);
  assert.equal(expectedView(d).bodies, 3);
  // 1: a circle on XZ, radius 4 + 6 % 7 = 10, by 12 flipped: π·10²·12 = 1200π mm³.
  const c = JSON.parse(editFile(text, "add-sketch-extrude", 1)).workspaces.design;
  const ce = c.timeline.features.at(-1);
  assert.deepEqual(ce.intent.parameters, { sketch: "sketch-6", distance: 12, flip: true });
  assert.equal(kernelVerdict(ce, c), "builds");
  assert.ok(Math.abs(modelVolume(c, ce) - 1200 * Math.PI) <= 1e-9);
  // 2: a right triangle on YZ with legs 30 and 10 + 6 % 9 = 16, by 8 + 6 % 5 = 9: 30 × 16 / 2 × 9 = 2,160 mm³.
  const t = JSON.parse(editFile(text, "add-sketch-extrude", 2)).workspaces.design;
  const te = t.timeline.features.at(-1);
  assert.equal(kernelVerdict(te, t), "builds");
  assert.equal(modelVolume(t, te), 2160);
});

test("a good file keeps every rule, and each broken rule is named", () => {
  assert.deepEqual(documentRules(design()), []);
  const twice = design();
  twice.sketches[0].curves.push({ id: "point-4", kind: "line" });
  assert.deepEqual(documentRules(twice), ["id point-4 is used twice"]);
  const counter = design();
  counter.nextId = 5; // circle-5 was handed out, so the counter must be past 5
  assert.deepEqual(documentRules(counter), ["id circle-5 is not below nextId 5"]);
  const marker = design();
  marker.timeline.marker = "feature-9";
  assert.deepEqual(documentRules(marker), ["the marker names feature-9, which is not in the timeline"]);
  const order = design();
  [order.timeline.features[1], order.timeline.features[2]] = [order.timeline.features[2], order.timeline.features[1]];
  assert.deepEqual(documentRules(order), ["feature-3 is built from sketch-2, which comes after it"]);
  const lost = design();
  lost.timeline.features.splice(1, 1);
  assert.deepEqual(documentRules(lost), ["sketch sketch-2 has 0 timeline items"]);
  // 27e: a projection's id is one of the counter's too, and it names what it made in its sketch.
  const projected = design();
  projected.sketches[0].projected = [{ id: "point-4", feature: "feature-1", edge: "front+top", made: "circle-5" }];
  assert.deepEqual(documentRules(projected), ["id point-4 is used twice"]);
  projected.sketches[0].projected = [{ id: "projection-6", feature: "feature-1", edge: "front+top", made: "line-9" }];
  projected.nextId = 7;
  assert.deepEqual(documentRules(projected), ["projection projection-6 names line-9, which is not in sketch sketch-2"]);
});

test("a new id comes from the counter, worked by hand (25a5)", () => {
  const before = design(); // ids 1 to 5 handed out, the counter at 6
  // Nothing new: nothing to judge.
  assert.deepEqual(reusedIds(before, design()), []);
  // A new sketch taking the counter's 6 (and the counter moving to 7) is right.
  const drawn = design();
  drawn.sketches.push({ id: "sketch-6", plane: "XY", points: [], curves: [] });
  drawn.timeline.features.push({ id: "sketch-6", dependsOn: [], intent: { type: "sketch", parameters: { plane: "XY" } }, suppressed: false });
  drawn.nextId = 7;
  assert.deepEqual(reusedIds(before, drawn), []);
  // The "reuse-ids" plant's way: Sketch 2 and its extrude deleted leave feature-1 the largest id in use, so a sketch made next
  // takes 1 + 1 = 2 instead of the counter's 6: sketch-2 again, a number handed out before.
  const deleted = design();
  deleted.timeline.features = deleted.timeline.features.filter((f) => f.id === "feature-1");
  deleted.sketches = [];
  const reused = structuredClone(deleted);
  reused.sketches.push({ id: "sketch-2", plane: "XY", points: [], curves: [] });
  reused.timeline.features.push({ id: "sketch-2", dependsOn: [], intent: { type: "sketch", parameters: { plane: "XY" } }, suppressed: false });
  assert.deepEqual(reusedIds(deleted, reused), ["sketch-2 is new, but the counter was already at 6: its number was handed out before"]);
  // One below the counter (5) is caught; the counter itself (6) is not: the boundary, exactly.
  const five = structuredClone(deleted);
  five.profiles.push({ id: "profile-5" });
  assert.equal(reusedIds(deleted, five).length, 1);
  const six = structuredClone(deleted);
  six.profiles.push({ id: "profile-6" });
  assert.deepEqual(reusedIds(deleted, six), []);
  // A curve or point inside a sketch counts as well as a feature.
  const curve = design();
  curve.sketches[0].curves.push({ id: "line-2", kind: "line" });
  assert.equal(reusedIds(before, curve).length, 1);
});

test("regression (#765, monkey seed 359820996): a point pinned to the edited box's corner follows it, and is no leak", () => {
  // Box 24 made 12 → 40 wide; sketch-16's point-34 is pinned to its front-right-top corner, so Design moves it from
  // x 12 to x 40 in the edit's own step (26f). The monkey called that "its sketches changed" at action 1536.
  const sketch = (x) => ({ id: "sketch-16", constraints: [], curves: [{ id: "circle-35", kind: "circle", centre: "point-34", radius: 55.86 }, { id: "line-36", kind: "line", start: "point-28", end: "point-37" }], pins: [{ feature: "feature-24", kind: "endpoint", name: "front+right&front+top&right+top", point: "point-34" }], points: [{ id: "point-28", x: 36.5, y: 91 }, { id: "point-34", x, y: 5 }, { id: "point-37", x: 0, y: 0 }] });
  const box = (width) => ({ id: "feature-24", dependsOn: [], suppressed: false, intent: { type: "box", parameters: { width, depth: 20, height: 5 }, summary: `Box: ${width} × 20 × 5 mm` }, provenance: { from: [], self: { id: "feature-24", label: "Box 24", workspace: "design" } } });
  const doc = (width, x) => ({ nextId: 40, sketches: [sketch(x)], kept: {}, timeline: { features: [box(width)] } });
  assert.deepEqual(editLeaks(doc(12, 12), doc(40, 40)), []);
  // A projected circle's radius and a projected line's ends follow the same way.
  const projected = (r, x) => ({ ...doc(40, 40), sketches: [{ ...sketch(40), projected: [{ id: "projection-1", feature: "feature-24", edge: "e", made: "circle-35" }, { id: "projection-2", feature: "feature-24", edge: "f", made: "line-36" }], curves: [{ id: "circle-35", kind: "circle", centre: "point-34", radius: r }, { id: "line-36", kind: "line", start: "point-28", end: "point-37" }], points: [{ id: "point-28", x, y: 91 }, { id: "point-34", x: 40, y: 5 }, { id: "point-37", x: 0, y: 0 }] }] });
  assert.deepEqual(editLeaks(projected(55.86, 36.5), projected(70, 50)), []);
  // Controls: a point no pin or projection holds, a pinned point's id, the pins themselves and a free circle's radius still count.
  const free = doc(40, 40);
  free.sketches[0].points[0].x = 37;
  assert.deepEqual(editLeaks(doc(12, 12), free), ["its sketches changed"]);
  const renamed = doc(40, 40);
  renamed.sketches[0].pins[0].feature = "feature-1";
  assert.deepEqual(editLeaks(doc(12, 12), renamed), ["its sketches changed"]);
  const radius = doc(40, 40);
  radius.sketches[0].curves[0].radius = 60;
  assert.deepEqual(editLeaks(doc(12, 12), radius), ["its sketches changed"]);
});

test("an Edit feature step changes only its item's sizes, worked by hand (25a5)", () => {
  const before = design();
  // Extrude feature-3's distance 10 → 25: one item, only its sizes. Nothing leaks.
  const edited = design();
  edited.timeline.features[2].intent.parameters.distance = 25;
  assert.deepEqual(editLeaks(before, edited), []);
  // The box's width 40 → 50 with its summary: still only its sizes.
  const box = design();
  box.timeline.features[0].intent = { type: "box", parameters: { width: 50, depth: 30, height: 20 }, summary: "Box: 50 × 30 × 20 mm" };
  assert.deepEqual(editLeaks(before, box), []);
  // The "edit-leaks" plant's way: the box changed too when the extrude was edited.
  const leak = structuredClone(edited);
  leak.timeline.features[0].intent.parameters.height = 25;
  assert.deepEqual(editLeaks(before, leak), ["2 items changed (feature-1, feature-3), not one"]);
  // The edited item suppressed, the marker moved, the sketch or the counter touched: each named.
  const off = structuredClone(edited);
  off.timeline.features[2].suppressed = true;
  assert.deepEqual(editLeaks(before, off), ["feature-3 changed more than its sizes"]);
  const marker = structuredClone(edited);
  marker.timeline.marker = "sketch-2";
  assert.deepEqual(editLeaks(before, marker), ["the marker moved"]);
  const sketch = structuredClone(edited);
  sketch.sketches[0].curves[0].radius = 6;
  assert.deepEqual(editLeaks(before, sketch), ["its sketches changed"]);
  const counter = structuredClone(edited);
  counter.nextId = 7;
  assert.deepEqual(editLeaks(before, counter), ["its nextId changed"]);
  // An item gone or moved is not an edit at all.
  const dropped = design();
  dropped.timeline.features.pop();
  assert.deepEqual(editLeaks(before, dropped), ["the items went from feature-1, sketch-2, feature-3 to feature-1, sketch-2"]);
});

test("the edits made to a file before opening it", () => {
  const text = JSON.stringify({ workspaces: { design: design() } });
  const read = (edit, at) => JSON.parse(editFile(text, edit, at)).workspaces.design.timeline;
  assert.equal(read("suppress", 4).features[1].suppressed, true); // 4 mod 3 items = item 1, Sketch 2
  assert.equal(read("marker", 2).marker, "feature-3");
  assert.equal(read("marker-start", 0).marker, "start");
  assert.deepEqual(read("swap", 0).features.map((f) => f.id), ["sketch-2", "feature-1", "feature-3"]);
  assert.deepEqual(read("drop", 1).features.map((f) => f.id), ["feature-1", "feature-3"]);
  assert.equal(read("bad-number", 0).features[0].intent.parameters.width, -1); // item 0, its first number (width), value 0 of [-1, 0, 1e308, "12"]
  assert.deepEqual(JSON.parse(editFile(text, "same", 0)), JSON.parse(text));
  assert.throws(() => JSON.parse(editFile(text, "truncate", 40)), SyntaxError); // 45% of the file
});

test("the shrinker finds the actions that matter, by hand", async () => {
  const list = [1, 2, 3, 4, 5, 6, 7, 8];
  // Fails only with both 3 and 6: nothing smaller fails, and dropping either passes.
  assert.deepEqual((await shrink(list, async (l) => l.includes(3) && l.includes(6))).list, [3, 6]);
  assert.deepEqual((await shrink(list, async (l) => l.includes(5))).list, [5]);
  // A list that fails only whole stays whole.
  assert.deepEqual((await shrink(list, async (l) => l.length === 8)).list, list);
  // The budget is kept.
  let tries = 0;
  await shrink(list, async () => (tries++, false), 5);
  assert.equal(tries, 5);
});

test("a failure that does not come back on replay is kept whole, after one replay (issue #248)", async () => {
  const list = [1, 2, 3, 4, 5, 6, 7, 8];
  // A timing failure: the replay of the whole list passes. Worked by hand: one replay (the whole list), no shrinking,
  // the eight actions kept as they were and replayed false.
  let replays = 0;
  const out = await shrinkFailure(list, async () => (replays++, false));
  assert.deepEqual(out, { list, tries: 1, replayed: false, outOfTime: false });
  assert.equal(replays, 1);
  // A failure that does come back is shrunk as before: both 3 and 6 matter, so [3, 6], replayed true.
  const back = await shrinkFailure(list, async (l) => l.includes(3) && l.includes(6));
  assert.deepEqual(back.list, [3, 6]);
  assert.equal(back.replayed, true);
  assert.equal(back.outOfTime, false);
});

test("shrinking stops at its deadline and keeps the shortest list found so far (issue #248)", async () => {
  const list = [1, 2, 3, 4, 5, 6, 7, 8];
  // A clock that moves one minute per replay; the deadline is 2 minutes after the start.
  // Worked by hand: replay 1 is the whole list (clock 0 -> 1); replay 2 is the first half [1, 2, 3, 4], which holds 3
  // (clock 1 -> 2), so it is kept; then the clock reads 2 >= 2, every later candidate is refused unrun, and [1, 2, 3, 4]
  // is the answer after exactly 2 replays.
  let clock = 0;
  const fails = async (l) => (clock++, l.includes(3));
  const out = await shrinkFailure(list, fails, { deadline: 2, now: () => clock });
  assert.deepEqual(out, { list: [1, 2, 3, 4], tries: 2, replayed: true, outOfTime: true });
  // With no deadline the same failure shrinks all the way to [3].
  clock = 0;
  assert.deepEqual((await shrinkFailure(list, fails)).list, [3]);
});

test("a failure's kind ignores its numbers", () => {
  assert.equal(signature({ check: "Bodies group matches the file", message: "3 bodies listed, the file builds 2" }), signature({ check: "Bodies group matches the file", message: "1 bodies listed, the file builds 0" }));
  assert.notEqual(signature({ check: "a", message: "x 1" }), signature({ check: "b", message: "x 1" }));
});

test("the next action is the same for the same seed, and never a skipped button", () => {
  const page = { prompt: false, targets: [...SKIP_TARGETS].map((sel) => ({ sel })).concat([{ sel: "#extrude", hot: true }, { sel: "#ok" }]), inputs: [{ sel: "#width", type: "number" }], rows: [], sketching: false, haveSave: true };
  const run = (seed) => {
    const random = rng(seed);
    return Array.from({ length: 300 }, () => nextAction(random, page));
  };
  assert.deepEqual(run(3), run(3));
  const clicked = run(3).filter((a) => a.do === "click").map((a) => a.sel);
  assert.ok(clicked.length > 20);
  assert.ok(clicked.every((s) => !SKIP_TARGETS.has(s)), "a skipped button was clicked");
});

test("MONKEY_FOCUS=edit opens item menus and double-clicks about four times as often (25a5)", () => {
  const page = { prompt: false, targets: [{ sel: "#extrude", hot: true }], inputs: [], rows: [{ sel: "li[data-item=\"sketch-2\"]", sketch: true }], sketching: false, haveSave: true };
  const share = (focus) => {
    const random = rng(5);
    const all = Array.from({ length: 4000 }, () => nextAction(random, { ...page, focus }));
    return all.filter((a) => a.do === "menu" || a.do === "double").length / all.length;
  };
  // Without it menu and double weigh 5 + 4 = 9 of 30 + 12 + 3 + 4 + 2 + 12 + 5 + 6 + 4 + 3 + 6 + 1 + 7 + 4 + 3 + 4 = 106: 8.5%.
  // With it 20 + 16 = 36 of 133: 27%. 4000 draws spread a share by about sqrt(0.27 × 0.73 / 4000) ≈ 0.7%, so 2% is three of those.
  assert.ok(Math.abs(share(undefined) - 9 / 106) < 0.02, `without focus ${share(undefined)}`);
  assert.ok(Math.abs(share("edit") - 36 / 133) < 0.02, `with focus ${share("edit")}`);
});

test("MONKEY_FOCUS=timeline, ask, refused and phone steer the plant hunts (issue sweep 11 Dec, #112, #116)", async () => {
  const page = { prompt: false, targets: [{ sel: "#extrude", hot: true }], inputs: [], rows: [{ sel: "li[data-item=\"sketch-2\"]", sketch: true }], sketching: false, haveSave: true };
  const draws = (focus) => {
    const random = rng(7);
    return Array.from({ length: 4000 }, () => nextAction(random, { ...page, focus }));
  };
  const share = (all, keep) => all.filter(keep).length / all.length;
  // Without focus: menu 5, open 6, unstick 4, resize 3 of 106 (the test above). With "timeline": menu 20, open 18 and
  // unstick 12 of 106 + 15 + 12 + 8 = 141; "phone": resize 10 and unstick 12 of 106 + 7 + 8 = 121. 2% is three spreads.
  const plain = draws(undefined);
  const timeline = draws("timeline");
  const phone = draws("phone");
  assert.ok(Math.abs(share(plain, (a) => a.do === "open") - 6 / 106) < 0.02);
  assert.ok(Math.abs(share(timeline, (a) => a.do === "menu") - 20 / 141) < 0.02, `menu ${share(timeline, (a) => a.do === "menu")}`);
  assert.ok(Math.abs(share(timeline, (a) => a.do === "open") - 18 / 141) < 0.02, `open ${share(timeline, (a) => a.do === "open")}`);
  assert.ok(Math.abs(share(timeline, (a) => a.do === "unstick") - 12 / 141) < 0.02);
  // Its file edits only add solids, suppress and move the marker: suppressing two in five.
  const edits = timeline.filter((a) => a.do === "open").map((a) => a.edit);
  assert.ok(edits.every((e) => ["add-solid", "suppress", "marker"].includes(e)), edits.join());
  assert.ok(Math.abs(edits.filter((e) => e === "suppress").length / edits.length - 2 / 5) < 0.06);
  assert.ok(Math.abs(share(phone, (a) => a.do === "resize") - 10 / 121) < 0.02, `resize ${share(phone, (a) => a.do === "resize")}`);
  assert.ok(Math.abs(share(phone, (a) => a.do === "unstick") - 12 / 121) < 0.02);
  assert.ok(phone.filter((a) => a.do === "resize").every((a) => a.size[0] === 375), "phone resizes only to phone width");
  assert.ok(plain.some((a) => a.do === "resize" && a.size[0] !== 375), "without focus every size");
  // "ask" (private bug-reports #112): each step towards the Delete question is taken as soon as the page offers it, 7 times in
  // 10, or by the usual draw otherwise. 2000 draws spread 0.7 by sqrt(0.7 × 0.3 / 2000) ≈ 1%, so 3% is three of those. The
  // usual draw can take the step too, so the share is a little over 0.7, by at most a third of the 0.3 left.
  const asks = (targets) => {
    const random = rng(7);
    return Array.from({ length: 2000 }, () => nextAction(random, { ...page, focus: "ask", targets: [...page.targets, ...targets] }));
  };
  const escaped = share(asks([{ sel: "#delete-ask-cancel" }, { sel: "#delete-ask-confirm" }]), (a) => a.do === "unstick");
  assert.ok(escaped > 0.67 && escaped < 0.75, `Escape on the question ${escaped}`);
  const deleted = share(asks([{ sel: "#row-menu-delete" }]), (a) => a.sel === "#row-menu-delete");
  assert.ok(deleted > 0.67 && deleted < 0.81, `the menu's Delete ${deleted}`);
  assert.ok(asks([]).filter((a) => a.do === "open").every((a) => a.edit === "add-sketch-extrude"), "its files add a sketch and the extrude built from it");
  assert.ok(share(asks([]), (a) => a.do === "menu") > share(timeline, (a) => a.do === "menu"), "a menu more often than timeline's");
  // "refused" (private bug-reports #116): files opened as often as with "timeline", 18 of 106 + 12 = 118, each adding a solid
  // or giving one a size no solid can have, half and half.
  const refused = draws("refused");
  assert.ok(Math.abs(share(refused, (a) => a.do === "open") - 18 / 118) < 0.02, `open ${share(refused, (a) => a.do === "open")}`);
  const sizes = refused.filter((a) => a.do === "open").map((a) => a.edit);
  assert.ok(sizes.every((e) => e === "add-solid" || e === "bad-number"), sizes.join());
  assert.ok(Math.abs(sizes.filter((e) => e === "bad-number").length / sizes.length - 1 / 2) < 0.06);
  // The four plants random seeds stopped reaching carry their focus to the hunt.
  assert.equal(MONKEY_PLANTS["bar-forgets-suppressed"].focus, "timeline");
  assert.equal(MONKEY_PLANTS["escape-keeps-delete-ask"].focus, "ask");
  assert.equal(MONKEY_PLANTS["no-finish-on-phone"].focus, "phone");
  assert.equal(MONKEY_PLANTS["failed-body-rows"].focus, "refused");
  // And so does a model plant, with its seeds and its check.
  const reuse = (await allPlants())["reuse-ids"];
  assert.deepEqual([reuse.focus, reuse.seeds, reuse.expect, reuse.edits.length > 0], ["edit", 12, "ids come from the counter", true]);
});

test("issue #944: a file opened may gain numbers for Combine pieces that first appear, and nothing else", () => {
  // Seed 202612071, action 1316: a suppress edit made Combine 12 leave a second piece, which the app numbers when it first
  // appears (section 8, rule 1: given once, stored), as Body 13 after Bodies 1 to 12, and remembers its faces.
  const design = (bodies, nextBody) => ({
    version: 38,
    nextId: 13,
    nextBody,
    bodies,
    timeline: { features: [
      { id: "feature-4", dependsOn: [], intent: { type: "sphere", parameters: { diameter: 20 } }, suppressed: false },
      { id: "feature-7", dependsOn: [], intent: { type: "cylinder", parameters: { diameter: 10, height: 30 } }, suppressed: true },
      { id: "feature-12", dependsOn: ["feature-4", "feature-7"], intent: { type: "combine", parameters: { target: "body:feature-4", tools: ["body:feature-7"], operation: "cut", keepTools: false } }, suppressed: false },
    ] },
  });
  const file = (d) => JSON.stringify({ formatVersion: 2, workspaces: { design: d } });
  const old = Array.from({ length: 12 }, (_, k) => ({ id: `body:feature-${k + 1}`, number: k + 1 }));
  const piece = { faces: ["face:feature-4/upper", "face:feature-7/side", "face:feature-7/top"], id: "body:feature-12/piece:1", number: 13 };
  const valid = file(design(old, 13));
  assert.equal(newPiecesOnly(valid, file(design([...old, piece], 14))), true, "the new piece numbered 13, next 14");
  assert.equal(newPiecesOnly(valid, valid), true, "no piece: the same file");
  // Anything else is still a difference the check reports.
  assert.equal(newPiecesOnly(valid, file(design([...old, piece], 13))), false, "the next number not moved on");
  assert.equal(newPiecesOnly(valid, file(design([...old, { ...piece, number: 12 }], 14))), false, "a number already given");
  assert.equal(newPiecesOnly(valid, file(design([...old, { ...piece, id: "body:feature-99/piece:1" }], 14))), false, "a piece of no item in the file");
  assert.equal(newPiecesOnly(valid, file(design([...old, { ...piece, id: "body:feature-12" }], 14))), false, "not a piece");
  assert.equal(newPiecesOnly(valid, file(design([old[1], old[0], ...old.slice(2), piece], 14))), false, "the file's own numbers moved");
  const renamed = JSON.parse(file(design([...old, piece], 14)));
  renamed.workspaces.design.timeline.features[0].suppressed = true;
  assert.equal(newPiecesOnly(valid, JSON.stringify(renamed)), false, "another change besides the piece");
  assert.equal(newPiecesOnly(valid, "{"), false, "not JSON");
});

test("every monkey plant still applies to its file", () => {
  for (const [name, p] of Object.entries(MONKEY_PLANTS))
    for (const e of p.edits) {
      const text = readFileSync(new URL(`../../../${e.file}`, import.meta.url), "utf8");
      assert.equal(text.split(e.find).length, 2, `${name}: its text is not in ${e.file} exactly once`);
    }
});

test("hand-worked: what a file with Combines should show (35f1d)", () => {
  const box = (id) => ({ id, intent: { type: "box", parameters: { width: 10, depth: 10, height: 10 }, summary: "Box: 10 × 10 × 10 mm" }, provenance: { self: { workspace: "design", id, label: id }, from: [] }, dependsOn: [], suppressed: false });
  const combine = (id, target, tools, keepTools = false) => ({ id, intent: { type: "combine", parameters: { target, tools, operation: "cut", keepTools }, summary: "Combine" }, provenance: { self: { workspace: "design", id, label: id }, from: [] }, dependsOn: [], suppressed: false });
  // Boxes 1, 2 and 3 (feature-1, -2, -4); feature-3 cuts Box 2 from Box 1, leaving Box 1 in two (its piece numbered 4 by the app).
  const design = {
    version: 7,
    nextId: 5,
    profiles: [],
    sketches: [],
    timeline: { features: [box("feature-1"), box("feature-2"), combine("feature-3", "body:feature-1", ["body:feature-2"]), box("feature-4")] },
    bodies: [{ id: "body:feature-1", number: 1 }, { id: "body:feature-2", number: 2 }, { id: "body:feature-4", number: 3 }, { id: "body:feature-3/piece:1", number: 4 }],
    nextBody: 5,
  };
  const v = expectedView(design);
  // Walking the timeline: Box 2 used up; Box 1 changed in place (still Body 1, its volume no longer a box's); the piece added
  // as its Combine builds, so before Box 3, which comes after the Combine.
  assert.deepEqual(v.rows, [
    { row: "body-1", place: 1, id: "feature-1", body: "body:feature-1", combined: true },
    { row: "body-4", place: 4, id: "feature-3", body: "body:feature-3/piece:1", piece: true, combined: true },
    { row: "body-3", place: 3, id: "feature-4", body: "body:feature-4" },
  ]);
  assert.deepEqual(v.solids, ["feature-1", "feature-2", "feature-4"]);
  // The rebuild keeps the Combine's 2 inputs.
  assert.equal(v.held, 2);
  // The piece's number is the file's, kept while its Combine is there.
  assert.deepEqual(v.numbered.bodies.at(-1), { id: "body:feature-3/piece:1", number: 4 });
  // The Combine failed (the bar marks it): nothing changes, Box 2 stays, no piece, nothing held.
  const failed = expectedView(design, new Set(["feature-3"]));
  assert.deepEqual(failed.rows.map((r) => r.row), ["body-1", "body-2", "body-3"]);
  assert.equal(failed.held, 0);
  // Box 2 suppressed: the Combine has a body missing, so it does nothing (greyed in the app).
  const off = structuredClone(design);
  off.timeline.features[1].suppressed = true;
  assert.deepEqual(expectedView(off).rows.map((r) => r.row), ["body-1", "body-3"]);
  // Keep tools: Box 2 stays, in its place.
  const kept = structuredClone(design);
  kept.timeline.features[2].intent.parameters.keepTools = true;
  assert.deepEqual(expectedView(kept).rows.map((r) => r.row), ["body-1", "body-2", "body-4", "body-3"]);
  // After the rollback marker: not built, so no change.
  const rolled = { ...structuredClone(design), timeline: { ...structuredClone(design.timeline), marker: "feature-2" } };
  assert.deepEqual(expectedView(rolled).rows.map((r) => r.row), ["body-1", "body-2"]);
  // The Combine deleted: its piece's number goes (the app drops it), the counter stays.
  const gone = structuredClone(design);
  gone.timeline.features.splice(2, 1);
  assert.deepEqual(expectedView(gone).numbered.bodies.map((b) => b.id), ["body:feature-1", "body:feature-2", "body:feature-4"]);
});

test("regression (#767, monkey seed 359821374): a piece's remembered faces are kept when the file's bodies are numbered again", () => {
  const box = (id) => ({ id, intent: { type: "box", parameters: { width: 10, depth: 10, height: 10 }, summary: "Box: 10 × 10 × 10 mm" }, provenance: { self: { workspace: "design", id, label: id }, from: [] }, dependsOn: [], suppressed: false });
  const combine = (id) => ({ id, intent: { type: "combine", parameters: { target: "body:feature-1", tools: ["body:feature-2"], operation: "cut", keepTools: false }, summary: "Combine" }, provenance: { self: { workspace: "design", id, label: id }, from: [] }, dependsOn: ["feature-1", "feature-2"], suppressed: false });
  // Box 1 cut by Box 2 into two pieces; the file (version 13 on) remembers the piece's faces, which the app keeps on save.
  const faces = ["face:feature-1/top", "face:feature-2/left"];
  const file = {
    workspaces: {
      design: {
        version: 29,
        nextId: 4,
        profiles: [],
        sketches: [],
        timeline: { features: [box("feature-1"), box("feature-2"), combine("feature-3")] },
        bodies: [{ id: "body:feature-1", number: 1 }, { id: "body:feature-2", number: 2 }, { faces, id: "body:feature-3/piece:1", number: 3 }],
        nextBody: 4,
      },
    },
  };
  // "add-solid" appends a box (feature-4): numbered 4 after the file's 3, and the piece keeps its faces as the app does.
  const added = JSON.parse(editFile(JSON.stringify(file), "add-solid", 3)); // 3 % 3 = 0: a box (3 / 3 = 1, not a multiple of 4)
  const settled = JSON.parse(settledText(JSON.stringify(added))).workspaces.design;
  assert.deepEqual(settled.bodies, [{ id: "body:feature-1", number: 1 }, { id: "body:feature-2", number: 2 }, { faces, id: "body:feature-3/piece:1", number: 3 }, { id: "body:feature-4", number: 4 }]);
  assert.equal(settled.nextBody, 5);
});

test("hand-worked: what a file with Extrude Join, Cut and Intersect should show (SL #507)", () => {
  const item = (id, type, parameters, dependsOn = []) => ({ id, intent: { type, parameters, summary: id }, provenance: { self: { workspace: "design", id, label: id }, from: [] }, dependsOn, suppressed: false });
  const box = (id) => item(id, "box", { width: 10, depth: 10, height: 10 });
  const sketch = (id) => item(id, "sketch", { plane: "XY" });
  const extrude = (id, s, operation, bodies) => item(id, "extrude", { sketch: s, distance: 5, operation, bodies }, [s, ...bodies.map((b) => b.slice(5))]);
  // Box 1 and Box 2 (feature-1, -2); Extrude 1 (feature-4) cuts from Box 1; Extrude 2 (feature-6) joins Box 2 and has a
  // piece apart from it, its own body (version 16), numbered 3 by the app when it was built; then Box 3 (feature-7), 4.
  const design = {
    version: 17,
    nextId: 8,
    profiles: [],
    sketches: [],
    timeline: { features: [box("feature-1"), box("feature-2"), sketch("sketch-3"), extrude("feature-4", "sketch-3", "cut", ["body:feature-1"]), sketch("sketch-5"), extrude("feature-6", "sketch-5", "join", ["body:feature-2"]), box("feature-7")] },
    bodies: [{ id: "body:feature-1", number: 1 }, { id: "body:feature-2", number: 2 }, { id: "body:feature-6", number: 3 }, { id: "body:feature-7", number: 4 }],
    nextBody: 5,
  };
  const v = expectedView(design);
  // An extrude with an operation changes the bodies it picks in place and has no row of its own for a Cut or an
  // Intersect; a Join's piece apart from the bodies it joins is its own body, which only the kernel can say is there,
  // so it is a piece row, added as the extrude builds: before Box 3.
  assert.deepEqual(v.rows, [
    { row: "body-1", place: 1, id: "feature-1", body: "body:feature-1", combined: true },
    { row: "body-2", place: 2, id: "feature-2", body: "body:feature-2", combined: true },
    { row: "body-3", place: 3, id: "feature-6", body: "body:feature-6", piece: true, combined: true },
    { row: "body-4", place: 4, id: "feature-7", body: "body:feature-7" },
  ]);
  // Neither extrude is a solid that makes a body of its own up front.
  assert.deepEqual(v.solids, ["feature-1", "feature-2", "feature-7"]);
  // The rebuild keeps each one's inputs, to build it again at once (rebuild.ts booleanSteps' holds): the body picked and
  // the extrude's own body, 2 each, 4 in all.
  assert.equal(v.held, 4);
  // No number is given out to either extrude: the file's numbers stand, the counter stays at 5.
  assert.deepEqual(v.numbered, { bodies: design.bodies, nextBody: 5 });
  // The Join's own body not numbered yet (the kernel left nothing apart, or it was never built): no row, no number.
  const joined = { ...structuredClone(design), bodies: design.bodies.filter((b) => b.id !== "body:feature-6") };
  assert.deepEqual(expectedView(joined).rows.map((r) => r.row), ["body-1", "body-2", "body-4"]);
  assert.deepEqual(expectedView(joined).numbered.bodies.map((b) => b.id), ["body:feature-1", "body:feature-2", "body:feature-7"]);
  // A Cut on two bodies keeps three: both bodies and its own.
  const two = structuredClone(design);
  two.timeline.features[3] = extrude("feature-4", "sketch-3", "cut", ["body:feature-1", "body:feature-2"]);
  assert.equal(expectedView(two).held, 3 + 2);
  // Intersect: like a Cut, no row of its own.
  const meet = structuredClone(design);
  meet.timeline.features[3] = extrude("feature-4", "sketch-3", "intersect", ["body:feature-1"]);
  assert.deepEqual(expectedView(meet).rows.map((r) => r.row), ["body-1", "body-2", "body-3", "body-4"]);
  // The Cut failed (the bar marks it): Box 1 as it was, nothing held for it.
  const failed = expectedView(design, new Set(["feature-4"]));
  assert.deepEqual(failed.rows[0], { row: "body-1", place: 1, id: "feature-1", body: "body:feature-1" });
  assert.equal(failed.held, 2);
  // Box 2 suppressed: the Join has a body missing, so it is greyed: no piece, nothing held for it.
  const off = structuredClone(design);
  off.timeline.features[1].suppressed = true;
  assert.deepEqual(expectedView(off).rows.map((r) => r.row), ["body-1", "body-4"]);
  assert.equal(expectedView(off).held, 2);
  // Its sketch suppressed: the Cut is greyed too, Box 1 as it was.
  const noSketch = structuredClone(design);
  noSketch.timeline.features[2].suppressed = true;
  assert.equal(expectedView(noSketch).rows[0].combined, undefined);
  // The Join deleted: its own body's number goes, the counter stays.
  const gone = structuredClone(design);
  gone.timeline.features.splice(5, 1);
  assert.deepEqual(expectedView(gone).numbered, { bodies: design.bodies.filter((b) => b.id !== "body:feature-6"), nextBody: 5 });
});

test("35f1d: Combine is drawn only when the page offers it, about 6 picks in the weights' total, each well formed", () => {
  const base = { prompt: false, targets: [{ sel: "#ok" }], inputs: [], rows: [{ sel: "#r", body: true }], sketching: false, haveSave: true };
  const draws = (page) => {
    const random = rng(7);
    return Array.from({ length: 4000 }, () => nextAction(random, page));
  };
  assert.equal(draws(base).filter((a) => a.do === "combine").length, 0);
  const combines = draws({ ...base, combine: true }).filter((a) => a.do === "combine");
  // The weights with these rows and a save, not sketching: click 30, canvas 12, hover 3, drag 4, wheel 2, key 12, menu 5, row 6,
  // double 4, resize 3, open 6, reload 1, undo-redo 7, select-bodies 4, round-trip 3, unstick 4, combine 6 = 112; 6/112 of 4000 ≈ 214,
  // spread by about sqrt(4000 × 0.054 × 0.946) ≈ 14, so 60 is over four of those.
  assert.ok(Math.abs(combines.length - 214) < 60, `${combines.length} Combines drawn`);
  for (const a of combines) {
    assert.ok(a.a >= 0 && a.a < 1 && a.b >= 0 && a.b < 1);
    assert.ok(["join", "cut", "intersect"].includes(a.op));
    assert.equal(typeof a.keep, "boolean");
    assert.equal(typeof a.ok, "boolean");
  }
});

test("regression (35f1d monkey, seed 1): a built Move keeps the bodies it moved as they were, and the leak allowance counts them", () => {
  // Found as "the kernel holds 4 bodies, the Bodies group lists 3": two spheres and a box, one sphere moved 1.5 mm. The
  // rebuild keeps the moved sphere as it was (rebuild.ts moveBodies' holds) beside the 3 shown: 3 + 1 = 4, no leak.
  const item = (id, type, parameters) => ({ id, intent: { type, parameters, summary: type }, provenance: { self: { workspace: "design", id, label: id }, from: [] }, dependsOn: [], suppressed: false });
  const design = {
    version: 7,
    nextId: 5,
    profiles: [],
    sketches: [],
    timeline: { features: [item("feature-1", "box", { width: 40, depth: 30, height: 10 }), item("feature-2", "sphere", { diameter: 15 }), item("feature-3", "sphere", { diameter: 18 }), item("feature-4", "move", { x: 0, y: 1.5, z: 0, rx: 0, ry: 0, rz: 0, bodies: ["body:feature-2"] })] },
    bodies: [{ id: "body:feature-1", number: 1 }, { id: "body:feature-2", number: 2 }, { id: "body:feature-3", number: 3 }],
    nextBody: 4,
  };
  assert.equal(expectedView(design).held, 1);
  assert.equal(expectedView(design).bodies, 3);
  // The Move failed or its body is gone: it keeps nothing.
  assert.equal(expectedView(design, new Set(["feature-4"])).held, 0);
  const off = structuredClone(design);
  off.timeline.features[1].suppressed = true;
  assert.equal(expectedView(off).held, 0);
});

test("an extrude of a sketch on a suppressed body's face is greyed and makes no body, worked by hand (issue #472)", () => {
  // The nightly's file (seed 202611130, action 22): Box 1 suppressed, Box 2, Sketch 1 drawn on Box 1's front face with
  // its four edges projected, and Extrude 1 of that sketch; the marker at the end. Design greys an item built on a
  // suppressed one, through its sketch's face (26e, Q3), so the sketch and its extrude are off: the only row is Box 2's,
  // Body 2. The monkey used to expect the extrude's Body 3 as well, because the sketch itself is neither suppressed nor
  // rolled back.
  const box = (n, suppressed) => ({ id: `feature-${n}`, intent: { type: "box", parameters: { width: 40, depth: 30, height: 20 }, summary: "Box: 40 × 30 × 20 mm" }, dependsOn: [], suppressed });
  const sketch = { id: "sketch-3", intent: { type: "sketch", parameters: { plane: "face:feature-1/front" }, summary: "Sketch 1 on a face of Box 1" }, dependsOn: ["feature-1"], suppressed: false };
  const extrude = { id: "feature-20", intent: { type: "extrude", parameters: { sketch: "sketch-3", distance: 7 }, summary: "Extrude Sketch 1 by 7 mm" }, dependsOn: ["sketch-3"], suppressed: false };
  const content = { id: "sketch-3", points: [], curves: [], constraints: [], projected: [{ id: "projection-4", feature: "feature-1", edge: "bottom+front", made: "line-7" }] };
  const file = () => ({ version: 21, nextId: 21, profiles: [], sketches: [structuredClone(content)], bodies: [{ id: "body:feature-1", number: 1 }, { id: "body:feature-2", number: 2 }, { id: "body:feature-20", number: 3 }], nextBody: 4, timeline: { features: structuredClone([box(1, true), box(2, false), sketch, extrude]), marker: "feature-20" } });
  assert.deepEqual(expectedView(file()).rows.map((r) => r.row), ["body-2"]);
  assert.deepEqual(expectedView(file()).solids, ["feature-2"]);
  // Box 1 on again: the sketch builds on its face, so the extrude does too: Bodies 1, 2 and 3.
  const on = file();
  on.timeline.features[0].suppressed = false;
  assert.deepEqual(expectedView(on).rows.map((r) => r.row), ["body-1", "body-2", "body-3"]);
  // On an origin plane with only an edge of Box 1 projected: still built on Box 1, so still greyed.
  const projected = file();
  projected.timeline.features[2].intent.parameters.plane = "XZ";
  assert.deepEqual(expectedView(projected).rows.map((r) => r.row), ["body-2"]);
  // On an origin plane with nothing taken from Box 1: it builds whatever Box 1 is.
  const plain = file();
  plain.timeline.features[2].intent.parameters.plane = "XZ";
  plain.sketches[0].projected = [];
  assert.deepEqual(expectedView(plain).rows.map((r) => r.row), ["body-2", "body-3"]);
  // A point pinned to Box 2 (27c), Box 2 suppressed instead: greyed through the pin.
  const pinned = file();
  pinned.timeline.features[0].suppressed = false;
  pinned.timeline.features[1].suppressed = true;
  pinned.sketches[0].pins = [{ point: "point-5", feature: "feature-2" }];
  assert.deepEqual(expectedView(pinned).rows.map((r) => r.row), ["body-1"]);
  // Greyed passes on: a second sketch on a face of the greyed extrude, and its extrude, make nothing either.
  const chain = file();
  chain.timeline.features.push({ id: "sketch-21", intent: { type: "sketch", parameters: { plane: "face:feature-20/end" }, summary: "Sketch 2 on a face of Extrude 1" }, dependsOn: ["feature-20"], suppressed: false });
  chain.timeline.features.push({ id: "feature-22", intent: { type: "extrude", parameters: { sketch: "sketch-21", distance: 3 }, summary: "Extrude Sketch 2 by 3 mm" }, dependsOn: ["sketch-21"], suppressed: false });
  chain.timeline.marker = "feature-22";
  assert.deepEqual(expectedView(chain).rows.map((r) => r.row), ["body-2"]);
});

test("a Duplicate builds only when the body it copies does, worked by hand (issues #472, #475, #479)", () => {
  // The nightly's file (seed 202611090, shortened): Sphere 1 suppressed, then "Mirror of Sphere 1" (a Duplicate built
  // on it), then a box. Design greys an item built on a suppressed one (Q3), so the mirror makes no body: the only row is
  // the box's. The monkey used to expect the mirror's Body 13 as well.
  const sphere = { id: "feature-1", intent: { type: "sphere", parameters: { diameter: 20 }, summary: "Sphere: ⌀20 mm" }, dependsOn: [], suppressed: true };
  const mirror = { id: "feature-26", intent: { type: "duplicate", parameters: { body: "body:feature-1", mirror: "xz" }, summary: "Mirror of Sphere 1 across the XZ plane" }, dependsOn: ["feature-1"], suppressed: false };
  const box = { id: "feature-14", intent: { type: "box", parameters: { width: 24, depth: 20, height: 15 }, summary: "Box: 24 × 20 × 15 mm" }, dependsOn: [], suppressed: false };
  const file = () => ({ version: 16, nextId: 27, profiles: [], sketches: [], bodies: [{ id: "body:feature-1", number: 1 }, { id: "body:feature-14", number: 8 }, { id: "body:feature-26", number: 13 }], nextBody: 16, timeline: { features: structuredClone([sphere, mirror, box]) } });
  assert.deepEqual(expectedView(file()).rows, [{ row: "body-8", place: 8, id: "feature-14", body: "body:feature-14" }]);
  assert.deepEqual(expectedView(file()).solids, ["feature-14"]);
  // The sphere on again: it builds, so its mirror does too, after it in timeline order: Bodies 1, 13 and 8.
  const on = file();
  on.timeline.features[0].suppressed = false;
  assert.deepEqual(expectedView(on).rows.map((r) => r.row), ["body-1", "body-13", "body-8"]);
  // The marker on the sphere: the mirror is rolled back, so only the sphere builds.
  const marked = file();
  marked.timeline.features[0].suppressed = false;
  marked.timeline.marker = "feature-1";
  assert.deepEqual(expectedView(marked).rows.map((r) => r.row), ["body-1"]);
  // Built on a copy that is itself greyed (a Duplicate of the mirror, seed 359806678's chain): greyed too.
  const chain = file();
  chain.timeline.features.push({ id: "feature-30", intent: { type: "duplicate", parameters: { body: "body:feature-26" }, summary: "Duplicate of Mirror 1" }, dependsOn: ["feature-26"], suppressed: false });
  assert.deepEqual(expectedView(chain).rows.map((r) => r.row), ["body-8"]);
  chain.timeline.features[0].suppressed = false;
  assert.equal(expectedView(chain).rows.length, 4);
});

// Issue #398: the nightly unstick's Finish Sketch press failed as "the tester itself" (locator.click: Timeout 2000ms
// exceeded, stuck in "performing click action"). A trace of the replay showed the press reached the page and Finish
// Sketch ran (pointerdown to click handled in 87 ms); Playwright then waited on its own input acknowledgement, which
// in headless Chromium waits for a frame, while software rendering of that long session made none for over 1.3 s.
// pressed() lets a press whose wait ran out count when the page shows it landed; whether it did stays the caller's
// check, and anything other than the time running out is still thrown.
test("a press whose wait ran out counts only when the page shows it landed (#398)", async () => {
  const timeout = Object.assign(new Error("locator.click: Timeout 2000ms exceeded."), { name: "TimeoutError" });
  const loc = (fails) => ({ click: async () => { if (fails) throw fails; } });
  // Clicked normally: landed is never asked.
  let asked = 0;
  assert.equal(await pressed(loc(null), async () => (asked++, false)), true);
  assert.equal(asked, 0);
  // Timed out, but the page shows it landed: fine.
  assert.equal(await pressed(loc(timeout), async () => true), true);
  // Timed out and it never landed: the time-out is thrown, as before.
  await assert.rejects(pressed(loc(timeout), async () => false), /Timeout 2000ms exceeded/);
  // Any other failure (the element went away) is thrown whatever the page shows.
  const gone = new Error("Element is not attached to the DOM");
  await assert.rejects(pressed(loc(gone), async () => true), /not attached/);
});

test("issue #397: a page that never settles is reported with the work still running and what changed between the last two reads", () => {
  const a = { rows: ["body-1 Body 1"], checking: true, rebuilding: false, data: { rebuilding: "false", printCheck: "supports 0" } };
  const b = { rows: ["body-1 Body 1"], checking: true, rebuilding: false, data: { rebuilding: "false", printCheck: "supports 2" } };
  assert.equal(unsettled(a, b), 'still checking; changed: data.printCheck "supports 0" -> "supports 2"');
  assert.equal(unsettled(b, { ...b, checking: false, rows: [] }), 'changed: rows ["body-1 Body 1"] -> []; checking true -> false');
  assert.equal(unsettled(b, { ...b, checking: false }), "changed: checking true -> false");
  assert.equal(unsettled({ ...b, checking: false }, { ...b, checking: false, held: true }), "still held; changed: held - -> true");
  assert.equal(unsettled(null, null), "nothing differed");
});

test("a page that didn't settle says what the kernel did meanwhile (private bug-reports #115)", () => {
  assert.equal(kernelShare([], 9_000), "0 kernel answers, 0.0 s of its work");
  assert.equal(kernelShare([{ at: 1_000, ms: 1_500 }], 9_000), "1 kernel answer, 1.5 s of its work");
  // 1.5 + 0.7 = 2.2 s of work; the older of the two still out went at 2,500, so 9,000 - 2,500 = 6.5 s.
  const calls = [{ at: 1_000, ms: 1_500 }, { at: 4_000 }, { at: 2_500 }, { at: 1_200, ms: 700 }];
  assert.equal(kernelShare(calls, 9_000), "2 kernel answers, 2.2 s of its work, 2 still waited for, the oldest 6.5 s");
});
