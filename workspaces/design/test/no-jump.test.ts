// Bug-reports #61: bodies that jumped somewhere else after an edit before them in the timeline, with no warning.
// L3-1: an extrude on XZ or YZ whose sketch is lost keeps its shape and place, so what is drawn on its faces must stay
// too (it was carried by a body frame the extrude never had while its sketch was there). L3-2: the same behind a Join,
// where the open design looked right and the file opened wrong. L3-3: a deleted construction plane leaves its sketch
// where it was, not where the plane first stood. L3-4: a sketch on a Chamfer's sloping face follows the body's Moves.
// Every expected place is worked out by hand from the rectangles' corners; the kernel builds the real solids.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { nodeKernel } from "../../../packages/testing/src/node-kernel.ts";
import { heldEdgeNames } from "../src/design-edges.ts";
import { designNames } from "../src/boolean-names.ts";
import { namedBody, originFrameNow } from "../src/built-body.ts";
import { insertChamfer } from "../src/chamfer.ts";
import { insertCombine } from "../src/combine.ts";
import { insertConstruct } from "../src/construct.ts";
import { keptOf, partDocument, readDesignDocument, type DesignDocument } from "../src/document.ts";
import { extrudeSketch } from "../src/extrude.ts";
import { sketchSpot, sketchableFaces } from "../src/face-pick.ts";
import { bareFrame, bodyFrame, bodyMap, chamferFrame, movedFrame, offChamfer, onChamfer, type BodyFrame } from "../src/face-sketch.ts";
import { insertPreset } from "../src/document.ts";
import { changedMove, insertMove, NO_MOVE } from "../src/move.ts";
import { BodyCache, rebuildTimeline, settleKept, takenInDoc, type TimelineBuild } from "../src/rebuild.ts";
import { joinBodies, shownBodies, type Scene } from "../src/scene.ts";
import { addConstructSketch, addFaceSketch, addSketch, drawRectangle, movePoint } from "../src/sketch.ts";
import { deleteItem, suppressItem } from "../src/timeline-edits.ts";
import { editFeature } from "../src/feature-edit.ts";

const kernel = nodeKernel();
type Box = [number, number, number, number, number, number];
const r4 = (x: number) => Math.round(x * 1e4) / 1e4 + 0;

interface State {
  doc: DesignDocument;
  build: TimelineBuild;
  scene: Scene;
  /** Each body's bounds, x0 y0 z0 x1 y1 z1, by body id. */
  at: Record<string, Box>;
}

/** The design as the app holds it: each edit settled, rebuilt and taken in on one cache kept from edit to edit. */
class App {
  cache = new BodyCache(kernel);
  async edit(from: DesignDocument | null, next: DesignDocument): Promise<State> {
    let doc = from === null ? next : await settleKept(kernel, from, next, this.cache);
    let build = await rebuildTimeline(doc, this.cache, kernel);
    const taken = takenInDoc(doc, build);
    if (taken !== doc) build = await rebuildTimeline((doc = taken), this.cache, kernel);
    const shown = await shownBodies(doc, build, this.cache);
    const at = Object.fromEntries(shown.map((b) => [b.body, b.view.bounds.flat().map(r4) as Box]));
    return { doc, build, scene: joinBodies(shown, build), at };
  }
}

/** `run` with a fresh App, closed after. */
async function using<T>(run: (app: App) => Promise<T>): Promise<T> {
  const app = new App();
  try {
    return await run(app);
  } finally {
    await app.cache.close();
  }
}

/** The bodies' places when the design is saved and opened again. */
const reopened = (doc: DesignDocument) => using(async (app) => (await app.edit(null, readDesignDocument(JSON.parse(JSON.stringify(doc))))).at);

type Spot = { face: Parameters<typeof addFaceSketch>[1]; drawn: Parameters<typeof addFaceSketch>[2] };
/** The faces a sketch can go on, as a click picks them, whose names match. */
const spots = (s: State, name: RegExp): Spot[] =>
  sketchableFaces(s.scene)
    .map((face) => sketchSpot({ face, shift: false } as never, s.scene) as unknown as Spot & { kind: string })
    .filter((x) => x?.kind === "face" && name.test(x.face.plane));

/** A peg: a rectangle a to b drawn on `spot`, extruded `d`. */
function peg(doc: DesignDocument, spot: Spot, a: [number, number], b: [number, number], d: number) {
  const k = addFaceSketch(doc, spot.face, spot.drawn);
  return extrudeSketch(drawRectangle(k.doc, k.id, a, b).doc, k.id, d);
}

