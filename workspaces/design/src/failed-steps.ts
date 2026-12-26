// The strip over the view while a step of the design didn't work: which one,
// a button that opens it and one that says why. A failed step was a small
// red mark on the timeline and a missing shape, and nothing led to its cure.
// `failedSteps` is pure; `failedStepsNote` is the strip.
// Styles: src/styles/failed-steps.css.

import type { DesignDocument } from "./document.ts";
import { timelineBarItems } from "./timeline-bar.ts";

/** What the strip says, and the step its buttons are about: the first that failed, as a later one often fails with it. */
export interface FailedSteps {
  words: string;
  id: string;
  name: string;
}

/** What the strip says of `doc` with the items `failed` in the last rebuild, or null while every step works. */
export function failedSteps(doc: DesignDocument, failed: ReadonlySet<string>): FailedSteps | null {
  const broken = timelineBarItems(doc, failed).items.filter((i) => i.failed);
  if (broken.length === 0) return null;
  const { id } = broken[0]!;
  const name = doc.timeline.features.find((f) => f.id === id)!.provenance.self.label;
  return { words: broken.length === 1 ? `${name} didn't work.` : `${broken.length} steps didn't work.`, id, name };
}

export interface FailedStepsNote {
  readonly element: HTMLElement;
  /** Shows the strip, or puts it away (null). `fixable`: the step has a panel to open, so Fix it shows. */
  show(now: FailedSteps | null, fixable?: boolean): void;
}

/** The strip in `host` (the 3D view). Only its buttons take a press: the rest is the view's. */
export function failedStepsNote(host: HTMLElement, on: { fix(id: string): void; why(id: string): void }): FailedStepsNote {
  const doc = host.ownerDocument;
  const element = doc.createElement("div");
  element.className = "failed-steps";
  element.id = "failed-steps"; // read by the e2e test
  element.hidden = true;
  const mark = doc.createElement("span");
  mark.className = "failed-steps-mark";
  mark.setAttribute("aria-hidden", "true");
  mark.textContent = "⚠";
  // Not a status: the app already says a step that breaks, with why (workspace.ts showFailed).
  const words = doc.createElement("span");
  words.id = "failed-steps-words";
  let shown: FailedSteps | null = null;
  const button = (id: string, text: string, go: (step: string) => void) => {
    const b = doc.createElement("button");
    b.type = "button";
    b.id = id;
    b.textContent = text;
    b.addEventListener("click", () => shown && go(shown.id));
    return b;
  };
  const fix = button("failed-steps-fix", "Fix it", on.fix);
  const why = button("failed-steps-why", "Why?", on.why);
  element.append(mark, words, fix, why);
  host.append(element);
  return {
    element,
    show(now, fixable = true) {
      shown = now;
      element.hidden = now === null;
      if (now === null) return;
      words.textContent = now.words;
      fix.hidden = !fixable;
      // Several failed: the words don't name the one the buttons are about, so the buttons do.
      fix.setAttribute("aria-label", `Fix it: open ${now.name}`);
      why.setAttribute("aria-label", `Why? Show what went wrong with ${now.name}`);
      fix.title = `Open ${now.name}`;
      why.title = `See what went wrong with ${now.name}`;
    },
  };
}
