// The app's notices at the foot of the page. #app-update: a sentence and
// one button. Offline mode's "a new version is ready" (offline.ts) and the
// kernel lost to an update or the network (kernel-lost.ts) use it; one is
// shown at a time, the newest. #file-notice (file-notice.ts), about a file or
// a save, is the same card, and stands over it when both are up. Styles:
// styles/app-update.css.
import "./styles/app-update.css";
import { BOTTOM_BAR, NOTICE_GAP, noticeBottom } from "./notice-place.ts";

/** A notice's distance from the window's foot with no bar there, px (styles/app-update.css says the same). */
const AT_REST = 56;

export type NoticeButton = { label: string; title: string; press: () => void };

/** How many times the notice has been placed since the page opened: the browser check's counter (a notice standing still is placed no more). */
export let placings = 0;

/** The notices on screen, lowest first. */
const showing = () => ["app-update", "file-notice"].map((id) => document.getElementById(id)).filter((e) => e !== null && e.offsetHeight > 0) as HTMLElement[];

/** Puts the notices on screen just above the bottom bar (LV2d: one used to cover the view's controls at 375 and 1280 px), or stops watching when none is up. */
function place() {
  const boxes = showing();
  if (boxes.length === 0) return stopFollowing();
  placings++;
  const bars = [...document.querySelectorAll(BOTTOM_BAR)];
  const at = noticeBottom(window.innerHeight, bars.map((e) => e.getBoundingClientRect()));
  let under = 0;
  for (const box of boxes) {
    const bottom = at === null && under === 0 ? "" : `${(at ?? AT_REST) + under}px`;
    if (box.style.bottom !== bottom) box.style.bottom = bottom;
    under += box.offsetHeight + NOTICE_GAP;
  }
  follow(bars);
  if (!placing) {
    placing = true;
    addEventListener("resize", place);
  }
}

/** The file notice (index.html), placed each time its words change. */
export function followFileNotice() {
  const words = document.getElementById("file-status");
  if (words && typeof MutationObserver !== "undefined") new MutationObserver(place).observe(words, { childList: true, characterData: true, subtree: true });
  place();
}

/**
 * While a notice is up it follows the bar (LV2e): a workspace switch, a phone sheet or a folded bar moves the bar without
 * resizing the window, and the notice was left where it was shown (over Undo/Redo when shown in Image and then switched to
 * Design). Each bar's own size, the bars coming and going, and the workspace on screen are watched, and the notice placed
 * again once per frame at most. Nothing is watched while no notice shows.
 */
let sizes: ResizeObserver | null = null;
/** The bars `sizes` watches now. */
let watched: Element[] = [];
let changes: MutationObserver | null = null;
let frame = 0;
function later() {
  if (frame) return;
  frame = requestAnimationFrame(() => {
    frame = 0;
    place();
  });
}
function follow(bars: Element[]) {
  if (typeof ResizeObserver === "undefined" || typeof MutationObserver === "undefined") return;
  sizes ??= new ResizeObserver(later);
  // Only when the bars changed: watching a bar again tells its size again at once, so re-watching on every placing
  // placed the notice on every frame for as long as it was up (merge review C2).
  if (bars.length !== watched.length || bars.some((bar, i) => bar !== watched[i])) {
    sizes.disconnect();
    for (const bar of bars) sizes.observe(bar);
    watched = bars;
  }
  if (!changes) {
    changes = new MutationObserver(later);
    changes.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-active-workspace", "hidden", "class"] });
  }
}
function stopFollowing() {
  sizes?.disconnect();
  changes?.disconnect();
  sizes = changes = null;
  watched = [];
  if (frame) cancelAnimationFrame(frame);
  frame = 0;
}
let placing = false;

/** The notice on screen's `gone`: told when it is taken away or replaced with neither button pressed. */
let goneHook: (() => void) | null = null;

/**
 * Shows the notice `kind` with `words` and its button (and a quieter second one, such as Not now), in place of any other.
 * `gone` is told if it goes (hidden, or another notice in its place) with neither button pressed: a question that
 * someone waits on is answered "no" then, never left waiting.
 */
export function showNotice(kind: string, words: string, button: NoticeButton, other?: NoticeButton, gone?: () => void) {
  hideNotice();
  goneHook = gone ?? null;
  const box = Object.assign(document.createElement("div"), { id: "app-update", className: "app-update" });
  box.setAttribute("role", "status");
  box.dataset.kind = kind;
  const text = Object.assign(document.createElement("span"), { textContent: words });
  const press = Object.assign(document.createElement("button"), { type: "button", id: "app-update-reload", textContent: button.label });
  press.title = button.title;
  press.addEventListener("click", () => {
    goneHook = null;
    press.disabled = true;
    const second = document.getElementById("app-update-other") as HTMLButtonElement | null;
    if (second) second.disabled = true;
    button.press();
  });
  box.append(text, press);
  if (other) {
    const second = Object.assign(document.createElement("button"), { type: "button", id: "app-update-other", className: "quiet", textContent: other.label });
    second.title = other.title;
    second.addEventListener("click", () => {
      goneHook = null;
      press.disabled = second.disabled = true;
      other.press();
    });
    box.append(second);
  }
  document.body.append(box);
  place();
}

/** Takes the notice away: any, or only the notice `kind`. */
export function hideNotice(kind?: string) {
  const box = document.getElementById("app-update");
  if (!box || (kind !== undefined && box.dataset.kind !== kind)) return;
  box.remove();
  place();
  const gone = goneHook;
  goneHook = null;
  gone?.();
}
