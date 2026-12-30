// The sketch tool's panel (step 21c), at the top of the properties: the
// "Pick a plane" prompt of Create sketch, then while a sketch is edited its
// name, one sentence on the tool in use (the rest behind "More about this
// tool"; the tools themselves are on the toolbar, sketch-toolbar.ts), one
// Snapping block (to corners and edges, to the grid, the grid's size), what
// the lines make, and Extrude (Finish Sketch is the toolbar's alone). The
// workspace drives it; the panel only shows what it is given and reports
// clicks. Styles: src/styles/tool-panel.css and sketch.css.

import { wordsInUnit } from "@fission/core";
import { currentUnit } from "@fission/ui";
import { ORIGIN_PLANES, type ToolKind } from "./sketch-tool.ts";
import type { SketchPlane } from "./document.ts";
import { GAP_TITLE } from "./sketch-gap.ts";
import type { SizeBox } from "./properties.ts";
import { lengthBox, tickRow, toolRow, type LengthBox } from "./tool-panel.ts";

export interface SketchPanelEvents {
  pickPlane(id: SketchPlane): void;
  /** OK while a new face is picked for a sketch. */
  placed(): void;
  /** A construction plane's button pressed (59a3): its timeline item's id. */
  pickConstruct(item: string): void;
  cancel(): void;
  /** The grid size typed, as millimetres (a bare number in the unit chosen in Settings); text that is no number as typed. */
  grid(typed: string): void;
  /** Snapping to corners and edges ticked (true) or unticked. */
  shapeSnap(on: boolean): void;
  /** Snapping to the grid ticked (true) or unticked. */
  gridSnap(on: boolean): void;
  /** Extrude this sketch (step 21d): finishes it and opens the Extrude panel. */
  extrude(): void;
  /** The gap in the outline shown (sketch-gap.ts). */
  gap(): void;
}

/** Where clicks land, under every tool's help (sketch feel SF1). */
export const SNAP_HELP = "Points go where you click, and snap to nearby ends, midpoints, centres and body edges, or line up with them, and to the origin and along the red and green axes. A point on a body's level or upright edge, or lined up with its corners or middles, stays so when the body changes size. Hold Ctrl (Cmd on a Mac) to place a point without snapping, or untick To corners and edges.";

/** What to do with each tool, in one line. */
export const TOOL_HELP: Record<ToolKind, string> = {
  line: "Click to place points. Click the first one again to close the shape.",
  rectangle: "Click one corner, then the opposite corner.",
  circle: "Click the centre, then a point on the circle.",
  arc: "Click the start, then the end, then a point the arc passes through.",
  centre: "Click the centre, then the start, then where the arc ends.",
  tangent: "Click the end of a line or arc, then where the arc ends.",
  select: "Click a line, circle or arc to pick it. Drag a corner to move it.",
  horizontal: "Click a line to make it level, or two points to line them up.",
  vertical: "Click a line to make it upright, or two points to line them up.",
  coincident: "Click a point to keep still, then the point to move onto it.",
  fix: "Click a point to lock it where it is.",
  dimension: "Click a line, then type its length.",
  "centre-rectangle": "Click the centre, then a corner.",
  "three-rectangle": "Click two corners for one side, then a point for how high it is.",
  "three-circle": "Click three points the circle passes through.",
  polygon: "Click the centre, then a corner. Type how many sides you want.",
  "outside-polygon": "Click the centre, then the middle of a side. Type how many sides you want.",
  slot: "Click the centre of one end, then the other's, then its width.",
  "overall-slot": "Click one end, then the other, then its width.",
  point: "Click to place a point.",
  project: "Click an edge or a face of a body to bring it into the sketch.",
};

