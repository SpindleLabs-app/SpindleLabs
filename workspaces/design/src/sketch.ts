// Sketch edits on the Design document (step 21b, docs/document-model.md
// section 3): each is a pure function from one document to the next, so
// the workspace records each as one undo step with its label (SKETCH_STEPS)
// and the history needs no inverse for any of them. New ids come from the
// document's counter and are never reused, even after a delete.
//
// The geometry a sketch makes is never stored: its one closed outline is
// found by the kernel (sketch_outline, step 21a; circles from 22b, arcs
// from 23a) from the curves rebuilt from point ids, every time it is asked
// for.

import type { Feature, KernelCalls, Outline, OutlinePiece, Plane, SketchArc, SketchCircle, SketchLine, SketchRegions, SketchXY } from "@fission/core";
import { XY_PLANE } from "@fission/core";
import { fitId, isFit, type Fit } from "@fission/print";
import { faceFeature, isFacePlane, squared, type SketchFace, type SketchPlacement } from "./face-sketch.ts";
import type { EdgeTarget, SketchPin } from "./face-edges.ts";
import { CONSTRUCT_REF, isConstructPlane } from "./construct-data.ts";
import { constructOf, counted, curvePoints, insertAt, isConstructItem, insertItem, hasOwnFaces, heldByBody, isSketchItem, pinnable, nameKey, profileLabel, shown, sketchInputs, takenNames, type DesignDocument, type ReadyProfile, type Sketch, type SketchCurve, type SketchLineCurve, type SketchPlane, type SketchPoint } from "./document.ts";
import { sketchRoom } from "./sketch-room.ts";
import { madePoints, profileCurves, projectedOpen, type EdgeShape, type SketchProjection } from "./projection.ts";
import { readProfileReference } from "./references.ts";
import { followingPoints, keptConstraints, withoutCurveConstraints } from "./constraints.ts";
import { SAME_PLACE } from "./snap.ts";
import { plainNumbers } from "./sketch-gap.ts";
import { ownPoints } from "./helper-points.ts";
import { lengthOf } from "./same-bits.ts";

/** The undo step each sketch edit is recorded as. */
export const SKETCH_STEPS = { create: "Create sketch", draw: "Draw line", rectangle: "Draw rectangle", circle: "Draw circle", polygon: "Draw polygon", slot: "Draw slot", point: "Draw point", arc: "Draw arc", centre: "Draw centre arc", tangent: "Draw tangent arc", project: "Project", unproject: "Remove projection", delete: "Delete line", move: "Move point", join: "Join points", separate: "Separate", horizontal: "Horizontal", vertical: "Vertical", coincident: "Coincident", fix: "Fix", dimension: "Dimension", redimension: "Change dimension", unconstrain: "Delete constraint", fit: "Tag fit", unfit: "Remove fit" } as const;

/**
 * Each origin plane's frame: the sketch's x along `xAxis`, its y along
 * normal × xAxis (right-handed). XY: x = X, y = Y, normal Z. XZ: x = X,
 * y = Z, so normal = X × Z = −Y. YZ: x = Y, y = Z, so normal = Y × Z = X.
 */
const PLANES: Record<SketchPlane, Plane> = {
  XY: XY_PLANE,
  XZ: { origin: [0, 0, 0], xAxis: [1, 0, 0], normal: [0, -1, 0] },
  YZ: { origin: [0, 0, 0], xAxis: [0, 1, 0], normal: [1, 0, 0] },
};

/** Where an origin plane is. */
export const planeOf = (ref: SketchPlane): Plane => PLANES[ref];

/**
 * Where sketch `id` is drawn: its origin plane's frame, or for a sketch on
 * a face (26c) the frame the last rebuild placed it in (`placed`, by
 * sketch id), else the placement it holds, else the frame it was drawn
 * with (a design not rebuilt yet: a file just opened, another workspace).
 */
export function sketchPlane(doc: DesignDocument, id: string, placed?: ReadonlyMap<string, Plane>): Plane {
  return planeFor(doc.timeline.features.find((f) => f.id === id), doc.sketches.find((s) => s.id === id), placed);
}

/** Which way sketch `id` faces against its plane's normal: −1 on a back or bottom face (face-sketch.ts; a rebuild writes it again when the face turns round), else +1. */
export function sketchSide(doc: DesignDocument, id: string): 1 | -1 {
  return doc.sketches.find((s) => s.id === id)?.face?.side === -1 ? -1 : 1;
}

/** `sketchPlane` from the sketch's item and content, found already (sketch-tool.ts finds every sketch's at once). */
export function planeFor(item: Feature | undefined, content: Sketch | undefined, placed?: ReadonlyMap<string, Plane>): Plane {
  const plane = item?.intent.parameters.plane;
  // 59a3: on a construction plane, where the last rebuild laid it, else the frame it was drawn with.
  if (isConstructPlane(plane)) return (item && placed?.get(item.id)) ?? content?.drawn ?? planeOf("XY");
  if (!isFacePlane(plane)) return planeOf((plane as SketchPlane | undefined) ?? "XY");
  return (item && placed?.get(item.id)) ?? content?.face?.held ?? content?.face?.frame ?? planeOf("XY");
}

/** The document with the next id taken: "line-4" and the counter moved on. */
function take(doc: DesignDocument, prefix: string): [string, DesignDocument] {
  return [`${prefix}-${doc.nextId}`, { ...doc, nextId: counted(doc.nextId + 1) }];
}

function sketchIn(doc: DesignDocument, id: string): Sketch {
  const s = doc.sketches.find((x) => x.id === id);
  if (!s) throw new Error(`there is no sketch ${id} in the design`);
  return s;
}

