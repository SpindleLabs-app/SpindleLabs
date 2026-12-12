// Quiet frames (quiet-frames.ts, 2026-12-12): while the design rebuilds, a view draws a frame only when something
// moves (input on it, its camera or a glide) or after a pause since its last frame was done (longer after a slow
// one), so the kernel's answers are not each held behind a frame of a big scene (the robot arm: 48 s after a restart vs 3.4 s after a reload). Not quiet, every
// frame is drawn as before. Hand-worked cases, the 0.9x/1.1x boundaries, and a seeded walk against a plain model.
import { test } from "node:test";
import assert from "node:assert/strict";
import { POKE_MS, POSE_SLACK, QUIET_COST_TIMES, QUIET_FRAME_MS, QUIET_LONGEST_MS, quietFrame, quietPause, samePose } from "../src/quiet-frames.ts";

// A fast frame (16 ms) done 10 ms ago: the pause is QUIET_FRAME_MS.
const still = { quiet: true, now: 10_000, endedAt: 9_990, costMs: 16, pokedAt: -Infinity, moved: false };

test("the numbers: a 250 ms pause at least, 3x the frame's cost, 4 s at most; input drawn for 500 ms after it", () => {
  assert.equal(QUIET_FRAME_MS, 250);
  assert.equal(QUIET_COST_TIMES, 3);
  assert.equal(QUIET_LONGEST_MS, 4000);
  assert.equal(POKE_MS, 500);
});

test("quietPause: 250 ms for a fast frame, 3x a slow one's cost, never past 4 s", () => {
  assert.equal(quietPause(0), 250); // never drawn
  assert.equal(quietPause(16), 250); // 3 x 16 = 48 < 250
  // The robot arm on CI's software drawing: ~300 ms a frame, so 900 ms pause, drawing 300 of every 1,200 ms (a quarter).
  assert.equal(quietPause(300), 900);
  assert.equal(quietPause(2000), 4000); // 3 x 2,000 = 6,000, held to 4,000
  // The edges: 3 x cost = 250 at cost 83.33 ms (0.9x: 75 ms gives 250; 1.1x: 91.67 ms gives 275); 3 x cost = 4,000 at
  // 1,333.3 ms (0.9x: 1,200 ms gives 3,600; 1.1x: 1,466.7 ms gives 4,000).
  assert.equal(quietPause(0.9 * (250 / 3)), 250);
  assert.ok(Math.abs(quietPause(1.1 * (250 / 3)) - 275) < 1e-9);
  assert.ok(Math.abs(quietPause(0.9 * (4000 / 3)) - 3600) < 1e-9);
  assert.equal(quietPause(1.1 * (4000 / 3)), 4000);
});

test("not quiet: every frame is drawn, whatever else holds", () => {
  assert.equal(quietFrame({ ...still, quiet: false }), true);
  assert.equal(quietFrame({ ...still, quiet: false, endedAt: 10_000 }), true);
});

test("quiet and still, the last frame done 10 ms ago: the frame is left out", () => {
  assert.equal(quietFrame(still), false);
});

test("quiet: the camera or a glide moved this frame, so it is drawn", () => {
  assert.equal(quietFrame({ ...still, moved: true }), true);
});

test("quiet: drawn again once the pause has passed since the last frame was done (0.9x no, 1x and 1.1x yes)", () => {
  assert.equal(quietFrame({ ...still, endedAt: 10_000 - 0.9 * QUIET_FRAME_MS }), false); // 225 ms ago
  assert.equal(quietFrame({ ...still, endedAt: 10_000 - QUIET_FRAME_MS }), true); // 250 ms ago
  assert.equal(quietFrame({ ...still, endedAt: 10_000 - 1.1 * QUIET_FRAME_MS }), true); // 275 ms ago
});

test("quiet after a slow frame (300 ms): the pause is 900 ms from when it was done, not 250 ms (0.9x no, 1.1x yes)", () => {
  const slow = { ...still, costMs: 300 };
  assert.equal(quietFrame({ ...slow, endedAt: 10_000 - 300 }), false); // a 250 ms pause would have drawn
  assert.equal(quietFrame({ ...slow, endedAt: 10_000 - 0.9 * 900 }), false); // 810 ms ago
  assert.equal(quietFrame({ ...slow, endedAt: 10_000 - 1.1 * 900 }), true); // 990 ms ago
});

