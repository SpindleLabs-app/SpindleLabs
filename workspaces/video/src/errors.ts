// VideoLab's one error type. Every refusal carries a `code` that callers and
// tests decide by (never by reading the message), and a message in plain words
// that can be shown to the person as it is.

export type VideoErrorCode =
  /** A fraction (a frame rate or a timescale) with 0 under the line. */
  | "zero-denominator"
  /** A fraction that is not made of whole, positive, safe numbers. */
  | "bad-fraction"
  /** A time or a count that is not a whole, safe number. */
  | "not-whole"
  /** A frame rate outside 1 to 240 frames a second. */
  | "frame-rate-limit"
  /** A frame size outside 1 × 1 to 4096 × 4096. */
  | "frame-size-limit"
  /** A sample rate outside 8 to 192 kHz. */
  | "sample-rate-limit"
  /** More than 99 video or 99 audio tracks. */
  | "track-limit"
  /** More than 20,000 clips in one sequence. */
  | "clip-limit"
  /** A sequence longer than 24 hours. */
  | "duration-limit"
  /** A media timescale finer than one flick, or not whole. */
  | "timescale"
  /** A time whose result would not fit a safe whole number. */
  | "time-range"
  /** Text that is not HH:MM:SS:FF or HH:MM:SS;FF. */
  | "timecode-format"
  /** Minutes or seconds of 60 or more, or a frame label past the last of its second. */
  | "timecode-field"
  /** A frame before 00:00:00:00 or past 23:59:59. */
  | "timecode-range"
  /** A drop-frame timecode (`;`) at a rate that has no drop-frame count. */
  | "drop-frame-rate"
  /** A drop-frame label that the count skips, such as 00:01:00;00 at 29.97. */
  | "dropped-label"
  /** A picture too small to carry a frame-number pattern (under 16 × 8). */
  | "frame-id-too-small"
  /** A pixel buffer shorter than its width, height and row stride say. */
  | "frame-id-buffer"
  /** A frame-number cell that is neither clearly dark nor clearly light. */
  | "frame-id-unclear"
  /** A frame-number pattern whose check bits do not match its number. */
  | "frame-id-check";

export class VideoError extends Error {
  readonly code: VideoErrorCode;
  constructor(code: VideoErrorCode, message: string) {
    super(message);
    this.name = "VideoError";
    this.code = code;
  }
}