/** The rest of what each tool does, behind "More about this tool". */
export const TOOL_MORE: Record<ToolKind, string> = {
  line: "Each click draws a line from the last one. Escape ends the line.",
  rectangle: "It makes four lines. Escape drops the first corner.",
  circle: "Escape drops the centre.",
  arc: "For the end you can type its length and angle from the start. Escape drops the ends.",
  centre: "It goes round the way you move the pointer, past half a turn if you go that far. You can type the radius and angle for the start, and how far round the arc goes for the end. Escape drops the centre and start.",
  tangent: "It leaves the line smoothly, and the next click carries on from its end. You can type the end's length and angle from the start. Escape ends it.",
  select: "Shift+click adds or takes one out; a click on empty space clears. Delete or Backspace (or the Delete button) removes what is picked, with the points only it used. X (or the Construction button) makes it a construction line, drawn dashed and left out of the outline, or turns it back. Let an end go on another point to join them. To pull one line off a corner, press Separate, then drag.",
  horizontal: "A line's start stays and its end moves; the second point moves level with the first. A rule that fights the others, or already holds, is refused.",
  vertical: "A line's start stays and its end moves; the second point moves straight above or below the first. A rule that fights the others, or already holds, is refused.",
  coincident: "They stay together from then on.",
  fix: "No other rule can move it.",
  dimension: "An arc takes its radius, a circle its diameter, and two points the distance between them. Click a body's edge or corner as well to keep the sketch that far from it when the body changes size. Double-click a size to change it. A size that fights the others, or already holds, is refused.",
  "centre-rectangle": "It makes four lines, kept level and upright, with its diagonals as construction lines. You can type its width and height. Escape drops the centre.",
  "three-rectangle": "It can lie at any angle. You can type the first side's length and angle, then the height. One drawn level stays level and upright; a tilted one keeps its corners square only until you drag or size it. Escape drops the corners.",
  "three-circle": "Escape drops the points.",
  polygon: "The corners lie on a circle round the centre. You can type the diameter across the corners and the angle too. Its sides are equal as drawn; dragging or sizing one can change the others. Escape drops the centre.",
  "outside-polygon": "The sides touch a circle round the centre, so the diameter is the size across the flats (a nut's spanner size). You can type the diameter and the angle too. Its sides are equal as drawn; dragging or sizing one can change the others. Escape drops the centre.",
  slot: "It makes two straight sides and two round ends, with its centre line as a construction line. You can type the centres' distance and angle, then the width. A level or upright slot stays a slot when you size or drag it; a tilted one may not. Escape drops the clicks.",
  "overall-slot": "The round ends reach the two points you clicked. You can type the overall length and angle, then the width. A level or upright slot stays a slot when you size or drag it; a tilted one may not. Escape drops the clicks.",
  point: "Use it for a hole's centre to measure and size from, or a place to snap to. Select picks it to delete it.",
  project: "Bodies made before this sketch can be used; a face brings in all its edges. The lines follow the body when it changes; they can be snapped to and extruded, but not moved.",
};

export interface SketchPanel {
  /**
   * The prompt: the offered planes as buttons too (the view's planes are the
   * same choice), and Cancel. `constructs` (59a3) are the construction planes
   * offered, each a button after the origin's: on a phone one may be off
   * screen, so the panel is the way to it that always works.
   */
  showPick(constructs?: readonly { item: string; label: string }[], again?: string): void;
  /** While a new face is picked for a sketch: whether one is (its OK on). */
  showPicked(picked: boolean): void;
  /** The sketch being edited, its grid as typed, whether points snap to it, the tool in use, and whether they snap to corners and edges. */
  showEditing(name: string, grid: string, gridSnap: boolean, tool: ToolKind, shapeSnap?: boolean): void;
  /** Brings the Snapping block into sight, its first tick ready for the keys. */
  showSnapping(): void;
  /** The tool in use: its help shown. */
  showTool(kind: ToolKind): void;
  /** What the sketch holds and whether it makes a closed outline, or why not. */
  showStatus(text: string): void;
  /** The button that goes to the outline's gap, named `label`; null when there is none to show. */
  showGap(label: string | null): void;
  /** A message under the panel's buttons (so it never moves them mid-click): a grid the kernel refused, or a point it could not place; while a plane is picked, why a face can't be sketched on. Empty hides it. Its lengths, written in mm, are said in the unit chosen in Settings (SL #519). */
  showError(message: string): void;
  /** Puts `grid` (millimetres as typed) back in the grid box, shown in the unit chosen: the last size taken, after a refused one. */
  showGrid(grid: string): void;
  hide(): void;
}

