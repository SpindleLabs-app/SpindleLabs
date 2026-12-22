// Text typed in a box and not yet entered (no Enter, no leaving the box) kept across a redraw of the panel (merge
// review C4). The TestLab page draws its panel again from the stored study on every change and on answers that come
// later (the view looked up again), so a box typed in and not yet entered was replaced by a new one showing the stored
// value: an angle typed between a redraw's start and Enter was thrown away. Pure DOM: the page calls `typedIn` before
// it empties the panel and `carryTyped` after it has drawn it, and `watchTyping` once.

/** A box typed in and not yet entered: its text, and where the caret was if it had the focus. */
export type Typed = { value: string; focused: boolean; start: number | null; end: number | null };

const TYPED = "testlabTyped";

/** The boxes whose text can be typed (number and text boxes; a select or a tick box is entered as it changes). */
function boxes(root: ParentNode): HTMLInputElement[] {
  return [...root.querySelectorAll<HTMLInputElement>("input")].filter((i) => !["checkbox", "radio", "button", "submit", "range", "file", "color"].includes(i.type));
}

/** What names a box across redraws: its name and its label for screen readers (which names the load or group it is in). */
export function boxKey(box: HTMLInputElement): string {
  return `${box.name}|${box.getAttribute("aria-label") ?? ""}`;
}

/** Keys that name exactly one box in `root` (a key two boxes share is carried by neither: the redraw can't tell them apart). */
function unique(list: readonly HTMLInputElement[]): Map<string, HTMLInputElement> {
  const seen = new Map<string, HTMLInputElement | null>();
  for (const b of list) {
    const k = boxKey(b);
    seen.set(k, seen.has(k) ? null : b);
  }
  return new Map([...seen].filter((e): e is [string, HTMLInputElement] => e[1] !== null));
}

/**
 * Marks a box typed in on each keystroke (input) and unmarks it once its change is entered (change, caught on the way
 * down, before the box's own handler stores it and the panel is drawn again from what is stored).
 */
export function watchTyping(panel: HTMLElement): () => void {
  const typed = (e: Event) => {
    const t = e.target as HTMLInputElement | null;
    if (t && t.tagName === "INPUT") t.dataset[TYPED] = "";
  };
  const entered = (e: Event) => {
    const t = e.target as HTMLInputElement | null;
    if (t && t.tagName === "INPUT") delete t.dataset[TYPED];
  };
  panel.addEventListener("input", typed);
  panel.addEventListener("change", entered, true);
  return () => {
    panel.removeEventListener("input", typed);
    panel.removeEventListener("change", entered, true);
  };
}

/** The boxes in `panel` typed in and not yet entered, by `boxKey`. */
export function typedIn(panel: HTMLElement): Map<string, Typed> {
  const out = new Map<string, Typed>();
  const active = panel.ownerDocument.activeElement;
  for (const [k, b] of unique(boxes(panel))) {
    if (b.dataset[TYPED] === undefined) continue;
    const focused = b === active;
    let start: number | null = null;
    let end: number | null = null;
    try {
      start = b.selectionStart;
      end = b.selectionEnd;
    } catch {
      // A number box has no caret to read in some browsers.
    }
    out.set(k, { value: b.value, focused, start, end });
  }
  return out;
}

/** Puts each typed box's text back in the redrawn box of the same key (still marked typed), with the focus it had. */
export function carryTyped(panel: HTMLElement, typed: ReadonlyMap<string, Typed>) {
  if (typed.size === 0) return;
  const now = unique(boxes(panel));
  for (const [k, t] of typed) {
    const b = now.get(k);
    if (!b || b.disabled) continue;
    b.value = t.value;
    b.dataset[TYPED] = "";
    if (t.focused) {
      b.focus();
      try {
        if (t.start !== null && t.end !== null) b.setSelectionRange(t.start, t.end);
      } catch {
        // As above: no caret in a number box in some browsers.
      }
    }
  }
}
