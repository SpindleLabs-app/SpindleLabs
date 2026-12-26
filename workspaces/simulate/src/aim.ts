// Which way a load pushes beyond the seven named directions (H5c, TestLab data version 6): along an edge of the part,
// square to one of its faces, or at an angle typed in degrees. Pure data, words and maths here; run.ts turns an aim
// into the kernel's force on the body as it is now, and the page picks the edge or face.
//
// - Along an edge: kept as the edge's two flat faces by their stable names (an edge has no stable name of its own in
//   TestLab's data, but the two faces it joins do), so the direction follows the design through edits: it is the cross
//   product of the two faces' outward normals as they are now, which runs along the line where the two planes meet.
//   `reversed` pushes the other way along it.
// - Square to a face: pushes into that face (against its outward normal), or straight out of it when `reversed`. The
//   face need not be one the load is on (a push on a top face square to the slanted side beside it).
// - At an angle: two angles in degrees, `around` from +X towards +Y in the level (XY) plane, −180 to 180, and `up` from
//   level towards +Z, −90 (straight down) to 90 (straight up). Kept as angles, not a vector: there is no zero vector to
//   refuse, and the whole-degree angles a person types or the arrow snaps to (H5c3) stay exact.

import type { DisplayMesh } from "@fission/core";
import { isObject, readFaces, samePick, type HeldFace } from "./picks.ts";

/** A load aimed along the edge where two flat faces meet (by their stable names, in the order kept). */
export interface EdgeAim {
  kind: "edge";
  faces: [HeldFace, HeldFace];
  reversed: boolean;
}

/** A load aimed square into a face (or straight out of it, `reversed`). */
export interface FaceAim {
  kind: "face";
  face: HeldFace;
  reversed: boolean;
}

/** A load aimed at an angle: `around` degrees from +X towards +Y, `up` degrees above level. */
export interface AngleAim {
  kind: "angle";
  around: number;
  up: number;
}

export type Aim = EdgeAim | FaceAim | AngleAim;

/** A named direction's angles (the seven named ones but "into", which has no single direction). */
export const NAMED_ANGLES: Readonly<Record<"down" | "up" | "+x" | "-x" | "+y" | "-y", { around: number; up: number }>> = {
  down: { around: 0, up: -90 },
  up: { around: 0, up: 90 },
  "+x": { around: 0, up: 0 },
  "-x": { around: 180, up: 0 },
  "+y": { around: 90, up: 0 },
  "-y": { around: -90, up: 0 },
};

/** Whether a direction is an aim (an object) rather than one of the named ones (a string). */
export const isAim = (d: unknown): d is Aim => isObject(d);

/** Cosine and sine of whole quarter turns exactly (cos 90° is 0, not 6e-17), anything else by Math. */
function cosSinDeg(deg: number): [number, number] {
  const q = deg / 90;
  if (Number.isInteger(q)) {
    const k = ((q % 4) + 4) % 4;
    return ([[1, 0], [0, 1], [-1, 0], [0, -1]] as [number, number][])[k];
  }
  const r = (deg * Math.PI) / 180;
  return [Math.cos(r), Math.sin(r)];
}

/** The unit vector of an angle aim: (cos up cos around, cos up sin around, sin up). */
export function angleVector(around: number, up: number): [number, number, number] {
  const [ca, sa] = cosSinDeg(around);
  const [cu, su] = cosSinDeg(up);
  return [cu * ca + 0, cu * sa + 0, su + 0]; // + 0: no −0 in a direction
}

/** A direction vector's angles (around in (−180, 180], 0 when straight up or down; up in [−90, 90]); null for no direction. */
export function vectorAngles(v: readonly number[]): { around: number; up: number } | null {
  const level = Math.hypot(v[0], v[1]);
  if (!(level > 0) && !(Math.abs(v[2]) > 0)) return null;
  const up = (Math.atan2(v[2], level) * 180) / Math.PI;
  if (!(level > 0)) return { around: 0, up };
  const around = (Math.atan2(v[1], v[0]) * 180) / Math.PI;
  return { around: around === -180 ? 180 : around, up };
}

/** An angle from +X as kept: wrapped into (−180, 180] (370° is 10°, −180° is 180°). */
export function wrapAround(deg: number): number {
  const w = deg - 360 * Math.floor((deg + 180) / 360); // [−180, 180)
  return w === -180 ? 180 : w;
}

