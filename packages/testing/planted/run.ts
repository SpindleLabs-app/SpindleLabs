// Plants each of MODEL_FAULTS in the real code (model-faults.ts), one at a
// time, runs the check meant to catch it and reports which caught it
// (step 24e3); from step 26c NAMING_PLANTS too, Design's sketch on a face, and STACK_PLANTS, stacked face sketches. Edits the source in place and always puts it back; refuses to
// start when a file it would edit has changes of its own.
//
//   node --experimental-strip-types --no-warnings planted/run.ts [fault ... | --naming | --stack | --share K/N]
//
// --share K/N runs every plant whose place in the whole list, counted from 0,
// leaves K over when divided by N (after the unplanted runs), so the nightly
// job (nightly.yml `plants`, test audit 4 Dec AE-4) checks each plant once
// every N nights. A kill (SIGTERM, SIGINT) puts the planted file back before
// the runner stops.
//
// from packages/testing, after the WASM build (`npm run build` in
// apps/fission). With no faults named it first runs everything unplanted
// (which must pass), then every plant. Exits non-zero when a plant isn't caught,
// is caught by another check than `caught` records, or no longer applies.

import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { MODEL_FAULTS, type ModelFault } from "../src/timeline-model.ts";
import { NAMING_PLANTS, PLANTS, type Plant } from "./model-faults.ts";
import { STACK_PLANTS, type StackPlant } from "./stack-plants.ts";

const ROOT = new URL("../../../", import.meta.url);
const TESTING = new URL("../", import.meta.url);
const node = ["--experimental-strip-types", "--no-warnings"];
/**
 * Node's test runner as the checks below read it: TAP, named, never left to Node's default reporter. Under the
 * nightly's Node 24 the journeys' output had no "not ok N - title" line, so on 4 Dec every naming and stack plant
 * was recorded as a bare "failed:" and judged WRONG though caught (test audit batch 9; Node 22 still printed TAP).
 * planted.test.ts runs a failing test through it and reads it back.
 */
export const TAP_TEST = [...node, "--test", "--test-reporter=tap"];

/** The text of `file` with every edit of the plant made; throws when a find isn't there exactly once. */
export function planted(text: string, plant: Pick<Plant, "edits">, file: string): string {
  for (const e of plant.edits.filter((x) => x.file === file)) {
    const at = text.indexOf(e.find);
    if (at < 0 || text.indexOf(e.find, at + 1) >= 0) throw new Error(`${file}: the text to replace is in it ${at < 0 ? "no" : "more than one"} time(s): ${e.find}`);
    text = text.slice(0, at) + e.replace + text.slice(at + e.find.length);
  }
  return text;
}

