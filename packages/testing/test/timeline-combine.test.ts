// The timeline model's Combine (35f1d2, src/timeline-combine.ts): the
// oracle the random sessions trust for Combines, checked here by hand, with
// the working next to each assertion.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyOp, createModel, faceKey, rebuild, resolveFace, UnmodelledCombine, type ConcreteOp, type ModelBody, type ModelFault, type TimelineModel } from "../src/timeline-model.ts";
import { sketchMovedAlone } from "../src/timeline-session.ts";

const run = (m: TimelineModel, ...ops: ConcreteOp[]) => ops.map((op) => applyOp(m, op));
/**
 * A face sketch put after a Combine changing its body, as a drag did before SL #676 item 3 refused it: files saved
 * then still hold such orders, so the model's naming rules for them are kept (the refusal let off for this one drag).
 */
function oldDrag(m: TimelineModel, item: string, to: number) {
  (m.faults as Set<ModelFault>).add("reorder-past-face-body");
  try {
    return run(m, { op: "reorder", item, to });
  } finally {
    (m.faults as Set<ModelFault>).delete("reorder-past-face-body");
  }
}
const faces = (b: ModelBody | undefined) => (b?.faces ?? []).map((f) => [faceKey(f.name), (f.also ?? []).map(faceKey), f.area]);

test("hand-worked: a Join of a 40 × 30 × 20 box and an 8 × 55 × 8 bar from the same corner, faces lying on each other merged", () => {
  const m = createModel();
  run(m, { op: "add-preset", kind: "box", sizes: [40, 30, 20] }, { op: "add-preset", kind: "box", sizes: [8, 55, 8] }, { op: "add-combine", target: "item-1", tool: "item-2", operation: "join", keep: false });
  const r = rebuild(m.doc);
  assert.deepEqual(r.results["item-3"], { status: "built" });
  // The bar is used up (rule 1: its body is gone), so item-2 shows none; item-1's body is the join.
  assert.equal((r.results["item-2"] as { body?: ModelBody }).body, undefined);
  const join = (r.results["item-1"] as { body?: ModelBody }).body;
  // Volume: the box 40·30·20 = 24000, and the bar's part outside it, y 30..55: 8·25·8 = 1600; 25600.
  assert.equal(join?.volume, 25600);
  // Rule 2 and 4, faces in the target's made order then the tool's: the bottoms (z = 0), fronts (y = 0) and lefts
  // (x = 0) lie on each other and merge, answering to both names, the target's first. Areas: bottom 40·30 + 8·25 =
  // 1400; front 40·20 = 800 (the bar's 8·8 lies inside it); box's back (y = 30) 40·20 − 8·8 = 736, where the bar goes
  // through; left 30·20 + 25·8 = 800; right 30·20 = 600; the bar's top beyond the box (z = 8, y 30..55) 8·25 = 200,
  // its end (y = 55) 8·8 = 64, its right (x = 8, y 30..55) 25·8 = 200. Nine faces.
  assert.deepEqual(faces(join), [
    ["item-1/bottom", ["item-2/bottom"], 1400],
    ["item-1/top", [], 1200],
    ["item-1/front", ["item-2/front"], 800],
    ["item-1/back", [], 736],
    ["item-1/left", ["item-2/left"], 800],
    ["item-1/right", [], 600],
    ["item-2/top", [], 200],
    ["item-2/back", [], 64],
    ["item-2/right", [], 200],
  ]);
  // A reference to the bar's top follows it onto the join (rule 2); one to its bottom finds the merged face (rule 4).
  assert.equal((resolveFace(r, { feature: "item-2", role: "top" }) as { area: number }).area, 200);
  assert.equal(faceKey((resolveFace(r, { feature: "item-2", role: "bottom" }) as { name: Parameters<typeof faceKey>[0] }).name), "item-1/bottom");
});

