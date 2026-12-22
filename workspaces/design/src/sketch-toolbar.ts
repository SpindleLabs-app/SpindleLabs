// The sketch's own toolbar (sketch feel SF3b): while a sketch is edited the
// toolbar becomes the sketch's, as the sketch tab of a CAD suite does. The
// tools sit in a row as icons (the one in use pressed) over the group's
// name, Create ▾ (U0f, the Fusion layout of @fission/ui tool-group.ts),
// a menu listing every tool with its key (the three arcs under an Arc row
// that opens a menu of its own), and a big Finish Sketch stands at the
// right, with the Snap button before it (on, pressed, by default: off,
// points go exactly where you click, as holding Ctrl or Cmd does for one
// click; snap.ts `snapsNow`). Modify and Inspect groups join as their tools
// arrive (trim and offset: step 52); none is shown before it has a
// tool. The workspace drives it; the toolbar only shows what it is given
// and reports clicks. Styles: src/styles/sketchbar.css.

import { iconSvg, TOOL_ICON_SIZE, withIcon, type IconName } from "@fission/ui";
import { SKETCH_TOOLS, type ToolKind } from "./sketch-tool.ts";
import { CONSTRAINT_TOOLS } from "./constraint-tool.ts";

/** Each sketch tool's icon (U0f). */
export const TOOL_ICONS: Record<ToolKind, IconName> = { line: "line", rectangle: "rectangle", "centre-rectangle": "centre-rectangle", "three-rectangle": "three-rectangle", circle: "circle", "three-circle": "three-circle", arc: "arc", centre: "centre-arc", tangent: "tangent-arc", polygon: "polygon", "outside-polygon": "outside-polygon", slot: "centre-slot", "overall-slot": "overall-slot", point: "point", project: "project", select: "select", horizontal: "horizontal", vertical: "vertical", coincident: "coincident", fix: "fix", dimension: "dimension" };

export interface SketchToolbarEvents {
  /** A tool chosen, from its button or the Create menu. */
  tool(kind: ToolKind): void;
  /** Finish Sketch: back to modelling, the camera at the home view. */
  finish(): void;
  /** The Snap button pressed: snapping turned on (true) or off. */
  snap(on: boolean): void;
  /** Type pressed (phone width only): the keys go to the typed-size boxes. */
  type(): void;
  /** Delete pressed: the sketch curves the Select tool picked are taken out (sketch-select.ts). */
  remove(): void;
  /** Construction pressed (47f): the picked curves become construction curves, or back. */
  construction(): void;
  /** Separate pressed: the next drag of a corner pulls one line off it, or (pressed again) not. */
  separate(): void;
}

/** One row of the Create menu: the tool's name and the key that chooses it (none for a tool without one). */
export interface MenuRow {
  kind: ToolKind;
  label: string;
  key?: string;
}

/** A row of the Create menu that opens a menu of its own: the arcs. */
export interface MenuGroup {
  group: string;
  rows: MenuRow[];
}

export type MenuEntry = MenuRow | MenuGroup;

/** The Create menu's rows, in the tools' order, the tools of a group gathered into one row where its first tool comes. */
export function createMenuRows(): MenuEntry[] {
  const entries: MenuEntry[] = [];
  for (const t of SKETCH_TOOLS) {
    const row: MenuRow = t.key ? { kind: t.kind, label: t.label, key: t.key } : { kind: t.kind, label: t.label };
    if (!t.group) {
      entries.push(row);
      continue;
    }
    const at = entries.find((e): e is MenuGroup => "group" in e && e.group === t.group);
    if (at) at.rows.push(row);
    else entries.push({ group: t.group, rows: [row] });
  }
  return entries;
}

/** The Snap button's tooltip, on and off. */
export const SNAP_TITLE = {
  on: "Shape snap on: points snap to nearby corners, edges, midpoints and centres, or line up with them. Click to turn it off. Hold Ctrl (Cmd on a Mac) to place one point without snapping. Snapping to the grid is separate: Snap to grid in the sketch panel.",
  off: "Shape snap off: points don't snap to corners, edges or centres. Click to turn it on again. Snapping to the grid is separate: Snap to grid in the sketch panel.",
} as const;

