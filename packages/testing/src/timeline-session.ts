// Seeded random timeline sessions (steps 24-25): the harness that checks a
// timeline implementation (the "subject") against the model in
// timeline-model.ts, step by step.
//
// A session is a list of steps whose targets are fractions, picked against
// the document as it is when the step runs ("the 0.37th sketch"), so every
// list replays and any step can be dropped when shrinking. Each step runs
// on the model and on the subject, then the harness checks:
// - the edit's outcome (done, unchanged, refused and why) is the model's;
// - every new id is one no state that undo or redo can reach holds;
// - rebuilding twice gives the same result, and so does a rebuild from
//   scratch when the subject has a cache;
// - the rebuild is the model's: build order, each item's status and cause,
//   each body's volume, each face by name with its area and centroid, and
//   each edge by name (its two faces, step 24c) with its length and
//   centroid;
// - no two faces in the document share a name, nor two edges;
// - an edit to one item changes nothing that doesn't depend on it (checked
//   on the subject alone, without the model);
// - every face reference held earlier resolves to the face with that name
//   when the model still has it, and to nothing when it doesn't, never to
//   another face, nor to "two or more faces" (step 25a4: the model's names
//   are unique, so such an answer is a naming bug);
// - saving and opening changes neither the rebuild nor the saved text;
// - when the subject counts the bodies its rebuild builds (`builds`, step
//   24e), the first rebuild after each step builds no fewer than the bodies
//   whose solid the last rebuild didn't hold and no more than those whose
//   inputs it didn't (`buildBounds`): an edit rebuilds what it changed and
//   nothing else.
// The model itself runs as a subject (`modelSubject`), with bugs planted
// through `faults` to show each check can fail; from 24d2 Design's real
// timeline on the real kernel runs too (journeys/timeline.journey.ts), so a
// subject's answers may be promises.

import { seeded, type SeededRandom } from "./index.ts";
import { LANDED } from "./landed.ts";
import {
  applyOp,
  bodiesNow,
  bodyKeys,
  buildBounds,
  createModel,
  dependsOn,
  onFaceName,
  edgeKey,
  edgeName,
  faceKey,
  insertAt,
  outlineProblem,
  rebuild,
  takeIn,
  resolveFace,
  sizeKeys,
  type Applied,
  type ConcreteOp,
  type FaceName,
  type ItemResult,
  type ModelDoc,
  type ModelFault,
  type ModelShape,
  type Point,
  type PresetKind,
  type Rebuild,
  type TimelineModel,
  type Vec3,
  UnmodelledCombine,
  type CombineOperation,
  type ModelBody,
} from "./timeline-model.ts";
import { combinable, findFace, formOf } from "./timeline-combine.ts";

/** One random step. `pick` and `to` are fractions in [0, 1), resolved against the document when the step runs. */
export type SessionOp =
  | { op: "add-sketch"; shape: ModelShape }
  /** 26e: a sketch on the `pick`th face a sketch can go on (a box's or cylinder's top, an extrude's end, of a body built before where it goes in). */
  | { op: "add-face-sketch"; pick: number; shape: ModelShape }
  | { op: "add-extrude"; pick: number; distance: number }
  | { op: "add-preset"; kind: PresetKind; sizes: number[] }
  | { op: "set-size"; pick: number; value: number }
  | { op: "move-corner"; pick: number; to: Point }
  | { op: "delete-curve"; pick: number }
  | { op: "redraw-curve"; pick: number }
  | { op: "delete-item"; pick: number }
  | { op: "reorder"; pick: number; to: number }
  | { op: "suppress"; pick: number }
  | { op: "marker"; pick: number }
  | { op: "undo" }
  | { op: "redo" }
  | { op: "save-open" }
  | { op: "hold-ref"; pick: number }
  | WaitingOp;

/** The operations a boolean move can ask for (35b: union, subtract, intersect). */
export type BooleanKind = CombineOperation;

/**
 * A move the session bots gain when its step lands (`WAITING_MOVES`, step
 * 30d). Until then `randomOp` never draws one, and a session that meets one
 * stops with a `WaitingMoveError`, so a step turned on before the model and
 * Design can answer its moves fails loudly instead of passing quietly.
 */
export type WaitingOp =
  /** 35: a Combine of the `target`th body shown with the `tool`th other one; the tool kept or used up. */
  | { op: "add-combine"; target: number; tool: number; operation: BooleanKind; keep: boolean }
  /** 35: the `pick`th Combine's operation changed, an edit early in the timeline that every later feature must survive. */
  | { op: "set-combine"; pick: number; operation: BooleanKind }
  /** 39: an extrude of the `pick`th sketch that joins, cuts or intersects the bodies it overlaps. */
  | { op: "add-extrude-into"; pick: number; distance: number; operation: BooleanKind }
  /** 39: the `pick`th extrude's operation changed, a new body included. */
  | { op: "set-extrude-operation"; pick: number; operation: BooleanKind | "new-body" }
  /** 35e2: a Move of the `pick`th built body before where it goes in, and, when `other` is a number, the `other`th of the rest too; turned `turnZ` degrees about the upright through `pivot`, then shifted. */
  | { op: "add-move"; pick: number; other: number | null; shift: Vec3; turnZ: number; pivot: Point }
  /** 35e2: the `pick`th Move's numbers changed; 35e2i: its bodies too when `swap` is a number (one or two of the built bodies before it). */
  | { op: "set-move"; pick: number; shift: Vec3; turnZ: number; pivot: Point; swap: number | null }
  /** 35e2: a Duplicate of the `pick`th built body before where it goes in. */
  | { op: "add-duplicate"; pick: number };

/** One waiting move: when it turns on, how often it is drawn, and what the model and Design must answer once it does. */
export interface WaitingMove {
  op: WaitingOp["op"];
  /** The step that turns it on (in `LANDED`, landed.ts). */
  from: string;
  /** Its weight among `WEIGHTS` once on. */
  weight: number;
  /** What the user does in Design, as the step's panel will have it. */
  does: string;
  /** What the timeline model and the harness must answer, from the decisions already made; the step's thread writes it into timeline-model.ts and timeline-design.ts. */
  model: string;
  draw(r: SeededRandom): WaitingOp;
}

const BOOLEAN_KINDS: readonly BooleanKind[] = ["join", "cut", "intersect"];

/** A Move's numbers (35e2): a shift each way of whole mm, often none; a quarter turn half the time, a turn of any whole degree a fifth, none the rest; a pivot on the grid. */
function moveNumbers(r: SeededRandom): { shift: Vec3; turnZ: number; pivot: Point } {
  const along = () => (r.next() < 0.4 ? 0 : int(r, -40, 40));
  const shift: Vec3 = [along(), along(), along()];
  const t = r.next();
  const turnZ = t < 0.5 ? pick(r, [90, 180, 270]) : t < 0.7 ? int(r, 1, 359) : 0;
  return { shift, turnZ, pivot: [int(r, -30, 30), int(r, -30, 30)] };
}

/**
 * The moves Combine (35) and Extrude's operations (39) bring to the
 * timeline sessions, written before either exists, as the golden models
 * waiting for those steps are (golden.ts, `from`). The naming sessions
 * already model the owner's cut cases (naming-session.ts, `cuts`), which run
 * on Design from 39b. Extrude's two moves wait for 39b as well: 39 has landed
 * (its golden models run), but the timeline model doesn't answer them yet.
 */
