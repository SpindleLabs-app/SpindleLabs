// Codec settings and colour from an MP4 sample entry (F1c2, docs/progress/video.md).
//
// A sample entry (inside stsd) names the codec by its four-character code and
// holds the codec's configuration box after its fixed fields. A browser's
// decoder (WebCodecs) is configured with a codec string and, for most codecs,
// a "description": the configuration record's bytes. This file turns each
// configuration box into exactly those two things:
//
//   avc1/avc3 + avcC   "avc1.PPCCLL"       description = the avcC body
//   hvc1/hev1 + hvcC   "hvc1.A.C.TL.K…"    description = the hvcC body
//   vp09/vp08 + vpcC   "vp09.PP.LL.DD…"    no description
//   av01 + av1C        "av01.P.LLT.DD"     description = the av1C body
//   mp4a + esds        "mp4a.40.N"         description = the AudioSpecificConfig
//   Opus + dOps        "opus"              description = an Ogg "OpusHead"
//
// (The strings' forms are those of RFC 6381 and ISO/IEC 14496-15 Annex E, the
// VP9 and AV1 ISO-BMFF bindings and the WebCodecs codec registry.) The audio
// rate and channel count a decoder gives come from the configuration, not the
// sample entry, whose 16.16 rate can't hold 96 kHz and up. Colour comes from
// a colr box (nclx or QuickTime's nclc numbers, or an ICC profile), or for VP9
// from vpcC; when neither is there the decoder reads it from the stream.
//
// Codecs not listed (ProRes, AC-3, FLAC...) give no decoder settings and are
// not refused here: the probe (F1e) says in words that a browser can't play
// them. A listed codec whose configuration is missing or malformed is refused
// as mp4-codec-config.

import { VideoError } from "../errors.ts";
import { boxHeader, children, Cursor, type Box } from "./boxes.ts";

/** What a browser decoder is configured with. */
export interface Mp4DecoderConfig {
  /** The codec string ("avc1.64001f", "mp4a.40.2", "opus"...). */
  readonly codec: string;
  /** The codec's configuration bytes, or null when the codec takes none. */
  readonly description: Uint8Array | null;
}

/** Colour as ISO/IEC 23091-2 numbers (1 = BT.709 for each; 2 = unspecified). */
export interface Mp4Colour {
  readonly primaries: number;
  readonly transfer: number;
  readonly matrix: number;
  /** Full range (0–255 for 8 bits) or video range (16–235); null when the box doesn't say (QuickTime nclc). */
  readonly fullRange: boolean | null;
}

export interface Mp4EntryConfig {
  readonly decoder: Mp4DecoderConfig | null;
  readonly colour: Mp4Colour | null;
  /** An ICC colour profile, kept as its bytes. */
  readonly icc: Uint8Array | null;
  /** The rate and channels the decoder gives (audio), or null where the entry's own numbers stand. */
  readonly sampleRate: number | null;
  readonly channels: number | null;
}

const NONE: Mp4EntryConfig = { decoder: null, colour: null, icc: null, sampleRate: null, channels: null };

function bad(what: string): VideoError {
  return new VideoError("mp4-codec-config", what);
}

const hex2 = (v: number) => v.toString(16).padStart(2, "0");
const dec2 = (v: number) => String(v).padStart(2, "0");

/**
 * The boxes after a sample entry's fixed fields. Some QuickTime writers end an
 * entry with up to 7 zero bytes of padding, which is not a box: they are left.
 */
function entryChildren(bytes: Uint8Array, start: number, end: number, base: number): Box[] {
  const found: Box[] = [];
  for (let at = start; at < end; ) {
    if (end - at < 8 && bytes.subarray(at - base, end - base).every((b) => b === 0)) break;
    const box = boxHeader(bytes, at, end, base);
    found.push(box);
    at = box.end;
  }
  return found;
}