/** Delete's tooltip while nothing is picked (it is off). */
export const NOTHING_PICKED = "Delete: select a line, circle or arc first";
/** Construction's tooltip while nothing is picked (47f). */
export const NOTHING_TURNED = "Construction (X): select a line, circle or arc first";

/** Separate's tooltip. */
export const SEPARATE_TITLE = "Separate: pull one line's end off a corner. Press it, then drag the corner; let go on a point to join it again.";

/** Finish Sketch's tooltip. */
export const FINISH_TITLE = "Finish Sketch: back to modelling, with the camera at the home view. The sketch stays as drawn.";

/**
 * Which menu row a key moves to from row `at` of `count` (the menu
 * pattern: Down and Up wrap round, Home and End jump to the ends); null
 * for a key the menu does not move on.
 */
export function menuMove(at: number, key: string, count: number): number | null {
  if (count <= 0) return null;
  if (key === "ArrowDown") return (at + 1) % count;
  if (key === "ArrowUp") return (at - 1 + count) % count;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return null;
}

export interface SketchToolbar {
  /** Shows the sketch's toolbar with this tool pressed. */
  show(tool: ToolKind): void;
  /** The Snap button pressed (snapping on) or not. */
  showSnap(on: boolean): void;
  /** The tool in use: its button pressed and its menu row ticked. */
  showTool(kind: ToolKind): void;
  /** Shows Type (only ever drawn at phone width on a touch screen, sketchbar.css) while the typed-size boxes show. */
  showType(on: boolean): void;
  /** How many sketch curves the Select tool has picked: Delete is on only for one or more. */
  showPicked(count: number): void;
  /** Whether Separate is on: pressed until the next drag. */
  showSeparate(on: boolean): void;
  /** Takes the sketch's toolbar away (the menu too). */
  hide(): void;
  /** Whether the Create menu is open (Escape closes it first). */
  readonly menuOpen: boolean;
  closeMenu(): void;
}

