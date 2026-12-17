// VideoLab's time maths (F1a, docs/progress/video.md). Pure and exact.
//
// Every time on the timeline is a whole number of flicks: 705,600,000 to the
// second. That number divides evenly by every common frame rate (24, 25, 30,
// 48, 50, 60, 90, 100, 120, 240, and the NTSC ones x000/1001) and every common
// media timescale (8, 16, 22.05, 24, 32, 44.1, 48, 88.2, 96 and 192 kHz,
// 90 kHz), so those land on whole flicks with nothing rounded. 24 hours is
// about 6.1e13 flicks, far inside a safe whole number (2^53 is about 9e15).
//
// Frame rates and timescales are fractions (30000/1001, never 29.97). The
// products inside the sums can pass 2^53, so they are done in BigInt and only
// the answers come back as numbers.
//
// THE ONE ROUNDING RULE, the same for frames and for media ticks (a tick is a
// "unit" of a timescale just as a frame is a unit of a frame rate):
//   - unit n covers the half-open span [start(n), start(n + 1));
//   - start(n) is the first whole flick at or after the exact start
//     n / rate seconds: ceiling(n × 705,600,000 / rate);
//   - the unit holding a whole-flick time t is floor(t × rate / 705,600,000).
// So a time exactly on a boundary belongs to the later unit, unitAt(start(n))
// is n for every n (start(n) is the smallest t with unitAt(t) = n), and when a
// unit is at least one flick long (every frame rate up to 240 and every
// timescale up to 705,600,000) no two units start on the same flick.

import { VideoError } from "./errors.ts";

/** Flicks in one second. */
export const FLICKS_PER_SECOND = 705_600_000;
const F = BigInt(FLICKS_PER_SECOND);

/** A rate in units a second, as a fraction in lowest terms: frames a second for a frame rate. */
export interface Rate {
  readonly num: number;
  readonly den: number;
}

/** Decision 9's limits (docs/progress/video.md). Each is refused with its own code, never a freeze. */
export const LIMITS = {
  /** 24 hours, in flicks: 24 × 3600 × 705,600,000. */
  maxDurationFlicks: 24 * 3600 * FLICKS_PER_SECOND,
  minFrameRate: 1,
  maxFrameRate: 240,
  minFrameSide: 1,
  maxFrameSide: 4096,
  minSampleRate: 8_000,
  maxSampleRate: 192_000,
  maxVideoTracks: 99,
  maxAudioTracks: 99,
  maxClips: 20_000,
} as const;

function whole(value: number, what: string): bigint {
  if (!Number.isSafeInteger(value)) throw new VideoError("not-whole", `${what} must be a whole number, not ${value}.`);
  return BigInt(value);
}

// b > 0 everywhere these are called. BigInt division cuts towards zero and
// the remainder takes a's sign, so a negative remainder means a was cut up and
// a positive one that it was cut down.
function floorDiv(a: bigint, b: bigint): bigint {
  return a % b < 0n ? a / b - 1n : a / b;
}

function ceilDiv(a: bigint, b: bigint): bigint {
  return a % b > 0n ? a / b + 1n : a / b;
}

function safe(value: bigint, what: string): number {
  if (value > BigInt(Number.MAX_SAFE_INTEGER) || value < BigInt(Number.MIN_SAFE_INTEGER)) {
    throw new VideoError("time-range", `${what} is too far from the start to count exactly.`);
  }
  return Number(value);
}

function gcd(a: number, b: number): number {
  while (b !== 0) [a, b] = [b, a % b];
  return a;
}

/** A fraction num/den in lowest terms. Refuses 0 under the line, and anything not whole and positive. */
export function fraction(num: number, den: number): Rate {
  if (den === 0) throw new VideoError("zero-denominator", `A rate of ${num}/0 has nothing to divide by.`);
  if (!Number.isSafeInteger(num) || !Number.isSafeInteger(den) || num < 1 || den < 1) {
    throw new VideoError("bad-fraction", `A rate must be two whole numbers above 0, not ${num}/${den}.`);
  }
  const g = gcd(num, den);
  return { num: num / g, den: den / g };
}

/** A frame rate num/den frames a second (30000/1001 for 29.97), within 1 to 240 frames a second. */
export function frameRate(num: number, den = 1): Rate {
  const r = fraction(num, den);
  // num/den within [1, 240], compared in whole numbers: den ≤ num ≤ 240 × den.
  if (r.num < LIMITS.minFrameRate * r.den || r.num > LIMITS.maxFrameRate * r.den) {
    throw new VideoError("frame-rate-limit", `Frame rates go from ${LIMITS.minFrameRate} to ${LIMITS.maxFrameRate} a second; ${num}/${den} is ${(num / den).toPrecision(4)}.`);
  }
  return r;
}

function checkedFrameRate(rate: Rate): Rate {
  return frameRate(rate.num, rate.den);
}

