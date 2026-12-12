// The common materials added on 10 Dec 2026 (MORE_MATERIALS): each number worked out by hand from the figure its
// document prints, in that document's own units, with the working beside the assertion. The figures themselves were
// copied from each named document by hand; the tests then check that what is stored is that figure in SI units, that
// the stored source words say the figure used, and that every rule (printed: the weaker way, the lower modulus)
// is kept.

import { test } from "node:test";
import assert from "node:assert/strict";
import { BTU_CONDUCTIVITY, LB_PER_CUBIC_INCH, MORE_MATERIALS, PSI, materialLibrary, mechanicalProblems, thermalProblems, weakerWay, type Mechanical } from "../src/model/material.ts";

const mech = (id: string): Mechanical => {
  const m = materialLibrary().get(id)?.mechanical;
  assert.ok(m, `${id} has mechanical numbers`);
  return m;
};

/** Close to within a part in 1e12 of the larger: the stored figure is a product of exact constants. */
const close = (got: number, want: number, what: string) => assert.ok(Math.abs(got - want) <= 1e-12 * Math.max(Math.abs(got), Math.abs(want)), `${what}: ${got} against ${want}`);

test("hand-worked: each printed filament's numbers from its maker's sheet, in SI, the stiffness the lower modulus each way", () => {
  // [density g/cm³, X-Y tensile modulus, X-Y bending modulus, Z tensile modulus, Z bending modulus, X-Y strength, Z strength] in MPa,
  // copied by hand from each sheet; then stored: density × 1000 kg/m³, along = min(X-Y moduli), across = min(Z moduli).
  //   PLA Matte  1.31: min(1960, 2360) = 1960, min(1670, 2040) = 1670; 32 and 25.
  //   PLA Silk   1.19: min(2470, 2220) = 2220 (bending lower), min(1390, 1880) = 1390; 35 and 18.
  //   PLA Tough  1.26: min(2330, 2730) = 2330, min(2110, 2490) = 2110; 44 and 39.
  //   PLA-CF     1.22: min(2790, 3950) = 2790, min(2160, 2260) = 2160; 38 and 26.
  //   PETG-CF    1.25: min(2460, 2910) = 2460, min(1340, 1560) = 1340; 35 and 29.
  //   PET-CF     1.29: min(4730, 5320) = 4730, min(2160, 2210) = 2160; 74 and 35.
  //   ASA        1.05: min(2450, 1920) = 1920 (bending lower), min(2120, 1650) = 1650 (bending lower); 37 and 31.
  //   ABS-GF     1.08: min(3160, 2860) = 2860 (bending lower), min(2250, 1970) = 1970 (bending lower); 36 and 29.
  //   PC         1.20: min(2110, 2310) = 2110, min(1450, 1620) = 1450; 62 and 56.
  //   PA6-CF     1.09: min(4430, 5460) = 4430, min(2170, 2240) = 2170; 102 and 48.
  //   PA6-GF     1.14: min(2850, 3670) = 2850, min(1950, 2300) = 1950; 75 and 27.
  //   PAHT-CF    1.06: min(3860, 4230) = 3860, min(2180, 1820) = 1820 (bending lower across); 92 and 47.
  const want: Record<string, [number, number, number, number, number]> = {
    "pla-matte": [1310, 1960, 1670, 32, 25],
    "pla-silk": [1190, 2220, 1390, 35, 18],
    "pla-tough": [1260, 2330, 2110, 44, 39],
    "pla-cf": [1220, 2790, 2160, 38, 26],
    "petg-cf": [1250, 2460, 1340, 35, 29],
    "pet-cf": [1290, 4730, 2160, 74, 35],
    asa: [1050, 1920, 1650, 37, 31],
    "abs-gf": [1080, 2860, 1970, 36, 29],
    pc: [1200, 2110, 1450, 62, 56],
    "pa6-cf": [1090, 4430, 2170, 102, 48],
    "pa6-gf": [1140, 2850, 1950, 75, 27],
    "paht-cf": [1060, 3860, 1820, 92, 47],
  };
  for (const [id, [density, along, across, sAlong, sAcross]] of Object.entries(want)) {
    const m = mech(id);
    assert.equal(m.density, density, `${id} density`);
    assert.deepEqual(m.stiffness, { alongLayers: along * 1e6, acrossLayers: across * 1e6 }, `${id} stiffness`);
    assert.deepEqual(m.strength, { alongLayers: sAlong * 1e6, acrossLayers: sAcross * 1e6 }, `${id} strength`);
    assert.deepEqual([m.printed, m.strengthKind, m.poissonsRatio], [true, "tensile", 0.36], id);
    // The weaker way, what TestLab uses: across the layers for every one of these.
    assert.deepEqual(weakerWay(m), { stiffness: across * 1e6, strength: sAcross * 1e6 }, `${id} weaker way`);
    // The source words say each figure used (a typo in a stored number or in its words would part them).
    const s = m.sources;
    assert.ok(s.density.says.includes(`Density ${(density / 1000).toFixed(2)} g/cm³`), `${id}: ${s.density.says}`);
    for (const f of [along, across]) assert.ok(s.stiffness.says.includes(`${f} ±`), `${id}: stiffness says ${f}`);
    assert.ok(s.strength.says.includes(`${sAlong} ±`) && s.strength.says.includes(`${sAcross} ±`), `${id}: ${s.strength.says}`);
    assert.match(s.stiffness.document, /Maker's technical data sheet V\d\.0 for an? .+ filament \(printed test bars, 100% infill\)/, id);
    assert.match(s.poissonsRatio.says, /^Assumed from printed PLA/, `${id}: Poisson's ratio said to be assumed`);
  }
  assert.deepEqual(Object.keys(want), MORE_MATERIALS.filter((m) => m.mechanical!.printed).map((m) => m.id), "every printed one worked");
});

test("hand-worked: the metals and acrylic, each figure from its document in SI", () => {
  // 7075-T6: 2.81 g/cm³ → 2810 kg/m³; 71.7 GPa; yield "at least 430–480 MPa", the lower end, 430 MPa; ν 0.33.
  const a7 = mech("aluminium-7075");
  assert.deepEqual([a7.density, a7.stiffness.alongLayers, a7.strength.alongLayers, a7.poissonsRatio], [2810, 71.7e9, 430e6, 0.33]);
  // 5052-H32: 2.7 g/cm³ → 2700; 68 GPa; yield 180 MPa; ν 0.33.
  const a5 = mech("aluminium-5052");
  assert.deepEqual([a5.density, a5.stiffness.alongLayers, a5.strength.alongLayers, a5.poissonsRatio], [2700, 68e9, 180e6, 0.33]);
  // 304: 7,900 kg/m³; 200 GPa; ASTM A240's minimum yield for annealed 304, 205 MPa (30 ksi); ν 0.28.
  const ss = mech("stainless-304");
  assert.deepEqual([ss.density, ss.stiffness.alongLayers, ss.strength.alongLayers, ss.poissonsRatio], [7900, 200e9, 205e6, 0.28]);
  // 1 lb/in³ = 0.45359237 kg / (0.0254 m)³ = 0.45359237 / 0.000016387064 = 27,679.9047102 kg/m³.
  close(LB_PER_CUBIC_INCH, 27_679.904710203, "lb/in³");
  // Brass C360: 0.307 lb/in³ × 27,679.9047 = 8,497.7307 kg/m³ (the usual 8.50 g/cm³); 100 GPa; yield 124 MPa, the
  // lowest of "124 - 310 MPa"; ν 0.31.
  const br = mech("brass-c360");
  assert.ok(Math.abs(br.density - 8497.7307) < 1e-3, `brass ${br.density}`);
  assert.deepEqual([br.stiffness.alongLayers, br.strength.alongLayers, br.poissonsRatio], [100e9, 124e6, 0.31]);
  // Copper C110: 0.322 lb/in³ × 27,679.9047 = 8,912.9293 kg/m³; E 17,000 ksi = 17,000,000 psi × 6,894.757293 Pa
  // = 117.2108740 GPa; yield 10 ksi = 10,000 × 6,894.757293 = 68.94757 MPa; ν 0.355.
  const cu = mech("copper-c110");
  assert.ok(Math.abs(cu.density - 8912.9293) < 1e-3, `copper ${cu.density}`);
  assert.ok(Math.abs(cu.stiffness.alongLayers - 117.210874e9) < 1e3, `copper E ${cu.stiffness.alongLayers}`);
  assert.ok(Math.abs(cu.strength.alongLayers - 68.947573e6) < 1, `copper yield ${cu.strength.alongLayers}`);
  assert.ok(Math.abs(PSI - 6894.757293168) < 1e-6);
  assert.equal(cu.poissonsRatio, 0.355);
  // Cast acrylic: 1.2 g/cm³ → 1200; 3.2 GPa; breaks at 71 MPa (no yield: it snaps), ν assumed 0.37.
  const ac = mech("acrylic");
  assert.deepEqual([ac.density, ac.stiffness.alongLayers, ac.strength.alongLayers, ac.poissonsRatio, ac.strengthKind], [1200, 3.2e9, 71e6, 0.37, "tensile"]);
  // Not printed: the same both ways; metals yield.
  for (const m of [a7, a5, ss, br, cu, ac]) {
    assert.equal(m.printed, false);
    assert.equal(m.stiffness.alongLayers, m.stiffness.acrossLayers);
    assert.equal(m.strength.alongLayers, m.strength.acrossLayers);
  }
  assert.deepEqual([a7, a5, ss, br, cu].map((m) => m.strengthKind), ["yield", "yield", "yield", "yield", "yield"]);
});

test("hand-worked: the metals' and acrylic's thermal conductivity and heat limits, from their documents", () => {
  // 1 Btu/(h·ft·°F) = 1055.05585262 J / 3600 s / 0.3048 m / (5/9 K) = 1.7307347 W/(m·K); copper's 226 of them
  // = 391.146 W/(m·K), the familiar "about 390-400" for pure copper.
  close(BTU_CONDUCTIVITY, 1.730734666371391, "Btu/(h·ft·°F)");
  const k = (id: string) => materialLibrary().get(id)!.thermal!.conductivity;
  assert.ok(Math.abs(k("copper-c110") - 391.14603) < 1e-4);
  // As printed in each document: 7075 the lower end of 130–150; 5052 140; 304 16; brass 120; acrylic 0.19.
  assert.deepEqual(["aluminium-7075", "aluminium-5052", "stainless-304", "brass-c360", "acrylic"].map(k), [130, 140, 16, 120, 0.19]);
  // The order a beginner should see: acrylic far below steel, stainless below plain steel, copper the best.
  assert.ok(k("acrylic") < k("stainless-304") && k("stainless-304") < k("steel-a36") && k("steel-a36") < k("brass-c360") && k("brass-c360") < k("aluminium-7075") && k("aluminium-6061") < k("copper-c110"));
  // Heat limits, °C, as the documents print them; copper has none (no working limit could be read).
  const limits = (id: string) => materialLibrary().get(id)!.thermal!.limits;
  const want: Record<string, [number, number]> = { "aluminium-7075": [200, 480], "aluminium-5052": [190, 610], "stainless-304": [710, 1400], "brass-c360": [120, 890], acrylic: [96, 180] };
  for (const [id, [softens, melts]] of Object.entries(want)) {
    const l = limits(id);
    assert.ok(l, id);
    assert.deepEqual([l.softens, l.melts], [softens, melts], id);
    assert.ok(l.softensSource.says.includes(`${softens} °C`) && l.meltsSource.says.includes(`${melts} °C`), `${id}: the sources say them`);
  }
  assert.equal(limits("copper-c110"), undefined);
  for (const id of [...Object.keys(want), "copper-c110"]) assert.deepEqual(thermalProblems(materialLibrary().get(id)!.thermal!), [], id);
});

test("no new printed filament claims a heat figure: none was measured on a solid print, and each says so", () => {
  // The starter plastics' conductivities were measured on solid printed discs; a moulded figure for ASA or PC, or any
  // figure for a fibre-filled print, would be a different material's. So heat tests don't offer these yet.
  for (const m of MORE_MATERIALS.filter((x) => x.mechanical!.printed)) {
    assert.equal(m.thermal, undefined, m.id);
    assert.ok(m.mechanical!.notes.includes("No thermal conductivity measured on a solid print of it was found, so heat tests don't offer it yet."), m.id);
  }
});

test("every new material passes the library's own checks and says where each number came from", () => {
  assert.equal(MORE_MATERIALS.length, 18);
  for (const m of MORE_MATERIALS) {
    assert.deepEqual(mechanicalProblems(m.mechanical!), [], m.id);
    for (const [what, s] of Object.entries(m.mechanical!.sources)) assert.ok(s.document.length > 10 && s.says.length > 3, `${m.id} ${what}`);
    assert.ok(m.mechanical!.notes.length > 0, `${m.id} has notes`);
    if (m.thermal) assert.ok(m.thermal.source.document.length > 10 && m.thermal.notes.length > 0, m.id);
  }
  // Frozen like the starters: no reader can change one for every workspace.
  assert.ok(Object.isFrozen(MORE_MATERIALS) && Object.isFrozen(MORE_MATERIALS[0].mechanical!.stiffness));
  // The nylons say they were measured dry; the two weakest across their layers say to print along them.
  for (const id of ["pa6-cf", "pa6-gf", "paht-cf"]) assert.ok(mech(id).notes.some((n) => n.startsWith("Measured on bars dried")), id);
  for (const id of ["pla-silk", "pa6-gf"]) assert.ok(mech(id).notes.some((n) => n.includes("print it so the load runs along the layers")), id);
});
