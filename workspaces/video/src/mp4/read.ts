// The MP4/MOV reader (F1c1, docs/progress/video.md). Pure and exact.
//
// readMp4 finds the top-level boxes from their headers, reads only the movie
// box (moov) and gives, for every track, every sample's decode and
// composition time in the track's own ticks, its byte range and whether it is
// a keyframe, plus the edit list and where it puts each sample on the screen.
// Media data is never read. Anything it can't read exactly is refused with
// its own VideoError code; it never guesses.
//
// TIMES. In the sample tables, decode times come from time-to-sample (stts):
// sample k's decode time dts(k) is the sum of the durations before it, from 0.
// Composition offsets (ctts) give cts(k) = dts(k) + offset(k), the time the
// frame belongs at in the track's media timeline (B-frames are stored before
// the frames they are shown after, so their cts are out of decode order).
//
// EDIT LISTS map the media timeline onto the movie's. The forms read here are
// the ones cameras, phones and encoders write: any number of empty edits (a
// delay before the track starts), then one edit of media at normal speed. An
// edit at media time M for S movie ticks, after empty edits totalling E
// movie ticks, shows the samples on at some time from M to M + S × ts /
// movieTs: cts < that end, and cts ≥ M or cts + duration > M (F1c2: a sample
// that starts before M and lasts past it, such as Opus's first packet whose
// first 312 samples are pre-skip, is on at M, so it is shown), each at
//     pts = cts − M + delay,   delay = ceil(E × ts / movieTs)
// (ts the track's timescale, movieTs the movie's). The comparison with the
// edit's end is exact (done in whole numbers); the delay is moved up to the
// next whole tick by the one rounding rule of src/time.ts when the movie's
// ticks don't land on the track's. A segment of 0 means "to the end of the
// media". Other forms (several media edits, slow motion or held frames by
// edit rate) are refused, not approximated.
//
// FRAGMENTED FILES (F1c2), as streamed or recorded in pieces, keep few or no
// samples in the movie box: it says the file has fragments (mvex, with a trex
// of defaults per track), and each fragment (moof, its data in an mdat after
// it) lists more samples per track (traf: tfhd, tfdt, trun). Fragments are
// read in file order and their samples added after the movie box's, so the
// sample arrays and the edit list work the same for both kinds of file.
// Codec settings and colour (F1c2) are read from the sample entry by codec.ts.

import { VideoError } from "../errors.ts";
import { boxHeader, children, Cursor, needChild, onlyChild, type Box, type ByteSource } from "./boxes.ts";
import { readEntryConfig, type Mp4Colour, type Mp4DecoderConfig } from "./codec.ts";

/** The most samples one track may have: 24 hours at 240 frames a second (decision 9's longest and fastest). */
export const MAX_SAMPLES = 24 * 3600 * 240;
/** The largest movie box, or fragment header, read: 256 MiB (a 24-hour, 240 fps track's tables are about 170 MiB). */
export const MAX_MOOV_BYTES = 256 * 1024 * 1024;

export type Mp4TrackKind = "video" | "audio" | "other";

/** One edit list entry, as stored. */
export interface Mp4Edit {
  /** Length in movie ticks (0 = to the end of the media). */
  readonly segmentDuration: number;
  /** Where in the media the edit starts, in track ticks; -1 for an empty edit (a gap). */
  readonly mediaTime: number;
  /** Playback rate as 16.16 fixed point (65536 = normal speed). */
  readonly rate: number;
}

/** Every sample of a track in decode (stored) order, as parallel arrays. */
export interface Mp4Samples {
  readonly count: number;
  /** Decode time, track ticks. */
  readonly dts: Float64Array;
  /** Composition offset: cts = dts + ctsOffset. */
  readonly ctsOffset: Int32Array;
  /** Duration from the time-to-sample table, track ticks. */
  readonly duration: Uint32Array;
  /** First byte in the file. */
  readonly offset: Float64Array;
  /** Length in bytes. */
  readonly size: Uint32Array;
  /** 1 for a keyframe (a sync sample). */
  readonly key: Uint8Array;
  /** 1 for a sample the edit list shows. */
  readonly shown: Uint8Array;
}

export interface Mp4Track {
  /** The track's id (tkhd). */
  readonly id: number;
  readonly kind: Mp4TrackKind;
  /** The media handler's four-character type ("vide", "soun", "text", "tmcd"...). */
  readonly handler: string;
  /** Ticks a second of this track's times. */
  readonly timescale: number;
  /** The media's length as its mdhd box gives it, in track ticks. */
  readonly mediaDuration: number;
  /** The sample entry's four-character code ("avc1", "hvc1", "mp4a", "Opus"...). */
  readonly codec: string;
  /** The whole sample entry box. */
  readonly sampleEntry: Uint8Array;
  /** What a browser decoder is set up with (codec string and description), or null for a codec this reader doesn't know. */
  readonly decoder: Mp4DecoderConfig | null;
  /** Colour from the sample entry (colr, or VP9's vpcC), or null when the stream alone says (video; null otherwise). */
  readonly colour: Mp4Colour | null;
  /** An ICC colour profile from colr, as its bytes (video; null otherwise). */
  readonly icc: Uint8Array | null;
  /** Stored picture size in pixels (video; 0 otherwise). */
  readonly width: number;
  readonly height: number;
  /** Clockwise turn, in degrees, that shows the stored picture the right way up (video; 0 otherwise). */
  readonly rotation: 0 | 90 | 180 | 270;
  /** Channels and sample rate a decoder gives: from the codec settings (esds, dOps) when the codec has them, else the sample entry's (audio; 0 otherwise). */
  readonly channels: number;
  readonly sampleRate: number;
  readonly edits: readonly Mp4Edit[];
  /**
   * pts = cts + shift for a shown sample. Shown means the sample is on at
   * some time in [shownFrom, shownTo): it starts before shownTo, and starts
   * at or after shownFrom or lasts past it (cts + duration > shownFrom).
   */
  readonly shift: number;
  readonly shownFrom: number;
  readonly shownTo: number;
  readonly samples: Mp4Samples;
}

