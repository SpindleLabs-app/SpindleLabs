// The honesty rules shared by the public texts that describe the app to search
// engines and AI tools (public/llms.txt, the home page's meta tags): words for
// tools the public app hasn't released, prices, and other companies' product
// names (packages/CLAUDE.md). Used by llms-txt.test.mjs and meta-tags.test.mjs.

/** Tools that are not built yet: named only where a text says they are not built. (Combine and Chamfer moved to
 * PREVIEW_SWITCHES on 2026-12-11, Ben: name previews as previews, never hide them.) Curved booleans may also be named
 * anywhere as "curved booleans under development" (Ben, 2026-12-12: say just that, not their unfinished rates). */
export const UNRELEASED = [/\bSTEP\b/, /fillet/i, /revolve/i, /curved boolean(?!s?,? (which are )?under development)/i];

/** Any price or plan wording. */
export const PRICE = /\$|US\$|A\$|per month|a month|\/mo\b|subscription/i;

/** Other companies' products: never named in our public descriptions. */
export const OTHER_PRODUCTS = /Fusion|Tinkercad|Onshape|SolidWorks|Shapr|FreeCAD|Bambu|Prusa|Orca|Cura|LightBurn|Inkscape|Photoshop|Illustrator|KiCad|Blender|ChatGPT|OpenAI|Claude|Gemini/i;

/**
 * The tools that are built and in preview (Ben, 2026-12-11: public text never undersells, and never calls a preview
 * released): each with the switch file that keeps it off for everyone, which exists while it is unreleased. Every
 * public summary (llms.txt, the README) names each of them as a preview; one whose switch is gone has been released
 * and must move to what works today. The MCP server has no switch: it is a beta while its name says so.
 */
export const PREVIEW_SWITCHES = {
  Combine: "workspaces/design/src/combine-flag.ts",
  Pattern: "workspaces/design/src/pattern-flag.ts",
  Shell: "workspaces/design/src/shell-flag.ts",
  Chamfer: "workspaces/design/src/chamfer-flag.ts",
  "construction planes": "workspaces/design/src/construct-flag.ts",
  TestLab: "workspaces/simulate/src/flag.ts",
  LaserLab: "workspaces/laser/src/flag.ts",
  "MCP server": { file: "packages/mcp/src/info.ts", holds: "spindlelabs-beta" },
};

/**
 * Extrude's join, cut and intersect sit behind Combine's switch (extrude-panel.ts: the Operation row shows with
 * `?combine`), so while that is off for everyone a text may name them only as a preview or in the tour (the home page,
 * README, llms.txt and the guide all said they worked today, 22 Dec 2026). The sentences of `text` that don't.
 */
export function extrudeClaims(text, read) {
  if (!stillPreview(PREVIEW_SWITCHES.Combine, read)) return [];
  return text.split(/[.;\n<>]/).filter((s) => /\bExtrude\b/i.test(s) && /\b(add|join|cut|intersect)(s|ting|ing)?\b/i.test(s) && !/preview|guided tour/i.test(s)).map((s) => s.trim());
}

/** Whether a preview's switch still holds it back, read through `read(path)` (null when there is no such file). */
export function stillPreview(entry, read) {
  const file = typeof entry === "string" ? entry : entry.file;
  const text = read(file);
  return text !== null && (typeof entry === "string" || text.includes(entry.holds));
}

/**
 * Live design with other people (behind `?live`, for testers only) is never named in any public description (Ben,
 * 2026-12-12: "ignore live collab"): not as a feature, a preview or a plan. Checked by unnamed-features.test.mjs.
 */
export const LIVE_COLLAB = /collaborat|\bco-?edit|multiplayer|real[- ]time (editing|together|design)|\blive (design|session|editing|cursor|pointer)|(design|edit|work)(ing)? together|same design at once|\bpresence\b/i;
