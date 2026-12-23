// TestLab's test file (Ben, 19 Nov; heat Runs from H4e): one run saved as a single JSON file a
// person can send to be checked. It holds everything needed to run the same
// test again and compare: the design as it was saved (Design's own data, from
// which the same kernel rebuilds the same exact part), the part's exact
// boundary as a STEP file, every face's name, area and direction, the study
// (material, holds and loads on faces by stable reference and by name), the
// material's numbers as used, the stress test exactly as sent to the kernel,
// the kernel's whole answer and the card's summary. It explains its own
// fields and units (`about`), so it reads without this repository.
//
// Version 2 (H4e) adds `kind`: "static" (a stress Run, as version 1, whose files still read) or "heat" (a heat Run:
// the material's conductivity, the heat test as sent and the kernel's whole heat answer in place of the stress ones).
//
// `testFileOf` builds one from a Run, `testFileText` writes it, `readTestFile`
// reads one back, refusing in words anything that doesn't fit together.
// Re-running one on the real kernel: packages/testing `testlab-rerun.ts`
// (`npm run testlab-rerun -w @fission/testing -- <file>`).

import type { BodyFaces, HeatTest, HeatTestResult, Mechanical, Project, StressTest, StressTestResult, Thermal } from "@fission/core";
import { projectToJson, readProject } from "@fission/core";
import { heatAnswerProblem } from "./heat-results.ts";
import { answerProblem, faceFacts } from "./run.ts";
import { readTestLab, type TestStudy } from "./study.ts";

/** The file's kind, its first field. */
export const TEST_FILE_FORMAT = "spindlelabs-testlab-run";
/** This build's version of the file; a newer one is refused as such. */
export const TEST_FILE_VERSION = 2;
/** The largest test file read, in bytes (a fine mesh's answer is a few MB; this is far past any). */
export const MAX_TEST_FILE_BYTES = 256 * 1024 * 1024;
/** The workspaces whose data the file keeps: the design the part comes from and TestLab's own set-up. */
export const KEPT_WORKSPACES = ["design", "simulate"] as const;

/** One face of the tested part, as its owner named it and as the display mesh measures it. */
export interface TestFileFace {
  /** The kernel's face number on the part (the stress test's `held` and `faces` use these). */
  index: number;
  /** Its name in the design's words ("Top face"). */
  label: string;
  /** Its stable reference id, or null for a face with no name of its own. */
  ref: string | null;
  /** mm². */
  area: number;
  /** Unit outward normal. */
  normal: [number, number, number];
  flat: boolean;
}

/** The fields every test file explains the same way, whichever kind of Run it holds. */
const ABOUT_ANY = {
  format: `Always "${TEST_FILE_FORMAT}".`,
  version: "This file layout's version.",
  kind: 'The kind of test run: "static" (stress: how a part bends and how hard it is pushed) or "heat" (how hot it gets).',
  savedAt: "When the file was saved (ISO 8601, UTC).",
  kernel: "The geometry kernel's version that built the part and ran the test.",
  project: "The SpindleLabs project as saved, with only its design and TestLab data: rebuilding project.workspaces.design gives the exact part.",
  studyId: "Which study in project.workspaces.simulate.studies was run.",
  "part.step": "The part's exact boundary as a STEP AP214 file (mm), or null with part.stepRefused saying why.",
  "part.faces": "Every face of the part: the kernel's face number, its name, its stable reference, area (mm²), outward normal and whether it is flat.",
};

/** Field by field, what a stress Run's file holds and in which units (written into every file, so it reads on its own). */
export const ABOUT: Readonly<Record<string, string>> = {
  ...ABOUT_ANY,
  material: "The material as used: id, name and its numbers in SI (Pa, kg/m³). TestLab uses the weaker way (across the layers) for a printed material.",
  sent: "The stress test exactly as sent to the kernel: youngsModulus, strength in MPa; held and each load's faces by kernel face number; force in N (total over its faces) or pressure in MPa; size the mesh size in mm (absent: the kernel's own choice).",
  answer: "The kernel's whole answer: the part's surface before it bends (points mm, triangles, triangleFaces), each point's displacement (mm) and von Mises stress (MPa), the biggest of each and where, the safety factor (strength over the biggest stress), the applied loads and the holds' reaction (N), the mesh (size mm, nodes, ten-point tetrahedra) and the solver (method, iterations, relativeResidual).",
  summary: "The results card as text, as Copy summary gives it.",
};