test("L3-1 hand-worked: a peg on a wall drawn on YZ stays on it when the wall's sketch is deleted, crossed or uncrossed, and when opened again", () =>
  using(async (app) => {
    // On YZ the sketch's x is the world's y, its y the world's z: (0, 0)–(60, 30) pulled 10 is x 0..10, y 0..60, z 0..30.
    const k = addSketch(partDocument("box", 4, 3, 2), "YZ");
    const rect = drawRectangle(k.doc, k.id, [0, 0], [60, 30]);
    const wall = extrudeSketch(rect.doc, k.id, 10);
    let s = await app.edit(null, wall.doc);
    assert.deepEqual(s.at[`body:${wall.id}`], [0, 0, 0, 10, 60, 30]);
    // The top (z 30): a face parallel to XY, so its sketch's coordinates are the world's x and y.
    const [top] = spots(s, new RegExp(`^face:${wall.id}/`)).filter((x) => x.drawn.plane.normal[2] === 1 && x.drawn.side === 1);
    const p = peg(s.doc, top, [2, 5], [8, 15], 6);
    s = await app.edit(s.doc, p.doc);
    const want: Box = [2, 5, 30, 8, 15, 36];
    assert.deepEqual(s.at[`body:${p.id}`], want);

    const gone = await app.edit(s.doc, deleteItem(s.doc, k.id));
    assert.deepEqual(gone.at[`body:${wall.id}`], [0, 0, 0, 10, 60, 30], "the wall keeps its last shape");
    assert.deepEqual(gone.at[`body:${p.id}`], want, "sketch deleted");
    assert.equal(keptOf(gone.doc, gone.doc.timeline.features.find((f) => f.id === wall.id)!)?.origin, true);
    assert.deepEqual((await reopened(gone.doc))[`body:${p.id}`], want, "sketch deleted, opened again");

    // The corner (0, 0) dragged to (70, 10): the outline crosses itself. Then back.
    const corner = s.doc.sketches.find((x) => x.id === k.id)!.points[0];
    const crossed = await app.edit(s.doc, movePoint(s.doc, k.id, corner.id, 70, 10));
    assert.ok(keptOf(crossed.doc, crossed.doc.timeline.features.find((f) => f.id === wall.id)!), "the outline is lost");
    assert.deepEqual(crossed.at[`body:${p.id}`], want, "outline crossed");
    assert.deepEqual((await reopened(crossed.doc))[`body:${p.id}`], want, "outline crossed, opened again");
    const back = await app.edit(crossed.doc, movePoint(crossed.doc, k.id, corner.id, 0, 0));
    assert.equal(back.doc.kept, undefined);
    assert.deepEqual(back.at[`body:${p.id}`], want, "outline whole again");
  }));

test("L3-1: every face of an extrude on every plane, a box's front among them (the same frame as XZ, but it moves): nothing jumps", async () => {
  let faces = 0;
  for (const on of ["XY", "XZ", "YZ", "front", "right"] as const)
    for (const moved of [false, true])
      await using(async (app) => {
        let s = await app.edit(null, insertMove(partDocument("box", 40, 30, 20), ["body:feature-1"], { ...NO_MOVE, x: 50, turnZ: 90 }).doc);
        const flat = on === "front" || on === "right";
        const spot = flat ? spots(s, new RegExp(`/${on}$`))[0] : null;
        const k = spot ? addFaceSketch(s.doc, spot.face, spot.drawn) : addSketch(s.doc, on as "XY");
        const e = extrudeSketch(drawRectangle(k.doc, k.id, [2, 3], [32, 18]).doc, k.id, 10);
        s = await app.edit(s.doc, moved ? insertMove(e.doc, [`body:${e.id}`], { ...NO_MOVE, x: 60, turnX: 90, turnZ: 30 }).doc : e.doc);
        for (const face of spots(s, new RegExp(`^face:${e.id}/`))) {
          faces++;
          const made = await app.edit(s.doc, peg(s.doc, face, [1, 1], [4, 6], 6).doc);
          const gone = await app.edit(made.doc, deleteItem(made.doc, k.id));
          assert.deepEqual(gone.at, made.at, `${on}, moved ${moved}, ${face.face.plane}`);
          assert.deepEqual(await reopened(gone.doc), made.at, `${on}, moved ${moved}, ${face.face.plane}, opened again`);
        }
      });
  assert.equal(faces, 5 * 2 * 6);
});

