// The solids drawn, as a saved file's mesh cache holds them (.spindle plan PR 5, docs/open-format/spec.md section 13):
// each shown body's id, its number in the browser, its faces' names, and the display mesh the kernel gave it. A cache
// only lets another reader show the design at once; what opens is always rebuilt from the history, and compared.

import type { BodyHandle, MountedWorkspace, SolidCacheBody } from "@fission/core";
import { shownReference, type Scene } from "./scene.ts";

/** A drawn body as the mesh cache holds it (open-format `MeshBody`). */
export type DrawnMesh = NonNullable<ReturnType<NonNullable<MountedWorkspace["drawnMeshes"]>>>["bodies"][number];

/**
 * Every body `scene` shows, in the order it shows them (the browser's build order): its id ("body:<item>", a Combine's
 * pieces numbered), its number (n in "Body n"), and its display mesh with each face's name as a reference to it holds
 * it (`shownReference`: its body's name, the design's once a Combine built), null for a face with no name of its own.
 * Hidden bodies are not drawn, so not listed: the history says which are hidden, and the cache shows what it shows.
 */
export function drawnMeshes(scene: Scene): DrawnMesh[] {
  return scene.bodies.map((b, at) => ({
    id: b.body,
    number: b.place,
    faces: Array.from({ length: b.view.faces }, (_, f) => shownReference(scene, at, "face", f)?.id ?? null),
    positions: b.view.mesh.positions,
    indices: b.view.mesh.indices,
    triangleFaces: b.view.mesh.triangle_faces,
  }));
}

/**
 * The same bodies, in the same order, as the kernel holds them for the save's solid cache (.spindle plan PR 5c): each
 * one's handle (`handles`, by body id, from the build `scene` was drawn from), id, number, and every face's and edge's
 * name as a reference to it holds it (`shownReference`), null for one with no name of its own (a Combine's result's
 * edges where the design names none: they carry held names only). Null when a shown body has no handle (the scene and the build disagree): then
 * no solid cache is written rather than one of other bodies.
 */
export function drawnSolids(scene: Scene, handles: Readonly<Record<string, BodyHandle>>): SolidCacheBody[] | null {
  const out: SolidCacheBody[] = [];
  for (const [at, b] of scene.bodies.entries()) {
    const handle = handles[b.body];
    if (handle === undefined) return null;
    out.push({
      handle,
      id: b.body,
      number: b.place,
      faceNames: Array.from({ length: b.view.faces }, (_, f) => shownReference(scene, at, "face", f)?.id ?? null),
      edgeNames: Array.from({ length: b.view.edges }, (_, e) => shownReference(scene, at, "edge", e)?.id ?? null),
    });
  }
  return out;
}
