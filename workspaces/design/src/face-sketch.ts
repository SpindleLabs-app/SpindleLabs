// Sketches on a body's flat face (step 26c; the owner's answers Q1 to Q6,
// docs/progress/cad.md, "Sketch on a face test plan (26a)"). The rules are
// the naming model's (packages/testing/src/naming-model.ts, rules 1, 2, 6,
// 7 and 8), the oracle Design is checked against on the real kernel
// (packages/testing/journeys/naming.journey.ts):
//
// - The sketch item names its face as a reference does
//   ("face:feature-2/end", "face:feature-2/side:line-4"; references.ts);
//   its content keeps the frame it was drawn with and its side, and holds
//   a placement (`held`) only while that name finds no face or two.
// - Its coordinates are the world's (Q2): the frame is the origin plane
//   (XY, then XZ, then YZ on a tie) most nearly parallel to the face when
//   drawn, turned onto the face the shortest way, its origin where the
//   world's origin meets the face's plane square on. On a back or bottom
//   face the frame's normal points into the body and the sketch faces
//   against it (side −1), so its x and y still read as the world's.
// - On every rebuild the frame turns with the face the shortest way from
//   the frame as drawn (never from the last one: two shortest turns are
//   not one), its x and y still the world's. When the face turns round
//   (its extrude flipped) the sketch turns with it: `side` is worked out
//   again (`sideNow`, version 38), so what stands on the face stays out of it.
// - From 35e2h it is first carried by what the Moves before it did to the
//   face's body since it was drawn (`body`: where they had put the body's
//   own frame, the world's, when drawn; `bodyFrame` now), so a Move edited
//   to slide the face along itself, or turn it about its normal, takes the
//   sketch with it, as it takes the face. A sketch with no `body` (drawn
//   before 35e2h) is not carried: where its body was when drawn is not
//   known, and a guess would move it on opening. Version 4 and older data,
//   from before Moves, is read with the world's frame (`withDrawnBodies`).
// - A Scale before it (the owner's rule for SL #539, 2026-11-11) keeps the
//   sketch's sizes (a 6 mm circle stays 6 mm, typed dimensions never
//   change) but scales its position: the middle of the box round its
//   points goes where the point of the body under it goes, the rest of the
//   sketch rigidly with it. So a body frame also records the body's size
//   (`BodyFrame.size`, the product of its scale factors, left out at 1);
//   a sketch's `body` always holds it from then on, and one with none
//   (drawn before) keeps the old rule, its origin's offset kept in mm, so
//   opening an old file moves nothing.
//
// Every frame is worked out in doubles and squared up (unit axes, x square
// to the normal) before the kernel sees it: the kernel refuses a frame off
// by more than 64 ulps (the kernel's FRAME_SQUARE).

import type { BodySpec, BodyView, Feature, GeometryReference, Motion, Plane, StableId } from "@fission/core";
import { readDesignReference } from "./references.ts";
import { sinCos } from "./same-bits.ts";

type Vec3 = [number, number, number];

/** Where a sketch lies: its frame, and which way it faces against the frame's normal (+1 along it, −1 against). */
export interface SketchPlacement {
  plane: Plane;
  side: 1 | -1;
  /** Where the Moves before it had put the face's body's own frame when picked (`bodyFrame`, the world's when not moved). */
  body?: BodyFrame;
}

/**
 * A body's own frame where its moves put it (`bodyFrame`), and its size:
 * the product of the factors of the scales among them (SL #539), left out
 * when 1. A face sketch's `body` always holds a size from #539 on (1 too),
 * so one without it was drawn before and is carried as it was then.
 */