export const WAITING_MOVES: readonly WaitingMove[] = [
  {
    op: "add-move",
    from: "35e2",
    weight: 6,
    does: "Move (35e2): pick one or two bodies shown before where the new item goes, type a shift and a turn about Z through a pivot; a new timeline item that makes no body.",
    model:
      "Each body it moves is turned about the upright through the pivot, then shifted, from the Move on: faces and edges keep their names, areas and lengths; centroids move. Greyed while a body it moves is suppressed or greyed, moving the rest when one is deleted or not built and naming it, failed when none is left (timeline-model.ts `moveBodies`).",
    draw: (r) => ({ op: "add-move", pick: r.next(), other: r.next() < 0.3 ? r.next() : null, ...moveNumbers(r) }),
  },
  {
    op: "set-move",
    from: "35e2",
    weight: 3,
    does: "Edit a Move's numbers, and (35e2i) a time in three which bodies it moves: one or two of the bodies built before it.",
    model: "The bodies it moves are moved by the new numbers from the Move on, a body taken out stays where it was before the Move, and everything after it (a sketch on a moved face, its extrude) follows.",
    // The bodies' draw is read off `pick` (its last third, stretched), so the sessions draw as many numbers as before 35e2i.
    draw: (r) => {
      const s = r.next();
      return { op: "set-move", pick: s, ...moveNumbers(r), swap: s < 2 / 3 ? null : 3 * s - 2 };
    },
  },
  {
    op: "add-duplicate",
    from: "35e2",
    weight: 3,
    does: "Duplicate (35e2): pick a body shown before where the new item goes; Modify ▾ Duplicate makes a copy of it there, a new timeline item and a body of its own.",
    model:
      "The copy is the body as it is at the Duplicate (moved by the Moves before), every face and edge named by the Duplicate; it follows its source's sizes but no Move after it. Greyed while the source's item is suppressed or greyed, failed naming it when deleted, not built or used up (timeline-model.ts `copyBody`).",
    draw: (r) => ({ op: "add-duplicate", pick: r.next() }),
  },
  {
    op: "add-combine",
    from: "35",
    weight: 6,
    does: "Combine (35f): pick a target body and a tool body among those shown before where the new item goes, Join, Cut or Intersect, Keep tools off unless asked; a new timeline item built on both.",
    model:
      "The result is the boolean of the two bodies as they are built at that point (35b), so its volume is the exact one of the two inputs' shapes; a result touching itself along an edge or at a corner fails with its places (B0 decision 2), an intersect of parts that only touch or miss gives no body, a cut that leaves pieces gives one body per piece (decision 3), and a face thinner than MIN_FEATURE fails naming it (decision 6). A body with a curved face (cylinder, sphere, arc sides) is refused naming the face until 37/38a, and faces lying on each other until 36a. The target keeps its row and is shown from the Combine on (34a rule 1); a tool is used up unless kept. Editing, suppressing, deleting or moving either input rebuilds the Combine, and deleting one asks first (timeline rules).",
    draw: (r) => ({ op: "add-combine", target: r.next(), tool: r.next(), operation: pick(r, BOOLEAN_KINDS), keep: r.next() < 0.25 }),
  },
  {
    op: "set-combine",
    from: "35",
    weight: 3,
    does: "Edit a Combine and change its operation (Join to Cut, say).",
    model: "The Combine's result is redone with the new operation and everything after it rebuilds against it; held references to faces the new result no longer has resolve to nothing, never to another face (25a4).",
    draw: (r) => ({ op: "set-combine", pick: r.next(), operation: pick(r, BOOLEAN_KINDS) }),
  },
  {
    op: "add-extrude-into",
    from: "39b",
    weight: 8,
    does: "Extrude a sketch with Join, Cut or Intersect (39a): the bodies it overlaps when made are the ones it changes, kept by body id.",
    model:
      "The extrude's own body, then the boolean with each body it overlaps when made (Fusion check F4: a body made later in its path is not changed, even with the extrude dragged after it). \"No target body\" when it overlaps none (Ben's answers 2 and 6); a cut that would leave a body with nothing fails with words and changes nothing (F3); the rest as add-combine.",
    draw: (r) => ({ op: "add-extrude-into", pick: r.next(), distance: int(r, 1, 50), operation: pick(r, BOOLEAN_KINDS) }),
  },
  {
    op: "set-extrude-operation",
    from: "39b",
    weight: 4,
    does: "Edit an extrude and change its operation, New body included.",
    model: "As add-extrude-into with the new operation, against the bodies the extrude was made with; to New body, the bodies it had changed come back as they were.",
    draw: (r) => ({ op: "set-extrude-operation", pick: r.next(), operation: pick(r, [...BOOLEAN_KINDS, "new-body"] as const) }),
  },
];

/** A waiting move met in a session: its step is in `LANDED` but the model doesn't know it yet. */
export class WaitingMoveError extends Error {
  constructor(op: WaitingOp) {
    const m = WAITING_MOVES.find((w) => w.op === op.op)!;
    super(`the session move ${op.op} waits for step ${m.from}: teach timeline-model.ts and timeline-design.ts what it does (WAITING_MOVES: ${m.model})`);
  }
}

type Maybe<T> = T | Promise<T>;

/** A timeline implementation under test. Ids in and out are its own; the harness maps the model's onto them. */
export interface TimelineSubject {
  /** What the subject holds before the first step (Design always has a part), as edits and the ids each made, run on the model first. */
  readonly initial?: readonly { op: ConcreteOp; ids: string[] }[];
  apply(op: ConcreteOp): Maybe<Applied>;
  rebuild(): Maybe<Rebuild>;
  /** A rebuild that ignores any cache; leave it out when there is none. */
  rebuildFromScratch?(): Maybe<Rebuild>;
  save(): Maybe<string>;
  /** Opens saved text, with a fresh undo history, as opening a file does; a document with nothing built too (Design from 24f4). */
  open(text: string): Maybe<void>;
  /**
   * The name of the face this name resolves to now, null when it resolves
   * to none, or "shared" when the subject finds two or more faces with it
   * and so resolves it to none of them (step 25a4).
   */
  resolve(name: FaceName): Maybe<FaceName | null | "shared">;
  /**
   * How many bodies `rebuild` has built so far (step 24e), when it keeps
   * them between rebuilds; a rebuild from scratch doesn't count. Leave it
   * out when there is nothing to count.
   */
  builds?(): Maybe<number>;
}

/** How the harness compares edges with the model's: to MATCH_REL unless the subject measures them on the display mesh (`edgeMatches` in the journeys). */
export type EdgeClose = (got: { length: number; centroid: readonly number[] }, want: { length: number; centroid: readonly number[] }) => boolean;

/**
 * Relative tolerance for volumes, areas and centroid coordinates, with a
 * floor of 1 mm: |a − b| ≤ MATCH_REL × max(1, |a|, |b|). It is the kernel's
 * MASS_PROPS_REL (the kernel's), the accuracy it promises for
 * volume and area; it changes only with that constant.
 */
export const MATCH_REL = 1e-6;

export const close = (a: number, b: number): boolean => Math.abs(a - b) <= MATCH_REL * Math.max(1, Math.abs(a), Math.abs(b));

/** A check that failed, at a step. */
export class TimelineFailure extends Error {
  readonly check: string;
  readonly step: number;
  constructor(check: string, step: number, op: SessionOp, detail: string) {
    super(`step ${step} ${JSON.stringify(op)}: ${check}: ${detail}`);
    this.check = check;
    this.step = step;
  }
}

/** How often each kind of thing happened in a session, e.g. "status:rolled-back", "refused:after-dependent", "ref:missing". */
export type SessionCounts = Record<string, number>;

// ---------------------------------------------------------------- random steps

const pick = <T>(r: SeededRandom, xs: readonly T[]): T => xs[Math.floor(r.next() * xs.length)];
const int = (r: SeededRandom, lo: number, hi: number) => lo + Math.floor(r.next() * (hi - lo + 1));

/**
 * A random sketch shape: a polygon of 3 to 6 corners round a point, on the
 * 1 mm grid (rounding sometimes makes one that crosses itself, which is
 * wanted: such a sketch can't be extruded until it is fixed), half of them
 * clockwise; or a circle; or a slot.
 */
export function randomShape(r: SeededRandom): ModelShape {
  const n = r.next();
  if (n < 0.6) {
    const count = int(r, 3, 6);
    const [cx, cy] = [int(r, -20, 20), int(r, -20, 20)];
    const angles = Array.from({ length: count }, () => r.next() * 2 * Math.PI).sort((a, b) => a - b);
    const corners = angles.map((a): Point => {
      const radius = int(r, 10, 40);
      return [Math.round(cx + radius * Math.cos(a)), Math.round(cy + radius * Math.sin(a))];
    });
    if (r.next() < 0.5) corners.reverse();
    return { kind: "polygon", corners };
  }
  if (n < 0.8) return { kind: "circle", centre: [int(r, -40, 40), int(r, -40, 40)], radius: int(r, 1, 30) };
  return { kind: "slot", at: [int(r, -40, 20), int(r, -40, 40)], length: int(r, 1, 40), radius: int(r, 1, 20) };
}

const WEIGHTS: [SessionOp["op"], number][] = [
  ["add-sketch", 10],
  ["add-extrude", 12],
  ["add-preset", 6],
  ["set-size", 14],
  ["move-corner", 10],
  ["delete-curve", 5],
  ["redraw-curve", 7],
  ["delete-item", 4],
  ["reorder", 10],
  ["suppress", 6],
  ["marker", 6],
  ["undo", 7],
  ["redo", 6],
  ["save-open", 2],
  ["hold-ref", 8],
  ["add-face-sketch", 8],
];

