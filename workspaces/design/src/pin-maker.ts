// Which timeline item a pin or a projection on a body hangs on (bug-reports
// #43), and what it is on when the name it holds is not there word for word.
//
// A body changed by a Combine, an operation extrude, a Chamfer or a Shell is
// that item's as it is shown (scene.ts `madeBy`), but most of its corners and
// edges were there before: a roof drawn on the walls' four top corners has
// nothing to do with the door cut below them. Its pins used to name the door
// cut, so suppressing the cut greyed the roof and deleting it broke every
// link. A held name (design-edges.ts) says which faces meet at the corner or
// along the edge, and each face's name says whose it is, so the item is read
// off the name (`pinMaker`):
// - every face one item's: that item. A boolean never makes an edge between
//   two faces of one of its inputs: every new edge has a face of each.
// - faces of several items: the item that first put them on one body (the Cut
//   whose tool's side meets the top).
// - anything less plain (an input used twice, a copy joined to its own source,
//   a name with no faces in it, an edge of a face cut in pieces): the item
//   that last changed the body, as before.
//
// The rebuild finds a held name on any body whatever made it, so only what the
// sketch depends on changes. Two names are not there word for word and are
// found by the faces meeting there instead (`cornerByFaces`, `edgeByFaces`):
// a pin made before a Cut was put in earlier in the timeline (it holds the
// plain body's own name, and the changed body has none of those), and a corner
// of a face that has since been cut in pieces, or is whole again. Only one
// such corner or edge is ever taken; three flat faces meet at one point and
// two along one line, so with flat faces it can be no other. Where a round
// side is involved two faces can meet twice, so a side's upright edge or its
// corner is then left where it was, with the usual warning.

import type { Feature } from "@fission/core";
import type { NamedBody } from "./boolean-names.ts";
import { isHeldDesignName, ruleFiveName } from "./design-edges.ts";
import { faceFeature, isFacePlane } from "./face-sketch.ts";
import { bodiesUsed } from "./body-uses.ts";
import { bodyItem, combineBodies, extrudeOperation, greyedItems, isChamferItem, isCombineItem, isOperationExtrude, isPatternItem, isShellItem, sketchInputs, type DesignDocument, type Sketch } from "./document.ts";
import { withSplits } from "./splits.ts";

/** An edge by the full names of its two faces, no tags ("face:feature-1/top"), and whether it is an upright one between two sides, which two round sides may have two of. */
export interface FacePair {
  faces: readonly [string, string];
  upright: boolean;
}

const untagged = (name: string): string => name.split("#")[0];

/** The item whose face a full face name names; null when it isn't one. */
function itemOf(face: string): string | null {
  const m = /^face:([^/]+)\/./.exec(face);
  if (m === null) return null;
  try {
    return decodeURIComponent(m[1]);
  } catch {
    return null; // a broken escape, written by hand
  }
}

/**
 * The edges a pin's or projection's name is made of, by their faces: a held
 * name's (design-edges.ts) from its own text, a plain one's (naming.ts, on
 * item `feature`'s body) with the item put in front. Null for text that is
 * neither.
 */
export function facePairs(name: string, feature: string): FacePair[] | null {
  const pairs: FacePair[] = [];
  for (const part of name.split("&")) {
    let faces: string[];
    let upright: boolean;
    if (isHeldDesignName(part)) {
      const rule5 = ruleFiveName(part);
      if (rule5 === null) return null;
      faces = rule5.slice("edge:".length).split(";")[0].split("+").map(untagged);
      upright = faces.every((f) => /\/side(:|$)/.test(f));
    } else {
      faces = part.split(/[+>]/).map((p) => `face:${encodeURIComponent(feature)}/${p.split("@")[0]}`);
      upright = /[@>]/.test(part);
    }
    if (faces.length !== 2 || faces.some((f) => itemOf(f) === null)) return null;
    pairs.push({ faces: [faces[0], faces[1]], upright });
  }
  return pairs;
}

/** One item putting faces together on a body: its item, and whose faces each thing it put together carried (its bodies', then its own). */
interface Step {
  item: Feature;
  at: number;
  inputs: readonly ReadonlySet<string>[];
}

/**
 * Every step of `doc`'s timeline that puts faces on a body: a Combine, an
 * extrude that joins, cuts or intersects, a Chamfer, a Shell, a Pattern that
 * joins. A suppressed or greyed item puts nothing together.
 */
