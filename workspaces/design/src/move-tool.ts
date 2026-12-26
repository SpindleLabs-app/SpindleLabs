// The Move tool (step 35e2b): what the Move panel (move-panel.ts) needs
// worked out, as pure functions workspace.ts drives. Which bodies a
// selection picks (a face or an edge picks its body, as Fusion's Move picks
// bodies), the pivot it starts at (the centre of the box round the picked
// bodies, Fusion's default), the boxes read as numbers, the preview (the
// shown mesh with the picked bodies turned and shifted as the Move will do
// it, so typing moves them at once with no kernel call), and the kernel's
// refusal before OK records anything. A Move's own document changes are
// move.ts.

import type { BodySpec, DisplayMesh, Feature, GeometryReference, KernelCalls, MoveHandle, StlFile } from "@fission/core";
import { actsOnBodies, bodyIdOf, bodyItem, constructOf, isDuplicateItem, isMoveItem, isOperationExtrude, isSketchExtrude, kernelHeld, MOVE_PARAMS, type DesignDocument, type SketchPlane } from "./document.ts";
import { mirrorOf, type MirrorPlane } from "./duplicate.ts";
import { constructPlaneItem } from "./construct-data.ts";
import { featureSpec } from "./extrude.ts";
import { endIsFound } from "./extrude-end.ts";
import { factorOf, madeAfter, movedBodies, moveValues, type MoveBox, type MoveValues } from "./move.ts";
import { BodyCache, rebuildTimeline } from "./rebuild.ts";
import { bodyOf, type Scene } from "./scene.ts";
import { itemName } from "./timeline-edits.ts";
import { namesOf } from "./timeline-preview.ts";

type Point = [number, number, number];
type Box3 = readonly [readonly [number, number, number], readonly [number, number, number]];

/** The body ids (35eb) of the bodies `items` pick on `scene`, in the scene's order, each once: a body, or the body a face or edge is on. */
export function pickedBodies(items: readonly GeometryReference[], scene: Scene | null): string[] {
  if (scene === null) return [];
  const picked = new Set<number>();
  for (const item of items) {
    const b = bodyOf(scene, item);
    if (b >= 0) picked.add(b);
  }
  return [...picked].sort((a, b) => a - b).map((b) => scene.bodies[b].body);
}

/** The centre of the smallest box round every one of `boxes` (mm): where a new Move turns about. The origin when there are none. */
export function boxCentre(boxes: readonly Box3[]): Point {
  if (boxes.length === 0) return [0, 0, 0];
  const low = [0, 1, 2].map((k) => Math.min(...boxes.map((b) => b[0][k])));
  const high = [0, 1, 2].map((k) => Math.max(...boxes.map((b) => b[1][k])));
  return [0, 1, 2].map((k) => (low[k] + high[k]) / 2) as Point;
}

/** The pivot a Move of `bodies` (body ids) starts at on `scene`: the centre of the box round them (each body's exact bounds, BodyView). */
export function startPivot(bodies: readonly string[], scene: Scene | null): Point {
  const boxes = (scene?.bodies ?? []).filter((b) => bodies.includes(b.body)).map((b) => b.view.bounds);
  return boxCentre(boxes);
}

/**
 * Where each of `bodies` (body ids) was just before Move `id`, for an
 * edited Move's Centre of the bodies (hunt 11-01: the scene's bounds had
 * this Move and every later one in them, so the pivot was where the bodies
 * ended up and OK put them somewhere else): the body as the first built
 * Move from `id` on that moves it holds it (a built Move holds its bodies
 * as they were before it, rebuild.ts `moveBodies`, in its own order), else
 * `null`, nothing from there on moves it, so the scene shows it as it was.
 */
