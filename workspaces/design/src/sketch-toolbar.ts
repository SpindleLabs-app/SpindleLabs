// The sketch's own toolbar (sketch feel SF3b): while a sketch is edited the
// toolbar becomes the sketch's, as the sketch tab of a CAD suite does. The
// tools sit in three named groups, each a picture over its word where there
// is room (toolbar-group.css): Draw ▾ (Line, Rectangle, Circle and Arc, its
// name a menu of every drawing tool with its key, the arcs, polygons and
// slots under rows that open menus of their own), Edit (Select, Delete,
// Construction, Separate), and Sizes and rules (Dimension, Level, Upright,
// Join points, Lock). A big Finish Sketch stands at the right, with the
// Snap button before it (on, pressed, by default: off, points go exactly
// where you click, as holding Ctrl or Cmd does for one click; snap.ts
// `snapsNow`). At phone width the six tools used most come first in a group
// of their own (`FIRST_ON_PHONE`), so they are in sight before any swipe:
// the buttons are moved, not just drawn elsewhere, so the focus goes in the
// order seen. The workspace drives it; the toolbar only shows what it is
// given and reports clicks. Styles: src/styles/sketchbar.css.

import { iconSvg, TOOL_ICON_SIZE, withIcon, type IconName } from "@fission/ui";
import { SKETCH_TOOLS, type ToolKind } from "./sketch-tool.ts";
import { CONSTRAINT_TOOLS } from "./constraint-tool.ts";

/** Each sketch tool's icon (U0f). */
export const TOOL_ICONS: Record<ToolKind, IconName> = { line: "line", rectangle: "rectangle", "centre-rectangle": "centre-rectangle", "three-rectangle": "three-rectangle", circle: "circle", "three-circle": "three-circle", arc: "arc", centre: "centre-arc", tangent: "tangent-arc", polygon: "polygon", "outside-polygon": "outside-polygon", slot: "centre-slot", "overall-slot": "overall-slot", point: "point", project: "project", select: "select", horizontal: "horizontal", vertical: "vertical", coincident: "coincident", fix: "fix", dimension: "dimension" };

export interface SketchToolbarEvents {
  /** A tool chosen, from its button or the Draw menu. */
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

/** The drawing tools with a button of their own, and the word under each (the rest are in the Draw menu). */
const DRAW_BUTTONS: readonly { kind: ToolKind; word: string; more?: string }[] = [
  { kind: "line", word: "Line" },
  { kind: "rectangle", word: "Rectangle" },
  { kind: "circle", word: "Circle" },
  { kind: "arc", word: "Arc", more: "through three points. More arcs are under Draw ▾" },
];

/** What is first at phone width, in order, by element id: the tools a sketch needs most, in sight before any swipe. */
export const FIRST_ON_PHONE = ["sketch-tool-select", "sketch-tool-line", "sketch-tool-rectangle", "sketch-tool-circle", "sketch-tool-dimension", "sketch-delete"] as const;
/** Phone width, as sketchbar.css has it. */
const PHONE = "(max-width: 640px)";

/** The Draw button's tooltip. */
export const DRAW_TITLE = "Draw: every shape you can draw, with its key";

/** One row of the Draw menu: the tool's name and the key that chooses it (none for a tool without one). */
export interface MenuRow {
  kind: ToolKind;
  label: string;
  key?: string;
}

/** A row of the Draw menu that opens a menu of its own: the arcs. */
export interface MenuGroup {
  group: string;
  rows: MenuRow[];
}

export type MenuEntry = MenuRow | MenuGroup;

/** The Draw menu's rows, in the tools' order, the tools of a group gathered into one row where its first tool comes. */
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
  /** Whether the Draw menu is open (Escape closes it first). */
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