export function sketchToolbar(slot: HTMLElement, on: SketchToolbarEvents): SketchToolbar {
  const document = slot.ownerDocument;
  const group = (extra: string, label: string) => {
    const g = document.createElement("div");
    g.className = `tool-group sketchbar ${extra}`;
    g.setAttribute("role", "group");
    g.setAttribute("aria-label", label);
    g.hidden = true;
    return g;
  };
  const button = (text: string, id: string) => {
    const b = document.createElement("button");
    b.type = "button";
    b.id = id;
    b.textContent = text;
    return b;
  };

  // Create: a row of a button per tool, over the menu button (the group's name).
  const create = group("sketchbar-create toolbar-group", "Create");
  const row = document.createElement("div");
  row.className = "toolbar-group-row";
  const name = document.createElement("span");
  name.className = "tool-group-name toolbar-group-name";
  const menuButton = button("Create ▾", "sketch-create");
  menuButton.className = "sketchbar-menu-button menu-button-toggle";
  menuButton.title = "Every sketch tool, with its key";
  menuButton.setAttribute("aria-haspopup", "menu");
  menuButton.setAttribute("aria-expanded", "false");
  menuButton.setAttribute("aria-controls", "sketch-create-menu");
  name.append(menuButton);
  create.append(row, name);
  const tools = SKETCH_TOOLS.filter((t) => !t.menuOnly).map((t) => {
    const b = button(t.label, `sketch-tool-${t.kind}`); // ids read by the e2e tests
    b.title = t.key ? `${t.label} (${t.key})` : t.label;
    b.setAttribute("aria-label", t.label);
    b.className = "toolbar-group-tool";
    if (t.key) b.setAttribute("aria-keyshortcuts", t.key);
    b.addEventListener("click", () => on.tool(t.kind));
    row.append(withIcon(b, TOOL_ICONS[t.kind], TOOL_ICON_SIZE));
    return { kind: t.kind, button: b };
  });
  // Type (sketch hunt 2026-11-01): at phone width the typed-size boxes take no taps until typed in, since beside the finger
  // they swallowed the next tap of a line drawn down; this puts the keys in their first box. In the toolbar, not over the
  // view, so it never covers where a sketch is tapped; wider screens never show it (a digit starts typing there).
  // Select and Delete (missing basics, 2026-11-04), at the end of the tools' row after a divider: the Select tool picks
  // single lines, circles and arcs (Escape with nothing half drawn chooses it too, as in Fusion), and Delete takes them
  // out. In the row, not a group of their own, so at phone width they wrap with the tools and show without a sideways
  // swipe (app hunt 2026-11-04); on a phone, with no keyboard, these two buttons are the way.
  const divider = document.createElement("span");
  divider.className = "sketchbar-divider";
  divider.setAttribute("aria-hidden", "true");
  const selectButton = button("Select", "sketch-tool-select");
  selectButton.title = "Select (Escape): click a line, circle or arc, Shift+click for more";
  selectButton.setAttribute("aria-label", "Select");
  selectButton.setAttribute("aria-keyshortcuts", "Escape");
  selectButton.className = "toolbar-group-tool";
  selectButton.addEventListener("click", () => {
    closeMenu();
    on.tool("select");
  });
  const deleteButton = button("Delete", "sketch-delete");
  deleteButton.title = NOTHING_PICKED;
  deleteButton.setAttribute("aria-label", "Delete");
  deleteButton.setAttribute("aria-keyshortcuts", "Delete Backspace");
  deleteButton.className = "toolbar-group-tool";
  deleteButton.disabled = true;
  deleteButton.addEventListener("click", () => {
    closeMenu();
    on.remove();
  });
  const constructionButton = button("Construction", "sketch-construction");
  constructionButton.title = NOTHING_TURNED;
  constructionButton.setAttribute("aria-label", "Construction");
  constructionButton.setAttribute("aria-keyshortcuts", "X");
  constructionButton.className = "toolbar-group-tool";
  constructionButton.disabled = true;
  constructionButton.addEventListener("click", () => {
    closeMenu();
    on.construction();
  });
  // Separate (Ben, 2026-12-22): a corner stays together when dragged, and this is the way to part it on purpose.
  const separateButton = button("Separate", "sketch-separate");
  separateButton.title = SEPARATE_TITLE;
  separateButton.setAttribute("aria-label", "Separate");
  separateButton.setAttribute("aria-pressed", "false");
  separateButton.className = "toolbar-group-tool";
  separateButton.addEventListener("click", () => {
    closeMenu();
    on.separate();
  });
  row.append(divider, withIcon(selectButton, "select", TOOL_ICON_SIZE), withIcon(deleteButton, "delete", TOOL_ICON_SIZE), withIcon(constructionButton, "construction", TOOL_ICON_SIZE), withIcon(separateButton, "separate", TOOL_ICON_SIZE));
  // The constraint tools (step 47d2), after a divider in the same row, so at phone width they wrap with the rest.
  const constraintDivider = divider.cloneNode() as HTMLElement;
  const constraintButtons = CONSTRAINT_TOOLS.map((t) => {
    // Its words are its name and start its tooltip, as every toolbar button's (e2e/toolbar.mjs).
    const b = button(`${t.label} constraint`, `sketch-tool-${t.kind}`);
    b.title = `${t.label} constraint${t.key ? ` (${t.key})` : ""}`;
    if (t.key) b.setAttribute("aria-keyshortcuts", t.key);
    b.setAttribute("aria-label", `${t.label} constraint`);
    b.className = "toolbar-group-tool";
    b.addEventListener("click", () => {
      closeMenu();
      on.tool(t.kind);
    });
    return { kind: t.kind as ToolKind, button: b };
  });
  row.append(constraintDivider, ...constraintButtons.map((c) => withIcon(c.button, TOOL_ICONS[c.kind], TOOL_ICON_SIZE)));
  const typeButton = button("Type", "sketch-type");
  typeButton.className = "sketchbar-type"; // not a tool: no icon, never pressed
  typeButton.title = "Type a size";
  typeButton.setAttribute("aria-label", "Type a size");
  typeButton.hidden = true;
  typeButton.addEventListener("click", () => on.type());
  // First in the row: at phone width the row is one line scrolled sideways (UI audit 2026-11-12), so Type, wanted the
  // moment the boxes show, sits where the row starts and is scrolled into sight as it shows (showType).
  row.prepend(typeButton);

  // The menu: fixed to the page under its button, so the toolbar's sideways
  // scroll at phone width never clips it.
  const menu = document.createElement("div");
  menu.className = "sketchbar-menu";
  menu.id = "sketch-create-menu";
  menu.setAttribute("role", "menu");
  menu.setAttribute("aria-label", "Create");
  menu.hidden = true;
  /** A tool's row: its name, then its key (if it has one). */
  const toolRow = (r: MenuRow) => {
    const item = document.createElement("button");
    item.type = "button";
    item.id = `sketch-menu-${r.kind}`;
    item.setAttribute("role", "menuitemradio");
    item.setAttribute("aria-checked", "false");
    item.tabIndex = -1;
    const name = document.createElement("span");
    name.className = "sketchbar-menu-name";
    name.append(iconSvg(document, TOOL_ICONS[r.kind], 16), r.label);
    const key = document.createElement("kbd");
    key.textContent = r.key ?? "";
    item.append(name, key);
    item.addEventListener("click", () => {
      closeMenu();
      on.tool(r.kind);
    });
    return { kind: r.kind, item };
  };
  /** The top rows (a tool, or a group's row) and every tool's row, the groups' too. */
  const top: HTMLButtonElement[] = [];
  const rows: { kind: ToolKind; item: HTMLButtonElement }[] = [];
  /** The groups' rows with their own menus (fixed beside the row, so nothing clips them). */
  const groups: { item: HTMLButtonElement; sub: HTMLElement; rows: HTMLButtonElement[]; kinds: ToolKind[] }[] = [];
  for (const e of createMenuRows()) {
    if (!("group" in e)) {
      const r = toolRow(e);
      menu.append(r.item);
      top.push(r.item);
      rows.push(r);
      continue;
    }
    const slug = e.group.toLowerCase();
    const item = document.createElement("button");
    item.type = "button";
    item.id = `sketch-menu-group-${slug}`;
    item.className = "sketchbar-menu-group";
    item.setAttribute("role", "menuitem");
    item.setAttribute("aria-haspopup", "menu");
    item.setAttribute("aria-expanded", "false");
    item.setAttribute("aria-controls", `sketch-${slug}-menu`);
    item.tabIndex = -1;
    const name = document.createElement("span");
    name.className = "sketchbar-menu-name";
    name.append(iconSvg(document, TOOL_ICONS[e.rows[0].kind], 16), e.group);
    const more = document.createElement("span");
    more.className = "sketchbar-menu-more";
    more.setAttribute("aria-hidden", "true");
    more.textContent = "▸";
    item.append(name, more);
    const sub = document.createElement("div");
    sub.className = "sketchbar-menu sketchbar-submenu";
    sub.id = `sketch-${slug}-menu`;
    sub.setAttribute("role", "menu");
    sub.setAttribute("aria-label", e.group);
    sub.hidden = true;
    const subRows = e.rows.map(toolRow);
    sub.append(...subRows.map((r) => r.item));
    rows.push(...subRows);
    const g = { item, sub, rows: subRows.map((r) => r.item), kinds: subRows.map((r) => r.kind) };
    groups.push(g);
    item.addEventListener("click", () => (sub.hidden ? openGroup(g, false) : closeGroups()));
    item.addEventListener("pointerenter", (ev) => {
      if ((ev as PointerEvent).pointerType === "mouse") openGroup(g, false);
    });
    menu.append(item, sub);
    top.push(item);
  }
  // A mouse moving onto another top row closes a group's menu, as menus do.
  for (const t of top) {
    if (groups.some((g) => g.item === t)) continue;
    t.addEventListener("pointerenter", (ev) => {
      if ((ev as PointerEvent).pointerType === "mouse") closeGroups();
    });
  }
  /** Opens a group's menu beside its row (under it when the screen is too narrow), focusing its ticked row, or its first, when asked. */
  function openGroup(g: (typeof groups)[number], focus: boolean) {
    for (const o of groups) if (o !== g) closeGroup(o);
    g.sub.hidden = false;
    g.item.setAttribute("aria-expanded", "true");
    const r = g.item.getBoundingClientRect();
    const width = g.sub.getBoundingClientRect().width;
    const room = (document.defaultView?.innerWidth ?? Infinity) - r.right - 2;
    if (width <= room) {
      g.sub.style.left = `${r.right + 2}px`;
      g.sub.style.top = `${r.top - 4}px`;
    } else {
      g.sub.style.left = `${Math.max(0, r.left + 12)}px`;
      g.sub.style.top = `${r.bottom}px`;
    }
    if (focus) (g.rows.find((x) => x.getAttribute("aria-checked") === "true") ?? g.rows[0]).focus();
  }
  function closeGroup(g: (typeof groups)[number]) {
    g.sub.hidden = true;
    g.item.setAttribute("aria-expanded", "false");
  }
  const closeGroups = () => groups.forEach(closeGroup);
  create.append(menu);

  // Finish Sketch, at the far right.
  const finishGroup = group("sketchbar-finish", "Finish");
  const finish = withIcon(button("Finish Sketch", "finish-sketch"), "finish");
  finish.title = FINISH_TITLE;
  finish.addEventListener("click", () => {
    closeMenu();
    on.finish();
  });
  finishGroup.append(finish);

  // Shape snap: a toggle, pressed while snapping to shapes is on; its words say which. Named for what it snaps to, so it
  // can't be read as the grid's (clutter audit 2026-12-11: "Snap on" beside an unticked Snap to grid).
  const snapGroup = group("sketchbar-snap", "Snapping");
  const snap = withIcon(button("Shape snap on", "sketch-snap"), "snap");
  const snapWord = snap.querySelector(".tool-word")!;
  snap.addEventListener("click", () => on.snap(snap.getAttribute("aria-pressed") !== "true"));
  snapGroup.append(snap);
  const showSnap = (on: boolean) => {
    snap.setAttribute("aria-pressed", String(on));
    snapWord.textContent = on ? "Shape snap on" : "Shape snap off";
    snap.title = on ? SNAP_TITLE.on : SNAP_TITLE.off;
  };
  showSnap(true);

  slot.prepend(create);
  slot.append(snapGroup, finishGroup);

  /** A press anywhere but the menu and its button closes the menu. */
  const outside = (e: Event) => {
    const t = e.target as Node | null;
    if (t && (menu.contains(t) || menuButton.contains(t))) return;
    closeMenu();
  };
  function openMenu() {
    const r = menuButton.getBoundingClientRect();
    menu.style.left = `${Math.max(0, r.left)}px`;
    menu.style.top = `${r.bottom + 2}px`;
    // Never past the window's foot (a 320 × 568 phone's menu ran 22 px under it): it scrolls instead, 8 px clear.
    const view = menu.ownerDocument.defaultView;
    if (view) menu.style.maxHeight = `${Math.max(120, view.innerHeight - (r.bottom + 2) - 8)}px`;
    menu.hidden = false;
    menuButton.setAttribute("aria-expanded", "true");
    document.addEventListener("pointerdown", outside, true);
    // The ticked tool's row, or its group's row when it is in one.
    const checked = rows.find((r) => r.item.getAttribute("aria-checked") === "true")?.item;
    const holder = groups.find((g) => checked && g.rows.includes(checked))?.item;
    (holder ?? (checked && top.includes(checked) ? checked : top[0])).focus();
  }
  function closeMenu() {
    if (menu.hidden) return;
    closeGroups();
    menu.hidden = true;
    menuButton.setAttribute("aria-expanded", "false");
    document.removeEventListener("pointerdown", outside, true);
  }
  menuButton.addEventListener("click", () => (menu.hidden ? openMenu() : closeMenu()));
  menu.addEventListener("keydown", (e) => {
    // Inside a group's menu its own rows move; Left or Escape goes back to the group's row.
    const inGroup = groups.find((g) => g.rows.includes(document.activeElement as HTMLButtonElement));
    const list = inGroup ? inGroup.rows : top;
    const at = list.indexOf(document.activeElement as HTMLButtonElement);
    const next = menuMove(at < 0 ? 0 : at, e.key, list.length);
    const onGroup = groups.find((g) => g.item === document.activeElement);
    if (next !== null) {
      e.preventDefault();
      e.stopPropagation();
      if (!inGroup) closeGroups();
      list[next].focus();
    } else if (onGroup && (e.key === "ArrowRight" || e.key === "Enter" || e.key === " ")) {
      e.preventDefault();
      e.stopPropagation();
      openGroup(onGroup, true);
    } else if (inGroup && (e.key === "ArrowLeft" || e.key === "Escape")) {
      e.preventDefault();
      e.stopPropagation();
      closeGroup(inGroup);
      inGroup.item.focus();
    } else if (e.key === "Escape") {
      // The menu's own: the line being drawn is not ended.
      e.preventDefault();
      e.stopPropagation();
      closeMenu();
      menuButton.focus();
    } else if (e.key === "Tab") closeMenu(); // the focus moves on as Tab says
    else {
      // No other key is a shortcut while the menu is open (C6-2: Ctrl+Z, Delete and E acted on the sketch behind it),
      // nor the browser's own undo of a typed size. Enter and Space press the row by themselves.
      if ((e.ctrlKey || e.metaKey) && ["z", "y"].includes(e.key.toLowerCase())) e.preventDefault();
      e.stopPropagation();
    }
  });

  const showTool = (kind: ToolKind) => {
    for (const t of tools) t.button.setAttribute("aria-pressed", String(t.kind === kind));
    for (const r of rows) r.item.setAttribute("aria-checked", String(r.kind === kind));
    for (const g of groups) g.item.classList.toggle("sketchbar-menu-holds", g.kinds.includes(kind));
    selectButton.setAttribute("aria-pressed", String(kind === "select"));
    for (const c of constraintButtons) c.button.setAttribute("aria-pressed", String(c.kind === kind));
  };
  return {
    show(tool) {
      showTool(tool);
      create.hidden = snapGroup.hidden = finishGroup.hidden = false;
    },
    showSnap,
    showTool,
    showType(on) {
      const was = typeButton.hidden;
      typeButton.hidden = !on;
      if (on && was) typeButton.scrollIntoView?.({ block: "nearest", inline: "nearest" });
    },
    showPicked(count) {
      deleteButton.disabled = count === 0;
      deleteButton.title = count === 0 ? NOTHING_PICKED : `Delete the ${count === 1 ? "selected curve" : `${count} selected curves`} (Delete or Backspace)`;
      constructionButton.disabled = count === 0;
      constructionButton.title = count === 0 ? NOTHING_TURNED : `Construction (X): make the ${count === 1 ? "selected curve a construction line, or turn it back" : `${count} selected curves construction lines, or turn them back`}`;
    },
    showSeparate(pressed) {
      separateButton.setAttribute("aria-pressed", String(pressed));
    },
    hide() {
      closeMenu();
      create.hidden = snapGroup.hidden = finishGroup.hidden = true;
    },
    get menuOpen() {
      return !menu.hidden;
    },
    closeMenu,
  };
}
