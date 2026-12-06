// The maths of a load's drag arrow (TestLab H5c3): an arrow standing on a point of the part, the same size on screen at
// any zoom, that a press grabs and a drag turns about its foot to aim the load. Pure, so each rule is unit-tested
// without a browser; aim-layer.ts draws the arrows and viewer.ts sizes, grabs and drags them. The workspace snaps the
// direction (TestLab's aim.ts snapAim, 15° steps): the viewport hands on where the pointer puts the arrow, unsnapped.
//
// Where a drag points the arrow: the arrow's grabbed point moves on a sphere about its foot (a ball the arrow turns
// on), at the place the pointer's ray meets that sphere. A ray meets a sphere twice, once on the side facing the
// camera and once behind; the drag keeps the side the arrow was on at the press, so the arrow never flips between
// pointing at the camera and away from it under a still pointer. Past the sphere's outline (the ray misses it) the
// arrow lies on the outline, square to the line of sight, pointing towards the pointer: it never stops following.

import { segmentsNear } from "./picking.ts";

type Vec3 = readonly [number, number, number];

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a: Vec3, b: Vec3): [number, number, number] => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

/** The arrow's length on screen (CSS px), as Extrude's arrow is long; its press area each side of its line, wider for a finger. */
export const AIM_PX = 60;
export const AIM_GRAB_PX = { mouse: 10, touch: 22 };

/**
 * The nearest share of the arrow's length a drag turns it by: a press near its foot turns it about a sphere this many
 * arrow lengths round, so a small wobble of the pointer near the foot can't swing it round wildly.
 */
export const AIM_GRIP_LEAST = 0.4;

/** Whether an arrow along `direction` at `foot` points towards the camera at `eye` (square to the line of sight counts as towards). */
export function facesCamera(foot: Vec3, direction: Vec3, eye: Vec3): boolean {
  return dot(direction, sub(eye, foot)) >= 0;
}

/**
 * The unit direction from `centre` to where the ray from `from` along `ray` (any length) meets the sphere of `radius`
 * about it: the meeting nearer the ray's start when `front`, else the farther one. When the ray misses, the point of
 * the sphere nearest the ray: along the ray's closest approach to the centre. Null when there is no one answer: the
 * ray passes through the centre (every direction across it is as near), the radius isn't positive, the ray has no
 * length, or a number isn't finite.
 *
 * Worked: with the ray x = a, y = 0 coming down −Z from far above, a sphere of radius 1 at the origin is met at
 * z = ±√(1 − a²): the near meeting (a, 0, √(1 − a²)), the far one (a, 0, −√(1 − a²)).
 */
export function aimOnSphere(from: Vec3, ray: Vec3, centre: Vec3, radius: number, front: boolean): [number, number, number] | null {
  const rr = dot(ray, ray);
  if (!(rr > 0) || !(radius > 0) || !Number.isFinite(rr) || !Number.isFinite(radius)) return null;
  const w = sub(centre, from);
  const t = dot(w, ray) / rr; // where on the ray it passes nearest the centre
  const near = sub([from[0] + t * ray[0], from[1] + t * ray[1], from[2] + t * ray[2]], centre);
  const miss = Math.hypot(...near);
  if (!Number.isFinite(miss)) return null;
  if (miss >= radius) return miss > 0 ? [near[0] / miss, near[1] / miss, near[2] / miss] : null;
  // Inside: half the chord either side of the nearest point, along the ray (unit), towards the camera when in front.
  const half = Math.sqrt(radius * radius - miss * miss);
  const k = ((front ? -1 : 1) * half) / Math.sqrt(rr);
  const p = [near[0] + k * ray[0], near[1] + k * ray[1], near[2] + k * ray[2]];
  const l = Math.hypot(p[0], p[1], p[2]);
  return l > 0 ? [p[0] / l, p[1] / l, p[2] / l] : null;
}

/**
 * The share of an arrow's length a press `t` of the way from its foot to its tip (on screen) turns it by: the press's
 * own place, never under AIM_GRIP_LEAST nor past the tip; a number that isn't one grips at the tip.
 */
export function gripShare(t: number): number {
  return Number.isFinite(t) ? Math.min(1, Math.max(AIM_GRIP_LEAST, t)) : 1;
}

/** An arrow on screen: its id and its foot then tip (client px; NaN for a point behind the camera). */
export interface AimOnScreen {
  id: string;
  foot: { x: number; y: number };
  tip: { x: number; y: number };
}

/**
 * The arrow a press at `p` grabs: the one whose line on screen passes nearest, within `radius` px (ties to the first
 * listed), and how far along it the press is (0 at the foot, 1 at the tip); null when none is that near.
 */
export function aimNear(arrows: readonly AimOnScreen[], p: { x: number; y: number }, radius: number): { id: string; t: number } | null {
  const screen = arrows.flatMap((a) => [a.foot.x, a.foot.y, a.tip.x, a.tip.y]);
  const [best] = segmentsNear(screen, p, radius);
  return best === undefined ? null : { id: arrows[best.segment].id, t: best.t };
}