/** `doc` with `sketch` in place of its sketch of that id; an edit that would make it hold more than the reader opens is refused (`sketchRoom`, #641 item 2). */
function withSketch(doc: DesignDocument, sketch: Sketch): DesignDocument {
  sketchRoom(doc, sketch);
  return { ...doc, sketches: doc.sketches.map((s) => (s.id === sketch.id ? sketch : s)) };
}

/**
 * What an outline reference names in `doc` (25c1): a ready-made profile,
 * or a sketch with at least one curve (an empty one has nothing to hand
 * over); null for anything else.
 */
export function outlineSourceOf(ref: { kind: string; id: string }, doc: DesignDocument): { kind: "profile"; profile: ReadyProfile; label: string } | { kind: "sketch"; sketch: Sketch; label: string } | null {
  const id = readProfileReference(ref);
  if (id === null) return null;
  const profile = doc.profiles.find((p) => p.id === id);
  if (profile) return { kind: "profile", profile, label: profileLabel(profile) };
  const sketch = doc.sketches.find((s) => s.id === id);
  if (!sketch || sketch.curves.length === 0) return null;
  return { kind: "sketch", sketch, label: sketchItem(doc, sketch.id).provenance.self.label };
}

/** The sketch's timeline item. */
export function sketchItem(doc: DesignDocument, id: string): Feature {
  const f = doc.timeline.features.find((x) => x.id === id && isSketchItem(x));
  if (!f) throw new Error(`there is no sketch ${id} in the timeline`);
  return f;
}

/**
 * A new empty sketch on a plane, put in the timeline at the marker (insertItem). Its name is
 * "Sketch n", n one more than the sketches there are, skipping a name in
 * use; the name is part of its summary and stays when others are added.
 */
export function addSketch(doc: DesignDocument, plane: SketchPlane = "XY"): { doc: DesignDocument; id: string } {
  if (!PLANES[plane]) throw new Error(`${shown(plane)} is not a plane a sketch can be on (XY, XZ or YZ)`);
  return newSketch(doc, (n) => `Sketch ${n} on the ${plane} plane`, { plane }, []);
}

/** What `addFaceSketch` says when a face's name and the item handed with it disagree. */
export const MISMATCHED_FACE = "That face's name doesn't match the item it is on, so a sketch on it could not follow it: pick another face or a plane.";

/** What `addFaceSketch` says when the face's item is no longer in the design. */
export const FACE_ITEM_GONE = "The face picked belongs to an item that is no longer in the design: pick another face or a plane.";

/**
 * A new empty sketch on a flat face of the body `face.feature` built (step
 * 26c), put in at the marker like `addSketch`: its plane the face's name
 * (`face.plane`, as a reference names it, face-sketch.ts `facePlane`),
 * its content keeping the frame and side it is drawn with (`drawnFrame` on
 * the face as built now), depending on that feature so it can't be dragged
 * before it.
 */
export function addFaceSketch(doc: DesignDocument, face: { plane: string; feature: string; reversed?: boolean }, drawn: SketchPlacement): { doc: DesignDocument; id: string } {
  // Every refusal here can reach the panel (face-pick.ts hands the click's face over), so each names items, never ids.
  if (!isFacePlane(face.plane) || faceFeature(face.plane) !== face.feature) throw new Error(MISMATCHED_FACE);
  const on = doc.timeline.features.find((f) => f.id === face.feature);
  if (!on) throw new Error(FACE_ITEM_GONE);
  if (!hasOwnFaces(on)) throw new Error(`${on.provenance.self.label} has no faces of its own to sketch on: pick a face of a body, or a plane.`);
  if (doc.timeline.features.indexOf(on) >= insertAt(doc)) throw new Error(`${on.provenance.self.label} comes after the rollback marker, so a sketch put in at the marker can't be on it`);
  const frame = squared(drawn.plane);
  if (frame === null || (drawn.side !== 1 && drawn.side !== -1)) throw new Error("a sketch on a face needs a frame and a side of 1 or -1");
  const label = on.provenance.self.label;
  const body = drawn.body === undefined ? null : squared(drawn.body);
  if (drawn.body !== undefined && body === null) throw new Error("a sketch on a moved face needs a frame for where its body was moved to");
  const size = drawn.body?.size ?? 1;
  if (!Number.isFinite(size) || size <= 0) throw new Error(`a sketch on a scaled face needs its body's size above 0, not ${size}`);
  // SL #539: the body's size is always recorded (1 too), so a sketch without one is known to be from before and carried as it was.
  return newSketch(doc, (n) => `Sketch ${n} on a face of ${label}`, { plane: face.plane }, [face.feature], [{ workspace: "design", id: face.feature, label }], { frame, side: drawn.side, ...(body ? { body: { ...body, size } } : {}), ...(face.reversed !== undefined && { reversed: face.reversed }) });
}

/**
 * The x a sketch on a construction plane with unit normal `n` is drawn with
 * (59a3), as the origin planes have theirs: the world's X seen square onto
 * the plane, X − (X·n)n, made unit; when that is shorter than a half (the
 * plane within 30° of square to X, so X is no guide) the world's Y seen so
 * instead, which is then at least √3/2 long (n is near ±X). So a plane
 * offset from XY is drawn as XY is (x = X, y = Y), one from XZ as XZ (x = X),
 * one from YZ as YZ (x = Y). Kept with the sketch once drawn, so it never
 * jumps between the two as the plane later tilts.
 */
export function constructXAxis(n: readonly number[]): [number, number, number] {
  const seen = (a: readonly number[]): [number, number, number] => {
    const k = a[0] * n[0] + a[1] * n[1] + a[2] * n[2];
    return [a[0] - k * n[0], a[1] - k * n[1], a[2] - k * n[2]];
  };
  let x = seen([1, 0, 0]);
  if (lengthOf(...x) < 0.5) x = seen([0, 1, 0]);
  const len = lengthOf(...x);
  return [x[0] / len + 0, x[1] / len + 0, x[2] / len + 0];
}

