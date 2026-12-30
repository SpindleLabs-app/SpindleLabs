// Instant, themed tooltips (Ben, 2026-11-04). The browser's own tooltip waits
// about a second and is a plain white box that ignores the theme. This
// replaces it for every element with a `title`, without any caller changing:
// on hover the title is kept from the browser (which stays quiet; the element still answers for it),
// a small box in the app's look shows at once, and the title goes back when
// the pointer leaves. The box only says what the button doesn't already show
// (`hoverWords`): under the word "Extrude" it says what Extrude does. A right-click (a long press on a phone) on a button
// opens the quick info: the whole title, as long as it is, plus the key if
// the button names one (`data-key`). Right-clicks something else handles
// itself (the view's menu, the browser rows, the timeline) are left alone.
// Styles: src/styles/tooltip.css.

/** What the hover box says and what the quick info says, from one title. */
export interface TipWords {
  /** The hover box: the name before the first ": ", else the first sentence, else all of it, at most 80 characters. */
  short: string;
  /** The quick info: the whole title. */
  full: string;
}

/** The longest hover box in characters; a longer one is cut at a word with an ellipsis. */
export const TIP_SHORT_MAX = 80;
/** The same for what comes after a name the button already shows: a whole sentence, on two or three lines. */
export const TIP_REST_MAX = 120;

/** `words`, or as many whole ones as fit in `max` characters with an ellipsis. */
function cut(words: string, max: number): string {
  if (words.length <= max) return words;
  const some = words.slice(0, max - 1);
  return `${some.slice(0, Math.max(some.lastIndexOf(" "), 1)).replace(/[,;:]$/, "")}…`;
}

/** Splits a title into the hover words and the quick-info words. */
export function tipWords(title: string): TipWords {
  const full = title.trim();
  let short = full;
  const colon = full.indexOf(": ");
  const stop = full.search(/[.!?](\s|$)/);
  if (colon > 0 && colon <= TIP_SHORT_MAX) short = full.slice(0, colon);
  else if (stop > 0 && stop < full.length - 1) short = full.slice(0, stop + 1);
  return { short: cut(short, TIP_SHORT_MAX), full };
}

/** What the hover box says over something that already shows the words `seen`. */
export interface HoverWords {
  words: string;
  /** The title says more than this. */
  more: boolean;
}

const plain = (s: string) => s.replace(/[▾…]|\.\.\.$/g, "").trim().toLowerCase();

/**
 * The hover box's words: the title's name, or, when the button already shows that name, what comes after it; null when
 * that is nothing. `off` is for a greyed button: a title's own line saying why comes first.
 */
export function hoverWords(title: string, seen = "", off = false): HoverWords | null {
  const { short, full } = tipWords(title);
  const lines = full.split("\n");
  if (off && lines.length > 1) return { words: lines[lines.length - 1].trim(), more: true };
  if (plain(seen) === "" || plain(short) !== plain(seen)) return { words: short, more: short !== full };
  const rest = full.slice(short.length).replace(/^[:.\s]+/, "");
  if (rest === "") return null;
  const stop = rest.search(/[.!?](\s|$)/);
  const words = cut(stop > 0 ? rest.slice(0, stop + 1) : rest, TIP_REST_MAX);
  return { words: words[0].toUpperCase() + words.slice(1), more: words !== rest };
}

/** The words an element shows, leaving out any hidden from sight (an icon button's). */
function seenWords(el: HTMLElement): string {
  const walk = el.ownerDocument.createTreeWalker(el, 4 /* text */);
  let out = "";
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const range = el.ownerDocument.createRange();
    range.selectNodeContents(n);
    if ((n.parentElement?.offsetWidth ?? 0) > 4 && (range.getBoundingClientRect?.().width ?? 0) > 4) out += n.textContent;
  }
  return out;
}

/** Whether a right-click on `target` should open quick info: a button that has words, outside a field, a canvas or an element that took the click already. */
export function quickInfoFor(target: Element | null): HTMLElement | null {
  if (!target) return null;
  if (target.closest("input, textarea, select, canvas, [contenteditable=true], [contenteditable='']")) return null;
  const button = target.closest<HTMLElement>("button, [role=button], [role=menuitem]");
  if (!button) return null;
  return button.getAttribute("title") ? button : null;
}

export interface Tooltips {
  /** Hides the box and puts the title back. */
  hide(): void;
  /** Stops listening. */
  stop(): void;
}

const GAP = 8;
const EDGE = 6;

/** A finger moved further than this swiped or scrolled. */
const TAP_PX = 10;