// The bar 100 × 20 × 10 (item-1) cut by a 10 × 40 × 20 box (item-2) moved to (30, −10, −5) (item-3), x 30..40 right
// through; a sketch drawn on the bar's whole top (item-4) before the Cut (item-6) is moved after it.
function cutBar(): TimelineModel {
  const m = createModel();
  run(
    m,
    { op: "add-preset", kind: "box", sizes: [100, 20, 10] },
    { op: "add-preset", kind: "box", sizes: [10, 40, 20] },
    { op: "add-move", bodies: ["item-2"], shift: [30, -10, -5], turnZ: 0, pivot: [0, 0] },
    { op: "add-face-sketch", shape: { kind: "circle", centre: [0, 0], radius: 3 }, face: { feature: "item-1", role: "top" } },
    { op: "add-combine", target: "item-1", tool: "item-2", operation: "cut", keep: false },
  );
  assert.deepEqual(oldDrag(m, "item-6", 3), [{ kind: "done", ids: [] }]);
  return m;
}

test("hand-worked: a Cut through a bar leaves two pieces, each split face tagged by the walls only its piece borders (rule 3)", () => {
  const r = rebuild(cutBar().doc);
  // Rule 1: a box's faces in made order are bottom, top, front, back, left, right; the first wholly in one piece is
  // the left (x = 0), so the near piece x 0..30 keeps the bar's id; the far one x 40..100 is the Cut's piece.
  const near = (r.results["item-1"] as { body?: ModelBody }).body;
  const pieces = (r.results["item-6"] as { pieces?: ModelBody[] }).pieces ?? [];
  assert.equal(pieces.length, 1);
  // Volumes 30·20·10 = 6000 and 60·20·10 = 12000. The near piece borders the bar's left and the cut's wall, the tool's
  // left (x = 30); the far one the bar's right and the tool's right (x = 40): those are the tags.
  assert.equal(near?.volume, 6000);
  assert.equal(pieces[0].volume, 12000);
  assert.deepEqual(faces(near), [
    ["item-1/bottom#item-1/left,item-2/left", [], 600],
    ["item-1/top#item-1/left,item-2/left", [], 600],
    ["item-1/front#item-1/left,item-2/left", [], 300],
    ["item-1/back#item-1/left,item-2/left", [], 300],
    ["item-1/left", [], 200],
    ["item-2/left", [], 200],
  ]);
  assert.deepEqual(
    faces(pieces[0]).map((f) => f[0]),
    ["item-1/bottom#item-1/right,item-2/right", "item-1/top#item-1/right,item-2/right", "item-1/front#item-1/right,item-2/right", "item-1/back#item-1/right,item-2/right", "item-1/right", "item-2/right"],
  );
});

test("hand-worked: a reference to the whole split face goes to the larger piece; the sketch drawn on it to the piece holding its origin", () => {
  const r = rebuild(cutBar().doc);
  // Untagged, with no point to go by (a selection): the larger top, 60·20 = 1200 mm², centred (70, 10, 10).
  const top = resolveFace(r, { feature: "item-1", role: "top" });
  assert.ok(top !== null && top !== "shared");
  assert.deepEqual([top.area, top.centroid], [1200, [70, 10, 10]]);
  // Tagged as the near piece: that one, 30·20 = 600 mm² centred (15, 10, 10).
  const tagged = resolveFace(r, { feature: "item-1", role: "top", tag: [{ feature: "item-1", role: "left" }, { feature: "item-2", role: "left" }] });
  assert.ok(tagged !== null && tagged !== "shared");
  assert.deepEqual([tagged.area, tagged.centroid], [600, [15, 10, 10]]);
  // The sketch was drawn at the top's height with its origin (0, 0, 10), a corner of the near piece: placed there,
  // at height 10, with the split warning (not held).
  assert.deepEqual(r.results["item-4"], { status: "built", lift: 10, plane: "plane-split" });
  // Planted bug ("combine-first-piece"): the first carrier, never the larger, is caught by the untagged reference.
  const first = resolveFace(r, { feature: "item-1", role: "top" }, new Set(["combine-first-piece"]));
  assert.ok(first !== null && first !== "shared");
  assert.equal(first.area, 600);
});