/** The frame a sketch on construction `on` is drawn with (`addConstructSketch`'s words), and the body the plane goes with; refused in words for an axis or a point. */
export function constructDrawn(on: Feature): Pick<Sketch, "drawn" | "drawnOn"> {
  const { answer, base } = constructOf(on);
  const label = on.provenance.self.label;
  if (answer.kind !== "plane") throw new Error(`${label} is ${answer.kind === "axis" ? "an axis" : "a point"}, not a plane: pick a plane or a face to sketch on.`);
  const drawn = squared({ origin: answer.point, xAxis: constructXAxis(answer.normal), normal: answer.normal });
  if (drawn === null) throw new Error(`${label} has no frame to sketch in`);
  return { drawn, ...(base && { drawnOn: { body: { ...base.body } } }) };
}

/**
 * A new empty sketch on construction plane `item` (step 59a3), put in at the
 * marker like `addSketch`: its plane "construct:<item>", depending on the
 * construction so it is greyed with it and can't go before it, its content
 * keeping the frame it is drawn with: the plane as the construction last
 * answered, its origin the plane's nearest point to the world's origin (the
 * answer's `point`), its normal the plane's, its x `constructXAxis`. Refused in words for anything but a
 * construction plane before the marker that is on.
 */
export function addConstructSketch(doc: DesignDocument, item: string): { doc: DesignDocument; id: string } {
  const at = doc.timeline.features.findIndex((f) => f.id === item);
  const on = doc.timeline.features[at];
  if (on === undefined || !isConstructItem(on)) throw new Error("That construction is no longer in the design: pick another plane or a face.");
  const label = on.provenance.self.label;
  const drawn = constructDrawn(on);
  if (at >= insertAt(doc)) throw new Error(`${label} comes after the rollback marker, so a sketch put in at the marker can't be on it`);
  if (on.suppressed) throw new Error(`${label} is suppressed: turn it back on to sketch on it.`);
  return newSketch(doc, (n) => `Sketch ${n} on ${label}`, { plane: `${CONSTRUCT_REF}${item}` }, [item], [{ workspace: "design", id: item, label }], undefined, drawn);
}

function newSketch(doc: DesignDocument, summary: (n: number) => string, parameters: Feature["intent"]["parameters"], dependsOn: string[], from: Feature["provenance"]["from"] = [], face?: SketchFace, drawn?: Pick<Sketch, "drawn" | "drawnOn">): { doc: DesignDocument; id: string } {
  const [id, next] = take(doc, "sketch");
  // A name no item has (U0e: one renamed to "Sketch 3" too), nor any sketch's description began with (a renamed one keeps it).
  const names = takenNames(doc);
  for (const f of doc.timeline.features) if (isSketchItem(f)) names.add(nameKey(f.intent.summary.split(" on ")[0]));
  let n = doc.sketches.length + 1;
  while (names.has(nameKey(`Sketch ${n}`))) n++;
  const item: Feature = {
    id,
    intent: { type: "sketch", parameters, summary: summary(n) },
    provenance: { self: { workspace: "design", id, label: `Sketch ${n}` }, from },
    dependsOn,
    suppressed: false,
  };
  return {
    id,
    doc: { ...next, sketches: [...doc.sketches, face ? { id, points: [], curves: [], constraints: [], face } : drawn ? { id, points: [], curves: [], constraints: [], ...drawn } : { id, points: [], curves: [], constraints: [] }], timeline: insertItem(doc, item) },
  };
}

/** A line's end: an existing point of the sketch, by id (a chain shares it), or a new point at x, y in mm. */
export type LineEnd = string | readonly [number, number];

/**
 * A line from one end to the other. An end given as a point id is shared
 * with the lines already there (so "coincident" is true in the data);
 * one given as coordinates is a new point. The kernel judges the lines
 * when it looks for the outline; a line from a point to itself is refused
 * here, since it has no direction at all.
 */
export function drawLine(doc: DesignDocument, sketchId: string, from: LineEnd, to: LineEnd): { doc: DesignDocument; id: string } {
  if (typeof from === "string" && from === to) throw new Error(`a line can't start and end at the same point ${from}`);
  const [start, first] = pointFor({ doc, sketch: sketchIn(doc, sketchId) }, from);
  const [stop, drawn] = pointFor(first, to);
  const [id, after] = take(withSketch(drawn.doc, drawn.sketch), "line");
  const sketch: Sketch = { ...drawn.sketch, curves: [...drawn.sketch.curves, { id, kind: "line", start, end: stop }] };
  return { id, doc: withSketch(after, sketch) };
}

/**
 * The point id for a line end or a circle's centre: an existing point of
 * the sketch, checked, or a new point at x, y taking the next id.
 */
function pointFor(drawn: { doc: DesignDocument; sketch: Sketch }, at: LineEnd): [string, { doc: DesignDocument; sketch: Sketch }] {
  const { doc, sketch } = drawn;
  if (typeof at === "string") {
    if (!sketch.points.some((p) => p.id === at)) throw new Error(`sketch ${sketch.id} has no point ${at}`);
    return [at, drawn];
  }
  const [x, y] = at;
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error(`a sketch point needs x and y in mm, not ${x}, ${y}`);
  const [id, next] = take(withSketch(doc, sketch), "point");
  return [id, { doc: next, sketch: { ...sketch, points: [...sketch.points, { id, x, y }] } }];
}

/**
 * A circle round `centre` with radius `radius` in mm (step 22b). A centre
 * given as a point id is shared (a circle round a line's corner); one given
 * as coordinates is a new point, taking its id before the circle's. A
 * radius that is not a number above 0 is refused here; the kernel holds
 * the size limits when it looks for the outline, as it does for lines.
 */
