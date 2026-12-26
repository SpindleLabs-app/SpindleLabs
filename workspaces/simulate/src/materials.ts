// The materials a study can be made of, in words (TestLab T2): the one
// materials library's starter materials (core material.ts), each said with
// the numbers TestLab will use and where every number came from, so nobody
// has to trust a figure they can't check.

import { STARTER_MATERIALS, materialLibrary, weakerWay, type Material, type Mechanical } from "@fission/core";
import { choiceName, COMMON_MATERIALS } from "./pro.ts";

/** The materials a study can be made of: those in the library with mechanical numbers, in the library's order. */
export const testMaterials = (): Material[] => materialLibrary().all().filter((m) => m.mechanical !== undefined);

/** The materials TestLab's data before version 8 could name: the five starters (T2). The common ones came with 8. */
export const VERSION_7_MATERIALS: readonly string[] = STARTER_MATERIALS.map((m) => m.id);

/**
 * Why a study in TestLab data of `version` can't be made of `id`, in words, or null when it can: a material that came
 * with version 8 in an older file is one no SpindleLabs that wrote that file had, so the file is not one it wrote.
 */
export function materialVersionRefusal(id: string, version: number): string | null {
  return version < 8 && !VERSION_7_MATERIALS.includes(id) ? `it is made of ${id}, which TestLab's data version ${version} never held` : null;
}

/** The groups a material choice lists them under, in this order. */
export const MATERIAL_GROUPS = ["3D printing filaments", "Metals", "Plastic sheet"] as const;
export type MaterialGroup = (typeof MATERIAL_GROUPS)[number];

/** A material's group in a choice: printed plastics, metals (they yield), and the rest (acrylic sheet). */
export function materialGroupOf(m: Mechanical): MaterialGroup {
  return m.printed ? "3D printing filaments" : m.strengthKind === "yield" ? "Metals" : "Plastic sheet";
}

/**
 * A material choice's options, grouped (`MATERIAL_GROUPS` order, each group in the library's order) so a long list
 * reads at a glance; a group with none of `materials` is left out (a heat choice has no printed ones but the starters).
 * One that comes with a paid plan this person doesn't have says so after its name (pro.ts); it can still be chosen.
 */
export function groupedOptions(doc: Document, materials: readonly { id: string; name: string }[], chosen: string | null): HTMLOptGroupElement[] {
  const out: HTMLOptGroupElement[] = [];
  for (const g of MATERIAL_GROUPS) {
    const group = doc.createElement("optgroup");
    group.label = g;
    for (const m of materials) {
      const mech = materialLibrary().get(m.id)?.mechanical;
      if (mech === undefined || materialGroupOf(mech) !== g) continue;
      const o = doc.createElement("option");
      o.value = m.id;
      o.textContent = choiceName(m.name, !COMMON_MATERIALS.includes(m.id));
      o.selected = m.id === chosen;
      group.append(o);
    }
    if (group.children.length > 0) out.push(group);
  }
  return out;
}

/** Pascals as megapascals in words: whole MPa from 100, else three significant figures ("35 MPa", "1,880 MPa", "68,900 MPa"). */
export function mpaWords(pa: number): string {
  const mpa = pa / 1e6;
  return Math.abs(mpa) >= 100 ? `${Math.round(mpa).toLocaleString("en")} MPa` : `${Number(mpa.toPrecision(3)).toLocaleString("en")} MPa`;
}

/**
 * What TestLab uses of a material, in one or two sentences: the stiffness
 * and strength (the weaker way for a printed one, said so), its density.
 */
export function materialWords(m: Mechanical): string {
  const weak = weakerWay(m);
  const strength = m.strengthKind === "yield" ? "yield strength" : "breaking strength";
  return `Stiffness ${mpaWords(weak.stiffness)}, ${strength} ${mpaWords(weak.strength)}, ${(m.density / 1000).toLocaleString("en", { maximumFractionDigits: 3 })} g/cm³.`;
}

/**
 * For a printed material, which way its numbers are (UI review R3f: said under "More about", so the panel's own line
 * stays short): the weaker way, across the layers, with the other way beside it; null for one that is the same every way.
 */
export function layerWords(m: Mechanical): string | null {
  if (!m.printed) return null;
  return `These are the weaker numbers, across the layers (along them: ${mpaWords(m.stiffness.alongLayers)} and ${mpaWords(m.strength.alongLayers)}), used until TestLab knows which way the part is printed.`;
}

/** Each number's source, one line each: "Stiffness: <what the document says> (<document>)". */
export function sourceLines(m: Mechanical): string[] {
  const s = m.sources;
  return [
    `Density: ${s.density.says} (${s.density.document}).`,
    `Stiffness: ${s.stiffness.says} (${s.stiffness.document}).`,
    `Strength: ${s.strength.says} (${s.strength.document}).`,
    `Poisson's ratio ${m.poissonsRatio}: ${s.poissonsRatio.says} (${s.poissonsRatio.document}).`,
  ];
}