export interface Mp4File {
  /** The ftyp box's major brand ("isom", "mp42", "qt  "...), or null when there is no ftyp (old MOV files). */
  readonly majorBrand: string | null;
  readonly compatibleBrands: readonly string[];
  readonly movieTimescale: number;
  readonly movieDuration: number;
  readonly tracks: readonly Mp4Track[];
  /** True when the file has fragments (moof), as streamed or recorded in pieces. */
  readonly fragmented: boolean;
}

/** One sample, as a plain object. */
export interface Mp4Sample {
  readonly dts: number;
  readonly cts: number;
  /** Presentation time on the track's shown timeline (cts + shift). */
  readonly pts: number;
  readonly duration: number;
  readonly offset: number;
  readonly size: number;
  readonly key: boolean;
  readonly shown: boolean;
}

/** Sample k (decode order) of a track. */
export function mp4Sample(track: Mp4Track, k: number): Mp4Sample {
  const s = track.samples;
  if (!Number.isInteger(k) || k < 0 || k >= s.count) throw new RangeError(`sample ${k} of ${s.count}`);
  const cts = s.dts[k] + s.ctsOffset[k];
  return {
    dts: s.dts[k],
    cts,
    pts: cts + track.shift,
    duration: s.duration[k],
    offset: s.offset[k],
    size: s.size[k],
    key: s.key[k] === 1,
    shown: s.shown[k] === 1,
  };
}

/** Four characters from space to tilde, as every box type at the top of a file is. */
function printable(type: string): boolean {
  return [...type].every((ch) => ch >= " " && ch <= "~");
}

/** Reads an MP4 or MOV file's structure and sample tables. Only box headers, the movie box and fragment headers are read. */
export async function readMp4(source: ByteSource): Promise<Mp4File> {
  const size = source.size;
  if (size === 0) throw new VideoError("mp4-not-mp4", "This file is empty.");
  const top: Box[] = [];
  let movie: Movie | null = null;
  // A fragment's header is read with the 16 bytes after it, which hold the next box's header (its mdat's).
  let ahead: Uint8Array | null = null;
  for (let at = 0; at < size; ) {
    const head = ahead ?? (await source.read(at, Math.min(16, size - at)));
    ahead = null;
    if (head.length >= 8 && !printable(String.fromCharCode(head[4], head[5], head[6], head[7]))) {
      throw new VideoError("mp4-not-mp4", top.length === 0 ? "This file isn't an MP4 or MOV video: it doesn't start with an MP4 box." : `This file isn't a whole MP4 or MOV video: the bytes at ${at} aren't an MP4 box.`);
    }
    const box = boxHeader(head, at, size, at);
    top.push(box);
    if (box.type === "moof") {
      movie ??= await readMovie(source, top, false);
      if (!movie) throw new VideoError("mp4-fragment", `This file has a fragment (moof) at byte ${box.start} before its movie box, so the fragment's tracks aren't known.`);
      if (box.end - box.start > MAX_MOOV_BYTES) {
        throw new VideoError("mp4-moov-limit", `This file's fragment header at byte ${box.start} is ${box.end - box.start} bytes, more than the ${MAX_MOOV_BYTES} read.`);
      }
      const bytes = await source.read(box.start, Math.min(box.end + 16, size) - box.start);
      readFragment(bytes, box, movie, size);
      // Empty when the moof ends the file, and then the loop ends too.
      ahead = bytes.subarray(box.end - box.start);
    }
    at = box.end;
  }
  movie ??= await readMovie(source, top, true);
  // Checked again over the whole file: a second ftyp or moov after the fragments.
  onlyChild(top, "ftyp", "file");
  onlyChild(top, "moov", "file");
  const { file, drafts } = movie!;
  return { ...file, fragmented: top.some((b) => b.type === "moof"), tracks: drafts.map(finishTrack) };
}

/** The movie box as read, its tracks still taking samples from fragments. */
interface Movie {
  readonly file: Omit<Mp4File, "tracks" | "fragmented">;
  readonly drafts: Draft[];
  /** Whether the movie box says the file has fragments (mvex). */
  readonly extends: boolean;
}

/** Reads ftyp and moov. Without `last`, a file whose moov isn't among the boxes so far gives null. */
async function readMovie(source: ByteSource, top: Box[], last: boolean): Promise<Movie | null> {
  const moov = onlyChild(top, "moov", "file");
  if (!moov && !last) return null;
  let majorBrand: string | null = null;
  const compatibleBrands: string[] = [];
  const ftyp = onlyChild(top, "ftyp", "file");
  if (ftyp) {
    const bytes = await source.read(ftyp.start, ftyp.end - ftyp.start);
    const c = new Cursor(bytes, ftyp, ftyp.start);
    majorBrand = c.fourcc();
    c.u32(); // minor version
    while (c.left >= 4) compatibleBrands.push(c.fourcc());
  }
  if (!moov) throw new VideoError("mp4-box-missing", "This file has no movie box (moov), so its frames can't be found. It may be cut short or still being recorded.");
  if (moov.end - moov.start > MAX_MOOV_BYTES) {
    throw new VideoError("mp4-moov-limit", `This file's movie box is ${moov.end - moov.start} bytes, more than the ${MAX_MOOV_BYTES} read.`);
  }
  const bytes = await source.read(moov.start, moov.end - moov.start);
  return readMoov(bytes, moov, source.size, majorBrand, compatibleBrands);
}

