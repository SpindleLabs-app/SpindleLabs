// Pattern overlap warning (Ben, 11 Dec 2026: "if the repeating arm had so
// many they touched, give a warning"): which copies of a Pattern's body
// would touch or overlap each other, said calmly in the panel before OK
// with a count or spacing that clears. Nothing is refused and no tolerance
// is loosened: a pair is said to touch only when the kernel's exact least
// distance between the two bodies (`body_measure`, whole bodies) is within
// the bodies' own tolerance; boxes only decide which pairs are worth asking.
//
// Why one body against one copy is enough: every copy is the body moved by
// a rigid motion, and two copies i and j are apart exactly when the body is
// apart from itself moved by the motion between them. In a row that is a
// move by (j − i) spacings (in a grid, by the two rows' moves combined); round
// an axis a turn by the angle between them about the same axis. So copies d
// apart all touch or none do, and checking the body against its copy at
// each offset d covers every pair. Two copies of one body can't overlap
// without their surfaces meeting (they have the same volume, so neither
// holds the other unless they coincide, and coinciding surfaces are 0 apart),
// so a least distance of 0 between surfaces is every case of overlap.
//
// Which offsets are asked, nearest first and at most `MAX_EXACT` per body:
// - a row or grid: only those whose moved exact box (BodyView.bounds,
//   exact for lines, circles and arcs) still meets the body's box: copies
//   whose boxes are apart can't touch;
// - round an axis: the body lies in the wedge round the axis its box's
//   corners span (`turnSpan`); copies turned further apart than that wedge
//   can't touch. A box round the axis spans the whole turn: every offset is
//   asked.
// The count or spacing suggested is one the boxes prove apart, so it is
// always true, if sometimes more cautious than the least that would do.
//
// Not judged here: copies of one picked body against copies of another
// (each body is judged against its own copies only).

import type { Motion } from "@fission/core";
import { FULL_TURN, PATTERN_AXES, type PatternValues } from "./pattern-values.ts";

type Vec = readonly [number, number, number];
export type Box3 = readonly [Vec, Vec];

/** The most exact distance checks asked per body: each is a kernel call on the whole body, so the panel stays quick on a school laptop. */
export const MAX_EXACT = 6;

/** One offset to ask: the body against itself moved by `motion`, the motion between two copies `offset` apart. */
export interface OverlapCheck {
  /** A row or grid: copies `[a, b]` apart along the first and second directions; round an axis, `[d]` steps apart. */
  offset: readonly number[];
  motion: Motion;
}

/** The offsets worth asking, nearest first, at most `max`; `more` counts those left unasked past the cap. */
export function overlapChecks(values: PatternValues, box: Box3, motions: readonly Motion[], tolerance: number, max = MAX_EXACT): { checks: OverlapCheck[]; more: number } {
  const all = values.kind === "linear" ? rowChecks(values, box, motions, tolerance) : turnChecks(values, box, motions, tolerance);
  return { checks: all.slice(0, max), more: Math.max(0, all.length - max) };
}

const moveOf = (m: Motion | undefined): Vec => (m !== undefined && "move" in m ? m.move : [0, 0, 0]);
const length = (v: Vec) => Math.hypot(v[0], v[1], v[2]);

/**
 * A row's or grid's offsets: (a, b) for a from −(n₁−1) to n₁−1 and b from 0
 * to n₂−1, one of each pair ±(a, b) (the same two copies), (0, 0) left out.
 * The move between copies (a, b) apart is built from the kernel's own moves
 * of copies (|a|, 0) and (0, b) (copy (i, j) is motion j·n₁ + i − 1), each
 * the kernel's product, added once here. Kept when the moved box still meets
 * the box within `tolerance` on every axis; nearest move first.
 */
function rowChecks(v: PatternValues & { kind: "linear" }, box: Box3, motions: readonly Motion[], tolerance: number): OverlapCheck[] {
  const n1 = v.count;
  const n2 = v.direction2 === undefined ? 1 : v.count2!;
  const along = (i: number, j: number) => (i === 0 && j === 0 ? ([0, 0, 0] as Vec) : moveOf(motions[j * n1 + i - 1]));
  const size = [0, 1, 2].map((k) => box[1][k] - box[0][k]);
  const out: { offset: number[]; move: Vec }[] = [];
  for (let b = 0; b < n2; b++)
    for (let a = -(n1 - 1); a < n1; a++) {
      if (b === 0 && a <= 0) continue;
      const first = along(Math.abs(a), 0);
      const second = along(0, b);
      const move = [0, 1, 2].map((k) => Math.sign(a) * first[k] + second[k]) as unknown as Vec;
      if ([0, 1, 2].every((k) => Math.abs(move[k]) <= size[k] + tolerance)) out.push({ offset: [a, b], move });
    }
  out.sort((p, q) => length(p.move) - length(q.move));
  return out.map(({ offset, move }) => ({ offset, motion: { move: [move[0], move[1], move[2]] } }));
}

