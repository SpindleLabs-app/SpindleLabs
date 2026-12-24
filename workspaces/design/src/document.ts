// Design's part of the project: profiles, sketches and the timeline
// (docs/document-model.md).
//
// Version 3 (step 24d1): every solid feature is its own body ("New body",
// until booleans join them), presets are ordinary features with ids from
// the counter, and the rollback marker is saved with the timeline. A new
// item goes in just after the marker and the marker moves onto it, the
// model's rule (packages/testing/src/timeline-model.ts). The part the
// panel edits is the last solid feature that builds (`partFeature`), or
// none: a design with no body (24f4) is one like any other, shown as an
// empty view. Each body is built from its
// feature's intent (specOf), so the intent is the source of truth, not a
// description written next to the geometry.

import type { BodySpec, Feature, Plane } from "@fission/core";
import { isFit, type Fit } from "@fission/print";
import { NewerFormatError, XY_PLANE } from "@fission/core";
import { faceFeature, isFacePlane, squared, worldFrame, type BodyFrame, type SketchFace, type SketchPlacement } from "./face-sketch.ts";
import { isHeldDesignName, ruleFiveName } from "./design-edges.ts";
import { faceItems, namesFaceOf, withMakers } from "./pin-maker.ts";
import { answerProblem, constructPlaneItem, CONSTRUCT_ANGLE_MAX, CONSTRUCT_REF, CONSTRUCT_DISTANCE_MAX, CONSTRUCT_KINDS, constructInputs, isConstructKind, kindNumber, readConstructRef, type ConstructAnswer, type ConstructBase, type ConstructKind, type ConstructParams, type LineWay, wayProblem } from "./construct-data.ts";
import type { SketchPin } from "./face-edges.ts";
import type { SketchProjection } from "./projection.ts";
import { outline, SHAPE_LABELS, type ProfileKind, type ShapeKind } from "./profiles.ts";
import { patternParamsProblem, turnAxisItem } from "./pattern-values.ts";
import { extrudeSketches, hasMoreProfiles, isMoreKeptKey, keptKey, MORE_PROFILES_LIMIT, profileParts, sameProfile, type ProfileRef } from "./extrude-profiles.ts";
import { splitsOf, splitsProblem } from "./splits.ts";
import { carryUnknown, FEATURE_KEYS, INTENT_KEYS, PRESET_PARAMETER_KEYS, PROFILE_KEYS } from "./unknown-fields.ts";

/** A ready-made outline on a plane (until the sketcher, step 21, adds sketches next to these). */
export interface ReadyProfile {
  id: string;
  kind: ProfileKind;
  width: number;
  depth: number;
  plane: Plane;
}

/** A sketch point, in mm in the sketch plane's own 2D frame (never world coordinates). */
export interface SketchPoint {
  id: string;
  x: number;
  y: number;
}

/** A sketch line between two of its sketch's points, named by id. */
export interface SketchLineCurve {
  id: string;
  kind: "line";
  start: string;
  end: string;
  /** A construction curve (47f): drawn dashed, left out of the outline, held by constraints and dimensions like any other. Absent for an ordinary curve. */
  construction?: true;
}

/** A sketch circle round one of its sketch's points, named by id, with its radius in mm (step 22b). */
export interface SketchCircleCurve {
  id: string;
  kind: "circle";
  centre: string;
  radius: number;
  /** A construction curve (47f): drawn dashed, left out of the outline, held by constraints and dimensions like any other. Absent for an ordinary curve. */
  construction?: true;
  /**
   * What the hole or peg it makes is for (FK2, version 14: an M3 bolt's clearance, a 6 mm pin's slide fit), so it can
   * be printed at the size that fits. The radius stays the design's size; the tag never changes it. Never on a
   * construction circle (it makes nothing). Absent when untagged.
   */
  fit?: Fit;
}

/**
 * A sketch arc from one of its sketch's points to another, counter-clockwise
 * round a third, all named by id (step 23a; Fusion's convention). The
 * centre is midway between the ends; the kernel holds that rule.
 */
export interface SketchArcCurve {
  id: string;
  kind: "arc";
  start: string;
  end: string;
  centre: string;
  /** A construction curve (47f): drawn dashed, left out of the outline, held by constraints and dimensions like any other. Absent for an ordinary curve. */
  construction?: true;
}

/**
 * A sketch constraint (step 47d2), on points by id: horizontal or vertical
 * keeps two points level or upright (a line's two ends when a line is
 * picked), coincident keeps two points in one place, fix holds a point
 * where it is. The sketch's points are always stored solved
 * (constraints.ts), so a fix needs no value of its own. Kept in the order
 * they were made, oldest first (the solver blames the oldest that fights).
 */
export type SketchConstraint =
  | { id: string; kind: "horizontal" | "vertical" | "coincident"; a: string; b: string }
  | { id: string; kind: "fix"; point: string }
  | SketchDistance
  | SketchDiameter;

/**
 * A dimension (step 47e): two points `value` mm apart, a line's length
 * (its start and end), the distance between two points, or an arc's
 * radius (its centre and start). Solved by the kernel with the others.
 */
export interface SketchDistance {
  id: string;
  kind: "distance";
  a: string;
  b: string;
  value: number;
}

/** A circle's diameter dimension (step 47e): the circle's radius is `value` / 2, and the solver counts one freedom fewer. */
export interface SketchDiameter {
  id: string;
  kind: "diameter";
  circle: string;
  value: number;
}

/** The smallest and largest dimension (mm): the kernel's MIN_FEATURE and the modelling range's width, as the solver takes them. */
export const DIMENSION_LIMITS = { min: 1e-3, max: 2e8 } as const;

/** The points a constraint names: two, one for a fix, none for a diameter (it names its circle). */
export const constraintPoints = (c: SketchConstraint): string[] => (c.kind === "fix" ? [c.point] : c.kind === "diameter" ? [] : [c.a, c.b]);

/**
 * Whether constraint `c` names only points in `follows` (points that follow a body: pinned or projected). From version 17
 * (issue #517) a constraint may name a followed point beside a point of the sketch's own, the solver fixing the followed one
 * where the body puts it; one naming only followed points (a side lying on the body, a Fix on a pinned point) holds nothing
 * the body doesn't and could only fight it, so none is kept.
 */
export const heldByBody = (c: SketchConstraint, follows: ReadonlySet<string>): boolean => {
  const points = constraintPoints(c);
  return points.length > 0 && points.every((p) => follows.has(p));
};

/** The points of sketch `s` that follow a body, read from data that may not be checked yet: pinned, or made by a projection. */
function followedIn(s: Sketch): Set<string> {
  const curves = new Map(s.curves.map((c) => [c.id, c]));
  // Read with ?. rather than "?? []" (mutation survivors 11-08: an empty list stood in by anything gives the same set).
  const follows = new Set(s.pins?.map((p) => p.point));
  s.projected?.forEach((p) => {
    const c = curves.get(p.made);
    for (const q of c === undefined ? [p.made] : c.kind === "line" ? [c.start, c.end] : c.kind === "circle" ? [c.centre] : [c.start, c.end, c.centre]) follows.add(q);
  });
  return follows;
}

/** The most constraints one sketch may hold: the solver's own limit (four a point at its 2,000 points). */
export const MAX_SKETCH_CONSTRAINTS = 8000;

/** A sketch's curves: lines, circles and arcs. */
export type SketchCurve = SketchLineCurve | SketchCircleCurve | SketchArcCurve;

/** The points a curve is drawn from: a line's two ends, a circle's centre, an arc's ends and centre. */
export const curvePoints = (c: SketchCurve): string[] => (c.kind === "line" ? [c.start, c.end] : c.kind === "circle" ? [c.centre] : [c.start, c.end, c.centre]);

/**
 * A sketch's content; its place in the build order and its plane are its
 * timeline item with the same id. The plane is an origin plane ("XY",
 * "XZ", "YZ") or, from step 26c, a face's name ("face:feature-2/end",
 * face-sketch.ts); a sketch on a face keeps here (`face`) the frame it was
 * drawn with, its side and, while the face is lost or ambiguous, the
 * placement it holds.
 */
export interface Sketch {
  id: string;
  points: SketchPoint[];
  curves: SketchCurve[];
  /** Its constraints, oldest first (step 47d2). */
  constraints: SketchConstraint[];
  /** Only for a sketch on a face (step 26c). */
  face?: SketchFace;
  /**
   * Only for a sketch on a construction plane (step 59a3): the frame it was
   * drawn with, squared (face-sketch.ts `squared`). The rebuild lays it on
   * the plane as the construction answers now (`frameNow`: its normal kept
   * on the side drawn, x turned the shortest way, the origin the plane's
   * nearest point to the world's origin), so the sketch never spins when
   * the plane tilts.
   */
  drawn?: Plane;
  /**
   * With `drawn` (Design data version 35, bug-reports #75 M2-7): the frame
   * of the body its plane goes with, as it was when drawn, so the sketch
   * goes with that body (construct-lay.ts); and `against` when it faced
   * against the plane's own normal. Left out on a plane made from no body.
   */
  drawnOn?: { body: BodyFrame; against?: true };
  /**
   * Its points pinned to a body's edges (face-edges.ts): to the face's
   * (step 26f), from 27c to any body's before it, on any plane; each point
   * once; left out when none are.
   */
  pins?: SketchPin[];
  /**
   * Edges of bodies before it projected into it (step 27d,
   * projection.ts), each with the curve or point it made in `curves` or
   * `points`, in the order they were projected; left out when none are.
   */
  projected?: SketchProjection[];
}

/**
 * An extrude's last shape (the owner's timeline rule, step 24d2): its
 * sketch's points and curves as they were just before the edit that lost
 * the sketch (deleted it, or left it with no outline). Saved in the
 * document's `kept`, by the extrude's id, while the sketch is lost, so the extrude
 * still builds, with a warning, after the file is opened again
 * (`rebuild.ts`, `settleKept`). Its ids are the sketch's old ones, so
 * the extrude's sides keep their names. A sketch not on XY keeps where it
 * lay too (step 26c: `placement`, an origin plane's frame or a face
 * sketch's placement just before), so the extrude stays where it was.
 */
export interface KeptShape {
  points: SketchPoint[];
  curves: SketchCurve[];
  placement?: SketchPlacement;
  /**
   * Whether `placement` is an origin plane's (XZ or YZ), from Design data version 33 (bug-reports #61 L3-1): such a
   * plane never moves, so an extrude on it has no base frame (rebuild.ts `baseOf`), kept or not. A face of a body can
   * lie in the very same frame and does move, so the frame alone doesn't tell. Left out in data from before.
   */
  origin?: true;
}

/** An extrude's kept shape, or undefined while its sketch makes an outline. */
export const keptOf = (doc: Pick<DesignDocument, "kept">, f: Feature): KeptShape | undefined => (doc.kept && Object.hasOwn(doc.kept, f.id) ? doc.kept[f.id] : undefined);

/** The origin planes a sketch can be on; a face's name is the other kind of plane (step 26c, face-sketch.ts). */
export const SKETCH_PLANES = ["XY", "XZ", "YZ"] as const;
export type SketchPlane = (typeof SKETCH_PLANES)[number];

/**
 * The most a design file holds (security audit S2): far above any real
 * part, but low enough that a file can't freeze the tab while it opens.
 * `items` counts the timeline, `profiles` the ready-made outlines,
 * `sketch` one sketch's (or kept shape's) points and curves together, and
 * `content` every sketch's and kept shape's points and curves together.
 * The kernel's own limit on one outline is 2,000 corners, so a sketch has
 * ten times that.
 */
export const DESIGN_LIMITS = { items: 5_000, profiles: 5_000, sketch: 20_000, content: 500_000, faces: 500_000 } as const;

/**
 * The highest id counter a file may hold: 2^52, half the safe integers, so the ids every later edit takes (a few
 * each) never pass Number.MAX_SAFE_INTEGER, where a saved design would no longer open (real-use hunt S3).
 */
export const MAX_NEXT_ID = 2 ** 52;

/**
 * The sizes a ready-made profile keeps (its width and depth), in mm: the panel's typed limits (typed-entry.ts
 * MIN_TYPED, MAX_TYPED), the kernel's MIN_FEATURE and MAX_SIZE. Kept here, not imported, so the reader loads without
 * the typing code; a test checks the two agree (save-load hunt B4). A box's, cylinder's or sphere's sizes and an
 * extrude's distance stay the kernel's to judge when it builds (the item fails in its words: reader-every-feature.test.ts);
 * a profile's are judged by `profileSizeRefused` (the rebuild fails the item in ours) and refused by edits, because the kernel builds a negative
 * width or depth, as a mirrored body. The reader takes them: Edit feature could save one before.
 */
export const PRESET_SIZE_LIMITS = { min: 1e-3, max: 1e6 } as const;

/** Whether `v` is a size a profile may keep: a number from PRESET_SIZE_LIMITS.min to .max mm (so above 0, never negative). */
const presetSized = (v: unknown): boolean => typeof v === "number" && v >= PRESET_SIZE_LIMITS.min && v <= PRESET_SIZE_LIMITS.max;

/**
 * An edit's profile sizes checked as `profileSizeRefused` checks a build's (save-load hunt B4): Edit feature passes a typed sign
 * on, and the kernel built a negative profile width as a mirrored body (the rebuild now fails such an item instead: `profileSizeRefused`).
 */
function checkProfileSizes(kind: ShapeKind, w: number, d: number): void {
  if (isPrimitive(kind)) return;
  for (const [name, v] of [["width", w], ["depth", d]] as const) if (!presetSized(v)) throw new Error(`The ${name} must be from ${PRESET_SIZE_LIMITS.min} to ${PRESET_SIZE_LIMITS.max} mm, not ${shown(v)}`);
}

/**
 * `nextId`, the counter after an edit took its ids, refused past MAX_NEXT_ID: every design that opens still opens
 * after any edit, and one at the top says so instead of saving a file that would not open again (real-use hunt S3).
 */
export function counted(nextId: number): number {
  if (!(nextId <= MAX_NEXT_ID)) throw new Error(`This design has used every id it can hold (${MAX_NEXT_ID}), so nothing more can be added to it`);
  return nextId;
}

/**
 * `nextBody` after an edit numbered its bodies, refused past MAX_NEXT_ID as `counted` refuses ids: the reader takes
 * no more, so a design that opens still opens after adding bodies (save-load hunt B1).
 */
export function countedBodies(nextBody: number): number {
  if (!(nextBody <= MAX_NEXT_ID)) throw new Error(`This design has numbered every body it can hold (${MAX_NEXT_ID}), so no more bodies can be added to it`);
  return nextBody;
}

/**
 * The rollback marker: the id of the last item built, or "start" when
 * nothing is; left out when everything is built (docs/project-format.md).
 */
export type Marker = string;

export interface DesignDocument {
  /** Version of this part of the project file (see docs/project-format.md). */
  version: 38;
  /** The number the next new id gets. Ids are never reused, even after a delete (docs/document-model.md, section 2). */
  nextId: number;
  profiles: ReadyProfile[];
  sketches: Sketch[];
  timeline: { features: Feature[]; marker?: Marker };
  /** Each extrude's kept shape while its sketch is lost (24d2), by the extrude's id; left out when there is none. */
  kept?: Record<string, KeptShape>;
  /**
   * Every body's id and number (35e, `numberBodies`), in the order they
   * were given. A document read from a file always has them all, and an
   * edit that makes a body numbers it; left out (with `nextBody`) only in
   * data written by hand or by a test, numbered as version 4 data is when
   * read.
   */
  bodies?: BodyRecord[];
  /** The number the next new body gets ("Body 4"): above every number given, even a deleted body's. */
  nextBody?: number;
  /**
   * What the browser's eyes hide (U0f3; Ben 2026-10-29, an eye on
   * everything): bodies by their body ids ("body:feature-3", version 6,
   * step 35ec; version 5 listed their items' ids) and sketches by their
   * items' ids, in timeline order (`eyeOrder`), then the origin's axes
   * ("origin-x"…) and the folders ("folder-bodies"…) whose eyes are shut,
   * in EYE_ROWS' order; left out when nothing is hidden.
   */
  hidden?: string[];
  /** The origin's planes shown by their eyes ("origin-xy"…, in ORIGIN_PLANES' order), hidden at first as in Fusion; left out when none shows. */
  shownPlanes?: string[];
  /**
   * Each body's own colour (step 66b, version 31), by its body id, as "#rrggbb" in lower case (body-colour.ts
   * `setBodyColour`); a body not listed shows the app's grey. Left out when no body has one.
   */
  colours?: Record<string, string>;
}

/** Whether `id` has its own eye shut (U0f3): a solid feature's body or a sketch built as ever, but not drawn, picked or exported as a whole; an axis or a folder hidden. */
export const isHidden = (doc: Pick<DesignDocument, "hidden">, id: string): boolean => doc.hidden?.includes(id) ?? false;

/** The origin's axes with an eye, X, Y then Z: shown at first. */
export const ORIGIN_AXES = ["origin-x", "origin-y", "origin-z"] as const;
/** The origin's planes with an eye: hidden at first (Fusion's). */
export const ORIGIN_PLANES = ["origin-xy", "origin-xz", "origin-yz"] as const;
/** The browser's folders with an eye: shut, it hides every row in it (the Timeline lists items, not things drawn; the Profiles are drawn by nothing). */
export const EYE_FOLDERS = { bodies: "folder-bodies", sketches: "folder-sketches", origin: "folder-origin", constructions: "folder-constructions" } as const;
/** Every id `hidden` may list that is not a timeline item's, in the order it lists them. */
export const EYE_ROWS: readonly string[] = [...ORIGIN_AXES, ...Object.values(EYE_FOLDERS)];

/** Whether body `bodyId` ("body:feature-3", 35eb) is hidden: its own eye shut (listed by its body id, version 6), or the Bodies folder's. Bad input throws: an id `bodyIdOf` never makes. */
export function bodyHidden(doc: Pick<DesignDocument, "hidden">, bodyId: string): boolean {
  if (bodyItem(bodyId) === null) throw new Error(`${JSON.stringify(bodyId)} is not a body id`);
  return isHidden(doc, bodyId) || isHidden(doc, EYE_FOLDERS.bodies);
}

/**
 * The ids `hidden` lists, in its order (version 6): for each timeline item
 * in turn its own id (a sketch's eye), then the bodies it made by body id
 * (its own, "body:feature-3", then its pieces in the order `bodies` numbers
 * them, 35ec), then the origin's axes and the folders in EYE_ROWS' order.
 * Ids `shut` holds that none of these is are left out.
 */
export function eyeOrder(doc: Pick<DesignDocument, "timeline" | "bodies">, shut: ReadonlySet<string>): string[] {
  const pieces = new Map<string, string[]>();
  for (const b of doc.bodies ?? []) {
    const maker = bodyItem(b.id);
    if (maker !== null && b.id !== bodyIdOf(maker)) pieces.set(maker, [...(pieces.get(maker) ?? []), b.id]);
  }
  const listed = doc.timeline.features.flatMap((f) => [f.id, bodyIdOf(f.id), ...(pieces.get(f.id) ?? [])]);
  return [...listed, ...EYE_ROWS].filter((id) => shut.has(id));
}
/** Whether construction `id` is hidden (59a3): its own eye shut, or the Construction folder's. */
export const constructHidden = (doc: Pick<DesignDocument, "hidden">, id: string): boolean => isHidden(doc, id) || isHidden(doc, EYE_FOLDERS.constructions);
/** Whether sketch `id` is hidden: its own eye shut (an extrude of it shuts it, as Fusion does), or the Sketches folder's. */
export const sketchHidden = (doc: Pick<DesignDocument, "hidden">, id: string): boolean => isHidden(doc, id) || isHidden(doc, EYE_FOLDERS.sketches);
/** Whether an origin axis or plane is drawn: an axis unless its eye is shut, a plane only once its eye is opened; neither while the Origin folder's is shut. */
export function originDrawn(doc: Pick<DesignDocument, "hidden" | "shownPlanes">, id: string): boolean {
  if (isHidden(doc, EYE_FOLDERS.origin)) return false;
  return (ORIGIN_PLANES as readonly string[]).includes(id) ? (doc.shownPlanes?.includes(id) ?? false) : !isHidden(doc, id);
}

const profileNames: Record<ProfileKind, string> = {
  "l-bracket": "L-bracket",
  plate: "Plate with two round holes",
  slot: "Slot with round ends",
  star: "Star",
};

/** "40 × 30 × 20": numbers as typed, so the summary matches the panel. */
const dims = (...ns: number[]) => ns.map(String).join(" × ");

/** One profile's display name, e.g. "L-bracket profile". */
export const profileLabel = (p: ReadyProfile) => `${profileNames[p.kind]} profile`;

const SHAPE_TYPES = { box: "box", cylinder: "cylinder", sphere: "sphere" } as const;
const isPrimitive = (kind: ShapeKind): kind is keyof typeof SHAPE_TYPES => Object.hasOwn(SHAPE_TYPES, kind);

/**
 * A name folded for comparing: two items' names must differ, ignoring case
 * ("Box 1" and "box 1" are one name), since messages name items by them
 * (U0e: "Delete Box 1"), and ignoring how its letters are spelled in code
 * points: "Café" with é as one (U+00E9) or as e and a combining accent
 * (U+0301) reads the same, so it is one name (NFC, app sweep 2026-10-28,
 * finding 18). Look-alikes of other kinds (a zero-width space, a
 * right-to-left mark) stay apart: the owner's call.
 */
export const nameKey = (name: string): string => name.toLowerCase().normalize("NFC");

/** Every timeline item's name (`nameKey`), but item `except`'s. */
export function takenNames(doc: Pick<DesignDocument, "timeline">, except?: string): Set<string> {
  const taken = new Set<string>();
  for (const f of doc.timeline.features) if (f.id !== except && typeof f.provenance?.self?.label === "string") taken.add(nameKey(f.provenance.self.label));
  return taken;
}

/**
 * A new item's short name: `base` and the first number from `count + 1`
 * whose name no item has (`taken`, from `takenNames`), the way Sketch n and
 * Extrude n are named: "Box 3" for a third box, "Box 4" when "Box 3" is
 * taken (U0e).
 */
export function freshName(base: string, count: number, taken: ReadonlySet<string>): string {
  let n = count + 1;
  while (taken.has(nameKey(`${base} ${n}`))) n++;
  return `${base} ${n}`;
}

/** The preset shape each solid feature is ("box", "slot"…), null for a sketch or an extrude of one; the profiles looked up once. */
export function presetKinds(doc: Pick<DesignDocument, "profiles">): (f: Feature) => ShapeKind | null {
  const profiles = new Map<unknown, ShapeKind>();
  for (const p of doc.profiles) if (!profiles.has(p.id)) profiles.set(p.id, p.kind);
  return (f) => {
    if (!makesBody(f) || isSketchExtrude(f)) return null;
    if (isPrimitive(f.intent.type as ShapeKind)) return f.intent.type as ShapeKind;
    return f.intent.type === "extrude" ? (profiles.get(f.intent.parameters.profile) ?? null) : null;
  };
}

/** A new preset's short name ("Box 3", `freshName`), counting the presets of its shape there are, but item `except`. */
function presetName(doc: DesignDocument, kind: ShapeKind, except?: string): string {
  const kindOf = presetKinds(doc);
  const count = doc.timeline.features.filter((f) => f.id !== except && kindOf(f) === kind).length;
  return freshName(SHAPE_LABELS[kind], count, takenNames(doc, except));
}

/** Whether `label` is the short name a preset of shape `kind` is given ("Box 3"), not one the user typed. */
const isShapeName = (label: string, kind: ShapeKind): boolean => label.startsWith(`${SHAPE_LABELS[kind]} `) && /^[1-9]\d*$/.test(label.slice(SHAPE_LABELS[kind].length + 1));

/**
 * The features with item `id` named `label`, and every copy of its name in
 * the others' provenance (`from`: a sketch on its face, an extrude of it)
 * following, so a deleted item is remembered by its name now.
 */
export function relabelled(features: readonly Feature[], id: string, label: string): Feature[] {
  return features.map((f) => {
    const own = f.id === id;
    const from = f.provenance.from.some((p) => p.workspace === "design" && p.id === id) ? f.provenance.from.map((p) => (p.workspace === "design" && p.id === id ? { ...p, label } : p)) : f.provenance.from;
    if (!own && from === f.provenance.from) return f;
    return { ...f, provenance: { ...f.provenance, self: own ? { ...f.provenance.self, label } : f.provenance.self, from } };
  });
}

/**
 * A preset's feature with this id and short name (`label`, "Box 1"), and
 * the ready-made profile it extrudes (with `profileId`) for a profile shape.
 * Boxes, cylinders and spheres are primitives (a cylinder's or sphere's
 * width is its diameter); other shapes extrude a ready-made profile by the
 * height. Every one rests on the XY floor when made (Ben, 2026-10-28): a
 * box, cylinder or profile is built standing on it, and a sphere, which
 * the kernel builds round the origin, keeps its centre's height `centreZ`,
 * its radius (`centre`; from `changePreset` the old sphere's, so a later
 * size change grows it about its centre and may take it below the floor:
 * never snapped back; null for a sphere made before, kept round the origin).
 */
function presetFeature(id: string, label: string, profileId: string | undefined, kind: ShapeKind, w: number, d: number, h: number, centre: number | null = w / 2): { feature: Feature; profile?: ReadyProfile } {
  const feature = (intent: Feature["intent"], dependsOn: string[] = [], from: Feature["provenance"]["from"] = []): Feature => ({
    id,
    intent,
    provenance: { self: { workspace: "design", id, label }, from },
    dependsOn,
    suppressed: false,
  });
  if (kind === "box") return { feature: feature({ type: "box", parameters: { width: w, depth: d, height: h }, summary: `Box: ${dims(w, d, h)} mm` }) };
  if (kind === "cylinder") return { feature: feature({ type: "cylinder", parameters: { diameter: w, height: h }, summary: `Cylinder: ⌀${dims(w)} × ${h} mm` }) };
  if (kind === "sphere") return { feature: feature({ type: "sphere", parameters: centre === null ? { diameter: w } : { diameter: w, centreZ: centre }, summary: `Sphere: ⌀${w} mm` }) };
  if (profileId === undefined) throw new Error(`a ${kind} preset needs a profile id`);
  const profile: ReadyProfile = { id: profileId, kind, width: w, depth: d, plane: XY_PLANE };
  return {
    profile,
    feature: feature(
      { type: "extrude", parameters: { profile: profile.id, distance: h }, summary: `Extrude: ${profileLabel(profile)} ${dims(w, d)} mm, by ${h} mm` },
      [profile.id],
      [{ workspace: "design", id: profile.id, label: profileLabel(profile) }],
    ),
  };
}

/** The document for a new project: one preset, feature-1 named "<Shape> 1" (and profile-1 for a profile shape), the counter at 2. */
export function partDocument(kind: ShapeKind, w: number, d: number, h: number): DesignDocument {
  const { feature, profile } = presetFeature("feature-1", `${SHAPE_LABELS[kind]} 1`, "profile-1", kind, w, d, h);
  return numberBodies({ version: DESIGN_VERSION, nextId: 2, profiles: profile ? [profile] : [], sketches: [], timeline: { features: [feature] } });
}

/** The index a new timeline item goes in at: just after the marker, first when it is at the start, else last. */
export function insertAt(doc: DesignDocument): number {
  const { features, marker } = doc.timeline;
  if (marker === undefined) return features.length;
  if (marker === "start") return 0;
  return features.findIndex((f) => f.id === marker) + 1;
}

