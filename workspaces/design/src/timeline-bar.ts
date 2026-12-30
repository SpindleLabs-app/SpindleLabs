// The timeline along the bottom of the window (sketch feel SF3d): one thin
// row under the view, each timeline item a small icon in build order, the
// rollback marker a bar between two of them, items after it greyed and a
// suppressed one crossed out, a failed one red. Step 24f2 adds what the
// bar does, as pure functions with no wiring yet: where a drag or a tap
// lands (`dropIndex`, `isDrag`, `tapPlace`), where the four playback
// buttons send the marker (`stepTarget`), what each item's menu offers
// and why an entry is off (`itemMenu`), and every action turned into the
// 24e edit with its undo step's name, or refused with the message shown
// (`barEdit`). Behaviour copied from the reference app's timeline.

import type { Feature } from "@fission/core";
import { CONSTRUCT_KINDS, isConstructKind } from "./construct-data.ts";
import { buildingItems, duplicatedBody, greyedBy, greyedItems, isChamferItem, isCombineItem, isDuplicateItem, isMoveItem, isPatternItem, isPiece, isShellItem, isSketchItem, type DesignDocument } from "./document.ts";
import { canEditFeature } from "./feature-edit.ts";
import { moveKindOf } from "./move.ts";
import { mirrorOf } from "./duplicate.ts";
import { deleteItem, itemName, lineUpsLetGo, moveMarker, reorderItem, suppressItem, TIMELINE_STEPS } from "./timeline-edits.ts";
import { dragItem } from "./timeline-reorder.ts";
import { hideCard, showCard } from "./timeline-card.ts";
import type { Scene } from "./scene.ts";

export type TimelineIcon = "sketch" | "extrude" | "box" | "cylinder" | "sphere" | "move" | "combine" | "duplicate" | "scale" | "mirror" | "chamfer" | "pattern" | "shell" | "plane" | "axis" | "point" | "feature";

export interface TimelineBarItem {
  id: string;
  /** "2. Sketch 1": numbered in build order, by its short name (U0e). */
  label: string;
  /** What it is: its intent summary ("Sketch 1 on the XY plane"), shown under the name in its tooltip (U0e). */
  description: string;
  icon: TimelineIcon;
  suppressed: boolean;
  /** After the rollback marker: not built until the marker moves past it. */
  rolledBack: boolean;
  /**
   * Built on a suppressed item, directly or through others (26e, Q3): the
   * name of the suppressed item that greys it, drawn greyed with no
   * warning; null when it isn't. Never when rolled back or suppressed.
   */
  greyed: string | null;
  /** Built from something that is gone, or failed in the rebuild (`failed`): drawn red. Never when rolled back, suppressed or greyed. */
  failed: boolean;
  /** Why it failed, in the rebuild's own words (#505); null when it didn't fail or the rebuild gave none (the data's own failures). */
  reason: string | null;
  /** Built with a warning (26e: a kept shape, a lost plane or a lost source; the rebuild's words): drawn red with the words. */
  warning: string | null;
}

const ICON_OF: Record<string, TimelineIcon> = { sketch: "sketch", extrude: "extrude", box: "box", cylinder: "cylinder", sphere: "sphere", move: "move", combine: "combine", duplicate: "duplicate", chamfer: "chamfer", pattern: "pattern", shell: "shell" };

/** A construction's icon by what its kind makes (step 59a2). */
const CONSTRUCT_ICON = { plane: "plane", axis: "axis", point: "point" } as const;

/** An item's icon by its type; a Scale (a Move that opens as Scale) and a Mirror (a Duplicate across a plane) get their own (step 35e2). */
function iconOf(f: Feature): TimelineIcon {
  if (isMoveItem(f) && moveKindOf(f) === "scale") return "scale";
  if (isDuplicateItem(f) && mirrorOf(f) !== undefined) return "mirror";
  if (f.intent.type === "construct") return isConstructKind(f.intent.parameters.make) ? CONSTRUCT_ICON[CONSTRUCT_KINDS[f.intent.parameters.make].makes] : "feature";
  return Object.hasOwn(ICON_OF, f.intent.type) ? ICON_OF[f.intent.type] : "feature";
}

/**
 * The bar's items and where the marker stands: `marker` items come before
 * it (0 for "start", every item when there is no marker). A marker naming
 * no item is refused (readDesignDocument never lets one in). `failed`
 * holds the items the rebuild failed (an outline the kernel refused); one
 * that can't build from the data alone (`builds`: its sketch deleted with
 * no kept shape) is failed without it. One built on a suppressed item is
 * greyed instead (26e, Q3), from the data alone. `warnings` are the
 * rebuild's words for the items built with a warning.
 */
export function timelineBarItems(document: DesignDocument, failed: ReadonlySet<string> = new Set(), warnings: ReadonlyMap<string, string> = new Map(), describe: (summary: string) => string = (s) => s, reasons: ReadonlyMap<string, string> = new Map()): { items: TimelineBarItem[]; marker: number } {
  const { features, marker } = document.timeline;
  let at = features.length;
  if (marker === "start") at = 0;
  else if (marker !== undefined) {
    const i = features.findIndex((f) => f.id === marker);
    if (i < 0) throw new Error(`the timeline marker "${marker}" names no item in the timeline`);
    at = i + 1;
  }
  const building = buildingItems(document);
  const greyed = greyedItems(document);
  const label = new Map(features.map((f) => [f.id, itemName(f)]));
  const items = features.map((f, i) => {
    const on = i < at && !f.suppressed;
    const by = on ? greyed.get(f) : undefined;
    const ok = on && by === undefined;
    const isFailed = ok && (!building.has(f) || failed.has(f.id));
    return {
      id: f.id,
      label: `${i + 1}. ${itemName(f)}`,
      description: describe(f.intent.summary),
      icon: iconOf(f),
      suppressed: f.suppressed,
      rolledBack: i >= at,
      greyed: by === undefined ? null : (label.get(by) ?? by),
      failed: isFailed,
      reason: (isFailed && reasons.get(f.id)) || null,
      warning: (ok && warnings.get(f.id)) || null,
    };
  });
  return { items, marker: at };
}

/** An item's left and right edges in the row's own coordinates (px from the row's start, scrolled part included). */
export interface ItemEdges {
  left: number;
  right: number;
}

/**
 * The place a drag dropped at pointer `x` lands (px from the row's visible
 * left edge, the row scrolled `scroll` px): the number of items whose
 * middle is left of the pointer, so 0 is before the first and
 * `edges.length` past the last. A drop exactly on an item's middle goes
 * before it. The same places serve the marker (0 is "start") and an
 * item being moved (between which two items it goes).
 */