test("L3-1: a box's front keeps carrying what is drawn on a lost sketch's extrude (only an origin plane's is marked)", () =>
  using(async (app) => {
    let s = await app.edit(null, partDocument("box", 40, 30, 20));
    const [front] = spots(s, /\/front$/);
    const k = addFaceSketch(s.doc, front.face, front.drawn);
    const e = extrudeSketch(drawRectangle(k.doc, k.id, [2, 3], [32, 18]).doc, k.id, 10);
    const g = await app.edit(e.doc, deleteItem(e.doc, k.id));
    const kept = keptOf(g.doc, g.doc.timeline.features.find((f) => f.id === e.id)!)!;
    assert.ok(kept.placement);
    assert.equal(Object.hasOwn(kept, "origin"), false);
  }));

test("L3-2: a wall on XZ joined to a box, its sketch deleted: the design opened again is the design on screen", () =>
  using(async (app) => {
    // On XZ the wall goes along −y (the plane faces that way): x 20..40, z 20..40 beside a box it overlaps.
    const k = addSketch(insertPreset(partDocument("box", 60, 30, 25), "box", 5, 5, 5).doc, "XZ");
    const wall = extrudeSketch(drawRectangle(k.doc, k.id, [20, 20], [40, 40]).doc, k.id, 10);
    let s = await app.edit(null, wall.doc);
    const j = insertCombine(s.doc, `body:${wall.id}`, ["body:feature-1"], "join");
    s = await app.edit(s.doc, j.doc);
    let pegs = 0;
    for (const face of spots(s, new RegExp(`face:${wall.id}/`))) {
      const made = await app.edit(s.doc, peg(s.doc, face, [22, 22], [25, 25], 4).doc);
      const gone = await app.edit(made.doc, deleteItem(made.doc, k.id));
      assert.deepEqual(gone.at, made.at, face.face.plane);
      assert.deepEqual(await reopened(gone.doc), made.at, `${face.face.plane}, opened again`);
      pegs++;
    }
    assert.ok(pegs > 0, "faces of the wall to draw on");
  }));

test("L3-2: a boolean step's names are kept apart by its inputs' base frames, so the open design never shows an old answer", () => {
  const cache = new BodyCache(kernel);
  const base = { origin: [0, 0, 0] as [number, number, number], xAxis: [0, 1, 0] as [number, number, number], normal: [1, 0, 0] as [number, number, number] };
  const input = (b: object) => [{ id: "body:feature-1", handle: 1, place: 0, b: { feature: "feature-1", handle: 1, spec: null, ...b } }] as never;
  const key = (b: object) => cache.namingKey("feature-9", "union", input(b), 1, undefined);
  assert.equal(key({ base }), key({ base: structuredClone(base) }));
  assert.notEqual(key({ base }), key({}));
  assert.notEqual(key({ base }), key({ base: { ...base, origin: [5, 0, 0] } }));
});

test("L3-3 hand-worked: a plane that has moved is deleted: its sketch and extrude stay where they are, opened again too", () =>
  using(async (app) => {
    // A box 20 high, a plane 5 above its top (z 25), a 10 × 10 × 4 block on it: z 25..29. The box made 50 high: z 55..59.
    let s = await app.edit(null, partDocument("box", 40, 30, 20));
    const p = insertConstruct(s.doc, "offset_plane", { plane: "face:feature-1/top" }, 5, { kind: "plane", point: [0, 0, 25], normal: [0, 0, 1], near: [0, 0, 25] } as never);
    const k = addConstructSketch(p.doc, p.id);
    const e = extrudeSketch(drawRectangle(k.doc, k.id, [5, 5], [15, 15]).doc, k.id, 4);
    s = await app.edit(s.doc, e.doc);
    const block = `body:${e.id}`;
    assert.deepEqual(s.at[block], [5, 5, 25, 15, 15, 29]);
    const first = s.doc.sketches.find((x) => x.id === k.id)!.drawn;
    s = await app.edit(s.doc, editFeature(s.doc, "feature-1", { height: 50 } as never));
    assert.deepEqual(s.at[block], [5, 5, 55, 15, 15, 59]);
    assert.deepEqual(s.doc.sketches.find((x) => x.id === k.id)!.drawn, first, "the frame it was drawn in is untouched while the plane is there");
    const other = addSketch(s.doc, "XZ");
    const gone = await app.edit(other.doc, deleteItem(other.doc, p.id));
    assert.deepEqual(gone.at[block], [5, 5, 55, 15, 15, 59]);
    const r = gone.build.results[k.id];
    assert.equal(r.status === "built" && r.plane?.cause, "plane-lost", "and it says its plane is lost");
    assert.deepEqual(gone.doc.sketches.find((x) => x.id === other.id), other.doc.sketches.find((x) => x.id === other.id), "a sketch not on it is left alone");
    assert.deepEqual((await reopened(gone.doc))[block], [5, 5, 55, 15, 15, 59]);
  }));