/**
 * One random step. The waiting moves whose step is in `landed` join the
 * draw after `WEIGHTS`; with none landed, every seed draws exactly the
 * steps it drew before they were written.
 */
export function randomOp(r: SeededRandom, landed: ReadonlySet<string> = LANDED): SessionOp {
  const on = WAITING_MOVES.filter((m) => landed.has(m.from));
  const weights: [SessionOp["op"], number][] = [...WEIGHTS, ...on.map((m): [SessionOp["op"], number] => [m.op, m.weight])];
  let x = r.next() * weights.reduce((s, [, w]) => s + w, 0);
  const [kind] = weights.find(([, w]) => (x -= w) < 0) ?? weights[0];
  const waiting = on.find((m) => m.op === kind);
  if (waiting) return waiting.draw(r);
  const base = kind as Exclude<SessionOp["op"], WaitingOp["op"]>;
  switch (base) {
    case "add-sketch":
      return { op: base, shape: randomShape(r) };
    case "add-face-sketch":
      return { op: base, pick: r.next(), shape: randomShape(r) };
    case "add-extrude":
      return { op: base, pick: r.next(), distance: int(r, 1, 50) };
    case "add-preset": {
      const k = pick(r, ["box", "cylinder", "sphere"] as const);
      return { op: base, kind: k, sizes: Array.from({ length: k === "box" ? 3 : k === "cylinder" ? 2 : 1 }, () => int(r, 1, 60)) };
    }
    case "set-size":
      return { op: base, pick: r.next(), value: int(r, 1, 60) };
    case "move-corner":
      return { op: base, pick: r.next(), to: [int(r, -60, 60), int(r, -60, 60)] };
    case "reorder":
      return { op: base, pick: r.next(), to: r.next() };
    case "undo":
    case "redo":
    case "save-open":
      return { op: base };
    default:
      return { op: base, pick: r.next() };
  }
}

/** A seeded session's steps: the same seed gives the same steps. */
export const randomSession = (seed: bigint, steps: number, landed: ReadonlySet<string> = LANDED): SessionOp[] => {
  const r = seeded(seed);
  return Array.from({ length: steps }, () => randomOp(r, landed));
};

/**
 * A seeded session aimed at bodies coming apart (bug-reports #75 M2-6),
 * which `randomSession` hardly ever reaches with anything after them: the
 * first body with a groove cut in it by a blade a Move holds, a few items
 * after that (boxes, Copies, Combines, Moves), then more of the same with
 * the blade slid along, right through or lifted, every other step or so.
 */
export function splitSession(seed: bigint, steps: number): SessionOp[] {
  const r = seeded(seed);
  const blade = (): SessionOp => ({ op: "set-move", pick: 0, shift: [int(r, -4, 40), -20, r.next() < 0.6 ? -20 : int(r, 2, 18)], turnZ: 0, pivot: [0, 0], swap: null });
  const later = (): SessionOp => {
    const x = r.next();
    if (x < 0.25) return { op: "add-duplicate", pick: r.next() };
    if (x < 0.55) return { op: "add-combine", target: r.next() * 0.8, tool: r.next() * 0.8, operation: pick(r, BOOLEAN_KINDS), keep: r.next() < 0.5 };
    if (x < 0.75) return { op: "add-preset", kind: "box", sizes: [int(r, 10, 60), int(r, 5, 40), int(r, 4, 30)] };
    const m = moveNumbers(r);
    return { op: "add-move", pick: r.next(), other: r.next() < 0.3 ? r.next() : null, ...m, turnZ: m.turnZ % 90 === 0 ? m.turnZ : 0 };
  };
  // The bar cut is the first body there is: Design's own first box, 40 × 30 × 20, or this one on the model alone.
  const out: SessionOp[] = [
    { op: "add-preset", kind: "box", sizes: [40, 30, 20] },
    { op: "add-preset", kind: "box", sizes: [int(r, 1, 6), 80, 60] },
    { op: "add-move", pick: 0.99, other: null, shift: [int(r, 5, 30), -20, int(r, 2, 18)], turnZ: 0, pivot: [0, 0] },
    { op: "add-combine", target: 0, tool: 0.79, operation: "cut", keep: r.next() < 0.7 },
    ...Array.from({ length: int(r, 2, 6) }, later),
  ];
  while (out.length < steps) {
    const x = r.next();
    if (x < 0.45) out.push(blade());
    else if (x < 0.65) out.push(later());
    else if (x < 0.72) out.push({ op: "set-combine", pick: r.next(), operation: pick(r, BOOLEAN_KINDS) });
    else if (x < 0.8) out.push({ op: "suppress", pick: r.next() });
    else if (x < 0.86) out.push({ op: "marker", pick: r.next() });
    else out.push({ op: pick(r, ["undo", "undo", "redo", "save-open"] as const) });
  }
  return out;
}

// ---------------------------------------------------------------- resolving steps

type Resolved = { kind: "edit"; op: ConcreteOp } | { kind: "save-open" } | { kind: "hold-ref"; name: FaceName } | null;

const choose = <T>(xs: readonly T[], f: number): T | undefined => (xs.length ? xs[Math.floor(f * xs.length)] : undefined);

