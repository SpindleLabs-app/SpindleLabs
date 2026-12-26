// TestLab's data (step T1): the studies the project keeps, choices only,
// never results and never Design's geometry. A study points at a Design
// body and at its faces by their stable names (core references), so a
// design edit flows straight through: every time TestLab shows, the names
// are looked up again on the body as it is now (faces.ts), and a name the
// edit took away is said in words on the load or hold that kept it, never
// dropped. Every edit here is a pure function returning new data, recorded
// by the page as one undo step.

import { MM_PER_INCH, NewerFormatError, materialLibrary, type BodyReference, type StableId } from "@fission/core";
import { HEAT_ID_KINDS, heatFaces, newCooler, newHeater, newHeatStudy, newHeld, newOthers, readHeatParts, removeHeatGroup, setHeatMaterial, type HeatStudy } from "./heat-study.ts";
import { aimFaces, aimRefusal, aimWords, mapAimFaces, readAim, wrapAround, type Aim } from "./aim.ts";
import { materialVersionRefusal } from "./materials.ts";
import { bodyNamed, isObject, isRef, onFaces, pickKey, readFaces, samePick, toggled, without, type HeldFace, type PickKey } from "./picks.ts";

export type { HeldFace } from "./picks.ts";

/** Standard gravity, m/s²: a mass of m kg hanging weighs m × G newtons (the defined value, CGPM 1901). */
export const G = 9.80665;

/** Which way a force pushes, by name: square into the face it is on, or along a world axis ("down" is −Z, the way gravity pulls in Design). */
export type Direction = "into" | "down" | "up" | "+x" | "-x" | "+y" | "-y";

/** The named directions in the order offered: square into the face first, the way a new load pushes (Ben, 11 Dec). */
export const DIRECTIONS: readonly Direction[] = ["into", "down", "up", "+x", "-x", "+y", "-y"];

export const DIRECTION_WORDS: Readonly<Record<Direction, string>> = {
  into: "square into the face",
  down: "down",
  up: "up",
  "+x": "along +X",
  "-x": "along −X",
  "+y": "along +Y",
  "-y": "along −Y",
};

/**
 * How a load's amount is typed (H5c adds kN, lbf, lb, MPa, bar and psi): a force (N, kN, lbf), a mass hanging (kg, lb:
 * turned into newtons by G), or a pressure (kPa, MPa, bar, psi: always square into the face).
 */
export type LoadUnit = "N" | "kN" | "lbf" | "kg" | "lb" | "kPa" | "MPa" | "bar" | "psi";

export const UNITS: readonly LoadUnit[] = ["N", "kN", "lbf", "kg", "lb", "kPa", "MPa", "bar", "psi"];

/** The units a version 5 or older file could hold. */
export const V5_UNITS: readonly LoadUnit[] = ["N", "kg", "kPa"];

/** Each unit as the panel's choice says it: short, so the panel never grows past a phone's width (H5b's lesson). */
export const UNIT_WORDS: Readonly<Record<LoadUnit, string>> = {
  N: "N",
  kN: "kN",
  lbf: "lbf",
  kg: "kg hanging",
  lb: "lb hanging",
  kPa: "kPa pressure",
  MPa: "MPa pressure",
  bar: "bar pressure",
  psi: "psi pressure",
};

/** A pound is 0.45359237 kg exactly (the international yard and pound agreement, 1959). */
export const KG_PER_LB = 0.45359237;

/** A pound-force is a pound's weight under standard gravity: 0.45359237 × 9.80665 = 4.4482216152605 N exactly. */
export const N_PER_LBF = KG_PER_LB * 9.80665;

/** Kilopascals in one unit of each pressure: a psi is a pound-force on a square inch, 4.4482216152605 N / 645.16 mm² = 6.894757… kPa; a bar is 100 kPa by definition. */
export const KPA_PER: Readonly<Record<"kPa" | "MPa" | "bar" | "psi", number>> = { kPa: 1, MPa: 1000, bar: 100, psi: (N_PER_LBF / (MM_PER_INCH * MM_PER_INCH)) * 1000 };

/** Newtons in one unit of each force typed directly. */
export const N_PER: Readonly<Record<"N" | "kN" | "lbf", number>> = { N: 1, kN: 1000, lbf: N_PER_LBF };

/** Kilograms in one unit of each mass hanging. */
export const KG_PER: Readonly<Record<"kg" | "lb", number>> = { kg: 1, lb: KG_PER_LB };

/** What kind of amount a unit is: a force, a mass hanging, or a pressure. */
export function unitKind(unit: LoadUnit): "force" | "mass" | "pressure" {
  return unit in N_PER ? "force" : unit in KG_PER ? "mass" : "pressure";
}

/** Whether the unit is a pressure's (always square into its faces). */
export const isPressure = (unit: LoadUnit): boolean => unitKind(unit) === "pressure";

/** Faces held fixed in place. */
export interface Fixture {
  id: string;
  faces: HeldFace[];
}

/**
 * A push on faces: an amount in its unit and a direction, by name or (H5c, version 6) aimed along an edge, square to a
 * face or at an angle (aim.ts). A pressure is always square into its faces.
 */
export interface Load {
  id: string;
  faces: HeldFace[];
  amount: number;
  unit: LoadUnit;
  direction: Direction | Aim;
  /** H5j (version 7): the load case it belongs to, by the case's id; present exactly when its study has `cases`. */
  case?: string;
}

/**
 * H5j (version 7): one load case of a stress study ("Books on it", "Someone leans on it"): its own loads (each load's
 * `case`), the study's holds, material and mesh. Each case is run on its own; "both at once" is a case of its own,
 * never added up silently.
 */