function readMoov(bytes: Uint8Array, moov: Box, fileSize: number, majorBrand: string | null, compatibleBrands: string[]): Movie {
  const base = moov.start;
  const inMoov = children(bytes, moov.body, moov.end, base);
  const mvhd = new Cursor(bytes, needChild(inMoov, "mvhd", "movie box"), base);
  const mv = mvhd.versionFlags();
  mvhd.skip(mv.version === 1 ? 16 : 8);
  const movieTimescale = mvhd.u32();
  const movieDuration = mv.version === 1 ? mvhd.u64() : mvhd.u32();
  mvhd.skip(80); // rate, volume, reserved, matrix, pre_defined, next track id: present in every movie box
  if (movieTimescale === 0) throw new VideoError("mp4-zero-timescale", "This file's movie box gives a timescale of 0 ticks a second.");
  const drafts = inMoov.filter((b) => b.type === "trak").map((trak, k) => readTrack(bytes, base, trak, k + 1, movieTimescale, fileSize));
  // Fragment defaults, one trex per track.
  const mvex = onlyChild(inMoov, "mvex", "movie box");
  if (mvex) {
    for (const box of children(bytes, mvex.body, mvex.end, base).filter((b) => b.type === "trex")) {
      const c = new Cursor(bytes, box, base);
      c.versionFlags();
      const id = c.u32();
      const defaults = { description: c.u32(), duration: c.u32(), size: c.u32(), flags: c.u32() };
      for (const d of drafts.filter((x) => x.id === id)) {
        if (d.trex) throw new VideoError("mp4-box-duplicate", `The movie box has two fragment defaults (trex) for track id ${id} where there should be one.`);
        d.trex = defaults;
      }
    }
  }
  return { file: { majorBrand, compatibleBrands, movieTimescale, movieDuration }, drafts, extends: mvex !== undefined };
}

// (a, b, c, d) of the display matrix in 16.16 for each right-angle turn,
// with x' = a·x + c·y and y' = b·x + d·y and y pointing down the screen: so
// (0, 1, −1, 0) takes (1, 0), right, to (0, 1), down: a quarter turn clockwise.
const TURNS: ReadonlyArray<readonly [number, number, number, number, 0 | 90 | 180 | 270]> = [
  [0x10000, 0, 0, 0x10000, 0],
  [0, 0x10000, -0x10000, 0, 90],
  [-0x10000, 0, 0, -0x10000, 180],
  [0, -0x10000, 0x10000, 0, 270],
];

/** Fragment defaults for a track (trex). */
interface TrackDefaults {
  readonly description: number;
  readonly duration: number;
  readonly size: number;
  readonly flags: number;
}

/** A track as its movie box gives it, before fragments add samples and the edit list places them. */
interface Draft extends Omit<Mp4Track, "samples" | "shift" | "shownFrom" | "shownTo"> {
  readonly where: string;
  readonly movieTimescale: number;
  readonly table: SampleTable;
  /** The latest cts + duration and the earliest cts so far. */
  end: number;
  earliest: number;
  /** Where the next fragment's samples start in decode time, unless its tfdt says. */
  nextDts: number;
  trex?: TrackDefaults;
}

/** Sample arrays that fragments add to, growing by doubling up to MAX_SAMPLES. */
class SampleTable {
  count: number;
  dts: Float64Array;
  ctsOffset: Int32Array;
  duration: Uint32Array;
  offset: Float64Array;
  size: Uint32Array;
  key: Uint8Array;
  constructor(s: Omit<Mp4Samples, "shown">) {
    this.count = s.count;
    this.dts = s.dts;
    this.ctsOffset = s.ctsOffset;
    this.duration = s.duration;
    this.offset = s.offset;
    this.size = s.size;
    this.key = s.key;
  }
  /** Room for `more` samples (the caller has checked count + more ≤ MAX_SAMPLES). */
  reserve(more: number): void {
    const need = this.count + more;
    if (need <= this.dts.length) return;
    const room = Math.min(MAX_SAMPLES, Math.max(need, 2 * this.dts.length, 1024));
    const grow = <T extends Float64Array | Int32Array | Uint32Array | Uint8Array>(a: T, make: new (n: number) => T): T => {
      const b = new make(room);
      b.set(a.subarray(0, this.count) as any);
      return b;
    };
    this.dts = grow(this.dts, Float64Array);
    this.ctsOffset = grow(this.ctsOffset, Int32Array);
    this.duration = grow(this.duration, Uint32Array);
    this.offset = grow(this.offset, Float64Array);
    this.size = grow(this.size, Uint32Array);
    this.key = grow(this.key, Uint8Array);
  }
  /** The arrays cut to the sample count. */
  finish(): Mp4Samples {
    const n = this.count;
    const cut = <T extends Float64Array | Int32Array | Uint32Array | Uint8Array>(a: T): T => (a.length === n ? a : (a.slice(0, n) as T));
    return { count: n, dts: cut(this.dts), ctsOffset: cut(this.ctsOffset), duration: cut(this.duration), offset: cut(this.offset), size: cut(this.size), key: cut(this.key), shown: new Uint8Array(n) };
  }
}