/** Field by field, what a heat Run's file holds and in which units. */
export const HEAT_ABOUT: Readonly<Record<string, string>> = {
  ...ABOUT_ANY,
  material: "The material as used: id, name and how well it lets heat through (thermal.conductivity, W/(m·K), with where the number came from) and, when known, the temperatures it starts to soften and melt at (thermal.limits, °C, each with its source). A printed material's figure is for a solid print.",
  sent: "The heat test exactly as sent to the kernel: conductivity in W/(m·K); held groups (faces by kernel face number, temperature °C), heated groups (faces, and power W in total over them or flux W/m²), cooled groups (faces, film coefficient W/(m²·K), the fluid's temperature ambient °C); size the mesh size in mm (absent: the kernel's own choice).",
  answer: "The kernel's whole answer: the part's surface (points mm, triangles, triangleFaces), each point's temperature (°C) and heat flux (W/m², three numbers a point), the hottest and coldest (°C) and the largest flux with where each is, the heat each group moves (W, in the order sent: supplied into the part by each held group, heated by each heated group, convected out by each cooled group; supplied + heated = convected), outside (K, how far any point strays past the temperatures the test allows: above 0 the mesh is too coarse there), the mesh (size mm, nodes, ten-point tetrahedra, worstQuality) and the solver (method, iterations, relativeResidual).",
  summary: "The results card as text, as Copy summary gives it.",
};

/** What every test file holds, whichever kind of Run. */
interface TestFileCommon {
  format: typeof TEST_FILE_FORMAT;
  /** TEST_FILE_VERSION when written; a version 1 file read back is a stress Run's. */
  version: number;
  about: Record<string, string>;
  savedAt: string;
  kernel: { version: string };
  project: unknown;
  studyId: string;
  part: { step: string | null; stepRefused: string | null; faces: TestFileFace[] };
  summary: string;
}

/** A saved stress Run. Every number in mm, N, MPa unless `about` says otherwise. */
export interface StressTestFile extends TestFileCommon {
  kind: "static";
  material: { id: string; name: string; mechanical: Mechanical };
  sent: StressTest;
  answer: StressTestResult;
}

/** A saved heat Run (H4e). Every number in mm, W, °C unless `about` says otherwise. */
export interface HeatTestFile extends TestFileCommon {
  kind: "heat";
  material: { id: string; name: string; thermal: Thermal };
  sent: HeatTest;
  answer: HeatTestResult;
}

/** A saved TestLab run, stress or heat (`kind`). */
export type TestFile = StressTestFile | HeatTestFile;

/** Every face of a body as the file lists it, in face-number order. */
export function fileFaces(faces: BodyFaces): TestFileFace[] {
  const count = faces.labels.length;
  const out: TestFileFace[] = [];
  for (let i = 0; i < count; i++) {
    const f = faceFacts(faces.mesh, i);
    out.push({ index: i, label: faces.labels[i], ref: faces.faces[i]?.id ?? null, area: f.area, normal: f.normal, flat: f.flat });
  }
  return out;
}

/** The project as the file keeps it: saved as a file would be, with only the design and TestLab's data. */
export function keptProject(project: Project): unknown {
  const saved = JSON.parse(projectToJson(project)) as Project;
  const workspaces: Record<string, unknown> = {};
  for (const id of KEPT_WORKSPACES) if (saved.workspaces[id] !== undefined) workspaces[id] = saved.workspaces[id];
  return { ...saved, workspaces };
}

/** What any Run gathers for its file on the lent body: the kernel's version, the project, the study and the part. */
export interface PartRecord {
  kernel: { version: string };
  project: unknown;
  studyId: string;
  part: TestFile["part"];
}

