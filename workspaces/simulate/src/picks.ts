// Faces a TestLab study keeps (step T1, shared by the stress study in study.ts and the heat study in heat-study.ts
// since H4b): each by its stable name with the words it was picked by, read from a project file and checked, and
// tapped on or off. Nothing here knows a kind of study.

import type { FaceReference, StableId } from "@fission/core";

/** A face kept by its stable name, with the words it was called when picked, so a lost one can still be named. */
export interface HeldFace {
  ref: FaceReference;
  label: string;
}

export const isObject = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);
export const isRef = (x: unknown, kind: "face" | "body"): boolean => isObject(x) && x.kind === kind && typeof x.id === "string" && x.id !== "";

/** A list of kept faces as a file holds it, checked: refused in words (`where` names the hold or load) for anything else. */
export function readFaces(x: unknown, where: string): HeldFace[] {
  if (!Array.isArray(x)) throw new Error(`${where}: its faces are not a list`);
  return x.map((f, i) => {
    if (!isObject(f) || !isRef(f.ref, "face") || typeof f.label !== "string") throw new Error(`${where}: face ${i + 1} is not a face reference with a name`);
    const ref = f.ref as Record<string, unknown>;
    return { ref: { kind: "face", id: ref.id as StableId }, label: f.label };
  });
}

/** Adds the face to the faces, or takes it out when it is there (the same stable name): a tap on a picked face un-picks it. */
export function toggled(faces: readonly HeldFace[], face: HeldFace): HeldFace[] {
  return faces.some((f) => f.ref.id === face.ref.id) ? faces.filter((f) => f.ref.id !== face.ref.id) : [...faces, face];
}

/** The faces without the one of this stable name. */
/**
 * Where a group or load sits, in words to follow what it does: " on 1 face", " on 3 faces", and ", no face picked yet" when it has none
 * (UI review 2026-12-10 R3e: "10 N down on 0 faces" read like a fault).
 */
export const onFaces = (n: number): string => (n === 0 ? ", no face picked yet" : ` on ${n.toLocaleString("en")} ${n === 1 ? "face" : "faces"}`);

export const without = (faces: readonly HeldFace[], id: string): HeldFace[] => faces.filter((f) => f.ref.id !== id);
