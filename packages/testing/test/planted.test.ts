// The table of bugs planted by hand in the real code (planted/model-faults.ts,
// step 24e3) stays honest without the WASM build: every one of the model's
// planted bugs has a plant, every plant records the check that caught it,
// and every text a plant replaces is still in its file exactly once, so a
// plant can't stop applying unnoticed when the code changes. Running the
// plants themselves (planted/run.ts) needs the real kernel.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MODEL_FAULTS } from "../src/timeline-model.ts";
import { NAMING_PLANTS, PLANTS, type Plant } from "../planted/model-faults.ts";
import { STACK_PLANTS } from "../planted/stack-plants.ts";
import { NAMING_FAULTS } from "../src/naming-model.ts";
import { planted, shareOf, TAP_TEST } from "../planted/run.ts";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = new URL("../../../", import.meta.url);
const read = (file: string) => readFileSync(new URL(file, ROOT), "utf8");

test("every one of the model's planted bugs has a plant in the real code, recording what caught it", () => {
  assert.deepEqual(Object.keys(PLANTS).sort(), [...MODEL_FAULTS].sort());
  for (const [fault, p] of Object.entries(PLANTS)) {
    assert.ok(p.edits.length > 0, fault);
    assert.ok(p.caught.length > 0, `${fault}: no check recorded`);
  }
});

test("every naming plant (26c) records what caught it, and names a model bug only when it is one", () => {
  for (const [name, p] of Object.entries(NAMING_PLANTS)) {
    assert.ok(p.edits.length > 0 && p.caught.length > 0 && p.run.includes("naming"), name);
    if (p.fault !== undefined) assert.ok(NAMING_FAULTS.includes(p.fault) && p.fault === name, `${name}: ${p.fault}`);
  }
});

test("no two plant tables use one name (run.ts finds a plant by its name alone)", () => {
  const names = [...Object.keys(PLANTS), ...Object.keys(NAMING_PLANTS), ...Object.keys(STACK_PLANTS)];
  assert.deepEqual(names.filter((n, k) => names.indexOf(n) !== k), []);
});

test("every stacked face sketch plant records the check that caught it", () => {
  for (const [name, p] of Object.entries(STACK_PLANTS)) assert.ok(p.edits.length > 0 && / after$/.test(p.caught) && p.run.includes("stack"), name);
});

test("every plant still applies: each text it replaces is in its file exactly once, and planting changes the file", () => {
  for (const [fault, p] of [...Object.entries(PLANTS), ...Object.entries(NAMING_PLANTS), ...Object.entries(STACK_PLANTS)])
    for (const file of new Set(p.edits.map((e) => e.file))) {
      const text = read(file);
      assert.notEqual(planted(text, p, file), text, `${fault} changes nothing in ${file}`);
    }
});

test("a plant whose text is gone, or is there twice, is refused rather than applied", () => {
  const plant = (find: string): Plant => ({ what: "", edits: [{ file: "x.ts", find, replace: "y" }], run: "timeline", caught: "z" });
  assert.equal(planted("a b c", plant("b"), "x.ts"), "a y c");
  assert.throws(() => planted("a c", plant("b"), "x.ts"), /no time/);
  assert.throws(() => planted("b a b", plant("b"), "x.ts"), /more than one time/);
  // Only the plant's edits for that file are made.
  assert.equal(planted("a b c", plant("b"), "other.ts"), "a b c");
});

test("--share K/N: every N-th plant from the K-th, each plant in exactly one share, a bad share refused (test audit AE-4)", () => {
  // Hand-worked: a..g are places 0..6; 1/3 takes the places that leave 1 over: 1 and 4, so b and e.
  assert.deepEqual(shareOf(["a", "b", "c", "d", "e", "f", "g"], "1/3"), ["b", "e"]);
  assert.deepEqual(shareOf(["a", "b"], "0/1"), ["a", "b"]);
  const all = [...MODEL_FAULTS, ...Object.keys(NAMING_PLANTS), ...Object.keys(STACK_PLANTS)];
  const seen = Array.from({ length: 7 }, (_, k) => shareOf(all, `${k}/7`)).flat();
  assert.deepEqual([...seen].sort(), [...all].sort());
  for (const bad of ["7/7", "1/0", "-1/3", "1", "a/b", ""]) assert.throws(() => shareOf(all, bad), /--share takes K\/N/, bad);
});

test("the plant runner reads a failing journey's title and words on this Node (TAP named, not the default reporter)", () => {
  // A one-test file that fails with known words: run as run.ts runs a journey, its TAP output must carry
  // "not ok 1 - <title>" and "error: <words>", the lines run.ts records (on 4 Dec's nightly they were missing).
  const dir = mkdtempSync(join(tmpdir(), "tap-"));
  const file = join(dir, "fails.test.mjs");
  writeFileSync(file, 'import { test } from "node:test";\ntest("a planted bug is seen", () => { throw new Error("rebuild differs"); });\n');
  // Without this test's own runner context, which would make the child report to it instead of printing.
  const { NODE_TEST_CONTEXT: _, ...env } = process.env;
  const r = spawnSync(process.execPath, [...TAP_TEST, file], { encoding: "utf8", env });
  assert.notEqual(r.status, 0);
  assert.equal(/^not ok \d+ - (.*)$/m.exec(r.stdout)?.[1], "a planted bug is seen");
  assert.equal(/^\s+error: (.*)$/m.exec(r.stdout)?.[1], "'rebuild differs'");
  // Every check run.ts starts goes through TAP_TEST: no bare --test left in it.
  const source = readFileSync(new URL("../planted/run.ts", import.meta.url), "utf8");
  assert.equal(source.split('"--test"').length - 1, 1, "only TAP_TEST names --test");
});
