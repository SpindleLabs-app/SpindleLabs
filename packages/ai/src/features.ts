// What the assistant does today and will do in each workspace (roadmap
// A7–A8). Shown on the assistant panel for the active workspace: AI_TODAY
// first ("Works today"), then AI_FEATURES ("Planned"). A workspace's AI
// features come after the workspace itself is real; Design's first.

import type { WorkspaceId } from "@fission/core";

/**
 * What the assistant does today, by workspace, each line with the commands
 * it rests on. apps/fission/e2e/ai-today.test.mjs checks every op against
 * the workspace's real command list, so a line can't claim a command that
 * isn't offered (public text must never undersell or overclaim).
 */
export const AI_TODAY: Partial<Record<WorkspaceId, { line: string; ops: string[] }[]>> = {
  design: [
    { line: 'Ready-made shapes to size in plain English ("a 40 mm cylinder, 10 mm tall"), and changing their sizes', ops: ["set_part"] },
    { line: "Starting a sketch on a plane or a flat face, and drawing circles, rectangles and lines to size", ops: ["create_sketch", "draw_circle", "draw_rectangle", "draw_line"] },
    { line: "Extruding a sketch into a body, and renaming steps", ops: ["extrude_sketch", "rename_item"] },
    { line: "Exporting STL", ops: ["export_stl"] },
  ],
};

export const AI_FEATURES: Record<WorkspaceId | "suite", string[]> = {
  design: [
    "Plain-English commands for holes and other features (\"add a 5 mm hole in the middle of the top face\")",
    "Editing any step's parameters",
    "Explaining why a feature failed",
    "Design review: printability and thin walls",
    "Generating parameter variants",
  ],
  render: ["Scene setup from a description", "Material suggestions", "Camera framing"],
  simulate: ["Loads and constraints in plain English", "Explaining results", "Suggesting design fixes", "Parameter sweeps"],
  manufacture: ["Suggesting strategies, tools and feeds and speeds, with reasons", "Explaining G-code", "Flagging risky moves", "Never runs a machine"],
  laser: ["Power and speed suggestions for a material", "Parametric finger-joint boxes", "Tracing photos"],
  slice: ["Diagnosing print failures from a description or photo", "Suggesting settings and orientation"],
  circuit: ["Datasheet and component questions", "Explaining design-rule errors", 'Drafting schematics, marked "AI draft — review required"'],
  vector: ["Tracing", "Cleaning up shapes", "Layout suggestions", "Optional image generation, only with your own API key"],
  image: ["Background removal", "Upscaling", "Smart selection", "Inpainting"],
  layout: ["Layout and alignment suggestions", "Resizing a design for another format", "Writing and shortening text"],
  video: ["Captions from speech, shown for checking before they are added", "Cutting long pauses, previewed first", "A first cut of a short video about a part, as a timeline you edit"],
  suite: [
    '"What breaks if I change this?" from the dependency graph',
    "Questions about the whole project: total filament, cost, parts",
    "Generating build instructions",
  ],
};
