// What Design hands to other workspaces, through the one representation
// registry in core: its features as exact Solids (and Meshes for targets
// that can't take solids), its profiles as exact Outlines.
//
// The Outline producer is generic: it takes any OutlineSource. Ready-made
// profiles are one kind; sketches (step 21b) register as another type with
// this same producer, so there is no sketch-only path.

import type { BodiesDrawn, BodyFaces, BodyReference, BodySpec, FaceFound, FaceReference, KernelCalls, LentBody, Outline, Plane, Producible, Producer, Project, RepresentationRegistry, SourceLookup } from "@fission/core";
import { colourOf } from "./body-colour.ts";
import { bodyFeatures, designBodies, failedIds, oldShapes } from "./browser.ts";
import { bodyHidden, bodyIdOf, bodyItem, bodyNumbers, buildingItems, isSketchExtrude, kernelHeld, profileLabel, readDesignDocument, type DesignDocument } from "./document.ts";
import { endSpec, endStls } from "./move-tool.ts";
import { BodyCache, rebuildTimeline } from "./rebuild.ts";
import { bodyWords } from "./body-uses.ts";
import { outline } from "./profiles.ts";
import { bodyReference, readDesignReference, profileReference, readProfileReference } from "./references.ts";
import { bodyOf, findInScene, joinBodies, sceneHit, shownBodies, shownReference, type Scene, type ShownBody } from "./scene.ts";
import { referenceLabel } from "./selection.ts";
import { sketchOutline, sketchPlane, sketchSide } from "./sketch.ts";
import { buildSpec } from "./spec.ts";

/** Anything in Design that is a closed 2D shape on a plane; a sketch's outline comes from the kernel, so it may be a promise. */
export interface OutlineSource extends Producible {
  plane: Plane;
  /** −1 when it is drawn and seen against the plane's normal (a sketch on a back or bottom face, `sketchSide`); left out otherwise. */
  side?: -1;
  outline(): Outline | Promise<Outline>;
}

/** Outline of any OutlineSource: profiles and sketches. */
export const outlineProducer: Producer = async (object) => {
  const source = object as OutlineSource;
  return { kind: "outline", plane: source.plane, ...(source.side === -1 && { side: -1 as const }), outline: await source.outline() };
};

/**
 * A feature's result, handed over by id. In a design with a Combine (or an
 * extrude with an operation) it also names its `body` (35f1f2d): a
 * Combine's result, each of its pieces and a copy of one have no spec of
 * their own, only the kernel holds them, so they are handed over from a
 * rebuild by body (`bodyNow`).
 */
export interface FeatureHandle extends Producible {
  type: "design.feature";
  document: DesignDocument;
  body?: string;
}

/** Whether a design's bodies are handed over by body (35f1f2d): it holds an item that makes pieces, or a Chamfer (44a-app2). */
const byBody = (document: DesignDocument) => document.timeline.features.some(kernelHeld);

/**
 * Body `body`'s spec where the timeline ends it, from one rebuild on a body
 * store of its own. A Combine's result has no spec: asked for one, it says
 * so in words, never a wrong body. A body the rebuild doesn't make is
 * refused in words. (Its triangles come from `bodyMeshes`.)
 */
async function bodyNow(kernel: KernelCalls, document: DesignDocument, body: string): Promise<BodySpec> {
  const cache = BodyCache.ofItsOwn(kernel);
  try {
    const build = await rebuildTimeline(document, cache, kernel);
    const built = build.bodies[body];
    if (built === undefined) throw new Error(`${bodyWords(document, body)} is not built`);
    // Named as the timeline's messages name it, never by its raw id, and not only as a Combine's (a Chamfer, Shell or Pattern too): SL #820.
    if (built.spec === null) throw new Error(`${bodyWords(document, body)} was shaped by a Combine or another tool, so only the kernel holds it: it is handed over as a mesh, not as an exact solid`);
    return built.spec;
  } finally {
    await cache.close();
  }
}

