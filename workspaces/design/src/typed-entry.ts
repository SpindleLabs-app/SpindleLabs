// Typed sizes while drawing (sketch feel SF4): once a line has its start
// or a rectangle its first corner, boxes follow the pointer with the size
// it would draw. The arcs too: a 3-point arc's end and a tangent arc's end
// by length and angle from their start, a centre arc's start by radius
// and angle from its centre, and its end by how far round it goes (the
// arc angle; the pointer picks which way), and a circle by its diameter
// from its centre (the pointer only shows where). A 3-point arc's third click,
// a point the arc passes through, has no boxes. Typing a number in one locks that size (a padlock shows),
// and the mouse then only chooses what is left: with a line's length
// locked the pointer picks the direction, with its angle locked too
// nothing is left and the end is fixed. Tab goes to the next box, Enter
// places the point as a click would. The workspace runs the boxes
// (typed-boxes.ts); this file is the maths, as pure functions.
//
// Locked values are exact intent: the end they give is never rounded to
// the pointer's pixel or snapped, so a typed 10 mm line is 10 mm to
// within one rounding of its coordinates, not to within a pixel.

import { commaWords, readDecimalText, type SketchXY } from "@fission/core";
import type { DesignDocument } from "./document.ts";
import type { CentreArcTool, SketchTool } from "./sketch-tool.ts";
import { sweep } from "./centre-arc.ts";
import { isConstraintTool } from "./constraint-tool.ts";
import { isShapeTool, MAX_SIDES, shapeAim, shapeAnchor, shapeFields, shapeLive, shapeWithLocks } from "./sketch-shapes.ts";

/** The boxes a tool shows: a line's length and angle, a rectangle's width and height, a centre arc's radius and angle, then its arc angle (`sweep`), a circle's diameter, a polygon's number of sides (sketch-shapes.ts). */
export type TypedField = "length" | "angle" | "width" | "height" | "radius" | "sweep" | "diameter" | "sides" | "across" | "up";

/** The values typed and accepted so far, each locking its size; absent ones follow the pointer. */
export type Locks = Partial<Record<TypedField, number>>;

/**
 * The kernel's smallest piece and largest size (kernel.json:
 * MIN_FEATURE = 1e-3 mm, MAX_SIZE = 1e6 mm): a typed length outside them
 * would only be refused later by the outline check, so the box says so
 * at once.
 */
export const MIN_TYPED = 1e-3;
export const MAX_TYPED = 1e6;

/** What a box's text means: a number, or why not. */
export type Reading = { value: number } | { error: string };

/** A plain decimal: digits with at most one point, an optional sign; no exponent, no hex, no "Infinity". */
export const DECIMAL = /^[+-]?(\d+\.?\d*|\.\d+)$/;

/** A length typed in a box: a decimal of mm ("12.5", "12.5 mm"), from MIN_TYPED to MAX_TYPED. */
export function readLength(text: string): Reading {
  const t = text.trim().replace(/\s*mm$/i, "");
  if (!DECIMAL.test(t)) return { error: `"${text.trim()}" isn't a length: type a number of mm, like 25 or 12.5.` };
  const value = Number(t);
  const refused = lengthRefused(value);
  return refused === null ? { value } : { error: refused };
}

/** Why a length of `value` mm is refused (not more than 0, under MIN_TYPED or over MAX_TYPED), or null: the one rule for a typed length and an AI's drawn sizes (commands.ts `drawingFor`). */
export function lengthRefused(value: number): string | null {
  if (!(value > 0)) return "A length must be more than 0 mm.";
  if (value < MIN_TYPED) return `A length must be at least ${MIN_TYPED} mm, the smallest piece the modeller keeps.`;
  if (value > MAX_TYPED) return `A length can be at most ${MAX_TYPED} mm (1 km), the largest size the modeller works at.`;
  return null;
}

