// One design for each kind of timeline item, for the tests that walk every
// kind through every list that goes by kinds (every-item-kind.test.ts,
// bug-reports #69: a list that forgot Shell left a body out of the file to
// print). A new kind of item gets a line in KINDS; the test fails until it does.
import { readFileSync } from "node:fs";
import { nodeKernel } from "../../../packages/testing/src/node-kernel.ts";
import { failedIds } from "../src/browser.ts";
import { heldEdgeNames } from "../src/design-edges.ts";
import { designNames } from "../src/boolean-names.ts";
import { namedBody } from "../src/built-body.ts";
import { insertChamfer } from "../src/chamfer.ts";
import { insertCombine } from "../src/combine.ts";
import { insertConstruct } from "../src/construct.ts";
import { insertPreset, numberPieces, partDocument, type DesignDocument } from "../src/document.ts";
import { insertDuplicates } from "../src/duplicate.ts";
import { extrudeSketch } from "../src/extrude.ts";
import { insertMove, NO_MOVE, type MoveValues } from "../src/move.ts";
import { insertPattern, type PatternValues } from "../src/pattern.ts";
import { BodyCache, builtPieceFaces, builtPieceSources, rebuildTimeline } from "../src/rebuild.ts";
import { joinBodies, shownBodies } from "../src/scene.ts";
import { insertShell } from "../src/shell.ts";
import { addConstructSketch, addSketch, drawRectangle } from "../src/sketch.ts";

export type Doc = DesignDocument;
export type P3 = readonly number[];

export const kernel = nodeKernel();
/** Box 1's body in every design below. */
export const A = "body:feature-1";
const same = (a: number, b: number) => Math.abs(a - b) < 1e-6;

/** `doc` built once: each body's volume and view by id, the rows' failed marks, the scene and what failed. */
export async function look(doc: Doc) {
  const cache = new BodyCache(kernel);
  try {
    const build = await rebuildTimeline(doc, cache, kernel);
    const scene = joinBodies(await shownBodies(doc, build, cache), build);
    const ids = Object.keys(build.bodies);
    const list = await Promise.all(ids.map(async (k) => namedBody(k, build.bodies[k], await cache.view(build.bodies[k].handle), 0)));
    return { build, scene, ids, list, volume: list.reduce((a, b) => a + b.view.volume, 0), failed: failedIds(doc, build.results, new Set(ids)), refused: Object.values(build.results).flatMap((r) => (r.status === "failed" ? [r.message] : [])) };
  } finally {
    await cache.close();
  }
}

/** `doc` with the pieces its rebuild makes numbered, as the app records it. */
export async function numbered(doc: Doc): Promise<Doc> {
  const { build, ids } = await look(doc);
  return numberPieces(doc, ids, builtPieceFaces(build), builtPieceSources(build));
}

/** The held name of the one edge of `body` whose two ends are both `on`. */
export async function edgeWhere(doc: Doc, body: string, on: (p: P3) => boolean): Promise<string> {
  const { list, ids } = await look(doc);
  const at = ids.indexOf(body);
  const v = list[at].view;
  const hits = v.edge_vertices.flatMap((ends, i) => (ends !== null && ends.every((e) => on(v.vertex_points[e])) ? [i] : []));
  if (hits.length !== 1) throw new Error(`${hits.length} edges there, not one`);
  return heldEdgeNames(designNames(list), at)[hits[0]]!;
}

/** The shown name of the face of `body` facing `n`. */
export async function faceFacing(doc: Doc, body: string, n: P3): Promise<string> {
  const { list, ids } = await look(doc);
  const nb = list[ids.indexOf(body)];
  const hits = nb.view.face_normals.flatMap((m, i) => (m != null && m.every((x, k) => same(x, n[k])) ? [i] : []));
  if (hits.length !== 1) throw new Error(`${hits.length} faces facing ${n}, not one`);
  return nb.faces[hits[0]].names[0];
}

export const UP: P3 = [0, 0, 1];
export const DOWN: P3 = [0, 0, -1];
/** Box 1: the 10 mm cube, x, y and z 0..10. */
export const cube = (): Doc => partDocument("box", 10, 10, 10);
export const moved = (d: Doc, body: string, by: Partial<MoveValues>): Doc => insertMove(d, [body], { ...NO_MOVE, ...by }).doc;
export const row = (o: Partial<PatternValues> = {}): PatternValues => ({ kind: "linear", direction: "X", spacing: 15, count: 2, join: false, ...o }) as PatternValues;

type XY = [number, number];
/** An extrude of the rectangle a..c on XY, h up: a new body, or with an operation on Box 1. */
function pad(d: Doc, a: XY, c: XY, h: number, operation?: "join" | "cut" | "intersect"): Doc {
  const s = addSketch(d, "XY");
  return extrudeSketch(drawRectangle(s.doc, s.id, a, c).doc, s.id, h, false, undefined, operation === undefined ? null : { operation, bodies: [A] }).doc;
}
/** Box 2, w × d × h with its corner at `at`. */
function second(d: Doc, w: number, dd: number, h: number, at: P3): { doc: Doc; body: string } {
  const t = insertPreset(d, "box", w, dd, h);
  const body = `body:${t.id}`;
  return { doc: moved(t.doc, body, { x: at[0], y: at[1], z: at[2] }), body };
}
const chamfered = async (): Promise<Doc> => insertChamfer(cube(), A, [await edgeWhere(cube(), A, (p) => same(p[1], 0) && same(p[2], 10))], { equal: 2 }).doc;
const shelled = async (): Promise<Doc> => insertShell(cube(), A, [await faceFacing(cube(), A, UP)], 1).doc;
/** The cube with a 4 × 4 hole up its middle, hollowed with 1 mm walls and both ends open: two square tubes, one in the other. */
async function shellInTwo(): Promise<Doc> {
  const t = second(cube(), 4, 4, 12, [3, 3, -1]);
  const d = insertCombine(t.doc, A, [t.body], "cut").doc;
  return insertShell(d, A, [await faceFacing(d, A, UP), await faceFacing(d, A, DOWN)], 1).doc;
}