export function heldBefore<H>(doc: DesignDocument, results: Readonly<Record<string, { status: string; holds?: readonly H[] }>>, id: string, bodies: readonly string[]): (H | null)[] {
  const features = doc.timeline.features;
  const at = features.findIndex((f) => f.id === id);
  const moves = at < 0 ? [] : features.slice(at).filter((f) => isMoveItem(f) && results[f.id]?.status === "built");
  return bodies.map((body) => {
    for (const m of moves) {
      const n = movedBodies(m).indexOf(body);
      const held = results[m.id].holds?.[n];
      if (n >= 0 && held !== undefined) return held;
    }
    return null;
  });
}

const DEGREES = Math.PI / 180;

/** `q` (relative to the pivot) turned `deg` degrees about axis `k`, counter-clockwise looking down it: about X y goes towards z, about Y z towards x, about Z x towards y. */
function turned(q: number[], k: 0 | 1 | 2, deg: number) {
  if (deg === 0) return;
  const [i, j] = k === 0 ? [1, 2] : k === 1 ? [2, 0] : [0, 1];
  // Whole turns off first, as moveMotions does (move.ts), so a huge angle previews where it builds.
  const r = (deg % 360) * DEGREES;
  const c = Math.cos(r);
  const s = Math.sin(r);
  const [a, b] = [q[i], q[j]];
  q[i] = c * a - s * b;
  q[j] = s * a + c * b;
}

/**
 * `p` turned and shifted as a Move of `v` turns and shifts a body
 * (moveMotions, rebuild.ts): about the line through the pivot along X, then
 * Y, then Z, each counter-clockwise looking down its axis, then (Scale,
 * step 35e2) sized by its factor about the pivot, then shifted. With
 * `vector` a direction (a normal) is only turned: a scale above 0 sizes
 * every way alike, so it turns no direction.
 */
export function movedPoint(p: readonly number[], v: MoveValues, vector = false): Point {
  const pivot = vector ? [0, 0, 0] : [v.pivotX, v.pivotY, v.pivotZ];
  const q = [p[0] - pivot[0], p[1] - pivot[1], p[2] - pivot[2]];
  turned(q, 0, v.turnX);
  turned(q, 1, v.turnY);
  turned(q, 2, v.turnZ);
  if (vector) return q as Point;
  const f = factorOf(v);
  return [f * q[0] + pivot[0] + v.x, f * q[1] + pivot[1] + v.y, f * q[2] + pivot[2] + v.z];
}

/** `p` put back where it was before a Move of `v` (movedPoint undone): shifted back, sized back about the pivot, then turned back about Z, Y, then X. */
export function unmovedPoint(p: readonly number[], v: MoveValues, vector = false): Point {
  const pivot = vector ? [0, 0, 0] : [v.pivotX, v.pivotY, v.pivotZ];
  const shift = vector ? [0, 0, 0] : [v.x, v.y, v.z];
  const f = vector ? 1 : factorOf(v);
  const q = [0, 1, 2].map((k) => (p[k] - shift[k] - pivot[k]) / f);
  turned(q, 2, -v.turnZ);
  turned(q, 1, -v.turnY);
  turned(q, 0, -v.turnX);
  return [q[0] + pivot[0], q[1] + pivot[1], q[2] + pivot[2]];
}

/** What a body's points go through on the way to the preview: point or direction in, moved point or turned direction out. */
export type PointMap = (p: readonly number[], vector: boolean) => Point;

/**
 * `scene`'s joined mesh with each body `map` gives a PointMap for (by
 * body id, 35eb) moved by it (its points and edge lines moved, its normals
 * turned) and every other body as it is. The lists keep their lengths and
 * numbering, so the selection's highlight still lands on the same faces.
 */
export function mappedMesh(scene: Scene, map: (body: string) => PointMap | null): DisplayMesh {
  const positions = [...scene.mesh.positions];
  const normals = [...scene.mesh.normals];
  const lines = [...scene.mesh.edge_lines];
  /** The points from `from` to `to` (numbers, three to a point) in `list` moved by `f`; directions only turned. */
  const move = (f: PointMap, list: number[], from: number, to: number, vector = false) => {
    for (let n = from; n < to; n += 3) {
      const p = f(list.slice(n, n + 3), vector);
      for (let k = 0; k < 3; k++) list[n + k] = p[k];
    }
  };
  let point = 0;
  let line = 0;
  for (const b of scene.bodies) {
    const points = b.view.mesh.positions.length;
    const ends = b.view.mesh.edge_lines.length;
    const f = map(b.body);
    if (f) {
      move(f, positions, point, point + points);
      move(f, normals, point, point + points, true);
      move(f, lines, line, line + ends);
    }
    point += points;
    line += ends;
  }
  return { ...scene.mesh, positions, normals, edge_lines: lines };
}

