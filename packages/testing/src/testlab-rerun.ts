// A TestLab test file (workspaces/simulate test-file.ts) run again on the real kernel, headless, and checked against
// what it says: the design read back and rebuilt by Design's own lender, the part's exact boundary (STEP) and faces
// compared, the study turned into the kernel's test again by TestLab's own code and compared with the test the file
// says was sent, that test run again, and its answer compared number by number with the file's. Then the answer's own
// sums checked independently: the loads sent add up to the applied force, the holds' reaction balances it, and the
// safety factor is the strength over the biggest stress. Each check passes or fails in words (`RerunCheck`).
// A heat Run's file (H4e) the same way, on the heat test: its answer compared number by number, then its own sums
// (`heatSumChecks`): the heat books balance, each heater given in watts put that in, and no temperature on the surface
// strays further past what the test allows than the answer's own `outside` says.
// The command line: scripts/testlab-rerun.ts. Node-only, like node-kernel.ts.

import { materialLibrary, projectFromJson, RepresentationRegistry, type HeatTest, type HeatTestResult, type KernelCalls, type StressTest, type StressTestResult } from "@fission/core";
import { designWorkspace, registerDesign } from "@fission/design";
import {
  answerProblem,
  BODIES_LISTER,
  fileFaces,
  GEOMETRY_OWNER,
  heatAnswerProblem,
  heatScale,
  heatTestOf,
  isStress,
  joinGroup,
  readTestFile,
  readTestLab,
  simulateWorkspace,
  stressTestOf,
  studyFaces,
  studyOn,
  withJoined,
  type HeatStudy,
  type StudyNow,
  type TestFile,
} from "@fission/simulate";
import type { LentBody } from "@fission/core";

/** One check of a re-run: its name, whether it passed, and what was found in words. */
export interface RerunCheck {
  name: string;
  ok: boolean;
  words: string;
}

/** A re-run's report: the file as read, every check in order, and the answer the kernel gave this time (null if not run). */
export interface RerunReport {
  file: TestFile;
  checks: RerunCheck[];
  answer: StressTestResult | HeatTestResult | null;
}

/**
 * How far two answers may differ and still be the same answer: relative to the largest of each list. The same build
 * on the same input gives the same numbers to the last bit (WebAssembly's floating point is deterministic); this
 * leaves room for nothing more than printing and reading the numbers back, which JSON does exactly.
 */
export const SAME_ANSWER = 1e-12;
/** How far the balance and safety factor sums may be off, relative: the page's own MAX_IMBALANCE is far looser. */
export const SUMS_AGREE = 1e-9;

/** The largest gap between two lists of numbers, relative to the largest size in `want` (or absolute when that is 0). */
export function largestGap(got: readonly number[], want: readonly number[]): number {
  if (got.length !== want.length) return Infinity;
  let scale = 0;
  for (const w of want) scale = Math.max(scale, Math.abs(w));
  let gap = 0;
  for (let i = 0; i < got.length; i++) gap = Math.max(gap, Math.abs(got[i] - want[i]));
  return scale === 0 ? gap : gap / scale;
}

/** Every number list and single number of two answers compared: the names of those further apart than `SAME_ANSWER`, with how far. */
export function answerGaps(got: StressTestResult, want: StressTestResult): string[] {
  const out: string[] = [];
  const lists = ["points", "triangles", "triangleFaces", "displacement", "vonMises", "maxDisplacementAt", "maxVonMisesAt", "maxPrincipalAt", "applied", "reaction"] as const;
  // A file from before kernel 0.33.102 has no largest tension to compare.
  const older = (k: string) => (k === "maxPrincipal" || k === "maxPrincipalAt") && (want as unknown as Record<string, unknown>)[k] === undefined;
  for (const k of lists) {
    if (older(k)) continue;
    const g = largestGap(got[k], want[k]);
    if (!(g <= SAME_ANSWER)) out.push(got[k].length !== want[k].length ? `${k} has ${got[k].length} numbers, the file ${want[k].length}` : `${k} differs by up to ${g.toExponential(2)} of its largest`);
  }
  const ones = ["maxDisplacement", "maxVonMises", "maxPrincipal", "size", "nodes", "elements", "worstQuality", "iterations", "relativeResidual"] as const;
  for (const k of ones) if (!older(k) && !(largestGap([got[k]], [want[k]]) <= SAME_ANSWER)) out.push(`${k} is ${got[k]}, the file ${want[k]}`);
  if ((got.safetyFactor === null) !== (want.safetyFactor === null) || (got.safetyFactor !== null && !(largestGap([got.safetyFactor], [want.safetyFactor!]) <= SAME_ANSWER))) out.push(`safetyFactor is ${got.safetyFactor}, the file ${want.safetyFactor}`);
  if (got.method !== want.method) out.push(`method is ${got.method}, the file ${want.method}`);
  return out;
}