function stepsOf(doc: DesignDocument): Step[] {
  const greyed = greyedItems(doc);
  const steps: Step[] = [];
  // Whose faces each body carries so far, by body id; a piece not met yet carries what its item's bodies did.
  const bodies = new Map<string, ReadonlySet<string>>();
  const items = new Map<string, ReadonlySet<string>>();
  const on = (body: string): ReadonlySet<string> => bodies.get(body) ?? items.get(bodyItem(body) ?? "") ?? new Set([bodyItem(body) ?? body]);
  for (const [at, item] of doc.timeline.features.entries()) {
    if (item.suppressed || greyed.has(item)) continue;
    // Each group: the bodies put together, and those they come out as.
    let groups: { from: string[]; to: string[] }[] = [];
    if (isCombineItem(item)) {
      const { target, tools } = combineBodies(item);
      groups = [{ from: withSplits(item, [target, ...tools]), to: withSplits(item, [target]) }];
    } else if (isOperationExtrude(item)) {
      const operation = extrudeOperation(item)!.operation;
      const picked = bodiesUsed(item);
      groups = operation === "join" ? [{ from: picked, to: picked }] : picked.map((b) => ({ from: [b], to: [b] }));
    } else if (isChamferItem(item) || isShellItem(item) || (isPatternItem(item) && item.intent.parameters.join === true)) {
      groups = bodiesUsed(item).map((b) => ({ from: [b], to: [b] }));
    }
    const own: ReadonlySet<string> = new Set([item.id]);
    const after = groups.map(({ from, to }) => {
      const inputs = [...from.map(on), own];
      steps.push({ item, at, inputs });
      return { to, all: new Set(inputs.flatMap((s) => [...s])) };
    });
    for (const { to, all } of after) for (const b of to) bodies.set(b, all);
    items.set(item.id, after.length === 0 ? own : new Set(after.flatMap(({ all }) => [...all])));
  }
  return steps;
}

/** The item a name on a body hangs on: `by` the item that last changed the body, `corner` for a corner's name (an endpoint pin's), else an edge's. */
export type PinMaker = (by: string, name: string, corner: boolean) => string;

const makers = new WeakMap<DesignDocument, PinMaker>();

/** What each pin and projection on `doc`'s bodies hangs on, by the module comment's rules; `by` itself for a plain name. Worked out once per document. */
export function pinMaker(doc: DesignDocument): PinMaker {
  const known = makers.get(doc);
  if (known !== undefined) return known;
  const places = new Map(doc.timeline.features.map((f, k) => [f.id, k] as const));
  let steps: Step[] | undefined;
  const answers = new Map<string, string>();
  const ask = (by: string, owners: readonly string[]): string => {
    const end = places.get(by);
    if (end === undefined || owners.some((o) => (places.get(o) ?? Infinity) > end)) return by;
    const made = new Set(owners.length === 1 ? owners : []);
    for (const { item, at, inputs } of (steps ??= stepsOf(doc))) {
      if (at > end || !owners.every((o) => inputs.some((s) => s.has(o)))) continue;
      // An item's faces brought in twice (a tool kept and used again) can meet themselves: which step made the edge can't be told.
      if (owners.some((o) => inputs.filter((s) => s.has(o)).length > 1)) return by;
      if (!inputs.some((s) => owners.every((o) => s.has(o)))) made.add(item.id);
    }
    return made.size === 1 ? [...made][0] : by;
  };
  const maker: PinMaker = (by, name, corner) => {
    if (!isHeldDesignName(name)) return by;
    const pairs = facePairs(name, by);
    // An edge of one piece of a face cut in pieces: the other piece's has the same two faces, so only the cut tells them apart.
    if (pairs === null || (!corner && ruleFiveName(name)!.includes("#"))) return by;
    const owners = [...new Set(pairs.flatMap((p) => p.faces.map((f) => itemOf(f)!)))].sort();
    const key = JSON.stringify([by, ...owners]);
    let answer = answers.get(key);
    if (answer === undefined) answers.set(key, (answer = ask(by, owners)));
    return answer;
  };
  makers.set(doc, maker);
  return maker;
}

/** Whether edge `e` of `body` lies between the two faces of `pair`. */
function between(body: NamedBody, e: number, pair: FacePair): boolean {
  const two = body.view.edge_faces[e];
  if (two === null || two === undefined) return false;
  const [x, y] = [body.faces[two[0]]?.names ?? [], body.faces[two[1]]?.names ?? []];
  const [a, b] = pair.faces;
  return (x.includes(a) && y.includes(b)) || (x.includes(b) && y.includes(a));
}

/** Whether an upright `pair` is between two flat faces at edge `e`, or not upright: then it is the only such edge there can be. */
const sure = (body: NamedBody, e: number, pair: FacePair): boolean => !pair.upright || body.view.edge_faces[e]!.every((f) => body.view.face_normals[f] != null);

/** Where a corner or an edge was found: the body's place in the list and the kernel's index there. */
export type FoundAt = { body: number; index: number } | { cause: "point-lost" | "point-ambiguous" };

const only = (found: { body: number; index: number }[]): FoundAt => (found.length === 1 ? found[0] : { cause: found.length === 0 ? "point-lost" : "point-ambiguous" });