test("a Combine with a sphere, a cylinder, or of a flat body no block can model is unmodelled, never refused", () => {
  // Curved Combine: the kernel's booleans take cylinders (0.33.88) and balls crossing flat faces, rods through their
  // centre or each other (0.33.102), refusing other ball cases; the model has no exact boolean for a round face, so a
  // Combine with a ball, either way round, is left out like a cylinder's, never guessed as built or refused.
  const m = createModel();
  run(m, { op: "add-preset", kind: "box", sizes: [40, 30, 20] }, { op: "add-preset", kind: "sphere", sizes: [10] }, { op: "add-combine", target: "item-1", tool: "item-2", operation: "cut", keep: false });
  assert.throws(() => rebuild(m.doc), UnmodelledCombine);
  const t0 = createModel();
  run(t0, { op: "add-preset", kind: "sphere", sizes: [10] }, { op: "add-preset", kind: "box", sizes: [40, 30, 20] }, { op: "add-combine", target: "item-1", tool: "item-2", operation: "join", keep: false });
  assert.throws(() => rebuild(t0.doc), UnmodelledCombine);
  // A cylinder now builds in the app, but the model has no exact boolean for it: unmodelled, never refused.
  const c = createModel();
  run(c, { op: "add-preset", kind: "box", sizes: [40, 30, 20] }, { op: "add-preset", kind: "cylinder", sizes: [5, 30] }, { op: "add-combine", target: "item-1", tool: "item-2", operation: "cut", keep: false });
  assert.throws(() => rebuild(c.doc), UnmodelledCombine);
  // A triangle's extrude is flat but no block: the model can't say what Combine makes of it, and says so.
  const t = createModel();
  run(t, { op: "add-preset", kind: "box", sizes: [40, 30, 20] }, { op: "add-sketch", shape: { kind: "polygon", corners: [[0, 0], [10, 0], [0, 10]] } });
  run(t, { op: "add-extrude", sketch: "item-2", distance: 5 });
  run(t, { op: "add-combine", target: "item-1", tool: "item-6", operation: "join", keep: false });
  assert.throws(() => rebuild(t.doc), UnmodelledCombine);
});

test("hand-worked: a sketch on a face from a Combine's tool stays put when the target's Move changes; one on the target's face slides with it (35f1e2)", () => {
  // A 20 × 20 × 10 (item-1) moved +10 in x (item-2): x 10..30. B 20 × 10 × 30 (item-3) moved to (25, 5, −5) (item-4):
  // x 25..45, y 5..15, z −5..25, through A at x 25..30 with no faces on each other. Join, A the target (item-5). A
  // sketch on B's top (z = 25, item-6), drawn with B's motion (0°, (25, 5)), and one on A's top (z = 10, item-8: its
  // circle took curve-7), drawn with A's (0°, (10, 0)). The same edits on a model with the planted bug
  // "combine-face-moves-with-target" (the mistake Design and the model both made before 35f1e2: every face of a
  // Combine's result carried by the target's Moves).
  const right = createModel();
  const planted = createModel(["combine-face-moves-with-target"]);
  const both = (...ops: ConcreteOp[]) => [right, planted].forEach((m) => run(m, ...ops));
  both(
    { op: "add-preset", kind: "box", sizes: [20, 20, 10] },
    { op: "add-move", bodies: ["item-1"], shift: [10, 0, 0], turnZ: 0, pivot: [0, 0] },
    { op: "add-preset", kind: "box", sizes: [20, 10, 30] },
    { op: "add-move", bodies: ["item-3"], shift: [25, 5, -5], turnZ: 0, pivot: [0, 0] },
    { op: "add-combine", target: "item-1", tool: "item-3", operation: "join", keep: false },
    { op: "add-face-sketch", shape: { kind: "circle", centre: [0, 0], radius: 1 }, face: { feature: "item-3", role: "top" } },
    { op: "add-face-sketch", shape: { kind: "circle", centre: [0, 0], radius: 1 }, face: { feature: "item-1", role: "top" } },
  );
  const placed = (m: TimelineModel) => {
    const r = rebuild(m.doc, m.faults);
    return { b: r.results["item-6"], a: r.results["item-8"] };
  };
  const before = [rebuild(right.doc), rebuild(planted.doc, planted.faults)];
  // As drawn: each where it was drawn, carried by nothing yet (the planted bug too: it records A's motion for B's sketch).
  for (const m of [right, planted]) assert.deepEqual(placed(m), { b: { status: "built", lift: 25 }, a: { status: "built", lift: 10 } });
  // A now moved +20: B's top has not moved, so its sketch stays (no turn); A's top moved 10 further, and so does its
  // sketch: the motion since drawn turns by 0 and takes the world's origin to (20, 0) − (10, 0) = (10, 0).
  both({ op: "set-move", item: "item-2", shift: [20, 0, 0], turnZ: 0, pivot: [0, 0] });
  assert.deepEqual(placed(right), { b: { status: "built", lift: 25 }, a: { status: "built", lift: 10, turn: { x: [1, 0], at: [10, 0] } } });
  // With the planted bug, B's sketch slides those 10 mm too, along a face that did not move.
  assert.deepEqual(placed(planted).b, { status: "built", lift: 25, turn: { x: [1, 0], at: [10, 0] } });
  // The independent check (timeline-session.ts `sketchMovedAlone`) needs no model: B's top is where it was (area
  // 20 · 10 = 200, its four edges unmoved), so its sketch must be too. It passes the right rebuilds, comparing B's
  // sketch only (A's top moved), and catches the planted bug's.
  const sketches = [
    { id: "item-6", face: { feature: "item-3", role: "top" as const } },
    { id: "item-8", face: { feature: "item-1", role: "top" as const } },
  ];
  assert.equal(sketchMovedAlone(before[0], rebuild(right.doc), sketches), 1);
  assert.match(String(sketchMovedAlone(before[1], rebuild(planted.doc, planted.faults), sketches)), /^item-6 on item-3\/top: lift 25 turn null before, lift 25 turn \{"x":\[1,0\],"at":\[10,0\]\} now/);
});

