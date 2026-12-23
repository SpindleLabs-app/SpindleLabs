// Text typed in a box and not yet entered (no Enter, no leaving the box) kept across a redraw of the panel (merge
// review C4). The TestLab page draws its panel again from the stored study on every change and on answers that come
// later (the view looked up again), so a box typed in and not yet entered was replaced by a new one showing the stored
// value: an angle typed between a redraw's start and Enter was thrown away. Pure DOM: the page calls `typedIn` before
// it empties the panel and `carryTyped` after it has drawn it, and `watchTyping` once.
// A box the cursor was put in and nothing typed yet keeps the cursor too: a redraw just then took it away, and the
// typing that followed went nowhere (a load case's new name, on a slow machine).

/**
 * A box to carry: its text (null when nothing was typed in it, so the redrawn box keeps the stored value), and where
 * the caret was if it had the focus.
 */
export type Typed = {
  value: string | null;
  focused: boolean;
  start: number | null;
  end: number | null;
  /** A list or button the focus is on instead: its place among the `of` alike (`controlKey`). */
  control?: { key: string; nth: number; of: number };
};

const TYPED = "testlabTyped";
/** On a box whose change is being entered: its handler draws the panel again, and the cursor leaves the box as ever. */
const ENTERED = "testlabEntered";

/** The boxes whose text can be typed (number and text boxes; a select or a tick box is entered as it changes). */
function boxes(root: ParentNode): HTMLInputElement[] {
  return [...root.querySelectorAll<HTMLInputElement>("input")].filter((i) => !["checkbox", "radio", "button", "submit", "range", "file", "color"].includes(i.type));
}

/** What names a box across redraws: its name and its label for screen readers (which names the load or group it is in). */
export function boxKey(box: HTMLInputElement): string {
  return `${box.name}|${box.getAttribute("aria-label") ?? ""}`;
}

/** What a list or button is called across redraws; several can be called alike ("Pick faces to push" on each load). */
const controlKey = (c: HTMLElement) => [c.tagName, c.getAttribute("name") ?? "", c.getAttribute("aria-label") ?? "", c.dataset.testlab ?? "", c.tagName === "BUTTON" ? c.textContent : ""].join("|");
const alike = (panel: HTMLElement, key: string) => [...panel.querySelectorAll<HTMLElement>("select, button")].filter((c) => controlKey(c) === key);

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
    if (!t || t.tagName !== "INPUT") return;
    t.dataset[TYPED] = "";
    delete t.dataset[ENTERED];
  };
  const entered = (e: Event) => {
    const t = e.target as HTMLInputElement | null;
    if (!t || t.tagName !== "INPUT") return;
    delete t.dataset[TYPED];
    t.dataset[ENTERED] = "";
  };
  // A button pressed loses the focus to the redraw its press makes, as ever: a held Enter must not press the new one again.
  const pressed = (e: Event) => {
    const b = (e.target as Element | null)?.closest?.("button");
    if (b) (b as HTMLElement).dataset[ENTERED] = "";
  };
  panel.addEventListener("input", typed);
  panel.addEventListener("change", entered, true);
  panel.addEventListener("click", pressed, true);
  return () => {
    panel.removeEventListener("input", typed);
    panel.removeEventListener("change", entered, true);
    panel.removeEventListener("click", pressed, true);
  };
}

/** The boxes in `panel` typed in and not yet entered, and the one the cursor is in, by `boxKey`; and the list or button the focus is on. */
export function typedIn(panel: HTMLElement): Map<string, Typed> {
  const out = new Map<string, Typed>();
  const active = panel.ownerDocument.activeElement;
  for (const [k, b] of unique(boxes(panel))) {
    const typed = b.dataset[TYPED] !== undefined;
    const focused = b === active;
    if (!typed && !(focused && b.dataset[ENTERED] === undefined)) continue;
    let start: number | null = null;
    let end: number | null = null;
    try {
      start = b.selectionStart;
      end = b.selectionEnd;
    } catch {
      // A number box has no caret to read in some browsers.
    }
    out.set(k, { value: typed ? b.value : null, focused, start, end });
  }
  // The list or button the keyboard is on (Tab out of a box just typed in lands on one before the panel is drawn again).
  if (active !== null && panel.contains(active) && /^(SELECT|BUTTON)$/.test(active.tagName) && (active as HTMLElement).dataset[ENTERED] === undefined) {
    const key = controlKey(active as HTMLElement);
    const all = alike(panel, key);
    out.set(`control ${key}`, { value: null, focused: true, start: null, end: null, control: { key, nth: all.indexOf(active as HTMLElement), of: all.length } });
  }
  return out;
}

/** Puts each typed box's text back in the redrawn box of the same key (still marked typed), and the focus a box had. */
export function carryTyped(panel: HTMLElement, typed: ReadonlyMap<string, Typed>) {
  if (typed.size === 0) return;
  const now = unique(boxes(panel));
  for (const [k, t] of typed) {
    if (t.control) {
      const all = alike(panel, t.control.key);
      // Another number of them: a load came or went, so which one it was can't be told.
      if (all.length === t.control.of) all[t.control.nth]!.focus({ preventScroll: true });
      continue;
    }
    const b = now.get(k);
    if (!b || b.disabled) continue;
    if (t.value !== null) {
      b.value = t.value;
      b.dataset[TYPED] = "";
    }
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