/** The step's targets in the model's ids, or null when nothing in the document fits (the step is skipped). */
export function resolveStep(doc: ModelDoc, step: SessionOp): Resolved {
  const sketches = doc.items.flatMap((i) => (i.kind === "sketch" ? [i] : []));
  const edit = (op: ConcreteOp | undefined): Resolved => (op === undefined ? null : { kind: "edit", op });
  switch (step.op) {
    case "add-sketch":
      return edit({ op: "add-sketch", shape: step.shape });
    case "add-face-sketch": {
      // As in the app: a flat face of a body shown, before where the new item goes (26e: the faces facing +Z).
      const built = rebuild(doc);
      const before = new Set(doc.items.slice(0, insertAt(doc)).map((i) => i.id));
      // 35f1d2: a Combine's result and its pieces too, each face by its full name (a piece of a split face with its tag).
      const shown: Record<string, ItemResult> = {};
      for (const id of built.order) if (before.has(id)) shown[id] = built.results[id];
      // (Never a face a Combine turned to look down: the model's extrudes go up. 35f1e: nor a piece its full name doesn't
      // find again, as the app refuses one, face-pick.ts: two pieces whose tags are alike.)
      const bodies = bodiesNow(shown);
      const findsItself = (b: number, k: number) => {
        const found = findFace(bodies, bodies[b].faces[k].name);
        return found !== null && "body" in found && found.body === b && found.face === k && !found.split;
      };
      const faces = bodies.flatMap((b, bi) => b.faces.flatMap((f, k) => ((f.name.role === "top" || f.name.role === "end") && !f.down && findsItself(bi, k) ? [f.name] : [])));
      const face = choose(faces, step.pick);
      return edit(face && { op: "add-face-sketch", shape: step.shape, face });
    }
    case "add-preset":
      return edit({ op: "add-preset", kind: step.kind, sizes: step.sizes });
    case "add-extrude": {
      // As in the app: only a built sketch with a closed outline, before where the new item goes.
      const built = rebuild(doc).results;
      const before = new Set(doc.items.slice(0, insertAt(doc)).map((i) => i.id));
      const s = choose(
        sketches.filter((x) => before.has(x.id) && built[x.id].status === "built" && outlineProblem(x) === null),
        step.pick,
      );
      return edit(s && { op: "add-extrude", sketch: s.id, distance: step.distance });
    }
    case "set-size": {
      const c = choose(
        doc.items.flatMap((i) => sizeKeys(i).map((key) => ({ item: i.id, key }))),
        step.pick,
      );
      return edit(c && { op: "set-size", ...c, value: step.value });
    }
    case "move-corner": {
      const c = choose(
        sketches.flatMap((s) => {
          if (s.shape.kind !== "polygon") return [];
          const n = s.shape.corners.length;
          // A corner both of whose sides are deleted is gone from the sketch.
          return s.shape.corners.flatMap((_, k) => (s.curves[k] !== null || s.curves[(k + n - 1) % n] !== null ? [{ s, k }] : []));
        }),
        step.pick,
      );
      if (c === undefined || c.s.shape.kind !== "polygon") return null;
      // New places never land on a corner already there (points join only when drawn onto one).
      if (c.s.shape.corners.some((p) => p[0] === step.to[0] && p[1] === step.to[1])) return null;
      return edit({ op: "move-corner", sketch: c.s.id, corner: c.k, to: step.to });
    }
    case "delete-curve": {
      const c = choose(
        sketches.flatMap((s) => s.curves.flatMap((curve) => (curve === null ? [] : [{ sketch: s.id, curve }]))),
        step.pick,
      );
      return edit(c && { op: "delete-curve", ...c });
    }
    case "redraw-curve": {
      const c = choose(
        sketches.flatMap((s) => s.curves.flatMap((curve, index) => (curve === null ? [{ sketch: s.id, index }] : []))),
        step.pick,
      );
      return edit(c && { op: "redraw-curve", ...c });
    }
    case "delete-item": {
      const i = choose(doc.items, step.pick);
      return edit(i && { op: "delete-item", item: i.id });
    }
    case "reorder": {
      const i = choose(doc.items, step.pick);
      return edit(i && { op: "reorder", item: i.id, to: Math.floor(step.to * doc.items.length) });
    }
    case "suppress": {
      const i = choose(doc.items, step.pick);
      return edit(i && { op: "suppress", item: i.id, on: !i.suppressed });
    }
    case "marker":
      // Half the time back to the end, so most of a session builds.
      return edit({ op: "marker", at: step.pick < 0.5 ? null : (choose(["start", ...doc.items.map((i) => i.id)], 2 * step.pick - 1) ?? null) });
    case "undo":
    case "redo":
      return edit({ op: step.op });
    case "save-open":
      return { kind: "save-open" };
    case "hold-ref": {
      const r = rebuild(doc);
      const faces = bodiesNow(r.results).flatMap((b) => b.faces.map((f) => f.name));
      const name = choose(faces, step.pick);
      return name ? { kind: "hold-ref", name } : null;
    }
    case "add-move": {
      // As in the app: bodies shown, built before where the new item goes.
      const built = rebuild(doc);
      const before = new Set(doc.items.slice(0, insertAt(doc)).map((i) => i.id));
      const bodies = built.order.filter((id) => before.has(id) && built.results[id].status === "built" && (built.results[id] as { body?: unknown }).body !== undefined);
      // 35f1f2a: while a Combine's result is shown, half the Moves move one (rare otherwise: most Combines a session makes
      // are refused or left unmodelled), the pick's halves read as fresh draws.
      const combined = bodies.filter((id) => (built.results[id] as { body?: ModelBody }).body?.combined);
      const first = combined.length === 0 ? choose(bodies, step.pick) : step.pick < 0.5 ? choose(combined, 2 * step.pick) : choose(bodies, 2 * step.pick - 1);
      if (first === undefined) return null;
      const second = step.other === null ? undefined : choose(bodies.filter((b) => b !== first), step.other);
      return edit({ op: "add-move", bodies: second === undefined ? [first] : [first, second], shift: step.shift, turnZ: step.turnZ, pivot: step.pivot });
    }
    case "set-move": {
      const m = choose(doc.items.filter((i) => i.kind === "move"), step.pick);
      if (!m || step.swap === null) return edit(m && { op: "set-move", item: m.id, shift: step.shift, turnZ: step.turnZ, pivot: step.pivot });
      // 35e2i: as in the app, picked among the bodies shown and made before the Move (one, or two when the draw runs past the list).
      const built = rebuild(doc);
      const before = new Set(doc.items.slice(0, doc.items.indexOf(m)).map((i) => i.id));
      const bodies = built.order.filter((id) => before.has(id) && built.results[id].status === "built" && (built.results[id] as { body?: unknown }).body !== undefined);
      if (bodies.length === 0) return edit({ op: "set-move", item: m.id, shift: step.shift, turnZ: step.turnZ, pivot: step.pivot });
      const k = Math.floor(step.swap * 2 * bodies.length);
      const picked = k < bodies.length || bodies.length === 1 ? [bodies[k % bodies.length]] : [bodies[k - bodies.length], bodies[(k + 1) % bodies.length]];
      return edit({ op: "set-move", item: m.id, shift: step.shift, turnZ: step.turnZ, pivot: step.pivot, bodies: picked });
    }
    case "add-duplicate": {
      // As in the app: a body shown, built before where the new item goes.
      const built = rebuild(doc);
      const before = new Set(doc.items.slice(0, insertAt(doc)).map((i) => i.id));
      const bodies = built.order.filter((id) => before.has(id) && built.results[id].status === "built" && (built.results[id] as { body?: unknown }).body !== undefined);
      // 35f1f2c: while a Combine's result is shown, half the Duplicates copy one (as the Moves do, 35f1f2a).
      const combined = bodies.filter((id) => (built.results[id] as { body?: ModelBody }).body?.combined);
      const body = combined.length === 0 ? choose(bodies, step.pick) : step.pick < 0.5 ? choose(combined, 2 * step.pick) : choose(bodies, 2 * step.pick - 1);
      return body === undefined ? null : edit({ op: "add-duplicate", body });
    }
    case "add-combine": {
      // As in the app: two bodies shown, built before where the new item goes; of those, the ones the model answers
      // exactly or a curved one (refused in words), never a flat one it has no boolean for (timeline-combine.ts).
      const built = rebuild(doc);
      const before = new Set(doc.items.slice(0, insertAt(doc)).map((i) => i.id));
      const bodies = built.order.filter((id) => {
        const r = built.results[id];
        return before.has(id) && r.status === "built" && r.body !== undefined && combinable(r.body);
      });
      // Four draws in five among the bodies the model answers exactly (boxes and what Combines made of them), so most
      // Combines build; the fifth among them all, curved ones included, so the kernel's refusal is met too.
      const exact = (id: string) => formOf((built.results[id] as { body: ModelBody }).body) !== undefined;
      const among = (xs: string[], f: number) => (f < 0.8 && xs.some(exact) ? choose(xs.filter(exact), f / 0.8) : choose(xs, f < 0.8 ? f / 0.8 : (f - 0.8) / 0.2));
      const target = among(bodies, step.target);
      const tool = among(
        bodies.filter((b) => b !== target),
        step.tool,
      );
      if (target === undefined || tool === undefined) return null;
      return edit({ op: "add-combine", target, tool, operation: step.operation, keep: step.keep });
    }
    case "set-combine": {
      const c = choose(
        doc.items.filter((i) => i.kind === "combine"),
        step.pick,
      );
      return edit(c && { op: "set-combine", item: c.id, operation: step.operation });
    }
    case "add-extrude-into":
    case "set-extrude-operation":
      throw new WaitingMoveError(step);
  }
}

// ---------------------------------------------------------------- comparing

const sameName = (a: FaceName, b: FaceName) => faceKey(a) === faceKey(b);

/** The first difference between two items' results, or null. */
const exactEdges: EdgeClose = (a, b) => close(a.length, b.length) && a.centroid.every((x, k) => close(x, b.centroid[k]));

