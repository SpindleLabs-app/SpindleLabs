// The flat face an extrude is asked to go up to, as clicked in the view
// (Extrude's and Edit feature's Up to a face): its name, which is saved, its
// item's name for the panel, and the plane it lies in now for the preview.
// A face no name can follow, a curved one, or one of an item that isn't
// before the extrude is refused in words, and the pick goes on.

import { faceFeature } from "./face-sketch.ts";
import { hasOwnFaces, insertAt, type DesignDocument } from "./document.ts";
import type { FlatFace } from "./extrude-end.ts";
import { faceLabel } from "./face-extrude.ts";
import { COPY_FACE, sketchSpot } from "./face-pick.ts";
import { sceneHit, type Scene } from "./scene.ts";

export interface EndFace extends FlatFace {
  /** Its name, as the extrude saves it ("face:feature-2/end"). */
  to: string;
  /** What the panel calls it: "Face of Box 1". */
  label: string;
}

export const CURVED_END = "An extrude can only go up to a flat face, and this one is curved: pick a flat face.";
export const UNNAMED_END = "This face has no name of its own, so an extrude could not follow it: pick another face.";

/** Why a face of item `label` can't end an extrude made before that item. */
export const laterEnd = (label: string) => `This face is of ${label}, which comes after the extrude in the timeline: pick a face of an earlier item.`;

/** The item an extrude's `to` names, as the panel says it. */
export function endFaceLabel(doc: DesignDocument, to: string): string {
  const item = faceFeature(to);
  return faceLabel(doc.timeline.features.find((f) => f.id === item)?.provenance.self.label ?? "a deleted item");
}

/** The face `face` (the scene's joined numbering) as an end for extrude `id`, or for a new one put in at the marker (`id` null); null for no face of a body on screen. */
export function endFaceAt(doc: DesignDocument, scene: Scene | null, face: number, id: string | null): EndFace | { refused: string } | null {
  const spot = sketchSpot({ face, shift: false }, scene);
  if (spot === null || (spot.kind !== "face" && spot.kind !== "refused")) return null;
  const hit = sceneHit(scene!, "face", face)!;
  const { view } = scene!.bodies[hit.body];
  const normal = view.face_normals[hit.index];
  if (!normal) return { refused: CURVED_END };
  if (spot.kind === "refused") return { refused: spot.message === COPY_FACE ? COPY_FACE.replace("a sketch on it", "an extrude").replace("another face or a plane", "another face") : UNNAMED_END };
  const { plane: to, feature } = spot.face;
  const at = doc.timeline.features.findIndex((f) => f.id === feature);
  const place = id === null ? insertAt(doc) : doc.timeline.features.findIndex((f) => f.id === id);
  const item = doc.timeline.features[at];
  if (item === undefined || !hasOwnFaces(item)) return { refused: UNNAMED_END };
  if (at >= place) return { refused: laterEnd(item.id === id ? "the extrude itself" : item.provenance.self.label) };
  return { to, label: faceLabel(item.provenance.self.label), normal, point: view.face_centroids[hit.index] };
}
