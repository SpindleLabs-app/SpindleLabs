// A study looked up on the design as it is now (step T1): the body's faces
// and where every face the study holds is, asked of the geometry's owner
// through core's registry (`facesOf`, Design's face finder), never worked
// out here. Each hold or load whose face the last edit took away or split
// says so in words; nothing is dropped or moved to a guess.

import type { BodyFaces, BodyReference, FaceFound, Project, RepresentationRegistry } from "@fission/core";
import { aimFaces } from "./aim.ts";
import { isObject, isRef, offItsBody, pickKey, type PickKey } from "./picks.ts";
import { sentence } from "./sentence.ts";
import { heatGroups } from "./heat-study.ts";
import { mapFaces, studyFaces, type HeldFace, type TestStudy } from "./study.ts";

/** Who owns the geometry a study points at. */
export const GEOMETRY_OWNER = "design";

/** A study on the design now: the body's faces, each held face's place (by its `pickKey`), and the words for every face that can't be followed. */
export interface StudyNow {
  faces: BodyFaces;
  /** Each pick (`pickKey`) → where it is now. */
  found: ReadonlyMap<PickKey, FaceFound>;
  /** One sentence per hold or load face that can't be followed, in the study's order (holds, then loads). */
  lost: string[];
  /** The body a face shown is on, by its index: what a pick keeps. Absent on a part joined for a Run, where nothing is picked. */
  bodyAt?: (face: number) => BodyReference;
}

/** The study with every pick found now keeping its body: an older file's picks on joined bodies get theirs at the next edit. */
export function withBodies<S extends TestStudy>(study: S, now: StudyNow): S {
  return mapFaces(study, (f) => {
    const at = f.body === undefined ? now.found.get(pickKey(f)) : undefined;
    return at?.status === "found" && now.bodyAt ? { ...f, body: now.bodyAt(at.face) } : f;
  });
}

/**
 * The study with each face it holds called as the body calls it now: Design names a face by the way it faces, and numbers
 * those alike, so an edit can change what a face picked before is called. For drawing only; a face not found keeps the
 * name it was picked by.
 */
export function namedAsNow<S extends TestStudy>(study: S, now: Pick<StudyNow, "faces" | "found"> | null): S {
  if (now === null) return study;
  const walk = (x: unknown): unknown => {
    if (Array.isArray(x)) return x.map(walk);
    if (!isObject(x)) return x;
    if (isRef(x.ref, "face") && typeof x.label === "string") {
      const at = now.found.get(pickKey(x as unknown as HeldFace));
      return at?.status === "found" ? { ...x, label: now.faces.labels[at.face] ?? x.label } : x;
    }
    return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, walk(v)]));
  };
  return walk(study) as S;
}

/** Why one held face can't be followed, in words; null when it is found. */
export function lostWords(owner: string, face: HeldFace, found: FaceFound): string | null {
  if (found.status === "found") return null;
  if (found.status === "shared") return `${owner} is on ${face.label}, which now matches ${found.count} faces after the last edit, so it was not moved to any of them: pick the face you mean again.`;
  return `${owner} lost its face ${face.label}: ${found.why}. Pick a face again or take this one off.`;
}

/** The words for every lost or shared face of the study, holds first ("Held here"), then each load ("Load 2"); a heat study's by its groups' names ("Hold 1", "Heat 1", "Cooling 1"). */
export function studyLost(study: TestStudy, found: ReadonlyMap<PickKey, FaceFound>): string[] {
  const out: string[] = [];
  const say = (owner: string, faces: readonly HeldFace[]) => {
    for (const f of faces) {
      const where = found.get(pickKey(f));
      const w = where === undefined ? `${owner} lost its face ${f.label}: it was not looked up.` : lostWords(owner, f, where);
      if (w !== null) out.push(w);
    }
  };
  if (study.kind === "heat") {
    for (const g of heatGroups(study)) say(g.name, g.faces);
    return out;
  }
  for (const f of study.fixtures) say("Held here", f.faces);
  for (const [i, l] of study.loads.entries()) say(`Load ${i + 1}`, l.faces);
  for (const [i, l] of study.loads.entries())
    for (const f of aimFaces(l.direction)) {
      const w = aimLostWords(`Load ${i + 1}`, f, found.get(pickKey(f)));
      if (w !== null) out.push(w);
    }
  return out;
}

/**
 * Why a face a load's direction follows (H5c: one of an edge's two faces, or the face it is square to) can't be
 * followed, in words; null when it is found. The load is never turned to a guess: its direction is chosen again.
 */
export function aimLostWords(owner: string, face: HeldFace, found: FaceFound | undefined): string | null {
  if (found?.status === "found") return null;
  const why = found === undefined ? "it was not looked up" : found.status === "shared" ? `it now matches ${found.count} faces after the last edit, so the direction was not moved to any of them` : found.why;
  return `${owner}'s direction follows ${face.label}, which can't be followed: ${why}. Choose its direction again.`;
}

/**
 * The study's body and faces now, from its owner; refused in words for a
 * study with no body, or a body the design doesn't show or build now.
 */
export async function studyNow(registry: RepresentationRegistry, project: Project, study: TestStudy): Promise<StudyNow | { refused: string }> {
  if (study.body === null) return { refused: "Pick a body to test." };
  const held = studyFaces(study);
  let faces: BodyFaces;
  try {
    faces = await registry.facesOf(GEOMETRY_OWNER, project, study.body.ref, held.map((h) => h.ref));
  } catch (e) {
    return { refused: `${study.body.label} can't be tested now: ${sentence(e instanceof Error ? e.message : String(e))}` };
  }
  return studyOn(study, faces);
}

/**
 * The study on its own body's faces as their owner gave them for `studyFaces(study)` (in that order): each face's place
 * by its `pickKey`, and the words for every one lost, a face now on this body but picked on another among them. A pick with no body
 * kept is an older file's on joined bodies, so its words name the body it was on (study.ts `placedPicks`).
 */
export function studyOn(study: TestStudy, faces: BodyFaces): StudyNow {
  const body = study.body;
  if (body === null) return placed(study, faces);
  const found = studyFaces(study).map((h, i): FaceFound => {
    const at = faces.found[i];
    if (at?.status !== "found" || (h.body === undefined && !h.label.includes(" of "))) return at;
    const why = offItsBody(h, body, [body.label]);
    return why === null ? at : { status: "gone", why };
  });
  return { ...placed(study, { ...faces, found }), bodyAt: () => body.ref };
}

/** The study with its picks where `faces.found` says, taken as they are (in `studyFaces(study)`'s order). */
export function placed(study: TestStudy, faces: BodyFaces): StudyNow {
  const found = new Map(studyFaces(study).map((h, i) => [pickKey(h), faces.found[i]] as const));
  return { faces, found, lost: studyLost(study, found) };
}
