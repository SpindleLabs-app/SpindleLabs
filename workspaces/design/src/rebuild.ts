// The timeline rebuilt on the kernel's body store (step 24d2): every
// feature in order, each solid one's result a body handle or the reason it
// has none. A body is never changed in place, so a feature whose spec is
// the same as last time keeps its handle (`BodyCache`), and handles no
// feature holds any more are freed.
//
// The owner's rule (docs/progress/cad.md, packages/testing/src/
// timeline-model.ts, the model this is checked against): an extrude whose
// sketch is lost (deleted, or making no outline) builds from its kept
// shape, the sketch as it was just before the edit that lost it, with a
// warning naming the sketch; with no kept shape it fails with the cause.
// `settleKept` keeps and forgets those shapes after every edit. Causes and
// the curves at fault come from the kernel's `kind` and `inputs` (and
// sketch_outline's `invalid`), never from its words.
//
// Step 26e: suppressing an item greys everything built on it, all the way
// down, with no warning (Q3): an extrude of a suppressed sketch is greyed
// too, where until 26e it failed.
//
// Step 26c: a sketch item's result says where it lies (`placement`); a
// sketch on a face is placed on its face as built just before it (rule 8,
// face-sketch.ts), or held at its last placement with a plane warning when
// the face's name finds no face or two (rule 6), and greyed while its
// face's feature is suppressed or greyed (Q3). An extrude of a sketch not
// on XY, or flipped, is built placed (the kernel's frame and flip, 26b);
// one whose face sketch is held says its source is lost (rule 7).
// `settleKept` also keeps and forgets the held placements, judged with
// nothing suppressed and no marker, as the naming model's `settle` does.
//
// Step 35d4: an item whose kernel call ran past its time limit (the
// error's kind "timed-out", never its words) fails with "took too long";
// the kernel was started again, so the design is built once more from the
// document, and that item is not tried again (`SlowItems`) until the user
// asks (Retry on its row) or changes it or anything before it: a call that
// always runs too long would otherwise stop every fresh kernel in turn.

import type { ItemTiming } from "./build-times.ts";
import { extrudeSketches, hasMoreProfiles, moreProfiles, profileParts, sameProfile, type ProfileRef } from "./extrude-profiles.ts";
import { contactGroups, mergedOutline } from "./extrude-merge.ts";
import { KERNEL_RESTARTED, KERNEL_TOOK_TOO_LONG, KernelError, type BodyHandle, type BodySpec, type BodyView, type BooleanOp, type BooleanResult, type ChamferResult, type ChamferSize, type ConstructGiven, type ConstructMake, type ShellResult, SHELL_INSIDE, type Motion, type KernelTouch, type KernelThin, type Feature, type KernelCalls, type KernelInput, type Outline, type Plane, type SketchRegion, type SketchXY } from "@fission/core";
import { chamferSided, sideOf, sideTurned } from "./chamfer-sides.ts";
import { ownPoints } from "./own-points.ts";
import { laidOnPlane } from "./construct-lay.ts";
import { CONSTRUCT_KINDS, constructPlaneItem, isConstructPlane, readConstructRef, sameAnswer, sameBase, sameWay, type ConstructAnswer, type ConstructBase, type ConstructParams, type LineWay } from "./construct-data.ts";
import { bodyIdOf, bodyItem, bodyNumbers, buildingItems, chamferOf, constructOf, isChamferItem, isConstructItem, insideWallName, isShellItem, shellOf, isPatternItem, isPiece, numberPieces, combineBodies, duplicatedBody, endItems, extrudeOperation, isCombineItem, isDuplicateItem, isOperationExtrude, isMoveItem, isSketchExtrude, isSketchItem, keepsSplits, keptOf, ownShape, profileSizeRefused, sketchNeeds, specOf, type CombineOperation, type DesignDocument, type KeptShape, type Sketch, type SketchPlane } from "./document.ts";
import { centredSpec, isSymmetricParams } from "./extrude-symmetric.ts";
import { isThroughParams, throughDistance, throughWords, withDistance } from "./extrude-through.ts";
import { endIsFound, endOfParams, endWords } from "./extrude-end.ts";
import { foundLength } from "./found-end.ts";
import { bareFrame, carried, faceFeature, faceReference, frameNow, frameOf, isFaceSketch, movedFrame, offBase, offChamfer, onChamfer, chamferFrame, onBase, planeWords, sideNow, sketchMiddle, squared, worldFrame, type BodyFrame, type PlaneWarning, type SketchPlacement } from "./face-sketch.ts";
import { inSketch, pinNow, pointWords, vertexNames, type PinNow, type PointWarning, type SketchPin } from "./face-edges.ts";
import { cornerByFaces, edgeByFaces, facePairs, type FoundAt } from "./pin-maker.ts";
import type { BodyNames } from "./naming.ts";
import { combineNames, designNames, resolveFaceName, shownFaces, type DesignNames, type FaceNames, type NamedBody } from "./boolean-names.ts";
import { DESIGN_EDGE, heldEdgeAt, isHeldDesignName, pinNameNow, withHeldEdges } from "./design-edges.ts";
import { copiedNames, frameOfFace, framesOfResult, namedBody, namedFrame, namesOfBody, originFrameNow, reversedOfResult } from "./built-body.ts";
import { pieceIds } from "./boolean-names.ts";
import { edgeEnds, edgeNamed, edgeShape, madeKind, profileCurves, placesOf, projectedOpen, projectionWords, type HeldCause, type ProjectionWarning, type SketchProjection } from "./projection.ts";
import { changedMove, movedBodies, moveMotions, movedSpec, moveValues } from "./move.ts";
import { mirrorMotion, mirrorOf } from "./duplicate.ts";
import { splitParameters, splitsFrom, splitsOf, withSplits, type Split } from "./splits.ts";
import { bodiesGiven, bodiesUsed } from "./body-uses.ts";
import { SAME_PLACE } from "./snap.ts";
import { copyIds, CURVED_JOIN, KERNEL_INPUT_WORDS, patternRequest, patternValuesOf, turnAxisItem, type PatternRequest } from "./pattern-values.ts";
import { readDesignReference, resolveReference, sharedBy } from "./references.ts";
import { planeOf, plainOutline, sketchCurves } from "./sketch.ts";
import { carriedAlong } from "./follow-start.ts";
import { curveWord, followingPoints, readAnswer, shrunk, solvedPoints, solverRequest } from "./constraints.ts";
import { cornerTurned, HELD_STILL, turnedOver } from "./point-drag.ts";
import { findRegion, refusalReason, regionAfter, regionCurveIds, regionName, regionNow, regionOutline, regionRef, sameLoop, type RegionList, type RegionRef } from "./regions.ts";
import { cutBodies, joinedWith, joinsInside, leavesNoFace, listWords, mayJoinInside, missedTools, missWords, type Miss } from "./misses.ts";

/** Why an extrude's sketch gives it no outline (the model's causes). */
export type LostCause = "deleted-input" | "open-outline" | "invalid-outline";

/** The sketch's curve ids by kind, in the order sketchCurves lists them: how an outline's pieces name their curves. */
export interface CurveIds {
  line: string[];
  arc: string[];
  circle: string[];
}

/** An extrude built from its kept shape: which sketch, why, the kernel's words, and the curves it named. */
export interface KeptWarning {
  cause: LostCause;
  sketch: string;
  message: string;
  curves: string[];
}

export type FeatureResult =
  /**
   * A sketch item with where it lies (`placement`) and, for a sketch on a
   * face held at its last placement, why (`plane`); or a solid feature with
   * the ids of the bodies it made (`bodies`; 35eb: each held in the
   * build's `bodies`, by body id, as the Moves after it leave it) and, for
   * an extrude of a sketch, `source` when its sketch is held (rule 7).
   */
  | {
      status: "built";
      bodies?: string[];
      warning?: KeptWarning;
      placement?: SketchPlacement;
      plane?: PlaneWarning;
      source?: PlaneWarning & { sketch: string };
      /** A face sketch's pinned points that found their edge, where they are now (26f), and why the others are held. */
      pinned?: { point: string; at: SketchXY }[];
      points?: PointWarning;
      /** Step 27d: each projection that found its edge, where its points are now (and a circle's radius), and why the others are held. */
      projected?: { id: string; points: { point: string; at: SketchXY }[]; radius?: number; corners?: [string, string] }[];
      projections?: ProjectionWarning;
      /**
       * Step 47d4: a sketch with constraints whose followed points moved, solved
       * again with them where they are now: the other points the solve moved,
       * where they are now; or, when its constraints can't hold there, why
       * (the followed points are taken, the rest left where they were).
       */
      solved?: { point: string; at: SketchXY }[];
      constraints?: { message: string };
      /** A face sketch marked as drawn before version 22 (`SketchFace.first`) on which the mark changes nothing now (SL #759 item 2): `followedDoc` takes it off. */
      unmark?: true;
      /** A face sketch marked as drawn before version 30 (`SketchFace.unbased`): its body frame as today's rule records it, which carries it as before (SL #759 item 4); `followedDoc` writes it and takes the mark off. */
      rebased?: BodyFrame;
      /** A face sketch whose face turned round since it was last built (an extrude flipped): the side of its plane it is on now; `followedDoc` keeps it. */
      side?: 1 | -1;
      /** A face sketch marked as drawn before version 38 (`SketchFace.sided`) whose face is still the way it was: `followedDoc` takes the mark off. */
      unsided?: true;
      /** A Move's (35e2): the bodies it moved, as they were before it, kept so the next rebuild needn't build them again. */
      holds?: BodyHandle[];
      /** A construction's (step 59a1): where it is now, made again from its names, or held at its last answer (`held`). */
      construct?: ConstructAnswer;
      /** A construction's line made on a straight edge (bug-reports #75 M2-3): which way its line runs, by the corners and faces there now; `followedDoc` keeps it. */
      way?: LineWay;
      /** A construction's made from a body (bug-reports #75 M2-7): that body's frame now, and `of` its id when it is made from that body alone; `followedDoc` keeps the frame. */
      base?: ConstructBase & { of?: string };
      /** A sketch on a construction plane that goes with a body, drawn before that was kept (version 35): its frame as it lies now and that body's; `followedDoc` writes them, and it goes with the body from there. */
      drawnOn?: Required<Pick<Sketch, "drawn" | "drawnOn">>;
      /** A construction held at its last answer (step 59a1): a name of what it is made from found nowhere now ("lost") or twice ("ambiguous"), the slot and the row's words. */
      held?: { cause: "lost" | "ambiguous"; slot: string; message: string };
      /** A Chamfer's (44a-app3): the kernel's edges it cut on the body it holds, and the body it made, so Edit feature previews a new size on the same body; and, when an edge has turned round since it was made, which have (chamfer-sides.ts). */
      chamfered?: { edges: number[]; body: BodyHandle; turned?: boolean[] };
      /** A Chamfer's: for each edge it lists, the face its first distance is along when not flipped, by name (bug-reports #75 M2-5); `followedDoc` keeps them. */
      sides?: string[];
      /** A Shell's (35h2c): the kernel's faces it opened on the body it holds, for the tool's preview of a new thickness on the same body. */
      shelled?: { open: number[]; bodies: BodyHandle[] };
      /**
       * A Pattern's: each of its bodies as it was just before the Pattern copied it, in the order the Pattern lists them
       * (also in `holds`, so they are kept), for Edit feature's preview of new values on the bodies it really copies:
       * a joined Pattern's body is drawn joined with its copies, and an item after it may change or use it up.
       */
      patterned?: { from: BodyHandle[] };
      /** A Move's (SL #583 item 2): the pieces it moved that it doesn't hold yet, new pieces of a body it holds; `followedDoc` adds them to it. */
      takes?: string[];
      /** A Duplicate's, Pattern's, Combine's or operation extrude's: the pieces it took that it doesn't keep yet, new pieces of a body it works on (splits.ts); `followedDoc` adds them to it. */
      splits?: Split[];
      /** A Combine's or an operation extrude's pieces (35f1) by id, each with the shown names of its faces as the item made them: what the data remembers a piece by when it is first numbered (hunt 11-06). */
      pieceFaces?: Record<string, string[]>;
      /** Each new body the item made (a piece, an Extrude Join's own body, a Pattern's copy) by id, with the body it came from: what it takes its colour from when first numbered (step 66b3, `builtPieceSources`). */
      pieceSources?: Record<string, string>;
      /** An item whose numbered pieces no longer have the faces they were numbered with, so a piece number may now be another piece (hunt 11-06): why, and those pieces' ids. */
      pieces?: { message: string; renumbered: string[] };
      /** A Move some of whose bodies are no longer there (SL #506 item 4): it moves the rest, and says which it can't and why; their body ids. */
      missing?: { message: string; bodies: string[] };
      /** A Cut or Join whose tools change nothing (misses.ts; Ben 11 Nov, SL #506 item 5, #521): which, and the row's words. */
      /** `operation` is kept so the words can be said again once the build's new bodies have their numbers (`missesMessage`, SL #677 item 5). */
      misses?: { message: string; list: Miss[]; operation: "cut" | "join" };
    }
  | { status: "suppressed" }
  /** Built on a suppressed item (`by`), directly or through others (Q3; from 26e an extrude of a suppressed sketch too): off, with no warning, until it is unsuppressed. */
  | { status: "greyed"; by: string }
  | { status: "rolled-back" }
  /**
   * `cause` the model's (an input lost or failed) or "error":
   * the kernel refused something that isn't the sketch (a distance) or
   * isn't built yet (a sketch on another plane). `curves`: the sketch
   * curves at fault, when the kernel named them.
   */
  | {
      status: "failed";
      cause: LostCause | "failed-input" | "error" | "timed-out" | "stopped";
      input?: string;
      message: string;
      curves?: string[];
      /** A Combine whose result would touch itself (35f1, the kernel's "non-manifold-result"): where, in the world, for the overlay on its row (36d). */
      touches?: KernelTouch[];
      /** A Combine whose result would be too thin (36d, the kernel's "thin-result"): where, in the world, for the same overlay. */
      thin?: KernelThin[];
      /** A Combine refused: the bodies it made for a body picked twice (equal bodies), kept so the next rebuild needn't build them again; a Pattern refused, the bodies it would copy (`patterned`). */
      holds?: BodyHandle[];
      /** A Combine or operation extrude the kernel refused: the design's bodies its refusal names (`refusedBodies`), so the panel can offer to leave a tool out. */
      bodies?: string[];
      /** A Pattern refused after its bodies were found: they, as it would copy them, for Edit feature's preview (the built result's `patterned`). */
      patterned?: { from: BodyHandle[] };
    }

/**
 * The items whose build took the kernel too long (35d4), each with what it
 * was built from then: the items up to it in the timeline and their
 * sketches. A rebuild fails such an item at once, without asking the
 * kernel, while that is unchanged; an edit to it or to anything before it,
 * or `retry`, lets the next rebuild try it again.
 *
 * The items the kernel stopped on (out of memory, say) are kept the same
 * way (private bug-reports #73: each fresh kernel was sent the same item
 * again, and after three the whole design was gone). One stop may be the
 * moment's, so an item is left out from its second stop on the same
 * input; once one is, any other is from its first. From `STOPS_TOLD` of
 * them on, the design is more than the device can hold: every solid after
 * the first is left out, with words of its own.
 */
export class SlowItems {
  private items = new Map<string, string>();
  /** The items the kernel stopped on, each with what it was built from; `out` once it is left out. */
  private stops = new Map<string, { from: string; out: boolean }>();
  /** The solids after them left out of the last rebuild too. */
  private rest: ReadonlySet<string> = new Set();

  /** `f` took too long, built as `doc` has it. */
  note(doc: DesignDocument, f: Feature): void {
    this.items.set(f.id, builtFrom(doc, f.id));
  }

  /** Whether `f` took too long built from what `doc` has before it, and so is not tried again. */
  has(doc: DesignDocument, f: Feature): boolean {
    const was = this.items.get(f.id);
    return was !== undefined && was === builtFrom(doc, f.id);
  }

  /** The next rebuild tries `id` again; false when it hadn't taken too long. */
  retry(id: string): boolean {
    if (this.rest.has(id)) {
      this.stops.clear();
      return true;
    }
    return [this.items.delete(id), this.stops.delete(id)].includes(true);
  }

  /** The kernel stopped on `f`, built as `doc` has it. */
  noteStop(doc: DesignDocument, f: Feature): void {
    const from = builtFrom(doc, f.id);
    const out = this.stops.get(f.id)?.from === from || this.left(doc).length > 0;
    this.stops.set(f.id, { from, out });
  }

  /** `build` of `doc` was drawn: a stop before on an item it built was the moment's. */
  drawn(build: TimelineBuild): void {
    for (const id of this.stops.keys()) if (build.results[id]?.status === "built") this.stops.delete(id);
  }

  /** The items left out of `doc` because the kernel stopped on them, in timeline order. */
  left(doc: DesignDocument): Feature[] {
    return doc.timeline.features.filter((f) => {
      const was = this.stops.get(f.id);
      return was !== undefined && was.out && was.from === builtFrom(doc, f.id);
    });
  }

  /** Why each item of `doc` that a stop leaves out of its rebuild is not built, by id. */
  leftOut(doc: DesignDocument): Map<string, string> {
    const left = this.left(doc);
    const out = new Map(left.map((f) => [f.id, stoppedOn(f.provenance.self.label)]));
    const { features } = doc.timeline;
    const rest = left.length < STOPS_TOLD ? [] : features.slice(features.indexOf(left[0])).filter((f) => !out.has(f.id) && !isSketchItem(f) && !isConstructItem(f));
    for (const f of rest) out.set(f.id, tooMuch(f.provenance.self.label, left[0].provenance.self.label));
    this.rest = new Set(rest.map((f) => f.id));
    return out;
  }

  /** The ids noted, in the order they were. */
  get ids(): string[] {
    return [...this.items.keys()];
  }
}

/** What item `id` is built from: the timeline up to it and the sketches of those items, as text. */
function builtFrom(doc: DesignDocument, id: string): string {
  const { features } = doc.timeline;
  const upTo = features.slice(0, features.findIndex((f) => f.id === id) + 1);
  const ids = new Set(upTo.flatMap((f) => [f.id, ...(typeof f.intent.parameters.sketch === "string" ? extrudeSketches(f) : [])]));
  return JSON.stringify({ items: upTo, sketches: doc.sketches.filter((s) => ids.has(s.id)) });
}

/** A failed item's words when it took the kernel too long (35d4). */
export const tookTooLong = (label: string) => `${label} took too long: ${KERNEL_TOOK_TOO_LONG} Retry on its row tries it again.`;

/** From this many items the kernel stopped on, the solids after the first are not tried (`SlowItems`). */
const STOPS_TOLD = 3;

/** A failed item's words when the kernel stopped on it. */
export const stoppedOn = (label: string) => `${label} stopped the geometry kernel: it may need more memory than this device has. Retry on its row tries it again.`;

/** A solid's words when the design is more than the kernel could hold from `first` on. */
const tooMuch = (label: string, first: string) => `${label} is not built: from ${first} on, this design seems to need more memory than this device has. Nothing is lost from the file. Retry on its row tries again.`;

/** Whether `e` is the kernel call the kernel stopped in the middle of (its mark, never its words). */
export const stoppedKernel = (e: unknown): boolean => e instanceof KernelError && e.stoppedKernel === true;

/** Whether `e` is a kernel call that ran past its time limit (its kind, never its words). */
export const timedOut = (e: unknown): boolean => e instanceof KernelError && e.kind === "timed-out";

/**
 * A body as a rebuild leaves it (35eb): the item that made it, its handle
 * in the kernel's store, the spec it was built from (moved by the Moves
 * so far), and for an extrude of a sketch the curves its faces are named
 * by. Held by body id, so a feature may one day make several (35ec: a
 * Combine's pieces) and a Move moves bodies, not items.
 */
export interface BuiltBody {
  feature: string;
  handle: BodyHandle;
  /** What builds it; null for a Combine's result (35f1), which only the kernel's store holds (`named` has its names). */
  spec: BodySpec | null;
  curves?: CurveIds;
  /**
   * A Combine's result (35f1): each face's names by kernel face index and
   * where each name comes in made order (boolean-names.ts `NamedBody`), so
   * a later Combine names its result from them.
   */
  named?: Pick<NamedBody, "faces" | "made">;
  /** A Combine's result (35f1f2b): the Combine that made it, the item its pins and projections depend on. */
  by?: string;
  /**
   * A Combine's result (35f1e2): where the Moves before it had put the
   * frame of the body each face came from (`bodyFrame`), by kernel face
   * index; null for a face whose body never moved, all left out when none
   * did. Per face, as a target's Move carries the target's faces, never a
   * tool's (built-body.ts `frameOfFace`).
   */
  frames?: readonly (Plane | null)[];
  /** A piece (SL #583 item 2): the body whose boolean it split from (its item's target), so a Move holding that body finds it. */
  from?: string;
  /** An extrude's profile after the first (version 18), counted from 1: its caps are named by it ("end:2"; SL #632 item 2). */
  profile?: number;
  /**
   * SL #583 item 3: by kernel face index, whether each face of a boolean's result is the face its first name comes from
   * turned round (a Cut's wall: the tool's face facing into the hole), carried through later booleans, Moves and
   * copies; left out when none is. A face sketch records it when drawn (`SketchFace.reversed`).
   */
  reversed?: readonly boolean[];
  /**
   * SL #759 item 4 (Design data version 30): an extrude of a sketch placed by the rebuild (on a face or a construction
   * plane, or a lost one's kept placement), the frame it lies in, which the body's own frame starts from (built-body.ts
   * `frameOfBody`, face-sketch.ts `BodyFrame.base`) so a sketch on its faces follows whatever moves its sketch: a Move
   * of the body the sketch is on, before a Join with it or not. Left out on XY (the world's) and on origin planes.
   */
  base?: Plane;
}


/** Every item's result by item id, in timeline order (`order`), and every body built by body id (`bodies`). */
export interface TimelineBuild {
  order: string[];
  results: Record<string, FeatureResult>;
  bodies: Record<string, BuiltBody>;
}

/**
 * The body item `featureId` built in `build` (35eb), or undefined when it
 * built none: not built, or an item that makes no body (a sketch, a
 * Move). What a result's `body`, `spec` and `curves` were before 35eb.
 */
export function builtBody(build: Pick<TimelineBuild, "results" | "bodies">, featureId: string): BuiltBody | undefined {
  return build.results[featureId]?.status === "built" ? build.bodies[bodyIdOf(featureId)] : undefined;
}

/** Each body the build holds for timeline items, by body id; none in the build is never undefined but missing. */
type Bodies = Record<string, BuiltBody>;

/**
 * Bodies kept in the kernel by spec: the same spec gives the same handle
 * without building again, and `keepOnly` frees every other one. One cache
 * per document view; `clear` frees all of it. Uses of it may overlap
 * (`using`: the app's rebuilds and its settling, 26g): nothing is freed
 * while one runs, so none frees a body another is using.
 */
const CLOSED = "Design was closed, so nothing more is built";

/**
 * One boolean step's result bodies as `combineNames` names them (SL #677 item 2), each with what Design keeps of it
 * worked out from the meshes of the step's inputs and answer: its faces with their origins (`withOrigins`), their
 * frames (`framesOfResult`) and which are turned round (`reversedOfResult`). Or the naming's refusal.
 */
export type NamedStep =
  | { bodies: { id: string; handle: BodyHandle; faces: readonly FaceNames[]; made: NamedBody["made"]; frames?: (Plane | null)[]; reversed?: boolean[] }[] }
  | { failed: string };

export class BodyCache {
  /** `hidden`: the kernel holds no display mesh for it (35d4, `showOnly`); a body is built with one. */
  private bodies = new Map<string, { handle: BodyHandle; view?: Promise<BodyView>; hidden?: true }>();
  /** Each kept body's key by its handle, so `view` finds it in one step (security audit S2). */
  private keys = new Map<BodyHandle, string>();
  /** Each boolean's answer by its inputs (`boolean`); its bodies are kept in `bodies` like built ones. */
  private booleans = new Map<string, BooleanResult>();
  /** Each body_chamfer's answer by its input, edges, size and flip (`chamfered`, step 44a): the body given and the answer, kept in `bodies` like built ones. */
  private chamfers = new Map<string, { from: BodyHandle; to: ChamferResult }>();
  /** Each pattern_motions answer by its request (`patternMotions`, step 61b): no body, so kept for the cache's life. */
  private patterns = new Map<string, Motion[]>();
  /** Each body_shell's answer by its input, open faces and thickness (`shelled`, step 35h2c): the body given and the answer, its bodies kept in `bodies` like built ones. */
  private shells = new Map<string, { from: BodyHandle; to: ShellResult }>();
  /** Each body_move's answer by its input and moves (`moved`, 35f1f2a): the body it moved and the one it made, kept in `bodies` like built ones. */
  private moves = new Map<string, { from: BodyHandle; to: BodyHandle }>();
  /**
   * Each boolean answer's names (`keepNaming`), by what they were worked out from (`namingKey`): an unchanged step
   * named again finds them here instead of asking the kernel to mesh its inputs and answer again. The kernel keeps a
   * mesh only for the bodies on screen (`showOnly`), so every rebuild meshed every earlier Cut's inputs and answer
   * again, about 0.4 s more for each Extrude Cut of a part (SL #677 item 2). Held by the answer itself, so they go
   * when `boolean` lets that answer go, and an answer asked again (a new one) is named again. Only the last names of
   * each answer are kept, so editing a step's other inputs never piles them up.
   */
  private namings = new WeakMap<BooleanResult, { key: string; named: NamedStep }>();
  /** A number for each object `namingKey` names by identity (a Combine's result's names, which `keepNaming` hands out again unchanged). */
  private objects = new WeakMap<object, number>();
  private nextObject = 0;
  /** Bodies asked of the kernel and not answered yet: the same spec asked again waits for the same answer, so asking ahead never builds twice. */
  private building = new Map<string, Promise<BodyHandle>>();
  /** Booleans and moves asked of the kernel and not answered yet (`once`), by their keys. */
  private asking = new Map<string, Promise<unknown>>();
  /** Set by `close`: nothing more is built, and a body answered after it is freed at once, not kept. */
  private closed = false;
  /** Uses running now (`using`): while any is, `keepOnly` only says what to keep, and the last to end frees the rest. */
  private uses = 0;
  /** Bodies the kernel failed to free (`free`), freed at the next chance. */
  private unfreed: BodyHandle[] = [];
  /** The bodies the last `keepOnly` kept (none before the first). */
  private wanted = new Set<BodyHandle>();
  private kernel: KernelCalls;
  constructor(kernel: KernelCalls) {
    this.kernel = kernel;
  }

  /** Body stores of their own (`ofItsOwn`) not closed yet, or closed with bodies still being freed (bug-reports #23). */
  private static ownOpen = 0;
  /** Made by `ofItsOwn` and not yet counted out by `close`. */
  private own = false;

  /**
   * A body store of its own, for one piece of work that ends with `close`
   * (an STL export, a TestLab Run's body, a check of an edit): its bodies
   * are the kernel's only until then. Counted while open
   * (`ownStoresOpen`), so the app's tests can tell a store at work from a
   * leak (bug-reports #23: an STL export's rebuild read as 6 bodies leaked).
   */
  static ofItsOwn(kernel: KernelCalls): BodyCache {
    return BodyCache.made(kernel, true);
  }

  /**
   * A body store on a helper kernel (main.ts `helperKernel`, Combine's exact preview): it never holds a body of the
   * app's kernel, and everything it built goes when that kernel is closed whole, so it is not counted as one at work.
   */
  static onHelperKernel(kernel: KernelCalls): BodyCache {
    return BodyCache.made(kernel, false);
  }

  /** The one place a store other than the app's own is made, so every store of a piece of work is named (bug-reports #23). */
  private static made(kernel: KernelCalls, own: boolean): BodyCache {
    const store = new BodyCache(kernel);
    if (own) {
      store.own = true;
      BodyCache.ownOpen++;
    }
    return store;
  }

  /** How many body stores of their own are open now: built by `ofItsOwn` and not yet closed with all their bodies freed. */
  static ownStoresOpen(): number {
    return BodyCache.ownOpen;
  }

  /**
   * Keeps `handle` at `at`. A body already kept there that is another one
   * (an answer asked again because one of its pieces was freed) moves to a
   * key of its own, so `freeUnwanted` still frees it: a body leaves the map
   * only by being freed.
   */
  private keep(at: string, handle: BodyHandle): void {
    const old = this.bodies.get(at);
    if (old !== undefined && old.handle !== handle) {
      const moved = `${at}~${old.handle}`;
      this.bodies.set(moved, old);
      this.keys.set(old.handle, moved);
    }
    this.bodies.set(at, { handle });
    this.keys.set(handle, at);
  }

  /**
   * `ask()` once for `key` while it is on its way: the same key asked again
   * meanwhile waits for the same answer (issue #487: two settles asking one
   * Combine's boolean at once each got their own, and the first was never
   * freed).
   */
  private once<T>(key: string, ask: () => Promise<T>): Promise<T> {
    const on = this.asking.get(key);
    if (on !== undefined) return on as Promise<T>;
    const asked: Promise<T> = ask().finally(() => {
      if (this.asking.get(key) === asked) this.asking.delete(key);
    });
    this.asking.set(key, asked);
    return asked;
  }