export type BodyFrame = Plane & {
  size?: number;
  /**
   * SL #759 item 4 (Design data version 30): the frame of the sketch the body was extruded from, where the rebuild
   * placed it (`BuiltBody.base`), which a body's own frame starts from (`movedFrame` keeps it through every Move), so
   * a sketch on such a body follows whatever moves that sketch. Never written to a file (`bareFrame`); only a body
   * frame worked out in a rebuild holds it, so an old sketch's frame can be told apart from it (`onBase`, `offBase`).
   */
  base?: Plane;
  /**
   * On a Chamfer's sloping face (Design data version 33, bug-reports #61 L3-4): the frame its body had when the Chamfer
   * cut it, which the face's frame starts from. Before, such a face had none, so what was drawn on it stayed behind
   * when a Move before the Chamfer changed. Kept through every Move and never written to a file, as `base` is, so a
   * sketch drawn before can be carried as it was (`offChamfer`, `onChamfer`).
   */
  chamfer?: BodyFrame;
};

/**
 * Why a face sketch says something about its plane: held at its last
 * placement when its face's name finds no face, or two it can't choose
 * between; or (35f1e, rule 3) placed on one piece of its face, which a
 * Combine split, when it was drawn on the whole face.
 */
export type PlaneCause = "plane-lost" | "plane-ambiguous" | "plane-split";

/** A face sketch's plane warning: the cause, the face's name (the sketch item's `plane`), and words for the app. */
export interface PlaneWarning {
  cause: PlaneCause;
  face: string;
  message: string;
}

/**
 * Where a sketch on a face was drawn, kept with its content (document.ts
 * `Sketch.face`; its timeline item's `plane` names the face): the frame as
 * drawn, its side, and the placement it holds while the face is lost.
 */
export interface SketchFace {
  frame: Plane;
  side: 1 | -1;
  held?: Plane;
  /** Where the Moves before it had put the face's body's own frame (the world's) when drawn (35e2h), with its size (SL #539: none when drawn before); none when drawn before 35e2h, which is never carried. */
  body?: BodyFrame;
  /**
   * Whether its face, when drawn, was the face its name comes from turned round (Design data version 19, SL #583 item 3):
   * a Cut's wall carries the cut tool's face's name (rule 2) facing into the hole, the tool's own face the other way.
   * The rebuild holds the sketch with its plane lost when the face its name finds now is the other one (the Combine made
   * a Join or Intersect, or suppressed). None in data from before, which is never judged so.
   */
  reversed?: boolean;
  /**
   * Drawn before Design data version 22 (set on every face sketch with a `body` as it is read, SL #707): its `body` is
   * the frame of the first input face of the face it was drawn on (the target's, on a face a Join merged from level
   * faces), and it is carried by that. None from version 22: `body` is the frame of the input face its name names.
   */
  first?: true;
  /**
   * Drawn before Design data version 30 (set on every face sketch with a `body` as it is read, SL #759 item 4): its
   * `body` left out the frame of the sketch its face's body was extruded from (`BodyFrame.base`), which a body's frame
   * now starts from. Carried as before (`offBase`) until a rebuild can write its `body` again so that it is carried the
   * same way by today's rule (`onBase`), which takes the mark off.
   */
  unbased?: true;
  /**
   * Drawn on a Chamfer's sloping face (or one named after it) before Design data version 33 (set as it is read,
   * bug-reports #61 L3-4): its `body` left out the frame its body had when it was chamfered (`BodyFrame.chamfer`).
   * Carried as before (`offChamfer`) until a rebuild writes its `body` again by today's rule (`onChamfer`), which takes
   * the mark off, so an old design opens as it was saved.
   */
  unchamfered?: true;
  /**
   * Drawn before Design data version 38 (set on every face sketch as it is read, bug-reports #75): it keeps `side` even
   * when its face turns round (an extrude flipped), so what is extruded out of the face then goes into the body, as the
   * file was saved. From version 38 the side follows the face (`sideNow`). A rebuild on which the mark changes nothing
   * takes it off.
   */
  sided?: true;
}

