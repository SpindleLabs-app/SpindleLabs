import { test } from "node:test";
import assert from "node:assert/strict";
import { createMenuRows, menuMove, sketchToolbar, DRAW_TITLE, FINISH_TITLE, FIRST_ON_PHONE, SNAP_TITLE, type MenuEntry } from "../src/sketch-toolbar.ts";
import { sketchPanel } from "../src/sketch-panel.ts";
import { SKETCH_TOOLS, type ToolKind } from "../src/sketch-tool.ts";
import { CONSTRAINT_TOOLS } from "../src/constraint-tool.ts";

test("the Draw menu lists every tool with its key, in the tools' order, the three arcs under one Arc row", () => {
  // Written out by hand: Line L, Rectangle R and (52c) the centre and 3-point rectangles beside it, Circle C and the
  // 3-point circle, then Arc opening 3-point arc A, Centre arc and Tangent arc (no keys: T is kept for Trim, Ben 10-29),
  // then (52c) Polygon opening the inscribed and circumscribed polygons, Slot opening its two kinds, Point, then (27d) Project P.
  const show = (e: MenuEntry): string => ("group" in e ? `${e.group} ▸ [${e.rows.map(show).join(", ")}]` : `${e.label}${e.key ? ` ${e.key}` : ""}`);
  assert.deepEqual(createMenuRows().map(show), [
    "Line L",
    "Rectangle R",
    "Centre rectangle",
    "3-point rectangle",
    "Circle C",
    "3-point circle",
    "Arc ▸ [3-point arc A, Centre arc, Tangent arc]",
    "Polygon ▸ [Inscribed polygon, Circumscribed polygon]",
    "Slot ▸ [Centre to centre slot, Overall slot]",
    "Point",
    "Project P",
  ]);
});

test("menu keys by hand: Down and Up wrap round five rows, Home and End jump, other keys don't move", () => {
  // Five rows, 0 to 4. Down from 4 wraps to 0 and Up from 0 wraps to 4
  // ((0 - 1 + 5) mod 5 = 4); Down from 2 is 3, Up from 2 is 1.
  assert.equal(menuMove(4, "ArrowDown", 5), 0);
  assert.equal(menuMove(0, "ArrowUp", 5), 4);
  assert.equal(menuMove(2, "ArrowDown", 5), 3);
  assert.equal(menuMove(2, "ArrowUp", 5), 1);
  assert.equal(menuMove(3, "Home", 5), 0);
  assert.equal(menuMove(1, "End", 5), 4);
  assert.equal(menuMove(1, "Enter", 5), null);
  assert.equal(menuMove(1, "l", 5), null);
  assert.equal(menuMove(0, "ArrowDown", 0), null, "an empty menu moves nowhere");
});

const { Window } = await import("happy-dom");

/** A toolbar slot holding a modelling button, then the sketch toolbar, in a real DOM (happy-dom stands in for the browser). */
function bar(width = 1280) {
  const window = new Window({ width, height: 800 });
  const doc = window.document as unknown as Document;
  const slot = doc.createElement("div");
  slot.id = "toolbar";
  const modelling = doc.createElement("div");
  modelling.className = "tool-group";
  modelling.id = "modelling";
  slot.append(modelling);
  doc.body.append(slot);
  const chosen: ToolKind[] = [];
  let finished = 0;
  let snapped = 0;
  let removed = 0;
  let turned = 0;
  let parted = 0;
  const t = sketchToolbar(slot, { tool: (k) => chosen.push(k), finish: () => finished++, snap: () => void snapped++, type: () => {}, remove: () => void removed++, construction: () => void turned++, separate: () => void parted++ });
  const $ = (id: string) => doc.getElementById(id) as HTMLElement;
  return { window, doc, slot, t, $, chosen, snaps: () => snapped, finished: () => finished, removed: () => removed, turned: () => turned, parted: () => parted };
}

/** A group's name for a screen reader, its buttons in order as [id, the word shown], and the name written under them. */
const groupsOf = (slot: HTMLElement) =>
  [...slot.children].filter((g) => !(g as HTMLElement).hidden && g.id !== "modelling").map((g) => ({
    group: g.getAttribute("aria-label"),
    buttons: [...g.querySelectorAll(".toolbar-group-row > button:not([hidden])")].map((b) => [b.id, b.querySelector(".tool-word")?.textContent]),
    name: g.querySelector(".toolbar-group-name")?.textContent ?? null,
  }));