function resultDiff(a: ItemResult, b: ItemResult, edgeClose: EdgeClose = exactEdges): string | null {
  if (a.status !== b.status) return `${a.status} vs ${b.status}`;
  if (a.status === "failed" && b.status === "failed" && (a.cause !== b.cause || a.input !== b.input)) return `failed (${a.cause} ${a.input}) vs (${b.cause} ${b.input})`;
  if (a.status === "greyed" && b.status === "greyed" && a.by !== b.by) return `greyed by ${a.by} vs ${b.by}`;
  if (a.status !== "built" || b.status !== "built") return null;
  const warned = (r: typeof a) => (r.warning ? `kept, warning ${r.warning.cause} ${r.warning.input}` : "no warning");
  if (warned(a) !== warned(b)) return `${warned(a)} vs ${warned(b)}`;
  // 26e: where a face sketch lies, whether it is held, and an extrude's lost source.
  const placed = (r: typeof a) => (r.lift === undefined ? "on XY" : `at z ${r.lift}${r.down ? " facing down" : ""}${r.turn ? ` along (${r.turn.x.join(", ")}) from (${r.turn.at.join(", ")})` : ""}${r.plane ? `, ${r.plane}` : ""}`);
  // 35e2h: and where along its face a Move carried it (left out: where drawn, x along X from over the world's origin).
  const along = (r: typeof a) => [...(r.turn?.x ?? [1, 0]), ...(r.turn?.at ?? [0, 0])];
  const carried = (r: typeof a) => r.lift !== undefined && !along(a).every((x, k) => close(x, along(b)[k]));
  if ((a.lift === undefined) !== (b.lift === undefined) || a.plane !== b.plane || a.down !== b.down || (a.lift !== undefined && !close(a.lift, b.lift!)) || carried(a)) return `${placed(a)} vs ${placed(b)}`;
  if (a.source !== b.source) return `source lost ${a.source ?? "no"} vs ${b.source ?? "no"}`;
  // SL #506 item 4: a Move that moves only some of its bodies names the others.
  if ((a.missing ?? []).join() !== (b.missing ?? []).join()) return `missing ${(a.missing ?? []).join() || "none"} vs ${(b.missing ?? []).join() || "none"}`;
  if (!a.body || !b.body) {
    if (a.body || b.body) return `a body vs ${a.body ? "none" : "a body"}`;
  } else {
    const d = bodyDiff(a.body, b.body, edgeClose);
    if (d !== null) return d;
  }
  // 35f1d2: a Combine's pieces, in their numbers' order.
  const [pa, pb] = [a.pieces ?? [], b.pieces ?? []];
  if (pa.length !== pb.length) return `${pa.length} pieces vs ${pb.length}`;
  for (const [k, p] of pa.entries()) {
    const d = bodyDiff(p, pb[k], edgeClose);
    if (d !== null) return `piece ${k + 1}: ${d}`;
  }
  return null;
}

/**
 * Faces or edges of one name in `a` each paired with one in `b` (as many of
 * each): again and again the two nearest by centroid of those left, a tie
 * (within MATCH_REL, `close`) to the pair nearer in `size` (area or length),
 * so the pairing depends on neither list's order; returned in `a`'s order.
 * Sorting both by raw coordinates paired twins wrongly when one side's x
 * differed by rounding alone (bug-reports #21: an edge cut in two, measured
 * on the display mesh); a pair that really differs still differs.
 */
export function twins<T extends { centroid: readonly number[] }>(a: readonly T[], b: readonly T[], size: (x: T) => number): [T, T][] {
  const far = (x: T, y: T) => Math.hypot(...x.centroid.map((c, k) => c - y.centroid[k]));
  const [ia, ib] = [a.map((_, i) => i), b.map((_, j) => j)];
  const pairs: [number, number][] = [];
  while (ia.length > 0 && ib.length > 0) {
    let best: [number, number] = [0, 0];
    for (let p = 0; p < ia.length; p++)
      for (let q = 0; q < ib.length; q++) {
        const [d, e] = [far(a[ia[p]], b[ib[q]]), far(a[ia[best[0]]], b[ib[best[1]]])];
        const nearer = close(d, e) ? Math.abs(size(a[ia[p]]) - size(b[ib[q]])) < Math.abs(size(a[ia[best[0]]]) - size(b[ib[best[1]]])) : d < e;
        if (nearer) best = [p, q];
      }
    pairs.push([ia.splice(best[0], 1)[0], ib.splice(best[1], 1)[0]]);
  }
  return pairs.sort((p, q) => p[0] - q[0]).map(([i, j]) => [a[i], b[j]]);
}

/**
 * The first difference between two bodies, or null: volume; each face by
 * its full name (with its tag, rule 3) with its other names (rule 4), area
 * and centroid; each edge by its name with its length and centroid. Two
 * faces or edges may carry one name (pieces tagged alike, rule 3; the same
 * two faces meeting twice, rule 5): those are matched by where they are
 * (`twins`), never by an order that rounding in a coordinate can turn.
 */
function bodyDiff(a: ModelBody, b: ModelBody, edgeClose: EdgeClose): string | null {
  if (!close(a.volume, b.volume)) return `volume ${a.volume} vs ${b.volume}`;
  const also = (f: ModelBody["faces"][number]) => (f.also ?? []).map(faceKey).join(" ");
  const keysA = a.faces.map((f) => faceKey(f.name)).sort();
  const keysB = b.faces.map((f) => faceKey(f.name)).sort();
  if (keysA.join() !== keysB.join()) return `faces [${keysA.join(", ")}] vs [${keysB.join(", ")}]`;
  for (const key of new Set(keysA)) {
    for (const [f, g] of twins(a.faces.filter((x) => faceKey(x.name) === key), b.faces.filter((x) => faceKey(x.name) === key), (x) => x.area)) {
      if (also(f) !== also(g)) return `${key} also named [${also(f)}] vs [${also(g)}]`;
      // A top or an end a Combine turned round (its other faces' ways follow from the body's volume and faces).
      if ((f.name.role === "top" || f.name.role === "end") && f.down !== g.down) return `${key} looks ${f.down ? "down" : "up"} vs ${g.down ? "down" : "up"}`;
      if (!close(f.area, g.area)) return `${key} area ${f.area} vs ${g.area}`;
      if (!f.centroid.every((x, i) => close(x, g.centroid[i]))) return `${key} centroid (${f.centroid.join(", ")}) vs (${g.centroid.join(", ")})`;
    }
  }
  const edgesA = a.edges.map((e) => edgeKey(e.name)).sort();
  const edgesB = b.edges.map((e) => edgeKey(e.name)).sort();
  if (edgesA.join() !== edgesB.join()) return `edges [${edgesA.join(", ")}] vs [${edgesB.join(", ")}]`;
  for (const key of new Set(edgesA)) {
    for (const [e, g] of twins(a.edges.filter((x) => edgeKey(x.name) === key), b.edges.filter((x) => edgeKey(x.name) === key), (x) => x.length)) {
      if (!edgeClose(e, g)) return `${key} length ${e.length} vs ${g.length}, centroid (${e.centroid.join(", ")}) vs (${g.centroid.join(", ")})`;
    }
  }
  return null;
}

/** The first difference between two rebuilds, or null. */
export function rebuildDiff(a: Rebuild, b: Rebuild, edgeClose?: EdgeClose): string | null {
  if (a.order.join() !== b.order.join()) return `order [${a.order.join(", ")}] vs [${b.order.join(", ")}]`;
  for (const id of a.order) {
    const d = resultDiff(a.results[id], b.results[id], edgeClose);
    if (d !== null) return `${id}: ${d}`;
  }
  return null;
}

/** A model rebuild with every id swapped for the subject's. */
const nameTo = (n: FaceName, to: (id: string) => string): FaceName => ({
  feature: to(n.feature),
  role: n.role,
  // 35f1f2c: a copied Combine result's face holds the feature it came from (and its curve) joined by "~", each an id.
  ...(n.curve !== undefined && { curve: n.curve.split("~").map(to).join("~") }),
  ...(n.tag !== undefined && { tag: n.tag.map((t) => nameTo(t, to)) }),
});

function translateRebuild(r: Rebuild, to: (id: string) => string): Rebuild {
  const results: Record<string, ItemResult> = {};
  for (const id of r.order) results[to(id)] = translateResult(r.results[id], to);
  return { order: r.order.map(to), results };
}

function translateResult(res: ItemResult, to: (id: string) => string): ItemResult {
  if (res.status === "failed") return { ...res, input: res.input === undefined ? undefined : to(res.input) };
  if (res.status === "greyed") return { status: "greyed", by: to(res.by) };
  if (res.status !== "built") return res;
  const { warning, source, body, pieces, missing, ...rest } = res;
  return {
    ...rest,
    ...(missing && { missing: missing.map(to) }),
    ...(warning && { warning: { cause: warning.cause, input: to(warning.input) } }),
    ...(source !== undefined && { source: to(source) }),
    ...(body && { body: translateBody(body, to) }),
    ...(pieces && { pieces: pieces.map((b) => translateBody(b, to)) }),
  };
}

function translateBody(body: ModelBody, to: (id: string) => string): ModelBody {
  return {
    volume: body.volume,
    faces: body.faces.map((f) => ({ ...f, name: nameTo(f.name, to), ...(f.also && { also: f.also.map((n) => nameTo(n, to)) }) })),
    edges: body.edges.map((e) => {
      const [a, b] = [nameTo(e.name.faces[0], to), nameTo(e.name.faces[1], to)];
      return { ...e, name: e.name.pair ? { ...edgeName(a, b, false), pair: true as const } : edgeName(a, b, e.name.ordered) };
    }),
    ...(body.combined && { combined: true as const }),
  };
}