/** What a stress Run gathers for its file, before the kernel answers: everything but the answer and the summary. */
export interface RunRecord extends PartRecord {
  material: StressTestFile["material"];
  sent: StressTest;
}

/** What a heat Run gathers for its file, before the kernel answers. */
export interface HeatRunRecord extends PartRecord {
  material: HeatTestFile["material"];
  sent: HeatTest;
}

const common = (record: PartRecord, about: Readonly<Record<string, string>>, summary: string, savedAt: Date) => ({
  format: TEST_FILE_FORMAT as typeof TEST_FILE_FORMAT,
  version: TEST_FILE_VERSION,
  about: { ...about },
  savedAt: savedAt.toISOString(),
  kernel: { ...record.kernel },
  project: record.project,
  studyId: record.studyId,
  part: record.part,
  summary,
});

/** A stress run's file from what Run gathered, the kernel's answer and the card's summary. */
export function testFileOf(record: RunRecord, answer: StressTestResult, summary: string, savedAt: Date): StressTestFile {
  const { format, version, about, savedAt: at, kernel, project, studyId, part } = common(record, ABOUT, summary, savedAt);
  return { format, version, kind: "static", about, savedAt: at, kernel, project, studyId, material: record.material, part, sent: record.sent, answer, summary };
}

/** A heat run's file from what Run gathered, the kernel's heat answer and the card's summary. */
export function heatTestFileOf(record: HeatRunRecord, answer: HeatTestResult, summary: string, savedAt: Date): HeatTestFile {
  const { format, version, about, savedAt: at, kernel, project, studyId, part } = common(record, HEAT_ABOUT, summary, savedAt);
  return { format, version, kind: "heat", about, savedAt: at, kernel, project, studyId, material: record.material, part, sent: record.sent, answer, summary };
}

/**
 * The record of a Run's Fine run from Check the mesh (H4j stress, H4l heat): the Run's record with Fine's test as sent
 * (`sent`) and, in its copy of the project, the study's Mesh set to Fine, so the file says the run it holds: re-run, the
 * study turns into exactly the test sent (found in H4l: with the Run's own study, Normal, the re-run's "same test sent"
 * failed on the size). Null, so no file, when the project holds no such study.
 */
export function fineRecordOf<R extends PartRecord & { sent: StressTest | HeatTest }>(record: R, sent: R["sent"]): R | null {
  const project = structuredClone(record.project) as { workspaces?: { simulate?: { studies?: { id?: unknown; mesh?: unknown }[] } } } | null;
  const study = project?.workspaces?.simulate?.studies?.find((s) => s.id === record.studyId);
  if (!study) return null;
  study.mesh = "fine";
  return { ...record, project, sent };
}

/**
 * H5j: the record with its project's copy of the study replaced by `study` as run (one load case of it, study.ts
 * `caseStudy`), so the file says the run it holds and a re-run turns the study into exactly the test sent. A study with
 * one case is run as it is kept, so its file's project is unchanged. The record as it is when its project holds no such study.
 */
export function asRun<R extends PartRecord>(record: R, study: TestStudy): R {
  const project = structuredClone(record.project) as { workspaces?: { simulate?: { studies?: { id?: unknown }[] } } } | null;
  const studies = project?.workspaces?.simulate?.studies;
  const i = studies?.findIndex((s) => s.id === record.studyId) ?? -1;
  if (!studies || i < 0 || study.id !== record.studyId) return record;
  studies[i] = structuredClone(study);
  return { ...record, project };
}

/** The file as text: JSON, two-space indents, refusing a number JSON can't hold rather than writing it as null. */
export function testFileText(file: TestFile): string {
  return (
    JSON.stringify(
      file,
      (key, v) => {
        if (typeof v === "number" && !Number.isFinite(v)) throw new Error(`can't save the test file: ${key} is ${v}, not a number a file can hold`);
        return v;
      },
      2,
    ) + "\n"
  );
}

