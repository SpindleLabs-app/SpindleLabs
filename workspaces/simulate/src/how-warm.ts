// "How warm is that?" (H5c, left from H5c2): a temperature someone set said beside a few everyday ones from a short
// fixed table, each with where its number comes from, and the study's own material's softening and melting
// temperatures from the materials library. How-big's "about" rule for loads (0.8 to 1.25 times) means nothing here: a
// temperature scale's zero is arbitrary (twice 20 °C is not twice as hot), so a temperature is "about" one in the table
// when within ABOUT_KELVIN of it, a fixed band in kelvin, and otherwise said as between the two it lies between. Words
// only, in the Settings unit (temperatures.ts); nothing here changes a study, and nothing names a change of shape
// (Ben's patent rule; test/shape-words.ts checks every word).

import type { HeatLimits, TemperatureUnit } from "@fission/core";
import { quotedInUnit, setTemperatureWords } from "./temperatures.ts";

/** An everyday temperature (°C), the words for it and its source. */
export interface Warmth {
  name: string;
  celsius: number;
  source: string;
}

/** The everyday temperatures, coldest first. */
export const WARMTHS: readonly Warmth[] = [
  { name: "ice melting", celsius: 0, source: "Ice melts at 0 °C at one standard atmosphere (the ice point, 273.15 K)." },
  { name: "a comfortable room", celsius: 20, source: "A comfortable indoor room is about 20 to 24 °C." },
  { name: "the human body", celsius: 37, source: "37 °C is the figure usually given for normal body temperature (Wunderlich, 1868); healthy adults measured since average a little lower, about 36.6 °C." },
  { name: "water boiling at sea level", celsius: 100, source: "Water boils at 99.97 °C at one standard atmosphere, sea level (ITS-90), so 100 °C to the nearest degree; higher up it boils cooler." },
];

/** How near (kelvin, either way) a temperature must be to one in the table to be "about" it. */
export const ABOUT_KELVIN = 2;

/** The table for a study: the everyday temperatures and, when its material has known heat limits, where it softens and melts; coldest first. */
export function warmthsFor(material: { name: string; limits?: HeatLimits } | null): Warmth[] {
  const own: Warmth[] =
    material?.limits === undefined
      ? []
      : [
          { name: `where ${material.name} starts to soften`, celsius: material.limits.softens, source: `${material.limits.softensSource.says} (${material.limits.softensSource.document}).` },
          { name: `where ${material.name} melts`, celsius: material.limits.melts, source: `${material.limits.meltsSource.says} (${material.limits.meltsSource.document}).` },
        ];
  // Sorted by temperature, the everyday ones first where two are the same (a stable sort keeps the order given).
  return [...WARMTHS, ...own].sort((a, b) => a.celsius - b.celsius);
}

/**
 * A temperature (°C) said beside the table, in `unit`: "About the human body (37 °C).", "Between a comfortable room
 * (20 °C) and the human body (37 °C).", "Colder than ice melting (0 °C).", "Hotter than where PLA melts (160 °C).".
 * The nearest within ABOUT_KELVIN wins (the colder of two as near); a number that isn't one gets no words.
 */
export function warmthWords(celsius: number, unit: TemperatureUnit, material: { name: string; limits?: HeatLimits } | null): string | null {
  if (!Number.isFinite(celsius)) return null;
  const table = warmthsFor(material);
  const at = (w: Warmth) => `${w.name} (${setTemperatureWords(w.celsius, unit)})`;
  let near: Warmth | null = null;
  for (const w of table) if (Math.abs(celsius - w.celsius) <= ABOUT_KELVIN && (near === null || Math.abs(celsius - w.celsius) < Math.abs(celsius - near.celsius))) near = w;
  if (near !== null) return `About ${at(near)}.`;
  const above = table.find((w) => w.celsius > celsius);
  const below = [...table].reverse().find((w) => w.celsius < celsius);
  if (below === undefined) return `Colder than ${at(table[0])}.`;
  if (above === undefined) return `Hotter than ${at(table[table.length - 1])}.`;
  return `Between ${at(below)} and ${at(above)}.`;
}

/** Where each temperature in the table comes from, in `unit` (a source's °C figures with their °F after them). */
export function warmthSources(unit: TemperatureUnit, material: { name: string; limits?: HeatLimits } | null): string[] {
  return warmthsFor(material).map((w) => `${w.name[0].toUpperCase()}${w.name.slice(1)}: ${quotedInUnit(w.source, unit)}`);
}
