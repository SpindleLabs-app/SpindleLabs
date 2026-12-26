// A sketch snapped to, or projected from, the body any kind of timeline item leaves can always be saved and opened again
// (bug-reports #60: a Chamfer, Shell or Pattern was left out of the reader's lists, so the page said Saved and the
// project would not open). Every kind document.ts knows needs a recipe here: a new kind without one fails the first test.
// Then every pair of kinds, one after the other, and a file with that fault and the older one (a pin whose point is gone).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { XY_PLANE } from "@fission/core";
import { nodeKernel } from "../../../packages/testing/src/node-kernel.ts";
import { insertChamfer } from "../src/chamfer.ts";
import { heldEdgeName } from "../src/design-edges.ts";
import { insertCombine } from "../src/combine.ts";
import { insertConstruct } from "../src/construct.ts";
import { insertPreset, partDocument, readDesignDocument, type DesignDocument } from "../src/document.ts";
import { insertDuplicates } from "../src/duplicate.ts";
import { extrudeSketch } from "../src/extrude.ts";
import { sketchEdgeTargets } from "../src/face-edges.ts";
import { insertMove, NO_MOVE } from "../src/move.ts";
import { insertPattern } from "../src/pattern.ts";
import { projectPick } from "../src/projection.ts";
import { BodyCache, rebuildTimeline } from "../src/rebuild.ts";
import { joinBodies, shownBodies } from "../src/scene.ts";
import { insertShell } from "../src/shell.ts";
import { addSketch, drawCircle, drawRectangle, pinNewPoints, projectEdges } from "../src/sketch.ts";

const kernel = nodeKernel();
const BOX = "body:feature-1";
const reopened = (d: DesignDocument) => readDesignDocument(JSON.parse(JSON.stringify(d)));
const box = () => partDocument("box", 40, 30, 20);

async function built(doc: DesignDocument) {
  const cache = new BodyCache(kernel);
  try {
    const build = await rebuildTimeline(doc, cache, kernel);
    return { build, scene: joinBodies(await shownBodies(doc, build, cache), build) };
  } finally {
    await cache.close();
  }
}

/** A square 30..50 by 20..35 on XY, over the box's corner (40, 30), extruded 10 mm as `operation` on the box. */
function extruded(doc: DesignDocument, operation: "join" | "cut" | "intersect") {
  const s = addSketch(doc);
  return extrudeSketch(drawRectangle(s.doc, s.id, [30, 20], [50, 35]).doc, s.id, 10, false, undefined, { operation, bodies: [BOX] }).doc;
}
/** A 10 mm box centred at x = 20, so part of it is in the 40 mm box, combined with it. */
function combined(doc: DesignDocument, operation: "join" | "cut" | "intersect") {
  const other = insertPreset(doc, "box", 10, 10, 10);
  return insertCombine(other.doc, BOX, [`body:${other.id}`], operation).doc;
}
/** The first of the box's edges Chamfer still takes on the body, 1 mm off it. */
async function chamfered(doc: DesignDocument) {
  for (const edge of ["right+top", "back+top", "left+top", "front+top", "back+left", "front+left"]) {
    try {
      const next = insertChamfer(doc, BOX, [heldEdgeName(`edge:${edge.split("+").map((f) => `face:feature-1/${f}`).join("+")}`)], { equal: 1 }).doc;
      if ((await built(next)).build.results[next.timeline.features.at(-1)!.id].status === "built") return next;
    } catch {
      // not an edge it takes: the next one
    }
  }
  return null;
}

type Recipe = (doc: DesignDocument) => DesignDocument | null | Promise<DesignDocument | null>;
/** What each kind of item is made with, on a design whose box is feature-1. */
const RECIPES: Record<string, Record<string, Recipe>> = {
  box: { "a box": (d) => insertPreset(d, "box", 10, 10, 10).doc },
  cylinder: { "a cylinder": (d) => insertPreset(d, "cylinder", 10, 10, 10).doc },
  sphere: { "a sphere": (d) => insertPreset(d, "sphere", 10, 10, 10).doc },
  extrude: { "a plate": (d) => insertPreset(d, "plate", 10, 10, 5).doc, "an extrude join": (d) => extruded(d, "join"), "an extrude cut": (d) => extruded(d, "cut"), "an extrude intersect": (d) => extruded(d, "intersect") },
  sketch: { "a sketch": (d) => addSketch(d).doc },
  move: { "a move": (d) => insertMove(d, [BOX], { ...NO_MOVE, x: 5 }).doc },
  combine: { "a join": (d) => combined(d, "join"), "a cut": (d) => combined(d, "cut"), "an intersect": (d) => combined(d, "intersect") },
  chamfer: { "a chamfer": chamfered },
  pattern: {
    "a pattern": (d) => insertPattern(d, [BOX], { kind: "linear", direction: "X", spacing: 90, count: 2, join: false }).doc,
    "a joined pattern": (d) => insertPattern(d, [BOX], { kind: "linear", direction: "X", spacing: 20, count: 2, join: true }).doc,
  },
  shell: { "an open shell": (d) => insertShell(d, BOX, ["face:feature-1/top"], 2).doc, "a closed shell": (d) => insertShell(d, BOX, [], 2).doc },
  construct: { "a plane": (d) => insertConstruct(d, "offset_plane", { plane: "XY" }, 5, { kind: "plane", point: [0, 0, 5], normal: [0, 0, 1], near: [0, 0, 5] } as never).doc },
  duplicate: { "a copy": (d) => insertDuplicates(d, [BOX]).doc, "a mirrored copy": (d) => insertDuplicates(d, [BOX], "YZ").doc },
};
const all = Object.values(RECIPES).flatMap((r) => Object.entries(r));