/** A media timescale (ticks a second, e.g. 90,000 or 48,000), whole and at most one tick a flick. */
export function timescale(ticksPerSecond: number): Rate {
  if (!Number.isSafeInteger(ticksPerSecond) || ticksPerSecond <= 0 || ticksPerSecond > FLICKS_PER_SECOND) {
    throw new VideoError("timescale", `A media timescale must be a whole number of ticks a second from 1 to ${FLICKS_PER_SECOND.toLocaleString("en")}, not ${ticksPerSecond}.`);
  }
  return { num: ticksPerSecond, den: 1 };
}

/** Start of unit n (in flicks) at `rate` units a second: ceiling(n × FLICKS_PER_SECOND × den / num). */
function unitStart(n: number, rate: Rate, unit: "frame" | "tick"): number {
  const exact = whole(n, `A ${unit} number`) * F * BigInt(rate.den);
  return safe(ceilDiv(exact, BigInt(rate.num)), `The start of ${unit} ${n}`);
}

/** The unit holding whole-flick time t: floor(t × num / (FLICKS_PER_SECOND × den)). */
function unitAt(t: number, rate: Rate): number {
  const units = floorDiv(whole(t, "A time in flicks") * BigInt(rate.num), F * BigInt(rate.den));
  // |units| ≤ |t| here (a unit is at least one flick long), so it is safe.
  return Number(units);
}

/** The first whole flick of frame n (frames count from 0). Frame 1 at 30000/1001 starts at 23,543,520. */
export function frameStart(frame: number, rate: Rate): number {
  return unitStart(frame, checkedFrameRate(rate), "frame");
}

/** The frame showing at time t (flicks). A time exactly on a frame boundary belongs to the later frame. */
export function frameAt(t: number, rate: Rate): number {
  return unitAt(t, checkedFrameRate(rate));
}

/** A media timestamp in ticks of `ticksPerSecond`, on the timeline in flicks, by the one rounding rule. */
export function ticksToFlicks(ticks: number, ticksPerSecond: number): number {
  return unitStart(ticks, timescale(ticksPerSecond), "tick");
}

/** The media tick holding time t (flicks): the inverse of ticksToFlicks, so ticksToFlicks then tickAt gives the tick back. */
export function tickAt(t: number, ticksPerSecond: number): number {
  return unitAt(t, timescale(ticksPerSecond));
}

// ---- Timecode ----------------------------------------------------------------
//
// Non-drop timecode HH:MM:SS:FF counts `nominal` labels to the label-second,
// where nominal is the rate rounded up (24 at 23.976, 30 at 29.97, 25 at 25):
// labels are names for frames, and at 29.97 a label-second is a little longer
// than a real one. Drop-frame HH:MM:SS;FF (29.97 and 59.94 only) skips the first
// 2 (4 at 59.94) labels of every minute except each tenth minute, which keeps
// the labels within about 2.6 frames of the clock over 24 hours.

interface DropCount {
  /** Labels skipped at the start of each minute not divisible by 10. */
  drop: number;
}

function nominalOf(rate: Rate): number {
  // Ceiling, in whole numbers so a large den can't round it the wrong way.
  return Number(ceilDiv(BigInt(rate.num), BigInt(rate.den)));
}

function dropCountOf(rate: Rate): DropCount | null {
  if (rate.den !== 1001) return null;
  if (rate.num === 30000) return { drop: 2 };
  if (rate.num === 60000) return { drop: 4 };
  return null;
}

/** Whether `rate` has a drop-frame count (29.97 = 30000/1001 and 59.94 = 60000/1001). */
export function hasDropFrame(rate: Rate): boolean {
  return dropCountOf(checkedFrameRate(rate)) !== null;
}

const pad = (value: number, width: number) => String(value).padStart(width, "0");

/**
 * Frame number → timecode. Drop-frame (`;`) by default at 29.97 and 59.94,
 * non-drop (`:`) elsewhere; `dropFrame: false` gives non-drop at 29.97 too.
 */
export function toTimecode(frame: number, rate: Rate, options: { dropFrame?: boolean } = {}): string {
  const r = checkedFrameRate(rate);
  const f = Number(whole(frame, "A frame number"));
  const count = dropCountOf(r);
  const dropFrame = options.dropFrame ?? count !== null;
  if (dropFrame && count === null) throw new VideoError("drop-frame-rate", `Drop-frame timecode is only for 29.97 and 59.94 frames a second, not ${r.num}/${r.den}.`);
  const nominal = nominalOf(r);
  if (f < 0) throw new VideoError("timecode-range", `Frame ${f} is before 00:00:00:00.`);
  let label = f;
  if (dropFrame && count) {
    const { drop } = count;
    const perMinute = 60 * nominal - drop; // 1798 at 29.97
    const perTenMinutes = 600 * nominal - 9 * drop; // 17,982 at 29.97
    const tens = Math.floor(f / perTenMinutes);
    const rest = f % perTenMinutes;
    // The first minute of each ten keeps all its labels; each later one skips `drop`.
    label = f + 9 * drop * tens + drop * Math.floor(Math.max(rest - drop, 0) / perMinute);
  }
  if (label >= 24 * 3600 * nominal) throw new VideoError("timecode-range", `Frame ${f} is past 23:59:59 in timecode.`);
  const ff = label % nominal;
  const seconds = Math.floor(label / nominal);
  const width = Math.max(2, String(nominal - 1).length);
  return `${pad(Math.floor(seconds / 3600), 2)}:${pad(Math.floor(seconds / 60) % 60, 2)}:${pad(seconds % 60, 2)}${dropFrame ? ";" : ":"}${pad(ff, width)}`;
}

