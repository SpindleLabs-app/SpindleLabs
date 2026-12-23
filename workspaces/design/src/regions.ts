// Sketch regions in Design (step 48): an extrude of a sketch names the
// region it extrudes by the curves round its outside, by id, never by an
// index, so a curve drawn elsewhere in the sketch never makes it extrude a
// different region (docs/document-model.md section 3). Holes come with the
// region, as in Fusion: a circle drawn inside it makes a hole in its
// extrude. Two regions can have the same name (a symmetric sketch: a circle
// with a line across it through two points each side of the centre); the
// one whose centroid is nearest the centroid saved is picked.
//
// The kernel (sketch_regions) lists every region by its curves' places in
// the lists it was given; `CurveIds` maps those back to the sketch's ids.

import type { KernelCalls, OutlinePiece, Outline, SketchRegion, SketchRegions } from "@fission/core";
import type { Sketch } from "./document.ts";
import { profileCurves } from "./projection.ts";
import type { CurveIds } from "./rebuild.ts";
import { curvesOf } from "./sketch.ts";

/** A piece of a region's name: a sketch curve by id, and whether the region runs it backwards (from its end to its start). */
export interface RegionPiece {
  curve: string;
  reversed: boolean;
}

/**
 * The region an extrude of a sketch extrudes (Design data version 9): the
 * curves round its outside, counter-clockwise, as the kernel names them
 * (a curve that runs on through several corners named once), and its
 * centroid (sketch mm), which tells two regions with the same name apart:
 * both as when it was picked, then as the sketch makes the region after
 * each settled edit that leaves it found (rebuild.ts `settleKept`,
 * `regionNow`).
 */
export interface RegionRef {
  outer: RegionPiece[];
  centroid: [number, number];
}

/** A kernel piece as a region piece: its curve's id (null when the ids don't reach it, never for an answer to these curves). */
function pieceOf(p: OutlinePiece, ids: CurveIds): RegionPiece | null {
  const curve = ids[p.curve]?.[p.index];
  return curve === undefined ? null : { curve, reversed: p.reversed };
}

/** The region's name by curve id (null if a piece names a curve the ids don't have). */
export function regionName(region: Pick<SketchRegion, "outer">, ids: CurveIds): RegionPiece[] | null {
  const named = region.outer.map((p) => pieceOf(p, ids));
  return named.every((p) => p !== null) ? (named as RegionPiece[]) : null;
}

/** What an extrude saves for `region`: its name by id and its centroid. */
export function regionRef(region: SketchRegion, ids: CurveIds): RegionRef {
  const outer = regionName(region, ids);
  if (outer === null) throw new Error("the region names a curve the sketch doesn't have");
  return { outer, centroid: [region.centroid[0], region.centroid[1]] };
}

const samePiece = (a: RegionPiece, b: RegionPiece) => a.curve === b.curve && a.reversed === b.reversed;

/**
 * Whether two names are the same loop: the same pieces in the same order
 * round it, wherever each list starts (the kernel starts at its smallest
 * entry by the curves' places in its lists, which a curve deleted before
 * them can't reorder, but a name read back is never trusted to start there).
 */
export function sameLoop(a: readonly RegionPiece[], b: readonly RegionPiece[]): boolean {
  const n = a.length;
  if (n !== b.length || n === 0) return false;
  for (let shift = 0; shift < n; shift++) {
    let k = 0;
    while (k < n && samePiece(a[(k + shift) % n], b[k])) k++;
    if (k === n) return true;
  }
  return false;
}

/** The same loop run the other way: the pieces in reverse order, each flipped (a region turned over by a drag keeps its curves, but the kernel names it counter-clockwise, so the other way round). */
export function mirroredLoop(a: readonly RegionPiece[], b: readonly RegionPiece[]): boolean {
  return sameLoop(a, [...b].reverse().map((p) => ({ curve: p.curve, reversed: !p.reversed })));
}

/**
 * How far (sketch mm) a region's centroid may be from the one saved for it
 * to be the same region found by its shape, when the curves round it are no
 * longer the ones named (a side deleted and drawn again between the same
 * corners): the kernel's 10 nm, so only the very same shape, never one moved.
 */
export const REDRAWN_CENTROID = 1e-5;

