// What Design shows for the selection (step 17d): what the viewport draws
// in the selection colour, and the properties panel's rows. Pure, so both
// are unit-tested; workspace.ts applies them on every selection change.

import type { Feature, GeometryReference, ViewportHighlight } from "@fission/core";
import { bodyIdOf, bodyItem, builds, combineBodies, extrudeOperation, isCombineItem, ownShape, partFeature, type DesignDocument } from "./document.ts";
import { withSplits } from "./splits.ts";
import { readDesignReference, readProfileReference } from "./references.ts";
import { bodyOf, findInScene, resolveInScene, sceneHit, type Scene, type ShownBody } from "./scene.ts";
import { outlineSourceOf } from "./sketch.ts";

/**
 * The viewport highlight for these items on the bodies shown (`scene`,
 * scene.ts; null before any is built), in the joined mesh's numbering. A
 * selected body tints its faces; every shown body selected is the whole
 * highlight's `body`. Faces and edges no shown body has, bodies not shown,
 * and references not built by `designReference` (a profile among them: it
 * is not part of a body) draw nothing.
 */
export function highlightOf(items: readonly GeometryReference[], scene: Scene | null): ViewportHighlight {
  const highlight = { body: false, faces: [] as number[], edges: [] as number[] };
  if (scene === null) return highlight;
  const bodies = new Set<number>();
  for (const item of items) {
    const r = readDesignReference(item);
    if (r === null) continue;
    if (r.kind === "body") {
      const b = bodyOf(scene, item);
      if (b >= 0) bodies.add(b);
    } else {
      const i = resolveInScene(item, scene);
      if (i !== null) (r.kind === "face" ? highlight.faces : highlight.edges).push(i);
    }
  }
  if (bodies.size > 0 && bodies.size === scene.bodies.length) return { ...highlight, body: true };
  for (const b of [...bodies].sort((x, y) => x - y)) {
    for (let f = 0; f < scene.bodies[b].view.faces; f++) {
      const i = scene.faceStart[b] + f;
      if (!highlight.faces.includes(i)) highlight.faces.push(i);
    }
  }
  return highlight;
}

export interface SelectionRow {
  /** "Body 1", "Top face", "Side face of line-4", "Edge of Top and Front": the kind and its name; a profile's name. */
  name: string;
  /** The body's kind, or the face's surface or the edge's curve type, from the last built body. */
  type: string;
  /** The stable name, shown so the user sees what is stored. */
  id: string;
}

/** Said in place of a type the last built body cannot give. */
export const NOT_ON_BODY = "not on the current body";
/** Said in place of a type when the edit gave the item's name to more than one face or edge (step 25a4). */
export const NAME_SHARED = "matches more than one";
/** Said for a selected outline that is not one of the document's profiles. */
export const NOT_IN_DESIGN = "not in the design";

/** An escaped id read back ("a%3Ab" → "a:b"); one whose escapes are bad (only in a reference read from a file) as stored. */
function unescaped(id: string): string {
  try {
    return decodeURIComponent(id);
  } catch {
    return id;
  }
}

/** A face's name part in words: "top" → "Top", "side:line-4" → "Side of line-4". */
function faceWords(part: string): string {
  const [role, curve] = part.split(":");
  const word = role[0].toUpperCase() + role.slice(1);
  return curve === undefined ? word : `${word} of ${unescaped(curve)}`;
}