function translateOp(op: ConcreteOp, to: (id: string) => string): ConcreteOp {
  switch (op.op) {
    case "add-extrude":
      return { ...op, sketch: to(op.sketch) };
    case "add-face-sketch":
      return { ...op, face: nameTo(op.face, to) };
    case "set-size":
    case "delete-item":
    case "reorder":
    case "suppress":
      return { ...op, item: to(op.item) };
    case "move-corner":
    case "redraw-curve":
      return { ...op, sketch: to(op.sketch) };
    case "delete-curve":
      return { ...op, sketch: to(op.sketch), curve: to(op.curve) };
    case "marker":
      return { ...op, at: op.at === null || op.at === "start" ? op.at : to(op.at) };
    case "add-move":
      return { ...op, bodies: op.bodies.map(to) };
    case "set-move":
      return { ...op, item: to(op.item), ...(op.bodies ? { bodies: op.bodies.map(to) } : {}) };
    case "add-combine":
      return { ...op, target: to(op.target), tool: to(op.tool) };
    case "set-combine":
      return { ...op, item: to(op.item) };
    case "add-duplicate":
      return { ...op, body: to(op.body) };
    default:
      return op;
  }
}

/** Every id a document holds: items and their curves. */
const idsOf = (doc: ModelDoc): string[] =>
  doc.items.flatMap((i) => [i.id, ...(i.kind === "sketch" ? i.curves.filter((c): c is string => c !== null) : i.kind === "extrude" && i.kept ? i.kept.curves : [])]);

/**
 * The items that depend on `id`, directly or through others, and `id`
 * itself; 35f1d2: and a Combine's target and tool once it does, whose
 * rows show what it left of their bodies, and what depends on them; and
 * (SL #482) every body a Move moves once the Move does (one gone changes
 * which it moves, SL #506 item 4).
 */
function dependents(doc: ModelDoc, id: string): Set<string> {
  const out = new Set([id]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const i of doc.items) {
      const reached = [
        ...(!out.has(i.id) && dependsOn(i).some((d) => out.has(d)) ? [i.id] : []),
        ...(i.kind === "combine" && out.has(i.id) ? [i.target, i.tool, ...(i.splits ?? []).map((s) => s.piece.slice(0, s.piece.lastIndexOf("#")))].filter((x) => !out.has(x)) : []),
        // SL #482: each body's row shows it where the Move put it, so an edit that makes a Move fail, move fewer
        // bodies (one used up, SL #506 item 4) or build again reaches every body it moves.
        ...(i.kind === "move" && out.has(i.id) ? [...i.bodies, ...(i.pieces ?? []).map((p) => p.slice(0, p.lastIndexOf("#")))].filter((x) => !out.has(x)) : []),
      ];
      for (const x of reached) {
        out.add(x);
        grew = true;
      }
    }
  }
  return out;
}

const editedItem = (op: ConcreteOp): string | null =>
  op.op === "set-size" ? op.item : op.op === "move-corner" || op.op === "delete-curve" || op.op === "redraw-curve" ? op.sketch : null;

// ---------------------------------------------------------------- running

/** How many face references a session holds at once. */
const MAX_REFS = 8;

/**
 * Held references checked against the model, for the naming success rate
 * (25b4, packages/testing/baseline/naming.ts): with a tally, a reference
 * resolved otherwise than the model says (lost, moved, or found on two
 * faces) is counted as missed instead of failing the session.
 */
export interface RefTally {
  checked: number;
  missed: number;
}

/**
 * What a session reached, for Tier 3's simulated-user numbers (step 30d,
 * sim-numbers.ts). Counted as the session goes, each before the checks it
 * stands for, so a session that fails has counted the step it failed at;
 * counting never changes what fails.
 */
export interface SessionNumbers {
  /** Steps run (not skipped), each followed by a rebuild checked against the model. */
  rebuilds: number;
  /** Of those, the rebuilds in which the model has a feature failed: the user's doing (a deleted sketch, an open outline), shown on its row with words. */
  withFailedFeature: number;
  /** Held references checked against the model. */
  references: number;
  /** Rebuilds from scratch, timed (when the subject has one): features built → [rebuilds, fastest ms, total ms]. */
  timing: Record<number, [number, number, number]>;
}

export const emptySessionNumbers = (): SessionNumbers => ({ rebuilds: 0, withFailedFeature: 0, references: 0, timing: {} });

/**
 * A face as the rebuild shows it, by its full name (35f1e2): its area, its
 * centroid and each edge of its body that names it (by feature, role and
 * curve, tags aside), or null when no face or two have that name.
 */
function faceAsShown(r: Rebuild, name: FaceName) {
  const key = faceKey(name);
  const plain = (n: FaceName) => `${n.feature}/${n.role}/${n.curve ?? ""}`;
  const hits = bodiesNow(r.results).flatMap((b) => b.faces.filter((f) => faceKey(f.name) === key).map((f) => ({ b, f })));
  if (hits.length !== 1) return null;
  const { b, f } = hits[0];
  return { area: f.area, centroid: f.centroid, down: f.down === true, edges: b.edges.filter((e) => e.name.faces.some((n) => plain(n) === plain(f.name))) };
}

/**
 * The independent check of 35f1e2, on the subject's two rebuilds alone (no
 * rule of the model's or Design's): each placed sketch (`sketches`, by its
 * id and the full name of its face) whose face is just as it was (the same
 * area and centroid, looking the same way, and each edge naming it the same
 * length and centroid)
 * lies just where it lay. A turn of the face onto itself would move its
 * edges, so a face whose edges all stayed did not move. The words for the
 * first that moved alone; else how many were compared.
 */
export function sketchMovedAlone(prev: Rebuild, now: Rebuild, sketches: readonly { id: string; face: FaceName }[], edgeClose: EdgeClose = exactEdges): string | number {
  let compared = 0;
  const near = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((x, i) => close(x, b[i]));
  for (const { id, face } of sketches) {
    const [p, n] = [prev.results[id], now.results[id]];
    if (p?.status !== "built" || n?.status !== "built" || p.lift === undefined || n.lift === undefined || p.plane || n.plane) continue;
    const [was, is] = [faceAsShown(prev, face), faceAsShown(now, face)];
    if (was === null || is === null || !close(was.area, is.area) || !near(was.centroid, is.centroid) || was.down !== is.down || was.edges.length !== is.edges.length) continue;
    const left = [...is.edges];
    const same = was.edges.every((e) => {
      const k = left.findIndex((g) => edgeKey(g.name) === edgeKey(e.name) && edgeClose(g, e));
      return k >= 0 && left.splice(k, 1).length === 1;
    });
    if (!same) continue;
    compared++;
    const turned = (x: { turn?: { x: [number, number]; at: [number, number] } }) => (x.turn ? [...x.turn.x, ...x.turn.at] : [1, 0, 0, 0]);
    if (!close(p.lift, n.lift) || p.down !== n.down || !near(turned(p), turned(n)))
      return `${id} on ${faceKey(face)}: lift ${p.lift} turn ${JSON.stringify(p.turn ?? null)} before, lift ${n.lift} turn ${JSON.stringify(n.turn ?? null)} now, its face where it was`;
  }
  return compared;
}

/**
 * Runs the steps on a fresh model and the subject, checking every step;
 * throws a TimelineFailure at the first check that fails. `edgeClose`
 * compares edges with the model's (exact by default); `tally` counts the
 * reference checks instead of failing on them (RefTally); `numbers` counts
 * what the session reached (SessionNumbers).
 */