/** The timeline with a new item put in at the marker (insertAt); the marker, when there is one, moves onto it. */
export function insertItem(doc: DesignDocument, item: Feature): DesignDocument["timeline"] {
  const features = [...doc.timeline.features];
  features.splice(insertAt(doc), 0, item);
  return doc.timeline.marker === undefined ? { ...doc.timeline, features } : { ...doc.timeline, features, marker: item.id };
}

/**
 * A new preset feature (a new body), its ids from the counter, put in at
 * the marker, named for its shape ("Box 2", `presetName`). A profile shape
 * takes a second id for its ready-made profile.
 */
export function insertPreset(doc: DesignDocument, kind: ShapeKind, w: number, d: number, h: number): { doc: DesignDocument; id: string } {
  checkProfileSizes(kind, w, d);
  let nextId = doc.nextId;
  const id = `feature-${nextId++}`;
  const { feature, profile } = presetFeature(id, presetName(doc, kind), isPrimitive(kind) ? undefined : `profile-${nextId++}`, kind, w, d, h);
  return { id, doc: numberBodies({ ...doc, nextId: counted(nextId), profiles: profile ? [...doc.profiles, profile] : doc.profiles, timeline: insertItem(doc, feature) }) };
}

/**
 * The document with the preset feature `id` changed to this shape and
 * these sizes: the same feature, so it keeps its id, its place and its
 * profile's id (a profile shape that had none takes one from the counter;
 * a profile no feature uses any more goes). It keeps its name, but for
 * the short name of its old shape when the shape changes: "Box 1" made a
 * cylinder is the next cylinder's name ("Cylinder 1"), a name the user
 * gave stays (U0e), and the copies of it follow (`relabelled`).
 */
export function changePreset(doc: DesignDocument, id: string, kind: ShapeKind, w: number, d: number, h: number): DesignDocument {
  const old = doc.timeline.features.find((f) => f.id === id);
  if (!old || !ownShape(old) || isSketchExtrude(old)) throw new Error(`there is no preset ${shown(id)} in the design`);
  // A profile size outside PRESET_SIZE_LIMITS is not refused here: Edit feature's OK refuses it in words through
  // `refusedSizes` (feature-edit.ts), and an item holding one fails when it builds (`profileSizeRefused`).
  let nextId = doc.nextId;
  const oldProfile = old.dependsOn.find((p) => doc.profiles.some((x) => x.id === p));
  const oldKind = presetKinds(doc)(old);
  const label = oldKind !== null && oldKind !== kind && isShapeName(old.provenance.self.label, oldKind) ? presetName(doc, kind, id) : old.provenance.self.label;
  const keptCentre = old.intent.type === "sphere" ? (centreOf(old) ?? null) : undefined;
  const made = presetFeature(id, label, isPrimitive(kind) ? undefined : (oldProfile ?? `profile-${nextId++}`), kind, w, d, h, keptCentre);
  // The same item, so the fields a newer SpindleLabs wrote on it, its intent, its parameters and its profile stay (.spindle plan PR 2).
  const intent = carryUnknown({ ...made.feature.intent, parameters: carryUnknown(made.feature.intent.parameters, old.intent.parameters, PRESET_PARAMETER_KEYS) }, old.intent, INTENT_KEYS);
  const feature = carryUnknown({ ...made.feature, intent }, old, FEATURE_KEYS);
  const profile = made.profile && carryUnknown(made.profile, doc.profiles.find((p) => p.id === made.profile!.id), PROFILE_KEYS);
  const changed = doc.timeline.features.map((f) => (f === old ? { ...feature, suppressed: old.suppressed } : f));
  const features = label === old.provenance.self.label ? changed : relabelled(changed, id, label);
  const used = new Set(features.flatMap((f) => f.dependsOn));
  const kept = doc.profiles.flatMap((p) => (p.id === profile?.id ? [profile] : p.id !== oldProfile || used.has(p.id) ? [p] : []));
  const profiles = profile && !kept.includes(profile) ? [...kept, profile] : kept;
  return { ...doc, nextId: counted(nextId), profiles, timeline: { ...doc.timeline, features } };
}

/**
 * The document after the panel or set_part asks for this shape and these
 * sizes: the part (`partFeature`) changed in place when it is a preset,
 * else (an extrude of a sketch, or no part at all: 24f4) a new preset
 * feature put in at the marker, so nothing already in the timeline is
 * replaced. The counter never goes back.
 */
export function withPart(previous: DesignDocument | null | undefined, kind: ShapeKind, w: number, d: number, h: number): DesignDocument {
  if (!previous) return partDocument(kind, w, d, h);
  return withPartAt(previous, partFeature(previous), kind, w, d, h).doc;
}

/**
 * withPart on `part`, the body the panel's size boxes describe (the
 * selected one, workspace.ts; the last, `partFeature`, for withPart):
 * changed in place when it is a preset, else (an extrude of a sketch, or
 * null) a new preset put in at the marker. With the id of the body these
 * sizes now are: `part`'s own, or the new one's.
 */
export function withPartAt(previous: DesignDocument, part: Feature | null, kind: ShapeKind, w: number, d: number, h: number): { doc: DesignDocument; id: string } {
  return part === null || isSketchExtrude(part) ? insertPreset(previous, kind, w, d, h) : { doc: changePreset(previous, part.id, kind, w, d, h), id: part.id };
}

/**
 * An extrude of a sketch (step 21d): `{ sketch, distance }`, its outline
 * found by the kernel from the sketch each time it is built. An extrude of
 * a ready-made profile names a `profile` instead.
 */
export const isSketchExtrude = (f: Feature) => f.intent.type === "extrude" && Object.hasOwn(f.intent.parameters, "sketch");

/** A sketch's timeline item: it places the sketch in the build order and names its plane; it builds no solid. */
export const isSketchItem = (f: Feature) => f.intent.type === "sketch";

/**
 * A Move (step 35e2): moves and turns the bodies it depends on (`dependsOn`,
 * each a body made before it) from its place in the timeline on; it makes
 * no body of its own. Its numbers are `MOVE_PARAMS` (move.ts).
 */
export const isMoveItem = (f: Feature) => f.intent.type === "move";

/**
 * A Combine (step 35f1): Join, Cut or Intersect of its target body with
 * its tool bodies (`COMBINE_PARAMS`, every body one made before it), in
 * the order picked. The target's result keeps the target's id, any other
 * piece is `body:<the Combine>/piece:<k>` (rule 1), and the tools are used
 * up unless `keepTools`. It depends on the items that made those bodies,
 * as a Move does, and makes no body under its own id.
 */
export const isCombineItem = (f: Feature) => f.intent.type === "combine";

/** Combine's operations, as the panel names them. */
export const COMBINE_OPERATIONS = ["join", "cut", "intersect"] as const;
export type CombineOperation = (typeof COMBINE_OPERATIONS)[number];

/** A Combine's parameters, all in every Combine. */
export const COMBINE_PARAMS = ["target", "tools", "operation", "keepTools"] as const;

/** Whether an item keeps the pieces that came off a body it works on as `splits` (version 35, splits.ts): a Duplicate, a Pattern, a Combine or an extrude with an operation (a Move holds them as bodies). */
export const keepsSplits = (f: Feature) => isDuplicateItem(f) || isPatternItem(f) || isCombineItem(f) || isOperationExtrude(f);

/**
 * A Chamfer (step 44a; Design data version 24): straight edges of one body
 * made before it (`body`, by body id) cut back flat `distance` mm along
 * both faces; with `second`, that far along the second face instead, or
 * with `angle`, leaning that many degrees off the first face (never both);
 * measured from the other face first when `flip`. Its
 * `edges` are held by their design-wide names (rule 5, as a pin on a
 * Combine's result holds one: design-edges.ts `heldEdgeName`), so they are
 * found again however the body was made and whatever was edited before.
 * The chamfered body keeps the body's id, as a Move's does; the new face of
 * its k-th edge is `face:<the Chamfer>/chamfer:<k>` (counted from 1). It
 * depends on the item that made its body, as a Move does, and makes no
 * body of its own.
 */
export const isChamferItem = (f: Feature) => f.intent.type === "chamfer";

/** A Chamfer's parameters in every Chamfer; at most one of `CHAMFER_SIZE_EXTRAS` may join them. */
export const CHAMFER_PARAMS = ["body", "edges", "distance", "flip"] as const;

/** A Chamfer's optional second size: `second` (two distances) or `angle` (a distance and an angle). */
export const CHAMFER_SIZE_EXTRAS = ["second", "angle"] as const;

/**
 * A Chamfer's size in the kernel's own form (core's `ChamferSize`):
 * `{ equal: d }` d back along both faces; `{ two: [d1, d2] }` d1 along the
 * first face, d2 along the second; `{ angle: [d, degrees] }` d along the
 * first face, leaning that many degrees off it. Millimetres and degrees.
 */
export type ChamferSizing = { equal: number } | { two: [number, number] } | { angle: [number, number] };

/** The most a chamfer's distance can be (the kernel's model space, 1 km), in mm. */
export const CHAMFER_MAX = 1_000_000;

/** A Chamfer's body, held edge names, size and flip, and the faces its first distances are along once a rebuild has kept them (`sides`, one for each edge). */
export function chamferOf(f: Feature): { body: string; edges: string[]; size: ChamferSizing; flip: boolean; sides?: string[] } {
  const p = f.intent.parameters;
  const d = p.distance as number;
  const size: ChamferSizing = typeof p.second === "number" ? { two: [d, p.second] } : typeof p.angle === "number" ? { angle: [d, p.angle] } : { equal: d };
  return { body: p.body as string, edges: [...(p.edges as string[])], size, flip: p.flip === true, ...(Array.isArray(p.sides) && { sides: [...(p.sides as string[])] }) };
}

/**
 * A Pattern (step 61; Design data version 25): copies of bodies made before
 * it (`bodies`, by body id, in the order picked) in a row, a grid or round an
 * axis (pattern-values.ts `PatternValues`; counts include the original). The
 * bodies stay as they were; the copies are its pieces, `body:<the
 * Pattern>/piece:<k>` (each body's copies in turn, in the kernel's order),
 * numbered when first built. With `join`, each body's copies are joined to
 * it as a Combine's Join does: the joined body keeps the body's id, a copy
 * that meets nothing stays a piece. It depends on the items that made its
 * bodies, as a Move does, and makes no body under its own id.
 */
export const isPatternItem = (f: Feature) => f.intent.type === "pattern";

/**
 * A Shell (step 35h2c; Design data version 27): one body made before it
 * (`body`, by body id) hollowed out, walls `thickness` mm thick inside it,
 * the `faces` named left open (none: a sealed hollow inside). Its faces are
 * held by their design-wide names (each the name the screen shows the face
 * by), so they are found again however the body was made and whatever was
 * edited before. The shelled body keeps the body's id, as a Cut's target
 * does; when the walls fall apart into several pieces (both caps of a
 * prism open), the others are `body:<the Shell>/piece:<k>`, numbered and
 * remembered as a Cut's pieces are. The inside wall moved in from the face
 * named n is `face:<the Shell>/inside:<n escaped>`, so a sketch on it
 * follows that face. It depends on the item that made its body, as a Move
 * does, and makes no body of its own.
 */
export const isShellItem = (f: Feature) => f.intent.type === "shell";

/** A Shell's parameters, all in every Shell. */
export const SHELL_PARAMS = ["body", "faces", "thickness"] as const;

/** The thinnest and thickest a Shell's walls can be (the kernel's MIN_FEATURE, 1 um, and model space, 1 km), in mm, both allowed. */
export const SHELL_MIN = 0.001;
export const SHELL_MAX = 1_000_000;

/** A Shell's body, held open face names (in the order picked) and wall thickness. */
export function shellOf(f: Feature): { body: string; faces: string[]; thickness: number } {
  const p = f.intent.parameters;
  return { body: p.body as string, faces: [...(p.faces as string[])], thickness: p.thickness as number };
}

/** The name of a Shell's inside wall moved in from the face named `face` (`isShellItem`). */
export const insideWallName = (shell: string, face: string): string => `face:${encodeURIComponent(shell)}/inside:${encodeURIComponent(face)}`;

/** Why a Shell's wall thickness can't be, in words, or null: a number from SHELL_MIN to SHELL_MAX mm. */
export function shellThicknessProblem(t: unknown): string | null {
  if (isFiniteNumber(t) && t >= SHELL_MIN && t <= SHELL_MAX) return null;
  return `its wall thickness ${typeof t === "string" ? JSON.stringify(t) : shown(t)} is not from ${SHELL_MIN} to ${SHELL_MAX} mm`;
}

/** Whether an item leaves a body that only the kernel holds, with no spec to build it from (a Combine's or operation extrude's pieces, a Chamfer's body): its files are asked of the kernel by body. */
export const kernelHeld = (f: Feature) => makesPieces(f) || isChamferItem(f);

/** Whether an item works on bodies other items made (a Move, a Combine, a Chamfer, a Pattern, a Shell), depending on those items, rather than making one of its own. */
export const actsOnBodies = (f: Feature) => isMoveItem(f) || isCombineItem(f) || isChamferItem(f) || isPatternItem(f) || isShellItem(f);

/**
 * An extrude of a sketch with an operation (Fusion's Join, Cut and
 * Intersect in Extrude's panel; Design data version 10): `operation` and
 * `bodies`, the bodies it works on (body ids, each made before it, in the
 * order picked). Its own body never stays a body of that id: Join puts it
 * and the bodies picked together, each piece holding any of them keeping
 * the id of the earliest made one it holds (docs/document-model.md section
 * 8; the others' ids are gone), Cut takes it out of each body picked,
 * Intersect keeps only what each body picked shares with it, each keeping
 * its id. A piece of a Join holding only the extrude is the extrude's own
 * body, `body:<the extrude>` (version 16; when there are several, the
 * first by rank keeps it and the others are numbered as a Cut's), and any
 * other piece (one a Cut splits off) is `body:<the extrude>/piece:<k>`,
 * remembered by its faces as a Combine's (version 13's `faces`). It depends on its
 * sketch, then on the items that made its bodies. Without `operation` an
 * extrude is a new body, as before version 10.
 */
export const isOperationExtrude = (f: Feature) => isSketchExtrude(f) && Object.hasOwn(f.intent.parameters, "operation");

/** An extrude's operation and the bodies it works on (body ids, in the order picked); null for an extrude that is a new body (or any other item). */
export function extrudeOperation(f: Feature): { operation: CombineOperation; bodies: string[] } | null {
  if (!isOperationExtrude(f)) return null;
  const p = f.intent.parameters;
  return { operation: p.operation as CombineOperation, bodies: [...(p.bodies as string[])] };
}

/** The items that made an operation extrude's bodies, each once, in the order picked. */
export const operationMakers = (f: Feature): string[] => [...new Set((extrudeOperation(f)?.bodies ?? []).map((b) => bodyItem(b)!))];

/** The item whose face an extrude goes up to (version 37, extrude-end.ts), or none. */
export function endItems(f: Feature): string[] {
  const to = isSketchExtrude(f) && isFacePlane(f.intent.parameters.to) ? faceFeature(f.intent.parameters.to) : null;
  return to === null ? [] : [to];
}

/** What an extrude of a sketch depends on: its sketches, the items that made the bodies it works on, then the item whose face it goes up to unless it is one of those. */
export function extrudeInputs(f: Feature): string[] {
  const own = [...extrudeSketches(f), ...operationMakers(f)];
  return [...own, ...endItems(f).filter((id) => !own.includes(id))];
}

/** Whether an item can leave pieces (`body:<it>/piece:<k>`): a Combine, an extrude with an operation or of several profiles, a Pattern (its copies), a Shell, or a Duplicate of a body that came apart since (`splits`). */
export const makesPieces = (f: Feature) => (isDuplicateItem(f) && splitsOf(f).length > 0) || isCombineItem(f) || isPatternItem(f) || isShellItem(f) || isOperationExtrude(f) || (isSketchExtrude(f) && hasMoreProfiles(f));

/** Whether an item is an Extrude Join (version 10), whose own body (version 16) is the piece of its result holding only the extrude. */
export const isExtrudeJoin = (f: Feature) => isOperationExtrude(f) && f.intent.parameters.operation === "join";

/**
 * Whether body `bodyId` of item `item` is one the bodies list numbers only
 * once a rebuild makes it (35f1): a piece, or (version 16) an Extrude
 * Join's own body, `body:<the extrude>`, the piece holding only the
 * extrude. Such a body is a body of the design while the list numbers it.
 */
export const numberedWhenBuilt = (bodyId: string, item: Feature | undefined): boolean => isPiece(bodyId) || (item !== undefined && bodyId === bodyIdOf(item.id) && isExtrudeJoin(item));

/**
 * A construction plane, axis or point (step 59a1; Design data version 26):
 * `make` a kind of construct-data.ts `CONSTRUCT_KINDS`, `inputs` what it is
 * made from by slot, each a name (construct-data.ts: an origin plane, axis or
 * point, a face, an edge, a corner or an earlier construction), the number
 * its kind needs (`distance` in mm or `angle` in degrees), and `answer`, its
 * last answer, where it is held when a name is lost (rebuild.ts
 * `constructRun`; `followedDoc` keeps it up to date). It makes no body, and
 * depends on exactly the items its names are named after (`constructInputs`).
 */
export const isConstructItem = (f: Feature) => f.intent.type === "construct";

/** A construction's kind, names by slot, number and last answer, which way its line runs and the body it goes with. */
export function constructOf(f: Feature): ConstructParams {
  const p = f.intent.parameters;
  return { make: p.make as ConstructKind, inputs: { ...(p.inputs as unknown as Record<string, string>) }, ...(typeof p.distance === "number" && { distance: p.distance }), ...(typeof p.angle === "number" && { angle: p.angle }), answer: p.answer as unknown as ConstructAnswer, ...(isRecord(p.way) && { way: p.way as LineWay }), ...(isRecord(p.base) && { base: p.base as unknown as ConstructBase }) };
}

/** A construction's parameters: always these, the number its kind needs (`distance` or `angle`), and once a rebuild found them, `way` when its line is a straight edge and `base` when it is made from a body. */
export const CONSTRUCT_PARAMS = ["make", "inputs", "answer"] as const;

/** Whether an item makes a body of its own: anything but a sketch, a construction, a Move, a Combine or an extrude with an operation (a Duplicate's copy is its own body). */
export const makesBody = (f: Feature) => !isSketchItem(f) && !isConstructItem(f) && !actsOnBodies(f) && !isOperationExtrude(f);

/** Whether an item's own faces can be named in the design (pinned to, projected): one that makes a body, or an extrude with an operation (its faces carried onto the bodies it joined or cut). */
const namesOwnBodyFaces = (f: Feature) => makesBody(f) || isOperationExtrude(f);

/**
 * Whether a sketch can go on a face named after this item: one whose own faces are named (`namesOwnBodyFaces`), or
 * (Ben 2026-11-16) a Chamfer, whose new faces are `face:<the Chamfer>/chamfer:<k>` on the body it cut (rebuild.ts
 * `chamferRun`), found again by that name across the design as any face is.
 */
export const hasOwnFaces = (f: Feature) => namesOwnBodyFaces(f) || isChamferItem(f) || isShellItem(f);
// A Shell's inside walls are `face:<the Shell>/inside:<n>` (step 35h2c), sketched on as a Chamfer's faces are.

/**
 * A Duplicate (step 35e2): a copy of one body made before it (its `body`,
 * by body id), where that body is at the Duplicate's place in the timeline.
 * The copy is a body of its own, `body:<the Duplicate>`, numbered like any
 * (`makesBody`), its faces named by the Duplicate as an extrude's are by
 * the extrude; it follows its source (an edit to the source's sizes
 * changes the copy too) but not what is done to the source after it. It
 * depends on the item that made its body, as a Move does.
 */
export const isDuplicateItem = (f: Feature) => f.intent.type === "duplicate";

/** The body a Duplicate copies, by body id. */
export const duplicatedBody = (f: Feature): string => f.intent.parameters.body as string;

/** Whether an item is built from bodies other items made: a Move, a Combine or a Duplicate. */
export const onBodies = (f: Feature) => actsOnBodies(f) || isDuplicateItem(f);

/** Whether an item's body is a shape of its own (a preset, an extrude), with sizes to edit: every item that makes a body but a Duplicate, whose body is a copy. */
export const ownShape = (f: Feature) => makesBody(f) && !isDuplicateItem(f);

/** A Combine's bodies by body id: its target, then its tools in the order picked. */
export function combineBodies(f: Feature): { target: string; tools: string[]; operation: CombineOperation; keepTools: boolean } {
  const p = f.intent.parameters;
  return { target: p.target as string, tools: [...(p.tools as string[])], operation: p.operation as CombineOperation, keepTools: p.keepTools === true };
}

/**
 * A body's own id and the number people read in "Body 3" (step 35e;
 * docs/document-model.md, section 8, rule 1). The id is the body's, not
 * a feature's: `body:<the item that first made it>` (a Combine at 35f can
 * leave pieces with ids of their own). The number is given once, when the
 * body first appears, and stored, so a reorder, a suppress or a body
 * before it failing never renumbers it.
 */
export interface BodyRecord {
  id: string;
  number: number;
  /**
   * A piece only (hunt 11-06, version 13): the shown names of its faces as
   * the item that made it made it when it was first numbered, sorted, each
   * once. A rebuild keeps the piece's id on the piece with these faces, so
   * an earlier edit never moves the number to another piece silently.
   */
  faces?: string[];
}

/** The id of the body item `featureId` makes (rule 1): "body:feature-3". */
export const bodyIdOf = (featureId: string) => `body:${featureId}`;

/**
 * The item that made a body ("body:feature-3" → "feature-3"), the inverse
 * of `bodyIdOf`; for a piece a feature split off a body (rule 1, 35ec:
 * "body:feature-5/piece:2", k a counting number written without leading
 * zeros) the feature that split it, "feature-5"; null for anything else
 * (35eb). Since version 6 a file lists bodies (the eyes, a Move's) by
 * these ids.
 */
export function bodyItem(bodyId: string): string | null {
  const m = /^body:([^:/]+)(?:\/piece:([1-9][0-9]*))?$/.exec(bodyId);
  return m === null || (m[2] !== undefined && !Number.isSafeInteger(Number(m[2]))) ? null : m[1];
}

/** Whether `bodyId` is a piece's id ("body:feature-5/piece:2"), not the body an item made itself. */
export const isPiece = (bodyId: string): boolean => bodyItem(bodyId) !== null && bodyId.includes("/");

/**
 * The document with every body numbered (`bodies`, `nextBody`): a body
 * with no number yet gets the next one, ones that build first, each in
 * timeline order (so a version 4 file's bodies keep the numbers it showed,
 * "Body n" by place among the bodies that build, and then the suppressed
 * and rolled-back ones follow); a body whose item is deleted loses its
 * number, which is never given again (the counter only goes up). The same
 * document back when every body is numbered and none is gone, so each
 * edit that makes or deletes a body numbers it once, in its own undo step.
 */
export function numberBodies(doc: DesignDocument): DesignDocument {
  const made = doc.timeline.features.filter(makesBody);
  const live = new Set(made.map((f) => bodyIdOf(f.id)));
  // A Combine's pieces (35f1) keep their numbers while the Combine is there; `numberPieces` gives them theirs.
  // So does an Extrude Join's own body (version 16).
  const combines = new Map(doc.timeline.features.filter(makesPieces).map((f) => [f.id, f] as const));
  const old = doc.bodies ?? [];
  const kept = old.filter((b) => live.has(b.id) || (combines.has(bodyItem(b.id)!) && numberedWhenBuilt(b.id, combines.get(bodyItem(b.id)!))));
  const have = new Set(kept.map((b) => b.id));
  const missing = made.filter((f) => !have.has(bodyIdOf(f.id)));
  // Which build is asked only when a body needs a number (the browser asks for the numbers on every draw of a 5,000-item timeline).
  const building = missing.length === 0 ? null : buildingItems(doc);
  const fresh = building === null ? [] : [...missing.filter((f) => building.has(f)), ...missing.filter((f) => !building.has(f))].map((f) => bodyIdOf(f.id));
  if (fresh.length === 0 && kept.length === old.length && doc.bodies !== undefined && doc.nextBody !== undefined) return colouredOnly(doc);
  let next = Math.max(doc.nextBody ?? 1, ...kept.map((b) => b.number + 1));
  const bodies = [...kept, ...fresh.map((id) => ({ id, number: next++ }))];
  return colouredOnly({ ...doc, bodies, nextBody: countedBodies(next) });
}

/**
 * The document with a colour (step 66b) only for bodies it numbers: a body whose number goes (its item deleted, or no
 * longer making a body of its own, as an extrude made a Cut) takes its colour with it, so the file still opens.
 */
function colouredOnly(doc: DesignDocument): DesignDocument {
  if (doc.colours === undefined) return doc;
  const numbered = new Set((doc.bodies ?? []).map((b) => b.id));
  const ids = Object.keys(doc.colours);
  if (ids.every((id) => numbered.has(id))) return doc;
  const { colours, ...rest } = doc;
  const left = Object.fromEntries(Object.entries(colours).filter(([id]) => numbered.has(id)));
  return Object.keys(left).length === 0 ? rest : { ...rest, colours: left };
}

/**
 * The document with each of `pieces` (the pieces a rebuild made of a
 * Combine or an extrude with an operation, "body:<item>/piece:<k>", 35f1) that has no number yet numbered, in
 * the order given, the counter going up; the same document when all have
 * one. Called once a rebuild shows which pieces there are, so a piece is
 * numbered when it first appears and keeps that number from then on.
 * `faces` (rebuild.ts `builtPieceFaces`: the shown names of each piece's
 * faces as its item made it) is remembered with a piece numbered now,
 * and with a numbered piece that has none yet (one numbered by a version 12
 * file); a piece's remembered faces never change after (hunt 11-06).
 * A piece numbered now takes the colour (step 66b3) of the body `sources`
 * says it came from (rebuild.ts `builtPieceSources`: the target it split
 * from, the body a Pattern copied), followed on through a source numbered
 * in this same call; none where that body has none. From then on the
 * colour is the piece's own, so a piece greyed is never coloured again.
 */
export function numberPieces(doc: DesignDocument, pieces: readonly string[], faces: ReadonlyMap<string, readonly string[]> = new Map(), sources: ReadonlyMap<string, string> = new Map()): DesignDocument {
  const numbered = numberBodies(doc);
  const have = new Set(numbered.bodies!.map((b) => b.id));
  const combines = new Map(doc.timeline.features.filter(makesPieces).map((f) => [f.id, f] as const));
  const built = new Set(pieces);
  const fresh = [...built].filter((id) => combines.has(bodyItem(id)!) && numberedWhenBuilt(id, combines.get(bodyItem(id)!)) && !have.has(id));
  const facesOf = (id: string) => {
    const f = faces.get(id);
    return f === undefined || f.length === 0 ? {} : { faces: [...new Set(f)].sort() };
  };
  const filled = numbered.bodies!.map((b) => (b.faces === undefined && numberedWhenBuilt(b.id, combines.get(bodyItem(b.id)!)) && built.has(b.id) ? { ...b, ...facesOf(b.id) } : b));
  const changed = filled.some((b, i) => b.faces !== numbered.bodies![i].faces);
  if (fresh.length === 0 && !changed) return numbered;
  let next = numbered.nextBody!;
  const bodies = [...(changed ? filled : numbered.bodies!), ...fresh.map((id) => ({ id, number: next++, ...facesOf(id) }))];
  return carriedEyes(carriedColours({ ...numbered, bodies, nextBody: countedBodies(next) }, fresh, sources), fresh, sources);
}

