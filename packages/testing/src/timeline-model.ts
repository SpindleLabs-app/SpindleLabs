// A simple model of Design's timeline (steps 24-25), written apart from
// Design's code, for the seeded random timeline sessions to check the real
// rebuild against (docs/progress/cad.md, "Timeline test plan").
//
// The model is the specification: an ordered list of items (sketches,
// extrudes, box, cylinder and sphere presets), each with an id from a
// counter that is never reused, a suppressed flag, and a rollback marker.
// A rebuild walks the list and says, for every item, whether it was built,
// suppressed, rolled back or failed (and why), and for every solid item its
// body: volume, and each face by its permanent name with that face's area
// and centroid. Names are tied to geometry on purpose: a name set alone
// can't see two names swapped between faces.
//
// Everything here is plain arithmetic on small integers and closed-form
// formulas, so it cannot share a mistake with the kernel:
// - Sketches are on XY, corners on the 1 mm grid within ±60 mm. A polygon
//   is valid (the kernel's profile rules)
//   exactly when no corner doubles back and no two sides that are not
//   neighbours touch; both are decided with exact integer orientation
//   tests. Why that matches the kernel's MIN_FEATURE (1 µm) clearance
//   rule: on this grid two sides that don't touch are at least
//   1 / (longest side) ≥ 1 / 170 mm ≈ 6 µm apart (an integer cross product
//   that isn't 0 is at least 1), and a corner that turns but doesn't
//   double back leaves its neighbours at least that far apart too; a
//   turning corner's unit cross product is at least 1 / 170² ≈ 3.5e-5,
//   far above the kernel's ANGULAR (1e-9) cusp test.
// - Circles and slots (two lines and two half circles) have whole-mm
//   sizes of at least 1 mm, so they are always valid outlines.
//
// The timeline's rules (decided by the owner, 2026-10-17, from trying the
// reference app; docs/progress/cad.md; change the model and the plan
// together):
// - An extrude that loses its sketch (the sketch deleted, or its outline
//   broken: a curve deleted, a corner moved so it crosses itself) keeps its
//   last shape, built with a warning naming the sketch and why ("kept"
//   below, step 24d2). Its last shape is the sketch as it was just before
//   the edit that lost it, extruded by the extrude's distance now; the
//   faces keep that sketch's curve names. Once the sketch makes an outline
//   again the extrude builds from it and forgets the kept shape. With no
//   kept shape (the sketch was already broken when the extrude was made, or
//   when it was lost) it fails with the cause; nothing is deleted silently.
// - Suppressing an item greys every item built on it, all the way down,
//   with no warning (Ben's Fusion answer Q3, step 26e; until 26e an
//   extrude of a suppressed sketch failed with "suppressed-input"). A
//   greyed item says which suppressed item greys it (`by`).
//
// Sketches on a face (step 26e: the timeline's rules on a face sketch,
// the naming model's rules 6 to 9 on the faces these sessions make): a
// sketch may be drawn on the top of a box or cylinder or the end cap of an
// extrude, every one flat and facing +Z, so by rule 8 its frame is XY
// lifted to the face (the nearest origin plane, turned not at all; its
// origin the face plane's nearest point to the world's origin) and its
// corners read in world x and y. It follows its face's height as earlier
// items change; when its face is gone (its feature deleted, or failed) it
// stays at the height it last had ("held", kept by `settle`, judged with
// nothing suppressed and no marker) with "plane-lost", and an extrude of
// it is built there saying its source is lost (rule 7). It is built on
// its face's feature, so it can't move before it, and it is greyed while
// that feature is suppressed or greyed. An extrude of it starts on the
// face and goes up: its body is the XY one lifted by the face's height.
// From 35e2h it is also carried along its face by what the Moves did to
// the face's body since it was drawn (`OnFace.motion`, `turnSince`), so an
// edited Move's slide or turn about Z takes it, and its extrude, along.
// - New items go in just after the marker, and the marker moves onto them.
// - Deleting the item the marker is on moves the marker to the item before
//   it ("start" if there is none).
// - Moving the item the marker is on to another place does the same: the
//   marker stays in its gap, so nothing else rolls back or builds (Fusion's
//   rule, owner's decision 2026-11-04).
//
// `faults` plants the bugs the session tests use to prove the harness
// catches them (timeline-session.ts); real code never passes any.

import { boxForm, combinable, combineBodies, curvedBody, faceMotion, findFace, formOf, isCurved, copiedForm, movedForm, sameKind, tagDesign, UnmodelledCombine, type CombineOperation } from "./timeline-combine.ts";

export { UnmodelledCombine, type CombineOperation };

/** A point on the sketch grid, in whole mm. */
export type Point = readonly [number, number];

/**
 * A sketch's shape. A polygon's curves are its sides, side k from corner k
 * to corner k + 1. A slot is centres `at` and `at` + (length, 0) with
 * `radius`: curves bottom line, right half circle, top line, left half
 * circle. A circle is one curve.
 */
export type ModelShape =
  | { kind: "polygon"; corners: Point[] }
  | { kind: "circle"; centre: Point; radius: number }
  | { kind: "slot"; at: Point; length: number; radius: number };

export type PresetKind = "box" | "cylinder" | "sphere";

/** The faces a sketch can be drawn on here (26e): a box's or cylinder's top, an extrude's end cap. */
export type CapRole = "top" | "end";

/**
 * Where a sketch on a face is (26e): the face's feature and role, the
 * height it was drawn at, and the height it holds while its face is lost
 * (left out while the face is there).
 */
export interface OnFace {
  feature: string;
  role: CapRole;
  /**
   * SL #430: the face's curve when its name has one: a Duplicate's copy of a Combine's result names each face by its
   * role and the feature (and curve) it came from (built-body.ts `copiedFaceName`), and the app's pick holds that name.
   */
  curve?: string;
  /** 35f1d2: the tag of the piece it was drawn on, when its face was split then (rule 3). */
  tag?: FaceName[];
  drawn: number;
  held?: number;
  /** 35e2h: where the Moves before it had turned and shifted the face's body when it was drawn (left out: not moved). */
  motion?: Motion2;
  /** 35e2h: the turn and shift along its face it holds while its face is lost, with `held` (left out: none). */
  heldTurn?: Turn;
  /**
   * The way its face last looked, down (left out: up, as every face the sessions draw on), which it keeps while its face
   * is lost (`lookNow`); while it holds a place (`held`), the way it looked there.
   */
  looks?: "down";
}

/** How a body's Moves have turned it about Z (`a`, radians) and shifted it across (`t`, mm): a point (x, y) goes to R(a)(x, y) + t (35e2h). */
export interface Motion2 {
  a: number;
  t: [number, number];
}

/**
 * Where a face sketch lies along its face (35e2h): its x axis (`x`, unit,
 * in the world's XY) and its origin's world (x, y) (`at`), carried by the
 * body's Moves since it was drawn; left out where it was drawn (x along X,
 * origin over the world's).
 */
export interface Turn {
  x: [number, number];
  at: [number, number];
}

export type ModelItem =
  /** `curves[k]` is curve k's id, or null once it is deleted; `on` for a sketch on a face (26e). */
  | { id: string; kind: "sketch"; shape: ModelShape; curves: (string | null)[]; suppressed: boolean; on?: OnFace }
  /** `kept`: the sketch as it was before the edit that lost it, while it is lost (the owner's rule above). */
  | { id: string; kind: "extrude"; sketch: string; distance: number; suppressed: boolean; kept?: Kept }
  | { id: string; kind: "box"; width: number; depth: number; height: number; suppressed: boolean }
  | { id: string; kind: "cylinder"; diameter: number; height: number; suppressed: boolean }
  /** `centreZ`: its centre's height, its radius when added, so it rests on the floor, and kept when its diameter changes (Ben, 2026-10-28: never snapped back). */
  | { id: string; kind: "sphere"; diameter: number; centreZ: number; suppressed: boolean }
  /** A Move (35e2): `bodies` turned `turnZ` degrees about the upright line through `pivot`, then shifted by `shift` (mm); it makes no body. */
  | { id: string; kind: "move"; bodies: string[]; shift: Vec3; turnZ: number; pivot: Point; suppressed: boolean; pieces?: string[] }
  /** A Combine (35f1d2): `target`'s body with `tool`'s (the bodies of those items), the tool used up unless `keep` (timeline-combine.ts). */
  | { id: string; kind: "combine"; target: string; tool: string; operation: CombineOperation; keep: boolean; suppressed: boolean; splits?: ModelSplit[] }
  /** A Duplicate (35e2): a copy of `body` (an item's body) where it is at the Duplicate, a body of its own named by the Duplicate. */
  | { id: string; kind: "duplicate"; body: string; suppressed: boolean; splits?: ModelSplit[] };

type MoveItem = Extract<ModelItem, { kind: "move" }>;
type CombineItem = Extract<ModelItem, { kind: "combine" }>;
type DuplicateItem = Extract<ModelItem, { kind: "duplicate" }>;

/** An extrude's last shape: its sketch's shape and curve ids just before the sketch was lost, and the height it lay at when that was a face sketch (26e). */
export interface Kept {
  shape: ModelShape;
  curves: string[];
  lift?: number;
  turn?: Turn;
  /** That its face looked down there (left out: up). */
  down?: true;
}

/** A piece (`pieceKey`) that came off body `of` (an item's id, or such a piece's key) since the item holding it was made (bug-reports #75 M2-6). */
export interface ModelSplit {
  piece: string;
  of: string;
}

/** null: everything is built; "start": nothing is; an id: built up to and including that item. */
export type Marker = string | null;

export interface ModelDoc {
  nextId: number;
  items: ModelItem[];
  marker: Marker;
  /**
   * SL #583 item 2: every Combine piece a rebuild has shown so far, as `pieceKey` (Design numbers each piece when it
   * first appears). A Move holds the new pieces split from a body it moves (`pieces`), taken in by `takeIn`.
   */
  seen?: string[];
}

/** Piece k of a Combine, or of a Duplicate of a body in parts, by its number (`numbers`), as a Move holds it and `seen` lists it (SL #583 item 2). */
export const pieceKey = (combine: string, k: number): string => `${combine}#${k}`;

/**
 * The proposed naming scheme (decided for good at 24b): a face is named by
 * the feature that made it, its role in that feature and, for a face swept
 * from a sketch curve, that curve's id. An extrude's caps are "start" (on
 * the sketch plane) and "end"; a box's faces are named by their outward
 * direction (bottom −Z, top +Z, front −Y, back +Y, left −X, right +X); a
 * cylinder has bottom, top and side; a sphere's two halves are upper and
 * lower.
 */
export type FaceRole = "start" | "end" | "side" | "bottom" | "top" | "front" | "back" | "left" | "right" | "upper" | "lower";

export interface FaceName {
  feature: string;
  role: FaceRole;
  curve?: string;
  /**
   * Rule 3 (35f1d2): when another face in the design carries this name too
   * (a face split by a Combine, or a kept tool's face and the wall it cut),
   * the shown names of the faces bordering this one that border none of
   * the others; left out while no other face carries it.
   */
  tag?: FaceName[];
}

export type Vec3 = readonly [number, number, number];

export interface ModelFace {
  name: FaceName;
  /** Rule 4 (35f1d2): the other names of a face that two inputs' faces made, after the one shown. */
  also?: FaceName[];
  area: number;
  centroid: Vec3;
  /** A Combine's face looking down (35f1e): a cut's cavity roof carries the tool's top (rule 2), and looks down, -z. */
  down?: true;
  /** A combined body's face (35f1e2): where the Moves had put the input body it came from (left out: not moved); read with `faceMotion`. */
  motion?: Motion2;
  /**
   * SL #430 (Design's rule from SL #707): on a face a Combine merged from level faces of its inputs, where the Moves had
   * put the input face carrying each of the other names (`also`, by `plainKey`; `motion` left out: not moved), so a
   * sketch named after it is carried by that input's Moves; a name not listed is carried by `motion`. Read with
   * `faceMotion`; dropped by a copy, as Design's copy drops the merged face's origins.
   */
  alsoMotion?: Record<string, { motion?: Motion2 }>;
}

/**
 * An edge is named by the two faces it joins (step 24c). Two sides of an
 * extrude can meet at more than one corner (a half disc's line and arc meet
 * at both ends), so between two sides the order says which corner:
 * `faces[0]` is the side before the corner going round the loop with the
 * solid on the left, seen from the end cap (counter-clockwise round an
 * outline), and `ordered` is true. Every other edge joins two faces that
 * meet only there, so its pair is a set, kept sorted by `facePart`.
 */
export interface EdgeName {
  feature: string;
  faces: readonly [FaceName, FaceName];
  ordered: boolean;
  /** Rule 5 (35f1d2): a combined body's edge, named by its two faces' full names as a set, whatever their features. */
  pair?: true;
}