function readTrack(bytes: Uint8Array, base: number, trak: Box, number: number, movieTimescale: number, fileSize: number): Draft {
  const where = `track ${number}`;
  const inTrak = children(bytes, trak.body, trak.end, base);

  // Track header: id and display matrix.
  const tkhd = new Cursor(bytes, needChild(inTrak, "tkhd", where), base);
  const th = tkhd.versionFlags();
  tkhd.skip(th.version === 1 ? 16 : 8);
  const id = tkhd.u32();
  tkhd.skip(4);
  tkhd.skip(th.version === 1 ? 8 : 4);
  tkhd.skip(16);
  const matrix: number[] = [];
  for (let i = 0; i < 9; i++) matrix.push(tkhd.i32());
  const [a, b, , c, d] = matrix;
  tkhd.skip(8); // width, height

  // Edit list.
  const edits: Mp4Edit[] = [];
  const edts = onlyChild(inTrak, "edts", where);
  if (edts) {
    const elstBox = onlyChild(children(bytes, edts.body, edts.end, base), "elst", `${where}'s edits`);
    if (elstBox) {
      const elst = new Cursor(bytes, elstBox, base);
      const ev = elst.versionFlags();
      const n = elst.u32();
      elst.table(n, ev.version === 1 ? 20 : 12);
      for (let i = 0; i < n; i++) {
        const segmentDuration = ev.version === 1 ? elst.u64() : elst.u32();
        const mediaTime = ev.version === 1 ? elst.i64() : elst.i32();
        const rate = elst.i32();
        edits.push({ segmentDuration, mediaTime, rate });
      }
    }
  }

  // Media: timescale, handler, sample tables.
  const mdia = needChild(inTrak, "mdia", where);
  const inMdia = children(bytes, mdia.body, mdia.end, base);
  const mdhd = new Cursor(bytes, needChild(inMdia, "mdhd", `${where}'s media`), base);
  const mh = mdhd.versionFlags();
  mdhd.skip(mh.version === 1 ? 16 : 8);
  const timescale = mdhd.u32();
  const mediaDuration = mh.version === 1 ? mdhd.u64() : mdhd.u32();
  mdhd.skip(4); // language, pre_defined
  if (timescale === 0) throw new VideoError("mp4-zero-timescale", `${cap(where)} gives a timescale of 0 ticks a second.`);
  const hdlr = new Cursor(bytes, needChild(inMdia, "hdlr", `${where}'s media`), base);
  hdlr.versionFlags();
  hdlr.u32(); // pre_defined (QuickTime: component type)
  const handler = hdlr.fourcc();
  hdlr.skip(12); // reserved (QuickTime: manufacturer, flags, mask); a name may follow
  const kind: Mp4TrackKind = handler === "vide" ? "video" : handler === "soun" ? "audio" : "other";

  let rotation: 0 | 90 | 180 | 270 = 0;
  if (kind === "video") {
    const turn = TURNS.find((t) => t[0] === a && t[1] === b && t[2] === c && t[3] === d);
    if (!turn) throw new VideoError("mp4-display-matrix", `${cap(where)} asks for its picture to be shown stretched, mirrored or turned by other than a right angle, which isn't supported.`);
    rotation = turn[4];
  }

  const minf = needChild(inMdia, "minf", `${where}'s media`);
  const inMinf = children(bytes, minf.body, minf.end, base);
  const stbl = needChild(inMinf, "stbl", `${where}'s media`);
  const inStbl = children(bytes, stbl.body, stbl.end, base);
  const tableWhere = `${where}'s sample tables`;

  // Sample description: the one entry every sample uses.
  const stsd = new Cursor(bytes, needChild(inStbl, "stsd", tableWhere), base);
  stsd.versionFlags();
  const entryCount = stsd.u32();
  if (entryCount === 0) throw new VideoError("mp4-sample-descriptions", `${cap(where)} has no sample description, so its codec isn't known.`);
  const entry = boxHeader(bytes, stsd.at, stsd.box.end, base);
  const codec = entry.type;
  const sampleEntry = bytes.slice(entry.start - base, entry.end - base);
  const e = new Cursor(bytes, entry, base);
  e.skip(6);
  const dataRef = e.u16();
  let width = 0;
  let height = 0;
  let channels = 0;
  let sampleRate = 0;
  if (kind === "video") {
    e.skip(16);
    width = e.u16();
    height = e.u16();
    e.skip(50); // resolution, frame count, compressor name, depth: the rest of every visual sample entry
  } else if (kind === "audio") {
    const soundVersion = e.u16();
    e.skip(6);
    channels = e.u16();
    e.skip(6);
    sampleRate = e.u32() >>> 16;
    // QuickTime sound description version 1 adds four 32-bit fields; version 2
    // replaces the rate with a float64 after a struct size, then the channels
    // and five more 32-bit fields.
    if (soundVersion === 1) e.skip(16);
    if (soundVersion === 2) {
      e.skip(4);
      const rate = e.f64();
      channels = e.u32();
      e.skip(20);
      if (!Number.isInteger(rate) || rate < 1 || rate > 0xffffffff) throw new VideoError("mp4-bad-field", `${cap(where)} gives an audio sample rate of ${rate}.`);
      sampleRate = rate;
    }
  }

  const config = readEntryConfig(bytes, base, entry, e.at, kind, where);

  // Data references: the samples must be in this file.
  const dinf = onlyChild(inMinf, "dinf", `${where}'s media`);
  if (dinf) {
    const drefBox = onlyChild(children(bytes, dinf.body, dinf.end, base), "dref", `${where}'s data references`);
    if (drefBox) {
      const dref = new Cursor(bytes, drefBox, base);
      dref.versionFlags();
      const refs = dref.u32();
      const list = children(bytes, dref.at, drefBox.end, base);
      if (dataRef < 1 || dataRef > Math.min(refs, list.length)) {
        throw new VideoError("mp4-sample-descriptions", `${cap(where)}'s samples point to data reference ${dataRef}, and there are ${Math.min(refs, list.length)}.`);
      }
      const ref = new Cursor(bytes, list[dataRef - 1], base);
      if ((ref.versionFlags().flags & 1) === 0) {
        throw new VideoError("mp4-external-data", `${cap(where)}'s pictures or sound are kept in another file, not in this one.`);
      }
    }
  }

  const { samples, end, earliest } = readSampleTables(bytes, base, inStbl, where, entryCount, fileSize);
  const nextDts = samples.count === 0 ? 0 : samples.dts[samples.count - 1] + samples.duration[samples.count - 1];
  return { id, kind, handler, timescale, mediaDuration, codec, sampleEntry, ...config, width, height, rotation, channels: config.channels ?? channels, sampleRate: config.sampleRate ?? sampleRate, edits, where, movieTimescale, table: new SampleTable(samples), end, earliest, nextDts };
}

