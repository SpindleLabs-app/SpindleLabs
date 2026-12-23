// Bugs planted in what makes parts follow a size change, one at a time, each of which `followChecks` must catch by the check
// recorded for it: the dimension from a body (body-dimension.ts), its own points (helper-points.ts), typed sizes kept
// (typed-sizes.ts) and level drawn sides (constraints.ts `levelKind`). Each plant is a text edit of the real source, loaded from
// a copy in a temporary folder whose other imports point back at src/, so src/ is never touched.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { nodeKernel } from "../../../packages/testing/src/node-kernel.ts";
import type { SketchXY } from "@fission/core";
import type * as Body from "../src/body-dimension.ts";
import type * as Constraints from "../src/constraints.ts";
import type * as Helpers from "../src/helper-points.ts";
import type * as Typed from "../src/typed-sizes.ts";
import { squaredRectangle } from "../src/constraints.ts";
import { partDocument, type DesignDocument, type Sketch } from "../src/document.ts";
import type { EdgeTarget } from "../src/face-edges.ts";
import { drawnFrame, facePlane } from "../src/face-sketch.ts";
import { deleteConstraint } from "../src/constraints.ts";
import { addFaceSketch, drawCircle, drawRectangle } from "../src/sketch.ts";
import { startTool } from "../src/sketch-tool.ts";
import type { EdgeCurve } from "../src/snap.ts";

const kernel = nodeKernel();
type Modules = { body: typeof Body; constraints: typeof Constraints; helpers: typeof Helpers; typed: typeof Typed };
const FILES = { body: "body-dimension.ts", constraints: "constraints.ts", helpers: "helper-points.ts", typed: "typed-sizes.ts" } as const;

interface Plant {
  name: string;
  file: keyof typeof FILES;
  find: string;
  replace: string;
  caught: string;
}
const PLANTS: Plant[] = [
  { name: "edge-measured-along-itself", file: "body", find: '{ across: kind === "vertical", up: kind === "horizontal" }', replace: '{ across: kind === "horizontal", up: kind === "vertical" }', caught: "edge" },
  { name: "corner-takes-the-first-in-reach", file: "body", find: 't.kind !== "midpoint" && d <= reach && d < nearest', replace: 't.kind !== "midpoint" && d <= reach && best === null', caught: "pick" },
  { name: "edge-wins-over-its-corner", file: "body", find: "  if (best !== null) return best;\n", replace: "", caught: "pick" },
  { name: "foot-on-the-wrong-side", file: "body", find: "[own.x, t.y] : [t.x, own.y]", replace: "[t.x, own.y] : [own.x, t.y]", caught: "edge" },
  { name: "up-forgotten", file: "body", find: 'for (const axis of ["across", "up"] as const)', replace: 'for (const axis of ["across"] as const)', caught: "corner" },
  { name: "corner-not-followed", file: "body", find: "doc = pinNewPoints(doc, drawn.doc, sketchId, [d.from.target]);", replace: "doc = drawn.doc;", caught: "edge" },
  { name: "feet-counted", file: "helpers", find: "k.size === 3", replace: "k.size === 4", caught: "helpers" },
  { name: "follower-left-behind", file: "helpers", find: 'for (const kind of ["feet", "anchors"] as const)', replace: 'for (const kind of ["feet"] as const)', caught: "helpers" },
  { name: "height-kept-as-width", file: "typed", find: '[locks.height, "vertical"]', replace: '[locks.height, "horizontal"]', caught: "typed" },
  { name: "typed-size-kept-though-not-drawn", file: "constraints", find: "Math.hypot(p.x - sketch.points[k].x, p.y - sketch.points[k].y) > HELD_STILL", replace: "false", caught: "typed" },
  { name: "level-to-the-last-bit", file: "constraints", find: "Math.abs(a.x - b.x) <= LEVEL_ROUNDING", replace: "a.x === b.x", caught: "level" },
  { name: "level-to-a-slope", file: "constraints", find: "export const LEVEL_ROUNDING = 1e-9;", replace: "export const LEVEL_ROUNDING = 1e-3;", caught: "level" },
];

/** The four files with `plant` made in its own (or none), from copies in `dir` that import each other. */
async function planted(plant: Plant | null, dir: string): Promise<Modules> {
  const name = (key: keyof typeof FILES) => `${plant?.name ?? "none"}-${FILES[key]}`;
  const keys = Object.keys(FILES) as (keyof typeof FILES)[];
  for (const key of keys) {
    const source = new URL(`../src/${FILES[key]}`, import.meta.url);
    let text = readFileSync(source, "utf8");
    if (plant?.file === key) {
      const at = text.indexOf(plant.find);
      assert.ok(at >= 0 && text.indexOf(plant.find, at + 1) < 0, `${plant.name}: the text to replace must be in ${FILES[key]} exactly once: ${plant.find}`);
      text = text.slice(0, at) + plant.replace + text.slice(at + plant.find.length);
    }
    text = text.replace(/from "\.\/([^"]+)"/g, (_, g: string) => {
      const copy = keys.find((k) => FILES[k] === g);
      return `from "${copy ? pathToFileURL(join(dir, name(copy))).href : new URL(g, source).href}"`;
    });
    writeFileSync(join(dir, name(key)), text);
  }
  const load = (key: keyof typeof FILES) => import(pathToFileURL(join(dir, name(key))).href);
  return { body: await load("body"), constraints: await load("constraints"), helpers: await load("helpers"), typed: await load("typed") };
}

