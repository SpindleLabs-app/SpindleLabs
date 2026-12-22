// The line over the view while the design is not shown whole because of the
// timeline: stepped back ("3 later steps are not shown."), with the
// button that brings them back, or a step just suppressed. The part changed
// or vanished with no word, and a slip on the bar did it (beginner runs,
// 22 Dec 2026). `hiddenSteps` is pure; `hiddenStepsNote` is the line.
// Styles: src/styles/hidden-steps.css.

import type { DesignDocument } from "./document.ts";
import { designBodies } from "./browser.ts";
import { BUTTON_LABELS, timelineBarItems } from "./timeline-bar.ts";

/** What the line says, its button's word, and what that does. */
export type HiddenSteps = { words: string; go: string } & ({ does: "end" } | { does: "unsuppress"; id: string });

/**
 * What the line says of `doc`, or null for nothing. Steps after the marker come first, as going to the end is what
 * brings them back. `suppressed` is the step the person has just suppressed. With no body at all the last suppressed step
 * is named whenever it was suppressed, as the empty view has nothing else to say why.
 */
export function hiddenSteps(doc: DesignDocument, suppressed: string | null): HiddenSteps | null {
  const { items, marker } = timelineBarItems(doc);
  const later = items.length - marker;
  if (later > 0) return { words: later === 1 ? "1 later step is not shown." : `${later} later steps are not shown.`, go: BUTTON_LABELS.end, does: "end" };
  const off = doc.timeline.features.filter((f) => f.suppressed);
  const f = off.find((x) => x.id === suppressed) ?? (designBodies(doc).length === 0 ? off.at(-1) : undefined);
  return f === undefined ? null : { words: `${f.provenance.self.label} is suppressed, not deleted.`, go: "Unsuppress", does: "unsuppress", id: f.id };
}

export interface HiddenStepsNote {
  readonly element: HTMLElement;
  /** Shows the line, or puts it away (null). */
  show(now: HiddenSteps | null): void;
}

/** The line in `host` (the 3D view), its button calling `go`. Only the button takes a press: the rest is the view's. */
export function hiddenStepsNote(host: HTMLElement, go: (now: HiddenSteps) => void): HiddenStepsNote {
  const doc = host.ownerDocument;
  const element = doc.createElement("div");
  element.className = "hidden-steps";
  element.id = "hidden-steps"; // read by the e2e test
  element.hidden = true;
  const words = doc.createElement("span");
  words.setAttribute("role", "status");
  const button = doc.createElement("button");
  button.type = "button";
  button.id = "hidden-steps-go";
  let shown: HiddenSteps | null = null;
  button.addEventListener("click", () => shown && go(shown));
  element.append(words, button);
  host.append(element);
  return {
    element,
    show(now) {
      shown = now;
      element.hidden = now === null;
      // Written only when it changes, so a screen reader hears it once, not at every redraw of the bar.
      const [said, does] = [now?.words ?? "", now?.go ?? ""];
      if (words.textContent !== said) words.textContent = said;
      if (button.textContent !== does) button.textContent = does;
    },
  };
}