/** The file's name: the part's name made safe, then ".testlab.json" ("Body 1" → "body-1.testlab.json"). */
export function testFileName(body: string): string {
  const safe = body
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `${safe || "part"}.testlab.json`;
}

/** A test file from a newer SpindleLabs than this one. */
export class NewerTestFileError extends Error {}

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);
const isNumber = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const numbers = (x: unknown, length?: number): x is number[] => Array.isArray(x) && x.every(isNumber) && (length === undefined || x.length === length);

/** Why `sent` is not a stress test as TestLab sends one, or null. */
function sentProblem(sent: unknown, faces: number): string | null {
  if (!isObject(sent)) return "sent is not a stress test";
  for (const k of ["youngsModulus", "poissonsRatio", "strength"] as const) if (!isNumber(sent[k]) || (sent[k] as number) <= 0) return `sent.${k} is not a number above 0`;
  if (sent.size !== undefined && !(isNumber(sent.size) && sent.size > 0)) return "sent.size is not a number above 0";
  const face = (x: unknown) => Number.isInteger(x) && (x as number) >= 0 && (x as number) < faces;
  if (!Array.isArray(sent.held) || !sent.held.every(face)) return "sent.held is not a list of the part's face numbers";
  if (!Array.isArray(sent.loads)) return "sent.loads is not a list";
  for (const [i, l] of sent.loads.entries()) {
    if (!isObject(l) || !Array.isArray(l.faces) || !l.faces.every(face)) return `sent.loads[${i}] has no list of the part's face numbers`;
    const force = numbers(l.force, 3);
    const pressure = isNumber(l.pressure);
    if (force === pressure) return `sent.loads[${i}] is not one force [x, y, z] or one pressure`;
  }
  return null;
}

/** Why `sent` is not a heat test as TestLab sends one, or null (`conductivity`: the material's, which it must be sent with). */
function heatSentProblem(sent: unknown, faces: number, conductivity: number): string | null {
  if (!isObject(sent)) return "sent is not a heat test";
  if (!isNumber(sent.conductivity) || sent.conductivity <= 0) return "sent.conductivity is not a number above 0";
  if (sent.conductivity !== conductivity) return `sent.conductivity ${sent.conductivity} is not the material's (${conductivity})`;
  if (sent.size !== undefined && !(isNumber(sent.size) && sent.size > 0)) return "sent.size is not a number above 0";
  const face = (x: unknown) => Number.isInteger(x) && (x as number) >= 0 && (x as number) < faces;
  const groups = (k: "held" | "heated" | "cooled", one: (g: Record<string, unknown>) => boolean, what: string): string | null => {
    if (sent[k] === undefined) return null;
    if (!Array.isArray(sent[k])) return `sent.${k} is not a list`;
    for (const [i, g] of (sent[k] as unknown[]).entries()) {
      if (!isObject(g) || !Array.isArray(g.faces) || g.faces.length === 0 || !g.faces.every(face)) return `sent.${k}[${i}] has no list of the part's face numbers`;
      if (!one(g)) return `sent.${k}[${i}] is not ${what}`;
    }
    return null;
  };
  return (
    groups("held", (g) => isNumber(g.temperature), "one temperature") ??
    groups("heated", (g) => isNumber(g.power) !== isNumber(g.flux) && (g.power === undefined || isNumber(g.power)) && (g.flux === undefined || isNumber(g.flux)), "one power or one flux") ??
    groups("cooled", (g) => isNumber(g.coefficient) && g.coefficient > 0 && isNumber(g.ambient), "a film coefficient above 0 and a fluid temperature")
  );
}

/** Why `answer` is not a whole heat answer of the kernel's, or null: its fields, then every check the page makes before showing one. */
function heatAnswerShape(answer: unknown, sent: HeatTest): string | null {
  if (!isObject(answer)) return "answer is not the kernel's answer";
  for (const k of ["points", "triangles", "triangleFaces", "temperature", "flux", "supplied", "heated", "convected"]) if (!numbers(answer[k])) return `answer.${k} is not a list of numbers`;
  for (const k of ["hottestAt", "coldestAt", "maxFluxAt"]) if (!numbers(answer[k], 3)) return `answer.${k} is not three numbers`;
  for (const k of ["hottest", "coldest", "maxFlux", "outside", "size", "nodes", "elements", "worstQuality", "iterations", "relativeResidual"]) if (!isNumber(answer[k])) return `answer.${k} is not a number`;
  if (typeof answer.method !== "string") return "answer.method is not words";
  return heatAnswerProblem(answer as unknown as HeatTestResult, sent);
}

