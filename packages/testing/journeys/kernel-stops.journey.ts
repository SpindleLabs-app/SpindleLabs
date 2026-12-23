// A step that stops the geometry kernel every time (a design that needs more memory than the device has, private
// bug-reports #73): that step is red with its reason and a Retry, and every other body is built and drawn. Before, each
// fresh kernel was sent the same step again, and after three the view was empty with "body 7 is not in this cache".
// By hand: boxes 40 · 30 · 20 = 24,000, 50 · 30 · 20 = 30,000 and 60 · 30 · 20 = 36,000 mm³; the first is the part.
import { test } from "node:test";
import assert from "node:assert/strict";
import { insertPreset, partDocument, type DesignDocument } from "@fission/design";
import { app, close } from "./design-app.ts";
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