function only(boxes: Box[], type: string, where: string): Box | undefined {
  const matches = boxes.filter((b) => b.type === type);
  if (matches.length > 1) throw new VideoError("mp4-box-duplicate", `${where} has ${matches.length} "${type}" boxes where there should be one.`);
  return matches[0];
}

function need(boxes: Box[], type: string, where: string, codec: string): Box {
  const box = only(boxes, type, where);
  if (!box) throw bad(`${where} is ${codec} but has no "${type}" box, so a decoder can't be set up for it.`);
  return box;
}

function body(bytes: Uint8Array, box: Box, base: number): Uint8Array {
  return bytes.slice(box.body - base, box.end - base);
}

/**
 * Reads a sample entry's codec settings and colour. `childStart` is the file
 * offset just after the entry's fixed fields; `where` names the track.
 */
export function readEntryConfig(bytes: Uint8Array, base: number, entry: Box, childStart: number, kind: "video" | "audio" | "other", where: string): Mp4EntryConfig {
  if (kind === "other") return NONE;
  const inEntry = entryChildren(bytes, childStart, entry.end, base);
  const at = `${cap(where)}'s sample entry`;
  if (kind === "video") {
    const { colour, icc } = readColour(bytes, base, inEntry, at);
    const code = entry.type;
    if (code === "avc1" || code === "avc3") return { ...NONE, colour, icc, decoder: avc(bytes, base, need(inEntry, "avcC", at, "H.264"), code) };
    if (code === "hvc1" || code === "hev1") return { ...NONE, colour, icc, decoder: hevc(bytes, base, need(inEntry, "hvcC", at, "HEVC"), code) };
    if (code === "vp09" || code === "vp08") {
      const vp = vpx(bytes, base, need(inEntry, "vpcC", at, code === "vp09" ? "VP9" : "VP8"), code);
      return { ...NONE, colour: colour ?? vp.colour, icc, decoder: vp.decoder };
    }
    if (code === "av01") return { ...NONE, colour, icc, decoder: av1(bytes, base, need(inEntry, "av1C", at, "AV1")) };
    return { ...NONE, colour, icc };
  }
  if (entry.type === "mp4a") {
    // QuickTime puts esds inside a "wave" box.
    let esds = only(inEntry, "esds", at);
    const wave = only(inEntry, "wave", at);
    if (!esds && wave) esds = only(children(bytes, wave.body, wave.end, base), "esds", `${where}'s sound settings`);
    if (!esds) throw bad(`${at} is MPEG-4 audio but has no "esds" box, so a decoder can't be set up for it.`);
    return { ...NONE, ...mpeg4Audio(bytes, base, esds, at) };
  }
  if (entry.type === "Opus") return { ...NONE, ...opus(bytes, base, need(inEntry, "dOps", at, "Opus"), at) };
  return NONE;
}

// ---------------------------------------------------------------- colour

function readColour(bytes: Uint8Array, base: number, inEntry: Box[], where: string): { colour: Mp4Colour | null; icc: Uint8Array | null } {
  let colour: Mp4Colour | null = null;
  let icc: Uint8Array | null = null;
  for (const box of inEntry.filter((b) => b.type === "colr")) {
    const c = new Cursor(bytes, box, base);
    const type = c.fourcc();
    if (type === "nclx" || type === "nclc") {
      if (colour) throw new VideoError("mp4-box-duplicate", `${cap(where)} has two colour boxes giving colour numbers where there should be one.`);
      const primaries = c.u16();
      const transfer = c.u16();
      const matrix = c.u16();
      colour = { primaries, transfer, matrix, fullRange: type === "nclx" ? (c.u8() & 0x80) !== 0 : null };
    } else if (type === "rICC" || type === "prof") {
      if (icc) throw new VideoError("mp4-box-duplicate", `${cap(where)} has two colour profiles where there should be one.`);
      icc = bytes.slice(c.at - base, box.end - base);
    }
  }
  return { colour, icc };
}

function cap(text: string): string {
  return text[0].toUpperCase() + text.slice(1);
}