/** Whether a Move of `v` neither shifts nor turns. */
// A factor counts too: a Scale shifts and turns nothing (found adding its slider, 11-11: its preview never showed).
const still = (v: MoveValues) => factorOf(v) === 1 && MOVE_PARAMS.every((k) => k.startsWith("pivot") || v[k] === 0);

/**
 * The preview: `scene`'s joined mesh with the bodies `moving` (body ids)
 * turned and shifted by `v` and every other body as it is. A Move that
 * neither shifts nor turns gives the mesh itself.
 */
export function movedMesh(scene: Scene, moving: readonly string[], v: MoveValues): DisplayMesh {
  if (still(v)) return scene.mesh;
  return mappedMesh(scene, (body) => (moving.includes(body) ? (p, vector) => movedPoint(p, v, vector) : null));
}

/** The axis each origin plane doesn't hold: the one a Mirror across it negates. */
const MIRROR_AXIS: Record<SketchPlane, number> = { XY: 2, XZ: 1, YZ: 0 };

/** `p` mirrored across origin plane `plane` as a Mirror body's copy is (duplicate.ts `mirrorMotion`): the axis the plane doesn't hold negated; a direction (a normal) alike, the plane being through the origin. */
export function mirroredPoint(p: readonly number[], plane: SketchPlane): Point {
  const q: Point = [p[0], p[1], p[2]];
  q[MIRROR_AXIS[plane]] = -q[MIRROR_AXIS[plane]];
  return q;
}

/**
 * `p` mirrored across `plane` as a Mirror body's copy is: an origin plane
 * by `mirroredPoint`; a construction plane (59a3) by the answer `doc` keeps
 * for it, p − 2((p − q)·n)n through its foot q, a direction (`vector`)
 * v − 2(v·n)n. Null when `doc` has no plane answer under that name (the
 * construction deleted: the Mirror built nothing to carry).
 */
export function mirrorMap(doc: DesignDocument, plane: MirrorPlane): PointMap | null {
  const item = constructPlaneItem(plane);
  if (item === null) return (p) => mirroredPoint(p, plane as SketchPlane);
  const f = doc.timeline.features.find((x) => x.id === item);
  const a = f === undefined ? undefined : constructOf(f).answer;
  if (a?.kind !== "plane") return null;
  const [n, q] = [a.normal, a.point];
  return (p, vector) => {
    const d = vector ? p[0] * n[0] + p[1] * n[1] + p[2] * n[2] : (p[0] - q[0]) * n[0] + (p[1] - q[1]) * n[1] + (p[2] - q[2]) * n[2];
    return [p[0] - 2 * d * n[0], p[1] - 2 * d * n[1], p[2] - 2 * d * n[2]];
  };
}

/**
 * An edited Move's preview (app hunt A2-6; Ben, 16 Dec 2026: every change shows its end result before it is committed).
 * At once, with no kernel call, its own bodies and later Moves and Duplicates of them (`editedMoveMesh`), so a drag never
 * waits; and once the values rest, with items after it that build on the moved bodies, the whole design as OK leaves it,
 * built on the helper kernel. These say which is drawn. `ghost`: no helper kernel on this computer.
 */
export type MovePreviewState = { kind: "exact"; failed: readonly string[] } | { kind: "working" } | { kind: "slow" } | { kind: "refused"; why: string } | { kind: "ghost" };

