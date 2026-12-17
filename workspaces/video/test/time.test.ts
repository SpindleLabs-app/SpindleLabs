// F1a: VideoLab's time maths. Hand-worked values first (the working beside
// each), then the half-open rule, then every refusal with its own code, then
// decision 9's limits at 0.9× and 1.1×, then seeded random checks against
// simple models, then every drop-frame label of a whole day.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  FLICKS_PER_SECOND, LIMITS, VideoError, type VideoErrorCode, type Rate,
  checkClipCount, checkDuration, checkFrameSize, checkSampleRate, checkTrackCounts,
  fraction, frameAt, frameRate, frameStart, fromTimecode, hasDropFrame, tickAt, ticksToFlicks, timescale, toTimecode,
} from "../src/index.ts";

const ntsc = frameRate(30000, 1001); // 29.97
const ntsc60 = frameRate(60000, 1001); // 59.94
const film = frameRate(24000, 1001); // 23.976

function refuses(run: () => unknown, code: VideoErrorCode): void {
  assert.throws(run, (error: unknown) => {
    assert.ok(error instanceof VideoError, `expected a VideoError, got ${String(error)}`);
    assert.equal(error.code, code, error.message);
    assert.ok(error.message.length > 10 && !/undefined|NaN/.test(error.message), error.message);
    return true;
  });
}

/** Seeded random numbers (mulberry32): the same seed gives the same run. */
function random(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  /** A whole number from lo to hi, both included (hi − lo may pass 2^32). */
  const int = (lo: number, hi: number) => lo + Math.floor((Math.floor(next() * 2 ** 21) + next()) / 2 ** 21 * (hi - lo + 1));
  return { next, int };
}

test("hand-worked: flicks of a frame and of a media tick", () => {
  assert.equal(FLICKS_PER_SECOND, 705_600_000);
  // One frame at 30000/1001 lasts 1001/30000 s = 705,600,000 × 1001 / 30000 = 23,520 × 1001 = 23,543,520 flicks.
  assert.equal(frameStart(1, ntsc), 23_543_520);
  // 24 fps: 705,600,000 / 24 = 29,400,000. Frame 24 starts at exactly 1 s.
  assert.equal(frameStart(1, frameRate(24)), 29_400_000);
  assert.equal(frameStart(24, frameRate(24)), FLICKS_PER_SECOND);
  // 59.94: half a 29.97 frame, 23,543,520 / 2 = 11,771,760. 240 fps: 705,600,000 / 240 = 2,940,000.
  assert.equal(frameStart(1, ntsc60), 11_771_760);
  assert.equal(frameStart(1, frameRate(240)), 2_940_000);
  // 23.976 = 24000/1001: 705,600,000 × 1001 / 24000 = 29,400 × 1001 = 29,429,400.
  assert.equal(frameStart(1, film), 29_429_400);
  // One hour of 29.97 is 3600 × 30000/1001 = 107,892.1 frames, so frame 107,892 starts just before the hour:
  // 107,892 × 23,543,520 = 2,354,352,000,000 + 7,892 × 23,543,520 (= 185,805,459,840) = 2,540,157,459,840,
  // short of 3600 × 705,600,000 = 2,540,160,000,000 by 2,540,160 flicks (0.108 of a frame).
  assert.equal(frameStart(107_892, ntsc), 2_540_157_459_840);
  assert.equal(frameAt(3600 * FLICKS_PER_SECOND, ntsc), 107_892);

  // Media ticks: 90 kHz is 705,600,000 / 90,000 = 7,840 flicks a tick; 48 kHz 14,700; 44.1 kHz 16,000.
  assert.equal(ticksToFlicks(1, 90_000), 7_840);
  assert.equal(ticksToFlicks(90_000, 90_000), FLICKS_PER_SECOND);
  assert.equal(ticksToFlicks(1, 48_000), 14_700);
  assert.equal(ticksToFlicks(1, 44_100), 16_000);
  // A 30000/1001 video in an MP4 with timescale 30000 steps 1001 ticks a frame: 1001 × 705,600,000 / 30000 = 23,543,520,
  // the same flick as frame 1, so a media frame and a timeline frame line up with nothing rounded.
  assert.equal(ticksToFlicks(1001, 30_000), frameStart(1, ntsc));
});

