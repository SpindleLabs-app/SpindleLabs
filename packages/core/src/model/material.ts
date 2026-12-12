// The one materials library for the whole project: a Design appearance, a
// Render material, TestLab's mechanical numbers and the Slice / Laser
// process presets are all views of the same Material.
//
// Built (TestLab T2): the mechanical half, for the five starter materials,
// each number with where it came from. Still DRAFT: the appearance, process
// and stock halves (step 66, I3), and a project's own materials.

/** Where a number came from: the document and what it says, so a person can check it. */
export interface Source {
  /** The document: "maker's technical data sheet V2.0 for a PLA filament", "ASTM A36". */
  document: string;
  /** What the document gives, as it gives it: "Young's modulus (X-Y) 2680 ± 130 MPa, ISO 527". */
  says: string;
}

/**
 * What TestLab needs, in SI units (kg/m³, Pa). A printed plastic is
 * weaker and softer across its layers than along them, so stiffness and
 * strength are given both ways from the start; the solver uses the
 * weaker way until the printed-material model (TestLab's growth plan)
 * knows the build direction. A metal is the same both ways.
 */
export interface Mechanical {
  /** kg/m³. */
  density: number;
  /** Young's modulus, Pa: along the layers (in the X-Y plane of the print) and across them (Z). Equal for a metal. */
  stiffness: { alongLayers: number; acrossLayers: number };
  /** Strength, Pa, both ways: the yield strength of a metal, the tensile strength of a printed plastic (`strengthKind`). */
  strength: { alongLayers: number; acrossLayers: number };
  /** "yield": where a metal starts to bend for good; "tensile": where a printed test bar broke (plastics give no clean yield). */
  strengthKind: "yield" | "tensile";
  /** Poisson's ratio: how much it narrows as it is stretched. */
  poissonsRatio: number;
  /** True for a material that is printed in layers, so the two ways differ. */
  printed: boolean;
  /** Where each number came from; a number with no measurement is said to be assumed in `poissonsRatio`'s source. */
  sources: { density: Source; stiffness: Source; strength: Source; poissonsRatio: Source };
  /** Anything a person should know about the numbers, in plain words. */
  notes: string[];
}

/**
 * What TestLab's heat test needs (H4): how well heat moves through the
 * material, W/(m·K), at room temperature, with where it came from. A
 * printed part's figure is for a solid (100% infill) print; less infill
 * holds air, which moves heat far worse.
 */
export interface Thermal {
  /** Thermal conductivity, W/(m·K). */
  conductivity: number;
  source: Source;
  /** Anything a person should know about the number, in plain words. */
  notes: string[];
  /** How hot the material can get before it stops being the solid part the heat test assumes (H4 limits); absent: not known, no warning. */
  limits?: HeatLimits;
}

/**
 * The temperatures past which a heat answer stops describing a real part,
 * °C, each with where it came from. The heat test treats the part as solid
 * at any temperature, so these are said beside a hot answer, never used in it.
 */
export interface HeatLimits {
  /**
   * Where it stops holding its shape or strength: a printed plastic's heat
   * deflection temperature under the lighter load (ISO 75, 0.45 MPa), where a
   * loaded test bar starts to bend; a metal's highest working temperature for
   * strength. Below `melts`.
   */
  softens: number;
  softensSource: Source;
  /** Where it starts to melt (a plastic's melting peak, a metal's solidus). */
  melts: number;
  meltsSource: Source;
}

export interface Material {
  id: string;
  name: string;
  /** How it looks in Design and Render (DRAFT, with step 66). */
  appearance?: { colour: string; roughness: number; metalness: number };
  /** What TestLab needs. Absent until someone fills it in. */
  mechanical?: Mechanical;
  /** What TestLab's heat test needs (H4). Absent until someone fills it in. */
  thermal?: Thermal;
  /** Presets for the making workspaces, keyed by printer or machine profile (DRAFT). */
  processes?: {
    /** Slice: print settings, per printer profile. */
    print?: Record<string, unknown>;
    /** Laser: power and speed for cut, engrave and score, per machine. */
    laser?: Record<string, { power: number; speed: number; passes: number }>;
  };
  /** Manufacture: stock sizes and how it machines (DRAFT). */
  stock?: { forms: string[]; surfaceSpeed?: number };
}

/** The one materials library: every workspace reads the same Material. */
export interface MaterialLibrary {
  all(): readonly Material[];
  get(id: string): Material | undefined;
}

const MPa = 1e6;
const GPa = 1e9;
/** One pound-force per square inch in pascals: 4.4482216152605 N / (0.0254 m)² (both exact by definition). */
export const PSI = 4.4482216152605 / (0.0254 * 0.0254);

/** Freezes every object inside, so no reader can change a starter material for every other workspace. */
function deepFreeze<T>(x: T): T {
  if (typeof x === "object" && x !== null) {
    for (const v of Object.values(x)) deepFreeze(v);
    Object.freeze(x);
  }
  return x;
}

/** The maker's sheets for the printed plastics: specimens printed at 100% infill, tested to ISO 527 (tension) and ISO 178 (bending). "an" before a name said from a vowel (ABS, ASA); PLA, PETG, PC and PA are said from a consonant. */
const sheet = (plastic: string, version: string): string => `Maker's technical data sheet ${version} for ${/^A/.test(plastic) ? "an" : "a"} ${plastic} filament (printed test bars, 100% infill)`;

/**
 * The rule for a printed plastic's stiffness, the same for all three: the
 * lower of the sheet's tensile (ISO 527) and bending (ISO 178) modulus,
 * each way. Lower is the safe side: the part is shown bending at least as
 * much as it will. (The ABS sheet's tensile modulus, 3800 MPa, is twice its
 * bending modulus and well above other ABS, so the rule takes 1880 MPa.)
 */