/** The step a dragged arrow's angles snap to (H5c3), in degrees: the axes (0°, ±90°, 180°) are among its multiples. */
export const AIM_STEP = 15;

/**
 * An angle snapped to the nearest whole AIM_STEP; a half step exactly goes away from 0 (7.5° to 15°, −7.5° to −15°),
 * so the rule reads the same either side of 0. Never −0.
 */
export function snapAngle(deg: number): number {
  const steps = Math.round(Math.abs(deg) / AIM_STEP);
  return Math.sign(deg) * steps * AIM_STEP + 0;
}

/**
 * A dragged arrow's way (any vector) as an angle aim snapped to AIM_STEP in both angles: around wrapped into
 * (−180, 180] (so a snap to −180 is kept as 180), and 0 when the up snaps straight up or down (the around of a
 * vertical push means nothing, and the named "up" and "down" keep 0). Null for no direction or a number that isn't one.
 */
export function snapAim(v: readonly number[]): AngleAim | null {
  if (!v.slice(0, 3).every(Number.isFinite)) return null;
  const a = vectorAngles(v);
  if (a === null) return null;
  const up = snapAngle(a.up);
  return { kind: "angle", around: Math.abs(up) === 90 ? 0 : wrapAround(snapAngle(a.around)), up };
}

/** Why an aim can't be a load's, in words; null when it can. Only an angle can be out of range. */
export function aimRefusal(aim: Aim): string | null {
  if (aim.kind !== "angle") return null;
  if (!Number.isFinite(aim.around) || !Number.isFinite(aim.up)) return "Type the angles as numbers.";
  if (aim.around < -180 || aim.around > 180) return "The angle from +X goes from −180° to 180°.";
  if (aim.up < -90 || aim.up > 90) return "The angle up goes from −90° (straight down) to 90° (straight up).";
  return null;
}

const degrees = (x: number) => `${Number(x.toFixed(6)).toLocaleString("en", { maximumFractionDigits: 6 }).replace("-", "−")}°`;

/** An angle aim in words: "straight up", "level, towards +Y", "30° from +X towards −Y, 45° up". */
export function angleWords(around: number, up: number): string {
  if (up === 90) return "straight up";
  if (up === -90) return "straight down";
  const tilt = up === 0 ? "level" : up > 0 ? `${degrees(up)} up` : `${degrees(-up)} down`;
  const named: Record<string, string> = { "0": "towards +X", "180": "towards −X", "-180": "towards −X", "90": "towards +Y", "-90": "towards −Y" };
  const way = named[String(around)] ?? `${degrees(Math.abs(around))} from +X towards ${around > 0 ? "+Y" : "−Y"}`;
  return up === 0 ? `level, ${way}` : `${way}, ${tilt}`;
}

/**
 * An aim in words: "along the edge between Top face and Side 1", "square into Front face", "level, towards +Y". Aimed by
 * a face the part is `held` at, it is said from there ("straight away from Foot face"): "square into" the foot of a
 * handle reads as a push against the door it is pulled away from (bug-reports #67, T1-6).
 */
export function aimWords(aim: Aim, held: readonly HeldFace[] = []): string {
  if (aim.kind === "edge") return `along the edge between ${aim.faces[0].label} and ${aim.faces[1].label}${aim.reversed ? ", the other way" : ""}`;
  if (aim.kind === "face" && held.some((f) => samePick(f, aim.face))) return `${aim.reversed ? "straight towards" : "straight away from"} ${aim.face.label}`;
  if (aim.kind === "face") return `${aim.reversed ? "square out of" : "square into"} ${aim.face.label}`;
  return angleWords(aim.around, aim.up);
}

/** The faces an aim follows on the design (looked up with the study's own faces), each once. */
export function aimFaces(direction: unknown): HeldFace[] {
  if (!isAim(direction)) return [];
  if (direction.kind === "edge") return samePick(direction.faces[0], direction.faces[1]) ? [direction.faces[0]] : [...direction.faces];
  return direction.kind === "face" ? [direction.face] : [];
}

/** The direction with each face it follows changed by `to`. */
export function mapAimFaces<D>(direction: D, to: (f: HeldFace) => HeldFace): D {
  if (!isAim(direction)) return direction;
  if (direction.kind === "edge") return { ...direction, faces: [to(direction.faces[0]), to(direction.faces[1])] };
  return direction.kind === "face" ? { ...direction, face: to(direction.face) } : direction;
}

