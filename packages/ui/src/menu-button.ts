// A button that drops down a menu (U0d): Design's Insert ▾ and the top
// bar's File ▾, and from U0f each group of the Fusion-style toolbar. The
// menu lists sections, each with an optional heading, of items with a
// name, an optional shortcut key at the right and a tooltip; an item that
// is off says why in its tooltip and can't be chosen. It opens with a
// click or tap, or ArrowDown from the button; ArrowUp and ArrowDown, Home
// and End move through the items; Escape, Tab, a choice or a press
// outside closes it, Escape giving the focus back to the button. While it
// is open, a letter goes to the next item starting with it and no key
// reaches the app's shortcuts (? would open the shortcut list over it). The menu
// is placed under the button with fixed positioning, so a toolbar that
// scrolls sideways (phones) never clips it, and kept on the screen.
// An item may carry an icon before its name, and the button one before its
// words (U0f, icons.ts). A section may be a fold: its seldom-used items are
// behind one row ("More") that opens them in place, by a click or tap, Enter
// or ArrowRight, and closes them again with ArrowLeft; it starts closed each
// time the menu opens. Styles: src/styles/menu-button.css.

import { iconSvg, withIcon, type IconName } from "./icons.ts";

export interface MenuItem {
  /** The item's element id (read by the e2e tests). */
  id: string;
  label: string;
  title?: string;
  /** The shortcut key shown at the right, e.g. "E". */
  key?: string;
  /** Extra data-* attributes for the item (e.g. the shape a preset adds). */
  data?: Record<string, string>;
  /** Why the item is off; an off item can't be chosen. */
  off?: string;
  /** The icon before the name (U0f). */
  icon?: IconName;
  /** What it is for in a few words, on a second line under the name. */
  detail?: string;
  /** A few words at the item's right in place of a key, e.g. "Coming soon" (U0f2b). */
  note?: string;
  /** The one item that is what the button now shows (DESIGN ▾'s workspace on screen, U0f2b): aria-current, marked. */
  current?: boolean;
  /**
   * Live preview (Ben's rule, 16 Dec 2026: a change shows its end result before it is made): called with true while
   * the pointer is on the item or it has the focus (a finger held on it on a phone), and with false as it leaves, the
   * menu closes or the item is chosen (before `run`). Never called for an item that is off.
   */
  preview?(on: boolean): void;
  run(): void;
}

export interface MenuSection {
  heading?: string;
  /** The group's name for a screen reader, where no heading shows it. */
  label?: string;
  /** Set for seldom-used items: they are behind this one row, closed each time the menu opens (unless `open`: one of them is the current one). */
  fold?: { id: string; label: string; title?: string; icon?: IconName; open?: boolean };
  items: MenuItem[];
}

export interface MenuButton {
  /** The wrapper to put in the page: the button and its menu. */
  element: HTMLElement;
  button: HTMLButtonElement;
  menu: HTMLElement;
  readonly isOpen: boolean;
  /** Changes the button's words (" ▾" is added after them), keeping its icon. */
  setLabel(label: string): void;
  open(focusFirst?: boolean): void;
  close(refocus?: boolean): void;
}

export interface MenuButtonOptions {
  id: string;
  /** The button's words; " ▾" is added after them. */
  label: string;
  title: string;
  /** An icon before the button's words (U0f: a toolbar group that is only a menu, as Insert ▾). */
  icon?: IconName;
  /** The icon's size in px (20 unless given). */
  iconSize?: number;
  /** The sections, read each time the menu opens (so an item's off state is current). */
  sections: () => readonly MenuSection[];
  /** What the menu is about (File ▾: the open project's name), read each time it opens; shown at its head where the bar has no room for it (under 1200 px). */
  about?: () => string;
}

/** The gap between the button and its menu, and the least room kept to the window's edges, in px. */
export const MENU_GAP = 4;
/** The least height worth scrolling a tall menu in, in px (about six rows). */
const MENU_ROOM = 220;

/** Where a menu opens from a button in the rail down the window's side (lab-rail.ts): beside the button, level with its
 * top, slid up only as far as the window needs; never over the rail. */
