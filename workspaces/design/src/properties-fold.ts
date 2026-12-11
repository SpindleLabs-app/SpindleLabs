// The properties panel folding away (U0b, the owner's ask of 2026-10-24):
// Fusion keeps no panel open beside the view, so on a wide screen Design's
// panel is folded to one small "Properties" button until it is needed.
// It opens by itself while something is selected or a tool's box is in it
// (Create sketch, Extrude, Edit feature), and when something the user just
// did has words in it they must see (an action's note, a failed rebuild);
// it folds again once those end. The button opens and keeps it open
// (pinned) until the user folds it. Phones and split view keep their own
// panel layout (theme.css); the CSS is src/styles/properties-fold.css.
// Where the open card would cover a big share of the view (a phone held
// sideways, a touch tablet up to 820 px in portrait: CROWDED, issue #522,
// the owner's rule that one tap never covers most of the view) it opens by
// itself only for a tool whose boxes are needed (Extrude, Move, Edit,
// Combine, the sketch's plane picker) and for words the user asked for or
// must see; a selection, an inserted body's sizes and a sketch being drawn
// leave it folded, one tap on its button away, as a phone's sheet does.

import { WORDS_EVENT } from "./properties.ts";

/** Why the panel might be shown: kept open by the user, something selected, a tool's box in it. */
export interface FoldReasons {
  pinned: boolean;
  selected: boolean;
  tool: boolean;
}

/** The fold's whole state: the reasons, and the two one-off overrides. */
export interface FoldState extends FoldReasons {
  /** Folded by the user while a selection or a tool held it open: stays folded until either changes. */
  dismissed: boolean;
  /** Opened for words the user must see: stays open until the user folds it or the selection or tool changes. */
  revealed: boolean;
}

export const FOLDED_AT_START: FoldState = { pinned: false, selected: false, tool: false, dismissed: false, revealed: false };

/** The screens where the open card would cover a big share of the view: a phone held sideways, a touch tablet in portrait. */
export const CROWDED = "(min-width: 641px) and (max-height: 500px), (min-width: 641px) and (max-width: 820px) and (orientation: portrait) and (pointer: coarse)";

/** Whether the panel shows in this state; on a `crowded` screen a selection alone doesn't open it. */
export const panelShown = (s: FoldState, crowded = false): boolean => s.pinned || s.revealed || (((s.selected && !crowded) || s.tool) && !s.dismissed);

/**
 * The state after the selection or the tool changes: a change of either
 * ends a dismissal and a reveal (the user has moved on), so the panel
 * follows the new reasons.
 */
export function withReasons(s: FoldState, next: Partial<Pick<FoldReasons, "selected" | "tool">>): FoldState {
  const selected = next.selected ?? s.selected;
  const tool = next.tool ?? s.tool;
  if (selected === s.selected && tool === s.tool) return s;
  return { ...s, selected, tool, dismissed: false, revealed: false };
}

/**
 * The state after a tool's box opens while another tool's was already shown (Combine opened over Extrude): the tool
 * reason stays true, so `withReasons` sees nothing new, but the user has moved on as surely as when the first opened.
 * The dismissal and any reveal end, so the new tool's boxes are on screen (issue #586: folded over Extrude, Combine's
 * operation stayed hidden in the folded panel). The pin is the user's and stays.
 */
export const toolOpened = (s: FoldState): FoldState => ({ ...s, tool: true, dismissed: false, revealed: false });

/** The state after the user presses the panel's button: a folded panel opens and stays (pinned); an open one folds, whatever held it. */
export function pressed(s: FoldState, crowded = false): FoldState {
  return panelShown(s, crowded) ? { ...s, pinned: false, revealed: false, dismissed: true } : { ...s, pinned: true, dismissed: false };
}

/** The state after words the user must see land in a folded panel: it opens until the user moves on. */
export const revealed = (s: FoldState, crowded = false): FoldState => (panelShown(s, crowded) ? s : { ...s, revealed: true });

/**
 * The state after the press that opened a folded panel is pressed again (Body facts as a toggle, Ben 2026-11-11): the panel
 * folds as its own button folds it (the reveal ended, a selection or tool holding it dismissed), but the pin is never touched.
 */
export const concealed = (s: FoldState): FoldState => (s.pinned || !panelShown(s) ? s : { ...s, revealed: false, dismissed: true });

/** Where the user's pin is kept in the browser, so a pinned panel stays pinned after a reload. */
export const PIN_KEY = "fission.properties-pinned";
/** The part of localStorage the pin uses (any of it may throw: storage off, private mode, full). */
export type PinStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;
/** The browser's storage, or none when even reaching it throws (a sandboxed frame). */
const browserStorage = (): PinStorage | null => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

/** Whether the user left the panel pinned; storage that can't be read keeps it folded. */
export function readPinned(storage: PinStorage | null = browserStorage()): boolean {
  try {
    return storage?.getItem(PIN_KEY) === "true";
  } catch {
    return false;
  }
}

/** Keeps the pin for the next visit; storage that refuses it only loses that (the panel still works). */
export function writePinned(pinned: boolean, storage: PinStorage | null = browserStorage()): void {
  try {
    if (pinned) storage?.setItem(PIN_KEY, "true");
    else storage?.removeItem(PIN_KEY);
  } catch {
    // Nothing kept: the next visit starts folded.
  }
}

