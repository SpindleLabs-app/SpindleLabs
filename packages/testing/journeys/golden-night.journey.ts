// The golden models' nightly run on the real kernel (step 28b;
// golden/night.ts, golden/nightly.ts, baseline/golden.ts): a clean
// night passes with every model's kernel calls as worked out by hand and
// tests/baseline.json holds them; then the run as the nightly job starts
// it, with each planted bug (`GOLDEN_FAULTS`), must fail, write the folder
// collect-results.sh keeps, and have .github/scripts/file_issues.py file
// the kinds it should (dry run: it prints what it would file). Run with
// `npm run journeys` after the app build.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildable } from "../golden/rebuild.ts";
import { goldenNight, shuffled } from "../golden/night.ts";
import { seeded } from "../src/index.ts";
import { goldenMetric, goldenMetrics } from "../baseline/golden.ts";
import { nodeKernel } from "../src/node-kernel.ts";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const kernel = nodeKernel();

test("a clean night: every model right and the same in every shuffled round, nothing leaked", async () => {
  const models = buildable();
  const night = await goldenNight(kernel, models, 7n, 3);
  assert.deepEqual(night.failures, []);
  // Each round's order is the seed's shuffle of the files' order, round after round from one stream,
  // and with 6! = 720 orders, three rounds in file order would be a shuffle that does nothing.
  const names = models.map((m) => m.model);
  const r = seeded(7n);
  assert.deepEqual(night.orders, [1, 2, 3].map(() => shuffled(names, r.next)));
  assert.ok(night.orders.some((o) => o.join() !== names.join()), "every round in the files' order");
  assert.equal(night.lines.length, models.length);
  for (const l of night.lines) assert.match(l, /^[a-z0-9-]+: 3 rebuilds, fastest \d+\.\d ms, slowest \d+\.\d ms, OK$/);
  assert.equal(await kernel.call("body_count"), 0);
});

