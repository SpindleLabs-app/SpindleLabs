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

/** The maker's sheets for the three printed plastics: specimens printed at 100% infill, tested to ISO 527 (tension) and ISO 178 (bending). */
const sheet = (plastic: string, version: string): string => `Maker's technical data sheet ${version} for a ${plastic} filament (printed test bars, 100% infill)`;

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
  all: () => STARTER_MATERIALS,
  get: (id) => STARTER_MATERIALS.find((m) => m.id === id),
};

/** The materials library: the starter materials (a project's own materials come with step 66, I3). */
export function materialLibrary(): MaterialLibrary {
  return library;
}