/**
 * `doc` with each of `fresh` (pieces just numbered, in order) that came off
 * a hidden body hidden too (bug-reports #75 M2-6: a hidden body an edit cut
 * in two showed one half). Only a piece of the body itself, or of a copy
 * that came apart with what it copies: a Join's leftover may be the tool's,
 * and a Pattern's new copy of a hidden body is asked for, so both show.
 */
function carriedEyes(doc: DesignDocument, fresh: readonly string[], sources: ReadonlyMap<string, string>): DesignDocument {
  if (doc.hidden === undefined) return doc;
  const items = new Map(doc.timeline.features.map((f) => [f.id, f] as const));
  const hidden = new Set(doc.hidden);
  const cameOff = (id: string, source: string): boolean => {
    const f = items.get(bodyItem(id)!)!;
    if (!isPiece(id) || f.intent.parameters.operation === "join") return false;
    return isPatternItem(f) || isDuplicateItem(f) ? bodyItem(source) === f.id : true;
  };
  for (let grew = true; grew; ) {
    grew = false;
    for (const id of fresh) {
      const source = sources.get(id);
      if (source === undefined || hidden.has(id) || !hidden.has(source) || !cameOff(id, source)) continue;
      hidden.add(id);
      grew = true;
    }
  }
  return hidden.size === doc.hidden.length ? doc : { ...doc, hidden: [...hidden] };
}

/**
 * `doc` with each of `fresh` (pieces just numbered, in order) coloured as
 * the body `sources` names for it (step 66b3): a source itself fresh and
 * not coloured yet is followed on to its own source; a loop, or a source
 * with no colour, leaves the piece with none (the app's grey).
 */
function carriedColours(doc: DesignDocument, fresh: readonly string[], sources: ReadonlyMap<string, string>): DesignDocument {
  const colours: Record<string, string> = { ...doc.colours };
  const waiting = new Set(fresh);
  // A piece still waiting has no colour yet (it is fresh), so the walk goes on through it; a loop ends it with none.
  const colourFor = (id: string): string | undefined => {
    const seen = new Set<string>();
    let s = sources.get(id);
    while (s !== undefined && waiting.has(s) && !seen.has(s)) {
      seen.add(s);
      s = sources.get(s);
    }
    return s !== undefined && Object.hasOwn(colours, s) ? colours[s] : undefined;
  };
  let any = false;
  for (const id of fresh) {
    const c = colourFor(id);
    waiting.delete(id);
    if (c === undefined) continue;
    colours[id] = c;
    any = true;
  }
  return any ? { ...doc, colours } : doc;
}

/** Each body's number by its id, numbered as `numberBodies` would. */
export function bodyNumbers(doc: DesignDocument): ReadonlyMap<string, number> {
  return new Map(numberBodies(doc).bodies!.map((b) => [b.id, b.number]));
}

/** A Move's numbers, all in every Move: the shift (mm), the turns about X, Y and Z (degrees, in that order) and the point they turn about (mm). */
export const MOVE_PARAMS = ["x", "y", "z", "turnX", "turnY", "turnZ", "pivotX", "pivotY", "pivotZ"] as const;
export type MoveParam = (typeof MOVE_PARAMS)[number];

/**
 * A Move's scale factor (step 35e2, Scale): a number above 0 that sizes its
 * bodies about the pivot, after the turns and before the shift. Only in a
 * Move that scales: a Move without one scales by 1, so every older Move
 * reads (and writes) as it did.
 */
export const MOVE_SCALE = "scale";

/**
 * A value from a file, for a message: text as it is, anything else by
 * kind. String() would run a file's own "toString" and can throw
 * (found by fuzzing the loader).
 */
export const shown = (x: unknown): string => (typeof x === "object" && x !== null ? (Array.isArray(x) ? "a list" : "an object") : String(x));

const num = (f: Feature, name: string) => {
  const v = f.intent.parameters[name];
  if (typeof v !== "number") throw new Error(`${f.intent.summary}: ${name} must be a number`);
  return v;
};

/** A sphere feature's centre height `centreZ` (mm), checked; undefined when it has none (made before 2026-10-28: round the origin). */
export function centreOf(f: Feature): number | undefined {
  if (!Object.hasOwn(f.intent.parameters, "centreZ")) return undefined;
  const z = f.intent.parameters.centreZ;
  if (!isFiniteNumber(z)) throw new Error(`${f.intent.summary}: centreZ ${shown(z)} is not a number of mm`);
  return z;
}

/** The body a feature builds, read from its intent. */
export function specOf(document: DesignDocument, feature: Feature): BodySpec {
  const p = feature.intent.parameters;
  switch (feature.intent.type) {
    case "box":
      return { box: { width: num(feature, "width"), depth: num(feature, "depth"), height: num(feature, "height") } };
    case "cylinder":
      return { cylinder: { radius: num(feature, "diameter") / 2, height: num(feature, "height") } };
    case "sphere": {
      const sphere = { sphere: { radius: num(feature, "diameter") / 2 } };
      const centre = centreOf(feature);
      return centre === undefined ? sphere : { moved: { body: sphere, moves: [{ move: [0, 0, centre] }] } };
    }
    case "extrude": {
      // Its outline comes from the kernel: featureSpec (extrude.ts) builds it.
      if (isSketchExtrude(feature)) throw new Error(`${feature.intent.summary}: an extrude of a sketch is built through featureSpec, which asks the kernel for the outline`);
      const profile = document.profiles.find((x) => x.id === p.profile);
      if (!profile) throw new Error(`${feature.intent.summary}: its profile ${shown(p.profile)} is missing`);
      return { extrude: { profile: outline(profile.kind, profile.width, profile.depth), distance: num(feature, "distance") } };
    }
    case "duplicate":
      throw new Error(`${feature.intent.summary}: a copy is built by the rebuild, from its body as built there`);
    default:
      throw new Error(`unknown feature type ${feature.intent.type}`);
  }
}

/**
 * Why a preset's ready-made profile can't be built, in words naming the size and the limits, or null (save-load hunt
 * B4): a width or depth outside PRESET_SIZE_LIMITS, which the kernel built mirrored when negative. The rebuild fails
 * the item with these words, as it does with a size the kernel refuses; a file holding one still opens (Edit feature
 * could save one before edits refused them). Null for anything but a preset's extrude of a profile.
 */
export function profileSizeRefused(document: DesignDocument, feature: Feature): string | null {
  if (feature.intent.type !== "extrude" || isSketchExtrude(feature)) return null;
  const profile = document.profiles.find((x) => x.id === feature.intent.parameters.profile);
  if (!profile) return null;
  for (const key of ["width", "depth"] as const)
    if (!presetSized(profile[key])) return `${feature.provenance.self.label}'s ${key} ${shown(profile[key])} mm is outside ${PRESET_SIZE_LIMITS.min} to ${PRESET_SIZE_LIMITS.max} mm, the sizes a profile can have`;
  return null;
}

/** The sizes the panel edits, keyed like its inputs; a shape fills only the ones it uses. */
export type PartSizes = Partial<Record<"width" | "depth" | "height", number>>;

/** What the part is: a preset shape, or an extrude of a sketch (step 21d), whose one size is its distance (the panel's height box). */
export type PartKind = ShapeKind | "sketch-extrude";

/**
 * The shape and sizes the part (`partFeature`) was made from: the inverse
 * of partDocument, for the panel showing a loaded part; null when the
 * design has no body (24f4). Throws a clear message for a feature the
 * panel can't show.
 */
export function partOf(document: DesignDocument): { shape: PartKind; sizes: PartSizes } | null {
  const part = partFeature(document);
  return part === null ? null : shapeOf(document, part);
}

/** The shape and sizes a solid feature was made from (presetFeature's inverse; an extrude of a sketch has its distance). */
export function shapeOf(document: DesignDocument, f: Feature): { shape: PartKind; sizes: PartSizes } {
  return shapeWith(f, (id) => document.profiles.find((x) => x.id === id));
}

/** shapeOf with the profile found by `profileOf` (readDesignDocument's is a Map, so a big file reads in linear time). */
function shapeWith(f: Feature, profileOf: (id: unknown) => ReadyProfile | undefined): { shape: PartKind; sizes: PartSizes } {
  switch (f.intent.type) {
    case "box":
      return { shape: "box", sizes: { width: num(f, "width"), depth: num(f, "depth"), height: num(f, "height") } };
    case "cylinder":
      return { shape: "cylinder", sizes: { width: num(f, "diameter"), height: num(f, "height") } };
    case "sphere":
      centreOf(f);
      return { shape: "sphere", sizes: { width: num(f, "diameter") } };
    case "extrude": {
      if (isSketchExtrude(f)) return { shape: "sketch-extrude", sizes: { height: num(f, "distance") } };
      const profile = profileOf(f.intent.parameters.profile);
      if (!profile) throw new Error(`${f.intent.summary}: its profile ${shown(f.intent.parameters.profile)} is missing`);
      // A kind that isn't text never reaches Object.hasOwn, which would turn it into text (issue #139).
      if (typeof profile.kind !== "string" || !Object.hasOwn(profileNames, profile.kind)) throw new Error(`profile ${profile.id} has an unknown kind ${shown(profile.kind)}`);
      if (typeof profile.width !== "number" || typeof profile.depth !== "number") throw new Error(`profile ${profile.id}: width and depth must be numbers`);
      return { shape: profile.kind, sizes: { width: profile.width, depth: profile.depth, height: num(f, "distance") } };
    }
    default:
      throw new Error(`unknown feature type ${shown(f.intent.type)}`);
  }
}

/**
 * Version 2 (steps 21b to 24c) showed one body, the last solid feature's,
 * and had no rollback marker. In version 3 every solid feature is a body,
 * so each solid feature but the last becomes suppressed: the design opens
 * looking as it did, and nothing is lost (unsuppressing one brings it
 * back). Ids, sizes and the counter are kept as they were.
 *
 * Version 2 replaced its part on every change of shape, giving it a new
 * id from the counter ("feature-14") but naming it "Feature 1 (cylinder)"
 * all the same, where version 3 names a preset by its id's number
 * (`oldPresetName`). So a ready-made shape's name of that form, any
 * number, with its own type, is read as version 3 names it, and renamed
 * with the others (`withShortNames`, issue #541: it kept the old name,
 * then named a box made of it as a cylinder). Names could not be typed
 * before version 4, and nothing in version 2 was made from a part (no
 * face sketches, no pins), so no copy of the name is anywhere else.
 */
export function migrateDesignV2(d: Record<string, unknown>): Record<string, unknown> {
  const timeline = d.timeline as Record<string, unknown> | undefined;
  if (isRecord(timeline) && Object.hasOwn(timeline, "marker")) throw new Error("Design data says version 2 but has a timeline marker, which version 2 never had");
  if (!isRecord(timeline) || !Array.isArray(timeline.features)) return { ...d, version: 3 };
  const solids = new Set(timeline.features.filter((f) => !(isRecord(f) && isRecord(f.intent) && f.intent.type === "sketch")));
  const last = [...solids].at(-1);
  const features = timeline.features.map((f) => version3Named(solids.has(f) && f !== last && isRecord(f) ? { ...f, suppressed: true } : f));
  return { ...d, version: 3, timeline: { ...timeline, features } };
}

/** A version 2 ready-made shape's name, "Feature <n> (<its type>)", as version 3 gave it (`oldPresetName`); anything else as it is. */
function version3Named(f: unknown): unknown {
  if (!isRecord(f) || !isRecord(f.intent) || typeof f.intent.type !== "string" || f.intent.type === "sketch" || !isRecord(f.intent.parameters) || Object.hasOwn(f.intent.parameters, "sketch")) return f;
  const provenance = f.provenance;
  if (!isRecord(provenance) || !isRecord(provenance.self) || typeof provenance.self.label !== "string") return f;
  const form = /^Feature [1-9]\d* \((.*)\)$/.exec(provenance.self.label);
  if (form === null || form[1] !== f.intent.type) return f;
  return { ...f, provenance: { ...provenance, self: { ...provenance.self, label: oldPresetName(f as unknown as Feature) } } };
}

/**
 * Version 4 and older data's sketches on faces with where their bodies
 * were when drawn (issue #541): the world's frame, as a sketch drawn today
 * on a body nothing has moved gets (`face-pick.ts`). Moves came with
 * version 5, so no body in such data was ever moved; from 35e2h a sketch's
 * `body` lets the Moves put before it carry it with its face, and one
 * without it is never carried. A face sketch with a Move before it (data
 * no SpindleLabs of version 4 wrote) or with `body` already is left as it
 * is, for the checks; anything not a face sketch's content likewise.
 */
export function withDrawnBodies(d: Record<string, unknown>): Record<string, unknown> {
  const timeline = d.timeline;
  if (!isRecord(timeline) || !Array.isArray(timeline.features) || !Array.isArray(d.sketches)) return d;
  const drawn = new Set<unknown>();
  for (const f of timeline.features) {
    if (!isRecord(f) || !isRecord(f.intent)) continue;
    if (f.intent.type === "move") break;
    if (f.intent.type === "sketch" && isRecord(f.intent.parameters) && isFacePlane(f.intent.parameters.plane)) drawn.add(f.id);
  }
  if (drawn.size === 0) return d;
  const sketches = d.sketches.map((s) => (isRecord(s) && drawn.has(s.id) && isRecord(s.face) && !Object.hasOwn(s.face, "body") ? { ...s, face: { ...s.face, body: worldFrame() } } : s));
  return { ...d, sketches };
}

/**
 * Version 5 listed bodies by their items' ids: the eyes' (`hidden`) and a
 * Move's (its `dependsOn`). Version 6 (step 35ec) lists them by body id,
 * since a feature that splits a body leaves pieces that are bodies of
 * their own ("body:feature-5/piece:1") with no item of their own: each
 * hidden item that is neither a sketch nor a Move becomes its body's id
 * (`bodyIdOf`), and each Move gains `bodies`, its items' bodies in its
 * order, keeping `dependsOn` (the items, which the timeline's graph
 * follows). Anything else is kept as it was, for the version 6 checks.
 */
export function migrateDesignV5(d: Record<string, unknown>): Record<string, unknown> {
  const timeline = d.timeline as Record<string, unknown> | undefined;
  if (!isRecord(timeline) || !Array.isArray(timeline.features)) return { ...d, version: 6 };
  const type = (f: unknown) => (isRecord(f) && isRecord(f.intent) ? f.intent.type : undefined);
  const solids = new Set(timeline.features.flatMap((f) => (isRecord(f) && typeof f.id === "string" && type(f) !== "sketch" && type(f) !== "move" ? [f.id] : [])));
  const features = timeline.features.map((f) => {
    if (type(f) !== "move" || !isRecord(f) || !isRecord(f.intent) || !isRecord(f.intent.parameters) || !Array.isArray(f.dependsOn)) return f;
    if (Object.hasOwn(f.intent.parameters, "bodies")) throw new Error(`Design data says version 5 but move ${shown(f.id)} has a bodies list, which version 6 brought`);
    const bodies = f.dependsOn.map((id) => (typeof id === "string" ? bodyIdOf(id) : id));
    return { ...f, intent: { ...f.intent, parameters: { ...f.intent.parameters, bodies } } };
  });
  for (const id of Array.isArray(d.hidden) ? d.hidden : [])
    if (typeof id === "string" && bodyItem(id) !== null) throw new Error(`Design data says version 5 but hides ${id} by a body id, which version 6 brought`);
  const hidden = Array.isArray(d.hidden) ? { hidden: d.hidden.map((id) => (typeof id === "string" && solids.has(id) ? bodyIdOf(id) : id)) } : {};
  return { ...d, ...hidden, version: 6, timeline: { ...timeline, features } };
}

/** A face, edge or vertex name of version 6 with a ready-made profile's pieces as version 7 names them: "side:piece-2" → "side:l-bracket-piece-2". */
const kindPieces = (name: string, kind: ProfileKind): string => name.replace(/side:(?=(?:hole-\d+-)?piece-\d+(?![\w-]))/g, `side:${kind}-`);

/**
 * Version 6 named a ready-made profile's sides by piece number alone
 * ("side:piece-2", "side:hole-1-piece-0"), alike for every profile shape.
 * Version 7 (face hunt 11-01) puts the shape in ("side:l-bracket-piece-2",
 * naming.ts `outlineCurves`), so each such name in a version 6 (or older)
 * file is read with the shape its preset has in the file: a face sketch's
 * plane, its pins' names (on the face's feature, or the pin's own) and its
 * projected edges. A name on a box, cylinder, sphere or sketch's extrude
 * has no pieces and stays; so does the document when nothing changes. Run
 * once the file is checked.
 */
export function withKindPieces(doc: DesignDocument): DesignDocument {
  const presetKind = presetKinds(doc);
  const byId = new Map(doc.timeline.features.map((f) => [f.id, f]));
  const profileKind = (id: string | null | undefined): ProfileKind | null => {
    const f = id == null ? undefined : byId.get(id);
    const kind = f === undefined ? null : presetKind(f);
    return kind === null || isPrimitive(kind) ? null : (kind as ProfileKind);
  };
  const renamed = (name: string, id: string | null | undefined): string => {
    const kind = profileKind(id);
    return kind === null ? name : kindPieces(name, kind);
  };
  let changed = false;
  const faceOf = new Map<string, string | null>();
  const features = doc.timeline.features.map((f) => {
    const plane = f.intent.parameters.plane;
    if (!isSketchItem(f) || !isFacePlane(plane)) return f;
    const feature = faceFeature(plane);
    faceOf.set(f.id, feature);
    const now = renamed(plane, feature);
    if (now === plane) return f;
    changed = true;
    return { ...f, intent: { ...f.intent, parameters: { ...f.intent.parameters, plane: now } } };
  });
  const sketches = doc.sketches.map((sketch) => {
    const face = faceOf.get(sketch.id) ?? null;
    const pins = sketch.pins?.map((p) => {
      const name = renamed(p.name, p.feature ?? face);
      return name === p.name ? p : { ...p, name };
    });
    const projected = sketch.projected?.map((p) => {
      const edge = renamed(p.edge, p.feature);
      return edge === p.edge ? p : { ...p, edge };
    });
    if (pins?.every((p, k) => p === sketch.pins![k]) !== false && projected?.every((p, k) => p === sketch.projected![k]) !== false) return sketch;
    changed = true;
    return { ...sketch, ...(pins ? { pins } : {}), ...(projected ? { projected } : {}) };
  });
  return changed ? { ...doc, sketches, timeline: { ...doc.timeline, features } } : doc;
}

/**
 * Version 1 (before step 21b) had no sketches and no id counter. The
 * counter starts above every number already used in an id, so no new id
 * can repeat one; the rest is kept as it was, for the version 2 checks.
 */
export function migrateDesignV1(d: Record<string, unknown>): Record<string, unknown> {
  if (Object.hasOwn(d, "nextId") || Object.hasOwn(d, "sketches")) throw new Error("Design data says version 1 but has a nextId or sketches, which version 1 never had");
  const { version: _, ...rest } = d;
  const timeline = d.timeline as { features?: unknown } | undefined;
  const items = [...(Array.isArray(d.profiles) ? d.profiles : []), ...(Array.isArray(timeline?.features) ? timeline.features : [])];
  const used = items.map((x) => idNumber((x as { id?: unknown } | null)?.id)).filter((n) => n !== null);
  return { ...rest, version: 2, nextId: Math.max(0, ...used) + 1, sketches: [] };
}

/**
 * What every id in Design's data looks like: a lower-case word, a dash and
 * the counter's number ("line-4"), or the word alone (a version 1 file's
 * "base", which the counter didn't make). No such id is "__proto__".
 */
const ID_SHAPE = /^[a-z]+(-\d+)?$/;

/** The counter's number in an id such as "line-4" (4); null for an id the counter did not make. */
export function idNumber(id: unknown): number | null {
  const m = typeof id === "string" ? /-(\d+)$/.exec(id) : null;
  return m ? Number(m[1]) : null;
}

const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);
const isFiniteNumber = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);

/**
 * A sketch's content, checked: points with finite mm, lines between two
 * different points of the same sketch, circles round a point of the same
 * sketch with a finite positive radius, arcs between two different points
 * round a third, no constraints yet. The kernel holds the limits on sizes
 * and where an arc's centre may be (sketch_outline), as it does for lines.
 */
function checkSketch(s: unknown, i: number): void {
  if (!isRecord(s) || typeof s.id !== "string") throw new Error(`Design sketch ${i + 1} has no id`);
  const at = `Design sketch ${s.id}`;
  if (!Array.isArray(s.points) || !Array.isArray(s.curves) || !Array.isArray(s.constraints)) throw new Error(`${at} needs points, curves and constraints lists`);
  notTooMany(s.points.length + s.curves.length, DESIGN_LIMITS.sketch, `${at} has`, "points and curves");
  notTooMany(s.constraints.length, MAX_SKETCH_CONSTRAINTS, `${at} has`, "constraints");
  checkContent(s.points, s.curves, at);
  const circles = new Map(s.curves.filter((c) => isRecord(c) && c.kind === "circle").map((c) => [(c as SketchCircleCurve).id, c as SketchCircleCurve]));
  checkConstraints(s.constraints, new Set(s.points.map((p) => (p as SketchPoint).id)), at, circles);
}

/**
 * A sketch's constraints, checked (step 47d2): each with an id of its own,
 * a kind this SpindleLabs knows, and points of the same sketch (two
 * different ones, or one for a fix). Whether they hold is the solver's,
 * the next time one is added.
 */
function checkConstraints(list: unknown[], points: ReadonlySet<string>, at: string, circles: ReadonlyMap<string, SketchCircleCurve> = new Map()): void {
  const ids = new Set<string>();
  const sized = new Set<string>();
  const dimension = (c: Record<string, unknown>) => {
    const v = c.value;
    if (!isFiniteNumber(v) || v < DIMENSION_LIMITS.min || v > DIMENSION_LIMITS.max) throw new Error(`${at}: dimension ${c.id} needs a value from 0.001 to 200000000 mm, not ${shown(v)}`);
  };
  for (const [j, c] of list.entries()) {
    if (!isRecord(c) || typeof c.id !== "string") throw new Error(`${at}: constraint ${j + 1} has no id`);
    if (ids.has(c.id)) throw new Error(`${at}: two constraints are called ${shown(c.id)}`);
    ids.add(c.id);
    if (c.kind === "diameter") {
      // 47e: the circle's radius is stored as the dimension says (the sketch is always stored solved).
      dimension(c);
      const circle = typeof c.circle === "string" ? circles.get(c.circle) : undefined;
      if (!circle) throw new Error(`${at}: dimension ${c.id} sizes ${shown(c.circle)}, which is not one of the sketch's circles`);
      if (sized.has(circle.id)) throw new Error(`${at}: circle ${circle.id} has two diameter dimensions`);
      sized.add(circle.id);
      if (circle.radius !== (c.value as number) / 2) throw new Error(`${at}: circle ${circle.id} has radius ${shown(circle.radius)}, but dimension ${c.id} says its diameter is ${shown(c.value)}`);
      continue;
    }
    if (c.kind === "distance") dimension(c);
    if (c.kind === "fix") {
      if (typeof c.point !== "string" || !points.has(c.point)) throw new Error(`${at}: constraint ${c.id} fixes ${shown(c.point)}, which is not one of the sketch's points`);
      continue;
    }
    if (c.kind !== "horizontal" && c.kind !== "vertical" && c.kind !== "coincident" && c.kind !== "distance") throw new Error(`${at}: constraint ${c.id} is a ${shown(c.kind)}, which this SpindleLabs can't read yet`);
    for (const p of [c.a, c.b]) if (typeof p !== "string" || !points.has(p)) throw new Error(`${at}: constraint ${c.id} names ${shown(p)}, which is not one of the sketch's points`);
    if (c.a === c.b) throw new Error(`${at}: constraint ${c.id} joins point ${c.a} to itself`);
  }
}

/** Refuses a count above its limit (DESIGN_LIMITS) before anything loops over what it counts: "Design data has 6000 timeline items, more than the 5000 …". */
function notTooMany(count: number, limit: number, has: string, what: string): void {
  if (count > limit) throw new Error(`${has} ${count} ${what}, more than the ${limit} this SpindleLabs opens`);
}

/** A sketch's or kept shape's points and curves, checked as checkSketch says; `at` starts each message. */
function checkContent(pointList: unknown[], curves: unknown[], at: string): void {
  const s = { points: pointList, curves };
  const points = new Set<string>();
  for (const [j, p] of s.points.entries()) {
    if (!isRecord(p) || typeof p.id !== "string") throw new Error(`${at}: point ${j + 1} has no id`);
    if (!isFiniteNumber(p.x) || !isFiniteNumber(p.y)) throw new Error(`${at}: point ${p.id} needs x and y in mm`);
    points.add(p.id);
  }
  for (const [j, c] of s.curves.entries()) {
    if (!isRecord(c) || typeof c.id !== "string") throw new Error(`${at}: curve ${j + 1} has no id`);
    // 47f: true or left out, so a file never says false where an ordinary curve says nothing.
    if (Object.hasOwn(c, "construction") && c.construction !== true) throw new Error(`${at}: curve ${c.id} has construction ${shown(c.construction)}, which must be true or left out`);
    // FK2: a fit only on a circle that makes something, and only one this SpindleLabs knows, exactly.
    if (Object.hasOwn(c, "fit")) {
      if (c.kind !== "circle") throw new Error(`${at}: curve ${c.id} has a fit, which only a circle holds`);
      if (c.construction === true) throw new Error(`${at}: construction circle ${c.id} has a fit, but a construction circle makes no hole or peg`);
      if (!isFit(c.fit)) throw new Error(`${at}: circle ${c.id}'s fit ${JSON.stringify(c.fit) ?? shown(c.fit)} is not one this SpindleLabs knows`);
    }
    if (c.kind === "circle") {
      if (typeof c.centre !== "string" || !points.has(c.centre)) throw new Error(`${at}: circle ${c.id} is round ${shown(c.centre)}, which is not one of the sketch's points`);
      if (!isFiniteNumber(c.radius) || c.radius <= 0) throw new Error(`${at}: circle ${c.id} needs a radius in mm above 0, not ${shown(c.radius)}`);
      continue;
    }
    if (c.kind === "arc") {
      for (const [role, p] of [["starts at", c.start], ["ends at", c.end], ["is round", c.centre]] as const)
        if (typeof p !== "string" || !points.has(p)) throw new Error(`${at}: arc ${c.id} ${role} ${shown(p)}, which is not one of the sketch's points`);
      if (c.start === c.end) throw new Error(`${at}: arc ${c.id} starts and ends at the same point`);
      if (c.centre === c.start || c.centre === c.end) throw new Error(`${at}: arc ${c.id} is round one of its own ends`);
      continue;
    }
    if (c.kind !== "line") throw new Error(`${at}: curve ${c.id} is a ${shown(c.kind)}, which this SpindleLabs can't read yet (only lines, circles and arcs)`);
    for (const end of [c.start, c.end])
      if (typeof end !== "string" || !points.has(end)) throw new Error(`${at}: line ${c.id} ends at ${shown(end)}, which is not one of the sketch's points`);
    if (c.start === c.end) throw new Error(`${at}: line ${c.id} starts and ends at the same point`);
  }
}