/** An aim as a file of data `version` keeps it, checked (`where` names the load); refused in words for anything else. */
export function readAim(x: Record<string, unknown>, where: string, version: number): Aim {
  if (x.kind === "edge") {
    if (!Array.isArray(x.faces) || x.faces.length !== 2) throw new Error(`${where} is aimed along an edge that is not two faces`);
    const [a, b] = readFaces(x.faces, where, version);
    if (a.ref.id === b.ref.id) throw new Error(`${where} is aimed along an edge between ${a.label} and itself`);
    if (typeof x.reversed !== "boolean") throw new Error(`${where}'s edge aim doesn't say which way along it`);
    return { kind: "edge", faces: [a, b], reversed: x.reversed };
  }
  if (x.kind === "face") {
    const [face] = readFaces([x.face], where, version);
    if (typeof x.reversed !== "boolean") throw new Error(`${where}'s face aim doesn't say into or out of it`);
    return { kind: "face", face, reversed: x.reversed };
  }
  if (x.kind === "angle") {
    if (typeof x.around !== "number" || typeof x.up !== "number") throw new Error(`${where}'s angles are not numbers`);
    const aim: AngleAim = { kind: "angle", around: x.around, up: x.up };
    const why = aimRefusal(aim);
    if (why !== null) throw new Error(`${where}: ${why}`);
    return aim;
  }
  throw new Error(`${where} is aimed by ${String(x.kind)}, not a way TestLab knows`);
}

/**
 * How near (a share of the part's size, its display mesh's box diagonal) a triangle's corner must be to a tapped edge's
 * line to count as on it, when finding the two faces the edge joins: 1e-5, far above the display mesh's single-
 * precision rounding (about 1e-7 of the part's size) and far below any face Design makes on purpose.
 */
export const ON_EDGE = 1e-5;

/** The size of a display mesh: its box's diagonal (mm). */
export function meshSize(mesh: Pick<DisplayMesh, "positions">): number {
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < mesh.positions.length; i += 3)
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k], mesh.positions[i + k]);
      hi[k] = Math.max(hi[k], mesh.positions[i + k]);
    }
  return lo[0] === Infinity ? 0 : Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
}

/**
 * The two faces edge `edge` of a display mesh joins (by face index, smaller first): every face with a triangle that has
 * two corners on the edge's first segment (within ON_EDGE of the part's size, at different places along it). Refused
 * in words for an edge not on the mesh, or one that isn't where exactly two faces meet.
 */
export function edgeFacesAt(mesh: Pick<DisplayMesh, "positions" | "indices" | "triangle_faces" | "edge_lines" | "edge_line_edges">, edge: number): [number, number] | { refused: string } {
  const k = mesh.edge_line_edges.indexOf(edge);
  if (k < 0) return { refused: "That edge isn't on the part shown: tap an edge of the part." };
  const a = mesh.edge_lines.slice(6 * k, 6 * k + 3);
  const b = mesh.edge_lines.slice(6 * k + 3, 6 * k + 6);
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const len = Math.hypot(d[0], d[1], d[2]);
  const tol = ON_EDGE * meshSize(mesh);
  if (!(len > tol)) return { refused: "That edge is too short to aim along: tap a longer edge." };
  const u = d.map((x) => x / len);
  /** Where corner i lies along the segment (mm from a), or null when it is off the edge's line or beyond its ends. */
  const along = (i: number): number | null => {
    const p = [mesh.positions[3 * i] - a[0], mesh.positions[3 * i + 1] - a[1], mesh.positions[3 * i + 2] - a[2]];
    const s = p[0] * u[0] + p[1] * u[1] + p[2] * u[2];
    const off = Math.hypot(p[0] - s * u[0], p[1] - s * u[1], p[2] - s * u[2]);
    return off <= tol && s >= -tol && s <= len + tol ? s : null;
  };
  const faces = new Set<number>();
  for (let t = 0; t < mesh.triangle_faces.length; t++) {
    const on = [0, 1, 2].map((c) => along(mesh.indices[3 * t + c])).filter((s): s is number => s !== null);
    if (on.length >= 2 && Math.max(...on) - Math.min(...on) > tol) faces.add(mesh.triangle_faces[t]);
  }
  if (faces.size !== 2) return { refused: faces.size < 2 ? "That edge doesn't join two faces of the part: tap another edge." : `That edge is where ${faces.size} faces meet, so it has no one direction of its own: tap another edge.` };
  const [f, g] = [...faces].sort((x, y) => x - y);
  return [f, g];
}
