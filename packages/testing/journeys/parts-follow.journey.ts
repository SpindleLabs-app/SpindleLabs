// Parts follow a size change, through the app's own clicks and boxes on the real kernel (design-app.ts): bug-reports #87 and
// #88. Each case is drawn as a person draws it, a size typed, then one early size changed, and the later sketch must be where
// drawing the part at the new size would put it. Worked by hand:
//   - a block 40 × 26 drawn on each origin plane, 26 thick, and on its side a helper line from the middle of an edge, straight
//     across, then one on to the middle of the edge the thickness runs along, and a circle where they meet: made 36 thick, that
//     middle goes from 13 to 18 and the circle with it. On XZ the sketch's frame turns the middle into -13.000000000000009
//     (#87), and the second line took no Vertical;
//   - a bracket 60 × 40 typed; a hole 10 from its far edge; 60 typed over as 90: 50 goes to 80. One undo takes it all back.
// Then 12 seeded brackets with a random corner's hole and two resizes, against sums. In a browser: apps/fission/e2e/parts-follow.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { designWorkspace, inSketch, rebuildTimeline, BodyCache, type DesignDocument } from "@fission/design";
import type { Plane } from "@fission/core";
import { seeded } from "../src/index.ts";
import { app, kernel } from "./design-app.ts";
import { editSketch, empty, isSettled, type App } from "./kept-app.ts";

type V3 = readonly [number, number, number];

async function press(a: App, sel: string) {
  const b = a.$(sel) as HTMLButtonElement | null;
  assert.ok(b && !b.disabled, `${sel} is there to press`);
  b.click();
  await a.settle();
}
/** `sizes` typed in the boxes with those names, Enter in the last. */
async function type(a: App, sizes: Record<string, number>) {
  let last: HTMLInputElement | null = null;
  for (const [name, mm] of Object.entries(sizes)) {
    last = a.$(`#typed-${name}`) as HTMLInputElement | null;
    assert.ok(last && !last.closest("[hidden]"), `the ${name} box: ${a.$("#sketch-grid-error")?.textContent}`);
    last.value = String(mm);
    last.dispatchEvent(new a.window.Event("input", { bubbles: true }) as unknown as Event);
    await a.settle();
  }
  last!.dispatchEvent(new a.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }) as unknown as Event);
  await a.settle();
}
/** A rectangle from the sketch's origin, `w` by `h` typed, the pointer up and right of it. */
async function rectangle(a: App, w: number, h: number) {
  await press(a, "#sketch-tool-rectangle");
  await a.click(0, 0);
  a.pointer("move", [7.3, 5.1]);
  await a.settle();
  await type(a, { width: w, height: h });
}
async function circle(a: App, at: readonly [number, number], d: number) {
  await press(a, "#sketch-tool-circle");
  await a.click(at[0], at[1]);
  a.pointer("move", [at[0] + d, at[1]]);
  await a.settle();
  await type(a, { diameter: d });
}
async function extrude(a: App, mm: number) {
  await press(a, "#sketch-extrude");
  const box = a.$("#extrude-distance") as HTMLInputElement;
  box.value = String(mm);
  box.dispatchEvent(new a.window.Event("input", { bubbles: true }) as unknown as Event);
  await a.settle();
  await press(a, "#extrude-ok");
  if (a.sketching()) await a.finish();
  return a.doc().timeline.features.at(-1)!.id;
}
/** A sketch on the flat face of the one body that faces `n`, its plane with it. */
async function onFace(a: App, n: V3): Promise<{ id: string; plane: Plane }> {
  const m = a.mesh()!;
  let face = -1;
  for (let t = 0; t < m.triangle_faces.length && face < 0; t++) {
    const [p, q, r] = [0, 1, 2].map((k) => [0, 1, 2].map((c) => m.positions[3 * m.indices[3 * t + k] + c]));
    const [u, v] = [q.map((x, i) => x - p[i]), r.map((x, i) => x - p[i])];
    const w = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    if (w.reduce((s, x, i) => s + x * n[i], 0) > 0.999999 * Math.hypot(...w)) face = m.triangle_faces[t];
  }
  assert.ok(face >= 0, `a face facing ${n}`);
  await press(a, "#create-sketch");
  await a.pick({ face });
  await a.settle();
  assert.ok(a.sketching(), `a sketch on it: ${a.error()}`);
  const id = a.doc().sketches.at(-1)!.id;
  return { id, plane: (await placed(a.doc(), id)) as Plane };
}
async function placed(doc: DesignDocument, id: string): Promise<Plane> {
  const cache = new BodyCache(kernel);
  try {
    const r = (await rebuildTimeline(doc, cache, kernel)).results[id] as { placement?: { plane: Plane } };
    assert.ok(r.placement, "the sketch has its plane");
    return r.placement.plane;
  } finally {
    await cache.close();
  }
}
/** Where circle `k` of sketch `id` has its centre, in the sketch. */
function centre(doc: DesignDocument, id: string, k = 0): [number, number] {
  const s = doc.sketches.find((x) => x.id === id)!;
  const c = s.curves.filter((x) => x.kind === "circle")[k];
  const p = s.points.find((x) => c.kind === "circle" && x.id === c.centre)!;
  return [p.x, p.y];
}
const near = (got: readonly number[], want: readonly number[], what: string) => assert.ok(got.every((v, k) => Math.abs(v - want[k]) < 1e-5), `${what}: ${got}, not ${want}`);