// ---------------------------------------------------------------- video

/** avcC (ISO/IEC 14496-15 5.3.3): version 1, profile, profile compatibility, level, then the SPS and PPS lists. */
function avc(bytes: Uint8Array, base: number, box: Box, code: string): Mp4DecoderConfig {
  const c = new Cursor(bytes, box, base);
  const version = c.u8();
  if (version !== 1) throw bad(`The H.264 settings (avcC) are version ${version}; only version 1 exists.`);
  const profile = c.u8();
  const compatibility = c.u8();
  const level = c.u8();
  c.u8(); // 6 reserved bits, NAL length size − 1
  const sps = c.u8() & 0x1f;
  if (sps === 0 && code === "avc1") throw bad("The H.264 settings (avcC) hold no sequence parameter set, which avc1 needs.");
  for (let i = 0; i < sps; i++) c.skip(c.u16());
  const pps = c.u8();
  for (let i = 0; i < pps; i++) c.skip(c.u16());
  return { codec: `${code}.${hex2(profile)}${hex2(compatibility)}${hex2(level)}`, description: body(bytes, box, base) };
}

/** Reverses the 32 bits of a number (HEVC's compatibility flags are written lowest flag first in its codec string). */
function reverse32(v: number): number {
  let r = 0;
  for (let i = 0; i < 32; i++) r = (r * 2) + ((v >>> i) & 1);
  return r;
}

/** hvcC (ISO/IEC 14496-15 8.3.3): version 1, the profile, tier and level fields, then arrays of parameter sets. */
function hevc(bytes: Uint8Array, base: number, box: Box, code: string): Mp4DecoderConfig {
  const c = new Cursor(bytes, box, base);
  const version = c.u8();
  if (version !== 1) throw bad(`The HEVC settings (hvcC) are version ${version}; only version 1 exists.`);
  const first = c.u8();
  const space = first >>> 6;
  const tier = (first >>> 5) & 1;
  const profile = first & 0x1f;
  const compatibility = c.u32();
  const constraints: number[] = [];
  for (let i = 0; i < 6; i++) constraints.push(c.u8());
  const level = c.u8();
  c.skip(9); // segmentation (2), parallelism, chroma, luma and chroma bit depths, frame rate (2), lengths
  const arrays = c.u8();
  for (let i = 0; i < arrays; i++) {
    c.u8(); // completeness, NAL unit type
    const units = c.u16();
    for (let j = 0; j < units; j++) c.skip(c.u16());
  }
  // Annex E.3: trailing zero constraint bytes are left out.
  while (constraints.length > 0 && constraints[constraints.length - 1] === 0) constraints.pop();
  const parts = [code, `${["", "A", "B", "C"][space]}${profile}`, reverse32(compatibility).toString(16).toUpperCase(), `${tier ? "H" : "L"}${level}`, ...constraints.map((b) => b.toString(16).toUpperCase())];
  return { codec: parts.join("."), description: body(bytes, box, base) };
}