export function dropIndex(edges: readonly ItemEdges[], x: number, scroll = 0): number {
  const at = x + scroll;
  let place = 0;
  for (const e of edges) if ((e.left + e.right) / 2 < at) place++;
  return place;
}

/** How far (px) a press must move to be a drag rather than a click. */
export const DRAG_PIXELS = 5;

/** Whether a press that moved (dx, dy) px is a drag: a move of DRAG_PIXELS or more; less is a click. */
export function isDrag(dx: number, dy: number): boolean {
  return Math.sqrt(dx * dx + dy * dy) >= DRAG_PIXELS;
}

/** How near (px) a tap must be to the middle of a gap between items to put the marker there at phone width. */
export const TAP_REACH = 8;

/**
 * How far (px) past its drawn edges each item takes a tap at phone width
 * (timeline-bar.css's ::before, 8 px either side of a 24 px item: 40 px
 * across). The playback buttons and the marker take 40 px too.
 */
export const PHONE_TAP_PAD = 8;

/**
 * The place a tap at `x` (px from the row's visible left, scrolled
 * `scroll`) puts the marker at phone width: the gap whose middle is within
 * TAP_REACH of it (before the first item its left edge, past the last its
 * right edge), the nearest when two are; null when none is, a tap on the
 * item itself (which shows its ⋯ instead).
 *
 * With `pad` (the phone's PHONE_TAP_PAD) every item owns the `pad` px
 * round it as well: a tap there is the item's (null), never a place, so
 * its whole tap area picks it. Before the first item's area is then the
 * start and past the last one's the end, however far.
 */
export function tapPlace(edges: readonly ItemEdges[], x: number, scroll = 0, pad = 0): number | null {
  if (edges.length === 0) return null;
  const at = x + scroll;
  if (pad > 0) {
    if (edges.some((e) => at >= e.left - pad && at <= e.right + pad)) return null;
    if (at < edges[0].left) return 0;
    if (at > edges[edges.length - 1].right) return edges.length;
  }
  let best: number | null = null;
  let near = TAP_REACH;
  for (let place = 0; place <= edges.length; place++) {
    const gap = place === 0 ? edges[0].left : place === edges.length ? edges[place - 1].right : (edges[place - 1].right + edges[place].left) / 2;
    const d = Math.abs(at - gap);
    if (d <= near) {
      best = place;
      near = d;
    }
  }
  return best;
}

/** The four playback buttons before the items: go to the start, step back, step forward, go to the end. */
export type BarButton = "start" | "back" | "forward" | "end";

/** Where button `b` puts a marker standing at place `marker` of `count` items; back from the start and forward from the end stay put. */
export function stepTarget(b: BarButton, marker: number, count: number): number {
  if (b === "start") return 0;
  if (b === "end") return count;
  if (b === "back") return Math.max(0, marker - 1);
  return Math.min(count, marker + 1);
}

/** The playback buttons in the bar's order. */
export const BAR_BUTTONS: readonly BarButton[] = ["start", "back", "forward", "end"];

/** Each playback button's words: its name for screen readers and its tooltip. */
export const BUTTON_LABELS: Record<BarButton, string> = { start: "Go to the start", back: "Step back", forward: "Step forward", end: "Go to the end" };

/** A playback button as the bar shows it: its words, and why it is off (null when it moves the marker). */
export interface ButtonState {
  button: BarButton;
  label: string;
  off: string | null;
}

/**
 * The four playback buttons (step 24f5) with sketch `editing` open (its id)
 * or none, in the bar's order: each is off when it would leave the marker
 * where it is (already at the start or the end, or an empty timeline), or
 * when it would put the sketch being edited after the marker (`barEdit`'s
 * refusal, word for word). The rest move the marker as `barEdit` does.
 */
export function playbackButtons(doc: DesignDocument, editing: string | null = null): ButtonState[] {
  const count = doc.timeline.features.length;
  const { marker } = timelineBarItems(doc);
  return BAR_BUTTONS.map((button) => {
    const r = barEdit(doc, { kind: "button", button }, editing);
    let off: string | null = null;
    if (r.kind === "refused") off = r.message;
    else if (r.kind === "none") off = count === 0 ? "The timeline is empty" : stepTarget(button, marker, count) === 0 ? "The marker is already at the start" : "The marker is already at the end";
    return { button, label: BUTTON_LABELS[button], off };
  });
}

/** An entry of an item's menu: what it does, its words, and why it is off (null when it can be chosen). */
export interface MenuEntry {
  action: "edit" | "edit-sketch" | "new-face" | "marker" | "suppress" | "unsuppress" | "rename" | "delete";
  label: string;
  off: string | null;
}

/** Why an edit can't be made while sketch `editing` is open: it would put that sketch after the marker. */
const rollsBackWords = (name: string) => `The marker can't go before ${name} while it is being edited: finish the sketch first`;
const editedWords = (name: string) => `${name} is being edited: finish the sketch first`;

/**
 * Why Edit Sketch is off for sketch `at` (its place) with sketch `editing`
 * open: it is that sketch; it is suppressed; or it is after the marker
 * (opening it would put the sketch being edited after the marker, which the
 * bar never allows). Null when it can be opened.
 */
function sketchOff(doc: DesignDocument, at: number, editing: string | null): string | null {
  const item = doc.timeline.features[at];
  const name = itemName(item);
  if (editing === item.id) return `${name} is open: you are editing it`;
  if (item.suppressed) return `${name} is turned off: turn it on first`;
  // 26e: a sketch greyed by a suppressed item it is built on has no place to be drawn until that is back.
  const by = greyedBy(doc, item);
  if (by !== null) return `${name} can't be opened: ${itemName(doc.timeline.features.find((f) => f.id === by)!)} is turned off, turn it on first`;
  if (at >= timelineBarItems(doc).marker) return `${name} is after the marker: move the marker past it first`;
  return null;
}

/** Why Pick a new face is off for the sketch at place `at`: suppressed, or after the marker, where nothing shows it. One greyed can: its face's item may be what is off. */
function newFaceOff(doc: DesignDocument, at: number): string | null {
  const item = doc.timeline.features[at];
  if (item.suppressed) return `${itemName(item)} is turned off: turn it on first`;
  return at >= timelineBarItems(doc).marker ? `${itemName(item)} is after the marker: move the marker past it first` : null;
}

/**
 * Why Edit feature is off for `item`, in words true of what it is; null
 * when it opens an editor (workspace.ts `openEdit`: a solid's sizes, a
 * Move's, Rotate's or Scale's panel, a Combine's, a Chamfer's, a Pattern's, a Shell's). A Copy or a Mirror has
 * none (hunt 11-11, E2: its entry was on, and said "Copy 1 is a sketch"):
 * it follows the body it was made from, named as the item names it now. A
 * sketch is opened with Edit Sketch instead.
 */