export function drawCircle(doc: DesignDocument, sketchId: string, centre: LineEnd, radius: number, fit?: Fit): { doc: DesignDocument; id: string } {
  const start = { doc, sketch: sketchIn(doc, sketchId) };
  if (!Number.isFinite(radius) || radius <= 0) throw new Error(`a circle needs a radius in mm above 0, not ${radius}`);
  if (fit !== undefined && !isFit(fit)) throw new Error(`${JSON.stringify(fit)} is not a fit this SpindleLabs knows`);
  const [at, drawn] = pointFor(start, centre);
  const [id, after] = take(withSketch(drawn.doc, drawn.sketch), "circle");
  // FK2: tagged with the fit chosen under its Diameter box while it was drawn; the radius is never changed by it.
  const sketch: Sketch = { ...drawn.sketch, curves: [...drawn.sketch.curves, fit ? { id, kind: "circle", centre: at, radius, fit } : { id, kind: "circle", centre: at, radius }] };
  return { id, doc: withSketch(after, sketch) };
}

/**
 * Circle `circleId` of sketch `sketchId` tagged with `fit` (FK2), or untagged when `fit` is null: what the hole or peg
 * it makes is for, so it can be printed at the size that fits. Its radius never changes. The step to record it as
 * (SKETCH_STEPS.fit or .unfit), or the reason it can't be: not a circle, a construction circle (it makes nothing), or
 * a projected one (it follows its body's edge). The same tag again changes nothing (null step).
 */
export function setCircleFit(doc: DesignDocument, sketchId: string, circleId: string, fit: Fit | null): { doc: DesignDocument; step: string | null } | { refused: string } {
  const sketch = sketchIn(doc, sketchId);
  const circle = sketch.curves.find((c) => c.id === circleId);
  if (circle?.kind !== "circle") return { refused: "Only a circle can be tagged with a fit." };
  if (fit !== null && !isFit(fit)) throw new Error(`${JSON.stringify(fit)} is not a fit this SpindleLabs knows`);
  if (fit !== null && circle.construction) return { refused: "A construction circle makes no hole or peg, so it can't hold a fit." };
  if (fit !== null && (sketch.projected ?? []).some((p) => p.made === circleId)) return { refused: "A projected circle follows its body's edge, so it can't hold a fit: tag the circle that made the hole." };
  const same = (circle.fit === undefined && fit === null) || (circle.fit !== undefined && fit !== null && fitId(circle.fit) === fitId(fit));
  if (same) return { doc, step: null };
  const { fit: _old, ...plain } = circle;
  const tagged: SketchCurve = fit === null ? plain : { ...plain, fit };
  return { doc: withSketch(doc, { ...sketch, curves: sketch.curves.map((c) => (c.id === circleId ? tagged : c)) }), step: fit === null ? SKETCH_STEPS.unfit : SKETCH_STEPS.fit };
}

/**
 * An arc from `start` to `end`, counter-clockwise round `centre` (step
 * 23a; the tools are 23b and 23c). Each point given as an id is shared (an
 * arc continuing a line shares its end); one given as coordinates is a new
 * point, taking ids in the order start, end, centre, before the arc's. The
 * same point for both ends, or for an end and the centre, is refused here;
 * the kernel holds the rest (the centre midway between the ends, the
 * sizes) when it looks for the outline.
 */
export function drawArc(doc: DesignDocument, sketchId: string, start: LineEnd, end: LineEnd, centre: LineEnd): { doc: DesignDocument; id: string } {
  if (typeof start === "string" && start === end) throw new Error(`an arc can't start and end at the same point ${start}`);
  if (typeof centre === "string" && (centre === start || centre === end)) throw new Error(`an arc can't be round its own end ${centre}`);
  let drawn = { doc, sketch: sketchIn(doc, sketchId) };
  const ids: string[] = [];
  for (const p of [start, end, centre]) {
    const [id, next] = pointFor(drawn, p);
    ids.push(id);
    drawn = next;
  }
  const [id, after] = take(withSketch(drawn.doc, drawn.sketch), "arc");
  const sketch: Sketch = { ...drawn.sketch, curves: [...drawn.sketch.curves, { id, kind: "arc", start: ids[0], end: ids[1], centre: ids[2] }] };
  return { id, doc: withSketch(after, sketch) };
}

/**
 * A sketch point at `at` with no curve (step 52c, Fusion's Point): a hole's
 * centre to dimension to, or a place to snap to. It stays until it is
 * deleted itself (`deletePoint`): `deleteCurve` takes only the points the
 * deleted curve leaves unused, never one that was alone already.
 */
export function drawPoint(doc: DesignDocument, sketchId: string, at: readonly [number, number]): { doc: DesignDocument; id: string } {
  const [id, drawn] = pointFor({ doc, sketch: sketchIn(doc, sketchId) }, at);
  return { id, doc: withSketch(drawn.doc, drawn.sketch) };
}

/** The sketch points no curve is drawn from and no projection made (`drawPoint`'s). */
export function lonePoints(sketch: Pick<Sketch, "points" | "curves" | "projected">): Set<string> {
  const used = usedPoints(sketch.curves, sketch.projected);
  return new Set(sketch.points.filter((p) => !used.has(p.id)).map((p) => p.id));
}

/** The sketch without lone point `pointId` (`lonePoints`), its pins and the constraints naming it. A point a curve is drawn from goes only with its curves. */
export function deletePoint(doc: DesignDocument, sketchId: string, pointId: string): DesignDocument {
  const sketch = sketchIn(doc, sketchId);
  if (!lonePoints(sketch).has(pointId)) throw new Error(`point ${pointId} of sketch ${sketchId} is not a point on its own`);
  return withRefs(doc, { ...sketch, points: sketch.points.filter((p) => p.id !== pointId) }, (sketch.pins ?? []).filter((p) => p.point !== pointId));
}

