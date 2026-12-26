// Print check (H1, Ben 2026-11-05): what would go wrong printing the bodies
// as modelled (Z up, the lowest point on the plate), found on the display
// meshes the view already has, so it updates on every change, offline, with
// no slicing and nothing from the kernel. Four findings, each per triangle
// of the joined mesh (scene.ts `joinBodies`' order) so the view can paint
// them:
//
// - Needs supports: faces leaning out further than the overhang angle from
//   upright (the engine's 45°: overhang.ts), not on the plate and not
//   resting on a body under them, that no bridge holds up.
// - Too thin: walls narrower than the engine prints (`leastWall`, about
//   0.65 mm: a loop has two sides, not one 0.42 mm line), or flat skins
//   thinner than one layer. A wall whose two sides are t apart along its
//   normal n has a strip t / |n_xy| wide in each layer and is t / |n_z|
//   tall, so it is lost when t < w·|n_xy| (the strip is narrower than the
//   least wall, the engine leaves it out) or t < h·|n_z| (it falls between
//   layers).
// - Bridge may sag: a flat underside (within 5° of level) held up at both
//   ends, but further than 10 mm from end to end. A shorter bridge prints
//   without supports, so it is not marked.
// - Weakest spot (an estimate): the narrowest neck along the build
//   direction, a layer whose cross-section is at most half of the biggest
//   below it and of the biggest above it. Layers bond less well than the
//   plastic along them, so a push on the part above splits it there first.
//
// Every test of "is there material here" is a point-in-solid test against
// the bodies' meshes (a ray's crossings, odd inside), so bodies not yet
// combined count together: a plate resting on a column rests on it.

import { leansPast } from "./overhang.ts";
import { Solid, type CheckMesh, type Point } from "./solid.ts";

export { Solid, type CheckMesh, type Point };

/** What the check judges against: the printer and the plastic. */
export interface PrintRules {
  /** Degrees a wall may lean out from upright and print without supports. */
  overhangAngle: number;
  /** The outer wall's line width (mm); the least wall is worked from it (`leastWall`). */
  lineWidth: number;
  /** One layer's height (mm). */
  layerHeight: number;
  /** The longest bridge (mm) that prints without sagging. */
  bridgeLimit: number;
  /** A section this many times the biggest above it, or less, is a weak spot. */
  weakRatio: number;
}

/**
 * A P1S with a 0.4 mm nozzle (Standard or High Flow: both lay 0.42 mm outer walls) and PLA, as the slicing engine's
 * defaults: 45° overhangs, 0.42 mm outer walls, 0.2 mm layers. 10 mm bridges: Bambu's PLA prints them level with its
 * bridge settings; past that they droop more with every millimetre.
 */
export const P1S_RULES: PrintRules = { overhangAngle: 45, lineWidth: 0.42, layerHeight: 0.2, bridgeLimit: 10, weakRatio: 0.5 };

/** Layers thicker than this (mm) don't make a thinner wall printable. */
const THICKEST = 0.2;

/**
 * The thinnest wall (mm) that prints on every layer (bug-reports #39: 0.5 mm walls, wider than one line, were left out of
 * the print with "nothing to fix"): 0.646 mm for the P1S's 0.42 mm line at 0.2 mm layers, 0.657 mm at 0.12. The two
 * numbers are chosen to agree with the walls SliceLab prints.
 */
export function leastWall(r: Pick<PrintRules, "lineWidth" | "layerHeight">): number {
  return 1.6 * r.lineWidth - 0.12876 * Math.min(r.layerHeight, THICKEST);
}

/** How close to the lowest point (mm) a triangle counts as lying on the plate: overhang.ts's ON_PLATE_MM. */
const ON_PLATE_MM = 0.01;
/** How far (mm) under a face material counts as holding it up, and over it as the part above. */
export const TOUCH_MM = 0.05;
/** How far from level (degrees) an underside may lean and still be bridged. */
export const BRIDGE_TILT = 5;
/** The step (mm) a bridge is walked in to find its ends: half a line. */
export const BRIDGE_STEP = 0.2;
/** How closely (mm) a bridge's end is found within that step. */
const END_MM = 1e-4;
/** Directions a bridge is tried in, spread over a half turn. */
export const BRIDGE_DIRECTIONS = 12;
/** Triangles past this many (all bodies) are not checked, so the view never stalls (about a second and a half at this many); a part's mesh is usually a few thousand. */
export const MAX_TRIANGLES = 50_000;

