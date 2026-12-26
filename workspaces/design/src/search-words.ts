// What people type in the Search box (S, or Search on the toolbar) when they
// don't know a tool's name: "hole", "cut", "bigger". Each entry lists the
// words that find a menu item and, where the name alone doesn't answer the
// search, what to do with it. Only tools the menus have now are helped: an
// item that isn't listed (or a tool still to come) gets none, so Search
// never promises more than the app does. Two answers that are no menu item
// (Text, Delete) are listed only when searched for.

import type { Command } from "@fission/ui";

type Also = NonNullable<Command["also"]>[number];

const COMBINING = "combine";
/** By menu item id. `needs`: said only while Combine is on, as Cut and Join are. */
const WORDS: Readonly<Record<string, readonly (Also & { needs?: typeof COMBINING })[]>> = {
  "create-menu-sketch": [
    { words: "hole holes drill", says: "For a hole: draw a circle inside your outline, then extrude the part around it." },
    { words: "draw line circle rectangle square arc shape 2d dimension" },
  ],
  "create-menu-extrude": [
    { words: "hole holes drill cut pocket slot remove", needs: COMBINING, says: "To cut: sketch the shape on a face of the body, then extrude it with Cut." },
    { words: "join add boss", needs: COMBINING, says: "To add on: sketch the shape on a face of the body, then extrude it with Join." },
    { words: "3d solid pull push height thicken raise" },
  ],
  "create-menu-pattern": [{ words: "repeat array grid row copies circular" }],
  "modify-menu-move": [{ words: "drag slide position place shift" }],
  "modify-menu-rotate": [{ words: "turn spin tilt angle flip" }],
  "modify-menu-scale": [{ words: "resize size bigger smaller larger shrink grow stretch" }],
  "modify-menu-duplicate": [{ words: "copy paste clone repeat another" }],
  "modify-menu-mirror": [{ words: "flip reflect symmetry symmetrical opposite" }],
  "modify-menu-combine": [
    { words: "join merge union add glue attach stick together", says: "Joins two bodies into one: choose Join." },
    { words: "cut subtract remove hole holes difference", says: "Cuts one body out of another: choose Cut." },
    { words: "intersect overlap" },
  ],
  "modify-menu-chamfer": [
    { words: "round rounded smooth fillet", says: "Cuts edges to a slope, not a curve." },
    { words: "bevel edge edges corner corners slope" },
  ],
  "modify-menu-shell": [{ words: "hollow empty inside walls thin box container" }],
  "coming-fillet": [{ words: "round rounded smooth edge edges corner corners curve radius" }],
  "coming-combine": [{ words: "join merge union cut subtract add glue intersect" }],
  "coming-chamfer": [{ words: "bevel edge edges corner corners slope" }],
  "coming-shell": [{ words: "hollow empty inside walls thin" }],
  "coming-hole": [{ words: "drill screw bolt" }],
  "coming-pattern": [{ words: "repeat array grid row copies circular" }],
  "coming-revolve": [{ words: "lathe spin turn round" }],
  "coming-section": [{ words: "inside slice cross" }],
  "insert-box": [{ words: "cube block square rectangle cuboid" }],
  "insert-cylinder": [{ words: "round tube pipe rod circle disc" }],
  "insert-sphere": [{ words: "round ball globe" }],
  "insert-plate": [{ words: "hole holes screw", says: "A flat plate with two round holes already in it." }],
  "inspect-menu-facts": [{ words: "weight volume mass size area information how big heavy" }],
  "inspect-menu-print-check": [{ words: "3d printer support supports overhang thin walls problems" }],
  "inspect-menu-measure": [{ words: "distance ruler length size how far angle" }],
  "inspect-menu-explode": [{ words: "apart separate parts assembly" }],
};

/** What `id`'s menu item is also found by, with Cut and Join offered only while Combine is on (`combining`). */
export const searchWords = (id: string, combining: boolean): Also[] =>
  (Object.hasOwn(WORDS, id) ? WORDS[id] : []).filter((w) => w.needs === undefined || combining).map(({ words, says }) => (says === undefined ? { words } : { words, says }));

/** Every id with words of its own (read by the test, which holds each to a real menu item). */
export const WORDED_IDS: readonly string[] = Object.keys(WORDS);

/** Answers for what no menu item does. */
export const SEARCH_ANSWERS: readonly Command[] = [
  { id: "answer-text", label: "Text", also: [{ words: "letters lettering writing words font engrave emboss name" }], off: "DesignLab has no text tool yet, so letters can't be put on a part.", onlySearched: true, run() {} },
  { id: "answer-delete", label: "Delete", also: [{ words: "remove erase clear get rid" }], off: "Click the body, sketch or timeline step you want gone, then press the Delete key or choose Delete from its menu.", onlySearched: true, run() {} },
];
