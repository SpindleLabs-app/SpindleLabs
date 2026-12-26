// The ?demo tour's showpiece (Ben, 2026-12-10): a racing drone frame built through Design's real timeline, item by
// item, with the same document edits the tools make (sketches drawn by the sketch tools' own plans, extrudes, a
// circular Pattern, a Combine, a Chamfer, a Shell, a Move), and TestLab's study on it made with TestLab's own edits.
// Nothing here is drawn by hand: the edges the Chamfer takes and the faces the study holds and pushes are looked up on
// the body the real kernel builds, by where they are, and kept by the stable names the app gives them.
//
// `droneProject(kernel)` makes the project file the app ships (apps/fission/src/demo/drone.spindle, written by
// `scripts/demo-drone.ts`); test/demo-drone.test.ts checks the shipped file is exactly what this makes today, that
// every item builds, and that the tour's edit (four arms to six) rebuilds the whole frame.
// Node-only, like node-kernel.ts.

import { emptyProject, materialLibrary, projectFromJson, projectToJson, RepresentationRegistry, type BodyReference, type FaceReference, type KernelCalls, type StableId, type StressTestResult } from "@fission/core";
import { designWorkspace, registerDesign } from "@fission/design";
import { GEOMETRY_OWNER, isStress, readTestLab, simulateWorkspace, stressTestOf, studyFaces, studyOn } from "@fission/simulate";
import type { DesignDocument } from "../../../workspaces/design/src/document.ts";
import { insertPreset } from "../../../workspaces/design/src/document.ts";
import { freshDesign } from "../../../workspaces/design/src/start-fresh.ts";
import { addSketch, drawLine } from "../../../workspaces/design/src/sketch.ts";
import { drawPlan, shapePlan } from "../../../workspaces/design/src/sketch-shapes.ts";
import { extrudeSketch } from "../../../workspaces/design/src/extrude.ts";
import { insertPattern } from "../../../workspaces/design/src/pattern.ts";
import { insertCombine } from "../../../workspaces/design/src/combine.ts";
import { insertChamfer } from "../../../workspaces/design/src/chamfer.ts";
import { insertShell } from "../../../workspaces/design/src/shell.ts";
import { insertMove, NO_MOVE } from "../../../workspaces/design/src/move.ts";
import { renameItem } from "../../../workspaces/design/src/timeline-edits.ts";
import { PALETTE, setBodyColour } from "../../../workspaces/design/src/body-colour.ts";
import { BodyCache, rebuildTimeline } from "../../../workspaces/design/src/rebuild.ts";
import { designNames } from "../../../workspaces/design/src/boolean-names.ts";
import { namedBody } from "../../../workspaces/design/src/built-body.ts";
import { heldEdgeNames } from "../../../workspaces/design/src/design-edges.ts";
import { addLoad, addStudy, emptyTestLab, setLoad, setMaterial, toggleHeld, togglePushed, type TestLabData } from "../../../workspaces/simulate/src/study.ts";

/** The frame's sizes in mm (the tour's captions quote some of them). */
export const DRONE = {
  /** The centre plate: a regular octagon, its corners this far from the middle, this thick. */
  plateRadius: 34,
  thickness: 5,
  /** Each arm: from the middle out along the diagonal, this long and this wide. */
  armLength: 108,
  armWidth: 16,
  /** The motor pad at the arm's end: a 12-sided pad, its corners this far from its middle, standing this tall. */
  padAt: 112,
  padRadius: 15,
  padHeight: 8,
  /** The motor shaft's hexagonal hole through the pad. */
  shaftRadius: 4,
  /** The lightening pocket down the arm: a long diamond from `pocketFrom` to `pocketTo`, `pocketWidth` across. */
  pocketFrom: 40,
  pocketTo: 84,
  pocketWidth: 9,
  /** Arms the circular pattern makes (the tour edits this to 6). */
  arms: 4,
  /** The two battery-strap slots through the plate: this long, this wide, their middles this far either side. */
  slotLength: 36,
  slotWidth: 4,
  slotAt: 14,
  /** The canopy over the electronics: a box this size, its long top edges chamfered, hollowed to this wall, open below. */
  canopy: [44, 30, 16] as const,
  canopyChamfer: 6,
  canopyWall: 1.6,
} as const;