/** The check that failed: the timeline session's, or "history-fuzz: <first assertion line>"; null when it passed. */
function runCheck(run: Plant["run"][number] | "stack"): string | null {
  if (run === "timeline" || run === "split") {
    const r = spawnSync(process.execPath, [...node, "planted/session.ts", ...(run === "split" ? ["split"] : [])], { cwd: TESTING, encoding: "utf8" });
    const line = r.stdout.trim().split("\n").pop() ?? "";
    if (r.status !== 0 || !line.startsWith("{")) return `threw: ${(r.stderr || line).trim().split("\n").slice(-3).join(" ")}`;
    return JSON.parse(line).check;
  }
  if (run === "naming") {
    // The naming journey (step 26c), then the half disc's (27b), the projections' (27d), 27e's hunt's and a Combine's
    // pieces' (hunt 11-06), saving no regression for a bug planted on purpose (FISSION_PLANTED).
    for (const journey of ["naming", "half-disc", "projection", "projection-hunt", "combine-piece-identity"]) {
      const r = spawnSync(process.execPath, [...TAP_TEST, `journeys/${journey}.journey.ts`], { cwd: TESTING, encoding: "utf8", env: { ...process.env, FISSION_PLANTED: "1" } });
      if (r.status === 0) continue;
      const title = /^not ok \d+ - (.*)$/m.exec(r.stdout)?.[1] ?? "failed";
      const words = /^\s+error: (.*)$/m.exec(r.stdout)?.[1] ?? "";
      return `${journey}: ${title}: ${words.slice(0, 200)}`;
    }
    return null;
  }
  if (run === "follow") {
    // SL #759 item 4's journey: a block on a part pulled out of Box 1's side face follows Box 1's Move when edited.
    const r = spawnSync(process.execPath, [...TAP_TEST, "journeys/merged-top-extrude-join.journey.ts"], { cwd: TESTING, encoding: "utf8", env: { ...process.env, FISSION_PLANTED: "1" } });
    if (r.status === 0) return null;
    const title = /^not ok \d+ - (.*)$/m.exec(r.stdout)?.[1] ?? "failed";
    return `merged-top-extrude-join: ${title}`;
  }
  if (run === "stack") {
    // The stacked face sketches' journey, stopping at its first failure and saving no regression (FISSION_PLANTED).
    const r = spawnSync(process.execPath, [...TAP_TEST, "journeys/face-stack.journey.ts"], { cwd: TESTING, encoding: "utf8", env: { ...process.env, FISSION_PLANTED: "1" } });
    if (r.status === 0) return null;
    const title = /^not ok \d+ - (.*)$/m.exec(r.stdout)?.[1] ?? "failed";
    const words = /^\s+error: (?:\|-\n\s+)?(.*)$/m.exec(r.stdout)?.[1] ?? "";
    return `face-stack: ${title}: ${words.slice(0, 200)}`;
  }
  const r = spawnSync(process.execPath, [...TAP_TEST, "test/history-fuzz.test.ts"], { cwd: TESTING, encoding: "utf8" });
  if (r.status === 0) return null;
  // Its assertions name the step ("seed 1 step 286: line-5 was used before"); the first one that failed is the record.
  const why = /seed \d+ step \d+[^'\n]*/.exec(r.stdout)?.[0] ?? "failed";
  return `history-fuzz: ${why.trim()}`;
}

/** A plant by name: one of MODEL_FAULTS, of NAMING_PLANTS (step 26c) or of STACK_PLANTS. */
const plantOf = (name: string): Plant | StackPlant => (Object.hasOwn(PLANTS, name) ? PLANTS[name as ModelFault] : Object.hasOwn(NAMING_PLANTS, name) ? NAMING_PLANTS[name] : STACK_PLANTS[name]);

/** The plants of share `k` of `n` (`--share K/N`): every n-th of `all` from the k-th, in order. */
export function shareOf<T>(all: readonly T[], spec: string): T[] {
  const m = /^(\d+)\/(\d+)$/.exec(spec);
  const [k, n] = m === null ? [NaN, NaN] : [Number(m[1]), Number(m[2])];
  if (!(n >= 1 && k < n)) throw new Error(`--share takes K/N with 0 <= K < N, not ${JSON.stringify(spec)}`);
  return all.filter((_, i) => i % n === k);
}

/** Set by a kill signal: the plant being checked is put back and no other is planted. */
let stopping = false;

function main(names: string[]) {
  // "--naming": every naming plant.
  if (names.length === 1 && names[0] === "--naming") names = Object.keys(NAMING_PLANTS);
  // "--stack": every stacked face sketch plant.
  if (names.length === 1 && names[0] === "--stack") names = Object.keys(STACK_PLANTS);
  const share = names.length === 2 && names[0] === "--share" ? names[1] : null;
  const everyPlant = [...MODEL_FAULTS, ...Object.keys(NAMING_PLANTS), ...Object.keys(STACK_PLANTS)];
  if (share !== null) names = [];
  for (const n of names) if (!(MODEL_FAULTS as readonly string[]).includes(n) && !Object.hasOwn(NAMING_PLANTS, n) && !Object.hasOwn(STACK_PLANTS, n)) throw new Error(`${n} is not one of MODEL_FAULTS, NAMING_PLANTS or STACK_PLANTS`);
  const faults: string[] = names.length ? names : share !== null ? shareOf(everyPlant, share) : everyPlant;
  const files = [...new Set(faults.flatMap((f) => plantOf(f).edits.map((e) => e.file)))];
  const dirty = execFileSync("git", ["status", "--porcelain", "--", ...files], { cwd: ROOT, encoding: "utf8" }).trim();
  if (dirty) throw new Error(`these files have changes of their own; commit or stash them first:\n${dirty}`);

  let bad = 0;
  if (names.length === 0)
    for (const run of ["timeline", "history", "naming", "stack", "follow"] as const) {
      const got = runCheck(run);
      console.log(`unplanted ${run}: ${got === null ? "passes" : `FAILS (${got})`}`);
      if (got !== null) return 1;
    }
  for (const fault of faults) {
    if (stopping) break;
    const plant = plantOf(fault);
    const before = new Map(files.map((f) => [f, readFileSync(new URL(f, ROOT), "utf8")]));
    let got: string | null;
    try {
      for (const f of new Set(plant.edits.map((e) => e.file))) writeFileSync(new URL(f, ROOT), planted(before.get(f)!, plant, f));
      got = null;
      for (const run of plant.run) {
        got = runCheck(run);
        if (got !== null) break;
        console.log(`       ${fault}: not caught by the ${run} check`);
      }
    } catch (e) {
      got = `did not apply: ${e instanceof Error ? e.message : e}`;
    } finally {
      for (const [f, text] of before) writeFileSync(new URL(f, ROOT), text);
    }
    const ok = got !== null && !got.startsWith("did not apply") && !got.startsWith("threw") && got.includes(plant.caught) && plant.caught !== "";
    if (!ok) bad++;
    console.log(`${ok ? "caught" : "WRONG "} ${fault}: ${got ?? "NOT CAUGHT"}${got !== null && plant.caught && !got.includes(plant.caught) ? ` (recorded: ${plant.caught})` : ""}`);
  }
  if (stopping) {
    console.log("stopped by a signal: every planted file put back");
    return 1;
  }
  console.log(bad === 0 ? `all ${faults.length} caught as recorded` : `${bad} of ${faults.length} not caught as recorded`);
  return bad === 0 ? 0 : 1;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  // A signal's handler runs once the check under way returns (spawnSync holds the loop), after its finally has put the
  // file back; without one Node would stop at once and leave the plant in the source.
  for (const signal of ["SIGTERM", "SIGINT"] as const) process.on(signal, () => (stopping = true));
  process.exitCode = main(process.argv.slice(2));
}