/** Places a track's samples by its edit list, once every fragment is read. */
function finishTrack(d: Draft): Mp4Track {
  const samples = d.table.finish();
  const { shift, shownFrom, shownTo } = placeEdits(d.edits, d.end, d.earliest, samples.count, d.timescale, d.movieTimescale, d.where);
  samples.shown.forEach((_, k) => {
    const cts = samples.dts[k] + samples.ctsOffset[k];
    samples.shown[k] = cts < shownTo && (cts >= shownFrom || cts + samples.duration[k] > shownFrom) ? 1 : 0;
  });
  const { where: _w, movieTimescale: _m, table: _t, end: _e, earliest: _a, nextDts: _n, trex: _x, ...track } = d;
  return { ...track, shift, shownFrom, shownTo, samples };
}

function cap(text: string): string {
  return text[0].toUpperCase() + text.slice(1);
}

function readSampleTables(bytes: Uint8Array, base: number, inStbl: Box[], where: string, entryCount: number, fileSize: number): { samples: Omit<Mp4Samples, "shown">; end: number; earliest: number } {
  const tableWhere = `${where}'s sample tables`;
  const disagree = (what: string) => new VideoError("mp4-sample-count", `${cap(where)}'s sample tables disagree: ${what}.`);
  const one = (a: string, b: string): Cursor => {
    const boxA = onlyChild(inStbl, a, tableWhere);
    const boxB = onlyChild(inStbl, b, tableWhere);
    if (boxA && boxB) throw new VideoError("mp4-box-duplicate", `${cap(tableWhere)} have both an "${a}" and a "${b}" box where there should be one.`);
    if (!boxA && !boxB) throw new VideoError("mp4-box-missing", `${cap(tableWhere)} have no "${a}" box, which they need.`);
    return new Cursor(bytes, (boxA ?? boxB)!, base);
  };

  // First every table's header and its total, so that tables which disagree
  // are refused before anything the size of the sample count is made.

  // Sizes (stsz, or the compact stz2): these set the sample count.
  const sz = one("stsz", "stz2");
  sz.versionFlags();
  let constant = 0;
  let field = 32;
  if (sz.box.type === "stsz") {
    constant = sz.u32();
  } else {
    sz.skip(3);
    field = sz.u8();
    if (field !== 4 && field !== 8 && field !== 16) throw new VideoError("mp4-bad-field", `${cap(where)}'s compact sample sizes are ${field} bits each; only 4, 8 and 16 are allowed.`);
  }
  const count = sz.u32();
  if (count > MAX_SAMPLES) {
    throw new VideoError("mp4-too-many-samples", `${cap(where)} has ${count} samples, more than the ${MAX_SAMPLES} (24 hours at 240 frames a second) read.`);
  }
  if (constant === 0) sz.table(Math.ceil((count * field) / 8), 1);

  // Time to sample: runs of samples with one duration.
  const stts = new Cursor(bytes, needChild(inStbl, "stts", tableWhere), base);
  stts.versionFlags();
  const sttsRuns = stts.u32();
  stts.table(sttsRuns, 8);
  const sttsAt = stts.at;
  let total = 0;
  for (let i = 0; i < sttsRuns; i++, stts.skip(4)) total += stts.u32();
  if (total !== count) throw disagree(`the time-to-sample table covers ${total} samples and the size table lists ${count}`);

  // Composition offsets (optional; read as signed in both versions, as writers use either).
  const cttsBox = onlyChild(inStbl, "ctts", tableWhere);
  const ctts = cttsBox && new Cursor(bytes, cttsBox, base);
  let cttsRuns = 0;
  let cttsAt = 0;
  if (ctts) {
    ctts.versionFlags();
    cttsRuns = ctts.u32();
    ctts.table(cttsRuns, 8);
    cttsAt = ctts.at;
    total = 0;
    for (let i = 0; i < cttsRuns; i++, ctts.skip(4)) total += ctts.u32();
    if (total !== count) throw disagree(`the composition offset table covers ${total} samples and the size table lists ${count}`);
  }

  // Chunk offsets (stco, or co64 for files past 4 GB).
  const co = one("stco", "co64");
  co.versionFlags();
  const chunks = co.u32();
  co.table(chunks, co.box.type === "stco" ? 4 : 8);
  const chunkOffset = new Float64Array(chunks);
  for (let i = 0; i < chunks; i++) chunkOffset[i] = co.box.type === "stco" ? co.u32() : co.u64();

  // Sample to chunk: runs of chunks holding the same number of samples.
  const stsc = new Cursor(bytes, needChild(inStbl, "stsc", tableWhere), base);
  stsc.versionFlags();
  const runs = stsc.u32();
  stsc.table(runs, 12);
  const first: number[] = [];
  const perChunk: number[] = [];
  total = 0;
  for (let i = 0; i < runs; i++) {
    const f = stsc.u32();
    const n = stsc.u32();
    const description = stsc.u32();
    if (i === 0 ? f !== 1 : f <= first[i - 1]) throw disagree(`the sample-to-chunk table's runs start at chunk ${f} after ${i === 0 ? "none" : `chunk ${first[i - 1]}`}`);
    if (f > chunks) throw disagree(`the sample-to-chunk table starts a run at chunk ${f} and there are ${chunks} chunks`);
    if (description !== 1) {
      throw new VideoError("mp4-sample-descriptions", description > entryCount || description === 0 ? `${cap(where)}'s samples use sample description ${description}, and there ${entryCount === 1 ? "is 1" : `are ${entryCount}`}.` : `${cap(where)} switches between sample descriptions part way, which isn't supported.`);
    }
    if (i > 0) total += (f - first[i - 1]) * perChunk[i - 1];
    first.push(f);
    perChunk.push(n);
  }
  if (runs > 0) total += (chunks - first[runs - 1] + 1) * perChunk[runs - 1];
  if (total !== count) throw disagree(`the sample-to-chunk table places ${total} samples and the size table lists ${count}`);
  // One chunk's samples lie one after another from its offset (never below
  // 0), so with one size for all, a chunk of n samples of c bytes needs
  // n × c within the file: the per-sample check below would refuse it
  // anyway, but only after the arrays for every sample were made (merge
  // review 19 Dec: a 612-byte file made about 600 MB of them).
  if (constant !== 0) {
    for (const n of perChunk) {
      if (n * constant > fileSize) {
        throw new VideoError("mp4-chunk-offset", `${cap(where)} puts ${n} samples of ${constant} bytes in one chunk, more than the whole ${fileSize}-byte file holds. The file may be cut short.`);
      }
    }
  }

  // The tables agree: fill the arrays.
  const size = new Uint32Array(count);
  if (constant !== 0) size.fill(constant);
  else if (field === 32) for (let k = 0; k < count; k++) size[k] = sz.u32();
  else if (field === 16) for (let k = 0; k < count; k++) size[k] = sz.u16();
  else if (field === 8) for (let k = 0; k < count; k++) size[k] = sz.u8();
  else {
    // Two sizes a byte, the first in the high four bits.
    let pair = 0;
    for (let k = 0; k < count; k++) size[k] = k % 2 === 0 ? (pair = sz.u8()) >>> 4 : pair & 15;
  }

  const dts = new Float64Array(count);
  const duration = new Uint32Array(count);
  stts.at = sttsAt;
  let time = 0;
  for (let i = 0, k = 0; i < sttsRuns; i++) {
    const run = stts.u32();
    const delta = stts.u32();
    for (let j = 0; j < run; j++, k++) {
      dts[k] = time;
      duration[k] = delta;
      time += delta;
    }
  }

  const ctsOffset = new Int32Array(count);
  if (ctts) {
    ctts.at = cttsAt;
    for (let i = 0, k = 0; i < cttsRuns; i++) {
      const run = ctts.u32();
      ctsOffset.fill(ctts.i32(), k, k + run);
      k += run;
    }
  }
  // The media's shown end (the latest cts + duration) and its earliest cts.
  // Every time is at most the end (a sum past 2^53 is no longer exact, but
  // stays past 2^53), so one check of the end covers decode and composition
  // times alike.
  let end = 0;
  let earliest = 0;
  for (let k = 0; k < count; k++) {
    const cts = dts[k] + ctsOffset[k];
    end = Math.max(end, cts + duration[k]);
    earliest = Math.min(earliest, cts);
  }
  if (!Number.isSafeInteger(end)) throw new VideoError("time-range", `${cap(where)}'s times run past the largest exact whole number.`);

  // Sync samples (optional: without the table every sample is a keyframe).
  const key = new Uint8Array(count);
  const stssBox = onlyChild(inStbl, "stss", tableWhere);
  if (stssBox) {
    const c = new Cursor(bytes, stssBox, base);
    c.versionFlags();
    const n = c.u32();
    c.table(n, 4);
    for (let i = 0; i < n; i++) {
      const number = c.u32();
      if (number < 1 || number > count) throw disagree(`the keyframe table names sample ${number} and there are ${count}`);
      key[number - 1] = 1;
    }
  } else {
    key.fill(1);
  }

  const offset = new Float64Array(count);
  // Chunk by chunk, moving to the next run where it starts (past the last run, first[run + 1] is undefined).
  for (let chunk = 1, run = 0, k = 0; chunk <= chunks; chunk++) {
    if (first[run + 1] === chunk) run++;
    let at = chunkOffset[chunk - 1];
    for (let j = 0; j < perChunk[run]; j++, k++) {
      if (at + size[k] > fileSize) {
        throw new VideoError("mp4-chunk-offset", `${cap(where)}'s sample ${k + 1} lies at bytes ${at} to ${at + size[k]}, past the end of the ${fileSize}-byte file. The file may be cut short.`);
      }
      offset[k] = at;
      at += size[k];
    }
  }
  return { samples: { count, dts, ctsOffset, duration, offset, size, key }, end, earliest };
}