/** An edge with its length and centroid (the mean point along it: a line's middle, a circle's centre). */
export interface ModelEdge {
  name: EdgeName;
  length: number;
  centroid: Vec3;
  /** A combined body's edge: its two faces by their place in the body's faces. */
  between?: [number, number];
}

export interface ModelBody {
  volume: number;
  faces: ModelFace[];
  edges: ModelEdge[];
  /** 35e2h: how its Moves have turned and shifted it so far (left out: never moved). */
  motion?: Motion2;
  /** 35f1d2: a Combine's result, named by section 8's rules (timeline-combine.ts). */
  combined?: true;
}

/** "error" (35f1d2): a Combine the kernel refuses, in its words (a curved body, a result touching itself, nothing left, a sliver). */
export type FailCause = "deleted-input" | "failed-input" | "open-outline" | "invalid-outline" | "error";

/** Why an extrude is built from its kept shape: its sketch is gone, or makes no outline. */
export type LostCause = "deleted-input" | "open-outline" | "invalid-outline";

/** An extrude built from its kept shape, and why (the owner's rule: the warning names the sketch). */
export interface KeptWarning {
  cause: LostCause;
  input: string;
}

export type ItemResult =
  /**
   * `numbers`: each of `pieces`' number and the body it came off; `takes` and `splits`: the pieces a Move, and a
   * Combine or Duplicate, took in this rebuild.
   *
   * A sketch on a face says the height it lies at (`lift`) and, while held
   * there, "plane-lost"; an extrude of a held sketch names it as its lost
   * `source` (26e).
   */
  | { status: "built"; body?: ModelBody; warning?: KeptWarning; lift?: number; turn?: Turn; plane?: PlaneCause; source?: string; pieces?: ModelBody[]; numbers?: { k: number; of: string }[]; down?: true; missing?: string[]; takes?: string[]; splits?: ModelSplit[] }
  | { status: "suppressed" }
  /** Built on a suppressed item (`by`), directly or through others: off, with no warning (Q3, 26e). */
  | { status: "greyed"; by: string }
  | { status: "rolled-back" }
  | { status: "failed"; cause: FailCause; input?: string };

/**
 * Why a sketch on a face says something about its plane: "plane-lost" (no
 * face has its name: held), "plane-ambiguous" (two pieces it can't choose
 * between, 35f1d2: held), "plane-split" (35f1d2: its face was split and it
 * went to the piece holding its origin, else the largest; placed there).
 */
export type PlaneCause = "plane-lost" | "plane-ambiguous" | "plane-split";

/** A rebuild: the items in build order and each one's result. */
export interface Rebuild {
  order: string[];
  results: Record<string, ItemResult>;
}

/** "used-later": SL #676 item 2, a Combine put in at the marker using up a tool an item after the marker works on. */
export type RefuseCause = "before-dependency" | "after-dependent" | "join-order" | "used-later";

/** An edit with its targets named: what the session runner hands the model and the code under test. */
export type ConcreteOp =
  | { op: "add-sketch"; shape: ModelShape }
  /** A sketch drawn on a built face (26e): a box's or cylinder's top, an extrude's end. */
  | { op: "add-face-sketch"; shape: ModelShape; face: FaceName }
  | { op: "add-extrude"; sketch: string; distance: number }
  | { op: "add-preset"; kind: PresetKind; sizes: number[] }
  | { op: "set-size"; item: string; key: SizeKey; value: number }
  | { op: "move-corner"; sketch: string; corner: number; to: Point }
  | { op: "delete-curve"; sketch: string; curve: string }
  | { op: "redraw-curve"; sketch: string; index: number }
  | { op: "delete-item"; item: string }
  | { op: "reorder"; item: string; to: number }
  | { op: "suppress"; item: string; on: boolean }
  | { op: "marker"; at: Marker }
  /** 35e2: a Move of built bodies before where it goes in, and a Move's numbers changed. */
  | { op: "add-move"; bodies: string[]; shift: Vec3; turnZ: number; pivot: Point }
  | { op: "set-move"; item: string; shift: Vec3; turnZ: number; pivot: Point; bodies?: string[] }
  /** 35f1d2: a Combine of two items' bodies before where it goes in, and a Combine's operation changed. */
  | { op: "add-combine"; target: string; tool: string; operation: CombineOperation; keep: boolean }
  | { op: "set-combine"; item: string; operation: CombineOperation }
  /** 35e2: a Duplicate of a built body before where it goes in. */
  | { op: "add-duplicate"; body: string }
  | { op: "undo" }
  | { op: "redo" };

/** What an edit did: "done" with the ids it made (an item's, then its curves' in order), "unchanged", or refused. */
export type Applied = { kind: "done"; ids: string[] } | { kind: "unchanged" } | { kind: "refused"; cause: RefuseCause };

export type SizeKey = "distance" | "width" | "depth" | "height" | "diameter" | "radius" | "length";

/** Bugs to plant (timeline-session.test.ts); see `MODEL_FAULTS`. */
export type ModelFault =
  | "reorder-past-dependency"
  | "build-suppressed"
  | "ignore-marker"
  | "reuse-ids"
  | "side-names-by-list"
  | "stale-extrude-cache"
  | "cascade-delete"
  | "keep-redo"
  | "save-drops-suppressed"
  | "resolve-falls-back"
  | "edit-leaks"
  | "sphere-one-name"
  | "rebuild-drifts"
  | "resolve-last-body-only"
  | "save-stamps"
  | "uprights-as-given"
  | "cap-edges-swapped"
  | "end-edges-named-start"
  | "lost-sketch-fails"
  | "kept-not-forgotten"
  | "save-drops-kept"
  | "warning-dropped"
  | "full-replay"
  | "body-kept-by-item"
  | "suppress-fails-dependents"
  | "greyed-warns"
  | "lost-plane-not-held"
  | "face-sketch-unbound"
  | "move-shift-then-turn"
  | "move-not-held"
  | "move-all-or-none"
  | "sketch-not-carried"
  | "extrude-base-dropped"
  | "move-bodies-kept"
  /** SL #506 item 1: reordering ignores the Moves and Combines that shaped an item's bodies. */
  | "reorder-past-shaper"
  /** SL #676 item 1: reordering ignores a later item changing a body an earlier one (a Copy, a Combine keeping tools) works on. */
  | "reorder-past-reader"
  /** SL #676 item 3: reordering ignores the body a face sketch's face is on (a Move of it passing the sketch). */
  | "reorder-past-face-body"
  /** SL #676 item 2: a Combine put in at the marker uses up a tool an item after the marker works on. */
  | "combine-uses-up-later"
  | "combine-tool-kept"
  | "combine-not-held"
  | "combine-pieces-dropped"
  | "split-copied-in-half"
  | "split-combined-in-half"
  | "combine-op-ignored"
  | "combine-refusal-changes"
  | "combine-tags-dropped"
  | "combine-first-piece"
  | "combine-face-moves-with-target"
  | "combine-edge-tags-dropped"
  | "combine-move-refused"
  | "combine-move-frames-kept"
  | "combine-copy-refused"
  | "combine-copy-roles-merged"
  | "duplicate-no-body"
  | "duplicate-source-names";

export const MODEL_FAULTS: readonly ModelFault[] = [
  "reorder-past-dependency",
  "build-suppressed",
  "ignore-marker",
  "reuse-ids",
  "side-names-by-list",
  "stale-extrude-cache",
  "cascade-delete",
  "keep-redo",
  "save-drops-suppressed",
  "resolve-falls-back",
  "edit-leaks",
  "sphere-one-name",
  "rebuild-drifts",
  "resolve-last-body-only",
  "save-stamps",
  "uprights-as-given",
  "cap-edges-swapped",
  "end-edges-named-start",
  "lost-sketch-fails",
  "kept-not-forgotten",
  "save-drops-kept",
  "warning-dropped",
  "full-replay",
  "body-kept-by-item",
  "suppress-fails-dependents",
  "greyed-warns",
  "lost-plane-not-held",
  "face-sketch-unbound",
  "move-shift-then-turn",
  "move-not-held",
  "move-all-or-none",
  "sketch-not-carried",
  "extrude-base-dropped",
  "move-bodies-kept",
  "reorder-past-shaper",
  "reorder-past-reader",
  "reorder-past-face-body",
  "combine-uses-up-later",
  "combine-tool-kept",
  "combine-not-held",
  "combine-pieces-dropped",
  "split-copied-in-half",
  "split-combined-in-half",
  "combine-op-ignored",
  "combine-refusal-changes",
  "combine-tags-dropped",
  "combine-first-piece",
  "combine-face-moves-with-target",
  "combine-edge-tags-dropped",
  "combine-move-refused",
  "combine-move-frames-kept",
  "combine-copy-refused",
  "combine-copy-roles-merged",
  "duplicate-no-body",
  "duplicate-source-names",
];

/** The faults only a session with Combines (step 35, `LANDED`) can catch. */
export const COMBINE_FAULTS: readonly ModelFault[] = MODEL_FAULTS.filter((f) => f.startsWith("combine-"));

/** "item-3/side:curve-5": a face name as one string, for maps and messages. */
export const faceKey = (n: FaceName): string => `${n.feature}/${n.role}${n.curve === undefined ? "" : `:${n.curve}`}${n.tag === undefined ? "" : `#${n.tag.map(faceKey).sort().join(",")}`}`;

/** A face name without its feature: "side:curve-5", "top". */
export const facePart = (n: FaceName): string => `${n.role}${n.curve === undefined ? "" : `:${n.curve}`}`;

/** The name of the edge joining faces a and b of one feature: in that order when `ordered`, else as a set (sorted). */
export function edgeName(a: FaceName, b: FaceName, ordered: boolean): EdgeName {
  const faces: [FaceName, FaceName] = ordered || facePart(a) <= facePart(b) ? [a, b] : [b, a];
  return { feature: a.feature, faces, ordered };
}

/** "item-3/side:curve-5>side:curve-6", "item-3/side:curve-5+start": an edge name as one string. */
export const edgeKey = (n: EdgeName): string =>
  n.pair ? `edge:${[faceKey(n.faces[0]), faceKey(n.faces[1])].sort().join("+")}` : `${n.feature}/${facePart(n.faces[0])}${n.ordered ? ">" : "+"}${facePart(n.faces[1])}`;

/** The name a face sketch holds its face by (26e; its curve, SL #430; its tag, 35f1d2). */
export const onFaceName = (on: OnFace): FaceName => ({ feature: on.feature, role: on.role, ...(on.curve !== undefined && { curve: on.curve }), ...(on.tag && { tag: on.tag }) });

/** The ids an item reads: an extrude its sketch, a sketch on a face that face's feature (26e). */
export const dependsOn = (item: ModelItem): string[] =>
  item.kind === "extrude"
    ? [item.sketch]
    : item.kind === "sketch" && item.on
      ? [item.on.feature]
      : item.kind === "move"
        ? [...new Set([...item.bodies, ...(item.pieces ?? []).map((p) => p.slice(0, p.lastIndexOf("#")))])]
        : item.kind === "combine"
          ? [...new Set([item.target, item.tool])]
          : item.kind === "duplicate"
            ? [item.body]
            : [];

export const emptyDoc = (): ModelDoc => ({ nextId: 1, items: [], marker: null });

// ---------------------------------------------------------------- geometry

const cross = (o: Point, a: Point, b: Point) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
const sign = (x: number) => (x > 0 ? 1 : x < 0 ? -1 : 0);
/** Whether q is on the closed segment a–b, given that a, b and q are collinear. */
const within = (a: Point, b: Point, q: Point) => Math.min(a[0], b[0]) <= q[0] && q[0] <= Math.max(a[0], b[0]) && Math.min(a[1], b[1]) <= q[1] && q[1] <= Math.max(a[1], b[1]);

/** Whether the closed segments a–b and c–d share any point (exact for integer corners). */
export function segmentsTouch(a: Point, b: Point, c: Point, d: Point): boolean {
  const d1 = sign(cross(c, d, a));
  const d2 = sign(cross(c, d, b));
  const d3 = sign(cross(a, b, c));
  const d4 = sign(cross(a, b, d));
  if (d1 !== d2 && d3 !== d4 && d1 !== 0 && d2 !== 0 && d3 !== 0 && d4 !== 0) return true;
  return (d1 === 0 && within(c, d, a)) || (d2 === 0 && within(c, d, b)) || (d3 === 0 && within(a, b, c)) || (d4 === 0 && within(a, b, d));
}

/**
 * Whether a polygon on the integer grid is an outline the kernel accepts:
 * at least 3 corners, no corner doubling back (which also rules out a side
 * of length 0), and no two sides that are not neighbours touching.
 */