/** The sketch's point exactly at `at`, by id, or null; never one a dimension put in for itself (helper-points.ts). */
export function pointAt(sketch: Sketch, at: readonly [number, number]): string | null {
  return ownPoints(sketch).find((p) => p.x === at[0] && p.y === at[1])?.id ?? null;
}

/**
 * The sketch's point at `at` for a line's end: one exactly there, else the
 * nearest within SAME_PLACE (snap.ts, the kernel's 10 nm), the first listed
 * of any as near. A typed end is worked out with cos and sin, which are not
 * exact (cos 120° is −0.4999999999999998), so a typed equilateral
 * triangle's last side ends about 1e-15 mm from its first corner (app
 * sweep 2026-10-28): that is the corner, as the kernel would take it, and
 * the chain closes on it rather than leaving a stray point on top of it.
 * Only line ends: an arc's ends and centre must stay exactly as far apart
 * as worked out (the kernel's check_arcs), so arcs share `pointAt`'s.
 */
export function pointNear(sketch: Sketch, at: readonly [number, number]): string | null {
  const exact = pointAt(sketch, at);
  if (exact !== null) return exact;
  let best: SketchPoint | null = null;
  let bestD = SAME_PLACE;
  for (const p of ownPoints(sketch)) {
    const d = Math.sqrt((p.x - at[0]) ** 2 + (p.y - at[1]) ** 2);
    if (d < bestD || (d === bestD && best === null)) [best, bestD] = [p, d];
  }
  return best?.id ?? null;
}

/**
 * A rectangle with opposite corners `a` and `c`, its sides along the
 * sketch's x and y: four lines a → (c.x, a.y) → c → (a.x, c.y) → a, drawn
 * as the line tool would draw them click by click, so each corner is one
 * shared point. A corner landing on a point the sketch already has shares
 * that point (`pointNear`, the line tool's rule), and a side joining two
 * points a line already joins is that line, not a second one on top of it
 * (the line tool's SAME_LINE; app sweep 2026-10-28): `ids` are the four
 * sides, shared ones by their own ids. A projected line (27d) is traced
 * over, not shared: the outline leaves it out (27e); so is a construction
 * line, which is never an ordinary side (hunt 2026-11-12). Corners on one row or column, or
 * closer to it than 2·SAME_PLACE (two corners that near could both be one
 * point already there), have no width or no height and are refused.
 */
export function drawRectangle(doc: DesignDocument, sketchId: string, a: readonly [number, number], c: readonly [number, number]): { doc: DesignDocument; ids: string[] } {
  const sketch = sketchIn(doc, sketchId);
  for (const [x, y] of [a, c]) if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error(`a sketch point needs x and y in mm, not ${x}, ${y}`);
  if (flat(a, c)) throw new Error(`a rectangle needs a width and a height: its corners (${a[0]}, ${a[1]}) and (${c[0]}, ${c[1]}) are on one ${Math.abs(a[0] - c[0]) <= 2 * SAME_PLACE ? "column" : "row"}`);
  const corners: LineEnd[] = ([a, [c[0], a[1]], c, [a[0], c[1]]] as const).map((p) => pointNear(sketch, p) ?? p);
  const ids: string[] = [];
  let next = doc;
  for (let i = 0; i < 4; i++) {
    const [from, to] = [corners[i], corners[(i + 1) % 4]];
    const now = sketchIn(next, sketchId);
    const there = typeof from === "string" && typeof to === "string" ? now.curves.find((x) => x.kind === "line" && x.construction !== true && !now.projected?.some((p) => p.made === x.id) && ((x.start === from && x.end === to) || (x.start === to && x.end === from))) : undefined;
    if (there) {
      ids.push(there.id);
      continue;
    }
    const drawn = drawLine(next, sketchId, from, to);
    next = drawn.doc;
    ids.push(drawn.id);
    const line = sketchIn(next, sketchId).curves.find((x) => x.id === drawn.id) as SketchLineCurve;
    corners[i] = line.start;
    corners[(i + 1) % 4] = line.end;
  }
  return { doc: next, ids };
}

/** Whether corners `a` and `c` are on one row or column, or within 2·SAME_PLACE of it (`drawRectangle`). */
export const flat = (a: readonly [number, number], c: readonly [number, number]): boolean => Math.abs(a[0] - c[0]) <= 2 * SAME_PLACE || Math.abs(a[1] - c[1]) <= 2 * SAME_PLACE;

/**
 * The sketch without this curve, and without the points only it used (and
 * their pins, 26f). A projected curve goes with its projection, whole
 * (27d, `unproject`); a projected point another curve shared stays. The
 * counter stays where it is.
 */
export function deleteCurve(doc: DesignDocument, sketchId: string, curveId: string): DesignDocument {
  const sketch = sketchIn(doc, sketchId);
  if (!sketch.curves.some((c) => c.id === curveId)) throw new Error(`sketch ${sketchId} has no curve ${curveId}`);
  const projection = sketch.projected?.find((p) => p.made === curveId);
  if (projection) return unproject(doc, sketchId, projection.id);
  const curves = sketch.curves.filter((c) => c.id !== curveId);
  // A sketch point (`drawPoint`) that was alone before stays: only the points the deleted curve leaves unused go.
  const used = new Set([...usedPoints(curves, sketch.projected), ...lonePoints(sketch)]);
  // Its length, radius or level goes with it, though its ends may stay with the curves next to it (the solver bug hunt, 2026-11-06).
  const constraints = withoutCurveConstraints(sketch.constraints, sketch.curves.find((c) => c.id === curveId)!, curves);
  return withRefs(doc, { ...sketch, curves, constraints, points: sketch.points.filter((p) => used.has(p.id)) }, (sketch.pins ?? []).filter((p) => used.has(p.point)));
}