/** The weakest spot: the layer's height, its section's area and the biggest above (mm²), the section's centre and outline. */
export interface WeakSpot {
  z: number;
  area: number;
  above: number;
  centre: Point;
  outline: [Point, Point][];
}

export interface PrintCheck {
  /** Triangles of the joined mesh in each finding, in order. */
  supports: number[];
  thin: number[];
  sag: number[];
  /** Their areas (mm²). */
  supportsArea: number;
  thinArea: number;
  sagArea: number;
  /** The longest bridge found that may sag (mm), 0 for none. */
  longestBridge: number;
  /** The thinnest wall found that is too thin (mm), null for none. */
  thinnest: number | null;
  weakest: WeakSpot | null;
  /** True when there were too many triangles to check (nothing is marked). */
  skipped: boolean;
}

const EMPTY: PrintCheck = { supports: [], thin: [], sag: [], supportsArea: 0, thinArea: 0, sagArea: 0, longestBridge: 0, thinnest: null, weakest: null, skipped: false };

/** Rules that are all numbers in range, else null (never a check on nonsense). */
export function rulesProblem(r: PrintRules): string | null {
  if (!(r.overhangAngle >= 0 && r.overhangAngle <= 90)) return "the overhang angle is not between 0° and 90°";
  if (!(r.lineWidth > 0 && r.lineWidth < 10)) return "the line width is not between 0 and 10 mm";
  if (!(r.layerHeight > 0 && r.layerHeight < 10)) return "the layer height is not between 0 and 10 mm";
  if (!(r.bridgeLimit > 0 && r.bridgeLimit < 1000)) return "the bridge limit is not between 0 and 1000 mm";
  if (!(r.weakRatio > 0 && r.weakRatio <= 1)) return "the weak-spot ratio is not between 0 and 1";
  return null;
}

// --------------------------------------------------------------- helpers

const insideAny = (solids: readonly Solid[], p: Point) => solids.some((s) => s.inside(p));

// ---------------------------------------------------------------- the check

/**
 * The print check of these bodies' display meshes (in the order scene.ts joins them, so triangle indices are the
 * joined mesh's). Never throws: corners that are not numbers, triangles with no area and bad rules mark nothing.
 */