export function editOff(item: Feature): string | null {
  if (isMoveItem(item) || isCombineItem(item) || isChamferItem(item) || isPatternItem(item) || isShellItem(item) || canEditFeature(item)) return null;
  const name = itemName(item);
  if (isSketchItem(item)) return `${name} is a sketch: open it with Edit Sketch`;
  if (!isDuplicateItem(item)) return `${name} has nothing to edit`;
  const from = item.provenance.from[0]?.label;
  const body = from === undefined ? "a body" : isPiece(duplicatedBody(item)) ? `a piece of ${from}` : from;
  return `${name} is a ${mirrorOf(item) === undefined ? "copy" : "mirror image"} of ${body}: it follows that body and has nothing of its own to edit`;
}

/**
 * Item `id`'s menu (a right-click on it, or its ⋯ on a phone): Edit
 * sizes (a solid feature's sizes, step 25a2; off with why for an item
 * with nothing to edit, `editOff`) or Edit Sketch (a sketch
 * opened again, step 25a3) and Pick a new face (bug-reports #44), Go back (or forward) to this step, Turn off or on,
 * Rename (U0e2) and Delete. Edit Sketch is off for the sketch already open, a suppressed
 * one and one after the marker (`sketchOff`). Moving the marker is off
 * when it is already just after the item, or when it would put the sketch
 * being edited (`editing`, its id) after it; suppressing, renaming and
 * deleting are off for the sketch being edited.
 */
export function itemMenu(doc: DesignDocument, id: string, editing: string | null = null): MenuEntry[] {
  const { items, marker } = timelineBarItems(doc);
  const at = items.findIndex((i) => i.id === id);
  if (at < 0) throw new Error(`there is no item ${id} in the timeline`);
  const item = doc.timeline.features[at];
  const busy = editing === id ? editedWords(itemName(item)) : null;
  const edit: MenuEntry = isSketchItem(item) ? { action: "edit-sketch", label: "Edit Sketch", off: sketchOff(doc, at, editing) } : { action: "edit", label: isCombineItem(item) ? "Edit Combine" : "Edit sizes", off: editOff(item) };
  return [
    edit,
    ...(isSketchItem(item) ? [{ action: "new-face", label: "Pick a new face", off: busy ?? newFaceOff(doc, at) } as const] : []),
    { action: "marker", label: marker <= at ? "Go forward to this step" : "Go back to this step", off: marker === at + 1 ? "You are at this step already" : rollsBack(doc, editing, at + 1) },
    item.suppressed ? { action: "unsuppress", label: "Turn on", off: busy } : { action: "suppress", label: "Turn off", off: busy },
    { action: "rename", label: "Rename", off: busy },
    { action: "delete", label: "Delete", off: busy },
  ];
}

/** The marker's id for place `place`: "start" for 0, null (everything built) past the last item, else the item before the place. */
function markerAt(doc: DesignDocument, place: number): string | null {
  const { features } = doc.timeline;
  if (place <= 0) return "start";
  if (place >= features.length) return null;
  return features[place - 1].id;
}

/** The refusal when the marker at `place` would put the sketch being edited after it; null when it wouldn't. */
function rollsBack(doc: DesignDocument, editing: string | null, place: number): string | null {
  if (editing === null) return null;
  const at = doc.timeline.features.findIndex((f) => f.id === editing);
  if (at < 0 || at < place) return null;
  return rollsBackWords(itemName(doc.timeline.features[at]));
}

/** Something done on the bar: a menu entry on an item, a playback button, the marker dropped at a place, or an item dropped at a place. */
export type BarAction =
  | { kind: "menu"; id: string; action: MenuEntry["action"] }
  | { kind: "button"; button: BarButton }
  | { kind: "marker"; place: number }
  | { kind: "item"; id: string; place: number };

/**
 * What a bar action does: nothing (the marker or item is already there);
 * an edit, with the document to record as one undo step named `step`; a
 * delete, whose `doc` is `deleteItem`'s (the app records `planDelete`'s,
 * with kept shapes settled) and which asks first when other items are
 * built from it; an item's Edit feature panel to open (step 25a2: nothing
 * changes until its OK); a sketch to open again (Edit Sketch, step 25a3:
 * nothing changes until something is drawn) or to put on another face
 * (Pick a new face: nothing changes until its OK); an item's name to type
 * (Rename, U0e2: nothing changes until its box saves one); or refused,
 * with the message the bar shows.
 */
export type BarResult =
  | { kind: "none" }
  | { kind: "edit"; step: string; doc: DesignDocument }
  | { kind: "delete"; step: string; doc: DesignDocument; ask: boolean }
  | { kind: "open"; id: string }
  | { kind: "sketch"; id: string }
  | { kind: "new-face"; id: string }
  | { kind: "rename"; id: string }
  | { kind: "refused"; message: string };

/** The marker moved to place `place`: nothing when it is already there, refused when it would roll back the sketch being edited. */
function markerTo(doc: DesignDocument, place: number, editing: string | null): BarResult {
  const { marker } = timelineBarItems(doc);
  if (place === marker) return { kind: "none" };
  const no = rollsBack(doc, editing, place);
  if (no) return { kind: "refused", message: no };
  return { kind: "edit", step: TIMELINE_STEPS.marker, doc: moveMarker(doc, markerAt(doc, place)) };
}

