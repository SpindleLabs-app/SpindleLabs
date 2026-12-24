// Timeline edits on the Design document (step 24e2): delete an item,
// move it to another place, suppress it, move the rollback marker. Each
// is a pure function from one document to the next, like the sketch edits
// (sketch.ts), so the workspace records each as one undo step with its
// name (TIMELINE_STEPS) and the history needs no inverse. An edit that
// changes nothing gives the same document back, so no step is recorded.
//
// The rules are the timeline model's (packages/testing/src/timeline-model.ts,
// `edit`): a delete takes only that item (an extrude whose sketch goes
// keeps its last shape, which `settleKept` in rebuild.ts records after
// the edit, the owner's rule); the marker on a deleted item moves to the
// one before, or the start; a reorder is refused when the item would come
// before an item it is built from, or after one built from it.

import { bodiesChanged, bodyWords, readings, shapings, sketchHolds } from "./body-uses.ts";
import type { Feature } from "@fission/core";
import { bodyIdOf, holdsIn, bodyItem, combineBodies, constructOf, endItems, isCombineItem, EYE_ROWS, eyeOrder, isExtrudeJoin, isHidden, isOperationExtrude, isPiece, isDuplicateItem, isMoveItem, isSketchItem, isConstructItem, makesBody, NAME_LIMIT, numberBodies, numberedWhenBuilt, operationMakers, ORIGIN_PLANES, nameKey, relabelled, shown, takenNames, type DesignDocument, type Sketch } from "./document.ts";
import { faceFeature, isFacePlane } from "./face-sketch.ts";
import { renamedSummary } from "./summary-names.ts";
import { constructPlaneItem } from "./construct-data.ts";
import { laidOnPlane } from "./construct-lay.ts";
import { deleteCurves } from "./sketch-select.ts";

/** The undo step each timeline edit is recorded as, from the item's name ("Delete Sketch 1"). */
export const TIMELINE_STEPS = {
  delete: (name: string) => `Delete ${name}`,
  reorder: (name: string) => `Move ${name} in the timeline`,
  suppress: (name: string) => `Suppress ${name}`,
  unsuppress: (name: string) => `Unsuppress ${name}`,
  marker: "Move the rollback marker",
  edit: (name: string) => `Edit ${name}`,
  newFace: (name: string) => `Pick a new face for ${name}`,
  rename: (name: string) => `Rename ${name}`,
  hide: (name: string) => `Hide ${name}`,
  show: (name: string) => `Show ${name}`,
  showOnly: (name: string) => `Show only ${name}`,
  showAll: "Show all bodies",
} as const;

/**
 * Why a reorder is refused: the item would come before an item it is built from, or after one built from it, or
 * (SL #538 item 3) past the maker of another body an Extrude Join joins with one of its own.
 */
export type ReorderCause = "before-dependency" | "after-dependent" | "join-order";

export type Reordered = { doc: DesignDocument } | { refused: ReorderCause; message: string };

/** An item's short name, as the timeline and the browser show it ("Sketch 1", "Extrude 2"). */
export const itemName = (f: Feature): string => f.provenance.self.label;

function itemIn(doc: DesignDocument, id: string): Feature {
  const f = doc.timeline.features.find((x) => x.id === id);
  if (!f) throw new Error(`there is no item ${shown(id)} in the timeline`);
  return f;
}

/** The timeline with these items and this marker (left out for "everything built"). */
function withTimeline(doc: DesignDocument, features: Feature[], marker: string | undefined): DesignDocument {
  const { marker: _, ...rest } = doc.timeline;
  return { ...doc, timeline: marker === undefined ? { ...rest, features } : { ...rest, features, marker } };
}

/**
 * The document without the item `id`: a sketch's content goes with its
 * item, a preset's ready-made profile when no other item uses it, an
 * extrude's kept shape with the extrude. Nothing else goes: an extrude of
 * a deleted sketch stays, keeping its last shape (`settleKept`). A marker
 * on the item moves to the item before it, or to "start" for the first.
 * The caller asks first when other items use it (24e4); this is the
 * confirmed delete.
 */
export function deleteItem(doc: DesignDocument, id: string): DesignDocument {
  return numberBodies(deletedItem(doc, id));
}