export function polygonValid(corners: readonly Point[]): boolean {
  const n = corners.length;
  if (n < 3) return false;
  for (let i = 0; i < n; i++) {
    const [a, b, c] = [corners[i], corners[(i + 1) % n], corners[(i + 2) % n]];
    if (a[0] === b[0] && a[1] === b[1]) return false;
    // At b the outline doubles back when c is on the ray from b towards a.
    const back = cross(b, a, c) === 0 && (a[0] - b[0]) * (c[0] - b[0]) + (a[1] - b[1]) * (c[1] - b[1]) > 0;
    if (back) return false;
  }
  for (let i = 0; i < n; i++)
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue; // neighbours across the closing corner
      if (segmentsTouch(corners[i], corners[(i + 1) % n], corners[j], corners[(j + 1) % n])) return false;
    }
  return true;
}

/** Signed shoelace area, positive counter-clockwise. */
export function shoelace(corners: readonly Point[]): number {
  let s = 0;
  for (let i = 0; i < corners.length; i++) {
    const [a, b] = [corners[i], corners[(i + 1) % corners.length]];
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s / 2;
}

/** A polygon's area centroid (the standard formula over the shoelace terms). */
function polygonCentroid(corners: readonly Point[]): [number, number] {
  const A = shoelace(corners);
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < corners.length; i++) {
    const [a, b] = [corners[i], corners[(i + 1) % corners.length]];
    const t = a[0] * b[1] - b[0] * a[1];
    cx += (a[0] + b[0]) * t;
    cy += (a[1] + b[1]) * t;
  }
  return [cx / (6 * A), cy / (6 * A)];
}

/** How many curves a shape has. */
export const curveCount = (s: ModelShape): number => (s.kind === "polygon" ? s.corners.length : s.kind === "circle" ? 1 : 4);

/** The area a closed outline encloses. */
export function outlineArea(s: ModelShape): number {
  if (s.kind === "polygon") return Math.abs(shoelace(s.corners));
  if (s.kind === "circle") return Math.PI * s.radius * s.radius;
  return 2 * s.radius * s.length + Math.PI * s.radius * s.radius;
}

function outlineCentroid(s: ModelShape): [number, number] {
  if (s.kind === "polygon") return polygonCentroid(s.corners);
  if (s.kind === "circle") return [s.centre[0], s.centre[1]];
  return [s.at[0] + s.length / 2, s.at[1]];
}

/**
 * The side face swept from curve k over a height d: its area and centroid.
 * A line's side is a rectangle (centroid at its middle, half way up). A
 * half circle's side is half a cylinder: area π r d, centroid 2r/π from
 * the axis towards the bulge (the mean of r cos θ over −π/2…π/2 is 2r/π).
 * A circle's side is a whole cylinder centred on its axis.
 */
function sideFace(s: ModelShape, k: number, d: number): { area: number; centroid: Vec3 } {
  if (s.kind === "polygon") {
    const [a, b] = [s.corners[k], s.corners[(k + 1) % s.corners.length]];
    const len = Math.sqrt((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2);
    return { area: len * d, centroid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, d / 2] };
  }
  if (s.kind === "circle") return { area: 2 * Math.PI * s.radius * d, centroid: [s.centre[0], s.centre[1], d / 2] };
  const [x, y, L, r] = [s.at[0], s.at[1], s.length, s.radius];
  if (k === 0) return { area: L * d, centroid: [x + L / 2, y - r, d / 2] };
  if (k === 2) return { area: L * d, centroid: [x + L / 2, y + r, d / 2] };
  const off = (2 * r) / Math.PI;
  return { area: Math.PI * r * d, centroid: [k === 1 ? x + L + off : x - off, y, d / 2] };
}

function extrudeBody(id: string, s: ModelShape, curves: readonly string[], d: number, faults: ReadonlySet<ModelFault>): ModelBody {
  const area = outlineArea(s);
  const [cx, cy] = outlineCentroid(s);
  const sides = curves.map((c, k) => ({ name: { feature: id, role: "side" as const, curve: c }, ...sideFace(s, k, d) }));
  // Planted bug: names handed out in curve-list order to faces in the
  // kernel's walk order, which runs counter-clockwise, so a clockwise
  // polygon gets every side's name on the wrong face.
  if (faults.has("side-names-by-list") && s.kind === "polygon" && shoelace(s.corners) < 0)
    for (let k = 0; k < sides.length; k++) sides[k] = { ...sides[k], ...sideFace(s, sides.length - 1 - k, d) };
  const start: FaceName = { feature: id, role: "start" };
  const end: FaceName = { feature: id, role: "end" };
  return {
    volume: area * d,
    faces: [{ name: start, area, centroid: [cx, cy, 0] }, { name: end, area, centroid: [cx, cy, d] }, ...sides],
    edges: extrudeEdges(s, sides.map((f) => f.name), start, end, d, faults),
  };
}

/**
 * An extrude's edges: each curve's edge in the start cap (z = 0) and in the
 * end cap (z = d), with the length and centroid of that curve (a line's
 * middle; a half circle's centroid 2r/π from its centre towards its bulge,
 * the mean of r cos θ over −π/2…π/2; a circle's centre); and an upright
 * of length d at each corner, centred half way up, its sides in order
 * going counter-clockwise round the outline. A polygon's corner k ends side
 * k − 1 and starts side k as drawn, so a clockwise polygon's uprights list
 * side k first. A slot runs counter-clockwise as drawn: bottom line,
 * right half circle, top line, left half circle.
 */
function extrudeEdges(s: ModelShape, sides: readonly FaceName[], start: FaceName, end: FaceName, d: number, faults: ReadonlySet<ModelFault>): ModelEdge[] {
  const curves: { length: number; at: [number, number] }[] = [];
  const corners: { at: Point; before: number; after: number }[] = [];
  if (s.kind === "polygon") {
    const n = s.corners.length;
    const ccw = shoelace(s.corners) > 0 || faults.has("uprights-as-given");
    for (let k = 0; k < n; k++) {
      const [a, b] = [s.corners[k], s.corners[(k + 1) % n]];
      curves.push({ length: Math.sqrt((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2), at: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] });
      const prev = (k + n - 1) % n;
      corners.push({ at: a, before: ccw ? prev : k, after: ccw ? k : prev });
    }
  } else if (s.kind === "circle") {
    curves.push({ length: 2 * Math.PI * s.radius, at: [s.centre[0], s.centre[1]] });
  } else {
    const [x, y, L, r] = [s.at[0], s.at[1], s.length, s.radius];
    const off = (2 * r) / Math.PI;
    curves.push({ length: L, at: [x + L / 2, y - r] }, { length: Math.PI * r, at: [x + L + off, y] }, { length: L, at: [x + L / 2, y + r] }, { length: Math.PI * r, at: [x - off, y] });
    const at: Point[] = [[x + L, y - r], [x + L, y + r], [x, y + r], [x, y - r]];
    for (let k = 0; k < 4; k++) corners.push({ at: at[k], before: k, after: (k + 1) % 4 });
  }
  // Planted bugs: "cap-edges-swapped" puts each curve's start-cap edge at the end cap's height and back;
  // "uprights-as-given" (above) orders a clockwise polygon's uprights as drawn.
  const [z0, z1] = faults.has("cap-edges-swapped") ? [d, 0] : [0, d];
  return [
    ...curves.flatMap((c, k): ModelEdge[] => [
      { name: edgeName(start, sides[k], false), length: c.length, centroid: [c.at[0], c.at[1], z0] },
      // Planted bug ("end-edges-named-start"): the end cap's edges named after the start cap.
      { name: edgeName(faults.has("end-edges-named-start") ? start : end, sides[k], false), length: c.length, centroid: [c.at[0], c.at[1], z1] },
    ]),
    ...corners.map((c): ModelEdge => ({ name: edgeName(sides[c.before], sides[c.after], true), length: d, centroid: [c.at[0], c.at[1], d / 2] })),
  ];
}

/** A preset's body. The box has a corner at the origin and the opposite one at (w, d, h); the cylinder and sphere are on the Z axis, the cylinder standing on z = 0, the sphere's centre `centreZ` above the origin (the kernel builds it round the origin and Design lifts it). */
function presetBody(item: Extract<ModelItem, { kind: PresetKind }>, faults: ReadonlySet<ModelFault>): ModelBody {
  const f = (role: FaceRole, area: number, centroid: Vec3): ModelFace => ({ name: { feature: item.id, role }, area, centroid });
  const e = (a: FaceRole, b: FaceRole, length: number, centroid: Vec3): ModelEdge => ({ name: edgeName({ feature: item.id, role: a }, { feature: item.id, role: b }, false), length, centroid });
  if (item.kind === "box") {
    const [w, d, h] = [item.width, item.depth, item.height];
    // Edges: the bottom's and the top's four sides, and the four uprights.
    return {
      volume: w * d * h,
      faces: [
        f("bottom", w * d, [w / 2, d / 2, 0]),
        f("top", w * d, [w / 2, d / 2, h]),
        f("front", w * h, [w / 2, 0, h / 2]),
        f("back", w * h, [w / 2, d, h / 2]),
        f("left", d * h, [0, d / 2, h / 2]),
        f("right", d * h, [w, d / 2, h / 2]),
      ],
      edges: [
        ...(["bottom", "top"] as const).flatMap((cap) => {
          const z = cap === "bottom" ? 0 : h;
          return [e(cap, "front", w, [w / 2, 0, z]), e(cap, "back", w, [w / 2, d, z]), e(cap, "left", d, [0, d / 2, z]), e(cap, "right", d, [w, d / 2, z])];
        }),
        e("front", "left", h, [0, 0, h / 2]),
        e("front", "right", h, [w, 0, h / 2]),
        e("back", "left", h, [0, d, h / 2]),
        e("back", "right", h, [w, d, h / 2]),
      ],
    };
  }
  const r = item.diameter / 2;
  const rim = 2 * Math.PI * r;
  if (item.kind === "cylinder") {
    const h = item.height;
    return {
      volume: Math.PI * r * r * h,
      faces: [f("bottom", Math.PI * r * r, [0, 0, 0]), f("top", Math.PI * r * r, [0, 0, h]), f("side", 2 * Math.PI * r * h, [0, 0, h / 2])],
      edges: [e("bottom", "side", rim, [0, 0, 0]), e("top", "side", rim, [0, 0, h])],
    };
  }
  // A hemisphere's surface centroid is r/2 from the centre (Archimedes: equal heights, equal areas, so the mean height is half way).
  // Planted bug ("sphere-one-name"): both halves named upper.
  const lower = faults.has("sphere-one-name") ? "upper" : "lower";
  const z = item.centreZ;
  return {
    volume: (4 / 3) * Math.PI * r ** 3,
    faces: [f("upper", 2 * Math.PI * r * r, [0, 0, z + r / 2]), f(lower, 2 * Math.PI * r * r, [0, 0, z - r / 2])],
    edges: [e("upper", lower, rim, [0, 0, z])],
  };
}

// ---------------------------------------------------------------- rebuild

type SketchItem = Extract<ModelItem, { kind: "sketch" }>;

/**
 * Why a sketch makes no outline to extrude, or null when it makes one. Its
 * curves join where their ends meet, so a deleted curve, or two corners
 * that aren't neighbours in one place (four ends meeting: a branch), leave
 * no single loop: "open-outline". A loop that touches or crosses itself,
 * doubles back or has a side of length 0 is "invalid-outline".
 */
export function outlineProblem(s: Pick<SketchItem, "shape" | "curves">): LostCause | null {
  if (s.curves.some((c) => c === null)) return "open-outline";
  if (s.shape.kind !== "polygon") return null;
  const cs = s.shape.corners;
  const n = cs.length;
  for (let i = 0; i < n; i++)
    for (let j = i + 2; j < n; j++) if (!(i === 0 && j === n - 1) && cs[i][0] === cs[j][0] && cs[i][1] === cs[j][1]) return "open-outline";
  return polygonValid(cs) ? null : "invalid-outline";
}

/**
 * Rebuilds the document from scratch: every item in order, nothing after
 * the marker, suppressed items skipped, an item built on a suppressed or
 * greyed one greyed (26e), an item whose input is missing or failed failed
 * with that cause.
 */
export function rebuild(doc: ModelDoc, faults: ReadonlySet<ModelFault> = new Set()): Rebuild {
  const results: Record<string, ItemResult> = {};
  const byId = new Map(doc.items.map((i) => [i.id, i]));
  const seen = new Set(doc.seen ?? []);
  let rolled = doc.marker === "start" && !faults.has("ignore-marker");
  for (const [place, item] of doc.items.entries()) {
    if (rolled) results[item.id] = { status: "rolled-back" };
    else if (item.suppressed && !faults.has("build-suppressed")) results[item.id] = { status: "suppressed" };
    else results[item.id] = build(item, byId, seen, results, faults, place);
    if (doc.marker === item.id && !faults.has("ignore-marker")) rolled = true;
  }
  // Rules 3 and 5 on every body shown (35f1d2). Planted bug ("combine-tags-dropped"): no face is ever tagged.
  tagDesign(bodiesNow(results), faults.has("combine-tags-dropped"), faults.has("combine-edge-tags-dropped"));
  return { order: doc.items.map((i) => i.id), results };
}

