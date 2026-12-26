// Deleting a sketch from the browser (step 24e4, the owner's rule from the
// reference app): a right-click on a sketch's row in the Sketches group, or
// its "⋯" button (for touch and the keyboard), opens a menu with Delete.
// A sketch no other item is built from goes at once, as one undo step; one
// that is used asks first, naming what is built from it and what happens
// to each: an extrude that keeps its last shape shows the warning, one with
// no shape to keep fails, and a sketch on one of its faces stays where it
// is with its plane lost (26c, Q1), and what is built from that sketch stays
// too with its source lost (26e); a sketch with a point snapped to one of
// its edges keeps that point where it is, saying it is lost (27c, the naming
// model's rule 13). What the box says is worked out from the very
// document the delete would record (`deleteItem`, then `settleKept`), so
// it can't promise a kept shape the rebuild then doesn't have.
// Styles: src/styles/delete-ask.css.

import { arrowKeys, closeOnBackdrop, dialogButton, dialogShell } from "@fission/ui";
import type { Feature, KernelCalls } from "@fission/core";
import { bodyItem, isMoveItem, isSketchExtrude, isSketchItem, type DesignDocument } from "./document.ts";
import { movedBodies } from "./move.ts";
import { faceFeature, isFaceSketch } from "./face-sketch.ts";
import { constructPlaneItem } from "./construct-data.ts";
import { settleKept, type BodyCache } from "./rebuild.ts";
import { deleteItem, itemName, lineUpsLetGo } from "./timeline-edits.ts";
import { bodyWords, shapings } from "./body-uses.ts";
import { profileParts } from "./extrude-profiles.ts";

/** What the box asks before a used item is deleted. */
export interface DeleteQuestion {
  /** "Delete Sketch 1?" */
  heading: string;
  /** What is built from it, in one sentence. */
  words: string;
  /** What happens to each of those, one line and one item each; the box shows them as a list, then `UNDO_WORDS`. */
  each: readonly string[];
  /**
   * The items whose bodies go with it (live previews batch 3: drawn red in the view while the box asks): the item
   * itself and those built from it that have no shape to keep and fail. A body a later item changes is not here (the
   * words say it changes), nor a Move's (it moves what is left, or nothing).
   */
  goes: readonly string[];
}

/** The document a confirmed delete records (kept shapes settled), and the question to ask first, or null when nothing is built from the item. */
export interface DeletePlan {
  next: DesignDocument;
  ask: DeleteQuestion | null;
}

/** The box's last line, whatever it asks about. */
export const UNDO_WORDS = "Undo brings it all back.";

/** How many items the first sentence names; past that it counts them (the list under it names each). */
const NAMED = 6;