/** `deleteItem` before its body's number goes. */
function deletedItem(was: DesignDocument, id: string): DesignDocument {
  // A sketch only in line with its body lets that go and stays as it is; a point snapped to it is kept, and says it is lost.
  const doc = lineUpsLetGo(was, was.sketches.map((s) => s.id), id);
  const item = itemIn(doc, id);
  const all = doc.timeline.features;
  const k = all.indexOf(item);
  const features = all.filter((f) => f !== item);
  const { marker } = doc.timeline;
  const next = withTimeline(doc, features, marker === id ? (k === 0 ? "start" : all[k - 1].id) : marker);
  const used = new Set(features.flatMap((f) => f.dependsOn));
  const profiles = doc.profiles.filter((p) => !item.dependsOn.includes(p.id) || used.has(p.id));
  const sketches = isSketchItem(item) ? doc.sketches.filter((s) => s.id !== id) : isConstructItem(item) ? leftOnPlane(doc, item) : doc.sketches;
  // A Combine's pieces ("body:<combine>/piece:k") go from the eyes with it, as its own body id does (hunt 11-06).
  const pieces = (doc.hidden ?? []).filter((h) => isPiece(h) && bodyItem(h) === id);
  // And their colours (step 66b): its own body's and every piece's of it.
  const coloured = Object.keys(doc.colours ?? {}).filter((c) => bodyItem(c) === id);
  const left = withoutColours(withoutHidden(next, id, bodyIdOf(id), ...pieces), coloured);
  const { kept: old, ...rest } = left;
  // Its own kept shape, and (version 18) those of its other profiles, "<id>/profile:k" (version 20, SL #632; SL #611 C5).
  const mine = (k: string) => k === id || k.startsWith(`${id}/`);
  if (old === undefined || !Object.keys(old).some(mine)) return { ...left, profiles, sketches };
  const kept = Object.fromEntries(Object.entries(old).filter(([k]) => !mine(k)));
  return Object.keys(kept).length === 0 ? { ...rest, profiles, sketches } : { ...rest, profiles, sketches, kept };
}

/**
 * The sketches of `doc` once construction `item` is deleted (bug-reports #61 L3-3): each one on it is drawn from then on
 * in the frame it lies in now, on the plane as it last answered, so it stays where it was. A lost plane's sketch lies
 * where it was drawn (rebuild.ts `constructPlacement`), which was where the plane had been when the sketch was started.
 */
function leftOnPlane(doc: DesignDocument, item: Feature): Sketch[] {
  const { answer, base } = constructOf(item);
  const on = new Set(doc.timeline.features.filter((f) => isSketchItem(f) && constructPlaneItem(f.intent.parameters.plane) === item.id).map((f) => f.id));
  if (answer.kind !== "plane" || on.size === 0) return doc.sketches;
  return doc.sketches.map((s) => {
    if (!on.has(s.id) || !s.drawn) return s;
    const { drawnOn: _, ...rest } = s;
    return { ...rest, drawn: laidOnPlane(s, answer, base) };
  });
}

/** The document with `ids` (an item's, a body's) no longer hidden; `hidden` left out once it lists none. */
function withoutHidden(doc: DesignDocument, ...ids: string[]): DesignDocument {
  if (!ids.some((id) => isHidden(doc, id))) return doc;
  const { hidden, ...rest } = doc;
  const left = hidden!.filter((h) => !ids.includes(h));
  return left.length === 0 ? rest : { ...rest, hidden: left };
}

/**
 * Refuses (throws, in words) `bodyId` unless it is a body of the design: a
 * body id ("body:feature-3", 35eb) of an item in the timeline that makes a
 * body of its own, or a piece the design numbers. `verb` is what was asked
 * ("hide", "colour"), said in the words.
 */
export function checkBodyOf(doc: DesignDocument, bodyId: string, verb: string): void {
  const id = bodyItem(bodyId);
  if (id === null) throw new Error(`${JSON.stringify(bodyId)} is not a body id`);
  const item = itemIn(doc, id);
  const listed = (doc.bodies ?? []).some((b) => b.id === bodyId);
  // An Extrude Join's own body (version 16) once numbered, as a piece is.
  if (isPiece(bodyId) || (listed && numberedWhenBuilt(bodyId, item))) {
    if (!listed) throw new Error(`${itemName(item)} left no body ${JSON.stringify(bodyId)}`);
  } else if (isSketchItem(item)) throw new Error(`${itemName(item)} is a sketch, which has no body to ${verb}`);
  else if (isConstructItem(item)) throw new Error(`${itemName(item)} is a construction, which has no body to ${verb}`);
  else if (isOperationExtrude(item)) throw new Error(`${itemName(item)} joins, cuts or intersects other bodies, so it has no body of its own to ${verb}`);
  else if (!makesBody(item)) throw new Error(`${itemName(item)} is a ${item.intent.type}, which has no body of its own to ${verb}`);
}