export const printedStiffness = (tensile: number, bending: number): number => Math.min(tensile, bending);

/** The measurements of all three printed plastics' conductivity: one paper, one method, solid prints. */
const conductivityPaper =
  "Tychanicz-Kwiecień, Grosicki and Markowicz, Experimental Investigation of Thermal Conductivity of Selected 3D-Printed Materials, Materials 18 (2025) 3950, Table 5 (guarded heat flow, ASTM E1530, 100% infill)";

const printedThermalNotes = [
  "Measured on a disc printed solid (100% infill); a part with less infill holds air and moves heat much worse.",
  "Printed plastics soften well below where they melt (PLA at about 55 °C), so a hot answer may mean the part sags.",
];

const printedNotes = [
  "Measured on test bars printed solid (100% infill); a part with less infill is weaker and bends more.",
  "Strength is where a test bar broke when pulled, not a safe working limit.",
];

/** The five starter materials, with their mechanical numbers and where each came from (TestLab T2). */
export const STARTER_MATERIALS: readonly Material[] = deepFreeze([
  {
    id: "pla",
    name: "PLA",
    mechanical: {
      density: 1240,
      stiffness: { alongLayers: printedStiffness(2680 * MPa, 2750 * MPa), acrossLayers: printedStiffness(2160 * MPa, 2370 * MPa) },
      strength: { alongLayers: 39 * MPa, acrossLayers: 35 * MPa },
      strengthKind: "tensile",
      poissonsRatio: 0.35,
      printed: true,
      sources: {
        density: { document: sheet("PLA", "V2.0"), says: "Density 1.24 g/cm³, ISO 1183" },
        stiffness: { document: sheet("PLA", "V2.0"), says: "Young's modulus 2680 ± 130 MPa (X-Y) and 2160 ± 90 MPa (Z), ISO 527; bending modulus 2750 ± 60 MPa (X-Y) and 2370 ± 50 MPa (Z), ISO 178" },
        strength: { document: sheet("PLA", "V2.0"), says: "Tensile strength 39 ± 2 MPa (X-Y) and 35 ± 3 MPa (Z), ISO 527" },
        poissonsRatio: { document: "Sabik, Rucka, Andrzejewska and Wojtczak, Tensile failure study of 3D printed PLA using DIC technique and FEM analysis, Mechanics of Materials 175 (2022) 104506", says: "Poisson's ratio 0.349 ± 0.009, printed PLA pulled along the raster" },
      },
      notes: printedNotes,
    },
    thermal: {
      conductivity: 0.182,
      source: { document: conductivityPaper, says: "PLA 0.182 W/(m·K) at 22.12 °C (0.202 at 49.84 °C)" },
      notes: printedThermalNotes,
      limits: {
        softens: 57,
        softensSource: { document: sheet("PLA", "V2.0"), says: "Heat deflection temperature 57 °C at 0.45 MPa, ISO 75" },
        melts: 160,
        meltsSource: { document: sheet("PLA", "V2.0"), says: "Melting temperature 160 °C, DSC at 10 °C/min" },
      },
    },
  },
  {
    id: "petg",
    name: "PETG",
    mechanical: {
      density: 1280,
      stiffness: { alongLayers: printedStiffness(1810 * MPa, 2050 * MPa), acrossLayers: printedStiffness(1540 * MPa, 1810 * MPa) },
      strength: { alongLayers: 34 * MPa, acrossLayers: 23 * MPa },
      strengthKind: "tensile",
      poissonsRatio: 0.36,
      printed: true,
      sources: {
        density: { document: sheet("high-flow PETG", "V1.0"), says: "Density 1.28 g/cm³, ISO 1183" },
        stiffness: { document: sheet("high-flow PETG", "V1.0"), says: "Young's modulus 1810 ± 190 MPa (X-Y) and 1540 ± 130 MPa (Z), ISO 527; bending modulus 2050 ± 120 MPa (X-Y) and 1810 ± 140 MPa (Z), ISO 178" },
        strength: { document: sheet("high-flow PETG", "V1.0"), says: "Tensile strength 34 ± 4 MPa (X-Y) and 23 ± 4 MPa (Z), ISO 527" },
        poissonsRatio: { document: "Sabik et al. 2022 for PLA and Cantrell et al., Table II, for ABS (both cited on those materials)", says: "Assumed from printed PLA (0.35) and ABS (0.36 to 0.38): no measurement for printed PETG was found" },
      },
      notes: [...printedNotes, "Poisson's ratio is assumed, not measured for PETG; it changes the bend only a little."],
    },
    thermal: {
      conductivity: 0.198,
      source: { document: conductivityPaper, says: "PET-G 0.198 W/(m·K) at 22.36 °C (0.211 at 50.05 °C)" },
      notes: printedThermalNotes,
      limits: {
        softens: 69,
        softensSource: { document: sheet("high-flow PETG", "V1.0"), says: "Heat deflection temperature 69 °C at 0.45 MPa, ISO 75" },
        melts: 214,
        meltsSource: { document: sheet("high-flow PETG", "V1.0"), says: "Melting temperature 214 °C, DSC at 10 °C/min" },
      },
    },
  },
  {
    id: "abs",
    name: "ABS",
    mechanical: {
      density: 1050,
      stiffness: { alongLayers: printedStiffness(3800 * MPa, 1880 * MPa), acrossLayers: printedStiffness(2960 * MPa, 1590 * MPa) },
      strength: { alongLayers: 41 * MPa, acrossLayers: 32 * MPa },
      strengthKind: "tensile",
      poissonsRatio: 0.36,
      printed: true,
      sources: {
        density: { document: sheet("ABS", "V2.0"), says: "Density 1.05 g/cm³, ISO 1183" },
        stiffness: { document: sheet("ABS", "V2.0"), says: "Young's modulus 3800 ± 190 MPa (X-Y) and 2960 ± 110 MPa (Z), ISO 527; bending modulus 1880 ± 110 MPa (X-Y) and 1590 ± 100 MPa (Z), ISO 178" },
        strength: { document: sheet("ABS", "V2.0"), says: "Tensile strength 41 ± 1 MPa (X-Y) and 32 ± 2 MPa (Z), ISO 527" },
        poissonsRatio: { document: "Cantrell et al., Experimental characterization of the mechanical properties of 3D-printed ABS and polycarbonate parts (University of Florida), Table II", says: "Poisson's ratio 0.36 to 0.38 for printed ABS in every orientation tested" },
      },
      notes: [...printedNotes, "The sheet's pulling stiffness is twice its bending stiffness, so the lower, bending figure is used."],
    },
    thermal: {
      conductivity: 0.172,
      source: { document: conductivityPaper, says: "ABS 0.172 W/(m·K) at 22.03 °C (0.184 at 49.76 °C)" },
      notes: printedThermalNotes,
      limits: {
        softens: 87,
        softensSource: { document: sheet("ABS", "V2.0"), says: "Heat deflection temperature 87 °C at 0.45 MPa, ISO 75" },
        melts: 200,
        meltsSource: { document: sheet("ABS", "V2.0"), says: "Melting temperature 200 °C, DSC at 10 °C/min" },
      },
    },
  },
  {
    id: "aluminium-6061",
    name: "Aluminium 6061-T6",
    mechanical: {
      density: 2700,
      stiffness: { alongLayers: 68.9 * GPa, acrossLayers: 68.9 * GPa },
      strength: { alongLayers: 276 * MPa, acrossLayers: 276 * MPa },
      strengthKind: "yield",
      poissonsRatio: 0.33,
      printed: false,
      sources: {
        density: { document: "Metal supplier's data sheet for aluminium 6061-T6 / 6061-T651", says: "Density 2.7 g/cc" },
        stiffness: { document: "Metal supplier's data sheet for aluminium 6061-T6 / 6061-T651", says: "Modulus of elasticity 68.9 GPa" },
        strength: { document: "Metal supplier's data sheet for aluminium 6061-T6 / 6061-T651", says: "Tensile yield strength 276 MPa" },
        poissonsRatio: { document: "Metal supplier's data sheet for aluminium 6061-T6 / 6061-T651", says: "Poisson's ratio 0.33" },
      },
      notes: ["Typical values for the T6 temper; other tempers are much softer."],
    },
    thermal: {
      conductivity: 167,
      source: { document: "Engineers Edge, Properties of Metals table (handbook values)", says: "Aluminum, 6061, Temper-T6: 167.0 W/m-C" },
      notes: ["A handbook figure near room temperature; NIST's fit to measured 6061-T6 gives about 155 W/(m·K) at 300 K, so answers can be off by several percent."],
      limits: {
        softens: 170,
        softensSource: { document: "MakeItFrom, 6061-T6 aluminum", says: "Maximum temperature, mechanical: 170 °C" },
        melts: 582,
        meltsSource: { document: "Metal supplier's data sheet for aluminium 6061-T6 / 6061-T651", says: "Solidus 582 °C (melting point 582 - 652 °C)" },
      },
    },
  },
  {
    id: "steel-a36",
    name: "Steel (A36 structural)",
    mechanical: {
      density: 7800,
      stiffness: { alongLayers: 29_000_000 * PSI, acrossLayers: 29_000_000 * PSI },
      strength: { alongLayers: 36_000 * PSI, acrossLayers: 36_000 * PSI },
      strengthKind: "yield",
      poissonsRatio: 0.26,
      printed: false,
      sources: {
        density: { document: "ASTM A36 structural steel, as summarised in its encyclopaedia entry", says: "Density 7.8 g/cm³" },
        stiffness: { document: "ASTM A36 structural steel, as summarised in its encyclopaedia entry", says: "Young's modulus 29,000 ksi (200 GPa)" },
        strength: { document: "ASTM A36 (the standard's minimum for plates, bars and shapes under 8 in thick)", says: "Minimum yield strength 36 ksi (250 MPa)" },
        poissonsRatio: { document: "ASTM A36 structural steel, as summarised in its encyclopaedia entry", says: "Poisson's ratio 0.26" },
      },
      notes: ["The yield strength is the standard's minimum, so real A36 is usually a little stronger."],
    },
    thermal: {
      conductivity: 50,
      source: { document: "MakeItFrom, ASTM A36 (SS400, S275) structural carbon steel", says: "Thermal conductivity 50 W/m-K" },
      notes: ["A typical figure: A36 is made to a strength, not a make-up, so its conductivity varies a little from mill to mill."],
      limits: {
        softens: 400,
        softensSource: { document: "MakeItFrom, ASTM A36 (SS400, S275) structural carbon steel", says: "Maximum temperature, mechanical: 400 °C" },
        melts: 1420,
        meltsSource: { document: "MakeItFrom, ASTM A36 (SS400, S275) structural carbon steel", says: "Melting onset (solidus) 1420 °C" },
      },
    },
  },
] satisfies Material[]);

