// The top bar's File ▾ (U0f2a), at its left. Short groups in the order
// people need them: New, Open…, the projects kept here and in the account
// and Earlier versions…; Save and Save As…; the exports; sharing; and one
// More row holding what is seldom wanted (Print log…, Save as plain JSON…).
// Open, Save and Save As are the shell's (the whole
// project as a file); New and the exports are the workspace's on screen
// (Design: Start fresh, after asking, and Export STL), read each time the
// menu opens, so an entry that would do nothing is off and says why. A
// workspace with none still lists New and Export STL, off with why, so the
// menu keeps its shape wherever it is opened. Styles: the bar's
// (styles/app-bar.css) and the menu's own (styles/menu-button.css).

import { menuButton, type MenuButton, type MenuItem, type MenuSection } from "./menu-button.ts";

/** One entry of the menu (a workspace's: @fission/core FileEntry). */
export interface FileMenuEntry {
  id: string;
  label: string;
  title: string;
  off?: string;
  /** Its shortcut as the user reads it ("Ctrl+S", "⌘S"), shown at the item's right. */
  key?: string;
  run(): void;
}

export interface FileMenuParts {
  /** The shell's Open… and Save. */
  open: FileMenuEntry;
  /** Projects in this browser…, listed after Open when given (U6a): every project kept here, to open or delete. */
  projects?: FileMenuEntry;
  /** The home screen (U6b), when the build has one: it lists the same projects and does all `projects` does, so it is
   * shown in its place, never beside it. */
  home?: FileMenuEntry;
  /** Earlier versions…, listed after it when given (missing basics 3b): the open project's versions kept here, to restore. */
  versions?: FileMenuEntry;
  /** Print log…, under More when given (account features 5): the prints saved from Slice for printing and how each went. */
  printLog?: FileMenuEntry;
  /** My designs…, listed after the projects kept here when given (account features 1): the designs kept in the person's account. */
  myDesigns?: FileMenuEntry;
  /** Share a link…, after the exports (community C2c; only with the ?share switch on): a link to a frozen copy of the open design. */
  share?: FileMenuEntry;
  /** Publish to the library…, after Share (community C3c; only with the ?share switch on): a copy in the public library. */
  publish?: FileMenuEntry;
  /** Design live with others…, after them (live design LV1e; only with the ?live switch on): start or open a live session. */
  live?: FileMenuEntry;
  save: FileMenuEntry;
  /** Save As…, listed after Save when given: it asks for a name and place again. */
  saveAs?: FileMenuEntry;
  /** Save as plain JSON…, under More when given (.spindle plan PR 4): the design's history as one plain file, for debugging. */
  savePlain?: FileMenuEntry;
  /** The open project's name, at the menu's head where the top bar doesn't show it. */
  project?(): string;
  /** The name of what is on screen ("SliceLab"), for the words of an entry that is off there. */
  where(): string;
  /** The entries of the workspace on screen, or null when it has none. */
  entries(): { new?: FileMenuEntry; exports?: FileMenuEntry[] } | null;
}

/** New's id and words when the workspace on screen has nothing to clear (Design's own New keeps the id, `start-fresh`). */
export const NEW_ID = "start-fresh";
/** Why New is off where the workspace on screen has no New. */
export const noNew = (where: string) => `New: ${where} has nothing to clear yet. New clears the design in DesignLab.`;
/** Export STL's id, and why it is off where the workspace on screen exports nothing. */
export const EXPORT_STL_ID = "file-export-stl";
export const noExport = (where: string) => `Export STL: ${where} has nothing to export yet. DesignLab exports its bodies as STL.`;

/** The width at and under which File ▾ is a bottom sheet capped at 34% of the window (styles/phone-sheet.css). */
export const PHONE_SHEET_QUERY = "(max-width: 640px)";

/** The row holding what is seldom wanted. */
export const MORE_ID = "file-more";

/** The icon of each workspace export; any other wears the plain export arrow. */
const EXPORT_ICONS: Record<string, MenuItem["icon"]> = { [EXPORT_STL_ID]: "mesh", "file-export-mesh": "package", "file-save-picture": "picture", "file-slice-print": "layers" };

/** The menu's sections as things are now. Pure, so it is tested by hand. On a phone (`phone`) the exports come first: the
 * sheet shows about four rows of two before it scrolls (SL #648), so New, Open and the saves are together right after them. */
export function fileSections(parts: FileMenuParts, phone = false): MenuSection[] {
  const entries = parts.entries();
  const where = parts.where();
  // A workspace's entry runs as it is when chosen, found again by its id: the menu may have stayed open while a project
  // opened (every workspace mounted afresh) or another came on screen, and the one listed then is gone (issue #323).
  // Off or gone by then, nothing runs. Open and Save are the shell's own and never change.
  const now = (id: string) => {
    const e = parts.entries();
    return [e?.new, ...(e?.exports ?? [])].find((x) => x?.id === id);
  };
  const item = (e: FileMenuEntry, icon: MenuItem["icon"], shell = false): MenuItem => ({
    id: e.id,
    label: e.label,
    title: e.title,
    off: e.off,
    ...(e.key ? { key: e.key } : {}),
    icon,
    run: () => {
      const chosen = shell ? e : now(e.id);
      if (chosen && !chosen.off) chosen.run();
    },
  });
  const newEntry = entries?.new ?? { id: NEW_ID, label: "New", title: "", off: noNew(where), run() {} };
  const exports = entries?.exports?.length ? entries.exports : [{ id: EXPORT_STL_ID, label: "Export STL", title: "", off: noExport(where), run() {} }];
  /** The shell's entries that are given, each with its icon. */
  const shell = (...list: [FileMenuEntry | undefined, MenuItem["icon"]][]) => list.flatMap(([e, icon]) => (e ? [item(e, icon, true)] : []));
  const start = [item(newEntry, "new"), item(parts.open, "open", true)];
  const kept = shell([parts.home ?? parts.projects, "folder"], [parts.myDesigns, "cloud"], [parts.versions, "versions"]);
  const save = shell([parts.save, "save"], [parts.saveAs, "save-as"]);
  const out: MenuSection = { label: "Export", items: exports.map((e) => item(e, EXPORT_ICONS[e.id] ?? "export")) };
  const share: MenuSection = { label: "Share", items: shell([parts.share, "link"], [parts.publish, "publish"], [parts.live, "live"]) };
  const more: MenuSection = { fold: { id: MORE_ID, label: "More", title: "More: the entries used less often", icon: "more" }, items: shell([parts.printLog, "log"], [parts.savePlain, "code"]) };
  const sections = phone
    ? [out, { label: "Open and save", items: [...start, ...save] }, { label: "Your projects", items: kept }, share, more]
    : [{ label: "Open", items: [...start, ...kept] }, { label: "Save", items: save }, out, share, more];
  return sections.filter((s) => s.items.length > 0);
}

/** File ▾ in `doc`: a menu button with the id `file-menu`. */
export function fileMenu(doc: Document, parts: FileMenuParts): MenuButton {
  return menuButton(doc, { id: "file-menu", label: "File", title: "File: New, Open, Save and Export", about: () => parts.project?.() ?? "", sections: () => fileSections(parts, doc.defaultView?.matchMedia?.(PHONE_SHEET_QUERY).matches ?? false) });
}
