// The materials table as a person reads it in TestLab: each material's name, the document and words behind every
// number, and its notes (issue bug-reports#14: 125 mutants that blanked a name, a citation or a note survived,
// because the number tests check figures, not words). The fixture was written from the table once and read
// through by hand against the hand-worked figures in more-materials.test.ts (12 Dec 2026, which also found "a ABS"
// for "an ABS"). A change to a material on purpose changes the fixture in the same commit: read the changed words
// against the document they name before saving it.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { materialLibrary, type Material } from "../src/model/material.ts";

const fixture: Material[] = JSON.parse(readFileSync(new URL("fixtures/materials-table.json", import.meta.url), "utf8"));

test("the materials table: the same materials in the same order", () => {
  assert.deepEqual(materialLibrary().all().map((m) => m.id), fixture.map((m) => m.id));
});

test("the materials table: each material's name, sources, notes and numbers as read by hand", () => {
  // One material at a time, so a failure names the material that changed.
  for (const want of fixture) assert.deepEqual(JSON.parse(JSON.stringify(materialLibrary().get(want.id))), want, want.id);
});

test("hand-worked: a sheet's citation takes 'an' before a plastic whose name is said starting with a vowel sound", () => {
  const doc = (id: string) => materialLibrary().get(id)!.mechanical!.sources.density.document;
  assert.equal(doc("abs"), "Maker's technical data sheet V2.0 for an ABS filament (printed test bars, 100% infill)");
  assert.equal(doc("asa"), "Maker's technical data sheet V3.0 for an ASA filament (printed test bars, 100% infill)");
  assert.equal(doc("abs-gf"), "Maker's technical data sheet V1.0 for an ABS-GF filament (printed test bars, 100% infill)");
  assert.equal(doc("pla"), "Maker's technical data sheet V2.0 for a PLA filament (printed test bars, 100% infill)");
  assert.equal(doc("petg-cf"), "Maker's technical data sheet V3.0 for a PETG-CF filament (printed test bars, 100% infill)");
  // Every material's notes are whole sentences, none empty: a blanked note or an added stray one shows here too.
  for (const m of materialLibrary().all()) for (const n of [...(m.mechanical?.notes ?? []), ...(m.thermal?.notes ?? [])]) assert.match(n, /^[A-Z0-9].*[.)]$/, `${m.id}: ${JSON.stringify(n)}`);
});