/** Every body the timeline ends with, by body id, as triangles, from one rebuild on a body store of its own (issue #487). */
async function bodyMeshes(kernel: KernelCalls, document: DesignDocument): Promise<Map<string, { positions: number[]; indices: number[] }>> {
  const cache = BodyCache.ofItsOwn(kernel);
  try {
    const build = await rebuildTimeline(document, cache, kernel);
    const meshes = new Map<string, { positions: number[]; indices: number[] }>();
    for (const [body, built] of Object.entries(build.bodies)) {
      const { mesh } = await cache.view(built.handle);
      meshes.set(body, { positions: [...mesh.positions], indices: [...mesh.indices] });
    }
    return meshes;
  } finally {
    await cache.close();
  }
}

/**
 * Design's objects that other workspaces can take: each profile, each
 * sketch (its outline found by `kernel` when asked for, never stored) and
 * every solid feature that builds, in build order (25c1; none for a design
 * with no body, 24f4).
 */
export function designObjects(document: DesignDocument, kernel: KernelCalls): (OutlineSource | FeatureHandle)[] {
  const profiles: OutlineSource[] = document.profiles.map((p) => ({
    type: "design.profile",
    id: p.id,
    plane: p.plane,
    outline: () => outline(p.kind, p.width, p.depth),
  }));
  const sketches: OutlineSource[] = document.sketches.map((s) => ({
    type: "design.sketch",
    id: s.id,
    plane: sketchPlane(document, s.id),
    ...(sketchSide(document, s.id) === -1 && { side: -1 as const }),
    outline: () => sketchOutline(kernel, document, s.id),
  }));
  // Every body shown, not only the part's (25c1); a design with no body (24f4) offers no solid.
  const solids: FeatureHandle[] = bodyFeatures(document).map((f) => ({ type: "design.feature", id: f.id, document, ...(byBody(document) && { body: bodyIdOf(f.id) }) }));
  return [...profiles, ...sketches, ...solids];
}

/**
 * How a link another workspace holds finds what it points at in Design
 * (step 25a4), after every rebuild: an object by its id (a profile, a
 * sketch, a body that builds), and a body, face or edge by its stable name on the
 * bodies shown (`scene`, null before the first build), never by the
 * kernel's index. A face or edge found delivers the solid of the body it
 * is on (its feature's), the link keeping the name of which face; one the
 * edit took off its body, or a body not shown, is gone (null, so the link
 * warns); one whose name the edit gave to two or more faces or edges says
 * so and is never moved to one of them. Sources from other workspaces are
 * not Design's to find (null).
 */
export function designLookup(document: DesignDocument, scene: Scene | null, kernel: KernelCalls): SourceLookup {
  // In a design with a Combine, by the body found (a Combine's piece's item is the Combine, which makes no body of its own).
  const solidOf = (featureId: string, body: string): FeatureHandle => ({ type: "design.feature", id: featureId, document, ...(byBody(document) && { body }) });
  return (source) => {
    if (source.origin.workspace !== "design") return null;
    if (source.kind === "object") {
      const object = designObjects(document, kernel).find((o) => o.id === source.origin.id) ?? null;
      // A body the last rebuild failed is not shown, so a link to it is gone until it builds again.
      return object?.type === "design.feature" && scene !== null && !scene.bodies.some((b) => b.feature === object.id) ? null : object;
    }
    const { ref } = source;
    const profile = readProfileReference(ref);
    if (profile !== null) return designObjects(document, kernel).find((o) => o.type === "design.profile" && o.id === profile) ?? null;
    if (scene === null || readDesignReference(ref) === null) return null;
    const b = bodyOf(scene, ref);
    if (b < 0) return null;
    if (ref.kind === "body") return solidOf(scene.bodies[b].feature, scene.bodies[b].body);
    const found = findInScene(ref, scene);
    if (found.status === "shared") return { unresolved: `now matches more than one ${ref.kind} after the last edit, so it was not moved to any of them` };
    return found.status === "found" ? solidOf(scene.bodies[b].feature, scene.bodies[b].body) : null;
  };
}