/** `s` with `body`'s front top edge chamfered 4 mm. */
async function chamfered(app: App, s: State, body = "body:feature-1") {
  const ids = Object.keys(s.build.bodies);
  const list = await Promise.all(ids.map(async (k) => namedBody(k, s.build.bodies[k], await app.cache.view(s.build.bodies[k].handle), 0)));
  const edge = (heldEdgeNames(designNames(list), ids.indexOf(body)) as (string | null)[]).find((x) => x !== null && /front.*top|top.*front/.test(x))!;
  const c = insertChamfer(s.doc, body, [edge], { equal: 4 } as never);
  return { ...(await app.edit(s.doc, c.doc)), id: c.id };
}

test("L3-4 hand-worked: a peg on a Chamfer's slope goes with the box when a Move before it changes, turns with it, and is still when nothing moves", () =>
  using(async (app) => {
    const m = insertMove(partDocument("box", 40, 30, 20), ["body:feature-1"], { ...NO_MOVE, x: 10 });
    const s = await chamfered(app, await app.edit(null, m.doc));
    const [slope] = spots(s, new RegExp(`^face:${s.id}/chamfer:1$`));
    // The peg's x is the world's: 15..25 on the box at x 10..50.
    const p = peg(s.doc, slope, [15, 1], [25, 3], 3);
    const made = await app.edit(s.doc, p.doc);
    const was = made.at[`body:${p.id}`];
    assert.deepEqual([was[0], was[3]], [15, 25]);
    const by = async (v: object) => (await app.edit(made.doc, changedMove(made.doc, m.id, { ...NO_MOVE, x: 10, ...v }))).at[`body:${p.id}`];
    assert.deepEqual(await by({ x: 110, y: 7, z: -2 }), [was[0] + 100, was[1] + 7, was[2] - 2, was[3] + 100, was[4] + 7, was[5] - 2].map(r4), "moved with the box");
    // The box turned 180° about its own middle (30, 15): (x, y) goes to (60 − x, 30 − y).
    const turned = await by({ turnZ: 180 });
    const box = (await app.edit(made.doc, changedMove(made.doc, m.id, { ...NO_MOVE, x: 10, turnZ: 180 }))).at["body:feature-1"];
    const [cx, cy] = [(box[0] + box[3]) / 2, (box[1] + box[4]) / 2];
    // Where the box's middle went, whatever pivot the Move uses: the peg is the same way from it, turned.
    assert.deepEqual(turned, [cx - (was[3] - 30), cy - (was[4] - 15), was[2], cx - (was[0] - 30), cy - (was[1] - 15), was[5]].map(r4), "turned with the box");
    assert.deepEqual(await by({}), was, "nothing changed");
    // The Move off: the box and the peg both 10 back.
    const off = (await app.edit(made.doc, suppressItem(made.doc, m.id, true))).at;
    assert.deepEqual(off[`body:${p.id}`], [was[0] - 10, was[1], was[2], was[3] - 10, was[4], was[5]].map(r4));
  }));

test("L3-4: the slope of a moved tool's edge on a joined body goes by its own box's Moves, and by those after the Join", () =>
  using(async (app) => {
    // Box 1 0..40 × 0..30 × 0..20; Box 2, 20 × 10 × 10, moved to stand on it. Join, then chamfer Box 2's front top edge.
    const two = insertPreset(partDocument("box", 40, 30, 20), "box", 20, 10, 10);
    const b2 = `body:${two.id}`;
    const s0 = await app.edit(null, two.doc);
    const at = s0.at[b2];
    const m = insertMove(two.doc, [b2], { ...NO_MOVE, x: 5 - at[0], y: 5 - at[1], z: 20 - at[2] });
    let s = await app.edit(s0.doc, m.doc);
    assert.deepEqual(s.at[b2], [5, 5, 20, 25, 15, 30]);
    s = await app.edit(s.doc, insertCombine(s.doc, "body:feature-1", [b2], "join").doc);
    const ids = Object.keys(s.build.bodies);
    const nb = namedBody(ids[0], s.build.bodies[ids[0]], await app.cache.view(s.build.bodies[ids[0]].handle), 0);
    const edges = heldEdgeNames(designNames([nb]), 0) as (string | null)[];
    const pts = nb.view.vertex_points;
    const e = nb.view.edge_vertices.findIndex(([a, b]) => [a, b].every((v) => Math.abs(pts[v][1] - 5) < 1e-9 && Math.abs(pts[v][2] - 30) < 1e-9));
    const c = insertChamfer(s.doc, ids[0], [edges[e]!], { equal: 2 } as never);
    s = await app.edit(s.doc, c.doc);
    const [slope] = spots(s, new RegExp(`^face:${c.id}/chamfer:1$`));
    const p = peg(s.doc, slope, [10, 0.5], [15, 1], 3);
    const made = await app.edit(s.doc, p.doc);
    const was = made.at[`body:${p.id}`];
    const shifted = (d: number) => [was[0] + d, was[1], was[2], was[3] + d, was[4], was[5]].map(r4);
    const later = await app.edit(made.doc, changedMove(made.doc, m.id, { ...NO_MOVE, x: 8 - at[0], y: 5 - at[1], z: 20 - at[2] }));
    assert.deepEqual(later.at[`body:${p.id}`], shifted(3), "Box 2 moved 3 on, its slope and the peg with it");
  }));