/** The origin planes in the order a tie is broken (sketch.ts PLANES; the model's ORIGIN_FRAMES). */
const ORIGIN_FRAMES: readonly { x: Vec3; normal: Vec3 }[] = [
  { x: [1, 0, 0], normal: [0, 0, 1] },
  { x: [1, 0, 0], normal: [0, -1, 0] },
  { x: [0, 1, 0], normal: [1, 0, 0] },
];

const dot = (a: readonly number[], b: readonly number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: readonly number[], b: readonly number[]): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
// `+ 0` turns −0 into 0, so a frame written to a file reads back equal.
const scale = (a: readonly number[], k: number): Vec3 => [a[0] * k + 0, a[1] * k + 0, a[2] * k + 0];
const add = (a: readonly number[], b: readonly number[]): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: readonly number[], b: readonly number[]): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const unit = (a: readonly number[]): Vec3 => scale(a, 1 / Math.sqrt(dot(a, a)));
const sign = (x: number): 1 | -1 => (x < 0 ? -1 : 1);

/**
 * `v` turned by the shortest rotation taking unit `from` to unit `to`
 * (Rodrigues without the angle: with c = from · to and w = from × to,
 * R v = c v + w × v + (w · v) w / (1 + c)); only used with c ≥ 0, so
 * 1 + c ≥ 1 and nothing is divided by a small number.
 */
export function turned(v: readonly number[], from: readonly number[], to: readonly number[]): Vec3 {
  const c = dot(from, to);
  const w = cross(from, to);
  return add(add(scale(v, c), cross(w, v)), scale(w, dot(w, v) / (1 + c)));
}

/**
 * How far squaring a frame already square moves its unit axes, at most, in
 * each part: its rounding, a few ulps of 1 (well inside the kernel's
 * FRAME_SQUARE, 64 ulps). Not a tolerance on geometry: only what tells a
 * frame squared before from one that isn't.
 */
const SQUARING_ROUNDING = 8 * Number.EPSILON;

/** At most this many squarings after the first: each takes an x nearly along the normal closer to square. */
const SQUARING_PASSES = 8;

/** One squaring: the normal made unit, x made square to it (its part along the normal taken off) and unit; null when it can't be. */
function squaredOnce(p: Plane): Plane | null {
  const nn = dot(p.normal, p.normal);
  if (!(nn > 0) || !Number.isFinite(nn)) return null;
  const n = unit(p.normal);
  const x = add(p.xAxis, scale(n, -dot(p.xAxis, n)));
  const xx = dot(x, x);
  if (!(xx > 0) || !Number.isFinite(xx)) return null;
  return { origin: [p.origin[0] + 0, p.origin[1] + 0, p.origin[2] + 0], xAxis: unit(x), normal: n };
}

/** Whether frame `q`'s axes are within a squaring's rounding of `p`'s, part by part. */
const roundingApart = (p: Plane, q: Plane): boolean =>
  [0, 1, 2].every((k) => Math.abs(p.xAxis[k] - q.xAxis[k]) <= SQUARING_ROUNDING && Math.abs(p.normal[k] - q.normal[k]) <= SQUARING_ROUNDING);

/**
 * The frame squared up in doubles: the normal made unit, x made square to
 * it (its part along the normal taken off) and unit. Null when the normal
 * is nothing or x lies along it, so no frame can be made (a hand-edited
 * file); anything else comes out within a few ulps of unit and square.
 * A frame square already (to a squaring's rounding) comes back with its
 * very axes, and any other is squared until it is, so squaring twice gives
 * what squaring once did: squared in doubles again, a frame can move an
 * ulp each time (four frames in ten from slanted faces do), and a sketch
 * held at a squared frame was drawn an ulp from where it was (face-chaos
 * seed 61, 27c). An x nearly along the normal takes a few squarings, each
 * leaving it less off square.
 */
