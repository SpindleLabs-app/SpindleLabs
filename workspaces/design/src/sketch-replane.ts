// "Pick a new face" (bug-reports #44 item 2): a sketch put on another face or
// plane, with everything it is drawn with and everything built from it.
//
// The places a sketch can go to are the ones there where it comes in the
// timeline, not the ones on screen, which show the design at its end: the
// design is built again up to the item before the sketch (`placesFor`), and a
// click on the bodies shown is looked up there by the face's name
// (`placeUnder`). So a sketch is never put on something made after it, and it
// is placed with the frame the face had at its own place, as when it was drawn.
//
// The sketch then lies as one newly drawn there would (`replanedSketch`), its
// side with it, so an Extrude away from the old face goes away from the new
// one, and a cut into the old one cuts into the new one. Its own coordinates
// stay when its middle is then over the new face; else the drawing is moved,
// unturned, to the face's middle, so it never ends up beside the body. A
// sketch with points that follow a body (pinned, projected) isn't moved: those
// points say where it goes.
//
// A pin that names no feature is on the item whose face the sketch is on (as
// 0.26 wrote pins), so one kept through the change names that item from then
// on, and one on the new face's item stops naming it, as a new pin would be.

import type { Feature, KernelCalls, Plane, ViewportPick } from "@fission/core";
import { CONSTRUCT_REF } from "./construct-data.ts";
import { sketchInputs, type DesignDocument, type Sketch } from "./document.ts";
import { sketchSpot, type SketchSpot } from "./face-pick.ts";
import { faceFeature, isFacePlane, sketchMiddle } from "./face-sketch.ts";
import { inSketch } from "./face-edges.ts";
import { ownPoints } from "./own-points.ts";
import { rebuildTimeline, type BodyCache } from "./rebuild.ts";
import { joinBodies, shownBodies, type Scene } from "./scene.ts";
import { constructDrawn, sketchItem } from "./sketch.ts";

/** A place a sketch can go to: an origin plane, a construction plane, or a flat face with its middle and the corners of what is drawn of it. */
export type SketchPlace = Exclude<SketchSpot, { kind: "refused" | "face" }> | (Extract<SketchSpot, { kind: "face" }> & { middle: readonly number[]; mesh: readonly (readonly number[])[] });

/** The design up to just before sketch `id`: where its places are looked for. */
export function beforeSketch(doc: DesignDocument, id: string): DesignDocument {
  const at = doc.timeline.features.findIndex((f) => f.id === id);
  if (at < 0) throw new Error(`there is no sketch ${id} in the timeline`);
  return { ...doc, timeline: { ...doc.timeline, marker: at === 0 ? "start" : doc.timeline.features[at - 1].id } };
}

/** Every flat face sketch `id` can go on, by its name (face-sketch.ts `facePlane`, a piece's with its tag), as it is just before the sketch. */
export async function placesFor(doc: DesignDocument, id: string, cache: BodyCache, kernel: KernelCalls): Promise<Map<string, SketchPlace>> {
  const rolled = beforeSketch(doc, id);
  const build = await rebuildTimeline(rolled, cache, kernel);
  const scene = joinBodies(await shownBodies(rolled, build, cache), build);
  const places = new Map<string, SketchPlace>();
  scene.bodies.forEach(({ view }, b) => {
    const corners: number[][][] = Array.from({ length: view.faces }, () => []);
    view.mesh.triangle_faces.forEach((f, t) => {
      for (const i of view.mesh.indices.slice(3 * t, 3 * t + 3)) corners[f].push(view.mesh.positions.slice(3 * i, 3 * i + 3));
    });
    for (let f = 0; f < view.faces; f++) {
      const spot = sketchSpot({ face: scene.faceStart[b] + f, shift: false }, scene);
      if (spot?.kind === "face") places.set(spot.face.plane, { ...spot, middle: view.face_centroids[f], mesh: corners[f] });
    }
  });
  return places;
}

/** What a click on a face made after the sketch says. */
export const madeLater = (sketch: string): string => `This face isn't there yet where ${sketch} comes in the timeline: pick a face made before it, or a plane.`;

/** What a click on a construction plane made after the sketch says. */
const planeLater = (plane: string, sketch: string): string => `${plane} comes after ${sketch} in the timeline: pick a plane made before it, or a face.`;

/**
 * Where a click on the bodies on screen (`scene`, the design at its end) puts
 * sketch `id`: a plane, or the face of `places` the clicked one is now, by its
 * name, or, when it has since been cut in pieces, the whole face the piece is
 * of. Refused with words for a face a new sketch couldn't go on either
 * (`sketchSpot`) and for one made after the sketch; null for a click on nothing.
 */
