// stryker/legs.mjs: a target run in legs (design) must change nothing about the verdict: the legs' ranges together are the
// whole range with no line twice or left out, no mutant lies across a cut, and the joined report is judged as the one
// report of the whole target would be, or refused when any part of it is missing.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
// @ts-expect-error: a plain .mjs script with no types
import { cutRange, joinLegs, legMutate, readRange } from "../stryker/legs.mjs";
// @ts-expect-error: a plain .mjs script with no types
import { compare } from "../stryker/check.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const design = JSON.parse(readFileSync(join(root, "packages/testing/stryker/design.json"), "utf8")) as { mutate: string[]; legs: number };
const documentTs = readFileSync(join(root, "workspaces/design/src/document.ts"), "utf8");

test("cuts, by hand: two parts of a made-up file, cut at the function nearest the middle", () => {
  // Lines 1 to 10, functions on 2, 5, 6 and 9; the range is 2 to 10, nine lines, so its middle is 2 + 4.5 = 6.5: line 6 is nearest.
  const source = ["// x", "export function a() {", "  one();", "}", "function b() {}", "export async function c() {", "  function inner() {}", "}", "function d() {", "}"].join("\n");
  assert.deepEqual(cutRange(source, 2, 10, 1), [[2, 10]]);
  assert.deepEqual(cutRange(source, 2, 10, 2), [[2, 5], [6, 10]]);
  // Four parts: the only starts after line 2 are 5, 6 and 9, so each is a cut; inner() on line 7 is inside c and never one.
  assert.deepEqual(cutRange(source, 2, 10, 4), [[2, 4], [5, 5], [6, 8], [9, 10]]);
  assert.throws(() => cutRange(source, 2, 10, 5), /can't be cut in 5/);
});

test("design's legs are its whole range, each line once, each cut where a top-level function starts", () => {
  const { first, last } = readRange(design.mutate[0]);
  const parts = Array.from({ length: design.legs }, (_, i) => readRange(legMutate(design, i + 1, () => documentTs)[0]) as { file: string; first: number; last: number });
  assert.equal(parts[0].first, first);
  assert.equal(parts.at(-1)!.last, last);
  const lines = documentTs.split("\n");
  for (const [i, p] of parts.entries()) {
    assert.equal(p.file, "src/document.ts");
    if (i > 0) {
      assert.equal(p.first, parts[i - 1].last + 1);
      assert.match(lines[p.first - 1], /^(export )?(async )?function /);
    }
    // None so long that it runs out of time as the whole did: at most 1.3 times its share.
    assert.ok(p.last - p.first + 1 <= (1.3 * (last - first + 1)) / design.legs, `leg ${i + 1} is ${p.last - p.first + 1} lines`);
  }
  assert.throws(() => legMutate(design, 0, () => documentTs), /no leg 0/);
  assert.throws(() => legMutate(design, design.legs + 1, () => documentTs), /no leg/);
});

// Two functions holding the same `1 + 2`, one in each of two legs.
const source = "function a() { return 1 + 2; }\nfunction b() { return 1 + 2; }\n";
const config = { mutate: ["src/a.ts:1-2"], legs: 2 };
const read = () => source;
const mutant = (line: number, status = "Survived") => ({ status, mutatorName: "ArithmeticOperator", replacement: "1 - 2", location: { start: { line, column: 23 }, end: { line, column: 28 } } });
const leg = (k: number, status?: string) => ({ config: { mutate: [`src/a.ts:${k}-${k}`] }, files: { "src/a.ts": { source, mutants: [mutant(k, status)] } } });
const entry = { file: "packages/x/src/a.ts", mutator: "ArithmeticOperator", original: "1 + 2", replacement: "1 - 2", why: "Never read." };

test("identical survivors in two legs with one entry: joined, the second is unexplained, though each leg alone looks explained", () => {
  assert.deepEqual(compare([entry], leg(1), "packages/x", "x").problems, []);
  assert.deepEqual(compare([entry], leg(2), "packages/x", "x").problems, []);
  const { problems, report } = joinLegs(config, [leg(1), leg(2)], read);
  assert.deepEqual(problems, []);
  assert.deepEqual(compare([entry], report, "packages/x", "x").problems, ["UNEXPLAINED survivor at packages/x/src/a.ts:2: packages/x/src/a.ts | ArithmeticOperator | 1 + 2 => 1 - 2"]);
  // Two entries explain both, though either leg alone would call one stale; with one killed, one is stale.
  assert.equal(compare([entry, entry], leg(1), "packages/x", "x").problems.length, 1);
  assert.deepEqual(compare([entry, entry], report, "packages/x", "x"), { problems: [], summary: "x: 2 survivors, all explained: true" });
  assert.equal(compare([entry, entry], joinLegs(config, [leg(1), leg(2, "Killed")], read).report, "packages/x", "x").problems.length, 1);
});

test("a leg missing, one that mutated another part, and one of an older source are each refused, never judged without", () => {
  assert.deepEqual(joinLegs(config, [leg(1), null], read), { problems: ["leg 2 of 2 left no report (it stopped, or ran out of time)"] });
  assert.deepEqual(joinLegs(config, [leg(1), leg(1)], read), { problems: ['leg 2 of 2 mutated ["src/a.ts:1-1"], not ["src/a.ts:2-2"]'] });
  const old = { ...leg(2), files: { "src/a.ts": { source: `${source}// older\n`, mutants: [] } } };
  assert.deepEqual(joinLegs(config, [leg(1), old], read), { problems: ["leg 2 of 2 is not of src/a.ts as it is here"] });
});