export function printCheck(meshes: readonly CheckMesh[], rules: PrintRules = P1S_RULES): PrintCheck {
  if (rulesProblem(rules) !== null) return { ...EMPTY };
  const total = meshes.reduce((n, m) => n + Math.floor(m.indices.length / 3), 0);
  if (total > MAX_TRIANGLES) return { ...EMPTY, skipped: true };
  const solids = meshes.map((m) => new Solid(m));
  let floor = Infinity;
  for (const s of solids) for (let i = 2; i < s.tri.length; i += 3) if (Number.isFinite(s.tri[i]) && s.tri[i] < floor) floor = s.tri[i];
  if (!Number.isFinite(floor)) return { ...EMPTY };
  const out: PrintCheck = { ...EMPTY, supports: [], thin: [], sag: [] };
  const level = Math.cos((BRIDGE_TILT * Math.PI) / 180);
  const least = leastWall(rules);
  let offset = 0;
  solids.forEach((solid) => {
    for (let t = 0; t < solid.count; t++) {
      const { n, area } = solid.normal(t);
      if (area === 0) continue;
      const corners = [solid.corner(t, 0), solid.corner(t, 1), solid.corner(t, 2)];
      if (!corners.flat().every(Number.isFinite)) continue;
      const centre: Point = [0, 1, 2].map((a) => (corners[0][a] + corners[1][a] + corners[2][a]) / 3) as Point;
      // Too thin: from the middle of the face straight in, to where the solid ends.
      const thickness = wallThickness(solid, t, centre, n);
      const nxy = Math.hypot(n[0], n[1]);
      if (thickness !== null && (thickness < least * nxy || thickness < rules.layerHeight * Math.abs(n[2]))) {
        out.thin.push(offset + t);
        out.thinArea += area;
        out.thinnest = out.thinnest === null ? thickness : Math.min(out.thinnest, thickness);
      }
      // Overhangs: leaning out past the angle, off the plate.
      if (!leansPast(n[2], corners.flat(), rules.overhangAngle)) continue;
      if (Math.max(corners[0][2], corners[1][2], corners[2][2]) - floor <= ON_PLATE_MM) continue;
      const samples = -n[2] >= level ? [centre, ...corners.map((c) => [0, 1, 2].map((a) => (c[a] + centre[a]) / 2) as Point)] : [centre];
      let worst: "fine" | "sag" | "supports" = "fine";
      let span = 0;
      for (const p of samples) {
        const verdict = -n[2] >= level ? bridged(solids, p, n, rules) : restsOn(solids, p) ? { kind: "fine" as const, span: 0 } : { kind: "supports" as const, span: 0 };
        if (verdict.kind === "supports") {
          worst = "supports";
          break;
        }
        if (verdict.kind === "sag") {
          worst = "sag";
          span = Math.max(span, verdict.span);
        }
      }
      if (worst === "fine") continue;
      // The part of the triangle that hangs (not resting on a body under it), for its area: a plate's underside over a
      // column is one face, the column's top under part of it.
      const hanging = area * hangingShare(solids, corners);
      if (worst === "supports") {
        out.supports.push(offset + t);
        out.supportsArea += hanging;
      } else {
        out.sag.push(offset + t);
        out.sagArea += hanging;
        out.longestBridge = Math.max(out.longestBridge, span);
      }
    }
    offset += solid.count;
  });
  out.weakest = weakestSpot(solids, floor, rules);
  return out;
}

/** How finely (mm) a hanging triangle is sampled for the share of it that rests on a body under it, and at most how many pieces a side. */
export const SHARE_SPACING = 0.5;
export const SHARE_MAX_SPLIT = 64;

/**
 * The share of a triangle with nothing under it: the triangle cut into n × n equal triangles (n from its longest side
 * and SHARE_SPACING, at most SHARE_MAX_SPLIT), each judged at its centroid. A first look at 4 × 4 that finds every
 * piece hanging answers 1 (a body under less than a sixteenth of it can be missed: the area then errs high).
 */
export function hangingShare(solids: readonly Solid[], c: Point[]): number {
  const longest = Math.max(...[0, 1, 2].map((k) => Math.hypot(...([0, 1, 2].map((a) => c[(k + 1) % 3][a] - c[k][a]) as Point))));
  const share = (n: number) => {
    let free = 0;
    const at = (u: number, v: number): Point => [0, 1, 2].map((a) => c[0][a] + u * (c[1][a] - c[0][a]) + v * (c[2][a] - c[0][a])) as Point;
    for (let i = 0; i < n; i++)
      for (let j = 0; i + j < n; j++) {
        if (!restsOn(solids, at((i + 1 / 3) / n, (j + 1 / 3) / n))) free++; // the piece pointing one way
        if (i + j < n - 1 && !restsOn(solids, at((i + 2 / 3) / n, (j + 2 / 3) / n))) free++; // and the other
      }
    return free / (n * n);
  };
  // A first look at 4 × 4 pieces: all hanging (the usual case, nothing under the face) needs no finer look.
  const n = Math.max(1, Math.min(SHARE_MAX_SPLIT, Math.ceil(longest / SHARE_SPACING)));
  const rough = share(Math.min(n, 4));
  return rough === 1 || n <= 4 ? rough : share(n);
}

/**
 * How much of a triangle (nine numbers) has nothing under it, for the supports hint (overhang.ts's `overhangArea`), of
 * bodies each its own mesh: a post standing on a plate it isn't combined with rests on it (bug-reports #39). Null when
 * there are more than MAX_TRIANGLES to look through.
 */