/** The points a sketch keeps: those its curves are drawn from, and every point a projection made (27d: an edge seen end on is a point with no curve). */
function usedPoints(curves: readonly SketchCurve[], projected: readonly SketchProjection[] | undefined): Set<string> {
  return new Set([...curves.flatMap(curvePoints), ...(projected ?? []).map((p) => p.made)]);
}

/**
 * The document with `sketch` holding these pins and these projections
 * (27d; `sketch`'s own when left out), each list left out when empty (26f:
 * a file never holds an empty one), and its timeline item depending on
 * what it is built on (27c): the feature whose face it is on, then each
 * feature a pin names, then each a projection names (27d), each once, so
 * the item can't be dragged before any of them (timeline-edits.ts) and
 * deleting one asks.
 */
function withRefs(doc: DesignDocument, sketch: Sketch, pins: SketchPin[], projected: SketchProjection[] = sketch.projected ?? []): DesignDocument {
  // A constraint goes with the points it names (47d2: a deleted curve's points).
  const rest: Sketch = { ...sketch, constraints: keptConstraints(sketch) };
  delete rest.pins;
  delete rest.projected;
  const next = withSketch(doc, { ...rest, ...(pins.length === 0 ? {} : { pins }), ...(projected.length === 0 ? {} : { projected }) });
  const item = doc.timeline.features.find((f) => f.id === sketch.id);
  if (item === undefined) return next;
  // What it is built on as the reader works it out (document.ts sketchInputs): a construction plane too, which this left
  // out, so deleting a curve of a sketch on one made a project that would not open (app-wide hunt 2026-12-22, A1-1).
  const dependsOn = sketchInputs(item, { pins, projected });
  if (dependsOn.length === item.dependsOn.length && dependsOn.every((d, k) => d === item.dependsOn[k])) return next;
  const features = doc.timeline.features.map((f) => (f === item ? { ...f, dependsOn } : f));
  return { ...next, timeline: { ...doc.timeline, features } };
}

/**
 * The document after a sketch edit from `before` to `after`, with every
 * point the edit added to sketch `sketchId` exactly on one of `targets`
 * (the ends, middles and centres of the edges of the bodies before it,
 * where the sketch lies now, face-edges.ts `sketchEdgeTargets`) pinned
 * there (step 26f, Q4; any body's from 27c): the first target listed at
 * those coordinates, its feature named unless it is the one whose face the
 * sketch is on (as 0.26 wrote pins). A point already there is left as it
 * was. `after` itself when nothing is pinned.
 */
export function pinNewPoints(before: DesignDocument, after: DesignDocument, sketchId: string, targets: readonly EdgeTarget[]): DesignDocument {
  if (targets.length === 0) return after;
  const had = new Set(before.sketches.find((s) => s.id === sketchId)?.points.map((p) => p.id) ?? []);
  const sketch = sketchIn(after, sketchId);
  const plane = after.timeline.features.find((f) => f.id === sketchId)?.intent.parameters.plane;
  const own = isFacePlane(plane) ? faceFeature(plane) : null;
  const pins = [...(sketch.pins ?? [])];
  // A projected point (27d) follows its edge already, and is never pinned too.
  const projected = new Set((sketch.projected ?? []).flatMap((p) => madePoints(sketch, p)));
  for (const p of sketch.points) {
    if (had.has(p.id) || projected.has(p.id) || pins.some((x) => x.point === p.id)) continue;
    const t = targets.find((x) => x.at[0] === p.x && x.at[1] === p.y);
      if (t) pins.push(pinOf(p.id, t, own));
  }
  if (pins.length === (sketch.pins?.length ?? 0)) return after;
  // A constraint can't name only points that follow a body (#517; document.ts `heldByBody`): one the same edit made between
  // two points it pins (a rectangle's side along a box's edge) goes, or the design would not open again. One with a point of
  // the sketch's own stays, so a rectangle from a body's corner keeps its sides square.
  const constraints = sketch.constraints.filter((c) => !heldByBody(c, followingPoints({ ...sketch, pins })));
  return withRefs(after, constraints.length === sketch.constraints.length ? sketch : { ...sketch, constraints }, pins);
}

/** Point `point` pinned to target `t`, its feature named unless it is `own`, the feature whose face the sketch is on (as 0.26 wrote pins). */
const pinOf = (point: string, t: EdgeTarget, own: string | null): SketchPin => (t.feature === own ? { point, kind: t.kind, name: t.name } : { point, kind: t.kind, name: t.name, feature: t.feature });

/**
 * The sketch with point `pointId` moved exactly onto `target` and pinned
 * there (27c), in place of any pin it had: what dropping a dragged point
 * on a body's corner will do once points can be dragged (step 47); the
 * naming harness moves a circle's centre onto a point with it. The same
 * document when the point is already there, pinned so.
 */
export function movePointOnto(doc: DesignDocument, sketchId: string, pointId: string, target: EdgeTarget): DesignDocument {
  const moved = movePoint(doc, sketchId, pointId, target.at[0], target.at[1]);
  const sketch = sketchIn(moved, sketchId);
  const plane = doc.timeline.features.find((f) => f.id === sketchId)?.intent.parameters.plane;
  const pin = pinOf(pointId, target, isFacePlane(plane) ? faceFeature(plane) : null);
  const was = sketchIn(doc, sketchId).pins ?? [];
  const k = was.findIndex((p) => p.point === pointId);
  const pins = k < 0 ? [...(sketch.pins ?? []), pin] : was.map((p, j) => (j === k ? pin : p));
  // As pinNewPoints: a constraint left naming only followed points goes (#517).
  const constraints = sketch.constraints.filter((c) => !heldByBody(c, followingPoints({ ...sketch, pins })));
  const next = withRefs(moved, constraints.length === sketch.constraints.length ? sketch : { ...sketch, constraints }, pins);
  return JSON.stringify(next) === JSON.stringify(doc) ? doc : next;
}