function ceilDiv(a: bigint, b: bigint): bigint {
  // b > 0 here; BigInt division cuts towards zero.
  const q = a / b;
  return q * b < a ? q + 1n : q;
}

function placeEdits(edits: readonly Mp4Edit[], end: number, earliest: number, count: number, timescale: number, movieTimescale: number, where: string): { shift: number; shownFrom: number; shownTo: number } {
  if (edits.length === 0) return { shift: 0, shownFrom: -Infinity, shownTo: Infinity };
  const form = (what: string) => new VideoError("mp4-edit-list-form", `${cap(where)}'s edit list ${what}, which isn't supported.`);
  let empty = 0n;
  let k = 0;
  for (; k < edits.length && edits[k].mediaTime === -1; k++) {
    if (!Number.isFinite(edits[k].segmentDuration)) throw new VideoError("time-range", `${cap(where)}'s edit list has a gap past the largest exact whole number.`);
    empty += BigInt(edits[k].segmentDuration);
  }
  if (k === edits.length) throw form("has only gaps and no media");
  if (k !== edits.length - 1) throw form("has more than one piece of media");
  const edit = edits[k];
  if (edit.rate !== 0x10000) throw form(edit.rate === 0 ? "holds a frame still" : "plays at another speed");
  if (edit.mediaTime < 0 || !Number.isFinite(edit.mediaTime) || !Number.isFinite(edit.segmentDuration)) {
    throw new VideoError("time-range", `${cap(where)}'s edit list starts at media time ${edit.mediaTime}.`);
  }
  const ts = BigInt(timescale);
  const mts = BigInt(movieTimescale);
  const m = BigInt(edit.mediaTime);
  const seg = BigInt(edit.segmentDuration);
  const delay = ceilDiv(empty * ts, mts);
  const mediaEnd = BigInt(end);
  // Longer than the media: the edit's exact end, m + seg × ts / mts, past the
  // media's end by more than one movie tick (ts / mts track ticks, the most a
  // writer rounding to whole movie ticks can add). In whole numbers:
  // m × mts + seg × ts > mediaEnd × mts + ts. An edit starting at or past the end shows nothing.
  // (A segment of 0 runs to the end, and is never longer: m × mts > mediaEnd × mts + ts needs m > mediaEnd, refused anyway.)
  const longer = m * mts + seg * ts > mediaEnd * mts + ts;
  if ((m >= mediaEnd && count > 0) || longer) {
    throw new VideoError("mp4-edit-list-length", `${cap(where)}'s edit list runs past the end of its media (it asks for ${edit.segmentDuration} movie ticks from media time ${edit.mediaTime}; the media ends at ${end}).`);
  }
  const shownTo = edit.segmentDuration === 0 ? Infinity : Number(m + ceilDiv(seg * ts, mts));
  // Every pts, from the earliest cts + shift to the media's end + shift, must stay an exact whole number.
  const shift = delay - m;
  const safe = BigInt(Number.MAX_SAFE_INTEGER);
  if (shift + mediaEnd > safe || shift + BigInt(earliest) < -safe) throw new VideoError("time-range", `${cap(where)}'s edit list moves its times past the largest exact whole number.`);
  return { shift: Number(shift), shownFrom: edit.mediaTime, shownTo };
}

