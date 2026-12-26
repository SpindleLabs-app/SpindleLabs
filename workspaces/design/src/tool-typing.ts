// Typing goes where the person is looking (beginner rework A7 and A10; the expert and beginner runs of 22 December 2026).
//
// A number box pressed for the first time selects its number, so what is typed replaces it: a press put the cursor in
// the text, and "10" typed into a 7 made a part 107 mm tall. Once something is typed, or the box pressed again, a press
// puts the cursor where it lands. Boxes for names are never selected whole.
//
// While a tool's panel is open, the digits, the minus and the point go to its number box from wherever the last press
// was, and Enter is its OK: a button or a list pressed in the panel gives the keys back (Enter after Through all
// pressed Through all again), and so does a press on the view. Reached with Tab, a control keeps the keys as ever.

/** The panels of the tools with an OK, by id. */
export const TOOL_PANELS: readonly string[] = ["extrude-panel", "feature-edit", "move-panel", "combine-panel", "chamfer-panel", "shell-panel", "pattern-panel", "copy-panel", "construct-panel"];
/** The number boxes: every one asks a phone for the number keys. */
export const NUMBER_BOX = 'input[inputmode="decimal"], input[inputmode="numeric"], input[type="number"]';

const numberBox = (target: EventTarget | null): HTMLInputElement | null => {
  const el = target as HTMLInputElement | null;
  return typeof el?.matches === "function" && el.matches(NUMBER_BOX) ? el : null;
};

/** The first press on any number box in `root` selects its number. */
export function firstPressSelects(root: HTMLElement, signal: AbortSignal): void {
  /** The box come to, with nothing typed in it and no press on it finished yet. */
  let fresh: HTMLInputElement | null = null;
  root.addEventListener("focusin", (e) => void (fresh = numberBox(e.target)), { signal });
  root.addEventListener("focusout", () => void (fresh = null), { signal });
  root.addEventListener("input", () => void (fresh = null), { signal });
  // A tool opens with its number selected: Chromium drops that selection only after the click, so it is let go first.
  root.addEventListener(
    "pointerdown",
    (e) => {
      const box = numberBox(e.target);
      if (box !== null && box === fresh && box.selectionStart !== box.selectionEnd) box.setSelectionRange(0, 0);
    },
    { signal },
  );
  root.addEventListener(
    "click",
    (e) => {
      const box = numberBox(e.target);
      if (box === null || box !== fresh) return;
      fresh = null;
      if (box.selectionStart === box.selectionEnd) box.select(); // digits dragged over stay as they were picked
    },
    { signal },
  );
}

export interface ToolTyping {
  /** The tool's panel open now, or null. */
  panel(): HTMLElement | null;
  /** Types `key` into the open tool's number box: the one typed in last, else its first. False when it shows none. */
  type(key: string): boolean;
  /** Presses OK of the panel `id`, when it can be pressed. */
  ok(id: string): void;
}

/** The keys of the tools whose panels are in `properties`, beside `view`. */
export function toolTyping(properties: HTMLElement, view: HTMLElement, signal: AbortSignal): ToolTyping {
  const doc = properties.ownerDocument;
  const panels = () => TOOL_PANELS.map((id) => properties.querySelector<HTMLElement>(`#${id}`)).filter((p) => p !== null);
  const panelOf = (el: Element) => panels().find((p) => p.contains(el)) ?? null;
  /** The control last come to by pressing it, not with Tab. */
  let byPress = false;
  let lastBox: HTMLInputElement | null = null;
  properties.addEventListener("pointerdown", () => void (byPress = true), { signal, capture: true });
  properties.addEventListener("keydown", (e) => void (e.key === "Tab" && (byPress = false)), { signal, capture: true });
  properties.addEventListener("focusin", (e) => void (lastBox = numberBox(e.target) ?? lastBox), { signal });
  const giveBack = (el: HTMLElement | null) => {
    if (byPress && el !== null && doc.activeElement === el && panelOf(el)) el.blur();
  };
  // What opens a menu or folds keeps the keys: they are for what it opened.
  properties.addEventListener("click", (e) => giveBack((e.target as Element).closest<HTMLElement>('button:not([aria-haspopup], [aria-expanded]), input[type="checkbox"], input[type="radio"]')), { signal });
  properties.addEventListener("change", (e) => giveBack((e.target as Element).closest<HTMLElement>("select")), { signal });
  view.addEventListener(
    "pointerdown",
    () => {
      const active = doc.activeElement as HTMLElement | null;
      if (active !== null && numberBox(active) === null && panelOf(active)) active.blur();
    },
    { signal, capture: true },
  );
  const open = () => panels().find((p) => !p.hidden) ?? null;
  const usable = (box: HTMLInputElement) => !box.disabled && !box.readOnly && box.closest("[hidden], details:not([open])") === null;
  return {
    panel: open,
    type(key) {
      const panel = open();
      if (panel === null) return false;
      const boxes = [...panel.querySelectorAll<HTMLInputElement>(NUMBER_BOX)].filter(usable);
      const box = boxes.find((b) => b === lastBox) ?? boxes[0];
      if (box === undefined) return false;
      if (doc.activeElement !== box) {
        box.focus();
        box.select(); // as the first press on it: what is typed replaces the number
      }
      const from = box.selectionStart ?? box.value.length;
      box.value = box.value.slice(0, from) + key + box.value.slice(box.selectionEnd ?? from);
      box.setSelectionRange(from + 1, from + 1);
      box.dispatchEvent(new (doc.defaultView as Window & typeof globalThis).Event("input", { bubbles: true }));
      return true;
    },
    ok(id) {
      const ok = properties.querySelector<HTMLButtonElement>(`#${id} button[id$="-ok"]`);
      if (ok !== null && !ok.disabled) ok.click();
    },
  };
}