export function squared(p: Plane): Plane | null {
  const q = squaredOnce(p);
  if (q === null) return null;
  if (roundingApart(p, q)) return { origin: q.origin, xAxis: [p.xAxis[0], p.xAxis[1], p.xAxis[2]], normal: [p.normal[0], p.normal[1], p.normal[2]] };
  // Each squaring leaves the last a little less off square; one that moves nothing past its rounding is square.
  let now = q;
  for (let pass = 0; pass < SQUARING_PASSES; pass++) {
    const again = squaredOnce(now)!;
    if (roundingApart(now, again)) return now;
    now = again;
  }
  return now;
}

/**
 * The frame a sketch drawn on a flat face gets (rule 8), from the face's
 * outward unit normal and a point of its plane (the kernel's face_normals
 * and face_centroids): the origin plane whose normal is most nearly along
 * the face's (the largest |outward · normal|; a tie goes to the first of
 * XY, XZ, YZ), its normal turned onto the face the shortest way on the
 * origin plane's side; its origin the plane's nearest point to the
 * world's origin. `side` is +1 when the face looks along that normal.
 */
export function drawnFrame(outward: readonly number[], point: readonly number[]): SketchPlacement {
  let best = ORIGIN_FRAMES[0];
  for (const f of ORIGIN_FRAMES) if (Math.abs(dot(outward, f.normal)) > Math.abs(dot(outward, best.normal))) best = f;
  const side = sign(dot(outward, best.normal));
  const normal = scale(unit(outward), side);
  const plane = squared({ origin: scale(normal, dot(point, normal)), xAxis: turned(best.x, best.normal, normal), normal })!;
  return { plane, side };
}

/**
 * The frame a sketch drawn on face `face` of a built body gets
 * (`drawnFrame` on the kernel's exact face_normals and face_centroids);
 * null for a curved face, which can't be sketched on (Q5).
 */
export function drawnOnFace(view: BodyView, face: number): SketchPlacement | null {
  const outward = view.face_normals[face];
  return outward ? drawnFrame(outward, view.face_centroids[face]) : null;
}

/** The world's own frame: where a body that no Move has moved keeps its own. */
const WORLD: Plane = { origin: [0, 0, 0], xAxis: [1, 0, 0], normal: [0, 0, 1] };

/** A copy of the world's frame, for a sketch picked on a body no Move has moved (face-pick.ts). */
export const worldFrame = (): Plane => ({ origin: [0, 0, 0], xAxis: [1, 0, 0], normal: [0, 0, 1] });

/**
 * `v` turned `angle` radians counter-clockwise looking down unit `k` (the
 * right-hand rule, as the kernel's `turn`), by Rodrigues' formula:
 * R v = v cos a + (k × v) sin a + k (k · v)(1 − cos a).
 */
function spun(v: readonly number[], k: readonly number[], angle: number): Vec3 {
  const [s, c] = sinCos(angle);
  return add(add(scale(v, c), scale(cross(k, v), s)), scale(k, dot(k, v) * (1 - c)));
}

/**
 * Where a body's moves (its spec's, in order: kernel-types.ts `Motion`) put
 * the body's own frame, the world's: its origin shifted and turned about
 * each pivot line, its axes turned. A scale (step 35e2) takes the origin
 * nearer to or further from its centre, leaves the axes unit and
 * multiplies the frame's `size` by its factor (SL #539); a mirror
 * reflects the origin and both axes in its plane, so the frame stays the
 * body's own though its handedness turned over: a point's parts along x,
 * y = normal × x and normal are those of its mirror image with y's sign
 * changed, the same on both sides of `carried`, so a sketch on a mirrored
 * copy still lands on its face. Null when nothing moved it (no moves,
 * or a spec that is not moved), so a sketch on a body never moved keeps no
 * `body` and is placed exactly as before 35e2h.
 */
export function bodyFrame(spec: BodySpec, base?: Plane): BodyFrame | null {
  return movedFrame(base === undefined ? null : { ...base, base }, "moved" in spec ? spec.moved.moves : []);
}

