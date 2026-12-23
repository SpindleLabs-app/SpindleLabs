// stryker/check.mjs's matching of survivors to explained.json: a survivor is
// keyed by its file, kind, code and replacement, so two identical ones (the
// same `1 + 2` on two lines) share a key, and each needs its own entry.
import { test } from "node:test";
import assert from "node:assert/strict";
// @ts-expect-error: a plain .mjs script with no types
import { compare } from "../stryker/check.mjs";

const source = "const a = 1 + 2;\nconst b = 1 + 2;\n";
/** A surviving `1 + 2` -> `1 - 2` on `line`: "1" is the 11th character, the end column is one past the "2" (16). */
const plus = (line: number) => ({
  status: "Survived",
  mutatorName: "ArithmeticOperator",
  replacement: "1 - 2",
  location: { start: { line, column: 11 }, end: { line, column: 16 } },
});
const report = (lines: number[]) => ({ files: { "src/a.ts": { source, mutants: lines.map(plus) } } });
const entry = { file: "packages/x/src/a.ts", mutator: "ArithmeticOperator", original: "1 + 2", replacement: "1 - 2", why: "Never read." };
const KEY = "packages/x/src/a.ts | ArithmeticOperator | 1 + 2 => 1 - 2";

test("hand-checked: one survivor, one entry, nothing to say", () => {
  assert.deepEqual(compare([entry], report([1]), "packages/x", "x"), { problems: [], summary: "x: 1 survivors, all explained: true" });
});

test("two identical survivors and one entry: the second is unexplained", () => {
  // By hand: both lines' `1 + 2` survive, one entry explains one of them.
  const { problems, summary } = compare([entry], report([1, 2]), "packages/x", "x");
  assert.deepEqual(problems, [`UNEXPLAINED survivor at packages/x/src/a.ts:2: ${KEY}`]);
  assert.equal(summary, "x: 2 survivors, all explained: false");
  // Each with its own entry: explained.
  assert.deepEqual(compare([entry, entry], report([1, 2]), "packages/x", "x").problems, []);
});

test("two entries and one survivor left: the extra entry must go", () => {
  assert.deepEqual(compare([entry, entry], report([2]), "packages/x", "x").problems,
    [`explained.json lists a mutant that no longer survives (remove it): ${KEY}`]);
  // Killed mutants and other folders' entries count for nothing.
  const killed = { files: { "src/a.ts": { source, mutants: [{ ...plus(1), status: "Killed" }] } } };
  assert.deepEqual(compare([{ ...entry, file: "packages/y/src/a.ts" }], killed, "packages/x", "x").problems, []);
});

test("an explained mutant that only ran out of time keeps its entry; a killed one, or a second entry, does not", () => {
  // bug-reports#27: one of Design's eight equivalent `maker === null => false` timed out on a busy runner (16 Dec),
  // its entry was removed as stale, and the next night it survived unexplained.
  const timedOut = (line: number) => ({ ...plus(line), status: "Timeout" });
  const killed = (line: number) => ({ ...plus(line), status: "Killed" });
  const of = (mutants: object[]) => ({ files: { "src/a.ts": { source, mutants } } });
  // By hand: line 1 survives, line 2 timed out; two entries, neither is stale, and the summary counts the one survivor.
  assert.deepEqual(compare([entry, entry], of([plus(1), timedOut(2)]), "packages/x", "x"), { problems: [], summary: "x: 1 survivors, all explained: true" });
  // The same with line 2 killed: the second entry is stale.
  assert.deepEqual(compare([entry, entry], of([plus(1), killed(2)]), "packages/x", "x").problems, [`explained.json lists a mutant that no longer survives (remove it): ${KEY}`]);
  // One timed out, three entries: the third is still one too many.
  assert.deepEqual(compare([entry, entry, entry], of([plus(1), timedOut(2)]), "packages/x", "x").problems, [`explained.json lists a mutant that no longer survives (remove it): ${KEY}`]);
  // A timed-out mutant with no entry is not a survivor to explain.
  assert.deepEqual(compare([], of([timedOut(1)]), "packages/x", "x"), { problems: [], summary: "x: 0 survivors, all explained: true" });
});

// Test audit batch 9: two explained.json entries had their code cut at "||" (an entry written from a
// survivor's "file | kind | code => replacement" line split on "|"), so they matched nothing and the nightly
// Design target went red on two harmless survivors. Every entry must name code its file really holds.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

type Entry = { file: string; mutator: string; original: string; replacement: string; why: string };
const root = fileURLToPath(new URL("../../../", import.meta.url));
const flat = (s: string) => s.replace(/\s+/g, " ");

/** What is wrong with one explained.json entry, in words; empty when it is well made. */
function entryProblems(e: Entry, sourceOf: (file: string) => string | undefined): string[] {
  const out: string[] = [];
  const source = sourceOf(e.file);
  if (source === undefined) out.push(`${e.file}: no such file`);
  if (e.original === "" || e.original !== e.original.trim()) out.push(`${e.file}: code ${JSON.stringify(e.original)} is empty or has spaces at an end`);
  else if (source !== undefined && !flat(source).includes(e.original)) out.push(`${e.file}: code ${JSON.stringify(e.original)} is not in the file`);
  if (e.replacement !== e.replacement.trim()) out.push(`${e.file}: replacement ${JSON.stringify(e.replacement)} has spaces at an end`);
  if (/^[\s|]/.test(e.why) || e.why.trim().length < 20) out.push(`${e.file}: why ${JSON.stringify(e.why.slice(0, 40))} is cut or too short`);
  return out;
}

test("every explained.json entry names code that is in its file, whole, with a reason", () => {
  const all = JSON.parse(readFileSync(new URL("../stryker/explained.json", import.meta.url), "utf8")) as Entry[];
  const read = (file: string) => { try { return readFileSync(root + file, "utf8"); } catch { return undefined; } };
  assert.ok(all.length > 800);
  assert.deepEqual(all.flatMap((e) => entryProblems(e, read)), []);
});

test("a cut entry is refused, each way it can be cut", () => {
  const src = (f: string) => (f === "a.ts" ? "if (x !== 1 ||\n    y) go();" : undefined);
  const good: Entry = { file: "a.ts", mutator: "LogicalOperator", original: "x !== 1 || y", replacement: "x !== 1 && y", why: "Only ever reached with y true." };
  assert.deepEqual(entryProblems(good, src), []);
  // The 4 Dec breakage: the code cut at "||" (a trailing space) and the rest pushed into why.
  assert.deepEqual(entryProblems({ ...good, original: "x !== 1 ", replacement: "", why: " y|x !== 1 && y|Only ever reached." }, src), [
    'a.ts: code "x !== 1 " is empty or has spaces at an end',
    'a.ts: why " y|x !== 1 && y|Only ever reached." is cut or too short',
  ]);
  assert.deepEqual(entryProblems({ ...good, replacement: "x !== 1 " }, src), ['a.ts: replacement "x !== 1 " has spaces at an end']);
  assert.deepEqual(entryProblems({ ...good, original: "x === 1 || y" }, src), ['a.ts: code "x === 1 || y" is not in the file']);
  assert.deepEqual(entryProblems({ ...good, file: "b.ts" }, src), ["b.ts: no such file"]);
});