test("hidden until shown; shown, three named groups of tools with their words come first, then the modelling buttons, Snap, and Finish Sketch last", () => {
  const { slot, t, $ } = bar();
  assert.deepEqual(groupsOf(slot), []);
  t.show("line");
  // Written out by hand: what draws, what edits, and what sizes and rules a sketch; nothing in a group it is not named for.
  assert.deepEqual(groupsOf(slot), [
    { group: "Draw", name: "Draw ▾", buttons: [["sketch-tool-line", "Line"], ["sketch-tool-rectangle", "Rectangle"], ["sketch-tool-circle", "Circle"], ["sketch-tool-arc", "Arc"]] },
    { group: "Edit", name: "Edit", buttons: [["sketch-tool-select", "Select"], ["sketch-delete", "Delete"], ["sketch-construction", "Construction"], ["sketch-separate", "Separate"]] },
    { group: "Sizes and rules", name: "Sizes and rules", buttons: [["sketch-tool-dimension", "Dimension"], ["sketch-tool-horizontal", "Level"], ["sketch-tool-vertical", "Upright"], ["sketch-tool-coincident", "Join points"], ["sketch-tool-fix", "Lock"]] },
    { group: "Snapping", name: null, buttons: [] },
    { group: "Finish", name: null, buttons: [] },
  ]);
  const order = [...slot.children].filter((g) => !(g as HTMLElement).hidden).map((g) => g.getAttribute("aria-label") ?? g.id);
  assert.deepEqual(order, ["Draw", "Edit", "Sizes and rules", "modelling", "Snapping", "Finish"]);
  // Every button is named by its word, and its tooltip starts with it.
  for (const b of slot.querySelectorAll(".toolbar-group-row > button:not([hidden])")) {
    const word = b.querySelector(".tool-word")!.textContent!;
    assert.equal(b.getAttribute("aria-label"), word);
    assert.ok((b as HTMLElement).title.startsWith(word), `${b.id}: "${(b as HTMLElement).title}"`);
  }
  // Type starts the row (UI audit 2026-11-12: at phone width the row is one line scrolled sideways, so Type stays in sight).
  assert.equal($("sketch-tool-line").parentElement!.firstElementChild!.id, "sketch-type");
  assert.equal($("finish-sketch").title, FINISH_TITLE);
  t.hide();
  assert.deepEqual(groupsOf(slot), []);
});

test("every sketch tool is reached: a button of its own, or a row of the Draw menu", () => {
  const { t, $ } = bar();
  t.show("line");
  for (const { kind } of [...SKETCH_TOOLS, ...CONSTRAINT_TOOLS]) assert.ok($(`sketch-tool-${kind}`) ?? $(`sketch-menu-${kind}`), kind);
});

test("at phone width Select, Line, Rectangle, Circle, Dimension and Delete come first, moved (not copied) there, and go home when it widens", () => {
  const { window, slot, t, $, chosen } = bar(375);
  t.show("line");
  const ids = () => [...slot.querySelectorAll(".toolbar-group-row > button")].map((b) => b.id);
  assert.deepEqual(FIRST_ON_PHONE, ["sketch-tool-select", "sketch-tool-line", "sketch-tool-rectangle", "sketch-tool-circle", "sketch-tool-dimension", "sketch-delete"]);
  const small = ["sketch-type", ...FIRST_ON_PHONE, "sketch-tool-arc", "sketch-construction", "sketch-separate", "sketch-tool-horizontal", "sketch-tool-vertical", "sketch-tool-coincident", "sketch-tool-fix"];
  assert.deepEqual(ids(), small);
  $("sketch-tool-dimension").click();
  assert.deepEqual(chosen, ["dimension"], "a moved button still works");
  // happy-dom starts every media query as not matching: one resize at this width tells it that this one does.
  window.dispatchEvent(new window.Event("resize"));
  // Turned to a wider screen: every button back in its named group, and the first group gone; and back again.
  $("sketch-tool-circle").focus();
  window.happyDOM.setViewport({ width: 1280 });
  const wide = ["sketch-type", "sketch-tool-line", "sketch-tool-rectangle", "sketch-tool-circle", "sketch-tool-arc", "sketch-tool-select", "sketch-delete", "sketch-construction", "sketch-separate", "sketch-tool-dimension", "sketch-tool-horizontal", "sketch-tool-vertical", "sketch-tool-coincident", "sketch-tool-fix"];
  assert.deepEqual(ids(), wide);
  assert.equal(groupsOf(slot)[0].group, "Draw");
  assert.equal(slot.ownerDocument.activeElement?.id, "sketch-tool-circle", "the focus stays on its button");
  window.happyDOM.setViewport({ width: 375 });
  assert.deepEqual(ids(), small);
  assert.equal(groupsOf(slot)[0].group, "Most used");
  t.hide();
  assert.deepEqual(groupsOf(slot), []);
});