test("hand-worked: a sketch drawn on a top that a Combine before it turned into a cavity's roof looks down with it (bug-reports #75, Design data version 38; seed 137), carried by a Move and held that way when it goes; an extrude of it is not modelled", () => {
  // Design's part is not here: the box 40 × 30 × 20 (item-1); a sketch on its top (item-2, z = 20, circle curve-3). A
  // box 2 × 47 × 29 (item-4: x 0..2, y 0..47, z 0..29) cut by the first box (item-5, the first box used up), the
  // sketch then moved after the Cut: what is left of item-4 has a roof at z = 20 over x 0..2, y 0..30 (where the first box was),
  // carrying the first box's top (rule 2) and looking down, the material above it. The sketch moved after the Cut lies on
  // that roof and looks the way it looks, down, at z = 20. (Before Design data version 38 it kept the side it was drawn
  // on, up.)
  const m = createModel();
  run(
    m,
    { op: "add-preset", kind: "box", sizes: [40, 30, 20] },
    { op: "add-face-sketch", shape: { kind: "circle", centre: [1, 10], radius: 1 }, face: { feature: "item-1", role: "top" } },
    { op: "add-preset", kind: "box", sizes: [2, 47, 29] },
    { op: "add-combine", target: "item-4", tool: "item-1", operation: "cut", keep: false },
  );
  assert.deepEqual(run(m, { op: "reorder", item: "item-2", to: 3 }), [{ kind: "refused", cause: "after-dependent" }], "refused now (SL #676 item 3)");
  assert.deepEqual(oldDrag(m, "item-2", 3), [{ kind: "done", ids: [] }]);
  const r = rebuild(m.doc);
  const roof = (r.results["item-4"] as { body?: ModelBody }).body?.faces.find((f) => faceKey(f.name) === "item-1/top");
  // The roof: 2 · 30 = 60 mm², at z = 20, looking down.
  assert.deepEqual([roof?.area, roof?.centroid[2], roof?.down], [60, 20, true]);
  assert.deepEqual(r.results["item-2"], { status: "built", lift: 20, down: true });
  // Extruded, it would go down into what the Cut took out, which the model's upward extrudes don't do.
  assert.throws(() => run(m, { op: "add-extrude", sketch: "item-2", distance: 3 }), UnmodelledCombine);
  // A Move of item-4 by (5, 0, 7) put in before the sketch carries it along: x 0 + 5, z 20 + 7, still looking down.
  run(m, { op: "marker", at: "item-5" }, { op: "add-move", bodies: ["item-4"], shift: [5, 0, 7], turnZ: 0, pivot: [0, 0, 0] }, { op: "marker", at: null });
  const carried = { status: "built", lift: 27, turn: { x: [1, 0], at: [5, 0] }, down: true };
  assert.deepEqual(rebuild(m.doc).results["item-2"], carried);
  // The Cut suppressed, the sketch is on the first box's own top again, looking up at z = 20; the box then deleted, it
  // holds where it was with everything on: on the roof, looking down.
  run(m, { op: "suppress", item: "item-5", on: true });
  assert.deepEqual(rebuild(m.doc).results["item-2"], { status: "built", lift: 20 });
  run(m, { op: "delete-item", item: "item-1" });
  assert.deepEqual(rebuild(m.doc).results["item-2"], { ...carried, plane: "plane-lost" });
});