const TIMECODE = /^(\d{2}):(\d{2}):(\d{2})([:;])(\d{2,3})$/;

/** Timecode → frame number. `;` before the frames means drop-frame, `:` non-drop. */
export function fromTimecode(text: string, rate: Rate): number {
  const r = checkedFrameRate(rate);
  const match = TIMECODE.exec(text);
  if (!match) throw new VideoError("timecode-format", `"${text}" is not a timecode like 00:01:30:12 (or 00:01:30;12 for drop-frame).`);
  const [hh, mm, ss] = [match[1], match[2], match[3]].map(Number);
  const ff = Number(match[5]);
  const dropFrame = match[4] === ";";
  const nominal = nominalOf(r);
  if (mm >= 60 || ss >= 60 || ff >= nominal) {
    throw new VideoError("timecode-field", `"${text}" has a field out of range: minutes and seconds go to 59 and frames to ${nominal - 1}.`);
  }
  if (hh >= 24) throw new VideoError("timecode-range", `"${text}" is past 23:59:59.`);
  const label = ((hh * 60 + mm) * 60 + ss) * nominal + ff;
  if (!dropFrame) return label;
  const count = dropCountOf(r);
  if (!count) throw new VideoError("drop-frame-rate", `"${text}" is drop-frame (;), which is only for 29.97 and 59.94 frames a second, not ${r.num}/${r.den}.`);
  const { drop } = count;
  if (mm % 10 !== 0 && ss === 0 && ff < drop) {
    throw new VideoError("dropped-label", `"${text}" is never used: drop-frame timecode skips frames ;00${drop > 2 ? " to ;03" : " and ;01"} at the start of each minute except every tenth.`);
  }
  const minutes = hh * 60 + mm;
  return label - drop * (minutes - Math.floor(minutes / 10));
}

// ---- Limits ------------------------------------------------------------------

/** A sequence length (flicks) from 0 to 24 hours. */
export function checkDuration(flicks: number): void {
  whole(flicks, "A length in flicks");
  if (flicks < 0 || flicks > LIMITS.maxDurationFlicks) {
    throw new VideoError("duration-limit", `A video can be up to 24 hours long; this one would be ${(flicks / FLICKS_PER_SECOND / 3600).toFixed(2)} hours.`);
  }
}

/** A frame size from 1 × 1 to 4096 × 4096 pixels. */
export function checkFrameSize(width: number, height: number): void {
  whole(width, "A frame width");
  whole(height, "A frame height");
  for (const side of [width, height]) {
    if (side < LIMITS.minFrameSide || side > LIMITS.maxFrameSide) {
      throw new VideoError("frame-size-limit", `Frame sizes go up to ${LIMITS.maxFrameSide} × ${LIMITS.maxFrameSide} pixels; ${width} × ${height} is outside that.`);
    }
  }
}

/** An audio sample rate from 8,000 to 192,000 a second. */
export function checkSampleRate(hertz: number): void {
  whole(hertz, "A sample rate");
  if (hertz < LIMITS.minSampleRate || hertz > LIMITS.maxSampleRate) {
    throw new VideoError("sample-rate-limit", `Audio sample rates go from 8 to 192 kHz; ${hertz / 1000} kHz is outside that.`);
  }
}

/** Up to 99 video tracks and 99 audio tracks. */
export function checkTrackCounts(video: number, audio: number): void {
  whole(video, "A count of video tracks");
  whole(audio, "A count of audio tracks");
  if (video < 0 || audio < 0 || video > LIMITS.maxVideoTracks || audio > LIMITS.maxAudioTracks) {
    throw new VideoError("track-limit", `A video can have up to ${LIMITS.maxVideoTracks} video tracks and ${LIMITS.maxAudioTracks} audio tracks, not ${video} and ${audio}.`);
  }
}

/** Up to 20,000 clips in one sequence. */
export function checkClipCount(clips: number): void {
  whole(clips, "A count of clips");
  if (clips < 0 || clips > LIMITS.maxClips) {
    throw new VideoError("clip-limit", `A video can hold up to ${LIMITS.maxClips.toLocaleString("en")} clips, not ${clips.toLocaleString("en")}.`);
  }
}
