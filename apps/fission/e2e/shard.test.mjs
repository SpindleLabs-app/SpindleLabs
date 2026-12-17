// shard.mjs: the split of `npm run e2e` across CI's parallel jobs must run
// every browser check exactly once, so a check can never drop out of CI.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { BUDGET, fileOf, heaviest, refusal, SECONDS, shares, UNKNOWN } from "./shard.mjs";
import { allChecks } from "./checks.mjs";

test("a share refuses to run with ONLY set (it would skip whole files' checks and pass)", () => {
  assert.equal(refusal({}), null);
  assert.equal(refusal({ ONLY: "" }), null);
  assert.match(refusal({ ONLY: "phone" }), /ONLY is set \("phone"\)/);
  // The real script: red before it runs anything.
  const r = spawnSync(process.execPath, [new URL("./shard.mjs", import.meta.url).pathname, "1", "1"], {
    env: { ...process.env, ONLY: "phone" },
    encoding: "utf8",
  });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /ONLY is set/);
  assert.doesNotMatch(r.stdout, /e2e share/);
});

test("shares are dealt longest first onto the lightest share, worked by hand", () => {
  const cmds = ["node e2e/a.mjs", "node e2e/b.mjs", "node e2e/c.mjs", "node e2e/d.mjs"];
  // Costs a 10, b 6, c 5, d 4, dealt in that order: a onto share 1 (10, 0),
  // b onto the empty share 2 (10, 6), c onto share 2 (10, 11), d onto share 1
  // (14, 11). Each share keeps the package.json order.
  assert.deepEqual(shares(cmds, 2, { "a.mjs": 10, "b.mjs": 6, "c.mjs": 5, "d.mjs": 4 }), [
    ["node e2e/a.mjs", "node e2e/d.mjs"],
    ["node e2e/b.mjs", "node e2e/c.mjs"],
  ]);
  // Unlisted checks all cost UNKNOWN, so ties go to the earlier share: x, y, z
  // into two shares is x onto 1, y onto 2, z onto 1 (both at UNKNOWN, first wins).
  assert.deepEqual(shares(["node e2e/x.mjs", "node e2e/y.mjs", "node e2e/z.mjs"], 2, {}), [
    ["node e2e/x.mjs", "node e2e/z.mjs"],
    ["node e2e/y.mjs"],
  ]);
  assert.equal(UNKNOWN > 0, true);
});

test("every browser check lands in exactly one share, for 1 to 8 shares", () => {
  const all = allChecks();
  assert.ok(all.length >= 20, `only ${all.length} checks found in e2e/`);
  for (const p of all) assert.ok(existsSync(new URL(fileOf(p), import.meta.url)), `${p} names no file`);
  assert.equal(new Set(all).size, all.length, "a check is found twice");
  for (let n = 1; n <= 8; n++) {
    const split = shares(all, n);
    assert.equal(split.length, n);
    assert.deepEqual(split.flat().sort(), [...all].sort(), `${n} shares lose or repeat a check`);
    for (const s of split) assert.deepEqual(s, all.filter((c) => s.includes(c)), "a share changed the order");
    if (n <= 4) for (const s of split) assert.ok(s.length > 0, `an empty share at ${n}`);
  }
  assert.deepEqual(shares(all, 1)[0], all);
});

test("npm run e2e runs all of the checks through this runner, in one share", () => {
  const scripts = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).scripts;
  assert.equal(scripts.e2e, "node e2e/shard.mjs 1 1");
  for (const n of [0, -1, 1.5, NaN]) assert.throws(() => shares(["node e2e/a.mjs"], n), /shard count/);
});

test("the seconds table times nearly every check, so the shares stay even (refresh it when this fails)", () => {
  // 2026-11-19: the old table (2026-10-29) timed 60 of 198 checks; the rest counted UNKNOWN, so one share got
  // 2,024 s of real checks and another 1,163 s, and the heavy one ran into the job's 45-minute limit. A new check
  // may run untimed for a while; once more than a tenth are, this fails and the table is refreshed from a run.
  const all = allChecks();
  const untimed = all.map(fileOf).filter((f) => !(f in SECONDS));
  assert.ok(untimed.length <= all.length / 10, `${untimed.length} of ${all.length} checks untimed: ${untimed.join(", ")}`);
  for (const [f, s] of Object.entries(SECONDS)) assert.ok(Number.isInteger(s) && s >= 0, `${f}: ${s}`);
});