/** Starts the tooltips on `doc`. Returns a handle to hide the box or stop. */
export function startTooltips(doc: Document): Tooltips {
  const win = doc.defaultView;
  if (!win) return { hide() {}, stop() {} };
  const box = doc.createElement("div");
  box.className = "tooltip";
  box.id = "tooltip";
  box.setAttribute("role", "tooltip");
  box.hidden = true;
  const words = doc.createElement("div");
  words.className = "words";
  const key = doc.createElement("kbd");
  key.className = "key";
  key.hidden = true;
  const hint = doc.createElement("div");
  hint.className = "hint";
  box.append(words, key, hint);
  (doc.body ?? doc.documentElement).append(box);

  let on: HTMLElement | null = null;
  let pinned = false;
  /** Closed with Escape while the pointer was on it: no box for it again until the pointer has left (a redraw under a still pointer says "over" anew). */
  let quiet: HTMLElement | null = null;

  const place = (el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    const vw = doc.documentElement.clientWidth;
    const vh = doc.documentElement.clientHeight;
    box.style.left = "0px";
    box.style.top = "0px";
    const b = box.getBoundingClientRect();
    let top = r.bottom + GAP;
    if (top + b.height > vh - EDGE) top = Math.max(EDGE, r.top - GAP - b.height);
    const left = Math.min(Math.max(EDGE, r.left + r.width / 2 - b.width / 2), Math.max(EDGE, vw - EDGE - b.width));
    box.style.left = `${Math.round(left)}px`;
    box.style.top = `${Math.round(top)}px`;
  };

  // While the box is up the title is kept from the browser (else its own box shows too) but not from the app: the element answers `.title`,
  // getAttribute("title") and the setters as if it were still there, so an Undo button's words still follow the last step and anything that reads
  // them sees the real words. The title goes back as a real attribute when the pointer leaves.
  let held: string | null = null;
  let shownFull = false;
  const SHADOWED = ["title", "getAttribute", "hasAttribute", "setAttribute", "removeAttribute"] as const;
  const unshadow = (el: HTMLElement) => {
    for (const name of SHADOWED) Reflect.deleteProperty(el, name);
    delete el.dataset.tooltipHeld;
  };
  const shadow = (el: HTMLElement) => {
    const real = { get: el.getAttribute, has: el.hasAttribute, set: el.setAttribute, remove: el.removeAttribute };
    const isTitle = (name: string) => String(name).toLowerCase() === "title";
    const changed = () => {
      if (on === el && !box.hidden) words.textContent = tipWords(held ?? "")[shownFull ? "full" : "short"];
    };
    const define = (name: string, value: unknown) => Object.defineProperty(el, name, { configurable: true, writable: true, value });
    Object.defineProperty(el, "title", {
      configurable: true,
      get: () => held ?? "",
      set: (v: unknown) => {
        held = String(v);
        changed();
      },
    });
    define("getAttribute", (name: string) => (isTitle(name) ? held : real.get.call(el, name)));
    define("hasAttribute", (name: string) => (isTitle(name) ? held !== null : real.has.call(el, name)));
    define("setAttribute", (name: string, value: string) => {
      if (!isTitle(name)) return real.set.call(el, name, value);
      held = String(value);
      changed();
    });
    define("removeAttribute", (name: string) => {
      if (!isTitle(name)) return real.remove.call(el, name);
      held = null;
      changed();
    });
    el.dataset.tooltipHeld = "1";
    real.remove.call(el, "title");
  };
  const restore = () => {
    if (on && on.dataset.tooltipHeld === "1") {
      const words = held;
      unshadow(on);
      if (words !== null) on.setAttribute("title", words);
    }
    held = null;
    on?.removeAttribute("aria-describedby");
  };

  // An element taken off the page sends no pointerout: its tip goes with it.
  const gone = new win.MutationObserver(() => {
    if (on && !on.isConnected) hide();
  });
  const hide = () => {
    gone.disconnect();
    restore();
    on = null;
    pinned = false;
    box.hidden = true;
    box.classList.remove("pinned");
  };

  const show = (el: HTMLElement, text: string, full: boolean) => {
    // Only a button opens the rest with a right-click: anything else says all of it at once.
    const button = quickInfoFor(el) === el;
    const off = el.matches(":disabled, [aria-disabled='true']");
    const w = full || !button ? { words: tipWords(text).full, more: false } : hoverWords(text, seenWords(el), off);
    if (w === null || (!full && plain(w.words) === plain(seenWords(el)))) return; // it shows as much itself
    words.textContent = w.words;
    const k = el.dataset.key ?? el.getAttribute("aria-keyshortcuts");
    key.hidden = !(full && k);
    key.textContent = k ?? "";
    hint.hidden = !w.more;
    hint.textContent = hint.hidden ? "" : "Right-click for more";
    box.classList.toggle("pinned", full);
    shownFull = full;
    box.hidden = false;
    gone.observe(doc.documentElement, { childList: true, subtree: true });
    el.setAttribute("aria-describedby", box.id);
    place(el);
  };

  const hold = (el: HTMLElement): string => {
    if (on === el && held !== null) return held;
    const t = el.getAttribute("title");
    if (t === null || t.trim() === "") return "";
    // Give the element its name from the title when it has none (an icon button).
    if (!el.hasAttribute("aria-label") && !el.textContent?.trim()) el.setAttribute("aria-label", t.split(": ")[0] ?? t);
    held = t;
    on = el;
    shadow(el);
    return t;
  };

  const onOver = (e: Event) => {
    const pe = e as PointerEvent;
    if (pinned || pe.pointerType === "touch") return;
    const target = (e.target as Element | null)?.closest?.("[title], [data-tooltip-held]") as HTMLElement | null;
    if (!target || target === on || target === quiet) return;
    quiet = null;
    if (on) hide();
    const text = hold(target);
    if (!text) return;
    // An element that draws its own card (`data-own-tip`: the timeline's items) keeps its title from the browser but gets no box.
    if (target.hasAttribute("data-own-tip")) return;
    show(target, text, false);
  };
  const onOut = (e: Event) => {
    const to = (e as MouseEvent).relatedTarget as Node | null;
    if (quiet && !(to && quiet.contains(to))) quiet = null;
    if (pinned || !on) return;
    if (to && on.contains(to)) return;
    hide();
  };
  const onMenu = (e: Event) => {
    if (e.defaultPrevented) return; // something else took this right-click
    const button = quickInfoFor(e.target as Element | null);
    if (!button) return;
    e.preventDefault();
    if (on && on !== button) hide();
    const text = hold(button);
    if (!text) return;
    pinned = true;
    show(button, text, true);
  };
  // A finger has no hover and a greyed button takes no press, so a tap on one said nothing: its title says why it is off
  // (private bug-reports #68), until the next touch. Touch events, since a browser gives a disabled button no others.
  let from: { x: number; y: number } | null = null;
  const onTouch = (e: Event) => {
    const t = (e as TouchEvent).changedTouches?.[0];
    if (!t) return;
    if (e.type === "touchstart") return void (from = { x: t.clientX, y: t.clientY });
    const button = (e.target as Element | null)?.closest?.("button:disabled[title], button[data-greyed][title]") as HTMLElement | null;
    if (!button || from === null || Math.hypot(t.clientX - from.x, t.clientY - from.y) > TAP_PX) return;
    if (on) hide();
    const text = hold(button);
    if (!text) return;
    show(button, text, true); // the whole title: the reason may come after its first words
    box.classList.remove("pinned");
    key.hidden = true;
  };
  const dismiss = (e: Event) => {
    if (box.hidden) return;
    if (e.type === "pointerdown" && box.contains(e.target as Node)) return;
    hide();
  };
  const onKey = (e: Event) => {
    if ((e as KeyboardEvent).key !== "Escape") return;
    if (!box.hidden) quiet = on;
    dismiss(e); // never stopped: Escape still reaches whoever else uses it
  };

  doc.addEventListener("pointerover", onOver);
  doc.addEventListener("pointerout", onOut);
  doc.addEventListener("contextmenu", onMenu);
  doc.addEventListener("pointerdown", dismiss, true);
  doc.addEventListener("keydown", onKey, true);
  doc.addEventListener("scroll", dismiss, true);
  doc.addEventListener("touchstart", onTouch, { passive: true });
  doc.addEventListener("touchend", onTouch, { passive: true });
  win.addEventListener("blur", hide);
  win.addEventListener("resize", hide);
  return {
    hide,
    stop() {
      hide();
      doc.removeEventListener("pointerover", onOver);
      doc.removeEventListener("pointerout", onOut);
      doc.removeEventListener("contextmenu", onMenu);
      doc.removeEventListener("pointerdown", dismiss, true);
      doc.removeEventListener("keydown", onKey, true);
      doc.removeEventListener("scroll", dismiss, true);
      doc.removeEventListener("touchstart", onTouch);
      doc.removeEventListener("touchend", onTouch);
      win.removeEventListener("blur", hide);
      win.removeEventListener("resize", hide);
      box.remove();
    },
  };
}