export function menuBeside(button: { right: number; top: number }, menu: { height: number }, window: { height: number }): { left: number; top: number } {
  return { left: button.right + 2 * MENU_GAP, top: Math.max(MENU_GAP, Math.min(button.top, window.height - menu.height - MENU_GAP)) };
}

/** Where the menu goes: under the button's left edge, moved left or above when it would leave the window. Pure, so it is tested by hand. */
export function menuPlace(button: { left: number; bottom: number; top: number }, menu: { width: number; height: number }, window: { width: number; height: number }): { left: number; top: number } {
  const left = Math.max(MENU_GAP, Math.min(button.left, window.width - menu.width - MENU_GAP));
  const below = button.bottom + MENU_GAP;
  const top = below + menu.height <= window.height - MENU_GAP ? below : Math.max(MENU_GAP, button.top - MENU_GAP - menu.height);
  return { left, top };
}

/** Makes a menu button in `doc`. */
export function menuButton(doc: Document, options: MenuButtonOptions): MenuButton {
  const element = doc.createElement("div");
  element.className = "menu-button";
  const button = doc.createElement("button");
  button.type = "button";
  button.id = options.id;
  button.className = "menu-button-toggle";
  button.textContent = `${options.label} ▾`;
  if (options.icon) withIcon(button, options.icon, options.iconSize);
  const setLabel = (label: string) => {
    (button.querySelector(":scope > .tool-word") ?? button).textContent = `${label} ▾`;
    menu.setAttribute("aria-label", label);
  };
  button.title = options.title;
  button.setAttribute("aria-haspopup", "menu");
  button.setAttribute("aria-expanded", "false");
  const menu = doc.createElement("div");
  menu.className = "menu-button-menu";
  menu.id = `${options.id}-menu`;
  menu.setAttribute("role", "menu");
  menu.setAttribute("aria-label", options.label);
  menu.hidden = true;
  button.setAttribute("aria-controls", menu.id);
  element.append(button, menu);

  const items = () => [...menu.querySelectorAll<HTMLButtonElement>("[role=menuitem]")];
  const usable = () => items().filter((b) => b.getAttribute("aria-disabled") !== "true" && !b.closest("[hidden]"));

  /** The item whose preview is on (one at a time), and how to put it away. */
  let previewing: { item: MenuItem; b: HTMLButtonElement } | null = null;
  const previewOff = () => {
    const was = previewing;
    previewing = null;
    if (was) delete was.b.dataset.previewing, was.item.preview?.(false);
  };
  const previewOn = (item: MenuItem, b: HTMLButtonElement) => {
    if (previewing?.b === b) return;
    previewOff();
    previewing = { item, b };
    b.dataset.previewing = "1"; // read by the e2e test
    item.preview?.(true);
  };

  /** The row that opens a fold, and the box of items under it. */
  function foldRow(fold: NonNullable<MenuSection["fold"]>): { row: HTMLButtonElement; box: HTMLElement } {
    const row = doc.createElement("button");
    row.type = "button";
    row.id = fold.id;
    row.className = "menu-button-item menu-button-fold";
    row.setAttribute("role", "menuitem");
    row.setAttribute("aria-expanded", "false");
    row.tabIndex = -1;
    if (fold.title) row.title = fold.title;
    const name = doc.createElement("span");
    name.className = "menu-button-name";
    if (fold.icon) name.append(iconSvg(doc, fold.icon, 16));
    name.append(fold.label);
    row.append(name, iconSvg(doc, "chevron", 16));
    const box = doc.createElement("div");
    box.className = "menu-button-folded";
    box.id = `${fold.id}-items`;
    box.setAttribute("role", "group");
    box.setAttribute("aria-label", fold.label);
    box.hidden = true;
    row.setAttribute("aria-controls", box.id);
    row.addEventListener("click", () => setFold(row, box, box.hidden === true));
    return { row, box };
  }
  /** Opens or closes a fold where it is: the menu keeps its place, and scrolls when it has no room to grow. */
  function setFold(row: HTMLElement, box: HTMLElement, on: boolean) {
    box.hidden = !on;
    row.setAttribute("aria-expanded", String(on));
    if (button.closest(".lab-rail")) place(); // it slides up to show all of it
    if (!on) return;
    const height = doc.defaultView?.innerHeight ?? 0;
    const at = menu.getBoundingClientRect();
    if (at.bottom > height) menu.style.maxHeight = `${height - at.top - MENU_GAP}px`;
    box.lastElementChild?.scrollIntoView?.({ block: "nearest" });
    row.scrollIntoView?.({ block: "nearest" }); // a long fold starts at its own row, which says what these are
  }

  function fill() {
    previewOff();
    menu.replaceChildren();
    menu.style.maxHeight = "";
    const about = options.about?.() ?? "";
    if (about !== "") {
      const head = doc.createElement("div");
      head.className = "menu-button-title";
      head.textContent = head.title = about;
      menu.append(head);
    }
    for (const section of options.sections()) {
      if (section.items.length === 0) continue;
      const group = doc.createElement("div");
      group.className = "menu-button-section";
      group.setAttribute("role", "group");
      if (section.heading) {
        const heading = doc.createElement("div");
        heading.className = "menu-button-heading";
        heading.textContent = section.heading;
        heading.id = `${menu.id}-${section.heading.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
        group.setAttribute("aria-labelledby", heading.id);
        group.append(heading);
      } else if (section.label) group.setAttribute("aria-label", section.label);
      let into: HTMLElement = group;
      if (section.fold) {
        const { row, box } = foldRow(section.fold);
        group.append(row, box);
        into = box;
        if (section.fold.open) {
          box.hidden = false;
          row.setAttribute("aria-expanded", "true");
        }
      }
      for (const item of section.items) {
        const b = doc.createElement("button");
        b.type = "button";
        b.id = item.id;
        b.className = "menu-button-item";
        b.setAttribute("role", "menuitem");
        b.tabIndex = -1;
        for (const [k, v] of Object.entries(item.data ?? {})) b.dataset[k] = v;
        const name = doc.createElement("span");
        name.className = "menu-button-name";
        if (item.icon) name.append(iconSvg(doc, item.icon, 16));
        name.append(item.label);
        b.append(name);
        if (item.detail) {
          const detail = doc.createElement("span");
          detail.className = "menu-button-detail";
          detail.textContent = item.detail;
          b.append(detail);
          b.classList.add("menu-button-two");
        }
        if (item.key) {
          const key = doc.createElement("kbd");
          key.className = "menu-button-key";
          key.textContent = item.key;
          b.append(key);
        } else if (item.note) {
          const note = doc.createElement("span");
          note.className = "menu-button-note";
          note.textContent = item.note;
          b.append(note);
        }
        if (item.current) b.setAttribute("aria-current", "true");
        if (item.off) {
          b.setAttribute("aria-disabled", "true");
          b.title = item.off;
        } else if (item.title) b.title = item.title;
        if (item.preview && !item.off) {
          b.addEventListener("pointerenter", () => previewOn(item, b));
          b.addEventListener("focus", () => previewOn(item, b));
          b.addEventListener("pointerleave", () => previewing?.b === b && doc.activeElement !== b && previewOff());
          b.addEventListener("blur", () => previewing?.b === b && previewOff());
        }
        b.addEventListener("click", () => {
          if (item.off) return;
          previewOff();
          // The focus goes back to the menu's button first, so a dialog or tool the item opens returns it there when it
          // closes, and the next Tab carries on from the menu rather than from the top of the page (the item is hidden now).
          close(true);
          item.run();
        });
        into.append(b);
      }
      menu.append(group);
    }
  }

  function place() {
    const view = doc.defaultView;
    const r = button.getBoundingClientRect();
    menu.style.maxHeight = "";
    const { width, height: whole } = menu.getBoundingClientRect();
    if (button.closest(".lab-rail")) {
      const beside = menuBeside(r, { height: whole }, { height: view?.innerHeight ?? 0 });
      menu.style.left = `${beside.left}px`;
      menu.style.top = `${beside.top}px`;
      return;
    }
    let height = whole;
    // Too tall for the room under the button or over it: kept under the button and scrolled, never over the bar it opened from.
    const room = (view?.innerHeight ?? 0) - r.bottom - 2 * MENU_GAP;
    if (whole > room && whole > r.top - 2 * MENU_GAP && room >= MENU_ROOM) {
      menu.style.maxHeight = `${room}px`;
      height = room;
    }
    const at = menuPlace({ left: r.left, bottom: r.bottom, top: r.top }, { width, height }, { width: view?.innerWidth ?? 0, height: view?.innerHeight ?? 0 });
    menu.style.left = `${at.left}px`;
    menu.style.top = `${at.top}px`;
  }

  let isOpen = false;
  function open(focusFirst = false) {
    if (isOpen) return;
    fill();
    menu.hidden = false;
    menu.scrollTop = 0;
    isOpen = true;
    button.setAttribute("aria-expanded", "true");
    place();
    doc.addEventListener("pointerdown", outside, true);
    doc.defaultView?.addEventListener("resize", place); // turned sideways or the window resized: placed again, never left off the screen
    if (focusFirst) usable()[0]?.focus();
    // Safari on a Mac gives a clicked button no focus, so the menu heard no key: Escape cancelled the tool behind it (B1-1).
    else if (!element.contains(doc.activeElement)) button.focus();
  }
  function close(refocus = false) {
    if (!isOpen) return;
    previewOff();
    menu.hidden = true;
    isOpen = false;
    button.setAttribute("aria-expanded", "false");
    doc.removeEventListener("pointerdown", outside, true);
    doc.defaultView?.removeEventListener("resize", place);
    if (refocus) button.focus();
  }
  function outside(e: Event) {
    if (!element.contains(e.target as Node)) close(false);
  }
  // Enter or Space on the button is a click with no pointer (detail 0): it opens on the first item, as ArrowDown does.
  button.addEventListener("click", (e) => (isOpen ? close(false) : open(e.detail === 0)));
  element.addEventListener("keydown", (e) => {
    const list = usable();
    const at = list.indexOf(doc.activeElement as HTMLButtonElement);
    const focus = (i: number) => list[(i + list.length) % list.length]?.focus();
    const here = isOpen ? (doc.activeElement as HTMLElement | null) : null;
    const folded = here?.closest<HTMLElement>(".menu-button-folded") ?? null;
    /** The fold's row, with the focus on it or on one of its items. */
    const row = folded ? (folded.previousElementSibling as HTMLElement | null) : here?.matches(".menu-button-fold") ? here : null;
    let handled = true;
    if (e.key === "Escape" && isOpen) close(true);
    else if (row && e.key === "ArrowRight") {
      if (!folded) setFold(row, row.nextElementSibling as HTMLElement, true), usable()[list.indexOf(row as HTMLButtonElement) + 1]?.focus();
    } else if (row && e.key === "ArrowLeft") setFold(row, row.nextElementSibling as HTMLElement, false), row.focus();
    else if (e.key === "ArrowDown") isOpen ? focus(at + 1) : open(true);
    else if (e.key === "ArrowUp" && isOpen) focus(at < 0 ? list.length - 1 : at - 1);
    else if (e.key === "Home" && isOpen) focus(0);
    else if (e.key === "End" && isOpen) focus(list.length - 1);
    else if (e.key === "Tab" && isOpen) {
      close(false);
      handled = false; // the focus moves on as Tab says
    } else if (isOpen && e.key === " ") handled = false; // the browser presses the item, as Enter does (B5-4)
    else if (isOpen && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      // A letter typed with the menu open goes to the next item starting with it (as native menus), never to the app's shortcuts.
      const typed = e.key.toLowerCase();
      const next = [...list.slice(at + 1), ...list.slice(0, at + 1)].find((b) => (b.querySelector(".menu-button-name")?.textContent ?? "").trim().toLowerCase().startsWith(typed));
      next?.focus();
    } else handled = false;
    if (handled) {
      e.preventDefault();
      e.stopPropagation(); // the menu's keys are its own: Escape here never also clears Design's selection
    } else if (isOpen && e.key !== "Tab") {
      // Nor the browser's own undo, which untyped a number in the panel behind (C6-6).
      if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === "z" || e.key.toLowerCase() === "y")) e.preventDefault();
      e.stopPropagation();
    } // while the menu is open, no key is the app's shortcut (Ctrl+Z under an open menu would undo unseen)
  });
  return {
    element,
    button,
    menu,
    get isOpen() {
      return isOpen;
    },
    setLabel,
    open,
    close,
  };
}
