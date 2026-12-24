// Where an extrude ends, when that isn't a distance typed (Design data
// version 37; Through all, version 23, is extrude-through.ts):
//
// - Up to a face (`to`): it ends on a flat face picked in the view, saved by
//   the face's name and measured again on every rebuild, so a part made
//   taller takes what reaches up to it along. The face lies level with the
//   sketch (parallel to its plane) and ahead of it; one that is gone, tilted,
//   behind, or split into parts at different heights is refused in words,
//   never guessed at.
// - Through this wall only (`wall`, a Cut's): it ends just past the first
//   wall it goes through, so a hole in one side of a hollow part leaves the
//   far side alone however thick the wall is made. The wall is found from
//   what the bodies picked share with the extrude going through all of them
//   (rebuild.ts `wallsAhead`): each piece shared lies between two heights
//   along the extrude's way, and the first run of pieces with no gap between
//   them is the first wall (two flanges side by side are one).
//
// Both keep the distance last typed, for when they are let go. These are the
// rules and the words; rebuild.ts asks the kernel.

import type { BodySpec, BodyView } from "@fission/core";
import { REACH } from "./extrude-operation.ts";
import { XY_FRAME } from "./extrude-symmetric.ts";
import { isThroughParams, THROUGH_PAST } from "./extrude-through.ts";
import { MAX_TYPED, MIN_TYPED } from "./typed-entry.ts";

/** How an extrude's length is found: the distance typed, through every body it works on, through the first wall, or up to the face so named. */
export type ExtrudeEnd = "distance" | "through" | "wall" | { to: string };

/** Which of them, as the panels' buttons say it. */
export type EndKind = "distance" | "through" | "wall" | "to";

/** The end an extrude's parameters say. */
export function endOfParams(p: Readonly<Record<string, unknown>>): ExtrudeEnd {
  if (typeof p.to === "string") return { to: p.to };
  return p.wall === true ? "wall" : isThroughParams(p) ? "through" : "distance";
}

/** Whether two ends are the same. */
export const sameEnd = (a: ExtrudeEnd, b: ExtrudeEnd): boolean => (typeof a === "string" || typeof b === "string" ? a === b : a.to === b.to);

/** Whether an extrude's length is worked out from the bodies before it (anything but a distance typed). */
export const endIsFound = (p: Readonly<Record<string, unknown>>): boolean => endOfParams(p) !== "distance";

export const TO_WORDS = "Up to a face";
export const TO_TITLE = "End on a flat face you click: if that face moves later, the extrude still reaches it";
export const TO_PICK = "Now click the flat face to stop at.";
export const TO_NO_SYMMETRIC = "Up to a face goes one way from the sketch: turn Up to a face off for Symmetric.";
export const WALL_WORDS = "Through this wall only";
export const WALL_TITLE = "Cut through the first wall only and leave whatever is behind it: if the wall is made thicker later, the cut still goes through it";
export const WALL_ONLY_CUT = "Through this wall only is for Cut.";
export const WALL_NO_SYMMETRIC = "Through this wall only goes one way from the sketch: turn it off for Symmetric (Flip turns its way round).";

/** The panel's words for several profiles with the face between their sketches. */
export const TO_BETWEEN = "The shapes picked lie on both sides of this face, so they can't all go up to it: pick another face.";

/** Why an extrude's end can't be found. */
export type EndRefusal = "lost" | "ambiguous" | "curved" | "slanted" | "level" | "behind" | "too-far" | "no-wall";

/** A flat face: its unit normal (either way) and a point of its plane. */
export interface FlatFace {
  normal: readonly number[];
  point: readonly number[];
}

/**
 * How far from parallel (the sine of the angle) a face may be to the sketch: 1e-11, so over the largest part (1 km) it
 * is off by at most the kernel's 10 nm. Turned bodies' normals are off by a few 1e-16.
 */
export const END_PARALLEL = 1e-11;

const dot = (a: readonly number[], b: readonly number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sine = (a: readonly number[], b: readonly number[]) => Math.hypot(a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]);
const from = (p: readonly number[], o: readonly number[]) => [p[0] - o[0], p[1] - o[1], p[2] - o[2]];

/** Where extrude `spec` starts and the unit way it goes. */
export function wayOf(spec: BodySpec): { origin: readonly number[]; way: [number, number, number] } | null {
  if (!("extrude" in spec)) return null;
  const frame = spec.extrude.frame ?? XY_FRAME;
  const s = spec.extrude.flip === true ? -1 : 1;
  return { origin: frame.origin, way: [frame.normal[0] * s + 0, frame.normal[1] * s + 0, frame.normal[2] * s + 0] };
}

/** How far `face` lies ahead of extrude `spec`'s plane along its way (negative: behind it), or why it can't end there. */
export function aheadTo(spec: BodySpec, face: FlatFace): number | "slanted" {
  const at = wayOf(spec)!;
  return sine(face.normal, at.way) > END_PARALLEL ? "slanted" : dot(from(face.point, at.origin), at.way);
}