export interface LoadCase {
  id: string;
  name: string;
}

/** The longest a load case's name may be, in characters (it heads the panel, so a phone's width matters). */
export const MAX_CASE_NAME = 40;

/** How fine the mesh is asked to be: heat-mesh.ts turns it into the size sent (heat since H4f, stress since H4g). */
export type MeshSize = "coarse" | "normal" | "fine";

export const MESH_SIZES: readonly MeshSize[] = ["coarse", "normal", "fine"];

/** One static stress study on one Design body (a heat study is heat-study.ts's `HeatStudy`). */
export interface Study {
  id: string;
  name: string;
  kind: "static";
  /** The body by its stable reference and the name Design showed it by when picked ("Body 1"); null until one is picked. */
  body: { ref: BodyReference; label: string } | null;
  /** What the part is made of, by the materials library's id ("pla"); null until chosen (T2: bodies have no material of their own yet, so it is asked once). */
  material: string | null;
  fixtures: Fixture[];
  loads: Load[];
  mesh: MeshSize;
  /**
   * Other bodies joined to `body` for this test only (version 3, Ben 2026-11-19): "all" for every body Design shows at
   * the time of each look-up and Run (so a body made later joins too), or the chosen ones by stable reference with the
   * name they were picked by. Never changes the design: the kernel joins them into one part each time the study is
   * looked up or run (join.ts). Absent or null: `body` alone.
   */
  joined?: JoinedBodies | null;
  /**
   * H5j (version 7): the study's load cases, in order, two or more; absent when it has one (every load is then the
   * study's one case, as before version 7). Every load names one of them in `case`.
   */
  cases?: LoadCase[];
}

/** A body joined for a test, as a study keeps it. */
export interface JoinedBody {
  ref: BodyReference;
  label: string;
}

/** What a study joins to its body: every body shown, or the ones chosen (never empty, never its own body, each once). */
export type JoinedBodies = "all" | JoinedBody[];

/** A study of either kind, told apart by `kind`: "static" (stress) or "heat". */
export type TestStudy = Study | HeatStudy;

/** Whether the study is a stress study. */
export const isStress = (s: TestStudy): s is Study => s.kind === "static";

/** What the project keeps for TestLab (project.workspaces.simulate). */
export interface TestLabData {
  version: 9;
  /** Stress and heat studies in one list, in the order they were made. */
  studies: TestStudy[];
  /** The next number for an id (study-n, fixture-n, load-n, held-n, heater-n, cooler-n), never reused. */
  nextId: number;
}

/**
 * 1: T1 (no material); 2: T2, a study's material (version 1 reads as "not chosen"); 3: bodies joined for a test
 * (`Study.joined`; older versions read as none); 4: H4b, heat studies (`HeatStudy`, kind "heat") beside the stress
 * ones (every study of an older version is a stress study, kind "static", and reads unchanged); 5: H5b, a heat study's
 * cooling on every other face (`Cooler.others`) and four more fluids (closed box, windy, fan heatsink, oil); version 4
 * reads unchanged; 6: H5c, more load units (kN, lbf, lb, MPa, bar, psi) and a load aimed along an edge, square to a
 * face or at an angle (aim.ts); version 5 reads unchanged; 7: H5j, a stress study's load cases (`Study.cases`,
 * `Load.case`); version 6 reads unchanged (one case); 8: the common materials (core's `MORE_MATERIALS`: twelve more
 * filaments, five metals and acrylic, 10 Dec 2026) may be a study's; version 7 reads unchanged, and a study of an
 * older version made of one of them is refused (`materialVersionRefusal`), since no SpindleLabs that wrote it had them; 9: each picked face
 * keeps the body it was picked on (`HeldFace.body`), so one whose name an edit moved to another body is asked for again,
 * never followed there; an older version's picks get theirs where it is sure (`placedPicks`).
 */
export const TESTLAB_VERSION = 9;

/** The biggest amount a box takes, in its kind's own unit (`amountRefusal`): 1,000,000 N (about 100 tonnes hanging), 1,000,000 kg or 1,000,000 kPa (1 GPa). */
export const MAX_AMOUNT = 1_000_000;

export const emptyTestLab = (): TestLabData => ({ version: 9, studies: [], nextId: 1 });

/** Every kind of id TestLab's counter gives. */
const ID_KINDS = ["study", "fixture", "load", "case", ...HEAT_ID_KINDS] as const;
const ID_PATTERN = new RegExp(`^(${ID_KINDS.join("|")})-\\d+$`);

/**
 * The project's TestLab data, checked: nothing there yet is an empty
 * TestLab; data from a newer SpindleLabs, or that breaks a rule (a load
 * with no usable amount, a pressure not square into its faces, two items
 * with one id), is refused in words, never opened half-read.
 */
