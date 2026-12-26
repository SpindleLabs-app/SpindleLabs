// What the assistant can do, by workspace, and what it never does: the words
// in the assistant panel's "What it can do". Only what works today.

import type { WorkspaceId } from "@fission/core";

/**
 * What the assistant does today, by workspace, each line with the commands
 * it rests on. apps/fission/e2e/ai-today.test.mjs checks every op against
 * the commands the assistant is really given, so a line can't claim one it
 * isn't (public text must never undersell or overclaim).
 */
export const AI_TODAY: Partial<Record<WorkspaceId, { line: string; ops: string[] }[]>> = {
  design: [
    { line: 'Make ready-made shapes ("a cylinder 40 mm across, 10 mm tall") and change their sizes', ops: ["set_part"] },
    { line: "Start a sketch on a plane or a flat face, and draw circles, rectangles and lines to size", ops: ["create_sketch", "draw_circle", "draw_rectangle", "draw_line"] },
    { line: "Extrude a sketch into a solid, and rename steps", ops: ["extrude_sketch", "rename_item"] },
  ],
};

/** How it works on a design, and what it never does. */
export const AI_RULES: readonly string[] = [
  "It shows each change first. Nothing changes until you press Accept, and Undo takes it back in one step.",
  "It never starts or sends anything to a printer, laser or CNC machine.",
];