/** "A", "A and B", "A, B and C". */
export function listWords(names: readonly string[]): string {
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/**
 * The question for deleting item `id` from `before`, given `after`, the
 * document the delete records (kept shapes already settled): null when no
 * other item is built from it. An item built from it keeps its last shape
 * when `after` keeps one for it; otherwise it has none to keep and stops
 * working. A sketch on one of its faces stays, held where it is (26c, Q1).
 * Each item is named once, with the worst that happens to it.
 */
export function deleteWords(was: DesignDocument, after: DesignDocument, id: string): DeleteQuestion | null {
  const before = lineUpsLetGo(was, was.sketches.map((s) => s.id), id); // a sketch only in line with it doesn't use it
  const item = before.timeline.features.find((f) => f.id === id);
  if (!item) throw new Error(`there is no item ${id} in the timeline`);
  const name = itemName(item);
  const users = before.timeline.features.filter((f) => f.dependsOn.includes(id));
  // SL #506 item 2: a later item working on a body this one placed or changed (body-uses.ts) changes when it goes.
  const shaped = shapings(before.timeline.features).filter((s) => s.by === item && !users.includes(s.of));
  const later = [...new Map(shaped.map((s) => [s.of.id, s] as const)).values()];
  if (users.length === 0 && later.length === 0) return null;
  // The shapes kept of this sketch's profiles, each filed under its own key (`profileParts`' ids: "<extrude>/profile:k"
  // after the first, version 20, SL #632; SL #611): it keeps its last shape when each of them does.
  const keptAll = (f: Feature) => {
    const parts = profileParts(f).filter((p) => p.intent.parameters.sketch === id);
    return (parts.length > 0 ? parts : [f]).every((p) => after.kept !== undefined && Object.hasOwn(after.kept, p.id));
  };
  const keeping = users.filter((f) => isSketchExtrude(f) && keptAll(f));
  // 59a3: a sketch on a construction plane deleted stays where it is too, its plane lost.
  const onPlane = (f: Feature) => isSketchItem(f) && constructPlaneItem(f.intent.parameters.plane) === id;
  const staying = users.filter((f) => (isFaceSketch(f) && faceFeature(f.intent.parameters.plane as string) === id) || onPlane(f));
  // 27c and 27d (rule 13): a sketch only pinned to its edges, or projecting them, keeps those points and edges where they are.
  const holding = users.filter((f) => isSketchItem(f) && !staying.includes(f));
  const content = (f: { id: string }) => before.sketches.find((s) => s.id === f.id);
  const pins = holding.some((f) => content(f)?.pins?.some((p) => p.feature === id));
  const projects = holding.some((f) => content(f)?.projected?.some((p) => p.feature === id));
  const held = pins && projects ? "snapped points and projected edges" : projects ? "projected edges" : "snapped points";
  // 26e (Q1): what is built from a sketch that stays stays with it, saying its source is lost.
  const built = before.timeline.features.filter((f) => isSketchExtrude(f) && staying.some((s) => f.dependsOn.includes(s.id)));
  // A Move has no shape of its own: with nothing left to move it fails; else it moves the rest and shows a warning (SL #506 item 4).
  const moving = users.filter(isMoveItem);
  // What fails with it makes no body for a Move to take either: a Combine on it as target (SL #760 item 3, #820).
  const failing = new Set(users.filter((f) => !isMoveItem(f) && !keeping.includes(f) && !staying.includes(f) && !holding.includes(f)).map((f) => f.id));
  const moveWords = (m: Feature): string => {
    const others = [...new Set(movedBodies(m).map((b) => bodyItem(b)).filter((f): f is string => typeof f === "string" && f !== id && !failing.has(f)))].flatMap((f) => {
      const other = before.timeline.features.find((x) => x.id === f);
      return other ? [itemName(other)] : [];
    });
    return others.length === 0 ? "stops working: nothing is left for it to move" : `moves only ${listWords(others)}, with a warning`;
  };
  /** What happens to `f`, or null when the delete doesn't reach it: a cut on a sketch that stays stops working all the same, so failing comes first. */
  const fate = (f: Feature): string | null => {
    if (failing.has(f.id)) return "stops working";
    if (keeping.includes(f)) return "keeps its last shape, with a warning";
    if (staying.includes(f)) return `stays where it is, but loses its ${onPlane(f) ? "plane" : "face"}`;
    if (holding.includes(f)) return `stays as it is, but its ${held} no longer follow ${name}`;
    if (moving.includes(f)) return moveWords(f);
    if (built.includes(f)) return "stays where it is, with a warning";
    const shaping = later.find((s) => s.of === f);
    return shaping ? `changes: it uses ${bodyWords(before, shaping.body)} as ${name} leaves it` : null;
  };
  const reached = before.timeline.features.flatMap((f) => {
    const what = fate(f);
    return what === null ? [] : [{ f, line: `${itemName(f)} ${what}` }];
  });
  const one = reached.length === 1;
  const onlyMoves = reached.every(({ f }) => moving.includes(f));
  const uses = reached.some(({ f }) => moving.includes(f) || !(users.includes(f) || built.includes(f)));
  const on = onlyMoves ? (one ? "moves" : "move") : uses ? (one ? "uses" : "use") : `${one ? "is" : "are"} built ${isSketchItem(item) ? "from" : "on"}`;
  const who = reached.length > NAMED ? `${reached.length} later items` : listWords(reached.map(({ f }) => itemName(f)));
  return { heading: `Delete ${name}?`, words: `${who} ${on} ${name}.`, each: reached.map((r) => r.line), goes: [id, ...failing] };
}

/**
 * What deleting item `id` would record, and what to ask first (the kernel
 * says which outlines close, for the kept shapes). Settled on `cache` when
 * given (the app's: it reuses the bodies drawn, and a body the kernel
 * fails to free is freed later, T6b), else on one of its own.
 */
export async function planDelete(kernel: KernelCalls, doc: DesignDocument, id: string, cache?: BodyCache): Promise<DeletePlan> {
  const next = await settleKept(kernel, doc, deleteItem(doc, id), cache);
  return { next, ask: deleteWords(doc, next, id) };
}

/** An entry of the row menu (24f3: the timeline's item menu): its button is `row-menu-<action>`; an off one is shown greyed with why. */
export interface RowMenuEntry {
  action: string;
  label: string;
  off: string | null;
  /** The first of a new group: a line over it. */
  gap?: true;
  run: () => void;
}

export interface DeleteAsk {
  /** Opens the row menu for item `name` ("Sketch 1") at a point on the screen with these entries; an entry's `run` runs on its button. */
  menu(name: string, at: { x: number; y: number }, entries: readonly RowMenuEntry[]): void;
  /** Opens the box asking `q`; `onConfirm` runs only on its Delete button, `onShut` once the box closes however it closes. */
  ask(q: DeleteQuestion, onConfirm: () => void, onShut?: () => void): void;
  /** Closes the menu and the box (a sketch started, Undo). */
  close(): void;
  /** Whether the menu or the box is open. */
  readonly open: "menu" | "ask" | null;
}

/**
 * The row menu and the box, both native modal dialogs in `slot`'s page (so
 * they sit above everything, the phone's browser drawer too). Cancel,
 * Escape or a click outside close either and nothing changes; keys pressed
 * in them never reach the app's shortcuts; the box's Cancel has the focus,
 * so Enter alone never deletes.
 */
export function deleteAsk(slot: HTMLElement): DeleteAsk {
  const document = slot.ownerDocument;
  const holder = document.createElement("div");
  holder.className = "delete-ask";
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, id: string, text = "") => {
    const el = document.createElement(tag);
    el.id = id;
    el.textContent = text;
    return el;
  };
  const button = (id: string, text: string) => {
    const b = make("button", id, text);
    b.type = "button";
    return b;
  };

  const menu = make("dialog", "row-menu");
  menu.className = "delete-ask-menu";
  menu.setAttribute("role", "menu");

  // The box is on the shared frame (dialog-shell.ts).
  const shell = dialogShell(document, { id: "delete-ask", title: "", className: "delete-ask-box", size: "question", into: holder, leave: () => shut(box) });
  const { dialog: box, title: heading } = shell;
  heading.id = "delete-ask-heading";
  box.setAttribute("aria-labelledby", heading.id);
  box.setAttribute("aria-describedby", "delete-ask-words delete-ask-each delete-ask-undo");
  const words = make("p", "delete-ask-words");
  const each = make("ul", "delete-ask-each");
  const undo = make("p", "delete-ask-undo", UNDO_WORDS);
  undo.className = "dialog-shell-note";
  shell.body.append(words, each, undo);
  const cancel = dialogButton(document, "Cancel", "plain", "delete-ask-cancel");
  const go = dialogButton(document, "Delete", "danger", "delete-ask-confirm");
  shell.foot.append(cancel, go);
  holder.prepend(menu);
  slot.append(holder);

  let onConfirm = () => {};
  /** Called once as the box closes (Delete, Cancel, Escape, a click outside, `close`): the view's red goes. */
  let onShut: (() => void) | null = null;
  const shutDone = () => {
    const then = onShut;
    onShut = null;
    then?.();
  };
  box.addEventListener("close", shutDone); // Escape closes the dialog by itself
  // Where the open menu was asked for: at the pointer, kept on the screen, and kept there again whenever the window
  // changes size (a phone turned from upright to sideways left it mostly off the screen: clumsy-human hunt 11-04).
  let menuAt = { x: 0, y: 0 };
  const placeMenu = () => {
    const view = document.defaultView;
    const w = view?.innerWidth ?? 0;
    const h = view?.innerHeight ?? 0;
    const r = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(0, Math.min(menuAt.x, w - r.width))}px`;
    menu.style.top = `${Math.max(0, Math.min(menuAt.y, h - r.height))}px`;
  };
  // Listened for only while the menu is open (a Design mounted again makes a new one).
  menu.addEventListener("close", () => document.defaultView?.removeEventListener("resize", placeMenu));
  const shut = (d: HTMLDialogElement) => {
    if (d.open) d.close();
    if (d === box) shutDone();
  };
  // A click on the backdrop (outside the menu) is a cancel.
  closeOnBackdrop(menu, () => shut(menu));
  // The app's shortcuts listen on the document: keep these keys to the menu (Escape closes it).
  menu.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      shut(menu);
    }
    e.stopPropagation();
    arrowKeys(e);
  });
  // A right-click inside is not the page's own menu.
  for (const d of [menu, box]) d.addEventListener("contextmenu", (e) => e.preventDefault());
  cancel.addEventListener("click", () => shut(box));
  go.addEventListener("click", () => {
    shut(box);
    onConfirm();
  });

  return {
    menu(name, at, entries) {
      shut(box);
      menu.setAttribute("aria-label", name);
      menu.replaceChildren(
        ...entries.map((e) => {
          const b = button(`row-menu-${e.action}`, e.label);
          b.setAttribute("role", "menuitem");
          // "Edit sizes" reads "Edit Extrude 1" (25a2), "Edit Sketch" "Edit Sketch 1" (25a3); "Go back to this step", "Go back to Sketch 1".
          b.setAttribute("aria-label", e.action === "edit" || e.action === "edit-sketch" ? `Edit ${name}` : e.action === "new-face" ? `${e.label} for ${name}` : e.action.endsWith("-face") ? `${e.label} of ${name}` : e.action === "marker" ? e.label.replace("this step", name) : `${e.label} ${name}`);
          if (e.gap) b.classList.add("delete-ask-gap");
          if (e.off !== null) {
            // Greyed, with why under its words (a phone shows no tooltip).
            b.disabled = true;
            b.title = e.off;
            const why = document.createElement("span");
            why.className = "delete-ask-off";
            why.textContent = e.off;
            b.append(why);
          }
          b.addEventListener("click", () => {
            shut(menu);
            e.run();
          });
          return b;
        }),
      );
      if (typeof menu.showModal === "function") menu.showModal();
      else menu.setAttribute("open", "");
      menuAt = at;
      placeMenu();
      document.defaultView?.addEventListener("resize", placeMenu);
      menu.querySelector<HTMLButtonElement>("button:not([disabled])")?.focus();
    },
    ask(q, run, then) {
      shut(menu);
      onConfirm = run;
      onShut = then ?? null;
      heading.textContent = q.heading;
      words.textContent = q.words;
      each.hidden = q.each.length === 0;
      each.replaceChildren(
        ...q.each.map((line) => {
          const li = document.createElement("li");
          li.textContent = line;
          return li;
        }),
      );
      shell.show(cancel);
    },
    close() {
      shut(menu);
      shut(box);
    },
    get open() {
      return menu.open ? "menu" : box.open ? "ask" : null;
    },
  };
}