/** One pound per cubic inch in kg/m³: 0.45359237 kg / (0.0254 m)³ (both exact by definition), about 27,679.9. */
export const LB_PER_CUBIC_INCH = 0.45359237 / (0.0254 * 0.0254 * 0.0254);

/**
 * One Btu per hour per foot per °F, the US unit of thermal conductivity, in W/(m·K): an International Table Btu
 * (1055.05585262 J) each hour (3600 s), per foot (0.3048 m), per °F (5/9 K), all exact by definition, about 1.7307.
 */
export const BTU_CONDUCTIVITY = 1055.05585262 / 3600 / 0.3048 / (5 / 9);

/**
 * Poisson's ratio for a printed plastic no one has measured it for: assumed, like PETG's, from the two printed
 * plastics measured (PLA 0.35, ABS 0.36 to 0.38). It changes the bend only a little and the stress less.
 */
const assumedPrintedPoisson = (plastic: string): Source => ({
  document: "Sabik et al. 2022 for PLA and Cantrell et al., Table II, for ABS (both cited on those materials)",
  says: `Assumed from printed PLA (0.35) and ABS (0.36 to 0.38): no measurement for printed ${plastic} was found`,
});

/** Why a printed plastic below has no thermal half: the heat test's figures are measured on solid prints. */
const NO_PRINTED_CONDUCTIVITY = "No thermal conductivity measured on a solid print of it was found, so heat tests don't offer it yet.";