  /**
   * The body for `spec`, built once. Equal specs share one body; `copy` n > 0
   * is its own n-th body of the same shape (35f1d: a Combine of two equal
   * bodies in the same place hands the kernel two bodies, never one twice).
   */
  async body(spec: BodySpec, copy = 0): Promise<BodyHandle> {
    if (this.closed) throw new Error(CLOSED);
    const key = JSON.stringify(spec);
    const at = copy === 0 ? key : `${key}#copy${copy}`;
    const hit = this.bodies.get(at);
    if (hit) return hit.handle;
    const asked = this.building.get(at);
    if (asked) return asked;
    const build = this.kernel.call("body_build", spec).then((handle) => {
      if (this.closed) {
        // Asked before Design closed (a rebuild asks for every body at once): the kernel would keep it forever.
        void this.kernel.call("body_free", handle).catch(() => {});
        throw new Error(CLOSED);
      }
      this.keep(at, handle);
      return handle;
    });
    this.building.set(at, build);
    try {
      return await build;
    } finally {
      this.building.delete(at);
    }
  }

  /**
   * `body_boolean(target, tools, op)` once for the same inputs (35f1: the
   * kernel keeps a body as it is, so the same handles and operation give
   * the same answer): its result bodies are kept like built ones, freed by
   * `keepOnly` when no rebuild holds them. Asked again once any of them is
   * gone. A refusal is not kept: asked again, it is asked again. `copy`
   * n > 0 is its own n-th answer of the same shape, as `body`'s copies are
   * (hunt 11-06: two Combines of equal inputs must not hand out one body).
   */
  async boolean(target: BodyHandle, tools: readonly BodyHandle[], op: BooleanOp, copy = 0): Promise<BooleanResult> {
    if (this.closed) throw new Error(CLOSED);
    const key = JSON.stringify(copy === 0 ? ["boolean", target, tools, op] : ["boolean", target, tools, op, copy]);
    const hit = this.booleans.get(key);
    if (hit && hit.bodies.every((h) => this.keys.has(h))) return hit;
    return this.once(key, async () => {
      const result = await this.kernel.call("body_boolean", target, [...tools], op);
      if (this.closed) {
        for (const h of result.bodies) void this.kernel.call("body_free", h).catch(() => {});
        throw new Error(CLOSED);
      }
      result.bodies.forEach((handle, i) => this.keep(`${key}#${i}`, handle));
      this.booleans.set(key, result);
      return result;
    });
  }

  /**
   * `body_move(handle, motions)` once for the same body and motions
   * (35f1f2a: a Combine's result, which no spec builds, moved by a Move):
   * the moved body is kept like built ones, freed by `keepOnly` when no
   * rebuild holds it. Asked again once either body is gone. A refusal is
   * not kept.
   */
  async moved(handle: BodyHandle, motions: readonly Motion[]): Promise<BodyHandle> {
    if (this.closed) throw new Error(CLOSED);
    const key = JSON.stringify(["moved", handle, motions]);
    const hit = this.moves.get(key);
    if (hit && this.keys.has(hit.from) && this.keys.has(hit.to)) return hit.to;
    return this.once(key, async () => {
      const to = await this.kernel.call("body_move", handle, [...motions]);
      if (this.closed) {
        void this.kernel.call("body_free", to).catch(() => {});
        throw new Error(CLOSED);
      }
      this.keep(key, to);
      this.moves.set(key, { from: handle, to });
      return to;
    });
  }

  /** Whether the surfaces of two kept bodies meet, within the kernel's LINEAR tolerance (`body_measure`; not kept). */
  async touching(a: BodyHandle, b: BodyHandle): Promise<boolean> {
    if (this.closed) throw new Error(CLOSED);
    const { distance } = await this.kernel.call("body_measure", { body: a }, { body: b });
    return distance !== undefined && distance.distance <= SAME_PLACE;
  }

  /**
   * The kernel's `pattern_motions` for `request` once (step 61b): every
   * copy's move or turn, the original left out. A refusal is not kept.
   */
  async patternMotions(request: PatternRequest): Promise<Motion[]> {
    if (this.closed) throw new Error(CLOSED);
    const key = JSON.stringify(["pattern", request]);
    const hit = this.patterns.get(key);
    if (hit !== undefined) return hit;
    return this.once(key, async () => {
      const motions = await this.kernel.call("pattern_motions", request);
      this.patterns.set(key, motions);
      return motions;
    });
  }

  /**
   * The chamfer of `edges` once for the same body, edges, size and flips,
   * one for each edge (step 44a; chamfer-sides.ts `chamferSided`): the chamfered body is kept like built ones,
   * freed by `keepOnly` when no rebuild holds it. Asked again once either
   * body is gone. A refusal is not kept.
   */
  async chamfered(handle: BodyHandle, edges: readonly number[], size: ChamferSize, flips: readonly boolean[]): Promise<ChamferResult> {
    if (this.closed) throw new Error(CLOSED);
    const key = JSON.stringify(["chamfered", handle, edges, size, flips]);
    const hit = this.chamfers.get(key);
    if (hit && this.keys.has(hit.from) && this.keys.has(hit.to.body)) return hit.to;
    return this.once(key, async () => {
      const to = await chamferSided(this.kernel, handle, edges, size, flips);
      if (this.closed) {
        void this.kernel.call("body_free", to.body).catch(() => {});
        throw new Error(CLOSED);
      }
      this.keep(key, to.body);
      this.chamfers.set(key, { from: handle, to });
      return to;
    });
  }

  /**
   * `body_shell(handle, open, thickness)` once for the same body, open faces
   * and thickness (step 35h2c): each piece is kept like built ones, freed by
   * `keepOnly` when no rebuild holds it. Asked again once the body or any
   * piece is gone. A refusal is not kept.
   */
  async shelled(handle: BodyHandle, open: readonly number[], thickness: number): Promise<ShellResult> {
    if (this.closed) throw new Error(CLOSED);
    const key = JSON.stringify(["shelled", handle, open, thickness]);
    const hit = this.shells.get(key);
    if (hit && this.keys.has(hit.from) && hit.to.bodies.every((h) => this.keys.has(h))) return hit.to;
    return this.once(key, async () => {
      const to = await this.kernel.call("body_shell", handle, [...open], thickness);
      if (this.closed) {
        for (const h of to.bodies) void this.kernel.call("body_free", h).catch(() => {});
        throw new Error(CLOSED);
      }
      to.bodies.forEach((h, i) => this.keep(`${key}#${i}`, h));
      this.shells.set(key, { from: handle, to });
      return to;
    });
  }

  /**
   * What a boolean step's names (`NamedStep`) are worked out from, but the meshes, as one string: the item, the
   * operation, each input's body id, handle, place in made order, kept id, frames, base frame and turned faces, and what its
   * names come from (a Combine's result's kept names, by identity; else its item and curves: the handle stands for
   * its spec, `body`'s key), the first piece number and the extrude's own body (the pieces remembered are matched
   * after every step, `pieceIds`, so they are no part of a step's names). A mesh is the
   * kernel's of a kept body, the same for the same handle while the body is kept, so it needs no place here.
   */
  namingKey(feature: string, op: BooleanOp, inputs: readonly StepInput[], firstPiece: number, own: string | undefined): string {
    const idOf = (o: object): number => {
      let n = this.objects.get(o);
      if (n === undefined) this.objects.set(o, (n = this.nextObject++));
      return n;
    };
    return JSON.stringify([
      feature,
      op,
      inputs.map(({ id, handle, b, place, keepsId }) => [id, handle, place, keepsId ?? null, b.frames ?? null, b.base ?? null, b.reversed ?? null, b.named === undefined ? [b.feature, b.curves ?? null] : [idOf(b.named.faces), idOf(b.named.made)]]),
      firstPiece,
      own ?? null,
    ]);
  }

  /** The names `keepNaming` kept under `key` for this very answer of `boolean`, else undefined. */
  naming(result: BooleanResult, key: string): NamedStep | undefined {
    const kept = this.namings.get(result);
    return kept?.key === key ? kept.named : undefined;
  }

  /** Keeps `named`, worked out from `key` for `result` (an answer of `boolean`), for `naming`. */
  keepNaming(result: BooleanResult, key: string, named: NamedStep): void {
    this.namings.set(result, { key, named });
  }

  /** A kept body's view, asked of the kernel once it answers (a failed ask is forgotten, so the next look asks again: T6b). */
  view(handle: BodyHandle): Promise<BodyView> {
    const key = this.keys.get(handle);
    const entry = key === undefined ? undefined : this.bodies.get(key);
    if (!entry) throw new Error(`body ${handle} is not in this cache`);
    if (entry.view === undefined) {
      const asked = this.kernel.call("body_view", handle);
      entry.view = asked;
      delete entry.hidden; // body_view meshes a hidden body again and keeps the mesh
      asked.catch(() => {
        if (entry.view === asked) entry.view = undefined;
      });
    }
    return entry.view;
  }

  /**
   * The kernel keeps a display mesh only for these of its bodies (35d4,
   * the store's mesh memory, 35d2): every other kept body is hidden
   * (`body_hide`), and its view let go here too, so looking at it again
   * asks `body_view`, which meshes it again. A body the kernel fails to
   * hide stays as it was, shown, and is tried at the next call.
   */
  async showOnly(handles: Iterable<BodyHandle>): Promise<void> {
    const shown = new Set(handles);
    for (const entry of [...this.bodies.values()]) {
      if (entry.hidden || shown.has(entry.handle)) continue;
      try {
        await this.kernel.call("body_hide", entry.handle);
      } catch {
        continue;
      }
      entry.hidden = true;
      entry.view = undefined;
    }
  }

  /** How many kept bodies the kernel holds a display mesh for (35d4). */
  get meshed(): number {
    return [...this.bodies.values()].filter((b) => !b.hidden).length;
  }

  /** Frees every body but these: now, or once the last use running ends. */
  async keepOnly(handles: Iterable<BodyHandle>): Promise<void> {
    // A closed cache keeps nothing: a rebuild still running when Design closed (two quick Undos) ends with its own
    // keepOnly, whose bodies no cache would ever free otherwise (real-use hunt C1, 2026-10-28).
    this.wanted = this.closed ? new Set() : new Set(handles);
    await this.freeUnwanted();
  }

  /**
   * `use`, its bodies kept until it ends: then, with no other use running,
   * every body the last `keepOnly` didn't keep is freed (all it built
   * itself, unless a `keepOnly` kept them meanwhile).
   */
  async using<T>(use: () => Promise<T>): Promise<T> {
    this.uses++;
    try {
      return await use();
    } finally {
      this.uses--;
      try {
        await this.freeUnwanted();
      } finally {
        this.countOut();
      }
    }
  }

  private async freeUnwanted(): Promise<void> {
    for (const handle of this.unfreed.splice(0)) await this.free(handle);
    for (const [key, b] of this.bodies) {
      // A use began while the kernel freed the last one: its bodies (and these) wait for it to end.
      if (this.uses > 0) return;
      if (this.wanted.has(b.handle)) continue;
      this.bodies.delete(key);
      this.keys.delete(b.handle);
      await this.free(b.handle);
    }
    // A boolean none of whose bodies is kept any more is forgotten (one with some kept is asked again when used).
    for (const [key, r] of this.booleans) if (!r.bodies.some((h) => this.keys.has(h))) this.booleans.delete(key);
    // A move whose input or answer is gone is forgotten (its answer, if still kept, is freed with the next keepOnly that drops it).
    for (const [key, m] of this.moves) if (!this.keys.has(m.from) || !this.keys.has(m.to)) this.moves.delete(key);
    for (const [key, c] of this.chamfers) if (!this.keys.has(c.from) || !this.keys.has(c.to.body)) this.chamfers.delete(key);
    for (const [key, c] of this.shells) if (!this.keys.has(c.from) || !c.to.bodies.every((h) => this.keys.has(h))) this.shells.delete(key);
  }

  /**
   * Frees a body no use holds; one the kernel fails to free is still held
   * there, so it is tried again at the next chance (once more at once when
   * the cache is closed: there is no next chance), and the use that ended
   * keeps its own answer (T6b).
   */
  private async free(handle: BodyHandle): Promise<void> {
    try {
      await this.kernel.call("body_free", handle);
    } catch {
      if (this.closed) await this.kernel.call("body_free", handle).catch(() => {});
      else this.unfreed.push(handle);
    }
  }

  /** Frees `handle`, a body built for a moment outside the cache (Extrude's preview), as the cache frees its own. */
  release(handle: BodyHandle): Promise<void> {
    return this.free(handle);
  }

  clear(): Promise<void> {
    return this.keepOnly([]);
  }

  /**
   * The kernel was replaced by a fresh one (KernelCalls.onRestart): every
   * body it kept went with it, so all are forgotten, never freed (a fresh
   * kernel hands out the same handles again, for other bodies). The next
   * rebuild builds every body anew.
   */
  forget(): void {
    this.bodies.clear();
    this.keys.clear();
    this.building.clear();
    this.asking.clear();
    this.booleans.clear();
    this.namings = new WeakMap();
    this.moves.clear();
    this.chamfers.clear();
    this.shells.clear();
    this.unfreed = [];
    this.wanted = new Set();
  }

  /** Design is gone for good: frees every body, and every one still being built once it is answered. */
  async close(): Promise<void> {
    this.closed = true;
    try {
      await this.clear();
    } finally {
      this.countOut();
    }
  }

  /**
   * A store of its own, closed, is counted out once its bodies are freed, not when it is closed: until then the
   * kernel still holds them. Closed while a use runs, they are freed when the last use ends (`using`), so it is
   * counted out then.
   */
  private countOut(): void {
    if (!this.own || !this.closed || this.uses > 0) return;
    this.own = false;
    BodyCache.ownOpen--;
  }

  get size(): number {
    return this.bodies.size;
  }
}

/** The ids of the curves a sketch's outline is asked from (from 27d without a projected edge that joins none: `profileCurves`). */
function idsOf(content: Pick<Sketch, "points" | "curves" | "projected">): CurveIds {
  const curves = profileCurves(content);
  return {
    line: curves.filter((c) => c.kind === "line").map((c) => c.id),
    arc: curves.filter((c) => c.kind === "arc").map((c) => c.id),
    circle: curves.filter((c) => c.kind === "circle").map((c) => c.id),
  };
}

/** The sketch curves a kernel answer names (line, arc and circle inputs), as ids. */
const namedCurves = (inputs: readonly KernelInput[], ids: CurveIds): string[] =>
  inputs.flatMap((i) => (i.input === "line" || i.input === "arc" || i.input === "circle" ? (ids[i.input][i.index] ?? []) : []));

/** An extrude's region (step 48; Design data version 9), or undefined for one that extrudes its sketch's one outline. */
export const regionOf = (f: Feature): RegionRef | undefined => (Object.hasOwn(f.intent.parameters, "region") ? (f.intent.parameters.region as RegionRef) : undefined);

/** The words, after the sketch's name, for an extrude whose region the sketch no longer makes (step 48): the curves round it changed. */
export const REGION_GONE = "no longer has the region this extrude uses (the curves round it were changed or deleted)";

/**
 * What a sketch's points and curves make (its projected ones only where
 * they join, 27d): the outline, or why there is none, from the kernel's
 * fields. With `region` (step 48), the region of that name instead
 * (`regionAfter`, `was` the sketch's points and curves when it last made
 * that region, when that isn't now), or why it can't be had; `refused` marks words to show
 * as they are, never after "has no closed outline:".
 */
async function outlineOf(kernel: KernelCalls, content: SketchShape, region?: RegionRef, was?: SketchShape): Promise<{ outline: Outline } | { lost: "open-outline" | "invalid-outline"; message: string; curves: string[]; refused?: true }> {
  const ids = idsOf(content);
  const none = projectedOpen(content);
  if (none !== null) return { lost: "open-outline", message: none, curves: [] };
  const c = sketchCurves(content);
  try {
    if (region !== undefined) {
      const answer = await kernel.call("sketch_regions", c.lines, c.circles, c.arcs);
      const found = await regionIn(kernel, { regions: answer.regions, ids }, region, was);
      if (found === undefined) return { lost: "open-outline", message: answer.regions.length === 0 && answer.why !== undefined ? answer.why : REGION_GONE, curves: [] };
      if (found.extrudes) return { outline: regionOutline(found) };
      return { lost: "invalid-outline", message: found.refused ?? "this region can't be extruded", curves: namedCurves(found.invalid ?? [], ids) };
    }
    const out = plainOutline(await kernel.call("sketch_outline", c.lines, c.circles, c.arcs));
    if ("closed" in out) return { outline: out.closed };
    if (out.invalid) return { lost: "invalid-outline", message: out.open, curves: namedCurves(out.invalid, ids) };
    return { lost: "open-outline", message: out.open, curves: [] };
  } catch (e) {
    // A curve the kernel refuses outright (a line of length 0): the outline is invalid there.
    if (e instanceof KernelError && e.kind === "invalid-input" && namedCurves(e.inputs, ids).length > 0) return { lost: "invalid-outline", message: e.message, curves: namedCurves(e.inputs, ids), refused: true };
    throw e;
  }
}

/** What a sketch's outline and regions are made from: a sketch's content, or a kept shape. */
type SketchShape = Pick<Sketch, "points" | "curves" | "projected">;

/** Region `region` among a sketch's regions `now` (`regionAfter`), `was` what the sketch was when it last made it (undefined: not known, or as it is now). */
const regionIn = (kernel: KernelCalls, now: RegionList, region: RegionRef, was?: SketchShape): Promise<SketchRegion | undefined> =>
  regionAfter(now, region, async () => {
    if (was === undefined || projectedOpen(was) !== null) return undefined;
    const c = sketchCurves(was);
    return { regions: (await kernel.call("sketch_regions", c.lines, c.circles, c.arcs)).regions, ids: idsOf(was) };
  });

/**
 * Region `region` of a sketch as its points and curves make it now
 * (regions.ts `regionNow`): `region` itself when it already says so, or
 * when it is not found. Asked of the kernel as `outlineOf` asks, so a
 * settle that asked for the outline already has the answer.
 */
async function regionToday(kernel: KernelCalls, content: SketchShape, region: RegionRef, was?: SketchShape): Promise<RegionRef> {
  const c = sketchCurves(content);
  const { regions } = await kernel.call("sketch_regions", c.lines, c.circles, c.arcs);
  const found = await regionIn(kernel, { regions, ids: idsOf(content) }, region, was);
  return found === undefined ? region : (regionNow(regions, idsOf(content), region, found) ?? region);
}

/** A sketch's content as it is now, or undefined when it is gone. */
const contentOf = (doc: DesignDocument, id: string): Sketch | undefined => doc.sketches.find((s) => s.id === id);

/** A document's timeline items and sketches by id (each id's first), so a rebuild looks each up in one step (security audit S2). */
export interface DocIndex {
  items: Map<string, Feature>;
  sketches: Map<string, Sketch>;
}

export function indexOf(doc: DesignDocument): DocIndex {
  const items = new Map<string, Feature>();
  for (const f of doc.timeline.features) if (!items.has(f.id)) items.set(f.id, f);
  const sketches = new Map<string, Sketch>();
  for (const s of doc.sketches) if (!sketches.has(s.id)) sketches.set(s.id, s);
  return { items, sketches };
}

/**
 * `kernel` with the outline of every sketch an extrude in `docs` uses (and
 * every kept shape) asked at once, before anything waits on one: asked one
 * after another, each waited a round trip to the kernel's worker, which a
 * busy page stretches to a frame, so a big file took minutes (security
 * audit S2). The same curves asked again get the same answer; the kernel's
 * work is the same, only the waiting goes.
 */
function outlinesAtOnce(kernel: KernelCalls, docs: DesignDocument[], timing?: ItemTiming): KernelCalls {
  const asked = new Map<string, ReturnType<KernelCalls["call"]>>();
  /** `item`: the timeline item it is asked ahead for, whose build time it counts in (build-times.ts). */
  const ask = (args: unknown[], op: "sketch_outline" | "sketch_regions" = "sketch_outline", item?: string) => {
    const key = op + JSON.stringify(args);
    let answer = asked.get(key);
    if (answer === undefined) {
      if (item !== undefined) timing?.owns(args[0], item);
      answer = (kernel.call as (op: string, ...a: unknown[]) => ReturnType<KernelCalls["call"]>)(op, ...args);
      answer.catch(() => {}); // a refusal is read by whoever asks for it; one nobody asks for is not an error
      asked.set(key, answer);
    }
    return answer;
  };
  const curvesOf = (content: KeptShape & Pick<Sketch, "projected">) => {
    const c = sketchCurves(content);
    return [c.lines, c.circles, c.arcs];
  };
  for (const doc of docs) {
    const { sketches } = indexOf(doc);
    for (const item of doc.timeline.features.filter(isSketchExtrude)) {
      for (const f of profileParts(item)) {
        const op = regionOf(f) === undefined ? "sketch_outline" : "sketch_regions";
        const content = sketches.get(f.intent.parameters.sketch as string);
        if (content !== undefined) ask(curvesOf(content), op, item.id);
        const kept = keptOf(doc, f);
        if (kept !== undefined) ask(curvesOf(kept), op, item.id);
      }
    }
  }
  return { call: ((op: string, ...args: unknown[]) => (op === "sketch_outline" || op === "sketch_regions" ? ask(args, op) : (kernel.call as (op: string, ...a: unknown[]) => unknown)(op, ...args))) as KernelCalls["call"] };
}

/**
 * The region an extrude of a sketch's one outline (no `region`: Design
 * data before version 9, or an assistant's extrude) takes when an edit
 * from `before` to `after` stops the sketch making one outline but leaves
 * that outline whole as a region's outside, every curve of the sketch
 * round some region (issue #541: a circle drawn inside the square, or a
 * loop beside it; a stray or loose curve is not): the one region `before` made,
 * found in `after` by the very same loop of curves and extrudable, so the
 * extrude goes on as an extrude with that region picked does (the hole
 * cut, the loop beside it left out). Undefined otherwise (the loop broken,
 * crossed or changed: the extrude keeps its last shape as before), and
 * for curves the kernel refuses outright.
 */
async function outlineRegion(kernel: KernelCalls, before: DesignDocument, after: DesignDocument, sketchId: string): Promise<RegionRef | undefined> {
  const was = contentOf(before, sketchId);
  const now = contentOf(after, sketchId);
  if (was === undefined || now === undefined || !(await makesOutline(kernel, before, sketchId))) return undefined;
  const regions = async (content: Sketch) => {
    const c = sketchCurves(content);
    return (await kernel.call("sketch_regions", c.lines, c.circles, c.arcs)).regions;
  };
  try {
    const one = await regions(was);
    if (one.length !== 1 || !one[0].extrudes) return undefined;
    const ref = regionRef(one[0], regionCurveIds(was));
    const ids = regionCurveIds(now);
    const all = await regions(now);
    // Only a sketch made wholly of closed loops: a loose or stray curve still breaks the one outline, as before (the owner's rule, 25a).
    const round = new Set(all.flatMap((r) => regionName(r, ids) ?? []).map((p) => p.curve));
    if (![...ids.line, ...ids.arc, ...ids.circle].every((id) => round.has(id))) return undefined;
    const found = findRegion(all, ids, ref);
    const name = found === undefined ? null : regionName(found, ids);
    return found?.extrudes === true && name !== null && sameLoop(name, ref.outer) ? ref : undefined;
  } catch (e) {
    if (e instanceof KernelError && e.kind === "invalid-input") return undefined;
    throw e;
  }
}

/** Extrude `f` extruding `region` (`outlineRegion`), or `f` itself when there is none. */
const withRegion = (f: Feature, region: RegionRef | undefined): Feature => (region === undefined ? f : { ...f, intent: { ...f.intent, parameters: { ...f.intent.parameters, region } } });

/**
 * An extrude with its `more` profiles' regions as the sketch makes them now (SL #611 C3), by their places in `more`;
 * one that would then be the same profile as another of its profiles is left as it was (the reader refuses a profile
 * twice).
 */
function withMoreRegions(f: Feature, regions: ReadonlyMap<number, RegionRef> | undefined): Feature {
  if (regions === undefined || regions.size === 0) return f;
  const more = moreProfiles(f).map((p, k) => (regions.has(k) ? { ...p, region: regions.get(k)! } : p));
  const first: ProfileRef = { sketch: f.intent.parameters.sketch as string, ...(regionOf(f) ? { region: regionOf(f)! } : {}) };
  const all = [first, ...more];
  const kept = more.map((p, k) => (regions.has(k) && all.some((q, j) => j !== k + 1 && sameProfile(p, q)) ? moreProfiles(f)[k] : p));
  return { ...f, intent: { ...f.intent, parameters: { ...f.intent.parameters, more: kept } } };
}

/** Whether a sketch makes an outline now, or the extrude's region (suppression and the marker don't count): the owner's "lost" is its opposite. */
async function makesOutline(kernel: KernelCalls, doc: DesignDocument, sketchId: string, region?: RegionRef, was?: SketchShape): Promise<boolean> {
  const content = contentOf(doc, sketchId);
  return content !== undefined && "outline" in (await outlineOf(kernel, content, region, was));
}

/**
 * The document after an edit from `before` to `after`, with the owner's
 * rule applied: an extrude whose sketch is lost in `after` keeps the
 * sketch's points and curves from `before` (if it made an outline there
 * and the extrude has no kept shape yet), and where it lay when not on XY;
 * one whose sketch makes an outline forgets its kept shape, and saves its
 * region (step 48) as the sketch makes it now, its curves and centroid
 * (`regionNow`: the timeline hunt of 2026-11-11). From step 26c
 * a sketch on a face whose name finds no face or two in `after` holds the
 * placement it had in `before` (if it holds none yet), and forgets it once
 * its face is back; from 26f, each point pinned to its face's edge goes
 * where that edge is now, judged the same way (`follow`), and stays
 * where it was when the edge is gone; from 27d each projection likewise. The same rules as the model's `settle`: suppression
 * and the marker don't count, so a greyed sketch keeps nothing while its
 * face is there, and one whose face went while it was greyed keeps where
 * it was. Only a followed point of a sketch that builds with the
 * suppressed items off follows its edge as built so, as the rebuild draws
 * it (hunt 11-11, #540 item 2). `after` itself when nothing changes.
 *
 * Placing face sketches builds bodies: on `cache` when given (it may be
 * the one drawn from, even while it rebuilds: bodies built already are
 * reused, and the ones this settle built and no rebuild keeps are freed
 * after, `BodyCache.using`), else on one of its own, freed after.
 */