test("each model's kernel calls are as worked out by hand, and tests/baseline.json holds them", async () => {
  const metrics = await goldenMetrics(buildable(), kernel, 1);
  // One rebuild from nothing: each sketch's outline once, each body built once and viewed once
  // (the runner's frees after aren't counted), so 2 × bodies + sketches, from each project file:
  // bracket-two-holes, one extrude of a profile the part holds itself: 2 × 1 + 0 = 2;
  // enclosure, the starting box and 4 sketched walls: 2 × 5 + 4 = 14; gear, one sketch: 2 × 1 + 1 = 3;
  // l-bracket, one sketch: 3; stepped-boss, the box and 2 sketches: 2 × 3 + 2 = 8;
  // thirty-features, the box and 15 sketches: 2 × 16 + 15 = 47.
  // A Combine (35f1f, 11-06) is one body_boolean and a view of each body it hands back, none when refused:
  // box-minus-box, far-wall-outside, hollow-box, km-plate and small-cube-halved, 2 sketches, 2 extrudes and a Cut
  // leaving one body: 2 + 2 × 2 + 1 + 1 = 8; micron-cube-halved the same with its Cut refused: 2 + 2 × 2 + 1 = 7;
  // flush-blocks, the box, a sketch and its extrude joined into one: 1 + 2 × 2 + 1 + 1 = 7, and one solve (SL #545):
  // its sketch is pinned to the box and holds a Horizontal, so the rebuild checks it still holds as stored: 8;
  // f2-gap-join, two boxes (the move is in the second's spec) joined into two pieces: 2 × 2 + 1 + 2 = 7.
  // The ten made on 12-26. A body a Combine or an Extrude's Cut took in is viewed once more (its faces name the result's),
  // unless a sketch had it viewed already; a sketch held to the body by a pin and a hold is one solve, one pinned only none:
  // ball-notch and ball-pocket, two balls' and box's builds, no sketch: the ball is built where it was made and again where
  // it was moved, 3 builds, a cut, 3 views (the box, the ball, the result) = 7;
  // drilled-block, 1 sketch, 2 builds, a solve, a cut, 3 views = 8;
  // drilled-plate, 2 sketches, 3 builds, 2 solves, 2 cuts, 5 views (box, drill, result, drill, result) = 14; and
  // bracket-extrude-cuts the same with its drills an Extrude's own = 14;
  // counterbore, 2 sketches, 3 builds, 1 solve (the second is only pinned), 2 cuts, 5 views = 13;
  // f1-bar-slot, 2 sketches, 2 builds, a cut, 4 views (bar, slot, the two pieces) = 9;
  // f4-cut-after-body, 3 sketches, 3 builds, a cut, 4 views (bar, notch, result, the block) = 11;
  // f5-pocket-widened, 2 sketches, 3 builds (box, pocket, post), a solve, a cut, 4 views (box, pocket, result, post) = 11;
  // pipe-tee, 4 sketches, 4 builds, 2 Combines, 6 views (4 inputs, 2 results) = 16.
  const calls = Object.fromEntries(Object.entries(metrics).filter(([k]) => k !== "golden_models").map(([k, m]) => [k, m.kernel_calls]));
  assert.deepEqual(calls, {
    [goldenMetric("bracket-two-holes")]: 2 * 1 + 0,
    [goldenMetric("enclosure")]: 2 * 5 + 4,
    [goldenMetric("gear")]: 2 * 1 + 1,
    [goldenMetric("l-bracket")]: 2 * 1 + 1,
    [goldenMetric("stepped-boss")]: 2 * 3 + 2,
    [goldenMetric("thirty-features")]: 2 * 16 + 15,
    [goldenMetric("box-minus-box")]: 2 + 2 * 2 + 1 + 1,
    [goldenMetric("far-wall-outside")]: 2 + 2 * 2 + 1 + 1,
    [goldenMetric("hollow-box")]: 2 + 2 * 2 + 1 + 1,
    [goldenMetric("km-plate")]: 2 + 2 * 2 + 1 + 1,
    [goldenMetric("small-cube-halved")]: 2 + 2 * 2 + 1 + 1,
    [goldenMetric("micron-cube-halved")]: 2 + 2 * 2 + 1,
    [goldenMetric("flush-blocks")]: 1 + 2 * 2 + 1 + 1 + 1,
    [goldenMetric("f2-gap-join")]: 2 * 2 + 1 + 2,
    [goldenMetric("ball-notch")]: 3 + 1 + 3,
    [goldenMetric("ball-pocket")]: 3 + 1 + 3,
    [goldenMetric("drilled-block")]: 1 + 2 + 1 + 1 + 3,
    [goldenMetric("drilled-plate")]: 2 + 3 + 2 + 2 + 5,
    [goldenMetric("bracket-extrude-cuts")]: 2 + 3 + 2 + 2 + 5,
    [goldenMetric("counterbore")]: 2 + 3 + 1 + 2 + 5,
    [goldenMetric("f1-bar-slot")]: 2 + 2 + 1 + 4,
    [goldenMetric("f4-cut-after-body")]: 3 + 3 + 1 + 4,
    [goldenMetric("f5-pocket-widened")]: 2 + 3 + 1 + 1 + 4,
    [goldenMetric("pipe-tee")]: 4 + 4 + 2 + 6,
  });
  assert.deepEqual(metrics.golden_models, { failed_percent: 0 });
  const baseline = JSON.parse(readFileSync(join(ROOT, "tests/baseline.json"), "utf8")).metrics as Record<string, number>;
  for (const [k, n] of Object.entries(calls)) assert.equal(baseline[`app.${k}.kernel_calls`], n, k);
  assert.equal(baseline["app.golden_models.failed_percent"], 0);
  for (const m of Object.values(metrics)) for (const v of Object.values(m)) assert.ok(Number.isFinite(v));
});