/** Why `answer` is not a whole answer of the kernel's, or null: its fields, then every check the page makes before showing one. */
function answerShape(answer: unknown, strength: number, loads: StressTest["loads"]): string | null {
  if (!isObject(answer)) return "answer is not the kernel's answer";
  for (const k of ["points", "triangles", "triangleFaces", "displacement", "vonMises"]) if (!numbers(answer[k])) return `answer.${k} is not a list of numbers`;
  for (const k of ["applied", "reaction", "maxDisplacementAt", "maxVonMisesAt"]) if (!numbers(answer[k], 3)) return `answer.${k} is not three numbers`;
  for (const k of ["maxDisplacement", "maxVonMises", "size", "nodes", "elements", "worstQuality", "iterations", "relativeResidual"]) if (!isNumber(answer[k])) return `answer.${k} is not a number`;
  if (answer.safetyFactor !== null && !isNumber(answer.safetyFactor)) return "answer.safetyFactor is not a number or null";
  if (typeof answer.method !== "string") return "answer.method is not words";
  // The largest tension came with kernel 0.33.102, which measures the safety factor against it too. A file from an
  // older kernel has none: its factor was measured against the von Mises stress alone, so it is checked as one with
  // no tension (0), the rule that kernel kept; a file that has one must give it as a number and where.
  if (answer.maxPrincipal === undefined && answer.maxPrincipalAt === undefined) return answerProblem({ ...(answer as unknown as StressTestResult), maxPrincipal: 0, maxPrincipalAt: [0, 0, 0] }, strength, loads, false);
  if (!isNumber(answer.maxPrincipal)) return "answer.maxPrincipal is not a number";
  if (!numbers(answer.maxPrincipalAt, 3)) return "answer.maxPrincipalAt is not three numbers";
  // The answer's own checks, the balance against the loads' sizes; whether it applied the loads the file says were sent
  // is the re-run's own check ("file's loads add up", packages/testing testlab-rerun.ts), so a file off there still reads.
  return answerProblem(answer as unknown as StressTestResult, strength, loads, false);
}

/**
 * A test file read back from its text, every part checked: the format and version, the project (its outer layout read
 * as a project is), the study it names in TestLab's data, the material, the part's faces, the test as sent and the
 * answer, which passes the same checks the page makes before showing one. Throws one message saying what is wrong; a
 * newer file as a `NewerTestFileError`.
 */
