// Exact numbers and duplicate keys in project files (.spindle plan PR 1): seeded round trips of hard doubles through
// save, open and save; the Python judge (judge/exact_json.py, a second implementation) on the golden files and a
// seeded number corpus; the fuzzer's duplicate-key model by hand; and proof that each check can fail.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { findDuplicateKey, projectFromJson, projectToJson, type DataReader } from "@fission/core";
import { checkText, duplicateKeyModel, fromBits, hardDouble, numberCorpus, numberProject, numberRound, numbersRoundTrip, READERS, toBits, validProjectText, withDuplicateKey } from "../src/project-fuzz.ts";
import { seeded } from "../src/index.ts";

const JUDGE = join(import.meta.dirname, "../judge/exact_json.py");
const GOLDEN = join(import.meta.dirname, "../../core/test/fixtures/exact-json");
const judge = (...args: string[]) => spawnSync("python3", ["-I", JUDGE, ...args], { encoding: "utf8" });
const tmp = mkdtempSync(join(tmpdir(), "exact-json-"));

test("seeded: hard doubles in real projects come back to the bit through save, open, save, and the second save is the first", () => {
  for (const seed of [1n, 0x5eedn, 20261216n]) {
    const { failures, doubles, duplicates } = numberRound(seed, 60, 400);
    assert.deepEqual(failures.map((f) => `${f.kind}: ${f.detail}`), [], `seed ${seed}`);
    assert.equal(doubles, 60 * 400);
    // Every project also went in with a key twice, and every one of those was refused for it (checkText's model).
    assert.equal(duplicates, 60, `seed ${seed}`);
  }
});

test("the hard doubles reach every kind of hard case", () => {
  const r = seeded(42n);
  const xs = Array.from({ length: 20000 }, () => hardDouble(r));
  const has = (what: string, p: (x: number) => boolean) => assert.ok(xs.some(p), `no ${what}`);
  has("−0", (x) => Object.is(x, -0));
  has("+0", (x) => Object.is(x, 0));
  has("5e-324", (x) => x === 5e-324);
  has("negative subnormal", (x) => x < 0 && x > -2.2250738585072014e-308);
  has("largest subnormal", (x) => Math.abs(x) === 2.225073858507201e-308);
  has("power of ten itself", (x) => Math.abs(x) === 1e100 || Math.abs(x) === 1e-100 || Math.abs(x) === 1e10);
  has("double just below 1e21", (x) => x === fromBits(toBits(1e21) - 1n));
  has("double just above 1e-7", (x) => x === fromBits(toBits(1e-7) + 1n));
  has("17 significant digits", (x) => /^-?\d\.\d{16}e/.test(x.toExponential()) && x.toExponential(15) !== x.toExponential() && String(x).replace(/[-.]|e.*$/g, "").replace(/^0+/, "").length === 17);
  has("2^53 + 2", (x) => x === 2 ** 53 + 2);
  has("the largest double", (x) => Math.abs(x) === Number.MAX_VALUE);
  assert.ok(xs.every(Number.isFinite));
});

test("each round-trip check can fail: a reader that loses −0, or moves a number one ulp, is caught", () => {
  const { project, numbers } = numberProject(seeded(7n), 200);
  assert.ok(numbers.some((x) => Object.is(x, -0)), "the case holds a −0");
  assert.equal(numbersRoundTrip(project), null);
  // Stand-in Design readers with one bug each, on the numbers they read.
  const breaking = (change: (x: number) => number): DataReader[] => [
    { id: "design", readData: (d) => JSON.parse(JSON.stringify(d), (_k, v) => (typeof v === "number" ? change(v) : v)) },
    ...READERS.filter((r) => r.id !== "design"),
  ];
  // Copying through JSON.stringify turns −0 into 0: the very bug the writer fixes.
  const lost = numbersRoundTrip(project, breaking((x) => x));
  assert.equal(lost?.kind, "a number changed in a save and open");
  assert.match(lost!.detail, /8000000000000000 came back 0$/);
  const off = numbersRoundTrip(project, breaking((x) => (x > 1e6 ? fromBits(toBits(x) + 1n) : x)));
  assert.equal(off?.kind, "a number changed in a save and open");
  assert.match(off!.detail, /came back/);
});