/**
 * Round an axis: offset d's turn is copy d's own (the kernel's turn of 2πd/n,
 * or θd/(n−1) over a partial angle θ), about the same line. Over a full turn
 * offsets d and n − d are the same pair seen the other way, so d runs to n/2.
 * Kept unless the turn moves the body's wedge (`turnSpan`) clear of itself
 * either way round; smallest turn first.
 */
function turnChecks(v: PatternValues & { kind: "circular" }, box: Box3, motions: readonly Motion[], tolerance: number): OverlapCheck[] {
  const full = Math.abs(v.angle) === FULL_TURN;
  const n = v.count;
  const first = motions[0];
  if (first === undefined || !("turn" in first)) return [];
  const span = turnSpan(box, first.turn.pivot, first.turn.axis, tolerance);
  const out: { offset: number[]; motion: Motion; gap: number }[] = [];
  for (let d = 1; d <= (full ? Math.floor(n / 2) : n - 1); d++) {
    const m = motions[d - 1];
    if (m === undefined || !("turn" in m)) continue;
    const gap = apartAngle(m.turn.angle);
    if (gap <= span) out.push({ offset: [d], motion: m, gap });
  }
  out.sort((p, q) => p.gap - q.gap);
  return out.map(({ offset, motion }) => ({ offset, motion }));
}

/** How far apart a turn by `angle` radians leaves two directions, the shorter way round: 0 to π. */
export function apartAngle(angle: number): number {
  const a = Math.abs(angle) % (2 * Math.PI);
  return Math.min(a, 2 * Math.PI - a);
}

/**
 * The angle round the line through `pivot` along `axis` (a unit vector) that
 * the box spans: the corners seen down the axis, the widest gap between
 * their directions left out. The box's shadow down the axis is the hull of
 * its corners' shadows, so a body inside the box lies inside that wedge. A
 * shadow reaching the axis (the axis within `tolerance` of the box) spans
 * the whole turn, 2π.
 */