export function restingShare(bodies: readonly (readonly (readonly number[])[])[]): ((c: readonly number[]) => number) | null {
  if (bodies.reduce((n, b) => n + b.length, 0) > MAX_TRIANGLES) return null;
  const solids = bodies.map((b) => {
    const positions = b.flat();
    return new Solid({ positions, indices: Array.from({ length: positions.length / 3 }, (_, i) => i) });
  });
  return (c) => hangingShare(solids, [0, 3, 6].map((i) => [c[i], c[i + 1], c[i + 2]] as Point));
}

/** Material just under `p` (TOUCH_MM down), in any body: the face rests on it. */
function restsOn(solids: readonly Solid[], p: Point): boolean {
  return insideAny(solids, [p[0], p[1], p[2] - TOUCH_MM]);
}

/**
 * The wall's thickness at `centre` of triangle `t`, measured straight in (against the outward normal) to where the
 * solid ends: the first triangle the ray meets that faces along it. Null where it meets none (a mesh that is not
 * closed), or meets one facing back (not a solid there).
 */
export function wallThickness(solid: Solid, t: number, centre: Point, n: Point): number | null {
  const d: Point = [-n[0], -n[1], -n[2]];
  const hit = solid.first(centre, d, t);
  if (!Number.isFinite(hit.t) || hit.tri < 0) return null;
  const m = solid.normal(hit.tri).n;
  if (!(m[0] * d[0] + m[1] * d[1] + m[2] * d[2] > 0)) return null;
  return hit.t;
}

/**
 * Whether a flat underside at `p` (outward normal `n`, within BRIDGE_TILT of straight down) is held up: resting on
 * material, bridged between two ends no more than the limit apart ("fine"), bridged further ("sag", with the span),
 * or not held at both ends in any direction within three times the limit ("supports"). Each direction is walked
 * both ways along the face's own plane in BRIDGE_STEP steps: an end is where material appears under the walk (found to
 * END_MM); the walk is free (no end) where the part is no longer over it. A span just over the limit is measured again
 * along the directions beside its own, since one tried up to half a gap off straight across reads long: a 10 mm bridge
 * is within a 10 mm limit (bug-reports #39).
 */
function bridged(solids: readonly Solid[], p: Point, n: Point, rules: PrintRules): { kind: "fine" | "sag" | "supports"; span: number } {
  if (restsOn(solids, p)) return { kind: "fine", span: 0 };
  const reach = 3 * rules.bridgeLimit;
  let best = Infinity;
  let along = 0;
  /** The span through `p` at angle `a`, when shorter than `most`; Infinity for longer or for an end not held. */
  const spanAt = (a: number, most: number): number => {
    // Along the face's plane: horizontal direction (cos a, sin a), z rising as the plane does.
    const dz = -(n[0] * Math.cos(a) + n[1] * Math.sin(a)) / n[2];
    const dir: Point = [Math.cos(a), Math.sin(a), dz];
    // Only a span shorter than the best so far matters, so walk no further than that.
    const there = walk(solids, p, dir, Math.min(reach, most));
    if (there === null) return Infinity;
    const back = walk(solids, p, [-dir[0], -dir[1], -dir[2]], Math.min(reach, most) - there);
    return back === null ? Infinity : there + back;
  };
  const limit = rules.bridgeLimit + 2 * END_MM;
  const gap = Math.PI / BRIDGE_DIRECTIONS;
  for (let k = 0; k < BRIDGE_DIRECTIONS; k++) {
    const a = gap * k + 0.0123;
    const span = spanAt(a, best);
    if (span < best) [best, along] = [span, a];
    if (best <= limit) break; // bridged: no need for a shorter way
  }
  if (!Number.isFinite(best)) return { kind: "supports", span: 0 };
  // Between two straight ends d apart, a line ε off straight across is d / cos ε long, and ε is at most half a gap: only a
  // span no longer than that over the limit can come within it. Narrowed by thirds round the best direction.
  if (best * Math.cos(gap / 2) <= limit) {
    let [lo, hi] = [along - gap / 2, along + gap / 2];
    for (let i = 0; i < 20 && best > limit; i++) {
      const [a, b] = [lo + (hi - lo) / 3, hi - (hi - lo) / 3];
      const [atA, atB] = [spanAt(a, 2 * best), spanAt(b, 2 * best)];
      best = Math.min(best, atA, atB);
      if (atA < atB) hi = b;
      else lo = a;
    }
  }
  return best > limit ? { kind: "sag", span: best } : { kind: "fine", span: best };
}

