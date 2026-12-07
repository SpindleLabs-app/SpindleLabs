import assert from "node:assert/strict";
import { test } from "node:test";
import { changeIn, fromCelsius, readTemperatureUnit, temperatureSign, TEMPERATURE_UNITS, toCelsius } from "../src/model/temperature.ts";

// TestLab H5c2: °C or °F. Every expected value below is worked out by hand from the definition F = C × 9/5 + 32.

test("hand-worked: the fixed points of water and the one temperature both scales share", () => {
  // Water boils at 100 °C: 100 × 9/5 = 180, + 32 = 212 °F. Freezes at 0 °C: 0 × 9/5 = 0, + 32 = 32 °F.
  assert.equal(fromCelsius(100, "F"), 212);
  assert.equal(fromCelsius(0, "F"), 32);
  assert.equal(toCelsius(212, "F"), 100);
  assert.equal(toCelsius(32, "F"), 0);
  // −40 is the same on both: (−40 − 32) × 5/9 = −72 × 5/9 = −40.
  assert.equal(toCelsius(-40, "F"), -40);
  assert.equal(fromCelsius(-40, "F"), -40);
  // Absolute zero, −273.15 °C: −273.15 × 9/5 = −491.67, + 32 = −459.67 °F, and back to the very same −273.15.
  assert.equal(fromCelsius(-273.15, "F"), -459.67);
  assert.equal(toCelsius(-459.67, "F"), -273.15);
  // A body at 37 °C: 37 × 9/5 = 66.6, + 32 = 98.6 °F (not 98.60000000000001), and 98.6 °F back is exactly 37.
  assert.equal(fromCelsius(37, "F"), 98.6);
  assert.equal(toCelsius(98.6, "F"), 37);
  // 10,000 °C, TestLab's top: 10,000 × 9/5 = 18,000, + 32 = 18,032 °F.
  assert.equal(fromCelsius(10_000, "F"), 18_032);
  assert.equal(toCelsius(18_032, "F"), 10_000);
});

test("Celsius is left exactly as it is, both ways", () => {
  for (const c of [0, -273.15, 0.1 + 0.2, 1e-9, 12345.678901234567]) {
    assert.equal(toCelsius(c, "C"), c);
    assert.equal(fromCelsius(c, "C"), c);
  }
});

test("a temperature change converts by 9/5 alone, never + 32", () => {
  // A 10 K span is 18 °F of span (10 × 9/5), not 50 (which would be the temperature 10 °C).
  assert.equal(changeIn(10, "F"), 18);
  assert.equal(changeIn(0, "F"), 0);
  assert.equal(changeIn(100, "F"), 180);
  assert.equal(changeIn(-5, "F"), -9);
  assert.equal(changeIn(10, "C"), 10);
  // The difference of two converted temperatures is the converted change: 80 °C − 20 °C = 60 K = 108 °F = 176 − 68.
  assert.equal(fromCelsius(80, "F") - fromCelsius(20, "F"), changeIn(60, "F"));
});

test("seeded: any temperature typed in °F comes back as typed, to 12 figures", () => {
  assert.equal(fromCelsius(toCelsius(8793.26, "F"), "F"), 8793.26, "the value that found the stored rounding");
  let seed = 0x5c2;
  const next = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 2 ** 32);
  for (let i = 0; i < 20_000; i++) {
    // A typed value has at most a few decimals: −459.67 to 18,032 °F, to 0.01.
    const typed = Math.round((-459.67 + next() * 18_491.67) * 100) / 100;
    const c = toCelsius(typed, "F");
    assert.equal(fromCelsius(c, "F"), typed, `typed ${typed} °F, stored ${c} °C`);
    // And the stored °C is the exact sum, unrounded (rounding it to 12 figures lost 8,793.26 °F).
    assert.equal(c, ((typed - 32) * 5) / 9, `${typed}`);
  }
});

test("only \"F\" reads as Fahrenheit; the signs", () => {
  assert.deepEqual(TEMPERATURE_UNITS, ["C", "F"]);
  for (const [x, u] of [["F", "F"], ["C", "C"], ["f", "C"], [undefined, "C"], [32, "C"], ["°F", "C"]] as const) assert.equal(readTemperatureUnit(x), u, String(x));
  assert.equal(temperatureSign("C"), "°C");
  assert.equal(temperatureSign("F"), "°F");
});

test("not a number stays not a number (a box left empty is refused by its caller)", () => {
  assert.ok(Number.isNaN(toCelsius(NaN, "F")));
  assert.equal(toCelsius(Infinity, "F"), Infinity);
});
