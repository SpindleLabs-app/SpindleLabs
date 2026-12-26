// Faces a TestLab study keeps (step T1, shared by the stress study in study.ts and the heat study in heat-study.ts
// since H4b): each by its stable name with the words it was picked by, read from a project file and checked, and
// tapped on or off. Nothing here knows a kind of study.

import type { BodyReference, FaceReference, StableId } from "@fission/core";

/** A face kept by its stable name, with the words it was called when picked, so a lost one can still be named. */
export interface HeldFace {
  ref: FaceReference;
  label: string;
  /**
   * The body it was picked on (version 9): a Combine, or taking one away, can move a face's name to another body, where
   * it is another face to the person. Absent only for an older file's pick on joined bodies that its name can't place.
   */
  body?: BodyReference;
}

/** What tells a study's picks apart: the face's stable name and the body it was picked on. */
export type PickKey = string & { readonly pick: unique symbol };
export const pickKey = (f: HeldFace): PickKey => (f.body === undefined ? f.ref.id : `${f.ref.id}@${f.body.id}`) as PickKey;
export const samePick = (a: HeldFace, b: HeldFace): boolean => pickKey(a) === pickKey(b);

/**
 * Why a pick whose name was found on the body `on` is not the face that was picked, in words; null when it is. A pick
 * with no body kept (an older file's) is only sure when the words it was picked by ("Top face of Body 2") name `on` and
 * no other of the bodies tested (`names`).
 */
export function offItsBody(pick: HeldFace, on: { ref: BodyReference; label: string }, names: readonly string[]): string | null {
  if (pick.body !== undefined) return pick.body.id === on.ref.id ? null : `it is on ${on.label} now, not on the body it was picked on`;
  return bodyNamed(pick.label, names) === on.label ? null : `it was picked in an older version of SpindleLabs that didn't keep which body it was on`;
}

/** The one of `names` that a joined pick's words end with ("Top face of Body 2"); null for none, or more than one. */
export function bodyNamed(label: string, names: readonly string[]): string | null {
  const named = names.filter((n) => label.endsWith(` of ${n}`));
  return named.length === 1 ? named[0] : null;
}

export const isObject = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);
export const isRef = (x: unknown, kind: "face" | "body"): boolean => isObject(x) && x.kind === kind && typeof x.id === "string" && x.id !== "";

/** A list of kept faces as a file of data `version` holds it, checked: refused in words (`where` names the hold or load) for anything else. */
export function readFaces(x: unknown, where: string, version: number): HeldFace[] {
  if (!Array.isArray(x)) throw new Error(`${where}: its faces are not a list`);
  return x.map((f, i) => {
    if (!isObject(f) || !isRef(f.ref, "face") || typeof f.label !== "string") throw new Error(`${where}: face ${i + 1} is not a face reference with a name`);
    const ref = f.ref as Record<string, unknown>;
    if (f.body === undefined) return { ref: { kind: "face", id: ref.id as StableId }, label: f.label };
    if (version < 9) throw new Error(`${where}: face ${i + 1} keeps the body it was picked on, which TestLab's data version ${version} never held`);
    if (!isRef(f.body, "body")) throw new Error(`${where}: face ${i + 1}'s body is not a body reference`);
    return { ref: { kind: "face", id: ref.id as StableId }, label: f.label, body: { kind: "body", id: (f.body as Record<string, unknown>).id as StableId } };
  });
}

/**
 * Adds the face to the faces, or takes it out when it is there: a tap on a picked face un-picks it. The same name picked
 * on another body before is a face this list lost, so the tap takes its place.
 */
export function toggled(faces: readonly HeldFace[], face: HeldFace): HeldFace[] {
  return faces.some((f) => samePick(f, face)) ? without(faces, face) : [...faces.filter((f) => f.ref.id !== face.ref.id), face];
}

/**
 * Where a group or load sits, in words to follow what it does: " on 1 face", " on 3 faces", and ", no face picked yet" when it has none
 * (UI review 2026-12-10 R3e: "10 N down on 0 faces" read like a fault).
 */
export const onFaces = (n: number): string => (n === 0 ? ", no face picked yet" : ` on ${n.toLocaleString("en")} ${n === 1 ? "face" : "faces"}`);

/** The faces without this pick. */
export const without = (faces: readonly HeldFace[], face: HeldFace): HeldFace[] => faces.filter((f) => !samePick(f, face));