/** The timeline items' names, as the tour reads them, in build order. */
export const DRONE_NAMES = {
  plateSketch: "Plate sketch",
  plate: "Centre plate",
  armSketch: "Arm sketch",
  arm: "Arm",
  padSketch: "Pad sketch",
  pad: "Motor pad",
  shaftSketch: "Shaft sketch",
  shaft: "Shaft hole",
  pocketSketch: "Pocket sketch",
  pocket: "Lightening pocket",
  pattern: "Four arms",
  join: "Join arms to plate",
  frontSlotSketch: "Front strap sketch",
  frontSlot: "Front strap slot",
  backSlotSketch: "Back strap sketch",
  backSlot: "Back strap slot",
  canopy: "Canopy",
  chamfer: "Canopy chamfer",
  shell: "Hollow canopy",
  lift: "Seat canopy",
} as const;

const C45 = Math.SQRT1_2;
/** A point `t` along the 45° diagonal and `s` across it (anticlockwise), in the XY plane. */
const along = (t: number, s: number): [number, number] => [t * C45 - s * C45, t * C45 + s * C45];

/** A closed loop of lines through `pts`, the line tool's way: each line's start is the last one's end, the last ends on the first. */
function loop(doc: DesignDocument, sketch: string, pts: readonly [number, number][]): DesignDocument {
  let d = doc;
  const curves = () => d.sketches.find((s) => s.id === sketch)!.curves;
  let [first, last]: (string | undefined)[] = [];
  for (let i = 0; i < pts.length; i++) {
    d = drawLine(d, sketch, last ?? pts[i], i === pts.length - 1 ? first! : pts[i + 1]).doc;
    const line = curves().at(-1) as { start: string; end: string };
    first ??= line.start;
    last = line.end;
  }
  return d;
}

/** A regular polygon round `centre`, its corners `radius` away, as the Polygon tool draws it from two clicks. */
function polygon(doc: DesignDocument, sketch: string, centre: [number, number], radius: number, sides: number): DesignDocument {
  const plan = shapePlan("polygon", [centre, [centre[0] + radius, centre[1]]], sides);
  if ("note" in plan) throw new Error(plan.note);
  const d = drawPlan(doc, sketch, plan);
  if (d === null) throw new Error("the polygon tool refused the demo's polygon");
  return d;
}

/** The design with item `id` renamed, refused in words as the Rename box refuses. */
function named(doc: DesignDocument, id: string, name: string): DesignDocument {
  const r = renameItem(doc, id, name);
  if ("refused" in r) throw new Error(r.refused);
  return r.doc;
}

/** A sketch on XY with `draw` in it, then an extrude of it `distance` mm, both named; the extrude's id. */
function sketchAndExtrude(doc: DesignDocument, sketchName: string, name: string, distance: number, draw: (d: DesignDocument, sketch: string) => DesignDocument, choice: Parameters<typeof extrudeSketch>[5] = null): { doc: DesignDocument; id: string } {
  const s = addSketch(doc, "XY");
  let d = named(draw(s.doc, s.id), s.id, sketchName);
  const e = extrudeSketch(d, s.id, distance, false, undefined, choice);
  d = named(e.doc, e.id, name);
  return { doc: d, id: e.id };
}

/** The drone's two colours, the palette's own. */
export const DRONE_COLOURS = Object.fromEntries(PALETTE.filter((p) => p.name === "Silver" || p.name === "Orange").map((p) => [p.name, p.hex])) as Record<"Silver" | "Orange", string>;