test("every kind of item document.ts knows has a recipe here, and each recipe makes its kind", async () => {
  const source = readFileSync(new URL("../src/document.ts", import.meta.url), "utf8");
  const specOf = /export function specOf\([\s\S]*?\n}\n/.exec(source)![0];
  const kinds = new Set([...source.matchAll(/intent\.type === "(\w+)"/g), ...specOf.matchAll(/case "(\w+)":/g)].map((m) => m[1]));
  // Mutation testing (stryker/design.json) rewrites document.ts in place, every comparison written several ways, so its
  // text says nothing then; the recipes are still made below. `npm test` always reads the source as written.
  if (!source.includes("stryMutAct_")) {
    assert.ok(kinds.size >= 12, `the source still names its kinds this way: ${[...kinds]}`);
    assert.deepEqual([...kinds].sort(), Object.keys(RECIPES).sort());
  }
  for (const [kind, recipes] of Object.entries(RECIPES)) for (const [words, make] of Object.entries(recipes)) assert.equal((await make(box()))!.timeline.features.at(-1)!.intent.type, kind, words);
});

/** Every place a new sketch on XY snaps to, and every face's edges projected into it, saved and opened: how many of each. */
async function opensAll(base: DesignDocument, words: string) {
  const s = addSketch(base);
  const { scene } = await built(s.doc);
  const targets = sketchEdgeTargets(s.doc, s.id, scene, XY_PLANE);
  for (const t of targets) {
    const doc = pinNewPoints(s.doc, drawCircle(s.doc, s.id, t.at, 2).doc, s.id, [t]);
    assert.equal(doc.sketches.at(-1)!.pins?.length, 1, `${words}: ${t.kind} ${t.at} is pinned`);
    assert.deepEqual(reopened(doc), doc, `${words}: ${t.kind} ${t.at}`);
  }
  let faces = 0;
  for (const b of scene.bodies.keys())
    for (let f = scene.faceStart[b]; f < scene.faceStart[b] + scene.bodies[b].view.face_types.length; f++) {
      const { edges } = projectPick(s.doc, s.id, scene, XY_PLANE, { face: f });
      if (edges.length === 0) continue;
      faces++;
      const doc = projectEdges(s.doc, s.id, edges).doc;
      assert.deepEqual(reopened(doc), doc, `${words}: face ${f}`);
    }
  return { targets: targets.length, faces };
}

test("after an item of any kind, every place to snap to and every face to project saves a design that opens", async () => {
  for (const [words, make] of all) {
    const { targets, faces } = await opensAll((await make(box()))!, words);
    assert.ok(targets >= 4 && faces >= 1, `${words}: ${targets} places, ${faces} faces`);
  }
});

test("after any two items that act on the body, one after the other, the same", async () => {
  const acting = all.filter(([, make]) => !["box", "cylinder", "sphere", "sketch", "construct"].some((k) => Object.values(RECIPES[k]).includes(make)));
  let pairs = 0;
  for (const [first, a] of acting)
    for (const [second, b] of acting) {
      let doc: DesignDocument | null;
      try {
        doc = await b((await a(box()))!);
      } catch {
        continue; // refused in words before anything is made (a shell opened at a face that is gone)
      }
      if (doc === null || (await built(doc)).build.results[doc.timeline.features.at(-1)!.id].status !== "built") continue;
      pairs++;
      await opensAll(doc, `${first}, then ${second}`);
    }
  assert.ok(pairs >= 0.7 * acting.length ** 2, `${pairs} of ${acting.length ** 2} pairs build`);
});

test("a version 31 file with a point on a shelled body, and a leftover pin whose point is gone, opens with the first where it was", () => {
  // Both faults in one file: mending the leftover pin reads the file again, which must still read it as version 31.
  // The hollow's corner, 2 mm in from the box's (40, 30): all its faces are the Shell's (feature-2), the old pin names the box.
  const inside = (f: string) => `face:feature-2/inside:face%3Afeature-1%2F${f}`;
  const edge = (a: string, b: string) => heldEdgeName(`edge:${inside(a)}+${inside(b)}`);
  const CORNER = [edge("back", "bottom"), edge("back", "right"), edge("bottom", "right")].join("&");
  const s = addSketch(insertShell(box(), BOX, ["face:feature-1/top"], 2).doc);
  const c = drawCircle(s.doc, s.id, [38, 28], 2);
  const pinned = pinNewPoints(s.doc, c.doc, s.id, [{ at: [38, 28], kind: "endpoint", feature: "feature-1", name: CORNER } as never]);
  const old = JSON.parse(JSON.stringify({ ...pinned, version: 31, nextId: pinned.nextId + 1 }));
  const sketch = old.sketches.at(-1);
  sketch.pins.push({ ...sketch.pins[0], point: `point-${pinned.nextId}` });
  const read = readDesignDocument(old);
  assert.deepEqual(read.sketches.at(-1)!.pins!.map((p) => p.point), [pinned.sketches.at(-1)!.pins![0].point]);
  assert.deepEqual(read.sketches.at(-1)!.points, pinned.sketches.at(-1)!.points);
  assert.deepEqual(reopened(read), read);
});