export const MOVE_EXACT_WORDS = "Preview: the bodies as OK leaves them.";
export const MOVE_WORKING_WORDS = "Working out the items after this Move…";
export const MOVE_LATER_WORDS = "Preview: only this Move is shown at the new values. Items after it are drawn as they are now; OK builds them again on the moved bodies.";
export const MOVE_SLOW_WORDS = `Too big to work out the items after it here. ${MOVE_LATER_WORDS}`;

/** The line under an edited Move's boxes for how far its preview got, naming the items of `next` that would fail and don't now. */
export function movePreviewWords(next: DesignDocument, failedNow: ReadonlySet<string>, state: MovePreviewState): string {
  if (state.kind === "working") return MOVE_WORKING_WORDS;
  if (state.kind === "slow") return MOVE_SLOW_WORDS;
  if (state.kind === "ghost") return MOVE_LATER_WORDS;
  if (state.kind === "refused") return `No full preview: ${state.why}`;
  const newly = state.failed.filter((id) => !failedNow.has(id));
  return newly.length === 0 ? MOVE_EXACT_WORDS : `${MOVE_EXACT_WORDS} ${namesOf(next, newly)} would fail.`;
}

/**
 * Whether a later item that builds is not carried by an edited Move's instant preview (app hunt A2-6: an extrude on the
 * moved box's top stayed behind while the Move was typed, and OK then moved it), so its end result needs a rebuild.
 * One that failed counts too: the new values may bring it back.
 */
export function laterBuilds(doc: DesignDocument, results: Readonly<Record<string, { status: string }>>, id: string): boolean {
  const features = doc.timeline.features;
  const at = features.findIndex((f) => f.id === id);
  if (at < 0) return false;
  const runs = (f: Feature) => !f.suppressed && (results[f.id]?.status === "built" || results[f.id]?.status === "failed");
  return features.slice(at + 1).some((f) => runs(f) && !isMoveItem(f) && !isDuplicateItem(f));
}

/**
 * The preview of Move `id` edited to `v` (35e2c), on `scene` as `doc`
 * built it (`results`): each body it moves taken back through the built
 * Moves after it that move it too (last first), then out of where Move
 * `id` put it, then moved by `v`, then through those later Moves again; so
 * the body shows where OK will put it, whatever comes after. A Move that
 * did not build (suppressed, greyed, past the marker) builds nothing
 * either way and is drawn as it is; one that failed moved nothing, so
 * there is nothing to take back. Since 35e2i the Move may move `bodies`
 * instead of its own: a body taken out is only taken back out of where the
 * Move put it, one put in only moved by `v`. Numbers and bodies as built
 * give the mesh itself. A copy a built Duplicate or Mirror after the Move
 * made of such a body (or of a copy of one) is carried the same way (hunt
 * 11-11, #539 item 3: it stayed where it was and OK then moved it): taken
 * back through its own later Moves and its making (a Mirror is its own
 * undoing), so it is its source as the Move left it, then on as above.
 */