/** CI's share count, read from ci.yml's e2e-shard job: its matrix, its name and its `shard.mjs <k> <n>` must all agree. */
function ciShareCount() {
  const ci = readFileSync(new URL("../../../.github/workflows/ci.yml", import.meta.url), "utf8");
  const job = ci.slice(ci.indexOf("\n  e2e-shard:\n"), ci.indexOf("\n  e2e-switches:\n"));
  assert.ok(job.length > 100, "ci.yml has no e2e-shard job before e2e-switches");
  const matrix = job.match(/\n {8}shard: \[([\d, ]+)\]/)[1].split(",").map(Number);
  const name = Number(job.match(/name: e2e \(\$\{\{ matrix\.shard \}\}\/(\d+)\)/)[1]);
  const run = Number(job.match(/node e2e\/shard\.mjs \$\{\{ matrix\.shard \}\} (\d+)\n/)[1]);
  const limit = Number(job.match(/\n {4}timeout-minutes: (\d+)\n/)[1]);
  return { matrix, name, run, limit };
}

test("heaviest is the planned seconds of the heaviest share, worked by hand", () => {
  const cmds = ["node e2e/a.mjs", "node e2e/b.mjs", "node e2e/c.mjs", "node e2e/d.mjs"];
  const t = { "a.mjs": 10, "b.mjs": 6, "c.mjs": 5, "d.mjs": 4 };
  // Two shares (worked in the test above): a + d = 14 and b + c = 11, so 14.
  assert.equal(heaviest(cmds, 2, t), 14);
  // One share holds all: 10 + 6 + 5 + 4 = 25. Four shares: one each, the heaviest a at 10.
  assert.equal(heaviest(cmds, 1, t), 25);
  assert.equal(heaviest(cmds, 4, t), 10);
  // An unlisted check costs UNKNOWN: a alone is the heaviest of two only while 10 > UNKNOWN.
  assert.equal(heaviest(["node e2e/a.mjs", "node e2e/x.mjs"], 2, t), Math.max(10, UNKNOWN));
});

test("CI's shares each stay within BUDGET, so a busy runner cannot push one into the job's time limit", () => {
  // 17 Dec 2026: at five shares of about 2,000 s, one share on busy runners took 1.31 times its plan and was cancelled
  // at the 45-minute limit with nothing failing (pull request 1051 left the merge queue). When this fails, add a share
  // in ci.yml (matrix, name and the shard.mjs count), never a longer limit or fewer checks.
  const { matrix, name, run, limit } = ciShareCount();
  assert.deepEqual(matrix, Array.from({ length: run }, (_, i) => i + 1), "ci.yml's matrix is not 1..n");
  assert.equal(name, run, "ci.yml's job name and its shard.mjs count differ");
  assert.equal(limit, 45, "the e2e share job's time limit changed: BUDGET is 60% of 45 minutes");
  assert.equal(BUDGET, Math.round(0.6 * limit * 60));
  const h = heaviest(allChecks(), run);
  assert.ok(h <= BUDGET, `the heaviest of ${run} shares plans ${h} s, over the ${BUDGET} s budget: add a share in ci.yml`);
});

test("the budget check can fail: five shares of today's checks are over it, as the timed-out queue run showed", () => {
  // Five shares of 9,992 s plan about 2,000 s each, above 1,620: the split that ran out of time on 17 Dec.
  assert.ok(heaviest(allChecks(), 5) > BUDGET);
  // And one check that grows by BUDGET seconds is over it at seven shares too, since its share holds at least that check.
  const slower = { ...SECONDS };
  slower["monkey.mjs"] = SECONDS["monkey.mjs"] + BUDGET;
  assert.ok(heaviest(allChecks(), 7, slower) > BUDGET);
});