/** A body frame as a sketch records it (`SketchFace.body`): without the rebuild's `base` and `chamfer`. */
export function bareFrame(f: BodyFrame): BodyFrame {
  if (f.base === undefined && f.chamfer === undefined) return f;
  const { base: _, chamfer: __, ...bare } = f;
  return bare;
}

/** The frame of a new face a Chamfer cut on a body whose own frame there is `body`: that frame, and that it starts from it. */
export const chamferFrame = (body: BodyFrame | null): BodyFrame | null => (body === null ? null : { ...body, chamfer: bareFrame(body) });

/** Frame `inner` carried on by the motion that put the world's own frame at `outer`. */
function inFrame(outer: BodyFrame, inner: BodyFrame): BodyFrame {
  const turn = (v: readonly number[]) => sub(atLocal({ ...outer, size: 1 }, v), outer.origin);
  const size = (outer.size ?? 1) * (inner.size ?? 1);
  const frame = squared({ origin: atLocal(outer, inner.origin), xAxis: turn(inner.xAxis), normal: turn(inner.normal) })!;
  return size === 1 ? frame : { ...frame, size };
}

/** The frame `now` of a Chamfer's face as it was before Design data version 33: the motion of the Moves after the Chamfer alone (`now`∘`chamfer`⁻¹), from the world's; null when `now` starts from no chamfered body's frame. */
export function offChamfer(now: BodyFrame): BodyFrame | null {
  if (now.chamfer === undefined) return null;
  const to = bodyMap(now.chamfer, now);
  const turn = carried(now.chamfer, now) ?? ((v: readonly number[]): Vec3 => [v[0], v[1], v[2]]);
  const size = (now.size ?? 1) / (now.chamfer.size ?? 1);
  return { ...squared({ origin: to([0, 0, 0]), xAxis: turn([1, 0, 0], true), normal: turn([0, 0, 1], true) })!, ...(size !== 1 && { size }) };
}

/** An old sketch's body frame `p` (`SketchFace.unchamfered`) as today's rule records it on a face starting from `chamfer`: p∘chamfer, so the motion carrying the sketch stays the same. It holds a size when `p` does, as every frame recorded since SL #539. */
export function onChamfer(p: BodyFrame, chamfer: BodyFrame): BodyFrame {
  const frame = inFrame(p, chamfer);
  const { size: _, ...bare } = frame;
  return p.size === undefined ? bare : { ...bare, size: p.size * (chamfer.size ?? 1) };
}

/**
 * A frame's map of points as a body's (`carried` without the sketch's anchor): a point with coordinates u along it
 * goes to s R u + o, s its size, R its axes x, y = normal × x and normal, o its origin.
 */
const atLocal = (f: BodyFrame, u: readonly number[]): Vec3 => {
  const s = f.size ?? 1;
  const y = cross(f.normal, f.xAxis);
  return add(f.origin, scale(add(add(scale(f.xAxis, u[0]), scale(y, u[1])), scale(f.normal, u[2])), s));
};

/**
 * SL #759 item 4: an old sketch's body frame `p` (drawn before version 30, `SketchFace.unbased`) as today's rule would
 * have recorded it on a face whose body frame starts from `base`: p∘base (its origin p's point at base's origin, its
 * axes base's turned by p's, its size p's). A face frame is now M∘base where it was M (M the Moves since), so the
 * motion carrying the sketch, now∘p⁻¹, is the same either way.
 */
export function onBase(p: BodyFrame, base: Plane): BodyFrame {
  const turn = (v: readonly number[]) => sub(atLocal({ ...p, size: 1 }, v), p.origin);
  const frame = squared({ origin: atLocal(p, base.origin), xAxis: turn(base.xAxis), normal: turn(base.normal) })!;
  return p.size === undefined ? frame : { ...frame, size: p.size };
}

/**
 * The frame `now` would have been before version 30 (`now`∘base⁻¹: the Moves' motion M alone, from the world's), for
 * a sketch drawn before (`SketchFace.unbased`), carried exactly as it was until its body frame is written again. `now`
 * itself when it has no base.
 */
