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

/**
 * Calls `close` for a press and its release on the backdrop of `box`: a <dialog>, or a layer over the whole page that is
 * made anew each time it opens. Presses in the first REPEAT_MS after it opens are the tail of the press that opened it.
 */
export function closeOnBackdrop(box: HTMLElement, close: () => void, parts: BackdropParts = {}): void {
  const now = parts.now ?? (() => performance.now());
  let openedAt = now();
  let began = false;
  const Observer = box.ownerDocument.defaultView?.MutationObserver;
  if (box.localName === "dialog" && Observer)
    new Observer(() => {
      if (!box.hasAttribute("open")) return;
      openedAt = now();
      began = false;
    }).observe(box, { attributes: true, attributeFilter: ["open"] });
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