export function readTestFile(text: string): TestFile {
  if (text.length > MAX_TEST_FILE_BYTES) throw new Error(`not read: the file is over ${MAX_TEST_FILE_BYTES / (1024 * 1024)} MB`);
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (e) {
    throw new Error(`not a TestLab test file: it is not valid JSON (${e instanceof Error ? e.message : String(e)})`);
  }
  const bad = (why: string) => new Error(`not a TestLab test file: ${why}`);
  if (!isObject(data) || data.format !== TEST_FILE_FORMAT) throw bad(`its format is not "${TEST_FILE_FORMAT}"`);
  if (!Number.isInteger(data.version) || (data.version as number) < 1) throw bad("its version is not a whole number from 1");
  if ((data.version as number) > TEST_FILE_VERSION) throw new NewerTestFileError(`this test file is version ${data.version}, from a newer SpindleLabs than this one (version ${TEST_FILE_VERSION})`);
  // Version 1 held only stress Runs and has no kind.
  const kind = data.version === 1 ? (data.kind === undefined ? "static" : null) : data.kind;
  if (kind !== "static" && kind !== "heat") throw bad(data.version === 1 ? "a version 1 file has no kind" : 'its kind is not "static" or "heat"');
  if (!isObject(data.about)) throw bad("it has no about");
  if (typeof data.savedAt !== "string" || Number.isNaN(Date.parse(data.savedAt))) throw bad("savedAt is not a time");
  if (!isObject(data.kernel) || typeof data.kernel.version !== "string") throw bad("kernel.version is not words");
  let project: Project;
  try {
    project = readProject(data.project);
  } catch (e) {
    throw bad(`its project doesn't read (${e instanceof Error ? e.message : String(e)})`);
  }
  for (const id of Object.keys(project.workspaces)) if (!(KEPT_WORKSPACES as readonly string[]).includes(id)) throw bad(`its project keeps the ${id} workspace's data, which a test file never holds`);
  if (typeof data.studyId !== "string") throw bad("studyId is not words");
  let found: TestStudy | undefined;
  try {
    found = readTestLab(project.workspaces.simulate).studies.find((s) => s.id === data.studyId);
  } catch (e) {
    throw bad(`its TestLab data doesn't read (${e instanceof Error ? e.message : String(e)})`);
  }
  if (!found) throw bad(`its project has no study ${JSON.stringify(data.studyId)}`);
  if (found.kind !== kind) throw bad(`its study ${JSON.stringify(data.studyId)} is a ${found.kind === "heat" ? "heat" : "stress"} study, not the ${kind === "heat" ? "heat" : "stress"} Run the file says`);
  const study = found;
  if (study.body === null) throw bad("its study has no body");
  const m = data.material;
  const numbersOf = kind === "heat" ? isObject(m) && isObject(m.thermal) && isNumber(m.thermal.conductivity) && m.thermal.conductivity > 0 : isObject(m) && isObject(m.mechanical);
  if (!isObject(m) || typeof m.id !== "string" || typeof m.name !== "string" || !numbersOf) throw bad("material is not a material with its numbers");
  if (m.id !== study.material) throw bad(`material ${m.id} is not the study's (${study.material})`);
  const part = data.part;
  if (!isObject(part) || !Array.isArray(part.faces) || part.faces.length === 0) throw bad("part.faces is not a list of the part's faces");
  if ((part.step === null) === (part.stepRefused === null) || (part.step !== null && typeof part.step !== "string") || (part.stepRefused !== null && typeof part.stepRefused !== "string")) throw bad("part has neither a STEP file nor why not");
  for (const [i, f] of part.faces.entries()) {
    if (!isObject(f) || f.index !== i || typeof f.label !== "string" || (f.ref !== null && typeof f.ref !== "string") || !isNumber(f.area) || !numbers(f.normal, 3) || typeof f.flat !== "boolean") throw bad(`part.faces[${i}] is not face ${i} with its name, area and normal`);
  }
  const sent = kind === "heat" ? heatSentProblem(data.sent, part.faces.length, ((m as Record<string, unknown>).thermal as Thermal).conductivity) : sentProblem(data.sent, part.faces.length);
  if (sent !== null) throw bad(sent);
  const answer = kind === "heat" ? heatAnswerShape(data.answer, data.sent as unknown as HeatTest) : answerShape(data.answer, (data.sent as unknown as StressTest).strength, (data.sent as unknown as StressTest).loads);
  if (answer !== null) throw bad(`its answer doesn't check out: ${answer}`);
  if (typeof data.summary !== "string") throw bad("summary is not words");
  return { ...data, kind } as unknown as TestFile;
}

/** Saves `file` through the browser as a download named for the part. */
export function downloadTestFile(doc: Document, file: TestFile, body: string): void {
  const win = doc.defaultView;
  if (!win) throw new Error("can't save here: no window");
  const url = win.URL.createObjectURL(new win.Blob([testFileText(file)], { type: "application/json" }));
  const a = doc.createElement("a");
  a.href = url;
  a.download = testFileName(body);
  a.rel = "noopener";
  doc.body.append(a);
  a.click();
  a.remove();
  // Let the browser start the download before the address goes.
  win.setTimeout(() => win.URL.revokeObjectURL(url), 1000);
}