/** A nylon's numbers are measured dry; it takes water from the air. */
const DRY_NYLON = "Measured on bars dried before testing; nylon takes up water from the air and then bends more and is weaker.";

/**
 * A printed plastic from its maker's sheet (100% infill test bars, ISO 527 tension and ISO 178 bending, X-Y along
 * the layers and Z across them): the numbers in MPa and g/cm³ as the sheet prints them, and the sheet's own words.
 * Stiffness is `printedStiffness`'s lower of the two moduli each way, as for the first three plastics.
 */
function printedFromSheet(p: {
  id: string;
  name: string;
  /** The filament as the sheet names it, for its document: "PLA Matte". */
  plastic: string;
  version: string;
  /** g/cm³, ISO 1183. */
  density: number;
  /** MPa: [X-Y, Z]. */
  tensileModulus: [number, number];
  bendingModulus: [number, number];
  tensileStrength: [number, number];
  /** The sheet's words for each, with its ± figures. */
  stiffnessSays: string;
  strengthSays: string;
  notes?: string[];
}): Material {
  const document = sheet(p.plastic, p.version);
  return {
    id: p.id,
    name: p.name,
    mechanical: {
      density: Math.round(p.density * 1000),
      stiffness: { alongLayers: printedStiffness(p.tensileModulus[0], p.bendingModulus[0]) * MPa, acrossLayers: printedStiffness(p.tensileModulus[1], p.bendingModulus[1]) * MPa },
      strength: { alongLayers: p.tensileStrength[0] * MPa, acrossLayers: p.tensileStrength[1] * MPa },
      strengthKind: "tensile",
      poissonsRatio: 0.36,
      printed: true,
      sources: {
        density: { document, says: `Density ${p.density.toFixed(2)} g/cm³, ISO 1183` },
        stiffness: { document, says: p.stiffnessSays },
        strength: { document, says: p.strengthSays },
        poissonsRatio: assumedPrintedPoisson(p.plastic),
      },
      notes: [...printedNotes, ...(p.notes ?? []), "Poisson's ratio is assumed, not measured for it; it changes the bend only a little.", NO_PRINTED_CONDUCTIVITY],
    },
  };
}

/** MakeItFrom, the materials database already used for A36 and 6061's limits: one page per material. */
const makeItFrom = (page: string): string => `MakeItFrom, ${page}`;

/**
 * The common materials added on 10 Dec 2026 (Ben: "the most common, so that no one really misses out"): twelve
 * more filaments a P1S prints, five metals a maker machines or buys as sheet and bar, and cast acrylic sheet. Each
 * number with the document it came from. Left out on purpose, and why: TPU (a rubber: its 9 MPa stiffness and
 * 700% stretch are far outside the straight-line, small-bend sums TestLab does), plywood, MDF and solid wood (much
 * weaker one way than another, and TestLab treats a material as the same every way unless it is printed), and
 * HDPE and acetal (no source with every number could be read).
 */