/** The design document of the frame with `arms` arms (the shipped one has DRONE.arms). */
export function droneDesign(arms: number = DRONE.arms, chamferEdges: readonly string[] = []): { doc: DesignDocument; ids: Record<keyof typeof DRONE_NAMES, string> } {
  const D = DRONE;
  const ids = {} as Record<keyof typeof DRONE_NAMES, string>;
  let doc = freshDesign();
  let r = sketchAndExtrude(doc, DRONE_NAMES.plateSketch, DRONE_NAMES.plate, D.thickness, (d, s) => polygon(d, s, [0, 0], D.plateRadius, 8));
  doc = r.doc;
  ids.plate = r.id;
  const half = D.armWidth / 2;
  r = sketchAndExtrude(doc, DRONE_NAMES.armSketch, DRONE_NAMES.arm, D.thickness, (d, s) => loop(d, s, [along(0, -half), along(D.armLength, -half), along(D.armLength, half), along(0, half)]));
  doc = r.doc;
  ids.arm = r.id;
  const arm = `body:${ids.arm}`;
  const pad = along(D.padAt, 0);
  r = sketchAndExtrude(doc, DRONE_NAMES.padSketch, DRONE_NAMES.pad, D.padHeight, (d, s) => polygon(d, s, pad, D.padRadius, 12), { operation: "join", bodies: [arm] });
  doc = r.doc;
  ids.pad = r.id;
  r = sketchAndExtrude(doc, DRONE_NAMES.shaftSketch, DRONE_NAMES.shaft, D.padHeight, (d, s) => polygon(d, s, pad, D.shaftRadius, 6), { operation: "cut", bodies: [arm] });
  doc = r.doc;
  ids.shaft = r.id;
  const w = D.pocketWidth / 2;
  const mid = (D.pocketFrom + D.pocketTo) / 2;
  r = sketchAndExtrude(doc, DRONE_NAMES.pocketSketch, DRONE_NAMES.pocket, D.thickness, (d, s) => loop(d, s, [along(D.pocketFrom, 0), along(mid, -w), along(D.pocketTo, 0), along(mid, w)]), { operation: "cut", bodies: [arm] });
  doc = r.doc;
  ids.pocket = r.id;
  const p = insertPattern(doc, [arm], { kind: "circular", axis: "Z", centre: [0, 0, 0], count: arms, angle: 360, join: true });
  doc = named(p.doc, p.id, DRONE_NAMES.pattern);
  ids.pattern = p.id;
  const j = insertCombine(doc, `body:${ids.plate}`, [arm], "join");
  doc = named(j.doc, j.id, DRONE_NAMES.join);
  ids.join = j.id;
  const plate = `body:${ids.plate}`;
  const slot = (y: number) => (d: DesignDocument, s: string) => loop(d, s, [[-D.slotLength / 2, y - D.slotWidth / 2], [D.slotLength / 2, y - D.slotWidth / 2], [D.slotLength / 2, y + D.slotWidth / 2], [-D.slotLength / 2, y + D.slotWidth / 2]]);
  r = sketchAndExtrude(doc, DRONE_NAMES.frontSlotSketch, DRONE_NAMES.frontSlot, D.thickness, slot(-D.slotAt), { operation: "cut", bodies: [plate] });
  doc = r.doc;
  ids.frontSlot = r.id;
  r = sketchAndExtrude(doc, DRONE_NAMES.backSlotSketch, DRONE_NAMES.backSlot, D.thickness, slot(D.slotAt), { operation: "cut", bodies: [plate] });
  doc = r.doc;
  ids.backSlot = r.id;
  const [cw, cd, ch] = D.canopy;
  const box = insertPreset(doc, "box", cw, cd, ch);
  doc = named(box.doc, box.id, DRONE_NAMES.canopy);
  ids.canopy = box.id;
  if (chamferEdges.length > 0) {
    const c = insertChamfer(doc, `body:${ids.canopy}`, chamferEdges, { equal: D.canopyChamfer });
    doc = named(c.doc, c.id, DRONE_NAMES.chamfer);
    ids.chamfer = c.id;
    const s = insertShell(doc, `body:${ids.canopy}`, [`face:${ids.canopy}/bottom`], D.canopyWall);
    doc = named(s.doc, s.id, DRONE_NAMES.shell);
    ids.shell = s.id;
    const m = insertMove(doc, [`body:${ids.canopy}`], { ...NO_MOVE, x: -cw / 2, y: -cd / 2, z: D.thickness });
    doc = named(m.doc, m.id, DRONE_NAMES.lift);
    ids.lift = m.id;
  }
  // Colours (step 66b): a light grey frame, seen on a dark view and a light one (the arm too, seen alone while the tour's marker is before the Combine) and an orange canopy.
  for (const [id, colour] of [[ids.plate, "Silver"], [ids.arm, "Silver"], [ids.canopy, "Orange"]] as const) doc = setBodyColour(doc, `body:${id}`, DRONE_COLOURS[colour]);
  return { doc, ids };
}

/** Every item's result and every body's view, built on the real kernel; the cache is cleared after `use`. */
export async function withBuilt<T>(kernel: KernelCalls, doc: DesignDocument, use: (b: Awaited<ReturnType<typeof rebuildTimeline>>, cache: BodyCache) => Promise<T>): Promise<T> {
  const cache = new BodyCache(kernel);
  try {
    return await use(await rebuildTimeline(doc, cache, kernel), cache);
  } finally {
    await cache.clear();
  }
}

