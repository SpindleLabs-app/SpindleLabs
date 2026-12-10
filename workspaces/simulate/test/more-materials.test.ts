// The common materials (10 Dec 2026, TestLab data version 8): a study may be made of one; a file of an older version
// naming one is refused, since no SpindleLabs that wrote it had them; the heat test offers only those with a heat
// figure; every material choice lists them grouped.

import { test } from "node:test";
import assert from "node:assert/strict";
import { Window } from "happy-dom";
import { MORE_MATERIALS, STARTER_MATERIALS, materialLibrary, type StableId } from "@fission/core";
import { addHeatStudy, addStudy, emptyTestLab, readTestLab, setMaterial, TESTLAB_VERSION } from "../src/study.ts";
import { groupedOptions, MATERIAL_GROUPS, materialGroupOf, materialVersionRefusal, testMaterials, VERSION_7_MATERIALS } from "../src/materials.ts";
import { heatMaterials } from "../src/heat-panel.ts";
import { heatMaterialRefusal } from "../src/heat-study.ts";

const body = (n: number) => ({ ref: { kind: "body" as const, id: `body:feature-${n}` as StableId }, label: `Body ${n}` });

/** A stress study made of `id`, saved as JSON with `version`. */
function stressFile(id: string, version: number): Record<string, unknown> {
  const { data, study } = addStudy(emptyTestLab(), body(1));
  return { ...JSON.parse(JSON.stringify(setMaterial(data, study.id, id))), version };
}

/** A heat study made of `id`, saved as JSON with `version`. */
function heatFile(id: string, version: number): Record<string, unknown> {
  const { data, study } = addHeatStudy(emptyTestLab(), body(1));
  return { ...JSON.parse(JSON.stringify(setMaterial(data, study.id, id))), version };
}

test("data version 8: a common material is a study's from version 8; in an older file it is refused in words", () => {
  assert.equal(TESTLAB_VERSION, 8);
  // The materials version 7 could hold are exactly the five starters (T2).
  assert.deepEqual(VERSION_7_MATERIALS, ["pla", "petg", "abs", "aluminium-6061", "steel-a36"]);
  for (const m of MORE_MATERIALS) {
    // Version 8, the first that has them: read back as written.
    assert.equal(readTestLab(stressFile(m.id, 8)).studies[0].material, m.id, m.id);
    // Version 7, one below: refused, naming the material and the version.
    assert.throws(() => readTestLab(stressFile(m.id, 7)), new RegExp(`made of ${m.id}, which TestLab's data version 7 never held`), m.id);
  }
  // The starters read in any version that has materials (2 onward), so older files are untouched.
  for (const m of STARTER_MATERIALS) for (const v of [2, 7, 8]) assert.equal(readTestLab(stressFile(m.id, v)).studies[0].material, m.id, `${m.id} v${v}`);
  // The rule alone: version 7 and below refuse a common one; 8 takes it; a starter is never refused.
  assert.equal(materialVersionRefusal("pa6-cf", 8), null);
  assert.match(materialVersionRefusal("pa6-cf", 7)!, /version 7 never held/);
  assert.equal(materialVersionRefusal("pla", 2), null);
});

test("data version 8 for heat studies: the common ones with a heat figure read from 8 and are refused in 7", () => {
  const heat = MORE_MATERIALS.filter((m) => m.thermal !== undefined).map((m) => m.id);
  assert.deepEqual(heat, ["aluminium-7075", "aluminium-5052", "stainless-304", "brass-c360", "copper-c110", "acrylic"]);
  for (const id of heat) {
    assert.equal(readTestLab(heatFile(id, 8)).studies[0].material, id, id);
    assert.throws(() => readTestLab(heatFile(id, 7)), /version 7 never held/, id);
  }
});

test("the heat test offers only materials with a heat figure; a filament without one is refused in words", () => {
  // The five starters and the six common materials that have a conductivity, in the library's order.
  assert.deepEqual(
    heatMaterials().map((m) => m.id),
    ["pla", "petg", "abs", "aluminium-6061", "steel-a36", "aluminium-7075", "aluminium-5052", "stainless-304", "brass-c360", "copper-c110", "acrylic"],
  );
  assert.equal(heatMaterialRefusal("pa6-cf"), "PA6-CF (nylon, carbon fibre) has no thermal conductivity in the library yet, so it can't be heat tested.");
  const { data, study } = addHeatStudy(emptyTestLab(), body(1));
  assert.throws(() => setMaterial(data, study.id, "asa"));
  // Any common material can be a stress study's.
  assert.equal(testMaterials().length, 23);
});

test("every choice lists the materials in three groups, filaments first; a group with none is left out", () => {
  const doc = new Window().document as unknown as Document;
  const groups = groupedOptions(doc, testMaterials(), "pa6-gf");
  assert.deepEqual(
    groups.map((g) => [g.label, g.children.length]),
    [
      ["3D printing filaments", 15],
      ["Metals", 7],
      ["Plastic sheet", 1],
    ],
  );
  assert.deepEqual(MATERIAL_GROUPS, ["3D printing filaments", "Metals", "Plastic sheet"]);
  const chosen = groups.flatMap((g) => [...g.querySelectorAll("option")]).filter((o) => o.selected);
  assert.deepEqual(
    chosen.map((o) => o.value),
    ["pa6-gf"],
  );
  // By hand: printed → filaments; a metal yields; acrylic snaps (tensile) and isn't printed → sheet.
  const group = (id: string) => materialGroupOf(materialLibrary().get(id)!.mechanical!);
  assert.deepEqual(["pla", "paht-cf", "brass-c360", "steel-a36", "acrylic"].map(group), ["3D printing filaments", "3D printing filaments", "Metals", "Metals", "Plastic sheet"]);
  // The heat choice has no printed common ones but the starters; acrylic is its sheet.
  const heatGroups = groupedOptions(doc, heatMaterials(), null);
  assert.deepEqual(
    heatGroups.map((g) => [g.label, g.children.length]),
    [
      ["3D printing filaments", 3],
      ["Metals", 7],
      ["Plastic sheet", 1],
    ],
  );
  // Only metals: the other groups are left out, not shown empty.
  assert.deepEqual(
    groupedOptions(doc, [{ id: "brass-c360", name: "Brass" }], null).map((g) => g.label),
    ["Metals"],
  );
});