/**
 * The number of degrees in an angle box's text ("30", "-45", "30°", "30 deg"): a plain decimal, or one with a decimal
 * comma ("22,5"), as the length boxes read it (core `readDecimalText`; app-wide hunt 2026-12-22, A1-4: "22,5" was refused
 * here while the length box beside it took "12,5"). "comma" for a comma that could separate thousands ("1,000"); null
 * for anything else. An exponent stays refused, as before.
 */
function degreesOf(text: string): number | "comma" | null {
  const t = text.trim().replace(/\s*(°|deg)$/i, "");
  if (DECIMAL.test(t)) return Number(t);
  if (!t.includes(",")) return null;
  const read = readDecimalText(t);
  return "value" in read ? read.value : read.why === "comma" ? "comma" : null;
}

/**
 * An angle typed in a box, in degrees counter-clockwise from the sketch's
 * x axis ("30", "-45", "30°", "30 deg"), turned into [0, 360). Any finite
 * decimal is an angle; only its remainder matters. One too big to be a
 * number is refused.
 */
export function readAngle(text: string): Reading {
  const deg = degreesOf(text);
  if (deg === "comma") return { error: commaWords(text) };
  if (deg === null) return { error: `"${text.trim()}" isn't an angle: type degrees from the x axis, like 30 or -45.` };
  // 309 digits or more read as Infinity, whose remainder is NaN (security re-check N2).
  if (!Number.isFinite(deg)) return { error: "That number is too big for an angle: type degrees from the x axis, like 30 or -45." };
  return { value: turnDegrees(deg) };
}

/**
 * How far round a centre arc goes, typed in degrees ("90", "270°"): more
 * than 0 and less than 360, since an arc can't be a whole turn (that is a
 * circle). No sign: the pointer picks which way round.
 */
export function readSweep(text: string): Reading {
  const value = degreesOf(text);
  if (value === "comma") return { error: commaWords(text) };
  if (value === null) return { error: `"${text.trim()}" isn't an angle: type how far round the arc goes in degrees, like 90 or 270.` };
  if (value <= 0) return { error: "An arc must go round more than 0°: the pointer picks which way." };
  if (value >= 360) return { error: "An arc must go round less than 360°: a whole turn is a circle." };
  return { value };
}

/**
 * A circle's diameter typed in a box: a length (`readLength`) whose half,
 * the radius, is at least MIN_TYPED, the smallest radius a circle may have
 * (sketch-tool.ts SMALL_CIRCLE), so the box refuses a 0.0015 mm diameter at
 * once instead of the click failing later.
 */
export function readDiameter(text: string): Reading {
  const r = readLength(text);
  if ("error" in r) return r;
  if (r.value / 2 < MIN_TYPED) return { error: `A circle's diameter must be at least ${2 * MIN_TYPED} mm: its radius can't be under ${MIN_TYPED} mm, the smallest piece the modeller keeps.` };
  return r;
}

/** A polygon's number of sides typed in its box: a whole number from 3 to MAX_SIDES (sketch-shapes.ts). */
export function readSides(text: string): Reading {
  const t = text.trim();
  if (!/^\d+$/.test(t)) return { error: `"${t}" isn't a number of sides: type a whole number from 3 to ${MAX_SIDES}, like 6.` };
  const value = Number(t);
  if (value < 3 || value > MAX_SIDES) return { error: `A polygon has 3 to ${MAX_SIDES} sides, not ${t}.` };
  return { value };
}

/** Degrees into [0, 360): −90 is 270, 360 is 0, 405 is 45. */
export function turnDegrees(deg: number): number {
  const r = deg % 360;
  const d = r < 0 ? r + 360 : r;
  // −1e-17 % 360 + 360 rounds to 360 itself, and −0 stays −0: both are the angle 0.
  return d === 360 || d === 0 ? 0 : d;
}