// Each block is 40 × 26 on its plane and 26 out of it. On one side, 26 × 26, two helper lines meet in the middle: from the middle
// of one edge straight across, then on to the middle of the edge the thickness runs along (`end`).
const PLANES: { plane: "XY" | "XZ" | "YZ"; side: V3; start: V3; centre: (thick: number) => V3; end: (thick: number) => V3 }[] = [
  { plane: "XY", side: [1, 0, 0], start: [40, 0, 13], centre: (t) => [40, 13, t / 2], end: (t) => [40, 26, t / 2] },
  { plane: "XZ", side: [-1, 0, 0], start: [0, 0, 13], centre: (t) => [0, -t / 2, 13], end: (t) => [0, -t / 2, 26] },
  { plane: "YZ", side: [0, -1, 0], start: [0, 0, 13], centre: (t) => [t / 2, 0, 13], end: (t) => [t / 2, 0, 26] },
];
for (const { plane, side, start, centre: mid, end } of PLANES)
  test(`hand-worked: on a block drawn on ${plane}, a circle where two helper lines from edges' middles meet stays in the middle when the block is made thicker`, async () => {
    const a = await app(empty(), designWorkspace);
    try {
      await press(a, "#create-sketch");
      await a.pick({ plane });
      await rectangle(a, 40, 26);
      const block = await extrude(a, 26);
      const { id, plane: face } = await onFace(a, side);
      const to = inSketch(mid(26), face);
      await press(a, "#sketch-tool-line");
      for (const p of [inSketch(start, face), to, inSketch(end(26), face)]) await a.click(p[0], p[1]);
      await a.key("clear-selection");
      await circle(a, to, 6);
      near(centre(a.doc(), id), to, "as drawn");
      const s = a.doc().sketches.find((x) => x.id === id)!;
      assert.equal(s.constraints.filter((c) => c.kind === "horizontal" || c.kind === "vertical").length, 2, "both lines are held straight");
      await a.finish();
      // 26 made 36 thick in Edit feature: the edge's middle goes from 13 to 18 along it.
      assert.equal(await a.menu(block, "edit"), null);
      const box = a.$("#edit-height") as HTMLInputElement;
      assert.equal(box.value, "26");
      box.value = "36";
      box.dispatchEvent(new a.window.Event("input", { bubbles: true }) as unknown as Event);
      await a.settle();
      await press(a, "#feature-edit-ok");
      near(centre(a.doc(), id), inSketch(mid(36), await placed(a.doc(), id)), "36 thick");
    } finally {
      await a.close();
    }
  });

/** A bracket `w` × `h` typed and 10 thick, a sketch open on its top. */
async function bracket(w: number, h: number) {
  const a = await app(empty(), designWorkspace);
  await press(a, "#create-sketch");
  await a.pick({ plane: "XY" });
  await rectangle(a, w, h);
  const first = a.doc().sketches[0].id;
  await extrude(a, 10);
  return { a, first, top: (await onFace(a, [0, 0, 1])).id };
}
/** The bracket's typed size of `was` typed over as `now`: Dimension, a click on the side it sizes, the box, Finish Sketch. */
async function retype(a: App, sketch: string, on: readonly [number, number], now: number) {
  await editSketch(a, sketch);
  const had = a.doc().sketches[0].constraints.length;
  await press(a, "#sketch-tool-dimension");
  await a.click(on[0], on[1]);
  await type(a, { length: now });
  assert.equal(a.$("#sketch-grid-error")!.textContent, "");
  assert.equal(a.doc().sketches[0].constraints.length, had, "the size typed while drawing is changed, not dimensioned twice");
  await a.finish();
}

