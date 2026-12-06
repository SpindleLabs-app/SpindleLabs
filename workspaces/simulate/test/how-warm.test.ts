// "How warm is that?" (how-warm.ts): a held temperature beside everyday ones and the material's own limits. Worked by
// hand from the table (ice 0 °C, a room 20 °C, the body 37 °C, boiling water 100 °C; PLA softens at 57 °C and melts at
// 160 °C on its maker's sheet), the 2 K "about" band at 0.9× and 1.1× either side, °F words (37 °C is 98.6 °F:
// 37 × 9/5 + 32), the sources, and Ben's patent rule.
import { test } from "node:test";
import assert from "node:assert/strict";
import { materialLibrary } from "@fission/core";
import { ABOUT_KELVIN, heatLimitsOf, warmthSources, warmthsFor, warmthWords, WARMTHS } from "../src/index.ts";
import { SUGGESTS } from "./shape-words.ts";

const pla = heatLimitsOf("pla");

test("by hand: about one in the table within 2 K; between two otherwise; colder or hotter than them all", () => {
  assert.equal(ABOUT_KELVIN, 2);
  assert.equal(warmthWords(37, "C", null), "About the human body (37 °C).");
  assert.equal(warmthWords(36.5, "C", null), "About the human body (37 °C).");
  assert.equal(warmthWords(50, "C", null), "Between the human body (37 °C) and water boiling at sea level (100 °C).");
  assert.equal(warmthWords(-10, "C", null), "Colder than ice melting (0 °C).");
  assert.equal(warmthWords(250, "C", null), "Hotter than water boiling at sea level (100 °C).");
  assert.equal(warmthWords(NaN, "C", null), null);
  // The band at 0.9× (1.8 K) and 1.1× (2.2 K) of 2 K, above and below 37 °C and 100 °C.
  assert.equal(warmthWords(37 + 1.8, "C", null), "About the human body (37 °C).");
  assert.equal(warmthWords(37 - 1.8, "C", null), "About the human body (37 °C).");
  assert.equal(warmthWords(37 + 2.2, "C", null), "Between the human body (37 °C) and water boiling at sea level (100 °C).");
  assert.equal(warmthWords(37 - 2.2, "C", null), "Between a comfortable room (20 °C) and the human body (37 °C).");
  assert.equal(warmthWords(100 + 2.2, "C", null), "Hotter than water boiling at sea level (100 °C).");
  assert.equal(warmthWords(0 - 2.2, "C", null), "Colder than ice melting (0 °C).");
  assert.equal(warmthWords(0 - 1.8, "C", null), "About ice melting (0 °C).");
});

test("the material's own: PLA softens at 57 °C and melts at 160 °C (its maker's sheet); the nearest within the band wins", () => {
  assert.deepEqual(pla && { name: pla.name, softens: pla.limits?.softens, melts: pla.limits?.melts }, { name: materialLibrary().all().find((m) => m.id === "pla")!.name, softens: 57, melts: 160 });
  const name = pla!.name;
  assert.deepEqual(warmthsFor(pla).map((w) => w.celsius), [0, 20, 37, 57, 100, 160]);
  assert.equal(warmthWords(56, "C", pla), `About where ${name} starts to soften (57 °C).`);
  assert.equal(warmthWords(80, "C", pla), `Between where ${name} starts to soften (57 °C) and water boiling at sea level (100 °C).`);
  assert.equal(warmthWords(200, "C", pla), `Hotter than where ${name} melts (160 °C).`);
  // A material with no known limits adds nothing; no material either.
  assert.equal(warmthsFor({ name: "Mystery" }).length, WARMTHS.length);
  assert.equal(heatLimitsOf(null), null);
  assert.equal(heatLimitsOf("no-such-material"), null);
});

test("in °F: 37 °C is 98.6 °F (37 × 9/5 + 32), 100 °C is 212 °F; sources keep their °C with the °F after", () => {
  assert.equal(warmthWords(37, "F", null), "About the human body (98.6 °F).");
  assert.equal(warmthWords(150, "F", null), "Hotter than water boiling at sea level (212 °F).");
  const sources = warmthSources("F", null);
  assert.equal(sources.length, WARMTHS.length);
  assert.match(sources[0], /^Ice melting: Ice melts at 0 °C \(32 °F\) at one standard atmosphere/);
  assert.match(sources[3], /^Water boiling at sea level: Water boils at 99\.97 °C \(211\.95 °F\)/);
  const withPla = warmthSources("C", pla);
  assert.ok(withPla.some((l) => /^Where .+ starts to soften: Heat deflection temperature 57 °C at 0\.45 MPa, ISO 75/.test(l)), withPla.join("\n"));
});

test("no word of how warm names a change of shape (Ben's patent rule)", () => {
  const words = [...[-50, 0, 30, 37, 57, 80, 120, 160, 500].map((t) => warmthWords(t, "C", pla)!), ...warmthSources("F", pla)];
  for (const w of words) assert.doesNotMatch(w, SUGGESTS, w);
});