test("Select and Delete (missing basics, 2026-11-04): Select chooses the Select tool and is pressed while it is in use; Delete is off until something is picked, then reports a press", () => {
  const { t, $, chosen, removed } = bar();
  t.show("line");
  const select = $("sketch-tool-select") as HTMLButtonElement;
  const remove = $("sketch-delete") as HTMLButtonElement;
  assert.equal(select.getAttribute("aria-pressed"), "false");
  assert.equal(select.getAttribute("aria-keyshortcuts"), "Escape");
  select.click();
  assert.deepEqual(chosen, ["select"], "the toolbar only reports the choice");
  t.showTool("select");
  assert.equal(select.getAttribute("aria-pressed"), "true");
  assert.equal($("sketch-tool-line").getAttribute("aria-pressed"), "false");
  // Nothing picked: off, and a click (as a browser does with a disabled button) does nothing.
  assert.equal(remove.disabled, true);
  assert.match(remove.title, /select a line, circle or arc first/);
  // One picked, then three: on, and the words say how many.
  t.showPicked(1);
  assert.equal(remove.disabled, false);
  assert.equal(remove.title, "Delete the selected curve (Delete or Backspace)");
  t.showPicked(3);
  assert.equal(remove.title, "Delete the 3 selected curves (Delete or Backspace)");
  remove.click();
  assert.equal(removed(), 1);
  t.showPicked(0);
  assert.equal(remove.disabled, true);
  // Another tool chosen: Select is no longer pressed.
  t.showTool("circle");
  assert.equal(select.getAttribute("aria-pressed"), "false");
});

test("Construction (47f): off until something is picked, X its key, the words say how many, a press reported", () => {
  const { t, $, turned } = bar();
  t.show("select");
  const b = $("sketch-construction") as HTMLButtonElement;
  assert.equal(b.disabled, true);
  assert.equal(b.getAttribute("aria-keyshortcuts"), "X");
  assert.match(b.title, /Construction \(X\): select a line, circle or arc first/);
  t.showPicked(1);
  assert.equal(b.disabled, false);
  assert.equal(b.title, "Construction (X): make the selected curve a construction line, or turn it back");
  t.showPicked(2);
  assert.equal(b.title, "Construction (X): make the 2 selected curves construction lines, or turn them back");
  b.click();
  assert.equal(turned(), 1);
  t.showPicked(0);
  assert.equal(b.disabled, true);
});

test("Separate: a press is reported, and it shows pressed only while it is on", () => {
  const { t, $, parted } = bar();
  t.show("select");
  const b = $("sketch-separate");
  assert.equal(b.getAttribute("aria-pressed"), "false");
  b.click();
  assert.equal(parted(), 1);
  t.showSeparate(true);
  assert.equal(b.getAttribute("aria-pressed"), "true");
  t.showSeparate(false);
  assert.equal(b.getAttribute("aria-pressed"), "false");
});

test("the Snapping button only asks for the panel's Snapping block: it is no switch, so it never says on or off", () => {
  const { t, $, snaps } = bar();
  t.show("line");
  const snap = $("sketch-snap");
  assert.deepEqual([snap.textContent, snap.getAttribute("aria-pressed"), snap.title], ["Snapping", null, SNAP_TITLE]);
  assert.match(snap.title, /Hold Ctrl \(Cmd on a Mac\)/);
  snap.click();
  snap.click();
  assert.equal(snaps(), 2);
  assert.deepEqual([snap.textContent, snap.getAttribute("aria-pressed")], ["Snapping", null], "the same after a press");
});

