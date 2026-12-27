// The key over the coloured part: what the colours run from and to, what red means against what the material can take,
// what the two dots are, and that a spot can be read. A beginner looks at the picture before the panel, and red alone
// reads as danger on a part many times strong enough, so the words sit with the colours. Never a claim that the part is
// safe: it says what red is, and the strength the verdict used. Its overlays are left out of the view's own legend
// (`ownKey`), so each dot is explained once. On a phone with the sheet open only the scale and the dots stay, just above
// the sheet. Styles: styles/testlab-scale.css.

import { worstSeverity, type AnalysisOverlay, type TemperatureUnit } from "@fission/core";
import { figure, SCALE_GRADIENT } from "./run.ts";
import { redWords, type ColourBy, type Result } from "./results.ts";
import { temperatureWords } from "./temperatures.ts";
import type { HeatResult } from "./heat-results.ts";

/** The scale's words: its two ends, what red is, and how big the bend is drawn (null: nothing is bent). */
export interface ScaleWords {
  from: string;
  to: string;
  means: string;
  drawn: string | null;
}

/** How big the bend is drawn, short enough for the key; scaleWords (results.ts) says it in full. */
export function drawnWords(scale: number): string {
  if (scale === 1) return "The bend is drawn as big as it is.";
  return scale > 1 ? `The bend is drawn ${scale.toLocaleString("en")} times bigger than real.` : `The bend is drawn ${Math.round(1 / scale).toLocaleString("en")} times smaller than worked out.`;
}

/** The key's words for a strength result, coloured by stress or by bend. */
export function stressScaleWords(r: Result, by: ColourBy): ScaleWords {
  const drawn = drawnWords(r.scale);
  return by === "stress"
    ? { from: "0", to: `${figure(r.answer.maxVonMises)} MPa`, means: redWords(r), drawn }
    : { from: "0", to: `${figure(r.answer.maxDisplacement)} mm`, means: r.answer.maxDisplacement > 0 ? "Red moves the most, blue the least." : "Nothing in the part moves.", drawn };
}

/** The key's words for a heat result: red is this part's hottest spot, whatever its temperature. */
export function heatScaleWords(r: HeatResult, unit: TemperatureUnit): ScaleWords {
  const from = temperatureWords(r.answer.coldest, unit);
  const to = temperatureWords(r.answer.hottest, unit);
  return { from, to, means: from === to ? "The whole part is at one temperature." : "Red is only this part's hottest spot, blue its coldest.", drawn: null };
}

/** The key's element: the scale, the words, a line for each overlay drawn over the part, and (`read`) how to read a spot. */
export function viewScale(doc: Document, words: ScaleWords, overlays: readonly AnalysisOverlay[], read: string | null): HTMLElement {
  const el = (tag: string, cls: string, text?: string): HTMLElement => {
    const e = doc.createElement(tag);
    e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const box = el("section", "testlab-scale");
  box.setAttribute("aria-label", "What the colours mean");
  const row = el("div", "testlab-scale-row");
  const bar = el("span", "testlab-scale-bar");
  bar.style.background = SCALE_GRADIENT;
  row.append(el("span", "testlab-scale-from", words.from), bar, el("span", "testlab-scale-to", words.to));
  const list = el("ul", "testlab-scale-dots");
  for (const o of overlays) {
    const li = el("li", "testlab-scale-dot", o.label);
    li.dataset.severity = worstSeverity(o);
    if (o.detail) li.title = o.detail;
    list.append(li);
  }
  box.append(row, el("p", "testlab-scale-means", words.means), list);
  const notes = [...(words.drawn === null ? [] : [el("span", "testlab-scale-drawn", `${words.drawn} `)]), ...(read === null ? [] : [el("span", "testlab-scale-read", read)])];
  if (notes.length > 0) {
    const p = el("p", "testlab-scale-notes");
    p.append(...notes);
    box.append(p);
  }
  return box;
}