/**
 * Body `body`'s faces as the design names them now (TestLab's picks), from
 * one rebuild on a body store of its own, and where each of `refs` is: the
 * same scene, names and finding Design's own selection and links use
 * (`shownReference`, `findInScene`), so a face held in another workspace
 * follows an edit exactly as one held here does. A reference found on
 * another body is gone from this one, said so. A body the design doesn't
 * show (hidden, failed, deleted) is refused in words.
 */
export async function bodyFaces(kernel: KernelCalls, project: Project, body: BodyReference, refs: readonly FaceReference[]): Promise<BodyFaces> {
  return lendBody(kernel, project, body, refs, async (lent) => lent.faces);
}

/**
 * Body `body` built now on a body store of its own, with its faces as `bodyFaces` gives them, lent to `use` (TestLab's
 * Run, core's `withBody`): the handle is the one the faces were read from, so a face index found is the kernel's own
 * on it. Every body the rebuild made is freed once `use` settles, however it ends.
 */
export async function lendBody<T>(kernel: KernelCalls, project: Project, body: BodyReference, refs: readonly FaceReference[], use: (lent: LentBody) => Promise<T>): Promise<T> {
  const document = readDesignDocument(project.workspaces.design);
  if (bodyItem(body.id) === null) throw new Error(`${JSON.stringify(body.id)} is not a body of the design`);
  if (bodyHidden(document, body.id)) throw new Error("it is hidden in Design: show it there to pick its faces");
  const cache = BodyCache.ofItsOwn(kernel);
  try {
    const build = await rebuildTimeline(document, cache, kernel);
    const scene = joinBodies(await shownBodies(document, build, cache), build);
    const b = scene.bodies.findIndex((x) => x.body === body.id);
    const built = build.bodies[body.id];
    if (b < 0 || built === undefined) throw new Error("the design doesn't build it now");
    const view = scene.bodies[b].view;
    const faces = Array.from({ length: view.faces }, (_, i) => shownReference(scene, b, "face", i) as FaceReference | null);
    // A face whose name finds a face elsewhere (a later copy of a pattern carries the first copy's names) can't be held: the
    // hold would land there (bug-reports #79, M6-1).
    faces.forEach((f, i) => {
      if (f === null) return;
      const at = findInScene(f, scene);
      const hit = at.status === "found" ? sceneHit(scene, "face", at.index) : null;
      if (hit !== null && (hit.body !== b || hit.index !== i)) faces[i] = null;
    });
    const labels = faces.map((f, i) => (f === null ? `Face ${i + 1} (no name of its own)` : referenceLabel(f)));
    const found = refs.map((ref): FaceFound => {
      const f = findInScene(ref, scene);
      if (f.status === "shared") return { status: "shared", count: f.count };
      if (f.status === "gone") return { status: "gone", why: "the last edit took it off the body" };
      const hit = sceneHit(scene, "face", f.index);
      if (hit === null || hit.body !== b) return { status: "gone", why: "it is on another body now" };
      // A hold or load on it would be tested on another area than was picked, so it is said, never followed (bug-reports #79, M6-7).
      if (f.resized === "split") return { status: "gone", why: "the last edit cut it into pieces" };
      if (f.resized === "whole") return { status: "gone", why: "it is part of a bigger face, or a different size, after the last edit" };
      return { status: "found", face: hit.index };
    });
    const m = view.mesh;
    const got: BodyFaces = { mesh: { positions: [...m.positions], normals: [...m.normals], indices: [...m.indices], triangle_faces: [...m.triangle_faces], edge_lines: [...m.edge_lines], edge_line_edges: [...m.edge_line_edges] }, faces, labels, found, inputs: document.timeline.features.map((f) => f.id) };
    return await use({ handle: built.handle, faces: got });
  } finally {
    await cache.close();
  }
}

/** The name Design's flat outlines (profiles and sketches) are listed under, for Laser: `registry.objectsOf(DESIGN_OUTLINES, project)`. */
export const DESIGN_OUTLINES = "design:outlines";

/** Says what Design produces. `kernel` builds meshes. */
/**
 * What each design's last rebuild said (`failedIds`: the failed items, a mark for each body an Extrude Join left alone, the
 * numbered pieces it did not make), by the project's own Design data. The lister and the STL producer read it, so other
 * workspaces are handed the bodies Design shows (SL #761); data nobody has rebuilt yet is read from the data alone.
 */