test("one Snapping block in the sketch's panel holds both ticks and the grid's size, each told by itself", () => {
  const window = new Window();
  const doc = window.document as unknown as Document;
  const slot = doc.createElement("aside");
  doc.body.append(slot);
  const heard: string[] = [];
  const noop = () => {};
  const panel = sketchPanel(slot, { pickPlane: noop, pickConstruct: noop, cancel: noop, grid: (g) => heard.push(`grid ${g}`), gridSnap: (on) => heard.push(`to grid ${on}`), shapeSnap: (on) => heard.push(`to shapes ${on}`), extrude: noop });
  panel.showEditing("Sketch 1", "10", false, "line");
  const block = slot.querySelector("#sketch-snapping")!;
  const [shapes, grid, size] = ["#sketch-shape-snap", "#sketch-grid-snap", "#sketch-grid"].map((id) => block.querySelector<HTMLInputElement>(id)!);
  assert.deepEqual([shapes.checked, grid.checked, size.value], [true, false, "10"]);
  shapes.click();
  grid.click();
  size.value = "5";
  size.dispatchEvent(new window.Event("change") as unknown as Event);
  assert.deepEqual(heard, ["to shapes false", "to grid true", "grid 5"]);
  // Opened again as it was left; nothing else in the panel switches a snap.
  panel.showEditing("Sketch 1", "5", true, "line", false);
  assert.deepEqual([slot.querySelector<HTMLInputElement>("#sketch-shape-snap")!.checked, slot.querySelector<HTMLInputElement>("#sketch-grid-snap")!.checked], [false, true]);
  assert.equal(slot.querySelectorAll("input[type=checkbox]").length, 2);
});

test("the tool in use: exactly its button pressed and its menu row ticked, keys in the titles", () => {
  const { t, $ } = bar();
  t.show("line");
  const pressed = () => ["line", "rectangle", "circle", "arc"].filter((k) => $(`sketch-tool-${k}`).getAttribute("aria-pressed") === "true");
  const ticked = () => ["line", "rectangle", "circle", "arc", "centre", "tangent"].filter((k) => $(`sketch-menu-${k}`).getAttribute("aria-checked") === "true");
  const lit = () => $("sketch-create").classList.contains("sketchbar-menu-holds");
  assert.deepEqual([pressed(), ticked(), lit()], [["line"], ["line"], false]);
  t.showTool("arc");
  assert.deepEqual([pressed(), ticked(), lit()], [["arc"], ["arc"], false]);
  assert.equal($("sketch-tool-circle").title, "Circle (C)");
  assert.equal($("sketch-tool-arc").getAttribute("aria-keyshortcuts"), "A");
  assert.equal($("sketch-menu-rectangle").textContent, "RectangleR", "the row's name, then its key");
  // P is Project's key; T is kept for Trim (Ben 10-29, step 52), so the tangent arc has no key and its row names none.
  assert.equal($("sketch-menu-project").querySelector("kbd")!.textContent, "P");
  assert.equal($("sketch-menu-tangent").querySelector("kbd")!.textContent, "");
  // The Arc row is lit while one of its arcs is in use.
  assert.equal($("sketch-menu-group-arc").classList.contains("sketchbar-menu-holds"), true);
  t.showTool("line");
  assert.equal($("sketch-menu-group-arc").classList.contains("sketchbar-menu-holds"), false);
  // A shape only the menu has: no button is pressed, so Draw ▾ is lit and says which.
  t.showTool("centre");
  assert.deepEqual([pressed(), ticked(), lit()], [[], ["centre"], true]);
  assert.equal($("sketch-create").title, `${DRAW_TITLE}. Drawing now: Centre arc`);
  assert.equal($("sketch-menu-group-arc").classList.contains("sketchbar-menu-holds"), true);
  t.showTool("select");
  assert.deepEqual([pressed(), ticked(), lit()], [[], [], false], "Select is not something drawn");
  assert.equal($("sketch-create").title, DRAW_TITLE);
});

test("a tool button reports its tool; Finish Sketch reports finish", () => {
  const { t, $, chosen, finished } = bar();
  t.show("line");
  $("sketch-tool-circle").click();
  $("sketch-tool-coincident").click();
  assert.deepEqual(chosen, ["circle", "coincident"]);
  assert.equal(finished(), 0);
  $("finish-sketch").click();
  assert.equal(finished(), 1);
});