export const MORE_MATERIALS: readonly Material[] = deepFreeze([
  printedFromSheet({
    id: "pla-matte",
    name: "PLA Matte",
    plastic: "PLA Matte",
    version: "V2.0",
    density: 1.31,
    tensileModulus: [1960, 1670],
    bendingModulus: [2360, 2040],
    tensileStrength: [32, 25],
    stiffnessSays: "Young's modulus 1960 ± 90 MPa (X-Y) and 1670 ± 110 MPa (Z), ISO 527; bending modulus 2360 ± 250 MPa (X-Y) and 2040 ± 330 MPa (Z), ISO 178",
    strengthSays: "Tensile strength 32 ± 3 MPa (X-Y) and 25 ± 2 MPa (Z), ISO 527",
  }),
  printedFromSheet({
    id: "pla-silk",
    name: "PLA Silk",
    plastic: "PLA Silk",
    version: "V1.0",
    density: 1.19,
    tensileModulus: [2470, 1390],
    bendingModulus: [2220, 1880],
    tensileStrength: [35, 18],
    stiffnessSays: "Young's modulus 2470 ± 230 MPa (X-Y) and 1390 ± 120 MPa (Z), ISO 527; bending modulus 2220 ± 50 MPa (X-Y) and 1880 ± 60 MPa (Z), ISO 178",
    strengthSays: "Tensile strength 35 ± 3 MPa (X-Y) and 18 ± 2 MPa (Z), ISO 527",
    notes: ["Its layers hold together only half as well as along them (18 against 35 MPa): print it so the load runs along the layers."],
  }),
  printedFromSheet({
    id: "pla-tough",
    name: "PLA Tough",
    plastic: "PLA Tough",
    version: "V1.0",
    density: 1.26,
    tensileModulus: [2330, 2110],
    bendingModulus: [2730, 2490],
    tensileStrength: [44, 39],
    stiffnessSays: "Young's modulus 2330 ± 240 MPa (X-Y) and 2110 ± 170 MPa (Z), ISO 527; bending modulus 2730 ± 170 MPa (X-Y) and 2490 ± 110 MPa (Z), ISO 178",
    strengthSays: "Tensile strength 44 ± 2 MPa (X-Y) and 39 ± 2 MPa (Z), ISO 527",
  }),
  printedFromSheet({
    id: "pla-cf",
    name: "PLA-CF (carbon fibre)",
    plastic: "PLA-CF",
    version: "V2.0",
    density: 1.22,
    tensileModulus: [2790, 2160],
    bendingModulus: [3950, 2260],
    tensileStrength: [38, 26],
    stiffnessSays: "Young's modulus 2790 ± 120 MPa (X-Y) and 2160 ± 90 MPa (Z), ISO 527; bending modulus 3950 ± 190 MPa (X-Y) and 2260 ± 180 MPa (Z), ISO 178",
    strengthSays: "Tensile strength 38 ± 4 MPa (X-Y) and 26 ± 2 MPa (Z), ISO 527",
  }),
  printedFromSheet({
    id: "petg-cf",
    name: "PETG-CF (carbon fibre)",
    plastic: "PETG-CF",
    version: "V3.0",
    density: 1.25,
    tensileModulus: [2460, 1340],
    bendingModulus: [2910, 1560],
    tensileStrength: [35, 29],
    stiffnessSays: "Young's modulus 2460 ± 230 MPa (X-Y) and 1340 ± 150 MPa (Z), ISO 527; bending modulus 2910 ± 260 MPa (X-Y) and 1560 ± 180 MPa (Z), ISO 178",
    strengthSays: "Tensile strength 35 ± 5 MPa (X-Y) and 29 ± 4 MPa (Z), ISO 527",
  }),
  printedFromSheet({
    id: "pet-cf",
    name: "PET-CF (carbon fibre)",
    plastic: "PET-CF",
    version: "V3.0",
    density: 1.29,
    tensileModulus: [4730, 2160],
    bendingModulus: [5320, 2210],
    tensileStrength: [74, 35],
    stiffnessSays: "Young's modulus 4730 ± 260 MPa (X-Y) and 2160 ± 170 MPa (Z), ISO 527; bending modulus 5320 ± 270 MPa (X-Y) and 2210 ± 180 MPa (Z), ISO 178",
    strengthSays: "Tensile strength 74 ± 6 MPa (X-Y) and 35 ± 5 MPa (Z), ISO 527",
  }),
  printedFromSheet({
    id: "asa",
    name: "ASA",
    plastic: "ASA",
    version: "V3.0",
    density: 1.05,
    tensileModulus: [2450, 2120],
    bendingModulus: [1920, 1650],
    tensileStrength: [37, 31],
    stiffnessSays: "Young's modulus 2450 ± 270 MPa (X-Y) and 2120 ± 260 MPa (Z), ISO 527; bending modulus 1920 ± 130 MPa (X-Y) and 1650 ± 120 MPa (Z), ISO 178",
    strengthSays: "Tensile strength 37 ± 3 MPa (X-Y) and 31 ± 4 MPa (Z), ISO 527",
  }),
  printedFromSheet({
    id: "abs-gf",
    name: "ABS-GF (glass fibre)",
    plastic: "ABS-GF",
    version: "V1.0",
    density: 1.08,
    tensileModulus: [3160, 2250],
    bendingModulus: [2860, 1970],
    tensileStrength: [36, 29],
    stiffnessSays: "Young's modulus 3160 ± 170 MPa (X-Y) and 2250 ± 130 MPa (Z), ISO 527; bending modulus 2860 ± 130 MPa (X-Y) and 1970 ± 110 MPa (Z), ISO 178",
    strengthSays: "Tensile strength 36 ± 3 MPa (X-Y) and 29 ± 3 MPa (Z), ISO 527",
  }),
  printedFromSheet({
    id: "pc",
    name: "PC (polycarbonate)",
    plastic: "PC",
    version: "V2.0",
    density: 1.2,
    tensileModulus: [2110, 1450],
    bendingModulus: [2310, 1620],
    tensileStrength: [62, 56],
    stiffnessSays: "Young's modulus 2110 ± 40 MPa (X-Y) and 1450 ± 60 MPa (Z), ISO 527; bending modulus 2310 ± 70 MPa (X-Y) and 1620 ± 80 MPa (Z), ISO 178",
    strengthSays: "Tensile strength 62 ± 2 MPa (X-Y) and 56 ± 2 MPa (Z), ISO 527",
  }),
  printedFromSheet({
    id: "pa6-cf",
    name: "PA6-CF (nylon, carbon fibre)",
    plastic: "PA6-CF",
    version: "V3.0",
    density: 1.09,
    tensileModulus: [4430, 2170],
    bendingModulus: [5460, 2240],
    tensileStrength: [102, 48],
    stiffnessSays: "Young's modulus 4430 ± 310 MPa (X-Y) and 2170 ± 230 MPa (Z), ISO 527; bending modulus 5460 ± 280 MPa (X-Y) and 2240 ± 220 MPa (Z), ISO 178",
    strengthSays: "Tensile strength 102 ± 7 MPa (X-Y) and 48 ± 6 MPa (Z), ISO 527, bars annealed and dried at 80 °C for 12 h",
    notes: [DRY_NYLON],
  }),
  printedFromSheet({
    id: "pa6-gf",
    name: "PA6-GF (nylon, glass fibre)",
    plastic: "PA6-GF",
    version: "V1.0",
    density: 1.14,
    tensileModulus: [2850, 1950],
    bendingModulus: [3670, 2300],
    tensileStrength: [75, 27],
    stiffnessSays: "Young's modulus 2850 ± 260 MPa (X-Y) and 1950 ± 210 MPa (Z), ISO 527; bending modulus 3670 ± 140 MPa (X-Y) and 2300 ± 120 MPa (Z), ISO 178",
    strengthSays: "Tensile strength 75 ± 6 MPa (X-Y) and 27 ± 5 MPa (Z), ISO 527, bars annealed and dried at 80 °C for 12 h",
    notes: [DRY_NYLON, "Across its layers it is little more than a third as strong as along them (27 against 75 MPa): print it so the load runs along the layers."],
  }),
  printedFromSheet({
    id: "paht-cf",
    name: "PAHT-CF (nylon, carbon fibre)",
    plastic: "PAHT-CF",
    version: "V3.0",
    density: 1.06,
    tensileModulus: [3860, 2180],
    bendingModulus: [4230, 1820],
    tensileStrength: [92, 47],
    stiffnessSays: "Young's modulus 3860 ± 230 MPa (X-Y) and 2180 ± 130 MPa (Z), ISO 527; bending modulus 4230 ± 210 MPa (X-Y) and 1820 ± 170 MPa (Z), ISO 178",
    strengthSays: "Tensile strength 92 ± 7 MPa (X-Y) and 47 ± 5 MPa (Z), ISO 527, dry",
    notes: [DRY_NYLON, "A nylon made for heat: its sheet gives a heat deflection temperature of 194 °C at 0.45 MPa (ISO 75)."],
  }),
  {
    id: "aluminium-7075",
    name: "Aluminium 7075-T6",
    mechanical: {
      density: 2810,
      stiffness: { alongLayers: 71.7 * GPa, acrossLayers: 71.7 * GPa },
      strength: { alongLayers: 430 * MPa, acrossLayers: 430 * MPa },
      strengthKind: "yield",
      poissonsRatio: 0.33,
      printed: false,
      sources: {
        density: { document: "7075 aluminium alloy, its encyclopaedia entry", says: "Density 2.81 g/cm³" },
        stiffness: { document: "7075 aluminium alloy, its encyclopaedia entry", says: "Young's modulus 71.7 GPa (10,400 ksi)" },
        strength: { document: "7075 aluminium alloy, its encyclopaedia entry, citing ASM's material data sheet", says: "T6: yield strength of at least 430–480 MPa (63,000–69,000 psi); the lower end is used" },
        poissonsRatio: { document: "7075 aluminium alloy, its encyclopaedia entry", says: "Poisson's ratio 0.33" },
      },
      notes: ["Typical values for the T6 temper; the lowest yield strength the source gives is used, so most 7075-T6 is a little stronger."],
    },
    thermal: {
      conductivity: 130,
      source: { document: "7075 aluminium alloy, its encyclopaedia entry", says: "Thermal conductivity 130–150 W/m⋅K; the lower end is used" },
      notes: ["The source gives a range; the lower end is used, so heat may really spread a little better than shown."],
      limits: {
        softens: 200,
        softensSource: { document: makeItFrom("7075-T6 aluminum"), says: "Maximum temperature, mechanical: 200 °C" },
        melts: 480,
        meltsSource: { document: makeItFrom("7075-T6 aluminum"), says: "Melting onset (solidus) 480 °C" },
      },
    },
  },
  {
    id: "aluminium-5052",
    name: "Aluminium 5052-H32 (sheet)",
    mechanical: {
      density: 2700,
      stiffness: { alongLayers: 68 * GPa, acrossLayers: 68 * GPa },
      strength: { alongLayers: 180 * MPa, acrossLayers: 180 * MPa },
      strengthKind: "yield",
      poissonsRatio: 0.33,
      printed: false,
      sources: {
        density: { document: makeItFrom("5052-H32 aluminum"), says: "Density 2.7 g/cm³" },
        stiffness: { document: makeItFrom("5052-H32 aluminum"), says: "Elastic (Young's, tensile) modulus 68 GPa" },
        strength: { document: makeItFrom("5052-H32 aluminum"), says: "Tensile strength: yield (proof) 180 MPa" },
        poissonsRatio: { document: makeItFrom("5052-H32 aluminum"), says: "Poisson's ratio 0.33" },
      },
      notes: ["The common bendable sheet aluminium; values for the H32 temper (other tempers are softer or harder)."],
    },
    thermal: {
      conductivity: 140,
      source: { document: makeItFrom("5052-H32 aluminum"), says: "Thermal conductivity 140 W/m-K" },
      notes: ["A typical figure near room temperature, to two figures."],
      limits: {
        softens: 190,
        softensSource: { document: makeItFrom("5052-H32 aluminum"), says: "Maximum temperature, mechanical: 190 °C" },
        melts: 610,
        meltsSource: { document: makeItFrom("5052-H32 aluminum"), says: "Melting onset (solidus) 610 °C" },
      },
    },
  },
  {
    id: "stainless-304",
    name: "Stainless steel 304",
    mechanical: {
      density: 7900,
      stiffness: { alongLayers: 200 * GPa, acrossLayers: 200 * GPa },
      strength: { alongLayers: 205 * MPa, acrossLayers: 205 * MPa },
      strengthKind: "yield",
      poissonsRatio: 0.28,
      printed: false,
      sources: {
        density: { document: "SAE 304 stainless steel, its encyclopaedia entry, citing MIL-HDBK-5J (2003)", says: "Density 7,900 kg/m³ (0.286 lb/cu in)" },
        stiffness: { document: makeItFrom("AISI 304 (S30400) stainless steel"), says: "Elastic (Young's, tensile) modulus 200 GPa" },
        strength: { document: "ASTM A240/A240M, Type 304 plate, sheet and strip, annealed (the standard's minimum)", says: "Minimum yield strength 205 MPa (30 ksi)" },
        poissonsRatio: { document: makeItFrom("AISI 304 (S30400) stainless steel"), says: "Poisson's ratio 0.28" },
      },
      notes: ["The yield strength is the standard's minimum for annealed 304; bent or cold-worked 304 is much stronger, so this is the safe side."],
    },
    thermal: {
      conductivity: 16,
      source: { document: makeItFrom("AISI 304 (S30400) stainless steel"), says: "Thermal conductivity 16 W/m-K" },
      notes: ["Stainless steel moves heat about three times worse than plain steel: a hot spot stays hot."],
      limits: {
        softens: 710,
        softensSource: { document: makeItFrom("AISI 304 (S30400) stainless steel"), says: "Maximum temperature, mechanical: 710 °C" },
        melts: 1400,
        meltsSource: { document: makeItFrom("AISI 304 (S30400) stainless steel"), says: "Melting onset (solidus) 1400 °C" },
      },
    },
  },
  {
    id: "brass-c360",
    name: "Brass (C360 free-cutting)",
    mechanical: {
      density: 0.307 * LB_PER_CUBIC_INCH,
      stiffness: { alongLayers: 100 * GPa, acrossLayers: 100 * GPa },
      strength: { alongLayers: 124 * MPa, acrossLayers: 124 * MPa },
      strengthKind: "yield",
      poissonsRatio: 0.31,
      printed: false,
      sources: {
        density: { document: "Metal Suppliers Online, C36000 copper alloys material property data sheet", says: "Density 0.307 lb / cu. in." },
        stiffness: { document: makeItFrom("UNS C36000 (CW603N) free-cutting brass"), says: "Elastic (Young's, tensile) modulus 100 GPa" },
        strength: { document: "Smith Metal Centres, C36000 product datasheet", says: "Yield strength 124 - 310 MPa, dependent on temper; the lowest is used" },
        poissonsRatio: { document: makeItFrom("UNS C36000 (CW603N) free-cutting brass"), says: "Poisson's ratio 0.31" },
      },
      notes: ["The yield strength is the lowest of its tempers (soft brass); harder bar is up to two and a half times stronger."],
    },
    thermal: {
      conductivity: 120,
      source: { document: makeItFrom("UNS C36000 (CW603N) free-cutting brass"), says: "Thermal conductivity 120 W/m-K" },
      notes: ["A typical figure near room temperature, to two figures."],
      limits: {
        softens: 120,
        softensSource: { document: makeItFrom("UNS C36000 (CW603N) free-cutting brass"), says: "Maximum temperature, mechanical: 120 °C" },
        melts: 890,
        meltsSource: { document: makeItFrom("UNS C36000 (CW603N) free-cutting brass"), says: "Melting onset (solidus) 890 °C" },
      },
    },
  },
  {
    id: "copper-c110",
    name: "Copper (C110)",
    mechanical: {
      density: 0.322 * LB_PER_CUBIC_INCH,
      stiffness: { alongLayers: 17_000_000 * PSI, acrossLayers: 17_000_000 * PSI },
      strength: { alongLayers: 10_000 * PSI, acrossLayers: 10_000 * PSI },
      strengthKind: "yield",
      poissonsRatio: 0.355,
      printed: false,
      sources: {
        density: { document: "Copper Development Association, alloy C11000", says: "Density 0.322 lb/cu in. at 68 °F" },
        stiffness: { document: "Copper Development Association, alloy C11000", says: "Modulus of elasticity in tension 17000 ksi" },
        strength: { document: "Copper Development Association, alloy C11000 (rod, annealed OS050 and as hot rolled M20, 1 in)", says: "Yield strength (0.5% extension under load) 10 ksi, typical; the lowest of any temper listed" },
        poissonsRatio: { document: "The Engineering ToolBox, Poisson's ratio table", says: "Copper 0.355" },
      },
      notes: ["The yield strength is soft (annealed) copper's typical figure, the lowest listed; hard-drawn copper is several times stronger."],
    },
    thermal: {
      conductivity: 226 * BTU_CONDUCTIVITY,
      source: { document: "Copper Development Association, alloy C11000", says: "Thermal conductivity 226 Btu/sq ft/ft hr/°F at 68 °F" },
      notes: ["Copper moves heat better than any other material in the library, about 2.3 times as well as aluminium 6061.", "No working-temperature limit for it could be read, so a hot answer gets no softening warning (it melts from 1065 °C)."],
    },
  },
  {
    id: "acrylic",
    name: "Acrylic (cast PMMA sheet)",
    mechanical: {
      density: 1200,
      stiffness: { alongLayers: 3.2 * GPa, acrossLayers: 3.2 * GPa },
      strength: { alongLayers: 71 * MPa, acrossLayers: 71 * MPa },
      strengthKind: "tensile",
      poissonsRatio: 0.37,
      printed: false,
      sources: {
        density: { document: makeItFrom("polymethylmethacrylate (PMMA, acrylic)"), says: "Density 1.2 g/cm³" },
        stiffness: { document: makeItFrom("polymethylmethacrylate (PMMA, acrylic)"), says: "Elastic (Young's, tensile) modulus 3.2 GPa" },
        strength: { document: makeItFrom("polymethylmethacrylate (PMMA, acrylic)"), says: "Tensile strength: ultimate (UTS) 71 MPa" },
        poissonsRatio: { document: "Cantrell et al., Table II, for ABS (cited on ABS)", says: "Assumed 0.37 from ABS (0.36 to 0.38), another stiff glassy plastic: no figure for acrylic could be read" },
      },
      notes: [
        "Acrylic snaps without bending first, and a scratch, a sharp corner or a laser-cut edge can start a crack well below this strength: keep a big safety factor.",
        "Strength is where a test bar broke when pulled, not a safe working limit.",
        "Poisson's ratio is assumed, not measured for acrylic; it changes the bend only a little.",
      ],
    },
    thermal: {
      conductivity: 0.19,
      source: { document: makeItFrom("polymethylmethacrylate (PMMA, acrylic)"), says: "Thermal conductivity 0.19 W/m-K" },
      notes: ["Acrylic softens near 100 °C and gives off fumes long before it burns."],
      limits: {
        softens: 96,
        softensSource: { document: makeItFrom("polymethylmethacrylate (PMMA, acrylic)"), says: "Heat deflection temperature at 1.82 MPa: 96 °C (the heavier load: the lighter load's figure isn't given)" },
        melts: 180,
        meltsSource: { document: makeItFrom("polymethylmethacrylate (PMMA, acrylic)"), says: "Melting onset (solidus) 180 °C" },
      },
    },
  },
] satisfies Material[]);