/**
 * The unit direction at `deg` degrees from the x axis. The four quarter
 * turns are exact ((1, 0), (0, 1), (−1, 0), (0, −1)), never cos(π/2)'s
 * 6.1e-17, so a line typed at 90° is exactly upright and a square typed
 * side by side closes exactly on its first corner.
 */
export function direction(deg: number): SketchXY {
  const d = turnDegrees(deg);
  if (d === 0) return [1, 0];
  if (d === 90) return [0, 1];
  if (d === 180) return [-1, 0];
  if (d === 270) return [0, -1];
  const r = (d * Math.PI) / 180;
  return [Math.cos(r), Math.sin(r)];
}

/** The angle from a to b in degrees in [0, 360), as the angle box shows it; 0 when they are the same point. */
export function angleOf(a: SketchXY, b: SketchXY): number {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  if (dx === 0 && dy === 0) return 0;
  return turnDegrees((Math.atan2(dy, dx) * 180) / Math.PI);
}

/** The distance from a to b, √(dx² + dy²) (plain sqrt, as sketch-tool.ts's `distance`, not Math.hypot). */
export const lengthOf = (a: SketchXY, b: SketchXY): number => Math.sqrt((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2);

/**
 * Where a line from `start` ends with these locks and the pointer at `p`,
 * or null when the pointer gives no answer:
 * - nothing locked: the pointer;
 * - the length L: along the pointer's direction, start + (p − start)·L/|p − start|,
 *   null on the start itself (no direction). Each coordinate is worked as
 *   (dx·L)/|d|, the product first: for a pointer and length on a grid the
 *   product is exact and the one division rounds correctly, so a 3-4-5
 *   pointer with L = 3 gives (9/5, 12/5) to the nearest double, where
 *   (dx/|d|)·L and dx·(L/|d|) round twice and land an ulp off (1.7999999999999998);
 *   a pointer lined up with the start's row or column (snap.ts) gives an
 *   exactly level or upright line;
 * - the angle θ: the pointer's distance along θ, start + u·((p − start)·u),
 *   null when that is not ahead of the start;
 * - both: start + L·u, whatever the pointer (it may be null).
 */
export function lineEnd(start: SketchXY, p: SketchXY | null, locks: Locks): SketchXY | null {
  const L = locks.length, a = locks.angle;
  if (L !== undefined && a !== undefined) {
    const u = direction(a);
    return [start[0] + L * u[0], start[1] + L * u[1]];
  }
  if (!p) return null;
  const dx = p[0] - start[0], dy = p[1] - start[1];
  if (a !== undefined) {
    const u = direction(a);
    const t = dx * u[0] + dy * u[1];
    return t > 0 ? [start[0] + t * u[0], start[1] + t * u[1]] : null;
  }
  if (L === undefined) return p;
  const d = Math.sqrt(dx * dx + dy * dy);
  if (d === 0) return null;
  return [start[0] + (dx * L) / d, start[1] + (dy * L) / d];
}

/**
 * A rectangle's opposite corner from `corner` with these locks and the
 * pointer at `p`: a locked width W puts it at corner.x ± W, on the
 * pointer's side (right when level with the corner), and a locked height
 * the same along y; the pointer gives the rest. Null without a pointer
 * unless both are locked.
 */
export function rectangleCorner(corner: SketchXY, p: SketchXY | null, locks: Locks): SketchXY | null {
  const W = locks.width, H = locks.height;
  if (!p && (W === undefined || H === undefined)) return null;
  const side = (from: number, to: number | undefined) => (to === undefined || to >= from ? 1 : -1);
  const x = W === undefined ? p![0] : corner[0] + side(corner[0], p?.[0]) * W;
  const y = H === undefined ? p![1] : corner[1] + side(corner[1], p?.[1]) * H;
  return [x, y];
}

/** The boxes the tool shows now: a line's, a 3-point arc's (for its end) and a tangent arc's once they have a start, a rectangle's once it has a first corner, a centre arc's radius and angle once it has a centre and its arc angle once it has a start, a circle's diameter once it has a centre; none otherwise (a 3-point arc's third click has none). */
export function typedFields(tool: SketchTool): TypedField[] {
  if (isShapeTool(tool)) return shapeFields(tool);
  if ((tool.kind === "line" || tool.kind === "tangent") && tool.from !== null) return ["length", "angle"];
  if (tool.kind === "rectangle" && tool.corner !== null) return ["width", "height"];
  if (tool.kind === "arc" && tool.start !== null && tool.end === null) return ["length", "angle"];
  if (tool.kind === "centre" && tool.centre !== null) return tool.start === null ? ["radius", "angle"] : ["sweep"];
  if (tool.kind === "circle" && tool.centre !== null) return ["diameter"];
  // A dimension waiting for its value (47e): one box, a diameter's or a length's (a radius's for an arc).
  // From a body's corner, how far across and how far up; from its edge, the one distance (body-dimension.ts).
  if (isConstraintTool(tool) && tool.pending?.kind === "body") return tool.pending.across !== undefined && tool.pending.up !== undefined ? ["across", "up"] : ["length"];
  if (isConstraintTool(tool) && tool.pending) return [tool.pending.kind === "diameter" ? "diameter" : (tool.pendingField ?? "length")];
  return [];
}

/** Where a point id of the tool's sketch is, or null when it is gone (after an undo, say). */
function pointOf(doc: DesignDocument, sketch: string, id: string): SketchXY | null {
  const p = doc.sketches.find((s) => s.id === sketch)?.points.find((x) => x.id === id);
  return p ? [p.x, p.y] : null;
}

/** The tool's anchor, what its boxes measure from: a line's or tangent arc's start (its point id looked up), a rectangle's first corner, a 3-point arc's start until its end is down, a centre arc's or circle's centre; null when the tool shows no boxes. */
export function anchorOf(doc: DesignDocument, tool: SketchTool): SketchXY | null {
  if (isShapeTool(tool)) return shapeAnchor(tool);
  if (tool.kind === "rectangle") return tool.corner;
  if (tool.kind === "arc") return tool.end === null ? tool.start : null;
  if (tool.kind === "centre") return tool.centre;
  if (tool.kind === "circle") return tool.centre;
  if (tool.kind === "project" || tool.kind === "select" || isConstraintTool(tool) || tool.from === null) return null;
  return typeof tool.from === "string" ? pointOf(doc, tool.sketch, tool.from) : tool.from;
}

/**
 * The end of a centre arc from `s` round `c` by `deg` degrees,
 * counter-clockwise above 0: c + R(deg)(s − c), the start's offset turned
 * by the rotation with the cosine and sine of `direction` (exact at the
 * quarter turns, so 90° from (10, 0) round the origin is (0, 10) exactly).
 */
export function centreEnd(c: SketchXY, s: SketchXY, deg: number): SketchXY {
  const [vx, vy] = [s[0] - c[0], s[1] - c[1]];
  const [cos, sin] = direction(deg);
  return [c[0] + (vx * cos - vy * sin), c[1] + (vx * sin + vy * cos)];
}

/**
 * The way a centre arc goes with the pointer at `p`: +1 counter-clockwise,
 * −1 clockwise, from the sweep the pointer has made (centre-arc.ts
 * `sweep`, this point included; with no pointer, the sweep so far).
 */
function wayRound(tool: CentreArcTool, p: SketchXY | null): 1 | -1 {
  const swept = p && tool.centre && tool.start ? sweep(tool.centre, tool.start, tool.swept, p) : tool.swept;
  return swept >= 0 ? 1 : -1;
}

/** Where the tool would place its next point with these locks: the pointer, or what the locks make of it; null when there is no answer. */
export function aimOf(doc: DesignDocument, tool: SketchTool, pointer: SketchXY | null, locks: Locks): SketchXY | null {
  const anchor = anchorOf(doc, tool);
  if (!anchor) return pointer;
  if (isShapeTool(tool)) return shapeAim(tool, pointer, locks);
  if (tool.kind === "rectangle") return rectangleCorner(anchor, pointer, locks);
  // A circle's typed diameter: the point half of it from the centre, the pointer's way (the preview's rim point; the click's radius is `withLocks`').
  // With no way to read (a phone's tap leaves the pointer on the centre) it goes along +x: a circle is the same circle whichever way its rim point lies.
  if (tool.kind === "circle") {
    if (locks.diameter === undefined) return lineEnd(anchor, pointer, {});
    return lineEnd(anchor, pointer, { length: locks.diameter / 2 }) ?? lineEnd(anchor, null, { length: locks.diameter / 2, angle: 0 });
  }
  if (tool.kind !== "centre") return lineEnd(anchor, pointer, locks);
  if (tool.start === null) return lineEnd(anchor, pointer, { length: locks.radius, angle: locks.angle });
  return locks.sweep === undefined ? pointer : centreEnd(anchor, tool.start, wayRound(tool, pointer) * locks.sweep);
}

/**
 * The tool a click with these locks goes to: itself, except a circle with
 * its diameter typed, whose radius becomes exactly half of it (halving a
 * double is exact), and a centre arc with its arc angle typed, whose sweep becomes that angle the way the
 * pointer goes round (in radians, as `sweep` keeps it), so the click at
 * `aimOf`'s end draws that much arc whichever way the pointer last
 * unwrapped (a typed 270° with the pointer a little way round is 270°,
 * not the 90° the other way). The preview draws from the same tool.
 */
export function withLocks<T extends SketchTool>(tool: T, locks: Locks, pointer: SketchXY | null): T {
  if (isShapeTool(tool)) return shapeWithLocks(tool, locks) as T;
  if (tool.kind === "circle" && tool.centre !== null && locks.diameter !== undefined) return { ...tool, radius: locks.diameter / 2 };
  if (tool.kind !== "centre" || tool.start === null || locks.sweep === undefined) return tool;
  return { ...tool, swept: (wayRound(tool, pointer) * locks.sweep * Math.PI) / 180 };
}

/** What each box shows while not typed in: the size the aim would draw (a line's length and angle, a rectangle's width and height, a centre arc's radius and angle, then its arc angle, how far round the arc the aim makes goes, a circle's diameter). */
export function liveValues(anchor: SketchXY, aim: SketchXY, tool: SketchTool): Locks {
  if (isShapeTool(tool)) return shapeLive(tool, anchor, aim);
  if (tool.kind === "circle") return { diameter: 2 * lengthOf(anchor, aim) };
  if (tool.kind === "rectangle") return { width: Math.abs(aim[0] - anchor[0]), height: Math.abs(aim[1] - anchor[1]) };
  if (tool.kind === "centre" && tool.start !== null) {
    const way = wayRound(tool, aim);
    const turn = way * (angleOf(anchor, aim) - angleOf(anchor, tool.start));
    return { sweep: turnDegrees(turn) };
  }
  if (tool.kind === "centre") return { radius: lengthOf(anchor, aim), angle: angleOf(anchor, aim) };
  return { length: lengthOf(anchor, aim), angle: angleOf(anchor, aim) };
}

/**
 * A size as a box shows it: at most 3 decimals (µm), or 5 (10 nm) under
 * 0.01, so a line a few µm long shows its own
 * length (0.00137, not 0.001), no trailing zeros, "-0" as "0".
 */
export function shownValue(v: number): string {
  const scale = Math.abs(v) < 0.01 ? 1e5 : 1e3;
  const s = String(Math.round(v * scale) / scale);
  return s === "-0" ? "0" : s;
}

/** Why a click with locks placed nothing: the pointer was on the start, or behind a locked angle. */
export const NO_AIM = "Move the pointer the way the point should go: with a typed size, the pointer picks the direction (ahead of the start for a typed angle).";
