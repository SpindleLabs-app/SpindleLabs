// H5c2: temperatures in °C or °F, a Settings choice. Every expected value is worked out by hand from F = C × 9/5 + 32
// (a change: × 9/5 alone). The page in a DOM: test/heat-page.test.ts ("°F (H5c2)"); the browser: apps/fission/e2e/testlab-heat.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ABSOLUTE_ZERO, coolerWords, heldWords, MAX_TEMPERATURE, setCooler, setHeldTemperature, temperatureRefusal, type Cooler, type HeatStudy, type HeldAt } from "../src/heat-study.ts";
import { quotedInUnit, setTemperatureWords, temperatureBoxValue, temperatureWords } from "../src/temperatures.ts";
import { changeWords, strayWords } from "../src/heat-check.ts";
import { heatLimitWords, outsideWords, type StrayFacts } from "../src/heat-results.ts";
import { readingWords } from "../src/probe.ts";
import { SUGGESTS } from "./shape-words.ts";
import { fromCelsius, toCelsius } from "@fission/core";

test("by hand: temperatures set and worked out, in °C and °F", () => {
  // 80 °C: 80 × 9/5 = 144, + 32 = 176 °F. −40 is −40 on both. 37 °C: 66.6 + 32 = 98.6 °F.
  assert.equal(setTemperatureWords(80, "C"), "80 °C");
  assert.equal(setTemperatureWords(80, "F"), "176 °F");
  assert.equal(setTemperatureWords(-40, "F"), "−40 °F");
  assert.equal(setTemperatureWords(37, "F"), "98.6 °F");
  assert.equal(setTemperatureWords(ABSOLUTE_ZERO, "F"), "−459.67 °F");
  assert.equal(setTemperatureWords(MAX_TEMPERATURE, "F"), "18,032 °F");
  assert.equal(setTemperatureWords(MAX_TEMPERATURE), "10,000 °C");
  // Worked out, to a tenth: 57.5 °C is 103.5 + 32 = 135.5 °F; 80.44 °C is 144.792 + 32 = 176.792, so 176.8 °F;
  // −17.8 °C is −32.04 + 32 = −0.04 °F, a tenth shows 0 (never "−0").
  assert.equal(temperatureWords(57.5, "F"), "135.5 °F");
  assert.equal(temperatureWords(80.44, "F"), "176.8 °F");
  assert.equal(temperatureWords(80.44), "80.4 °C");
  assert.equal(temperatureWords(-17.8, "F"), "0 °F");
  assert.equal(temperatureWords(1200, "C"), "1,200 °C");
  assert.equal(readingWords("heat", 57.5, "F"), "135.5 °F");
  assert.equal(readingWords("stress", 41.2, "F"), "41.2 MPa", "a stress reading has no temperature unit");
  // The box: 12 figures, a typed value back as typed.
  assert.equal(temperatureBoxValue(37, "F"), "98.6");
  assert.equal(temperatureBoxValue(100, "F"), "212");
  assert.equal(temperatureBoxValue(toCelsius(-459.67, "F"), "F"), "-459.67");
  assert.equal(temperatureBoxValue(36.6, "C"), "36.6");
});

test("by hand: a group's words in °F", () => {
  const g: HeldAt = { id: "held-1", faces: [], temperature: 100 };
  assert.equal(heldWords(g, "F"), "Held at 212 °F, no face picked yet");
  assert.equal(heldWords(g), "Held at 100 °C, no face picked yet");
  const c: Cooler = { id: "cooler-2", faces: [], temperature: 4, fluid: "still-air" };
  // A fridge's 4 °C: 7.2 + 32 = 39.2 °F.
  assert.equal(coolerWords(c, undefined, "F"), "Still air at 39.2 °F (5 W/(m²·K)), no face picked yet");
});

