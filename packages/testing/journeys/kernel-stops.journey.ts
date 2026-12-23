// A step that stops the geometry kernel every time (a design that needs more memory than the device has, private
// bug-reports #73): that step is red with its reason and a Retry, and every other body is built and drawn. Before, each
// fresh kernel was sent the same step again, and after three the view was empty with "body 7 is not in this cache".
// By hand: boxes 40 · 30 · 20 = 24,000, 50 · 30 · 20 = 30,000 and 60 · 30 · 20 = 36,000 mm³; the first is the part.
import { test } from "node:test";
import assert from "node:assert/strict";
import { addFaceSketch, drawCircle, drawnFrame, insertPreset, partDocument, type DesignDocument } from "@fission/design";
import { app, chooseShape, close } from "./design-app.ts";
import { stoppingKernel, type Stops } from "./stopping-kernel.ts";

const boxes = (...widths: number[]): DesignDocument => widths.reduce((d, w) => insertPreset(d, "box", w, 30, 20).doc, partDocument("box", 40, 30, 20));
const builds = (width: number): Stops["at"] => (r) => r.op === "body_build" && JSON.stringify(r.args[0]).includes(`${width}`);

async function shown(doc: DesignDocument, at: Stops["at"], crash = false) {
  const { kernel, stops } = stoppingKernel(at, crash);
  const a = await app(doc, undefined, { own: kernel });
  const quiet = async () => {
    for (let i = 0, was = -1; i < 60 && was !== stops.calls.length; i++) {
      was = stops.calls.length;
      await a.settle();
      await new Promise((r) => setTimeout(r, 20));
    }
  };
  await quiet();
  const row = (id: string) => a.$(`[data-item="${id}"]`);
  const red = () => a.doc().timeline.features.filter((f) => a.$(`[data-retry="${f.id}"]`) !== null).map((f) => f.id);
  return { a, stops, quiet, row, red };
}

for (const crash of [false, true])
  test(`the middle one of three boxes ${crash ? "crashes" : "stops"} every kernel: it is red with Retry, the other two are drawn (60,000 mm³)`, async () => {
    const { a, stops, quiet, red } = await shown(boxes(50, 60), builds(50), crash);
    try {
      const [, middle] = a.doc().timeline.features.map((f) => f.id);
      assert.deepEqual(red(), [middle]);
      assert.ok(close(a.volume(), 60000), `${a.volume()}`);
      assert.equal(stops.started, 3, "the first kernel, one more try, then the one that leaves it out");
      // The memory is there again: Retry builds it.
      stops.at = () => false;
      a.$(`[data-retry="${middle}"]`)!.click();
      await quiet();
      assert.deepEqual(red(), []);
      assert.ok(close(a.volume(), 90000), `${a.volume()}`);
    } finally {
      await a.close();
    }
  });

test("a kernel that stops once is a moment's: everything is built again and nothing is left out", async () => {
  let once = true;
  const { a, stops, red } = await shown(boxes(50, 60), (r, n) => builds(50)(r, n) && once && !(once = false));
  try {
    assert.deepEqual(red(), []);
    assert.ok(close(a.volume(), 90000), `${a.volume()}`);
    assert.equal(stops.started, 2);
  } finally {
    await a.close();
  }
});

test("a design too big from its second box on: the first is drawn, the rest say why, and one Retry tries them all", async () => {
  const { a, stops, quiet, red } = await shown(boxes(51, 52, 53, 54, 55, 56), (r) => /5[1-6]/.test(r.op === "body_build" ? JSON.stringify(r.args[0]) : ""));
  try {
    const ids = a.doc().timeline.features.map((f) => f.id);
    assert.deepEqual(red(), ids.slice(1));
    assert.ok(close(a.volume(), 24000), `${a.volume()}`);
    assert.ok(stops.started <= 5, `${stops.started} kernels, not one or more for each box`);
    stops.at = () => false;
    a.$(`[data-retry="${ids.at(-1)}"]`)!.click();
    await quiet();
    assert.deepEqual(red(), []);
    // 24,000 + 600 · (51 + 52 + 53 + 54 + 55 + 56) = 24,000 + 600 · 321 = 216,600.
    assert.ok(close(a.volume(), 216600), `${a.volume()}`);
  } finally {
    await a.close();
  }
});

test("a body whose view stops the kernel is left out alone", async () => {
  // Views are asked in timeline order: the second one asked of each of the first two kernels is the second box's.
  let kernel = 0;
  let views = 0;
  const { a, red } = await shown(boxes(50, 60), (r, started) => {
    if (started !== kernel) [kernel, views] = [started, 0];
    return r.op === "body_view" && ++views === 2 && kernel <= 2;
  });
  try {
    assert.equal(red().length, 1);
    assert.ok(close(a.volume(), 60000), `${a.volume()}`);
  } finally {
    await a.close();
  }
});

// Private bug-reports #73, C8-5: a box 20 high with a sketch on its top, made 55 high, then a sphere: the sketch's face is
// gone, so it holds the place it had last, z = 55. A kernel that stopped while that was worked out left it drawn at 20.
test("a sketch that lost its face is drawn at its last place, 55, whichever call the kernel stops in", async () => {
  const s = addFaceSketch(partDocument("box", 40, 30, 20), { plane: "face:feature-1/top", feature: "feature-1" }, drawnFrame([0, 0, 1], [20, 15, 20]));
  const start = drawCircle(s.doc, s.id, [20, 15], 5).doc;
  let at = 0;
  let calls = -Infinity;
  const run = async (n: number) => {
    [at, calls] = [n, -Infinity];
    const { a, quiet } = await shown(start, () => ++calls === at);
    try {
      await a.menu("feature-1", "edit");
      (a.$("#edit-height") as HTMLInputElement).value = "55";
      a.$("#feature-edit-ok")!.click();
      await quiet();
      calls = 0;
      chooseShape(a as never, "Sphere");
      await quiet();
      return { z: a.drawings().map((d) => d.plane.origin[2]), calls };
    } finally {
      await a.close();
    }
  };
  const clean = await run(0);
  assert.deepEqual(clean.z, [55]);
  assert.ok(clean.calls > 3, `${clean.calls} calls`);
  for (let n = 1; n <= clean.calls; n++) assert.deepEqual((await run(n)).z, [55], `stopped in call ${n}`);
});