const rebuilt = new WeakMap<object, ReadonlySet<string>>();
/** The failed set the lister read for each design it listed, so that design's STL files are made for those bodies. */
const listedWith = new WeakMap<DesignDocument, ReadonlySet<string>>();
const NO_FAILED: ReadonlySet<string> = new Set();

/** Design says what its rebuild of `data` (the design in the project) found: its failed set, as the workspace works it out. */
export function noteRebuild(data: object, failed: ReadonlySet<string>): void {
  rebuilt.set(data, failed);
}

/** The bodies Design's own last rebuild showed, and the design data it was for: only the last, so an old design's meshes aren't held. */
let lastShown: { data: object; bodies: readonly ShownBody[] } | null = null;

/** Design says which bodies its rebuild of `data` shows, so another workspace can draw them without a rebuild of its own (`drawnBodies`). */
export function noteShown(data: object, bodies: readonly ShownBody[]): void {
  lastShown = { data, bodies };
}

/**
 * Every body the design shows now, side by side in one mesh (TestLab's part to pick): what Design's own last rebuild
 * showed when it was of this very design, else one rebuild on a body store of its own. Hidden and failed bodies are not in it.
 */
export async function drawnBodies(kernel: KernelCalls, project: Project): Promise<BodiesDrawn> {
  const data = project.workspaces.design as object;
  const document = readDesignDocument(data);
  const drawn = (bodies: readonly ShownBody[]): BodiesDrawn => ({
    mesh: joinBodies(bodies).mesh,
    bodies: bodies.map((b) => ({ ref: bodyReference(b.body) as BodyReference, faces: b.view.faces })),
  });
  if (lastShown !== null && lastShown.data === data) return drawn(lastShown.bodies);
  const cache = BodyCache.ofItsOwn(kernel);
  try {
    return drawn(await shownBodies(document, await rebuildTimeline(document, cache, kernel), cache));
  } finally {
    await cache.close();
  }
}

/** The rebuild `settled` is making of each design no one had rebuilt, so two asks share it. */
const settling = new WeakMap<object, Promise<void>>();