test("hand-worked: a sketch on a face of a Combine result's copy finds that face by its whole name, curve and all (SL #430)", () => {
  // Ben's 40 × 30 × 20 box (item-1) joined with an 8 × 55 × 8 bar (item-2) from the same corner (item-3, the bar used
  // up), then a Duplicate of the join (item-4). The copy names each face by its role, a tool's face with the feature it
  // came from (built-body.ts `copiedFaceName`): the bar's top beyond the box as item-4/top:item-2 (z = 8, 8 · 25 = 200 mm²).
  // The box's own top is the copied body's own item's face, so (SL #538 item 5) it is named as a plain copy's top,
  // item-4/top (z = 20, 40 · 30 = 1200 mm²), the same name it has when nothing was joined, and still holds the name copies
  // gave it before, item-4/top:item-1, after that. A sketch picked on each holds its whole shown name, so it lies on its
  // face, at z 20 and z 8, found (no plane warning). (Design finds a face by any name it holds, so a sketch saved with
  // the old item-4/top:item-1 finds the box's top: workspaces/design/test/copy-face-names.test.ts.)
  const m = createModel();
  run(
    m,
    { op: "add-preset", kind: "box", sizes: [40, 30, 20] },
    { op: "add-preset", kind: "box", sizes: [8, 55, 8] },
    { op: "add-combine", target: "item-1", tool: "item-2", operation: "join", keep: false },
    { op: "add-duplicate", body: "item-1" },
  );
  const copy = (rebuild(m.doc).results["item-4"] as { body?: ModelBody }).body;
  const tops = (copy?.faces ?? []).filter((f) => f.name.role === "top").map((f) => [faceKey(f.name), (f.also ?? []).map(faceKey), f.area, f.centroid[2]]);
  assert.deepEqual(tops, [
    ["item-4/top", ["item-4/top:item-1"], 1200, 20],
    ["item-4/top:item-2", [], 200, 8],
  ]);
  run(
    m,
    { op: "add-face-sketch", shape: { kind: "circle", centre: [10, 10], radius: 2 }, face: { feature: "item-4", role: "top" } },
    { op: "add-face-sketch", shape: { kind: "circle", centre: [4, 40], radius: 2 }, face: { feature: "item-4", role: "top", curve: "item-2" } },
  );
  const r = rebuild(m.doc);
  assert.deepEqual(r.results["item-5"], { status: "built", lift: 20 });
  assert.deepEqual(r.results["item-7"], { status: "built", lift: 8 });
});