/** The document with `ids` (body ids) given no colour (step 66b); `colours` left out once it holds none. */
export function withoutColours(doc: DesignDocument, ids: readonly string[]): DesignDocument {
  if (doc.colours === undefined || !ids.some((id) => Object.hasOwn(doc.colours!, id))) return doc;
  const { colours, ...rest } = doc;
  const left = Object.fromEntries(Object.entries(colours).filter(([id]) => !ids.includes(id)));
  return Object.keys(left).length === 0 ? rest : { ...rest, colours: left };
}

/**
 * The browser's eye (U0f3): body `bodyId` ("body:feature-3", 35eb) hidden
 * (`hide`) or shown again. A hidden body is still built (what is built on
 * it still is), but not drawn, picked or exported as one of the bodies
 * shown. `hidden` lists it by its body id (Design data version 6, 35ec),
 * put in `eyeOrder` as it grows (a later reorder may leave it in another;
 * any order reads). The same document back when nothing changes; an id
 * that is no body id, a sketch's, a Move's or one not in the timeline is
 * refused, and so is a piece (`isPiece`) the design does not number.
 */
export function hideBody(doc: DesignDocument, bodyId: string, hide: boolean): DesignDocument {
  checkBodyOf(doc, bodyId, "hide");
  if (isHidden(doc, bodyId) === hide) return doc;
  if (!hide) return withoutHidden(doc, bodyId);
  return { ...doc, hidden: eyeOrder(doc, new Set([...(doc.hidden ?? []), bodyId])) };
}

/**
 * Any eye in the browser (Ben, 2026-10-29: an eye on everything, as in
 * Fusion): `id` shut (`hide`) or opened. A body, by its body id or (a solid feature) its item's id, as
 * `hideBody`; a sketch by its item's id, not drawn but built as ever
 * (and drawn while it is edited); an origin axis ("origin-x") or a
 * folder (EYE_FOLDERS) listed in `hidden` after the items; an origin
 * plane ("origin-xy"), hidden until shown, listed in `shownPlanes`. The
 * same document back when nothing changes; a Move (no body of its own),
 * an id not in the timeline nor an eye's, is refused.
 */
export function hideRow(doc: DesignDocument, id: string, hide: boolean): DesignDocument {
  if ((ORIGIN_PLANES as readonly string[]).includes(id)) {
    const shownNow = doc.shownPlanes?.includes(id) ?? false;
    if (shownNow === !hide) return doc;
    const next = new Set([...(doc.shownPlanes ?? []), id]);
    if (hide) next.delete(id);
    const { shownPlanes: _, ...rest } = doc;
    const list = ORIGIN_PLANES.filter((p) => next.has(p));
    return list.length === 0 ? rest : { ...rest, shownPlanes: list };
  }
  if (bodyItem(id) !== null) return hideBody(doc, id, hide);
  if (!EYE_ROWS.includes(id)) {
    const item = itemIn(doc, id);
    if (!isSketchItem(item) && !isConstructItem(item)) return hideBody(doc, bodyIdOf(id), hide);
  }
  if (isHidden(doc, id) === hide) return doc;
  if (!hide) return withoutHidden(doc, id);
  return { ...doc, hidden: eyeOrder(doc, new Set([...(doc.hidden ?? []), id])) };
}

/**
 * The design an extrude of sketch `id` records, with the sketch's eye shut
 * (Ben, 2026-10-29, as Fusion does: once a solid is made from a sketch the
 * sketch is hidden, so it doesn't stay on the floor after the body is
 * moved); its eye shows it again where it was drawn. Anything but a sketch
 * in the timeline gives `doc` back.
 */
export function usedSketchHidden(doc: DesignDocument, id: string): DesignDocument {
  const f = doc.timeline.features.find((x) => x.id === id);
  return f !== undefined && isSketchItem(f) ? hideRow(doc, id, true) : doc;
}

/**
 * How `f` hangs on `on`, one of the items it depends on: a sketch is drawn
 * on a face of its face's feature (step 26e), has a point snapped to an
 * edge of another (27c, a pin), or else holds an edge projected from it
 * (27d); anything else is built from its inputs.
 */