/** Three finite numbers. */
const isVec3 = (x: unknown): x is [number, number, number] => Array.isArray(x) && x.length === 3 && x.every(isFiniteNumber);

/** A frame from a file, checked: origin, x axis and normal, three finite numbers each, from which a frame can be squared up (face-sketch.ts `squared`). */
function checkPlane(p: unknown, at: string): void {
  if (!isRecord(p) || !isVec3(p.origin) || !isVec3(p.xAxis) || !isVec3(p.normal)) throw new Error(`${at} needs an origin, an xAxis and a normal, each three numbers`);
  if (squared(p as unknown as Plane) === null) throw new Error(`${at} has no frame: its normal is nothing or its xAxis lies along it`);
}

/** A body's frame from a file (face-sketch.ts `BodyFrame`), checked: a frame (checkPlane) and any size a number above 0. */
function checkBodyFrame(p: unknown, at: string): void {
  checkPlane(p, at);
  const size: unknown = (p as Record<string, unknown>).size;
  if (Object.hasOwn(p as object, "size") && !(isFiniteNumber(size) && size > 0)) throw new Error(`${at}'s size must be a number above 0, not ${shown(size)}`);
}

/** A placement from a file, checked: a frame (checkPlane) and a side of 1 or −1. */
function checkPlacement(p: unknown, at: string): void {
  if (!isRecord(p)) throw new Error(`${at} is not an object`);
  checkPlane(p.plane, `${at}'s plane`);
  if (p.side !== 1 && p.side !== -1) throw new Error(`${at}'s side must be 1 or -1, not ${shown(p.side)}`);
}

/**
 * A sketch on a face, checked (step 26c): its plane a face's name as a
 * reference has it, the frame it was drawn with, its side (1 or −1), the
 * placement it holds if any; the face's feature a solid item before it,
 * or gone (deleted: the sketch is held with "plane lost"), and depended on.
 */
function checkFaceSketch(f: Feature, content: Sketch, byId: ReadonlyMap<string, { item: Feature; at: number }>): void {
  const p = f.intent.parameters;
  const at = `Design sketch ${f.id}`;
  const feature = faceFeature(p.plane as string);
  if (feature === null) throw new Error(`${at} is on ${shown(p.plane)}, which is not a face's name this SpindleLabs makes`);
  const face = content.face as unknown;
  if (!isRecord(face)) throw new Error(`${at} is on a face but has no frame it was drawn with`);
  checkPlane(face.frame, `${at}'s frame`);
  if (face.side !== 1 && face.side !== -1) throw new Error(`${at}'s side must be 1 or -1, not ${shown(face.side)}`);
  if (Object.hasOwn(face, "held")) checkPlane(face.held, `${at}'s held plane`);
  if (Object.hasOwn(face, "body")) checkPlane(face.body, `${at}'s body frame`);
  // SL #583 item 3 (version 19): whether its face was its name's face turned round when drawn.
  if (Object.hasOwn(face, "reversed") && typeof face.reversed !== "boolean") throw new Error(`${at}'s reversed must be true or false, not ${shown(face.reversed)}`);
  // SL #707 (version 21): marked as drawn before, its body frame its face's first input's; only ever true, and with a body frame.
  if (Object.hasOwn(face, "first") && (face.first !== true || !Object.hasOwn(face, "body"))) throw new Error(`${at}'s first must be true, on a sketch with a body frame, not ${shown(face.first)}`);
  // SL #759 item 4 (version 30): marked as drawn before, its body frame recorded without its body's base; only ever true, and with a body frame.
  if (Object.hasOwn(face, "unbased") && (face.unbased !== true || !Object.hasOwn(face, "body"))) throw new Error(`${at}'s unbased must be true, on a sketch with a body frame, not ${shown(face.unbased)}`);
  if (Object.hasOwn(face, "unchamfered") && (face.unchamfered !== true || !Object.hasOwn(face, "body"))) throw new Error(`${at}'s unchamfered must be true, on a sketch with a body frame, not ${shown(face.unchamfered)}`);
  if (Object.hasOwn(face, "sided") && face.sided !== true) throw new Error(`${at}'s sided must be true or left out, not ${shown(face.sided)}`);
  // SL #539: the body's size when drawn (its scale factors multiplied), a number above 0.
  const body = face.body as Record<string, unknown> | undefined;
  if (body !== undefined && Object.hasOwn(body, "size") && !(typeof body.size === "number" && Number.isFinite(body.size) && body.size > 0)) throw new Error(`${at}'s body frame's size must be a number above 0, not ${shown(body.size)}`);
  const there = byId.get(feature);
  if (there !== undefined && (there.at > byId.get(f.id)!.at || !hasOwnFaces(there.item))) throw new Error(`${at} is on a face of ${shown(feature)}, which is not a solid item before it in the timeline`);
  if (!Array.isArray(f.dependsOn) || !f.dependsOn.includes(feature)) throw new Error(`${at} is on a face of ${feature} but does not depend on it`);
}

/** Whether `item` is a construction that makes a plane. */
const isPlaneMaker = (item: Feature): boolean => isConstructItem(item) && CONSTRUCT_KINDS[item.intent.parameters.make as ConstructKind]?.makes === "plane";

/**
 * A sketch on a construction plane, checked (step 59a3): the frame it was
 * drawn with and no face's, and any body's frame its plane went with; its construction a plane made before it in the
 * timeline (or gone: deleted, the sketch is held where it was drawn, as a
 * face sketch with its face lost). Depended on: a file that dropped it is read with it put back (`withConstructPlaneDependency`).
 */
function checkConstructSketch(f: Feature, content: Sketch, byId: ReadonlyMap<string, { item: Feature; at: number }>): void {
  const at = `Design sketch ${f.id}`;
  const item = constructPlaneItem(f.intent.parameters.plane)!;
  if (Object.hasOwn(content, "face")) throw new Error(`${at} is on a construction plane but keeps a face's frame`);
  if (!Object.hasOwn(content, "drawn")) throw new Error(`${at} is on a construction plane but has no frame it was drawn with`);
  checkPlane(content.drawn, `${at}'s frame`);
  if (Object.hasOwn(content, "drawnOn")) {
    const on: unknown = content.drawnOn;
    if (!isRecord(on) || (Object.hasOwn(on, "against") && on.against !== true)) throw new Error(`${at}'s drawnOn is not the body its plane goes with`);
    checkBodyFrame(on.body, `${at}'s plane's body frame`);
  }
  const there = byId.get(item);
  if (there === undefined ? !ID_SHAPE.test(item) : there.at > byId.get(f.id)!.at || !isPlaneMaker(there.item))
    throw new Error(`${at} is on ${JSON.stringify(f.intent.parameters.plane)}, which is not a construction plane before it in the timeline`);
}

/**
 * A sketch's pins, checked (step 26f; on any sketch from 27c): a list of
 * at least one, each one of the sketch's points (each point once), what on
 * the edge (an endpoint, a middle or a centre), a name (a vertex's for an
 * endpoint, edge names joined by "&"; an edge's for the others,
 * face-edges.ts) and the feature whose body it is on: named (27c), or
 * left out for the feature whose face the sketch is on (0.26's pins; a
 * sketch on an origin plane has none, so names it), a solid item before
 * the sketch (or gone: deleted, the point is held) that the sketch depends
 * on.
 */
/** Whether a pin or projection named `name` can be on item `item`'s body: one with its own faces, or (35f1f2b, version 15) an item that changes a body, by a name its result gives (design-edges.ts): a Combine, a Shell, and (#43) a Chamfer or a Pattern, which snapping to the body they left named in a file that then would not open (a Pattern by any name, as snapping to a copy of a plain body once wrote the copy's own, and its Join can be turned off: its pins are lost, not the file). */
export const pinnable = (item: Feature, name: string): boolean => namesOwnBodyFaces(item) || ((isCombineItem(item) || isShellItem(item) || isChamferItem(item)) && isHeldDesignName(name)) || isPatternItem(item);

/** Whether an item's body can be a Combine's result whose edges pins hold by their design names (35f1f2b): a Combine, (35f1f2c) a Duplicate of one, or (Combine hunt 2) an extrude that joins, cuts or intersects, by which snapping to a body it changed names it; or (SL #611, broken-solids hunt D5) an extrude of several profiles, whose bodies are a join's result. Any extrude of a sketch, as one that cut can be made a new body in Edit feature (#43): its pins are then lost, not the file. */
const holdsDesignNames = (item: Feature): boolean => isCombineItem(item) || isDuplicateItem(item) || isChamferItem(item) || isSketchExtrude(item) || makesPieces(item);

/**
 * Whether data from before version 32 can hold name `name` on a plain item (bug-reports #60): snapping to a shelled body
 * wrote it on the body's own item, in a file that then would not open. Its faces are of items before sketch `sketch`, or
 * gone; the upgrade (pin-maker.ts `withMakers`) moves it to the item the corner is from.
 */
const oldHeld = (name: string, sketch: string, byId: ReadonlyMap<string, { item: Feature; at: number }>): boolean => faceItems(name)?.every((id) => (byId.get(id)?.at ?? -1) < byId.get(sketch)!.at) ?? false;

function checkPins(f: Feature, content: Sketch, byId: ReadonlyMap<string, { item: Feature; at: number }>, before32: boolean): void {
  const at = `Design sketch ${f.id}`;
  const pins = content.pins as unknown;
  if (!Array.isArray(pins) || pins.length === 0) throw new Error(`${at}'s pins must be a list of at least one pin, or left out`);
  const points = new Set(content.points.map((p) => p.id));
  const seen = new Set<string>();
  const onFace = isFacePlane(f.intent.parameters.plane);
  for (const [j, pin] of pins.entries()) {
    if (!isRecord(pin) || typeof pin.point !== "string" || !points.has(pin.point)) throw new Error(`${at}'s pin ${j + 1} is not on one of the sketch's points`);
    if (seen.has(pin.point)) throw new Error(`${at} pins point ${pin.point} twice`);
    seen.add(pin.point);
    if (pin.kind !== "endpoint" && pin.kind !== "midpoint" && pin.kind !== "centre") throw new Error(`${at}'s pin on ${pin.point} must be an endpoint, a midpoint or a centre, not ${shown(pin.kind)}`);
    if (typeof pin.name !== "string" || pin.name.length === 0 || pin.name.includes("/") || (pin.kind !== "endpoint" && pin.name.includes("&"))) throw new Error(`${at}'s pin on ${pin.point} has no ${pin.kind === "endpoint" ? "vertex" : "edge"} name`);
    if (!Object.hasOwn(pin, "feature")) {
      if (!onFace) throw new Error(`${at} is on the ${shown(f.intent.parameters.plane)} plane, so its pin on ${pin.point} must name the feature whose body it is on`);
      continue;
    }
    const feature = pin.feature;
    if (typeof feature !== "string" || feature.length === 0) throw new Error(`${at}'s pin on ${pin.point} names no feature`);
    const there = byId.get(feature);
    if (there !== undefined && (there.at > byId.get(f.id)!.at || !pinnable(there.item, pin.name))) throw new Error(`${at}'s pin on ${pin.point} is on ${shown(feature)}, which is not a solid item before it in the timeline`);
    if (there !== undefined && isHeldDesignName(pin.name) && !holdsDesignNames(there.item) && !namesFaceOf(pin.name, there.item.id) && !(before32 && oldHeld(pin.name, f.id, byId))) throw new Error(`${at}'s pin on ${pin.point} has a Combine result's name but is on ${shown(feature)}, which is not a Combine or a Duplicate, or an extrude that joins, cuts or intersects`);
    if (!Array.isArray(f.dependsOn) || !f.dependsOn.includes(feature)) throw new Error(`${at} has a point pinned to ${feature} but does not depend on it`);
  }
}

/**
 * A sketch's projections, checked (step 27d): a list of at least one, each
 * with an id shaped as Design's are (counted with every other id below),
 * the feature whose body its edge is on (a solid item before the sketch,
 * or gone: deleted, the projection is held; depended on, as a pin's), the
 * edge's name (no "/"), and what it made: one of the sketch's curves, or
 * one of its points (27e: curves may be drawn from it, as from a projected
 * line's end), never another projection's. No edge is projected twice, no point is made by two
 * projections, and none is pinned too (it follows its edge already).
 */
function checkProjections(f: Feature, content: Sketch, byId: ReadonlyMap<string, { item: Feature; at: number }>, before32: boolean): void {
  const at = `Design sketch ${f.id}`;
  const list = content.projected as unknown;
  if (!Array.isArray(list) || list.length === 0) throw new Error(`${at}'s projections must be a list of at least one, or left out`);
  const points = new Set(content.points.map((p) => p.id));
  const curves = new Map(content.curves.map((c) => [c.id, c]));
  const edges = new Set<string>();
  const owned = new Set<string>();
  const pinned = new Set((content.pins ?? []).map((p) => p.point));
  for (const [j, p] of list.entries()) {
    if (!isRecord(p) || typeof p.id !== "string") throw new Error(`${at}'s projection ${j + 1} has no id`);
    const name = `${at}'s projection ${p.id}`;
    if (typeof p.feature !== "string" || p.feature.length === 0) throw new Error(`${name} names no feature`);
    const there = byId.get(p.feature);
    if (there !== undefined && (there.at > byId.get(f.id)!.at || !pinnable(there.item, typeof p.edge === "string" ? p.edge : ""))) throw new Error(`${name} is of ${shown(p.feature)}, which is not a solid item before it in the timeline`);
    if (there !== undefined && typeof p.edge === "string" && isHeldDesignName(p.edge) && !holdsDesignNames(there.item) && !namesFaceOf(p.edge, there.item.id) && !(before32 && oldHeld(p.edge, f.id, byId))) throw new Error(`${name} has a Combine result's edge name but is of ${shown(p.feature)}, which is not a Combine or a Duplicate, or an extrude that joins, cuts or intersects`);
    if (!Array.isArray(f.dependsOn) || !f.dependsOn.includes(p.feature)) throw new Error(`${at} projects an edge of ${p.feature} but does not depend on it`);
    if (typeof p.edge !== "string" || p.edge.length === 0 || p.edge.includes("/")) throw new Error(`${name} has no edge name`);
    if (edges.has(`${p.feature}/${p.edge}`)) throw new Error(`${at} projects the edge ${p.edge} of ${p.feature} twice`);
    edges.add(`${p.feature}/${p.edge}`);
    if (typeof p.made !== "string") throw new Error(`${name} made nothing`);
    const curve = curves.get(p.made);
    // A point (an edge seen end on) may be one a curve is drawn from: the sketch tool shares a point it lands on (27e).
    if (curve === undefined && !points.has(p.made)) throw new Error(`${name} made ${shown(p.made)}, which is not one of the sketch's curves or points`);
    if (Object.hasOwn(p, "corners")) {
      if (!Array.isArray(p.corners) || p.corners.length !== 2 || !p.corners.every((n) => typeof n === "string" && n.length > 0) || p.corners[0] === p.corners[1]) throw new Error(`${name} has corners that are not two different names`);
      if (curve?.kind !== "line") throw new Error(`${name} has corners but made no line`);
    }
    for (const q of [p.made, ...(curve ? curvePoints(curve) : [])]) {
      if (owned.has(q)) throw new Error(`${at}: ${q} is made by two projections`);
      if (pinned.has(q)) throw new Error(`${at}: ${q} is projected, so it can't be pinned too`);
      owned.add(q);
    }
  }
}

/** An extrude's kept shape, checked: a sketch's points and curves (checkContent), each id once, and where it lay if not on XY. */
function checkKept(kept: unknown, feature: string): void {
  const at = `Design feature ${feature}'s kept shape`;
  if (!isRecord(kept) || !Array.isArray(kept.points) || !Array.isArray(kept.curves)) throw new Error(`${at} needs points and curves lists`);
  if (Object.hasOwn(kept, "placement")) checkPlacement(kept.placement, `${at}'s placement`);
  if (Object.hasOwn(kept, "origin") && (kept.origin !== true || !Object.hasOwn(kept, "placement"))) throw new Error(`${at}'s origin must be true, on a shape with a placement, not ${shown(kept.origin)}`);
  notTooMany(kept.points.length + kept.curves.length, DESIGN_LIMITS.sketch, `${at} has`, "points and curves");
  checkContent(kept.points, kept.curves, at);
  const seen = new Set<string>();
  for (const { id } of [...kept.points, ...kept.curves] as { id: string }[]) {
    if (seen.has(id)) throw new Error(`${at} uses the id ${shown(id)} twice`);
    seen.add(id);
  }
}

/** An item's provenance, checked: its own name, and a `from` list of where it came from, each a workspace, an id and a name. */
function checkProvenance(provenance: unknown, feature: string): void {
  const at = `Design feature ${feature}`;
  const entry = (p: unknown): boolean => isRecord(p) && typeof p.workspace === "string" && typeof p.id === "string" && typeof p.label === "string";
  if (!isRecord(provenance)) throw new Error(`${at} has no provenance`);
  // Its name itself is checked with the naming rules (withRuledNames: "must be text").
  if (!isRecord(provenance.self) || typeof provenance.self.workspace !== "string" || typeof provenance.self.id !== "string") throw new Error(`${at}'s provenance has no name of its own`);
  if (!Array.isArray(provenance.from)) throw new Error(`${at}'s provenance has no 'from' list`);
  if (!provenance.from.every(entry)) throw new Error(`${at}'s provenance lists something that is not a workspace, id and name`);
}

/** The name a preset was given before U0e, from its id's number and its type: "Feature 3 (box)", "Feature 5 (extrude)" for a slot. */
export const oldPresetName = (f: Feature): string => `Feature ${idNumber(f.id) ?? f.id} (${f.intent.type})`;

/**
 * An older project's presets with short names (U0e): each named exactly
 * as presets were before (`oldPresetName`) is named for its shape and its
 * place among the presets of that shape ("Box 1", "Box 2", `freshName`,
 * skipping names in use), and every copy of its old name follows: in the
 * others' provenance (`from`) and in the descriptions of the items made
 * from it ("Sketch 3 on a face of Box 1"). A name the user gave, or any
 * other, stays. The document itself when nothing is renamed.
 */
export function withShortNames(doc: DesignDocument): DesignDocument {
  const kindOf = presetKinds(doc);
  const taken = takenNames(doc);
  const counts = new Map<ShapeKind, number>();
  const renamed = new Map<string, { old: string; label: string }>();
  for (const f of doc.timeline.features) {
    const kind = kindOf(f);
    if (kind === null) continue;
    const count = counts.get(kind) ?? 0;
    counts.set(kind, count + 1);
    const old = f.provenance?.self?.label;
    if (old !== oldPresetName(f)) continue;
    const label = freshName(SHAPE_LABELS[kind], count, taken);
    taken.add(nameKey(label));
    renamed.set(f.id, { old, label });
  }
  if (renamed.size === 0) return doc;
  const features = doc.timeline.features.map((f) => {
    const own = renamed.get(f.id);
    const from = Array.isArray(f.provenance?.from) ? f.provenance.from : [];
    const made = from.flatMap((p) => {
      const r = p?.workspace === "design" ? renamed.get(p.id) : undefined;
      return r === undefined ? [] : [r];
    });
    if (own === undefined && made.length === 0) return f;
    const summary = made.reduce((words, r) => words.split(r.old).join(r.label), f.intent.summary);
    const copies = from.map((p) => {
      const r = p?.workspace === "design" ? renamed.get(p.id) : undefined;
      return r !== undefined && p.label === r.old ? { ...p, label: r.label } : p;
    });
    return { ...f, intent: { ...f.intent, summary }, provenance: { ...f.provenance, self: own ? { ...f.provenance.self, label: own.label } : f.provenance.self, from: copies } };
  });
  return { ...doc, timeline: { ...doc.timeline, features } };
}

/**
 * The most characters a name may have (U0e2): a browser row shows about
 * 30 before its "…" and the bar's tooltip has it whole; a name is for
 * telling items apart, and the description says the rest. Each character
 * is counted once, however many code units it takes.
 */
export const NAME_LIMIT = 40;

/**
 * A file's names held to Rename's rules (app sweep 2026-10-28, finding 17),
 * so an opened design is one Rename could have made: each control
 * character run becomes a space and the spaces round a name go; a name
 * over NAME_LIMIT characters keeps its first NAME_LIMIT; a name another
 * item before it has (`nameKey`) gets " (2)", " (3)"… after it, the first
 * free one, cut to fit; and an empty name is its kind's next free name
 * ("Box 2", `freshName`), never one a named item has. Every copy of a
 * changed name follows it (`relabelled`). The document itself when every
 * name keeps to the rules. A name that is not text (a number, null) is
 * refused, naming its item: there is nothing to repair it from.
 */
export function withRuledNames(doc: DesignDocument): DesignDocument {
  const features = doc.timeline.features;
  const cleaned = features.map((f) => {
    const label: unknown = f.provenance?.self?.label;
    if (typeof label !== "string") throw new Error(`Design feature ${f.id}'s name must be text, not ${shown(label)}`);
    const spaced = label.replace(/\p{Cc}+/gu, " ").trim();
    const chars = [...spaced];
    return chars.length > NAME_LIMIT ? chars.slice(0, NAME_LIMIT).join("").trimEnd() : spaced;
  });
  // Every name now in the file, so a name made below repeats none of them, the later items' too.
  // An empty name's key is "" too, which no name made below has (each is a word and a number), so it never blocks one.
  const used = new Set(cleaned.map(nameKey));
  const kept = new Set<string>();
  // Where each repeated name's numbers carry on from, so 5,000 items of one name open in a moment (audit S2).
  const nextNumber = new Map<string, number>();
  const names = cleaned.map((name) => {
    if (name === "") return name;
    const key = nameKey(name);
    if (!kept.has(key)) {
      kept.add(key);
      return name;
    }
    for (let n = nextNumber.get(key) ?? 2; ; n++) {
      const suffix = ` (${n})`;
      const tried = `${[...name].slice(0, NAME_LIMIT - suffix.length).join("").trimEnd()}${suffix}`;
      if (used.has(nameKey(tried)) || kept.has(nameKey(tried))) continue;
      nextNumber.set(key, n + 1);
      kept.add(nameKey(tried));
      used.add(nameKey(tried));
      return tried;
    }
  });
  const kindOf = presetKinds(doc);
  const base = (f: Feature): string => {
    if (isSketchItem(f)) return "Sketch";
    if (isConstructItem(f)) return constructBase(f);
    if (isMoveItem(f)) return "Move";
    if (isCombineItem(f)) return "Combine";
    if (isPatternItem(f)) return "Pattern";
    if (isDuplicateItem(f)) return "Copy";
    if (isSketchExtrude(f)) return "Extrude";
    if (isChamferItem(f)) return "Chamfer";
    if (isShellItem(f)) return "Shell";
    const kind = kindOf(f);
    return kind === null ? "Item" : SHAPE_LABELS[kind];
  };
  // Counted in one pass, so a big file with every name empty opens in a moment (audit S2).
  const counts = new Map<string, number>();
  for (const [i, f] of features.entries()) {
    const kind = base(f);
    const before = counts.get(kind) ?? 0;
    counts.set(kind, before + 1);
    if (names[i] !== "") continue;
    names[i] = freshName(kind, before, kept);
    kept.add(nameKey(names[i]));
  }
  // Each changed name and its copies, in one pass (as `relabelled` does for one).
  const changed = new Map<string, string>();
  for (const [i, f] of features.entries()) if (names[i] !== f.provenance.self.label) changed.set(f.id, names[i]);
  if (changed.size === 0) return doc;
  const renamedTo = (o: Feature["provenance"]["self"]) => (o.workspace === "design" && changed.has(o.id) ? { ...o, label: changed.get(o.id)! } : o);
  const out = features.map((f) => ({ ...f, provenance: { ...f.provenance, self: changed.has(f.id) ? { ...f.provenance.self, label: changed.get(f.id)! } : f.provenance.self, from: Array.isArray(f.provenance.from) ? f.provenance.from.map(renamedTo) : f.provenance.from } }));
  return { ...doc, timeline: { ...doc.timeline, features: out } };
}

/**
 * Design's part of a loaded project, checked all the way down to the
 * numbers the panel shows, so a bad file is refused when it is opened
 * rather than failing later. Version 1 is migrated to version 2, and
 * version 2 to version 3 (migrateDesignV2), first.
 */
/**
 * A Move, checked (step 35e2): every one of its numbers (`MOVE_PARAMS`) a
 * finite number and nothing else; at least one body, each once, each an
 * item before it that makes a body (a Move moves bodies, never a sketch or
 * another Move).
 */
function checkMove(d: Partial<DesignDocument>, f: Feature, byId: ReadonlyMap<string, { item: Feature; at: number }>): void {
  const at = `Design move ${f.id}`;
  const p = f.intent.parameters;
  for (const key of MOVE_PARAMS) if (!isFiniteNumber(p[key])) throw new Error(`${at}: ${key} ${shown(p[key])} is not a number`);
  for (const key of Object.keys(p)) if (key !== "bodies" && key !== MOVE_SCALE && !(MOVE_PARAMS as readonly string[]).includes(key)) throw new Error(`${at} has a number ${JSON.stringify(key)} a move doesn't have`);
  // Scale (step 35e2): only when it scales, so never 1, and above 0 (0 would squash the bodies flat, a minus turn them inside out).
  if (Object.hasOwn(p, MOVE_SCALE) && !(isFiniteNumber(p[MOVE_SCALE]) && p[MOVE_SCALE] > 0 && p[MOVE_SCALE] !== 1)) throw new Error(`${at}: scale ${typeof p[MOVE_SCALE] === "string" ? JSON.stringify(p[MOVE_SCALE]) : shown(p[MOVE_SCALE])} is not a number above 0 other than 1`);
  // Version 6: the bodies by body id, and `dependsOn` the items that made them, in the same order, each once (35ec).
  const bodies: unknown = p.bodies;
  if (!Array.isArray(bodies) || bodies.length === 0) throw new Error(`${at} moves no body`);
  const once = new Set<unknown>();
  for (const id of bodies as unknown[]) {
    const maker = typeof id === "string" ? bodyItem(id) : null;
    const there = maker === null ? undefined : byId.get(maker);
    // A body deleted since is allowed, as an extrude's deleted sketch is: the rebuild fails the move naming it (the id's counter check is below).
    // So is a piece of a Combine deleted since (hunt 11-06: deleting the Combine left a file that would not open again, and broke redo).
    const deleted = maker !== null && there === undefined && ID_SHAPE.test(maker);
    if (!deleted && (there === undefined || there.at > byId.get(f.id)!.at || !isBodyOf(d, byId, id as string))) throw new Error(`${at} moves ${shown(id)}, which is not a body made before it in the timeline`);
    if (once.has(id)) throw new Error(`${at} moves ${id} twice`);
    once.add(id);
  }
  const makers = [...new Set((bodies as string[]).map((b) => bodyItem(b)!))];
  if (!Array.isArray(f.dependsOn) || f.dependsOn.length !== makers.length || makers.some((m, i) => f.dependsOn[i] !== m))
    throw new Error(`${at} must depend on exactly the items that made the bodies it moves, in their order (${makers.join(", ")})`);
}

