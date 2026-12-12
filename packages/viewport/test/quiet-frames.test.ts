// Quiet frames (quiet-frames.ts, 2026-12-12): while the design rebuilds, a view draws a frame only when something
// moves (input on it, its camera or a glide) or QUIET_FRAME_MS after it last drew, so the kernel's answers are not each
// held behind a frame of a big scene (the robot arm: 48 s after a restart vs 3.4 s after a reload). Not quiet, every
// frame is drawn as before. Hand-worked cases, the 0.9x/1.1x boundaries, and a seeded walk against a plain model.
import { test } from "node:test";
import assert from "node:assert/strict";
import { POKE_MS, POSE_SLACK, QUIET_FRAME_MS, quietFrame, samePose } from "../src/quiet-frames.ts";

const still = { quiet: true, now: 10_000, drawnAt: 9_990, pokedAt: -Infinity, moved: false };

test("the numbers: 250 ms between quiet frames (4 a second) and input drawn for 500 ms after it", () => {
  assert.equal(QUIET_FRAME_MS, 250);
  assert.equal(POKE_MS, 500);
});

test("not quiet: every frame is drawn, whatever else holds", () => {
  assert.equal(quietFrame({ ...still, quiet: false }), true);
  assert.equal(quietFrame({ ...still, quiet: false, drawnAt: 10_000 }), true);
});

test("quiet and still, drawn 10 ms ago: the frame is left out", () => {
  assert.equal(quietFrame(still), false);
});

test("quiet: the camera or a glide moved this frame, so it is drawn", () => {
  assert.equal(quietFrame({ ...still, moved: true }), true);
});

test("quiet: drawn again once QUIET_FRAME_MS has passed since the last frame (0.9x no, 1x and 1.1x yes)", () => {
  assert.equal(quietFrame({ ...still, drawnAt: 10_000 - 0.9 * QUIET_FRAME_MS }), false); // 225 ms ago
  assert.equal(quietFrame({ ...still, drawnAt: 10_000 - QUIET_FRAME_MS }), true); // 250 ms ago
  assert.equal(quietFrame({ ...still, drawnAt: 10_000 - 1.1 * QUIET_FRAME_MS }), true); // 275 ms ago
});

test("quiet: input on the view within POKE_MS is drawn every frame (0.9x yes, 1x and 1.1x no)", () => {
  assert.equal(quietFrame({ ...still, pokedAt: 10_000 }), true); // this very frame
  assert.equal(quietFrame({ ...still, pokedAt: 10_000 - 0.9 * POKE_MS }), true); // 450 ms ago
  assert.equal(quietFrame({ ...still, pokedAt: 10_000 - POKE_MS }), false); // 500 ms ago
  assert.equal(quietFrame({ ...still, pokedAt: 10_000 - 1.1 * POKE_MS }), false); // 550 ms ago
});

test("quiet, never drawn yet: the first frame is drawn", () => {
  assert.equal(quietFrame({ ...still, drawnAt: -Infinity }), true);
});

test("a clock that went back (drawnAt after now) still draws rather than freezing the view", () => {
  assert.equal(quietFrame({ ...still, drawnAt: 20_000 }), true);
});

test("seeded walk: 60 Hz frames, quiet on and off, input and movement at random, against a plain model", () => {
  let seed = 20261212;
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  for (let run = 0; run < 200; run++) {
    let drawnAt = -Infinity;
    let pokedAt = -Infinity;
    let longestGap = 0;
    let quietFrames = 0;
    let quietDrawn = 0;
    for (let frame = 0; frame < 600; frame++) {
      const now = frame * (1000 / 60);
      const quiet = rand() < 0.8;
      if (rand() < 0.01) pokedAt = now;
      const moved = rand() < 0.02;
      const draw = quietFrame({ quiet, now, drawnAt, pokedAt, moved });
      // The model, written out plainly.
      const expected = !quiet || moved || now - pokedAt < 500 || !(now - drawnAt < 250 && now >= drawnAt);
      assert.equal(draw, expected, `run ${run} frame ${frame}`);
      if (quiet) quietFrames++, quietDrawn += draw ? 1 : 0;
      if (draw) {
        if (drawnAt !== -Infinity) longestGap = Math.max(longestGap, now - drawnAt);
        drawnAt = now;
      }
    }
    // Never more than QUIET_FRAME_MS plus one frame without a draw, and quiet frames really are left out.
    assert.ok(longestGap <= 250 + 1000 / 60 + 1e-9, `run ${run}: ${longestGap} ms without a frame`);
    assert.ok(quietDrawn < quietFrames, `run ${run}: every quiet frame drawn`);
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
