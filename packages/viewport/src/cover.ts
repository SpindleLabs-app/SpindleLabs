// The view framed above a phone sheet (UI review R2b). On a phone, TestLab's
// set-up stays open as a sheet over the bottom of the 3D view while the part
// is turned and tapped. A camera centred on the whole canvas put the middle
// of the part, and often all of it, under that sheet. With a cover, the
// camera's picture fills only the strip above the sheet: the lens is the one
// a canvas that tall would have (same vertical field of view, aspect
// width / shown height), and the canvas below it, under the sheet, carries on
// the same picture (three.js's view offset: a "full" view as big as the
// shown strip, of which the canvas draws a window starting at its top and
// running `cover` px past its bottom). When a sheet opens or shuts the
// camera moves along its line of sight so the target's plane keeps its scale
// on screen (`coverShare`): the part keeps its size and its middle moves to the
// strip's middle, and shutting the sheet undoes opening it exactly. (Leaving
// the camera where it was shrank the part into the strip, but a part framed
// while the sheet was open then came out twice as big when it shut.) A fit,
// a standard view or a look at a face while the sheet is open frames the
// strip, since the lens's aspect is the strip's. Picking needs no change (a
// click's ray comes from the projection, view offset and all); only the sums
// that turn pixels into millimetres use the shown height (pan, zoom toward
// the cursor, arrow sizes).

/** The strip above a sheet is never framed shorter than this (px): a taller sheet then covers the bottom of the picture. */
export const LEAST_SHOWN_PX = 120;

/**
 * How many px at the bottom of a view, from `viewTop` to `viewBottom` (client
 * px), a sheet whose top edge is at `sheetTop` hides: 0 with no sheet
 * (null), a sheet below the view, or a view with no height; at most the
 * view's height less `LEAST_SHOWN_PX` (0 for a view shorter than that).
 */
export function coverOf(viewTop: number, viewBottom: number, sheetTop: number | null): number {
  if (sheetTop === null || !Number.isFinite(sheetTop) || !Number.isFinite(viewTop) || !Number.isFinite(viewBottom)) return 0;
  const height = viewBottom - viewTop;
  const over = viewBottom - Math.max(sheetTop, viewTop);
  if (!(height > 0) || !(over > 0)) return 0;
  return Math.min(over, Math.max(0, height - LEAST_SHOWN_PX));
}

/** The camera for a `width` × `height` px view with `cover` px hidden at its bottom: the lens's aspect and three.js's view offset (null: none). */
export interface ViewWindow {
  aspect: number;
  /** setViewOffset's fullWidth, fullHeight, x, y, width, height. */
  offset: [number, number, number, number, number, number] | null;
}

/** See `ViewWindow`; a cover outside 0 … height − 1 counts as none. */
export function viewWindow(width: number, height: number, cover: number): ViewWindow {
  const shown = shownHeight(height, cover);
  if (shown === height) return { aspect: width / height, offset: null };
  return { aspect: width / shown, offset: [width, shown, 0, 0, width, height] };
}

/** The height the picture is framed in: `height` less a `cover` from 0 up to under `height`, else all of it. */
export function shownHeight(height: number, cover: number): number {
  return cover > 0 && cover < height ? height - cover : height;
}

/**
 * A point on screen in the framed strip's normalised device coordinates
 * (−1…1 across the strip, +y up; below −1 under the sheet), the ones the
 * lens maths (navigation.ts) takes. Null for a rectangle with no size.
 */
export function shownNdc(client: { x: number; y: number }, rect: { left: number; top: number; width: number; height: number }, cover: number): { x: number; y: number } | null {
  if (!(rect.width > 0) || !(rect.height > 0)) return null;
  const shown = shownHeight(rect.height, cover);
  return { x: ((client.x - rect.left) / rect.width) * 2 - 1, y: -((client.y - rect.top) / shown) * 2 + 1 };
}

/**
 * The share of a `height` px view's picture the strip above a `cover` px sheet keeps (shown / height, 1 with no
 * cover). The viewer keeps the camera's distance to its target at this share of what it would be with no sheet, so
 * the target's plane has the same mm a pixel with the sheet open or shut (the part keeps its size on screen), and a
 * sheet shut gives back exactly the distance it had, however the sheet's size or the view's height changed meanwhile.
 */
export function coverShare(height: number, cover: number): number {
  return height > 0 ? shownHeight(height, cover) / height : 1;
}

type V3 = readonly [number, number, number] | readonly number[];
const sub3 = (a: V3, b: V3) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot3 = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross3 = (a: V3, b: V3) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit3 = (a: V3) => {
  const n = Math.sqrt(dot3(a, a));
  return [a[0] / n, a[1] / n, a[2] / n];
};

/**
 * Whether a sphere (the part's framing) is wholly in a pinhole camera's picture: in front of the camera by more than
 * its radius and at least its radius inside each of the four side planes of the view (vertical field `fov` degrees,
 * `aspect` width / height). The pose is navigation.ts's (position, target, screen up).
 */
export function sphereWhole(pose: { position: V3; target: V3; up: V3 }, lens: { fov: number; aspect: number }, centre: V3, radius: number): boolean {
  const forward = unit3(sub3(pose.target, pose.position));
  const right = unit3(cross3(forward, pose.up));
  const up = cross3(right, forward);
  const v = sub3(centre, pose.position);
  const x = dot3(v, right), y = dot3(v, up), z = dot3(v, forward);
  const t = Math.tan((lens.fov * Math.PI) / 360), s = t * lens.aspect;
  // A side plane through the camera, the top one y = t·z: a point is inside by (t·z − y) / √(1 + t²); the others alike.
  const inside = (along: number, slope: number) => (slope * z - Math.abs(along)) / Math.sqrt(1 + slope * slope);
  return z > radius && inside(y, t) >= radius && inside(x, s) >= radius;
}

/**
 * A fit (views.ts fitDistance) leaves the framing sphere just touching the picture's sides, so "was it whole before the
 * sheet came up" is asked of the sphere this share smaller: rounding in the last digits never counts a fitted part as
 * cut off. A numeric allowance only; no tolerance of the geometry.
 */
export const WHOLE_SLACK = 1e-6;

/** The most `wholeScale` ever moves the camera out (a part that still isn't whole is left as it is). */
export const WHOLE_SCALE_MOST = 1000;

/**
 * How far to move the camera out from its target (a factor of its distance, 1 or more) so the sphere is wholly in the
 * picture: 1 when it already is; the least factor, to 1e-6 of it, when one up to WHOLE_SCALE_MOST makes it whole;
 * else 1. A sheet opening over a part that was whole on the canvas keeps it whole in the strip above (viewer.ts).
 */
export function wholeScale(pose: { position: V3; target: V3; up: V3 }, lens: { fov: number; aspect: number }, centre: V3, radius: number): number {
  const at = (k: number) => ({ position: pose.target.map((t, i) => t + (pose.position[i] - t) * k), target: pose.target, up: pose.up });
  if (!(radius > 0) || sphereWhole(pose, lens, centre, radius)) return 1;
  if (!sphereWhole(at(WHOLE_SCALE_MOST), lens, centre, radius)) return 1;
  let lo = 1, hi = WHOLE_SCALE_MOST;
  while (hi - lo > 1e-6 * hi) {
    const mid = (lo + hi) / 2;
    if (sphereWhole(at(mid), lens, centre, radius)) hi = mid;
    else lo = mid;
  }
  return hi;
}