export const HANDLE_ID = "properties-handle";
/** The sketch's panel (sketch-panel.ts): past its plane picker it doesn't open the card on a crowded screen. */
const SKETCH_PANEL_ID = "sketch-panel";
const OPEN_WORDS = "Properties ‹";
const FOLD_WORDS = "Fold ›";

export interface PropertiesFold {
  readonly state: FoldState;
  /** The selection or the tool changed. */
  update(next: Partial<Pick<FoldReasons, "selected" | "tool">>): void;
  /**
   * Opens a folded panel until the user moves on (`revealed`): a body just inserted shows its sizes (U0d). An `optional`
   * reveal (the inserted body's sizes) leaves it folded on a crowded screen.
   */
  reveal(optional?: boolean): void;
  /** Folds the panel again unless the user pinned it (`concealed`). */
  conceal(): void;
  /** Calls `listener` after every change of the state. */
  onChange(listener: (state: FoldState) => void): void;
  /** Stops watching the tool boxes and takes the fold off the slot (its class, its folded and ⚠ marks, the button). */
  close(): void;
}

/**
 * Folds `slot` (the properties slot) and puts its button first in it; the
 * tool boxes (`toolBoxes`, the sections a tool shows and hides with their
 * `hidden`) are watched, so the panel opens while any is shown. `initial`
 * is the state a remount keeps (the user's pin survives Undo); the pin is
 * also kept in `storage` for the next visit (`readPinned`).
 */
export function propertiesFold(slot: HTMLElement, toolBoxes: readonly HTMLElement[], initial: FoldState = FOLDED_AT_START, storage: PinStorage | null = browserStorage()): PropertiesFold {
  const document = slot.ownerDocument;
  let state = initial;
  slot.classList.add("properties-fold");
  const handle = document.createElement("button");
  handle.type = "button";
  handle.id = HANDLE_ID; // read by the e2e test
  handle.className = "properties-fold-handle";
  handle.setAttribute("aria-controls", slot.id);
  slot.prepend(handle);
  const crowdedQuery = document.defaultView?.matchMedia?.(CROWDED) ?? null;
  const crowded = () => crowdedQuery?.matches ?? false;
  function draw() {
    const shown = panelShown(state, crowded());
    if (shown) delete slot.dataset.folded;
    else slot.dataset.folded = "";
    handle.textContent = shown ? FOLD_WORDS : OPEN_WORDS;
    handle.setAttribute("aria-expanded", String(shown));
    handle.title = shown ? "Fold the properties away, giving the view the whole width" : "Show the properties (the selection, the part's sizes, the body's numbers) and keep them shown";
  }
  // A sketch being drawn (its panel past the plane picker) holds only notes and its grid on a crowded screen: the sketch's
  // own toolbar has its tools and Finish, so the drawing area stays clear.
  const toolShown = () => toolBoxes.some((b) => !b.hidden && !(crowded() && b.id === SKETCH_PANEL_ID && !b.querySelector(".sketch-planes")));
  // The slot's own page's MutationObserver (a test's DOM has its own).
  const Observer = document.defaultView?.MutationObserver ?? MutationObserver;
  // The tool boxes shown at the last look: one newly shown while another already was is a tool opening (`toolOpened`).
  const shownBoxes = () => new Set(toolBoxes.filter((b) => !b.hidden));
  let lastShown = shownBoxes();
  const watch = new Observer(() => {
    const now = shownBoxes();
    const opened = [...now].some((b) => !lastShown.has(b)) && lastShown.size > 0 && toolShown();
    lastShown = now;
    set(opened ? toolOpened(state) : withReasons(state, { tool: toolShown() }));
  });
  for (const box of toolBoxes) watch.observe(box, { attributes: true, attributeFilter: ["hidden"], childList: true });
  const listeners: ((state: FoldState) => void)[] = [];
  // Turned sideways or upright: the reasons are read again for the new screen.
  const onScreen = () => {
    state = withReasons(state, { tool: toolShown() });
    draw();
  };
  crowdedQuery?.addEventListener?.("change", onScreen);
  function set(next: FoldState) {
    if (next === state) return;
    state = next;
    draw();
    for (const listener of listeners) listener(state);
  }
  handle.addEventListener("click", () => {
    set(pressed(state, crowded()));
    writePinned(state.pinned, storage);
  });
  const onWords = () => set(revealed(state, crowded()));
  slot.addEventListener(WORDS_EVENT, onWords);
  state = withReasons(state, { tool: toolShown() });
  draw();
  return {
    get state() {
      return state;
    },
    update: (next) => set(withReasons(state, next)),
    reveal: (optional = false) => {
      if (!(optional && crowded())) onWords();
    },
    conceal: () => set(concealed(state)),
    onChange: (listener) => void listeners.push(listener),
    // The slot is shared with the next workspace (Image shows its page in it): leave it as it was found.
    close: () => {
      watch.disconnect();
      crowdedQuery?.removeEventListener?.("change", onScreen);
      slot.removeEventListener(WORDS_EVENT, onWords);
      slot.classList.remove("properties-fold");
      delete slot.dataset.folded;
      delete slot.dataset.problem;
      handle.remove();
    },
  };
}