/** Action `a` on the bar, with sketch `editing` open (its id) or none: the 24e edit and its undo step's name, or why not. */
export function barEdit(doc: DesignDocument, a: BarAction, editing: string | null = null): BarResult {
  const { features } = doc.timeline;
  const count = features.length;
  if (a.kind === "button") return markerTo(doc, stepTarget(a.button, timelineBarItems(doc).marker, count), editing);
  if (a.kind === "marker") {
    if (!Number.isInteger(a.place) || a.place < 0 || a.place > count) throw new Error(`the marker can't go to place ${a.place} of ${count} items`);
    return markerTo(doc, a.place, editing);
  }
  const k = features.findIndex((f) => f.id === a.id);
  if (k < 0) throw new Error(`there is no item ${a.id} in the timeline`);
  const name = itemName(features[k]);
  if (a.kind === "item") {
    if (!Number.isInteger(a.place) || a.place < 0 || a.place > count) throw new Error(`${name} can't go to place ${a.place} of ${count} items`);
    // Dropped just before or just after itself: it stays where it is.
    if (a.place === k || a.place === k + 1) return { kind: "none" };
    const moved = reorderItem(doc, a.id, a.place > k ? a.place - 1 : a.place);
    if ("refused" in moved) return { kind: "refused", message: moved.message };
    const no = editing !== null && timelineBarItems(moved.doc).items.find((i) => i.id === editing)?.rolledBack;
    if (no) return { kind: "refused", message: rollsBackWords(itemName(features.find((f) => f.id === editing)!)) };
    return { kind: "edit", step: TIMELINE_STEPS.reorder(name), doc: moved.doc };
  }
  const entry = itemMenu(doc, a.id, editing).find((e) => e.action === a.action);
  if (!entry) return { kind: "refused", message: `${name} has no ${a.action} in its menu` };
  if (entry.off) return { kind: "refused", message: entry.off };
  if (a.action === "edit") return { kind: "open", id: a.id };
  if (a.action === "edit-sketch") return { kind: "sketch", id: a.id };
  if (a.action === "new-face") return { kind: "new-face", id: a.id };
  if (a.action === "rename") return { kind: "rename", id: a.id };
  if (a.action === "marker") return markerTo(doc, k + 1, editing);
  if (a.action === "delete") {
    const { features } = lineUpsLetGo(doc, doc.sketches.map((s) => s.id), a.id).timeline; // a sketch only in line with it asks nothing
    return { kind: "delete", step: TIMELINE_STEPS.delete(name), doc: deleteItem(doc, a.id), ask: features.some((f) => f.dependsOn.includes(a.id)) };
  }
  const on = a.action === "suppress";
  return { kind: "edit", step: on ? TIMELINE_STEPS.suppress(name) : TIMELINE_STEPS.unsuppress(name), doc: suppressItem(doc, a.id, on) };
}

/** 16 px line icons on a 24-unit grid, of our own drawing, in the item's text colour. */
const ICONS: Record<TimelineIcon, string> = {
  sketch: '<rect x="4" y="4" width="16" height="16" rx="1" stroke-dasharray="3 2"/><path d="M7 16l5-8 5 8z"/>',
  extrude: '<path d="M5 17h10l4-4H9z"/><path d="M5 17V9h10v8M15 9l4-4v8M5 9l4-4h10"/><path d="M12 4V1M11 2l1-1 1 1"/>',
  box: '<path d="M4 8l8-4 8 4v8l-8 4-8-4z"/><path d="M4 8l8 4 8-4M12 12v8"/>',
  cylinder: '<ellipse cx="12" cy="6" rx="7" ry="3"/><path d="M5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6"/>',
  sphere: '<circle cx="12" cy="12" r="8"/><ellipse cx="12" cy="12" rx="8" ry="3"/>',
  // Our own drawings (timeline card, 2026-11-05): a Move is a cross of arrows, a Combine two overlapping squares, so neither is a plain circle.
  move: '<path d="M12 3v18M3 12h18"/><path d="M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3"/>',
  combine: '<rect x="3" y="3" width="12" height="12" rx="1"/><rect x="9" y="9" width="12" height="12" rx="1"/>',
  // A Duplicate (35e2): a square in front, its copy behind it and up to the right.
  duplicate: '<rect x="3" y="9" width="12" height="12" rx="1"/><path d="M9 9V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1h-5"/>',
  // A Scale (35e2): a small square in the corner of a bigger one, an arrow out along the diagonal.
  scale: '<rect x="3" y="13" width="8" height="8" rx="1"/><path d="M3 9V4a1 1 0 0 1 1-1h16a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1h-5M13 11l6-6M15 5h4v4"/>',
  // A Mirror (35e2): a triangle and its mirror image either side of an upright line.
  mirror: '<path d="M3 19l6-14v14zM21 19l-6-14v14zM12 2v20"/>',
  // A Chamfer (44a-app3): a block with its top right corner cut off flat, the cut's line run on past it.
  chamfer: '<path d="M4 20V4h10l6 6v10z"/><path d="M12 2l10 10"/>',
  // A Shell (35h2c-app2): a block seen from the front, hollowed out with its top open.
  shell: '<path d="M4 4v16h16V4M7 4v13h10V4M4 4h3M17 4h3"/>',
  // A Pattern (step 61c): a square and two copies of it in a row.
  pattern: '<rect x="2" y="9" width="6" height="6" rx="1"/><rect x="9" y="9" width="6" height="6" rx="1"/><rect x="16" y="9" width="6" height="6" rx="1"/>',
  // Constructions (step 59a2): a plane as a slanted square, an axis a dashed line with an arrowhead, a point a dot with crosshairs.
  plane: '<path d="M3 17 8 7h13l-5 10z"/>',
  axis: '<path d="M4 20 18 6" stroke-dasharray="3 2.5"/><path d="M12 5h7v7"/>',
  point: '<circle cx="12" cy="12" r="2.5"/><path d="M12 3v5M12 16v5M3 12h5M16 12h5"/>',
  feature: '<circle cx="12" cy="12" r="7"/>',
};

/** The playback buttons' drawings (24f5): our own, in the items' style. */
const BUTTON_ICONS: Record<BarButton, string> = {
  start: '<path d="M6 5v14"/><path d="M18 5l-9 7 9 7z"/>',
  back: '<path d="M16 5l-9 7 9 7z"/>',
  forward: '<path d="M8 5l9 7-9 7z"/>',
  end: '<path d="M18 5v14"/><path d="M6 5l9 7-9 7z"/>',
};

/**
 * The items' edges in `list` (the bar's row), in the row's own coordinates:
 * px from the row's left edge with the part scrolled out of sight added, as
 * `dropIndex` and `tapPlace` take them.
 */
export function barEdges(list: HTMLElement): ItemEdges[] {
  const left = list.getBoundingClientRect().left;
  return [...list.querySelectorAll<HTMLElement>(".timeline-bar-item")].map((li) => {
    const r = li.getBoundingClientRect();
    return { left: r.left - left + list.scrollLeft, right: r.right - left + list.scrollLeft };
  });
}

/**
 * The click that follows a drag's release is not a click on whatever is
 * under the pointer now: stopped, until the next press or the end of this
 * task, whichever comes first (the marker's drag, 24f5, and an item's, 24f6).
 */
export function swallowClick(list: HTMLElement) {
  const view = list.ownerDocument.defaultView;
  const swallow = (c: Event) => c.stopPropagation();
  const done = () => view?.removeEventListener("click", swallow, { capture: true });
  view?.addEventListener("click", swallow, { capture: true, once: true });
  view?.addEventListener("pointerdown", done, { capture: true, once: true });
  view?.setTimeout(done, 0);
}

/**
 * How far (px) above or below the bar's row a drag may be let go and still drop (timeline hunt, finding 7): further
 * away, over the view say, letting go calls it off. Two of the row's 32 px heights, and some, so a finger drifting up
 * off a phone's thin bar still drops.
 */
export const DROP_REACH = 72;