/** An item's pieces since a body it was given (`held`) came apart, checked (version 35; splits.ts): each made by an item before it, or by one deleted since. */
function checkSplits(f: Feature, at: string, held: readonly unknown[], byId: ReadonlyMap<string, { item: Feature; at: number }>): void {
  const splits: unknown = f.intent.parameters.splits;
  if (!Object.hasOwn(f.intent.parameters, "splits")) return;
  if (Array.isArray(splits)) notTooMany(splits.length, DESIGN_LIMITS.items, `${at} keeps`, "pieces");
  const problem = splitsProblem(splits, held, (id) => {
    const maker = bodyItem(id);
    if (maker === null || !ID_SHAPE.test(maker)) return false;
    const there = byId.get(maker);
    return there === undefined || there.at < byId.get(f.id)!.at;
  });
  if (problem !== null) throw new Error(`${at}'s ${problem}`);
}

/**
 * A Combine, checked (step 35f1): its parameters exactly `COMBINE_PARAMS`;
 * a target and at least one tool, each a body made before it (by body id,
 * as a Move's; one deleted since is allowed, the rebuild fails the
 * Combine naming it), none twice and the target not a tool; an operation
 * of `COMBINE_OPERATIONS`; `keepTools` true or false; and `dependsOn` the
 * items that made them, target's first, each once.
 */
function checkCombine(d: Partial<DesignDocument>, f: Feature, byId: ReadonlyMap<string, { item: Feature; at: number }>): void {
  const at = `Design combine ${f.id}`;
  const p = f.intent.parameters;
  for (const key of Object.keys(p)) if (!(COMBINE_PARAMS as readonly string[]).includes(key) && key !== "splits") throw new Error(`${at} has a parameter ${JSON.stringify(key)} a combine doesn't have`);
  if (!(COMBINE_OPERATIONS as readonly unknown[]).includes(p.operation)) throw new Error(`${at}'s operation ${shown(p.operation)} is not join, cut or intersect`);
  if (typeof p.keepTools !== "boolean") throw new Error(`${at}'s keepTools ${shown(p.keepTools)} is not true or false`);
  // SL #507: its row's words are read from the file, so they must say what it does: every Combine's description has
  // started with its operation's verb and ended ", keeping the tools" exactly when it keeps them (combine.ts
  // combineSummary, since 35f1b; a rename says it again the same way), so a hand-edited "Join" on a Cut is refused.
  const verb = p.operation === "cut" ? "Cut " : p.operation === "join" ? "Join " : "Intersect ";
  if (!f.intent.summary.startsWith(verb)) throw new Error(`${at}'s description ${JSON.stringify(f.intent.summary)} doesn't say it is a ${p.operation}: it must start with "${verb.trim()}"`);
  if (f.intent.summary.endsWith(", keeping the tools") !== p.keepTools) throw new Error(`${at}'s description ${JSON.stringify(f.intent.summary)} ${p.keepTools ? "doesn't say it keeps its tools" : "says it keeps its tools, but it uses them up"}`);
  if (!Array.isArray(p.tools) || p.tools.length === 0) throw new Error(`${at} has no tool bodies`);
  notTooMany(p.tools.length, DESIGN_LIMITS.items, `${at} names`, "tools");
  const bodies = [p.target, ...(p.tools as unknown[])];
  const once = new Set<unknown>();
  for (const [i, id] of bodies.entries()) {
    const maker = typeof id === "string" ? bodyItem(id) : null;
    const there = maker === null ? undefined : byId.get(maker);
    const deleted = maker !== null && there === undefined && ID_SHAPE.test(maker);
    const what = i === 0 ? "its target" : `tool ${shown(id)}`;
    if (!deleted && (there === undefined || there.at > byId.get(f.id)!.at || !isBodyOf(d, byId, id as string))) throw new Error(`${at}: ${what === "its target" ? `its target ${shown(id)}` : what} is not a body made before it in the timeline`);
    if (once.has(id)) throw new Error(i > 0 && id === p.target ? `${at}'s target ${id} is also a tool` : `${at} picks ${id} twice`);
    once.add(id);
  }
  checkSplits(f, at, bodies, byId);
  const makers = [...new Set((bodies as string[]).map((b) => bodyItem(b)!))];
  if (!Array.isArray(f.dependsOn) || f.dependsOn.length !== makers.length || makers.some((m, i) => f.dependsOn[i] !== m))
    throw new Error(`${at} must depend on exactly the items that made its target and tools, in their order (${makers.join(", ")})`);
}

/**
 * An extrude's operation, checked (version 10): `operation` join, cut or
 * intersect, always with `bodies`, a list of one or more bodies made
 * before it (an item's own, or a numbered piece), none twice; or neither.
 * A body whose item was deleted is kept (the extrude then fails, naming
 * it, as a Combine does). It depends on its sketch (its sketches, of
 * several profiles: version 36), then exactly on the items that made its
 * bodies, in their order.
 */
function checkOperation(d: Partial<DesignDocument>, f: Feature, byId: ReadonlyMap<string, { item: Feature; at: number }>): void {
  const at = `Design extrude ${f.id}`;
  const p = f.intent.parameters;
  if (!(COMBINE_OPERATIONS as readonly unknown[]).includes(p.operation)) throw new Error(`${at}'s operation ${shown(p.operation)} is not join, cut or intersect`);
  if (!Array.isArray(p.bodies) || p.bodies.length === 0) throw new Error(`${at} ${p.operation}s but names no bodies to ${p.operation === "join" ? "join to" : p.operation}`);
  notTooMany(p.bodies.length, DESIGN_LIMITS.items, `${at} names`, "bodies");
  const once = new Set<unknown>();
  for (const id of p.bodies as unknown[]) {
    const maker = typeof id === "string" ? bodyItem(id) : null;
    const there = maker === null ? undefined : byId.get(maker);
    // A piece of an item deleted since is allowed too, as a Move's (hunt 11-08: deleting the Combine or extrude that made it left a file that would not open again).
    const deleted = maker !== null && there === undefined && ID_SHAPE.test(maker);
    if (!deleted && (there === undefined || there.at > byId.get(f.id)!.at || maker === f.id || !isBodyOf(d, byId, id as string))) throw new Error(`${at}: ${shown(id)} is not a body made before it in the timeline`);
    if (once.has(id)) throw new Error(`${at} picks ${id} twice`);
    once.add(id);
  }
  checkSplits(f, at, p.bodies as unknown[], byId);
  const sketches = extrudeSketches(f);
  const want = extrudeInputs(f);
  if (!Array.isArray(f.dependsOn) || f.dependsOn.length !== want.length || want.some((m, i) => f.dependsOn[i] !== m))
    throw new Error(`${at} must depend on ${sketches.length === 1 ? "its sketch" : "its sketches"}, then exactly on the items that made the bodies it ${p.operation}s, in their order (${want.join(", ")})`);
}

/**
 * Whether `id` is a body of the design by its body id (version 6): an
 * item's own ("body:feature-3", the item making a body), or a piece
 * ("body:feature-5/piece:1") the data's bodies list numbers (35ec).
 */
/**
 * A Duplicate, checked (step 35e2): its one parameter `body`, a body made
 * before it (one deleted since is allowed, as a Move's: the rebuild fails
 * the Duplicate naming it), and `dependsOn` the item that made it.
 */
function checkDuplicate(d: Partial<DesignDocument>, f: Feature, byId: ReadonlyMap<string, { item: Feature; at: number }>): void {
  const at = `Design duplicate ${f.id}`;
  const p = f.intent.parameters;
  for (const key of Object.keys(p)) if (key !== "body" && key !== "mirror" && key !== "splits") throw new Error(`${at} has a parameter ${JSON.stringify(key)} a duplicate doesn't have`);
  // Mirror body (step 35e2): the origin plane its copy is mirrored across, when it is a Mirror; from 59a3 a construction
  // plane's name, a plane made before it in the timeline (or deleted since: the rebuild fails it in words), depended on after
  // the body's item.
  const across = Object.hasOwn(p, "mirror") ? constructPlaneItem(p.mirror) : null;
  if (Object.hasOwn(p, "mirror") && across === null && !(SKETCH_PLANES as readonly unknown[]).includes(p.mirror)) throw new Error(`${at} mirrors across ${typeof p.mirror === "string" ? JSON.stringify(p.mirror) : shown(p.mirror)}, which is not an origin plane (XY, XZ or YZ) or a construction plane`);
  if (across !== null) {
    const there = byId.get(across);
    if (there === undefined ? !ID_SHAPE.test(across) : there.at >= byId.get(f.id)!.at || !isConstructItem(there.item) || CONSTRUCT_KINDS[there.item.intent.parameters.make as ConstructKind]?.makes !== "plane")
      throw new Error(`${at} mirrors across ${JSON.stringify(p.mirror)}, which is not a construction plane before it in the timeline`);
  }
  const id: unknown = p.body;
  const maker = typeof id === "string" ? bodyItem(id) : null;
  const there = maker === null ? undefined : byId.get(maker);
  // A piece of a Combine deleted since is allowed too, as a Move's or a Combine's pick of one (Combine bug hunt 11-08: the file would not open).
  const deleted = maker !== null && there === undefined && ID_SHAPE.test(maker);
  if (!deleted && (there === undefined || there.at >= byId.get(f.id)!.at || !isBodyOf(d, byId, id as string))) throw new Error(`${at} copies ${shown(id)}, which is not a body made before it in the timeline`);
  checkSplits(f, at, [id], byId);
  if (across !== null) {
    if (f.dependsOn.length !== 2 || f.dependsOn[0] !== maker || f.dependsOn[1] !== across) throw new Error(`${at} must depend on exactly the item that made the body it mirrors (${maker}), then the construction it mirrors across (${across})`);
  } else if (f.dependsOn.length !== 1 || f.dependsOn[0] !== maker) throw new Error(`${at} must depend on exactly the item that made the body it copies (${maker})`);
}

/**
 * Why a chamfer's size can't be, in words, or null (step 44a): `distance`
 * above 0 and at most CHAMFER_MAX mm; `second`, when there, the same;
 * `angle`, when there, strictly between 0° and 90°; never both.
 */
export function chamferSizeProblem(p: Readonly<Record<string, unknown>>): string | null {
  const distance = (d: unknown) => isFiniteNumber(d) && d > 0 && d <= CHAMFER_MAX;
  // Text quoted, so "2" (text) never reads as the 2 it is not.
  const said = (v: unknown) => (typeof v === "string" ? JSON.stringify(v) : shown(v));
  if (!distance(p.distance)) return `its distance ${said(p.distance)} is not above 0 and at most ${CHAMFER_MAX} mm`;
  if (Object.hasOwn(p, "second") && Object.hasOwn(p, "angle")) return "it has both a second distance and an angle, which a chamfer never has together";
  if (Object.hasOwn(p, "second") && !distance(p.second)) return `its second distance ${said(p.second)} is not above 0 and at most ${CHAMFER_MAX} mm`;
  if (Object.hasOwn(p, "angle") && !(isFiniteNumber(p.angle) && p.angle > 0 && p.angle < 90)) return `its angle ${said(p.angle)} is not between 0 and 90 degrees`;
  return null;
}

/**
 * A Chamfer, checked (step 44a): its parameters exactly `CHAMFER_PARAMS`;
 * its body one made before it (by body id, as a Move's; one deleted since
 * is allowed, the rebuild fails the Chamfer naming it); one or more edges,
 * each a held design-wide edge name (design-edges.ts), none twice; its
 * distance and any second distance or angle (`chamferSizeProblem`); any
 * `sides` one face's name for each edge; flip true or false; and `dependsOn` exactly the
 * item that made its body.
 */
function checkChamfer(d: Partial<DesignDocument>, f: Feature, byId: ReadonlyMap<string, { item: Feature; at: number }>): void {
  const at = `Design chamfer ${f.id}`;
  const p = f.intent.parameters;
  for (const key of Object.keys(p)) if (!(CHAMFER_PARAMS as readonly string[]).includes(key) && !(CHAMFER_SIZE_EXTRAS as readonly string[]).includes(key) && key !== "sides") throw new Error(`${at} has a parameter ${JSON.stringify(key)} a chamfer doesn't have`);
  const id: unknown = p.body;
  const maker = typeof id === "string" ? bodyItem(id) : null;
  const there = maker === null ? undefined : byId.get(maker);
  const deleted = maker !== null && there === undefined && ID_SHAPE.test(maker);
  if (!deleted && (there === undefined || there.at >= byId.get(f.id)!.at || !isBodyOf(d, byId, id as string))) throw new Error(`${at} chamfers ${shown(id)}, which is not a body made before it in the timeline`);
  if (!Array.isArray(p.edges) || p.edges.length === 0) throw new Error(`${at} has no edges`);
  notTooMany(p.edges.length, DESIGN_LIMITS.items, `${at} names`, "edges");
  const once = new Set<unknown>();
  for (const e of p.edges as unknown[]) {
    if (typeof e !== "string" || ruleFiveName(e) === null) throw new Error(`${at}'s edge ${shown(e)} is not an edge's name`);
    if (once.has(e)) throw new Error(`${at} names edge ${e} twice`);
    once.add(e);
  }
  if (Object.hasOwn(p, "sides")) {
    const sides: unknown = p.sides;
    if (!Array.isArray(sides) || sides.length !== p.edges.length || !sides.every((s) => typeof s === "string" && s.startsWith("face:"))) throw new Error(`${at}'s sides are not one face's name for each of its edges`);
  }
  const problem = chamferSizeProblem(p);
  if (problem !== null) throw new Error(`${at}'s size: ${problem}`);
  if (typeof p.flip !== "boolean") throw new Error(`${at}'s flip ${typeof p.flip === "string" ? JSON.stringify(p.flip) : shown(p.flip)} is not true or false`);
  if (f.dependsOn.length !== 1 || f.dependsOn[0] !== maker) throw new Error(`${at} must depend on exactly the item that made the body it chamfers (${maker})`);
}

/** A construction's base name: "Plane", "Axis" or "Point" by what its kind makes ("Plane 1"). */
export function constructBase(f: Feature): string {
  const make = f.intent.parameters.make;
  if (!isConstructKind(make)) return "Item";
  return { plane: "Plane", axis: "Axis", point: "Point" }[CONSTRUCT_KINDS[make].makes];
}

/** Why a construction's number can't be, in words, or null: a distance at most CONSTRUCT_DISTANCE_MAX mm either way, an angle at most CONSTRUCT_ANGLE_MAX degrees either way. */
export function constructNumberProblem(kind: ConstructKind, p: Readonly<Record<string, unknown>>): string | null {
  const need = kindNumber(kind);
  const said = (v: unknown) => (typeof v === "string" ? JSON.stringify(v) : shown(v));
  for (const k of ["distance", "angle"] as const) if (k !== need && Object.hasOwn(p, k)) return `it has ${k === "distance" ? "a distance" : "an angle"}, which ${kind} doesn't take`;
  if (need === "distance" && !(isFiniteNumber(p.distance) && Math.abs(p.distance) <= CONSTRUCT_DISTANCE_MAX)) return `its distance ${said(p.distance)} is not a number of mm up to ${CONSTRUCT_DISTANCE_MAX} either way`;
  if (need === "angle" && !(isFiniteNumber(p.angle) && Math.abs(p.angle) <= CONSTRUCT_ANGLE_MAX)) return `its angle ${said(p.angle)} is not a number of degrees up to ${CONSTRUCT_ANGLE_MAX} either way`;
  return null;
}

/**
 * A construction, checked (step 59a1): its parameters `CONSTRUCT_PARAMS` and
 * its kind's number; a kind the kernel makes; exactly its kind's slots, each
 * a name construct-data.ts reads, an earlier construction one before it (or
 * deleted since: the item is then held at its last answer); its number
 * (`constructNumberProblem`); its last answer one of what its kind makes;
 * its line's `way` (`wayProblem`), only on a line that is an edge; its
 * `base` a body's frame;
 * and `dependsOn` exactly `constructInputs`.
 */
function checkConstruct(f: Feature, byId: ReadonlyMap<string, { item: Feature; at: number }>): void {
  const at = `Design construction ${f.id}`;
  const p = f.intent.parameters;
  for (const key of Object.keys(p)) if (!(CONSTRUCT_PARAMS as readonly string[]).includes(key) && key !== "distance" && key !== "angle" && key !== "way" && key !== "base") throw new Error(`${at} has a parameter ${JSON.stringify(key)} a construction doesn't have`);
  const make: unknown = p.make;
  if (!isConstructKind(make)) throw new Error(`${at} makes ${typeof make === "string" ? JSON.stringify(make) : shown(make)}, which is not a construction this SpindleLabs makes`);
  if (!isRecord(p.inputs)) throw new Error(`${at} has no inputs`);
  const given: Record<string, unknown> = p.inputs;
  const slots: readonly string[] = CONSTRUCT_KINDS[make].slots;
  for (const key of Object.keys(given)) if (!slots.includes(key)) throw new Error(`${at} has an input ${JSON.stringify(key)}, which ${make} doesn't take`);
  const here = byId.get(f.id)!.at;
  for (const slot of slots) {
    const name: unknown = given[slot];
    if (!Object.hasOwn(given, slot)) throw new Error(`${at} has no ${slot}`);
    const ref = readConstructRef(name);
    if (ref === null) throw new Error(`${at}'s ${slot} ${typeof name === "string" ? JSON.stringify(name) : shown(name)} is not a name of a plane, axis, point, face, edge or corner`);
    if (ref.kind !== "construct") continue;
    const there = byId.get(ref.item);
    if (there === undefined ? !ID_SHAPE.test(ref.item) : there.at >= here || !isConstructItem(there.item)) throw new Error(`${at}'s ${slot} names ${ref.item}, which is not a construction before it in the timeline`);
  }
  const problem = constructNumberProblem(make, p);
  if (problem !== null) throw new Error(`${at}: ${problem}`);
  const wrong = answerProblem(p.answer, CONSTRUCT_KINDS[make].makes);
  if (wrong !== null) throw new Error(`${at}'s last answer: ${wrong}`);
  if (Object.hasOwn(p, "way")) {
    const no = wayProblem(p.way);
    if (no !== null) throw new Error(`${at}'s line's way: ${no}`);
    if (readConstructRef(given.line)?.kind !== "edge") throw new Error(`${at} says which way its line runs but has no line made on an edge`);
  }
  if (Object.hasOwn(p, "base")) {
    const base: unknown = p.base;
    if (!isRecord(base) || Object.keys(base).some((k) => k !== "body" && k !== "loose") || (Object.hasOwn(base, "loose") && base.loose !== true)) throw new Error(`${at}'s base is not a body's frame`);
    checkBodyFrame(base.body, `${at}'s base`);
  }
  const inputs = constructInputs(given, make);
  if (f.dependsOn.length !== inputs.length || inputs.some((id, k) => f.dependsOn[k] !== id)) throw new Error(`${at} must depend on exactly the items it is made from (${inputs.length === 0 ? "none" : inputs.join(", ")})`);
}

/**
 * A Pattern, checked (step 61): its values (pattern-values.ts
 * `patternParamsProblem`: exactly its kind's keys, every limit the tool
 * keeps); at least one body, each once, each a body made before it (one
 * deleted since is allowed, as a Move's: the rebuild fails or warns naming
 * it); and `dependsOn` exactly the items that made them, each once, in the
 * order first picked.
 */
function checkPattern(d: Partial<DesignDocument>, f: Feature, byId: ReadonlyMap<string, { item: Feature; at: number }>): void {
  const at = `Design pattern ${f.id}`;
  const p = f.intent.parameters;
  const problem = patternParamsProblem(p);
  if (problem !== null) throw new Error(`${at}: ${problem}`);
  const bodies: unknown = p.bodies;
  if (!Array.isArray(bodies) || bodies.length === 0) throw new Error(`${at} patterns no body`);
  notTooMany(bodies.length, DESIGN_LIMITS.items, `${at} names`, "bodies");
  const once = new Set<unknown>();
  const makers: string[] = [];
  for (const id of bodies as unknown[]) {
    const maker = typeof id === "string" ? bodyItem(id) : null;
    const there = maker === null ? undefined : byId.get(maker);
    const deleted = maker !== null && there === undefined && ID_SHAPE.test(maker);
    if (!deleted && (there === undefined || there.at >= byId.get(f.id)!.at || !isBodyOf(d, byId, id as string))) throw new Error(`${at} patterns ${shown(id)}, which is not a body made before it in the timeline`);
    if (once.has(id)) throw new Error(`${at} patterns ${id} twice`);
    once.add(id);
    if (!makers.includes(maker!)) makers.push(maker!);
  }
  checkSplits(f, at, bodies, byId);
  // Round a construction axis (step 59a3b): an axis made before it in the timeline (or deleted since: the rebuild fails it in
  // words), depended on after the bodies' items.
  const axis = p.kind === "circular" ? turnAxisItem(p.axis) : null;
  if (axis !== null) {
    const there = byId.get(axis);
    if (there === undefined ? !ID_SHAPE.test(axis) : there.at >= byId.get(f.id)!.at || !isConstructItem(there.item) || CONSTRUCT_KINDS[there.item.intent.parameters.make as ConstructKind]?.makes !== "axis")
      throw new Error(`${at} turns round ${JSON.stringify(p.axis)}, which is not a construction axis before it in the timeline`);
  }
  const want = axis === null ? makers : [...makers, axis];
  if (f.dependsOn.length !== want.length || f.dependsOn.some((x, i) => x !== want[i]))
    throw new Error(axis === null ? `${at} must depend on exactly the items that made the bodies it patterns (${makers.join(", ")}), in that order` : `${at} must depend on exactly the items that made the bodies it patterns (${makers.join(", ")}), in that order, then the construction it turns round (${axis})`);
}

/**
 * A Shell, checked (step 35h2c): its parameters exactly `SHELL_PARAMS`;
 * its body one made before it (by body id, as a Chamfer's; one deleted
 * since is allowed, the rebuild fails the Shell naming it); its open faces
 * a list (empty: sealed) of face names, none twice; its wall thickness
 * (`shellThicknessProblem`); and `dependsOn` exactly the item that made
 * its body.
 */
function checkShell(d: Partial<DesignDocument>, f: Feature, byId: ReadonlyMap<string, { item: Feature; at: number }>): void {
  const at = `Design shell ${f.id}`;
  const p = f.intent.parameters;
  for (const key of Object.keys(p)) if (!(SHELL_PARAMS as readonly string[]).includes(key)) throw new Error(`${at} has a parameter ${JSON.stringify(key)} a shell doesn't have`);
  const id: unknown = p.body;
  const maker = typeof id === "string" ? bodyItem(id) : null;
  const there = maker === null ? undefined : byId.get(maker);
  const deleted = maker !== null && there === undefined && ID_SHAPE.test(maker);
  if (!deleted && (there === undefined || there.at >= byId.get(f.id)!.at || !isBodyOf(d, byId, id as string))) throw new Error(`${at} hollows ${shown(id)}, which is not a body made before it in the timeline`);
  if (!Array.isArray(p.faces)) throw new Error(`${at} has no list of open faces`);
  notTooMany(p.faces.length, DESIGN_LIMITS.items, `${at} names`, "open faces");
  const once = new Set<unknown>();
  for (const face of p.faces as unknown[]) {
    if (typeof face !== "string" || !isFacePlane(face) || faceFeature(face) === null) throw new Error(`${at}'s open face ${shown(face)} is not a face's name`);
    if (once.has(face)) throw new Error(`${at} names open face ${face} twice`);
    once.add(face);
  }
  const problem = shellThicknessProblem(p.thickness);
  if (problem !== null) throw new Error(`${at}'s ${problem.slice("its ".length)}`);
  if (f.dependsOn.length !== 1 || f.dependsOn[0] !== maker) throw new Error(`${at} must depend on exactly the item that made the body it hollows (${maker})`);
}

function isBodyOf(d: Partial<DesignDocument>, byId: ReadonlyMap<string, { item: Feature }>, id: string): boolean {
  const maker = bodyItem(id);
  if (maker === null) return false;
  const at = byId.get(maker);
  if (!numberedWhenBuilt(id, at?.item)) return at !== undefined && makesBody(at.item);
  return at !== undefined && makesPieces(at.item) && Array.isArray(d.bodies) && d.bodies.some((b) => isRecord(b) && b.id === id);
}

/**
 * A version 5 file's bodies (35e): each listed once, as "body:" and an
 * item's id, never a sketch's or a Move's, no number given twice, and the
 * counter above all of them, so no new body could take one. A body whose
 * item is gone, or an item with no number, is what a file edited by hand
 * (or by another program) can hold: the reader settles both as an edit
 * would (`numberBodies`: the number dropped, the next number given), so
 * every number the file gives stays as it is.
 */
function checkBodies(d: Partial<DesignDocument>, byId: ReadonlyMap<string, { item: Feature }>) {
  const { bodies, nextBody } = d;
  if (!Array.isArray(bodies)) throw new Error("Design data has no bodies list (each body's id and number)");
  notTooMany(bodies.length, DESIGN_LIMITS.items, "Design data has", "bodies");
  if (!Number.isSafeInteger(nextBody) || nextBody! < 1) throw new Error(`Design data's nextBody ${shown(nextBody)} is not a counting number`);
  if (nextBody! > MAX_NEXT_ID) throw new Error(`Design data's nextBody ${nextBody} is above ${MAX_NEXT_ID}, more bodies than a design can number`);
  const ids = new Set<string>();
  const numbers = new Set<number>();
  let faceCount = 0;
  for (const [i, b] of bodies.entries()) {
    if (!isRecord(b) || typeof b.id !== "string") throw new Error(`Design body ${i + 1} has no id`);
    const m = /^body:([^:/]+)$/.exec(b.id);
    const item = m ? byId.get(m[1])?.item : undefined;
    // A piece (35f1): "body:<a Combine>/piece:<k>"; one whose Combine is gone is dropped by `numberBodies`, as a body whose item is.
    const maker = isPiece(b.id) ? byId.get(bodyItem(b.id)!)?.item : undefined;
    if (isPiece(b.id) ? maker !== undefined && !makesPieces(maker) : !m || (item && !makesBody(item) && !isExtrudeJoin(item)))
      throw new Error(`Design body ${shown(b.id)} is not "body:" and the id of an item that makes a body, or a piece of a Combine or of an extrude that joins, cuts or intersects`);
    if (ids.has(b.id)) throw new Error(`Design body ${b.id} is listed twice`);
    ids.add(b.id);
    if (!Number.isSafeInteger(b.number) || b.number < 1) throw new Error(`Design body ${b.id}'s number ${typeof b.number === "string" ? JSON.stringify(b.number) : shown(b.number)} is not a counting number`);
    if (numbers.has(b.number)) throw new Error(`Design body number ${b.number} is given twice`);
    numbers.add(b.number);
    if (b.number >= nextBody!) throw new Error(`Design data's nextBody ${nextBody} is not above body ${b.id}'s number ${b.number}, so a new body could repeat it`);
    if (Object.hasOwn(b, "faces")) faceCount += checkPieceFaces(b as Record<string, unknown> & { id: string }, faceCount, item);
  }
}