/** The one corner of `list`'s bodies where exactly the edges `pairs` meet, by their faces' names. */
export function cornerByFaces(list: readonly NamedBody[], pairs: readonly FacePair[]): FoundAt {
  const found: { body: number; index: number }[] = [];
  for (const [body, b] of list.entries()) {
    const at: number[][] = b.view.vertex_points.map(() => []);
    b.view.edge_vertices.forEach(([p, q], e) => {
      for (const v of p === q ? [p] : [p, q]) at[v].push(e);
    });
    at.forEach((edges, index) => {
      if (edges.length !== pairs.length) return;
      const left = [...pairs];
      for (const e of edges) {
        const k = left.findIndex((p) => between(b, e, p) && sure(b, e, p));
        if (k < 0) return;
        left.splice(k, 1);
      }
      found.push({ body, index });
    });
  }
  return only(found);
}

/** The one edge of `list`'s bodies between the two faces of `pair`. */
export function edgeByFaces(list: readonly NamedBody[], pair: FacePair): FoundAt {
  const found: { body: number; index: number }[] = [];
  for (const [body, b] of list.entries()) for (let index = 0; index < b.view.edge_faces.length; index++) if (between(b, index, pair) && sure(b, index, pair)) found.push({ body, index });
  return only(found);
}

/** The items whose faces held name `name` has in it; null when it is no such name. */
export const faceItems = (name: string): string[] | null => (isHeldDesignName(name) ? (facePairs(name, "")?.flatMap((p) => p.faces.map((f) => itemOf(f)!)) ?? null) : null);

/** Whether held name `name` has a face of item `id` in it. */
export const namesFaceOf = (name: string, id: string): boolean => facePairs(name, id)?.some((p) => p.faces.some((f) => itemOf(f) === id)) ?? false;

/**
 * A document from before Design data version 32 with each pin and projection
 * that holds a design-wide name on the item its corner or edge comes from
 * (`pinMaker`), its sketch depending on that item. One whose item is
 * suppressed or greyed stays as it is, so the design opens as it was saved
 * and not with a sketch switched on again; so does a projection that would
 * then be the same edge twice.
 */
export function withMakers(doc: DesignDocument): DesignDocument {
  if (!doc.sketches.some((s) => s.pins?.some((p) => isHeldDesignName(p.name)) || s.projected?.some((p) => isHeldDesignName(p.edge)))) return doc;
  const items = new Map(doc.timeline.features.map((f) => [f.id, f] as const));
  const greyed = greyedItems(doc);
  const maker = pinMaker(doc);
  const places = new Map(doc.timeline.features.map((f, k) => [f.id, k] as const));
  const now = (on: string, name: string, corner: boolean): string => {
    // A shelled body's was on the body's own item, before the Shell whose face it is on (bug-reports #60): asked about
    // the last item in its name, or a deleted one, whose corner is gone with it.
    let by = on;
    if (items.has(on))
      for (const id of faceItems(name) ?? []) {
        if (!items.has(id)) return id;
        if (places.get(id)! > places.get(by)!) by = id;
      }
    const item = items.get(by);
    return item === undefined || item.suppressed || greyed.has(item) ? by : maker(by, name, corner);
  };
  const changed = new Map<string, Sketch>();
  for (const s of doc.sketches) {
    const plane = items.get(s.id)?.intent.parameters.plane;
    const face = isFacePlane(plane) ? faceFeature(plane) : null;
    const pins = s.pins?.map((p) => {
      const feature = p.feature === undefined ? undefined : now(p.feature, p.name, p.kind === "endpoint");
      if (feature === p.feature) return p;
      const { feature: _, ...rest } = p;
      // Left out for the item whose face the sketch is on, as a new pin is written (sketch.ts `pinOf`).
      return feature === face ? rest : { ...rest, feature };
    });
    const taken = new Set(s.projected?.map((p) => `${p.feature}/${p.edge}`));
    const projected = s.projected?.map((p) => {
      const feature = now(p.feature, p.edge, false);
      if (taken.has(`${feature}/${p.edge}`)) return p;
      taken.add(`${feature}/${p.edge}`);
      return { ...p, feature };
    });
    if (!pins?.some((p, k) => p !== s.pins![k]) && !projected?.some((p, k) => p !== s.projected![k])) continue;
    changed.set(s.id, { ...s, ...(pins && { pins }), ...(projected && { projected }) } as Sketch);
  }
  if (changed.size === 0) return doc;
  const features = doc.timeline.features.map((f) => (changed.has(f.id) ? { ...f, dependsOn: sketchInputs(f, changed.get(f.id)) } : f));
  return { ...doc, sketches: doc.sketches.map((s) => changed.get(s.id) ?? s), timeline: { ...doc.timeline, features } };
}