export function readTestLab(data: unknown): TestLabData {
  if (data === undefined || data === null) return emptyTestLab();
  if (!isObject(data)) throw new Error("TestLab's data is not an object");
  if (typeof data.version !== "number" || !Number.isInteger(data.version)) throw new Error("TestLab's data has no version");
  if (data.version > TESTLAB_VERSION) throw new NewerFormatError(`TestLab's data is version ${data.version}, from a newer SpindleLabs; this one reads up to version ${TESTLAB_VERSION}`);
  if (data.version < 1) throw new Error(`TestLab's data version ${data.version} is not one SpindleLabs ever wrote`);
  if (typeof data.nextId !== "number" || !Number.isInteger(data.nextId) || data.nextId < 1) throw new Error("TestLab's id counter is not a whole number from 1");
  if (!Array.isArray(data.studies)) throw new Error("TestLab's studies are not a list");
  const ids = new Set<string>();
  const own = (id: unknown, where: string): string => {
    if (typeof id !== "string" || !ID_PATTERN.test(id)) throw new Error(`${where} has no usable id`);
    if (ids.has(id)) throw new Error(`${where}: the id ${id} is used twice`);
    if (Number(id.split("-")[1]) >= (data.nextId as number)) throw new Error(`${where}: the id ${id} is not below the counter`);
    ids.add(id);
    return id;
  };
  const studies = data.studies.map((s, i): TestStudy => {
    const where = `TestLab's study ${i + 1}`;
    if (!isObject(s)) throw new Error(`${where} is not an object`);
    const id = own(s.id, where);
    if (!id.startsWith("study-")) throw new Error(`${where}'s id ${id} is not a study's`);
    if (typeof s.name !== "string" || s.name.trim() === "") throw new Error(`${where} has no name`);
    if (s.kind === "heat" && (data.version as number) < 4) throw new Error(`${where} is a heat study, which TestLab's data version ${data.version} never held`);
    if (s.kind !== "static" && s.kind !== "heat") throw new Error(`${where} is a ${String(s.kind)} study, which this SpindleLabs can't read`);
    let body: Study["body"] = null;
    if (s.body !== null) {
      if (!isObject(s.body) || !isRef(s.body.ref, "body") || typeof s.body.label !== "string") throw new Error(`${where}'s body is not a body reference with a name`);
      body = { ref: { kind: "body", id: (s.body.ref as Record<string, unknown>).id as StableId }, label: s.body.label };
    }
    if (!MESH_SIZES.includes(s.mesh as MeshSize)) throw new Error(`${where}'s mesh size ${String(s.mesh)} is not coarse, normal or fine`);
    if (s.kind === "heat") {
      const parts = readHeatParts(s, where, own, data.version as number);
      const joined = readJoined(s.joined, body, where);
      return { id, name: s.name, kind: "heat", body, ...parts, mesh: s.mesh as MeshSize, ...(joined !== null ? { joined } : {}) };
    }
    if (!Array.isArray(s.fixtures) || !Array.isArray(s.loads)) throw new Error(`${where}'s holds or loads are not a list`);
    const cases = readCases(s.cases, where, data.version as number, own);
    const fixtures = s.fixtures.map((f, k): Fixture => {
      const at = `${where}, hold ${k + 1}`;
      if (!isObject(f)) throw new Error(`${at} is not an object`);
      const fid = own(f.id, at);
      if (!fid.startsWith("fixture-")) throw new Error(`${at}'s id ${fid} is not a hold's`);
      return { id: fid, faces: readFaces(f.faces, at, data.version as number) };
    });
    const loads = s.loads.map((l, k): Load => {
      const at = `${where}, load ${k + 1}`;
      if (!isObject(l)) throw new Error(`${at} is not an object`);
      const lid = own(l.id, at);
      if (!lid.startsWith("load-")) throw new Error(`${at}'s id ${lid} is not a load's`);
      const v6 = (data.version as number) >= 6;
      if (!(v6 ? UNITS : V5_UNITS).includes(l.unit as LoadUnit)) throw new Error(`${at} is in ${String(l.unit)}, not ${(v6 ? UNITS : V5_UNITS).join(", ")}`);
      let direction: Direction | Aim;
      if (v6 && isObject(l.direction)) direction = readAim(l.direction, at, data.version as number);
      else if (DIRECTIONS.includes(l.direction as Direction)) direction = l.direction as Direction;
      else throw new Error(`${at} pushes ${isObject(l.direction) ? "by an aim, which TestLab's data before version 6 never held" : String(l.direction)}, not a direction TestLab knows`);
      const unit = l.unit as LoadUnit;
      const why = amountRefusal(l.amount as number, unit);
      if (typeof l.amount !== "number" || why !== null) throw new Error(`${at}: ${why ?? "its amount is not a number"}`);
      if (isPressure(unit) && direction !== "into") throw new Error(`${at} is a pressure, which only pushes square into its faces`);
      if (l.case !== undefined && cases === null) throw new Error(`${at} names a load case, but ${(data.version as number) < 7 ? `TestLab's data version ${data.version} never held them` : "its study has none"}`);
      if (cases !== null && !cases.some((c) => c.id === l.case)) throw new Error(`${at} is in no load case of its study`);
      return { id: lid, faces: readFaces(l.faces, at, data.version as number), amount: l.amount, unit, direction, ...(cases !== null ? { case: l.case as string } : {}) };
    });
    let material: string | null = null;
    if ((data.version as number) >= 2) {
      if (s.material !== null && typeof s.material !== "string") throw new Error(`${where}'s material is not a material's name`);
      if (typeof s.material === "string" && materialLibrary().get(s.material)?.mechanical === undefined) throw new Error(`${where} is made of ${s.material}, which is not in this SpindleLabs's materials library`);
      const older = typeof s.material === "string" ? materialVersionRefusal(s.material, data.version as number) : null;
      if (older !== null) throw new Error(`${where}: ${older}`);
      material = s.material as string | null;
    }
    const joined = (data.version as number) >= 3 ? readJoined(s.joined, body, where) : null;
    return { id, name: s.name, kind: "static", body, material, fixtures, loads, mesh: s.mesh as MeshSize, ...(joined !== null ? { joined } : {}), ...(cases !== null ? { cases } : {}) };
  });
  return { version: 9, studies: (data.version as number) < 9 ? studies.map(placedPicks) : studies, nextId: data.nextId };
}

/** The study with every face it keeps (holds, loads, the faces loads are aimed by, heat groups) changed by `to`. */
export function mapFaces<S extends TestStudy>(study: S, to: (f: HeldFace) => HeldFace): S {
  const on = <T extends { faces: HeldFace[] }>(g: T): T => ({ ...g, faces: g.faces.map(to) });
  const s: TestStudy = study;
  if (s.kind === "heat") return { ...s, held: s.held.map(on), heated: s.heated.map(on), cooled: s.cooled.map(on) } as TestStudy as S;
  return { ...s, fixtures: s.fixtures.map(on), loads: s.loads.map((l) => ({ ...on(l), direction: mapAimFaces(l.direction, to) })) } as TestStudy as S;
}

/**
 * A study from before version 9 with each pick given the body it was picked on. Picks of a study testing one body are on
 * it. On joined bodies each was called by its body ("Top face of Body 2"), or by the face alone when picked before the
 * join, on the study's own body; one that names no body the study keeps (all bodies joined keeps only its own) stays
 * without, and is only followed while its words still place it (picks.ts `offItsBody`).
 */
function placedPicks(s: TestStudy): TestStudy {
  const own = s.body;
  if (own === null) return s;
  const bodies = [own, ...(Array.isArray(s.joined) ? s.joined : [])];
  return mapFaces(s, (f) => {
    if (!s.joined || !f.label.includes(" of ")) return { ...f, body: own.ref };
    const named = bodyNamed(f.label, bodies.map((b) => b.label));
    return named === null ? f : { ...f, body: bodies.find((b) => b.label === named)!.ref };
  });
}

/** A stress study's load cases as version 7 keeps them, checked: none (absent), or two or more, each with its own id and a name no other case has. */
function readCases(x: unknown, where: string, version: number, own: (id: unknown, where: string) => string): LoadCase[] | null {
  if (x === undefined) return null;
  if (version < 7) throw new Error(`${where} has load cases, which TestLab's data version ${version} never held`);
  if (!Array.isArray(x) || x.length < 2) throw new Error(`${where}'s load cases are not a list of two or more (one case is kept as none)`);
  const names = new Set<string>();
  return x.map((c, i): LoadCase => {
    const at = `${where}, load case ${i + 1}`;
    if (!isObject(c)) throw new Error(`${at} is not an object`);
    const cid = own(c.id, at);
    if (!cid.startsWith("case-")) throw new Error(`${at}'s id ${cid} is not a load case's`);
    const why = typeof c.name === "string" ? caseNameRefusal(c.name) : "it has no name";
    if (why !== null || c.name !== (c.name as string).trim()) throw new Error(`${at}: ${why ?? "its name starts or ends with a space"}`);
    const key = (c.name as string).toLowerCase();
    if (names.has(key)) throw new Error(`${at}: the name ${c.name as string} is used by two load cases`);
    names.add(key);
    return { id: cid, name: c.name as string };
  });
}

/** A study's joined bodies as version 3 keeps them, checked: none (absent or null), "all", or a list of other bodies each once. */
function readJoined(x: unknown, body: Study["body"], where: string): JoinedBodies | null {
  if (x === undefined || x === null) return null;
  if (body === null) throw new Error(`${where} joins bodies but tests no body`);
  if (x === "all") return "all";
  if (!Array.isArray(x) || x.length === 0) throw new Error(`${where}'s joined bodies are not "all" or a list of bodies`);
  const seen = new Set<string>([body.ref.id]);
  return x.map((b, i) => {
    if (!isObject(b) || !isRef(b.ref, "body") || typeof b.label !== "string") throw new Error(`${where}'s joined body ${i + 1} is not a body reference with a name`);
    const id = (b.ref as Record<string, unknown>).id as StableId;
    if (seen.has(id)) throw new Error(`${where} joins ${b.label} twice, or to itself`);
    seen.add(id);
    return { ref: { kind: "body", id }, label: b.label };
  });
}

/** The amount in the unit its kind is capped in: newtons for a force, kilograms for a mass hanging, kilopascals for a pressure. */
function inCapUnit(amount: number, unit: LoadUnit): number {
  const k = unitKind(unit);
  return amount * (k === "force" ? N_PER[unit as keyof typeof N_PER] : k === "mass" ? KG_PER[unit as keyof typeof KG_PER] : KPA_PER[unit as keyof typeof KPA_PER]);
}

/** Each kind's cap, said in words: what MAX_AMOUNT means for it. */
const CAP_WORDS = { force: "1,000,000 N (about 224,809 lbf)", mass: "1,000,000 kg (about 2,204,623 lb)", pressure: "1,000,000 kPa (1,000 MPa, about 145,038 psi)" } as const;

/**
 * Why an amount can't be a load's in `unit` (N when not said), in words; null when it can. Above 0 and at most
 * MAX_AMOUNT of its kind's own unit: 1,000,000 N for a force (N, kN, lbf), 1,000,000 kg for a mass hanging (kg, lb),
 * 1,000,000 kPa for a pressure (kPa, MPa, bar, psi), the caps of TestLab data version 5 kept; 0 pushes nothing.
 */
export function amountRefusal(amount: number, unit: LoadUnit = "N"): string | null {
  if (!Number.isFinite(amount)) return "Type the load as a number.";
  if (amount <= 0) return "A load must be more than 0: to push the other way, change its direction.";
  if (inCapUnit(amount, unit) > MAX_AMOUNT) return `A load can be at most ${CAP_WORDS[unitKind(unit)]}.`;
  return null;
}

/** A load's force in newtons: N, kN and lbf as typed by their size, kg and lb × G; a pressure has no single force (it depends on the area), so null. */
export function newtons(load: Pick<Load, "amount" | "unit">): number | null {
  const k = unitKind(load.unit);
  if (k === "force") return load.amount * N_PER[load.unit as keyof typeof N_PER];
  if (k === "mass") return load.amount * KG_PER[load.unit as keyof typeof KG_PER] * G;
  return null;
}

/** A pressure load's pressure in kilopascals; null for a force. */
export function kilopascals(load: Pick<Load, "amount" | "unit">): number | null {
  return isPressure(load.unit) ? load.amount * KPA_PER[load.unit as keyof typeof KPA_PER] : null;
}

/** A number of kilopascals in words, three significant figures ("68.9 kPa", "1,000 kPa"). */
export function kpaWords(k: number): string {
  return `${Number(k.toPrecision(3)).toLocaleString("en", { maximumSignificantDigits: 3 })} kPa`;
}

/** A load's amount as typed, in words, with newtons or kilopascals beside it when typed in another unit: "5 kg hanging (49.0 N)", "2 kN (2,000 N)", "10 psi (68.9 kPa)", "12 N". */
export function amountWords(load: Pick<Load, "amount" | "unit">): string {
  const amount = load.amount.toLocaleString("en", { maximumFractionDigits: 6 });
  const k = unitKind(load.unit);
  const hanging = k === "mass" ? " hanging" : "";
  if (k === "pressure") return load.unit === "kPa" ? `${amount} kPa` : `${amount} ${load.unit} (${kpaWords(kilopascals(load)!)})`;
  return load.unit === "N" ? `${amount} N` : `${amount} ${load.unit}${hanging} (${newtonWords(newtons(load)!)})`;
}

/** Which way a load pushes, in words: a named direction's, or an aim's (aim.ts, with the faces `held`). */
export function directionWords(direction: Direction | Aim, held: readonly HeldFace[] = []): string {
  return typeof direction === "string" ? DIRECTION_WORDS[direction] : aimWords(direction, held);
}

/** A number of newtons in words: whole newtons from 100 N, else three significant figures ("49.0 N", "1,200 N"). */
export function newtonWords(n: number): string {
  return Math.abs(n) >= 100 ? `${Math.round(n).toLocaleString("en")} N` : `${n.toPrecision(3)} N`;
}

/** What a load does, in words: "5 kg hanging (49.0 N) down on 1 face". */
export function loadWords(load: Load, held: readonly HeldFace[] = []): string {
  const n = load.faces.length;
  if (isPressure(load.unit)) return `${amountWords(load)} pressure${n === 0 ? onFaces(0) : `, square into ${n.toLocaleString("en")} ${n === 1 ? "face" : "faces"}`}`;
  return `${amountWords(load)} ${directionWords(load.direction, held)}${onFaces(n)}`;
}

const take = (data: TestLabData, kind: (typeof ID_KINDS)[number]): [string, TestLabData] => [`${kind}-${data.nextId}`, { ...data, nextId: data.nextId + 1 }];

const withStudy = (data: TestLabData, study: TestStudy): TestLabData => ({ ...data, studies: data.studies.map((s) => (s.id === study.id ? study : s)) });

/** A new study of `body` (or of none yet), named "Study n" by the next free number, with one empty hold and no loads. */
export function addStudy(data: TestLabData, body: Study["body"]): { data: TestLabData; study: Study } {
  const [id, a] = take(data, "study");
  const [fid, b] = take(a, "fixture");
  const study: Study = { id, name: freeName(data, "Study"), kind: "static", body, material: null, fixtures: [{ id: fid, faces: [] }], loads: [], mesh: "normal" };
  return { data: { ...b, studies: [...data.studies, study] }, study };
}

/** "<word> n" by the next free number among every study's name, whatever its kind. */
function freeName(data: TestLabData, word: string): string {
  const names = new Set(data.studies.map((s) => s.name.toLowerCase()));
  let n = data.studies.length + 1;
  while (names.has(`${word.toLowerCase()} ${n}`)) n++;
  return `${word} ${n}`;
}

/** A new heat study of `body` (or of none yet), named "Heat study n" by the next free number, with no groups yet (heat-study.ts). */
export function addHeatStudy(data: TestLabData, body: HeatStudy["body"]): { data: TestLabData; study: HeatStudy } {
  const [id, next] = take(data, "study");
  const study = newHeatStudy(id, freeName(data, "Heat study"), body);
  return { data: { ...next, studies: [...data.studies, study] }, study };
}

/** The heat study with this id; throws for one that isn't there or isn't a heat study (a page bug). */
export function heatStudyOf(data: TestLabData, studyId: string): HeatStudy {
  const s = anyStudyOf(data, studyId);
  if (s.kind !== "heat") throw new Error(`${studyId} is not a heat study`);
  return s;
}

/**
 * A new group on the heat study: held (at 20 °C), heated (1 W) or cooled (still air at 20 °C), on no faces yet, or
 * "others", a cooling on every other face (H5b, still air at 20 °C; an id of kind cooler), with the counter's next id.
 */
export function addHeatGroup(data: TestLabData, studyId: string, kind: "held" | "heater" | "cooler" | "others"): { data: TestLabData; id: string } {
  const s = heatStudyOf(data, studyId);
  const [id, next] = take(data, kind === "others" ? "cooler" : kind);
  const add = kind === "held" ? newHeld : kind === "heater" ? newHeater : kind === "cooler" ? newCooler : newOthers;
  return { data: withStudy(next, add(s, id)), id };
}

/** A heat study's group taken out. */
export function removeHeatStudyGroup(data: TestLabData, studyId: string, groupId: string): TestLabData {
  return withStudy(data, removeHeatGroup(heatStudyOf(data, studyId), groupId));
}

/** A heat study changed by one of heat-study.ts's edits (`toggleHeatFace`, `setHeldTemperature`, `setHeater`, `setCooler`): refusals pass through in words. */
export function editHeatStudy(data: TestLabData, studyId: string, edit: (s: HeatStudy) => HeatStudy | { study: HeatStudy } | { refused: string }): { data: TestLabData } | { refused: string } {
  const got = edit(heatStudyOf(data, studyId));
  if ("refused" in got) return got;
  return { data: withStudy(data, "study" in got ? got.study : got) };
}

/** The study on another body: its holds and loads are emptied, since their faces were the old body's. */
export function chooseBody(data: TestLabData, studyId: string, body: { ref: BodyReference; label: string }): TestLabData {
  const s = anyStudyOf(data, studyId);
  const { joined: _, ...alone } = s;
  if (s.body?.ref.id === body.ref.id && !s.joined) return s.body.label === body.label ? data : withStudy(data, { ...alone, body });
  if (alone.kind === "heat") {
    const empty = <T extends { faces: HeldFace[] }>(g: T): T => ({ ...g, faces: [] });
    return withStudy(data, { ...alone, body, held: alone.held.map(empty), heated: alone.heated.map(empty), cooled: alone.cooled.map(empty) });
  }
  return withStudy(data, { ...alone, body, fixtures: alone.fixtures.map((f) => ({ ...f, faces: [] })), loads: [] });
}

/** The study with every pick in `drop` taken off its holds and loads (faces on a body no longer tested). */
function withoutFaces<S extends TestStudy>(s: S, drop: ReadonlySet<PickKey>): S {
  if (drop.size === 0) return s;
  const keep = (faces: readonly HeldFace[]) => faces.filter((f) => !drop.has(pickKey(f)));
  if (s.kind === "heat") {
    const h = s as HeatStudy;
    const off = <T extends { faces: HeldFace[] }>(g: T): T => ({ ...g, faces: keep(g.faces) });
    return { ...h, held: h.held.map(off), heated: h.heated.map(off), cooled: h.cooled.map(off) } as S;
  }
  const st = s as Study;
  return { ...st, fixtures: st.fixtures.map((f) => ({ ...f, faces: keep(f.faces) })), loads: st.loads.map((l) => ({ ...l, faces: keep(l.faces) })) } as S;
}

/**
 * Bodies joined for this test (never the design): `bodies` in order, the first becoming the study's body, the rest
 * joined to it; `all` joins every body shown instead of the rest. Holds and loads on the faces in `drop` (on a body
 * left out of the new group: the page knows which) are taken off; every other pick stays, since a face keeps its stable
 * name on its own body. Throws (a page bug) for fewer than two bodies without `all`, or one body twice.
 */
export function joinBodies(data: TestLabData, studyId: string, bodies: readonly JoinedBody[], all: boolean, drop: ReadonlySet<PickKey>): TestLabData {
  const s = anyStudyOf(data, studyId);
  if (bodies.length === 0 || (!all && bodies.length < 2)) throw new Error("a join needs two bodies, or all of them");
  if (new Set(bodies.map((b) => b.ref.id)).size !== bodies.length) throw new Error("a join takes each body once");
  const [first, ...rest] = bodies;
  return withStudy(data, { ...withoutFaces(s, drop), body: { ref: first.ref, label: first.label }, joined: all ? "all" : rest.map((b) => ({ ref: b.ref, label: b.label })) });
}

/** The join taken away: `body` tested alone again, holds and loads on the faces in `drop` (on the other bodies) taken off. */
export function unjoin(data: TestLabData, studyId: string, body: JoinedBody, drop: ReadonlySet<PickKey>): TestLabData {
  const s = anyStudyOf(data, studyId);
  const { joined: _, ...alone } = withoutFaces(s, drop);
  return withStudy(data, { ...alone, body: { ref: body.ref, label: body.label } });
}

/** The study with this id, of either kind; throws for one that isn't there (a page bug, never the user's). */
export function anyStudyOf(data: TestLabData, studyId: string): TestStudy {
  const s = data.studies.find((x) => x.id === studyId);
  if (!s) throw new Error(`there is no study ${studyId}`);
  return s;
}

/** The stress study with this id; throws for one that isn't there or is a heat study (a page bug, never the user's). */
export function studyOf(data: TestLabData, studyId: string): Study {
  const s = anyStudyOf(data, studyId);
  if (!isStress(s)) throw new Error(`${studyId} is not a stress study`);
  return s;
}

/** The face held, or let go when it already is; a face held is taken off every load (a face is either held or pushed, never both). */
export function toggleHeld(data: TestLabData, studyId: string, fixtureId: string, face: HeldFace): TestLabData {
  const s = studyOf(data, studyId);
  const fixtures = s.fixtures.map((f) => (f.id === fixtureId ? { ...f, faces: toggled(f.faces, face) } : f));
  if (!s.fixtures.some((f) => f.id === fixtureId)) throw new Error(`there is no hold ${fixtureId}`);
  const holding = fixtures.some((f) => f.faces.some((x) => samePick(x, face)));
  const loads = holding ? s.loads.map((l) => ({ ...l, faces: without(l.faces, face) })) : s.loads;
  return withStudy(data, { ...s, fixtures, loads });
}

/** The face pushed by the load, or no longer when it already is; a face pushed is let go by every hold. */
export function togglePushed(data: TestLabData, studyId: string, loadId: string, face: HeldFace): TestLabData {
  const s = studyOf(data, studyId);
  if (!s.loads.some((l) => l.id === loadId)) throw new Error(`there is no load ${loadId}`);
  const loads = s.loads.map((l) => (l.id === loadId ? { ...l, faces: toggled(l.faces, face) } : l));
  const pushing = loads.some((l) => l.faces.some((x) => samePick(x, face)));
  const fixtures = pushing ? s.fixtures.map((f) => ({ ...f, faces: without(f.faces, face) })) : s.fixtures;
  return withStudy(data, { ...s, fixtures, loads });
}

/**
 * A new load on no faces yet: 10 N square into the face it goes on (Ben, 11 Dec: "down" pushed sideways along a side
 * face), the starting values a person changes. A load already kept keeps the direction it has: each load holds its own. In a study with load cases (H5j) it goes
 * in `caseId`'s case (a page bug, never the user's, throws without one, or for a case the study hasn't).
 */
export function addLoad(data: TestLabData, studyId: string, caseId?: string): { data: TestLabData; load: Load } {
  const s = studyOf(data, studyId);
  if (s.cases !== undefined && !s.cases.some((c) => c.id === caseId)) throw new Error(`a load of ${studyId} goes in one of its load cases, not ${String(caseId)}`);
  if (s.cases === undefined && caseId !== undefined) throw new Error(`${studyId} has no load cases`);
  const [id, next] = take(data, "load");
  const load: Load = { id, faces: [], amount: 10, unit: "N", direction: "into", ...(caseId !== undefined ? { case: caseId } : {}) };
  return { data: withStudy(next, { ...s, loads: [...s.loads, load] }), load };
}

/** The study made of a library material (a page bug, never the user's, throws for one not in the library, or with no mechanical numbers for a stress study, or no usable conductivity for a heat study). */
export function setMaterial(data: TestLabData, studyId: string, material: string): TestLabData {
  const any = anyStudyOf(data, studyId);
  if (any.kind === "heat") {
    const next = setHeatMaterial(any, material);
    return next === any ? data : withStudy(data, next);
  }
  const s = any;
  if (materialLibrary().get(material)?.mechanical === undefined) throw new Error(`there is no material ${material} to test with`);
  return s.material === material ? data : withStudy(data, { ...s, material });
}

/** The stress study with its mesh choice (H4g): the panel's Mesh choice, one undo step (a page bug, never the user's, throws for any other). */
export function setMesh(data: TestLabData, studyId: string, mesh: MeshSize): TestLabData {
  if (!MESH_SIZES.includes(mesh)) throw new Error(`${String(mesh)} is not a mesh size`);
  const s = studyOf(data, studyId);
  return s.mesh === mesh ? data : withStudy(data, { ...s, mesh });
}

/** Takes a load out. */
export function removeLoad(data: TestLabData, studyId: string, loadId: string): TestLabData {
  const s = studyOf(data, studyId);
  return withStudy(data, { ...s, loads: s.loads.filter((l) => l.id !== loadId) });
}

/**
 * A load's amount, unit and direction, checked: refused in words for an
 * amount out of range, and a pressure always pushes square into its faces
 * (choosing kPa sets "into"; another direction for a pressure is refused).
 */
export function setLoad(data: TestLabData, studyId: string, loadId: string, change: Partial<Pick<Load, "amount" | "unit" | "direction">>): { data: TestLabData } | { refused: string } {
  const s = studyOf(data, studyId);
  const old = s.loads.find((l) => l.id === loadId);
  if (!old) throw new Error(`there is no load ${loadId}`);
  const next: Load = { ...old, ...change };
  if (change.unit !== undefined && isPressure(change.unit) && change.direction === undefined) next.direction = "into";
  const why = amountRefusal(next.amount, next.unit);
  if (why !== null) return { refused: why };
  if (isPressure(next.unit) && next.direction !== "into") return { refused: "A pressure always pushes square into its faces: choose a force or a mass hanging to push another way." };
  if (typeof next.direction !== "string") {
    if (next.direction.kind === "angle") next.direction = { ...next.direction, around: wrapAround(next.direction.around) };
    const aimWhy = aimRefusal(next.direction);
    if (aimWhy !== null) return { refused: aimWhy };
  }
  return { data: withStudy(data, { ...s, loads: s.loads.map((l) => (l.id === loadId ? next : l)) }) };
}

/** Every face the study holds or pushes, holds first then loads (a heat study: held, heated, cooled), each once, in that order. */
export function pickedFaces(study: TestStudy): HeldFace[] {
  if (study.kind === "heat") return heatFaces(study);
  return onceEach([...study.fixtures.flatMap((x) => x.faces), ...study.loads.flatMap((x) => x.faces)]);
}

/**
 * Every face reference the study follows: the faces it holds and pushes (`pickedFaces`), then the faces each load's
 * direction is aimed by (H5c: an edge's two faces, a face square to it), each once, in that order: what faces.ts asks
 * Design to find.
 */
export function studyFaces(study: TestStudy): HeldFace[] {
  if (study.kind === "heat") return heatFaces(study);
  return onceEach([...pickedFaces(study), ...study.loads.flatMap((l) => aimFaces(l.direction))]);
}

function onceEach(faces: readonly HeldFace[]): HeldFace[] {
  const seen = new Set<PickKey>();
  const out: HeldFace[] = [];
  for (const f of faces) {
    if (seen.has(pickKey(f))) continue;
    seen.add(pickKey(f));
    out.push(f);
  }
  return out;
}

/**
 * What stops the study from being solved, in words, first problem first;
 * empty when it is ready. Lost or shared faces come from faces.ts.
 */
export function readyProblems(study: Study, lost: readonly string[], caseName: string | null = null): string[] {
  const out: string[] = [];
  if (study.body === null) return ["Pick a body to test."];
  if (study.material === null) out.push("Choose what the part is made of.");
  if (lost.length > 0) out.push(...lost);
  if (!study.fixtures.some((f) => f.faces.length > 0)) out.push("Pick at least one face to hold in place: with nothing held the part would just fly away.");
  if (study.loads.length === 0) out.push(caseName === null ? "Add a load: with nothing pushing, nothing bends." : `${caseName} pushes on nothing yet: add a load to it, or remove the case.`);
  for (const [i, l] of study.loads.entries()) if (l.faces.length === 0) out.push(`Load ${i + 1} is on no face yet: pick the faces it pushes.`);
  return out;
}

// H5j: load cases. A study has one case (no `cases`) or two or more; each load is in one. Each case is run on its own
// with the study's holds, material and mesh, as the study it would be if it had only that case's loads (`caseStudy`).

/** Why a load case can't be called `name`, in words, or null when it can (the name as typed, before trimming). */
export function caseNameRefusal(name: string): string | null {
  const t = name.trim();
  if (t === "") return "Give the load case a name, such as \u201cBooks on it\u201d.";
  if ([...t].length > MAX_CASE_NAME) return `A load case's name can be at most ${MAX_CASE_NAME} letters long.`;
  return null;
}

/** The load case shown: `wanted` when the study has it, else its first; null for a study with one case (none kept). */
export function shownCaseOf(study: Study, wanted: string | null): LoadCase | null {
  if (study.cases === undefined) return null;
  return study.cases.find((c) => c.id === wanted) ?? study.cases[0];
}

/**
 * The study as one case of it is run: the case's loads only, with no cases (`caseId` null, or a study with none: the
 * study as it is). A page bug, never the user's, throws for a case the study hasn't. Pure: a study with one case gives
 * itself back, so everything made from a study (its test, its file, its result) is made the same way for a case.
 */
export function caseStudy(study: Study, caseId: string | null): Study {
  if (study.cases === undefined) return study;
  if (!study.cases.some((c) => c.id === caseId)) throw new Error(`${study.id} has no load case ${String(caseId)}`);
  const { cases: _, ...rest } = study;
  return { ...rest, loads: study.loads.filter((l) => l.case === caseId).map(({ case: _c, ...l }) => l) };
}

/** "<Case n>" by the next free number among the study's case names. */
function freeCaseName(names: readonly string[]): string {
  const taken = new Set(names.map((n) => n.toLowerCase()));
  let n = names.length + 1;
  while (taken.has(`case ${n}`)) n++;
  return `Case ${n}`;
}

/**
 * A new load case with no loads yet, named "Case n", added last. A study with one case gets two: "Case 1" holding
 * every load it had, and the new one; so a case is never made out of nothing and loads are never moved silently.
 */
export function addCase(data: TestLabData, studyId: string): { data: TestLabData; caseId: string } {
  const s = studyOf(data, studyId);
  if (s.cases === undefined) {
    const [first, a] = take(data, "case");
    const [second, b] = take(a, "case");
    const cases = [{ id: first, name: "Case 1" }, { id: second, name: "Case 2" }];
    return { data: withStudy(b, { ...s, cases, loads: s.loads.map((l) => ({ ...l, case: first })) }), caseId: second };
  }
  const [id, next] = take(data, "case");
  return { data: withStudy(next, { ...s, cases: [...s.cases, { id, name: freeCaseName(s.cases.map((c) => c.name)) }] }), caseId: id };
}

/** The load case renamed, trimmed; refused in words for an empty or too long name, or one another case of the study has. */
export function renameCase(data: TestLabData, studyId: string, caseId: string, name: string): { data: TestLabData } | { refused: string } {
  const s = studyOf(data, studyId);
  const c = s.cases?.find((x) => x.id === caseId);
  if (!c || !s.cases) throw new Error(`${studyId} has no load case ${caseId}`);
  const why = caseNameRefusal(name);
  if (why !== null) return { refused: why };
  const t = name.trim();
  if (s.cases.some((x) => x.id !== caseId && x.name.toLowerCase() === t.toLowerCase())) return { refused: `Another load case is called \u201c${t}\u201d already: give this one its own name.` };
  return { data: t === c.name ? data : withStudy(data, { ...s, cases: s.cases.map((x) => (x.id === caseId ? { ...x, name: t } : x)) }) };
}

/** The load case taken out with its loads; when one case is left, the study has one case again (no `cases`, its loads untagged). */
export function removeCase(data: TestLabData, studyId: string, caseId: string): TestLabData {
  const s = studyOf(data, studyId);
  if (!s.cases?.some((x) => x.id === caseId)) throw new Error(`${studyId} has no load case ${caseId}`);
  const cases = s.cases.filter((x) => x.id !== caseId);
  const loads = s.loads.filter((l) => l.case !== caseId);
  if (cases.length > 1) return withStudy(data, { ...s, cases, loads });
  const { cases: _, ...rest } = s;
  return withStudy(data, { ...rest, loads: loads.map(({ case: _c, ...l }) => l) });
}