export function offBase(now: BodyFrame): BodyFrame {
  const b = now.base;
  if (b === undefined) return now;
  const by = cross(b.normal, b.xAxis);
  // base⁻¹ takes a point u to Bᵀ (u − ob): world axis e_i to (b.x_i, b.y_i, b.n_i), the world's origin to −Bᵀ ob.
  const back = (v: readonly number[]): Vec3 => [dot(v, b.xAxis), dot(v, by), dot(v, b.normal)];
  const col = (i: number): Vec3 => [b.xAxis[i], by[i], b.normal[i]];
  const keep = { ...now, base: undefined };
  const turn = (v: readonly number[]) => sub(atLocal({ ...keep, size: 1 }, v), now.origin);
  const o = atLocal(keep, scale(back(b.origin), -1));
  const frame = squared({ origin: o, xAxis: turn(col(0)), normal: turn(col(2)) })!;
  return now.size === undefined ? frame : { ...frame, size: now.size };
}

/**
 * Frame `from` (the world's when null) carried on by `moves` as `bodyFrame`
 * carries the world's (35f1f2a: a Combine's result moved by the kernel's
 * body_move, each face's frame carried on from where its input body's was).
 * `from` itself when there are no moves (null stays null).
 */
export function movedFrame(from: BodyFrame | null, moves: readonly Motion[]): BodyFrame | null {
  if (moves.length === 0) return from;
  let size = from?.size ?? 1;
  let o: Vec3 = from === null ? [0, 0, 0] : [from.origin[0], from.origin[1], from.origin[2]];
  let x: Vec3 = from === null ? [1, 0, 0] : [from.xAxis[0], from.xAxis[1], from.xAxis[2]];
  let n: Vec3 = from === null ? [0, 0, 1] : [from.normal[0], from.normal[1], from.normal[2]];
  for (const m of moves) {
    if ("move" in m) {
      o = add(o, m.move);
      continue;
    }
    if ("scale" in m) {
      const c = m.scale.about;
      o = add(scale([o[0] - c[0], o[1] - c[1], o[2] - c[2]], m.scale.factor), c);
      size *= m.scale.factor;
      continue;
    }
    if ("mirror" in m) {
      const k = unit(m.mirror.normal);
      const q = m.mirror.point;
      const flip = (v: Vec3, off: number) => add(v, scale(k, -2 * off));
      o = flip(o, dot([o[0] - q[0], o[1] - q[1], o[2] - q[2]], k));
      x = flip(x, dot(x, k));
      n = flip(n, dot(n, k));
      continue;
    }
    const k = unit(m.turn.axis);
    const p = m.turn.pivot;
    o = add(spun([o[0] - p[0], o[1] - p[1], o[2] - p[2]], k, m.turn.angle), p);
    x = spun(x, k, m.turn.angle);
    n = spun(n, k, m.turn.angle);
  }
  const frame = squared({ origin: o, xAxis: x, normal: n });
  // SL #759 item 4: the frame it started from stays with it, so a sketch drawn before version 30 can be told how.
  const based = frame === null || from === null ? frame : { ...frame, ...(from.base && { base: from.base }), ...(from.chamfer && { chamfer: from.chamfer }) };
  return based === null || size === 1 ? based : { ...based, size };
}

/** Whether two frames are the same, part by part. */
const sameFrame = (a: Plane, b: Plane): boolean => [0, 1, 2].every((k) => a.origin[k] === b.origin[k] && a.xAxis[k] === b.xAxis[k] && a.normal[k] === b.normal[k]);