export async function settleKept(calls: KernelCalls, before: DesignDocument, after: DesignDocument, cache?: BodyCache): Promise<DesignDocument> {
  // Every outline `after` needs asked at once; `before`'s, needed only for a sketch just lost, as they come.
  const kernel = outlinesAtOnce(calls, [after]);
  const bodies = cache ?? BodyCache.ofItsOwn(calls);
  const placed = (doc: DesignDocument) => placeOpen(doc, bodies, kernel);
  let was: Promise<Record<string, FeatureResult>> | undefined;
  /**
   * Where a face sketch lay in `before` with nothing suppressed and no
   * marker. One that failed there (the kernel failed it: it is placed or
   * held otherwise, never failed for its own sake) lay somewhere this
   * can't tell, so the settle fails, and the edit with it, rather than
   * keep a shape with no place (T6b: a sketch deleted while its face's
   * view failed once kept its extrude's shape on XY, not on the face).
   */
  const wasAt = async (id: string) => {
    was ??= placed(before);
    const r = (await was)[id];
    if (r?.status === "failed") throw new Error(r.message);
    return r?.status === "built" ? r.placement : undefined;
  };
  // Its own cache is closed after: a body the kernel failed to free is tried once more then (T6b).
  const own = cache === undefined;
  const settling = bodies.using(async () => {
    const beforeItems = indexOf(before).items;
    // Each profile as it was before the edit and as the edit left it, by its kept shape's key: `lastMade` compares the two.
    const partsOf = (d: DesignDocument) => new Map(d.timeline.features.filter(isSketchExtrude).flatMap((x) => profileParts(x).map((part) => [part.id, part] as const)));
    const [wasParts, isParts] = [partsOf(before), partsOf(after)];
    /**
     * The sketch of profile `f` when it last made the region `f` extrudes (bug-reports #61 L4-2), so no region that was
     * beside it then is taken for it: the shape kept in `before` when it was lost there already, else the sketch in
     * `before`; undefined for an extrude that is new or was given another region by this edit, which holds a region of
     * the sketch as it is.
     */
    const lastMade = (f: Feature): SketchShape | undefined => {
      const old = wasParts.get(f.id);
      const same = old !== undefined && old.intent.parameters.sketch === f.intent.parameters.sketch && JSON.stringify(regionOf(old)) === JSON.stringify(regionOf(isParts.get(f.id)!));
      return same ? (keptOf(before, old) ?? contentOf(before, f.intent.parameters.sketch as string)) : undefined;
    };
    /**
     * `doc` (`after`, its pinned points and projected edges followed so far)
     * with its kept shapes settled: judged on the points as they now lie, so a
     * sketch a followed point makes cross itself is lost too (hunt A, 2026-11-04:
     * judged before the points followed, it kept nothing and its extrude failed).
     */
    const keepLost = async (doc: DesignDocument): Promise<DesignDocument> => {
      const next: Record<string, KeptShape> = {};
      // Each extrude whose sketch makes its region saves the region as it is now (regions.ts `regionNow`).
      const regions = new Map<string, RegionRef>();
      // Each profile of each extrude (version 18: several), its kept shape its own, filed by the extrude and its place
      // among the profiles (`keptKey`, version 20, SL #632: two profiles of one sketch each keep the shape they were lost
      // with). Every profile has its region brought up to date here (SL #611 C3: a `more` profile's too, saved at its
      // place in `more`, `moreRegions`).
      const own = new Set<Feature>(doc.timeline.features);
      const moreRegions = new Map<string, Map<number, RegionRef>>();
      const parts = doc.timeline.features.filter(isSketchExtrude).flatMap((x) => profileParts(x).map((part, k) => ({ part, k: k - 1, item: x.id })));
      for (const { part: f, k, item } of parts) {
        const sketch = f.intent.parameters.sketch as string;
        const made = lastMade(f);
        if (await makesOutline(kernel, doc, sketch, regionOf(f), made)) {
          const region = regionOf(f);
          const now = region && (await regionToday(kernel, contentOf(doc, sketch)!, region, made));
          if (now && now !== region) {
            if (k < 0) regions.set(item, now);
            else moreRegions.set(item, new Map([...(moreRegions.get(item) ?? []), [k, now]]));
          }
          continue;
        }
        if (Object.hasOwn(next, f.id)) continue;
        const first = own.has(f);
        const had = keptOf(after, f);
        const was = contentOf(before, sketch);
        // Issue #541: an extrude of the one outline whose outline is still there whole, as a region's outside, takes that region.
        const region = first && had === undefined && regionOf(f) === undefined ? await outlineRegion(kernel, before, doc, sketch) : undefined;
        if (region !== undefined) regions.set(f.id, region);
        // Lost by this edit (it made its outline in `before`): its shape in `before`, even when a shape is filed for it
        // already (a version 18 file's shape shared with another profile of its sketch, copied to each when read, SL #632);
        // lost before it: the shape it keeps.
        else if (was !== undefined && (await makesOutline(kernel, before, sketch, regionOf(f), made))) {
          const item = beforeItems.get(sketch)!;
          const placement = isPlacedSketch(item) ? await wasAt(sketch) : (originPlacement(item) ?? undefined);
          const shape = keptCurves(was);
          next[f.id] = placement ? { ...shape, placement, ...(!isPlacedSketch(item) && { origin: true as const }) } : shape;
        } else if (had !== undefined) next[f.id] = had;
      }
      const moved = regions.size > 0 || moreRegions.size > 0;
      const { kept: old, ...rest } = !moved ? doc : { ...doc, timeline: { ...doc.timeline, features: doc.timeline.features.map((f) => withMoreRegions(withRegion(f, regions.get(f.id)), moreRegions.get(f.id))) } };
      if (!moved && JSON.stringify(old ?? {}) === JSON.stringify(next)) return doc;
      return Object.keys(next).length === 0 ? rest : { ...rest, kept: next };
    };
    let doc = await keepLost(after);
    const faces = doc.timeline.features.filter((f) => placedOnBodies(doc, f)).length;
    if (faces === 0) return doc;
    // Held placements and followed points, decided on the document with its kept shapes settled, pass after pass on the
    // design the last pass made, until nothing changes: a sketch held, or a point followed, moves what is built on it, so
    // a sketch on that (and its points) is placed right only on the next pass (hunt 26g: one pass placed them on the
    // body built at the held sketch's first-drawn frame). Each pass settles one more sketch of a chain, so at most one
    // per face sketch, and a last to see nothing change. The kept shapes are decided again on each pass's design.
    for (let pass = 0; pass <= faces; pass++) {
      const now = await placed(doc);
      // Pinned points follow their bodies as the rebuild draws them, an earlier suppressed Move left off (hunt 11-11, #540
      // item 2: followed with it on, every edit in the sketch threw a point to where the Move would put it, and the rebuild
      // put it back); a sketch that isn't built that way (itself suppressed or greyed) as it would be with everything on.
      const drawn = doc.timeline.features.some((f) => f.suppressed) ? await placeOpen(doc, bodies, kernel, true) : now;
      const pinsOf = (id: string) => (drawn[id]?.status === "built" ? drawn[id] : now[id]);
      let changed = false;
      const sketches: Sketch[] = [];
      for (const content of doc.sketches) {
        const r = now[content.id];
        if (content.face === undefined || r?.status !== "built") {
          // 27c: a sketch on an origin plane with pinned points follows them too.
          const followed = content.face === undefined ? followedSketch(content, pinsOf(content.id)) : content;
          changed ||= followed !== content;
          sketches.push(followed);
          continue;
        }
        const { held, ...face } = content.face;
        let keep = held;
        let side = face.side;
        // 35f1e: a sketch on a piece of its split face is placed there, so it holds nothing.
        if (r.plane === undefined || r.plane.cause === "plane-split") keep = undefined;
        else if (held === undefined) {
          // The plane and its side from the same rebuild (private bug-reports #21): the side alone was as last shown, so a
          // sketch lost while a Combine that turned its face round was suppressed held that plane facing the other way.
          const last = await wasAt(content.id);
          keep = last?.plane;
          side = last?.side ?? side;
        }
        changed ||= keep !== held;
        const settled = keep === held ? content : { ...content, face: keep ? { ...face, side, held: keep } : face };
        // Step 26f: each pinned point that found its edge goes where the edge is now; one that didn't stays where it was.
        const followed = followedSketch(settled, pinsOf(content.id));
        changed ||= followed !== settled;
        sketches.push(followed);
      }
      if (!changed) return doc;
      // Kept shapes again, on the points as they now lie: a followed point can lose a sketch, or find its outline again.
      doc = await keepLost({ ...doc, sketches });
    }
    return doc;
  });
  return own ? settling.finally(() => bodies.close()) : settling;
}

/**
 * What an extrude keeps of a sketch it loses: its points and curves, or
 * from 27d, for a sketch with projections, the curves its outline was made
 * of (`profileCurves`) and the points they are drawn from, each now an
 * ordinary curve of the kept shape (a kept shape follows nothing).
 */
function keptCurves(was: Sketch): KeptShape {
  if (!was.projected) return { points: was.points, curves: was.curves };
  const curves = profileCurves(was);
  const used = new Set(curves.flatMap((c) => (c.kind === "line" ? [c.start, c.end] : c.kind === "circle" ? [c.centre] : [c.start, c.end, c.centre])));
  return { points: was.points.filter((p) => used.has(p.id)), curves };
}

/** Whether a sketch follows a body: points pinned to edges (27c), or edges projected (27d). */
const follows = (content: Sketch | undefined): boolean => content?.pins !== undefined || content?.projected !== undefined;

/** Whether sketch item `f` lies on or follows a body: on a face (26c), or with points pinned to edges (27c) or edges projected (27d). */
export const placedOnBodies = (doc: DesignDocument, f: Feature): boolean => isFaceSketch(f) || (isSketchItem(f) && follows(doc.sketches.find((s) => s.id === f.id)));

/**
 * Whether settling an edit from `before` (a settled design) to `after` can
 * change what an extrude keeps (`settleKept`) in a design with no sketch
 * placed on bodies: only when an extrude asks for another outline than
 * before, because it names another region (Edit feature's region pick,
 * timeline hunt 2026-11-11: the sketch makes the new region, so the shape
 * kept for the old one is forgotten) or its sketch's points or curves
 * changed. A new extrude of an unchanged sketch asks nothing new; one whose
 * sketch is gone and that keeps a shape already is settled (a delete settles
 * itself before it is recorded). Asks the kernel nothing.
 */
export function keptUnsettled(before: DesignDocument, after: DesignDocument): boolean {
  const drawn = (doc: DesignDocument, id: string) => doc.sketches.find((s) => s.id === id);
  const was = new Map(before.timeline.features.map((f) => [f.id, f]));
  // Every profile (version 18: several, `profileParts`; SL #611, broken-solids hunt A7: only the first was looked at).
  return after.timeline.features.some((whole) => {
    if (!isSketchExtrude(whole)) return false;
    const was0 = was.get(whole.id);
    const olds = was0 === undefined ? [] : profileParts(was0);
    if (was0 !== undefined && JSON.stringify(moreProfiles(was0)) !== JSON.stringify(moreProfiles(whole))) return true;
    return profileParts(whole).some((f, k) => {
      const old = olds[k];
      if (old !== undefined && JSON.stringify(regionOf(old)) !== JSON.stringify(regionOf(f))) return true;
      const now = drawn(after, f.intent.parameters.sketch as string);
      const then = drawn(before, (old ?? f).intent.parameters.sketch as string);
      if (now === then || (now !== undefined && then !== undefined && now.points === then.points && now.curves === then.curves && now.projected === then.projected)) return false;
      return now !== undefined || keptOf(after, f) === undefined;
    });
  });
}

/**
 * Every item of `doc` up to its last sketch on a face or with pins,
 * built with nothing suppressed and no marker, without freeing anything:
 * where each face sketch would lie, and each pinned point would be, with
 * everything on (none for a document without one). With `suppressed`
 * the suppressed items stay off (the marker still doesn't count): where
 * each pinned point is drawn (hunt 11-11, #540 item 2).
 */
async function placeOpen(doc: DesignDocument, cache: BodyCache, kernel: KernelCalls, suppressed = false): Promise<Record<string, FeatureResult>> {
  const last = doc.timeline.features.filter((f) => placedOnBodies(doc, f)).at(-1);
  if (last === undefined) return {};
  const features = suppressed ? doc.timeline.features : doc.timeline.features.map((f) => (f.suppressed ? { ...f, suppressed: false } : f));
  return (await buildTimeline({ ...doc, timeline: { features, marker: last.id } }, cache, kernel)).results;
}

/**
 * Rebuilds every feature in order with bodies from `cache`, then frees
 * every body no feature holds. Sketch items build no body; a solid
 * feature's result is its handle or why it has none.
 */
export async function rebuildTimeline(doc: DesignDocument, cache: BodyCache, calls: KernelCalls, slow?: SlowItems, timing?: ItemTiming): Promise<TimelineBuild> {
  // Build times (build-times.ts): only listened to, so what is built is the same with or without them.
  const stop = timing ? calls.onTimed?.((call) => timing.heard(call)) : undefined;
  try {
    return await cache.using(async () => {
      const build = await buildTimeline(doc, cache, calls, slow, timing);
      await cache.keepOnly(handlesOf(build));
      return build;
    });
  } finally {
    stop?.();
  }
}

/** The bodies a rebuild holds: each body as built, and those the Moves hold as they were before them. */
const handlesOf = (build: TimelineBuild): BodyHandle[] => [
  ...Object.values(build.bodies).map((b) => b.handle),
  ...Object.values(build.results).flatMap((r) => (r.status === "built" || r.status === "failed" ? (r.holds ?? []) : [])),
];

/** `rebuildTimeline` without freeing anything: every result, its bodies in `cache` with whatever else is there. */
async function buildTimeline(doc: DesignDocument, cache: BodyCache, calls: KernelCalls, slow?: SlowItems, timing?: ItemTiming): Promise<TimelineBuild> {
  const kernel = outlinesAtOnce(calls, [doc], timing);
  const index = indexOf(doc);
  // 35d4: an item that took too long is failed below without asking the kernel, so nothing of it is asked ahead either.
  const leftOut = slow?.leftOut(doc) ?? new Map<string, string>(); // and one the kernel stopped on
  const skipped = new Set(slow ? doc.timeline.features.filter((f) => leftOut.has(f.id) || slow.has(doc, f)) : []);
  const ahead = bodiesAtOnce(doc, cache, kernel, index, skipped, timing);
  // No prototype: every id is an entry, even one named like an object's own (results["__proto__"], re-check N1).
  const results: Record<string, FeatureResult> = Object.create(null);
  const bodies: Bodies = Object.create(null);
  const { features, marker } = doc.timeline;
  let rolled = marker === "start";
  // The kernel stopped under this build: its bodies are gone and the design is built again (`SlowItems`), so nothing
  // more is asked of the fresh kernel here, which the next item would only stop too.
  let over = false;
  let stop: Feature | null = null;
  for (const f of features) {
    if (rolled) results[f.id] = { status: "rolled-back" };
    else if (f.suppressed) results[f.id] = { status: "suppressed" };
    else if (leftOut.has(f.id)) results[f.id] = { status: "failed", cause: "stopped", message: leftOut.get(f.id)! };
    else if (skipped.has(f)) results[f.id] = { status: "failed", cause: "timed-out", message: tookTooLong(f.provenance.self.label) };
    else if (ahead.stopped.has(f)) {
      over = slow !== undefined;
      results[f.id] = { status: "failed", cause: "stopped", message: stoppedOn(f.provenance.self.label) };
    } else if (over) results[f.id] = { status: "failed", cause: "error", message: KERNEL_RESTARTED };
    else if (ahead.slow.has(f)) {
      // Its body, asked ahead, took too long while an item before it was built: asked again it would stop the fresh kernel too.
      slow?.note(doc, f);
      results[f.id] = { status: "failed", cause: "timed-out", message: tookTooLong(f.provenance.self.label) };
    } else {
      timing?.enter(f.id);
      try {
        const r = await buildFeature(doc, f, results, bodies, cache, kernel, index);
        if (r.status === "failed" && r.cause === "timed-out") slow?.note(doc, f);
        if (r.status === "failed" && r.cause === "stopped") [stop, over] = [f, slow !== undefined];
        results[f.id] = r;
      } finally {
        timing?.leave();
      }
    }
    if (marker === f.id) rolled = true;
  }
  for (const f of ahead.stopped) stop = f; // one kernel, one stop
  if (stop !== null) slow?.noteStop(doc, stop);
  return { order: features.map((f) => f.id), results, bodies };
}

const words = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * Asks the kernel for every body the loop below will build, at once and
 * in timeline order, without waiting: built one after another, each waited
 * a round trip, so a big file took minutes (security audit S2). Only the
 * items that build (`buildingItems`) with a spec that reads are asked, the
 * very bodies `buildFeature` asks for, so nothing extra is built; the loop
 * then finds each one asked or answered (`BodyCache.body`). A refusal is
 * read there, with its words. Returns the items whose ask took too long
 * (35d4) and those the kernel stopped on, filled as the answers come: such an ask is gone from the cache
 * by the time the loop reaches its item, and asked again would run on the
 * fresh kernel, as long.
 */
function bodiesAtOnce(doc: DesignDocument, cache: BodyCache, kernel: KernelCalls, index: DocIndex, skipped: ReadonlySet<Feature>, timing?: ItemTiming): { slow: Set<Feature>; stopped: Set<Feature> } {
  const slow = new Set<Feature>();
  const stopped = new Set<Feature>();
  const building = buildingItems(doc);
  for (const f of doc.timeline.features) {
    // A profile size outside the limits is never asked for (the kernel built a negative one mirrored): `buildFeature` fails it.
    if (!ownShape(f) || !building.has(f) || skipped.has(f) || profileSizeRefused(doc, f) !== null) continue;
    // A sketch on a face is placed on its face as built, and a pinned point (27c) follows its body, so its extrude waits for the loop.
    const on = isSketchExtrude(f) ? index.items.get(f.intent.parameters.sketch as string) : undefined;
    if (on !== undefined && (isPlacedSketch(on) || follows(index.sketches.get(on.id)))) continue;
    // Through all (version 23), through one wall or up to a face (version 37): its length is the bodies' before it, known only in the loop.
    if (isSketchExtrude(f) && endIsFound(f.intent.parameters)) continue;
    // Each body asked for is put down to its item's build time (build-times.ts), whenever its answer comes.
    const asked = (spec: BodySpec) => {
      timing?.owns(spec, f.id);
      return cache.body(spec);
    };
    const ask = isSketchExtrude(f)
      ? extrudeSpec(kernel, doc, f, index, on && originPlacement(on)).then((made) => ("status" in made ? undefined : asked(made.spec)))
      : Promise.resolve().then(() => asked(specOf(doc, f)));
    ask.catch((e) => void (timedOut(e) ? slow.add(f) : stoppedKernel(e) && stopped.add(f)));
  }
  return { slow, stopped };
}

/** Whether sketch item `f` is placed by the rebuild: on a face (26c) or on a construction plane (59a3), never on an origin plane. */
export const isPlacedSketch = (f: Feature): boolean => isFaceSketch(f) || (isSketchItem(f) && isConstructPlane(f.intent.parameters.plane));

/** Where a sketch on an origin plane lies; null for XY, where an extrude is built as before 26c, with no frame. */
const originPlacement = (item: Feature): SketchPlacement | null => (item.intent.parameters.plane === "XY" ? null : { plane: planeOf(item.intent.parameters.plane as SketchPlane), side: 1 });

const XY_PLACEMENT: SketchPlacement = { plane: planeOf("XY"), side: 1 };

/**
 * A sketch item's result: where it lies. On an origin plane, that plane.
 * On a face (rule 8): greyed while the face's feature is suppressed or
 * greyed (Q3); else the face its name finds on that feature's body, as
 * built just before, with the frame drawn carried by the Moves since
 * (35e2h) and turned onto it (`frameNow`);
 * else held (the placement kept by `settleKept`, or the frame as drawn
 * when a file has none) with "plane lost" (no face of that name, the
 * feature gone or not built, or the face no longer flat) or "plane
 * ambiguous" (two or more faces would have the name; never one of them).
 * From 27c, on any plane, greyed too while a feature a pin names is (rule
 * 13, after the face's own; from 27d a projection's too), and placed, its
 * pinned points and projections followed (`follow`); held, they are not judged (the plane's warning says it
 * all, as the naming model's rule 10).
 */
/**
 * An extrude's later profile's cap (version 18) as a file saved before
 * SL #632 named it: every profile's caps were "start" and "end", told
 * apart by a tag of the faces round each (rule 3), so a profile's cap was
 * `name` tagged with its sides' names. Since then a profile k after the
 * first names its caps `start:k` and `end:k` (naming.ts `nameBody`); the
 * cap of that kind whose bordering faces are exactly the tag's names, or
 * null when none is (the name is read as it is).
 */
function profileCapNamed(list: readonly NamedBody[], name: string, tag: readonly string[]): string | null {
  if (!/\/(start|end)$/.test(name)) return null;
  const want = [...tag].sort().join(",");
  for (const b of list) {
    for (let i = 0; i < b.faces.length; i++) {
      const cap = b.faces[i].names.find((n) => n.startsWith(`${name}:`) && /^\d+$/.test(n.slice(name.length + 1)));
      if (cap === undefined) continue;
      const round = new Set<string>();
      for (const pair of b.view.edge_faces) {
        if (pair === null || !pair.includes(i)) continue;
        const other = b.faces[pair[0] === i ? pair[1] : pair[0]]?.names[0];
        if (other !== undefined) round.add(other);
      }
      if ([...round].sort().join(",") === want) return cap;
    }
  }
  return null;
}

async function placeSketch(f: Feature, done: Record<string, FeatureResult>, bodies: Bodies, cache: BodyCache, index: DocIndex, kernel: KernelCalls): Promise<FeatureResult> {
  const content = index.sketches.get(f.id)!;
  const featureId = isFaceSketch(f) ? faceFeature(f.intent.parameters.plane as string)! : null;
  // Q3 and rule 13: the face's feature first, then each a pin names, then each a projection names (27d), in order; not one only lined up with (`sketchNeeds`).
  for (const id of sketchNeeds(f, content)) {
    const on = done[id];
    if (on?.status === "suppressed") return { status: "greyed", by: id };
    if (on?.status === "greyed") return { status: "greyed", by: on.by };
  }
  const construct = constructPlaneItem(f.intent.parameters.plane);
  if (construct !== null) {
    const placement = constructPlacement(f, content, construct, done, index);
    return { status: "built", ...placement, ...(await follow(f, index, done, bodies, cache, placement.placement.plane, null, kernel)) };
  }
  if (featureId === null) {
    const placement = originPlacement(f) ?? XY_PLACEMENT;
    return { status: "built", placement, ...(await follow(f, index, done, bodies, cache, placement.plane, null, kernel)) };
  }
  const plane = f.intent.parameters.plane as string;
  const p = content.face!;
  let cause: PlaneWarning["cause"] = "plane-lost";
  // SL #759 item 4: a sketch drawn before version 30 recorded its body frame without the base its face's body frame
  // starts from now, so it is carried by that frame without it, exactly as before (`offBase`).
  // Bug-reports #61 L3-4: likewise one drawn on a Chamfer's face before version 33, by the Moves after the Chamfer alone.
  const carriedBy = (at: BodyFrame | null): BodyFrame | null => {
    const now = at?.chamfer !== undefined && p.unchamfered === true ? offChamfer(at) : at;
    return now !== null && p.unbased === true ? offBase(now) : now;
  };
  // Its points follow nothing while it is held, but its constraints are judged as on any plane, so a sketch left unsolved
  // keeps saying so when its body is deleted (bug-reports #75 M8-3).
  const held = async (): Promise<FeatureResult> => {
    const unsolved = hasSolving(content) ? await stillSolved(kernel, content, f.provenance.self.label) : null;
    return { status: "built", placement: { plane: squared(p.held ?? p.frame)!, side: p.side }, plane: { cause, face: plane, message: planeWords(cause, f.provenance.self.label) }, ...(unsolved && { constraints: unsolved }) };
  };
  const place = async (on: BuiltBody, view: BodyView, face: number, split: boolean, whole = false, name?: string): Promise<FeatureResult> => {
    // 35e2h: carried first by what the Moves before it did to the body since the sketch was drawn (not known before 35e2h: not carried);
    // SL #539: a change of size since by a Scale carries the middle of its own points (not those pinned or projected, which follow
    // edges by name and are written back after, nor those a constraint or arc ties to them, which settling moves: SL #641 item 1;
    // so the middle never moves by settling, and a design saved after a rebuild rebuilds the same) as the body's point under it,
    // its sizes kept. None left (every point follows or is tied to one that does): carried as a sketch drawn before the rule.
    // SL #583 item 3: drawn on a Cut's wall (its name's face turned round) and found now as that face itself (the Combine
    // made a Join or Intersect, or suppressed), or the other way about: not the face it was drawn on, which is gone. A
    // sketch from before version 19 records neither, and is placed as before.
    if (p.reversed !== undefined && (on.reversed?.[face] ?? false) !== p.reversed) return held();
    // SL #707: carried by the input face its name names (on a face merged from level faces, that input's own frame, as it
    // was drawn with); one drawn before version 22 (`first`) recorded the merged face's first input's, and is carried by it.
    const now = name === undefined || p.first === true ? frameOfFace(on, face) : namedFrame(on, face, name);
    const anchor = sketchMiddle(squared(p.frame)!, ownPoints(content));
    const carry = p.body === undefined ? null : carried(p.body, carriedBy(now) ?? undefined, anchor);
    const outward = view.face_normals[face]!;
    const at = frameNow(squared(p.frame)!, outward, view.face_centroids[face], carry);
    // Its face turned round since (an extrude flipped, bug-reports #75): it turns with it, but for one from before version 38.
    const faces = sideNow(at, outward);
    const placement = { plane: at, side: p.sided === true ? p.side : faces };
    const turned = faces === p.side ? p.sided === true && { unsided: true as const } : p.sided !== true && { side: faces };
    const warn = split ? { plane: { cause: "plane-split" as const, face: plane, message: planeWords("plane-split", f.provenance.self.label, whole) } } : {};
    // SL #759 item 2: the mark from before version 22 changes nothing while no face built holds the sketch's name as an
    // input face that is not its first, so `followedDoc` takes it off (`unmark`) and a later merge carries the sketch by
    // the part it was drawn on, as one drawn today. The version 21 upgrade marks every face sketch; most were never on a
    // merged face.
    const unmark = p.first === true && (name === undefined || !Object.values(bodies).some((b) => b.named?.faces.some((x) => (x.origins?.findIndex((o) => o.names.includes(name)) ?? -1) > 0)));
    // SL #759 item 4: the mark from before version 30 goes once its body frame can be written as today's rule records it
    // (`onBase`), carrying it the same way: always, but for a change of size the sketch's anchor doesn't take (no points
    // of its own, or drawn before SL #539), which today's rule would take about the base's origin; then it keeps the mark.
    // The mark from before version 33 goes the same way, from the chamfered body's frame (`onChamfer`), which holds that
    // body's own base already.
    const chamfer = p.unchamfered === true ? now?.chamfer : undefined;
    const base = chamfer === undefined && p.unbased === true ? now?.base : undefined;
    const sized = (anchor !== undefined && p.body?.size !== undefined) || (carriedBy(now)?.size ?? 1) === (p.body?.size ?? 1);
    const marked = p.unbased === true || p.unchamfered === true;
    const rebased = !marked || p.body === undefined ? undefined : chamfer === undefined && base === undefined ? p.body : !sized ? undefined : chamfer !== undefined ? onChamfer(p.body, chamfer) : onBase(p.body, base!);
    return { status: "built", placement, ...warn, ...(unmark && { unmark: true as const }), ...(rebased && { rebased }), ...turned, ...(await follow(f, index, done, bodies, cache, placement.plane, featureId, kernel)) };
  };
  // SL #430: a reference made on a piece (it holds a tag) is read by rule 3 even when no Combine is built now (the one
  // that split its face suppressed, or no longer touching): found on the face whole again, with a warning when that face
  // has neither its tag nor its origin, as while one is. Read as a plain name it was placed silently.
  if (Object.values(bodies).some((b) => b.named !== undefined) || readDesignReference(faceReference(plane))?.tag !== undefined) {
    // 35f1e, rule 3: once a Combine built, the face is found by its name on every body built so far: the one face carrying
    // it, the piece with its tag, or (made on a whole face now split) the piece holding the origin it was drawn with,
    // else the largest, with a warning; two alike are never guessed between. The made order is not read here (0).
    const ids = Object.keys(bodies);
    const list = await Promise.all(ids.map((id) => namedOf(id, bodies[id], cache, 0)));
    const r = readDesignReference(faceReference(plane))!;
    // SL #632 item 2: a file from before names a later profile's cap "end" tagged by its sides; read as that profile's own name.
    const capNow = r.tag === undefined ? null : profileCapNamed(list, `face:${r.featureId}/${r.part}`, r.tag);
    // SL #707 item 2: a sketch drawn on a whole face now split goes with the piece under its own points (their middle),
    // carried as each piece has moved since it was drawn; the frame's origin (the world's origin seen onto the face) could
    // be under another piece. A sketch with no points of its own, or never carried (no `body`), uses the frame's origin.
    const name = capNow ?? `face:${r.featureId}/${r.part}`;
    const middle = sketchMiddle(squared(p.frame)!, ownPoints(content)) ?? p.frame.origin;
    const originOn = (b: number, i: number): readonly number[] => {
      const built = bodies[ids[b]];
      const move = p.body === undefined ? null : carried(p.body, carriedBy(p.first === true ? frameOfFace(built, i) : namedFrame(built, i, name)) ?? undefined);
      return move === null ? middle : move(middle, false);
    };
    const found = resolveFaceName(list, designNames(list), capNow !== null ? { name: capNow, origin: p.frame.origin, originOn } : { name, ...(r.tag && { tag: r.tag }), origin: p.frame.origin, originOn });
    if ("body" in found && list[found.body].view.face_normals[found.index]) return place(bodies[ids[found.body]], list[found.body].view, found.index, found.warning === "split" || found.warning === "whole", found.warning === "whole", name);
    if ("ambiguous" in found) cause = "plane-ambiguous";
    // A name two faces of its own plain body would share carries on neither (naming.ts): ambiguous, as before a Combine.
    const own = bodies[bodyIdOf(featureId)];
    if ("lost" in found && own !== undefined && own.named === undefined && sharedBy(faceReference(plane), namesOfBody(own, await cache.view(own.handle))) > 1) cause = "plane-ambiguous";
  } else {
    const on = done[featureId]?.status === "built" ? bodies[bodyIdOf(featureId)] : undefined;
    if (on !== undefined) {
      const view = await cache.view(on.handle);
      const names = namesOfBody(on, view);
      const ref = faceReference(plane);
      const face = resolveReference(ref, names);
      if (face !== null && view.face_normals[face]) return place(on, view, face, false);
      if (sharedBy(ref, names) > 1) cause = "plane-ambiguous";
    }
  }
  return held();
}

/**
 * Sketch `content` with each of its pinned points where `r` (its result in
 * a rebuild) found it (26f), and each projection that found its edge where
 * that edge is seen now, a circle's radius too (27d), and a line's corners
 * as they are named now (bug-reports #75 M2-2); `content` itself
 * when nothing moved; and its mark from before version 22 taken off when it changes nothing (`unmark`, SL #759 item 2).
 */