/** Every body built so far, in build order: each item's own (as its Moves and Combines left it), then a Combine's pieces (35f1d2). */
export function bodiesNow(done: Record<string, ItemResult>): ModelBody[] {
  return Object.values(done).flatMap((r) => (r.status === "built" ? [...(r.body ? [r.body] : []), ...(r.pieces ?? [])] : []));
}

/** Greyed by what greys `input` (26e, Q3): `id` itself when it is suppressed, else whatever greys it; null when it is on. */
const greyedBy = (input: ItemResult | undefined, id: string): string | null => (input?.status === "suppressed" ? id : input?.status === "greyed" ? input.by : null);

function build(item: ModelItem, byId: Map<string, ModelItem>, seen: ReadonlySet<string>, done: Record<string, ItemResult>, faults: ReadonlySet<ModelFault>, place: number): ItemResult {
  if (item.kind === "sketch") return placeSketch(item, done, faults);
  if (item.kind === "move") return moveBodies(item, byId, seen, done, faults, place);
  if (item.kind === "combine") return combineRun(item, seen, done, faults, place);
  if (item.kind === "duplicate") return copyBody(item, seen, done, faults, place);
  if (item.kind === "box") return { status: "built", body: boxForm(presetBody(item, faults), item.id, item.width, item.depth, item.height, place) };
  if (item.kind !== "extrude") return { status: "built", body: curvedBody(presetBody(item, faults), item.kind === "sphere") };
  const sketch = byId.get(item.sketch);
  if (sketch === undefined) return lost(item, "deleted-input", faults);
  const input = done[item.sketch];
  // Only reachable with "reorder-past-dependency" planted: the sketch comes later.
  if (input === undefined) return { status: "failed", cause: "failed-input", input: item.sketch };
  const by = greyedBy(input, item.sketch);
  // Planted bug: the rule before 26e, an extrude of a suppressed sketch failing rather than greyed.
  if (by !== null) return faults.has("suppress-fails-dependents") && input.status === "suppressed" ? { status: "failed", cause: "failed-input", input: item.sketch } : { status: "greyed", by };
  if (input.status !== "built") return { status: "failed", cause: "failed-input", input: item.sketch };
  if (sketch.kind !== "sketch") throw new Error(`${item.id} extrudes ${sketch.id}, which is not a sketch`);
  // The model's extrudes go up from where their sketch lies; one from a sketch on a face looking down goes down.
  if (input.down) throw new UnmodelledCombine(`${item.id} extrudes a sketch on a face a Combine turned to look down, which goes down: not modelled`);
  // Rule 7: built where its held sketch lies, saying its source is lost (35f1d2: not when it went to a piece of its split face).
  const source = input.plane !== undefined && input.plane !== "plane-split" ? { source: item.sketch } : {};
  const problem = outlineProblem(sketch);
  if (problem !== null) return { ...lost(item, problem, faults), ...source };
  // Planted bug: the kept shape is used even once the sketch makes an outline again.
  if (faults.has("kept-not-forgotten") && item.kept) return { ...lost(item, "open-outline", faults), ...source };
  return { status: "built", body: lifted(extruded(item.id, sketch.shape, sketch.curves as string[], item.distance, faults), input.lift, input.turn, faults), ...source };
}

/** An extrude's body, curved when its outline has an arc (35f1d2: a Combine with it is refused); else flat. */
const extruded = (id: string, s: ModelShape, curves: readonly string[], d: number, faults: ReadonlySet<ModelFault>): ModelBody => {
  const body = extrudeBody(id, s, curves, d, faults);
  return s.kind === "polygon" ? body : curvedBody(body);
};

/** An extrude whose sketch is lost: its kept shape (where it lay) with a warning, or failed with the cause when it has none. */
function lost(item: Extract<ModelItem, { kind: "extrude" }>, cause: LostCause, faults: ReadonlySet<ModelFault>): ItemResult {
  if (item.kept === undefined) return { status: "failed", cause, input: item.sketch };
  if (item.kept.down) throw new UnmodelledCombine(`${item.id} keeps a sketch from a face a Combine turned to look down, which goes down: not modelled`);
  const body = lifted(extruded(item.id, item.kept.shape, item.kept.curves, item.distance, faults), item.kept.lift, item.kept.turn, faults);
  // Planted bug: the kept shape is built, but nothing says so.
  return faults.has("warning-dropped") ? { status: "built", body } : { status: "built", body, warning: { cause, input: item.sketch } };
}

// The bodies of a rebuild by reference: an item's id for its own body, `pieceKey` for a piece.

const isKey = (ref: string): boolean => ref.includes("#");
const makerOf = (ref: string): string => (isKey(ref) ? ref.slice(0, ref.lastIndexOf("#")) : ref);
const numberIn = (key: string): number => Number(key.slice(key.lastIndexOf("#") + 1));

/** The body `ref` names as it is now, or undefined when there is none. */
function bodyAt(done: Record<string, ItemResult>, ref: string): ModelBody | undefined {
  const r = done[makerOf(ref)];
  if (r?.status !== "built") return undefined;
  if (!isKey(ref)) return r.body;
  const at = (r.numbers ?? []).findIndex((n) => n.k === numberIn(ref));
  return at < 0 ? undefined : r.pieces![at];
}

/** Puts `body` where `ref` is, or takes that body away (null). */
function putAt(done: Record<string, ItemResult>, ref: string, body: ModelBody | null): void {
  const id = makerOf(ref);
  const r = done[id] as Extract<ItemResult, { status: "built" }>;
  if (!isKey(ref)) {
    const { body: _, ...rest } = r;
    done[id] = body === null ? rest : { ...rest, body };
    return;
  }
  const at = r.numbers!.findIndex((n) => n.k === numberIn(ref));
  const { pieces, numbers, ...rest } = r;
  const left = pieces!.flatMap((b, i) => (i !== at ? [b] : body === null ? [] : [body]));
  done[id] = left.length === 0 ? rest : { ...rest, pieces: left, numbers: body === null ? numbers!.filter((_, i) => i !== at) : numbers! };
}

/** Every piece there is now, with the body it came off. */
const piecesNow = (done: Record<string, ItemResult>): ModelSplit[] =>
  Object.entries(done).flatMap(([id, r]) => (r.status === "built" ? (r.numbers ?? []).map((n) => ({ piece: pieceKey(id, n.k), of: n.of })) : []));

/** The pieces of `now` no rebuild has shown yet that came off one of `held`, or off such a piece. */
function freshParts(held: readonly string[], seen: ReadonlySet<string>, now: readonly ModelSplit[]): ModelSplit[] {
  const out: ModelSplit[] = [];
  const mine = new Set(held);
  for (let more = true; more; ) {
    const next = now.filter((s) => !seen.has(s.piece) && !mine.has(s.piece) && mine.has(s.of));
    for (const s of next) mine.add(s.piece);
    out.push(...next);
    more = next.length > 0;
  }
  return out;
}

/** The bodies piece `key` of item `by` comes off when it makes it: a Combine's target and its parts, or the copy of the body the copied piece came off. */
function wouldComeOff(by: ModelItem | undefined, key: string): string[] {
  if (by?.kind === "combine") return [by.target, ...partsIn(by.splits ?? [], by.target).map((s) => s.piece)];
  if (by?.kind !== "duplicate") return [];
  const s = (by.splits ?? [])[numberIn(key) - 1];
  return s === undefined ? [] : [copyRef(by, by.splits!, s.of)];
}

/** Those of `splits` that came off body `root`, through one another. */
function partsIn(splits: readonly ModelSplit[], root: string): ModelSplit[] {
  const rootOf = (ref: string, left = splits.length): string => {
    const s = left < 0 ? undefined : splits.find((x) => x.piece === ref);
    return s === undefined ? ref : rootOf(s.of, left - 1);
  };
  return splits.filter((s) => rootOf(s.of) === root);
}

/** What Duplicate `d` calls its copy of `ref`: its own body for the body it copies, its piece k for the k-th of `splits`. */
const copyRef = (d: DuplicateItem, splits: readonly ModelSplit[], ref: string): string => (ref === d.body ? d.id : pieceKey(d.id, splits.findIndex((s) => s.piece === ref) + 1));

/**
 * The parts Combine or Duplicate `item` works on beside the bodies it was
 * given (bug-reports #75 M2-6): the pieces that came off them since it was
 * made. `all`: those it held and those it takes now; `here`: those there
 * are now that came off a body it works on, each with the nearest such
 * body still there. A piece seen before the item was made was there to be
 * picked, so it is never one.
 */
function partsNow(item: CombineItem | DuplicateItem, seen: ReadonlySet<string>, done: Record<string, ItemResult>): { all: ModelSplit[]; here: ModelSplit[]; fresh: ModelSplit[] } {
  const given = item.kind === "combine" ? [item.target, item.tool] : [item.body];
  const now = piecesNow(done);
  const fresh = freshParts([...given, ...(item.splits ?? []).map((s) => s.piece)], seen, now);
  const all = [...(item.splits ?? []), ...fresh];
  const mine = new Set([...given, ...all.map((s) => s.piece)]);
  const at = new Map(now.filter((s) => all.some((x) => x.piece === s.piece) && mine.has(s.of)).map((s) => [s.piece, s.of]));
  const nearest = (ref: string): string => (given.includes(ref) || at.has(ref) ? ref : nearest(all.find((s) => s.piece === ref)!.of));
  return { all, here: all.flatMap((s) => (at.has(s.piece) ? [{ piece: s.piece, of: nearest(at.get(s.piece)!) }] : [])), fresh };
}

/**
 * A Move's result (35e2): greyed while a body it moves is suppressed or
 * greyed (Q3); failed naming the first body that is deleted or not built;
 * else built, with no body of its own, and every body it moves replaced in
 * `done` by that body moved, so everything after it finds the body where
 * the Move put it. A body no longer there is left out and named in
 * `missing` (SL #506 item 4); with none left it fails.
 */
function moveBodies(item: MoveItem, byId: Map<string, ModelItem>, seen: ReadonlySet<string>, done: Record<string, ItemResult>, faults: ReadonlySet<ModelFault>, place: number): ItemResult {
  for (const id of dependsOn(item)) {
    const by = greyedBy(done[id], id);
    if (by !== null) return { status: "greyed", by };
  }
  // SL #506 item 4: a body no longer there (deleted, not built or used up) is left out and named in `missing`, the rest
  // moved; with none left the Move fails naming the first.
  const missing: string[] = [];
  let first: ItemResult | null = null;
  for (const id of item.bodies) {
    const r = done[id];
    const failed: ItemResult | null = r === undefined ? { status: "failed", cause: "deleted-input", input: id } : r.status !== "built" || r.body === undefined ? { status: "failed", cause: "failed-input", input: id } : null;
    if (failed === null) continue;
    first ??= failed;
    missing.push(id);
  }
  // Planted bug ("move-all-or-none"): one body missing fails the whole Move, as before #506, so the others drop back.
  if (first !== null && faults.has("move-all-or-none")) return first;
  const there = item.bodies.filter((id) => !missing.includes(id));
  // SL #583 item 2: the pieces it holds, and each piece not yet seen that came off a body it moves (split from it since
  // the Move was made: `takes`). A piece held that its item no longer makes is no failure while the Move moves a body it
  // would come off, which holds it again. A piece whose item was deleted or isn't built is missing like a body (SL #760
  // item 4: Design moves the rest with a warning).
  const pieces: string[] = [];
  const held = [...item.bodies, ...(item.pieces ?? [])];
  for (const key of item.pieces ?? []) {
    const c = makerOf(key);
    const r = done[c];
    const failed: ItemResult | null =
      r === undefined ? { status: "failed", cause: "deleted-input", input: c }
      : r.status !== "built" ? { status: "failed", cause: "failed-input", input: c }
      : bodyAt(done, key) !== undefined || wouldComeOff(byId.get(c), key).some((of) => held.includes(of) && bodyAt(done, of) !== undefined) ? null
      : { status: "failed", cause: "failed-input", input: c };
    if (failed === null) {
      if (bodyAt(done, key) !== undefined) pieces.push(key);
      continue;
    }
    first ??= failed;
    missing.push(c);
  }
  // SL #430, #760 item 1: taken whether or not the target is still there to move (an earlier Combine used it up).
  const takes = freshParts(held, seen, piecesNow(done)).map((s) => s.piece);
  pieces.push(...takes);
  // With nothing at all left to move, not even a piece taken, it fails naming the first missing.
  if (first !== null && there.length === 0 && pieces.length === 0) return first;
  // 35f1f2a: a Combine's result moves like any body (Design asks the kernel's body_move), each face carrying its own motion.
  // Planted bug ("combine-move-refused"): a Combine's result can't be moved, as before 35f1f2a.
  if (faults.has("combine-move-refused") && there.some((id) => (done[id] as { body: ModelBody }).body.combined)) return { status: "failed", cause: "error" };
  // Planted bug ("move-not-held"): the Move builds but its bodies stay where they were.
  if (!faults.has("move-not-held"))
    for (const id of there) {
      const r = done[id] as Extract<ItemResult, { status: "built" }>;
      done[id] = { ...r, body: movedForm(r.body!, moved(r.body!, item, faults), item, place) };
    }
  if (!faults.has("move-not-held"))
    for (const key of pieces) {
      const b = bodyAt(done, key)!;
      putAt(done, key, movedForm(b, moved(b, item, faults), item, place));
    }
  return { status: "built", ...(missing.length > 0 && { missing }), ...(takes.length > 0 && { takes }) };
}