test("hand-worked: a hole 10 from a bracket's edge stays 10 from it when the bracket's typed 60 is typed 90; one undo each", async () => {
  const { a, first, top } = await bracket(60, 40);
  try {
    assert.deepEqual(a.doc().sketches[0].constraints.filter((c) => c.kind === "distance").map((c) => c.kind === "distance" && c.value), [60, 40]);
    await circle(a, [33, 12], 8);
    assert.equal(a.history.undoLabel(), "Draw circle", "its diameter is kept in the same step");
    await press(a, "#sketch-tool-dimension");
    await a.click(33 + 4, 12); // its rim
    await a.click(60, 27); // the bracket's right edge
    await type(a, { length: 10 });
    assert.equal(a.history.undoLabel(), "Dimension");
    near(centre(a.doc(), top), [50, 12], "10 from the edge at 60");
    await a.finish();
    assert.ok(await isSettled(a.doc()));
    await retype(a, first, [30, 0], 90);
    near(centre(a.doc(), top), [80, 12], "10 from the edge at 90");
    assert.equal(a.warning(), null);
    await a.undo();
    near(centre(a.doc(), top), [50, 12], "undone");
  } finally {
    await a.close();
  }
});

test("Escape leaves a dimension from the body unmade, and a slanted line is refused in words on the panel", async () => {
  const { a, top } = await bracket(60, 40);
  try {
    await press(a, "#sketch-tool-line");
    await a.click(12, 9);
    await a.click(31, 22);
    await a.key("clear-selection");
    const text = JSON.stringify(a.doc());
    await press(a, "#sketch-tool-dimension");
    await a.click(60, 27);
    await a.click(12, 9);
    assert.ok(a.$("#typed-length"), "a point to the edge waits for its size");
    await a.key("clear-selection");
    await a.click(60, 27);
    await a.click(21.5, 15.5); // the line's middle: (12 + 31) / 2, (9 + 22) / 2
    assert.match(a.$("#sketch-grid-error")!.textContent!, /slanted/);
    assert.equal(JSON.stringify(a.doc()), text, "nothing recorded");
    assert.equal(a.doc().sketches.at(-1)!.id, top);
  } finally {
    await a.close();
  }
});

test("seeded: 12 brackets, a hole across and up from a random corner, both sizes retyped: the corner plus the sizes, every time", async () => {
  const rand = seeded(88_003n);
  const mm = (lo: number, hi: number) => lo + Math.round(rand.next() * (hi - lo) * 10) / 10;
  for (let k = 0; k < 12; k++) {
    const [w, h] = [mm(30, 90), mm(30, 90)];
    const { a, first, top } = await bracket(w, h);
    try {
      const [right, back] = [rand.next() < 0.5, rand.next() < 0.5];
      const at: [number, number] = [w * 0.37 + 0.313, h * 0.41 + 0.217];
      await circle(a, at, 3);
      await press(a, "#sketch-tool-dimension");
      await a.click(at[0] + 1.5, at[1]);
      await a.click(right ? w : 0, back ? h : 0);
      const [across, up] = [mm(2, 14), mm(2, 14)];
      await type(a, { across, up });
      const want = (W: number, H: number) => [right ? W - across : across, back ? H - up : up];
      near(centre(a.doc(), top), want(w, h), `bracket ${k}`);
      await a.finish();
      const [W, H] = [mm(20, 150), mm(20, 150)];
      await retype(a, first, [w / 4, 0], W);
      near(centre(a.doc(), top), want(W, h), `bracket ${k}, ${w} made ${W}`);
      await retype(a, first, [W, h / 4], H); // the right side, which holds the height
      near(centre(a.doc(), top), want(W, H), `bracket ${k}, ${h} made ${H}`);
      assert.equal(a.warning(), null);
    } finally {
      await a.close();
    }
  }
});