/** Whether extrude `spec`, turned either way, could end on `face`. */
export function canEndOn(spec: BodySpec, face: FlatFace): boolean {
  const d = aheadTo(spec, face);
  return typeof d === "number" && Math.abs(d) >= MIN_TYPED && Math.abs(d) <= MAX_TYPED;
}

/** The distance extrude `spec` goes to end on `face`, or why it can't. */
export function distanceTo(spec: BodySpec, face: FlatFace): number | EndRefusal {
  const d = aheadTo(spec, face);
  if (typeof d === "string") return d;
  // Under the smallest size there is nothing to make between them.
  if (Math.abs(d) < MIN_TYPED) return "level";
  if (d < 0) return "behind";
  return d > MAX_TYPED ? "too-far" : d;
}

/**
 * The one plane the faces named `name` ("face:feature-2/end", with or without rule 3's tag) lie in, among bodies whose
 * faces carry `names`: a face an edit split still says where to stop while its parts lie level. Of parts at different
 * heights, the one with the tag it was picked by (`tagOf`), if just one is; else ambiguous.
 */
export function levelPlane(bodies: readonly { view: Pick<BodyView, "face_normals" | "face_centroids">; faces: readonly { names: readonly string[] }[] }[], tagOf: (body: number, face: number, name: string) => readonly string[], ref: string): FlatFace | EndRefusal {
  const hash = ref.indexOf("#");
  const name = hash < 0 ? ref : ref.slice(0, hash);
  const parts = bodies.flatMap((b, body) => b.faces.flatMap((f, face) => (f.names.includes(name) ? [{ body, face }] : [])));
  if (parts.length === 0) return "lost";
  const flat = (p: { body: number; face: number }): FlatFace | null => {
    const { view } = bodies[p.body];
    const normal = view.face_normals[p.face];
    return normal ? { normal, point: view.face_centroids[p.face] } : null;
  };
  const planes = parts.map(flat);
  const level = (list: readonly (FlatFace | null)[]): FlatFace | null => {
    const [first] = list;
    if (!first) return null;
    return list.every((q) => q !== null && sine(first.normal, q.normal) <= END_PARALLEL && Math.abs(dot(from(q.point, first.point), first.normal)) <= REACH) ? first : null;
  };
  const one = level(planes);
  if (one !== null) return one;
  if (parts.length === 1) return "curved";
  if (hash < 0) return "ambiguous";
  const want = ref.slice(hash + 1).split(",").sort().join(",");
  const tagged = parts.filter((p) => [...tagOf(p.body, p.face, name)].sort().join(",") === want);
  return tagged.length === 1 ? (flat(tagged[0]) ?? "curved") : "ambiguous";
}

/**
 * How far a cut goes to be through the first wall only: `pieces` are the heights (mm along its way) between which each
 * piece of material in its path lies. Pieces less than the smallest size (0.001 mm) apart are one wall. It ends
 * THROUGH_PAST beyond the wall, or halfway to the next one when that is nearer, so its end lies on no face.
 */
export function throughWall(pieces: readonly (readonly [number, number])[]): number | EndRefusal {
  const ahead = pieces.filter(([, far]) => far > REACH).sort((a, b) => a[0] - b[0]);
  if (ahead.length === 0) return "no-wall";
  let far = ahead[0][1];
  let next = Infinity;
  for (const [lo, hi] of ahead.slice(1)) {
    if (lo - far >= MIN_TYPED) {
      next = lo;
      break;
    }
    far = Math.max(far, hi);
  }
  if (far + MIN_TYPED > MAX_TYPED) return "too-far";
  return Math.min(far + Math.min(THROUGH_PAST, (next - far) / 2), MAX_TYPED);
}

/** Why an extrude named `label` ("Extrude 2", or "The extrude" while it is being made) can't end where it is asked to, and what to do. */
export function endWords(label: string, why: EndRefusal): string {
  switch (why) {
    case "lost":
      return `${label} goes up to a face that is gone. Pick another face, or type a distance.`;
    case "ambiguous":
      return `${label} goes up to a face that is now in parts at different heights. Pick one of them, or type a distance.`;
    case "curved":
      return `${label} can only go up to a flat face, and this one is curved. Pick another face, or type a distance.`;
    case "slanted":
      return `${label} can only go up to a face parallel to its sketch, and this one is tilted. Pick another face, or type a distance.`;
    case "level":
      return `${label} goes up to a face level with its sketch, so there is nothing to make. Pick another face, or type a distance.`;
    case "behind":
      return `${label} goes up to a face that is behind its sketch: Flip turns it round.`;
    case "too-far":
      return `${label} would have to go past 1 km, the largest size the modeller works at.`;
    case "no-wall":
      return `${label} goes through the first wall, but no body it cuts lies ahead of its sketch: Flip turns it round.`;
  }
}
