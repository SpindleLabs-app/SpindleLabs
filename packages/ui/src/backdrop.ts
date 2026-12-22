// Closing a box by a press on the dimmed page round it (key and click hunt 22 Dec 2026). Every box did this its own
// way, and three things went wrong with them:
// - the second press of a double-click on the button that opens a box landed on the backdrop and shut it (C6-3, B2-1);
// - a drag over a box's text let go outside it shut the box and lost what was typed (C6-4);
// - a box shut as the finger landed was gone by the time the tap's click came, which pressed the button behind (C5-2).
// So a box closes on the click, and only when the press began on its backdrop, REPEAT_MS or more after it opened.
import { REPEAT_MS } from "./press-guard.ts";

/** What of `now`'s clock and the page a test may stand in for. */
export interface BackdropParts {
  now?: () => number;
}

/** Whether `e` is on the backdrop of `box`: on the box's own element, and for a <dialog> (whose backdrop is part of it) outside the box as drawn. */
function onBackdrop(box: HTMLElement, e: MouseEvent): boolean {
  if (e.target !== box) return false;
  if (box.localName !== "dialog") return true; // a layer over the whole page, with the box inside it
  const r = box.getBoundingClientRect();
  return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
}

/** What to run as each box opens, by document. */
const opened = new WeakMap<Document, WeakMap<Element, () => void>>();

/**
 * Runs `run` each time `box`, a <dialog>, opens. One watch on the page serves every box and holds none of them: with a
 * watch for each, every workspace put away in the journeys stayed in memory, until they ran out of it (SL #1118).
 */
function whenOpened(box: HTMLElement, run: () => void): void {
  const doc = box.ownerDocument;
  const Observer = doc.defaultView?.MutationObserver;
  if (!Observer) return;
  let runs = opened.get(doc);
  if (!runs) {
    const byBox = (runs = new WeakMap());
    opened.set(doc, runs);
    new Observer((changes) => {
      for (const { target } of changes) if ((target as Element).hasAttribute("open")) byBox.get(target as Element)?.();
    }).observe(doc, { attributes: true, attributeFilter: ["open"], subtree: true });
  }
  runs.set(box, run);
}

/**
 * Calls `close` for a press and its release on the backdrop of `box`: a <dialog>, or a layer over the whole page that is
 * made anew each time it opens. Presses in the first REPEAT_MS after it opens are the tail of the press that opened it.
 */
export function closeOnBackdrop(box: HTMLElement, close: () => void, parts: BackdropParts = {}): void {
  const now = parts.now ?? (() => performance.now());
  let openedAt = now();
  let began = false;
  if (box.localName === "dialog")
    whenOpened(box, () => {
      openedAt = now();
      began = false;
    });
  // After a drag of picked text WebKit sends the next press as a mousedown with no pointerdown before it.
  let dragged = false;
  const pressed = (e: MouseEvent) => {
    dragged = false;
    began = onBackdrop(box, e) && now() - openedAt >= REPEAT_MS;
  };
  box.addEventListener("dragstart", () => (dragged = true));
  box.addEventListener("pointerdown", pressed);
  box.addEventListener("mousedown", (e) => dragged && pressed(e));
  box.addEventListener("click", (e) => {
    const meant = began && onBackdrop(box, e);
    began = false;
    if (meant) close();
  });
}