test("hand-worked: a sketch on a tool's top that a Join merges with the target's is carried by the tool's Moves, not the target's (SL #430, Design's rule from SL #707)", () => {
  // A 20 × 20 × 10 (item-1) moved +10 in x (item-2): x 10..30. B the same (item-3) moved +25 (item-4): x 25..45. A
  // circle on B's top (item-5, z = 10, drawn with B's motion: 0°, (25, 0)) and one on A's top (item-7, with A's: 0°,
  // (10, 0)), both drawn before any Combine. Then a Join, A the target, put in before both sketches (the marker on B's
  // Move, item-9): the two tops lie level at z = 10 and overlap at x 25..30, so they merge into one face x 10..45,
  // 35 · 20 = 700, named A's top first (rule 4) and answering to B's too.
  const m = createModel();
  run(
    m,
    { op: "add-preset", kind: "box", sizes: [20, 20, 10] },
    { op: "add-move", bodies: ["item-1"], shift: [10, 0, 0], turnZ: 0, pivot: [0, 0] },
    { op: "add-preset", kind: "box", sizes: [20, 20, 10] },
    { op: "add-move", bodies: ["item-3"], shift: [25, 0, 0], turnZ: 0, pivot: [0, 0] },
    { op: "add-face-sketch", shape: { kind: "circle", centre: [35, 10], radius: 1 }, face: { feature: "item-3", role: "top" } },
    { op: "add-face-sketch", shape: { kind: "circle", centre: [20, 10], radius: 1 }, face: { feature: "item-1", role: "top" } },
    { op: "marker", at: "item-4" },
    { op: "add-combine", target: "item-1", tool: "item-3", operation: "join", keep: false },
    { op: "marker", at: null },
  );
  const r0 = rebuild(m.doc);
  const top = (r0.results["item-1"] as { body?: ModelBody }).body?.faces.find((f) => faceKey(f.name) === "item-1/top");
  assert.deepEqual([(top?.also ?? []).map(faceKey), top?.area], [["item-3/top"], 700]);
  // Nothing has moved since either was drawn: both where drawn, the merged face found by each one's own name, one face.
  assert.deepEqual([r0.results["item-5"], r0.results["item-7"]], [{ status: "built", lift: 10 }, { status: "built", lift: 10 }]);
  // B's Move made +28: B x 28..58, still overlapping A (x 28..30), so the tops still merge (x 10..58). B's top has moved
  // 3 mm along x since its sketch was drawn, and its sketch with it: the motion since turns by 0° and takes the world's
  // origin to (28, 0) − (25, 0) = (3, 0). A's top has not moved, nor has its sketch (no turn). Before this rule the model
  // carried both by the merged face's first input, A, so B's sketch stayed put (no turn), and Design disagreed.
  run(m, { op: "set-move", item: "item-4", shift: [28, 0, 0], turnZ: 0, pivot: [0, 0] });
  const r1 = rebuild(m.doc);
  assert.deepEqual(r1.results["item-5"], { status: "built", lift: 10, turn: { x: [1, 0], at: [3, 0] } });
  assert.deepEqual(r1.results["item-7"], { status: "built", lift: 10 });
  // A's Move made +12: the merged face's first input moved 2 mm (A x 12..32), so A's sketch takes (12, 0) − (10, 0) =
  // (2, 0); B's still (3, 0), its own input unmoved since.
  run(m, { op: "set-move", item: "item-2", shift: [12, 0, 0], turnZ: 0, pivot: [0, 0] });
  const r2 = rebuild(m.doc);
  assert.deepEqual(r2.results["item-5"], { status: "built", lift: 10, turn: { x: [1, 0], at: [3, 0] } });
  assert.deepEqual(r2.results["item-7"], { status: "built", lift: 10, turn: { x: [1, 0], at: [2, 0] } });
});