/** Every material in the library, in the order a choice lists them: the five starters, then the common ones. */
const ALL_MATERIALS: readonly Material[] = Object.freeze([...STARTER_MATERIALS, ...MORE_MATERIALS]);

/**
 * What is wrong with a material's mechanical numbers, in words; empty when
 * nothing is. Every number finite and above 0; Poisson's ratio from 0 up
 * to but not including 0.5 (at 0.5 a solid can't change its volume and the
 * solver's sums divide by zero; below 0 is real only for special lattices).
 */
export function mechanicalProblems(m: Mechanical): string[] {
  const out: string[] = [];
  const positive = (x: number, what: string): void => {
    if (!Number.isFinite(x) || x <= 0) out.push(`${what} must be a number above 0.`);
  };
  positive(m.density, "Density");
  positive(m.stiffness.alongLayers, "Stiffness along the layers");
  positive(m.stiffness.acrossLayers, "Stiffness across the layers");
  positive(m.strength.alongLayers, "Strength along the layers");
  positive(m.strength.acrossLayers, "Strength across the layers");
  if (!Number.isFinite(m.poissonsRatio) || m.poissonsRatio < 0 || m.poissonsRatio >= 0.5) out.push("Poisson's ratio must be from 0 up to, but not including, 0.5.");
  if (!m.printed && (m.stiffness.alongLayers !== m.stiffness.acrossLayers || m.strength.alongLayers !== m.strength.acrossLayers)) out.push("A material that isn't printed is the same both ways.");
  return out;
}