  /** A group's row of buttons over its name. */
  const named = (extra: string, label: string) => {
    const element = group(`toolbar-group ${extra}`, label);
    const row = document.createElement("div");
    row.className = "toolbar-group-row";
    const name = document.createElement("span");
    name.className = "tool-group-name toolbar-group-name";
    name.textContent = label;
    element.append(row, name);
    return { element, row, name };
  };
  /** One tool's button: its picture and its word, which start its tooltip. */
  const toolButton = (id: string, word: string, icon: IconName, title: string, keys: string | undefined, press: () => void) => {
    const b = button(word, id); // ids read by the e2e tests
    b.title = title;
    b.setAttribute("aria-label", word);
    if (keys) b.setAttribute("aria-keyshortcuts", keys);
    b.className = "toolbar-group-tool";
    b.addEventListener("click", () => {
      closeMenu();
      press();
    });
    return withIcon(b, icon, TOOL_ICON_SIZE);
  };

  // Draw: the four shapes used most, over the menu button (the group's name) that lists them all.
  const draw = named("sketchbar-create", "Draw");
  const create = draw.element;
  const menuButton = button("Draw ▾", "sketch-create");
  menuButton.className = "sketchbar-menu-button menu-button-toggle";
  menuButton.title = DRAW_TITLE;
  menuButton.setAttribute("aria-haspopup", "menu");
  menuButton.setAttribute("aria-expanded", "false");
  menuButton.setAttribute("aria-controls", "sketch-create-menu");
  draw.name.replaceChildren(menuButton);
  const tools = DRAW_BUTTONS.map(({ kind, word, more }) => {
    const { key } = SKETCH_TOOLS.find((t) => t.kind === kind)!;
    const b = toolButton(`sketch-tool-${kind}`, word, TOOL_ICONS[kind], `${word}${key ? ` (${key})` : ""}${more ? `: ${more}` : ""}`, key, () => on.tool(kind));
    draw.row.append(b);
    return { kind, button: b };
  });

  // Edit: the Select tool picks single lines, circles and arcs (Escape with nothing half drawn chooses it too), Delete
  // takes them out (on a phone, with no keyboard, these two are the way), Construction turns them into helper lines, and
  // Separate (Ben, 2026-12-22) parts a corner, which stays together when dragged, on purpose.
  const edit = named("sketchbar-edit", "Edit");
  const selectButton = toolButton("sketch-tool-select", "Select", "select", "Select (Escape): click a line, circle or arc, Shift+click for more", "Escape", () => on.tool("select"));
  const deleteButton = toolButton("sketch-delete", "Delete", "delete", NOTHING_PICKED, "Delete Backspace", () => on.remove());
  deleteButton.disabled = true;
  const constructionButton = toolButton("sketch-construction", "Construction", "construction", NOTHING_TURNED, "X", () => on.construction());
  constructionButton.disabled = true;
  const separateButton = toolButton("sketch-separate", "Separate", "separate", SEPARATE_TITLE, undefined, () => on.separate());
  separateButton.setAttribute("aria-pressed", "false");
  edit.row.append(selectButton, deleteButton, constructionButton, separateButton);

  // Sizes and rules (step 47d2): Dimension first, then the rules a line or point keeps.
  const rules = named("sketchbar-rules", "Sizes and rules");
  const constraintButtons = [...CONSTRAINT_TOOLS]
    .sort((a, b) => Number(b.kind === "dimension") - Number(a.kind === "dimension"))
    .map((t) => {
      const b = toolButton(`sketch-tool-${t.kind}`, t.label, TOOL_ICONS[t.kind], `${t.label}${t.key ? ` (${t.key})` : ""}: ${t.does}`, t.key, () => on.tool(t.kind));
      rules.row.append(b);
      return { kind: t.kind as ToolKind, button: b };
    });

  // Type (sketch hunt 2026-11-01): at phone width the typed-size boxes take no taps until typed in, since beside the finger
  // they swallowed the next tap of a line drawn down; this puts the keys in their first box. In the toolbar, not over the
  // view, so it never covers where a sketch is tapped; wider screens never show it (a digit starts typing there).
  const typeButton = button("Type", "sketch-type");
  typeButton.className = "sketchbar-type"; // not a tool: no icon, never pressed
  typeButton.title = "Type a size";
  typeButton.setAttribute("aria-label", "Type a size");
  typeButton.hidden = true;
  typeButton.addEventListener("click", () => on.type());