/**
 * A Duplicate's result (35e2): greyed while its body's item is suppressed
 * or greyed (Q3); failed naming that item when it is deleted, not built,
 * or has no body (used up by a Combine); else its own body, the source as
 * it is here with every face and edge named by the Duplicate instead, so
 * its volume, areas, lengths and centroids are the source's. A Combine's
 * result (35f1f2c) is copied so too, each face keeping its role with the
 * feature it came from (and its curve) as its curve: a tool's
 * "face:feature-2/top" as "face:<dup>/top:feature-2"; a face of the
 * source's own item as a plain copy's, "face:<dup>/top", with the old
 * "face:<dup>/top:feature-1" held after it (SL #538 item 5; Design's
 * built-body.ts `copiedFaceName`, `copiedNames`).
 * What is done to the source after it never reaches it.
 */
function copyBody(item: DuplicateItem, seen: ReadonlySet<string>, done: Record<string, ItemResult>, faults: ReadonlySet<ModelFault>, place: number): ItemResult {
  const by = greyedBy(done[item.body], item.body);
  if (by !== null) return { status: "greyed", by };
  const r = done[item.body];
  if (r === undefined) return { status: "failed", cause: "deleted-input", input: item.body };
  if (r.status !== "built" || r.body === undefined) return { status: "failed", cause: "failed-input", input: item.body };
  const parts = partsNow(item, seen, done);
  const whole = copyOne(item, item.body, r.body, done, faults, place);
  if (whole.status !== "built" || parts.fresh.length + parts.here.length === 0) return whole;
  // Planted bug ("split-copied-in-half"): only the part keeping the body's id is copied, as before bug-reports #75 M2-6.
  if (faults.has("split-copied-in-half")) return whole;
  // Each part copied as a body of its own, off the copy of what it came off.
  const pieces: ModelBody[] = [];
  const numbers: { k: number; of: string }[] = [];
  for (const s of parts.here) {
    const copy = copyOne(item, makerOf(s.piece), bodyAt(done, s.piece)!, done, faults, place);
    if (copy.status !== "built" || copy.body === undefined) return copy;
    pieces.push(copy.body);
    numbers.push({ k: numberIn(copyRef(item, parts.all, s.piece)), of: copyRef(item, parts.all, s.of) });
  }
  return { ...whole, ...(pieces.length > 0 && { pieces, numbers }), ...(parts.fresh.length > 0 && { splits: parts.fresh }) };
}

/** One body `from`, of item `by`, copied by a Duplicate (`copyBody`). */
function copyOne(item: DuplicateItem, by: string, from: ModelBody, done: Record<string, ItemResult>, faults: ReadonlySet<ModelFault>, place: number): ItemResult {
  // Planted bug ("combine-copy-refused"): a Combine's result can't be copied, as before 35f1f2c.
  if (from.combined && faults.has("combine-copy-refused")) return { status: "failed", cause: "error" };
  // Planted bug ("duplicate-source-names"): the copy keeps its source's names.
  const owner = faults.has("duplicate-source-names") ? null : item.id;
  // Planted bug ("combine-copy-roles-merged"): a Combine's result's copy names each face by its role alone, as a plain copy's,
  // so two inputs' faces of one role (both cubes' tops) read the same.
  const keep = from.combined && owner !== null && !faults.has("combine-copy-roles-merged");
  // SL #538 item 5: a face of the source's own item (by) whose curve names no item is named as a plain copy's
  // ("face:<dup>/top"), so it keeps its name whether or not a Combine changed the source; the old name stays held after it.
  const own = (n: FaceName) => keep && n.feature === by && (n.curve === undefined || !Object.hasOwn(done, n.curve.split("~")[0]));
  const old = (n: FaceName): FaceName => ({
    ...n,
    feature: owner ?? n.feature,
    ...(keep ? { curve: n.curve === undefined ? n.feature : `${n.feature}~${n.curve}` } : {}),
    ...(n.tag ? { tag: n.tag.map(name) } : {}),
  });
  function name(n: FaceName): FaceName {
    return own(n) ? { ...n, feature: owner!, ...(n.tag ? { tag: n.tag.map(name) } : {}) } : old(n);
  }
  // Each name copied, then the old name of a renamed own face after it (built-body.ts `copiedNames`'s order).
  const names = (n: FaceName): FaceName[] => (own(n) ? [name(n), old(n)] : [name(n)]);
  const copy: ModelBody = {
    ...from,
    // A face two inputs' faces made keeps every name, each copied so (rule 4).
    faces: from.faces.map((f) => {
      const seen = new Set<string>();
      const [shown, ...rest] = [f.name, ...(f.also ?? [])].flatMap(names).filter((n) => !seen.has(faceKey({ ...n, tag: undefined })) && !!seen.add(faceKey({ ...n, tag: undefined })));
      const { alsoMotion: _, ...plain } = f;
      return { ...plain, name: shown, ...(rest.length > 0 ? { also: rest } : {}) };
    }),
    edges: from.edges.map((e) => ({ ...e, name: { ...e.name, feature: owner ?? e.name.feature, faces: [name(e.name.faces[0]), name(e.name.faces[1])] } })),
  };
  // Planted bug ("duplicate-no-body"): the Duplicate builds but makes no body, as a Move.
  if (faults.has("duplicate-no-body")) return { status: "built" };
  return { status: "built", body: copiedForm(from, copy, item.id, place) };
}

/**
 * A Combine's result (35f1d2; the rules: rebuild.ts `combineRun` in
 * Design, section 8 of docs/document-model.md): greyed while its target's
 * or tool's item is suppressed or greyed (Q3); failed naming the first of
 * them that is deleted, not built, or has no body (used up by an earlier
 * Combine); left out as unmodelled for a round body (curved Combine, 37 and 38), and
 * for whatever the naming model refuses (a result touching itself along
 * an edge or at a corner, nothing left, a sliver); else built, the
 * target's body replaced by the result in `done`, the tool's used up
 * unless kept, and the new pieces its own (`pieces`). All or none.
 */
function combineRun(item: CombineItem, seen: ReadonlySet<string>, done: Record<string, ItemResult>, faults: ReadonlySet<ModelFault>, place: number): ItemResult {
  for (const id of dependsOn(item)) {
    const by = greyedBy(done[id], id);
    if (by !== null) return { status: "greyed", by };
  }
  for (const id of [item.target, item.tool]) {
    const r = done[id];
    if (r === undefined) return { status: "failed", cause: "deleted-input", input: id };
    if (r.status !== "built" || r.body === undefined) return { status: "failed", cause: "failed-input", input: id };
  }
  const parts = partsNow(item, seen, done);
  // Planted bug ("split-combined-in-half"): only the part keeping a body's id is worked on, as before bug-reports #75 M2-6.
  const here = faults.has("split-combined-in-half") ? [] : parts.here;
  const targets = [item.target, ...partsIn(here, item.target).map((s) => s.piece)];
  const tools = [item.tool, ...partsIn(here, item.tool).map((s) => s.piece)];
  const useUp = () => tools.forEach((ref) => putAt(done, ref, null));
  // Planted bug ("combine-refusal-changes"): a refused Combine still uses its tool up.
  const refused = (): ItemResult => {
    if (faults.has("combine-refusal-changes") && !item.keep) useUp();
    return { status: "failed", cause: "error" };
  };
  const was = new Map([...targets, ...tools].map((ref) => [ref, bodyAt(done, ref)!]));
  // Curved Combine: a cylinder, circle or slot builds (kernel 0.33.88), and a sphere too (kernel 0.33.102: a ball with
  // a box, a rod on its axis or another ball), but the model has no exact boolean for a round face, so the sessions
  // leave such a Combine out (checked by hand in Design's combine-round and round-refusal tests).
  if ([...was.values()].some(isCurved)) throw new UnmodelledCombine(`${item.id} combines a round body the model has no exact boolean for`);
  if ([...was.values()].some((b) => !combinable(b) || !formOf(b))) throw new UnmodelledCombine(`${item.id} combines a flat body the model has no exact boolean for`);
  // Planted bug ("combine-face-moves-with-target"): every face of the result carried by the target's Moves.
  const targetMoves = faults.has("combine-face-moves-with-target");
  // A body in parts is worked on part by part, so the answer is the one the whole body would give: Join takes the
  // target's parts in with it; Cut takes every part of the tool out of each part of the target; Intersect keeps what each
  // part of the target shares with each part of the tool (the parts of one body never meet, so nor do these).
  const several = targets.length + tools.length > 2;
  const steps =
    item.operation === "join" ? [{ target: item.target, tools, joined: targets.slice(1), again: false }]
    : item.operation === "cut" ? targets.map((target) => ({ target, tools, joined: [] as string[], again: false }))
    : targets.flatMap((target) => tools.map((tool, i) => ({ target, tools: [tool], joined: [] as string[], again: i > 0 })));
  const left = new Map<string, ModelBody>();
  let made: { body: ModelBody; of: string }[] = [];
  for (const [i, s] of steps.entries()) {
    const c = combineBodies(was.get(s.target)!, s.tools.map((t) => was.get(t)!), several ? { ...item, keep: true } : item, place, targetMoves, { step: i + 1, parts: s.joined.map((p) => was.get(p)!), again: s.again });
    // Nothing left of one part is no refusal while another part is left (below).
    if ("failed" in c && c.nothing && several) continue;
    if ("failed" in c) return refused();
    if (s.again) made.push({ body: c.target, of: s.target });
    else left.set(s.target, c.target);
    s.joined.forEach((p, k) => c.parts[k] !== null && left.set(p, c.parts[k]!));
    made.push(...c.pieces.map((body) => ({ body, of: s.target })));
  }
  // A part with nothing left where it was, but something of it made elsewhere, is that; with nothing at all it is gone,
  // and what came off it came off what it came off. Then the body itself is the first of its parts left.
  const cameOff = new Map(here.map((s) => [s.piece, s.of]));
  const rename: [string, string][] = [];
  if (item.operation !== "join")
    for (const ref of [...targets.slice(1), item.target]) {
      if (left.has(ref)) continue;
      const part = ref === item.target ? targets.slice(1).find((p) => left.has(p)) : undefined;
      const from = part === undefined ? made.find((m) => m.of === ref) : undefined;
      if (part !== undefined) {
        left.set(ref, left.get(part)!);
        left.delete(part);
        rename.push([part, ref]);
      } else if (from !== undefined) {
        left.set(ref, from.body);
        made = made.filter((m) => m !== from);
      } else if (ref === item.target) return refused();
      else rename.push([ref, cameOff.get(ref)!]);
    }
  for (const [gone, onto] of rename) {
    made = made.map((m) => (m.of === gone ? { ...m, of: onto } : m));
    for (const [id, r] of Object.entries(done)) if (r.status === "built" && r.numbers?.some((n) => n.of === gone)) done[id] = { ...r, numbers: r.numbers.map((n) => (n.of === gone && pieceKey(id, n.k) !== onto ? { ...n, of: onto } : n)) };
  }
  // Planted bug ("combine-not-held"): the target's row keeps its body as it was.
  if (!faults.has("combine-not-held")) for (const ref of targets) putAt(done, ref, left.get(ref) ?? null);
  // Planted bug ("combine-tool-kept"): a tool is never used up.
  if (!item.keep && !faults.has("combine-tool-kept")) useUp();
  // Planted bug ("combine-pieces-dropped"): pieces apart from the target are left out.
  return {
    status: "built",
    ...(made.length > 0 && !faults.has("combine-pieces-dropped") && { pieces: made.map((m) => m.body), numbers: made.map((m, i) => ({ k: i + 1, of: m.of })) }),
    ...(parts.fresh.length > 0 && { splits: parts.fresh }),
  };
}