/** The held names (as the screen gives them) of the canopy box's two long top edges, the ones along y at x = 0 and x = width. */
async function canopyEdges(kernel: KernelCalls, doc: DesignDocument, canopy: string): Promise<string[]> {
  const [cw, , ch] = DRONE.canopy;
  return withBuilt(kernel, doc, async (build, cache) => {
    const ids = Object.keys(build.bodies);
    const list = await Promise.all(ids.map(async (k) => namedBody(k, build.bodies[k], await cache.view(build.bodies[k].handle), 0)));
    const names = designNames(list);
    const at = ids.indexOf(`body:${canopy}`);
    const view = list[at].view;
    const held = heldEdgeNames(names, at);
    return [0, cw].map((x) => {
      const on = (q: readonly number[]) => Math.abs(q[0] - x) < 1e-9 && Math.abs(q[2] - ch) < 1e-9;
      const edges = view.edge_vertices.flatMap(([a, b], e) => (on(view.vertex_points[a]) && on(view.vertex_points[b]) ? [e] : []));
      if (edges.length !== 1 || held[edges[0]] === null) throw new Error(`the canopy's top edge at x = ${x} was not found once with a name`);
      return held[edges[0]]!;
    });
  });
}

/** The whole frame's design, its chamfer's edges looked up on the canopy the kernel builds. */
export async function droneDocument(kernel: KernelCalls, arms: number = DRONE.arms): Promise<{ doc: DesignDocument; ids: Record<keyof typeof DRONE_NAMES, string> }> {
  const bare = droneDesign(arms);
  const edges = await canopyEdges(kernel, bare.doc, bare.ids.canopy);
  return droneDesign(arms, edges);
}

/** The tour's TestLab study, by its faces' stable names: the frame held by its strap slots' long walls, 4 N up on the first arm's motor pad (one small racing motor's full thrust, about 400 g), in PETG. */
export const DRONE_STUDY = { name: "Motor at full power", material: "petg", amount: 4, unit: "N" as const, direction: "up" as const };

/** A face of a lent body as its centre and its normal, from its display triangles. */
export function faceSpots(mesh: { positions: ArrayLike<number>; indices: ArrayLike<number>; triangle_faces: ArrayLike<number> }, faces: number): { centre: [number, number, number]; normal: [number, number, number]; area: number }[] {
  const out = Array.from({ length: faces }, () => ({ c: [0, 0, 0], n: [0, 0, 0], a: 0 }));
  for (let t = 0; t < mesh.triangle_faces.length; t++) {
    const f = out[mesh.triangle_faces[t]];
    const p = [0, 1, 2].map((k) => [0, 1, 2].map((j) => mesh.positions[3 * mesh.indices[3 * t + k] + j]));
    const u = [0, 1, 2].map((j) => p[1][j] - p[0][j]);
    const v = [0, 1, 2].map((j) => p[2][j] - p[0][j]);
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const a = Math.hypot(n[0], n[1], n[2]) / 2;
    for (let j = 0; j < 3; j++) {
      f.c[j] += (a * (p[0][j] + p[1][j] + p[2][j])) / 3;
      f.n[j] += n[j] / 2;
    }
    f.a += a;
  }
  return out.map((f) => {
    const len = Math.hypot(f.n[0], f.n[1], f.n[2]) || 1;
    return { centre: f.c.map((x) => x / (f.a || 1)) as [number, number, number], normal: f.n.map((x) => x / len) as [number, number, number], area: f.a };
  });
}