/**
 * The rigid motion taking a sketch on a body from where body frame `from`
 * was to where body frame `to` is (each the world's when not given), as a
 * map of points (or, with `vector`, directions).
 *
 * The body itself was moved by M(p) = s R p + t from its own frame (s its
 * size, R the turn or mirror taking the world's axes onto the frame's, t
 * the frame's origin), so a point q of the body drawn on goes to
 * F(q) = to(from⁻¹(q)) = k Q (q − a) + b, with Q = R_to R_fromᵀ (a
 * point's parts along `from`'s x, y = normal × x and normal, laid along
 * `to`'s), a and b the two origins and k = s_to / s_from. A sketch keeps
 * its sizes (SL #539), so it is moved rigidly, by Q, and placed so that
 * its `anchor` (the middle of its points, as drawn) lands where F puts
 * it: C(q) = Q (q − a) + b + (k − 1) Q (anchor − a), C(anchor) = F(anchor).
 * With k = 1 (no scale since, a `from` drawn before SL #539 that holds no
 * size, or no anchor) that is Q (q − a) + b, as before. Null when it moves
 * nothing, so nothing is worked out (not even a rounding) for a body that
 * has not moved since.
 */
export function carried(from: BodyFrame | undefined, to: BodyFrame | undefined, anchor?: readonly number[]): ((p: readonly number[], vector: boolean) => Vec3) | null {
  const a = from ?? WORLD;
  const b = to ?? WORLD;
  const k = from?.size === undefined || anchor === undefined ? 1 : (to?.size ?? 1) / from.size;
  if (sameFrame(a, b) && k === 1) return null;
  const ay = cross(a.normal, a.xAxis);
  const by = cross(b.normal, b.xAxis);
  const turn = (d: readonly number[]) => add(add(scale(b.xAxis, dot(d, a.xAxis)), scale(by, dot(d, ay))), scale(b.normal, dot(d, a.normal)));
  const shift = k === 1 ? null : scale(turn([anchor![0] - a.origin[0], anchor![1] - a.origin[1], anchor![2] - a.origin[2]]), k - 1);
  return (p, vector) => {
    if (vector) return turn(p);
    const v = add(turn([p[0] - a.origin[0], p[1] - a.origin[1], p[2] - a.origin[2]]), b.origin);
    return shift === null ? v : add(v, shift);
  };
}

/**
 * The map of a body's points from where body frame `from` was to where `to` is (each the world's when not given): the
 * whole of F(q) = k Q (q − a) + b in `carried`, sizes too (k = s_to / s_from), where `carried` moves a sketch rigidly.
 * SL #759 item 3: a point of a body a Scale changed (an input face's frame on a merged face, a click) goes so.
 */
export function bodyMap(from: BodyFrame | null | undefined, to: BodyFrame | null | undefined): (p: readonly number[]) => Vec3 {
  const k = (to?.size ?? 1) / (from?.size ?? 1);
  const move = carried(from ?? undefined, to ?? undefined);
  const a = from?.origin ?? [0, 0, 0];
  return (p) => {
    const rigid: Vec3 = move === null ? [p[0], p[1], p[2]] : move(p, false);
    if (k === 1) return rigid;
    const d = sub(p, a);
    return add(rigid, scale(move === null ? d : move(d, true), k - 1));
  };
}

/**
 * The middle of the box round a sketch's own points (each the sketch's x, y; rebuild.ts passes those not pinned or projected),
 * in the world on frame `frame` (its origin, x and y = normal × x): the
 * point a Scale's change of size carries the sketch by (`carried`'s
 * anchor). Undefined for a sketch with no points.
 */
export function sketchMiddle(frame: Plane, points: readonly { x: number; y: number }[]): Vec3 | undefined {
  if (points.length === 0) return undefined;
  let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const p of points) [x0, x1, y0, y1] = [Math.min(x0, p.x), Math.max(x1, p.x), Math.min(y0, p.y), Math.max(y1, p.y)];
  const u = (x0 + x1) / 2;
  const v = (y0 + y1) / 2;
  return add(add(frame.origin, scale(frame.xAxis, u)), scale(cross(frame.normal, frame.xAxis), v));
}