export function editedMoveMesh(scene: Scene, doc: DesignDocument, results: Readonly<Record<string, { status: string }>>, id: string, v: MoveValues, bodies?: readonly string[]): DisplayMesh {
  const at = doc.timeline.features.findIndex((f) => f.id === id);
  const edited = doc.timeline.features[at];
  const status = results[id]?.status;
  if (edited === undefined || !isMoveItem(edited) || (status !== "built" && status !== "failed")) return scene.mesh;
  const before = moveValues(edited);
  const held = movedBodies(edited);
  const now = bodies ?? held;
  const sameBodies = now.length === held.length && now.every((b) => held.includes(b));
  if (status === "built" && sameBodies && factorOf(before) === factorOf(v) && MOVE_PARAMS.every((k) => before[k] === v[k])) return scene.mesh;
  if (status === "failed" && still(v)) return scene.mesh;
  const later = doc.timeline.features.slice(at + 1).filter((f) => (isMoveItem(f) || isDuplicateItem(f)) && results[f.id]?.status === "built");
  return mappedMesh(scene, (body) => {
    // What the built items after the Move did to `body`, in timeline order (each with its undoing), and the body it was at the Move.
    const after: { go: PointMap; back: PointMap }[] = [];
    let source = body;
    for (const f of [...later].reverse()) {
      if (isMoveItem(f) && movedBodies(f).includes(source)) {
        const m = moveValues(f);
        after.unshift({ go: (p, vector) => movedPoint(p, m, vector), back: (p, vector) => unmovedPoint(p, m, vector) });
      } else if (isDuplicateItem(f) && bodyIdOf(f.id) === source && typeof f.intent.parameters.body === "string") {
        const plane = mirrorOf(f);
        const mirrored = plane === undefined ? null : mirrorMap(doc, plane);
        if (mirrored !== null) after.unshift({ go: mirrored, back: mirrored });
        source = f.intent.parameters.body;
      }
    }
    const was = held.includes(source);
    const is = now.includes(source);
    if (!was && !is) return null;
    return (p, vector) => {
      let q: readonly number[] = p;
      for (const m of [...after].reverse()) q = m.back(q, vector);
      if (status === "built" && was) q = unmovedPoint(q, before, vector);
      if (is) q = movedPoint(q, v, vector);
      for (const m of after) q = m.go(q, vector);
      return q as Point;
    };
  });
}

/**
 * An edited Move's bodies as the picks change (35e2i): the bodies it holds
 * that `scene` doesn't show stay (a hidden or failed body can't be clicked
 * off) unless deleted (hunt 11-01: a deleted one, kept, failed every OK, so
 * the Move could never build again), the shown ones are those `picked`, in timeline order. A
 * pick made after the Move can't be moved by it: it is left out and
 * `refused` says so (the first such pick), so the caller can let it go.
 */
export function editedBodies(doc: DesignDocument, id: string, held: readonly string[], picked: readonly string[], scene: Scene | null): { bodies: string[]; refused: string | null } {
  const features = doc.timeline.features;
  const at = features.findIndex((f) => f.id === id);
  const move = features[at];
  if (move === undefined || !isMoveItem(move)) return { bodies: [...held], refused: null };
  const shownNow = new Set((scene?.bodies ?? []).map((b) => b.body));
  const place = (b: string) => features.findIndex((f) => f.id === bodyItem(b));
  const later = picked.filter((b) => place(b) > at);
  const bodies = [...new Set([...held.filter((b) => !shownNow.has(b) && place(b) >= 0), ...picked.filter((b) => !later.includes(b))])];
  bodies.sort((a, b) => place(a) - place(b));
  return { bodies, refused: later.length === 0 ? null : madeAfter(itemName(features[place(later[0])]), itemName(move)) };
}

/** Where a Move of `v` puts its pivot: where the arrows and rings are drawn. */
export const handlesCentre = (v: MoveValues): Point => [v.pivotX + v.x, v.pivotY + v.y, v.pivotZ + v.z];

/** A dragged distance (mm) snapped to whole millimetres, halves away from 0 (Math.round alone takes −0.5 to 0), with no "−0". */
export const snapMm = (d: number): number => Math.sign(d) * Math.round(Math.abs(d)) + 0;

/** A dragged angle (degrees) snapped to whole 15° steps, halves away from 0, with no "−0". */
export const snapDegrees = (a: number): number => 15 * Math.sign(a) * Math.round(Math.abs(a) / 15) + 0;

/** An angle (degrees) as a box shows it after a drag: the same turn in (−180°, 180°], so dragging round and round never runs up 720°. */
export function wrapDegrees(a: number): number {
  const w = a - 360 * Math.floor((a + 180) / 360); // in [−180, 180)
  return (w === -180 ? 180 : w) + 0;
}

/**
 * The Move's numbers while a handle is dragged (35e2c): `start` (as at the
 * press) with the handle's own number moved by the drag snapped, an arrow
 * whole millimetres, a ring 15° steps (an angle then wrapped into
 * (−180°, 180°]). Only the step is snapped, so a number typed in between
 * (2.5 mm) keeps its part and a press that doesn't move changes nothing.
 */
