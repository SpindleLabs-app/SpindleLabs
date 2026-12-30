// Quick drags with Separate on (private bug-reports #100): whether it is on is decided when the drag's turn comes, by what
// was pressed before it, however long the kernel takes over that; and a corner that can't be separated says so, leaving
// Separate on for the next one. The other half, Select pressed to turn it off, is in press-pairs.journey.ts.
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { designWorkspace, partDocument } from "@fission/design";
import { app } from "./design-app.ts";

type App = Awaited<ReturnType<typeof app>>;

/** Box 1 (40 × 30 × 20) and a sketch open on XY, the Select tool chosen once `draw` has drawn in it. */
async function sketching(t: TestContext, draw: (a: App) => Promise<void>): Promise<App> {
  const a = await app(partDocument("box", 40, 30, 20), designWorkspace);
  t.after(() => a.release());
  a.$("#create-sketch")!.click();
  await a.settle();
  await a.pick({ plane: "XY" });
  await draw(a);
  a.$("#sketch-tool-select")!.click();
  await a.settle();
  return a;
}
/** A rectangle from (100, 0) to (110, 10): four lines, four corners. */
const rectangle = async (a: App) => {
  await a.key("sketch-rectangle");
  await a.click(100, 0);
  await a.click(110, 10);
};
const points = (a: App) => a.doc().sketches[0].points.map((p) => [p.x, p.y]);
const has = (a: App, x: number, y: number) => points(a).filter((p) => Math.hypot(p[0] - x, p[1] - y) < 1e-6).length;
const separateOn = (a: App) => a.$("#sketch-separate")!.getAttribute("aria-pressed") === "true";
/** The point at (x, y) pressed, moved to `to` and let go, all at once. */
function drag(a: App, [x, y]: [number, number], to: [number, number]) {
  const k = a.drawings().flatMap((d) => d.editing?.grab ?? []).findIndex((p) => p[0] === x && p[1] === y);
  assert.ok(k >= 0, `a point to grab at (${x}, ${y})`);
  a.pointer("grab", [x, y], { grab: k } as never);
  a.pointer("drag", to);
  a.pointer("drop", to);
}

test("Separate pressed while a drag before it is still worked out, then a corner dragged: that corner comes apart", async (t) => {
  const a = await sketching(t, rectangle);
  a.hold();
  drag(a, [100, 0], [95, -5]);
  a.$("#sketch-separate")!.click();
  drag(a, [110, 10], [120, 20]);
  await a.release();
  // Four corners and one more end: one of the two lines at (110, 10) went to (120, 20), the other stayed.
  assert.equal(points(a).length, 5, JSON.stringify(points(a)));
  assert.deepEqual([has(a, 120, 20), has(a, 110, 10)], [1, 1], JSON.stringify(points(a)));
  assert.equal(separateOn(a), false, "once for each press");
});

test("two quick drags after one Separate: the first corner comes apart, the second moves whole", async (t) => {
  const a = await sketching(t, rectangle);
  a.$("#sketch-separate")!.click();
  await a.settle();
  a.hold();
  drag(a, [110, 10], [120, 20]);
  drag(a, [100, 0], [90, -10]);
  await a.release();
  assert.equal(points(a).length, 5, JSON.stringify(points(a)));
  assert.deepEqual([has(a, 120, 20), has(a, 110, 10), has(a, 90, -10), has(a, 100, 0)], [1, 1, 1, 0], JSON.stringify(points(a)));
});

test("a corner only a projected edge ends at is not separated: it says why, nothing moves, Separate stays on, and Escape then turns it off", async (t) => {
  const a = await sketching(t, async (b) => {
    await b.key("sketch-project");
    await b.settle();
    // Box 1's edges, one after another, until one ends at its corner (40, 30): only projected curves are ever there.
    for (let edge = 0; edge < 12 && (b.doc().sketches[0]?.points ?? []).every((p) => p.x !== 40 || p.y !== 30); edge++) await b.click(40, 15, { edge });
  });
  const before = JSON.stringify(a.doc());
  const drags = () => Number(a.$("[data-point-drags]")?.dataset.pointDrags ?? 0);
  const ended = drags();
  a.$("#sketch-separate")!.click();
  await a.settle();
  const k = a.drawings().flatMap((d) => d.editing?.grab ?? []).findIndex((p) => p[0] === 40 && p[1] === 30);
  a.pointer("grab", [40, 30], { grab: k } as never);
  await a.settle();
  assert.equal(a.$("#sketch-grid-error")!.textContent, "That curve is projected from a body's edge and follows it: it can't be separated.");
  assert.equal(drags(), ended + 1);
  assert.equal(separateOn(a), true);
  // Still pressed, nothing is held: Escape is for Separate, and the pointer moving on and let go does nothing.
  await a.key("clear-selection");
  assert.equal(separateOn(a), false);
  a.pointer("drag", [60, 60]);
  a.pointer("drop", [60, 60]);
  await a.settle();
  assert.equal(JSON.stringify(a.doc()), before);
  assert.equal(drags(), ended + 1, "counted once");
});