test("hand-worked: the one rounding rule where a frame or tick doesn't land on a whole flick", () => {
  // 11 fps: one frame is 705,600,000 / 11 = 64,145,454.5… flicks. 11 × 64,145,454 = 705,599,994 is short of
  // 705,600,000 and 11 × 64,145,455 = 705,600,005 reaches it, so frame 1 starts at the first whole flick after,
  // 64,145,455, and the flick before still shows frame 0.
  const eleven = frameRate(11);
  assert.equal(frameStart(1, eleven), 64_145_455);
  assert.equal(frameAt(64_145_454, eleven), 0);
  assert.equal(frameAt(64_145_455, eleven), 1);
  // Frame 11 is exactly 1 s, so it lands on a whole flick with nothing rounded.
  assert.equal(frameStart(11, eleven), FLICKS_PER_SECOND);
  // Microsecond ticks: one is 705.6 flicks, so tick 1 starts at 706; flick 705 is still tick 0.
  assert.equal(ticksToFlicks(1, 1_000_000), 706);
  assert.equal(tickAt(705, 1_000_000), 0);
  assert.equal(tickAt(706, 1_000_000), 1);
  // Before the start (an edit list's pre-roll): tick −1 is exactly −705.6, rounded up to −705; flick −706 is tick −2's.
  assert.equal(ticksToFlicks(-1, 1_000_000), -705);
  assert.equal(tickAt(-705, 1_000_000), -1);
  assert.equal(tickAt(-706, 1_000_000), -2);
  assert.equal(tickAt(-1, 1_000_000), -1);
});

test("a time exactly on a frame boundary belongs to the later frame", () => {
  const b = frameStart(1, ntsc); // 23,543,520
  assert.equal(frameAt(0, ntsc), 0);
  assert.equal(frameAt(b - 1, ntsc), 0);
  assert.equal(frameAt(b, ntsc), 1);
  assert.equal(frameAt(2 * b - 1, ntsc), 1);
  assert.equal(frameAt(2 * b, ntsc), 2);
  // Same for ticks: 90 kHz tick 3 is [23,520, 31,360).
  assert.equal(tickAt(23_519, 90_000), 2);
  assert.equal(tickAt(23_520, 90_000), 3);
});

test("hand-worked: non-drop timecode", () => {
  const pal = frameRate(25);
  // 1 hour at 25 fps: 3600 × 25 = 90,000 frames.
  assert.equal(fromTimecode("01:00:00:00", pal), 90_000);
  assert.equal(toTimecode(90_000, pal), "01:00:00:00");
  // 00:00:01:00 at 23.976 counts 24 labels a second: frame 24. Its last label of a second is :23.
  assert.equal(fromTimecode("00:00:01:00", film), 24);
  assert.equal(toTimecode(23, film), "00:00:00:23");
  // 29.97 non-drop counts 30 a label-second: frame 1800 is 00:01:00:00 (60 × 30).
  assert.equal(toTimecode(1800, ntsc, { dropFrame: false }), "00:01:00:00");
  assert.equal(fromTimecode("00:01:00:00", ntsc), 1800);
  // 240 fps needs three digits for frames 0 to 239: frame 239 is 00:00:00:239, frame 240 is 00:00:01:000.
  assert.equal(toTimecode(239, frameRate(240)), "00:00:00:239");
  assert.equal(toTimecode(240, frameRate(240)), "00:00:01:000");
  // 7.5 fps (15/2) rounds its labels up to 8 a label-second: frame 8 is 00:00:01:00.
  assert.equal(toTimecode(8, frameRate(15, 2)), "00:00:01:00");
});

