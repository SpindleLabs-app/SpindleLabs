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
  | "frame-id-check"
  /** A file that isn't an MP4 or MOV at all (empty, or not made of boxes). */
  | "mp4-not-mp4"
  /** A box cut short: a field or table it needs runs past its end. */
  | "mp4-box-short"
  /** A box whose size field points past the end of the space it is in, or is smaller than its header. */
  | "mp4-box-size"
  /** A box the file needs is missing (no movie box, no sample table). */
  | "mp4-box-missing"
  /** Two boxes where there should be one. */
  | "mp4-box-duplicate"
  /** A movie box or fragment header larger than the reader reads (MAX_MOOV_BYTES). */
  | "mp4-moov-limit"
  /** A fragment (moof) that doesn't fit its movie box: before it, without mvex or trex, for a track not there, or overlapping in time. */
  | "mp4-fragment"
  /** A movie or track timescale of 0. */
  | "mp4-zero-timescale"
  /** Sample tables that disagree on how many samples there are, or name a sample or chunk that isn't there. */
  | "mp4-sample-count"
  /** A track with more samples than MAX_SAMPLES. */
  | "mp4-too-many-samples"
  /** A sample whose bytes lie past the end of the file. */
  | "mp4-chunk-offset"
  /** An edit list of a form not read (several media edits, other speeds, only gaps). */
  | "mp4-edit-list-form"
  /** An edit list longer than the media it shows. */
  | "mp4-edit-list-length"
  /** No sample description, or samples switching between several. */
  | "mp4-sample-descriptions"
  /** Samples kept in another file (a data reference that isn't this file). */
  | "mp4-external-data"
  /** A display matrix that isn't a right-angle turn (stretched or mirrored). */
  | "mp4-display-matrix"
  /** A field with a value the format doesn't allow. */
  | "mp4-bad-field"
  /** A codec's settings box (avcC, hvcC, vpcC, av1C, esds, dOps) missing or malformed. */
  | "mp4-codec-config";

export class VideoError extends Error {
  readonly code: VideoErrorCode;
  constructor(code: VideoErrorCode, message: string) {
    super(message);
    this.name = "VideoError";
    this.code = code;
  }
}
