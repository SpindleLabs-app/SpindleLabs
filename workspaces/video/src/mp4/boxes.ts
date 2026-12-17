// MP4/MOV boxes (F1c, docs/progress/video.md): the byte source a reader
// reads from, and a bounds-checked cursor over one box's bytes.
//
// An MP4 (ISO/IEC 14496-12) or QuickTime MOV file is a list of boxes ("atoms"
// in QuickTime). Each starts with a 32-bit big-endian size (the whole box,
// header included) and a four-character type. Size 1 means a 64-bit size
// follows the type; size 0 means "to the end of the enclosing space" (only
// sensible for the last top-level box, usually mdat). Every read here checks
// its bounds: a field past its box's end is refused as `mp4-box-short`, a box
// whose size runs past its parent's end as `mp4-box-size`.

import { VideoError } from "../errors.ts";

/** Random access to a file's bytes. The reader only reads headers and the movie box, never the media data. */
export interface ByteSource {
  /** The file's length in bytes. */
  readonly size: number;
  /** Exactly `length` bytes from `offset` (the reader never asks past `size`). */
  read(offset: number, length: number): Promise<Uint8Array>;
}

/** A byte source over bytes already in memory. */
export function bytesSource(bytes: Uint8Array): ByteSource {
  return {
    size: bytes.length,
    read: async (offset, length) => bytes.subarray(offset, offset + length),
  };
}

/** A byte source over a browser File or Blob: only the parts asked for are read from disk. */
export function blobSource(blob: Blob): ByteSource {
  return {
    size: blob.size,
    read: async (offset, length) => new Uint8Array(await blob.slice(offset, offset + length).arrayBuffer()),
  };
}

/** One box: its type, where its body starts and ends in the bytes it was found in. */
export interface Box {
  readonly type: string;
  /** Offset of the box's first header byte. */
  readonly start: number;
  /** Offset of the first body byte (after the 8- or 16-byte header). */
  readonly body: number;
  /** Offset just past the box's last byte. */
  readonly end: number;
}

/** A four-character code from 4 bytes, each byte as one character (Latin-1, so © stays ©). */
export function fourcc(bytes: Uint8Array, at: number): string {
  return String.fromCharCode(bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]);
}

/**
 * Reads one box header at `at`, inside a space that ends at `limit`. `bytes`
 * needs to hold at least the header; the body may lie beyond it (top-level
 * boxes are found from their headers alone).
 */
export function boxHeader(bytes: Uint8Array, at: number, limit: number, base: number): Box {
  // base: the file offset of bytes[0], so boxes report file offsets.
  const local = at - base;
  if (limit - at < 8) throw new VideoError("mp4-box-short", `A box at byte ${at} is cut short: its header needs 8 bytes and ${limit - at} are left.`);
  const view = new DataView(bytes.buffer, bytes.byteOffset + local, 8);
  const small = view.getUint32(0);
  const type = fourcc(bytes, local + 4);
  let size: number;
  let header = 8;
  if (small === 1) {
    if (limit - at < 16) throw new VideoError("mp4-box-short", `The "${type}" box at byte ${at} is cut short: its 64-bit size needs 16 header bytes and ${limit - at} are left.`);
    // Past 2^53 the number is not exact, but still past any end, so the check below refuses it.
    size = Number(new DataView(bytes.buffer, bytes.byteOffset + local + 8, 8).getBigUint64(0));
    header = 16;
  } else if (small === 0) {
    size = limit - at;
  } else {
    size = small;
  }
  if (size < header) throw new VideoError("mp4-box-size", `The "${type}" box at byte ${at} says it is ${size} bytes long, shorter than its own ${header}-byte header.`);
  if (size > limit - at) throw new VideoError("mp4-box-size", `The "${type}" box at byte ${at} says it is ${size} bytes long, past the end of the space it is in (${limit - at} bytes left).`);
  return { type, start: at, body: at + header, end: at + size };
}