test("hand-worked: drop-frame timecode at 29.97 and 59.94", () => {
  assert.ok(hasDropFrame(ntsc) && hasDropFrame(ntsc60));
  assert.ok(!hasDropFrame(film) && !hasDropFrame(frameRate(30)) && !hasDropFrame(frameRate(25)));
  // The first minute holds 60 × 30 = 1800 frames, 0 to 1799. Minute 1 skips labels ;00 and ;01, so frame 1800
  // is 00:01:00;02 and frame 1799 is 00:00:59;29.
  assert.equal(fromTimecode("00:01:00;02", ntsc), 1800);
  assert.equal(toTimecode(1800, ntsc), "00:01:00;02");
  assert.equal(toTimecode(1799, ntsc), "00:00:59;29");
  // 00:10:00;00: ten minutes of 1800 labels, less 2 skipped in each of minutes 1 to 9: 18,000 − 18 = 17,982.
  // Minute 10 keeps its ;00.
  assert.equal(fromTimecode("00:10:00;00", ntsc), 17_982);
  assert.equal(toTimecode(17_982, ntsc), "00:10:00;00");
  assert.equal(toTimecode(17_981, ntsc), "00:09:59;29");
  // 59.94 skips 4: 00:01:00;04 is frame 3600 (60 × 60), and ten minutes are 36,000 − 9 × 4 = 35,964.
  assert.equal(fromTimecode("00:01:00;04", ntsc60), 3600);
  assert.equal(toTimecode(3600, ntsc60), "00:01:00;04");
  assert.equal(fromTimecode("00:10:00;00", ntsc60), 35_964);
  // An hour of drop-frame is 6 × 17,982 = 107,892 frames, the same as the real-time count in the first test.
  assert.equal(fromTimecode("01:00:00;00", ntsc), 107_892);
  // The last label of the day, 23:59:59;29: 86,399 × 30 + 29 = 2,591,999 labels, less 2 × (1439 − 143) = 2592
  // skipped (1439 minutes, 143 of them tenth minutes after the first), is frame 2,589,407.
  assert.equal(fromTimecode("23:59:59;29", ntsc), 2_589_407);
  assert.equal(toTimecode(2_589_407, ntsc), "23:59:59;29");
  refuses(() => toTimecode(2_589_408, ntsc), "timecode-range");
});

