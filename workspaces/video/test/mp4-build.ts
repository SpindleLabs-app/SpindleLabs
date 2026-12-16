// Hand-building MP4 files for the reader's tests (F1c). Every field is
// written out here by name, so a test can make exactly the file it means:
// a valid one, or one with a single thing wrong.

/** Big-endian bytes of whole numbers: `be(4, 1)` is 00 00 00 01. Negative values are written as two's complement. */
export function be(bytes: number, value: number | bigint): Uint8Array {
  const out = new Uint8Array(bytes);
  let v = BigInt.asUintN(bytes * 8, BigInt(value));
  for (let i = bytes - 1; i >= 0; i--, v >>= 8n) out[i] = Number(v & 0xffn);
  return out;
}
export const u8 = (v: number) => be(1, v);
export const u16 = (v: number) => be(2, v);
export const u32 = (v: number) => be(4, v);
export const u64 = (v: number | bigint) => be(8, v);
/** A four-character code. */
export const cc = (text: string) => Uint8Array.from(text, (ch) => ch.charCodeAt(0));
export const zeros = (n: number) => new Uint8Array(n);

export function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** A box: 32-bit size (header included), type, body. */
export function box(type: string, ...body: Uint8Array[]): Uint8Array {
  const inner = concat(...body);
  return concat(u32(8 + inner.length), cc(type), inner);
}
/** A full box: a box whose body starts with a version byte and 24 bits of flags. */
export function full(type: string, version: number, flags: number, ...body: Uint8Array[]): Uint8Array {
  return box(type, u8(version), be(3, flags), ...body);
}

/** The 3 × 3 display matrix of no turn, 16.16 except the last column (2.30). */
export const IDENTITY = [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000];

export interface TrackSpec {
  handler?: string;
  timescale?: number;
  mdhdDuration?: number;
  codec?: string;
  width?: number;
  height?: number;
  matrix?: number[];
  /** Edit list entries [segment, mediaTime, rate]; undefined for no edts box. */
  edits?: [number, number, number][];
  elstVersion?: number;
  /** Time-to-sample runs [count, delta]. */
  stts: [number, number][];
  /** Composition offset runs [count, offset]. */
  ctts?: [number, number][];
  cttsVersion?: number;
  /** Sync sample numbers (1-based); undefined for no stss box. */
  stss?: number[];
  /** Every sample's size in bytes. */
  sizes: number[];
  /** Write sizes as stz2 with this field size instead of stsz. */
  stz2?: 4 | 8 | 16;
  /** Write one constant size in stsz (all sizes must be equal). */
  constantSize?: boolean;
  /** Sample-to-chunk runs [firstChunk, samplesPerChunk, description]. */
  stsc: [number, number, number][];
  /** Chunk offsets; when absent the chunks are laid out one after another in mdat. */
  chunkOffsets?: number[];
  co64?: boolean;
  /** Data reference flags (1 = in this file). */
  drefFlags?: number;
  /** Write tkhd and mdhd as version 1 (64-bit times). */
  v1?: boolean;
  /** The data reference box's entry count, when it should differ from the one entry written. */
  drefCount?: number;
  /** Sound description version (QuickTime): 0, 1 or 2. */
  soundVersion?: number;
  channels?: number;
  sampleRate?: number;
}

export interface FileSpec {
  /** No ftyp box when false (an old QuickTime file). */
  ftyp?: boolean;
  movieTimescale?: number;
  tracks: TrackSpec[];
  /** Write mvhd as version 1 (64-bit times). */
  mvhdV1?: boolean;
  /** Extra top-level boxes after moov. */
  after?: Uint8Array[];
}

function chunkCounts(t: TrackSpec, chunks: number): number[] {
  const counts: number[] = [];
  for (let i = 0; i < t.stsc.length; i++) {
    const last = i + 1 < t.stsc.length ? t.stsc[i + 1][0] - 1 : chunks;
    for (let c = t.stsc[i][0]; c <= last; c++) counts.push(t.stsc[i][1]);
  }
  return counts;
}