/** A piece's remembered faces (version 13, hunt 11-06): only on a piece, a list of its faces' names, each once; how many it holds. `before` counts the earlier pieces' names, so the limit is on them all. */
function checkPieceFaces(b: Record<string, unknown> & { id: string }, before: number, item: Feature | undefined): number {
  const { faces } = b;
  // And an Extrude Join's own body (version 16), the piece holding only the extrude.
  if (!numberedWhenBuilt(b.id, item)) throw new Error(`Design body ${b.id} has faces, which only a Combine's piece remembers`);
  if (!Array.isArray(faces) || faces.length === 0) throw new Error(`Design body ${b.id}'s faces are not a list of face names`);
  notTooMany(before + faces.length, DESIGN_LIMITS.faces, "Design data's pieces have at least", "face names together");
  const seen = new Set<string>();
  for (const name of faces as unknown[]) {
    if (typeof name !== "string" || !name.startsWith("face:")) throw new Error(`Design body ${b.id}'s face ${typeof name === "string" ? JSON.stringify(name) : shown(name)} is not a face's name`);
    if (seen.has(name)) throw new Error(`Design body ${b.id} lists face ${name} twice`);
    seen.add(name);
  }
  return faces.length;
}

/** Whether version 7 data holds what only version 8 brought (47e, 47f): a construction curve, or a distance or diameter dimension, in a sketch or a kept shape. */
function hasVersion8Fields(d: Record<string, unknown>): boolean {
  const curves = (list: unknown) => Array.isArray(list) && list.some((c) => isRecord(c) && Object.hasOwn(c, "construction"));
  const dims = (list: unknown) => Array.isArray(list) && list.some((c) => isRecord(c) && (c.kind === "distance" || c.kind === "diameter"));
  const sketches = Array.isArray(d.sketches) ? d.sketches.filter(isRecord) : [];
  const kept = isRecord(d.kept) ? Object.values(d.kept).filter(isRecord) : [];
  return sketches.some((s) => curves(s.curves) || dims(s.constraints)) || kept.some((k) => curves(k.curves));
}

/** Whether version 8 data holds what only version 9 brought (step 48): an extrude of a sketch naming its region. */
function hasVersion9Fields(d: Record<string, unknown>): boolean {
  const features = isRecord(d.timeline) && Array.isArray(d.timeline.features) ? d.timeline.features : [];
  return features.some((f) => isRecord(f) && isRecord(f.intent) && isRecord(f.intent.parameters) && Object.hasOwn(f.intent.parameters, "region"));
}

/** Whether version 9 data holds what only version 10 brought: an extrude with an operation (Join, Cut or Intersect) or the bodies it works on. */
function hasVersion10Fields(d: Record<string, unknown>): boolean {
  const features = isRecord(d.timeline) && Array.isArray(d.timeline.features) ? d.timeline.features : [];
  return features.some((f) => isRecord(f) && isRecord(f.intent) && f.intent.type === "extrude" && isRecord(f.intent.parameters) && (Object.hasOwn(f.intent.parameters, "operation") || Object.hasOwn(f.intent.parameters, "bodies")));
}

/** Whether version 10 data holds what only version 11 brought (step 35e2m): a Duplicate. */
function hasVersion11Fields(d: Record<string, unknown>): boolean {
  const features = isRecord(d.timeline) && Array.isArray(d.timeline.features) ? d.timeline.features : [];
  return features.some((f) => isRecord(f) && isRecord(f.intent) && f.intent.type === "duplicate");
}

/** Whether version 11 data holds what only version 12 brought (step 35e2n): a Move's scale factor (Scale) or a Duplicate's mirror plane (Mirror body). */
function hasVersion12Fields(d: Record<string, unknown>): boolean {
  const features = isRecord(d.timeline) && Array.isArray(d.timeline.features) ? d.timeline.features : [];
  return features.some((f) => isRecord(f) && isRecord(f.intent) && isRecord(f.intent.parameters) && ((f.intent.type === "move" && Object.hasOwn(f.intent.parameters, MOVE_SCALE)) || (f.intent.type === "duplicate" && Object.hasOwn(f.intent.parameters, "mirror"))));
}

/** Whether version 12 data holds what only version 13 brought (hunt 11-06): a Combine piece's remembered faces. */
const hasVersion13Fields = (d: Record<string, unknown>): boolean => Array.isArray(d.bodies) && d.bodies.some((b) => isRecord(b) && Object.hasOwn(b, "faces"));

/** Whether version 13 data holds what only version 14 brought (FK2): a circle tagged with its fit, in a sketch or a kept shape. */
function hasVersion14Fields(d: Record<string, unknown>): boolean {
  const curves = (list: unknown) => Array.isArray(list) && list.some((c) => isRecord(c) && Object.hasOwn(c, "fit"));
  const sketches = Array.isArray(d.sketches) ? d.sketches.filter(isRecord) : [];
  const kept = isRecord(d.kept) ? Object.values(d.kept).filter(isRecord) : [];
  return sketches.some((s) => curves(s.curves)) || kept.some((k) => curves(k.curves));
}

/** Whether version 14 data holds what only version 15 brought (35f1f2b): a pin or projection by a Combine result's edge name (design-edges.ts). */
/** Whether version 18 data has a face sketch recording which way its face was drawn (SL #583 item 3), which only version 19 holds. */
function hasVersion19Fields(d: Record<string, unknown>): boolean {
  return (Array.isArray(d.sketches) ? d.sketches : []).some((s) => isRecord(s) && isRecord(s.face) && Object.hasOwn(s.face, "reversed"));
}

/** Whether version 20 data has a symmetric extrude (step 53a1), which only version 21 holds. */
function hasVersion21Fields(d: Record<string, unknown>): boolean {
  const features = isRecord(d.timeline) && Array.isArray(d.timeline.features) ? d.timeline.features : [];
  return features.some((f) => isRecord(f) && isRecord(f.intent) && isRecord(f.intent.parameters) && Object.hasOwn(f.intent.parameters, "symmetric"));
}

/** Whether version 22 data has a Through all extrude (Ben 2026-11-14), which only version 23 holds. */
/** Whether version 25 data has a construction (step 59a1), which only version 26 brought. */
function hasVersion26Fields(d: Record<string, unknown>): boolean {
  const features = isRecord(d.timeline) && Array.isArray(d.timeline.features) ? d.timeline.features : [];
  return features.some((f) => isRecord(f) && isRecord(f.intent) && f.intent.type === "construct");
}

/** Whether version 24 data has a Pattern (step 61), which only version 25 brought. */
function hasVersion25Fields(d: Record<string, unknown>): boolean {
  const features = isRecord(d.timeline) && Array.isArray(d.timeline.features) ? d.timeline.features : [];
  return features.some((f) => isRecord(f) && isRecord(f.intent) && f.intent.type === "pattern");
}

/** Whether version 23 data has a Chamfer (step 44a), which only version 24 brought. */
function hasVersion24Fields(d: Record<string, unknown>): boolean {
  const features = isRecord(d.timeline) && Array.isArray(d.timeline.features) ? d.timeline.features : [];
  return features.some((f) => isRecord(f) && isRecord(f.intent) && f.intent.type === "chamfer");
}

/** Whether version 26 data has a Shell (step 35h2c), which only version 27 brought. */
function hasVersion27Fields(d: Record<string, unknown>): boolean {
  const features = isRecord(d.timeline) && Array.isArray(d.timeline.features) ? d.timeline.features : [];
  return features.some((f) => isRecord(f) && isRecord(f.intent) && f.intent.type === "shell");
}

/**
 * Whether version 27 data uses a construction (step 59a3), which only version
 * 28 brought: a sketch on a construction plane (its plane `construct:<id>`,
 * or a sketch keeping the frame `drawn`), a Duplicate mirroring across one, or
 * a construction's eye or the Construction folder's in the hidden list.
 */
function hasVersion28Fields(d: Record<string, unknown>): boolean {
  const features = isRecord(d.timeline) && Array.isArray(d.timeline.features) ? d.timeline.features : [];
  const onConstruct = (v: unknown) => typeof v === "string" && v.startsWith(CONSTRUCT_REF);
  const constructs = new Set<unknown>();
  for (const f of features) {
    if (!isRecord(f) || !isRecord(f.intent)) continue;
    if (f.intent.type === "construct") constructs.add(f.id);
    const p = f.intent.parameters;
    if (!isRecord(p)) continue;
    if (f.intent.type === "sketch" && onConstruct(p.plane)) return true;
    if (f.intent.type === "duplicate" && onConstruct(p.mirror)) return true;
  }
  if ((Array.isArray(d.sketches) ? d.sketches : []).some((s) => isRecord(s) && Object.hasOwn(s, "drawn"))) return true;
  return (Array.isArray(d.hidden) ? d.hidden : []).some((id) => id === EYE_FOLDERS.constructions || constructs.has(id));
}

/** Whether version 28 data has a Pattern round a construction axis (step 59a3b), which only version 29 brought. */
function hasVersion29Fields(d: Record<string, unknown>): boolean {
  const features = isRecord(d.timeline) && Array.isArray(d.timeline.features) ? d.timeline.features : [];
  return features.some((f) => isRecord(f) && isRecord(f.intent) && f.intent.type === "pattern" && isRecord(f.intent.parameters) && typeof f.intent.parameters.axis === "string" && f.intent.parameters.axis.startsWith(CONSTRUCT_REF));
}

/** Whether older data has an extrude going up to a face or through one wall only, which only version 37 has. */
function hasVersion37Fields(d: Record<string, unknown>): boolean {
  const features = isRecord(d.timeline) && Array.isArray(d.timeline.features) ? d.timeline.features : [];
  return features.some((f) => isRecord(f) && isRecord(f.intent) && f.intent.type === "extrude" && isRecord(f.intent.parameters) && (Object.hasOwn(f.intent.parameters, "to") || Object.hasOwn(f.intent.parameters, "wall")));
}

/** Whether older data has a face sketch marked `sided`, which only version 38 marks. */
function hasVersion38Fields(d: Record<string, unknown>): boolean {
  return Array.isArray(d.sketches) && d.sketches.some((s) => isRecord(s) && isRecord(s.face) && Object.hasOwn(s.face, "sided"));
}

/**
 * Version 37 data as version 38 (bug-reports #75): every sketch on a face marked `sided`, so one whose face an extrude's
 * Flip had turned round is built on the side it was saved on; the first rebuild with the face still the way it was drawn
 * takes the mark off (rebuild.ts `unsided`), and from then on the sketch turns round with its face.
 */
export function migrateDesignV37(d: Record<string, unknown>): Record<string, unknown> {
  if (!Array.isArray(d.sketches)) return { ...d, version: 38 };
  const sketches = d.sketches.map((s) => (isRecord(s) && isRecord(s.face) ? { ...s, face: { ...s.face, sided: true } } : s));
  return { ...d, sketches, version: 38 };
}

/**
 * How an extrude ends, checked: Through all (version 23), through the first wall only or up to a face (version 37), one of
 * them at most and never symmetric; the face's item before it, or deleted since (the extrude then fails, saying so).
 */
function checkEnd(f: Feature, i: number, byId: ReadonlyMap<string, { item: Feature; at: number }>): void {
  const p = f.intent.parameters;
  if (Object.hasOwn(p, "through") && p.through !== true) throw new Error(`Design feature ${f.id}: through must be true or left out, not ${shown(p.through)}`);
  if (p.through === true && p.operation !== "cut" && p.operation !== "intersect") throw new Error(`Design feature ${f.id} goes through all but is not a Cut or Intersect: only those have bodies to go through`);
  if (p.through === true && p.symmetric === true) throw new Error(`Design feature ${f.id} goes through all and is symmetric: Through all goes one way from its sketch`);
  if (Object.hasOwn(p, "wall")) {
    if (p.wall !== true) throw new Error(`Design feature ${f.id}: wall must be true or left out, not ${shown(p.wall)}`);
    if (p.operation !== "cut") throw new Error(`Design feature ${f.id} goes through one wall but is not a Cut`);
  }
  if (Object.hasOwn(p, "to")) {
    const item = isFacePlane(p.to) ? faceFeature(p.to) : null;
    if (item === null) throw new Error(`Design feature ${f.id} goes up to ${shown(p.to)}, which is not a face's name this SpindleLabs makes`);
    const there = byId.get(item);
    if (there === undefined ? !ID_SHAPE.test(item) : there.at >= i || !hasOwnFaces(there.item)) throw new Error(`Design feature ${f.id} goes up to a face of ${shown(item)}, which is not a solid item before it in the timeline`);
  }
  const ends = ["through", "wall", "to"].filter((k) => Object.hasOwn(p, k));
  if (ends.length > 1) throw new Error(`Design feature ${f.id} ends in more than one way (${ends.join(" and ")})`);
  if (ends.length > 0 && p.symmetric === true) throw new Error(`Design feature ${f.id} is symmetric but ends ${ends[0] === "to" ? "on a face" : "past a wall"}: that goes one way from its sketch`);
}

function hasVersion23Fields(d: Record<string, unknown>): boolean {
  const features = isRecord(d.timeline) && Array.isArray(d.timeline.features) ? d.timeline.features : [];
  return features.some((f) => isRecord(f) && isRecord(f.intent) && isRecord(f.intent.parameters) && Object.hasOwn(f.intent.parameters, "through"));
}

/** Whether version 21 data has a face sketch marked as drawn before version 22 (SL #707), which only version 22 marks. */
function hasVersion22Fields(d: Record<string, unknown>): boolean {
  return (Array.isArray(d.sketches) ? d.sketches : []).some((s) => isRecord(s) && isRecord(s.face) && Object.hasOwn(s.face, "first"));
}

/**
 * Version 21 data as version 22 (SL #707): each face sketch with a body frame is marked `first`, as drawn before. Its
 * frame is the first input face's of the face it was drawn on (the target's on a face a Join merged from level faces),
 * which is what carries it, so the design builds as it did; from version 22 a sketch records the frame of the input
 * face its name names. Anything not a sketch on a face with a body frame is left for the checks.
 */
/**
 * Version 29 data as version 30 (SL #759 item 4): every face sketch with a body frame marked `unbased`, its frame
 * recorded without the base a body extruded from a placed sketch now starts from; the rebuild carries it as before and
 * writes it again by today's rule (rebuild.ts `rebased`), which takes the mark off.
 */
export function migrateDesignV29(d: Record<string, unknown>): Record<string, unknown> {
  if (!Array.isArray(d.sketches)) return { ...d, version: 30 };
  const sketches = d.sketches.map((s) => (isRecord(s) && isRecord(s.face) && Object.hasOwn(s.face, "body") ? { ...s, face: { ...s.face, unbased: true } } : s));
  return { ...d, sketches, version: 30 };
}

/** Whether version 30 data gives a body a colour, which version 31 brought. */
function hasVersion31Fields(d: Record<string, unknown>): boolean {
  return Object.hasOwn(d, "colours");
}

/** Whether older data has a kept shape marked `origin` or a face sketch marked `unchamfered`, which only version 33 has. */
function hasVersion33Fields(d: Record<string, unknown>): boolean {
  if (isRecord(d.kept) && Object.values(d.kept).some((k) => isRecord(k) && Object.hasOwn(k, "origin"))) return true;
  return Array.isArray(d.sketches) && d.sketches.some((s) => isRecord(s) && isRecord(s.face) && Object.hasOwn(s.face, "unchamfered"));
}

/**
 * Version 32 data as version 33 (bug-reports #61 L3-4): every sketch with a body frame on a face named after a Chamfer's
 * (its own, or a Shell's wall or a copy made from it, whose names hold that name encoded) marked `unchamfered`, its frame
 * recorded without the one its body had when chamfered; the rebuild carries it as before and writes it again (rebuild.ts
 * `rebased`), which takes the mark off.
 */
export function migrateDesignV32(d: Record<string, unknown>): Record<string, unknown> {
  const features = isRecord(d.timeline) && Array.isArray(d.timeline.features) ? d.timeline.features : [];
  const on = new Set(features.flatMap((f) => (isRecord(f) && isRecord(f.intent) && isRecord(f.intent.parameters) && typeof f.intent.parameters.plane === "string" && f.intent.parameters.plane.includes("chamfer") ? [f.id] : [])));
  if (!Array.isArray(d.sketches) || on.size === 0) return { ...d, version: 33 };
  const sketches = d.sketches.map((s) => (isRecord(s) && on.has(s.id) && isRecord(s.face) && Object.hasOwn(s.face, "body") ? { ...s, face: { ...s.face, unchamfered: true } } : s));
  return { ...d, sketches, version: 33 };
}

/** Whether older data has a projection naming the corners its line's ends are on, which only version 34 has. */
function hasVersion34Fields(d: Record<string, unknown>): boolean {
  return Array.isArray(d.sketches) && d.sketches.some((s) => isRecord(s) && Array.isArray(s.projected) && s.projected.some((p) => isRecord(p) && Object.hasOwn(p, "corners")));
}

/** What `hasVersion35Fields` looks for, in words. */
const VERSION_35_WORDS = "the way a construction's line runs, the body a construction goes with, the faces a chamfer is measured along or the pieces of a body an item keeps";

/** Whether older data has a field only version 35 has: a construction's `way` or `base`, a Chamfer's `sides`, a sketch's `drawnOn` or an item's `splits`. */
function hasVersion35Fields(d: Record<string, unknown>): boolean {
  if (Array.isArray(d.sketches) && d.sketches.some((s) => isRecord(s) && Object.hasOwn(s, "drawnOn"))) return true;
  const features = isRecord(d.timeline) && Array.isArray(d.timeline.features) ? d.timeline.features : [];
  return features.some((f) => {
    if (!isRecord(f) || !isRecord(f.intent) || !isRecord(f.intent.parameters)) return false;
    const has = (type: string, key: string) => (f.intent as Record<string, unknown>).type === type && Object.hasOwn((f.intent as { parameters: object }).parameters, key);
    return has("construct", "way") || has("construct", "base") || has("chamfer", "sides") || ["duplicate", "pattern", "combine", "extrude"].some((type) => has(type, "splits"));
  });
}

/** Whether older data has an extrude with both other profiles (`more`) and an `operation`, which only version 36 has. */
function hasVersion36Fields(d: Record<string, unknown>): boolean {
  const features = isRecord(d.timeline) && Array.isArray(d.timeline.features) ? d.timeline.features : [];
  return features.some((f) => isRecord(f) && isRecord(f.intent) && f.intent.type === "extrude" && isRecord(f.intent.parameters) && Object.hasOwn(f.intent.parameters, "more") && Object.hasOwn(f.intent.parameters, "operation"));
}

/** Whether version 29 data has a face sketch marked `unbased`, which only version 30 marks. */
function hasVersion30Fields(d: Record<string, unknown>): boolean {
  return Array.isArray(d.sketches) && d.sketches.some((s) => isRecord(s) && isRecord(s.face) && Object.hasOwn(s.face, "unbased"));
}

export function migrateDesignV21(d: Record<string, unknown>): Record<string, unknown> {
  if (!Array.isArray(d.sketches)) return { ...d, version: 22 };
  const sketches = d.sketches.map((s) => (isRecord(s) && isRecord(s.face) && Object.hasOwn(s.face, "body") ? { ...s, face: { ...s.face, first: true } } : s));
  return { ...d, sketches, version: 22 };
}

/** Whether version 17 data has an extrude holding more profiles (`more`), which only version 18 allows. */
function hasVersion18Fields(d: Record<string, unknown>): boolean {
  const features = isRecord(d.timeline) && Array.isArray(d.timeline.features) ? d.timeline.features : [];
  return features.some((f) => isRecord(f) && isRecord(f.intent) && isRecord(f.intent.parameters) && Object.hasOwn(f.intent.parameters, "more"));
}

/** Whether version 16 data has a constraint naming a point that follows a body, which only version 17 (#517) allows. */
function hasVersion17Fields(d: Record<string, unknown>): boolean {
  // Read before the data is checked (the fuzzer's saved inputs: a projected list that is text), so only lists of records
  // count; anything else is refused by the checks after, in their own words.
  const list = (x: unknown): Record<string, unknown>[] => (Array.isArray(x) ? x.filter(isRecord) : []);
  return list(d.sketches).some((s) => {
    if (!Array.isArray(s.curves) || !Array.isArray(s.constraints) || (s.pins !== undefined && !Array.isArray(s.pins)) || (s.projected !== undefined && !Array.isArray(s.projected))) return false;
    const follows = followedIn({ ...s, curves: list(s.curves), pins: list(s.pins), projected: list(s.projected) } as unknown as Sketch);
    return list(s.constraints).some((c) => (c.kind === "fix" ? [c.point] : [c.a, c.b]).some((p) => typeof p === "string" && follows.has(p)));
  });
}

function hasVersion15Fields(d: Record<string, unknown>): boolean {
  const sketches = Array.isArray(d.sketches) ? d.sketches.filter(isRecord) : [];
  const held = (list: unknown, key: string) => Array.isArray(list) && list.some((x) => isRecord(x) && typeof x[key] === "string" && isHeldDesignName(x[key]));
  return sketches.some((s) => held(s.pins, "name") || held(s.projected, "edge"));
}

/**
 * Version 15 data as version 16 (hunt 11-08): an Extrude Join's pieces
 * holding only the extrude were `body:<the extrude>/piece:<k>`, numbered
 * from 1 in rank order when first built and kept by their faces after;
 * version 16 gives the first of them the extrude's own id and numbers the
 * others from 1 (docs/document-model.md section 8), finding them by their
 * faces the same way. So piece 1 becomes `body:<the extrude>` and piece k
 * piece k − 1, its number and faces kept, everywhere the data names a
 * body: the bodies list, the eyes, and each Move's, Combine's, Duplicate's
 * and operation extrude's bodies; the same file builds the same bodies at
 * the same places. Only a Join's (a Cut's or an Intersect's pieces keep
 * their names), and anything not a body id is left for the checks. Version
 * 15 data already naming a Join's own id is refused: version 15 never
 * wrote one.
 */
export function migrateDesignV15(d: Record<string, unknown>): Record<string, unknown> {
  if (!isRecord(d.timeline) || !Array.isArray(d.timeline.features)) return { ...d, version: 16 };
  const features: unknown[] = d.timeline.features;
  // An id that is not text names no body (bodyItem gives text), so it is left in: the checks refuse it.
  const isJoin = (f: unknown): f is { id: unknown } => isRecord(f) && isRecord(f.intent) && f.intent.type === "extrude" && isRecord(f.intent.parameters) && f.intent.parameters.operation === "join";
  // No join leaves every name as it was, so data with none goes through the same renaming (a shortcut here would be
  // a mutant no test can tell apart).
  const joins = new Set<unknown>(features.filter(isJoin).map((f) => f.id));
  const renamed = (id: unknown): unknown => {
    if (typeof id !== "string") return id;
    const item = bodyItem(id);
    if (item === null || !joins.has(item)) return id;
    if (!isPiece(id)) throw new Error(`Design data says version 15 but names ${id}, an Extrude Join's own body, which version 16 brought`);
    const k = Number(id.slice(id.lastIndexOf(":") + 1));
    return k === 1 ? bodyIdOf(item) : `${bodyIdOf(item)}/piece:${k - 1}`;
  };
  const list = (ids: unknown) => (Array.isArray(ids) ? ids.map(renamed) : ids);
  // SL #512 item 1: a description naming a Join's piece 1, which is now the Join's own body, said as one made today says
  // it ("Copy of Extrude 1", not "Copy of a piece of Extrude 1"): every description names a body as "a piece of" its
  // item's name or as the name alone (bodyWords), so the words for that body change, and only when they appear once
  // among the item's words, so the change can't land on another piece's. Anything else is left as saved.
  const ownWords = (f: Record<string, unknown>, summary: string): string => {
    const p = isRecord(f.intent) && isRecord(f.intent.parameters) ? f.intent.parameters : {};
    const named = [p.target, p.body, ...(Array.isArray(p.tools) ? p.tools : []), ...(Array.isArray(p.bodies) ? p.bodies : [])].filter((b): b is string => typeof b === "string");
    const from = isRecord(f.provenance) && Array.isArray(f.provenance.from) ? f.provenance.from : [];
    let out = summary;
    for (const join of new Set(named.filter((b) => renamed(b) !== b && !isPiece(renamed(b) as string)).map((b) => bodyItem(b)!))) {
      const label = from.find((x) => isRecord(x) && x.id === join);
      if (!isRecord(label) || typeof label.label !== "string") continue;
      const words = `a piece of ${label.label}`;
      if (named.filter((b) => bodyItem(b) === join).length !== 1 || out.split(words).length !== 2) continue;
      out = out.replace(words, () => label.label as string);
    }
    return out;
  };
  const timeline = d.timeline;
  const out = features.map((f) => {
    if (!isRecord(f) || !isRecord(f.intent) || !isRecord(f.intent.parameters)) return f;
    const p = f.intent.parameters;
    const type = f.intent.type;
    const parameters =
      type === "move" || type === "extrude" ? (Object.hasOwn(p, "bodies") ? { ...p, bodies: list(p.bodies) } : p)
      : type === "combine" ? { ...p, ...(Object.hasOwn(p, "target") && { target: renamed(p.target) }), ...(Object.hasOwn(p, "tools") && { tools: list(p.tools) }) }
      : type === "duplicate" && Object.hasOwn(p, "body") ? { ...p, body: renamed(p.body) }
      : p;
    return { ...f, intent: { ...f.intent, parameters, ...(typeof f.intent.summary === "string" && { summary: ownWords(f, f.intent.summary) }) } };
  });
  const bodies = Array.isArray(d.bodies) ? { bodies: d.bodies.map((b) => (isRecord(b) && typeof b.id === "string" ? { ...b, id: renamed(b.id) } : b)) } : {};
  const hidden = Array.isArray(d.hidden) ? { hidden: list(d.hidden) } : {};
  return { ...d, ...bodies, ...hidden, version: 16, timeline: { ...timeline, features: out } };
}

/**
 * Version 19 data as version 20 (SL #632): version 19 (and 18) filed the kept shape
 * of every profile of a sketch under one key, the extrude's id for its
 * first profile's sketch and "<extrude>/<sketch>" for another sketch, so
 * the first of them lost froze the shape for them all; version 20 gives
 * each profile after the first its own, "<extrude>/profile:k" (`keptKey`,
 * k its place in `more` from 1). Each takes a copy of the shape it read,
 * so the design builds as it did; the "<extrude>/<sketch>" keys go. A key
 * no profile read is left for the checks to refuse, and one already in
 * version 20's form is refused here: no earlier version wrote one.
 */
export function migrateDesignV19(d: Record<string, unknown>): Record<string, unknown> {
  if (!isRecord(d.kept)) return { ...d, version: 20 };
  const old = d.kept;
  for (const id of Object.keys(old)) if (id.includes("/profile:")) throw new Error(`Design data from before version 20 keeps a shape for ${shown(id)}, a profile's own, which version 20 brought`);
  const features = isRecord(d.timeline) && Array.isArray(d.timeline.features) ? d.timeline.features : [];
  const read = new Set<string>();
  const added: [string, unknown][] = [];
  for (const f of features) {
    if (!isRecord(f) || typeof f.id !== "string" || !isRecord(f.intent) || f.intent.type !== "extrude" || !isRecord(f.intent.parameters)) continue;
    const { sketch: first, more } = f.intent.parameters;
    if (typeof first !== "string" || !Array.isArray(more)) continue;
    for (const [j, p] of more.entries()) {
      if (!isRecord(p) || typeof p.sketch !== "string") continue;
      const was: string = p.sketch === first ? f.id : `${f.id}/${p.sketch}`;
      if (!Object.hasOwn(old, was)) continue;
      if (was !== f.id) read.add(was);
      added.push([keptKey(f as unknown as Feature, j + 1), old[was]]);
    }
  }
  const kept = Object.fromEntries([...Object.entries(old).filter(([id]) => !read.has(id)), ...added]);
  return { ...d, version: 20, kept };
}