/** Whether a pointer at screen height `y` is too far from a row spanning `top`..`bottom` for a drag to drop there. */
export function awayFromBar(y: number, top: number, bottom: number): boolean {
  return y < top - DROP_REACH || y > bottom + DROP_REACH;
}

/** The drags on a bar now under way (at most one): Escape, which reaches Design through the shortcut table, calls them off. */
const drags = new Set<() => boolean>();

/** Escape (Design's clear-selection shortcut): calls off a drag on a bar, if one is under way, and says whether it did. */
export function callOffDrag(): boolean {
  return [...drags].map((off) => off()).some(Boolean);
}

/**
 * While a press on the bar is `dragging` (timeline hunt, finding 7): Escape (`callOffDrag`, from the shortcut table,
 * as no workspace hears keys on the page itself) or a right-click calls the drag off (`off`), and the menu opens
 * nowhere else. A press that hasn't become a drag yet keeps both (a finger's long press opens the item's menu).
 * Returns what stops listening.
 */
export function callOff(document: Document, dragging: () => boolean, off: () => void): () => void {
  const escape = () => dragging() && (off(), true);
  const menu = (e: Event) => {
    if (!dragging()) return;
    e.preventDefault();
    e.stopPropagation();
    off();
  };
  drags.add(escape);
  document.addEventListener("contextmenu", menu, true);
  return () => {
    drags.delete(escape);
    document.removeEventListener("contextmenu", menu, true);
  };
}

/**
 * The marker dragged (24f5): a press on it that moves DRAG_PIXELS or more
 * follows the pointer, the marker standing where it would drop (`dropIndex`
 * on the items' edges as they are now) and the items after it greyed; let
 * go, the place is `act`ed on as a marker drop. A press that moves less is
 * no drag; a drag the browser cancels (`cancel`), Escape, a right-click,
 * or letting go far from the bar (`awayFromBar`) changes nothing. The list
 * holds the pointer, so the marker can move about inside it.
 */
function dragMarker(list: HTMLElement, marker: HTMLElement, act: (a: BarAction) => void, cancel: () => void, from = -1, preview: (a: BarAction | null) => void = () => {}) {
  marker.addEventListener("pointerdown", (down) => {
    if (down.button !== 0) return;
    down.preventDefault();
    const items = [...list.querySelectorAll<HTMLElement>(".timeline-bar-item")];
    let place: number | null = null;
    try {
      list.setPointerCapture(down.pointerId);
    } catch {
      // No pointer to hold (a pointer the browser no longer knows): the moves still reach the list while over it.
    }
    const move = (e: PointerEvent) => {
      if (e.pointerId !== down.pointerId) return;
      if (place === null && !isDrag(e.clientX - down.clientX, e.clientY - down.clientY)) return;
      place = dropIndex(barEdges(list), e.clientX - list.getBoundingClientRect().left, list.scrollLeft);
      list.dataset.dragging = "true";
      list.insertBefore(marker, items[place] ?? list.querySelector(":scope > .timeline-bar-more-slot"));
      items.forEach((li, i) => {
        if (i >= place!) li.dataset.rolledBack = "true";
        else delete li.dataset.rolledBack;
      });
      // Live previews batch 4: the place it would drop previewed; back where it stands (`from`), nothing.
      preview(place === from ? null : { kind: "marker", place });
    };
    const end = () => {
      list.removeEventListener("pointermove", move);
      list.removeEventListener("pointerup", stop);
      list.removeEventListener("pointercancel", stop);
      unlisten();
      delete list.dataset.dragging;
    };
    const stop = (e: PointerEvent) => {
      if (e.pointerId !== down.pointerId) return;
      end();
      if (place === null) return;
      swallowClick(list);
      const r = list.getBoundingClientRect();
      if (e.type === "pointerup" && !awayFromBar(e.clientY, r.top, r.bottom)) act({ kind: "marker", place });
      else cancel();
      preview(null);
    };
    const unlisten = callOff(
      list.ownerDocument,
      () => place !== null,
      () => {
        end();
        cancel();
        preview(null);
      },
    );
    list.addEventListener("pointermove", move);
    list.addEventListener("pointerup", stop);
    list.addEventListener("pointercancel", stop);
  });
}

/** The longest time between two clicks or taps on one item that makes them a double-click (25a3), in ms: the usual desktop setting. */
export const DOUBLE_CLICK_MS = 500;

/**
 * Whether a click on item `id` at time `at` (ms) is the second of a
 * double-click: the click before it, `last`, was on the same item at most
 * DOUBLE_CLICK_MS before. A click on one item redraws the bar, so the
 * second click lands on a new element and the browser's own dblclick can't
 * be trusted to fire; the bar keeps the last click itself.
 */
export function isDoubleClick(last: { id: string; at: number } | undefined, id: string, at: number): boolean {
  if (last === undefined || last.id !== id) return false;
  const gap = at - last.at;
  return gap >= 0 && gap <= DOUBLE_CLICK_MS;
}

/** How far (px, each way) the second click of a double-click may land from the first for `isDoubleClickHere`. */
export const DOUBLE_CLICK_PX = 4;

/**
 * Whether a click at (x, y) on item `id`'s ⋯ is the second of a double-click
 * on the item itself (clumsy hunt 2026-11-04): picking an item redraws the
 * bar, an earlier item's ⋯ goes and this one's comes, the item slides, and a
 * double-click's second click lands on the ⋯ now under the pointer. It is
 * one when `isDoubleClick` says so and it is where the first click was.
 */
export function isDoubleClickHere(last: { id: string; at: number; x?: number; y?: number } | undefined, id: string, at: number, x: number, y: number): boolean {
  if (!isDoubleClick(last, id, at) || last!.x === undefined || last!.y === undefined) return false;
  return Math.abs(x - last!.x) <= DOUBLE_CLICK_PX && Math.abs(y - last!.y) <= DOUBLE_CLICK_PX;
}

/** Each bar's last click on an item (by its slot) and where it was, kept across the redraw the click itself causes. */
const lastClicks = new WeakMap<HTMLElement, { id: string; at: number; x: number; y: number }>();