export async function runSession(subject: TimelineSubject, steps: readonly SessionOp[], edgeClose?: EdgeClose, tally?: RefTally, numbers?: SessionNumbers): Promise<SessionCounts> {
  const model: TimelineModel = createModel();
  const ids = new Map<string, string>(); // model id → subject id
  for (const { op, ids: made } of subject.initial ?? []) {
    const want = applyOp(model, op);
    if (want.kind !== "done" || want.ids.length !== made.length) throw new Error(`harness: the subject's starting edit ${JSON.stringify(op)} is not one the model does`);
    want.ids.forEach((id, k) => ids.set(id, made[k]));
  }
  model.undo = [];
  const to = (id: string) => {
    const s = ids.get(id);
    if (s === undefined) throw new Error(`harness: no subject id for ${id}`);
    return s;
  };
  const counts: SessionCounts = {};
  const count = (k: string) => (counts[k] = (counts[k] ?? 0) + 1);
  let refs: FaceName[] = [];
  let prev: Rebuild = await subject.rebuild();
  // What a rebuild settles is taken into the design, as Design takes it in after each rebuild (SL #583 item 2).
  model.doc = takeIn(model.doc);
  let held = [...bodyKeys(model.doc, rebuild(model.doc)).values()];
  let built = subject.builds ? await subject.builds() : 0;

  for (const [i, step] of steps.entries()) {
    const fail = (check: string, detail: string): never => {
      throw new TimelineFailure(check, i, step, detail);
    };
    const resolved = resolveStep(model.doc, step);
    if (resolved === null) {
      count("skipped");
      continue;
    }
    // 35f1d2: an edit after which a Combine would take a body the model has no exact boolean for (a polygon's extrude, a
    // box turned other than by quarter turns) is left out, counted, never checked against a guess (timeline-combine.ts).
    if (resolved.kind === "edit" && unmodelled(model, resolved.op)) {
      count("skipped:combine-unmodelled");
      continue;
    }
    if (numbers) numbers.rebuilds++;
    let edited: string | null = null;
    if (resolved.kind === "save-open") {
      const text = await subject.save();
      const before = await subject.rebuild();
      await subject.open(text);
      const d = rebuildDiff(before, await subject.rebuild());
      if (d !== null) fail("save and open changed the rebuild", d);
      if ((await subject.save()) !== text) fail("saving again changed the file", "the second save differs from the first");
      model.undo = [];
      model.redo = [];
      count("op:save-open");
      // Nothing built opens like anything else (24f4).
      const r = rebuild(model.doc);
      if (!r.order.some((id) => r.results[id].status === "built" && r.results[id].body !== undefined)) count("save-open:nothing-built");
    } else if (resolved.kind === "hold-ref") {
      refs = [...refs.filter((n) => !sameName(n, resolved.name)), resolved.name].slice(-MAX_REFS);
      count("op:hold-ref");
    } else {
      const op = resolved.op;
      const subjectOp = translateOp(op, to);
      const want = applyOp(model, op);
      const got = await subject.apply(subjectOp);
      // After the edit: what undo and redo can still reach (an id undone and then dropped from redo may come back).
      const reachable = new Set(
        [...model.undo, ...model.redo]
          .map((t): ModelDoc => JSON.parse(t))
          .flatMap(idsOf)
          .flatMap((id) => (ids.has(id) ? [ids.get(id)!] : [])),
      );
      if (want.kind !== got.kind || (want.kind === "refused" && got.kind === "refused" && want.cause !== got.cause))
        fail("outcome differs from the model", `${JSON.stringify(got)}, model ${JSON.stringify(want)}`);
      if (want.kind === "done" && got.kind === "done") {
        if (want.ids.length !== got.ids.length) fail("outcome differs from the model", `new ids [${got.ids.join(", ")}], model [${want.ids.join(", ")}]`);
        for (const [k, id] of got.ids.entries()) {
          if (reachable.has(id)) fail("a new id is already in use", `${id} is in a state undo or redo can reach`);
          ids.set(want.ids[k], id);
        }
      }
      count(want.kind === "refused" ? `refused:${want.cause}` : `${want.kind === "done" ? "op" : "unchanged"}:${op.op}`);
      if (want.kind === "done") edited = editedItem(op);
    }

    const now = await subject.rebuild();
    const builtNow = subject.builds ? (await subject.builds()) - built : 0;
    model.doc = takeIn(model.doc);
    const expected = rebuild(model.doc);
    const translated = translateRebuild(expected, to);
    // Two faces (or edges) under one name only where the model has them too (35f1d2: pieces whose tags are alike, rule 3;
    // the same two faces meeting twice, rule 5); before any Combine, never.
    const shared = (r: Rebuild, key: (b: ModelBody) => string[]) => {
      const n = new Map<string, number>();
      for (const k of bodiesNow(r.results).flatMap(key)) n.set(k, (n.get(k) ?? 0) + 1);
      return n;
    };
    const faceKeys = (b: ModelBody) => b.faces.map((f) => faceKey(f.name));
    const edgeKeys = (b: ModelBody) => b.edges.map((e) => edgeKey(e.name));
    const [gotFaces, wantFaces] = [shared(now, faceKeys), shared(translated, faceKeys)];
    const dup = [...gotFaces].find(([k, n]) => n > 1 && n > (wantFaces.get(k) ?? 0));
    if (dup !== undefined) fail("two faces share a name", dup[0]);
    const [gotEdges, wantEdges] = [shared(now, edgeKeys), shared(translated, edgeKeys)];
    const dupEdge = [...gotEdges].find(([k, n]) => n > 1 && n > (wantEdges.get(k) ?? 0));
    if (dupEdge !== undefined) fail("two edges share a name", dupEdge[0]);

    const d2 = rebuildDiff(now, await subject.rebuild());
    if (d2 !== null) fail("rebuilding twice differs", d2);
    if (subject.rebuildFromScratch) {
      const t = performance.now();
      const scratch = await subject.rebuildFromScratch();
      if (numbers) {
        const ms = performance.now() - t;
        const n = scratch.order.filter((id) => scratch.results[id].status === "built").length;
        const [k, fastest, total] = numbers.timing[n] ?? [0, Infinity, 0];
        numbers.timing[n] = [k + 1, Math.min(fastest, ms), total + ms];
      }
      const d3 = rebuildDiff(now, scratch);
      if (d3 !== null) fail("the rebuild differs from a rebuild from scratch", d3);
    }
    if (edited !== null) {
      const touched = new Set([...dependents(model.doc, edited)].map(to));
      for (const id of now.order)
        if (!touched.has(id) && prev.results[id] !== undefined) {
          const d = resultDiff(prev.results[id], now.results[id]);
          if (d !== null) fail("an edit changed an item that doesn't depend on it", `${id}: ${d}`);
        }
    }

    if (numbers && expected.order.some((id) => expected.results[id].status === "failed")) numbers.withFailedFeature++;
    const d4 = rebuildDiff(now, translated, edgeClose);
    if (d4 !== null) fail("the rebuild differs from the model", d4);
    // 35f1e2: on the subject alone, sharing no rule with the model: a sketch whose face did not move did not move either.
    // Not after a reorder (or an undo or redo, which may undo one): a sketch is placed on the bodies built before it,
    // so one put before a Move of its body now lies where that body was, though the body ends up where it was.
    if (resolved.kind === "edit" && resolved.op.op !== "reorder" && resolved.op.op !== "undo" && resolved.op.op !== "redo") {
      const sketches = model.doc.items.flatMap((x) => (x.kind === "sketch" && x.on ? [{ id: to(x.id), face: nameTo(onFaceName(x.on), to) }] : []));
      const still = sketchMovedAlone(prev, now, sketches, edgeClose);
      if (typeof still === "string") fail("a sketch moved though its face did not", still);
      else if (still > 0) count("sketch-still:checked");
    }

    for (const ref of refs) {
      // The face the model's rules find (rule 3 from 35f1d2: its own, a piece of it, the face it merged into), named as
      // the subject must name what it finds: its full name now, with its tag.
      const want = resolveFace(expected, ref);
      const wanted = want === null || want === "shared" ? want : nameTo(want.name, to);
      const name = nameTo(ref, to);
      const found = await subject.resolve(name);
      if (numbers) numbers.references++;
      const said = (x: FaceName | "shared" | null) => (x === null ? "nothing" : x === "shared" ? "two or more faces" : faceKey(x));
      const right = wanted === null || wanted === "shared" ? found === wanted : found !== null && found !== "shared" && sameName(found, wanted);
      if (tally) {
        tally.checked++;
        if (!right) tally.missed++;
      } else if (!right && found === "shared") fail("a reference resolved to more than one face", `${faceKey(name)} matched two or more faces, model ${said(wanted)}`);
      else if (!right && wanted === "shared") fail("a reference guessed between pieces", `${faceKey(name)} resolved to ${said(found)}, model two or more alike`);
      else if (!right && wanted !== null) fail("a reference was lost", `${faceKey(name)} resolved to ${said(found)}, model ${said(wanted)}`);
      else if (!right) fail("a broken reference resolved to another face", `${faceKey(name)} resolved to ${said(found)}`);
      const owner = expected.results[ref.feature];
      count(
        want === "shared"
          ? "ref:shared"
          : want !== null
            ? faceKey(want.name) === faceKey(ref)
              ? "ref:kept"
              : "ref:followed"
            : owner?.status === "built"
              ? "ref:missing-on-built-feature"
              : "ref:missing",
      );
    }

    const keys = [...bodyKeys(model.doc, expected).values()];
    if (subject.builds) {
      const { least, most } = buildBounds(held, keys);
      if (builtNow > most) fail("an edit rebuilt bodies that didn't change", `${builtNow} bodies built, at most ${most} changed`);
      if (builtNow < least) fail("an edit kept a body whose shape changed", `${builtNow} bodies built, ${least} new shapes`);
      count(builtNow === 0 ? "builds:none" : builtNow === most ? "builds:most" : "builds:some");
      built = await subject.builds();
    }
    held = keys;

    for (const id of expected.order) {
      const r = expected.results[id];
      count(`status:${r.status}`);
      if (r.status === "failed") count(`cause:${r.cause}`);
      if (r.status === "built" && r.warning) count(`warning:${r.warning.cause}`);
      // 26e: sketches on a face followed, held, and what is built from a held one.
      if (r.status === "built" && r.lift !== undefined) count(r.plane ? `plane:${r.plane}` : "plane:followed");
      if (r.status === "built" && r.source !== undefined) count("source-lost");
      // 35f1d2: what the Combines did: built (and how), refused in the kernel's words, or not reached.
      const item = model.doc.items.find((x) => x.id === id);
      if (item?.kind === "combine") {
        count(`combine:${r.status === "failed" ? `failed-${r.cause}` : r.status}`);
        if (r.status === "built") count(`combine:${item.operation}${item.keep ? "-keep" : ""}${r.pieces ? "-pieces" : ""}`);
      }
      // 35f1f2c: a Duplicate built of a Combine's result.
      if (item?.kind === "duplicate" && r.status === "built" && (expected.results[item.body] as { body?: ModelBody } | undefined)?.body?.combined) count("duplicate:combine-result");
      // 35f1f2a: a Move built after a Combine built on a body it moves: it moved that Combine's result.
      if (item?.kind === "move" && r.status === "built") {
        const at = expected.order.indexOf(id);
        const after = (b: string) => model.doc.items.some((c) => c.kind === "combine" && c.target === b && expected.results[c.id]?.status === "built" && expected.order.indexOf(c.id) < at);
        if (item.bodies.some(after)) count("move:combine-result");
        // SL #506 item 4: a Move that moved only some of its bodies.
        if (r.missing) count("move:partly");
      }
    }
    prev = now;
  }
  return counts;
}