test("L3-4: the slope on a step cut, between a face of the box and a wall the cutter left, goes by whichever body was made first", async () => {
  // The box is x 1..41, y 0..30, z 0..20, the cutter a 60 × 15 × 10 bar that takes a step off its front top: y −5..10, z 15..25.
  for (const first of ["box", "cutter"] as const)
    await using(async (app) => {
      const [big, small] = [[40, 30, 20], [60, 15, 10]] as const;
      const [a, b] = first === "box" ? [big, small] : [small, big];
      const two = insertPreset(partDocument("box", a[0], a[1], a[2]), "box", b[0], b[1], b[2]);
      const [box, cutter] = first === "box" ? ["body:feature-1", `body:${two.id}`] : [`body:${two.id}`, "body:feature-1"];
      const s0 = await app.edit(null, two.doc);
      // Each body has its own Move, made before the Cut.
      const to = (id: string, x: number, y: number, z: number) => ({ ...NO_MOVE, x: x - s0.at[id][0], y: y - s0.at[id][1], z: z - s0.at[id][2] });
      const mb = insertMove(two.doc, [box], to(box, 1, 0, 0));
      const mc = insertMove(mb.doc, [cutter], to(cutter, -9, -5, 15));
      let s = await app.edit(null, insertCombine(mc.doc, box, [cutter], "cut").doc);
      const id = Object.keys(s.build.bodies)[0];
      const nb = namedBody(id, s.build.bodies[id], await app.cache.view(s.build.bodies[id].handle), 0);
      const edges = heldEdgeNames(designNames([nb]), 0) as (string | null)[];
      const pts = nb.view.vertex_points;
      // The step's edge: y 10, z 20, the box's top meeting the wall the bar's back left.
      const e = nb.view.edge_vertices.findIndex(([p, q]) => [p, q].every((v) => Math.abs(pts[v][1] - 10) < 1e-9 && Math.abs(pts[v][2] - 20) < 1e-9));
      const c = insertChamfer(s.doc, id, [edges[e]!], { equal: 2 } as never);
      s = await app.edit(s.doc, c.doc);
      const [slope] = spots(s, new RegExp(`^face:${c.id}/chamfer:1$`));
      const p = peg(s.doc, slope, [15, 0.5], [20, 1], 3);
      const made = await app.edit(s.doc, p.doc);
      const x = (t: State) => [t.at[`body:${p.id}`][0], t.at[`body:${p.id}`][3]].map(r4);
      const was = x(made);
      const boxOn = x(await app.edit(made.doc, changedMove(made.doc, mb.id, to(box, 2, 0, 0))));
      const cutterOn = x(await app.edit(made.doc, changedMove(made.doc, mc.id, to(cutter, -7, -5, 15))));
      assert.deepEqual(boxOn, first === "box" ? was.map((v) => r4(v + 1)) : was, `${first} first, the box moved 1`);
      assert.deepEqual(cutterOn, first === "box" ? was : was.map((v) => r4(v + 2)), `${first} first, the cutter moved 2`);
    });
});