/**
 * The answer's own sums, independent of the solver: the forces sent add up to `applied` (a pressure's total depends on
 * the mesh's faces, so a test with a pressure checks only the balance), the holds' `reaction` is equal and opposite,
 * and the safety factor is `strength` over the biggest stress.
 */
export function sumChecks(sent: StressTest, answer: StressTestResult): RerunCheck[] {
  const out: RerunCheck[] = [];
  const size = Math.max(...answer.applied.map(Math.abs), ...answer.reaction.map(Math.abs));
  const pressures = sent.loads.some((l) => "pressure" in l);
  if (!pressures) {
    const total = [0, 0, 0];
    for (const l of sent.loads) if ("force" in l) for (let k = 0; k < 3; k++) total[k] += l.force[k];
    const g = largestGap(answer.applied, total);
    out.push({ name: "loads add up", ok: g <= SUMS_AGREE, words: `the forces sent add up to [${total.map((x) => x.toPrecision(6)).join(", ")}] N; the kernel applied [${answer.applied.map((x) => x.toPrecision(6)).join(", ")}] N (off by ${g.toExponential(2)} of the largest)` });
  }
  const off = Math.max(...[0, 1, 2].map((k) => Math.abs(answer.applied[k] + answer.reaction[k])));
  const rel = size === 0 ? off : off / size;
  out.push({ name: "holds balance the loads", ok: rel <= SUMS_AGREE, words: `applied + reaction is off by ${off.toExponential(2)} N, ${rel.toExponential(2)} of the largest` });
  // The governing stress (kernel 0.33.102): the larger of the biggest von Mises stress and the largest tension; a file
  // from an older kernel has no tension, its factor measured against von Mises alone.
  const tension = answer.maxPrincipal ?? 0;
  const governing = Math.max(answer.maxVonMises, tension);
  const against = tension > answer.maxVonMises ? `largest tension ${tension} MPa` : `biggest stress ${answer.maxVonMises} MPa`;
  if (answer.safetyFactor === null) out.push({ name: "safety factor", ok: governing === 0, words: governing === 0 ? "nothing is stressed, so there is no safety factor" : `no safety factor, yet the ${against}` });
  else {
    const want = sent.strength / governing;
    const g = Math.abs(answer.safetyFactor - want) / want;
    out.push({ name: "safety factor", ok: g <= SUMS_AGREE, words: `${answer.safetyFactor} against strength ${sent.strength} MPa / ${against} = ${want} (off by ${g.toExponential(2)})` });
  }
  return out;
}

/** Every number list and single number of two heat answers compared, as `answerGaps`. */
export function heatAnswerGaps(got: HeatTestResult, want: HeatTestResult): string[] {
  const out: string[] = [];
  const lists = ["points", "triangles", "triangleFaces", "temperature", "flux", "hottestAt", "coldestAt", "maxFluxAt", "supplied", "heated", "convected"] as const;
  // A file from before kernel 0.33.102 has no largest tension to compare.
  const older = (k: string) => (k === "maxPrincipal" || k === "maxPrincipalAt") && (want as unknown as Record<string, unknown>)[k] === undefined;
  for (const k of lists) {
    if (older(k)) continue;
    const g = largestGap(got[k], want[k]);
    if (!(g <= SAME_ANSWER)) out.push(got[k].length !== want[k].length ? `${k} has ${got[k].length} numbers, the file ${want[k].length}` : `${k} differs by up to ${g.toExponential(2)} of its largest`);
  }
  const ones = ["hottest", "coldest", "maxFlux", "outside", "size", "nodes", "elements", "worstQuality", "iterations", "relativeResidual"] as const;
  for (const k of ones) if (!older(k) && !(largestGap([got[k]], [want[k]]) <= SAME_ANSWER)) out.push(`${k} is ${got[k]}, the file ${want[k]}`);
  if (got.method !== want.method) out.push(`method is ${got.method}, the file ${want.method}`);
  return out;
}