export function sampleEntry(t: TrackSpec): Uint8Array {
  const codec = t.codec ?? (t.handler === "soun" ? "mp4a" : "avc1");
  if ((t.handler ?? "vide") === "vide") {
    return box(codec, zeros(6), u16(1), // reserved, data reference index
      zeros(16), u16(t.width ?? 64), u16(t.height ?? 48), // pre_defined and reserved, width, height
      u32(0x480000), u32(0x480000), zeros(4), u16(1), zeros(32), u16(0x18), be(2, -1)); // 72 dpi, reserved, 1 frame, no name, depth 24, pre_defined -1
  }
  if (t.handler === "soun") {
    const v = t.soundVersion ?? 0;
    const head = [zeros(6), u16(1), u16(v), zeros(6), u16(v === 2 ? 3 : t.channels ?? 1), u16(16), zeros(4), u32(v === 2 ? 0x10000 : (t.sampleRate ?? 48000) * 0x10000)];
    if (v === 1) head.push(u32(1024), u32(0), u32(0), u32(2));
    if (v === 2) {
      const rate = new Uint8Array(8);
      new DataView(rate.buffer).setFloat64(0, t.sampleRate ?? 96000);
      head.push(u32(72), rate, u32(t.channels ?? 2), u32(0x7f000000), u32(16), u32(0), u32(0), u32(0));
    }
    return box(codec, ...head);
  }
  return box(codec, zeros(6), u16(1));
}

function trak(t: TrackSpec, id: number, offsets: number[]): Uint8Array {
  const handler = t.handler ?? "vide";
  const m = t.matrix ?? IDENTITY;
  const tkhd = full("tkhd", t.v1 ? 1 : 0, 3, ...(t.v1 ? [u64(0), u64(0), u32(id), zeros(4), u64(0)] : [u32(0), u32(0), u32(id), zeros(4), u32(0)]), zeros(8), u16(0), u16(0), u16(handler === "soun" ? 0x100 : 0), zeros(2), ...m.map((x) => be(4, x)), u32((t.width ?? 64) * 0x10000), u32((t.height ?? 48) * 0x10000));
  const parts = [tkhd];
  if (t.edits) {
    const v = t.elstVersion ?? 0;
    parts.push(box("edts", full("elst", v, 0, u32(t.edits.length), ...t.edits.flatMap(([seg, media, rate]) => (v === 1 ? [u64(seg), be(8, media)] : [u32(seg), be(4, media)]).concat([be(4, rate)])))));
  }
  const total = t.stts.reduce((n, [c, d]) => n + c * d, 0);
  const mdhd = t.v1
    ? full("mdhd", 1, 0, u64(0), u64(0), u32(t.timescale ?? 1000), u64(t.mdhdDuration ?? total), u16(0x55c4), u16(0))
    : full("mdhd", 0, 0, u32(0), u32(0), u32(t.timescale ?? 1000), u32(t.mdhdDuration ?? total), u16(0x55c4), u16(0));
  const hdlr = full("hdlr", 0, 0, u32(0), cc(handler), zeros(12), u8(0));
  const head = handler === "vide" ? full("vmhd", 0, 1, zeros(8)) : handler === "soun" ? full("smhd", 0, 0, zeros(4)) : full("nmhd", 0, 0);
  const dinf = box("dinf", full("dref", 0, 0, u32(t.drefCount ?? 1), full("url ", 0, t.drefFlags ?? 1)));
  const sizes = t.stz2
    ? full("stz2", 0, 0, zeros(3), u8(t.stz2), u32(t.sizes.length), t.stz2 === 4 ? Uint8Array.from({ length: Math.ceil(t.sizes.length / 2) }, (_, i) => (t.sizes[2 * i] << 4) | (t.sizes[2 * i + 1] ?? 0)) : concat(...t.sizes.map((s) => be(t.stz2! / 8, s))))
    : t.constantSize
      ? full("stsz", 0, 0, u32(t.sizes[0] ?? 0), u32(t.sizes.length))
      : full("stsz", 0, 0, u32(0), u32(t.sizes.length), ...t.sizes.map(u32));
  const stbl = box("stbl",
    full("stsd", 0, 0, u32(1), sampleEntry(t)),
    full("stts", 0, 0, u32(t.stts.length), ...t.stts.flatMap(([c, d]) => [u32(c), u32(d)])),
    ...(t.ctts ? [full("ctts", t.cttsVersion ?? 0, 0, u32(t.ctts.length), ...t.ctts.flatMap(([c, o]) => [u32(c), be(4, o)]))] : []),
    ...(t.stss ? [full("stss", 0, 0, u32(t.stss.length), ...t.stss.map(u32))] : []),
    full("stsc", 0, 0, u32(t.stsc.length), ...t.stsc.flatMap(([f, n, d]) => [u32(f), u32(n), u32(d)])),
    sizes,
    t.co64 ? full("co64", 0, 0, u32(offsets.length), ...offsets.map(u64)) : full("stco", 0, 0, u32(offsets.length), ...offsets.map(u32)),
  );
  parts.push(box("mdia", mdhd, hdlr, box("minf", head, dinf, stbl)));
  return box("trak", ...parts);
}