test("the fuzzer's duplicate-key model, by hand, and against the loader's own finder on seeded cases", () => {
  assert.equal(duplicateKeyModel('{"a": 1, "b": {"a": 2}}'), null);
  assert.equal(duplicateKeyModel('{"a": 1, "\\u0061": 2}'), "a");
  assert.equal(duplicateKeyModel('{"a": ["a", "a"], "b": "a"}'), null);
  assert.equal(duplicateKeyModel('{"x": {"a": 1}, "y": {"a": 1, "a": 2}}'), "a");
  assert.equal(duplicateKeyModel('{"s": "\\"a\\": 1, \\"a\\": 2"}'), null);
  const r = seeded(99n);
  let twice = 0;
  for (let i = 0; i < 300; i++) {
    const valid = validProjectText(r);
    assert.equal(duplicateKeyModel(valid), null);
    assert.equal(findDuplicateKey(valid), null);
    const dup = withDuplicateKey(r, valid);
    const model = duplicateKeyModel(dup);
    assert.equal(findDuplicateKey(dup)?.key ?? null, model, dup.slice(0, 200));
    if (model !== null) twice++;
    // And the loader refuses exactly when the model says (checkText compares them).
    assert.equal(checkText(dup), null);
  }
  assert.ok(twice > 250);
});

test("the Python judge agrees with the golden files and builds the same bytes from its own values", () => {
  const run = judge("golden", GOLDEN);
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.match(run.stdout, /ok empty[\s\S]*ok box[\s\S]*ok numbers/);
  // Design's own reader opens the golden numbers file and saving it gives the same bytes.
  const numbers = readFileSync(join(GOLDEN, "numbers.spindlelabs.json"), "utf8");
  assert.equal(projectToJson(projectFromJson(numbers, READERS)), numbers);
});

test("the Python judge reads every number SpindleLabs writes back to the same bits, and writes each the same way", () => {
  const file = join(tmp, "corpus.txt");
  writeFileSync(file, numberCorpus(20261216n, 30000));
  const run = judge("corpus", file);
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.match(run.stdout, /ok corpus \(30000 numbers\)/);
  // A whole project SpindleLabs saved, read and written again by the judge: the same bytes.
  const project = join(tmp, "project.json");
  writeFileSync(project, projectToJson(numberProject(seeded(3n), 2000).project));
  const whole = judge("project", project);
  assert.equal(whole.status, 0, whole.stdout + whole.stderr);
});

test("the judge can fail: a lost −0, a number one ulp off, a different layout and a key twice are each caught", () => {
  const lines = ["8000000000000000 -0", "3fb999999999999a 0.1", "444b1ae4d6e2ef50 1e+21"];
  const check = (body: string[], said: RegExp) => {
    const file = join(tmp, "broken.txt");
    writeFileSync(file, body.join("\n") + "\n");
    const run = judge("corpus", file);
    assert.equal(run.status, 1, run.stdout);
    assert.match(run.stdout, said);
  };
  // The three lines are right: 0.1 is 0x3fb999999999999a, 1e21 is 0x444b1ae4d6e2ef50.
  const fine = join(tmp, "fine.txt");
  writeFileSync(fine, lines.join("\n") + "\n");
  assert.equal(judge("corpus", fine).status, 0);
  check(["8000000000000000 0"], /line 1: 0 reads as 0000000000000000, not 8000000000000000/);
  check([lines[0], "3fb999999999999a 0.10000000000000002"], /line 2: 0\.10000000000000002 reads as 3fb999999999999b/);
  check([lines[0], lines[1], "444b1ae4d6e2ef50 1000000000000000000000"], /line 3: the judge writes 444b1ae4d6e2ef50 as 1e\+21, SpindleLabs as 1000000000000000000000/);
  const dup = join(tmp, "dup.json");
  writeFileSync(dup, '{\n  "a": 1,\n  "a": 2\n}\n');
  const run = judge("project", dup);
  assert.equal(run.status, 1);
  assert.match(run.stdout, /the key a appears twice/);
  const layout = join(tmp, "layout.json");
  writeFileSync(layout, '{"a": 1}\n');
  assert.match(judge("project", layout).stdout, /read and written again, the bytes differ/);
});

test("every frozen old file (old-files/), opened, saves to exactly the bytes the old writer gave: no data version needed", () => {
  // The writer before PR 1: sort each object's keys into a new object, then JSON.stringify with two spaces.
  const oldWriter = (x: unknown): string => {
    const sorted = (v: unknown): unknown => {
      if (Array.isArray(v)) return v.map(sorted);
      if (typeof v !== "object" || v === null) return v;
      const o = v as Record<string, unknown>;
      return Object.fromEntries(Object.keys(o).sort().filter((k) => o[k] !== undefined).map((k) => [k, sorted(o[k])]));
    };
    return JSON.stringify(sorted(x), null, 2) + "\n";
  };
  const root = join(import.meta.dirname, "../old-files");
  const files = readdirSync(root, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".json"));
  assert.ok(files.length >= 25, `${files.length} old files`);
  for (const f of files) {
    const opened = projectFromJson(readFileSync(join(root, f), "utf8"), READERS);
    assert.equal(projectToJson(opened), oldWriter(opened), f);
  }
});