test("a change converts by 9/5 alone: a 10 K span is 18 °F of span, never 50", () => {
  // Normal 20, Fine 30: 10 K = 18 °F, a share of the 50 K (90 °F) span that is the same in both units, 20%.
  assert.equal(changeWords(20, 30, 0.2, 50, "F"), "18 °F, 20% of the 90 °F span");
  assert.equal(changeWords(20, 30, 0.2, 50, "C"), "10 °C, 20% of the 50 °C span");
  assert.equal(changeWords(20, 20, 0, 50, "F"), "no change");
  assert.equal(changeWords(20, 20.0000001, 2e-9, 50, "F"), "less than a millionth of the 90 °F span");
  // The stray: Normal 2 K and Fine 1 K past the temperatures set, on a 50 K span: 3.6 °F and 1.8 °F, 2% of 90 °F.
  const run = (outside: number) => ({ hottest: 0, coldest: 0, moved: 0, outside, points: 0, size: 1 });
  const words = strayWords({ normal: run(2), fine: run(1), span: 50, strayOk: true }, "F")!;
  assert.match(words, /^Both answers go past the temperatures you set, which the real part can't do: Normal by 3\.6 °F, Fine by 1\.8 °F \(2% of the 90 °F span\), less than Normal\./);
  assert.ok(!words.includes("°C"));
  const r = { answer: { outside: 10, size: 1 }, test: { conductivity: 0.2 }, setUp: { mesh: "fine" } } as unknown as StrayFacts;
  assert.match(outsideWords(r, "F")!, /^Check this one: somewhere the answer goes 18 °F past the temperatures you set/);
  assert.match(outsideWords(r)!, /goes 10 °C past/);
});

test("by hand: the material's limits beside a hot answer in °F", () => {
  // PLA softens at 57 °C (102.6 + 32 = 134.6 °F) and melts at 160 °C (288 + 32 = 320 °F); the hottest 200 °C is 392 °F.
  const words = heatLimitWords({ hottest: 200 }, "PLA", { softens: 57, melts: 160 } as never, "F")!;
  assert.match(words, /^Far too hot for PLA: the hottest place, 392 °F, is past where PLA melts \(320 °F\), and it starts to soften at 134\.6 °F\./);
  assert.ok(!SUGGESTS.test(words));
});

test("boundaries in °F: absolute zero and the top, at 0.9× (taken) and 1.1× (refused), and exactly at each", () => {
  const minF = fromCelsius(ABSOLUTE_ZERO, "F"); // −459.67
  const maxF = fromCelsius(MAX_TEMPERATURE, "F"); // 18,032
  assert.equal(minF, -459.67);
  assert.equal(maxF, 18_032);
  const refused = (typedF: number) => temperatureRefusal(toCelsius(typedF, "F"), "F");
  // 0.9 × −459.67 = −413.703 °F, warmer than absolute zero: taken. 1.1 × = −505.637 °F: refused, said in °F.
  assert.equal(refused(0.9 * minF), null);
  assert.equal(refused(1.1 * minF), "Nothing is colder than absolute zero, −459.67 °F.");
  // 0.9 × 18,032 = 16,228.8 °F: taken. 1.1 × = 19,835.2 °F: refused, in °F.
  assert.equal(refused(0.9 * maxF), null);
  assert.equal(refused(1.1 * maxF), "A temperature can be at most 18,032 °F: nothing stays solid that hot.");
  // Exactly at each, typed: taken; a hundredth past: refused.
  assert.equal(refused(-459.67), null);
  assert.notEqual(refused(-459.68), null);
  assert.equal(refused(18_032), null);
  assert.notEqual(refused(18_032.01), null);
  // In °C as before.
  assert.equal(temperatureRefusal(-274), "Nothing is colder than absolute zero, −273.15 °C.");
  assert.equal(temperatureRefusal(10_001), "A temperature can be at most 10,000 °C: nothing stays solid that hot.");
  assert.equal(temperatureRefusal(NaN, "F"), "Type the temperature as a number.");
});

test("the edits keep °C and refuse in the unit typed", () => {
  const s = { kind: "heat", held: [{ id: "h", faces: [], temperature: 20 }], heated: [], cooled: [{ id: "c", faces: [], temperature: 20, fluid: "still-air" }] } as unknown as HeatStudy;
  const held = setHeldTemperature(s, "h", toCelsius(212, "F"), "F");
  assert.ok("study" in held);
  assert.equal(held.study.held[0].temperature, 100);
  assert.deepEqual(setHeldTemperature(s, "h", toCelsius(-500, "F"), "F"), { refused: "Nothing is colder than absolute zero, −459.67 °F." });
  assert.deepEqual(setCooler(s, "c", { temperature: toCelsius(20_000, "F") }, "F"), { refused: "A temperature can be at most 18,032 °F: nothing stays solid that hot." });
  const cooled = setCooler(s, "c", { temperature: toCelsius(98.6, "F") }, "F");
  assert.ok("study" in cooled);
  assert.equal(cooled.study.cooled[0].temperature, 37);
});

test("a source's words keep their °C and gain the °F after each figure; a rate is left alone; °C leaves them as written", () => {
  // 5 °C: 9 + 32 = 41 °F. 20 to 24 °C: 68 to 75.2 °F. 22.12 °C: 39.816 + 32 = 71.816, to a hundredth 71.82 °F.
  assert.equal(quotedInUnit("Fridges are kept at 5 °C or colder", "F"), "Fridges are kept at 5 °C (41 °F) or colder");
  assert.equal(quotedInUnit("about 20 to 24 °C; warmer", "F"), "about 20 to 24 °C (68 to 75.2 °F); warmer");
  assert.equal(quotedInUnit("PLA 0.182 W/(m·K) at 22.12 °C (0.202 at 49.84 °C)", "F"), "PLA 0.182 W/(m·K) at 22.12 °C (71.82 °F) (0.202 at 49.84 °C (121.71 °F))");
  assert.equal(quotedInUnit("Melting onset (solidus) 1420 °C", "F"), "Melting onset (solidus) 1420 °C (2,588 °F)");
  assert.equal(quotedInUnit("Melting temperature 160 °C, DSC at 10 °C/min", "F"), "Melting temperature 160 °C (320 °F), DSC at 10 °C/min");
  assert.equal(quotedInUnit("below −10 °C", "F"), "below −10 °C (14 °F)");
  assert.equal(quotedInUnit("Fridges are kept at 5 °C or colder", "C"), "Fridges are kept at 5 °C or colder");
});

test("the new words suggest no change of shape", () => {
  for (const w of [setTemperatureWords(80, "F"), temperatureRefusal(-1000, "F")!, temperatureRefusal(1e6, "F")!, changeWords(1, 2, 0.1, 10, "F"), "Temperatures", "Celsius (°C)", "Fahrenheit (°F)"])
    assert.ok(!SUGGESTS.test(w), w);
});
