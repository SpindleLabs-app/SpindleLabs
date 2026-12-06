// "How big is that?" (H5c): a load said as something everyday of about its size, from a short fixed table, each entry
// with where its number comes from. A force is said as a weight (something's mass under standard gravity, study.ts G),
// a pressure as the pressure under water or of the air. Words only: nothing here changes a load, and nothing names a
// change of shape (Ben's patent rule; test/shape-words.ts checks every word).

import { G, isPressure, kilopascals, newtons, type Load } from "./study.ts";

/** Something everyday by its mass (kg), with the words for it and its source. */
export interface Weighed {
  name: string;
  kg: number;
  source: string;
}

/** The weights, lightest first, each at most about 20 times the one before it so every force has a near one. */
export const WEIGHTS: readonly Weighed[] = [
  { name: "a sheet of printer paper", kg: 0.005, source: "An A4 sheet is 1/16 of a square metre (ISO 216); everyday printer paper is 80 g per square metre, so 5 g." },
  { name: "a 100 g bar of chocolate", kg: 0.1, source: "The mass printed on the wrapper." },
  { name: "a 1 litre bottle of water", kg: 1, source: "A litre of water is about 1 kg (0.998 kg at 20 °C)." },
  { name: "a 5 kg bag of flour", kg: 5, source: "The mass printed on the bag." },
  { name: "an adult standing (73 kg)", kg: 73, source: "The reference adult man of the International Commission on Radiological Protection, 73 kg (ICRP Publication 89, 2002)." },
  { name: "a small car (1 tonne)", kg: 1000, source: "A tonne is 1,000 kg; a small hatchback weighs about this much empty." },
];

/** A pressure everyday (kPa), the words for where it is and its source. */
export interface Pressed {
  where: string;
  kpa: number;
  source: string;
}

/** The pressures, smallest first. */
export const PRESSURES: readonly Pressed[] = [
  { where: "at the bottom of a 10 cm deep glass of water", kpa: 0.980665, source: "Water's pressure grows with depth: density × g × depth = 1,000 kg/m³ × 9.80665 m/s² × 0.1 m = 980.665 Pa." },
  { where: "1 m under water", kpa: 9.80665, source: "1,000 kg/m³ × 9.80665 m/s² × 1 m = 9,806.65 Pa." },
  { where: "of the air at sea level", kpa: 101.325, source: "One standard atmosphere is 101.325 kPa by definition." },
];

/** A share counts as "about" the thing itself from 0.8 to under 1.25 times it (a quarter either way on a ratio's scale). */
export const ABOUT_LOW = 0.8;
export const ABOUT_HIGH = 1.25;

const twoFigures = (x: number) => Number(x.toPrecision(2)).toLocaleString("en", { maximumSignificantDigits: 2 });

/** The nearest entry from below: the largest whose size the amount reaches ABOUT_LOW of, or null below them all; with the amount as a multiple of it. */
function nearest<T>(amount: number, items: readonly T[], size: (t: T) => number): { item: T; times: number } | null {
  let pick: T | null = null;
  for (const t of items) if (amount >= ABOUT_LOW * size(t)) pick = t;
  return pick === null ? null : { item: pick, times: amount / size(pick) };
}

/** A force (N) said as a weight: "About the weight of a 5 kg bag of flour.", "About 3.4 times the weight of …", "Less than the weight of …". */
export function forceSize(n: number): string {
  const got = nearest(n, WEIGHTS, (w) => w.kg * G);
  if (got === null) return `Less than the weight of ${WEIGHTS[0].name}.`;
  return got.times < ABOUT_HIGH ? `About the weight of ${got.item.name}.` : `About ${twoFigures(got.times)} times the weight of ${got.item.name}.`;
}

/** A pressure (kPa) said as one everyday: "About the pressure 1 m under water.", "About 10 times the pressure of the air at sea level.". */
export function pressureSize(kpa: number): string {
  const got = nearest(kpa, PRESSURES, (p) => p.kpa);
  if (got === null) return `Less than the pressure ${PRESSURES[0].where}.`;
  return got.times < ABOUT_HIGH ? `About the pressure ${got.item.where}.` : `About ${twoFigures(got.times)} times the pressure ${got.item.where}.`;
}

/** A load's "how big is that?" line, by its own unit's kind. */
export function howBigWords(load: Pick<Load, "amount" | "unit">): string {
  return isPressure(load.unit) ? pressureSize(kilopascals(load)!) : forceSize(newtons(load)!);
}

/** Where each comparison comes from, for the "Where these numbers come from" box. */
export function howBigSources(): string[] {
  return [...WEIGHTS.map((w) => `${w.name[0].toUpperCase()}${w.name.slice(1)}: ${w.source}`), ...PRESSURES.map((p) => `The pressure ${p.where}: ${p.source}`)];
}