function link(doc: DesignDocument, f: Feature, on: Feature): string {
  if (isMoveItem(f)) return "a move of";
  if (isDuplicateItem(f)) return isConstructItem(on) ? "mirrored across" : "a copy of";
  if (!isSketchItem(f)) return endItems(f).includes(on.id) && !operationMakers(f).includes(on.id) ? "going up to a face of" : "built from";
  const plane = f.intent.parameters.plane;
  if (isFacePlane(plane) && faceFeature(plane) === on.id) return "drawn on a face of";
  if (constructPlaneItem(plane) === on.id) return "drawn on";
  const pinned = doc.sketches.find((s) => s.id === f.id)?.pins?.some((p) => p.feature === on.id) ?? false;
  return pinned ? "snapped to an edge of" : "projecting an edge of";
}

/**
 * The document with item `id` moved to place `to` (0 first) of the new
 * order; the marker stays in its gap: on the item it names, or, when that
 * is the item moved, on the item before it (or at the start), so the item
 * moved past it is rolled back and nothing else changes (Fusion's rule,
 * owner's decision 2026-11-04, bug hunt 2 C3). The same document back
 * when it is already there. Refused, with the message the app shows, when
 * the item would come before an item it is built from, or after one built
 * from it; a sketch's words name the face it is drawn on (answer 7), the
 * body it has a point snapped to (27c), or the one it projects (27d).
 * Refused too (SL #538 item 3) when it would pass another item whose body
 * an Extrude Join joins with one of its own: the joined body keeps the id
 * of the one made first (docs/document-model.md section 8, rule 1), so the
 * swap would quietly make it the other body, and a later Move or Combine
 * of it would find its body gone. The same under a Combine's Join (SL #760
 * item 2), for the items that made its target and its tools.
 */
export function reorderItem(doc: DesignDocument, id: string, to: number): Reordered {
  const asked = reordered(doc, id, to);
  if ("doc" in asked) return asked;
  // In the way only because a sketch is in line with a body (snap-holds.ts): nobody asked for that in words, so it is let go,
  // those of the sketch dragged or of the ones dragged past.
  const all = doc.timeline.features;
  const k = all.findIndex((f) => f.id === id);
  const passed = to < k ? all.slice(to, k + 1) : all.slice(k, to + 1);
  const free = lineUpsLetGo(doc, isSketchItem(all[k]) ? [id] : passed.map((f) => f.id));
  const got = free === doc ? asked : reordered(free, id, to);
  return "doc" in got ? got : asked;
}

/** The document with the sketches `sketches` no longer held in line with a body (snap-holds.ts), or with what `feature` made only; itself when none is. */
export function lineUpsLetGo(doc: DesignDocument, sketches: readonly string[], feature?: string): DesignDocument {
  let next = doc;
  for (const s of doc.sketches) {
    if (!sketches.includes(s.id) || s.pins === undefined) continue;
    const plane = doc.timeline.features.find((f) => f.id === s.id)?.intent.parameters.plane;
    const on = new Map(s.pins.map((p) => [p.point, p.feature ?? (isFacePlane(plane) ? faceFeature(plane) : null)]));
    const ids = holdsIn(s).filter((h) => feature === undefined || on.get(h.point) === feature).map((h) => h.constraint);
    if (ids.length > 0) next = deleteCurves(next, s.id, ids);
  }
  return next;
}