test("quiet: input on the view within POKE_MS is drawn every frame (0.9x yes, 1x and 1.1x no)", () => {
  assert.equal(quietFrame({ ...still, pokedAt: 10_000 }), true); // this very frame
  assert.equal(quietFrame({ ...still, pokedAt: 10_000 - 0.9 * POKE_MS }), true); // 450 ms ago
  assert.equal(quietFrame({ ...still, pokedAt: 10_000 - POKE_MS }), false); // 500 ms ago
  assert.equal(quietFrame({ ...still, pokedAt: 10_000 - 1.1 * POKE_MS }), false); // 550 ms ago
});

test("quiet, never drawn yet: the first frame is drawn", () => {
  assert.equal(quietFrame({ ...still, endedAt: -Infinity, costMs: 0 }), true);
});

test("a clock that went back (endedAt after now) still draws rather than freezing the view", () => {
  assert.equal(quietFrame({ ...still, endedAt: 20_000 }), true);
});

test("seeded walk: frames of random cost, quiet on and off, input and movement at random, against a plain model", () => {
  let seed = 20261212;
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  for (let run = 0; run < 200; run++) {
    // Each run's drawn frames cost 5 ms to 1.5 s (a phone to CI's software drawing of a big scene); a page frame
    // that draws nothing takes 1000/60 ms.
    const drawCost = 5 + rand() * (run % 2 ? 1500 : 100);
    let now = 0;
    let endedAt = -Infinity;
    let costMs = 0;
    let pokedAt = -Infinity;
    let busy = 0;
    let quietTime = 0;
    for (let frame = 0; frame < 400; frame++) {
      const quiet = rand() < 0.9;
      if (rand() < 0.005) pokedAt = now;
      const moved = rand() < 0.005;
      const draw = quietFrame({ quiet, now, endedAt, costMs, pokedAt, moved });
      // The model, written out plainly.
      const pause = Math.min(4000, Math.max(250, 3 * costMs));
      const expected = !quiet || moved || now - pokedAt < 500 || !(now - endedAt < pause && now >= endedAt);
      assert.equal(draw, expected, `run ${run} frame ${frame}`);
      const step = draw ? drawCost : 1000 / 60;
      if (quiet) quietTime += step;
      if (draw && quiet && !moved && !(now - pokedAt < 500)) busy += step;
      now += step;
      if (draw) (endedAt = now), (costMs = drawCost);
    }
    // Still frames keep at most cost / (cost + pause) of the quiet time: a quarter up to 1,333 ms a frame, a little
    // more past the 4 s cap (1.5 s frames: 27%); plus the first frame of each run.
    const share = drawCost / (drawCost + Math.min(4000, Math.max(250, 3 * drawCost)));
    assert.ok(share <= 0.28);
    assert.ok(busy <= quietTime * share + drawCost + 1e-6, `run ${run}: still frames kept ${Math.round(busy)} of ${Math.round(quietTime)} ms`);
  }
});

test("samePose: the orbit's ~1e-14 round-off is no move; 1e-9 of a number is the edge (0.9x same, 1.1x moved)", () => {
  assert.equal(POSE_SLACK, 1e-9);
  // Seen in the browser: each frame the camera at ~(120, -90, 80) mm came back 1.4e-14 to 7e-14 mm off, its turn 1e-16 off.
  assert.equal(samePose([120, -90, 80, 0.2, 0.3, 0.4, 0.8], [120 + 1.4e-14, -90 - 4.3e-14, 80 + 7.1e-14, 0.2 + 2.2e-16, 0.3, 0.4 - 1.1e-16, 0.8]), true);
  // Relative to the number: 1,000 mm moved by 0.9 um (0.9e-9 of it) is the same, by 1.1 um it moved.
  assert.equal(samePose([1000], [1000 + 0.9e-6]), true);
  assert.equal(samePose([1000], [1000 + 1.1e-6]), false);
  // Below 1, relative to 1: 0.5 moved by 0.9e-9 is the same, by 1.1e-9 it moved.
  assert.equal(samePose([0.5], [0.5 + 0.9e-9]), true);
  assert.equal(samePose([0.5], [0.5 + 1.1e-9]), false);
  // A canvas 658 px high made 560 px, or a lens changed, is a move.
  assert.equal(samePose([1280, 658], [1280, 560]), false);
  assert.equal(samePose([1.81], [1.63]), false);
});

test("samePose: different lengths (never drawn: the empty pose) are not the same; equal ones are", () => {
  assert.equal(samePose([], [1, 2]), false);
  assert.equal(samePose([1, 2], [1]), false);
  assert.equal(samePose([], []), true);
  assert.equal(samePose([3, -4], [3, -4]), true);
  assert.equal(samePose([NaN], [NaN]), false); // a broken camera always draws
});