/** vpcC version 1 (VP Codec ISO Media File Format Binding): profile, level, bit depth, chroma, range, colour. */
function vpx(bytes: Uint8Array, base: number, box: Box, code: string): { decoder: Mp4DecoderConfig; colour: Mp4Colour } {
  const c = new Cursor(bytes, box, base);
  const { version } = c.versionFlags();
  if (version !== 1) throw bad(`The ${code === "vp09" ? "VP9" : "VP8"} settings (vpcC) are version ${version}, an early draft; only version 1 is read.`);
  const profile = c.u8();
  const level = c.u8();
  const packed = c.u8();
  const depth = packed >>> 4;
  const chroma = (packed >>> 1) & 7;
  const fullRange = (packed & 1) === 1;
  const primaries = c.u8();
  const transfer = c.u8();
  const matrix = c.u8();
  c.skip(c.u16()); // codec initialisation data (none for VP8 and VP9)
  if (depth !== 8 && depth !== 10 && depth !== 12) throw bad(`The ${code === "vp09" ? "VP9" : "VP8"} settings (vpcC) give a bit depth of ${depth}; only 8, 10 and 12 exist.`);
  if (chroma > 3) throw bad(`The ${code === "vp09" ? "VP9" : "VP8"} settings (vpcC) give chroma subsampling ${chroma}; only 0 to 3 exist.`);
  const colour: Mp4Colour = { primaries, transfer, matrix, fullRange };
  if (code === "vp08") return { decoder: { codec: "vp8", description: null }, colour };
  // The short form when every optional field has its default (4:2:0 colocated, BT.709, video range).
  const short = chroma === 1 && primaries === 1 && transfer === 1 && matrix === 1 && !fullRange;
  const fields = [profile, level, depth, ...(short ? [] : [chroma, primaries, transfer, matrix, fullRange ? 1 : 0])];
  return { decoder: { codec: ["vp09", ...fields.map(dec2)].join("."), description: null }, colour };
}

/** av1C (AV1 Codec ISO Media File Format Binding 2.3): marker and version, profile and level, tier and bit depth. */
function av1(bytes: Uint8Array, base: number, box: Box): Mp4DecoderConfig {
  const c = new Cursor(bytes, box, base);
  const first = c.u8();
  if (first !== 0x81) throw bad(`The AV1 settings (av1C) start with ${first}, not the marker and version 1 (129).`);
  const second = c.u8();
  const profile = second >>> 5;
  const level = second & 0x1f;
  const third = c.u8();
  const tier = third >>> 7;
  const high = (third >>> 6) & 1;
  const twelve = (third >>> 5) & 1;
  c.u8(); // presentation delay
  const depth = profile === 2 && high ? (twelve ? 12 : 10) : high ? 10 : 8;
  return { codec: `av01.${profile}.${dec2(level)}${tier ? "H" : "M"}.${dec2(depth)}`, description: body(bytes, box, base) };
}

// ---------------------------------------------------------------- audio

/** MPEG-4 audio sampling frequency indexes (ISO/IEC 14496-3 1.6.3.3); 13 and 14 are reserved. */
const RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];
/** Channels for each channel configuration (ISO/IEC 14496-3 1.6.3.4; 0 = given by a program config element). */
const CHANNELS: Record<number, number> = { 1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 8, 11: 7, 12: 8, 13: 24, 14: 8 };
/** Audio object types whose specific config is GASpecificConfig. */
const GA = new Set([1, 2, 3, 4, 6, 7, 17, 19, 20, 21, 22, 23]);

class Bits {
  private readonly bytes: Uint8Array;
  pos = 0;
  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
  }
  get left(): number {
    return this.bytes.length * 8 - this.pos;
  }
  read(n: number): number {
    if (n > this.left) throw bad("The audio settings (AudioSpecificConfig) are cut short.");
    let v = 0;
    for (let i = 0; i < n; i++, this.pos++) v = v * 2 + ((this.bytes[this.pos >>> 3] >>> (7 - (this.pos & 7))) & 1);
    return v;
  }
  peek(n: number): number {
    const at = this.pos;
    const v = this.read(n);
    this.pos = at;
    return v;
  }
}

function objectType(b: Bits): number {
  const t = b.read(5);
  return t === 31 ? 32 + b.read(6) : t;
}

function rate(b: Bits): number {
  const index = b.read(4);
  if (index === 15) return b.read(24);
  if (index >= RATES.length) throw bad(`The audio settings (AudioSpecificConfig) use sampling frequency index ${index}, which is reserved.`);
  return RATES[index];
}

