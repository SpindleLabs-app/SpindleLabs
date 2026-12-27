// Reads the Stryker reports run.sh made and fails on any surviving mutant
// that explained.json does not explain, or that it explains but the tests
// now kill (so the list stays true; one that only ran out of time keeps
// its entry). A mutant is matched by its file, kind,
// the code it changed and what it changed it to, not by line number.
//   node check.mjs core print             the reports run.sh left
//   node check.mjs --legs <folder> design  a target run in legs: their reports <folder>/design-1.json… joined first
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { joinLegs } from "./legs.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "../../..");
const dirs = { core: "packages/core", design: "workspaces/design", storage: "packages/storage", account: "packages/account", model: "packages/core", svg: "packages/core", viewport: "packages/viewport", ai: "packages/ai", naming: "packages/testing", combine: "workspaces/design", print: "packages/print", solid: "packages/print", slice: "packages/print", kernel: "packages/core", testlab: "workspaces/simulate" };
const key = (m) => `${m.file} | ${m.mutator} | ${m.original} => ${m.replacement}`;

/** The text between two Stryker locations (lines and columns count from 1). */
function slice(source, { start, end }) {
  const lines = source.split("\n").slice(start.line - 1, end.line);
  lines[lines.length - 1] = lines[lines.length - 1].slice(0, start.line === end.line ? end.column - 1 : end.column - 1);
  lines[0] = lines[0].slice(start.column - 1);
  return lines.join("\n").replace(/\s+/g, " ");
}

/** One target's problems, one line each, then its summary line: `report` is Stryker's JSON for the folder `dir`. */
export function compare(explained, report, dir, target) {
  const problems = [];
  // Every survivor under its key: two identical mutants (the same code on
  // two lines) share one, and each needs an entry of its own.
  const surviving = new Map();
  // A mutant that ran out of time counts as killed in Stryker's score, but it
  // proves nothing about an explained one: on a busy runner an equivalent
  // mutant can miss the time limit one night and survive the next. So an
  // entry whose mutant timed out is not called stale (bug-reports#27: one of
  // Design's eight `maker === null => false` timed out on 16 Dec, its entry
  // was removed as stale, and the next night it survived unexplained).
  const timedOut = new Map();
  const checkedFiles = new Set();
  for (const [file, { source, mutants }] of Object.entries(report.files)) {
    const path = `${dir}/${file}`;
    checkedFiles.add(path);
    for (const m of mutants) {
      if (m.status !== "Survived" && m.status !== "NoCoverage" && m.status !== "Timeout") continue;
      const s = { file: path, mutator: m.mutatorName, original: slice(source, m.location), replacement: m.replacement.replace(/\s+/g, " ") };
      if (m.status === "Timeout") {
        timedOut.set(key(s), (timedOut.get(key(s)) ?? 0) + 1);
        continue;
      }
      surviving.set(key(s), [...(surviving.get(key(s)) ?? []), { ...s, line: m.location.start.line }]);
    }
  }
  const known = new Map();
  for (const e of explained) if (checkedFiles.has(e.file)) known.set(key(e), (known.get(key(e)) ?? 0) + 1);
  let total = 0;
  for (const [k, list] of surviving) {
    total += list.length;
    for (const s of list.slice(known.get(k) ?? 0)) problems.push(`UNEXPLAINED survivor at ${s.file}:${s.line}: ${k}`);
  }
  for (const [k, n] of known)
    for (let i = (surviving.get(k)?.length ?? 0) + (timedOut.get(k) ?? 0); i < n; i++) problems.push(`explained.json lists a mutant that no longer survives (remove it): ${k}`);
  const unexplained = problems.some((p) => p.startsWith("UNEXPLAINED"));
  return { problems, summary: `${target}: ${total} survivors, all explained: ${!unexplained}` };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const explained = JSON.parse(readFileSync(join(here, "explained.json"), "utf8"));
  let bad = 0;
  const args = process.argv.slice(2);
  const legsIn = args[0] === "--legs" ? args.splice(0, 2)[1] : null;
  /** The legs' reports as one, its counts said as Stryker's own table says a file's; ends here, saying why, when one is missing. */
  const joined = (target) => {
    const config = JSON.parse(readFileSync(join(here, `${target}.json`), "utf8"));
    const reports = Array.from({ length: config.legs }, (_, i) => {
      const path = join(legsIn, `${target}-${i + 1}.json`);
      return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : null;
    });
    const { problems, report } = joinLegs(config, reports, (f) => readFileSync(join(root, dirs[target], f), "utf8"));
    if (problems.length > 0) {
      for (const p of problems) console.log(`${target}: ${p}`);
      process.exit(1);
    }
    for (const [file, { mutants }] of Object.entries(report.files)) {
      const n = (status) => mutants.filter((m) => m.status === status).length;
      console.log(` ${file.split("/").at(-1)} | ${mutants.length} mutants in ${config.legs} legs | ${n("Killed")} killed | ${n("Timeout")} timed out | ${n("Survived")} survived`);
    }
    return report;
  };
  for (const target of args) {
    const report = legsIn !== null ? joined(target) : JSON.parse(readFileSync(join(root, "node_modules/.cache/stryker", `${target}.json`), "utf8"));
    const { problems, summary } = compare(explained, report, dirs[target], target);
    for (const p of problems) console.log(p);
    bad += problems.length;
    console.log(summary);
  }
  if (bad) {
    console.log(`${bad} problem(s): kill each survivor with a test, or explain in explained.json why no caller can tell`);
    process.exit(1);
  }
}