export function turnSpan(box: Box3, pivot: Vec, axis: Vec, tolerance: number): number {
  // Two directions square to the axis and to each other.
  const helper: Vec = Math.abs(axis[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
  const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const e1raw = cross(axis, helper);
  const e1 = e1raw.map((x) => x / length(e1raw)) as unknown as Vec;
  const e2 = cross(axis, e1);
  const angles: number[] = [];
  for (const x of [box[0][0], box[1][0]])
    for (const y of [box[0][1], box[1][1]])
      for (const z of [box[0][2], box[1][2]]) {
        const p: Vec = [x - pivot[0], y - pivot[1], z - pivot[2]];
        const u = p[0] * e1[0] + p[1] * e1[1] + p[2] * e1[2];
        const w = p[0] * e2[0] + p[1] * e2[1] + p[2] * e2[2];
        angles.push(Math.atan2(w, u));
      }
  // The shadow reaches the axis (within tolerance) exactly when the axis's line meets the box grown by it. Off it,
  // the shadow is a convex shape clear of the axis, so it spans less than a half turn and its widest gap is the rest.
  if (lineMeetsBox(box, pivot, axis, tolerance)) return 2 * Math.PI;
  angles.sort((a, b) => a - b);
  let widest = angles[0] + 2 * Math.PI - angles[angles.length - 1];
  for (let k = 1; k < angles.length; k++) widest = Math.max(widest, angles[k] - angles[k - 1]);
  return 2 * Math.PI - widest;
}

/** Whether the line through `p` along `d` passes within `tolerance` of the box (slab test on the box grown by it). */
function lineMeetsBox(box: Box3, p: Vec, d: Vec, tolerance: number): boolean {
  let lo = -Infinity;
  let hi = Infinity;
  for (let k = 0; k < 3; k++) {
    const a = box[0][k] - tolerance;
    const b = box[1][k] + tolerance;
    if (Math.abs(d[k]) < 1e-15) {
      if (p[k] < a || p[k] > b) return false;
      continue;
    }
    const t1 = (a - p[k]) / d[k];
    const t2 = (b - p[k]) / d[k];
    lo = Math.max(lo, Math.min(t1, t2));
    hi = Math.min(hi, Math.max(t1, t2));
  }
  return lo <= hi;
}

/** A length in mm said with at most one decimal, as the panel's boxes take it. */
const mm = (x: number) => `${Number(x.toFixed(1))} mm`;

/**
 * The spacing (mm, same sign as `spacing`) the boxes prove keeps copies
 * along `axis` apart: the next 0.1 mm past the box's length along it and
 * the tolerance.
 */
export function clearSpacing(box: Box3, axis: (typeof PATTERN_AXES)[number], spacing: number, tolerance: number): number {
  const k = PATTERN_AXES.indexOf(axis);
  const need = (Math.floor((box[1][k] - box[0][k] + tolerance) * 10 + 1e-9) + 1) / 10;
  return spacing < 0 ? -need : need;
}

/**
 * The most copies round the axis (the body included) the boxes prove apart:
 * each step wider than the wedge the body spans; over a partial angle the
 * last copy also clear of the first the other way round. Null when no count
 * of 2 or more is (the body reaches round the axis).
 */
export function clearCount(span: number, angleDegrees: number): number | null {
  if (span >= 2 * Math.PI) return null;
  const full = Math.abs(angleDegrees) === FULL_TURN;
  // Steps wider than the span: 2π/n > span (full), θ/(n−1) > span (partial). The ε keeps an exact tie out.
  const fits = (n: number) => (full ? (2 * Math.PI) / n > span * (1 + 1e-12) : (Math.abs(angleDegrees) * Math.PI) / 180 / (n - 1) > span * (1 + 1e-12) && 2 * Math.PI - (Math.abs(angleDegrees) * Math.PI) / 180 > span * (1 + 1e-12));
  let n = full ? Math.floor((2 * Math.PI) / span) : Math.floor((Math.abs(angleDegrees) * Math.PI) / 180 / span) + 1;
  while (n >= 2 && !fits(n)) n--;
  return n >= 2 ? n : null;
}

/** What the exact checks found for one body: the offsets that touch, in the order asked. */
export interface OverlapFound {
  /** The body's name in the panel ("Arm", "Body 2"), said only when the Pattern repeats more than one body. */
  name: string;
  touching: readonly (readonly number[])[];
  box: Box3;
  /** The wedge round the axis the body's box spans (`turnSpan`), for a pattern round an axis. */
  span?: number;
  tolerance: number;
}

/** "the next one" or "the one 3", along or round. */
const which = (d: number) => (Math.abs(d) === 1 ? "the next one" : `the one ${Math.abs(d)}`);

/**
 * The panel's calm words for what was found, or "" when nothing touches:
 * which copies touch (the nearest offset found), then what clears them; with
 * Join on, that Join makes the copies that meet one body, so nothing needs
 * changing if that is what's wanted.
 */
export function overlapWords(values: PatternValues, found: readonly OverlapFound[]): string {
  const touching = found.filter((f) => f.touching.length > 0);
  if (touching.length === 0) return "";
  const lines = touching.map((f) => {
    const who = found.length > 1 ? `${f.name}: each` : "Each";
    const [o] = f.touching;
    if (values.kind === "circular") {
      const n = clearCount(f.span ?? 2 * Math.PI, values.angle);
      // Joined round an axis the body reaches (a drone's arms from its hub): meeting there is the point of the Join.
      if (values.join && n === null) return `${found.length > 1 ? `${f.name}: the` : "The"} copies meet each other at the axis, where Join joins them into one body.`;
      const fix = n === null ? "Move the centre further from the body to keep them apart." : `A count of ${n} or fewer keeps them apart.`;
      return `${who} copy touches or overlaps ${which(o[0])} round the axis. ${fix}`;
    }
    const [a, b] = o;
    const s1 = clearSpacing(f.box, values.direction, values.spacing, f.tolerance);
    if (b === 0) return `${who} copy touches or overlaps ${which(a)} along ${values.direction}. A spacing of ${mm(s1)} or more keeps them apart.`;
    const s2 = clearSpacing(f.box, values.direction2!, values.spacing2!, f.tolerance);
    if (a === 0) return `${who} copy touches or overlaps ${which(b)} along ${values.direction2}. A spacing 2 of ${mm(s2)} or more keeps them apart.`;
    return `${found.length > 1 ? `${f.name}: copies` : "Copies"} touch or overlap diagonally across the grid. A spacing of ${mm(s1)} along ${values.direction}, or ${mm(s2)} along ${values.direction2}, keeps them apart.`;
  });
  const join = values.join && !lines.every((l) => l.endsWith("where Join joins them into one body.")) ? " With Join on, the copies that meet are joined into one body." : "";
  return `${lines.join(" ")}${join}`;
}

/**
 * The offsets of `checks` that touch: each asked of `distanceTo` (the
 * kernel's exact least distance between the body and itself moved by the
 * check's motion; null when the kernel can't measure the body), in order,
 * touching when within `tolerance`. `unchecked` counts those the kernel
 * couldn't measure: never said to touch, never said to be apart.
 */
export async function touchingOffsets(checks: readonly OverlapCheck[], tolerance: number, distanceTo: (motion: Motion) => Promise<number | null>): Promise<{ touching: number[][]; unchecked: number }> {
  const touching: number[][] = [];
  let unchecked = 0;
  for (const c of checks) {
    const d = await distanceTo(c.motion);
    if (d === null) unchecked++;
    else if (d <= tolerance) touching.push([...c.offset]);
  }
  return { touching, unchecked };
}
