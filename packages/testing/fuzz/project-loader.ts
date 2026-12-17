// Long fuzzing of the project loader for the nightly fuzzing workflow
// (.github/workflows/fuzz.yml): rounds of 2,000 cases (src/project-fuzz.ts),
// a new seed each, until FISSION_FUZZ_SECONDS have passed. The first seed is
// FISSION_SEED (decimal) or a fresh random one. With FISSION_FUZZ_OUT=<dir>,
// each round is a line of <dir>/log.csv and a round that failed writes
// <dir>/seed-<seed>/fuzz-report.txt and each shrunk failing input.
// Exits 1 if anything failed. Replay a round: FISSION_SEED=<seed>
// FISSION_FUZZ_SECONDS=1 npm run fuzz -w @fission/testing
//
// First, exact numbers (.spindle plan PR 1): rounds of 50 projects of 400 hard
// doubles each (numberRound), a seed each, until a million doubles went through
// save, open and save; a failing round is a "numbers" line of log.csv and its
// own seed-<seed>/ folder. With FISSION_NUMBER_CORPUS=<file>, a million of the
// writer's numbers from the first seed (numberCorpus) are written there for
// the Python judge (judge/exact_json.py corpus <file>), which fuzz.yml runs next.
//
// Each round also opens 600 damaged packages (.spindle plan PR 3,
// src/package-fuzz.ts) of a real project (the drone frame, then the
// gingerbread house, in turn): a "packages" line of log.csv, and a failing
// round writes seed-<seed>/package-report.txt and each file as input-<n>.spindle.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { splitmix64 } from "../src/index.ts";
import { fuzzReport, fuzzRound, numberCorpus, numberRound, type Failure } from "../src/project-fuzz.ts";
import { packageFuzzRound } from "../src/package-fuzz.ts";

const CASES = 2000;
const seconds = Number(process.env.FISSION_FUZZ_SECONDS ?? "60");
const out = process.env.FISSION_FUZZ_OUT;
const first = process.env.FISSION_SEED;
if (first !== undefined && !/^\d+$/.test(first.trim())) throw new Error("FISSION_SEED is a decimal number");
let seed = first !== undefined ? BigInt(first.trim()) : randomBytes(8).readBigUInt64LE();

const start = Date.now();
let found = 0;
const PACKAGE_CASES = 600;
const REAL = ["../../../apps/fission/src/demo/drone.spindle", "../../../workspaces/design/src/samples/gingerbread-house.spindle"].map((f) => new Uint8Array(readFileSync(new URL(f, import.meta.url))));
let packageRounds = 0;

const DOUBLES = 1_000_000;
const corpus = process.env.FISSION_NUMBER_CORPUS;
if (corpus) writeFileSync(corpus, numberCorpus(seed, DOUBLES));
const numbersReport = (s: bigint, n: number, failures: readonly Failure[]) =>
  [`Exact numbers in project files, seed ${s}, ${n} doubles: ${failures.length} kind(s) of failure`, ...failures.map((f) => `failure: ${f.kind} | case ${f.index} | ${f.detail.slice(0, 200)} | input: input-${f.index}.json`)].join("\n") + "\n";
for (let doubles = 0, s = seed; doubles < DOUBLES; s = splitmix64(s)[0]) {
  const t = Date.now();
  const round = numberRound(s, 50, 400);
  doubles += round.doubles;
  if (round.failures.length) process.stdout.write(numbersReport(s, round.doubles, round.failures));
  if (out) {
    mkdirSync(out, { recursive: true });
    const log = join(out, "log.csv");
    if (!existsSync(log)) writeFileSync(log, "target,seed,cases,failures,seconds\n");
    appendFileSync(log, `numbers,${s},50,${round.failures.length},${((Date.now() - t) / 1000).toFixed(1)}\n`);
    if (round.failures.length) {
      const dir = join(out, `seed-${s}`);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, "fuzz-report.txt"), numbersReport(s, round.doubles, round.failures));
      for (const f of round.failures) writeFileSync(join(dir, `input-${f.index}.json`), f.input);
    }
  }
  found += round.failures.length;
}
process.stdout.write(`Exact numbers: ${DOUBLES} doubles from seed ${seed}, ${found} kind(s) of failure\n`);

do {
  const t = Date.now();
  const { failures } = fuzzRound(seed, CASES);
  const report = fuzzReport(seed, CASES, failures);
  process.stdout.write(report);
  if (out) {
    mkdirSync(out, { recursive: true });
    const log = join(out, "log.csv");
    if (!existsSync(log)) writeFileSync(log, "target,seed,cases,failures,seconds\n");
    appendFileSync(log, `project,${seed},${CASES},${failures.length},${((Date.now() - t) / 1000).toFixed(1)}\n`);
    if (failures.length) {
      const dir = join(out, `seed-${seed}`);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, "fuzz-report.txt"), report);
      for (const f of failures) writeFileSync(join(dir, `input-${f.index}.json`), f.input);
    }
  }
  found += failures.length;
  const tp = Date.now();
  const packages = await packageFuzzRound(seed, PACKAGE_CASES, REAL[packageRounds++ % REAL.length]);
  const packageReport = [`Damaged packages, seed ${seed}, ${PACKAGE_CASES} cases: ${packages.failures.length} broke the rule`, ...packages.failures.map((f) => `failure: ${f.what} | case ${f.case} | ${JSON.stringify(f.outcome).slice(0, 200)} | input: input-${f.case}.spindle`)].join("\n") + "\n";
  if (packages.failures.length) process.stdout.write(packageReport);
  if (out) {
    appendFileSync(join(out, "log.csv"), `packages,${seed},${PACKAGE_CASES},${packages.failures.length},${((Date.now() - tp) / 1000).toFixed(1)}\n`);
    if (packages.failures.length) {
      const dir = join(out, `seed-${seed}`);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, "package-report.txt"), packageReport);
      for (const f of packages.failures) writeFileSync(join(dir, `input-${f.case}.spindle`), f.bytes);
    }
  }
  found += packages.failures.length;
  seed = splitmix64(seed)[0];
} while ((Date.now() - start) / 1000 < seconds);
process.exitCode = found ? 1 : 0;