  // At phone width the bar is one line scrolled sideways (UI audit 2026-11-12): what is wanted most starts it, Type before
  // all, since it is wanted the moment the boxes show (showType scrolls it into sight).
  const first = named("sketchbar-first", "Most used");
  const home = new Map([draw, edit, rules].map((g) => [g.row, [...g.row.children]]));
  const phone = document.defaultView?.matchMedia?.(PHONE);
  const place = () => {
    const focused = document.activeElement as HTMLElement | null;
    for (const [row, buttons] of home) row.replaceChildren(...buttons);
    const small = phone?.matches ?? false;
    const all = [...home.values()].flat();
    first.row.replaceChildren(...(small ? FIRST_ON_PHONE.map((id) => all.find((b) => b.id === id)!) : []));
    (small ? first : draw).row.prepend(typeButton);
    if (focused && focused !== document.activeElement && all.includes(focused)) focused.focus();
    first.element.hidden = !small || create.hidden;
  };

  // The menu: fixed to the page under its button, so the toolbar's sideways
  // scroll at phone width never clips it.
  const menu = document.createElement("div");
  menu.className = "sketchbar-menu";
  menu.id = "sketch-create-menu";
  menu.setAttribute("role", "menu");
  menu.setAttribute("aria-label", "Draw");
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

  slot.prepend(first.element, create, edit.element, rules.element);
  phone?.addEventListener("change", place);
  place();
  slot.append(snapGroup, finishGroup);

  /** A press anywhere but the menu and its button closes the menu. */
  const outside = (e: Event) => {
    const t = e.target as Node | null;
    if (t && (menu.contains(t) || menuButton.contains(t))) return;
    closeMenu();
  };
  function openMenu() {
    const r = menuButton.getBoundingClientRect();
    menu.style.top = `${r.bottom + 2}px`;
    // Never past the window's foot (a 320 × 568 phone's menu ran 22 px under it): it scrolls instead, 8 px clear.
    const view = menu.ownerDocument.defaultView;
    if (view) menu.style.maxHeight = `${Math.max(120, view.innerHeight - (r.bottom + 2) - 8)}px`;
    menu.hidden = false;
    // Under its button, or moved left to stay 8 px inside the window (a phone's row scrolls the button to its right edge).
    menu.style.left = `${Math.max(0, view ? Math.min(r.left, view.innerWidth - menu.getBoundingClientRect().width - 8) : r.left)}px`;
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

  const showGroups = (on: boolean) => {
    for (const g of [create, edit.element, rules.element, snapGroup, finishGroup]) g.hidden = !on;
    first.element.hidden = !on || !(phone?.matches ?? false);
  };
  const showTool = (kind: ToolKind) => {
    for (const t of tools) t.button.setAttribute("aria-pressed", String(t.kind === kind));
    // A shape with no button of its own lights the menu's button, which says what is being drawn.
    const listed = rows.find((r) => r.kind === kind && !tools.some((t) => t.kind === kind));
    menuButton.classList.toggle("sketchbar-menu-holds", listed !== undefined);
    menuButton.title = listed ? `${DRAW_TITLE}. Drawing now: ${listed.item.querySelector(".sketchbar-menu-name")!.textContent}` : DRAW_TITLE;
    for (const r of rows) r.item.setAttribute("aria-checked", String(r.kind === kind));
    for (const g of groups) g.item.classList.toggle("sketchbar-menu-holds", g.kinds.includes(kind));
    selectButton.setAttribute("aria-pressed", String(kind === "select"));
    for (const c of constraintButtons) c.button.setAttribute("aria-pressed", String(c.kind === kind));
  };
  return {
    show(tool) {
      showTool(tool);
      showGroups(true);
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
      showGroups(false);
    },
    get menuOpen() {
      return !menu.hidden;
    },
    closeMenu,
  };
}
