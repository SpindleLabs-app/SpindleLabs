// The workspace button on the app bar (U0f2b, the owner's Fusion-like top
// bar): one "DesignLab ▾" naming the workspace on screen in place of the ten
// tabs, its menu listing the ones that work, each with what it is for in a
// few words, the one on screen marked. The ones not built yet are behind one
// "Coming later" row at the end, with their expected window ("Late 2027") at
// their right (still chosen as before: each shows its page saying what it
// will do). Each item carries data-workspace. Styles: src/styles/workspace-menu.css (and
// the menu's own, menu-button.css).

import { iconSvg } from "./icons.ts";
import { labIcon } from "./lab-mark.ts";
import { etaLabel, workspaceEta } from "./eta.ts";
import { menuButton, type MenuButton, type MenuItem } from "./menu-button.ts";

export interface SwitcherEntry {
  id: string;
  title: string;
  summary: string;
  placeholder: boolean;
}

/** What each workspace is for, in a few plain words (its `summary` is the longer tooltip). */
/** What each lab is for, in a few words. */
export const FOR: Readonly<Record<string, string>> = {
  design: "Draw and build parts",
  render: "Make realistic pictures",
  simulate: "See how a part bends under a load",
  manufacture: "Plan cuts for a CNC machine",
  laser: "Cut flat parts out of sheets",
  slice: "Get parts ready to 3D print",
  circuit: "Draw circuit boards",
  vector: "Draw logos and outlines",
  image: "Edit photos and pictures",
  layout: "Lay out pages",
  video: "Edit videos",
};

/** The row the workspaces not built yet are behind. */
export const LATER_ID = "workspace-later";

/** The words at a not-yet-built workspace's right in the menu: its expected window. */
export const comingNote = (id: string) => etaLabel(workspaceEta(id));

/** The button's words for the page on screen: a listed workspace's title, or one of the others' (`other`). */
export const switcherLabel = (entries: readonly SwitcherEntry[], id: string, other: Record<string, string> = {}) => entries.find((e) => e.id === id)?.title ?? other[id] ?? id;

/**
 * Fills `bar` with the workspace button and calls `choose` when an item is
 * chosen. Returns a function that names the page on screen (`id`), with
 * `other` naming the workspaces the menu doesn't list, and the
 * menu button itself.
 */
export function workspaceSwitcher(bar: HTMLElement, entries: SwitcherEntry[], choose: (id: string) => void, other: Record<string, string> = {}): ((id: string) => void) & { menu: MenuButton } {
  const doc = bar.ownerDocument;
  let shown = entries[0]?.id ?? "";
  const menu = menuButton(doc, {
    id: "workspace-menu",
    label: switcherLabel(entries, shown, other),
    icon: labIcon(shown) ?? undefined,
    iconSize: 18,
    title: "Go to another workspace",
    sections: () => {
      const item = (e: SwitcherEntry): MenuItem => ({
        id: `workspace-${e.id}`,
        label: e.title,
        icon: labIcon(e.id) ?? undefined,
        detail: FOR[e.id],
        title: e.placeholder ? `${e.summary} (expected ${workspaceEta(e.id)})` : e.summary,
        data: { workspace: e.id, lab: e.id, ...(e.placeholder ? { soon: "" } : {}) },
        note: e.placeholder ? comingNote(e.id) : undefined,
        current: e.id === shown,
        run: () => choose(e.id),
      });
      const later = entries.filter((e) => e.placeholder);
      return [
        { label: "Workspaces", items: entries.filter((e) => !e.placeholder).map(item) },
        { label: "Coming later", fold: { id: LATER_ID, label: "Coming later", open: later.some((e) => e.id === shown) }, items: later.map(item) },
      ];
    },
  });
  menu.element.classList.add("workspace-menu");
  bar.replaceChildren(menu.element);
  const mark = (id: string) => {
    shown = id;
    menu.setLabel(switcherLabel(entries, id, other));
    menu.button.dataset.active = id; // read by the e2e tests
    menu.button.dataset.lab = id; // its colour
    const icon = labIcon(id);
    const now = menu.button.querySelector(":scope > .icon");
    if (icon) now?.replaceWith(iconSvg(doc, icon, 18));
    now?.toggleAttribute("hidden", icon === null);
  };
  mark(shown);
  return Object.assign(mark, { menu });
}