/** Whether `op` on the model would leave a Combine the model can't answer exactly (35f1d2), tried on a copy. */
function unmodelled(model: TimelineModel, op: ConcreteOp): boolean {
  const trial: TimelineModel = { ...model, doc: JSON.parse(JSON.stringify(model.doc)), undo: [...model.undo], redo: [...model.redo] };
  try {
    applyOp(trial, op);
    rebuild(trial.doc);
    return false;
  } catch (e) {
    if (e instanceof UnmodelledCombine) return true;
    throw e;
  }
}

/** The first failure in `steps` on a fresh subject, or null. */
export async function failureOf(make: () => TimelineSubject, steps: readonly SessionOp[], edgeClose?: EdgeClose): Promise<TimelineFailure | null> {
  try {
    await runSession(make(), steps, edgeClose);
    return null;
  } catch (e) {
    if (e instanceof TimelineFailure) return e;
    throw e;
  }
}

/**
 * The failing steps cut down: up to the failing step, then with single
 * steps dropped for as long as the same check still fails, so no one step
 * can be removed from the result (1-minimal).
 */
export async function shrinkSession(make: () => TimelineSubject, steps: readonly SessionOp[], edgeClose?: EdgeClose): Promise<SessionOp[]> {
  const first = await failureOf(make, steps, edgeClose);
  if (first === null) return [...steps];
  const same = async (s: readonly SessionOp[]) => (await failureOf(make, s, edgeClose))?.check === first.check;
  let cur = steps.slice(0, first.step + 1);
  for (let changed = true; changed; ) {
    changed = false;
    for (let k = cur.length - 1; k >= 0; k--) {
      const shorter = [...cur.slice(0, k), ...cur.slice(k + 1)];
      if (await same(shorter)) {
        cur = shorter;
        changed = true;
      }
    }
  }
  return cur;
}

// ---------------------------------------------------------------- the model as a subject

/**
 * The model run as a subject, with planted bugs. With no faults it passes
 * every check (it is the model), so the session tests use it to show that
 * each planted bug is caught by the check meant for it.
 */
export function modelSubject(faults: Iterable<ModelFault> = []): TimelineSubject {
  const fs: ReadonlySet<ModelFault> = new Set(faults);
  let m = createModel(fs);
  // Planted bug ("stale-extrude-cache"): an extrude's body kept by its own
  // id and distance, so an edit to its sketch doesn't reach it.
  const cache = new Map<string, ItemResult>();
  let calls = 0;
  let saves = 0;
  // Bodies "built": the model's own cache of what each body is built from, as Design's BodyCache keeps them by spec.
  let builds = 0;
  let holding = new Map<string, string>();
  const count = (r: Rebuild) => {
    const keys = bodyKeys(m.doc, r);
    // Planted bug ("body-kept-by-item"): bodies kept by item id, so a changed item keeps its old body.
    const key = (id: string, k: { spec: string }) => (fs.has("body-kept-by-item") ? id : k.spec);
    const now = new Map([...keys].map(([id, k]) => [key(id, k), id]));
    // Planted bug ("full-replay"): the cache emptied before every rebuild.
    for (const k of now.keys()) if (fs.has("full-replay") || !holding.has(k)) builds++;
    holding = now;
  };
  const now = (): Rebuild => {
    const r = rebuild(m.doc, fs);
    // Planted bug: every other rebuild's volumes off by a thousandth (state kept between rebuilds).
    if (fs.has("rebuild-drifts") && calls++ % 2 === 1)
      for (const id of r.order) {
        const res = r.results[id];
        if (res.status === "built" && res.body) r.results[id] = { ...res, body: { ...res.body, volume: res.body.volume * 1.001 } };
      }
    if (fs.has("stale-extrude-cache"))
      for (const item of m.doc.items) {
        if (item.kind !== "extrude" || r.results[item.id].status !== "built") continue;
        const key = `${item.id}:${item.distance}`;
        const hit = cache.get(key);
        if (hit) r.results[item.id] = hit;
        else cache.set(key, r.results[item.id]);
      }
    return r;
  };
  return {
    // As Design takes what a rebuild settles into the edit's own step (SL #583 item 2, `takeIn`): without it a Move added
    // after a Combine showed a piece took that piece here and not in the session's model (seed 4, once ball Combines
    // stopped being refused, kernel 0.33.102).
    apply: (op) => {
      const a = applyOp(m, op);
      m.doc = takeIn(m.doc);
      return a;
    },
    rebuild() {
      const r = now();
      count(rebuild(m.doc));
      return r;
    },
    builds: () => builds,
    rebuildFromScratch: () => rebuild(m.doc, fs),
    save() {
      const doc: ModelDoc = JSON.parse(JSON.stringify(m.doc));
      // Planted bug: the file forgets which items are suppressed.
      if (fs.has("save-drops-suppressed")) for (const i of doc.items) i.suppressed = false;
      // Planted bug: the file forgets the extrudes' kept shapes.
      if (fs.has("save-drops-kept")) for (const i of doc.items) if (i.kind === "extrude") delete i.kept;
      // Planted bug: each save stamps a counter into the file.
      return JSON.stringify(fs.has("save-stamps") ? { ...doc, saved: ++saves } : doc);
    },
    open(text) {
      const { saved: _, ...doc } = JSON.parse(text);
      m = { ...createModel(fs), doc };
    },
    resolve(name) {
      const r = now();
      // Planted bug: only the last body built is searched (as while there was one body).
      if (fs.has("resolve-last-body-only")) {
        const last = [...r.order].reverse().find((id) => r.results[id].status === "built" && (r.results[id] as { body?: unknown }).body);
        r.order = last === undefined ? [] : [last];
        r.results = last === undefined ? {} : { [last]: r.results[last] };
      }
      const f = resolveFace(r, name, fs);
      if (f === "shared") return "shared";
      if (f) return f.name;
      // Planted bug: a name that is gone falls back to another face of the same feature.
      const res = r.results[name.feature];
      if (fs.has("resolve-falls-back") && res?.status === "built" && res.body) return res.body.faces[0].name;
      return null;
    },
  };
}