/**
 * A whole file: ftyp, then mdat holding every track's samples (sample k's
 * bytes are all k & 255, so a test can tell them apart), then moov.
 * Tracks with no chunkOffsets get their chunks laid out in mdat in order.
 */
export function buildMp4(spec: FileSpec): Uint8Array {
  const ftyp = spec.ftyp === false ? zeros(0) : box("ftyp", cc("isom"), u32(512), cc("isom"), cc("mp41"));
  let at = ftyp.length + 8;
  const data: Uint8Array[] = [];
  const offsets = spec.tracks.map((t) => {
    if (t.chunkOffsets) return t.chunkOffsets;
    // Enough chunks for every sample: the runs before the last, then as many of the last run's as needed.
    let chunks = 0;
    if (t.stsc.length > 0) {
      const [lastFirst, lastPer] = t.stsc[t.stsc.length - 1];
      const before = chunkCounts({ ...t, stsc: t.stsc.slice(0, -1) }, lastFirst - 1).reduce((n, c) => n + c, 0);
      chunks = lastFirst - 1 + (lastPer > 0 ? Math.ceil((t.sizes.length - before) / lastPer) : 1);
    }
    const counts = chunkCounts(t, chunks);
    const list: number[] = [];
    let k = 0;
    for (const n of counts) {
      list.push(at);
      for (let j = 0; j < n && k < t.sizes.length; j++, k++) {
        data.push(new Uint8Array(t.sizes[k]).fill(k & 255));
        at += t.sizes[k];
      }
    }
    return list;
  });
  const mdat = box("mdat", ...data);
  const longest = Math.max(0, ...spec.tracks.map((t) => t.stts.reduce((n, [c, d]) => n + c * d, 0)));
  const mvhd = full("mvhd", spec.mvhdV1 ? 1 : 0, 0, ...(spec.mvhdV1 ? [u64(0), u64(0), u32(spec.movieTimescale ?? 1000), u64(longest)] : [u32(0), u32(0), u32(spec.movieTimescale ?? 1000), u32(longest)]), u32(0x10000), u16(0x100), zeros(10), ...IDENTITY.map((x) => be(4, x)), zeros(24), u32(spec.tracks.length + 1));
  const moov = box("moov", mvhd, ...spec.tracks.map((t, i) => trak(t, i + 1, offsets[i])));
  return concat(ftyp, mdat, moov, ...(spec.after ?? []));
}

/** Where a box of a type first starts in a file (searching its four-character code), for tests that change one field. */
export function find(file: Uint8Array, type: string, from = 0): number {
  for (let i = from + 4; i + 4 <= file.length; i++) {
    if (file[i] === type.charCodeAt(0) && file[i + 1] === type.charCodeAt(1) && file[i + 2] === type.charCodeAt(2) && file[i + 3] === type.charCodeAt(3)) return i - 4;
  }
  throw new Error(`no ${type} box`);
}

/** mulberry32: a small, well-known seeded generator. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