/** What the bar's items do (step 24f3): `failed` are the rebuild's failed items (drawn red); `picked` is the item whose ⋯ shows. */
export interface BarWiring {
  failed?: ReadonlySet<string>;
  /** How an item's summary is said in the bar's tooltips (U2c3: in the unit chosen in Settings); as saved when left out. Passed in so this file holds no import it cannot run alone (the planted-bug tests copy it). */
  describe?: (summary: string) => string;
  /** 35d4: the failed items that took the kernel too long: "took too long" in their title, and a Retry beside the picked one's ⋯. */
  slow?: ReadonlySet<string>;
  /** Those the kernel stopped on: a Retry too, their reason said as any other's. */
  stopped?: ReadonlySet<string>;
  /** Retry pressed on item `id` (35d4). */
  onRetry?(id: string): void;
  /** 26e: the rebuild's warnings by item (a kept shape, a lost plane, a lost source): the item red, the words in its title. */
  warnings?: ReadonlyMap<string, string>;
  /** #505: why each failed item failed, in the rebuild's words, by item: in its title and card. */
  reasons?: ReadonlyMap<string, string>;
  picked?: string | null;
  /** The sketch being edited (24f5): a playback button that would put it after the marker is off and says why. */
  editing?: string | null;
  /**
   * A playback button, the marker dropped after a drag, a tap between items on a touch screen (24f5), or an item
   * dropped after a drag (24f6): the bar redraws itself when this records nothing, with the refusal's words, when
   * it returns them, beside the bar (a phone's error line is far below the screen: timeline hunt, finding 4).
   */
  onAction?(a: BarAction): string | void;
  /**
   * Live previews batch 4: while the marker or an item is dragged, the drop it would make where it is now (null when
   * it would change nothing, and once the drag ends: after `onAction` for a drop), for the app to preview.
   */
  onDragPreview?(a: BarAction | null): void;
  /** The words of the last refused bar action, shown above the bar until it is drawn again. */
  note?: string | null;
  /** A click or tap on an item: it is picked and its ⋯ shows (a phone's way to the menu). */
  onPick?(id: string): void;
  /** A double-click or double-tap on an item (25a3): Edit Sketch for a sketch, Edit feature for a solid. The second click picks nothing. */
  onOpen?(id: string): void;
  /** A right-click on an item (or its ⋯, or the keyboard's menu key): its menu at that point of the screen. */
  onMenu?(id: string, at: { x: number; y: number }): void;
  /** What the view shows now, for the item card's pictures of bodies (timeline-card.ts); none draws no body pictures. */
  scene?(): Scene | null;
  /** Item `id`'s build time in its card's words ("Built in 12 ms") and whether it is slow, or null (build-times.ts, Ben 2026-12-11). */
  buildTime?(id: string): { words: string; slow: boolean } | null;
}

/** How the last press on each bar's items came (a finger shows the picked item's card, having no hover). */
const pickedBy = new WeakMap<HTMLElement, string>();

/** The app's build flag (apps/fission vite.config.ts): false in the live build, true in the test build; unset when these files run unbundled (the unit tests). */
declare const __TEST_HOOKS__: boolean | undefined;
const TEST_BUILD = typeof __TEST_HOOKS__ === "undefined" || __TEST_HOOKS__;

/**
 * Whether the item cards are off: the browser checks switch them off with the app's
 * tooltips (main.ts), so a hover covers nothing they probe. Only the test build reads
 * the switch; the live build drops it with the rest of the test hooks (audit S12).
 */
const cardsOff = (page: Document) => TEST_BUILD && (page.defaultView as unknown as { __noTooltips?: boolean } | null)?.__noTooltips === true;

/** What shows the card of an item of each bar, for `explainItem`: by the bar's list, never its slot, which outlives the design and would hold it. */
const explaining = new WeakMap<HTMLElement, (id: string) => void>();

/** Brings item `id` of the bar in `slot` into sight with its card open and the keyboard on it: what it is, and why it failed. */
export function explainItem(slot: HTMLElement, id: string): void {
  const list = slot.querySelector<HTMLElement>(".timeline-bar");
  if (list) explaining.get(list)?.(id);
}

/**
 * Fills the timeline slot: an ordered list of the items, with the marker
 * as a separator where it stands. From 24f3 each item opens its menu on a
 * right-click; a click or tap picks it and shows its ⋯ beside it, which
 * opens the menu too.
 */