export function registerDesign(registry: RepresentationRegistry, kernel: KernelCalls): void {
  registry.registerProducer("design.profile", "outline", outlineProducer);
  registry.registerProducer("design.sketch", "outline", outlineProducer);
  const spec = (o: Producible) => {
    const { document, body } = o as FeatureHandle;
    if (body !== undefined) return bodyNow(kernel, document, body);
    const feature = document.timeline.features.find((f) => f.id === o.id);
    if (!feature) throw new Error(`feature ${o.id} is not in the design`);
    // An extrude of a sketch asks the kernel for the outline, now.
    return endSpec(kernel, document, feature); // where the timeline puts it: moved by any Move (35e2b)
  };
  // What Slice (and any workspace that takes bodies) can list: every body shown (not hidden by its eye), by its browser name.
  registry.registerLister("design", (project) => {
    let doc: DesignDocument;
    try {
      doc = readDesignDocument(project.workspaces.design);
    } catch {
      return []; // no Design data yet, or data that does not read: nothing to offer
    }
    const failed = rebuilt.get(project.workspaces.design as object) ?? NO_FAILED;
    listedWith.set(doc, failed);
    const numbers = bodyNumbers(doc);
    const seen = new Set<string>();
    // With a Combine, each body by itself (35f1f2d: a Combine's pieces share their item); else by its item, as before.
    const pieces = byBody(doc);
    return designBodies(doc, failed).flatMap(({ body, feature }) => {
      const key = pieces ? body : feature.id;
      if (bodyHidden(doc, body) || seen.has(key)) return [];
      seen.add(key);
      const colour = colourOf(doc, body);
      return [{ type: "design.feature", id: feature.id, document: doc, label: `Body ${numbers.get(body) ?? "?"}`, ref: bodyReference(body) as BodyReference, ...(colour !== null && { colour }), ...(pieces && { body }) }];
    });
  });
  // A design no one has rebuilt yet (a reload, an Open or an Undo while another workspace is on screen: app bug hunt
  // 2026-11-18, C-1) is rebuilt here, on a body store of its own, and what it found noted as Design notes its own; an
  // answer Design itself notes meanwhile is kept, never replaced. Data that does not read lists nothing anyway.
  registry.registerSettler("design", (project) => {
    const data = project.workspaces.design;
    if (typeof data !== "object" || data === null || rebuilt.has(data)) return Promise.resolve();
    let doc: DesignDocument;
    try {
      doc = readDesignDocument(data);
    } catch {
      return Promise.resolve();
    }
    const running = settling.get(data);
    if (running) return running;
    const work = (async () => {
      const cache = BodyCache.ofItsOwn(kernel);
      try {
        const build = await rebuildTimeline(doc, cache, kernel);
        if (!rebuilt.has(data)) rebuilt.set(data, failedIds(doc, build.results, new Set(Object.keys(build.bodies))));
      } finally {
        settling.delete(data);
        await cache.close();
      }
    })();
    settling.set(data, work);
    return work;
  });
  // The sketches an extrude now builds from that have a circle tagged with a fit (fit-tag.ts), by their names: the bodies
  // have it at the size typed, whatever fit it is for (bug-reports #37).
  const fittedSketches = (doc: DesignDocument): string[] => {
    const used = new Set([...buildingItems(doc)].filter(isSketchExtrude).flatMap((f) => f.dependsOn));
    const fitted = new Set(doc.sketches.filter((s) => used.has(s.id) && s.curves.some((c) => c.kind === "circle" && c.fit !== undefined)).map((s) => s.id));
    return doc.timeline.features.filter((f) => fitted.has(f.id)).map((f) => f.provenance.self.label);
  };
  // What that list leaves out, for a workspace that takes it to say so (SL #761 follow-up): the timeline items the last
  // rebuild failed, by their names in the timeline, and the built bodies their eyes hide, by their browser names.
  registry.registerLeftOut("design", (project) => {
    let doc: DesignDocument;
    try {
      doc = readDesignDocument(project.workspaces.design);
    } catch {
      return { failed: [], hidden: [] };
    }
    const failed = rebuilt.get(project.workspaces.design as object) ?? NO_FAILED;
    const numbers = bodyNumbers(doc);
    const hidden = designBodies(doc, failed).flatMap(({ body }) => (bodyHidden(doc, body) && numbers.has(body) ? [numbers.get(body)!] : [])).sort((a, b) => a - b);
    const unfitted = fittedSketches(doc);
    const old = oldShapes(doc, failed);
    return { failed: doc.timeline.features.filter((f) => failed.has(f.id)).map((f) => f.provenance.self.label), hidden: hidden.map((n) => `Body ${n}`), ...(old.length > 0 && { old }), ...(unfitted.length > 0 && { unfitted }) };
  });
  // What Laser (and any workspace that takes flat shapes) can list: every ready-made profile and every sketch with
  // curves that the design builds now, by its name in the browser, as exact outlines (a sketch's found by the kernel when
  // delivered, so an open one is refused then, in words). A lister of its own, so the bodies' list stays bodies.
  // Suppressed, or rolled back past the marker, a shape is not in the design DesignLab shows, so it is never cut
  // (bug-reports #41); a profile is there while an item made from it builds.
  registry.registerLister(DESIGN_OUTLINES, (project) => {
    let doc: DesignDocument;
    try {
      doc = readDesignDocument(project.workspaces.design);
    } catch {
      return [];
    }
    const building = [...buildingItems(doc)];
    const items = new Map(building.map((f) => [f.id, f]));
    const inUse = new Set(building.flatMap((f) => f.dependsOn));
    // Each picked in the one selection as Design picks it (its outline's reference), so a part picked in Laser is the
    // profile or sketch picked in Design and back (L1b3).
    const selectAs = (id: string) => (/^[^:/]+$/.test(id) ? { selectAs: profileReference(id) } : {});
    return designObjects(doc, kernel).flatMap((o) => {
      if (o.type === "design.profile") {
        const p = doc.profiles.find((x) => x.id === o.id);
        return p && inUse.has(p.id) ? [{ ...o, label: profileLabel(p), ...selectAs(o.id) }] : [];
      }
      if (o.type !== "design.sketch") return [];
      const sketch = doc.sketches.find((x) => x.id === o.id);
      const item = items.get(o.id);
      if (!sketch || sketch.curves.length === 0 || !item) return [];
      return [{ ...o, label: item.provenance.self.label, ...selectAs(o.id) }];
    });
  });
  // Where a body's faces are now, by name (TestLab's held and pushed faces).
  registry.registerFaceFinder("design", (project, body, refs) => bodyFaces(kernel, project, body, refs));
  // Every body at once, to click one (TestLab's part to test).
  registry.registerBodiesDrawer("design", (project) => drawnBodies(kernel, project));
  registry.registerBodyLender("design", (project, body, refs, use) => lendBody(kernel, project, body, refs, use));
  // A body's exact STL file from the kernel (the file the slicer reads, a Combine's pieces too), as data: the files of every
  // body shown are made together, once for the design as it stands, since a Combine's rebuild is the costly part.
  // Kept with the failed set they were made for: a list read again after a rebuild was noted (the same design) gets files
  // for the bodies it lists, never the ones an earlier list guessed (C-1: every Slice then failed until an edit).
  const stlFiles = new WeakMap<DesignDocument, { failed: ReadonlySet<string>; made: Promise<Map<string, Uint8Array>> }>();
  const stlOf = async (o: Producible): Promise<Uint8Array> => {
    const { document, body } = o as FeatureHandle;
    const failed = listedWith.get(document) ?? NO_FAILED;
    let made = stlFiles.get(document)?.failed === failed ? stlFiles.get(document)!.made : undefined;
    if (!made) {
      const bodies = designBodies(document, failed).filter((b) => !bodyHidden(document, b.body));
      const making = endStls(kernel, document, bodies.map((b) => ({ ...b, name: "body" }))).then((files) => new Map(bodies.map((b, i) => [b.body, files[i].bytes])));
      made = making;
      stlFiles.set(document, { failed, made: making });
      making.catch(() => {
        if (stlFiles.get(document)?.made === making) stlFiles.delete(document); // a failed build is tried again next time
      });
    }
    const bytes = (await made).get(body ?? bodyIdOf(o.id));
    if (!bytes) throw new Error(`${body ?? o.id} is not a body of the design that is shown`);
    return bytes;
  };
  registry.registerProducer("design.feature", "data", async (o) => ({ kind: "data", values: { format: "stl", bytes: await stlOf(o) } }));
  registry.registerProducer("design.feature", "solid", async (o) => ({ kind: "solid", spec: await spec(o) }));
  // Every body's triangles from one rebuild of the design as it stands (issue #487): the Slice page asks for each body on
  // its plate in turn, and a rebuild each made a plate of 11 bodies cost 11 rebuilds (~15 s), long enough for an Open to
  // start another read beside it. Kept for the last design asked about only, so an old design's triangles are not held.
  let lastMeshes: { document: DesignDocument; made: Promise<Map<string, { positions: number[]; indices: number[] }>> } | null = null;
  const meshOf = async (document: DesignDocument, body: string) => {
    let made = lastMeshes?.document === document ? lastMeshes.made : undefined;
    if (!made) {
      const making = bodyMeshes(kernel, document);
      made = making;
      lastMeshes = { document, made: making };
      making.catch(() => {
        if (lastMeshes?.made === making) lastMeshes = null; // a failed build is tried again next time
      });
    }
    const mesh = (await made).get(body);
    if (!mesh) throw new Error(`${bodyWords(document, body)} is not built`);
    return { positions: [...mesh.positions], indices: [...mesh.indices] };
  };
  registry.registerProducer("design.feature", "mesh", async (o) => {
    const { document, body } = o as FeatureHandle;
    if (body !== undefined) return { kind: "mesh", ...(await meshOf(document, body)) };
    const view = await buildSpec(kernel, await spec(o));
    return { kind: "mesh", positions: view.mesh.positions, indices: view.mesh.indices };
  });
}