test("breaks: each bad input is refused with its own code", () => {
  // A drop-frame separator at a rate with no drop-frame count.
  refuses(() => fromTimecode("00:00:01;00", frameRate(25)), "drop-frame-rate");
  refuses(() => fromTimecode("00:00:01;00", frameRate(30)), "drop-frame-rate");
  refuses(() => fromTimecode("00:00:01;00", film), "drop-frame-rate");
  refuses(() => toTimecode(0, frameRate(30), { dropFrame: true }), "drop-frame-rate");
  // Minute 1's labels ;00 and ;01 don't exist in drop-frame; ;02 does, and so does minute 10's ;00.
  refuses(() => fromTimecode("00:01:00;00", ntsc), "dropped-label");
  refuses(() => fromTimecode("00:01:00;01", ntsc), "dropped-label");
  refuses(() => fromTimecode("13:59:00;01", ntsc), "dropped-label");
  refuses(() => fromTimecode("00:01:00;03", ntsc60), "dropped-label");
  assert.equal(fromTimecode("00:01:00;04", ntsc60), 3600);
  // The same labels are fine in non-drop and at the start of a non-dropped second.
  assert.equal(fromTimecode("00:01:00:00", ntsc), 1800);
  assert.equal(fromTimecode("00:01:01;00", ntsc), 1828);
  // A fraction with 0 under the line, through each way in.
  refuses(() => fraction(30, 0), "zero-denominator");
  refuses(() => frameRate(30, 0), "zero-denominator");
  refuses(() => frameStart(1, { num: 30, den: 0 }), "zero-denominator");
  refuses(() => toTimecode(1, { num: 30, den: 0 }), "zero-denominator");
  // Not whole, or not above 0.
  for (const [num, den] of [[0, 1], [-30, 1], [30, -1], [29.97, 1], [30, 1.5], [2 ** 53, 1]]) {
    refuses(() => fraction(num, den), "bad-fraction");
  }
  assert.throws(() => fraction(Number.NaN, 1), (e: unknown) => e instanceof VideoError && e.code === "bad-fraction");
  refuses(() => frameStart(1.5, ntsc), "not-whole");
  refuses(() => frameAt(0.5, ntsc), "not-whole");
  refuses(() => frameAt(Number.POSITIVE_INFINITY, ntsc), "not-whole");
  refuses(() => ticksToFlicks(0.5, 48_000), "not-whole");
  refuses(() => toTimecode(1.5, ntsc), "not-whole");
  // Timescales: whole, above 0, at most one tick a flick.
  assert.deepEqual(timescale(FLICKS_PER_SECOND), { num: FLICKS_PER_SECOND, den: 1 });
  refuses(() => timescale(FLICKS_PER_SECOND + 1), "timescale");
  refuses(() => ticksToFlicks(1, 0), "timescale");
  refuses(() => tickAt(1, 44_100.5), "timescale");
  // Answers too large to count exactly.
  refuses(() => frameStart(Number.MAX_SAFE_INTEGER, frameRate(1)), "time-range");
  refuses(() => ticksToFlicks(Number.MAX_SAFE_INTEGER, 1), "time-range");
  refuses(() => ticksToFlicks(-Number.MAX_SAFE_INTEGER, 1), "time-range");
  // Timecode text.
  for (const text of ["1:00:00:00", "00:00:00.00", "00:00:00:0", "00:00:00:0000", " 00:00:00:00", "00-00-00-00", ""]) {
    refuses(() => fromTimecode(text, ntsc), "timecode-format");
  }
  refuses(() => fromTimecode("00:60:00:00", ntsc), "timecode-field");
  refuses(() => fromTimecode("00:00:60:00", ntsc), "timecode-field");
  refuses(() => fromTimecode("00:00:00:30", ntsc), "timecode-field");
  refuses(() => fromTimecode("00:00:00:25", frameRate(25)), "timecode-field");
  assert.equal(fromTimecode("00:00:00:24", frameRate(25)), 24);
  refuses(() => fromTimecode("24:00:00:00", ntsc), "timecode-range");
  refuses(() => toTimecode(-1, ntsc), "timecode-range");
  refuses(() => toTimecode(24 * 3600 * 25, frameRate(25)), "timecode-range");
  assert.equal(toTimecode(24 * 3600 * 25 - 1, frameRate(25)), "23:59:59:24");
});

test("fractions come back in lowest terms", () => {
  assert.deepEqual(fraction(60000, 2002), { num: 30000, den: 1001 });
  assert.deepEqual(frameRate(50, 2), { num: 25, den: 1 });
  // 60000/2002 is 29.97, so it has the drop-frame count and gives the same frames as 30000/1001.
  assert.equal(toTimecode(1800, { num: 60000, den: 2002 }), "00:01:00;02");
  assert.equal(frameStart(7, { num: 60000, den: 2002 }), frameStart(7, ntsc));
});