/**
 * A body moved as a Move moves it: each point turned `turnZ` degrees
 * counter-clockwise (seen from above) about the upright line through the
 * pivot, then shifted. A turn about Z keeps every face's facing up or down,
 * so tops stay tops (26e's face sketches); volumes, areas and lengths stay.
 */
function moved(body: ModelBody, m: MoveItem, faults: ReadonlySet<ModelFault>): ModelBody {
  const a = (m.turnZ * Math.PI) / 180;
  const [c, s] = [Math.cos(a), Math.sin(a)];
  const [px, py] = m.pivot;
  const turn = (p: Vec3): Vec3 => [px + c * (p[0] - px) - s * (p[1] - py), py + s * (p[0] - px) + c * (p[1] - py), p[2]];
  const shift = (p: Vec3): Vec3 => [p[0] + m.shift[0], p[1] + m.shift[1], p[2] + m.shift[2]];
  // Planted bug ("move-shift-then-turn"): shifted first, then turned about the pivot.
  const at = (p: Vec3): Vec3 => (faults.has("move-shift-then-turn") ? turn(shift(p)) : shift(turn(p)));
  // 35e2h: its motion so far followed by this one: R(m)(R(a) p + t) + … turns by a + m and takes t where `at` takes the point t.
  const then = (motion: Motion2 | undefined): Motion2 => {
    const was = motion ?? { a: 0, t: [0, 0] };
    const t = at([was.t[0], was.t[1], 0]);
    return { a: was.a + a, t: [t[0], t[1]] };
  };
  const edges = body.edges.map((e) => ({ ...e, centroid: at(e.centroid) }));
  // 35f1f2a: a combined body's faces each carry the motion of the body they came from (35f1e2), each followed by this one.
  // Planted bug ("combine-move-frames-kept"): a combined body's faces keep the motions they had, as if never moved.
  const thenAlso = (m: ModelFace["alsoMotion"]) => (m === undefined ? {} : { alsoMotion: Object.fromEntries(Object.entries(m).map(([k, v]) => [k, { motion: then(v.motion) }])) });
  if (body.combined) return sameKind(body, { ...body, faces: body.faces.map((f) => ({ ...f, centroid: at(f.centroid), ...(faults.has("combine-move-frames-kept") ? {} : { motion: then(f.motion), ...thenAlso(f.alsoMotion) }) })), edges });
  return sameKind(body, { volume: body.volume, faces: body.faces.map((f) => ({ ...f, centroid: at(f.centroid) })), edges, motion: then(body.motion) });
}

/** What the kernel is asked to do for a Move, as Design asks it (move.ts `moveMotions`): the turn when there is one, then the shift when there is one. */
const motionsOf = (m: MoveItem): unknown[] => [
  ...(m.turnZ !== 0 ? [["turn", m.pivot[0], m.pivot[1], m.turnZ]] : []),
  ...(m.shift.some((x) => x !== 0) ? [["move", ...m.shift]] : []),
];

/**
 * The body of an extrude of a sketch on a face (26e), built as if on XY,
 * moved where the sketch lies: turned and shifted along the face as `turn`
 * says (35e2h), then up by `z`. Every face's and edge's centroid moves;
 * volumes, areas and lengths stay.
 */
function lifted(body: ModelBody, z: number | undefined, turn?: Turn, faults: ReadonlySet<ModelFault> = new Set()): ModelBody {
  if (z === undefined) return body;
  // SL #759 item 4 (Design's BuiltBody `base`): an extrude of a face sketch carried along its face starts its own motion
  // from the sketch's, so a sketch on its end cap follows whatever carries the sketch it was made from. Planted bug
  // ("extrude-base-dropped"): the extrude starts unmoved, so a sketch on it stays behind.
  const motion: Motion2 | undefined = turn === undefined || faults.has("extrude-base-dropped") ? undefined : { a: Math.atan2(turn.x[1], turn.x[0]), t: [turn.at[0], turn.at[1]] };
  const [c, s] = turn?.x ?? [1, 0];
  const [ox, oy] = turn?.at ?? [0, 0];
  const up = (p: Vec3): Vec3 => (turn ? [ox + c * p[0] - s * p[1], oy + s * p[0] + c * p[1], p[2] + z] : [p[0], p[1], p[2] + z]);
  return sameKind(body, { volume: body.volume, faces: body.faces.map((f) => ({ ...f, centroid: up(f.centroid) })), edges: body.edges.map((e) => ({ ...e, centroid: up(e.centroid) })), ...(motion && { motion }) });
}

/**
 * A sketch's result. On XY, built. On a face (26e): greyed while its
 * face's feature is suppressed or greyed (Q3); else at the height of the
 * face its name finds on that feature's body; else held at its last height
 * (or where it was drawn, when it holds none) with "plane-lost".
 */
function placeSketch(item: SketchItem, done: Record<string, ItemResult>, faults: ReadonlySet<ModelFault>): ItemResult {
  if (item.on === undefined) return { status: "built" };
  const on = done[item.on.feature];
  const by = greyedBy(on, item.on.feature);
  // Planted bug ("greyed-warns"): a sketch on a suppressed feature says its plane is lost instead of being greyed.
  if (by !== null && !faults.has("greyed-warns")) return { status: "greyed", by };
  // 35f1d2: its face found by name on every body built so far (rule 3; one face before any Combine, on its feature's
  // own body), from the origin it was drawn with: the face plane's nearest point to the world's, over the origin.
  const bodies = bodiesNow(done);
  const ref: FaceName = onFaceName(item.on);
  // SL #430 (Design's rule from SL #707, rebuild.ts `originOn`): judged on each face by the middle of the sketch's own
  // points (the frame's origin, over the world's, when it has none), carried by that face's Moves since it was drawn.
  const middle = sketchMiddle(item);
  const origin = (b: ModelBody, f: ModelFace): Vec3 => {
    const t = turnSince(faceMotion(b, f, ref), item.on!.motion);
    const p = t === undefined ? middle : ([t.at[0] + t.x[0] * middle[0] - t.x[1] * middle[1], t.at[1] + t.x[1] * middle[0] + t.x[0] * middle[1]] as const);
    // The face lies level (every face the sessions draw on looks up), so the point is at the face's height now.
    return [p[0], p[1], f.centroid[2]];
  };
  const found = findFace(bodies, ref, origin, { firstPiece: faults.has("combine-first-piece") });
  if (found !== null && "body" in found) {
    const body = bodies[found.body];
    // 35e2h: carried along the face by what its body's Moves did since it was drawn. Planted bug ("sketch-not-carried"): only its height follows.
    // SL #430 (Design's rule from SL #707): on a face merged from level faces, by the Moves of the input face its name names.
    const turn = faults.has("sketch-not-carried") ? undefined : turnSince(faceMotion(body, body.faces[found.face], ref), item.on.motion);
    // It looks the way its face looks now (bug-reports #75, Design data version 38; naming-model.ts rule 2): up as it was
    // drawn, but down on a face a Combine turned to look down (a cut's roof carrying a tool's top, seed 137 on the next
    // kernel). Its x and y run where they ran, so it is carried along the face just the same. (Before version 38 it kept
    // the side it was drawn on, up.)
    const down = body.faces[found.face].down === true;
    return { status: "built", lift: body.faces[found.face].centroid[2], ...(turn && { turn }), ...(down && { down: true as const }), ...(found.split && { plane: "plane-split" as const }) };
  }
  const held = item.on.held === undefined ? undefined : item.on.heldTurn;
  return { status: "built", lift: item.on.held ?? item.on.drawn, ...(held && { turn: held }), ...(item.on.looks && { down: true as const }), plane: found === null ? "plane-lost" : "plane-ambiguous" };
}

/**
 * Where a face sketch lies along its face (35e2h) when its body has moved
 * by `now` and had moved by `drawn` when it was drawn: the motion since,
 * now after drawn undone, turns by now.a − drawn.a and takes the world's
 * origin to now.t − R(that) drawn.t. Left out when that is no motion.
 */
/**
 * The middle of a sketch's own points (face-sketch.ts `sketchMiddle`: the
 * box round them), in its face's coordinates, which read as the world's
 * (x, y): the points of the curves still there (a polygon's side k from
 * corner k to corner k + 1; a slot's bottom, right arc with its centre,
 * top, left arc with its centre; a circle's centre), the origin with none.
 */
export function sketchMiddle(item: Extract<ModelItem, { kind: "sketch" }>): readonly [number, number] {
  const s = item.shape;
  const points: (readonly number[])[] = [];
  item.curves.forEach((c, k) => {
    if (c === null) return;
    if (s.kind === "circle") points.push(s.centre);
    else if (s.kind === "polygon") points.push(s.corners[k], s.corners[(k + 1) % s.corners.length]);
    else {
      const [x, y] = s.at;
      const [l, r] = [s.length, s.radius];
      const a = [x, y - r], b = [x + l, y - r], t1 = [x + l, y + r], t2 = [x, y + r];
      points.push(...[[a, b], [b, t1, [x + l, y]], [t1, t2], [t2, a, [x, y]]][k]);
    }
  });
  if (points.length === 0) return [0, 0];
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
}

function turnSince(now: Motion2 | undefined, drawn: Motion2 | undefined): Turn | undefined {
  const n = now ?? { a: 0, t: [0, 0] };
  const d = drawn ?? { a: 0, t: [0, 0] };
  const a = n.a - d.a;
  const [c, s] = [Math.cos(a), Math.sin(a)];
  const at: [number, number] = [n.t[0] - (c * d.t[0] - s * d.t[1]), n.t[1] - (s * d.t[0] + c * d.t[1])];
  return a === 0 && at[0] === 0 && at[1] === 0 ? undefined : { x: [c, s], at };
}

/**
 * The owner's rule, after an edit from `before` to `doc`: an extrude whose
 * sketch is lost now (gone, or no outline; suppression and the marker
 * don't count) keeps the sketch as it was in `before`, if it made an
 * outline there and the extrude has no kept shape yet; an extrude whose
 * sketch makes an outline forgets its kept shape.
 */
function settle(before: ModelDoc, doc: ModelDoc, faults: ReadonlySet<ModelFault>): void {
  const sketchIn = (d: ModelDoc, id: string) => d.items.find((i): i is SketchItem => i.id === id && i.kind === "sketch");
  // Where each face sketch lay in `before` with nothing suppressed and no marker (26e).
  let was: Rebuild | undefined;
  const liftBefore = (id: string) => {
    was ??= rebuild(opened(before), faults);
    const r = was.results[id];
    return r?.status === "built" && r.lift !== undefined ? { lift: r.lift, ...(r.turn && { turn: r.turn }), ...(r.down && { down: r.down }) } : undefined;
  };
  for (const item of doc.items) {
    if (item.kind !== "extrude") continue;
    const now = sketchIn(doc, item.sketch);
    if (now !== undefined && outlineProblem(now) === null) {
      if (!faults.has("kept-not-forgotten")) delete item.kept;
      continue;
    }
    const sketch = sketchIn(before, item.sketch);
    if (item.kept !== undefined || sketch === undefined || outlineProblem(sketch) !== null || faults.has("lost-sketch-fails")) continue;
    const lift = sketch.on ? liftBefore(sketch.id) : undefined;
    item.kept = { shape: JSON.parse(JSON.stringify(sketch.shape)), curves: [...(sketch.curves as string[])], ...(lift === undefined ? {} : lift) };
  }
  // A face sketch whose face is gone (with nothing suppressed and no marker) holds the height it had in `before`, if it
  // holds none yet; one whose face is there forgets it (the naming model's `settle`).
  if (!doc.items.some((i) => i.kind === "sketch" && i.on)) return;
  const now = rebuild(opened(doc), faults);
  for (const item of doc.items) {
    if (item.kind !== "sketch" || item.on === undefined) continue;
    const r = now.results[item.id];
    // A sketch that went to a piece of its split face (35f1d2) is placed, not held.
    if (r?.status !== "built" || r.plane === undefined || r.plane === "plane-split") {
      delete item.on.held;
      delete item.on.heldTurn;
    }
    // Planted bug ("lost-plane-not-held"): nothing is held, so a lost sketch goes back to where it was drawn.
    else if (item.on.held === undefined && !faults.has("lost-plane-not-held")) {
      const lift = liftBefore(item.id);
      if (lift !== undefined) {
        item.on.held = lift.lift;
        if (lift.turn) item.on.heldTurn = lift.turn;
        lookNow(item.on, lift.down);
      }
    }
  }
}

/** `on` remembers the way its face looks: down, or up. */
function lookNow(on: OnFace, down: true | undefined): void {
  if (down) on.looks = "down";
  else delete on.looks;
}

/**
 * Each face sketch of `doc` that holds no place remembers the way its face looks where rebuild `r` finds it (Design data
 * version 38: the sketch turns round with its face); one whose face `r` does not find keeps what it remembers.
 */
