// Temperatures (TestLab H5c2): every temperature is kept in degrees Celsius (a project, a test file, the kernel); °C
// or °F only changes what is shown and typed, a person's Settings choice like mm or inches (units.ts). This file is
// the one place that converts, so no screen does its own sums.
//
// Fahrenheit by definition: F = C × 9/5 + 32 (water freezes at 32 °F and boils at 212 °F at sea level, 180 °F apart
// where Celsius has 100). A temperature CHANGE (a span, how far an answer strays) converts with × 9/5 alone: the +32
// moves the zero, and a difference has no zero to move (10 K is 18 °F, never 50 °F).

export type TemperatureUnit = "C" | "F";
export const TEMPERATURE_UNITS: readonly TemperatureUnit[] = ["C", "F"];

/** A stored value as a temperature unit: Celsius unless it is exactly "F". */
export const readTemperatureUnit = (x: unknown): TemperatureUnit => (x === "F" ? "F" : "C");

/** The unit's sign after a number: "°C" or "°F". */
export const temperatureSign = (unit: TemperatureUnit): string => (unit === "F" ? "°F" : "°C");

/**
 * A shown value rounded to 12 significant figures, as units.ts rounds a converted length, so a value typed in °F and kept
 * in °C shows again as typed (37 °C shows as 98.6, not 98.60000000000001). Only what is shown is rounded: a stored °C
 * keeps every digit of (F − 32) × 5 / 9 (rounding it too lost 8,793.26 °F, which came back 8,793.26000001; the seeded
 * test found it), and that order of sums lands a limit typed exactly on the very number it means (−459.67 °F is
 * −273.15 °C, 18,032 °F is 10,000 °C; the test checks both). 12 figures is a billionth of a degree on 10,000 °C.
 */
const twelve = (x: number): number => (Number.isFinite(x) ? Number(x.toPrecision(12)) : x);

/** A temperature typed or shown in `unit`, in °C. */
export const toCelsius = (value: number, unit: TemperatureUnit): number => (unit === "F" ? ((value - 32) * 5) / 9 : value);

/** A temperature in °C, in `unit`. */
export const fromCelsius = (celsius: number, unit: TemperatureUnit): number => (unit === "F" ? twelve((celsius * 9) / 5 + 32) : celsius);

/** A temperature change (a span, a stray, kelvin) in `unit`'s degrees: × 9/5 for Fahrenheit, never + 32. */
export const changeIn = (kelvin: number, unit: TemperatureUnit): number => (unit === "F" ? twelve((kelvin * 9) / 5) : kelvin);
