// The fit list under a circle's Diameter box (FK2, Ben's design of
// 2026-10-28): a small "+ Fit" under the number tags the circle with what the
// hole or peg it makes is for (an M3 bolt's clearance, a 6 mm pin's slide
// fit). The number stays the design's size, visible and editable; the tag
// only records the purpose. Printing it at the size that fits (FK3, from
// Printer fits' measures) is not built yet, so the tooltip and SliceLab say
// tagged holes print at the size typed (bug-reports #37). A native list, so a phone
// shows its own picker. Styles: src/styles/fit-tag.css.

import { FIT_CHOICES, fitId, fitOfId, type Fit } from "@fission/print";

/** The list's words when nothing is picked: the "+" of Ben's design. */
export const NO_FIT_LABEL = "+ Fit";

export interface FitPicker {
  readonly element: HTMLSelectElement;
  /** Shows `fit` as picked (null: none), hearing nothing. */
  set(fit: Fit | null): void;
  /**
   * Lets go of `picked` and the list's own listeners, for a Design put away: Chrome keeps a list it has made even once
   * it is out of the page, and its listeners held the old Design's panels with it (closed-views.mjs, 2026-11-08).
   */
  dispose(): void;
}

/** The list; `picked` hears each choice a person makes (null: "+ Fit", none). */
export function fitPicker(document: Document, picked: (fit: Fit | null) => void): FitPicker {
  const select = document.createElement("select");
  select.id = "typed-fit";
  select.className = "fit-tag";
  select.title = "What this hole or peg is for: a note on the design for now. It prints at the size typed here; printing it at the size that fits your printer is coming next.";
  select.setAttribute("aria-label", "Fit: what this hole or peg is for");
  const none = document.createElement("option");
  none.value = "";
  none.textContent = NO_FIT_LABEL;
  select.append(none);
  const groups = new Map<string, HTMLOptGroupElement>();
  for (const c of FIT_CHOICES) {
    let g = groups.get(c.group);
    if (!g) {
      g = document.createElement("optgroup");
      g.label = c.group;
      groups.set(c.group, g);
      select.append(g);
    }
    const o = document.createElement("option");
    o.value = c.id;
    o.textContent = c.label;
    g.append(o);
  }
  const listening = new AbortController();
  let heard: ((fit: Fit | null) => void) | null = picked;
  select.addEventListener("change", () => heard?.(fitOfId(select.value)), { signal: listening.signal });
  // Its keys stay in it: a letter picks an option, never a sketch tool behind it, and Enter or Escape is the list's own.
  select.addEventListener("keydown", (e) => e.stopPropagation(), { signal: listening.signal });
  return {
    element: select,
    set(fit) {
      select.value = fit ? fitId(fit) : "";
      select.classList.toggle("fit-tag-on", fit !== null);
    },
    dispose() {
      heard = null;
      listening.abort();
      select.remove();
    },
  };
}