/** The night as the nightly job runs it (2 rounds, timed once), with `fault` planted; its exit code, what it wrote, and what file_issues.py would file from it. */
function night(fault?: string) {
  const dir = mkdtempSync(join(tmpdir(), "golden-night-"));
  try {
    const { FISSION_GOLDEN_FAULT: _, ...outside } = process.env;
    const env = { ...outside, FISSION_SEED: "3", FISSION_GOLDEN_ROUNDS: "2", FISSION_GOLDEN_TIMING_RUNS: "1", FISSION_GOLDEN_OUT: join(dir, "golden"), ...(fault ? { FISSION_GOLDEN_FAULT: fault } : {}) };
    const run = spawnSync(process.execPath, ["--experimental-strip-types", "--no-warnings", "golden/nightly.ts"], { cwd: join(ROOT, "packages/testing"), env, encoding: "utf8" });
    const folder = join(dir, "golden", "seed-golden-3");
    const report = existsSync(join(folder, "golden-report.txt")) ? readFileSync(join(folder, "golden-report.txt"), "utf8") : null;
    const measured = JSON.parse(readFileSync(join(dir, "golden", "measured.json"), "utf8")) as Record<string, number>;
    const issues = spawnSync("python3", [join(ROOT, ".github/scripts/file_issues.py"), dir, "--dry-run"], { env: { ...process.env, RUN_URL: "RUN", COMMIT: "abc1234", BRANCH: "main" }, encoding: "utf8" });
    assert.equal(issues.status, 0, issues.stderr);
    return { status: run.status, stdout: run.stdout + run.stderr, report, measured, filed: issues.stdout.trim().split("\n") };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("the nightly run as the job starts it: clean, it passes and files nothing", () => {
  const n = night();
  assert.equal(n.status, 0, n.stdout);
  assert.equal(n.report, null);
  assert.equal(n.measured["app.golden_models.failed_percent"], 0);
  assert.equal(n.measured["app.golden_l_bracket.kernel_calls"], 3);
  assert.deepEqual(n.filed, ["No problems found in this run."]);
});

test("a wrong answer on one model fails the night, its success rate, and files one issue for that model", () => {
  const n = night("volume");
  assert.equal(n.status, 1, n.stdout);
  // Only the gear has more than 50 faces: one of 24 wrong, 1 / 24 · 100 = 4.1667%.
  assert.equal(n.measured["app.golden_models.failed_percent"], 4.1667);
  assert.match(n.report!, /^Golden models, seed 3: 2 rounds of 24 models \(tests\/golden\), 1 failed\nfailure: gear: Body 1 \(feature-\d+\): volume [\d.]+, not [\d.]+ \(10\*pi\*\(50\^2 \+ 44\^2\)\/2\) \| first in round 1 /);
  assert.deepEqual(n.filed, ["create  golden model gear: Body # (feature#): volume #, not # (#*pi*(#^# + #^#)/#)"]);
});

test("answers that pass but change from round to round fail the night: every model, one issue each", () => {
  const n = night("drift");
  assert.equal(n.status, 1, n.stdout);
  // A ten-trillionth per view is far inside the comparer's billionth: no answer is wrong, so the success rate holds.
  // (A micrometre model's volume is written with an exponent, 1.5e-9.)
  assert.equal(n.measured["app.golden_models.failed_percent"], 0);
  const lines = n.report!.trim().split("\n");
  assert.equal(lines.length, 1 + 24);
  for (const l of lines.slice(1)) assert.match(l, /^failure: [a-z0-9-]+: rebuilt differently in round 2 than in round 1: bodies\[0\]\.volume: [\d.e-]+ then [\d.e-]+ \| first in round 2 /);
  // One run opens at most MAX_NEW = 10 issues (file_issues.py): 9 models, then one issue holding the other 15 for later
  // nights. (Issue titles have their digits as #: f2-gap-join is "f#-gap-join".)
  assert.equal(n.filed.length, 10, n.filed.join("\n"));
  assert.ok(n.filed.slice(0, 9).every((f) => /^create  golden model [a-z#-]+: rebuilt differently in round # than in round #: bodies\[#\]\.volume: # then #$/.test(f)), n.filed.join("\n"));
  assert.equal(n.filed[9], "create  check more new kinds of problem than one night files");
});

test("a body never freed fails the night with the count worked out by hand", () => {
  const n = night("leak");
  assert.equal(n.status, 1, n.stdout);
  // Each rebuild builds every body once: 1 + 5 + 1 + 1 + 3 + 16 = 27 (bracket-two-holes, enclosure, gear,
  // l-bracket, stepped-boss, thirty-features), and the Combine models (35f1f) their inputs and what each Combine
  // hands back: 3 each for the five Cuts that build (2 + 1), 2 for micron-cube-halved (refused), 3 for flush-blocks
  // (2 + 1) and 4 for f2-gap-join (2 + 2 pieces): 15 + 2 + 3 + 4 = 24; 51 a round.
  // The ten of 12-26, builds and what each cut hands back: ball-notch and ball-pocket 3 + 1 each, drilled-block 2 + 1,
  // drilled-plate, bracket-extrude-cuts and counterbore 3 + 2 each, f1-bar-slot 2 + 2, f4-cut-after-body and
  // f5-pocket-widened 3 + 1 each, pipe-tee 4 + 2: 8 + 3 + 15 + 4 + 8 + 6 = 44; 95 a round, 2 rounds, none freed: 190 left.
  assert.match(n.report!, /\nfailure: the run: 190 bodies left in the kernel's store after every rebuild was tidied \| first in round 2 /);
  assert.deepEqual(n.filed, ["create  golden model the run: # bodies left in the kernel's store after every rebuild was tidied"]);
});