test("hand-worked: a sketch on a tagged piece whose Combine is suppressed is judged on the whole face by the middle of its own points, not the frame's origin (SL #430, Design's rule from SL #707)", () => {
  // A 40 × 30 × 20 box and a 27 × 16 × 5 box from the same corner, intersected keeping the tool: the result is the small
  // box's block x 0..27, y 0..16, z 0..5, and its top at z 5 borders the big box's front (y = 0) and left (x = 0), which
  // lie on the small box's own front and left: that piece's tag. A circle is drawn on it, then the big box suppressed:
  // the Combine is greyed, the small box's top is whole again (no tag), so the sketch is placed there with a warning
  // exactly when the whole top doesn't hold the middle of its points.
  const placed = (centre: [number, number]) => {
    const m = createModel();
    run(
      m,
      { op: "add-preset", kind: "box", sizes: [40, 30, 20] },
      { op: "add-preset", kind: "box", sizes: [27, 16, 5] },
      { op: "add-combine", target: "item-1", tool: "item-2", operation: "intersect", keep: true },
    );
    const tag = [{ feature: "item-1", role: "front" as const }, { feature: "item-1", role: "left" as const }];
    run(m, { op: "add-face-sketch", shape: { kind: "circle", centre, radius: 10 }, face: { feature: "item-2", role: "top", tag } });
    const sketch = m.doc.items.at(-1)!.id;
    // With the Combine built the tag finds its piece: no warning wherever the circle is.
    const before = rebuild(m.doc).results[sketch];
    run(m, { op: "suppress", item: "item-1", on: true });
    return [before, rebuild(m.doc).results[sketch]];
  };
  // The fuzzing's case (seed 11116828921063044366): centre (33, 6), the circle's one point, is past the top's x = 27
  // edge; the frame's origin (0, 0, 5) is the top's corner. Design goes by the middle, so the warning.
  assert.deepEqual(placed([33, 6]), [{ status: "built", lift: 5 }, { status: "built", lift: 5, plane: "plane-split" }]);
  // Control: centre (10, 6) lies on the top (0 ≤ 10 ≤ 27, 0 ≤ 6 ≤ 16): found whole, silently.
  assert.deepEqual(placed([10, 6]), [{ status: "built", lift: 5 }, { status: "built", lift: 5 }]);
});

test("hand-worked: a later Cut of the joined body keeps a sketch on the tool's part of the merged top carried by the tool's Moves (SL #759 item 1)", () => {
  // As above: A 20 × 20 × 10 at x 10..30, B the same at x 25..45, a circle on each top drawn first, then Join 1 (A the
  // target) put in before both sketches. Then, also before them, C 4 × 4 × 20 moved (12, 5, −5) (x 12..16, y 5..9,
  // z −5..15) cut from the joined body: a hole through A's part only, so the top is still one face, 700 − 16 = 684,
  // still answering to B's name. B's Move made +28: B's top has moved (3, 0) since its sketch was drawn, and its sketch
  // with it, as with no Cut; A's has not moved. Before the rule a merged face's other inputs lasted one boolean only, so
  // after the Cut B's sketch was carried by A's Moves (no turn).
  const m = createModel();
  run(
    m,
    { op: "add-preset", kind: "box", sizes: [20, 20, 10] },
    { op: "add-move", bodies: ["item-1"], shift: [10, 0, 0], turnZ: 0, pivot: [0, 0] },
    { op: "add-preset", kind: "box", sizes: [20, 20, 10] },
    { op: "add-move", bodies: ["item-3"], shift: [25, 0, 0], turnZ: 0, pivot: [0, 0] },
    { op: "add-face-sketch", shape: { kind: "circle", centre: [35, 10], radius: 1 }, face: { feature: "item-3", role: "top" } },
    { op: "add-face-sketch", shape: { kind: "circle", centre: [20, 10], radius: 1 }, face: { feature: "item-1", role: "top" } },
    { op: "marker", at: "item-4" },
    { op: "add-combine", target: "item-1", tool: "item-3", operation: "join", keep: false },
    { op: "add-preset", kind: "box", sizes: [4, 4, 20] },
    { op: "add-move", bodies: ["item-10"], shift: [12, 5, -5], turnZ: 0, pivot: [0, 0] },
    { op: "add-combine", target: "item-1", tool: "item-10", operation: "cut", keep: false },
    { op: "marker", at: null },
  );
  const r0 = rebuild(m.doc);
  const top = (r0.results["item-1"] as { body?: ModelBody }).body?.faces.find((f) => faceKey(f.name) === "item-1/top");
  assert.deepEqual([(top?.also ?? []).map(faceKey), top?.area], [["item-3/top"], 684]);
  assert.deepEqual([r0.results["item-5"], r0.results["item-7"]], [{ status: "built", lift: 10 }, { status: "built", lift: 10 }]);
  run(m, { op: "set-move", item: "item-4", shift: [28, 0, 0], turnZ: 0, pivot: [0, 0] });
  const r1 = rebuild(m.doc);
  assert.deepEqual(r1.results["item-5"], { status: "built", lift: 10, turn: { x: [1, 0], at: [3, 0] } });
  assert.deepEqual(r1.results["item-7"], { status: "built", lift: 10 });
});