test("limits (decision 9): the limit passes, one past it fails, and 0.9× / 1.1× fall on their sides", () => {
  // 24 hours = 86,400 × 705,600,000 = 60,963,840,000,000 flicks. 0.9× = 54,867,456,000,000, 1.1× = 67,060,224,000,000.
  assert.equal(LIMITS.maxDurationFlicks, 60_963_840_000_000);
  checkDuration(0);
  checkDuration(60_963_840_000_000);
  checkDuration(54_867_456_000_000);
  refuses(() => checkDuration(67_060_224_000_000), "duration-limit");
  refuses(() => checkDuration(60_963_840_000_001), "duration-limit");
  refuses(() => checkDuration(-1), "duration-limit");
  refuses(() => checkDuration(0.5), "not-whole");

  // Frame rates 1 to 240: 216 (0.9 × 240) and 1.1 (11/10) pass; 264 (1.1 × 240), 240.001 and 0.9 (9/10) fail.
  assert.deepEqual(frameRate(240), { num: 240, den: 1 });
  assert.deepEqual(frameRate(216), { num: 216, den: 1 });
  assert.deepEqual(frameRate(1), { num: 1, den: 1 });
  assert.deepEqual(frameRate(11, 10), { num: 11, den: 10 });
  refuses(() => frameRate(264), "frame-rate-limit");
  refuses(() => frameRate(240_001, 1000), "frame-rate-limit");
  refuses(() => frameRate(9, 10), "frame-rate-limit");
  refuses(() => frameRate(999, 1000), "frame-rate-limit");
  refuses(() => frameStart(1, { num: 264, den: 1 }), "frame-rate-limit");
  refuses(() => frameAt(1, { num: 9, den: 10 }), "frame-rate-limit");
  refuses(() => toTimecode(1, { num: 264, den: 1 }), "frame-rate-limit");
  refuses(() => fromTimecode("00:00:00:00", { num: 264, den: 1 }), "frame-rate-limit");

  // Frame sides 1 to 4096: 3686 (0.9 × 4096 = 3686.4, rounded in) passes; 4506 (1.1 × 4096 = 4505.6, rounded out) and 4097 fail.
  checkFrameSize(4096, 4096);
  checkFrameSize(3686, 1);
  checkFrameSize(1, 3686);
  refuses(() => checkFrameSize(4506, 1080), "frame-size-limit");
  refuses(() => checkFrameSize(1920, 4506), "frame-size-limit");
  refuses(() => checkFrameSize(4097, 1080), "frame-size-limit");
  refuses(() => checkFrameSize(1920, 4097), "frame-size-limit");
  refuses(() => checkFrameSize(0, 1080), "frame-size-limit");
  refuses(() => checkFrameSize(1920, 0), "frame-size-limit");
  refuses(() => checkFrameSize(1920.5, 1080), "not-whole");
  refuses(() => checkFrameSize(1920, 1080.5), "not-whole");

  // Sample rates 8 to 192 kHz: 172.8 kHz (0.9 × 192) and 8.8 kHz (1.1 × 8) pass; 211.2 kHz, 192,001, 7.2 kHz and 7,999 fail.
  checkSampleRate(192_000);
  checkSampleRate(172_800);
  checkSampleRate(8_000);
  checkSampleRate(8_800);
  refuses(() => checkSampleRate(211_200), "sample-rate-limit");
  refuses(() => checkSampleRate(192_001), "sample-rate-limit");
  refuses(() => checkSampleRate(7_200), "sample-rate-limit");
  refuses(() => checkSampleRate(7_999), "sample-rate-limit");
  refuses(() => checkSampleRate(44_100.5), "not-whole");

  // Tracks up to 99 each: 89 (0.9 × 99 = 89.1) passes, 109 (1.1 × 99 = 108.9) and 100 fail, on either kind.
  checkTrackCounts(99, 99);
  checkTrackCounts(89, 0);
  checkTrackCounts(0, 89);
  for (const [video, audio] of [[109, 0], [0, 109], [100, 0], [0, 100], [-1, 0], [0, -1]]) {
    refuses(() => checkTrackCounts(video, audio), "track-limit");
  }
  refuses(() => checkTrackCounts(1.5, 0), "not-whole");
  refuses(() => checkTrackCounts(0, 1.5), "not-whole");

  // Clips up to 20,000: 18,000 passes, 22,000 and 20,001 fail.
  checkClipCount(20_000);
  checkClipCount(18_000);
  checkClipCount(0);
  refuses(() => checkClipCount(22_000), "clip-limit");
  refuses(() => checkClipCount(20_001), "clip-limit");
  refuses(() => checkClipCount(-1), "clip-limit");
  refuses(() => checkClipCount(0.5), "not-whole");
});