function lookOn(doc: ModelDoc, r: Rebuild): void {
  for (const item of doc.items) {
    const now = r.results[item.id];
    if (item.kind === "sketch" && item.on !== undefined && item.on.held === undefined && now?.status === "built" && (now.plane === undefined || now.plane === "plane-split")) lookNow(item.on, now.down);
  }
}

/** The document with nothing suppressed and no marker: where everything would be, which is what a face sketch holds when its face goes. */
function opened(doc: ModelDoc): ModelDoc {
  const d = clone(doc);
  for (const i of d.items) i.suppressed = false;
  d.marker = null;
  return d;
}

/**
 * What each built body is made from (step 24e), for checking that a
 * rebuild builds only what changed. `spec`: everything the body is built
 * from, its item's id left out (two presets of one size, or two extrudes of
 * one sketch by one distance, are one build): a preset's kind and sizes, an
 * extrude's distance and the shape it is built from (its sketch's, or its
 * kept shape while the sketch is lost) with that shape's curve ids, which
 * decide its side names. `shape`: the solid alone, the polygon's corners
 * sorted, so the same solid drawn from another corner or with other curve
 * ids has the same one. A body cache keyed by what it builds from must
 * build at least the bodies whose `shape` the last rebuild didn't hold and
 * at most those whose `spec` it didn't.
 */
export function bodyKeys(doc: ModelDoc, r: Rebuild): Map<string, { spec: string; shape: string }> {
  const out = new Map<string, { spec: string; shape: string }>();
  const byId = new Map(doc.items.map((i) => [i.id, i]));
  const solid = (s: ModelShape) =>
    JSON.stringify(s.kind === "polygon" ? { kind: s.kind, corners: [...s.corners].map((c) => [...c]).sort((a, b) => a[0] - b[0] || a[1] - b[1]) } : s);
  // 35e2: each body as it is so far, its own key and the Moves' motions since, all in one list as Design asks the kernel.
  const chain = new Map<string, { spec: string; shape: string; motions: unknown[] }>();
  const usedUp = new Set(doc.items.flatMap((i) => (i.kind === "combine" && !i.keep && r.results[i.id]?.status === "built" ? [i.tool] : [])));
  for (const id of r.order) {
    const res = r.results[id];
    const item = byId.get(id);
    if (item?.kind === "combine") {
      // 35f1d2: Design builds a body only for a tool equal to its target (rebuild.ts `combineRun`: two equal bodies in one
      // place are the kernel's two, its own copy of the shape); the result is the kernel's boolean, never a build. Asked
      // of the kernel (built, or refused in its words), the inputs' chains end: the target is the result, a used-up tool gone.
      if (res.status === "built" || (res.status === "failed" && res.cause === "error")) {
        const [t, u] = [chain.get(item.target), chain.get(item.tool)];
        if (t !== undefined && u !== undefined && t.spec === u.spec && JSON.stringify(t.motions) === JSON.stringify(u.motions))
          out.set(`${id}:copy`, { spec: JSON.stringify(["copy", t.spec, t.motions]), shape: JSON.stringify(["copy", t.shape, t.motions]) });
      }
      if (res.status === "built") {
        chain.delete(item.target);
        if (!item.keep) chain.delete(item.tool);
      }
      continue;
    }
    if (item?.kind === "duplicate") {
      // 35e2: a copy is no build of its own, the source's kernel body as it is here (rebuild.ts `copyBody`), its own from then on.
      const from = chain.get(item.body);
      if (res.status === "built" && from !== undefined) chain.set(id, from);
      continue;
    }
    if (item?.kind === "move" && res.status === "built") {
      // Each body it moves is built moved, under a key of its own; the body before is still held by the Move.
      for (const b of item.bodies) {
        const was = chain.get(b);
        const add = motionsOf(item);
        if (was === undefined || add.length === 0) continue;
        const now = { ...was, motions: [...was.motions, ...add] };
        chain.set(b, now);
        out.set(`${id}:${b}`, { spec: JSON.stringify(["moved", now.spec, now.motions]), shape: JSON.stringify(["moved", now.shape, now.motions]) });
      }
      continue;
    }
    // A tool a Combine used up was still built (35f1d2): its row shows no body, but the kernel holds it for the Combine.
    if (res.status !== "built" || (res.body === undefined && !usedUp.has(id)) || item === undefined) continue;
    if (item.kind === "extrude") {
      const from = res.warning ? item.kept : (byId.get(item.sketch) as SketchItem | undefined);
      if (from === undefined) throw new Error(`harness: ${id} is built from nothing`);
      // Where it is built (26e): its kept shape's height, or its sketch's now; null on XY.
      const sketch = r.results[item.sketch];
      // 35e2h: and where along the face, when its sketch has been carried.
      const lifted = res.warning ? item.kept?.lift : sketch?.status === "built" ? sketch.lift : undefined;
      const turn = res.warning ? item.kept?.turn : sketch?.status === "built" ? sketch.turn : undefined;
      const lift = lifted === undefined ? null : turn ? [lifted, turn.x, turn.at] : lifted;
      // The solid alone: a turn since drawn that is none but for rounding (two Moves' motions composed and taken apart
      // again) puts it where no turn does, so it is the same shape (SL #404).
      const place = lifted === undefined ? null : turn && !noTurn(turn) ? [lifted, turn.x, turn.at] : lifted;
      out.set(id, {
        spec: JSON.stringify(["extrude", from.shape, from.curves, item.distance, lift]),
        shape: JSON.stringify(["extrude", solid(from.shape), item.distance, place]),
      });
    } else if (item.kind !== "sketch") {
      const { id: _, suppressed: __, ...sizes } = item;
      out.set(id, { spec: JSON.stringify(sizes), shape: JSON.stringify(sizes) });
    }
    const k = out.get(id);
    if (k !== undefined) chain.set(id, { ...k, motions: [] });
  }
  return out;
}

/** How far from none a face sketch's turn since drawn may be and still be none in `bodyKeys`' shapes (mm, and cos/sin): rounding only, far below the kernel's 10 nm. */
export const NO_TURN = 1e-9;

/** Whether `t` turns and shifts by no more than rounding (`NO_TURN`): x along (1, 0), the origin kept. */
export const noTurn = (t: Turn): boolean =>
  Math.abs(t.x[0] - 1) <= NO_TURN && Math.abs(t.x[1]) <= NO_TURN && Math.abs(t.at[0]) <= NO_TURN && Math.abs(t.at[1]) <= NO_TURN;

/** The fewest and the most bodies a cache holding `before`'s bodies must build to give `after` (see `bodyKeys`). */
export function buildBounds(before: Iterable<{ spec: string; shape: string }>, after: Iterable<{ spec: string; shape: string }>): { least: number; most: number } {
  const had = [...before];
  const now = [...after];
  const fresh = (k: "spec" | "shape") => new Set(now.map((x) => x[k]).filter((x) => !had.some((h) => h[k] === x))).size;
  return { least: fresh("shape"), most: fresh("spec") };
}

// ---------------------------------------------------------------- edits

const clone = (d: ModelDoc): ModelDoc => JSON.parse(JSON.stringify(d));
const snapshot = (d: ModelDoc) => JSON.stringify(d);

/** The index new items go in at: just after the marker, or at the end. */
export function insertAt(doc: ModelDoc): number {
  if (doc.marker === null) return doc.items.length;
  if (doc.marker === "start") return 0;
  return doc.items.findIndex((i) => i.id === doc.marker) + 1;
}

/** The sizes an item has that a typed value can change. */
export function sizeKeys(item: ModelItem): SizeKey[] {
  switch (item.kind) {
    case "extrude":
      return ["distance"];
    case "box":
      return ["width", "depth", "height"];
    case "cylinder":
      return ["diameter", "height"];
    case "sphere":
      return ["diameter"];
    case "move":
    case "combine":
    case "duplicate":
      return [];
    case "sketch":
      return item.shape.kind === "circle" ? ["radius"] : item.shape.kind === "slot" ? ["length", "radius"] : [];
  }
}

/**
 * The model's state and its undo history (two stacks of whole-document
 * snapshots, the rule of docs/document-model.md section 4: every edit that
 * changes the document is one step; one that changes nothing records
 * nothing and keeps the redo).
 */
export interface TimelineModel {
  doc: ModelDoc;
  undo: string[];
  redo: string[];
  faults: ReadonlySet<ModelFault>;
}

export const createModel = (faults: Iterable<ModelFault> = []): TimelineModel => ({ doc: emptyDoc(), undo: [], redo: [], faults: new Set(faults) });

function newId(doc: ModelDoc, prefix: string, faults: ReadonlySet<ModelFault>): string {
  if (faults.has("reuse-ids")) {
    // Planted bug: "the largest id + 1" instead of the counter.
    const used = doc.items.flatMap((i) => [i.id, ...(i.kind === "sketch" ? i.curves.filter((c): c is string => c !== null) : [])]);
    const n = Math.max(0, ...used.map((u) => Number(u.split("-")[1]))) + 1;
    doc.nextId = Math.max(doc.nextId, n + 1);
    return `${prefix}-${n}`;
  }
  return `${prefix}-${doc.nextId++}`;
}

/** Applies one edit to the model, recording an undo step when it changed the document. */
export function applyOp(m: TimelineModel, op: ConcreteOp): Applied {
  if (op.op === "undo" || op.op === "redo") {
    const [from, to] = op.op === "undo" ? [m.undo, m.redo] : [m.redo, m.undo];
    const back = from.pop();
    if (back === undefined) return { kind: "unchanged" };
    to.push(snapshot(m.doc));
    m.doc = JSON.parse(back);
    return { kind: "done", ids: [] };
  }
  const before = snapshot(m.doc);
  const doc = clone(m.doc);
  const r = edit(doc, op, m.faults);
  if (r.kind === "refused") return r;
  settle(m.doc, doc, m.faults);
  if (snapshot(doc) === before) return { kind: "unchanged" };
  m.undo.push(before);
  if (!m.faults.has("keep-redo")) m.redo = [];
  m.doc = doc;
  return r;
}

function find(doc: ModelDoc, id: string): ModelItem {
  const item = doc.items.find((i) => i.id === id);
  if (item === undefined) throw new Error(`no item ${id}`);
  return item;
}

function sketchOf(doc: ModelDoc, id: string): SketchItem {
  const item = find(doc, id);
  if (item.kind !== "sketch") throw new Error(`${id} is not a sketch`);
  return item;
}

function insert(doc: ModelDoc, item: ModelItem) {
  doc.items.splice(insertAt(doc), 0, item);
  if (doc.marker !== null) doc.marker = item.id;
}