const file = (name: string) => JSON.parse(readFileSync(new URL(`files/${name}`, import.meta.url), "utf8"));
// Each file is a real version 31 design, saved by main 9f6acb1: a 40 × 30 × 20 box moved x 10 (feature-2), chamfered 4 on
// its front top edge, a peg drawn on the slope at x 15..25 and extruded 3; "-moved-after" has a second Move (y 5) between
// the Chamfer and the peg, and "-left-behind" had Move 1 set to x 100 after, which left the peg behind at 15..25.
for (const [name, extrude, x] of [["v31-peg-on-chamfer.json", "feature-13", 10], ["v31-peg-on-chamfer-moved-after.json", "feature-14", 10], ["v31-peg-on-chamfer-left-behind.json", "feature-13", 100]] as const)
  test(`${name}: opens marked, builds where it was saved, loses the mark, then follows Move 1`, () =>
    using(async (app) => {
      const saved = file(name);
      assert.equal(saved.version, 31);
      const doc = readDesignDocument(saved);
      const face = (d: DesignDocument) => d.sketches[0].face!;
      assert.equal(face(doc).unchamfered, true);
      // The very first build, before anything is written to the design.
      const first = await shownBodies(doc, await rebuildTimeline(doc, app.cache, kernel), app.cache);
      const x0 = first.find((b) => b.body === `body:${extrude}`)!.view.bounds.map((c) => r4(c[0]));
      assert.deepEqual(x0, [15, 25], "where it was saved, in the first build");
      const s = await app.edit(null, doc);
      const was = s.at[`body:${extrude}`];
      assert.deepEqual([was[0], was[3]], [15, 25], "where it was saved");
      assert.equal(Object.hasOwn(face(s.doc), "unchamfered"), false, "the first rebuild took the mark off");
      const again = readDesignDocument(JSON.parse(JSON.stringify(s.doc)));
      assert.deepEqual(again, s.doc);
      assert.deepEqual((await reopened(s.doc))[`body:${extrude}`], was, "and it is still there without it");
      const moved = await app.edit(s.doc, changedMove(s.doc, "feature-2", { ...NO_MOVE, x: x + 20 }));
      assert.deepEqual(moved.at[`body:${extrude}`], [was[0] + 20, was[1], was[2], was[3] + 20, was[4], was[5]].map(r4), "Move 1 changed by 20 takes it along by 20");
    }));

test("the version 31 upgrade marks only sketches with a body frame on a face named after a Chamfer's, and the reader holds both new fields to their rules", () => {
  const saved = file("v31-peg-on-chamfer.json");
  const refused = (change: (d: any) => void, message: string | RegExp) => {
    const d = structuredClone(JSON.parse(JSON.stringify(readDesignDocument(structuredClone(saved)))));
    change(d);
    assert.throws(() => readDesignDocument(d), message instanceof RegExp ? message : { message });
  };
  refused((d) => (d.sketches[0].face.unchamfered = false), /unchamfered must be true, on a sketch with a body frame, not false/);
  refused((d) => delete d.sketches[0].face.body, /unchamfered must be true, on a sketch with a body frame/);
  refused((d) => (d.version = 31), /version 31 but has a kept shape marked as on an origin plane or a sketch marked as drawn before version 33/);
  // Drawn on the box's own top instead: left as it is.
  const top = structuredClone(saved);
  const item = top.timeline.features.find((f: any) => f.id === "sketch-4");
  item.intent.parameters.plane = "face:feature-1/top";
  item.dependsOn = ["feature-1"];
  assert.equal(Object.hasOwn(readDesignDocument(top).sketches[0].face!, "unchamfered"), false);
  // One with no body frame has nothing to mark.
  const bare = structuredClone(saved);
  delete bare.sketches[0].face.body;
  assert.equal(Object.hasOwn(readDesignDocument(bare).sketches[0].face!, "unchamfered"), false);
});

