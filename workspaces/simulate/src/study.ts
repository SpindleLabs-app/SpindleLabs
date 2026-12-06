// TestLab's data (step T1): the studies the project keeps, choices only,
// never results and never Design's geometry. A study points at a Design
// body and at its faces by their stable names (core references), so a
// design edit flows straight through: every time TestLab shows, the names
// are looked up again on the body as it is now (faces.ts), and a name the
// edit took away is said in words on the load or hold that kept it, never
// dropped. Every edit here is a pure function returning new data, recorded
// by the page as one undo step.

import { NewerFormatError, materialLibrary, type BodyReference, type StableId } from "@fission/core";
import { HEAT_ID_KINDS, heatFaces, newCooler, newHeater, newHeatStudy, newHeld, newOthers, readHeatParts, removeHeatGroup, setHeatMaterial, type HeatStudy } from "./heat-study.ts";
import { isObject, isRef, readFaces, toggled, type HeldFace } from "./picks.ts";

export type { HeldFace } from "./picks.ts";

/** Standard gravity, m/s²: a mass of m kg hanging weighs m × G newtons (the defined value, CGPM 1901). */
export const G = 9.80665;

/** Which way a force pushes: square into the face it is on, or along a world axis ("down" is −Z, the way gravity pulls in Design). */
export type Direction = "into" | "down" | "up" | "+x" | "-x" | "+y" | "-y";

export const DIRECTIONS: readonly Direction[] = ["down", "into", "up", "+x", "-x", "+y", "-y"];

export const DIRECTION_WORDS: Readonly<Record<Direction, string>> = {
  into: "square into the face",
  down: "down",
  up: "up",
  "+x": "along +X",
  "-x": "along −X",
  "+y": "along +Y",
  "-y": "along −Y",
};

/** How a load's amount is typed: newtons, kilograms hanging (turned into newtons by G), or a pressure in kilopascals (always square into the face). */
export type LoadUnit = "N" | "kg" | "kPa";

export const UNITS: readonly LoadUnit[] = ["N", "kg", "kPa"];

export const UNIT_WORDS: Readonly<Record<LoadUnit, string>> = { N: "N", kg: "kg hanging", kPa: "kPa pressure" };

/** Faces held fixed in place. */
export interface Fixture {
  id: string;
  faces: HeldFace[];
}

/** A push on faces: an amount in its unit and a direction (a pressure is always square into the faces). */
export interface Load {
  id: string;
  faces: HeldFace[];
  amount: number;
  unit: LoadUnit;
  direction: Direction;
}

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
  version: 5;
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
 * reads unchanged.
 */
export const TESTLAB_VERSION = 5;

/** The biggest amount a box takes: 1,000,000 N (about 100 tonnes hanging), 1,000,000 kg or 1,000,000 kPa (1 GPa). */
export const MAX_AMOUNT = 1_000_000;

export const emptyTestLab = (): TestLabData => ({ version: 5, studies: [], nextId: 1 });