export function draggedValues(start: MoveValues, handle: MoveHandle, amount: number): MoveValues {
  if (handle.startsWith("turn")) {
    const step = snapDegrees(amount);
    return step === 0 ? start : { ...start, [handle]: wrapDegrees(start[handle] + step) };
  }
  const step = snapMm(amount);
  return step === 0 ? start : { ...start, [handle]: start[handle] + step };
}

/** What each box is called when it isn't a number: "Type the X distance in mm." */
export const MOVE_BOX_WORDS: Record<MoveBox, string> = {
  scale: "scale factor, a number above 0",
  x: "X distance in mm",
  y: "Y distance in mm",
  z: "Z distance in mm",
  turnX: "angle about X in degrees",
  turnY: "angle about Y in degrees",
  turnZ: "angle about Z in degrees",
  pivotX: "pivot's X in mm",
  pivotY: "pivot's Y in mm",
  pivotZ: "pivot's Z in mm",
};

/**
 * The panel's boxes read as a Move's numbers, or the first box that isn't a
 * number. An empty box counts as 0 (Ben, 2026-10-28: as Extrude does, so the
 * preview and the handles stay up while a box is cleared to type in it).
 */
export function readMoveBoxes(typed: Partial<Record<MoveBox, string>>): { values: MoveValues } | { bad: MoveBox } {
  const values = {} as MoveValues;
  for (const k of MOVE_PARAMS) {
    const text = (typed[k] ?? "").trim();
    const n = text === "" ? 0 : Number(text);
    if (!Number.isFinite(n)) return { bad: k };
    values[k] = n;
  }
  // The scale factor (step 35e2): an empty or missing box scales by 1 (no scaling), as an empty distance moves by 0; 0 or less is no factor.
  const text = (typed.scale ?? "").trim();
  const f = text === "" ? 1 : Number(text);
  if (!Number.isFinite(f) || f <= 0) return { bad: "scale" };
  return { values: f === 1 ? values : { ...values, scale: f } };
}

/**
 * Whether the preview can draw `v`: every distance and pivot within 1e9 mm,
 * ten times the kernel's model space (1e8 mm, which OK checks). Past that
 * the moved points overflow what the view can draw (a 1e308 mm Move gave
 * the view NaN sizes and the body vanished, weak-spot hunt 10-29), so the
 * body is drawn unmoved, as for a box half typed. A scale factor (step 35e2)
 * past a billion times either way is drawn unmoved too: the kernel refuses
 * it all told (kernel 0.33.40), so OK says why.
 */
export const MOVE_PREVIEW_LIMIT = 1e9;
export const previewable = (v: MoveValues): boolean =>
  (["x", "y", "z", "pivotX", "pivotY", "pivotZ"] as const).every((k) => Math.abs(v[k]) <= MOVE_PREVIEW_LIMIT) && factorOf(v) <= MOVE_PREVIEW_LIMIT && factorOf(v) >= 1 / MOVE_PREVIEW_LIMIT;

/** A number as a box shows it: rounded to a nanometre (the kernel's 10 nm tolerance is far coarser), with no "-0". */
export const boxText = (n: number): string => String(Math.round(n * 1e6) / 1e6 + 0);

/**
 * Why the kernel refuses Move `id` in `next` (the design OK would record),
 * or null when it builds: the design is built on a body store of its own
 * (so nothing the view holds is touched) and the Move's failure, if any,
 * is given in the rebuild's own words ("... limit is 1e8 mm"). A Move that
 * is greyed or after the marker builds nothing and is not refused.
 */
export async function refusedMove(kernel: KernelCalls, next: DesignDocument, id: string): Promise<string | null> {
  const cache = BodyCache.ofItsOwn(kernel);
  try {
    const r = (await rebuildTimeline(next, cache, kernel)).results[id];
    return r?.status === "failed" ? r.message : null;
  } finally {
    await cache.close();
  }
}