/** What a face or edge reference is called in the selection list and the note: "Top face", "Edge of Side of line-4 and Start". */
export function referenceLabel(ref: GeometryReference): string {
  const r = readDesignReference(ref);
  if (r === null || r.part === undefined) return ref.kind[0].toUpperCase() + ref.kind.slice(1);
  if (r.kind === "face") return `${faceWords(r.part)} face`;
  // 35f1e: an edge of a Combine's result names its two faces in full ("face:feature-1/top#…+face:feature-2/left;ends:…").
  const parts = r.pair ? r.part.split(";")[0].split("+").map((n) => n.split("#")[0].replace(/^face:[^/]+\//, "")) : r.part.split(/[+>]/);
  const [a, b] = parts;
  return `Edge of ${faceWords(a)} and ${faceWords(b)}`;
}

/**
 * One row per selected item, in selection order, from the bodies shown
 * (`scene`, null before the first build): a body is "Body n", its
 * browser row's number; a face or edge no shown body has, or a body not shown,
 * says so instead of a type. A profile or a sketch (25c1) is named from
 * `doc` as the browser names it, of type "outline"; one the document no
 * longer has (or a sketch with no curve left) says so.
 */
export function selectionRows(items: readonly GeometryReference[], scene: Scene | null, doc?: DesignDocument): SelectionRow[] {
  return items.map((item) => {
    if (item.kind === "outline") {
      const source = doc ? outlineSourceOf(item, doc) : null;
      return source ? { name: source.label, type: "outline", id: item.id } : { name: "Outline", type: NOT_IN_DESIGN, id: item.id };
    }
    const r = readDesignReference(item);
    if (!r) return { name: referenceLabel(item), type: NOT_ON_BODY, id: item.id };
    const b = scene === null ? -1 : bodyOf(scene, item);
    if (r.kind === "body") return b >= 0 ? { name: `Body ${scene!.bodies[b].place}`, type: "solid", id: item.id } : { name: "Body", type: scene ? NOT_ON_BODY : "…", id: item.id };
    // Where its name finds it (35f1e: across the design once a Combine built), and two or more faces carrying it.
    const found = b >= 0 ? findInScene(item, scene!) : null;
    const hit = found?.status === "found" ? sceneHit(scene!, r.kind as "face" | "edge", found.index) : null;
    const types = hit === null ? undefined : r.kind === "face" ? scene!.bodies[hit.body].view.face_types : scene!.bodies[hit.body].view.edge_types;
    const type = hit !== null && types ? types[hit.index] : undefined;
    if (type === undefined && found?.status === "shared") return { name: referenceLabel(item), type: NAME_SHARED, id: item.id };
    return { name: referenceLabel(item), type: type ?? (scene ? NOT_ON_BODY : "…"), id: item.id };
  });
}

/** What the properties panel's Feature and Body sections describe: a feature, and its body when one is shown. */
export interface PanelFocus {
  feature: Feature;
  /** Its body in the scene; null when none is shown (the feature failed, or no rebuild has drawn it yet). */
  body: ShownBody | null;
}

/**
 * What the Feature and Body sections describe: the feature of the newest
 * selected item that names one in `doc` (a body, or a face or edge of it),
 * with its body when shown; else the part the Parameters edit
 * (`partFeature`), with its body when shown, or when a Combine or Extrude
 * Join took the part's body in, the body holding it now (`holderOf`, SL #764
 * item 1); null with no part. A selected
 * body that did not build is described as having none, never by another
 * body's numbers (bug hunt 2026-10-19, finding 5). Items that name no
 * feature of `doc` (a sketch, a deleted feature) are passed over; a
 * ready-made shape's profile is of that shape.
 */
export function panelFocus(items: readonly GeometryReference[], scene: Scene | null, doc: DesignDocument): PanelFocus | null {
  const picked = selectedFocus(items, scene, doc);
  if (picked !== undefined) return picked;
  const part = partFeature(doc);
  if (part === null) return null;
  const own = scene?.bodies.find((b) => b.feature === part.id) ?? null;
  if (own !== null || scene === null) return { feature: part, body: own };
  // The part's body is not shown: a Combine or an Extrude Join after it took it in (SL #764 item 1). Describe the body
  // that holds it now, as a click on that body's row does, never dashes for a design that has a good body.
  const holder = holderOf(doc, scene, bodyIdOf(part.id), part.id);
  const feature = holder && doc.timeline.features.find((f) => f.id === holder.feature);
  return holder && feature ? { feature, body: holder } : { feature: part, body: null };
}

/**
 * The body shown in `scene` that now holds `body` (made by `after` or before
 * it), followed through the items after `after` in timeline order: a
 * Combine using it as a tool not kept hands it to its target, a Combine on
 * it as target keeps its id, an Extrude Join hands it to the joined body
 * (one of those it picked that is shown); null when none is shown (a Cut
 * that left only pieces of another id, a hidden body, a failed item).
 */
function holderOf(doc: DesignDocument, scene: Scene, body: string, after: string): ShownBody | null {
  const { features } = doc.timeline;
  let id = body;
  for (let i = features.findIndex((f) => f.id === after) + 1; i < features.length; i++) {
    const shown = scene.bodies.find((b) => b.body === id);
    if (shown) return shown;
    const f = features[i];
    const op = extrudeOperation(f);
    if (op !== null) {
      if (op.operation === "join" && withSplits(f, op.bodies).includes(id)) id = op.bodies.find((b) => scene.bodies.some((x) => x.body === b)) ?? op.bodies[0];
      continue;
    }
    if (!isCombineItem(f)) continue;
    const { target, tools, keepTools } = combineBodies(f);
    if (!keepTools && withSplits(f, tools).includes(id)) id = target;
  }
  return scene.bodies.find((b) => b.body === id) ?? null;
}

/** The feature the newest pick is of, or null: a sketch is of none, so no body's sizes or numbers are about it. */
export const pickedFeature = (items: readonly GeometryReference[], scene: Scene | null, doc: DesignDocument): Feature | null => selectedFocus(items, scene, doc)?.feature ?? null;

/** The selection's focus as `panelFocus` reads it, or undefined when no selected item names a feature of `doc`. */
function selectedFocus(items: readonly GeometryReference[], scene: Scene | null, doc: DesignDocument): PanelFocus | undefined {
  for (let i = items.length - 1; i >= 0; i--) {
    const r = readDesignReference(items[i]);
    // A ready-made shape's profile is that shape's: its boxes are the profile's sizes.
    const profile = readProfileReference(items[i]);
    const owner = profile === null ? undefined : doc.timeline.features.find((f) => ownShape(f) && f.intent.parameters.profile === profile);
    if (owner) return { feature: owner, body: scene?.bodies.find((b) => b.feature === owner.id) ?? null };
    const feature = r && doc.timeline.features.find((f) => f.id === r.featureId);
    if (!feature) continue;
    // A selected body is the scene's body of that id: one item can make several (a Combine's pieces), and a body
    // keeps its id when a later item (a Combine, a Move) is the one that made it last (#501).
    if (r!.kind === "body") return { feature, body: scene?.bodies.find((b) => b.body === items[i].id) ?? null };
    // A face or edge is described by the body the scene finds it on, never by the item in its name: a split-off piece's
    // faces keep the cut body's names, and the cut's walls are on every piece (SL #538 item 4). One the scene does not
    // find (gone, on a body not shown, or a name two share) is on no body it can name.
    const found = scene ? findInScene(items[i], scene) : null;
    const hit = found?.status === "found" ? sceneHit(scene!, r!.kind as "face" | "edge", found.index) : null;
    return { feature, body: hit === null ? null : scene!.bodies[hit.body] };
  }
  return undefined;
}

/**
 * The body the Parameters' size boxes and Shape choice describe and edit:
 * the one the Feature section describes (`panelFocus`) when it is a body
 * that builds, else the part (`partFeature`, the last body), as before
 * (bug hunt 2026-11-01: with Body 1 selected the boxes showed and changed
 * the last body); null with no part. A selected sketch or Move makes no
 * body of its own, so the boxes stay on the part.
 */
export function panelPart(items: readonly GeometryReference[], scene: Scene | null, doc: DesignDocument): Feature | null {
  // With nothing selected the boxes edit the part itself, even when the Feature section describes the body a Combine
  // put it into (SL #764 item 1): the boxes are the part's sizes.
  const f = selectedFocus(items, scene, doc)?.feature ?? null;
  return f !== null && ownShape(f) && builds(doc, f) ? f : partFeature(doc);
}

/**
 * What survives a rebuild (17e, by name from step 24c): a face or edge of
 * a shown body is kept while that body has a face or edge of that name,
 * whatever the kernel now numbers it (a resize, a corner moved, the
 * outline walked from another line), and dropped when its face is gone
 * (its sketch curve deleted, a box turned into a cylinder, which has no
 * front). One whose name the edit gave to two or more faces or edges is
 * dropped too and listed in `shared` (step 25a4): it is never moved to one
 * of them. Body references stay; references this function cannot read, or
 * to a feature with no body shown, are left alone (not Design's to judge
 * here). A profile (an outline reference Design built) is kept while
 * `outlineIds` has it: a change to a shape with no profile (a box), or a
 * sketch deleted or emptied (25c1), drops it. A body whose feature is no
 * longer in the timeline (`inTimeline`: deleted, or its insert undone) is
 * left out of both lists, with no note: the user took it away (hunt 11-01: a gone body stayed selected
 * and, its id given again, came back selected on a body never picked). So is a body
 * `hidden` says is hidden, and a face or edge of one not shown (issue #279: an
 * Undo that hid a selected body left it selected, unseen).
 */
export function survivors(
  items: readonly GeometryReference[],
  scene: Scene,
  outlineIds: readonly string[] = [],
  inTimeline: (featureId: string) => boolean = () => true,
  hidden: (bodyId: string) => boolean = () => false,
): { kept: GeometryReference[]; dropped: GeometryReference[]; shared: GeometryReference[]; followed: GeometryReference[] } {
  const kept: GeometryReference[] = [];
  const followed: GeometryReference[] = [];
  const dropped: GeometryReference[] = [];
  const shared: GeometryReference[] = [];
  for (const item of items) {
    const r = readDesignReference(item);
    // A hidden body (issue #279), or a face or edge of one, is not drawn: it leaves with no note, as hiding it by its eye clears the selection.
    if (item.kind === "body" && bodyItem(item.id) !== null && hidden(item.id)) continue;
    if (r && r.kind !== "body" && bodyOf(scene, item) < 0 && hidden(bodyIdOf(r.featureId))) continue;
    let keep = true;
    const profile = readProfileReference(item);
    if (profile !== null) keep = outlineIds.includes(profile);
    // A gone item's body, and its faces and edges too (view menu journey 2026-11-04: Delete left them selected).
    else if (r && !inTimeline(r.featureId)) continue;
    else if (r && r.kind !== "body" && bodyOf(scene, item) >= 0) {
      const found = findInScene(item, scene);
      keep = found.status === "found";
      if (found.status === "shared") shared.push(item);
      if (found.status === "found" && found.followed) followed.push(item);
    }
    (keep ? kept : dropped).push(item);
  }
  return { kept, dropped, shared, followed };
}

/**
 * The visible note for edges a rebuild kept on the only edge left between
 * their two faces though the faces at their ends changed (35f1e2, rule 5,
 * Ben's call: followed, never silently); "" when none were.
 */
export function followedNote(followed: readonly GeometryReference[]): string {
  if (followed.length === 0) return "";
  const many = followed.length > 1;
  return many
    ? `Kept in the selection: ${listed(followed.map(referenceLabel))}. The faces at their ends changed, but each is still the only edge between its two faces: check they are the edges you meant.`
    : `Kept in the selection: ${referenceLabel(followed[0])}. The faces at its ends changed, but it is still the only edge between its two faces: check it is the edge you meant.`;
}

/** "A", "A and B", "A, B and C". */
function listed(names: readonly string[]): string {
  return names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/**
 * The visible note for references a rebuild dropped ("" when none were);
 * `shared`, the ones among them whose name the edit gave to more than one
 * face or edge, are said apart, so the user knows to pick again. A
 * dropped outline is a profile's unless `sketches` (the ids of the sketches
 * whose outlines were selected, 25c1) says it was a sketch's.
 */
export function droppedNote(dropped: readonly GeometryReference[], shared: readonly GeometryReference[] = [], sketches: ReadonlySet<string> = new Set()): string {
  if (dropped.length === 0) return "";
  const isShared = (d: GeometryReference) => shared.some((s) => s.kind === d.kind && s.id === d.id);
  const outlineOf = (d: GeometryReference) => {
    const id = readProfileReference(d);
    return id === null ? null : sketches.has(id) ? "sketch" : "profile";
  };
  const names = dropped.map((d) => (outlineOf(d) !== null ? `the ${outlineOf(d)}` : referenceLabel(d)));
  const gone = dropped.filter((d) => d.kind !== "outline" && !isShared(d));
  const twice = dropped.filter(isShared);
  const one = (n: number, it: string, they: string) => (n === 1 ? it : they);
  const why = [
    ...(gone.length > 0 && twice.length === 0 ? ["The edit took them off the body, so they could not be followed."] : []),
    ...(gone.length > 0 && twice.length > 0 ? [`The edit took ${listed(gone.map(referenceLabel))} off the body, so ${one(gone.length, "it", "they")} could not be followed.`] : []),
    ...(twice.length > 0
      ? [
          `${listed(twice.map(referenceLabel))} now ${one(twice.length, "matches", "match")} more than one ${twice.every((d) => d.kind === "face") ? "face" : twice.every((d) => d.kind === "edge") ? "edge" : "face or edge"}, so ${one(twice.length, "it was", "they were")} not moved to any of them: pick again.`,
        ]
      : []),
    ...(dropped.some((d) => d.kind === "outline" && outlineOf(d) !== "sketch") ? ["The part has no profile now."] : []),
    ...(dropped.some((d) => outlineOf(d) === "sketch") ? ["The sketch is gone or has no curves now."] : []),
  ];
  return `Taken out of the selection: ${names.join(", ")}. ${why.join(" ")}`;
}
