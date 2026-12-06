// Temperatures in words in the unit chosen in Settings (H5c2): °C or °F. Every temperature TestLab keeps, sends and
// gets back is °C (core temperature.ts converts); this is where TestLab's own words turn one into the shown unit.
// Three kinds: a temperature someone set (to six decimals, as typed), a temperature worked out (to a tenth of a
// degree), and a change (a span, a stray: × 9/5 in °F, never + 32). A source's own words are quoted as the source
// wrote them, in °C; in °F each °C figure gets its °F after it in brackets (`quotedInUnit`).

import { changeIn, fromCelsius, temperatureSign, type TemperatureUnit } from "@fission/core";

/** A number in words: up to six decimals, grouped ("1,000", "98.6"); never "−0". */
const sixDecimals = (x: number): string => (Object.is(x, -0) ? 0 : x).toLocaleString("en", { maximumFractionDigits: 6 }).replace("-", "−");

/** A temperature someone set, in words in `unit`, as typed: "80 °C", "176 °F", "−459.67 °F". */
export const setTemperatureWords = (celsius: number, unit: TemperatureUnit = "C"): string => `${sixDecimals(fromCelsius(celsius, unit))} ${temperatureSign(unit)}`;

/** The number a temperature box shows for `celsius` in `unit` (12 figures, so a typed 98.6 °F shows as 98.6). */
export const temperatureBoxValue = (celsius: number, unit: TemperatureUnit): string => String(fromCelsius(celsius, unit));

/** A temperature worked out, in words, to a tenth of a degree in `unit`: "80.4 °C", "−3 °C", "1,200 °C", "176.7 °F". */
export function temperatureWords(celsius: number, unit: TemperatureUnit = "C"): string {
  const t = fromCelsius(celsius, unit);
  const r = Math.round(t * 10) / 10;
  const shown = (Object.is(r, -0) ? 0 : r).toLocaleString("en", { maximumFractionDigits: 1 });
  return `${shown.replace("-", "−")} ${temperatureSign(unit)}`;
}

/** A temperature change (kelvin) in `unit`'s degrees, for `figure`-style words: 10 K is 18 in °F. */
export const changeOf = (kelvin: number, unit: TemperatureUnit = "C"): number => changeIn(kelvin, unit);

/** A figure of a °C value written in a source's or a note's words: "5", "22.12", "1420", "−3". */
const QUOTED = /(−|-)?(\d[\d,]*(?:\.\d+)?)( to (−|-)?(\d[\d,]*(?:\.\d+)?))? °C(?!\/)/g;

/**
 * Words written in °C (a source quoted, a library note) as shown in `unit`: unchanged in °C; in °F each "N °C" (or
 * "N to M °C") gets its °F after it in brackets, "5 °C (41 °F)", "20 to 24 °C (68 to 75.2 °F)", so a quote is never
 * changed and every figure can still be read in °F. A rate, "10 °C/min", is left as it is.
 */
export function quotedInUnit(text: string, unit: TemperatureUnit): string {
  if (unit === "C") return text;
  const read = (sign: string | undefined, digits: string) => (sign ? -1 : 1) * Number(digits.replaceAll(",", ""));
  const f = (c: number) => sixDecimals(Number(fromCelsius(c, "F").toFixed(2)));
  return text.replace(QUOTED, (all, s1: string | undefined, d1: string, range: string | undefined, s2: string | undefined, d2: string | undefined) =>
    range === undefined || d2 === undefined ? `${all} (${f(read(s1, d1))} °F)` : `${all} (${f(read(s1, d1))} to ${f(read(s2, d2))} °F)`,
  );
}