function reordered(doc: DesignDocument, id: string, to: number): Reordered {
  const item = itemIn(doc, id);
  const features = doc.timeline.features.filter((f) => f !== item);
  if (!Number.isInteger(to) || to < 0 || to > features.length) throw new Error(`${itemName(item)} can't go to place ${shown(to)} of a timeline of ${features.length + 1} items`);
  features.splice(to, 0, item);
  const place = (x: string) => features.findIndex((f) => f.id === x);
  const from = features.find((f) => item.dependsOn.includes(f.id) && place(f.id) > to);
  if (from) return { refused: "before-dependency", message: `${itemName(item)} can't go before ${itemName(from)}: it is ${link(doc, item, from)} ${itemName(from)}` };
  const user = features.find((f, j) => j < to && f.dependsOn.includes(id));
  if (user) return { refused: "after-dependent", message: `${itemName(item)} can't go after ${itemName(user)}: ${itemName(user)} is ${link(doc, user, item)} it` };
  const was = (x: string) => doc.timeline.features.findIndex((f) => f.id === x);
  // SL #760 item 2: a Combine's Join too. Its body keeps the target's id, but once a later Cut splits it, the piece
  // that keeps that id is the one holding the input made first, so the swap would make "Body 1" the other piece.
  for (const join of features.filter((f) => isExtrudeJoin(f) || (isCombineItem(f) && combineBodies(f).operation === "join"))) {
    const makers = isCombineItem(join) ? [...new Set([combineBodies(join).target, ...combineBodies(join).tools].flatMap((body) => bodyItem(body) ?? []))] : operationMakers(join).filter((m) => m !== join.id);
    if (!makers.includes(id)) continue;
    const passed = makers.find((m) => m !== id && was(m) >= 0 && was(m) < was(id) !== place(m) < to);
    if (passed !== undefined) {
      const other = itemIn(doc, passed);
      return { refused: "join-order", message: `${itemName(item)} can't go ${place(passed) > to ? "before" : "after"} ${itemName(other)}: ${itemName(join)} joins their bodies, and the joined body is the one made first` };
    }
  }
  // SL #506 item 1: nor past an item that placed or changed a body it works on, or one that works on a body it placed or
  // changed (body-uses.ts): the Combine would silently use the body as it was before (or after) that item.
  for (const s of shapings(doc.timeline.features)) {
    if (s.of === item && place(s.by.id) > to) return { refused: "before-dependency", message: `${itemName(item)} can't go before ${itemName(s.by)}: it uses ${bodyWords(doc, s.body)} as ${itemName(s.by)} leaves it` };
    if (s.by === item && place(s.of.id) < to) return { refused: "after-dependent", message: `${itemName(item)} can't go after ${itemName(s.of)}: ${itemName(s.of)} uses ${bodyWords(doc, s.body)} as ${itemName(item)} leaves it` };
  }
  // SL #676 item 1: nor the other way round. An item that works on a body (a Copy, a Mirror, a Combine keeping its tools)
  // stays before a later item that changes that body, or it would silently work on the changed body.
  for (const r of readings(doc.timeline.features)) {
    if (r.then === item && place(r.first.id) > to) return { refused: "before-dependency", message: `${itemName(item)} can't go before ${itemName(r.first)}: ${itemName(r.first)} uses ${bodyWords(doc, r.body)} as it is before ${itemName(item)}` };
    if (r.first === item && place(r.then.id) < to) return { refused: "after-dependent", message: `${itemName(item)} can't go after ${itemName(r.then)}: it uses ${bodyWords(doc, r.body)} as it is before ${itemName(r.then)}` };
  }
  const k = doc.timeline.features.indexOf(item);
  // SL #676 item 3: nor a sketch past an item changing a body it is drawn on or follows an edge of (`sketchHolds`), nor
  // that item past the sketch: the sketch is placed on the body as the items before it leave it, so it would quietly
  // move, and the pad or cut built from it with it.
  const passed = to < k ? doc.timeline.features.slice(to, k) : doc.timeline.features.slice(k + 1, to + 1);
  const earlier = to < k;
  const holds = sketchHolds(doc, item);
  for (const x of holds === null ? [] : passed) {
    const body = bodiesChanged(x).find((b) => holds?.(b) != null);
    if (body === undefined || holds === null) continue;
    const how = `${holds(body)} ${bodyWords(doc, body)}`;
    return earlier
      ? { refused: "before-dependency", message: `${itemName(item)} can't go before ${itemName(x)}: it is ${how} as ${itemName(x)} leaves it` }
      : { refused: "after-dependent", message: `${itemName(item)} can't go after ${itemName(x)}: it is ${how} as it is before ${itemName(x)}` };
  }
  const changes = bodiesChanged(item);
  for (const x of changes.length === 0 ? [] : passed) {
    const on = sketchHolds(doc, x);
    const body = on === null ? undefined : changes.find((b) => on(b) !== null);
    if (body === undefined) continue;
    const how = `${on!(body)} ${bodyWords(doc, body)}`;
    return earlier
      ? { refused: "before-dependency", message: `${itemName(item)} can't go before ${itemName(x)}: ${itemName(x)} is ${how} as it is before ${itemName(item)}` }
      : { refused: "after-dependent", message: `${itemName(item)} can't go after ${itemName(x)}: ${itemName(x)} is ${how} as ${itemName(item)} leaves it` };
  }
  if (k === to) return { doc };
  // The marker stays in its gap (Fusion's rule, owner's decision 2026-11-04): the item it is on, dragged away, leaves
  // it on the item before (or at the start), as a delete does, so no other item rolls back or starts building.
  const { marker } = doc.timeline;
  return { doc: withTimeline(doc, features, marker === id ? (k === 0 ? "start" : doc.timeline.features[k - 1].id) : marker) };
}