const CORNERS: EdgeTarget[] = ([[[0, 0], "front+left&front+top&left+top"], [[40, 0], "front+right&front+top&right+top"], [[40, 30], "back+right&back+top&right+top"]] as [SketchXY, string][]).map(([at, name]) => ({ at, kind: "endpoint", name, feature: "feature-1" }));
const RIGHT: EdgeTarget = { at: [40, 15], kind: "midpoint", name: "right+top", feature: "feature-1" };
const EDGE: EdgeCurve = { kind: "line", a: [40, 0], b: [40, 30] };
const sketchOf = (doc: DesignDocument, id: string): Sketch => doc.sketches.find((s) => s.id === id)!;

/** The first check that fails, as "name: why", or null when all pass. */
async function followChecks(m: Modules): Promise<string | null> {
  const s = addFaceSketch(partDocument("box", 40, 30, 20), { plane: facePlane("feature-1", "top"), feature: "feature-1" }, drawnFrame([0, 0, 1], [20, 15, 20]));
  const { id } = s;
  // level: rounding is level, a micrometre over 20 mm is a slope.
  if (m.constraints.levelKind({ x: -13.000000000000009, y: 0 }, { x: -13, y: 20 }) !== "vertical") return "level: rounding is taken for a slope";
  if (m.constraints.levelKind({ x: 0, y: 0 }, { x: 5e-4, y: 20 }) !== null) return "level: a slope is taken for upright";
  // pick: (40.2, 1) is 1.02 from the corner (40, 0) and 0.2 from the edge: the corner. Of two corners in reach, the nearer.
  const pick = (at: SketchXY, reach: number) => m.body.bodyPickAt([...CORNERS, RIGHT], [EDGE], at, reach);
  if (pick([40.2, 1], 2)?.target.name !== CORNERS[1].name) return "pick: the corner in reach is not taken";
  if (pick([39, 28], 100)?.target.name !== CORNERS[2].name) return "pick: not the nearest corner";
  const doc = drawCircle(s.doc, id, [30, 20], 3).doc;
  const centre = sketchOf(doc, id).points[0].id;
  const at = (d: DesignDocument) => sketchOf(d, id).points.find((p) => p.id === centre)!;
  const sized = async (from: Body.BodyPick, sizes: { across?: number; up?: number }) => {
    const d = m.body.bodyDimension(sketchOf(doc, id), { point: centre }, from);
    if ("refused" in d) return d.refused;
    if ((d.across === undefined) !== (sizes.across === undefined) || (d.up === undefined) !== (sizes.up === undefined)) return "the wrong sizes are asked for";
    const got = await m.body.addBodyDimension(kernel, doc, id, { ...d, ...sizes });
    return "doc" in got ? got.doc : got.refused;
  };
  const is = (d: DesignDocument, x: number, y: number) => Math.hypot(at(d).x - x, at(d).y - y) <= 1e-5;
  // edge: 7 from the right edge is x = 40 - 7 = 33, the height left at 20, and one point of the sketch follows the body.
  const edge = await sized(pick([40, 9], 2)!, { across: 7 });
  if (typeof edge === "string") return `edge: ${edge}`;
  if (!is(edge, 33, 20) || sketchOf(edge, id).pins?.length !== 1) return "edge: 7 from the edge isn't";
  // corner: 7 across and 5 up from (40, 30) is (33, 25).
  const corner = await sized(pick([40, 30], 2)!, { across: 7, up: 5 });
  if (typeof corner === "string") return `corner: ${corner}`;
  if (!is(corner, 33, 25)) return "corner: 7 across and 5 up isn't";
  // helpers: one foot and one follower, and with both sizes deleted neither is left.
  const { feet, anchors } = m.helpers.helperPoints(sketchOf(corner, id));
  if (feet.size !== 1 || anchors.size !== 1) return "helpers: not known as the dimension's own";
  const bare = sketchOf(corner, id).constraints.filter((c) => c.kind === "distance").reduce((d, c) => deleteConstraint(d, id, c.id), corner);
  if (sketchOf(m.helpers.withoutLooseHelpers(corner, bare, id), id).points.length !== 1) return "helpers: left behind";
  // typed: 25 by 10 typed is both, on a rectangle that is 25 by 10; 26 on it is neither kept nor forced.
  const made = drawRectangle(s.doc, id, [5, 5], [30, 15]);
  const after = squaredRectangle(made.doc, id, made.ids);
  const values = async (width: number) => sketchOf(await m.typed.keepTyped(kernel, s.doc, after, startTool("rectangle", id), { width, height: 10 }), id).constraints.flatMap((c) => (c.kind === "distance" ? [c.value] : [])).join();
  if ((await values(25)) !== "25,10") return "typed: 25 by 10 isn't kept";
  if ((await values(26)) !== "10") return "typed: a width the rectangle hasn't was kept";
  return null;
}

test("every bug planted in the following of size changes is caught by its check, and the real code passes them all", async () => {
  const dir = mkdtempSync(join(tmpdir(), "parts-follow-"));
  try {
    assert.equal(await followChecks(await planted(null, dir)), null);
    for (const plant of PLANTS) {
      let got: string | null;
      try {
        got = await followChecks(await planted(plant, dir));
      } catch (e) {
        got = `${plant.caught}: threw ${e instanceof Error ? e.message : String(e)}`;
      }
      assert.ok(got?.startsWith(`${plant.caught}:`), `${plant.name}: ${got ?? "not caught"}`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