/** Every kind of id TestLab's counter gives. */
const ID_KINDS = ["study", "fixture", "load", ...HEAT_ID_KINDS] as const;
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
    const fixtures = s.fixtures.map((f, k): Fixture => {
      const at = `${where}, hold ${k + 1}`;
      if (!isObject(f)) throw new Error(`${at} is not an object`);
      const fid = own(f.id, at);
      if (!fid.startsWith("fixture-")) throw new Error(`${at}'s id ${fid} is not a hold's`);
      return { id: fid, faces: readFaces(f.faces, at) };
    });
    const loads = s.loads.map((l, k): Load => {
      const at = `${where}, load ${k + 1}`;
      if (!isObject(l)) throw new Error(`${at} is not an object`);
      const lid = own(l.id, at);
      if (!lid.startsWith("load-")) throw new Error(`${at}'s id ${lid} is not a load's`);
      if (!UNITS.includes(l.unit as LoadUnit)) throw new Error(`${at} is in ${String(l.unit)}, not N, kg or kPa`);
      if (!DIRECTIONS.includes(l.direction as Direction)) throw new Error(`${at} pushes ${String(l.direction)}, not a direction TestLab knows`);
      const why = amountRefusal(l.amount as number);
      if (typeof l.amount !== "number" || why !== null) throw new Error(`${at}: ${why ?? "its amount is not a number"}`);
      if (l.unit === "kPa" && l.direction !== "into") throw new Error(`${at} is a pressure, which only pushes square into its faces`);
      return { id: lid, faces: readFaces(l.faces, at), amount: l.amount, unit: l.unit as LoadUnit, direction: l.direction as Direction };
    });
    let material: string | null = null;
    if ((data.version as number) >= 2) {
      if (s.material !== null && typeof s.material !== "string") throw new Error(`${where}'s material is not a material's name`);
      if (typeof s.material === "string" && materialLibrary().get(s.material)?.mechanical === undefined) throw new Error(`${where} is made of ${s.material}, which is not in this SpindleLabs's materials library`);
      material = s.material as string | null;
    }
    const joined = (data.version as number) >= 3 ? readJoined(s.joined, body, where) : null;
    return { id, name: s.name, kind: "static", body, material, fixtures, loads, mesh: s.mesh as MeshSize, ...(joined !== null ? { joined } : {}) };
  });
  return { version: 5, studies, nextId: data.nextId };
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

/** Why an amount can't be a load's, in words; null when it can. Above 0 and at most MAX_AMOUNT; 0 pushes nothing. */
export function amountRefusal(amount: number): string | null {
  if (!Number.isFinite(amount)) return "Type the load as a number.";
  if (amount <= 0) return "A load must be more than 0: to push the other way, change its direction.";
  if (amount > MAX_AMOUNT) return `A load can be at most ${MAX_AMOUNT.toLocaleString("en")} in its unit.`;
  return null;
}

/** A load's force in newtons: N as typed, kg × G; a pressure has no single force (it depends on the area), so null. */
export function newtons(load: Pick<Load, "amount" | "unit">): number | null {
  if (load.unit === "N") return load.amount;
  if (load.unit === "kg") return load.amount * G;
  return null;
}

/** A number of newtons in words: whole newtons from 100 N, else three significant figures ("49.0 N", "1,200 N"). */
export function newtonWords(n: number): string {
  return Math.abs(n) >= 100 ? `${Math.round(n).toLocaleString("en")} N` : `${n.toPrecision(3)} N`;
}