export function followedSketch(content: Sketch, r: FeatureResult | undefined): Sketch {
  if (r?.status !== "built") return content;
  if (r.unmark && content.face?.first === true) {
    const { first: _, ...face } = content.face;
    content = { ...content, face };
  }
  if (r.unsided && content.face?.sided === true) {
    const { sided: _, ...face } = content.face;
    content = { ...content, face };
  }
  // One holding a place keeps the side it holds it on, though its face is found while what took it is suppressed (private bug-reports #21).
  if (r.side !== undefined && content.face !== undefined && content.face.held === undefined && content.face.side !== r.side) content = { ...content, face: { ...content.face, side: r.side } };
  if (r.drawnOn && content.drawn !== undefined && content.drawnOn === undefined) content = { ...content, ...r.drawnOn };
  if (r.rebased && (content.face?.unbased === true || content.face?.unchamfered === true)) {
    const { unbased: _, unchamfered: __, ...face } = content.face;
    content = { ...content, face: { ...face, body: r.rebased } };
  }
  if (!r.pinned && !r.projected) return content;
  const corners = new Map((r.projected ?? []).flatMap((q) => (q.corners ? [[q.id, q.corners] as const] : [])));
  const other = (p: SketchProjection) => corners.has(p.id) && corners.get(p.id)!.some((n, k) => n !== p.corners?.[k]);
  if (content.projected?.some(other)) content = { ...content, projected: content.projected.map((p) => (other(p) ? { ...p, corners: corners.get(p.id)! } : p)) };
  return movedTo(content, [...(r.pinned ?? []), ...(r.projected ?? []).flatMap((q) => q.points), ...(r.solved ?? [])], (r.projected ?? []).flatMap((q) => (q.radius === undefined ? [] : [{ projection: q.id, radius: q.radius }])));
}

/** `content` with these points at these places and these projected circles at these radii; `content` itself when none changes. */
function movedTo(content: Sketch, points: readonly { point: string; at: SketchXY }[], radii: readonly { projection: string; radius: number }[]): Sketch {
  const to = new Map(points.map((p) => [p.point, p.at]));
  const made = new Map((content.projected ?? []).map((q) => [q.id, q.made]));
  const r = new Map(radii.flatMap((x) => (made.has(x.projection) ? [[made.get(x.projection)!, x.radius] as const] : [])));
  const moves = content.points.some((p) => to.has(p.id) && (to.get(p.id)![0] !== p.x || to.get(p.id)![1] !== p.y));
  const grows = content.curves.some((c) => c.kind === "circle" && r.has(c.id) && r.get(c.id) !== c.radius);
  if (!moves && !grows) return content;
  return {
    ...content,
    points: moves ? content.points.map((p) => (to.has(p.id) ? { ...p, x: to.get(p.id)![0], y: to.get(p.id)![1] } : p)) : content.points,
    curves: grows ? content.curves.map((c) => (c.kind === "circle" && r.has(c.id) ? { ...c, radius: r.get(c.id)! } : c)) : content.curves,
  };
}

/**
 * `doc` with every pinned point where `build` (a rebuild of `doc`) found
 * it (26f), or `doc` itself when none moved: what the app takes into the
 * edit's undo step once the edit has rebuilt, so the sketch is drawn, and
 * a point whose edge goes later held, where the point followed to. And
 * each Move holding the new pieces it moved (`takes`, SL #583 item 2).
 */
export function followedDoc(doc: DesignDocument, build: TimelineBuild): DesignDocument {
  let moved = false;
  const sketches = doc.sketches.map((s) => {
    const next = followedSketch(s, build.results[s.id]);
    moved ||= next !== s;
    return next;
  });
  const sketched = moved ? { ...doc, sketches } : doc;
  // A construction made again keeps that answer as its last (step 59a1), where it is held should a name go later.
  const followed = withTakenSplits(withSides(withAnswers(sketched, build), build), build);
  // A Move that moved new pieces of a body it holds (SL #583 item 2) holds them from now on, numbered first as the
  // workspace numbers them (`numberPieces`; its own call after this one gives them their remembered faces), so they
  // stay moved after this rebuild.
  // A Move that is off when a body it holds is first split (suppressed, rolled back by the marker, greyed or failed:
  // SL #624 item 2) moved nothing, so named nothing in `takes`; it holds the whole body all the same, and this rebuild
  // is about to number the new piece, after which no later one could tell it from a piece left unpicked. So it takes
  // the piece now: one split (`from`) from a body it holds, not numbered yet, made by an item before the Move.
  const numbered = followed.bodies === undefined ? null : new Set(followed.bodies.map((b) => b.id));
  const place = new Map(followed.timeline.features.map((f, i) => [f.id, i] as const));
  const takers = followed.timeline.features.flatMap((f) => {
    if (!isMoveItem(f)) return [];
    const r = build.results[f.id];
    if (r?.status === "built") return r.takes !== undefined ? [[f, r.takes] as const] : [];
    if (numbered === null) return [];
    const held = movedBodies(f);
    const takes: string[] = [];
    for (let grew = true; grew; ) {
      grew = false;
      for (const [id, b] of Object.entries(build.bodies)) {
        const made = place.get(bodyItem(id) ?? "");
        if (b.from === undefined || numbered.has(id) || held.includes(id) || takes.includes(id) || made === undefined || made > place.get(f.id)!) continue;
        if (!held.includes(b.from) && !takes.includes(b.from)) continue;
        takes.push(id);
        grew = true;
      }
    }
    return takes.length > 0 ? [[f, takes] as const] : [];
  });
  if (takers.length === 0) return followed;
  let next = numberPieces(followed, Object.keys(build.bodies), new Map(), builtPieceSources(build));
  for (const [f, takes] of takers) next = changedMove(next, f.id, moveValues(f), [...movedBodies(f), ...takes]);
  return next;
}

/** `doc` with each construction's last answer, which way its line runs and the body it goes with, as `build` made it again (not held); `doc` itself when none changed. */
function withAnswers(doc: DesignDocument, build: TimelineBuild): DesignDocument {
  let changed = false;
  const features = doc.timeline.features.map((f) => {
    const r = build.results[f.id];
    if (!isConstructItem(f) || r?.status !== "built" || r.construct === undefined || r.held !== undefined) return f;
    const way = r.way !== undefined && !sameWay(r.way, constructOf(f).way) ? r.way : undefined;
    const { of: _, ...base } = r.base ?? { of: undefined };
    const moved = r.base !== undefined && !sameBase(base as ConstructBase, constructOf(f).base) ? { base: base as ConstructBase } : null;
    if (way === undefined && moved === null && sameAnswer(r.construct, f.intent.parameters.answer)) return f;
    changed = true;
    return { ...f, intent: { ...f.intent, parameters: { ...f.intent.parameters, answer: { ...r.construct }, ...(way && { way: { ...way } }), ...moved } } };
  });
  return changed ? { ...doc, timeline: { ...doc.timeline, features } } : doc;
}

/**
 * `doc` with each item that works on whole bodies (`keepsSplits`) keeping
 * the new pieces of them it took in `build` (splits.ts). One that is off
 * takes them too, made by an item before it, as a Move does: once this
 * rebuild has numbered a piece it can't be told from one left unpicked.
 */
function withTakenSplits(doc: DesignDocument, build: TimelineBuild): DesignDocument {
  const place = new Map(doc.timeline.features.map((f, i) => [f.id, i] as const));
  let changed = false;
  const features = doc.timeline.features.map((f, at) => {
    if (!keepsSplits(f)) return f;
    const r = build.results[f.id];
    const before = () => Object.fromEntries(Object.entries(build.bodies).filter(([id]) => (place.get(bodyItem(id) ?? "") ?? Infinity) < at));
    const fresh = r?.status === "built" ? (r.splits ?? []) : newSplits(doc, f, before());
    if (fresh.length === 0) return f;
    changed = true;
    return { ...f, intent: { ...f.intent, parameters: splitParameters(f.intent.parameters, [...splitsOf(f), ...fresh]) } };
  });
  return changed ? { ...doc, timeline: { ...doc.timeline, features } } : doc;
}

/**
 * The pieces in `bodies` that came off a body item `f` works on since it
 * was made: one split (`from`) off it, or off such a piece, that the design
 * hasn't numbered yet, as a Move takes them (`moveBodies`).
 */
function newSplits(doc: DesignDocument, f: Feature, bodies: Readonly<Bodies>): Split[] {
  if (doc.bodies === undefined) return [];
  const numbered = new Set(doc.bodies.map((b) => b.id));
  const has = new Set(bodiesUsed(f));
  const fresh: Split[] = [];
  for (let grew = true; grew; ) {
    grew = false;
    for (const [piece, b] of Object.entries(bodies)) {
      if (b.from === undefined || numbered.has(piece) || has.has(piece) || !has.has(b.from)) continue;
      has.add(piece);
      fresh.push({ piece, of: b.from });
      grew = true;
    }
  }
  return fresh;
}

/** The pieces item `f` works on beside its bodies: every one it keeps or takes now (`all`, a kept one's place in it never changing), those that are here (`here`: still off a body or a piece it works on; its body whole again, there is none), and the new ones. */
function splitsNow(doc: DesignDocument, f: Feature, bodies: Readonly<Bodies>): { all: Split[]; here: Split[]; fresh: Split[] } {
  const fresh = newSplits(doc, f, bodies);
  const all = [...splitsOf(f), ...fresh];
  const works = new Set([...bodiesGiven(f), ...all.map((s) => s.piece)]);
  const here = new Map(all.flatMap((s) => (bodies[s.piece]?.from !== undefined && works.has(bodies[s.piece].from!) ? [[s.piece, bodies[s.piece].from!] as const] : [])));
  // Off the nearest one it works on: a piece off a piece that has gone since is off what that one came off.
  const off = (b: string): string => {
    const s = here.has(b) ? undefined : all.find((x) => x.piece === b);
    return s === undefined ? b : off(s.of);
  };
  return { all, here: all.filter((s) => here.has(s.piece)).map((s) => ({ piece: s.piece, of: off(here.get(s.piece)!) })), fresh };
}

/** `doc` with each Chamfer holding the faces its first distances are along, as `build` first found them (`sides`); `doc` itself when all do. */
function withSides(doc: DesignDocument, build: TimelineBuild): DesignDocument {
  let changed = false;
  const features = doc.timeline.features.map((f) => {
    const r = build.results[f.id];
    if (!isChamferItem(f) || r?.status !== "built" || r.sides === undefined || f.intent.parameters.sides !== undefined) return f;
    changed = true;
    return { ...f, intent: { ...f.intent, parameters: { ...f.intent.parameters, sides: [...r.sides] } } };
  });
  return changed ? { ...doc, timeline: { ...doc.timeline, features } } : doc;
}

/**
 * Where a sketch on construction plane `construct` lies (step 59a3), its
 * greying already decided by its inputs: the frame it was drawn with laid
 * on the plane as the construction answers in this build, going with the
 * body the plane is made from (construct-lay.ts `laidOnPlane`: its side
 * kept, x turned the shortest way), held answers included (the
 * construction warns of its own). One not built in this build (failed, or
 * past the marker) lies on the plane the design keeps for it, and one
 * deleted where it was drawn, each with its plane lost, never moved onto
 * anything else.
 */
function constructPlacement(f: Feature, content: Sketch, construct: string, done: Record<string, FeatureResult>, index: DocIndex): { placement: SketchPlacement; plane?: PlaneWarning; drawnOn?: Required<Pick<Sketch, "drawn" | "drawnOn">> } {
  const drawn = squared(content.drawn ?? XY_PLACEMENT.plane)!;
  const r = done[construct];
  const on = (a: ConstructAnswer, base: ConstructBase | undefined) => (a.kind === "plane" ? laidOnPlane({ ...content, drawn }, a, base) : drawn);
  if (r?.status === "built" && r.construct?.kind === "plane") {
    const { construct: a, base } = r;
    const plane = on(a, base);
    // Drawn before its body's frame was kept (version 35): it lies where it did, and goes with the body from here.
    const against = plane.normal.reduce((sum, x, k) => sum + x * a.normal[k], 0) < 0;
    const now = base !== undefined && content.drawnOn === undefined ? { drawnOn: { drawn: plane, drawnOn: { body: base.body, ...(against && { against: true as const }) } } } : {};
    return { placement: { plane, side: 1 }, ...now };
  }
  const item = index.items.get(construct);
  const kept = item === undefined ? null : constructOf(item);
  const plane = f.intent.parameters.plane as string;
  const message = `${f.provenance.self.label}'s construction plane ${item === undefined ? "was deleted" : "is not built"}, so its plane is lost: it stays where it was`;
  return { placement: { plane: kept === null ? drawn : on(kept.answer, kept.base), side: 1 }, plane: { cause: "plane-lost", face: plane, message } };
}

/**
 * A sketch's pinned points on their bodies as built now (step 26f, Q4; any
 * earlier body's from 27c, rule 11): each found one where its vertex or
 * edge is now, seen along the sketch's normal through `plane` (`pinned`;
 * the sketch's content in `index` takes those places, so the extrude built
 * from it uses them), each one not found left where it was, counted in a
 * warning ("point-lost" when any lost its edge, else "point-ambiguous"). A
 * pin's body is that of its feature (`SketchPin.feature`, or left out
 * `face`, the sketch's face's feature, null on an origin plane) in `done`:
 * none (deleted, failed or not built) loses the point. Nothing for a
 * sketch without pins.
 */
async function follow(f: Feature, index: DocIndex, done: Record<string, FeatureResult>, built: Bodies, cache: BodyCache, plane: Plane, face: string | null, kernel: KernelCalls): Promise<Partial<Extract<FeatureResult, { status: "built" }>>> {
  const content = index.sketches.get(f.id)!;
  if (!follows(content)) return {};
  type Seen = { key: string; view: BodyView; names: BodyNames };
  const bodies = new Map<string, Seen | null>();
  const bodyOf = async (id: string) => {
    if (!bodies.has(id)) {
      const b = done[id]?.status === "built" ? built[bodyIdOf(id)] : undefined;
      const view = b && (await cache.view(b.handle));
      bodies.set(id, b && view ? { key: id, view, names: namesOfBody(b, view) } : null);
    }
    return bodies.get(id)!;
  };
  // 35f1f2b (design-edges.ts): a pin or projection on a Combine's result holds rule 5's name, found over every body
  // built so far, as the screen names them, on whichever body has it now; its item (the Combine) must have built.
  let design: { list: NamedBody[]; names: DesignNames; seen: Seen[] } | undefined;
  const designNow = async () => {
    if (design === undefined) {
      const ids = Object.keys(built);
      const list = await Promise.all(ids.map((k) => namedOf(k, built[k], cache, 0)));
      const names = designNames(list);
      design = { list, names, seen: list.map((n, k) => ({ key: `${DESIGN_EDGE}${k}`, view: n.view, names: withHeldEdges(namesOfBody(built[ids[k]], n.view), names, k) })) };
    }
    return design;
  };
  const designBody = async (feature: string, name: string): Promise<{ body: Seen; name: string } | { cause: "point-lost" | "point-ambiguous" }> => {
    if (done[feature]?.status !== "built") return { cause: "point-lost" };
    const { names, seen } = await designNow();
    const now = pinNameNow(name, names);
    return "cause" in now ? now : { body: seen[now.body], name: now.name };
  };
  // #43 (pin-maker.ts): a plain body's own name on a body a Combine, Cut, Chamfer or Shell put in before the sketch has
  // changed since: its corners and edges have none of those names now, so it is found by the faces meeting there.
  const changedSince = (feature: string, name: string) => !isHeldDesignName(name) && done[feature]?.status === "built" && built[bodyIdOf(feature)]?.spec === null;
  const pinByFaces = async (feature: string, pin: SketchPin): Promise<PinNow> => {
    const pairs = facePairs(pin.name, feature);
    if (pairs === null) return { cause: "point-lost" };
    const { list } = await designNow();
    const at = pin.kind === "endpoint" ? cornerByFaces(list, pairs) : edgeByFaces(list, pairs[0]);
    if ("cause" in at) return at;
    const { view } = list[at.body];
    if (pin.kind === "endpoint") return { at: inSketch(view.vertex_points[at.index], plane) };
    const [v0, v1] = view.edge_vertices[at.index];
    const p = pin.kind === "centre" ? view.edge_centres[at.index] : v0 === v1 ? null : view.edge_middles[at.index];
    return p ? { at: inSketch(p, plane) } : { cause: "point-lost" };
  };
  const pinned: { point: string; at: SketchXY }[] = [];
  const held = { "point-lost": 0, "point-ambiguous": 0 };
  for (const pin of content.pins ?? []) {
    const feature = pin.feature ?? face;
    let now: PinNow;
    if (feature !== null && isHeldDesignName(pin.name)) {
      const on = await designBody(feature, pin.name);
      now = "cause" in on ? on : pinNow({ ...pin, name: on.name }, on.body.view, on.body.names, plane);
      // A corner of a face cut in pieces since, or whole again, holds the name it had then: found by the faces that meet there.
      if ("cause" in now && pin.kind === "endpoint" && done[feature]?.status === "built") {
        const corner = await pinByFaces(feature, pin);
        if ("at" in corner) now = corner;
      }
    } else if (feature !== null && changedSince(feature, pin.name)) {
      now = await pinByFaces(feature, pin);
    } else {
      const body = feature === null ? null : await bodyOf(feature);
      now = body === null ? { cause: "point-lost" } : pinNow(pin, body.view, body.names, plane);
    }
    if ("at" in now) pinned.push({ point: pin.point, at: now.at });
    else held[now.cause]++;
  }
  // Step 27d (rule 12): each projection where its edge is seen now, when it is still seen as what it made; else held.
  const projected: { id: string; points: { point: string; at: SketchXY }[]; radius?: number; corners?: [string, string] }[] = [];
  const lost: { id: string; cause: HeldCause }[] = [];
  const cornersOf = new Map<string, (string | null)[]>();
  for (const q of content.projected ?? []) {
    let body: Seen | null;
    let found: { edge: number } | { cause: HeldCause };
    let byFaces = false;
    if (isHeldDesignName(q.edge)) {
      const on = await designBody(q.feature, q.edge);
      body = "cause" in on ? null : on.body;
      found = "cause" in on ? { cause: on.cause === "point-lost" ? "projection-lost" : "projection-ambiguous" } : edgeNamed(on.body.names, on.body.view.edges, on.name);
    } else if (changedSince(q.feature, q.edge)) {
      const pairs = facePairs(q.edge, q.feature);
      const { list, seen } = await designNow();
      const at: FoundAt = pairs === null ? { cause: "point-lost" } : edgeByFaces(list, pairs[0]);
      body = "cause" in at ? null : seen[at.body];
      found = "cause" in at ? { cause: at.cause === "point-lost" ? "projection-lost" : "projection-ambiguous" } : { edge: at.index };
      // Its corners' names are not the ones its line's ends were put in order by, so each end goes to the nearer place.
      byFaces = true;
    } else {
      body = await bodyOf(q.feature);
      found = body === null ? ({ cause: "projection-lost" } as const) : edgeNamed(body.names, body.view.edges, q.edge);
    }
    if ("cause" in found) {
      lost.push({ id: q.id, cause: found.cause });
      continue;
    }
    if (!cornersOf.has(body!.key)) cornersOf.set(body!.key, vertexNames(body!.view, body!.names).vertices);
    const corners = byFaces ? undefined : cornersOf.get(body!.key)!;
    const shape = edgeShape(body!.view, found.edge, plane, corners);
    if ("refused" in shape || shape.kind !== madeKind(content, q)) {
      lost.push({ id: q.id, cause: "projection-changed" });
      continue;
    }
    projected.push({ id: q.id, ...placesOf(content, q, shape, edgeEnds(body!.view, found.edge, corners)) });
  }
  const label = f.provenance.self.label;
  const followed = movedTo(content, [...pinned, ...projected.flatMap((q) => q.points)], projected.flatMap((q) => (q.radius === undefined ? [] : [{ projection: q.id, radius: q.radius }])));
  // Step 47d4: a sketch with constraints or arcs is solved again when a followed point moved (an arc through it is off its
  // circle now; the solver bug hunt, 2026-11-06: an arc with no constraint in the sketch was left off its circle, unsaid).
  // #545 item 2: one whose followed points stayed is judged as stored, on every rebuild, so a sketch an earlier edit left
  // unsolved keeps saying so; nothing is moved then (the edit that left it so already decided where its points are).
  const again = !hasSolving(content) ? null : followed !== content ? await solvedAgain(kernel, followed, content, label) : await stillSolved(kernel, content, label);
  const settled = again !== null && "solved" in again ? movedTo(followed, again.solved, []) : followed;
  if (settled !== content) index.sketches.set(f.id, settled);
  const n = held["point-lost"] + held["point-ambiguous"];
  const words = (["point-lost", "point-ambiguous"] as const).filter((c) => held[c] > 0).map((c) => pointWords(c, held[c], label));
  return {
    ...(content.pins ? { pinned } : {}),
    ...(n > 0 ? { points: { cause: held["point-lost"] > 0 ? "point-lost" : "point-ambiguous", points: n, message: words.join(". ") } } : {}),
    ...(content.projected ? { projected } : {}),
    ...(lost.length > 0 ? { projections: projectionWords(lost, content, label) } : {}),
    ...(again === null ? {} : "solved" in again ? (again.solved.length > 0 ? { solved: again.solved } : {}) : { constraints: { message: again.message } }),
  };
}

/** Whether a sketch has anything for the solver to hold: a constraint, or an arc (its ends on its circle). */
const hasSolving = (content: Sketch): boolean => content.constraints.length > 0 || content.curves.some((c) => c.kind === "arc");

/** Why a sketch's constraints can't hold where its followed points are now (47d4), `label` the sketch's name. */
export const constraintsWords = (label: string, why: string): string => `${label}'s constraints can't all hold where its points on the body are now (${why}), so only the points on the body moved`;

/**
 * Sketch `followed` (its followed points where the body put them) solved
 * with them fixed (constraints.ts `solverRequest`): the other points the
 * solve moved and where to, or why its constraints can't hold there (a
 * conflict, a refusal, a line or arc shrunk below MIN_FEATURE, the solver
 * failing or taking too long, or a shape turned over).
 *
 * One solve from the stored points can land on the shape's mirror image,
 * the nearer answer the lengths allow: an arc turned inside out
 * (point-drag.ts `turnedOver`, #545 item 1) or a corner where two curves
 * meet turned over (`cornerTurned`, SL #630: a sized rectangle drawn from
 * a box's corner mirrored past it, a slot's ends turned inward). Nobody
 * moved these points by hand, so every corner counts, and it is said
 * rather than taken.
 */
async function solvedAgain(kernel: KernelCalls, followed: Sketch, before: Sketch, label: string): Promise<{ solved: { point: string; at: SketchXY }[] } | { message: string }> {
  // From the sketch's own points carried along with the followed ones, so a distance keeps the side it was drawn on
  // (follow-start.ts); only when that can't be solved, from where they are, as before.
  const start = followed === before ? followed : carriedAlong(before, followed, followingPoints(followed));
  if (start !== followed) {
    const got = await solvedFrom(kernel, start, followed, before, label);
    if ("solved" in got) return got;
  }
  return solvedFrom(kernel, followed, followed, before, label);
}

/** `followed` solved from where `start` has its points (solvedAgain): the points it moved and where to, or why it can't hold. */
async function solvedFrom(kernel: KernelCalls, start: Sketch, followed: Sketch, before: Sketch, label: string): Promise<{ solved: { point: string; at: SketchXY }[] } | { message: string }> {
  const got = await solvedOnce(kernel, start, label);
  if ("message" in got) return got;
  const { at } = got;
  const was = new Map(before.points.map((p) => [p.id, [p.x, p.y] as const]));
  // #545 item 1: an arc the solve would turn inside out (its end past its start, or its sweep jumping to its other branch;
  // passing a half turn is fine, SL #612), refused as a drag refuses it.
  if (turnedOver(followed, was, at) !== null) return { message: constraintsWords(label, "an arc would turn inside out") };
  if (cornerTurned(followed, was, at, false) !== null) return { message: constraintsWords(label, "the shape would turn over") };
  return { solved: followed.points.flatMap((p) => {
    const [x, y] = at.get(p.id)!;
    return x === p.x && y === p.y ? [] : [{ point: p.id, at: [x, y] as SketchXY }];
  }) };
}

/** Sketch `sketch` solved once with its followed points fixed: every point's place, or why not (solvedAgain). */
async function solvedOnce(kernel: KernelCalls, sketch: Sketch, label: string): Promise<{ at: Map<string, readonly [number, number]> } | { message: string }> {
  const request = solverRequest(sketch);
  let answer: ReturnType<typeof readAnswer>;
  try {
    answer = readAnswer(await kernel.call("solve_sketch", request.text));
  } catch (e) {
    // Too slow, or the kernel failed: the sketch is built with its followed points as they are, and says so.
    return { message: constraintsWords(label, `the solver failed: ${e instanceof Error ? e.message : String(e)}`) };
  }
  if (answer.result === "refused") return { message: constraintsWords(label, `the solver refused it: ${answer.message}`) };
  if (answer.result === "conflict") return { message: constraintsWords(label, "they fight there") };
  const at = solvedPoints(sketch, request, answer.points);
  const tiny = shrunk(sketch, at);
  if (tiny !== null) return { message: constraintsWords(label, `${curveWord(sketch, tiny, "a")} would shrink below the smallest size`) };
  return { at };
}

/**
 * Sketch `stored`, whose followed points stayed where they were, judged as
 * it is (#545 item 2): null when it is solved there (no point of it more
 * than HELD_STILL from where the solve puts it), else why not. Its points
 * are never moved here.
 */
async function stillSolved(kernel: KernelCalls, stored: Sketch, label: string): Promise<{ message: string } | null> {
  const got = await solvedAgain(kernel, stored, stored, label);
  if ("message" in got) return got;
  const at = new Map(stored.points.map((p) => [p.id, p] as const));
  const off = got.solved.some(({ point, at: [x, y] }) => Math.hypot(x - at.get(point)!.x, y - at.get(point)!.y) > HELD_STILL);
  return off ? { message: constraintsWords(label, "an earlier change left them unsolved") } : null;
}

async function buildFeature(doc: DesignDocument, f: Feature, done: Record<string, FeatureResult>, bodies: Bodies, cache: BodyCache, kernel: KernelCalls, index: DocIndex): Promise<FeatureResult> {
  // A solid item's one body (35eb: by its body id, `bodyIdOf`), held in `bodies`, and its result naming it.
  const made = (body: Omit<BuiltBody, "feature">, rest: Partial<Extract<FeatureResult, { status: "built" }>> = {}): FeatureResult => {
    const id = bodyIdOf(f.id);
    bodies[id] = { feature: f.id, ...body };
    return { status: "built", bodies: [id], ...rest };
  };
  try {
    if (isSketchItem(f)) return await placeSketch(f, done, bodies, cache, index, kernel);
    if (isMoveItem(f)) return await moveBodies(doc, f, done, bodies, cache);
    if (isCombineItem(f)) return await combineRun(doc, f, done, bodies, cache);
    if (isDuplicateItem(f)) return await copyBody(doc, f, done, bodies, cache);
    if (isChamferItem(f)) return await chamferRun(doc, f, done, bodies, cache);
    if (isConstructItem(f)) return await constructRun(f, done, bodies, cache, kernel);
    if (isPatternItem(f)) return await patternRun(doc, f, done, bodies, cache);
    if (isShellItem(f)) return await shellRun(doc, f, done, bodies, cache);
    if (!isSketchExtrude(f)) {
      // Save-load hunt B4: failed in words as a size the kernel refuses is, never built (a negative one came out mirrored).
      const refused = profileSizeRefused(doc, f);
      if (refused !== null) return { status: "failed", cause: "error", message: refused };
      const spec = specOf(doc, f);
      return made({ handle: await cache.body(spec), spec });
    }
    // Each profile as a one-profile extrude (version 18: several, `profileParts`; the first is the extrude itself).
    const parts: { self: Omit<BuiltBody, "feature">; rest: Partial<Extract<FeatureResult, { status: "built" }>> }[] = [];
    // The kernel bodies its length was found from (version 37), held so the next rebuild finds them.
    const found: BodyHandle[] = [];
    const holding = (r: FeatureResult): FeatureResult => (found.length > 0 && (r.status === "built" || r.status === "failed") ? { ...r, holds: [...(r.holds ?? []), ...found] } : r);
    for (const part of profileParts(f)) {
      const sketchId = part.intent.parameters.sketch as string;
      const item = index.items.get(sketchId);
      const input = done[sketchId];
      // Q3, unified in 26e: built on a suppressed sketch, or on one greyed, it is greyed too, with no warning.
      if (item !== undefined && input?.status === "suppressed") return { status: "greyed", by: sketchId };
      if (item !== undefined && input?.status === "greyed") return { status: "greyed", by: input.by };
      if (item !== undefined && input?.status !== "built") return { status: "failed", cause: "failed-input", input: sketchId, message: `${item.provenance.self.label} is not built` };
      // A face sketch's placement is the rebuild's (a construction plane's too, 59a3); an origin plane's, extrudeSpec's own.
      const placed = item !== undefined && isPlacedSketch(item) && input?.status === "built" ? input.placement : undefined;
      const asked = await extrudeSpec(kernel, doc, part, index, placed);
      if ("status" in asked) return asked;
      // Up to a face (version 37), greyed with the item whose face it is, as a sketch on it is.
      for (const id of endItems(f)) {
        const r = done[id];
        if (r?.status === "suppressed") return { status: "greyed", by: id };
        if (r?.status === "greyed") return { status: "greyed", by: r.by };
        if (r?.status === "failed") return { status: "failed", cause: "failed-input", input: id, message: `${index.items.get(id)!.provenance.self.label} is not built` };
      }
      // Through all (version 23), through one wall or up to a face (version 37): as long as the bodies say now, worked out on every rebuild, never stored.
      const spec = endIsFound(f.intent.parameters) ? await endNow(doc, f, asked, bodies, cache, found) : asked;
      if ("status" in spec) return holding(spec);
      // 35f1e: a sketch placed on a piece of its split face is not held, so its extrude's source is not lost.
      const lost = input?.status === "built" && input.plane?.cause !== "plane-split" ? input.plane : undefined;
      const source = lost && { ...lost, sketch: sketchId, message: `${f.provenance.self.label}'s source is lost: ${item!.provenance.self.label}'s plane is ${lost.cause === "plane-lost" ? "lost" : "ambiguous"}, so it stays where it was` };
      const rest = { ...(spec.warning ? { warning: spec.warning } : {}), ...(source ? { source } : {}) };
      parts.push({ self: { handle: await cache.body(spec.spec), spec: spec.spec, curves: spec.curves, ...(asked.base && { base: asked.base }) }, rest });
    }
    // The first warning and lost source of any profile is the item's (one each per item).
    const rest = Object.assign({}, ...parts.map((p) => p.rest).reverse()) as Partial<Extract<FeatureResult, { status: "built" }>>;
    const self = parts[0].self;
    if (isOperationExtrude(f)) return holding(await operationRun(doc, f, parts.map((p) => p.self), rest, done, bodies, cache));
    if (parts.length > 1) return await unitedRun(doc, f, parts.map((p) => p.self), rest, done, bodies, cache);
    return made(self, rest);
  } catch (e) {
    if (timedOut(e)) return { status: "failed", cause: "timed-out", message: tookTooLong(f.provenance.self.label) };
    if (stoppedKernel(e)) return { status: "failed", cause: "stopped", message: stoppedOn(f.provenance.self.label) };
    return { status: "failed", cause: "error", message: words(e) };
  }
}