test("the Draw menu: opens on its button with the tool in use focused, a row chooses and closes, the button toggles", () => {
  const { doc, t, $, chosen } = bar();
  t.show("circle");
  assert.equal(t.menuOpen, false);
  assert.equal($("sketch-create").getAttribute("aria-expanded"), "false");
  $("sketch-create").click();
  assert.equal(t.menuOpen, true);
  assert.equal($("sketch-create-menu").hidden, false);
  assert.equal($("sketch-create").getAttribute("aria-expanded"), "true");
  assert.equal(doc.activeElement?.id, "sketch-menu-circle", "the ticked row has the focus");
  assert.equal($("sketch-arc-menu").hidden, true, "the arcs' menu waits for its row");
  $("sketch-menu-group-arc").click();
  assert.equal($("sketch-arc-menu").hidden, false, "a press on Arc opens the arcs");
  assert.equal($("sketch-menu-group-arc").getAttribute("aria-expanded"), "true");
  assert.equal(t.menuOpen, true);
  $("sketch-menu-group-arc").click();
  assert.equal($("sketch-arc-menu").hidden, true, "a second press closes them");
  $("sketch-menu-group-arc").click();
  $("sketch-menu-centre").click();
  assert.deepEqual(chosen, ["centre"]);
  assert.equal(t.menuOpen, false, "a choice closes both menus");
  assert.equal($("sketch-arc-menu").hidden, true);
  $("sketch-create").click();
  $("sketch-menu-group-arc").click();
  $("sketch-menu-arc").click();
  assert.deepEqual(chosen, ["centre", "arc"]);
  assert.equal(t.menuOpen, false, "a choice closes the menu");
  $("sketch-create").click();
  $("sketch-create").click();
  assert.equal(t.menuOpen, false, "a second press closes it");
});

test("the menu by keys: Down moves the focus, Escape closes it without reaching the page, and the button gets the focus back", () => {
  const { doc, t, $ } = bar();
  let pageHeard = 0;
  doc.addEventListener("keydown", () => pageHeard++);
  t.show("tangent");
  $("sketch-create").click();
  // The tool in use is an arc, so its group's row has the focus.
  assert.equal(doc.activeElement?.id, "sketch-menu-group-arc");
  const press = (k: string) => {
    const ev = new (doc.defaultView as unknown as { KeyboardEvent: typeof KeyboardEvent }).KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true });
    (doc.activeElement as HTMLElement).dispatchEvent(ev);
    return ev;
  };
  // Arc is top row 6 of 0 to 10 (52c put the centre and 3-point rectangles and the 3-point circle before it): Down is
  // row 7, the Polygon group, then the Slot group, Point and Project (27d), and Down again wraps to row 0, Line.
  assert.equal(press("ArrowDown").defaultPrevented, true);
  assert.equal(doc.activeElement?.id, "sketch-menu-group-polygon");
  for (const id of ["group-slot", "point", "project", "line"]) {
    press("ArrowDown");
    assert.equal(doc.activeElement?.id, `sketch-menu-${id}`);
  }
  press("End");
  assert.equal(doc.activeElement?.id, "sketch-menu-project");
  for (const id of ["point", "group-slot", "group-polygon", "group-arc"]) {
    press("ArrowUp");
    assert.equal(doc.activeElement?.id, `sketch-menu-${id}`);
  }
  // Right opens the arcs on the ticked one, Tangent arc (row 2 of 0 to 2);
  // Down wraps to 3-point arc, Down again is Centre arc; Left goes back.
  assert.equal(press("ArrowRight").defaultPrevented, true);
  assert.equal($("sketch-arc-menu").hidden, false);
  assert.equal(doc.activeElement?.id, "sketch-menu-tangent");
  press("ArrowDown");
  assert.equal(doc.activeElement?.id, "sketch-menu-arc");
  press("ArrowDown");
  assert.equal(doc.activeElement?.id, "sketch-menu-centre");
  press("ArrowLeft");
  assert.equal($("sketch-arc-menu").hidden, true);
  assert.equal(doc.activeElement?.id, "sketch-menu-group-arc");
  // Enter opens them too, and Escape inside closes only the arcs.
  press("Enter");
  assert.equal(doc.activeElement?.id, "sketch-menu-tangent");
  press("Escape");
  assert.equal(t.menuOpen, true, "Escape in the arcs closes only them");
  assert.equal($("sketch-arc-menu").hidden, true);
  assert.equal(doc.activeElement?.id, "sketch-menu-group-arc");
  // Moving to another top row closes an open arcs menu.
  press("ArrowRight");
  press("ArrowLeft");
  press("ArrowRight");
  assert.equal($("sketch-arc-menu").hidden, false);
  (doc.activeElement as HTMLElement).blur();
  $("sketch-menu-group-arc").focus();
  press("Home");
  assert.equal(doc.activeElement?.id, "sketch-menu-line");
  assert.equal($("sketch-arc-menu").hidden, true);
  assert.equal(pageHeard, 0, "the menu's keys stay in the menu");
  press("Escape");
  assert.equal(t.menuOpen, false);
  assert.equal(pageHeard, 0, "Escape closed the menu and did not reach the page (which would end the line)");
  assert.equal(doc.activeElement?.id, "sketch-create");
});