/**
 * Each kind's design, the item types it holds beyond the Box, and by hand
 * its bodies and their volume together, in mm³.
 */
export const KINDS: Record<string, { type: string; make: () => Promise<Doc>; bodies: number; volume: number }> = {
  box: { type: "box", make: async () => cube(), bodies: 1, volume: 1000 },
  // Box 1 beside a cylinder and a ball, each 2 across: 1000 + π·1²·10 and + 4/3·π·1³.
  cylinder: { type: "cylinder", make: async () => { const t = insertPreset(cube(), "cylinder", 2, 2, 10); return moved(t.doc, `body:${t.id}`, { x: 20 }); }, bodies: 2, volume: 1000 + 10 * Math.PI },
  sphere: { type: "sphere", make: async () => { const t = insertPreset(cube(), "sphere", 2, 2, 2); return moved(t.doc, `body:${t.id}`, { x: 20 }); }, bodies: 2, volume: 1000 + (4 / 3) * Math.PI },
  // A second 10 mm cube, 10 mm away.
  "extrude, new body": { type: "extrude", make: async () => pad(cube(), [20, 0], [30, 10], 10), bodies: 2, volume: 2000 },
  // A 10 mm cube half inside: 1000 + 500.
  "extrude join": { type: "extrude", make: async () => pad(cube(), [5, 0], [15, 10], 10, "join"), bodies: 1, volume: 1500 },
  "extrude join apart": { type: "extrude", make: async () => pad(cube(), [30, 0], [40, 10], 10, "join"), bodies: 2, volume: 2000 },
  // x 4..6 gone: two pieces 4 × 10 × 10.
  "extrude cut in two": { type: "extrude", make: async () => pad(cube(), [4, -1], [6, 11], 20, "cut"), bodies: 2, volume: 800 },
  "extrude intersect": { type: "extrude", make: async () => pad(cube(), [8, -1], [12, 11], 20, "intersect"), bodies: 1, volume: 200 },
  move: { type: "move", make: async () => moved(cube(), A, { x: 1 }), bodies: 1, volume: 1000 },
  duplicate: { type: "duplicate", make: async () => { const d = insertDuplicates(cube(), [A]); return moved(d.doc, `body:${d.ids[0]}`, { x: 20 }); }, bodies: 2, volume: 2000 },
  mirror: { type: "duplicate", make: async () => insertDuplicates(cube(), [A], "YZ").doc, bodies: 2, volume: 2000 },
  "combine join": { type: "combine", make: async () => { const t = second(cube(), 10, 10, 10, [5, 0, 0]); return insertCombine(t.doc, A, [t.body], "join").doc; }, bodies: 1, volume: 1500 },
  "combine cut in two": { type: "combine", make: async () => { const t = second(cube(), 2, 12, 12, [4, -1, -1]); return insertCombine(t.doc, A, [t.body], "cut").doc; }, bodies: 2, volume: 800 },
  // The edge taken off is a triangle 2 by 2, 10 long: 1000 − 20.
  chamfer: { type: "chamfer", make: chamfered, bodies: 1, volume: 980 },
  // Hollow 8 × 8 × 9: 1000 − 576.
  shell: { type: "shell", make: shelled, bodies: 1, volume: 424 },
  // The outer tube 10² − 8² = 36, the inner 6² − 4² = 20, both 10 high.
  "shell in two": { type: "shell", make: shellInTwo, bodies: 2, volume: 560 },
  pattern: { type: "pattern", make: async () => insertPattern(cube(), [A], row()).doc, bodies: 2, volume: 2000 },
  // 5 mm apart, so half of each copy is new: 1000 + 500.
  "pattern join": { type: "pattern", make: async () => insertPattern(cube(), [A], row({ spacing: 5, join: true })).doc, bodies: 1, volume: 1500 },
  "pattern join apart": { type: "pattern", make: async () => insertPattern(cube(), [A], row({ join: true })).doc, bodies: 2, volume: 2000 },
  "sketch on a construction plane": {
    type: "construct",
    make: async () => {
      const c = insertConstruct(cube(), "offset_plane", { plane: "XY" }, 30, { kind: "plane", point: [0, 0, 30], normal: [0, 0, 1], near: [0, 0, 30] });
      const s = addConstructSketch(c.doc, c.id);
      return extrudeSketch(drawRectangle(s.doc, s.id, [0, 0], [10, 10]).doc, s.id, 10).doc;
    },
    bodies: 2,
    volume: 2000,
  },
};

/** The design for `kind` with its pieces numbered, and a last 10 mm cube 100 mm away (its body, `far`), so its volume is `KINDS[kind].volume` + 1000. */
export async function designOf(kind: string): Promise<{ doc: Doc; far: string }> {
  const d = await numbered(await KINDS[kind].make());
  const t = insertPreset(d, "box", 10, 10, 10);
  const far = `body:${t.id}`;
  return { doc: moved(t.doc, far, { x: 100 }), far };
}

/** The item types document.ts names a predicate for (`isShellItem = … intent.type === "shell"`), so a kind added there is asked for here. */
export function typesInTheDocument(): string[] {
  const text = readFileSync(new URL("../src/document.ts", import.meta.url), "utf8");
  return [...text.matchAll(/^export const is\w+ = \(f: Feature\) => f\.intent\.type === "(\w+)"/gm)].map((m) => m[1]);
}