export function showTimelineBar(slot: HTMLElement, doc: DesignDocument, wiring: BarWiring = {}) {
  const document = slot.ownerDocument;
  const { items, marker } = timelineBarItems(doc, wiring.failed, wiring.warnings, wiring.describe, wiring.reasons);
  // The card of an item on the old bar goes with it; one picked by a finger shows again below.
  hideCard(document);
  const card = (li: HTMLElement, i: number, asked = false) => {
    if ((cardsOff(document) && !asked) || !li.isConnected) return;
    showCard(li, doc, { feature: doc.timeline.features[i], item: items[i], index: i }, wiring.scene?.() ?? null, wiring.slow, wiring.buildTime?.(items[i].id) ?? null);
  };
  const list = document.createElement("ol");
  list.className = "timeline-bar";
  explaining.set(list, (id) => {
    const li = [...list.querySelectorAll<HTMLElement>("li[data-item]")].find((x) => x.dataset.item === id);
    if (!li) return;
    li.scrollIntoView?.({ block: "nearest", inline: "center" });
    li.querySelector<HTMLElement>(".timeline-bar-press")?.focus({ preventScroll: true });
    card(li, items.findIndex((it) => it.id === id), true); // after the focus, whose own card a test may have off
  });
  // The row of the playback buttons and this list, made here so an item's drag can show where it would drop above both (24f6).
  const row = document.createElement("div");
  list.setAttribute("aria-label", "Timeline");
  // 24f5: every action goes to the app; one that records nothing (already there, or refused) leaves this
  // bar in place, perhaps with a drag's marker moved, so it is drawn again from the document.
  const act = (a: BarAction) => {
    const refused = wiring.onAction?.(a);
    if (list.isConnected) showTimelineBar(slot, doc, { ...wiring, note: refused || null });
  };
  const markerRow = () => {
    const li = document.createElement("li");
    li.className = "timeline-bar-marker";
    // The separator is inside its list item: a list holds items alone (bug-reports #52).
    const line = document.createElement("span");
    line.setAttribute("role", "separator");
    line.setAttribute("aria-orientation", "vertical");
    line.setAttribute("aria-label", "Rollback marker");
    li.append(line);
    li.title = "Rollback marker: the items after it are not built. Drag it to roll back or forward";
    dragMarker(list, li, act, () => showTimelineBar(slot, doc, wiring), marker, (a) => wiring.onDragPreview?.(a));
    return li;
  };
  items.forEach((item, i) => {
    if (i === marker) list.append(markerRow());
    const li = document.createElement("li");
    li.className = "timeline-bar-item";
    li.dataset.item = item.id; // read by the e2e test
    li.dataset.icon = item.icon;
    if (item.suppressed) li.dataset.suppressed = "true";
    if (item.rolledBack) li.dataset.rolledBack = "true";
    if (item.failed) li.dataset.failed = "true";
    if (item.greyed !== null) li.dataset.greyed = "true";
    if (item.warning !== null) li.dataset.warned = "true";
    // The name, then on a line of its own what it is (U0e), then its marks.
    const words =
      `${item.label}\n${item.description}` +
      (item.suppressed ? " (turned off)" : "") +
      (item.greyed !== null ? ` (off while ${item.greyed} is turned off)` : "") +
      (item.rolledBack ? " (after the marker)" : "") +
      (item.failed ? (wiring.slow?.has(item.id) ? " (failed: took too long)" : item.reason !== null ? ` (failed: ${item.reason})` : " (failed)") : "") +
      (item.warning !== null ? ` (warning: ${item.warning})` : "");
    li.title = words;
    // Its card (timeline-card.ts) says all this and shows its shape, so the app's own hover box holds the title back and shows nothing.
    li.dataset.ownTip = "";
    // What takes the focus is a button filling the item, so a screen reader says it can be pressed (bug-reports #52). Not a
    // <button>: Safari gives a clicked one no focus, and Delete is for the item that has it.
    const press = document.createElement("span");
    press.className = "timeline-bar-press";
    press.setAttribute("role", "button");
    press.tabIndex = 0;
    if (wiring.picked === item.id) press.setAttribute("aria-current", "true"); // the picked one, said as well as shown
    li.addEventListener("pointerenter", (e) => {
      if (e.pointerType !== "touch" && e.buttons === 0) card(li, i);
    });
    li.addEventListener("pointerleave", () => hideCard(document));
    li.addEventListener("pointerdown", (e) => {
      pickedBy.set(slot, e.pointerType);
      if (e.pointerType !== "touch") hideCard(document); // a press may start a drag
    });
    press.addEventListener("focus", () => card(li, i));
    press.addEventListener("blur", () => hideCard(document));
    li.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      const m = e as MouseEvent;
      // The keyboard's menu key fires it at (0, 0): open by the item instead.
      const r = li.getBoundingClientRect();
      wiring.onMenu?.(item.id, m.clientX === 0 && m.clientY === 0 ? { x: r.left, y: r.top } : { x: m.clientX, y: m.clientY });
    });
    li.addEventListener("click", (e) => {
      const at = e.timeStamp;
      if (wiring.onOpen && isDoubleClick(lastClicks.get(slot), item.id, at)) {
        lastClicks.delete(slot);
        return wiring.onOpen(item.id);
      }
      lastClicks.set(slot, { id: item.id, at, x: (e as MouseEvent).clientX, y: (e as MouseEvent).clientY });
      wiring.onPick?.(item.id);
    });
    press.addEventListener("keydown", (e) => {
      const { key } = e as KeyboardEvent;
      if (key === " ") e.preventDefault(); // Space presses a button; it never scrolls the page
      if (key === "Enter" || key === " ") wiring.onPick?.(item.id);
    });
    // 24f6: dragged to a new place; a finger drags it once it is picked (a tap), and scrolls the row elsewhere.
    if (wiring.picked === item.id) li.classList.add("timeline-reorder-picked");
    dragItem(row, list, li, { doc, id: item.id, editing: wiring.editing ?? null, picked: wiring.picked === item.id, act, cancel: () => showTimelineBar(slot, doc, wiring), preview: (a) => wiring.onDragPreview?.(a) });
    press.innerHTML = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[item.icon]}</svg>`;
    const name = document.createElement("span");
    name.className = "timeline-bar-name";
    name.textContent = words;
    // On a wide window the item's name alone shows beside its picture (the words above are what is read out).
    const shown = document.createElement("span");
    shown.className = "timeline-bar-short";
    shown.setAttribute("aria-hidden", "true");
    shown.textContent = itemName(doc.timeline.features.find((f) => f.id === item.id)!);
    press.append(name, shown);
    li.append(press);
    list.append(li);
  });
  if (marker === items.length) list.append(markerRow());
  const item = items.find((it) => it.id === wiring.picked);
  if (item) {
    // The picked item's ⋯: its menu, opening upward from the bar. After the last item with the item's name on it (a phone
    // has no room for the name), never beside the item: there it pushed every later item along under the pointer.
    const slotLi = document.createElement("li");
    slotLi.className = "timeline-bar-more-slot";
    const more = document.createElement("button");
    more.type = "button";
    more.className = "timeline-bar-more";
    more.dataset.more = item.id; // read by the e2e test
    const named = document.createElement("span");
    named.className = "timeline-bar-more-name";
    named.textContent = itemName(doc.timeline.features.find((f) => f.id === item.id)!);
    more.append(named, "⋯");
    more.title = `${item.label}: more`;
    more.setAttribute("aria-label", `${item.label} options`);
    more.setAttribute("aria-haspopup", "menu");
    // ⋯ sticks to the bar's right end, so in a long timeline it can come up over the very item just picked.
    const drawn = () => [...list.querySelectorAll<HTMLElement>("li[data-item]")].find((x) => x.dataset.item === item.id)?.getBoundingClientRect();
    const over = (x: number) => {
      const r = drawn();
      return r !== undefined && r.width > 0 && x >= r.left && x <= r.right;
    };
    // A finger's tap on ⋯ right after the tap that picked the item is a press of ⋯, unless ⋯ came up over that item: a
    // mouse's second click, and a finger's second tap on the item under it, count as the double-click below.
    let pressedBy = "";
    more.addEventListener("pointerdown", (e) => (pressedBy = e.pointerType));
    more.addEventListener("click", (e) => {
      // The second click of a double-click on the item, landed here as the bar moved under it: Edit, not the menu.
      if (wiring.onOpen && (pressedBy === "mouse" || over(e.clientX)) && isDoubleClickHere(lastClicks.get(slot), item.id, e.timeStamp, e.clientX, e.clientY)) {
        lastClicks.delete(slot);
        return wiring.onOpen(item.id);
      }
      const r = more.getBoundingClientRect();
      wiring.onMenu?.(item.id, { x: r.left, y: r.top });
    });
    slotLi.append(more);
    // Once a double tap's time is past, the item comes out from under it.
    setTimeout(() => {
      const li = slotLi.isConnected ? drawn() : undefined;
      const under = li && li.width > 0 ? li.right + 4 - slotLi.getBoundingClientRect().left : 0;
      if (under > 0) list.scrollBy?.({ left: under, behavior: "smooth" });
    }, 600);
    if (item.failed && (wiring.slow?.has(item.id) || wiring.stopped?.has(item.id))) {
      // 35d4: the item took the kernel too long; Retry tries it again.
      const again = document.createElement("button");
      again.type = "button";
      again.className = "retry-row retry-row-bar";
      again.dataset.retry = item.id; // read by the e2e test
      again.textContent = "Retry";
      again.title = `Try ${item.label} again`;
      again.addEventListener("click", () => wiring.onRetry?.(item.id));
      slotLi.append(again);
    }
    list.append(slotLi);
  }
  // A tap between two items on a touch screen puts the marker there (24f5, `tapPlace`); a tap on an item picks it
  // instead, whatever the target: a phone moves a tap near an item onto the item (its touch adjustment), so a
  // tap in a narrow gap arrives as a click on an item, at a point moved onto it. Judged where the finger came down.
  let press: { type: string; x: number } = { type: "", x: 0 };
  list.addEventListener("pointerdown", (e) => (press = { type: e.pointerType, x: e.clientX }), { capture: true });
  list.addEventListener(
    "click",
    (e) => {
      if (press.type !== "touch" || (e.target as Element).closest(".timeline-bar-more-slot")) return;
      // At phone width each item takes a tap 40 px across (PHONE_TAP_PAD round it, timeline-bar.css): all of it picks.
      const phone = slot.ownerDocument.defaultView?.matchMedia?.("(max-width: 640px)").matches ?? false;
      const place = tapPlace(barEdges(list), press.x - list.getBoundingClientRect().left, list.scrollLeft, phone ? PHONE_TAP_PAD : 0);
      if (place === null) return;
      e.stopPropagation(); // not a pick of the item the tap was moved onto
      act({ kind: "marker", place });
    },
    { capture: true },
  );
  // The four playback buttons before the items (24f5), each off when it would do nothing or roll back the sketch being edited.
  const buttons = document.createElement("div");
  buttons.className = "timeline-marker-buttons";
  buttons.setAttribute("role", "group");
  buttons.setAttribute("aria-label", "Rollback marker");
  for (const b of playbackButtons(doc, wiring.editing ?? null)) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "timeline-marker-button";
    button.dataset.button = b.button; // read by the e2e test
    button.setAttribute("aria-label", b.label);
    button.title = b.off ? `${b.label}: ${b.off}` : b.label;
    // Off but still focusable and saying why; a click still goes to the app, where barEdit gives nothing
    // (already there) or the same refusal, shown where a phone, with no tooltips, can read it.
    if (b.off) button.setAttribute("aria-disabled", "true");
    button.innerHTML = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${BUTTON_ICONS[b.button]}</svg>`;
    button.addEventListener("click", () => act({ kind: "button", button: b.button }));
    buttons.append(button);
  }
  row.className = "timeline-marker timeline-reorder";
  row.append(buttons, list);
  if (wiring.note) {
    const note = document.createElement("div");
    note.className = "timeline-bar-note";
    note.setAttribute("role", "status");
    note.textContent = wiring.note;
    row.append(note);
  }
  // Timeline hunt, finding 2: the list is new on every redraw, so it would start scrolled to 0, taking the item just
  // picked (and its ⋯, a phone's only way to the menu) or the marker just moved out of sight. It keeps the old
  // list's scroll, then brings the picked item's ⋯, or else a marker that moved, into view.
  const old = slot.querySelector<HTMLElement>(":scope > .timeline-marker > .timeline-bar");
  const scroll = old?.scrollLeft ?? 0;
  const markerWas = lastMarkers.get(slot);
  lastMarkers.set(slot, marker);
  // A keyboard user's focused item would go with the old bar (focus falling to the page, so the Delete pressed next did
  // nothing: the merge queue's view-menu.mjs flake): the same item on the new bar takes focus back. Only the keyboard's
  // focus (:focus-visible): a tap's or click's is left to go, or the phone's card and sheet would come back over the
  // view after every redraw (timeline-card.mjs at 375 px, taps).
  const on = document.activeElement;
  const had = on !== null && slot.contains(on) && on.matches(":focus-visible") ? on.closest<HTMLElement>("[data-item]")?.dataset.item : undefined;
  slot.replaceChildren(row);
  list.scrollLeft = scroll;
  if (had !== undefined) [...list.querySelectorAll<HTMLElement>("[data-item]")].find((el) => el.dataset.item === had)?.querySelector<HTMLElement>(".timeline-bar-press")?.focus({ preventScroll: true });
  const shown = list.querySelector<HTMLElement>(".timeline-bar-more-slot") ?? (markerWas !== undefined && markerWas !== marker ? list.querySelector<HTMLElement>(".timeline-bar-marker") : null);
  if (shown) {
    // Measured from the start of the scrolled row, as `barEdges` measures.
    const bring = () => {
      if (!list.isConnected) return; // drawn again since: that drawing brings its own into view
      // The ⋯ stands over the row's right end while there is more to scroll to, so the item is brought clear of it.
      const more = shown.classList.contains("timeline-bar-more-slot");
      const it = (more ? list.querySelector(".timeline-reorder-picked")! : shown).getBoundingClientRect();
      const at = list.getBoundingClientRect().left - list.scrollLeft;
      list.scrollLeft = inView(list.scrollLeft, list.clientWidth - (more ? shown.getBoundingClientRect().width + PICK_CLEAR : 0), it.left - at, it.right - at);
    };
    // A pick's ⋯ only once a double click or tap could no longer come (DOUBLE_CLICK_MS): scrolled at once, the item
    // picked by the first tap would slide from under the finger and the second tap land beside it, so the sketch
    // never opened (seen at 375 px once the phone's 40 px tap areas spaced the items wider). A moved marker at once.
    if (shown.classList.contains("timeline-bar-more-slot")) (slot.ownerDocument.defaultView ?? globalThis).setTimeout(bring, DOUBLE_CLICK_MS);
    else bring();
  }
  // A finger has no hover: the item it picked shows its card above it, once the row has scrolled it into view
  // (the timer above, set first, runs first), until the pick ends. Never covers the view: it is the size of a tooltip.
  const pickedAt = items.findIndex((it) => it.id === wiring.picked);
  if (pickedAt >= 0 && pickedBy.get(slot) === "touch") {
    const li = [...list.querySelectorAll<HTMLElement>(".timeline-bar-item")].find((el) => el.dataset.item === items[pickedAt].id);
    if (li) (slot.ownerDocument.defaultView ?? globalThis).setTimeout(() => card(li, pickedAt), DOUBLE_CLICK_MS);
  }
}

/** How far (px) a picked item is brought clear of the ⋯ standing over the row's end: half the gap two 40 px taps need on a phone. */
const PICK_CLEAR = 20;

/** Where each slot's bar last had its marker, so a redraw knows the marker moved. */
const lastMarkers = new WeakMap<HTMLElement, number>();

/**
 * The scroll that shows the span `left`..`right` (from the start of the scrolled content) in a view `width` wide
 * now scrolled to `scroll`: unchanged when it is already in view, else the least move that brings it in (its start
 * first when it is wider than the view).
 */
export function inView(scroll: number, width: number, left: number, right: number): number {
  if (left < scroll || right - left > width) return Math.max(0, left);
  if (right > scroll + width) return right - width;
  return scroll;
}