/** program_config_element (ISO/IEC 14496-3 4.4.1.1), read only as far as the channel count. */
function pceChannels(b: Bits): number {
  b.read(4 + 2 + 4); // element instance tag, object type, sampling frequency index
  const front = b.read(4);
  const side = b.read(4);
  const back = b.read(4);
  const lfe = b.read(2);
  const assoc = b.read(3);
  const cc = b.read(4);
  if (b.read(1)) b.read(4); // mono mixdown
  if (b.read(1)) b.read(4); // stereo mixdown
  if (b.read(1)) b.read(3); // matrix mixdown
  let channels = 0;
  for (let i = 0; i < front + side + back; i++) channels += b.read(1) ? 2 : 1, b.read(4);
  b.read(4 * lfe);
  b.read(4 * assoc);
  b.read(5 * cc);
  return channels + lfe;
}

/** The parts of an AudioSpecificConfig (ISO/IEC 14496-3 1.6.2.1) a decoder's set-up needs. */
export function audioSpecificConfig(asc: Uint8Array): { objectType: number; sampleRate: number; channels: number } {
  const b = new Bits(asc);
  let type = objectType(b);
  const first = type;
  let sampleRate = rate(b);
  const config = b.read(4);
  let channels = config === 0 ? 0 : CHANNELS[config];
  if (channels === undefined) throw bad(`The audio settings (AudioSpecificConfig) use channel configuration ${config}, which is reserved.`);
  let sbr = false;
  let ps = type === 29;
  if (type === 5 || type === 29) {
    // Explicit SBR (HE-AAC) or SBR with parametric stereo (HE-AAC v2): the output rate follows, then the core's type.
    sbr = true;
    sampleRate = rate(b);
    type = objectType(b);
    if (type === 22) b.read(4);
  }
  if (GA.has(type)) {
    b.read(1); // frame length flag
    if (b.read(1)) b.read(14); // depends on core coder: its delay
    const extension = b.read(1);
    if (config === 0) channels = pceChannels(b);
    if (type === 6 || type === 20) b.read(3);
    if (extension) {
      if (type === 22) b.read(5 + 11);
      if (type === 17 || type === 19 || type === 20 || type === 23) b.read(3);
      b.read(1);
    }
    if (type === 17 || (type >= 19 && type <= 27)) {
      if (b.read(2) >= 2) throw bad("The audio settings (AudioSpecificConfig) use error protection, which isn't read.");
    }
    // Backward-compatible SBR and PS signalling after the core's config.
    if (!sbr && b.left >= 16 && b.peek(11) === 0x2b7) {
      b.read(11);
      if (objectType(b) === 5 && b.read(1)) {
        sbr = true;
        sampleRate = rate(b);
        if (b.left >= 12 && b.peek(11) === 0x548) {
          b.read(11);
          ps = b.read(1) === 1;
        }
      }
    }
  } else if (config === 0) {
    throw bad(`The audio settings (AudioSpecificConfig) give their channels in a form not read for audio object type ${type}.`);
  }
  // Parametric stereo makes stereo out of one coded channel.
  if (ps && channels === 1) channels = 2;
  if (channels === 0) throw bad("The audio settings (AudioSpecificConfig) give no channels.");
  if (sampleRate === 0) throw bad("The audio settings (AudioSpecificConfig) give a sample rate of 0.");
  return { objectType: first, sampleRate, channels };
}

/** An MPEG-4 descriptor's tag and size (the size in up to four 7-bit groups). */
function descriptor(c: Cursor, end: number): { tag: number; end: number } {
  const tag = c.u8();
  let size = 0;
  for (let i = 0; i < 4; i++) {
    const b = c.u8();
    size = size * 128 + (b & 0x7f);
    if ((b & 0x80) === 0) break;
    if (i === 3) throw bad("An audio settings descriptor (esds) has a size of more than four bytes.");
  }
  if (c.at + size > end) throw bad(`An audio settings descriptor (esds, tag ${tag}) says it is ${size} bytes long, past the end of what holds it.`);
  return { tag, end: c.at + size };
}

