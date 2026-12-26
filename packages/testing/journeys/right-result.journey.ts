// Three pieces a beginner adds that must stay separate, whatever Extrude chooses by itself (the beginner jobs' right
// results, beside the click counts in src/click-guard.ts): a lip for a lid drawn on a box's rim and pushed into the
// opening, a bar drawn on one part that runs into another, and an insert drawn on a pocket's floor and pulled up to fill
// it. Each is a sketch on a face, a typed distance and OK, with no choice made: the parts already there keep every
// cubic millimetre and the new piece is a body of its own. In the Design app as the shell runs it (design-app.ts), on
// the real kernel; volumes worked by hand. The last test makes the wrong choice by hand, which the same check refuses.
import { test } from "node:test";
import assert from "node:assert/strict";
import { addFaceSketch, drawnFrame, drawRectangle, facePlane, insertMove, insertPreset, NO_MOVE, partDocument, setCombineShown, type DesignDocument } from "@fission/design";
import { extrudeSketch } from "../../../workspaces/design/src/extrude.ts";
import { BodyCache, rebuildTimeline } from "../../../workspaces/design/src/rebuild.ts";
import { app, close, kernel } from "./design-app.ts";

setCombineShown(true); // cutting and joining on offer (`?combine`), so a wrong choice is possible

type App = Awaited<ReturnType<typeof app>>;

/** A 60 × 40 × 30 box hollowed from the top, walls and floor 2 mm: 72,000 − 56 · 36 · 28 = 15,552 mm³. */
function hollow() {
  const box = partDocument("box", 60, 40, 30);
  const s = addFaceSketch(box, { plane: facePlane("feature-1", "top"), feature: "feature-1" }, drawnFrame([0, 0, 1], [30, 20, 30]));
  return extrudeSketch(drawRectangle(s.doc, s.id, [2, 2], [58, 38]).doc, s.id, 28, true, undefined, { operation: "cut", bodies: ["body:feature-1"] });
}
const HOLLOW = 15_552;

/** The volumes of the design's bodies, smallest first. */
async function volumes(doc: DesignDocument): Promise<number[]> {
  const cache = new BodyCache(kernel);
  try {
    const build = await rebuildTimeline(doc, cache, kernel);
    return (await Promise.all(Object.values(build.bodies).map(async (b) => (await cache.view(b.handle)).volume))).sort((p, q) => p - q);
  } finally {
    await cache.close();
  }
}
const are = (got: number[], want: number[]) => assert.ok(got.length === want.length && got.every((v, i) => close(v, want[i])), `bodies of ${got.join(", ")} mm³, want ${want.join(", ")}`);

/** Extrude on the newest sketch: `mm` typed, the operation left alone unless given, OK. */
async function extrude(a: App, mm: string, operation?: string) {
  a.$("#extrude")!.click();
  await a.settle();
  const set = async (sel: string, value: string, kind: string) => {
    const e = a.$(sel) as HTMLInputElement;
    e.value = value;
    e.dispatchEvent(new a.window.Event(kind, { bubbles: true }) as unknown as Event);
    await a.settle();
  };
  await set("#extrude-distance", mm, "input");
  if (operation) {
    (a.$(`#extrude-operation input[value="${operation}"]`) as HTMLElement).click();
    await a.settle();
  }
  a.$("#extrude-ok")!.click();
  await a.settle();
}

/** The lip's outline on the rim: the opening itself, 56 × 36, down 3 mm: 6,048 mm³. */
function lip(): DesignDocument {
  const h = hollow();
  const s = addFaceSketch(h.doc, { plane: facePlane("feature-1", "top"), feature: "feature-1" }, drawnFrame([0, 0, 1], [30, 20, 30]));
  return drawRectangle(s.doc, s.id, [2, 2], [58, 38]).doc;
}

test("a lid's lip pushed into the opening stays its own piece and the box keeps its walls", async () => {
  const a = await app(lip());
  await extrude(a, "-3");
  are(await volumes(a.doc()), [6_048, HOLLOW]);
  assert.ok(await a.close());
});

test("a bar from one part into another cuts neither and joins neither", async () => {
  // Two 40 × 30 × 20 boxes, 24,000 mm³ each, the second 60 mm along x: from x = 40 the bar, 10 × 10, reaches x = 70, 10 mm into it: 3,000 mm³.
  const b = insertPreset(partDocument("box", 40, 30, 20), "box", 40, 30, 20);
  const doc = insertMove(b.doc, [`body:${b.id}`], { ...NO_MOVE, x: 60 }).doc;
  const s = addFaceSketch(doc, { plane: facePlane("feature-1", "right"), feature: "feature-1" }, drawnFrame([1, 0, 0], [40, 15, 10]));
  const a = await app(drawRectangle(s.doc, s.id, [10, 5], [20, 15]).doc);
  await extrude(a, "30");
  are(await volumes(a.doc()), [3_000, 24_000, 24_000]);
  assert.ok(await a.close());
});

test("an insert pulled up from a pocket's floor fills it and stays its own piece", async () => {
  const h = hollow();
  const s = addFaceSketch(h.doc, { plane: facePlane(h.id, "end"), feature: h.id }, drawnFrame([0, 0, 1], [30, 20, 2]));
  const a = await app(drawRectangle(s.doc, s.id, [2, 2], [58, 38]).doc);
  await extrude(a, "28");
  // 56 · 36 · 28 = 56,448 mm³: what the pocket took out.
  are(await volumes(a.doc()), [HOLLOW, 56_448]);
  assert.ok(await a.close());
});

test("the check can fail: the lip joined to the box by hand welds it shut, one body", async () => {
  const a = await app(lip());
  await extrude(a, "-3", "join");
  const got = await volumes(a.doc());
  assert.throws(() => are(got, [6_048, HOLLOW]), /bodies of/);
  are(got, [HOLLOW + 6_048]);
  assert.ok(await a.close());
});