/** What a load does, in words: "5 kg hanging (49.0 N) down on 1 face". */
export function loadWords(load: Load): string {
  const faces = load.faces.length === 1 ? "1 face" : `${load.faces.length} faces`;
  const amount = load.amount.toLocaleString("en", { maximumFractionDigits: 6 });
  if (load.unit === "kPa") return `${amount} kPa pressure, square into ${faces}`;
  const n = newtons(load)!;
  const force = load.unit === "kg" ? `${amount} kg hanging (${newtonWords(n)})` : `${amount} N`;
  return `${force} ${DIRECTION_WORDS[load.direction]} on ${faces}`;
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

/** The study with every face whose stable id is in `drop` taken off its holds and loads (faces on a body no longer tested). */
function withoutFaces<S extends TestStudy>(s: S, drop: ReadonlySet<string>): S {
  if (drop.size === 0) return s;
  const keep = (faces: readonly HeldFace[]) => faces.filter((f) => !drop.has(f.ref.id));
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
export function joinBodies(data: TestLabData, studyId: string, bodies: readonly JoinedBody[], all: boolean, drop: ReadonlySet<string>): TestLabData {
  const s = anyStudyOf(data, studyId);
  if (bodies.length === 0 || (!all && bodies.length < 2)) throw new Error("a join needs two bodies, or all of them");
  if (new Set(bodies.map((b) => b.ref.id)).size !== bodies.length) throw new Error("a join takes each body once");
  const [first, ...rest] = bodies;
  return withStudy(data, { ...withoutFaces(s, drop), body: { ref: first.ref, label: first.label }, joined: all ? "all" : rest.map((b) => ({ ref: b.ref, label: b.label })) });
}

/** The join taken away: `body` tested alone again, holds and loads on the faces in `drop` (on the other bodies) taken off. */
export function unjoin(data: TestLabData, studyId: string, body: JoinedBody, drop: ReadonlySet<string>): TestLabData {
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
  const holding = fixtures.some((f) => f.faces.some((x) => x.ref.id === face.ref.id));
  const loads = holding ? s.loads.map((l) => ({ ...l, faces: l.faces.filter((x) => x.ref.id !== face.ref.id) })) : s.loads;
  return withStudy(data, { ...s, fixtures, loads });
}

/** The face pushed by the load, or no longer when it already is; a face pushed is let go by every hold. */
export function togglePushed(data: TestLabData, studyId: string, loadId: string, face: HeldFace): TestLabData {
  const s = studyOf(data, studyId);
  if (!s.loads.some((l) => l.id === loadId)) throw new Error(`there is no load ${loadId}`);
  const loads = s.loads.map((l) => (l.id === loadId ? { ...l, faces: toggled(l.faces, face) } : l));
  const pushing = loads.some((l) => l.faces.some((x) => x.ref.id === face.ref.id));
  const fixtures = pushing ? s.fixtures.map((f) => ({ ...f, faces: f.faces.filter((x) => x.ref.id !== face.ref.id) })) : s.fixtures;
  return withStudy(data, { ...s, fixtures, loads });
}

/** A new load on no faces yet: 10 N down, the starting values a person changes. */
export function addLoad(data: TestLabData, studyId: string): { data: TestLabData; load: Load } {
  const s = studyOf(data, studyId);
  const [id, next] = take(data, "load");
  const load: Load = { id, faces: [], amount: 10, unit: "N", direction: "down" };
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
  if (change.unit === "kPa" && change.direction === undefined) next.direction = "into";
  const why = amountRefusal(next.amount);
  if (why !== null) return { refused: why };
  if (next.unit === "kPa" && next.direction !== "into") return { refused: "A pressure always pushes square into its faces: choose N or kg to push another way." };
  return { data: withStudy(data, { ...s, loads: s.loads.map((l) => (l.id === loadId ? next : l)) }) };
}

/** Every face reference the study holds, holds first then loads (a heat study: held, heated, cooled), each once, in that order: what faces.ts asks Design to find. */
export function studyFaces(study: TestStudy): HeldFace[] {
  if (study.kind === "heat") return heatFaces(study);
  const seen = new Set<string>();
  const out: HeldFace[] = [];
  for (const f of [...study.fixtures.flatMap((x) => x.faces), ...study.loads.flatMap((x) => x.faces)]) {
    if (seen.has(f.ref.id)) continue;
    seen.add(f.ref.id);
    out.push(f);
  }
  return out;
}

/**
 * What stops the study from being solved, in words, first problem first;
 * empty when it is ready. Lost or shared faces come from faces.ts.
 */
export function readyProblems(study: Study, lost: readonly string[]): string[] {
  const out: string[] = [];
  if (study.body === null) return ["Pick a body to test."];
  if (study.material === null) out.push("Choose what the part is made of.");
  if (lost.length > 0) out.push(...lost);
  if (!study.fixtures.some((f) => f.faces.length > 0)) out.push("Pick at least one face to hold in place: with nothing held the part would just fly away.");
  if (study.loads.length === 0) out.push("Add a load: with nothing pushing, nothing bends.");
  for (const [i, l] of study.loads.entries()) if (l.faces.length === 0) out.push(`Load ${i + 1} is on no face yet: pick the faces it pushes.`);
  return out;
}