/**
 * What is wrong with a material's thermal numbers, in words; empty when
 * nothing is. The conductivity finite and within the kernel's heat test's
 * range, MIN_CONDUCTIVITY to MAX_CONDUCTIVITY W/(m·K) (still air is about
 * 0.026, copper about 400).
 */
export function thermalProblems(t: Thermal): string[] {
  if (!Number.isFinite(t.conductivity) || t.conductivity < MIN_CONDUCTIVITY || t.conductivity > MAX_CONDUCTIVITY)
    return [`Thermal conductivity must be from ${MIN_CONDUCTIVITY} to ${MAX_CONDUCTIVITY} W/(m·K).`];
  const l = t.limits;
  if (l === undefined) return [];
  const out: string[] = [];
  if (!Number.isFinite(l.softens) || l.softens <= ABSOLUTE_ZERO) out.push("The temperature it softens at must be a number above −273.15 °C.");
  if (!Number.isFinite(l.melts) || l.melts <= ABSOLUTE_ZERO) out.push("The temperature it melts at must be a number above −273.15 °C.");
  if (out.length === 0 && !(l.softens < l.melts)) out.push("It must soften below the temperature it melts at.");
  return out;
}

/** Absolute zero, °C: no temperature is at or below it. */
const ABSOLUTE_ZERO = -273.15;

/** The least and most thermal conductivity the kernel's heat test takes, W/(m·K). */
export const MIN_CONDUCTIVITY = 0.001;
export const MAX_CONDUCTIVITY = 10_000;

/** The weaker way of a material: the stiffness and strength TestLab uses until it knows the build direction. */
export function weakerWay(m: Mechanical): { stiffness: number; strength: number } {
  return { stiffness: Math.min(m.stiffness.alongLayers, m.stiffness.acrossLayers), strength: Math.min(m.strength.alongLayers, m.strength.acrossLayers) };
}

const library: MaterialLibrary = {
  all: () => ALL_MATERIALS,
  get: (id) => ALL_MATERIALS.find((m) => m.id === id),
};

/** The materials library: the starter materials and the common ones (a project's own materials come with step 66, I3). */
export function materialLibrary(): MaterialLibrary {
  return library;
}