/**
 * Checks an extrude's `region` (step 48): `{ outer, centroid }`, `outer`
 * the curves round the region's outside as `{ curve, reversed }` (a curve
 * id and true or false), one at least and at most a sketch's limit, and
 * `centroid` two finite numbers (mm). The ids need not be curves of the
 * sketch now: a region whose curves were deleted is lost, not wrong.
 */
function checkRegion(region: unknown, id: string): void {
  const where = `Design feature ${id}'s region`;
  if (!isRecord(region)) throw new Error(`${where} is not an object with outer and centroid`);
  for (const key of Object.keys(region)) if (key !== "outer" && key !== "centroid") throw new Error(`${where} has ${shown(key)}, which a region never holds`);
  const { outer, centroid } = region;
  if (!Array.isArray(outer) || outer.length === 0) throw new Error(`${where}'s outer is not a list of the curves round it`);
  notTooMany(outer.length, DESIGN_LIMITS.sketch, `${where} names`, "curves");
  for (const [k, p] of outer.entries()) {
    if (!isRecord(p) || typeof p.curve !== "string" || typeof p.reversed !== "boolean" || Object.keys(p).length !== 2)
      throw new Error(`${where}'s curve ${k + 1} is not { curve: an id, reversed: true or false }`);
  }
  if (!Array.isArray(centroid) || centroid.length !== 2 || !centroid.every(isFiniteNumber)) throw new Error(`${where}'s centroid ${shown(centroid)} is not two numbers of mm`);
}

/**
 * Each preset's profile (save-load hunt B2): the extrude depending on exactly its own profile, which no other preset
 * extrudes. The app always makes them so (`presetFeature`); a shared profile let a
 * size typed for one item change another's shape.
 * Run after `shapeWith`, so each profile is there with its kind and number sizes.
 */
function checkPresets(features: readonly Feature[], profiles: ReadonlyMap<unknown, ReadyProfile>): void {
  const usedBy = new Map<string, string>();
  for (const f of features) {
    if (!ownShape(f) || isSketchExtrude(f)) continue;
    const p = f.intent.parameters;
    const at = `Design feature ${f.id}`;
    if (f.intent.type === "extrude") {
      const profile = profiles.get(p.profile)!;
      const other = usedBy.get(profile.id);
      if (other !== undefined) throw new Error(`Design profile ${profile.id} is used by both ${other} and ${f.id}, but each preset extrudes a profile of its own`);
      usedBy.set(profile.id, f.id);
      if (f.dependsOn.length !== 1 || f.dependsOn[0] !== profile.id) {
        const on = f.dependsOn.length === 0 ? "nothing" : f.dependsOn.length === 1 ? shown(f.dependsOn[0]) : `${f.dependsOn.slice(0, -1).map(shown).join(", ")} and ${shown(f.dependsOn.at(-1))}`;
        throw new Error(`${at} extrudes profile ${profile.id} but depends on ${on}, not exactly on that profile`);
      }
    }
  }
}

/**
 * Checks an extrude's other profiles (version 18): a list of one to
 * MORE_PROFILES_LIMIT `{ sketch, region? }`, each sketch a sketch before
 * the extrude (or one deleted since: its kept shape stands in), its region
 * as `checkRegion` checks one, and no profile the first or another again.
 * From version 36 with an operation too (`checkOperation`).
 */
function checkMore(more: unknown, f: Feature, i: number, byId: ReadonlyMap<string, { item: Feature; at: number }>): void {
  const where = `Design feature ${f.id}'s more profiles`;
  if (!Array.isArray(more) || more.length === 0 || more.length > MORE_PROFILES_LIMIT) throw new Error(`${where} are not a list of 1 to ${MORE_PROFILES_LIMIT} profiles`);
  const seen: ProfileRef[] = [{ sketch: f.intent.parameters.sketch as string, ...(Object.hasOwn(f.intent.parameters, "region") ? { region: f.intent.parameters.region as ProfileRef["region"] } : {}) }];
  for (const p of more) {
    if (!isRecord(p) || typeof p.sketch !== "string") throw new Error(`${where} hold ${shown(p)}, not a sketch and its region`);
    for (const key of Object.keys(p)) if (key !== "sketch" && key !== "region") throw new Error(`${where} hold ${shown(key)}, which a profile never holds`);
    const there = byId.get(p.sketch);
    if (there !== undefined ? there.at > i || !isSketchItem(there.item) : !ID_SHAPE.test(p.sketch)) throw new Error(`${where} hold ${shown(p.sketch)}, which is not a sketch before it in the timeline`);
    if (Object.hasOwn(p, "region")) checkRegion(p.region, f.id);
    const ref = p as unknown as ProfileRef;
    if (seen.some((q) => sameProfile(q, ref))) throw new Error(`${where} hold a profile of ${p.sketch} twice`);
    seen.push(ref);
  }
}

/** A body's colour as a file holds it (version 31): "#" and six lower-case hex digits. */
export const COLOUR_SHAPE = /^#[0-9a-f]{6}$/;

/** The Design data version this SpindleLabs writes; readDesignDocument upgrades older data to it. */
export const DESIGN_VERSION = 38;

/**
 * `d` with sketch items `at`, each on a construction plane, depending on that plane, first (as `sketchInputs` lists it):
 * an edit of such a sketch (deleting a curve or a point, pinning, projecting) dropped the plane from its dependsOn until
 * 22 Dec 2026 (app-wide hunt, A1-1), and the file then would not open. The plane is the one the sketch names, so
 * nothing is guessed; whether it is a construction plane before the sketch is still checked after this.
 *
 * With the plane forgotten, that SpindleLabs also let the plane or the sketch be dragged past the other (lost work hunt
 * 2026-12-22, L2-2). A sketch whose plane now stands after it is read as if its plane were deleted: it stays where it
 * was drawn and says its plane is lost. It names an id nothing has or will have, since the plane's own is still in use.
 */
function withConstructPlaneDependency(d: DesignDocument, at: readonly number[]): DesignDocument {
  const features = [...d.timeline.features];
  const place = new Map(features.map((f, k) => [f.id, k]));
  let nextId = d.nextId;
  for (const i of at) {
    const f = features[i];
    const plane = constructPlaneItem(f.intent.parameters.plane)!;
    const k = place.get(plane) ?? i;
    const after = k > i && isPlaneMaker(features[k]);
    const on = after ? `feature-${nextId++}` : plane;
    const intent = after ? { ...f.intent, parameters: { ...f.intent.parameters, plane: `construct:${on}` } } : f.intent;
    features[i] = { ...f, intent, dependsOn: [on, ...f.dependsOn] };
  }
  return { ...d, nextId, timeline: { ...d.timeline, features } };
}

/**
 * `d` without the pins whose point is gone, or `d` itself when it has none: deleting a projected edge took the sketch's
 * own points on their own but left their pins until 22 Dec 2026 (lost work hunt, L4-1), and the file then would not open.
 * The point was off the screen when the file was saved and its place is not in the file, so only the pin goes, with the
 * feature it was on when nothing else in the sketch needs that. Only a pin naming a point this design once made: any
 * other is still refused (`checkPins`), as is one wrong in another way.
 */
function withoutLostPins(d: DesignDocument, items: readonly Feature[], sketches: ReadonlyMap<string, Sketch>): DesignDocument {
  const mended = new Map<string, { item: Feature; sketch: Sketch }>();
  for (const f of items) {
    const s = sketches.get(f.id);
    if (s === undefined || ![s.pins, s.projected ?? []].every((list) => Array.isArray(list) && list.every(isRecord))) continue;
    const points = new Set(s.points.map((p) => p.id));
    const lost = s.pins!.filter((p) => typeof p.point === "string" && /^point-\d+$/.test(p.point) && idNumber(p.point)! < d.nextId && !points.has(p.point));
    if (lost.length === 0) continue;
    const { pins, ...rest } = s;
    const left = pins!.filter((p) => !lost.includes(p));
    const next: Sketch = left.length === 0 ? rest : { ...rest, pins: left };
    const needed = sketchInputs(f, next);
    mended.set(s.id, { sketch: next, item: { ...f, dependsOn: f.dependsOn.filter((id) => needed.includes(id) || !lost.some((p) => p.feature === id)) } });
  }
  if (mended.size === 0) return d;
  return { ...d, sketches: d.sketches.map((s) => mended.get(s.id)?.sketch ?? s), timeline: { ...d.timeline, features: d.timeline.features.map((f) => mended.get(f.id)?.item ?? f) } };
}
/** Whether sketch item `f` is on a construction plane it doesn't depend on (`withConstructPlaneDependency`). */
function missesItsPlane(f: Feature): boolean {
  const item = constructPlaneItem(f.intent.parameters.plane);
  return item !== null && !f.dependsOn.includes(item);
}

export function readDesignDocument(data: unknown): DesignDocument {
  if (!isRecord(data)) throw new Error("Design data is missing");
  // Counted before migrating, which spreads every id of a version 1 file.
  for (const [list, limit, what] of [[data.profiles, DESIGN_LIMITS.profiles, "profiles"], [isRecord(data.timeline) ? data.timeline.features : undefined, DESIGN_LIMITS.items, "timeline items"], [data.sketches, DESIGN_LIMITS.items, "sketches"]] as const)
    if (Array.isArray(list)) notTooMany(list.length, limit, "Design data has", what);
  // The version the file says, for words about it: the steps below raise older data's version as they migrate it (48d hunt).
  const given = data.version;
  const v2 = data.version === 1 ? migrateDesignV1(data) : data;
  const v3 = v2.version === 2 ? migrateDesignV2(v2) : v2;
  // Version 4 has version 3's fields; only data saved before it can hold the old preset names, renamed once checked (below).
  const old = v3.version === 3;
  // Version 5 adds the bodies' numbers (35e); version 4 and older data gets the ones it showed, once checked (below), and so
  // does version 5 data leaving both out (written by hand or by a test: what an edit or a save writes always has them).
  const numbered = Object.hasOwn(v3, "bodies") || Object.hasOwn(v3, "nextBody");
  if ((old || v3.version === 4) && numbered) throw new Error(`Design data says version ${v3.version} but has bodies' numbers, which version 5 brought`);
  // Version 4 and older data with numbers was refused just above, and any version this SpindleLabs doesn't read is refused
  // below before this is read, so only whether the data numbers its bodies decides it (issue #246: listing every version
  // here left a mutant no test could tell apart, and its explanation went stale with each new version).
  const unnumbered = !numbered;
  // And its sketches on faces get where their bodies were when drawn, the world's frame (`withDrawnBodies`, issue #541).
  const v5 = old || v3.version === 4 ? withDrawnBodies({ ...v3, version: 5 }) : v3;
  // Version 6 lists bodies by body id (35ec), where version 5 and older listed their items' ids.
  const v6 = v5.version === 5 ? migrateDesignV5(v5) : v5;
  // Version 7 names a ready-made profile's pieces with its shape (face hunt 11-01): version 6 and older names are read so, once checked (below).
  const pieceNames = v6.version === 6;
  const v7 = pieceNames ? { ...v6, version: 7 } : v6;
  // Version 8 (47f) adds construction curves and dimensions, which version 7 never held; its fields are read as they are.
  if (v7.version === 7 && hasVersion8Fields(v7)) throw new Error(`Design data says version ${shown(given)} but has construction curves or dimensions, which version 8 brought`);
  const v8 = v7.version === 7 ? { ...v7, version: 8 } : v7;
  // Version 9 (48) adds an extrude's region, which version 8 never held; its fields are read as they are.
  if (v8.version === 8 && hasVersion9Fields(v8)) throw new Error(`Design data says version ${shown(given)} but has an extrude naming its sketch region, which version 9 brought`);
  const v9 = v8.version === 8 ? { ...v8, version: 9 } : v8;
  // Version 10 adds an extrude's operation (Join, Cut, Intersect) and its bodies, which version 9 never held; its fields are read as they are.
  if (v9.version === 9 && hasVersion10Fields(v9)) throw new Error(`Design data says version ${shown(given)} but has an extrude that joins, cuts or intersects, which version 10 brought`);
  const v10 = v9.version === 9 ? { ...v9, version: 10 } : v9;
  // Version 11 (35e2m) adds the Duplicate item, which version 10 never held; its fields are read as they are.
  if (v10.version === 10 && hasVersion11Fields(v10)) throw new Error(`Design data says version ${shown(given)} but has a Duplicate, which version 11 brought`);
  const v11 = v10.version === 10 ? { ...v10, version: 11 } : v10;
  // Version 12 (35e2n) adds a Move's scale factor and a Duplicate's mirror plane, which version 11 never held; its fields are read as they are.
  if (v11.version === 11 && hasVersion12Fields(v11)) throw new Error(`Design data says version ${shown(given)} but has a Scale or a Mirror, which version 12 brought`);
  const v12 = v11.version === 11 ? { ...v11, version: 12 } : v11;
  // Version 13 (hunt 11-06) remembers each Combine piece's faces, which version 12 never held; other version 12 data is
  // read as it is, its pieces given their faces on their next build (`numberPieces`).
  if (v12.version === 12 && hasVersion13Fields(v12)) throw new Error(`Design data says version ${shown(given)} but has pieces' faces, which version 13 brought`);
  const v13 = v12.version === 12 ? { ...v12, version: 13 } : v12;
  // Version 14 (FK2) tags circles with their fits, which version 13 never held; other version 13 data is read as it is.
  if (v13.version === 13 && hasVersion14Fields(v13)) throw new Error(`Design data says version ${shown(given)} but has a circle tagged with its fit, which version 14 brought`);
  const v14 = v13.version === 13 ? { ...v13, version: 14 } : v13;
  // Version 15 (35f1f2b) lets a pin or projection hold a Combine result's edge by its name across the design, which
  // version 14 never held (a version 14 reader would hold such a point where it was); other version 14 data is read as it is.
  if (v14.version === 14 && hasVersion15Fields(v14)) throw new Error(`Design data says version ${shown(given)} but has a point or edge taken from a Combine's result, which version 15 brought`);
  const v15 = v14.version === 14 ? { ...v14, version: 15 } : v14;
  // Version 16 (hunt 11-08) names an Extrude Join's piece holding only the extrude by the extrude's own id, which version
  // 15 named piece 1: renamed everywhere the data names it (`migrateDesignV15`).
  const v16 = v15.version === 15 ? migrateDesignV15(v15) : v15;
  // Version 17 (#517) lets a constraint name a point that follows a body beside one of the sketch's own, which version 16
  // refused; other version 16 data is read as it is.
  if (v16.version === 16 && hasVersion17Fields(v16)) throw new Error(`Design data says version ${shown(given)} but has a constraint on a point that follows a body, which version 17 brought`);
  const v17 = v16.version === 16 ? { ...v16, version: 17 } : v16;
  // Version 18 lets an extrude of a sketch hold more profiles (`more`), which version 17 never held; its fields are read as they are.
  if (v17.version === 17 && hasVersion18Fields(v17)) throw new Error(`Design data says version ${shown(given)} but has an extrude of several profiles, which version 18 brought`);
  const v18 = v17.version === 17 ? { ...v17, version: 18 } : v17;
  // Version 19 (SL #583 item 3) lets a face sketch record whether its face was its name's face turned round (a Cut's
  // wall); version 18 data never held it, and opens with none, never judged so.
  if (v18.version === 18 && hasVersion19Fields(v18)) throw new Error(`Design data says version ${shown(given)} but has a sketch recording which way its face was drawn, which version 19 brought`);
  const v19 = v18.version === 18 ? { ...v18, version: 19 } : v18;
  // Version 20 (SL #632) files each profile's kept shape under its own key, where version 19 filed every profile of a
  // sketch under one: copied to each profile that read it (`migrateDesignV19`).
  const v20 = v19.version === 19 ? migrateDesignV19(v19) : v19;
  // Version 21 (step 53a1) lets an extrude go half its distance each way from its sketch (`symmetric`), which version 20
  // never held (a version 20 reader would build it all on one side); other version 20 data is read as it is.
  if (v20.version === 20 && hasVersion21Fields(v20)) throw new Error(`Design data says version ${shown(given)} but has a symmetric extrude, which version 21 brought`);
  const v21 = v20.version === 20 ? { ...v20, version: 21 } : v20;
  // Version 22 (SL #707): a face sketch's `body` is the frame of the input face its name names; one from before recorded
  // the first input's of the face it was drawn on, and is marked so (`first`, `migrateDesignV21`), carried as before.
  if (v21.version === 21 && hasVersion22Fields(v21)) throw new Error(`Design data says version ${shown(given)} but has a sketch marked as drawn before version 22, which only version 22 marks`);
  const v22 = v21.version === 21 ? migrateDesignV21(v21) : v21;
  // Version 23 (Ben 2026-11-14) lets a Cut or Intersect extrude go through all its bodies (`through`), which version 22
  // never held (a version 22 reader would stop it at the distance last typed); other version 22 data is read as it is.
  if (v22.version === 22 && hasVersion23Fields(v22)) throw new Error(`Design data says version ${shown(given)} but has a Through all extrude, which version 23 brought`);
  const v23 = v22.version === 22 ? { ...v22, version: 23 } : v22;
  // Version 24 (step 44a) brings the Chamfer, which no version 23 reader builds; other version 23 data is read as it is.
  if (v23.version === 23 && hasVersion24Fields(v23)) throw new Error(`Design data says version ${shown(given)} but has a Chamfer, which version 24 brought`);
  const v24 = v23.version === 23 ? { ...v23, version: 24 } : v23;
  // Version 25 (step 61) brings the Pattern, which no version 24 reader builds; other version 24 data is read as it is.
  if (v24.version === 24 && hasVersion25Fields(v24)) throw new Error(`Design data says version ${shown(given)} but has a Pattern, which version 25 brought`);
  const v25 = v24.version === 24 ? { ...v24, version: 25 } : v24;
  // Version 26 (step 59a1) brings construction planes, axes and points, which no version 25 reader builds; other version 25 data is read as it is.
  if (v25.version === 25 && hasVersion26Fields(v25)) throw new Error(`Design data says version ${shown(given)} but has a construction plane, axis or point, which version 26 brought`);
  const v26 = v25.version === 25 ? { ...v25, version: 26 } : v25;
  // Version 27 (step 35h2c) brings the Shell, which no version 26 reader builds; other version 26 data is read as it is.
  if (v26.version === 26 && hasVersion27Fields(v26)) throw new Error(`Design data says version ${shown(given)} but has a Shell, which version 27 brought`);
  const v27 = v26.version === 26 ? { ...v26, version: 27 } : v26;
  // Version 28 (step 59a3) lets a sketch sit on a construction plane, a Mirror go across one, and an eye hide one or the
  // Construction folder, which no version 27 reader holds; other version 27 data is read as it is.
  if (v27.version === 27 && hasVersion28Fields(v27)) throw new Error(`Design data says version ${shown(given)} but uses a construction plane or its eye, which version 28 brought`);
  const v28 = v27.version === 27 ? { ...v27, version: 28 } : v27;
  // Version 29 (step 59a3b) lets a Pattern turn round a construction axis, which no version 28 reader holds; other
  // version 28 data is read as it is.
  if (v28.version === 28 && hasVersion29Fields(v28)) throw new Error(`Design data says version ${shown(given)} but has a Pattern round a construction axis, which version 29 brought`);
  const v29 = v28.version === 28 ? { ...v28, version: 29 } : v28;
  // Version 30 (SL #759 item 4): a body extruded from a sketch the rebuild places starts its frame from that sketch's,
  // so a face sketch's `body` holds it; one from before is marked (`unbased`, `migrateDesignV29`), carried as before.
  if (v29.version === 29 && hasVersion30Fields(v29)) throw new Error(`Design data says version ${shown(given)} but has a sketch marked as drawn before version 30, which only version 30 marks`);
  const v30 = v29.version === 29 ? migrateDesignV29(v29) : v29;
  // Version 31 (step 66b) gives bodies their own colours, which no version 30 reader shows; other version 30 data is read as it is.
  if (v30.version === 30 && hasVersion31Fields(v30)) throw new Error(`Design data says version ${shown(given)} but gives a body a colour, which version 31 brought`);
  const v31 = v30.version === 30 ? { ...v30, version: 31 } : v30;
  // Version 32 (bug-reports #43): a point or edge taken from a body names the item its corner or edge comes from, not the
  // last to change the body, so a held name may be on a plain body, which no version 31 reader takes; those of version 31
  // data are named so at the end, once the data is checked (pin-maker.ts `withMakers`).
  const before32 = v31.version === 31;
  // Version 33 (bug-reports #61): a kept shape says when it lay on an origin plane (left as saved without it), and a
  // sketch on a Chamfer's sloping face records the frame of the body it was cut on; one from before is marked.
  if ((v31.version === 31 || v31.version === 32) && hasVersion33Fields(v31)) throw new Error(`Design data says version ${shown(given)} but has a kept shape marked as on an origin plane or a sketch marked as drawn before version 33, which only version 33 marks`);
  const v32 = before32 ? { ...v31, version: 32 } : v31;
  const v33 = v32.version === 32 ? migrateDesignV32(v32) : v32;
  // Version 34 (bug-reports #75 M2-2) lets a projected line hold the corners its ends are on, which version 33 never held
  // (a version 33 reader would swap its ends when a side beside its edge is drawn again); other version 33 data is read as
  // it is, its ends where they were saved, and its next rebuild writes them.
  if (v33.version === 33 && hasVersion34Fields(v33)) throw new Error(`Design data says version ${shown(given)} but has a projected line naming the corners its ends are on, which version 34 brought`);
  const v34 = v33.version === 33 ? { ...v33, version: 34 } : v33;
  // Version 35 (the rest of bug-reports #75) lets the items below hold what keeps them the way round they were made, or on
  // every piece of a body cut in pieces, which a version 34 reader would drop or refuse; other version 34 data is read as
  // it is, everything where it was saved, and its next rebuild writes them.
  if (v34.version === 34 && hasVersion35Fields(v34)) throw new Error(`Design data says version ${shown(given)} but has ${VERSION_35_WORDS}, which version 35 brought`);
  const v35 = v34.version === 34 ? { ...v34, version: 35 } : v34;
  // Version 36 lets an extrude of several profiles join, cut or intersect (four screw holes in one Cut), which a version
  // 35 reader refuses to open; other version 35 data is read as it is.
  if (v35.version === 35 && hasVersion36Fields(v35)) throw new Error(`Design data says version ${shown(given)} but has an extrude of several profiles that joins, cuts or intersects, which version 36 brought`);
  const v36 = v35.version === 35 ? { ...v35, version: 36 } : v35;
  // Version 37 lets an extrude go up to a face or through the first wall only, which a version 36 reader would build at the
  // distance last typed; other version 36 data is read as it is.
  if (v36.version === 36 && hasVersion37Fields(v36)) throw new Error(`Design data says version ${shown(given)} but has an extrude going up to a face or through one wall only, which version 37 brought`);
  const v37 = v36.version === 36 ? { ...v36, version: 37 } : v36;
  // Version 38 (bug-reports #75): a sketch on an extrude's end turns round with it when the extrude is flipped; one from
  // before is marked, and keeps its side as a version 37 reader kept it.
  if (v37.version === 37 && hasVersion38Fields(v37)) throw new Error(`Design data says version ${shown(given)} but has a sketch marked as drawn before version 38, which only version 38 marks`);
  const d = (v37.version === 37 ? migrateDesignV37(v37) : v37) as Partial<DesignDocument>;
  // Text quoted, so "5" (text) never reads as the 5 it is not (app sweep, finding 25).
  // A whole number above DESIGN_VERSION is from a newer SpindleLabs (kept by the unsaved-changes journal for it); anything else is wrong.
  if (d.version !== DESIGN_VERSION) throw new (Number.isSafeInteger(d.version) && d.version! > DESIGN_VERSION ? NewerFormatError : Error)(`Design data version ${typeof d.version === "string" ? JSON.stringify(d.version) : shown(d.version)} is not one this SpindleLabs reads (1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37 or 38)`);
  // An empty timeline is an empty design (24f4: everything deleted), shown with no body.
  if (!Array.isArray(d.profiles) || !Array.isArray(d.timeline?.features)) throw new Error("Design data has no timeline");
  if (!Array.isArray(d.sketches)) throw new Error("Design data has no sketches list");
  if (!Number.isSafeInteger(d.nextId) || d.nextId! < 1) throw new Error(`Design data's nextId ${shown(d.nextId)} is not a counting number`);
  if (d.nextId! > MAX_NEXT_ID) throw new Error(`Design data's nextId ${d.nextId} is above ${MAX_NEXT_ID}, more ids than a design can use`);
  for (const [i, profile] of d.profiles.entries()) {
    if (typeof profile !== "object" || profile === null || Array.isArray(profile)) throw new Error(`Design profile ${i + 1} is not an object`);
    // Before anything turns it into text (the id check's regular expression, the profile's own messages): issue #139.
    if (typeof profile.id !== "string") throw new Error(`Design profile ${i + 1} has no id`);
  }
  const unplaned: number[] = [];
  for (const [i, f] of d.timeline.features.entries()) {
    const intent = (f as Partial<Feature> | null)?.intent;
    if (typeof f?.id !== "string" || typeof intent?.type !== "string" || typeof intent.summary !== "string" || typeof intent.parameters !== "object" || intent.parameters === null)
      throw new Error(`Design feature ${i + 1} has no id or intent`);
    if (typeof f.suppressed !== "boolean") throw new Error(`Design feature ${f.id}: suppressed must be true or false, not ${shown(f.suppressed)}`);
    // The graph, the edits and the browser panel read these on every item (file fuzz hunt 10-28: a file without them opened, then crashed).
    if (!Array.isArray(f.dependsOn)) throw new Error(`Design feature ${f.id} has no dependsOn list`);
    checkProvenance(f.provenance, f.id);
    if (intent.type === "sketch" && missesItsPlane(f)) unplaned.push(i);
  }
  // Read again with each sketch on a construction plane depending on it, where an edit had dropped it (A1-1).
  if (unplaned.length > 0) return readDesignDocument(withConstructPlaneDependency((before32 ? v31 : d) as DesignDocument, unplaned));
  // Two items with one id are said as that first (timeline hunt, finding 12: a sketch item's id given to another item
  // was refused as "a sketch with no content", sending the reader to the wrong place); every id is checked below.
  const itemIds = new Set<string>();
  for (const f of d.timeline.features) {
    if (itemIds.has(f.id)) throw new Error(`Design id ${shown(f.id)} is used twice`);
    itemIds.add(f.id);
  }
  // Each id's item (one each, checked above), so every lookup below is one step (a search in a loop took minutes on a big file, audit S2).
  const byId = new Map<string, { item: Feature; at: number }>();
  for (const [at, item] of d.timeline.features.entries()) byId.set(item.id, { item, at });
  const marker = d.timeline.marker;
  if (Object.hasOwn(d.timeline, "marker") && marker !== "start" && !byId.has(marker as string))
    throw new Error(`Design timeline marker ${shown(marker)} is not "start" or the id of an item in the timeline`);
  let content = 0;
  for (const [i, s] of d.sketches.entries()) {
    checkSketch(s, i);
    content += s.points.length + s.curves.length;
    notTooMany(content, DESIGN_LIMITS.content, "Design data's sketches have at least", "points and curves together");
  }
  // Each sketch has exactly one timeline item, on a plane this SpindleLabs knows, and each sketch item its sketch.
  const sketchIds = new Map<string, Sketch>();
  for (const s of d.sketches) {
    // A second copy would be looked past here, unchecked, yet read further on (#262).
    if (sketchIds.has(s.id)) throw new Error(`Design sketch ${s.id} is listed twice in the sketches list`);
    sketchIds.set(s.id, s);
  }
  const items = d.timeline.features.filter(isSketchItem);
  // Read again without the pins of points a deleted projection had taken (L4-1).
  const unpinned = withoutLostPins(d as DesignDocument, items, sketchIds);
  if (unpinned !== d) {
    // Version 31 data as it was, before its sketches were marked for version 33; its held names are moved over at the end.
    const old = v31 as unknown as DesignDocument;
    return readDesignDocument(before32 ? withoutLostPins(old, old.timeline.features.filter(isSketchItem), new Map(old.sketches.map((s) => [s.id, s]))) : unpinned);
  }
  for (const f of items) {
    const content = sketchIds.get(f.id);
    if (content === undefined) throw new Error(`Design timeline item ${f.id} is a sketch with no content in the sketches list`);
    if (constructPlaneItem(f.intent.parameters.plane) !== null) checkConstructSketch(f, content, byId);
    else if (Object.hasOwn(content, "drawn") || Object.hasOwn(content, "drawnOn")) throw new Error(`Design sketch ${f.id} is on ${typeof f.intent.parameters.plane === "string" ? JSON.stringify(f.intent.parameters.plane) : shown(f.intent.parameters.plane)} but keeps a construction plane's frame`);
    else if (isFacePlane(f.intent.parameters.plane)) checkFaceSketch(f, content, byId);
    else if (Object.hasOwn(content, "face")) throw new Error(`Design sketch ${f.id} is on the ${shown(f.intent.parameters.plane)} plane but keeps a face's frame`);
    else if (!(SKETCH_PLANES as readonly unknown[]).includes(f.intent.parameters.plane)) throw new Error(`Design sketch ${f.id} is on ${shown(f.intent.parameters.plane)}, not a plane this SpindleLabs knows (XY, XZ, YZ, a face or a construction plane)`);
    // Any sketch's points may be pinned to an earlier body's edges (27c), checked once its plane is.
    if (Object.hasOwn(content, "pins")) checkPins(f, content, byId, before32);
    // And its projections (27d).
    if (Object.hasOwn(content, "projected")) checkProjections(f, content, byId, before32);
  }
  const sketchItemIds = new Set(items.map((f) => f.id));
  for (const s of d.sketches) if (!sketchItemIds.has(s.id)) throw new Error(`Design sketch ${s.id} has no place in the timeline`);
  // An extrude of a sketch comes after its sketch and depends on it, so a rebuild in order always has the outline.
  for (const [i, f] of d.timeline.features.entries()) {
    // Only an extrude of a sketch has a region: one anywhere else is refused, never kept unread (48d hunt).
    if (!isSketchExtrude(f) && isRecord(f.intent?.parameters) && Object.hasOwn(f.intent.parameters, "region"))
      throw new Error(`Design feature ${f.id} has a region, which only an extrude of a sketch has`);
    if (!keepsSplits(f) && isRecord(f.intent?.parameters) && Object.hasOwn(f.intent.parameters, "splits")) throw new Error(`Design feature ${f.id} keeps the pieces of a body, which only an item working on whole bodies does`);
    // Only an extrude of a sketch has an operation (version 10), always with its bodies, and bodies only with one.
    if (!isSketchExtrude(f) && !actsOnBodies(f) && isRecord(f.intent?.parameters) && (Object.hasOwn(f.intent.parameters, "operation") || Object.hasOwn(f.intent.parameters, "bodies")))
      throw new Error(`Design feature ${f.id} has an operation, which only an extrude of a sketch has`);
    if (!isSketchExtrude(f)) continue;
    const p = f.intent.parameters;
    if (Object.hasOwn(p, "bodies") && !Object.hasOwn(p, "operation")) throw new Error(`Design extrude ${f.id} names bodies but no operation (join, cut or intersect) to use them in`);
    if (Object.hasOwn(p, "profile")) throw new Error(`Design feature ${f.id} extrudes both a sketch and a profile`);
    // Its sketch may be gone (deleted: the extrude keeps its last shape, or fails naming it), but never another item or a later one.
    const there = byId.get(p.sketch as string)?.at ?? -1;
    if (typeof p.sketch !== "string" || (there >= 0 && (there > i || !isSketchItem(d.timeline.features[there]))))
      throw new Error(`Design feature ${f.id} extrudes ${shown(p.sketch)}, which is not a sketch before it in the timeline`);
    // Its other profiles (version 18), each of a sketch before it (or deleted), none twice.
    if (Object.hasOwn(p, "more")) checkMore(p.more, f, i, byId);
    const extruded = extrudeSketches(f);
    // An operation's own list is checked with its bodies (`checkOperation`).
    const needs = Object.hasOwn(p, "operation") ? extruded : [...extruded, ...endItems(f)];
    if (!Array.isArray(f.dependsOn) || !f.dependsOn.includes(p.sketch as string) || (!Object.hasOwn(p, "operation") && (f.dependsOn.length !== needs.length || needs.some((s, k) => f.dependsOn[k] !== s))))
      throw new Error(needs.length > extruded.length ? `Design feature ${f.id} must depend on exactly what it extrudes and the item whose face it goes up to (${needs.join(", ")})` : extruded.length === 1 ? `Design feature ${f.id} extrudes ${p.sketch} but does not depend on it` : `Design feature ${f.id} extrudes ${extruded.join(" and ")} but does not depend on exactly them, in that order`);
    if (!isFiniteNumber(p.distance)) throw new Error(`Design feature ${f.id}: distance ${shown(p.distance)} is not a number of mm`);
    if (Object.hasOwn(p, "flip") && p.flip !== true) throw new Error(`Design feature ${f.id}: flip must be true or left out, not ${shown(p.flip)}`);
    // Symmetric (version 21): true or left out, and never with Flip, which a body going both ways can't have.
    if (Object.hasOwn(p, "symmetric") && p.symmetric !== true) throw new Error(`Design feature ${f.id}: symmetric must be true or left out, not ${shown(p.symmetric)}`);
    if (p.symmetric === true && Object.hasOwn(p, "flip")) throw new Error(`Design feature ${f.id} is symmetric and flipped: a symmetric extrude goes both ways, so it has no Flip`);
    checkEnd(f, i, byId);
    if (Object.hasOwn(p, "region")) checkRegion(p.region, f.id);
  }
  if (Object.hasOwn(d, "kept")) {
    if (!isRecord(d.kept)) throw new Error("Design data's kept shapes are not an object of extrude ids");
    for (const [id, kept] of Object.entries(d.kept)) {
      // An extrude's id (its first profile's), or (version 20) its id and the place of another of its profiles (`keptKey`).
      const slash = id.indexOf("/");
      const f = byId.get(slash < 0 ? id : id.slice(0, slash))?.item;
      if (!f || !isSketchExtrude(f) || (slash >= 0 && !isMoreKeptKey(f, id))) throw new Error(slash < 0 ? `Design data keeps a shape for ${shown(id)}, which is not an extrude of a sketch in the timeline` : `Design data keeps a shape for ${shown(id)}, which is not an extrude of a sketch in the timeline and the place of another of its profiles`);
      checkKept(kept, id);
      content += (kept as KeptShape).points.length + (kept as KeptShape).curves.length;
      notTooMany(content, DESIGN_LIMITS.content, "Design data's sketches and kept shapes have at least", "points and curves together");
    }
  }
  // What the eyes hide (U0f3): each a body of the design by its body id (version 6), a sketch (or from 59a3 a construction) in the timeline, an origin axis or a folder, once.
  if (Object.hasOwn(d, "hidden")) {
    const hidden: unknown = (d as { hidden?: unknown }).hidden;
    if (!Array.isArray(hidden) || hidden.length === 0) throw new Error("Design data's hidden list is not a list of ids (left out when everything shows)");
    const once = new Set<string>();
    for (const id of hidden) {
      const at = byId.get(id as string);
      if (typeof id !== "string" || !((at && (isSketchItem(at.item) || isConstructItem(at.item))) || EYE_ROWS.includes(id) || isBodyOf(d, byId, id))) throw new Error(`Design data hides ${shown(id)}, which is not a body (by its body id), a sketch or construction in the timeline, an origin axis or a folder`);
      if (once.has(id)) throw new Error(`Design data hides ${id} twice`);
      once.add(id);
    }
  }
  // Each body's own colour (version 31): a body of the design by its body id, as "#rrggbb" in lower case.
  if (Object.hasOwn(d, "colours")) {
    const colours: unknown = (d as { colours?: unknown }).colours;
    if (!isRecord(colours) || Object.keys(colours).length === 0) throw new Error("Design data's colours are not an object of body ids (left out when no body has one)");
    for (const [id, colour] of Object.entries(colours)) {
      if (!isBodyOf(d, byId, id)) throw new Error(`Design data colours ${shown(id)}, which is not a body of the design (by its body id)`);
      if (typeof colour !== "string" || !COLOUR_SHAPE.test(colour)) throw new Error(`Design data colours ${id} ${typeof colour === "string" ? JSON.stringify(colour) : shown(colour)}, not a colour written "#rrggbb" in lower case`);
    }
  }
  // The origin's planes shown by their eyes: each one of them, once.
  if (Object.hasOwn(d, "shownPlanes")) {
    const planes: unknown = (d as { shownPlanes?: unknown }).shownPlanes;
    if (!Array.isArray(planes) || planes.length === 0) throw new Error("Design data's shown planes are not a list of origin planes (left out when none shows)");
    const once = new Set<unknown>();
    for (const id of planes) {
      // includes is false for anything not text, so no type check first (one would leave a mutant no test can see).
      if (!(ORIGIN_PLANES as readonly unknown[]).includes(id)) throw new Error(`Design data shows ${shown(id)}, which is not an origin plane`);
      if (once.has(id)) throw new Error(`Design data shows ${id} twice`);
      once.add(id);
    }
  }
  // Ids are unique in the document (a sketch shares its id with its timeline item), and the counter is above all of them.
  const seen = new Set<string>();
  const ids = [
    ...d.profiles.map((p) => p.id),
    ...d.timeline.features.map((f) => f.id),
    ...d.sketches.flatMap((s) => [...s.points.map((p) => p.id), ...s.curves.map((c) => c.id), ...(s.projected ?? []).map((p) => p.id), ...s.constraints.map((c) => c.id)]),
  ];
  // A kept shape holds a sketch's old ids (some may still be in the sketch): never repeated by a new id, so the counter is above them too.
  // So does a move's deleted body, so no new body takes its id and is moved by it, and a construction's deleted input (step 59a1).
  const kept = [...Object.values(d.kept ?? {}).flatMap((k) => [...k.points.map((p) => p.id), ...k.curves.map((c) => c.id)]), ...d.timeline.features.flatMap((f) => [...(actsOnBodies(f) || isOperationExtrude(f) || isConstructItem(f) ? f.dependsOn : []), ...splitsOf(f).flatMap((s) => (isRecord(s) && typeof s.piece === "string" ? (bodyItem(s.piece) ?? []) : []))])];
  for (const id of kept) {
    const n = idNumber(id);
    if (n !== null && n >= d.nextId!) throw new Error(`Design data's nextId ${d.nextId} is not above ${id}, so a new id could repeat it`);
  }
  for (const id of ids) {
    // Shaped as Design makes ids (sketch-3), so no id is a name every object has, like __proto__ (re-check N1).
    if (!ID_SHAPE.test(id)) throw new Error(`Design id ${JSON.stringify(id)} is not shaped like Design's ids: a lower-case word and its number, like sketch-3`);
    if (seen.has(id)) throw new Error(`Design id ${shown(id)} is used twice`);
    seen.add(id);
    const n = idNumber(id);
    if (n !== null && n >= d.nextId!) throw new Error(`Design data's nextId ${d.nextId} is not above ${id}, so a new id could repeat it`);
  }
  // No constraint names only points that follow a body (47d4 review; from version 17, #517, one beside a point of the sketch's
  // own is solved with the followed one fixed where the body puts it, rebuild.ts `follow`).
  for (const s of d.sketches) {
    if (s.constraints.length === 0) continue;
    const follows = followedIn(s);
    for (const c of s.constraints) if (heldByBody(c, follows)) throw new Error(`Design sketch ${s.id}: constraint ${c.id} names only points that follow a body's edge (${constraintPoints(c).join(", ")}), so the body holds them and the constraint could only fight it`);
    // A projected circle's size is the body's (47e).
    for (const c of s.constraints) if (c.kind === "diameter" && s.projected?.some((p) => p.made === c.circle) === true) throw new Error(`Design sketch ${s.id}: dimension ${c.id} sizes ${c.circle}, which is projected from a body, so the body says its size`);
  }
  // Every solid feature is its own body (24d1), so each one's sizes or profile are checked, not only the part's.
  // Whether any of them builds doesn't matter: a design with no body opens as one (24f4).
  const profiles = new Map<unknown, ReadyProfile>();
  for (const p of d.profiles) if (!profiles.has(p.id)) profiles.set(p.id, p);
  for (const f of d.timeline.features) if (ownShape(f) || isOperationExtrude(f)) shapeWith(f, (id) => profiles.get(id));
  checkPresets(d.timeline.features, profiles);
  // A Move's numbers and bodies (step 35e2).
  for (const f of d.timeline.features) if (isMoveItem(f)) checkMove(d, f, byId);
  // A Combine's bodies and operation (step 35f1).
  for (const f of d.timeline.features) if (isCombineItem(f)) checkCombine(d, f, byId);
  // A Duplicate's body (step 35e2), and a Chamfer's body, edges and size (step 44a), in one pass over the timeline.
  for (const f of d.timeline.features) {
    if (isDuplicateItem(f)) checkDuplicate(d, f, byId);
    else if (isChamferItem(f)) checkChamfer(d, f, byId);
    else if (isConstructItem(f)) checkConstruct(f, byId);
    else if (isPatternItem(f)) checkPattern(d, f, byId);
    else if (isShellItem(f)) checkShell(d, f, byId);
  }
  // An extrude's operation and its bodies (Design data version 10).
  for (const f of d.timeline.features) if (isOperationExtrude(f)) checkOperation(d, f, byId);
  // Each dependency an id (after the Move's own check, which says what a move's should be).
  for (const f of d.timeline.features)
    for (const id of f.dependsOn as unknown[]) {
      if (typeof id !== "string") throw new Error(`Design feature ${f.id} depends on ${shown(id)}, which is not an id`);
      // Built in timeline order, so an item can only depend on one before it; the graph refuses a loop, and the design showed nothing (real-use hunt S4).
      const there = byId.get(id);
      if (there !== undefined && there.at >= byId.get(f.id)!.at) throw new Error(`Design feature ${f.id} depends on ${id}, which is not before it in the timeline`);
    }
  if (!unnumbered) checkBodies(d, byId);
  const read = withRuledNames(d as DesignDocument);
  const short = old ? withShortNames(read) : read;
  const named = pieceNames ? withKindPieces(short) : short;
  // Numbered as version 4 data showed, or (version 5) any body the file gives no number gets the next one.
  return numberBodies(before32 ? withMakers(named) : named);
}