/** TestLab's data for the tour: one study made with TestLab's own edits, its faces picked from `faces` (the frame as lent). */
export function droneStudy(frame: BodyReference, faces: { refs: readonly (FaceReference | null)[]; labels: readonly string[]; spots: ReturnType<typeof faceSpots> }): TestLabData {
  const D = DRONE;
  const pick = (want: (s: (typeof faces.spots)[number]) => boolean, what: string) => {
    const at = faces.spots.flatMap((s, i) => (want(s) && faces.refs[i] !== null ? [i] : []));
    if (at.length === 0) throw new Error(`no face for ${what}`);
    return at.map((i) => ({ ref: faces.refs[i]!, label: faces.labels[i] }));
  };
  // The strap slots' long walls: square to y, their middles at |y| = slotAt ± slotWidth / 2, within the slot's length.
  const walls = pick((s) => Math.abs(Math.abs(s.normal[1]) - 1) < 1e-9 && Math.abs(s.centre[0]) < D.slotLength / 2 && [D.slotAt - D.slotWidth / 2, D.slotAt + D.slotWidth / 2].some((y) => Math.abs(Math.abs(s.centre[1]) - y) < 1e-6), "the strap slots' walls");
  if (walls.length !== 4) throw new Error(`expected the strap slots' 4 long walls, found ${walls.length}`);
  // The first arm's motor pad top: facing up at the pad's height, its middle on the 45° diagonal.
  const [px, py] = along(D.padAt, 0);
  const top = pick((s) => s.normal[2] > 1 - 1e-9 && Math.abs(s.centre[2] - D.padHeight) < 1e-9 && Math.hypot(s.centre[0] - px, s.centre[1] - py) < D.padRadius, "the first motor pad's top");
  if (top.length !== 1) throw new Error(`expected one motor pad top on the first arm, found ${top.length}`);
  let { data, study } = addStudy(emptyTestLab(), { ref: frame, label: "Body 1" });
  data = setMaterial(data, study.id, DRONE_STUDY.material);
  for (const f of walls) data = toggleHeld(data, study.id, study.fixtures[0].id, f);
  const l = addLoad(data, study.id);
  data = togglePushed(l.data, study.id, l.load.id, top[0]);
  const set = setLoad(data, study.id, l.load.id, { amount: DRONE_STUDY.amount, unit: DRONE_STUDY.unit, direction: DRONE_STUDY.direction });
  if ("refused" in set) throw new Error(set.refused);
  return { ...set.data, studies: set.data.studies.map((s) => (s.id === study.id ? { ...s, name: DRONE_STUDY.name } : s)) };
}

/** The frame's body reference (the centre plate's, which the Combine keeps). */
export const droneFrame = (ids: { plate: string }): BodyReference => ({ kind: "body", id: `body:${ids.plate}` as StableId });

/** The project file the app ships: the drone's design and its TestLab study, Design's item marker at the end. */
export async function droneProject(kernel: KernelCalls, lend: (project: string, frame: BodyReference) => Promise<{ refs: (FaceReference | null)[]; labels: string[]; spots: ReturnType<typeof faceSpots> }>): Promise<string> {
  const { doc, ids } = await droneDocument(kernel);
  const project = emptyProject("Racing drone frame");
  const designOnly = projectToJson({ ...project, workspaces: { ...project.workspaces, design: doc } });
  const frame = droneFrame(ids);
  const faces = await lend(designOnly, frame);
  const simulate = droneStudy(frame, faces);
  return projectToJson({ ...project, workspaces: { ...project.workspaces, design: doc, simulate } });
}

/** The frame lent by Design's own lender in `projectJson` (as TestLab's Run gets it): its faces' stable names, words and spots. */
export async function lendFrame(kernel: KernelCalls, projectJson: string, frame: BodyReference): Promise<{ refs: (FaceReference | null)[]; labels: string[]; spots: ReturnType<typeof faceSpots> }> {
  const project = projectFromJson(projectJson, [designWorkspace, simulateWorkspace]);
  const registry = new RepresentationRegistry();
  registerDesign(registry, kernel);
  return registry.withBody(GEOMETRY_OWNER, project, frame, [], async (lent) => ({ refs: [...lent.faces.faces], labels: [...lent.faces.labels], spots: faceSpots(lent.faces.mesh, lent.faces.faces.length) }));
}

/** The tour's study run on the real kernel exactly as TestLab's Run makes the test (`stressTestOf`), headless. */
export async function runDroneStudy(kernel: KernelCalls, projectJson: string): Promise<StressTestResult> {
  const project = projectFromJson(projectJson, [designWorkspace, simulateWorkspace]);
  const study = readTestLab(project.workspaces.simulate).studies[0];
  if (!isStress(study) || study.body === null || study.material === null) throw new Error("the demo's study is not a stress study on a body with a material");
  const material = materialLibrary().get(study.material)!.mechanical!;
  const registry = new RepresentationRegistry();
  registerDesign(registry, kernel);
  return registry.withBody(GEOMETRY_OWNER, project, study.body.ref, studyFaces(study).map((f) => f.ref), async (lent) => {
    const sent = stressTestOf(study, studyOn(study, lent.faces), material);
    if ("refused" in sent) throw new Error(sent.refused);
    return kernel.call("stress_test", lent.handle, sent);
  });
}