const apart = (a: readonly [number, number], b: readonly [number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/**
 * The item among `items` that is region `ref`, best first: one with the
 * same name (the same loop of curves, from any start); else the same loop
 * turned over (a corner dragged through the far side); of several, the one
 * whose centroid is nearest the saved one (the first listed of equally near
 * ones). Else the one region with the saved centroid within
 * REDRAWN_CENTROID that still has a curve of the old name (a side drawn
 * again); two such are not told apart. Undefined when none is.
 */
export function pickRegion<T>(items: readonly T[], nameOf: (t: T) => readonly RegionPiece[] | null, centroidOf: (t: T) => readonly [number, number], ref: RegionRef): T | undefined {
  const from = (t: T) => apart(centroidOf(t), ref.centroid);
  for (const same of [sameLoop, mirroredLoop]) {
    let best: T | undefined;
    let bestD = Infinity;
    for (const t of items) {
      const name = nameOf(t);
      if (name === null || !same(name, ref.outer)) continue;
      const d = from(t);
      if (best === undefined || d < bestD) [best, bestD] = [t, d];
    }
    if (best !== undefined) return best;
  }
  return redrawn(items, nameOf, centroidOf, ref);
}

/** Whether two regions have one area, as a side drawn again leaves it: the outside of a square that size moved by REDRAWN_CENTROID changes it by no more. */
const sameArea = (a: SketchRegion, b: SketchRegion): boolean => Math.abs(a.area - b.area) <= 4 * Math.sqrt(b.area) * REDRAWN_CENTROID;

/** `pickRegion`'s last rule: the one item with the saved centroid that still has a curve of the old name. */
function redrawn<T>(items: readonly T[], nameOf: (t: T) => readonly RegionPiece[] | null, centroidOf: (t: T) => readonly [number, number], ref: RegionRef): T | undefined {
  const old = new Set(ref.outer.map((p) => p.curve));
  const shaped = items.filter((t) => apart(centroidOf(t), ref.centroid) <= REDRAWN_CENTROID && (nameOf(t) ?? []).some((p) => old.has(p.curve)));
  return shaped.length === 1 ? shaped[0] : undefined;
}

/** The region `ref` names among `regions` (the kernel's answer for curves `ids`), by `pickRegion`'s rule; undefined when none is (the sketch changed round it). */
export function findRegion(regions: readonly SketchRegion[], ids: CurveIds, ref: RegionRef): SketchRegion | undefined {
  return pickRegion(regions, (r) => regionName(r, ids), (r) => r.centroid, ref);
}

/** A sketch's regions as the kernel listed them, with the ids its pieces name. */
export interface RegionList {
  regions: readonly SketchRegion[];
  ids: CurveIds;
}

/**
 * The region `ref` names in a sketch just edited (`now`), by `findRegion`'s
 * rule but never one that was another region of the sketch before the edit
 * (bug-reports #61 L4-2): of two overlapping circles, a curve drawn across
 * the crescent extruded takes that crescent away, and the only loop of its
 * two circles left is the other crescent, the first one's loop turned over.
 * `was` answers with the sketch's regions when `ref` was last its region
 * (undefined when that isn't known, and then `findRegion`'s answer stands);
 * it is asked only when the region found isn't where `ref` was. Found is
 * another region when
 * - its loop is `ref`'s turned over, and a region with that loop was there
 *   beside `ref`'s already, or the loop is of whole circles alone (which
 *   nothing turns over: inside one stays inside it); or
 * - it has `ref`'s very name, fewer regions have it now than had it, and of
 *   those that had it the one nearest to it was not `ref`'s.
 * Then only a region found by its shape (`redrawn`) will do.
 *
 * One found by its shape must be that shape: `ref`'s own area too, not its
 * centroid alone (bug-reports #75 M2-1). Two lines drawn evenly across a
 * plate cut it up, and its middle strip has the plate's centroid and two of
 * its sides.
 */
export async function regionAfter(now: RegionList, ref: RegionRef, was: () => Promise<RegionList | undefined>): Promise<SketchRegion | undefined> {
  const found = findRegion(now.regions, now.ids, ref);
  if (found === undefined) return undefined;
  const looped = (list: RegionList, same: typeof sameLoop) => list.regions.filter((r) => same(regionName(r, list.ids) ?? [], ref.outer));
  const nearest = (list: readonly SketchRegion[], to: readonly [number, number]) => list.reduce((a, b) => (apart(b.centroid, to) < apart(a.centroid, to) ? b : a));
  const byShape = async () => {
    const shaped = redrawn(now.regions, (r) => regionName(r, now.ids), (r) => r.centroid, ref);
    const old = shaped && (await was());
    const mine = old ? looped(old, sameLoop) : [];
    return shaped === undefined || mine.length === 0 || sameArea(shaped, nearest(mine, ref.centroid)) ? shaped : undefined;
  };
  const name = regionName(found, now.ids)!;
  const turned = !sameLoop(name, ref.outer);
  if (turned && !mirroredLoop(name, ref.outer)) return byShape();
  if (apart(found.centroid, ref.centroid) <= REDRAWN_CENTROID) return found;
  if (turned && ref.outer.every((p) => now.ids.circle.includes(p.curve))) return byShape();
  const old = await was();
  if (old === undefined) return found;
  const had = looped(old, sameLoop);
  if (had.length === 0) return found;
  const another = turned
    ? looped(old, mirroredLoop).length > 0
    : looped(now, sameLoop).length < had.length && nearest(had, found.centroid) !== nearest(had, ref.centroid);
  return another ? byShape() : found;
}

/**
 * Region `ref` as it is among `regions` now (the kernel's answer for curves
 * `ids`): the curves round the one `findRegion` finds and its centroid
 * today (or those of `found`, when `regionAfter` found it already), to save
 * in `ref`'s place once the sketch is reshaped (timeline hunt
 * 2026-11-11: the centroid stayed where the region was picked, so a side
 * drawn again between the same corners of a dragged region was measured from
 * the wrong place; and a region found again by its shape kept its old
 * curves' names, so the next drag lost it). `ref` itself when it says
 * exactly that already; undefined when the region is not there.
 */
export function regionNow(regions: readonly SketchRegion[], ids: CurveIds, ref: RegionRef, found: SketchRegion | undefined = findRegion(regions, ids, ref)): RegionRef | undefined {
  const outer = found && regionName(found, ids);
  if (!found || !outer) return undefined;
  const same = outer.length === ref.outer.length && outer.every((p, k) => samePiece(p, ref.outer[k])) && found.centroid[0] === ref.centroid[0] && found.centroid[1] === ref.centroid[1];
  return same ? ref : { outer, centroid: [found.centroid[0], found.centroid[1]] };
}

/** A region's profile as an extrude's outline: what make_extrude takes, with its holes' pieces kept for the side faces' names. */
export const regionOutline = (region: SketchRegion): Outline => ({ ...region.profile, holePieces: region.holePieces });

/** The ids of the curves a sketch's regions are found from (construction curves and projected edges that join none left out: `profileCurves`), by kind in the kernel's order. */
export function regionCurveIds(content: Pick<Sketch, "points" | "curves" | "projected">): CurveIds {
  const curves = profileCurves(content);
  return {
    line: curves.filter((c) => c.kind === "line").map((c) => c.id),
    arc: curves.filter((c) => c.kind === "arc").map((c) => c.id),
    circle: curves.filter((c) => c.kind === "circle").map((c) => c.id),
  };
}

/** How the kernel starts the words of a region it can't extrude (kernel #143: then the reason, naming the curves). */
export const REFUSED_PREFIX = "this region can't be extruded: ";

/** A refused region's reason without the kernel's opening words, for words that say "can't be extruded" themselves; other words as they are. */
export const refusalReason = (why: string): string => (why.startsWith(REFUSED_PREFIX) ? why.slice(REFUSED_PREFIX.length) : why);

/** Every region of a sketch's points and curves, from the kernel, with the ids its pieces name (`ids`). A curve the kernel refuses outright is its error. */
export async function sketchRegions(kernel: KernelCalls, content: Pick<Sketch, "points" | "curves" | "projected">): Promise<SketchRegions & { ids: CurveIds }> {
  const c = curvesOf(content.points, profileCurves(content));
  return { ...(await kernel.call("sketch_regions", c.lines, c.circles, c.arcs)), ids: regionCurveIds(content) };
}