/**
 * Where the frame drawn as `drawn` lies now that its face's outward unit
 * normal is `outward` and `point` is on its plane (rule 8): the normal is
 * ±outward, on the side the drawn normal was (exactly square, the outward
 * one), x turned the shortest way from the drawn frame's, and the origin
 * the plane's nearest point to the world's origin. With `carry` (35e2h:
 * the motion of the face's body since drawn, `carried`), the drawn frame
 * and the world's origin are carried by it first, so the sketch slides and
 * turns with its face; the face's plane still has the last word.
 */
export function frameNow(drawn: Plane, outward: readonly number[], point: readonly number[], carry: ReturnType<typeof carried> = null): Plane {
  if (carry !== null) return carriedNow(drawn, outward, point, carry);
  const n = scale(unit(outward), sign(dot(drawn.normal, outward)));
  return squared({ origin: scale(n, dot(point, n)), xAxis: turned(drawn.xAxis, drawn.normal, n), normal: n })!;
}

/** `frameNow` with a carry: the drawn axes and the world's origin carried first, the origin then put on the face's plane square on. */
function carriedNow(drawn: Plane, outward: readonly number[], point: readonly number[], carry: NonNullable<ReturnType<typeof carried>>): Plane {
  const x = carry(drawn.xAxis, true);
  const along = carry(drawn.normal, true);
  const n = scale(unit(outward), sign(dot(along, outward)));
  const o = carry([0, 0, 0], false);
  return squared({ origin: add(o, scale(n, dot(point, n) - dot(o, n))), xAxis: turned(x, along, n), normal: n })!;
}

/**
 * Which side of its plane a sketch placed at `plane` is on now that its face's outward normal is `outward`: an extrude
 * flipped turns its ends round and its pegs with them, each point of the sketch where it was seen from above.
 */
export const sideNow = (plane: Plane, outward: readonly number[]): 1 | -1 => sign(dot(plane.normal, outward));

/** Whether a sketch item's plane is a face's name, not an origin plane. */
export const isFacePlane = (plane: unknown): plane is string => typeof plane === "string" && plane.startsWith("face:");

/** Whether a timeline item is a sketch on a face. */
export const isFaceSketch = (f: Feature): boolean => f.intent.type === "sketch" && isFacePlane(f.intent.parameters.plane);

/** The reference a face sketch's plane names its face with. */
export const faceReference = (plane: string): GeometryReference => ({ kind: "face", id: plane as StableId });

/**
 * The id of the feature whose face a face sketch's plane names (names
 * escape ids with encodeURIComponent, naming.ts), or null when the plane
 * is not a face reference Design makes.
 */
export function faceFeature(plane: string): string | null {
  const r = readDesignReference(faceReference(plane));
  if (r === null || r.kind !== "face") return null;
  try {
    return decodeURIComponent(r.featureId);
  } catch {
    return null;
  }
}

/** The plane of a face as a sketch's `plane` names it: "face:" + the feature's escaped id + "/" + the face's part ("end", "side:line-4"). */
export const facePlane = (escapedFeature: string, part: string): string => `face:${escapedFeature}/${part}`;

/** The kernel's frame for a plane: its origin, x axis and normal. */
export const frameOf = (p: Plane): { origin: Vec3; x: Vec3; normal: Vec3 } => ({ origin: [...p.origin], x: [...p.xAxis], normal: [...p.normal] });

/** The words for a face sketch's plane warning, naming the sketch and the face it held. */
export function planeWords(cause: PlaneCause, sketchLabel: string, whole = false): string {
  if (cause === "plane-split" && whole) return `${sketchLabel}'s piece of its face is gone, so it now lies on the one face left with that face's name: check it is the one you want`;
  if (cause === "plane-split") return `${sketchLabel}'s face was split into pieces, so it now lies on the piece it was drawn on (or the largest): check it is the one you want`;
  return cause === "plane-lost"
    ? `${sketchLabel}'s face is gone, so its plane is lost: it stays where it was`
    : `${sketchLabel}'s face is now more than one face, so its plane is ambiguous: it stays where it was rather than guess`;
}