// Track fragment header flags (tfhd) and track run flags (trun), ISO/IEC 14496-12 8.8.7 and 8.8.8.
const TFHD_BASE_OFFSET = 0x1;
const TFHD_DESCRIPTION = 0x2;
const TFHD_DURATION = 0x8;
const TFHD_SIZE = 0x10;
const TFHD_FLAGS = 0x20;
const TFHD_BASE_IS_MOOF = 0x20000;
const TRUN_DATA_OFFSET = 0x1;
const TRUN_FIRST_FLAGS = 0x4;
const TRUN_DURATION = 0x100;
const TRUN_SIZE = 0x200;
const TRUN_FLAGS = 0x400;
const TRUN_CTS = 0x800;
// Sample flags: "depends on others" (sample_depends_on = 1) and "not a sync sample".
const DEPENDS_ON_OTHERS = 0x1000000;
const NOT_SYNC = 0x10000;

/**
 * One fragment (moof): each track fragment's runs of samples, added to its
 * track. `bytes` holds the moof from its first byte. Sample data starts at a
 * base offset: the tfhd's own, the moof's start (default-base-is-moof, or the
 * first track fragment), or where the previous track fragment's data ended. A
 * run's data offset counts from that base; a run without one follows the run
 * before it. Decode times start at the tfdt's time, or where the track's last
 * samples ended. A sample is a keyframe unless its flags say it isn't a sync
 * sample or depends on others.
 */