/** A random frame rate within the limits: common ones and any fraction from 1 to 240. */
function randomRate(r: ReturnType<typeof random>): Rate {
  if (r.next() < 0.3) {
    const common: [number, number][] = [[24000, 1001], [24, 1], [25, 1], [30000, 1001], [30, 1], [48, 1], [50, 1], [60000, 1001], [60, 1], [120, 1], [240, 1], [1, 1], [11, 1], [15, 2]];
    const [num, den] = common[r.int(0, common.length - 1)];
    return frameRate(num, den);
  }
  const den = r.next() < 0.5 ? r.int(1, 1001) : r.int(1, 10_000_000);
  return frameRate(r.int(den, 240 * den), den);
}

test("seeded: frame ↔ time agrees with the half-open model and round-trips at every rate", () => {
  // The model: frame n covers the exact times [n/rate, (n+1)/rate). In whole numbers, flick t shows frame n
  // exactly when n × F × den ≤ t × num < (n + 1) × F × den, and frame n starts at the smallest such t.
  const F = BigInt(FLICKS_PER_SECOND);
  for (let seed = 1; seed <= 200; seed++) {
    const r = random(seed);
    const rate = randomRate(r);
    const [num, den] = [BigInt(rate.num), BigInt(rate.den)];
    for (let i = 0; i < 50; i++) {
      const t = r.next() < 0.2 ? r.int(0, 1_000_000) : r.int(0, LIMITS.maxDurationFlicks);
      const n = frameAt(t, rate);
      const lhs = BigInt(n) * F * den, rhs = BigInt(t) * num;
      assert.ok(lhs <= rhs && rhs < lhs + F * den, `seed ${seed}: flick ${t} at ${rate.num}/${rate.den} said frame ${n}`);
      const start = frameStart(n, rate);
      assert.ok(BigInt(start) * num >= lhs && BigInt(start - 1) * num < lhs, `seed ${seed}: frame ${n} start ${start}`);
      assert.ok(start <= t && t < frameStart(n + 1, rate), `seed ${seed}: ${t} outside frame ${n}`);
      // Every frame of a 24-hour video: frame → time → frame is the identity.
      const k = r.int(0, frameAt(LIMITS.maxDurationFlicks, rate));
      assert.equal(frameAt(frameStart(k, rate), rate), k, `seed ${seed}: frame ${k} at ${rate.num}/${rate.den}`);
      assert.ok(frameStart(k + 1, rate) > frameStart(k, rate), `seed ${seed}: frames ${k} and ${k + 1} share a flick`);
    }
  }
});

test("seeded: media ticks ↔ flicks agree with the same model and round-trip", () => {
  const F = BigInt(FLICKS_PER_SECOND);
  const common = [8_000, 11_025, 16_000, 22_050, 24_000, 32_000, 44_100, 48_000, 88_200, 90_000, 96_000, 192_000, 30_000, 24_000, 1000, 600, 1_000_000];
  for (let seed = 1; seed <= 200; seed++) {
    const r = random(1000 + seed);
    const ts = r.next() < 0.5 ? common[r.int(0, common.length - 1)] : r.int(1, FLICKS_PER_SECOND);
    for (let i = 0; i < 50; i++) {
      // Ticks within a day either side of the start (edit lists can start before 0).
      const reach = Math.floor(86_400 * ts);
      const ticks = r.int(-reach, reach);
      const t = ticksToFlicks(ticks, ts);
      // Smallest whole t with t × ts ≥ ticks × F.
      assert.ok(BigInt(t) * BigInt(ts) >= BigInt(ticks) * F && BigInt(t - 1) * BigInt(ts) < BigInt(ticks) * F, `seed ${seed}: ${ticks} @ ${ts}`);
      assert.equal(tickAt(t, ts), ticks, `seed ${seed}: tick ${ticks} at ${ts} a second`);
      // Ticks that land on whole flicks are exact: 90 kHz × 7,840 and so on.
      if (FLICKS_PER_SECOND % ts === 0) assert.equal(t, ticks * (FLICKS_PER_SECOND / ts));
      const u = r.int(-LIMITS.maxDurationFlicks, LIMITS.maxDurationFlicks);
      const k = tickAt(u, ts);
      assert.ok(BigInt(k) * F <= BigInt(u) * BigInt(ts) && BigInt(u) * BigInt(ts) < BigInt(k + 1) * F, `seed ${seed}: flick ${u} @ ${ts}`);
    }
  }
});