/** How far (horizontally, mm) from `p` along `dir` material first appears under the face, or null when the part ends first or it is further than `reach`. */
function walk(solids: readonly Solid[], p: Point, dir: Point, reach: number): number | null {
  for (let from = 0; from < reach; from += BRIDGE_STEP) {
    const s = Math.min(from + BRIDGE_STEP, reach); // the last step ends at the reach, so an end just within it is found
    const q: Point = [p[0] + s * dir[0], p[1] + s * dir[1], p[2] + s * dir[2]];
    if (restsOn(solids, q)) {
      // Where the material starts, within the last step: halved until END_MM apart.
      let [free, held] = [from, s];
      while (held - free > END_MM) {
        const m = (free + held) / 2;
        if (restsOn(solids, [p[0] + m * dir[0], p[1] + m * dir[1], p[2] + m * dir[2]])) held = m;
        else free = m;
      }
      return held;
    }
    if (!insideAny(solids, [q[0], q[1], q[2] + TOUCH_MM])) return null;
  }
  return null;
}

// ---------------------------------------------------------------- sections

/**
 * Each body's cross-section at height z as directed segments, the part on the left of each as you walk it (the
 * outline anticlockwise seen from above, holes clockwise), so the shoelace sum is the area. A triangle crossing z
 * gives the segment between its two crossing points, directed along ẑ × n.
 */
export function sectionSegments(solid: Solid, z: number, only?: readonly number[]): [Point, Point][] {
  const out: [Point, Point][] = [];
  const count = only?.length ?? solid.count;
  for (let i = 0; i < count; i++) {
    const t = only ? only[i] : i;
    const c = [solid.corner(t, 0), solid.corner(t, 1), solid.corner(t, 2)];
    const cut: Point[] = [];
    for (let k = 0; k < 3; k++) {
      const a = c[k];
      const b = c[(k + 1) % 3];
      if (a[2] > z !== b[2] > z) {
        const f = (z - a[2]) / (b[2] - a[2]);
        cut.push([a[0] + f * (b[0] - a[0]), a[1] + f * (b[1] - a[1]), z]);
      }
    }
    if (cut.length !== 2) continue;
    const { n } = solid.normal(t);
    const [p, q] = cut;
    // Walking along ẑ × n = (−n_y, n_x) keeps the solid (behind n) on the left.
    if ((q[0] - p[0]) * -n[1] + (q[1] - p[1]) * n[0] >= 0) out.push([p, q]);
    else out.push([q, p]);
  }
  return out;
}

/** The area left of directed segments (shoelace), and their centroid. */
export function shoelace(segments: readonly [Point, Point][]): { area: number; centre: [number, number] } {
  let twice = 0;
  let cx = 0;
  let cy = 0;
  for (const [p, q] of segments) {
    const cross = p[0] * q[1] - q[0] * p[1];
    twice += cross;
    cx += (p[0] + q[0]) * cross;
    cy += (p[1] + q[1]) * cross;
  }
  const area = twice / 2;
  return { area, centre: area === 0 ? [0, 0] : [cx / (6 * area), cy / (6 * area)] };
}

/** How many segment pairs the union has tried to cut, counted so a test can see it skips the pairs far apart. */
export const unionWork = { pairs: 0 };

/**
 * The union of the bodies' sections at z: each body's segments, split where another body's cross them, kept where
 * their middle is not inside another body. Bodies not yet combined that overlap are counted once.
 */
