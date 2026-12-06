// The honesty rules shared by the public texts that describe the app to search
// engines and AI tools (public/llms.txt, the home page's meta tags): words for
// tools the public app hasn't released, prices, and other companies' product
// names (packages/CLAUDE.md). Used by llms-txt.test.mjs and meta-tags.test.mjs.

/** Tools that are not released yet: named only where a text says they are not built. */
export const UNRELEASED = [/\bSTEP\b/, /fillet/i, /chamfer/i, /\bCombine\b/, /revolve/i, /curved boolean/i];

/** Any price or plan wording. */
export const PRICE = /\$|US\$|A\$|per month|a month|\/mo\b|subscription/i;

/** Other companies' products: never named in our public descriptions. */
export const OTHER_PRODUCTS = /Fusion|Tinkercad|Onshape|SolidWorks|Shapr|FreeCAD|Bambu|Prusa|Orca|Cura|LightBurn|Inkscape|Photoshop|Illustrator|KiCad|Blender|ChatGPT|OpenAI|Claude|Gemini/i;