test("seeded: timecode → frame → timecode and frame → timecode → frame are the identity", () => {
  for (let seed = 1; seed <= 200; seed++) {
    const r = random(2000 + seed);
    const rate = randomRate(r);
    const nominal = Math.ceil(rate.num / rate.den);
    const drop = hasDropFrame(rate);
    const lastFrame = drop ? fromTimecode(`23:59:59;${nominal - 1}`, rate) : 24 * 3600 * nominal - 1;
    for (let i = 0; i < 50; i++) {
      const frame = r.int(0, lastFrame);
      for (const dropFrame of drop ? [true, false] : [false]) {
        const text = toTimecode(frame, rate, { dropFrame });
        assert.equal(fromTimecode(text, rate), frame, `seed ${seed}: ${frame} → ${text}`);
        assert.equal(toTimecode(fromTimecode(text, rate), rate, { dropFrame }), text);
      }
    }
    // Random labels (skipping the ones drop-frame never uses) come back as written.
    for (let i = 0; i < 50; i++) {
      const [hh, mm, ss, ff] = [r.int(0, 23), r.int(0, 59), r.int(0, 59), r.int(0, nominal - 1)];
      const width = Math.max(2, String(nominal - 1).length);
      const p = (v: number, w = 2) => String(v).padStart(w, "0");
      const skipped = drop && mm % 10 !== 0 && ss === 0 && ff < (rate.num === 60000 ? 4 : 2);
      const text = `${p(hh)}:${p(mm)}:${p(ss)}${drop && !skipped ? ";" : ":"}${p(ff, width)}`;
      assert.equal(toTimecode(fromTimecode(text, rate), rate, { dropFrame: drop && !skipped }), text, `seed ${seed}: ${text}`);
    }
  }
});

/** The simple model: walk the labels one frame at a time, skipping the ones drop-frame never uses. */
function* labels(nominal: number, drop: number) {
  let [hh, mm, ss, ff] = [0, 0, 0, 0];
  for (;;) {
    yield [hh, mm, ss, ff];
    ff++;
    if (ff === nominal) { ff = 0; ss++; }
    if (ss === 60) { ss = 0; mm++; }
    if (mm === 60) { mm = 0; hh++; }
    if (hh === 24) return;
    if (drop > 0 && ss === 0 && ff === 0 && mm % 10 !== 0) ff = drop;
  }
}

test("every label of a whole day matches a walking count, at 29.97 drop-frame, 59.94 drop-frame and 25", () => {
  for (const [rate, drop] of [[ntsc, 2], [ntsc60, 4], [frameRate(25), 0]] as const) {
    const nominal = Math.ceil(rate.num / rate.den);
    const sep = drop > 0 ? ";" : ":";
    const p = (v: number) => String(v).padStart(2, "0");
    let frame = 0;
    for (const [hh, mm, ss, ff] of labels(nominal, drop)) {
      const text = `${p(hh)}:${p(mm)}:${p(ss)}${sep}${p(ff)}`;
      // Every label checked one way, every 7th the other too (both together take twice as long).
      if (toTimecode(frame, rate) !== text) assert.fail(`${rate.num}/${rate.den}: frame ${frame} should be ${text}, got ${toTimecode(frame, rate)}`);
      if (frame % 7 === 0 && fromTimecode(text, rate) !== frame) assert.fail(`${rate.num}/${rate.den}: ${text} should be frame ${frame}`);
      frame++;
    }
    // A day of labels: 29.97 → 6 × 24 × 17,982 = 2,589,408; 59.94 → twice that; 25 → 86,400 × 25.
    assert.equal(frame, drop === 2 ? 2_589_408 : drop === 4 ? 5_178_816 : 2_160_000);
    refuses(() => toTimecode(frame, rate), "timecode-range");
  }
});