/**
 * How far the heat books may be off, as a share of `heatScale`, on top of the solve's own relative residual: the kernel
 * balances them "to the solve's residual times the node flows" (its heat module's notes), so an answer solved to a
 * residual r balances to about r of the heat moved; this adds room for round-off only.
 */
export const HEAT_BOOKS_ROUND_OFF = 1e-9;

/**
 * A heat answer's own sums, independent of the solver: the heat put in (held groups' `supplied`, heaters' `heated`)
 * equals the heat taken out by the fluids (`convected`) to the solve's residual plus round-off; each heater given in
 * watts put exactly that in (the kernel spreads it over the faces exactly); and no temperature on the surface lies
 * further outside the range the test allows than the answer's `outside` says (the maximum principle: with no heat made
 * inside, nothing is colder than the coldest hold or fluid unless heat is taken out, nor hotter than the hottest
 * unless heat is put in).
 */
export function heatSumChecks(sent: HeatTest, answer: HeatTestResult): RerunCheck[] {
  const out: RerunCheck[] = [];
  const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);
  const into = sum(answer.supplied) + sum(answer.heated);
  const outOf = sum(answer.convected);
  const scale = heatScale(answer, sent);
  const off = Math.abs(into - outOf);
  const allowed = (answer.relativeResidual + HEAT_BOOKS_ROUND_OFF) * scale;
  out.push({ name: "heat books balance", ok: off <= allowed, words: `${into.toPrecision(8)} W in, ${outOf.toPrecision(8)} W out: off by ${off.toExponential(2)} W, ${(scale === 0 ? 0 : off / scale).toExponential(2)} of the heat's size (allowed: the solve's residual ${answer.relativeResidual.toExponential(2)} + ${HEAT_BOOKS_ROUND_OFF})` });
  const heaters = (sent.heated ?? []).map((g, i) => ("power" in g ? { want: g.power, got: answer.heated[i], i } : null)).filter((x) => x !== null);
  if (heaters.length > 0) {
    const worst = Math.max(...heaters.map((h) => Math.abs(h.got - h.want) / Math.abs(h.want)));
    out.push({ name: "heaters put in their power", ok: worst <= SUMS_AGREE, words: heaters.map((h) => `heater ${h.i + 1}: ${h.got} W of ${h.want} W`).join("; ") + ` (off by up to ${worst.toExponential(2)})` });
  }
  const temps = [...(sent.held ?? []).map((g) => g.temperature), ...(sent.cooled ?? []).map((g) => g.ambient)];
  const heat = (sent.heated ?? []).map((g) => ("power" in g ? g.power : g.flux));
  const lo = temps.length === 0 || heat.some((h) => h < 0) ? -Infinity : Math.min(...temps);
  const hi = temps.length === 0 || heat.some((h) => h > 0) ? Infinity : Math.max(...temps);
  let past = 0;
  for (const t of answer.temperature) past = Math.max(past, lo - t, t - hi);
  const slack = SUMS_AGREE * (1 + Math.max(...temps.map(Math.abs), Math.abs(answer.hottest), Math.abs(answer.coldest)));
  const range = `${Number.isFinite(lo) ? `${lo} °C` : "no lowest"} to ${Number.isFinite(hi) ? `${hi} °C` : "no highest"}`;
  out.push({ name: "temperatures within what the test allows", ok: past <= answer.outside + slack, words: `the test allows ${range}; the surface strays ${past.toExponential(2)} K past it, and the answer says up to ${answer.outside.toExponential(2)} K` });
  return out;
}