export function placeUnder(doc: DesignDocument, id: string, places: ReadonlyMap<string, SketchPlace>, pick: ViewportPick, scene: Scene | null): SketchPlace | { kind: "refused"; message: string } | null {
  const spot = sketchSpot(pick, scene);
  const name = sketchItem(doc, id).provenance.self.label;
  if (spot?.kind === "construct") {
    const at = (x: string) => doc.timeline.features.findIndex((f) => f.id === x);
    return at(spot.item) > at(id) ? { kind: "refused", message: planeLater(doc.timeline.features[at(spot.item)].provenance.self.label, name) } : spot;
  }
  if (spot?.kind !== "face") return spot;
  return places.get(spot.face.plane) ?? places.get(spot.face.plane.split("#")[0]) ?? { kind: "refused", message: madeLater(name) };
}

/** How far to move the drawing in its own x and y so that its middle is over the face: nothing when it is already within the face's bounds. */
function ontoFace(content: Sketch, plane: Plane, place: Extract<SketchPlace, { kind: "face" }>): readonly [number, number] {
  if (content.points.length === 0 || content.pins !== undefined || content.projected !== undefined) return [0, 0];
  const at = (p: readonly number[]) => inSketch(p as [number, number, number], plane);
  const [x, y] = at(sketchMiddle(plane, ownPoints(content))!);
  const seen = place.mesh.map(at);
  const within = (v: number, k: 0 | 1) => v >= Math.min(...seen.map((p) => p[k])) && v <= Math.max(...seen.map((p) => p[k]));
  if (within(x, 0) && within(y, 1)) return [0, 0];
  const [mx, my] = at(place.middle);
  return [mx - x, my - y];
}

/** The document with sketch `id` on `place`, by the module comment's rules; its number, name and everything drawn in it kept. */
export function replanedSketch(doc: DesignDocument, id: string, place: SketchPlace): DesignDocument {
  const item = sketchItem(doc, id);
  const was = item.intent.parameters.plane;
  const { face: _face, drawn: _drawn, drawnOn: _drawnOn, pins: _pins, ...rest } = doc.sketches.find((s) => s.id === id)!;
  const old = doc.sketches.find((s) => s.id === id)!;
  let plane: string;
  let on: Feature | undefined;
  let laid: Pick<Sketch, "face" | "drawn" | "drawnOn"> = {};
  let shift: readonly [number, number] = [0, 0];
  if (place.kind === "face") {
    const { plane: frame, side, body } = place.drawn;
    plane = place.face.plane;
    laid = { face: { frame, side, ...(body && { body: { ...body, size: body.size ?? 1 } }), reversed: place.face.reversed } };
    shift = ontoFace(old, frame, place);
    on = doc.timeline.features.find((f) => f.id === place.face.feature);
  } else if (place.kind === "construct") {
    on = doc.timeline.features.find((f) => f.id === place.item);
    plane = `${CONSTRUCT_REF}${place.item}`;
    laid = constructDrawn(on!);
  } else plane = place.plane;

  const [before, now] = [was, plane].map((p) => (isFacePlane(p) ? faceFeature(p) : null));
  const pins = old.pins?.map(({ feature, ...pin }) => {
    const names = feature ?? before!;
    return names === now ? pin : { ...pin, feature: names };
  });
  const points = shift[0] === 0 && shift[1] === 0 ? old.points : old.points.map((p) => ({ ...p, x: p.x + shift[0], y: p.y + shift[1] }));
  const content: Sketch = { ...rest, points, ...laid, ...(pins && { pins }) };
  const label = on?.provenance.self.label;
  const where = place.kind === "face" ? `a face of ${label}` : place.kind === "construct" ? label! : `the ${plane} plane`;
  const moved: Feature = {
    ...item,
    intent: { ...item.intent, parameters: { ...item.intent.parameters, plane }, summary: `${item.intent.summary.split(" on ")[0]} on ${where}` },
    provenance: { ...item.provenance, from: on === undefined ? [] : [{ workspace: "design", id: on.id, label: label! }] },
  };
  moved.dependsOn = sketchInputs(moved, content);
  return {
    ...doc,
    sketches: doc.sketches.map((s) => (s === old ? content : s)),
    timeline: { ...doc.timeline, features: doc.timeline.features.map((f) => (f === item ? moved : f)) },
  };
}
