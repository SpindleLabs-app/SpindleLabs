// What another workspace calls a body's faces (TestLab's holds and loads; representations.ts `lendBody`). An extruded
// part's faces carry names made from the sketch ("side:line-13"), which mean nothing to a person looking at the part, so
// a flat face is called by the way it faces, as the view cube has it ("Front face"), a curved one "Curved face". Faces
// called alike are numbered from the outside in: on an L-shaped bracket "Top face 1" is the highest, "Top face 2" the
// step below. Only words: the face itself is kept by its stable reference.

import type { BodyView, FaceReference } from "@fission/core";

/** Below this a normal's part along an axis is only round-off or a drawing's third decimal (ai-view.ts `facingWords` rounds the same). */
const STRAIGHT = 5e-4;
/** A part along an axis this large is named: 0.3 is 17° from square to that axis. */
const LEANS = 0.3;
/** Two places along a face's normal closer than this (mm) are level: the kernel's 10 nm twice over. */
const LEVEL = 2e-5;

const AXES = [
  ["top", "bottom", 2],
  ["back", "front", 1],
  ["right", "left", 0],
] as const;

/** A flat face's name by its outward unit normal: "Top face", "Sloped top-right face". */
export function facingName(normal: readonly number[]): string {
  const parts = (least: number) => AXES.flatMap(([plus, minus, k]) => (Math.abs(normal[k]) > least ? [normal[k] > 0 ? plus : minus] : []));
  const any = parts(STRAIGHT);
  if (any.length === 1) return `${any[0][0].toUpperCase()}${any[0].slice(1)} face`;
  return `Sloped ${parts(LEANS).join("-")} face`;
}

/** Each face's words, by face index: one with no reference of its own says so, by its number. */
export function faceNames(refs: readonly (FaceReference | null)[], view: Pick<BodyView, "face_normals" | "face_centroids" | "face_areas">): string[] {
  const names = refs.map((ref, i) => {
    if (ref === null) return `Face ${i + 1} (no name of its own)`;
    const n = view.face_normals[i];
    return n == null ? "Curved face" : facingName(n); // undefined from the kernel itself
  });
  const alike = new Map<string, number[]>();
  names.forEach((name, i) => refs[i] !== null && alike.set(name, [...(alike.get(name) ?? []), i]));
  for (const [name, faces] of alike) {
    if (faces.length === 1) continue;
    // How far out each lies the way it faces; a curved face has no one way, so those go by size alone.
    const out = (i: number) => (view.face_normals[i] ?? [0, 0, 0]).reduce((sum, x, k) => sum + x * view.face_centroids[i][k], 0);
    const place = new Map(faces.map((i) => [i, Math.round(out(i) / LEVEL)]));
    faces.sort((a, b) => place.get(b)! - place.get(a)! || view.face_areas[b] - view.face_areas[a] || a - b);
    faces.forEach((i, k) => (names[i] = `${name} ${k + 1}`));
  }
  return names;
}