/**
 * What a sketch is built on, by id, each once: the feature whose face it is
 * drawn on (26c) or the construction whose plane it is on (59a3), then each feature its points are pinned to (27c, the
 * naming model's rule 13), then each an edge is projected from (27d); none
 * on an origin plane with no pins or projections.
 */
export function sketchInputs(f: Feature, content: Pick<Sketch, "pins" | "projected"> | undefined): string[] {
  const plane = f.intent.parameters.plane;
  const face = isFacePlane(plane) ? faceFeature(plane) : constructPlaneItem(plane);
  return [...new Set([...(face === null ? [] : [face]), ...(content?.pins ?? []).flatMap((p) => p.feature ?? []), ...(content?.projected ?? []).map((p) => p.feature)])];
}

/**
 * The sketch's snaps that hold (snap-holds.ts): each one's constraint, its own point, and the point it keeps in place. That point of
 * its own is on no curve, follows a body, and is level or upright with the point drawn by a constraint numbered below it, which
 * none made by a person is: they pick points that are there.
 */
export function holdsIn(sketch: Pick<Sketch, "curves" | "constraints" | "pins">): { constraint: string; point: string; held: string }[] {
  const pinned = new Set(sketch.pins?.map((p) => p.point));
  if (pinned.size === 0) return [];
  for (const c of sketch.curves) for (const p of curvePoints(c)) pinned.delete(p);
  return sketch.constraints.flatMap((c) =>
    c.kind !== "horizontal" && c.kind !== "vertical"
      ? []
      : [[c.a, c.b], [c.b, c.a]].flatMap(([point, held]) => {
          const [made, at] = [idNumber(c.id), idNumber(point)];
          return pinned.has(point) && made !== null && at !== null && made < at ? [{ constraint: c.id, point, held }] : [];
        }),
  );
}

/**
 * What a sketch goes grey with: its `sketchInputs` less any body its points are only held in line with (`holdsIn`). Nobody asked
 * for that tie in words, so with the body suppressed the sketch, and what is built from it, stay as they are, and follow it
 * again when it is back.
 */
export function sketchNeeds(f: Feature, content: Sketch | undefined): string[] {
  const holds = new Set(content?.pins ? holdsIn(content).map((h) => h.point) : []);
  return sketchInputs(f, content === undefined || holds.size === 0 ? content : { ...content, pins: content.pins!.filter((p) => !holds.has(p.point)) });
}

/**
 * One question's lookups and answers (app hunt 11-04): `greyedBy` and
 * `builds` ask again about what each item is built on, so without these a
 * stack of sketches each pinned to the two bodies before it took time
 * exponential in its length (61 items froze the tab for 17 s on open).
 */
interface Asked {
  document: DesignDocument;
  byId: Map<unknown, Feature>;
  sketches: Map<unknown, Feature>;
  contents: Map<string, Sketch>;
  marker: number | null;
  greyed: Map<Feature, string | null>;
  builds: Map<Feature, boolean>;
}

function asking(document: DesignDocument): Asked {
  const { features, marker } = document.timeline;
  const byId = new Map<unknown, Feature>();
  const sketches = new Map<unknown, Feature>();
  for (const f of features) {
    if (!byId.has(f.id)) byId.set(f.id, f);
    if (isSketchItem(f) && !sketches.has(f.id)) sketches.set(f.id, f);
  }
  const contents = new Map<string, Sketch>();
  for (const s of document.sketches) if (!contents.has(s.id)) contents.set(s.id, s);
  // The last index in range: none for "start", all for no marker, and none for a marker naming no item (findIndex's -1).
  const end = marker === "start" ? -1 : marker === undefined ? null : features.findIndex((x) => x.id === marker);
  return { document, byId, sketches, contents, marker: end, greyed: new Map(), builds: new Map() };
}

/** What an item is built on, of the items in the timeline: a sketch's (`sketchNeeds`); an extrude of a sketch, the sketch, then (with an operation) the items that made its bodies; else nothing. */
function inputsOf(a: Asked, f: Feature): Feature[] {
  if (isSketchItem(f)) return sketchNeeds(f, a.contents.get(f.id)).flatMap((id) => a.byId.get(id) ?? []);
  // A construction is greyed by what it is made from, as a sketch by its face; it builds, followed or held, as a sketch does.
  if (isConstructItem(f)) return f.dependsOn.flatMap((id) => a.byId.get(id) ?? []);
  if (onBodies(f)) return f.dependsOn.flatMap((id) => a.byId.get(id) ?? []);
  // Every sketch it extrudes a profile of (version 18: several), the first profile's first.
  const sketches = isSketchExtrude(f) ? extrudeSketches(f).flatMap((id) => a.sketches.get(id) ?? []) : [];
  return [...sketches, ...makersOf(a.byId, f), ...endsOn(a.byId, f)];
}

/** The item whose face an extrude goes up to, if it is still in the timeline. */
const endsOn = (byId: ReadonlyMap<unknown, Feature>, f: Feature): Feature[] => endItems(f).flatMap((id) => byId.get(id) ?? []);
/** The items that made an operation extrude's bodies, those still in the timeline (none for any other item). */
const makersOf = (byId: ReadonlyMap<unknown, Feature>, f: Feature): Feature[] => operationMakers(f).flatMap((id) => byId.get(id) ?? []);

function greyedIn(a: Asked, f: Feature): string | null {
  const known = a.greyed.get(f);
  if (known !== undefined) return known;
  // Nothing greys it while it is being asked about: an item built on itself (a file with a loop is refused when read).
  a.greyed.set(f, null);
  let by: string | null = null;
  for (const input of inputsOf(a, f)) if ((by = input.suppressed ? input.id : greyedIn(a, input)) !== null) break;
  a.greyed.set(f, by);
  return by;
}

function buildsIn(a: Asked, f: Feature): boolean {
  const known = a.builds.get(f);
  if (known !== undefined) return known;
  a.builds.set(f, false);
  const answer = buildsNow(a, f);
  a.builds.set(f, answer);
  return answer;
}

function buildsNow(a: Asked, f: Feature): boolean {
  const { document } = a;
  const at = document.timeline.features.indexOf(f);
  if (at < 0 || f.suppressed) return false;
  if (a.marker !== null && at > a.marker) return false;
  if (greyedIn(a, f) !== null) return false;
  // A Move builds when every body it moves does; a Combine when its target and tools do; a Duplicate when its body does.
  if (onBodies(f)) return inputsOf(a, f).every((x) => buildsIn(a, x));
  if (isSketchItem(f) || !isSketchExtrude(f)) return true;
  // An extrude with an operation also needs every body it works on (version 10).
  if (![...makersOf(a.byId, f), ...endsOn(a.byId, f)].every((x) => buildsIn(a, x))) return false;
  // A deleted sketch: the extrude builds from its kept shape, if it has one (24d2); so for each of its profiles (version 18),
  // each under its own key (`profileParts`' ids, version 20).
  return profileParts(f).every((part) => {
    const sketch = a.sketches.get(part.intent.parameters.sketch as string);
    return sketch === undefined ? keptOf(document, part) !== undefined : buildsIn(a, sketch);
  });
}

/**
 * The suppressed item that greys `f` (Q3; from 26e for every item built
 * on another, an extrude of a suppressed sketch too; from 27c a sketch
 * whose point is pinned to a suppressed feature's body): of what it is
 * built on, in order, the first suppressed, or else whatever greys it;
 * null when nothing does, `f` itself suppressed included.
 */
export function greyedBy(document: DesignDocument, f: Feature): string | null {
  return greyedIn(asking(document), f);
}

/**
 * Whether a timeline item builds: it is at or before the marker, not
 * suppressed, not greyed (`greyedBy`), and (an extrude of a sketch) its
 * sketch builds too, or it has a kept shape. A sketch on a face whose
 * feature is gone or fails still builds, held where it was (26c, Q1). The
 * kernel judges the rest (an outline that doesn't close) when it builds;
 * the rebuild gives each item's real result.
 */
export function builds(document: DesignDocument, f: Feature): boolean {
  return buildsIn(asking(document), f);
}

/** Each item's state from the data alone, the whole timeline at once (`buildingItems`, `greyedItems`). */
function walk(document: DesignDocument): { building: Set<Feature>; greyed: Map<Feature, string> } {
  const { features, marker } = document.timeline;
  // Items before `end` are in range; a marker naming no item leaves none (as `builds` finds no index for it).
  const end = marker === "start" ? 0 : marker === undefined ? features.length : features.findIndex((x) => x.id === marker) + 1;
  const sketches = new Map<unknown, Feature>();
  const byId = new Map<unknown, Feature>();
  for (const f of features) {
    if (isSketchItem(f) && !sketches.has(f.id)) sketches.set(f.id, f);
    if (!byId.has(f.id)) byId.set(f.id, f);
  }
  const contents = new Map<string, Sketch>();
  for (const s of document.sketches) if (!contents.has(s.id)) contents.set(s.id, s);
  const open = new Set(features.filter((f, i) => i < end && !f.suppressed));
  const building = new Set<Feature>();
  const greyed = new Map<Feature, string>();
  // In timeline order, so what an item is built on (always before it; a file that puts it later is refused when opened) is decided first.
  for (const f of open) {
    // A sketch: its face's feature, then each feature a pin (27c) or a projection (27d) names, as `inputsOf` (one lookup each, audit S2).
    // An extrude's sketches: one per profile's sketch, each once (version 18), the first profile's first.
    const extruded = isSketchExtrude(f) ? extrudeSketches(f) : [];
    const own = extruded.flatMap((id) => sketches.get(id) ?? []);
    const inputs = isSketchItem(f) ? sketchNeeds(f, contents.get(f.id)).flatMap((id) => byId.get(id) ?? []) : onBodies(f) || isConstructItem(f) ? f.dependsOn.flatMap((id) => byId.get(id) ?? []) : [...own, ...makersOf(byId, f), ...endsOn(byId, f)];
    // Each profile's sketch, or its own kept shape when the sketch is gone (version 20: one per profile, `profileParts`).
    const partBuilds = (part: Feature) => {
      const input = sketches.get(part.intent.parameters.sketch);
      return input === undefined ? keptOf(document, part) !== undefined : building.has(input) || (!isFacePlane(input.intent.parameters.plane) && open.has(input));
    };
    // An extrude with an operation builds only when every body it works on does (version 10).
    const bodiesBuild = [...makersOf(byId, f), ...endsOn(byId, f)].every((x) => building.has(x));
    let by: string | null = null;
    for (const x of inputs) if ((by = x.suppressed ? x.id : (greyed.get(x) ?? null)) !== null) break;
    if (by !== null) greyed.set(f, by);
    // A sketch builds, on a face followed or held (26c); an extrude when its sketch does (a sketch on an origin plane
    // whenever it is in range and on, wherever it is), or from its kept shape when it is gone.
    // A Move when every body it moves builds (step 35e2), a Combine when its target and tools do (35f1), a Duplicate when its body does.
    else if (onBodies(f) ? inputs.every((x) => building.has(x)) : !isSketchExtrude(f) || (bodiesBuild && profileParts(f).every(partBuilds))) building.add(f);
  }
  return { building, greyed };
}

/**
 * Every timeline item that builds (`builds`), for the whole timeline at
 * once in time in proportion to it (security audit S2): `builds` searches
 * the timeline on each call, so asking it about every item takes the
 * timeline's length squared, which froze the tab on a big file.
 */
export function buildingItems(document: DesignDocument): Set<Feature> {
  return walk(document).building;
}

/** Every greyed item (`greyedBy`, 26e) in range and not suppressed itself, with what greys it, for the whole timeline at once. */
export function greyedItems(document: DesignDocument): Map<Feature, string> {
  return walk(document).greyed;
}

/**
 * The part the panel edits: the last solid feature that builds, or null
 * when none does (24f4: the marker at the start, every solid suppressed,
 * rolled back or deleted, or only sketches left). Every solid feature is
 * its own body in the data from version 3.
 */
export function partFeature(document: DesignDocument): Feature | null {
  const { features } = document.timeline;
  // One set of answers for the whole search, so each item is worked out once.
  const a = asking(document);
  for (let i = features.length - 1; i >= 0; i--) if (ownShape(features[i]) && buildsIn(a, features[i])) return features[i];
  return null;
}

/** The part (`partFeature`) where one is needed (a test's or a command's build); throws when the design has no body. */
export function lastFeature(document: DesignDocument): Feature {
  const f = partFeature(document);
  if (!f) throw new Error("Design builds no body: every solid feature is suppressed, rolled back or deleted");
  return f;
}