/** Deep equality of two JSON values, numbers exactly. */
function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Reads test file `text` and runs it again on `kernel` (Node's: node-kernel.ts), every check in the report. Throws only
 * when the file doesn't read (`readTestFile`'s words); everything after is a check that passes or fails.
 */
export async function rerunTestFile(text: string, kernel: KernelCalls): Promise<RerunReport> {
  const file = readTestFile(text);
  const checks: RerunCheck[] = [];
  const check = (name: string, ok: boolean, words: string) => checks.push({ name, ok, words });
  const version = await kernel.call("kernel_version");
  check("same kernel", version === file.kernel.version, version === file.kernel.version ? `kernel ${version}, as the file` : `this kernel is ${version}, the file's ${file.kernel.version}: its answer may differ for that reason alone`);
  const project = projectFromJson(JSON.stringify(file.project), [designWorkspace, simulateWorkspace]);
  const found = readTestLab(project.workspaces.simulate).studies.find((s) => s.id === file.studyId)!;
  const registry = new RepresentationRegistry();
  registerDesign(registry, kernel);
  // The part: its exact boundary and its faces, as the file has them (the joined part's when the study joins bodies).
  const samePart = async (lent: LentBody) => {
    let step: string | null = null;
    let stepRefused: string | null = null;
    try {
      step = await kernel.call("body_step", lent.handle);
    } catch (e) {
      stepRefused = e instanceof Error ? e.message : String(e);
    }
    check("same exact part (STEP)", step === file.part.step && stepRefused === file.part.stepRefused, step === file.part.step ? (step === null ? `no STEP either time: ${stepRefused}` : `the rebuilt part's STEP is the file's, ${step.length.toLocaleString("en")} characters`) : "the rebuilt part's STEP differs from the file's");
    const faces = fileFaces(lent.faces);
    check("same faces", sameJson(faces, file.part.faces), sameJson(faces, file.part.faces) ? `${faces.length} faces, each with the file's name, area and normal` : `the rebuilt part's faces differ from the file's (${faces.length} now, ${file.part.faces.length} in the file)`);
  };
  if (file.kind === "heat") {
    const study = found as HeatStudy;
    const thermal = file.material.thermal;
    const now = study.material === null ? undefined : materialLibrary().get(study.material);
    const same = now?.thermal !== undefined && sameJson(now.thermal, thermal);
    check("same material", same, now === undefined ? `this build has no material ${study.material}` : same ? `${file.material.name}, the same numbers as this build's library` : `${file.material.name}'s heat numbers in this build's library differ from the file's; the file's are used`);
    let answer: HeatTestResult | null = null;
    try {
      const group = joinGroup(study, registry.objectsOf(BODIES_LISTER, project));
      if (group.missing.length > 0) throw new Error(group.missing.join(" "));
      const run = async (lent: LentBody, on: StudyNow) => {
        await samePart(lent);
        // The set-up: the study turned into the kernel's heat test by TestLab's own code (with this build's material).
        const sent = heatTestOf(study, on);
        check("same test sent", !("refused" in sent) && sameJson(sent, file.sent), "refused" in sent ? `TestLab refuses the study now: ${sent.refused}` : sameJson(sent, file.sent) ? `${file.sent.held?.length ?? 0} held, ${file.sent.heated?.length ?? 0} heated and ${file.sent.cooled?.length ?? 0} cooled groups, as the file` : "the study turns into a different heat test from the one the file says was sent");
        answer = await kernel.call("heat_test", lent.handle, file.sent);
      };
      const out =
        group.bodies.length > 1
          ? await withJoined(registry, kernel, project, study, group.bodies, run)
          : await registry.withBody(GEOMETRY_OWNER, project, study.body!.ref, studyFaces(study).map((f) => f.ref), (lent) => run(lent, studyOn(study, lent.faces)));
      if (out !== undefined && "refused" in out) throw new Error(out.refused);
    } catch (e) {
      check("rebuilt and run", false, `couldn't rebuild the part or run its test: ${e instanceof Error ? e.message : String(e)}`);
    }
    if (answer !== null) {
      const got: HeatTestResult = answer;
      const wrong = heatAnswerProblem(got, file.sent);
      check("answer checks out", wrong === null, wrong ?? "the new answer passes every check the page makes before showing one");
      const gaps = heatAnswerGaps(got, file.answer);
      check("same answer", gaps.length === 0, gaps.length === 0 ? `every number within ${SAME_ANSWER} of the file's (hottest ${got.hottest} °C, coldest ${got.coldest} °C)` : gaps.join("; "));
    }
    for (const c of heatSumChecks(file.sent, file.answer)) check(`file's ${c.name}`, c.ok, c.words);
    return { file, checks, answer };
  }
  const study = found;
  if (!isStress(study)) throw new Error(`study ${file.studyId} is a heat study, but the file is a stress Run's`); // readTestFile refuses this
  // The material: the numbers the file says were used, against the study's material in this build's library.
  const mechanical = file.material.mechanical;
  const now = study.material === null ? undefined : materialLibrary().get(study.material);
  check("same material", now !== undefined && sameJson(now.mechanical, mechanical), now === undefined ? `this build has no material ${study.material}` : sameJson(now.mechanical, mechanical) ? `${file.material.name}, the same numbers as this build's library` : `${file.material.name}'s numbers in this build's library differ from the file's; the file's are used`);
  let answer: StressTestResult | null = null;
  try {
    // A study joining bodies for the test (TestLab Join) is run on the bodies joined as the page joins them, so the
    // part, its faces and the test are the joined part's, as the file recorded them.
    const group = joinGroup(study, registry.objectsOf(BODIES_LISTER, project));
    if (group.missing.length > 0) throw new Error(group.missing.join(" "));
    const run = async (lent: LentBody, on: StudyNow) => {
      await samePart(lent);
      // The set-up: the study turned into the kernel's test by TestLab's own code, against the test the file says was sent.
      const sent = stressTestOf(study, on, mechanical);
      check("same test sent", !("refused" in sent) && sameJson(sent, file.sent), "refused" in sent ? `TestLab refuses the study now: ${sent.refused}` : sameJson(sent, file.sent) ? `${file.sent.held.length} held faces and ${file.sent.loads.length} loads, as the file` : "the study turns into a different test from the one the file says was sent");
      // The test the file says was sent, run again.
      answer = await kernel.call("stress_test", lent.handle, file.sent);
    };
    const out =
      group.bodies.length > 1
        ? await withJoined(registry, kernel, project, study, group.bodies, run)
        : await registry.withBody(GEOMETRY_OWNER, project, study.body!.ref, studyFaces(study).map((f) => f.ref), (lent) => run(lent, studyOn(study, lent.faces)));
    if (out !== undefined && "refused" in out) throw new Error(out.refused);
  } catch (e) {
    check("rebuilt and run", false, `couldn't rebuild the part or run its test: ${e instanceof Error ? e.message : String(e)}`);
  }
  if (answer !== null) {
    const got: StressTestResult = answer;
    const wrong = answerProblem(got, file.sent.strength, file.sent.loads);
    check("answer checks out", wrong === null, wrong ?? "the new answer passes every check the page makes before showing one");
    const gaps = answerGaps(got, file.answer);
    check("same answer", gaps.length === 0, gaps.length === 0 ? `every number within ${SAME_ANSWER} of the file's (biggest stress ${got.maxVonMises} MPa, bend ${got.maxDisplacement} mm, safety factor ${got.safetyFactor})` : gaps.join("; "));
  }
  for (const c of sumChecks(file.sent, file.answer)) check(`file's ${c.name}`, c.ok, c.words);
  return { file, checks, answer };
}

/** A report as lines of text: each check as PASS or FAIL with its words, then the file's summary. */
export function reportText(r: RerunReport): string {
  return [...r.checks.map((c) => `${c.ok ? "PASS" : "FAIL"} ${c.name}: ${c.words}`), "", r.file.summary].join("\n");
}
