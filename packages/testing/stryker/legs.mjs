// A target too big for one nightly runner runs in legs, one runner each (its "legs" in <target>.json; design ran past the
// hosted limit, bug-reports#104): leg K mutates its own part of the target's line range with everything else (command,
// tests and their order, time limit) the same, so every mutant gets the verdict it had. The cuts fall where a top-level
// function starts, so no mutant lies across one, and are worked out here from the source: only the whole range is written
// down (design.json), and it moves as before. check.mjs joins the legs' reports and judges them as one, since
// explained.json counts identical survivors over the whole file.
//
//   node legs.mjs <target> <K> <folder> <out>   writes leg K's config (its report beside it, <target>-<K>.json) to <out>
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

/** "src/a.ts:3-90" as its file and its first and last line. */
export function readRange(entry) {
  const m = /^(.+):(\d+)-(\d+)$/.exec(entry);
  if (!m) throw new Error(`"${entry}" is not file:first-last`);
  return { file: m[1], first: Number(m[2]), last: Number(m[3]) };
}

/**
 * Lines `first` to `last` of `source` in `n` parts that follow on from each other, [first, last] each: about as long as
 * each other, cut only just before a line that starts a top-level function.
 */
export function cutRange(source, first, last, n) {
  const lines = source.split("\n");
  const starts = [];
  for (let line = first + 1; line <= last; line++) if (/^(export )?(default )?(async )?function\b/.test(lines[line - 1])) starts.push(line);
  const cuts = [];
  for (let k = 1; k < n; k++) {
    const wanted = first + ((last - first + 1) * k) / n;
    const free = starts.filter((s) => s > (cuts.at(-1) ?? first));
    if (free.length === 0) throw new Error(`lines ${first} to ${last} can't be cut in ${n}: too few top-level functions`);
    cuts.push(free.reduce((best, s) => (Math.abs(s - wanted) < Math.abs(best - wanted) ? s : best)));
  }
  const from = [first, ...cuts];
  return from.map((a, i) => [a, (from[i + 1] ?? last + 1) - 1]);
}

/** Leg K's "mutate" for a target's config, `read` giving a source file's text. */
export function legMutate(config, leg, read) {
  if (!Number.isInteger(leg) || leg < 1 || leg > config.legs) throw new Error(`no leg ${leg}: this target runs in ${config.legs}`);
  if (config.mutate.length !== 1) throw new Error("a target in legs mutates one line range of one file");
  const { file, first, last } = readRange(config.mutate[0]);
  const [a, b] = cutRange(read(file), first, last, config.legs)[leg - 1];
  return [`${file}:${a}-${b}`];
}

/**
 * The legs' reports (in order, null for one that never came) as the one report the whole target would have given, or why
 * not: every leg must be there, have mutated just its own part, and on the source as it is.
 */
export function joinLegs(config, reports, read) {
  const problems = [];
  const { file } = readRange(config.mutate[0]);
  const source = read(file);
  const mutants = [];
  for (let k = 1; k <= config.legs; k++) {
    const report = reports[k - 1];
    if (!report) {
      problems.push(`leg ${k} of ${config.legs} left no report (it stopped, or ran out of time)`);
      continue;
    }
    const wanted = legMutate(config, k, read);
    const files = Object.keys(report.files);
    if (JSON.stringify(report.config?.mutate) !== JSON.stringify(wanted)) problems.push(`leg ${k} of ${config.legs} mutated ${JSON.stringify(report.config?.mutate)}, not ${JSON.stringify(wanted)}`);
    else if (files.length !== 1 || files[0] !== file || report.files[file].source !== source) problems.push(`leg ${k} of ${config.legs} is not of ${file} as it is here`);
    else mutants.push(...report.files[file].mutants);
  }
  return problems.length > 0 ? { problems } : { problems, report: { files: { [file]: { source, mutants } } } };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [target, leg, folder, out] = process.argv.slice(2);
  const config = JSON.parse(readFileSync(join(here, `${target}.json`), "utf8"));
  if (!config.legs) throw new Error(`${target} doesn't run in legs`);
  const mutate = legMutate(config, Number(leg), (f) => readFileSync(join(folder, f), "utf8"));
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify({ ...config, mutate, jsonReporter: { fileName: join(dirname(out), `${target}-${leg}.json`) } }));
  console.log(`${target} leg ${leg} of ${config.legs}: ${mutate[0]}`);
}