/** esds (ISO/IEC 14496-1 7.2.6.5 and 14496-14 5.6): ES_Descriptor > DecoderConfigDescriptor > DecoderSpecificInfo. */
function mpeg4Audio(bytes: Uint8Array, base: number, box: Box, where: string): Partial<Mp4EntryConfig> {
  const c = new Cursor(bytes, box, base);
  c.versionFlags();
  const es = descriptor(c, box.end);
  if (es.tag !== 3) throw bad(`${cap(where)}'s audio settings (esds) start with descriptor ${es.tag}, not an ES descriptor (3).`);
  c.u16(); // ES id
  const flags = c.u8();
  if (flags & 0x80) c.u16(); // depends on another stream
  if (flags & 0x40) c.skip(c.u8()); // URL
  if (flags & 0x20) c.u16(); // OCR stream
  let decoderConfig: { end: number } | undefined;
  while (c.at < es.end) {
    const d = descriptor(c, es.end);
    if (d.tag === 4) {
      decoderConfig = d;
      break;
    }
    c.at = d.end;
  }
  if (!decoderConfig) throw bad(`${cap(where)}'s audio settings (esds) have no decoder configuration (descriptor 4).`);
  const oti = c.u8();
  c.skip(1 + 3 + 4 + 4); // stream type, buffer size, max and average bit rate
  let asc: Uint8Array | null = null;
  while (c.at < decoderConfig.end) {
    const d = descriptor(c, decoderConfig.end);
    if (d.tag === 5) {
      asc = bytes.slice(c.at - base, d.end - base);
      break;
    }
    c.at = d.end;
  }
  // MP3 (MPEG-1 and MPEG-2 audio layer 3) needs no settings.
  if (oti === 0x6b || oti === 0x69) return { decoder: { codec: "mp3", description: null } };
  if (oti !== 0x40 && oti !== 0x66 && oti !== 0x67 && oti !== 0x68) return {};
  if (!asc) throw bad(`${cap(where)}'s audio settings (esds) have no AudioSpecificConfig (descriptor 5), which AAC needs.`);
  const a = audioSpecificConfig(asc);
  return { decoder: { codec: oti === 0x40 ? `mp4a.40.${a.objectType}` : `mp4a.${hex2(oti)}`, description: asc }, sampleRate: a.sampleRate, channels: a.channels };
}

/**
 * dOps (Encapsulation of Opus in ISO Base Media File Format 4.3.2), turned
 * into the Ogg identification header (RFC 7845 5.1) a browser's decoder
 * takes: the same fields, little-endian, after "OpusHead" and version 1.
 * Opus always decodes at 48 kHz.
 */
function opus(bytes: Uint8Array, base: number, box: Box, where: string): Partial<Mp4EntryConfig> {
  const c = new Cursor(bytes, box, base);
  const version = c.u8();
  if (version !== 0) throw bad(`${cap(where)}'s Opus settings (dOps) are version ${version}; only version 0 exists.`);
  const channels = c.u8();
  const preSkip = c.u16();
  const inputRate = c.u32();
  const gain = c.u16();
  const family = c.u8();
  if (channels === 0) throw bad(`${cap(where)}'s Opus settings (dOps) give 0 channels.`);
  if (family === 0 && channels > 2) throw bad(`${cap(where)}'s Opus settings (dOps) give ${channels} channels with mapping family 0, which holds 1 or 2.`);
  const table: number[] = [];
  if (family !== 0) {
    table.push(c.u8(), c.u8());
    for (let i = 0; i < channels; i++) table.push(c.u8());
  }
  const head = new Uint8Array(19 + table.length);
  const view = new DataView(head.buffer);
  head.set([0x4f, 0x70, 0x75, 0x73, 0x48, 0x65, 0x61, 0x64, 1, channels]);
  view.setUint16(10, preSkip, true);
  view.setUint32(12, inputRate, true);
  view.setUint16(16, gain, true);
  head[18] = family;
  head.set(table, 19);
  return { decoder: { codec: "opus", description: head }, sampleRate: 48000, channels };
}
