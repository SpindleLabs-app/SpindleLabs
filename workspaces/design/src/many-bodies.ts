// Colour, hide and Delete on every selected body at once (Ben, 2026-12-10,
// after Select all: the robot arm has 91 bodies). Each is one undo step
// named by the count ("Colour 3 bodies"); a Delete of two or more bodies
// always asks once first, with the count, the items that go and what else
// is built from them. Pure, so it is unit-tested; workspace.ts wires it (the
// Colour row, a selected row's eye or the view menu's Hide, the Delete key).

import type { GeometryReference } from "@fission/core";
import { bodyItem, type DesignDocument } from "./document.ts";
import { setBodyColour } from "./body-colour.ts";
import { bodyRows } from "./browser.ts";
import { deleteItem, hideBody, itemName, lineUpsLetGo } from "./timeline-edits.ts";
import { listWords, type DeleteQuestion } from "./delete-ask.ts";

/** The selected bodies' ids, once each, in selection order: only whole bodies (a face or edge picked is not its body). */
export function selectedBodies(items: readonly GeometryReference[]): string[] {
  const out: string[] = [];
  for (const r of items) if (r.kind === "body" && bodyItem(r.id) !== null && !out.includes(r.id)) out.push(r.id);
  return out;
}

/** "Body 3" for one, "3 bodies" for more: the undo steps' and the panel's name for them. */
export const bodiesName = (count: number, one: string): string => (count === 1 ? one : `${count} bodies`);

/** The bodies of `bodies` the design still has a Bodies row for (hidden ones too): one deleted or undone meanwhile is passed over. */
function present(doc: DesignDocument, bodies: readonly string[]): string[] {
  const rows = new Set(bodyRows(doc).map((r) => r.body));
  return bodies.filter((b) => rows.has(b));
}

/** `doc` with every body of `bodies` coloured `colour` (null: grey); one the design no longer has is passed over. */
export function colourBodies(doc: DesignDocument, bodies: readonly string[], colour: string | null): DesignDocument {
  return present(doc, bodies).reduce((d, b) => setBodyColour(d, b, colour), doc);
}

/** `doc` with every body of `bodies` hidden (or shown); one the design no longer has is passed over. */
export function hideBodies(doc: DesignDocument, bodies: readonly string[], hide: boolean): DesignDocument {
  return present(doc, bodies).reduce((d, b) => hideBody(d, b, hide), doc);
}

/**
 * The timeline items a Delete of `bodies` deletes, in timeline order: each
 * body's Bodies row's item (a Combine's piece is its Combine's, as the row
 * menu's Delete has it), once each. A body with no row (failed, or gone) adds none.
 */
export function bodyItems(doc: DesignDocument, bodies: readonly string[], failed?: ReadonlySet<string>): string[] {
  const of = new Map(bodyRows(doc, failed).map((r) => [r.body, r.feature.id] as const));
  const wanted = new Set(bodies.map((b) => of.get(b)));
  return doc.timeline.features.filter((f) => wanted.has(f.id)).map((f) => f.id);
}

/**
 * What the Delete key deletes at once with `selected` selected: the items of
 * its bodies (`bodyItems`) when two or more whole bodies are selected and
 * the focus is on none of anything else, else null (the one-item Delete,
 * delete-key.ts). `focusItem`: undefined with nothing focused; the item the
 * focused row or bar item stands for, or null for one standing for none
 * (a folder's title, its Select all). A focused item of one of the bodies
 * (the row last clicked) still deletes them all; another item is its own.
 */
export function deleteManyTarget(doc: DesignDocument, selected: readonly GeometryReference[], focusItem: string | null | undefined, failed?: ReadonlySet<string>): string[] | null {
  const bodies = selectedBodies(selected);
  if (bodies.length < 2) return null;
  const items = bodyItems(doc, bodies, failed);
  if (items.length === 0) return null;
  if (typeof focusItem === "string" && !items.includes(focusItem)) return null;
  return items;
}

/** `doc` with every item of `items` deleted (`deleteItem` each; the order makes no difference, many-bodies.test.ts). */
export function deleteItems(doc: DesignDocument, items: readonly string[]): DesignDocument {
  return items.reduce((d, id) => deleteItem(d, id), doc);
}

/** At most this many items are named in the question; the rest are counted ("and 88 more"). */
export const NAMED = 6;

/** "Box 1, Box 2 and Box 3", or past NAMED "Box 1, …, Box 6 and 85 more". */
function namesWords(names: readonly string[]): string {
  return names.length <= NAMED ? listWords(names) : `${names.slice(0, NAMED).join(", ")} and ${names.length - NAMED} more`;
}

/**
 * The one question a Delete of `count` selected bodies asks, deleting
 * `items` from `doc`: the count, the items that go, and the items left
 * that are built from or work on them (a later Combine, Move, sketch on a
 * face…), which change or fail without them. Undo brings them all back.
 */
export function deleteBodiesQuestion(doc: DesignDocument, count: number, items: readonly string[]): DeleteQuestion {
  const going = new Set(items);
  const all = doc.sketches.map((s) => s.id);
  const { features } = items.reduce((d, id) => lineUpsLetGo(d, all, id), doc).timeline; // a sketch only in line with a body doesn't use it
  const names = features.filter((f) => going.has(f.id)).map(itemName);
  const built = features.filter((f) => !going.has(f.id) && f.dependsOn.some((d) => going.has(d)));
  // An item a body's row stands for is the body's maker: a later Move, Combine, Chamfer or Duplicate of it names it in dependsOn.
  const left = built.map(itemName);
  const goes = names.length === 1 ? `${names[0]} goes` : `${names.length} items go: ${namesWords(names)}`;
  const after = left.length === 0 ? "" : ` ${namesWords(left)} ${left.length === 1 ? "is built from or uses them, so it changes or fails" : "are built from or use them, so they change or fail"} without them.`;
  return { heading: `Delete ${count} bodies?`, words: `${goes}.${after} Undo brings them all back.`, goes: [...items] };
}