/**
 * A Move's result (step 35e2): greyed while an item whose body it moves
 * is suppressed or greyed (Q3), failed naming the first that isn't built;
 * else every body it moves is built moved (`movedSpec`; a Combine's
 * result, which has no spec, by the kernel's body_move, 35f1f2a) and held in
 * `bodies` under its own id (35eb) in place of the body as it was, so
 * everything after the Move (a sketch on its face, the view, the STL)
 * finds it where the Move put it. All or none: a body the kernel refuses
 * to move (out past model space) leaves every body where it was and fails
 * the Move with the kernel's words. A body no longer there (deleted, not
 * built, or used up by an earlier Combine) is left out with a warning
 * (`missing`, SL #506 item 4), the rest moved; with none left it fails.
 * The Move holds the bodies as they
 * were (`holds`), so the next rebuild finds them built. Its bodies are
 * stored by body id (`movedBodies`, Design data version 6, 35ec), each
 * made by an item it depends on (`bodyItem`).
 *
 * A body it holds that an earlier item's boolean has split since the Move
 * was made (SL #583 item 2: an upstream edit makes a Cut go right
 * through) is moved whole: every new piece split from it (`from`), one
 * the design hasn't numbered yet, is moved too and named in `takes`, so
 * the design takes it into the Move (`followedDoc`) and it stays moved.
 * A piece it holds that its item no longer makes (that edit undone) is
 * no failure while the Move holds the body it split from: that body has
 * it again.
 */
async function moveBodies(doc: DesignDocument, f: Feature, done: Record<string, FeatureResult>, bodies: Bodies, cache: BodyCache): Promise<FeatureResult> {
  for (const id of f.dependsOn) {
    const r = done[id];
    if (r?.status === "suppressed") return { status: "greyed", by: id };
    if (r?.status === "greyed") return { status: "greyed", by: r.by };
  }
  const label = (id: string) => f.provenance.from.find((x) => x.id === id)?.label ?? id;
  const name = f.provenance.self.label;
  const motions = moveMotions(moveValues(f));
  const from: [string, BuiltBody][] = [];
  // SL #506 item 4: a body that is no longer there is left out, and the Move moves the rest with a warning naming it,
  // so a body it also moves never jumps back for it. With none left the Move fails, naming the first as before.
  const gone: { body: string; said: string; failed: Extract<FeatureResult, { status: "failed" }> }[] = [];
  const held = movedBodies(f);
  for (const body of held) {
    const id = bodyItem(body)!;
    const r = done[id];
    const b = r?.status === "built" ? bodies[body] : undefined;
    const what = body === bodyIdOf(id) ? label(id) : `a piece of ${label(id)}`;
    if (r === undefined) gone.push({ body, said: `${label(id)} was deleted`, failed: { status: "failed", cause: "deleted-input", input: id, message: `${label(id)} was deleted, so ${name} has nothing to move` } });
    else if (r.status !== "built") gone.push({ body, said: `${label(id)} is not built`, failed: { status: "failed", cause: "failed-input", input: id, message: `${label(id)} is not built, so ${name} can't move it` } });
    // A piece its item no longer makes, split from a body this Move holds that is here: that body holds it again (SL #583 item 2).
    else if (b === undefined && isPiece(body) && !r.bodies?.includes(body) && splitBy(doc, id, body).some((t) => held.includes(t) && bodies[t] !== undefined)) continue;
    // A piece an earlier item working on the whole of a body this Move holds took in with it (a Join of its halves): it is
    // in that body again (bug-reports #75 M2-6).
    else if (b === undefined && isPiece(body) && takenBack(doc, f, body, done).some((t) => held.includes(t) && bodies[t] !== undefined)) continue;
    // An operation extrude's own body (its part that touched nothing), not made now because it touches: it is part of the
    // bodies the extrude works on. Quiet only when the Move holds every one of those still here (bug-reports #61, L3-6).
    else if (b === undefined && isOwnLump(doc, body) && !r.bodies?.includes(body) && mergedInto(splitBy(doc, id, body), bodies, held)) continue;
    // Built, but gone from here on: an earlier Combine or extrude used it up, or left no such piece (as `booleanSteps` says it; hunts 11-06, 11-08).
    else if (b === undefined) gone.push({ body, said: `an earlier Combine or extrude used up ${what} or left no such piece`, failed: { status: "failed", cause: "failed-input", input: id, message: `${name} can't move ${body === bodyIdOf(id) ? label(id) : "a piece"}: an earlier Combine or extrude used it up or left no such piece` } });
    else from.push([body, b]);
  }
  const list = (names: readonly string[]) => (names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);
  const words = (body: string) => (isPiece(body) ? `a piece of ${label(bodyItem(body)!)}` : label(bodyItem(body)!));
  // New pieces split from a body it holds (or from such a piece), not numbered yet: made since the Move was, so moved with it.
  // Held whether or not that body is still here to move (SL #430): an earlier Combine using up the piece that kept the
  // body's id leaves the other pieces split from it, which the Move holds as it holds the whole body, as `followedDoc`
  // has a Move that is off take them.
  const numbered = doc.bodies === undefined ? null : new Set(doc.bodies.map((b) => b.id));
  const takes: string[] = [];
  for (let grew = numbered !== null; grew; ) {
    grew = false;
    for (const [id, b] of Object.entries(bodies))
      if (b.from !== undefined && !numbered!.has(id) && !from.some(([x]) => x === id) && (held.includes(b.from) || from.some(([x]) => x === b.from))) {
        from.push([id, b]);
        takes.push(id);
        grew = true;
      }
  }
  // With nothing left to move, not even a piece split from a body it holds, it fails naming the first body gone; with
  // such a piece it moves that piece in this very build (SL #760 item 1), as it does once the file is opened again.
  if (from.length === 0 && gone.length > 0) return gone[0].failed;
  const missing = gone.length === 0 ? {} : { missing: { message: `${name} moves only ${list(from.map(([b]) => words(b)))}: ${list(gone.map((g) => g.said))}`, bodies: gone.map((g) => g.body) } };
  // Built only once every body is there, so a Move that fails builds nothing.
  // A Combine's result has no spec (35f1f2a): the kernel moves the body it keeps (body_move), and each face's frame is
  // carried on from where its input body's was, so a sketch on it goes where the face went. A refusal (out past model
  // space) fails the Move in the kernel's words, as a refused spec does.
  const moved: [string, BuiltBody][] = [];
  for (const [id, b] of from) {
    if (b.spec !== null) {
      const spec = movedSpec(b.spec, motions);
      moved.push([id, { ...b, spec, handle: spec === b.spec ? b.handle : await cache.body(spec) }]);
      continue;
    }
    if (motions.length === 0) {
      moved.push([id, b]);
      continue;
    }
    const handle = await cache.moved(b.handle, motions);
    // Its faces by kernel index are its names' (`named`, one entry a face): a move keeps every face and its order.
    const frames = (b.named?.faces ?? []).map((_, k) => movedFrame(b.frames?.[k] ?? null, motions));
    moved.push([id, { ...b, handle, frames }]);
  }
  const holds = from.map(([, b]) => b.handle);
  for (const [id, b] of moved) bodies[id] = b;
  return { status: "built", holds, ...missing, ...(takes.length > 0 ? { takes } : {}) };
}

/** The bodies `piece` is a part of to a built item before `f` that changes them: what it left of the piece is in them, or a part of theirs. */
function takenBack(doc: DesignDocument, f: Feature, piece: string, done: Record<string, FeatureResult>): string[] {
  const before = doc.timeline.features.slice(0, doc.timeline.features.indexOf(f));
  return before.flatMap((x) => {
    const r = done[x.id];
    if (r?.status !== "built") return [];
    const splits = [...splitsOf(x), ...(r.splits ?? [])];
    const changes = splits.length === 0 ? [] : isCombineItem(x) ? [combineBodies(x).target] : (extrudeOperation(x)?.bodies ?? []);
    return changes.filter((t) => splitsFrom(splits, [t]).some((s) => s.piece === piece));
  });
}

/** Whether `body` is an operation extrude's own body: the part of it that touched none of the bodies it works on. */
function isOwnLump(doc: DesignDocument, body: string): boolean {
  const item = doc.timeline.features.find((x) => bodyIdOf(x.id) === body);
  return item !== undefined && isOperationExtrude(item);
}

/** Whether some of these bodies are still here, and `held` has every one that is. */
function mergedInto(targets: readonly string[], bodies: Bodies, held: readonly string[]): boolean {
  const here = targets.filter((t) => bodies[t] !== undefined);
  return here.length > 0 && here.every((t) => held.includes(t));
}

/** For a copy `body` that Duplicate or Pattern `item` makes of a piece it keeps, the copy of the body that piece came off, in the same place; none for any other copy. */
function copiedOff(item: Feature, body: string): string[] {
  const n = isPiece(body) ? Number(body.slice(body.lastIndexOf(":") + 1)) : 0;
  const splits = splitsOf(item);
  if (n === 0 || splits.length === 0) return [];
  if (isDuplicateItem(item)) return splits[n - 1] === undefined ? [] : [splits[n - 1].of === duplicatedBody(item) ? bodyIdOf(item.id) : copyOfPiece(item.id, splits.findIndex((s) => s.piece === splits[n - 1].of))];
  const v = patternValuesOf(item.intent.parameters);
  const each = v.count * (v.kind === "linear" ? (v.count2 ?? 1) : 1) - 1;
  const sources = bodiesUsed(item);
  const split = splits.find((s) => s.piece === sources[Math.floor((n - 1) / each)]);
  return split === undefined ? [] : [copyIds(item.id, sources.length, each)[sources.indexOf(split.of) * each + ((n - 1) % each)]];
}

/** The body id of a Duplicate's copy of the piece at place `k` in its `splits`. */
const copyOfPiece = (duplicate: string, k: number): string => `${bodyIdOf(duplicate)}/piece:${k + 1}`;

/** The bodies item `id` splits pieces from (SL #583 item 2): a Combine's target, an operation extrude's bodies, the body a Shell hollows; for `body`, a copy of a piece (splits.ts), the copy of the body it came off. */
function splitBy(doc: DesignDocument, id: string, body: string): string[] {
  const item = doc.timeline.features.find((x) => x.id === id);
  if (item === undefined) return [];
  if (isCombineItem(item)) return withSplits(item, [combineBodies(item).target]);
  if (isShellItem(item)) return [shellOf(item).body];
  if (isDuplicateItem(item) || isPatternItem(item)) return copiedOff(item, body);
  return isOperationExtrude(item) ? bodiesUsed(item) : [];
}

/**
 * A Duplicate's result (step 35e2): greyed while the item that made its
 * body is suppressed or greyed (Q3); failed naming it when it was deleted
 * or isn't built, or when an earlier Combine used the body up; else its
 * copy, the body as it is here (moved by the Moves before, sized as its
 * item is now), held under the Duplicate's own body id with the Duplicate
 * as its feature, so its faces are named by the Duplicate. The kernel body
 * is the source's own (a body is never changed, only built anew), so a copy
 * costs nothing to build; a Combine's result is copied so too (35f1f2c),
 * its faces named by the Duplicate from its Combine's names. A Mirror (Mirror body) is built
 * anew, the source's spec mirrored across its plane (duplicate.ts
 * `mirrorMotion`), its faces named as the source's. A body that came apart
 * since is copied piece by piece (splits.ts): each new piece's copy is
 * `body:<the Duplicate>/piece:<k>`, k its place among the pieces it keeps.
 */
async function copyBody(doc: DesignDocument, f: Feature, done: Record<string, FeatureResult>, bodies: Bodies, cache: BodyCache): Promise<FeatureResult> {
  const [maker] = f.dependsOn;
  const r = done[maker];
  if (r?.status === "suppressed") return { status: "greyed", by: maker };
  if (r?.status === "greyed") return { status: "greyed", by: r.by };
  const label = f.provenance.self.label;
  const name = f.provenance.from.find((x) => x.id === maker)?.label ?? maker;
  if (r === undefined) return { status: "failed", cause: "deleted-input", input: maker, message: `${name} was deleted, so ${label} has nothing to copy` };
  if (r.status !== "built") return { status: "failed", cause: "failed-input", input: maker, message: `${name} is not built, so ${label} can't copy it` };
  const b = bodies[duplicatedBody(f)];
  if (b === undefined) return { status: "failed", cause: "failed-input", input: maker, message: `${label} can't copy ${name}: an earlier Combine used it up or left no such piece` };
  const id = bodyIdOf(f.id);
  const plane = mirrorOf(f);
  // 59a3: across a construction plane, as the rebuild answered it (held at its last answer too); greyed with it, failed
  // in words when it is deleted or not built.
  const across = plane === undefined ? null : constructPlaneItem(plane);
  let answer: ConstructAnswer | undefined;
  if (across !== null) {
    const c = done[across];
    const called = f.provenance.from.find((x) => x.id === across)?.label ?? across;
    if (c?.status === "suppressed") return { status: "greyed", by: across };
    if (c?.status === "greyed") return { status: "greyed", by: c.by };
    if (c === undefined) return { status: "failed", cause: "deleted-input", input: across, message: `${called} was deleted, so ${label} has no plane to mirror across` };
    if (c.status !== "built" || c.construct?.kind !== "plane") return { status: "failed", cause: "failed-input", input: across, message: `${called} is not built, so ${label} has no plane to mirror across` };
    answer = c.construct;
  }
  const motion = plane === undefined ? null : mirrorMotion(plane, answer);
  const copied = async (b: BuiltBody): Promise<BuiltBody> => {
    if (b.spec !== null) {
      const spec = motion === null ? b.spec : movedSpec(b.spec, [motion]);
      return { feature: f.id, handle: spec === b.spec ? b.handle : await cache.body(spec), spec, ...(b.curves ? { curves: b.curves } : {}), ...(b.base && { base: b.base }) };
    }
    // 35f1f2c: a Combine's result copied as it is (the same kernel body), or mirrored by the kernel's body_move; its faces the
    // Duplicate's, each keeping its role with the feature it came from (built-body.ts `copiedFaceName`; the source's own as a
    // plain copy's, SL #538 item 5), in the same order
    // (a move or a mirror keeps every face and its order), each frame carried across the plane with it.
    const handle = motion === null ? b.handle : await cache.moved(b.handle, [motion]);
    const frames = motion === null ? b.frames : b.named!.faces.map((_, k) => movedFrame(b.frames?.[k] ?? null, [motion]));
    return { feature: f.id, handle, spec: null, named: copiedNames(b.named!, f.id, b.feature, (id) => Object.hasOwn(done, id)), ...(frames && { frames }), ...(b.reversed && { reversed: b.reversed }) };
  };
  // The pieces that came off its body since (splits.ts), each copied as a body of its own, off the copy of what it came off.
  const splits = splitsNow(doc, f, bodies);
  const copies: [string, BuiltBody][] = [[id, await copied(b)]];
  const copyOf = new Map([[duplicatedBody(f), id], ...splits.all.map((s, k) => [s.piece, copyOfPiece(f.id, k)] as const)]);
  for (const s of splits.here) copies.push([copyOf.get(s.piece)!, { ...(await copied(bodies[s.piece])), from: copyOf.get(s.of)! }]);
  for (const [to, copy] of copies) bodies[to] = copy;
  const pieceSources = Object.fromEntries(copies.flatMap(([to, copy]) => (copy.from === undefined ? [] : [[to, copy.from] as const])));
  return { status: "built", bodies: copies.map(([to]) => to), ...(splits.here.length > 0 && { pieceSources }), ...(splits.fresh.length > 0 && { splits: splits.fresh }) };
}

/**
 * A Pattern's result (step 61b): greyed while an item whose body it copies,
 * or the construction axis it turns round (59a3b), is suppressed or greyed
 * (Q3); failed in words when that axis was deleted or isn't built; failed naming the first of its bodies that
 * was deleted, isn't built or is gone (used up by an earlier Combine or
 * extrude), so no copy is made; failed in plain words when the kernel
 * refuses the pattern (`KERNEL_INPUT_WORDS`: the input it names, never its
 * sentence). Else every copy, each body's in turn, in the kernel's order
 * (`pattern_motions`, asked once): built as a Move builds a moved body (a
 * spec moved, `movedSpec`; a body only the kernel holds moved by
 * `body_move`, its faces' names, frames and turned faces carried as a
 * Duplicate's are), its faces named by the Pattern, held as
 * `body:<the Pattern>/piece:<k>` (`copyIds`). The bodies themselves are
 * left as they were. With Join, each body's copies are joined to it by
 * Combine's booleans (`booleanSteps`: the joined body keeps the body's id,
 * a copy meeting nothing stays a piece of the Pattern, all or none); a body
 * with a sphere face whose Join the kernel refuses is said in `CURVED_JOIN`'s
 * words (balls crossing each other or flat faces it joins since 0.33.102). A copy put out past model space fails the Pattern in
 * the kernel's words, as a Move's would.
 */
async function patternRun(doc: DesignDocument, f: Feature, done: Record<string, FeatureResult>, bodies: Bodies, cache: BodyCache): Promise<FeatureResult> {
  for (const id of f.dependsOn) {
    const r = done[id];
    if (r?.status === "suppressed") return { status: "greyed", by: id };
    if (r?.status === "greyed") return { status: "greyed", by: r.by };
  }
  const label = f.provenance.self.label;
  const nameOf = (id: string) => f.provenance.from.find((x) => x.id === id)?.label ?? id;
  const sources = [...(f.intent.parameters.bodies as string[])];
  for (const body of sources) {
    const maker = bodyItem(body)!;
    const r = done[maker];
    const what = isPiece(body) ? `a piece of ${nameOf(maker)}` : nameOf(maker);
    if (r === undefined) return { status: "failed", cause: "deleted-input", input: maker, message: `${nameOf(maker)} was deleted, so ${label} has nothing to copy` };
    if (r.status !== "built") return { status: "failed", cause: "failed-input", input: maker, message: `${nameOf(maker)} is not built, so ${label} can't copy it` };
    if (bodies[body] === undefined) return { status: "failed", cause: "failed-input", input: maker, message: `${label} can't copy ${what}: an earlier Combine or extrude used it up or left no such piece` };
  }
  // Its bodies as it copies them, held with whatever it answers, so Edit feature previews new values on them (`patterned`).
  // With each body, the pieces that came off it since (splits.ts), after the bodies it was given, so no copy's number changes.
  const splits = splitsNow(doc, f, bodies);
  const from = [...sources, ...splits.here.map((s) => s.piece)].map((b) => bodies[b].handle);
  const answer = await patternBuilt(f, sources, splits, done, bodies, cache, doc, label, nameOf);
  if (answer.status !== "built" && answer.status !== "failed") return answer;
  return { ...answer, ...(answer.status === "built" && splits.fresh.length > 0 && { splits: splits.fresh }), holds: [...from, ...(answer.holds ?? [])], patterned: { from } };
}