test("refusals say what was wrong in plain words, naming the value", () => {
  const says = (run: () => unknown, words: RegExp) => assert.throws(run, (e: unknown) => {
    assert.ok(e instanceof VideoError && e.name === "VideoError", String(e));
    assert.match(e.message, words);
    return true;
  });
  says(() => frameStart(1.5, ntsc), /^A frame number must be a whole number, not 1\.5\./);
  says(() => frameAt(0.5, ntsc), /A time in flicks must be a whole number, not 0\.5\./);
  says(() => ticksToFlicks(0.5, 48_000), /^A tick number must be a whole number/);
  says(() => frameStart(Number.MAX_SAFE_INTEGER, frameRate(1)), /^The start of frame 9007199254740991 is too far/);
  says(() => ticksToFlicks(Number.MAX_SAFE_INTEGER, 1), /^The start of tick /);
  says(() => toTimecode(1.5, ntsc), /^A frame number must be a whole number/);
  says(() => toTimecode(-1, ntsc), /Frame -1 is before 00:00:00:00/);
  says(() => frameRate(264), /from 1 to 240 a second; 264\/1 is 264\.0/);
  says(() => frameRate(9, 10), /9\/10 is 0\.9000/);
  says(() => fromTimecode("00:00:00:30", ntsc), /frames to 29\./);
  says(() => fromTimecode("00:00:00:60", ntsc60), /frames to 59\./);
  says(() => fromTimecode("00:01:00;01", ntsc), /skips frames ;00 and ;01 at the start of each minute/);
  says(() => fromTimecode("00:01:00;03", ntsc60), /skips frames ;00 to ;03 at the start of each minute/);
  says(() => checkDuration(67_060_224_000_000), /would be 26\.40 hours/);
  says(() => checkDuration(0.5), /^A length in flicks must be/);
  says(() => checkFrameSize(1920.5, 1080), /^A frame width must be/);
  says(() => checkFrameSize(1920, 1080.5), /^A frame height must be/);
  says(() => checkFrameSize(4097, 1080), /4097 × 1080 is outside/);
  says(() => checkSampleRate(211_200), /211\.2 kHz is outside/);
  says(() => checkSampleRate(1.5), /^A sample rate must be/);
  says(() => checkTrackCounts(1.5, 0), /^A count of video tracks must be/);
  says(() => checkTrackCounts(0, 1.5), /^A count of audio tracks must be/);
  says(() => checkTrackCounts(100, 3), /not 100 and 3\./);
  says(() => checkClipCount(0.5), /^A count of clips must be/);
  says(() => checkClipCount(20_001), /up to 20,000 clips, not 20,001\./);
});

test("edges: the first frame's timecode, the largest exact times, and rates near 29.97 that have no drop-frame", () => {
  assert.equal(toTimecode(0, ntsc), "00:00:00;00");
  assert.equal(toTimecode(0, frameRate(25)), "00:00:00:00");
  assert.equal(fromTimecode("00:00:00;00", ntsc), 0);
  // At one tick a flick, ticks are flicks: the largest and smallest safe numbers still count exactly.
  assert.equal(ticksToFlicks(Number.MAX_SAFE_INTEGER, FLICKS_PER_SECOND), Number.MAX_SAFE_INTEGER);
  assert.equal(ticksToFlicks(-Number.MAX_SAFE_INTEGER, FLICKS_PER_SECOND), -Number.MAX_SAFE_INTEGER);
  assert.equal(tickAt(Number.MAX_SAFE_INTEGER, FLICKS_PER_SECOND), Number.MAX_SAFE_INTEGER);
  // 30000/1003 (29.91) and 60000/1003 are not NTSC rates: no drop-frame.
  assert.ok(!hasDropFrame(frameRate(30000, 1003)) && !hasDropFrame(frameRate(60000, 1003)) && !hasDropFrame(frameRate(30001, 1001)));
  refuses(() => toTimecode(0, frameRate(30000, 1003), { dropFrame: true }), "drop-frame-rate");
});