/**
 * The document with item `id` suppressed (`on`) or not: a suppressed item
 * is skipped by the rebuild, and everything built on it is greyed, with
 * no warning (rebuild.ts, Fusion's answer Q3). The same document back when it already is.
 */
export function suppressItem(doc: DesignDocument, id: string, on: boolean): DesignDocument {
  const item = itemIn(doc, id);
  if (typeof on !== "boolean") throw new Error(`suppressing ${itemName(item)} needs true or false, not ${shown(on)}`);
  if (item.suppressed === on) return doc;
  return withTimeline(doc, doc.timeline.features.map((f) => (f === item ? { ...f, suppressed: on } : f)), doc.timeline.marker);
}

/**
 * The document with the rollback marker at `at`: "start" (nothing built),
 * an item's id (built up to and including it), or null (everything built,
 * the marker left out). The same document back when it is already there.
 */
export function moveMarker(doc: DesignDocument, at: string | null): DesignDocument {
  if (at !== null && at !== "start") itemIn(doc, at);
  const marker = at ?? undefined;
  if (doc.timeline.marker === marker) return doc;
  return withTimeline(doc, doc.timeline.features, marker);
}

/** The most characters a name may have (U0e2), kept in document.ts since an opened file's names keep to it too (`withRuledNames`). */
export { NAME_LIMIT };

/** Why a rename is refused: no name, one over NAME_LIMIT, one with a line break or other control character, or another item's. */
export type RenameCause = "empty" | "too-long" | "control" | "taken";

export type Renamed = { doc: DesignDocument } | { refused: RenameCause; message: string };

/**
 * The document with item `id` named `typed` (U0e2), the spaces at its ends
 * dropped, and every copy of its name in the others' provenance following
 * (`relabelled`); no description changes. The same document back when the
 * name is already its own. Refused, with the words the box shows, when the
 * name is empty, longer than NAME_LIMIT characters (each counted once,
 * however many code units it takes), holds a line break, tab or other
 * control character, or is another item's name ignoring case (messages
 * name items by their names: "Delete Box 1"). Changing only the case of
 * its own name is a rename.
 */
export function renameItem(doc: DesignDocument, id: string, typed: string): Renamed {
  const item = itemIn(doc, id);
  const old = itemName(item);
  if (typeof typed !== "string") throw new Error(`renaming ${old} needs words, not ${shown(typed)}`);
  const name = typed.trim();
  if (name === "") return { refused: "empty", message: `A name can't be empty: type one, or press Escape to keep ${old}` };
  const length = [...name].length;
  if (length > NAME_LIMIT) return { refused: "too-long", message: `A name can have at most ${NAME_LIMIT} characters: this one has ${length}` };
  if (/\p{Cc}/u.test(name)) return { refused: "control", message: "A name can't have a line break, a tab or another control character in it" };
  if (name === old) return { doc };
  if (takenNames(doc, id).has(nameKey(name))) {
    const other = doc.timeline.features.find((f) => f.id !== id && nameKey(itemName(f)) === nameKey(name))!;
    return { refused: "taken", message: `${itemName(other)} is already the name of another item: each item needs its own name, since messages name items by them` };
  }
  return { doc: withTimeline(doc, renamedInWords(doc.timeline.features, relabelled(doc.timeline.features, id, name), id), doc.timeline.marker) };
}

/**
 * The features after a rename (`after`, their provenance naming item `id` anew) with the descriptions of the items made
 * from it said again with the new name: "Mirror of Base across the YZ plane", "Move Base by …", "Cut Box 2 from Base"
 * (SL #524 item 1, as Fusion names an item by its name now). Each description is said again from its own kind's words
 * (summary-names.ts), never by replacing text, so renaming "Box" leaves "Box 2" alone and an item named "XY" or "5"
 * changes no plane or number (SL #819); a description that can't be said again from its parameters stays as it is.
 */
function renamedInWords(before: readonly Feature[], after: Feature[], id: string): Feature[] {
  return after.map((f, i) => {
    if (f.id === id || !f.provenance.from.some((p) => p.workspace === "design" && p.id === id)) return f;
    const summary = renamedSummary(before[i], f);
    return summary === f.intent.summary ? f : { ...f, intent: { ...f.intent, summary } };
  });
}