function unionSection(solids: readonly Solid[], z: number, only?: readonly (readonly number[])[]): [Point, Point][] {
  const each = solids.map((s, i) => (s.box.lo[2] <= z && s.box.hi[2] >= z ? sectionSegments(s, z, only?.[i]) : []));
  const live = each.map((segs, i) => (segs.length > 0 ? i : -1)).filter((i) => i >= 0);
  if (live.length <= 1) return live.length === 1 ? each[live[0]] : [];
  // Each segment's box and each body's section box, so a segment skips the bodies and segments it cannot cut (a
  // piece of a big scene would otherwise try every segment of every other body: seconds a layer stack).
  const boxes = each.map((segs) => segs.map(([p, q]) => segmentBox(p, q)));
  const whole = boxes.map((bs) => {
    const b: Box2 = [Infinity, Infinity, -Infinity, -Infinity];
    for (const c of bs) [b[0], b[1], b[2], b[3]] = [Math.min(b[0], c[0]), Math.min(b[1], c[1]), Math.max(b[2], c[2]), Math.max(b[3], c[3])];
    return b;
  });
  const out: [Point, Point][] = [];
  for (const i of live)
    for (let n = 0; n < each[i].length; n++) {
      const [p, q] = each[i][n];
      const a = boxes[i][n];
      const cuts = [0, 1];
      for (const j of live) if (j !== i && !apart(a, whole[j])) {
        const segs = each[j];
        for (let m = 0; m < segs.length; m++)
          if (!apart(a, boxes[j][m])) {
            unionWork.pairs++;
            cuts.push(...crossAt(p, q, segs[m][0], segs[m][1]));
          }
      }
      cuts.sort((a, b) => a - b);
      for (let k = 0; k + 1 < cuts.length; k++) {
        const [f0, f1] = [cuts[k], cuts[k + 1]];
        if (f1 - f0 < 1e-12) continue;
        const at = (f: number): Point => [p[0] + f * (q[0] - p[0]), p[1] + f * (q[1] - p[1]), z];
        // The piece is on the union's outline when just outside it (right of it) is in no other body, and is the
        // first body's copy when bodies share it (just inside it is in no body before this one).
        const mid = at((f0 + f1) / 2);
        const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
        const right: Point = [((q[1] - p[1]) / len) * NUDGE, (-(q[0] - p[0]) / len) * NUDGE, 0];
        const outside: Point = [mid[0] + right[0], mid[1] + right[1], z];
        const within: Point = [mid[0] - right[0], mid[1] - right[1], z];
        // A point beyond a body's (widened) section box is not in it at this height, so its ray is not cast.
        if (live.some((j) => j !== i && inBox(whole[j], outside) && solids[j].inside(outside))) continue;
        if (live.some((j) => j < i && inBox(whole[j], within) && solids[j].inside(within))) continue;
        out.push([at(f0), at(f1)]);
      }
    }
  return out;
}

/** The area (mm²) of the bodies' cross-section at height z, overlapping bodies counted once. */
export function sectionArea(meshes: readonly CheckMesh[], z: number): number {
  return shoelace(unionSection(meshes.map((m) => new Solid(m)), z)).area;
}

/** A segment's box in the plane, [lo x, lo y, hi x, hi y], widened by more than `crossAt` can ever reach past it. */
type Box2 = [number, number, number, number];

/**
 * Widened by 1e-6 mm and a thousandth of the segment's own span: a cut `crossAt` finds lies on both segments up to
 * rounding (far below that) or, along one line, within 1e-9 mm of it, so skipping the segments whose boxes are apart
 * changes no cut.
 */
function segmentBox(p: Point, q: Point): Box2 {
  const pad = 1e-6 + 1e-3 * (Math.abs(q[0] - p[0]) + Math.abs(q[1] - p[1]));
  return [Math.min(p[0], q[0]) - pad, Math.min(p[1], q[1]) - pad, Math.max(p[0], q[0]) + pad, Math.max(p[1], q[1]) + pad];
}

/** Whether a point is in (or on) a box. */
const inBox = (b: Box2, o: Point) => o[0] >= b[0] && o[0] <= b[2] && o[1] >= b[1] && o[1] <= b[3];

/** Whether two boxes are apart (not touching). */
const apart = (a: Box2, b: Box2) => a[0] > b[2] || b[0] > a[2] || a[1] > b[3] || b[1] > a[3];

/** How far (mm) beside a section's piece the union looks for other bodies. */
const NUDGE = 1e-6;

