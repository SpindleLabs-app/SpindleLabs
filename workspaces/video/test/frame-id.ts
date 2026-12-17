// FT2: every test frame carries its own number, so any test (seek, trim,
// export, proxy) reads back which frame it really got. This is the reader
// (and a drawer for hand-built frames). The pattern is set by the oracle,
// tools/video_fixtures.py, which has its own independent reader:
//
//   - 4 × 4 cells fill the frame from the top left, each floor(W / 4) ×
//     floor(H / 4) pixels; cell (r, c) is bit 4r + c of a 16-bit word, light
//     for 1 and dark for 0. Only each cell's middle half is looked at (rows and
//     columns from a quarter in to a quarter from the far side, rounded down),
//     so compression bleeding over cell edges does no harm.
//   - Bits 0–11 are the frame number, lowest first. Bits 12–15 are a CRC-4
//     (x^4 + x + 1, start 0) of those 12 bits, XOR 0b1010, so an all-dark or
//     all-light frame never reads as a number, every single flipped cell is
//     caught, and of all pairs of flipped cells only cells 11 and 12 together
//     slip through (they are 15 places apart in the code word, and x^15 + 1 is
//     a multiple of x^4 + x + 1).
//   - A cell's mean level must be at most 96 (dark) or at least 160 (light);
//     anything between is refused as unclear, never guessed. Video-range
//     black and white (16 and 235) and full-range (0 and 255) both pass.

import { VideoError } from "../src/errors.ts";

/** A picture to read: one byte a pixel ("luma", e.g. a decoded Y plane) or four ("rgba", e.g. a canvas). */
export interface Picture {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
  readonly format: "luma" | "rgba";
  /** Bytes from one row's start to the next. Defaults to width × bytes a pixel. */
  readonly stride?: number;
}

export const MIN_WIDTH = 16;
export const MIN_HEIGHT = 8;
export const MAX_NUMBER = 4095;
/** At most this level is dark, at least LIGHT_AT is light. */
export const DARK_AT = 96;
export const LIGHT_AT = 160;
const CHECK_MASK = 0b1010;

/** CRC-4 (x^4 + x + 1, start 0) of a 12-bit number, highest bit first. */
export function crc4(value: number): number {
  let reg = value << 4;
  for (let bit = 15; bit >= 4; bit--) {
    if (reg & (1 << bit)) reg ^= 0b10011 << (bit - 4);
  }
  return reg & 0xf;
}

/** The 16-bit word a frame number is drawn as. */
export function wordFor(frame: number): number {
  if (!Number.isInteger(frame) || frame < 0 || frame > MAX_NUMBER) {
    throw new RangeError(`a frame number is 0 to ${MAX_NUMBER}, not ${frame}`);
  }
  return frame | ((crc4(frame) ^ CHECK_MASK) << 12);
}

/** The frame number a 16-bit word holds, or a "frame-id-check" refusal. */
export function numberFrom(word: number): number {
  const frame = word & 0xfff;
  if (word >>> 12 !== (crc4(frame) ^ CHECK_MASK)) {
    throw new VideoError("frame-id-check", `The frame-number pattern's check does not match (it reads ${frame}); a block is wrong.`);
  }
  return frame;
}

/** Cell `index`'s rectangle in a width × height frame, and the middle half that is read. */
export function cell(index: number, width: number, height: number) {
  const cw = Math.floor(width / 4);
  const ch = Math.floor(height / 4);
  const x = (index % 4) * cw;
  const y = Math.floor(index / 4) * ch;
  const mx = Math.floor(cw / 4);
  const my = Math.floor(ch / 4);
  return { x, y, w: cw, h: ch, inner: { x: x + mx, y: y + my, w: cw - 2 * mx, h: ch - 2 * my } };
}

/** A luma frame (dark outside the cells) showing `frame`, at the given levels. */
export function drawFrameId(frame: number, width: number, height: number, dark = 16, light = 235): Uint8Array {
  if (width < MIN_WIDTH || height < MIN_HEIGHT) throw new RangeError(`the pattern needs at least ${MIN_WIDTH} × ${MIN_HEIGHT}`);
  const word = wordFor(frame);
  const out = new Uint8Array(width * height).fill(dark);
  for (let bits = word, index = 0; bits; bits >>= 1, index++) {
    if (!(bits & 1)) continue;
    const c = cell(index, width, height);
    for (let row = c.y; row < c.y + c.h; row++) out.fill(light, row * width + c.x, row * width + c.x + c.w);
  }
  return out;
}

function level(picture: Picture, x: number, y: number, stride: number): number {
  const { data } = picture;
  if (picture.format === "luma") return data[y * stride + x];
  const at = y * stride + 4 * x;
  // BT.601 weights, in 256ths: near enough for a choice between dark and light.
  return (77 * data[at] + 150 * data[at + 1] + 29 * data[at + 2]) >> 8;
}

/** Reads a picture's frame number. Refuses (a VideoError) rather than guess. */
export function readFrameId(picture: Picture): number {
  const { width, height, data, format } = picture;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < MIN_WIDTH || height < MIN_HEIGHT) {
    throw new VideoError("frame-id-too-small", `A ${width} × ${height} picture is too small to carry a frame number (it needs ${MIN_WIDTH} × ${MIN_HEIGHT}).`);
  }
  const bytes = format === "rgba" ? 4 : 1;
  const stride = picture.stride ?? width * bytes;
  if (!Number.isInteger(stride) || stride < width * bytes || data.length < stride * (height - 1) + width * bytes) {
    throw new VideoError("frame-id-buffer", `The pixel buffer (${data.length} bytes, rows ${stride} apart) is too short for ${width} × ${height}.`);
  }
  let word = 0;
  for (let index = 0; index < 16; index++) {
    const { inner } = cell(index, width, height);
    let total = 0;
    for (let y = inner.y; y < inner.y + inner.h; y++) {
      for (let x = inner.x; x < inner.x + inner.w; x++) total += level(picture, x, y, stride);
    }
    const mean = total / (inner.w * inner.h);
    if (mean >= LIGHT_AT) word |= 1 << index;
    else if (mean > DARK_AT) {
      throw new VideoError("frame-id-unclear", `Block ${index} of the frame-number pattern is neither dark nor light (level ${Math.round(mean)}).`);
    }
  }
  return numberFrom(word);
}