test("a press outside closes the menu; a press on a row does not before its click; hide and closeMenu close it", () => {
  const { doc, t, $ } = bar();
  const win = doc.defaultView as unknown as { PointerEvent: typeof PointerEvent };
  const pointerdown = (el: Element) => el.dispatchEvent(new win.PointerEvent("pointerdown", { bubbles: true }));
  t.show("line");
  $("sketch-create").click();
  pointerdown($("sketch-menu-rectangle"));
  assert.equal(t.menuOpen, true, "pressing a row keeps the menu for the row's click");
  pointerdown(doc.body);
  assert.equal(t.menuOpen, false, "a press elsewhere closes it");
  $("sketch-create").click();
  t.closeMenu();
  assert.equal(t.menuOpen, false);
  $("sketch-create").click();
  t.hide();
  assert.equal(t.menuOpen, false, "taking the toolbar away closes its menu");
  assert.equal($("sketch-create-menu").hidden, true);
});

test("the sketch panel no longer has tool buttons (they moved to the toolbar), only the tool's help", () => {
  const window = new Window();
  const doc = window.document as unknown as Document;
  const slot = doc.createElement("aside");
  doc.body.append(slot);
  const noop = () => {};
  const panel = sketchPanel(slot, { pickPlane: noop, pickConstruct: noop, cancel: noop, grid: noop, gridSnap: noop, shapeSnap: noop, extrude: noop });
  panel.showEditing("Sketch 1", "10", false, "circle");
  assert.equal(slot.querySelectorAll("[id^=sketch-tool-]").length, 0);
  assert.match(slot.querySelector("#sketch-help")!.textContent!, /^Click the centre/);
  panel.showTool("arc");
  assert.match(slot.querySelector("#sketch-help")!.textContent!, /^Click the start/);
});

test("the sketch panel has Extrude but no second Finish sketch: the toolbar's Finish Sketch is the one (clutter audit 2026-12-11 H1)", () => {
  const window = new Window();
  const doc = window.document as unknown as Document;
  const slot = doc.createElement("aside");
  doc.body.append(slot);
  let extruded = 0;
  const noop = () => {};
  const panel = sketchPanel(slot, { pickPlane: noop, pickConstruct: noop, cancel: noop, grid: noop, gridSnap: noop, shapeSnap: noop, extrude: () => void extruded++ });
  panel.showEditing("Sketch 1", "10", false, "line");
  assert.equal(slot.querySelector("#sketch-finish") === null, true, "no Finish sketch in the panel");
  assert.deepEqual([...slot.querySelectorAll(".sketch-buttons button")].map((b) => b.textContent), ["Extrude"]);
  (slot.querySelector("#sketch-extrude") as HTMLButtonElement).click();
  assert.equal(extruded, 1);
  // The help is folded away, and names no switch in another place: both ticks are right above it.
  const help = slot.querySelector("#sketch-snap-help")!;
  assert.equal(help.closest("details")!.open, false);
  assert.match(help.textContent!, /Hold Ctrl \(Cmd on a Mac\)/);
  assert.doesNotMatch(help.textContent!, /toolbar/);
});