export function sketchPanel(slot: HTMLElement, on: SketchPanelEvents): SketchPanel {
  const document = slot.ownerDocument;
  const box = document.createElement("section");
  box.className = "tool-panel sketch";
  box.id = "sketch-panel"; // read by the e2e test
  box.setAttribute("aria-label", "Sketch");
  box.hidden = true;
  slot.prepend(box);
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: { id?: string; className?: string; textContent?: string } = {}): HTMLElementTagNameMap[K] => {
    const e = document.createElement(tag);
    if (props.id) e.id = props.id;
    if (props.className) e.className = props.className;
    if (props.textContent) e.textContent = props.textContent;
    return e;
  };
  const button = (text: string, id: string, click: () => void, extra = "") => {
    const b = el("button", { textContent: text, id });
    b.type = "button";
    if (extra) b.className = extra;
    b.addEventListener("click", click);
    return b;
  };
  let status: HTMLElement | null = null;
  let gridError: HTMLElement | null = null;
  let help: { line: HTMLElement; more: HTMLElement } | null = null;
  let gapButton: HTMLElement | null = null;
  let gridBox: SizeBox | null = null;
  /** The Grid size box, held here since the page holds its unit's follower only weakly. */
  let gridLength: LengthBox | null = null;
  let shapeTick: HTMLInputElement | null = null;
  const showTool = (kind: ToolKind) => {
    if (!help) return;
    help.line.textContent = TOOL_HELP[kind];
    help.more.textContent = TOOL_MORE[kind];
  };
  return {
    showPick(constructs = [], again) {
      const planes = el("div", { className: "sketch-planes" });
      planes.dataset.tabFirst = ""; // the next Tab goes here (key-focus.ts)
      planes.setAttribute("role", "group");
      planes.setAttribute("aria-label", "Planes");
      for (const p of ORIGIN_PLANES) planes.append(button(p.label, `sketch-plane-${p.id}`, () => on.pickPlane(p.id)));
      for (const c of constructs) planes.append(button(c.label, `sketch-plane-construct-${c.item}`, () => on.pickConstruct(c.item)));
      // Why a face picked in the view can't be sketched on (26d: a curved one, Q5).
      const refused = el("p", { id: "sketch-pick-error", className: "bad" });
      refused.hidden = true;
      refused.setAttribute("role", "alert");
      const buttons = el("div", { className: "tool-buttons" });
      if (again !== undefined) buttons.append(Object.assign(button("OK", "new-face-ok", () => on.placed(), "tool-ok"), { disabled: true }));
      buttons.append(button("Cancel", "sketch-cancel", () => on.cancel(), "tool-cancel"));
      box.replaceChildren(
        el("h2", { textContent: again === undefined ? "Create sketch" : `New face for ${again}` }),
        el("p", { className: "tool-next", id: "sketch-prompt", textContent: again === undefined ? "Click a plane or a flat face in the view, or pick a plane here." : `Click the flat face or plane ${again} should go on, or pick a plane here.` }),
        planes,
        refused,
        buttons,
      );
      status = help = gridBox = gridLength = shapeTick = null;
      gridError = refused;
      box.hidden = false;
    },
    showPicked(picked) {
      const ok = box.querySelector<HTMLButtonElement>("#new-face-ok");
      if (ok !== null) ok.disabled = !picked;
    },
    showTool,
    showEditing(name, grid, gridSnap, tool, shapeSnap = true) {
      const details = (className: string, summary: string, id: string, text = "") => {
        const words = el("p", { className: "tool-note", id, textContent: text });
        const d = el("details", { className });
        d.append(el("summary", { textContent: summary }), words);
        return { d, words };
      };
      const more = details("sketch-more", "More about this tool", "sketch-help-more");
      const line = el("p", { id: "sketch-help", className: "tool-next" });
      help = { line, more: more.words };
      showTool(tool);
      const tick = (id: string, on: boolean, words: string, heard: (on: boolean) => void) => {
        const input = el("input", { id });
        const row = tickRow(document, "", input, words);
        input.checked = on;
        input.addEventListener("change", () => heard(input.checked));
        return { input, row };
      };
      const shapes = tick("sketch-shape-snap", shapeSnap, "To corners and edges", on.shapeSnap);
      shapeTick = shapes.input;
      const toGrid = tick("sketch-grid-snap", gridSnap, "To the grid", on.gridSnap);
      gridLength = lengthBox(document, "sketch-grid");
      const { field } = gridLength;
      field.value = grid;
      field.addEventListener("change", () => on.grid(field.value));
      gridBox = field;
      const snapping = el("div", { className: "sketch-snapping", id: "sketch-snapping" });
      snapping.setAttribute("role", "group");
      snapping.setAttribute("aria-label", "Snapping");
      snapping.append(el("h3", { textContent: "Snapping" }), shapes.row, toGrid.row, toolRow(document, "", "Grid size", [gridLength.input, gridLength.unit]), details("sketch-more sketch-snap-more", "How points snap", "sketch-snap-help", SNAP_HELP).d);
      status = el("p", { id: "sketch-status", className: "tool-note" });
      status.setAttribute("role", "status"); // read out as it changes
      gapButton = button("", "sketch-gap", () => on.gap());
      gapButton.title = GAP_TITLE;
      gapButton.hidden = true;
      gridError = el("p", { id: "sketch-grid-error", className: "bad" });
      gridError.setAttribute("role", "alert");
      gridError.hidden = true;
      const buttons = el("div", { className: "sketch-buttons" });
      // Extrude only: Finish Sketch is the toolbar's (and the phone's floating button), so it isn't offered twice (clutter audit 2026-12-11).
      buttons.append(button("Extrude", "sketch-extrude", () => on.extrude()));
      box.replaceChildren(
        el("h2", { id: "sketch-name", textContent: name }),
        line,
        more.d,
        snapping,
        status,
        gapButton,
        buttons,
        // Under the buttons, not above them: a bad grid size is judged when the box loses focus, which is the press on
        // Extrude or Finish sketch, and a message appearing above them pushed the button down before the release, so the
        // click was lost (the Firefox bug pinned in e2e/sketch-tool.mjs since TC4; every engine when a letter was typed).
        gridError,
      );
      box.hidden = false;
    },
    showSnapping() {
      box.querySelector("#sketch-snapping")?.scrollIntoView?.({ block: "start" });
      shapeTick?.focus({ preventScroll: true });
    },
    showGrid(grid) {
      if (gridBox) gridBox.value = grid;
    },
    showStatus(text) {
      if (status) status.textContent = text;
    },
    showGap(label) {
      if (!gapButton) return;
      gapButton.textContent = label ?? "";
      gapButton.hidden = label === null;
    },
    showError(message) {
      if (!gridError) return;
      gridError.textContent = wordsInUnit(message, currentUnit(document));
      gridError.hidden = message === "";
    },
    hide() {
      // Emptied while still drawn, then hidden: a button under the pointer taken out of a panel already hidden leaves Chromium
      // holding the panel as hovered, and then in memory once a new design replaces it (e2e/closed-panels.mjs).
      box.replaceChildren();
      box.hidden = true;
      status = gridError = help = gridBox = gapButton = gridLength = shapeTick = null;
    },
  };
}
