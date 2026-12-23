// Design's keys (X7b), in the one shortcut table (@fission/core shortcuts.ts).
// The shell runs them while Design is on screen; Design never listens to the
// keyboard itself.
import type { Selected, ShortcutSpec } from "@fission/core";

export const DESIGN_SHORTCUTS: readonly ShortcutSpec[] = [
  // Also in a size field: Escape there has nothing else to do.
  { id: "clear-selection", keys: "Escape", label: "Clear the selection", inText: true },
  // UX1b: OK in the Extrude panel when the focus is elsewhere (on the view, after dragging the arrow); in its distance box Enter is the box's own.
  { id: "extrude-ok", keys: "Enter", label: "OK in the Extrude, Move or Rotate panel" },
  // Step 35e2b: Move (Fusion's key), outside a sketch; in a sketch the key does what it would.
  { id: "move-tool", keys: "M", label: "Move bodies (outside a sketch)" },
  // Ben, 2026-10-29: Rotate is its own tool; R is the sketch's Rectangle, so Shift+R.
  { id: "rotate-tool", keys: "Shift+R", label: "Rotate bodies (outside a sketch)" },
  // Ben's keys (10-29), Fusion's: E is Extrude (in a sketch too: it leaves the sketch, as the button does); S is the command search box.
  { id: "extrude-tool", keys: "E", label: "Extrude" },
  { id: "command-search", keys: "S", label: "Search the commands by name (outside a sketch)" },
  // Copy (the keys or the browser's Edit menu) with one profile selected.
  { id: "copy-svg", keys: "Mod+C", label: "Copy the selected profile as SVG, or the selected bodies" },
  // Missing basics (Fusion's key): a Duplicate of each selected body, outside a sketch.
  { id: "duplicate-bodies", keys: "Mod+D", label: "Duplicate the selected bodies" },
  // Ben, 2026-12-10 (91 bodies in the robot arm): every body the Bodies list can select, outside a sketch (select-all.ts).
  { id: "select-all-bodies", keys: "Mod+A", label: "Select all bodies (outside a sketch)" },
  // While a sketch is edited (steps 22a, 22c, 23b, 23c); outside a sketch the key does what it would.
  { id: "sketch-line", keys: "L", label: "Line tool (in a sketch)" },
  { id: "sketch-rectangle", keys: "R", label: "Rectangle tool (in a sketch)" },
  { id: "sketch-circle", keys: "C", label: "Circle tool (in a sketch)" },
  { id: "sketch-arc", keys: "A", label: "3-point arc tool (in a sketch); in Extrude, Add to it" },
  // T is kept for Trim (Fusion's key, Ben 10-29), which comes with step 52; the tangent arc has no key until then (Fusion gives it none).
  // Step 27d: Project (Fusion's key).
  // Fusion's key; an expert's D did nothing (beginner runs, 22 Dec 2026). Mod+D outside a sketch is Duplicate.
  { id: "sketch-dimension", keys: "D", label: "Dimension tool (in a sketch)" },
  { id: "sketch-project", keys: "P", label: "Project tool (in a sketch); in Extrude, Separate piece" },
  // Missing basics (2026-11-04): in a sketch, the Select tool's picked lines, circles and arcs; otherwise the key does what it would.
  { id: "delete-selection", keys: "Delete", label: "Delete the selected sketch curves, body or timeline item" },
  { id: "delete-selection-back", keys: "Backspace", label: "Delete the selected sketch curves, body or timeline item" },
  // Step 47f (Fusion's key): the Select tool's picked curves become construction lines, or back; otherwise the key does what it would.
  { id: "sketch-construction", keys: "X", label: "Turn the selected sketch curves into construction lines, or back (in a sketch); in Extrude, Cut away" },
  // Sketch feel SF4: while a line or rectangle is part drawn, a digit, point or minus starts typing its size; otherwise the key does what it would.
  ...[..."0123456789.-"].map((k) => ({ id: `type-size-${k}`, keys: k, label: "Type a length or width (while drawing a line or rectangle)" })),
];

/** The character a typed-size shortcut starts the box with, or null for any other shortcut. */
export const typedSizeKey = (id: string): string | null => (/^type-size-[0-9.-]$/.test(id) ? id.slice(-1) : null);

/** The sketch tool a shortcut chooses, or null for any other shortcut. */
export function sketchToolKey(id: string): "line" | "rectangle" | "circle" | "arc" | "dimension" | "project" | null {
  const tools = { "sketch-line": "line", "sketch-rectangle": "rectangle", "sketch-circle": "circle", "sketch-arc": "arc", "sketch-dimension": "dimension", "sketch-project": "project" } as const;
  return Object.hasOwn(tools, id) ? tools[id as keyof typeof tools] : null;
}

/**
 * What Design does for shortcut `id` with `items` selected: "clear", "copy"
 * (Copy as SVG), or null to decline so the browser does what it would have
 * (copy with nothing, two things or a face selected copies as usual).
 */
export function designShortcut(id: string, items: readonly Selected[]): "clear" | "copy" | null {
  if (id === "clear-selection") return "clear";
  if (id === "copy-svg" && items.length === 1 && items[0].kind === "outline") return "copy";
  return null;
}