/**
 * The sketch with one point moved; every line ending there and circle or
 * arc using it follows, since curves name points. Until constraints (29)
 * nothing else moves with it, so moving one end of an arc leaves its
 * centre off the midway line and the kernel then says so. A point pinned
 * to a body's edge (26f) is moved off it, so its pin goes (and, 27c, what
 * only that pin made the sketch built on). A projected point (27d) is
 * never moved by hand: it follows its edge.
 */
export function movePoint(doc: DesignDocument, sketchId: string, pointId: string, x: number, y: number): DesignDocument {
  const sketch = sketchIn(doc, sketchId);
  if (!sketch.points.some((p) => p.id === pointId)) throw new Error(`sketch ${sketchId} has no point ${pointId}`);
  if ((sketch.projected ?? []).some((p) => madePoints(sketch, p).includes(pointId))) throw new Error(PROJECTED_POINT);
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error(`a sketch point needs x and y in mm, not ${x}, ${y}`);
  // Moved off the edge it was pinned to (26f), it is pinned no longer.
  const moved = { ...sketch, points: sketch.points.map((p) => (p.id === pointId ? { ...p, x, y } : p)) };
  return sketch.pins ? withRefs(doc, moved, sketch.pins.filter((p) => p.point !== pointId)) : withSketch(doc, moved);
}

/** Why a projected point can't be moved by hand. */
export const PROJECTED_POINT = "This point is projected from a body's edge and follows it: it can't be moved by hand.";

/** An edge to project into a sketch (27d): the feature whose body it is on, its name there, and what it is seen as from the sketch now. */
export interface EdgeToProject {
  feature: string;
  edge: string;
  shape: EdgeShape;
}

/**
 * The document with these edges projected into sketch `sketchId` (27d, the
 * naming model's rule 12), in order, one undo step "Project": each a
 * projection with an id from the counter, then its points (a line's start
 * and end, a circle's centre, an arc's start, end and centre, or the one
 * point of an edge seen end on) and its curve, all new, never shared, the
 * edge's feature one more the sketch depends on (rule 13). An edge the
 * sketch already holds (by feature and name) adds nothing, so neither does
 * the same edge twice in one call (`ids` lists the projections made). Only
 * a solid item before the sketch can be projected from.
 */
export function projectEdges(doc: DesignDocument, sketchId: string, edges: readonly EdgeToProject[]): { doc: DesignDocument; ids: string[] } {
  const sketch = sketchIn(doc, sketchId);
  const features = doc.timeline.features;
  const at = features.findIndex((f) => f.id === sketchId);
  const ids: string[] = [];
  let next = doc;
  let points: SketchPoint[] = [...sketch.points];
  let curves: SketchCurve[] = [...sketch.curves];
  const projected: SketchProjection[] = [...(sketch.projected ?? [])];
  const point = (xy: SketchXY): string => {
    const [id, after] = take(next, "point");
    next = after;
    points = [...points, { id, x: xy[0], y: xy[1] }];
    return id;
  };
  for (const e of edges) {
    const on = features.findIndex((f) => f.id === e.feature);
    if (on < 0 || on > at || !pinnable(features[on], e.edge)) throw new Error(`${features[on]?.provenance.self.label ?? shown(e.feature)} is not a solid item before ${sketchItem(doc, sketchId).provenance.self.label} in the timeline, so its edges can't be projected into it`);
    if (projected.some((p) => p.feature === e.feature && p.edge === e.edge)) continue;
    const [id, after] = take(next, "projection");
    next = after;
    const s = e.shape;
    let made: string;
    if (s.kind === "point") made = point(s.at);
    else {
      // Its points first, then the curve, as drawCircle and drawArc take ids.
      const ends = s.kind === "line" ? [point(s.a), point(s.b)] : s.kind === "circle" ? [point(s.centre)] : [point(s.start), point(s.end), point(s.centre)];
      const [curveId, taken] = take(next, s.kind);
      next = taken;
      const curve: SketchCurve =
        s.kind === "line" ? { id: curveId, kind: "line", start: ends[0], end: ends[1] } : s.kind === "circle" ? { id: curveId, kind: "circle", centre: ends[0], radius: s.radius } : { id: curveId, kind: "arc", start: ends[0], end: ends[1], centre: ends[2] };
      curves = [...curves, curve];
      made = curveId;
    }
    projected.push({ id, feature: e.feature, edge: e.edge, made });
    ids.push(id);
  }
  if (ids.length === 0) return { doc, ids };
  return { doc: withRefs(next, { ...sketch, points, curves }, sketch.pins ?? [], projected), ids };
}

/**
 * The document without projection `projectionId` of sketch `sketchId`
 * (27d: deleted whole): its curve, and its points no other curve shares
 * (a line drawn from a projected corner keeps that corner, now an
 * ordinary point); its feature no longer depended on when nothing else
 * names it. The sketch's own points on their own (`drawPoint`) stay with
 * their pins, as in `deleteCurve` (lost work hunt 2026-12-22, L4-1: they
 * went, their pins stayed, and the project would not open again).
 */
export function unproject(doc: DesignDocument, sketchId: string, projectionId: string): DesignDocument {
  const sketch = sketchIn(doc, sketchId);
  const p = sketch.projected?.find((x) => x.id === projectionId);
  if (!p) throw new Error(`sketch ${sketchId} holds no projection ${shown(projectionId)}`);
  const projected = sketch.projected!.filter((x) => x !== p);
  const curves = sketch.curves.filter((c) => c.id !== p.made);
  const used = new Set([...usedPoints(curves, projected), ...lonePoints(sketch)]);
  return withRefs(doc, { ...sketch, curves, points: sketch.points.filter((q) => used.has(q.id)) }, sketch.pins?.filter((q) => used.has(q.point)) ?? [], projected);
}