/** The boxes directly inside file offsets `start`..`end`; `bytes` holds the file from offset `base`. */
export function children(bytes: Uint8Array, start: number, end: number, base: number): Box[] {
  const found: Box[] = [];
  for (let at = start; at < end; ) {
    const box = boxHeader(bytes, at, end, base);
    found.push(box);
    at = box.end;
  }
  return found;
}

/** The one child of a type, or undefined; two of the same type are refused. */
export function onlyChild(boxes: Box[], type: string, where: string): Box | undefined {
  const matches = boxes.filter((b) => b.type === type);
  if (matches.length > 1) throw new VideoError("mp4-box-duplicate", `The ${where} has ${matches.length} "${type}" boxes where there should be one.`);
  return matches[0];
}

/** The one child of a type; a missing one is refused. */
export function needChild(boxes: Box[], type: string, where: string): Box {
  const box = onlyChild(boxes, type, where);
  if (!box) throw new VideoError("mp4-box-missing", `The ${where} has no "${type}" box, which it needs.`);
  return box;
}

/** A cursor over one box's body. Every read past the body's end is refused as `mp4-box-short`. */
export class Cursor {
  private readonly view: DataView;
  readonly bytes: Uint8Array;
  readonly box: Box;
  readonly base: number;
  /** The file offset of the next byte to read. */
  at: number;
  /** `bytes` holds the file from offset `base`; `box` is in file offsets. */
  constructor(bytes: Uint8Array, box: Box, base: number) {
    this.bytes = bytes;
    this.box = box;
    this.base = base;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
    this.at = box.body;
  }
  /** Makes sure `count` more bytes are inside the box. */
  need(count: number): void {
    if (count > this.box.end - this.at) {
      throw new VideoError("mp4-box-short", `The "${this.box.type}" box at byte ${this.box.start} is cut short: it needs ${count} more bytes at byte ${this.at} and has ${this.box.end - this.at}.`);
    }
  }
  /** Bytes left in the box. */
  get left(): number {
    return this.box.end - this.at;
  }
  skip(count: number): void {
    this.need(count);
    this.at += count;
  }
  u8(): number {
    this.need(1);
    return this.view.getUint8(this.at++ - this.base);
  }
  u16(): number {
    this.need(2);
    const v = this.view.getUint16(this.at - this.base);
    this.at += 2;
    return v;
  }
  u32(): number {
    this.need(4);
    const v = this.view.getUint32(this.at - this.base);
    this.at += 4;
    return v;
  }
  i32(): number {
    this.need(4);
    const v = this.view.getInt32(this.at - this.base);
    this.at += 4;
    return v;
  }
  /** A 64-bit unsigned field. Values past 2^53 come back as Infinity (callers refuse them as out of range). */
  u64(): number {
    this.need(8);
    const v = this.view.getBigUint64(this.at - this.base);
    this.at += 8;
    return v > BigInt(Number.MAX_SAFE_INTEGER) ? Infinity : Number(v);
  }
  /** A 64-bit signed field; values past ±2^53 come back as ±Infinity. */
  i64(): number {
    this.need(8);
    const v = this.view.getBigInt64(this.at - this.base);
    this.at += 8;
    if (v > BigInt(Number.MAX_SAFE_INTEGER)) return Infinity;
    if (v < -BigInt(Number.MAX_SAFE_INTEGER)) return -Infinity;
    return Number(v);
  }
  f64(): number {
    this.need(8);
    const v = this.view.getFloat64(this.at - this.base);
    this.at += 8;
    return v;
  }
  fourcc(): string {
    this.need(4);
    const v = fourcc(this.bytes, this.at - this.base);
    this.at += 4;
    return v;
  }
  /** A full box's version and flags (one byte, then three). */
  versionFlags(): { version: number; flags: number } {
    const word = this.u32();
    return { version: word >>> 24, flags: word & 0xffffff };
  }
  /** Makes sure a table of `count` entries of `entryBytes` each fits in what is left of the box. */
  table(count: number, entryBytes: number): void {
    if (count * entryBytes > this.left) {
      throw new VideoError("mp4-box-short", `The "${this.box.type}" box at byte ${this.box.start} is cut short: it lists ${count} entries of ${entryBytes} bytes and holds ${this.left} bytes.`);
    }
  }
}