/**
 * The body solid feature `f` ends as in `doc`: what the STL download and
 * other workspaces are handed. A body no Move moves is its feature's own
 * (`featureSpec`); one a Move moves, or that ends on a face, is the rebuild's (on a body store of
 * its own), so it is where the timeline put it, or refused with the
 * rebuild's words when it is not built (35e2b's browser check: the STL of a
 * moved box came out where the box was made).
 */
export async function endSpec(kernel: KernelCalls, doc: DesignDocument, f: Feature): Promise<BodySpec> {
  return (await endSpecs(kernel, doc, [f]))[0];
}

/**
 * `endSpec` of each of `features`, in order, with one rebuild for all the
 * ones it must place or measure (clumsy hunt 2026-11-04: the STL of 50 moved bodies rebuilt the
 * whole design 50 times, minutes with nothing on screen). Throws for the
 * first one that is not built, as `endSpec` does.
 */
export async function endSpecs(kernel: KernelCalls, doc: DesignDocument, features: readonly Feature[]): Promise<BodySpec[]> {
  // Moved, or used by a Combine (35f1): only a rebuild says where it ends.
  // A Duplicate's copy (35e2) too: only the rebuild makes it.
  // So is an extrude up to a face (version 37), whose length only the rebuild finds.
  const moved = (f: Feature) => isDuplicateItem(f) || (isSketchExtrude(f) && endIsFound(f.intent.parameters)) || doc.timeline.features.some((m) => (actsOnBodies(m) || isOperationExtrude(m)) && m.dependsOn.includes(f.id));
  let build: Awaited<ReturnType<typeof rebuildTimeline>> | null = null;
  if (features.some(moved)) {
    const cache = BodyCache.ofItsOwn(kernel);
    try {
      build = await rebuildTimeline(doc, cache, kernel);
    } finally {
      await cache.close();
    }
  }
  const specs: BodySpec[] = [];
  for (const f of features) {
    if (build === null || !moved(f)) {
      specs.push(await featureSpec(kernel, doc, f));
      continue;
    }
    const r = build.results[f.id];
    const body = r?.status === "built" ? build.bodies[bodyIdOf(f.id)] : undefined;
    if (body === undefined) throw new Error(r?.status === "failed" ? r.message : `${itemName(f)} is not built`);
    if (body.spec === null) throw new Error(`${itemName(f)}'s body is a Combine's or a Chamfer's result, which only the kernel holds: ask for its STL by body (endStls)`);
    specs.push(body.spec);
  }
  return specs;
}

/**
 * Each of `bodies` (by body id, with the name its STL's header gets) as
 * binary STL, where the timeline ends it: a design with no Combine as
 * before, each from its item's end spec (`endSpec`); one with a Combine
 * (35f1) from one rebuild on a body store of its own, a Combine's result
 * by its handle (it has no spec), any other body from its spec. A body the
 * rebuild doesn't have is refused in words.
 */
export async function endStls(kernel: KernelCalls, doc: DesignDocument, bodies: readonly { body: string; feature: Feature; name: string }[]): Promise<StlFile[]> {
  const files: StlFile[] = [];
  if (!doc.timeline.features.some(kernelHeld)) {
    // One rebuild for all the moved bodies, not one each (clumsy hunt 2026-11-04, endSpecs).
    const specs = await endSpecs(kernel, doc, bodies.map((b) => b.feature));
    for (const [i, b] of bodies.entries()) files.push(await kernel.call("export_stl", specs[i], b.name));
    return files;
  }
  const cache = BodyCache.ofItsOwn(kernel);
  try {
    const build = await rebuildTimeline(doc, cache, kernel);
    for (const b of bodies) {
      const built = build.bodies[b.body];
      if (built === undefined) throw new Error(`${b.body} is not built, so it has no STL`);
      files.push(built.spec === null ? await kernel.call("body_stl", built.handle, b.name) : await kernel.call("export_stl", built.spec, b.name));
    }
    return files;
  } finally {
    await cache.close();
  }
}