/** The sketch's lines as the kernel takes them, rebuilt from point ids (its circles and arcs are in `sketchCurves`). */
export function sketchLines(sketch: Sketch): SketchLine[] {
  return sketchCurves(sketch).lines;
}

/**
 * The sketch's outline curves (from 27d without a projected edge that
 * joins none: projection.ts `profileCurves`) as the kernel's
 * sketch_outline takes them, rebuilt from point ids, each in the sketch's
 * order.
 */
export function sketchCurves(sketch: Pick<Sketch, "points" | "curves" | "projected">): { lines: SketchLine[]; circles: SketchCircle[]; arcs: SketchArc[] } {
  return curvesOf(sketch.points, profileCurves(sketch));
}

/** These curves as the kernel takes them, their points looked up by id in `points`. */
export function curvesOf(points: readonly SketchPoint[], curves: readonly SketchCurve[]): { lines: SketchLine[]; circles: SketchCircle[]; arcs: SketchArc[] } {
  const at = new Map(points.map((p) => [p.id, [p.x, p.y] as [number, number]]));
  const lines: SketchLine[] = [];
  const circles: SketchCircle[] = [];
  const arcs: SketchArc[] = [];
  for (const c of curves) {
    if (c.kind === "line") lines.push({ a: at.get(c.start)!, b: at.get(c.end)! });
    else if (c.kind === "circle") circles.push({ centre: at.get(c.centre)!, radius: c.radius });
    else arcs.push({ start: at.get(c.start)!, end: at.get(c.end)!, centre: at.get(c.centre)! });
  }
  return { lines, circles, arcs };
}

/** Asks the kernel what the sketch's lines, circles and arcs make. */
/**
 * Why an outline is refused when the kernel names two of its curves: they
 * cross, touch, fold back onto each other or come closer than its smallest
 * feature (0.001 mm). The kernel's own words ("pieces (0, 0) and (0, 2)
 * (loop, piece) are 0e0 mm apart") were jargon to a beginner (play-test
 * 2026-10-28); which case it is comes from the curves it names, never
 * from its message.
 */
export const TOUCHING_CURVES = "two of its curves cross, touch or come closer than 0.001 mm; move them apart";

/** A sketch_outline answer with TOUCHING_CURVES for the kernel's words when it names two curves, and any other reason's numbers rounded (sketch-gap.ts). */
export function plainOutline<T extends { closed: unknown } | { open: string; invalid?: readonly unknown[] }>(out: T): T {
  if (!("open" in out)) return out;
  const open = out.invalid?.length === 2 ? TOUCHING_CURVES : plainNumbers(out.open);
  return open === out.open ? out : { ...out, open };
}

export async function askOutline(kernel: KernelCalls, curves: ReturnType<typeof sketchCurves>) {
  return plainOutline(await kernel.call("sketch_outline", curves.lines, curves.circles, curves.arcs));
}

/** The sketch's one closed outline, from the kernel; a sketch that makes none is refused with the kernel's reason. */
export async function sketchOutline(kernel: KernelCalls, doc: DesignDocument, sketchId: string): Promise<Outline> {
  const sketch = sketchIn(doc, sketchId);
  const none = projectedOpen(sketch);
  if (none !== null) throw new Error(`${sketchItem(doc, sketchId).provenance.self.label} has no closed outline: ${none}`);
  const curves = sketchCurves(sketch);
  const result = await askOutline(kernel, curves);
  if (!("open" in result)) return result.closed;
  // Several loops: one shape with holes (a plate with holes, the commonest laser part) is still one outline, as
  // Extrude takes it (export hunt 2026-11-12, #639 item 3: it was refused as "no closed outline").
  const holed = await shapeWithHoles(kernel, curves);
  if (holed !== null) return holed;
  throw new Error(`${sketchItem(doc, sketchId).provenance.self.label} has no closed outline: ${result.open}`);
}

/**
 * The sketch as one outline with holes, from the kernel's regions, or null when it is not that. It is that when one
 * region holds every other: each of the others is exactly the inside of one of its holes (the same curves round it)
 * with no hole of its own, and every region can be extruded. Two shapes side by side, shapes that cross, a ring inside
 * a hole or loose curves are not one outline, and neither is a sketch the kernel can't split into regions.
 */
async function shapeWithHoles(kernel: KernelCalls, curves: ReturnType<typeof sketchCurves>): Promise<Outline | null> {
  let answer: SketchRegions;
  try {
    answer = await kernel.call("sketch_regions", curves.lines, curves.circles, curves.arcs);
  } catch {
    return null;
  }
  const regions = answer?.regions;
  if (!Array.isArray(regions) || regions.length < 2 || (answer.loose?.length ?? 0) > 0 || answer.why !== undefined) return null;
  if (!regions.every((r) => r.extrudes)) return null;
  /** A loop by the curves round it, whatever their order or direction. */
  const loopKey = (pieces: readonly OutlinePiece[]) => pieces.map((p) => `${p.curve}:${p.index}`).sort().join(" ");
  const plates = regions.filter((r) => r.holes.length > 0);
  if (plates.length !== 1) return null;
  const plate = plates[0]!;
  const others = regions.filter((r) => r !== plate);
  const holes = new Set(plate.holes.map(loopKey));
  if (holes.size !== plate.holes.length || others.length !== holes.size) return null;
  for (const r of others) if (!holes.delete(loopKey(r.outer))) return null;
  return { outer: plate.profile.outer, holes: plate.profile.holes, pieces: plate.profile.pieces };
}