function edit(doc: ModelDoc, op: Exclude<ConcreteOp, { op: "undo" | "redo" }>, faults: ReadonlySet<ModelFault>): Applied {
  switch (op.op) {
    case "add-sketch": {
      const item: SketchItem = { id: newId(doc, "item", faults), kind: "sketch", shape: JSON.parse(JSON.stringify(op.shape)), curves: [], suppressed: false };
      insert(doc, item);
      for (let k = 0; k < curveCount(op.shape); k++) item.curves.push(newId(doc, "curve", faults));
      return { kind: "done", ids: [item.id, ...(item.curves as string[])] };
    }
    case "add-face-sketch": {
      // Drawn at the face's height now (the session only picks a face a built body has, before where it goes in): found
      // by its full name, its tag too (35f1d2: a piece of a face split, on whichever body holds it).
      const holder = bodiesNow(rebuild(doc, faults).results).find((b) => b.faces.some((f) => faceKey(f.name) === faceKey(op.face)));
      const face = holder?.faces.find((f) => faceKey(f.name) === faceKey(op.face));
      if (face === undefined || (op.face.role !== "top" && op.face.role !== "end")) throw new Error(`no flat face ${faceKey(op.face)} to sketch on`);
      // 35e2h: with where its body's Moves had put it, as the app's pick records it.
      const motion = holder && face ? faceMotion(holder, face) : undefined;
      const on: OnFace = {
        feature: op.face.feature,
        role: op.face.role,
        ...(op.face.curve !== undefined && { curve: op.face.curve }),
        ...(op.face.tag && { tag: op.face.tag.map((n) => ({ ...n })) }),
        drawn: face.centroid[2],
        ...(motion && { motion: { a: motion.a, t: [...motion.t] as [number, number] } }),
      };
      const item: SketchItem = { id: newId(doc, "item", faults), kind: "sketch", shape: JSON.parse(JSON.stringify(op.shape)), curves: [], suppressed: false, on };
      insert(doc, item);
      for (let k = 0; k < curveCount(op.shape); k++) item.curves.push(newId(doc, "curve", faults));
      return { kind: "done", ids: [item.id, ...(item.curves as string[])] };
    }
    case "add-extrude": {
      const id = newId(doc, "item", faults);
      insert(doc, { id, kind: "extrude", sketch: op.sketch, distance: op.distance, suppressed: false });
      return { kind: "done", ids: [id] };
    }
    case "add-preset": {
      const id = newId(doc, "item", faults);
      const [a, b, c] = op.sizes;
      const item: ModelItem =
        op.kind === "box"
          ? { id, kind: "box", width: a, depth: b, height: c, suppressed: false }
          : op.kind === "cylinder"
            ? { id, kind: "cylinder", diameter: a, height: b, suppressed: false }
            : { id, kind: "sphere", diameter: a, centreZ: a / 2, suppressed: false };
      insert(doc, item);
      return { kind: "done", ids: [id] };
    }
    case "set-size": {
      const item = find(doc, op.item);
      if (!sizeKeys(item).includes(op.key)) throw new Error(`${op.item} has no ${op.key}`);
      if (item.kind === "sketch") (item.shape as Record<string, unknown>)[op.key] = op.value;
      else (item as Record<string, unknown>)[op.key] = op.value;
      // Planted bug: a distance typed for one extrude lands on the first one too.
      const first = doc.items.find((i) => i.kind === "extrude");
      if (faults.has("edit-leaks") && item.kind === "extrude" && first?.kind === "extrude") first.distance = op.value;
      return { kind: "done", ids: [] };
    }
    case "move-corner": {
      const s = sketchOf(doc, op.sketch);
      if (s.shape.kind !== "polygon") throw new Error(`${op.sketch} has no corners`);
      s.shape.corners[op.corner] = op.to;
      return { kind: "done", ids: [] };
    }
    case "delete-curve": {
      const s = sketchOf(doc, op.sketch);
      const k = s.curves.indexOf(op.curve);
      if (k < 0) throw new Error(`${op.sketch} has no curve ${op.curve}`);
      s.curves[k] = null;
      return { kind: "done", ids: [] };
    }
    case "redraw-curve": {
      const s = sketchOf(doc, op.sketch);
      if (s.curves[op.index] !== null) throw new Error(`${op.sketch} curve ${op.index} is not deleted`);
      const id = newId(doc, "curve", faults);
      s.curves[op.index] = id;
      return { kind: "done", ids: [id] };
    }
    case "delete-item": {
      const k = doc.items.findIndex((i) => i.id === op.item);
      if (k < 0) throw new Error(`no item ${op.item}`);
      if (doc.marker === op.item) doc.marker = k === 0 ? "start" : doc.items[k - 1].id;
      doc.items.splice(k, 1);
      // Planted bug: the items that used it vanish with it, silently.
      if (faults.has("cascade-delete")) doc.items = doc.items.filter((i) => !dependsOn(i).includes(op.item));
      return { kind: "done", ids: [] };
    }
    case "reorder": {
      const k = doc.items.findIndex((i) => i.id === op.item);
      const [item] = doc.items.splice(k, 1);
      // The marker stays in its gap (hunt2 C3): moved off the item dragged, onto the one before it, or the start.
      const marker = doc.marker === op.item ? (k === 0 ? "start" : doc.items[k - 1].id) : doc.marker;
      doc.items.splice(op.to, 0, item);
      if (!faults.has("reorder-past-dependency")) {
        const at = (id: string) => doc.items.findIndex((i) => i.id === id);
        // Planted bug ("face-sketch-unbound"): a sketch on a face isn't held to its face's feature (answer 7).
        const deps = (i: ModelItem) => (faults.has("face-sketch-unbound") && i.kind === "sketch" ? [] : dependsOn(i));
        if (deps(item).some((d) => at(d) > op.to)) return { kind: "refused", cause: "before-dependency" };
        if (doc.items.some((i, j) => j < op.to && deps(i).includes(item.id))) return { kind: "refused", cause: "after-dependent" };
        const before = [...doc.items];
        before.splice(op.to, 1);
        before.splice(k, 0, item);
        // SL #760 item 2: nor the maker of the other body a Combine's Join joins with its own: the joined body is the
        // one made first, which a later split's "Body 1" follows, so the swap would quietly make it the other piece.
        const swapped = (other: string) => before.findIndex((i) => i.id === other) < k !== at(other) < op.to;
        if (doc.items.some((i) => i.kind === "combine" && i.operation === "join" && i.target !== i.tool && ((i.target === item.id && swapped(i.tool)) || (i.tool === item.id && swapped(i.target))))) return { kind: "refused", cause: "join-order" };
        // SL #506 item 1: an item never passes one that placed or changed a body it works on (a Move's bodies, a
        // Combine's target and its tool unless kept), nor one working on a body it placed or changed, as they stood.
        if (!faults.has("reorder-past-shaper")) {
          const uses = (i: ModelItem) => (i.kind === "move" ? i.bodies : i.kind === "combine" ? [i.target, i.tool] : i.kind === "duplicate" ? [i.body] : []);
          const changes = (i: ModelItem) => (i.kind === "move" ? i.bodies : i.kind === "combine" ? (i.keep ? [i.target] : [i.target, i.tool]) : []);
          const shapes = (a: ModelItem, b: ModelItem) => before.indexOf(a) < before.indexOf(b) && uses(b).some((x) => changes(a).includes(x));
          if (before.some((a) => shapes(a, item) && at(a.id) > op.to)) return { kind: "refused", cause: "before-dependency" };
          if (before.some((b) => shapes(item, b) && at(b.id) < op.to)) return { kind: "refused", cause: "after-dependent" };
          // SL #676 item 1: and the other way round, an item working on a body never passes a later one changing it.
          if (!faults.has("reorder-past-reader")) {
            const reads = (a: ModelItem, b: ModelItem) => before.indexOf(a) < before.indexOf(b) && uses(a).some((x) => changes(b).includes(x));
            if (before.some((a) => reads(a, item) && at(a.id) > op.to)) return { kind: "refused", cause: "before-dependency" };
            if (before.some((b) => reads(item, b) && at(b.id) < op.to)) return { kind: "refused", cause: "after-dependent" };
          }
          // SL #676 item 3: nor a sketch on a face past an item changing the body its face is on (its feature's, then each
          // Combine's target that took one of those in before it, and that Combine's pieces), nor that item past it.
          if (!faults.has("reorder-past-face-body")) {
            const holders = (s: ModelItem): Set<string> => {
              const held = new Set<string>();
              if (s.kind !== "sketch" || s.on === undefined) return held;
              held.add(s.on.feature);
              for (const c of before.slice(0, before.indexOf(s))) {
                if (c.kind === "combine" && (held.has(c.target) || held.has(c.tool))) held.add(c.target).add(c.id);
              }
              return held;
            };
            const moved = (i: ModelItem) => (i.kind === "move" ? [...i.bodies, ...(i.pieces ?? []).map((p) => p.slice(0, p.lastIndexOf("#")))] : changes(i));
            const onBody = (s: ModelItem, x: ModelItem) => {
              const held = holders(s);
              return moved(x).some((b) => held.has(b));
            };
            const k0 = before.indexOf(item);
            const passed = op.to < k0 ? before.slice(op.to, k0) : before.slice(k0 + 1, op.to + 1);
            if (passed.some((x) => onBody(item, x) || onBody(x, item))) return { kind: "refused", cause: op.to < k0 ? "before-dependency" : "after-dependent" };
          }
        }
      }
      if (k !== op.to) doc.marker = marker;
      return { kind: "done", ids: [] };
    }
    case "suppress":
      find(doc, op.item).suppressed = op.on;
      return { kind: "done", ids: [] };
    case "marker":
      doc.marker = op.at;
      return { kind: "done", ids: [] };
    case "add-move": {
      const id = newId(doc, "item", faults);
      insert(doc, { id, kind: "move", bodies: [...op.bodies], shift: [...op.shift], turnZ: op.turnZ, pivot: [...op.pivot], suppressed: false });
      return { kind: "done", ids: [id] };
    }
    case "set-move": {
      const item = find(doc, op.item);
      if (item.kind !== "move") throw new Error(`${op.item} is not a move`);
      [item.shift, item.turnZ, item.pivot] = [[...op.shift], op.turnZ, [...op.pivot]];
      // 35e2i: the bodies it moves changed when given. Planted bug ("move-bodies-kept"): an edit keeps the old ones.
      if (op.bodies && !faults.has("move-bodies-kept")) {
        item.bodies = [...op.bodies];
        delete item.pieces;
      }
      return { kind: "done", ids: [] };
    }
    case "add-combine": {
      // SL #676 item 2: with the marker rolled back, a tool it would use up that an item after the marker works on.
      if (!op.keep && !faults.has("combine-uses-up-later")) {
        const uses = (i: ModelItem) => (i.kind === "move" ? i.bodies : i.kind === "combine" ? [i.target, i.tool] : i.kind === "duplicate" ? [i.body] : []);
        if (doc.items.slice(insertAt(doc)).some((i) => uses(i).includes(op.tool))) return { kind: "refused", cause: "used-later" };
      }
      const id = newId(doc, "item", faults);
      insert(doc, { id, kind: "combine", target: op.target, tool: op.tool, operation: op.operation, keep: op.keep, suppressed: false });
      return { kind: "done", ids: [id] };
    }
    case "add-duplicate": {
      const id = newId(doc, "item", faults);
      insert(doc, { id, kind: "duplicate", body: op.body, suppressed: false });
      return { kind: "done", ids: [id] };
    }
    case "set-combine": {
      const item = find(doc, op.item);
      if (item.kind !== "combine") throw new Error(`${op.item} is not a combine`);
      // Planted bug ("combine-op-ignored"): the edit is taken but the operation stays.
      if (!faults.has("combine-op-ignored")) item.operation = op.operation;
      return { kind: "done", ids: [] };
    }
  }
}

/**
 * The face a held name points at in a rebuild (rule 3, 35f1d2: on every
 * body shown; a name made on a whole face and finding it split goes to the
 * largest piece, a tagged one to the piece with its tag), null when no
 * built body has it, or "shared" when two pieces tie and it is never
 * guessed between.
 */
export function resolveFace(r: Rebuild, name: FaceName, faults: ReadonlySet<ModelFault> = new Set()): ModelFace | "shared" | null {
  const bodies = bodiesNow(r.results);
  const found = findFace(bodies, name, undefined, { firstPiece: faults.has("combine-first-piece") });
  if (found === null) return null;
  if ("ambiguous" in found) return "shared";
  return bodies[found.body].faces[found.face];
}

/**
 * `doc` with what a rebuild settles taken in, as Design takes it into the
 * edit's own step (SL #583 item 2): every piece shown is seen from now on,
 * and each Move holds the pieces it took (`takes`), a Move that is off the
 * new pieces of a body it holds (SL #624 item 2). The same document when
 * nothing changes.
 */
export function takeIn(was: ModelDoc): ModelDoc {
  const r = rebuild(was);
  const doc = clone(was);
  lookOn(doc, r);
  const seen = new Set(doc.seen ?? []);
  for (const { piece } of piecesNow(r.results)) seen.add(piece);
  const takes = new Map(Object.entries(r.results).flatMap(([id, res]) => (res.status === "built" && res.takes ? [[id, res.takes] as const] : [])));
  const splits = new Map(Object.entries(r.results).flatMap(([id, res]) => (res.status === "built" && res.splits ? [[id, res.splits] as const] : [])));
  // SL #624 item 2: a Move that is off (suppressed, rolled back, greyed or failed) when an item before it first shows a
  // piece split from a body it holds takes the piece too, though it moved nothing: it holds the whole body. A Combine and
  // a Duplicate that are off do the same (bug-reports #75 M2-6).
  const before = new Set(doc.seen ?? []);
  for (const [at, item] of doc.items.entries()) {
    if (r.results[item.id]?.status === "built" || (item.kind !== "move" && item.kind !== "combine" && item.kind !== "duplicate")) continue;
    const earlier = new Set(doc.items.slice(0, at).map((i) => i.id));
    const held = item.kind === "move" ? [...item.bodies, ...(item.pieces ?? [])] : [...(item.kind === "combine" ? [item.target, item.tool] : [item.body]), ...(item.splits ?? []).map((s) => s.piece)];
    const fresh = freshParts(held, before, piecesNow(r.results).filter((s) => earlier.has(makerOf(s.piece))));
    if (fresh.length === 0) continue;
    if (item.kind === "move") takes.set(item.id, fresh.map((s) => s.piece));
    else splits.set(item.id, fresh);
  }
  if (takes.size === 0 && splits.size === 0 && seen.size === (doc.seen ?? []).length) return doc;
  return {
    ...doc,
    seen: [...seen].sort(),
    items: doc.items.map((i) => {
      if (i.kind === "move" && takes.has(i.id)) return { ...i, pieces: [...(i.pieces ?? []), ...takes.get(i.id)!] };
      return (i.kind === "combine" || i.kind === "duplicate") && splits.has(i.id) ? { ...i, splits: [...(i.splits ?? []), ...splits.get(i.id)!] } : i;
    }),
  };
}
