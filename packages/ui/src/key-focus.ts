// Keys that move the focus, one listener a page (private bug-reports #50):
// - Arrow keys, Home and End move through a menu shown as a dialog (role
//   "menu", the right-click menu) and choose along a row of choices (role
//   "radiogroup", Settings' rows), as they do in every desktop program.
// - Tab goes on from where the keys were when what had them is gone: a
//   tool's panel closed by OK or Cancel, a row deleted. The browser starts
//   again at the top of the page there, some 30 presses from the tools. The
//   next Tab goes back to the last thing focused that is still on the page
//   (the tool's button), and a press of the mouse starts afresh.
// - Tab goes first into a list just offered (`data-tab-first`: Create
//   sketch's planes), wherever the keys were.
// Whatever handles one of these keys itself (`preventDefault`) keeps it.

const REMEMBERED = 12;

/** On screen, and takes the keys. */
const usable = (el: HTMLElement): boolean => {
  if (!el.isConnected || (el as HTMLButtonElement).disabled === true || el.closest("[hidden], [inert], dialog:not([open])") !== null) return false;
  return typeof el.checkVisibility !== "function" || el.checkVisibility();
};
/**
 * Puts the keys on `el` as `box` (a pop-up, a page) opens. A button given the focus this way wears the browser's focus ring
 * even for someone who came by mouse or finger, where it looks picked. So `box` says `data-quiet` (its styles leave the
 * ring off its buttons) until a key is pressed in it; opened from the keyboard, it never does. `from` is what had the
 * keys before `box` opened.
 */
export function focusQuietly(box: HTMLElement, el: HTMLElement, from: Element | null): void {
  let keys = false;
  try {
    keys = from !== null && from !== box.ownerDocument.body && from.matches(":focus-visible");
  } catch {
    // An engine without :focus-visible: the ring stays off until a key is pressed.
  }
  delete box.dataset.quiet;
  if (!keys) {
    box.dataset.quiet = "";
    box.addEventListener("keydown", () => void delete box.dataset.quiet, { capture: true, once: true });
  }
  el.focus();
}

export function startKeyFocus(doc: Document): void {
  /** What had the focus, the newest last. */
  let recent: { was: WeakRef<HTMLElement>; id: string }[] = [];
  /** Lists already gone into. */
  const entered = new WeakSet<Element>();

  /** What was focused, or what has its id now (Undo puts a workspace's panels there again). */
  const now = (r: (typeof recent)[number]): HTMLElement | null => {
    const el = r.was.deref();
    if (el?.isConnected) return el;
    return r.id === "" ? null : doc.getElementById(r.id);
  };

  doc.addEventListener("focusin", (e) => {
    const el = e.target as HTMLElement;
    if (el === doc.body) return;
    const list = el.closest("[data-tab-first]");
    if (list !== null) entered.add(list);
    recent = [...recent.filter((r) => r.was.deref() !== el), { was: new WeakRef(el), id: el.id }].slice(-REMEMBERED);
  });
  doc.addEventListener("pointerdown", () => (recent = []), true);

  doc.addEventListener("keydown", (e) => {
    if (e.defaultPrevented || e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key !== "Tab") return void arrowKeys(e);
    const to = e.shiftKey ? null : tabTo();
    if (to === null) return;
    e.preventDefault();
    to.focus();
  });

  function tabTo(): HTMLElement | null {
    if (doc.querySelector("dialog[open]") !== null) return null;
    for (const list of doc.querySelectorAll<HTMLElement>("[data-tab-first]")) {
      if (entered.has(list) || !usable(list)) continue;
      const first = [...list.querySelectorAll<HTMLElement>("button, input, select")].find(usable);
      if (first) return first;
    }
    const on = doc.activeElement as HTMLElement | null;
    if (on !== null && on !== doc.body && usable(on)) return null;
    const last = recent.at(-1);
    if (last === undefined) return null;
    const same = last.was.deref();
    if (same !== undefined && usable(same)) return null; // still there: it was left on purpose, and the browser goes on from it
    for (const r of [...recent].reverse()) {
      const el = now(r);
      if (el !== null && usable(el)) return el;
    }
    return null;
  }
}

/** Moves or chooses by an arrow, Home or End (above); for a menu that keeps its keys to itself, its own listener calls this. */
export function arrowKeys(e: KeyboardEvent): void {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const to = arrowTo(e);
  if (to === null) return;
  e.preventDefault();
  to.focus();
  if (to.getAttribute("role") === "radio") to.click();
}

function arrowTo(e: KeyboardEvent): HTMLElement | null {
  const on = typeof (e.target as Partial<HTMLElement> | null)?.closest === "function" ? (e.target as HTMLElement) : null;
  const group = on?.closest<HTMLElement>('dialog[role="menu"], [role="radiogroup"]') ?? null;
  if (on === null || group === null) return null;
  const choices = group.getAttribute("role") === "radiogroup";
  if (choices && on.getAttribute("role") !== "radio") return null;
  const list = [...group.querySelectorAll<HTMLElement>(choices ? '[role="radio"]' : '[role="menuitem"]')].filter(usable);
  if (list.length === 0) return null;
  const at = list.indexOf(on);
  if (e.key === "Home") return list[0]!;
  if (e.key === "End") return list.at(-1)!;
  const step = e.key === "ArrowDown" || (choices && e.key === "ArrowRight") ? 1 : e.key === "ArrowUp" || (choices && e.key === "ArrowLeft") ? -1 : 0;
  if (step === 0) return null;
  return at < 0 ? list.at(step > 0 ? 0 : -1)! : list[(at + step + list.length) % list.length]!;
}
