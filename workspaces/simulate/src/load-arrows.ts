// Each load drawn as an arrow at its faces in the view (H5c): one arrow a face, at a point on the face, pointing the
// way the load pushes, drawn with the load's overlay (study's amber) as overlay lines, so a direction picked by an edge,
// a face or an angle can be seen before Run, its length by the load's force (arrowShare, T4). A push onto a face
// (against its outward normal) ends at the face; a pull away from it starts there, so the arrow is outside the part
// either way.

import type { AimArrow, DisplayMesh, OverlayPlace } from "@fission/core";
import { angleVector, isAim, meshSize } from "./aim.ts";
import { directionOf, faceFacts, type AimNow } from "./run.ts";
import { isPressure, kilopascals, newtons, type Load } from "./study.ts";

/** An arrow's length as a share of the part's size (its display mesh's box diagonal), for a load of ARROW_FORCE_N. */
export const ARROW_SHARE = 0.2;

/** The force drawn ARROW_SHARE long, N. */
export const ARROW_FORCE_N = 100;

/** How much longer (as a share of the part's size) each tenfold force is drawn. */
export const ARROW_SHARE_PER_DECADE = 0.075;

/** The shortest and longest arrows, as shares of the part's size: 1 N and below, and 1,000,000 N (the most a load can be) and above. */
export const ARROW_SHARE_MIN = 0.05;
export const ARROW_SHARE_MAX = 0.5;

/**
 * An arrow's length for a load of `force` newtons, as a share of the part's size (T4, Ben's live-preview rule: a bigger
 * load looks bigger, also while its amount is typed). By the force's tenfolds, so every load from 1 N to the 1,000,000 N
 * cap is drawn longer than any smaller one and none runs off the screen: 1 N is 0.05, 10 N 0.125, 100 N 0.2, 1 kN
 * 0.275, 1,000,000 N 0.5. Below 1 N (or a force not worked out) the shortest; a pressure's total above 1,000,000 N the
 * longest. The amount itself is said in the load's words and the view's legend.
 */
export function arrowShare(force: number | null): number {
  if (force === null || !(force > 0)) return ARROW_SHARE_MIN;
  const share = ARROW_SHARE + ARROW_SHARE_PER_DECADE * Math.log10(force / ARROW_FORCE_N);
  return Math.min(ARROW_SHARE_MAX, Math.max(ARROW_SHARE_MIN, share));
}

/** The head's length as a share of the arrow's, and its half-width as a share of its own length. */
export const HEAD_SHARE = 0.25;
export const HEAD_HALF_WIDTH = 0.5;

type V = [number, number, number];
const add = (a: readonly number[], b: readonly number[], k = 1): V => [a[0] + k * b[0], a[1] + k * b[1], a[2] + k * b[2]];
const dot = (a: readonly number[], b: readonly number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/**
 * A point on face `face` of the mesh near its middle: the centroid of the face's triangle whose centroid is nearest the
 * face's area-weighted centroid (the area centroid of an L-shaped or ring face can lie off it); null for a face with no
 * triangles.
 */
export function pointOnFace(mesh: Pick<DisplayMesh, "positions" | "indices" | "triangle_faces">, face: number): V | null {
  const p = (i: number): V => [mesh.positions[3 * i], mesh.positions[3 * i + 1], mesh.positions[3 * i + 2]];
  const tris: { c: V; area: number }[] = [];
  mesh.triangle_faces.forEach((f, t) => {
    if (f !== face) return;
    const [a, b, c] = [0, 1, 2].map((k) => p(mesh.indices[3 * t + k]));
    const u = add(b, a, -1);
    const v = add(c, a, -1);
    const area = Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2;
    tris.push({ c: [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3], area });
  });
  if (tris.length === 0) return null;
  const total = tris.reduce((s, t) => s + t.area, 0);
  const mid: V = total > 0 ? (tris.reduce((s, t) => add(s, t.c, t.area), [0, 0, 0] as V).map((x) => x / total) as V) : tris[0].c;
  return tris.reduce((best, t) => (Math.hypot(...add(t.c, mid, -1)) < Math.hypot(...add(best, mid, -1)) ? t.c : best), tris[0].c);
}

/** Any unit vector square to unit vector d. */
function across(d: readonly number[]): V {
  const other: V = Math.abs(d[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
  const c: V = [d[1] * other[2] - d[2] * other[1], d[2] * other[0] - d[0] * other[2], d[0] * other[1] - d[1] * other[0]];
  const l = Math.hypot(...c);
  return [c[0] / l, c[1] / l, c[2] / l];
}

/** An arrow of length `len` along unit `d` touching the face at `at` (outward normal `n`): its shaft and two head lines. */
export function arrowLines(at: V, d: readonly number[], n: readonly number[], len: number): OverlayPlace[] {
  const onto = dot(d, n) <= 0; // pushes onto the face: the tip is at the face
  const tip = onto ? at : add(at, d, len);
  const tail = onto ? add(at, d, -len) : at;
  const e = across(d);
  const h = HEAD_SHARE * len;
  const back = add(tip, d, -h);
  return [
    { severity: "warning", from: tail, to: tip },
    { severity: "warning", from: tip, to: add(back, e, HEAD_HALF_WIDTH * h) },
    { severity: "warning", from: tip, to: add(back, e, -HEAD_HALF_WIDTH * h) },
  ];
}

/**
 * The arrows of a load on its faces found now (`faces` by index): along the load's direction on every face, or square
 * into each face for a pressure or a push "into" (only flat faces: a curved one draws no arrow, as Run refuses it). None
 * when the direction can't be worked out now (a lost face: said in words elsewhere).
 */
export function loadArrows(load: Load, faces: readonly number[], now: AimNow, name: string): OverlayPlace[] {
  // A pressure's force is the whole load's: kPa × mm² × 0.001 N on every face it pushes (each arrow as long).
  const pressure = kilopascals(load);
  const force = pressure === null ? newtons(load) : pressure * faces.reduce((sum, f) => sum + faceFacts(now.mesh, f).area, 0) * 0.001;
  const len = arrowShare(force) * meshSize(now.mesh);
  if (!(len > 0)) return [];
  const into = isPressure(load.unit) || load.direction === "into";
  const d = into ? null : directionOf(load.direction as Exclude<Load["direction"], "into">, now, name);
  if (d !== null && "refused" in d) return [];
  return faces.flatMap((f) => {
    const at = pointOnFace(now.mesh, f);
    const facts = faceFacts(now.mesh, f);
    if (at === null || facts.area === 0) return [];
    if (d === null) return facts.flat ? arrowLines(at, facts.normal.map((x) => -x), facts.normal, len) : [];
    return arrowLines(at, d, facts.normal, len);
  });
}

/**
 * The drag arrows of a study's loads (H5c3): one for each load aimed at an angle (not a pressure, which pushes square
 * into its faces), standing on its first face found now (pointOnFace) along the way it pushes, its id the load's. A
 * load with no face found has nowhere to stand, so no arrow (its words say to pick faces first).
 */
export function aimArrows(loads: readonly Load[], now: AimNow): AimArrow[] {
  return loads.flatMap((l) => {
    if (!isAim(l.direction) || l.direction.kind !== "angle" || isPressure(l.unit)) return [];
    for (const f of l.faces) {
      const at = now.found.get(f.ref.id);
      if (at?.status !== "found") continue;
      const foot = pointOnFace(now.mesh, at.face);
      if (foot !== null) return [{ id: l.id, foot, direction: angleVector(l.direction.around, l.direction.up) }];
    }
    return [];
  });
}
