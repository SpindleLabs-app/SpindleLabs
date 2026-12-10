// The Colour row of Properties' Body section (step 66b): the palette's
// swatches (body-colour.ts PALETTE) after Grey, the colour every body starts
// in, then Custom…, the browser's own colour picker for any other. A pick
// goes to `onPick` with the body it was made for, so a pick that lands as
// the selection changes still colours the body that was shown. Shown only
// while the Body section describes one body.

import { BODY_GREY, colourWords, PALETTE, readColour } from "./body-colour.ts";

/** What the row describes: the body by its id and name ("Body 3"), and its colour now (null: grey). */
export interface ColourShown {
  body: string;
  name: string;
  colour: string | null;
}

/**
 * A pick: the body, its new colour ("#rrggbb", or null for grey) and
 * whether it is one of a run (the custom picker dragged), which the
 * workspace records as one undo step.
 */
export type ColourPick = (body: string, colour: string | null, running: boolean) => void;

export interface ColourRow {
  /** Shows the row for one body, or hides it (null). */
  show(shown: ColourShown | null): void;
}

/** Where a colour goes, said under the swatches: STL, the format most prints use, has no colour at all. */
export const EXPORT_NOTE = "Saved with the design and in 3MF and OBJ files. STL files have no colour.";

/** The custom picker's words: what it is for, said in its tooltip and to a screen reader. */
export const CUSTOM_TITLE = "Custom colour: any colour, picked or typed";

/**
 * Fills `term` (the row's name) and `cell` (its value) of the Body list with
 * the swatches and returns the handle that shows them for a body.
 */
export function colourRow(term: HTMLElement, cell: HTMLElement, onPick: ColourPick): ColourRow {
  const doc = cell.ownerDocument;
  cell.classList.add("body-colour");
  cell.replaceChildren();
  const group = doc.createElement("div");
  group.className = "colour-swatches";
  group.setAttribute("role", "group");
  group.setAttribute("aria-label", "Body colour");
  let shown: ColourShown | null = null;
  const swatch = (name: string, hex: string | null) => {
    const b = doc.createElement("button");
    b.type = "button";
    b.className = "colour-swatch";
    b.dataset.colour = hex ?? "";
    b.style.background = hex ?? BODY_GREY;
    b.title = name;
    b.setAttribute("aria-label", name);
    b.addEventListener("click", () => {
      if (shown) onPick(shown.body, hex, false);
    });
    return b;
  };
  const swatches = [swatch("Grey (no colour)", null), ...PALETTE.map((p) => swatch(p.name, p.hex))];
  const custom = doc.createElement("label");
  custom.className = "colour-custom";
  custom.title = CUSTOM_TITLE;
  // A wheel of the palette's colours says "any colour" (set here: the style files hold no raw colour).
  custom.style.background = `conic-gradient(${[...PALETTE.slice(3, 10), PALETTE[3]].map((p) => p.hex).join(", ")})`;
  const picker = doc.createElement("input");
  picker.type = "color";
  picker.id = "body-colour-custom";
  picker.setAttribute("aria-label", CUSTOM_TITLE);
  custom.append(picker);
  // A drag across the picker is one run of picks (one undo step); the change at its end closes it.
  picker.addEventListener("input", () => {
    const hex = readColour(picker.value);
    if (shown && hex !== null) onPick(shown.body, hex, true);
  });
  picker.addEventListener("change", () => {
    const hex = readColour(picker.value);
    if (shown && hex !== null) onPick(shown.body, hex, false);
  });
  const words = doc.createElement("span");
  words.className = "colour-words";
  words.id = "body-colour-words"; // read by the e2e test
  const note = doc.createElement("span");
  note.className = "colour-note";
  note.textContent = EXPORT_NOTE;
  group.append(...swatches, custom);
  cell.append(group, words, note);
  const row = [term, cell];
  return {
    show(next) {
      shown = next;
      for (const el of row) el.hidden = next === null;
      if (next === null) return;
      for (const b of swatches) b.setAttribute("aria-pressed", String((b.dataset.colour || null) === next.colour));
      const own = next.colour !== null && !PALETTE.some((p) => p.hex === next.colour);
      custom.toggleAttribute("data-picked", own);
      picker.value = next.colour ?? BODY_GREY;
      words.textContent = colourWords(next.colour);
      cell.dataset.colour = next.colour ?? ""; // read by the e2e test
    },
  };
}