/** `patternRun` once its bodies are found: the copies made, kept as bodies of their own or joined. */
async function patternBuilt(f: Feature, given: string[], splits: { all: Split[]; here: Split[] }, done: Record<string, FeatureResult>, bodies: Bodies, cache: BodyCache, doc: DesignDocument, label: string, nameOf: (id: string) => string): Promise<FeatureResult> {
  const values = patternValuesOf(f.intent.parameters);
  const sources = [...given, ...splits.here.map((s) => s.piece)];
  // 59a3b: round a construction axis, as the rebuild answered it (held at its last answer too); greyed with it above,
  // failed in words when it is deleted or not built.
  const around = values.kind === "circular" ? turnAxisItem(values.axis) : null;
  let axis: ConstructAnswer | undefined;
  if (around !== null) {
    const c = done[around];
    if (c === undefined) return { status: "failed", cause: "deleted-input", input: around, message: `${nameOf(around)} was deleted, so ${label} has no axis to turn round` };
    if (c.status !== "built" || c.construct?.kind !== "axis") return { status: "failed", cause: "failed-input", input: around, message: `${nameOf(around)} is not built, so ${label} has no axis to turn round` };
    axis = c.construct;
  }
  let motions: Motion[];
  try {
    motions = await cache.patternMotions(patternRequest(values, axis));
  } catch (e) {
    if (!(e instanceof KernelError) || e.kind !== "invalid-input") throw e;
    const named = e.inputs.flatMap((x) => (x.input === "param" && Object.hasOwn(KERNEL_INPUT_WORDS, x.name) ? [KERNEL_INPUT_WORDS[x.name]] : []));
    return { status: "failed", cause: "error", message: `${label} can't be made: ${named.length > 0 ? `the kernel can't use ${named[0]}` : "the kernel can't make this pattern"}. Edit ${label} to change it.` };
  }
  // Each body's copies, built before any is kept, so a refusal (a copy out past model space) changes nothing; said
  // as the Pattern's, with the kernel's words for where.
  const made: { source: string; copies: Omit<BuiltBody, "feature">[] }[] = [];
  try {
  for (const body of sources) {
    const b = bodies[body];
    const copies: Omit<BuiltBody, "feature">[] = [];
    for (const motion of motions) {
      if (b.spec !== null) {
        const spec = movedSpec(b.spec, [motion]);
        copies.push({ handle: await cache.body(spec), spec, ...(b.curves ? { curves: b.curves } : {}), ...(b.profile !== undefined ? { profile: b.profile } : {}), ...(b.base && { base: b.base }) });
        continue;
      }
      // A body only the kernel holds (a Combine's result, a Chamfer's): moved by the kernel, each face keeping its place,
      // its names the Pattern's as a Duplicate's are (`copiedNames`), each frame carried by the motion.
      const handle = await cache.moved(b.handle, [motion]);
      const frames = (b.named?.faces ?? []).map((_, k) => movedFrame(b.frames?.[k] ?? null, [motion]));
      copies.push({ handle, spec: null, named: copiedNames(b.named!, f.id, b.feature, (id) => Object.hasOwn(done, id)), frames, ...(b.reversed && { reversed: b.reversed }) });
    }
    made.push({ source: body, copies });
  }
  } catch (e) {
    if (e instanceof KernelError && e.kind === "invalid-input") return { status: "failed", cause: "error", message: `${label} can't be made: ${e.message}` };
    throw e;
  }
  if (!values.join) {
    // Numbered by each body's place among all it copies, a piece that is not there now (its body whole again) keeping its numbers.
    const places = [...given, ...splits.all.map((s) => s.piece)];
    const ids = copyIds(f.id, places.length, motions.length);
    const idOf = (source: string, k: number) => ids[places.indexOf(source) * motions.length + k];
    const off = new Map(splits.here.map((s) => [s.piece, s.of] as const));
    const kept: string[] = [];
    // Each copy with the body it copies (step 66b3), each body's copies in turn as `copyIds` numbers them; a piece's copy
    // came off the copy of what the piece came off, in the same place.
    const pieceSources: Record<string, string> = {};
    for (const { source, copies } of made)
      copies.forEach((c, k) => {
        const id = idOf(source, k);
        const from = off.get(source);
        bodies[id] = { feature: f.id, ...c, ...(from !== undefined && { from: idOf(from, k) }) };
        pieceSources[id] = from === undefined ? source : idOf(from, k);
        kept.push(id);
      });
    return { status: "built", bodies: kept, pieceSources };
  }
  // Join: each body's copies are tools of one Join of it, under ids of their own until the Join numbers what is left.
  const temp = made.map((m, i) => m.copies.map((_, k) => `${bodyIdOf(f.id)}#copy:${i + 1}:${k + 1}`));
  made.forEach((m, i) => m.copies.forEach((c, k) => (bodies[temp[i][k]] = { feature: f.id, ...c })));
  // A body that came apart since is joined with its pieces and all their copies at once, as they were one body: a copy of one may meet another.
  const steps = given.map((target) => {
    const pieces = splitsFrom(splits.here, [target]).map((s) => s.piece);
    const copies = made.flatMap((m, i) => (m.source === target || pieces.includes(m.source) ? temp[i] : []));
    return { target, tools: [...copies, ...pieces], keepTools: false, pieces };
  });
  const r = await booleanSteps(doc, f, steps, "join", "join", done, bodies, cache);
  for (const id of temp.flat()) delete bodies[id];
  if (r.status !== "built") {
    // A sphere face anywhere among the inputs: the kernel's booleans join balls only in some ways yet (kernel 0.33.102:
    // crossing flat faces, a rod through the centre, another ball crossing), said in the Pattern's words.
    const round = await Promise.all(sources.map(async (b) => (await cache.view(bodies[b].handle)).face_types.includes("sphere")));
    if (r.status === "failed" && r.cause === "error" && round.some(Boolean)) return { ...r, message: `${label} can't be made: ${CURVED_JOIN}` };
    return r.status === "failed" ? { ...r, message: patternJoinWords(r.message) } : r;
  }
  // A copy is no piece split from its body: a Move holding the body never takes it (`moveBodies`' `from`).
  for (const id of r.bodies ?? [])
    if (bodies[id]?.from !== undefined && bodyItem(id) === f.id) {
      const { from: _from, ...copy } = bodies[id];
      bodies[id] = copy;
    }
  return r;
}

/**
 * A Chamfer's result (step 44a): greyed while the item that made its body
 * is suppressed or greyed (Q3); failed naming it when it was deleted or
 * isn't built, or when an earlier Combine or extrude used the body up;
 * failed in words when one of its edges is no longer found, or found twice,
 * by its name across the design (design-edges.ts `heldEdgeAt`, over every
 * body built so far as the screen names them), or is on another body now;
 * else the kernel's chamfer of those edges (its refusal in its own words,
 * no body changed), each edge's first distance along the face it was made
 * along (`sides`, chamfer-sides.ts). The chamfered body is held under the body's own id in
 * place of the body as it was, as a Move's is, with no spec (only the
 * kernel's store holds it): each face kept from the body keeps the names,
 * frame and turn it had there, and the new face (its frame the body's, `chamferFrame`) of the k-th edge listed is
 * `face:<the Chamfer>/chamfer:<k>`, counted from 1, made after every name
 * before it; two held edges an edit before the Chamfer made one are
 * chamfered once, the face named after the first. The chamfered body is
 * made `by` the Chamfer, as a Combine's result is by the Combine, so a pin
 * or projection on it depends on the Chamfer and a sketch before the
 * Chamfer is offered none of it (app bug hunt 2026-11-18). The Chamfer holds
 * the body as it was (`holds`).
 */
async function chamferRun(doc: DesignDocument, f: Feature, done: Record<string, FeatureResult>, bodies: Bodies, cache: BodyCache): Promise<FeatureResult> {
  const [maker] = f.dependsOn;
  const r = done[maker];
  if (r?.status === "suppressed") return { status: "greyed", by: maker };
  if (r?.status === "greyed") return { status: "greyed", by: r.by };
  const label = f.provenance.self.label;
  const name = f.provenance.from.find((x) => x.id === maker)?.label ?? maker;
  const c = chamferOf(f);
  const what = isPiece(c.body) ? `a piece of ${name}` : name;
  if (r === undefined) return { status: "failed", cause: "deleted-input", input: maker, message: `${name} was deleted, so ${label} has nothing to chamfer` };
  if (r.status !== "built") return { status: "failed", cause: "failed-input", input: maker, message: `${name} is not built, so ${label} can't chamfer it` };
  const b = bodies[c.body];
  if (b === undefined) return { status: "failed", cause: "failed-input", input: maker, message: `${label} can't chamfer ${what}: an earlier Combine or extrude used it up or left no such piece` };
  // The edges by their design-wide names, over every body built so far, as the screen names them (pins do the same).
  const ids = Object.keys(bodies);
  const list = await Promise.all(ids.map((k) => namedOf(k, bodies[k], cache, 0)));
  const names = designNames(list);
  const on = ids.indexOf(c.body);
  // `edges` the kernel's edges, each once; `ks` where each comes first among the held names. An edit
  // before the Chamfer can make two held edges one (the halves of a notched edge when the notch goes):
  // that edge is chamfered once, its face named after the first of them (app bug hunt 2026-11-18, A-3).
  const edges: number[] = [];
  const ks: number[] = [];
  const found: number[] = [];
  for (const [k, held] of c.edges.entries()) {
    const now = heldEdgeAt(held, names);
    const nth = c.edges.length === 1 ? "its edge" : `its edge ${k + 1}`;
    if ("cause" in now) return { status: "failed", cause: "error", message: now.cause === "point-lost" ? `${label} can't find ${nth} on ${what} any more: an edit before it changed or removed that edge` : `${label} can't tell which edge of ${what} is ${nth} any more: an edit before it made two edges alike` };
    if (now.body !== on) return { status: "failed", cause: "error", message: `${label}'s ${nth.slice(4)} is no longer on ${what}: an edit before it moved that edge onto another body` };
    found.push(now.edge);
    if (edges.includes(now.edge)) continue;
    edges.push(now.edge);
    ks.push(k);
  }
  const input = list[on];
  // Each edge's first distance stays on the face it was made along (bug-reports #75 M2-5), by its name.
  const turned = edges.map((e, i) => sideTurned(input.view, input.faces, e, c.sides?.[ks[i]]));
  const sides = c.edges.map((_, k) => c.sides?.[k] ?? sideOf(input.view, input.faces, found[k], turned[edges.indexOf(found[k])]));
  const out = await cache.chamfered(b.handle, edges, c.size, turned.map((t) => t !== c.flip));
  const place = doc.timeline.features.findIndex((x) => x.id === f.id);
  const made = new Map(input.made);
  const faces = out.faces.map((from) => {
    if (from.from === "face") return input.faces[from.face];
    const k = ks[edges.indexOf(from.edge)];
    const fresh = `face:${encodeURIComponent(f.id)}/chamfer:${k + 1}`;
    made.set(fresh, [place, k]);
    return { names: [fresh] };
  });
  // A sloping face moves with the body it was cut on (bug-reports #61 L3-4), as the face beside its edge made first does
  // (on a Combine's result the two can have moved apart before it), found by its names so an edit never swaps the two.
  const madeAt = (face: number) => (input.faces[face].names.length === 0 ? undefined : input.made.get(input.faces[face].names[0]));
  const beside = (edge: number): number | null => {
    const pair = input.view.edge_faces[edge];
    if (pair === null) return null;
    const [i, j] = pair;
    const [a, c] = [madeAt(i), madeAt(j)];
    if (a === undefined || c === undefined) return a === undefined && c !== undefined ? j : i;
    const at = a.findIndex((x, k) => x !== c[k]);
    return at >= 0 && (c[at] ?? -1) < a[at] ? j : i;
  };
  const frames = out.faces.map((from) => {
    const face = from.from === "face" ? from.face : beside(from.edge);
    if (face === null) return null;
    return from.from === "face" ? frameOfFace(b, face) : chamferFrame(frameOfFace(b, face));
  });
  const reversed = b.reversed === undefined ? undefined : out.faces.map((from) => from.from === "face" && b.reversed![from.face] === true);
  bodies[c.body] = {
    feature: b.feature,
    handle: out.body,
    spec: null,
    named: { faces, made },
    ...(frames.some((x) => x !== null) && { frames }),
    ...(reversed && { reversed }),
    by: f.id,
    ...(b.from !== undefined && { from: b.from }),
  };
  return { status: "built", holds: [b.handle], chamfered: { edges, body: out.body, ...(turned.includes(true) && { turned }) }, ...(sides.every((x) => x !== undefined) && { sides: sides as string[] }) };
}

/**
 * A Shell's result (step 35h2c): greyed while the item that made its body
 * is suppressed or greyed (Q3); failed naming it when it was deleted or
 * isn't built, or when an earlier Combine or extrude used the body up;
 * failed in words when one of its open faces is no longer found by its
 * name across the design, is found on two faces (an edit split it: never
 * guessed between), or is on another body now; else the kernel's shell
 * (its refusal in its own words, no body changed). Named as a Cut of the
 * body by its inside walls is (`combineNames`): the kernel's history names
 * the inside walls by body SHELL_INSIDE, which stands for a body whose
 * face n is the inside wall moved in from the body's face n, named
 * `insideWallName` after that face's shown name (none when it has none).
 * The piece keeping the body's id takes its place, any other is
 * `body:<the Shell>/piece:<k>`, numbered and remembered by its faces as a
 * Combine's pieces are. The Shell holds the body as it was (`holds`).
 */
async function shellRun(doc: DesignDocument, f: Feature, done: Record<string, FeatureResult>, bodies: Bodies, cache: BodyCache): Promise<FeatureResult> {
  const [maker] = f.dependsOn;
  const r = done[maker];
  if (r?.status === "suppressed") return { status: "greyed", by: maker };
  if (r?.status === "greyed") return { status: "greyed", by: r.by };
  const label = f.provenance.self.label;
  const name = f.provenance.from.find((x) => x.id === maker)?.label ?? maker;
  const s = shellOf(f);
  const what = isPiece(s.body) ? `a piece of ${name}` : name;
  if (r === undefined) return { status: "failed", cause: "deleted-input", input: maker, message: `${name} was deleted, so ${label} has nothing to hollow out` };
  if (r.status !== "built") return { status: "failed", cause: "failed-input", input: maker, message: `${name} is not built, so ${label} can't hollow it out` };
  const b = bodies[s.body];
  if (b === undefined) return { status: "failed", cause: "failed-input", input: maker, message: `${label} can't hollow out ${what}: an earlier Combine or extrude used it up or left no such piece` };
  // The open faces by their names, over every body built so far, as the screen names them: exactly one face may carry each.
  const ids = Object.keys(bodies);
  const place = doc.timeline.features.findIndex((x) => x.id === f.id);
  const list = await Promise.all(ids.map((k) => namedOf(k, bodies[k], cache, 0)));
  const on = ids.indexOf(s.body);
  const open: number[] = [];
  for (const [k, held] of s.faces.entries()) {
    const nth = s.faces.length === 1 ? "its open face" : `its open face ${k + 1}`;
    const found = list.flatMap((nb, i) => nb.faces.flatMap((face, j) => (face.names.includes(held) ? [{ body: i, face: j }] : [])));
    if (found.length === 0) return { status: "failed", cause: "error", message: `${label} can't find ${nth} on ${what} any more: an edit before it changed or removed that face` };
    if (found.length > 1) return { status: "failed", cause: "error", message: `${label} can't tell which face of ${what} is ${nth} any more: an edit before it split it or made two faces alike` };
    if (found[0].body !== on) return { status: "failed", cause: "error", message: `${label}'s ${nth.slice(4)} is no longer on ${what}: an edit before it moved that face onto another body` };
    open.push(found[0].face);
  }
  let out: ShellResult;
  try {
    out = await cache.shelled(b.handle, open, s.thickness);
  } catch (e) {
    if (timedOut(e) || stoppedKernel(e)) throw e;
    if (e instanceof KernelError && (e.kind === "invalid-input" || e.kind === "non-manifold-result" || e.kind === "thin-result")) return { status: "failed", cause: "error", message: `${label} can't be made: ${e.message}`, ...(e.touches.length > 0 ? { touches: e.touches } : {}), ...(e.thin.length > 0 ? { thin: e.thin } : {}) };
    throw e;
  }
  // The body as boolean-names.ts names it, its place its item's; and its inside walls as a tool's faces, named after it.
  const target: NamedBody = { ...list[on], made: new Map(list[on].made) };
  const made = new Map<string, readonly number[]>();
  const insideFaces = target.faces.map((face, i) => {
    if (face.names.length === 0) return { names: [] };
    const wall = insideWallName(f.id, face.names[0]);
    made.set(wall, [place, i]);
    return { names: [wall] };
  });
  const inside: NamedBody = { id: `${f.id}/inside`, handle: SHELL_INSIDE, view: target.view, faces: insideFaces, made };
  const views = await Promise.all(out.bodies.map((h) => cache.view(h)));
  const remembered = new Map((doc.bodies ?? []).flatMap((x) => (x.faces !== undefined && isPiece(x.id) && bodyItem(x.id) === f.id ? [[x.id, x.faces] as const] : [])));
  const named = combineNames(f.id, "subtract", target, [inside], out, views, 1, remembered);
  if ("failed" in named) return { status: "failed", cause: "error", message: `${label} can't be made: ${named.failed}` };
  // The inside walls lie where the body's faces were moved to, so they share its frames (its Moves); each is turned
  // round from the face it moved in from.
  const built = new Map<BodyHandle, BuiltBody>([[b.handle, b], [SHELL_INSIDE, b]]);
  const seen = new Map([[b.handle, { built: b, view: target.view }], [SHELL_INSIDE, { built: b, view: target.view }]]);
  const pieceFaces: Record<string, string[]> = {};
  const pieceSources: Record<string, string> = {};
  const kept: string[] = [];
  for (const nb of named.bodies) {
    const at = out.bodies.indexOf(nb.handle);
    const frames = framesOfResult(out.history[at], built);
    const reversed = reversedOfResult(out.history[at], views[at], seen);
    const piece = nb.id !== s.body;
    if (piece && nb.id in bodies) return { status: "failed", cause: "error", message: `${label} can't be made: two of its bodies would both be ${nb.id}, so one would be lost (a fault in SpindleLabs, not in the design)` };
    bodies[nb.id] = {
      feature: piece ? f.id : b.feature,
      handle: nb.handle,
      spec: null,
      named: { faces: nb.faces, made: nb.made },
      ...(frames && { frames }),
      ...(reversed && { reversed }),
      // The Shell's, as a Chamfer's result is the Chamfer's: a point snapped to it must name an item that can give its names (bug-reports #60).
      by: f.id,
      ...(piece ? { from: s.body } : b.from !== undefined && { from: b.from }),
    };
    if (piece) {
      pieceFaces[nb.id] = shownFaces(nb.faces);
      pieceSources[nb.id] = s.body;
    }
    kept.push(nb.id);
  }
  // By the numbers the browser shows them with ("Body 5"); a remembered piece always has one.
  const shown = named.renumbered.map((id) => `Body ${doc.bodies!.find((x) => x.id === id)!.number}`);
  const warn = shown.length === 0 ? {} : { pieces: { renumbered: named.renumbered, message: `${label}'s pieces changed since they were numbered, so ${shown.join(" and ")} may now be ${shown.length === 1 ? "another piece" : "other pieces"}: check the items that use ${shown.length === 1 ? "it" : "them"}, then edit ${label} to keep its pieces as they are now` } };
  return { status: "built", bodies: kept, holds: [b.handle], shelled: { open, bodies: [...out.bodies] }, ...(Object.keys(pieceFaces).length > 0 ? { pieceFaces, pieceSources } : {}), ...warn };
}

/** The origin's planes, axes and point as the kernel takes them: the planes facing as the sketch planes do (sketch.ts `planeOf`). */
export const ORIGIN_GIVEN: Record<string, ConstructGiven> = {
  XY: { plane: { point: [0, 0, 0], normal: [0, 0, 1] } },
  XZ: { plane: { point: [0, 0, 0], normal: [0, -1, 0] } },
  YZ: { plane: { point: [0, 0, 0], normal: [1, 0, 0] } },
  X: { axis: { point: [0, 0, 0], direction: [1, 0, 0] } },
  Y: { axis: { point: [0, 0, 0], direction: [0, 1, 0] } },
  Z: { axis: { point: [0, 0, 0], direction: [0, 0, 1] } },
  O: { point: [0, 0, 0] },
};

/**
 * An earlier construction's answer as the kernel takes it back (kernel #220's
 * bug hunt): only its point and normal or direction, any other key being
 * refused, and its `near` (where it is drawn, beside what it was made from)
 * as its point, not its foot, so a midplane of it sees it from where it lies.
 */
export function givenOf(a: ConstructAnswer): ConstructGiven {
  if (a.kind === "plane") return { plane: { point: a.near, normal: a.normal } };
  if (a.kind === "axis") return { axis: { point: a.near, direction: a.direction } };
  return { point: a.point };
}

/**
 * A construction's result (step 59a1): greyed while an item it is made from
 * is suppressed or greyed (Q3, as a sketch by its face); else each name found
 * again on the bodies built so far (rule 3 for a face, rule 5 for an edge, a
 * corner where all its edges meet) or an earlier construction's answer, and
 * the kernel's `body_construct` asked, its answer the item's now. A name found
 * nowhere or twice holds the item at its last answer (`held`), never moved
 * onto something else; a construction the kernel refuses (planes now
 * parallel) fails the item in the kernel's words. A line on a straight edge
 * runs the way it did (`wayRound`).
 */
async function constructRun(f: Feature, done: Record<string, FeatureResult>, bodies: Bodies, cache: BodyCache, kernel: KernelCalls): Promise<FeatureResult> {
  for (const id of f.dependsOn) {
    const r = done[id];
    if (r?.status === "suppressed") return { status: "greyed", by: id };
    if (r?.status === "greyed") return { status: "greyed", by: r.by };
  }
  const label = f.provenance.self.label;
  const c = constructOf(f);
  const held = (cause: "lost" | "ambiguous", slot: string, message: string): FeatureResult => ({ status: "built", construct: c.answer, ...(c.base && { base: c.base }), held: { cause, slot, message } });
  const lostWords = (slot: string) => `${label} can't find its ${slot} any more: an edit before it changed or removed it, so it stays where it was`;
  const twiceWords = (slot: string) => `${label} can't tell which is its ${slot} any more: an edit before it made two alike, so it stays where it was`;
  // Every body built so far, named as the screen names them (as a Chamfer's edges and a pin's are found).
  const ids = Object.keys(bodies);
  let named: { list: NamedBody[]; names: DesignNames } | null = null;
  const names = async () => {
    if (named === null) {
      const list = await Promise.all(ids.map((k) => namedOf(k, bodies[k], cache, 0)));
      named = { list, names: designNames(list) };
    }
    return named;
  };
  const make: Record<string, unknown> = { kind: c.make };
  let line: EdgeLine | null = null;
  // The body it goes with (`ConstructBase`): the first one a slot is made on, and whether every slot is on it.
  const bases: (NonNullable<Extract<FeatureResult, { status: "built" }>["base"]> | null)[] = [];
  const baseAt = (list: readonly NamedBody[], body: number, faces: readonly number[], name?: string) => {
    // Of the faces there, the one whose name comes first, so an edit never swaps them: on a Combine's result each has its own frame.
    const nameOf = (face: number) => list[body].faces[face].names[0] ?? "";
    const [face] = [...faces].sort((a, b) => (nameOf(a) < nameOf(b) ? -1 : nameOf(a) > nameOf(b) ? 1 : 0));
    const frame = face === undefined ? null : namedFrame(bodies[ids[body]], face, name ?? nameOf(face));
    bases.push({ body: { ...bareFrame(frame ?? worldFrame()), size: frame?.size ?? 1 }, of: ids[body] });
  };
  for (const slot of CONSTRUCT_KINDS[c.make].slots as readonly string[]) {
    const ref = readConstructRef(c.inputs[slot])!;
    if (ref.kind === "origin") {
      make[slot] = ORIGIN_GIVEN[ref.name];
      bases.push(null);
    } else if (ref.kind === "construct") {
      const r = done[ref.item];
      if (r?.status !== "built" || r.construct === undefined) return held("lost", slot, r === undefined ? `${label}'s ${slot} was deleted, so it stays where it was` : `${label}'s ${slot} is not built, so it stays where it was`);
      make[slot] = givenOf(r.construct);
      bases.push(r.base ?? null);
    } else if (ref.kind === "face") {
      const { list, names: n } = await names();
      const found = resolveFaceName(list, n, { name: ref.name });
      if ("lost" in found) return held("lost", slot, lostWords(slot));
      // A face split in two (or found whole on one piece of two) is never guessed between.
      if ("ambiguous" in found || found.warning !== null) return held("ambiguous", slot, twiceWords(slot));
      make[slot] = { pick: { body: bodies[ids[found.body]].handle, face: found.index } };
      baseAt(list, found.body, [found.index], ref.name);
    } else {
      const { list, names: n } = await names();
      const edges = (ref.kind === "edge" ? [ref.held] : ref.edges).map((e) => heldEdgeAt(e, n));
      const why = edges.find((e) => "cause" in e);
      if (why !== undefined && "cause" in why) return why.cause === "point-lost" ? held("lost", slot, lostWords(slot)) : held("ambiguous", slot, twiceWords(slot));
      const found = edges as { body: number; edge: number }[];
      const body = found[0].body;
      if (found.some((e) => e.body !== body)) return held("lost", slot, lostWords(slot));
      baseAt(list, body, found.flatMap((e) => list[body].view.edge_faces[e.edge] ?? []));
      if (ref.kind === "edge") {
        const { view } = list[body];
        const { edge } = found[0];
        const given = { pick: { body: bodies[ids[body]].handle, edge } };
        make[slot] = given;
        if (slot === "line" && view.edge_types[edge] === "line") line = { given, body: list[body], edge, corners: vertexNames(view, withHeldEdges(namesOfBody(bodies[ids[body]], view), n, body)).vertices };
      }
      else {
        // The corner where every one of its edges ends: exactly one, or it is lost (they no longer meet) or ambiguous.
        const view = list[body].view;
        const ends = found.map((e) => new Set(view.edge_vertices[e.edge] ?? []));
        const shared = [...ends[0]].filter((v) => ends.every((set) => set.has(v)));
        if (shared.length === 0) return held("lost", slot, lostWords(slot));
        if (shared.length > 1) return held("ambiguous", slot, twiceWords(slot));
        make[slot] = { pick: { body: bodies[ids[body]].handle, vertex: shared[0] } };
      }
    }
  }
  if (c.distance !== undefined) make.distance = c.distance;
  if (c.angle !== undefined) make.angle = c.angle;
  const answer = (await kernel.call("body_construct", make as ConstructMake)) as ConstructAnswer;
  const first = bases.find((b) => b !== null);
  const alone = first !== undefined && bases.every((b) => b !== null && b.loose !== true && (bases.length === 1 || (b.of !== undefined && b.of === first.of)));
  const base = first && { body: first.body, ...(!alone ? { loose: true as const } : first.of !== undefined && { of: first.of }) };
  if (line === null || answer.kind === "point") return { status: "built", construct: answer, ...(base && { base }) };
  return { status: "built", ...(base && { base }), ...(await wayRound(c, answer, make, line, kernel)) };
}

/** A construction's line that is a straight edge: the kernel's pick, the named body it is on, its index there and that body's corners' names. */
interface EdgeLine {
  given: ConstructGiven;
  body: NamedBody;
  edge: number;
  corners: readonly (string | null)[];
}

/**
 * Whether the two faces beside straight edge `e` turn the right-handed way
 * round `along` in the order the kernel lists them: +1 when the first's
 * normal × the second's is along it, −1 when against, 0 when it can't be
 * told. Of a curved face, or two that run on into each other, it is by
 * where the middles of the faces lie from the edge's.
 */
function handed(view: BodyView, e: number, along: readonly number[]): number {
  const [f, g] = view.edge_faces[e] ?? [];
  if (f === undefined || g === undefined || f === g) return 0;
  const round = (u: readonly number[], v: readonly number[]) => (u[1] * v[2] - u[2] * v[1]) * along[0] + (u[2] * v[0] - u[0] * v[2]) * along[1] + (u[0] * v[1] - u[1] * v[0]) * along[2];
  const [n, m] = [view.face_normals[f], view.face_normals[g]];
  if (n && m) {
    const t = round(n, m);
    // Two flat faces with an edge between them never lie within the kernel's angle limit of one plane, so this is no near miss.
    return Math.sign(t);
  }
  const from = (face: number) => view.face_centroids[face].map((x, k) => x - view.edge_middles[e][k]);
  // Seen from inside the body the first face lies on one side and the second on the other; the same way round every time.
  return Math.sign(round(from(f), from(g)));
}

/**
 * A construction whose line is a straight edge of a body, its line running
 * the way it did (bug-reports #75 M2-3). The kernel runs a line the way its
 * edge runs, which goes with the loop of the edge's face, so a cut reaching
 * the edge's corner can turn it over: an axis then points the other way (a
 * Pattern round it turned the other way) and a plane at 30° about it stood
 * at −30°. So the item keeps its line's `way` (Design data version 35): the
 * corners it runs from and to, either one still there saying which way that
 * is (as a projected line's do, projection.ts `placesOf`), and the faces
 * beside it, saying it by their normals. Both turn with the body when a Move
 * does. They differ when an extrude is flipped (an upright edge's corners
 * change places, a cap's normal turns over), which turns nothing round: then,
 * and with neither there or none kept yet (just made, or an older file), it
 * runs whichever way answers nearer the last answer, so a file opens as it
 * was saved. `answer` is the kernel's to `make`, its line the edge's own way.
 */
async function wayRound(c: ConstructParams, answer: Exclude<ConstructAnswer, { kind: "point" }>, make: Readonly<Record<string, unknown>>, line: EdgeLine, kernel: KernelCalls): Promise<{ construct: ConstructAnswer; way?: LineWay }> {
  const facing = (a: ConstructAnswer) => (a.kind === "plane" ? a.normal : a.kind === "axis" ? a.direction : [0, 0, 0]);
  const dot = (a: readonly number[], b: readonly number[]) => a.reduce((sum, x, k) => sum + x * b[k], 0);
  // The same construction with its line run the other way: an axis and a plane through the line and a point turn over
  // (normal d × (p − a)), and a plane turned about the line turns as far the other way.
  const over = async (): Promise<ConstructAnswer> => {
    const back = (v: readonly number[]) => v.map((x) => -x + 0) as [number, number, number];
    if (c.make === "angle_plane") return (await kernel.call("body_construct", { ...make, angle: -c.angle! } as ConstructMake)) as ConstructAnswer;
    return answer.kind === "axis" ? { ...answer, direction: back(answer.direction) } : { ...answer, normal: back(answer.normal) };
  };
  const { view, faces } = line.body;
  // The edge's ends and the faces beside it in the order the kernel runs it.
  const along = facing((await kernel.call("body_construct", { kind: "axis_along", line: line.given })) as ConstructAnswer);
  const [v0, v1] = view.edge_vertices[line.edge];
  const [p, q] = [view.vertex_points[v0], view.vertex_points[v1]];
  const [from, to] = dot(along, [0, 1, 2].map((k) => q[k] - p[k])) >= 0 ? [v0, v1] : [v1, v0];
  const [a, b] = [line.corners[from], line.corners[to]];
  const hand = handed(view, line.edge, along);
  const beside = (view.edge_faces[line.edge] ?? []).map((f) => faces[f].names);
  const [f, g] = hand > 0 ? beside : [beside[1], beside[0]];
  // +1 when the names say it runs as it did, −1 the other way, 0 when they don't say.
  const said = (first: boolean, second: boolean, firstBack: boolean, secondBack: boolean) => Number(first || second) - Number(firstBack || secondBack);
  const { ends, faces: kept } = c.way ?? {};
  const byEnds = ends === undefined ? 0 : said(a === ends[0], b === ends[1], a === ends[1], b === ends[0]);
  const byFaces = kept === undefined || hand === 0 ? 0 : said(f.includes(kept[0]), g.includes(kept[1]), f.includes(kept[1]), g.includes(kept[0]));
  let turned = byEnds + byFaces < 0;
  let other: ConstructAnswer | null = null;
  if (byEnds + byFaces === 0) {
    other = await over();
    turned = dot(facing(other), facing(c.answer)) > dot(facing(answer), facing(c.answer));
  }
  const construct = turned ? (other ?? (await over())) : answer;
  const inOrder = (x: string, y: string): [string, string] => (turned ? [y, x] : [x, y]);
  const way: LineWay = {
    ...(a !== null && b !== null && a !== b && { ends: inOrder(a, b) }),
    ...(hand !== 0 && f.length > 0 && g.length > 0 && f[0] !== g[0] && { faces: inOrder(f[0], g[0]) }),
  };
  return { construct, ...((way.ends !== undefined || way.faces !== undefined) && { way }) };
}

/** Combine's operations as the kernel names them. */
const KERNEL_OP: Record<string, BooleanOp> = { join: "union", cut: "subtract", intersect: "intersect" };

/** A body as boolean-names.ts names it (built-body.ts `namedBody`), its view asked of the cache. */
const namedOf = async (id: string, b: BuiltBody, cache: BodyCache, place: number): Promise<NamedBody> => namedBody(id, b, await cache.view(b.handle), place);

/** A boolean step's input (`booleanSteps`): its body id, kernel body, body, place in made order and the id it keeps (an Extrude join's). */
export interface StepInput {
  id: string;
  handle: BodyHandle;
  b: BuiltBody;
  place: number;
  keepsId?: number;
}

/** Each input of a step named, as boolean-names.ts names a body (each is meshed for it). */
async function namedInputs(pending: readonly StepInput[], cache: BodyCache): Promise<NamedBody[]> {
  const inputs: NamedBody[] = [];
  for (const x of pending) {
    const named = await namedOf(x.id, x.b, cache, x.place);
    inputs.push(x.keepsId !== undefined ? { ...named, keepsId: x.keepsId } : named);
  }
  return inputs;
}

/**
 * A boolean step's answer named (`combineNames`) from the meshes of its inputs and answer, with each result body's
 * faces' origins, frames and turned faces (`NamedStep`): all that Design keeps of the step but the bodies' places.
 */
async function namedStep(feature: string, op: BooleanOp, inputs: readonly NamedBody[], result: BooleanResult, built: ReadonlyMap<BodyHandle, BuiltBody>, cache: BodyCache, firstPiece: number, own: string | undefined): Promise<NamedStep> {
  const [t, ...ts] = inputs;
  const views = await Promise.all(result.bodies.map((h) => cache.view(h)));
  // Numbered by rank alone, on from the last boolean's; the remembered pieces are found once all are made (booleanSteps).
  const named = combineNames(feature, op, t, ts, result, views, firstPiece, undefined, own);
  if ("failed" in named) return named;
  const bodies: Extract<NamedStep, { bodies: unknown }>["bodies"] = [];
  for (const nb of named.bodies) {
    const h = result.history[result.bodies.indexOf(nb.handle)];
    const frames = framesOfResult(h, built);
    const faces = withOrigins(nb.faces, h, inputs, frames, built);
    const reversed = reversedOfResult(h, views[result.bodies.indexOf(nb.handle)], new Map(inputs.map((x) => [x.handle, { built: built.get(x.handle)!, view: x.view }])));
    bodies.push({ id: nb.id, handle: nb.handle, faces, made: nb.made, ...(frames && { frames }), ...(reversed && { reversed }) });
  }
  return { bodies };
}

/**
 * A Combine's result (step 35f1; rules: docs/document-model.md section 8,
 * and the behaviour answers in the kernel repo's booleans plan): greyed
 * while an item whose body it uses is suppressed or greyed (Q3); failed
 * naming the first of its target and tools that was deleted, isn't built
 * or is gone (used up by an earlier Combine); else the kernel's boolean of
 * the target with each tool in the order picked, its result named by
 * rule 1 to 4 (`combineNames`): the piece keeping the target's id takes
 * its place, the others are `body:<combine>/piece:<k>`, and the tools are
 * gone from here on unless kept. All or none: a refusal (in the kernel's
 * words, with where a result would touch itself) or a result with nothing
 * left changes no body. The inputs are held (`holds`), so the next rebuild
 * finds them built.
 */
async function combineRun(doc: DesignDocument, f: Feature, done: Record<string, FeatureResult>, bodies: Bodies, cache: BodyCache): Promise<FeatureResult> {
  for (const id of f.dependsOn) {
    const r = done[id];
    if (r?.status === "suppressed") return { status: "greyed", by: id };
    if (r?.status === "greyed") return { status: "greyed", by: r.by };
  }
  const { target, tools, operation, keepTools } = combineBodies(f);
  const splits = splitsNow(doc, f, bodies);
  const r = await booleanSteps(doc, f, splitSteps([target], tools, keepTools, operation, splits.here), operation, "combine", done, bodies, cache, false, splits.here);
  return r.status === "built" && splits.fresh.length > 0 ? { ...r, splits: splits.fresh } : r;
}

/**
 * Whether a Cut or Intersect the kernel refused was refused because it
 * leaves nothing of `target`, told from the bodies themselves, never from
 * the kernel's sentence: the tools one at a time, each piece left so far cut
 * by the tool. Intersect keeps nothing of a piece the tool's Cut takes
 * nothing from (misses.ts); Cut leaves nothing of one that is the same
 * piece once intersected with the tool. Anything refused on the way
 * answers false, so the first refusal is said as it is.
 */
async function nothingLeft(cache: BodyCache, operation: CombineOperation, target: BodyHandle, tools: readonly BodyHandle[]): Promise<boolean> {
  if (operation === "join") return false;
  const ask = async (a: BodyHandle, b: BodyHandle, op: BooleanOp): Promise<BooleanResult | null> => {
    try {
      return await cache.boolean(a, [b], op);
    } catch (e) {
      if (timedOut(e) || stoppedKernel(e) || !(e instanceof KernelError)) throw e;
      return null;
    }
  };
  let left: BodyHandle[] = [target];
  for (const tool of tools) {
    const next: BodyHandle[] = [];
    for (const piece of left) {
      const cut = await ask(piece, tool, "subtract");
      const apart = cut !== null && missedTools("cut", piece, [tool], cut).length > 0;
      if (operation === "cut" && cut !== null) next.push(...cut.bodies);
      if (operation === "intersect" ? apart : cut !== null) continue;
      const both = await ask(piece, tool, "intersect");
      if (both === null) return false;
      if (operation === "intersect") next.push(...both.bodies);
      else if (!leavesNoFace(tool, both) && !joinsInside(piece, (await cache.view(piece)).faces, tool, both)) return false;
    }
    left = next;
  }
  return left.length === 0;
}

/** One boolean of a target body with tools (body ids), in an item's run: the target keeps its id, the tools are used up unless kept. */
interface BooleanStep {
  target: string;
  tools: readonly string[];
  keepTools: boolean;
  /** A Join's: those of its tools that came off its target since (splits.ts), always used up, each keeping its id where it is in no piece with an earlier one. */
  pieces?: readonly string[];
  /** An Intersect's with another part of a tool that came apart: its target is this body again, as it was before the item, `target` an id of its own no body has. */
  again?: string;
  /** Used up once this step is done, whatever its own tools. */
  uses?: readonly string[];
}

/**
 * The booleans of `targets` with `tools`, each body with the pieces that
 * came off it since (`splits`, splits.ts), so the answer is the one the
 * whole bodies would give: a Join takes a target's pieces in with it; a Cut
 * cuts each piece with every tool and its pieces; an Intersect keeps what
 * each piece shares with every tool, a tool in parts one part at a time
 * (its parts never meet, so neither do the answers).
 */
function splitSteps(targets: readonly string[], tools: readonly string[], keepTools: boolean, operation: CombineOperation, splits: readonly Split[]): BooleanStep[] {
  const whole = (b: string) => [b, ...splitsFrom(splits, [b]).map((s) => s.piece)];
  const all = tools.flatMap(whole);
  if (operation === "join") return targets.map((target, i) => ({ target, tools: [...all, ...whole(target).slice(1)], keepTools: keepTools || i < targets.length - 1, pieces: whole(target).slice(1) }));
  const cuts = targets.flatMap(whole);
  if (operation === "cut" || all.length === tools.length) return cuts.map((target, i) => ({ target, tools: all, keepTools: keepTools || i < cuts.length - 1 }));
  // One part of each tool at a time, every choice of them.
  const choices = tools.map(whole).reduce<string[][]>((sets, parts) => sets.flatMap((set) => parts.map((p) => [...set, p])), [[]]);
  const steps = cuts.flatMap((target) => choices.map((set, k): BooleanStep => ({ target: k === 0 ? target : `${target}#again:${k}`, tools: set, keepTools: true, ...(k > 0 && { again: target }) })));
  if (!keepTools) steps[steps.length - 1].uses = all;
  return steps;
}

/**
 * Item `f`'s booleans (a Combine's one; an operation extrude's, `operationRun`),
 * in order, each piece not keeping a target's id numbered on from the
 * last: failed naming the first body that was deleted, isn't built or is
 * gone (used up by an earlier item), or with the kernel's refusal, or a
 * result with nothing left, and then no body changes (all or none).
 * `verb` words a body with nothing to work on. The inputs are held.
 * `splits` are the pieces that came off its bodies since (splits.ts), among
 * the steps' bodies already: a body and its pieces are one body to the
 * person, so nothing left of one of them is no failure while another part
 * is left (the first left takes the body's id), and a tool that reaches one
 * part reaches the body.
 * `parts` are the ids an operation extrude's own bodies go by, its own body's first (version 36: several profiles may
 * make several), each looked at by itself for one that changes nothing (misses.ts `idle`).
 */
async function booleanSteps(doc: DesignDocument, f: Feature, steps: readonly BooleanStep[], operation: CombineOperation, verb: string, done: Record<string, FeatureResult>, bodies: Bodies, cache: BodyCache, grouped = false, splits: readonly Split[] = [], parts: readonly string[] = []): Promise<FeatureResult> {
  const label = f.provenance.self.label;
  const nameOf = (id: string) => f.provenance.from.find((x) => x.id === id)?.label ?? id;
  const places = new Map(doc.timeline.features.map((x, i) => [x.id, i] as const));
  // Worked on a copy, so a step refused leaves every body as it was.
  const work: Bodies = Object.assign(Object.create(null), bodies);
  const had = new Set(Object.keys(bodies));
  const holds: BodyHandle[] = [];
  const made: BodyHandle[] = []; // the bodies of its own an equal pick needed (below)
  const ids: string[] = [];
  let firstPiece = 1;
  // Each piece the data numbered with its faces (hunt 11-06): it stays on the piece with those faces. An operation
  // extrude's too (hunt 11-08: an earlier edit could hand a Move another bar's piece without a word); editing the
  // extrude confirms them, as editing a Combine does (combine.ts `forgetPieces`).
  // A new body of several profiles' too (version 18, `unitedRun`).
  const remembers = isCombineItem(f) || isOperationExtrude(f) || hasMoreProfiles(f);
  // Rule 1 for an Extrude join (docs/document-model.md section 8): each piece holding a body it joins keeps the
  // earliest made one's id, by the item in the id, then the item's own body before its pieces, by number.
  const joins = isOperationExtrude(f) && operation === "join";
  // And its piece holding only the extrude is its own body (version 16), numbered and remembered by its faces as a piece.
  const own = joins ? bodyIdOf(f.id) : undefined;
  const madeKey = (id: string): [number, number] => [places.get(bodyItem(id)!) ?? Infinity, isPiece(id) ? Number(id.slice(id.lastIndexOf(":") + 1)) : 0];
  const remembered = new Map(remembers ? (doc.bodies ?? []).flatMap((b) => (b.faces !== undefined && (isPiece(b.id) || b.id === own) && bodyItem(b.id) === f.id ? [[b.id, b.faces] as const] : [])) : []);
  const pieceFaces: Record<string, string[]> = {};
  // Two of the item's bodies under one id would lose one of them without a word (SL #538 item 1): the numbering below
  // never gives one, and were it ever to, the item fails here and no body changes.
  const clash = (id: string): FeatureResult => ({ status: "failed", cause: "error", message: `${label} can't be made: two of its bodies would both be ${id}, so one would be lost (a fault in SpindleLabs, not in the design)`, ...(made.length > 0 ? { holds: made } : {}) });
  const misses: Miss[] = [];
  /** Those of its `parts` that changed something, or whose body a Cut left nothing of. */
  const busy = new Set<string>();
  for (const step of steps) {
    // Each input as it goes in: named (meshed) only when its step's names are not kept (`BodyCache.naming`).
    const pending: StepInput[] = [];
    const built = new Map<BodyHandle, BuiltBody>();
    const joined = step.pieces !== undefined && !joins ? [step.target, ...step.pieces] : joins ? [step.target, ...step.tools].filter((b) => (bodyItem(b) ?? f.id) !== f.id).sort((a, b) => madeKey(a)[0] - madeKey(b)[0] || madeKey(a)[1] - madeKey(b)[1]) : [];
    if (step.again !== undefined && bodies[step.again] !== undefined) work[step.target] = bodies[step.again];
    for (const body of [step.target, ...step.tools]) {
      // A profile's prism of the item's own (`unitedRun`: no body id of the design) is the item's.
      const maker = bodyItem(body) ?? f.id;
      // The item's own body (an operation extrude's, built just before) is no input of an earlier item.
      if (maker !== f.id) {
        const r = done[maker];
        if (r === undefined) return { status: "failed", cause: "deleted-input", input: maker, message: `${nameOf(maker)} was deleted, so ${label} has nothing to ${verb}` };
        if (r.status !== "built") return { status: "failed", cause: "failed-input", input: maker, message: `${nameOf(maker)} is not built, so ${label} can't use it` };
      }
      const b = work[body];
      if (b === undefined) return { status: "failed", cause: "failed-input", input: maker, message: `${label} can't use ${body === bodyIdOf(maker) ? nameOf(maker) : "a piece"}: an earlier Combine or extrude used it up or left no such piece` };
      // Equal bodies share one kernel body (`BodyCache.body`): a second pick of it gets a body of its own, so the
      // kernel sees the bodies the person picked, not one body as its own tool (35f1d, found by the monkey). A body
      // with no spec (a Combine's result, which its Copy shares: SL #624 item 3) gets its own from the kernel's
      // body_move by nothing, once more for each pick before it: the same faces in the same order, where they are.
      const copies = pending.filter((x) => x.handle === b.handle).length;
      const own = copies === 0 ? b : { ...b, handle: b.spec !== null ? await cache.body(b.spec, copies) : await cache.moved(b.handle, Array.from({ length: copies }, (): Motion => ({ move: [0, 0, 0] }))) };
      if (own !== b) made.push(own.handle);
      built.set(own.handle, own);
      pending.push({ id: body, handle: own.handle, b: own, place: places.get(b.feature) ?? places.get(maker)!, ...(joined.includes(body) ? { keepsId: joined.indexOf(body) } : {}) });
    }
    const [t, ...ts] = pending;
    const op = KERNEL_OP[operation];
    // A grouped join needs each input's bounds, so its inputs are named first.
    let inputs = grouped ? await namedInputs(pending, cache) : undefined;
    let result: BooleanResult;
    // Nothing left of one part of a body that came apart: said below when no part of the body is left.
    let nothing = false;
    try {
      // An extrude of several profiles (`unitedRun`): only the groups that may share a face are joined (SL #611 C1).
      if (grouped) result = await groupedJoin(cache, inputs!, new Set(Object.values(work).filter((b) => !pending.some((x) => x.handle === b.handle)).map((b) => b.handle)));
      else {
      result = await cache.boolean(t.handle, ts.map((x) => x.handle), op);
      // Equal inputs give the cached answer: when an earlier Combine already holds it (two equal boxes each cut by
      // one kept tool), this one asks for a body of its own, so no two bodies share one kernel body (hunt 11-06).
      const taken = new Set(Object.values(work).map((b) => b.handle));
      for (let copy = 1; result.bodies.some((h) => taken.has(h)); copy++) result = await cache.boolean(t.handle, ts.map((x) => x.handle), op, copy);
      }
    } catch (e) {
      if (timedOut(e) || stoppedKernel(e)) throw e;
      if (splits.length > 0 && e instanceof KernelError && e.kind === "invalid-input") nothing = await nothingLeft(cache, operation, t.handle, ts.map((x) => x.handle));
      if (nothing) result = { bodies: [], history: [] };
      else if (e instanceof KernelError && (e.kind === "invalid-input" || e.kind === "non-manifold-result" || e.kind === "thin-result")) {
        // Refused, it still holds the bodies it made for an equal pick, so the next rebuild needn't build them again
        // (a body cut by its own Duplicate, then joined with it: SL #360's seed 11).
        // SL #677 item 1, as curved booleans grew (37df: flat faces and cylinders): a body with a sphere face is refused
        // whatever else is asked, so with one among the inputs the item says so in the app's words; with a cylinder among
        // them, a refusal naming two faces is two faces meeting side on or coming too close, said in the app's words too.
        // Told by the bodies' own face types and the refusal's named faces, never by the kernel's sentence (whose words
        // are the kernel's: "face 1 of the tool is curved (part of a sphere) ..."). Asked of the cache only here, on a
        // refusal (a step that builds never meshes its inputs for this).
        const types = e.kind !== "invalid-input" ? [] : await Promise.all(pending.map(async (x) => (await cache.view(x.handle)).face_types));
        const who = refusedRound(types, e.inputs.flatMap((x) => (x.input === "face" ? [{ body: x.body, face: x.face }] : [])));
        // The bodies the refusal names, by their place in the call (0 the target, k tool k, as the kernel names them
        // through every tool), so a Combine of many tools says which ones (Ben's robot arm,
        // 2026-12-11: 90 tools and "Combine one tool at a time to see which").
        // Only bodies told apart in words are named (an extrude's own prisms are all said as the extrude); only a
        // Combine's are handed on, for its panel to offer leaving a tool out.
        // A result that would touch itself names places, not faces: the bodies are those whose surface passes through the
        // first of them (`touchedBodies`), the place the words give. A Pattern says its touches in its own words
        // (`patternJoinWords`: "copy 1 only touches the rest").
        const touching = e.kind === "non-manifold-result" && e.touches.length > 0 && !isPatternItem(f);
        const named = touching ? await touchedBodies(cache, pending, e.touches[0]) : refusedBodies(e.inputs, pending.map((x) => x.id));
        const words = [...new Set(named.map((b) => bodyWords(doc, f, b)))];
        const where = (who !== null || touching) && words.length >= 2 ? `where ${listWords(words)} meet, ` : "";
        // With the bodies named, the kernel's own "tool 2: " (a count the person never sees) says nothing more.
        const kernels = where === "" ? e.message : e.message.replace(/^tool \d+: /, "");
        return { status: "failed", cause: "error", message: `${label} can't be made: ${where}${who === null ? kernels : roundWords(who, where !== "")}`, ...(isCombineItem(f) && named.length > 0 ? { bodies: named } : {}), ...(e.touches.length > 0 ? { touches: e.touches } : {}), ...(e.thin.length > 0 ? { thin: e.thin } : {}), ...(made.length > 0 ? { holds: made } : {}) };
      }
      else throw e;
    }
    if (nothing) {
      for (const p of parts) busy.add(p);
      holds.push(...pending.map((x) => x.handle));
      for (const b of [step.target, ...(step.keepTools ? [] : step.tools), ...(step.uses ?? [])]) delete work[b];
      continue;
    }
    const missed = missedTools(operation, t.handle, ts.map((x) => x.handle), result);
    // SL #583 item 3: a Join's tool none of whose faces is left lies wholly inside, so its words never say it doesn't reach.
    const inside = operation === "join" ? missed.filter((i) => leavesNoFace(ts[i].handle, result)).map((i) => step.tools[i]) : [];
    // SL #677 item 3: an extrude joined wholly inside the body and flush with a face of it (the sketch on a face,
    // extruded into the body) adds nothing, though its flush face is merged into the body's (misses.ts `joinsInside`).
    // Only an operation extrude's Join asks or warns (a Combine's never does), so only it is looked at.
    if (joins && !grouped)
      for (const [i, tool] of ts.entries())
        if (!missed.includes(i) && mayJoinInside(t.handle, tool.handle, result) && joinsInside(t.handle, (await cache.view(t.handle)).faces, tool.handle, result)) {
          missed.push(i);
          inside.push(step.tools[i]);
        }
    for (const [i, tool] of step.tools.entries()) if (!missed.includes(i)) busy.add(tool);
    // An extrude joined to several bodies: which of them it is one body with, as it may reach only some.
    let reach: Pick<Miss, "joined" | "apart"> = {};
    if (joins && !grouped && parts.length > 1 && missed.length > 0) {
      // Its own bodies are several: it is one body with those any of them is one body with, and adds nothing when none does.
      const mine = ts.filter((x) => parts.includes(x.id));
      const others = [t, ...ts.filter((x) => !parts.includes(x.id))];
      for (const p of mine) {
        const at = joinedWith(p.handle, others.map((x) => x.handle), result);
        if (at.length === 0 || inside.includes(p.id)) busy.delete(p.id);
        else busy.add(p.id);
      }
      const at = new Set(mine.flatMap((p) => joinedWith(p.handle, others.map((x) => x.handle), result)));
      const none = !parts.some((p) => busy.has(p));
      const apart = others.filter((_, i) => !at.has(i)).map((x) => x.id);
      if (none || apart.length > 0) {
        const within = none && parts.some((p) => inside.includes(p));
        misses.push({ target: step.target, tools: others.length === 1 ? [own!] : [...apart.filter((b) => b !== step.target), own!], ...(within && { inside: [own!] }), ...(others.length > 1 && { joined: others.filter((_, i) => at.has(i)).map((x) => x.id), apart }) });
      }
      missed.length = 0; // said above
    } else if (joins && !grouped && step.tools.length > 1 && missed.length > 0) {
      const mine = ts[ts.length - 1].handle;
      const others = [t, ...ts.slice(0, -1)];
      const at = joinedWith(mine, others.map((x) => x.handle), result);
      reach = { joined: at.map((i) => others[i].id), apart: others.filter((_, i) => !at.includes(i)).map((x) => x.id) };
      // Wholly inside one of the others and flush with it: it adds nothing there either (the first body is asked above).
      for (const i of at)
        if (i > 0 && !inside.includes(own!) && mayJoinInside(others[i].handle, mine, result) && joinsInside(others[i].handle, (await cache.view(others[i].handle)).faces, mine, result)) inside.push(own!);
    }
    if (missed.length > 0) misses.push({ target: step.target, tools: missed.map((i) => step.tools[i]), ...(inside.length > 0 && { inside }), ...reach });
    // The same step's names for this very answer, else worked out from the meshes and kept (SL #677 item 2).
    const key = cache.namingKey(f.id, op, pending, firstPiece, own);
    let named = cache.naming(result, key);
    if (named === undefined) {
      inputs ??= await namedInputs(pending, cache);
      named = await namedStep(f.id, op, inputs, result, built, cache, firstPiece, own);
      cache.keepNaming(result, key, named);
    }
    if ("failed" in named) return { status: "failed", cause: "error", message: `${label} can't be made: ${named.failed}`, ...(made.length > 0 ? { holds: made } : {}) };
    const targetFeature = work[step.target].feature;
    // What each input came off itself: it is still off it (a later item takes it by that, `newSplits`).
    const cameOff = new Map([step.target, ...step.tools].flatMap((b) => (work[b].from !== undefined ? [[b, work[b].from!] as const] : [])));
    // Each input's item, for a piece keeping its id (an Extrude join's other bodies, hunt 11-08).
    const featureOf = new Map([step.target, ...step.tools].map((b) => [b, work[b].feature] as const));
    for (const tool of [...(step.keepTools ? (step.pieces ?? []) : step.tools), ...(step.uses ?? [])]) delete work[tool];
    delete work[step.target];
    const twice = named.bodies.find((nb, i) => nb.id in work || named.bodies.findIndex((x) => x.id === nb.id) !== i);
    if (twice !== undefined) return clash(twice.id);
    // The part of a body kept again is a piece of the item, numbered after the step's others.
    const again = step.again === undefined ? undefined : `${bodyIdOf(f.id)}/piece:${firstPiece + named.bodies.length - 1}`;
    for (const { id: was, ...rest } of named.bodies) {
      const nb = { ...rest, id: was === step.target && again !== undefined ? again : was };
      const { faces, frames, reversed } = nb;
      const piece = !featureOf.has(nb.id) || nb.id === own;
      work[nb.id] = { feature: nb.id === step.target ? targetFeature : (featureOf.get(nb.id) ?? f.id), handle: nb.handle, spec: null, named: { faces, made: nb.made }, by: f.id, ...(frames && { frames }), ...(piece ? { from: step.again ?? step.target } : cameOff.has(nb.id) && { from: cameOff.get(nb.id)! }), ...(reversed && { reversed }) };
      if (!ids.includes(nb.id)) ids.push(nb.id);
      if (piece) {
        firstPiece++;
        if (remembers) pieceFaces[nb.id] = shownFaces(nb.faces);
      }
    }
    holds.push(...pending.map((x) => x.handle));
  }
  // A body with nothing left of the part keeping its id, but another part still here, is that part now, and what came
  // off that part is off the body. First each piece it was in, with what this item made of it (an Intersect with a tool
  // in parts); one with nothing left at all is gone, and what came off it is off what it came off.
  const become = (left: string, target: string, from: string | undefined) => {
    const { from: _from, ...part } = work[left];
    // It is that body's item's from here on, as every other part keeping its id is.
    work[target] = { ...part, feature: bodies[target].feature, ...(from !== undefined && { from }) };
    delete work[left];
    delete pieceFaces[left];
    ids.splice(0, ids.length, ...new Set(ids.map((id) => (id === left ? target : id))));
    offNow(left, target);
  };
  const offNow = (gone: string, onto: string) => {
    for (const [id, b] of Object.entries(work)) if (b.from === gone && id !== onto) work[id] = { ...b, from: onto };
  };
  const targets = [...new Set(steps.map((s) => s.again ?? s.target))];
  for (const { piece, of } of splits) {
    if (piece in work || !targets.includes(piece)) continue;
    const left = ids.find((id) => id in work && work[id].from === piece);
    if (left !== undefined) become(left, piece, of);
    else offNow(piece, of);
  }
  for (const target of splits.length === 0 ? [] : targets.filter((t) => !splits.some((s) => s.piece === t))) {
    if (target in work) continue;
    const parts = splitsFrom(splits, [target]).map((s) => s.piece);
    // Its other parts first, then the pieces this item made of it.
    const left = parts.find((p) => p in work) ?? ids.find((id) => id in work && work[id].from === target);
    if (left === undefined) return { status: "failed", cause: "error", message: `${label} can't be made: it would leave nothing of ${bodyWords(doc, f, target)}`, ...(made.length > 0 ? { holds: made } : {}) };
    become(left, target, undefined);
  }
  // One numbering for the whole item (docs/document-model.md section 8, "one feature, one renaming"): each remembered
  // piece stays on the piece with its faces, whichever boolean made it, and the others take the numbers no piece has.
  // Numbered a boolean at a time, a new chunk of one body took the number a chunk of another body was remembered with,
  // and one overwrote the other: a whole chunk gone from the design, by the order the bodies were picked in.
  const numbered = Object.keys(pieceFaces);
  const settled = pieceIds(f.id, numbered.map((id) => pieceFaces[id]), remembered, own);
  const pieces = numbered.map((id) => ({ body: work[id], faces: pieceFaces[id] }));
  for (const id of numbered) {
    delete work[id];
    delete pieceFaces[id];
  }
  for (const [i, { body, faces }] of pieces.entries()) {
    if (settled.ids[i] in work || settled.ids[i] in pieceFaces) return clash(settled.ids[i]);
    if (body !== undefined) work[settled.ids[i]] = body;
    pieceFaces[settled.ids[i]] = faces;
  }
  const renumbered = settled.renumbered;
  for (const [i, id] of ids.entries()) if (numbered.includes(id)) ids[i] = settled.ids[numbered.indexOf(id)];
  for (const id of Object.keys(bodies)) if (!(id in work)) delete bodies[id];
  Object.assign(bodies, work);
  const kept = ids.filter((id) => id in work);
  if (splits.length > 0) misses.splice(0, misses.length, ...missedWhole(misses, splits, steps, isOperationExtrude(f) ? bodyIdOf(f.id) : undefined));
  const idle = parts.filter((p) => !busy.has(p)).length;
  if (operation !== "intersect" && idle > 0 && idle < parts.length) misses.push({ target: parts[0], tools: [parts[0]], idle });
  const faces = Object.fromEntries(Object.entries(pieceFaces).filter(([id]) => id in work));
  // Each body of its own it made (a piece, an Extrude Join's own body), with the target it came from (step 66b3):
  // a body it was given keeps what it came off itself (`cameOff`), which the item that made it names.
  const sources = Object.fromEntries(kept.flatMap((id) => ((id === own || !had.has(id)) && work[id].from !== undefined ? [[id, work[id].from] as const] : [])));
  // By the numbers the browser shows them with ("Body 5"); a remembered piece always has one.
  const shown = renumbered.map((id) => `Body ${doc.bodies!.find((b) => b.id === id)!.number}`);
  const warn = shown.length === 0 ? {} : { pieces: { renumbered, message: `${label}'s pieces changed since they were numbered, so ${shown.join(" and ")} may now be ${shown.length === 1 ? "another piece" : "other pieces"}: check the items that use ${shown.length === 1 ? "it" : "them"}, then edit ${label} to keep its pieces as they are now` } };
  // A Combine Join of bodies that don't meet keeps them as separate bodies with no warning (Ben's Fusion answer F2); an
  // Extrude Join that reaches nothing still warns (#521).
  const missing = misses.length === 0 || operation === "intersect" || (operation === "join" && !isOperationExtrude(f)) ? {} : { misses: { list: misses, operation, message: missesMessage(doc, f, misses, operation) } };
  return { status: "built", bodies: kept, holds, ...(Object.keys(faces).length > 0 ? { pieceFaces: faces } : {}), ...(Object.keys(sources).length > 0 ? { pieceSources: sources } : {}), ...warn, ...missing };
}

/**
 * `misses` with each body and the pieces that came off it (`splits`) as the
 * one body they were: a tool misses a body only when no part of the one
 * reaches any part of the other, said of the bodies the item was given.
 */
function missedWhole(misses: readonly Miss[], splits: readonly Split[], steps: readonly BooleanStep[], own: string | undefined): Miss[] {
  const rootOf = (b: string): string => {
    const s = splits.find((x) => x.piece === b);
    return s === undefined ? b : rootOf(s.of);
  };
  const roots = (bodies: readonly string[]) => [...new Set(bodies.map(rootOf))];
  return roots(misses.map((m) => m.target)).flatMap((target): Miss[] => {
    const mine = misses.filter((m) => rootOf(m.target) === target);
    const m = mine[0];
    if (m.joined !== undefined && m.apart !== undefined) {
      // An extrude's Join, one step.
      const joined = roots(m.joined);
      const apart = roots(m.apart).filter((b) => !joined.includes(b));
      if (apart.length === 0 && !m.inside?.includes(own!)) return [];
      return [{ target, tools: roots(m.tools).filter((b) => b !== target), ...(m.inside && { inside: roots(m.inside) }), joined, apart }];
    }
    // A Cut: missed only by the tools whose every part misses every part of the target cut.
    const cut = steps.filter((s) => rootOf(s.target) === target);
    const all = [...new Set(cut.flatMap((s) => s.tools))];
    const tools = roots(all).filter((tool) => cut.every((s) => s.tools.filter((t) => rootOf(t) === tool).every((t) => mine.some((x) => x.target === s.target && x.tools.includes(t)))));
    return tools.length === 0 ? [] : [{ target, tools }];
  });
}

/**
 * The row's words for item `f`'s Cut or Join whose tools change nothing,
 * each body named as the browser shows it ("Body 2"), else by its item. A
 * piece the build itself made (an Extrude Join's own block) has no number
 * until the build is over, so the app says the words again with the
 * numbered document (workspace.ts `warningsOf`): the same file then reads
 * the same on its first build as when opened again (SL #677 item 5).
 */
export function missesMessage(doc: DesignDocument, f: Feature, misses: readonly Miss[], operation: "cut" | "join"): string {
  const label = f.provenance.self.label;
  const nameOf = (id: string) => f.provenance.from.find((x) => x.id === id)?.label ?? id;
  const numbers = bodyNumbers(doc);
  const bodyWords = (b: string) => (numbers.has(b) ? `Body ${numbers.get(b)}` : bodyItem(b) === f.id ? label : nameOf(bodyItem(b)!));
  return missWords(label, operation, misses, bodyWords, isOperationExtrude(f) ? bodyIdOf(f.id) : undefined, isOperationExtrude(f) ? cutBodies(extrudeOperation(f)!.bodies, misses) : []);
}

/**
 * A boolean result's face names with, on each face merged from several
 * input faces lying level (the history's `also`), the input faces it lies on
 * (boolean-names.ts `FaceNames.origins`, SL #502) and its frame then. An
 * input face that was itself merged by an earlier boolean hands on its own
 * origins in its place, each one's frame brought to now (`originFrameNow`),
 * on a face this boolean merges or leaves as it was (SL #759 item 1): the
 * input faces last through a later Cut or Join of the body, so a sketch on
 * a merged face keeps following the part it was drawn on.
 */
function withOrigins(faces: readonly FaceNames[], h: BooleanResult["history"][number] | undefined, inputs: readonly NamedBody[], frames: readonly (Plane | null)[] | undefined, built: ReadonlyMap<BodyHandle, BuiltBody>): readonly FaceNames[] {
  if (h === undefined) return faces;
  const byHandle = new Map(inputs.map((x) => [x.handle, x] as const));
  const had = (from: { body: BodyHandle; face: number } | undefined) => (from === undefined ? undefined : byHandle.get(from.body)?.faces[from.face]?.origins);
  const originsOf = (from: { body: BodyHandle; face: number } | undefined): NonNullable<FaceNames["origins"]> => {
    const input = from === undefined ? undefined : byHandle.get(from.body);
    if (input === undefined) return [];
    // Its own frame then (SL #707), for a sketch named after it to be carried by its input's Moves.
    const b = built.get(from!.body);
    const frame = b === undefined ? null : frameOfFace(b, from!.face);
    const merged = input.faces[from!.face];
    if (merged?.origins !== undefined)
      return merged.origins.map((o) => {
        const now = originFrameNow(frame, merged.frame, o.frame ?? null);
        return { names: o.names, view: o.view, face: o.face, ...(now !== null && { frame: now }), seen: o.seen ?? o.frame ?? WORLD_FRAME };
      });
    return [{ names: merged?.names ?? [], view: input.view, face: from!.face, ...(frame !== null && { frame }) }];
  };
  if (!h.faces.some((from, i) => (h.also?.[i]?.length ?? 0) > 0 || had(from) !== undefined)) return faces;
  return faces.map((face, i) => {
    const more = h.also?.[i] ?? [];
    if (more.length === 0 && had(h.faces[i]) === undefined) return face;
    const origins = [h.faces[i], ...more].flatMap(originsOf);
    const frame = frames?.[i] ?? null;
    return { ...face, origins, ...(frame !== null && { frame }) };
  });
}

/** The world's frame: an origin's frame when nothing moved it. */
const WORLD_FRAME: Plane = { origin: [0, 0, 0], xAxis: [1, 0, 0], normal: [0, 0, 1] };

/** Each piece the build made, by id, with the shown names of its faces as its item made them (hunt 11-06). */
export function builtPieceFaces(build: Pick<TimelineBuild, "results">): Map<string, string[]> {
  return new Map(Object.values(build.results).flatMap((r) => (r.status === "built" && r.pieceFaces ? Object.entries(r.pieceFaces) : [])));
}

/**
 * A Through all extrude's spec (version 23): its sketch's extrude `asked`
 * (at the distance last typed) made as long as `throughDistance` says for
 * the boxes round the bodies it picks as built so far. A body it picks that
 * is not there (deleted, used up) counts for nothing here, and the boolean
 * says so as for any extrude; with none there the spec is left as it is.
 * Refused in words when the bodies all lie behind its sketch.
 *
 * Through this wall only and Up to a face (version 37) are found by
 * found-end.ts, the kernel bodies made for it added to `holds`.
 */
async function endNow(doc: DesignDocument, f: Feature, asked: ExtrudeSpec, bodies: Bodies, cache: BodyCache, holds: BodyHandle[]): Promise<ExtrudeSpec | Extract<FeatureResult, { status: "failed" }>> {
  const picked = [...(extrudeOperation(f)?.bodies ?? []), ...(isOperationExtrude(f) ? splitsNow(doc, f, bodies).here.map((s) => s.piece) : [])].map((id) => bodies[id]).filter((b) => b !== undefined);
  if (!isThroughParams(f.intent.parameters)) {
    const got = await foundLength(endOfParams(f.intent.parameters), asked.spec, bodies, picked.map((b) => b.handle), cache);
    if (got === null) return asked;
    holds.push(...got.holds);
    return "why" in got ? { status: "failed", cause: "error", message: endWords(f.provenance.self.label, got.why) } : { ...asked, spec: withDistance(asked.spec, got.distance) };
  }
  if (picked.length === 0) return asked;
  const boxes = await Promise.all(picked.map(async (b) => (await cache.view(b.handle)).bounds));
  const d = throughDistance(asked.spec, boxes);
  if (typeof d !== "number") return { status: "failed", cause: "error", message: throughWords(f.provenance.self.label, d) };
  return { ...asked, spec: withDistance(asked.spec, d) };
}

/**
 * An extrude with an operation (Design data version 10), its own body
 * `self` just built: greyed while an item whose body it uses is suppressed
 * or greyed; else, as Fusion's Extrude does, Join puts it and the other
 * bodies picked into the first (one boolean), Cut takes it out of each body
 * picked and Intersect keeps what each shares with it (one boolean each,
 * in the order picked), its own body used up at the end. All or none, as
 * a Combine.
 *
 * Of several profiles (version 36), what they make as a new body (`asNewBody`)
 * takes the place of its own body, so a Cut takes out exactly what New body
 * would have made, whichever way the profiles touch or overlap. When that is
 * several bodies, they are parts of the one own body, as the pieces of a
 * body that came apart are (`splitSteps`): Intersect keeps what a body
 * shares with any of them.
 */
async function operationRun(doc: DesignDocument, f: Feature, built: readonly Omit<BuiltBody, "feature">[], rest: Partial<Extract<FeatureResult, { status: "built" }>>, done: Record<string, FeatureResult>, bodies: Bodies, cache: BodyCache): Promise<FeatureResult> {
  const { operation, bodies: picked } = extrudeOperation(f)!;
  for (const id of f.dependsOn.slice(1)) {
    const r = done[id];
    if (r?.status === "suppressed") return { status: "greyed", by: id };
    if (r?.status === "greyed") return { status: "greyed", by: r.by };
  }
  const own = bodyIdOf(f.id);
  // With each body, the pieces that came off it since (splits.ts).
  const splits = splitsNow(doc, f, bodies);
  const made = await asNewBody(doc, f, built, done, cache);
  if ("status" in made) return made;
  const parts = made.bodies.map((b, k) => ({ id: k === 0 ? own : `${own}#part:${k + 1}`, b }));
  const partSplits: Split[] = [...splits.here, ...parts.slice(1).map(({ id }) => ({ piece: id, of: own }))];
  const steps = operation === "join" ? [{ target: picked[0], tools: [...picked.slice(1), ...splits.here.map((s) => s.piece), ...parts.map((p) => p.id)], keepTools: false }] : splitSteps(picked, [own], false, operation, partSplits);
  for (const { id, b } of parts) bodies[id] = b;
  const r = await booleanSteps(doc, f, steps, operation, operation === "join" ? "join to" : operation, done, bodies, cache, false, operation === "join" ? splits.here : partSplits, parts.map((p) => p.id));
  // Refused: its own body is no body of the design (the bodies picked stay as they were).
  if (r.status !== "built") {
    for (const { id } of parts) delete bodies[id];
    return made.holds.length === 0 ? r : { ...r, ...(r.status === "failed" && { holds: [...(r.holds ?? []), ...made.holds] }) };
  }
  if (made.holds.length > 0) r.holds = [...(r.holds ?? []), ...made.holds];
  return { ...r, ...(splits.fresh.length > 0 && { splits: splits.fresh }), ...rest };
}

/**
 * The bodies an operation extrude's profiles make as a new body, each named
 * (`unitedRun` on bodies of its own, none of them the design's), the one
 * holding the first profile first, with what they were built from (`holds`);
 * one profile's prism as it is. Or why they can't be made, in the extrude's
 * words.
 */
async function asNewBody(doc: DesignDocument, f: Feature, built: readonly Omit<BuiltBody, "feature">[], done: Record<string, FeatureResult>, cache: BodyCache): Promise<{ bodies: BuiltBody[]; holds: BodyHandle[] } | Exclude<FeatureResult, { status: "built" }>> {
  if (built.length === 1) return { bodies: [{ feature: f.id, ...built[0] }], holds: [] };
  const { operation: _o, bodies: _b, splits: _s, ...parameters } = f.intent.parameters;
  const alone: Bodies = Object.create(null);
  // No numbered pieces: the design's are what the operation leaves, not these.
  const r = await unitedRun({ ...doc, bodies: [] }, { ...f, intent: { ...f.intent, parameters } }, built, {}, done, alone, cache);
  if (r.status !== "built") return r;
  // Parts of one body here, not pieces that came off it.
  return { bodies: r.bodies!.map((id) => (({ from: _from, ...b }) => b)(alone[id])), holds: [...built.map((b) => b.handle), ...(r.holds ?? [])] };
}

/**
 * An extrude of several profiles as a new body (version 18), each
 * profile's prism just built (`prisms`, the first profile's first), as
 * Fusion's Extrude makes them: profiles that touch come out as one body,
 * profiles apart as separate bodies. SL #611 C1: no boolean where none is
 * needed (extrude-merge.ts). Regions of one sketch side by side with a
 * curved side are made as the one region they tile (`mergedOutline`), so a plate and its hole make
 * the block; prisms that can't share a face stay as they are
 * (`contactGroups`); only a group that may share one goes to the kernel,
 * whose refusals with a round prism are said in the app's words
 * (`roundWords`, through `booleanSteps`). The
 * body holding the first profile keeps the extrude's own id, as a Combine's
 * target keeps its id; the others are its pieces, numbered when built and
 * remembered by their faces (`booleanSteps`). The prisms after the first go
 * by ids no body of the design has, and are gone after.
 */
async function unitedRun(doc: DesignDocument, f: Feature, built: readonly Omit<BuiltBody, "feature">[], rest: Partial<Extract<FeatureResult, { status: "built" }>>, done: Record<string, FeatureResult>, bodies: Bodies, cache: BodyCache): Promise<FeatureResult> {
  const own = bodyIdOf(f.id);
  const prisms = await joinedRegions(built.map((p, k) => (k === 0 ? p : { ...p, profile: k + 1 })), cache);
  if (prisms.length === 1) {
    bodies[own] = { feature: f.id, ...prisms[0] };
    return { status: "built", bodies: [own], ...rest };
  }
  const others = prisms.slice(1).map((_, k) => `${own}#profile:${k + 2}`);
  bodies[own] = { feature: f.id, ...prisms[0] };
  others.forEach((id, k) => (bodies[id] = { feature: f.id, ...prisms[k + 1] }));
  const r = await booleanSteps(doc, f, [{ target: own, tools: others, keepTools: false }], "join", "join", done, bodies, cache, true);
  if (r.status !== "built") {
    for (const id of [own, ...others]) delete bodies[id];
    return r;
  }
  return { ...r, ...rest };
}

/**
 * The bodies an extrude of several profiles makes from these prisms
 * (each profile's spec and curves, the first profile's first), as
 * `unitedRun` makes them, for Extrude's preview (SL #632 item 3: the
 * preview drew the prisms apart and added their volumes, counting an
 * overlap twice): the regions of one sketch merged (`joinedRegions`), each
 * group that may share a face joined by the kernel, a prism alone in its
 * group as it is. On a body store of its own, closed after; only the views
 * are kept. A join the kernel refuses rejects, with its error.
 */
export async function unitedViews(kernel: KernelCalls, prisms: readonly { spec: BodySpec; curves?: CurveIds }[]): Promise<BodyView[]> {
  const cache = BodyCache.ofItsOwn(kernel);
  try {
    const built = await Promise.all(prisms.map(async (p, k) => ({ handle: await cache.body(p.spec, k), spec: p.spec, ...(p.curves ? { curves: p.curves } : {}) })));
    const joined = await joinedRegions(built, cache);
    const views = await Promise.all(joined.map((p) => cache.view(p.handle)));
    const out: BodyView[] = [];
    for (const group of contactGroups(views.map((v) => v.bounds))) {
      if (group.length === 1) {
        out.push(views[group[0]]);
        continue;
      }
      const [t, ...ts] = group.map((i) => joined[i].handle);
      const r = await cache.boolean(t, ts, "union").catch(async (err: unknown) => {
        // In the same words as OK's refusal (`unitedRun`, through `booleanSteps`): a round refusal in the app's words.
        if (!(err instanceof KernelError) || err.kind !== "invalid-input") throw err;
        const types = await Promise.all(group.map(async (i) => (await cache.view(joined[i].handle)).face_types));
        const who = refusedRound(types, err.inputs.flatMap((x) => (x.input === "face" ? [{ body: x.body, face: x.face }] : [])));
        if (who !== null) throw new Error(`These profiles can't be extruded together: ${roundWords(who)}`);
        throw err;
      });
      for (const h of r.bodies) out.push(await cache.view(h));
    }
    return out;
  } finally {
    await cache.close();
  }
}

/** What a refusal with a round body is about, in the app's words (`roundWords`). */
export type RoundRefusal = "target" | "tool" | "flat-side-on" | "round-pair" | "round-meets";

/**
 * SL #677 item 1: why a Combine or an operation extrude with a round body is refused, in the app's words. `who` is what
 * the refusal is about: the body changed has a sphere face, a tool body has one, a round face touches a flat one side
 * on or comes too close to it, two round faces meet, or (`round-meets`, when the refusal can't be told apart) either.
 */
export function roundWords(who: RoundRefusal, named = false): string {
  // Kernel 0.33.102 takes a ball crossing flat faces, a rod through its centre and another ball; other meetings are refused.
  const later = "Cut, Join and Intersect take a ball crossing flat faces, a rod through its centre or another ball for now; the other cases are coming.";
  if (who === "target") return `the body it changes has a sphere face that meets the other body in a way not taken yet. ${later}`;
  if (who === "tool") return `a tool body has a sphere face that meets the other body in a way not taken yet. ${later}`;
  if (who === "flat-side-on") return "a round face touches a flat face side on, or comes very close to it without crossing it. Move or resize one a little so they cross clearly or stay apart; this case is coming.";
  if (who === "round-pair") return "two round faces meet or come very close. Cut, Join and Intersect take round faces meeting flat ones for now; round faces meeting each other are coming.";
  // With the bodies named (`where`), the person needn't Combine one tool at a time to find them.
  return `a round face meets another face in a way not taken yet (two round faces meeting, or a round face touching a flat one side on). ${named ? "This" : "Combine one tool at a time to see which; this"} case is coming.`;
}

/**
 * The design's bodies a kernel refusal names (`inputs`' faces, edges and corners, each by its body's place in the
 * call: 0 the target, k tool k), as `ids` gives the call's bodies in that order: each once, in the order named.
 */
export function refusedBodies(inputs: readonly KernelInput[], ids: readonly string[]): string[] {
  const out: string[] = [];
  for (const x of inputs) {
    if (x.input !== "face" && x.input !== "edge" && x.input !== "vertex") continue;
    const id = ids[x.body];
    if (id !== undefined && !out.includes(id)) out.push(id);
  }
  return out;
}

/**
 * How far (mm) a body's surface may be from a place the kernel says a result would touch itself, to count as there: the
 * smallest gap the kernel tells apart from a touch (its MIN_FEATURE, 0.001 mm, which its refusal asks to be moved by). Also
 * the smallest ball the kernel builds, so it can't be made smaller.
 */
const TOUCH_REACH = 1e-3;

/** The ball a refusal's place is measured with (`touchedBodies`): no body of the design. */
const touchProbe = (at: [number, number, number]): BodySpec => ({ moved: { body: { sphere: { radius: TOUCH_REACH } }, moves: [{ move: at }] } });

/** Whether `spec` is a `touchProbe`, so a count of the design's bodies built leaves it out. */
export const isTouchProbe = (spec: BodySpec): boolean => "moved" in spec && "sphere" in spec.moved.body && spec.moved.body.sphere.radius === TOUCH_REACH;

/**
 * The bodies of a refused boolean whose surfaces meet at `touch`, a place its result would touch itself, by body id in
 * the call's order (the target first). With one tool it is always the target and that tool; with more, the kernel tells
 * the place but not whose surfaces are there, so each body is measured against a ball of radius TOUCH_REACH at the
 * touch's ends (exactly, surface to surface, so a body the place lies deep inside is not one; a body whose box doesn't
 * reach the place is not asked). None when fewer than two are found or the kernel can't measure them: the refusal then
 * says the place alone.
 */
async function touchedBodies(cache: BodyCache, pending: readonly StepInput[], touch: KernelTouch): Promise<string[]> {
  if (pending.length === 2) return pending.map((x) => x.id);
  const ends = touch.at === "corner" ? [touch.point] : [touch.from, touch.to];
  try {
    let there = pending;
    for (const p of ends) {
      const probe = await cache.body(touchProbe(p));
      const near: StepInput[] = [];
      for (const x of there) {
        const [low, high] = (await cache.view(x.handle)).bounds;
        if (p.some((v, i) => v < low[i] - TOUCH_REACH || v > high[i] + TOUCH_REACH)) continue;
        if (await cache.touching(probe, x.handle)) near.push(x);
      }
      there = near;
    }
    return there.length >= 2 ? there.map((x) => x.id) : [];
  } catch (e) {
    if (timedOut(e) || stoppedKernel(e) || !(e instanceof KernelError)) throw e;
    return [];
  }
}

/** Body `b` of item `f`'s inputs in words: its item's name and its number as the browser shows it ("Upper arm (Body 66)"). */
function bodyWords(doc: DesignDocument, f: Feature, b: string): string {
  const maker = bodyItem(b);
  // The item's own prisms (an extrude's, numbered or not yet) are the item itself.
  if (maker === null || maker === f.id) return f.provenance.self.label;
  const number = bodyNumbers(doc).get(b);
  const name = f.provenance.from.find((x) => x.id === maker)?.label ?? doc.timeline.features.find((x) => x.id === maker)?.provenance.self.label;
  if (name === undefined) return number === undefined ? f.provenance.self.label : `Body ${number}`;
  return number === undefined ? name : `${name} (Body ${number})`;
}

/**
 * Which of `roundWords` a refusal is said in, from each input's face types (the target's first, then the tools', as
 * the kernel was given them; none when the refusal is not of the input) and the faces the refusal names (`body` 0 the
 * target, 1 the tool, by kernel face index): a sphere face on the target, then on a tool; else two faces named with a
 * cylinder among the inputs, told apart by the named faces' own types when there is one tool (with more, the kernel
 * works through them and its tool is not one of ours, so `round-meets`); null otherwise, when the kernel's own words
 * are said.
 */
export function refusedRound(types: readonly (readonly string[])[], faces: readonly { body: number; face: number }[]): RoundRefusal | null {
  const has = (k: number, type: string) => types[k]?.includes(type) ?? false;
  if (has(0, "sphere")) return "target";
  if (types.some((_, k) => k > 0 && has(k, "sphere"))) return "tool";
  if (faces.length !== 2 || !types.some((_, k) => has(k, "cylinder"))) return null;
  const [x, y] = faces.map((n) => types[n.body]?.[n.face]);
  if (x === "cylinder" && y === "cylinder") return "round-pair";
  if ((x === "cylinder" && y === "plane") || (x === "plane" && y === "cylinder")) return "flat-side-on";
  return null;
}

/** Whether an extrude's spec has a curved side (a circle or an arc in its profile). */
function curvedSpec(spec: BodySpec | null): boolean {
  if (spec === null || !("extrude" in spec)) return true;
  const { outer, holes } = spec.extrude.profile;
  return [outer, ...holes].some((l) => "circle" in l || l.path.bulges.some((b) => b !== 0));
}

/**
 * The prisms with each group that may share a face, is of one sketch
 * extruded alike (the same distance, frame, way and curves) and has a
 * curved side (whose side by side round faces the kernel's booleans can't
 * join yet: two round faces meeting) made as the one
 * region its regions tile, where they do (`mergedOutline`); in order, a
 * joined prism where its first was.
 */
async function joinedRegions(prisms: readonly Omit<BuiltBody, "feature">[], cache: BodyCache): Promise<Omit<BuiltBody, "feature">[]> {
  const boxes = await Promise.all(prisms.map(async (p) => (await cache.view(p.handle)).bounds));
  const out: (Omit<BuiltBody, "feature"> | null)[] = [...prisms];
  for (const group of contactGroups(boxes)) {
    const alike = new Map<string, number[]>();
    for (const i of group) {
      const spec = prisms[i].spec;
      if (spec === null || !("extrude" in spec)) continue;
      const { profile: _p, ...how } = spec.extrude;
      const key = JSON.stringify([how, prisms[i].curves ?? null]);
      alike.set(key, [...(alike.get(key) ?? []), i]);
    }
    for (const same of alike.values()) {
      // Flat ones the kernel joins as it always has (merging level faces, each named by every input face it came from).
      if (same.length < 2 || !same.some((i) => curvedSpec(prisms[i].spec))) continue;
      const first = prisms[same[0]].spec as Extract<BodySpec, { extrude: unknown }>;
      const profile = mergedOutline(same.map((i) => (prisms[i].spec as Extract<BodySpec, { extrude: unknown }>).extrude.profile));
      if (profile === null) continue;
      const spec: BodySpec = { extrude: { ...first.extrude, profile } };
      const { curves, profile: k, base } = prisms[same[0]];
      out[same[0]] = { handle: await cache.body(spec), spec, ...(curves ? { curves } : {}), ...(k !== undefined ? { profile: k } : {}), ...(base && { base }) };
      for (const i of same.slice(1)) out[i] = null;
    }
  }
  return out.filter((p): p is Omit<BuiltBody, "feature"> => p !== null);
}

/**
 * A join of disjoint groups of bodies (an extrude of several profiles'):
 * each group that may share a face joined by the kernel, a body alone in
 * its group kept as it is (every face and edge its own), as one answer.
 */
async function groupedJoin(cache: BodyCache, inputs: readonly NamedBody[], taken: ReadonlySet<BodyHandle>): Promise<BooleanResult> {
  const out: BooleanResult = { bodies: [], history: [] };
  for (const group of contactGroups(inputs.map((x) => x.view.bounds))) {
    if (group.length === 1) {
      const x = inputs[group[0]];
      out.bodies.push(x.handle);
      out.history.push({
        faces: x.view.face_areas.map((_, face) => ({ body: x.handle, face, whole: true, turned: false })),
        edges: x.view.edge_vertices.map((_, edge) => ({ along: [{ body: x.handle, edge, whole: true }], crossing: [] })),
      });
      continue;
    }
    const [t, ...ts] = group.map((i) => inputs[i].handle);
    let r = await cache.boolean(t, ts, "union");
    for (let copy = 1; r.bodies.some((h) => taken.has(h)); copy++) r = await cache.boolean(t, ts, "union", copy);
    out.bodies.push(...r.bodies);
    out.history.push(...r.history);
  }
  return out;
}

/** What an extrude of a sketch is built from, and the warning when that is its kept shape. */
export interface ExtrudeSpec {
  spec: BodySpec;
  curves: CurveIds;
  warning?: KeptWarning;
  /** The frame its sketch lies in when the rebuild placed it (BuiltBody `base`, SL #759 item 4). */
  base?: Plane;
}

/**
 * An extrude of a sketch's spec by the owner's rule: its sketch's outline
 * now, else its kept shape with a warning, else failed with the cause.
 * Suppression and the marker are the timeline's (`rebuildTimeline`); this
 * is the one place the rule is applied, so Design's view, the Extrude
 * panel and what other workspaces are handed (`featureSpec`) all agree.
 */
export async function extrudeSpec(
  kernel: KernelCalls,
  doc: DesignDocument,
  f: Feature,
  index: DocIndex = indexOf(doc),
  placed?: SketchPlacement | null,
): Promise<ExtrudeSpec | Extract<FeatureResult, { status: "failed" }>> {
  const sketchId = f.intent.parameters.sketch as string;
  const distance = f.intent.parameters.distance as number;
  const flip = f.intent.parameters.flip === true;
  // Symmetric (53a1): the same extrude moved back half its distance, so it reaches d/2 either side of the plane.
  const both = isSymmetricParams(f.intent.parameters);
  const item = index.items.get(sketchId);
  const region = regionOf(f);
  const lost = (cause: LostCause, message: string, curves: string[]) => keptSpec(keptOf(doc, f), distance, flip, { cause, sketch: sketchId, message, curves }, kernel, region, both);
  // The extrude's provenance names the sketch it was made from, so a deleted one is still called by its label.
  if (item === undefined) return await lost("deleted-input", `${f.provenance.from.find((r) => r.id === sketchId)?.label ?? sketchId} was deleted`, []);
  const content = index.sketches.get(sketchId)!;
  // A shape is kept only while the sketch doesn't make the region (`settleKept`): what lay beside it in that shape is not it.
  const out = await outlineOf(kernel, content, region, keptOf(doc, f));
  // A curve the kernel refused is named in its own words ("line 1 must be …"), as before 24d2; an outline that doesn't close says whose.
  const name = item.provenance.self.label;
  // A region gone from a sketch that still has others says so; from one that has none, why it has none (a line deleted: "not joined"), as before regions.
  const said = (o: { lost: LostCause; message: string; refused?: true }) =>
    o.refused ? o.message : o.message === REGION_GONE ? `${name} ${REGION_GONE}` : region !== undefined && o.lost === "invalid-outline" ? `${name}'s region can't be extruded: ${refusalReason(o.message)}` : `${name} has no closed outline: ${o.message}`;
  if (!("outline" in out)) return await lost(out.lost, said(out), out.curves);
  // Where the sketch lies: given by the rebuild, an origin plane's, or (asked from outside a rebuild) its face's as the timeline builds it.
  const at = placed !== undefined ? placed : isPlacedSketch(item) ? await placementOf(kernel, doc, sketchId) : originPlacement(item);
  return { spec: placedSpec(out.outline, distance, at, flip, both), curves: idsOf(content), ...baseOf(placed) };
}

/**
 * An extrude's spec: on XY (`at` null) as before 26c, with no frame unless
 * flipped; else in the sketch's frame (squared up, face-sketch.ts), going
 * the way the sketch faces (rule 2), the other way when flipped; when
 * symmetric (53a1), centred on the plane (`centredSpec`), never flipped.
 */
function placedSpec(profile: Outline, distance: number, at: SketchPlacement | null, flip: boolean, symmetric = false): BodySpec {
  if (symmetric) return centredSpec(placedSpec(profile, distance, at, false));
  if (at === null) return { extrude: flip ? { profile, distance, flip: true } : { profile, distance } };
  const back = (at.side === -1) !== flip;
  return { extrude: { profile, distance, frame: frameOf(squared(at.plane)!), ...(back ? { flip: true } : {}) } };
}

/**
 * Where a sketch lies in `doc` as its timeline builds up to it (for an
 * extrude asked for outside a rebuild: featureSpec, the Extrude panel's
 * check), built on a cache of its own that is freed after.
 */
async function placementOf(kernel: KernelCalls, doc: DesignDocument, sketchId: string): Promise<SketchPlacement> {
  const cache = BodyCache.ofItsOwn(kernel);
  try {
    const r = (await buildTimeline({ ...doc, timeline: { ...doc.timeline, marker: sketchId } }, cache, kernel)).results[sketchId];
    if (r?.status !== "built" || r.placement === undefined) throw new Error(`${sketchId} is not built, so it lies nowhere`);
    return r.placement;
  } finally {
    // Closed, not only cleared: a body the kernel failed to free is tried once more now (T6b), not left for a next use.
    await cache.close();
  }
}

/** An extrude whose sketch is lost: its kept shape with the warning, or failed with the cause when it has none. */
async function keptSpec(kept: KeptShape | undefined, distance: number, flip: boolean, warning: KeptWarning, kernel: KernelCalls, region?: RegionRef, symmetric = false): Promise<ExtrudeSpec | Extract<FeatureResult, { status: "failed" }>> {
  if (kept === undefined) return { status: "failed", cause: warning.cause, input: warning.sketch, message: warning.message, curves: warning.curves };
  const out = await outlineOf(kernel, kept, region);
  // A kept shape made an outline when it was kept; one that doesn't (a hand-edited file) fails the extrude with the kernel's words.
  if (!("outline" in out)) return { status: "failed", cause: "error", message: `the kept shape makes no outline: ${out.message}` };
  return { spec: placedSpec(out.outline, distance, kept.placement ?? null, flip, symmetric), curves: idsOf(kept), warning, ...(kept.origin === true ? {} : baseOf(kept.placement)) };
}

/**
 * SL #759 item 4: the base frame (BuiltBody `base`) of an extrude of a sketch placed by the rebuild (`placed`, or a lost
 * sketch's kept placement): the frame it lies in, squared; none for an origin plane's (asked for outside a rebuild) or
 * the world's.
 */
function baseOf(placed: SketchPlacement | null | undefined): { base?: Plane } {
  const plane = placed == null ? null : squared(placed.plane);
  if (plane === null || carried(plane, undefined) === null) return {};
  return { base: plane };
}

/**
 * A joined Pattern's refusal in its own words (bug sweep 2026-11-28, A1-3): the Join's copies are its "tools" to the
 * kernel, but a Pattern has none the person chose, so "tool N: the parts only touch" says "copy N only touches the
 * rest", any other "tool N:" "copy N:"; and the points in brackets are rounded to 0.000001 mm (float noise, and -0, read 0).
 */
export function patternJoinWords(message: string): string {
  const round = (v: string) => {
    const n = Math.round(Number(v) * 1e6) / 1e6;
    return Number.isFinite(n) ? String(n === 0 ? 0 : n) : v;
  };
  return message
    .replace(/tool (\d+): the parts only touch/, "copy $1 only touches the rest")
    .replace(/tool (\d+): /, "copy $1: ")
    .replace(/\[(-?[\d.e+-]+), (-?[\d.e+-]+), (-?[\d.e+-]+)\]/g, (_m, x: string, y: string, z: string) => `[${round(x)}, ${round(y)}, ${round(z)}]`);
}

/**
 * `doc` as the workspace takes it in once `build` (a rebuild of it) is
 * done: points followed and Moves holding their new pieces (`followedDoc`),
 * then each piece the build made numbered, with its faces remembered and
 * the colour of the body it came from (step 66b3).
 */
export function takenInDoc(doc: DesignDocument, build: TimelineBuild): DesignDocument {
  return numberPieces(followedDoc(doc, build), Object.keys(build.bodies), builtPieceFaces(build), builtPieceSources(build));
}

/** Each new body the build made (`pieceSources`), by id, with the body it came from, whose colour it starts in (step 66b3). */
export function builtPieceSources(build: Pick<TimelineBuild, "results">): Map<string, string> {
  return new Map(Object.values(build.results).flatMap((r) => (r.status === "built" && r.pieceSources ? Object.entries(r.pieceSources) : [])));
}