function readFragment(bytes: Uint8Array, moof: Box, movie: Movie, fileSize: number): void {
  const base = moof.start;
  if (!movie.extends) throw new VideoError("mp4-fragment", `This file has a fragment (moof) at byte ${moof.start}, but its movie box doesn't say it has fragments (no mvex box).`);
  let implicit = moof.start;
  for (const traf of children(bytes, moof.body, moof.end, base).filter((b) => b.type === "traf")) {
    const inTraf = children(bytes, traf.body, traf.end, base);
    const tfhd = new Cursor(bytes, needChild(inTraf, "tfhd", "track fragment"), base);
    const { flags } = tfhd.versionFlags();
    const id = tfhd.u32();
    const d = movie.drafts.find((x) => x.id === id);
    if (!d) throw new VideoError("mp4-fragment", `The fragment at byte ${moof.start} holds samples for track id ${id}, which the movie box doesn't have.`);
    if (!d.trex) throw new VideoError("mp4-fragment", `The fragment at byte ${moof.start} holds samples for ${d.where}, which has no fragment defaults (trex) in the movie box.`);
    const baseOffset = flags & TFHD_BASE_OFFSET ? tfhd.u64() : flags & TFHD_BASE_IS_MOOF ? moof.start : implicit;
    const description = flags & TFHD_DESCRIPTION ? tfhd.u32() : d.trex.description;
    const defaultDuration = flags & TFHD_DURATION ? tfhd.u32() : d.trex.duration;
    const defaultSize = flags & TFHD_SIZE ? tfhd.u32() : d.trex.size;
    const defaultFlags = flags & TFHD_FLAGS ? tfhd.u32() : d.trex.flags;
    if (description !== 1) {
      throw new VideoError("mp4-sample-descriptions", `${cap(d.where)}'s fragment at byte ${moof.start} uses sample description ${description}, and only the first is read.`);
    }
    const tfdtBox = onlyChild(inTraf, "tfdt", "track fragment");
    if (tfdtBox) {
      const tfdt = new Cursor(bytes, tfdtBox, base);
      const time = tfdt.versionFlags().version === 1 ? tfdt.u64() : tfdt.u32();
      if (time === Infinity) throw new VideoError("time-range", `${cap(d.where)}'s fragment at byte ${moof.start} starts past the largest exact whole number.`);
      if (time < d.nextDts) {
        throw new VideoError("mp4-fragment", `${cap(d.where)}'s fragment at byte ${moof.start} starts at decode time ${time}, before the samples already read end (${d.nextDts}).`);
      }
      d.nextDts = time;
    }
    const t = d.table;
    let at = baseOffset;
    for (const trunBox of inTraf.filter((b) => b.type === "trun")) {
      const trun = new Cursor(bytes, trunBox, base);
      const r = trun.versionFlags().flags;
      const count = trun.u32();
      if (r & TRUN_DATA_OFFSET) at = baseOffset + trun.i32();
      const firstFlags = r & TRUN_FIRST_FLAGS ? trun.u32() : defaultFlags;
      trun.table(count, 4 * [TRUN_DURATION, TRUN_SIZE, TRUN_FLAGS, TRUN_CTS].filter((f) => r & f).length);
      if (t.count + count > MAX_SAMPLES) {
        throw new VideoError("mp4-too-many-samples", `${cap(d.where)} has more than the ${MAX_SAMPLES} samples (24 hours at 240 frames a second) read, counting its fragments.`);
      }
      // The run's samples lie one after another from `at`: with no size of
      // their own, count × the default must fit before the file's end, which
      // the loop below would find only after making room for all of them
      // (merge review 19 Dec). One sample is left to the loop's own words.
      // A default size of 0 passes that check for any count, so a 700-byte file could claim 20 million empty samples
      // and have room made for them all (app hunt A6-8): a run of more than one sample of no bytes is refused first.
      if (count > 1 && !(r & TRUN_SIZE) && defaultSize === 0) {
        throw new VideoError("mp4-fragment", `${cap(d.where)}'s fragment at byte ${moof.start} lists ${count} samples of 0 bytes each. A sample holds at least one byte.`);
      }
      if (count > 1 && !(r & TRUN_SIZE) && at >= 0 && at + count * defaultSize > fileSize) {
        throw new VideoError("mp4-chunk-offset", `${cap(d.where)}'s fragment at byte ${moof.start} lists ${count} samples of ${defaultSize} bytes from byte ${at}, past the end of the ${fileSize}-byte file. The file may be cut short.`);
      }
      t.reserve(count);
      for (let j = 0; j < count; j++) {
        const k = t.count;
        const duration = r & TRUN_DURATION ? trun.u32() : defaultDuration;
        const size = r & TRUN_SIZE ? trun.u32() : defaultSize;
        const sampleFlags = r & TRUN_FLAGS ? trun.u32() : j === 0 ? firstFlags : defaultFlags;
        const ctsOffset = r & TRUN_CTS ? trun.i32() : 0;
        if (at < 0 || at + size > fileSize) {
          throw new VideoError("mp4-chunk-offset", `${cap(d.where)}'s sample ${k + 1} lies at bytes ${at} to ${at + size}, ${at < 0 ? "before the start" : `past the end of the ${fileSize}-byte file`}. The file may be cut short.`);
        }
        t.dts[k] = d.nextDts;
        t.ctsOffset[k] = ctsOffset;
        t.duration[k] = duration;
        t.offset[k] = at;
        t.size[k] = size;
        t.key[k] = sampleFlags & (NOT_SYNC | DEPENDS_ON_OTHERS) ? 0 : 1;
        t.count++;
        const cts = d.nextDts + ctsOffset;
        d.end = Math.max(d.end, cts + duration);
        d.earliest = Math.min(d.earliest, cts);
        d.nextDts += duration;
        at += size;
      }
      if (!Number.isSafeInteger(d.end) || !Number.isSafeInteger(d.nextDts)) throw new VideoError("time-range", `${cap(d.where)}'s times run past the largest exact whole number.`);
    }
    implicit = at;
  }
}