test("a kept shape's origin: true with a placement only, and never in version 31 data", () =>
  using(async (app) => {
    const k = addSketch(partDocument("box", 4, 3, 2), "XZ");
    const e = extrudeSketch(drawRectangle(k.doc, k.id, [0, 0], [6, 3]).doc, k.id, 1);
    const { doc } = await app.edit(e.doc, deleteItem(e.doc, k.id));
    const data = () => JSON.parse(JSON.stringify(doc));
    assert.deepEqual(readDesignDocument(data()), doc);
    const refused = (change: (k: any, d: any) => void, message: RegExp) => {
      const d = data();
      change(d.kept[e.id], d);
      assert.throws(() => readDesignDocument(d), message);
    };
    refused((x) => (x.origin = false), /kept shape's origin must be true, on a shape with a placement, not false/);
    refused((x) => delete x.placement, /kept shape's origin must be true, on a shape with a placement/);
    refused((_, d) => (d.version = 31), /version 31 but has a kept shape marked as on an origin plane/);
    const old = data();
    delete old.kept[e.id].origin;
    old.version = 31;
    assert.equal(Object.hasOwn(readDesignDocument(old).kept![e.id], "origin"), false, "one saved before is left as it was saved");
  }));

test("a Chamfer's face frame, by hand and at random: taken apart it is the later Moves' own; an old sketch is carried the same by either rule", () => {
  const near = (a: readonly number[], b: readonly number[], what: string) => a.forEach((x, i) => assert.ok(Math.abs(x - b[i]) < 1e-9 * Math.max(1, Math.abs(x)), `${what}: ${a} not ${b}`));
  const same = (a: BodyFrame, b: BodyFrame, what: string) => {
    for (const k of ["origin", "xAxis", "normal"] as const) near(a[k], b[k], `${what} ${k}`);
    near([a.size ?? 1], [b.size ?? 1], `${what} size`);
  };
  // By hand: chamfered at x 10, then moved y 5: the frame is at (10, 5, 0), the later Move alone (0, 5, 0).
  const cut = chamferFrame({ origin: [10, 0, 0], xAxis: [1, 0, 0], normal: [0, 0, 1] })!;
  const now = movedFrame(cut, [{ move: [0, 5, 0] }])!;
  assert.deepEqual(now.origin, [10, 5, 0]);
  assert.deepEqual(offChamfer(now)!.origin, [0, 5, 0]);
  assert.deepEqual(onChamfer({ origin: [0, 5, 0], xAxis: [1, 0, 0], normal: [0, 0, 1] }, cut.chamfer!), { origin: [10, 5, 0], xAxis: [1, 0, 0], normal: [0, 0, 1] });
  assert.equal(chamferFrame(null), null);
  assert.equal(offChamfer({ origin: [1, 2, 3], xAxis: [1, 0, 0], normal: [0, 0, 1] }), null);
  assert.deepEqual(Object.keys(bareFrame(now)).sort(), ["normal", "origin", "xAxis"], "never written to a file");

  let seed = 61;
  const r = () => ((seed = (seed * 1664525 + 1013904223) >>> 0), seed / 2 ** 32);
  const v = (k: number): [number, number, number] => [(r() - 0.5) * k, (r() - 0.5) * k, (r() - 0.5) * k];
  const motion = () => (r() < 0.4 ? { move: v(100) } : r() < 0.7 ? { turn: { pivot: v(50), axis: v(2), angle: r() * 6 } } : { scale: { about: v(50), factor: 0.5 + r() } });
  const some = () => Array.from({ length: Math.floor(r() * 4) }, motion) as never[];
  const moved = (moves: never[]) => bodyFrame({ moved: { of: null, moves } } as never) ?? { origin: [0, 0, 0] as [number, number, number], xAxis: [1, 0, 0] as [number, number, number], normal: [0, 0, 1] as [number, number, number] };
  for (let i = 0; i < 400; i++) {
    const [before, drawn, after] = [some(), some(), some()];
    const at = (later: never[]) => movedFrame(chamferFrame(moved(before)), later)!;
    same(offChamfer(at(after))!, moved(after), `case ${i}`);
    // Drawn with only the Moves after the Chamfer recorded: written again it is the face's whole frame then.
    const p = { size: 1, ...moved(drawn) };
    const written = onChamfer(p, at([]).chamfer!);
    same(written, at(drawn), `case ${i} written`);
    // So a point of the body goes to the same place by either.
    const q = v(80);
    near(bodyMap(written, at(after))(q), bodyMap(p, moved(after))(q), `case ${i} carried`);
  }
});

test("L3-6 hand-worked: a joining extrude's own lump that a wider box swallows leaves no 'used up' warning on a Move of both; one the Move may no longer move is still named", () =>
  using(async (app) => {
    // The box is x 0..40, a second box x 70..80; the extrude, x 50..60, touches neither, so it is a body of its own.
    const far = insertPreset(partDocument("box", 40, 30, 20), "box", 10, 30, 20);
    const shift = insertMove(far.doc, [`body:${far.id}`], { ...NO_MOVE, x: 70 });
    const k = addSketch(shift.doc, "XY");
    const drawn = drawRectangle(k.doc, k.id, [50, 5], [60, 25]).doc;
    const joining = async (bodies: string[]) => {
      const e = extrudeSketch(drawn, k.id, 20, false, undefined, { operation: "join", bodies });
      const s = await app.edit(null, e.doc);
      const both = insertMove(s.doc, ["body:feature-1", `body:${e.id}`], { ...NO_MOVE, z: 5 });
      return { lump: `body:${e.id}`, before: s.doc, move: both.id, s: await app.edit(s.doc, both.doc) };
    };
    const missing = (x: State, id: string) => {
      const r = x.build.results[id];
      return r.status === "built" ? r.missing?.bodies : r.status;
    };
    const wider = (s: State) => app.edit(s.doc, editFeature(s.doc, "feature-1", { width: 55, depth: 30, height: 20 } as never));

    const one = await joining(["body:feature-1"]);
    assert.equal(missing(one.s, one.move), undefined);
    assert.deepEqual(one.s.at[one.lump], [50, 5, 5, 60, 25, 25]);
    // 55 wide, the box swallows the lump: one body, x 0..60, all of it moved. Nothing is left behind, so nothing is said.
    const wide = await wider(one.s);
    assert.deepEqual(wide.at["body:feature-1"], [0, 0, 5, 60, 30, 25]);
    assert.equal(wide.at[one.lump], undefined);
    assert.equal(missing(wide, one.move), undefined, "the box holds the lump, and the Move holds the box");

    // Joined to either box, the far one 25 further left (x 45..55): the lump joins that one, which the Move doesn't
    // hold, so it stays low, and is named.
    const two = await joining(["body:feature-1", `body:${far.id}`]);
    const other = await app.edit(two.s.doc, changedMove(two.s.doc, shift.id, { ...NO_MOVE, x: 45 }));
    assert.deepEqual(other.at[`body:${far.id}`], [45, 0, 0, 60, 30, 20]);
    assert.deepEqual(missing(other, two.move), [two.lump], "a lump the Move no longer moves is named");

    // Used up by a Combine before the Move: named, though the box is held.
    const box2 = insertCombine(one.before, `body:${far.id}`, [one.lump], "join");
    const late = insertMove(one.before, ["body:feature-1", one.lump], { ...NO_MOVE, z: 5 });
    const [combine, move] = [box2.doc.timeline.features.at(-1)!, late.doc.timeline.features.at(-1)!];
    const eaten = { ...box2.doc, nextId: box2.doc.nextId + 1, timeline: { ...box2.doc.timeline, features: [...box2.doc.timeline.features, JSON.parse(JSON.stringify(move).replaceAll(`"${move.id}"`, `"feature-${box2.doc.nextId}"`))] } };
    assert.equal(combine.intent.type, "combine");
    const r = (await app.edit(null, eaten)).build.results[`feature-${box2.doc.nextId}`];
    assert.deepEqual(r.status === "built" ? r.missing?.bodies : r, [one.lump], "a lump a Combine used up is named");
  }));

test("originFrameNow by hand: a slope merged with a level one, carried by a Move, still says which frame it was cut in", () => {
  const at = (x: number): BodyFrame => ({ origin: [x, 0, 0], xAxis: [1, 0, 0], normal: [0, 0, 1] });
  const slope: BodyFrame = { ...at(30), chamfer: at(20) };
  assert.deepEqual(originFrameNow(at(5), at(0), slope), { ...at(35), chamfer: at(20) });
  assert.deepEqual(originFrameNow(at(0), at(0), slope), slope, "not moved since");
});

test("a version 31 file with a sketch on a Chamfer's face and one on a construction plane it doesn't depend on opens: the reader's second reading starts from the file, not from its own marks", () => {
  const saved = file("v31-peg-on-chamfer.json");
  // As a file saved by the fault that dropped it (A1-1): Sketch 9 on Plane 1, its dependsOn empty.
  const plane = insertConstruct(readDesignDocument(structuredClone(saved)), "offset_plane", { plane: "XY" }, 5, { kind: "plane", point: [0, 0, 5], normal: [0, 0, 1], near: [0, 0, 5] } as never);
  const k = addConstructSketch(plane.doc, plane.id);
  const data = JSON.parse(JSON.stringify(k.doc));
  data.version = 31;
  for (const s of data.sketches) delete s.face?.unchamfered, delete s.face?.sided; // marks a version 31 file never had
  data.timeline.features.find((f: any) => f.id === k.id).dependsOn = [];
  const doc = readDesignDocument(data);
  assert.equal(doc.sketches[0].face!.unchamfered, true);
  assert.deepEqual(doc.timeline.features.find((f) => f.id === k.id)!.dependsOn, [plane.id]);
});

test("a version 31 file with a sketch on a Chamfer's face and a pin on a point that is gone opens the same way: without the pin, the sketch marked", () => {
  const data: any = structuredClone(file("v31-peg-on-chamfer.json"));
  assert.equal(data.version, 31);
  // As the fault that left it saved it (L4-1): the point was made (its number is under nextId), then deleted, its pin not.
  const gone = `point-${data.nextId++}`;
  const sketch = data.sketches[0];
  const plane = data.timeline.features.find((f: any) => f.id === sketch.id);
  sketch.pins = [{ point: gone, kind: "endpoint", name: "side:left+top&side:front+top&side:front+side:left", feature: "feature-1" }];
  if (!plane.dependsOn.includes("feature-1")) plane.dependsOn.push("feature-1");
  const doc = readDesignDocument(data);
  assert.equal(doc.sketches[0].pins, undefined);
  assert.equal(doc.sketches[0].face!.unchamfered, true);
});