/**
 * Where segment rs cuts segment pq, as fractions along pq strictly between its ends: where they cross, or, lying
 * along one line, where r and s fall on pq (so a shared stretch of outline becomes a piece of its own).
 */
function crossAt(p: Point, q: Point, r: Point, s: Point): number[] {
  const d = [q[0] - p[0], q[1] - p[1]];
  const e = [s[0] - r[0], s[1] - r[1]];
  const dd = d[0] * d[0] + d[1] * d[1];
  const w = [r[0] - p[0], r[1] - p[1]];
  const den = d[0] * e[1] - d[1] * e[0];
  const inside = (f: number) => f > 1e-12 && f < 1 - 1e-12;
  if (Math.abs(den) <= 1e-12 * dd) {
    if (Math.abs(w[0] * d[1] - w[1] * d[0]) > 1e-9 * Math.sqrt(dd)) return []; // parallel, apart
    const fr = (w[0] * d[0] + w[1] * d[1]) / dd;
    const fs = ((s[0] - p[0]) * d[0] + (s[1] - p[1]) * d[1]) / dd;
    return [fr, fs].filter(inside);
  }
  const f = (w[0] * e[1] - w[1] * e[0]) / den;
  const g = (w[0] * d[1] - w[1] * d[0]) / den;
  return inside(f) && g >= 0 && g <= 1 ? [f] : [];
}

/**
 * The weakest spot: at the middle of each layer (as the printer lays them from the plate up), the section's area;
 * a layer is a neck when its area is at most `weakRatio` times the smaller of the biggest section below it and the
 * biggest above it (more part on both sides, a narrow joint between), and the weakest is the neck where that ratio is
 * least (the lowest of equals). Null when there is no neck: a cone, a sphere, a rod lying down and a stem standing
 * on the plate have none (their narrowest layer is at an end, and a first layer's grip is not a neck).
 */
function weakestSpot(solids: readonly Solid[], floor: number, rules: PrintRules): WeakSpot | null {
  const top = Math.max(...solids.map((s) => (s.count > 0 ? s.box.hi[2] : -Infinity)));
  if (!(top > floor)) return null;
  const count = Math.min(5000, Math.floor((top - floor) / rules.layerHeight));
  // Each triangle listed under the layers its heights span, so a layer looks only at the triangles it can cut.
  const buckets = solids.map((s) => {
    const b: number[][] = Array.from({ length: count }, () => []);
    for (let t = 0; t < s.count; t++) {
      const zs = [s.tri[9 * t + 2], s.tri[9 * t + 5], s.tri[9 * t + 8]];
      const k0 = Math.max(0, Math.ceil((Math.min(...zs) - floor) / rules.layerHeight - 0.5));
      const k1 = Math.min(count - 1, Math.floor((Math.max(...zs) - floor) / rules.layerHeight - 0.5));
      for (let k = k0; k <= k1; k++) b[k].push(t);
    }
    return b;
  });
  const layers: { z: number; area: number; segments: [Point, Point][] }[] = [];
  for (let k = 0; k < count; k++) {
    const z = floor + (k + 0.5) * rules.layerHeight;
    const segments = unionSection(solids, z, buckets.map((b) => b[k]));
    layers.push({ z, area: shoelace(segments).area, segments });
  }
  const above: number[] = new Array(layers.length).fill(0);
  for (let k = layers.length - 2; k >= 0; k--) above[k] = Math.max(above[k + 1], layers[k + 1].area);
  let below = 0;
  let best: { k: number; ratio: number; above: number } | null = null;
  for (let k = 0; k < layers.length; k++) {
    const a = layers[k].area;
    const carried = Math.min(below, above[k]);
    if (a > 1e-9 && carried > 0) {
      const ratio = a / carried;
      if (ratio <= rules.weakRatio && (best === null || ratio < best.ratio - 1e-9)) best = { k, ratio, above: above[k] };
    }
    below = Math.max(below, a);
  }
  if (best === null) return null;
  const layer = layers[best.k];
  const { centre } = shoelace(layer.segments);
  return { z: layer.z, area: layer.area, above: best.above, centre: [centre[0], centre[1], layer.z], outline: layer.segments };
}
